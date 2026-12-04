"""Pure-Python GIF89a 12-bit LZW Encoder/Decoder & Indexed Framebuffer.

Modernized from OMDI Java GIF library (`omdi/gif/GIFCompress.java`,
`GIFController.java`, `Graphics.java`, `Primary8ColorTable.java`).
"""

from __future__ import annotations

from dataclasses import dataclass, field
import math
import struct
from typing import List, Optional, Sequence, Tuple


RGB = Tuple[int, int, int]

# Exact Primary 8 Color Table from OMDI `Primary8ColorTable.java`
PRIMARY_8_PALETTE: List[RGB] = [
    (0x00, 0x00, 0x00),  # 0 BLACK
    (0xFF, 0x00, 0x00),  # 1 RED
    (0x00, 0xFF, 0x00),  # 2 GREEN
    (0x00, 0x00, 0xFF),  # 3 BLUE
    (0xFF, 0xFF, 0x00),  # 4 YELLOW
    (0xFF, 0x00, 0xFF),  # 5 MAGENTA
    (0x00, 0xFF, 0xFF),  # 6 CYAN
    (0xFF, 0xFF, 0xFF),  # 7 WHITE
]

GRAYSCALE_256_PALETTE: List[RGB] = [(i, i, i) for i in range(256)]


class IndexedFramebuffer:
    """Indexed-color 2D framebuffer with Bresenham rasterizer (`omdi/gif/Graphics.java`)."""

    def __init__(self, width: int, height: int, fill_index: int = 0) -> None:
        if width < 1 or height < 1:
            raise ValueError("Framebuffer dimensions must be positive")
        self.width = int(width)
        self.height = int(height)
        self.pixels = bytearray([fill_index & 0xFF] * (self.width * self.height))
        self.color = 7

    def get_pixel(self, x: int, y: int) -> int:
        if 0 <= x < self.width and 0 <= y < self.height:
            return self.pixels[y * self.width + x]
        raise IndexError(f"Pixel ({x}, {y}) out of bounds for {self.width}x{self.height}")

    def set_pixel(self, x: int, y: int, color: Optional[int] = None) -> None:
        if 0 <= x < self.width and 0 <= y < self.height:
            c = self.color if color is None else color
            self.pixels[y * self.width + x] = c & 0xFF

    def draw_line(self, x0: int, y0: int, x1: int, y1: int, color: Optional[int] = None) -> None:
        """Integer Bresenham line rasterizer (ported from `Graphics.java::drawLine`)."""
        c = self.color if color is None else color
        x, y = int(x0), int(y0)
        xq, yq = int(x1), int(y1)
        dx = xq - x
        dy = yq - y
        x_inc = 1 if dx >= 0 else -1
        y_inc = 1 if dy >= 0 else -1
        dx = abs(dx)
        dy = abs(dy)
        d = 0

        if dy <= dx:
            c2 = dx << 1
            m2 = dy << 1
            while True:
                self.set_pixel(x, y, c)
                if x == xq:
                    break
                x += x_inc
                d += m2
                if d > dx:
                    y += y_inc
                    d -= c2
        else:
            c2 = dy << 1
            m2 = dx << 1
            while True:
                self.set_pixel(x, y, c)
                if y == yq:
                    break
                y += y_inc
                d += m2
                if d > dy:
                    x += x_inc
                    d -= c2

    def fill_rect(self, x0: int, y0: int, x1: int, y1: int, color: Optional[int] = None) -> None:
        """Fill inclusive rectangle (`Graphics.java::fillRect`)."""
        c = self.color if color is None else color
        lx, rx = min(int(x0), int(x1)), max(int(x0), int(x1))
        ty, by = min(int(y0), int(y1)), max(int(y0), int(y1))
        for y in range(max(0, ty), min(self.height, by + 1)):
            for x in range(max(0, lx), min(self.width, rx + 1)):
                self.pixels[y * self.width + x] = c & 0xFF

    def draw_rect(self, x0: int, y0: int, x1: int, y1: int, color: Optional[int] = None) -> None:
        """Draw rectangle outline."""
        self.draw_line(x0, y0, x1, y0, color)
        self.draw_line(x1, y0, x1, y1, color)
        self.draw_line(x1, y1, x0, y1, color)
        self.draw_line(x0, y1, x0, y0, color)

    @classmethod
    def from_2d(cls, grid: Sequence[Sequence[int]]) -> "IndexedFramebuffer":
        h = len(grid)
        w = len(grid[0]) if h else 0
        fb = cls(w, h)
        for y in range(h):
            row = grid[y]
            for x in range(w):
                fb.pixels[y * w + x] = int(row[x]) & 0xFF
        return fb


@dataclass
class GIFImage:
    """Decoded GIF89a/GIF87a image representation."""

    width: int
    height: int
    pixels: bytes
    palette: List[RGB]
    version: str = "89a"
    background_index: int = 0
    transparent_index: Optional[int] = None
    comments: List[str] = field(default_factory=list)


# ---------------------------------------------------------------------------
# 12-bit LZW Codec (Variable Code Size, LSB-first bit packing)
# ---------------------------------------------------------------------------

def lzw_compress(pixels: bytes | bytearray | Sequence[int], min_code_size: int) -> bytes:
    """Compress indexed pixel stream using GIF89a 12-bit LZW (`GIFCompress.java`)."""
    if min_code_size < 2 or min_code_size > 8:
        raise ValueError("min_code_size must be in [2, 8]")

    clear_code = 1 << min_code_size
    eoi_code = clear_code + 1
    max_table_size = 4096  # 12-bit max

    init_bits = min_code_size + 1
    n_bits = init_bits
    max_code = (1 << n_bits) - 1
    free_ent = clear_code + 2
    clear_flag = False

    out = bytearray()
    cur_accum = 0
    cur_bits = 0

    def emit(code: int) -> None:
        nonlocal cur_accum, cur_bits, n_bits, max_code, clear_flag
        cur_accum |= code << cur_bits
        cur_bits += n_bits
        while cur_bits >= 8:
            out.append(cur_accum & 0xFF)
            cur_accum >>= 8
            cur_bits -= 8

        # Update code size AFTER emitting current code (matches GIFCompress.java::output)
        if free_ent > max_code or clear_flag:
            if clear_flag:
                n_bits = init_bits
                max_code = (1 << n_bits) - 1
                clear_flag = False
            else:
                n_bits += 1
                if n_bits == 12:
                    max_code = max_table_size
                else:
                    max_code = (1 << n_bits) - 1

        if code == eoi_code:
            while cur_bits > 0:
                out.append(cur_accum & 0xFF)
                cur_accum >>= 8
                cur_bits -= 8

    # Initial CLEAR code
    emit(clear_code)

    if len(pixels) == 0:
        emit(eoi_code)
        return bytes(out)

    table: dict[Tuple[int, int], int] = {}
    mask_val = (1 << min_code_size) - 1
    ent = int(pixels[0]) & mask_val

    for idx in range(1, len(pixels)):
        c = int(pixels[idx]) & mask_val
        key = (ent, c)
        found = table.get(key)
        if found is not None:
            ent = found
        else:
            emit(ent)
            ent = c
            if free_ent < max_table_size:
                table[key] = free_ent
                free_ent += 1
            else:
                table.clear()
                free_ent = clear_code + 2
                clear_flag = True
                emit(clear_code)

    emit(ent)
    emit(eoi_code)
    return bytes(out)


def lzw_decompress(compressed: bytes, min_code_size: int, expected_pixels: Optional[int] = None) -> bytes:
    """Decompress GIF89a 12-bit LZW bit stream (`GIFCompress.java::decompress`)."""
    if min_code_size < 2 or min_code_size > 8:
        raise ValueError("min_code_size must be in [2, 8]")

    clear_code = 1 << min_code_size
    eoi_code = clear_code + 1
    max_table_size = 4096

    code_size = min_code_size + 1
    next_code = eoi_code + 1

    # Bit reader state (LSB-first)
    byte_pos = 0
    bit_buf = 0
    bit_count = 0
    n_bytes = len(compressed)

    def read_code() -> int:
        nonlocal byte_pos, bit_buf, bit_count
        while bit_count < code_size:
            if byte_pos >= n_bytes:
                return -1
            bit_buf |= compressed[byte_pos] << bit_count
            byte_pos += 1
            bit_count += 8
        code = bit_buf & ((1 << code_size) - 1)
        bit_buf >>= code_size
        bit_count -= code_size
        return code

    # Dictionary mapping code -> bytes sequence
    dictionary: List[bytes] = [bytes([i]) for i in range(clear_code)] + [b"", b""]

    def reset_table() -> None:
        nonlocal code_size, next_code, dictionary
        code_size = min_code_size + 1
        next_code = eoi_code + 1
        dictionary = [bytes([i]) for i in range(clear_code)] + [b"", b""]

    out = bytearray()
    prev_entry: Optional[bytes] = None

    while True:
        code = read_code()
        if code == -1 or code == eoi_code:
            break
        if code == clear_code:
            reset_table()
            prev_entry = None
            continue

        if code < len(dictionary):
            entry = dictionary[code]
        elif code == next_code and prev_entry is not None:
            entry = prev_entry + prev_entry[:1]
        else:
            raise ValueError(f"Invalid LZW code {code} (table size {len(dictionary)})")

        out.extend(entry)

        if prev_entry is not None and next_code < max_table_size:
            dictionary.append(prev_entry + entry[:1])
            next_code += 1
            if next_code == (1 << code_size) and code_size < 12:
                code_size += 1

        prev_entry = entry
        if expected_pixels is not None and len(out) >= expected_pixels:
            break

    if expected_pixels is not None:
        return bytes(out[:expected_pixels])
    return bytes(out)


# ---------------------------------------------------------------------------
# GIF89a Container Encoder & Decoder
# ---------------------------------------------------------------------------

def _write_subblocks(buf: bytearray, data: bytes) -> None:
    pos = 0
    n = len(data)
    while pos < n:
        chunk = data[pos : pos + 255]
        buf.append(len(chunk))
        buf.extend(chunk)
        pos += len(chunk)
    buf.append(0x00)


def _read_subblocks(data: bytes, pos: int) -> Tuple[bytes, int]:
    out = bytearray()
    n = len(data)
    while pos < n:
        block_len = data[pos]
        pos += 1
        if block_len == 0:
            break
        if pos + block_len > n:
            raise ValueError("Truncated GIF data sub-block")
        out.extend(data[pos : pos + block_len])
        pos += block_len
    return bytes(out), pos


def encode_gif89a(
    pixels: bytes | bytearray | Sequence[int] | IndexedFramebuffer,
    width: Optional[int] = None,
    height: Optional[int] = None,
    palette: Sequence[RGB] = GRAYSCALE_256_PALETTE,
    background_index: int = 0,
    transparent_index: Optional[int] = None,
    comment: Optional[str] = None,
) -> bytes:
    """Encode indexed pixels into a spec-compliant GIF89a byte stream."""
    if isinstance(pixels, IndexedFramebuffer):
        w, h = pixels.width, pixels.height
        raw_pixels = bytes(pixels.pixels)
    else:
        if width is None or height is None:
            raise ValueError("width and height are required when pixels is not an IndexedFramebuffer")
        w, h = int(width), int(height)
        raw_pixels = bytes(int(p) & 0xFF for p in pixels)

    if len(raw_pixels) != w * h:
        raise ValueError(f"Expected {w * h} pixels, got {len(raw_pixels)}")
    if not palette or len(palette) > 256:
        raise ValueError("Palette must contain between 1 and 256 RGB colors")

    # Round palette size up to power of 2 (at least 2)
    color_bits = max(1, math.ceil(math.log2(max(2, len(palette)))))
    table_len = 1 << color_bits
    gct_size_exp = color_bits - 1  # stored as N where size = 2^(N+1)
    min_code_size = max(2, color_bits)

    out = bytearray()
    # 1. Header
    out.extend(b"GIF89a")

    # 2. Logical Screen Descriptor
    color_res = color_bits - 1
    packed_lsd = 0x80 | ((color_res & 0x07) << 4) | (gct_size_exp & 0x07)
    out.extend(struct.pack("<HHBBB", w, h, packed_lsd, background_index & 0xFF, 0))

    # 3. Global Color Table
    for i in range(table_len):
        if i < len(palette):
            r, g, b = palette[i]
        else:
            r, g, b = (0, 0, 0)
        out.append(int(r) & 0xFF)
        out.append(int(g) & 0xFF)
        out.append(int(b) & 0xFF)

    # 4. Optional Comment Extension
    if comment:
        out.extend(b"\x21\xFE")
        _write_subblocks(out, comment.encode("utf-8"))

    # 5. Optional Graphic Control Extension (transparency)
    if transparent_index is not None:
        out.extend(struct.pack("<BBBBHBB", 0x21, 0xF9, 0x04, 0x01, 0, transparent_index & 0xFF, 0x00))

    # 6. Image Descriptor
    out.extend(struct.pack("<BHHHHB", 0x2C, 0, 0, w, h, 0x00))

    # 7. Table-Based Image Data (min_code_size + LZW sub-blocks)
    out.append(min_code_size)
    compressed = lzw_compress(raw_pixels, min_code_size)
    _write_subblocks(out, compressed)

    # 8. Trailer
    out.append(0x3B)
    return bytes(out)


def decode_gif89a(data: bytes | bytearray) -> GIFImage:
    """Decode a GIF87a/GIF89a byte stream into a `GIFImage` (`GIFController.java`)."""
    raw = bytes(data)
    if len(raw) < 13:
        raise ValueError("Input too short to be a valid GIF")
    sig = raw[:3]
    ver = raw[3:6].decode("ascii", errors="replace")
    if sig != b"GIF" or ver not in ("87a", "89a"):
        raise ValueError(f"Unsupported GIF header: {raw[:6]!r}")

    lsd_w, lsd_h, packed, bg_idx, _aspect = struct.unpack_from("<HHBBB", raw, 6)
    pos = 13

    gct_flag = bool(packed & 0x80)
    gct_size = 1 << ((packed & 0x07) + 1)
    palette: List[RGB] = []
    if gct_flag:
        end = pos + 3 * gct_size
        if end > len(raw):
            raise ValueError("Truncated Global Color Table")
        for i in range(gct_size):
            off = pos + 3 * i
            palette.append((raw[off], raw[off + 1], raw[off + 2]))
        pos = end

    comments: List[str] = []
    transparent_index: Optional[int] = None

    while pos < len(raw):
        intro = raw[pos]
        pos += 1
        if intro == 0x3B:  # Trailer
            break
        if intro == 0x21:  # Extension
            if pos >= len(raw):
                raise ValueError("Truncated extension")
            label = raw[pos]
            pos += 1
            if label == 0xF9:  # Graphic Control Extension
                block_size = raw[pos]
                if block_size != 4:
                    raise ValueError(f"Invalid GCE block size: {block_size}")
                gce_packed = raw[pos + 1]
                trans_idx = raw[pos + 4]
                if gce_packed & 0x01:
                    transparent_index = trans_idx
                pos += 1 + block_size + 1  # skip size, payload, terminator
            elif label == 0xFE:  # Comment Extension
                cbytes, pos = _read_subblocks(raw, pos)
                comments.append(cbytes.decode("utf-8", errors="replace"))
            else:
                # Skip unknown extension sub-blocks (e.g., Application 0xFF, Plain Text 0x01)
                if label in (0xFF, 0x01):
                    hdr_len = raw[pos]
                    pos += 1 + hdr_len
                _, pos = _read_subblocks(raw, pos)
        elif intro == 0x2C:  # Image Descriptor
            _left, _top, img_w, img_h, img_packed = struct.unpack_from("<HHHHB", raw, pos)
            pos += 9
            lct_flag = bool(img_packed & 0x80)
            interlaced = bool(img_packed & 0x40)
            active_palette = palette
            if lct_flag:
                lct_size = 1 << ((img_packed & 0x07) + 1)
                active_palette = []
                for i in range(lct_size):
                    off = pos + 3 * i
                    active_palette.append((raw[off], raw[off + 1], raw[off + 2]))
                pos += 3 * lct_size

            min_code_size = raw[pos]
            pos += 1
            comp_bytes, pos = _read_subblocks(raw, pos)
            pixels = lzw_decompress(comp_bytes, min_code_size, expected_pixels=img_w * img_h)

            if interlaced:
                # De-interlace 4-pass GIF layout
                deint = bytearray(img_w * img_h)
                passes = ((0, 8), (4, 8), (2, 4), (1, 2))
                src_row = 0
                for start_row, step in passes:
                    for dst_row in range(start_row, img_h, step):
                        deint[dst_row * img_w : (dst_row + 1) * img_w] = pixels[src_row * img_w : (src_row + 1) * img_w]
                        src_row += 1
                pixels = bytes(deint)

            return GIFImage(
                width=img_w,
                height=img_h,
                pixels=pixels,
                palette=active_palette,
                version=ver,
                background_index=bg_idx,
                transparent_index=transparent_index,
                comments=comments,
            )
        else:
            raise ValueError(f"Unknown GIF block tag: 0x{intro:02X}")

    raise ValueError("GIF stream contained no image descriptor")

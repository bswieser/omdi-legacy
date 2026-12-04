"""Cryptography & Legacy Encoders (`omdi/OMDISecurity`, `OMDINet`, `snd2sun`).

Includes:
1. `DESCipher`: Pure-Python educational 16-round 64-bit Feistel DES block cipher
   ported directly from `DES.java` (with ECB and CBC modes + PKCS#7 padding).
   WARNING: DES is cryptographically obsolete (56-bit effective key); provided
   strictly for educational/legacy interoperability.
2. `KeyUtil`: Salted key packer/unpacker (2-byte salt + 8-byte text + 4-bit checksum
   <-> 8-byte key <-> 11-char `[a-zA-Z0-9./]` alphabet), ported from `KeyUtil.java`.
3. `UUCoder`: OMDI 6-bit uuencode/uudecode codec ported from `uucode.java`
   (supports both OMDI's `0x60..0x7A, 0x3B..0x3F, 0x40..0x5F` table and classic POSIX uuencode decode).
4. `SunAudioCodec`: 8-bit unsigned linear PCM <-> Sun `.au` 8-bit mu-law audio encoder/decoder
   and waveform synthesizer ported from `sound2sun.c` & `sunaudio.h`.
"""

from __future__ import annotations

import math
import secrets
import struct
from typing import List, Optional, Tuple


# =============================================================================
# 1. Pure-Python 64-bit DES Block Cipher (`DES.java`)
# =============================================================================

_INITIAL_TR = (
    58, 50, 42, 34, 26, 18, 10, 2,
    60, 52, 44, 36, 28, 20, 12, 4,
    62, 54, 46, 38, 30, 22, 14, 6,
    64, 56, 48, 40, 32, 24, 16, 8,
    57, 49, 41, 33, 25, 17, 9, 1,
    59, 51, 43, 35, 27, 19, 11, 3,
    61, 53, 45, 37, 29, 21, 13, 5,
    63, 55, 47, 39, 31, 23, 15, 7,
)

_FINAL_TR = (
    40, 8, 48, 16, 56, 24, 64, 32,
    39, 7, 47, 15, 55, 23, 63, 31,
    38, 6, 46, 14, 54, 22, 62, 30,
    37, 5, 45, 13, 53, 21, 61, 29,
    36, 4, 44, 12, 52, 20, 60, 28,
    35, 3, 43, 11, 51, 19, 59, 27,
    34, 2, 42, 10, 50, 18, 58, 26,
    33, 1, 41, 9, 49, 17, 57, 25,
)

_ETR = (
    32, 1, 2, 3, 4, 5,
    4, 5, 6, 7, 8, 9,
    8, 9, 10, 11, 12, 13,
    12, 13, 14, 15, 16, 17,
    16, 17, 18, 19, 20, 21,
    20, 21, 22, 23, 24, 25,
    24, 25, 26, 27, 28, 29,
    28, 29, 30, 31, 32, 1,
)

_PTR = (
    16, 7, 20, 21,
    29, 12, 28, 17,
    1, 15, 23, 26,
    5, 18, 31, 10,
    2, 8, 24, 14,
    32, 27, 3, 9,
    19, 13, 30, 6,
    22, 11, 4, 25,
)

_S_BOXES = (
    # S1
    (
        14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7,
        0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
        4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0,
        15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13,
    ),
    # S2
    (
        15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10,
        3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
        0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15,
        13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9,
    ),
    # S3
    (
        10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8,
        13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
        13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7,
        1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12,
    ),
    # S4
    (
        7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15,
        13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
        10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4,
        3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14,
    ),
    # S5
    (
        2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9,
        14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
        4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14,
        11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3,
    ),
    # S6
    (
        12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11,
        10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
        9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6,
        4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13,
    ),
    # S7
    (
        4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1,
        13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
        1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2,
        6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12,
    ),
    # S8
    (
        13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7,
        1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
        7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8,
        2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11,
    ),
)

_KEY_TR1 = (
    57, 49, 41, 33, 25, 17, 9,
    1, 58, 50, 42, 34, 26, 18,
    10, 2, 59, 51, 43, 35, 27,
    19, 11, 3, 60, 52, 44, 36,
    63, 55, 47, 39, 31, 23, 15,
    7, 62, 54, 46, 38, 30, 22,
    14, 6, 61, 53, 45, 37, 29,
    21, 13, 5, 28, 20, 12, 4,
)

_KEY_TR2 = (
    14, 17, 11, 24, 1, 5,
    3, 28, 15, 6, 21, 10,
    23, 19, 12, 4, 26, 8,
    16, 7, 27, 20, 13, 2,
    41, 52, 31, 37, 47, 55,
    30, 40, 51, 45, 33, 48,
    44, 49, 39, 56, 34, 53,
    46, 42, 50, 36, 29, 32,
)

_ROTS = (1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1)


def _bytes_to_bits(data: bytes) -> List[int]:
    bits: List[int] = []
    for b in data:
        for shift in range(7, -1, -1):
            bits.append((b >> shift) & 1)
    return bits


def _bits_to_bytes(bits: List[int]) -> bytes:
    out = bytearray()
    for i in range(0, len(bits), 8):
        val = 0
        for j in range(8):
            val = (val << 1) | bits[i + j]
        out.append(val)
    return bytes(out)


def _permute(bits: List[int], table: Tuple[int, ...]) -> List[int]:
    return [bits[idx - 1] for idx in table]


def _generate_subkeys(key8: bytes) -> List[List[int]]:
    if len(key8) != 8:
        raise ValueError("DES key must be exactly 8 bytes (64 bits)")
    k56 = _permute(_bytes_to_bits(key8), _KEY_TR1)
    left = k56[:28]
    right = k56[28:]
    subkeys: List[List[int]] = []
    for rot in _ROTS:
        left = left[rot:] + left[:rot]
        right = right[rot:] + right[:rot]
        subkeys.append(_permute(left + right, _KEY_TR2))
    return subkeys


def _feistel(r32: List[int], subkey48: List[int]) -> List[int]:
    expanded = _permute(r32, _ETR)
    xored = [expanded[i] ^ subkey48[i] for i in range(48)]
    s_out: List[int] = []
    for k in range(8):
        j = 6 * k
        # Exact S-box row/col index from DES.java
        idx = (
            (xored[j] << 5)
            | (xored[j + 5] << 4)
            | (xored[j + 1] << 3)
            | (xored[j + 2] << 2)
            | (xored[j + 3] << 1)
            | xored[j + 4]
        )
        val = _S_BOXES[k][idx]
        s_out.extend(((val >> 3) & 1, (val >> 2) & 1, (val >> 1) & 1, val & 1))
    return _permute(s_out, _PTR)


def _pkcs7_pad(data: bytes, block_size: int = 8) -> bytes:
    pad_len = block_size - (len(data) % block_size)
    return data + bytes([pad_len] * pad_len)


def _pkcs7_unpad(data: bytes, block_size: int = 8) -> bytes:
    if not data or len(data) % block_size != 0:
        raise ValueError("Invalid padded data length")
    pad_len = data[-1]
    if pad_len < 1 or pad_len > block_size:
        raise ValueError("Invalid PKCS#7 padding byte")
    if data[-pad_len:] != bytes([pad_len] * pad_len):
        raise ValueError("Corrupted PKCS#7 padding")
    return data[:-pad_len]


class DESCipher:
    """Educational 64-bit DES block cipher (`omdi/OMDISecurity/DES.java`)."""

    def __init__(self, key: bytes) -> None:
        if len(key) != 8:
            raise ValueError("DES key must be exactly 8 bytes")
        self.key = bytes(key)
        self._subkeys = _generate_subkeys(self.key)

    def _crypt_block(self, block: bytes, decrypt: bool) -> bytes:
        if len(block) != 8:
            raise ValueError("DES block must be exactly 8 bytes")
        bits = _permute(_bytes_to_bits(block), _INITIAL_TR)
        left = bits[:32]
        right = bits[32:]
        keys = self._subkeys[::-1] if decrypt else self._subkeys
        for subkey in keys:
            f_val = _feistel(right, subkey)
            left, right = right, [left[i] ^ f_val[i] for i in range(32)]
        # Final 32-bit swap before FP (matches `swap()` in DES.java)
        final_bits = _permute(right + left, _FINAL_TR)
        return _bits_to_bytes(final_bits)

    def encrypt_block(self, block: bytes) -> bytes:
        return self._crypt_block(block, decrypt=False)

    def decrypt_block(self, block: bytes) -> bytes:
        return self._crypt_block(block, decrypt=True)

    def encrypt(
        self,
        plaintext: bytes,
        mode: str = "ECB",
        iv: Optional[bytes] = None,
        pad: bool = True,
    ) -> bytes:
        mode_u = mode.upper()
        data = _pkcs7_pad(plaintext, 8) if pad else plaintext
        if len(data) % 8 != 0:
            raise ValueError("Unpadded DES input must be a multiple of 8 bytes")

        out = bytearray()
        if mode_u == "ECB":
            for i in range(0, len(data), 8):
                out.extend(self.encrypt_block(data[i : i + 8]))
        elif mode_u == "CBC":
            if iv is None or len(iv) != 8:
                raise ValueError("CBC mode requires an 8-byte IV")
            prev = iv
            for i in range(0, len(data), 8):
                xored = bytes(data[i + j] ^ prev[j] for j in range(8))
                ct = self.encrypt_block(xored)
                out.extend(ct)
                prev = ct
        else:
            raise ValueError(f"Unsupported DES mode: {mode}")
        return bytes(out)

    def decrypt(
        self,
        ciphertext: bytes,
        mode: str = "ECB",
        iv: Optional[bytes] = None,
        unpad: bool = True,
    ) -> bytes:
        mode_u = mode.upper()
        if len(ciphertext) % 8 != 0:
            raise ValueError("DES ciphertext must be a multiple of 8 bytes")

        out = bytearray()
        if mode_u == "ECB":
            for i in range(0, len(ciphertext), 8):
                out.extend(self.decrypt_block(ciphertext[i : i + 8]))
        elif mode_u == "CBC":
            if iv is None or len(iv) != 8:
                raise ValueError("CBC mode requires an 8-byte IV")
            prev = iv
            for i in range(0, len(ciphertext), 8):
                block = ciphertext[i : i + 8]
                pt = self.decrypt_block(block)
                out.extend(bytes(pt[j] ^ prev[j] for j in range(8)))
                prev = block
        else:
            raise ValueError(f"Unsupported DES mode: {mode}")

        result = bytes(out)
        return _pkcs7_unpad(result, 8) if unpad else result


# =============================================================================
# 2. KeyUtil Salted Key Codec (`omdi/OMDISecurity/KeyUtil.java`)
# =============================================================================

class KeyUtil:
    """Packs 2-char salt + 8-char text + 4-bit checksum <-> 8-byte key <-> 11-char alphabet."""

    ALPHA = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789./"
    _INDEX = {ch: i for i, ch in enumerate(ALPHA)}

    @classmethod
    def alpha_to_index(cls, ch: str) -> int:
        if len(ch) != 1:
            return -1
        return cls._INDEX.get(ch, -1)

    @classmethod
    def index_to_alpha(cls, idx: int) -> str:
        if idx < 0 or idx >= 64:
            raise ValueError(f"Index out of range 0..63: {idx}")
        return cls.ALPHA[idx]

    @classmethod
    def valid_alpha_string(cls, text: str) -> bool:
        return bool(text) and all(ch in cls._INDEX for ch in text)

    @classmethod
    def make_salt(cls) -> str:
        return "".join(cls.ALPHA[secrets.randbelow(64)] for _ in range(2))

    @classmethod
    def make_key(cls, salt: str, text: str) -> bytes:
        """Pack 2-char salt + 8-char text + 4-bit sum checksum into 8 bytes."""
        if len(salt) != 2:
            raise ValueError("salt must be exactly 2 characters from [a-zA-Z0-9./]")
        if len(text) != 8:
            raise ValueError("text must be exactly 8 characters from [a-zA-Z0-9./]")

        vals: List[int] = []
        for ch in salt + text:
            idx = cls._INDEX.get(ch, -1)
            if idx == -1:
                raise ValueError(f"Invalid alphabet character: {ch!r}")
            vals.append(idx)

        cc = sum(vals) & 0xF
        s0, s1, t0, t1, t2, t3, t4, t5, t6, t7 = vals
        return bytes(
            [
                ((s0 << 2) | (s1 >> 4)) & 0xFF,
                ((s1 << 4) | (t0 >> 2)) & 0xFF,
                ((t0 << 6) | t1) & 0xFF,
                ((t2 << 2) | (t3 >> 4)) & 0xFF,
                ((t3 << 4) | (t4 >> 2)) & 0xFF,
                ((t4 << 6) | t5) & 0xFF,
                ((t6 << 2) | (t7 >> 4)) & 0xFF,
                ((t7 << 4) | cc) & 0xFF,
            ]
        )

    @classmethod
    def break_key(cls, key: bytes) -> Tuple[str, str]:
        """Unpack 8-byte key into `(salt, text)` and verify the 4-bit checksum."""
        if len(key) != 8:
            raise ValueError("key must be exactly 8 bytes")
        k = key
        indices = [
            (k[0] >> 2) & 0x3F,
            (((k[0] & 0x03) << 4) | ((k[1] >> 4) & 0x0F)) & 0x3F,
            (((k[1] & 0x0F) << 2) | ((k[2] >> 6) & 0x03)) & 0x3F,
            k[2] & 0x3F,
            (k[3] >> 2) & 0x3F,
            (((k[3] & 0x03) << 4) | ((k[4] >> 4) & 0x0F)) & 0x3F,
            (((k[4] & 0x0F) << 2) | ((k[5] >> 6) & 0x03)) & 0x3F,
            k[5] & 0x3F,
            (k[6] >> 2) & 0x3F,
            (((k[6] & 0x03) << 4) | ((k[7] >> 4) & 0x0F)) & 0x3F,
        ]
        expected_cc = sum(indices) & 0xF
        actual_cc = k[7] & 0xF
        if expected_cc != actual_cc:
            raise ValueError(f"KeyUtil checksum mismatch: expected {expected_cc:#x}, got {actual_cc:#x}")

        chars = "".join(cls.ALPHA[i] for i in indices)
        return chars[:2], chars[2:]

    @classmethod
    def key_to_alpha(cls, key: bytes) -> str:
        """Encode an 8-byte key to an 11-character printable string."""
        if len(key) != 8:
            raise ValueError("key must be exactly 8 bytes")
        k = key
        r0 = (k[0] >> 2) & 0x3F
        r1 = (((k[0] & 0x03) << 4) | ((k[1] >> 4) & 0x0F)) & 0x3F
        r2 = (((k[1] & 0x0F) << 2) | ((k[2] >> 6) & 0x03)) & 0x3F
        r3 = k[2] & 0x3F
        r4 = (k[3] >> 2) & 0x3F
        r5 = (((k[3] & 0x03) << 4) | ((k[4] >> 4) & 0x0F)) & 0x3F
        r6 = (((k[4] & 0x0F) << 2) | ((k[5] >> 6) & 0x03)) & 0x3F
        r7 = k[5] & 0x3F
        r8 = (k[6] >> 2) & 0x3F
        r9 = (((k[6] & 0x03) << 4) | ((k[7] >> 4) & 0x0F)) & 0x3F
        r10 = (((k[7] & 0x0F) << 2) | (r9 & 0x03)) & 0x3F  # exact bottom-2-bit pattern from KeyUtil.java
        return "".join(cls.ALPHA[i] for i in (r0, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10))

    @classmethod
    def alpha_to_key(cls, alpha: str) -> bytes:
        """Decode an 11-character alphabet string back to an 8-byte key."""
        if len(alpha) != 11:
            raise ValueError("alpha string must be exactly 11 characters")
        r: List[int] = []
        for ch in alpha:
            idx = cls._INDEX.get(ch, -1)
            if idx == -1:
                raise ValueError(f"Invalid alphabet character: {ch!r}")
            r.append(idx)
        return bytes(
            [
                ((r[0] << 2) | (r[1] >> 4)) & 0xFF,
                ((r[1] << 4) | (r[2] >> 2)) & 0xFF,
                ((r[2] << 6) | r[3]) & 0xFF,
                ((r[4] << 2) | (r[5] >> 4)) & 0xFF,
                ((r[5] << 4) | (r[6] >> 2)) & 0xFF,
                ((r[6] << 6) | r[7]) & 0xFF,
                ((r[8] << 2) | (r[9] >> 4)) & 0xFF,
                ((r[9] << 4) | (r[10] >> 2)) & 0xFF,
            ]
        )


# =============================================================================
# 3. UUCoder (`omdi/OMDINet/uucode.java`)
# =============================================================================

class UUCoder:
    """OMDI UUCoder (`uucode.java`): 45-byte framed uuencode/uudecode."""

    # Exact 64-byte table from uucode.java:
    # 0x60..0x7A (`a-z), 0x3B..0x3F (;<=>?), 0x40..0x5F (@A-Z[\]^_)
    TABLE: Tuple[str, ...] = tuple(
        chr(c)
        for c in (
            0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6A, 0x6B, 0x6C, 0x6D, 0x6E, 0x6F,
            0x70, 0x71, 0x72, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7A, 0x3B, 0x3C, 0x3D, 0x3E, 0x3F,
            0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4A, 0x4B, 0x4C, 0x4D, 0x4E, 0x4F,
            0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5A, 0x5B, 0x5C, 0x5D, 0x5E, 0x5F,
        )
    )

    VERSION = "0.9 (C) 1997 OMDI"

    @classmethod
    def encode(cls, data: bytes) -> str:
        """Encode arbitrary bytes into OMDI uuencoded text (45 bytes per line + terminator)."""
        t = cls.TABLE
        lines: List[str] = []
        offset = 0
        total = len(data)
        while offset < total:
            chunk = data[offset : offset + 45]
            offset += len(chunk)
            out_chars = [t[len(chunk)]]
            i = 0
            rem = len(chunk)
            while rem > 0:
                if rem == 1:
                    b0 = chunk[i]
                    out_chars.append(t[(b0 >> 2) & 0x3F])
                    out_chars.append(t[(b0 << 4) & 0x3F])
                    i += 1
                    rem -= 1
                elif rem == 2:
                    b0, b1 = chunk[i], chunk[i + 1]
                    out_chars.append(t[(b0 >> 2) & 0x3F])
                    out_chars.append(t[((b0 << 4) | (b1 >> 4)) & 0x3F])
                    out_chars.append(t[(b1 << 2) & 0x3F])
                    i += 2
                    rem -= 2
                else:
                    b0, b1, b2 = chunk[i], chunk[i + 1], chunk[i + 2]
                    out_chars.append(t[(b0 >> 2) & 0x3F])
                    out_chars.append(t[((b0 << 4) | (b1 >> 4)) & 0x3F])
                    out_chars.append(t[((b1 << 2) | (b2 >> 6)) & 0x3F])
                    out_chars.append(t[b2 & 0x3F])
                    i += 3
                    rem -= 3
            lines.append("".join(out_chars))
        lines.append(t[0])
        return "\n".join(lines) + "\n"

    @staticmethod
    def _dec1(ch: str) -> int:
        return (((ord(ch) | 0x80) - 0x20) & 0x3F)

    @classmethod
    def decode(cls, text: str) -> bytes:
        """Decode OMDI (or POSIX) uuencoded text back to bytes."""
        out = bytearray()
        for raw_line in text.splitlines():
            if not raw_line:
                continue
            count = cls._dec1(raw_line[0])
            if count == 0:
                break
            pos = 1
            rem = count
            while rem > 0:
                if rem == 1:
                    if pos + 2 > len(raw_line):
                        raise ValueError("short uuencoded line")
                    r0 = cls._dec1(raw_line[pos])
                    r1 = cls._dec1(raw_line[pos + 1])
                    out.append(((r0 << 2) | (r1 >> 4)) & 0xFF)
                    pos += 2
                    rem -= 1
                elif rem == 2:
                    if pos + 3 > len(raw_line):
                        raise ValueError("short uuencoded line")
                    r0 = cls._dec1(raw_line[pos])
                    r1 = cls._dec1(raw_line[pos + 1])
                    r2 = cls._dec1(raw_line[pos + 2])
                    out.append(((r0 << 2) | (r1 >> 4)) & 0xFF)
                    out.append(((r1 << 4) | (r2 >> 2)) & 0xFF)
                    pos += 3
                    rem -= 2
                else:
                    if pos + 4 > len(raw_line):
                        raise ValueError("short uuencoded line")
                    r0 = cls._dec1(raw_line[pos])
                    r1 = cls._dec1(raw_line[pos + 1])
                    r2 = cls._dec1(raw_line[pos + 2])
                    r3 = cls._dec1(raw_line[pos + 3])
                    out.append(((r0 << 2) | (r1 >> 4)) & 0xFF)
                    out.append(((r1 << 4) | (r2 >> 2)) & 0xFF)
                    out.append(((r2 << 6) | r3) & 0xFF)
                    pos += 4
                    rem -= 3
        return bytes(out)


# =============================================================================
# 4. Sun .au 8-bit mu-law Audio Codec (`sound2sun.c` & `sunaudio.h`)
# =============================================================================

# Exact 256-entry 8-bit unsigned linear PCM -> Sun 8-bit mu-law lookup table from sound2sun.c
UTAB_LINEAR8_TO_MULAW: Tuple[int, ...] = (
    0x9F, 0x9F, 0x9F, 0xA0, 0xA0, 0xA0, 0xA0, 0xA1, 0xA1, 0xA1, 0xA1, 0xA2, 0xA2, 0xA2, 0xA2, 0xA3,
    0xA3, 0xA3, 0xA3, 0xA4, 0xA4, 0xA4, 0xA4, 0xA5, 0xA5, 0xA5, 0xA5, 0xA6, 0xA6, 0xA6, 0xA6, 0xA7,
    0xA7, 0xA7, 0xA7, 0xA8, 0xA8, 0xA8, 0xA8, 0xA9, 0xA9, 0xA9, 0xA9, 0xAA, 0xAA, 0xAA, 0xAA, 0xAB,
    0xAB, 0xAB, 0xAB, 0xAC, 0xAC, 0xAC, 0xAC, 0xAD, 0xAD, 0xAD, 0xAD, 0xAE, 0xAE, 0xAE, 0xAE, 0xAF,
    0xAF, 0xAF, 0xAF, 0xB0, 0xB0, 0xB1, 0xB1, 0xB2, 0xB2, 0xB3, 0xB3, 0xB4, 0xB4, 0xB5, 0xB5, 0xB6,
    0xB6, 0xB7, 0xB7, 0xB8, 0xB8, 0xB9, 0xB9, 0xBA, 0xBA, 0xBB, 0xBB, 0xBC, 0xBC, 0xBD, 0xBD, 0xBE,
    0xBE, 0xBF, 0xBF, 0xC0, 0xC1, 0xC2, 0xC3, 0xC4, 0xC5, 0xC6, 0xC7, 0xC8, 0xC9, 0xCA, 0xCB, 0xCC,
    0xCD, 0xCE, 0xCF, 0xD1, 0xD3, 0xD5, 0xD7, 0xD9, 0xDB, 0xDD, 0xDF, 0xE3, 0xE7, 0xEB, 0xEF, 0xF7,
    0xFF, 0x77, 0x6F, 0x6B, 0x67, 0x63, 0x5F, 0x5D, 0x5B, 0x59, 0x57, 0x55, 0x53, 0x51, 0x4F, 0x4E,
    0x4D, 0x4C, 0x4B, 0x4A, 0x49, 0x48, 0x47, 0x46, 0x45, 0x44, 0x43, 0x42, 0x41, 0x40, 0x3F, 0x3F,
    0x3E, 0x3E, 0x3D, 0x3D, 0x3C, 0x3C, 0x3B, 0x3B, 0x3A, 0x3A, 0x39, 0x39, 0x38, 0x38, 0x37, 0x37,
    0x36, 0x36, 0x35, 0x35, 0x34, 0x34, 0x33, 0x33, 0x32, 0x32, 0x31, 0x31, 0x30, 0x30, 0x2F, 0x2F,
    0x2F, 0x2F, 0x2E, 0x2E, 0x2E, 0x2E, 0x2D, 0x2D, 0x2D, 0x2D, 0x2C, 0x2C, 0x2C, 0x2C, 0x2B, 0x2B,
    0x2B, 0x2B, 0x2A, 0x2A, 0x2A, 0x2A, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x27, 0x27,
    0x27, 0x27, 0x26, 0x26, 0x26, 0x26, 0x25, 0x25, 0x25, 0x25, 0x24, 0x24, 0x24, 0x24, 0x23, 0x23,
    0x23, 0x23, 0x22, 0x22, 0x22, 0x22, 0x21, 0x21, 0x21, 0x21, 0x20, 0x20, 0x20, 0x20, 0x1F, 0x1F,
)


class SunAudioCodec:
    """Sun `.au` (`SNDSoundStruct`) 8-bit mu-law audio encoder/decoder (`sound2sun.c`)."""

    SND_MAGIC = b".snd"
    SND_FORMAT_MULAW_8 = 1
    SND_FORMAT_LINEAR_8 = 2
    SND_FORMAT_LINEAR_16 = 3

    @staticmethod
    def linear8_to_mulaw(
        pcm8: bytes,
        src_rate: int = 8000,
        dst_rate: int = 8000,
    ) -> bytes:
        """Convert 8-bit unsigned linear PCM (0..255, center 128) to 8-bit mu-law.

        When `src_rate != dst_rate` (e.g. legacy Mac 22050 Hz -> Sun 8000 Hz),
        performs nearest-neighbor resampling using `step = src_rate / dst_rate`.
        """
        if src_rate <= 0 or dst_rate <= 0:
            raise ValueError("Sample rates must be positive")
        if src_rate == dst_rate:
            return bytes(UTAB_LINEAR8_TO_MULAW[b] for b in pcm8)

        step = src_rate / dst_rate
        size = len(pcm8)
        out_len = int(size / step)
        out = bytearray(out_len)
        for i in range(out_len):
            idx = min(size - 1, int(i * step))
            out[i] = UTAB_LINEAR8_TO_MULAW[pcm8[idx]]
        return bytes(out)

    @staticmethod
    def mulaw_byte_to_pcm16(u_byte: int) -> int:
        """Standard G.711 mu-law byte -> signed 16-bit linear PCM sample (-32124..+32124)."""
        u = (~u_byte) & 0xFF
        sign = u & 0x80
        exponent = (u >> 4) & 0x07
        mantissa = u & 0x0F
        sample = ((mantissa << 3) + 0x84) << exponent
        sample -= 0x84
        return -sample if sign else sample

    @classmethod
    def mulaw_to_linear8(cls, mulaw_data: bytes) -> bytes:
        """Decode 8-bit mu-law samples to 8-bit unsigned linear PCM (0..255, center 128)."""
        out = bytearray()
        for b in mulaw_data:
            s16 = cls.mulaw_byte_to_pcm16(b)
            # Map signed ~[-8031..+8031] / [-32124..+32124] (utab encodes ~[-8031..+8031] range into 8-bit)
            # Scale using full G.711 range or utab range: note utab[0x00]=0x9F (-8031/4? Let's check exact!)
            # Actually utab[0x00]=0x9F -> exp=6, mant=0 -> -((0+132)<<6 - 132) = -(8448-132) = -8316;
            # utab[0xFF]=0x1F -> +8316! Scaling by 128 / 8316 restores original 8-bit linear amplitude cleanly!
            val = int(round(128.0 + (s16 / 8316.0) * 127.0))
            out.append(max(0, min(255, val)))
        return bytes(out)

    @classmethod
    def mulaw_to_float(cls, mulaw_data: bytes) -> List[float]:
        """Decode 8-bit mu-law bytes to normalized float samples in [-1.0, 1.0]."""
        return [max(-1.0, min(1.0, cls.mulaw_byte_to_pcm16(b) / 8316.0)) for b in mulaw_data]

    @classmethod
    def encode_au(
        cls,
        pcm8: bytes,
        sample_rate: int = 8000,
        src_rate: Optional[int] = None,
        channels: int = 1,
        info: bytes = b"OMDI",
    ) -> bytes:
        """Encode 8-bit unsigned linear PCM into a Sun `.au` 8-bit mu-law file."""
        in_rate = src_rate if src_rate is not None else sample_rate
        mulaw = cls.linear8_to_mulaw(pcm8, src_rate=in_rate, dst_rate=sample_rate)
        # Pad info to at least 4 bytes and 4-byte aligned
        info_bytes = info if len(info) >= 4 else info.ljust(4, b"\x00")
        if len(info_bytes) % 4 != 0:
            info_bytes += b"\x00" * (4 - (len(info_bytes) % 4))
        data_offset = 24 + len(info_bytes)
        header = struct.pack(
            ">4sIIIII",
            cls.SND_MAGIC,
            data_offset,
            len(mulaw),
            cls.SND_FORMAT_MULAW_8,
            sample_rate,
            channels,
        ) + info_bytes
        return header + mulaw

    @classmethod
    def decode_au(cls, au_bytes: bytes) -> dict:
        """Parse a Sun `.au` header and decode its 8-bit mu-law (or linear8) payload."""
        if len(au_bytes) < 24:
            raise ValueError("Sun .au data shorter than 24-byte header")
        magic, data_offset, data_size, data_format, sample_rate, channels = struct.unpack(
            ">4sIIIII", au_bytes[:24]
        )
        if magic != cls.SND_MAGIC:
            raise ValueError(f"Invalid Sun .au magic: {magic!r}")
        if data_offset < 24 or data_offset > len(au_bytes):
            raise ValueError(f"Invalid data offset: {data_offset}")
        info = au_bytes[24:data_offset]
        payload = (
            au_bytes[data_offset : data_offset + data_size]
            if data_size != 0xFFFFFFFF
            else au_bytes[data_offset:]
        )
        if data_format == cls.SND_FORMAT_MULAW_8:
            pcm8 = cls.mulaw_to_linear8(payload)
        elif data_format == cls.SND_FORMAT_LINEAR_8:
            pcm8 = bytes((b + 128) & 0xFF for b in payload)
        else:
            pcm8 = b""
        return {
            "magic": magic.decode("ascii"),
            "data_offset": data_offset,
            "data_size": len(payload),
            "data_format": data_format,
            "sample_rate": sample_rate,
            "channels": channels,
            "info": info.rstrip(b"\x00").decode("latin-1", errors="replace"),
            "duration_s": round(len(payload) / (sample_rate * max(1, channels)), 6) if sample_rate else 0.0,
            "mulaw_bytes": payload,
            "pcm8_bytes": pcm8,
        }

    @classmethod
    def synthesize_tone_pcm8(
        cls,
        freq_hz: float = 440.0,
        duration_s: float = 0.5,
        waveform: str = "sine",
        sample_rate: int = 8000,
        amplitude: float = 0.85,
    ) -> bytes:
        """Generate 8-bit unsigned linear PCM for a test tone (sine/square/triangle/sawtooth/chirp)."""
        n_samples = max(1, int(round(duration_s * sample_rate)))
        amp = max(0.0, min(1.0, amplitude))
        wf = waveform.lower()
        out = bytearray(n_samples)
        for i in range(n_samples):
            t = i / sample_rate
            phase = (freq_hz * t) % 1.0
            if wf == "sine":
                s = math.sin(2.0 * math.pi * freq_hz * t)
            elif wf == "square":
                s = 1.0 if phase < 0.5 else -1.0
            elif wf == "triangle":
                s = 4.0 * abs(phase - 0.5) - 1.0
            elif wf == "sawtooth":
                s = 2.0 * phase - 1.0
            elif wf == "chirp":
                f_inst = freq_hz * (1.0 + t / max(duration_s, 1e-6))
                s = math.sin(2.0 * math.pi * f_inst * t)
            else:
                raise ValueError(f"Unsupported waveform: {waveform}")
            # Gentle fade-in/out envelope (5ms) to avoid clicks
            env = 1.0
            fade = max(1, int(0.005 * sample_rate))
            if i < fade:
                env = i / fade
            elif i > n_samples - fade:
                env = (n_samples - i) / fade
            sample_u8 = int(round(128.0 + s * amp * env * 127.0))
            out[i] = max(0, min(255, sample_u8))
        return bytes(out)

    @classmethod
    def synthesize_tone_au(
        cls,
        freq_hz: float = 440.0,
        duration_s: float = 0.5,
        waveform: str = "sine",
        sample_rate: int = 8000,
        amplitude: float = 0.85,
    ) -> bytes:
        pcm8 = cls.synthesize_tone_pcm8(
            freq_hz=freq_hz,
            duration_s=duration_s,
            waveform=waveform,
            sample_rate=sample_rate,
            amplitude=amplitude,
        )
        return cls.encode_au(pcm8, sample_rate=sample_rate, info=b"\xa9BW\x00")

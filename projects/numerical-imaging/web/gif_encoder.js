/**
 * Pure-JS GIF89a 12-bit LZW Encoder & Decoder
 * Modernized from OMDI Java GIF library (`GIFCompress.java`, `GIFController.java`, `Primary8ColorTable.java`).
 */

export const PRIMARY_8_PALETTE = [
  [0x00, 0x00, 0x00], // BLACK
  [0xff, 0x00, 0x00], // RED
  [0x00, 0xff, 0x00], // GREEN
  [0x00, 0x00, 0xff], // BLUE
  [0xff, 0xff, 0x00], // YELLOW
  [0xff, 0x00, 0xff], // MAGENTA
  [0x00, 0xff, 0xff], // CYAN
  [0xff, 0xff, 0xff], // WHITE
];

export const GRAYSCALE_256_PALETTE = Array.from({ length: 256 }, (_, i) => [i, i, i]);

export function lzwCompress(pixels, minCodeSize) {
  if (minCodeSize < 2 || minCodeSize > 8) {
    throw new Error('minCodeSize must be in [2, 8]');
  }
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const maxTableSize = 4096;
  const initBits = minCodeSize + 1;

  let nBits = initBits;
  let maxCode = (1 << nBits) - 1;
  let freeEnt = clearCode + 2;
  let clearFlag = false;

  const out = [];
  let curAccum = 0;
  let curBits = 0;

  function emit(code) {
    curAccum |= code << curBits;
    curBits += nBits;
    while (curBits >= 8) {
      out.push(curAccum & 0xff);
      curAccum >>>= 8;
      curBits -= 8;
    }

    if (freeEnt > maxCode || clearFlag) {
      if (clearFlag) {
        nBits = initBits;
        maxCode = (1 << nBits) - 1;
        clearFlag = false;
      } else {
        nBits++;
        maxCode = nBits === 12 ? maxTableSize : (1 << nBits) - 1;
      }
    }

    if (code === eoiCode) {
      while (curBits > 0) {
        out.push(curAccum & 0xff);
        curAccum >>>= 8;
        curBits -= 8;
      }
    }
  }

  emit(clearCode);
  if (pixels.length === 0) {
    emit(eoiCode);
    return new Uint8Array(out);
  }

  // Open-addressed hash table / JS Map for (ent << 8) | c -> code
  const table = new Map();
  const maskVal = (1 << minCodeSize) - 1;
  let ent = pixels[0] & maskVal;

  for (let i = 1; i < pixels.length; i++) {
    const c = pixels[i] & maskVal;
    const key = (ent << 8) | c;
    const found = table.get(key);
    if (found !== undefined) {
      ent = found;
    } else {
      emit(ent);
      ent = c;
      if (freeEnt < maxTableSize) {
        table.set(key, freeEnt++);
      } else {
        table.clear();
        freeEnt = clearCode + 2;
        clearFlag = true;
        emit(clearCode);
      }
    }
  }

  emit(ent);
  emit(eoiCode);
  return new Uint8Array(out);
}

export function lzwDecompress(compressed, minCodeSize, expectedPixels = null) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const maxTableSize = 4096;

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let bytePos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  function readCode() {
    while (bitCount < codeSize) {
      if (bytePos >= compressed.length) return -1;
      bitBuf |= compressed[bytePos++] << bitCount;
      bitCount += 8;
    }
    const code = bitBuf & ((1 << codeSize) - 1);
    bitBuf >>>= codeSize;
    bitCount -= codeSize;
    return code;
  }

  let dict = [];
  function resetTable() {
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
    dict = new Array(clearCode + 2);
    for (let i = 0; i < clearCode; i++) dict[i] = [i];
    dict[clearCode] = [];
    dict[eoiCode] = [];
  }
  resetTable();

  const out = [];
  let prev = null;

  while (true) {
    const code = readCode();
    if (code === -1 || code === eoiCode) break;
    if (code === clearCode) {
      resetTable();
      prev = null;
      continue;
    }
    let entry;
    if (code < dict.length) {
      entry = dict[code];
    } else if (code === nextCode && prev !== null) {
      entry = prev.concat(prev[0]);
    } else {
      throw new Error(`Invalid LZW code ${code} (table size ${dict.length})`);
    }
    for (let k = 0; k < entry.length; k++) out.push(entry[k]);
    if (prev !== null && nextCode < maxTableSize) {
      dict.push(prev.concat(entry[0]));
      nextCode++;
      if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
    }
    prev = entry;
    if (expectedPixels !== null && out.length >= expectedPixels) break;
  }

  return new Uint8Array(expectedPixels !== null ? out.slice(0, expectedPixels) : out);
}

function pushSubBlocks(buf, data) {
  let pos = 0;
  while (pos < data.length) {
    const len = Math.min(255, data.length - pos);
    buf.push(len);
    for (let i = 0; i < len; i++) buf.push(data[pos + i]);
    pos += len;
  }
  buf.push(0x00);
}

export function encodeGIF89a({
  width,
  height,
  pixels,
  palette = GRAYSCALE_256_PALETTE,
  backgroundIndex = 0,
  transparentIndex = null,
  comment = null,
}) {
  if (pixels.length !== width * height) {
    throw new Error(`Expected ${width * height} pixels, got ${pixels.length}`);
  }
  const colorBits = Math.max(1, Math.ceil(Math.log2(Math.max(2, palette.length))));
  const tableLen = 1 << colorBits;
  const gctSizeExp = colorBits - 1;
  const minCodeSize = Math.max(2, colorBits);

  const out = [];
  // Header "GIF89a"
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
  // Logical Screen Descriptor
  out.push(width & 0xff, (width >> 8) & 0xff);
  out.push(height & 0xff, (height >> 8) & 0xff);
  const packed = 0x80 | (((colorBits - 1) & 0x07) << 4) | (gctSizeExp & 0x07);
  out.push(packed, backgroundIndex & 0xff, 0x00);

  // Global Color Table
  for (let i = 0; i < tableLen; i++) {
    const rgb = i < palette.length ? palette[i] : [0, 0, 0];
    out.push(rgb[0] & 0xff, rgb[1] & 0xff, rgb[2] & 0xff);
  }

  // Optional Comment Extension
  if (comment) {
    out.push(0x21, 0xfe);
    const bytes = new TextEncoder().encode(comment);
    pushSubBlocks(out, bytes);
  }

  // Optional Graphic Control Extension
  if (transparentIndex !== null && transparentIndex !== undefined) {
    out.push(0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, transparentIndex & 0xff, 0x00);
  }

  // Image Descriptor
  out.push(0x2c, 0x00, 0x00, 0x00, 0x00);
  out.push(width & 0xff, (width >> 8) & 0xff);
  out.push(height & 0xff, (height >> 8) & 0xff);
  out.push(0x00);

  // LZW Image Data
  out.push(minCodeSize);
  const lzw = lzwCompress(pixels, minCodeSize);
  pushSubBlocks(out, lzw);

  // Trailer
  out.push(0x3b);
  return new Uint8Array(out);
}

export function decodeGIF89a(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const header = String.fromCharCode(...data.subarray(0, 6));
  if (header !== 'GIF89a' && header !== 'GIF87a') {
    throw new Error(`Invalid GIF header: ${header}`);
  }
  let pos = 6;
  const readU16 = () => {
    const v = data[pos] | (data[pos + 1] << 8);
    pos += 2;
    return v;
  };
  readU16(); // lsdW
  readU16(); // lsdH
  const packed = data[pos++];
  const bgIndex = data[pos++];
  pos++; // aspect

  const palette = [];
  if (packed & 0x80) {
    const gctSize = 1 << ((packed & 0x07) + 1);
    for (let i = 0; i < gctSize; i++) {
      palette.push([data[pos++], data[pos++], data[pos++]]);
    }
  }

  const readSubBlocks = () => {
    const chunks = [];
    while (pos < data.length) {
      const len = data[pos++];
      if (len === 0) break;
      for (let i = 0; i < len; i++) chunks.push(data[pos++]);
    }
    return new Uint8Array(chunks);
  };

  const comments = [];
  let transparentIndex = null;

  while (pos < data.length) {
    const tag = data[pos++];
    if (tag === 0x3b) break;
    if (tag === 0x21) {
      const label = data[pos++];
      if (label === 0xf9) {
        const size = data[pos++];
        const gcePacked = data[pos];
        if (gcePacked & 0x01) transparentIndex = data[pos + 3];
        pos += size + 1;
      } else if (label === 0xfe) {
        comments.push(new TextDecoder().decode(readSubBlocks()));
      } else {
        if (label === 0xff || label === 0x01) pos += 1 + data[pos];
        readSubBlocks();
      }
    } else if (tag === 0x2c) {
      readU16(); // left
      readU16(); // top
      const width = readU16();
      const height = readU16();
      const imgPacked = data[pos++];
      let activePal = palette;
      if (imgPacked & 0x80) {
        const lctSize = 1 << ((imgPacked & 0x07) + 1);
        activePal = [];
        for (let i = 0; i < lctSize; i++) activePal.push([data[pos++], data[pos++], data[pos++]]);
      }
      const minCodeSize = data[pos++];
      const comp = readSubBlocks();
      const pixels = lzwDecompress(comp, minCodeSize, width * height);
      return {
        version: header.slice(3),
        width,
        height,
        pixels,
        palette: activePal,
        backgroundIndex: bgIndex,
        transparentIndex,
        comments,
      };
    }
  }
  throw new Error('No image descriptor found in GIF');
}

export function createGIFBlob(opts) {
  const bytes = encodeGIF89a(opts);
  return new Blob([bytes], { type: 'image/gif' });
}

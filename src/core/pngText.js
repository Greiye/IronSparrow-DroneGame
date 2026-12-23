/* PNG text chunks: the photo's debug bundle rides inside the image as an iTXt chunk (UTF-8,
   uncompressed), so one file carries both the picture and the state it shows. No DOM: unit-tested
   in node, and read back by tools/bundle.cjs. */

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
let CRC_TABLE = null;
function crcTable() {
  if (CRC_TABLE) return CRC_TABLE;
  CRC_TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[n] = c >>> 0;
  }
  return CRC_TABLE;
}
export function crc32(bytes, start = 0, end = bytes.length) {
  const t = crcTable();
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function isPng(bytes) { return bytes.length > 8 && SIG.every((b, i) => bytes[i] === b); }

/** A new PNG with an iTXt chunk (keyword, UTF-8 text) inserted right after IHDR. */
export function addTextChunk(png, keyword, text) {
  if (!isPng(png)) throw new Error('not a PNG');
  const enc = new TextEncoder();
  const kw = enc.encode(keyword), body = enc.encode(text);
  // keyword \0, compression flag 0, method 0, language tag "" \0, translated keyword "" \0, text
  const data = new Uint8Array(kw.length + 5 + body.length);
  data.set(kw, 0);
  data.set(body, kw.length + 5);
  const chunk = new Uint8Array(12 + data.length);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, data.length);
  chunk.set([105, 84, 88, 116], 4); // "iTXt"
  chunk.set(data, 8);
  dv.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length));
  const ihdrEnd = 8 + 12 + new DataView(png.buffer, png.byteOffset).getUint32(8); // signature + IHDR
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, ihdrEnd), 0);
  out.set(chunk, ihdrEnd);
  out.set(png.subarray(ihdrEnd), ihdrEnd + chunk.length);
  return out;
}

/** Every tEXt / iTXt chunk in a PNG, as { keyword: text }. */
export function readTextChunks(png) {
  if (!isPng(png)) throw new Error('not a PNG');
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength), dec = new TextDecoder(), out = {};
  for (let p = 8; p + 12 <= png.length;) {
    const len = dv.getUint32(p), type = String.fromCharCode(...png.subarray(p + 4, p + 8)), d = png.subarray(p + 8, p + 8 + len);
    if (type === 'tEXt' || type === 'iTXt') {
      const z = d.indexOf(0), kw = dec.decode(d.subarray(0, z));
      if (type === 'tEXt') out[kw] = String.fromCharCode(...d.subarray(z + 1));
      else {
        let q = z + 3; // flag, method
        q = d.indexOf(0, q) + 1; q = d.indexOf(0, q) + 1; // language tag, translated keyword
        if (d[z + 1] === 0) out[kw] = dec.decode(d.subarray(q));
      }
    }
    if (type === 'IEND') break;
    p += 12 + len;
  }
  return out;
}

export const BUNDLE_KEY = 'ironsparrow-bundle';

// Photo bundle: the PNG iTXt chunk round-trips, and the scrub keeps names and session ids out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, addTextChunk, readTextChunks, isPng, BUNDLE_KEY } from '../../src/core/pngText.js';
import { scrub, footerText, photoName, stamp } from '../../src/core/bundle.js';

// A 1x1 PNG skeleton: signature, IHDR, IEND (enough for chunk surgery; not decoded here).
function tinyPng() {
  const chunk = (type, data) => {
    const c = new Uint8Array(12 + data.length), dv = new DataView(c.buffer);
    dv.setUint32(0, data.length); c.set([...type].map((ch) => ch.charCodeAt(0)), 4); c.set(data, 8);
    dv.setUint32(8 + data.length, crc32(c, 4, 8 + data.length)); return c;
  };
  const ihdr = new Uint8Array(13); new DataView(ihdr.buffer).setUint32(0, 1); new DataView(ihdr.buffer).setUint32(4, 1); ihdr[8] = 8; ihdr[9] = 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

test('crc32 matches the PNG reference value for IEND', () => {
  assert.equal(crc32(new TextEncoder().encode('IEND')), 0xae426082);
});

test('a bundle round-trips through an iTXt chunk, UTF-8 included', () => {
  const png = tinyPng(), text = JSON.stringify({ ward: { mission: 'Quench the Forges ⚡', seed: 42 } });
  const out = addTextChunk(png, BUNDLE_KEY, text);
  assert.ok(isPng(out));
  assert.equal(out.length, png.length + 12 + BUNDLE_KEY.length + 5 + new TextEncoder().encode(text).length);
  assert.equal(readTextChunks(out)[BUNDLE_KEY], text);
  // the chunk sits right after IHDR, and every chunk CRC is valid
  const dv = new DataView(out.buffer);
  for (let p = 8; p < out.length;) { const len = dv.getUint32(p); assert.equal(dv.getUint32(p + 8 + len), crc32(out, p + 4, p + 8 + len)); p += 12 + len; }
  assert.equal(String.fromCharCode(...out.subarray(37, 41)), 'iTXt');
});

test('non-PNG input is refused', () => {
  assert.throws(() => addTextChunk(new Uint8Array(20), 'k', 'v'));
});

test('scrub drops names, room codes and peer ids at any depth, and survives cycles', () => {
  const a = { pilot: 'Ada', settings: { pilot: 'Ada', fov: 80 }, net: { room: 'XKCD', peers: ['p1'], peerId: 'p2' }, list: [{ name: 'x', hp: 3 }], f: () => 1 };
  a.self = a;
  const s = scrub(a);
  assert.equal(JSON.stringify(s).includes('Ada'), false);
  assert.equal(JSON.stringify(s).includes('XKCD'), false);
  assert.deepEqual(s.settings, { fov: 80 });
  assert.deepEqual(s.list, [{ hp: 3 }]);
  assert.equal(s.f, undefined); assert.equal(s.self, undefined);
});

test('footer and file name read the bundle', () => {
  const b = { version: '0.2.0', commit: 'abc1234', time: '2026-12-23T14:02:05.000Z', side: 'falconer', ward: { index: 1, seed: 99, mission: 'Harrowing', time: 'night' }, perf: { fps: 57.6 } };
  const f = footerText(b);
  assert.equal(f.left, 'IRON SPARROW · Ward 2 · seed 99 · Harrowing · night · Falconers');
  assert.equal(f.right, 'v0.2.0 abc1234 · 58 fps · 2026-12-23 14:02');
  const d = new Date(2026, 11, 23, 14, 2, 5);
  assert.equal(stamp(d), '20261223-140205');
  assert.equal(photoName(b, d), 'ironsparrow-w2-20261223-140205.png');
});

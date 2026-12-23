// The recorder's own logic with a stand-in canvas and encoder: it starts, keeps N seconds, restarts on
// another length or a resize, starts again after an encoder error and saves a readable file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Input, ALL_FORMATS, BufferSource } from 'mediabunny';

const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
const stand = { document: { createElement: () => ({ getContext: () => ctx2d }) } };
stand.VideoFrame = class { constructor(c, { timestamp }) { this.timestamp = timestamp; } close() {} };
stand.VideoEncoder = class {
  static last = null;
  static async isConfigSupported(c) { return { supported: c.codec === 'vp8' && c.hardwareAcceleration !== 'prefer-hardware' }; }
  constructor(cb) { this.cb = cb; this.state = 'unconfigured'; this.encodeQueueSize = 0; stand.VideoEncoder.last = this; }
  configure(c) { this.state = 'configured'; this.c = c; }
  encode(f, { keyFrame }) {
    this.cb.output({ byteLength: 40, type: keyFrame ? 'key' : 'delta', timestamp: f.timestamp, duration: null, copyTo: (d) => d.fill(1) },
      { decoderConfig: { codec: 'vp8', codedWidth: this.c.width, codedHeight: this.c.height } });
  }
  async flush() {}
  close() { this.state = 'closed'; }
};
Object.assign(globalThis, stand);
const { Clips } = await import('../../src/ui/clip.js');

const gl = { clientWidth: 1920, clientHeight: 1080 }, footer = () => ({ left: 'l', right: 'r' });
let now = 1000;
const run = async (c, secs, opts = {}) => { for (let i = 0; i < secs * 60; i++) { now += 1000 / 60; c.frame(gl, now, { seconds: 10, footer, ...opts }); if (c.state === 'starting') await new Promise((r) => { setTimeout(r, 30); }); } };

test('records at 30 fps from a 60 Hz screen, keeps 10 seconds and saves them', async () => {
  const c = new Clips();
  await run(c, 25);
  assert.equal(c.state, 'on');
  assert.ok(c.held >= 10 && c.held <= 11.1, `held ${c.held}`);
  assert.ok(Math.abs(c.stats.frames / 25 - 30) < 2, `${c.stats.frames} frames`);
  const r = await c.save({ ward: { seed: 7 } });
  assert.equal(r.ext, 'webm');
  const inp = new Input({ formats: ALL_FORMATS, source: new BufferSource(await r.blob.arrayBuffer()) });
  const v = await inp.getPrimaryVideoTrack();
  assert.deepEqual([v.displayWidth, v.displayHeight], [1280, 720]);
  assert.ok(Math.abs(await inp.computeDuration() - r.seconds) < 0.1);
  assert.equal((await inp.getMetadataTags()).comment, '{"ward":{"seed":7}}');
  await run(c, 1);
  assert.ok(c.held >= 10, 'saving does not empty it');
});

test('another length or a resize starts over; a pause is left out', async () => {
  const c = new Clips();
  await run(c, 3);
  await run(c, 2, { seconds: 30 });
  assert.ok(c.held < 2.1 && c.ring.span === 30e6);
  const before = c.held;
  c.hold(now); now += 60000;
  await run(c, 1, { seconds: 30 });
  assert.ok(Math.abs(c.held - before - 1) < 0.2, `${before} -> ${c.held}`);
  gl.clientWidth = 1080; gl.clientHeight = 1920;
  await run(c, 2, { seconds: 30 });
  assert.deepEqual(c.size, { w: 720, h: 1280 });
  gl.clientWidth = 1920; gl.clientHeight = 1080;
});

test('a busy encoder skips frames; an encoder error starts again, and the third leads to the recorders', async () => {
  const c = new Clips(); let failed = 0; c.onfail = () => { failed++; };
  await run(c, 1);
  stand.VideoEncoder.last.encodeQueueSize = 5;
  const n = c.stats.frames;
  await run(c, 1);
  assert.equal(c.stats.frames, n); assert.ok(c.stats.skipped > 20);
  const warn = console.warn; console.warn = () => {};
  for (let i = 0; i < 2; i++) { stand.VideoEncoder.last.cb.error(new Error('reset')); await run(c, 1); assert.equal(c.state, 'on'); }
  stand.VideoEncoder.last.cb.error(new Error('reset')); await run(c, 1); // no MediaRecorder here
  console.warn = warn;
  assert.equal(c.state, 'failed'); assert.equal(failed, 1);
  c.stop(); assert.equal(c.on, false);
});

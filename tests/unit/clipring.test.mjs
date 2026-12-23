import test from 'node:test';
import assert from 'node:assert/strict';
import { ClipRing, ClipClock, SoundClock, clipSize } from '../../src/core/clipRing.js';

const S = 1e6, data = new Uint8Array(10);
const fill = (ring, secs, fps = 30) => {
  for (let i = 0; i < secs * fps; i++) {
    const ts = Math.round((i * S) / fps);
    ring.addVideo({ data, key: i % fps === 0, ts, dur: 0 });
    ring.addAudio({ data, ts, dur: 20000 });
  }
};

test('the ring keeps N to N + 1 seconds and always opens on a keyframe', () => {
  for (const n of [10, 15, 30]) {
    const r = new ClipRing(n);
    fill(r, n * 2 + 0.5);
    assert.ok(r.video[0].key);
    assert.ok(r.seconds >= n && r.seconds <= n + 1, `${n}: ${r.seconds}`);
  }
});

test('nothing before the first keyframe is kept', () => {
  const r = new ClipRing(10);
  r.addVideo({ data, key: false, ts: 0, dur: 0 });
  assert.equal(r.video.length, 0);
  assert.deepEqual(r.take(), []);
});

test('take gives both tracks in time order from zero, and leaves the ring recording', () => {
  const r = new ClipRing(10);
  fill(r, 25);
  const parts = r.take();
  assert.equal(parts[0].t, 0);
  assert.ok(parts.find((p) => p.track === 'video').key);
  assert.ok(parts.every((p, i) => p.t >= 0 && (!i || p.t >= parts[i - 1].t)));
  assert.ok(parts.filter((p) => p.track === 'video').every((p) => p.dur > 0));
  assert.ok(parts.some((p) => p.track === 'audio'));
  assert.ok(r.video.length > 0);
});

test('audio without video does not pile up', () => {
  const r = new ClipRing(10);
  for (let i = 0; i < 500; i++) r.addAudio({ data, ts: i, dur: 1 });
  assert.ok(r.audio.length <= 64);
});

test('the clock leaves out pauses and caps a stall, and never runs backwards', () => {
  const c = new ClipClock(3000);
  assert.equal(c.at(500), null);
  const a = c.tick(1000);
  assert.equal(c.tick(1033) - a, 33000);
  c.hold(1050); c.hold(1500);
  assert.equal(c.at(1600), null);
  assert.equal(c.tick(9050) - a, 50000); // 8 s of pause gone
  assert.equal(c.at(9060) - a, 60000);
  const b = c.tick(9100);
  assert.equal(c.at(9100 + 3500), null);
  assert.equal(c.tick(9100 + 20000) - b, 3e6);
  const d = c.tick(30000);
  c.hold(30000);
  assert.ok(c.tick(30010) > d);
});

test('sound stays with the picture through a hitch and a pause', () => {
  const c = new ClipClock(3000), s = new SoundClock(c, 2048, 48000), len = 2048 / 48;
  // Audio clock 5 s behind the page's, blocks handled 4 ms after they end; frames every 16 ms.
  let end = 5, now = 10000 + 4;
  const got = [];
  const block = (handled) => { end += len / 1000; const ts = s.place(end, handled); if (ts != null) got.push({ ts, played: end * 1000 + 5000 - len }); };
  c.tick(10000);
  const upTo = (ms) => { for (; now < ms; now += len) { c.tick(now); block(end * 1000 + len + 5004); } };
  upTo(12000);
  // A 1.5 s hitch: its blocks are all handled at the end of it.
  const back = end * 1000 + 5000 + 1500;
  for (let i = 0; i < 1500 / len; i++) block(back);
  now = back; upTo(back + 2000);
  for (const g of got) assert.ok(Math.abs(g.ts / 1000 - g.played) < 110, `${g.ts / 1000} for ${g.played}`);
  assert.ok(got.every((g, i) => !i || g.ts > got[i - 1].ts));
  // Two seconds of pause: nothing is placed, and it goes on where it left off.
  const n = got.length, last = got[n - 1].ts;
  c.hold(now); const gone = now;
  for (; now < gone + 2000; now += len) block(end * 1000 + len + 5004);
  assert.equal(got.length, n);
  upTo(gone + 3000);
  assert.ok(got.length > n && got[n].ts - last < 200e3, `${got[n]?.ts - last}`);
});

test('clip size: even sides, same shape, capped in side and area, never scaled up', () => {
  assert.deepEqual(clipSize(1920, 1080, 1280), { w: 1280, h: 720 });
  assert.deepEqual(clipSize(1080, 1920, 1280), { w: 720, h: 1280 });
  assert.deepEqual(clipSize(801, 451, 1280), { w: 802, h: 452 });
  const pad = clipSize(2048, 1536, 1280);
  assert.ok(pad.w * pad.h <= 1280 * 720 * 1.01 && pad.w % 2 === 0 && pad.h % 2 === 0);
});

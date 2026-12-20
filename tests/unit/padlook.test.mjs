import test from 'node:test';
import assert from 'node:assert/strict';
import { padLook, radialDeadzone, PAD_LOOK } from '../../src/core/padLook.js';

test('radial deadzone drops a resting stick and starts from zero at its edge', () => {
  assert.deepEqual(radialDeadzone(0.08, 0.08, 0.12), { x: 0, y: 0, m: 0 });
  const d = radialDeadzone(0.13, 0, 0.12);
  assert.ok(d.x > 0 && d.x < 0.02);
  assert.ok(Math.abs(radialDeadzone(1, 0, 0.12).x - 1) < 1e-9);
});

test('curved response: half tilt turns slower than linear, full tilt the same', () => {
  const s1 = {}, s2 = {};
  const c = padLook(0.5, 0, 1 / 60, s1, { boost: false });
  const l = padLook(0.5, 0, 1 / 60, s2, { boost: false, curve: 'linear' });
  assert.ok(c.x < l.x);
  const cf = padLook(1, 0, 1 / 60, {}, { boost: false }), lf = padLook(1, 0, 1 / 60, {}, { boost: false, curve: 'linear' });
  assert.ok(Math.abs(cf.x - lf.x) < 1e-9);
  assert.ok(Math.abs(cf.x - PAD_LOOK.speed / 60) < 1e-9);
});

test('turn boost ramps yaw at full tilt and resets on release', () => {
  const st = {};
  const first = padLook(1, 0, 1 / 60, st).x;
  let last = first;
  for (let i = 0; i < 40; i++) last = padLook(1, 0, 1 / 60, st).x;
  assert.ok(last > first * 1.7, `boosted ${last} vs ${first}`);
  padLook(0, 0, 1 / 60, st);
  assert.equal(st.t, 0);
  const pitch = padLook(0, 1, 1 / 60, {}).y;
  let p2 = 0; const s3 = {}; for (let i = 0; i < 40; i++) p2 = padLook(0, 1, 1 / 60, s3).y;
  assert.ok(Math.abs(p2 - pitch) < 1e-9, 'pitch is never boosted');
});

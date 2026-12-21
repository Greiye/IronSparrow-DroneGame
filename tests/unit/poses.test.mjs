import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POSE, stepPose, pickPose, applyPose, POSE_NAMES } from '../../src/game/poses.js';

const base = { stance: 'stand', slide: false, mantle: false, climbing: false, rope: false, airT: 0, vy: 0, swim: false };

test('each move picks its pose, in priority order', () => {
  assert.equal(pickPose(base), null);
  assert.equal(pickPose({ ...base, stance: 'prone' }), 'prone');
  assert.equal(pickPose({ ...base, slide: true }), 'slide');
  assert.equal(pickPose({ ...base, mantle: true, airT: 1 }), 'mantle');
  assert.equal(pickPose({ ...base, climbing: true }), 'ladder');
  assert.equal(pickPose({ ...base, rope: true, climbing: true }), 'hang');
  assert.equal(pickPose({ ...base, airT: POSE.AIR_DELAY / 2, vy: 3 }), null, 'a step off a kerb is not a jump');
  assert.equal(pickPose({ ...base, airT: 1, vy: 3 }), 'jump');
  assert.equal(pickPose({ ...base, airT: 1, vy: -6 }), 'fall');
  assert.equal(pickPose({ ...base, airT: 1, vy: -6, swim: true }), null);
});

test('poses ease in, and a change eases out before switching', () => {
  const st = { pose: null, k: 0 };
  stepPose(st, 'slide', 0.05);
  assert.equal(st.pose, 'slide');
  for (let i = 0; i < 20; i++) stepPose(st, 'slide', 0.05);
  assert.equal(st.k, 1);
  stepPose(st, 'jump', 0.05);
  assert.equal(st.pose, 'slide', 'still easing out of the slide');
  assert.ok(st.k < 1);
  for (let i = 0; i < 20; i++) stepPose(st, 'jump', 0.05);
  assert.equal(st.pose, 'jump');
});

const joint = () => ({ rotation: { x: 0, y: 0, z: 0 }, position: { y: 0.98 } });
const fig = () => ({
  legs: [-1, 1].map((side) => ({ side, hip: joint(), kn: joint() })),
  arms: [-1, 1].map((side) => ({ side, sh: joint(), el: joint() })),
  pelvis: joint(), chest: joint(), head: joint(),
});

test('every pose moves the body, and poseK 0 leaves the base pose alone', () => {
  for (const pose of POSE_NAMES) {
    const h = fig();
    applyPose(h, { pose, poseK: 0, phase: 1, move: 1, mantleT: 0.5, climbPh: 1, t: 1 });
    assert.equal(h.legs[0].hip.rotation.x, 0, pose);
    applyPose(h, { pose, poseK: 1, phase: 1, move: 1, mantleT: 0.5, climbPh: 1, t: 1 });
    const moved = [...h.legs.map((l) => l.hip.rotation.x), ...h.arms.map((a) => a.sh.rotation.x)].some((v) => Math.abs(v) > 0.05);
    assert.ok(moved, `${pose} moves the limbs`);
    for (const v of [h.legs[0].hip.rotation.x, h.arms[0].sh.rotation.x, h.chest.rotation.x, h.pelvis.position.y]) assert.ok(Number.isFinite(v), pose);
  }
});

test('the crawl alternates: opposite knees lead as the phase turns', () => {
  const a = { pose: 'prone', poseK: 1, move: 1 };
  const h1 = fig(); applyPose(h1, { ...a, phase: Math.PI / 2 });
  const h2 = fig(); applyPose(h2, { ...a, phase: -Math.PI / 2 });
  assert.ok(h1.legs[0].hip.rotation.x > h1.legs[1].hip.rotation.x);
  assert.ok(h2.legs[1].hip.rotation.x > h2.legs[0].hip.rotation.x);
});

test('the slide drops the hips low', () => {
  const h = fig(); applyPose(h, { pose: 'slide', poseK: 1 });
  assert.ok(h.pelvis.position.y < 0.6);
});

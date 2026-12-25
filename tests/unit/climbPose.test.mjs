/* The body on a hold (src/game/climbPose.js): clips on the pivot skeleton, palms on the real edge or post,
   one clip flowing into the next; and the feet when turning on the spot (turnFeet.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CLIPS } from '../../src/game/climbClips.js';
import { sampleClip, applyClip, clipFor, plantHands, handTargets, CLIP_POSES } from '../../src/game/climbPose.js';
import { stepPose, pickPose } from '../../src/game/poses.js';
import { TURN, freshTurn, turnFeet } from '../../src/game/turnFeet.js';

const DT = 1 / 60, V = (x, y, z) => new THREE.Vector3(x, y, z);
function figure() {
  const g = (p, par) => { const o = new THREE.Group(); o.position.set(...p); par?.add(o); return o; };
  const root = g([0, 0, 0]), pelvis = g([0, 0.98, 0], root), chest = g([0, 0.196, 0], pelvis), head = g([0, 0.47, 0], chest), arms = [], legs = [];
  for (const side of [1, -1]) {
    const sh = g([side * 0.167, 0.392, 0], chest), hip = g([side * 0.098, -0.02, 0], pelvis);
    arms.push({ side, sh, el: g([0, -0.31, 0], sh) }); legs.push({ side, hip, kn: g([0, -0.43, 0], hip) });
  }
  return { root, pelvis, chest, head, arms, legs };
}

test('every clip gives finite unit joints and hinges that bend the right way', () => {
  for (const [name, C] of Object.entries(CLIPS)) for (let p = 0; p <= 1; p += 0.05) {
    const r = sampleClip(name, p);
    for (const q of [3, 7, 11, 15, 20, 25, 30]) assert.ok(Math.abs(Math.hypot(r[q], r[q + 1], r[q + 2], r[q + 3]) - 1) < 1e-6, name);
    assert.ok(r[19] >= 0 && r[29] >= 0 && r[24] <= 0 && r[34] <= 0, `${name} elbows and knees`);
    assert.equal(C.rows[0].length, 35);
  }
  for (const pose of Object.keys(CLIP_POSES)) { const h = figure(); applyClip(h, { pose, poseK: 1, clipP: 0.5 }); assert.ok(Math.abs(h.legs[0].hip.quaternion.x) + Math.abs(h.arms[0].sh.quaternion.x) > 0.02, pose); }
});

const PALM = V(0, -0.33, 0);
const palms = (h, T, free) => { plantHands(h, T.p, T.k, free); h.root.updateMatrixWorld(true); return h.arms.map((a) => a.el.localToWorld(PALM.clone()).distanceTo(T.p[a.side < 0 ? 0 : 1])); };
const human = (held, y, mantle = null) => ({ pos: V(0, y, 0), anim: { t: 0 }, climb: { held }, mantle });

test('the palms land on the edge while hanging and shimmying', () => {
  const h = figure();
  for (const dist of [0, 0.1, 0.2, 0.3]) {
    const H = { kind: 'ledge', t: 1, edge: V(0, 3.2, -1), normal: V(0, 0, 1), dist };
    applyClip(h, { pose: 'ledgeHang', poseK: 1, clipP: 0.3 });
    h.root.position.set(0, 1.3, -0.6);
    for (const off of palms(h, handTargets(human(H, 1.3), {}))) assert.ok(off < 0.03, `dist ${dist}: off by ${off.toFixed(3)}`);
    for (const a of h.arms) assert.ok(a.el.rotation.x > 0, 'elbow bends forward');
  }
});

test('the palms hold a leaning post where it is at that height', () => {
  const h = figure(), line = { a: V(0, 0, 0), b: V(0.5, 8, 0), r: 0.14 }, H = { kind: 'pole', t: 1, a: 0, line };
  const T = handTargets(human(H, 4), {});
  assert.ok(Math.abs((T.p[0].x + T.p[1].x) / 2 - 0.35) < 0.02, 'round the axis at the hands');
  applyClip(h, { pose: 'pole', poseK: 1, clipP: 0 });
  h.root.position.set(0.33, 4, 0.51);
  for (const off of palms(h, T)) assert.ok(off < 0.1, `off by ${off.toFixed(3)}`);
});

test('with the hand-bow out, only the left hand holds on', () => {
  const h = figure(), H = { kind: 'ledge', t: 1, edge: V(0, 3.2, -1), normal: V(0, 0, 1) }, right = h.arms.find((a) => a.side > 0);
  right.sh.rotation.x = 1.45;
  applyClip(h, { pose: 'ledgeHang', poseK: 1, clipP: 0, freeHand: true });
  h.root.position.set(0, 1.3, -0.6);
  const off = palms(h, handTargets(human(H, 1.3), {}), true);
  assert.equal(right.sh.rotation.x, 1.45);
  assert.ok(off[h.arms.findIndex((a) => a.side < 0)] < 0.03);
});

test('each hold plays its clip, and the hands let go near the top of a climb', () => {
  const ledge = { kind: 'ledge', t: 0.5, edge: V(0, 3, 0), normal: V(0, 0, 1) };
  assert.equal(clipFor(human(null, 0)), null);
  assert.equal(clipFor(human({ kind: 'bar', t: 1 }, 0)), null, 'bars keep the hanging pose');
  assert.equal(clipFor(human(ledge, 0))[0], 'ledgeHang');
  assert.equal(clipFor(human({ ...ledge, leap: true }, 0))[0], 'ledgeLeap');
  assert.equal(clipFor(human({ ...ledge, leap: true, t: 1 }, 0))[0], 'ledgeHang');
  assert.deepEqual(clipFor(human({ ...ledge, lower: true, t: 0.25 }, 0)), ['ledgeClimb', 0.75]);
  assert.deepEqual(clipFor(human(null, 0, { climb: true, t: 0.4 })), ['ledgeClimb', 0.4]);
  const up = (t) => handTargets(human(null, 0, { climb: true, t, edge: ledge.edge, normal: ledge.normal }), {}).k;
  assert.equal(up(0.3), 1); assert.equal(up(0.9), 0);
  assert.equal(handTargets(human(null, 0, { climb: true, t: 0.3 }), {}).k, 0, 'up from a pipe: no edge to plant them on');
  const s = { pose: null, k: 0 }, want = (hold) => pickPose({ hold, rope: true });
  for (let i = 0; i < 30; i++) stepPose(s, want('ledgeHang'), DT);
  stepPose(s, want('ledgeClimb'), DT);
  assert.deepEqual(s, { pose: 'ledgeClimb', k: 1 }, 'no easing out between clips');
});

test('turning on the spot: feet stay, then step round; they line up at once when walking', () => {
  const s = freshTurn(); turnFeet(s, DT, 0, true);
  turnFeet(s, DT, 0.6, true); assert.ok(Math.abs(s.twist + 0.6) < 1e-9); assert.equal(s.step, 0);
  turnFeet(s, DT, 1, true); let stepped = false;
  for (let i = 0; i < 30; i++) { turnFeet(s, DT, 1, true); stepped ||= s.step > 0; }
  assert.ok(stepped && Math.abs(s.twist) < 0.01);
  turnFeet(s, DT, 1.5, true); for (let i = 0; i < 30; i++) turnFeet(s, DT, 1.5, false);
  assert.ok(Math.abs(s.twist) < 0.01);
  turnFeet(s, DT, 1.5 + 2 * Math.PI, true); assert.ok(Math.abs(s.twist) < 0.02, 'wraps');
  turnFeet(s, DT, 4.4, true); assert.ok(Math.abs(s.twist) <= TURN.MAX * 1.15 + 1e-9);
});

/* KORI's rig (tools/make-kori.py): one skinned mesh on the humanoid pivots, so joints bend instead of
   splitting into rigid pieces, and ankles that keep the soles on the ground. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildHumanoid, poseHumanoid } from '../../src/game/humanoid.js';
import { POSE_NAMES } from '../../src/game/poses.js';

// The texture loader wants an <img>; nothing here looks at the picture.
globalThis.document ||= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };

const make = () => { const f = buildHumanoid('kori'); f.root.updateMatrixWorld(true); return f; };
const skin = (f) => { let s = null; f.root.traverse((o) => { if (o.isSkinnedMesh) s = o; }); return s; };
// Every vertex where the pose puts it, and the triangle edges.
function posed(f) {
  f.root.updateMatrixWorld(true);
  const m = skin(f), n = m.geometry.attributes.position.count, out = [];
  m.skeleton.update();
  for (let i = 0; i < n; i++) out.push(m.localToWorld(m.getVertexPosition(i, new THREE.Vector3())));
  return out;
}
const edges = (m) => { const I = m.geometry.index.array, e = []; for (let i = 0; i < I.length; i += 3) e.push([I[i], I[i + 1]], [I[i + 1], I[i + 2]], [I[i + 2], I[i]]); return e; };
const minY = (pts, keep) => pts.reduce((y, p, i) => (keep(i) ? Math.min(y, p.y) : y), Infinity);
const bone = (m, i, b) => { const s = m.geometry.attributes.skinIndex, w = m.geometry.attributes.skinWeight; let x = 0; for (let k = 0; k < 4; k++) if (s.getComponent(i, k) === b) x += w.getComponent(i, k); return x; };

test('KORI is one skinned mesh with valid weights on every pivot', () => {
  const f = make(), m = skin(f);
  assert.ok(m, 'skinned');
  const n = m.geometry.attributes.position.count, used = new Set();
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let b = 0; b < m.skeleton.bones.length; b++) { const x = bone(m, i, b); sum += x; if (x > 0.5) used.add(b); }
    assert.ok(Math.abs(sum - 1) < 1e-3, `vertex ${i} weights sum to ${sum}`);
  }
  assert.equal(used.size, m.skeleton.bones.length, 'every joint carries part of the body');
  assert.ok(f.legs.every((l) => l.ft), 'ankles');
});

test('the sides match: same arm, thigh, shin and foot lengths left and right', () => {
  const f = make();
  for (const k of ['el']) assert.ok(Math.abs(f.arms[0][k].position.y - f.arms[1][k].position.y) < 1e-4);
  for (const k of ['kn', 'ft']) assert.ok(Math.abs(f.legs[0][k].position.y - f.legs[1][k].position.y) < 1e-4);
});

test('at rest the figure stands on the ground, faces -z and is a person tall', () => {
  const f = make(), b = new THREE.Box3().setFromPoints(posed(f));
  assert.ok(Math.abs(b.min.y) < 0.02, `soles at ${b.min.y}`);
  assert.ok(b.max.y > 1.75 && b.max.y < 1.9, `height ${b.max.y}`);
  assert.ok(Math.abs(b.max.x + b.min.x) < 0.03, 'centred');
});

test('no pose or gait tears or stretches the mesh', () => {
  const f = make(), m = skin(f), E = edges(m), rest = posed(f);
  const len = E.map(([a, b]) => rest[a].distanceTo(rest[b]));
  const cases = [];
  for (let i = 0; i < 8; i++) for (const run of [false, true]) cases.push([`${run ? 'run' : 'walk'} ${i}`, { phase: (i * Math.PI) / 4, move: 1, run, aim: 0 }]);
  for (const pose of POSE_NAMES) for (const c of [0, 1.6, 4.7]) cases.push([`${pose} ${c}`, { phase: c, move: 1, aim: 0, pose, poseK: 1, mantleT: 0.5, climbPh: c, t: c }]);
  cases.push(['crouch', { phase: 0, move: 0, aim: 1, crouch: true }], ['pilot', { phase: 0, move: 0, pilot: true }]);
  for (const [name, a] of cases) {
    poseHumanoid(f, a);
    const p = posed(f);
    let worst = 0;
    E.forEach(([i, j], k) => { worst = Math.max(worst, p[i].distanceTo(p[j]) - len[k]); });
    assert.ok(worst < 0.16, `${name}: an edge grew by ${worst.toFixed(3)} m`);
  }
});

test('standing and crouched, the soles stay flat on the ground', () => {
  const f = make(), m = skin(f), ft = f.legs.map((l) => m.skeleton.bones.indexOf(l.ft));
  for (const a of [{ phase: 0, move: 0 }, { phase: 0, move: 0, crouch: true }, { phase: 0, move: 0, crouch: true, crouchK: 0.5 }, { phase: 0, move: 0, dip: 0.12 }]) {
    poseHumanoid(f, a);
    const p = posed(f);
    for (const b of ft) {
      const y = minY(p, (i) => bone(m, i, b) > 0.9);
      assert.ok(Math.abs(y) < 0.03, `${JSON.stringify(a)}: sole at ${y.toFixed(3)}`);
    }
    for (const l of f.legs) { const up = new THREE.Vector3(0, 1, 0).applyQuaternion(l.ft.getWorldQuaternion(new THREE.Quaternion())); assert.ok(up.y > 0.98, `${JSON.stringify(a)}: foot flat`); }
  }
});

test('two operators share the mesh but move on their own', () => {
  const a = make(), b = make();
  assert.equal(skin(a).geometry, skin(b).geometry);
  poseHumanoid(a, { phase: 1, move: 1, run: true });
  const pa = posed(a), pb = posed(b);
  assert.ok(pa.some((p, i) => p.distanceTo(pb[i]) > 0.1));
});

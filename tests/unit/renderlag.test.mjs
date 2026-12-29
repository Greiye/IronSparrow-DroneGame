// The lag fixes: bodies drawn between physics steps (core/stepPose.js), props drawn only near the
// action (world/nearInstances.js), and machines drawn as one mesh per material (enemies/partMesh.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { StepPose } from '../../src/core/stepPose.js';
import { NearInstances } from '../../src/world/nearInstances.js';
import { PartMatrices, mergeByPart, partShader } from '../../src/enemies/partMesh.js';

const FIXED = 1 / 60, Q = { x: 0, y: 0, z: 0, w: 1 };

for (const fps of [50, 60, 75, 144]) test(`a body at constant speed moves the same distance every frame at ${fps} FPS`, () => {
  const view = new StepPose(), v = 15;
  let x = 0, acc = 0, last = null;
  for (let i = 0; i < 300; i++) {
    acc += 1 / fps;
    while (acc >= FIXED) { view.before({ x, y: 0, z: 0 }, Q); x += v * FIXED; acc -= FIXED; }
    const now = view.at({ x, y: 0, z: 0 }, Q, acc / FIXED).p.x;
    if (i > 5) assert.ok(Math.abs(now - last - v / fps) < 1e-6, `frame ${i}: ${now - last}`);
    last = now;
  }
});

test('a teleport is drawn at once, and a body that never stepped is drawn where it is', () => {
  const view = new StepPose();
  assert.equal(view.at({ x: 9, y: 0, z: 0 }, Q, 0.3).p.x, 9);
  view.before({ x: 0, y: 0, z: 0 }, Q);
  assert.equal(view.at({ x: 50, y: 0, z: 0 }, Q, 0.3).p.x, 50);
});

const at = (x, z = 0) => new THREE.Matrix4().setPosition(x, 0, z);
const drawn = (im) => { const m = new THREE.Matrix4(), out = []; for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); out.push(m.elements[12]); } return out; };
test('only instances near a point are drawn, moves included, and they come back', () => {
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  [0, 50, 100, 500].forEach((x, i) => im.setMatrixAt(i, at(x)));
  const near = new NearInstances(im, 60);
  near.update([{ x: 0, z: 0 }]); assert.deepEqual(drawn(im), [0, 50]);
  near.set(1, at(55)); assert.deepEqual(drawn(im), [0, 55]);
  near.set(3, at(510)); // hidden: moves out of sight
  near.update([{ x: 500, z: 0 }, null]); assert.deepEqual(drawn(im), [510]);
  near.update([{ x: 0, z: 0 }, { x: 500, z: 0 }]); assert.deepEqual(drawn(im), [0, 55, 510]);
  near.update([{ x: 0, z: 0 }], 10); assert.deepEqual(drawn(im), [0]); // a shorter draw distance wins
});

test('merged parts keep their part number and matrices land in their own texels', () => {
  const g = mergeByPart([{ geo: new THREE.BoxGeometry(), part: 0 }, { geo: new THREE.SphereGeometry(1, 4, 3), part: 2 }]);
  const a = g.attributes.aPart.array, box = new THREE.BoxGeometry().index.count;
  assert.equal(a[box - 1], 0); assert.equal(a[box], 2); assert.equal(a.length, g.attributes.position.count);
  const P = new PartMatrices(3, 5);
  P.set(4, 2, at(7));
  assert.equal(P.data[(4 * 3 + 2) * 16 + 12], 7);
  assert.equal(P.texture.image.width, 12); assert.equal(P.texture.image.height, 5);
});

test('every shader the machines are drawn with takes its matrix from the texture', () => {
  for (const k of ['standard', 'depth', 'basic']) {
    const src = partShader(THREE.ShaderLib[k].vertexShader);
    assert.match(src, /texelFetch\(partTex/, k);
  }
});

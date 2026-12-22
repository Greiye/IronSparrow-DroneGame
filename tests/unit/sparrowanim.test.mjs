import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildBotMesh } from '../../src/bots/meshes.js';
import { animateSparrow } from '../../src/bots/sparrowAnim.js';

const design = (loco) => ({ parts: { controller: 'ctl-basic', frame: 'frame-light', battery: 'bat-10', locomotion: loco, camera: 'cam-analog', tools: [] } });
const fly = (mesh, secs, move, s = {}) => {
  for (let i = 0; i < secs * 60; i++) { move?.(mesh.group, 1 / 60); animateSparrow(mesh, { dt: 1 / 60, level: 0.4, alive: true, ...s }); }
};

test('only the Iron Sparrow has joints, and it keeps its six fans in motor order', () => {
  const m = buildBotMesh(design('loco-sparrow'));
  assert.deepEqual(m.props.map((p) => p.userData.motor), [0, 1, 2, 3, 2, 3]);
  assert.equal(m.rig.wings.length, 2);
  assert.equal(buildBotMesh(design('loco-quad')).rig, undefined);
});

test('jointing does not move the big ducts at rest', () => {
  const m = buildBotMesh(design('loco-sparrow'));
  m.group.updateMatrixWorld(true);
  const [r, l] = m.props.map((p) => p.getWorldPosition(new THREE.Vector3()).divide(m.body.scale));
  assert.ok(Math.abs(r.x - (625 - 448) / 850) < 1e-6 && Math.abs(l.x - (270 - 448) / 850) < 1e-6);
  assert.ok(Math.abs(r.z - (390 - 560) / 850) < 1e-6 && Math.abs(r.z - l.z) < 1e-6);
});

test('wings sweep back at speed and mirror each other', () => {
  const m = buildBotMesh(design('loco-sparrow'));
  fly(m, 2, (g, dt) => { g.position.z -= 25 * dt; });
  const [l, r] = m.rig.wings;
  assert.ok(r.rotation.y < -0.15 && Math.abs(l.rotation.y + r.rotation.y) < 1e-9);
});

test('a respawn jump does not throw the pose, and nothing goes NaN', () => {
  const m = buildBotMesh(design('loco-sparrow'));
  fly(m, 1);
  m.group.position.set(500, 80, -900);
  fly(m, 1 / 60);
  assert.ok(Math.abs(m.rig.wings[1].rotation.y) < 0.02);
  animateSparrow(m, { dt: 0, level: 0, alive: true });
  m.group.traverse((o) => assert.ok(o.rotation.toArray().slice(0, 3).every(Number.isFinite)));
});

test('the camera mount stays fixed to the body', () => {
  const m = buildBotMesh(design('loco-sparrow'));
  const at = () => { m.group.updateMatrixWorld(true); return m.group.worldToLocal(m.camMount.getWorldPosition(new THREE.Vector3())); };
  const before = at();
  fly(m, 1, (g, dt) => { g.position.y += 8 * dt; g.rotation.y += dt; });
  assert.ok(at().distanceTo(before) < 1e-6);
});

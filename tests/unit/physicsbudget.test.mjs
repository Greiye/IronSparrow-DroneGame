// The physics budget: src/core/physicsBudget.js (loose debris, steps per frame) and createWorld()'s
// skip of Rapier's soft-body bookkeeping, which walked every collider in the ward on every step.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { initPhysics, createWorld, phys, R, own, removeBody } from '../../src/core/physics.js';
import { PHYSICS_BUDGET, physicsBudget } from '../../src/core/physicsBudget.js';
import { Combat } from '../../src/game/combat.js';

await initPhysics();
const noop = () => {};

test('a step does not walk the colliders while there are no soft bodies', () => {
  const w = createWorld();
  for (let i = 0; i < 20; i++) w.createCollider(R.ColliderDesc.cuboid(1, 1, 1).setTranslation(i * 3, 0, 0));
  let walks = 0;
  const get = w.colliders.map.getAll.bind(w.colliders.map);
  w.colliders.map.getAll = () => { walks++; return get(); };
  for (let i = 0; i < 5; i++) w.step(phys.events);
  assert.equal(walks, 0);
});

test('bodies and colliders added and removed between steps stay in the registry correctly', () => {
  const w = createWorld();
  const mk = (x) => { const b = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, 5, 0)); return [b, own(w.createCollider(R.ColliderDesc.ball(0.5), b), 'debris', null)]; };
  const [a, ca] = mk(0), [b, cb] = mk(5);
  w.step(phys.events);
  const y = b.translation().y;
  removeBody(a);
  w.step(phys.events);
  assert.equal(w.colliders.len(), 1); assert.equal(w.bodies.len(), 1);
  assert.equal(w.getCollider(ca.handle), null, 'the removed collider is gone');
  assert.equal(w.getCollider(cb.handle), cb);
  assert.ok(b.translation().y < y, 'the other body still falls');
  const [, cc] = mk(9); // may reuse the freed slot
  w.step(phys.events);
  assert.equal(w.getCollider(cc.handle), cc);
});

test('a phone keeps fewer loose pieces and takes fewer catch-up steps than a desktop', () => {
  assert.equal(physicsBudget({ phone: true }), PHYSICS_BUDGET.phone);
  assert.equal(physicsBudget(), PHYSICS_BUDGET.desktop);
  assert.ok(PHYSICS_BUDGET.phone.debris < PHYSICS_BUDGET.desktop.debris);
  assert.ok(PHYSICS_BUDGET.phone.stepsPerFrame < PHYSICS_BUDGET.desktop.stepsPerFrame);
});

test('debris over the budget drops the oldest pieces, bodies included', () => {
  const w = createWorld();
  const scene = new THREE.Scene(), c = Object.create(Combat.prototype);
  Object.assign(c, { debris: [], game: { scene, thermal: { add: noop, remove: noop }, physicsBudget: PHYSICS_BUDGET.phone } });
  const cap = PHYSICS_BUDGET.phone.debris;
  const parts = (n) => Array.from({ length: n }, () => new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicMaterial()));
  c.spawnDebris(parts(cap), new THREE.Vector3(), 2);
  const oldest = c.debris[0];
  c.spawnDebris(parts(5), new THREE.Vector3(), 2);
  assert.equal(c.debris.length, cap);
  assert.equal(w.bodies.len(), cap);
  assert.ok(!c.debris.includes(oldest));
});

// The machine AI budget (src/ai/budget.js): how many machines the ward fields and how many of them
// get an AI update in one 30 Hz step. Counts, never clock time, so replays stay deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { initPhysics, createWorld, phys, R } from '../../src/core/physics.js';
import { Enemies } from '../../src/enemies/enemies.js';
import { MACHINE_BUDGET, machineBudget, pickUpdates } from '../../src/ai/budget.js';

await initPhysics();
const noop = () => {};

// A flat ward whose machines stand still: only the scheduling and the spawning are under test.
function ward(budget, cfg = {}) {
  createWorld();
  phys.world.createCollider(R.ColliderDesc.cuboid(400, 0.5, 400).setTranslation(0, -0.5, 0));
  let k = 0;
  const game = { scene: new THREE.Scene(), thermal: { add: noop, remove: noop, setHeat: noop }, combat: { spawnDebris: noop, explosionFx: noop }, onEnemyKilled: noop,
    world: { bounds: 200, groundAt: () => 0, waterLevelAt: () => -100, randomGroundPoint: () => new THREE.Vector3((k++ % 20) * 8 - 80, 0, 100) } };
  const mgr = new Enemies(game, true, { weapons: {}, types: { swarmer: false, diver: false }, maxCount: 100, difficulty: 'veteran', behavior: 'patrol', budget, ...cfg });
  mgr.targets = [{ id: 'p', kind: 'human', local: true, alive: true, pos: new THREE.Vector3(), vel: new THREE.Vector3() }];
  return mgr;
}
// Runs the scheduler for `steps` and logs which machine updated in which step.
function log(mgr, steps) {
  const at = new Map(mgr.list.map((e) => [e.id, []])), per = [];
  let s = 0, n = 0;
  mgr.step = (e) => { n++; at.get(e.id).push(s); };
  for (; s < steps; s++) { n = 0; mgr.update(1 / 30); per.push(n); }
  return { at, per };
}
const crowd = (mgr, n) => { for (let i = 0; i < n; i++) mgr.spawn('walker', new THREE.Vector3((i % 10) * 6 - 30, 0.2, 60 + Math.floor(i / 10) * 6)); };

test('a phone and a desktop each get their own budget', () => {
  assert.equal(machineBudget({ phone: true }), MACHINE_BUDGET.phone);
  assert.equal(machineBudget({ phone: false }), MACHINE_BUDGET.desktop);
});

test('at the machine limit everyone can still update within 0.12 s, the longest step a machine moves in', () => {
  const all = [...Object.values(MACHINE_BUDGET), machineBudget({ unlock: true, count: 250 })];
  for (const b of all) assert.ok(b.maxMachines / b.updatesPerStep / 30 <= 0.12, `${b.maxMachines} machines / ${b.updatesPerStep}`);
});

test('the raised machine limit works on a PC and is ignored on a phone', () => {
  assert.equal(machineBudget({ unlock: true, count: 250 }).ambient, 250);
  assert.equal(machineBudget({ phone: true, unlock: true, count: 250 }), MACHINE_BUDGET.phone);
});

test('pickUpdates takes the longest-waiting machines, fighters ahead of idlers', () => {
  const m = (id, acc, visible = false) => ({ id, acc, visible });
  const a = m(1, 0.1), b = m(2, 0.2), c = m(3, 0.1, true), d = m(4, 0.05);
  assert.deepEqual([...pickUpdates([a, b, c, d], 2)].map((e) => e.id), [2, 3]);
  assert.equal(pickUpdates([a, b], 2), null, 'no pick needed when all of them fit');
});

test('no step updates more machines than the budget, and nobody is starved', () => {
  const B = MACHINE_BUDGET.phone, mgr = ward(B);
  crowd(mgr, B.maxMachines);
  const { at, per } = log(mgr, 300);
  assert.equal(Math.max(...per), B.updatesPerStep);
  for (const [id, steps] of at) for (let i = 1; i < steps.length; i++) assert.ok(steps[i] - steps[i - 1] <= 5, `#${id} waited ${steps[i] - steps[i - 1]} steps`);
  mgr.clear();
});

test('a crowd inside the budget keeps the plain every-second-step rhythm', () => {
  const mgr = ward(MACHINE_BUDGET.phone);
  crowd(mgr, 24);
  const { at } = log(mgr, 60);
  for (const steps of at.values()) assert.ok(steps.every((s, i) => !i || s - steps[i - 1] === 2));
  mgr.clear();
});

test('filling a ward leaves room for waves, and waves stop at the machine limit', () => {
  const B = MACHINE_BUDGET.phone, mgr = ward(B);
  mgr.populate(80);
  assert.equal(mgr.list.length, B.ambient);
  assert.equal(mgr.targetCount, B.ambient);
  mgr.spawnWave(50, new THREE.Vector3());
  assert.equal(mgr.list.length, B.maxMachines);
  mgr.clear();
});

test('a group spawn is trimmed to the room that is left', () => {
  const B = MACHINE_BUDGET.phone, mgr = ward(B);
  crowd(mgr, B.maxMachines - 1);
  mgr.spawnRandom('swarmer');
  assert.equal(mgr.list.length, B.maxMachines);
  mgr.clear();
});

test('a machine the mission needs still spawns in a full ward', () => {
  const B = MACHINE_BUDGET.phone, mgr = ward(B);
  crowd(mgr, B.maxMachines);
  assert.ok(mgr.spawn('commander', new THREE.Vector3(0, 0.3, 50)));
  mgr.clear();
});

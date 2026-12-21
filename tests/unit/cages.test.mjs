import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAGE, rollCageKind, cageGate, damageLock, blastReachesLock } from '../../src/game/cages.js';

test('every rescue starts with a hand lock and a lock box, the rest are rolled', () => {
  assert.equal(rollCageKind(0, 0.99), 'hand');
  assert.equal(rollCageKind(1, 0.01), 'lockbox');
  assert.equal(rollCageKind(2, 0.1), 'hand');
  assert.equal(rollCageKind(3, CAGE.WEIGHTS.hand + 0.01), 'lockbox');
  assert.equal(rollCageKind(4, 0.99), 'seal');
});

test('only a hand lock (or a broken ward-seal) can be pried', () => {
  assert.deepEqual(cageGate({ kind: 'hand', open: false }), { ok: true, why: '' });
  assert.equal(cageGate({ kind: 'lockbox', open: false, lockHp: 10 }).why, 'lockbox');
  assert.equal(cageGate({ kind: 'seal', open: false, seal: { broken: false } }).why, 'seal');
  assert.equal(cageGate({ kind: 'seal', open: false, seal: { broken: true } }).ok, true);
  assert.equal(cageGate({ kind: 'hand', open: true }).ok, false);
});

test('a lock box breaks once its hp is spent, and only once', () => {
  const c = { kind: 'lockbox', lockHp: CAGE.LOCK_HP };
  assert.equal(damageLock(c, 30), false);
  assert.equal(damageLock(c, -5), false);
  assert.equal(c.lockHp, CAGE.LOCK_HP - 30);
  assert.equal(damageLock(c, 999), true);
  assert.equal(c.lockHp, 0);
  assert.equal(damageLock(c, 10), false);
  assert.equal(damageLock({ kind: 'hand', lockHp: 0 }, 10), false);
});

test('a blast reaches the box from above its cup, never from the street below', () => {
  const box = { x: 0, y: CAGE.MAST_H, z: 0 };
  assert.equal(blastReachesLock(box, { x: 0, y: CAGE.MAST_H + 0.5, z: 0 }, 3), true);
  assert.equal(blastReachesLock(box, { x: 1, y: CAGE.MAST_H + 1, z: 0 }, 3), true);
  assert.equal(blastReachesLock(box, { x: 0, y: CAGE.MAST_H - 1, z: 0 }, 6), false);
  assert.equal(blastReachesLock(box, { x: 0, y: 0, z: 0 }, 12), false);
  assert.equal(blastReachesLock(box, { x: 8, y: CAGE.MAST_H, z: 0 }, 3), false);
});

test('the lock box sits out of a Falconer\'s reach', () => {
  assert.ok(CAGE.MAST_H >= 6);
});

import { damageChain } from '../../src/game/cages.js';

test('a hung cage cannot be pried until its chain is cut and it has dropped', () => {
  assert.equal(cageGate({ kind: 'hoist', open: false, dropped: false }).why, 'hoist');
  assert.equal(cageGate({ kind: 'hoist', open: false, dropped: true }).ok, true);
});

test('a chain snaps once its hp is spent, and only once', () => {
  const c = { kind: 'hoist', chainHp: CAGE.CHAIN_HP, cut: false };
  assert.equal(damageChain(c, CAGE.CHAIN_HP / 2), false);
  assert.equal(damageChain(c, CAGE.CHAIN_HP), true);
  assert.equal(c.cut, true);
  assert.equal(damageChain(c, 10), false);
  assert.equal(damageChain({ kind: 'lockbox', chainHp: 0 }, 10), false);
});

test('a saw (140 dps) cuts a chain in under half a second', () => {
  assert.ok(CAGE.CHAIN_HP / 140 < 0.5);
});

test('custom weights roll only their own kinds', () => {
  const W = { hand: 0.35, lockbox: 0.35, hoist: 0.3 };
  const seen = new Set();
  for (let k = 0; k < 100; k++) seen.add(rollCageKind(5, k / 100, W));
  assert.deepEqual([...seen].sort(), ['hand', 'hoist', 'lockbox']);
});

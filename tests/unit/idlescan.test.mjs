import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idleScan, buildHumanoid, poseHumanoid } from '../../src/game/humanoid.js';

const sweep = (id, a) => Array.from({ length: 600 }, (_, i) => idleScan(i / 60, id, a));

test('a standing machine sweeps its head to both sides, within a natural range', () => {
  const s = sweep(1, { move: 0, aim: 0 });
  assert.ok(Math.max(...s) > 0.65 && Math.min(...s) < -0.65);
  assert.ok(s.every((x) => Math.abs(x) <= 0.7 + 1e-9));
});

test('it faces front while walking or aiming', () => {
  assert.ok(sweep(1, { move: 1, aim: 0 }).every((x) => Math.abs(x) < 1e-9));
  assert.ok(sweep(1, { move: 0, aim: 1 }).every((x) => Math.abs(x) < 1e-9));
});

test('squad mates do not turn in step', () => {
  assert.ok(Math.abs(idleScan(2, 1, {}) - idleScan(2, 2, {})) > 0.1);
});

test('the pose turns the head and nothing else', () => {
  const h = buildHumanoid('terminator'), a = { phase: 0, move: 0, aim: 0 };
  poseHumanoid(h, a); const chest = h.chest.rotation.y;
  poseHumanoid(h, { ...a, look: 0.5 });
  assert.equal(h.head.rotation.y, 0.5);
  assert.equal(h.chest.rotation.y, chest);
});

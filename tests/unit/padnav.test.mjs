import test from 'node:test';
import assert from 'node:assert/strict';
import { nearest } from '../../src/ui/padNav.js';

// A 2x2 grid of buttons and a wide Done button below.
const R = [
  { x: 0, y: 0, w: 100, h: 40 }, { x: 120, y: 0, w: 100, h: 40 },
  { x: 0, y: 60, w: 100, h: 40 }, { x: 120, y: 60, w: 100, h: 40 },
  { x: 0, y: 140, w: 220, h: 40 },
];

test('nearest moves in the grid and stops at the edges', () => {
  assert.equal(nearest(R[0], R, 'right'), 1);
  assert.equal(nearest(R[0], R, 'down'), 2);
  assert.equal(nearest(R[3], R, 'left'), 2);
  assert.equal(nearest(R[3], R, 'up'), 1);
  assert.equal(nearest(R[1], R, 'right'), -1);
  assert.equal(nearest(R[0], R, 'up'), -1);
});

test('nearest reaches a wide button below from either column', () => {
  assert.equal(nearest(R[2], R, 'down'), 4);
  assert.equal(nearest(R[3], R, 'down'), 4);
  assert.equal(nearest(R[4], R, 'up') === 2 || nearest(R[4], R, 'up') === 3, true);
});

test('no focus yet: the first control', () => { assert.equal(nearest(null, R, 'down'), 0); });

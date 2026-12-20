import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDraw, drawBegin, drawEnd, drawAdvance, drawPos, drawYaw, drawPhase, drawAlpha } from '../../src/enemies/smooth.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// One AI update that moves the machine from `from` to `to` over `span` seconds.
function tick(d, from, to, span, yaw0 = 0, yaw1 = 0, ph0 = 0, ph1 = 0) {
  drawBegin(d, from, yaw0, ph0);
  drawEnd(d, span, to, yaw1, ph1);
}

test('before its first update a machine is drawn where it is', () => {
  const d = freshDraw();
  assert.deepEqual(drawPos(d, { x: 3, y: 1, z: -2 }, {}), { x: 3, y: 1, z: -2 });
  near(drawYaw(d, 1.2), 1.2);
  near(drawPhase(d, 7), 7);
});

test('slides from the last drawn spot to the new one over the update span', () => {
  const d = freshDraw();
  tick(d, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1 / 15); // settles
  drawAdvance(d, 1);
  tick(d, { x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, 0.2, 0, 0, 0, 4);
  const to = { x: 2, y: 0, z: 0 };
  near(drawPos(d, to, {}).x, 0);
  drawAdvance(d, 0.05); near(drawPos(d, to, {}).x, 0.5); near(drawPhase(d, 4), 1);
  drawAdvance(d, 0.05); near(drawPos(d, to, {}).x, 1);
  drawAdvance(d, 0.2); near(drawPos(d, to, {}).x, 2); near(drawAlpha(d), 1);
});

test('an update that comes early carries on from where it is drawn, with no jump back', () => {
  const d = freshDraw();
  tick(d, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0.1);
  drawAdvance(d, 1);
  tick(d, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 0.1);
  drawAdvance(d, 0.05); // halfway: drawn at 0.5
  tick(d, { x: 1, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, 0.1);
  near(drawPos(d, { x: 2, y: 0, z: 0 }, {}).x, 0.5);
});

test('turns the short way round', () => {
  const d = freshDraw();
  tick(d, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0.1, 3.0, 3.0);
  drawAdvance(d, 1);
  tick(d, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0.1, 3.0, -3.0); // 0.28 rad across PI, not 6 rad back
  drawAdvance(d, 0.05);
  const y = drawYaw(d, -3.0);
  assert.ok(Math.abs(y) > 3.0, `went the long way: ${y}`);
});

test('a teleport snaps instead of sliding across the map', () => {
  const d = freshDraw();
  tick(d, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0.1);
  drawAdvance(d, 1);
  tick(d, { x: 0, y: 0, z: 0 }, { x: 40, y: 0, z: 0 }, 0.1);
  near(drawPos(d, { x: 40, y: 0, z: 0 }, {}).x, 40);
});

test('a machine moved between updates (knockback) is drawn heading there too', () => {
  const d = freshDraw();
  tick(d, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0.1);
  drawAdvance(d, 1);
  near(drawPos(d, { x: 0.8, y: 0, z: 0 }, {}).x, 0.8);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { typed, empCurve, powerLevel, gridRef, INTRUDER, SYSLOG, HANDLE, rng } from '../../src/ui/screenFx.js';

test('intruder chat types out line by line', () => {
  assert.deepEqual(typed(['abc', 'defgh'], 0), ['', '']);
  assert.deepEqual(typed(['abc', 'defgh'], 3 / 38), ['abc', '']);
  assert.deepEqual(typed(['abc', 'defgh'], 100), ['abc', 'defgh']);
  // the second line only starts after a short pause past the first
  assert.equal(typed(['abc', 'defgh'], 8 / 38)[1], 'd');
});

test('EMP: signal loss first, then snow recedes from the centre and the HUD reboots', () => {
  const at = (k) => empCurve(2 * (1 - k), 2);
  assert.equal(at(0).hud, 0); assert.ok(at(0).clear > 0 && at(0).clear < 14); assert.ok(at(0).snow > 0.8);
  assert.equal(at(0.3).hud, 0); // still dark a third of the way in
  assert.ok(at(0.5).clear > at(0.2).clear);
  assert.ok(at(0.9).snow < at(0.3).snow);
  assert.equal(at(1).hud, 1); assert.ok(at(1).snow < 0.01);
  assert.ok(at(0.5).clear <= 46);
});

test('deck cell levels', () => {
  assert.equal(powerLevel(100), 0); assert.equal(powerLevel(19), 1); assert.equal(powerLevel(5), 2);
});

test('trace grid reference and intruder handle are deterministic', () => {
  assert.equal(gridRef({ x: -35, z: 420 }), gridRef({ x: -35, z: 420 }));
  assert.match(gridRef({ x: 1234, z: -5 }), /^[A-Z]{2} \d\d$/);
  assert.equal(HANDLE(rng(7)), HANDLE(rng(7)));
  for (const k of ['open', 'mid', 'hijack', 'traced', 'hop']) assert.ok(INTRUDER[k].length);
  for (const k of ['open', 'hop', 'hijack', 'traced', 'lost']) assert.ok(SYSLOG[k]);
});

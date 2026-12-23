/* Debug mode's jump list (src/game/devPlaces.js): finished things drop off, stand spots are clear, yaw faces the target. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEV_PLACES, placesOf, standNear, yawTo } from '../../src/game/devPlaces.js';

const P = (x, z) => ({ x, y: 0, z });

test('every place is empty, not an error, in a ward without it', () => {
  for (const p of DEV_PLACES) { assert.deepEqual(placesOf({ world: {} }, p.id), []); assert.deepEqual(placesOf({}, p.id), []); }
});

test('opened cages, dead junctions and broken relays drop off the list', () => {
  const cage = (open) => ({ open, kind: 'hoist', pos: P(0, 0), doorPos: P(0, 1.5) });
  const game = { world: {}, mission: { cages: [cage(true)] }, wardCages: { cages: [cage(false), cage(true)] },
    loom: { junctions: [{ dead: true }, { dead: false, stand: P(1, 1), pos: P(1, 2) }] }, relays: { list: [{ broken: true, pos: P(0, 0) }, { broken: false, pos: P(9, 9) }] } };
  assert.equal(placesOf(game, 'cage').length, 1);
  assert.equal(placesOf(game, 'cage')[0].note, 'hung cage');
  assert.deepEqual(placesOf(game, 'loom').map((p) => p.at), [P(1, 1)]);
  assert.equal(placesOf(game, 'relay').length, 1);
});

test('a finished writ has no objectives', () => {
  const m = { cores: [{ hp: 0, pos: P(0, 0) }, { hp: 5, pos: P(4, 4) }] };
  assert.equal(placesOf({ world: {}, mission: m }, 'objective').length, 1);
  assert.equal(placesOf({ world: {}, mission: { ...m, done: true } }, 'objective').length, 0);
});

test('the postern spot is outside the zone that crosses the ward', () => {
  const g = { side: 'east', pos: P(100, 0), inward: P(-1, 0), zoneR: 7 };
  const [p] = placesOf({ world: { gates: [g, { ...g, side: 'west' }] }, exitSide: 'east' }, 'postern');
  assert.ok(Math.hypot(p.at.x - 100, p.at.z) > 7);
});

test('standNear avoids buildings, deep water and the map edge', () => {
  const w = { bounds: 50, buildings: [{ ax: -20, bx: 20, az: 2, bz: 20 }], waterDepthAt: (x) => (x > 1 ? 2 : 0) };
  const p = standNear(w, P(0, 0), 8);
  assert.ok(p.z < 1 && p.x <= 1);
});

test('yawTo faces the target (yaw 0 is -z)', () => {
  assert.equal(yawTo(P(0, 5), P(0, 0)), 0);
  const y = yawTo(P(0, 0), P(3, 4));
  assert.ok(Math.abs(-Math.sin(y) - 0.6) < 1e-9 && Math.abs(-Math.cos(y) - 0.8) < 1e-9);
});

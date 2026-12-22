/* "Test a building" (src/game/testBuilding.js): reading an export, its furniture, and the ward it stands in. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBuilding, findTestWard, receiveFromOpener, TEST_ID } from '../../src/game/testBuilding.js';
import { parseBuildingFile } from '../../src/world/grid/prefab.js';
import { wardFor } from '../../src/world/grid/ward.js';

// A hall of stone, w x d cells of floor, with a table one metre in from its -x, -z corner.
const hall = (w, d, extra = {}) => ({
  format: 'iron-sparrow-building', version: 1, name: 'Hall', front: '-z', weight: 1,
  world: { format: 'build-world', version: 3, cell: 0.5, thin: 0.15, mats: ['stone'], cells: Array.from({ length: w * d }, (_, i) => [i % w, 0, Math.floor(i / w), 0]), walls: [], pieces: [], decor: [], markers: [] },
  fittings: { colors: ['#7a5232', '#ffd27a'], parts: [['b', 0, 0, 1, 0.9, 1, 0, 0, 0, 1, 1, 0.8, 0.5], ['s', 1, 1, 1, 2, 1, 0, 0, 0, 1, 0.1]], solids: [[1, 0.9, 1, 1, 0.8, 0.5, 0]] },
  ...extra,
});

test('furniture comes along, in the building frame', () => {
  const p = parseBuildingFile(hall(16, 12)); // 8 x 6 m, centre (4, 3)
  assert.equal(p.fittings.parts.length, 2);
  const [t, s] = p.fittings.parts;
  assert.deepEqual([t.x, t.z, t.color, t.glow], [-3, -2, '#7a5232', false]);
  assert.equal(s.glow, true);
  assert.equal(p.fittings.solids.length, 1);
});

test('furniture turns with the door side, position and rotation alike', () => {
  const p = parseBuildingFile(hall(16, 12, { front: '+x' })), t = p.fittings.parts[0], s = p.fittings.solids[0];
  // +x to -z takes (x, z) to (z, -x)
  assert.ok(Math.abs(t.x + 2) < 1e-6 && Math.abs(t.z - 3) < 1e-6, `${t.x}, ${t.z}`);
  const yaw = 2 * Math.atan2(t.q[1], t.q[3]);
  assert.ok(Math.abs(Math.abs(yaw) - Math.PI / 2) < 1e-6 && Math.abs(yaw - s.yaw) < 1e-6, 'part and collider turn together');
});

test('malformed furniture rows are dropped, and files without furniture still load', () => {
  const bad = hall(4, 4); bad.fittings.parts.push(['x', 0, 0], ['b', 0, 0, 1, null, 1, 0, 0, 0, 1, 1, 1, 1], ['b', 0, 0, 1, 1, 1, 0, 0, 0, 1, 1e9, 1, 1], 7); bad.fittings.solids.push([1, 2], null);
  const p = parseBuildingFile(bad);
  assert.equal(p.fittings.parts.length, 2); assert.equal(p.fittings.solids.length, 1);
  const plain = hall(4, 4); delete plain.fittings;
  assert.equal(parseBuildingFile(plain).fittings, undefined);
});

test('unreadable files say why', () => {
  assert.throws(() => readBuilding('nope'), /not valid JSON/);
  assert.throws(() => readBuilding('{"a":1}'), /not a building file/);
  assert.equal(readBuilding(JSON.stringify(hall(4, 4))).id, TEST_ID);
});

test('the test ward holds the building, facing a dry street at its own level', () => {
  for (const [w, d] of [[4, 4], [16, 12], [40, 24], [60, 60]]) {
    const p = readBuilding(hall(w, d)), { ward } = findTestWard(p), b = ward.showcase;
    assert.equal(b.prefab, TEST_ID);
    assert.equal(ward.buildings.filter((q) => q.prefab === TEST_ID).length, 1);
    const at = (r) => [b.cx - Math.sin(b.yaw) * r, b.cz - Math.cos(b.yaw) * r];
    assert.ok(ward.isStreet(...at(b.d / 2 + 9)) || ward.isStreet(...at(b.d / 2 + 6)), `${w}x${d}: a street in front`);
    assert.ok(!ward.occupied(...at(b.d / 2 + 9)), `${w}x${d}: room to stand in front`);
    assert.ok(ward.heightAt(b.cx, b.cz) >= 1);
    assert.equal(findTestWard(p).seed, findTestWard(p).seed);
  }
  assert.throws(() => findTestWard(readBuilding(hall(200, 200)), { tries: 3 }), /too big/);
});

test('ordinary wards are untouched', () => {
  const w = wardFor(3, 'small');
  assert.ok(!('showcase' in w));
  assert.deepEqual(w.buildings, wardFor(3, 'small', { showcase: null }).buildings);
});

test('only the opener can hand over a building, once', () => {
  const sent = [], got = []; let handler = null;
  const opener = { postMessage: (m) => sent.push(m.type) };
  const win = { opener, addEventListener: (_, f) => { handler = f; }, removeEventListener: () => { handler = null; }, setInterval: () => 1, clearInterval: () => {} };
  assert.equal(receiveFromOpener((f) => got.push(f), { win, search: '' }), false);
  assert.equal(receiveFromOpener((f) => got.push(f), { win, search: '?building=1' }), true);
  assert.deepEqual(sent, ['iron-sparrow:ready']);
  handler({ source: {}, data: { type: 'iron-sparrow:building', file: 'evil' } });
  handler({ source: opener, data: { type: 'other' } });
  assert.deepEqual(got, []);
  handler({ source: opener, data: { type: 'iron-sparrow:building', file: 'hall' } });
  assert.deepEqual(got, ['hall']); assert.equal(handler, null);
});

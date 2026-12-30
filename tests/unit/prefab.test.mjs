import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBuildingFile, wrapBuildWorld, choosePrefab, BUILDING_FORMAT } from '../../src/world/grid/prefab.js';
import { loadPool } from '../../src/world/grid/pool.node.js';
import { wardFor } from '../../src/world/grid/ward.js';
import { TILE } from '../../src/world/grid/constants.js';
import { rng } from '../../src/world/grid/rng.js';

const POOL = loadPool();
// A tiny BuildWorld save: a 2 x 1 x 2 m stone block (4 x 2 x 4 cells), a 1 m wall along x, one floor piece.
const save = {
  format: 'build-world', version: 3, cell: 0.5, thin: 0.15, mats: ['wood', 'core', 'stone'],
  cells: [0, 1, 2, 3].flatMap((x) => [0, 1].flatMap((y) => [0, 1, 2, 3].map((z) => [x, y, z, 2]))),
  walls: [[0, 2, 0, 0, 0], [1, 2, 0, 0, 0]],
  pieces: [[1, 'floor', 0, 1, 2.1, 1, 0]], decor: [], markers: [{ kind: 'loot', x: 1, y: 1, z: 1 }],
};

test('a BuildWorld save loads as a building: merged boxes, centred, on the ground', () => {
  const p = parseBuildingFile(save, { id: 'block' });
  const cell = p.boxes.filter((b) => b.src === 'cell');
  assert.equal(cell.length, 1, 'cells merge into one box');
  assert.deepEqual([cell[0].w, cell[0].h, cell[0].d], [2, 1, 2]);
  assert.equal(p.boxes.filter((b) => b.src === 'wall').length, 1, 'the two wall cells merge');
  assert.ok(p.boxes.some((b) => b.src === 'floor'));
  assert.ok(Math.abs(p.w - 2) < 1e-6 && Math.abs(p.d - 2.075) < 1e-6, `${p.w} x ${p.d}`);
  assert.equal(Math.min(...p.boxes.map((b) => b.y - b.h / 2)), 0);
  assert.equal(p.tw, 1); assert.equal(p.td, 1);
  assert.equal(p.markers[0].kind, 'loot');
});

test('a building file turns its door side to -z', () => {
  const wrapped = wrapBuildWorld(save, { name: 'Gate', districts: ['market'], front: '+x' });
  assert.equal(wrapped.format, BUILDING_FORMAT);
  assert.equal(wrapped.world.terrain, undefined);
  const a = parseBuildingFile(save), b = parseBuildingFile(wrapped);
  assert.deepEqual(b.districts, ['market']);
  assert.ok(Math.abs(a.w - b.d) < 1e-6 && Math.abs(a.d - b.w) < 1e-6, 'a quarter turn swaps width and depth');
  // The wall stands on the save's -z side. Turning +x to -z takes -z to -x: (x, z) -> (z, -x).
  const wa = a.boxes.find((q) => q.src === 'wall'), wb = b.boxes.find((q) => q.src === 'wall');
  assert.ok(wa.z < 0 && Math.abs(wb.x - wa.z) < 1e-6 && Math.abs(wb.z + wa.x) < 1e-6, 'rotated a quarter turn about y');
});

test('bad files are refused with a reason', () => {
  assert.throws(() => parseBuildingFile({ format: 'something' }), /not a building file/);
  assert.throws(() => parseBuildingFile({ ...save, version: 9 }), /newer/);
  assert.throws(() => parseBuildingFile({ format: 'build-world', version: 3, cells: [] }), /no cells/);
});

test('the starter building files load, and one of them is four floors', () => {
  assert.ok(POOL.length >= 5);
  for (const p of POOL) { assert.ok(p.boxes.length > 10); assert.ok(p.tw >= 1 && p.td >= 1); }
  assert.ok(POOL.some((p) => p.floors === 4));
});

test('choosePrefab respects districts and slot size, and is seeded', () => {
  const r1 = rng(5), r2 = rng(5);
  for (let k = 0; k < 50; k++) {
    const a = choosePrefab(POOL, { district: 'industrial', tw: 2, td: 2, r: r1 }), b = choosePrefab(POOL, { district: 'industrial', tw: 2, td: 2, r: r2 });
    assert.equal(a?.id, b?.id);
    if (a) { assert.ok(!a.districts || a.districts.includes('industrial')); assert.ok(a.tw <= 2 && a.td <= 2); }
  }
  assert.equal(choosePrefab(POOL, { district: 'market', tw: 1, td: 1, r: rng(1) }), null);
});

test('wards place building files inside their slots, and the pool never moves the layout', () => {
  for (const seed of [1337, 42]) {
    const plain = wardFor(seed, 'medium'), w = wardFor(seed, 'medium', { prefabs: POOL });
    assert.deepEqual([...plain.tiles.kind], [...w.tiles.kind]);
    assert.deepEqual([...plain.tiles.level], [...w.tiles.level]);
    const pre = w.buildings.filter((b) => b.prefab);
    assert.ok(pre.length > 20, `${pre.length} building files placed`);
    for (const b of pre) {
      const p = POOL.find((q) => q.id === b.prefab), [i0, i1, j0, j1] = b.tiles;
      assert.ok(!p.districts || p.districts.includes(b.district));
      const hx = Math.abs(Math.sin(b.yaw)) > 0.5 ? b.d / 2 : b.w / 2, hz = Math.abs(Math.sin(b.yaw)) > 0.5 ? b.w / 2 : b.d / 2;
      const X0 = w.gx0 + i0 * TILE, X1 = w.gx0 + (i1 + 1) * TILE, Z0 = w.gz0 + j0 * TILE, Z1 = w.gz0 + (j1 + 1) * TILE;
      assert.ok(b.cx - hx >= X0 + 0.3 && b.cx + hx <= X1 - 0.3 && b.cz - hz >= Z0 + 0.3 && b.cz + hz <= Z1 - 0.3, `${b.prefab} fits its slot`);
    }
  }
});

test('parkour pieces load: round parts, the lines to hold, and cables that are not solid', () => {
  const piece = (id, x, y, z, yaw = 0) => [1, id, 0, x, y, z, yaw];
  const p = parseBuildingFile({ ...save, cells: [], walls: [], pieces: [
    piece('bar', 0, 3, 0), piece('bar', 2, 3, 0, Math.PI), piece('balanceBeam', 0, 2, 5), piece('climbPole', 5, 1.5, 0), piece('climbPole', 5, 4.5, 0),
    piece('handhold', 0, 2, -4), piece('log', 0, 0.4, 3), piece('roundTower', -5, 1.5, 0), piece('pipe', 0, 4, 0, Math.PI / 2), piece('zipLine', 9, 5, 0), piece('zipLine', 9, 7, 8),
  ] });
  assert.equal(p.boxes.length, 9, 'everything but the two cables is solid');
  assert.deepEqual(p.boxes.filter((b) => b.round).map((b) => b.src + b.round).sort(), ['barx', 'barx', 'climbPoley', 'climbPoley', 'logx', 'pipex', 'roundTowery']);
  const of = (k) => p.holds.filter((l) => l.kind === k), len = (l) => Math.hypot(...l.a.map((v, i) => l.b[i] - v));
  assert.deepEqual(of('bar').map((l) => Math.round(len(l) * 100) / 100), [4, 4, 4], 'two bars end to end are one, then the beam and the pipe');
  assert.equal(of('pole').length, 1); assert.ok(Math.abs(len(of('pole')[0]) - 6) < 1e-6);
  const [zip] = of('zip');
  assert.equal(of('zip').length, 1); assert.ok(zip.a[1] - zip.b[1] > 3.99, 'runs from the high end to the low one');
});

test('a piece stretched in Artheria: Architect keeps its own size', () => {
  const file = (extras, id = 'beam') => parseBuildingFile({ ...save, cells: [], walls: [], pieces: [[1, id, 0, 0, 1, 0, 0, 0, 0, extras]] });
  const beam = file({ tags: ['beam'], size: [5.5, 0.2, 0.2] });
  assert.equal(beam.boxes[0].w, 5.5);
  assert.equal(beam.w, 5.5);
  const [bar] = beam.holds;
  assert.ok(Math.abs(Math.hypot(...bar.b.map((v, i) => v - bar.a[i])) - 5.5) < 1e-6, 'and can be held all along');
  assert.equal(file({ size: [3.5, 0.2, 2.8284] }, 'stairs').boxes[0].w, 3.5);
  for (const bad of [undefined, { tags: [] }, { size: [4] }, { size: ['a', 1, 1] }, { size: [-1, 1, 1] }, { size: [1e9, 1, 1] }]) assert.equal(file(bad).boxes[0].w, 2);
});

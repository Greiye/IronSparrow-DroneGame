import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLASSES, LOD_LEAD, LOD_PX, boxDistance, drawCount, lodSteps, midExtent, minPartSize, sizeClass, viewScale } from '../../src/world/lod.js';
import { wardFor } from '../../src/world/grid/ward.js';
import { loadPool } from '../../src/world/grid/pool.node.js';
import { bakeGrid, withPacks, BOX_STRIDE, VERTS_PER_BOX } from '../../src/world/bake/bake.js';

const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } };

test('a part is as big as its middle extent', () => {
  for (const p of [[0.2, 9, 0.2], [9, 0.2, 0.2], [0.2, 0.2, 9]]) assert.equal(midExtent(...p), 0.2);
  for (const p of [[4, 3, 0.2], [0.2, 4, 3], [3, 0.2, 4]]) assert.equal(midExtent(...p), 3);
});

test('distance to a box is 0 inside and straight-line outside', () => {
  assert.equal(boxDistance(box, { x: 5, y: 5, z: 5 }), 0);
  assert.equal(boxDistance(box, { x: 13, y: 14, z: 5 }), 5);
});

test('dropped parts are under LOD_PX pixels, and nearer or zoomed-in views keep more', () => {
  const at = (x, fov, lines) => minPartSize(box, [{ pos: { x, y: 5, z: 5 }, scale: viewScale(fov, lines) }]);
  assert.equal(at(10 + LOD_LEAD, 75), 0);
  const min = at(310, 75);
  assert.ok(min > 0 && (min / 300) * viewScale(75) <= LOD_PX, 'at most LOD_PX pixels on a 1080-line screen');
  assert.ok(at(160, 75) < min && at(310, 20) < min && at(310, 75, 2160) < min);
  assert.equal(at(310, 75, 360), min, 'a small window does not drop more');
});

test('every viewpoint counts, and no viewpoint means full detail', () => {
  const far = { pos: { x: 400, y: 5, z: 5 }, scale: viewScale(75) }, near = { pos: { x: 5, y: 5, z: 5 }, scale: viewScale(100) };
  assert.ok(minPartSize(box, [far]) > 0);
  assert.equal(minPartSize(box, [far, near]), 0);
  assert.equal(minPartSize(box, []), 0);
});

test('the draw count keeps every part at or over the limit', () => {
  const parts = [8, 3.5, 3, 1.1, 1.2, 0.6, 0.25, 0.05].map((size) => ({ size, count: 36 }));
  const steps = lodSteps(parts);
  assert.equal(drawCount(steps, 0), parts.length * 36);
  assert.equal(drawCount(steps, 100), 0);
  for (const min of [0.05, 0.1, 0.25, 0.5, 0.6, 1.15, 3, 3.2, 8]) {
    const n = drawCount(steps, min) / 36;
    assert.ok(parts.slice(n).every((p) => p.size < min), `nothing at ${min} m or over is dropped`);
  }
});

test('baked packs: boxes run large to small, and sizes match the vertices', () => {
  const B = withPacks(bakeGrid(wardFor(1337, 'small', { prefabs: loadPool() }), { seed: 1337 }));
  let boxes = 0;
  for (const p of Object.values(B.packs).flat()) {
    assert.equal(p.sizes.length * VERTS_PER_BOX, p.count);
    boxes += p.sizes.length;
    for (let i = 1; i < p.sizes.length; i++) assert.ok(sizeClass(p.sizes[i]) <= sizeClass(p.sizes[i - 1]));
    // edge lengths off the +x face (d, h) and the +y face (w), whatever way the box is turned
    const P = p.position, len = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    for (let i = 0; i < p.sizes.length; i += 37) {
      const o = i * VERTS_PER_BOX;
      assert.ok(Math.abs(midExtent(len(o, o + 1), len(o + 1, o + 2), len(o + 12, o + 13)) - p.sizes[i]) < 1e-3);
    }
  }
  assert.equal(boxes, B.boxes.length / BOX_STRIDE);
  assert.ok(CLASSES.every((c, i) => !i || c > CLASSES[i - 1]));
});

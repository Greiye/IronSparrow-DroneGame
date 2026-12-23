import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wardFor, wardLayout } from '../../src/world/grid/ward.js';
import { propBoxes } from '../../src/world/gridward.js';

// Blockades (gridgen.js): 1-3 shut road runs per block, the junction network still whole.
for (const [seed, size, span] of [[1, 'small', 600], [1337, 'medium', 800]]) {
  test(`blockades break the grid but keep it connected (${seed} ${size})`, () => {
    const w = wardFor(seed, size), B = w.blockades;
    assert.ok(B.length > w.blocks.length * 0.5, `${B.length} heaps for ${w.blocks.length} blocks`);
    // Every junction still reaches junction 0 over road tiles that are not under a heap.
    const { kind } = w.tiles, nx = w.nx, nz = w.nz, under = new Uint8Array(kind.length);
    for (const b of B) for (let dx = -b.w / 2; dx <= b.w / 2; dx += 1) for (let dz = -b.d / 2; dz <= b.d / 2; dz += 1) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), t = w.tileOf(b.x + dx * c + dz * s, b.z - dx * s + dz * c);
      if (t >= 0) under[t] = 1;
    }
    const road = (t) => t >= 0 && [2, 3, 4].includes(kind[t]) && !under[t];
    const J0 = w.junctions[0], start = w.id(J0.i0, J0.j0), seen = new Uint8Array(kind.length), st = [start]; seen[start] = 1;
    while (st.length) { const t = st.pop(), i = t % nx, j = (t - i) / nx; for (const [a, b2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = i + a, r = j + b2; if (q < 0 || r < 0 || q >= nx || r >= nz) continue; const u = r * nx + q; if (!seen[u] && road(u)) { seen[u] = 1; st.push(u); } } }
    const lost = w.junctions.filter((J) => !seen[w.id(J.i0, J.j0)] && !under[w.id(J.i0, J.j0)]);
    assert.equal(lost.length, 0, `${lost.length} junctions cut off`);
    // Never at a gate.
    const H = span / 2 - 55;
    for (const g of wardLayout(H).gates) for (const b of B) assert.ok(Math.hypot(g.x - b.x, g.z - b.z) >= 60);
    // Impassable: every heap collides 4.5 m tall across the whole road.
    for (const b of B) { const o = propBoxes(b, () => 0.5); assert.ok(o.collider && o.collider.h >= 4.5 && o.collider.w >= b.w && o.boxes.length + o.models.length > 3, b.sub); }
  });
}

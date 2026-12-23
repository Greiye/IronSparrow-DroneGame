import { test } from 'node:test';
import assert from 'node:assert/strict';
import { furnish, floorLevels, FURNITURE } from '../../src/world/furnish.js';
import { loadPool } from '../../src/world/grid/pool.node.js';
import { rng } from '../../src/world/grid/rng.js';
import MODELS from '../../src/assets/cc0Models.js';

const sizes = (n) => MODELS[n].size, POOL = loadPool();
const run = (p, seed, use = 'home') => furnish({ boxes: p.boxes, levels: floorLevels(p.boxes), keep: p.markers, sizes, r: rng(seed), use });
const box = (x, y, z, w, h, d) => ({ x, y, z, w, h, d });
// A 6 x 5 m room, walls 3 m high, a doorway 1.2 m wide in the -z wall and a window in the +x wall.
const ROOM = [
  box(0, -0.1, 0, 6, 0.2, 5), box(0, 3.1, 0, 6, 0.2, 5), box(-2.9, 1.5, 0, 0.2, 3, 5), box(0, 1.5, 2.4, 6, 3, 0.2),
  box(-1.8, 1.5, -2.4, 2.4, 3, 0.2), box(1.8, 1.5, -2.4, 2.4, 3, 0.2), box(0, 2.7, -2.4, 1.2, 0.6, 0.2),
  box(2.9, 0.5, 0, 0.2, 1, 5), box(2.9, 2.75, 0, 0.2, 0.5, 5),
];
const rect = (q) => { const t = Math.abs(Math.sin(q.yaw)) > 0.7, w = t ? q.d : q.w, d = t ? q.w : q.d; return [q.x - w / 2, q.x + w / 2, q.z - d / 2, q.z + d / 2]; };

test('every furniture model exists', () => { for (const n of FURNITURE) assert.ok(MODELS[n], n); });

test('a room is furnished: inside its walls, off the doorway, tall pieces never backed onto the window', () => {
  let n = 0;
  for (let seed = 1; seed <= 40; seed++) for (const use of ['home', 'work', 'army']) {
    const items = furnish({ boxes: ROOM, levels: [0], sizes, r: rng(seed), use });
    n += items.length;
    for (const q of items) {
      const [x0, x1, z0, z1] = rect(q), slack = q.solid ? 0.12 : 0.25;
      assert.ok(x0 > -2.8 - slack && x1 < 2.8 + slack && z0 > -2.3 - slack && z1 < 2.3 + slack, `${q.n} inside (${seed} ${use})`);
      if (q.solid) assert.ok(!(x1 > -0.55 && x0 < 0.55 && z0 < -1.7), `${q.n} in the doorway (${seed} ${use})`);
      if (q.h > 1.2 && q.n !== 'lampStanding' && Math.abs(q.yaw - Math.PI / 2) < 0.2) assert.ok(x1 < 2.5, `${q.n} covers the window (${seed} ${use})`);
    }
  }
  assert.ok(n / 120 > 4, `${(n / 120).toFixed(1)} pieces a room`);
});

test('solid pieces never overlap each other or a marker', () => {
  for (const p of POOL) for (let seed = 1; seed <= 8; seed++) {
    const items = run(p, seed).filter((q) => q.solid);
    for (const [i, a] of items.entries()) {
      const A = rect(a);
      for (const b of items.slice(i + 1)) { if (Math.abs(a.y - b.y) > 1) continue; const Q = rect(b), o = Math.min(A[1], Q[1]) - Math.max(A[0], Q[0]), v = Math.min(A[3], Q[3]) - Math.max(A[2], Q[2]); assert.ok(Math.min(o, v) < 0.26, `${p.id} ${seed}: ${a.n} in ${b.n}`); }
      for (const m of p.markers) if (Math.abs(m.y - a.y) < 1.5) assert.ok(!(m.x > A[0] && m.x < A[1] && m.z > A[2] && m.z < A[3]), `${p.id}: ${a.n} on a ${m.kind}`);
    }
  }
});

test('people can still walk through every furnished building file', () => {
  const C = 0.1, RAD = 0.3;
  for (const p of POOL) for (const y of floorLevels(p.boxes)) {
    const nx = Math.ceil(p.w / C), nz = Math.ceil(p.d / C);
    const reach = (solids) => { // cells a 0.3 m wide person can stand on, and the largest walkable region
      const ok = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = -p.w / 2 + (i + 0.5) * C, z = -p.d / 2 + (j + 0.5) * C;
        const at = (b, pad) => { const c = Math.cos(b.yaw || 0), s = Math.sin(b.yaw || 0), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c - dz * s) < b.w / 2 + pad && Math.abs(dx * s + dz * c) < b.d / 2 + pad; };
        ok[j * nx + i] = p.boxes.some((b) => Math.abs(b.y + b.h / 2 - y) < 0.12 && at(b, 0)) && !p.boxes.some((b) => !b.pitch && b.y - b.h / 2 < y + 1.8 && b.y + b.h / 2 > y + 0.6 && at(b, RAD)) && !solids.some((q) => Math.abs(q.y - y) < 1 && at(q, RAD)) ? 1 : 0;
      }
      let best = 0, all = 0; const seen = new Uint8Array(nx * nz);
      for (let c = 0; c < ok.length; c++) if (ok[c] && !seen[c]) { let k = 0; const st = [c]; seen[c] = 1; while (st.length) { const a = st.pop(), i = a % nx; k++; for (const n of [i ? a - 1 : -1, i < nx - 1 ? a + 1 : -1, a - nx, a + nx]) if (n >= 0 && n < ok.length && ok[n] && !seen[n]) { seen[n] = 1; st.push(n); } } best = Math.max(best, k); all += k; }
      return { share: best / Math.max(1, all), all };
    };
    const was = reach([]);
    for (let seed = 1; seed <= 3; seed++) { const now = reach(run(p, seed).filter((q) => q.solid)); assert.ok(now.share > was.share - 0.08, `${p.id} floor ${y} seed ${seed}: ${now.share.toFixed(2)} of the floor in one piece, was ${was.share.toFixed(2)}`); }
  }
});

test('the same seed furnishes the same way', () => { for (const p of POOL) assert.deepEqual(run(p, 3), run(p, 3)); });

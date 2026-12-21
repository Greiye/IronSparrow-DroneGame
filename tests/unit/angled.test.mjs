import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wardFor } from '../../src/world/grid/ward.js';
import { ANGLE_STEP, SEAM, frame } from '../../src/world/grid/angled.js';
import { T, TILE, isRoad } from '../../src/world/grid/constants.js';
import { bakeGrid, wardSig } from '../../src/world/bake/bake.js';
import { FramedDecks } from '../../src/ai/decks.js';

const SEEDS = [1, 42, 2026];
const wards = new Map(SEEDS.map((s) => [s, wardFor(s, 'medium', { layout: 'angled' })]));
const H = 800 / 2 - 55;
const isStep = (a) => { const k = a / ANGLE_STEP; return Math.abs(k - Math.round(k)) < 1e-6; };

test('angled ward: same seed, same ward', () => {
  assert.equal(wardSig(wardFor(42, 'medium', { layout: 'angled' })), wardSig(wards.get(42)));
});

test('angled ward: districts turn in 15 degree steps, not all the same way', () => {
  for (const [seed, w] of wards) {
    assert.ok(w.subs.length >= 5, `seed ${seed}: ${w.subs.length} districts`);
    for (const u of w.subs) assert.ok(isStep(u.frame.yaw) && u.frame.yaw >= 0 && u.frame.yaw < Math.PI / 2, `seed ${seed}: yaw ${u.frame.yaw}`);
    assert.ok(new Set(w.subs.map((u) => u.site.k)).size >= 3, `seed ${seed}: too few distinct angles`);
  }
});

test('angled ward: every building faces a 15 degree step, some turned off their block', () => {
  let turned = 0;
  for (const w of wards.values()) {
    for (const b of w.buildings) assert.ok(isStep(b.yaw), `yaw ${b.yaw}`);
    turned += w.buildings.filter((b) => b.turn).length;
  }
  assert.ok(turned > 20, `only ${turned} turned buildings`);
});

test('angled ward: each district owns its tiles, clear of the seams; the seam edge sits at level 0', () => {
  for (const [seed, w] of wards) for (const u of w.subs) {
    const { nx, nz, tiles } = u.ward;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const t = j * nx + i; if (tiles.kind[t] === T.VOID) continue;
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const [x, z] = u.frame.toWorld(u.ward.gx0 + (i + a) * TILE, u.ward.gz0 + (j + b) * TILE);
        const [k, edge] = w.owner(x, z);
        assert.equal(k, u.k, `seed ${seed}: a tile corner of district ${u.k} lies in ${k}`);
        assert.ok(edge > SEAM - 1e-6, `seed ${seed}: a tile on the seam`);
        assert.ok(Math.max(Math.abs(x), Math.abs(z)) < H, `seed ${seed}: a tile outside the ward`);
      }
      const byVoid = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const q = u.ward.id(i + a, j + b); return q < 0 || tiles.kind[q] === T.VOID; });
      if (byVoid) assert.equal(tiles.level[t], 0, `seed ${seed}: tile by the seam at level ${tiles.level[t]}`);
    }
  }
});

test('angled ward: seams are open street at ground level; every district reaches one', () => {
  for (const [seed, w] of wards) {
    let seam = 0;
    for (let x = -H + 1; x < H; x += 7) for (let z = -H + 1; z < H; z += 7) {
      if (!w.onSeam(x, z)) continue;
      seam++;
      assert.equal(w.heightAt(x, z), 0); assert.ok(w.isStreet(x, z)); assert.ok(!w.occupied(x, z));
    }
    assert.ok(seam > 300, `seed ${seed}: ${seam} seam samples`);
    for (const u of w.subs) {
      const { kind } = u.ward.tiles, nx = u.ward.nx;
      const touches = [...kind.keys()].some((t) => isRoad(kind[t]) && [1, -1, nx, -nx].some((d) => kind[t + d] === T.VOID || kind[t + d] === undefined));
      assert.ok(touches, `seed ${seed}: district ${u.k} has no road onto a seam`);
    }
  }
});

test('angled ward: bakes in world space, and the deck graph routes up a flight', () => {
  const w = wards.get(1), b = bakeGrid(w, { seed: 1 });
  assert.ok(b.ground.length > 20 && b.stats.boxes > 1000 && b.nav.block.length > 0);
  for (const c of b.ground) for (let v = 0; v < c.pos.length; v += 3) assert.ok(Math.abs(c.pos[v]) < H + 1 && Math.abs(c.pos[v + 2]) < H + 1);
  const d = FramedDecks.of(w);
  assert.ok(d && d.nodes.length > 10);
  const q = d.parts[0], n = q.g.nodes.find((m) => m.layer >= 0), [x, z] = q.F.toWorld(n.x, n.z);
  assert.equal(d.layerAt({ x, y: n.y, z }), q.base + n.layer);
  const R = d.route({ x: x + 15, y: 0, z: z + 15 }, { x, y: n.y, z });
  assert.ok(R && R.some((p) => p.climb), 'a route that climbs');
});

test('overpasses join the deck graph: a walker on the street is routed up the ramp onto the deck', () => {
  const F = frame(100, 50, -0.7), x0 = 37, len = 90, y = 8.9, wid = 9;
  const o = { F, S: { kind: 'bridge', parts: [
    { t: 'slab', x0, z0: -wid / 2 + 0.3, x1: x0 + len, z1: wid / 2 - 0.3, y },
    { t: 'flight', x0: 0, z0: 0, x1: x0, z1: 0, y0: 0, y1: y, w: wid },
    { t: 'flight', x0: x0 + len + 37, z0: 0, x1: x0 + len, z1: 0, y0: 0, y1: y, w: wid },
  ] } };
  const d = FramedDecks.forWorld({ ward: wards.get(1), overpasses: [o] });
  const [mx, mz] = F.toWorld(x0 + len / 2, 0), [fx, fz] = F.toWorld(-5, 0);
  const L = d.layerAt({ x: mx, y, z: mz });
  assert.ok(L >= 0 && d.partOf(L).F === F, 'the deck is its own layer');
  const R = d.route({ x: fx, y: 0, z: fz }, { x: mx, y, z: mz });
  assert.ok(R && R.some((p) => p.climb && p.layer === L), 'climbs the ramp onto the deck');
  const top = R.find((p) => p.climb), [lx, lz] = F.toLocal(top.x, top.z);
  assert.ok(Math.abs(lz) < 0.01 && lx > x0 - 0.01 && lx < x0 + 2, 'the climb ends just onto the deck, at the near ramp');
});

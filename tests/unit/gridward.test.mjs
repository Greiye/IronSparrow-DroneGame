import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wardFor } from '../../src/world/grid/ward.js';
import { loadPool } from '../../src/world/grid/pool.node.js';
import { PROP_RULES } from '../../src/world/grid/snaprules.js';
import { groundChunks, structureBoxes, propBoxes, prefabBoxes, navLines, CHUNK } from '../../src/world/gridward.js';
import MODELS from '../../src/assets/cc0Models.js';
import { rng } from '../../src/world/grid/rng.js';

const POOL = loadPool();
const W = wardFor(1337, 'medium', { prefabs: POOL });
const finite = (b) => ['x', 'y', 'z', 'w', 'h', 'd', 'yaw', 'pitch'].every((k) => Number.isFinite(b[k] ?? 0));

test('ground chunks cover every tile once and every wall, with upward tops', () => {
  const ch = groundChunks(W);
  assert.equal(ch.length, Math.ceil(W.nx / CHUNK) * Math.ceil(W.nz / CHUNK));
  const tris = ch.reduce((a, c) => a + c.tris, 0);
  const edge = 2 * (W.nx + W.nz); // skirt quads round the grid
  assert.ok(tris >= 2 * W.nx * W.nz + 2 * W.walls.length + 2 * edge, `${tris} triangles`);
  for (const c of ch) {
    assert.equal(c.pos.length, c.col.length);
    assert.equal(c.pos.length / 3, c.paved.length);
    assert.ok(c.pos.every(Number.isFinite) && c.col.every((v) => v >= 0 && v <= 1.5));
  }
  // Tile tops wind counter-clockwise seen from above (normal +y), so they render from above.
  const c = ch[0];
  for (let i = 0; i < 60; i += 9) {
    const ax = c.pos[i], ay = c.pos[i + 1], az = c.pos[i + 2], bx = c.pos[i + 3], by = c.pos[i + 4], bz = c.pos[i + 5], cx = c.pos[i + 6], cy = c.pos[i + 7], cz = c.pos[i + 8];
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (Math.abs(ay - by) < 1e-6 && Math.abs(by - cy) < 1e-6) assert.ok(ny > 0, 'top faces up');
  }
  assert.deepEqual(groundChunks(W)[3].pos, ch[3].pos, 'deterministic');
});

test('baked AO darkens tile corners at the foot of a wall', () => {
  const ch = groundChunks(W);
  let dark = 0;
  for (const c of ch) for (let t = 0; t < c.paved.length; t += 3) {
    if (c.paved[t] > 1.5) continue;
    const g = [c.col[t * 3 + 1], c.col[t * 3 + 4], c.col[t * 3 + 7]];
    if (Math.max(...g) - Math.min(...g) > 0.05) dark++;
  }
  assert.ok(dark > 100, `${dark} shaded tile triangles`);
  assert.ok(ch.some((c) => c.paved.some((v) => v === 2)), 'walls marked for side projection');
});

test('structures become boxes; stair colliders are walkable slopes', () => {
  const { visual, colliders } = structureBoxes(W);
  assert.ok(visual.length > colliders.length && colliders.length > 500);
  assert.ok(visual.every(finite) && colliders.every(finite));
  const stairs = colliders.filter((c) => c.stairs);
  assert.ok(stairs.length > 100, `${stairs.length} flights`);
  for (const s of stairs) assert.ok(s.slope <= (38.5 * Math.PI) / 180, `flight at ${(s.slope * 180 / Math.PI).toFixed(1)} deg`);
  assert.ok(visual.some((b) => b.step) && visual.some((b) => b.mat === 'metal'));
});

test('every snapped prop kind builds (no fallback box), crossbow nests have a crossbow', () => {
  const r = rng(5);
  for (const kind of Object.keys(PROP_RULES)) {
    const rule = PROP_RULES[kind];
    const rec = { kind, x: 10, y: 2, z: -4, yaw: 0.5, w: rule.footprint[0], d: rule.footprint[1], blocksNav: rule.blocksNav !== false };
    const o = propBoxes(rec, r);
    const made = o.boxes.length || o.models.length || o.lamp || o.dynamic.length || o.container;
    assert.ok(made, `${kind} builds something`);
    assert.ok(o.boxes.every(finite), kind);
    for (const m of o.models) assert.ok(MODELS[m.n] && [m.x, m.y, m.z, m.yaw].every(Number.isFinite) && m.y >= 2, `${kind} uses the model ${m.n}`);
    if (o.boxes.length) assert.ok(o.boxes.every((b) => b.y >= 2 - 0.05), `${kind} stands on its socket height`);
  }
  const nest = propBoxes({ kind: 'nest', x: 0, y: 6, z: 0, yaw: 0, w: 3, d: 3, blocksNav: true }, r);
  assert.equal(nest.models.filter((m) => /^sacks/.test(m.n)).length, 3, 'sandbags on three sides');
  assert.ok(nest.boxes.some((b) => b.mat === 'wood' && b.w > 1.5 && b.h < 0.2), 'crossbow limbs');
  assert.equal(nest.cover, 'low');
  // The parapet faces the socket's way (local -z): its collider centre sits toward (-sin, -cos).
  const n2 = propBoxes({ kind: 'nest', x: 0, y: 0, z: 0, yaw: Math.PI / 2, w: 3, d: 3 }, r);
  assert.ok(n2.collider.x < -1, `parapet at ${n2.collider.x.toFixed(2)}`);
});

test('the props of a real ward all build, and nests sit up on decks too', () => {
  const r = rng(9);
  let raised = 0;
  for (const p of W.props) { const o = propBoxes(p, r); assert.ok(o.boxes.every(finite)); if (p.kind === 'nest' && p.y > W.heightAt(p.x, p.z) + 1.5) raised++; }
  assert.ok(raised > 5, `${raised} nests on decks`);
});

test('building files land in their slots, turned with the building', () => {
  const byId = new Map(POOL.map((p) => [p.id, p]));
  const pre = W.buildings.filter((b) => b.style === 'prefab');
  assert.ok(pre.length > 20);
  for (const b of pre.slice(0, 30)) {
    const boxes = prefabBoxes(b, byId.get(b.prefab), 3);
    const R = Math.hypot(b.w, b.d) / 2 + 0.6;
    for (const q of boxes) assert.ok(Math.hypot(q.x - b.cx, q.z - b.cz) <= R, `${b.prefab} box inside its slot`);
    assert.ok(Math.min(...boxes.map((q) => q.y - q.h / 2)) >= 3 - 1.2, 'on its footing');
  }
});

test('nav: tall walls block, each terrain stair opens a way through', () => {
  const { block, open } = navLines(W);
  assert.ok(block.length > 500 && block.length <= W.walls.length);
  const stairs = W.structures.filter((s) => s.kind === 'stair').length;
  assert.ok(open.length >= stairs && open.length <= stairs * 2, `${open.length} openings for ${stairs} stairs`);
});

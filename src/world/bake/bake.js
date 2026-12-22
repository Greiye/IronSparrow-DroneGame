/* Ward baking: everything the arena needs from a grid ward that is pure data, computed once.

   bakeGrid(ward, { seed, lite }) turns the ward into flat typed arrays:
   - ground: per-chunk tile tops and retaining walls with baked corner AO (gridward.groundChunks),
     plus a second UV set (uv1, 0..1 across each chunk) for a future baked lightmap;
   - boxes: every structure and prop box as one compact row (12 floats); withPacks() then turns the
     rows into merged, non-indexed geometry per material and per 192 m tile (position, normal, uv,
     color), so the main thread builds a few dozen BufferGeometries instead of ~20 000 BoxGeometries;
   - colliders: one row of 9 floats per box (x y z w h d yaw pitch type);
   - nav: wall lines that block the ground nav grid and the stair runs that reopen it;
   - props: lamps, loose dynamic props, containers, nav rectangles and cover from the snapped props.

   No three.js and no DOM, so it runs in a Web Worker, in node tests and on the main thread alike.
   Everything a worker sends back is a plain object of typed arrays (see transferables()). */
import { groundChunks, structureBoxes, propBoxes, navLines, MAT_COL } from '../gridward.js';
import { rng } from '../grid/rng.js';
import { turnBoxes } from '../grid/angled.js';
import { midExtent, sizeClass } from '../lod.js';

// Bump when bakeGrid's output changes, so stale IndexedDB entries are ignored.
export const BAKE_VERSION = 3; // 2: the city fills the whole ward (no park); 3: blockades
export const BUCKET = 192; // metres; same tiles arena.js merges static geometry into
export const UV_TILE = 2; // metres per texture repeat on box faces (projUV(g, 2) in arena.js)

// Which merged material list a box goes to in arena.js.
export const MAT_LIST = { concrete: 'concrete', stone: 'concrete', sand: 'concrete', wood: 'wood', metal: 'metal', plaster: 'plaster', cloth: 'plaster', roof: 'roof' };
export const COLLIDER_TYPES = ['static', 'stairs', 'barricade'];

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/* A short fingerprint of a ward's layout. The arena regenerates the ward itself (it needs the
   ward's functions), so a bake made elsewhere is used only when the two fingerprints agree. */
export function wardSig(w) {
  if (w.subs) return `angled${w.subs.length}:` + w.subs.map((u) => `${u.k}.${Math.round(u.frame.yaw * 100)}.${wardSig(u.ward)}`).join('|');
  let h = 2166136261 >>> 0;
  const mix = (v) => { h ^= v & 0xff; h = Math.imul(h, 16777619) >>> 0; h ^= (v >>> 8) & 0xff; h = Math.imul(h, 16777619) >>> 0; };
  mix(w.nx); mix(w.nz); mix(Math.round(w.gx0)); mix(Math.round(w.gz0));
  const { kind, level } = w.tiles;
  for (let t = 0; t < kind.length; t++) { mix(kind[t]); mix(level[t] + 64); }
  mix(w.walls.length); mix((w.structures || []).length); mix((w.props || []).length); mix(w.buildings.length);
  return `${w.nx}x${w.nz}:${h.toString(36)}`;
}

export function bakeKey({ seed, size = 'medium', span = 0, lite = false, park = false, pool = '', layout = 'grid' }) {
  return `${layout === 'angled' ? 'angled' : 'grid'}:v${BAKE_VERSION}:${size}${span ? '@' + span : ''}:${seed}:${lite ? 'lite' : 'full'}${park ? ':park' : ''}:${pool}`;
}

// sRGB hex to linear floats, as THREE.Color(hex) gives with colour management on.
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const COL = Object.fromEntries(Object.entries(MAT_COL).map(([k, hex]) => {
  const n = parseInt(hex.slice(1), 16);
  return [k, [lin(((n >> 16) & 255) / 255), lin(((n >> 8) & 255) / 255), lin((n & 255) / 255)]];
}));

// The six faces of a unit box: normal, then two in-face axes with u x v = n (so CCW from outside).
const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
export const VERTS_PER_BOX = 36;

/* Write one box (centre, size, yaw then pitch, YXZ like THREE.Euler(pitch, yaw, 0, 'YXZ')) into the
   arrays at vertex offset o. UVs are planar in the box's own frame, like projUV before rotation. */
function writeBox(b, P, N, U, C, o, rgb) {
  const cy = Math.cos(b.yaw || 0), sy = Math.sin(b.yaw || 0), cp = Math.cos(b.pitch || 0), sp = Math.sin(b.pitch || 0);
  // R = Ry(yaw) * Rx(pitch)
  const rot = (x, y, z) => {
    const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
    return [x * cy + z1 * sy, y1, -x * sy + z1 * cy];
  };
  const hx = b.w / 2, hy = b.h / 2, hz = b.d / 2;
  let v = o;
  for (const [n, u, w] of FACES) {
    const wn = rot(n[0], n[1], n[2]);
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]);
    for (const [a, c] of CORNERS) {
      const lx = (n[0] + u[0] * a + w[0] * c) * hx, ly = (n[1] + u[1] * a + w[1] * c) * hy, lz = (n[2] + u[2] * a + w[2] * c) * hz;
      const p = rot(lx, ly, lz);
      P[v * 3] = p[0] + b.x; P[v * 3 + 1] = p[1] + b.y; P[v * 3 + 2] = p[2] + b.z;
      N[v * 3] = wn[0]; N[v * 3 + 1] = wn[1]; N[v * 3 + 2] = wn[2];
      const uu = ay ? lx : ax ? lz : lx, vv = ay ? lz : ly;
      U[v * 2] = uu / UV_TILE; U[v * 2 + 1] = vv / UV_TILE;
      C[v * 3] = rgb[0]; C[v * 3 + 1] = rgb[1]; C[v * 3 + 2] = rgb[2];
      v++;
    }
  }
}

export const LISTS = ['concrete', 'wood', 'metal', 'plaster', 'roof'];
export const BOX_STRIDE = 12; // x y z w h d yaw pitch r g b list

/* Boxes to compact rows (12 floats each), colour already resolved. This is what the cache keeps. */
export function boxRows(boxes) {
  const a = new Float32Array(boxes.length * BOX_STRIDE);
  boxes.forEach((b, i) => {
    const base = COL[b.mat] || COL.concrete, k = b.col ?? 1;
    a.set([b.x, b.y, b.z, b.w, b.h, b.d, b.yaw || 0, b.pitch || 0, base[0] * k, base[1] * k, base[2] * k, LISTS.indexOf(MAT_LIST[b.mat] || 'concrete')], i * BOX_STRIDE);
  });
  return a;
}

/* Rows to merged geometry, per material list and per 192 m tile:
   { concrete: [{ bucket, count, position, normal, uv, color, sizes }], ... }. Boxes run from the
   largest size class to the smallest, with each one's size in `sizes`, for the LOD (src/world/lod.js). */
export function packBoxes(rows) {
  const groups = new Map();
  const n = rows.length / BOX_STRIDE;
  for (let i = 0; i < n; i++) {
    const o = i * BOX_STRIDE, key = `${LISTS[rows[o + 11]]}|${Math.floor(rows[o] / BUCKET)},${Math.floor(rows[o + 2] / BUCKET)}`;
    (groups.get(key) || groups.set(key, []).get(key)).push(o);
  }
  const packs = {};
  const b = {};
  for (const [key, list] of groups) {
    const [mat, bucket] = key.split('|'), nv = list.length * VERTS_PER_BOX;
    const sizeOf = (o) => midExtent(rows[o + 3], rows[o + 4], rows[o + 5]);
    list.sort((p, q) => sizeClass(sizeOf(q)) - sizeClass(sizeOf(p)) || p - q);
    const sizes = Float32Array.from(list, sizeOf);
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
    list.forEach((o, i) => {
      b.x = rows[o]; b.y = rows[o + 1]; b.z = rows[o + 2]; b.w = rows[o + 3]; b.h = rows[o + 4]; b.d = rows[o + 5]; b.yaw = rows[o + 6]; b.pitch = rows[o + 7];
      writeBox(b, P, N, U, C, i * VERTS_PER_BOX, [rows[o + 8], rows[o + 9], rows[o + 10]]);
    });
    (packs[mat] ||= []).push({ bucket, count: nv, position: P, normal: N, uv: U, color: C, sizes });
  }
  return packs;
}

/* A compact bake plus its merged geometry (what the arena draws). Done in the worker when there is one. */
export function withPacks(bake) {
  const t = now(), packs = packBoxes(bake.boxes);
  return { ...bake, packs, stats: { ...bake.stats, ms: { ...bake.stats.ms, pack: now() - t } } };
}

function packColliders(list) {
  const a = new Float32Array(list.length * 9);
  list.forEach((b, i) => {
    a.set([b.x, b.y, b.z, b.w, b.h, b.d, b.yaw || 0, b.pitch || 0, COLLIDER_TYPES.indexOf(b.type)], i * 9);
  });
  return a;
}

const flatLines = (lines) => Float32Array.from(lines.flat());

export function bakeGrid(w, { seed = 0, lite = false } = {}) {
  const ms = {}, t0 = now();
  let t = now();
  // An angled ward (src/world/grid/angled.js) bakes each district in its own frame, then turns the
  // results into the world: chunk vertices, boxes, colliders and nav lines.
  const parts = w.subs ? w.subs.map((u, si) => ({ ward: u.ward, F: u.frame, si })) : [{ ward: w, F: null, si: 0 }];
  const ground = parts.flatMap(({ ward, F, si }) => groundChunks(ward).map((c) => {
    // Lightmap hook: uv1 runs 0..1 across the chunk's ground rectangle (walls get their foot's uv).
    const uv1 = new Float32Array((c.pos.length / 3) * 2), sx = c.x1 - c.x0 || 1, sz = c.z1 - c.z0 || 1;
    for (let v = 0; v < uv1.length / 2; v++) { uv1[v * 2] = (c.pos[v * 3] - c.x0) / sx; uv1[v * 2 + 1] = (c.pos[v * 3 + 2] - c.z0) / sz; }
    if (!F) return { ...c, uv1 };
    const pos = c.pos;
    for (let v = 0; v < pos.length; v += 3) { const [x, z] = F.toWorld(pos[v], pos[v + 2]); pos[v] = x; pos[v + 2] = z; }
    return { ...c, ci: si * 1000 + c.ci, uv1 };
  }));
  ms.ground = now() - t; t = now();

  const visual = [], colliders = [];
  for (const { ward, F } of parts) {
    const SB = structureBoxes(ward, { lite });
    visual.push(...(F ? turnBoxes(F, SB.visual) : SB.visual));
    colliders.push(...(F ? turnBoxes(F, SB.colliders) : SB.colliders).map((b) => ({ ...b, type: b.stairs ? 'stairs' : 'static' })));
  }
  ms.structures = now() - t; t = now();

  // Props, in ward order with the same stream as before (rng(seed + 61)), so a prop looks the same baked or not.
  const pr = rng(seed + 61);
  const lamps = [], dynamic = [], containers = [], navRects = [], lowCover = [], highCover = [];
  for (const rec of [...(w.props || []), ...(w.blockades || [])]) {
    const o = propBoxes(rec, pr);
    const raised = rec.y > w.heightAt(rec.x, rec.z) + 1.5; // up on a deck: the 2D nav and cover maps are for the ground
    if (o.lamp) { lamps.push(o.lamp); continue; }
    if (o.dynamic.length) { dynamic.push(...o.dynamic); continue; }
    if (o.container) { containers.push(o.container); continue; }
    visual.push(...o.boxes);
    if (o.collider) colliders.push({ ...o.collider, type: 'barricade' });
    if (raised) continue;
    if (o.nav && o.collider) navRects.push({ x: rec.x, z: rec.z, yaw: rec.yaw, w: rec.w, d: rec.d });
    if (o.cover === 'low') lowCover.push({ x: rec.x, z: rec.z, r: Math.max(rec.w, rec.d) * 0.4, low: true });
    else if (o.cover === 'high') highCover.push({ cx: rec.x, cz: rec.z, hx: rec.w / 2, hz: rec.d / 2, c: Math.cos(rec.yaw), s: Math.sin(rec.yaw) });
  }
  ms.props = now() - t; t = now();

  const boxes = boxRows(visual);
  ms.rows = now() - t; t = now();
  const L = { block: [], open: [] };
  for (const { ward, F } of parts) {
    const l = navLines(ward), turn = (q) => (F ? [...F.toWorld(q[0], q[1]), ...F.toWorld(q[2], q[3])] : q);
    L.block.push(...l.block.map(turn)); L.open.push(...l.open.map(turn));
  }
  const nav = { block: flatLines(L.block), open: flatLines(L.open) };
  ms.nav = now() - t;
  ms.total = now() - t0;

  return {
    version: BAKE_VERSION, sig: wardSig(w), lite,
    ground, boxes, colliders: packColliders(colliders), nav,
    props: { lamps, dynamic, containers, navRects, lowCover, highCover },
    stats: {
      ms, chunks: ground.length, groundTris: ground.reduce((a, c) => a + c.tris, 0),
      boxes: visual.length, boxTris: visual.length * 12, colliders: colliders.length,
    },
  };
}

// The typed-array buffers in a bake, for postMessage's transfer list (zero-copy out of a worker).
export function transferables(bake) {
  const out = [];
  const add = (a) => { if (a && a.buffer && !out.includes(a.buffer)) out.push(a.buffer); };
  for (const c of bake.ground) { add(c.pos); add(c.col); add(c.paved); add(c.uv1); }
  add(bake.boxes);
  for (const list of Object.values(bake.packs || {})) for (const p of list) { add(p.position); add(p.normal); add(p.uv); add(p.color); add(p.sizes); }
  add(bake.colliders); add(bake.nav.block); add(bake.nav.open);
  return out;
}

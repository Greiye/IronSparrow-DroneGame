/* A grid ward made solid: ground tiles, retaining walls, stairs and decks, building files and snapped
   props, as plain data (world metres) that arena.js turns into meshes, colliders and nav blocks.
   No three.js here, so the unit tests can check it in node.

   - groundChunks(): the tile surfaces and the wall faces between levels, in 16 x 16 tile chunks
     (one draw call and one trimesh collider each), with baked per-vertex ambient occlusion: tile
     corners at the foot of a wall and the bottom of every wall face are darker.
   - structureBoxes(): posts, slabs, rails and stair flights of the ward's structures. A flight is
     drawn as steps and collides as one sloped slab (38 degrees at most; the walkers climb 50+).
   - prefabBoxes(): the boxes of a building file, turned into the slot the generator gave it.
   - propBoxes(): every snapped prop as boxes, a collider, cover and nav, plus the lamps and the
     physics props (crates, barrels) the arena spawns itself. Crossbow nests: a sandbag horseshoe
     with a mounted crossbow. No guns.
   - navLines(): wall lines for the nav grid to block, and the stair runs that open them again.

   Box: { x, y, z, w, h, d, yaw, pitch, mat, col } centre and size; turned by yaw about y (local +z
   -> (sin yaw, cos yaw)), then pitched about local x (Euler 'YXZ'). */
import { TILE, T, isRoad, DISTRICTS } from './grid/constants.js';

export const CHUNK = 16; // tiles per chunk side (64 m)
const WALL_NAV = 0.45;   // a step taller than this blocks walkers (their autostep is 0.45 m)

// Surface colours (linear-ish rgb 0..1) by tile kind; lots by district.
const KIND_COL = {
  [T.MAIN]: [0.2, 0.2, 0.21], [T.STREET]: [0.25, 0.25, 0.25], [T.ALLEY]: [0.3, 0.27, 0.24],
  [T.WALK]: [0.5, 0.49, 0.46], [T.PLAZA]: [0.56, 0.52, 0.45], [T.VERGE]: [0.26, 0.36, 0.18],
};
const LOT_COL = { downtown: [0.42, 0.41, 0.39], market: [0.46, 0.4, 0.3], industrial: [0.34, 0.33, 0.31], residential: [0.3, 0.36, 0.2], ruined: [0.38, 0.33, 0.27] };
const WALL_COL = [0.5, 0.48, 0.44];
export const MAT_COL = { concrete: '#8a8780', wood: '#7a5a3a', metal: '#5f6467', plaster: '#b4a48a', roof: '#6b4a3a', sand: '#a8956a', cloth: '#8c3b2e', stone: '#7d776c' };

const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/* ---------- ground ---------- */
export function groundChunks(w, { chunk = CHUNK, skirt = 4 } = {}) {
  const { nx, nz, gx0, gz0, tiles, surf } = w, { kind, dist } = tiles;
  const tx = (i) => gx0 + i * TILE, tz = (j) => gz0 + j * TILE;
  const cnx = Math.ceil(nx / chunk), cnz = Math.ceil(nz / chunk);
  const chunks = [];
  for (let cj = 0; cj < cnz; cj++) for (let ci = 0; ci < cnx; ci++) chunks.push({ ci, cj, pos: [], col: [], paved: [], x0: tx(ci * chunk), z0: tz(cj * chunk), x1: tx(Math.min(nx, (ci + 1) * chunk)), z1: tz(Math.min(nz, (cj + 1) * chunk)), y0: Infinity, y1: -Infinity });
  const chunkOf = (i, j) => chunks[Math.floor(j / chunk) * cnx + Math.floor(i / chunk)];
  // One triangle, wound so its normal points along `n` (so the faces render from the right side).
  function tri(C, a, b, c, n, ca, cb, cc, pv) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) { [b, c] = [c, b]; [cb, cc] = [cc, cb]; }
    for (const [p, q] of [[a, ca], [b, cb], [c, cc]]) { C.pos.push(p[0], p[1], p[2]); C.col.push(q[0], q[1], q[2]); C.paved.push(pv); C.y0 = Math.min(C.y0, p[1]); C.y1 = Math.max(C.y1, p[1]); }
  }
  const quad = (C, p, cs, n, pv) => { tri(C, p[0], p[1], p[2], n, cs[0], cs[1], cs[2], pv); tri(C, p[0], p[2], p[3], n, cs[0], cs[2], cs[3], pv); };
  const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  // Ambient occlusion at a tile corner: how many of the (up to) four tiles meeting there stand higher.
  const occl = (i, j, x, z, y) => {
    let n = 0;
    for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) { const u = w.id(a, b); if (u >= 0 && surf(u, x, z) > y + 0.5) n++; }
    return 1 - 0.17 * n;
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const t = w.id(i, j), k = kind[t], C = chunkOf(i, j);
    if (k === T.VOID) continue; // an angled ward's seam or another district (src/world/grid/angled.js)
    const base = k === T.LOT ? LOT_COL[DISTRICTS[dist[t]]] || LOT_COL.downtown : KIND_COL[k] || LOT_COL.downtown;
    const n = (hash(i, j) - 0.5) * 0.06, col = [base[0] + n, base[1] + n, base[2] + n];
    const pv = k === T.LOT || k === T.VERGE ? 0 : 1;
    const xs = [tx(i), tx(i + 1), tx(i + 1), tx(i)], zs = [tz(j), tz(j), tz(j + 1), tz(j + 1)];
    const ps = xs.map((x, q) => [x, surf(t, x, zs[q]), zs[q]]);
    // corner (x, z) of tile t: the corner's own tile indices for occl are (i or i+1, j or j+1)
    const cs = ps.map((p, q) => shade(col, occl(i + (q === 1 || q === 2 ? 1 : 0), j + (q >= 2 ? 1 : 0), p[0], p[2], p[1])));
    quad(C, ps, cs, [0, 1, 0], pv);
    // Skirt down the outside of the grid, so the sunk terrain under the tiles never shows.
    const edges = [];
    if (i === 0) edges.push([3, 0, [-1, 0, 0]]);
    if (i === nx - 1) edges.push([1, 2, [1, 0, 0]]);
    if (j === 0) edges.push([0, 1, [0, 0, -1]]);
    if (j === nz - 1) edges.push([2, 3, [0, 0, 1]]);
    // ...and down the edge of a framed district, where the seam road (flat ground) takes over.
    if (i > 0 && kind[t - 1] === T.VOID) edges.push([3, 0, [-1, 0, 0]]);
    if (i < nx - 1 && kind[t + 1] === T.VOID) edges.push([1, 2, [1, 0, 0]]);
    if (j > 0 && kind[t - nx] === T.VOID) edges.push([0, 1, [0, 0, -1]]);
    if (j < nz - 1 && kind[t + nx] === T.VOID) edges.push([2, 3, [0, 0, 1]]);
    for (const [a, b, nn] of edges) {
      const A = ps[a], B = ps[b];
      quad(C, [A, B, [B[0], B[1] - skirt, B[2]], [A[0], A[1] - skirt, A[2]]], [WALL_COL, WALL_COL, shade(WALL_COL, 0.6), shade(WALL_COL, 0.6)], nn, 2);
    }
  }
  // Retaining walls: one face per tile edge, facing the lower side. Dark at the foot (baked AO).
  for (const wl of w.walls) {
    const C = chunkOf(wl.i, wl.j);
    const lo = wl.low, li = lo % nx, lj = (lo - li) / nx;
    const mx = (wl.x0 + wl.x1) / 2, mz = (wl.z0 + wl.z1) / 2;
    const n = [tx(li) + TILE / 2 - mx, 0, tz(lj) + TILE / 2 - mz];
    const a = [wl.x0, wl.top[0], wl.z0], b = [wl.x1, wl.top[1], wl.z1], c = [wl.x1, wl.bot[1], wl.z1], d = [wl.x0, wl.bot[0], wl.z0];
    const dn = shade(WALL_COL, 0.62), up = shade(WALL_COL, 1.05);
    quad(C, [a, b, c, d], [up, up, dn, dn], n, 2);
    // A coping strip on top of walls a metre or more high: a thin lighter band on the face.
    if (Math.max(wl.top[0] - wl.bot[0], wl.top[1] - wl.bot[1]) >= 1) {
      const h = 0.18, cp = shade(WALL_COL, 1.25);
      const len = Math.hypot(n[0], n[2]) || 1, ox = (n[0] / len) * 0.02, oz = (n[2] / len) * 0.02;
      quad(C, [[a[0] + ox, a[1], a[2] + oz], [b[0] + ox, b[1], b[2] + oz], [b[0] + ox, b[1] - h, b[2] + oz], [a[0] + ox, a[1] - h, a[2] + oz]], [cp, cp, cp, cp], n, 2);
    }
  }
  return chunks.filter((C) => C.pos.length).map((C) => ({ ...C, pos: Float32Array.from(C.pos), col: Float32Array.from(C.col), paved: Float32Array.from(C.paved), tris: C.pos.length / 9 }));
}

/* ---------- structures ---------- */
const lineBox = (x0, z0, x1, z1, y0, y1, th) => { // a thin upright box along a line, bottom y0 top y1 (both ends)
  const len = Math.hypot(x1 - x0, z1 - z0);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: th, h: y1 - y0, d: len, yaw: Math.atan2(x1 - x0, z1 - z0), pitch: 0 };
};
export function structureBoxes(w, { lite = false } = {}) {
  // lite (Low graphics): no mid rail, fewer balusters, half as many visible steps. Colliders never change.
  const visual = [], colliders = [];
  for (const S of w.structures || []) {
    const mat = S.mat || 'concrete';
    for (const p of S.parts) {
      if (p.t === 'post') {
        const b = { x: p.x, y: (p.y0 + p.y1) / 2, z: p.z, w: p.s, h: p.y1 - p.y0, d: p.s, yaw: 0, pitch: 0, mat };
        visual.push(b); colliders.push(b);
      } else if (p.t === 'slab') {
        const th = p.th || 0.25, b = { x: (p.x0 + p.x1) / 2, y: p.y - th / 2, z: (p.z0 + p.z1) / 2, w: p.x1 - p.x0, h: th, d: p.z1 - p.z0, yaw: 0, pitch: 0, mat: p.solid ? 'concrete' : mat };
        visual.push(b); colliders.push(b);
      } else if (p.t === 'rail') {
        const run = Math.hypot(p.x1 - p.x0, p.z1 - p.z0);
        if (run < 0.05) continue;
        if (p.slope) {
          const [ya, yb] = p.slope, rise = yb - ya, pitch = -Math.atan2(rise, run), L = Math.hypot(run, rise);
          const b = { x: (p.x0 + p.x1) / 2, y: (ya + yb) / 2 + p.h / 2, z: (p.z0 + p.z1) / 2, w: 0.08, h: p.h, d: L, yaw: Math.atan2(p.x1 - p.x0, p.z1 - p.z0), pitch, mat: 'metal' };
          visual.push(b); colliders.push(b);
        } else {
          const top = { ...lineBox(p.x0, p.z0, p.x1, p.z1, p.y + p.h - 0.08, p.y + p.h, 0.1), mat: 'metal' };
          const mid = { ...lineBox(p.x0, p.z0, p.x1, p.z1, p.y + p.h * 0.45, p.y + p.h * 0.5, 0.06), mat: 'metal' };
          visual.push(top); if (!lite) visual.push(mid);
          for (let k = 0, n = Math.max(1, Math.round(run / (lite ? 3 : 1.5))); k <= n; k++) { const t = k / n; visual.push({ x: p.x0 + (p.x1 - p.x0) * t, y: p.y + p.h / 2, z: p.z0 + (p.z1 - p.z0) * t, w: 0.07, h: p.h, d: 0.07, yaw: 0, pitch: 0, mat: 'metal' }); }
          colliders.push({ ...lineBox(p.x0, p.z0, p.x1, p.z1, p.y, p.y + p.h, 0.1), mat: 'metal' });
        }
      } else if (p.t === 'flight') {
        const run = Math.hypot(p.x1 - p.x0, p.z1 - p.z0), rise = p.y1 - p.y0;
        if (run < 0.1) continue;
        const yaw = Math.atan2(p.x1 - p.x0, p.z1 - p.z0), ux = (p.x1 - p.x0) / run, uz = (p.z1 - p.z0) / run;
        const n = Math.max(2, Math.round(rise / (lite ? 0.44 : 0.22))), sr = rise / n, sg = run / n;
        // Steps: each a block from the flight's underside line up to its tread.
        for (let k = 0; k < n; k++) {
          const u = (k + 0.5) * sg, top = p.y0 + (k + 1) * sr, bot = Math.max(p.y0, top - 0.5);
          visual.push({ x: p.x0 + ux * u, y: (top + bot) / 2, z: p.z0 + uz * u, w: p.w, h: top - bot, d: sg + 0.02, yaw, pitch: 0, mat: S.kind === 'stair' ? 'concrete' : mat, step: true });
        }
        // One sloped slab to walk on (its top surface touches the step noses).
        const L = Math.hypot(run, rise), pitch = -Math.atan2(rise, run), th = 0.3;
        const cy = (p.y0 + p.y1) / 2 - (th / 2) * Math.cos(Math.atan2(rise, run)), off = (th / 2) * Math.sin(Math.atan2(rise, run));
        colliders.push({ x: (p.x0 + p.x1) / 2 + ux * off, y: cy, z: (p.z0 + p.z1) / 2 + uz * off, w: p.w, h: th, d: L, yaw, pitch, mat, stairs: true, slope: Math.atan2(rise, run) });
      }
    }
  }
  return { visual, colliders };
}

/* ---------- building files ---------- */
// World boxes of a prefab building b (a ward building with style 'prefab'), its frame at the footing y.
export function prefabBoxes(b, prefab, base = 0) {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  return prefab.boxes.map((q) => ({ ...q, x: b.cx + q.x * c + q.z * s, z: b.cz - q.x * s + q.z * c, y: base + q.y, yaw: q.yaw + b.yaw, local: q }));
}

/* ---------- props ---------- */
const P = (x, z, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c]; };
/* Blockade heaps across a road (local x spans the road, local z runs along it). Every kind reaches
   ~4 m somewhere and the collider is 4.5 m, above any vault (2.3 m). */
function blockade(rec, B, r, cars) {
  const W = rec.w, half = W / 2;
  const car = (lx, ly, lz, yaw, pitch, col) => cars.push({ lx, ly, lz, yaw, pitch, col }); // a dead car (a street model, placed by arena.js)
  switch (rec.sub) {
    case 'cars': { // two courses of cars pushed across, a third tipped on top
      const n = Math.max(2, Math.round(W / 2.1));
      for (let i = 0; i < n; i++) car(-half + (i + 0.5) * (W / n), 0, (r() - 0.5) * 1.2, Math.PI / 2 + (r() - 0.5) * 0.5, 0, 0.45 + r() * 0.4);
      for (let i = 0; i < n - 1; i++) car(-half + (i + 1) * (W / n), 1.5, (r() - 0.5) * 0.8, Math.PI / 2 + (r() - 0.5) * 0.7, (r() - 0.5) * 0.4, 0.4 + r() * 0.4);
      car((r() - 0.5) * W * 0.4, 3.0, 0, r() * 3, 0.5, 0.35 + r() * 0.3);
      break;
    }
    case 'collapse': { // a building came down across the street: slabs, a floor plate, broken columns
      B(0, 1.2, 0, W + 1.2, 2.4, 3.4, 'concrete', { col: 0.8 });
      B((r() - 0.5) * 2, 3.0, 0.4, W * 0.9, 0.5, 4.2, 'concrete', { pitch: 0.35, col: 0.9 });
      B(-half * 0.5, 3.6, -0.6, W * 0.45, 1.6, 1.0, 'concrete', { yaw: 0.3, col: 0.7 });
      for (let i = 0; i < 4; i++) B(-half + r() * W, 0.6, (r() - 0.5) * 4.5, 1 + r() * 1.5, 1.2, 1 + r(), 'concrete', { yaw: r() * 3, col: 0.6 + r() * 0.3 });
      for (let i = 0; i < 3; i++) B(-half + r() * W, 3.4, (r() - 0.5) * 2, 0.5, 2.6, 0.5, 'plaster', { pitch: (r() - 0.5) * 0.9, yaw: r() * 3 });
      break;
    }
    case 'mech': { // a war-mech fell on its face across the road; one leg still up
      B(0, 1.5, 0, Math.min(W, 6), 3.0, 3.2, 'metal', { col: 0.45, yaw: 0.15 });           // torso
      B(-half * 0.55, 3.5, 0.3, 2.0, 1.6, 2.0, 'metal', { col: 0.35, yaw: 0.4 });         // head
      B(half * 0.7, 2.0, -0.8, 1.2, 4.2, 1.2, 'metal', { col: 0.4, pitch: 0.5 });         // raised leg
      B(-half * 0.8, 0.8, 1.2, 1.1, 1.1, 4.0, 'metal', { col: 0.42, yaw: 1.1 });          // arm
      for (let i = 0; i < 4; i++) B(-half + r() * W, 0.3, (r() - 0.5) * 4, 0.8 + r(), 0.5, 0.6 + r(), 'metal', { yaw: r() * 3, col: 0.3 + r() * 0.3 });
      break;
    }
    case 'tank': { // a dead tank broadside, with a wreck wedged beside it
      B(0, 1.0, 0, Math.min(W - 1, 7), 1.6, 3.4, 'metal', { col: 0.5 });                   // hull
      for (const s of [-1, 1]) B(0, 0.55, s * 1.75, Math.min(W - 1, 7.4), 1.1, 0.7, 'metal', { col: 0.3 }); // treads
      B(0.4, 2.3, 0, 2.6, 1.0, 2.4, 'metal', { col: 0.48, yaw: 0.3 });                    // turret
      B(2.6, 2.4, -0.6, 3.6, 0.3, 0.3, 'metal', { col: 0.35, yaw: 0.3, pitch: -0.1 });    // barrel
      car(-half + 1.2, 1.8, 0.4, 0.4, 0.8, 0.35);
      B(0, 3.6, 0, Math.min(W - 1, 5), 0.6, 1.0, 'metal', { col: 0.3, yaw: 0.8 });        // armour sheet thrown on top
      break;
    }
    default: { // military roadblock: concrete blocks two high, a container, sandbags, hedgehogs
      const n = Math.max(2, Math.round(W / 1.6));
      for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) B(-half + (i + 0.5) * (W / n), 0.55 + k * 1.1, k * 0.15, W / n - 0.08, 1.1, 1.2, 'concrete', { col: 0.75 + ((i + k) % 3) * 0.08 });
      B((r() - 0.5) * (W - 6), 3.4, 0.2, Math.min(W, 6), 1.2, 2.4, 'metal', { col: 0.55 });
      for (let i = 0; i < 3; i++) B(-half + r() * W, 0.3, -1.4, 1.2, 0.6, 0.6, 'sand', { col: 0.9 });
      for (let i = 0; i < 3; i++) { const lx = -half + (i + 0.5) * (W / 3); for (const a of [0.62, -0.62]) B(lx, 0.62, 1.6, 0.16, 1.9, 0.16, 'metal', { yaw: a, pitch: 0.7 * a }); }
      for (let i = 0; i < 4; i++) B(-half + (i + 0.5) * (W / 4), 3.0, -0.5, 0.08, 1.8, 0.08, 'metal');       // wire posts
      B(0, 3.8, -0.5, W, 0.05, 0.05, 'metal');
    }
  }
}

export function propBoxes(rec, r = Math.random) {
  const { x, y, z, yaw } = rec, at = P(x, z, yaw), out = { boxes: [], collider: null, cover: null, nav: rec.blocksNav, lamp: null, dynamic: [], cars: [] };
  const B = (lx, ly, lz, w, h, d, mat, extra = {}) => { const [wx, wz] = at(lx, lz); out.boxes.push({ x: wx, y: y + ly, z: wz, w, h, d, yaw: yaw + (extra.yaw || 0), pitch: extra.pitch || 0, mat, col: extra.col }); };
  const solid = (h) => { out.collider = { x, y: y + h / 2, z, w: rec.w, h, d: rec.d, yaw, pitch: 0 }; };
  const sandRow = (lx0, lx1, lz, h, turn = 0) => { // a short wall of sandbags along local x (or z when turned)
    const len = Math.abs(lx1 - lx0), n = Math.max(2, Math.round(len / 0.7)), courses = Math.round(h / 0.28);
    for (let i = 0; i < n; i++) for (let k = 0; k < courses; k++) {
      const u = lx0 + (lx1 - lx0) * ((i + 0.5 + (k % 2) * 0.25) / n);
      if (u > Math.max(lx0, lx1)) continue;
      const tone = 0.85 + ((i * 7 + k * 3) % 5) * 0.06;
      if (turn) B(lz, 0.15 + k * 0.27, u, 0.42, 0.3, len / n + 0.04, 'sand', { col: tone });
      else B(u, 0.15 + k * 0.27, lz, len / n + 0.04, 0.3, 0.42, 'sand', { col: tone });
    }
  };
  switch (rec.kind) {
    case 'lamp': out.lamp = { x, z, y, face: yaw - Math.PI / 2 }; out.nav = false; break;
    case 'crate': case 'barrel': out.dynamic.push({ kind: rec.kind, x, z, y }); out.nav = false; break;
    case 'nest': { // crossbow nest: sandbags on three sides (open at the back) and a crossbow on a post
      sandRow(-1.3, 1.3, -1.3, 1.0); sandRow(-1.1, 0.6, -1.3, 0.8, 1); sandRow(-1.1, 0.6, 1.3, 0.8, 1);
      B(0, 0.55, -0.2, 0.18, 1.1, 0.18, 'wood');                 // pivot post
      B(0, 1.15, -0.45, 0.16, 0.14, 1.5, 'wood', { pitch: -0.08 }); // stock
      B(0, 1.2, -1.15, 1.7, 0.08, 0.1, 'wood', { yaw: 0 });         // bow limbs
      B(-0.7, 1.2, -1.0, 0.5, 0.06, 0.06, 'metal', { yaw: 0.5 }); B(0.7, 1.2, -1.0, 0.5, 0.06, 0.06, 'metal', { yaw: -0.5 }); // string
      B(0.9, 0.35, 0.5, 0.7, 0.7, 0.4, 'wood');                  // bolt box
      out.collider = { x: at(0, -1.3)[0], y: y + 0.5, z: at(0, -1.3)[1], w: 2.8, h: 1.0, d: 0.5, yaw, pitch: 0 };
      out.cover = 'low'; break;
    }
    case 'sandbags': sandRow(-rec.w / 2, rec.w / 2, 0, 0.9); solid(0.9); out.cover = 'low'; break;
    case 'barricade': B(0, 0.2, 0, rec.w, 0.4, 0.62, 'concrete'); B(0, 0.62, 0, rec.w, 0.45, 0.3, 'concrete'); solid(0.85); out.cover = 'low'; break;
    case 'hedgehog': for (const [a, b] of [[0.62, 0], [-0.62, 0], [0, 0.62]]) B(0, 0.62, 0, 0.16, 1.9, 0.16, 'metal', { yaw: a + b, pitch: 0.7 * (a || b) }); solid(1.2); break;
    case 'rubble': for (let i = 0; i < 6; i++) B(-1.6 + i * 0.65, 0.4 + (i % 3) * 0.35, (r() - 0.5) * 0.6, 1.1, 0.9 + (i % 2) * 0.8, 1.2, 'concrete', { yaw: (r() - 0.5) * 0.8 }); solid(1.9); out.cover = 'high'; break;
    case 'bench': B(0, 0.45, 0, 2, 0.08, 0.45, 'wood'); B(0, 0.75, 0.2, 2, 0.45, 0.06, 'wood'); B(-0.85, 0.22, 0, 0.08, 0.45, 0.4, 'metal'); B(0.85, 0.22, 0, 0.08, 0.45, 0.4, 'metal'); solid(0.9); out.cover = 'low'; break;
    case 'well': for (const [lx, lz, ww, dd] of [[0, -0.85, 2, 0.3], [0, 0.85, 2, 0.3], [-0.85, 0, 0.3, 1.4], [0.85, 0, 0.3, 1.4]]) B(lx, 0.4, lz, ww, 0.8, dd, 'stone');
      B(-0.85, 1.2, 0, 0.12, 2.4, 0.12, 'wood'); B(0.85, 1.2, 0, 0.12, 2.4, 0.12, 'wood'); B(0, 2.3, 0, 1.9, 0.12, 0.12, 'wood'); solid(0.8); out.cover = 'low'; break;
    case 'fence': for (let i = 0; i < 3; i++) B(0, 0.3 + i * 0.35, 0, rec.w, 0.12, 0.05, 'wood'); for (const lx of [-rec.w / 2, 0, rec.w / 2]) B(lx, 0.6, 0, 0.1, 1.2, 0.1, 'wood'); solid(1.1); out.cover = 'low'; break;
    case 'laundry': B(-rec.w / 2, 1.8, 0, 0.08, 3.6, 0.08, 'wood'); B(rec.w / 2, 1.8, 0, 0.08, 3.6, 0.08, 'wood'); B(0, 3.4, 0, rec.w, 0.02, 0.02, 'metal');
      for (let i = 0; i < 4; i++) B(-1.3 + i * 0.85, 2.95, 0, 0.6, 0.8 + (i % 2) * 0.2, 0.02, 'cloth', { col: 0.7 + i * 0.12 }); out.nav = false; break;
    case 'stall': B(0, 0.85, 0, 2.8, 0.1, 1.6, 'wood'); B(0, 0.4, 0.6, 2.8, 0.8, 0.08, 'wood'); for (const lx of [-1.35, 1.35]) for (const lz of [-0.75, 0.75]) B(lx, 1.2, lz, 0.1, 2.4, 0.1, 'wood');
      B(0, 2.4, 0, 3.1, 0.05, 2.1, 'cloth', { pitch: 0.12 }); B(-0.6, 1.05, -0.2, 0.5, 0.3, 0.4, 'wood'); B(0.5, 1.05, 0.1, 0.6, 0.25, 0.5, 'wood'); solid(1.0); out.cover = 'low'; break;
    case 'cart': case 'burntcart': {
      const m = rec.kind === 'burntcart' ? 'metal' : 'wood', k = rec.kind === 'burntcart' ? 0.35 : 1;
      B(0, 0.75, 0, 1.4, 0.5, 2.3, m, { col: k }); for (const lx of [-0.75, 0.75]) B(lx, 0.45, 0.3, 0.1, 0.9, 0.9, 'wood', { col: k }); B(0, 0.55, -1.6, 0.08, 0.08, 1.2, 'wood', { col: k }); solid(1.0); out.cover = 'low'; break;
    }
    case 'pallet': B(0, 0.08, 0, 1.4, 0.15, 1, 'wood'); B(0, 0.5, 0, 1.1, 0.7, 0.8, 'wood', { col: 0.85 }); solid(0.85); out.cover = 'low'; break;
    case 'pipes': B(0, 0.3, 0.2, 4, 0.5, 0.5, 'metal'); B(0, 0.3, -0.25, 4, 0.5, 0.5, 'metal', { col: 0.8 }); B(0, 0.75, 0, 4, 0.45, 0.45, 'metal', { col: 0.9 }); solid(1.0); out.cover = 'low'; break;
    case 'husk': B(0, 0.8, 0, 2.2, 1.6, 2.4, 'metal', { col: 0.6 }); B(0.3, 1.9, -0.3, 1.2, 0.7, 1.1, 'metal', { col: 0.5, yaw: 0.4 }); B(-1.2, 0.4, 0.8, 0.5, 0.8, 0.5, 'metal', { col: 0.45 }); solid(2.0); out.cover = 'high'; break;
    case 'scrap': for (let i = 0; i < 5; i++) B((r() - 0.5) * 1.4, 0.2 + i * 0.12, (r() - 0.5) * 1.4, 0.4 + r() * 0.8, 0.25, 0.3 + r() * 0.6, 'metal', { yaw: r() * 3, col: 0.5 + r() * 0.4 }); solid(0.8); out.cover = 'low'; break;
    case 'debris': for (let i = 0; i < 3; i++) B((r() - 0.5) * 1.5, 0.3, (r() - 0.5) * 1.5, 1.2 + r(), 0.25, 0.8 + r() * 0.6, 'concrete', { yaw: r() * 3, pitch: (r() - 0.5) * 0.5 }); solid(0.6); out.cover = 'low'; break;
    case 'beam': B(0, 0.5, 0, 5, 0.45, 0.45, 'wood', { pitch: 0.18, col: 0.75 }); solid(0.8); out.cover = 'low'; break;
    case 'container': out.container = { x, z, y, yaw }; out.boxes = []; out.cover = 'high'; break;
    case 'blockade': {
      const cars = [];
      blockade(rec, B, r, cars);
      // World poses: x y z is the point the car turns about, half its height up.
      out.cars = cars.map((c) => { const [wx, wz] = at(c.lx, c.lz); return { x: wx, y: y + c.ly + 0.75, z: wz, yaw: yaw + c.yaw, pitch: c.pitch, col: c.col }; });
      out.collider = { x, y: y + 2.25, z, w: rec.w, h: 4.5, d: rec.d, yaw, pitch: 0 }; out.cover = 'high'; break;
    }
    default: B(0, 0.5, 0, rec.w, 1, rec.d, 'concrete'); solid(1);
  }
  return out;
}

/* ---------- nav ---------- */
// Wall segments the nav grid blocks, and the stair runs (bottom to top landing) that open them again.
export function navLines(w) {
  const block = [], open = [];
  const tun = w.tiles.tun;
  for (const wl of w.walls) {
    if (tun && (tun[wl.up] === 2 || tun[wl.low] === 2)) continue; // under a tunnel deck: the 2D grid walks the street on top
    if (Math.max(wl.top[0] - wl.bot[0], wl.top[1] - wl.bot[1]) > WALL_NAV) block.push([wl.x0, wl.z0, wl.x1, wl.z1]);
  }
  // Across each tunnel deck's ends: the drop into the ramp below.
  for (const U of w.tunnels || []) {
    const D = U.deck;
    if (U.axis === 'h') block.push([D.x0, D.z0, D.x0, D.z1], [D.x1, D.z0, D.x1, D.z1]);
    else block.push([D.x0, D.z0, D.x1, D.z0], [D.x0, D.z1, D.x1, D.z1]);
  }
  for (const S of w.structures || []) {
    if (S.kind !== 'stair') continue;
    const f = S.parts.find((p) => p.t === 'flight'), land = S.parts.find((p) => p.t === 'slab');
    if (!f || !land) continue;
    open.push([f.x0, f.z0, (land.x0 + land.x1) / 2, (land.z0 + land.z1) / 2]);
    // Across the wall at the landing: from the landing onto the upper tile.
    const lx = (land.x0 + land.x1) / 2, lz = (land.z0 + land.z1) / 2, up = S.link?.[1];
    if (up !== undefined) { const i = up % w.nx, j = (up - i) / w.nx; open.push([lx, lz, w.gx0 + (i + 0.5) * TILE, w.gz0 + (j + 0.5) * TILE]); }
  }
  return { block, open };
}

// Quick numbers for the PR and the perf overlay.
export function wardStats(w) {
  const roads = w.tiles.kind.reduce((a, k) => a + (isRoad(k) ? 1 : 0), 0);
  return { tiles: w.nx * w.nz, roads, walls: w.walls.length, structures: (w.structures || []).length, tunnels: (w.tunnels || []).length, props: (w.props || []).length, buildings: w.buildings.length };
}

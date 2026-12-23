/* Grid ward generator (deterministic from the seed's rng). Pure data: arena.js turns it into geometry.

   The ward sits on 4 m tiles (see constants.js, shared with the BuildingModule):
   - Roads: a ring road, a main road through the west gate, then a binary split of each half into
     blocks. Early splits are main roads (3 tiles), later ones streets (2) and, in the old and market
     quarters, alleys (1). Every child road runs into the road that bounds it, so junctions are whole
     rectangles and every block touches the network.
   - Ground: terraces. A gentle seeded height field is sampled once per junction; each road run between
     two junctions holds its level and climbs through ramp tiles (one 1 m step per 4 m tile) in the
     middle of the run. Each block is one flat plinth, at most one step from some road on its edge,
     with ramps cut into its kerb where a side has no level entry. Everything else is a retaining wall.
   - Buildings: axis-aligned footprints on the tile grid, along the block edges and facing the street
     (local -z toward it, the same frame as citygen.js), towers downtown, sheds in the industrial yards.
   - Props: placed through the snap rules (snaprules.js, snap.js) on typed sockets.
   The returned object also answers the citygen.js API (isStreet, roadKind, roadDir, occupied,
   buildings, lots, arterials, centres, density) so the rest of arena.js works unchanged. */
import { TILE, LEVEL, MAX_LEVEL, T, DIR, DISTRICTS, D, isRoad } from './constants.js';
import { buildSockets, placeProps } from './snap.js';
import { buildStructures } from './structures.js';
import { rng } from './rng.js';
import { choosePrefab } from './prefab.js';

// Share of ordinary building slots given to a building file from the pool, when it has one that fits.
export const PREFAB_SHARE = 0.35;
// Underpasses: levels down (1 m each, one ramp tile a level), level tiles kept at each mouth, metres
// between two tunnels, and one tunnel more per this many tiles.
export const TUNNEL = { depth: 4, margin: 1, spacing: 120, perTiles: 12000 };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const H_FLAG = 1, V_FLAG = 2;

// Block sizes (tiles) and road widths by district.
const STYLE = {
  downtown: { maxB: 13, minB: 6, deep: 2, plaza: 0.12, bw: [3, 5], bd: [3, 4] },
  market: { maxB: 9, minB: 5, deep: 1, plaza: 0.25, bw: [2, 3], bd: [2, 3] },
  industrial: { maxB: 15, minB: 7, deep: 2, plaza: 0.08, bw: [4, 6], bd: [3, 5] },
  residential: { maxB: 10, minB: 5, deep: 2, plaza: 0.06, bw: [2, 4], bd: [2, 3] },
  ruined: { maxB: 8, minB: 5, deep: 1, plaza: 0.1, bw: [2, 3], bd: [2, 3] },
};
// Share of blocks per district raised (or sunk) 2-3 m off their roads.
const TERRACE = { downtown: 0.3, market: 0.22, industrial: 0.18, residential: 0.35, ruined: 0.4 };
const FACADE = { downtown: 'mid', market: 'old', industrial: 'mid', residential: 'mid', ruined: 'old' };

export function generateGridWard(o) {
  const { r, x0, x1, z0, z1, gates = [], reserved = () => false, maxLevel = MAX_LEVEL, seedSalt = 0, prefabs = [], prefabShare = PREFAB_SHARE, park = false, showcase = null } = o;
  const pr = o.prefabRng || rng(0x5eed ^ Math.floor(x0 * 131 + z0 * 7)); // its own stream: the pool never moves the layout
  // ---------- tile grid ----------
  const gx0 = Math.ceil(x0 / TILE) * TILE, gz0 = Math.ceil(z0 / TILE) * TILE;
  const nx = Math.floor((x1 - gx0) / TILE), nz = Math.floor((z1 - gz0) / TILE);
  const N = nx * nz;
  const kind = new Uint8Array(N).fill(T.LOT), level = new Int8Array(N), ramp = new Uint8Array(N);
  const dist = new Uint8Array(N), flags = new Uint8Array(N), block = new Int32Array(N).fill(-1), bld = new Int32Array(N).fill(-1);
  const roadW = new Uint8Array(N); // width (tiles) of the road a road tile belongs to (max of h/v)
  const id = (i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i);
  const tx = (i) => gx0 + i * TILE, tz = (j) => gz0 + j * TILE; // tile min corner
  const cx = (i) => gx0 + (i + 0.5) * TILE, cz = (j) => gz0 + (j + 0.5) * TILE;
  const tileAt = (x, z) => id(clamp(Math.floor((x - gx0) / TILE), 0, nx - 1), clamp(Math.floor((z - gz0) / TILE), 0, nz - 1));
  const W = x1 - x0, Dp = z1 - z0, M = Math.min(W, Dp);
  // Framed mode (src/world/grid/angled.js): this grid is one district of an angled ward, laid out in
  // the district's own turned frame. `mask(x, z)` says which local points the district owns; a tile
  // with any corner outside is VOID (a seam road or another district). No ring road here: the seam
  // roads around the district (all at level 0) are the ring, so every road that runs into the void
  // and every junction that touches it sits at level 0. One district kind, no tunnels.
  const framed = typeof o.mask === 'function';
  if (framed) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!(o.mask(tx(i), tz(j)) && o.mask(tx(i + 1), tz(j)) && o.mask(tx(i), tz(j + 1)) && o.mask(tx(i + 1), tz(j + 1)))) kind[j * nx + i] = T.VOID;
  }
  const isVoid = (t) => t < 0 || kind[t] === T.VOID;

  // ---------- districts ----------
  const centres = [];
  const mk = (x, z, k, rad, bias = 0) => centres.push({ x, z, kind: k, style: FACADE[k], rad, bias });
  if (framed) mk(o.centre?.x ?? (x0 + x1) / 2, o.centre?.z ?? (z0 + z1) / 2, o.district || 'residential', M * 0.5, 0);
  else mk(x0 + W * (0.38 + 0.24 * r()), z0 + Dp * (0.32 + 0.36 * r()), 'downtown', M * 0.3, M * 0.12);
  const area = framed ? 0 : (W * Dp) / (340 * 690);
  const want = { market: 1 + (r() < 0.5 ? 1 : 0), industrial: 1 + (r() < 0.4 ? 1 : 0), residential: 2 + (r() < 0.5 ? 1 : 0), ruined: 1 + (r() < 0.5 ? 1 : 0) };
  for (const [k, n0] of framed ? [] : Object.entries(want)) {
    const n = Math.max(1, Math.round(n0 * Math.sqrt(area)));
    for (let t = 0, made = 0; t < 300 && made < n; t++) {
      const x = x0 + 30 + r() * (W - 60), z = z0 + 30 + r() * (Dp - 60);
      if (centres.some((c) => Math.hypot(c.x - x, c.z - z) < M * 0.3)) continue;
      mk(x, z, k, M * 0.2, k === 'industrial' ? M * 0.05 : 0); made++;
    }
  }
  const districtAt = (x, z) => { let b = 1e9, c1 = centres[0]; for (const c of centres) { const d = Math.hypot(x - c.x, z - c.z) - c.bias; if (d < b) { b = d; c1 = c; } } return c1; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) dist[j * nx + i] = D[districtAt(cx(i), cz(j)).kind];
  const density = framed && o.density ? o.density : (x, z) => { const c = centres[0]; return Math.exp(-(((x - c.x) ** 2 + (z - c.z) ** 2) / (c.rad * c.rad))); };

  // ---------- roads ----------
  const segments = [];
  function addSeg(axis, c0, c1, a0, a1, k) {
    const s = { axis, c0, c1, a0, a1, kind: k, w: c1 - c0 + 1, id: segments.length };
    segments.push(s);
    for (let a = a0; a <= a1; a++) for (let c = c0; c <= c1; c++) {
      const t = axis === 'h' ? id(a, c) : id(c, a);
      if (isVoid(t)) continue;
      flags[t] |= axis === 'h' ? H_FLAG : V_FLAG;
      const pr = kind[t] === T.MAIN ? 3 : kind[t] === T.STREET ? 2 : kind[t] === T.ALLEY ? 1 : 0;
      const nr = k === T.MAIN ? 3 : k === T.STREET ? 2 : 1;
      if (nr > pr) kind[t] = k;
      roadW[t] = Math.max(roadW[t], s.w);
    }
    return s;
  }
  // Verge outside the ring: 2 tiles of rough ground before the ward wall, on all four sides (with
  // `park`, the old layout, the east side opens straight onto the park instead).
  const ie = park ? nx - 1 : nx - 3; // the east ring's outer column
  const jm = clamp(Math.floor((0 - gz0) / TILE), 8, nz - 9); // the main road through the west and east gates runs at z = 0
  if (!framed) {
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (i < 2 || i > ie || j < 2 || j >= nz - 2) kind[j * nx + i] = T.VERGE;
    addSeg('v', 2, 3, 2, nz - 3, T.MAIN);              // west ring
    addSeg('v', ie - 1, ie, 2, nz - 3, T.MAIN);        // east ring
    addSeg('h', 2, 3, 2, ie, T.MAIN);                  // north ring
    addSeg('h', nz - 4, nz - 3, 2, ie, T.MAIN);        // south ring
    addSeg('h', jm - 1, jm + 1, 2, ie, T.MAIN);        // main road
  }
  const leaves = [];
  const owned = (rc) => { for (let j = rc.j0; j <= rc.j1; j++) for (let i = rc.i0; i <= rc.i1; i++) if (!isVoid(id(i, j))) return true; return false; };
  function split(rc, depth) {
    if (framed && !owned(rc)) return; // wholly another district's ground
    const w = rc.i1 - rc.i0 + 1, h = rc.j1 - rc.j0 + 1;
    const dk = DISTRICTS[dist[id((rc.i0 + rc.i1) >> 1, (rc.j0 + rc.j1) >> 1)]], st = STYLE[dk];
    if ((w <= st.maxB && h <= st.maxB) || (depth > 1 && w <= st.maxB * 1.3 && h <= st.maxB * 1.3 && r() < 0.25)) { leaves.push({ ...rc, district: dk }); return; }
    const vert = w > h ? true : w < h ? false : r() < 0.5; // vertical road splits the width
    const L = vert ? w : h;
    const rw = depth < 1 ? 3 : depth <= st.deep ? 2 : dk === 'market' || dk === 'ruined' ? 1 : 2;
    const free = L - rw - 2 * st.minB;
    if (free < 0) { leaves.push({ ...rc, district: dk }); return; }
    const p = (vert ? rc.i0 : rc.j0) + st.minB + Math.round(free * (0.3 + r() * 0.4));
    const k = rw === 3 ? T.MAIN : rw === 2 ? T.STREET : T.ALLEY;
    if (vert) {
      addSeg('v', p, p + rw - 1, rc.j0 - rc.wt, rc.j1 + rc.wb, k);
      split({ ...rc, i1: p - 1, wr: rw }, depth + 1);
      split({ ...rc, i0: p + rw, wl: rw }, depth + 1);
    } else {
      addSeg('h', p, p + rw - 1, rc.i0 - rc.wl, rc.i1 + rc.wr, k);
      split({ ...rc, j1: p - 1, wb: rw }, depth + 1);
      split({ ...rc, j0: p + rw, wt: rw }, depth + 1);
    }
  }
  if (framed) split({ i0: 0, i1: nx - 1, j0: 0, j1: nz - 1, wl: 0, wr: 0, wt: 0, wb: 0 }, 0);
  else {
    split({ i0: 4, i1: ie - 2, j0: 4, j1: jm - 2, wl: 2, wr: 2, wt: 2, wb: 3 }, 0);
    split({ i0: 4, i1: ie - 2, j0: jm + 2, j1: nz - 5, wl: 2, wr: 2, wt: 3, wb: 2 }, 0);
  }
  // Framed: a leaf that touches the void is cut by the seam. It becomes rough verge at level 0 (the
  // seam's level), so the edge of the district never needs a wall, and every road reaches the seam.
  const nearVoid = (i, j) => { for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (isVoid(id(i + a, j + b))) return true; return false; };
  // What is left clear of the seam, if it is still a fair block (sides pulled in one row at a time
  // from the seam side), stays a block; the rest is verge.
  const cutLeaves = [];
  if (framed) for (let q = leaves.length - 1; q >= 0; q--) {
    const lf = leaves[q];
    const rowBad = (i0, i1, j0, j1) => { for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (nearVoid(i, j)) return true; return false; };
    if (!rowBad(lf.i0, lf.i1, lf.j0, lf.j1)) continue;
    const k = { i0: lf.i0, i1: lf.i1, j0: lf.j0, j1: lf.j1 };
    for (let it = 0; it < 64 && k.i0 <= k.i1 && k.j0 <= k.j1; it++) {
      const sides = [
        ['j0', rowBad(k.i0, k.i1, k.j0, k.j0), 1], ['j1', rowBad(k.i0, k.i1, k.j1, k.j1), -1],
        ['i0', rowBad(k.i0, k.i0, k.j0, k.j1), 1], ['i1', rowBad(k.i1, k.i1, k.j0, k.j1), -1],
      ].filter((e) => e[1]);
      if (!sides.length) break;
      // Pull in the side with the most seam on it first.
      const cnt = (e) => { let n = 0; const [i0, i1, j0, j1] = e[0] === 'j0' ? [k.i0, k.i1, k.j0, k.j0] : e[0] === 'j1' ? [k.i0, k.i1, k.j1, k.j1] : e[0] === 'i0' ? [k.i0, k.i0, k.j0, k.j1] : [k.i1, k.i1, k.j0, k.j1]; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (nearVoid(i, j)) n++; return n / ((i1 - i0 + 1) * (j1 - j0 + 1)); };
      sides.sort((p2, q2) => cnt(q2) - cnt(p2));
      k[sides[0][0]] += sides[0][2];
    }
    const keep = k.i1 - k.i0 >= 3 && k.j1 - k.j0 >= 3 && !rowBad(k.i0, k.i1, k.j0, k.j1);
    for (let j = lf.j0; j <= lf.j1; j++) for (let i = lf.i0; i <= lf.i1; i++) {
      if (keep && i >= k.i0 && i <= k.i1 && j >= k.j0 && j <= k.j1) continue;
      const t = id(i, j); if (!isVoid(t)) { kind[t] = T.VERGE; level[t] = 0; }
    }
    if (keep) Object.assign(lf, k); else { leaves.splice(q, 1); cutLeaves.push(lf); }
  }

  // ---------- levels: height field -> junctions -> road runs ----------
  const ph = [r() * 6.28, r() * 6.28, r() * 6.28, r() * 6.28];
  const field = (x, z) => {
    const a = 0.5 + 0.5 * Math.sin(x * 0.011 + ph[0]) * Math.cos(z * 0.0125 + ph[1]);
    const b = 0.5 + 0.5 * Math.sin((x + z) * 0.0075 + ph[2]) * Math.cos((x - z) * 0.006 + ph[3]);
    const fade = park ? 1 - smooth(x1 - 110, x1 - 6, x) : 1; // old layout: levels fall away toward the park
    return maxLevel * (0.65 * a + 0.35 * b) * (0.25 + 0.75 * fade);
  };
  const lvl = (x, z) => clamp(Math.round(field(x, z)), 0, maxLevel);
  // Junction regions: connected tiles that belong to a horizontal and a vertical road.
  const jid = new Int32Array(N).fill(-1), junctions = [];
  for (let t = 0; t < N; t++) {
    if (flags[t] !== 3 || jid[t] >= 0) continue;
    const J = { id: junctions.length, i0: 1e9, i1: -1, j0: 1e9, j1: -1 }, stack = [t];
    jid[t] = J.id;
    while (stack.length) {
      const q = stack.pop(), i = q % nx, j = (q - i) / nx;
      J.i0 = Math.min(J.i0, i); J.i1 = Math.max(J.i1, i); J.j0 = Math.min(J.j0, j); J.j1 = Math.max(J.j1, j);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n2 = id(i + di, j + dj); if (n2 >= 0 && flags[n2] === 3 && jid[n2] < 0) { jid[n2] = J.id; stack.push(n2); } }
    }
    J.x = (tx(J.i0) + tx(J.i1 + 1)) / 2; J.z = (tz(J.j0) + tz(J.j1 + 1)) / 2;
    J.level = lvl(J.x, J.z);
    if (framed) { // a junction on the seam sits at the seam's level
      for (let j = J.j0; j <= J.j1 && J.level; j++) for (let i = J.i0; i <= J.i1; i++) if (jid[id(i, j)] === J.id && nearVoid(i, j)) { J.level = 0; break; }
    }
    junctions.push(J);
  }
  // Runs: the stretch of a road between two junctions. A run of n tiles can climb n levels.
  const runs = [];
  for (const s of segments) {
    let start = null, prevJ = -1;
    for (let a = s.a0; a <= s.a1 + 1; a++) {
      const t = a > s.a1 ? -1 : s.axis === 'h' ? id(a, s.c0) : id(s.c0, a);
      let J = !isVoid(t) ? jid[t] : -2;
      // Framed: a stretch of road that runs along the seam stays at the seam's level (level 0, flat),
      // like the void itself, so no road stands above the seam beside it.
      if (framed && J === -1) for (let c = s.c0; c <= s.c1; c++) if (s.axis === 'h' ? nearVoid(a, c) : nearVoid(c, a)) { J = -2; break; }
      if (J === -1) { if (start === null) start = a; continue; }
      if (start !== null) runs.push({ seg: s, a0: start, a1: a - 1, jl: prevJ, jr: J >= 0 ? J : -1 });
      start = null;
      if (J >= 0) prevJ = J;
      else if (framed) prevJ = -1; // past the void: the next run starts on the seam
    }
  }
  for (let it = 0, changed = true; changed && it < 200; it++) {
    changed = false;
    for (const ru of runs) {
      if (framed && (ru.jl < 0) !== (ru.jr < 0)) { // one end on the seam (level 0): the other climbs at most n
        const A = junctions[ru.jl >= 0 ? ru.jl : ru.jr], n = ru.a1 - ru.a0 + 1;
        if (A.level > n) { A.level--; changed = true; }
        continue;
      }
      if (ru.jl < 0 || ru.jr < 0) continue;
      const A = junctions[ru.jl], B = junctions[ru.jr], n = ru.a1 - ru.a0 + 1;
      if (Math.abs(A.level - B.level) > n) { (A.level > B.level ? A : B).level--; changed = true; }
    }
  }
  for (const J of junctions) for (let j = J.j0; j <= J.j1; j++) for (let i = J.i0; i <= J.i1; i++) if (jid[id(i, j)] === J.id) level[id(i, j)] = J.level;
  for (const ru of runs) {
    const s = ru.seg, n = ru.a1 - ru.a0 + 1;
    const mid = (a) => (s.axis === 'h' ? lvl(cx(a), cz((s.c0 + s.c1) / 2)) : lvl(cx((s.c0 + s.c1) / 2), cz(a)));
    const L0 = ru.jl >= 0 ? junctions[ru.jl].level : framed ? 0 : ru.jr >= 0 ? junctions[ru.jr].level : mid(ru.a0);
    const L1 = ru.jr >= 0 ? junctions[ru.jr].level : framed ? 0 : L0;
    const d = L1 - L0, nr = Math.abs(d), s0 = ru.a0 + Math.floor((n - nr) / 2);
    let cur = L0;
    for (let a = ru.a0; a <= ru.a1; a++) {
      let rd = 0, here = cur;
      if (a >= s0 && a < s0 + nr) {
        if (d > 0) { here = cur; cur++; rd = s.axis === 'h' ? 1 : 3; } else { cur--; here = cur; rd = s.axis === 'h' ? 2 : 4; }
      }
      for (let c = s.c0; c <= s.c1; c++) { const t = s.axis === 'h' ? id(a, c) : id(c, a); if (t >= 0) { level[t] = here; ramp[t] = rd; } }
    }
  }
  // Verge: the level of the ring next to it.
  if (!framed) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const t = id(i, j); if (kind[t] !== T.VERGE) continue;
    const ii = clamp(i, 2, ie), jj = clamp(j, 2, nz - 3), q = id(ii, jj);
    level[t] = level[q] + (ramp[q] && ramp[q] <= 2 && i < 2 ? 0 : 0); ramp[t] = 0;
    if (ramp[q]) level[t] = level[q] + 1; // beside a ring ramp: stay on the high side (a wall, not a hole)
  }

  // ---------- blocks ----------
  const blocks = [], lots = [];
  const isGateArea = (x, z, pad) => reserved(x, z, pad);
  for (const lf of leaves) {
    const b = { id: blocks.length, ...lf, ramps: [] };
    blocks.push(b);
    const st = STYLE[lf.district];
    const bx = (tx(lf.i0) + tx(lf.i1 + 1)) / 2, bz = (tz(lf.j0) + tz(lf.j1 + 1)) / 2;
    b.x = bx; b.z = bz;
    b.plaza = r() < st.plaza || isGateArea(bx, bz, 10);
    // Level: near the field, at most one step from some road along its edge.
    const edge = [];
    for (let i = lf.i0; i <= lf.i1; i++) edge.push([i, lf.j0 - 1, i, lf.j0, 0, 1], [i, lf.j1 + 1, i, lf.j1, 0, -1]);
    for (let j = lf.j0; j <= lf.j1; j++) edge.push([lf.i0 - 1, j, lf.i0, j, 1, 0], [lf.i1 + 1, j, lf.i1, j, -1, 0]);
    const adj = edge.map((e) => id(e[0], e[1])).filter((t) => t >= 0 && isRoad(kind[t]));
    const lo = adj.length ? Math.min(...adj.map((t) => level[t])) : 0, hi = adj.length ? Math.max(...adj.map((t) => level[t])) : 0; // no road beside it (framed, cut by the seam): verge at 0
    let L = clamp(lvl(bx, bz), lo - 2, hi + 2); // two steps off the roads at most: stairs climb those
    if (r() < 0.5) { let best = L, bd = 9; for (const t of adj) { const dd = Math.abs(level[t] - L); if (dd < bd) { bd = dd; best = level[t]; } } L = best; }
    // Raised plinths and sunken yards: two or three metres off every road around them, reached by stairs.
    const tr = TERRACE[lf.district] ?? 0;
    if (!isGateArea(bx, bz, 30) && r() < tr) {
      const step = r() < 0.25 ? 3 : 2;
      L = r() < 0.7 || lo - step < 0 ? hi + step : lo - step;
    }
    b.level = L = clamp(L, 0, maxLevel + 3);
    for (let j = lf.j0; j <= lf.j1; j++) for (let i = lf.i0; i <= lf.i1; i++) {
      const t = id(i, j);
      level[t] = L; block[t] = b.id;
      const border = i === lf.i0 || i === lf.i1 || j === lf.j0 || j === lf.j1;
      kind[t] = b.plaza ? T.PLAZA : border || lf.i1 - lf.i0 < 3 || lf.j1 - lf.j0 < 3 ? T.WALK : T.LOT;
    }
    // Kerb ramps: on each side with no level entry, one ramp near the middle to a road one step away.
    const sides = [
      edge.filter((e) => e[5] === 1), edge.filter((e) => e[5] === -1), edge.filter((e) => e[4] === 1), edge.filter((e) => e[4] === -1),
    ];
    let entries = 0;
    for (const side of sides) {
      const flat = side.filter((e) => { const t = id(e[0], e[1]); return t >= 0 && isRoad(kind[t]) && !ramp[t]; });
      const levelEntry = flat.some((e) => level[id(e[0], e[1])] === L);
      if (levelEntry) entries++;
      const want = levelEntry ? (side.length >= 8 && r() < 0.45 ? 1 : 0) : side.length >= 8 ? 2 : 1;
      if (!want) continue;
      const cand = flat.filter((e) => Math.abs(level[id(e[0], e[1])] - L) === 1)
        .filter((e) => { const [, , i, j] = e; return !((i === lf.i0 || i === lf.i1) && (j === lf.j0 || j === lf.j1)); }) // not on a corner
        .sort((p, q) => Math.abs(p[2] + p[3] - (lf.i0 + lf.i1 + lf.j0 + lf.j1) / 2) - Math.abs(q[2] + q[3] - (lf.i0 + lf.i1 + lf.j0 + lf.j1) / 2));
      const took = [];
      for (const e of cand) {
        if (took.length >= want) break;
        if (took.some((q) => Math.abs(q[2] - e[2]) + Math.abs(q[3] - e[3]) < 3)) continue; // keep two ramps apart
        if (levelEntry && flat.some((f) => level[id(f[0], f[1])] === L && Math.abs(f[2] - e[2]) + Math.abs(f[3] - e[3]) < 3)) continue;
        took.push(e);
      }
      for (const [ri, rj, bi, bj, di, dj] of took) {
        const rt = id(ri, rj), bt = id(bi, bj), rl = level[rt];
        if (rl > L) { level[bt] = L; ramp[bt] = di === 1 ? 2 : di === -1 ? 1 : dj === 1 ? 4 : 3; } // rises out toward the road
        else { level[bt] = rl; ramp[bt] = di === 1 ? 1 : di === -1 ? 2 : dj === 1 ? 3 : 4; } // rises in toward the block
        kind[bt] = T.WALK;
        b.ramps.push(bt); if (!levelEntry) entries++;
      }
    }
    b.entries = entries;
    if (b.plaza) lots.push({ x: bx, z: bz, w: (lf.i1 - lf.i0 + 1) * TILE - 2, d: (lf.j1 - lf.j0 + 1) * TILE - 2, yaw: 0, plaza: true, district: lf.district });
  }

  // ---------- tunnels ----------
  // Underpasses at crossroads: one lane of a straight road dips under the junction. Ramps drop one
  // level a tile to TUNNEL.depth below the street on both sides, and a deck carries the crossing over
  // the covered middle (the deck is a structure: src/world/grid/structures.js). The road's other
  // lanes stay at street level beside the open ramps. Chosen without the ward's rng (inner main roads, then
  // the longest level runs first), so the rest of the layout never moves with them. Below the flood
  // line the floor is drowned: swim it, or cross on top.
  const tun = new Uint8Array(N); // 1 = ramp, 2 = covered
  const tunnels = [];
  {
    const { depth, margin, spacing, perTiles } = TUNNEL;
    const want = framed ? 0 : 1 + Math.floor(N / perTiles), need = depth + margin + 1;
    const levelRun = (ru, L) => {
      const s = ru.seg;
      for (let a = ru.a0; a <= ru.a1; a++) for (let c = s.c0; c <= s.c1; c++) { const t = s.axis === 'h' ? id(a, c) : id(c, a); if (t < 0 || ramp[t] || level[t] !== L || !isRoad(kind[t])) return false; }
      return true;
    };
    const cands = [];
    for (const A of runs) {
      if (A.jr < 0 || A.seg.w < 2) continue;
      const B = runs.find((q) => q.seg === A.seg && q.jl === A.jr && q.a0 > A.a1);
      if (!B) continue;
      const L = junctions[A.jr].level, s = A.seg;
      if (A.a1 - A.a0 + 1 < need || B.a1 - B.a0 + 1 < need || !levelRun(A, L) || !levelRun(B, L)) continue;
      const c = s.w === 3 ? s.c0 + 1 : s.c0, a0 = A.a1 - depth, a1 = B.a0 + depth; // one tile of cover either side of the junction
      const P = (a) => (s.axis === 'h' ? [a, c] : [c, a]);
      let ok = true;
      for (let a = a0; a <= a1 && ok; a++) {
        const [i, j] = P(a), t = id(i, j);
        if (t < 0 || ramp[t] || level[t] !== L || !isRoad(kind[t]) || reserved(cx(i), cz(j), 12)) ok = false;
        // Both sides of the cut stand at street level (so its rails stand on the ground), with no kerb
        // ramp stepping down onto it.
        for (const d of [-1, 1]) { const [ni, nj] = s.axis === 'h' ? [i, j + d] : [i + d, j], u = id(ni, nj); if (u < 0 || ramp[u] || level[u] !== L) ok = false; }
      }
      if (ok) cands.push({ s, c, a0, a1, L, n: A.a1 - A.a0 + B.a1 - B.a0 });
    }
    const ring = (x) => (x.s.id < 4 ? 1 : 0); // the ring road hugs the ward wall: inner roads first
    cands.sort((p, q) => ring(p) - ring(q) || (q.s.kind === T.MAIN) - (p.s.kind === T.MAIN) || q.n - p.n || p.s.id - q.s.id || p.a0 - q.a0);
    for (const { s, c, a0, a1, L } of cands) {
      if (tunnels.length >= want) break;
      const P = (a) => (s.axis === 'h' ? [a, c] : [c, a]);
      const [i0, j0] = P(a0), [i1, j1] = P(a1);
      const mx = (tx(i0) + tx(i1 + 1)) / 2, mz = (tz(j0) + tz(j1 + 1)) / 2;
      if (tunnels.some((q) => Math.hypot(q.cx - mx, q.cz - mz) < spacing)) continue;
      const down = s.axis === 'h' ? 2 : 4, up = s.axis === 'h' ? 1 : 3; // ramps rise back toward their mouths
      for (let a = a0; a <= a1; a++) {
        const [i, j] = P(a), t = id(i, j), k = a - a0, e = a1 - a;
        if (k < depth) { level[t] = L - k - 1; ramp[t] = down; tun[t] = 1; }
        else if (e < depth) { level[t] = L - e - 1; ramp[t] = up; tun[t] = 1; }
        else { level[t] = L - depth; ramp[t] = 0; tun[t] = 2; }
      }
      const [ci0, cj0] = P(a0 + depth), [ci1, cj1] = P(a1 - depth);
      tunnels.push({
        id: tunnels.length, axis: s.axis, cx: mx, cz: mz, y: L * LEVEL, floor: (L - depth) * LEVEL, district: DISTRICTS[dist[id(i0, j0)]],
        x0: tx(i0), z0: tz(j0), x1: tx(i1 + 1), z1: tz(j1 + 1), // the whole cut, mouth to mouth
        deck: { x0: tx(ci0), z0: tz(cj0), x1: tx(ci1 + 1), z1: tz(cj1 + 1) },
      });
    }
  }

  // ---------- surface ----------
  // Height of tile t's surface at (x, z) (inside or on the edge of the tile): flat, or a ramp.
  function surf(t, x, z) {
    const base = level[t] * LEVEL, rd = ramp[t];
    if (!rd) return base;
    const i = t % nx, j = (t - i) / nx, [di, dj] = DIR[rd];
    const u = di ? (x - tx(i)) / TILE : (z - tz(j)) / TILE; // 0..1 across the tile along +x or +z
    const k = clamp(di > 0 || dj > 0 ? u : 1 - u, 0, 1);
    return base + k * LEVEL;
  }
  const heightAt = (x, z) => surf(tileAt(x, z), x, z);

  // Retaining walls: every tile edge where the two sides do not meet.
  let walls = computeWalls();
  function computeWalls() {
  const walls = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const t = id(i, j);
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const u = id(i + di, j + dj); if (u < 0 || kind[t] === T.VOID || kind[u] === T.VOID) continue;
      const ex = di ? tx(i + 1) : tx(i), ez = dj ? tz(j + 1) : tz(j);
      const ax = di ? ex : ex + TILE, az = dj ? ez : ez + TILE; // the edge runs from (ex, ez) to (ax, az)
      const a0 = surf(t, ex, ez), a1 = surf(t, ax, az), b0 = surf(u, ex, ez), b1 = surf(u, ax, az);
      if (Math.abs(a0 - b0) < 1e-6 && Math.abs(a1 - b1) < 1e-6) continue;
      const tUp = a0 + a1 > b0 + b1; // which side is the upper one
      walls.push({ i, j, axis: di ? 'x' : 'z', x0: ex, z0: ez, x1: ax, z1: az, up: tUp ? t : u, low: tUp ? u : t, top: [Math.max(a0, b0), Math.max(a1, b1)], bot: [Math.min(a0, b0), Math.min(a1, b1)] });
    }
  }
  return walls;
  }

  // ---------- buildings ----------
  const buildings = [];
  const heightFor = (dk, dens, tower) => {
    if (tower) return 40 + dens * 60 + r() * 35;
    if (dk === 'ruined' || dk === 'market') return 6.5 + r() * 9;
    if (dk === 'industrial') return 7 + r() * 6;
    return 9 + r() * 12 + dens * 26 * r();
  };
  // A footprint of tiles [i0..i1] x [j0..j1] facing direction (fx, fz) (toward its street).
  function place(i0, i1, j0, j1, fx, fz, dk, tower, fixed = null) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const t = id(i, j); if (t < 0 || kind[t] !== T.LOT || bld[t] >= 0 || ramp[t]) return null; }
    const x = (tx(i0) + tx(i1 + 1)) / 2, z = (tz(j0) + tz(j1 + 1)) / 2;
    const ext = (i1 - i0 + 1) * TILE - 1, dep = (j1 - j0 + 1) * TILE - 1;
    if (reserved(x, z, Math.max(ext, dep) / 2)) return null;
    // yaw: local -z toward (fx, fz). w runs along local x.
    const yaw = Math.atan2(-fx, -fz);
    const alongX = fz !== 0; // facing north/south: the frontage runs along x
    const b = {
      id: buildings.length + 1, cx: x, cz: z, yaw, w: alongX ? ext : dep, d: alongX ? dep : ext,
      h: heightFor(dk, density(x, z), tower), style: tower ? 'tower' : FACADE[dk], district: dk, tiles: [i0, i1, j0, j1],
    };
    // Now and then, a building designed in the BuildingModule (a building file) takes the slot.
    const tw = alongX ? i1 - i0 + 1 : j1 - j0 + 1, td = alongX ? j1 - j0 + 1 : i1 - i0 + 1;
    if (fixed || (!tower && prefabs.length && pr() < prefabShare)) {
      const p = fixed || choosePrefab(prefabs, { district: dk, tw, td, r: pr });
      if (p) {
        // Centred along the frontage, pushed up to the street side of the slot.
        const push = (b.d - p.d) / 2, fx2 = -Math.sin(yaw), fz2 = -Math.cos(yaw);
        Object.assign(b, { cx: x + fx2 * push, cz: z + fz2 * push, w: p.w, d: p.d, h: p.h, style: 'prefab', prefab: p.id, floors: p.floors });
      }
    }
    // Loose districts of an angled ward: now and then a building turns a further 15 or 30 degrees
    // inside its slot, shrunk to stay within it, so frontages do not all line up.
    if (framed && o.loose && !tower && b.style !== 'prefab' && r() < o.loose) {
      const turn = (r() < 0.5 ? -1 : 1) * (r() < 0.6 ? 1 : 2) * (Math.PI / 12);
      const c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn));
      const k = Math.min(b.w / (b.w * c + b.d * s), b.d / (b.w * s + b.d * c));
      b.w *= k; b.d *= k; b.yaw += turn; b.turn = turn;
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) bld[id(i, j)] = buildings.length;
    buildings.push(b);
    return b;
  }
  // A building under test (src/game/testBuilding.js) goes in before the rest, in the middle of the best
  // block side for it; the ordinary buildings then fill in around it.
  const shown = showcase ? placeShowcase(showcase) : null;
  function placeShowcase(p) {
    let best = null;
    for (const b of blocks) {
      if (b.plaza || reserved(b.x, b.z, 30)) continue;
      const li0 = b.i0 + 1, li1 = b.i1 - 1, lj0 = b.j0 + 1, lj1 = b.j1 - 1;
      for (const [fx, fz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const ni = fz ? p.tw : p.td, nj = fz ? p.td : p.tw;
        if (li1 - li0 + 1 < ni || lj1 - lj0 + 1 < nj) continue;
        const i0 = fx < 0 ? li0 : fx > 0 ? li1 - ni + 1 : li0 + ((li1 - li0 + 1 - ni) >> 1), j0 = fz < 0 ? lj0 : fz > 0 ? lj1 - nj + 1 : lj0 + ((lj1 - lj0 + 1 - nj) >> 1);
        // The way up to the door: the street tiles in front, flat and level with the block, above the flood.
        const di = i0 + (ni >> 1), dj = j0 + (nj >> 1);
        const st = id(fx < 0 ? b.i0 - 1 : fx > 0 ? b.i1 + 1 : di, fz < 0 ? b.j0 - 1 : fz > 0 ? b.j1 + 1 : dj);
        if (st < 0 || !isRoad(kind[st])) continue;
        const score = Math.abs(level[st] - b.level) * 10 + (ramp[st] ? 5 : 0) + (b.level < 1 ? 20 : 0) + Math.hypot(b.x - (x0 + x1) / 2, b.z - (z0 + z1) / 2) / 100;
        if (!best || score < best.score) best = { score, args: [i0, i0 + ni - 1, j0, j0 + nj - 1, fx, fz, b.district] };
      }
    }
    return best && place(...best.args, false, p);
  }
  for (const b of blocks) {
    if (b.plaza) continue;
    const st = STYLE[b.district], li0 = b.i0 + 1, li1 = b.i1 - 1, lj0 = b.j0 + 1, lj1 = b.j1 - 1;
    if (li1 - li0 < 1 || lj1 - lj0 < 1) continue;
    const iw = li1 - li0 + 1, jh = lj1 - lj0 + 1, dens = density(b.x, b.z);
    const rint = (a) => a[0] + Math.floor(r() * (a[1] - a[0] + 1));
    if (b.district === 'downtown' && dens > 0.45) { // one or two towers, the rest a forecourt
      const n = iw >= 8 && r() < 0.6 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const w = Math.min(iw, rint([3, 4])), d = Math.min(jh, rint([3, 4]));
        const i0 = n === 1 ? li0 + Math.floor((iw - w) / 2) : k === 0 ? li0 : li1 - w + 1, j0 = lj0;
        place(i0, i0 + w - 1, j0, j0 + d - 1, 0, -1, 'downtown', true);
      }
      continue;
    }
    // Perimeter: the north and south rows first (they take the corners), then east and west between.
    const dN = Math.min(rint(st.bd), Math.floor(jh / 2)), dS = Math.min(rint(st.bd), jh - dN);
    for (const [row, dd, fz] of [[lj0, dN, -1], [lj1 - dS + 1, dS, 1]]) {
      if (dd < 1) continue;
      for (let i = li0; i <= li1;) {
        const w = Math.min(rint(st.bw), li1 - i + 1);
        if (w < 2 && li1 - li0 > 1) { i++; continue; }
        if (r() < 0.88) place(i, i + w - 1, row, row + dd - 1, 0, fz, b.district, false);
        i += w + (r() < 0.25 ? 1 : 0); // the odd gap: a passage into the courtyard
      }
    }
    const jA = lj0 + dN, jB = lj1 - dS;
    if (jB - jA >= 1) for (const [col, fx] of [[li0, -1], [li1, 1]]) {
      const ww = Math.min(rint(st.bd), Math.floor(iw / 2));
      const c0 = fx < 0 ? col : col - ww + 1;
      for (let j = jA; j <= jB;) {
        const h = Math.min(rint(st.bw), jB - j + 1);
        if (h >= 2 && r() < 0.85) place(c0, c0 + ww - 1, j, j + h - 1, fx, 0, b.district, false);
        j += Math.max(1, h) + (r() < 0.25 ? 1 : 0);
      }
    }
  }
  // Courtyards left open in big blocks become yards (lots) for containers and props.
  for (const b of blocks) if (!b.plaza && b.i1 - b.i0 >= 6 && b.j1 - b.j0 >= 6) {
    let free = 0; for (let j = b.j0 + 2; j <= b.j1 - 2; j++) for (let i = b.i0 + 2; i <= b.i1 - 2; i++) if (bld[id(i, j)] < 0 && kind[id(i, j)] === T.LOT) free++;
    if (free >= 6) lots.push({ x: b.x, z: b.z, w: (b.i1 - b.i0 - 3) * TILE, d: (b.j1 - b.j0 - 3) * TILE, yaw: 0, yard: true, district: b.district });
  }

  // ---------- citygen-compatible queries ----------
  const inGrid = (x, z) => x >= gx0 && z >= gz0 && x < gx0 + nx * TILE && z < gz0 + nz * TILE;
  const tileOf = (x, z) => (inGrid(x, z) ? id(Math.floor((x - gx0) / TILE), Math.floor((z - gz0) / TILE)) : -1);
  const isStreet = (x, z) => { const t = tileOf(x, z); return t >= 0 && isRoad(kind[t]); };
  const roadKind = (x, z) => { const t = tileOf(x, z); return t < 0 || !isRoad(kind[t]) ? 0 : kind[t] === T.MAIN ? 2 : 1; };
  const roadDir = (x, z) => { const t = tileOf(x, z); if (t < 0) return 0; return flags[t] & H_FLAG ? 0 : Math.PI / 2; };
  const inBuilding = (x, z) => {
    const t = tileOf(x, z); if (t < 0 || bld[t] < 0) return false;
    const b = buildings[bld[t]];
    if (b.turn) { const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.cx, dz = z - b.cz; return Math.abs(dx * c - dz * s) <= b.w / 2 && Math.abs(dx * s + dz * c) <= b.d / 2; }
    const hx = Math.abs(Math.sin(b.yaw)) > 0.5 ? b.d / 2 : b.w / 2, hz = Math.abs(Math.sin(b.yaw)) > 0.5 ? b.w / 2 : b.d / 2;
    return Math.abs(x - b.cx) <= hx && Math.abs(z - b.cz) <= hz;
  };
  // Main roads as arterial polylines (the overpasses, lamps and checkpoints of arena.js walk these).
  const arterials = segments.filter((s) => s.kind === T.MAIN).map((s) => {
    const pts = [], c = s.axis === 'h' ? (tz(s.c0) + tz(s.c1 + 1)) / 2 : (tx(s.c0) + tx(s.c1 + 1)) / 2;
    const A0 = (s.axis === 'h' ? tx(s.a0) : tz(s.a0)) + 0.5, A1 = s.axis === 'h' ? tx(s.a1 + 1) : tz(s.a1 + 1);
    for (let a = A0; a < A1; a += 1) {
      const p = s.axis === 'h' ? { x: a, z: c, a: 0 } : { x: c, z: a, a: Math.PI / 2 };
      if (!framed || !isVoid(tileOf(p.x, p.z))) pts.push(p);
    }
    return { pts, w: s.w * TILE, straight: true };
  });

  const ward = {
    kind: 'grid', TILE, LEVEL, gx0, gz0, nx, nz, tiles: { kind, level, ramp, dist, flags, block, bld, roadW, tun }, id, tileAt, tileOf, inGrid,
    segments, junctions, blocks, walls, surf, heightAt, field, tunnels,
    deckAt: (x, z) => { for (const q of tunnels) if (x >= q.deck.x0 && x <= q.deck.x1 && z >= q.deck.z0 && z <= q.deck.z1) return q.y; return null; },
    centres, buildings, lots, arterials, density, ...(showcase ? { showcase: shown } : {}),
    isStreet, roadKind, roadDir, occupied: inBuilding, district: (x, z) => { const t = tileOf(x, z); return t < 0 ? null : DISTRICTS[dist[t]]; },
  };
  // Vertical structures (stairs, towers, outside stairs, bridges) before sockets, so props keep off them.
  const stSeed = Math.floor(r() * 4294967296);
  let st = buildStructures(ward, { r: rng(stSeed), reserved });
  // A raised or sunk block that no stair could reach goes back level with a flat road beside it.
  for (let pass = 0; pass < 4; pass++) {
    const shut = blocks.filter((b) => !b.entries);
    if (!shut.length) break;
    for (const b of shut) {
      const adj = [];
      for (let i = b.i0; i <= b.i1; i++) adj.push(id(i, b.j0 - 1), id(i, b.j1 + 1));
      for (let j = b.j0; j <= b.j1; j++) adj.push(id(b.i0 - 1, j), id(b.i1 + 1, j));
      const flatRoads = adj.filter((t) => t >= 0 && isRoad(kind[t]) && !ramp[t]);
      if (!flatRoads.length) continue;
      const L = flatRoads.map((t) => level[t]).sort((p, q) => Math.abs(p - b.level) - Math.abs(q - b.level))[0];
      b.level = L; b.entries = 1; b.levelled = true;
      for (let j = b.j0; j <= b.j1; j++) for (let i = b.i0; i <= b.i1; i++) {
        const t = id(i, j); level[t] = L;
        if (ramp[t]) { ramp[t] = 0; }
      }
      b.ramps = [];
    }
    walls = computeWalls(); ward.walls = walls;
    for (const b of buildings) if (b.outstair !== undefined) delete b.outstair;
    for (const b of blocks) if (b.stairEntry) { b.entries = 0; b.stairEntry = false; }
    st = buildStructures(ward, { r: rng(stSeed), reserved });
  }
  ward.structures = st.list; ward.links = st.links; ward.inStruct = st.inStruct;
  ward.occupied = (x, z) => inBuilding(x, z) || st.inStruct(x, z);
  ward.sockets = buildSockets(ward, { gates, reserved });
  ward.props = placeProps(ward, { r: o.propRng || r, reserved });
  // ---------- blockades ----------
  // Break the grid: each block gets 1-3 of the road runs on its edges shut by an impassable heap
  // (car heaps, a fallen building, a wrecked war-mech, a dead tank, an old military roadblock), so
  // nobody cuts straight across the ward. A run is shut only while every junction stays reachable,
  // never within 60 m of a gate, never on a ramp or a tunnel, and every block keeps one open side.
  // Its own rng stream, so the rest of the layout is unchanged.
  ward.blockades = [];
  if (o.blockades !== false) {
    const br = o.blockRng || rng(0xb10c ^ Math.floor(x0 * 131 + z0 * 7));
    const BLOCK_KINDS = ['cars', 'cars', 'collapse', 'mech', 'tank', 'military', 'military'];
    const shut = new Set(), runOf = runs.filter((ru) => ru.jl >= 0 && ru.jr >= 0 && ru.jl !== ru.jr);
    const adjJ = () => { const A = junctions.map(() => []); for (const ru of runOf) if (!shut.has(ru)) { A[ru.jl].push(ru.jr); A[ru.jr].push(ru.jl); } return A; };
    const reach = () => { const A = adjJ(), seen = new Uint8Array(junctions.length), st = [0]; seen[0] = 1; let n = 1; while (st.length) for (const q of A[st.pop()]) if (!seen[q]) { seen[q] = 1; n++; st.push(q); } return n; };
    const full = junctions.length ? reach() : 0;
    const sides = (b) => runOf.filter((ru) => { const s = ru.seg;
      if (s.axis === 'h') return (s.c1 === b.j0 - 1 || s.c0 === b.j1 + 1) && ru.a0 <= b.i1 && ru.a1 >= b.i0;
      return (s.c1 === b.i0 - 1 || s.c0 === b.i1 + 1) && ru.a0 <= b.j1 && ru.a1 >= b.j0; });
    const spot = (ru) => { // a level, open tile near one end of the run
      const s = ru.seg, n = ru.a1 - ru.a0 + 1, tiles = [];
      for (let a = ru.a0; a <= ru.a1; a++) {
        let ok = true;
        for (let c = s.c0; c <= s.c1 && ok; c++) { const t = s.axis === 'h' ? id(a, c) : id(c, a); if (t < 0 || ramp[t] || tun[t] || !isRoad(kind[t])) ok = false; }
        if (ok) tiles.push(a);
      }
      if (!tiles.length || n < 2) return null;
      const a = br() < 0.5 ? tiles[Math.min(1, tiles.length - 1)] : tiles[Math.max(0, tiles.length - 2)];
      const cc = (s.c0 + s.c1 + 1) / 2;
      const x = s.axis === 'h' ? cx(a) : gx0 + cc * TILE, z = s.axis === 'h' ? gz0 + cc * TILE : cz(a);
      if (gates.some((g) => Math.hypot(g.x - x, g.z - z) < 60) || reserved(x, z, 10)) return null;
      return { a, x, z };
    };
    const order = blocks.slice();
    for (let k = order.length - 1; k > 0; k--) { const q = Math.floor(br() * (k + 1)); [order[k], order[q]] = [order[q], order[k]]; }
    for (const b of order) {
      const S = sides(b); if (S.length < 2) continue;
      const want = Math.min(1 + Math.floor(br() * 3), S.length - 1);
      const cand = S.filter((ru) => !shut.has(ru));
      for (let k = cand.length - 1; k > 0; k--) { const q = Math.floor(br() * (k + 1)); [cand[k], cand[q]] = [cand[q], cand[k]]; }
      for (const ru of cand) {
        if (S.filter((q) => shut.has(q)).length >= want) break;
        const p = spot(ru); if (!p) continue;
        shut.add(ru);
        if (reach() < full) { shut.delete(ru); continue; }
        const s = ru.seg, t = s.axis === 'h' ? id(p.a, s.c0) : id(s.c0, p.a);
        const sub = BLOCK_KINDS[Math.floor(br() * BLOCK_KINDS.length)];
        ward.blockades.push({ kind: 'blockade', sub, x: p.x, y: surf(t, p.x, p.z), z: p.z, yaw: s.axis === 'h' ? Math.PI / 2 : 0, w: s.w * TILE + 0.6, d: 3.6, cover: 'high', blocksNav: true, dynamic: false, run: [ru.jl, ru.jr] });
      }
    }
    // Clear the props a heap lands on. The heaps stay out of ward.props (they are not snapped props);
    // the bake builds them like props (boxes, a collider, nav, cover) after the snapped ones.
    const under = (q) => ward.blockades.some((B) => { const c = Math.cos(B.yaw), sn = Math.sin(B.yaw), dx = q.x - B.x, dz = q.z - B.z; const lx = dx * c - dz * sn, lz = dx * sn + dz * c; return Math.abs(lx) < B.w / 2 + 0.8 && Math.abs(lz) < B.d / 2 + 1.5; });
    for (const q of ward.props.filter(under)) ward.placer?.remove(q);
    ward.props = ward.props.filter((q) => !under(q));
    for (const B of ward.blockades) ward.placer?.occupy(B);
  }
  void seedSalt;
  return ward;
}

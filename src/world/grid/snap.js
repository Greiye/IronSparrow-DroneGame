/* Typed snap sockets for a grid ward, and placement through the snap rules (snaprules.js).

   A socket is { t, x, y, z, yaw, i, j, d, lvl, ... }: its type, a world point on the ground surface,
   the direction it faces (yaw, citygen frame: local -z points along it), the tile it belongs to, the
   district name and the tile level. Props snap to sockets; the generator places every prop through
   the same `tryPlace` the game can call for a player-placed piece, so the rules are the only rules.

   For the BuildingModule: `toBuildWorldPoints` turns sockets into the [x, y, z] points its snap()
   looks for (snapRadius 1 m), so a ward can be handed to BuildWorld as snap targets. */
import { TILE, LEVEL, CELL, SNAP_RADIUS, T, DIR, DISTRICTS, isRoad } from './constants.js';
import { PROP_RULES, PIECE_RULES, DISTRICT_RECIPES, CHECKPOINT_RECIPE, CHECKPOINT_RADIUS, CHECKPOINT_SHARE, DEADEND_RECIPE, DEADEND_SHARE, DECK_RECIPE, WAR_RECIPE } from './snaprules.js';

export const KIND_NAME = ['lot', 'walk', 'street', 'main', 'alley', 'plaza', 'verge'];
const yawFacing = (dx, dz) => Math.atan2(-dx, -dz);
const facing = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];
const snapC = (v) => Math.round(v / (CELL / 2)) * (CELL / 2);
const LANE = 1.25; // half width of a road's centre lane that props never cover

export function buildSockets(w, { gates = [], reserved = () => false } = {}) {
  const { nx, nz, gx0, gz0, tiles } = w, { kind, level, ramp, dist, bld } = tiles;
  const list = [];
  const cx = (i) => gx0 + (i + 0.5) * TILE, cz = (j) => gz0 + (j + 0.5) * TILE;
  const add = (s) => { s.k = list.length; list.push(s); return s; };
  const dname = (t) => DISTRICTS[dist[t]];
  const flat = (t) => t >= 0 && !ramp[t];

  // road.side: every walkway or plaza edge that faces a road.
  const sideAt = new Map();
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const t = w.id(i, j);
    if ((kind[t] !== T.WALK && kind[t] !== T.PLAZA) || ramp[t]) continue;
    for (let dd = 1; dd <= 4; dd++) {
      const [di, dj] = DIR[dd], u = w.id(i + di, j + dj);
      if (u < 0 || !isRoad(kind[u])) continue;
      const s = add({ t: 'road.side', x: cx(i) + di * TILE / 2, z: cz(j) + dj * TILE / 2, y: level[t] * LEVEL, yaw: yawFacing(di, dj), i, j, d: dname(t), lvl: level[t], dir: dd, drop: level[t] - level[u] });
      sideAt.set(t * 8 + dd, s);
    }
  }
  // Pair each road side with the one straight across the road (cover comes in pairs).
  for (const s of list) {
    if (s.t !== 'road.side' || s.pair !== undefined) continue;
    const [di, dj] = DIR[s.dir];
    let i = s.i + di, j = s.j + dj, n = 0;
    while (n < 6 && w.id(i, j) >= 0 && isRoad(kind[w.id(i, j)])) { i += di; j += dj; n++; }
    const back = s.dir === 1 ? 2 : s.dir === 2 ? 1 : s.dir === 3 ? 4 : 3;
    const o = w.id(i, j) >= 0 ? sideAt.get(w.id(i, j) * 8 + back) : null;
    if (o && o.pair === undefined) { s.pair = o.k; o.pair = s.k; s.across = n * TILE; o.across = n * TILE; }
  }

  // road.junction: four sockets per junction, 3 m in from each corner, facing into the junction along x.
  for (const J of w.junctions) {
    const X0 = gx0 + J.i0 * TILE, X1 = gx0 + (J.i1 + 1) * TILE, Z0 = gz0 + J.j0 * TILE, Z1 = gz0 + (J.j1 + 1) * TILE;
    const t0 = w.id(J.i0, J.j0), main = [w.id(J.i0, J.j0), w.id(J.i1, J.j1)].some((t) => kind[t] === T.MAIN);
    J.main = main;
    for (const [x, z, sx] of [[X0 + 3, Z0 + 3, 1], [X1 - 3, Z0 + 3, -1], [X0 + 3, Z1 - 3, 1], [X1 - 3, Z1 - 3, -1]]) {
      add({ t: 'road.junction', x, z, y: J.level * LEVEL, yaw: yawFacing(sx, 0), i: J.i0, j: J.j0, d: dname(t0), lvl: J.level, junction: J.id, main, w: X1 - X0 });
    }
  }

  // road.end: where a road enters the ward at a gate, just past the gate's clear zone. Two sockets per
  // mouth, staggered across the road, so a checkpoint is a chicane and never a wall. Only main roads
  // (the rings and the road through the gates) count: a side street meeting the ring by a gate is not its mouth.
  for (const g of gates) {
    for (const s of w.segments) {
      if (s.kind !== T.MAIN) continue;
      const along = s.axis === 'h' ? 0 : 1;
      const c = s.axis === 'h' ? gz0 + (s.c0 + s.c1 + 1) * TILE / 2 : gx0 + (s.c0 + s.c1 + 1) * TILE / 2;
      for (const [end, sgn] of [[s.a0, 1], [s.a1 + 1, -1]]) {
        const a = (along === 0 ? gx0 : gz0) + end * TILE;
        const ex = along === 0 ? a : c, ez = along === 0 ? c : a;
        if (Math.hypot(ex - g.x, ez - g.z) > 18) continue;
        let p = a + sgn * 2;
        const lim = (along === 0 ? gx0 : gz0) + (sgn > 0 ? s.a1 + 1 : s.a0) * TILE;
        const at = (q) => (along === 0 ? [q, c] : [c, q]);
        const bad = (q) => {
          const [x, z] = at(q), t = w.tileOf(x, z);
          if (reserved(x, z, 6) || t < 0 || tiles.flags[t] === 3) return true;
          for (let e = -1.5; e <= 7; e += 0.5) { const u = w.tileOf(...at(q + sgn * e)); if (u < 0 || ramp[u] || tiles.flags[u] === 3 || tiles.level[u] !== tiles.level[t]) return true; }
          return false;
        };
        while ((sgn > 0 ? p < lim - 8 : p > lim + 8) && bad(p)) p += sgn * 2;
        const lat = (s.w * TILE / 2 + LANE) / 2, yaw = along === 0 ? yawFacing(-sgn, 0) : yawFacing(0, -sgn);
        mouth(s, along, c, p, sgn, yaw, lat, at, g);
      }
    }
  }
  // A gate that opens onto the side of a ring road (the north and south gates once the city fills the
  // whole ward) has no segment end near it: put its checkpoints on the ring, either side of the gate.
  for (const g of gates) {
    if (list.some((k) => k.t === 'road.end' && k.gate === gates.indexOf(g))) continue;
    for (const s of w.segments) {
      if (s.kind !== T.MAIN) continue;
      const along = s.axis === 'h' ? 0 : 1;
      const c = s.axis === 'h' ? gz0 + (s.c0 + s.c1 + 1) * TILE / 2 : gx0 + (s.c0 + s.c1 + 1) * TILE / 2;
      const ga = along === 0 ? g.x : g.z, gc = along === 0 ? g.z : g.x;
      const lo = (along === 0 ? gx0 : gz0) + s.a0 * TILE, hi = (along === 0 ? gx0 : gz0) + (s.a1 + 1) * TILE;
      if (Math.abs(gc - c) > 18 || ga < lo || ga > hi) continue;
      const at = (q) => (along === 0 ? [q, c] : [c, q]);
      const lat = (s.w * TILE / 2 + LANE) / 2;
      for (const sgn of [1, -1]) {
        const lim = sgn > 0 ? hi : lo;
        const bad = (q) => {
          const [x, z] = at(q), t = w.tileOf(x, z);
          if (reserved(x, z, 6) || t < 0 || tiles.flags[t] === 3) return true;
          for (let e = -1.5; e <= 7; e += 0.5) { const u = w.tileOf(...at(q + sgn * e)); if (u < 0 || ramp[u] || tiles.flags[u] === 3 || tiles.level[u] !== tiles.level[t]) return true; }
          return false;
        };
        let p = ga;
        while ((sgn > 0 ? p < lim - 8 : p > lim + 8) && bad(p)) p += sgn * 2;
        if (bad(p)) continue;
        const yaw = along === 0 ? yawFacing(-sgn, 0) : yawFacing(0, -sgn);
        mouth(s, along, c, p, sgn, yaw, lat, at, g);
      }
    }
  }
  function mouth(s, along, c, p, sgn, yaw, lat, at, g) {
    for (const [k, off] of [[-1, 0], [1, 3]]) {
      const q = p + sgn * off, [x0, z0] = at(q);
      const x = along === 0 ? x0 : x0 + k * lat, z = along === 0 ? z0 + k * lat : z0;
      const t = w.tileOf(x, z); if (t < 0 || !isRoad(kind[t])) continue;
      add({ t: 'road.end', x, z, y: w.surf(t, x, z), yaw, i: t % nx, j: Math.floor(t / nx), d: dname(t), lvl: level[t], seg: s.id, gate: gates.indexOf(g), w: s.w * TILE });
    }
  }

  // road.deadend: one end of some alleys is closed (a lane, not a road, so the network stays connected).
  for (const s of w.segments) {
    if (s.kind !== T.ALLEY) continue;
    const h = Math.imul(s.id + 1, 2654435761) >>> 0;
    if ((h % 1000) / 1000 >= DEADEND_SHARE) continue;
    const sgn = h & 1024 ? 1 : -1;
    let a = sgn > 0 ? s.a0 : s.a1;
    const tAt = (q) => (s.axis === 'h' ? w.id(q, s.c0) : w.id(s.c0, q));
    while (a >= s.a0 && a <= s.a1 && tiles.flags[tAt(a)] === 3) a += sgn;
    if (a < s.a0 || a > s.a1 || ramp[tAt(a)]) continue;
    const t = tAt(a), i = t % nx, j = (t - i) / nx;
    const di = s.axis === 'h' ? -sgn : 0, dj = s.axis === 'h' ? 0 : -sgn; // toward the closed end
    add({ t: 'road.deadend', x: cx(i) + di * (TILE / 2 - 1), z: cz(j) + dj * (TILE / 2 - 1), y: level[t] * LEVEL, yaw: yawFacing(di, dj), i, j, d: dname(t), lvl: level[t], seg: s.id });
  }

  // plaza.centre and tile.centre
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const t = w.id(i, j);
    if (ramp[t] || bld[t] >= 0) continue;
    const yaw = ((i * 7 + j * 3) & 1) ? 0 : Math.PI / 2;
    if (kind[t] === T.PLAZA) add({ t: 'plaza.centre', x: cx(i), z: cz(j), y: level[t] * LEVEL, yaw, i, j, d: dname(t), lvl: level[t] });
    else if (kind[t] === T.LOT || kind[t] === T.WALK) add({ t: 'tile.centre', x: cx(i), z: cz(j), y: level[t] * LEVEL, yaw, i, j, d: dname(t), lvl: level[t] });
  }

  // wall.top / wall.foot: flat retaining walls (not the sloped sides of ramps).
  const tun = tiles.tun || [];
  for (const wl of w.walls) {
    if (Math.abs(wl.top[0] - wl.top[1]) > 1e-6 || Math.abs(wl.bot[0] - wl.bot[1]) > 1e-6) continue;
    if (tun[wl.low] || tun[wl.up]) continue; // a tunnel's side walls: the cut has its own rails and deck
    const ui = wl.up % nx, uj = Math.floor(wl.up / nx), li = wl.low % nx, lj = Math.floor(wl.low / nx);
    const mx = (wl.x0 + wl.x1) / 2, mz = (wl.z0 + wl.z1) / 2, dx = li - ui, dz = lj - uj;
    add({ t: 'wall.top', x: mx, z: mz, y: wl.top[0], yaw: yawFacing(dx, dz), i: ui, j: uj, d: dname(wl.up), lvl: level[wl.up], drop: wl.top[0] - wl.bot[0], low: wl.low });
    if (!isRoad(kind[wl.low]) && flat(wl.low)) add({ t: 'wall.foot', x: mx, z: mz, y: wl.bot[0], yaw: yawFacing(-dx, -dz), i: li, j: lj, d: dname(wl.low), lvl: level[wl.low], up: wl.up });
  }

  // ramp.foot / ramp.head: one per ramp tile, on its low and high edge, facing the ramp.
  for (let t = 0; t < tiles.kind.length; t++) {
    if (!ramp[t] || tun[t]) continue; // tunnel ramps lead under a deck, not up a terrace
    const i = t % nx, j = (t - i) / nx, [di, dj] = DIR[ramp[t]];
    const hi = w.id(i + di, j + dj), lo = w.id(i - di, j - dj);
    if (hi >= 0 && !ramp[hi]) add({ t: 'ramp.head', x: cx(i) + di * TILE / 2, z: cz(j) + dj * TILE / 2, y: (level[t] + 1) * LEVEL, yaw: yawFacing(-di, -dj), i: i + di, j: j + dj, d: dname(t), lvl: level[t] + 1, ramp: t, road: isRoad(kind[t]) });
    if (lo >= 0 && !ramp[lo]) add({ t: 'ramp.foot', x: cx(i) - di * TILE / 2, z: cz(j) - dj * TILE / 2, y: level[t] * LEVEL, yaw: yawFacing(di, dj), i: i - di, j: j - dj, d: dname(t), lvl: level[t], ramp: t, road: isRoad(kind[t]) });
  }

  // building.front / building.corner: on the ground in front of each footprint, facing it.
  for (const b of w.buildings) {
    const [i0, i1, j0, j1] = b.tiles, [ox, oz] = facing(b.yaw);
    const X0 = gx0 + i0 * TILE + 0.5, X1 = gx0 + (i1 + 1) * TILE - 0.5, Z0 = gz0 + j0 * TILE + 0.5, Z1 = gz0 + (j1 + 1) * TILE - 0.5;
    const t = w.id(i0, j0), y = level[t] * LEVEL, d = dname(t), by = yawFacing(-ox, -oz);
    const front = Math.abs(ox) > 0.5 ? (ox > 0 ? X1 : X0) : oz > 0 ? Z1 : Z0;
    const n = Math.abs(ox) > 0.5 ? j1 - j0 + 1 : i1 - i0 + 1;
    for (let k = 0; k < n; k++) {
      const x = Math.abs(ox) > 0.5 ? front : gx0 + (i0 + k + 0.5) * TILE, z = Math.abs(ox) > 0.5 ? gz0 + (j0 + k + 0.5) * TILE : front;
      add({ t: 'building.front', x, z, y, yaw: by, i: i0, j: j0, d, lvl: level[t], building: b.id });
    }
    for (const [x, z] of [[X0, Z0], [X1, Z0], [X0, Z1], [X1, Z1]]) {
      const cdx = Math.sign(x - b.cx), cdz = Math.sign(z - b.cz);
      add({ t: 'building.corner', x: x + cdx * 0.5, z: z + cdz * 0.5, y, yaw: yawFacing(-cdx, -cdz), i: i0, j: j0, d, lvl: level[t], building: b.id });
    }
  }

  // deck.edge: along the open edges of every structure's top deck, facing the drop.
  for (const S of w.structures || []) {
    if (!S.deck) continue;
    const D = S.deck, e = 1e-3;
    const edges = [
      [D.x0, D.z0, D.x1, D.z0, 0, -1], [D.x0, D.z1, D.x1, D.z1, 0, 1], [D.x0, D.z0, D.x0, D.z1, -1, 0], [D.x1, D.z0, D.x1, D.z1, 1, 0],
    ].filter(([ax0, az0, , , nx2, nz2]) => (nx2 ? Math.abs(ax0 - (nx2 < 0 ? S.x0 : S.x1)) < e : Math.abs(az0 - (nz2 < 0 ? S.z0 : S.z1)) < e));
    for (const [ax0, az0, ax1, az1, ex, ez] of edges) {
      const len = Math.hypot(ax1 - ax0, az1 - az0), n = len > 6 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n, x = ax0 + (ax1 - ax0) * u, z = az0 + (az1 - az0) * u;
        const t = w.tileOf(x - ex * 0.1, z - ez * 0.1), i = t % nx, j = (t - i) / nx;
        add({ t: 'deck.edge', x, z, y: S.top, yaw: yawFacing(ex, ez), i, j, d: S.district, lvl: level[t], deck: D, struct: S.id });
      }
    }
  }

  // Index by tile for socketsNear().
  const byTile = new Map(), byType = new Map();
  for (const s of list) {
    const t = w.tileOf(s.x - 1e-3 * Math.sign(s.x - (gx0 + (s.i + 0.5) * TILE)), s.z - 1e-3 * Math.sign(s.z - (gz0 + (s.j + 0.5) * TILE)));
    const key = t < 0 ? -1 : t;
    if (!byTile.has(key)) byTile.set(key, []);
    byTile.get(key).push(s);
    if (!byType.has(s.t)) byType.set(s.t, []);
    byType.get(s.t).push(s);
  }
  return { list, byType, byTile };
}

/* Sockets within r metres of (x, z), optionally of some types. tile.edge and tile.corner are made on
   the spot (every tile has them, so they are not stored). */
export function socketsNear(w, x, z, r = SNAP_RADIUS, types = null) {
  const out = [], want = types ? new Set(types) : null, { nx, nz, gx0, gz0, tiles } = w;
  const i0 = Math.floor((x - r - gx0) / TILE) - 1, i1 = Math.floor((x + r - gx0) / TILE) + 1;
  const j0 = Math.floor((z - r - gz0) / TILE) - 1, j1 = Math.floor((z + r - gz0) / TILE) + 1;
  const keep = (s) => { if ((!want || want.has(s.t)) && Math.hypot(s.x - x, s.z - z) <= r) out.push(s); };
  for (let j = Math.max(0, j0); j <= Math.min(nz - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(nx - 1, i1); i++) {
    const t = w.id(i, j);
    for (const s of w.sockets.byTile.get(t) || []) keep(s);
    if (want && !want.has('tile.edge') && !want.has('tile.corner')) continue;
    const X = gx0 + i * TILE, Z = gz0 + j * TILE, lv = tiles.level[t], d = DISTRICTS[tiles.dist[t]];
    if (tiles.ramp[t]) continue;
    for (let dd = 1; dd <= 4; dd++) {
      const [di, dj] = DIR[dd];
      keep({ t: 'tile.edge', x: X + TILE / 2 + di * TILE / 2, z: Z + TILE / 2 + dj * TILE / 2, y: lv * LEVEL, yaw: yawFacing(di, dj), i, j, d, lvl: lv, dir: dd });
    }
    for (const [ox, oz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) keep({ t: 'tile.corner', x: X + ox * TILE, z: Z + oz * TILE, y: lv * LEVEL, yaw: 0, i, j, d, lvl: lv });
  }
  return out.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
}

/* Level rule for a structural piece between tile a and the tile across edge `dir` (PIECE_RULES). */
export function pieceFits(w, piece, i, j, dir) {
  const rule = PIECE_RULES[piece]; if (!rule) return false;
  const a = w.id(i, j), [di, dj] = DIR[dir], b = w.id(i + di, j + dj);
  if (a < 0 || b < 0) return false;
  const la = w.tiles.level[a], lb = w.tiles.level[b];
  if (rule.level === 'step') return Math.abs(la - lb) === 1;
  if (rule.level === 'same') return la === lb;
  return true;
}

// ---------------------------------------------------------------- placement
const cornersOf = (b) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [b.x + u * b.hw * b.ax[0] + v * b.hd * b.az[0], b.z + u * b.hw * b.ax[1] + v * b.hd * b.az[1]]);
function obb(x, z, yaw, hw, hd) { const c = Math.cos(yaw), s = Math.sin(yaw); return { x, z, ax: [c, -s], az: [s, c], hw, hd }; }
function obbHit(A, B, pad) {
  for (const ax of [A.ax, A.az, B.ax, B.az]) {
    const pr = (o) => o.hw * Math.abs(o.ax[0] * ax[0] + o.ax[1] * ax[1]) + o.hd * Math.abs(o.az[0] * ax[0] + o.az[1] * ax[1]);
    const d = Math.abs((B.x - A.x) * ax[0] + (B.z - A.z) * ax[1]);
    if (d > pr(A) + pr(B) + pad) return false;
  }
  return true;
}

export function createPlacer(w, { r = Math.random, reserved = () => false } = {}) {
  const { nx, gx0, gz0, tiles } = w, { kind, ramp } = tiles;
  // Centre lines of the roads through each tile (h: z of the centre line, v: x).
  const hC = new Float32Array(kind.length).fill(NaN), vC = new Float32Array(kind.length).fill(NaN);
  for (const s of w.segments) {
    const c = (s.axis === 'h' ? gz0 : gx0) + (s.c0 + s.c1 + 1) * TILE / 2;
    for (let a = s.a0; a <= s.a1; a++) for (let q = s.c0; q <= s.c1; q++) {
      const t = s.axis === 'h' ? w.id(a, q) : w.id(q, a); if (t < 0) continue;
      (s.axis === 'h' ? hC : vC)[t] = c;
    }
  }
  const placed = [], hash = new Map(), HC = 8, count = {}, hectares = (kind.length * TILE * TILE) / 1e4;
  const hk = (x, z) => Math.floor(x / HC) * 100003 + Math.floor(z / HC);
  const nearby = (x, z, rad) => {
    const res = [];
    for (let a = Math.floor((x - rad) / HC); a <= Math.floor((x + rad) / HC); a++) for (let b = Math.floor((z - rad) / HC); b <= Math.floor((z + rad) / HC); b++) for (const p of hash.get(a * 100003 + b) || []) res.push(p);
    return res;
  };

  function check(rule, x, z, yaw, y, s = null) {
    const [fw, fd] = rule.footprint || [1, 1], box = obb(x, z, yaw, fw / 2, fd / 2);
    if (s?.deck) { // up on a structure: inside its top deck, and nothing else of the ground applies
      const D = s.deck;
      for (const [cx2, cz2] of cornersOf(box)) if (cx2 < D.x0 - 0.15 || cx2 > D.x1 + 0.15 || cz2 < D.z0 - 0.15 || cz2 > D.z1 + 0.15) return 'deck';
      return clearOf(rule, x, z, y, box, fw, fd);
    }
    const allow = new Set((rule.tiles || (rule.onRoad ? ['street', 'main', 'alley', 'walk', 'plaza'] : ['walk', 'lot', 'plaza', 'verge'])).map((n) => KIND_NAME.indexOf(n)));
    const nsx = Math.max(2, Math.ceil(fw / 0.75)), nsz = Math.max(2, Math.ceil(fd / 0.75));
    for (let a = 0; a < nsx; a++) for (let b = 0; b < nsz; b++) {
      const u = (a / (nsx - 1) - 0.5) * fw * 0.98, v = (b / (nsz - 1) - 0.5) * fd * 0.98;
      const px = x + u * box.ax[0] + v * box.az[0], pz = z + u * box.ax[1] + v * box.az[1];
      const t = w.tileOf(px, pz);
      if (t < 0 || !allow.has(kind[t]) || ramp[t] || reserved(px, pz, 0)) return 'tile';
      if (Math.abs(w.surf(t, px, pz) - y) > 0.05) return 'level';
      if (w.occupied(px, pz)) return 'building';
      if (!rule.spansLane && isRoad(kind[t]) && ((!Number.isNaN(hC[t]) && Math.abs(pz - hC[t]) < LANE) || (!Number.isNaN(vC[t]) && Math.abs(px - vC[t]) < LANE))) return 'lane';
    }
    return clearOf(rule, x, z, y, box, fw, fd);
  }
  function clearOf(rule, x, z, y, box, fw, fd) {
    const R = Math.hypot(fw, fd) / 2;
    for (const p of nearby(x, z, R + 12)) {
      if (p.kind === rule.kind && Math.hypot(p.x - x, p.z - z) < (rule.spacing ?? 0)) return 'spacing';
      if (Math.abs(p.y - y) > 1.5) continue; // a deck prop and a ground prop under it do not touch
      if (obbHit(box, p.box, Math.max(rule.clear ?? 0.5, p.clear))) return 'clear';
    }
    return null;
  }

  /* Snap a `kind` to socket s and place it if every rule passes. opts.offset = [along, inward] metres
     (cluster copies), opts.dry = check only. Returns the placed record, or null with placer.why set. */
  function tryPlace(kindName, s, opts = {}) {
    const base = PROP_RULES[kindName];
    if (!base) { api.why = 'unknown'; return null; }
    const rule = { ...base, kind: kindName };
    if (!rule.sockets.includes(s.t)) { api.why = 'socket'; return null; }
    if (rule.districts && !rule.districts.includes(s.d)) { api.why = 'district'; return null; }
    if (rule.cap && (count[kindName] || 0) >= rule.cap * hectares) { api.why = 'cap'; return null; }
    const [ox, oz] = facing(s.yaw), [lx, lz] = [-oz, ox];
    const ins = (rule.inset ?? 0) + (opts.offset?.[1] ?? 0), al = opts.offset?.[0] ?? 0;
    const x = snapC(s.x - ox * ins + lx * al), z = snapC(s.z - oz * ins + lz * al);
    let yaw = s.yaw;
    if (rule.yaw === 'across') yaw += Math.PI / 2;
    else if (rule.yaw === 'any') yaw = Math.floor(r() * 4) * (Math.PI / 2) + (rule.jitter ? (r() - 0.5) * 2 * rule.jitter : 0);
    const why = check(rule, x, z, yaw, s.y, s);
    api.why = why;
    if (why) return null;
    const [fw, fd] = rule.footprint || [1, 1];
    const rec = {
      kind: kindName, x, y: s.y, z, yaw, w: fw, d: fd, cover: rule.cover, blocksNav: rule.blocksNav !== false, dynamic: !!rule.dynamic,
      high: rule.high, socket: s.t, district: s.d, clear: rule.clear ?? 0.5, box: obb(x, z, yaw, fw / 2, fd / 2),
    };
    if (opts.dry) return rec;
    placed.push(rec);
    count[kindName] = (count[kindName] || 0) + 1;
    const k = hk(x, z); if (!hash.has(k)) hash.set(k, []); hash.get(k).push(rec);
    return rec;
  }
  /* Take a placed record out (it no longer blocks later snaps). */
  function remove(rec) {
    const i = placed.indexOf(rec); if (i >= 0) placed.splice(i, 1);
    const L = hash.get(hk(rec.x, rec.z)); if (L) { const j = L.indexOf(rec); if (j >= 0) L.splice(j, 1); }
    if (count[rec.kind]) count[rec.kind]--;
  }
  /* Mark ground as taken by something that is not a snapped prop (a blockade): later snaps keep clear. */
  function occupy(o) {
    const rec = { ...o, clear: o.clear ?? 0.5, box: obb(o.x, o.z, o.yaw, o.w / 2, o.d / 2) };
    const k = hk(o.x, o.z); if (!hash.has(k)) hash.set(k, []); hash.get(k).push(rec);
  }
  const api = { tryPlace, placed, why: null, check, remove, occupy };
  return api;
}

const PAIRED = new Set(['road.side']);
export function placeProps(w, { r = Math.random, reserved = () => false } = {}) {
  const P = createPlacer(w, { r, reserved });
  w.placer = P;
  const S = w.sockets, all = S.list;
  const shuffle = (a) => { for (let k = a.length - 1; k > 0; k--) { const q = Math.floor(r() * (k + 1)); [a[k], a[q]] = [a[q], a[k]]; } return a; };
  const take = (rec, s, rule) => {
    const got = P.tryPlace(rec.prop, s);
    if (!got) return false;
    for (let c = 0; c < (rec.cluster || 0); c++) P.tryPlace(rec.prop, s, { offset: [(r() - 0.5) * 3, (r() - 0.3) * 1.5] });
    if (rule.cover && PAIRED.has(s.t) && s.pair !== undefined && r() < 0.6) P.tryPlace(rec.prop, all[s.pair]);
    return true;
  };

  // 1) Checkpoints: gate mouths, and a share of main-road junctions with their nearby ramps and walls.
  const centres = [];
  for (const s of S.byType.get('road.end') || []) centres.push(s);
  for (const J of w.junctions) if (J.main && r() < CHECKPOINT_SHARE) centres.push({ x: J.x, z: J.z, junction: J.id });
  const nearCP = (s) => centres.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < CHECKPOINT_RADIUS);
  const cpJunction = new Set(centres.filter((c) => c.junction !== undefined).map((c) => c.junction));
  w.checkpoints = centres.map((c) => ({ x: c.x, z: c.z, gate: c.gate, junction: c.junction }));
  for (const rec of CHECKPOINT_RECIPE) {
    const rule = PROP_RULES[rec.prop];
    const cand = all.filter((s) => rec.sockets.includes(s.t) && (s.t === 'road.end' || (s.t === 'road.junction' ? cpJunction.has(s.junction) : nearCP(s))));
    for (const s of shuffle(cand)) if (r() < rec.chance) take(rec, s, rule);
  }
  for (const rec of DEADEND_RECIPE) for (const s of S.byType.get('road.deadend') || []) if (r() < rec.chance) P.tryPlace(rec.prop, s);
  // Crossbow nests and sandbags up on the top decks of towers, galleries, gantries and scaffolds.
  for (const rec of DECK_RECIPE) for (const s of shuffle([...(S.byType.get('deck.edge') || [])])) if (r() < rec.chance) P.tryPlace(rec.prop, s);
  // 2) District dressing, in recipe order.
  for (const d of Object.keys(DISTRICT_RECIPES)) for (const rec of DISTRICT_RECIPES[d]) {
    const rule = PROP_RULES[rec.prop];
    const cand = all.filter((s) => s.d === d && rule.sockets.includes(s.t));
    for (const s of shuffle(cand)) if (r() < rec.chance) take(rec, s, rule);
  }
  // 3) War assets in the gaps that are left.
  for (const rec of WAR_RECIPE) for (const s of shuffle(all.filter((q) => PROP_RULES[rec.prop].sockets.includes(q.t)))) if (r() < rec.chance) P.tryPlace(rec.prop, s);
  return P.placed;
}

/* Snap a point to the best socket for `kind` within radius; returns the placement or null.
   Used by tools and, later, by the building system for player pieces. */
export function snapTo(w, kindName, x, z, { radius = SNAP_RADIUS, place = false, r = Math.random } = {}) {
  const rule = PROP_RULES[kindName]; if (!rule) return null;
  const P = w.placer || (w.placer = createPlacer(w, { r }));
  for (const s of socketsNear(w, x, z, radius, rule.sockets)) {
    const rec = P.tryPlace(kindName, s, { dry: !place });
    if (rec) return { ...rec, socketRef: s };
  }
  return null;
}

/* Sockets as plain [x, y, z] points, the BuildingModule's snap format (piece.snaps / snapPointsNear). */
export const toBuildWorldPoints = (sockets, types = null) => sockets.filter((s) => !types || types.includes(s.t)).map((s) => [s.x, s.y, s.z]);

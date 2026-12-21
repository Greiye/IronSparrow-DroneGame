/* Upper decks for walkers: the grid ward's towers, galleries, gantries, scaffolds, outside stairs and
   bridges as a small graph on top of the 2D nav grid (src/ai/nav.js), so ground machines and
   survivors can climb to a target standing two to four floors up, and come back down.

   - Surfaces: every slab of a standing structure (decks, landings, bridges), merged where two touch
     at the same height, plus the roof an outside stair leads to. The ground is layer -1.
   - Portals: both ends of every stair flight, a step out from the flight onto what it joins.
   - route(from, to): Dijkstra over portals. Portals on one surface see each other in a straight line
     (decks are open floors); ground portals are joined by distance and walked on the 2D grid.
   Terrain stairs (kind 'stair') are left out: they join two terraces of the ground, which the 2D
   grid already handles. Pure data, no three.js: works in node tests. */
import { TILE } from '../world/grid/constants.js';

const SAME_Y = 0.08;      // m: slabs this close in height are one floor
const TOUCH = 0.35;       // m: gap two slabs may have and still be one floor
const STEP_OUT = 0.9;     // m: a portal sits this far off the flight's end
const ON_FLOOR = [-0.4, 2.4]; // a point counts as on a surface from 0.4 m below it to 2.4 m above (a hovering drone counts)
const GROUND_DETOUR = 1.35; // ground legs are walked on the grid, round things: weight their straight length
const CLIMB_GIVE_UP = 8;    // s on one flight before a walker re-plans (knocked off, blocked)...
const CLIMB_PACE = 1.0;     // ...or this many s a metre on a long one (an overpass ramp is ~35 m)

// Structures walkers climb. Terrain stairs join terraces of the ground (the 2D grid has them), and
// anything else at street level (a tunnel deck, say) is ground too.
const CLIMBED = new Set(['tower', 'gallery', 'gantry', 'scaffold', 'outstair', 'bridge']);

const overlap1 = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

export class DeckGraph {
  constructor(ward) {
    this.surfaces = []; // { x0, z0, x1, z1, y, rects: [...] }
    this.nodes = [];    // { x, y, z, layer, mate, flight }
    this.byLayer = new Map();
    this.build(ward);
  }

  build(ward) {
    const slabs = [];
    for (const S of ward.structures || []) {
      if (!CLIMBED.has(S.kind)) continue;
      for (const p of S.parts) if (p.t === 'slab') slabs.push({ x0: p.x0, z0: p.z0, x1: p.x1, z1: p.z1, y: p.y });
      if (S.kind === 'outstair' && S.building !== undefined) {
        const b = ward.buildings?.find((x) => x.id === S.building);
        if (b?.tiles) {
          const [i0, i1, j0, j1] = b.tiles;
          slabs.push({ x0: ward.gx0 + i0 * TILE + 0.5, z0: ward.gz0 + j0 * TILE + 0.5, x1: ward.gx0 + (i1 + 1) * TILE - 0.5, z1: ward.gz0 + (j1 + 1) * TILE - 0.5, y: S.top, roof: true });
        }
      }
    }
    // Union-find over touching slabs at one height.
    const links = [], par = slabs.map((_, i) => i), find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
    const order = slabs.map((_, i) => i).sort((p, q) => slabs[p].y - slabs[q].y);
    for (let oi = 0; oi < order.length; oi++) for (let oj = oi + 1; oj < order.length; oj++) {
      const i = order[oi], j = order[oj], a = slabs[i], b = slabs[j];
      if (b.y - a.y > SAME_Y) break;
      const ox = overlap1(a.x0, a.x1, b.x0, b.x1), oz = overlap1(a.z0, a.z1, b.z0, b.z1);
      if ((ox > -TOUCH && oz > 0.5) || (oz > -TOUCH && ox > 0.5)) {
        par[find(i)] = find(j);
        // Where the two meet: the middle of the shared stretch of edge.
        const x = ox > 0.5 ? (Math.max(a.x0, b.x0) + Math.min(a.x1, b.x1)) / 2 : a.x1 <= b.x0 + TOUCH ? (a.x1 + b.x0) / 2 : (b.x1 + a.x0) / 2;
        const z = oz > 0.5 ? (Math.max(a.z0, b.z0) + Math.min(a.z1, b.z1)) / 2 : a.z1 <= b.z0 + TOUCH ? (a.z1 + b.z0) / 2 : (b.z1 + a.z0) / 2;
        links.push({ a: i, b: j, x, z });
      }
    }
    const idx = new Map();
    slabs.forEach((s, i) => {
      const r = find(i);
      if (!idx.has(r)) { idx.set(r, this.surfaces.length); this.surfaces.push({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, y: s.y, rects: [] }); }
      const u = this.surfaces[idx.get(r)];
      s.k = u.rects.length; s.u = idx.get(r);
      u.rects.push(s); u.x0 = Math.min(u.x0, s.x0); u.z0 = Math.min(u.z0, s.z0); u.x1 = Math.max(u.x1, s.x1); u.z1 = Math.max(u.z1, s.z1);
    });
    for (const u of this.surfaces) u.links = [];
    for (const l of links) { const A = slabs[l.a], B = slabs[l.b]; this.surfaces[A.u].links.push({ a: A.k, b: B.k, x: l.x, z: l.z }); }
    // Portals at both ends of every flight.
    for (const S of ward.structures || []) {
      if (!CLIMBED.has(S.kind)) continue;
      for (const p of S.parts) {
        if (p.t !== 'flight') continue;
        const run = Math.hypot(p.x1 - p.x0, p.z1 - p.z0); if (run < 0.1) continue;
        const ux = (p.x1 - p.x0) / run, uz = (p.z1 - p.z0) / run;
        const lo = { x: p.x0 - ux * STEP_OUT, y: p.y0, z: p.z0 - uz * STEP_OUT }, hi = { x: p.x1 + ux * STEP_OUT, y: p.y1, z: p.z1 + uz * STEP_OUT };
        lo.layer = this.surfaceOf(lo.x, lo.z, lo.y, 0.15); hi.layer = this.surfaceOf(hi.x, hi.z, hi.y, 0.15);
        if (hi.layer < 0) { // a flight that ends on nothing: no use as a way up
          const t = this.surfaceOf(p.x1, p.z1, p.y1, 0.15); if (t < 0) continue; hi.layer = t; hi.x = p.x1; hi.z = p.z1;
        }
        const a = this.addNode(lo), b = this.addNode(hi);
        a.mate = b.i; b.mate = a.i; a.flight = b.flight = Math.hypot(run, p.y1 - p.y0);
      }
    }
  }

  addNode(n) {
    const node = { ...n, i: this.nodes.length, mate: -1, flight: 0 };
    this.nodes.push(node);
    if (!this.byLayer.has(node.layer)) this.byLayer.set(node.layer, []);
    this.byLayer.get(node.layer).push(node.i);
    return node;
  }

  // Surface whose rect holds (x, z) at height y (within tol, or the ON_FLOOR band when tol is null). -1: none.
  surfaceOf(x, z, y, tol = null) {
    let best = -1, bestD = Infinity;
    for (let s = 0; s < this.surfaces.length; s++) {
      const u = this.surfaces[s];
      if (x < u.x0 - 0.3 || x > u.x1 + 0.3 || z < u.z0 - 0.3 || z > u.z1 + 0.3) continue;
      const dy = y - u.y;
      if (tol === null ? dy < ON_FLOOR[0] || dy > ON_FLOOR[1] : Math.abs(dy) > tol) continue;
      if (!u.rects.some((r) => x >= r.x0 - 0.3 && x <= r.x1 + 0.3 && z >= r.z0 - 0.3 && z <= r.z1 + 0.3)) continue;
      if (Math.abs(dy) < bestD) { bestD = Math.abs(dy); best = s; }
    }
    return best;
  }
  rectAt(u, x, z, m = 0.3) {
    let best = -1, bd = Infinity;
    u.rects.forEach((r, k) => { const d = Math.max(r.x0 - x, x - r.x1, r.z0 - z, z - r.z1); if (d <= m && d < bd) { bd = d; best = k; } });
    return best;
  }
  /** True when the straight walk from a to b on surface L stays on its floor (no cutting over a stairwell). */
  straight(L, a, b) {
    const u = this.surfaces[L]; if (!u || u.rects.length === 1) return true;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4));
    for (let i = 1; i < n; i++) { const t = i / n; if (this.rectAt(u, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.15) < 0) return false; }
    return true;
  }
  /** Points to walk through from a to b on one surface: where its slabs meet, then b. */
  across(L, a, b) {
    const u = this.surfaces[L];
    if (!u || this.straight(L, a, b)) return [b];
    const ra = this.rectAt(u, a.x, a.z), rb = this.rectAt(u, b.x, b.z);
    if (ra < 0 || rb < 0 || ra === rb) return [b];
    const R = u.rects.length, d = new Float64Array(R).fill(Infinity), pv = new Array(R).fill(null), at = new Array(R).fill(null), done = new Uint8Array(R);
    d[ra] = 0; at[ra] = a;
    for (;;) {
      let k = -1; for (let i = 0; i < R; i++) if (!done[i] && d[i] < (k < 0 ? Infinity : d[k])) k = i;
      if (k < 0 || k === rb) break; done[k] = 1;
      for (const l of u.links) {
        const j = l.a === k ? l.b : l.b === k ? l.a : -1; if (j < 0 || done[j]) continue;
        const c = d[k] + Math.hypot(l.x - at[k].x, l.z - at[k].z);
        if (c < d[j]) { d[j] = c; pv[j] = k; at[j] = l; }
      }
    }
    if (!Number.isFinite(d[rb])) return [b];
    const pts = [b];
    for (let k = rb; k !== ra; k = pv[k]) pts.unshift({ x: at[k].x, y: u.y, z: at[k].z });
    return pts;
  }
  /** Layer a walker's feet (or a target) is on: a surface index, or -1 for the ground. */
  layerAt(p) { return this.surfaces.length ? this.surfaceOf(p.x, p.z, p.y) : -1; }

  /** Waypoints from `from` (on layer lf) to `to` (on layer lt), each { x, y, z, layer, climb } where
      climb marks a leg up or down a flight. null when there is no way (or both are on the ground). */
  route(from, to, lf = this.layerAt(from), lt = this.layerAt(to)) {
    if (lf === lt) return lf < 0 ? null : this.across(lf, from, to).map((p) => ({ x: p.x, y: p.y, z: p.z, layer: lt, climb: false }));
    const N = this.nodes.length, START = N, GOAL = N + 1;
    const dist = new Float64Array(N + 2).fill(Infinity), prev = new Int32Array(N + 2).fill(-1), done = new Uint8Array(N + 2);
    const pt = (k) => (k === START ? from : k === GOAL ? to : this.nodes[k]);
    const layerOf = (k) => (k === START ? lf : k === GOAL ? lt : this.nodes[k].layer);
    const leg = (a, b, L) => { const A = pt(a), B = pt(b), d = Math.hypot(A.x - B.x, A.z - B.z); return L < 0 ? d * GROUND_DETOUR : d; };
    dist[START] = 0;
    // Dense Dijkstra (a ward has a few hundred portals at most).
    for (;;) {
      let k = -1, best = Infinity;
      for (let i = 0; i < N + 2; i++) if (!done[i] && dist[i] < best) { best = dist[i]; k = i; }
      if (k < 0 || k === GOAL) break;
      done[k] = 1;
      const L = layerOf(k), relax = (j, c) => { if (!done[j] && dist[k] + c < dist[j]) { dist[j] = dist[k] + c; prev[j] = k; } };
      for (const j of this.byLayer.get(L) || []) if (j !== k) relax(j, leg(k, j, L));
      if (k < N && this.nodes[k].mate >= 0) relax(this.nodes[k].mate, this.nodes[k].flight * 1.3);
      if (L === lt) relax(GOAL, leg(k, GOAL, L));
    }
    if (!Number.isFinite(dist[GOAL])) return null;
    const ks = [];
    for (let k = GOAL; k !== START; k = prev[k]) ks.push(k);
    ks.reverse();
    const out = [];
    ks.forEach((k, n) => {
      const p = pt(k), before = n > 0 ? ks[n - 1] : START, L = layerOf(k);
      const climb = k < N && before < N && this.nodes[before].mate === k;
      // A walk across a deck goes round stairwells: through the points where its slabs meet.
      if (!climb && L >= 0 && layerOf(before) === L) for (const q of this.across(L, pt(before), p).slice(0, -1)) out.push({ x: q.x, y: q.y, z: q.z, layer: L, climb: false });
      out.push({ x: p.x, y: p.y, z: p.z, layer: L, climb, flight: climb ? this.nodes[k].flight : 0 });
    });
    return out;
  }
}

/* Steering on decks for one walker. Returns null when the 2D grid alone should steer (both on the
   ground, or no deck graph); else { goal, direct } where direct means "walk straight at it, the 2D
   grid knows nothing up here". agent keeps _deck on itself. */
export function deckStep(decks, agent, goal, dt, budget = { n: 1 }) {
  if (!decks || !decks.nodes.length) return null;
  const p = agent.position || agent.pos;
  const lp = decks.layerAt(p), lg = decks.layerAt(goal);
  let st = agent._deck;
  // On a flight the feet are on no surface (or still on the one being left): finish the flight
  // before re-planning, until the feet are on the surface it leads to. A walker knocked off the
  // flight gives up after a few seconds and plans again from wherever it landed.
  const cw = st?.route?.[st.i];
  let climbing = false;
  if (cw?.climb && (Math.hypot(cw.x - p.x, cw.z - p.z) >= 1.0 || lp !== cw.layer)) {
    st.ct = (st.ct || 0) + dt;
    climbing = st.ct < Math.max(CLIMB_GIVE_UP, (cw.flight || 0) * CLIMB_PACE + 4);
  }
  if (!climbing) {
    if (lp === lg && (lp < 0 || decks.straight(lp, p, goal))) { agent._deck = null; return lp < 0 ? null : { goal, direct: true }; }
    const stale = !st || st.lg !== lg || Math.hypot(st.gx - goal.x, st.gz - goal.z) > 3 || (st.t -= dt) <= 0;
    if (stale && budget.n > 0) {
      budget.n--;
      const route = decks.route(p, goal, lp, lg);
      st = agent._deck = { route, i: 0, lg, gx: goal.x, gz: goal.z, t: 2 + Math.random() };
    }
  }
  const R = st?.route;
  if (!R) return lp >= 0 ? { goal, direct: true } : null;
  while (st.i < R.length - 1) {
    const w = R[st.i];
    if (Math.hypot(w.x - p.x, w.z - p.z) < 1.0 && Math.abs(w.y - p.y) < 1.2 && (!w.climb || lp === w.layer)) { st.i++; st.ct = 0; } else break;
  }
  const w = R[st.i];
  return { goal: { x: w.x, y: w.y, z: w.z }, direct: lp >= 0 || w.climb };
}

/* Several deck graphs, each in its own frame: the districts of an angled ward
   (src/world/grid/angled.js), a plain grid ward (no frame), and the arena's overpasses (deck and
   ramps in the overpass's own frame). Same face as a DeckGraph to deckStep: layers are numbered
   across all the graphs, points go in and come out in world space. A route between two graphs'
   decks goes down to the ground first (the walker plans again from there). */
const IDENT = { yaw: 0, toWorld: (x, z) => [x, z], toLocal: (x, z) => [x, z] };
export class FramedDecks {
  /** An angled ward's districts alone (null when none has a deck). */
  static of(ward) { return FramedDecks.from(ward.subs.filter((u) => u.ward.structures?.length).map((u) => ({ g: new DeckGraph(u.ward), F: u.frame }))); }
  /** The deck graphs for a world: its ward's structures, then each overpass. null when there are none. */
  static forWorld(world) {
    const ward = world.ward, list = [];
    if (ward?.subs) for (const u of ward.subs) { if (u.ward.structures?.length) list.push({ g: new DeckGraph(u.ward), F: u.frame }); }
    else if (ward?.structures?.length) list.push({ g: new DeckGraph(ward), F: null });
    for (const o of world.overpasses || []) list.push({ g: new DeckGraph({ structures: [o.S] }), F: o.F });
    return FramedDecks.from(list);
  }
  static from(list) {
    const fd = new FramedDecks(list);
    return fd.nodes.length ? fd : null;
  }
  constructor(list) {
    this.parts = [];
    this.nodes = [];
    let base = 0;
    for (const { g, F } of list) {
      if (!g.surfaces.length) continue;
      this.parts.push({ g, F: F || IDENT, base, n: g.surfaces.length });
      base += g.surfaces.length;
      this.nodes.push(...g.nodes);
    }
  }
  partOf(L) { return this.parts.find((p) => L >= p.base && L < p.base + p.n) || null; }
  loc(F, p) { const [x, z] = F.toLocal(p.x, p.z); return { x, y: p.y, z }; }
  layerAt(p) {
    for (const q of this.parts) { const L = q.g.layerAt(this.loc(q.F, p)); if (L >= 0) return q.base + L; }
    return -1;
  }
  straight(L, a, b) {
    const q = this.partOf(L); if (!q) return true;
    return q.g.straight(L - q.base, this.loc(q.F, a), this.loc(q.F, b));
  }
  route(from, to, lf = this.layerAt(from), lt = this.layerAt(to)) {
    const qf = lf >= 0 ? this.partOf(lf) : null, qt = lt >= 0 ? this.partOf(lt) : null;
    let q = qt || qf, b = lt;
    if (qf && qt && qf !== qt) { q = qf; b = -1; } // off this graph's decks first
    if (!q) return null;
    const ll = (L) => (L >= q.base && L < q.base + q.n ? L - q.base : -1);
    const R = q.g.route(this.loc(q.F, from), this.loc(q.F, to), ll(lf), ll(b));
    if (!R) return null;
    return R.map((w) => { const [x, z] = q.F.toWorld(w.x, w.z); return { ...w, x, z, layer: w.layer >= 0 ? w.layer + q.base : -1 }; });
  }
}

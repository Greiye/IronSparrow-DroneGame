/* Navigation grid + A* for everything that walks: machines, rebels, survivors.
   The map is rasterised into 2 m cells: buildings, trees, fences, water and the map edge block;
   gate openings are passable but cost more (machines may have to bash the gate). Searches are
   budgeted per frame, capped in size, and the result is string-pulled into a few waypoints.
   (Same idea as Cult Quarry's level.find_path, on a much bigger map.)
   In a grid ward, decks up on towers, galleries and outside stairs sit on top as a portal graph
   (src/ai/decks.js): navSteer walks to the foot of the right flight on this grid, then climbs. */
import * as THREE from 'three';
import { rand } from './rng.js';
import { DeckGraph, FramedDecks, deckStep } from './decks.js';

const CELL = 2;
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

export class NavGrid {
  constructor(world, gates) {
    this.world = world;
    const H = (world.bounds || 330) + 6;
    this.H = H;
    this.n = Math.ceil((2 * H) / CELL);
    const N = this.n * this.n;
    this.cost = new Uint8Array(N); // 0 free, 1..9 extra cost, 255 blocked
    this.wet = new Uint8Array(N); // deep water only (open to swimmers and bottom-walkers)
    this.g = new Float32Array(N); this.parent = new Int32Array(N); this.stamp = new Int32Array(N); this.closed = new Int32Array(N);
    this.search = 0;
    this.budget = 4;
    this.build(world, gates);
    // Grid wards: decks two to four floors up, joined by stair flights (src/ai/decks.js).
    // Angled wards keep a deck graph per district, in its own frame (FramedDecks).
    // Overpasses join in with their own frames. A plain grid ward with no overpass keeps its one graph.
    this.decks = world.ward?.subs || world.overpasses?.length ? FramedDecks.forWorld(world) : world.ward?.structures?.length ? new DeckGraph(world.ward) : null;
  }

  idx(x, z) {
    const i = Math.floor((x + this.H) / CELL), j = Math.floor((z + this.H) / CELL);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return j * this.n + i;
  }
  center(k) { const i = k % this.n, j = (k - i) / this.n; return new THREE.Vector3(-this.H + (i + 0.5) * CELL, 0, -this.H + (j + 0.5) * CELL); }
  blockRect(x0, z0, x1, z1, v = 255) {
    const i0 = Math.max(0, Math.floor((x0 + this.H) / CELL)), i1 = Math.min(this.n - 1, Math.floor((x1 + this.H) / CELL));
    const j0 = Math.max(0, Math.floor((z0 + this.H) / CELL)), j1 = Math.min(this.n - 1, Math.floor((z1 + this.H) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * this.n + i; if (v === 255 || this.cost[k] !== 255) this.cost[k] = Math.max(this.cost[k], v); }
  }
  // Oriented box: centre, half extents, and the rotation (c = cos yaw, s = sin yaw; local -> world x = c*lx + s*lz).
  blockBox(cx, cz, hx, hz, c, s, v = 255) {
    const ex = Math.abs(c) * hx + Math.abs(s) * hz, ez = Math.abs(s) * hx + Math.abs(c) * hz;
    const i0 = Math.max(0, Math.floor((cx - ex + this.H) / CELL)), i1 = Math.min(this.n - 1, Math.floor((cx + ex + this.H) / CELL));
    const j0 = Math.max(0, Math.floor((cz - ez + this.H) / CELL)), j1 = Math.min(this.n - 1, Math.floor((cz + ez + this.H) / CELL));
    const m = CELL * 0.5; // a cell is blocked if its centre is within the box grown by half a cell
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = -this.H + (i + 0.5) * CELL - cx, dz = -this.H + (j + 0.5) * CELL - cz;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) <= hx + m && Math.abs(lz) <= hz + m) this.cost[j * this.n + i] = Math.max(this.cost[j * this.n + i], v);
    }
  }

  blockLine(a, b, v = 255) {
    const len = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(len / 0.5));
    for (let s = 0; s <= steps; s++) { const x = a.x + (b.x - a.x) * (s / steps), z = a.z + (b.z - a.z) * (s / steps); const k = this.idx(x, z); if (k >= 0 && (v === 255 || this.cost[k] !== 255)) this.cost[k] = v; }
  }

  build(world, gates) {
    const n = this.n;
    // Map edge and water.
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -this.H + (i + 0.5) * CELL, z = -this.H + (j + 0.5) * CELL;
      const wd = world.waterDepthAt ? world.waterDepthAt(x, z) : world.waterLevelAt(x, z) > -Infinity ? 9 : 0;
      if (Math.abs(x) > this.H - 8 || Math.abs(z) > this.H - 8) this.cost[j * n + i] = 255;
      else if (wd > 0.6) { this.cost[j * n + i] = 255; this.wet[j * n + i] = 1; }
      else if (wd > 0.05) this.cost[j * n + i] = 6; // wading: slow and loud, taken only when it saves a long way round
    }
    for (const b of world.buildings || []) if (b.c !== undefined) this.blockBox(b.cx, b.cz, b.hx + 0.6, b.hz + 0.6, b.c, b.s); else this.blockRect(b.ax - 0.6, b.az - 0.6, b.bx + 0.6, b.bz + 0.6);
    for (const t of world.trees || []) this.blockRect(t.x - 0.5, t.z - 0.5, t.x + 0.5, t.z + 0.5);
    for (const b of world.blocks || []) if (b.c !== undefined) this.blockBox(b.cx, b.cz, b.hx, b.hz, b.c, b.s); else this.blockRect(b.x0, b.z0, b.x1, b.z1);
    world.navMask?.(this);
    for (const s of gates?.fenceSegs || []) this.blockLine(s.a, s.b);
    for (const g of gates?.gates || []) this.blockLine(g.center.clone().addScaledVector(g.dir, -g.width / 2 + 0.3), g.center.clone().addScaledVector(g.dir, g.width / 2 - 0.3), 6);
  }

  free(k) { return k >= 0 && this.cost[k] !== 255; }

  // Grid line of sight between two points (no blocked cell on the way).
  clear(a, b) {
    const len = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.ceil(len / (CELL * 0.5));
    for (let s = 1; s < steps; s++) { const k = this.idx(a.x + (b.x - a.x) * (s / steps), a.z + (b.z - a.z) * (s / steps)); if (!this.free(k) || this.cost[k] > 0) return false; }
    return true;
  }

  nearestFree(k, ok = (kk) => this.free(kk)) {
    if (k >= 0 && ok(k)) return k;
    const i0 = k % this.n, j0 = (k - i0) / this.n;
    for (let r = 1; r < 6; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= this.n || j >= this.n) continue;
      const kk = j * this.n + i; if (ok(kk)) return kk;
    }
    return -1;
  }

  // A* from a to b. Returns waypoints (Vector3, y = ground) or null. Partial path if the goal is unreachable.
  path(a, b, maxExpand = 7000, swim = false) {
    this.budget--;
    const n = this.n;
    const ok = (k) => this.cost[k] !== 255 || (swim && this.wet[k]);
    let s = this.nearestFree(this.idx(a.x, a.z), ok), t = this.nearestFree(this.idx(b.x, b.z), ok);
    if (s < 0 || t < 0) return null;
    const id = ++this.search;
    const ti = t % n, tj = (t - ti) / n;
    const h = (k) => { const i = k % n, j = (k - i) / n, dx = Math.abs(i - ti), dz = Math.abs(j - tj); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    // Binary heap of [f, k].
    const heap = [];
    const push = (f, k) => { heap.push([f, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    this.stamp[s] = id; this.g[s] = 0; this.parent[s] = -1;
    push(h(s), s);
    let best = s, bestH = h(s), exp = 0, found = false;
    while (heap.length && exp < maxExpand) {
      const [, k] = pop();
      if (this.closed[k] === id) continue;
      this.closed[k] = id; exp++;
      if (k === t) { found = true; best = k; break; }
      const hk = h(k); if (hk < bestH) { bestH = hk; best = k; }
      const i = k % n, j = (k - i) / n;
      for (const [di, dj, c] of DIRS) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const kk = jj * n + ii;
        if (!ok(kk) || this.closed[kk] === id) continue;
        if (di && dj && (!ok(j * n + ii) || !ok(jj * n + i))) continue; // no corner cutting
        const g = this.g[k] + c + (this.wet[kk] ? 5 : this.cost[kk]);
        if (this.stamp[kk] !== id || g < this.g[kk]) { this.stamp[kk] = id; this.g[kk] = g; this.parent[kk] = k; push(g + h(kk), kk); }
      }
    }
    const cells = [];
    for (let k = found ? t : best; k >= 0; k = this.parent[k]) { cells.push(k); if (this.stamp[k] !== id) break; }
    cells.reverse();
    if (cells.length < 2) return null;
    // String-pull: keep only the corners we can't see past.
    const pts = cells.map((k) => this.center(k));
    const out = [];
    let anchor = a.clone();
    for (let i = 1; i < pts.length; i++) {
      if (!this.clear(anchor, pts[i])) { out.push(pts[i - 1]); anchor = pts[i - 1]; }
    }
    out.push(found ? b.clone() : pts[pts.length - 1]);
    for (const p of out) p.y = this.world.groundAt(p.x, p.z);
    return out;
  }
}

/* Steering helper shared by walkers: returns the point to head for right now.
   agent needs: position (or pos), and keeps _path/_pathGoal/_repathT on itself. */
export function navSteer(nav, agent, goal, dt) {
  if (!nav || !goal) return goal;
  if (nav.decks) {
    // Up on a deck, or the goal is: follow the flights (a route shares this frame's search budget).
    const b = { n: nav.budget }, ds = deckStep(nav.decks, agent, goal, dt, b);
    nav.budget = b.n;
    if (ds) {
      const g = goal.clone().set(ds.goal.x, ds.goal.y, ds.goal.z);
      if (ds.direct) { agent._path = null; return g; }
      goal = g;
    }
  }
  const p = agent.position || agent.pos;
  const d = Math.hypot(goal.x - p.x, goal.z - p.z);
  if (d < 5 || nav.clear(p, goal)) { agent._path = null; return goal; }
  agent._repathT = (agent._repathT || 0) - dt;
  const moved = !agent._pathGoal || Math.hypot(agent._pathGoal.x - goal.x, agent._pathGoal.z - goal.z) > 5;
  if ((!agent._path || moved || agent._repathT <= 0) && nav.budget > 0) {
    agent._path = nav.path(p, goal, 7000, !!agent.swims);
    agent._pathGoal = goal.clone(); agent._pathI = 0; agent._repathT = 3 + rand();
  }
  const path = agent._path;
  if (!path) return goal;
  while (agent._pathI < path.length - 1 && Math.hypot(path[agent._pathI].x - p.x, path[agent._pathI].z - p.z) < 1.8) agent._pathI++;
  return path[agent._pathI] || goal;
}

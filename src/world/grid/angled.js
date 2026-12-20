/* Angled ward: an organic city made of grid districts, each turned by a multiple of 15 degrees.

   - Districts: the same sites as a grid ward (a downtown, markets, industrial yards, residential
     quarters, ruins). Each owns its Voronoi cell of the ward, so district borders run at any angle.
   - Each district is an ordinary grid ward (gridgen.js, framed mode) laid out in its own frame,
     turned by k x 15 degrees (k = 0..5; the tile grid repeats every 90). Inside a district
     everything snaps to the 4 m tiles as before (terraces, stairs, props, BuildingModule files).
   - Seams: a road along every border between two districts, and a ring road round the ward (the
     gates stand on it). Seams are flat ground at level 0; the district grids meet them at level 0
     too (gridgen's framed mode), so nothing needs a wall where two frames meet.
   - Buildings in the loose districts (market, ruined, residential) may turn a further 15 or 30
     degrees inside their slot, so not every frontage lines up.

   The result answers the same API as a grid ward in world space (heightAt, isStreet, occupied,
   buildings, props, ...). `subs` holds each district's own ward and frame; the bake and the deck
   graph walk those and turn their output into the world. Frame: world = o + R(yaw) * local, the
   engine's convention (local +z -> (sin yaw, cos yaw), local +x -> (cos yaw, -sin yaw)). */
import { TILE, T, isRoad, DISTRICTS } from './constants.js';
import { generateGridWard, PREFAB_SHARE } from './gridgen.js';
import { rng } from './rng.js';

export const ANGLE_STEP = Math.PI / 12; // 15 degrees
export const RING = 22;  // m from the ward edge kept for the ring road (the gates stand 16 m in)
export const SEAM = 6;   // m: half the width of a seam road between two districts

// Frame helpers.
export function frame(ox, oz, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return {
    ox, oz, yaw, c, s,
    toWorld: (lx, lz) => [ox + lx * c + lz * s, oz - lx * s + lz * c],
    toLocal: (x, z) => { const dx = x - ox, dz = z - oz; return [dx * c - dz * s, dx * s + dz * c]; },
  };
}

// District sites, as a grid ward picks them (with their own stream).
const KINDS = { market: [1, 0.5], industrial: [1, 0.4], residential: [2, 0.5], ruined: [1, 0.5] };
const LOOSE = { market: 0.45, ruined: 0.6, residential: 0.25, industrial: 0.1, downtown: 0 };

export function generateAngledWard(o) {
  const { r, x0, x1, z0, z1, gates = [], reserved = () => false, prefabs = [], prefabShare = PREFAB_SHARE } = o;
  const W = x1 - x0, Dp = z1 - z0, M = Math.min(W, Dp);
  // The districts' ground: the ward less the ring.
  const ix0 = x0 + RING, ix1 = x1 - RING, iz0 = z0 + RING, iz1 = z1 - RING;

  // ---------- sites ----------
  const sites = [];
  const yawStep = () => Math.floor(r() * 6);
  const mk = (x, z, kind) => sites.push({ x, z, kind, k: yawStep() });
  mk(x0 + W * (0.38 + 0.24 * r()), z0 + Dp * (0.32 + 0.36 * r()), 'downtown');
  const area = (W * Dp) / (340 * 690);
  for (const [kind, [n0, extra]] of Object.entries(KINDS)) {
    const n = Math.max(1, Math.round((n0 + (r() < extra ? 1 : 0)) * Math.sqrt(area)));
    for (let t = 0, made = 0; t < 300 && made < n; t++) {
      const x = ix0 + 30 + r() * (ix1 - ix0 - 60), z = iz0 + 30 + r() * (iz1 - iz0 - 60);
      if (sites.some((c) => Math.hypot(c.x - x, c.z - z) < M * 0.26)) continue;
      mk(x, z, kind); made++;
    }
  }
  // Neighbours turned the same way read as one district: nudge a site that matches its nearest.
  for (const s of sites) {
    const nb = sites.filter((q) => q !== s).sort((p, q) => Math.hypot(p.x - s.x, p.z - s.z) - Math.hypot(q.x - s.x, q.z - s.z))[0];
    if (nb && nb.k === s.k) s.k = (s.k + 1 + Math.floor(r() * 4)) % 6;
  }
  const N = sites.length;
  // Owner of a point (nearest site) and its distance to the cell's border (exact for a Voronoi cell).
  function owner(x, z) {
    let k = 0, best = Infinity;
    for (let i = 0; i < N; i++) { const d = (x - sites[i].x) ** 2 + (z - sites[i].z) ** 2; if (d < best) { best = d; k = i; } }
    let edge = Infinity;
    const A = sites[k];
    for (let i = 0; i < N; i++) {
      if (i === k) continue;
      const B = sites[i], d2 = (x - B.x) ** 2 + (z - B.z) ** 2, L = Math.hypot(B.x - A.x, B.z - A.z);
      edge = Math.min(edge, (d2 - best) / (2 * L));
    }
    return [k, edge];
  }
  const ringDist = (x, z) => Math.min(x - x0, x1 - x, z - z0, z1 - z); // into the ward from its edge
  const downtown = sites[0];
  const density = (x, z) => Math.exp(-(((x - downtown.x) ** 2 + (z - downtown.z) ** 2) / ((M * 0.3) ** 2)));

  // ---------- districts ----------
  const subs = [];
  for (let k = 0; k < N; k++) {
    const S = sites[k], yaw = S.k * ANGLE_STEP;
    const F = frame(S.x, S.z, yaw);
    const own = (x, z) => { if (ringDist(x, z) <= RING) return false; const [q, e] = owner(x, z); return q === k && e > SEAM; };
    // Local bounds of the cell (sampled on a 6 m lattice, padded a tile).
    let lx0 = Infinity, lx1 = -Infinity, lz0 = Infinity, lz1 = -Infinity;
    for (let x = ix0; x <= ix1; x += 6) for (let z = iz0; z <= iz1; z += 6) {
      if (!own(x, z)) continue;
      const [lx, lz] = F.toLocal(x, z);
      lx0 = Math.min(lx0, lx); lx1 = Math.max(lx1, lx); lz0 = Math.min(lz0, lz); lz1 = Math.max(lz1, lz);
    }
    if (!(lx1 - lx0 > 6 * TILE && lz1 - lz0 > 6 * TILE)) continue; // a sliver: the seams take it
    const subSeed = Math.floor(r() * 4294967296);
    const ward = generateGridWard({
      r: rng(subSeed), propRng: rng(subSeed + 1), prefabRng: rng(subSeed + 2), blockRng: rng(subSeed + 3),
      x0: lx0 - TILE * 2, x1: lx1 + TILE * 2, z0: lz0 - TILE * 2, z1: lz1 + TILE * 2,
      mask: (lx, lz) => own(...F.toWorld(lx, lz)),
      district: S.kind, centre: { x: 0, z: 0 },
      density: (lx, lz) => density(...F.toWorld(lx, lz)),
      reserved: (lx, lz, p) => reserved(...F.toWorld(lx, lz), p),
      gates: [], prefabs, prefabShare, loose: LOOSE[S.kind] || 0,
    });
    subs.push({ k, site: S, kind: S.kind, frame: F, ward });
  }
  const subOf = new Map(subs.map((u) => [u.k, u]));

  // ---------- seams ----------
  // Every border between two cells is a straight line (Voronoi): walk each bisector across the
  // ward, keep the stretch where the two sites are the nearest pair. Plus the ring round the edge.
  const arterials = [];
  const addLine = (pts, w) => { if (pts.length > 24) arterials.push({ pts, w, straight: true, seam: true }); };
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) {
    const A = sites[a], B = sites[b], mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
    const L = Math.hypot(B.x - A.x, B.z - A.z), ux = -(B.z - A.z) / L, uz = (B.x - A.x) / L; // along the border
    const ang = Math.atan2(uz, ux);
    let cur = [];
    for (let t = -1.5 * M; t <= 1.5 * M; t += 1) {
      const x = mx + ux * t, z = mz + uz * t;
      let keep = ringDist(x, z) > RING / 2;
      if (keep) {
        const da = Math.hypot(x - A.x, z - A.z);
        for (let i = 0; i < N && keep; i++) if (i !== a && i !== b && Math.hypot(x - sites[i].x, z - sites[i].z) < da - 0.5) keep = false;
      }
      if (keep) cur.push({ x, z, a: ang });
      else if (cur.length) { addLine(cur, SEAM * 2); cur = []; }
    }
    addLine(cur, SEAM * 2);
  }
  const rm = RING / 2;
  for (const [ax, az, bx, bz] of [[x0 + rm, z0 + rm, x1 - rm, z0 + rm], [x1 - rm, z0 + rm, x1 - rm, z1 - rm], [x1 - rm, z1 - rm, x0 + rm, z1 - rm], [x0 + rm, z1 - rm, x0 + rm, z0 + rm]]) {
    const L = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bz - az, bx - ax), pts = [];
    for (let t = 0.5; t < L; t += 1) pts.push({ x: ax + (bx - ax) * (t / L), z: az + (bz - az) * (t / L), a: ang });
    addLine(pts, RING);
  }

  // ---------- world-space views ----------
  const at = (x, z) => { // the district tile under a world point, or null on a seam
    const [k] = owner(x, z), u = subOf.get(k); if (!u) return null;
    const [lx, lz] = u.frame.toLocal(x, z), t = u.ward.tileOf(lx, lz);
    return t < 0 || u.ward.tiles.kind[t] === T.VOID ? null : { u, t, lx, lz };
  };
  const seamDir = (x, z) => { // tangent of the seam at a point: along the border of the two nearest cells (or the ring)
    const rd = ringDist(x, z);
    if (rd <= RING) return Math.min(x - x0, x1 - x) < Math.min(z - z0, z1 - z) ? Math.PI / 2 : 0;
    const d = sites.map((s, i) => [Math.hypot(x - s.x, z - s.z), i]).sort((p, q) => p[0] - q[0]);
    const A = sites[d[0][1]], B = sites[d[1]?.[1] ?? d[0][1]];
    return Math.atan2(B.x - A.x, -(B.z - A.z));
  };
  const turnBox = (u, q) => { const [x, z] = u.frame.toWorld(q.x, q.z); return { ...q, x, z, yaw: (q.yaw || 0) + u.frame.yaw }; };
  const buildings = [], lots = [], props = [], blockades = [];
  for (const u of subs) {
    const th = u.frame.yaw;
    for (const b of u.ward.buildings) { const [cx, cz] = u.frame.toWorld(b.cx, b.cz); buildings.push({ ...b, cx, cz, yaw: b.yaw + th, sub: u.k, localId: b.id, id: buildings.length + 1 }); }
    for (const l of u.ward.lots) { const [x, z] = u.frame.toWorld(l.x, l.z); lots.push({ ...l, x, z, yaw: (l.yaw || 0) + th }); }
    for (const p of u.ward.props) props.push(turnBox(u, p));
    for (const q of u.ward.blockades || []) blockades.push(turnBox(u, q));
    for (const art of u.ward.arterials) {
      const pts = [];
      for (const p of art.pts) { const [x, z] = u.frame.toWorld(p.x, p.z); if (at(x, z)?.u === u) pts.push({ x, z, a: p.a - th }); }
      if (pts.length > 24) arterials.push({ ...art, pts });
    }
  }
  const centres = sites.map((s, i) => ({ x: s.x, z: s.z, kind: s.kind, style: s.kind === 'downtown' ? 'mid' : s.kind === 'market' || s.kind === 'ruined' ? 'old' : 'mid', rad: i === 0 ? M * 0.3 : M * 0.2, bias: 0, yaw: s.k * ANGLE_STEP }));

  const heightAt = (x, z) => { const h = at(x, z); return h ? h.u.ward.surf(h.t, h.lx, h.lz) : 0; };
  const nx = Math.ceil(W / TILE), nz = Math.ceil(Dp / TILE);
  const ward = {
    kind: 'angled', TILE, LEVEL: 1, gx0: x0, gz0: z0, nx, nz, subs, sites,
    heightAt, field: (x, z) => { const h = at(x, z); return h ? h.u.ward.field(h.lx, h.lz) : 0; },
    deckAt: () => null, tunnels: [], walls: [], structures: [], links: [],
    centres, buildings, lots, arterials, density, props, blockades,
    isStreet: (x, z) => { const h = at(x, z); return h ? isRoad(h.u.ward.tiles.kind[h.t]) : ringDist(x, z) > 0; },
    roadKind: (x, z) => { const h = at(x, z); if (!h) return ringDist(x, z) > 0 ? 2 : 0; const kd = h.u.ward.tiles.kind[h.t]; return !isRoad(kd) ? 0 : kd === T.MAIN ? 2 : 1; },
    roadDir: (x, z) => { const h = at(x, z); return h ? h.u.ward.roadDir(h.lx, h.lz) - h.u.frame.yaw : seamDir(x, z); },
    occupied: (x, z) => { const h = at(x, z); return !!h && h.u.ward.occupied(h.lx, h.lz); },
    district: (x, z) => { const [k] = owner(x, z); return sites[k]?.kind ?? null; },
    owner, onSeam: (x, z) => !at(x, z),
  };
  return ward;
}

// Box lists out of a district, turned into the world.
export function turnBoxes(F, list) {
  return list.map((b) => { const [x, z] = F.toWorld(b.x, b.z); return { ...b, x, z, yaw: (b.yaw || 0) + F.yaw }; });
}
export { DISTRICTS };

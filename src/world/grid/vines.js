/* Vines on building files: strips of hanging vine along the top edges of walls and the rims of
   floors, ceilings and roofs, as decoration. No three.js here (arena.js makes the quads), so the
   unit tests can check it in node.

   vineEdges(prefab) finds the edges once per building file (cached): every vertical face of a level
   box whose top is a real edge, merged into runs along one line. Three kinds:
     rim       the top of a face with nothing above it: a slab rim, a roof edge, the top of a free wall;
     ceiling   a wall face that meets a ceiling slab running on over that side (inside a room);
   faces covered by a neighbour, seams inside a wall and ground-level edges are left out.
   prefabVines(prefab, r, { amount }) picks strips along those runs with the rng it is given, in the
   prefab's own frame (footprint centred on x = z = 0, ground at y = 0), so the same seed always
   grows the same vines. Each strip hangs from its top edge, clear of the faces below it.

   Strip: { x, y, z, w, len, nx, nz, kind } top-centre point, width, hanging length, outward normal. */

const MIN_FACE = 0.25;   // m, faces narrower than this are ignored (posts, sills)
const MIN_RUN = 0.6;     // m, merged runs shorter than this get no vines
const MIN_DROP = 0.9;    // m, an edge closer than this to what is below it gets no vines (ground floor slabs)
const SLOT = 1.1;        // m along a run per strip chance
const MAX_STRIPS = 14;   // per building (a medium ward has ~250 building files; alpha-tested quads cost fill rate)
const CLEAR = 0.04;      // m, gap between a strip and the face it hangs in front of

const cache = new WeakMap();

// Is world point (x, y, z) inside box q (yaw about y, then pitch about local x; Euler 'YXZ')?
export function inBox(q, x, y, z, pad = 0) {
  let dx = x - q.x, dy = y - q.y, dz = z - q.z;
  const c = Math.cos(q.yaw), s = Math.sin(q.yaw);
  const lx = dx * c - dz * s, lz0 = dx * s + dz * c;
  let ly = dy, lz = lz0;
  if (q.pitch) { const cp = Math.cos(q.pitch), sp = Math.sin(q.pitch); ly = dy * cp + lz0 * sp; lz = -dy * sp + lz0 * cp; }
  return Math.abs(lx) <= q.w / 2 + pad && Math.abs(ly) <= q.h / 2 + pad && Math.abs(lz) <= q.d / 2 + pad;
}
const anyBox = (boxes, skip, x, y, z, test = null) => {
  for (const q of boxes) if (q !== skip && inBox(q, x, y, z) && (!test || test(q))) return q;
  return null;
};
const slabby = (q) => !q.pitch && q.h <= 0.6;

/* The vine edges of a building file: runs { ax, az, bx, bz, y, nx, nz, off, kind } where (a, b) is the
   run along the face plane at height y and off is how far the face stands out from that line (0 here:
   the run lies on the face). Cached per prefab. */
export function vineEdges(prefab) {
  if (cache.has(prefab)) return cache.get(prefab);
  const boxes = prefab.boxes, faces = [];
  for (const q of boxes) {
    if (q.pitch || q.round || q.src === 'handhold') continue; // stairs, roof slopes and round parts: no hanging edge; handholds stay clear
    const top = q.y + q.h / 2;
    if (top < MIN_DROP) continue;
    const c = Math.cos(q.yaw), s = Math.sin(q.yaw);
    const ex = [c, -s], ez = [s, c]; // the box's local x and z axes in the prefab frame
    for (const [n, half, t, len] of [[ex, q.w / 2, ez, q.d], [[-ex[0], -ex[1]], q.w / 2, ez, q.d], [ez, q.d / 2, ex, q.w], [[-ez[0], -ez[1]], q.d / 2, ex, q.w]]) {
      if (len < MIN_FACE) continue;
      const fx = q.x + n[0] * half, fz = q.z + n[1] * half;
      faces.push({ q, n, t, fx, fz, top, len });
    }
  }
  // Classify each face along its length (0.25 m samples), keep the usable pieces as intervals on a line.
  const lines = new Map();
  for (const f of faces) {
    const { q, n, t, fx, fz, top, len } = f;
    const steps = Math.max(1, Math.round(len / 0.25));
    let cur = null;
    const flush = () => { if (cur) { push(cur); cur = null; } };
    const push = (iv) => {
      const flip = t[0] < -1e-6 || (Math.abs(t[0]) <= 1e-6 && t[1] < 0) ? -1 : 1, tx = t[0] * flip, tz = t[1] * flip; // one direction per line
      const key = `${iv.kind}|${n[0].toFixed(3)},${n[1].toFixed(3)}|${(fx * n[0] + fz * n[1]).toFixed(2)}|${top.toFixed(2)}`;
      const u0 = iv.p0[0] * tx + iv.p0[1] * tz, u1 = iv.p1[0] * tx + iv.p1[1] * tz;
      if (!lines.has(key)) lines.set(key, { kind: iv.kind, n, tx, tz, plane: fx * n[0] + fz * n[1], y: top, iv: [] });
      lines.get(key).iv.push([Math.min(u0, u1), Math.max(u0, u1)]);
    };
    for (let k = 0; k < steps; k++) {
      const a = -len / 2 + (k / steps) * len, b = -len / 2 + ((k + 1) / steps) * len, m = (a + b) / 2;
      const px = fx + t[0] * m, pz = fz + t[1] * m;
      // Covered: something stands right outside the face just under its top.
      let kind = anyBox(boxes, q, px + n[0] * 0.06, top - 0.1, pz + n[1] * 0.06) ? null : 'rim';
      if (kind) {
        // Something on top of the edge: a seam inside a taller wall (skip) or a ceiling (keep if the
        // ceiling runs on over this side, i.e. we are inside under it; its own rim covers the outside).
        const above = anyBox(boxes, q, px - n[0] * 0.03, top + 0.05, pz - n[1] * 0.03);
        if (above) kind = slabby(above) && anyBox(boxes, q, px + n[0] * 0.3, top + 0.05, pz + n[1] * 0.3, slabby) ? 'ceiling' : null;
      }
      if (kind && cur && cur.kind === kind) cur.p1 = [fx + t[0] * b, fz + t[1] * b];
      else { flush(); if (kind) cur = { kind, p0: [fx + t[0] * a, fz + t[1] * a], p1: [fx + t[0] * b, fz + t[1] * b] }; }
    }
    flush();
  }
  // Merge touching intervals on each line into runs.
  const runs = [];
  for (const L of lines.values()) {
    L.iv.sort((a, b) => a[0] - b[0]);
    let [u0, u1] = L.iv[0];
    const out = () => {
      if (u1 - u0 < MIN_RUN) return;
      const px = L.n[0] * L.plane, pz = L.n[1] * L.plane; // the point of the line nearest the origin
      runs.push({ kind: L.kind, y: L.y, nx: L.n[0], nz: L.n[1], ax: px + L.tx * u0, az: pz + L.tz * u0, bx: px + L.tx * u1, bz: pz + L.tz * u1 });
    };
    for (let i = 1; i < L.iv.length; i++) {
      const [a, b] = L.iv[i];
      if (a <= u1 + 0.05) u1 = Math.max(u1, b); else { out(); [u0, u1] = [a, b]; }
    }
    out();
  }
  // Stable order (the rng walks the runs in this order).
  runs.sort((a, b) => a.y - b.y || a.ax - b.ax || a.az - b.az || a.nx - b.nx || a.nz - b.nz || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
  cache.set(prefab, runs);
  return runs;
}

/* Strips for one placed building. amount 0..2 (the ward's vegetation times the file's own "vines"). */
export function prefabVines(prefab, r, { amount = 0.6 } = {}) {
  const k = amount * (prefab.vines ?? 1);
  if (!(k > 0)) return [];
  const boxes = prefab.boxes, out = [];
  // Walk the runs in a seeded order, so the cap doesn't keep the vines on the lowest edges.
  const runs = vineEdges(prefab).slice();
  for (let i = runs.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [runs[i], runs[j]] = [runs[j], runs[i]]; }
  for (const run of runs) {
    const L = Math.hypot(run.bx - run.ax, run.bz - run.az), tx = (run.bx - run.ax) / L, tz = (run.bz - run.az) / L;
    const p = Math.min(0.9, (run.kind === 'ceiling' ? 0.1 : 0.22) * k);
    for (let u = 0; u < L && out.length < MAX_STRIPS; u += SLOT) {
      if (r() >= p) { r(); r(); r(); continue; } // keep the stream in step whether or not a strip grows
      const w = Math.min(L, 0.6 + r() * 0.8), c = Math.min(L - w / 2, Math.max(w / 2, u + SLOT / 2 + (r() - 0.5) * 0.5));
      const x = run.ax + tx * c, z = run.az + tz * c;
      let len = run.kind === 'ceiling' ? 0.35 + r() * 0.7 : 0.7 + r() * 1.8 * (0.5 + Math.min(1, k) / 2);
      // Hang clear of what is below: step out from faces in the way, stop above anything we can't clear.
      let off = CLEAR, ok = false;
      for (let tries = 0; tries < 8 && !ok; tries++, off += 0.05) {
        ok = true;
        for (let y = run.y - 0.15; y > run.y - len; y -= 0.25) {
          if (!anyBox(boxes, null, x + run.nx * off, y, z + run.nz * off)) continue;
          if (y > run.y - MIN_DROP) { ok = false; break; } // a face or a step right under the edge: step out (or give up)
          len = Math.min(len, (run.y - y) * 0.7); break;           // something lower down: stop short of it
        }
      }
      if (!ok) continue;
      len = Math.min(len, run.y * 0.6);                            // never down to the ground
      if (len < 0.3) continue;
      out.push({ x: x + run.nx * off, y: run.y + (run.kind === 'rim' ? 0.05 : -0.02), z: z + run.nz * off, w, len, nx: run.nx, nz: run.nz, kind: run.kind });
    }
  }
  return out;
}

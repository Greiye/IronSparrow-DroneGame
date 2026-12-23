/* Furniture for the rooms of a building, from its boxes alone (walls, slabs, stairs in the building's own
   frame). Plain data in, plain data out: no three.js, so node tests can check it.

   furnish({ boxes, levels, keep, sizes, r }) -> [{ n, x, y, z, yaw, w, h, d, solid }]
     boxes   { x, y, z, w, h, d, yaw, pitch } centre and size
     levels  floor heights to furnish (floorLevels() finds them for a building file)
     keep    [{ x, z, y, r }] spots that stay clear (loot, spawns)
     sizes   model name -> [w, h, d]

   Each floor becomes a 0.25 m grid. Pieces stand with their backs to a wall that is solid at their own
   height, so tall ones never cover a window and nothing stands in a doorway. A piece is kept only if
   people can still walk everywhere they could before, and stairs, wells and doorways keep a margin. */
const C = 0.25, BODY = [0.65, 1.9], STEP = 0.6;

/* Groups: the first part stands against the wall ([name, along, out, turn, optional, lift]); the others
   sit `along` the wall and `out` from it (metres from the first part's centre). */
const G = {
  sofa: [['couch', 0, 0, 0], ['tableLow', 0, 1.25, 0, 1], ['rug', 0, 1.25, 0, 1]],
  armchair: [['armchair', 0, 0, 0], ['lampStanding', 0.95, 0.05, 0, 1]],
  bed: [['bedSingle', 0, 0, 0], ['cabinetSmall', 1.0, -0.62, 0, 1], ['rug', -0.2, 0.7, 1, 1]],
  bedBig: [['bedDouble', 0, 0, 0], ['cabinetSmall', 1.5, -0.62, 0, 1], ['cabinetSmall', -1.5, -0.62, 0, 1]],
  cots: [['cot', 0, 0, 0], ['cot', 1.4, 0, 0, 1], ['boxA', -1.05, -0.6, 0, 1]],
  dresser: [['cabinet', 0, 0, 0], ['books', 0.35, -0.1, 0, 0, 0.8]],
  books: [['shelves', 0, 0, 0], ['books', -0.4, 0, 0, 0, 1.755], ['books', 0.3, 0, 0, 0, 1.755]],
  kitchen: [['counterSink', 0, 0, 0], ['stove', 1.05, 0, 0, 1], ['counter', -1.25, 0, 0, 1], ['fridge', 2.0, 0.03, 0, 1]],
  fridge: [['fridge', 0, 0, 0]],
  desk: [['tableM', 0, 0, 0], ['chair', 0, 1.0, 2, 1], ['books', 0.35, -0.3, 0, 0, 0.68]],
  dining: [['tableL', 0, 0, 0], ['chair', -0.5, 1.0, 2, 1], ['chair', 0.5, 1.05, 2, 1], ['stool', 1.4, 0, 0, 1]],
  small: [['tableSmall', 0, 0, 0], ['stool', 0.75, 0.1, 0, 1]],
  boxes: [['boxStack', 0, 0, 0], ['boxA', 1.05, 0, 0, 1]],
  crates: [['crate', 0, 0, 0], ['crate', 1.0, 0.04, 0, 1], ['crate', 0.45, 0, 0, 0, 0.9]],
  barrels: [['barrel', 0, 0, 0], ['barrel', 0.66, 0.05, 0, 1], ['gasCan', -0.6, 0.05, 0, 1]],
  gas: [['gasTank', 0, 0, 0], ['gasCan', 0.75, 0, 0, 1]],
  junk: [['tableBroken', 0, 0, 0], ['trashBag', 1.2, 0, 0, 1]],
  bags: [['trashBag', 0, 0, 0], ['trashBag', 0.6, 0.05, 1, 1]],
};
const ROOMS = { // in order of importance; a|b: the first that fits
  living: ['sofa', 'dining', 'books', 'armchair', 'dresser', 'small', 'bags'],
  kitchen: ['kitchen', 'dining', 'fridge', 'boxes', 'small', 'bags'],
  bedroom: ['bedBig|bed', 'dresser', 'armchair', 'books', 'desk', 'bags'],
  office: ['desk', 'books', 'desk', 'dresser', 'boxes', 'sofa', 'junk'],
  barracks: ['cots', 'cots', 'crates', 'desk', 'barrels', 'cots', 'boxes'],
  store: ['crates', 'boxes', 'barrels', 'gas', 'junk', 'boxes', 'crates'],
};
// Room kinds by floor: the street floor first, then the ones people sleep on.
const PLAN = { home: [['kitchen', 'living', 'store'], ['bedroom', 'living', 'bedroom']], work: [['store', 'office'], ['office', 'store']], army: [['store', 'barracks'], ['barracks', 'office']] };
export const FURNITURE = [...new Set(Object.values(G).flat().map((p) => p[0]))];

export function floorLevels(boxes) {
  const area = new Map();
  for (const b of boxes) if (!b.pitch && b.h <= 0.6 && b.w * b.d > 3) { const y = Math.round((b.y + b.h / 2) * 20) / 20; area.set(y, (area.get(y) || 0) + b.w * b.d); }
  const top = Math.max(0, ...area.values()), ys = [...area].filter(([, a]) => a > top * 0.6).map(([y]) => y).sort((a, b) => a - b);
  return ys.slice(0, -1); // the last one is the roof
}

export function furnish({ boxes, levels, keep = [], sizes, r, use = 'home', density = 1 }) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  const B = boxes.map((b) => {
    const c = Math.abs(Math.cos(b.yaw || 0)), s = Math.abs(Math.sin(b.yaw || 0)), p = Math.abs(b.pitch || 0), dd = b.d * Math.cos(p) + b.h * Math.sin(p), hh = b.h * Math.cos(p) + b.d * Math.sin(p);
    const hx = (b.w * c + dd * s) / 2, hz = (b.w * s + dd * c) / 2;
    const q = { x0: b.x - hx, x1: b.x + hx, z0: b.z - hz, z1: b.z + hz, y0: b.y - hh / 2, y1: b.y + hh / 2 };
    x0 = Math.min(x0, q.x0); x1 = Math.max(x1, q.x1); z0 = Math.min(z0, q.z0); z1 = Math.max(z1, q.z1);
    return q;
  });
  const out = [];
  levels.forEach((y, li) => out.push(...floor(y, li)));
  return out;

  function floor(y, li) {
    const PAD = 4, nx = Math.ceil((x1 - x0) / C) + PAD * 2, nz = Math.ceil((z1 - z0) / C) + PAD * 2, ox = x0 - PAD * C, oz = z0 - PAD * C, N = nx * nz;
    const slab = new Uint8Array(N), body = new Uint8Array(N), step = new Uint8Array(N), indoors = new Uint8Array(N), low = new Uint8Array(N), used = new Uint8Array(N);
    const near = B.filter((q) => q.y1 > y - 0.2 && q.y0 < y + 5);
    const span = (a, b, o, n, eps) => { const lo = Math.floor((a - o + eps) / C); return [Math.max(0, lo), Math.min(n, Math.max(lo + 1, Math.ceil((b - o - eps) / C)))]; }; // never empty: a thin wall on a grid line still counts
    const cells = (q, fn, eps = 0.02) => { const [i0, i1] = span(q.x0, q.x1, ox, nx, eps), [j0, j1] = span(q.z0, q.z1, oz, nz, eps); for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) fn(j * nx + i); };
    for (const q of near) {
      if (Math.abs(q.y1 - y) < 0.12) cells(q, (c) => { slab[c] = 1; });
      if (q.y0 < y + BODY[1] && q.y1 > y + BODY[0]) cells(q, (c) => { body[c] = 1; }, 0.09);
      else if (q.y0 < y + STEP && q.y1 > y + 0.15) cells(q, (c) => { step[c] = 1; });
      if (q.y0 < y + 1.9 && q.y1 > y + 0.05) cells(q, (c) => { low[c] = 1; });
      if (q.y0 > y + 1.95) cells(q, (c) => { indoors[c] = 1; });
    }
    if (li === 0) for (let c = 0; c < N; c++) { const i = c % nx, j = (c - i) / nx; if (i < PAD - 1 || j < PAD - 1 || i > nx - PAD || j > nz - PAD) slab[c] = 1; } // the ground outside the door
    const open = (c) => slab[c] && !body[c];
    // Clearance from stairs and wells, measured through open space (so not through a wall).
    const far = new Int16Array(N).fill(99), q0 = [];
    for (let c = 0; c < N; c++) if (!body[c] && (step[c] || (!slab[c] && indoors[c]))) { far[c] = 0; q0.push(c); }
    const around = (c) => { const i = c % nx, o = []; if (i > 0) o.push(c - 1); if (i < nx - 1) o.push(c + 1); if (c >= nx) o.push(c - nx); if (c < N - nx) o.push(c + nx); return o; };
    for (let h = 0; h < q0.length; h++) for (const n of around(q0[h])) if (!body[n] && far[n] > far[q0[h]] + 1) { far[n] = far[q0[h]] + 1; q0.push(n); }
    // Where people can walk (0.25 m off walls), as regions; doorways are the narrow spots between walls.
    const walk = () => { const w = new Uint8Array(N); for (let c = 0; c < N; c++) if (open(c) && !used[c]) { const i = c % nx; w[c] = 1; if (i === 0 || i === nx - 1) continue; for (const n of [c - 1, c + 1, c - nx, c + nx, c - nx - 1, c - nx + 1, c + nx - 1, c + nx + 1]) if (n >= 0 && n < N && (body[n] || used[n])) w[c] = 0; } return w; };
    const regions = (w) => { const id = new Int32Array(N).fill(-1), size = []; for (let c = 0; c < N; c++) if (w[c] && id[c] < 0) { const st = [c]; id[c] = size.length; let k = 0; while (st.length) { const a = st.pop(); k++; for (const n of around(a)) if (w[n] && id[n] < 0) { id[n] = size.length; st.push(n); } } size.push(k); } return { id, size }; };
    const before = walk(), R0 = regions(before);
    const doorway = new Uint8Array(N);
    for (let c = 0; c < N; c++) if (open(c)) for (const d of [1, nx]) {
      let a = 1, b = 1; while (a < 8 && c - a * d >= 0 && !body[c - a * d]) a++; while (b < 8 && c + b * d < N && !body[c + b * d]) b++;
      if (a + b - 1 > 7) continue; // wider than 1.75 m: a room, not a doorway
      const e = d === 1 ? nx : 1; let deep = 0; // ...and only as deep as a wall
      for (const s of [1, -1]) { let k = 1; while (k < 5 && c + s * k * e >= 0 && c + s * k * e < N && body[c - a * d + s * k * e] && body[c + b * d + s * k * e]) k++; deep += k - 1; }
      if (deep <= 3) for (let v = -4; v <= 4; v++) for (let u = -a + 1; u < b; u++) { const n = c + u * d + v * e; if (n >= 0 && n < N) doorway[n] = 1; }
    }
    // Rooms: the indoor floor split at its doorways. Each gets a kind and its share of furniture.
    const kinds = PLAN[use][Math.min(li, 1)], placed = [], room = new Int16Array(N).fill(-1), rooms = [], start = Math.floor(r() * kinds.length);
    const inside = (c) => open(c) && indoors[c] && !doorway[c];
    for (let c = 0; c < N; c++) if (inside(c) && room[c] < 0) {
      const list = [c]; room[c] = rooms.length;
      for (let h = 0; h < list.length; h++) for (const n of around(list[h])) if (inside(n) && room[n] < 0) { room[n] = rooms.length; list.push(n); }
      rooms.push({ list, spots: [], kind: null });
    }
    let nk = start;
    for (const q of rooms) if (q.list.length > 30) q.kind = ROOMS[kinds[nk++ % kinds.length]];
    const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // from the piece toward its wall
    for (const q of rooms) {
      for (const c of q.list) DIRS.forEach(([dx, dz], k) => { if (body[c + dx + dz * nx]) q.spots.push([c, k]); });
      for (let k = q.spots.length - 1; k > 0; k--) { const e = Math.floor(r() * (k + 1)); [q.spots[k], q.spots[e]] = [q.spots[e], q.spots[k]]; }
    }
    const solidBehind = (px, pz, yaw, w, h, d) => { // the wall behind the whole back, at the piece's own height
      const s = Math.sin(yaw), c = Math.cos(yaw);
      for (let u = -w / 2 + 0.08; u <= w / 2 - 0.05; u += 0.2) for (const v of [0.4, 0.75, 1.2, 1.6].filter((e) => e < h - 0.15).concat(Math.min(h, 2.2) - 0.1)) {
        const lz = d / 2 + 0.16, X = px + u * c + lz * s, Z = pz - u * s + lz * c, Y = y + v;
        if (!near.some((q) => X > q.x0 && X < q.x1 && Z > q.z0 && Z < q.z1 && Y > q.y0 && Y < q.y1)) return false;
      }
      return true;
    };
    const rect = (px, pz, turn, w, d) => { const [a, b] = turn % 2 ? [d, w] : [w, d]; return { x0: px - a / 2, x1: px + a / 2, z0: pz - b / 2, z1: pz + b / 2 }; };
    const fits = (q, flat) => {
      let ok = true;
      cells(q, (c) => { if (body[c]) return; if (!slab[c] || !indoors[c] || (used[c] && !flat) || (!flat && (doorway[c] || far[c] < 4))) ok = false; }); // wall cells: the exact test below
      if (!ok) return false;
      for (const b of near) if (b.y0 < y + 1.9 && b.y1 > y + 0.05 && q.x0 < b.x1 - 0.01 && q.x1 > b.x0 + 0.01 && q.z0 < b.z1 - 0.01 && q.z1 > b.z0 + 0.01) return false;
      if (!flat) for (const k of keep) if (Math.abs((k.y ?? y) - y) < 1.5 && Math.hypot(Math.max(q.x0 - k.x, 0, k.x - q.x1), Math.max(q.z0 - k.z, 0, k.z - q.z1)) < (k.r ?? 0.9)) return false;
      return true;
    };
    // Everyone who could walk somewhere still can: each old region stays in one piece, bar a few pockets.
    const connected = () => {
      const now = regions(walk()), best = new Map(), sum = new Map();
      for (let c = 0; c < N; c++) if (now.id[c] >= 0) { const o = R0.id[c]; if (!best.has(o)) best.set(o, new Map()); const m = best.get(o); m.set(now.id[c], (m.get(now.id[c]) || 0) + 1); sum.set(o, (sum.get(o) || 0) + 1); }
      for (const [o, m] of best) if (sum.get(o) - Math.max(...m.values()) > 6) return false;
      return true;
    };
    for (const q of rooms) {
      if (!q.kind) continue;
      const want = Math.max(1, Math.round(q.list.length * C * C / 3.8 * density));
      let got = 0;
      for (const g of q.kind) { // big things first, each where it fits
        if (got >= want) break;
        if (g.split('|').some((a) => q.spots.some(([c, k]) => !used[c] && at(c, k, G[a])))) got++;
      }
    }
    return placed.flat();

    // Slide a group's back onto the wall face beside cell c, and stand it there if it fits.
    function at(c, k, group) {
      const [dx, dz] = DIRS[k], i = c % nx, cx = ox + (i + 0.5) * C, cz = oz + ((c - i) / nx + 0.5) * C;
      let face = Infinity;
      for (const q of near) if (q.y0 < y + 0.5 && q.y1 > y + 0.4 && (dx ? cz > q.z0 && cz < q.z1 : cx > q.x0 && cx < q.x1)) { const e = dx > 0 ? q.x0 - cx : dx < 0 ? cx - q.x1 : dz > 0 ? q.z0 - cz : cz - q.z1; if (e > -0.2 && e < face) face = e; }
      return face <= 0.4 && stand(group, cx, cz, dx, dz, face, k, k * Math.PI / 2);
    }
    function stand(group, cx, cz, dx, dz, face, turn, yaw) {
      const [w, h, d] = sizes(group[0][0]);
      const back = face - d / 2 - 0.03, px = cx + dx * back, pz = cz + dz * back;
      if (!solidBehind(px, pz, yaw, w, h, d) || !fits(rect(px, pz, turn, w, d))) return false;
      const mark = [], parts = [];
      const put = (n, X, Z, t, lift, first) => {
        const [pw, ph, pd] = sizes(n), flat = ph < 0.12 && !lift, q = rect(X, Z, t, pw, pd);
        if (!lift && !first && !fits(q, flat)) return false;
        if (!lift && !flat) cells(q, (e) => { if (!used[e]) { used[e] = 1; mark.push(e); } });
        // Fronts face local -z, away from the wall; a hand-width of disorder.
        parts.push({ n, x: X, y: y + lift, z: Z, yaw: t * Math.PI / 2 + (first || pw > 1.3 ? 0 : (r() - 0.5) * 0.3), w: pw, h: ph, d: pd, solid: !lift && ph > 0.35 && Math.min(pw, pd) > 0.35 });
        return true;
      };
      put(group[0][0], px, pz, turn, 0, true);
      for (const [n, along, outw, t, opt, lift = 0] of group.slice(1)) {
        const s = Math.sin(yaw), co = Math.cos(yaw), lz = -outw;
        const X = px + along * co + lz * s, Z = pz - along * s + lz * co;
        if (opt && r() < 0.12) continue;
        if (lift && n === 'crate' && !parts.some((q, a) => a && q.n === 'crate')) continue; // needs two under it
        if (outw <= 0.06 && !lift && n !== 'stool' && !solidBehind(X, Z, yaw, sizes(n)[0], Math.min(1, sizes(n)[1]), d - 2 * outw)) continue;
        put(n, X, Z, (turn + t) % 4, lift, false);
      }
      if (!connected()) { for (const e of mark) used[e] = 0; return false; }
      placed.push(parts);
      return true;
    }
  }
}

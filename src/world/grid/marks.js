/* Loot marks in building files: where indoor loot and strongboxes lie, and which buildings of a ward get
   them. The BuildingModule marks spots by its own furniture (a chest top, a corner by the wall), so
   openMarks() moves the loot and objective marks to the nearest open floor. fillPlan() then deals a ward's
   loot out over its module-made buildings. Pure data, no three.js: works in node tests. */
const STEP = 0.25, BODY = 0.35, HEAD = 1.8, REACH = 2.5;

// Does the upright box (centre x, z, half size r, from y0 to y1) touch the box q? Pitched boxes count by their bounds.
function touches(q, x, z, r, y0, y1) {
  const p = Math.abs(q.pitch || 0), hy = (q.h * Math.cos(p) + q.d * Math.sin(p)) / 2;
  if (q.y - hy >= y1 || q.y + hy <= y0) return false;
  const c = Math.cos(q.yaw || 0), s = Math.sin(q.yaw || 0), dx = x - q.x, dz = z - q.z, grow = r * (Math.abs(c) + Math.abs(s));
  return Math.abs(c * dx - s * dz) < q.w / 2 + grow && Math.abs(s * dx + c * dz) < (q.d * Math.cos(p) + q.h * Math.sin(p)) / 2 + grow;
}

/** Room to stand at x, z on the floor at height y, with a ceiling overhead (so not on the doorstep). */
export function openFloor(boxes, x, z, y) {
  if (boxes.some((q) => touches(q, x, z, BODY, y + 0.1, y + HEAD))) return false;
  const under = (dx, dz) => boxes.some((q) => !q.pitch && Math.abs(q.y + q.h / 2 - y) < 0.12 && touches(q, x + dx, z + dz, 0, y - 0.15, y + 0.1));
  return [[0, 0], [BODY, BODY], [-BODY, BODY], [BODY, -BODY], [-BODY, -BODY]].every(([a, b]) => under(a, b)) && boxes.some((q) => touches(q, x, z, 0, y + HEAD, y + 6));
}

/** Loot and objective marks on the nearest open floor of their own storey. A mark with none in reach (on a
    roof, say) stays where it is, and so do the other marks (guards, the entrance). levels: floorLevels() of the boxes. */
export function openMarks(markers, boxes, levels) {
  const taken = [], out = [...markers];
  const place = (m) => {
    const y = levels.filter((l) => l <= m.y + 0.3).at(-1); if (y === undefined) return m;
    let best = null, bd = REACH;
    for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) {
      const x = m.x + i * STEP, z = m.z + j * STEP, d = Math.hypot(i, j) * STEP;
      if (d >= bd || taken.some((t) => t.y === y && Math.hypot(t.x - x, t.z - z) < 0.8) || !openFloor(boxes, x, z, y)) continue;
      best = { ...m, x, y, z }; bd = d;
    }
    if (best) taken.push(best);
    return best || m;
  };
  // The objective first: there is one, and it keeps the spot its designer chose.
  for (const kind of ['objective', 'loot']) markers.forEach((m, i) => { if (m.kind === kind) out[i] = place(m); });
  return out;
}

/** How many strongboxes and loot piles a ward gets, from its half-extent (world.bounds). */
export function fillCounts(bounds = 345) {
  const k = (bounds / 345) ** 1.5; // a medium ward is 1
  return { prizes: Math.min(16, Math.max(1, Math.round(10 * k))), loot: Math.min(60, Math.round(33 * k)) };
}

const APART = 60, PER_BUILDING = 2;
/* Host posts are likelier to hold a strongbox than somebody's flat. */
const PRIZE_WEIGHT = { 'iron-host-nest': 4, 'falconer-outpost': 4 };

/** Deal the ward's indoor loot: { prizes: [{ b, mark }], loot: [{ b, mark }] }. sites: buildings with
    { cx, cz, prefab, markers }. ok(b, prize) turns a building down (flooded, by the spawn). */
export function fillPlan(sites, { bounds, r, ok = () => true }) {
  const want = fillCounts(bounds), prizes = [], loot = [];
  const order = (list, w) => list.map((b) => ({ b, k: r() ** (1 / w(b)) })).sort((p, q) => q.k - p.k).map((e) => e.b);
  for (const b of order(sites, (s) => PRIZE_WEIGHT[s.prefab] || 1)) {
    if (prizes.length >= want.prizes) break;
    const mark = b.markers.find((m) => m.kind === 'objective');
    if (!mark || !ok(b, true) || prizes.some((p) => Math.hypot(p.b.cx - b.cx, p.b.cz - b.cz) < APART)) continue;
    prizes.push({ b, mark });
  }
  const held = new Set(prizes.map((p) => p.b));
  for (const b of order(sites, () => 1)) {
    if (loot.length >= want.loot) break;
    if (held.has(b) || !ok(b, false)) continue;
    const marks = order(b.markers.filter((m) => m.kind === 'loot'), () => 1), n = 1 + Math.floor(r() * PER_BUILDING);
    for (const mark of marks.slice(0, Math.min(n, want.loot - loot.length))) loot.push({ b, mark });
  }
  return { prizes, loot };
}

/** Where the lamp of a prize building hangs: on the front wall, beside the door. In the building's own
    frame (door side -z), or null when there is no wall there. */
export function doorLamp(prefab) {
  const door = prefab.markers.find((m) => m.kind === 'entrance'); if (!door) return null;
  const y = door.y + 1.9;
  for (const side of [1, -1, 1.4, -1.4, 1.8, -1.8]) {
    const x = door.x + side; // the entrance mark lies just inside: look for the wall from there outward
    for (let z = door.z + 0.1; z > door.z - 0.8; z -= 0.1) {
      const q = prefab.boxes.find((b) => !b.pitch && touches(b, x, z, 0.02, y - 0.1, y + 0.1));
      if (q) return { x, y, z: q.z - (Math.abs(Math.sin(q.yaw)) > 0.7 ? q.w : q.d) / 2 - 0.08 };
    }
  }
  return null;
}

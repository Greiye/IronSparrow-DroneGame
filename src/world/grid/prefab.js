/* Building files: buildings designed in the BuildingModule sandbox, dropped into grid wards.

   File format (JSON), proposed as the BuildingModule's "Export building" output:
     {
       "format": "iron-sparrow-building", "version": 1,
       "name": "Burgh tenement",
       "districts": ["residential", "market"],   // where it may stand (omit: anywhere)
       "front": "-z",                            // the side with the door, faces the street ("-z" "+z" "-x" "+x")
       "weight": 1,                              // relative pick chance in its pool
       "vines": 1,                               // how overgrown (0 none, 1 normal, 2 heavy; omit: 1), see grid/vines.js
       "world": { ...BuildWorld.serialize({ terrain: false }) },  // format "build-world", version 3
       "fittings": { colors, parts, solids }     // optional: furniture baked to primitives, see parseFittings
     }
   A bare BuildWorld save ({ format: "build-world", ... }) also loads, as front "-z", any district.

   parseBuildingFile() turns either into a prefab: merged axis-aligned boxes for cells and edge walls,
   oriented boxes for Valheim pieces, the lines you can hold (holds), its footprint in 4 m tiles, height and floors, and its gameplay
   markers (spawns, loot). Coordinates are local: footprint centred on x = z = 0, ground at y = 0, door
   side toward -z (the same frame as a ward building's yaw, so the generator rotates it like any other). */
import { TILE } from './constants.js';
import { floorLevels } from '../furnish.js';
import { openMarks, doorLamp } from './marks.js';

export const BUILDING_FORMAT = 'iron-sparrow-building';
const BM_CELL = 0.5;
// BuildingModule materials -> the arena's material lists.
export const MAT_MAP = { wood: 'wood', core: 'concrete', stone: 'concrete', brick: 'plaster', plaster: 'plaster', thatch: 'roof', marble: 'concrete', iron: 'metal' };
// BuildingModule PIECES (catalog.js): box size [x, y, z], and slopes as run/rise (width 2).
const PIECE_SIZE = {
  floor: [2, 0.2, 2], floorS: [1, 0.2, 1], wall: [2, 2, 0.2], halfWall: [2, 1, 0.2], beam: [2, 0.2, 0.2], pole: [0.2, 2, 0.2], poleS: [0.2, 1, 0.2],
  roof26: { run: 2, rise: 1 }, roof45: { run: 2, rise: 2 }, stairs: { run: 2, rise: 2 },
  // Parkour group. ROUND ones are drawn and solid as cylinders along the axis named there.
  balanceBeam: [4, 0.2, 0.2], bar: [2, 0.08, 0.08], pipe: [4, 0.12, 0.12], climbPole: [0.08, 3, 0.08], handhold: [2, 0.2, 0.3],
  log: [2, 0.8, 0.8], roundTower: [4, 3, 4], zipLine: { run: 8, rise: 2, cable: true },
};
const ROUND = { bar: 'x', pipe: 'x', log: 'x', climbPole: 'y', roundTower: 'y' };
// Parts thin enough to close a hand round (src/game/climb.js): lying ones are swung on, gone along or balanced on, upright ones climbed.
const HOLD = { beam: 'bar', balanceBeam: 'bar', bar: 'bar', pipe: 'bar', pole: 'pole', poleS: 'pole', climbPole: 'pole', zipLine: 'zip' };
const FRONT_YAW = { '-z': 0, '+x': -Math.PI / 2, '+z': Math.PI, '-x': Math.PI / 2 }; // turn that brings the door side to -z

/* Greedy merge of unit cells (a Set of "x,y,z" keys of one material) into boxes, in cell units. */
function mergeCells(cells) {
  const has = (x, y, z) => cells.has(`${x},${y},${z}`), used = new Set(), out = [];
  const keys = [...cells].map((k) => k.split(',').map(Number)).sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
  const free = (x, y, z) => has(x, y, z) && !used.has(`${x},${y},${z}`);
  for (const [x, y, z] of keys) {
    if (!free(x, y, z)) continue;
    let nx = 1; while (free(x + nx, y, z)) nx++;
    let nz = 1; for (;;) { let ok = true; for (let i = 0; i < nx && ok; i++) ok = free(x + i, y, z + nz); if (!ok) break; nz++; }
    let ny = 1; for (;;) { let ok = true; for (let k = 0; k < nz && ok; k++) for (let i = 0; i < nx && ok; i++) ok = free(x + i, y + ny, z + k); if (!ok) break; ny++; }
    for (let a = 0; a < ny; a++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) used.add(`${x + i},${y + a},${z + k}`);
    out.push([x, y, z, nx, ny, nz]);
  }
  return out;
}

/* What can be held, as lines { kind, a, b, r } between two points [x, y, z]. Parts placed end to end become one
   line, so nobody stops at a joint. Bars and poles run either way; a zip line runs from its high end to its low one. */
function holdLines(boxes) {
  const lines = [];
  for (const b of boxes) {
    const kind = HOLD[b.src]; if (!kind) continue;
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), p = [b.x, b.y, b.z];
    const [d, half] = kind === 'pole' ? [[0, 1, 0], b.h / 2] : kind === 'bar' ? [[c, 0, -s], b.w / 2] : [[-s * Math.cos(b.pitch), Math.sin(b.pitch), -c * Math.cos(b.pitch)], b.d / 2];
    lines.push({ kind, a: p.map((v, i) => v - d[i] * half), b: p.map((v, i) => v + d[i] * half), r: b.h < b.w || kind === 'zip' ? b.h / 2 : b.w / 2 });
  }
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.06;
  const dir = (l) => { const d = l.b.map((v, i) => v - l.a[i]), n = Math.hypot(...d); return d.map((v) => v / n); };
  const join = (l, m) => { // m carried on from l, in one straight line
    if (l.kind !== m.kind || Math.abs(l.r - m.r) > 0.001) return null;
    const u = dir(l), v = dir(m), k = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    if (Math.abs(k) < 0.999) return null;
    const [ma, mb] = k > 0 ? [m.a, m.b] : [m.b, m.a];
    return near(l.b, ma) ? { ...l, b: mb } : near(l.a, mb) ? { ...l, a: ma } : null;
  };
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const one = join(lines[i], lines[j]);
    if (one) { lines[i] = one; lines.splice(j, 1); j = i; }
  }
  return lines;
}

/* Furniture, baked by the BuildingModule into coloured primitives (its adapters/three/bakeFittings.js):
     parts  [shape, colour index, glow 0|1, x, y, z, qx, qy, qz, qw, ...dims]   b box w,h,d; c cylinder
            rTop,rBottom,h; s sphere r; t torus R,tube
     solids [x, y, z, w, h, d, yaw]   boxes to bump into
   Moved into the prefab's frame by `place` (x, z) -> [x, z], the ground offset and the turn `a` about y.
   Malformed rows are dropped, so a hand-edited file can't break the ward. */
const FIT_DIMS = { b: 3, c: 3, s: 1, t: 2 }, MAX_FITTINGS = 6000;
function parseFittings(f, place, y0, a) {
  const colors = Array.isArray(f?.colors) ? f.colors : [], num = (v) => v.every(Number.isFinite);
  const ay = Math.sin(a / 2), aw = Math.cos(a / 2), parts = [], solids = [], live = [], at = new Map(); // at: row in the file -> part
  const hex = (i) => (/^#[0-9a-f]{6}$/i.test(colors[i]) ? colors[i] : null);
  for (const [i, row] of (Array.isArray(f?.parts) ? f.parts : []).slice(0, MAX_FITTINGS).entries()) {
    if (!Array.isArray(row)) continue;
    const [shape, ci, glow, x, y, z, qx, qy, qz, qw, ...dims] = row;
    if (!Object.hasOwn(FIT_DIMS, shape) || dims.length !== FIT_DIMS[shape] || !num([x, y, z, qx, qy, qz, qw, ...dims]) || dims.some((d) => d < 0 || d > 50)) continue;
    const [px, pz] = place(x, z);
    at.set(i, parts.length);
    parts.push({
      shape, dims, glow: !!glow, color: hex(ci) || '#888888', x: px, y: y - y0, z: pz,
      q: [aw * qx + ay * qz, aw * qy + ay * qw, aw * qz - ay * qx, aw * qw - ay * qy], // the turn, then the part's own rotation
    });
  }
  for (const row of (Array.isArray(f?.solids) ? f.solids : []).slice(0, MAX_FITTINGS)) {
    if (!Array.isArray(row) || row.length !== 7 || !num(row) || row.slice(3, 6).some((d) => !(d > 0 && d < 50))) continue;
    const [px, pz] = place(row[0], row[2]);
    solids.push({ x: px, y: row[1] - y0, z: pz, w: row[3], h: row[4], d: row[5], yaw: row[6] + a });
  }
  // Parts that follow the power: on / off are colours, null hides the part in that state.
  for (const row of (Array.isArray(f?.live) ? f.live : []).slice(0, MAX_FITTINGS)) {
    if (!Array.isArray(row) || !at.has(row[0]) || !Number.isInteger(row[1])) continue;
    live.push({ part: at.get(row[0]), id: row[1], what: ['powered', 'closed', 'panel'][row[2]] || 'powered', on: hex(row[3]), off: hex(row[4]) });
  }
  return { parts, solids, live };
}

// The circuit table (BuildingModule PowerGrid.circuits(), run by powerRuntime.js), positions in the building's frame.
const POWER_KINDS = new Set(['source', 'solar', 'mains', 'battery', 'load', 'switch', 'button', 'breaker', 'junction']), MAX_DEVICES = 400;
function parsePower(t, place, y0, a) {
  const pos = (v) => (Number.isFinite(v) && v > 0 ? Math.min(v, 1e9) : 0), list = (v) => (Array.isArray(v) ? v.slice(0, MAX_DEVICES) : []);
  const devices = [], ids = new Set();
  for (const d of list(t?.devices)) {
    if (!d || !Number.isInteger(d.id) || ids.has(d.id) || !POWER_KINDS.has(d.kind) || ![d.pos?.x, d.pos?.y, d.pos?.z].every(Number.isFinite)) continue;
    const [x, z] = place(d.pos.x, d.pos.z), size = Array.isArray(d.size) && d.size.length === 3 && d.size.every((v) => v > 0 && v < 20) ? [...d.size] : [0.3, 0.3, 0.2];
    ids.add(d.id);
    devices.push({
      id: d.id, type: String(d.type).slice(0, 40), kind: d.kind, net: d.net, on: d.on !== false, light: d.light === true, door: d.door === true,
      watts: pos(d.watts), rating: pos(d.rating), rate: pos(d.rate), hold: Math.min(pos(d.hold) || 6, 600),
      pos: { x, y: d.pos.y - y0, z }, yaw: (Number.isFinite(d.yaw) ? d.yaw : 0) + a, mount: ['floor', 'ceiling'].includes(d.mount) ? d.mount : 'wall', size,
    });
  }
  if (!devices.length) return null;
  const controls = list(t.controls).filter((c) => ids.has(c?.id)).map((c) => ({ id: c.id, kind: c.kind, cuts: list(c.cuts).filter((i) => ids.has(i)) }));
  const nets = list(t.nets).filter((n) => n && Number.isInteger(n.id)).map((n) => ({ id: n.id, supply: pos(n.supply), demand: pos(n.demand) }));
  return { devices, controls, nets };
}

export function parseBuildingFile(json, { id = null } = {}) {
  const file = typeof json === 'string' ? JSON.parse(json) : json;
  const wrapped = file?.format === BUILDING_FORMAT;
  const world = wrapped ? file.world : file;
  if (!world || world.format !== 'build-world') throw new Error('not a building file or a BuildingModule save');
  if ((world.version ?? 0) > 3) throw new Error(`build-world version ${world.version} is newer than this reader (3)`);
  const C = world.cell ?? BM_CELL, thin = world.thin ?? 0.15, mats = world.mats || [];
  const matOf = (i) => MAT_MAP[mats[i]] || 'concrete';
  const boxes = []; // { x, y, z, w, h, d, yaw, pitch, mat } centre and size in metres
  // Cells, merged per material.
  const byMat = new Map();
  for (const [x, y, z, i] of world.cells || []) { const m = matOf(i); if (!byMat.has(m)) byMat.set(m, new Set()); byMat.get(m).add(`${x},${y},${z}`); }
  for (const [m, set] of byMat) for (const [x, y, z, nx, ny, nz] of mergeCells(set))
    boxes.push({ x: (x + nx / 2) * C, y: (y + ny / 2) * C, z: (z + nz / 2) * C, w: nx * C, h: ny * C, d: nz * C, yaw: 0, pitch: 0, mat: m, src: 'cell' });
  // Edge walls: axis 0 lies along x at z = z*C, axis 1 along z at x = x*C. Merge runs along the wall, then up.
  const wallSets = new Map();
  for (const [x, y, z, a, i] of world.walls || []) {
    const key = `${a}|${matOf(i)}`;
    if (!wallSets.has(key)) wallSets.set(key, new Set());
    // Re-use the cell merger with the wall's thin axis flattened to one unit.
    wallSets.get(key).add(a === 0 ? `${x},${y},${z}` : `${z},${y},${x}`);
  }
  for (const [key, set] of wallSets) {
    const [a, m] = key.split('|');
    for (const [u, y, v, nu, ny, nv] of mergeCells(set)) {
      for (let k = 0; k < nv; k++) { // each wall line separately (nv > 1 would be parallel walls, not a slab)
        const along = (u + nu / 2) * C, line = (v + k) * C;
        boxes.push(a === '0'
          ? { x: along, y: (y + ny / 2) * C, z: line, w: nu * C, h: ny * C, d: thin, yaw: 0, pitch: 0, mat: m, src: 'wall' }
          : { x: line, y: (y + ny / 2) * C, z: along, w: thin, h: ny * C, d: nu * C, yaw: 0, pitch: 0, mat: m, src: 'wall' });
      }
    }
  }
  // Pieces: oriented boxes (centre = piece position).
  for (const [, defId, i, x, y, z, yaw, , , extras] of world.pieces || []) {
    const usual = PIECE_SIZE[defId]; if (!usual) continue;
    // A piece stretched in Artheria: Architect says its own size.
    const own = extras?.size, stretched = !usual.cable && Array.isArray(own) && own.length === 3 && own.every((v) => v > 0 && v <= 50);
    const sz = stretched && Array.isArray(usual) ? own : usual;
    if (Array.isArray(sz)) boxes.push({ x, y, z, w: sz[0], h: sz[1], d: sz[2], yaw: yaw || 0, pitch: 0, mat: matOf(i), src: defId, ...(ROUND[defId] ? { round: ROUND[defId] } : {}) });
    else if (sz.cable) boxes.push({ x, y, z, w: 0.04, h: 0.04, d: Math.hypot(sz.run, sz.rise), yaw: yaw || 0, pitch: -Math.atan2(sz.rise, sz.run), mat: 'metal', src: defId, cable: true });
    else boxes.push({ x, y, z, w: stretched ? own[0] : 2, h: 0.2, d: Math.hypot(sz.run, sz.rise), yaw: yaw || 0, pitch: -Math.atan2(sz.rise, sz.run), mat: matOf(i), src: defId, stairs: defId === 'stairs' });
  }
  if (!boxes.length) throw new Error('the building file has no cells, walls or pieces');

  // Bounds (rotated boxes by their horizontal extent), then centre the footprint and put the ground at 0.
  let X0 = Infinity, X1 = -Infinity, Y0 = Infinity, Y1 = -Infinity, Z0 = Infinity, Z1 = -Infinity;
  for (const b of boxes) {
    const c = Math.abs(Math.cos(b.yaw)), s = Math.abs(Math.sin(b.yaw)), hd = b.pitch ? (b.d / 2) * Math.cos(b.pitch) : b.d / 2;
    const hy = b.pitch ? (b.d / 2) * Math.abs(Math.sin(b.pitch)) + b.h / 2 : b.h / 2;
    const ex = (b.w / 2) * c + hd * s, ez = (b.w / 2) * s + hd * c;
    X0 = Math.min(X0, b.x - ex); X1 = Math.max(X1, b.x + ex); Z0 = Math.min(Z0, b.z - ez); Z1 = Math.max(Z1, b.z + ez);
    Y0 = Math.min(Y0, b.y - hy); Y1 = Math.max(Y1, b.y + hy);
  }
  const ox = (X0 + X1) / 2, oz = (Z0 + Z1) / 2;
  // Turn the door side to -z.
  const fy = FRONT_YAW[(wrapped && file.front) || '-z'] ?? 0, cf = Math.cos(-fy), sf = Math.sin(-fy);
  const rot = (x, z) => [cf * x + sf * z, -sf * x + cf * z];
  for (const b of boxes) { const [x, z] = rot(b.x - ox, b.z - oz); b.x = x; b.z = z; b.y -= Y0; b.yaw -= fy; }
  const markers = (world.markers || []).map((m) => { const [x, z] = rot(m.x - ox, m.z - oz); return { ...m, x, z, y: (m.y ?? 0) - Y0 }; });
  const sw = fy % Math.PI ? Z1 - Z0 : X1 - X0, sd = fy % Math.PI ? X1 - X0 : Z1 - Z0;
  const height = Y1 - Y0;
  const holds = holdLines(boxes);
  const fittings = wrapped && file.fittings ? parseFittings(file.fittings, (x, z) => rot(x - ox, z - oz), Y0, -fy) : null;
  // Loot marks go to open floor. A file with its own furniture keeps them where its designer put them (on a chest, a table).
  const marks = fittings ? markers : openMarks(markers, boxes.filter((b) => !b.cable), floorLevels(boxes));
  const power = wrapped && file.power ? parsePower(file.power, (x, z) => rot(x - ox, z - oz), Y0, -fy) : null;
  return {
    id: id ?? (wrapped && file.name) ?? 'building',
    name: (wrapped && file.name) || id || 'building',
    districts: (wrapped && file.districts) || null,
    weight: (wrapped && file.weight) || 1,
    vines: wrapped && Number.isFinite(file.vines) ? Math.max(0, Math.min(2, file.vines)) : 1,
    w: sw, d: sd, h: height,
    tw: Math.max(1, Math.ceil((sw + 0.85) / TILE)), td: Math.max(1, Math.ceil((sd + 0.85) / TILE)), // tiles, keeping most of the 0.5 m inset each side
    floors: Math.max(1, Math.round((height - 1) / 3)), // 3 m storeys, less a parapet
    boxes: boxes.filter((b) => !b.cable), holds, markers: marks, lamp: doorLamp({ boxes, markers: marks }), ...(fittings ? { fittings } : {}), ...(power ? { power } : {}),
    counts: { cells: world.cells?.length || 0, walls: world.walls?.length || 0, pieces: world.pieces?.length || 0, decor: world.decor?.length || 0 },
  };
}

/* Wrap a BuildWorld save as a building file (what an "Export building" button would write). */
export function wrapBuildWorld(world, { name, districts = null, front = '-z', weight = 1, vines = null } = {}) {
  const w = { ...world }; delete w.terrain;
  return { format: BUILDING_FORMAT, version: 1, name, ...(districts ? { districts } : {}), front, weight, ...(vines !== null ? { vines } : {}), world: w };
}

/* Pick a prefab for a slot of tw x td tiles in a district (weighted, seeded). The slot's frontage runs
   along tw. Returns null when nothing fits. */
export function choosePrefab(pool, { district, tw, td, r }) {
  const fit = pool.filter((p) => (!p.districts || p.districts.includes(district)) && p.tw <= tw && p.td <= td);
  if (!fit.length) return null;
  const total = fit.reduce((a, p) => a + p.weight, 0);
  let x = r() * total;
  for (const p of fit) { x -= p.weight; if (x <= 0) return p; }
  return fit[fit.length - 1];
}

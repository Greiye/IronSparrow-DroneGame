/* CC0 props, furniture, vehicles and war assets -> src/assets/cc0Models.js.

   Sources (all CC0 1.0, checked against each author's own page or licence file; too big to keep here):
     git clone https://github.com/KayKit-Game-Assets/KayKit-Furniture-Bits-1.0      @ 96d5930a   Kay Lousberg
     git clone https://github.com/KayKit-Game-Assets/KayKit-Restaurant-Bits-1.0     @ 153c8a75   Kay Lousberg
     git clone https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0  @ b0ca9bd9   Kay Lousberg
     git clone https://github.com/chibifire-stages/quaternius-stage                 @ ed5dc51b   Quaternius (USD copies)
   Run: node tools/convert-cc0.mjs <folder holding those four clones>

   Each model is turned so its front faces -z, scaled to metres, centred on x/z and stood on y = 0, cut to
   a triangle budget (meshoptimizer), then repainted: the packs are bright and toy-like, so colours lose
   saturation, dark tones lift less, and rust, soot and dust are painted on per triangle. No textures: one
   flat colour a triangle, drawn with the game's flat-shaded vertex-colour look (src/world/cc0.js). */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { readUsda, readGltf } from './cc0/readers.mjs';

const SRC = process.argv[2];
if (!SRC) { console.error('usage: node tools/convert-cc0.mjs <folder with the source clones>'); process.exit(2); }
const DIR = {
  F: 'KayKit-Furniture-Bits-1.0/addons/kaykit_furniture_bits/Assets/gltf', R: 'KayKit-Restaurant-Bits-1.0/addons/kaykit_restaurant_bits/Assets/gltf',
  D: 'KayKit-Dungeon-Remastered-1.0/addons/kaykit_dungeon_remastered/Assets/gltf',
  Z: 'quaternius-stage/models/ZombieApocalypseKit', T: 'quaternius-stage/models/ToonShooterGameKit', K: 'quaternius-stage/models/AnimatedTanks',
};

/* name: [pack, file, options]
     size  [w, h, d] metres to fit after turning, null = keep the aspect of the others (one number at least)
     turn  quarter turns about y, flip = a half turn; tris = budget; mono = weld across colours (one-colour models tear less); paint = preset below, sat = extra saturation multiplier */
const FURN = 0.6; // KayKit furniture is chunky: 1 unit is about 0.6 m on a 1.7 m person
const M = {
  // furniture (backs to +z, front to -z)
  couch: ['F', 'couch', { flip: 1, k: FURN * 1.1, paint: 'cloth' }], armchair: ['F', 'armchair', { flip: 1, k: FURN, paint: 'cloth' }],
  bedSingle: ['F', 'bed_single_A', { flip: 1, k: 0.68, paint: 'cloth' }], bedDouble: ['F', 'bed_double_A', { flip: 1, k: 0.68, paint: 'cloth' }], cot: ['D', 'bed_floor.gltf', { flip: 1, k: 0.68, paint: 'cloth' }],
  tableM: ['F', 'table_medium', { k: 0.68, paint: 'wood' }], tableL: ['F', 'table_medium_long', { k: 0.68, paint: 'wood' }], tableLow: ['F', 'table_low', { k: FURN, paint: 'wood' }], tableSmall: ['F', 'table_small', { k: 0.6, paint: 'wood' }],
  tableBroken: ['D', 'table_medium_broken.gltf', { k: 0.68, paint: 'wood' }],
  chair: ['F', 'chair_A_wood', { flip: 1, k: 0.72, tris: 200, paint: 'wood' }], stool: ['F', 'chair_stool_wood', { k: 0.72, tris: 120, paint: 'wood' }],
  cabinet: ['F', 'cabinet_medium', { flip: 1, k: 0.8, tris: 240, paint: 'wood' }], cabinetSmall: ['F', 'cabinet_small', { flip: 1, k: 0.75, tris: 200, paint: 'wood' }], shelves: ['D', 'shelves.gltf', { flip: 1, k: 0.9, paint: 'wood' }],
  lampStanding: ['F', 'lamp_standing', { k: 0.68, tris: 160, paint: 'cloth' }], rug: ['F', 'rug_rectangle_stripes_A', { sat: 0.5, k: 0.75, paint: 'cloth' }], books: ['F', 'book_set', { k: 0.55, tris: 90, paint: 'cloth' }],
  counter: ['R', 'kitchencounter_straight_A', { flip: 1, k: 0.6, size: [null, 0.92, 0.7], paint: 'metal' }], counterSink: ['R', 'kitchencounter_sink', { flip: 1, k: 0.6, size: [null, 1.3, 0.7], tris: 260, paint: 'metal' }],
  stove: ['R', 'stove_single', { flip: 1, k: 0.5, size: [0.8, 1.0, 0.75], tris: 260, paint: 'metal' }], fridge: ['R', 'fridge_B', { sat: 0.6, flip: 1, k: 0.5, size: [0.95, 1.9, 0.8], tris: 240, paint: 'metal' }],
  // stores and street props
  boxA: ['T', 'S_CardboardBoxes_1', { size: [null, null, 0.6], paint: 'card' }], boxStack: ['T', 'S_CardboardBoxes_4', { size: [null, 1.3, null], tris: 260, paint: 'card' }],
  crate: ['T', 'S_Crate', { size: [0.9, 0.9, 0.9], paint: 'wood' }], barrel: ['Z', 'S_Barrel', { size: [0.6, 0.9, 0.6], tris: 180, paint: 'steel' }], barrelSpilled: ['T', 'S_ExplodingBarrelSpilled', { sat: 0.7, size: [null, 0.62, null], tris: 200, paint: 'steel' }],
  dumpster: ['T', 'S_TrashContainer', { size: [1.8, 1.2, 1.0], paint: 'steel' }], cone: ['T', 'S_TrafficCone', { size: [0.44, 0.6, 0.44], tris: 90, paint: 'steel' }],
  trashBag: ['Z', 'S_TrashBag_1', { k: 1.1, tris: 110, paint: 'steel' }], tires: ['T', 'S_DebrisTires', { mono: 1, size: [1.7, null, null], tris: 420, paint: 'steel' }], wheels: ['Z', 'S_WheelsStack', { k: 1, tris: 260, paint: 'steel' }],
  pallet: ['T', 'S_Pallet', { size: [1.4, null, 1.0], paint: 'wood' }], palletBroken: ['T', 'S_PalletBroken', { size: [1.4, null, 1.2], paint: 'wood' }], hydrant: ['Z', 'S_FireHydrant', { k: 1, tris: 180, paint: 'steel' }],
  gasTank: ['T', 'S_GasTank', { sat: 0.55, k: 0.9, tris: 420, paint: 'steel' }], gasCan: ['T', 'S_GasCan', { size: [null, 0.5, null], tris: 120, paint: 'steel' }], pipes: ['T', 'S_Pipes', { turn: 1, size: [4, 1, 1], tris: 420, paint: 'steel' }],
  waterTank: ['T', 'S_WaterTankFloor', { k: 1, tris: 320, paint: 'steel' }],
  // war assets
  sacks: ['T', 'S_SackTrench', { size: [2.6, 1.0, 0.7], tris: 620, paint: 'sand' }], sacksSmall: ['T', 'S_SackTrenchSmall', { size: [1.9, 0.95, 0.6], tris: 380, paint: 'sand' }],
  jersey: ['Z', 'S_TrafficBarrier_2', { size: [2.4, 0.9, 0.66], tris: 160, paint: 'stone' }], barrierLow: ['T', 'S_BarrierSingle', { size: [2.4, 0.85, 0.62], tris: 160, paint: 'stone' }],
  barrierWall: ['T', 'S_BarrierLarge', { size: [3.8, 3.1, 0.8], tris: 640, paint: 'stone' }], barrierHeap: ['T', 'S_BarrierTrash', { size: [4.4, 2.5, 1.5], tris: 1500, paint: 'steel' }],
  containerA: ['Z', 'S_ContainerRed', { turn: 1, size: [2.44, 2.6, 6.06], tris: 360, paint: 'steel' }], containerB: ['Z', 'S_ContainerGreen', { turn: 1, size: [2.44, 2.6, 6.06], tris: 360, paint: 'steel' }],
  tankHeavy: ['K', 'SK_Tank', { flip: 1, turn: 1, size: [null, null, 7.2], tris: 1300, paint: 'war' }], tankLight: ['K', 'SK_Tank2', { flip: 1, turn: 1, size: [null, null, 6.6], tris: 1300, paint: 'war' }],
  tankMini: ['T', 'S_Tank', { sat: 0.6, flip: 1, size: [2.3, 2.0, 2.5], tris: 700, paint: 'war' }],
  // vehicles (bonnet to -z)
  carBurnt: ['T', 'S_DebrisBrokenCar', { size: [null, null, 4.4], tris: 900, paint: 'burnt' }],
  pickup: ['Z', 'S_VehiclePickup', { flip: 1, size: [null, null, 4.7], tris: 1200, paint: 'car' }], pickupArmored: ['Z', 'S_VehiclePickupArmored', { flip: 1, size: [null, null, 4.9], tris: 1500, paint: 'car' }],
  sports: ['Z', 'S_VehicleSports', { sat: 0.3, flip: 1, size: [null, null, 4.6], tris: 1200, paint: 'car' }], truck: ['Z', 'S_VehicleTruck', { sat: 0.5, flip: 1, size: [null, null, 5.2], tris: 1300, paint: 'car' }], truckArmored: ['Z', 'S_VehicleTruckArmored', { sat: 0.5, flip: 1, size: [null, null, 5.4], tris: 1600, paint: 'car' }],
};
// Drivable car: the armoured pickup again, body and one wheel apart (src/game/vehicles.js spins the wheels).
const SPLIT = { driveBody: ['pickupArmored', /Pickup_Armored/], driveWheel: ['pickupArmored', /FrontWheel_L/] };

/* paint presets: sat / light multipliers, a tint to lean toward, and wear: how much of the surface rusts or
   chars, how much dust settles on upward faces, how dark the foot is. */
const PAINT = {
  cloth: { sat: 0.42, light: 0.7, tint: '#6e5f4c', lean: 0.18, wear: 0.05, wearCol: '#4a4034', dust: 0.12, foot: 0.12 },
  wood: { sat: 0.65, light: 0.62, tint: '#6b4f33', lean: 0.35, wear: 0.1, wearCol: '#3d2d1f', dust: 0.12, foot: 0.12 },
  metal: { sat: 0.45, light: 0.68, tint: '#77786f', lean: 0.2, wear: 0.12, wearCol: '#6b4328', dust: 0.1, foot: 0.15 },
  card: { sat: 0.7, light: 0.72, tint: '#8a6f4a', lean: 0.3, wear: 0.06, wearCol: '#5c4830', dust: 0.1, foot: 0.12 },
  steel: { sat: 0.55, light: 0.72, tint: '#5a5f5e', lean: 0.15, wear: 0.16, wearCol: '#6e3d20', dust: 0.12, foot: 0.22 },
  stone: { sat: 0.4, light: 0.82, tint: '#8a8780', lean: 0.45, wear: 0.12, wearCol: '#5d5a52', dust: 0.15, foot: 0.22 },
  sand: { sat: 0.7, light: 0.95, tint: '#a08c62', lean: 0.4, wear: 0.12, wearCol: '#75653f', dust: 0.1, foot: 0.25 },
  war: { sat: 0.3, light: 0.8, tint: '#585c42', lean: 0.55, wear: 0.14, wearCol: '#63361d', dust: 0.2, foot: 0.3 },
  car: { sat: 0.65, light: 0.8, tint: '#6d675a', lean: 0.18, wear: 0.12, wearCol: '#6b391d', dust: 0.18, foot: 0.3 },
  burnt: { sat: 0.35, light: 0.6, tint: '#3a2c22', lean: 0.45, wear: 0.3, wearCol: '#6a3417', dust: 0.12, foot: 0.3 },
};
const noise = (x, y, z) => { const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return n - Math.floor(n); };
const blob = (x, y, z, s) => { // smooth value noise, so rust comes in patches
  const f = [x, y, z].map((v) => v * s), i = f.map(Math.floor), t = f.map((v, k) => { const u = v - i[k]; return u * u * (3 - 2 * u); }); let o = 0;
  for (let c = 0; c < 8; c++) { const d = [c & 1, (c >> 1) & 1, c >> 2]; o += noise(i[0] + d[0], i[1] + d[1], i[2] + d[2]) * d.reduce((a, q, k) => a * (q ? t[k] : 1 - t[k]), 1); }
  return o;
};
function paint(rgb, name, c, n, h, edge, sat = 1) {
  const p = PAINT[name], col = new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace), q = {};
  col.getHSL(q, THREE.SRGBColorSpace); col.setHSL(q.h, q.s * p.sat * sat, Math.min(0.72, q.l * p.light + 0.03), THREE.SRGBColorSpace);
  const mix = (hex, k) => col.lerp(new THREE.Color(hex), k);
  mix(p.tint, p.lean);
  const r = blob(c[0] + 7, c[1] + 3, c[2] + 11, 2.2) * 0.75 + noise(...c.map((v) => Math.round(v * 40))) * 0.25;
  if (r > 1 - p.wear * 2.2) mix(p.wearCol, 0.7 * Math.min(1, 0.3 / edge) ** 2); // a big triangle rusts faintly, or a flat panel would look like camouflage
  if (n[1] > 0.6) mix('#a8946c', p.dust);
  col.multiplyScalar(1 - p.foot * Math.max(0, 1 - c[1] / Math.min(0.7, h * 0.6)));
  return col.toArray();
}

const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const flat = (parts) => ({ tris: parts.flatMap((p) => p.tris), cols: parts.flatMap((p) => p.cols) });
const boundsOf = (t) => { const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]; for (let i = 0; i < t.length; i++) { a[i % 3] = Math.min(a[i % 3], t[i]); b[i % 3] = Math.max(b[i % 3], t[i]); } return [a, b]; };

// The pack's placement: a matrix from source units to the game's, from the whole model.
function placement(tris, o) {
  const turn = new THREE.Matrix4().makeRotationY((o.turn || 0) * Math.PI / 2 + (o.flip ? Math.PI : 0)), v = new THREE.Vector3(), t = [];
  for (let i = 0; i < tris.length; i += 3) { v.fromArray(tris, i).applyMatrix4(turn); t.push(v.x, v.y, v.z); }
  const [a, b] = boundsOf(t), dim = b.map((q, i) => q - a[i]), want = o.size || [null, null, null];
  const ref = want.findIndex((q) => q), k = o.k ?? want[ref] / dim[ref], s = want.map((q, i) => (q ? q / dim[i] : k));
  return new THREE.Matrix4().makeScale(...s).multiply(new THREE.Matrix4().makeTranslation(-(a[0] + b[0]) / 2, -a[1], -(a[2] + b[2]) / 2)).multiply(turn);
}

function bake(src, o, W, centre = null) {
  const v = new THREE.Vector3(), T = [];
  for (let i = 0; i < src.tris.length; i += 3) { v.fromArray(src.tris, i).applyMatrix4(W); T.push(v.x, v.y, v.z); }
  // Weld by position and source colour, so the simplifier keeps the edges between colours.
  const map = new Map(), P = [], C = [], idx = [];
  for (let i = 0; i < T.length / 3; i++) {
    const c = src.cols[Math.floor(i / 3)].map((q) => Math.round(q * 14) / 14), k = o.mono ? `${T.slice(i * 3, i * 3 + 3).map((q) => Math.round(q * 1000))}` : `${T.slice(i * 3, i * 3 + 3).map((q) => Math.round(q * 2000))}|${c.map((q) => Math.round(q * 255))}`;
    if (!map.has(k)) { map.set(k, P.length / 3); P.push(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]); C.push(c); }
    idx.push(map.get(k));
  }
  let I = Uint32Array.from(idx);
  if (o.tris && I.length / 3 > o.tris) for (const err of [0.02, 0.05, 0.12, 0.3]) {
    I = o.loose ? MeshoptSimplifier.simplifySloppy(Uint32Array.from(idx), Float32Array.from(P), 3, null, o.tris * 3, err)[0] : MeshoptSimplifier.simplify(Uint32Array.from(idx), Float32Array.from(P), 3, o.tris * 3, err)[0];
    if (I.length / 3 <= o.tris * 1.15) break;
  }
  if (centre) for (let i = 0; i < P.length; i++) P[i] -= centre[i % 3];
  const [lo, hi] = boundsOf(P), H = hi[1] - lo[1], used = new Map(), Q = [], ind = [], rgb = [];
  const R = Math.max(...lo.map(Math.abs), ...hi.map(Math.abs)) * 1.001, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < I.length; t += 3) {
    a.fromArray(P, I[t] * 3); b.fromArray(P, I[t + 1] * 3); c.fromArray(P, I[t + 2] * 3);
    const mid = [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3 - lo[1], (a.z + b.z + c.z) / 3], n = b.clone().sub(a).cross(c.clone().sub(a));
    if (n.length() < 1e-9) continue;
    rgb.push(...paint(C[I[t]], o.paint, mid, n.normalize().toArray(), H, Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)), o.sat).map((q) => Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, q))))));
    for (const q of [a, b, c]) {
      const e = q.toArray().map((w) => Math.round((w / R) * 32767)), k = e.join();
      if (!used.has(k)) { used.set(k, Q.length / 3); Q.push(...e); }
      ind.push(used.get(k));
    }
  }
  return { size: hi.map((q, i) => +(q - lo[i]).toFixed(3)), R: +R.toFixed(4), t: ind.length / 3, p: b64(Int16Array.from(Q)), i: b64(Uint16Array.from(ind)), c: b64(Uint8Array.from(rgb)) };
}

await MeshoptSimplifier.ready;
const load = ([pack, file]) => {
  const base = path.join(SRC, DIR[pack], file), f = ['.usda', '.glb', '.gltf'].map((e) => base + e).find((q) => fs.existsSync(q));
  return f.endsWith('.usda') ? readUsda(f) : readGltf(f);
};
const out = {}; let total = 0;
for (const [name, def] of Object.entries(M)) {
  const o = def[2], src = flat(load(def));
  out[name] = bake(src, o, placement(src.tris, o)); total += out[name].t;
  // A far version for anything heavy: a third of the triangles or fewer, welded across colours.
  if (out[name].t > 300) { const l = bake(src, { ...o, mono: 1, tris: Math.round(out[name].t / 3), loose: 1 }, placement(src.tris, o)); out[name].far = { R: l.R, t: l.t, p: l.p, i: l.i, c: l.c }; total += l.t; }
  console.log(name.padEnd(14), String(src.cols.length).padStart(6), '->', String(out[name].t).padStart(5), out[name].far ? `(far ${out[name].far.t})` : '', out[name].size.join(' x '));
}
for (const [name, [from, re]] of Object.entries(SPLIT)) {
  const def = M[from], parts = load(def), W = placement(flat(parts).tris, def[2]), src = flat(parts.filter((p) => re.test(p.name)));
  let centre = null;
  if (/Wheel/.test(name)) { const v = new THREE.Vector3(), t = []; for (let i = 0; i < src.tris.length; i += 3) { v.fromArray(src.tris, i).applyMatrix4(W); t.push(v.x, v.y, v.z); } const [a, b] = boundsOf(t); centre = a.map((q, i) => (q + b[i]) / 2); }
  out[name] = { ...bake(src, { ...def[2], tris: centre ? 240 : 1400 }, W, centre), ...(centre ? { at: centre.map((q) => +q.toFixed(3)) } : {}) }; total += out[name].t;
  console.log(name, out[name].t, out[name].size.join(' x '), out[name].at || '');
}
const js = `// Generated by tools/convert-cc0.mjs from CC0 packs by Quaternius and Kay Lousberg (KayKit). Do not edit.\nexport default ${JSON.stringify(out)};\n`;
fs.writeFileSync('src/assets/cc0Models.js', js);
console.log(`${Object.keys(out).length} models, ${total} triangles, ${(js.length / 1024).toFixed(0)} KB`);

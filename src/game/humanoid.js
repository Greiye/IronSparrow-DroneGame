/* Humanoid models (terminator endoskeletons and human soldiers). Pieces are merged per joint and
   material so a whole figure is ~20 meshes, which lets terminators be drawn with GPU instancing. */
import * as THREE from 'three';
import { applyPose } from './poses.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildFalconer } from './falconer.js';
import { soldierGeo, soldierJoint, soldierMaterial, pickSoldierModel, robotGeo, robotJoint, koriGeo, koriJoint, koriInverse, koriMaterial, KORI_JOINTS } from './models.js';

const std = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
export const HMATS = {
  chrome: std('#ffffff', 1, 0.3),
  dark: std('#2a2d33', 0.8, 0.45),
  eye: std('#ff1a1a', 0, 0.5, { emissive: '#ff0000', emissiveIntensity: 4 }),
  gold: std('#d4af37', 1, 0.25),
  fabric: std('#4b5a3a', 0, 0.9),
  vest: std('#353b2c', 0.05, 0.85),
  skin: std('#c99a7a', 0, 0.7),
  helmet: std('#3d4a33', 0.1, 0.7),
  boot: std('#1b1b1b', 0.1, 0.8),
  gun: std('#1f2125', 0.7, 0.4),
  glass: std('#0b1218', 0.6, 0.15),
};
export const HEAT = { chrome: 0.82, dark: 0.85, eye: 1, gold: 0.82, fabric: 0.75, vest: 0.7, skin: 0.95, helmet: 0.7, boot: 0.6, gun: 0.5, glass: 0.6 };

const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const C = (r, h, s = 8) => new THREE.CylinderGeometry(r, r, h, s);
const S = (r) => new THREE.SphereGeometry(r, 8, 6);

const STYLES = {
  terminator: { bulk: 1, body: 'chrome', joint: 'dark', limb: 0.045, torso: [0.46, 0.36, 0.24], shoulder: 0.3, ribs: true },
  runner: { bulk: 0.86, body: 'chrome', joint: 'dark', limb: 0.036, torso: [0.4, 0.32, 0.2], shoulder: 0.27, ribs: true, claws: true },
  heavy: { bulk: 1.28, body: 'chrome', joint: 'dark', limb: 0.06, torso: [0.58, 0.44, 0.32], shoulder: 0.36, ribs: true, plates: true },
  sniper: { bulk: 0.94, body: 'chrome', joint: 'dark', limb: 0.042, torso: [0.44, 0.36, 0.22], shoulder: 0.29, ribs: true, monocle: true },
  commander: { bulk: 1.2, body: 'chrome', joint: 'gold', limb: 0.055, torso: [0.56, 0.42, 0.3], shoulder: 0.35, ribs: true, plates: true, cannons: true },
  soldier: { body: 'fabric', joint: 'fabric', limb: 0.065, torso: [0.42, 0.42, 0.24], shoulder: 0.27, soldier: true },
};

// Human soldiers wear one of two models (models.js SOLDIER_MODELS): the rebel (CC0 "Modern Rebel
// Soldier") or the trooper (tools/make-trooper.py, an original camo soldier). Both are baked onto the
// same pivot skeleton as the procedural figures so poseHumanoid drives them all. opts.kit picks the
// colours, opts.model the model (picked at random when not given).
function buildSoldier(opts) {
  const model = opts.model || pickSoldierModel();
  const mat = soldierMaterial(opts.kit || 'rifle', opts.jitter || 0, model);
  const root = new THREE.Group(), parts = [];
  const piv = (name, parent) => {
    const g = new THREE.Group(); g.position.fromArray(soldierJoint(name, model)); parent.add(g);
    const mesh = new THREE.Mesh(soldierGeo(name, model), mat);
    mesh.castShadow = true; mesh.userData.heat = HEAT.fabric; mesh.userData.matKey = 'fabric'; mesh.userData.keepGeometry = true; // shared soldierGeo
    g.add(mesh); parts.push({ mesh, pivot: g, mat: 'fabric' });
    return g;
  };
  const pelvis = piv('pelvis', root), chest = piv('chest', pelvis), head = piv('head', chest);
  const arms = [], legs = [];
  for (const [side, t] of [[1, 'r'], [-1, 'l']]) {
    const sh = piv('sh' + t, chest), el = piv('el' + t, sh);
    const hip = piv('hip' + t, pelvis), kn = piv('kn' + t, hip);
    arms.push({ sh, el, side }); legs.push({ hip, kn, side });
  }
  return { root, pelvis, chest, head, arms, legs, parts, hand: arms[0].el, soldier: true, model };
}

// KORI (tools/make-kori.py): one skinned mesh whose bones are the same pivots poseHumanoid drives on
// every figure, plus an ankle (ft) per leg, so the body bends at the joints instead of moving as rigid
// pieces. The player's operator wears it. The geometry is shared; each figure owns its skeleton (freed
// by core/dispose.js freeSkins).
function buildKori() {
  const root = new THREE.Group(), pivots = {};
  const piv = (name, parent) => { const g = new THREE.Bone(); g.name = name; g.position.fromArray(koriJoint(name)); parent.add(g); return (pivots[name] = g); };
  const pelvis = piv('pelvis', root), chest = piv('chest', pelvis), head = piv('head', chest);
  const arms = [], legs = [];
  for (const [side, t] of [[1, 'r'], [-1, 'l']]) {
    const sh = piv('sh' + t, chest), el = piv('el' + t, sh);
    const hip = piv('hip' + t, pelvis), kn = piv('kn' + t, hip), ft = piv('ft' + t, kn);
    arms.push({ sh, el, side }); legs.push({ hip, kn, ft, side });
  }
  const mesh = new THREE.SkinnedMesh(koriGeo(), koriMaterial());
  mesh.bind(new THREE.Skeleton(KORI_JOINTS.map((n) => pivots[n]), KORI_JOINTS.map(koriInverse)), new THREE.Matrix4());
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.6); // holds every pose, so culling needs no per-frame bounds
  mesh.castShadow = true; mesh.userData.heat = HEAT.fabric; mesh.userData.matKey = 'fabric'; mesh.userData.keepGeometry = true; // shared koriGeo
  root.add(mesh);
  return { root, pelvis, chest, head, arms, legs, parts: [{ mesh, pivot: pelvis, mat: 'fabric' }], hand: arms[0].el, soldier: true, kori: true };
}

/* First person with the hands on something: the arms alone, so you see what you hold but not the inside of
   your head. Figures made of separate pieces show those of the arm; KORI is one skin, so each arm gets a mesh
   of its own triangles on the same skeleton. free: the right hand holds the hand-bow (the view model's). */
const armGeos = {};
function koriArmGeo(t) {
  if (armGeos[t]) return armGeos[t];
  const g = koriGeo(), si = g.attributes.skinIndex, sw = g.attributes.skinWeight, own = new Set([`sh${t}`, `el${t}`].map((n) => KORI_JOINTS.indexOf(n))), keep = [];
  const mine = (v) => { let k = 0; for (let j = 0; j < 4; j++) if (own.has(si.getComponent(v, j))) k += sw.getComponent(v, j); return k > 0.5; };
  const n = g.index ? g.index.count : g.attributes.position.count;
  for (let i = 0; i < n; i += 3) { const f = [0, 1, 2].map((j) => (g.index ? g.index.getX(i + j) : i + j)); if (f.every(mine)) keep.push(...f); }
  const out = new THREE.BufferGeometry();
  for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
  out.setIndex(keep);
  return (armGeos[t] = out);
}
export function showArms(h, on, free = false) {
  if (!h.kori) { if (on) for (const a of h.arms) if (!free || a.side < 0) a.sh.traverse((o) => o.layers.set(0)); return; }
  if (!h.fpArms) {
    if (!on) return;
    const body = h.parts[0].mesh;
    h.fpArms = h.arms.map((a) => {
      const m = new THREE.SkinnedMesh(koriArmGeo(a.side > 0 ? 'r' : 'l'), body.material);
      m.bind(body.skeleton, body.bindMatrix); m.frustumCulled = false; m.userData.keepGeometry = true; m.userData.heat = body.userData.heat;
      h.root.add(m); return m;
    });
  }
  h.fpArms.forEach((m, i) => { m.visible = on && (!free || h.arms[i].side < 0); m.layers.set(0); });
}

// Merge the per-pivot piece lists into one mesh per pivot and material.
function finish(pieces) {
  const parts = [];
  for (const [pivot, mats] of pieces) {
    for (const [mat, geos] of mats) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), HMATS[mat]);
      mesh.castShadow = true;
      mesh.userData.heat = HEAT[mat];
      mesh.userData.matKey = mat;
      pivot.add(mesh);
      parts.push({ mesh, pivot, mat });
      geos.forEach((g) => g.dispose());
    }
  }
  return parts;
}
function piecer() {
  const pieces = new Map(); // pivot -> Map(mat -> geos[])
  const add = (pivot, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const g = geo.clone();
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z);
    if (!pieces.has(pivot)) pieces.set(pivot, new Map());
    const m = pieces.get(pivot);
    if (!m.has(mat)) m.set(mat, []);
    m.get(mat).push(g);
  };
  return { pieces, add };
}

// Machines use the rigged low-poly base mesh (assets-src/models/robot-basemesh.blend, CC0) baked onto
// the pivot skeleton by tools/cut-robot.py, widened per style (bulk) and dressed with dark joint caps,
// glowing eyes and each style's extras (plates, cannons, claws, monocle).
function buildRobot(st) {
  const root = new THREE.Group();
  const { pieces, add } = piecer();
  const k = st.bulk || 1;
  const body = (pivot, name) => { const g = robotGeo(name).clone(); g.scale(k, 1, k); add(pivot, g, st.body, 0, 0, 0); g.dispose(); };
  const piv = (name, parent) => {
    const g = new THREE.Group(); const [x, y, z] = robotJoint(name); g.position.set(x * k, y, z * k); parent.add(g);
    body(g, name); return g;
  };
  const pelvis = piv('pelvis', root), chest = piv('chest', pelvis), head = piv('head', chest);
  const J = st.joint;
  // Chest: sternum plate and rib slats over the front, neck rod.
  add(chest, B(0.16, 0.1, 0.04), J, 0, 0.21, -0.098 * k);
  if (st.ribs) for (let i = 0; i < 3; i++) add(chest, B(0.24 * k, 0.018, 0.03), J, 0, 0.03 + i * 0.045, -0.09 * k);
  add(head, C(0.035, 0.08), J, 0, 0.0, 0);
  if (st.monocle) add(head, C(0.032, 0.05), 'eye', 0.042, 0.155, -0.122, Math.PI / 2);
  else for (const s of [1, -1]) add(head, B(0.04, 0.022, 0.02), 'eye', s * 0.042, 0.155, -0.118);
  if (st.plates) {
    for (const s of [1, -1]) add(chest, B(0.17, 0.06, 0.2), J, s * 0.19 * k, 0.33, 0, 0, 0, -s * 0.25);
    add(pelvis, B(0.38 * k, 0.07, 0.26 * k), J, 0, 0.04, 0);
  }
  if (st.cannons) for (const s of [1, -1]) { add(chest, B(0.11, 0.11, 0.32), 'dark', s * 0.2 * k, 0.42, -0.02); add(chest, C(0.032, 0.14), 'dark', s * 0.2 * k, 0.42, -0.24, Math.PI / 2); }
  const arms = [], legs = [];
  for (const [side, t] of [[1, 'r'], [-1, 'l']]) {
    const sh = piv('sh' + t, chest), el = piv('el' + t, sh);
    const hip = piv('hip' + t, pelvis), kn = piv('kn' + t, hip);
    add(sh, S(0.055 * k), J, 0, 0, 0);
    add(el, S(0.045 * k), J, 0, 0, 0);
    add(kn, S(0.05 * k), J, 0, 0, 0);
    add(hip, S(0.06 * k), J, 0, 0, 0);
    if (st.claws) for (let i = -1; i <= 1; i++) add(el, B(0.012, 0.12, 0.012), 'dark', i * 0.025, -0.46, -0.02);
    arms.push({ sh, el, side }); legs.push({ hip, kn, side });
  }
  return { root, pelvis, chest, head, arms, legs, parts: finish(pieces), hand: arms[0].el };
}

export function buildHumanoid(style = 'terminator', opts = {}) {
  if (style === 'soldier') return buildSoldier(opts);
  // The player's operator: their character from the maker (profile.js) when they have one, else Kori.
  if (style === 'kori') return opts.character ? buildFalconer(opts.character) : buildKori();
  const st = STYLES[style] || STYLES.terminator;
  if (!st.soldier && !opts.blocky) return buildRobot(st);
  const root = new THREE.Group();
  const { pieces, add } = piecer();
  const L = st.limb, [tw, th, td] = st.torso, sw = st.shoulder;
  const pelvis = new THREE.Group(); pelvis.position.y = 0.98; root.add(pelvis);
  const chest = new THREE.Group(); chest.position.y = 0.48; pelvis.add(chest);
  const head = new THREE.Group(); head.position.y = th / 2 + 0.16; chest.add(head);

  if (st.soldier) {
    add(pelvis, B(0.36, 0.18, 0.22), 'fabric', 0, 0, 0);
    add(pelvis, B(0.38, 0.05, 0.24), 'vest', 0, 0.08, 0);
    add(pelvis, C(0.12, 0.3), 'fabric', 0, 0.22, 0);
    add(chest, B(tw, th, td), 'fabric', 0, 0, 0);
    add(chest, B(tw + 0.04, th * 0.8, td + 0.06), 'vest', 0, 0.02, 0);
    add(chest, B(0.12, 0.1, 0.05), 'vest', -0.1, -0.08, -0.16);
    add(chest, B(0.12, 0.1, 0.05), 'vest', 0.1, -0.08, -0.16);
    add(head, C(0.05, 0.1), 'skin', 0, -0.08, 0);
    add(head, B(0.18, 0.22, 0.2), 'skin', 0, 0.06, 0);
    add(head, S(0.14), 'helmet', 0, 0.13, 0.01);
    add(head, B(0.17, 0.05, 0.03), 'glass', 0, 0.08, -0.105);
  } else {
    add(pelvis, B(0.36, 0.12, 0.2), st.body, 0, 0, 0);
    add(pelvis, C(0.035, 0.34), st.joint, 0, 0.2, 0);
    add(chest, B(tw, th, td), st.body, 0, 0, 0);
    if (st.ribs) for (let i = 0; i < 3; i++) add(chest, B(tw + 0.02, 0.03, td + 0.02), st.joint, 0, -th / 3 + i * th / 3.6, 0);
    add(chest, B(0.2, 0.12, 0.05), st.joint, 0, 0.05, -td / 2 - 0.01);
    if (st.plates) { add(chest, B(tw + 0.08, 0.1, td + 0.08), st.joint, 0, th / 2 - 0.02, 0); add(pelvis, B(0.44, 0.08, 0.26), st.joint, 0, -0.06, 0); }
    if (st.cannons) for (const s of [1, -1]) { add(chest, B(0.12, 0.12, 0.34), 'dark', s * (sw + 0.02), th / 2 + 0.08, -0.04); add(chest, C(0.035, 0.14), 'dark', s * (sw + 0.02), th / 2 + 0.08, -0.26, Math.PI / 2); }
    add(head, C(0.03, 0.1), st.joint, 0, -0.06, 0);
    add(head, B(0.2, 0.22, 0.22), st.body, 0, 0.08, 0);
    add(head, B(0.16, 0.06, 0.12), st.body, 0, -0.04, -0.05);
    if (st.monocle) add(head, C(0.035, 0.06), 'eye', 0.05, 0.1, -0.12, Math.PI / 2);
    else { add(head, B(0.04, 0.025, 0.02), 'eye', 0.05, 0.1, -0.115); add(head, B(0.04, 0.025, 0.02), 'eye', -0.05, 0.1, -0.115); }
  }

  const arms = [], legs = [];
  for (const side of [1, -1]) {
    const sh = new THREE.Group(); sh.position.set(side * sw, th / 3, 0); chest.add(sh);
    const el = new THREE.Group(); el.position.y = -0.33; sh.add(el);
    const hip = new THREE.Group(); hip.position.set(side * 0.12, -0.04, 0); pelvis.add(hip);
    const kn = new THREE.Group(); kn.position.y = -0.44; hip.add(kn);
    if (st.soldier) {
      add(sh, C(L, 0.32), 'fabric', 0, -0.16, 0);
      add(el, C(L * 0.9, 0.28), 'fabric', 0, -0.14, 0);
      add(el, B(0.08, 0.1, 0.06), 'skin', 0, -0.31, 0);
      add(hip, C(L * 1.2, 0.44), 'fabric', 0, -0.22, 0);
      add(kn, C(L * 1.05, 0.42), 'fabric', 0, -0.22, 0);
      add(kn, B(0.12, 0.09, 0.26), 'boot', 0, -0.45, -0.04);
    } else {
      add(sh, S(L + 0.02), st.joint, 0, 0, 0);
      add(sh, C(L, 0.3), st.body, 0, -0.17, 0);
      add(el, C(L * 0.85, 0.28), st.body, 0, -0.15, 0);
      add(el, B(0.08, 0.1, 0.05), st.joint, 0, -0.33, 0);
      if (st.claws) for (let i = -1; i <= 1; i++) add(el, B(0.012, 0.12, 0.012), 'dark', i * 0.025, -0.42, -0.02);
      add(hip, C(L * 1.1, 0.42), st.body, 0, -0.22, 0);
      add(kn, S(L + 0.015), st.joint, 0, 0, 0);
      add(kn, C(L, 0.42), st.body, 0, -0.22, 0);
      add(kn, B(0.11, 0.06, 0.22), st.joint, 0, -0.46, -0.04);
    }
    arms.push({ sh, el, side });
    legs.push({ hip, kn, side });
  }

  return { root, pelvis, chest, head, arms, legs, parts: finish(pieces), hand: arms[0].el };
}

// Weapon models held in the right hand (attached at the forearm pivot).
export function buildWeapon(kind) {
  const g = new THREE.Group();
  const m = (geo, mat, x, y, z, rx = 0) => { const o = new THREE.Mesh(geo, HMATS[mat] || mat); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); return o; };
  const glow = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 3 });
  if (kind === 'plasma') { m(B(0.07, 0.09, 0.5), 'gun', 0, 0, -0.15); m(C(0.02, 0.2), glow('#ff3b3b'), 0, 0.02, -0.45, Math.PI / 2); }
  else if (kind === 'minigun') { for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; m(C(0.014, 0.55), 'gun', Math.cos(a) * 0.04, Math.sin(a) * 0.04, -0.3, Math.PI / 2); } m(B(0.14, 0.14, 0.2), 'dark', 0, 0, 0); }
  else if (kind === 'rocket') { m(C(0.07, 0.8), 'helmet', 0, 0.05, -0.2, Math.PI / 2); m(B(0.06, 0.12, 0.1), 'gun', 0, -0.06, 0); }
  else if (kind === 'railgun') { m(B(0.05, 0.08, 0.9), 'gun', 0, 0, -0.3); m(B(0.02, 0.02, 0.85), glow('#7dd3fc'), 0.035, 0, -0.32); m(C(0.03, 0.12), 'glass', 0, 0.07, -0.1, Math.PI / 2); }
  else if (kind === 'lmg') { m(B(0.08, 0.12, 0.7), 'gun', 0, 0, -0.2); m(B(0.1, 0.1, 0.12), 'dark', 0, -0.1, -0.08); m(C(0.016, 0.3), 'gun', 0, 0.02, -0.68, Math.PI / 2); m(B(0.02, 0.12, 0.02), 'gun', 0.03, -0.08, -0.5); m(B(0.02, 0.12, 0.02), 'gun', -0.03, -0.08, -0.5); }
  else if (kind === 'marksman') { m(B(0.05, 0.09, 0.8), 'gun', 0, 0, -0.25); m(C(0.012, 0.35), 'gun', 0, 0.02, -0.8, Math.PI / 2); m(C(0.028, 0.26), 'glass', 0, 0.09, -0.18, Math.PI / 2); }
  else if (kind === 'shotgun') { m(B(0.06, 0.09, 0.55), 'gun', 0, 0, -0.15); m(C(0.022, 0.5), 'gun', 0, 0.03, -0.4, Math.PI / 2); m(C(0.026, 0.22), 'dark', 0, -0.03, -0.4, Math.PI / 2); }
  else if (kind === 'crossbow') {
    const wood = std('#6b4527', 0.05, 0.75);
    m(B(0.05, 0.07, 0.6), wood, 0, 0, -0.15); m(B(0.62, 0.03, 0.04), 'gun', 0, 0.02, -0.42);
    m(B(0.6, 0.004, 0.004), 'dark', 0, 0.02, -0.36); m(B(0.012, 0.012, 0.4), wood, 0, 0.05, -0.28);
  }
  else if (kind.startsWith('xb-')) {
    /* The Free Folk's magazine crossbows: a wooden stock, a steel prod and string, and a box, clip or drum
       of bolts. xb-repeater (rifle), xb-hand (hand-bow), xb-fan (fanbow, wide prod), xb-heavy (belt-fed
       volley bow), xb-long (long-rail marksman). */
    const wood = std('#6b4527', 0.05, 0.75);
    const S = { 'xb-repeater': [0.6, 0.5, 0.62], 'xb-hand': [0.24, 0.26, 0.3], 'xb-fan': [0.72, 0.5, 0.56], 'xb-heavy': [0.7, 0.6, 0.72], 'xb-long': [0.56, 0.42, 0.82] }[kind] || [0.6, 0.5, 0.62];
    const [span, z0, len] = S;
    m(B(0.05, 0.07, len), wood, 0, 0, -len / 4);                       // stock and tiller
    m(B(span, 0.03, 0.04), 'gun', 0, 0.02, -z0 - 0.02);                 // prod
    m(B(span * 0.96, 0.004, 0.004), 'dark', 0, 0.02, -z0 + 0.05);        // string
    m(B(0.012, 0.012, len * 0.6), wood, 0, 0.05, -len * 0.4);            // rail
    if (kind === 'xb-hand') m(B(0.03, 0.09, 0.04), 'dark', 0, -0.07, -0.02);            // clip in the grip
    else if (kind === 'xb-heavy') m(B(0.1, 0.1, 0.12), 'dark', 0, -0.1, -0.12);         // bolt drum
    else if (kind === 'xb-fan') { m(B(0.12, 0.05, 0.08), 'dark', 0, 0.07, -0.16); m(B(0.04, 0.05, 0.12), wood, 0, -0.05, -0.32); } // clip and cocking grip
    else m(B(0.04, 0.12, 0.08), 'dark', 0, 0.09, -0.12);                                 // box magazine on top
    if (kind === 'xb-long') m(C(0.026, 0.24), 'glass', 0, 0.1, -0.06, Math.PI / 2);     // glass
  }
  else if (kind === 'rifle') { m(B(0.06, 0.1, 0.62), 'gun', 0, 0, -0.18); m(B(0.04, 0.14, 0.06), 'gun', 0, -0.1, -0.1); m(C(0.012, 0.25), 'gun', 0, 0.02, -0.58, Math.PI / 2); m(B(0.05, 0.06, 0.14), 'glass', 0, 0.08, -0.12); }
  g.position.set(0, -0.32, -0.05);
  g.userData.weapon = true;
  return g;
}

/* Back gear for the operator, hung on spring-driven pivots (bodyFeel.js feelGear): a cradle holding
   the spare Sparrow, and a two-segment whip antenna on it. Pivots sit at the top strap so the load
   swings below them. ~3 meshes per pivot, built once. Returns { cradle, whip, tip }. */
export function addGear(h) {
  const cradle = new THREE.Group(); cradle.position.set(0, 0.3, 0.19); h.chest.add(cradle);
  const whip = new THREE.Group(); whip.position.set(-0.13, -0.02, 0.05); cradle.add(whip);
  const tip = new THREE.Group(); tip.position.set(0, 0.3, 0); whip.add(tip);
  const { pieces, add } = piecer();
  add(cradle, B(0.3, 0.34, 0.03), 'vest', 0, -0.16, 0); // frame plate
  add(cradle, B(0.04, 0.05, 0.08), 'dark', -0.1, 0, -0.03); add(cradle, B(0.04, 0.05, 0.08), 'dark', 0.1, 0, -0.03); // strap hooks
  // The folded Sparrow: hull, two cross arms, four rotor discs.
  add(cradle, B(0.12, 0.2, 0.08), 'gun', 0, -0.17, 0.06);
  add(cradle, B(0.36, 0.025, 0.025), 'dark', 0, -0.08, 0.06); add(cradle, B(0.36, 0.025, 0.025), 'dark', 0, -0.26, 0.06);
  for (const [x, y] of [[-0.18, -0.08], [0.18, -0.08], [-0.18, -0.26], [0.18, -0.26]]) add(cradle, C(0.07, 0.012, 8), 'dark', x, y, 0.08, Math.PI / 2);
  // Whip antenna: base and tip segments, thinning, with a lit bead.
  add(whip, C(0.012, 0.06, 6), 'dark', 0, 0.03, 0);
  add(whip, C(0.006, 0.3, 4), 'gun', 0, 0.15, 0);
  add(tip, C(0.004, 0.3, 4), 'gun', 0, 0.15, 0);
  add(tip, S(0.012), 'eye', 0, 0.3, 0);
  for (const p of finish(pieces)) { h.parts.push(p); }
  h.gear = { cradle, whip, tip };
  return h.gear;
}

/* Pose a humanoid. a = { phase, move (0..1 walk blend), aim (0..1), run, pilot, swing, crouch, look }
   Optional body-feel fields (bodyFeel.js feelPose; all default 0): lp / cp pelvis and chest forward
   pitch, hp / hr head counter pitch and roll, cr chest roll, dip knees giving (m), crouchK how far
   crouched (0..1, default from crouch: a barricade pop-up sits part way).
   Figures face -z, so +x rotation swings a limb forward: hips and shoulders flex forward with +x,
   elbows bend forward (+x) and knees bend backward (-x). */
const CROUCH = 0.35;
export function poseHumanoid(h, a) {
  const k = a.move || 0;
  const sw = Math.sin(a.phase) * (a.run ? 0.8 : 0.55) * k;
  // Crouch: two-bone IK keeps the soles on the ground under the hips while the pelvis drops.
  let ch = 0, ck = 0;
  const crouchK = a.crouchK ?? (a.crouch ? 1 : 0);
  const drop = CROUCH * crouchK + Math.max(0, a.dip || 0);
  if (drop > 1e-4) {
    const L = h.legLen ||= legLengths(h);
    const D = L.a + L.b - drop;
    ck = Math.PI - Math.acos(clamp1((L.a * L.a + L.b * L.b - D * D) / (2 * L.a * L.b)));
    ch = Math.acos(clamp1((L.a * L.a + D * D - L.b * L.b) / (2 * L.a * D)));
  }
  for (const l of h.legs) {
    l.hip.rotation.set(ch + sw * l.side * (crouchK > 0.5 ? 0.6 : 1), 0, 0);
    // Knee folds most while the foot swings through (leg behind and travelling forward).
    const swing = Math.max(0, Math.cos(a.phase + Math.PI / 4 + (l.side > 0 ? 0 : Math.PI)));
    l.kn.rotation.set(-(ck + (0.08 + swing * (a.run ? 1.1 : 0.85)) * k), 0, 0);
  }
  const aim = a.aim || 0;
  for (const arm of h.arms) {
    const walkSwing = -sw * arm.side * 0.8;
    if (a.pilot) { arm.sh.rotation.set(0.9, 0, -arm.side * 0.25); arm.el.rotation.set(1.0, 0, 0); continue; }
    if (arm.side > 0) {
      arm.sh.rotation.set(walkSwing * (1 - aim) + 1.45 * aim + (a.swing || 0), 0, 0.08 * (1 - aim));
      arm.el.rotation.set(0.3 * (1 - aim) + 0.1 * aim, 0, 0);
    } else {
      arm.sh.rotation.set(walkSwing * (1 - aim) + 1.25 * aim, 0, -0.08 * (1 - aim) + 0.5 * aim);
      arm.el.rotation.set(0.3 * (1 - aim) + 0.75 * aim, 0, 0);
    }
  }
  // Work pose: both hands forward at lock height, jerking a pry bar (a.work 0..1, a.workPh its clock).
  const wk = a.pilot ? 0 : a.work || 0;
  if (wk > 0) {
    const jig = Math.sin(a.workPh || 0), lerp = (x, y) => x + (y - x) * wk;
    for (const arm of h.arms) {
      arm.sh.rotation.set(lerp(arm.sh.rotation.x, 1.05 + jig * 0.16), 0, lerp(arm.sh.rotation.z, arm.side * 0.32));
      arm.el.rotation.set(lerp(arm.el.rotation.x, 0.7 - jig * 0.2), 0, 0);
    }
  }
  h.pelvis.position.y = 0.98 + Math.abs(Math.cos(a.phase)) * 0.03 * k - drop;
  const p0 = h.pelvis0 ||= { x: h.pelvis.position.x, z: h.pelvis.position.z };
  h.pelvis.position.x = p0.x; h.pelvis.position.z = p0.z; // the climbing clips move them
  // a.twist: the hips and feet stay where they were planted while the chest turns with the view (turnFeet.js).
  h.pelvis.rotation.set((a.run ? -0.12 * k : 0) - (a.lp || 0), a.twist || 0, 0); // figures face -z: forward pitch is -x
  h.chest.rotation.set(-0.3 * crouchK - (a.cp || 0) - 0.22 * wk - Math.max(0, Math.sin(a.workPh || 0)) * 0.08 * wk, -(a.twist || 0), a.cr || 0);
  if (a.turnStep) for (const l of h.legs) {
    const up = Math.max(0, Math.sin(a.turnStep * l.side)); // one foot, then the other
    l.hip.rotation.x += 0.4 * up; l.kn.rotation.x -= 0.75 * up;
  }
  h.head.rotation.x = (a.crouch ? 0.25 : a.run ? 0.1 * k : 0) + (a.hp || 0);
  h.head.rotation.y = a.look || 0;
  h.head.rotation.z = a.hr || 0;
  // Moves with their own pose (crawl, slide, vault, ladder, rope, air): poses.js, blended by a.poseK.
  if (a.pose) applyPose(h, a);
  if (h.legs[0].ft) poseAnkles(h, a, k);
  // Keep a held gun level: undo the pitch the shoulder, elbow and torso give the hand (and the whole
  // body's tilt, a.rootX, when lying prone).
  const arm = h.arms[0];
  for (const w of h.hand.children) if (w.userData.weapon) w.rotation.x = -(arm.sh.rotation.x + arm.el.rotation.x + h.chest.rotation.x + h.pelvis.rotation.x + (a.rootX || 0)) * (a.pilot ? 0 : 1);
}
// Ankles, on figures that have them: the sole stays level under a planted leg, the toes drop while the
// foot swings through, and they hang (AIRY) or point (prone) in the moves that carry no weight on the feet.
const AIRY = { jump: -0.45, fall: -0.3, hang: -0.55, prone: -1.05, slide: 0.1, ledgeHang: -0.55, ledgeLeap: -0.45, pole: -0.2 };
function poseAnkles(h, a, k) {
  for (const l of h.legs) {
    const level = -(h.pelvis.rotation.x + l.hip.rotation.x + l.kn.rotation.x);
    const swing = Math.max(0, Math.cos(a.phase + Math.PI / 4 + (l.side > 0 ? 0 : Math.PI))) * k;
    let x = level * (1 - 0.7 * swing) - 0.2 * swing;
    if (AIRY[a.pose] != null) x += (AIRY[a.pose] - x) * (a.poseK || 0);
    l.ft.rotation.x = Math.max(-1.1, Math.min(0.9, x)); // + lifts the toes
  }
}
// Head yaw of a machine scanning while it stands: a slow sweep that lingers at each side, offset by id
// so a squad does not turn in step. Zero when walking or aiming.
export function idleScan(t, id, a) {
  const s = Math.sin(t * 0.9 + id * 1.7);
  return 0.7 * s * (1.5 - 0.5 * s * s) * (1 - (a.move || 0)) * (1 - (a.aim || 0));
}
const clamp1 = (x) => Math.max(-1, Math.min(1, x));
// Thigh = hip to knee pivot; shin = knee pivot to the sole when standing (pelvis at 0.98), or to the
// ankle on figures that have one, since the foot below it stays level.
function legLengths(h) {
  const a = -h.legs[0].kn.position.y;
  if (h.legs[0].ft) return { a, b: -h.legs[0].ft.position.y };
  return { a, b: 0.98 + h.legs[0].hip.position.y - a };
}

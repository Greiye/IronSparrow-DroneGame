/* The player's Falconer built from their character (src/game/profile.js): the character maker's own
   3D head (skin, face texture with eyes/brows/mouth/paint, hair, hat, glasses, earrings) on a
   procedural body on its own pivot skeleton (FALCONER_JOINTS), dressed in the character's outfit, body type and colours.
   Same pivot names as the other humanoids, so poseHumanoid, the gun hand and gear all work unchanged.
   Built synchronously from the placeholder 3D pack's procedural parts (no ThreeRenderer, no WebGL
   context, no async), so the thermal view and everything else sees the whole figure at once. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { placeholderPackThree as PACK } from '@greiye/character-designer/content/placeholder/three';
import { registry } from './profile.js';

// The maker's head sits at y 1.72 (radius 0.36, facing +z). The game's figures face -z and their
// head pivot is the base of the neck.
const MAKER_HEAD = new THREE.Vector3(0, 1.72, 0);
export const HEAD_SCALE = 0.33;            // maker head radius 0.36 m -> ~0.12 m
const HEAD_AT = new THREE.Vector3(0, 0.15, -0.01); // head centre above the neck pivot
// Where each pivot sits on its parent (m). The body below is cut to these lengths.
export const FALCONER_JOINTS = {
  pelvis: [0, 0.98, 0], chest: [0, 0.196, 0], head: [0, 0.4704, -0.0196],
  shr: [0.1666, 0.392, 0], elr: [0, -0.3069, 0], hipr: [0.098, -0.0196, 0], knr: [0, -0.4321, 0],
  shl: [-0.1666, 0.392, 0], ell: [0, -0.3216, 0], hipl: [-0.098, -0.0196, 0], knl: [0, -0.4318, 0],
};
// Slots worn on the head. The maker's body, outfit and neck pieces are chibi-proportioned; the game
// body below dresses for them instead.
const HEAD_SLOTS = ['body', 'hair', 'hat', 'glasses', 'earrings'];
const WIDTH = { 'body.slim': 0.9, 'body.average': 1, 'body.broad': 1.14 };

const tint = (c, ch) => c?.tints?.[ch] || registry.channel(ch)?.default || '#888888';

// Decoded face paint layers, by data URL (shared with nothing else: the maker's own cache is private).
const paints = new Map();
function paintImage(src, onload) {
  let p = paints.get(src);
  if (!p) { p = { img: new Image(), ok: false, waiting: [] }; paints.set(src, p); p.img.onload = () => { p.ok = true; for (const f of p.waiting.splice(0)) f(); }; p.img.src = src; }
  if (p.ok) return p.img;
  p.waiting.push(onload);
  return null;
}

/** The face texture: the maker's own face drawing (expression decals + paint). */
function faceMaterial(character) {
  const face = PACK.face;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = face.size;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const draw = (expression) => {
    const ctx = canvas.getContext('2d');
    const src = character.face?.paint;
    const paint = src ? paintImage(src, () => draw(expression)) : null;
    ctx.clearRect(0, 0, face.size, face.size);
    face.draw(ctx, character, { expression: expression || character.face?.expression, paint });
    tex.needsUpdate = true;
  };
  draw();
  return { mat, draw };
}

/**
 * The character's head in the maker's space (centre at MAKER_HEAD, facing +z), plus setExpression
 * for fight reactions. Only the head bits of the maker's body part are kept.
 */
export function buildMakerHead(character) {
  const face = typeof document !== 'undefined' ? faceMaterial(character) : null;
  const ctx = {
    character,
    faceMaterial: () => face?.mat || new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }),
    material: (channel, o = {}) => {
      const color = new THREE.Color(channel ? tint(character, channel) : o.color || '#ffffff');
      if (channel && o.shade !== undefined) color.multiplyScalar(o.shade);
      const opts = { color, transparent: o.opacity !== undefined, opacity: o.opacity ?? 1, side: THREE.DoubleSide };
      return o.unlit ? new THREE.MeshBasicMaterial(opts) : new THREE.MeshLambertMaterial({ ...opts, flatShading: true });
    },
  };
  const head = new THREE.Group();
  for (const slot of HEAD_SLOTS) {
    const part = character.parts?.[slot];
    const b = part && PACK.parts[part];
    if (!b || b.kind !== 'procedural') continue;
    const obj = b.build(ctx);
    const at = b.anchor && PACK.anchors?.[b.anchor];
    if (at) { obj.position.add(new THREE.Vector3(...at.position)); if (at.rotation) obj.rotation.set(...at.rotation); }
    if (slot === 'body') {
      // The maker's body part is the whole chibi figure: keep the head, ears, nose and face only.
      obj.updateMatrixWorld(true);
      for (const child of [...obj.children]) {
        const y = new THREE.Box3().setFromObject(child).getCenter(new THREE.Vector3()).y;
        if (y < 1.45) { obj.remove(child); child.traverse((m) => { m.geometry?.dispose(); }); }
      }
    }
    head.add(obj);
  }
  head.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.userData.heat = 0.95; } });
  return { head, setExpression: (e) => face?.draw(e) };
}

/** The whole Falconer. Returns the same shape as the other humanoid builders. */
export function buildFalconer(character) {
  const w = WIDTH[character.parts?.body] ?? 1;
  const outfit = character.parts?.outfit || 'outfit.jacket';
  const M = (color, heat, rough = 0.85, metal = 0) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    m.userData.heat = heat; return m;
  };
  const primary = new THREE.Color(tint(character, 'outfitPrimary'));
  const mats = {
    skin: M(tint(character, 'skin'), 0.95, 0.7),
    top: M(primary, 0.75),
    trim: M(tint(character, 'outfitSecondary'), 0.75),
    accent: M(tint(character, 'accent'), 0.7),
    pants: M(primary.clone().multiplyScalar(0.55), 0.7),
    boot: M('#26211d', 0.6),
    plate: M(primary, 0.7, 0.45, 0.55),
  };
  const B = (x, y, z) => new THREE.BoxGeometry(x, y, z);
  const C = (r, h, r2 = r, s = 8) => new THREE.CylinderGeometry(r, r2, h, s);
  const S = (r) => new THREE.SphereGeometry(r, 8, 6);
  const root = new THREE.Group(), parts = [];
  const pieces = new Map();
  const add = (pivot, geo, mat, x = 0, y = 0, z = 0, rz = 0) => {
    if (rz) geo.rotateZ(rz);
    geo.translate(x, y, z);
    if (!pieces.has(pivot)) pieces.set(pivot, new Map());
    const m = pieces.get(pivot);
    if (!m.has(mat)) m.set(mat, []);
    m.get(mat).push(geo);
  };
  const piv = (name, parent) => { const g = new THREE.Group(); g.position.fromArray(FALCONER_JOINTS[name]); parent.add(g); return g; };
  const pelvis = piv('pelvis', root), chest = piv('chest', pelvis), head = piv('head', chest);

  // Hips and torso (front is -z).
  add(pelvis, B(0.3 * w, 0.2, 0.2), 'pants', 0, 0.02, 0);
  add(pelvis, B(0.32 * w, 0.045, 0.21), 'trim', 0, 0.1, 0);
  add(chest, B(0.32 * w, 0.44, 0.2), 'top', 0, 0.2, 0);
  add(chest, B(0.22 * w, 0.06, 0.18), 'top', 0, 0.42, 0);
  add(head, C(0.045, 0.09), 'skin', 0, 0.01, 0);
  if (outfit === 'outfit.tee') add(chest, C(0.065, 0.025, 0.07), 'trim', 0, 0.45, 0);
  if (outfit === 'outfit.jacket') {
    add(chest, B(0.08, 0.36, 0.01), 'trim', 0, 0.22, -0.105);      // shirt down the open front
    add(pelvis, B(0.33 * w, 0.32, 0.215), 'top', 0, -0.1, 0);      // coat skirt
    add(chest, B(0.34 * w, 0.06, 0.22), 'top', 0, 0.38, 0);        // collar
  }
  if (outfit === 'outfit.robe') {
    add(pelvis, C(0.17 * w, 0.62, 0.25 * w, 10), 'top', 0, -0.25, 0); // long skirt
    add(pelvis, B(0.33 * w, 0.06, 0.22), 'trim', 0, 0.08, 0);         // sash
    for (const s of [1, -1]) add(chest, B(0.05, 0.42, 0.01), 'trim', s * 0.04, 0.2, -0.105, s * 0.25);
  }
  if (outfit === 'outfit.armor') {
    add(chest, B(0.34 * w, 0.3, 0.23), 'plate', 0, 0.24, 0);
    add(pelvis, B(0.34 * w, 0.1, 0.23), 'trim', 0, -0.06, 0);
  }

  const arms = [], legs = [];
  const sleeve = outfit === 'outfit.tee' ? 'skin' : 'top';
  for (const [side, t] of [[1, 'r'], [-1, 'l']]) {
    const sh = piv('sh' + t, chest), el = piv('el' + t, sh);
    const hip = piv('hip' + t, pelvis), kn = piv('kn' + t, hip);
    add(sh, S(0.06), outfit === 'outfit.armor' ? 'trim' : 'top', 0, 0, 0);
    if (outfit === 'outfit.armor') add(sh, S(0.085), 'trim', side * 0.02, 0.02, 0);
    if (outfit === 'outfit.tee') { add(sh, C(0.052, 0.13), 'top', 0, -0.065, 0); add(sh, C(0.044, 0.18), 'skin', 0, -0.21, 0); }
    else add(sh, C(0.05, 0.3), 'top', 0, -0.15, 0);
    add(el, S(0.045), sleeve, 0, 0, 0);
    add(el, C(0.043, 0.26, 0.038), sleeve, 0, -0.13, 0);
    if (outfit !== 'outfit.tee') add(el, C(0.045, 0.04), 'trim', 0, -0.25, 0); // cuff
    add(el, B(0.07, 0.09, 0.06), 'skin', 0, -0.31, 0);
    add(hip, C(0.07 * w, 0.43, 0.058), 'pants', 0, -0.215, 0);
    add(kn, S(0.058), 'pants', 0, 0, 0);
    add(kn, C(0.056, 0.4, 0.048), 'pants', 0, -0.2, 0);
    add(kn, B(0.1, 0.13, 0.21), 'boot', 0, -0.46, -0.03);
    arms.push({ sh, el, side }); legs.push({ hip, kn, side });
  }
  for (const [pivot, byMat] of pieces) {
    for (const [mat, geos] of byMat) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mats[mat]);
      geos.forEach((g) => g.dispose());
      mesh.castShadow = true; mesh.userData.heat = mats[mat].userData.heat; mesh.userData.matKey = 'fabric';
      pivot.add(mesh); parts.push({ mesh, pivot, mat: 'fabric' });
    }
  }

  // The maker's head, scaled to the body and turned to face -z.
  const mh = buildMakerHead(character);
  const holder = new THREE.Group();
  holder.position.copy(HEAD_AT);
  holder.rotation.y = Math.PI;
  holder.scale.setScalar(HEAD_SCALE);
  mh.head.position.sub(MAKER_HEAD);
  holder.add(mh.head);
  head.add(holder);

  return { root, pelvis, chest, head, arms, legs, parts, hand: arms[0].el, soldier: true, falconer: true, setExpression: mh.setExpression };
}

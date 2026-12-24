/* Runtime side of tools/convert-models.mjs: decode the embedded, quantized model data into
   BufferGeometries, plus shared materials (soldier atlases with per-kit recolouring, palette atlas). */
import * as THREE from 'three';
import SOLDIER from '../assets/soldierModel.js';
import TROOPER from '../assets/trooperModel.js';
import PROPS from '../assets/propModels.js';
import KIT from '../assets/kitModels.js';
import STREET from '../assets/streetModels.js';
import ROBOT from '../assets/robotModel.js';
import KORI from '../assets/koriModel.js';

const BASE = import.meta.env?.BASE_URL ?? '/';
const raw = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };

export function decodeGeo(d) {
  const g = new THREE.BufferGeometry();
  const P = new Int16Array(raw(d.p)), N = new Int8Array(raw(d.nn)), U = new Uint16Array(raw(d.uv));
  const pos = new Float32Array(P.length), nor = new Float32Array(N.length), uv = new Float32Array(U.length);
  for (let i = 0; i < P.length; i++) pos[i] = (P[i] / 32767) * d.R;
  for (let i = 0; i < N.length; i++) nor[i] = N[i] / 127;
  for (let i = 0; i < U.length; i++) uv[i] = U[i] / 65535;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(d.i32 ? new Uint32Array(raw(d.i)) : new Uint16Array(raw(d.i)), 1));
  g.computeBoundingSphere();
  return g;
}

const texCache = new Map();
// Mipmaps with trilinear + anisotropic filtering keep textures sharp and stable when seen at a distance
// or at a glancing angle (the renderer caps anisotropy at what the GPU supports). Painted character
// textures also magnify smoothly (smooth); the palette and building kit keep crisp texels up close.
export function modelTexture(file, smooth = false) {
  if (!texCache.has(file)) {
    const t = new THREE.TextureLoader().load(BASE + 'models/' + file);
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
    t.minFilter = smooth ? THREE.LinearMipmapLinearFilter : THREE.NearestMipmapLinearFilter;
    t.anisotropy = 8;
    texCache.set(file, t);
  }
  return texCache.get(file);
}

// ---------- soldiers: two models, the rebel (CC0 "Modern Rebel Soldier") and the trooper ----------
// (tools/make-trooper.py, an original low-poly camo soldier). Both share the humanoid pivots and the
// kit colours: [base, panels]. On the rebel these are the tan cloth and grey reinforcements, on the
// trooper the light and dark camo patches.
export const KIT_COLORS = {
  rifle: ['#b39a74', '#7d8378'],
  gunner: ['#6f7448', '#3f4a33'],
  marksman: ['#7a6142', '#59663f'],
  breacher: ['#7c7f82', '#2b2d30'],
  hacker: ['#33405e', '#5a3f78'],
  crossbow: ['#6e5a3a', '#3e4a36'],
  survivor: ['#8a8070', '#6a6258'],
  player: ['#a08c68', '#5f6a5a'],
};
export const SOLDIER_MODELS = ['rebel', 'trooper'];
const SOLDIER_DATA = { rebel: SOLDIER, trooper: TROOPER };
const soldierGeos = { rebel: {}, trooper: {} };
for (const [k, v] of Object.entries(SOLDIER_DATA)) for (const [p, d] of Object.entries(v)) soldierGeos[k][p] = decodeGeo(d.g);
// Rebel: its tan cloth is the saturated part of the texture and the panels the greyer part, so the
// shader splits them by saturation and repaints each with the kit colour, keeping the shading.
const REBEL_TINT = `if (vMapUv.x < 0.6666) {
        vec3 c = diffuseColor.rgb;
        float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
        float sat = (mx - mn) / max(mx, 1e-3);
        float lum = dot(c, vec3(0.299, 0.587, 0.114));
        float tan = smoothstep(0.24, 0.34, sat);
        vec3 tint = mix(uPanel / 0.28, uBase / 0.42, tan);
        diffuseColor.rgb = clamp(tint * lum * 0.55, 0.0, 1.0);
      }`;
// Trooper: the camo cloth is the left half of its atlas, recoloured by brightness (light patches take
// the base, darker ones the panel colour, black streaks stay black), keeping part of the painted camo.
const TROOPER_TINT = `if (vMapUv.x < 0.5) {
        vec3 c = diffuseColor.rgb;
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        vec3 tint = mix(uPanel * 0.55, uBase, smoothstep(0.05, 0.3, lum)) * mix(0.3, 1.0, smoothstep(0.015, 0.06, lum));
        diffuseColor.rgb = mix(c, tint, 0.7);
      }`;
const soldierMats = new Map();
export function soldierMaterial(kit = 'rifle', jitter = 0, model = 'rebel') {
  if (!SOLDIER_DATA[model]) model = 'rebel';
  const key = model + ':' + kit + ':' + jitter.toFixed(2);
  if (soldierMats.has(key)) return soldierMats.get(key);
  const [a, b] = KIT_COLORS[kit] || KIT_COLORS.rifle;
  const base = new THREE.Color(a).offsetHSL(0, 0, jitter), panel = new THREE.Color(b).offsetHSL(0, 0, jitter * 0.6);
  const trooper = model === 'trooper';
  const map = trooper ? modelTexture('trooper.webp', true) : modelTexture('soldier.png');
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBase = { value: base }; sh.uniforms.uPanel = { value: panel };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBase; uniform vec3 uPanel;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n      ' + (trooper ? TROOPER_TINT : REBEL_TINT));
  };
  m.customProgramCacheKey = () => (trooper ? 'trooper-kit' : 'soldier-kit');
  m.userData.heat = 0.8;
  soldierMats.set(key, m);
  return m;
}
export const soldierGeo = (pivot, model = 'rebel') => (soldierGeos[model] || soldierGeos.rebel)[pivot];
export const soldierJoint = (pivot, model = 'rebel') => (SOLDIER_DATA[model] || SOLDIER)[pivot].at;
// Which soldier model an NPC wears: half and half, from a 0..1 roll (Math.random or a seeded rng).
export const pickSoldierModel = (roll = Math.random()) => SOLDIER_MODELS[Math.min(1, Math.floor(roll * 2))];

// ---------- machine endoskeleton (tools/cut-robot.py; rigged base mesh, CC0) ----------
const robotGeos = {};
export const robotGeo = (pivot) => (robotGeos[pivot] ||= decodeGeo(ROBOT[pivot].g));
export const robotJoint = (pivot) => ROBOT[pivot].at;

// ---------- KORI, the player's operator (tools/make-kori.py): one skinned mesh, own 1024 px texture ----------
// Joint order is the order of KORI.joints, which the mesh's skin indices follow.
let koriMesh = null;
export function koriGeo() {
  if (!koriMesh) {
    koriMesh = decodeGeo(KORI.g);
    koriMesh.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(raw(KORI.g.si)), 4));
    koriMesh.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(raw(KORI.g.sw)), 4, true));
  }
  return koriMesh;
}
export const KORI_JOINTS = Object.keys(KORI.joints);
export const koriJoint = (pivot) => KORI.joints[pivot].at;
// Inverse bind matrix: takes a vertex from the modelled pose into the pivot's own frame.
export const koriInverse = (pivot) => new THREE.Matrix4().set(...KORI.joints[pivot].inv, 0, 0, 0, 1);
let koriMat = null;
export function koriMaterial() {
  if (!koriMat) { koriMat = new THREE.MeshStandardMaterial({ map: modelTexture('kori.webp', true), roughness: 0.9, metalness: 0, side: THREE.DoubleSide }); koriMat.userData.heat = 0.9; }
  return koriMat;
}

// ---------- props (palette atlas) ----------
let paletteMat = null;
export function paletteMaterial() {
  if (!paletteMat) paletteMat = new THREE.MeshStandardMaterial({ map: modelTexture('palette.png'), roughness: 0.85, metalness: 0.05 });
  return paletteMat;
}
const propGeos = {};
export function propGeo(name) { return (propGeos[name] ||= decodeGeo(PROPS[name].g)); }
export const propSize = (name) => PROPS[name].size;

// ---------- hand-made building kit (tools/cut-kit.py; one texture atlas) ----------
const kitGeos = {};
export const KIT_NAMES = Object.keys(KIT);
export function kitGeo(name) { return (kitGeos[name] ||= decodeGeo(KIT[name].g)); }
export const kitSize = (name) => KIT[name].size; // [x (frontage), y (height), z (depth)], door faces -z
export const kitTexture = () => modelTexture('kit.webp');

// ---------- street wrecks and props (tools/cut-street.py; no texture, one colour per triangle) ----------
export const CAR_NAMES = ['sedan', 'hatchback', 'wagon', 'taxi', 'police'];
export const streetSize = (name) => STREET[name].size; // [x, y, z], standing on y = 0; cars run along z
const streetData = {};
const RUST = [new THREE.Color('#6b3a1f'), new THREE.Color('#4f3224')];
/* A fresh, flat-shaded geometry with vertex colours. `paint` (THREE.Color) is a car's body colour; with
   `r` (a seeded rng) some of the body panels rust, so no two wrecks match. */
export function streetGeo(name, { paint = null, r = null, rust = 0.22 } = {}) {
  const D = STREET[name];
  const d = (streetData[name] ||= { P: new Int16Array(raw(D.p)), I: new Uint16Array(raw(D.i)), C: new Uint8Array(raw(D.c)), pal: new Uint8Array(raw(D.pal)) });
  const k = D.R / 32767, n = d.I.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = d.P[d.I[i] * 3 + a] * k;
  const pal = [], rusts = [];
  for (let i = 0; i < d.pal.length; i += 3) {
    const c = new THREE.Color().setRGB(d.pal[i] / 255, d.pal[i + 1] / 255, d.pal[i + 2] / 255, THREE.SRGBColorSpace);
    // The cars' window glass is the one warm grey (blue 18 under red): darken it to dead, dusty glass.
    const glass = CAR_NAMES.includes(name) && d.pal[i] >= 114 && d.pal[i] <= 126 && d.pal[i] - d.pal[i + 2] === 18;
    if (glass) c.multiplyScalar(0.3);
    if (paint && i / 3 < D.paint) c.multiplyScalar(1.7).multiply(paint); // paint levels sit around 200 of 255
    pal.push(c); rusts.push(!glass && (!D.paint || i / 3 < D.paint));
  }
  const PANEL = D.size[1] * 0.4; // above the tyres and sills
  for (let t = 0; t < d.C.length; t++) {
    let c = pal[d.C[t]];
    if (r && rusts[d.C[t]] && pos[t * 9 + 1] > PANEL && r() < rust) c = RUST[r() < 0.5 ? 0 : 1];
    for (let v = 0; v < 3; v++) col.set([c.r, c.g, c.b], t * 9 + v * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2).fill(PLAIN_UV), 2));
  g.computeVertexNormals();
  return g;
}
/* Street models share the city's metal mesh, so they cost no draw calls of their own. PLAIN_UV marks their
   vertices: a material passed through plainable() leaves its texture and metal sheen off them. */
const PLAIN_UV = -999;
export function plainable(mat) {
  const hook = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  const plain = (then) => `#ifdef USE_MAP\n if (vMapUv.x < -900.0) { ${then} }\n#endif`;
  mat.onBeforeCompile = (sh, rd) => {
    hook.call(mat, sh, rd);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', `vec4 unmapped = diffuseColor;\n#include <map_fragment>\n${plain('diffuseColor = unmapped;')}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${plain('metalnessFactor = 0.05; roughnessFactor = 0.85;')}`);
  };
  mat.customProgramCacheKey = () => `${key}-plain`;
  return mat;
}

// ---------- first-person rifle (lazy: ~190 KB of geometry) ----------
let riflePromise = null;
export function loadRifle() {
  riflePromise ||= import('../assets/rifleModel.js').then(({ default: R }) => {
    const parts = {};
    for (const [k, v] of Object.entries(R)) parts[k] = decodeGeo(v.g);
    return parts;
  });
  return riflePromise;
}

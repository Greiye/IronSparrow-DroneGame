/* Machine enemies: terminator endoskeletons (GPU-instanced), crawler bots, aerial HK gunships and
   kamikaze FPV drones. The host runs the AI; other peers show interpolated proxies. */
import * as THREE from 'three';
import { R, phys, GROUPS, GROUP, groups, own, removeBody, raycast } from '../core/physics.js';
import { buildHumanoid, buildWeapon, poseHumanoid, idleScan, HEAT } from '../game/humanoid.js';
import { FEEL, freshFeel, feelTick, feelPose, feelRoll, feelReset } from '../game/bodyFeel.js';
import { EnemyFire } from './fire.js';
import { sfx } from '../core/audio.js';
import { stepIndex, nextTell } from '../core/audiomath.js';
import { zoneAt, localHit, freshPlates, strike, PLATE_BIT, PLATE_TOAST, SHIELD, hasShield, shieldBlocks, POD, podHit, cookOff } from './weakpoints.js';
import { freeTree } from '../core/dispose.js';
import { MACHINE_BUDGET, pickUpdates } from '../ai/budget.js';
import { sel, seq, cond, act, SUCCESS, FAILURE, RUNNING } from '../ai/bt.js';
import { Blackboard } from '../ai/blackboard.js';
import { navSteer } from '../ai/nav.js';
import { outlineMat, hullGeo } from '../game/outline.js';
import { PartMatrices, mergeByPart, usePartTexture } from './partMesh.js';
import { newHeatMaterial } from '../core/effects.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand } from '../ai/rng.js';
import { rate, inputsOf } from '../ai/utility.js';
import { MemoryBook, FORGET_BELOW } from '../ai/memory.js';
import { PART_BIT } from './parts-bits.js';
import { freshDraw, drawBegin, drawEnd, drawAdvance, drawPos, drawYaw, drawPhase } from './smooth.js';
import { sensesOf, senseLabel, coneFactor, vibrationRate, sonarRate } from '../ai/senses.js';
import { injuries, bias as injuryBias, hearK } from '../ai/injury.js';
import { loudness } from '../ai/noise.js';
import { ScoutCall, MarkBoard, MARK_EVERY, scatterOf, shellVelocity } from '../ai/spotters.js';

/* Sense tables: a host builds its eyes and ears from what its forge salvages (bible §3.3, parts culture).
   sight scales sight range, hear scales gunfire and footstep radii, night is the exponent on darkness,
   heat ignores the dark (Ember eyes). */
export const SENSE_TABLES = {
  plain: { name: 'common sense-tables', sight: 1, hear: 1, night: 1 },
  ember: { name: 'Ember-eyed: sees heat in the dark, hears less', sight: 0.95, hear: 0.75, night: 1, heat: true },
  deaf: { name: 'Deaf rust-treads: barely hear a shot, sharp by day', sight: 1.1, hear: 0.35, night: 1 },
  glass: { name: 'Glass-eyed: long sight by day, blind at night', sight: 1.25, hear: 1, night: 1.6 },
};

const DEG = Math.PI / 180;
const LOS_GROUPS = groups(0xffff, GROUP.STATIC);
const deepWater = (w, p) => (w.deepAt ? w.deepAt(p.x, p.z) : w.waterLevelAt(p.x, p.z) > -Infinity);

const GUN_MODELS = ['plasma', 'minigun', 'rocket', 'railgun']; // weapons with a model in the machine's hand

export const ENEMY_TYPES = {
  walker: { name: 'Ironclad', kind: 'humanoid', style: 'terminator', hp: 100, walk: 1.4, run: 2.3, detect: 120, scale: 1, weapons: ['plasma'], tint: '#a3aab3', keep: [20, 60], weight: 38, cover: 0.9 },
  runner: { name: 'Reaver', kind: 'humanoid', style: 'runner', hp: 60, walk: 2.0, run: 3.6, detect: 90, scale: 0.95, weapons: ['melee', 'emp'], all: true, tint: '#9fb4d4', keep: [0, 1.3], weight: 14 },
  heavy: { name: 'Siegebreaker', kind: 'humanoid', style: 'heavy', hp: 420, walk: 1.0, run: 1.5, detect: 140, scale: 1.35, weapons: ['minigun', 'rocket'], tint: '#7a8089', keep: [15, 70], weight: 9, cover: 0.35, amphib: 'bottom' },
  sniper: { name: 'Longeye', kind: 'humanoid', style: 'sniper', hp: 80, walk: 1.3, run: 2.1, detect: 260, scale: 1, weapons: ['railgun'], tint: '#b5ad98', keep: [70, 200], weight: 6, cover: 1 },
  infiltrator: { name: 'Fetch', kind: 'humanoid', style: 'sniper', hp: 90, walk: 1.4, run: 2.4, detect: 170, scale: 0.95, weapons: ['plasma'], tint: '#5d7a5a', keep: [30, 60], weight: 5, cover: 1, hacker: true, amphib: 'swim' },
  commander: { name: 'Iron Margrave', kind: 'humanoid', style: 'commander', hp: 2500, walk: 1.1, run: 1.7, detect: 200, scale: 1.8, weapons: ['rocket', 'plasma'], all: true, tint: '#c9ccd1', keep: [25, 80], weight: 0, boss: true, cover: 0.7 },
  crawler: { name: 'Testudo', kind: 'crawler', hp: 180, walk: 3, run: 4.5, detect: 120, scale: 1, weapons: ['minigun', 'plasma'], tint: '#4b5058', keep: [12, 50], weight: 12, cover: 0.6, amphib: 'swim' },
  hk: { name: 'Wyvern', kind: 'flyer', hp: 220, speed: 16, detect: 220, weapons: ['plasma', 'rocket'], all: true, alt: [22, 40], keep: [30, 70], radius: 1.1, weight: 6 },
  diver: { name: 'Kingfisher', kind: 'flyer', hp: 45, speed: 24, detect: 150, weapons: ['talon'], alt: [6, 14], keep: [0, 0], radius: 0.5, small: true, weight: 4, cap: 0.12, diver: true },
  // Spotters (ai/spotters.js): Magpie scouts call in hunt waves and mark targets; Mangonels can only shell marks.
  scout: { name: 'Magpie', kind: 'flyer', hp: 30, speed: 18, detect: 240, weapons: [], alt: [18, 32], keep: [40, 80], radius: 0.45, small: true, weight: 3, cap: 0.08, scout: true },
  artillery: { name: 'Mangonel', kind: 'humanoid', style: 'heavy', hp: 300, walk: 0.8, run: 1.2, detect: 90, scale: 1.25, weapons: ['stone'], tint: '#6b6253', keep: [70, 230], weight: 2, cap: 0.04, cover: 0.2, artillery: true },
  swarmer: { name: 'Hornet', kind: 'flyer', hp: 12, speed: 30, detect: 200, weapons: ['kamikaze'], alt: [8, 25], keep: [0, 0], radius: 0.35, small: true, weight: 5, group: [3, 5], cap: 0.25 },
};
export const TYPE_IDS = Object.keys(ENEMY_TYPES);
export const TETHER_MASS = { diver: 2, swarmer: 1, scout: 1, artillery: 30, runner: 5, walker: 7, sniper: 7, crawler: 12, hk: 20, heavy: 35, commander: 200 };

export const ENEMY_WEAPONS = {
  plasma: { name: 'Wyrmfire', range: 120, gap: 0.18, burst: 2, pause: 2.6, dmg: 12, speed: 75, proj: 'bolt' },
  minigun: { name: 'Hailguns', range: 95, gap: 0.11, burst: 6, pause: 3.2, dmg: 7, proj: 'hitscan', spread: 2.6 },
  rocket: { name: 'Fire-arrows', range: 170, gap: 0, burst: 1, pause: 4, dmg: 70, splash: 5, speed: 32, proj: 'rocket', homing: 1.1 },
  stone: { name: 'Mangonel stones', range: 230, gap: 0, burst: 1, pause: 7, dmg: 55, splash: 7, proj: 'shell', always: true },
  railgun: { name: 'Ballistae', range: 280, gap: 0, burst: 1, pause: 4.5, charge: 1.4, dmg: 80, proj: 'rail' },
  emp: { name: 'Hex-bursts', range: 30, gap: 0, burst: 1, pause: 7, splash: 7, speed: 17, proj: 'emp' },
  melee: { name: 'Claws', range: 1.9, gap: 0, burst: 1, pause: 1.0, dmg: 22, proj: 'melee' },
  talon: { name: 'Talons', range: 2.4, gap: 0, burst: 1, pause: 2.2, dmg: 20, proj: 'melee' },
  kamikaze: { name: 'Hornet strikes', range: 2.4, gap: 0, burst: 1, pause: 1, dmg: 95, splash: 5, proj: 'kamikaze', always: true },
};

// Rounds per weapon before a machine has to go back to the factory to rearm.
// Small magazines: machines fire sparingly and must walk back to a factory to rearm.
export const AMMO = { bolt: 20, hitscan: 36, rocket: 3, rail: 5, emp: 2 };

export const DIFFICULTY = {
  recruit: { name: 'Squire', spread: 6, dmg: 0.6, react: 0.9, lead: 0.3 },
  veteran: { name: 'Knight', spread: 3, dmg: 1, react: 0.5, lead: 0.7 },
  terminator: { name: 'Iron Saint', spread: 1.4, dmg: 1.4, react: 0.25, lead: 1 },
};
// How long a machine keeps searching after losing sight of you before it gives up (seconds).
export const MEMORY = { recruit: 10, veteran: 18, terminator: 30 };
/* Guests draw host machines this far in the past. The host sends them 10 times a second (net/session.js),
   so 120 ms left one late packet to freeze a machine, then jump it; 200 ms rides out one late packet. */
const PROXY_DELAY_MS = 200;
const SHARE_RANGE = 80; // squad radio: sightings only reach machines this close to the spotter

export const BEHAVIORS = {
  wander: 'Passive — just walk around, never attack',
  patrol: 'Patrol — wander, attack what they see',
  hunt: 'Hunters — track players down',
  swarm: 'Swarm — everything converges on you',
};

// ---------- non-humanoid meshes ----------
/* Built once per body type: each part's colour baked into vertex colours, the parts merged into a few
   shared geometries (hull, turret, eye, glow) drawn with shared materials. A machine is 3-4 draw calls
   instead of a dozen, and spawning one allocates no GPU buffers. keepGeometry stops freeTree (debris
   clean-up, removal) from disposing the shared buffers. */
const NH_MATS = {
  hull: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.4 }),
  eye: new THREE.MeshStandardMaterial({ color: '#ff1a1a', emissive: '#ff0000', emissiveIntensity: 4, metalness: 0.7, roughness: 0.4 }),
  glow: new THREE.MeshStandardMaterial({ color: '#ffae42', emissive: '#ff8a00', emissiveIntensity: 3, metalness: 0.7, roughness: 0.4 }),
};
const NH_GEO = {};
// parts: [geometry, colour, position, rotation(euler xyz), scale]
function bake(parts) {
  const list = parts.map(([geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]]) => {
    const g = (geo.index ? geo.toNonIndexed() : geo);
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scl)));
    const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const out = mergeGeometries(list); out.computeBoundingSphere(); return out;
}
function nhMesh(geo, mat) { const o = new THREE.Mesh(geo, mat); o.castShadow = true; o.userData.keepGeometry = true; return o; }
function crawlerGeo() {
  return NH_GEO.crawler ||= (() => {
    const hull = [[new THREE.BoxGeometry(1.1, 0.4, 1.6), '#3a3f47', [0, 0.55, 0]]];
    for (const x of [-0.62, 0.62]) for (const z of [-0.55, 0, 0.55]) hull.push([new THREE.CylinderGeometry(0.24, 0.24, 0.18, 12), '#151515', [x, 0.24, z], [0, 0, Math.PI / 2]]);
    const turret = [[new THREE.CylinderGeometry(0.32, 0.38, 0.25, 10), '#2a2d33']];
    for (const x of [-0.12, 0.12]) turret.push([new THREE.CylinderGeometry(0.04, 0.04, 0.8, 8), '#1f2125', [x, 0, -0.6], [Math.PI / 2, 0, 0]]);
    const eye = new THREE.BoxGeometry(0.3, 0.06, 0.04); eye.translate(0, 0.05, -0.36);
    return { hull: bake(hull), turret: bake(turret), eye };
  })();
}
function buildCrawler() {
  const G = crawlerGeo(), g = new THREE.Group();
  g.add(nhMesh(G.hull, NH_MATS.hull));
  const turret = new THREE.Group(); turret.position.y = 0.85; g.add(turret);
  turret.add(nhMesh(G.turret, NH_MATS.hull), nhMesh(G.eye, NH_MATS.eye));
  g.userData.turret = turret;
  return g;
}
function flyerGeo(small) {
  const k = small ? 'hornet' : 'wyvern';
  return NH_GEO[k] ||= small ? (() => {
    const body = bake([[new THREE.BoxGeometry(0.18, 0.07, 0.24), '#111'], [new THREE.CylinderGeometry(0.05, 0.05, 0.2, 8), '#5a4a2a', [0, -0.06, 0], [Math.PI / 2, 0, 0]]]);
    const prop = bake([[new THREE.BoxGeometry(0.28, 0.006, 0.03), '#888']]);
    const eye = new THREE.BoxGeometry(0.05, 0.03, 0.02); eye.translate(0, 0, -0.13);
    return { body, prop, eye };
  })() : (() => {
    const parts = [[new THREE.SphereGeometry(0.9, 14, 10), '#2e3239', [0, 0, 0], [0, 0, 0], [1.1, 0.45, 1.5]], [new THREE.CylinderGeometry(0.06, 0.06, 0.9, 8), '#1f2125', [0, -0.35, -0.8], [Math.PI / 2, 0, 0]]];
    for (const x of [-1.25, 1.25]) parts.push([new THREE.CylinderGeometry(0.32, 0.38, 0.5, 12), '#3a3f47', [x, 0.05, 0]]);
    const glows = [-1.25, 1.25].map((x) => { const c = new THREE.CircleGeometry(0.3, 12); c.rotateX(Math.PI / 2); c.translate(x, -0.21, 0); c.deleteAttribute('uv'); return c; });
    const eye = new THREE.BoxGeometry(0.5, 0.08, 0.05); eye.translate(0, 0.05, -1.3);
    return { body: bake(parts), glow: mergeGeometries(glows), eye };
  })();
}
function buildFlyer(small) {
  const G = flyerGeo(small), g = new THREE.Group();
  g.add(nhMesh(G.body, NH_MATS.hull), nhMesh(G.eye, NH_MATS.eye));
  if (small) {
    for (const [x, z] of [[0.18, 0.18], [-0.18, 0.18], [0.18, -0.18], [-0.18, -0.18]]) {
      const p = nhMesh(G.prop, NH_MATS.hull); p.position.set(x, 0.05, z); p.castShadow = false; g.add(p); (g.userData.props ||= []).push(p);
    }
  } else { const gl = nhMesh(G.glow, NH_MATS.glow); gl.userData.heat = 1; gl.castShadow = false; g.add(gl); }
  return g;
}

// ---------- ward sigils (V2) ----------
/* Every ward's forge stamps its own sigil on the chest plate; a rival host carries another. Drawn on a
   canvas from the ward seed: a ring or a shield, a cross, a bar, chevrons or a wheel, a few pips. */
const SIGIL_GEO = new THREE.PlaneGeometry(1, 1);
const _sm = new THREE.Matrix4();
const SIGIL = { seed: null, tex: [null, null], mats: [null, null] };
function sigilMat(k) {
  if (!SIGIL.mats[k]) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    SIGIL.tex[k] = new THREE.CanvasTexture(c); SIGIL.tex[k].colorSpace = THREE.SRGBColorSpace; SIGIL.tex[k].magFilter = THREE.NearestFilter;
    SIGIL.mats[k] = new THREE.MeshStandardMaterial({ map: SIGIL.tex[k], transparent: true, alphaTest: 0.4, roughness: 0.6, emissive: new THREE.Color('#ff4a2a'), emissiveMap: SIGIL.tex[k], emissiveIntensity: 0.25, polygonOffset: true, polygonOffsetFactor: -2 });
  }
  return SIGIL.mats[k];
}
function sigilFor(seed) {
  if (SIGIL.seed === seed) return;
  SIGIL.seed = seed;
  for (const k of [0, 1]) {
    sigilMat(k);
    const tex = SIGIL.tex[k], x = tex.image.getContext('2d');
    let st = ((seed | 0) * 2654435761 + k * 97 + 13) >>> 0;
    const r = () => ((st = (st * 1664525 + 1013904223) >>> 0) / 4294967296);
    x.clearRect(0, 0, 64, 64);
    x.strokeStyle = x.fillStyle = k ? '#c8743a' : '#e4dccb'; x.lineWidth = 5; x.lineCap = 'square';
    const frame = Math.floor(r() * 3);
    x.beginPath();
    if (frame === 0) x.arc(32, 32, 26, 0, Math.PI * 2);
    else if (frame === 1) { x.moveTo(8, 8); x.lineTo(56, 8); x.lineTo(56, 34); x.lineTo(32, 58); x.lineTo(8, 34); x.closePath(); }
    else { x.moveTo(32, 5); x.lineTo(59, 32); x.lineTo(32, 59); x.lineTo(5, 32); x.closePath(); }
    x.stroke();
    const mark = Math.floor(r() * 4);
    x.beginPath();
    if (mark === 0) { x.moveTo(32, 14); x.lineTo(32, 50); x.moveTo(16, 30); x.lineTo(48, 30); }
    else if (mark === 1) { for (let i = 0; i < 2; i++) { x.moveTo(16, 24 + i * 12); x.lineTo(32, 16 + i * 12); x.lineTo(48, 24 + i * 12); } }
    else if (mark === 2) { x.arc(32, 32, 10, 0, Math.PI * 2); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; x.moveTo(32 + Math.cos(a) * 10, 32 + Math.sin(a) * 10); x.lineTo(32 + Math.cos(a) * 19, 32 + Math.sin(a) * 19); } }
    else { x.moveTo(18, 32); x.lineTo(46, 32); x.moveTo(32, 18); x.lineTo(46, 32); x.lineTo(32, 46); }
    x.stroke();
    const pips = Math.floor(r() * 4);
    for (let i = 0; i < pips; i++) x.fillRect(22 + i * 8, 52, 4, 4);
    tex.needsUpdate = true;
  }
}

// ---------- GPU-instanced humanoid renderer ----------
const GEAR = {}; // shared shield / rocket-rack geometry and materials
/* Materials for the merged bodies (partMesh.js), one set per machine kind and body material: each reads
   its kind's matrix texture. Kept for the page's life, so a new ward compiles nothing. */
const BODY_MATS = new Map();
function bodyMats(type, mat, src, heat) {
  const key = `${type}|${mat}`;
  if (!BODY_MATS.has(key)) {
    const tex = { value: null };
    BODY_MATS.set(key, { tex, draw: usePartTexture(src.clone(), tex), depth: usePartTexture(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), tex), heat: usePartTexture(newHeatMaterial(heat), tex) });
  }
  return BODY_MATS.get(key);
}
const HULL_MATS = new Map(); // the hackable outline, the same way
function hullMat(type) {
  if (!HULL_MATS.has(type)) { const tex = { value: null }, m = outlineMat.clone(); m.onBeforeCompile = outlineMat.onBeforeCompile; m.userData.noHeat = true; HULL_MATS.set(type, { tex, mat: usePartTexture(m, tex) }); }
  return HULL_MATS.get(type);
}
class Instanced {
  constructor(game, type, style, tint, max) {
    this.tpl = buildHumanoid(style);
    this.max = max;
    this.weapons = {};
    // The body: one mesh per material, every part's matrix in a texture (partMesh.js).
    this.bodies = new PartMatrices(this.tpl.parts.length, max);
    const byMat = new Map();
    this.tpl.parts.forEach((p, part) => { (byMat.get(p.mat) || byMat.set(p.mat, []).get(p.mat)).push({ geo: p.mesh.geometry, part, src: p.mesh.material }); });
    this.meshes = [...byMat].map(([mat, list]) => {
      const M = bodyMats(type, mat, list[0].src, HEAT[mat]);
      M.tex.value = this.bodies.texture;
      const im = this.make(mergeByPart(list), M.draw, HEAT[mat], mat === 'chrome' || mat === 'gold' ? tint : null, M.heat);
      im.customDepthMaterial = M.depth;
      return im;
    });
    // Which body region each part hangs off, so a sheared head or arm can be left out per instance.
    const t = this.tpl;
    const regionOf = (piv) => { for (let o = piv; o; o = o.parent) { if (o === t.head) return 'head'; if (o === t.arms[0].sh) return 'armR'; if (o === t.arms[1].sh) return 'armL'; if (o === t.legs[0].hip || o === t.legs[1].hip) return 'legs'; } return 'body'; };
    this.regions = t.parts.map((p) => regionOf(p.pivot));
    // Ward sigil on the chest plate (V2): one instanced quad per host, its emblem drawn from the ward seed.
    t.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(t.chest.matrixWorld).invert(), bb = new THREE.Box3(), tmp = new THREE.Box3();
    t.chest.traverse((o) => { if (!o.isMesh) return; for (let q = o; q && q !== t.chest; q = q.parent) if (q === t.head || t.arms.some((a) => a.sh === q)) return; o.geometry.computeBoundingBox(); tmp.copy(o.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); bb.union(tmp); });
    const front = bb.isEmpty() ? -0.15 : bb.min.z - 0.006, mid = bb.isEmpty() ? 0.05 : (bb.min.y + bb.max.y) / 2 + 0.03;
    this.sigilLocal = new THREE.Matrix4().compose(new THREE.Vector3(0, mid, front), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), new THREE.Vector3(0.17, 0.17, 1));
    this.sigils = [0, 1].map((k) => { const im = new THREE.InstancedMesh(SIGIL_GEO, sigilMat(k), this.max); im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.userData.heat = 0.5; this.gameScene().add(im); return im; });
    // Gear on the chest frame: a shield slab out in front of the off side, a rocket rack on the upper back.
    const back = bb.isEmpty() ? 0.15 : bb.max.z;
    this.shieldLocal = new THREE.Matrix4().compose(new THREE.Vector3(0.12, mid - 0.32, front - 0.3), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.25), new THREE.Vector3(1, 1, 1));
    this.podLocal = new THREE.Matrix4().compose(new THREE.Vector3(0, mid + 0.12, back + 0.14), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
    // Blue hull drawn around machines the hack deck can reach (outline.js); not in the thermal view.
    this.hulls = new PartMatrices(this.tpl.parts.length, max);
    const H = hullMat(type);
    H.tex.value = this.hulls.texture;
    this.outlines = [new THREE.InstancedMesh(mergeByPart(this.tpl.parts.map((p, part) => ({ geo: hullGeo(p.mesh.geometry), part }))), H.mat, this.max)];
    for (const im of this.outlines) { im.count = 0; im.frustumCulled = false; this.gameScene().add(im); }
    this.game = game;
    this.idle = true; // every count starts at 0
  }
  // Built on first use: most kinds never draw a shield or a rack.
  gear(k) {
    this.gearIm ||= {};
    if (!this.gearIm[k]) {
      GEAR.mat ||= new THREE.MeshStandardMaterial({ color: '#3a3e44', metalness: 0.7, roughness: 0.5 });
      GEAR.hot ||= new THREE.MeshStandardMaterial({ color: '#7a2a1a', emissive: '#ff4a1a', emissiveIntensity: 1.2 });
      GEAR.shield ||= new THREE.BoxGeometry(0.62, 1.05, 0.06);
      GEAR.pod ||= mergeGeometries([new THREE.BoxGeometry(0.46, 0.34, 0.26), ...[-0.12, 0.12].map((x) => new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8).rotateX(Math.PI / 2).translate(x, 0.04, 0.14))].map((g) => g.toNonIndexed()));
      this.gearIm[k] = this.make(k === 'shield' ? GEAR.shield : GEAR.pod, k === 'shield' ? GEAR.mat : GEAR.hot, k === 'shield' ? 0.4 : 0.9);
    }
    return this.gearIm[k];
  }
  make(geo, mat, heat, tint, heatMat) {
    const im = new THREE.InstancedMesh(geo, mat, this.max);
    im.count = 0; im.castShadow = true; im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (tint) { const c = new THREE.Color(tint); for (let i = 0; i < this.max; i++) im.setColorAt(i, c); im.userData.tint = tint; }
    im.userData.heat = heat; if (heatMat) im.userData.heatMat = heatMat;
    this.gameScene().add(im);
    this.gameThermal().add(im, heat);
    return im;
  }
  gameScene() { return Instanced.scene; }
  gameThermal() { return Instanced.thermal; }
  weaponMesh(kind) {
    if (!this.weapons[kind]) {
      const w = buildWeapon(kind);
      w.updateMatrixWorld(true);
      // A gun is rigid: its pieces merge into one instanced mesh per material, already in the hand's frame.
      const byMat = new Map();
      w.traverse((o) => { if (o.isMesh) (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(o.geometry.toNonIndexed().applyMatrix4(o.matrixWorld)); });
      this.weapons[kind] = [...byMat].map(([mat, geos]) => ({ im: this.make(mergeGeometries(geos), mat, 0.5) }));
    }
    return this.weapons[kind];
  }
  /* dt > 0 (render frames only) ticks the cosmetic lean/bank layer (bodyFeel.js): never read by AI,
     so replays are untouched. Heavier machines (HEFT) tip less; far ones skip it. */
  pose(e, dt = 0, d2 = 0) {
    const t = this.tpl, a = e.anim;
    let roll = 0;
    if (dt > 0 && e.alive !== false && d2 < FEEL.FEEL_LOD_DIST * FEEL.FEEL_LOD_DIST) {
      const F = e.feel ||= freshFeel(false);
      feelTick(F, dt, e.vel.x, e.vel.z, e.yaw, null, e.stunT > 0 ? 0 : 1 / Math.sqrt(HEFT[e.type] ?? 1));
      feelPose(F, a); roll = feelRoll(F);
    } else if (e.feel) { if (e.feel.init) feelReset(e.feel); feelPose(e.feel, a); }
    // Drawn between AI ticks (smooth.js), not at the raw position the last tick left.
    const D = e.draw, ph = a.phase;
    if (D) { drawPos(D, e.position, t.root.position); a.phase = drawPhase(D, ph); } else t.root.position.copy(e.position);
    t.root.rotation.set(0, D ? drawYaw(D, e.yaw) : e.yaw, roll);
    t.root.scale.setScalar(e.T.scale);
    poseHumanoid(t, a);
    a.phase = ph;
    const f = flinchAt(e.fl, e.mgr?.time);
    if (f) { t.chest.rotation.x += e.fl.x * f; t.chest.rotation.z += e.fl.z * f; t.pelvis.rotation.x += e.fl.x * f * 0.35; t.head.rotation.x += e.fl.x * f * 0.5; }
    t.root.updateMatrixWorld(true);
  }
  render(list, camPos) {
    // Nothing to draw and nothing drawn last frame: counts are already 0, skip the buffer uploads
    // (prewarm builds every kind's renderer, most of them empty most of the time).
    if (!list.length && this.idle) return;
    this.idle = !list.length;
    let n = 0, no = 0, ns = 0, np = 0;
    const wCounts = {}, sg = [0, 0];
    sigilFor(this.game?.world?.seed ?? Instanced.seed ?? 1);
    const now = performance.now(), dt = this.lastT ? Math.min(0.05, (now - this.lastT) / 1000) : 0;
    this.lastT = now;
    for (const e of list) {
      if (n >= this.max) break;
      const d2 = e.position.distanceToSquared(camPos);
      if (d2 > 700 * 700) continue;
      this.pose(e, dt, d2);
      const br = e.broken || 0;
      this.tpl.parts.forEach((p, j) => this.bodies.set(n, j, br && (br & PART_BIT[this.regions[j]]) && this.regions[j] !== 'legs' ? ZERO_M : p.mesh.matrixWorld));
      const paint = e.paint ||= paintOf(e, this.game);
      for (const im of this.meshes) if (im.userData.tint) im.setColorAt(n, paint);
      if (e.hackOutline) { this.tpl.parts.forEach((p, j) => this.hulls.set(no, j, p.mesh.matrixWorld)); no++; }
      { const k = e.host === 1 ? 1 : 0; sg[k] = sg[k] || 0; this.sigils[k].setMatrixAt(sg[k]++, _sm.multiplyMatrices(this.tpl.chest.matrixWorld, this.sigilLocal)); }
      const off = e.plates?.off || 0;
      if (hasShield(e.type, e.id) && !(off & PLATE_BIT.shield) && !(br & PART_BIT.armL)) this.gear('shield').setMatrixAt(ns++, _sm.multiplyMatrices(this.tpl.chest.matrixWorld, this.shieldLocal));
      if (e.T.weapons?.includes('rocket') && !(off & PLATE_BIT.pod)) this.gear('pod').setMatrixAt(np++, _sm.multiplyMatrices(this.tpl.chest.matrixWorld, this.podLocal));
      if (e.weaponModel && !((e.broken || 0) & PART_BIT.armR)) {
        const parts = this.weaponMesh(e.weaponModel);
        const k = wCounts[e.weaponModel] || 0;
        const hand = this.tpl.hand.matrixWorld;
        for (const wp of parts) wp.im.setMatrixAt(k, hand);
        wCounts[e.weaponModel] = k + 1;
      }
      n++;
    }
    this.bodies.upload();
    for (const im of this.meshes) { im.count = n; if (im.userData.tint && im.instanceColor) im.instanceColor.needsUpdate = true; }
    for (const im of this.outlines) im.count = no;
    if (no) this.hulls.upload();
    this.sigils.forEach((im, k) => { im.count = sg[k]; im.instanceMatrix.needsUpdate = true; });
    for (const [k, c] of [['shield', ns], ['pod', np]]) { const im = this.gearIm?.[k]; if (im) { im.count = c; im.instanceMatrix.needsUpdate = true; } }
    for (const [kind, parts] of Object.entries(this.weapons)) for (const wp of parts) { wp.im.count = wCounts[kind] || 0; wp.im.instanceMatrix.needsUpdate = true; }
  }
  // Real meshes in world space for death debris.
  debris(e) {
    this.pose(e);
    return this.tpl.parts.map((p) => {
      const mesh = new THREE.Mesh(p.mesh.geometry, p.mesh.material);
      p.mesh.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
      this.gameScene().add(mesh);
      mesh.userData.keepGeometry = true;
      return mesh;
    });
  }
  dispose() {
    for (const im of [...this.meshes, ...Object.values(this.weapons).flat().map((w) => w.im)]) { this.gameThermal().remove(im); this.gameScene().remove(im); im.dispose(); im.geometry.dispose(); }
    for (const im of this.outlines) { this.gameScene().remove(im); im.dispose(); im.geometry.dispose(); }
    this.bodies.dispose(); this.hulls.dispose();
    for (const im of this.sigils) { this.gameScene().remove(im); im.dispose(); }
    for (const im of Object.values(this.gearIm || {})) { this.gameThermal().remove(im); this.gameScene().remove(im); im.dispose(); }
  }
}

let nextId = 1;

/* Breakable parts (humanoid machines). Hits land on a region by height and side; each region has its
   own share of the machine's hp. A broken region stays broken:
   head  - sense-table sheared: perception range x0.35, aim spread x3; drops a sense-table (silver)
   armR  - gun arm off: the gun is gone, the machine closes to claw; drops the captured Host weapon
   armL  - off arm off: a little less steady; drops actuators (scrap)
   legs  - knee servos shot out: limps at 45% speed, never runs; drops actuators (scrap) */
export { PART_BIT };
export const PART_SHARE = { head: 0.22, armR: 0.3, armL: 0.3, legs: 0.38 };
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
/* Hit reactions. HEFT is how hard a machine is to move: a Reaver is shoved by a rifle round, a
   Siegebreaker barely rocks, the Margrave shrugs. Knockback slides the body through the character
   controller (walls still stop it), the torso flinches away from the shot and springs back, and a
   heavy hit staggers: no stride, no shot, for a moment. */
export const HEFT = { runner: 0.8, walker: 1, sniper: 1, infiltrator: 0.9, crawler: 1.8, heavy: 3.5, commander: 9, hk: 2.2, diver: 0.6, swarmer: 0.4, scout: 0.5, artillery: 4 }; // a Mangonel is planted: it rocks, it doesn't slide
// Damped spring: a snap away from the hit, one small overshoot, settled in about half a second.
// Timed on the AI clock (Enemies.time, seconds), not the wall clock, so replays stay deterministic.
const flinchAt = (fl, now) => { if (!fl) return 0; const t = (now || 0) - fl.t0; return t > 0.7 ? 0 : Math.exp(-t * 7) * Math.cos(t * 13); };
const CAPTURABLE = { plasma: 'wyrmfire', minigun: 'hailgun' };

/* Ground-unit brain. Structure ported from Cult Quarry's role trees (scripts/actors/cultist.gd):
   a selector of guarded sequences, highest priority first. Combat follows Fallout 4's cover loop:
   take cover, pop out and shoot, duck when hit, flank a pinned target, fall back and repair when
   badly hurt, push forward when the target can't be seen from cover. */
function buildTree() {
  const hasTarget = (x) => !!x.target?.alive;
  return sel('root', [
    seq('Rearm', [cond((x) => x.needAmmo), act('Rearming', (x) => x.rearm())]),
    // A Mangonel fires only on a scout's fresh mark, whatever it sees itself.
    seq('Shell', [cond((x) => x.T.artillery && !!x.freshMark()), act('Shelling', (x) => x.shell())]),
    seq('Combat', [cond(hasTarget), sel('fight', [
      // Utility scores (ai/utility.js) pick between the branches that could run: a badly hurt machine
      // always falls back; a wounded one under fire does when retreat outscores the rest.
      seq('Fall back', [cond((x) => x.usesCover && (x.retreat || (!x.repaired && (x.hp < x.maxHp * 0.2 || (x.hp < x.maxHp * 0.6 && x.prefers('retreat')))))), act('Falling back', (x) => x.fallBack())]),
      seq('Call for help', [cond((x) => x.calling || (x.canCallHelp() && ((x.closeRanks > 0 && x.squad?.leader === x) || x.prefers('callHelp')))), act('Calling for help', (x) => x.callHelp())]),
      seq('Flank', [cond((x) => x.flankTo || (x.usesCover && x.flankCd <= 0 && x.cover?.reached && x.seenT > 2
        && (x.mgr.bb.get('flank:' + x.targetKey) ?? x.id) === x.id && x.mgr.engagedOn(x.targetKey) >= 2 && x.prefers('flank'))), act('Flanking', (x) => x.flank())]),
      seq('Flush', [cond((x) => x.canFlush()), act('Throwing grenade', (x) => x.flush())]),
      seq('Suppress', [cond((x) => (x.mgr.time < x.suppressUntil && x.canSuppress(1)) || (x.canSuppress() && x.prefers('suppress'))), act('Suppressing', (x) => x.suppressFire())]),
      seq('Search', [cond((x) => !x.visible && x.seenT > 3 && !x.retreat), act('Searching', (x) => x.search())]),
      seq('Take cover', [cond((x) => x.usesCover && !x.cover?.reached && x.coverRetryT <= 0), act('Moving to cover', (x) => x.takeCover())]),
      seq('Cover fight', [cond((x) => !!x.cover?.reached), act('In cover', (x) => x.coverFight())]),
      act('Engaging', (x) => x.engageOpen()),
    ])]),
    seq('Investigate', [cond((x) => x.heard && x.heardT < 12), act('Investigating', (x) => x.investigate())]),
    act('Patrolling', (x) => x.patrol()),
  ]);
}

// ---------- one enemy ----------
class Enemy {
  constructor(mgr, type, pos, opts = {}) {
    this.mgr = mgr;
    this.type = type;
    this.T = ENEMY_TYPES[type];
    this.swims = !!this.T.amphib; // Siegebreakers walk the canal bottom; Testudos and Fetches swim
    this.id = opts.id ?? nextId++;
    this.proxy = !!opts.proxy;
    this.maxHp = this.T.hp * (opts.hpScale || 1);
    this.hp = this.maxHp;
    this.alive = true;
    this.position = pos.clone();
    this.vel = new THREE.Vector3();
    this.yaw = rand() * Math.PI * 2;
    this.vy = 0;
    this.state = 'wander';
    this.behavior = opts.behavior || null;
    this.anchor = opts.anchor || null;
    this.target = null; this.lastSeen = null; this.seenT = 99;
    this.thinkT = rand() * 0.3; this.idle = rand() * 2; this.stuck = 0; this.strafeT = 0; this.strafeDir = 1;
    this.anim = { phase: rand() * 10, move: 0, aim: 0, run: false, swing: 0 };
    this.buffer = [];
    // Cover AI (Fallout 4 style): hide, pop out to shoot, fall back and repair when hurt.
    this.usesCover = !this.proxy && this.T.kind !== 'flyer' && rand() < (this.T.cover || 0);
    this.cover = null; this.phase = 'hide'; this.phaseT = 0; this.coverRetryT = 0; this.checkT = 0; this.blindPeeks = 0;
    this.suppressT = 0; this.hurtT = 99; this.kb = new THREE.Vector3(); this.staggerT = 0; this.fl = null; this.repaired = false; this.repairT = 0; this.crouch = false;
    this.heard = null; this.heardT = 99; this.flankCd = 4 + rand() * 6; this.action = 'Idle';
    { const TS = sensesOf(type); this.fov = TS.fov < 360 ? TS.fov * Math.PI / 180 : 0; this.sense = senseLabel(TS); } // for the F8 overlay
    this.mind = new MemoryBook(); this.utility = null; this.utilT = 0; this.suppressUntil = 0; this.callCd = 8 + rand() * 8;
    this.bt = this.T.kind !== 'flyer' && !this.proxy ? buildTree(this) : null;
    this.weapons = (opts.weapons || mgr.pickWeapons(this.T)).map((w) => ({ id: w, W: ENEMY_WEAPONS[w], left: ENEMY_WEAPONS[w].burst, cd: rand() * 2, charge: 0, ammo: AMMO[ENEMY_WEAPONS[w].proj] ?? Infinity, full: AMMO[ENEMY_WEAPONS[w].proj] ?? Infinity }));
    // Gear (weakpoints.js): one Ironclad in four bears a shield; a rocket carrier wears a rack that can cook off.
    if (this.T.kind === 'humanoid') {
      this.shieldHp = hasShield(type, this.id) ? SHIELD.hp : 0;
      if (this.shieldHp) this.usesCover = false; // it walks up behind the shield instead of hiding
      this.podHp = POD.hp;
      if (!this.proxy && !this.weapons.some((w) => w.id === 'rocket')) { this.plates = freshPlates(); this.plates.off |= PLATE_BIT.pod; }
    }
    const gunModel = this.weapons.find((w) => GUN_MODELS.includes(w.id));
    this.weaponModel = this.T.kind === 'humanoid' ? (gunModel?.id || (this.proxy ? this.T.weapons.find((w) => GUN_MODELS.includes(w)) : null)) : null;
    this.alt = this.T.alt ? this.T.alt[0] + rand() * (this.T.alt[1] - this.T.alt[0]) : 0;
    const s = this.T.scale || 1;
    if (this.T.kind === 'flyer') {
      this.position.y = Math.max(this.position.y, mgr.game.world.groundAt(pos.x, pos.z) + this.alt);
      this.body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(this.position.x, this.position.y, this.position.z));
      this.collider = own(phys.world.createCollider(R.ColliderDesc.ball(this.T.radius).setCollisionGroups(GROUPS.enemy).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), this.body), 'enemy', this);
      this.centerY = 0;
    } else {
      this.centerY = this.T.kind === 'crawler' ? 0.5 : 0.95 * s;
      this.body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y + this.centerY, pos.z));
      const desc = this.T.kind === 'crawler' ? R.ColliderDesc.cuboid(0.6, 0.38, 0.8) : R.ColliderDesc.capsule(0.62 * s, 0.3 * s);
      this.collider = own(phys.world.createCollider(desc.setCollisionGroups(GROUPS.enemy).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), this.body), 'enemy', this);
    }
    if (this.T.kind !== 'humanoid') {
      this.mesh = this.T.kind === 'crawler' ? buildCrawler() : buildFlyer(this.T.small);
      mgr.game.scene.add(this.mesh);
      mgr.game.thermal.add(this.mesh, 0.85);
    }
    this.sync();
  }

  get center() { return this.position.clone().setY(this.position.y + (this.T.kind === 'flyer' ? 0 : this.centerY)); }
  get eye() { return this.position.clone().setY(this.position.y + (this.T.kind === 'flyer' ? 0 : this.T.kind === 'crawler' ? 0.9 : (this.crouch ? 1.15 : 1.75) * (this.T.scale || 1))); }
  get headY() { return this.position.y + (this.crouch ? 1.0 : 1.55) * (this.T.scale || 1); }
  get forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  // ---------- AI ----------
  // Awareness builds up over time; it depends on distance, line of sight, the target's stance,
  // movement and noise, foliage cover, night and fog. Swarm behaviour skips stealth entirely.
  perceive(dtp = 0.3) {
    const mgr = this.mgr, cfg = mgr.cfg, world = mgr.game.world;
    const beh = this.behavior || cfg.behavior;
    const targets = mgr.targets;
    this.aw ||= {};
    if (this.stunT > 0 || this.blindT > 0) { this.visible = false; return; } // stunned, or a bolt in the sense-table
    if (beh === 'wander' && !(this.aggroT > 0)) { this.target = null; return; }
    const eye = this.eye;
    const night = world.time === 'night' ? world.nightSee ?? 0.5 : world.time === 'dusk' ? 0.8 : 1;
    const fogD = world.fogDensity || 0;
    let best = null, bestScore = Infinity, bestVisible = false;
    const alert = mgr.game.alert?.level(this.position) || 0;
    const TS = sensesOf(this.type), fwd = this.forward, hk = hearK(this.inj || injuries(this));
    const wetAt = (p) => (world.waterLevelAt ? world.waterLevelAt(p.x, p.z) : -Infinity) > p.y;
    const meWet = this.swims && wetAt(eye);
    for (const t of targets) {
      if (t.sunder) { if (t.ref === this || !(this.sunderT > 0) || t.ref.split === this.split) continue; } // a Sundered host: only the other half
      else if (t.rival && (t.ref === this || t.ref.host === this.host)) continue; // our own host
      const key = t.kind + t.id;
      const d = t.pos.distanceTo(eye);
      if (t.rival && d > 70) continue; // rival hosts only fight where their patrols meet
      const S = mgr.senseOf(this); // the ward forge's sense table (parts culture)
      const to = { x: t.pos.x - eye.x, z: t.pos.z - eye.z };
      const range = this.T.detect * 1.3 * S.sight * TS.sight * coneFactor(TS, fwd, to) * (1 + alert * 0.1) * (this.broken & 1 ? 0.35 : 1) * (this.fk?.detect ?? 1);
      let aw = this.aw[key] || 0;
      if (beh === 'swarm' || (this.aggroT > 0 && d < this.T.detect * 2 && aw < 1 && this.aggroKey === key)) aw = Math.max(aw, 1);
      const see = d < range && this.canSee(eye, t.pos, d, TS.thermal);
      if (see) {
        const fog = Math.exp(-fogD * d * 1.4);
        const light = t.lit ? 1 : S.heat || TS.thermal ? Math.max(night, 0.9) : night ** S.night;
        const rate = 2.2 * (t.vis ?? 1) * light * fog * Math.max(0, 1 - d / range) ** 1.2 * (1 + alert * 0.25);
        aw += rate * dtp;
      } else aw -= (this.targetKey === key && this.seenT < this.memory * 0.6 ? 0.08 : 0.3) * dtp; // stays keyed up while searching
      const deaf = mgr.staleWrit; // a stale writ ignores noise until its pattern breaks
      const gunR = 90 * S.hear * TS.hear * hk, stepR = (t.noiseR || 0) * S.hear * TS.hear * hk;
      // Ground vibration (crawlers) and sonar (swimmers): no line of sight needed.
      if (!see && !deaf) {
        const spd = t.vel ? Math.hypot(t.vel.x, t.vel.z) : 0;
        const felt = vibrationRate(TS, d, spd, t.kind !== 'bot' && t.pos.y - world.groundAt(t.pos.x, t.pos.z) < 2.2) + sonarRate(TS, d, wetAt(t.pos) || (meWet && t.kind === 'bot'));
        if (felt > 0) {
          aw += felt * dtp;
          if (!this.target || this.targetKey === key) { const err = d * 0.1; this.heard = t.pos.clone().add(new THREE.Vector3((rand() - 0.5) * err, 0, (rand() - 0.5) * err)); this.heardT = 0; this.mind.note(key, this.heard, t.vel, mgr.time || 0, 'heard'); }
        }
      }
      if (t.noise && d < gunR && !deaf) aw += 0.6 * dtp * (1 - d / gunR); // heard gunfire
      // Hearing: footsteps, sprinting, landings, drone motors. Turns them toward the sound.
      if (!see && stepR && d < stepR && !deaf) {
        aw += 0.5 * dtp * (1 - d / stepR);
        if (!this.target) { const err = d * 0.18; this.heard = t.pos.clone().add(new THREE.Vector3((rand() - 0.5) * err, 0, (rand() - 0.5) * err)); this.heardT = 0; this.heardAir = t.kind === 'bot' && t.pos.y - this.position.y > 3; this.mind.note(key, this.heard, null, mgr.time || 0, 'heard'); }
      }
      aw = Math.max(0, Math.min(1.5, aw));
      this.aw[key] = aw;
      // A target stays a candidate once noticed, or while we're still searching for it.
      if (aw < 1 && !(this.targetKey === key && this.seenT < this.memory)) continue;
      if (this.standT > 0 && (t.kind === 'human' || t.kind === 'bot')) continue; // a forged claim: someone else has this one
      const visible = see && aw >= 1;
      let score = d * (visible ? 1 : 2.5);
      // The old orders name Falconers. Smallfolk and sellswords are only fought when they make trouble.
      if (t.kind === 'merc' && !(this.aggroT > 0)) score *= 2.5;
      // Claim auction: three bidders hold a target; the rest drill unless it is on top of them.
      if (this.targetKey !== key && d > 15 && mgr.engagedOn(key) >= 3) score *= 3;
      if (score < bestScore) { bestScore = score; best = t; bestVisible = visible; }
    }
    if (best) {
      const key = best.kind + best.id;
      if (this.targetKey !== key) { this.reactT = DIFFICULTY[cfg.difficulty].react; this.targetKey = key; }
      this.target = best;
      this.visible = bestVisible;
      if (bestVisible && !this.wasVisible) mgr.alert(this, best.pos, 45);
      if (bestVisible && !this.wasVisible && (best.kind === 'human' || best.kind === 'bot')) sfx.tell(this.type, this.position, 'spot'); // its sting: it has seen you
      if (bestVisible && mgr.staleWrit && (best.kind === 'human' || best.kind === 'bot')) { mgr.staleWrit = false; mgr.game.hud?.toast('The stale writ breaks: the ward wakes', 2200); }
      if (bestVisible) { mgr.bb.put('seen:' + key, { pos: best.pos.clone(), vel: (best.vel || new THREE.Vector3()).clone(), from: this.position.clone(), squad: this.squad }, 3); this.lastVel = (best.vel || new THREE.Vector3()).clone(); }
      if (bestVisible && !this.wasVisible) mgr.game.alert?.raise(this.position, best.kind === 'merc' ? 0.05 : 0.2); // players worry them more than rebels
      // Squadmates only hear about a sighting over short-range radio.
      const shared = !bestVisible && mgr.bb.get('seen:' + key);
      const near = shared && !mgr.game.song?.jammed(this.position) && (shared.from.distanceToSquared(this.position) < SHARE_RANGE * SHARE_RANGE || (this.squad && shared.squad === this.squad)); // squad radio has longer reach
      if (bestVisible || beh === 'swarm') { this.lastSeen = best.pos.clone(); this.seenT = 0; this.searchPts = null; this.mind.note(key, best.pos, best.vel, mgr.time || 0, 'seen'); }
      else if (near) { this.lastSeen = shared.pos.clone(); this.lastVel = shared.vel; this.seenT = Math.min(this.seenT, 1.5); this.searchPts = null; this.mind.note(key, shared.pos, shared.vel, (mgr.time || 0) - 1.5, 'radio'); }
      // Otherwise: no peeking at where the player really is. They search from the last sighting.
    } else { this.visible = false; this.hearFight(TS.hear * hk); }
    this.wasVisible = this.visible;
  }

  // Shared noise (ai/noise.js): an idle machine goes to look at a loud fight it hears, anyone's.
  hearFight(hear) {
    const mgr = this.mgr, board = mgr.game.noise;
    if (!board || mgr.staleWrit || this.standT > 0) return;
    const got = board.heard(this.position, mgr.time || 0, hear * mgr.senseOf(this).hear, { minD: 6 });
    if (!got || (got.n.id === this.noiseId && this.heard && this.heardT < 4)) return;
    const err = got.d * 0.12;
    this.noiseId = got.n.id;
    this.heard = new THREE.Vector3(got.n.x + (rand() - 0.5) * err, got.n.y, got.n.z + (rand() - 0.5) * err);
    this.heardT = 0;
  }

  // Magpie scout: calls in a wave on what it sees, and marks it for Mangonels.
  spot(dt) {
    const mgr = this.mgr, g = mgr.game, t = this.target, now = mgr.time || 0;
    const sees = !!(this.visible && t?.alive && t.kind !== 'enemy' && t.kind !== 'lantern');
    this.call ||= new ScoutCall();
    const r = this.call.update(dt, sees);
    if (r === 'start') {
      if (g.human?.alive && g.human.pos.distanceTo(this.position) < 200) { g.hud?.toast(`${this.T.name} scout is calling you in: down it within 3 s`, 2600); sfx.alarm?.(); }
    } else if (r === 'sent') {
      this.calledAt = now;
      g.alert?.call(this.position);
      if (g.human?.alive && g.human.pos.distanceTo(this.position) < 200) g.hud?.toast(`${this.T.name} got its call out: a hunt wave is coming`, 2400);
    }
    if (sees && (this.markT = (this.markT || 0) - dt) <= 0) { this.markT = MARK_EVERY; (mgr.marks ||= new MarkBoard()).put(t.pos, now, this); }
  }

  freshMark() { return this.mgr.marks?.fresh(this.mgr.time || 0, this.position, this.range) || null; }

  // Mangonel: turn to the newest mark and lob a stone at it.
  shell() {
    const o = this.out, m = this.freshMark();
    if (!m) return FAILURE;
    const pos = new THREE.Vector3(m.x, m.y, m.z);
    o.goal = null; o.face = pos; o.shoot = false;
    this.engage({ pos, vel: new THREE.Vector3(), kind: 'point', alive: true, mark: true, age: m.age }, this.flat(this.position, pos), this.dt);
    return RUNNING;
  }

  canSee(from, to, d, thermal = false) {
    if (!thermal && this.mgr.game.gadgets?.smoked(from, to)) return false; // a smoke pot's cloud (heat shows through it)
    const dir = to.clone().sub(from);
    const hit = raycast(from, dir.normalize(), d, { groups: LOS_GROUPS });
    return !hit || hit.distance > d - 1.5;
  }

  think(dt) {
    const mgr = this.mgr;
    this.beaconT = Math.max(0, (this.beaconT || 0) - dt);
    this.lostT = Math.max(0, (this.lostT || 0) - dt);
    if (this.hackedT > 0) { this.hackedT -= dt; if (this.hackedT <= 0) mgr.game.hud?.toast(`${this.T.name} IFF restored — hostile again`, 1500); return this.thinkHacked(dt); }
    this.seenT += dt; this.heardT += dt; this.hurtT += dt;
    this.suppressT -= dt; this.coverRetryT -= dt; this.flankCd -= dt; this.callCd -= dt;
    this.aggroT = Math.max(0, (this.aggroT || 0) - dt);
    if (this.standT > 0) this.standT -= dt;
    if (this.blindT > 0) this.blindT -= dt;
    if (this.lameT > 0) this.lameT -= dt;
    if (this.unbalT > 0) this.unbalT -= dt;
    if (this.sunderT > 0) this.sunderT -= dt;
    if (this.T.scout) this.spot(dt);
    if (this.skewT > 0) this.skewT -= dt;
    if (this.driftT > 0) this.driftT -= dt;
    if (this.wakeT > 0) { this.wakeT -= dt; if (this.feverT > 0) this.feverT += dt * 0.5; } // Wakefulness: no cool-down, fever runs long
    if (this.stallT > 0 && mgr.isHost) { this.stallT -= dt; if ((this.stallCy = (this.stallCy ?? 1) - dt) <= 0) { this.stallCy = 1; mgr.game.hitEnemy?.(this, this.maxHp * 0.035, new THREE.Vector3(), this.center.clone()); } }
    // Watchdog starved: heartbeat lost, motor cut, reboot; it kneels and rises in a loop.
    if (this.starveT > 0) { this.starveT -= dt; if ((this.starveCy = (this.starveCy ?? 0) - dt) <= 0) { this.starveCy = 6; this.stunT = Math.max(this.stunT || 0, 2.6); this.vel?.set(0, 0, 0); } }
    if (this.feverT > 0 && (this.feverT -= dt) <= 0) { this.stunT = 6; this.vel?.set(0, 0, 0); mgr.game.hud?.toast(`${this.T.name} tripped on heat · rebooting`, 1400); }
    // Lost them for too long: give up and go back to patrolling (still a bit jumpy for a while).
    // Forgets once its memory of the target (ai/memory.js) has faded below the line.
    if (this.target && !this.visible && this.belief()?.conf < FORGET_BELOW) this.forget();
    if ((this.thinkT -= dt) <= 0) { this.perceive(0.3 - this.thinkT); this.thinkT = 0.3; }
    // Target snapshots are rebuilt every frame: refresh ours so we aim at where it is now.
    if (this.target) this.target = mgr.targets.find((x) => x.kind + x.id === this.targetKey) || null;
    this.anim.aim = Math.max(0, this.anim.aim - dt * 2);
    this.dt = dt;
    const o = this.out = { goal: null, run: false, face: null, crouch: false, shoot: false };
    if (this.closeRanks > 0) this.closeRanks -= dt;
    if (this.target && (this.utilT -= dt) <= 0) {
      this.utilT = 0.5; this.inj = injuries(this); this.utility = injuryBias(rate(inputsOf(this), this), this.inj);
      if (this.closeRanks > 0) { const u = this.utility; u.push = Math.min(1, u.push * 1.4 + 0.2); u.flank = Math.min(1, u.flank * 1.3); u.retreat *= 0.3; } // closing ranks: press, don't hide
    }
    else if (!this.target) this.utility = null;
    if (this.bt) this.bt.tick(this);
    else if (this.needAmmo) { this.action = 'Rearming'; this.rearm(); }
    else if (this.target?.alive) { this.action = this.visible ? 'Engaging' : 'Hunting'; this.engageOpen(); }
    else { this.action = 'Patrolling'; this.patrol(); }
    if (this.T.hacker) this.hackDrones(dt);
    // Counter-drone: a machine that keeps fighting a drone may (rarely) trace its control link.
    if (this.target?.kind === 'bot' && this.visible) {
      this.droneT = (this.droneT || 0) + dt;
      if (this.droneT > 6 && !this.traceRolled) { this.traceRolled = true; if (rand() < (this.target.wired ? 0.35 : 0.08)) mgr.game.traceLink?.(this.target.id, this); }
    } else if (!this.target) { this.droneT = 0; this.traceRolled = false; }
    const t = this.target;
    if (o.shoot && t?.alive && this.visible && !this.hj) { this.anim.aim = 1; this.engage(t, t.pos.distanceTo(this.position), dt); }
    return o;
  }

  get memory() {
    const beh = this.behavior || this.mgr.cfg.behavior;
    if (beh === 'swarm' || this.behavior === 'objective') return Infinity; // waves don't give up
    return (MEMORY[this.mgr.cfg.difficulty] || 18) * (beh === 'hunt' ? 1.6 : 1) * (this.anchor ? 0.7 : 1);
  }

  forget() {
    const key = this.targetKey;
    if (key) { this.aw[key] = Math.min(this.aw[key] || 0, 0.35); this.mind.forget(key); } // suspicious: notices you faster next time
    this.target = null; this.targetKey = null; this.lastSeen = null; this.searchPts = null;
    this.aggroT = 0; this.visible = false; this.heard = null;
    this.releaseCover?.();
    this.wp = null; this.idle = 1 + rand() * 2;
    this.lostT = 4; // show a "?" for a moment
  }

  // Lost sight: sweep the area around the last sighting, nudged the way the target was moving,
  // widening the search the longer it goes on.
  search() {
    const o = this.out, dt = this.dt;
    if (!this.lastSeen) return FAILURE;
    const b = this.belief();
    if (!this.searchPts) {
      // First go to where the target was likely heading, then sweep around that guess.
      const v = this.lastVel || new THREE.Vector3();
      const guess = b ? b.guess.clone() : this.lastSeen.clone().addScaledVector(v.clone().setY(0), 1.5);
      if (!this.T.amphib && deepWater(this.mgr.game.world, guess)) guess.copy(this.lastSeen);
      this.searchPts = [guess];
      this.searchI = 0; this.lookT = 0;
    }
    let p = this.searchPts[this.searchI];
    if (!p || this.flat(this.position, p) < 2.5) {
      // Arrived: look around, then pick another spot a bit further out.
      if ((this.lookT += dt) < 1.4) { o.goal = null; this.yaw += dt * 1.8 * (this.id % 2 ? 1 : -1); return RUNNING; }
      this.lookT = 0;
      // The search widens as the trail goes cold (faster for a target that was moving fast).
      const r = b ? Math.max(4, b.radius) : 6 + Math.min(25, this.seenT * 1.2);
      const a = rand() * Math.PI * 2, c = this.searchPts[0];
      p = c.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      if (!this.T.amphib && deepWater(this.mgr.game.world, p)) p = this.lastSeen.clone();
      this.searchPts.push(p); this.searchI = this.searchPts.length - 1;
    }
    o.goal = p; o.run = b ? b.conf > 0.5 : this.seenT < 6; // hurries while the trail is warm
    return RUNNING;
  }

  // What it believes about its current target: last sensed spot, likely spot now, confidence.
  belief() { return this.targetKey ? this.mind.recall(this.targetKey, this.mgr.time || 0, this.memory) : null; }

  /* Utility: true when `option` is (within a hair) the best-rated option and worth doing at all.
     Machines that have no scores yet (no target) never prefer anything. */
  prefers(option) {
    const u = this.utility;
    if (!u) return false;
    const v = u[option] ?? 0;
    if (v < 0.45) return false;
    for (const k in u) if (u[k] > v + 0.05 && this.canDo(k)) return false;
    return true;
  }
  // Whether an option could run right now (an option that can't happen shouldn't block the others).
  canDo(option) {
    switch (option) {
      case 'retreat': return this.usesCover && !this.repaired;
      case 'cover': return this.usesCover && !this.cover?.reached;
      case 'flank': return this.usesCover && this.flankCd <= 0 && !!this.cover?.reached;
      case 'suppress': return this.canSuppress();
      case 'callHelp': return this.canCallHelp();
      case 'push': return !!this.target;
      default: return false;
    }
  }

  // Suppressing fire: rake the last sighting while the target is out of view, so it keeps its head down.
  canSuppress(slack = 0) {
    return !this.visible && !!this.lastSeen && this.seenT < 3 + slack && !this.needAmmo && this.T.kind === 'humanoid'
      && this.weapons.some((w) => w.ammo > 0 && ['bolt', 'hitscan', 'rocket'].includes(w.W.proj));
  }
  suppressFire() {
    const o = this.out;
    // Commit to a burst so it doesn't flicker between suppressing and re-taking cover.
    if (!(this.mgr.time < this.suppressUntil)) this.suppressUntil = this.mgr.time + 2.5;
    if (this.cover?.reached) { const c = this.cover; o.goal = c.peek ? new THREE.Vector3(c.peek.x, c.pos.y, c.peek.y) : c.pos; }
    o.face = this.lastSeen; this.anim.aim = 1;
    this.engage({ pos: this.lastSeen.clone().add(new THREE.Vector3(0, 0.6, 0)), vel: new THREE.Vector3(), kind: 'point', alive: true }, this.lastSeen.distanceTo(this.position), this.dt);
    return RUNNING;
  }

  // Call for help: stand and radio for ~1.5 s, then the ward's machines within earshot come, and the
  // sector's alert rises (which can bring a hunt wave).
  canCallHelp() {
    return this.callCd <= 0 && !!this.target && this.T.kind !== 'flyer' && !this.mgr.game.song?.jammed(this.position);
  }
  callHelp() {
    const o = this.out, mgr = this.mgr;
    if (!this.calling) { this.calling = 1.5; mgr.bb.put('help:' + this.id, this.threatPos(), 20); }
    o.crouch = !!this.cover?.reached; o.face = this.threatPos();
    if ((this.calling -= this.dt) > 0) return RUNNING;
    this.calling = 0; this.callCd = 30;
    const at = this.threatPos();
    mgr.alert(this, at, 120);
    mgr.game.alert?.raise(this.position, 0.6);
    for (const e of mgr.list) if (e !== this && e.alive && !e.proxy && !e.target && e.position.distanceTo(this.position) < 120) { e.heard = at.clone(); e.heardT = 0; e.behavior ||= null; }
    return SUCCESS;
  }

  // A target hiding behind cover near us gets a grenade lobbed at its last position.
  canFlush() {
    if (this.visible || !this.lastSeen || this.seenT < 3 || this.seenT > 12 || this.T.kind !== 'humanoid') return false;
    if ((this.flushCd || 0) > this.mgr.time || this.type === 'runner' || this.mgr.game.song?.jammed(this.position)) return false;
    const d = this.flat(this.position, this.lastSeen);
    if (d < 8 || d > 35) return false;
    const key = 'flush:' + (this.squad?.id ?? this.id);
    if (this.mgr.bb.get(key)) return false;
    return true;
  }
  flush() {
    const mgr = this.mgr;
    mgr.bb.put('flush:' + (this.squad?.id ?? this.id), 1, 14);
    this.flushCd = mgr.time + 20;
    const from = this.eye.addScaledVector(this.forward, 0.4);
    const to = this.lastSeen.clone();
    const T = Math.max(0.8, from.distanceTo(to) / 14);
    const vel = to.clone().sub(from).divideScalar(T); vel.y = (to.y - from.y + 0.5 * 9.81 * T * T) / T;
    mgr.fire.spawn('frag', from, vel, { splash: 6, dmg: 70, fuse: T + 0.6 });
    this.anim.swing = 1.2;
    this.out.face = to;
    return SUCCESS;
  }

  // Out of ammo: break off and go back to the factory to rearm.
  rearm() {
    const wf = this.mgr.game.warfront, o = this.out;
    const f = wf?.rearmDoor ? wf.rearmDoor(this) : wf?.factoryDoor;
    if (!f && wf?.works?.length) { this.needAmmo = false; return FAILURE; } // every forge hall slain: no shot to be had
    if (!f) { for (const w of this.weapons) w.ammo = w.full ?? AMMO[w.W.proj] ?? Infinity; this.needAmmo = false; return SUCCESS; }
    if (this.flat(this.position, f) > 10) { o.goal = f; o.run = true; this.rearmT = 0; return RUNNING; }
    if ((this.rearmT = (this.rearmT || 0) + this.dt) > 3) {
      for (const w of this.weapons) w.ammo = w.full ?? AMMO[w.W.proj] ?? Infinity;
      this.needAmmo = false; this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.5);
      return SUCCESS;
    }
    return RUNNING;
  }

  // ---- hacked by a player or NPC hacker: fights the other machines for a while ----
  thinkHacked(dt) {
    const mgr = this.mgr, o = this.out = { goal: null, run: false, face: null, crouch: false, shoot: false };
    if ((this.hkThinkT = (this.hkThinkT || 0) - dt) <= 0) {
      this.hkThinkT = 0.4;
      let best = null, bd = this.T.detect;
      const eye = this.eye;
      for (const e of mgr.list) {
        if (e === this || !e.alive || e.hackedT > 0 || e.proxy) continue;
        const d = e.center.distanceTo(eye);
        if (d < bd && this.canSee(eye, e.center, d)) { bd = d; best = e; }
      }
      this.hkTarget = best;
    }
    const t = this.hkTarget;
    if (t?.alive) {
      const d = t.position.distanceTo(this.position);
      o.face = t.center; this.anim.aim = 1;
      if (d > 40) { o.goal = t.position; o.run = true; }
      if ((this.hkCd = (this.hkCd || 0) - dt) <= 0) {
        const W = this.weapons[0]?.W;
        const melee = !W || W.proj === 'melee' || W.proj === 'kamikaze';
        if (!melee || d < 2.5) {
          this.hkCd = melee ? 1 : Math.max(0.25, (W.pause || 1) / Math.max(1, W.burst || 1) + 0.15);
          const from = this.eye.addScaledVector(this.forward, 0.5);
          mgr.game.combat.tracer(from, t.center, 0x6bff9a, 0.09);
          if (rand() < 0.7) mgr.damage(t, (W?.dmg || 20) * (melee ? 1 : 1.2), t.center.sub(from).setLength(2), t.center, 'hack');
        }
      }
    } else o.goal = this.wanderGoal(dt);
    return o;
  }

  // ---- T-Infiltrator: breaks into player drones' control links ----
  hackDrones(dt) {
    const mgr = this.mgr, g = mgr.game, o = this.out;
    this.hjCd = (this.hjCd || 0) - dt;
    if (this.hj) {
      const t = mgr.targets.find((x) => x.kind === 'bot' && x.id === this.hj.id);
      const d = t ? t.pos.distanceTo(this.eye) : Infinity;
      if (!t || d > 70 || !this.canSee(this.eye, t.pos, d)) { if ((this.hj.lost += dt) > 1.5) return this.dropHack(true); }
      else this.hj.lost = 0;
      this.hj.t += dt;
      o.goal = null; o.shoot = false; o.crouch = true; if (t) o.face = t.pos;
      if (rand() < dt * 6 && t) g.combat.tracer(this.eye, t.pos, 0xff3b3b, 0.06);
      if (this.hj.t >= this.hj.eta) { g.droneHijack(this.hj.id, this.id, 10); this.hj = null; this.hjCd = 22; }
      return;
    }
    if (this.hjCd > 0 || this.stunT > 0) return;
    for (const t of mgr.targets) {
      if (t.kind !== 'bot' || t.wired || t.sealed) continue; // fibre or a Sealed Tether: no way in
      const d = t.pos.distanceTo(this.eye);
      if (d < 55 && this.canSee(this.eye, t.pos, d)) { const eta = 4.5 * (t.hard || 1); this.hj = { id: t.id, t: 0, eta, lost: 0 }; g.droneIntrusion(t.id, this.id, eta, this.position); break; }
    }
  }
  dropHack(lost) {
    if (!this.hj) return;
    this.mgr.game.droneIntrusionEnd(this.hj.id, this.id, lost ? 'lost' : 'hop');
    this.hj = null; this.hjCd = 6;
  }

  // ---------- behavior-tree leaves ----------
  // A gunner whose gun arm is gone fights like a Reaver: it closes to claw range instead of holding off.
  get meleeOnly() { return this.weapons.length > 0 && this.weapons.every((w) => w.W.proj === 'melee' || w.W.proj === 'kamikaze'); }
  get keep() { return this.T.keep[1] > 2 && this.meleeOnly ? [0, 1.3] : this.T.keep; }
  get kMin() { return this.keep[0]; }
  get kMax() { return this.keep[1]; }
  get range() {
    let r = 0;
    for (const w of this.weapons) if (w.W.proj !== 'melee' && w.W.proj !== 'kamikaze') r = Math.max(r, w.W.range);
    return r || 60;
  }
  threatPos() { const t = this.target; return (this.visible || !this.lastSeen ? t.pos : this.lastSeen).clone(); }
  threatEye() { return this.threatPos().add(new THREE.Vector3(0, 0.6, 0)); }
  flat(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
  // Where the squad already presses the target from (mean position of engaged mates, else itself):
  // a flanker looks for spots round the far side of that.
  squadFront() {
    const m = (this.squad?.members || []).filter((o) => o !== this && o.alive && o.targetKey === this.targetKey);
    if (!m.length) return this.position;
    const p = new THREE.Vector3();
    for (const o of m) p.add(o.position);
    return p.divideScalar(m.length);
  }
  claimed(key) { const o = this.mgr.bb.get('cover:' + key); return o !== null && o !== this.id; }
  claim(c) { this.mgr.bb.put('cover:' + c.key, this.id, 60); }
  releaseCover() {
    if (this.cover) this.mgr.bb.delete('cover:' + this.cover.key);
    if (this.retreat?.key) this.mgr.bb.delete('cover:' + this.retreat.key);
    if (this.flankTo) { this.mgr.bb.delete('cover:' + this.flankTo.key); this.mgr.bb.delete('flank:' + this.targetKey); }
    this.cover = null; this.retreat = null; this.flankTo = null;
  }
  // Cover search, rate-limited across all machines. Returns undefined when out of budget this frame.
  findCover(opts) {
    const mgr = this.mgr;
    if (!mgr.cover) return null;
    if (mgr.coverBudget <= 0) return undefined;
    mgr.coverBudget--;
    const crowd = (this.squad?.members || []).filter((m) => m !== this && m.alive).map((m) => m.cover?.pos || m.position);
    // Skip the building (or post) it just got stuck trying to reach: the path there is blocked.
    const bad = this.badCover && this.badCover.until > (mgr.time || 0) ? this.badCover.key.split(':')[0] : null;
    return mgr.cover.find(this.position, this.threatEye(), { claimed: (k) => (bad !== null && k.split(':')[0] === bad) || this.claimed(k), crowd, ...opts });
  }

  // Badly hurt: break off, run to cover away from the threat and self-repair once (Fallout's stimpak).
  fallBack() {
    const o = this.out, dt = this.dt;
    if (!this.retreat) {
      const c = this.findCover({ away: true, profile: 'retreat', searchR: 40, minD: 20, maxD: 500, rays: 5 });
      if (c === undefined) return this.engageOpen();
      this.cover && this.mgr.bb.delete('cover:' + this.cover.key);
      this.cover = null;
      if (c) { this.claim(c); this.retreat = c; }
      else {
        const away = this.position.clone().sub(this.threatPos()).setY(0).setLength(18);
        this.retreat = { pos: this.position.clone().add(away), open: true };
      }
      this.moveT = 0;
    }
    const d = this.flat(this.position, this.retreat.pos);
    if (d > 1.2 && (this.moveT += dt) < 10) { o.goal = this.retreat.pos; o.run = true; return RUNNING; }
    o.crouch = true;
    o.face = this.threatPos();
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.1 * dt);
    this.repairT += dt;
    if (this.repairT > 6 || this.hp >= this.maxHp * 0.7) {
      this.repaired = true;
      if (!this.retreat.open) { this.cover = this.retreat; this.cover.reached = true; this.phase = 'hide'; this.phaseT = 0.5; }
      this.retreat = null;
    }
    return RUNNING;
  }

  // One machine per target swings wide to a cover spot at an angle while the rest pin it down.
  flank() {
    const o = this.out, mgr = this.mgr, key = 'flank:' + this.targetKey;
    if (!this.flankTo) {
      mgr.bb.put(key, this.id, 15);
      const c = this.findCover({ flankFrom: this.squadFront(), profile: 'flank', searchR: 45, minD: Math.max(8, this.kMin * 0.6), maxD: this.range * 0.9, ideal: (this.kMin + this.kMax) / 2, needPeek: true, rays: 5 });
      if (c === undefined) return RUNNING;
      if (!c) { this.flankCd = 10; mgr.bb.delete(key); return FAILURE; }
      this.releaseCover();
      this.claim(c);
      this.flankTo = c; this.moveT = 0;
    }
    const d = this.flat(this.position, this.flankTo.pos);
    if ((this.moveT += this.dt) > 14) { this.releaseCover(); mgr.bb.delete(key); this.flankCd = 12; return FAILURE; }
    if (d > 0.9) { o.goal = this.flankTo.pos; o.run = true; return RUNNING; }
    this.cover = this.flankTo; this.cover.reached = true; this.flankTo = null;
    this.phase = 'peek'; this.phaseT = 2.5; this.flankCd = 18;
    mgr.bb.delete(key);
    return SUCCESS;
  }

  // Pick a cover spot near the fight (or further forward when advancing) and run to it.
  takeCover() {
    const o = this.out;
    if (!this.cover) {
      if (this.prefers('push')) this.advance = true; // a cold trail or a far target: move up
      const d = this.flat(this.position, this.threatPos());
      const reach = Math.min(this.kMax, this.range * 0.85);
      const ideal = this.advance ? Math.max(this.kMin, Math.min(d * 0.6, reach)) : THREE.MathUtils.clamp(d, this.kMin, reach);
      const profile = this.type === 'sniper' || this.role === 'overwatch' ? 'overwatch' : this.advance ? 'advance' : 'cover';
      const c = this.findCover({ ideal, profile, minD: Math.max(this.kMin * 0.7, 6), maxD: this.range * 0.95, searchR: this.type === 'sniper' ? 45 : this.advance ? 35 : 25, needPeek: true, rays: profile === 'cover' ? 4 : 6 });
      if (c === undefined) { this.coverRetryT = 0.2; return FAILURE; }
      this.advance = false;
      if (!c) { this.coverRetryT = 2.5; return FAILURE; }
      this.claim(c);
      this.cover = c; c.reached = false; this.moveT = 0;
    }
    if ((this.moveT += this.dt) > 10) { this.releaseCover(); this.coverRetryT = 2; return FAILURE; }
    const d = this.flat(this.position, this.cover.pos);
    if (d < 0.9) { this.cover.reached = true; this.phase = 'hide'; this.phaseT = 0.4 + rand(); return SUCCESS; }
    o.goal = this.cover.pos; o.run = d > 3;
    return RUNNING;
  }

  // In cover: crouch, then pop out to the peek spot and shoot, then duck back.
  coverFight() {
    const o = this.out, dt = this.dt, c = this.cover, t = this.target;
    if ((this.checkT -= dt) <= 0) {
      this.checkT = 1 + rand() * 0.5;
      if (this.mgr.cover && !this.mgr.cover.covered(c.pos, c.low || this.phase === 'hide', this.threatEye())) {
        this.releaseCover(); this.coverRetryT = 0; return FAILURE; // flanked: find new cover
      }
    }
    if (this.phase === 'hide') {
      o.goal = c.pos; o.crouch = true; o.face = this.threatPos();
      if (this.suppressT > 0) this.phaseT = Math.max(this.phaseT, 0.5);
      if ((this.phaseT -= dt) <= 0) { this.phase = 'peek'; this.phaseT = this.type === 'sniper' ? 3.5 : 1.8 + rand() * 1.4; this.peekSaw = false; }
      return RUNNING;
    }
    o.goal = c.peek ? new THREE.Vector3(c.peek.x, c.pos.y, c.peek.y) : c.pos;
    o.face = this.threatPos(); o.shoot = true;
    if (this.visible) this.peekSaw = true;
    if (this.hurtT < 0.3) this.phaseT = Math.min(this.phaseT, 0.15); // took a hit: duck
    if ((this.phaseT -= dt) <= 0) {
      this.phase = 'hide';
      this.phaseT = (this.type === 'heavy' ? 0.6 : 0.9) + rand() * 1.6;
      this.blindPeeks = this.peekSaw ? 0 : this.blindPeeks + 1;
      if (this.blindPeeks >= 2 || this.flat(this.position, t.pos) > this.kMax * 1.3) {
        this.blindPeeks = 0; this.releaseCover(); this.advance = true; this.coverRetryT = 0; // push forward
      }
    }
    return RUNNING;
  }

  // Fight in the open (no cover nearby, melee units, flyers).
  engageOpen() {
    const o = this.out, t = this.target, dt = this.dt;
    const d = t.pos.distanceTo(this.position);
    const [kMin, kMax] = this.keep;
    const see = this.visible;
    if (!see || d > kMax) { o.goal = this.lastSeen || t.pos; o.run = d > kMax * 1.5 || kMax < 2; }
    else if (d < kMin) o.goal = this.position.clone().sub(t.pos).setLength(10).add(this.position);
    else if (this.T.kind === 'humanoid' && (this.type === 'walker' || this.usesCover)) {
      if ((this.strafeT -= dt) <= 0) { this.strafeT = 2 + rand() * 2; this.strafeDir = rand() < 0.5 ? -1 : 1; }
      const side = new THREE.Vector3(-this.forward.z, 0, this.forward.x).multiplyScalar(this.strafeDir * 6);
      o.goal = this.position.clone().add(side);
    }
    if (see) { o.face = t.pos; o.shoot = true; }
    return RUNNING;
  }

  investigate() {
    const o = this.out;
    o.goal = this.heard; o.run = this.heardT < 4;
    if (this.heardAir) o.face = this.heard.clone().setY(this.heard.y + 8); // look up toward drone motors
    if (this.flat(this.position, this.heard) < 3) { this.heard = null; return SUCCESS; }
    return RUNNING;
  }

  patrol() {
    if (this.cover || this.retreat) this.releaseCover();
    this.repaired = this.hp > this.maxHp * 0.6 ? false : this.repaired;
    const mgr = this.mgr;
    if (mgr.objective && (this.behavior === 'objective' || mgr.cfg.behavior === 'swarm')) this.out.goal = mgr.objective;
    else if (this.squad && this.squad.leader !== this && this.squad.leader?.alive) {
      // Formation: hold a slot behind and to the side of the leader.
      const L = this.squad.leader, slot = this.squad.members.indexOf(this);
      const side = slot % 2 ? 1 : -1, back = 3 + Math.floor(slot / 2) * 3;
      const off = new THREE.Vector3(side * 3, 0, back).applyAxisAngle(new THREE.Vector3(0, 1, 0), L.yaw);
      this.out.goal = L.position.clone().add(off);
      this.out.run = this.flat(this.position, this.out.goal) > 12;
    }
    else this.out.goal = this.wanderGoal(this.dt);
    return RUNNING;
  }

  wanderGoal(dt) {
    const world = this.mgr.game.world;
    // A stale writ: every machine keeps the post its old order gave it.
    // A sentry (holdPost) does the same: it stands its ground until something draws it off.
    if ((this.mgr.staleWrit || this.holdPost) && !this.anchor) { this.post ||= this.position.clone(); return this.flat(this.position, this.post) > 2.5 ? this.post : null; }
    if (!this.wp || this.position.distanceTo(this.wp) < 2.5) {
      if ((this.idle -= dt) > 0) return null;
      const base = this.anchor || this.position;
      // Walkers keep to the machine roads (bare arterials) when one is near; the overgrown side streets
      // see them less. Any good point is the fallback.
      const roads = this.T.kind !== 'flyer' && world.machineRoad;
      // Road machines patrol over the overpasses too: now and then a point up on a deck nearby (the
      // deck graph takes them up the ramp: src/ai/decks.js).
      if (roads && !this.anchor && world.overpasses?.length) {
        const o = world.overpasses.find((q) => Math.hypot((q.a.x + q.b.x) / 2 - base.x, (q.a.z + q.b.z) / 2 - base.z) < 90);
        if (o && rand() < 0.3) {
          const t = 0.15 + rand() * 0.7;
          this.wp = new THREE.Vector3(o.a.x + (o.b.x - o.a.x) * t, o.y, o.a.z + (o.b.z - o.a.z) * t);
          this.idle = 1 + rand() * 3;
          return this.wp;
        }
      }
      let fall = null;
      const streetK = this.mgr.game.wardMode?.street || 1; // Sundered/Long Dark: danger reckons along roads
      for (let i = 0; i < (roads ? Math.round(14 * streetK) : 6); i++) {
        const a = rand() * Math.PI * 2, d = this.anchor ? 5 + rand() * 25 : 15 + rand() * 45;
        const p = base.clone().add(new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d));
        const B = this.mgr.game.world.bounds || 330;
        if (Math.abs(p.x) > B || Math.abs(p.z) > B) continue;
        if (this.T.kind !== 'flyer' && !this.T.amphib && deepWater(world, p)) continue;
        if (roads && !world.machineRoad(p.x, p.z)) { fall ||= p; continue; }
        this.wp = p; fall = null; break;
      }
      if (fall) this.wp = fall;
      this.idle = 1 + rand() * 3;
    }
    return this.wp;
  }

  engage(t, d, dt) {
    const mgr = this.mgr, diff = DIFFICULTY[mgr.cfg.difficulty];
    if ((this.reactT -= dt) > 0) return;
    const toT = t.pos.clone().sub(this.position); toT.y = 0;
    const facing = this.T.kind === 'flyer' || this.forward.angleTo(toT.normalize()) < 30 * DEG;
    for (const w of this.weapons) {
      const W = w.W;
      w.cd -= dt;
      if (W.proj === 'shell' && t.mark && w.cd <= 1 && w.cd + dt > 1) sfx.tell(this.type, this.position, 'windup'); // the winch, a second before the stone
      if (d > W.range * (W.proj === 'melee' || W.proj === 'kamikaze' ? 1 : 1.05) || !facing) { w.charge = 0; continue; }
      if (w.cd > 0 || w.ammo <= 0) continue;
      if (W.proj === 'shell' && !t.mark) continue; // a Mangonel is blind without a spotter's mark
      if (t.kind === 'point' && (W.proj === 'melee' || W.proj === 'kamikaze' || W.proj === 'emp')) continue; // suppressing fire: guns only
      if (W.proj === 'rail' && w.charge < W.charge) {
        if (w.charge === 0) sfx.tell(this.type, this.position, 'windup'); // the rail's whine
        w.charge += dt;
        mgr.laser(this, t.pos);
        continue;
      }
      this.fire(w, t, d, diff);
      mgr.game.noise?.emit(this.position, loudness(W), mgr.time || 0, 'machine'); // other machines and crews hear the fight
      w.charge = 0;
      w.left--;
      if (--w.ammo <= 0 && this.weapons.every((x) => x.ammo <= 0 || x.W.proj === 'melee' || x.W.proj === 'kamikaze')) this.needAmmo = true;
      if (w.left <= 0) { w.left = W.burst; w.cd = W.pause * (0.8 + rand() * 0.4); } else w.cd = W.gap;
      if (!this.alive) return;
      break; // one weapon per tick
    }
  }

  fire(w, t, d, diff) {
    const W = w.W, mgr = this.mgr, fire = mgr.fire;
    if (t.kind === 'enemy') {
      const from = this.eye.addScaledVector(this.forward, 0.5);
      mgr.game.combat.tracer(from, t.pos, 0xff9a5a, 0.07);
      if (rand() < 0.55) mgr.damage(t.ref, (W.dmg || 10) * diff.dmg, t.pos.clone().sub(from).setLength(1), t.pos, null);
      return;
    }
    if (t.kind === 'lantern') {
      // Lanterns are small and still: resolve the shot directly.
      const from = this.eye.addScaledVector(this.forward, 0.5);
      mgr.game.combat.tracer(from, t.pos, 0xff9a5a, 0.07);
      if (W.proj === 'melee' || W.proj === 'kamikaze' || rand() < 0.6) mgr.game.damageTarget(t, Math.max(8, (W.dmg || 10) * diff.dmg), 'Shot out', { from: this.position });
      if (W.proj === 'kamikaze') { mgr.game.enemyBlast(this.position.clone(), W.splash, (W.dmg || 0) * diff.dmg, 'Hornet'); mgr.kill(this, null, null, true, true); }
      return;
    }
    const muzzle = this.T.kind === 'flyer' ? this.position.clone().add(new THREE.Vector3(0, -0.4, 0)) : this.eye.addScaledVector(this.forward, 0.5).add(new THREE.Vector3(0, -0.25, 0));
    const travel = W.speed ? d / W.speed : 0;
    const aim = t.pos.clone().addScaledVector(t.vel || new THREE.Vector3(), travel * diff.lead);
    const dir = aim.sub(muzzle).normalize();
    const spread = ((W.spread || 0) + diff.spread) * (this.broken & 1 ? 3 : 1) * (this.broken & 4 ? 1.3 : 1) * (this.unbalT > 0 ? 3.5 : 1) * (this.driftT > 0 ? 2 : 1) * (this.fk?.spread ?? 1);
    dir.add(new THREE.Vector3((rand() - 0.5), (rand() - 0.5), (rand() - 0.5)).multiplyScalar(Math.tan(spread * DEG) * 2)).normalize();
    // Against human NPCs machines hit at most ~75% of the time: a miss goes wide.
    if (t.kind === 'merc' && rand() > 0.75) dir.add(new THREE.Vector3(rand() - 0.5, rand() * 0.3, rand() - 0.5).multiplyScalar(0.25)).normalize();
    const dmg = (W.dmg || 0) * diff.dmg;
    switch (W.proj) {
      case 'bolt': fire.spawn('bolt', muzzle, dir.multiplyScalar(W.speed), { dmg }); break;
      case 'rocket': fire.spawn('rocket', muzzle, dir.multiplyScalar(W.speed), { dmg, splash: W.splash, target: t, homing: W.homing }); break;
      case 'emp': { const v = dir.multiplyScalar(W.speed); v.y += 4; fire.spawn('emp', muzzle, v, { splash: W.splash }); break; }
      case 'hitscan': fire.hitscan(muzzle, dir, W.range, dmg, 'line'); break;
      case 'rail': fire.hitscan(muzzle, dir, W.range, dmg, 'rail'); break;
      case 'melee': this.anim.swing = 1.2; mgr.game.damageTarget(t, dmg, 'Torn apart', { part: ['torso', 'torso', 'armL', 'armR', 'head'][Math.floor(rand() * 5)], from: this.position }); break;
      case 'shell': {
        // Lobbed over walls onto the mark, scattered by the mark's age and the range.
        const sc = scatterOf(t.age || 0, d), land = t.pos.clone().add(new THREE.Vector3((rand() - 0.5) * 2 * sc, 0, (rand() - 0.5) * 2 * sc));
        land.y = mgr.game.world.groundAt(land.x, land.z);
        const v = shellVelocity(muzzle, land);
        fire.spawn('rocket', muzzle, new THREE.Vector3(v.x, v.y, v.z), { dmg, splash: W.splash, ballistic: true, life: v.T + 0.5 });
        break;
      }
      case 'kamikaze': mgr.game.enemyBlast(this.position.clone(), W.splash, dmg, 'Hornet'); mgr.kill(this, null, null, true, true); break;
      default: break;
    }
  }

  // ---------- movement ----------
  update(dt) {
    if (this.proxy) return this.interpolate(dt);
    if (this.stunT > 0) {
      this.stunT -= dt;
      if (this.T.kind === 'flyer') { this.vel.y -= 9.8 * dt; this.position.addScaledVector(this.vel, dt); const gy = this.mgr.game.world.groundAt(this.position.x, this.position.z) + 0.5; if (this.position.y < gy) { this.mgr.kill(this, null, null, false, true); return; } this.body.setNextKinematicTranslation(this.position); }
      this.anim.aim = 0; this.anim.move = 0;
      this.sync(dt);
      return;
    }
    if (this.tether) return this.tethered(dt);
    const { goal, run, face, crouch } = this.think(dt);
    if (!this.alive) return;
    if (this.T.kind === 'flyer') return this.fly(dt, goal, face);
    this.setCrouch(crouch && this.T.kind === 'humanoid');
    const ctl = this.mgr.controller;
    let vel = new THREE.Vector3();
    const speed = (this.crouch ? this.T.walk * 0.5 : run && !(this.broken & 8) ? this.T.run : this.T.walk) * (this.feverT > 0 ? 0.45 : 1) * (this.stallT > 0 ? 0.6 : 1) * (this.wakeT > 0 && this.wakeT < 40 ? 0.75 : 1) * (this.lameT > 0 ? (this.broken & 8 ? 0.45 : 0.5) : 1) * (this.fk?.speed ?? 1);
    this.staggerT -= dt;
    if (goal && this.staggerT <= 0) {
      // Route around buildings and fences instead of walking straight into them.
      const step = navSteer(this.mgr.game.nav, this, goal, dt);
      const dir = step.clone().sub(this.position); dir.y = 0;
      if (dir.lengthSq() > 0.25) vel = dir.normalize().multiplyScalar(speed);
    }
    const lookAt = face || (vel.lengthSq() > 0.01 ? this.position.clone().add(vel) : null);
    if (lookAt) {
      const want = Math.atan2(-(lookAt.x - this.position.x), -(lookAt.z - this.position.z));
      const dy = ((want - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.yaw += Math.sign(dy) * Math.min(Math.abs(dy), 3 * dt);
      if (!face && Math.abs(dy) > 1) vel.multiplyScalar(0.3);
    }
    this.vy = Math.max(-20, this.vy - 9.81 * dt);
    const desired = { x: (vel.x + this.kb.x) * dt, y: this.vy * dt, z: (vel.z + this.kb.z) * dt };
    if (this.kb.lengthSq() > 1e-4) this.kb.multiplyScalar(Math.exp(-6 * dt)); else this.kb.set(0, 0, 0);
    ctl.computeColliderMovement(this.collider, desired, R.QueryFilterFlags.EXCLUDE_SENSORS);
    const mv = ctl.computedMovement();
    if (ctl.computedGrounded()) {
      if (this.vy < -10 && this.mgr.isHost) this.mgr.damage(this, (-this.vy - 8) * 12, new THREE.Vector3(0, 2, 0), this.position.clone(), this.droppedBy || null);
      this.vy = 0;
      // A hard landing can kill it right here; its body is gone, so touching it would panic Rapier.
      if (!this.alive) return;
    }
    const tr = this.body.translation();
    const next = { x: tr.x + mv.x, y: tr.y + mv.y, z: tr.z + mv.z };
    this.body.setNextKinematicTranslation(next);
    this.position.set(next.x, next.y - this.centerY, next.z);
    this.vel.set(mv.x / dt, mv.y / dt, mv.z / dt);
    const want = Math.hypot(desired.x, desired.z), got = Math.hypot(mv.x, mv.z);
    if (want > 0.001 && got < want * 0.3) {
      // Blocked by a closed gate: bash it down.
      const gate = this.mgr.isHost && this.T.kind !== 'flyer' ? this.mgr.game.gates?.closedNear(this.position, 3.5) : null;
      if (gate && this.stuck > 0.4) { this.mgr.game.gates.damage(gate, (this.type === 'heavy' ? 80 : 35) * dt, false); this.anim.swing = 1; }
      if ((this.stuck += dt) > (gate ? 6 : 1.2)) {
      this.wp = null; this.idle = 0; this.stuck = 0; if (this.lastSeen) this.lastSeen = null;
      if (this.cover && !this.cover.reached) { this.badCover = { key: this.cover.key, until: (this.mgr.time || 0) + 20 }; this.releaseCover(); this.coverRetryT = 1.5; }
    } }
    else this.stuck = 0;
    if (this.position.y < -60) this.mgr.kill(this, null, null, true);
    this.animate(dt, got / dt, run);
  }

  // Crouching shrinks the capsule so low cover actually stops shots.
  setCrouch(on) {
    if (on === this.crouch) return;
    this.crouch = on;
    this.anim.crouch = on;
    const s = this.T.scale || 1;
    this.collider.setHalfHeight(on ? 0.3 * s : 0.62 * s);
    this.collider.setTranslationWrtParent({ x: 0, y: on ? -0.32 * s : 0, z: 0 });
  }

  // Roped by a drone's lasso: dragged toward (or hung beneath) the drone.
  tethered(dt) {
    const tt = this.tether;
    const anchor = tt.anchor();
    if (!anchor || (tt.t -= dt) <= 0) { this.tether = null; return; }
    const c = this.center;
    const to = anchor.clone().sub(c);
    const d = to.length();
    const ground = this.mgr.game.world.groundAt(this.position.x, this.position.z);
    const k = Math.min(1, 6 / (TETHER_MASS[this.type] || 10)); // light machines are easy to drag
    let next = this.position.clone();
    if (d > tt.len) next.addScaledVector(to.normalize(), (d - tt.len) * k);
    else if (this.T.kind !== 'flyer') next.y = Math.max(ground, next.y - 4 * dt);
    if (this.T.kind !== 'flyer') next.y = Math.max(ground, next.y);
    this.vy = (next.y - this.position.y) / Math.max(dt, 1e-3);
    this.position.copy(next);
    this.body.setNextKinematicTranslation({ x: next.x, y: next.y + this.centerY, z: next.z });
    this.anim.move = 1; this.anim.run = true; this.anim.aim = 0;
    this.animate(dt, 4, true);
  }

  fly(dt, goal, face) {
    const world = this.mgr.game.world;
    const p = this.position;
    let target = goal ? goal.clone() : p.clone();
    const ground = world.groundAt(p.x, p.z);
    const wet = this.T.diver && world.waterDepthAt?.(p.x, p.z) > 1.2, floodY = world.floodY ?? -Infinity;
    if (this.T.diver) this.climbT = Math.max(0, (this.climbT || 0) - dt);
    if (this.T.diver && this.target) {
      // Kingfisher: stoop on the prey, rake it, climb away, stoop again.
      if (this.climbT > 0) { target = this.target.pos.clone(); target.y += 12; target.add(p.clone().sub(this.target.pos).setY(0).setLength(10)); }
      else { target = this.target.pos.clone(); if (p.distanceTo(this.target.pos) < 2.2) this.climbT = 2.4; }
    } else if (this.T.diver && wet) {
      // Nothing to hunt: sit under the flood, out of sight.
      target = p.clone(); target.y = floodY - 0.9;
    } else if (this.target && face) {
      if (this.type === 'swarmer') target = this.target.pos.clone();
      else { target = this.target.pos.clone(); target.y += this.T.scout ? 22 : 10; const off = p.clone().sub(this.target.pos).setY(0).setLength(this.T.keep[0] + 10); target.add(off); }
    } else target.y = ground + this.alt;
    if (this.rotorOff) target.y = Math.min(target.y, ground + 6); // rotor shot out: it can't climb
    target.y = Math.max(target.y, ground + ((this.type === 'swarmer' || this.T.diver) && this.target ? 0.5 : this.T.diver && wet ? 0.4 : 4));
    this.submerged = this.T.diver && p.y < floodY - 0.4 && wet;
    const want = target.sub(p);
    const dist = want.length();
    const speed = this.T.speed * (this.target ? 1 : 0.5) * (this.rotorOff ? 0.55 : 1) * (this.fk?.speed ?? 1);
    const desired = dist > 0.5 ? want.multiplyScalar(Math.min(speed, dist * 2) / dist) : new THREE.Vector3();
    // Climb over obstacles ahead.
    if (desired.lengthSq() > 1) {
      const ahead = raycast(p, desired.clone().normalize(), Math.max(6, desired.length() * 0.8), { groups: LOS_GROUPS });
      if (ahead && ahead.distance < dist - 1.5) desired.y = Math.max(desired.y, speed * 0.8); // the prey itself is not an obstacle
    }
    this.vel.lerp(desired, Math.min(1, 2.5 * dt));
    p.addScaledVector(this.vel, dt);
    this.body.setNextKinematicTranslation(p);
    const look = face || (this.vel.lengthSq() > 1 ? p.clone().add(this.vel) : null);
    if (look) {
      const wantYaw = Math.atan2(-(look.x - p.x), -(look.z - p.z));
      const dy = ((wantYaw - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.yaw += Math.sign(dy) * Math.min(Math.abs(dy), 2.5 * dt);
    }
    this.animate(dt, this.vel.length(), false);
  }

  interpolate(dt) {
    const renderT = performance.now() - PROXY_DELAY_MS, buf = this.buffer;
    while (buf.length > 2 && buf[1].t <= renderT) buf.shift();
    if (!buf.length) return;
    let p = buf[0].p, yaw = buf[0].yaw;
    if (buf.length > 1 && renderT > buf[0].t) {
      const a = buf[0], b = buf[1], k = Math.min(1, (renderT - a.t) / Math.max(1, b.t - a.t));
      p = a.p.clone().lerp(b.p, k);
      yaw = a.yaw + (((b.yaw - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;
    }
    const last = buf[buf.length - 1];
    const prev = this.position.clone();
    this.position.copy(p);
    if (dt > 0) this.vel.set((p.x - prev.x) / dt, 0, (p.z - prev.z) / dt); // proxies: lets the cosmetic lean see motion
    this.yaw = yaw;
    this.anim.aim = last.aim ? 1 : 0;
    this.anim.crouch = !!last.crouch;
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.centerY, z: p.z });
    this.animate(dt, prev.distanceTo(p) / Math.max(dt, 1e-3), last.run);
  }

  animate(dt, speed, run) {
    const a = this.anim;
    a.move = Math.min(1, speed / 1.2);
    a.run = false; // machines don't run: a faster stride, same gait
    a.phase += dt * Math.min(speed, 8) * (a.run ? 2.2 : 3.4);
    a.swing = Math.max(0, a.swing - dt * 4);
    // Standing guard, the head sweeps for targets; it eases back to the front to walk or shoot.
    this.scanT = (this.scanT || 0) + dt;
    a.look = (a.look || 0) + (idleScan(this.scanT, this.id, a) - (a.look || 0)) * Math.min(1, dt * 6);
    // Footfalls you can place: a Siegebreaker's thud carries, a Fetch's step barely does.
    const n = stepIndex(a.phase);
    if (n !== this.stepN) {
      this.stepN = n;
      if (this.T.kind !== 'flyer' && speed > 0.6 && !this.submerged) sfx.footfall(this.T.kind === 'crawler' ? 'crawler' : this.type, this.position, Math.min(1.3, 0.6 + speed / 5));
    }
    this.sync(dt);
  }

  sync(dt = 0) {
    if (!this.mesh) return;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.yaw, 0);
    const f = flinchAt(this.fl, this.mgr?.time);
    if (f) { this.mesh.rotation.x += this.fl.x * f * 0.6; this.mesh.rotation.z += this.fl.z * f * 0.6; }
    if (this.T.diver) this.mesh.visible = !this.submerged;
    if (this.T.kind === 'flyer') {
      this.mesh.rotation.x = -Math.min(0.5, this.vel.length() * 0.02) + (f ? this.fl.x * f : 0);
      for (const p of this.mesh.userData.props || []) p.rotation.y += 60 * dt;
    }
  }

  remove() {
    if (this.mesh) { this.mgr.game.thermal.remove(this.mesh); this.mgr.game.scene.remove(this.mesh); freeTree(this.mesh); }
    removeBody(this.body);
  }
}

// ---------- manager ----------
/* Paint: each ward's forge finishes its plating a little differently (hue and wear), a rival host
   wears rust, and old red and blue livery still flecks a quarter of the machines. */
const FLECK = [new THREE.Color('#8a2a22'), new THREE.Color('#2a3a7a')];
function paintOf(e, game) {
  const c = new THREE.Color(e.T.tint), seed = ((game?.world?.seed ?? 1) | 0) >>> 0;
  const hsl = {}; c.getHSL(hsl);
  hsl.h = (hsl.h + ((seed % 17) - 8) * 0.012 + 1) % 1; hsl.s = Math.min(1, hsl.s + ((seed >> 3) % 5) * 0.03);
  c.setHSL(hsl.h, hsl.s, hsl.l);
  if (e.host === 1) c.lerp(new THREE.Color('#8a5a3a'), 0.35);
  const r = (e.id * 2654435761 >>> 0) % 100;
  if (r < 25) c.lerp(FLECK[r % 2], 0.2);
  return c;
}
const TIER_OF = { diver: 0, swarmer: 0, scout: 0, hk: 0, runner: 0, crawler: 0 };
export class Enemies {
  constructor(game, isHost, cfg) {
    this.game = game;
    this.isHost = isHost;
    this.cfg = cfg;
    this.list = [];
    this.targetCount = 0;
    this.respawnT = 0;
    this.targets = [];
    this.objective = null;
    this.hpScale = 1;
    this.fire = new EnemyFire(game);
    this.renderers = {};
    this.lasers = [];
    this.bb = new Blackboard();
    this.cover = game.cover || null;
    this.coverBudget = 0;
    this.budget = cfg.budget || MACHINE_BUDGET.desktop; // crowd size and AI updates per step (ai/budget.js)
    Instanced.scene = game.scene;
    Instanced.thermal = game.thermal;
    this.controller = phys.world.createCharacterController(0.05);
    this.controller.enableAutostep(0.45, 0.25, false);
    this.controller.enableSnapToGround(0.6);
    this.controller.setMaxSlopeClimbAngle(50 * DEG);
    this.controller.setApplyImpulsesToDynamicBodies(true);
  }

  renderer(type) {
    const T = ENEMY_TYPES[type];
    if (!this.renderers[type]) this.renderers[type] = new Instanced(this.game, type, T.style, T.tint, Math.max(64, (this.cfg.maxCount || 100) + 40));
    return this.renderers[type];
  }

  // Build every machine kind's instanced renderer (and its guns) up front, behind the loading screen.
  // Built lazily, the first of a kind to walk in (a hunt wave, a late spawn) compiled its shaders mid-play.
  prewarm() {
    for (const [t, T] of Object.entries(ENEMY_TYPES)) {
      if (T.kind !== 'humanoid' || (this.cfg.types?.[t] === false && !T.boss)) continue;
      const r = this.renderer(t);
      for (const w of T.weapons) if (GUN_MODELS.includes(w)) r.weaponMesh(w);
    }
    if (!this.lasers.length) this.addLaser(); // the laser-sight pool's first line (hidden until a sniper aims)
  }

  pickWeapons(T) {
    const on = (w) => this.cfg.weapons[w] !== false || ENEMY_WEAPONS[w].always;
    const list = T.weapons.filter(on);
    if (!list.length) return this.cfg.weapons.melee !== false && T.kind === 'humanoid' ? ['melee'] : [];
    if (T.all) return list;
    const main = [list[Math.floor(rand() * list.length)]];
    if (T.kind === 'humanoid' && this.cfg.weapons.melee !== false && !main.includes('melee')) main.push('melee');
    return main;
  }

  pickType() {
    const n = (t) => this.list.filter((e) => e.type === t).length;
    // Hacker machines are rare: about 1 in 20 spawns.
    if (this.cfg.types.infiltrator !== false && rand() < 0.05 * (this.cfg.typeBoost?.infiltrator || 1)) return 'infiltrator';
    const pool = TYPE_IDS.filter((t) => t !== 'infiltrator' && ENEMY_TYPES[t].weight > 0 && this.cfg.types[t] !== false
      && !(ENEMY_TYPES[t].cap && n(t) >= ENEMY_TYPES[t].cap * Math.max(this.targetCount, 20) * (this.cfg.typeBoost?.[t] || 1)));
    if (!pool.length) return 'walker';
    let r = rand() * pool.reduce((s, t) => s + ENEMY_TYPES[t].weight * (this.cfg.typeBoost?.[t] || 1), 0);
    for (const t of pool) { r -= ENEMY_TYPES[t].weight * (this.cfg.typeBoost?.[t] || 1); if (r <= 0) return t; }
    return pool[0];
  }

  populate(count) {
    count = Math.min(count, this.budget.ambient);
    this.targetCount = count;
    for (let i = 0; this.list.length < count && i < count * 4; i++) this.spawnRandom();
    this.applyDormancy();
  }

  // Ward-mode dormancy (Sundered Ward / The Long Dark): a fraction of machines start asleep —
  // no AI tick, no render past cull range — farthest from the targets first, so the ground near
  // the player plays exactly as Held. They wake on proximity, Song gossip, alarm or loud noise.
  // In a Sundered Ward the awake machines far from any forge keep a stale post (dead zones).
  applyDormancy() {
    const mode = this.game.wardMode;
    if (!mode || (!mode.dormancy && mode.key !== 'large')) return;
    const dist = (e) => Math.min(...this.targets.map((t) => t.pos.distanceTo(e.position)), 1e9);
    const sorted = this.list.filter((e) => e.alive && !e.proxy).sort((a, b) => dist(b) - dist(a));
    const n = Math.round(sorted.length * mode.dormancy);
    sorted.forEach((e, i) => { if (i < n && dist(e) > 120) { e.dormant = true; e.vel.set(0, 0, 0); } });
    if (mode.key === 'large') {
      const forges = this.game.warfront?.forges || [];
      for (const e of sorted) {
        if (e.dormant || !forges.length) continue;
        if (Math.min(...forges.map((f) => f.distanceTo(e.position))) > 420) e.holdPost = true; // stale-writ dead zone
      }
    }
  }

  wake(e, heardPos) {
    if (!e?.dormant) return;
    e.dormant = false;
    if (heardPos && !e.target) { e.heard = heardPos.clone(); e.heardT = 0; }
  }

  spawn(type, pos, opts = {}) {
    if (this.list.length >= (this.cfg.maxCount || 100) + 60) return null;
    const e = new Enemy(this, type, pos, { hpScale: this.hpScale, ...opts });
    this.list.push(e);
    if (this.rival) e.host = e.id % 2;
    this.game.warfront?.attach?.(e); // forgeworks: which forge made it, and what that forge has lost
    return e;
  }

  // Room left under the crowd limit. Only the random spawns below heed it: what a mission places
  // with spawn() (its boss, its guards) always arrives.
  get room() { return Math.max(0, this.budget.maxMachines - this.list.length); }

  spawnRandom(type = this.pickType(), opts = {}) {
    if (!this.room) return null;
    let p = null;
    for (let i = 0; i < 10 && !p; i++) {
      const c = opts.near ? opts.near.clone().add(new THREE.Vector3().setFromCylindricalCoords(opts.rMin + rand() * (opts.rMax - opts.rMin), rand() * Math.PI * 2, 0)) : null;
      const B = this.game.world.bounds || 330;
      const q = c && Math.abs(c.x) < B && Math.abs(c.z) < B && !deepWater(this.game.world, c) ? c.setY(this.game.world.groundAt(c.x, c.z)) : this.game.world.randomGroundPoint();
      if (!q) continue;
      if (!opts.near && this.targets.some((t) => t.pos.distanceTo(q) < 70)) continue;
      // Street-weighted danger: in Sundered/Long Dark, patrols muster on machine roads where
      // one is on offer; interiors and alleys stay comparatively safe.
      const streetK = this.game.wardMode?.street || 1;
      if (streetK > 1 && !opts.near && this.game.world.machineRoad && !this.game.world.machineRoad(q.x, q.z) && i < 4 * streetK) { p ||= q; continue; }
      p = q; break;
    }
    if (!p) return null;
    const T = ENEMY_TYPES[type];
    if (T.diver) {
      // Kingfishers roost under the flood: find deep water away from the Free Folk.
      const w = this.game.world, B = (w.bounds || 245) - 10;
      for (let i = 0; i < 80; i++) {
        const x = (rand() * 2 - 1) * B, z = (rand() * 2 - 1) * B;
        if ((w.waterDepthAt?.(x, z) ?? 0) < 1.6 || this.targets.some((t) => Math.hypot(t.pos.x - x, t.pos.z - z) < 50)) continue;
        p = new THREE.Vector3(x, w.floodY - 0.9, z); break;
      }
    }
    if (T.group) {
      const n = Math.min(this.room, T.group[0] + Math.floor(rand() * (T.group[1] - T.group[0] + 1)));
      let first = null;
      for (let i = 0; i < n; i++) { const e = this.spawn(type, p.clone().add(new THREE.Vector3((rand() - 0.5) * 6, 0, (rand() - 0.5) * 6)), opts); first ||= e; }
      return first;
    }
    return this.spawn(type, p.add(new THREE.Vector3(0, 0.2, 0)), opts);
  }

  spawnWave(n, near, behavior = 'swarm') {
    for (let i = 0; i < n; i++) this.spawnRandom(this.pickType(), { near, rMin: 90, rMax: 170, behavior });
  }

  // Group nearby machines into squads of up to four: leader, flanker, support, overwatch (snipers).
  formSquads() {
    this.squads = (this.squads || []).filter((s) => { s.members = s.members.filter((m) => m.alive && m.hackedT <= 0); return s.members.length > 1; });
    for (const s of this.squads) if (!s.leader?.alive || !s.members.includes(s.leader)) s.leader = s.members[0];
    const free = this.list.filter((e) => e.alive && !e.proxy && !e.dormant && !e.squad?.members?.includes(e) && e.T.kind !== 'flyer' && !e.T.boss && !(e.hackedT > 0));
    for (const e of free) e.squad = null;
    for (const e of free) {
      if (e.squad) continue;
      const mates = free.filter((o) => o !== e && !o.squad && o.position.distanceTo(e.position) < 30).slice(0, 3);
      if (!mates.length) continue;
      const s = { id: ++this.squadSeq, members: [e, ...mates], leader: e, start: mates.length + 1, losses: [] };
      this.squads.push(s);
      s.members.forEach((m, i) => { m.squad = s; m.role = i === 0 ? 'leader' : m.type === 'sniper' ? 'overwatch' : m.type === 'heavy' ? 'support' : i % 2 ? 'flanker' : 'support'; });
    }
  }

  update(dt, camPos) {
    this.time = (this.time || 0) + dt;
    if (this.isHost && (this.squadT = (this.squadT || 0) - dt) <= 0) { this.squadT = 2; this.squadSeq ||= 0; this.formSquads(); }
    if (this.isHost && (this.adaptT = (this.adaptT ?? 120) - dt) <= 0) { this.adaptT = 120; this.game.adaptSpawns?.(); }
    for (const e of this.list) if (e.hackedT > 0 && e.alive) this.targets.push({ id: 'e' + e.id, kind: 'enemy', local: true, alive: true, pos: e.center, vel: e.vel, ref: e });
    // Two hosts in one ward: each side's machines are prey to the other's.
    for (const e of this.list) if (e.sunderT > 0 && e.alive && !e.proxy) this.targets.push({ id: 's' + e.id, kind: 'enemy', rival: true, sunder: true, local: true, alive: true, pos: e.center, vel: e.vel, ref: e, vis: 1, lit: true });
    if (this.rival) for (const e of this.list) if (e.alive && !e.proxy && !(e.hackedT > 0) && e.host !== undefined) this.targets.push({ id: 'r' + e.id, kind: 'enemy', rival: true, local: true, alive: true, pos: e.center, vel: e.vel, ref: e, vis: 1, lit: true });
    const near = (e) => this.targets.some((t) => t.pos.distanceToSquared(e.position) < 300 * 300);
    this.tick = (this.tick || 0) + 1;
    this.bb.advance(dt);
    if (this.tick % 600 === 0) this.bb.sweep();
    this.coverBudget = 6;
    // Stagger AI: nearby machines run at 15 Hz, distant ones at 5 Hz, spread across steps. A machine the
    // budget turned away stays due (late) until its turn comes.
    const isDue = (e) => e.late || (this.tick + e.id) % (near(e) ? 2 : 6) === 0;
    const picked = pickUpdates(this.list.filter((e) => e.alive && !e.proxy && !e.dormant && isDue(e)), this.budget.updatesPerStep);
    let ran = 0;
    for (const e of [...this.list]) {
      if (!e.alive) continue;
      // Audio tells: each machine kind makes its own noise now and then, so you can hear what is near.
      // Jitter from the id and a count, not Math.random: the AI's random stream must stay untouched (replays).
      if ((e.tellT = (e.tellT ?? nextTell(e.type, (e.id * 0.618) % 1)) - dt) <= 0) { e.tellN = (e.tellN || 0) + 1; e.tellT = nextTell(e.type, (e.id * 0.618 + e.tellN * 0.37) % 1); sfx.tell(e.type, e.position); }
      if (e.proxy) { this.step(e, dt, dt); continue; }
      if (e.dormant) {
        // Asleep: no AI tick. A cheap proximity check every ~0.5 s (staggered by id) wakes it
        // when a target closes in; Song/alarm/noise wake it through alert()/gossip.
        if ((this.tick + e.id) % 30 === 0 && this.targets.some((t) => t.pos.distanceToSquared(e.position) < 55 * 55)) this.wake(e);
        continue;
      }
      e.acc = (e.acc || 0) + dt;
      if (!isDue(e)) continue;
      e.late = picked ? !picked.has(e) : ran >= this.budget.updatesPerStep; // ran: sleepers woken this very step
      if (e.late) continue;
      ran++;
      this.step(e, Math.min(e.acc, 0.12), e.acc);
      e.acc = 0;
    }
    if (this.isHost && this.list.length < this.targetCount) {
      if ((this.respawnT -= dt) <= 0) {
        const doors = this.game.warfront?.forgeDoors?.length ? this.game.warfront.forgeDoors : [this.game.warfront?.factoryDoor].filter(Boolean);
        const f = doors.length ? doors[Math.floor(Math.random() * doors.length)] : null;
        const e = this.spawnRandom(this.pickType(), f ? { near: f, rMin: 4, rMax: 30 } : {});
        // A replacement rolled out far from the fight in a dark ward goes back to sleep.
        const mode = this.game.wardMode;
        if (e && mode?.dormancy && this.targets.every((t) => t.pos.distanceTo(e.position) > 180) && Math.random() < mode.dormancy) e.dormant = true;
        this.respawnT = 2.5;
      }
    }
    this.fire.update(dt);
  }

  /* One machine's update, with its drawn pose carried across it (smooth.js): span is the sim time
     since its last update, so the renderer slides it there over that long instead of jumping. */
  step(e, dt, span) {
    const D = e.draw ||= freshDraw();
    drawBegin(D, e.position, e.yaw, e.anim?.phase ?? 0);
    e.update(dt);
    drawEnd(D, span, e.position, e.yaw, e.anim?.phase ?? 0);
  }

  render(camPos) {
    const byType = {};
    const now = performance.now(), rdt = this.renderT ? Math.min(0.25, (now - this.renderT) / 1000) : 0;
    this.renderT = now;
    for (const e of this.list) {
      if (!e.alive) continue;
      if (e.draw) {
        drawAdvance(e.draw, rdt);
        if (e.mesh) { drawPos(e.draw, e.position, e.mesh.position); e.mesh.rotation.y = drawYaw(e.draw, e.yaw); }
      }
      const farSleep = e.dormant && camPos && e.position.distanceToSquared(camPos) > 260 * 260;
      if (e.mesh) e.mesh.visible = !farSleep;
      if (e.T.kind === 'humanoid' && !farSleep) (byType[e.type] ||= []).push(e);
    }
    for (const t of Object.keys({ ...byType, ...this.renderers })) this.renderer(t).render(byType[t] || [], camPos);
    // Laser sights: a pool of two-point lines, rewritten in place each frame. (They used to be built new
    // every frame and only removed — a geometry and a material leaked per laser per frame.)
    const reqs = this.laserReq || [];
    while (this.lasers.length < reqs.length) this.addLaser();
    for (let i = 0; i < this.lasers.length; i++) {
      const line = this.lasers[i], req = reqs[i];
      line.visible = !!req; if (!req) continue;
      const a = line.geometry.attributes.position;
      a.setXYZ(0, req.a.x, req.a.y, req.a.z); a.setXYZ(1, req.b.x, req.b.y, req.b.z); a.needsUpdate = true;
    }
    this.laserReq = [];
  }

  addLaser() {
    this.laserMat ||= new THREE.LineBasicMaterial({ color: '#ff2020', transparent: true, opacity: 0.6 });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const line = new THREE.Line(g, this.laserMat); line.frustumCulled = false; line.visible = false;
    this.game.scene.add(line); this.lasers.push(line);
  }

  // Squad call-out: idle machines near `from` go and look at `pos` (Cult Quarry's noise stimuli).
  alert(from, pos, radius) {
    const c = from.position || from, song = this.game.song;
    if (song?.jammed(c) || from.skewT > 0) return; // witch-static, or a skewed clock: the Last Word stays with it
    // Shouting distance hears at once; the rest of the ward hears hop by hop over the Song.
    const now = song ? Math.min(radius, 15) : radius;
    for (const e of this.list) {
      if (e === from || e.proxy || !e.alive || e.target || e.standT > 0 || e.skewT > 0) continue;
      if (e.position.distanceToSquared(c) < now * now) { this.wake(e, pos); e.heard = pos.clone(); e.heardT = 0; }
    }
    if (song && radius > now) song.gossip(from, pos, radius);
  }

  // A shot passed from a to b: machines near the line are suppressed and know where it came from.
  suppress(a, b) {
    if (!this.isHost) return;
    const ab = b.clone().sub(a), len2 = Math.max(1e-6, ab.lengthSq()), p = new THREE.Vector3();
    for (const e of this.list) {
      if (e.proxy || !e.alive || e.T.kind === 'flyer') continue;
      const c = e.center;
      const k = THREE.MathUtils.clamp(c.clone().sub(a).dot(ab) / len2, 0, 1);
      p.copy(a).addScaledVector(ab, k);
      const d2 = p.distanceToSquared(c);
      if (d2 < 2.5 * 2.5) { e.suppressT = 1.2; e.aggro = true; e.aggroT = Math.max(e.aggroT || 0, 6); }
      if (!e.target && d2 < 40 * 40) { e.heard = a.clone(); e.heardT = 0; }
    }
  }

  // Loud noise (gunfire, explosions).
  noise(pos, radius) { if (this.isHost) this.alert(pos, pos, radius); this.game.alert?.raise(pos, radius > 80 ? 0.25 : 0.04); }

  // Hack payloads (host). Clients ask the host.
  applyHack(e, payload, by) {
    if (!e?.alive) return;
    if (!this.isHost) { this.game.net?.send({ t: 'hackm', id: e.id, p: payload }); return; }
    const shep = this.game.shepherd; shep?.noteHex?.(String(payload));
    if (payload === 'iff') { e.hackedT = 25; e.target = null; e.targetKey = null; e.releaseCover?.(); e.dropHack?.(true); }
    else if (payload === 'halt') { e.stunT = 10; e.vel.set(0, 0, 0); e.dropHack?.(true); }
    else if (payload === 'beacon') e.beaconT = 90;
    else if (payload === 'fever') { e.feverT = 9; }
    else if (payload === 'unbal') { e.unbalT = 60; if (e.T.kind === 'flyer') e.lameT = Math.max(e.lameT || 0, 60); }
    else if (payload === 'starve') { e.starveT = 30; e.starveCy = 0; }
    else if (payload === 'rollback') e.rollback = true;
    else if (payload === 'friend') { if (e.target?.kind === 'human' || e.target?.kind === 'bot') e.forget?.(); e.standT = Math.max(e.standT || 0, 8); }
    else if (payload === 'stale') {
      // Replayed all-clear: it and the machines near it stand down from the hunt they had.
      for (const o of this.list) if (o.alive && !o.proxy && o.position.distanceTo(e.position) < 30 && !o.visible) { o.forget?.(); o.standT = Math.max(o.standT || 0, 5); o.heard = null; }
    } else if (payload === 'busoff') {
      e.stunT = Math.max(e.stunT || 0, 6); e.vel.set(0, 0, 0);
      if (e.T.kind === 'humanoid') for (const r of ['legs', 'armR', 'armL']) this.breakPart?.(e, r, e.position.clone());
      else e.lameT = Infinity;
    }
    else if (payload === 'bell') { for (const o of this.near(e, 40)) o.skewT = Math.max(o.skewT || 0, 45); }
    else if (payload?.startsWith?.('writ')) {
      // False Writ: a squad order to hold a point. Every tier in 60 m that is not looking at prey obeys.
      const [, x, z] = payload.split(':').map(Number), pt = new THREE.Vector3(x, this.game.world.groundAt(x, z), z);
      for (const o of this.near(e, 60)) if (!o.visible) { o.forget?.(); o.heard = pt.clone(); o.heardT = 0; o.standT = Math.max(o.standT || 0, 20); }
    } else if (payload === 'honey' || payload === 'honey:wolf') {
      for (const o of this.near(e, 50)) { o.beaconT = Math.max(o.beaconT || 0, 60); if (!o.visible) o.standT = Math.max(o.standT || 0, 10); }
      if (payload === 'honey:wolf') this.game.rites?.wolf(e); // a Shepherd core in the mast: a rival planner
    } else if (payload?.startsWith?.('hardlink')) {
      const [, x, z] = payload.split(':').map(Number);
      this.game.rites?.courier(e, new THREE.Vector3(x, 0, z));
    } else if (payload === 'hollow') this.game.rites?.hollow(e);
    // The Loom-Weaver's Hexes (loom.js), cast through a Crown-Web node.
    else if (payload?.startsWith?.('lure:')) { const [, x, z] = payload.split(':').map(Number); if (!e.visible || !e.target) { e.heard = new THREE.Vector3(x, this.game.world.groundAt(x, z), z); e.heardT = 0; e.baitT = 6; } }
    else if (payload === 'scram') { e.blindT = Math.max(e.blindT || 0, 5); e.forget?.(); }
    else if (payload === 'arc') { this.game.hitEnemy?.(e, 45, new THREE.Vector3(0, 2, 0), e.center.clone()); e.stunT = Math.max(e.stunT || 0, 1.5); }
    else if (payload?.startsWith?.('loomfetch:')) {
      const [, x, z] = payload.split(':').map(Number), w = this.game.world, B = (w.bounds || 245) - 10, a = rand() * Math.PI * 2;
      const sx = THREE.MathUtils.clamp(x + Math.cos(a) * 70, -B, B), sz = THREE.MathUtils.clamp(z + Math.sin(a) * 70, -B, B);
      const f = this.spawn('infiltrator', new THREE.Vector3(sx, w.groundAt(sx, sz), sz));
      if (f) { f.heard = new THREE.Vector3(x, w.groundAt(x, z), z); f.heardT = 0; f.standT = 0; }
    }
    else if (payload === 'sunder') { let k = 0; for (const o of this.near(e, 50)) { o.sunderT = 20; o.split = k++ % 2; o.forget?.(); } }
    else if (payload === 'dazzle') {
      const h = this.game.human, f = h?.forward;
      for (const o of this.near(e, 25)) {
        const d = o.center.clone().sub(h.eye), dist = d.length();
        if (o === e || (f && dist < 25 && d.normalize().dot(f) > 0.94)) { o.blindT = Math.max(o.blindT || 0, shep?.countered('dazzle') ? 2.5 : 5); o.forget?.(); }
      }
    } else if (payload === 'landmark') {
      const a = (e.id * 2.39) % (Math.PI * 2), pt = e.position.clone().add(new THREE.Vector3(Math.cos(a) * 40, 0, Math.sin(a) * 40));
      pt.y = this.game.world.groundAt(pt.x, pt.z);
      e.driftT = 40; e.forget?.(); e.heard = pt; e.heardT = 0; e.standT = Math.max(e.standT || 0, 6);
    } else if (payload?.startsWith?.('tremor')) {
      // Tremor-Lie: false footfalls through the ground; only machines that feel the ground listen.
      const [, x, z] = payload.split(':').map(Number), pt = new THREE.Vector3(x, this.game.world.groundAt(x, z), z);
      for (const o of this.near(e, 40)) if (o.T.kind !== 'flyer' && !o.visible) { o.forget?.(); o.heard = pt.clone(); o.heardT = 0; o.standT = Math.max(o.standT || 0, 8); }
    } else if (payload === 'whisper') {
      const h = this.game.human, away = e.position.clone().sub(h?.pos || e.position).setY(0);
      if (away.lengthSq() < 1e-3) away.set(1, 0, 0);
      away.normalize().multiplyScalar(20).add(e.position); away.y = this.game.world.groundAt(away.x, away.z);
      e.forget?.(); e.heard = away; e.heardT = 0; e.standT = Math.max(e.standT || 0, 6);
    } else if (payload === 'gyro') {
      if (e.T.kind === 'flyer') { e.lameT = Math.max(e.lameT || 0, 10); e.unbalT = Math.max(e.unbalT || 0, 10); this.game.hitEnemy?.(e, e.maxHp * 0.3, new THREE.Vector3(0, -4, 0), e.center.clone()); }
      else { e.stunT = Math.max(e.stunT || 0, 2.5); e.unbalT = Math.max(e.unbalT || 0, 12); }
    } else if (payload === 'stall') { e.stallT = 10; e.stallCy = 1; }
    else if (payload === 'wake') { e.wakeT = 60; e.feverT = Math.max(e.feverT || 0, 4); }
    else if (payload === 'forgeq') {
      // Forge-Queue Lie: a flood of false low-battery claims; real machines queue dark at the forge.
      const f = this.game.song?.m?.pos; // they queue at the muster-mast's charge rack
      for (const o of this.near(e, 60)) if (!o.visible) { o.forget?.(); o.standT = Math.max(o.standT || 0, 20); if (f) { o.heard = f.clone(); o.heardT = 0; } }
    }
    else if (payload === 'ears') { for (const o of this.list) if (o.alive && o.position.distanceTo(e.position) < 50) o.beaconT = Math.max(o.beaconT || 0, 30); }
    else if (payload === 'claim') {
      // It announces a claim on the Free Folk it hunts: other bidders stand down until the lease runs out.
      for (const o of this.list) if (o !== e && o.alive && o.position.distanceTo(e.position) < 45 && (o.target?.kind === 'human' || o.target?.kind === 'bot' || !o.target)) { o.forget?.(); o.standT = shep?.countered('claim') ? 8 : 15; }
    } else if (payload?.startsWith?.('verse')) {
      // Forged Verse: "go and look there". T0 neighbours sing along; T1 only obey their own channel.
      const [, x, z] = payload.split(':').map(Number);
      const pt = new THREE.Vector3(x, this.game.world.groundAt(x, z), z);
      const flock = this.list.filter((o) => o.alive && !o.proxy && (o === e || (o.position.distanceTo(e.position) < 25 && (o.rollback ? 0 : TIER_OF[o.type] ?? 1) === 0)));
      for (const o of flock) { o.forget?.(); o.heard = pt.clone(); o.heardT = 0; o.standT = 10; }
      shep?.hear(pt, 'forged'); // the lie is on the Song now: a Shepherd believes it like any rumour
    }
  }

  senseOf(e) { return this.senses?.[this.rival && e.host === 1 ? 1 : 0] || SENSE_TABLES.plain; }

  // Live, local machines within r of e (e included).
  near(e, r) { return this.list.filter((o) => o.alive && !o.proxy && o.position.distanceTo(e.position) < r); }

  // Ward lore, seeded per ward: two hosts contesting it, or a host still keeping an old, stale writ.
  setWard(rival, stale, senses) {
    this.rival = rival; this.staleWrit = stale;
    if (senses) this.senses = senses.map((k) => ({ key: k, ...SENSE_TABLES[k] }));
    for (const e of this.list) { e.host = rival ? e.id % 2 : undefined; e.paint = null; }
  }

  engagedOn(key) { let n = 0; for (const e of this.list) if (e.targetKey === key && e.alive) n++; return n; }

  laser(e, to) { (this.laserReq ||= []).push({ a: e.eye, b: to.clone() }); }

  // Host only. Returns true if the enemy died.
  // Which region of a humanoid machine a hit point lands on (local height and side).
  regionAt(e, p) {
    const sc = e.T.scale || 1, h = (p.y - e.position.y) / sc;
    const head = (e.crouch ? 1.22 : 1.5);
    if (h > head) return 'head';
    if (h < 0.82) return 'legs';
    const dx = p.x - e.position.x, dz = p.z - e.position.z;
    const lx = (dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw)) / sc; // local +x: the gun arm's side
    if (Math.abs(lx) > 0.24) return lx > 0 ? 'armR' : 'armL';
    return 'body';
  }
  partHit(e, point, amount) {
    if (e.T.kind !== 'humanoid' || !point || e.proxy) return;
    const r = this.regionAt(e, point);
    if (r === 'body') return;
    const bit = PART_BIT[r];
    if ((e.broken || 0) & bit) return;
    e.partHp ||= {};
    e.partHp[r] = (e.partHp[r] ?? e.maxHp * PART_SHARE[r]) - amount;
    if (e.partHp[r] <= 0 && e.hp > 0) this.breakPart(e, r, point);
  }
  breakPart(e, r, point) {
    e.broken = (e.broken || 0) | PART_BIT[r];
    const g = this.game, at = (point || e.center).clone();
    g.combat?.sparks?.(at, new THREE.Vector3(0, 1, 0), 18);
    g.combat?.explosionFx?.(at, 0.6);
    sfx.thud(0.8); sfx.hit?.();
    if (r === 'head') { e.blindT = Math.max(e.blindT || 0, 2.5); e.aw = {}; }
    if (r === 'legs') e.lameT = Infinity;
    if (r === 'armL' && e.shieldHp > 0) this.dropShield(e, point);
    let gun = null;
    if (r === 'armR') {
      gun = e.weapons.find((w) => CAPTURABLE[w.id]);
      e.weapons = e.weapons.filter((w) => !['plasma', 'minigun', 'rocket', 'railgun'].includes(w.id));
      if (!e.weapons.length) e.weapons = [{ id: 'melee', W: ENEMY_WEAPONS.melee, left: 1, cd: 0.5, charge: 0, ammo: Infinity }];
      e.usesCover = false; e.cover = null;
    }
    g.loot?.partDrop?.(e, r, gun ? CAPTURABLE[gun.id] : null, at);
    if (g.hud && g.controlMode !== 'drone' && at.distanceTo(g.camera.position) < 90) g.hud.toast({ head: 'Sense-table sheared off', armR: gun ? 'Gun arm off: its ' + gun.W.name + ' falls' : 'Gun arm off', armL: 'Arm torn away', legs: 'Knee servos shot out: it limps' }[r], 1100);
  }
  // The look of a hit: torso (or hull) snaps away from where the shot came from. Cosmetic, so a
  // client calls it too for the machines it shoots; the host's knockback arrives with positions.
  flinch(e, amount, dir) {
    if (!e?.alive || !dir) return;
    const W = HEFT[e.type] ?? 1, amp = Math.min(0.5, amount / (W * 90));
    if (amp < 0.02) return;
    const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw); // forward (machines face -z)
    const along = dir.x * fx + dir.z * fz, side = dir.x * -fz + dir.z * fx; // + = pushed back / to its right
    e.fl = { x: amp * Math.max(-1, Math.min(1, along)), z: -amp * Math.max(-1, Math.min(1, side)), t0: this.time || 0 };
  }
  react(e, amount, impulse, point) {
    let dir = impulse ? new THREE.Vector3(impulse.x, 0, impulse.z) : point ? e.position.clone().sub(point).setY(0) : null;
    if (!dir || dir.lengthSq() < 1e-6) return;
    dir.normalize();
    this.flinch(e, amount, dir);
    if (e.T.boss && amount < 200) return; // the Margrave only rocks
    const W = HEFT[e.type] ?? 1;
    const push = Math.min(4, amount / (W * 25)); // rifle round on an Ironclad ≈ 0.9 m/s; full auto holds it near-still
    if (e.T.kind === 'flyer') { e.vel.addScaledVector(dir, push * 1.5); return; }
    e.kb.addScaledVector(dir, push);
    if (e.kb.lengthSq() > 25) e.kb.setLength(5);
    if (amount >= 40 * W) { e.staggerT = Math.max(e.staggerT, Math.min(0.8, 0.3 + amount / (W * 250))); e.reactT = Math.max(e.reactT || 0, e.staggerT); }
  }
  // Which weak-point zone a world hit point lands on (weakpoints.js).
  weakZone(e, p) {
    if (!p) return null;
    if (e.T.kind === 'flyer') return zoneAt('flyer', { r: p.distanceTo(e.center) / (e.T.radius || 0.6) });
    const sc = e.T.kind === 'humanoid' ? e.T.scale || 1 : 1;
    return zoneAt(e.T.kind, localHit(p, { px: e.position.x, py: e.position.y, pz: e.position.z, yaw: e.yaw, scale: sc }), e.crouch);
  }
  // An aimed hit: weak points take their bonus, plates soak until knocked off.
  weakHit(e, point, amount, pry) {
    const zone = this.weakZone(e, point);
    if (!zone) return amount;
    e.plates ||= freshPlates();
    const res = strike(e.type, zone, amount, e.plates, { pry });
    if (res.knocked) this.knockPlate(e, res.knocked, point);
    return res.dmg;
  }
  /* Shield and rocket rack (weakpoints.js). Returns false when the shield took the whole hit. */
  gearHit(e, point, amount, impulse) {
    const d = impulse && impulse.lengthSq() > 1e-8 ? impulse.clone().normalize() : null;
    const loc = localHit(point, { px: e.position.x, py: e.position.y, pz: e.position.z, yaw: e.yaw, scale: e.T.scale || 1 }, d);
    e.plates ||= freshPlates();
    if (e.shieldHp > 0 && !(e.plates.off & PLATE_BIT.shield) && !((e.broken || 0) & PART_BIT.armL) && shieldBlocks(loc, d ? d.y : 0)) {
      e.shieldHp -= amount;
      e.aggro = true; e.aggroT = Math.max(e.aggroT || 0, 10);
      this.game.combat?.sparks?.(point.clone(), d ? d.clone().negate() : new THREE.Vector3(0, 1, 0), 8);
      sfx.hit?.();
      if (e.shieldHp <= 0) this.dropShield(e, point);
      return false;
    }
    if (!(e.plates.off & PLATE_BIT.pod) && podHit(loc) && (e.podHp -= amount) <= 0) this.cookOffPod(e, point);
    return true;
  }
  dropShield(e, point) {
    if (!e.plates || e.plates.off & PLATE_BIT.shield) return;
    e.plates.off |= PLATE_BIT.shield; e.shieldHp = 0;
    const g = this.game;
    g.combat?.sparks?.((point || e.center).clone(), new THREE.Vector3(0, 1, 0), 20);
    sfx.thud(0.8);
    if (e.weapons.some((w) => w.id !== 'melee')) e.usesCover = true; // bare now: it starts hiding
    if (g.hud && g.camera && e.position.distanceTo(g.camera.position) < 90) g.hud.toast(`${e.T.name}: shield shattered`, 1300);
  }
  // The rack goes up with whatever rockets are left in it, hurting the carrier, its neighbours and anyone close.
  cookOffPod(e, point) {
    e.plates.off |= PLATE_BIT.pod;
    const w = e.weapons.find((x) => x.id === 'rocket');
    const n = !w ? 0 : w.ammo === Infinity ? AMMO.rocket : Math.max(0, w.ammo);
    if (w) {
      e.weapons = e.weapons.filter((x) => x !== w);
      if (!e.weapons.length) e.weapons = [{ id: 'melee', W: ENEMY_WEAPONS.melee, left: 1, cd: 0.5, charge: 0, ammo: Infinity }];
      if (e.weaponModel === 'rocket') e.weaponModel = e.weapons.find((x) => GUN_MODELS.includes(x.id))?.id || null;
    }
    const { r, dmg } = cookOff(n);
    const at = e.position.clone(); at.y += POD.h * (e.T.scale || 1) + 0.3;
    this.game.combat?.explosionFx?.(at.clone(), Math.min(4, 1 + n * 0.6));
    this.game.enemyBlast?.(at, r, dmg, 'Rocket pod cook-off');
    for (const o of [...this.list]) {
      if (!o.alive || o === e) continue;
      const dd = o.center.distanceTo(at);
      if (dd < r) this.damage(o, dmg * (1 - dd / r), o.position.clone().sub(at).setY(0.5).normalize().multiplyScalar(4), at, null);
    }
    if (this.game.hud && this.game.camera && e.position.distanceTo(this.game.camera.position) < 120) this.game.hud.toast(`${e.T.name}: rocket pod cooked off${n ? ` (${n} rocket${n > 1 ? 's' : ''})` : ''}`, 1600);
    if (e.alive) this.damage(e, dmg * 0.8, new THREE.Vector3(0, 2, 0), at, null);
  }
  knockPlate(e, name, point) {
    const g = this.game, at = (point || e.center).clone();
    g.combat?.sparks?.(at, new THREE.Vector3(0, 1, 0), 24);
    sfx.thud(0.9);
    // Bare armour makes a machine careful: it looks for cover. A Wyvern without its rotor flies low and slow.
    if (name === 'rotor') e.rotorOff = true;
    else if (e.T.kind !== 'flyer' && !e.weapons.every((w) => w.id === 'melee')) e.usesCover = true;
    if (g.hud && g.controlMode !== 'drone' && at.distanceTo(g.camera.position) < 90) g.hud.toast(PLATE_TOAST[name](e.T.name), 1300);
  }
  damage(e, amount, impulse, point, by, opt = {}) {
    if (!e.alive) return false;
    if (e.dormant) this.wake(e, point); // a shot wakes a sleeper, whatever the Song says
    if (opt.aimed && !e.proxy && point && e.T.kind === 'humanoid' && !this.gearHit(e, point, amount, impulse)) return false; // into the shield
    if (opt.aimed && !e.proxy) amount = this.weakHit(e, point, amount, opt.pry || 0);
    if (e.fk) amount *= e.fk.taken; // its forge's Plate-shop is down: thinner plate
    this.partHit(e, point, amount);
    e.hp -= amount;
    e.aggro = true; e.aggroT = 10;
    e.hurtT = 0; e.suppressT = Math.max(e.suppressT, 1.5);
    // Being hit reveals the nearest player to the machine.
    let near = null, nd = Infinity;
    for (const t of this.targets) { const d = t.pos.distanceTo(e.position); if (d < nd) { nd = d; near = t; } }
    if (near) { e.aw ||= {}; e.aw[near.kind + near.id] = 1.2; e.aggroKey = near.kind + near.id; }
    if (e.hp <= 0) { this.kill(e, impulse, point); this.game.onEnemyKilled(e, by); return true; }
    if (impulse && e.T.kind !== 'flyer') e.vy = Math.max(e.vy, Math.min(4, impulse.y * 0.3));
    this.react(e, amount, impulse, point);
    return false;
  }

  kill(e, impulse, point, silent, explode) {
    if (!e.alive) return;
    e.alive = false;
    e.releaseCover?.();
    if (!silent || explode) { this.game.loot?.machineDown(e); this.game.alert?.raise(e.position, e.target?.kind === 'merc' ? 0.12 : 0.35); }
    // Machines don't break. A squad that loses half its members inside 30 s closes ranks: a surviving
    // leader takes over, radios for help at once, and the rest stop hiding and press the attack.
    const sq = e.squad;
    if (sq && this.isHost && !silent) {
      sq.losses.push(this.time || 0);
      sq.losses = sq.losses.filter((t) => (this.time || 0) - t < 30);
      const left = sq.members.filter((m) => m.alive && m !== e);
      if (sq.leader === e && left.length) sq.leader = left[0];
      if (sq.losses.length >= Math.ceil(sq.start / 2) && left.length && !(sq.closedT > (this.time || 0))) {
        sq.closedT = (this.time || 0) + 30;
        for (const m of left) { m.closeRanks = 20; m.aggro = true; m.aggroT = Math.max(m.aggroT || 0, 20); m.flankCd = 0; }
        const L = sq.leader?.alive ? sq.leader : left[0];
        if (L.target && L.T.kind !== 'flyer') L.callCd = 0;
      }
    }
    const idx = this.list.indexOf(e);
    if (idx >= 0) this.list.splice(idx, 1);
    if ((!silent || explode) && !this.game.headless) { // headless AI replays have no meshes to break up
      const center = point || e.center;
      const strength = impulse ? Math.min(14, 3 + impulse.length()) : 5;
      let meshes;
      if (e.T.kind === 'humanoid') meshes = this.renderer(e.type).debris(e);
      else { meshes = []; e.mesh.traverse((o) => { if (o.isMesh) meshes.push(o); }); }
      this.game.combat.spawnDebris(meshes, center, strength, 0.85);
      if (e.T.kind === 'flyer') this.game.combat.explosionFx(e.position.clone(), e.T.small ? 2 : 4);
    }
    e.remove();
    if (this.isHost) this.game.net?.send({ t: 'ekill', id: e.id, p: (point || e.position).toArray().map((v) => +v.toFixed(2)), s: impulse ? impulse.length() : 5, x: explode ? 1 : 0 });
  }

  byId(id) { return this.list.find((e) => e.id === id); }

  // EMP: stun machines in range; kamikaze drones drop out of the sky.
  emp(pos, r, secs, by) {
    for (const e of [...this.list]) {
      if (!e.alive || e.center.distanceTo(pos) > r) continue;
      e.stunT = secs * (e.T.boss ? 0.3 : 1);
      e.vel.set(0, 0, 0);
      this.damage(e, e.T.small ? 999 : 12, new THREE.Vector3(0, 1, 0), e.center, by);
    }
  }
  tether(e, anchor, len, secs, by) { if (e?.alive) { e.tether = { anchor, len, t: secs }; e.droppedBy = by; } }
  release(e) { if (e) e.tether = null; }

  // ---------- networking ----------
  snapshot() {
    const r = (v) => Math.round(v * 10) / 10;
    return this.list.map((e) => [e.id, TYPE_IDS.indexOf(e.type), r(e.position.x), r(e.position.y), r(e.position.z), Math.round(e.yaw * 100) / 100, (e.anim.aim > 0.5 ? 1 : 0) | (e.anim.run ? 2 : 0) | (e.stunT > 0 ? 4 : 0) | (e.anim.crouch ? 8 : 0) | (e.hackedT > 0 ? 16 : 0) | (e.beaconT > 0 ? 32 : 0), Math.round((e.hp / e.maxHp) * 9), e.broken || 0, e.plates?.off || 0]);
  }
  applySnapshot(arr) {
    const seen = new Set(), now = performance.now();
    for (const [id, ti, x, y, z, yaw, flags, hp, br, po] of arr) {
      seen.add(id);
      let e = this.byId(id);
      if (!e) { e = new Enemy(this, TYPE_IDS[ti], new THREE.Vector3(x, y, z), { id, proxy: true, weapons: [] }); this.list.push(e); }
      e.hp = (hp / 9) * e.maxHp; e.broken = br || 0;
      if (po) { e.plates ||= freshPlates(); e.plates.off = po; e.rotorOff = !!(po & PLATE_BIT.rotor); }
      e.buffer.push({ t: now, p: new THREE.Vector3(x, y, z), yaw, aim: flags & 1, run: !!(flags & 2), crouch: !!(flags & 8) });
      e.hackedT = flags & 16 ? 1 : 0; e.beaconT = flags & 32 ? 1 : 0;
      if (e.buffer.length > 10) e.buffer.shift();
    }
    for (const e of [...this.list]) if (!seen.has(e.id)) this.kill(e, null, null, true);
  }
  remoteKill(id, p, s, x) {
    const e = this.byId(id);
    if (e) this.kill(e, new THREE.Vector3(0, s, 0), new THREE.Vector3(...p), false, !!x);
  }

  clear() {
    for (const e of this.list) e.remove();
    this.list = [];
    for (const r of Object.values(this.renderers)) r.dispose();
    this.renderers = {};
    this.fire.clear();
    for (const l of this.lasers) { this.game.scene.remove(l); l.geometry.dispose(); }
    this.lasers.length = 0; this.laserMat?.dispose(); this.laserMat = null;
    phys.world.removeCharacterController(this.controller);
  }
}

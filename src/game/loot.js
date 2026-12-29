/* Scavenging: fallen soldiers and gear piles (seeded per map), mercenary bodies, machine scrap, and
   medkits. Walk up and press Interact to search. Scrap from machines gives spare parts for drone
   repairs; machine drones (HK gunships, kamikaze FPVs) carry motors and props that fit yours, so
   they are worth more. Everyone builds the same seeded loot; a taken pile disappears for all. */
import { hasBook } from './relics.js';
import * as THREE from 'three';
import { tierOf, catechism } from './song.js';
import { sfx } from '../core/audio.js';
import { rng } from '../world/arena.js';
import { buildHumanoid, poseHumanoid } from './humanoid.js';
import { SOLDIER_MODELS } from './models.js';
import { HUMAN_WEAPONS } from './human.js';
import { MEDS, MEDKIT_MAX } from './wounds.js';
import { GRENADE_MAX } from './stash.js';
import { KIT, KIT_MAX } from './kit.js';
import { fillPlan } from '../world/grid/marks.js';
import { TEST_ID } from './testBuilding.js';
import { freeTree } from '../core/dispose.js';

export { MEDKIT_MAX };
const mat = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, metalness: 0.1, ...extra });
const MATS = {
  bag: mat('#4a4f36'), strap: mat('#2a2c22'), box: mat('#3d4a33'), red: mat('#b3262e'), white: mat('#e9e6df'),
  scrap: mat('#8c939c', { metalness: 0.8, roughness: 0.4 }), dark: mat('#2a2d33', { metalness: 0.7, roughness: 0.45 }),
  eye: mat('#ff1a1a', { emissive: '#ff0000', emissiveIntensity: 2 }),
};

// The lamp by the door of a building with a strongbox: amber while it is shut, dead once it is open.
const LAMP = { geo: new THREE.BoxGeometry(0.22, 0.34, 0.2), lit: mat('#c8862a', { emissive: '#ff9a2e', emissiveIntensity: 1 }), dead: mat('#3a332a') };

function meshOf(kind) {
  const g = new THREE.Group();
  const add = (geo, m, x, y, z, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = true; g.add(o); return o; };
  if (kind === 'medkit') {
    add(new THREE.BoxGeometry(0.42, 0.18, 0.3), MATS.white, 0, 0.09, 0);
    add(new THREE.BoxGeometry(0.2, 0.19, 0.06), MATS.red, 0, 0.09, 0);
    add(new THREE.BoxGeometry(0.06, 0.19, 0.2), MATS.red, 0, 0.09, 0);
  } else if (kind === 'salvage') {
    // Salvage cache: cable spool, a bundle of busbars, a junction box torn off a wall.
    const cu = mat('#b8733f', { metalness: 0.8, roughness: 0.35 });
    const sp = add(new THREE.CylinderGeometry(0.22, 0.22, 0.2, 12), MATS.dark, 0, 0.22, 0); sp.rotation.x = Math.PI / 2;
    add(new THREE.TorusGeometry(0.17, 0.05, 6, 14), cu, 0, 0.22, 0);
    for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.5, 0.03, 0.05), cu, 0.38, 0.02 + i * 0.03, -0.1 + (i % 2) * 0.06, 0.2 * i);
    add(new THREE.BoxGeometry(0.26, 0.3, 0.12), MATS.box, -0.35, 0.15, 0.15, 0.6);
  } else if (kind === 'sunken') {
    // A strongbox gone down with a wherry: iron-banded, weed-hung.
    add(new THREE.BoxGeometry(0.62, 0.36, 0.42), MATS.box, 0, 0.18, 0, 0.3);
    for (const x of [-0.2, 0.2]) add(new THREE.BoxGeometry(0.05, 0.38, 0.44), MATS.dark, x, 0.18, 0, 0.3);
    add(new THREE.BoxGeometry(0.1, 0.4, 0.1), mat('#3e5a2a', { roughness: 1 }), 0.32, 0.3, 0.1, 0.9);
  } else if (kind === 'prize') {
    // A strongbox: iron-banded, a brass lock on the front.
    add(new THREE.BoxGeometry(0.7, 0.42, 0.46), MATS.box, 0, 0.21, 0);
    for (const x of [-0.24, 0.24]) add(new THREE.BoxGeometry(0.06, 0.44, 0.48), MATS.dark, x, 0.21, 0);
    add(new THREE.BoxGeometry(0.12, 0.14, 0.04), mat('#d8a63a', { metalness: 0.8, roughness: 0.35, emissive: '#6b4a10' }), 0, 0.26, -0.24);
  } else if (kind === 'book') {
    // An Order book: leather boards, brass clasps, a ribbon.
    add(new THREE.BoxGeometry(0.3, 0.07, 0.22), mat('#5a2e1c', { roughness: 0.8 }), 0, 0.035, 0, 0.35);
    add(new THREE.BoxGeometry(0.28, 0.055, 0.2), mat('#d8cfb4', { roughness: 1 }), 0.012, 0.035, 0, 0.35);
    add(new THREE.BoxGeometry(0.04, 0.075, 0.03), mat('#b08a3a', { metalness: 0.8, roughness: 0.4 }), 0.13, 0.035, 0.05, 0.35);
    add(new THREE.BoxGeometry(0.02, 0.005, 0.12), mat('#8a1a1a'), 0.05, 0.072, -0.14, 0.35);
  } else if (kind === 'sense') {
    // A sheared sense-table: the head box, eye-slits still lit.
    add(new THREE.BoxGeometry(0.24, 0.24, 0.26), MATS.scrap, 0, 0.12, 0, 0.5);
    add(new THREE.BoxGeometry(0.05, 0.03, 0.02), MATS.eye, 0.05, 0.16, -0.13, 0.5);
    add(new THREE.BoxGeometry(0.05, 0.03, 0.02), MATS.eye, -0.05, 0.16, -0.13, 0.5);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6), MATS.dark, 0, 0.02, 0.1);
  } else if (kind === 'limb') {
    // Torn actuator: a limb segment with its joint ball and cut cables.
    const l = add(new THREE.CylinderGeometry(0.07, 0.06, 0.6, 8), MATS.scrap, 0, 0.07, 0, 0.8); l.rotation.z = Math.PI / 2;
    add(new THREE.SphereGeometry(0.1, 8, 6), MATS.dark, 0.32, 0.09, 0);
    for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.16, 0.015, 0.015), mat('#b8733f', { metalness: 0.8 }), -0.36, 0.06 + i * 0.03, (i - 1) * 0.03, 0.4 * i);
  } else if (kind.startsWith('hostgun')) {
    // A Host weapon still clamped in its torn forearm.
    const b = add(new THREE.BoxGeometry(0.12, 0.14, 0.7), MATS.dark, 0, 0.08, 0, 0.6);
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.35, 8), MATS.scrap, 0.22, 0.1, -0.3, 0.6).rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.05, 0.05, 0.08), MATS.eye, -0.03, 0.16, 0.1, 0.6);
    add(new THREE.CylinderGeometry(0.06, 0.05, 0.4, 8), MATS.scrap, -0.2, 0.07, 0.3, 0.6).rotation.z = Math.PI / 2;
    b.userData.glow = true;
  } else if (kind === 'scrap' || kind === 'dronescrap') {
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.12 + Math.random() * 0.2, 0.05 + Math.random() * 0.08, 0.1 + Math.random() * 0.25), i % 2 ? MATS.scrap : MATS.dark, (Math.random() - 0.5) * 0.5, 0.05, (Math.random() - 0.5) * 0.5, Math.random() * 3);
    add(new THREE.SphereGeometry(0.04, 8, 6), MATS.eye, 0.05, 0.1, 0.05);
    if (kind === 'dronescrap') for (let i = 0; i < 2; i++) { const p = add(new THREE.BoxGeometry(0.4, 0.01, 0.04), MATS.white, (i - 0.5) * 0.3, 0.12, 0.1, Math.random() * 3); p.rotation.z = 0.3; }
  } else {
    // Gear pile: duffel, ammo can, a helmet.
    add(new THREE.CapsuleGeometry(0.16, 0.45, 4, 8), MATS.bag, 0, 0.16, 0).rotation.z = Math.PI / 2;
    add(new THREE.BoxGeometry(0.3, 0.2, 0.16), MATS.box, 0.35, 0.1, 0.2, 0.4);
    add(new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), MATS.box, -0.3, 0.02, 0.25);
  }
  return g;
}

export class Loot {
  constructor(game, world) {
    this.game = game;
    this.world = world;
    this.items = new Map();
    this.root = new THREE.Group();
    world.root.add(this.root);
    const r = rng(((world.seed ?? 1) | 0) * 13 + 5);
    const n = Math.round(14 * Math.sqrt((world.bounds || 330) / 330) * (game.wardMode?.loot || 1)); // quiet ward, rich ward
    for (let i = 0; i < n; i++) {
      const p = world.randomGroundPoint(r);
      if (!p) continue;
      const roll = r();
      const kind = roll < 0.4 ? 'body' : roll < 0.75 ? 'gear' : 'medkit';
      this.add(`s${i}`, kind, p, r);
    }
    // Salvage: copper, cable and boards worth stripping. The reason anyone comes down here. The
    // scavengers go after the same caches, so they run out.
    for (let i = 0; i < Math.round(n * 1.3); i++) { const p = world.randomGroundPoint(r); if (p) this.add(`v${i}`, 'salvage', p, r); }
    // Sunken strongboxes on the canal bed (1.6-3.2 m down): dive for them.
    if (world.waterDepthAt) {
      const B = (world.bounds || 245) - 10;
      for (let t = 0, made = 0; t < 3000 && made < Math.round(n * 0.5); t++) {
        const x = (r() * 2 - 1) * B, z = (r() * 2 - 1) * B, d = world.waterDepthAt(x, z);
        if (d < 1.6 || d > 3.2) continue;
        this.add(`w${made++}`, 'sunken', new THREE.Vector3(x, world.groundAt(x, z), z), r);
      }
    }
    // Interiors: supplies left behind inside hollow buildings, upstairs included.
    const spots = world.interiorSpots || [];
    for (let i = 0; i < Math.min(spots.length, Math.round(n * 0.8)); i++) {
      const p = spots[Math.floor(r() * spots.length)];
      const roll = r();
      this.add(`i${i}`, roll < 0.25 ? 'body' : roll < 0.5 ? 'gear' : roll < 0.8 ? 'salvage' : 'medkit', p.clone(), r);
    }
    this.fillBuildings();
  }

  /* Buildings designed in the BuildingModule: a strongbox in a few of them (its lamp hangs by the door),
     supplies in some of the others, on the loot and objective marks of their files (world/grid/marks.js).
     Its own random stream, so the rest of the ward's loot stays where it was. A building on test shows
     every mark it has. */
  fillBuildings() {
    const w = this.world, r = rng(((w.seed ?? 1) | 0) * 19 + 11), home = w.home;
    this.lamps = new Map(); // building -> its lamp
    const sites = (w.buildings || []).filter((b) => b.style === 'prefab' && b.markers?.length);
    const test = sites.find((b) => b.prefab === TEST_ID);
    const dry = (b) => !((w.waterDepthAt?.(b.cx, b.cz) ?? 0) > 0.3);
    const plan = test
      ? { prizes: test.markers.filter((m) => m.kind === 'objective').slice(0, 1).map((mark) => ({ b: test, mark })), loot: test.markers.filter((m) => m.kind === 'loot').map((mark) => ({ b: test, mark })) }
      : fillPlan(sites, { bounds: w.bounds, r, ok: (b, prize) => dry(b) && !(prize && home && Math.hypot(b.cx - home.x, b.cz - home.z) < 50) });
    plan.prizes.forEach(({ b, mark }, i) => {
      const it = this.add(`z${i}`, 'prize', mark.pos, r); it.indoors = true; it.site = b;
      if (!b.lamp) return;
      const lamp = new THREE.Mesh(LAMP.geo, LAMP.lit); lamp.position.copy(b.lamp); this.root.add(lamp); this.lamps.set(b, lamp);
    });
    plan.loot.forEach(({ mark }, i) => {
      const roll = r();
      this.add(`b${i}`, roll < 0.1 ? 'body' : roll < 0.45 ? 'gear' : roll < 0.85 ? 'salvage' : 'medkit', mark.pos, r).indoors = true;
    });
  }

  add(id, kind, pos, r = Math.random, drop = false) {
    if (this.items.has(id)) return;
    let g;
    if (kind === 'body') {
      // A fallen soldier, face down, with gear beside them.
      g = new THREE.Group();
      const h = buildHumanoid('soldier', { kit: ['rifle', 'gunner', 'marksman', 'breacher'][Math.floor(r() * 4)], jitter: -0.06, model: SOLDIER_MODELS[[...id].reduce((h, c) => h + c.charCodeAt(0), 0) % 2] }) // from the id: no extra rng draw, same on every peer;
      h.root.rotation.set(-Math.PI / 2 + 0.05, r() * 6, 0, 'YXZ');
      h.root.position.y = 0.18;
      poseHumanoid(h, { phase: 0, move: 0, aim: 0 });
      h.arms.forEach((a, i) => a.sh.rotation.set(-2.6 + i * 0.8, 0, a.side * 0.4));
      g.add(h.root);
      const bag = meshOf('gear'); bag.position.set(0.7, 0, 0.3); bag.scale.setScalar(0.8); g.add(bag);
      this.game.thermal.add(h.root, 0.25); // cold
    } else g = meshOf(kind);
    g.position.copy(pos);
    g.position.y = Math.max(this.world.groundAt(pos.x, pos.z), pos.y) + 0.02; // upstairs spots keep their floor
    this.root.add(g);
    const it = { id, kind, pos: g.position.clone(), g, seed: Math.floor(r() * 1e9) };
    this.items.set(id, it);
    if (drop) { g.position.y = it.pos.y = pos.y; this.fall(it); }
    return it;
  }

  // Dropped from a Sparrow (or let go by a claw): falls, bounces once, settles.
  fall(it) { if (it) { it.vy = 0; it.falling = true; it.spin = (Math.random() - 0.5) * 6; } }
  tick(dt) {
    for (const it of this.items.values()) {
      if (!it.falling) continue;
      it.vy -= 9.81 * dt;
      it.g.position.y += it.vy * dt; it.g.rotation.y += it.spin * dt;
      const floor = this.world.groundAt(it.g.position.x, it.g.position.z) + 0.02;
      if (it.g.position.y <= floor) {
        it.g.position.y = floor;
        if (it.vy < -2.5) { sfx.thud(Math.min(1, -it.vy / 10)); it.vy *= -0.3; it.spin *= 0.5; } else { it.falling = false; it.vy = 0; }
      }
      it.pos.copy(it.g.position);
    }
  }

  // Machine killed: some drop scrap. Deterministic per machine id so every peer agrees.
  machineDown(e) {
    const flyer = e.T.kind === 'flyer';
    const k = ((e.id * 2654435761) >>> 0) / 4294967296;
    const chance = flyer ? (e.T.small ? 0.45 : 0.9) : e.type === 'heavy' || e.type === 'commander' ? 0.75 : e.type === 'crawler' ? 0.6 : 0.35;
    if (k > chance) return;
    const pos = e.position.clone();
    pos.y = this.world.groundAt(pos.x, pos.z);
    const it = this.add(`e${e.id}`, flyer ? 'dronescrap' : 'scrap', pos);
    // Hardened wrecks keep a warm core for a Signal Coffin.
    const t = tierOf(e);
    if (it && t >= 1 && t <= 2) { it.tier = t; it.cat = catechism(e); }
  }
  // A part sheared off a living machine (host decides; peers get the drop by message).
  partDrop(e, region, gun, at) {
    const kind = region === 'head' ? 'sense' : region === 'armR' && gun ? `hostgun:${gun}` : 'limb';
    const id = `p${e.id}${region}`;
    const p = (at || e.position).clone();
    p.x += (Math.random() - 0.5) * 0.8; p.z += (Math.random() - 0.5) * 0.8;
    this.add(id, kind, p, Math.random, true);
    this.game.net?.send({ t: 'ldrop', id, k: kind, p: p.toArray().map((v) => +v.toFixed(2)) });
  }
  mercDown(m) { this.add(`m${m.id}`, 'body', m.pos.clone()); }

  // A building came down: what was inside lands on the rubble.
  settle(b) {
    const lamp = this.lamps?.get(b); if (lamp) lamp.visible = false;
    for (const it of this.items.values()) {
      const dx = it.pos.x - b.cx, dz = it.pos.z - b.cz, lx = b.c * dx - b.s * dz, lz = b.s * dx + b.c * dz;
      if (Math.abs(lx) > b.hx + 0.5 || Math.abs(lz) > b.hz + 0.5) continue;
      it.pos.y = it.g.position.y = this.world.groundAt(it.pos.x, it.pos.z) + b.rubbleY(it.pos.x, it.pos.z) + 0.05;
    }
  }

  nearest(pos, r = 2.2) {
    let best = null, bd = r;
    for (const it of this.items.values()) { if (it.droneOnly) continue; const d = it.pos.distanceTo(pos); if (d < bd) { bd = d; best = it; } }
    return best;
  }

  label(it) { return { body: 'Search body', gear: 'Search gear', medkit: 'Take physick kit', scrap: 'Salvage machine parts', dronescrap: 'Salvage Sparrow parts', salvage: 'Strip salvage (copper, cable)', sunken: 'Prise open the strongbox', prize: 'Open the strongbox', sense: 'Take the sense-table', book: 'Take the book', limb: 'Strip the actuator' }[it.kind] || (it.kind.startsWith('hostgun') ? `Take the ${HUMAN_WEAPONS[it.kind.split(':')[1]]?.name || 'Host weapon'}` : 'Search'); }

  // A scavenger NPC took it (host): gone for everyone.
  npcTake(it) { this.remove(it.id); this.game.net?.send({ t: 'loot', id: it.id }); }

  // Local player takes it.
  take(it, h) {
    const rr = rng(it.seed);
    const got = [];
    const ammo = (k, n) => { const a = h.ammo[k]; if (!a) return; a.reserve = Math.min(HUMAN_WEAPONS[k].reserve * 2, a.reserve + n); got.push(`${HUMAN_WEAPONS[k].name} ${HUMAN_WEAPONS[k].xbow ? 'bolts' : 'ammo'}`); };
    if (it.kind === 'medkit') { if (h.medkits >= MEDKIT_MAX) { this.game.hud.toast(`Physick kits full (${MEDKIT_MAX})`, 1200); return false; } h.medkits++; got.push('medkit'); }
    if (it.kind === 'body' || it.kind === 'gear') {
      ammo('rifle', 30 + Math.floor(rr() * 60));
      if (rr() < 0.6) ammo('shotgun', 6 + Math.floor(rr() * 10));
      if (rr() < 0.6) ammo('pistol', 12 + Math.floor(rr() * 24));
      if (rr() < 0.5) { h.grenades = Math.min(GRENADE_MAX, h.grenades + 1); got.push('grenade'); }
      if (rr() < 0.4 && h.medkits < MEDKIT_MAX) { h.medkits++; got.push('medkit'); }
      if (rr() < 0.5) { const n = 1 + Math.floor(rr() * 2); h.spareParts += n; got.push(`${n} scrap`); }
      if (it.kind === 'body' && rr() < 0.5) { const m = 20 + Math.floor(rr() * 60); this.game.money += m; got.push(`${m} silver`); }
      // Field dressings: bandages, tourniquets and splints, up to what you can carry.
      for (const [k, p] of [['bandage', 0.45], ['tourniquet', 0.2], ['splint', 0.15]]) {
        if (rr() < p && h.meds && h.meds[k] < MEDS[k].max) { h.meds[k]++; got.push(MEDS[k].name.toLowerCase()); }
      }
    }
    if (it.kind === 'book' && this.game.relics) got.push(this.game.relics.recover(it));
    // Salvage Rite (Counter-Hex): reflashed Host parts give more, and sometimes still report home.
    if (['sense', 'limb', 'scrap'].includes(it.kind) && this.game.upg?.has('salvage')) {
      h.spareParts++; got.push('+1 reflashed');
      if (rr() < 1 / 6) { this.game.song?.raiseTrace(12, h.pos); setTimeout(() => this.game.hud?.toast('A reflashed part reported home · Briars · Trace +12', 2000), 1600); }
    }
    if (it.kind === 'sense') { const m = Math.round((60 + Math.floor(rr() * 70)) * (hasBook('hours') ? 1.3 : 1)); this.game.money += m; got.push(`a sense-table (${m} silver to the lens-grinders)`); h.spareParts++; got.push('1 scrap'); }
    if (it.kind === 'limb') { const n = 2 + Math.floor(rr() * 2); h.spareParts += n; got.push(`${n} scrap (actuators)`); }
    if (it.kind.startsWith('hostgun')) {
      const k = it.kind.split(':')[1];
      if (!h.takeCaptured?.(k)) { this.game.hud.toast('No hands free for it (Falconers only)', 1200); return false; }
      got.push(`the ${HUMAN_WEAPONS[k].name}: it fires until it burns out`);
    }
    if (it.kind === 'scrap') { const n = 1 + Math.floor(rr() * 2); h.spareParts += n; got.push(`${n} scrap`); }
    if (it.kind === 'salvage') { const m = 15 + Math.floor(rr() * 30); this.game.money += m; got.push(`${m} silver of copper`); if (rr() < 0.5) { h.spareParts++; got.push('1 scrap'); } }
    if (it.kind === 'sunken') { const m = 40 + Math.floor(rr() * 55); this.game.money += m; got.push(`${m} silver`); const n = 1 + Math.floor(rr() * 2); h.spareParts += n; got.push(`${n} scrap`); if (rr() < 0.35) ammo('pistol', 12); }
    if (it.kind === 'prize') {
      const m = 35 + Math.floor(rr() * 35), n = 1 + Math.floor(rr() * 2); this.game.money += m; h.spareParts += n; got.push(`${m} silver`, `${n} scrap`);
      const room = h.kit ? Object.keys(KIT).filter((k) => (h.kit[k] || 0) < KIT_MAX) : [];
      if (rr() < 0.5 && room.length) { const k = room[Math.floor(rr() * room.length)]; h.kit[k] = (h.kit[k] || 0) + 1; got.push(KIT[k].name.toLowerCase()); }
    }
    if (it.kind === 'dronescrap') {
      const n = 2 + Math.floor(rr() * 3); h.spareParts += n; got.push(`${n} Sparrow parts`);
      this.game.hangar?.chargeAll(0.35); got.push('battery cells');
    }
    this.game.hud.toast(`Found: ${got.join(', ') || 'nothing useful'}`, 2200);
    sfx.pickup();
    this.remove(it.id);
    this.game.net?.send({ t: 'loot', id: it.id });
    return true;
  }

  remove(id) {
    const it = this.items.get(id);
    if (!it) return;
    const lamp = it.site && this.lamps.get(it.site); if (lamp) lamp.material = LAMP.dead;
    this.game.thermal.remove(it.g);
    this.root.remove(it.g);
    freeTree(it.g);
    this.items.delete(id);
  }

  markers(pos) {
    const out = [];
    for (const it of this.items.values()) {
      const d = it.pos.distanceTo(pos);
      if (d < (this.game.diegetic ? 6 : 18)) out.push({ pos: it.pos.clone().setY(it.pos.y + 0.9), label: it.kind === 'book' ? '▤' : it.kind === 'medkit' ? '✚' : it.kind.startsWith('hostgun') ? '⚔' : it.kind === 'sense' ? '◉' : it.kind.includes('scrap') || it.kind === 'limb' ? '⚙' : it.kind === 'salvage' ? '◈' : it.kind === 'sunken' || it.kind === 'prize' ? '▣' : '⌂', color: it.kind === 'book' || it.kind === 'prize' ? '#e6b450' : it.kind === 'medkit' ? '#ff6b6b' : it.kind.startsWith('hostgun') ? '#ff9a3d' : '#c9d1d9' });
    }
    return out;
  }

  dispose() { this.root.parent?.remove(this.root); }
}

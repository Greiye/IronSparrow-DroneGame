/* Scavengers: Smallfolk salvage crews. They come in through a map exit, strip salvage, slip through
   Smallfolk doors the players can't open, avoid the machines (freeze, go prone, flee and hide until
   forgotten) and walk back out. They fight only when cornered, and turn on any player who shoots
   them. Killing one pays a bounty. Host-simulated. */
import * as THREE from 'three';
import { R, phys, GROUPS, GROUP, groups, own, removeBody, raycast } from '../core/physics.js';
import { usePartTexture, PartMatrices, mergeByPart } from '../enemies/partMesh.js';
import { newHeatMaterial } from '../core/effects.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildHumanoid, buildWeapon, poseHumanoid, HMATS } from './humanoid.js';
import { FEEL, freshFeel, feelTick, feelPose, feelRoll } from './bodyFeel.js';
import { sfx } from '../core/audio.js';
import { stepIndex, stepLoudness } from '../core/audiomath.js';
import { BOLT_TRACER } from './magazine.js';
import { ARMOUR } from './crossbow.js';
import { freeTree } from '../core/dispose.js';
import { npcHackPlan } from './hacking.js';
import { navSteer } from '../ai/nav.js';
import { Morale } from '../ai/morale.js';
import { approachPoint } from '../ai/noise.js';

const DEG = Math.PI / 180;
const LOS = groups(0xffff, GROUP.STATIC);
export const MERC_BOUNTY = 60;
export const MERC_AMMO = 90;   // rounds carried; resupply at camp
export const MAX_HIT = 0.75;   // NPC-vs-machine fights: never better than 75% accuracy
const RESPAWN_S = 20;

// A hacker's kit: a rugged laptop held open in front, with a directional antenna.
function hackKit() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, 0.22), new THREE.MeshStandardMaterial({ color: '#2b2f36' })); g.add(base);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.015), new THREE.MeshStandardMaterial({ color: '#1b1d20' })); lid.position.set(0, 0.1, 0.11); lid.rotation.x = -0.3; g.add(lid);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.17), new THREE.MeshBasicMaterial({ color: '#3ddc97' })); scr.position.set(0, 0.1, 0.1); scr.rotation.set(-0.3, Math.PI, 0); g.add(scr);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.4, 6), new THREE.MeshStandardMaterial({ color: '#111' })); ant.position.set(0.14, 0.25, 0.1); g.add(ant);
  g.position.set(0.15, -0.15, -0.25);
  return g;
}

// Rebel kits. Names come from the weapon; every one but the hacker carries a crossbow (no guns among
// the Free Folk): repeater, drum-fed heavy, long-rail, fanbow, or the silent single-shot.
// Kit ids (rifle, gunner, …) are kept for saves and the net.
export const MERC_KITS = {
  rifle: { name: 'Yeoman', model: 'xb-repeater', burst: 4, gap: 0.13, rest: 1.1, dmgE: 14, dmgP: 9, acc: 0, range: 100, ideal: 30 },
  gunner: { name: 'Volleyer', model: 'xb-heavy', burst: 10, gap: 0.09, rest: 1.8, dmgE: 9, dmgP: 6, acc: -0.08, range: 95, ideal: 30 },
  marksman: { name: 'Longshot', model: 'xb-long', burst: 1, gap: 0, rest: 2.0, dmgE: 42, dmgP: 22, acc: 0.1, range: 150, ideal: 55 },
  breacher: { name: 'Sapper', model: 'xb-fan', burst: 1, gap: 0, rest: 1.0, dmgE: 34, dmgP: 18, acc: 0.05, range: 50, ideal: 12, falloff: 40 },
  crossbow: { name: 'Arbalester', model: 'crossbow', burst: 1, gap: 0, rest: 2.6, dmgE: 60, dmgP: 20, acc: 0.12, range: 60, ideal: 25, silent: true },
  hacker: { name: 'Hacker', range: 100 },
};
const ROLES = Object.keys(MERC_KITS);
// A rebel's chance to put a bolt on target at `d` metres (the rest go wide).
export const mercHitChance = (K, d) => Math.min(MAX_HIT, 0.9 - d / 260 + K.acc);
/* A rebel bolt on a machine. The silent crossbow is armour-limited like the Falconer's (it does
   real harm only to vermin, flyers and a Testudo with its plates gone); magazine kits do their full dmgE. */
export const mercBoltDamage = (K, type, hpFrac = 1) => (K.silent ? K.dmgE * (ARMOUR[type] ?? 0.4) * (type === 'crawler' && hpFrac < 0.5 ? 3.5 : 1) : K.dmgE);
export function rollRole() {
  const r = Math.random();
  return r < 0.05 ? 'hacker' : r < 0.42 ? 'rifle' : r < 0.58 ? 'gunner' : r < 0.72 ? 'marksman' : r < 0.86 ? 'crossbow' : 'breacher';
}
const roleCount = {};

let nextId = 1;
class Merc {
  constructor(mgr, pos, squad, id, proxy, role = 'rifle') {
    this.mgr = mgr; this.id = id ?? nextId++; this.squad = squad; this.proxy = !!proxy; this.role = MERC_KITS[role] ? role : 'rifle';
    this.kit = MERC_KITS[this.role];
    roleCount[this.role] = (roleCount[this.role] || 0) + 1;
    this.name = `${this.kit.name} ${proxy ? this.id : roleCount[this.role]}`;
    this.pos = pos.clone(); this.vel = new THREE.Vector3(); this.yaw = Math.random() * 6; this.vy = 0;
    this.hp = 80; this.alive = true; this.cd = Math.random(); this.burst = MERC_KITS[this.role]?.burst || 4; this.thinkT = Math.random() * 0.4;
    this.ammo = MERC_AMMO; this.cover = null; this.coverT = 0; this.peekT = 0; this.peek = true;
    this.target = null; this.hostile = new Set(); this.buffer = [];
    this.anim = { phase: Math.random() * 6, move: 0, aim: 0, run: false };
    this.model = buildHumanoid('soldier', { kit: this.role, jitter: Math.round((Math.random() - 0.5) * 4) * 0.03 });
    if (this.role === 'hacker') this.model.chest.add(hackKit()); else this.model.hand.add(buildWeapon(this.kit.model));
    this.kitKey = this.role + ':' + this.model.model; // MercRenderer instances each kit and soldier model apart
    // The posed skeleton stays off-scene: MercRenderer draws every scavenger's parts as instances.
    // A hacker's chest kit is drawn as a normal object that follows the chest.
    this.model.root.updateMatrixWorld(true);
    if (this.role === 'hacker') { this.extra = this.model.chest.children.at(-1); this.extraLocal = this.extra.matrix.clone(); }
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y + 0.9, pos.z));
    this.collider = own(phys.world.createCollider(R.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(GROUPS.remote), this.body), 'merc', this);
  }
  get center() { return this.pos.clone().setY(this.pos.y + 0.95); }
  get eye() { return this.pos.clone().setY(this.pos.y + 1.6); }

  perceive() {
    const g = this.mgr.game, eye = this.eye;
    let best = null, bd = this.kit.range;
    for (const e of g.enemies?.list || []) {
      if (e.hackedT > 0) continue;
      const d = e.center.distanceTo(eye);
      if (d < bd && this.see(eye, e.center, d)) { bd = d; best = { kind: 'enemy', ref: e, pos: e.center }; }
    }
    for (const t of g.targets()) {
      if (t.kind === 'merc' || (!this.hostile.has(t.id) && t.side !== 'machine')) continue; // machine-side players are always fair game
      const d = t.pos.distanceTo(eye);
      if (d < Math.min(bd, 110) && this.see(eye, t.pos, d)) { bd = d; best = { kind: 'player', ref: t, pos: t.pos }; }
    }
    // A beat to react when a new machine shows up.
    if (best && best.ref !== this.target?.ref) this.cd = Math.max(this.cd, 0.6 + Math.random() * 0.5);
    this.target = best;
  }
  see(a, b, d) { const h = raycast(a, b.clone().sub(a).normalize(), d, { groups: LOS }); return !h || h.distance > d - 1; }

  // ---- Scavenger behaviour --------------------------------------------------------------
  // Smallfolk salvagers, not soldiers. They sneak between salvage caches and Smallfolk doors,
  // freeze or drop prone when a machine passes, and if one spots them they run and hide until it
  // forgets them. They only fight when cornered. Once the bags are full they walk out of the map.
  threats() {
    const g = this.mgr.game, eye = this.eye;
    let near = null, nd = 48, spotter = null, sd = 1e9;
    for (const e of g.enemies?.list || []) {
      if (!e.alive || e.hackedT > 0) continue;
      const d = e.position.distanceTo(this.pos);
      if (e.target?.ref === this && e.visible && d < sd) { sd = d; spotter = e; }
      if (d < nd && (d < 14 || this.see(eye, e.center, d))) { nd = d; near = e; }
    }
    this.near = near; this.nearD = nd; this.spotter = spotter; this.spotD = sd;
  }

  update(dt) {
    if (this.proxy) return this.interpolate(dt);
    if (this.inside) return this.insideTick(dt);
    const g = this.mgr.game, sq = this.squad;
    this.firedT = Math.max(0, (this.firedT || 0) - dt);
    if ((this.thinkT -= dt) <= 0) { this.thinkT = 0.35; this.threats(); }
    this.anim.aim = 0;
    let goal = sq.goal, run = false, face = null, crouch = false, prone = false, still = false;
    const spot = this.spotter;
    this.swims = sq.alarmT > 0; // they take to the water only to get away
    if (spot?.alive) { sq.alarmT = 10; sq.fleeFrom = spot.position.clone(); }
    if (sq.routed && !(sq.alarmT > 0)) {
      // Routed: run for the exit, firing back only at a machine right on top of them.
      run = true;
      if (spot?.alive && this.spotD < 8 && this.role !== 'hacker') { face = spot.center; this.anim.aim = 1; this.shoot(spot, dt); }
    } else if (sq.alarmT > 0) {
      // Spotted: run away from the machine, then hide until it gives up.
      if (!this.fleeTo || (this.fleeReT -= dt) <= 0) {
        this.fleeReT = 3;
        const from = sq.fleeFrom || this.pos;
        const away = this.pos.clone().sub(from).setY(0); if (away.lengthSq() < 0.01) away.set(Math.random() - 0.5, 0, Math.random() - 0.5);
        away.normalize();
        // Break line of sight first (cover away from it), else just put distance between them.
        const c = spot ? g.cover?.find(this.pos.clone().addScaledVector(away, 25), spot.center, { ideal: 60, minD: 35, maxD: 110, searchR: 30, rays: 3 }) : null;
        this.fleeTo = c ? c.pos.clone() : this.pos.clone().addScaledVector(away, 45 + Math.random() * 25);
      }
      goal = this.fleeTo;
      const far = Math.hypot(goal.x - this.pos.x, goal.z - this.pos.z) > 2;
      run = far; crouch = !far; prone = !far; still = !far; // in hiding: flat and still until it forgets
      // Cornered: a machine right on top of them. Shoot back as a last resort.
      if (spot?.alive && this.spotD < 8 && this.role !== 'hacker') { face = spot.center; this.anim.aim = 1; this.shoot(spot, dt); }
      if (this.role === 'hacker' && spot?.alive && this.spotD < 50) return this.hackerTick(dt, null);
    } else {
      this.fleeTo = null;
      const n = this.near;
      // Arbalesters pick off vermin and crippled machines that have not seen them: a bolt makes no noise.
      if (n && this.kit.silent && this.nearD < 38 && !n.target && this.prey(n)) { crouch = true; still = true; face = n.center; this.anim.aim = 1; this.shoot(n, dt); }
      else if (n && this.nearD < 22) { prone = this.nearD < 16; crouch = true; still = true; face = n.center; } // freeze; let it pass
      else if (n) crouch = true; // a machine in sight: sneak
      if (sq.gatherT > 0 && sq.target && this.pos.distanceTo(sq.target.pos) < 3) { crouch = true; still = true; face = sq.target.pos; }
    }
    // Check corners: while sneaking, glance left and right of the way they are going.
    let vel = new THREE.Vector3();
    if (goal && !still) {
      const off = sq.alarmT > 0 || sq.target ? new THREE.Vector3(Math.cos(this.id * 2.1) * 1.2, 0, Math.sin(this.id * 2.1) * 1.2) : new THREE.Vector3(Math.cos(this.id * 2.1) * 2.5, 0, Math.sin(this.id * 2.1) * 2.5);
      const to = navSteer(g.nav, this, goal.clone().add(off), dt).clone().sub(this.pos); to.y = 0;
      if (to.length() > 0.8) vel = to.normalize().multiplyScalar(run ? 5 : crouch ? 2 : 3);
    }
    this.scanT = (this.scanT || Math.random() * 6) + dt;
    let look = face;
    if (!look && vel.lengthSq() > 0.1) {
      const glance = crouch || sq.wary > 0 ? Math.sin(this.scanT * 1.4) * 0.75 : 0;
      look = this.pos.clone().add(vel.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), glance));
    } else if (!look && still) look = this.pos.clone().add(new THREE.Vector3(-Math.sin(this.yaw + Math.sin(this.scanT * 0.7) * 0.9), 0, -Math.cos(this.yaw + Math.sin(this.scanT * 0.7) * 0.9)));
    this.move(dt, vel, look, crouch && !prone, prone, run);
  }

  // What a crossbow bolt can kill (BACKLOG X1): vermin, perched Hornets, damaged crawlers.
  prey(e) { return e.alive && (e.type === 'hk' || e.type === 'swarmer' || e.type === 'diver' || (e.type === 'crawler' && e.hp < e.maxHp * 0.6) || e.hp < e.maxHp * 0.25); }

  shoot(t, dt) {
    const g = this.mgr.game, K = this.kit;
    this.cd -= dt;
    if (this.cd > 0 || this.ammo <= 0 || !K.burst) return;
    this.burst--; this.cd = this.burst > 0 ? K.gap : K.rest + Math.random(); if (this.burst <= 0) this.burst = K.burst;
    this.ammo--; this.firedT = 1;
    const tp = t.center, d = tp.distanceTo(this.pos);
    const hitP = mercHitChance(K, d);
    const wide = Math.random() > hitP ? 0.14 : 0.03;
    const dir = tp.clone().sub(this.eye).normalize().add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(wide)).normalize();
    const hit = raycast(this.eye, dir, 200, { excludeBody: this.body });
    const end = hit ? hit.point : this.eye.addScaledVector(dir, 200);
    if (K.silent) {
      // A bolt: a thin dark streak, a twang only close by, and no shot for the machines to hear.
      g.combat.tracer(this.eye, end, 0x6b5a44, 0.03);
      if (g.camera.position.distanceTo(this.eye) < 25) sfx.twang();
      const e = hit?.owner?.type === 'enemy' ? hit.owner.ref : null;
      if (e) {
        const head = e.T.kind === 'humanoid' && hit.point.y > e.headY;
        if (head) e.blindT = Math.max(e.blindT || 0, 8); else if (e.T.kind !== 'flyer' && d < 25) e.lameT = Math.max(e.lameT || 0, 8);
        g.enemies.damage(e, mercBoltDamage(K, e.type, e.hp / e.maxHp), null, hit.point, 'merc');
      }
      return;
    }
    // A magazine crossbow: a pale bolt streak and the clack of the lock (loud enough for machines, unlike the silent kit).
    g.combat.tracer(this.eye, end, BOLT_TRACER);
    g.net?.fx({ t: 'shot', a: this.eye.toArray().map((v) => +v.toFixed(2)), b: end.toArray().map((v) => +v.toFixed(2)), x: 1, w: this.role });
    if (Math.random() < 0.5) sfx.weapon(this.role, this.eye);
    if (hit?.owner?.type === 'enemy') g.enemies.damage(hit.owner.ref, K.dmgE, dir, hit.point, 'merc');
  }

  move(dt, vel, look, crouch, prone, run) {
    if (look) {
      const want = Math.atan2(-(look.x - this.pos.x), -(look.z - this.pos.z));
      const dy = ((want - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.yaw += Math.sign(dy) * Math.min(Math.abs(dy), 4 * dt);
    }
    const ctl = this.mgr.ctl;
    this.vy = Math.max(-20, this.vy - 9.8 * dt);
    const wl = this.mgr.game.world.waterLevelAt(this.pos.x, this.pos.z);
    if (wl - this.pos.y > 1.3) { this.vy += (wl - 1.4 - this.pos.y) * 3 * dt + 9.8 * dt * 0.8; this.vy *= 0.9; vel = vel.clone().multiplyScalar(0.5); this.swimming = true; } else this.swimming = false;
    ctl.computeColliderMovement(this.collider, { x: vel.x * dt, y: this.vy * dt, z: vel.z * dt });
    const mv = ctl.computedMovement();
    if (ctl.computedGrounded()) this.vy = 0;
    const tr = this.body.translation();
    const next = { x: tr.x + mv.x, y: tr.y + mv.y, z: tr.z + mv.z };
    this.body.setNextKinematicTranslation(next);
    this.pos.set(next.x, next.y - 0.9, next.z);
    this.vel.set(mv.x / dt, 0, mv.z / dt);
    this.anim.crouch = crouch; this.anim.prone = prone;
    this.animate(dt, Math.hypot(mv.x, mv.z) / dt, run);
  }

  // Through a Smallfolk door: out of sight for a while, then back out with whatever was inside.
  goInside(door, t) {
    this.inside = { door, t }; this.model.root.visible = false; this.collider.setEnabled(false);
  }
  insideTick(dt) {
    const s = this.inside;
    if ((s.t -= dt) > 0) return;
    s.door.hold = 2.5;
    if (s.t > -0.8) return; // door swings open first
    this.inside = null; this.model.root.visible = true; this.collider.setEnabled(true);
    const p = s.door.pos.clone().addScaledVector(s.door.out, 0.4);
    this.body.setTranslation({ x: p.x, y: p.y + 0.9, z: p.z }, true); this.pos.copy(p);
    this.squad.haul = (this.squad.haul || 0) + 1;
  }

  // Hackers don't shoot: they find a machine in sight, crouch, and run the same pen-test steps the
  // player does (recon, exploit, payload), then usually flip its IFF so it fights for them.
  hackerTick(dt, goal) {
    const g = this.mgr.game;
    let face = null, crouch = false;
    this.hkCd = (this.hkCd || 0) - dt;
    if (this.hk) {
      const e = this.hk.e, d = e.center.distanceTo(this.eye);
      if (!e.alive || e.hackedT > 0) this.hk = null;
      else {
        if (d > 70 || !this.see(this.eye, e.center, d)) { if ((this.hk.lost += dt) > 2) this.hk = null; }
        else this.hk.lost = 0;
        if (this.hk) {
          this.hk.t += dt; face = e.center; crouch = true; goal = null;
          if (Math.random() < dt * 4) g.combat.tracer(this.eye.add(new THREE.Vector3(0, -0.3, 0)), e.center, 0x3ddc97, 0.1);
          if (this.hk.t >= this.hk.need) {
            if (Math.random() < this.hk.odds) {
              const p = e.T.kind === 'flyer' || Math.random() < 0.7 ? 'iff' : 'halt';
              g.enemies.applyHack(e, p, 'merc');
              if (g.human && g.human.pos.distanceTo(this.pos) < 140) g.hud.toast(`${this.name} ${p === 'iff' ? 'turned' : 'shut down'} a ${e.T.name}`, 1600);
            } else { e.aggro = true; e.aw ||= {}; e.aw['merc' + this.id] = 1.2; }
            this.hk = null; this.hkCd = 7;
          }
        }
      }
    } else if (this.hkCd <= 0 && this.target?.kind === 'enemy' && this.target.ref.alive && !(this.target.ref.hackedT > 0)) {
      const e = this.target.ref, plan = npcHackPlan(e);
      if (plan && e.center.distanceTo(this.eye) < 60) this.hk = { e, t: 0, need: plan.time, odds: plan.odds, lost: 0 };
      else goal = e.position; // get closer
    }
    let vel = new THREE.Vector3(), run = false;
    if (goal) {
      const off = new THREE.Vector3(Math.cos(this.id * 2.1) * 4, 0, Math.sin(this.id * 2.1) * 4);
      const to = navSteer(this.mgr.game.nav, this, goal.clone().add(off), dt).clone().sub(this.pos); to.y = 0;
      if (to.length() > 1.5) { run = to.length() > 25; vel = to.normalize().multiplyScalar(run ? 5 : 2.6); }
    }
    const look = face || (vel.lengthSq() > 0.1 ? this.pos.clone().add(vel) : null);
    if (look) {
      const want = Math.atan2(-(look.x - this.pos.x), -(look.z - this.pos.z));
      const dy = ((want - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.yaw += Math.sign(dy) * Math.min(Math.abs(dy), 4 * dt);
    }
    const ctl = this.mgr.ctl;
    this.vy = Math.max(-20, this.vy - 9.8 * dt);
    const wl = this.mgr.game.world.waterLevelAt(this.pos.x, this.pos.z);
    if (wl - this.pos.y > 1.3) { this.vy += (wl - 1.4 - this.pos.y) * 3 * dt + 9.8 * dt * 0.8; this.vy *= 0.9; vel = vel.clone().multiplyScalar(0.5); this.swimming = true; } else this.swimming = false;
    ctl.computeColliderMovement(this.collider, { x: vel.x * dt, y: this.vy * dt, z: vel.z * dt });
    const mv = ctl.computedMovement();
    if (ctl.computedGrounded()) this.vy = 0;
    const tr = this.body.translation();
    const next = { x: tr.x + mv.x, y: tr.y + mv.y, z: tr.z + mv.z };
    this.body.setNextKinematicTranslation(next);
    this.pos.set(next.x, next.y - 0.9, next.z);
    this.vel.set(mv.x / dt, 0, mv.z / dt);
    this.anim.crouch = crouch; this.anim.aim = this.hk ? 1 : 0;
    this.animate(dt, Math.hypot(mv.x, mv.z) / dt, run);
  }

  interpolate(dt) {
    const rt = performance.now() - 120, buf = this.buffer;
    while (buf.length > 2 && buf[1].t <= rt) buf.shift();
    if (!buf.length) return;
    let p = buf[0].p, yaw = buf[0].yaw;
    if (buf.length > 1 && rt > buf[0].t) { const a = buf[0], b = buf[1], k = Math.min(1, (rt - a.t) / Math.max(1, b.t - a.t)); p = a.p.clone().lerp(b.p, k); yaw = b.yaw; }
    const prev = this.pos.clone();
    this.pos.copy(p); this.yaw = yaw; this.anim.aim = buf[buf.length - 1].aim;
    if (dt > 0) this.vel.set((p.x - prev.x) / dt, 0, (p.z - prev.z) / dt); // for the cosmetic lean
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + 0.9, z: p.z });
    this.animate(dt, prev.distanceTo(p) / Math.max(dt, 1e-3), false);
  }

  animate(dt, sp, run) {
    const a = this.anim;
    a.move = Math.min(1, sp / 2); a.run = run || sp > 4;
    a.phase += dt * Math.min(sp, 6) * (a.run ? 2.2 : 3.2);
    const n = stepIndex(a.phase);
    if (n !== this.stepN) { this.stepN = n; sfx.footfall('soldier', this.pos, stepLoudness({ speed: sp, stance: a.prone ? 'prone' : 'stand', sprint: a.run, kg: 14 })); }
    const m = this.model, F = this.feel ||= freshFeel(false); // lean and bank (bodyFeel.js), cosmetic
    feelTick(F, dt, this.vel.x, this.vel.z, this.yaw, null, a.prone ? 0 : a.crouch ? FEEL.CROUCH_K : 1);
    feelPose(F, a);
    m.root.position.copy(this.pos);
    m.root.rotation.set(a.prone ? -1.45 : 0, this.yaw, feelRoll(F), 'YXZ');
    if (a.prone) m.root.position.y += 0.2;
    poseHumanoid(m, a);
  }

  remove() {
    if (this.extra) { this.extra.removeFromParent(); freeTree(this.extra); }
    freeTree(this.model.root);
    removeBody(this.body);
  }
}

/* The whole Yeomanry in a few draw calls: one InstancedMesh per kit and material, each part's matrix
   in a texture (enemies/partMesh.js), and one per weapon model and material. Filled each frame from
   each scavenger's posed off-scene skeleton. */
const MAX_MERCS = 48;
const KIT_MATS = new Map(); // `kit|material` -> materials reading that kit's texture, kept so a new ward compiles nothing
function kitMats(kitKey, src) {
  const key = `${kitKey}|${src.uuid}`;
  if (!KIT_MATS.has(key)) {
    const tex = { value: null }, draw = src.clone();
    draw.onBeforeCompile = src.onBeforeCompile; draw.customProgramCacheKey = src.customProgramCacheKey; // clone() leaves these out
    KIT_MATS.set(key, { tex, draw: usePartTexture(draw, tex), depth: usePartTexture(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), tex), heat: usePartTexture(newHeatMaterial(MERC_HEAT), tex) });
  }
  return KIT_MATS.get(key);
}
const MERC_HEAT = 0.92;
const byMaterial = (list, matOf) => { const by = new Map(); for (const x of list) { const m = matOf(x); (by.get(m) || by.set(m, []).get(m)).push(x); } return [...by]; };
class MercRenderer {
  constructor(game) { this.game = game; this.kits = {}; this.weapons = {}; this.extras = new THREE.Group(); game.scene.add(this.extras); }
  inst(geo, mat, M) {
    const im = new THREE.InstancedMesh(geo, mat, MAX_MERCS);
    im.count = 0; im.visible = false; im.castShadow = true; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (M) { im.customDepthMaterial = M.depth; im.userData.heatMat = M.heat; }
    this.game.scene.add(im); this.game.thermal.add(im, MERC_HEAT);
    return im;
  }
  kit(m) {
    if (!this.kits[m.kitKey]) {
      const parts = m.model.parts, bodies = new PartMatrices(parts.length, MAX_MERCS);
      const ims = byMaterial(parts.map((p, part) => ({ geo: p.mesh.geometry, mat: p.mesh.material, part })), (x) => x.mat).map(([mat, list]) => {
        const M = kitMats(m.kitKey, mat);
        M.tex.value = bodies.texture;
        return this.inst(mergeByPart(list), M.draw, M);
      });
      this.kits[m.kitKey] = { bodies, ims, n: 0 };
    }
    return this.kits[m.kitKey];
  }
  weapon(m) {
    const k = m.kit.model; if (!k) return null;
    if (!this.weapons[k]) {
      const w = m.model.hand.children.at(-1), pieces = [];
      const inv = new THREE.Matrix4().copy(m.model.hand.matrixWorld).invert();
      // Rigid, so its pieces merge, already in the hand's frame.
      w?.traverse((o) => { if (o.isMesh) pieces.push({ mat: o.material, geo: (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)) }); });
      this.weapons[k] = { ims: byMaterial(pieces, (x) => x.mat).map(([mat, list]) => this.inst(mergeGeometries(list.map((x) => x.geo)), mat)), n: 0 };
    }
    return this.weapons[k];
  }
  sets() { return [...Object.values(this.kits), ...Object.values(this.weapons)]; }
  render(list) {
    for (const s of this.sets()) s.n = 0;
    for (const m of list) {
      const show = m.alive && !m.inside;
      if (m.extra) { if (m.extra.parent !== this.extras) { m.extra.removeFromParent(); m.extra.matrixAutoUpdate = false; this.extras.add(m.extra); } m.extra.visible = show; }
      if (!show) continue;
      m.model.root.updateMatrixWorld(true);
      const K = this.kit(m);
      if (K.n < MAX_MERCS) { m.model.parts.forEach((p, j) => K.bodies.set(K.n, j, p.mesh.matrixWorld)); K.n++; }
      if (m.extra) { m.extra.matrix.multiplyMatrices(m.model.chest.matrixWorld, m.extraLocal); continue; }
      const W = this.weapon(m);
      if (W && W.n < MAX_MERCS) { for (const im of W.ims) im.setMatrixAt(W.n, m.model.hand.matrixWorld); W.n++; }
    }
    for (const s of this.sets()) {
      for (const im of s.ims) { im.count = s.n; im.visible = s.n > 0; if (s.n && !s.bodies) im.instanceMatrix.needsUpdate = true; }
      if (s.n) s.bodies?.upload();
    }
  }
  dispose() {
    for (const s of this.sets()) { s.bodies?.dispose(); for (const im of s.ims) { this.game.thermal.remove(im); this.game.scene.remove(im); im.dispose(); im.geometry.dispose(); } }
    this.game.scene.remove(this.extras);
  }
}

export class Mercs {
  constructor(game, isHost) {
    this.game = game; this.isHost = isHost; this.list = []; this.squads = []; this.snapT = 0;
    this.view = new MercRenderer(game);
    this.ctl = phys.world.createCharacterController(0.05);
    this.ctl.enableAutostep(0.45, 0.25, false);
    this.ctl.enableSnapToGround(0.6);
  }

  // Crews of three come in through a map exit, strip salvage and slip through Smallfolk doors, then
  // walk back out. A crew that is gone (out, or dead) is replaced by a new one after a while.
  spawnSquads(n) {
    for (let s = 0; s < n; s++) this.squads.push({ id: s, state: 'away', awayT: 2 + s * 9, goal: null, target: null, haul: 0, alarmT: 0, wary: 0, respawn: [] });
  }

  exits() { return this.game.world.gates || []; }

  newCrew(sq) {
    if (this.game.enemyCfg?.npc?.on === false && this.game.side !== 'machine') return;
    const E = this.exits(); if (!E.length) return;
    const gate = E[Math.floor(Math.random() * E.length)];
    const base = gate.pos.clone().addScaledVector(gate.inward, 14); base.y = this.game.world.groundAt(base.x, base.z);
    Object.assign(sq, { state: 'scavenge', goal: base.clone(), target: null, haul: 0, alarmT: 0, t: 0, gatherT: 0, camp: base.clone(), morale: new Morale(3), routed: false });
    for (let i = 0; i < 3; i++) this.list.push(new Merc(this, base.clone().add(new THREE.Vector3((i - 1) * 1.4, 0.3, (Math.random() - 0.5) * 2)), sq, undefined, false, rollRole()));
    sq.leaderId = this.list.at(-3).id;
  }

  // Next job: the nearest salvage worth stripping, or a Smallfolk door to slip into.
  pickTarget(sq, from) {
    const g = this.game, hp = g.human?.alive ? g.human.pos : null;
    const doors = g.world.npcDoors || [];
    if (doors.length && Math.random() < 0.35) {
      const cand = doors.filter((d) => !(d.usedT > 0) && d.pos.distanceTo(from) < 110);
      if (cand.length) { cand.sort((a, b) => a.pos.distanceTo(from) - b.pos.distanceTo(from)); const d = cand[Math.floor(Math.random() * Math.min(3, cand.length))]; return { door: d, pos: d.pos }; }
    }
    let best = null, bd = 180;
    for (const it of g.loot?.items.values() || []) {
      if (!['salvage', 'gear', 'scrap', 'dronescrap'].includes(it.kind) || it.falling || it.droneOnly || it.indoors) continue; // machines and crews can't path inside a building file
      if (hp && it.pos.distanceTo(hp) < 8) continue; // not from under a Falconer's nose
      const d = it.pos.distanceTo(from) * (0.7 + Math.random() * 0.6);
      if (d < bd) { bd = d; best = it; }
    }
    return best ? { item: best, pos: best.pos } : null;
  }

  squadTick(sq, dt) {
    const g = this.game;
    const members = this.list.filter((m) => m.squad === sq && m.alive);
    const outside = members.filter((m) => !m.inside);
    sq.alarmT = Math.max(0, (sq.alarmT || 0) - (outside.some((m) => m.spotter?.alive) ? 0 : dt));
    sq.wary = outside.some((m) => m.near) ? 3 : Math.max(0, (sq.wary || 0) - dt);
    if (sq.state === 'away') {
      if ((sq.awayT -= dt) <= 0) this.newCrew(sq);
      return;
    }
    if (!members.length) { sq.state = 'away'; sq.awayT = 35 + Math.random() * 40; return; }
    sq.t = (sq.t || 0) + dt;
    sq.morale?.tick(sq.t, dt);
    const lead = outside.find((m) => m.id === sq.leaderId) || outside[0] || members[0];
    // Broken (leader down, or two of three lost): drop the job and run for the nearest exit.
    if (sq.morale?.broken && sq.state === 'scavenge') {
      sq.state = 'leave'; sq.routed = true; sq.target = null;
      const E = this.exits(); let best = null, bd = Infinity;
      for (const e of E) { const d = e.pos.distanceTo(lead.pos); if (d < bd) { bd = d; best = e; } }
      sq.goal = best ? best.pos.clone() : lead.pos.clone();
      for (const m of outside) m.fleeTo = null;
    }
    if (sq.state === 'scavenge' && ((sq.haul || 0) >= 4 || sq.t > 240)) {
      sq.state = 'leave'; sq.target = null;
      const E = this.exits(); let best = null, bd = Infinity;
      for (const e of E) { const d = e.pos.distanceTo(lead.pos); if (d < bd) { bd = d; best = e; } }
      sq.goal = best ? best.pos.clone() : lead.pos.clone();
    }
    if (sq.state === 'leave') {
      // Out through the exit: gone from this ward, with the salvage.
      for (const m of outside) if (Math.hypot(m.pos.x - sq.goal.x, m.pos.z - sq.goal.z) < 9) this.despawn(m);
      return;
    }
    if (sq.alarmT > 0) return; // running and hiding: the job waits
    // Shared noise (ai/noise.js): a loud fight 30 m or more off means salvage soon. The crew drops what it
    // was after and works its way to 25 m short of the fight, then waits there for it to end.
    const heard = !sq.routed && g.noise?.heard(lead.pos, g.enemies?.time || 0, 1, { skipSide: 'folk', minD: 30 });
    if (heard && heard.n.id !== sq.noiseId && !sq.target?.door) {
      sq.noiseId = heard.n.id;
      const p = approachPoint(lead.pos, heard.n, 25);
      sq.target = { noise: true, pos: new THREE.Vector3(p.x, g.world.groundAt(p.x, p.z), p.z) }; sq.gatherT = 0; sq.goal = sq.target.pos.clone();
      return;
    }
    const T = sq.target;
    if (T?.item && !g.loot?.items.has(T.item.id)) sq.target = null;
    if (!sq.target) { sq.target = this.pickTarget(sq, lead.pos); sq.gatherT = 0; sq.goal = sq.target ? sq.target.pos.clone() : g.world.randomGroundPoint(); if (!sq.target) sq.haul = (sq.haul || 0) + 0.5; return; }
    if (sq.target.door) {
      const d = sq.target.door;
      for (const m of outside) {
        const dd = Math.hypot(m.pos.x - d.pos.x, m.pos.z - d.pos.z);
        if (dd < 3) d.hold = 1.5;
        if (dd < 1.4 && d.open > 0.8) m.goInside(d, 12 + Math.random() * 18 + m.id % 3 * 2);
      }
      if (!outside.length) { d.usedT = 120; sq.target = null; }
      return;
    }
    if (sq.target.noise) {
      // At the edge of the fight: wait while it is still loud, then go back to work.
      if (Math.hypot(lead.pos.x - sq.target.pos.x, lead.pos.z - sq.target.pos.z) < 4 && (sq.gatherT += dt) > 3 && !g.noise?.heard(lead.pos, g.enemies?.time || 0, 1, { skipSide: 'folk', maxAge: 2 })) sq.target = null;
      return;
    }
    if (Math.hypot(lead.pos.x - sq.target.pos.x, lead.pos.z - sq.target.pos.z) < 2.6) {
      sq.gatherT += dt;
      if (sq.gatherT > 4) { g.loot.npcTake(sq.target.item); sq.haul = (sq.haul || 0) + 1; sq.target = null; }
    }
  }

  despawn(m) { m.alive = false; m.remove(); this.list = this.list.filter((x) => x !== m); }

  update(dt) {
    if (this.isHost) {
      for (const sq of this.squads) this.squadTick(sq, dt);
      this.snapT -= dt;
      if (this.snapT <= 0 && this.game.net) {
        this.snapT = 0.12;
        this.game.net.send({ t: 'mc', m: this.list.filter((m) => m.alive && !m.inside).map((m) => [m.id, Math.round(m.pos.x * 10) / 10, Math.round(m.pos.y * 10) / 10, Math.round(m.pos.z * 10) / 10, Math.round(m.yaw * 100) / 100, (m.anim.aim ? 1 : 0) | (m.role === 'hacker' ? 2 : 0) | (m.anim.crouch ? 4 : 0) | (ROLES.indexOf(m.role) << 3) | (m.anim.prone ? 64 : 0)]) });
      }
    }
    for (const m of this.list) if (m.alive) m.update(dt);
    this.view.render(this.list);
    // Smallfolk doors swing open while a scavenger is at them (on every peer).
    for (const d of this.game.world?.npcDoors || []) {
      d.hold = Math.max(0, (d.hold || 0) - dt); d.usedT = Math.max(0, (d.usedT || 0) - dt);
      const want = d.hold > 0 || this.list.some((m) => m.alive && !m.inside && Math.abs(m.pos.x - d.pos.x) < 1.6 && Math.abs(m.pos.z - d.pos.z) < 1.6);
      const o = Math.min(1, Math.max(0, d.open + (want ? 2.5 : -1.5) * dt));
      if (o !== d.open) { d.open = o; d.pivot.rotation.y = -1.45 * o; }
    }
  }

  // Host only.
  damage(m, d, byId) {
    if (!m.alive) return;
    m.hp -= d;
    if (byId && byId !== 'merc' && byId !== 'machine') m.hostile.add(byId), this.list.filter((o) => o.squad === m.squad).forEach((o) => o.hostile.add(byId));
    if (m.hp <= 0) this.kill(m, byId);
  }
  kill(m, byId) {
    m.alive = false;
    this.game.mission?.onMercKilled?.(byId);
    this.game.loot?.mercDown(m);
    const meshes = [];
    m.model.root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    this.game.combat.spawnDebris(meshes, m.center, 3, 0.9);
    m.remove();
    this.list = this.list.filter((x) => x !== m);
    if (this.isHost && m.squad?.respawn) m.squad.respawn.push({ role: m.role, t: RESPAWN_S });
    const sq = m.squad;
    if (this.isHost && sq?.morale) {
      sq.morale.loss(sq.t || 0, { leader: m.id === sq.leaderId });
      if (m.id === sq.leaderId) sq.leaderId = this.list.find((o) => o.squad === sq && o.alive)?.id ?? null; // the next one takes charge
    }
    if (this.isHost) {
      this.game.net?.send({ t: 'mkill', id: m.id, by: byId });
      if (byId && byId !== 'merc' && byId !== 'machine') this.game.payBounty(byId, MERC_BOUNTY);
    }
  }

  meleeFrom(human, eye, fwd) {
    for (const m of this.list) {
      const to = m.center.sub(eye);
      if (to.length() < 2.6 && fwd.angleTo(to.setY(0).normalize()) < 0.8) this.game.hitMerc(m, 70);
    }
  }

  applySnapshot(arr) {
    const seen = new Set(), now = performance.now();
    for (const [id, x, y, z, yaw, aim] of arr) {
      seen.add(id);
      let m = this.list.find((q) => q.id === id);
      if (!m) { m = new Merc(this, new THREE.Vector3(x, y, z), { goal: null }, id, true, ROLES[(aim >> 3) & 7] || (aim & 2 ? 'hacker' : 'rifle')); this.list.push(m); }
      m.anim.crouch = !!(aim & 4); m.anim.prone = !!(aim & 64);
      m.buffer.push({ t: now, p: new THREE.Vector3(x, y, z), yaw, aim: aim & 1 });
      if (m.buffer.length > 10) m.buffer.shift();
    }
    for (const m of [...this.list]) if (!seen.has(m.id)) { m.remove(); this.list = this.list.filter((q) => q !== m); }
  }
  remoteKill(id) { const m = this.list.find((q) => q.id === id); if (m) this.kill(m, null); }

  clear() {
    for (const m of this.list) m.remove();
    this.list = [];
    this.view.dispose();
    phys.world.removeCharacterController(this.ctl);
  }
}

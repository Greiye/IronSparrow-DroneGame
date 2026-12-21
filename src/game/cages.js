/* Free Folk cages. The Host pens the smallfolk it takes in iron cages and locks them where human hands
   cannot reach. Three kinds of lock:
   - hand:    a padlock on the door. Walk up and hold interact to pry it (CAGE.PRY s).
   - lockbox: the door is worked by a cable from an iron box on a mast top, sat in a cup so it can only
              be hit from above. A Sparrow breaks it (bolts, saw, ram, bomb, rocket, C4) and the door
              springs open on its own; an EMP shorts it open too.
   - seal:    a ward-seal on a nearby roof (missions.js makeSeal). Break it with a Sparrow, then pry the
              padlock by hand.
   - hoist:   the cage hangs on a chain from a gibbet, CAGE.HANG m up. Bolts glance off the chain; a
              Sparrow saws it through or rams it. The cage drops, then pry the padlock by hand.
   CageOps holds the shared actions (reach, pry, lock box and chain damage, blasts, EMP); Mission (rescue)
   and WardCages (side rescues) mix it in and supply openCage / dropCage and their own sync.
   The pure rules (kind roll, gate, damage, blast reach) are exported for unit tests; Cage builds the
   meshes and colliders. The host owns lock hp and the open flag (synced in Mission.state()). */
import * as THREE from 'three';
import { R, phys, GROUPS, own, disown } from '../core/physics.js';
import { sfx } from '../core/audio.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CAGE = {
  PRY: 3, // seconds of holding interact to pry a padlock
  REACH: 2.0, // m from the door to work the lock
  MERC_FREE: 6, // s a sellsword stands at an open-able cage to take the captive
  LOCK_HP: 80, // lockbox hp: ~4 Sparrow bolts, a second of saw, one bomb
  MAST_H: 9, // m: well beyond a Falconer's reach or jump
  EMP_R: 2, // an EMP pulse this close to the box shorts it
  HANG: 6.5, // m: a hoist cage's floor above the street
  CHAIN_HP: 60, // saw (140 dps) cuts it in under half a second; a hard ram snaps it
  FALL_G: 18,
  // Roll weights for a cage's lock. Every rescue also gets at least one hand lock and one lockbox.
  WEIGHTS: { hand: 0.4, lockbox: 0.25, hoist: 0.2, seal: 0.15 },
};

export const CAGE_LINES = [
  'Sky keep you, Falconer.',
  'I thought no one was coming.',
  'They took my brother north. Find him.',
  'Iron gods take the Host.',
  'I can walk. Go, I am behind you.',
];

// Kind for cage i of n from a 0..1 roll. The first cage is a hand lock and the second a lockbox, so
// every rescue teaches both; the rest are rolled.
export function rollCageKind(i, roll, weights = CAGE.WEIGHTS) {
  if (i === 0) return 'hand';
  if (i === 1) return 'lockbox';
  let acc = 0, last = 'hand';
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  for (const [k, w] of Object.entries(weights)) { acc += w / total; last = k; if (roll < acc) return k; }
  return last;
}

// Can a Falconer pry this cage now? { ok, why } — why is the prompt when it can't.
export function cageGate(c) {
  if (c.open) return { ok: false, why: 'open' };
  if (c.kind === 'lockbox') return { ok: false, why: c.lockHp > 0 ? 'lockbox' : 'open' };
  if (c.kind === 'seal' && c.seal && !c.seal.broken) return { ok: false, why: 'seal' };
  if (c.kind === 'hoist' && !c.dropped) return { ok: false, why: 'hoist' };
  return { ok: true, why: '' };
}

// Damage to a lockbox. Returns true on the hit that breaks it.
export function damageLock(c, d) {
  if (c.kind !== 'lockbox' || c.lockHp <= 0 || !(d > 0)) return false;
  c.lockHp = Math.max(0, c.lockHp - d);
  return c.lockHp <= 0;
}

// Damage to a hoist chain. Only cutting (saw) and ramming count: the caller passes those.
export function damageChain(c, d) {
  if (c.kind !== 'hoist' || c.cut || !(d > 0)) return false;
  c.chainHp = Math.max(0, c.chainHp - d);
  if (c.chainHp > 0) return false;
  c.cut = true;
  return true;
}

// A blast reaches the box only from above its cup floor (a grenade lobbed from the street bursts below
// the plate and the plate takes it).
export function blastReachesLock(boxPos, pos, radius) {
  if (pos.y < boxPos.y - 0.35) return false;
  const dx = pos.x - boxPos.x, dy = pos.y - boxPos.y, dz = pos.z - boxPos.z;
  return Math.hypot(dx, dy, dz) < radius + 0.4;
}

const IRON = new THREE.MeshStandardMaterial({ color: '#3b3d40', metalness: 0.8, roughness: 0.5 });
const RUST = new THREE.MeshStandardMaterial({ color: '#5a3b28', metalness: 0.5, roughness: 0.8 });
const LOCK_LIT = { hand: '#c9b48a', lockbox: '#ff3b2f', seal: '#ff8c1a', hoist: '#c9b48a' };
const lampMat = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6 });
const DEAD = new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.9 });

const BARS = 12, RAD = 0.9, H = 2.2;
const DOOR_BARS = 3; // bars 0..2 swing as the door; bar 0 side is the hinge

export class Cage {
  // pos: ground point; yaw: which way the door faces; kind from rollCageKind.
  constructor(game, root, i, pos, yaw, kind) {
    this.game = game; this.i = i; this.kind = kind;
    this.pos = pos.clone(); this.yaw = yaw;
    this.open = false; this.doorA = 0; this.doorV = 0;
    this.lockHp = kind === 'lockbox' ? CAGE.LOCK_HP : 0;
    this.shortT = 0;
    this.pry = 0; // local pry progress (the Falconer working it)
    this.seal = null;
    this.owner = null; // the Mission or WardCages that runs this cage
    this.captive = null; // the figure inside (Object3D), carried down when a hoist cage drops
    this.chainHp = kind === 'hoist' ? CAGE.CHAIN_HP : 0;
    this.cut = false; this.dropped = kind !== 'hoist'; this.fallV = 0;
    this.hang = kind === 'hoist' ? CAGE.HANG : 0;
    const g = this.grp = new THREE.Group(); g.position.copy(pos); g.position.y += this.hang; g.rotation.y = yaw;
    const step = (Math.PI * 2) / BARS;
    // Door faces local +z: bars centred on angle +PI/2 (x = cos, z = sin).
    const a0 = Math.PI / 2 - step * (DOOR_BARS - 1) / 2 - step / 2; // hinge post sits half a step past the door
    for (let k = 0; k < BARS; k++) {
      const a = a0 + step / 2 + k * step;
      if (k < DOOR_BARS) continue;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, H, 5), IRON);
      bar.position.set(Math.cos(a) * RAD, H / 2, Math.sin(a) * RAD); g.add(bar);
    }
    const lid = new THREE.Mesh(new THREE.TorusGeometry(RAD, 0.05, 5, 20), IRON); lid.rotation.x = Math.PI / 2; lid.position.y = H; g.add(lid);
    const foot = new THREE.Mesh(new THREE.TorusGeometry(RAD, 0.05, 5, 20), RUST); foot.rotation.x = Math.PI / 2; foot.position.y = 0.06; g.add(foot);
    // Door: pivot group at the hinge post, its bars placed relative to it.
    const hinge = new THREE.Vector3(Math.cos(a0) * RAD, 0, Math.sin(a0) * RAD);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, H, 5), IRON); post.position.set(hinge.x, H / 2, hinge.z); g.add(post);
    const door = this.door = new THREE.Group(); door.position.copy(hinge); g.add(door);
    let latch = null;
    for (let k = 0; k < DOOR_BARS; k++) {
      const a = a0 + step / 2 + k * step;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, H - 0.1, 5), IRON);
      bar.position.set(Math.cos(a) * RAD - hinge.x, H / 2, Math.sin(a) * RAD - hinge.z); door.add(bar);
      latch = bar.position;
    }
    for (const y of [0.35, 1.2, 1.95]) { // cross straps from hinge to latch
      const len = Math.hypot(latch.x, latch.z);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.03), RUST);
      strap.position.set(latch.x / 2, y, latch.z / 2); strap.rotation.y = -Math.atan2(latch.z, latch.x); door.add(strap);
    }
    // Padlock / cable clamp on the latch edge, outside.
    this.lampMat = lampMat(LOCK_LIT[kind]);
    const lock = this.lock = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.07), kind === 'hand' ? IRON : this.lampMat);
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 4, 10, Math.PI), IRON); shackle.position.y = 0.08;
    lock.add(body, shackle);
    lock.position.set(latch.x + 0.06, 1.15, latch.z + 0.08); door.add(lock);
    this.doorPos = new THREE.Vector3(0, 0, RAD + 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(pos);
    mergeStatic(g); mergeStatic(door);
    root.add(g);
    if (kind === 'lockbox') this.buildMast(root);
    if (kind === 'hoist') this.buildGibbet(root);
  }

  // A gibbet post behind the cage with an arm out over it; the cage hangs on a chain from the arm.
  buildGibbet(root) {
    const back = new THREE.Vector3(0, 0, -(RAD + 1.0)).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const base = this.pos.clone().add(back);
    const top = this.hang + H + 1.6, reach = RAD + 1.0;
    const m = this.mast = new THREE.Group(); m.position.copy(base); m.rotation.y = this.yaw;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, top, 0.28), RUST); post.position.y = top / 2;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, reach + 0.4), RUST); arm.position.set(0, top, reach / 2);
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.7), IRON); brace.position.set(0, top - 0.6, 0.55); brace.rotation.x = Math.PI / 4;
    m.add(post, arm, brace);
    // Chain: a stack of links from the arm tip to the lid ring.
    const len = top - (this.hang + H);
    const chain = this.chain = new THREE.Group(); chain.position.set(0, this.hang + H, reach);
    const links = Math.max(3, Math.round(len / 0.14));
    for (let k = 0; k < links; k++) {
      const l = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 4, 8), IRON);
      l.position.y = (k + 0.5) * (len / links); l.rotation.y = (k % 2) * Math.PI / 2; chain.add(l);
    }
    mergeStatic(chain); mergeStatic(m);
    m.add(chain);
    root.add(m);
    this.chainTop = top; this.chainLen = len;
    this.chainPos = new THREE.Vector3(0, this.hang + H + len / 2, reach).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).add(base);
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(base.x, base.y, base.z).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw)));
    const col = (desc) => phys.world.createCollider(desc.setCollisionGroups(GROUPS.static), this.body);
    this.chainCol = own(col(R.ColliderDesc.cuboid(0.12, len / 2 + 0.05, 0.12).setTranslation(0, this.hang + H + len / 2, reach)), 'chain', this);
    col(R.ColliderDesc.cuboid(0.14, top / 2, 0.14).setTranslation(0, top / 2, 0));
    col(R.ColliderDesc.cuboid(0.11, 0.11, (reach + 0.4) / 2).setTranslation(0, top, reach / 2));
  }

  // The chain parts: the cage starts to fall (host decides; peers get it in the sync).
  snapChain() {
    if (this.kind !== 'hoist' || this.falling || this.dropped) return;
    this.cut = true; this.chainHp = 0; this.falling = true; this.fallV = 0;
    if (this.chain) { this.chain.scale.y = 0.35; this.chain.position.y = this.chainTop - this.chainLen * 0.35; } // the stub left on the arm
    if (this.chainCol) { disown(this.chainCol); phys.world.removeCollider(this.chainCol, true); this.chainCol = null; }
    if (this.chainPos) this.game.combat?.sparks?.(this.chainPos.clone(), new THREE.Vector3(0, 1, 0), 12);
    sfx.clamp?.();
  }
  land() {
    this.falling = false; this.dropped = true; this.hang = 0;
    this.grp.position.y = this.pos.y;
    this.grp.rotation.z = 0.06; // lands a little askew
    if (this.captive) this.captive.position.y = this.pos.y;
    sfx.thud?.(1.6);
    this.game.combat?.sparks?.(this.pos.clone().setY(this.pos.y + 0.2), new THREE.Vector3(0, 1, 0), 18);
    this.game.input?.rumble?.(0.3, 200);
  }

  // A mast behind the cage with the lock box in an iron cup at the top; a cable runs down to the door.
  buildMast(root) {
    const back = new THREE.Vector3(0, 0, -(RAD + 1.6)).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const base = this.pos.clone().add(back);
    const Hm = CAGE.MAST_H;
    const m = this.mast = new THREE.Group(); m.position.copy(base); m.rotation.y = this.yaw;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, Hm, 6), IRON); pole.position.y = Hm / 2;
    const cupFloor = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 1.1), RUST); cupFloor.position.y = Hm;
    m.add(pole, cupFloor);
    for (const [x, z, w, d] of [[0, 0.53, 1.1, 0.04], [0, -0.53, 1.1, 0.04], [0.53, 0, 0.04, 1.1], [-0.53, 0, 0.04, 1.1]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, d), RUST); wall.position.set(x, Hm + 0.3, z); m.add(wall);
    }
    const box = this.box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.42), IRON); box.position.y = Hm + 0.21;
    const lamp = this.lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), this.lampMat); lamp.position.y = Hm + 0.42;
    lamp.userData.heat = 1;
    m.add(box, lamp); lamp.userData.keep = true;
    mergeStatic(m);
    root.add(m);
    this.boxPos = base.clone().setY(base.y + Hm + 0.21);
    // Cable: box → down the pole → across to the door's lock.
    this.grp.updateMatrixWorld(true);
    const lw = this.lock.getWorldPosition(new THREE.Vector3());
    const pts = [this.boxPos.clone(), base.clone().setY(base.y + 1.4), lw];
    this.cable = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#141414' }));
    root.add(this.cable);
    // Physics: the box is its own target; the cup floor and walls are plain static iron that stop
    // shots and blasts from below.
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(base.x, base.y, base.z).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw)));
    const col = (desc) => phys.world.createCollider(desc.setCollisionGroups(GROUPS.static), this.body);
    this.boxCol = own(col(R.ColliderDesc.cuboid(0.21, 0.17, 0.21).setTranslation(0, Hm + 0.21, 0)), 'lockbox', this);
    col(R.ColliderDesc.cylinder(Hm / 2, 0.12).setTranslation(0, Hm / 2, 0));
    col(R.ColliderDesc.cuboid(0.55, 0.04, 0.55).setTranslation(0, Hm, 0));
    for (const [x, z, w, d] of [[0, 0.53, 0.55, 0.02], [0, -0.53, 0.55, 0.02], [0.53, 0, 0.02, 0.55], [-0.53, 0, 0.02, 0.55]]) col(R.ColliderDesc.cuboid(w, 0.28, d).setTranslation(x, Hm + 0.3, z));
  }

  gate() { return cageGate(this); }

  // The lock gives (lockbox broken or shorted): light goes out, sparks. open() swings the door.
  lockDead() {
    if (this.lamp) this.lamp.material = DEAD;
    this.lock.children[0].material = DEAD;
    if (this.boxPos) this.game.combat?.sparks?.(this.boxPos.clone(), new THREE.Vector3(0, 1, 0), 14);
  }

  openDoor() {
    if (this.open) return;
    this.open = true;
    this.doorV = 5.5; // swings out on its own weight, bounces off the stop
    this.lock.visible = this.kind === 'lockbox'; // the clamp stays on the door, a padlock falls away
    sfx.cage?.();
  }

  update(dt) {
    if (this.falling) {
      this.fallV += CAGE.FALL_G * dt;
      this.hang = Math.max(0, this.hang - this.fallV * dt);
      this.grp.position.y = this.pos.y + this.hang;
      if (this.captive) this.captive.position.y = this.pos.y + this.hang;
      if (this.hang <= 0) this.land();
    }
    if (this.shortT > 0) { // EMP short: the lamp stutters out (cosmetic, render-side)
      this.shortT -= dt;
      if (this.lamp) this.lamp.material = this.shortT > 0 && (this.shortT * 20) % 2 < 1 ? this.lampMat : DEAD;
    }
    if (!this.open) return;
    // Sprung swing toward 1.9 rad, underdamped so it clangs once.
    const target = 1.9;
    this.doorV += ((target - this.doorA) * 30 - this.doorV * 3.2) * dt;
    this.doorA += this.doorV * dt;
    if (this.doorA > 2.15) { this.doorA = 2.15; this.doorV *= -0.35; }
    this.door.rotation.y = -this.doorA;
  }

  // Sync: [open, lockHp, hoist state 0 hanging / 1 cut-falling-or-down].
  state() { return [this.open ? 1 : 0, Math.round(this.lockHp), this.cut ? 1 : 0]; }
  applyState(v) {
    if (!v) return;
    const [open, hp, cut] = v;
    if (cut && !this.cut && !this.dropped) this.snapChain();
    if (open && !this.open) { if (this.kind === 'lockbox' && this.lockHp > 0) { this.lockHp = 0; this.lockDead(); } this.openDoor(); }
    else if (!open) this.lockHp = hp;
  }

  dispose() {
    if (this.boxCol) disown(this.boxCol);
    if (this.chainCol) disown(this.chainCol);
    if (this.body) { phys.world.removeRigidBody(this.body); this.body = null; }
  }
}

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/* Shared cage actions, mixed into Mission and WardCages (Object.assign(X.prototype, CageOps)). Each
   needs: this.game, this.isHost, this.cages, this.netKey ('m' | 'w'), this.openCage(c, by) and
   this.dropCage(c) (host: start the fall and let peers know). */
export const CageOps = {
  // The unopened, grounded cage whose door is within reach of a Falconer at pos.
  cageNear(pos) {
    let best = null, bd = CAGE.REACH;
    for (const c of this.cages || []) {
      if (c.open || Math.abs(c.doorPos.y - pos.y) > 1.6) continue;
      const d = dist2(c.doorPos, pos);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  },
  // A Falconer prying a padlock (local progress; the host opens the door). Returns 0..1.
  pryCage(c, dt) {
    if (!c.gate().ok || c.pending) return c.pending ? 1 : 0;
    const before = c.pry;
    c.pry += dt;
    if (Math.floor(before * 3) !== Math.floor(c.pry * 3)) { sfx.pry?.(); this.game.enemies?.noise?.(c.pos, 12); }
    if (c.pry >= CAGE.PRY) {
      if (this.isHost) this.openCage(c, 'player');
      else { c.pending = true; this.game.net?.send({ t: 'cagep', k: this.netKey, i: c.i }); }
    }
    return Math.min(1, c.pry / CAGE.PRY);
  },
  // Damage to a lock box (bolts, saw, ram, blast). Clients forward it to the host.
  hitLock(c, d) {
    if (!c || c.kind !== 'lockbox' || c.open || c.lockHp <= 0) return;
    if (!this.isHost) { this.game.net?.send({ t: 'hitl', k: this.netKey, i: c.i, d: +d.toFixed(1) }); return; }
    if (damageLock(c, d)) { c.lockDead(); this.game.hud?.toast('Lock box smashed: the cage door springs', 1600); this.openCage(c, 'player'); }
  },
  // Saw or ram on a hoist chain. Bolts just glance (hitscan calls glance()).
  cutChain(c, d) {
    if (!c || c.kind !== 'hoist' || c.cut) return;
    if (!this.isHost) { this.game.net?.send({ t: 'cutc', k: this.netKey, i: c.i, d: +d.toFixed(1) }); return; }
    if (damageChain(c, d)) { this.dropCage(c); this.game.hud?.toast('Chain cut: the cage drops', 1600); }
  },
  glance(c) {
    const now = performance.now();
    if (now < (this._glanceT || 0)) return;
    this._glanceT = now + 3000;
    this.game.hud?.toast('Bolts glance off the iron chain: saw it with a Sparrow, or ram it', 2200);
  },
  blastLocks(pos, radius, dmg) {
    for (const c of this.cages || []) if (c.boxPos && c.lockHp > 0 && blastReachesLock(c.boxPos, pos, radius)) this.hitLock(c, dmg);
  },
  // A Sparrow's EMP close to a lock box shorts it open.
  empLocks(pos, radius) {
    for (const c of this.cages || []) {
      if (!c.boxPos || c.lockHp <= 0 || c.boxPos.distanceTo(pos) > radius + CAGE.EMP_R) continue;
      c.shortT = 1.2;
      sfx.short?.();
      this.hitLock(c, c.lockHp);
    }
  },
  updateCages(dt) { for (const c of this.cages || []) c.update(dt); },
  // Markers for one cage: the cage itself and, while locked from above, the thing a Sparrow must hit.
  cageMarks(c, M, color = '#ffd166', noun = 'SMALLFOLK') {
    const why = c.gate().why;
    const label = why === 'lockbox' ? `${noun} · LOCKED FROM ABOVE` : why === 'seal' ? `${noun} · WARDED` : why === 'hoist' ? `${noun} · HUNG HIGH` : c.pry > 0 ? `FREEING ${Math.round(Math.min(1, c.pry / CAGE.PRY) * 100)}%` : `${noun} · CAGED`;
    M.push({ pos: c.pos.clone().setY(c.pos.y + c.hang + 2.6), label, color });
    if (why === 'lockbox') M.push({ pos: c.boxPos.clone().setY(c.boxPos.y + 1), label: 'LOCK BOX · SPARROW', color: '#ff4d5e' });
    if (why === 'hoist' && !c.cut) M.push({ pos: c.chainPos.clone().setY(c.chainPos.y + 0.8), label: 'CHAIN · SAW OR RAM', color: '#ff4d5e' });
  },
};

// What a Falconer at a cage door is told, and whether holding interact pries it.
export function cagePrompt(c, key) {
  const why = c.gate().why;
  if (why === 'lockbox') return 'Locked from above: the lock box is up the mast. Send a Sparrow to smash it';
  if (why === 'seal') return 'Warded: break the ward-seal on the roof with a Sparrow first';
  if (why === 'hoist') return 'Hung out of reach: saw the chain with a Sparrow, or ram it';
  return c.pry > 0 ? `Hold ${key} pry the lock · ${Math.round(Math.min(1, c.pry / CAGE.PRY) * 100)}%` : `Hold ${key} pry the lock and free them`;
}

// Draw-call budget: merge a group's direct mesh children into one mesh per material (transforms baked
// in). Children with userData.keep (lamps that swap material, moving parts) and sub-groups stay as they are.
export function mergeStatic(parent) {
  const by = new Map();
  for (const o of [...parent.children]) {
    if (!o.isMesh || o.userData.keep) continue;
    o.updateMatrix();
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrix);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    (by.get(o.material) || by.set(o.material, []).get(o.material)).push(g);
    parent.remove(o); o.geometry.dispose();
  }
  for (const [mat, list] of by) {
    const m = new THREE.Mesh(list.length > 1 ? mergeGeometries(list) : list[0], mat);
    parent.add(m);
  }
  return parent;
}

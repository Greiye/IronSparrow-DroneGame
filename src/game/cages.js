/* Free Folk cages. The Host pens the smallfolk it takes in iron cages and locks them where human hands
   cannot reach. Three kinds of lock:
   - hand:    a padlock on the door. Walk up and hold interact to pry it (CAGE.PRY s).
   - lockbox: the door is worked by a cable from an iron box on a mast top, sat in a cup so it can only
              be hit from above. A Sparrow breaks it (bolts, saw, ram, bomb, rocket, C4) and the door
              springs open on its own; an EMP shorts it open too.
   - seal:    a ward-seal on a nearby roof (missions.js makeSeal). Break it with a Sparrow, then pry the
              padlock by hand.
   The pure rules (kind roll, gate, damage, blast reach) are exported for unit tests; Cage builds the
   meshes and colliders. The host owns lock hp and the open flag (synced in Mission.state()). */
import * as THREE from 'three';
import { R, phys, GROUPS, own, disown } from '../core/physics.js';
import { sfx } from '../core/audio.js';

export const CAGE = {
  PRY: 3, // seconds of holding interact to pry a padlock
  REACH: 2.0, // m from the door to work the lock
  MERC_FREE: 6, // s a sellsword stands at an open-able cage to take the captive
  LOCK_HP: 80, // lockbox hp: ~4 Sparrow bolts, a second of saw, one bomb
  MAST_H: 9, // m: well beyond a Falconer's reach or jump
  EMP_R: 2, // an EMP pulse this close to the box shorts it
  // Roll weights for a cage's lock. Every rescue also gets at least one hand lock and one lockbox.
  WEIGHTS: { hand: 0.5, lockbox: 0.3, seal: 0.2 },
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
export function rollCageKind(i, roll) {
  if (i === 0) return 'hand';
  if (i === 1) return 'lockbox';
  const W = CAGE.WEIGHTS;
  if (roll < W.hand) return 'hand';
  if (roll < W.hand + W.lockbox) return 'lockbox';
  return 'seal';
}

// Can a Falconer pry this cage now? { ok, why } — why is the prompt when it can't.
export function cageGate(c) {
  if (c.open) return { ok: false, why: 'open' };
  if (c.kind === 'lockbox') return { ok: false, why: c.lockHp > 0 ? 'lockbox' : 'open' };
  if (c.kind === 'seal' && c.seal && !c.seal.broken) return { ok: false, why: 'seal' };
  return { ok: true, why: '' };
}

// Damage to a lockbox. Returns true on the hit that breaks it.
export function damageLock(c, d) {
  if (c.kind !== 'lockbox' || c.lockHp <= 0 || !(d > 0)) return false;
  c.lockHp = Math.max(0, c.lockHp - d);
  return c.lockHp <= 0;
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
const LOCK_LIT = { hand: '#c9b48a', lockbox: '#ff3b2f', seal: '#ff8c1a' };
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
    const g = this.grp = new THREE.Group(); g.position.copy(pos); g.rotation.y = yaw;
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
    root.add(g);
    if (kind === 'lockbox') this.buildMast(root);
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
    m.add(box, lamp);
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

  dispose() {
    if (this.body) { disown(this.boxCol); phys.world.removeRigidBody(this.body); this.body = null; }
  }
}

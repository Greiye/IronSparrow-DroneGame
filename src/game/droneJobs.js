/* Jobs only a Sparrow can do: the Host keeps its works out of human reach.
   - Host relays (RelayPylons): two or three iron relay boxes per ward, each in a cup on top of a 10 m
     pylon, so only a hit from above reaches them (bolts, saw, ram, bombs, rocket, C4; an EMP shorts
     one). A broken relay leaves the block round it (RELAY.R m) deaf to the Song for the ward, like a cut
     canal cable, and the machines close by reel for a few seconds. Breaking it is loud in the wire.
   - Caged ladders (LadderLocks): the Host grilles the foot of one or two street fire-escape ladders and
     hangs the grille on a chain from a wall bracket a storey up. Bolts glance off; a Sparrow saws the
     chain or rams it, the grille drops away and the ladder is open to everyone.
   Placement is seeded (same on every peer); the host decides breaks and broadcasts them. Each class
   offers the owner interface combat.js uses for the collider tags 'lockbox' and 'chain'. */
import * as THREE from 'three';
import { R, phys, GROUPS, own, disown } from '../core/physics.js';
import { rng } from '../world/arena.js';
import { sfx } from '../core/audio.js';
import { blastReachesLock, damageChain, mergeStatic } from './cages.js';

export const RELAY = {
  MIN: 2, MAX: 3,
  H: 10, // m: pylon height
  HP: 120,
  R: 45, // m deaf to the Song round a broken relay
  STUN_R: 30, STUN_S: 4, // machines this close reel for this long
  TRACE: 4,
  SEE_HUMAN: 40, SEE_DRONE: 80,
  CULL_R: 150,
};
export const LADDER_LOCK = { MAX: 2, GRILLE_H: 3.2, CHAIN_HP: 60, SEE: 30, CULL_R: 90 };

const IRON = new THREE.MeshStandardMaterial({ color: '#34363a', metalness: 0.8, roughness: 0.5 });
const RUST = new THREE.MeshStandardMaterial({ color: '#5a3b28', metalness: 0.5, roughness: 0.8 });
const DEAD = new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.9 });
const lamp = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.8 });
const UP = new THREE.Vector3(0, 1, 0);
const isHostOf = (g) => !g.net || g.net.isHost;

// ---------- Host relays ----------
export class RelayPylons {
  constructor(game, world) {
    this.game = game; this.list = [];
    this.root = new THREE.Group();
    if (world.kind === 'google' || !world.buildings) return;
    game.scene.add(this.root);
    const r = rng(((world.seed ?? 1) | 0) * 53 + 19);
    const want = RELAY.MIN + Math.floor(r() * (RELAY.MAX - RELAY.MIN + 1));
    const home = world.home || new THREE.Vector3();
    for (let t = 0; t < 400 && this.list.length < want; t++) {
      const p = world.randomGroundPoint(r);
      if (!p || (world.waterDepthAt?.(p.x, p.z) ?? 0) > 0) continue;
      if (Math.hypot(p.x - home.x, p.z - home.z) < 60 || this.list.some((x) => x.pos.distanceTo(p) < 90)) continue;
      if (world.buildings.some((b) => (b.ax !== undefined ? p.x > b.ax - 2 && p.x < b.bx + 2 && p.z > b.az - 2 && p.z < b.bz + 2 : Math.hypot(p.x - b.cx, p.z - b.cz) < Math.max(b.hx, b.hz) + 2))) continue;
      this.list.push(this.build(this.list.length, new THREE.Vector3(p.x, world.groundAt(p.x, p.z), p.z), r() * Math.PI));
    }
  }

  get isHost() { return isHostOf(this.game); }
  get cages() { return this.list; } // net.js finds targets by index under this name

  build(i, pos, yaw) {
    const H = RELAY.H, g = new THREE.Group(); g.position.copy(pos); g.rotation.y = yaw;
    // Lattice pylon: four legs leaning in, cross braces every 2.5 m.
    const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [a, b] of legs) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, H + 0.3, 0.1), IRON);
      leg.position.set(a * 0.45, H / 2, b * 0.45); leg.rotation.set(-b * 0.04, 0, a * 0.04); g.add(leg);
    }
    for (let y = 1.5; y < H; y += 2.5) for (const [a, b, rot] of [[0, -1, 0], [0, 1, 0], [-1, 0, 1], [1, 0, 1]]) {
      const w = 0.95 - (y / H) * 0.3;
      const br = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.05), RUST); br.position.set(a * 0.42, y, b * 0.42); br.rotation.y = rot * Math.PI / 2; g.add(br);
    }
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 1.2), RUST); floor.position.y = H; g.add(floor);
    for (const [x, z, w, d] of [[0, 0.58, 1.2, 0.04], [0, -0.58, 1.2, 0.04], [0.58, 0, 0.04, 1.2], [-0.58, 0, 0.04, 1.2]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.6, d), RUST); wall.position.set(x, H + 0.32, z); g.add(wall);
    }
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.45), IRON); box.position.y = H + 0.24; g.add(box);
    const lampMat = lamp('#ff3b2f');
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 4), lampMat); eye.position.y = H + 0.5; eye.userData.heat = 1; eye.userData.keep = true; g.add(eye);
    // Insulator arms with a few wires sagging off toward the street.
    for (const s of [-1, 1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.07, 0.07), IRON); arm.position.set(0, H - 0.8 - (s + 1) * 0.4, 0); arm.rotation.y = s * 0.3; g.add(arm); }
    mergeStatic(g);
    g.userData.cullR = RELAY.CULL_R; this.game.scene.add(g); // cullProps drops far ones from both passes
    const body = phys.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(pos.x, pos.y, pos.z).setRotation(new THREE.Quaternion().setFromAxisAngle(UP, yaw)));
    const col = (desc) => phys.world.createCollider(desc.setCollisionGroups(GROUPS.static), body);
    const ref = { i, pos, yaw, g, eye, lampMat, body, hp: RELAY.HP, broken: false, seen: false, kind: 'lockbox', owner: this, boxPos: pos.clone().setY(pos.y + H + 0.24), shortT: 0 };
    ref.col = own(col(R.ColliderDesc.cuboid(0.28, 0.2, 0.23).setTranslation(0, H + 0.24, 0)), 'lockbox', ref);
    col(R.ColliderDesc.cuboid(0.5, H / 2, 0.5).setTranslation(0, H / 2, 0));
    col(R.ColliderDesc.cuboid(0.6, 0.04, 0.6).setTranslation(0, H, 0));
    for (const [x, z, w, d] of [[0, 0.58, 0.6, 0.02], [0, -0.58, 0.6, 0.02], [0.58, 0, 0.02, 0.6], [-0.58, 0, 0.02, 0.6]]) col(R.ColliderDesc.cuboid(w, 0.3, d).setTranslation(x, H + 0.32, z));
    return ref;
  }

  // Owner interface (combat.js 'lockbox' tag).
  hitLock(ref, d) {
    if (!ref || ref.broken || !(d > 0)) return;
    if (!this.isHost) { this.game.net?.send({ t: 'hitl', k: 'r', i: ref.i, d: +d.toFixed(1) }); return; }
    ref.hp -= d;
    if (ref.hp <= 0) { this.breakRelay(ref, true); this.game.net?.send({ t: 'rly', i: ref.i }); }
  }
  blastLocks(pos, radius, dmg) { for (const x of this.list) if (!x.broken && blastReachesLock(x.boxPos, pos, radius)) this.hitLock(x, dmg); }
  empLocks(pos, radius) { for (const x of this.list) if (!x.broken && x.boxPos.distanceTo(pos) < radius + 2) { x.shortT = 1.2; this.hitLock(x, x.hp); } }

  // Every peer: the relay dies (lamp out, sparks, the block goes deaf). host: stun and Trace too.
  breakRelay(ref, host) {
    if (ref.broken) return;
    ref.broken = true; ref.hp = 0;
    ref.eye.material = DEAD;
    disown(ref.col); phys.world.removeCollider(ref.col, true);
    const g = this.game;
    g.combat?.sparks?.(ref.boxPos.clone(), UP.clone(), 24);
    g.combat?.empFx?.(ref.boxPos.clone(), 6);
    sfx.short?.();
    g.song?.cut(ref.pos, RELAY.R);
    if (host) {
      g.enemies?.emp?.(ref.pos.clone().setY(ref.pos.y + 1), RELAY.STUN_R, RELAY.STUN_S, g.selfId);
      g.song?.raiseTrace?.(RELAY.TRACE, ref.pos);
    }
    g.hud?.toast(`Host relay down · ${RELAY.R} m around it is deaf to the Song for this ward`, 2400);
  }
  onMsg(m) { const x = this.list[m.i]; if (x) this.breakRelay(x, false); }

  update(dt) {
    const h = this.game.human, bot = this.game.bot;
    for (const x of this.list) {
      if (!x.seen && ((h && h.pos.distanceTo(x.pos) < RELAY.SEE_HUMAN) || (bot?.alive && bot.pos.distanceTo(x.pos) < RELAY.SEE_DRONE))) x.seen = true;
      if (x.shortT > 0) { x.shortT -= dt; x.eye.material = x.broken || ((x.shortT * 20) % 2 < 1) ? DEAD : x.lampMat; }
    }
  }
  markers() { return this.list.filter((x) => x.seen && !x.broken).map((x) => ({ pos: x.boxPos.clone().setY(x.boxPos.y + 1.2), label: 'HOST RELAY · SPARROW', color: '#ff4d5e' })); }
  dispose() {
    for (const x of this.list) { if (!x.broken) disown(x.col); phys.world.removeRigidBody(x.body); this.game.scene.remove(x.g); }
    this.game.scene.remove(this.root); this.list = [];
  }
}

// ---------- caged ladders ----------
export class LadderLocks {
  constructor(game, world) {
    this.game = game; this.list = [];
    this.root = new THREE.Group();
    const lads = (world.ladders || []).filter((l) => l.base && Math.abs(l.base.y - world.groundAt(l.base.x, l.base.z)) < 0.6 && l.roof && l.roof.y - l.base.y > LADDER_LOCK.GRILLE_H + 0.5 && l.top - l.base.y > LADDER_LOCK.GRILLE_H); // grabbable: nearLadder needs pos.y < top
    if (!lads.length) return;
    game.scene.add(this.root);
    const r = rng(((world.seed ?? 1) | 0) * 61 + 5);
    const want = Math.min(LADDER_LOCK.MAX, lads.length);
    const pool = lads.slice();
    while (this.list.length < want && pool.length) {
      const l = pool.splice(Math.floor(r() * pool.length), 1)[0];
      if (this.list.some((x) => x.l.base.distanceTo(l.base) < 40)) continue;
      this.list.push(this.build(this.list.length, l));
    }
  }

  get isHost() { return isHostOf(this.game); }
  get cages() { return this.list; } // net.js finds targets by index under this name

  // Three-sided grille round the ladder foot, hung on a chain from a bracket on the wall above it.
  build(i, l) {
    const n = l.normal.clone().setY(0).normalize(), side = new THREE.Vector3(-n.z, 0, n.x);
    const yaw = Math.atan2(n.x, n.z);
    const Hg = LADDER_LOCK.GRILLE_H, base = l.base.clone();
    const g = new THREE.Group(); g.position.copy(base); g.rotation.order = 'YXZ'; g.rotation.y = yaw; // local +z = out from the wall
    const bar = (x, z, h = Hg) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, h, 4), IRON); m.position.set(x, h / 2, z); g.add(m); };
    for (let k = 0; k <= 6; k++) bar(-0.5 + k / 6, 0.55); // front
    for (let k = 1; k <= 4; k++) { bar(-0.5, 0.55 - k * 0.2); bar(0.5, 0.55 - k * 0.2); } // sides back to the wall
    for (const y of [0.2, Hg / 2, Hg - 0.05]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.05, 0.05), RUST); f.position.set(0, y, 0.55); g.add(f);
      for (const s of [-1, 1]) { const sb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.8), RUST); sb.position.set(s * 0.5, y, 0.15); g.add(sb); }
    }
    const padlock = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.07), lamp('#c9b48a')); padlock.position.set(0, Hg - 0.25, 0.6); g.add(padlock);
    g.userData.cullR = LADDER_LOCK.CULL_R; this.game.scene.add(g);
    // Chain from the grille top to a wall bracket 2 m higher.
    const bracketY = Hg + 2;
    const chain = new THREE.Group(); chain.position.set(0, Hg, 0.3); g.add(chain);
    const links = 14;
    for (let k = 0; k < links; k++) { const lk = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 4, 8), IRON); lk.position.set(0, (k + 0.5) * ((bracketY - Hg) / links), -0.2 * (k / links)); lk.rotation.y = (k % 2) * Math.PI / 2; chain.add(lk); }
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.35), RUST); bracket.position.set(0, bracketY, 0.12); g.add(bracket);
    mergeStatic(chain); mergeStatic(g);
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const world = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(base);
    const block = phys.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(base.x, base.y, base.z).setRotation(q));
    const ref = { i, l, g, chain, kind: 'hoist', owner: this, chainHp: LADDER_LOCK.CHAIN_HP, cut: false, body: block, fallT: -1, seen: false, chainPos: world(0, (Hg + bracketY) / 2, 0.2) };
    // Blocks the walk-in (the ladder grab needs you within 0.9 m of its foot) and stops shots.
    const wallCol = (hx, hz, x, z) => phys.world.createCollider(R.ColliderDesc.cuboid(hx, Hg / 2, hz).setTranslation(x, Hg / 2, z).setCollisionGroups(GROUPS.static), block);
    wallCol(0.55, 0.04, 0, 0.55); wallCol(0.04, 0.42, -0.52, 0.15); wallCol(0.04, 0.42, 0.52, 0.15);
    ref.col = own(phys.world.createCollider(R.ColliderDesc.cuboid(0.1, (bracketY - Hg) / 2, 0.1).setTranslation(0, (Hg + bracketY) / 2, 0.2).setCollisionGroups(GROUPS.static), block), 'chain', ref);
    l.locked = true;
    return ref;
  }

  // Owner interface (combat.js 'chain' tag).
  cutChain(ref, d) {
    if (!ref || ref.cut) return;
    if (!this.isHost) { this.game.net?.send({ t: 'cutc', k: 'l', i: ref.i, d: +d.toFixed(1) }); return; }
    if (damageChain(ref, d)) { ref.cut = false; this.drop(ref); this.game.net?.send({ t: 'lad', i: ref.i }); }
  }
  glance() {
    const now = performance.now();
    if (now < (this._glanceT || 0)) return;
    this._glanceT = now + 3000;
    this.game.hud?.toast('Bolts glance off the iron chain: saw it with a Sparrow, or ram it', 2200);
  }
  // Every peer: the chain parts and the grille topples away from the wall; the ladder is free.
  drop(ref) {
    if (ref.cut) return;
    ref.cut = true; ref.l.locked = false; ref.fallT = 0;
    ref.chain.scale.y = 0.3;
    disown(ref.col);
    phys.world.removeRigidBody(ref.body);
    this.game.combat?.sparks?.(ref.chainPos.clone(), UP.clone(), 12);
    sfx.clamp?.();
    this.game.hud?.toast('Chain cut: the ladder grille falls away', 1600);
  }
  onMsg(m) { const x = this.list[m.i]; if (x) this.drop(x); }

  // A locked ladder foot near a Falconer (for the prompt).
  near(pos) { return this.list.find((x) => !x.cut && Math.hypot(pos.x - x.l.base.x, pos.z - x.l.base.z) < 2 && Math.abs(pos.y - x.l.base.y) < 1.5) || null; }

  update(dt) {
    const h = this.game.human, bot = this.game.bot;
    for (const x of this.list) {
      if (!x.seen && ((h && h.pos.distanceTo(x.l.base) < LADDER_LOCK.SEE) || (bot?.alive && bot.pos.distanceTo(x.l.base) < LADDER_LOCK.SEE * 2))) x.seen = true;
      if (x.fallT >= 0 && x.fallT < 1) {
        x.fallT = Math.min(1, x.fallT + dt * 1.6);
        const k = x.fallT * x.fallT;
        x.g.rotation.x = k * 1.45; // topples outward off the wall
        x.g.position.y = x.l.base.y - k * 0.1;
        if (x.fallT >= 1) { sfx.thud?.(1.4); this.game.combat?.sparks?.(x.l.base.clone(), UP.clone(), 10); }
      }
    }
  }
  markers() { return this.list.filter((x) => x.seen && !x.cut).map((x) => ({ pos: x.chainPos.clone().setY(x.chainPos.y + 0.8), label: 'LADDER CHAIN · SAW OR RAM', color: '#ff4d5e' })); }
  dispose() {
    for (const x of this.list) { x.l.locked = false; this.game.scene.remove(x.g); if (!x.cut) { disown(x.col); phys.world.removeRigidBody(x.body); } }
    this.game.scene.remove(this.root); this.list = [];
  }
}

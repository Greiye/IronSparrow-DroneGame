/* Random missions. The host generates a mission (type + seed); every peer builds the same objective
   objects from the seed, and the host runs the objective logic and syncs progress. */
import * as THREE from 'three';
import { R, phys, GROUPS, own, disown } from '../core/physics.js';
import { rng } from '../world/arena.js';
import { buildHumanoid, poseHumanoid } from './humanoid.js';
import { SOLDIER_MODELS } from './models.js';
import { AURA_RADIUS } from './human.js';
import { Survivor } from '../ai/npc.js';
import { sfx } from '../core/audio.js';
import { Cage, CAGE, CAGE_LINES, rollCageKind, damageLock, blastReachesLock } from './cages.js';

const SEAL_GLOW = new THREE.MeshStandardMaterial({ color: '#ffb347', emissive: '#ff8c1a', emissiveIntensity: 2.4 });
const SEAL_DEAD = new THREE.MeshStandardMaterial({ color: '#3a3a3a', roughness: 0.9 });
const SEAL_BEAM = new THREE.MeshBasicMaterial({ color: '#ff9f1c', transparent: true, opacity: 0.22, depthWrite: false });
const SEAL_IRON = new THREE.MeshStandardMaterial({ color: '#3b3d40', metalness: 0.8, roughness: 0.5 });

export const MISSION_TYPES = {
  exterminate: { name: 'Harrowing', icon: '☠', brief: (p) => `Put ${p.n} of the Iron Host to the scrap heap.` },
  commander: { name: 'Regicide', icon: '♛', brief: () => 'The Iron Margrave leads the Host in this ward. Send your Sparrow to find it, then bring it down.' },
  sabotage: { name: 'Quench the Forges', icon: '⚡', brief: (p) => `Destroy ${p.n} Demon Forges. Each one is guarded.` },
  recon: { name: 'Scrying Flight', icon: '◎', brief: (p) => `Fly your Sparrow over ${p.n} wardstones (hold 3 s each), then bring it home to a Falconer.` },
  uplink: { name: 'Hold the Beacon', icon: '📡', brief: (p) => `Hold the beacon for ${p.hold} seconds. The Host will converge on it.` },
  survive: { name: 'The Siege', icon: '⛨', brief: (p) => `Endure ${Math.round(p.time / 60)} minutes of rising assaults. Keep at least one Falconer standing.` },
  supply: { name: 'Provisioning', icon: '📦', brief: (p) => `Carry ${p.n} provision crates with your Sparrow and bring each into a Falconer's ward-circle.` },
  purge: { name: 'The Culling', icon: '⦻', side: 'machine', brief: (p) => `Cut down ${p.n} of the Free Folk. They regroup at their bastions; strike before they rearm.` },
  rescue: { name: 'Deliverance', icon: '✚', brief: (p) => `Find ${p.n} caged smallfolk and free them. Pry a padlock by hand; a lock box up a mast needs a Sparrow.` },
};
export const TIMES = { day: 'Lauds', dusk: 'Vespers', night: 'Compline', fog: 'The Murk' };
export const MODIFIERS = {
  elite: { name: 'Black Knights', desc: 'More Siegebreakers and Longeyes; the Host wears +25% armour.' },
  interference: { name: 'Witch-static', desc: 'Sparrow tether range −40%.' },
  swarm: { name: 'Hornet Season', desc: "Hornets — the Host's kamikaze drones — everywhere." },
  air: { name: 'Wyvern Sky', desc: 'Wyvern gunships patrol the sky.' },
  reinforce: { name: 'Reinforcements', desc: 'A fresh column of the Host arrives every 75 seconds.' },
  lowammo: { name: 'Lean Stores', desc: 'Falconers start with half ammo and 2 grenades.' },
};

export function generateMission(seed, forced) {
  const r = rng(seed);
  const types = Object.keys(MISSION_TYPES).filter((k) => !MISSION_TYPES[k].side);
  const type = forced && MISSION_TYPES[forced] ? forced : types[Math.floor(r() * types.length)];
  const p = {};
  if (type === 'exterminate') p.n = 20 + Math.floor(r() * 21);
  if (type === 'sabotage') p.n = 3 + Math.floor(r() * 3);
  if (type === 'recon') p.n = 4 + Math.floor(r() * 3);
  if (type === 'uplink') p.hold = 90 + Math.floor(r() * 4) * 20;
  if (type === 'survive') p.time = (4 + Math.floor(r() * 4)) * 60;
  if (type === 'supply') p.n = 4 + Math.floor(r() * 3);
  if (type === 'rescue') p.n = 3 + Math.floor(r() * 3);
  if (type === 'purge') p.n = 8 + Math.floor(r() * 8);
  const timeKeys = Object.keys(TIMES);
  const time = timeKeys[Math.floor(r() * timeKeys.length)];
  const mods = [];
  const modKeys = Object.keys(MODIFIERS);
  const nMods = r() < 0.35 ? 0 : r() < 0.75 ? 1 : 2;
  while (mods.length < nMods) { const k = modKeys[Math.floor(r() * modKeys.length)]; if (!mods.includes(k)) mods.push(k); }
  return { seed, type, params: p, time, mods };
}

const GLOW = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.5 });
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Mission {
  constructor(game, cfg, isHost) {
    this.game = game;
    this.cfg = cfg;
    this.isHost = isHost;
    this.T = MISSION_TYPES[cfg.type];
    this.p = cfg.params;
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.r = rng(cfg.seed * 7 + 3);
    this.kills = 0;
    this.mercKills = 0;
    this.mercCredit = 0; this.playerCredit = 0;
    this.done = false;
    this.elapsed = 0;
    this.waveT = 25;
    this.wave = 0;
    this.points = [];
    this.home = game.world.home.clone();
    this.modInfo = MODIFIERS;
    this.build();
  }

  // Deterministic random point away from home, at ground level.
  point(minD = 90, maxD = 300, sep = 60) {
    const w = this.game.world;
    const k = (w.bounds || 345) / 345; // scale distances with map size
    minD *= k; maxD *= k;
    for (let i = 0; i < 200; i++) {
      const p = w.randomGroundPoint(this.r);
      const d = dist2(p, this.home);
      if (d < minD || d > maxD) continue;
      if (this.points.some((q) => dist2(q, p) < sep)) continue;
      this.points.push(p);
      return p;
    }
    const p = w.randomGroundPoint(this.r); this.points.push(p); return p;
  }

  build() {
    const g = this.game, t = this.cfg.type;
    // Exterminate needs machines to kill even when the ambient count is set low (or 0).
    if (t === 'exterminate' && this.isHost) for (let i = g.enemies.targetCount; i < this.p.n; i++) g.enemies.spawnRandom();
    if (t === 'commander') {
      this.cmdPos = this.point(180, 320);
      this.searchCenter = this.cmdPos.clone().add(new THREE.Vector3((this.r() - 0.5) * 100, 0, (this.r() - 0.5) * 100));
      this.found = false;
      if (this.isHost) {
        this.commander = g.enemies.spawn('commander', this.cmdPos.clone().add(new THREE.Vector3(0, 0.3, 0)), { anchor: this.cmdPos.clone() });
        for (let i = 0; i < 8; i++) g.enemies.spawn(i < 2 ? 'heavy' : 'walker', this.cmdPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 16, 0.3, (Math.random() - 0.5) * 16)), { anchor: this.cmdPos.clone() });
      }
    }
    if (t === 'sabotage') {
      this.cores = [];
      for (let i = 0; i < this.p.n; i++) {
        const pos = this.point(80, 320, 80);
        const grp = new THREE.Group(); grp.position.copy(pos);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 0.6, 12), new THREE.MeshStandardMaterial({ color: '#2a2d33', metalness: 0.8, roughness: 0.4 }));
        base.position.y = 0.3;
        const core = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 2.4, 16), GLOW('#ff5a1f'));
        core.position.y = 1.8;
        for (let k = 0; k < 6; k++) { const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.8, 0.1), base.material); const a = (k / 6) * Math.PI * 2; bar.position.set(Math.cos(a) * 0.9, 1.8, Math.sin(a) * 0.9); grp.add(bar); }
        grp.add(base, core);
        core.userData.heat = 1;
        this.root.add(grp);
        g.thermal.add(core, 1);
        const body = phys.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(pos.x, pos.y + 1.5, pos.z));
        const ref = { i, hp: 600, max: 600, pos: pos.clone().setY(pos.y + 1.5), grp, core, body, seen: false };
        own(phys.world.createCollider(R.ColliderDesc.cylinder(1.5, 1.0).setCollisionGroups(GROUPS.static), body), 'core', ref);
        this.cores.push(ref);
        ref.seal = this.makeSeal(pos);
        if (this.isHost) for (let k = 0; k < 3; k++) g.enemies.spawn(k === 0 && Math.random() < 0.5 ? 'heavy' : 'walker', pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 0.3, (Math.random() - 0.5) * 14)), { anchor: pos.clone() });
      }
    }
    if (t === 'recon') {
      this.beacons = [];
      for (let i = 0; i < this.p.n; i++) {
        const pos = this.point(100, 330, 90);
        const col = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 140, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#3ddc97', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
        col.position.copy(pos).setY(pos.y + 70);
        col.userData.noHeat = true; col.visible = false; // the light column rises once someone finds the beacon
        this.root.add(col);
        this.beacons.push({ pos, col, prog: 0, seen: false });
      }
      this.returning = false;
    }
    if (t === 'uplink') {
      this.zone = this.point(120, 230);
      this.hold = 0;
      const ring = new THREE.Mesh(new THREE.RingGeometry(11.6, 12, 64), new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.copy(this.zone).setY(this.zone.y + 0.1);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 8, 8), new THREE.MeshStandardMaterial({ color: '#888', metalness: 0.8 }));
      mast.position.copy(this.zone).setY(this.zone.y + 4);
      const dish = new THREE.Mesh(new THREE.SphereGeometry(1.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#ddd', side: THREE.DoubleSide }));
      dish.position.copy(this.zone).setY(this.zone.y + 8); dish.rotation.x = Math.PI * 0.75;
      ring.userData.noHeat = true;
      this.root.add(ring, mast, dish);
      if (this.isHost) this.game.enemies.objective = this.zone;
      this.zoneSeal = this.makeSeal(this.zone, true);
    }
    if (t === 'supply') {
      this.crates = [];
      for (let i = 0; i < this.p.n; i++) {
        const pos = this.point(80, 320, 70);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.6), new THREE.MeshStandardMaterial({ color: '#4d6b3a', emissive: '#ffd166', emissiveIntensity: 0.15 }));
        mesh.position.copy(pos).setY(pos.y + 0.25);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 30, 6, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.3, depthWrite: false }));
        beam.position.copy(pos).setY(pos.y + 15); beam.userData.noHeat = true; beam.visible = false;
        this.root.add(mesh, beam);
        this.crates.push({ home: pos.clone(), pos: pos.clone(), mesh, beam, state: 0, carrier: null, seen: false });
      }
    }
    if (t === 'rescue') {
      this.survivors = []; this.cages = [];
      for (let i = 0; i < this.p.n; i++) {
        const pos = this.point(90, 320, 80);
        const yaw = this.r() * 6;
        const kind = rollCageKind(i, this.r());
        const h = buildHumanoid('soldier', { kit: 'survivor', model: SOLDIER_MODELS[i % 2] });
        h.root.position.copy(pos);
        h.root.rotation.y = yaw + Math.PI; // figures face -z; the door is the cage's +z: look out through it
        poseHumanoid(h, { phase: 0, move: 0, aim: 0, crouch: true, pilot: true });
        this.root.add(h.root);
        g.thermal.add(h.root, 0.95);
        const flare = new THREE.PointLight('#ff4d5e', 6, 12); flare.position.copy(pos).setY(pos.y + 0.5); this.root.add(flare);
        const cage = new Cage(g, this.root, i, pos, yaw, kind);
        const seal = kind === 'seal' ? this.makeSeal(pos) : null;
        cage.seal = seal;
        this.cages.push(cage);
        this.survivors.push({ pos, model: h, prog: 0, freed: false, flare, seen: false, cage, seal, freeAt: 0, credit: null });
        if (this.isHost) for (let k = 0; k < 2; k++) g.enemies.spawn('walker', pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 20, 0.3, (Math.random() - 0.5) * 20)), { anchor: pos.clone() });
      }
    }
  }

  // Ward-seal: a glowing lock on the nearest rooftop (or hanging in the air) that only a Sparrow can
  // reach. Fly into it to break it. Until then its objective (cage, core shield, uplink) stays locked.
  makeSeal(near, known = false) {
    const w = this.game.world;
    let best = null, bd = Infinity;
    for (const b of w.buildings || []) {
      if (b.wrecked || b.h < 6) continue;
      const d = Math.hypot(b.cx - near.x, b.cz - near.z);
      if (d > 10 && d < 110 && d < bd) { bd = d; best = b; }
    }
    const pos = best ? new THREE.Vector3(best.cx, (best.y0 ?? w.groundAt(best.cx, best.cz)) + best.h + 1.6, best.cz)
      : near.clone().add(new THREE.Vector3((this.r() - 0.5) * 30, 18 + this.r() * 8, (this.r() - 0.5) * 30));
    const grp = new THREE.Group(); grp.position.copy(pos);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.7), SEAL_GLOW); gem.userData.heat = 1;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.06, 6, 28), SEAL_GLOW); ring.rotation.x = Math.PI / 2;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 40, 6, 1, true), SEAL_BEAM); pillar.position.y = 20; pillar.userData.noHeat = true;
    grp.add(gem, ring, pillar);
    this.root.add(grp);
    const seal = { pos, grp, gem, ring, pillar, broken: false, seen: known, onRoof: !!best };
    (this.seals ||= []).push(seal);
    return seal;
  }
  breakSeal(seal) {
    if (seal.broken) return;
    seal.broken = true;
    seal.gem.material = SEAL_DEAD; seal.ring.visible = false; seal.pillar.visible = false;
    this.game.announce?.('Ward-seal broken');
    this.game.hud?.reveal?.();
  }
  sealed(x) { return !!(x?.seal && !x.seal.broken); }

  get name() { return this.T.name; }
  get brief() { return this.T.brief(this.p); }

  // ---------- events (host) ----------
  onEnemyKilled(e, by) {
    const merc = by === 'merc';
    if (merc) this.mercKills++; else this.kills++;
    if (this.cfg.type === 'commander' && e === this.commander) this.finish(!merc, merc ? 'Sellswords took down the Iron Margrave and the bounty.' : 'The Iron Margrave is down.');
    if (this.cfg.type === 'exterminate' && merc && this.mercKills >= this.p.n && this.kills < this.p.n) this.finish(false, 'The sellswords filled the contract before you did.');
  }
  onMercKilled(by) {
    if (this.cfg.type !== 'purge' || this.done || !by || by === 'machine' || by === 'merc') return;
    this.kills++;
    if (this.kills >= this.p.n) this.finish(true, `${this.p.n} resistance fighters terminated.`);
  }
  // Where rival mercenaries head.
  mercGoals() {
    const P = [];
    for (const c of this.cores || []) if (c.hp > 0) P.push(c.pos);
    for (const s of this.survivors || []) if (!s.freed) P.push(s.pos);
    if (this.zone) P.push(this.zone);
    if (this.cfg.type === 'commander') P.push(this.cmdPos);
    return P;
  }
  hitCore(ref, d, by) {
    if (!this.cores || ref.hp <= 0) return;
    if (this.sealed(ref)) { if (by !== 'merc' && performance.now() > (this.wardToastT || 0)) { this.wardToastT = performance.now() + 2500; this.game.hud?.toast('The core is warded — break its rooftop seal with a Sparrow', 2000); } return; }
    if (!this.isHost) { this.game.net?.send({ t: 'hitc', i: ref.i, d }); return; }
    ref.hp -= d;
    if (ref.hp <= 0) { this.destroyCore(ref); if (by === 'merc') this.mercCredit++; else this.playerCredit++; }
  }
  blastCores(pos, radius, dmg) {
    for (const c of this.cores || []) if (c.hp > 0 && c.pos.distanceTo(pos) < radius + 1.5) this.hitCore(c, dmg * 0.8);
  }
  destroyCore(ref) {
    ref.hp = 0;
    ref.core.material = new THREE.MeshStandardMaterial({ color: '#222' });
    this.game.thermal.remove(ref.core);
    this.game.combat.blast(ref.pos, 8, 200);
    const c = ref.body.collider(0); disown(c);
    phys.world.removeRigidBody(ref.body);
  }

  players() { return this.game.players(); }
  drones() { return this.players().filter((p) => p.bot).map((p) => ({ id: p.id, pos: p.bot })); }
  operators() { return this.players().filter((p) => p.human).map((p) => p.human); }
  inAura(pos) { return this.operators().some((h) => h.distanceTo(pos) < AURA_RADIUS + 0.5); }

  update(dt) {
    // Ward-seals break when a Sparrow flies into them (host decides, synced in state()).
    if (this.isHost) for (const seal of this.seals || []) if (!seal.broken && this.drones().some((d) => d.pos.distanceTo(seal.pos) < 3.2)) this.breakSeal(seal);
    if (this.done) return this.animate(dt);
    this.elapsed += dt;
    this.animate(dt);
    if (!this.isHost) return;
    const t = this.cfg.type, g = this.game;
    // Reinforcement waves.
    const waves = t === 'survive' || t === 'uplink' || this.cfg.mods.includes('reinforce');
    if (waves && (this.waveT -= dt) <= 0) {
      this.wave++;
      const gap = t === 'survive' ? 40 : t === 'uplink' ? 35 : 75;
      this.waveT = gap;
      const focus = t === 'uplink' ? this.zone : this.operators()[0] || this.home;
      const n = t === 'survive' ? 5 + this.wave * 3 : 6 + this.wave;
      g.enemies.spawnWave(n, focus, t === 'uplink' ? 'objective' : 'swarm');
      g.announce(`Wave ${this.wave} incoming`);
    }
    if (t === 'exterminate' && this.kills >= this.p.n) this.finish(true, `${this.p.n} machines destroyed.`);
    if (t === 'commander' && !this.found) {
      const c = this.commander?.position || this.cmdPos;
      if (this.players().some((p) => [p.bot, p.human].some((q) => q && q.distanceTo(c) < 110))) { this.found = true; g.announce('Iron Margrave spotted!'); }
    }
    if (t === 'sabotage' && this.cores.every((c) => c.hp <= 0)) this.finish(this.playerCredit >= this.mercCredit, this.playerCredit >= this.mercCredit ? 'All Demon Forges destroyed.' : 'The sellswords destroyed most of the cores and claimed the job.');
    if (t === 'recon') {
      for (const b of this.beacons) {
        if (b.prog >= 3) continue;
        if (this.drones().some((d) => dist2(d.pos, b.pos) < 18 && d.pos.y - b.pos.y < 60)) { b.prog += dt; if (b.prog >= 3) g.announce('Beacon scanned'); }
      }
      this.returning = this.beacons.every((b) => b.prog >= 3);
      if (this.returning && this.drones().some((d) => this.inAura(d.pos))) this.finish(true, 'Recon data delivered.');
    }
    if (t === 'uplink') {
      const inside = !this.sealed({ seal: this.zoneSeal }) && this.players().some((p) => [p.bot, p.human].some((q) => q && dist2(q, this.zone) < 12));
      if (inside) this.hold += dt;
      if (this.hold >= this.p.hold) this.finish(true, 'Uplink complete.');
    }
    if (t === 'survive') {
      if (this.elapsed >= this.p.time) this.finish(true, `Survived ${Math.round(this.p.time / 60)} minutes.`);
      else if (this.elapsed > 5 && this.operators().length === 0) this.finish(false, 'All Falconers are down.');
    }
    if (t === 'supply') {
      const drones = this.drones();
      for (const c of this.crates) {
        if (c.state === 0) { const d = drones.find((q) => q.pos.distanceTo(c.mesh.position) < 3 && !this.crates.some((o) => o.carrier === q.id)); if (d) { c.state = 1; c.carrier = d.id; g.announce('Crate picked up'); } }
        else if (c.state === 1) {
          const d = drones.find((q) => q.id === c.carrier);
          if (!d) { c.state = 0; c.carrier = null; continue; } // drone lost: crate drops back
          if (this.inAura(d.pos)) { c.state = 2; c.carrier = null; g.announce('Crate delivered'); }
        }
      }
      if (this.crates.every((c) => c.state === 2)) this.finish(true, 'All supplies delivered.');
    }
    if (t === 'rescue') {
      for (const s of this.survivors) {
        if (s.freed) continue;
        const c = s.cage;
        // Door open: the captive gets up once it has swung clear.
        if (c.open) {
          if (this.elapsed >= s.freeAt) {
            this.free(s);
            if (s.credit === 'merc') { this.mercCredit++; g.announce('Sellswords grabbed a smallfolk'); } else { this.playerCredit++; g.announce('Smallfolk freed'); }
          }
          continue;
        }
        // Sellswords take captives from cages a hand can open (they don't fly Sparrows).
        if (!c.gate().ok) continue;
        const byMerc = (g.mercs?.list || []).some((m) => m.alive && m.pos.distanceTo(s.pos) < 4.5);
        s.prog = byMerc ? s.prog + dt : Math.max(0, s.prog - dt);
        if (s.prog >= CAGE.MERC_FREE) this.openCage(c, 'merc');
      }
      if (this.survivors.every((s) => s.freed)) this.finish(this.playerCredit >= this.mercCredit, this.playerCredit >= this.mercCredit ? 'All smallfolk rescued.' : 'The sellswords rescued most of the smallfolk and took the pay.');
    }
  }

  // ---------- cages ----------
  // The unopened cage whose door is within reach of a Falconer at pos.
  cageNear(pos) {
    let best = null, bd = CAGE.REACH;
    for (const c of this.cages || []) {
      if (c.open || Math.abs(c.doorPos.y - pos.y) > 1.6) continue;
      const d = dist2(c.doorPos, pos);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  // A Falconer prying a padlock (local progress; the host opens the door). Returns 0..1.
  pryCage(c, dt) {
    if (!c.gate().ok || c.pending) return c.pending ? 1 : 0;
    const before = c.pry;
    c.pry += dt;
    if (Math.floor(before * 3) !== Math.floor(c.pry * 3)) { sfx.pry(); this.game.enemies?.noise?.(c.pos, 12); }
    if (c.pry >= CAGE.PRY) {
      if (this.isHost) this.openCage(c, 'player');
      else { c.pending = true; this.game.net?.send({ t: 'cagep', i: c.i }); }
    }
    return Math.min(1, c.pry / CAGE.PRY);
  }
  // Host: open a cage's door; its captive steps out after the swing.
  openCage(c, by) {
    if (c.open) return;
    if (c.kind === 'lockbox' && c.lockHp > 0) { c.lockHp = 0; c.lockDead(); }
    c.openDoor();
    const s = this.survivors?.find((x) => x.cage === c);
    if (s) { s.freeAt = this.elapsed + 0.8; s.credit = by; }
  }
  // Damage to a lock box (bolts, saw, ram, blast). Clients forward it to the host.
  hitLock(c, d) {
    if (!c || c.kind !== 'lockbox' || c.open || c.lockHp <= 0) return;
    if (!this.isHost) { this.game.net?.send({ t: 'hitl', i: c.i, d: +d.toFixed(1) }); return; }
    if (damageLock(c, d)) { c.lockDead(); this.game.hud?.toast('Lock box smashed: the cage door springs', 1600); this.openCage(c, 'player'); }
  }
  blastLocks(pos, radius, dmg) {
    for (const c of this.cages || []) if (c.boxPos && c.lockHp > 0 && blastReachesLock(c.boxPos, pos, radius)) this.hitLock(c, dmg);
  }
  // A Sparrow's EMP close to a lock box shorts it open.
  empLocks(pos, radius) {
    for (const c of this.cages || []) {
      if (!c.boxPos || c.lockHp <= 0 || c.boxPos.distanceTo(pos) > radius + CAGE.EMP_R) continue;
      c.shortT = 1.2;
      sfx.short();
      this.hitLock(c, c.lockHp);
    }
  }

  free(s) {
    if (s.npc) return;
    s.freed = true;
    s.npc = new Survivor(this.game, s.model, s.pos, this.isHost);
    // A word for whoever let them out, if they are here to hear it.
    const h = this.game.human;
    if (s.cage && h?.alive && h.pos.distanceTo(s.pos) < 10) this.game.hud?.toast(`“${CAGE_LINES[s.cage.i % CAGE_LINES.length]}”`, 2400);
  }

  animate(dt) {
    const now = performance.now() / 1000;
    for (const c of this.cores || []) if (c.hp > 0) c.core.rotation.y += dt;
    for (const b of this.beacons || []) b.col.material.color.set(b.prog >= 3 ? '#555' : '#3ddc97');
    for (const c of this.crates || []) {
      c.beam.visible = c.state === 0 && c.seen;
      c.mesh.visible = c.state !== 2;
      if (c.state === 1) {
        const p = this.game.players().find((q) => q.id === c.carrier)?.bot;
        if (p) c.mesh.position.copy(p).add(new THREE.Vector3(0, -0.45, 0));
      } else if (c.state === 0) c.mesh.position.copy(c.home).setY(c.home.y + 0.25 + Math.sin(now * 2) * 0.05);
    }
    for (const seal of this.seals || []) if (!seal.broken) { seal.gem.rotation.y += dt * 1.6; seal.ring.rotation.z += dt * 0.7; seal.gem.position.y = Math.sin(now * 2) * 0.2; seal.pillar.visible = seal.seen; }
    for (const c of this.cages || []) c.update(dt);
    for (const s of this.survivors || []) {
      s.flare.intensity = s.freed ? 0 : 4 + Math.sin(now * 8) * 2;
      s.npc?.update(dt);
    }
  }

  finish(win, text) {
    if (this.done) return;
    this.done = true;
    this.result = { win, text };
    this.game.onMissionEnd(win, text);
    this.game.net?.send({ t: 'mend', win, text });
  }

  // ---------- discovery ----------
  // Objectives start unknown: they appear on the HUD (and their light beams rise) once a Falconer or
  // a Sparrow gets close. Sparrows see farther: scouting is their job. obs = [{ pos, r }].
  discover(obs) {
    this.discoverSeals(obs);
    const groups = [['survivors', 'Smallfolk spotted'], ['crates', 'Provisions spotted'], ['cores', 'Power core spotted'], ['beacons', 'Beacon spotted']];
    for (const [key, msg] of groups) {
      for (const it of this[key] || []) {
        if (it.seen) continue;
        const p = it.pos || it.home;
        if (!obs.some((o) => o.pos && o.pos.distanceTo(p) < o.r)) continue;
        it.seen = true;
        if (it.seal) it.seal.seen = true;
        if (it.beam) it.beam.visible = true;
        if (it.col) it.col.visible = true;
        this.game.hud?.toast(msg, 1600);
        this.game.hud?.reveal?.();
      }
    }
  }
  discoverSeals(obs) { for (const seal of this.seals || []) if (!seal.seen && obs.some((o) => o.pos && o.pos.distanceTo(seal.pos) < o.r)) seal.seen = true; }
  foundOf(key) { const a = this[key] || []; return a.filter((x) => x.seen || x.freed || x.prog > 0 || x.state > 0 || x.hp <= 0).length; }

  // ---------- UI ----------
  lines() {
    const t = this.cfg.type, p = this.p, L = [];
    if (t === 'exterminate') L.push(`Machines destroyed: ${Math.min(this.kills, p.n)} / ${p.n}`, `Mercenaries: ${this.mercKills} / ${p.n}`);
    if (t === 'commander') L.push(this.found ? 'Destroy the Iron Margrave' : 'Search the marked area for the Iron Margrave');
    const hunt = (key, noun) => { const f = this.foundOf(key); return f < p.n ? ` · ${f} of ${p.n} ${noun} found — explore, or scout with a Sparrow` : ''; };
    if (t === 'sabotage') L.push(`Power cores: ${this.cores.filter((c) => c.hp <= 0).length} / ${p.n} destroyed${hunt('cores', 'cores')}`);
    if (t === 'recon') L.push(this.returning ? 'Return a Sparrow to a Falconer' : `Beacons scanned: ${this.beacons.filter((b) => b.prog >= 3).length} / ${p.n}${hunt('beacons', 'beacons')}`);
    if (t === 'uplink') L.push(`Uplink: ${Math.floor(this.hold)} / ${p.hold} s${this.hold > 0 ? '' : ' — get into the zone'}`);
    if (t === 'survive') L.push(`Survive: ${Math.max(0, Math.ceil(p.time - this.elapsed))} s · wave ${this.wave}`);
    if (t === 'supply') L.push(`Crates delivered: ${this.crates.filter((c) => c.state === 2).length} / ${p.n}${hunt('crates', 'crates')}`);
    const ws = (this.seals || []).filter((x) => x.seen && !x.broken).length;
    if (ws) L.push(`Ward-seals: ${ws} known — fly a Sparrow into each to break it`);
    if (t === 'purge') L.push(`Free Folk cut down: ${Math.min(this.kills, p.n)} / ${p.n}`);
    if (t === 'rescue') {
      L.push(`Smallfolk freed: ${this.survivors.filter((s) => s.freed).length} / ${p.n}${hunt('survivors', 'smallfolk')}`);
      const lb = this.survivors.filter((s) => s.seen && !s.cage.open && s.cage.lockHp > 0).length;
      if (lb) L.push(`Lock boxes: ${lb} known — break each from above with a Sparrow`);
    }
    return L;
  }

  markers() {
    const M = [], t = this.cfg.type, Y = '#ffd166';
    if (t === 'commander') {
      if (this.found && this.commander?.alive !== false) M.push({ pos: (this.commander?.position || this.cmdPos).clone().setY((this.commander?.position || this.cmdPos).y + 4), label: 'T-COMMANDER', color: '#ff4d5e' });
      else if (!this.found) M.push({ pos: this.searchCenter.clone().setY(this.searchCenter.y + 2), label: 'HUNTING GROUND', color: Y });
    }
    for (const c of this.cores || []) if (c.hp > 0 && c.seen) M.push({ pos: c.pos.clone().setY(c.pos.y + 2.5), label: this.sealed(c) ? 'CORE · WARDED' : `CORE ${Math.ceil((c.hp / c.max) * 100)}%`, color: Y });
    for (const b of this.beacons || []) if (b.prog < 3 && (b.seen || b.prog > 0)) M.push({ pos: b.pos.clone().setY(b.pos.y + 3), label: b.prog > 0 ? `SCAN ${Math.round((b.prog / 3) * 100)}%` : 'SCAN', color: '#3ddc97' });
    if (this.zone) M.push({ pos: this.zone.clone().setY(this.zone.y + 3), label: 'BEACON', color: Y });
    for (const c of this.crates || []) if (c.state === 0 && c.seen) M.push({ pos: c.mesh.position.clone().setY(c.mesh.position.y + 1.5), label: 'PROVISIONS', color: Y });
    for (const s of this.survivors || []) if (s.npc && !s.npc.extracted) M.push({ pos: s.npc.pos.clone().setY(s.npc.pos.y + 2), label: 'ESCORT', color: '#3ddc97' });
    for (const seal of this.seals || []) if (!seal.broken && seal.seen) M.push({ pos: seal.pos.clone().setY(seal.pos.y + 1.5), label: seal.onRoof ? 'WARD-SEAL · ROOF' : 'WARD-SEAL · SKY', color: '#ff9f1c' });
    for (const s of this.survivors || []) {
      if (s.freed || !(s.seen || s.cage.pry > 0)) continue;
      const c = s.cage, why = c.gate().why;
      const label = why === 'lockbox' ? 'SMALLFOLK · LOCKED FROM ABOVE' : why === 'seal' ? 'SMALLFOLK · WARDED' : c.pry > 0 ? `FREEING ${Math.round(Math.min(1, c.pry / CAGE.PRY) * 100)}%` : 'SMALLFOLK · CAGED';
      M.push({ pos: s.pos.clone().setY(s.pos.y + 2.6), label, color: Y });
      if (why === 'lockbox') M.push({ pos: c.boxPos.clone().setY(c.boxPos.y + 1), label: 'LOCK BOX · SPARROW', color: '#ff4d5e' });
    }
    return M;
  }

  // ---------- sync ----------
  state() {
    return {
      k: this.kills, mk: this.mercKills, e: Math.round(this.elapsed), w: this.wave, f: this.found ? 1 : 0, h: this.hold ? Math.round(this.hold) : 0,
      c: this.cores?.map((c) => Math.round(c.hp)), b: this.beacons?.map((b) => +b.prog.toFixed(1)),
      cr: this.crates?.map((c) => [c.state, c.carrier]), s: this.survivors?.map((s) => (s.freed ? -1 : +s.prog.toFixed(1))), sv: this.survivors?.map((s) => s.npc?.state() || 0),
      cp: this.commander ? this.commander.position.toArray().map((v) => Math.round(v)) : null,
      sl: this.seals?.map((x) => (x.broken ? 1 : 0)),
      cg: this.cages?.map((c) => (c.open ? -1 : Math.round(c.lockHp))),
    };
  }
  applyState(s) {
    this.kills = s.k; this.mercKills = s.mk || 0; this.elapsed = s.e; this.wave = s.w; this.found = !!s.f; this.hold = s.h;
    s.c?.forEach((hp, i) => { const c = this.cores[i]; if (c.hp > 0 && hp <= 0) this.destroyCore(c); else c.hp = hp; });
    s.b?.forEach((p, i) => { this.beacons[i].prog = p; });
    this.returning = this.beacons?.every((b) => b.prog >= 3);
    s.cr?.forEach(([st, car], i) => { this.crates[i].state = st; this.crates[i].carrier = car; });
    s.s?.forEach((p, i) => { const v = this.survivors[i]; if (p < 0) this.free(v); else v.prog = p; });
    s.sv?.forEach((st, i) => { if (st) this.survivors[i].npc?.applyState(st); });
    if (s.cp) this.cmdPos = new THREE.Vector3(...s.cp);
    s.sl?.forEach((b, i) => { if (b && this.seals?.[i]) this.breakSeal(this.seals[i]); });
    s.cg?.forEach((v, i) => {
      const c = this.cages?.[i];
      if (!c) return;
      if (v < 0 && !c.open) { if (c.kind === 'lockbox' && c.lockHp > 0) { c.lockHp = 0; c.lockDead(); } c.openDoor(); }
      else if (v >= 0) c.lockHp = v;
    });
  }

  dispose() {
    for (const s of this.survivors || []) s.npc?.dispose();
    for (const c of this.cages || []) c.dispose();
    for (const c of this.cores || []) if (c.hp > 0) { disown(c.body.collider(0)); phys.world.removeRigidBody(c.body); }
    this.root.traverse((o) => { if (o.isMesh) this.game.thermal.remove(o); });
    this.game.scene.remove(this.root);
    if (this.game.enemies) this.game.enemies.objective = null;
  }
}

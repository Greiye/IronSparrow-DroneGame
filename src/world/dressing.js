/* World dressing from the Era of the Iron Sparrows bible:
   - Crows wheel over the Host: a flock circles above a machine, a warning you can read from afar.
   - Forge-blight: dead grey moss and bare ground in a ring around every Demon Forge (the silent woods).
   - Bone-yards: heaps of dead machines, plating and limbs, rusting where an old fight ended.
   - Feral dogs and boar roam in small packs. They bolt from people, and a bolting pack is loud:
     the Host hears it. Seeded placement; animals are local to each peer (dressing, not state). */
import * as THREE from 'three';
import { rng } from './arena.js';

const CROWS = 4, PER_FLOCK = 7;

export class Dressing {
  constructor(game) {
    this.game = game; this.objs = []; this.t = 0;
    const w = game.world, seed = ((w.seed ?? 1) | 0) * 41 + 9, r = rng(seed);
    this.r = r;
    this.crows(); this.boneyards(r); this.fauna(r);
  }

  add(o) { this.game.scene.add(o); this.objs.push(o); return o; }

  crows() {
    const geo = new THREE.ConeGeometry(0.18, 0.5, 3); geo.rotateX(Math.PI / 2);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#101010' }), CROWS * PER_FLOCK);
    im.frustumCulled = false; im.userData.noHeat = true;
    this.add(im); this.crowIm = im;
    this.flocks = Array.from({ length: CROWS }, (_, i) => ({ e: null, c: new THREE.Vector3(), ph: i * 1.7, r: 5 + i }));
  }

  // The moss rings need the mission's forges, which arrive after the dressing; built at the first
  // chance, and by warmShaders() before play so its shader compiles behind the loading screen.
  ensureBlight() { if (!this.blighted && this.game.mission?.cores?.length) { this.blighted = true; this.blight(); } }

  blight() {
    const cores = this.game.mission?.cores || [];
    if (!cores.length) return;
    const moss = new THREE.MeshStandardMaterial({ color: '#5d5f52', roughness: 1, transparent: true, opacity: 0.85, depthWrite: false });
    const geo = new THREE.CircleGeometry(1, 9); geo.rotateX(-Math.PI / 2);
    // One instanced batch for every forge's moss (was a mesh per disc: ~130 draw calls).
    const im = new THREE.InstancedMesh(geo, moss, cores.length * 26), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
    let n = 0;
    for (const c of cores) {
      for (let k = 0; k < 26; k++) {
        const a = Math.random() * Math.PI * 2, d = 3 + Math.random() * 14;
        const x = c.pos.x + Math.cos(a) * d, z = c.pos.z + Math.sin(a) * d;
        v.set(x, this.game.world.groundAt(x, z) + 0.04 + k * 0.001, z); s.setScalar(0.8 + Math.random() * 2.2);
        im.setMatrixAt(n++, m4.compose(v, q, s));
      }
    }
    im.computeBoundingSphere(); im.renderOrder = 1; im.userData.noHeat = true;
    this.add(im);
  }

  boneyards(r) {
    const w = this.game.world; if (!w.randomGroundPoint) return;
    const rust = new THREE.MeshStandardMaterial({ color: '#5a4434', roughness: 0.95, metalness: 0.3 });
    const plate = new THREE.MeshStandardMaterial({ color: '#6c6f72', roughness: 0.7, metalness: 0.6 });
    const n = 2 + Math.floor(r() * 2);
    this.yards = [];
    for (let i = 0; i < n; i++) {
      const p = w.randomGroundPoint(r); if (!p) continue;
      const g = new THREE.Group();
      for (let k = 0; k < 14; k++) {
        const kind = k % 4, mat = r() < 0.5 ? rust : plate;
        const geo = kind === 0 ? new THREE.BoxGeometry(0.7, 0.9, 0.45) : kind === 1 ? new THREE.CylinderGeometry(0.1, 0.12, 1.1, 6) : kind === 2 ? new THREE.SphereGeometry(0.28, 8, 6) : new THREE.BoxGeometry(1.1, 0.12, 0.7);
        const m = new THREE.Mesh(geo, mat);
        const a = r() * Math.PI * 2, d = r() * 4.5;
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        m.position.set(x, w.groundAt(p.x + x, p.z + z) - p.y + 0.15 + (k % 3) * 0.12, z);
        m.rotation.set(r() * 3, r() * 3, r() * 3);
        m.castShadow = true; m.userData.heat = 0.05;
        g.add(m);
      }
      g.position.set(p.x, w.groundAt(p.x, p.z), p.z);
      this.add(g).userData.cullR = 110; this.yards.push(g.position.clone());
    }
  }

  fauna(r) {
    const w = this.game.world; if (!w.randomGroundPoint) return;
    this.packs = [];
    const mats = { dog: new THREE.MeshStandardMaterial({ color: '#6b5a44', roughness: 1 }), boar: new THREE.MeshStandardMaterial({ color: '#3b2f28', roughness: 1 }) };
    const nPacks = 3 + Math.floor(r() * 3);
    for (let i = 0; i < nPacks; i++) {
      const kind = r() < 0.55 ? 'dog' : 'boar';
      const home = w.randomGroundPoint(r); if (!home) continue;
      const size = kind === 'dog' ? 3 + Math.floor(r() * 3) : 2 + Math.floor(r() * 2);
      const pack = { kind, home, goal: home.clone(), fleeT: 0, cd: 0, list: [] };
      for (let k = 0; k < size; k++) {
        const g = new THREE.Group();
        const big = kind === 'boar' ? 1.25 : 1;
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.32 * big, 0.3 * big, 0.8 * big), mats[kind]); body.position.y = 0.45 * big; g.add(body);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.22 * big, 0.22 * big, 0.3 * big), mats[kind]); head.position.set(0, 0.55 * big, 0.5 * big); g.add(head);
        const legs = [];
        for (const [x, z] of [[-0.11, 0.28], [0.11, 0.28], [-0.11, -0.28], [0.11, -0.28]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.32 * big, 0.07), mats[kind]); l.position.set(x * big, 0.16 * big, z * big); g.add(l); legs.push(l); }
        g.userData.heat = 0.75; // warm blood shows on thermal
        const pos = home.clone().add(new THREE.Vector3((r() - 0.5) * 4, 0, (r() - 0.5) * 4));
        pos.y = w.groundAt(pos.x, pos.z); g.position.copy(pos);
        this.add(g).userData.cullR = 110;
        pack.list.push({ g, pos, vel: new THREE.Vector3(), legs, ph: r() * 6 });
      }
      this.packs.push(pack);
    }
  }

  people() {
    const g = this.game, out = [];
    if (g.human?.alive) out.push(g.human.pos);
    for (const m of g.mercs?.list || []) if (m.alive && !m.inside) out.push(m.pos || m.center);
    for (const [, rh] of g.net?.humans || []) if (rh.alive) out.push(rh.center);
    return out;
  }

  update(dt) {
    this.t += dt;
    const g = this.game, w = g.world;
    this.ensureBlight();
    // Crows: each flock picks a machine and wheels high over it.
    if (this.crowIm) {
      const E = (g.enemies?.list || []).filter((e) => e.alive);
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
      this.flocks.forEach((f, i) => {
        if (!f.e?.alive && E.length) f.e = E[(i * 7 + Math.floor(this.t / 40)) % E.length];
        if (f.e) f.c.lerp(f.e.position, Math.min(1, dt * 0.4));
        for (let k = 0; k < PER_FLOCK; k++) {
          const a = this.t * (0.6 + k * 0.05) + f.ph + k * 0.9, rr = f.r + (k % 3) * 1.5;
          const p = new THREE.Vector3(f.c.x + Math.cos(a) * rr, f.c.y + 16 + Math.sin(a * 1.7 + k) * 1.2 + k * 0.3, f.c.z + Math.sin(a) * rr);
          q.setFromAxisAngle(up, -a); M.compose(p, q, s);
          this.crowIm.setMatrixAt(i * PER_FLOCK + k, M);
        }
      });
      this.crowIm.instanceMatrix.needsUpdate = true;
    }
    // Fauna: amble about home; bolt from people, and the bolt is loud.
    const P = this.people();
    for (const pk of this.packs || []) {
      const c = pk.list[0]?.pos; if (!c) continue;
      let threat = null;
      for (const p of P) if (Math.hypot(p.x - c.x, p.z - c.z) < (pk.kind === 'dog' ? 14 : 10)) { threat = p; break; }
      if (threat && pk.fleeT <= 0) {
        pk.fleeT = 4;
        const away = c.clone().sub(threat).setY(0).normalize();
        pk.goal = c.clone().addScaledVector(away, 30);
        if ((pk.cd -= 1) <= 0 && (!g.net || g.net.isHost)) { pk.cd = 2; g.enemies?.noise?.(c.clone(), pk.kind === 'dog' ? 45 : 30); }
      }
      // Heat-hunters take the bait: machines near a bolting pack chase its warmth instead of you. Drive
      // the boar into a patrol and the patrol runs after the boar.
      if (pk.fleeT > 0 && (!g.net || g.net.isHost) && (pk.baitT = (pk.baitT || 0) - dt) <= 0) {
        pk.baitT = 0.5; let n = 0;
        for (const e of g.enemies?.list || []) {
          if (!e.alive || e.proxy || e.position.distanceTo(c) > 24 || (e.target && e.visible) || e.hackedT > 0) continue;
          e.heard = c.clone(); e.heardT = 0; e.baitT = 6; n++;
        }
        if (n && !this.baitTold) { this.baitTold = true; g.hud?.toast(`The machines take the bait: ${n} heat-hunter${n > 1 ? 's' : ''} chase the ${pk.kind === 'dog' ? 'dogs' : 'boar'}`, 2200); }
        pk.baited = (pk.baited || 0) + n;
      }
      pk.fleeT -= dt;
      if (pk.fleeT <= 0 && c.distanceTo(pk.goal) < 2) pk.goal = pk.home.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, 0, (Math.random() - 0.5) * 30));
      const B = (w.bounds || 245) - 10;
      pk.goal.x = THREE.MathUtils.clamp(pk.goal.x, -B, B); pk.goal.z = THREE.MathUtils.clamp(pk.goal.z, -B, B);
      const speed = pk.fleeT > 0 ? (pk.kind === 'dog' ? 7 : 5.5) : 1.1;
      pk.list.forEach((a, k) => {
        const tgt = pk.goal.clone().add(new THREE.Vector3(Math.cos(k * 2.1) * 1.6, 0, Math.sin(k * 2.1) * 1.6));
        const d = tgt.sub(a.pos).setY(0); const L = d.length();
        if (L > 0.5) a.vel.lerp(d.multiplyScalar(speed / L), Math.min(1, dt * 3)); else a.vel.multiplyScalar(0.8);
        const nx = a.pos.x + a.vel.x * dt, nz = a.pos.z + a.vel.z * dt;
        if (!w.deepAt?.(nx, nz)) { a.pos.x = nx; a.pos.z = nz; } else a.vel.multiplyScalar(-0.5);
        a.pos.y = w.groundAt(a.pos.x, a.pos.z);
        a.g.position.copy(a.pos);
        const sp = a.vel.length();
        if (sp > 0.2) a.g.rotation.y = Math.atan2(a.vel.x, a.vel.z);
        a.ph += dt * sp * 3;
        a.legs.forEach((l, j) => { l.rotation.x = Math.sin(a.ph + (j % 2 ? Math.PI : 0) + (j > 1 ? Math.PI / 2 : 0)) * Math.min(0.7, sp * 0.15); });
      });
    }
  }

  dispose() { for (const o of this.objs) this.game.scene.remove(o); this.objs = []; }
}

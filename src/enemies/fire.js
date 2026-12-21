/* Enemy projectiles and hitscan. The host simulates damage; other peers replay visuals only. */
import * as THREE from 'three';
import { GROUP, groups, raycast } from '../core/physics.js';
import { sfx } from '../core/audio.js';
import { rand } from '../ai/rng.js';

// Rays from enemy weapons ignore other enemies.
const RAY_GROUPS = groups(0xffff, 0xffff & ~GROUP.ENEMY & ~GROUP.PROJ & ~GROUP.FENCE);

const glowMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
const MATS = { bolt: glowMat('#ff3b3b'), rocket: new THREE.MeshStandardMaterial({ color: '#3d4148', metalness: 0.6, roughness: 0.4 }), emp: glowMat('#7dd3fc'), flame: glowMat('#ffb347'), frag: new THREE.MeshStandardMaterial({ color: '#2d3326', emissive: '#ff2020', emissiveIntensity: 0.6, roughness: 0.6 }) };
const FLAME_GEO = new THREE.SphereGeometry(0.1, 6, 4);
const GEO = { bolt: new THREE.CapsuleGeometry(0.06, 0.7, 2, 6), rocket: new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), emp: new THREE.SphereGeometry(0.12, 8, 6), frag: new THREE.SphereGeometry(0.1, 8, 6) };
GEO.bolt.rotateX(Math.PI / 2); GEO.rocket.rotateX(Math.PI / 2);

export class EnemyFire {
  constructor(game) { this.game = game; this.shots = []; }

  // kind: 'bolt' | 'rocket' | 'emp'. Visual-only shots do no damage (remote peers).
  spawn(kind, pos, vel, opts = {}) {
    const mesh = new THREE.Mesh(GEO[kind], MATS[kind]);
    mesh.position.copy(pos);
    mesh.userData.noHeat = kind !== 'rocket';
    this.game.scene.add(mesh);
    if (kind === 'rocket' || kind === 'bolt') this.game.thermal.add(mesh, 1);
    const flame = kind === 'rocket' ? new THREE.Mesh(FLAME_GEO, MATS.flame) : null;
    if (flame) this.game.scene.add(flame);
    this.shots.push({ kind, pos: pos.clone(), vel: vel.clone(), mesh, flame, life: opts.life || (kind === 'frag' ? (opts.fuse || 2.5) : kind === 'emp' ? 4 : 5), ballistic: !!opts.ballistic, beepT: 0, visual: !!opts.visual, dmg: opts.dmg || 0, splash: opts.splash || 0, target: opts.target, homing: opts.homing || 0, smokeT: 0 });
    if (!opts.visual) this.game.net?.send({ t: 'ef', k: kind, p: pos.toArray().map((v) => +v.toFixed(2)), v: vel.toArray().map((v) => +v.toFixed(2)), ...(opts.ballistic ? { b: 1, l: +opts.life.toFixed(2) } : {}) });
    if (kind !== 'emp' && kind !== 'frag') sfx.weapon(kind === 'rocket' ? 'host-rocket' : kind === 'bolt' ? 'host-bolt' : 'host-gun', pos);
  }

  // Instant shots (minigun, railgun). Returns hit point.
  hitscan(from, dir, range, dmg, style = 'line', visual = false) {
    const hit = visual ? null : raycast(from, dir, range, { groups: RAY_GROUPS });
    const end = hit ? hit.point : from.clone().addScaledVector(dir, range);
    if (!visual && hit) this.applyHit(hit, dmg, dir, style === 'rail' ? 'Railgunned' : 'Gunned down');
    this.beam(from, end, style);
    if (!visual) this.game.net?.send({ t: 'ef', k: style, a: from.toArray().map((v) => +v.toFixed(2)), b: end.toArray().map((v) => +v.toFixed(2)) });
    return end;
  }

  beam(a, b, style) {
    const c = this.game.combat;
    if (style === 'rail') {
      const g = new THREE.BufferGeometry().setFromPoints([a, b]);
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#7dd3fc', transparent: true }));
      this.game.scene.add(line);
      c.fx.push({ obj: line, life: 0.35, max: 0.35, kind: 'fade' });
      sfx.weapon('host-rail', a);
    } else {
      c.tracer(a, b, 0xff9a5a, 0.07);
      if (rand() < 0.5) sfx.weapon('host-mg', a);
    }
    c.sparks(b, new THREE.Vector3(0, 1, 0), 3);
  }

  applyHit(hit, dmg, dir, cause) {
    const o = hit.owner;
    if (!o) return;
    if (o.type === 'prop' || o.type === 'debris') hit.collider.parent()?.applyImpulseAtPoint(dir.clone().multiplyScalar(dmg * 0.05), hit.point, true);
    else this.game.damageOwner(o, dmg, cause, { point: hit.point, from: hit.point.clone().addScaledVector(dir, -10) });
  }

  update(dt) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.life -= dt;
      if (s.kind === 'rocket' && s.target && s.homing) {
        const want = s.target.pos.clone().sub(s.pos).normalize().multiplyScalar(s.vel.length());
        s.vel.lerp(want, Math.min(1, s.homing * dt));
      }
      if (s.kind === 'emp' || s.kind === 'frag' || s.ballistic) s.vel.y -= 9.81 * dt; // lobbed: Mangonel stones arc
      // Frag grenades bounce once and beep before they go off.
      if (s.kind === 'frag') {
        if ((s.beepT -= dt) <= 0) { s.beepT = Math.max(0.12, s.life * 0.25); if (this.game.camera.position.distanceTo(s.pos) < 30) sfx.beep(); s.mesh.material.emissiveIntensity = 3; } else s.mesh.material.emissiveIntensity = 0.6;
        const gy = this.game.world.groundAt(s.pos.x, s.pos.z) + 0.1;
        if (s.pos.y + s.vel.y * dt < gy) { s.pos.y = gy; s.vel.multiplyScalar(0.35); s.vel.y = Math.abs(s.vel.y) * 0.5; }
      }
      const step = s.vel.clone().multiplyScalar(dt);
      const len = step.length();
      let hit = null;
      if (len > 0) hit = raycast(s.pos, step.clone().divideScalar(len), len, { groups: RAY_GROUPS });
      if (hit && s.kind === 'frag') { s.vel.reflect(hit.normal).multiplyScalar(0.4); hit = null; }
      if ((hit && s.kind !== 'frag') || s.life <= 0) {
        const at = hit ? hit.point : s.pos;
        if (!s.visual) {
          if (s.kind === 'bolt' && hit) this.applyHit(hit, s.dmg, step.normalize(), 'Plasma');
          if (s.kind === 'rocket') this.game.enemyBlast(at, s.splash, s.dmg, 'Rocket');
          if (s.kind === 'emp') this.game.enemyEmp(at, s.splash);
          if (s.kind === 'frag') this.game.enemyBlast(at, s.splash, s.dmg, 'Frag grenade');
        }
        if (s.kind === 'rocket' || s.kind === 'frag') this.game.combat.explosionFx(at, s.splash || 4);
        else if (s.kind === 'emp') this.game.combat.empFx(at, s.splash || 7);
        else this.game.combat.sparks(at, hit ? hit.normal : new THREE.Vector3(0, 1, 0), 5);
        this.remove(s);
        this.shots.splice(i, 1);
        continue;
      }
      s.pos.add(step);
      s.mesh.position.copy(s.pos);
      s.mesh.lookAt(s.pos.clone().add(s.vel));
      if (s.flame) s.flame.position.copy(s.pos).addScaledVector(s.vel.clone().normalize(), -0.4);
      if (s.kind === 'rocket' && (s.smokeT -= dt) <= 0) { s.smokeT = 0.05; this.game.combat.puff(s.pos.clone()); }
    }
  }

  remove(s) {
    this.game.thermal.remove(s.mesh);
    this.game.scene.remove(s.mesh);
    if (s.flame) this.game.scene.remove(s.flame);
  }

  clear() { this.shots.forEach((s) => this.remove(s)); this.shots = []; }
}

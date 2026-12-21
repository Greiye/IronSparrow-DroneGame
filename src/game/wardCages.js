/* Side rescues: one or two Free Folk caged somewhere in every ward, outside any mission. Same cages and
   locks as Deliverance (cages.js: hand padlock, lock box up a mast, cage hung on a chain), placed from
   the ward seed so every peer builds the same ones. Freeing one pays a little silver; the captive walks
   home on their own (Survivor). The host decides opens, drops and frees and broadcasts them ('wcg'),
   plus the walkers' positions while any are on the road. */
import * as THREE from 'three';
import { rng } from '../world/arena.js';
import { buildHumanoid, poseHumanoid } from './humanoid.js';
import { SOLDIER_MODELS } from './models.js';
import { Survivor } from '../ai/npc.js';
import { Cage, CAGE_LINES, CageOps, rollCageKind } from './cages.js';

export const WARD_CAGES = {
  MIN: 1, MAX: 2,
  REWARD: 25, // silver to each Falconer when a side captive is freed
  SEE_HUMAN: 35, SEE_DRONE: 60, // m: when a cage shows on the HUD
  CULL_R: 110, // m: beyond this the cage and its captive are not drawn
  WEIGHTS: { hand: 0.35, lockbox: 0.35, hoist: 0.3 }, // no ward-seals outside missions
};

export class WardCages {
  constructor(game, world) {
    this.game = game; this.cages = []; this.list = []; this.holders = []; this.t = 0; this.syncT = 0;
    this.root = new THREE.Group();
    if (world.kind === 'google' || !world.buildings) return;
    game.scene.add(this.root);
    const r = rng(((world.seed ?? 1) | 0) * 29 + 11);
    const want = WARD_CAGES.MIN + Math.floor(r() * (WARD_CAGES.MAX - WARD_CAGES.MIN + 1));
    const home = world.home || new THREE.Vector3();
    const avoid = (game.vaults?.list || []).map((v) => v.pos);
    for (let t = 0; t < 400 && this.cages.length < want; t++) {
      const p = world.randomGroundPoint(r);
      if (!p || world.deepAt?.(p.x, p.z) || (world.waterDepthAt?.(p.x, p.z) ?? 0) > 0) continue;
      if (Math.hypot(p.x - home.x, p.z - home.z) < 70) continue;
      const pad = 5;
      if (world.buildings.some((b) => (b.ax !== undefined ? p.x > b.ax - pad && p.x < b.bx + pad && p.z > b.az - pad && p.z < b.bz + pad : Math.hypot(p.x - b.cx, p.z - b.cz) < Math.max(b.hx, b.hz) + pad))) continue;
      if (this.cages.some((c) => c.pos.distanceTo(p) < 90) || avoid.some((v) => v.distanceTo(p) < 30)) continue;
      const hs = [[-2, -2], [2, -2], [-2, 2], [2, 2]].map(([a, b]) => world.groundAt(p.x + a, p.z + b));
      if (Math.max(...hs) - Math.min(...hs) > 0.5) continue;
      const pos = new THREE.Vector3(p.x, Math.max(...hs) + 0.02, p.z);
      const i = this.cages.length, yaw = r() * Math.PI * 2;
      const kind = rollCageKind(i + 2, r(), WARD_CAGES.WEIGHTS); // i + 2: no forced kinds here
      const h = buildHumanoid('soldier', { kit: 'survivor', model: SOLDIER_MODELS[i % 2] });
      h.root.position.copy(pos); h.root.rotation.y = yaw + Math.PI;
      poseHumanoid(h, { phase: 0, move: 0, aim: 0, crouch: true, pilot: true });
      this.root.add(h.root);
      game.thermal?.add(h.root, 0.95);
      // Each cage sits in its own scene-level holder tagged cullR, so main.js cullProps drops it (and its
      // shadow) when far. The inner group cancels the holder's offset: the cage builds in world coords.
      const holder = new THREE.Group(); holder.position.copy(pos); holder.userData.cullR = WARD_CAGES.CULL_R;
      const inner = new THREE.Group(); inner.position.copy(pos).negate(); holder.add(inner);
      game.scene.add(holder); this.holders.push(holder);
      const cage = new Cage(game, inner, i, pos, yaw, kind);
      cage.owner = this; cage.captive = h.root;
      h.root.position.y += cage.hang;
      this.cages.push(cage);
      this.list.push({ cage, model: h, pos, seen: false, freeAt: -1, npc: null, paid: false });
    }
  }

  get isHost() { return !this.game.net || this.game.net.isHost; }
  get netKey() { return 'w'; }

  // Host: the door opens (pried or lock box broken); the captive steps out after the swing.
  openCage(c) {
    if (c.open) return;
    c.applyState([1, 0, c.cut ? 1 : 0]);
    this.list[c.i].freeAt = this.t + 0.8;
    this.game.net?.send({ t: 'wcg', i: c.i, o: 1 });
  }
  dropCage(c) {
    c.snapChain();
    this.game.net?.send({ t: 'wcg', i: c.i, d: 1 });
  }
  free(e) {
    if (e.npc) return;
    e.npc = new Survivor(this.game, e.model, e.pos, this.isHost);
    if (!e.paid) { e.paid = true; this.game.earn?.(WARD_CAGES.REWARD, 'Smallfolk freed'); }
    const h = this.game.human;
    if (h?.alive && h.pos.distanceTo(e.pos) < 10) this.game.hud?.toast(`“${CAGE_LINES[(e.cage.i + 2) % CAGE_LINES.length]}”`, 2400);
    if (this.isHost) this.game.net?.send({ t: 'wcg', i: e.cage.i, f: 1 });
  }
  onMsg(m) {
    if (m.s) { m.s.forEach((st, i) => { if (st) this.list[i]?.npc?.applyState(st); }); return; }
    const e = this.list[m.i];
    if (!e) return;
    if (m.d) e.cage.applyState([e.cage.open ? 1 : 0, e.cage.lockHp, 1]);
    if (m.o) e.cage.applyState([1, 0, e.cage.cut ? 1 : 0]);
    if (m.f) this.free(e);
  }

  update(dt) {
    if (!this.list.length) return;
    this.t += dt;
    this.updateCages(dt);
    const h = this.game.human, bot = this.game.bot, cam = this.game.camera?.position;
    for (const e of this.list) {
      if (!e.npc && cam) { const v = cam.distanceTo(e.pos) < WARD_CAGES.CULL_R; if (e.model.root.visible !== v) e.model.root.visible = v; }
      if (!e.seen && ((h && h.pos.distanceTo(e.pos) < WARD_CAGES.SEE_HUMAN) || (bot?.alive && bot.pos.distanceTo(e.pos) < WARD_CAGES.SEE_DRONE))) e.seen = true;
      if (this.isHost && e.freeAt >= 0 && !e.npc && this.t >= e.freeAt) this.free(e);
      e.npc?.update(dt);
    }
    // Host: walkers' positions to the peers twice a second while any are on the road.
    if (this.isHost && this.game.net && (this.syncT -= dt) <= 0 && this.list.some((e) => e.npc && !e.npc.extracted)) {
      this.syncT = 0.5;
      this.game.net.send({ t: 'wcg', s: this.list.map((e) => e.npc?.state() || 0) });
    }
  }

  markers() {
    const M = [];
    for (const e of this.list) {
      if (e.npc) { if (!e.npc.extracted) M.push({ pos: e.npc.pos.clone().setY(e.npc.pos.y + 2), label: 'ESCORT', color: '#3ddc97' }); continue; }
      if (e.seen && !e.cage.open) this.cageMarks(e.cage, M, '#ffd166', 'CAGED FOLK');
    }
    return M;
  }

  dispose() {
    for (const e of this.list) { e.npc?.dispose(); this.game.thermal?.remove(e.model.root); }
    for (const c of this.cages) c.dispose();
    this.game.scene.remove(this.root);
    for (const hd of this.holders) this.game.scene.remove(hd);
    this.list = []; this.cages = []; this.holders = [];
  }
}

Object.assign(WardCages.prototype, CageOps);

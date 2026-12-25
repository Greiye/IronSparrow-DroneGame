/* Multiplayer session: syncs players, enemies (host-authoritative), hits and effects over a Transport. */
import * as THREE from 'three';
import { R, phys, GROUPS, own, removeBody } from '../core/physics.js';
import { buildBotMesh } from '../bots/meshes.js';
import { animateLoco } from '../bots/locomeshes.js';
import { animateSparrow } from '../bots/sparrowAnim.js';
import { RemoteHuman, worldGunKind, NET_POSES } from '../game/human.js';
import { sfx } from '../core/audio.js';
import { BOLT_TRACER } from '../game/magazine.js';

const CUES = new Set(['magOut', 'magIn', 'rack', 'boltLoad', 'magCheck', 'magDrop', 'bandage']);

class RemoteBot {
  constructor(game, id, name, design) {
    this.game = game; this.id = id; this.name = name || 'Pilot'; this.buffer = []; this.alive = true;
    this.position = new THREE.Vector3(0, -1000, 0);
    this.build(design);
  }
  build(design, loco) {
    if (this.mesh) this.dispose();
    this.design = design;
    this.lc = loco || null;
    this.mesh = buildBotMesh(design, { color: '#38bdf8', loco: this.lc });
    this.game.scene.add(this.mesh.group);
    this.game.thermal.add(this.mesh.group, 0.55);
    const h = this.mesh.half;
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -1000, 0));
    own(phys.world.createCollider(R.ColliderDesc.cuboid(h.x, h.y, h.z).setCollisionGroups(GROUPS.remote), this.body), 'remote', this);
  }
  push(m) {
    if (m.lc && m.lc !== this.lc && this.design) this.build(this.design, m.lc); // they transformed
    this.buffer.push({ t: performance.now(), p: new THREE.Vector3(...m.p), q: new THREE.Quaternion(...m.q), alive: m.a, lvl: m.l || 0 });
    if (this.buffer.length > 12) this.buffer.shift();
  }
  update(dt) {
    const renderT = performance.now() - 110, buf = this.buffer;
    while (buf.length > 2 && buf[1].t <= renderT) buf.shift();
    if (!buf.length) return;
    let p = buf[0].p, q = buf[0].q;
    if (buf.length > 1 && renderT > buf[0].t) {
      const a = buf[0], b = buf[1], k = Math.min(1, (renderT - a.t) / Math.max(1, b.t - a.t));
      p = a.p.clone().lerp(b.p, k); q = a.q.clone().slerp(b.q, k);
    }
    const last = buf[buf.length - 1];
    this.alive = last.alive;
    const sp = this.position.distanceTo(p) / Math.max(dt, 1e-3);
    this.position.copy(p);
    if (this.mesh.legs) animateLoco(this.mesh, { dt, speed: Math.min(sp, 30), signedSpeed: sp, turn: 0, level: last.lvl, air: false });
    this.mesh.group.visible = this.alive;
    this.mesh.group.position.copy(p);
    this.mesh.group.quaternion.copy(q);
    if (this.mesh.rig) animateSparrow(this.mesh, { dt, level: last.lvl, alive: this.alive });
    this.body.setNextKinematicTranslation(this.alive ? p : { x: 0, y: -1000, z: 0 });
    this.body.setNextKinematicRotation(q);
    for (const pr of this.mesh.props) pr.rotation[this.mesh.spinAxis] += (this.alive ? 25 + 60 * last.lvl : 0) * dt;
  }
  dispose(physicsGone = false) {
    this.game.thermal.remove(this.mesh.group);
    this.game.scene.remove(this.mesh.group);
    if (!physicsGone) removeBody(this.body);
  }
}

export class Session {
  constructor(game, transport) {
    this.game = game;
    this.t = transport;
    this.remotes = new Map(); // id -> RemoteBot (their drone)
    this.humans = new Map();  // id -> RemoteHuman (their operator)
    this.missionT = 0;
    this.sendT = 0;
    this.enemyT = 0;
    transport.on('message', (from, msg) => this.onMessage(from, msg));
    transport.on('peer-leave', (id) => this.removeRemote(id));
    transport.on('close', (reason) => game.onNetClosed(reason));
  }
  get isHost() { return this.t.isHost; }
  get selfId() { return this.t.selfId; }
  get code() { return this.t.roomCode; }

  send(msg) { this.t.broadcast(msg); }
  fx(fx) { this.t.broadcast({ t: 'fx', fx }); }

  announce() {
    this.send({ t: 'hello', name: this.game.pilotName, design: this.game.design });
  }

  update(dt) {
    const g = this.game;
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 1 / 15;
      const h = g.human, b = g.bot;
      const r3 = (v) => Math.round(v * 1000) / 1000;
      const msg = { t: 's', h: h ? [r3(h.pos.x), r3(h.pos.y), r3(h.pos.z), Math.round(h.yaw * 100) / 100, h.alive ? 1 : 0, g.controlMode === 'drone' ? 1 : 0, ['stand', 'crouch', 'prone'].indexOf(h.stance), b ? 1 : 0, Math.round(h.lean * 10) / 10, h.vehicle ? (h.vehicle.kind === 'car' ? 1 : 2) : 0, h.machine ? 1 : 0, worldGunKind(h.weapon, h.machine) || ''] : null };
      if (h?.holding) msg.h.push(Math.max(0, NET_POSES.indexOf(h.anim.pose)), Math.round(h.bodyYaw * 100) / 100, Math.round((h.anim.clipP || 0) * 100) / 100);
      if (b) {
        const t = b.body.translation(), q = b.body.rotation();
        msg.b = { p: [r3(t.x), r3(t.y), r3(t.z)], q: [+q.x.toFixed(4), +q.y.toFixed(4), +q.z.toFixed(4), +q.w.toFixed(4)], a: b.alive, l: +(b.loco.level || 0).toFixed(2), lc: b.activeLoco };
      }
      this.send(msg);
    }
    if (this.isHost) {
      this.enemyT -= dt;
      if (this.enemyT <= 0) { this.enemyT = 0.1; this.send({ t: 'en', e: g.enemies.snapshot() }); }
      this.missionT -= dt;
      if (this.missionT <= 0 && g.mission) { this.missionT = 0.5; this.send({ t: 'ms', s: g.mission.state() }); }
      if ((this.forgeT = (this.forgeT ?? 0) - dt) <= 0 && g.warfront?.works?.length) { this.forgeT = 1; this.send({ t: 'wf', s: g.warfront.state() }); }
    }
    for (const r of this.remotes.values()) r.update(dt);
    for (const r of this.humans.values()) r.update(dt);
  }

  remote(id, name, design) {
    let r = this.remotes.get(id);
    if (!r && design) {
      r = new RemoteBot(this.game, id, name, design);
      r.alive = false;
      this.remotes.set(id, r);
      this.humans.set(id, new RemoteHuman(this.game, id, name));
      this.game.onPlayersChanged();
    }
    return r;
  }
  removeRemote(id) {
    const r = this.remotes.get(id);
    if (r) { r.dispose(); this.remotes.delete(id); this.game.toast(`${r.name} left`); }
    const h = this.humans.get(id);
    if (h) { h.dispose(); this.humans.delete(id); }
    this.game.onPlayersChanged();
  }

  onMessage(from, m) {
    if (!m || typeof m !== 'object') return;
    const g = this.game;
    switch (m.t) {
      case 'hello': {
        const isNew = !this.remotes.has(from);
        const r = this.remote(from, m.name, m.design);
        if (r && !isNew) { r.name = m.name; this.humans.get(from).name = m.name; if (JSON.stringify(r.design) !== JSON.stringify(m.design)) r.build(m.design); }
        if (isNew) g.toast(`${m.name || 'A pilot'} joined`);
        this.t.sendTo(from, { t: 'player', name: g.pilotName, design: g.design });
        if (this.isHost) this.t.sendTo(from, { t: 'welcome', world: g.worldConfig, ff: g.friendlyFire, scores: [...g.scores], mission: g.missionCfg, enemyCfg: g.enemyCfg, wrecks: g.world?.wrecked?.() || [], power: g.power?.snapshots() });
        break;
      }
      case 'player': {
        const r = this.remote(from, m.name, m.design);
        if (r) { r.name = m.name; this.humans.get(from).name = m.name; if (JSON.stringify(r.design) !== JSON.stringify(m.design)) r.build(m.design); }
        g.onPlayersChanged();
        break;
      }
      case 'welcome': g.onWelcome(m); break;
      case 's': {
        const r = this.remotes.get(from);
        if (!r) break;
        if (m.b) r.push(m.b); else r.push({ p: [0, -1000, 0], q: [0, 0, 0, 1], a: false, l: 0 });
        if (m.h) this.humans.get(from)?.push(m.h);
        break;
      }
      case 'en': if (!this.isHost) g.enemies?.applySnapshot(m.e); break;
      case 'ekill': if (!this.isHost) g.enemies?.remoteKill(m.id, m.p, m.s, m.x); break;
      case 'hit':
        if (this.isHost) {
          const e = g.enemies.byId(m.id);
          if (e && this.humans.get(from)?.side !== 'machine') g.enemies.damage(e, m.d, new THREE.Vector3(...m.i), new THREE.Vector3(...m.p), from, { aimed: !!m.a, pry: +m.y || 0 });
        }
        break;
      case 'hitf': if (this.isHost && this.humans.get(from)?.side !== 'machine') { const s = g.warfront?.shopOf(m.f, m.s); if (s) g.warfront.hitShop(s, +m.d || 0); } break;
      case 'wf': if (!this.isHost) g.warfront?.applyState(m.s); break;
      case 'cagep': if (this.isHost && this.humans.get(from)?.side !== 'machine') { const c = ({ w: g.wardCages, r: g.relays, l: g.ladderLocks }[m.k] || g.mission)?.cages?.[m.i]; if (c?.gate().ok) c.owner.openCage(c, 'player'); } break;
      case 'hitl': if (this.isHost) { const c = ({ w: g.wardCages, r: g.relays, l: g.ladderLocks }[m.k] || g.mission)?.cages?.[m.i]; if (c) c.owner.hitLock(c, Math.min(+m.d || 0, 200)); } break;
      case 'cutc': if (this.isHost) { const c = ({ w: g.wardCages, r: g.relays, l: g.ladderLocks }[m.k] || g.mission)?.cages?.[m.i]; if (c) c.owner.cutChain(c, Math.min(+m.d || 0, 200)); } break;
      case 'wcg': g.wardCages?.onMsg(m); break;
      case 'rly': g.relays?.onMsg(m); break;
      case 'lad': g.ladderLocks?.onMsg(m); break;
      case 'hitc': if (this.isHost && g.mission?.cores?.[m.i]) g.mission.hitCore(g.mission.cores[m.i], m.d); break;
      case 'dmg': // player-vs-player
        if (g.friendlyFire) g.applyLocalDamage(m.w || 'b', m.d, `Shot by ${this.remotes.get(from)?.name || 'a player'}`);
        break;
      case 'edmg': g.applyLocalDamage(m.w, m.d, m.c || 'Machines', { part: m.p }); break; // machine damage, decided by the host
      case 'emp': g.applyLocalEmp(m.w, m.d); break;
      case 'ef': if (!this.isHost) g.replayEnemyFire(m); break;
      case 'eboom': if (!this.isHost) g.combat.blast(new THREE.Vector3(...m.p), m.r, m.d); break;
      case 'ms': if (!this.isHost) g.mission?.applyState(m.s); break;
      case 'mend': if (!this.isHost) { if (g.mission) g.mission.done = true; g.onMissionEnd(m.win, m.text); } break;
      case 'mnew': if (!this.isHost) { if (g.traveling) g.pendingMission = m.mission; else g.startMission(m.mission); } break;
      case 'ann': if (!this.isHost) g.hud.toast(m.text, 1800); break;
      case 'mc': if (!this.isHost) g.mercs?.applySnapshot(m.m); break;
      case 'mkill': if (!this.isHost) g.mercs?.remoteKill(m.id); break;
      case 'hitm': if (this.isHost) { const mm = g.mercs?.list.find((q) => q.id === m.id); if (mm) g.mercs.damage(mm, m.d, from); } break;
      case 'money': g.money += m.amt; if (m.why) g.hud.toast(`+${m.amt} silver · ${m.why}`, 1200); if (m.merc) g.stats.mercKills++; break;
      case 'cut': g.world?.cut?.(new THREE.Vector3(...m.p), m.r); break;
      case 'empm': if (this.isHost) g.enemies?.emp(new THREE.Vector3(...m.p), m.r, m.s, from); break;
      case 'tether': if (this.isHost) { const e = g.enemies?.byId(m.id); const r = this.remotes.get(from); if (e && r) g.enemies.tether(e, () => (r.alive ? r.position : null), m.len, 14, from); } break;
      case 'untether': if (this.isHost) g.enemies?.release(g.enemies.byId(m.id)); break;
      case 'drop': g.callSupply(new THREE.Vector3(...m.p), { id: m.id }); break;
      case 'dropTaken': g.takeDropById(m.id); break;
      case 'gate': if (this.isHost && !g.traveling && g.exitOpen && m.side === g.exitSide) g.roadTravel(m.side); break;
      case 'mapnext': if (!this.isHost) g.travel(m.cfg.seed, m.cfg.entry, m.cfg); break;
      case 'st': g.playerStats.set(from, m.s); if (m.u) (this.upgs ||= new Map()).set(from, new Set(m.u)); break;
      case 'kill': g.addKill(m.by, m.name); break;
      case 'fx': this.onFx(m.fx); break;
      case 'hitg': case 'gst': g.gates?.onMsg(m, this.isHost); break;
      case 'loot': g.loot?.remove(m.id); break;
      case 'ldrop': g.loot?.add(m.id, m.k, new THREE.Vector3(...m.p), Math.random, true); break;
      case 'bench': g.benches?.onMsg(m); break;
      case 'wmine': g.mines?.onMsg(m); break;
      case 'lamprey': g.lampreys?.onMsg(m); break;
      case 'vault': g.vaults?.onMsg(m); break;
      case 'bwreck': if (!this.isHost) g.wreckBuilding(m.i); break;
      case 'pw': g.power?.onMsg(m); break;
      case 'hackm': if (this.isHost) g.enemies?.applyHack(g.enemies.byId(m.id), m.p, from); break;
      case 'intr': g.onIntrusion?.(m.h, m.eta); break;
      case 'intrx': g.endIntrusion?.(m.w); break;
      case 'hijack': g.onHijack?.(m.h, m.s); break;
      case 'mark': g.onMarks?.(m, from); break;
      case 'handoff': g.onHandoff?.(m.amt, m.breaker); break;
      case 'traced': if (g.bb) g.bb.traced++; g.hud.toast('⚠ Your Sparrow signal was traced — machines are moving on your position', 3000); break;
      case 'hop': if (this.isHost) g.enemies?.byId(m.h)?.dropHack(false); break;
      case 'vseat': case 'vfix': case 'vst': g.vehicles?.onMsg(m, from); break;
      default: break;
    }
  }

  onFx(f) {
    const c = this.game.combat;
    if (!f) return;
    if (f.t === 'shot') {
      const a = new THREE.Vector3(...f.a), b = new THREE.Vector3(...f.b);
      // w: the shooter's weapon id (newer peers), so a lance-mate's Fanbow sounds like a Fanbow.
      if (f.x) { c.tracer(a, b, BOLT_TRACER); if (f.w) sfx.weapon(f.w, a); else sfx.bolt(false, a); } // a crossbow: no flash
      else { c.tracer(a, b); c.muzzleFlash(a, false); if (f.w) sfx.weapon(f.w, a); else sfx.shot(false, a); }
      this.game.enemies?.suppress(a, b); this.game.enemies?.noise(a, 70); // host: remote gunfire alerts machines too
    }
    // Another player's reload or dressing, heard from where they stand (audio.js places it).
    else if (f.t === 'snd' && CUES.has(f.k) && Array.isArray(f.p)) sfx[f.k](new THREE.Vector3(+f.p[0], +f.p[1] + 1.1, +f.p[2]));
    else if (f.t === 'boom') c.explode(new THREE.Vector3(...f.p), f.r, f.d, f.s, true);
    else if (f.t === 'bomb') c.dropBomb(new THREE.Vector3(...f.p), new THREE.Vector3(...f.v), null, true);
    else if (f.t === 'rkt') c.fireRocket(new THREE.Vector3(...f.p), new THREE.Vector3(...f.v), null, f.d, f.r, true);
    else if (f.t === 'kit') this.game.gadgets?.spawn(f);
    else if (f.t === 'kitx') this.game.gadgets?.onRemove(f.id);
    else if (f.t === 'gren') c.throwGrenade(new THREE.Vector3(...f.p), new THREE.Vector3(...f.v), null, true);
  }

  // After a map change the physics world is new: rebuild remote proxies in it.
  rebuildProxies() {
    for (const [id, r] of this.remotes) {
      const name = r.name, design = r.design;
      r.dispose(true);
      const nr = new RemoteBot(this.game, id, name, design);
      nr.alive = false;
      this.remotes.set(id, nr);
    }
    for (const [id, h] of this.humans) {
      const name = h.name;
      h.dispose(true);
      this.humans.set(id, new RemoteHuman(this.game, id, name));
    }
  }

  close() {
    for (const r of this.remotes.values()) r.dispose();
    for (const h of this.humans.values()) h.dispose();
    this.remotes.clear();
    this.humans.clear();
    this.t.close();
  }
}

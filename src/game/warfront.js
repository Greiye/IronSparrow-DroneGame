/* The human-vs-machine front: a machine factory (where machines rearm and reinforcements roll out)
   and rebel camps (where squads resupply, heal and replace their dead). Positions are seeded from
   the map so every peer agrees. Neither side ever runs out of people.
   Each Demon Forge is a compound (forgeworks.js): the forge hall (its Demon Core) and four shops round it.
   Breaking a shop weakens that forge's machines; breaking the hall stops them rearming there. The host
   decides hits and syncs shop health (state / applyState). */
import * as THREE from 'three';
import { R, phys, GROUPS, own, disown } from '../core/physics.js';
import { rng } from '../world/arena.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FORGE_SHOPS, FORGE_CORE, forgeMods, forgeAmmo, rescaleHp, nearestForge, layoutShops, shopById, NO_MODS, HATCH, hatchOpen, inHatch, MAST, jamAt } from './forgeworks.js';

export class Warfront {
  constructor(game, world) {
    this.game = game;
    this.root = new THREE.Group();
    world.root.add(this.root);
    this.colliders = [];
    const r = rng(((world.seed ?? 1) | 0) * 41 + 13);
    const home = world.home || new THREE.Vector3();
    // Factory: far from the player's insertion, out on open ground.
    let best = null, bd = -1;
    for (let i = 0; i < 60; i++) {
      const p = world.randomGroundPoint(r);
      if (!p || world.buildings?.some((b) => p.x > b.ax - 14 && p.x < b.bx + 14 && p.z > b.az - 14 && p.z < b.bz + 14)) continue;
      const d = p.distanceTo(home);
      if (d > bd) { bd = d; best = p; }
    }
    this.factory = best || world.randomGroundPoint(r);
    this.works = [];
    this.forges = [this.factory];
    this.forgeDoors = [];
    this.buildFactory(this.factory, world);
    // Forge-count dial: a Sundered Ward's second Demon Forge stands as far from the first as
    // the ward allows; the dead ground between them is where writs go stale.
    const wantForges = (world.span || 800) < 700 ? 1 : game.wardMode?.forges || 1; // a shrunk ward has room for one forge
    for (let k = 1; k < wantForges; k++) {
      let fb = null, fd = -1;
      for (let i = 0; i < 60; i++) {
        const p = world.randomGroundPoint(r);
        if (!p || world.buildings?.some((b) => p.x > b.ax - 14 && p.x < b.bx + 14 && p.z > b.az - 14 && p.z < b.bz + 14)) continue;
        const d = Math.min(...this.forges.map((f) => f.distanceTo(p)));
        if (d > fd) { fd = d; fb = p; }
      }
      if (fb) { this.forges.push(fb); this.buildFactory(fb, world); }
    }
    // The shops are solid: keep the machines' paths round them (the nav grid is built before the front).
    for (const w of this.works) for (const sh of w.shops) game.nav?.blockBox(sh.pos.x, sh.pos.z, sh.hx + 0.6, sh.hz + 0.6, Math.cos(sh.a), Math.sin(sh.a));
    for (const w of this.works) if (w.mast) game.nav?.blockBox(w.mast.pos.x, w.mast.pos.z, 1.4, 1.4, 1, 0);
    this.t = 0;
    this.camps = [];
    // Rebel camps sit inside the gates the squads come through (same rule as Mercs.spawnSquads),
    // built here so every peer has them.
    const npc = game.enemyCfg?.npc;
    const G = world.campGates?.length ? world.campGates : world.gates;
    if (npc?.on !== false && G?.length) for (let s = 0; s < (npc?.squads ?? 2); s++) {
      const gate = G[(s + 1) % G.length];
      this.addCamp(gate.pos.clone().addScaledVector(gate.inward, 25), world);
    }
  }

  buildFactory(p, world) {
    p.y = world.groundAt(p.x, p.z);
    const M = this.mats ||= {
      dark: new THREE.MeshStandardMaterial({ color: '#23262b', metalness: 0.8, roughness: 0.45 }),
      rust: new THREE.MeshStandardMaterial({ color: '#4a3a30', metalness: 0.5, roughness: 0.7 }),
      red: new THREE.MeshStandardMaterial({ color: '#ff2020', emissive: '#ff0000', emissiveIntensity: 3 }),
      glow: new THREE.MeshStandardMaterial({ color: '#ff7a2a', emissive: '#ff5a1a', emissiveIntensity: 2.2 }),
      lens: new THREE.MeshStandardMaterial({ color: '#ff3040', emissive: '#ff2030', emissiveIntensity: 2.6 }),
      dead: new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.95 }),
    };
    const g = new THREE.Group(); g.position.copy(p);
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    add(new THREE.BoxGeometry(10, 5, 8), M.dark, 0, 2.5, 0);
    add(new THREE.CylinderGeometry(1.2, 2, 16, 8), M.dark, 3, 8, 0);
    add(new THREE.CylinderGeometry(0.15, 0.15, 6, 6), M.dark, 3, 19, 0);
    const lamps = [];
    for (const y of [5.2, 10, 16.2, 22]) lamps.push(add(new THREE.BoxGeometry(0.5, 0.25, 0.5), M.red, 3, y, 1.4));
    lamps.push(add(new THREE.BoxGeometry(4, 3, 0.2), M.red, -2, 2, 4.05)); lamps.at(-1).scale.set(1, 0.1, 1); // light strip over the bay door
    this.root.add(g);
    const f = this.works.length;
    const core = { f, id: 'core', name: FORGE_CORE.name, hp: FORGE_CORE.hp, max: FORGE_CORE.hp, pos: p.clone().setY(p.y + 3), grp: g, glow: lamps, dead: false };
    this.colliders.push(own(phys.world.createCollider(R.ColliderDesc.cuboid(5, 2.5, 4).setTranslation(p.x, p.y + 2.5, p.z).setCollisionGroups(GROUPS.static)), 'shop', core));
    this.colliders.push(own(phys.world.createCollider(R.ColliderDesc.cylinder(8, 1.6).setTranslation(p.x + 3, p.y + 8, p.z).setCollisionGroups(GROUPS.static)), 'shop', core));
    // Spawn / rearm point in front of the bay door.
    const door = p.clone().add(new THREE.Vector3(0, 0, 9));
    if (!this.factoryDoor) this.factoryDoor = door;
    (this.forgeDoors ||= []).push(door);
    // The shops, on a ring round the hall, kept off the buildings and clear of the bay door.
    const clear = (x, z) => Math.hypot(x - door.x, z - door.z) > 9 && !world.buildings?.some((b) => x > b.ax - 7 && x < b.bx + 7 && z > b.az - 7 && z < b.bz + 7);
    const turn = (((world.seed ?? 1) | 0) * 0.37 + f * 1.9) % (Math.PI * 2);
    const shops = layoutShops(p.x, p.z, clear, turn).map((L) => this.buildShop(L, world, f));
    shops.forEach((s, k) => this.buildHatch(s, k));
    const mast = this.buildMast(p, world, f, turn, clear);
    this.works.push({ pos: p, door, core, shops, mast, down: new Set() });
  }

  // One shop: a low-poly silhouette per job so you can tell them apart from the air.
  buildShop(L, world, f) {
    const M = this.mats, S = shopById(L.id);
    const y = world.groundAt(L.x, L.z);
    const g = new THREE.Group(); g.position.set(L.x, y, L.z); g.rotation.y = L.a;
    const glow = [];
    const add = (geo, m, x, yy, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, yy, z); o.castShadow = true; g.add(o); if (m === M.glow || m === M.lens) glow.push(o); return o; };
    let hx = 3, hy = 2, hz = 2.5;
    if (L.id === 'frame') { // Bone-yard: an open shed under a gantry crane
      add(new THREE.BoxGeometry(6, 3, 5), M.dark, 0, 1.5, 0);
      for (const x of [-3.6, 3.6]) add(new THREE.BoxGeometry(0.4, 7, 0.4), M.rust, x, 3.5, 2.8);
      add(new THREE.BoxGeometry(7.6, 0.5, 0.5), M.rust, 0, 7, 2.8);
      add(new THREE.BoxGeometry(0.5, 1.6, 0.5), M.rust, 1.2, 5.6, 2.8);
      add(new THREE.BoxGeometry(5, 0.15, 0.1), M.glow, 0, 2.6, 2.56);
      hx = 3; hy = 1.5; hz = 2.5;
    } else if (L.id === 'optics') { // Eye-house: a squat block under a turret of lenses
      add(new THREE.BoxGeometry(5, 2.6, 5), M.dark, 0, 1.3, 0);
      add(new THREE.CylinderGeometry(1.8, 2.1, 1.6, 8), M.rust, 0, 3.4, 0);
      for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2; add(new THREE.CylinderGeometry(0.28, 0.28, 0.3, 8), M.lens, Math.cos(a) * 1.9, 3.5, Math.sin(a) * 1.9).rotation.set(Math.PI / 2, 0, -a + Math.PI / 2); }
      hx = 2.5; hy = 2.1; hz = 2.5;
    } else if (L.id === 'armour') { // Plate-shop: a long sawtooth-roofed hall
      add(new THREE.BoxGeometry(8, 3, 5), M.dark, 0, 1.5, 0);
      for (const x of [-2.7, 0, 2.7]) { const t = add(new THREE.CylinderGeometry(0.01, 1.6, 2.6, 3), M.rust, x, 3.6, 0); t.rotation.set(Math.PI / 2, 0, 0); t.scale.set(1, 1.9, 1); }
      add(new THREE.BoxGeometry(6, 0.15, 0.1), M.glow, 0, 1.2, 2.56);
      hx = 4; hy = 1.5; hz = 2.5;
    } else { // Shot-foundry: a furnace block with a tall chimney
      add(new THREE.BoxGeometry(5, 3.4, 4), M.dark, 0, 1.7, 0);
      add(new THREE.CylinderGeometry(0.6, 0.9, 11, 8), M.rust, 1.4, 5.5, -0.6);
      add(new THREE.BoxGeometry(1.8, 1.2, 0.1), M.glow, -0.8, 1, 2.06);
      hx = 2.5; hy = 1.7; hz = 2;
    }
    this.root.add(g);
    for (const o of glow) this.game.thermal?.add(o, 1);
    const ref = { f, id: L.id, name: S.name, hp: S.hp, max: S.hp, pos: new THREE.Vector3(L.x, y + hy, L.z), grp: g, glow, dead: false, hx, hz, a: L.a };
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, L.a, 0));
    this.colliders.push(own(phys.world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(L.x, y + hy, L.z).setRotation(q).setCollisionGroups(GROUPS.static)), 'shop', ref));
    return ref;
  }

  // A roof hatch over the shop's works (forgeworks.js HATCH): opens while it builds.
  buildHatch(ref, k) {
    const M = this.mats;
    M.hatchGlow ||= new THREE.MeshStandardMaterial({ color: '#ffb040', emissive: '#ff7a1a', emissiveIntensity: 3 });
    const roof = ref.pos.y * 2 - ref.grp.position.y; // the roof: centre height doubled, off the ground
    const top = roof - ref.grp.position.y;
    const pit = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 1.6), M.hatchGlow); pit.position.set(0, top + 0.04, 0); pit.visible = false;
    const hinge = new THREE.Group(); hinge.position.set(0, top + 0.08, -0.8);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 1.8), M.rust); lid.position.set(0, 0, 0.9); lid.castShadow = true; hinge.add(lid);
    ref.grp.add(pit, hinge);
    ref.hatch = { k, x: ref.pos.x, y: roof, z: ref.pos.z, hinge, pit, open: false };
  }
  // The forge's Hush-mast (forgeworks.js MAST), MAST.dist out on the far side from the bay door.
  buildMast(p, world, f, turn, clear) {
    const M = this.mats;
    let spot = null;
    for (let j = 0; j < 10 && !spot; j++) {
      const a = turn + Math.PI + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * 0.35, x = p.x + Math.cos(a) * MAST.dist, z = p.z + Math.sin(a) * MAST.dist;
      if (clear(x, z) && world.groundAt(x, z) > -50) spot = { x, z };
    }
    spot ||= { x: p.x + Math.cos(turn + Math.PI) * 24, z: p.z + Math.sin(turn + Math.PI) * 24 };
    const y = world.groundAt(spot.x, spot.z);
    const g = new THREE.Group(); g.position.set(spot.x, y, spot.z);
    const add = (geo, m, x, yy, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, yy, z); o.castShadow = true; g.add(o); return o; };
    // One merged lattice (one draw call) and the lamp.
    const parts = [];
    for (const [x, z] of [[-0.5, -0.5], [0.5, -0.5], [0, 0.55]]) parts.push(new THREE.CylinderGeometry(0.07, 0.1, 14, 5).rotateZ(x * 0.06).rotateX(z * -0.06).translate(x * 0.6, 7, z * 0.6));
    for (const yy of [3, 6.5, 10]) parts.push(new THREE.TorusGeometry(0.42, 0.05, 4, 6).rotateX(Math.PI / 2).translate(0, yy, 0));
    for (const yy of [11.5, 12.6, 13.5]) parts.push(new THREE.BoxGeometry(2.2 - (yy - 11.5) * 0.5, 0.08, 0.08).translate(0, yy, 0));
    add(mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q))), M.rust, 0, 0, 0);
    const lamp = add(new THREE.SphereGeometry(0.28, 8, 6), M.red, 0, 14.3, 0);
    this.root.add(g);
    this.game.thermal?.add(lamp, 1);
    const ref = { f, id: MAST.id, name: MAST.name, hp: MAST.hp, max: MAST.hp, pos: new THREE.Vector3(spot.x, y + 6, spot.z), grp: g, glow: [lamp], dead: false };
    this.colliders.push(own(phys.world.createCollider(R.ColliderDesc.cylinder(7, 0.6).setTranslation(spot.x, y + 7, spot.z).setCollisionGroups(GROUPS.static)), 'shop', ref));
    return ref;
  }
  /** Every part of forge w that can be hit: hall, shops, mast. */
  parts(w) { return w.mast ? [w.core, ...w.shops, w.mast] : [w.core, ...w.shops]; }

  /** Per frame: hatches open and shut on their cycle. */
  update(dt) {
    this.t = (this.t || 0) + dt;
    for (const w of this.works) for (const s of w.shops) {
      const h = s.hatch; if (!h) continue;
      const open = !s.dead && hatchOpen(this.t, h.k);
      const want = open ? -1.25 : 0;
      h.hinge.rotation.x += (want - h.hinge.rotation.x) * Math.min(1, dt * 3);
      if (open !== h.open) { h.open = open; h.pit.visible = open; }
    }
  }
  /** Sparrow jamming at a point, 0..1 (forgeworks.js jamAt). */
  jamAt(p) { return p ? jamAt(this.works.filter((w) => w.mast && !w.mast.dead).map((w) => w.mast.pos), p.x, p.z) : 0; }

  // ---------- forgeworks: damage (host decides), weakening, sync ----------
  hitShop(ref, d) {
    if (!ref || ref.dead || this.game.side === 'machine') return;
    const net = this.game.net;
    if (net && !net.isHost) { net.send({ t: 'hitf', f: ref.f, s: ref.id, d }); return; }
    ref.hp -= d;
    if (ref.hp <= 0) this.destroyShop(ref);
  }
  blastShops(pos, radius, dmg) {
    for (const w of this.works) for (const s of this.parts(w)) {
      if (s.dead) continue;
      // A blast in an open hatch goes down into the works: the shop is finished.
      if (s.hatch?.open && inHatch(s.hatch, pos)) { if (!(this.game.net && !this.game.net.isHost)) this.game.hud?.toast(`Down the hatch: ${s.name} gutted from inside`, 2400); this.hitShop(s, s.hp + 1); continue; }
      if (s.pos.distanceTo(pos) < radius + 4) this.hitShop(s, dmg * 0.8);
    }
  }
  shopOf(f, id) { const w = this.works[f]; return !w ? null : id === 'core' ? w.core : id === MAST.id ? w.mast || null : w.shops.find((s) => s.id === id) || null; }
  destroyShop(ref, quiet = false) {
    if (ref.dead) return;
    ref.dead = true; ref.hp = 0;
    const w = this.works[ref.f];
    w.down.add(ref.id);
    for (const o of ref.glow) { o.material = this.mats.dead; this.game.thermal?.remove(o); }
    if (ref.id === MAST.id) { ref.grp.rotation.z = 1.25; ref.grp.position.y -= 0.4; } // toppled
    else { ref.grp.rotation.z = ref.id === 'core' ? 0.04 : 0.09; ref.grp.position.y -= ref.id === 'core' ? 0.6 : 0.8; } // slumped, gutted
    if (ref.hatch) { ref.hatch.open = false; ref.hatch.pit.visible = false; }
    if (!quiet) {
      this.game.combat?.blast?.(ref.pos.clone(), ref.id === 'core' ? 10 : 7, ref.id === 'core' ? 260 : 160);
      const info = ref.id === 'core' ? FORGE_CORE : ref.id === MAST.id ? MAST : shopById(ref.id);
      this.game.hud?.toast(`${info.name} destroyed: ${info.fell}`, 3200);
    }
    this.refresh(ref.f);
  }

  /** Mods for the machines of forge f. */
  modsOf(f) { const w = this.works[f]; return w ? forgeMods(w.down) : NO_MODS; }
  /** Called when a machine is made: it belongs to the nearest forge. */
  attach(e) {
    if (e.proxy || e.T.boss || !this.works.length) return;
    e.forge = nearestForge(this.works.map((w) => w.pos), e.position.x, e.position.z);
    e.baseMax = e.maxHp;
    for (const wp of e.weapons) wp.base = wp.full;
    this.apply(e, this.modsOf(e.forge));
  }
  apply(e, m) {
    const newMax = e.baseMax * m.hp;
    if (e.alive) e.hp = rescaleHp(e.hp, e.maxHp, newMax);
    e.maxHp = newMax;
    for (const wp of e.weapons) { wp.full = forgeAmmo(wp.base ?? wp.full, m); wp.ammo = Math.min(wp.ammo, wp.full); }
    e.fk = m.hp === 1 && m.speed === 1 && m.detect === 1 && m.spread === 1 && m.taken === 1 ? null : m;
  }
  refresh(f) {
    const m = this.modsOf(f);
    for (const e of this.game.enemies?.list || []) if (e.forge === f && e.baseMax) this.apply(e, m);
  }
  /** Where a machine goes to rearm: its own forge if the hall stands, else the nearest standing hall, else nowhere. */
  rearmDoor(e) {
    const mine = this.works[e.forge];
    if (mine && !mine.core.dead) return mine.door;
    let best = null, bd = Infinity;
    for (const w of this.works) if (!w.core.dead) { const d = w.door.distanceTo(e.position); if (d < bd) { bd = d; best = w.door; } }
    return best;
  }

  state() { return this.works.map((w) => this.parts(w).map((s) => Math.max(0, Math.round(s.hp)))); }
  applyState(st) {
    st?.forEach((hps, f) => { const w = this.works[f]; if (!w) return; this.parts(w).forEach((s, i) => { const hp = hps[i]; if (hp == null) return; if (!s.dead && hp <= 0) this.destroyShop(s); else if (!s.dead) s.hp = hp; }); });
  }

  addCamp(p, world) {
    p = p.clone(); p.y = world.groundAt(p.x, p.z);
    if (this.camps.some((c) => c.distanceTo(p) < 15)) return;
    // No human camps in the Burgh: everyone is out salvaging. This is just the rally point inside the
    // map exit where a squad regroups before heading back out; nothing is built there.
    this.camps.push(p);
  }

  markers(pos) {
    const out = [];
    for (const w of this.works) {
      const d = w.pos.distanceTo(pos);
      if (d < 400) out.push({ pos: w.pos.clone().setY(w.pos.y + 24), label: `${w.core.dead ? 'SLAIN FORGE' : 'DEMON FORGE'} ${Math.round(d)}m`, color: w.core.dead ? '#8a8a8a' : '#ff4d5e', edge: false });
      if (d < 140) for (const s of w.shops) if (!s.dead) out.push({ pos: s.pos.clone().setY(s.pos.y + 4), label: `${s.name.toUpperCase()} ${Math.ceil((s.hp / s.max) * 100)}%${s.hatch?.open ? ' · HATCH OPEN' : ''}`, color: '#ff8a5e', edge: false });
      if (w.mast && !w.mast.dead && w.mast.pos.distanceTo(pos) < 160) out.push({ pos: w.mast.pos.clone().setY(w.mast.pos.y + 10), label: `${MAST.name.toUpperCase()} ${Math.ceil((w.mast.hp / w.mast.max) * 100)}%`, color: '#ff4d5e', edge: false });
    }
    return out;
  }

  dispose() {
    for (const w of this.works || []) for (const s of this.parts(w)) for (const o of s.glow) this.game.thermal?.remove(o);
    for (const c of this.colliders) disown(c); this.root.parent?.remove(this.root);
  }
}

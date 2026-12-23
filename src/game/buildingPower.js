/* Working power in imported buildings: switches, buttons, breakers and generators you can use, lamps that
   light the room, shutter doors that open with the power, and devices that can be shot out. The BuildingModule bakes the circuits into the file
   (prefab.power) and PowerRuntime reads them, so nothing is simulated here: a building costs nothing per
   frame, and a flipped switch costs one pass over its devices.

   In a room every player holds the same state: use() and destroy() send the device's new state ('pw'),
   blasts are replayed by each peer anyway, and a late joiner gets snapshots() with the welcome. */
import * as THREE from 'three';
import { PowerRuntime } from '../world/grid/powerRuntime.js';

const REACH = 2.1, LOOK = Math.cos(THREE.MathUtils.degToRad(24));
const VERBS = { switch: ['Flip the switch off', 'Flip the switch on'], button: ['Press the button', 'Press the button'], breaker: ['Open the breaker', 'Close the breaker'], source: ['Stop the generator', 'Start the generator'], door: ['Shutter shut: it opens when it has power', ''] }; // [while on, while off]
const HP = { source: 140, battery: 110, solar: 60, mains: 90, breaker: 50, load: 12, switch: 12, button: 12, junction: 12, door: 220 };
const ROLL = 1.1; // seconds for a shutter to travel its height
const PAD = 0.08; // how close to a device a shot has to pass, metres

/** Does the segment a -> b (building frame) touch the device's box? */
export function segmentHits(d, a, b, pad = PAD) {
  const [w, h, dp] = d.size, c = Math.cos(d.yaw), s = Math.sin(d.yaw), m = middle(d);
  const local = (p) => { const x = p.x - m.x, z = p.z - m.z; return [c * x - s * z, p.y - m.y, s * x + c * z]; };
  const p = local(a), q = local(b), half = [w / 2 + pad, h / 2 + pad, dp / 2 + pad];
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k++) {
    const dir = q[k] - p[k];
    if (Math.abs(dir) < 1e-9) { if (Math.abs(p[k]) > half[k]) return false; continue; }
    const u = (-half[k] - p[k]) / dir, v = (half[k] - p[k]) / dir;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return false;
  }
  return true;
}
/** Middle of a device's box: floor devices stand on their position, ceiling ones hang, wall ones stick out. */
export function middle(d) {
  const [, h, dp] = d.size, out = d.mount === 'wall' ? dp / 2 : 0;
  return { x: d.pos.x + Math.sin(d.yaw) * out, y: d.pos.y + (d.mount === 'floor' ? h / 2 : d.mount === 'ceiling' ? -h / 2 : 0), z: d.pos.z + Math.cos(d.yaw) * out };
}

export class BuildingPower {
  /** seen(from, to, slack): nothing solid between two points, bar the last `slack` metres (the device's own body). fx: { spark(pos), out(site, device) }. */
  constructor(world, { send = () => {}, seen = () => true, fx = {} } = {}) {
    this.world = world; this.send = send; this.seen = seen; this.fx = fx;
    this.sites = [];
    for (const b of world.buildings || []) if (b.power) this.sites.push(this.wire(b));
  }
  wire(b) {
    const run = new PowerRuntime(b.power), site = { b, run, lamps: new Map(), hp: new Map(), at: new Map(), doors: [], moving: false };
    for (const d of run.devices.values()) {
      const m = middle(d); site.at.set(d.id, b.toWorld(m.x, m.z, m.y)); site.hp.set(d.id, HP[d.door ? 'door' : d.kind] ?? 40);
      if (!d.light) continue;
      const row = b.live?.ranges.find((r) => r.row.id === d.id && r.row.what === 'powered')?.row, bright = Math.sqrt(Math.max(20, d.watts) / 40);
      const lamp = { pos: site.at.get(d.id).clone(), color: new THREE.Color(row?.on || '#ffe7b0'), full: 5 * bright, reach: 8 * Math.sqrt(bright), power: 0, on: false };
      site.lamps.set(d.id, lamp); this.world.lamps.push(lamp);
    }
    for (const door of b.doors || []) { const open = run.powered(door.id) ? 1 : 0; site.doors.push({ door, open, want: open }); door.set(open); }
    run.on(() => { site.dirty = true; });
    this.show(site);
    return site;
  }
  show(site) {
    const { b, run } = site; site.dirty = false;
    this.world.showLive(b, (id, what) => !b.wrecked && (what === 'closed' ? run.closed(id) : run.powered(id)));
    for (const [id, l] of site.lamps) { l.on = !b.wrecked && run.powered(id); l.power = l.full * run.level(id); }
    this.world.relight();
    // A shutter is up while it has power and down while it has not; one that was blown apart stays open.
    for (const s of site.doors) {
      const want = run.powered(s.door.id) || run.dead.has(s.door.id) ? 1 : 0;
      if (want !== s.want) { s.want = want; site.moving = true; if (!b.wrecked) this.fx.door?.(site.at.get(s.door.id), !!want); }
    }
  }
  /** Roll the shutters. One that is coming down goes back up while someone stands under it. */
  roll(site, dt) {
    site.moving = false;
    if (site.b.wrecked) return;
    for (const s of site.doors) {
      if (s.open === s.want) continue;
      const up = s.want || !s.door.clear();
      s.open = Math.max(0, Math.min(1, s.open + (up ? dt : -dt) / ROLL));
      s.door.set(s.open);
      if (s.open !== s.want) site.moving = true;
    }
  }
  site(i) { return this.sites.find((s) => s.b.i === i); }

  /** The switch, button, breaker or generator the operator is looking at within reach: { site, id, kind, on, verb } */
  near(eye, dir) {
    let best = null, most = LOOK;
    for (const site of this.sites) {
      const b = site.b;
      if (b.wrecked || eye.x < b.ax - REACH || eye.x > b.bx + REACH || eye.z < b.az - REACH || eye.z > b.bz + REACH) continue;
      for (const d of site.run.devices.values()) {
        const kind = d.door ? 'door' : d.kind;
        if (!VERBS[kind] || site.run.dead.has(d.id) || (d.door && site.run.powered(d.id))) continue;
        const to = site.at.get(d.id).clone().sub(eye), far = to.length();
        if (far > REACH + (d.kind === 'source' ? d.size[0] / 2 : 0)) continue;
        const look = to.dot(dir) / (far || 1);
        if (look > most) { most = look; best = { site, id: d.id, kind, slack: d.mount === 'floor' ? Math.max(...d.size) : 0.05, on: site.run.closed(d.id), verb: VERBS[kind][site.run.closed(d.id) ? 0 : 1] }; }
      }
    }
    return best && this.seen(eye, best.site.at.get(best.id), best.slack) ? best : null;
  }
  use(t) {
    if (t.kind === 'door' || !t.site.run.use(t.id)) return false;
    this.show(t.site); this.tell(t.site, t.id);
    return true;
  }
  tell(site, id) {
    const run = site.run, d = run.devices.get(id);
    this.send({ t: 'pw', i: site.b.i, id, s: run.dead.has(id) ? 'dead' : d.kind === 'button' ? 'press' : run.closed(id) ? 'on' : 'off' });
  }
  /** Another player used or destroyed a device. */
  onMsg(m) {
    const site = this.site(m.i), d = site?.run.devices.get(m.id); if (!d) return;
    if (m.s === 'dead') this.kill(site, m.id);
    else if (m.s === 'press') site.run.press(m.id);
    else if (d.kind === 'switch' || d.kind === 'breaker') site.run.setControl(m.id, m.s === 'on');
    else site.run.setLoad(m.id, m.s === 'on');
    this.show(site);
  }

  kill(site, id) {
    const run = site.run; if (run.dead.has(id)) return;
    run.destroy(id); this.show(site);
    this.fx.spark?.(site.at.get(id)); this.fx.out?.(site, run.devices.get(id));
  }
  hurt(site, id, dmg) {
    const hp = site.hp.get(id) - dmg; site.hp.set(id, hp);
    if (hp <= 0) this.kill(site, id);
    return hp <= 0;
  }
  /** A shot from a to b, where it stopped. Damages the devices it touched. */
  shot(a, b, dmg) {
    for (const site of this.sites) {
      const q = site.b;
      if (q.wrecked || Math.max(a.x, b.x) < q.ax - 1 || Math.min(a.x, b.x) > q.bx + 1 || Math.max(a.z, b.z) < q.az - 1 || Math.min(a.z, b.z) > q.bz + 1) continue;
      const inside = (p) => { const dx = p.x - q.cx, dz = p.z - q.cz; return { x: q.c * dx - q.s * dz, y: p.y - q.y0, z: q.s * dx + q.c * dz }; };
      const from = inside(a), to = inside(b);
      for (const d of site.run.devices.values()) if (!site.run.dead.has(d.id) && !(d.door && site.run.powered(d.id)) && segmentHits(d, from, to) && this.hurt(site, d.id, dmg)) this.tell(site, d.id);
    }
  }
  /** An explosion. Every peer runs the same blast, so nothing is sent. */
  blast(pos, radius, dmg) {
    for (const site of this.sites) {
      const q = site.b;
      if (q.wrecked || pos.x < q.ax - radius || pos.x > q.bx + radius || pos.z < q.az - radius || pos.z > q.bz + radius) continue;
      for (const [id, at] of site.at) { const far = at.distanceTo(pos); if (far < radius && !site.run.dead.has(id)) this.hurt(site, id, dmg * (1 - far / radius)); }
    }
  }
  /** The building came down. */
  wreck(i) { const s = this.site(i); if (s) this.show(s); }

  update(dt) { for (const s of this.sites) { if (s.run.held.size) s.run.update(dt); if (s.dirty) this.show(s); if (s.moving) this.roll(s, dt); } }
  snapshots() { return this.sites.map((s) => [s.b.i, s.run.snapshot()]); }
  restore(list) { for (const [i, snap] of list || []) { const s = this.site(i); if (s) { s.run.restore(snap); this.show(s); } } }
}

/* Climbing with the hands: ledges, swing bars, pipes, poles, zip lines, balancing on beams and vaulting on
   the run. Ported from Parkour-Movement (github.com/Greiye/Parkour-Movement, addons/parkour_movement) at its
   normal agility, 8 of 20, without the flips, wall-runs and dashes.

   Nothing is held by accident: you catch a hold only in the air, pushing toward it. Ledges are found from the
   level's own colliders. Bars, poles and zip lines come from building files and street posts (world.holds, see
   grid/prefab.js and arena.js). The body for all this is climbPose.js.

     Ledge  left / right shimmy · jump climbs up, or reaches for the ledge above · jump + left / right leaps to
            the next one · jump + back leaps off · crouch drops
     Bar    jump at it across: push the way you swing for height · jump lets go and flies · crouch drops
     Pipe   jump at it lengthways: go along it · jump climbs on top · crouch drops
     Pole   push at it to climb, away to climb down, sideways to go round · jump leaps off · crouch drops
     Post   street lamps, traffic lights and utility poles that still stand: poles like any other
     Edge   walk at it and press crouch to climb down and hang; on a beam, to swing under it

   Hanging spends stamina (stamina.js); run out and the hands slip. Two broken arms can't hold on. */
import * as THREE from 'three';
import { R, phys, GROUP, groups, raycast } from '../core/physics.js';
import { STAMINA, spend } from './stamina.js';

export const CLIMB = {
  REACH: 1.9, // the hands above the feet while hanging
  OUT: 0.4, // body to wall
  WINDOW: 0.35, // how far below full reach a ledge is still caught
  WALL: 0.8, // how far ahead a wall is looked for
  MAX_FALL: 12, // m/s: falling faster, nothing can be caught
  SHIMMY: 0.9, PIPE: 1.1, POLE: 1.1, POLE_TURN: 2, // m/s, and rad/s round a pole
  UP_TIME: 1.1, LEAP_TIME: 0.45, GRAB_TIME: 0.16,
  LEAP: 1.6, // ledge to ledge, m
  OFF: 4, OFF_UP: 4.4, // leaping off
  BAR_NEAR: 0.45, SWING: 1.1, PUMP: 2.4, SWING_MAX: 95 * Math.PI / 180, BAR_UP: 1.4,
  BEAM_SPEED: 2.5, BEAM_WIDE: 0.35,
  VAULT_SPEED: 4.5, VAULT_LOW: 0.4, VAULT_HIGH: 1.1, VAULT_DEEP: 1.2,
  AGAIN: 0.5, // s before the hands catch something else
};

const G = 9.81, HALF_BODY = 0.9;
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const flat = (v) => new THREE.Vector3(v.x, 0, v.z);
const rightOf = (n) => new THREE.Vector3().crossVectors(UP, n).normalize(); // your right when you face a wall with normal n
const smooth = (t) => t * t * (3 - 2 * t);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ONLY_STATIC = groups(0xffff, GROUP.STATIC);
const NOT_HELD = new Set(['gate', 'fence', 'vine']);

// Rise first, then over the edge, so the body doesn't pass through the wall.
export function climbPath(from, to, t, out = new THREE.Vector3()) {
  const over = smooth(clamp((t - 0.4) / 0.6, 0, 1));
  return out.set(from.x + (to.x - from.x) * over, from.y + (to.y - from.y) * smooth(clamp(t / 0.6, 0, 1)), from.z + (to.z - from.z) * over);
}

// The nearest point of a hold's line to p, kept `end` metres in from its ends: { point, dir, along, len, dist }.
export function onLine(l, p, end = 0.3) {
  const dir = l.b.clone().sub(l.a), len = dir.length();
  dir.divideScalar(len);
  const along = clamp(p.clone().sub(l.a).dot(dir), Math.min(end, len / 2), Math.max(len - end, len / 2)), point = l.a.clone().addScaledVector(dir, along);
  return { point, dir, along, len, dist: point.distanceTo(p) };
}

// A pole's axis at a height: street posts lean a little.
export function axisAt(l, y, out = new THREE.Vector3()) {
  return out.lerpVectors(l.a, l.b, clamp((y - l.a.y) / (l.b.y - l.a.y), 0, 1)).setY(y);
}

/* One per operator. h: the Human (pos = feet, vel, vy, yaw, S.center, body, st, setStance, mantle, startRope).
   held: null, or { kind: 'ledge' | 'bar' | 'pipe' | 'pole', ... }. */
export class Climber {
  constructor(h) {
    this.h = h; this.held = null; this.cool = 0; this.balancing = false;
    this.filter = (c) => !NOT_HELD.has(phys.owners.get(c.handle)?.type);
  }
  get holds() { return this.h.game.world.holds || []; }

  /* ---------- looking at the level ---------- */
  cast(from, dir, len) {
    const hit = raycast(from, dir, len, { excludeBody: this.h.body, groups: ONLY_STATIC, filter: this.filter });
    return hit && hit.distance > 1e-4 ? hit : null; // started inside something: nothing to see
  }
  // Room to hang or stand with the feet here.
  fits(feet) {
    this.capsule ||= new R.Capsule(0.55, 0.27);
    return !phys.world.intersectionWithShape({ x: feet.x, y: feet.y + HALF_BODY + 0.03, z: feet.z }, { x: 0, y: 0, z: 0, w: 1 }, this.capsule, undefined, ONLY_STATIC, undefined, this.h.body);
  }
  // The top edge of a wall near a point: its face just below, then the flat top just behind the face.
  // Colliders with no owner are drone-only fittings (relays, cages): not for hands.
  edgeAt(near, outward) {
    const n = flat(outward).normalize();
    const face = this.cast(near.clone().addScaledVector(n, 0.6).setY(near.y - 0.05), n.clone().negate(), 1.1);
    if (!face?.owner || Math.abs(face.normal.y) > 0.3 || face.normal.dot(n) < 0.5) return null;
    const normal = flat(face.normal).normalize();
    const top = this.cast(face.point.clone().addScaledVector(normal, -0.06).setY(face.point.y + 0.2), DOWN, 0.35);
    if (!top || top.normal.y < 0.8) return null;
    return { edge: new THREE.Vector3(face.point.x, top.point.y, face.point.z), normal };
  }
  // An edge with room for both hands, moved along a little when the point is too near its end.
  holdAt(near, outward) {
    const first = this.edgeAt(near, outward);
    if (!first) return null;
    const right = rightOf(first.normal);
    for (const s of [0, 0.12, -0.12, 0.24, -0.24]) {
      const p = first.edge.clone().addScaledVector(right, s), e = this.edgeAt(p, first.normal);
      if (e && this.edgeAt(p.clone().addScaledVector(right, 0.22), first.normal) && this.edgeAt(p.clone().addScaledVector(right, -0.22), first.normal)) return e;
    }
    return null;
  }
  hangAt({ edge, normal }) { return edge.clone().addScaledVector(normal, CLIMB.OUT).setY(edge.y - CLIMB.REACH); }

  /* ---------- catching hold ---------- */
  // In the air, once a frame. wish: where the player pushes, flat, length 0..1. True when something was caught.
  tryGrab(dt, wish) {
    this.cool = Math.max(0, this.cool - dt);
    const h = this.h;
    if (this.cool > 0 || h.vy < -CLIMB.MAX_FALL || wish.lengthSq() < 0.09 || h.armsHurt >= 2 || (!h.machine && h.st.winded)) return false;
    const dir = wish.clone().normalize();
    return this.grabZip(dir) || this.grabBar(dir) || this.grabPole(dir) || this.grabLedge(dt, dir);
  }
  hold(kind, time, extra) {
    const h = this.h;
    this.held = { kind, t: 0, time, from: h.pos.clone(), side: 0, ...extra };
    h.setStance('stand'); h.vel.set(0, 0, 0); h.vy = 0; h.grounded = false; h.slideT = 0;
    this.balancing = false;
    h.onHold?.(kind);
    return true;
  }
  letGo(vel = null, vy = 0) {
    this.held = null; this.cool = CLIMB.AGAIN;
    if (vel) this.h.vel.copy(vel); else this.h.vel.set(0, 0, 0);
    this.h.vy = vy;
  }
  hands() { return this.h.pos.clone().setY(this.h.pos.y + CLIMB.REACH); }

  grabZip() {
    const at = this.hands();
    for (const l of this.holds) {
      if (l.kind !== 'zip') continue;
      const q = onLine(l, at, 0.2);
      if (q.dist > 0.55 || q.along > q.len - 1.5) continue;
      // The high end hangs on a post or a wall: take hold a little way out from it, where the body has room.
      const from = [0, 0.3, 0.6].map((d) => q.point.clone().addScaledVector(q.dir, d)).find((p) => this.fits(p.clone().setY(p.y - CLIMB.REACH)));
      if (!from) continue;
      this.cool = CLIMB.AGAIN;
      this.h.startRope('zip', from, l.b);
      return true;
    }
    return false;
  }
  grabBar(dir) {
    const h = this.h, at = this.hands();
    for (const l of this.holds) {
      if (l.kind !== 'bar') continue;
      const q = onLine(l, at);
      if (q.dist > CLIMB.BAR_NEAR) continue;
      const v = flat(h.vel), heading = v.length() > 0.5 ? v.clone().normalize() : dir;
      if (Math.abs(heading.dot(q.dir)) > 0.75) { if (this.holdPipe(l, q, CLIMB.GRAB_TIME)) return true; continue; }
      const fwd = new THREE.Vector3().crossVectors(UP, q.dir).normalize();
      if (heading.dot(fwd) < 0) fwd.negate();
      const off = h.pos.clone().setY(h.pos.y + HALF_BODY).sub(q.point), a = clamp(Math.atan2(off.dot(fwd), Math.max(-off.y, 0.1)), -1.2, 1.2);
      if (!this.fits(this.swingAt(q.point, fwd, a))) continue;
      const w = clamp(v.dot(fwd) * Math.cos(a) + h.vy * Math.sin(a), -5, 5) / CLIMB.SWING;
      return this.hold('bar', CLIMB.GRAB_TIME, { line: l, point: q.point, fwd, a, w });
    }
    return false;
  }
  swingAt(point, fwd, a) { return point.clone().addScaledVector(fwd, Math.sin(a) * CLIMB.SWING).setY(point.y - Math.cos(a) * CLIMB.SWING - HALF_BODY); }
  holdPipe(l, q, time) {
    if (!this.fits(q.point.clone().setY(q.point.y - CLIMB.REACH))) return false;
    return this.hold('pipe', time, { line: l, point: q.point, dir: q.dir, along: q.along, len: q.len });
  }
  grabPole(dir) {
    const h = this.h;
    for (const l of this.holds) {
      if (l.kind !== 'pole' || l.b.y - l.a.y < 0.8) continue;
      const y = h.pos.y + 1.2, at = axisAt(l, y), away = new THREE.Vector3(h.pos.x - at.x, 0, h.pos.z - at.z), d = away.length();
      if (d > 0.65 + l.r || y < l.a.y || y > l.b.y - 0.3) continue;
      if (d < 0.05) away.set(Math.sin(h.yaw), 0, Math.cos(h.yaw)); else away.divideScalar(d);
      if (dir.dot(away) > -0.3) continue; // going past it, not at it
      return this.hold('pole', CLIMB.GRAB_TIME, { line: l, a: Math.atan2(away.x, away.z), y: Math.min(h.pos.y, l.b.y - 1.6), out: l.r + 0.37, push: null });
    }
    return false;
  }
  grabLedge(dt, dir) {
    const h = this.h;
    if (h.vy > 1) return false;
    const drop = Math.max(-h.vy * dt, 0);
    // Look down onto tops from above the hands, nearest first.
    for (let d = 0; d <= CLIMB.WALL + 0.01; d += 0.1) {
      const top = this.cast(h.pos.clone().addScaledVector(dir, d).setY(h.pos.y + CLIMB.REACH + 0.2 + drop), DOWN, CLIMB.WINDOW + 0.2 + drop);
      const e = top && this.holdAt(top.point, dir.clone().negate());
      if (!e || dir.dot(e.normal) > -0.5) continue;
      const hang = this.hangAt(e);
      if (!this.fits(hang) || this.cast(hang.clone().setY(hang.y + 0.1), DOWN, 0.3)) continue; // room to dangle
      return this.hold('ledge', CLIMB.GRAB_TIME, e);
    }
    return false;
  }

  /* ---------- holding on ---------- */
  // Owns the body while something is held. Call once a frame.
  step(dt, inp, wish) {
    const h = this.h, H = this.held;
    if (H.line?.gone || h.armsHurt >= 2) { this.letGo(); return; }
    if (!h.machine && h.st.winded) { this.letGo(); h.onSlip?.(); return; }
    H.t = Math.min(1, H.t + dt / H.time);
    H.side = 0;
    const to = this[H.kind](dt, H, inp, wish);
    if (!to || this.held !== H) return;
    // A ledge that went away (a wall knocked down, a building collapsed).
    if (H.kind === 'ledge' && H.t >= 1 && (H.check = (H.check || 0) + dt) > 0.4) { H.check = 0; if (!this.edgeAt(H.edge, H.normal)) { this.letGo(); return; } }
    this.put(H.t < 1 ? H.from.clone().lerp(to, smooth(H.t)) : to);
  }
  put(p) {
    const h = this.h;
    h.body.setNextKinematicTranslation({ x: p.x, y: p.y + h.S.center, z: p.z });
    h.pos.copy(p); h.vel.set(0, 0, 0); h.vy = 0; h.grounded = false; h.moved = 0;
  }
  // The way the body faces, whatever the eyes do.
  get facing() {
    const H = this.held || (this.h.mantle?.climb && this.h.mantle); // still facing the wall while climbing up
    if (!H || (!H.kind && !H.normal)) return null;
    if (!H.kind || H.kind === 'ledge') return Math.atan2(H.normal.x, H.normal.z);
    if (H.kind === 'pole') return H.a;
    if (H.kind === 'bar') return Math.atan2(-H.fwd.x, -H.fwd.z);
    const s = Math.sin(this.h.yaw) * H.dir.x + Math.cos(this.h.yaw) * H.dir.z > 0 ? 1 : -1; // along the pipe, the way you look
    return Math.atan2(H.dir.x * s, H.dir.z * s);
  }

  ledge(dt, H, inp, wish) {
    if (H.t < 1) return this.hangAt(H);
    const right = rightOf(H.normal), side = wish.dot(right), away = wish.dot(H.normal);
    if (inp.crouchPressed) { this.letGo(); return null; }
    if (inp.jump) {
      if (away > 0.5) { spend(this.h.st, STAMINA.jump); this.letGo(H.normal.clone().multiplyScalar(CLIMB.OFF), CLIMB.OFF_UP); return null; }
      if (Math.abs(side) > 0.6) this.leap(H, right.multiplyScalar(Math.sign(side)));
      else if (!this.climbUp(H)) this.leap(H, UP);
      return this.held ? this.hangAt(H) : null;
    }
    if (Math.abs(side) > 0.5) this.shimmy(dt, H, right.multiplyScalar(Math.sign(side)), Math.sign(side));
    return this.hangAt(H);
  }
  shimmy(dt, H, dir, sign) {
    const step = CLIMB.SHIMMY * dt;
    if (!this.edgeAt(H.edge.clone().addScaledVector(dir, step + 0.22), H.normal)) return; // the leading hand needs ledge too
    const e = this.edgeAt(H.edge.clone().addScaledVector(dir, step), H.normal);
    if (!e || !this.fits(this.hangAt(e))) return;
    H.edge = e.edge; H.normal = e.normal; H.side = sign; H.dist = (H.dist || 0) + step * sign;
  }
  climbUp(H) {
    const stand = H.edge.clone().addScaledVector(H.normal, -0.3), floor = this.cast(stand.clone().setY(stand.y + 0.3), DOWN, 0.5);
    if (!floor) return false;
    for (const y of [0.3, 1, 1.6]) if (this.cast(H.edge.clone().addScaledVector(H.normal, 0.1).setY(H.edge.y + y), H.normal.clone().negate(), 0.7)) return false;
    if (!this.getUp(floor.point)) return false;
    Object.assign(this.h.mantle, { edge: H.edge, normal: H.normal });
    return true;
  }
  getUp(top) {
    const h = this.h, to = top.clone().setY(top.y + 0.03);
    if (!this.fits(to)) return false;
    spend(h.st, STAMINA.mantle);
    h.mantle = { from: h.pos.clone(), to, t: 0, dur: CLIMB.UP_TIME, climb: true };
    this.letGo();
    return true;
  }
  // The best other ledge that way: up, or along the wall.
  leap(H, dir) {
    const up = dir.y > 0.5, right = rightOf(H.normal), L = CLIMB.LEAP, h = this.h;
    let best = null, least = Infinity;
    for (let s = -L; s <= L + 0.01; s += 0.2) {
      if (up ? Math.abs(s) > 0.65 : s * right.dot(dir) < 0.5) continue;
      for (const depth of [0.06, -0.12, 0.3]) { // flush with this one, in front of it, behind it
        const from = H.edge.clone().addScaledVector(right, s).addScaledVector(H.normal, -depth).setY(H.edge.y + L + 0.1), bottom = H.edge.y + (up ? 0.4 : -0.8);
        for (let i = 0; i < 6 && from.y > bottom; i++) { // stacked ledges: look on below each one found
          const top = this.cast(from, DOWN, from.y - bottom);
          if (!top) break;
          from.y = top.point.y - 0.02;
          const way = top.point.clone().sub(H.edge), len = way.length(), cost = len + 1.5 * way.clone().addScaledVector(dir, -way.dot(dir)).length();
          if (len > L || cost >= least) continue;
          const e = this.holdAt(top.point, H.normal);
          if (!e || (!up && this.sameLedge(H, e.edge))) continue;
          const hang = this.hangAt(e), path = hang.clone().sub(h.pos), dist = path.length();
          if (!this.fits(hang) || this.cast(h.pos.clone().setY(h.pos.y + 1), path.normalize(), dist)) continue;
          best = e; least = cost;
        }
      }
    }
    if (!best) return false;
    spend(h.st, STAMINA.mantle);
    return this.hold('ledge', CLIMB.LEAP_TIME, { ...best, leap: true, prev: H.edge });
  }
  // Can be shimmied to, so not worth a leap.
  sameLedge(H, edge) {
    const way = edge.clone().sub(H.edge), n = Math.ceil(way.length() / 0.2);
    if (Math.abs(way.y) > 0.05) return false;
    for (let i = 1; i < n; i++) if (!this.edgeAt(H.edge.clone().addScaledVector(way, i / n), H.normal)) return false;
    return true;
  }

  bar(dt, H, inp, wish) {
    if (inp.crouchPressed) { this.letGo(); return null; }
    if (inp.jump) { // off along the swing
      const v = H.w * CLIMB.SWING;
      this.letGo(H.fwd.clone().multiplyScalar(Math.cos(H.a) * v), Math.sin(H.a) * v + CLIMB.BAR_UP);
      return null;
    }
    const push = wish.dot(H.fwd);
    let acc = (-G / (CLIMB.SWING * 1.15)) * Math.sin(H.a) - 0.2 * H.w;
    if (Math.abs(push) > 0.3 && push * H.w >= 0) acc += Math.sign(push) * CLIMB.PUMP;
    H.w += acc * dt;
    let a = H.a + H.w * dt;
    if (Math.abs(a) > CLIMB.SWING_MAX) { a = clamp(a, -CLIMB.SWING_MAX, CLIMB.SWING_MAX); H.w = 0; }
    if (!this.fits(this.swingAt(H.point, H.fwd, a))) { H.w *= -0.3; a = H.a; } // feet meet a wall
    H.a = a;
    return this.swingAt(H.point, H.fwd, a);
  }

  pipe(dt, H, inp, wish) {
    const under = (p) => p.clone().setY(p.y - CLIMB.REACH), along = wish.dot(H.dir);
    if (inp.crouchPressed) { this.letGo(); return null; }
    if (inp.jump && H.t >= 1) {
      if (Math.abs(along) < 0.3 && this.getUp(H.point.clone().setY(H.point.y + H.line.r))) return null;
      if (Math.abs(along) >= 0.3) { this.letGo(flat(H.dir).normalize().multiplyScalar(Math.sign(along) * 3.5), 2.4); return null; }
    } else if (Math.abs(along) > 0.3) {
      const s = clamp(H.along + along * CLIMB.PIPE * dt, 0.3, H.len - 0.3), p = H.line.a.clone().addScaledVector(H.dir, s);
      if (this.fits(under(p))) { H.side = Math.sign(along); H.along = s; H.point = p; }
    }
    return under(H.point);
  }

  pole(dt, H, inp, wish) {
    const l = H.line, away = new THREE.Vector3(Math.sin(H.a), 0, Math.cos(H.a));
    if (inp.crouchPressed) { this.letGo(); return null; }
    if (inp.jump) {
      const dir = wish.lengthSq() > 0.09 && wish.dot(away) > -0.3 ? wish.clone().normalize() : away;
      spend(this.h.st, STAMINA.jump);
      this.letGo(dir.clone().multiplyScalar(CLIMB.OFF), CLIMB.OFF_UP);
      return null;
    }
    // What a direction means is settled when it is first pushed, so holding it keeps going round.
    if (wish.lengthSq() < 0.09) H.push = null;
    else if (!H.push || H.push.wish.dot(wish) < 0.7 * wish.length()) {
      const w = wish.clone().normalize(), up = -w.dot(away), round = w.x * away.z - w.z * away.x;
      H.push = Math.abs(up) >= Math.abs(round) ? { wish: w, up: Math.sign(up), round: 0 } : { wish: w, up: 0, round: Math.sign(round) };
    }
    const a = H.a + (H.push?.round || 0) * CLIMB.POLE_TURN * dt, y = Math.min(H.y + (H.push?.up || 0) * CLIMB.POLE * dt, l.b.y - 1.6);
    const at = (A, Y) => axisAt(l, Y + 1.2).add(new THREE.Vector3(Math.sin(A) * H.out, 0, Math.cos(A) * H.out)).setY(Y), to = at(a, y);
    if (y < H.y && (y < l.a.y - 0.6 || this.cast(to.clone().setY(y + 0.3), DOWN, 0.35))) { this.letGo(); return null; } // the ground, or the pole's foot
    if (H.t >= 1 && !this.fits(to)) return at(H.a, H.y);
    H.a = a; H.y = y;
    return to;
  }

  /* ---------- on the feet ---------- */
  // Pressing crouch while walking at an edge: turn round, climb down and hang.
  dropDown(wish) {
    const h = this.h, p = h.pos;
    if (h.armsHurt >= 2 || wish.lengthSq() < 0.09 || (!h.machine && h.st.winded)) return false;
    const dir = wish.clone().normalize();
    for (let d = 0.1; d < 0.95; d += 0.1) {
      if (this.cast(p.clone().addScaledVector(dir, d).setY(p.y + 0.2), DOWN, CLIMB.REACH + 0.5)) continue;
      const e = this.holdAt(p.clone().addScaledVector(dir, d - 0.1), dir);
      return !!e && this.fits(this.hangAt(e)) && this.hold('ledge', CLIMB.UP_TIME * 0.6, { ...e, lower: true });
    }
    return false;
  }
  // The beam, bar or pipe underfoot, if there is a drop on both sides of it.
  beamUnder() {
    const p = this.h.pos;
    for (const l of this.holds) {
      if (l.kind !== 'bar' || Math.abs(l.a.y - l.b.y) > 0.1 || Math.abs(p.y - l.a.y - l.r) > 0.15) continue;
      const q = onLine(l, p.clone().setY(l.a.y), 0);
      if (Math.hypot(q.point.x - p.x, q.point.z - p.z) > CLIMB.BEAM_WIDE) continue;
      const side = rightOf(q.dir), low = (k) => !this.cast(q.point.clone().addScaledVector(side, k * 0.45).setY(l.a.y + l.r + 0.1), DOWN, 0.6);
      return low(1) && low(-1) ? { l, q, side } : null;
    }
    return null;
  }
  /* Balancing: kept over the middle and slowed while you go along the beam. Push sideways to step off.
     Sets h.vel and returns true when it did. */
  balance(wish) {
    const h = this.h, on = this.beamUnder();
    this.balancing = false;
    if (!on) return false;
    const { q, side } = on;
    if (Math.abs(wish.dot(side)) > 0.6 && Math.abs(wish.dot(q.dir)) < 0.6) return false;
    const pull = flat(q.point.clone().sub(h.pos)), v = q.dir.clone().multiplyScalar(wish.dot(q.dir) * CLIMB.BEAM_SPEED);
    pull.addScaledVector(q.dir, -pull.dot(q.dir));
    h.vel.set(v.x + pull.x * 6, 0, v.z + pull.z * 6);
    this.balancing = true;
    return true;
  }
  swingUnder() {
    const on = this.beamUnder();
    if (!on || this.h.armsHurt >= 2 || (!this.h.machine && this.h.st.winded)) return false;
    const q = onLine(on.l, this.h.pos);
    return this.holdPipe(on.l, q, 0.45);
  }

  /* Running at something low and thin: over it without stopping. Returns a mantle for human.js, or null when it
     is too high, too deep or shut in beyond (then the ordinary climb onto it applies). */
  vault(dir, speed) {
    const p = this.h.pos;
    if (speed < CLIMB.VAULT_SPEED) return null;
    const face = this.cast(p.clone().setY(p.y + 0.35), dir, 1.4);
    if (!face || face.normal.dot(dir) > -0.6) return null;
    const over = (d) => face.point.clone().addScaledVector(dir, d).setY(p.y + 1.6);
    const first = this.cast(over(0.05), DOWN, 1.6);
    if (!first || first.point.y - p.y < CLIMB.VAULT_LOW || first.point.y - p.y > CLIMB.VAULT_HIGH) return null;
    let top = first.point.y, deep = 0.05;
    for (; deep < CLIMB.VAULT_DEEP + 0.1; deep += 0.1) {
      const q = this.cast(over(deep), DOWN, 1.6);
      if (!q || q.point.y < p.y + CLIMB.VAULT_LOW - 0.1) break;
      top = Math.max(top, q.point.y);
    }
    if (deep > CLIMB.VAULT_DEEP || top - p.y > CLIMB.VAULT_HIGH) return null;
    const land = face.point.clone().addScaledVector(dir, deep + 0.4), ground = this.cast(land.clone().setY(p.y + 1.6), DOWN, 2.6);
    land.y = ground ? ground.point.y + 0.03 : top - 0.2; // a drop beyond: over the top, then fall
    const chest = p.clone().setY(top + 0.5);
    if (!this.fits(land) || this.cast(chest, dir, land.clone().sub(p).setY(0).length() + 0.3)) return null;
    const run = flat(land.clone().sub(p)).length();
    return { from: p.clone(), to: land, t: 0, dur: Math.max(0.25, run / speed), top, exit: dir.clone().multiplyScalar(speed) };
  }
}

// Where the body is on the way through a mantle: straight up and on, a climb from a hang, or a vault over the top.
export function mantlePath(m, k, out = new THREE.Vector3()) {
  if (m.climb) return climbPath(m.from, m.to, k, out);
  out.lerpVectors(m.from, m.to, k);
  if (m.top !== undefined) { const b = 1 - Math.abs(2 * k - 1); out.y += Math.max(0, m.top + 0.05 - (m.from.y + m.to.y) / 2) * Math.sin(b * Math.PI / 2); }
  else out.y = m.from.y + (m.to.y - m.from.y) * Math.min(1, k * 1.6) + Math.sin(k * Math.PI) * 0.15;
  return out;
}

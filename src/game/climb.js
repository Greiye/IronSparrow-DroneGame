/* Climbing with the hands: ledges (grab, hang, shimmy, climb up, leap to the next ledge, drop, drop to
   hang from above) and lamp posts. The "climbing" move set of Greiye/Parkour-Movement
   (climbing/ParkourMotor.Ledge.cs and .Swing.cs), rewritten for this game's controller and stamina.

   Ledges are found from the ward's colliders, so nothing is marked up. While h.hold is set this module moves
   the body and everything else in Human.update stands aside:
     { kind: 'ledge', state: 'grab'|'hang'|'climb'|'leap'|'lower', t (0..1), dur, from, to, edge, n, dist }
     { kind: 'pole', x, z, r, base, top, d (unit, axis to body), slide }
   n and d point away from the wall / post. The body faces against them; the view stays free.
   Hands tire on the game's own stamina: run out and they slip. */
import * as THREE from 'three';
import { R, phys, raycast, ownerOf, groups, GROUP } from '../core/physics.js';
import { STAMINA, spend } from './stamina.js';
import { sfx } from '../core/audio.js';

export const CLIMB = {
  HANG: 2,          // m, ledge height above the feet while hanging
  DIST: 0.4,          // m, body axis to the wall (the capsule is 0.3)
  REACH: 0.75,        // m, how far ahead a ledge can be caught
  WINDOW: 0.35,       // m, how far below full reach it can still be caught
  MAX_RISE: 1, MAX_FALL: 12, // m/s, vertical speed a grab works at
  GRAB_T: 0.16, CLIMB_T: 1.1, LOWER_T: 1, LEAP_T: 0.45, // s
  SHIMMY: 0.9,        // m/s
  LEAP: 1.6,          // m, to another ledge (what a person can do)
  OFF_OUT: 4.2, OFF_UP: 4.2, // m/s, pushing off a wall or post
  LOWER_MAX_V: 6,     // m/s, faster than this crouch at an edge does not lower you over it
  LOWER_REACH: 0.7,   // m, how near the edge has to be
  POLE_UP: 1.5, POLE_SLIDE: 4, POLE_SPIN: 1.6, POLE_REACH: 0.75, POLE_GAP: 0.36,
  COOLDOWN: 0.35,     // s after letting go before the hands catch again
};

// What hands can hold: built things that never move. Untagged colliders are drone-only fittings (lock-box
// masts, relays), so they stay out of a Falconer's reach.
const HOLDABLE = new Set(['static', 'building', 'bridge', 'wall', 'barricade', 'container', 'stairs', 'train', 'payphone', 'rubble']);
const STATIC = groups(0xffff, GROUP.STATIC);
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0), NO_ROT = { x: 0, y: 0, z: 0, w: 1 };
const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const holdable = (hit) => !!hit && HOLDABLE.has(hit.owner?.type);
const solid = (h) => ({ groups: STATIC, excludeBody: h.body, filter: (c) => !c.isSensor() });

// Room for the body with its feet at p? (stance sizes come from human.js)
function fits(h, p, S) {
  const shape = new R.Capsule(S.half, 0.28);
  return !phys.world.intersectionWithShape({ x: p.x, y: p.y + S.center + 0.03, z: p.z }, NO_ROT, shape, R.QueryFilterFlags.EXCLUDE_SENSORS, STATIC, undefined, h.body);
}

// The exact top edge near a point: the wall face just below it, then the flat top just behind that face.
function edgeAt(h, near, outward) {
  const n = outward.clone().setY(0).normalize(), o = solid(h);
  const face = raycast(near.clone().addScaledVector(n, 0.6).setY(near.y - 0.05), n.clone().negate(), 1.1, o);
  if (!holdable(face) || face.distance < 1e-3 || Math.abs(face.normal.y) > 0.3 || face.normal.dot(n) < 0.5) return null;
  const fn = face.normal.setY(0).normalize();
  const top = raycast(face.point.clone().addScaledVector(fn, -0.06).setY(face.point.y + 0.2), DOWN, 0.35, o);
  if (!holdable(top) || top.distance < 1e-3 || top.normal.y < 0.8) return null;
  return { edge: new THREE.Vector3(face.point.x, top.point.y, face.point.z), n: fn };
}
export const rightOf = (n) => new THREE.Vector3().crossVectors(UP, n).normalize(); // the climber's right, facing the wall

// An edge with room for both hands, shifted along if the point is too near its end.
function holdAt(h, near, outward) {
  const first = edgeAt(h, near, outward);
  if (!first) return null;
  const right = rightOf(first.n);
  for (const s of [0, 0.12, -0.12, 0.24, -0.24]) {
    const p = first.edge.clone().addScaledVector(right, s), e = edgeAt(h, p, first.n);
    if (e && edgeAt(h, p.clone().addScaledVector(right, 0.22), first.n) && edgeAt(h, p.clone().addScaledVector(right, -0.22), first.n)) return e;
  }
  return null;
}
const hangPos = (e) => e.edge.clone().addScaledVector(e.n, CLIMB.DIST).setY(e.edge.y - CLIMB.HANG);

function put(h, p) {
  h.body.setNextKinematicTranslation({ x: p.x, y: p.y + h.S.center, z: p.z });
  if (h.hold) h.hold.at = p.clone();
  h.pos.copy(p); h.vel.set(0, 0, 0); h.vy = 0; h.grounded = false; h.moved = 0;
}

function toLedge(h, state, e, dur) {
  const dist = h.hold?.dist || 0;
  h.hold = { kind: 'ledge', state, t: 0, dur, from: h.pos.clone(), to: hangPos(e), edge: e.edge, n: e.n, dist, prev: h.hold?.edge || null };
  h.slideT = 0; h.holdN = e.n;
}

export function letGo(h, out = null, vy = 0) {
  h.hold = null; h.holdCd = CLIMB.COOLDOWN;
  h.vel.set(0, 0, 0); if (out) h.vel.copy(out).setY(0);
  h.vy = vy; h.grounded = false;
}

// Falling or rising slowly with the stick toward a ledge at hand height: catch it.
function tryGrab(h, dir, dt) {
  const o = solid(h), drop = Math.max(0, -h.vy * dt), up = CLIMB.HANG + 0.2 + drop;
  // Look down onto ledge tops from above the hands, nearest first.
  for (let d = 0; d <= CLIMB.REACH + 0.01; d += 0.1) {
    const top = raycast(h.pos.clone().addScaledVector(dir, d).setY(h.pos.y + up), DOWN, CLIMB.WINDOW + 0.2 + drop, o);
    if (!holdable(top) || top.distance < 1e-3) continue;
    const e = holdAt(h, top.point, dir.clone().negate());
    if (!e || dir.dot(e.n) > -0.5) continue;
    const p = hangPos(e);
    if (!fits(h, p, h.stances.stand) || raycast(p.clone().setY(p.y + 0.1), DOWN, 0.3, o)) continue; // needs room to dangle
    toLedge(h, 'grab', e, CLIMB.GRAB_T);
    sfx.whoosh(0.5); sfx.land(0.25); h.vma.dip.kick(-0.4);
    return true;
  }
  return false;
}

// Crouch pressed while walking at an edge: turn round and climb down to hang from it.
function tryLower(h, dir) {
  if (h.slideT > 0 || Math.hypot(h.vel.x, h.vel.z) > CLIMB.LOWER_MAX_V) return false;
  const o = solid(h);
  for (let d = 0.1; d <= CLIMB.LOWER_REACH + 0.01; d += 0.1) {
    if (raycast(h.pos.clone().addScaledVector(dir, d).setY(h.pos.y + 0.2), DOWN, CLIMB.HANG + 0.5, o)) continue;
    const e = holdAt(h, h.pos.clone().addScaledVector(dir, d - 0.1), dir);
    if (!e || !fits(h, hangPos(e), h.stances.stand)) return false;
    h.setStance('stand');
    if (h.stance !== 'stand') return false;
    toLedge(h, 'lower', e, CLIMB.LOWER_T);
    sfx.whoosh(0.4);
    return true;
  }
  return false;
}

function tryClimbUp(h) {
  const H = h.hold, o = solid(h);
  for (const y of [0.3, 0.9]) if (raycast(H.edge.clone().addScaledVector(H.n, 0.1).setY(H.edge.y + y), H.n.clone().negate(), 0.7, o)) return false;
  const stand = H.edge.clone().addScaledVector(H.n, -0.35);
  // A flat top, or a parapet with a roof a step down behind it (you drop the rest).
  const floor = raycast(stand.clone().setY(stand.y + 0.3), DOWN, 2.5, o);
  if (!floor) return false;
  stand.y = (floor.point.y > H.edge.y - 0.2 ? floor.point.y : H.edge.y) + 0.02;
  const low = !fits(h, stand, h.stances.stand);
  if (low && !fits(h, stand, h.stances.crouch)) return false;
  spend(h.st, STAMINA.mantle);
  Object.assign(H, { state: 'climb', t: 0, dur: CLIMB.CLIMB_T, from: h.pos.clone(), to: stand, low });
  sfx.whoosh(0.7);
  return true;
}

// Best other ledge up, or sideways along the wall.
function tryLeap(h, dir) {
  const H = h.hold, up = dir.y > 0.5, reach = CLIMB.LEAP, right = rightOf(H.n), o = solid(h);
  let best = null, bestCost = Infinity;
  for (let s = -reach; s <= reach + 0.01; s += 0.2) {
    if (up ? Math.abs(s) > 0.65 : right.dot(dir) * s < 0.5) continue;
    for (const depth of [0.06, -0.12, 0.3]) { // ledges flush with, in front of and behind this one
      const from = H.edge.clone().addScaledVector(right, s).addScaledVector(H.n, -depth); from.y += reach + 0.1;
      const bottom = H.edge.y + (up ? 0.4 : -0.8);
      for (let i = 0; i < 6 && from.y > bottom; i++) { // stacked ledges: keep looking below each one found
        const top = raycast(from, DOWN, from.y - bottom, o);
        if (!top || top.distance < 1e-3) break;
        from.y = top.point.y - 0.02;
        const mv = top.point.clone().sub(H.edge), len = mv.length(), along = mv.dot(dir);
        const cost = len + 1.5 * mv.addScaledVector(dir, -along).length();
        if (len > reach || cost >= bestCost) continue;
        const e = holdAt(h, top.point, H.n);
        if (!e || (!up && sameLedge(h, e.edge))) continue;
        const p = hangPos(e), way = p.clone().sub(h.pos), L = way.length();
        if (!fits(h, p, h.stances.stand) || raycast(h.pos.clone().setY(h.pos.y + 1), way.normalize(), L, o)) continue;
        best = e; bestCost = cost;
      }
    }
  }
  if (!best || !spend(h.st, STAMINA.jump)) return false;
  toLedge(h, 'leap', best, CLIMB.LEAP_T);
  sfx.jump();
  return true;
}
// Reachable by shimmying, so not worth a leap.
function sameLedge(h, edge) {
  const H = h.hold, mv = edge.clone().sub(H.edge), n = Math.ceil(mv.length() / 0.2);
  if (Math.abs(mv.y) > 0.05) return false;
  for (let i = 1; i < n; i++) if (!edgeAt(h, H.edge.clone().addScaledVector(mv, i / n), H.n)) return false;
  return true;
}

function shimmy(h, dir, dt) {
  const H = h.hold, step = CLIMB.SHIMMY * (h.armsHurt ? 0.6 : 1) * dt;
  // The leading hand needs ledge too.
  if (!edgeAt(h, H.edge.clone().addScaledVector(dir, step + 0.22), H.n)) return;
  const e = edgeAt(h, H.edge.clone().addScaledVector(dir, step), H.n);
  if (!e || !fits(h, hangPos(e), h.stances.stand)) return;
  const was = Math.floor(H.dist / 0.4);
  H.edge = e.edge; H.n = h.holdN = e.n; H.dist += step * Math.sign(dir.dot(rightOf(e.n)));
  put(h, hangPos(e));
  if (Math.floor(H.dist / 0.4) !== was) sfx.ladder();
}

// Rise first, then move over the ledge (the climb clip had this same path taken out of it).
export function climbPath(from, to, t, out = new THREE.Vector3()) {
  const rise = smooth(clamp01(t / 0.6)), over = smooth(clamp01((t - 0.4) / 0.6));
  return out.set(from.x + (to.x - from.x) * over, from.y + (to.y - from.y) * rise, from.z + (to.z - from.z) * over);
}

function ledgeStep(h, dt, inp, wish) {
  const H = h.hold;
  if (H.state !== 'hang') {
    H.t = Math.min(1, H.t + dt / H.dur);
    const p = H.state === 'climb' ? climbPath(H.from, H.to, H.t)
      : H.state === 'lower' ? climbPath(H.to, H.from, 1 - H.t)
        : H.from.clone().lerp(H.to, smooth(H.t)).addScaledVector(H.n, H.state === 'leap' ? 0.12 * Math.sin(H.t * Math.PI) : 0);
    put(h, p);
    if (H.t < 1) return true;
    if (H.state === 'climb') {
      if (H.low) { h.setStance('crouch'); put(h, p); }
      const on = wish && wish.dot(H.n) < -0.3; // still pushing: come out of it already moving
      letGo(h, on ? H.n.clone().multiplyScalar(-2) : null);
      h.grounded = true;
    } else { H.state = 'hang'; H.t = 0; if (h.hold.prev) sfx.land(0.2); }
    return true;
  }
  if (!edgeAt(h, H.edge, H.n)) { letGo(h); return false; } // the wall came down
  if (inp.crouchPressed) { letGo(h); return false; }
  const right = rightOf(H.n), side = wish ? wish.dot(right) : 0, away = wish ? wish.dot(H.n) : 0;
  if (inp.jump) {
    if (away > 0.5) { spend(h.st, STAMINA.jump); letGo(h, wish.clone().multiplyScalar(CLIMB.OFF_OUT), CLIMB.OFF_UP); sfx.jump(); return false; }
    if (Math.abs(side) > 0.6) tryLeap(h, right.multiplyScalar(Math.sign(side)));
    else if (!tryClimbUp(h)) tryLeap(h, UP);
    put(h, h.pos.clone());
    return true;
  }
  if (Math.abs(side) > 0.5) shimmy(h, right.multiplyScalar(Math.sign(side)), dt);
  else put(h, hangPos(H));
  return true;
}

// A lamp post or traffic light close ahead, standing upright.
function findPole(h, dir) {
  const c = h.pos.clone().addScaledVector(dir, 0.35).setY(h.pos.y + 1.2);
  let best = null, bd = CLIMB.POLE_REACH;
  phys.world.intersectionsWithShape(c, NO_ROT, new R.Ball(0.6), (col) => {
    if (ownerOf(col)?.type !== 'pole') return true;
    const t = col.translation(), q = col.rotation(), hh = col.halfHeight();
    if (1 - 2 * (q.x * q.x + q.z * q.z) < 0.97 || !(hh > 1)) return true; // knocked over
    const dx = t.x - h.pos.x, dz = t.z - h.pos.z, d = Math.hypot(dx, dz);
    if (d > bd || d < 1e-3 || (dx * dir.x + dz * dir.z) / d < 0.75) return true;
    bd = d; best = { kind: 'pole', x: t.x, z: t.z, r: col.radius(), base: t.y - hh, top: t.y + hh, d: new THREE.Vector3(-dx / d, 0, -dz / d), slide: false };
    return true;
  }, R.QueryFilterFlags.EXCLUDE_SENSORS, STATIC, undefined, h.body);
  return best;
}
const polePos = (P, y) => new THREE.Vector3(P.x + P.d.x * (P.r + CLIMB.POLE_GAP), y, P.z + P.d.z * (P.r + CLIMB.POLE_GAP));

function grabPole(h, dir) {
  const P = findPole(h, dir);
  if (!P) return false;
  const y = Math.min(h.pos.y + (h.grounded ? 0.35 : 0), P.top - 1.7);
  if (y < P.base - 0.1 || !fits(h, polePos(P, y), h.stances.stand)) return false;
  h.setStance('stand');
  h.hold = P; h.holdN = P.d; h.slideT = 0;
  put(h, polePos(P, y));
  sfx.land(0.25);
  return true;
}

function poleStep(h, dt, inp, wish) {
  const P = h.hold;
  if (inp.jump) {
    // Leap where the stick points; with no stick (or straight at the post), where you look, else straight back.
    let out = wish && wish.dot(P.d) > -0.5 ? wish.clone() : h.flatForward.clone().setY(0).normalize();
    if (out.dot(P.d) < -0.5) out = P.d.clone();
    spend(h.st, STAMINA.jump); letGo(h, out.multiplyScalar(CLIMB.OFF_OUT), CLIMB.OFF_UP); sfx.jump();
    return false;
  }
  if (inp.crouchPressed) P.slide = true;
  if (inp.moveY > 0.2) P.slide = false;
  if (Math.abs(inp.moveX) > 0.3 && !P.slide) {
    // Your right, facing the post, is the way round that moves you right.
    const was = P.d.clone();
    P.d.applyAxisAngle(UP, Math.sign(inp.moveX) * CLIMB.POLE_SPIN * dt);
    if (!fits(h, polePos(P, h.pos.y), h.stances.stand)) P.d.copy(was);
  }
  const v = P.slide ? -CLIMB.POLE_SLIDE : Math.abs(inp.moveY) > 0.2 ? inp.moveY * CLIMB.POLE_UP : 0;
  const y = Math.min(h.pos.y + v * dt, P.top - 1.7), to = polePos(P, y);
  if (v < 0) {
    const hit = raycast(to.clone().setY(h.pos.y + 0.4), DOWN, 0.45 - v * dt, solid(h));
    if (hit || y < P.base) { if (hit) put(h, to.setY(hit.point.y + 0.02)); letGo(h); return false; }
  }
  if (Math.floor(y / 0.5) !== Math.floor(h.pos.y / 0.5) && !P.slide) sfx.ladder();
  if (P.slide && !((P.sfxT = (P.sfxT || 0) - dt) > 0)) { P.sfxT = 0.3; sfx.slide(); }
  put(h, v > 0 && !fits(h, to, h.stances.stand) ? polePos(P, h.pos.y) : to);
  return true;
}

/* One frame. wishV: the wanted world velocity (camera-relative stick). Returns true while the hands hold. */
export function climbStep(h, dt, inp, wishV, active) {
  h.holdCd = Math.max(0, (h.holdCd || 0) - dt);
  const wish = wishV.lengthSq() > 0.01 ? wishV.clone().setY(0).normalize() : null;
  if (!h.hold) {
    if (!active || !wish || h.holdCd > 0 || h.swimNow || h.armsHurt >= 2 || (h.st.winded && !h.machine)) return false;
    if (h.grounded) { if (!inp.crouchPressed || !tryLower(h, wish)) return false; }
    else if (h.vy > CLIMB.MAX_RISE || h.vy < -CLIMB.MAX_FALL || !(grabPole(h, wish) || tryGrab(h, wish, dt))) return false;
    return true;
  }
  if (!active || (h.hold.at && h.hold.at.distanceToSquared(h.pos) > 1)) { letGo(h); return false; } // flying the Sparrow, or moved elsewhere
  if (h.st.winded && !h.machine && h.hold.state !== 'climb') { letGo(h); h.game.hud?.toast?.('Your hands slip', 1200); return false; }
  return h.hold.kind === 'pole' ? poleStep(h, dt, inp, wish) : ledgeStep(h, dt, inp, wish);
}

// Jump pressed on the ground facing a post: take hold of it instead of jumping past.
export function jumpToPole(h, wishV) {
  if (!h.grounded || h.swimNow || h.holdCd > 0 || h.armsHurt >= 2 || (h.st.winded && !h.machine) || wishV.lengthSq() < 0.01) return false;
  return grabPole(h, wishV.clone().setY(0).normalize());
}

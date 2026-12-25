/* Body for the climbing moves (climb.js): baked clips (climbClips.js, from the parkour module's animation
   set) on the pivot skeleton, then two-bone IK that plants the hands on the real edge or post.
   Cosmetic, render-side. */
import * as THREE from 'three';
import { CLIPS } from './climbClips.js';
import { axisAt } from './climb.js';

// pose name (poses.js pickPose) -> clip
export const CLIP_POSES = { ledgeHang: 'hang', ledgeClimb: 'climb', ledgeLeap: 'leap', pole: 'pole' };
const N = 35, QUATS = [3, 7, 11, 15, 20, 25, 30]; // row layout: tools/bake-climb-clips.py
const POLE_LOOP = 1.53;   // m climbed per loop of the pole clip
const EASE = 16;          // 1/s, how fast one clip flows into the next
const HAND = 0.33;         // m, elbow to palm when the forearm has no mesh of its own to measure (KORI)

export function sampleClip(name, p, out = new Float64Array(N)) {
  const C = CLIPS[name], n = C.rows.length;
  const f = C.loop ? (((p % 1) + 1) % 1) * n : Math.min(1, Math.max(0, p)) * (n - 1);
  const i = Math.floor(f), a = C.rows[i % n], b = C.rows[C.loop ? (i + 1) % n : Math.min(n - 1, i + 1)];
  return blendRow(a, b, f - i, out);
}
function blendRow(a, b, k, out) {
  for (let i = 0; i < N; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  for (const q of QUATS) {
    let d = 0; for (let j = 0; j < 4; j++) d += a[q + j] * b[q + j];
    if (d < 0) for (let j = 0; j < 4; j++) out[q + j] = a[q + j] - (b[q + j] + a[q + j]) * k;
    const l = Math.hypot(out[q], out[q + 1], out[q + 2], out[q + 3]) || 1;
    for (let j = 0; j < 4; j++) out[q + j] /= l;
  }
  return out;
}

const _q = new THREE.Quaternion(), _row = new Float64Array(N);
/* Blend the clip for a.pose over the pose already set, by a.poseK. a.clipP: 0..1 through it (or loops);
   a.clipDt: seconds since the last call, so a change of clip flows instead of snapping. a.freeHand: the right hand holds the
   hand-bow, so that arm keeps its aim. */
export function applyClip(h, a) {
  const k = a.poseK || 0;
  sampleClip(CLIP_POSES[a.pose], a.clipP || 0, _row);
  if (!a._row) a._row = Float64Array.from(_row);
  else blendRow(a._row, _row, 1 - Math.exp(-EASE * (a.clipDt ?? 1)), a._row);
  const r = a._row;
  const turn = (j, i) => j.quaternion.slerp(_q.set(r[i], r[i + 1], r[i + 2], r[i + 3]), k);
  h.pelvis.position.x += r[0] * k; h.pelvis.position.z += r[2] * k;
  h.pelvis.position.y += (0.98 + r[1] - h.pelvis.position.y) * k;
  turn(h.pelvis, 3); turn(h.chest, 7);
  _q.set(r[11], r[12], r[13], r[14]); h.head.quaternion.slerp(_q, k * 0.6); // part of the look stays the player's
  for (const arm of h.arms) { if (a.freeHand && arm.side > 0) continue; const i = arm.side < 0 ? 15 : 25; turn(arm.sh, i); arm.el.rotation.set(arm.el.rotation.x + (r[i + 4] - arm.el.rotation.x) * k, 0, 0); }
  for (const l of h.legs) { const i = l.side < 0 ? 20 : 30; turn(l.hip, i); l.kn.rotation.set(l.kn.rotation.x + (r[i + 4] - l.kn.rotation.x) * k, 0, 0); }
}

// Clip and phase for what the hands are doing, or null (bars and pipes use poses.js). h: Human.
export function clipFor(h) {
  const H = h.climb.held, M = h.mantle;
  if (M?.climb) return ['ledgeClimb', M.t];
  if (H?.kind === 'pole') return ['pole', h.pos.y / POLE_LOOP];
  if (H?.kind !== 'ledge') return null;
  if (H.t < 1 && H.lower) return ['ledgeClimb', 1 - H.t];
  if (H.t < 1 && H.leap) return ['ledgeLeap', H.t];
  return ['ledgeHang', (h.anim.t || 0) / CLIPS.hang.dur];
}

const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
// Hand over hand: how far hand i (0, 1) is ahead of the body after u strides, in strides (-0.5..0.5).
export const handStep = (u, i) => { const f = u - Math.floor(u); return smooth(i ? f * 2 - 1 : f * 2) - f; };
const lifted = (u, i) => { const f = (u - Math.floor(u)) * 2 - i; return f > 0 && f < 1 ? Math.sin(f * Math.PI) : 0; };

const _t = [new THREE.Vector3(), new THREE.Vector3()], _r = new THREE.Vector3();
/* Where the palms go (world), left then right, and how firmly (0..1). h: Human, holding on or climbing up.
   out: { p: [v, v], k }; k is 0 when there is nothing to plant them on. */
export function handTargets(h, out) {
  const H = h.climb.held, M = h.mantle?.climb && h.mantle.edge ? h.mantle : null, bodyY = h.pos.y;
  out.p = _t; out.k = 0;
  if (H?.kind === 'pole') {
    const l = H.line, u = bodyY / 0.55, sx = Math.sin(H.a), sz = Math.cos(H.a);
    _r.set(sz, 0, -sx); // the climber's right
    for (let i = 0; i < 2; i++) {
      axisAt(l, bodyY + 1.7 + handStep(u, i) * 0.55, _t[i]).addScaledVector(_r, (i ? 1 : -1) * (l.r * 0.6 + 0.02));
      _t[i].x += sx * (l.r * 0.7 + 0.02); _t[i].z += sz * (l.r * 0.7 + 0.02);
    }
    out.k = smooth(H.t * 1.5);
    return out;
  }
  const L = M || (H?.kind === 'ledge' ? H : null);
  if (!L) return out;
  const n = L.normal, u = (L.dist || 0) / 0.36, leaping = H?.leap && H.t < 1;
  _r.set(n.z, 0, -n.x);
  // Mid-leap the hands let go of the old edge and reach for the new one.
  const e = leaping && H.t < 0.35 ? H.prev : L.edge;
  for (let i = 0; i < 2; i++) _t[i].copy(e).addScaledVector(_r, (i ? 0.19 : -0.19) + handStep(u, i) * 0.36).addScaledVector(n, -0.03).setY(e.y + 0.03 + lifted(u, i) * 0.06);
  if (M || (H.lower && H.t < 1)) out.k = 1 - smooth(((M ? M.t : 1 - H.t) - 0.6) / 0.2);
  else out.k = leaping ? 1 - Math.sin(smooth(H.t) * Math.PI) : H.leap || H.lower ? 1 : smooth(H.t * 1.5);
  return out;
}

// Elbow to palm. KORI is one skin, so hers is fixed; a made character's comes from the mesh.
function palmLen(arm) {
  if (arm.palm) return arm.palm;
  let low = 0;
  for (const o of arm.el.children) if (o.isMesh && !o.userData.weapon) { o.geometry.computeBoundingBox(); low = Math.min(low, o.geometry.boundingBox.min.y); }
  return (arm.palm = low < -0.5 ? 0.4 : low < -0.2 ? -low - 0.06 : HAND);
}

const LEAN = 0.25; // m, the most the body leans in to reach
const _pull = new THREE.Vector3(), _d = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4(), _iq = new THREE.Quaternion(), _iq2 = new THREE.Quaternion();
/* Reach: bend shoulder and elbow so each palm meets its target, by k. Call after poseHumanoid, with the
   root placed. The elbow keeps the side it was bent to, dropped a little, so it never flips. free: leave the right arm alone. */
export function plantHands(h, targets, k, free = false) {
  if (!(k > 0)) return;
  h.root.updateMatrixWorld(true);
  // Arms too short to reach (KORI's are): the body leans in and up by what is missing.
  let short = 0; _pull.set(0, 0, 0);
  for (const arm of h.arms) {
    if (free && arm.side > 0) continue;
    _d.copy(targets[arm.side < 0 ? 0 : 1]).sub(arm.sh.getWorldPosition(_y));
    short = Math.max(short, _d.length() - palmLen(arm) + arm.el.position.y + 0.01); _pull.add(_d);
  }
  if (short > 0) {
    _pull.setLength(Math.min(short, LEAN) * k).applyQuaternion(h.root.getWorldQuaternion(_iq).invert());
    h.pelvis.position.add(_pull); h.root.updateMatrixWorld(true);
  }
  for (const arm of h.arms) {
    if (free && arm.side > 0) continue;
    const t = targets[arm.side < 0 ? 0 : 1], U = -arm.el.position.y, F = palmLen(arm);
    _d.copy(t); h.chest.worldToLocal(_d).sub(arm.sh.position);
    const len = Math.min(U + F - 0.005, Math.max(Math.abs(U - F) + 0.01, _d.length()));
    _d.normalize();
    // Elbow angle, and the angle at the shoulder between the upper arm and the line to the hand.
    const el = Math.PI - Math.acos(clamp((U * U + F * F - len * len) / (2 * U * F)));
    const at = Math.acos(clamp((U * U + len * len - F * F) / (2 * U * len)));
    // Bend plane: elbows point down and a little out.
    _z.set(arm.side * 0.5, -1, 0.15); _z.addScaledVector(_d, -_z.dot(_d)).normalize();
    _y.copy(_d).multiplyScalar(Math.cos(at)).addScaledVector(_z, Math.sin(at)); // upper arm direction
    _x.crossVectors(_y, _d).normalize(); _y.negate();
    _z.crossVectors(_x, _y);
    _iq.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    arm.sh.quaternion.slerp(_iq, k);
    arm.el.quaternion.slerp(_iq2.setFromAxisAngle(_x.set(1, 0, 0), el), k);
  }
}
const clamp = (x) => Math.max(-1, Math.min(1, x));

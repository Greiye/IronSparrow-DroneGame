/* One operator camera, two anchors. The first-person anchor is the eye (Human.applyCamera sets that
   pose: recoil, wobble, body-feel lean). The over-the-shoulder anchor hangs off the eye on a spring arm.
   A view toggle doesn't cut: `t` eases from one anchor to the other, and position, FOV and the
   first-person-only touches (bodycam chest rig, viewmodel) all ride on it.

   Pure math, no renderer and no physics: main.js does the sphere cast and hands the hit length in.
   Render side only. Nothing here may feed the sim (replays), and nothing here calls Math.random. */

export const CAM_RIG = {
  BLEND_T: 0.22,       // s, FP <-> OTS, smoothstepped
  OTS_BACK: 2.6,       // m behind the eye, along the look
  OTS_RIGHT: 0.78,     // m to the shoulder side
  OTS_UP: 0.18,        // m above the eye
  ADS_BACK: 1.2,       // aiming pulls in by this much...
  ADS_RIGHT: 0.2,      // ...tucks toward the head...
  ADS_UP: 0.08,        // ...and drops
  PROBE_R: 0.2,        // m, sphere cast radius: the lens never gets inside a wall
  ARM_MIN: 0.3,        // m, shortest the arm gets
  ARM_PAD: 0.05,       // m left between the probe and what it hit
  ARM_OUT_RATE: 4,     // 1/s, how fast the arm grows back after a squeeze (pull-in is instant)
  FOV_FP: 75, FOV_BODYCAM: 108, FOV_OTS: 75, FOV_ADS: 45,
  VIS_SWAP_T: 0.4,     // t past this: the body is drawn and the viewmodel is gone
  VM_DROP: 0.35,       // m the viewmodel sinks out of view on the way to OTS
  TUCK_DIST: 0.7,      // m: a wall this close in front tucks the first-person gun
  BLOCK_WARN: 1.5,     // m: shot from the gun stops this far short of the crosshair point -> blocked mark
  AIM_RANGE: 400,      // m, crosshair ray when the weapon has none
};

// Layer the operator's own body sits on in first person: the sun's shadow camera renders it, the
// eye doesn't, so you keep your shadow without seeing inside your own head.
export const SHADOW_ONLY_LAYER = 3;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth01 = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };

export function freshRig(ots) { return { lin: ots ? 1 : 0, t: ots ? 1 : 0, arm: -1 }; }

// Ease the blend toward the wanted view; returns the eased t (0 FP, 1 OTS).
export function stepBlend(rig, ots, dt) {
  const step = dt / CAM_RIG.BLEND_T;
  rig.lin = ots ? Math.min(1, rig.lin + step) : Math.max(0, rig.lin - step);
  rig.t = smooth01(rig.lin);
  return rig.t;
}

/* Shoulder offset from the eye, in world space, for look (fx, fy, fz unit), yaw, ADS 0..1 and the
   shoulder side k (-1 left .. 1 right). Writes into `out` ({x,y,z}); returns its length. */
export function otsOffset(fx, fy, fz, yaw, ads, k, out) {
  const back = CAM_RIG.OTS_BACK - ads * CAM_RIG.ADS_BACK;
  const right = (CAM_RIG.OTS_RIGHT - ads * CAM_RIG.ADS_RIGHT) * k;
  const up = CAM_RIG.OTS_UP - ads * CAM_RIG.ADS_UP;
  out.x = -fx * back + Math.cos(yaw) * right;
  out.y = -fy * back + up;
  out.z = -fz * back - Math.sin(yaw) * right;
  return Math.hypot(out.x, out.y, out.z);
}

/* Spring arm. want: full arm length; free: how far the probe got (want when nothing hit).
   Shrinks at once (never show the inside of a wall), grows back gently (no breathing past posts). */
export function stepArm(rig, want, free, dt) {
  const room = Math.max(CAM_RIG.ARM_MIN, Math.min(want, free - CAM_RIG.ARM_PAD));
  if (rig.arm < 0 || room < rig.arm) rig.arm = room;
  else rig.arm += (room - rig.arm) * (1 - Math.exp(-CAM_RIG.ARM_OUT_RATE * dt));
  return rig.arm;
}

// FOV for the blend: FP base (bodycam or plain) to OTS, both narrowing to the ADS FOV.
export function blendFov(t, ads, bodycam, slate) {
  const fp = bodycam ? CAM_RIG.FOV_BODYCAM : CAM_RIG.FOV_FP;
  const base = fp + (CAM_RIG.FOV_OTS - fp) * t;
  return slate ? CAM_RIG.FOV_FP : base - (base - CAM_RIG.FOV_ADS) * ads; // raising the slate is not a scope
}

// First person or not, for everything that switches rather than blends (body, viewmodel, free aim).
export const isFirstPerson = (t) => t < CAM_RIG.VIS_SWAP_T;
// How far the viewmodel has sunk out of view (0 in full FP, VM_DROP at the swap point).
export const vmDrop = (t) => CAM_RIG.VM_DROP * clamp01(t / CAM_RIG.VIS_SWAP_T);

/* Body poses for moves that had none: prone crawl, slide, vault/mantle, ladder climb, rope hang, jump and
   fall. Written in code on the pivot skeleton (no clips): each pose sets joint angles from the move's own
   clock and is blended over the base walk/crouch/aim pose by a.poseK (0..1), so switching never snaps.

   Joint signs (figures face -z): hip.x + swings the thigh forward, knee.x - folds the shin back,
   shoulder.x + raises the arm forward (1.45 = level aim, ~3 = straight overhead), elbow.x + bends,
   pelvis/chest.x - pitch forward, head.x + looks down. shoulder.z * side + swings an arm out.

   Called at the end of poseHumanoid, before the held gun is levelled. Pure maths on the joints:
   deterministic, cosmetic, render-side. */

import { CLIP_POSES, applyClip } from './climbPose.js';

export const POSE = {
  BLEND: 8, // 1/s: how fast poseK eases toward 1 (and back to 0 on the way out)
  AIR_DELAY: 0.15, // s airborne before the jump/fall pose starts (steps and kerbs don't trigger it)
};

const lerp = (a, b, k) => a + (b - a) * k;

// Ease poseK toward the wanted pose; a change of pose first eases out, then switches.
// st: { pose, k }. want: pose name or null. Returns st.
export function stepPose(st, want, dt) {
  const r = POSE.BLEND * dt;
  if (CLIP_POSES[want] && CLIP_POSES[st.pose]) st.pose = want; // one climbing clip flows into the next by itself
  if (st.pose === want) st.k = Math.min(1, st.k + r);
  else { st.k = Math.max(0, st.k - r * 1.5); if (st.k <= 0) { st.pose = want; st.k = want ? Math.min(1, r) : 0; } }
  return st;
}

// What pose an operator's state calls for. s: { stance, moving, slide, mantle, climbing, rope, hold, airT, vy, swim }.
// hold: the climbing clip's pose name (climbPose.js clipFor) while the hands are on a ledge or post.
export function pickPose(s) {
  if (s.hold) return s.hold;
  if (s.rope) return 'hang';
  if (s.mantle) return 'mantle';
  if (s.climbing) return 'ladder';
  if (s.slide) return 'slide';
  if (s.stance === 'prone') return 'prone';
  if (!s.swim && s.airT > POSE.AIR_DELAY) return s.vy > 0 ? 'jump' : 'fall';
  return null;
}

// Per pose: the target angles, from t (the move's clock) and its phase. Unlisted joints keep the base pose.
// Each entry: { hips: [[x], [x]] by leg (side < 0 first), knees, sh: [[x, z]] by arm, el, pelvisY, pelvisX, chestX, headX, root }
const POSES = {
  // Commando crawl: elbows and knees, opposite limbs together, head up to see ahead. The root is tipped
  // flat by the caller; angles here are in the lying body's own frame.
  prone(a) {
    const c = Math.sin(a.phase || 0) * Math.min(1, (a.move || 0) * 2);
    return {
      hips: [0.35 + 0.45 * Math.max(0, c), 0.35 + 0.45 * Math.max(0, -c)],
      hipZ: [-0.35 - 0.2 * Math.max(0, c), 0.35 + 0.2 * Math.max(0, -c)],
      knees: [-0.5 - 0.9 * Math.max(0, c), -0.5 - 0.9 * Math.max(0, -c)],
      sh: [[2.65 + 0.3 * c, 0.25], [2.65 - 0.3 * c, 0.25]],
      el: [0.9 - 0.4 * c, 0.9 + 0.4 * c],
      chestX: 0.1, headX: -1.05, pelvisY: 0.98,
    };
  },
  // Feet first: lead leg out straight, the other folded under, leaning back, free hand trailing.
  slide() {
    return {
      hips: [0.35, 1.35], knees: [-1.75, -0.12],
      sh: [[-0.5, 0.45], null], el: [0.25, null],
      pelvisY: 0.42, pelvisX: 0.3, chestX: 0.2, headX: -0.3,
    };
  },
  // Hands planted on the ledge, knees tucked up, then pressing over.
  mantle(a) {
    const p = Math.min(1, a.mantleT || 0), up = Math.sin(p * Math.PI);
    return {
      hips: [1.25 * up + 0.2, 0.9 * up + 0.1], knees: [-1.7 * up - 0.2, -1.3 * up - 0.2],
      sh: [[lerp(2.5, 0.6, p), 0.15], [lerp(2.5, 0.6, p), 0.15]], el: [lerp(0.3, 1.4, p), lerp(0.3, 1.4, p)],
      chestX: -0.55 * up, headX: 0.3 * up,
    };
  },
  // Hand over hand, opposite foot with each hand, body close to the rungs.
  ladder(a) {
    const c = Math.sin(a.climbPh || 0);
    return {
      hips: [0.55 + 0.4 * c, 0.55 - 0.4 * c], knees: [-1.0 - 0.6 * c, -1.0 + 0.6 * c],
      sh: [[2.55 - 0.45 * c, 0.1], [2.55 + 0.45 * c, 0.1]], el: [0.7 + 0.45 * c, 0.7 - 0.45 * c],
      chestX: 0.05, headX: -0.35,
    };
  },
  // Both hands on the line overhead, legs hanging and swaying a little.
  hang(a) {
    const s = Math.sin((a.t || 0) * 2.2) * 0.12;
    return { hips: [0.25 + s, 0.15 - s], knees: [-0.45, -0.3], sh: [[3.0, 0.08], [3.0, 0.08]], el: [0.15, 0.15], chestX: 0.05, headX: -0.4 };
  },
  // Rising: one knee drives up, the other trails; arms lift a little for balance.
  jump() {
    return { hips: [0.95, 0.15], knees: [-1.3, -0.55], sh: [null, [0.7, 0.55]], el: [null, 0.6], chestX: -0.1 };
  },
  // Dropping: legs reach down and apart, knees soft for the landing, arms out.
  fall() {
    return { hips: [0.35, -0.05], hipZ: [-0.12, 0.12], knees: [-0.45, -0.25], sh: [null, [0.9, 0.9]], el: [null, 0.3], chestX: 0.05, headX: 0.35 };
  },
};

// Blend a.pose over the base pose by a.poseK. h: the humanoid; a: the anim record.
export function applyPose(h, a) {
  if (CLIP_POSES[a.pose]) return applyClip(h, a);
  a._row = null;
  const k = a.poseK || 0, fn = POSES[a.pose];
  if (!fn || k <= 0) return;
  const P = fn(a);
  const legs = [...h.legs].sort((p, q) => p.side - q.side), arms = [...h.arms].sort((p, q) => p.side - q.side);
  legs.forEach((l, i) => {
    if (P.hips?.[i] != null) l.hip.rotation.x = lerp(l.hip.rotation.x, P.hips[i], k);
    if (P.hipZ?.[i] != null) l.hip.rotation.z = lerp(l.hip.rotation.z, P.hipZ[i], k);
    if (P.knees?.[i] != null) l.kn.rotation.x = lerp(l.kn.rotation.x, P.knees[i], k);
  });
  // An arm holding the gun stays on it while aiming is the point of the move (prone keeps both on it).
  arms.forEach((arm, i) => {
    const s = P.sh?.[i];
    if (s) { arm.sh.rotation.x = lerp(arm.sh.rotation.x, s[0], k); arm.sh.rotation.z = lerp(arm.sh.rotation.z, s[1] * arm.side, k); }
    if (P.el?.[i] != null) arm.el.rotation.x = lerp(arm.el.rotation.x, P.el[i], k);
  });
  if (P.pelvisY != null) h.pelvis.position.y = lerp(h.pelvis.position.y, P.pelvisY, k);
  if (P.pelvisX != null) h.pelvis.rotation.x = lerp(h.pelvis.rotation.x, P.pelvisX, k);
  if (P.chestX != null) h.chest.rotation.x = lerp(h.chest.rotation.x, P.chestX, k);
  if (P.headX != null) h.head.rotation.x = lerp(h.head.rotation.x, P.headX, k);
}

export const POSE_NAMES = Object.keys(POSES);

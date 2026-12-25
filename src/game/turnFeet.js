/* Turning on the spot: the feet stay planted while the view goes round, then step round after it. Gives
   the hip twist against the chest and a stepping phase for poseHumanoid. Pure and cosmetic. */
export const TURN = {
  MAX: 0.85,      // rad the hips trail the view before the feet step
  MAX_AIM: 0.4,   // the same while aiming down sights
  TIME: 0.36,     // s to step round
  CATCH: 14,      // 1/s, how fast the hips line up once you move off
};
const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
export const freshTurn = () => ({ yaw: null, t: 0, from: 0, twist: 0, step: 0 });

// still: standing on the ground, not moving or posed. Returns s with twist (rad) and step (0..2π while stepping).
export function turnFeet(s, dt, yaw, still, ads = 0) {
  if (s.yaw === null || !(dt > 0)) { if (s.yaw === null) s.yaw = yaw; return s; }
  let off = wrap(s.yaw - yaw);
  if (!still) { off *= Math.exp(-TURN.CATCH * dt); s.t = 0; }
  else {
    const max = TURN.MAX + (TURN.MAX_AIM - TURN.MAX) * ads;
    if (s.t <= 0 && Math.abs(off) > max) { s.t = 1e-6; s.from = off; }
    if (s.t > 0) {
      s.t += dt / TURN.TIME;
      const k = Math.min(1, s.t);
      off = s.from * (1 - k * k * (3 - 2 * k));
      if (s.t >= 1) s.t = 0;
    }
    off = Math.max(-max * 1.15, Math.min(max * 1.15, off)); // a fast spin drags the feet along
  }
  s.yaw = yaw + off; s.twist = off; s.step = s.t > 0 ? s.t * 2 * Math.PI : 0;
  return s;
}

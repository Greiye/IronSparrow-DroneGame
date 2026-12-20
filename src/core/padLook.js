/* Gamepad right-stick look: radial deadzone, response curve and a turn boost at full tilt.
   Playtest, Dec 2026: the pad felt laggy next to touch. Part of that was the stick itself: a fixed
   2.6 rad/s linear turn with no acceleration, so a 180 took over a second while a finger drag is 1:1.
   This keeps small deflections fine (curve) and lets a held full push speed up (boost), like console
   shooters do. Pure: no DOM, so it is unit tested.

   opts: { speed (rad/s at full tilt, before boost), deadzone (0–0.4), curve ('linear' | 'curved'),
           boost (bool) }
   state: { t } seconds the stick has been held near full tilt (kept between calls). */

export const PAD_LOOK = { speed: 3.2, deadzone: 0.12, curve: 'curved', boost: true };
const BOOST_MAX = 0.8;   // +80% turn speed on yaw at full boost
const BOOST_RAMP = 0.35; // seconds from full tilt to full boost
const BOOST_EDGE = 0.92; // stick magnitude that counts as full tilt

// Raw stick axes -> { x, y } in -1..1 after a radial deadzone (scaled so it starts from 0 at the edge).
export function radialDeadzone(x, y, dz) {
  const m = Math.hypot(x, y);
  if (m <= dz || m === 0) return { x: 0, y: 0, m: 0 };
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return { x: x * k, y: y * k, m: Math.min(1, (m - dz) / (1 - dz)) };
}

// One poll's look delta in radians: { x, y }. dt in seconds.
export function padLook(rx, ry, dt, state, opts = PAD_LOOK) {
  const o = { ...PAD_LOOK, ...opts };
  const d = radialDeadzone(rx, ry, o.deadzone);
  if (!d.m) { state.t = 0; return { x: 0, y: 0 }; }
  // Curve on the magnitude, direction kept: exponent 1.8 gives fine aim near centre.
  const shaped = o.curve === 'linear' ? d.m : d.m ** 1.8;
  const k = shaped / d.m;
  let x = d.x * k, y = d.y * k;
  // Turn boost: a push held at the edge ramps yaw (not pitch) up over BOOST_RAMP.
  if (o.boost && d.m >= BOOST_EDGE) state.t = Math.min(BOOST_RAMP, (state.t || 0) + dt);
  else state.t = 0;
  const boost = 1 + BOOST_MAX * ((state.t || 0) / BOOST_RAMP);
  x *= boost;
  return { x: x * o.speed * dt, y: y * o.speed * dt };
}

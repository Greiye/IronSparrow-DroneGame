/* Drawn motion between AI ticks. The machines' AI runs on fixed 30 Hz steps, and to save CPU each
   machine only updates every 2nd step near a target (15 Hz) or every 6th far away (5 Hz). Movement,
   facing and stride advance on those updates only, so drawing the raw position makes machines hitch.

   Instead the renderer draws each machine sliding from where it was drawn when its last update ran
   to where that update put it, over the time the update covered (one update of lag). Render only:
   the AI, physics and replays still read the machine's true position, and nothing here touches
   Math.random or a clock (the renderer feeds frame time in).

   A draw state: { x, y, z, yaw, phase } = where it was drawn at the last update, span = sim seconds
   that update covered, t = render seconds since. */

const SNAP2 = 5 * 5; // further than this from the drawn spot (respawn, teleport, tether yank): jump, don't slide
const TAU = Math.PI * 2;
const wrap = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI; // to -PI..PI

export const freshDraw = () => ({ x: 0, y: 0, z: 0, yaw: 0, phase: 0, span: 0, t: 0, live: false });

/** 0..1: how far the drawn pose is from the last update's start to its end. */
export const drawAlpha = (d) => (!d.live || d.span <= 0 ? 1 : Math.min(1, d.t / d.span));

/** Called just before a machine's AI update, with its true pose now: remembers where it is drawn. */
export function drawBegin(d, pos, yaw, phase) {
  if (d.live) {
    const k = drawAlpha(d);
    const x = d.x + (pos.x - d.x) * k, y = d.y + (pos.y - d.y) * k, z = d.z + (pos.z - d.z) * k;
    d.x = x; d.y = y; d.z = z;
    d.yaw = d.yaw + wrap(yaw - d.yaw) * k;
    d.phase = d.phase + (phase - d.phase) * k;
  } else { d.x = pos.x; d.y = pos.y; d.z = pos.z; d.yaw = yaw; d.phase = phase; }
}

/** Called just after the update: span = the sim seconds it covered. pos/yaw/phase are the new true pose. */
export function drawEnd(d, span, pos, yaw, phase) {
  d.span = span; d.t = 0; d.live = true;
  if ((pos.x - d.x) ** 2 + (pos.y - d.y) ** 2 + (pos.z - d.z) ** 2 > SNAP2) { d.x = pos.x; d.y = pos.y; d.z = pos.z; d.yaw = yaw; d.phase = phase; }
}

/** Once per rendered frame. */
export function drawAdvance(d, dt) { if (d.live) d.t += dt; }

/** The drawn position, toward the true one (pos). Writes out ({ set(x, y, z) } or a plain object). */
export function drawPos(d, pos, out) {
  const k = drawAlpha(d);
  const x = d.live ? d.x + (pos.x - d.x) * k : pos.x, y = d.live ? d.y + (pos.y - d.y) * k : pos.y, z = d.live ? d.z + (pos.z - d.z) * k : pos.z;
  if (out.set) out.set(x, y, z); else { out.x = x; out.y = y; out.z = z; }
  return out;
}

export const drawYaw = (d, yaw) => (d.live ? d.yaw + wrap(yaw - d.yaw) * drawAlpha(d) : yaw);
export const drawPhase = (d, phase) => (d.live ? d.phase + (phase - d.phase) * drawAlpha(d) : phase);

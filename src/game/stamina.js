/* Heavy movement: stamina, weight and breathing. Pure, so the rules can be tested.
   Sprinting and jumping spend stamina; weight lowers how much you have and how fast it comes back,
   and makes you slower to get going and to stop. Run yourself out and you're winded: no sprint and no
   jump until you've got some back, and your sights sway with each breath. */
import { COMFORT_KG } from './loadout.js';

export const STAMINA = {
  max: 100,
  sprint: 14, // per second
  jump: 12, // each
  mantle: 8, // each
  climb: 5, // per second on a ladder or rope
  hang: 8, // per second hanging by the hands (climb.js): about 12 s from full with a light kit
  regen: 16, // per second standing still
  regenMove: 10, // per second walking
  delay: 0.9, // seconds after spending before it comes back
  winded: 0, // at or below: winded
  recover: 30, // winded until back to this
};

const over = (kg) => Math.max(0, kg - COMFORT_KG);

// How much stamina you have to spend: a light kit has it all, 25 kg over comfort about 60%.
export const maxStamina = (kg) => STAMINA.max * Math.max(0.55, 1 - over(kg) * 0.016);

// How fast it comes back: weight slows it (never below 45%).
export const regenK = (kg) => Math.max(0.45, 1 - over(kg) * 0.022);

/* Ground acceleration (the old fixed 12/s): weight makes you slow to get going and to stop.
   Air control is unchanged. */
export const groundAccel = (kg) => 12 * Math.max(0.45, 1 - over(kg) * 0.028);

export function freshStamina(kg = COMFORT_KG) {
  const m = maxStamina(kg);
  return { v: m, max: m, winded: false, rest: 0 };
}

// Spend a lump (a jump, a mantle). Returns false when you can't (winded).
export function spend(st, amount) {
  if (st.winded) return false;
  st.v = Math.max(0, st.v - amount);
  st.rest = STAMINA.delay;
  if (st.v <= STAMINA.winded) st.winded = true;
  return true;
}

/* One tick. sprinting, climbing, hanging: spending; moving: walking (slower regen); kg: what you carry.
   Mutates st; returns it. */
export function tickStamina(st, dt, { sprinting = false, climbing = false, hanging = false, moving = false, kg = COMFORT_KG } = {}) {
  st.max = maxStamina(kg);
  const drain = (sprinting ? STAMINA.sprint : 0) + (climbing ? STAMINA.climb : 0) + (hanging ? STAMINA.hang : 0);
  if (drain > 0) {
    st.v = Math.max(0, st.v - drain * dt * (1 + over(kg) * 0.012));
    st.rest = STAMINA.delay;
    if (st.v <= STAMINA.winded) st.winded = true;
  } else if (st.rest > 0) st.rest = Math.max(0, st.rest - dt);
  else st.v = Math.min(st.max, st.v + (moving ? STAMINA.regenMove : STAMINA.regen) * regenK(kg) * dt);
  if (st.v > st.max) st.v = st.max;
  if (st.winded && st.v >= STAMINA.recover) st.winded = false;
  return st;
}

export const canSprint = (st) => !st.winded && st.v > 1;
export const canJump = (st) => !st.winded && st.v >= STAMINA.jump * 0.5;

/* Breathing: how hard (0 rested .. 1 spent) and how fast (breaths a second). */
export function breathing(st) {
  const tired = st.winded ? 1 : Math.max(0, 1 - st.v / Math.max(1, st.max)) ** 1.5;
  return { tired, rate: 0.25 + 0.6 * tired };
}

/* Sight sway from breathing, in degrees: the amplitude of a slow figure-eight. Down the sights it is
   small when rested and grows as you tire; from the hip the spread covers it. Prone and crouch steady
   you; weight adds a little. */
export function swayDeg(st, { ads = 1, stance = 'stand', kg = COMFORT_KG } = {}) {
  const { tired } = breathing(st);
  const base = 0.12 + 1.1 * tired;
  return base * ads * { stand: 1, crouch: 0.7, prone: 0.4 }[stance] * (1 + over(kg) * 0.01);
}

// Sway offset at time t (seconds): { yaw, pitch } in degrees, a figure-eight at the breath rate.
export function swayAt(st, t, opts) {
  const a = swayDeg(st, opts), { rate } = breathing(st), w = 2 * Math.PI * rate;
  return { yaw: a * 0.6 * Math.sin(w * t), pitch: a * Math.sin(2 * w * t) * 0.5 + a * 0.5 * Math.sin(w * t) };
}

/* How far machines hear your steps (metres), from the old stepNoise: weight makes each step louder
   (about +2.5% a kilo over comfort, at most +50%). */
export function stepNoiseR(speed, stance, sprint, kg = COMFORT_KG) {
  const base = sprint ? 24 : speed < 0.5 ? 0 : stance === 'prone' ? 1.5 : stance === 'crouch' ? 5 : 10;
  return base * Math.min(1.5, 1 + over(kg) * 0.025);
}

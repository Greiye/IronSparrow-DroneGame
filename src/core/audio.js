/* Tiny synthesized sound effects (no audio files).
   World-space sounds go through the browser's built-in HRTF PannerNode, so direction reads front and
   back and above and below on headphones, and through a lowpass when walls stand between (an
   occlusion probe that main.js sets to a physics raycast). Levels and wall numbers: audiomath.js. */
import { falloff, airLp, occlusion, audible, earFrame, STEP_KIND, TELLS } from './audiomath.js';
let ctx = null, master = null, noiseBuf = null, uwf = null, uwOn = false;
let motor = null;
// Settings → Audio: volume (0–1.5, 1 = the original mix) and muting while the page is in the background.
let volume = 1, bgMuted = false;
export function setVolume(v) {
  volume = Math.max(0, Math.min(1.5, +v || 0));
  if (master) master.gain.setTargetAtTime(0.5 * volume * (bgMuted ? 0 : 1), ctx.currentTime, 0.03);
}
export function setBackgroundMute(on) {
  bgMuted = !!on;
  if (master) master.gain.setTargetAtTime(0.5 * volume * (bgMuted ? 0 : 1), ctx.currentTime, 0.05);
}

/** The game's whole mix, for clips (src/ui/clip.js); null before the first click. */
export const audioTap = () => (ctx ? { ctx, node: uwf } : null);

export function initAudio() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume().catch(() => {}); return; }
  // iPhone: play through the ring / silent switch like a game, not like a ringtone (Safari 16.4+).
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch (e) { return; }
  master = ctx.createGain();
  master.gain.value = 0.5 * volume * (bgMuted ? 0 : 1);
  // Everything passes a lowpass that closes when the listener is under the water.
  uwf = ctx.createBiquadFilter(); uwf.type = 'lowpass'; uwf.frequency.value = 20000; uwf.Q.value = 0.7;
  master.connect(uwf); uwf.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

// Underwater: muffle everything (a smooth sweep, so diving sounds like going under).
export function setUnderwater(on) {
  if (!uwf || on === uwOn) return;
  uwOn = on;
  uwf.frequency.cancelScheduledValues(ctx.currentTime);
  uwf.frequency.setTargetAtTime(on ? 520 : 20000, ctx.currentTime, on ? 0.06 : 0.12);
}

// Listener for positional one-shots: the active camera (set once from main).
let ear = null;
export function setListener(cam) { ear = cam; }
// Occlusion probe: (from, to, d) → walls between (0, 1, 2). A few probes per frame at most.
let occlude = null, probes = 0;
const PROBES_PER_FRAME = 12;
export function setOcclusion(fn) { occlude = fn; }
// Once a frame: move the Web Audio listener to the camera, and refill the probe budget.
export function updateListener() {
  probes = 0;
  if (!ctx || !ear) return;
  const { pos, fwd, up } = earFrame(ear.matrixWorld.elements), L = ctx.listener;
  if (L.positionX) {
    L.positionX.value = pos[0]; L.positionY.value = pos[1]; L.positionZ.value = pos[2];
    L.forwardX.value = fwd[0]; L.forwardY.value = fwd[1]; L.forwardZ.value = fwd[2];
    L.upX.value = up[0]; L.upY.value = up[1]; L.upZ.value = up[2];
  } else { L.setPosition(...pos); L.setOrientation(...fwd, ...up); }
}
const SILENT = { k: 0, lp: 1, pan: 0, d: Infinity, out: null, walls: 0 };
/* Where a world-space sound goes: level (falloff × walls), air absorption, and the node to play into
   (lowpass for walls → HRTF panner → master). range: beyond it (scaled down by walls) nothing plays. */
function spatial(pos, range = Infinity) {
  if (!pos || !ear || !ctx) return { k: 1, lp: 1, pan: 0, d: 0, out: null, walls: 0 };
  const e = ear.matrixWorld.elements, dx = pos.x - e[12], dy = pos.y - e[13], dz = pos.z - e[14];
  const d = Math.hypot(dx, dy, dz);
  if (d > range) return SILENT;
  let walls = 0;
  if (occlude && d > 2 && probes < PROBES_PER_FRAME) { probes++; walls = occlude({ x: e[12], y: e[13], z: e[14] }, { x: pos.x, y: pos.y + 0.5, z: pos.z }, d) || 0; } // lifted: a footfall sits on the ground itself
  if (!audible(d, range, walls)) return SILENT;
  const oc = occlusion(walls);
  let out = null;
  if (d > 0.5 && ctx.createPanner) {
    const p = ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'linear'; p.rolloffFactor = 0; // level is ours (falloff), direction is the panner's
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(master); out = p;
  }
  if (walls) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = oc.cutoff; f.connect(out || master); out = f; }
  return { k: falloff(d) * oc.gain, lp: airLp(d), pan: 0, d, out, walls };
}
// A short positional cue (reloads, dressings): full and centred for your own, placed for others'.
// Returns { k, out } to scale and route by, or null when it is out of earshot.
function cue(pos, range = 35) {
  if (!pos) return { k: 1, out: 0 };
  const s = spatial(pos, range);
  return s.k > 0.004 ? s : null;
}
// Footfall voice budget: a squad's steps fold into a few voices.
const stepTimes = [];
function stepVoice() {
  const t = ctx.currentTime;
  while (stepTimes.length && t - stepTimes[0] > 0.25) stepTimes.shift();
  if (stepTimes.length >= 8) return false;
  stepTimes.push(t);
  return true;
}
// Gunfire voice budget: overlapping distant shots fold into a few voices instead of stacking up.
const shotTimes = [];
function shotVoice(k) {
  const t = ctx.currentTime;
  while (shotTimes.length && t - shotTimes[0] > 0.25) shotTimes.shift();
  if (shotTimes.length >= 5 && k < 0.6) return false;
  shotTimes.push(t);
  return true;
}

// pan: a stereo position (-1..1), or a node from spatial() to play into.
function route(g, pan) {
  if (pan && typeof pan === 'object') g.connect(pan);
  else if (pan && ctx.createStereoPanner) { const sp = ctx.createStereoPanner(); sp.pan.value = pan; g.connect(sp); sp.connect(master); }
  else g.connect(master);
}
function noise(dur, freq, gain, type = 'lowpass', pan = 0) {
  if (!ctx || gain < 0.004) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq;
  const g = ctx.createGain();
  const t = ctx.currentTime;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); route(g, pan);
  src.start(t, Math.random()); src.stop(t + dur);
}

// A pitched blip: osc type, start/end frequency, length, gain, pan, start delay.
function tone(f0, f1, dur, gain, type = 'sine', pan = 0, delay = 0) {
  if (!ctx || gain < 0.004) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + delay;
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.01, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); route(g, pan);
  o.start(t); o.stop(t + dur + 0.02);
}
const later = (ms, fn) => setTimeout(fn, ms);

/* Weapon voices for sfx.weapon(). play(k: level, o: output node or pan, lp: 0–1 air/wall damping of the
   highs, tl: tail stretch with distance). Kept short: rapid-fire weapons overlap themselves. */
export const WEAPON_VOICES = {
  // Hand-bow: a light, bright snap and a quick high thrum.
  pistol: { play: (k, o, lp) => { noise(0.025, 5200 * lp, 0.16 * k, 'bandpass', o); tone(300, 190, 0.07, 0.1 * k, 'triangle', o); noise(0.04, 2600 * lp, 0.1 * k, 'bandpass', o); } },
  // Rattler: the repeating lock ratchets: a wooden clack, a mid thrum and the next bolt dropping in.
  rifle: { play: (k, o, lp) => { noise(0.03, 1900 * lp, 0.2 * k, 'bandpass', o); tone(190, 120, 0.08, 0.12 * k, 'triangle', o); tone(3600 * lp + 400, 3000 * lp + 400, 0.02, 0.03 * k, 'square', o, 0.035); } },
  // Fanbow: a fan of prods let go at once: a wide, low whump of several strings and a broad gust.
  shotgun: { gain: 1.1, play: (k, o, lp, tl) => { [118, 131, 147].forEach((f, i) => tone(f, f * 0.55, 0.2, 0.08 * k, 'triangle', o, i * 0.006)); noise(0.18 * tl, 900 * lp, 0.32 * k, 'lowpass', o); noise(0.05, 3000 * lp, 0.12 * k, 'bandpass', o); tone(70, 40, 0.18, 0.18 * k, 'sine', o); } },
  // Crossbow: the heavy silent tool: a deep, slow twang, almost no crack.
  crossbow: { range: 60, play: (k, o) => { tone(165, 95, 0.22, 0.1 * k, 'triangle', o); tone(330, 190, 0.12, 0.03 * k, 'sine', o); } },
  // Captured Host guns (torn from a gun arm): they keep the Host's metal, but heard from behind the stock.
  wyrmfire: { play: (k, o, lp, tl) => { noise(0.16 * tl, 5200 * lp, 0.16 * k, 'highpass', o); tone(95, 62, 0.14, 0.12 * k, 'sawtooth', o); noise(0.06, 700, 0.18 * k, 'lowpass', o); } },
  hailgun: { play: (k, o, lp) => { tone(1900, 1300, 0.03, 0.05 * k, 'square', o); noise(0.035, 4800 * lp, 0.14 * k, 'bandpass', o); } },
  plasma: { play: (k, o, lp) => { tone(1500, 260, 0.12, 0.07 * k, 'sine', o); noise(0.08, 3800 * lp, 0.1 * k, 'bandpass', o); } },
  // Lance hirelings (mercs.js kinds), the same family as the Falconer's own crossbows.
  gunner: { play: (k, o, lp) => { noise(0.03, 1500 * lp, 0.2 * k, 'bandpass', o); tone(150, 95, 0.09, 0.12 * k, 'triangle', o); } },
  marksman: { range: 220, play: (k, o, lp, tl) => { noise(0.02, 6000 * lp, 0.16 * k, 'bandpass', o); tone(240, 120, 0.2 * tl, 0.12 * k, 'triangle', o); } },
  breacher: { play: (k, o, lp, tl) => WEAPON_VOICES.shotgun.play(k * 0.9, o, lp, tl) },
  // The Iron Host: synthetic, ringing, a little detuned. Small arms, the heavy minigun, the rail, rockets.
  'host-gun': { range: 220, play: (k, o, lp, tl) => { tone(880, 420, 0.06, 0.05 * k, 'square', o); noise(0.09 * tl, 1700 * lp, 0.3 * k, 'bandpass', o); tone(2600 * lp + 300, 2500 * lp + 300, 0.08 * tl, 0.02 * k, 'sine', o); } },
  'host-mg': { range: 220, play: (k, o, lp, tl) => { tone(520, 300, 0.04, 0.05 * k, 'square', o); noise(0.07 * tl, 1300 * lp, 0.32 * k, 'bandpass', o); } },
  'host-rail': { range: 260, gain: 1.2, play: (k, o, lp, tl) => { tone(2400, 180, 0.32 * tl, 0.07 * k, 'sawtooth', o); noise(0.35 * tl, 2200 * lp, 0.5 * k, 'lowpass', o); tone(4200 * lp + 500, 4200 * lp + 500, 0.25 * tl, 0.02 * k, 'sine', o); } },
  'host-rocket': { range: 240, play: (k, o, lp, tl) => { noise(0.45 * tl, 1200 * lp, 0.5 * k, 'lowpass', o); tone(140, 260, 0.4, 0.05 * k, 'sawtooth', o); } },
  // Host bolt-throwers (the machines' own crossbow-like launchers): a hard metal clang.
  'host-bolt': { range: 200, play: (k, o, lp) => { tone(620, 610, 0.12, 0.05 * k, 'square', o); noise(0.05, 2400 * lp, 0.24 * k, 'bandpass', o); } },
};
let uiLast = 0;

/* Machine tells: one voice per machine kind (see TELLS in audiomath.js). g is the level after distance
   and walls, o the node to play into. kind: 'idle' (its everyday noise), 'spot' (it has seen you),
   'windup' (a heavy shot is coming). */
const clicks = (n, gap, f, g, o) => { for (let i = 0; i < n; i++) later(i * gap + Math.random() * gap * 0.3, () => noise(0.025, f * (0.9 + Math.random() * 0.2), g, 'bandpass', o)); };
const TELL_VOICE = {
  walker: {
    idle: (g, o) => { tone(150, 95, 0.4, 0.07 * g, 'sawtooth', o); later(320, () => noise(0.05, 1800, 0.12 * g, 'bandpass', o)); },
    spot: (g, o) => { tone(330, 330, 0.18, 0.09 * g, 'square', o); tone(220, 220, 0.3, 0.09 * g, 'square', o, 0.2); },
  },
  runner: {
    idle: (g, o) => clicks(6, 40, 2400, 0.1 * g, o),
    spot: (g, o) => tone(600, 1800, 0.28, 0.08 * g, 'sawtooth', o),
  },
  heavy: {
    idle: (g, o) => { noise(0.5, 3500, 0.08 * g, 'highpass', o); tone(60, 40, 0.35, 0.2 * g, 'sine', o, 0.1); },
    spot: (g, o) => { tone(110, 110, 0.7, 0.09 * g, 'sawtooth', o); tone(82, 82, 0.7, 0.09 * g, 'sawtooth', o); },
  },
  sniper: {
    idle: (g, o) => { tone(4200, 4400, 0.04, 0.03 * g, 'sine', o); tone(4400, 4600, 0.04, 0.03 * g, 'sine', o, 0.12); },
    windup: (g, o) => { tone(700, 3200, 1.35, 0.06 * g, 'sine', o); tone(1400, 6400, 1.35, 0.015 * g, 'sine', o); },
  },
  infiltrator: { idle: (g, o) => { for (let i = 0; i < 3; i++) tone(2900 + i * 300, 2900 + i * 300, 0.03, 0.025 * g, 'square', o, i * 0.07); } },
  commander: {
    idle: (g, o) => { tone(55, 55, 1.3, 0.12 * g, 'sawtooth', o); tone(82.5, 82.5, 1.3, 0.07 * g, 'sawtooth', o, 0.05); },
    spot: (g, o) => { tone(55, 55, 1.8, 0.2 * g, 'sawtooth', o); tone(110, 104, 1.8, 0.1 * g, 'square', o, 0.1); },
  },
  crawler: {
    idle: (g, o) => { clicks(8, 30, 3200, 0.07 * g, o); tone(300, 250, 0.25, 0.03 * g, 'square', o); },
    spot: (g, o) => { clicks(14, 18, 3600, 0.1 * g, o); tone(500, 900, 0.3, 0.05 * g, 'square', o); },
  },
  hk: {
    idle: (g, o) => { for (let i = 0; i < 5; i++) later(i * 70, () => noise(0.06, 180, 0.2 * g, 'lowpass', o)); },
    spot: (g, o) => { tone(700, 1100, 0.4, 0.07 * g, 'sine', o); tone(700, 1100, 0.4, 0.07 * g, 'sine', o, 0.45); },
  },
  diver: {
    idle: (g, o) => tone(1800, 900, 0.5, 0.05 * g, 'sine', o),
    spot: (g, o) => tone(900, 2400, 0.3, 0.07 * g, 'sine', o),
  },
  scout: {
    idle: (g, o) => { tone(2400, 3400, 0.06, 0.06 * g, 'sine', o); tone(3000, 2200, 0.08, 0.06 * g, 'sine', o, 0.09); },
    spot: (g, o) => { for (let i = 0; i < 3; i++) tone(2600, 3800, 0.05, 0.08 * g, 'sine', o, i * 0.08); },
  },
  artillery: {
    idle: (g, o) => tone(90, 70, 0.5, 0.08 * g, 'triangle', o),
    windup: (g, o) => { clicks(12, 80, 1400, 0.12 * g, o); tone(200, 500, 1.0, 0.05 * g, 'sawtooth', o); },
  },
  swarmer: { idle: (g, o) => tone(220, 240, 0.4, 0.04 * g, 'sawtooth', o) },
};

export const sfx = {
  // A machine's tell at a world position (see TELL_VOICE).
  tell(type, pos, kind = 'idle') {
    const T = TELLS[type], V = TELL_VOICE[type]?.[kind];
    if (!ctx || !T || !V || !pos) return;
    const s = spatial(pos, kind === 'idle' ? T.range : T.range * 1.4);
    if (s.k < 0.01) return;
    V(s.k * (0.5 + 0.5 * s.lp), s.out || s.pan);
  },
  // ---- body & movement ----
  step(k = 1, wet = false) { noise(0.07, wet ? 900 : 380 + Math.random() * 160, 0.16 * k, 'lowpass', (Math.random() - 0.5) * 0.2); noise(0.04, 2600, 0.035 * k, 'highpass'); if (wet) noise(0.12, 1800, 0.06 * k, 'bandpass'); },
  jump() { noise(0.08, 500, 0.12); noise(0.1, 3000, 0.03, 'highpass'); },
  land(k = 1) { noise(0.16, 260, 0.35 * Math.min(1.5, k)); noise(0.05, 2000, 0.06 * k, 'highpass'); },
  whoosh(k = 1) { noise(0.28, 1400, 0.12 * k, 'bandpass'); },
  slide() { noise(0.6, 700, 0.12, 'bandpass'); },
  ladder() { tone(520 + Math.random() * 80, 300, 0.09, 0.06, 'triangle'); noise(0.04, 3000, 0.04, 'highpass'); },
  // Someone else's footfall at a world position. kind: audiomath.js STEP_KIND (soldier, walker, heavy, crawler...).
  footfall(kind, pos, k = 1) {
    if (!ctx || !pos || k <= 0) return;
    const K = STEP_KIND[kind] || STEP_KIND.soldier, s = spatial(pos, K.range);
    if (s.k * K.gain * k < 0.004 || !stepVoice()) return;
    noise(0.08, K.f * (0.9 + Math.random() * 0.2) * (0.4 + 0.6 * s.lp), K.gain * k * s.k, 'lowpass', s.out || s.pan);
    if (K.band) noise(0.035, K.band, K.gain * 0.3 * k * s.k, 'bandpass', s.out || s.pan);
  },
  splash(k = 1) { noise(0.5, 1200, 0.3 * k, 'bandpass'); noise(0.25, 400, 0.2 * k); },
  // ---- weapons ----
  dry() { tone(2400, 1800, 0.03, 0.08, 'square'); },
  // Reload cues take an optional world position: someone else's reload, heard from where they stand.
  magOut(pos) { const s = cue(pos); if (!s) return; tone(900, 600, 0.05, 0.08 * s.k, 'square', s.out); noise(0.06, 2500, 0.08 * s.k, 'highpass', s.out); },
  magIn(pos) { const s = cue(pos); if (!s) return; noise(0.05, 1800, 0.14 * s.k, 'bandpass', s.out); tone(700, 500, 0.04, 0.1 * s.k, 'square', s.out, 0.03); },
  magCheck(pos) { const s = cue(pos, 15); if (!s) return; noise(0.04, 2600, 0.06 * s.k, 'highpass', s.out); tone(820, 700, 0.03, 0.05 * s.k, 'square', s.out); }, // magazine half out, a look
  boltLoad(pos) { const s = cue(pos, 20); if (!s) return; noise(0.025, 3200, 0.07 * s.k, 'bandpass', s.out); tone(1400, 1100, 0.02, 0.04 * s.k, 'square', s.out); }, // one bolt thumbed in
  magDrop(pos) { const s = cue(pos, 30); if (!s) return; later(220, () => { noise(0.07, 900, 0.12 * s.k, 'lowpass', s.out); tone(260, 180, 0.05, 0.06 * s.k, 'triangle', s.out); }); }, // the old magazine hits the ground
  rack(pos) { const s = cue(pos); if (!s) return; noise(0.05, 2200, 0.12 * s.k, 'bandpass', s.out); later(90, () => { noise(0.05, 1500, 0.14 * s.k, 'bandpass', s.out); tone(500, 380, 0.04, 0.08 * s.k, 'square', s.out); }); },
  swap() { noise(0.12, 900, 0.08, 'bandpass'); tone(1200, 900, 0.03, 0.04, 'square', 0, 0.08); },
  pin() { tone(3200, 2600, 0.05, 0.06, 'triangle'); noise(0.04, 4000, 0.04, 'highpass'); },
  slash() { noise(0.18, 2500, 0.14, 'bandpass'); },
  // ---- items ----
  pickup() { noise(0.08, 1600, 0.1, 'bandpass'); tone(660, 880, 0.08, 0.05, 'triangle', 0, 0.05); },
  // Your own breathing when tired (k: 0..1): in, then out.
  breathe(k = 1) { noise(0.32, 900, 0.035 * k, 'bandpass'); later(380, () => noise(0.42, 650, 0.045 * k, 'bandpass')); },
  bandage(pos) { const s = cue(pos, 20); if (!s) return; noise(0.35, 3000, 0.12 * s.k, 'highpass', s.out); later(450, () => noise(0.3, 2600, 0.1 * s.k, 'highpass', s.out)); },
  healed() { tone(523, 523, 0.14, 0.06, 'sine'); tone(784, 784, 0.22, 0.05, 'sine', 0, 0.12); },
  graft() { tone(180, 420, 0.18, 0.06, 'sawtooth'); tone(1500, 1500, 0.03, 0.05, 'square', 0, 0.18); },
  thud(k = 1) { tone(110, 50, 0.18, 0.3 * k); noise(0.08, 500, 0.15 * k); },
  // ---- machines & drones ----
  servo(k = 1) { tone(220, 520, 0.35 * k, 0.05, 'sawtooth'); tone(240, 560, 0.35 * k, 0.03, 'square'); },
  // Cage: the lock gives with a crack, then the door's hinge groans and it clangs on its stop.
  cage() { noise(0.06, 2600, 0.14, 'bandpass'); tone(170, 95, 0.45, 0.07, 'sawtooth', 0, 0.05); later(420, () => { tone(540, 310, 0.35, 0.1, 'square'); noise(0.1, 3200, 0.14, 'bandpass'); }); },
  // A pry bar working a padlock: one scrape per call.
  pry() { noise(0.07, 1400 + Math.random() * 900, 0.06, 'bandpass'); },
  clamp() { tone(400, 180, 0.08, 0.1, 'square'); noise(0.05, 2000, 0.1, 'bandpass'); },
  ping() { tone(1250, 1180, 1.1, 0.07, 'sine'); tone(2500, 2400, 0.4, 0.015, 'sine', 0, 0.02); },
  launch() { tone(160, 900, 0.5, 0.06, 'sawtooth'); noise(0.4, 1500, 0.08, 'bandpass'); },
  twang() { tone(220, 140, 0.12, 0.08, 'triangle'); noise(0.08, 1800, 0.06, 'bandpass'); },
  lantern() { tone(988, 988, 0.4, 0.05, 'triangle'); tone(1319, 1319, 0.5, 0.04, 'triangle', 0, 0.12); },
  short() { for (let i = 0; i < 5; i++) later(i * 60 + Math.random() * 40, () => noise(0.04, 5000, 0.12, 'highpass')); },
  // ---- slate / UI ----
  key() { noise(0.018, 3500 + Math.random() * 2000, 0.05, 'bandpass'); },
  ok() { tone(880, 880, 0.08, 0.06, 'square'); tone(1320, 1320, 0.12, 0.05, 'square', 0, 0.09); },
  fail() { tone(300, 200, 0.25, 0.08, 'square'); },
  alarm() { tone(880, 660, 0.18, 0.06, 'square'); tone(880, 660, 0.18, 0.06, 'square', 0, 0.22); },
  ui(kind = 'click') {
    const t = performance.now(); if (t - uiLast < 25) return; uiLast = t;
    if (kind === 'hover') tone(1800, 1800, 0.025, 0.015, 'triangle');
    else if (kind === 'open') { tone(420, 840, 0.12, 0.04, 'triangle'); }
    else if (kind === 'close') { tone(840, 420, 0.12, 0.04, 'triangle'); }
    else { tone(1100, 900, 0.04, 0.05, 'square'); }
  },
  // State cues (the Loom, its Eye, the Briars, the Shepherd, lance marks): short, distinct, quiet.
  loomIn() { tone(1760, 220, 0.7, 0.05, 'sine'); noise(0.8, 5200, 0.05, 'highpass'); tone(110, 110, 0.9, 0.04, 'triangle', 0, 0.3); },
  loomOut() { tone(220, 1320, 0.35, 0.05, 'sine'); noise(0.18, 3000, 0.06, 'bandpass'); },
  eye() { tone(7800, 7600, 0.5, 0.012, 'sine'); noise(0.25, 6000, 0.05, 'highpass'); tone(60, 60, 0.3, 0.05, 'square', 0, 0.05); },
  briar(k = 1) { for (let i = 0; i < 4; i++) later(i * 45 + Math.random() * 30, () => noise(0.03, 900 + Math.random() * 700, 0.08 * k, 'bandpass')); tone(55, 48, 0.4, 0.06 * k, 'sawtooth'); },
  shepNote() { tone(196, 196, 0.35, 0.05, 'triangle'); tone(233, 233, 0.5, 0.045, 'triangle', 0, 0.3); },
  shepLearn() { tone(392, 392, 0.3, 0.05, 'sawtooth'); tone(311, 311, 0.3, 0.05, 'sawtooth', 0, 0.28); tone(196, 190, 0.7, 0.06, 'sawtooth', 0, 0.56); },
  mark() { tone(2800, 3600, 0.07, 0.035, 'sine'); tone(3400, 2400, 0.12, 0.03, 'sine', 0, 0.09); },
  toast() { tone(1046, 1046, 0.07, 0.025, 'triangle'); },

  // pos: world-space source (omit for the player's own weapon, played full and centred).
  shot(big, pos) {
    if (!ctx) return;
    const s = spatial(pos);
    if (pos && (s.k <= 0 || s.d > 220 || !shotVoice(s.k))) return;
    const dur = (big ? 0.35 : 0.15) * (pos ? 1 + Math.min(1.2, s.d / 60) : 1); // far shots ring out softer and longer
    noise(dur, (big ? 1800 : 3000) * (pos ? 0.25 + 0.75 * s.lp : 1), (big ? 0.9 : 0.5) * s.k, 'lowpass', s.out || s.pan);
  },
  // A crossbow loosing: string thrum and the clack of the lock (heavy: a bigger prod). pos as for shot().
  bolt(heavy, pos) {
    if (!ctx) return;
    const s = spatial(pos);
    if (pos && (s.k <= 0 || s.d > 140 || !shotVoice(s.k))) return;
    const k = s.k * (heavy ? 1 : 0.75);
    const o = s.out || s.pan;
    tone(heavy ? 150 : 210, heavy ? 85 : 130, heavy ? 0.16 : 0.1, 0.16 * k, 'triangle', o);
    noise(heavy ? 0.07 : 0.05, (heavy ? 1500 : 2200) * (pos ? 0.4 + 0.6 * s.lp : 1), 0.22 * k, 'bandpass', o);
    noise(0.03, 3800, 0.06 * k, 'highpass', o);
  },
  /* One voice per weapon (playtest, Dec 2026: "need sound to differentiate guns"). Before this every
     crossbow shared one thrum and every machine gun one noise burst. Each voice has an attack (the
     crack or clack), a body (the pitched part) and a tail; the Free Folk's crossbows are wood, gut and
     iron (thrums and clacks), the Host's guns are synthetic and metallic (square waves, ringing bands),
     so you hear friend from foe. id: a HUMAN_WEAPONS id, a merc kind, or a host-* id. pos as for shot(). */
  weapon(id, pos) {
    if (!ctx) return;
    const v = WEAPON_VOICES[id] || WEAPON_VOICES.rifle;
    const s = spatial(pos);
    if (pos && (s.k <= 0 || s.d > (v.range || 160) || !shotVoice(s.k))) return;
    v.play(s.k * (v.gain || 1), s.out || s.pan, pos ? 0.3 + 0.7 * s.lp : 1, pos ? 1 + Math.min(1.2, s.d / 60) : 1);
  },
  explosion(dist = 0) { const k = 1 / (1 + dist / 40); noise(1.6, 400, 1.2 * k); noise(0.4, 2000, 0.5 * k); },
  hit() { noise(0.06, 5000, 0.3, 'highpass'); },
  beep() {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.frequency.value = 1800; g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.12);
  },
  crash() { noise(0.5, 900, 0.8); },
  // Your own body taking a hit (heard through the headset): low thud.
  bodyHit(k = 1) {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    g.gain.setValueAtTime(0.9 * k, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.3);
    noise(0.12, 600, 0.6 * k);
  },
  heartbeat(k = 1) {
    if (!ctx) return;
    for (const [dt, a] of [[0, 1], [0.16, 0.7]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + dt;
      o.frequency.setValueAtTime(60, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.12);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6 * k * a, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.18);
    }
  },
};

// Continuous motor / engine hum. level 0..1, kind changes timbre.
export function motorSound(level, kind = 'quad', saw = false, pan = 0) {
  if (!ctx) return;
  if (!motor) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = ctx.createGain(); g.gain.value = 0;
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    o.connect(f); o2.connect(f); f.connect(g);
    if (p) { g.connect(p); p.connect(master); } else g.connect(master);
    o.start(); o2.start();
    motor = { o, o2, f, g, p };
  }
  const base = { quad: 140, wing: 110, wheels: 55, boat: 70 }[kind] || 100;
  const t = ctx.currentTime;
  motor.o.frequency.setTargetAtTime(base + level * base * 1.6, t, 0.05);
  motor.o2.frequency.setTargetAtTime(saw ? 95 + level * 60 : (base + level * base * 1.6) * 0.5, t, 0.05);
  motor.g.gain.setTargetAtTime(level <= 0 ? 0 : 0.02 + level * 0.07 + (saw ? 0.06 : 0), t, 0.08);
  motor.p?.pan.setTargetAtTime(pan, t, 0.05);
}

export function silenceMotor() { if (motor) motor.g.gain.setTargetAtTime(0, ctx.currentTime, 0.1); }

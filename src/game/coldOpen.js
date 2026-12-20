/* The cold open: a short playable intro on the first ward of a new solo run (Mike 2026-12-16:
   "Build" the crash-landing intro). It teaches the game's own systems through one bad sortie:

     launch   nothing happens until you hood up and send the Sparrow out yourself (Mike 2026-12-18:
              no auto-launch on entering the map).
     flight   you fly the Sparrow toward a marked street. A Magpie scout chirps, then sees it,
              and a Mangonel stone brings the bird down.
     downed   a beat to take that in, then a second stone lands by the Falconer.
     wound    the blast opened your arm: dress it (bleeds and field dressing, wounds.js).
     wreck    walk to the wreck and pull the bolt-box out of it.
     reload   the magazine was knocked empty: thumb the loose bolts in one by one (magazine.js).
     fight    one Ironclad comes for the noise: aim at its joints, not its plates (weakpoints.js).
     extract  fall back to the safehouse, where the lost Sparrow is replaced.

   This file is the pure part: stage order, timings, what each stage asks of the player and when it
   is done. It reads a snapshot of plain signals each tick and returns actions for main.js to carry
   out, so it runs the same in a unit test as in the game. Seeded: the same seed picks the same
   spots. Skippable at any point. */

export const STAGES = ['launch', 'flight', 'downed', 'wound', 'wreck', 'reload', 'fight', 'extract', 'done'];

export const CO = {
  flightMax: 40,    // s of free flight before the scout finds the Sparrow anyway
  markR: 35,        // m from the marked street that counts as "there"
  markedS: 4,       // s between the scout's call and the stone
  downedS: 3,       // s after the crash before the second stone lands by the Falconer
  wreckR: 4,        // m from the wreck to pull the bolt-box
  fightMin: 1,      // s the fight stage lasts at least (the spawn lands on the next tick)
  markDist: [90, 140], // m from the Falconer for the marked street
  fightDist: [28, 45], // m from the Falconer for the Ironclad
  armDamage: 12,    // HP the second stone takes, all on the left arm
};

/* What each stage asks, for the objective panel. `act` names an input action whose key or button
   the panel shows (input.js glyphs); `n` is the step number shown as n / STEPS. */
export const OBJECTIVES = {
  launch: { n: 1, t: 'Launch the Sparrow', s: 'Hood up and send the bird out when you are ready.', act: 'deploy' },
  flight: { n: 1, t: 'Fly the Sparrow', s: 'Head for the marked street. Listen: a Magpie chirps before it calls the stones down.' },
  downed: { n: 2, t: 'Sparrow down', s: 'A Mangonel stone took the bird. It ranged on you too.' },
  wound: { n: 2, t: 'Dress the wound', s: 'Your left arm is bleeding. A bleed drains you until it is dressed.', act: 'heal' },
  wreck: { n: 3, t: 'Reach the wreck', s: 'The Sparrow carried a box of loose bolts. Walk to the wreck.' },
  reload: { n: 3, t: 'Load bolt by bolt', s: 'The blast knocked your magazine empty. Thumb the loose bolts in.', act: 'reload' },
  fight: { n: 4, t: 'Break the Ironclad', s: 'Its plates turn bolts. Aim for the joints, and use cover.', act: 'fire' },
  extract: { n: 5, t: 'Fall back to the safehouse', s: 'Get inside the base walls. A fresh Sparrow waits there.' },
};
export const STEPS = 5;

// A small seeded stream (mulberry32), so the cold open picks the same spots for the same seed.
export function seeded(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Pick the marked street: of the candidate ground points, the one whose distance from the Falconer
   sits closest to the middle of CO.markDist, preferring points inside the band. Candidates are
   plain {x, z} objects; from is {x, z}. Returns the chosen candidate or null. */
export function pickMark(candidates, from, band = CO.markDist) {
  const mid = (band[0] + band[1]) / 2;
  let best = null, bestScore = Infinity;
  for (const c of candidates || []) {
    if (!c) continue;
    const d = Math.hypot(c.x - from.x, c.z - from.z);
    const score = Math.abs(d - mid) + (d < band[0] || d > band[1] ? 1000 : 0);
    if (score < bestScore) { bestScore = score; best = c; }
  }
  return best;
}

export function createColdOpen(seed = 1) {
  return { seed: seed >>> 0, stage: 'launch', t: 0, stageT: 0, scoutAt: -1, ended: null, started: false };
}

export const isActive = (s) => !!s && s.stage !== 'done';

function go(s, stage, out) {
  s.stage = stage; s.stageT = 0;
  out.push({ type: 'stage', stage });
}

/* Skip from anywhere. Returns the actions (an 'end' with why 'skipped'), or [] if already over. */
export function skipColdOpen(s) {
  if (!isActive(s)) return [];
  const out = [];
  go(s, 'done', out);
  s.ended = 'skipped';
  out.push({ type: 'end', why: 'skipped' });
  return out;
}

/* One tick. sig (all optional, missing reads as "not yet"):
     droneAlive   the player's Sparrow is out (launch stage), then that same Sparrow is still flying
     canLaunch    false when there is no Sparrow to launch and none is out: nothing to teach, so it skips
     nearMark     the Sparrow is within CO.markR of the marked street
     humanAlive   the Falconer is up
     bleeding     any bleed is open on the Falconer
     wreckDist    m from the Falconer to the wreck
     magFull      the Falconer's magazine is full (or nothing is left to load)
     foes         machines the cold open spawned that are still standing
     inSafehouse  the Falconer is inside the base walls
   Returns a list of actions:
     { type: 'stage', stage }       a new stage began (main.js updates the panel)
     { type: 'adopt' }              the player launched: follow that Sparrow from here on
     { type: 'scout' }              the Magpie chirps and calls the stone
     { type: 'shootDown' }          the stone hits the Sparrow
     { type: 'woundArm' }           the second stone lands by the Falconer
     { type: 'salvage' }            empty the magazine, hand over the loose bolts
     { type: 'spawnFight' }         one Ironclad comes in
     { type: 'repair' }             the lost Sparrow is replaced
     { type: 'end', why }           'done', 'skipped' or 'down' */
export function stepColdOpen(s, dt, sig = {}) {
  const out = [];
  if (!isActive(s)) return out;
  s.t += dt; s.stageT += dt;
  if (!s.started) { s.started = true; out.push({ type: 'stage', stage: s.stage }); return out; }
  if (sig.humanAlive === false) {
    go(s, 'done', out); s.ended = 'down';
    out.push({ type: 'end', why: 'down' });
    return out;
  }
  switch (s.stage) {
    case 'launch':
      if (sig.droneAlive) { out.push({ type: 'adopt' }); go(s, 'flight', out); }
      else if (sig.canLaunch === false) { go(s, 'done', out); s.ended = 'skipped'; out.push({ type: 'end', why: 'skipped' }); }
      break;
    case 'flight':
      if (s.scoutAt < 0 && (sig.nearMark || s.stageT >= CO.flightMax)) { s.scoutAt = s.stageT; out.push({ type: 'scout' }); }
      if (s.scoutAt >= 0 && s.stageT - s.scoutAt >= CO.markedS) { out.push({ type: 'shootDown' }); go(s, 'downed', out); }
      else if (sig.droneAlive === false && s.stageT > 0.5) go(s, 'downed', out); // it crashed on its own
      break;
    case 'downed':
      if (s.stageT >= CO.downedS) { out.push({ type: 'woundArm' }); go(s, 'wound', out); }
      break;
    case 'wound':
      if (s.stageT > 0.25 && !sig.bleeding) go(s, 'wreck', out);
      break;
    case 'wreck':
      if (sig.wreckDist != null && sig.wreckDist <= CO.wreckR) { out.push({ type: 'salvage' }); go(s, 'reload', out); }
      break;
    case 'reload':
      if (s.stageT > 0.25 && sig.magFull) { out.push({ type: 'spawnFight' }); go(s, 'fight', out); }
      break;
    case 'fight':
      if (s.stageT >= CO.fightMin && (sig.foes ?? 1) <= 0) go(s, 'extract', out);
      break;
    case 'extract':
      if (sig.inSafehouse) {
        out.push({ type: 'repair' });
        go(s, 'done', out); s.ended = 'done';
        out.push({ type: 'end', why: 'done' });
      }
      break;
  }
  return out;
}

/* Whether a fresh run should play the cold open: solo, not a resumed run, not as the machines, on
   the first ward, and either never finished or skipped before, or the player asked to see it again. */
export function shouldPlay({ mp = 'solo', resume = false, side = 'human', ward = 0, seen = false, replay = false } = {}) {
  if (mp !== 'solo' || resume || side === 'machine' || ward > 0) return false;
  return !seen || !!replay;
}

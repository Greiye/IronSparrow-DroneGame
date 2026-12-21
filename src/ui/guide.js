/* First-run guide (playtest, Dec 2026: "a tutorial is needed; I know how to play my game but others
   don't"). The lighter version Mike chose: no separate tutorial ward. On the player's very first run
   the first ward is a Scrying Flight (main.js forcedMission), and this walks it one step at a time:
   each step shows one short prompt in the player's own controls (keyboard, gamepad or touch) and moves
   on when the player has done it. Runs after the crash-landing intro; field notes stay quiet meanwhile.
   Turning off Field notes in Options turns this off too. The step logic is pure (unit tested). */

// Prompts per device. kbm / pad / touch.
const K = (kbm, pad, touch) => ({ kbm, pad, touch });
export const GUIDE_STEPS = [
  {
    id: 'move', t: 'Find your feet',
    s: K('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to move, the mouse to look. <kbd>Shift</kbd> sprints.',
      'Left stick moves, right stick looks. Click L3 to sprint.',
      'Drag on the left half of the screen to move, on the right half to look.'),
    done: (g, m) => m.walked > 4,
  },
  {
    id: 'hood', t: 'Hood up: fly your Sparrow',
    s: K('Press <kbd>T</kbd>. Your body stays here, blind and deaf, while you fly.',
      'Press <b>View</b>. Your body stays here, blind and deaf, while you fly.',
      'Tap <b>⌁</b>. Your body stays here, blind and deaf, while you fly.'),
    done: (g) => g.controlMode === 'drone',
  },
  {
    id: 'fly', t: 'Scry a wardstone',
    s: K('Fly over a wardstone (the ◎ marks) and hold above it for 3 seconds. <kbd>Space</kbd> / <kbd>C</kbd> climb and sink; <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> steer.',
      'Fly over a wardstone (the ◎ marks) and hold above it for 3 seconds. Left stick: up climbs, sideways turns. Right stick steers.',
      'Fly over a wardstone (the ◎ marks) and hold above it for 3 seconds. Left stick: up climbs, sideways turns. Right stick steers.'),
    done: (g, m) => m.scanned >= 1,
  },
  {
    id: 'rest', t: 'Scry the rest',
    s: K('Every wardstone on the list. Watch SIG: stone, water and canopy eat your signal; climb to keep it.', null, null),
    done: (g, m) => m.returning,
  },
  {
    id: 'home', t: 'Bring the Sparrow home',
    s: K('Fly it back into your cyan aura to deliver what it saw. In the aura it also recharges and mends.', null, null),
    done: (g, m) => m.done,
  },
  {
    id: 'postern', t: 'Head for the postern',
    s: K('Lift the hood (<kbd>T</kbd>) and walk to the open gate on your compass. Machines hunt the ward when the time runs out.',
      'Lift the hood (<b>View</b>) and walk to the open gate on your compass. Machines hunt the ward when the time runs out.',
      'Lift the hood (<b>⌁</b>) and walk to the open gate on your compass. Machines hunt the ward when the time runs out.'),
    done: (g) => !!g.traveling || (g.mapIndex || 0) > 0,
  },
];

// Mission facts the steps read, from the live game (kept out of the steps so they can be tested).
export function guideFacts(g, walked = 0) {
  const m = g.mission;
  const beacons = m?.beacons || [];
  return { walked, scanned: beacons.filter((b) => b.prog >= 3).length, returning: !!m?.returning, done: !!m?.done || !!g.exitOpen };
}

// Advance past every step already done. Returns the index of the step to show (STEPS.length = finished).
export function advance(i, g, facts) {
  while (i < GUIDE_STEPS.length && GUIDE_STEPS[i].done(g, facts)) i++;
  return i;
}

export function stepText(step, device) {
  const s = step.s;
  return s[device] || s.kbm;
}

export class FirstRunGuide {
  constructor(game, input) {
    this.game = game; this.input = input; this.i = 0; this.walked = 0; this.last = null; this.shown = -1;
    const el = this.el = document.createElement('div');
    el.id = 'guide'; el.hidden = true; el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<div class="co-step"></div><div class="co-t"></div><div class="co-s"></div>';
    (document.getElementById('hud') || document.body).appendChild(el);
  }
  get finished() { return this.i >= GUIDE_STEPS.length; }
  update(on) {
    const g = this.game, h = g.human;
    if (h?.pos && g.controlMode !== 'drone') {
      const d = this.last ? Math.hypot(h.pos.x - this.last.x, h.pos.z - this.last.z) : 0;
      // Only distance the player walked: not a spawn, a teleport, or being shoved while standing.
      const I = this.input, moving = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((k) => I.keys?.has(k)) || Math.abs(I.pad?.lx || 0) + Math.abs(I.pad?.ly || 0) > 0.2 || !!(I.touch?.l?.x || I.touch?.l?.y);
      if (moving && d < 1.5) this.walked += d;
      this.last = { x: h.pos.x, z: h.pos.z };
    }
    this.i = advance(this.i, g, guideFacts(g, this.walked));
    if (!on || this.finished) { this.el.hidden = true; return; }
    const dev = this.input.device === 'pad' ? 'pad' : this.input.device === 'touch' ? 'touch' : 'kbm';
    const key = `${this.i}:${dev}`;
    if (key !== this.shown) {
      const st = GUIDE_STEPS[this.i];
      this.el.querySelector('.co-step').textContent = `First flight · step ${this.i + 1} of ${GUIDE_STEPS.length}`;
      this.el.querySelector('.co-t').textContent = st.t;
      this.el.querySelector('.co-s').innerHTML = stepText(st, dev); // our own fixed strings
      this.el.classList.remove('co-new'); void this.el.offsetWidth; this.el.classList.add('co-new');
      this.shown = key;
    }
    this.el.hidden = false;
  }
  dispose() { this.el.remove(); }
}

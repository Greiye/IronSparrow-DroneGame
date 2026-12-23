/* Unified keyboard / mouse / gamepad / touch input with separate human and drone control schemes. */
import { readRadio } from '../bots/acro.js';
import { padLook, PAD_LOOK } from './padLook.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pick = (...vals) => vals.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
const dz = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);

// Action -> keyboard codes / mouse buttons / gamepad buttons, per control scheme.
const ACTIONS = {
  common: {
    menu: { keys: ['Escape'], pad: [9] },
    deploy: { keys: ['KeyT', 'Tab'], pad: [8] },
    launch: { keys: ['KeyY'], pad: [] },
    hop: { keys: ['KeyJ'], pad: [] },
    respawn: { keys: ['Enter'], pad: [] },
    photo: { keys: ['KeyP'], pad: [] }, // pad: View + Menu together (poll, below)
  },
  drone: {
    fire1: { keys: ['KeyF'], mouse: [0], pad: [5] },
    fire2: { keys: ['KeyG'], mouse: [2], pad: [4] },
    heat: { keys: ['KeyH'], pad: [2] },
    view: { keys: ['KeyV'], pad: [3] },
    redeploy: { keys: [], pad: [1] },
    boost: { keys: ['ShiftLeft', 'ShiftRight'], pad: [10] },
    tiltUp: { keys: ['BracketRight', 'PageUp'], pad: [12] },
    tiltDown: { keys: ['BracketLeft', 'PageDown'], pad: [13] },
    mode: { keys: ['KeyM'], pad: [15] },
    transform: { keys: ['KeyX'], pad: [11] },
  },
  human: {
    fire: { keys: [], mouse: [0], pad: [7] },
    aim: { keys: [], mouse: [2], pad: [6] },
    grenade: { keys: ['KeyG'], pad: [5] },
    melee: { keys: ['KeyV'], pad: [4] },
    reload: { keys: ['KeyR'], pad: [2] },
    swap: { keys: ['KeyX'], pad: [3] },
    weapon1: { keys: ['Digit1'], pad: [] },
    weapon2: { keys: ['Digit2'], pad: [] },
    weapon3: { keys: ['Digit3'], pad: [] },
    weapon4: { keys: ['Digit4'], pad: [] },
    jump: { keys: ['Space'], pad: [0] },
    crouch: { keys: ['KeyC', 'ControlLeft'], pad: [1] },
    prone: { keys: ['KeyZ'], pad: [] },
    sprint: { keys: ['ShiftLeft', 'ShiftRight'], pad: [10] },
    leanL: { keys: ['KeyQ'], pad: [14] },
    leanR: { keys: ['KeyE'], pad: [15] },
    interact: { keys: ['KeyF'], pad: [13] },
    heal: { keys: ['KeyH'], pad: [] },
    flashlight: { keys: ['KeyL', 'KeyN'], pad: [12] },
    view: { keys: ['KeyB'], pad: [11] },
    check: { keys: ['KeyI'], pad: [] },
    kit: { keys: ['KeyK'], pad: [] },
    craft: { keys: ['KeyU'], pad: [] },
    sentry: { keys: ['KeyO'], pad: [] },
  },
};
export { ACTIONS };

// Button glyphs per device, for on-screen prompts.
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', '▲', '▼', '◀', '▶'];
const KEY_NAMES = { Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', BracketLeft: '[', BracketRight: ']', PageUp: 'PgUp', PageDown: 'PgDn' };
export function glyph(scheme, action, device) {
  const m = ACTIONS[scheme]?.[action] || ACTIONS.common[action];
  if (!m) return '';
  if (device === 'pad' && m.pad?.length) {
    const n = PAD_NAMES[m.pad[0]];
    return `<span class="pad pad-${n.toLowerCase()}">${n}</span>`;
  }
  if (device === 'touch') return '';
  if (m.keys?.length) { const k = m.keys[0]; return `<kbd>${KEY_NAMES[k] || k.replace(/^Key|^Digit/, '')}</kbd>`; }
  if (m.mouse?.length) return `<kbd>${m.mouse[0] === 0 ? 'LMB' : 'RMB'}</kbd>`;
  return '';
}

export class Input {
  constructor() {
    this.keys = new Set();
    this.mouse = new Set();
    this.wheel = 0;
    this.lookX = 0; this.lookY = 0;
    this.sensitivity = 1;
    this.invertY = false;
    // Right-stick look (src/core/padLook.js): speed multiplier, deadzone, curve, turn boost.
    this.padLookOpts = { ...PAD_LOOK }; this.padSens = 1; this.padLookState = { t: 0 };
    this.scheme = 'human';
    this.pad = { lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0, a: false, buttons: [], connected: false };
    // Drone sticks from the pad, Mode 2 (src/bots/acro.js readRadio): 'auto' tells an RC radio
    // (EdgeTX / ELRS in USB joystick mode) from an Xbox / PlayStation pad by its id.
    this.radioProfile = 'auto';
    this.radio = { throttle: 0, throttleSigned: 0, yaw: 0, pitch: 0, roll: 0, profile: 'gamepad' };
    this.touch = { l: { x: 0, y: 0 }, r: { x: 0, y: 0 }, held: new Set(), lookX: 0, lookY: 0, dragX: 0, dragY: 0 };
    this.prev = new Set();
    this.now = new Set();
    this.enabled = true;
    this.aimToggle = false; this.crouchToggle = false; // touch buttons latch these
    this.pulses = new Map(); // one-shot actions from the action wheel: name -> { until, polls }
    // Action wheel (radial menu): on a gamepad, hold RB and point the right stick; a quick RB tap still
    // throws a grenade. On touch, src/ui/actionWheel.js drives it. x, y: the pointing direction.
    this.radial = { open: false, src: null, x: 0, y: 0, down: 0, pick: null };

    const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    addEventListener('keydown', (e) => {
      if (typing()) return;
      this.setDevice('kbm');
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && this.enabled) e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouse.clear(); });
    addEventListener('mousedown', () => this.setDevice('kbm'));
    addEventListener('touchstart', () => this.setDevice('touch'), { passive: true });
    this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'kbm';
    addEventListener('wheel', (e) => { this.wheel += e.deltaY; }, { passive: true });
    // Browsers can report a bogus jump right after the pointer locks/unlocks: ignore it and any spikes.
    this.lockT = 0;
    this.unlockT = -1e9;
    document.addEventListener('pointerlockchange', () => {
      this.lockT = performance.now();
      if (!document.pointerLockElement) this.unlockT = this.lockT;
    });
    addEventListener('mousemove', (e) => {
      if (!document.pointerLockElement || performance.now() - this.lockT < 150) return;
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      this.lookX += e.movementX; this.lookY += e.movementY;
    });
  }

  setDevice(d) {
    if (this.device === d) return;
    this.device = d;
    document.body.dataset.device = d;
    this.onDevice?.(d);
  }

  // Browsers refuse a re-lock within ~1 s of leaving it (and reject the promise); wait it out quietly.
  lock() {
    const c = this.canvas;
    if (!c?.requestPointerLock || performance.now() - this.unlockT < 1100) return;
    try { const p = c.requestPointerLock(); p?.catch?.(() => {}); } catch { /* old browsers throw */ }
  }

  bindCanvas(canvas) {
    this.canvas = canvas;
    canvas.addEventListener('mousedown', (e) => {
      // The click that captures the mouse doesn't also fire.
      if (this.wantLock && !document.pointerLockElement && this.enabled) { this.lock(); return; }
      this.mouse.add(e.button);
    });
    addEventListener('mouseup', (e) => this.mouse.delete(e.button));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindStick(el, side) {
    const knob = el.querySelector('.knob');
    const target = this.touch[side];
    let id = null;
    const move = (e) => {
      const r = el.getBoundingClientRect();
      const max = r.width / 2 - 20;
      let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy);
      if (d > max) { dx *= max / d; dy *= max / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      target.x = dx / max; target.y = dy / max;
    };
    el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); move(e); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; target.x = target.y = 0; knob.style.transform = ''; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  /* On-foot touch zones: drag anywhere on the left half to move (a stick appears where the thumb lands),
     anywhere on the right half to turn the camera (the drag turns it directly, like a mouse). Buttons
     sit above the zones, so they still take their own presses. ring: the floating stick's visual. */
  bindZones(el, ring) {
    const ptrs = new Map(), R = 56;
    el.addEventListener('pointerdown', (e) => {
      const side = e.clientX < innerWidth / 2 ? 'l' : 'r';
      for (const q of ptrs.values()) if (q.side === side) return;
      e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or lost pointer */ }
      ptrs.set(e.pointerId, { side, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY });
      if (side === 'l' && ring) { ring.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; ring.hidden = false; ring.firstChild.style.transform = ''; }
    });
    el.addEventListener('pointermove', (e) => {
      const q = ptrs.get(e.pointerId);
      if (!q) return;
      if (q.side === 'l') {
        let dx = e.clientX - q.x0, dy = e.clientY - q.y0;
        const d = Math.hypot(dx, dy);
        if (d > R) { dx *= R / d; dy *= R / d; }
        this.touch.l.x = dx / R; this.touch.l.y = dy / R;
        if (ring) ring.firstChild.style.transform = `translate(${dx}px, ${dy}px)`;
      } else { this.touch.dragX += e.clientX - q.x; this.touch.dragY += e.clientY - q.y; }
      q.x = e.clientX; q.y = e.clientY;
    });
    const end = (e) => {
      const q = ptrs.get(e.pointerId);
      if (!q) return;
      ptrs.delete(e.pointerId);
      if (q.side === 'l') { this.touch.l.x = this.touch.l.y = 0; if (ring) ring.hidden = true; }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }

  // Fire an action as if its button were pressed (held at least two polls, or for ms).
  // Timed in polls (about 60 a second), not wall-clock: poll() runs inside replays, which must stay deterministic.
  pulse(name, ms = 0) { this.pulses.set(name, { polls: Math.max(2, Math.ceil(ms / 16.7)) }); }

  // Touch button that holds an action while pressed.
  bindButton(el, action) {
    const on = (e) => { e.preventDefault(); this.touch.held.add(action); };
    const off = () => this.touch.held.delete(action);
    el.addEventListener('pointerdown', on);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => el.addEventListener(ev, off));
  }

  // Call once per frame before reading.
  poll() {
    const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
    const p = this.pad;
    p.connected = !!gp;
    if (gp) {
      const ax = gp.axes, B = gp.buttons;
      p.lx = dz(ax[0] || 0); p.ly = dz(ax[1] || 0); p.rx = dz(ax[2] || 0); p.ry = dz(ax[3] || 0);
      p.rxRaw = ax[2] || 0; p.ryRaw = ax[3] || 0;
      // How old the pad's newest report is when we read it (ms): Bluetooth delay shows up here.
      if (gp.timestamp) p.age = Math.max(0, performance.now() - gp.timestamp);
      p.lt = B[6] ? B[6].value : 0; p.rt = B[7] ? B[7].value : 0;
      p.a = !!(B[0] && B[0].pressed);
      p.buttons = B.map((b, i) => (i === 6 || i === 7 ? b.value > 0.5 : b.pressed));
      if (p.buttons.some(Boolean) || Math.abs(p.lx) + Math.abs(p.ly) + Math.abs(p.rx) + Math.abs(p.ry) > 0.3) this.setDevice('pad');
      p.pad = gp;
      readRadio(gp, this.radio, this.radioProfile);
      // An overlay is driving focus with the pad (src/ui/padNav.js): keep its buttons and stick for the
      // overlay (navButtons, navLx/navLy) and give the game nothing, so A on a button never also jumps.
      p.navButtons = p.buttons; p.navLx = ax[0] || 0; p.navLy = ax[1] || 0;
      if (this.padMute) {
        p.lx = p.ly = p.rx = p.ry = p.lt = p.rt = 0; p.rxRaw = p.ryRaw = 0; p.a = false; p.buttons = [];
        const r = this.radio; r.throttle = r.throttleSigned = r.yaw = r.pitch = r.roll = 0;
      }
    } else {
      p.lx = p.ly = p.rx = p.ry = p.lt = p.rt = 0; p.a = false; p.buttons = []; p.navButtons = [];
      const r = this.radio; r.throttle = r.throttleSigned = r.yaw = r.pitch = r.roll = 0;
    }
    this.prev = this.now;
    this.now = new Set();
    const table = { ...ACTIONS.common, ...ACTIONS[this.scheme] };
    for (const [name, m] of Object.entries(table)) {
      if (m.keys?.some((k) => this.keys.has(k)) || m.mouse?.some((b) => this.mouse.has(b)) ||
        m.pad?.some((i) => p.buttons[i]) || this.touch.held.has(name)) this.now.add(name);
    }
    // Gamepad action wheel: RB held past 0.22 s opens it, the right stick points, letting go picks.
    const W = this.radial;
    if (this.scheme === 'human' && !this.hackMode && p.connected) {
      const rb = !!p.buttons[5], t = (this.polls = (this.polls || 0) + 1);
      if (!this.keys.has('KeyG')) this.now.delete('grenade'); // RB is the wheel now; a tap still throws (below)
      if (rb && !W.down) W.down = t;
      if (rb && !W.open && t - W.down > 13) { W.open = true; W.src = 'pad'; W.x = W.y = 0; } // ~0.22 s
      if (W.open && W.src === 'pad') { W.x = p.rx; W.y = p.ry; }
      if (!rb && W.down) {
        if (W.open && W.src === 'pad') { W.open = false; W.pick = 'release'; } else if (!W.open) this.pulse('grenade');
        W.down = 0;
      }
    } else if (W.src === 'pad' && W.open) { W.open = false; W.down = 0; }
    // Photo on the pad: hold View and press Menu. Menu then doesn't pause (until it is let go), and
    // main.js treats the View press as used, so neither the Sparrow nor the redesign opens.
    if (p.buttons[8] && p.buttons[9]) { this.now.add('photo'); this.photoCombo = true; }
    if (this.photoCombo) { if (p.buttons[9]) this.now.delete('menu'); else this.photoCombo = false; }
    // After the wheel block: it drops RB's own grenade press, and must not drop a pulsed one.
    for (const [n, q] of this.pulses) { this.now.add(n); if (--q.polls <= 0) this.pulses.delete(n); }
    // Hack terminal open: X / Y / B answer options 1 / 2 / 3 instead of reload / swap / crouch.
    if (this.hackMode && this.scheme === 'human' && this.device === 'pad') {
      this.now.delete('reload'); this.now.delete('swap'); this.now.delete('crouch');
      [[2, 'weapon1'], [3, 'weapon2'], [1, 'weapon3']].forEach(([i, n]) => { if (p.buttons[i]) this.now.add(n); });
    }
    this.wantLock = this.scheme === 'human';
    if (!this.wantLock && document.pointerLockElement) document.exitPointerLock?.();
  }

  // Gamepad: hold B for half a second to go prone.
  padHoldB(dt) {
    if (this.pad.buttons[1] && !this.hackMode) { this.bHold = (this.bHold || 0) + dt; if (this.bHold > 0.5 && !this.bFired) { this.bFired = true; return true; } }
    else { this.bHold = 0; this.bFired = false; }
    return false;
  }

  // Gamepad Y: a short press swaps weapons (on release), holding it half a second treats wounds.
  padHoldY(dt) {
    const down = !!this.pad.buttons[3] && !this.hackMode;
    let tap = false, hold = false;
    if (down) { this.yHold = (this.yHold || 0) + dt; if (this.yHold > 0.5 && !this.yFired) { this.yFired = true; hold = true; } }
    else { tap = this.yHold > 0 && !this.yFired; this.yHold = 0; this.yFired = false; }
    return { tap, hold };
  }

  held(action) { return this.enabled && this.now.has(action); }
  pressed(action) { return this.now.has(action) && !this.prev.has(action) && (this.enabled || action === 'menu' || action === 'photo'); }
  padPressed(i) { return !!this.pad.buttons[i]; }

  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }

  rumble(strength, ms) {
    const va = this.pad.pad?.vibrationActuator;
    if (va?.playEffect) va.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength }).catch(() => {});
  }

  // On-foot controls.
  human(dt) {
    const k = (c) => (this.keys.has(c) ? 1 : 0);
    const p = this.pad, t = this.touch;
    const mouseK = 0.0022 * this.sensitivity;
    const padK = 2.6 * this.sensitivity * dt;
    const inv = this.invertY ? -1 : 1;
    const wheelPad = this.radial.open && this.radial.src === 'pad' ? 0 : 1; // the stick points at the wheel instead
    const dragK = 0.0062 * this.sensitivity; // radians per CSS pixel of a right-half drag
    const pl = p.connected && wheelPad ? padLook(p.rxRaw || 0, p.ryRaw || 0, dt, this.padLookState, { ...this.padLookOpts, speed: PAD_LOOK.speed * this.padSens }) : { x: 0, y: 0 };
    let lookX = this.lookX * mouseK + pl.x + t.r.x * padK * 1.2 + t.dragX * dragK;
    let lookY = (this.lookY * mouseK + pl.y + t.r.y * padK + t.dragY * dragK) * inv;
    this.lookX = 0; this.lookY = 0; t.dragX = 0; t.dragY = 0;
    if (!this.enabled) return { moveX: 0, moveY: 0, lookX: 0, lookY: 0 };
    const y = this.padHoldY(dt), padY = !!p.buttons?.[3] && !this.hackMode;
    return {
      moveX: clamp(pick(k('KeyD') - k('KeyA'), p.lx, t.l.x), -1, 1),
      moveY: clamp(pick(k('KeyW') - k('KeyS'), -p.ly, -t.l.y), -1, 1),
      lookX, lookY, padLook: !!(pl.x || pl.y),
      fire: this.held('fire'), firePressed: this.pressed('fire'), aim: this.held('aim') || this.aimToggle,
      grenade: this.pressed('grenade'), reload: this.pressed('reload'), reloadHeld: this.held('reload'), swap: (this.pressed('swap') && !padY) || y.tap,
      weapon1: this.pressed('weapon1'), weapon2: this.pressed('weapon2'), weapon3: this.pressed('weapon3'), weapon4: this.pressed('weapon4'), heal: this.pressed('heal') || y.hold,
      jump: this.pressed('jump'), jumpHeld: this.held('jump'), crouch: this.held('crouch') || this.crouchToggle, crouchPressed: this.pressed('crouch'), sprint: this.held('sprint'), flashlight: this.pressed('flashlight'), check: this.pressed('check'),
      prone: this.pressed('prone') || this.padHoldB(dt), melee: this.pressed('melee'), interact: this.held('interact'), interactPressed: this.pressed('interact'),
      lean: (this.held('leanR') ? 1 : 0) - (this.held('leanL') ? 1 : 0),
      kit: this.held('kit'), craft: this.held('craft'),
    };
  }

  // Drone control axes for a locomotion type.
  axes(type) {
    this.lookX = 0; this.lookY = 0;
    if (!this.enabled) return null;
    const k = (c) => (this.keys.has(c) ? 1 : 0);
    const p = this.pad, t = this.touch;
    const boost = this.held('boost');
    let out;
    if (type === 'quad' || type === 'wing') {
      // Pad: Mode 2 via this.radio (left = throttle/yaw, right = pitch/roll, 0.04 deadband, linear throttle).
      const r = this.radio, touchThr = t.l.x !== 0 || t.l.y !== 0;
      out = {
        pitch: pick(k('KeyW') - k('KeyS'), r.pitch, -t.r.y),
        roll: pick(k('KeyD') - k('KeyA'), r.roll, t.r.x),
        yaw: pick(k('KeyE') + k('ArrowRight') - k('KeyQ') - k('ArrowLeft'), r.yaw, t.l.x),
        throttle: pick(k('Space') + k('ArrowUp') - k('KeyC') - k('ArrowDown') - k('ControlLeft'), r.throttleSigned, type === 'wing' ? p.rt - p.lt : 0, -t.l.y),
        thrKey: k('Space') + k('ArrowUp') - k('KeyC') - k('ArrowDown') - k('ControlLeft'),
        thrStick: pick(r.throttleSigned, -t.l.y),
        thr01: touchThr ? Math.max(0, -t.l.y) : p.connected ? r.throttle : 0,
        stickActive: p.connected || touchThr,
      };
    } else if (type === 'sub') {
      out = {
        throttle: pick(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), p.rt - p.lt, -p.ry, -t.r.y),
        steer: pick(k('KeyD') + k('ArrowRight') + k('KeyE') - k('KeyA') - k('ArrowLeft') - k('KeyQ'), p.lx, t.l.x),
        // Pad: A or D-pad up rises, D-pad down dives (B stays redeploy), left stick too.
        dive: pick(k('Space') - k('KeyC') - k('ControlLeft'), (p.a || p.buttons[12] ? 1 : 0) - (p.buttons[13] ? 1 : 0), t.held.has('action') ? 1 : 0, -p.ly),
        action: false,
      };
    } else {
      out = {
        throttle: pick(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), p.rt - p.lt, -p.ry, -t.r.y),
        steer: pick(k('KeyD') + k('ArrowRight') + k('KeyE') - k('KeyA') - k('ArrowLeft') - k('KeyQ'), p.lx, t.l.x),
        action: !!(k('Space') || p.a || t.held.has('action')),
      };
    }
    for (const key of Object.keys(out)) if (typeof out[key] === 'number') out[key] = clamp(out[key], -1, 1);
    out.boost = boost;
    return out;
  }
}

/* Action wheel: a radial menu that folds the less-used on-foot actions into one button.
   Gamepad: hold RB, point the right stick, let go (a quick RB tap still throws a grenade).
   Touch: press the ✦ button and drag toward an item, then lift; or tap ✦ and tap an item.
   Picks fire through input.pulse(), so the game sees an ordinary button press. */
import { wheelIndex, slicePos } from './wheelMath.js';

export const WHEEL_ITEMS = [
  { label: 'Heal', icon: '✚', act: 'heal' },
  { label: 'Grenade', icon: '●', act: 'grenade' },
  { label: 'Gadget', icon: '☁', act: 'kit' },
  { label: 'Next gadget', icon: '☁›', act: 'kit', ms: 450 },
  { label: 'Swap weapon', icon: '⇆', act: 'swap' },
  { label: 'Lantern', icon: '☼', act: 'flashlight' },
  { label: 'Prone', icon: '▁', act: 'prone' },
  { label: 'Launch Sparrow', icon: '⇪', act: 'launch' },
  { label: 'Hood up', icon: '⇄', act: 'deploy' },
  { label: 'Camera', icon: '◉', act: 'view' },
  // Playtest, Dec 2026: these had keyboard keys only (U, O, J), so a pad player had to reach for touch.
  { label: 'Craft gadget', icon: '⚒', act: 'craft', ms: 2600 },
  { label: 'Sentry on/off', icon: '⛨', act: 'sentry' },
  { label: 'Frequency hop', icon: '≋', act: 'hop' },
];

export class ActionWheel {
  constructor(input) {
    this.input = input;
    this.sel = -1;
    const el = this.el = document.createElement('div');
    el.id = 'action-wheel'; el.hidden = true;
    const n = WHEEL_ITEMS.length;
    this.slots = WHEEL_ITEMS.map((it, i) => {
      const s = document.createElement('div');
      s.className = 'aw-item';
      s.innerHTML = `<b>${it.icon}</b><span>${it.label}</span>`;
      const p = slicePos(i, n, 1);
      s.style.setProperty('--x', p.x.toFixed(3)); s.style.setProperty('--y', p.y.toFixed(3));
      s.addEventListener('pointerup', (e) => { e.stopPropagation(); if (this.input.radial.src === 'touch') this.fire(i); });
      el.appendChild(s);
      return s;
    });
    this.label = document.createElement('div'); this.label.className = 'aw-label'; el.appendChild(this.label);
    document.body.appendChild(el);
    // Touch button
    const btn = this.btn = document.createElement('button');
    btn.id = 'btn-wheel'; btn.className = 'hud-btn'; btn.title = 'Action wheel'; btn.textContent = '✦';
    let start = null;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { btn.setPointerCapture(e.pointerId); } catch { /* synthetic or lost pointer */ }
      start = { x: e.clientX, y: e.clientY }; this.drag = false;
      this.open('touch');
    });
    btn.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) > 18) this.drag = true;
      this.input.radial.x = dx / 60; this.input.radial.y = dy / 60;
    });
    const up = () => {
      if (!start) return;
      start = null;
      if (this.drag) { this.drag = false; this.pickCurrent(); } // dragged to an item: take it
      // a tap leaves the wheel open: tap an item, or anywhere else to close
    };
    btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up);
    (document.getElementById('hud') || document.body).appendChild(btn);
    // A tap anywhere else closes a wheel left open by a tap.
    document.addEventListener('pointerdown', (e) => {
      const W = this.input.radial;
      if (W.open && W.src === 'touch' && !this.el.contains(e.target) && e.target !== btn) this.close();
    }, true);
  }

  open(src) { const W = this.input.radial; W.open = true; W.src = src; W.x = W.y = 0; this.sel = -1; }
  close() { const W = this.input.radial; W.open = false; W.src = null; this.sel = -1; }
  fire(i) {
    const it = WHEEL_ITEMS[i];
    this.close();
    if (it) this.input.pulse(it.act, it.ms || 0);
  }
  pickCurrent() { const i = this.sel; if (i >= 0) this.fire(i); else this.close(); }

  // Per frame: show the wheel while open, light the slice it points at, take a released pick.
  update(active) {
    const W = this.input.radial;
    if (!active && W.open) this.close();
    if (W.pick === 'release') { W.pick = null; this.pickCurrent(); }
    const show = active && W.open;
    if (this.el.hidden === show) this.el.hidden = !show;
    if (!show) return;
    const i = wheelIndex(W.x, W.y, WHEEL_ITEMS.length);
    if (i !== this.sel) {
      this.sel = i;
      this.slots.forEach((s, k) => s.classList.toggle('on', k === i));
      this.label.textContent = i >= 0 ? WHEEL_ITEMS[i].label : '';
    }
  }
}

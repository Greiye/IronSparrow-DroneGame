/* Gamepad navigation for every overlay outside the main menu (the main menu has its own, menuView.js).
   Playtest, Dec 2026: "not completely gamepad friendly, I had to switch between touch and gamepad".
   The road map, stash, Sparrow builder, loadout, character maker, workbench, scoreboard, mission end
   and death screen had no pad support at all.

   Spatial focus: D-pad or left stick moves to the nearest control in that direction; A presses it;
   left/right on a select or slider changes it; B (or Start) takes the overlay's own way out.
   The geometry (nearest) is pure and unit tested; the rest is a thin DOM layer. */
import { padCommand } from './menuNav.js';

// Topmost first: when two are open (stash over mission end) the first visible one wins.
// back: the button B presses; none = Escape is dispatched (the overlay's own key handler closes it).
export const PAD_OVERLAYS = [
  { sel: '#roads' },
  { sel: '#stash', back: '.st-done' },
  { sel: '#maker', back: '#btn-mk-close' },
  { sel: '#builder', back: '#b-close' },
  { sel: '#loadout', back: '#lo-close' },
  { sel: '#gunsmith', back: '#gs-close' },
  { sel: '#scoreboard', back: '#btn-sb-close' },
  { sel: '#mission-end', back: null },
  { sel: '#dead', back: null },
];

const FOCUSABLE = 'button:not([disabled]), select:not([disabled]), input:not([disabled]):not([type=hidden]), summary, a[href], [tabindex]:not([tabindex="-1"]), .rn.open';

// Rects { x, y, w, h }; from: the focused rect (or null); dir: 'up' | 'down' | 'left' | 'right'.
// Returns the index of the best candidate in that direction, or -1. A candidate must lie mostly
// beyond the focused one's edge; the score favours the straight-ahead axis (sideways counts double).
export function nearest(from, rects, dir) {
  if (!from) return rects.length ? 0 : -1;
  const cx = from.x + from.w / 2, cy = from.y + from.h / 2;
  let best = -1, score = Infinity;
  rects.forEach((r, i) => {
    if (r === from) return;
    const rx = r.x + r.w / 2, ry = r.y + r.h / 2;
    const dx = rx - cx, dy = ry - cy;
    let ahead, side;
    if (dir === 'down') { ahead = dy; side = dx; if (r.y + r.h * 0.5 <= from.y + from.h) return; }
    else if (dir === 'up') { ahead = -dy; side = dx; if (r.y + r.h * 0.5 >= from.y) return; }
    else if (dir === 'right') { ahead = dx; side = dy; if (r.x + r.w * 0.5 <= from.x + from.w) return; }
    else { ahead = -dx; side = dy; if (r.x + r.w * 0.5 >= from.x) return; }
    if (ahead <= 0) return;
    const s = ahead + Math.abs(side) * 2;
    if (s < score) { score = s; best = i; }
  });
  return best;
}

export function createPadNav(doc = document) {
  let prev = [], stickHeld = 0, stickT = 0, last = null, holding = false;
  const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const active = () => {
    for (const o of PAD_OVERLAYS) { const el = doc.querySelector(o.sel); if (visible(el)) return { ...o, el }; }
    return null;
  };
  const items = (root) => [...root.querySelectorAll(FOCUSABLE)].filter(visible);
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const mark = (el) => {
    if (last && last !== el) last.classList.remove('pad-focus');
    last = el;
    if (!el) return;
    el.classList.add('pad-focus');
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const focusDefault = (o) => {
    const list = items(o.el);
    mark(list.find((x) => x.matches('.primary, .road, .st-done')) || list[0] || null);
  };
  function adjust(el, d) {
    if (el.tagName === 'SELECT') { const n = el.options.length; if (!n) return false; el.selectedIndex = (el.selectedIndex + d + n) % n; }
    else if (el.matches('input[type=range]')) {
      el.value = String(Math.min(+el.max, Math.max(+el.min, +el.value + d * (+el.step || 1))));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else return false;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function run(cmd, o) {
    const list = items(o.el);
    const cur = doc.activeElement && o.el.contains(doc.activeElement) && visible(doc.activeElement) ? doc.activeElement : null;
    if (!cur && cmd !== 'back') { focusDefault(o); return; }
    switch (cmd) {
      case 'left': case 'right':
        if (adjust(cur, cmd === 'right' ? 1 : -1)) return;
      // fall through: move focus sideways
      case 'up': case 'down': {
        const rects = list.map(rectOf), from = rectOf(cur);
        const i = nearest(from, rects.map((r, k) => (list[k] === cur ? from : r)), cmd);
        if (i >= 0) mark(list[i]);
        return;
      }
      case 'select':
        if (cur.tagName === 'SELECT') adjust(cur, 1);
        else if (cur.tagName === 'SUMMARY') cur.parentElement.open = !cur.parentElement.open;
        else if (!cur.matches('input[type=range], input[type=text], input[type=password]')) cur.click();
        return;
      case 'back': case 'start': {
        const b = o.back ? o.el.querySelector(o.back) : null;
        if (b && visible(b)) b.click();
        else if (o.back !== null) doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        return;
      }
    }
  }
  // Called every frame with the pad's buttons and left stick. Returns true while an overlay holds the pad.
  function update(buttons = [], lx = 0, ly = 0, now = performance.now()) {
    const o = active();
    if (!o) {
      prev = buttons.slice(); stickHeld = 0;
      if (last) { last.classList.remove('pad-focus'); last = null; }
      // The button that closed the overlay is still down: keep the game off it until it is let go,
      // or B that pressed Done also crouches.
      if (holding && buttons.some(Boolean)) return true;
      holding = false;
      return false;
    }
    holding = true;
    const b = buttons.slice();
    const dir = Math.abs(ly) > 0.6 ? (ly < 0 ? 12 : 13) : Math.abs(lx) > 0.6 ? (lx < 0 ? 14 : 15) : 0;
    if (dir) {
      if (stickHeld !== dir) { stickHeld = dir; stickT = now + 380; b[dir] = true; prev[dir] = false; }
      else if (now >= stickT) { stickT = now + 130; b[dir] = true; prev[dir] = false; }
    } else stickHeld = 0;
    const cmd = padCommand(prev, b);
    prev = buttons.slice();
    if (cmd && cmd !== 'tabPrev' && cmd !== 'tabNext') run(cmd, o);
    else if (!last || !o.el.contains(last)) { const any = items(o.el); if (any.length && (b.some(Boolean))) focusDefault(o); }
    return true;
  }
  return { update, active, nearest };
}

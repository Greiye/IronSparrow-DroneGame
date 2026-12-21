// Main menu, DOM side: shows the screen and tab that src/ui/menuNav.js says, and drives it with mouse,
// keyboard and gamepad. Every pane and control in index.html keeps its id, so main.js reads and writes
// the settings exactly as before.
//   Mouse / touch  click a choice or a tab. No hover switching: panes only change when asked.
//   Keyboard       ↑ / ↓ move through the title choices and tab lists, Enter selects, Esc or Backspace goes
//                  back, Q / E (or PgUp / PgDn) switch tabs.
//   Gamepad        D-pad or left stick moves, A selects (cycles a dropdown, flips a checkbox), ◀ / ▶ adjust
//                  sliders and dropdowns, B goes back, LB / RB switch tabs, Start resumes or takes the
//                  highlighted primary choice.
import { SCREENS, createNav, titleItems, defaultTitleItem, stepIndex, padCommand } from './menuNav.js';

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([type=hidden]):not([disabled]), select:not([disabled]), summary, textarea';
const visible = (el) => !!el && !el.hidden && el.offsetParent !== null && !el.closest('[hidden]');
const typingIn = (el) => !!el?.matches?.('input[type=text], input[type=password], input:not([type]), textarea');

/**
 * opts.state()       -> { running, hasRun, hub } for the title screen
 * opts.actions       -> { resume, continue, new, leave } called for the matching title choice
 * opts.remember(tabs) saves the open tab per screen (settings.menuTabs)
 * opts.onChange()     after any screen or tab change (summaries, sounds)
 */
export function mountMenu({ doc = document, state, actions = {}, remembered = {}, remember = () => {}, onChange = () => {} } = {}) {
  const root = doc.getElementById('menu');
  const nav = createNav(remembered);
  const screens = [...root.querySelectorAll('.ms[data-screen]')];
  let padPrev = [], stickHeld = 0, stickT = 0;

  const screenEl = (k = nav.screen) => screens.find((s) => s.dataset.screen === k);
  const tabsOf = (k = nav.screen) => [...(screenEl(k)?.querySelectorAll('.ms-tab[role=tab]') || [])];

  function syncTitle() {
    const st = state();
    const want = new Set(titleItems(st).map((i) => i.id));
    for (const b of root.querySelectorAll('.ms-title [data-item]')) {
      b.hidden = !want.has(b.dataset.item);
      b.classList.toggle('primary-item', !!titleItems(st).find((i) => i.id === b.dataset.item)?.primary);
    }
    const hub = root.querySelector('#hub-back'); if (hub) hub.hidden = !want.has('hub');
    const paused = root.querySelector('#ms-paused'); if (paused) paused.hidden = !st.running;
    root.classList.toggle('is-paused', !!st.running);
  }

  function render({ focus = true } = {}) {
    const k = nav.screen;
    root.dataset.screen = k;
    for (const s of screens) s.hidden = s.dataset.screen !== k;
    for (const [sk, s] of Object.entries(SCREENS)) {
      if (!s.tabs.length) continue;
      const cur = nav.tab(sk);
      for (const t of tabsOf(sk)) { const on = t.dataset.tab === cur; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; }
      for (const p of screenEl(sk).querySelectorAll('.ms-pane')) p.hidden = p.dataset.pane !== cur;
    }
    syncTitle();
    if (focus) focusDefault();
    onChange(k, nav.tab());
  }

  function focusDefault() {
    if (root.hidden) return;
    requestAnimationFrame(() => {
      if (nav.screen === 'title') {
        const id = defaultTitleItem(state());
        const el = root.querySelector(`.ms-title [data-item="${id}"]`);
        (visible(el) ? el : titleChoices()[0])?.focus({ preventScroll: true });
      } else tabsOf().find((t) => t.getAttribute('aria-selected') === 'true')?.focus({ preventScroll: true });
    });
  }

  const titleChoices = () => [...root.querySelectorAll('.ms-title .ms-item')].filter(visible);
  const focusables = () => [...(screenEl()?.querySelectorAll(FOCUSABLE) || [])].filter((e) => visible(e) && (e.getAttribute('role') !== 'tab' || e.tabIndex === 0));

  function open(k, tab) { nav.open(k, tab); remember(nav.tabs()); render(); }
  function back() { if (!nav.back()) return false; render(); return true; }
  function home({ focus = true } = {}) { nav.home(); render({ focus }); }
  function setTab(id, { focus = true } = {}) {
    if (!nav.setTab(id)) return;
    remember(nav.tabs()); render({ focus: false });
    const pane = screenEl().querySelector('.ms-panes'); if (pane) pane.scrollTop = 0;
    if (focus) tabsOf().find((t) => t.dataset.tab === id)?.focus({ preventScroll: true });
  }
  function stepTab(d) {
    const list = SCREENS[nav.screen].tabs; if (!list.length) return;
    const i = list.findIndex((t) => t.id === nav.tab());
    setTab(list[stepIndex(i, d, list.length)].id);
  }

  // Moves focus through a list (title choices, a tab list, or everything on the screen).
  function moveFocus(d, list = null) {
    const items = list || (nav.screen === 'title' ? titleChoices() : focusables());
    const i = stepIndex(items.indexOf(doc.activeElement), d, items.length);
    if (i < 0) return;
    const el = items[i];
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest' });
    if (el.getAttribute('role') === 'tab') setTab(el.dataset.tab);
  }

  // ---- mouse / touch ----
  for (const b of root.querySelectorAll('.ms-title [data-item]')) {
    const id = b.dataset.item;
    if (id === 'options' || id === 'codex') b.addEventListener('click', () => open(id));
    else if (id === 'versions' || id === 'credits') b.addEventListener('click', () => open('about', id));
    else if (id === 'new') b.addEventListener('click', () => (actions.new ? actions.new() : open('prep')));
  }
  for (const s of screens) {
    for (const t of s.querySelectorAll('.ms-tab[role=tab]')) t.addEventListener('click', () => setTab(t.dataset.tab));
    s.querySelector('.ms-back')?.addEventListener('click', () => back());
  }

  // ---- keyboard ----
  // On the document, so Esc still works after a click on empty space leaves focus on <body>.
  doc.addEventListener('keydown', (e) => {
    if (root.hidden || e.defaultPrevented) return;
    if (!root.contains(e.target) && e.target !== doc.body && e.target !== doc.documentElement) return;
    const t = e.target, typing = typingIn(t), inSelect = t?.tagName === 'SELECT', inRange = t?.matches?.('input[type=range]');
    const role = t?.getAttribute?.('role');
    if ((e.key === 'Escape' || (e.key === 'Backspace' && !typing)) && !state().running) {
      // While a game runs, Esc reaches the game loop (input action "menu"), which calls back() itself.
      if (back()) e.preventDefault();
      return;
    }
    if (typing) return;
    if (nav.screen === 'title' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); moveFocus(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (role === 'tab') {
      const vertical = t.closest('[aria-orientation=vertical]');
      const [prevK, nextK] = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
      if (e.key === prevK || e.key === nextK) { e.preventDefault(); stepTab(e.key === nextK ? 1 : -1); return; }
      if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const l = tabsOf(); setTab(l[e.key === 'Home' ? 0 : l.length - 1].dataset.tab); return; }
      if (vertical && e.key === 'ArrowRight') { e.preventDefault(); const f = focusables().find((x) => x.closest('.ms-pane')); f?.focus(); return; }
    }
    if (inSelect || inRange) return;
    if (e.key === 'q' || e.key === 'e' || e.key === 'PageUp' || e.key === 'PageDown') {
      if (!SCREENS[nav.screen].tabs.length) return;
      e.preventDefault(); stepTab(e.key === 'e' || e.key === 'PageDown' ? 1 : -1);
    }
  });

  // ---- gamepad (called every frame by the game loop while the menu is up) ----
  // buttons: booleans by standard-mapping index; lx, ly: left stick. Returns the command it ran, if any.
  function pad(buttons = [], lx = 0, ly = 0, now = performance.now()) {
    const b = buttons.slice();
    // The left stick acts as a D-pad, with a held-key repeat.
    const dir = Math.abs(ly) > 0.6 ? (ly < 0 ? 12 : 13) : Math.abs(lx) > 0.6 ? (lx < 0 ? 14 : 15) : 0;
    if (dir) {
      if (stickHeld !== dir) { stickHeld = dir; stickT = now + 380; b[dir] = true; padPrev[dir] = false; }
      else if (now >= stickT) { stickT = now + 120; b[dir] = true; padPrev[dir] = false; }
    } else stickHeld = 0;
    const cmd = padCommand(padPrev, b);
    padPrev = buttons.slice();
    if (!cmd || root.hidden) return null;
    run(cmd);
    return cmd;
  }

  function adjust(el, d) {
    if (el.tagName === 'SELECT') {
      const n = el.options.length; if (!n) return;
      el.selectedIndex = (el.selectedIndex + d + n) % n;
    } else if (el.matches('input[type=range]')) {
      const step = +el.step || 1;
      el.value = String(Math.min(+el.max, Math.max(+el.min, +el.value + d * step)));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else return false;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function run(cmd) {
    const el = doc.activeElement && root.contains(doc.activeElement) && visible(doc.activeElement) ? doc.activeElement : null;
    switch (cmd) {
      case 'up': case 'down': {
        if (!el) { focusDefault(); return; }
        const vtabs = el.getAttribute('role') === 'tab' && el.closest('[aria-orientation=vertical]');
        if (vtabs) stepTab(cmd === 'down' ? 1 : -1); else moveFocus(cmd === 'down' ? 1 : -1);
        return;
      }
      case 'left': case 'right': {
        const d = cmd === 'right' ? 1 : -1;
        if (el && adjust(el, d)) return;
        if (el?.getAttribute('role') === 'tab' && !el.closest('[aria-orientation=vertical]')) stepTab(d);
        else if (el?.getAttribute('role') === 'tab' && d > 0) focusables().find((x) => x.closest('.ms-pane'))?.focus();
        else if (el?.closest('.ms-pane') && d < 0 && nav.screen === 'prep') tabsOf().find((t) => t.tabIndex === 0)?.focus();
        return;
      }
      case 'select':
        if (!el) { focusDefault(); return; }
        if (el.tagName === 'SELECT') adjust(el, 1);
        else if (el.tagName === 'SUMMARY') el.parentElement.open = !el.parentElement.open;
        else if (!el.matches('input[type=range], input[type=text], input[type=password]')) el.click();
        return;
      case 'back':
        if (!back() && state().running) actions.resume?.();
        return;
      case 'tabPrev': case 'tabNext': stepTab(cmd === 'tabNext' ? 1 : -1); return;
      case 'start':
        if (state().running) return; // the game loop's "menu" action (Start / Esc) already toggles the pause menu
        if (nav.screen === 'prep') { doc.getElementById('btn-play')?.click(); return; }
        if (nav.screen === 'title') root.querySelector(`.ms-title [data-item="${defaultTitleItem(state())}"]`)?.click();
        else back();
        return;
    }
  }

  render({ focus: false });
  return { nav, open, back, home, setTab, stepTab, pad, run, sync: syncTitle, render, focusDefault, get screen() { return nav.screen; } };
}

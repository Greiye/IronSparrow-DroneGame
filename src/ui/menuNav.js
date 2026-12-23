// Main menu structure and navigation, kept free of the DOM so it can be unit tested.
// Mike 2026-12-16: the old menu "feels outdated now and doesn't seem to flow well". The flat list of
// eleven sections becomes a title screen with a few big choices, and three focused screens behind it:
//   Title    Continue / New run / Options / Codex / Test a building / Back to Artheria   (paused: Resume / Options / Codex / Leave)
//   Prepare  Falconer · Sparrow · Mission · World · Machines · Co-op, then Deploy
//   Options  Game · Controls · Display · Graphics · Audio
//   Codex    Codex · Scrying-slate (and the Prologue)
//   About    Versions · Credits (title only)
// Tab ids are the data-pane names of the existing panes in index.html, so every control keeps its id.

export const SCREENS = {
  title: { title: 'Iron Sparrow', tabs: [] },
  prep: {
    title: 'Prepare the run',
    tabs: [
      { id: 'operator', label: 'Falconer' },
      { id: 'drone', label: 'Sparrow' },
      { id: 'mission', label: 'Mission' },
      { id: 'world', label: 'World' },
      { id: 'machines', label: 'Machines' },
      { id: 'mp', label: 'Co-op' },
    ],
  },
  options: {
    title: 'Options',
    tabs: [
      { id: 'settings', label: 'Game' },
      { id: 'controls', label: 'Controls' },
      { id: 'display', label: 'Display' },
      { id: 'graphics', label: 'Graphics' },
      { id: 'audio', label: 'Audio' },
    ],
  },
  codex: {
    title: 'Codex',
    tabs: [
      { id: 'wiki', label: 'Codex' },
      { id: 'slate', label: 'Scrying-slate' },
    ],
  },
  // Versions (changelog per update) and Credits, from src/ui/changelog.js. Title only, not the pause menu.
  about: {
    title: 'Versions & credits',
    tabs: [
      { id: 'versions', label: 'Versions' },
      { id: 'credits', label: 'Credits' },
    ],
  },
};

/** The screen a pane lives on, or null. */
export function screenOfPane(pane) {
  for (const [k, s] of Object.entries(SCREENS)) if (s.tabs.some((t) => t.id === pane)) return k;
  return null;
}

/**
 * The title screen's choices, in order, for the current state.
 * running: a game is in progress (this is the pause menu). hasRun: a saved run can be continued.
 * hub: opened from the Artheria hub portal (shows Back to Artheria).
 * The first item with primary=true is where focus lands.
 */
export function titleItems({ running = false, hasRun = false, hub = false, intro = false } = {}) {
  if (running) {
    return [
      { id: 'resume', label: 'Resume', primary: true },
      { id: 'photo', label: 'Photo' },                          // the world behind the menu
      { id: 'repro', label: 'Copy link to this spot' },         // ?repro= (src/core/repro.js)
      ...(intro ? [{ id: 'skip', label: 'Skip intro' }] : []),   // only while the cold open plays
      { id: 'options', label: 'Options' },
      { id: 'codex', label: 'Codex' },
      { id: 'leave', label: 'Leave run' },
    ];
  }
  const items = [];
  if (hasRun) items.push({ id: 'continue', label: 'Continue', primary: true });
  items.push({ id: 'new', label: 'New run', primary: !hasRun });
  items.push({ id: 'options', label: 'Options' }, { id: 'codex', label: 'Codex' });
  items.push({ id: 'building', label: 'Test a building' });
  items.push({ id: 'versions', label: 'Versions' });
  if (hub) items.push({ id: 'hub', label: 'Back to Artheria' });
  items.push({ id: 'credits', label: 'Credits' }); // Mike: credits are the bottom-most entry
  return items;
}

/** The item focus should land on when the title screen opens. */
export function defaultTitleItem(state) {
  const items = titleItems(state);
  return (items.find((i) => i.primary) || items[0]).id;
}

/**
 * Screen stack with a remembered tab per screen.
 * remembered: { prep: 'mission', ... } from settings, so the menu reopens where the player left it.
 */
export function createNav(remembered = {}) {
  const tabs = {};
  for (const [k, s] of Object.entries(SCREENS)) {
    const want = remembered?.[k];
    tabs[k] = s.tabs.some((t) => t.id === want) ? want : s.tabs[0]?.id ?? null;
  }
  const stack = ['title'];
  const nav = {
    get screen() { return stack[stack.length - 1]; },
    get depth() { return stack.length; },
    tab(screen = nav.screen) { return tabs[screen]; },
    tabs: () => ({ ...tabs }),
    /** Opens a screen on top of the current one (no-op if it is already showing). */
    open(screen, tab) {
      if (!SCREENS[screen]) throw new Error(`unknown menu screen: ${screen}`);
      if (screen === 'title') { stack.length = 1; return nav.screen; }
      if (nav.screen !== screen) stack.push(screen);
      if (tab != null) nav.setTab(tab);
      return nav.screen;
    },
    /** Goes back one screen. False when already on the title (the caller decides: resume, or nothing). */
    back() {
      if (stack.length <= 1) return false;
      stack.pop();
      return true;
    },
    home() { stack.length = 1; },
    setTab(id, screen = nav.screen) {
      if (!SCREENS[screen]?.tabs.some((t) => t.id === id)) return false;
      tabs[screen] = id;
      return true;
    },
    /** Next / previous tab on the current screen, wrapping. Returns the new tab id or null. */
    stepTab(d) {
      const list = SCREENS[nav.screen].tabs;
      if (!list.length) return null;
      const i = list.findIndex((t) => t.id === tabs[nav.screen]);
      const next = list[(i + d + list.length) % list.length].id;
      tabs[nav.screen] = next;
      return next;
    },
  };
  return nav;
}

/** Index of the next item when moving focus by d through n items, wrapping. -1 if there are none. */
export function stepIndex(i, d, n) {
  if (n <= 0) return -1;
  if (i < 0) return d > 0 ? 0 : n - 1;
  return (i + d + n) % n;
}

/**
 * Gamepad buttons pressed this frame (standard mapping) to one menu command, or null.
 * prev / now: arrays of booleans by button index. Stick values arrive as virtual buttons from the caller.
 */
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
export function padCommand(prev = [], now = []) {
  const hit = (i) => !!now[i] && !prev[i];
  if (hit(PAD.START)) return 'start';
  if (hit(PAD.A)) return 'select';
  if (hit(PAD.B)) return 'back';
  if (hit(PAD.LB)) return 'tabPrev';
  if (hit(PAD.RB)) return 'tabNext';
  if (hit(PAD.UP)) return 'up';
  if (hit(PAD.DOWN)) return 'down';
  if (hit(PAD.LEFT)) return 'left';
  if (hit(PAD.RIGHT)) return 'right';
  return null;
}

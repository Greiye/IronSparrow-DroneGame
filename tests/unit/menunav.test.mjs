/* Main menu structure and navigation (src/ui/menuNav.js), plus a check that index.html matches it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCREENS, screenOfPane, titleItems, defaultTitleItem, createNav, stepIndex, padCommand, PAD } from '../../src/ui/menuNav.js';

const ids = (items) => items.map((i) => i.id);
const ALL_PANES = ['operator', 'drone', 'mission', 'world', 'machines', 'mp', 'settings', 'controls', 'display', 'graphics', 'audio', 'wiki', 'slate', 'versions', 'credits'];

test('every one of the old menu sections lives on exactly one screen', () => {
  for (const p of ALL_PANES) assert.ok(screenOfPane(p), `${p} has no screen`);
  const all = Object.values(SCREENS).flatMap((s) => s.tabs.map((t) => t.id));
  assert.deepEqual([...all].sort(), [...ALL_PANES].sort());
  assert.equal(screenOfPane('nope'), null);
  assert.equal(screenOfPane('mission'), 'prep');
  assert.equal(screenOfPane('controls'), 'options');
  assert.equal(screenOfPane('slate'), 'codex');
  assert.equal(screenOfPane('credits'), 'about');
});

test('title choices: first visit leads with New run', () => {
  assert.deepEqual(ids(titleItems({})), ['new', 'options', 'codex', 'building', 'versions', 'credits']);
  assert.equal(defaultTitleItem({}), 'new');
});

test('title choices: a saved run leads with Continue, New run stays', () => {
  assert.deepEqual(ids(titleItems({ hasRun: true })), ['continue', 'new', 'options', 'codex', 'building', 'versions', 'credits']);
  assert.equal(defaultTitleItem({ hasRun: true }), 'continue');
  assert.equal(titleItems({ hasRun: true }).filter((i) => i.primary).length, 1);
});

test('title choices: Back to Artheria only for hub arrivals, Credits stays the bottom-most entry', () => {
  assert.deepEqual(ids(titleItems({ hub: true })), ['new', 'options', 'codex', 'building', 'versions', 'hub', 'credits']);
  assert.ok(!ids(titleItems({ hub: true, running: true })).includes('hub'));
});

test('pause menu: Resume first, Leave last, no New run', () => {
  const st = { running: true, hasRun: true };
  assert.deepEqual(ids(titleItems(st)), ['resume', 'photo', 'repro', 'options', 'codex', 'leave']);
  assert.equal(defaultTitleItem(st), 'resume');
});

test('pause menu during the intro: Skip intro right after Resume, and only then', () => {
  assert.deepEqual(ids(titleItems({ running: true, intro: true })), ['resume', 'photo', 'repro', 'skip', 'options', 'codex', 'leave']);
  assert.equal(defaultTitleItem({ running: true, intro: true }), 'resume');
  assert.ok(!ids(titleItems({ intro: true })).includes('skip'), 'no Skip intro on the title screen');
});

test('nav: open, back and home', () => {
  const nav = createNav();
  assert.equal(nav.screen, 'title');
  assert.equal(nav.back(), false, 'back on the title is the caller\'s call');
  nav.open('prep');
  assert.equal(nav.screen, 'prep');
  assert.equal(nav.depth, 2);
  nav.open('prep');
  assert.equal(nav.depth, 2, 'opening the showing screen again does not stack');
  nav.open('options');
  assert.equal(nav.depth, 3);
  assert.equal(nav.back(), true);
  assert.equal(nav.screen, 'prep');
  nav.home();
  assert.equal(nav.screen, 'title');
  nav.open('codex');
  nav.open('title');
  assert.equal(nav.depth, 1);
  assert.throws(() => nav.open('stash'));
});

test('nav: tabs default to the first, can be set, and wrap', () => {
  const nav = createNav();
  assert.equal(nav.tab('prep'), 'operator');
  nav.open('prep', 'mission');
  assert.equal(nav.tab(), 'mission');
  assert.equal(nav.setTab('graphics'), false, 'a tab from another screen is refused');
  assert.equal(nav.tab(), 'mission');
  assert.equal(nav.stepTab(1), 'world');
  nav.setTab('mp');
  assert.equal(nav.stepTab(1), 'operator');
  assert.equal(nav.stepTab(-1), 'mp');
  nav.home();
  assert.equal(nav.stepTab(1), null, 'the title has no tabs');
});

test('nav: remembered tabs come back, bad ones fall back', () => {
  const nav = createNav({ prep: 'world', options: 'controls', codex: 'bogus' });
  assert.equal(nav.tab('prep'), 'world');
  assert.equal(nav.tab('options'), 'controls');
  assert.equal(nav.tab('codex'), 'wiki');
  const saved = nav.tabs();
  saved.prep = 'mp';
  assert.equal(nav.tab('prep'), 'world', 'tabs() is a copy');
});

test('stepIndex wraps and handles no focus', () => {
  assert.equal(stepIndex(0, 1, 3), 1);
  assert.equal(stepIndex(2, 1, 3), 0);
  assert.equal(stepIndex(0, -1, 3), 2);
  assert.equal(stepIndex(-1, 1, 3), 0);
  assert.equal(stepIndex(-1, -1, 3), 2);
  assert.equal(stepIndex(0, 1, 0), -1);
});

test('padCommand fires on press, not hold', () => {
  const press = (i) => { const a = []; a[i] = true; return a; };
  assert.equal(padCommand([], press(PAD.A)), 'select');
  assert.equal(padCommand(press(PAD.A), press(PAD.A)), null);
  assert.equal(padCommand([], press(PAD.B)), 'back');
  assert.equal(padCommand([], press(PAD.START)), 'start');
  assert.equal(padCommand([], press(PAD.LB)), 'tabPrev');
  assert.equal(padCommand([], press(PAD.RB)), 'tabNext');
  assert.equal(padCommand([], press(PAD.UP)), 'up');
  assert.equal(padCommand([], press(PAD.DOWN)), 'down');
  assert.equal(padCommand([], press(PAD.LEFT)), 'left');
  assert.equal(padCommand([], press(PAD.RIGHT)), 'right');
  assert.equal(padCommand([], []), null);
});

test('index.html has a tab and a pane for every screen tab, on the right screen', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  for (const [screen, s] of Object.entries(SCREENS)) {
    if (!s.tabs.length) continue;
    const start = html.indexOf(`data-screen="${screen}"`, html.indexOf('id="menu"'));
    assert.ok(start > 0, `no section for ${screen}`);
    const end = html.indexOf('<section class="ms', start + 10);
    const block = html.slice(start, end < 0 ? undefined : end);
    for (const t of s.tabs) {
      assert.match(block, new RegExp(`id="mt-${t.id}"[^>]*data-tab="${t.id}"`), `tab ${t.id}`);
      assert.match(block, new RegExp(`id="mp-${t.id}"[^>]*data-pane="${t.id}"`), `pane ${t.id}`);
    }
  }
  for (const id of ['btn-new', 'btn-continue', 'btn-resume', 'btn-skip-intro', 'btn-options', 'btn-codex', 'btn-leave', 'btn-play', 'btn-prologue', 'hub-slot', 'menu-msg']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
});

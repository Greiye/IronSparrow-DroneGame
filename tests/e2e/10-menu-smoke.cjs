// Main menu flow (src/ui/menuView.js): title → Prepare → Deploy, Options and Codex screens, keyboard,
// the pause menu, and the Back to Artheria link. MENU_SHOTS=dir saves screenshots of each screen.
const fs = require('node:fs');
const path = require('node:path');

const PANES = { prep: ['operator', 'drone', 'mission', 'world', 'machines', 'mp'], options: ['settings', 'controls', 'display', 'graphics', 'audio'], codex: ['wiki', 'slate'] };

module.exports = async (t) => {
  const shots = process.env.MENU_SHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (page, name) => { if (shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };

  const { page, errors } = await t.open();
  const ui = () => page.evaluate(() => {
    const m = document.querySelector('#menu');
    const shown = [...m.querySelectorAll('.ms-title [data-item]')].filter((b) => !b.hidden).map((b) => b.dataset.item);
    const pane = m.querySelector('.ms:not([hidden]) .ms-pane:not([hidden])')?.dataset.pane || null;
    return { screen: m.dataset.screen, hidden: m.hidden, shown, pane, focus: document.activeElement?.id || document.activeElement?.dataset?.tab || null };
  });
  const settle = () => page.waitForTimeout(120);

  // Title: a first visit leads with New run.
  let s = await ui();
  t.check(s.screen === 'title' && !s.hidden, 'menu opens on the title screen', s);
  t.check(JSON.stringify(s.shown) === JSON.stringify(['new', 'options', 'codex', 'building', 'versions', 'credits']), 'title shows New run, Options, Codex, Test a building, Versions, Credits (last)', s.shown);
  t.check(await page.evaluate(() => document.querySelector('#btn-new').classList.contains('primary-item')), 'New run is the highlighted choice');
  t.check(await page.evaluate(() => { const r = document.querySelector('#menu > .ms-title').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; }), 'title fits a 960x540 window');
  await shot(page, 'title');

  // Keyboard on the title: ↓ moves, Enter opens, Q/E switch tabs, Esc goes back.
  await page.focus('#btn-new');
  await page.keyboard.press('ArrowDown'); await settle();
  t.check((await ui()).focus === 'btn-options', 'arrow down moves to Options', await ui());
  await page.keyboard.press('Enter'); await settle();
  s = await ui();
  t.check(s.screen === 'options' && s.pane === 'settings', 'Enter opens Options on the Game tab', s);
  await page.keyboard.press('e'); await settle();
  t.check((await ui()).pane === 'controls', 'E switches to the next tab', await ui());
  await page.keyboard.press('Escape'); await settle();
  t.check((await ui()).screen === 'title', 'Esc goes back to the title', await ui());

  // Every pane is reachable by clicking its tab.
  for (const [screen, panes] of Object.entries(PANES)) {
    await page.click(`#btn-${screen === 'prep' ? 'new' : screen}`); await settle();
    t.check((await ui()).screen === screen, `${screen} screen opens from the title`, await ui());
    for (const p of panes) {
      await page.click(`#mt-${p}`); await settle();
      const v = await page.evaluate((id) => { const el = document.getElementById(`mp-${id}`); return !el.hidden && el.offsetParent !== null; }, p);
      t.check(v, `pane ${p} shows on ${screen}`);
      if (p === panes[0]) await shot(page, `${screen}-${p}`);
    }
    if (screen === 'codex') t.check(await page.isVisible('#btn-prologue'), 'Prologue is on the Codex screen');
    if (screen === 'prep') {
      t.check(await page.isVisible('#btn-play'), 'Deploy is on the Prepare screen');
      const ready = await page.textContent('#ms-ready');
      t.check(ready && ready.trim().length > 0, 'Prepare screen sums up the run', ready);
    }
    await page.click(`.ms[data-screen="${screen}"] .ms-back`); await settle();
    t.check((await ui()).screen === 'title', `Back from ${screen}`, await ui());
  }

  // The open tab is remembered across reloads.
  await page.click('#btn-new'); await page.click('#mt-world'); await settle();
  await page.reload();
  await page.waitForFunction(() => window.__game && document.querySelector('#loading').hidden, null, { timeout: 120000 });
  await page.click('#btn-new'); await settle();
  t.check((await ui()).pane === 'world', 'Prepare reopens on the last tab', await ui());
  await page.click('.ms[data-screen="prep"] .ms-back');

  // Deploy from Prepare, then Esc opens the pause menu.
  await page.click('#btn-new'); await settle();
  await t.startGame(page);
  await page.keyboard.down('Escape'); await page.waitForTimeout(200); await page.keyboard.up('Escape');
  await page.waitForFunction(() => !document.querySelector('#menu').hidden, null, { timeout: 10000 });
  s = await ui();
  t.check(s.screen === 'title' && JSON.stringify(s.shown) === JSON.stringify(['resume', 'photo', 'repro', 'options', 'codex', 'leave']), 'pause menu: Resume, Photo, Copy link, Options, Codex, Leave', s);
  t.check(await page.isVisible('#ms-paused'), 'pause menu says Paused');
  t.check(await page.evaluate(() => { const r = document.querySelector('#btn-leave').getBoundingClientRect(); return r.bottom <= innerHeight + 1; }), 'Leave run is on screen in the pause menu');
  await shot(page, 'paused');
  // Mid-run the page renders the ward behind the menu, and on CI's software GL a frame can take seconds:
  // click without Playwright's post-click wait and give the screen time to change.
  const slowClick = (sel) => page.click(sel, { noWaitAfter: true, timeout: 90000 });
  await slowClick('#btn-options');
  await page.waitForFunction(() => document.querySelector('#menu').dataset.screen === 'options', null, { timeout: 60000 }).catch(() => {});
  t.check((await ui()).screen === 'options', 'Options opens mid-run', await ui());
  await page.keyboard.down('Escape'); await page.waitForTimeout(200); await page.keyboard.up('Escape'); await settle();
  s = await ui();
  t.check(!s.hidden && s.screen === 'title', 'Esc in Options goes back to the pause menu, not the game', s);
  await slowClick('#btn-resume');
  await page.waitForFunction(() => document.querySelector('#menu').hidden && !window.__game.paused, null, { timeout: 60000 }).catch(() => {});
  t.check(await page.evaluate(() => document.querySelector('#menu').hidden && !window.__game.paused), 'Resume returns to the game');
  t.noErrors(errors, 'menu flow');

  // Back to Artheria: only for portal arrivals, as a title choice.
  const back = 'https://greiye.github.io/Artheria.ES.3D.Lore.Game/?arrive=iron-sparrow';
  const hub = await t.open();
  await hub.page.goto(`${t.url}?${new URLSearchParams({ from: 'artheria', return: back })}`);
  await hub.page.waitForFunction(() => window.__game && document.querySelector('#loading').hidden, null, { timeout: 120000 });
  const link = await hub.page.evaluate(() => { const a = document.querySelector('#hub-back'); return a && { href: a.href, hidden: a.hidden, item: a.dataset.item, inList: !!a.closest('.ms-list') }; });
  t.check(link && link.href === back && !link.hidden && link.inList, 'Back to Artheria shows in the title list', link);
  t.noErrors(hub.errors, 'hub arrival');

  // Phone in landscape: the title and Prepare screens fit.
  const m = await t.open({ mobile: true });
  const fits = async () => m.page.evaluate(() => { const r = document.querySelector('#menu > .ms:not([hidden])').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1; });
  t.check(await fits(), 'title fits a phone in landscape');
  await shot(m.page, 'mobile-title');
  await m.page.evaluate(() => document.querySelector('#btn-new').click()); await m.page.waitForTimeout(150);
  t.check(await fits(), 'Prepare fits a phone in landscape');
  t.check(await m.page.isVisible('#btn-play'), 'Deploy visible on a phone without scrolling');
  await shot(m.page, 'mobile-prep');
  t.noErrors(m.errors, 'mobile');
};
module.exports.timeout = 400;

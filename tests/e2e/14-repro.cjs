// Repro links: a photo's bundle opens the same ward, writ and spot in a fresh page with other settings,
// off the record: the saved run, stash, standing and run log are untouched. A photo dropped on the title
// page does the same, and a broken link only shows a message.
const fs = require('node:fs');
const RUN = JSON.stringify({ v: 1, ward: 2, money: 777, pack: { scrap: 3 }, stats: {}, mode: 'skirmish', size: 'small' });
const STASH = JSON.stringify({ v: 1, items: { scrap: 5 }, pack: { scrap: 2 } });
const KEEP = { 'skydrone.run': RUN, 'skydrone.stash': STASH, 'skydrone.eyrie': '37' };

const state = (page) => page.evaluate(() => {
  const g = window.__game, w = g.world, r = (x) => Math.round(x * 10) / 10;
  return {
    seed: w.seed, size: w.size, span: w.span, index: g.mapIndex, layout: g.worldConfig.layout,
    town: w.buildings.length, first: w.buildings.slice(0, 5).map((b) => [r(b.cx), r(b.cz)]),
    writ: { seed: g.missionCfg.seed, type: g.missionCfg.type, params: g.missionCfg.params, time: g.missionCfg.time, mods: g.missionCfg.mods },
    human: g.human.pos.toArray().map(r), yaw: g.human.yaw, bot: g.bot && g.bot.alive ? g.bot.pos.toArray().map(r) : null, control: g.controlMode, machines: g.enemies.list.length,
  };
});
const kept = (page) => page.evaluate((ks) => Object.fromEntries(ks.map((k) => [k, localStorage.getItem(k)])), [...Object.keys(KEEP), 'skydrone.runlog']);
const near = (a, b, d) => !!a && !!b && Math.hypot(a[0] - b[0], a[2] - b[2]) < d;

module.exports = async (t) => {
  const { reproLink } = await import('../../src/core/repro.js');
  // A ward to photograph: small, grid streets, dusk, the Sparrow up and away from the Falconer.
  const a = await t.open({ storage: { 'skydrone.settings': { pilot: 'Testpilot Zed', citySize: 'small', cityLayout: 'grid', layoutPicked: 1, veg: 40, timeOfDay: 'dusk', dayDefault: 1, angledDefault: 1, mission: 'sabotage' } } });
  await t.startGame(a.page);
  await a.page.evaluate(() => { const h = window.__game.human; h.hp = h.maxHp = 1e6; h.yaw = 1.2; h.pitch = -0.2; window.__launch(); });
  await a.page.waitForFunction(() => window.__game.controlMode === 'drone' && window.__game.bot, null, { timeout: 60000 });
  const s = await t.shot(a.page, '14-repro-from', { embed: true });
  const from = await state(a.page), link = reproLink(s.bundle, t.url);
  t.log('photo', JSON.stringify(from)); t.log('link', link && link.length, link);
  t.check(link && link.length < 1200 && !link.includes('Zed'), 'the photo gives a link', link);
  // The pause menu makes the same kind of link.
  await a.page.evaluate(() => { window.prompt = (m, v) => { window.__link = v; return v; }; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (v) => { window.__link = v; return Promise.resolve(); } } }); });
  // Keys are read once a frame: held until the menu opens, so a slow frame can't miss the press.
  await a.page.keyboard.down('Escape'); await a.page.waitForFunction(() => !document.querySelector('#menu').hidden, null, { timeout: 20000 }); await a.page.keyboard.up('Escape'); await a.page.waitForTimeout(500);
  await a.page.click('#btn-repro', { timeout: 120000 });
  await a.page.waitForFunction(() => /\?repro=/.test(window.__link || ''), null, { timeout: 20000 });
  t.noErrors(a.errors, 'photo page');
  await a.ctx.close();

  // Open it as someone else: other settings, a saved run, first visit (no prologue, cold open or first-run ward in the way).
  const b = await t.open({ query: link.slice(link.indexOf('?')), storage: { ...KEEP, 'skydrone.prologue': '', 'skydrone.coldopen': '', 'skydrone.firstRunDone': '', 'skydrone.settings': { citySize: 'large', cityLayout: 'angled', veg: 90, timeOfDay: 'day', dayDefault: 1, angledDefault: 1 } } });
  await b.page.waitForFunction(() => window.__game?.running, null, { timeout: 180000 });
  const to = await state(b.page);
  t.log('repro', JSON.stringify(to));
  for (const k of ['seed', 'size', 'span', 'index', 'layout', 'town', 'first', 'writ']) t.check(JSON.stringify(to[k]) === JSON.stringify(from[k]), `same ${k}`, { from: from[k], to: to[k] });
  const p = s.bundle;
  t.check(near(to.human, p.human.pos, 2) && Math.abs(to.human[1] - p.human.pos[1]) < 2 && Math.abs(to.yaw - p.human.yaw) < 0.2, 'the Falconer stands where the photo was taken', { to: to.human, yaw: to.yaw, photo: p.human });
  t.check(to.control === 'drone' && near(to.bot, p.bot.pos, 8), 'the Sparrow is back in the air there, and flown', { to: to.bot, photo: p.bot.pos });
  t.check(to.machines > 0, 'the ward has its machines', to.machines);
  const s2 = await t.shot(b.page, '14-repro-to');
  t.check(!(await b.page.evaluate(() => window.__game.intro || window.__game.coldOpen)), 'no walk-in or cold open');
  await b.page.evaluate(() => { const g = window.__game; g.onMissionEnd(true, 'test'); document.querySelector('#btn-leave').click(); });
  const after = await kept(b.page);
  t.check(Object.entries(KEEP).every(([k, v]) => after[k] === v) && !after['skydrone.runlog'], 'the saved run, stash, standing and run log are untouched', after);
  t.check(await b.page.evaluate(() => !window.__game.running && !window.__game.repro && !document.querySelector('#menu').hidden), 'leaving returns to the menu');

  // The photo itself, dropped on the title page.
  await b.page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), dt = new DataTransfer();
    dt.items.add(new File([bytes], 'ironsparrow-w1.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true }));
  }, fs.readFileSync(s.file).toString('base64'));
  await b.page.waitForFunction(() => window.__game.running, null, { timeout: 180000 });
  const again = await state(b.page);
  t.check(again.seed === from.seed && near(again.human, p.human.pos, 2), 'a dropped photo opens its ward', again);
  t.log('repro shot', s2.file);
  t.noErrors(b.errors, 'repro page');
  await b.ctx.close();

  const c = await t.open({ query: '?repro=nonsense', storage: KEEP });
  await c.page.waitForFunction(() => /repro link is broken/.test(document.querySelector('#menu-msg').textContent), null, { timeout: 20000 });
  t.check(!(await c.page.evaluate(() => window.__game.running)), 'a broken link stays on the menu');
  t.noErrors(c.errors, 'broken link');
};
module.exports.timeout = 900;

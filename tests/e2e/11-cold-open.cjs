// The crash-landing intro (src/game/coldOpen.js) in a real page: a fresh solo run plays it through
// every stage, and it can be skipped from the pause menu. Timers are shortened through the debug
// handle, and the Falconer is moved to the wreck and the safehouse instead of walking there.
// CI renders in software at well under 1 fps during the drone flight, and game time advances at most
// 0.1 s a frame, so timers are cut to a few frames and every key is held across whole frames.
// COLD_SHOTS=dir saves a screenshot of each stage.
const fs = require('node:fs');
const path = require('node:path');

module.exports = async (t) => {
  const shots = process.env.COLD_SHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (page, name) => { if (shots) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };
  // Input is polled once a frame, so a key must stay down until the game has run a frame with it.
  const frames = (page, n = 2) => page.evaluate((k) => new Promise((r) => { const f = (i) => (i <= 0 ? r() : requestAnimationFrame(() => f(i - 1))); f(k); }), n);
  const tap = async (page, key) => { await page.keyboard.down(key); await page.waitForTimeout(200); await frames(page); await page.keyboard.up(key); await frames(page, 1); };
  // A short press for R and H: down for exactly one game frame. The game's own frame callback was
  // queued before ours, so it polls the key first. R held past 0.3 s of game time (three frames here)
  // would be a magazine check, not a reload.
  const press = async (page, key) => { await frames(page, 1); await page.keyboard.down(key); await frames(page, 1); await page.keyboard.up(key); await frames(page, 2); };
  const stage = (page) => page.evaluate(() => window.__coldOpen.stage);
  // Wait until the intro has entered a stage (it may already be past it on a slow frame), and on a
  // timeout say where it actually is.
  const state = (page) => page.evaluate(() => { const g = window.__game, h = g.human, co = window.__coldOpen; return { stage: co.stage, last: co.last, log: co.log.join('>'), mode: g.controlMode, bot: !!g.bot, paused: !!g.paused, intro: !!g.intro, next: !!g._coldOpenNext, alive: h?.alive, hp: h?.hp, bleed: h?.wounds?.armL?.bleed, t: g.coldOpen?.s.t, weapon: h?.weapon, coWeapon: g.coldOpen?.weapon, ammo: h && h.ammo[h.weapon] && { mag: h.ammo[h.weapon].mag, reserve: h.ammo[h.weapon].reserve, mags: h.ammo[h.weapon].mags }, reloading: h?.reloading, plan: h?.plan?.kind }; });
  const waitStage = async (page, want, ms) => {
    try { await page.waitForFunction((w) => window.__coldOpen.log.includes(w), want, { timeout: ms }); }
    catch (e) { throw new Error(`cold open never reached "${want}": ${JSON.stringify(await state(page))}`); }
  };
  const panel = (page) => page.evaluate(() => { const el = document.querySelector('#coldopen'); return { shown: !el.hidden, title: el.querySelector('.co-t').textContent }; });
  // Short timers so the run fits CI. The flight step stays at its full length until the test has looked
  // at it, else a fast browser is already past it by the first check.
  const fast = () => Object.assign(window.__coldOpen.CO, { markedS: 0.2, downedS: 0.2, fightMin: 0.3 });

  // ---- 1. Play it through ----
  {
    const { page, errors } = await t.open({ storage: { 'skydrone.coldopen': '' } });
    t.check(await page.evaluate(() => document.querySelector('#opt-intro').checked), 'Options shows the intro as on for a first run');
    await t.startGame(page, { before: fast });
    await waitStage(page, 'launch', 60000);
    let p = await panel(page);
    t.check(p.shown && p.title === 'Launch the Sparrow', 'the intro opens on the launch step', p);
    await page.waitForTimeout(1500);
    t.check(await page.evaluate(() => !window.__game.bot && window.__game.controlMode !== 'drone'), 'the Sparrow is not sent out until the player launches it', await state(page));
    await page.evaluate(() => window.__launch());
    await waitStage(page, 'flight', 60000);
    p = await panel(page);
    t.check(p.shown && p.title === 'Fly the Sparrow', 'launching moves the intro on to the flight step', p);
    t.check(await page.evaluate(() => window.__game.controlMode === 'drone' && !!window.__game.bot), 'the Sparrow is launched and on the feed');
    await shot(page, 'flight');
    await page.evaluate(() => { window.__coldOpen.CO.flightMax = 0.3; });

    await waitStage(page, 'wound', 120000);
    const hurt = await page.evaluate(() => ({ bot: !!window.__game.bot, mode: window.__game.controlMode, bleed: window.__game.human.wounds.armL.bleed, left: window.__game.hangar?.count }));
    t.check(!hurt.bot && hurt.mode === 'human', 'the Mangonel stone took the Sparrow and the view is back on the Falconer', hurt);
    t.check(hurt.bleed > 0, 'the second stone opened a bleed on the left arm', hurt);
    p = await panel(page);
    t.check(p.title === 'Dress the wound', 'the panel asks for a dressing', p);
    await shot(page, 'wound');

    // The pause menu offers Skip intro only while it plays.
    await tap(page, 'Escape');
    await page.waitForFunction(() => !document.querySelector('#menu').hidden, null, { timeout: 30000 });
    const items = await page.evaluate(() => [...document.querySelectorAll('#menu .ms-title [data-item]')].filter((b) => !b.hidden).map((b) => b.dataset.item));
    t.check(items.includes('skip') && items[0] === 'resume', 'the pause menu has Skip intro after Resume', items);
    await page.evaluate(() => document.querySelector('#btn-resume').click());
    await page.waitForFunction(() => document.querySelector('#menu').hidden, null, { timeout: 30000 });

    // A light bleed clots on its own after 30 s; dressing it ends the step well before that.
    await press(page, 'KeyH');
    await waitStage(page, 'wreck', 60000);
    t.check(await page.evaluate(() => window.__game.human.wounds.armL.bleed === 0), 'H dressed the arm');
    await shot(page, 'wreck');

    t.check(await page.evaluate(() => window.__coldOpen.warp('wreck')), 'moved the Falconer to the wreck');
    await waitStage(page, 'reload', 60000);
    const box = await page.evaluate(() => { const h = window.__game.human, a = h.ammo[h.weapon]; return { w: h.weapon, mag: a.mag, reserve: a.reserve }; });
    t.check(box.mag === 0 && box.reserve > 0, 'the magazine is empty and the bolt-box gave loose bolts', box);
    await shot(page, 'reload');
    // Three loose bolts instead of a full box, so the bolt-by-bolt load takes a few frames.
    await page.evaluate(() => { const h = window.__game.human; h.ammo[h.weapon].reserve = 3; });
    // One press starts the bolt-by-bolt load, which then runs on its own; press again only if it stopped.
    const loading = () => page.evaluate(() => window.__game.human.reloading > 0);
    for (let i = 0; i < 6 && (await stage(page)) === 'reload'; i++) { if (!(await loading())) await press(page, 'KeyR'); await page.waitForTimeout(10000); }
    await waitStage(page, 'fight', 90000);
    const foes = await page.evaluate(() => window.__game.coldOpen.foes.map((e) => ({ type: e.type, alive: e.alive })));
    t.check(foes.length === 1 && foes[0].type === 'walker' && foes[0].alive, 'one Ironclad comes for the Falconer', foes);
    await shot(page, 'fight');

    // The ward's own machines roam during the minutes this takes at CI's frame rate; keep the Falconer up.
    await page.evaluate(() => { const h = window.__game.human; h.hp = h.maxHp; window.__coldOpen.clearFoes(); });
    await waitStage(page, 'extract', 60000);
    p = await panel(page);
    t.check(p.title === 'Fall back to the safehouse', 'the panel points to the safehouse', p);
    // On a slow frame the intro can already have ended here (the Falconer reached the walls or fell).
    const home = await page.evaluate(() => window.__coldOpen.stage !== 'extract' || window.__coldOpen.warp('safehouse'));
    t.check(home, 'moved the Falconer to the safehouse', await state(page));
    try { await page.waitForFunction(() => window.__coldOpen.last === 'done', null, { timeout: 60000 }); }
    catch (e) { throw new Error(`cold open did not finish: ${JSON.stringify(await state(page))}`); }
    const end = await page.evaluate(() => ({ panel: !document.querySelector('#coldopen').hidden, mews: window.__game.hangar?.count, seen: localStorage.getItem('skydrone.coldopen'), stage: window.__coldOpen.stage }));
    t.check(!end.panel && end.stage === 'none', 'the intro is over and its panel is gone', end);
    t.check(end.mews >= 2, 'the lost Sparrow was replaced at the safehouse', end);
    t.check(end.seen === '1', 'a finished intro is remembered', end);
    t.noErrors(errors, 'cold open');
  }

  // ---- 2. Skip it from the pause menu ----
  {
    const { page, errors } = await t.open({ storage: { 'skydrone.coldopen': '' } });
    await t.startGame(page);
    await waitStage(page, 'launch', 60000);
    await tap(page, 'Escape');
    await page.waitForFunction(() => !document.querySelector('#menu').hidden, null, { timeout: 30000 });
    await page.evaluate(() => document.querySelector('#btn-skip-intro').click());
    await page.waitForFunction(() => window.__coldOpen.last === 'skipped', null, { timeout: 30000 });
    const s = await page.evaluate(() => ({ menu: !document.querySelector('#menu').hidden, panel: !document.querySelector('#coldopen').hidden, paused: window.__game.paused, seen: localStorage.getItem('skydrone.coldopen'), opt: document.querySelector('#opt-intro').checked }));
    t.check(!s.menu && !s.panel && !s.paused, 'Skip intro closes the menu and the panel and resumes play', s);
    t.check(s.seen === '1' && !s.opt, 'a skipped intro does not play again unless asked', s);
    t.noErrors(errors, 'skip');
  }
};
module.exports.timeout = 900;

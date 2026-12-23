// Debug mode on a phone: starts folded and clear of the menu buttons, then every shortcut by touch or click:
// jump to each kind of place, take gear, free fittings, start and win a writ.
module.exports = async (t) => {
  const { page, errors } = await t.open({ mobile: true });
  await page.evaluate(() => window.__game.dev.toggle(true));
  await t.startGame(page);
  const panel = '#dev-debug';
  // Playwright taps wait on frames, which are slow under software GL: real taps where touch matters, clicks for the rest.
  const tap = async (a) => { await page.locator(`${panel} [data-a=${a}]`).tap(); await page.waitForTimeout(150); };
  const press = async (a) => { await page.evaluate((a) => document.querySelector(`#dev-debug [data-a=${a}]`).click(), a); await page.waitForTimeout(150); };
  const pick = (k, v) => page.evaluate(([k, v]) => { document.querySelector(`#dev-debug [data-k=${k}]`).value = v; }, [k, v]);
  const covers = () => page.evaluate(() => ['#btn-menu', '#btn-fs'].filter((s) => {
    const r = document.querySelector(s).getBoundingClientRect(), hit = r.width && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit && hit.closest('#dev-debug');
  }));
  t.check(await page.evaluate(() => document.querySelector('#dev-debug').classList.contains('folded')), 'the panel starts folded on a phone');
  t.check((await covers()).length === 0, 'the folded chip is clear of Menu and Full screen', await covers());
  await tap('fold');
  t.check((await covers()).length === 0, 'the open panel is clear of Menu and Full screen', await covers());
  await page.locator(`${panel} [data-k=god]`).tap();
  await press('clear');

  // Go: lands beside the thing, on foot, and steps through the list.
  for (const id of ['cage', 'loom', 'forge', 'shop', 'relay', 'vault', 'postern', 'ladder']) {
    await pick('place', id); await (id === 'cage' ? tap : press)('go');
    const r = await page.evaluate(async (id) => {
      const { placesOf } = await import('/src/game/devPlaces.js'), g = window.__game, h = g.human.pos, list = placesOf(g, id);
      const p = list[0];
      return { id, n: list.length, off: p && +Math.hypot(h.x - p.at.x, h.z - p.at.z).toFixed(1), y: +(h.y - g.world.groundAt(h.x, h.z)).toFixed(1), toast: document.querySelector('#toast')?.textContent };
    }, id);
    t.log('go', r);
    if (id !== 'ladder') t.check(r.n > 0, `the ward has a ${id}`, r); // some wards have no street ladders
    if (r.n) t.check(r.off < 2.5, `Go lands at the first ${id}`, r);
    if (id === 'loom') t.check(await page.evaluate(() => !!window.__game.loom.near(window.__game.human)), 'the Loom junction is in reach with the deck in hand');
    if (id === 'cage') t.check(await page.evaluate(() => !!(window.__game.wardCages.cageNear(window.__game.human.pos) || window.__game.wardCages.cages[0].kind === 'hoist')), 'the cage is in reach');
  }

  // Give.
  for (const w of ['rifle', 'shotgun', 'crossbow', 'hailgun']) {
    await pick('weapon', w); await press('weapon');
    const s = await page.evaluate(() => { const h = window.__game.human; return { w: h.weapon, mag: h.ammo[h.weapon].mag, vm: !!h.vms[h.weapon] }; });
    t.check(s.w === w && s.mag > 0 && s.vm, `Give puts the ${w} in hand, loaded`, s);
  }
  const money = await page.evaluate(() => { const g = window.__game; g.human.ammo.rifle.mag = 0; g.human.grenades = 0; g.hangar.drones.length = 0; return g.money; });
  await press('supplies'); await press('silver'); await press('sparrow');
  const got = await page.evaluate(() => { const g = window.__game; return { mag: g.human.ammo.rifle.mag, gren: g.human.grenades, money: g.money, drones: g.hangar.count }; });
  t.check(got.mag > 0 && got.gren > 0 && got.money === money + 500 && got.drones === 1, 'ammo, kit, silver and a Sparrow', got);

  // Free fittings: fits without paying, saves nothing.
  await press('fittings');
  const saved = await page.evaluate(() => localStorage.getItem('skydrone.mods'));
  const fit = await page.evaluate(() => { document.querySelector('.gs-opt[data-s=sight][data-o=glass]').click(); const g = window.__game; return { money: g.money, owned: g.mods._owned.length, fitted: Object.values(g.mods).some((m) => m.sight === 'glass'), saved: localStorage.getItem('skydrone.mods') }; });
  t.check(fit.fitted && fit.money === got.money && fit.owned === 0 && fit.saved === saved, 'a free fitting costs and saves nothing', fit);
  await page.locator('#gs-close').tap();

  // Writs: start each kind, reach its objective, then win.
  await tap('fold');
  for (const w of ['sabotage', 'recon', 'supply', 'rescue', 'uplink', 'commander']) {
    await pick('writ', w); await press('writ');
    await pick('place', 'objective'); await press('go');
    const r = await page.evaluate(async () => { const { placesOf } = await import('/src/game/devPlaces.js'), g = window.__game; return { type: g.mission.cfg.type, n: placesOf(g, 'objective').length }; });
    t.check(r.type === w && r.n > 0, `the ${w} writ starts and has objectives`, r);
  }
  const before = await page.evaluate(() => window.__game.money);
  await press('win');
  const end = await page.evaluate(() => { const g = window.__game; return { done: g.mission.done, win: g.mission.result?.win, exit: g.exitOpen, money: g.money }; });
  t.check(end.done && end.win && end.exit && end.money > before, 'winning pays and opens the postern', end);
  await pick('writ', 'exterminate'); await press('writ');
  t.check(await page.evaluate(() => !window.__game.exitOpen && !window.__game.mission.done), 'a new writ seals the postern again');

  await page.screenshot({ path: `${process.env.SHOTS || 'test-shots'}/debug-open.png` });
  await tap('fold');
  await page.screenshot({ path: `${process.env.SHOTS || 'test-shots'}/debug-folded.png` });
  await page.locator('#btn-menu').tap();
  t.check(await page.evaluate(() => !document.querySelector('#menu').hidden && getComputedStyle(document.querySelector('#dev-debug')).display === 'none'), 'Menu opens and the panel gets out of its way');
  t.noErrors(errors);
};
module.exports.timeout = 240;

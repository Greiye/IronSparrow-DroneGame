// Buildings designed in the BuildingModule hold loot (src/world/grid/marks.js): strongboxes in a few,
// supplies in others, clear of the furniture. Opening a strongbox pays out and puts out the lamp by the door.
module.exports = async (t) => {
  const { page, errors } = await t.open({ init: () => { window.__wardSeed = 1337; }, storage: { 'skydrone.settings': { citySize: 'small' } } });
  await t.startGame(page);
  const laid = await page.evaluate(async () => {
    const g = window.__game, { phys } = await import('/src/core/physics.js');
    const items = [...g.loot.items.values()].filter((i) => i.indoors), inHouse = (i) => g.world.buildings.find((b) => { const dx = i.pos.x - b.cx, dz = i.pos.z - b.cz; return Math.abs(b.c * dx - b.s * dz) < b.hx && Math.abs(b.s * dx + b.c * dz) < b.hz; });
    const buried = [];
    for (const i of items) phys.world.intersectionsWithPoint({ x: i.pos.x, y: i.pos.y + 0.3, z: i.pos.z }, (c) => { if (c.parent()?.isFixed?.() !== false) buried.push(i.id); return true; });
    return { seed: g.world.seed, bounds: g.world.bounds, prizes: items.filter((i) => i.kind === 'prize').length, loot: items.filter((i) => i.kind !== 'prize').length, lamps: g.loot.lamps.size, outside: items.filter((i) => inHouse(i)?.style !== 'prefab').map((i) => i.id), buried };
  });
  t.log(JSON.stringify(laid));
  t.check(laid.prizes >= 3 && laid.lamps === laid.prizes, 'strongboxes, each with a lamp by the door', laid);
  t.check(laid.loot >= 10, 'supplies in other buildings', laid);
  t.check(!laid.outside.length && !laid.buried.length, 'all of it indoors, none inside a wall or a cupboard', laid);

  const stand = () => page.evaluate(() => {
    const g = window.__game, h = g.human, i = g.loot.items.get('z0'), b = i.site;
    const p = i.pos.clone(); h.body.setTranslation({ x: p.x, y: p.y + h.S.center + 0.45, z: p.z }, true); h.vel.set(0, 0, 0); h.vy = 0;
    return { prefab: b.prefab, dead: g.loot.lamps.get(b).material.emissiveIntensity };
  });
  const at = await stand();
  t.log(JSON.stringify(at));
  await page.waitForFunction(() => /Open the strongbox/.test(document.querySelector('#prompt').textContent), null, { timeout: 30000 });
  const before = await page.evaluate(() => window.__game.money);
  for (let i = 0; i < 6 && await page.evaluate(() => window.__game.loot.items.has('z0')); i++) { await page.keyboard.down('KeyF'); await page.waitForTimeout(150); await page.keyboard.up('KeyF'); await page.waitForTimeout(600); }
  const after = await page.evaluate(() => { const g = window.__game, [lamp] = g.loot.lamps.values(); return { left: g.loot.items.has('z0'), money: g.money, lit: lamp.material.emissive.getHex() }; });
  t.log(before, JSON.stringify(after));
  t.check(!after.left && after.money - before >= 35, 'it pays silver', after);
  t.check(after.lit === 0, 'and its lamp goes out', after);
  t.noErrors(errors);
};
module.exports.timeout = 300;

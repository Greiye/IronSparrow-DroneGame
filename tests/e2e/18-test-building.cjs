// "Test a building": pick a BuildingModule export (tests/fixtures/cottage.building.json, the sandbox's
// starter cottage) from the title menu, walk in through its door, and leave with the saved run intact.
const path = require('node:path');
const FILE = path.join(__dirname, '../fixtures/cottage.building.json');
const RUN = JSON.stringify({ v: 1, ward: 2, money: 777, pack: {}, stats: {}, mode: 'skirmish', size: 'small' });
module.exports = async (t) => {
  const { page, errors } = await t.open({ storage: { 'skydrone.run': RUN } });
  await page.setInputFiles('#building-file', { name: 'broken.building.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await page.waitForFunction(() => /not a building file/.test(document.querySelector('#menu-msg').textContent));
  await page.setInputFiles('#building-file', FILE);
  await page.waitForFunction(() => window.__game?.running, null, { timeout: 180000 });
  const at = () => page.evaluate(() => {
    const g = window.__game, b = g.world.buildings.find((q) => q.prefab === 'test-building'), dx = g.human.pos.x - b.cx, dz = g.human.pos.z - b.cz;
    return { x: dx * b.c - dz * b.s, z: dx * b.s + dz * b.c, hz: b.hz, up: g.human.pos.y - b.y0, machines: g.enemies.list.length, mission: !!g.mission };
  });
  const a = await at();
  t.log(JSON.stringify(a));
  t.check(Math.abs(a.x) < 1 && Math.abs(a.z + a.hz + 9) < 1, 'you start 9 m in front of the door side', a);
  t.check(a.machines === 0 && !a.mission, 'no machines and no writ', a);
  // Two metres short of the door, then walk.
  await page.evaluate(() => {
    const g = window.__game, b = g.world.buildings.find((q) => q.prefab === 'test-building'), p = b.toWorld(0, -b.hz - 2, 1);
    g.human.body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
  });
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => {
    const g = window.__game, b = g.world.buildings.find((q) => q.prefab === 'test-building'), dx = g.human.pos.x - b.cx, dz = g.human.pos.z - b.cz;
    return dx * b.s + dz * b.c > -b.hz + 1.5;
  }, null, { timeout: 20000 }).catch(() => {});
  await page.keyboard.up('KeyW');
  const inside = await at();
  t.log(JSON.stringify(inside));
  t.check(inside.z > -inside.hz + 1.4 && inside.up > 0.3, 'the door can be walked through, up onto the floor', inside);
  await page.evaluate(() => window.__game.testBuilding('nonsense'));
  t.check(await page.evaluate(() => window.__game.running && window.__game.testing), 'a bad file leaves the test running');
  await page.evaluate(() => document.querySelector('#btn-leave').click());
  const after = await page.evaluate(() => ({ run: localStorage.getItem('skydrone.run'), log: localStorage.getItem('skydrone.runlog'), testing: window.__game.testing, cont: !document.querySelector('#btn-continue').hidden }));
  t.check(after.run === RUN && !after.log && !after.testing, 'the saved run and run log are untouched', after);
  t.noErrors(errors);
};
module.exports.timeout = 240;

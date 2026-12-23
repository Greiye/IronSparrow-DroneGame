// Shutter doors of an exported building (tests/fixtures/gate-hut.building.json: a hut with a shutter in its
// doorway, a generator and a switch). Shut, it stops people and shots; open, you walk through.
const path = require('node:path');
module.exports = async (t) => {
  const { page, errors } = await t.open({});
  await page.setInputFiles('#building-file', path.join(__dirname, '../fixtures/gate-hut.building.json'));
  await page.waitForFunction(() => window.__game?.running, null, { timeout: 180000 });
  await page.evaluate(() => {
    const g = window.__game; g.intro = null;
    const s = window.S = g.power.sites[0], b = s.b;
    window.inside = () => { const p = g.human.pos, dx = p.x - b.cx, dz = p.z - b.cz; return dx * b.s + dz * b.c + b.hz; }; // metres in from the door wall
    window.stand = (z) => { const p = b.toWorld(0, -b.hz + z, 0.6); g.human.body.setTranslation({ x: p.x, y: p.y + g.human.S.center + 0.05, z: p.z }, true); g.human.yaw = b.yaw + Math.PI; g.human.pitch = 0; };
    window.flip = () => g.power.use({ site: s, id: 32 });
    window.ray = () => { // from 3 m outside, chest high, through the doorway
      const a = b.toWorld(0, -b.hz - 3, 1.6), to = b.toWorld(0, -b.hz + 2, 1.6), hit = g.combat.hitscan(a, to.clone().sub(a).normalize(), 5, 1, null, false);
      return hit?.hit ? hit.hit.distance : 99;
    };
  });
  const open = () => page.evaluate(() => window.S.doors[0].open);
  const until = (want) => page.waitForFunction((w) => window.S.doors[0].open === w, want, { timeout: 30000 });
  const walk = async () => {
    await page.evaluate(() => window.stand(-1.5));
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => window.inside() > 1.2, null, { timeout: 6000 }).catch(() => {});
    await page.keyboard.up('KeyW');
    return page.evaluate(() => window.inside());
  };
  t.check(await open() === 1, 'it has power, so it stands open');
  await page.evaluate(() => { window.stand(-4); window.flip(); });
  await until(0);
  const shotShut = await page.evaluate(() => window.ray()), shut = await walk();
  t.log(JSON.stringify({ shotShut, shut }));
  t.check(shut < 0.2, 'shut, it stops you', shut);
  t.check(shotShut < 3.6, 'and it stops shots', shotShut);
  await page.evaluate(() => { window.stand(-4); window.flip(); });
  await until(1);
  const shotOpen = await page.evaluate(() => window.ray()), through = await walk();
  t.log(JSON.stringify({ shotOpen, through }));
  t.check(shotOpen > 4.5 && through > 1.1, 'open, both go through', { shotOpen, through });
  // Someone in the doorway holds it up.
  await page.evaluate(() => { window.stand(0.25); });
  await page.waitForTimeout(500);
  await page.evaluate(() => window.flip());
  await page.waitForTimeout(3500);
  t.check(await open() > 0.8, 'it does not come down on you', await open());
  await page.evaluate(() => window.stand(2.5));
  await until(0);
  const end = await page.evaluate(() => { const g = window.__game, b = window.S.b; g.wreckBuilding(b.i); for (let i = 0; i < 30; i++) g.power.update(0.1); return b.wrecked; });
  await page.waitForTimeout(1500);
  t.check(end, 'the building can still come down');
  t.noErrors(errors);
};
module.exports.timeout = 200;

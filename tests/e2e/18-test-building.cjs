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
  // Power: the light switch by the door works with the use key, a shot generator or a collapse ends it.
  const lights = () => page.evaluate(() => ({ on: window.__game.world.lamps.filter((l) => l.on).length, prompt: document.querySelector('#prompt').hidden ? '' : document.querySelector('#prompt').textContent }));
  await page.evaluate(() => {
    const g = window.__game, h = g.human, s = g.power.sites[0], at = s.at.get(27), d = s.run.devices.get(27), yaw = d.yaw + s.b.yaw, x = at.x + Math.sin(yaw) * 1.3, z = at.z + Math.cos(yaw) * 1.3;
    h.body.setTranslation({ x, y: s.b.y0 + 0.55 + h.S.center, z }, true);
    h.yaw = Math.atan2(x - at.x, z - at.z); h.pitch = Math.atan2(at.y - (s.b.y0 + 0.5 + h.eyeH), 1.3);
  });
  await page.waitForFunction(() => /switch off/.test(document.querySelector('#prompt').textContent), null, { timeout: 20000 }).catch(() => {});
  const before = await lights();
  t.check(before.on === 2 && /Flip the switch off/.test(before.prompt), 'both lamps are lit and the switch can be used', before);
  const tapUse = async (want) => {
    for (let i = 0; i < 5 && (await lights()).on !== want; i++) { await page.keyboard.down('KeyF'); await page.waitForTimeout(120); await page.keyboard.up('KeyF'); await page.waitForTimeout(600); }
    return lights();
  };
  t.check((await tapUse(0)).on === 0, 'the switch turns them off');
  t.check((await tapUse(2)).on === 2, 'and on again');
  await page.waitForFunction(() => window.__game.world.root.children.some((o) => o.isPointLight && o.userData.src?.color && o.intensity > 1), null, { timeout: 20000 });
  const shot = await page.evaluate(() => {
    const g = window.__game, s = g.power.sites[0], V = g.human.pos.constructor, at = s.at.get(21), out = at.clone().sub(new V(s.b.cx, at.y, s.b.cz)).normalize(), from = at.clone().addScaledVector(out, 6).setY(at.y + 0.5);
    let n = 0; while (!s.run.dead.has(21) && n < 20) { g.combat.hitscan(from, at.clone().sub(from).normalize(), 20, 30, g.human); n++; }
    return { n, dead: s.run.dead.has(21), on: g.world.lamps.filter((l) => l.on).length };
  });
  t.check(shot.dead && shot.on === 0, 'shooting the generator puts the lights out', shot);
  await page.evaluate(() => window.__game.testBuilding('nonsense'));
  t.check(await page.evaluate(() => window.__game.running && window.__game.testing), 'a bad file leaves the test running');
  await page.evaluate(() => document.querySelector('#btn-leave').click());
  const after = await page.evaluate(() => ({ run: localStorage.getItem('skydrone.run'), log: localStorage.getItem('skydrone.runlog'), testing: window.__game.testing, cont: !document.querySelector('#btn-continue').hidden }));
  t.check(after.run === RUN && !after.log && !after.testing, 'the saved run and run log are untouched', after);
  t.noErrors(errors);
};
module.exports.timeout = 240;

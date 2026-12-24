// Climbing in the real game (src/game/climb.js): a small yard built in the BuildingModule
// (tests/fixtures/climbing-yard.building.json), every hold used through the keyboard. The game clock is
// stepped by hand with drawing off (a software-drawn frame takes a second), so it plays the same on any machine.
// Yard frame (metres, door side -z): block 3 m high round (-4, 4.2), low wall (1, -1.55), swing bar (1, 1.2),
// climbing pole (1, 3.7), balance beam z -1.8 from x -6 to -2, zip line from (5, 6, 3.4) down to (5, 4, -4.6).
const fs = require('node:fs'), path = require('node:path');
const FILE = path.join(__dirname, '../fixtures/climbing-yard.building.json');
module.exports = async (t) => {
  const { page, errors } = await t.open({ viewport: { width: 960, height: 540 } });
  await page.setInputFiles('#building-file', FILE);
  await page.waitForFunction(() => window.__game?.running && !window.__game.intro, null, { timeout: 180000 });
  await page.evaluate(() => { const r = window.__renderer, draw = r.render; window.__draw = (on) => { r.render = on ? draw : () => {}; }; window.__draw(false); window.__clock.hold(); });
  // SHOTS=<dir>: save pictures of the holds in use.
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    const url = await page.evaluate(() => { window.__draw(true); const u = window.__clock.grab({ hud: false }); window.__draw(false); return u; });
    fs.mkdirSync(process.env.SHOTS, { recursive: true });
    fs.writeFileSync(path.join(process.env.SHOTS, `${name}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
  };
  const step = (secs) => page.evaluate((n) => { window.__clock.step(n, 1000 / 30); }, Math.max(1, Math.round(secs * 30)));
  const state = () => page.evaluate(() => {
    const g = window.__game, h = g.human, b = g.world.buildings.find((q) => q.prefab === 'test-building'), dx = h.pos.x - b.cx, dz = h.pos.z - b.cz;
    const r = (v) => Math.round(v * 100) / 100;
    return { x: r(dx * b.c - dz * b.s), y: r(h.pos.y - b.y0), z: r(dx * b.s + dz * b.c), held: h.climb.held?.kind || null, rope: h.rope?.mode || null, vault: h.mantle?.top !== undefined, up: !!h.mantle?.climb, beam: h.climb.balancing, st: r(h.st.v), v: r(Math.hypot(h.vel.x, h.vel.z)) };
  });
  // Stand at a point of the yard, facing (fx, fz), rested.
  const put = async (x, y, z, fx, fz) => {
    await page.evaluate(([X, Y, Z, FX, FZ]) => {
      const g = window.__game, h = g.human, b = g.world.buildings.find((q) => q.prefab === 'test-building'), p = b.toWorld(X, Z, Y), q = b.toWorld(X + FX, Z + FZ, Y);
      h.climb.letGo(); h.climb.cool = 0; h.rope = h.mantle = null; h.setStance('stand'); h.st.v = h.st.max; h.st.winded = false; h.vy = 0;
      h.body.setTranslation({ x: p.x, y: p.y + h.S.center, z: p.z }, true); h.pos.copy(p);
      h.yaw = Math.atan2(p.x - q.x, p.z - q.z); h.pitch = 0;
    }, [x, y, z, fx, fz]);
    await step(0.3);
  };
  const tap = async (key) => { await page.keyboard.down(key); await step(1 / 30); await page.keyboard.up(key); };
  // Step until the state passes, at most `secs`.
  const until = async (ok, secs) => { let s = await state(); for (let i = 0; i < secs * 15 && !ok(s); i++) { await step(2 / 30); s = await state(); } return s; };
  const T0 = Date.now(), see = (name, s) => t.log(((Date.now() - T0) / 1000).toFixed(1), name, JSON.stringify(s));

  // Ledge: jump at the 3 m block, shimmy, climb up.
  await put(-4, 0, 1.5, 0, 1);
  await page.keyboard.down('KeyW'); await step(0.1); await tap('Space');
  let s = await until((q) => q.held, 2); see('ledge', s);
  t.check(s.held === 'ledge', 'jumping at a 3 m block catches its edge', s);
  await page.keyboard.up('KeyW'); await step(0.4);
  await shot('climb-ledge');
  const x0 = (await state()).x;
  await page.keyboard.down('KeyD'); await step(1); await page.keyboard.up('KeyD');
  s = await state(); see('shimmy', s);
  t.check(s.held === 'ledge' && x0 - s.x > 0.6, 'D shimmies right (toward -x, facing +z)', s);
  t.check(s.st < 95, 'hanging spends stamina', s);
  await tap('Space'); await step(1.4); s = await state(); see('up', s);
  t.check(!s.held && Math.abs(s.y - 3) < 0.15 && s.z > 3.2, 'jump climbs up onto it', s);
  // Down over the same edge: walk at it and crouch.
  await put(-4, 3, 3.75, 0, -1);
  await page.keyboard.down('KeyW'); await tap('KeyC'); await page.keyboard.up('KeyW'); await step(0.9); s = await state(); see('drop-down', s);
  t.check(s.held === 'ledge' && Math.abs(s.y - 1.1) < 0.1, 'crouch at the edge climbs down to hang', s);
  await tap('KeyC'); s = await until((q) => q.y < 0.1, 2); t.check(!s.held && s.y < 0.1, 'crouch lets go', s);

  // Vault the low wall at a run.
  await put(1, 0, -6.5 + 2.6, 0, 1);
  await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW'); s = await until((q) => q.z > -2.9 && q.v > 4.6, 1.5); await tap('Space');
  const run = s.v; s = await state(); see('vault', { ...s, run }); t.check(s.vault, 'jump at a run vaults the low wall', s);
  s = await until((q) => !q.vault, 1); see('vaulted', s);
  await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  t.check(s.z > -1.3 && s.y < 0.9 && s.v > 3, 'and keeps running on the far side', s);

  // Swing bar, met across.
  await put(1, 0, 0.2, 0, 1);
  await page.keyboard.down('KeyW'); await step(0.07); await tap('Space'); s = await until((q) => q.held, 1.5); see('bar', s);
  t.check(s.held === 'bar', 'jumping at the bar takes hold', s);
  await page.keyboard.up('KeyW'); await step(0.3);
  await shot('climb-bar');
  await tap('Space'); s = await state(); t.check(!s.held, 'jump lets go', s);

  // Pole: up it, and leap off.
  await put(1, 0, 3.05, 0, 1);
  await page.keyboard.down('KeyW'); await tap('Space'); s = await until((q) => q.held, 1.5); see('pole', s);
  t.check(s.held === 'pole', 'jumping at the pole takes hold', s);
  const y0 = s.y; await step(1.5); s = await state(); await page.keyboard.up('KeyW');
  t.check(s.held === 'pole' && s.y - y0 > 1.2, 'forward climbs it', s);
  await tap('Space'); s = await state(); t.check(!s.held, 'jump leaps off', s);

  // Beam: walked along at a careful pace, kept over the middle.
  await put(-5.7, 3.2, -1.8, 1, 0);
  await page.keyboard.down('KeyW'); await step(0.8); s = await state(); await page.keyboard.up('KeyW'); see('beam', s);
  t.check(s.beam && Math.abs(s.z + 1.8) < 0.1 && Math.abs(s.y - 3.2) < 0.15 && s.x > -4.6, 'the beam is walked along', s);

  // Zip line: off the 4 m block at its high end.
  await put(5, 4, 3.5, 0, -1);
  await page.keyboard.down('KeyW'); await tap('Space'); s = await until((q) => q.rope, 1.5); see('zip', s);
  t.check(s.rope === 'zip', 'jumping at the high end starts the ride', s);
  await page.keyboard.up('KeyW'); await step(0.4);
  await shot('climb-zip');
  s = await until((q) => !q.rope, 5); see('zip end', s);
  t.check(!s.rope && s.z < -2.5, 'and it runs down to the low end', s);

  // Weapon familiarity: a shot into the air teaches a little, and the level shows in the handling.
  const f = await page.evaluate(() => { const g = window.__game, h = g.human, F = g.familiarity, was = F.xp[h.weapon] || 0; h.learn(h.weapon, 10, true); return { gain: F.xp[h.weapon] - was, reload: h.reloadK(), fresh: h.fam === F }; });
  see('familiarity', f); t.check(f.fresh && f.gain === 10 && f.reload > 1.2, 'the weapon in hand learns, and a new one is slow to load', f);
  await page.evaluate(() => { window.__draw(true); window.__clock.release(); });
  t.noErrors(errors);
};
module.exports.timeout = 300;

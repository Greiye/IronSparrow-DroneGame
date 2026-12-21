// Free Folk cages: walk up and hold interact to pry a padlock; a lock box up a mast only a Sparrow can
// break (its cup stops shots and blasts from the street); the captive steps out once the door swings.
module.exports = async (t) => {
  const { page, errors } = await t.open();
  await t.startGame(page);
  const setup = await page.evaluate(async () => {
    const g = window.__game;
    const { generateMission } = await import('/src/game/missions.js');
    g.startMission(generateMission(4242, 'rescue'));
    const m = g.mission;
    return { n: m.p.n, cages: m.cages.map((c) => ({ kind: c.kind, mast: c.boxPos ? +(c.boxPos.y - c.pos.y).toFixed(1) : null })) };
  });
  t.log('rescue', setup);
  t.check(setup.cages.length === setup.n, 'one cage per captive', setup);
  t.check(setup.cages[0].kind === 'hand' && setup.cages[1].kind === 'lockbox', 'a rescue has a hand lock and a lock box', setup);
  t.check(setup.cages[1].mast > 8, 'the lock box is up a mast, out of reach', setup);

  // Stand at a cage door: what the prompt says.
  const stand = (i) => page.evaluate((i) => {
    const g = window.__game, h = g.human, c = g.mission.cages[i], p = c.doorPos.clone();
    p.y = g.world.groundAt(p.x, p.z);
    h.body.setTranslation({ x: p.x, y: p.y + h.S.center, z: p.z }, true);
    h.pos.copy(p); h.vel.set(0, 0, 0); h.vy = 0;
    h.yaw = Math.atan2(p.x - c.pos.x, p.z - c.pos.z);
  }, i);
  const promptText = () => page.evaluate(() => document.querySelector('#prompt')?.textContent || '');
  const wait = (ms) => page.waitForTimeout(ms);

  await stand(1); await wait(800);
  const lockedPrompt = await promptText();
  t.log('lock box prompt', lockedPrompt);
  t.check(/Sparrow/.test(lockedPrompt), 'a lock-box cage tells the Falconer to send a Sparrow', lockedPrompt);

  await stand(0); await wait(800);
  t.check(/pry/.test(await promptText()), 'a hand-lock cage offers to pry it', await promptText());
  await page.keyboard.down('KeyF');
  let worked = 0, opened = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    await stand(0);
    const s = await page.evaluate(() => ({ open: window.__game.mission.cages[0].open, work: window.__game.human.anim.work || 0 }));
    worked = Math.max(worked, s.work);
    if (s.open) { opened = true; break; }
    await wait(300);
  }
  await page.keyboard.up('KeyF');
  t.check(opened, 'holding interact pries the padlock open');
  t.check(worked > 0.5, 'the Falconer takes the work pose while prying', worked);
  await wait(3000);
  const freed0 = await page.evaluate(async () => {
    const m = window.__game.mission;
    for (let i = 0; i < 40 && !m.survivors[0].freed; i++) await new Promise((r) => setTimeout(r, 250));
    return { freed: m.survivors[0].freed, door: +m.cages[0].doorA.toFixed(2) };
  });
  t.check(freed0.freed, 'the captive steps out', freed0);
  t.check(freed0.door > 1, 'the door has swung open', freed0);

  // Lock box: shots from the street hit the cup; a shot from above breaks it.
  const box = await page.evaluate(() => {
    const g = window.__game, m = g.mission, c = m.cages[1], T = c.boxPos.clone();
    const V = T.constructor;
    const hp0 = c.lockHp;
    for (let k = 0; k < 6; k++) { const o = T.clone().add(new V(2, -T.y + c.pos.y + 1.5, 0)); g.combat.hitscan(o, T.clone().sub(o).normalize(), 40, 30, null); }
    const fromStreet = c.lockHp;
    m.blastLocks(c.pos.clone().setY(c.pos.y + 1), 6, 200);
    const fromGrenade = c.lockHp;
    for (let k = 0; k < 6 && c.lockHp > 0; k++) { const o = T.clone().add(new V(0.3, 4, 0.3)); g.combat.hitscan(o, T.clone().sub(o).normalize(), 20, 30, null); }
    return { hp0, fromStreet, fromGrenade, after: c.lockHp, open: c.open };
  });
  t.log('lock box', box);
  t.check(box.fromStreet === box.hp0, 'bolts from the street hit the cup, not the box', box);
  t.check(box.fromGrenade === box.hp0, 'a blast below the cup does not reach the box', box);
  t.check(box.after === 0 && box.open, 'bolts from above smash the box and the door springs', box);
  const freed1 = await page.evaluate(async () => {
    const m = window.__game.mission;
    for (let i = 0; i < 40 && !m.survivors[1].freed; i++) await new Promise((r) => setTimeout(r, 250));
    return m.survivors[1].freed;
  });
  t.check(freed1, 'the lock-box captive steps out on their own');

  const st = await page.evaluate(() => window.__game.mission.state().cg);
  t.check(st[0][0] === 1 && st[1][0] === 1, 'opened cages are in the synced state', st);

  // Hung cage: bolts glance off the chain; a Sparrow's saw cuts it, the cage drops, then it can be pried.
  const hoist = await page.evaluate(async () => {
    const g = window.__game, W = g.wardCages, { Cage } = await import('/src/game/cages.js');
    const h = g.human, V = h.pos.constructor;
    const p = h.pos.clone().add(new V(6, 0, 0)); p.y = g.world.groundAt(p.x, p.z);
    const c = new Cage(g, W.root, W.cages.length, p, 0, 'hoist');
    c.owner = W; W.cages.push(c);
    W.list.push({ cage: c, model: { root: new c.grp.constructor() }, pos: p, seen: true, freeAt: -1, npc: null, paid: true });
    await new Promise((r) => setTimeout(r, 1500)); // let a physics step put the new colliders in the query tree
    const before = { gate: c.gate().why, y: +(c.grp.position.y - p.y).toFixed(1) };
    const o = c.chainPos.clone().add(new V(0, -6, 3));
    g.combat.hitscan(o, c.chainPos.clone().sub(o).normalize(), 30, 50, null);
    const afterBolt = c.chainHp;
    const q = new c.grp.quaternion.constructor();
    for (let k = 0; k < 20 && !c.cut; k++) g.combat.sawHit(c.chainPos.clone(), q, 140, 0.05, { forward: new V(0, 0, -1) });
    const cut = c.cut;
    for (let i = 0; i < 60 && !c.dropped; i++) await new Promise((r) => setTimeout(r, 100));
    return { before, afterBolt, max: c.chainHp === 0 ? 'cut' : c.chainHp, cut, dropped: c.dropped, gate: c.gate().ok, y: +(c.grp.position.y - p.y).toFixed(2) };
  });
  t.log('hung cage', hoist);
  t.check(hoist.before.gate === 'hoist' && hoist.before.y > 5, 'a hung cage starts high and locked out', hoist);
  t.check(hoist.afterBolt === 60, 'bolts glance off the chain', hoist);
  t.check(hoist.cut && hoist.dropped && hoist.y < 0.1, 'the saw cuts the chain and the cage drops to the street', hoist);
  t.check(hoist.gate, 'once down, the hung cage can be pried', hoist);

  const ward = await page.evaluate(() => ({ n: window.__game.wardCages.list.length }));
  t.log('ward cages', ward);
  t.check(ward.n >= 2, 'the ward placed at least one side-rescue cage of its own (plus the test one)', ward);
  t.noErrors(errors);
};
module.exports.timeout = 300;

// Drone-only jobs: Host relays on pylons (only a hit from above breaks one; the block goes deaf to the
// Song) and street ladders grilled shut on a chain (bolts glance; a Sparrow's saw drops the grille).
module.exports = async (t) => {
  const { page, errors } = await t.open();
  await t.startGame(page);
  await page.waitForTimeout(1500);
  const relay = await page.evaluate(async () => {
    const g = window.__game, P = g.relays, x = P.list[0];
    if (!x) return { n: 0 };
    const V = x.pos.constructor, T = x.boxPos.clone();
    const hp0 = x.hp;
    for (let k = 0; k < 6; k++) { const o = T.clone().add(new V(3, -T.y + x.pos.y + 1.5, 0)); g.combat.hitscan(o, T.clone().sub(o).normalize(), 40, 40, null); }
    const fromStreet = x.hp;
    const cuts0 = (g.song?.cuts || []).length;
    for (let k = 0; k < 10 && !x.broken; k++) { const o = T.clone().add(new V(0.3, 4, 0.3)); g.combat.hitscan(o, T.clone().sub(o).normalize(), 20, 40, null); }
    return { n: P.list.length, hp0, fromStreet, broken: x.broken, cuts: (g.song?.cuts || []).length - cuts0, hasSong: !!g.song };
  });
  t.log('relay', relay);
  t.check(relay.n >= 2, 'the ward has Host relays on pylons', relay);
  t.check(relay.fromStreet === relay.hp0, 'bolts from the street hit the cup, not the relay', relay);
  t.check(relay.broken, 'bolts from above break the relay', relay);
  if (relay.hasSong) t.check(relay.cuts === 1, 'a broken relay leaves its block deaf to the Song', relay);

  const lad = await page.evaluate(async () => {
    const g = window.__game, Ll = g.ladderLocks, x = Ll.list[0];
    if (!x) return { n: 0, ladders: (g.world.ladders || []).length };
    const h = g.human, V = h.pos.constructor;
    const p = x.l.base.clone();
    h.body.setTranslation({ x: p.x, y: p.y + h.S.center, z: p.z }, true); h.pos.copy(p);
    const grab = !!h.nearLadder();
    const o = x.chainPos.clone().add(new V(0, -3, 4));
    g.combat.hitscan(o, x.chainPos.clone().sub(o).normalize(), 20, 50, null);
    const afterBolt = x.chainHp;
    const q = new g.camera.quaternion.constructor();
    for (let k = 0; k < 20 && !x.cut; k++) g.combat.sawHit(x.chainPos.clone(), q, 140, 0.05, { forward: new V(0, 0, -1) });
    return { n: Ll.list.length, grab, afterBolt, cut: x.cut, locked: x.l.locked, grabAfter: !!h.nearLadder() };
  });
  t.log('ladder', lad);
  if (lad.n) {
    t.check(!lad.grab, 'a grilled ladder cannot be grabbed', lad);
    t.check(lad.afterBolt === 60, 'bolts glance off the ladder chain', lad);
    t.check(lad.cut && !lad.locked && lad.grabAfter, 'the saw cuts the chain and the ladder is free', lad);
  } else t.log('no street ladders in this ward to grille', lad);
  t.noErrors(errors);
};
module.exports.timeout = 240;

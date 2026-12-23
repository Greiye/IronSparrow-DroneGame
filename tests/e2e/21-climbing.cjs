// Climbing in a live ward (src/game/climb.js): the hands catch a 3.3 m wall in the air, jump climbs onto it,
// crouch at the edge lowers back to a hang, crouch lets go; a street lamp can be climbed. Keys are held until
// the state is seen, since software GL in CI runs a frame or two a second.
module.exports = async (t) => {
  const { page, errors } = await t.open();
  await t.startGame(page);
  await page.evaluate(async () => {
    const g = window.__game, h = g.human, { phys, R, own, GROUPS } = await import('/src/core/physics.js');
    for (const e of [...g.enemies.list]) g.enemies.kill(e, null, null, true);
    g.enemies.spawn = () => null; h.damage = () => {}; g.crouchMode = 'hold';
    // A block in the air over the base, clear of everything, facing the operator (yaw 0 looks along -z).
    const x = g.world.home.x, z = g.world.home.z, y = g.world.groundAt(x, z) + 40;
    const add = (X, Y, Z, a, b, c) => own(phys.world.createCollider(R.ColliderDesc.cuboid(a / 2, b / 2, c / 2).setTranslation(X, Y, Z).setCollisionGroups(GROUPS.static)), 'building', null);
    add(x, y - 0.5, z, 12, 1, 12); add(x, y + 1.65, z - 4, 6, 3.3, 4);
    window.__put = (dx, dy, dz, yaw) => {
      h.hold = null; h.holdCd = 0; h.setStance('stand'); h.vel.set(0, 0, 0); h.vy = 0; h.yaw = yaw; h.pitch = 0; h.st.v = h.st.max; h.st.winded = false;
      const p = { x: x + dx, y: y + dy, z: z + dz };
      h.pos.set(p.x, p.y, p.z); h.grounded = false;
      const b = { x: p.x, y: p.y + h.S.center, z: p.z }; h.body.setTranslation(b, true); h.body.setNextKinematicTranslation(b);
    };
    window.__h0 = { x, y, z };
  });
  const until = (fn, what) => page.waitForFunction(fn, null, { timeout: 40000 }).catch(() => { throw new Error(`never happened: ${what}`); });
  const K = page.keyboard;

  await K.down('KeyW');
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__put(0, 1.35, -1.5, 0));
  await until(() => window.__game.human.hold?.state === 'hang', 'hands catch the ledge');
  const hang = await page.evaluate(() => { const h = window.__game.human; return { y: h.pos.y - window.__h0.y, gun: Object.values(h.worldGuns).some((o) => o.visible), pose: h.anim.pose }; });
  t.check(Math.abs(hang.y - 1.3) < 0.05, 'hangs 2 m under the edge', hang);
  t.check(!hang.gun && hang.pose === 'ledgeHang', 'gun away, hanging pose', hang);
  await K.down('Space');
  await until(() => window.__game.human.hold?.state === 'climb' || window.__game.human.pos.y - window.__h0.y > 3.2, 'jump climbs up');
  await K.up('Space'); await K.up('KeyW');
  await until(() => !window.__game.human.hold && window.__game.human.grounded && window.__game.human.pos.y - window.__h0.y > 3.2, 'stands on top');
  t.log('climbed up');

  // Both keys in one frame, or a slow frame walks off the edge first.
  await page.evaluate(() => {
    window.__put(0, 3.31, -2.35, Math.PI); window.__game.human.grounded = true;
    for (const code of ['KeyW', 'KeyC']) dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
  });
  await until(() => ['lower', 'hang'].includes(window.__game.human.hold?.state), 'crouch at the edge lowers over it');
  await page.evaluate(() => { for (const code of ['KeyW', 'KeyC']) dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); });
  await until(() => window.__game.human.hold?.state === 'hang', 'hangs after lowering');
  await K.down('KeyC');
  await until(() => !window.__game.human.hold, 'crouch lets go');
  await K.up('KeyC');
  t.log('lowered and let go');

  // The nearest upright street lamp.
  const lamp = await page.evaluate(async () => {
    const { phys } = await import('/src/core/physics.js'), h = window.__game.human; let best = null, bd = 1e9;
    phys.world.forEachCollider((c) => {
      if (phys.owners.get(c.handle)?.type !== 'pole') return;
      const q = c.rotation(), p = c.translation(), d = Math.hypot(p.x - h.pos.x, p.z - h.pos.z);
      if (1 - 2 * (q.x * q.x + q.z * q.z) > 0.99 && d < bd) { bd = d; best = { x: p.x, z: p.z, base: p.y - c.halfHeight() }; }
    });
    return best;
  });
  t.check(lamp, 'the ward has street lamps');
  await page.evaluate((p) => { const o = window.__h0; window.__put(p.x - o.x, p.base + 0.05 - o.y, p.z + 0.65 - o.z, 0); window.__game.human.grounded = true; }, lamp);
  await K.down('KeyW'); await K.down('Space');
  await until(() => window.__game.human.hold?.kind === 'pole', 'jump at a lamp post takes hold');
  await K.up('Space');
  await page.waitForFunction((b) => window.__game.human.pos.y > b + 1.2, lamp.base, { timeout: 60000 });
  await K.up('KeyW');
  t.log('climbed a lamp post');
  t.noErrors(errors);
};
module.exports.timeout = 300;

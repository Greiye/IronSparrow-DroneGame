// One camera, two anchors (camRig.js): the shoulder view sits on a spring arm behind the eye, the
// view toggle eases between them, the body swaps for the viewmodel at the swap point (keeping its
// shadow), and 3rd-person shots leave the gun in the body's hands, aimed at the crosshair point.
module.exports = async (t) => {
  const { page, errors } = await t.open();
  await t.startGame(page);
  const state = () => page.evaluate(() => {
    const g = window.__game, h = g.human, c = g.camera, e = h.eye;
    const gun = Object.values(h.worldGuns).find((w) => w.visible);
    return {
      t: g.camRig?.t, arm: c.position.distanceTo(e), vm: h.vmGroup.visible,
      bodyLayer: h.model.root.layers.mask, gun: !!gun, muzzle: h.gunMuzzle().distanceTo(e),
      aim: h.aimPoint().distanceTo(e),
    };
  });
  const ots = await state();
  t.log('shoulder', ots);
  t.check(ots.t === 1, 'starts over the shoulder (default)', ots.t);
  t.check(ots.arm > 0.3 && ots.arm < 2.9, 'camera hangs on the arm behind the eye', ots.arm);
  t.check(ots.bodyLayer === 1 && !ots.vm, 'body drawn, viewmodel hidden', ots);
  t.check(ots.gun && ots.muzzle < 1.4, 'the body holds a gun, muzzle near the hands', ots.muzzle);
  t.check(ots.aim > 1, 'crosshair point lies out in front', ots.aim);
  // Toggle to first person: watch the blend pass through in-between values.
  const seen = await page.evaluate(async () => {
    const g = window.__game, ts = [];
    g.thirdPerson = false;
    const t0 = performance.now();
    await new Promise((r) => { const f = () => { ts.push(g.camRig.t); if (g.camRig.t === 0 || performance.now() - t0 > 8000) r(); else requestAnimationFrame(f); }; f(); });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return ts;
  });
  t.log('blend', seen.map((v) => +v.toFixed(2)));
  const fp = await state();
  t.log('first person', fp);
  t.check(fp.t === 0, 'reaches first person', fp.t);
  t.check(seen.length < 3 || seen.some((v) => v > 0 && v < 1), 'eases rather than cuts', seen);
  t.check(fp.arm < 0.35, 'camera at the eye', fp.arm);
  t.check(fp.vm && fp.bodyLayer === 1 << 3, 'viewmodel shown; body on the shadow-only layer', fp);
  // Back to the shoulder for a shot: the bolt leaves the world gun.
  await page.evaluate(() => { window.__game.thirdPerson = true; });
  await page.waitForFunction(() => window.__game.camRig.t === 1, null, { timeout: 15000 });
  await page.evaluate(() => {
    const g = window.__game, h = g.human, orig = g.combat.hitscan.bind(g.combat);
    window.__shots = [];
    g.combat.hitscan = (o, ...rest) => { window.__shots.push({ o: o.toArray(), muzzle: h.gunMuzzle().toArray(), cam: g.camera.position.toArray() }); return orig(o, ...rest); };
    h.cool = 0; h.reloading = 0; h.swapT = 0;
  });
  // Hold the trigger through the input layer (a real click needs pointer lock, which headless lacks).
  await page.evaluate(() => { const i = window.__input, held = i.held.bind(i); i.__held = held; i.held = (a) => a === 'fire' || held(a); });
  await page.waitForFunction(() => window.__shots.length > 0, null, { timeout: 20000 }).catch(() => {});
  const shots = await page.evaluate(() => { const i = window.__input; i.held = i.__held; return window.__shots; });
  t.log('shots', shots.length, shots[0]);
  t.check(shots.length > 0, 'holding the trigger fires');
  {
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    t.check(d(shots[0].o, shots[0].muzzle) < 0.5, 'the shot leaves the gun in the body\'s hands', d(shots[0].o, shots[0].muzzle));
    t.check(d(shots[0].o, shots[0].cam) > 0.5, 'not the shoulder camera', d(shots[0].o, shots[0].cam));
  }
  // Remote players hold the gun they have selected (net state slot 11), and old builds keep the default.
  const remote = await page.evaluate(async () => {
    const { RemoteHuman } = await import('/src/game/human.js');
    const g = window.__game, r = new RemoteHuman(g, 'rig-test', 'Rig');
    const shown = () => Object.entries(r.guns).filter(([, w]) => w.visible).map(([k]) => k);
    const base = [0, -50, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    const out = { start: shown() };
    r.push([...base, 'xb-hand']); out.hand = shown();
    r.push([...base, '']); out.empty = shown();
    r.push([...base, 'not-a-gun']); out.bogus = shown();
    r.push(base); out.old = shown();
    r.dispose?.();
    return out;
  });
  t.log('remote guns', remote);
  t.check(remote.start.join() === 'xb-repeater' && remote.hand.join() === 'xb-hand' && remote.empty.length === 0, 'remote operator shows the selected gun, or empty hands', remote);
  t.check(remote.bogus.length === 0 && remote.old.length === 0, 'unknown kinds and old builds change nothing', remote);
  t.noErrors(errors);
};
module.exports.timeout = 240;

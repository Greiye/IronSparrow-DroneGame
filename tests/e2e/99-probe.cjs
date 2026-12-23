module.exports = async (t) => {
  const { page, errors } = await t.open({ mobile: false });
  await t.startGame(page);
  await page.waitForTimeout(3000);
  const r = await page.evaluate(() => {
    const g = window.__game, THREE = g.camera.position.constructor, wf = g.warfront, E = g.enemies;
    const out = { forges: wf.works.length, masts: wf.works.filter((w) => w.mast).length, hatches: wf.works.flatMap((w) => w.shops).filter((s) => s.hatch).length };
    const m = wf.works[0].mast.pos; out.jamAtMast = wf.jamAt(m); out.jamFar = wf.jamAt(new THREE(m.x + 200, 0, m.z));
    // hatch: force open and drop a blast in it
    const s = wf.works[0].shops[0]; wf.t = 0; for (let i = 0; i < 400 && !s.hatch.open; i++) wf.update(0.1);
    out.hatchOpened = s.hatch.open;
    wf.blastShops(new THREE(s.hatch.x, s.hatch.y + 0.3, s.hatch.z), 3, 40); out.shopDeadAfterHatch = s.dead;
    // shield: a frontal aimed hit on a shield bearer
    const sb = E.list.find((e) => e.alive && e.shieldHp > 0 && !e.proxy);
    if (sb) { const fwd = new THREE(-Math.sin(sb.yaw), 0, -Math.cos(sb.yaw)); const p = sb.position.clone().addScaledVector(fwd, 0.3); p.y += 1.1 * (sb.T.scale || 1); const hp = sb.hp; E.damage(sb, 30, fwd.clone().negate().multiplyScalar(1.5), p, null, { aimed: true }); out.shieldHpLoss = hp - sb.hp; out.shieldLeft = sb.shieldHp;
      const back = sb.position.clone().addScaledVector(fwd, -0.3); back.y += 1.1 * (sb.T.scale || 1); E.damage(sb, 30, fwd.clone().multiplyScalar(1.5), back, null, { aimed: true }); out.backHpLoss = hp - sb.hp; }
    // pod: an aimed hit on a rocket carrier's rack
    const rc = E.list.find((e) => e.alive && !e.proxy && e.weapons.some((w) => w.id === 'rocket') && e.T.kind === 'humanoid');
    if (rc) { const fwd = new THREE(-Math.sin(rc.yaw), 0, -Math.cos(rc.yaw)); const p = rc.position.clone().addScaledVector(fwd, -0.4); p.y += 1.4 * (rc.T.scale || 1); E.damage(rc, 60, fwd.clone().multiplyScalar(1.5), p, null, { aimed: true }); out.podGone = !!(rc.plates.off & 32); out.rocketsLeft = rc.weapons.some((w) => w.id === 'rocket'); }
    out.shieldBearers = E.list.filter((e) => e.shieldHp > 0).length; out.rackers = E.list.filter((e) => !(e.plates?.off & 32) && e.T.kind === 'humanoid').length;
    return out;
  });
  await page.waitForTimeout(500);
  t.log(JSON.stringify(r));
  t.noErrors(errors, 'probe');
};
module.exports.timeout = 300;

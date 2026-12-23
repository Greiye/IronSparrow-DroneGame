// Overpasses: a road machine at the foot of a ramp walks up it onto the deck (the deck graph routes it:
// src/ai/decks.js FramedDecks). Angled ward: the gates are dry, the seams wade, underpasses cut the seams.
module.exports = async (t) => {
  const { page, errors } = await t.open({ storage: { 'skydrone.settings': { citySize: 'medium', cityLayout: 'angled', angledDefault: 1 } } });
  await t.startGame(page);
  const w0 = await page.evaluate(() => { const w = window.__game.world, H = w.bounds - 0 || 345;
    return { angled: w.angled, ov: w.overpasses.length, tun: w.tunnels.length, flood: w.floodY,
      gates: (w.gates || []).length, gateDepth: Math.max(...[[-1, 0], [0, -1], [0, 1], [1, 0]].map(([a, b]) => w.waterDepthAt(a * (H - 16) - (b ? 4 : 0), b * (H - 16)))) };
  });
  t.log(JSON.stringify(w0));
  t.check(w0.angled && w0.ov > 0, 'an angled ward with overpasses', w0);
  t.check(w0.gateDepth === 0, 'the gates stand dry on their causeways', w0);
  const r = await page.evaluate(async () => {
    const g = window.__game, w = g.world, o = w.overpasses[0], V = g.camera.position.constructor;
    g.human.pos.set(-1e3, 0, -1e3); // nothing to hunt
    const [fx, fz] = o.feet[0], dx = o.a.x - fx, dz = o.a.z - fz, n = Math.hypot(dx, dz);
    const e = g.enemies.spawn('walker', new V(fx - dx / n * 6, w.groundAt(fx, fz) + 1, fz - dz / n * 6));
    const goal = new V((o.a.x + o.b.x) / 2, o.y, (o.a.z + o.b.z) / 2);
    e.think = () => ({ goal, run: true });
    let maxY = -1e9;
    for (let k = 0; k < 400 && maxY < o.y - 0.4; k++) { await new Promise((res) => setTimeout(res, 250)); maxY = Math.max(maxY, e.position.y); }
    return { maxY, deck: o.y };
  });
  t.log(JSON.stringify(r));
  t.check(r.maxY > r.deck - 0.4, 'the walker climbs the ramp onto the overpass deck', r);
  t.noErrors(errors);
};
module.exports.timeout = 420; // the walk is in game time, slow on software GL

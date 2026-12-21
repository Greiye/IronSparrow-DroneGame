// Screen interference (src/ui/screenFx.js sets 2-4): EMP drops the field HUD and snows the edges, then it reboots;
// a flat deck cell dims the glass; witch-static is a dead zone (NO CARRIER); a traced hack and a hijack take the
// screen over; an intrusion opens the intruder chat, which types and shows the uplink bar. SHOT=dir saves stills.
const path = require('path');
module.exports = async (t) => {
  const { page, errors } = await t.open({ mobile: !!process.env.MOBILE });
  await t.startGame(page);
  const dir = process.env.SHOT;
  const shot = async (n) => { if (dir) await page.screenshot({ path: path.join(dir, `${n}.png`) }); };
  const st = () => page.evaluate(() => {
    const b = document.body.classList, q = (s) => document.querySelector(s), vis = (s) => { const e = q(s); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; };
    return { emp: b.contains('sf-emp'), take: b.contains('sf-take'), held: b.contains('sf-held'), dead: b.contains('sf-dead'), low: b.contains('sf-low'), crit: b.contains('sf-crit'),
      snow: +(q('#screen-fx .sf-snow').style.opacity || 0), intr: vis('#screen-fx .sf-intr'), chat: q('#screen-fx .sf-intr pre').textContent, bar: q('#screen-fx .sf-intr .st').textContent,
      carrier: vis('#screen-fx .sf-carrier'), cell: vis('#screen-fx .sf-cell') ? q('#screen-fx .sf-cell').textContent : '', post: vis('#screen-fx .sf-post') };
  });
  await page.evaluate(() => { const g = window.__game; g.human.hp = g.human.maxHp || 100; g.enemies?.list?.forEach?.((e) => { e.hp = 0; }); });

  // EMP
  await page.evaluate(() => window.__game.applyLocalEmp('h', 5));
  await page.waitForTimeout(350);
  const e1 = await st(); await shot('emp-1-signal-loss');
  t.check(e1.emp && e1.snow > 0.3 && e1.post, 'EMP: HUD out, snow, NO SIGNAL', e1);
  await page.waitForTimeout(1500);
  const e2 = await st(); await shot('emp-2-reboot');
  t.check(e2.snow < e1.snow, 'EMP: snow recedes', [e1.snow, e2.snow]);
  await page.waitForFunction(() => document.querySelector('#screen-fx .sf-post').hidden, null, { timeout: 30000 }); // sim time: slow on software GL
  await page.waitForTimeout(300);
  const e3 = await st();
  t.check(!e3.emp && !e3.post && e3.snow < 0.02, 'EMP: over, HUD back', e3);

  // low cell (only with the deck carried)
  await page.evaluate(() => { const g = window.__game; if (!g.human.weapons.includes('hack')) g.human.weapons.push('hack'); g.deck.battery = 14; });
  await page.waitForTimeout(300);
  const p1 = await st(); await shot('power-low');
  t.check(p1.low && !p1.crit && /DECK CELL 1\d%/.test(p1.cell), 'low cell', p1);
  await page.evaluate(() => { window.__game.deck.battery = 4; });
  await page.waitForTimeout(300);
  const p2 = await st();
  t.check(p2.crit && /CRITICAL/.test(p2.cell), 'critical cell', p2);
  await page.evaluate(() => { window.__game.deck.battery = 100; });

  // dead zone
  await page.evaluate(() => { const g = window.__game; g.song.jams.push({ pos: g.human.pos.clone(), r: 60, t: 4 }); });
  await page.waitForTimeout(400);
  const d1 = await st(); await shot('dead-zone');
  t.check(d1.dead && d1.carrier && d1.snow > 0.2, 'dead zone: NO CARRIER and edge snow', d1);
  await page.evaluate(() => { window.__game.song.jams.length = 0; });
  await page.waitForTimeout(300);
  t.check(!(await st()).dead, 'dead zone clears');

  // traced: takeover + chat
  await page.evaluate(() => window.__game.screenFx.event('traced', { pos: window.__game.human.pos }));
  await page.waitForTimeout(250);
  const tr = await st(); await shot('traced-takeover');
  t.check(tr.take && tr.intr, 'traced: takeover and intruder chat', tr);
  await page.waitForFunction(() => document.querySelector('#screen-fx .sf-intr').hidden, null, { timeout: 40000 }); // closes once quiet

  // intrusion, then hijack, then hop (drone view: the chat shows over the feed too)
  await page.evaluate(() => window.__launch());
  await page.waitForFunction(() => window.__game.controlMode === 'drone' && window.__game.bot, null, { timeout: 10000 });
  await page.evaluate(() => { const g = window.__game; g.droneIntrusion(g.selfId, 0, 8); });
  await page.waitForTimeout(3000);
  const i1 = await st(); await shot('intrusion-chat');
  t.check(i1.intr && /UPLINK/.test(i1.bar) && /foreign session/.test(i1.chat), 'intrusion: chat types, uplink bar', i1);
  await page.evaluate(() => { const g = window.__game; g.droneHijack(g.selfId, 0, 6); });
  await page.waitForTimeout(300);
  const i2 = await st(); await shot('hijack-takeover');
  t.check(i2.take && i2.held && /HOSTILE/.test(i2.bar), 'hijack: takeover, hostile chrome', i2);
  await page.keyboard.press('KeyJ');
  await page.evaluate(() => { const g = window.__game; if (g.bot.hijackT > 0) { g.bot.hijackT = 0; g.bot.hopT = 1.5; } });
  await page.waitForFunction(() => /re-keyed/.test(document.querySelector('#screen-fx .sf-intr pre').textContent), null, { timeout: 30000 });
  const i3 = await st();
  t.check(!i3.held && /re-keyed/.test(i3.chat), 'hop: session killed', i3);
  t.noErrors(errors);
};

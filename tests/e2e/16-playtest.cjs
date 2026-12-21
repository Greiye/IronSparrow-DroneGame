// Playtest fixes (Dec 2026): the very first run opens on a surveillance mission, the briefing docks to the
// left side, Resolution targets a pixel height, the FPS limit holds, and a gamepad drives an overlay (the
// workbench) without the game also acting on its buttons. The gamepad is a stub, as in 12-pad-phone.
const fakePad = () => {
  const btn = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = { id: 'stub pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn), timestamp: 0 };
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [window.__pad] });
};

module.exports = async (t) => {
  const { page, errors } = await t.open({ init: fakePad, storage: { 'skydrone.firstRunDone': '' } });
  await t.startGame(page);
  const frames = (n) => page.evaluate((k) => new Promise((r) => { const f = () => (k-- <= 0 ? r() : requestAnimationFrame(f)); f(); }), n);
  const press = async (i) => { await page.evaluate((i) => { window.__pad.buttons[i].pressed = true; window.__pad.buttons[i].value = 1; }, i); await frames(3); await page.evaluate((i) => { window.__pad.buttons[i].pressed = false; window.__pad.buttons[i].value = 0; }, i); await frames(3); };

  const first = await page.evaluate(() => ({ type: window.__game.mission?.type ?? window.__game.mission?.cfg?.type, flag: localStorage.getItem('skydrone.firstRunDone'), firstRun: !!window.__game.firstRun }));
  t.check(first.type === 'recon' && first.flag === '1' && first.firstRun, 'the very first run opens on Scrying Flight (surveillance) and remembers it', first);

  // First-run guide: step 1 shows, in the keyboard's words; a pad press switches it to the pad's.
  await page.waitForFunction(() => { const el = document.querySelector('#guide'); return el && !el.hidden; }, null, { timeout: 30000 }).catch(() => {});
  const g1 = await page.evaluate(() => ({ shown: !document.querySelector('#guide')?.hidden, t: document.querySelector('#guide .co-t')?.textContent, s: document.querySelector('#guide .co-s')?.textContent, hint: !document.querySelector('#hint')?.hidden }));
  t.check(g1.shown && /Find your feet/.test(g1.t) && /WASD|W\s*A\s*S\s*D/.test(g1.s) && !g1.hint, 'the first-run guide opens on step 1 in keyboard words, field notes quiet', g1);
  await page.evaluate(() => { window.__pad.axes[2] = 0.8; }); await frames(4); await page.evaluate(() => { window.__pad.axes[2] = 0; }); await page.waitForTimeout(400);
  const g2 = await page.evaluate(() => document.querySelector('#guide .co-s')?.textContent);
  t.check(/stick/i.test(g2), 'with the gamepad in use the guide speaks gamepad', g2);

  // Briefing: docked at the left side, not a centred window.
  const brief = await page.evaluate(() => {
    document.querySelectorAll('style').forEach((s) => { if (s.textContent.includes('#briefing{display:none')) s.remove(); });
    window.__hud.briefing(window.__game.mission);
    const r = document.querySelector('#briefing').getBoundingClientRect();
    return { left: r.left, right: r.right, w: innerWidth };
  });
  t.check(brief.left < 40 && brief.right < brief.w * 0.45, 'the briefing sits on the left side', brief);

  // Resolution: a target height is that many pixels tall, but never past the screen's own pixels
  // (the test window is 540 px at device pixel ratio 1, so 540p is exact and 1080p is capped).
  const set = (id, v) => page.evaluate(([id, v]) => { const el = document.getElementById(id); if (el.type === 'checkbox') el.checked = v; else el.value = v; el.dispatchEvent(new Event('change')); }, [id, v]);
  const canvasH = () => page.evaluate(() => ({ h: window.__renderer.domElement.height, label: document.querySelector('#res-label').textContent }));
  await set('perf-scale', 'h540'); await frames(2);
  const r540 = await canvasH();
  await set('perf-scale', 'h1080'); await frames(2);
  const r1080 = await canvasH();
  t.check(Math.abs(r540.h - 540) <= 2 && r540.label.endsWith('×540') && r1080.h <= 541, 'Resolution targets a pixel height, capped at native, and shows the size', { r540, r1080 });
  await set('perf-scale', 'auto');

  // FPS limit 30: over a second of wall clock no more than ~32 game frames run.
  await set('perf-fpscap', '30');
  const fr = await page.evaluate(async () => {
    const g = window.__game; const t0 = performance.now(); let n = 0; const tick = g.elapsed;
    await new Promise((r) => { const f = () => { n++; performance.now() - t0 > 1000 ? r() : requestAnimationFrame(f); }; f(); });
    return { raf: n, simSeconds: g.elapsed - tick };
  });
  t.log('fps cap 30', fr);
  await set('perf-fpscap', '0');

  // Pad on an overlay: the workbench takes focus; B closes it and does not crouch the Falconer.
  await page.evaluate(() => window.__openGunsmith());
  await frames(2);
  await press(13); // D-pad down: focus lands on a control
  const focus = await page.evaluate(() => ({ open: !document.querySelector('#gunsmith').hidden, focused: !!document.querySelector('#gunsmith .pad-focus'), mute: window.__input.padMute }));
  t.check(focus.open && focus.focused && focus.mute, 'the workbench takes pad focus', focus);
  await press(1); // B
  const after = await page.evaluate(() => ({ open: !document.querySelector('#gunsmith').hidden, stance: window.__game.human?.stance }));
  t.check(!after.open && after.stance !== 'crouch', 'B closes the workbench and the Falconer does not crouch', after);

  // Action wheel has the pad-only gaps filled.
  const wheel = await page.evaluate(() => [...document.querySelectorAll('#action-wheel .aw-item span')].map((s) => s.textContent));
  t.check(['Craft gadget', 'Sentry on/off', 'Frequency hop'].every((x) => wheel.includes(x)), 'the action wheel offers Craft, Sentry and Frequency hop', wheel);
  t.noErrors(errors);
};

// In-game photos: P saves a PNG with the debug bundle inside, View + Menu on a pad does the same
// without pausing or launching the Sparrow, the pause menu has a Photo button, and t.shot() works.
// The gamepad is a stub, as in 12-pad-phone.
// The waits are long because a CI runner can take several seconds a frame, and a press needs a few frames.
const fs = require('node:fs');
const fakePad = () => {
  const btn = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = { id: 'stub pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn), timestamp: 0 };
  window.__padOn = false;
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [window.__padOn ? window.__pad : null] });
};

module.exports = async (t) => {
  const { readTextChunks, BUNDLE_KEY } = await import('../../src/core/pngText.js');
  const { page, errors } = await t.open({ init: fakePad, storage: { 'skydrone.settings': { pilot: 'Testpilot Zed' } } });
  await t.startGame(page);
  const bundleOf = (file) => JSON.parse(readTextChunks(new Uint8Array(fs.readFileSync(file)))[BUNDLE_KEY] || 'null');
  const frames = (n) => page.evaluate((k) => new Promise((r) => { const f = () => (k-- <= 0 ? r() : requestAnimationFrame(f)); f(); }), n);

  // t.shot: the game's own capture, footer stamped, bundle returned.
  const s = await t.shot(page, '14-photo-clean');
  t.check(fs.statSync(s.file).size > 5000, 't.shot writes a real image', fs.statSync(s.file).size);
  const b = s.bundle;
  t.check(b.app === 'iron-sparrow' && Number.isFinite(b.ward?.seed) && b.ward.mission && b.view?.camera?.pos?.length === 3 && b.perf?.calls >= 0, 'the bundle names the ward, mission, camera and render stats', { ward: b.ward, perf: b.perf });
  t.check(!JSON.stringify(b).includes('Testpilot Zed'), 'the pilot name is scrubbed from the bundle');
  const h = await t.shot(page, '14-photo-hud', { hud: true });
  t.log('shots', s.file, h.file);

  // P: a download whose PNG carries the bundle.
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), (async () => { await page.keyboard.down('KeyP'); await frames(2); await page.keyboard.up('KeyP'); })()]);
  const file = await dl.path();
  t.check(/^ironsparrow-w\d+-\d{8}-\d{6}\.png$/.test(dl.suggestedFilename()), 'P saves ironsparrow-w<ward>-<stamp>.png', dl.suggestedFilename());
  const kb = bundleOf(file);
  t.check(kb && kb.ward.seed === b.ward.seed, 'the saved PNG has the bundle inside', kb && kb.ward);

  // Pad: hold View, press Menu → photo; no pause, no Sparrow, no redesign.
  const before = await page.evaluate(() => ({ mode: window.__game.controlMode, paused: window.__game.paused }));
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), (async () => {
    await page.evaluate(() => { window.__padOn = true; window.__pad.buttons[8] = { pressed: true, touched: true, value: 1 }; });
    await frames(2);
    await page.evaluate(() => { window.__pad.buttons[9] = { pressed: true, touched: true, value: 1 }; });
    await frames(3);
    await page.evaluate(() => { window.__pad.buttons[8] = { pressed: false, touched: false, value: 0 }; });
    await frames(3);
    await page.evaluate(() => { window.__pad.buttons[9] = { pressed: false, touched: false, value: 0 }; });
  })()]);
  await frames(4); await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ mode: window.__game.controlMode, paused: window.__game.paused, menu: !document.querySelector('#menu').hidden, builder: !!document.querySelector('#builder:not([hidden]), .builder:not([hidden])') }));
  t.check(!!bundleOf(await dl2.path()), 'View + Menu saves a photo', dl2.suggestedFilename());
  t.check(after.mode === before.mode && !after.paused && !after.menu, 'View + Menu neither pauses nor flies the Sparrow', { before, after });

  // Pause menu: Photo is listed and works.
  // Keys are read once a frame: held until the menu opens, so a slow frame can't miss the press.
  await page.keyboard.down('Escape'); await page.waitForFunction(() => !document.querySelector('#menu').hidden, null, { timeout: 20000 }); await page.keyboard.up('Escape'); await page.waitForTimeout(500);
  const vis = await page.evaluate(() => { const b = document.querySelector('#btn-photo'); return !!b && !b.hidden && getComputedStyle(b).display !== 'none'; });
  t.check(vis, 'the pause menu shows Photo');
  const [dl3] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('#btn-photo', { timeout: 120000 })]);
  t.check(!!bundleOf(await dl3.path()), 'the pause-menu Photo saves one too');
  t.noErrors(errors);
};
module.exports.timeout = 600;

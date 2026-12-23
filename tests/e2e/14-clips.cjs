// Rolling clips: off by default and free then; on, the ring gives a playable file with the bundle
// inside, P saves it next to the photo, and the Low preset turns it off. Sound is checked in
// 14-clip-recorder: at seconds a frame the game's page has no time left to pass it on.
const fs = require('node:fs');

module.exports = async (t) => {
  const M = await import('mediabunny');
  const read = async (file) => {
    const inp = new M.Input({ formats: M.ALL_FORMATS, source: new M.BufferSource(fs.readFileSync(file)) });
    const v = await inp.getPrimaryVideoTrack(), a = await inp.getPrimaryAudioTrack();
    const first = v && await new M.EncodedPacketSink(v).getFirstPacket();
    return { seconds: await inp.computeDuration(), w: v?.displayWidth, h: v?.displayHeight, codec: v?.codec, key: first?.type === 'key', t0: first?.timestamp, audio: a?.codec || null, comment: (await inp.getMetadataTags()).comment || '' };
  };
  // The page itself has to be able to play what it made, and the picture has to be the game, not black.
  const plays = (page, file, ext) => page.evaluate(async ([b64, mime]) => {
    const el = document.createElement('video'); el.muted = true;
    el.src = URL.createObjectURL(await (await fetch(`data:${mime};base64,${b64}`)).blob());
    const on = (e) => new Promise((res, rej) => { el.addEventListener(e, res, { once: true }); el.addEventListener('error', () => rej(new Error(el.error?.message || 'video error')), { once: true }); });
    await on('loadeddata'); el.currentTime = 1; await on('seeked');
    const c = document.createElement('canvas'); c.width = 64; c.height = 36;
    const x = c.getContext('2d'); x.drawImage(el, 0, 0, 64, 36);
    const px = x.getImageData(0, 0, 64, 30).data; let lo = 255, hi = 0;
    for (let i = 0; i < px.length; i += 4) { const l = (px[i] + px[i + 1] + px[i + 2]) / 3; lo = Math.min(lo, l); hi = Math.max(hi, l); }
    return { duration: el.duration, range: hi - lo };
  }, [fs.readFileSync(file).toString('base64'), `video/${ext}`]);
  // A CI runner can take several seconds a frame, so wait for recorded seconds, not wall time.
  const fill = async (page, secs, what) => {
    let r;
    for (const end = Date.now() + 240000; Date.now() < end;) {
      r = await page.evaluate(() => window.__clip({ peek: true }));
      if (r.held >= secs) return;
      await page.waitForTimeout(3000);
    }
    t.check(false, what, r);
  };

  // Off (the default): no recorder.
  const { page, errors } = await t.open({ viewport: { width: 640, height: 360 }, storage: { 'skydrone.settings': { pilot: 'Testpilot Zed' } } });
  await t.startGame(page);
  const off = await page.evaluate(() => window.__clip());
  t.check(off.state === 'off' && off.stats.frames === 0, 'clips are off by default and copy no frame', off);

  // On, through the option itself.
  await page.evaluate(() => { const c = document.querySelector('#opt-clips'); c.checked = true; document.querySelector('#opt-cliplen').value = '10'; c.dispatchEvent(new Event('change')); });
  await page.mouse.click(320, 180); // a real click: a page may only start its sound after one
  await fill(page, 3, 'the ring fills once the option is on');
  const c = await t.clip(page, '14-clip');
  t.log('clip', { ...c });
  const f = await read(c.file);
  t.log('file', { ...f, comment: f.comment.length });
  t.check(f.key && f.t0 === 0 && f.seconds > 2 && f.seconds < 14, 'the file opens on a keyframe at 0 and lasts no longer than asked', { ...f, comment: 0 });
  t.check(f.w === c.size.w && f.h === c.size.h && f.w % 2 === 0, 'the picture has the capped size', { w: f.w, h: f.h, size: c.size });
  t.check(JSON.parse(f.comment).ward.seed != null && !f.comment.includes('Testpilot Zed'), 'the scrubbed bundle is in the clip');
  const p = await plays(page, c.file, c.ext);
  t.check(p.range > 12, 'the clip plays and shows a picture', p);

  // P saves the photo and the clip under one name.
  const got = [], said = [];
  page.on('download', (d) => got.push(d));
  page.on('console', (m) => { if (m.type() === 'warning') said.push(m.text().slice(0, 200)); });
  const frames = (n) => page.evaluate((k) => new Promise((r) => { const g = () => (k-- <= 0 ? r() : requestAnimationFrame(g)); g(); }), n);
  await page.evaluate(() => { window.__keys = []; for (const k of ['keydown', 'keyup']) addEventListener(k, (e) => window.__keys.push(k + ' ' + e.code + ' ' + Math.round(performance.now())), true); });
  await page.keyboard.down('KeyP'); await frames(2); await page.keyboard.up('KeyP');
  for (let i = 0; i < 480 && got.length < 2; i++) await page.waitForTimeout(500);
  const why = got.length < 2 && await page.evaluate(async () => ({ running: window.__game.running, paused: window.__game.paused, waiting: !!window.__game.photoReq, keys: window.__keys, now: Math.round(performance.now()), toast: document.querySelector('#toast')?.textContent, dead: window.__game.human?.alive === false, focus: document.activeElement?.id || document.activeElement?.tagName, clip: await window.__clip({ peek: true }) }));
  const names = got.map((d) => d.suggestedFilename()).sort();
  t.check(names.length === 2 && names.some((n) => n.endsWith('.png') && names.includes(n.replace(/png$/, c.ext))), 'P saves the photo and the clip', { names, why, said });

  // A pause is left out of the clip; the Low preset turns recording off.
  await page.keyboard.press('Escape'); await page.waitForFunction(() => window.__game.paused, null, { timeout: 30000 });
  await frames(2);
  const n1 = await page.evaluate(async () => (await window.__clip({ peek: true })).stats.frames);
  await page.waitForTimeout(4000);
  const n2 = await page.evaluate(async () => (await window.__clip({ peek: true })).stats.frames);
  t.check(n1 === n2, 'nothing is recorded while paused', { n1, n2 });
  await page.evaluate(() => { window.__game.perfLow = true; }); await frames(3);
  const low = await page.evaluate(() => window.__clip());
  t.check(low.state === 'off', 'the Low preset turns clips off', low.state);
  t.noErrors(errors);
};
module.exports.timeout = 900;

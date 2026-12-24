#!/usr/bin/env node
// Play shots: a scripted tour of one fixed ward, photographed at the same moments, for before/after
// review of a PR (.github/workflows/play-shots.yml). Same seed, same seeded Math.random, same settings
// each run, so differences come from the code, not the dice.
//   node tools/play-shots.cjs <url> <outdir>
// Writes <outdir>/<shot>.png and <outdir>/manifest.json (each shot's status and its debug bundle), and
// game-time clips as <outdir>/<clip>.gif + .mp4 (the clock held and stepped, so a slow runner still
// records real-speed motion; needs ffmpeg and a build with window.__clock).
// Uses the game's own photo (window.__photo, HUD redrawn) where the build has it, else a page screenshot.
const fs = require('node:fs');
const path = require('node:path');
const { chromium, GL_ARGS, openPage, startGame, gameClip } = require('../tests/lib.cjs');

const SEED = 20261223;

// Before the game boots: fixed ward seed, seeded Math.random, settings pinned so a player's defaults
// (or a new default) don't change the picture by themselves. `time` picks the time of day.
const pin = ([seed, time]) => {
  let s = (seed * 2654435761) >>> 0;
  Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  window.__wardSeed = seed;
  try {
    const cur = JSON.parse(localStorage.getItem('skydrone.settings') || '{}');
    if (!cur.__pinned) localStorage.setItem('skydrone.settings', JSON.stringify({ ...cur, __pinned: 1, citySize: 'medium', cityLayout: 'grid', timeOfDay: time, hints: false, telemetry: false, dayDefault: 1, goldenDefault: 1, gradeOff: 1 }));
  } catch { /* storage blocked */ }
};

async function capture(page, file) {
  const r = await page.evaluate(() => (window.__photo ? window.__photo({ hud: true, embed: true }) : null)).catch(() => null);
  if (r?.dataUrl) { fs.writeFileSync(file, Buffer.from(r.dataUrl.split(',')[1], 'base64')); return { method: 'photo', bundle: r.bundle }; }
  await page.screenshot({ path: file });
  return { method: 'screenshot', bundle: null };
}

const frames = (page, n) => page.evaluate((k) => new Promise((r) => { const f = () => (k-- <= 0 ? r() : requestAnimationFrame(f)); f(); }), n);
const tap = async (page, key) => { await page.keyboard.down(key); await frames(page, 2); await page.keyboard.up(key); await frames(page, 2); };
const immortal = (page) => page.evaluate(() => { const h = window.__game?.human; if (h) { h.hp = 1e6; h.maxHp = 1e6; } });

// Each scene: what to do before the shot. Scenes run in order on one page and build on each other.
const DESKTOP = [
  ['foot', async () => {}],
  ['flight', async (page) => { await page.evaluate(() => window.__launch()); await page.waitForFunction(() => window.__game.controlMode === 'drone', null, { timeout: 15000 }); await page.waitForTimeout(3000); }],
  ['pip', async (page) => { await tap(page, 'KeyT'); await page.waitForFunction(() => window.__game.controlMode === 'human', null, { timeout: 10000 }); await page.waitForTimeout(2500); }],
  ['slate', async (page) => {
    const slot = await page.evaluate(() => window.__game.human?.weapons?.indexOf('hack'));
    if (!(slot >= 0 && slot < 3)) throw new Error('no hack slate in the loadout');
    await tap(page, `Digit${slot + 1}`); await page.waitForTimeout(800);
    await page.mouse.move(480, 270); await page.mouse.down({ button: 'right' }); await page.waitForTimeout(1200);
  }, async (page) => { await page.mouse.up({ button: 'right' }); }],
];
const NIGHT = [['night', async (page) => { await page.waitForTimeout(1500); }]];
const PHONE = [
  ['phone-foot', async () => {}],
  ['phone-flight', async (page) => { await page.evaluate(() => window.__launch()); await page.waitForFunction(() => window.__game.controlMode === 'drone', null, { timeout: 15000 }); await page.waitForTimeout(3000); }],
];

// Game-time clips: [name, seconds, fps, during(page, frame)]. Keys pressed in `during` act on that frame.
const CLIPS = [
  ['clip-launch', 4, 12, async (page, i) => {
    if (i === 0) await page.evaluate(() => window.__launch());
    if (i === 14) await page.keyboard.down('Space'); // climb
    if (i === 30) { await page.keyboard.up('Space'); await page.keyboard.down('KeyW'); } // then pitch forward
  }],
];

(async () => {
  const [url, out = 'play-shots'] = process.argv.slice(2);
  if (!url) { console.error('usage: node tools/play-shots.cjs <url> [outdir]'); process.exit(2); }
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: GL_ARGS });
  const manifest = { url, seed: SEED, at: new Date().toISOString(), shots: [] };
  const run = async (scenes, { mobile = false, time = 'golden' } = {}) => {
    let page, ctx, errors = [];
    try {
      ({ page, ctx, errors } = await openPage(url, { browser, mobile, init: [pin, [SEED, time]] }));
      await startGame(page);
      await immortal(page);
      await page.waitForTimeout(1500);
    } catch (e) {
      for (const [name] of scenes) manifest.shots.push({ name, ok: false, error: `boot: ${e.message.split('\n')[0]}` });
      await ctx?.close().catch(() => {});
      return;
    }
    for (const [name, before, after] of scenes) {
      const t0 = Date.now();
      try {
        await before(page);
        await immortal(page);
        const r = await capture(page, path.join(out, `${name}.png`));
        manifest.shots.push({ name, ok: true, ms: Date.now() - t0, ...r, errors: errors.splice(0) });
        if (after) await after(page);
      } catch (e) {
        manifest.shots.push({ name, ok: false, error: e.message.split('\n')[0], errors: errors.splice(0) });
      }
      console.log(`${manifest.shots.at(-1).ok ? 'ok  ' : 'FAIL'} ${name}`);
    }
    await ctx.close().catch(() => {});
  };
  await run(DESKTOP);
  await run(NIGHT, { time: 'night' });
  await run(PHONE, { mobile: true });
  manifest.clips = [];
  for (const [name, seconds, fps, during] of CLIPS) {
    let ctx;
    try {
      const o = await openPage(url, { browser, init: [pin, [SEED, 'golden']] }); ctx = o.ctx;
      await startGame(o.page); await immortal(o.page); await o.page.waitForTimeout(1500);
      if (!(await o.page.evaluate(() => !!window.__clock))) throw new Error('this build has no game-time clock');
      const r = await gameClip(o.page, name, { seconds, fps, during, dir: out });
      for (const k of ['KeyW', 'Space']) await o.page.keyboard.up(k).catch(() => {});
      fs.rmSync(r.dir, { recursive: true, force: true }); // the frames: the MP4 holds them
      if (!r.gif) throw new Error(`ffmpeg: ${r.ffmpegError || 'no output'}`);
      manifest.clips.push({ name, ok: true, frames: r.frames, fps, gameSeconds: r.gameSeconds, wallSeconds: r.wallSeconds, errors: o.errors.splice(0) });
    } catch (e) {
      manifest.clips.push({ name, ok: false, error: e.message.split('\n')[0] });
    }
    console.log(`${manifest.clips.at(-1).ok ? 'ok  ' : 'FAIL'} ${name}`);
    await ctx?.close().catch(() => {});
  }
  await browser.close();
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`saved to ${out}`);
  process.exit(manifest.shots.some((s) => s.ok) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

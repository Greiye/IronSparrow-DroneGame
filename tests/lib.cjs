// Shared helpers for the browser tests (tests/e2e/*.cjs). Each test exports `async (t) => {}` and
// throws on failure; `t` carries the page, helpers and the server URL. Run with `npm test`.
let playwright;
try { playwright = require('playwright'); } catch {
  console.error('tests need Playwright with Chromium: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}
const { chromium, devices } = playwright;

const GL_ARGS = ['--use-gl=angle', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'];
const HINTS_SEEN = ['start', 'drone', 'signal', 'seen', 'slate', 'trace', 'junction', 'loom', 'loot', 'hurt', 'water', 'hold', 'forge', 'vehicle', 'dronelost', 'intrusion', 'counterhex'];

class AssertionError extends Error {}
function check(cond, msg, data) { if (!cond) throw new AssertionError(`${msg}${data !== undefined ? ` — got ${JSON.stringify(data)}` : ''}`); }

async function openPage(url, { mobile = false, storage = {}, browser, init, query = '', viewport = { width: 960, height: 540 } } = {}) {
  const ctx = await browser.newContext(mobile ? { ...devices['Pixel 7 landscape'] } : { viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(`console: ${m.text().slice(0, 300)}`); });
  await page.addInitScript(([st, hints]) => {
    if (sessionStorage.getItem('__t_init')) return; // only on the first load: tests may reload on purpose
    sessionStorage.setItem('__t_init', '1');
    localStorage.clear();
    localStorage.setItem('skydrone.prologue', '1');
    localStorage.setItem('skydrone.firstRunDone', '1'); // the first-run surveillance ward + guided hints; pass storage {'skydrone.firstRunDone': ''} to get them
    localStorage.setItem('skydrone.coldopen', '1'); // the cold open has its own test (11-cold-open); pass storage {'skydrone.coldopen': ''} to play it
    localStorage.setItem('skydrone.hints', JSON.stringify(hints));
    for (const [k, v] of Object.entries(st)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, [storage, HINTS_SEEN]);
  if (init) await (Array.isArray(init) ? page.addInitScript(init[0], init[1]) : page.addInitScript(init)); // e.g. stub browser APIs (a fake gamepad) before the game loads; [fn, arg] passes an argument
  await page.goto(url + query);
  await page.waitForFunction(() => window.__game && document.querySelector('#loading').hidden, null, { timeout: 120000 });
  return { page, ctx, errors };
}

// Menu → Play (or Continue) → skip the intro → hide briefing/poster overlays.
async function startGame(page, { button = '#btn-play', before } = {}) {
  if (before) await page.evaluate(before);
  await page.evaluate((sel) => document.querySelector(sel).click(), button);
  await page.waitForFunction(() => window.__game?.running, null, { timeout: 180000 });
  // Input is polled once a frame, and CI's software GL can run under 1 fps, so a quick press is missed:
  // hold Space across two frames before letting go.
  const frames = (n) => page.evaluate((k) => new Promise((r) => { const f = () => (k-- <= 0 ? r() : requestAnimationFrame(f)); f(); }), n);
  for (let i = 0; i < 10; i++) {
    if (await page.evaluate(() => !window.__game.intro)) break;
    await page.keyboard.down('Space'); await frames(2); await page.keyboard.up('Space'); await frames(2);
  }
  await page.waitForFunction(() => window.__game && !window.__game.intro, null, { timeout: 120000 });
  await page.addStyleTag({ content: '#briefing{display:none !important} #poster{display:none !important}' });
  await page.waitForTimeout(1000);
}

// In-game photo through the game's own capture path (window.__photo): the composed frame with its
// footer, written as PNG to $SHOTS (default test-shots/). Returns the debug bundle for checks.
// hud: true redraws the HUD onto it, as the "HUD in photos" option does. embed: true keeps the bundle inside the file, as a saved photo has it.
async function shot(page, name, { hud = false, embed = false, dir = process.env.SHOTS || 'test-shots' } = {}) {
  const r = await page.evaluate((o) => window.__photo(o), { hud, embed });
  check(r && /^data:image\/png;base64,/.test(r.dataUrl), `t.shot(${name}): the game gave no photo`, r && Object.keys(r));
  const fs = require('node:fs'), path = require('node:path');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name.replace(/[^\w.-]+/g, '-')}.png`);
  fs.writeFileSync(file, Buffer.from(r.dataUrl.split(',')[1], 'base64'));
  return { file, bundle: r.bundle };
}

// The rolling clip so far (option "Rolling clip" on), written next to the shots. Returns its facts.
async function clip(page, name, { dir = process.env.SHOTS || 'test-shots' } = {}) {
  const r = await page.evaluate(() => window.__clip());
  check(r?.dataUrl, `t.clip(${name}): the game gave no clip`, r);
  const fs = require('node:fs'), path = require('node:path');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name.replace(/[^\w.-]+/g, '-')}.${r.ext}`);
  fs.writeFileSync(file, Buffer.from(r.dataUrl.split(',')[1], 'base64'));
  return { ...r, dataUrl: undefined, file };
}

// A clip in game time: the game's clock is held and stepped 1/fps at a time, each frame grabbed (HUD
// redrawn, footer stamped), then ffmpeg makes <name>.mp4 and a small <name>.gif (GIFs play inline in a PR
// comment). `during(page, i)` runs before frame i, e.g. to press keys; keys pressed there are read by that
// frame. Without ffmpeg the frames are kept and mp4/gif are null. The clock is released afterwards.
async function gameClip(page, name, { seconds = 4, fps = 15, hud = true, during = null, gifWidth = 480, dir = process.env.SHOTS || 'test-shots' } = {}) {
  const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
  const safe = name.replace(/[^\w.-]+/g, '-'), frames = path.join(dir, `${safe}-frames`);
  fs.rmSync(frames, { recursive: true, force: true }); fs.mkdirSync(frames, { recursive: true });
  const n = Math.max(1, Math.round(seconds * fps)), ms = 1000 / fps, t0 = Date.now();
  check(await page.evaluate(() => !!window.__clock), `t.gameClip(${name}): this build has no window.__clock`);
  const start = await page.evaluate(() => window.__clock.hold());
  try {
    for (let i = 0; i < n; i++) {
      if (during) await during(page, i);
      const url = await page.evaluate(([m, h]) => window.__clock.grab({ ms: m, hud: h }), [ms, hud]);
      fs.writeFileSync(path.join(frames, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    }
  } finally { await page.evaluate(() => window.__clock.release()).catch(() => {}); }
  const out = { frames: n, fps, gameSeconds: n / fps, wallSeconds: (Date.now() - t0) / 1000, start, dir: frames, mp4: null, gif: null };
  const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const mp4 = path.join(dir, `${safe}.mp4`), gif = path.join(dir, `${safe}.gif`), inp = path.join(frames, '%04d.jpg');
    ff(['-framerate', String(fps), '-i', inp, '-c:v', 'libx264', '-crf', '26', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-movflags', '+faststart', mp4]);
    out.mp4 = mp4;
    ff(['-framerate', String(fps), '-i', inp, '-vf', `fps=${Math.min(fps, 12)},scale=${gifWidth}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, gif]);
    out.gif = gif;
  } catch (e) { out.ffmpegError = String(e.stderr || e.message).split('\n')[0]; }
  return out;
}

function noErrors(errors, where = '') { check(errors.length === 0, `page errors${where ? ` (${where})` : ''}`, errors.slice(0, 5)); }

module.exports = { chromium, devices, GL_ARGS, check, openPage, startGame, noErrors, shot, clip, gameClip, AssertionError };

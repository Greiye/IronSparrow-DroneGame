// Boots the production build (dist/) on a fixed-seed ward in headless Chromium and stops the draw loop,
// so a benchmark can step parts of the simulation by hand and time only those (bench/ai.mjs, bench/physics.mjs).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
if (!existsSync(join(DIST, 'index.html'))) throw new Error('dist/index.html is missing. Run npm run build first.');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
/* Calls run(page) with the ward loaded and the loop stopped, then cleans up. Page errors fail the run. */
export async function withWard({ seed, size, executable }, run) {
  const server = createServer(async (req, res) => {
    try {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = normalize(join(DIST, p.endsWith('/') ? p + 'index.html' : p));
      if (!file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

  const { chromium } = await import('playwright').catch(() => { throw new Error('This benchmark needs Playwright with Chromium: npm i --no-save playwright && npx playwright install chromium'); });
  const browser = await chromium.launch({
    ...(executable ? { executablePath: executable } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 320, height: 180 }, serviceWorkers: 'block' });
    await context.addInitScript(({ seed, size }) => {
      let s = (seed * 2654435761) >>> 0;
      Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      window.__wardSeed = seed;
      localStorage.setItem('skydrone.prologue', '1');
      localStorage.setItem('skydrone.coldopen', '1');
      localStorage.setItem('skydrone.firstRunDone', '1');
      localStorage.setItem('skydrone.settings', JSON.stringify({ citySize: size, cityLayout: 'grid', angledDefault: 1, timeOfDay: 'day', hints: false, perf: { preset: 'low', scale: '0.5', dist: 300, shadows: false, shadowQ: 1024, pixel: true, detail: false, grow: false, grass: false, grassD: 0.3, fx: false, fires: false, pip: false, dof: false, fps: false } }));
      // Once the ward runs, frames are dropped: the benchmark alone moves the simulation.
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => raf((t) => { if (!window.__stopLoop) cb(t); });
    }, { seed: +seed, size: size });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    await page.waitForFunction(() => window.__game && document.querySelector('#loading').hidden, null, { timeout: 300_000, polling: 500 });
    await page.evaluate(() => document.querySelector('#btn-play').click());
    await page.waitForFunction(() => window.__game?.running && window.__game.human?.alive, null, { timeout: 300_000, polling: 200 });
    await page.evaluate(() => { window.__stopLoop = true; });

    await run(page);
    if (errors.length) { console.error('Page errors:\n' + [...new Set(errors)].join('\n')); process.exitCode = 1; }
  } finally { await browser.close(); server.close(); }
}

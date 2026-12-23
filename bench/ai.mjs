#!/usr/bin/env node
// Machine AI cost: how many milliseconds Enemies.update() takes per 30 Hz step at growing crowd sizes.
//
// Boots the production build on a fixed-seed ward in headless Chromium, stops the draw loop, and steps
// only the AI and the physics by hand, so the numbers are JavaScript + Rapier time with no rendering.
// Two scenes per crowd size:
//   patrol: machines spread over the ward, going about their rounds.
//   fight:  every machine 25-120 m from the Falconer and hunting them (the worst case).
// The Falconer stands still and is healed each step, so the crowd stays the same size throughout.
//
//   npm run build && npm run bench:ai
//   npm run bench:ai -- --counts 24,40 --seconds 10 --tier phone
//
// --tier applies that budget's updates-per-step limit (phone, desktop); the default, none, measures the
// uncapped cost. The crowd size is always --counts.
// --slow is how much slower the target phone is than this machine (Lighthouse's mid-tier phone: 4x).
// It only scales the printed phone columns. The caps these numbers led to are in src/ai/budget.js.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MACHINE_BUDGET } from '../src/ai/budget.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: args } = parseArgs({
  options: {
    counts: { type: 'string', default: '24,40,60,100,160' },
    scenes: { type: 'string', default: 'patrol,fight' },
    seconds: { type: 'string', default: '15' },
    seed: { type: 'string', default: '1337' },
    size: { type: 'string', default: 'medium' },
    slow: { type: 'string', default: '4' },
    tier: { type: 'string', default: 'none' },
    executable: { type: 'string' },
  },
});
if (args.tier !== 'none' && !MACHINE_BUDGET[args.tier]) throw new Error(`--tier: none, ${Object.keys(MACHINE_BUDGET).join(' or ')}`);
const updatesPerStep = MACHINE_BUDGET[args.tier]?.updatesPerStep ?? 1e9;
const DIST = join(ROOT, 'dist');
if (!existsSync(join(DIST, 'index.html'))) throw new Error('dist/index.html is missing. Run npm run build first.');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = normalize(join(DIST, p.endsWith('/') ? p + 'index.html' : p));
    if (!file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

const { chromium } = await import('playwright').catch(() => { throw new Error('npm run bench:ai needs Playwright with Chromium: npm i --no-save playwright && npx playwright install chromium'); });
const browser = await chromium.launch({
  ...(args.executable ? { executablePath: args.executable } : {}),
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
  }, { seed: +args.seed, size: args.size });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  await page.waitForFunction(() => window.__game && document.querySelector('#loading').hidden, null, { timeout: 300_000, polling: 500 });
  await page.evaluate(() => document.querySelector('#btn-play').click());
  await page.waitForFunction(() => window.__game?.running && window.__game.human?.alive, null, { timeout: 300_000, polling: 200 });
  await page.evaluate(() => { window.__stopLoop = true; });

  const slow = +args.slow, rows = [];
  for (const scene of args.scenes.split(',')) for (const count of args.counts.split(',').map(Number)) {
    const r = await page.evaluate(({ scene, count, seconds, updatesPerStep }) => {
      const g = window.__game, E = g.enemies, P = window.__phys, h = g.human, V = h.pos.constructor;
      for (const e of [...E.list]) E.kill(e, null, null, true);
      E.list.length = 0; E.fire.clear(); E.squads = [];
      E.cfg.maxCount = 400; E.targetCount = 0; E.hpScale = 1e6; // the machines never thin each other out
      E.budget = { maxMachines: 400, ambient: 400, updatesPerStep }; // the crowd size is the variable here
      E.targets = g.machineTargets();
      const at = h.pos.clone();
      for (let i = 0; E.list.length < count && i < count * 8; i++) {
        const before = E.list.length;
        E.spawnRandom(E.pickType(), scene === 'fight' ? { near: at, rMin: 25, rMax: 120, behavior: 'swarm' } : {});
        while (E.list.length > count) E.kill(E.list[E.list.length - 1], null, null, true);
        for (const e of E.list.slice(before)) { e.dormant = false; if (scene === 'fight') { e.aggro = true; e.aggroT = 999; } }
      }
      const ms = [], thinks = [], phys = [];
      let n = 0;
      const step = E.step.bind(E);
      E.step = (...a) => { n++; return step(...a); };
      const steps = Math.round(seconds * 30), warm = 90;
      for (let i = 0; i < steps + warm; i++) {
        h.hp = h.maxHp || 100; h.alive = true;
        E.targets = g.machineTargets();
        for (const t of E.targets) if (t.ref && t.kind === 'merc') t.ref.hp = 1e6;
        if (g.nav) g.nav.budget = 5;
        n = 0;
        const a = performance.now(); E.update(1 / 30); const b = performance.now();
        P.world.step(P.events); P.world.step(P.events); const c = performance.now();
        P.events.drainCollisionEvents(() => {});
        if (i >= warm) { ms.push(b - a); thinks.push(n); phys.push(c - b); }
      }
      delete E.step;
      return { alive: E.list.length, ms, thinks, phys };
    }, { scene, count, seconds: +args.seconds, updatesPerStep });
    const sorted = [...r.ms].sort((a, b) => a - b), at = (p) => sorted[Math.floor((sorted.length - 1) * p)], sum = (a) => a.reduce((x, y) => x + y, 0);
    const mean = sum(r.ms) / r.ms.length;
    const row = { scene, machines: r.alive, 'updates/step': +(sum(r.thinks) / r.ms.length).toFixed(1), 'max updates': Math.max(...r.thinks), 'mean ms': +mean.toFixed(2), 'p95 ms': +at(0.95).toFixed(2), 'p99 ms': +at(0.99).toFixed(2), 'us/update': Math.round((sum(r.ms) / Math.max(1, sum(r.thinks))) * 1000), 'physics ms': +(sum(r.phys) / r.ms.length).toFixed(2), 'phone mean ms': +(mean * slow).toFixed(1), 'phone p95 ms': +(at(0.95) * slow).toFixed(1) };
    rows.push(row); console.log(JSON.stringify(row));
  }
  console.table(rows);
  if (errors.length) { console.error('Page errors:\n' + [...new Set(errors)].join('\n')); process.exitCode = 1; }
} finally { await browser.close(); server.close(); }

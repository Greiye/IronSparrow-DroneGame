#!/usr/bin/env node
// Iron Sparrow frame-budget benchmark: draw calls and frame time on fixed-seed wards.
//
// Serves the production build (dist/, from npm run build) to headless Chromium with software WebGL
// (SwiftShader), boots a ward with a fixed seed (window.__wardSeed) and a seeded Math.random, then
// takes over requestAnimationFrame so the game's own frame() runs only when the benchmark steps it,
// with a fixed simulated clock. Each frame is timed wall-clock (game update + every render pass, with
// a GPU sync point) and its draw calls are counted across all passes (main view, shadows, PiP, feeds).
// The result is compared with bench/perf-budget.json; the run exits 1 when a scene's draw calls go over budget
// (or drop sharply), on a page error or a blank frame. Frame time over budget is a warning annotation only.
//
//   npm run build && npm run bench             # check against bench/perf-budget.json
//   npm run bench:update                       # measure and overwrite the budget file
//   npm run bench -- --scenes medium-foot --rounds 1
//
// Results go to bench-results/ (results.json, summary.md, suggested-budget.json, scene PNGs).

import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkBudget, speedFactor, DEFAULT_TOLERANCE } from './budget.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// One page load per ward (a ward is a seed and a city size); each ward has one or more camera scenes.
//   foot:  the operator at the spawn point, looking along the street, with a small side-to-side pan.
//   drone: a Sparrow launched and held 25 m above its launch point, looking over the ward.
// A scene may also carry cam ('fp' | 'ots') and hide ('enemies'), for one-off measurements via --wards.
export const WARDS = [
  { id: 'medium', seed: 1337, size: 'medium', scenes: [{ id: 'medium-foot', view: 'foot', pan: 0.15 }, { id: 'medium-drone', view: 'drone', lift: 25 }] },
  { id: 'large', seed: 4242, size: 'large', scenes: [{ id: 'large-foot', view: 'foot', pan: 0.15 }] },
];

const { values: args } = parseArgs({
  options: {
    update: { type: 'boolean', default: false },
    budget: { type: 'string', default: join(ROOT, 'bench', 'perf-budget.json') },
    out: { type: 'string', default: join(ROOT, 'bench-results') },
    dist: { type: 'string', default: join(ROOT, 'dist') },
    scenes: { type: 'string' },
    wards: { type: 'string' },   // JSON list in the WARDS shape, e.g. from bench/levers.mjs; a ward may carry span (m)
    perf: { type: 'string' },    // JSON merged over PERF, e.g. '{"shadows":false}'
    executable: { type: 'string' }, // a Chrome/Chromium binary instead of Playwright's own
    width: { type: 'string' },
    height: { type: 'string' },
    settle: { type: 'string' },
    warmup: { type: 'string' },
    frames: { type: 'string' },
    rounds: { type: 'string' },
    headed: { type: 'boolean', default: false },
  },
});

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.ktx2': 'image/ktx2',
};

function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const file = normalize(join(root, path.endsWith('/') ? path + 'index.html' : path));
      if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

const pct = (sorted, p) => { if (!sorted.length) return NaN; const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
const median = (a) => pct([...a].sort((x, y) => x - y), 0.5);
const r2 = (x) => Math.round(x * 100) / 100;

const HINTS_SEEN = ['start', 'drone', 'signal', 'seen', 'slate', 'trace', 'junction', 'loom', 'loot', 'hurt', 'water', 'forge', 'vehicle', 'dronelost', 'intrusion', 'counterhex'];
// Desktop default graphics (High) with a fixed render scale, so dynamic resolution never changes the pixel count.
const PERF = { preset: 'high', scale: '0.5', dist: 4000, shadows: true, shadowQ: 2048, pixel: true, detail: true, grow: true, grass: true, grassD: 1, fx: true, fires: true, pip: true, dof: false, fps: false, ...(args.perf ? JSON.parse(args.perf) : {}) };
// Page noise that is not a game error (same filter as tests/lib.cjs).
const NOISE = /favicon|Failed to load resource/;

async function loadBudget(path) {
  if (!existsSync(path)) return null;
  return JSON.parse(await readFile(path, 'utf8'));
}

// Boots one ward in a fresh browser context and returns the page, ready for manual frames.
async function bootWard(browser, url, ward, cfg, errors) {
  const context = await browser.newContext({ viewport: { width: cfg.width, height: cfg.height }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await context.addInitScript(({ seed, size, span, perf, hints }) => {
    // Seeded Math.random (mulberry32), so everything the game rolls outside the ward seed repeats too.
    let s = (seed * 2654435761) >>> 0;
    Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    window.__wardSeed = seed;
    try {
      localStorage.clear();
      localStorage.setItem('skydrone.prologue', '1');
      localStorage.setItem('skydrone.coldopen', '1'); // no crash-landing intro: it launches the drone
      localStorage.setItem('skydrone.hints', JSON.stringify(hints));
      localStorage.setItem('skydrone.settings', JSON.stringify({ citySize: size, citySpan: span || 0, cityLayout: 'grid', angledDefault: 1, timeOfDay: 'day', shadows: true, blur: false, bodycam: true, gradeOff: 1, grade: 0, dayDefault: 1, blurDefault: 1, bodycamDefault: 1, hints: false, perf }));
    } catch { /* storage blocked */ }
    // requestAnimationFrame under benchmark control: in manual mode callbacks wait in a queue until
    // __bench.step(t) runs them with a simulated timestamp. Callbacks the real browser already holds
    // land in the same queue when they fire.
    const realRAF = window.requestAnimationFrame.bind(window), realCancel = window.cancelAnimationFrame.bind(window);
    const B = window.__bench = { manual: false, queue: new Map(), id: 1e9 };
    window.requestAnimationFrame = (cb) => {
      if (B.manual) { const id = ++B.id; B.queue.set(id, cb); return id; }
      return realRAF((t) => { if (B.manual) B.queue.set(++B.id, cb); else cb(t); });
    };
    window.cancelAnimationFrame = (id) => { if (!B.queue.delete(id)) realCancel(id); };
    B.step = (t) => { const q = [...B.queue.values()]; B.queue.clear(); for (const cb of q) cb(t); };
    // Manual frames start the moment the ward starts (game.running turns true), so no real-time frames
    // run the simulation and every run steps the same ward from the same state.
    let game;
    Object.defineProperty(window, '__game', {
      configurable: true,
      get: () => game,
      set: (g) => {
        game = g;
        let running = g.running;
        Object.defineProperty(g, 'running', {
          configurable: true, enumerable: true,
          get: () => running,
          set: (v) => { if (v && !running && !B.manual) { B.manual = true; B.clock = performance.now(); } running = v; },
        });
      },
    });
  }, { seed: ward.seed, size: ward.size, span: ward.span || 0, perf: PERF, hints: HINTS_SEEN });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${ward.id}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !NOISE.test(m.text())) errors.push(`${ward.id}: console: ${m.text().slice(0, 300)}`); });

  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => window.__game && document.querySelector('#loading').hidden, null, { timeout: 300_000, polling: 500 });
  await page.evaluate(() => document.querySelector('#btn-play').click());
  await page.waitForFunction(() => window.__game?.running, null, { timeout: 300_000, polling: 500 });
  if (!(await page.evaluate(() => window.__bench.manual))) throw new Error('manual frames did not start with the ward (game.running trap)');
  // Dismiss the run's opening recall card (DOM), then skip the walk-in: at a second a frame in software
  // rendering, walking it frame by frame would take minutes.
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Space'); await page.waitForTimeout(400); }
  await page.evaluate(() => { window.__game.intro = null; });
  await page.addStyleTag({ content: '#briefing{display:none !important} #poster{display:none !important} #recall{display:none !important}' });
  await page.waitForTimeout(500);
  const bootMs = Date.now() - t0;

  // Settle: run the first seconds of the ward (streaming, first spawns, physics settling) untimed, in
  // 0.1 s steps (the game's largest step), so the timed frames see a ward that has calmed down.
  await page.evaluate((n) => { const B = window.__bench; for (let i = 0; i < n; i++) { B.clock += 100; B.step(B.clock); } }, cfg.settle);

  const info = await page.evaluate(() => {
    const g = window.__game, r = window.__renderer, gl = r.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      worldSeed: g.world?.seed ?? null,
      size: [r.domElement.width, r.domElement.height],
      // Ward fingerprint: if these change between runs with the same seed, the ward itself changed.
      ward: { enemies: g.enemies?.list?.length ?? null, loot: g.loot?.items?.size ?? null, vehicles: g.vehicles?.list?.length ?? null, mission: g.mission?.cfg?.type ?? null, objects: g.scene.children.length },
    };
  });
  return { context, page, bootMs, info };
}

// Machine-speed calibration: a fixed JavaScript workload plus a fixed SwiftShader fill workload (a heavy
// fragment shader on its own small canvas). Frame time is mostly those two, so their sum tracks how fast
// this runner is; budgets are scaled by it (see speedFactor in bench/budget.mjs). Median of 5.
function calibrate(page) {
  return page.evaluate(() => {
    const js = () => { const a = new Float64Array(1 << 16); let x = 0; const t = performance.now(); for (let k = 0; k < 120; k++) for (let i = 0; i < a.length; i++) { a[i] = Math.sqrt(a[i] + i * k) % 97; x += a[i]; } return [performance.now() - t, x]; };
    const c = document.createElement('canvas'); c.width = 320; c.height = 180;
    const gl = c.getContext('webgl2'), px = new Uint8Array(4);
    const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0,1);}'));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;uniform float u;out vec4 o;void main(){vec2 p=gl_FragCoord.xy*0.01;float v=u;for(int i=0;i<48;i++){v+=sin(p.x*float(i)+v)*cos(p.y-v);}o=vec4(fract(v),0,0,1);}'));
    gl.linkProgram(prog); gl.useProgram(prog);
    const uLoc = gl.getUniformLocation(prog, 'u');
    const glw = () => { const t = performance.now(); for (let i = 0; i < 12; i++) { gl.uniform1f(uLoc, i); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
    js(); glw(); // warm up (JIT, shader compile)
    const jsT = [], glT = [];
    for (let i = 0; i < 5; i++) { jsT.push(js()[0]); glT.push(glw()); }
    const med = (a) => a.sort((x, y) => x - y)[2];
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { jsMs: Math.round(med(jsT) * 10) / 10, glMs: Math.round(med(glT) * 10) / 10 };
  });
}

// Drone scenes launch a Sparrow first. The goggles switch the view on a real 350 ms timer, so this
// runs before the timed part, and the caller waits a second.
function prepareScene(page, scene) {
  return page.evaluate((scene) => {
    const g = window.__game;
    if (!g.human?.alive) throw new Error('operator is not alive');
    // cam: 'fp' | 'ots' pins the on-foot view (default: the player's setting, over the shoulder).
    if (scene.cam) { g.thirdPerson = scene.cam === 'ots'; g.camRig = null; }
    // hide: 'enemies' moves every machine batch to the unrendered layer, to measure what they cost.
    const R = Object.values(g.enemies?.renderers || {});
    for (const r of R) for (const im of [...r.meshes, ...r.outlines, ...r.sigils, ...Object.values(r.weapons).flat().map((w) => w.im)]) im.layers.set(scene.hide === 'enemies' ? 7 : 0);
    if (scene.view !== 'drone' || (g.bot?.alive && g.controlMode === 'drone')) return false;
    window.__launch();
    if (!g.bot) throw new Error('no Sparrow to launch');
    return true;
  }, scene);
}

// One scene: hold the view and jump the clock 1 s, so the first warm-up frame refreshes the shadow map
// (and compiles anything still missing), run the rest of the warm-up, then time `frames` steady frames
// (the game redraws the shadow map only twice a second, so steady frames have no shadow pass). Last,
// jump the clock again and time one shadow-refresh frame on its own (reported, not budgeted).
function runScene(page, scene, cfg) {
  return page.evaluate(({ scene, warmup, frames }) => {
    const g = window.__game, B = window.__bench, r = window.__renderer, gl = r.getContext(), px = new Uint8Array(4);
    const h = g.human, drone = scene.view === 'drone';
    if (drone && g.controlMode !== 'drone') throw new Error(`expected the drone view, got ${g.controlMode}`);
    if (!drone && g.controlMode !== 'human') throw new Error(`expected the operator view, got ${g.controlMode}`);
    const yaw0 = h.yaw;
    const p0 = drone ? (B.dronePos ||= { ...g.bot.body.translation() }) : null;
    const n = warmup + frames;
    const hold = (i) => {
      if (drone) {
        const b = g.bot.body;
        b.setTranslation({ x: p0.x, y: p0.y + (scene.lift || 0), z: p0.z }, true);
        b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true);
      } else h.yaw = yaw0 + Math.sin((i / n) * Math.PI * 2) * (scene.pan || 0);
    };
    const timed = (i, jump = 0) => {
      hold(i); B.clock += 1000 / 60 + jump;
      r.info.reset();
      const a = performance.now();
      B.step(B.clock);
      const b = performance.now();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // GPU sync point: the frame is finished when this returns
      return { ms: performance.now() - a, cpu: b - a, calls: r.info.render.calls, tris: r.info.render.triangles };
    };
    r.info.autoReset = false;
    for (let i = 0; i < warmup; i++) timed(i, i === 0 ? 1000 : 0);
    const times = [], cpu = [], calls = [], tris = [];
    for (let i = warmup; i < n; i++) { const f = timed(i); times.push(f.ms); cpu.push(f.cpu); calls.push(f.calls); tris.push(f.tris); }
    // Sanity: the last steady frame is not blank (a scene that stopped rendering must not pass).
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, buf = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    let sum = 0, sq = 0, k = 0;
    for (let i = 0; i < buf.length; i += 4 * 7) { const l = 0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2]; sum += l; sq += l * l; k++; }
    const mean = sum / k, spread = Math.sqrt(Math.max(0, sq / k - mean * mean));
    const shadow = timed(n, 1000);
    r.info.reset(); r.info.autoReset = true;
    if (!drone) h.yaw = yaw0;
    const cam = g.camera?.position || null;
    return { times, cpu, calls, tris, shadow, luma: { mean: Math.round(mean), spread: Math.round(spread * 10) / 10 }, camY: cam ? Math.round(cam.y * 10) / 10 : null, controlMode: g.controlMode };
  }, { scene, warmup: cfg.warmup, frames: cfg.frames });
}

async function main() {
  const { chromium } = await import('playwright').catch(() => { throw new Error('npm run bench needs Playwright with Chromium: npm i --no-save playwright && npx playwright install chromium'); });
  const budget = await loadBudget(args.budget);
  const env = budget?.env || {};
  const cfg = {
    width: +(args.width || env.width || 640),
    height: +(args.height || env.height || 360),
    settle: +(args.settle ?? env.settle ?? 0),
    warmup: +(args.warmup || env.warmup || 8),
    frames: +(args.frames || env.frames || 8),
    rounds: +(args.rounds || env.rounds || 2),
  };
  const tol = { ...DEFAULT_TOLERANCE, ...(budget?.tolerance || {}) };
  const wanted = args.scenes ? new Set(args.scenes.split(',').map((s) => s.trim())) : null;
  const wards = (args.wards ? JSON.parse(args.wards) : WARDS).map((w) => ({ ...w, scenes: w.scenes.filter((s) => !wanted || wanted.has(s.id)) })).filter((w) => w.scenes.length);
  if (!wards.length) throw new Error(`No scenes match --scenes ${args.scenes}. Known: ${WARDS.flatMap((w) => w.scenes.map((s) => s.id)).join(', ')}`);
  if (!existsSync(join(args.dist, 'index.html'))) throw new Error(`${args.dist}/index.html is missing. Run npm run build first.`);

  await mkdir(args.out, { recursive: true });
  const server = await serve(resolve(args.dist));
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  // Software WebGL (SwiftShader through ANGLE) so the numbers do not depend on a GPU being present.
  const browser = await chromium.launch({
    headless: !args.headed, ...(args.executable ? { executablePath: args.executable } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [], results = {}, wardInfo = {}, cals = [];
  let renderer = null, exitCode = 0;
  try {
    for (const ward of wards) {
      const { context, page, bootMs, info } = await bootWard(browser, url, ward, cfg, errors);
      renderer ||= info.renderer;
      wardInfo[ward.id] = { seed: ward.seed, size: ward.size, worldSeed: info.worldSeed, bootMs, canvas: info.size, ...info.ward };
      console.log(`${ward.id}: booted in ${(bootMs / 1000).toFixed(1)} s · seed ${info.worldSeed} · canvas ${info.size.join('x')} · ${JSON.stringify(info.ward)}`);
      const c = await calibrate(page);
      cals.push(c);
      console.log(`  calibration: JS ${c.jsMs} ms, GL ${c.glMs} ms`);
      if (info.worldSeed !== ward.seed) errors.push(`${ward.id}: ward seed ${info.worldSeed} is not the fixed seed ${ward.seed} (is window.__wardSeed still read in src/main.js?)`);
      const per = Object.fromEntries(ward.scenes.map((s) => [s.id, []]));
      // Scenes in order (operator views before the drone ones: launching switches the view for good).
      for (const scene of ward.scenes) {
        if (await prepareScene(page, scene)) await page.waitForTimeout(1200);
        for (let r = 0; r < cfg.rounds; r++) {
          const m = await runScene(page, scene, cfg);
          const st = [...m.times].sort((a, b) => a - b);
          const round = { p50: pct(st, 0.5), p95: pct(st, 0.95), max: st[st.length - 1], calls: median(m.calls), callsMax: Math.max(...m.calls, m.shadow.calls), tris: median(m.tris), shadowMs: m.shadow.ms, shadowCalls: m.shadow.calls, cpu50: median(m.cpu) };
          per[scene.id].push(round);
          console.log(`  round ${r + 1}/${cfg.rounds}  ${scene.id.padEnd(14)} p50 ${round.p50.toFixed(1).padStart(8)} ms  p95 ${round.p95.toFixed(1).padStart(8)} ms  cpu p50 ${round.cpu50.toFixed(1)} ms  calls ${round.calls} (max ${round.callsMax})  [${m.calls.join(' ')}]  shadow frame ${m.shadow.ms.toFixed(0)} ms / ${m.shadow.calls} calls  camera y ${m.camY}  luma ${m.luma.mean}±${m.luma.spread}`);
          if (m.luma.spread < 2) errors.push(`${scene.id}: the frame is blank (luma ${m.luma.mean}±${m.luma.spread})`);
          if (r === cfg.rounds - 1) await page.screenshot({ path: join(args.out, `${scene.id}.png`) });
        }
      }
      // Median across rounds damps one-off stalls on shared CI machines.
      for (const scene of ward.scenes) {
        const rs = per[scene.id];
        results[scene.id] = {
          p50: r2(median(rs.map((x) => x.p50))), p95: r2(median(rs.map((x) => x.p95))), max: r2(Math.max(...rs.map((x) => x.max))),
          drawCalls: Math.round(median(rs.map((x) => x.calls))), drawCallsMax: Math.max(...rs.map((x) => x.callsMax)), triangles: Math.round(median(rs.map((x) => x.tris))),
          cpuP50: r2(median(rs.map((x) => x.cpu50))), shadowFrameMs: r2(median(rs.map((x) => x.shadowMs))), shadowFrameCalls: Math.round(median(rs.map((x) => x.shadowCalls))),
          rounds: rs.map((x) => ({ p50: r2(x.p50), p95: r2(x.p95), drawCalls: x.calls, drawCallsMax: x.callsMax, shadowFrameMs: r2(x.shadowMs) })),
        };
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  const calibration = { jsMs: r2(median(cals.map((c) => c.jsMs))), glMs: r2(median(cals.map((c) => c.glMs))) };
  calibration.ms = r2(calibration.jsMs + calibration.glMs);
  const speed = speedFactor(calibration.ms, budget?.env?.calibrationMs);
  const rows = checkBudget(results, budget, tol, speed);
  const failed = rows.filter((r) => r.status === 'over').length;
  for (const r of rows) for (const w of r.warnings || []) console.warn(`::warning title=Frame time over budget (${r.id})::${w}. Frame time only warns; check it locally if this repeats.`);
  if (budget?.env?.renderer && budget.env.renderer !== renderer) console.warn(`::warning::Renderer differs from the one the budget was recorded on (${budget.env.renderer}). Frame times may not be comparable.`);
  if (errors.length) console.warn(`Errors during the run:\n  ${errors.join('\n  ')}`);

  const envOut = { width: cfg.width, height: cfg.height, settle: cfg.settle, warmup: cfg.warmup, frames: cfg.frames, rounds: cfg.rounds, graphics: `${PERF.preset}, scale ${PERF.scale}`, renderer, calibrationMs: calibration.ms };
  const suggested = {
    $comment: 'Per-scene budget: frame time in ms (median over rounds of p50 / p95 of steady frames) and draw calls per frame (median steady frame / heaviest frame, shadow-refresh frame included). Regenerate with npm run bench:update, or copy suggested-budget.json from the perf-budget CI artifact.',
    env: envOut, tolerance: tol,
    scenes: Object.fromEntries(Object.entries(results).map(([id, m]) => [id, { p50: m.p50, p95: m.p95, drawCalls: m.drawCalls, drawCallsMax: m.drawCallsMax }])),
  };
  const report = { date: new Date().toISOString(), commit: process.env.GITHUB_SHA || null, env: envOut, calibration, speed, wards: wardInfo, tolerance: tol, errors, scenes: rows };
  await writeFile(join(args.out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(join(args.out, 'suggested-budget.json'), JSON.stringify(suggested, null, 2) + '\n');

  const md = [
    '## Iron Sparrow frame budget',
    '',
    `${envOut.graphics} · ${cfg.width}x${cfg.height} · ${cfg.frames} frames x ${cfg.rounds} rounds after ${cfg.settle} settle and ${cfg.warmup} warm-up frames`,
    `Renderer: ${renderer}`,
    `Machine speed: calibration ${calibration.ms} ms (JS ${calibration.jsMs}, GL ${calibration.glMs})${budget?.env?.calibrationMs ? ` vs ${budget.env.calibrationMs} ms for the budget: frame-time budgets x${r2(speed)}` : ''}`,
    `Wards: ${Object.entries(wardInfo).map(([id, w]) => `${id} (seed ${w.seed}, boot ${(w.bootMs / 1000).toFixed(0)} s)`).join(', ')}`,
    '',
    '| Scene | Draw calls (max) | Budget | p50 ms | p95 ms | Budget p50 / p95 | Shadow frame ms | Status |',
    '|---|---:|---:|---:|---:|---:|---:|---|',
    ...rows.map((r) => `| ${r.id} | ${r.drawCalls} (${r.drawCallsMax}) | ${r.budget ? `${r.budget.drawCalls} (${r.budget.drawCallsMax})` : '–'} | ${r.p50} | ${r.p95} | ${r.budget ? `${r.budget.p50} / ${r.budget.p95}` : '–'} | ${r.shadowFrameMs} | ${r.status === 'over' ? '❌ ' + r.reasons.join('; ') : r.status === 'ok' ? '✅' : r.status === 'warn' ? '' : 'no budget'}${r.warnings?.length ? ' ⚠️ ' + r.warnings.join('; ') : ''} |`),
    '',
    `Tolerance: draw calls +${Math.round(tol.drawCalls * 100)}% and more than ${tol.minCalls} over (or a drop of ${Math.round(tol.drawCallsDrop * 100)}%), fail; frame time p50 +${Math.round(tol.p50 * 100)}%, p95 +${Math.round(tol.p95 * 100)}% (after machine-speed scaling) and more than ${tol.minMs} ms over only warns.`,
    ...(errors.length ? ['', `❌ ${errors.length} error(s) during the run:`, ...errors.slice(0, 10).map((e) => `- ${e}`)] : []),
  ].join('\n');
  await writeFile(join(args.out, 'summary.md'), md + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, md + '\n', { flag: 'a' });
  console.log('\n' + md);
  console.log('\nsuggested-budget.json (copy over bench/perf-budget.json to accept these numbers):\n' + JSON.stringify(suggested, null, 2));

  if (args.update) {
    await writeFile(args.budget, JSON.stringify(suggested, null, 2) + '\n');
    console.log(`\nWrote ${args.budget}`);
    if (errors.length) exitCode = 1;
  } else if (!budget) {
    console.log(`\nNo budget file at ${args.budget}. Run npm run bench:update to create one.`);
    if (errors.length) exitCode = 1;
  } else if (failed || errors.length) {
    if (failed) console.error(`\n${failed} scene(s) over budget. If the change is intended, refresh the budget: npm run bench:update (or copy suggested-budget.json from the CI artifact).`);
    if (errors.length) console.error(`\n${errors.length} error(s) during the run; see above.`);
    exitCode = 1;
  } else console.log(rows.some((r) => r.status === 'warn') ? '\nDraw calls within budget; frame time over budget on some scenes (warning only).' : '\nAll scenes within budget.');
  process.exitCode = exitCode;
}

main().catch((e) => { console.error(e); process.exitCode = 2; });

#!/usr/bin/env node
// Browser test runner. Starts a Vite dev server (unless TEST_URL is set), runs tests/e2e/*.cjs one at
// a time in headless Chromium (software GL), prints PASS/FAIL per test and exits non-zero on failure.
//   npm test                 all tests
//   npm test -- smoke roles  only tests whose file name contains one of the words
//   TEST_URL=http://host:port/ npm test   against a running server (e.g. vite preview of a build)
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, GL_ARGS, openPage, startGame, check, noErrors, shot, clip, gameClip } = require('./lib.cjs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +(process.env.TEST_PORT || 5199);
const filters = process.argv.slice(2);
const files = fs.readdirSync(path.join(__dirname, 'e2e')).filter((f) => f.endsWith('.cjs')).sort()
  .filter((f) => !filters.length || filters.some((w) => f.includes(w)));

async function waitFor(url, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { const r = await fetch(url); if (r.ok) return; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }
  throw new Error(`server did not come up at ${url}`);
}

(async () => {
  let server = null, url = process.env.TEST_URL;
  if (!url) {
    url = `http://localhost:${PORT}/`;
    server = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = ''; server.stdout.on('data', (d) => { log += d; }); server.stderr.on('data', (d) => { log += d; });
    server.on('exit', (c) => { if (c) console.error(`vite exited ${c}\n${log}`); });
  }
  await waitFor(url, 60000);
  const browser = await chromium.launch({ args: GL_ARGS });
  const results = [];
  for (const f of files) {
    const test = require(path.join(__dirname, 'e2e', f));
    const name = f.replace(/\.cjs$/, ''), t0 = Date.now();
    const opened = [];
    const t = {
      url, browser, check, noErrors, startGame, shot, clip, gameClip,
      open: async (o = {}) => { const r = await openPage(url, { ...o, browser }); opened.push(r); return r; },
      log: (...a) => console.log(`    ${name}:`, ...a),
    };
    const limit = (test.timeout || 300) * 1000;
    let err = null;
    try { await Promise.race([test(t), new Promise((_, rej) => setTimeout(() => rej(new Error(`timed out after ${limit / 1000}s`)), limit))]); } catch (e) { err = e; }
    for (const o of opened) await o.ctx.close().catch(() => {});
    const secs = ((Date.now() - t0) / 1000).toFixed(0);
    results.push({ name, ok: !err, secs, err });
    console.log(`${err ? 'FAIL' : 'PASS'}  ${name}  (${secs}s)${err ? `\n      ${err.message}` : ''}`);
  }
  await browser.close();
  server?.kill();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

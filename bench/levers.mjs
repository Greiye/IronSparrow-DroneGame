#!/usr/bin/env node
// Performance levers: how much each graphics option and the ward size change frame time and draw calls.
//
// Runs bench/run.mjs once per variant (High preset, then one option turned down at a time, then other
// ward sizes) on the same ward and camera scenes, and compares each with the High baseline. The result
// feeds the cost bars in Settings → Graphics (src/ui/perfCost.js): options whose frame change is inside
// the noise stay estimates there, with the measured draw-call change in the tooltip.
//
//   npm run build && npm run bench:levers
//   npm run bench:levers -- --rounds 2 --executable /usr/bin/google-chrome
//
// Writes bench-results/levers/levers.json and levers.md.

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: args } = parseArgs({
  options: {
    rounds: { type: 'string', default: '2' },
    seed: { type: 'string', default: '1337' },
    size: { type: 'string', default: 'small' },
    out: { type: 'string', default: join(ROOT, 'bench-results', 'levers') },
    executable: { type: 'string' },
    only: { type: 'string' },
  },
});

const ward = (span = 0) => [{ id: `lv-${span || args.size}`, seed: +args.seed, size: args.size, span, scenes: [{ id: 'foot', view: 'foot', pan: 0.15 }, { id: 'drone', view: 'drone', lift: 25 }] }];
// [id, label, perf overrides, ward span] — ids match the control ids in index.html
const VARIANTS = [
  ['base', 'High preset', {}],
  ['perf-dist', 'Draw distance Near (300 m)', { dist: 300 }],
  ['perf-dist-700', 'Draw distance Medium (700 m)', { dist: 700 }],
  ['lod-off', 'Distant detail always full (no LOD)', { lod: false }],
  ['opt-shadows', 'Shadows off', { shadows: false }],
  ['perf-shadowq', 'Shadow quality low', { shadowQ: 1024 }],
  ['perf-pixel', 'Pixel-art textures off', { pixel: false }],
  ['perf-detail', 'Building detail off', { detail: false }],
  ['perf-grow', 'Vines & rooftop plants off', { grow: false }],
  ['perf-grass', 'Grass off', { grass: false }],
  ['perf-fx', 'Sparks, debris & smoke off', { fx: false }],
  ['perf-fires', 'Fire lighting off', { fires: false }],
  ['perf-pip', 'Sparrow-cam viewport off', { pip: false }],
  ['low', 'Low preset', { preset: 'low', dist: 300, shadows: false, shadowQ: 1024, detail: false, grow: false, grass: false, grassD: 0.3, fx: false, fires: false, pip: false }],
  ['span-450', 'Ward 450 m', {}, 450],
  ['span-800', 'Ward 800 m', {}, 800],
];
const wantedIds = args.only ? new Set(['base', ...args.only.split(',')]) : null;

mkdirSync(args.out, { recursive: true });
const rows = [];
let base = null;
for (const [id, label, perf, span] of VARIANTS) {
  if (wantedIds && !wantedIds.has(id)) continue;
  const out = join(args.out, id);
  const cli = [join(ROOT, 'bench', 'run.mjs'), '--rounds', args.rounds, '--out', out, '--wards', JSON.stringify(ward(span)), '--perf', JSON.stringify(perf), '--budget', join(out, 'none.json')];
  if (args.executable) cli.push('--executable', args.executable);
  process.stdout.write(`${label}… `);
  const r = spawnSync(process.execPath, cli, { cwd: ROOT, encoding: 'utf8' });
  let res;
  try { res = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8')); } catch { console.log('failed'); console.error(r.stderr?.slice(-2000)); process.exit(1); }
  const sc = res.scenes;
  const m = (k) => sc.reduce((t, s) => t + s[k], 0) / sc.length;
  const row = { id, label, span: span || null, calls: m('drawCalls'), tris: m('triangles'), ms: m('p50'), cpu: m('cpuP50'), cal: res.calibration.ms };
  if (id === 'base') base = row;
  rows.push(row);
  console.log(`${Math.round(row.calls)} calls, ${Math.round(row.ms)} ms`);
}
const pct = (a, b) => (b ? (a - b) / b : 0);
// frame time is scaled by each run's machine-speed calibration, so a busy machine mid-run skews it less
for (const r of rows) Object.assign(r, { dCalls: pct(r.calls, base.calls), dTris: pct(r.tris, base.tris), dMs: pct(r.ms / r.cal, base.ms / base.cal) });
const NOISE = 0.06;
const f = (x) => `${x > 0 ? '+' : ''}${Math.round(x * 100)}%`;
const md = [
  `## Performance levers (${args.size} ward, seed ${args.seed}, ${args.rounds} rounds)`, '',
  `Frame time is scaled by each run's calibration; changes smaller than ±${NOISE * 100}% are inside run-to-run noise. Draw calls and triangles are exact.`, '',
  '| Variant | Draw calls | Triangles | Frame time |', '|---|---:|---:|---:|',
  ...rows.map((r) => `| ${r.label} | ${Math.round(r.calls)} (${f(r.dCalls)}) | ${Math.round(r.tris / 1000)}k (${f(r.dTris)}) | ${Math.round(r.ms)} ms (${f(r.dMs)})${Math.abs(r.dMs) < NOISE && r.id !== 'base' ? ' ~' : ''} |`),
].join('\n');
writeFileSync(join(args.out, 'levers.json'), JSON.stringify({ date: new Date().toISOString(), size: args.size, seed: +args.seed, noise: NOISE, rows }, null, 2));
writeFileSync(join(args.out, 'levers.md'), md + '\n');
console.log('\n' + md + '\n\nOptions marked ~ stay estimates in src/ui/perfCost.js; update the measured ones from this table.');

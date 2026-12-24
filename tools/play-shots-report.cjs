#!/usr/bin/env node
// The PR comment for play shots: before (live main) and after (this PR) side by side, with what each
// shot's debug bundle measured (draw calls, triangles, shader programs, late compiles, errors).
//   node tools/play-shots-report.cjs <before-dir> <after-dir> <image-base-url> [sha] > body.md
// <image-base-url> holds before/ and after/ (the workflow pushes them to the play-shots branch).
const fs = require('node:fs');
const path = require('node:path');

const MARK = '<!-- play-shots -->';
const load = (d) => { try { return JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')); } catch { return null; } };
const fmt = (n) => (n == null ? '–' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const delta = (a, b) => {
  if (a == null || b == null) return fmt(b);
  const d = b - a, pct = a ? Math.round((d / a) * 100) : 0;
  return d === 0 ? fmt(b) : `${fmt(b)} (${d > 0 ? '+' : ''}${pct}%)`;
};

function report(beforeDir, afterDir, base, sha = '') {
  const B = load(beforeDir), A = load(afterDir);
  const lines = [MARK, `### Play shots${sha ? ` · ${sha.slice(0, 7)}` : ''}`, ''];
  if (!A) return [...lines, 'The tour did not run on this branch (no manifest). See the workflow log.'].join('\n');
  lines.push(`Fixed ward (seed ${A.seed}), seeded randomness, the same scripted moments on both sides. Before: the live site (main). After: this PR.${B ? '' : ' **Before is missing** (the live site did not load).'}`, '');
  lines.push('| Shot | Before (main) | After (this PR) |', '|---|---|---|');
  const byName = (m) => Object.fromEntries((m?.shots || []).map((s) => [s.name, s]));
  const b = byName(B), a = byName(A);
  const names = [...new Set([...(A.shots || []).map((s) => s.name), ...(B?.shots || []).map((s) => s.name)])];
  const cell = (side, s, name) => (s?.ok ? `<img src="${base}/${side}/${name}.png" width="380">` : s ? `⚠️ ${s.error || 'failed'}` : '–');
  for (const n of names) lines.push(`| **${n}** | ${cell('before', b[n], n)} | ${cell('after', a[n], n)} |`);
  // Game-time clips: GIFs play inline; the MP4 sits next to each.
  const clipsB = Object.fromEntries((B?.clips || []).map((c) => [c.name, c])), clipNames = [...new Set([...(A.clips || []), ...(B?.clips || [])].map((c) => c.name))];
  const clipCell = (side, c, name) => (c?.ok ? `<img src="${base}/${side}/${name}.gif" width="380"><br><sub>${c.gameSeconds}s game time, ${c.fps} fps · <a href="${base}/${side}/${name}.mp4">MP4</a></sub>` : c ? `⚠️ ${c.error || 'failed'}` : '–');
  for (const n of clipNames) lines.push(`| **${n}** | ${clipCell('before', clipsB[n], n)} | ${clipCell('after', (A.clips || []).find((c) => c.name === n), n)} |`);
  lines.push('', '<details><summary>Measured (from each photo\'s debug bundle)</summary>', '');
  lines.push('| Shot | FPS (headless) | Draw calls | Triangles | Programs | Late compiles | Errors |', '|---|---|---|---|---|---|---|');
  for (const n of names) {
    const pb = b[n]?.bundle?.perf, pa = a[n]?.bundle?.perf;
    const lb = b[n]?.bundle?.lateShaders?.length, la = a[n]?.bundle?.lateShaders?.length;
    const errs = [...(a[n]?.errors || []), ...(a[n]?.bundle?.errors || [])];
    lines.push(`| ${n} | ${fmt(pa?.fps)} | ${delta(pb?.calls, pa?.calls)} | ${delta(pb?.triangles, pa?.triangles)} | ${delta(pb?.programs, pa?.programs)} | ${delta(lb, la)} | ${errs.length ? `⚠️ ${errs.length}` : '0'} |`);
  }
  lines.push('', 'Software GL (SwiftShader) on a CI runner: FPS is only comparable between the two columns of one run.', '</details>');
  const errs = names.flatMap((n) => [...(a[n]?.errors || []), ...(a[n]?.bundle?.errors || [])].map((e) => `- **${n}**: ${String(typeof e === 'string' ? e : e?.msg || JSON.stringify(e)).slice(0, 300)}`));
  if (errs.length) lines.push('', '<details open><summary>Errors on this branch</summary>', '', ...errs.slice(0, 20), '</details>');
  lines.push('', '<sub>Each image is an in-game photo with its debug bundle embedded: `node tools/bundle.cjs shot.png`. All files are in the workflow artifact `play-shots`.</sub>');
  return lines.join('\n');
}

if (require.main === module) {
  const [before, after, base, sha] = process.argv.slice(2);
  if (!after || !base) { console.error('usage: node tools/play-shots-report.cjs <before-dir> <after-dir> <image-base-url> [sha]'); process.exit(2); }
  process.stdout.write(`${report(before, after, base.replace(/\/$/, ''), sha)}\n`);
}
module.exports = { report, MARK };

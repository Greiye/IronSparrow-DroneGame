#!/usr/bin/env node
// Print the debug bundle saved inside an Iron Sparrow photo: node tools/bundle.cjs photo.png [--json | --link [base]]
// --link prints a ?repro= link that opens the photo's ward at the same spot (default base: the live site).
// (The bundle is an iTXt chunk, keyword "ironsparrow-bundle"; see src/core/pngText.js.)
const fs = require('node:fs');
(async () => {
  const file = process.argv[2];
  if (!file) { console.error('usage: node tools/bundle.cjs <photo.png> [--json | --link [base]]'); process.exit(2); }
  const { readTextChunks, BUNDLE_KEY } = await import('../src/core/pngText.js');
  const text = readTextChunks(new Uint8Array(fs.readFileSync(file)))[BUNDLE_KEY];
  if (!text) { console.error('no Iron Sparrow bundle in this file'); process.exit(1); }
  const b = JSON.parse(text);
  if (process.argv.includes('--json')) { console.log(JSON.stringify(b, null, 2)); return; }
  const li = process.argv.indexOf('--link');
  if (li > 0) {
    const { reproLink } = await import('../src/core/repro.js');
    const link = reproLink(b, process.argv[li + 1] || 'https://greiye.github.io/IronSparrow-DroneGame/');
    if (!link) { console.error('this photo has no ward to reopen (a building test or the real-world map)'); process.exit(1); }
    console.log(link); return;
  }
  const w = b.ward || {}, p = b.perf || {};
  console.log(`Iron Sparrow v${b.version} ${b.commit || ''} · ${b.time}`);
  console.log(`ward ${w.index + 1} · seed ${w.seed} · ${w.size} · ${w.mission} · ${w.time} · side ${b.side} · ${b.net}`);
  console.log(`control ${b.view?.control} · camera ${JSON.stringify(b.view?.camera?.pos)} · human ${JSON.stringify(b.human?.pos)} · bot ${b.bot ? `${b.bot.type} ${JSON.stringify(b.bot.pos)}` : '-'}`);
  console.log(`fps ${Math.round(p.fps)} · ${p.preset} · ${p.size?.join('x')} · ${p.calls} calls · ${p.triangles} tris · ${p.programs} programs`);
  console.log(`device ${b.device?.input} · ${b.device?.gpu} · dpr ${b.device?.dpr}`);
  console.log(`errors ${b.errors?.length || 0} · late shaders ${b.lateShaders?.length || 0}`);
  for (const e of b.errors || []) console.log(`  ! ${typeof e === 'string' ? e : JSON.stringify(e)}`);
})();

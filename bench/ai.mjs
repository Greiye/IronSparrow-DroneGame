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

import { parseArgs } from 'node:util';
import { withWard } from './boot.mjs';
import { MACHINE_BUDGET } from '../src/ai/budget.js';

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
await withWard(args, async (page) => {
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
});

#!/usr/bin/env node
// Physics cost: how many milliseconds one 60 Hz Rapier step takes in a real ward, in three situations.
//   start:   the first seconds of play (the ward's crates and barrels should have landed already).
//   settled: the props asleep, the machines standing.
//   debris:  the same with N loose pieces of wreckage kept tumbling (--debris).
// "awake" is how many dynamic bodies are awake on average.
//
//   npm run build && npm run bench:physics
//   npm run bench:physics -- --debris 60,160 --seconds 5
//
// --slow is how much slower the target phone is than this machine; it only scales the phone columns.
// The limits these numbers led to are in src/core/physicsBudget.js.
import { parseArgs } from 'node:util';
import { withWard } from './boot.mjs';

const { values: args } = parseArgs({
  options: {
    debris: { type: 'string', default: '80,160,320' },
    seconds: { type: 'string', default: '4' },
    seed: { type: 'string', default: '1337' },
    size: { type: 'string', default: 'medium' },
    slow: { type: 'string', default: '4' },
    executable: { type: 'string' },
  },
});

await withWard(args, async (page) => {
  const rows = [];
  for (const [scene, debris] of [['start', 0], ['settled', 0], ...args.debris.split(',').map((n) => ['debris', +n])]) {
    const r = await page.evaluate(({ scene, debris, seconds }) => {
      const P = window.__phys, w = P.world, at = window.__game.human.pos, B = window.__benchDebris ||= [];
      const step = () => { w.step(P.events); P.events.drainCollisionEvents(() => {}); };
      const awake = () => { let n = 0; w.forEachRigidBody((b) => { if (b.isDynamic() && !b.isSleeping()) n++; }); return n; };
      if (scene === 'settled') for (let i = 0; i < 600; i++) step();
      // Real wreckage: the game's own debris, one machine-part-sized box each, in heaps of 15 (one machine).
      const c = window.__game.combat, budget = window.__game.physicsBudget;
      if (debris) {
        window.__game.physicsBudget = { ...budget, debris: 1e9 };
        while (c.debris.length < debris) {
          const n = c.debris.length, a = Math.floor(n / 15) * 2.4, e = window.__game.enemies;
          const src = Object.values(e.renderers)[0].tpl.parts[0].mesh;
          const m = src.clone(); m.geometry = src.geometry.clone(); m.position.set(at.x + Math.cos(a) * 12 + (n % 4) * 0.3, at.y + 1 + (n % 15) * 0.25, at.z + Math.sin(a) * 12); m.updateMatrixWorld(true);
          c.spawnDebris([m], m.position.clone(), 2);
        }
        window.__game.physicsBudget = budget;
      }
      const ms = [], up = [];
      for (let i = 0; i < seconds * 60; i++) {
        // Kept tumbling: a fresh knock twice a second.
        if (debris && i % 30 === 0) for (const d of c.debris) d.body.setLinvel({ x: Math.sin(i + d.body.handle) * 2, y: 3, z: Math.cos(i * 3 + d.body.handle) * 2 }, true);
        const a = performance.now(); step(); ms.push(performance.now() - a);
        if (i % 15 === 0) up.push(awake());
      }
      return { ms, awake: up.reduce((x, y) => x + y, 0) / up.length, colliders: w.colliders.len(), pieces: c.debris.length };
    }, { scene, debris, seconds: +args.seconds });
    const s = [...r.ms].sort((a, b) => a - b), mean = s.reduce((x, y) => x + y, 0) / s.length, p95 = s[Math.floor((s.length - 1) * 0.95)];
    const row = { scene, debris: r.pieces, colliders: r.colliders, awake: Math.round(r.awake), 'mean ms/step': +mean.toFixed(2), 'p95 ms/step': +p95.toFixed(2), 'phone mean ms/step': +(mean * args.slow).toFixed(1), 'phone p95 ms/step': +(p95 * args.slow).toFixed(1) };
    rows.push(row); console.log(JSON.stringify(row));
  }
  console.table(rows);
});

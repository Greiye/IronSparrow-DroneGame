/* prebake(cfg): the bake for a grid ward, made in a Web Worker (and kept in IndexedDB) where the
   browser allows, else on the main thread by the arena itself. Call it early, for instance when the
   next road is picked, and the bake is ready by the time the ward is raised.

   Resolves to { bake, source, ms } or null (organic layout, no worker, or the worker failed);
   null just means createArena bakes on the main thread as before. */
import { bakeKey } from './bake.js';
import { snapSpan } from '../grid/ward.js';
import { BUILDING_POOL } from '../buildings/index.js';

// The building files in this build: a new or edited file makes a new key, so old bakes miss.
const POOL_SIG = BUILDING_POOL.map((p) => `${p.id}.${p.version ?? ''}.${JSON.stringify(p).length}`).join(',');
const keyOf = (cfg) => bakeKey({ seed: cfg.seed, size: cfg.size || 'medium', span: snapSpan(cfg.span), lite: !!cfg.lite, park: !!cfg.park, pool: POOL_SIG.length.toString(36) + ':' + hash(POOL_SIG), layout: cfg.layout });
function hash(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h.toString(36); }

const pending = new Map();
let worker = null, nextId = 1;
const waiting = new Map();

function getWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL('./bake.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (w) { waiting.delete(e.data.id); w(e.data); } };
    worker.onerror = () => { for (const w of waiting.values()) w({ error: 'worker error' }); waiting.clear(); worker = false; };
  } catch { worker = false; }
  return worker;
}

export function prebake(cfg, { useCache = true, timeoutMs = 20000 } = {}) {
  if (!['grid', 'angled'].includes(cfg.layout || 'grid') || cfg.kind === 'google' || typeof Worker === 'undefined') return Promise.resolve(null);
  const size = cfg.size || 'medium', lite = !!cfg.lite, key = keyOf(cfg);
  if (pending.has(key)) return pending.get(key);
  const w = getWorker();
  if (!w) return Promise.resolve(null);
  const t0 = performance.now(), id = nextId++;
  const p = new Promise((res) => {
    const timer = setTimeout(() => { waiting.delete(id); res(null); }, timeoutMs);
    waiting.set(id, (m) => { clearTimeout(timer); res(m.error ? null : { bake: m.bake, source: m.source, ms: performance.now() - t0, key }); });
    w.postMessage({ id, seed: cfg.seed, size, span: snapSpan(cfg.span), lite, park: !!cfg.park, layout: cfg.layout || 'grid', key, useCache });
  });
  pending.set(key, p);
  // Keep only the last few in memory: each holds the ward's merged geometry.
  if (pending.size > 2) pending.delete(pending.keys().next().value);
  return p;
}

// Is a bake for this ward on its way (prebake was called for it)?
export function hasBake(cfg) { return pending.has(keyOf(cfg)); }

// Hand a bake to one arena only (its buffers become that ward's geometry) and forget it here.
export async function takeBake(cfg) {
  const r = await prebake(cfg);
  pending.delete(keyOf(cfg));
  return r;
}

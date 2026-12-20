/* Bakes grid wards off the main thread. Message in: { id, seed, size, lite, park, key }.
   Message out: { id, bake, source: 'cache' | 'worker' } with the typed arrays transferred, or { id, error }. */
import { wardFor } from '../grid/ward.js';
import { BUILDING_POOL } from '../buildings/index.js';
import { bakeGrid, withPacks, transferables } from './bake.js';
import { idbCache } from './cache.js';

const cache = idbCache();

self.onmessage = async (e) => {
  const { id, seed, size, span, lite, park, layout, key, useCache } = e.data;
  try {
    const t0 = performance.now();
    let bake = useCache ? await cache.get(key) : null, source = 'cache';
    let genMs = 0;
    if (!bake || bake.version === undefined) {
      const t = performance.now();
      const w = wardFor(seed, size, { prefabs: BUILDING_POOL, park: !!park, span, layout });
      genMs = performance.now() - t;
      bake = bakeGrid(w, { seed, lite });
      source = 'worker';
      if (useCache) await cache.put(key, bake); // compact form only (a few MB); geometry is rebuilt below
    }
    const out = withPacks(bake);
    out.stats = { ...out.stats, ms: { ...out.stats.ms, ward: genMs, worker: performance.now() - t0 } };
    self.postMessage({ id, bake: out, source }, transferables(out));
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};

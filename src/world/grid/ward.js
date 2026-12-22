/* One call that makes a ward the way arena.js does, for the game, tests and tools. */
import { rng } from './rng.js';
import { generateGridWard } from './gridgen.js';
import { generateAngledWard } from './angled.js';

export const SIZES = { small: 600, medium: 800, large: 1100, huge: 1500 };

/* Ward edge length in metres. A ward mode (small…huge) sets the default; the player's ward-size
   setting (`span`, 400–1500 m in 50 m steps) overrides it. Off-step or out-of-range spans snap, and
   no span (0 / null) means the mode's own size, so old saves and seeds make the same wards. */
export const SPAN_MIN = 400, SPAN_MAX = 1500, SPAN_STEP = 50, WARD_MARGIN = 55;
export function snapSpan(span) {
  const v = Number(span);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(SPAN_MAX, Math.max(SPAN_MIN, Math.round(v / SPAN_STEP) * SPAN_STEP));
}
export function wardSpan(size = 'medium', span = 0) { return snapSpan(span) || SIZES[size] || SIZES.medium; }
/** Playable area in m² (the ward less its WARD_MARGIN border on every side). */
export function wardArea(span) { const e = Math.max(0, span - 2 * WARD_MARGIN); return e * e; }
/** How much bigger or smaller the ward is than its mode's own size, by area (patrols scale with it). */
export function spanAreaScale(size = 'medium', span = 0) {
  const s = snapSpan(span); if (!s) return 1;
  return wardArea(s) / wardArea(SIZES[size] || SIZES.medium);
}

/* The ward's footprint, gates and gate reserves for a half-extent H. The city fills the whole ward;
   `park: true` brings back the old layout (city on the west half, park, pond and runway on the east). */
export function wardLayout(H, { park = false } = {}) {
  const GATE_RES = [[-H + 16, 0], [-4, -H + 16], [-4, H - 16]];
  if (!park) GATE_RES.push([H - 16, 0]);
  return {
    park, GATE_RES, x0: -H, x1: park ? -8 : H, z0: -H, z1: H,
    gates: [{ x: -H + 16, z: 0 }, { x: -4, z: -H + 16 }, { x: -4, z: H - 16 }, park ? { x: -8, z: 0 } : { x: H - 16, z: 0 }],
    reserved: (x, z, p) => GATE_RES.some(([a, b]) => Math.hypot(x - a, z - b) < 22 + p),
  };
}

export function wardFor(seed, size = 'medium', { prefabs = [], park = false, span = 0, layout = 'grid', showcase = null } = {}) {
  const S = wardSpan(size, span), H = S / 2 - WARD_MARGIN;
  const L = wardLayout(H, { park });
  // Angled: districts turned in 15 degree steps, seam roads between (src/world/grid/angled.js). No park.
  if (layout === 'angled') return generateAngledWard({ r: rng(seed + 7), prefabs, x0: L.x0, x1: L.x1, z0: L.z0, z1: L.z1, gates: L.gates, reserved: L.reserved });
  return generateGridWard({
    r: rng(seed + 7), propRng: rng(seed + 8), prefabRng: rng(seed + 9), blockRng: rng(seed + 10), prefabs,
    x0: L.x0, x1: L.x1, z0: L.z0, z1: L.z1, gates: L.gates, reserved: L.reserved, park, showcase,
  });
}

/* The debug bundle saved inside every photo (src/ui/photo.js): what the game was doing when the
   picture was taken. Pure helpers, no DOM: unit-tested in node. Nothing here leaves the device
   unless the player shares the file, and the scrub below drops anything that names a person or
   a co-op session first. */

// Keys dropped wherever they appear: the pilot's name, room codes, peer and session ids.
const PRIVATE = /^(pilot|pilotName|name|room|roomCode|code|peer|peerId|peers|selfId|remotes|email|user)$/i;

/** A deep copy without private keys, functions or cycles; long arrays and strings are capped. */
export function scrub(v, depth = 0, seen = new WeakSet()) {
  if (v == null || typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.length > 2000 ? `${v.slice(0, 2000)}…` : v;
  if (typeof v !== 'object' || depth > 6 || seen.has(v)) return undefined;
  seen.add(v);
  if (Array.isArray(v)) return v.slice(-200).map((x) => scrub(x, depth + 1, seen));
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (PRIVATE.test(k)) continue;
    const s = scrub(x, depth + 1, seen);
    if (s !== undefined) out[k] = s;
  }
  return out;
}

const round = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);
export const vec = (p) => (p ? [round(p.x), round(p.y), round(p.z)] : null);

/** File-name stamp: 20261223-140205. */
export function stamp(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}

/** The two halves of the footer stamped on a photo, from a bundle. */
export function footerText(b) {
  const w = b.ward || {};
  const left = ['IRON SPARROW', w.index != null ? `Ward ${w.index + 1}` : null, w.seed != null ? `seed ${w.seed}` : null,
    w.mission || null, w.time || null, b.side === 'machine' ? 'Iron Host' : 'Falconers'].filter(Boolean).join(' · ');
  const right = [`v${b.version}${b.commit ? ` ${b.commit}` : ''}`, b.perf?.fps != null ? `${Math.round(b.perf.fps)} fps` : null,
    (b.time || '').replace('T', ' ').slice(0, 16)].filter(Boolean).join(' · ');
  return { left, right };
}

export const photoName = (b, d = new Date()) => `ironsparrow-${b.ward?.index != null ? `w${b.ward.index + 1}-` : ''}${stamp(d)}.png`;

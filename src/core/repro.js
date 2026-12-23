/* Repro links: `?repro=<payload>` opens the ward a photo was taken in, at the same spot, with the same
   writ. The payload is a small JSON object in URL-safe base64, cut down from a photo's debug bundle
   (src/core/bundle.js). Pure helpers, no DOM: unit-tested in node.

   A link can come from anyone, so nothing is taken from it as it stands: readRepro() builds a new object
   from the fields it knows, with every number clamped and every word matched against a pattern. It is also
   how a bundle is cut down, so a link can only ever hold these fields: no pilot name, room code, settings
   or device details.

   Not in a link: where the machines were, how far the writ had got, wrecks, and the design of the Sparrow. */

const MAX = 4000; // characters; a real link is about 500
const LAYOUTS = ['angled', 'grid', 'organic'], SIDES = ['north', 'south', 'east', 'west'], SIZES = ['small', 'medium', 'large', 'huge'];

const num = (x, lo, hi, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.min(hi, Math.max(lo, x)) * 10 ** d) / 10 ** d : undefined);
const word = (x, re = /^[a-z][a-zA-Z0-9]{0,23}$/) => (typeof x === 'string' && re.test(x) ? x : undefined);
const oneOf = (x, list, or) => (list.includes(x) ? x : or);
const spot = (p) => { const v = Array.isArray(p) && p.length === 3 ? [num(p[0], -2000, 2000, 2), num(p[1], -500, 2000, 2), num(p[2], -2000, 2000, 2)] : []; return v.length === 3 && v.every((x) => x !== undefined) ? v : null; };
const turn = (a) => num(typeof a === 'number' ? Math.atan2(Math.sin(a), Math.cos(a)) : 0, -4, 4, 3) ?? 0;

/** A clean repro object from untrusted JSON, or null when it does not name a ward and a writ. */
export function readRepro(o) {
  if (!o || typeof o !== 'object' || o.v !== 1) return null;
  const w = o.ward || {}, m = o.writ || {}, p = m.params || {};
  const seed = num(w.seed, 0, 2 ** 32), writSeed = num(m.seed, 0, 2 ** 32), type = word(m.type), at = spot(o.at?.pos);
  if (seed === undefined || writSeed === undefined || !type || !at) return null;
  const params = {};
  for (const [k, lo, hi] of [['n', 1, 60], ['hold', 10, 600], ['time', 30, 3600]]) { const x = num(p[k], lo, hi); if (x !== undefined) params[k] = x; }
  const bird = spot(o.bird?.pos);
  return {
    v: 1,
    from: { version: word(o.from?.version, /^[\w.-]{1,20}$/) || '', commit: word(o.from?.commit, /^[0-9a-f]{4,40}$/) || '' },
    side: oneOf(o.side, ['human', 'machine'], 'human'),
    mode: oneOf(o.mode, ['skirmish', 'campaign'], 'skirmish'),
    ward: { index: num(w.index, 0, 99) ?? 0, seed, size: oneOf(w.size, SIZES, 'medium'), span: num(w.span, 0, 1500) ?? 0, layout: oneOf(w.layout, LAYOUTS, 'angled'), veg: num(w.veg, 0, 1, 2) ?? 0.6, ...(SIDES.includes(w.entry) ? { entry: w.entry } : {}) },
    writ: { seed: writSeed, type, params, time: word(m.time) || 'day', dark: word(m.dark) || 'dark', mods: [...new Set((Array.isArray(m.mods) ? m.mods.slice(0, 8) : []).filter((x) => word(x)))] },
    ...(word(o.road) ? { road: o.road } : {}),
    at: { pos: at, yaw: turn(o.at.yaw), pitch: num(o.at.pitch, -1.48, 1.48, 3) ?? 0 },
    ...(bird ? { bird: { pos: bird, yaw: turn(o.bird.yaw), gimbal: num(o.bird.gimbal, -1.4, 0.7, 3) ?? 0 } } : {}),
    control: bird ? oneOf(o.control, ['human', 'drone'], 'human') : 'human',
    cam: oneOf(o.cam, ['fpv', 'chase'], 'fpv'),
    third: o.third !== false,
  };
}

/** The repro object for a photo's bundle, or null (a building test, the real-world map, no operator).
    Photos from before the ward's layout was in the bundle fall back to the settings saved beside it. */
export function reproOf(b) {
  const w = b?.ward || {}, m = w.missionCfg || {}, s = b?.settings || {};
  if (b?.app !== 'iron-sparrow' || (w.kind && w.kind !== 'arena') || (!w.kind && s.world === 'google') || !b.human) return null;
  const bird = b.bot?.alive && !b.bot.lost ? { pos: b.bot.pos, yaw: b.bot.yaw, gimbal: b.view?.gimbal } : undefined;
  return readRepro({
    v: 1, from: { version: b.version, commit: b.commit }, side: b.side, mode: b.mode,
    ward: { index: w.index, seed: w.seed, size: w.size, span: w.span ?? (Number(s.citySpan) || 0), layout: w.layout ?? s.cityLayout, veg: w.veg ?? (Number.isFinite(s.veg) ? s.veg / 100 : undefined), entry: w.entry },
    writ: { seed: m.seed, type: m.type, params: m.params, time: m.time, dark: m.dark, mods: m.mods }, road: w.road,
    at: { pos: b.human.pos, yaw: b.human.yaw, pitch: b.human.pitch }, bird, control: b.view?.control, cam: b.view?.cam, third: b.view?.third,
  });
}

export const encodeRepro = (r) => btoa(JSON.stringify(readRepro(r))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The repro object in a link's payload. Throws, in words a player can read, when it is not one. */
export function decodeRepro(s) {
  let r = null;
  if (typeof s === 'string' && s.length <= MAX) { try { r = readRepro(JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')))); } catch { /* not base64 or not JSON */ } }
  if (!r) throw new Error('That repro link is broken or from a newer version.');
  return r;
}

/** A link that opens the ward in this bundle, or null when it can't be reopened. */
export function reproLink(bundle, base) {
  const r = reproOf(bundle);
  return r ? `${String(base).split(/[?#]/)[0]}?repro=${encodeRepro(r)}` : null;
}

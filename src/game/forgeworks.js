/* Forgeworks: a Demon Forge is not one building but a compound of shops round the forge hall, each
   with a job in keeping its host's machines in the field (Mike, Dec 2026: "Each one has a job in
   making the robot parts. Taking out one building will weakens the robots dependent on the building job").
   Lore (LORE.md): a forge makes plate, cable and shot. It cannot make eyes, chips or seals, so the
   Eye-house salvages and re-seats eyes taken from the dead.

   A machine depends on the forge nearest to where it was made (Enemy.forge). When a shop of that
   forge falls, every machine of that forge is weakened at once, in the field too. The Iron Margrave
   answers to no ward forge and is never weakened here.

   Pure data and helpers: no three.js, no Math.random, so Node tests and replays load it. */

export const FORGE_SHOPS = [
  { id: 'frame', name: 'Bone-yard', job: 'frames, legs and actuators', hp: 520, fell: 'frames go unmended: its machines are frailer and slower' },
  { id: 'optics', name: 'Eye-house', job: 'salvaged eyes, re-seated', hp: 420, fell: 'no eyes re-seated: its machines see less and aim worse' },
  { id: 'armour', name: 'Plate-shop', job: 'plating', hp: 620, fell: 'no new plate: its machines take more from every hit' },
  { id: 'weapons', name: 'Shot-foundry', job: 'guns and shot', hp: 520, fell: 'no shot cast: its machines carry half the ammunition' },
];
export const SHOP_IDS = FORGE_SHOPS.map((s) => s.id);
export const shopById = (id) => FORGE_SHOPS.find((s) => s.id === id) || null;

// The forge hall itself: charge, repair and rearm. Destroyed, the forge is slain.
export const FORGE_CORE = { id: 'core', name: 'Demon Core', hp: 1400, fell: 'the forge is slain: its machines can no longer rearm or mend there' };

// What each fallen shop does to that forge's machines. Multipliers on the machine's own numbers.
export const SHOP_EFFECT = {
  frame: { hp: 0.75, speed: 0.85 },
  optics: { detect: 0.6, spread: 1.8 },
  armour: { taken: 1.6 },
  weapons: { ammo: 0.5 },
};

export const NO_MODS = Object.freeze({ hp: 1, speed: 1, detect: 1, spread: 1, taken: 1, ammo: 1, rearm: true });

/** Combined multipliers for a machine whose forge has lost the shops in `down` (array or Set of ids,
    'core' included when the hall has fallen). */
export function forgeMods(down) {
  const set = down instanceof Set ? down : new Set(down || []);
  const m = { ...NO_MODS };
  for (const id of SHOP_IDS) if (set.has(id)) for (const [k, v] of Object.entries(SHOP_EFFECT[id])) m[k] *= v;
  m.rearm = !set.has('core');
  return m;
}

/** Ammunition a machine carries per trip, after the Shot-foundry: at least one shot if it had any. */
export const forgeAmmo = (full, mods) => (full === Infinity ? Infinity : Math.max(1, Math.round(full * (mods?.ammo ?? 1))));

/** A machine's hp when its max changes from oldMax to newMax: it keeps the same share of its health. */
export const rescaleHp = (hp, oldMax, newMax) => (oldMax > 0 ? (hp / oldMax) * newMax : newMax);

/** Index of the forge nearest to (x, z), or -1 with no forges. forges: [{ x, z }]. */
export function nearestForge(forges, x, z) {
  let best = -1, bd = Infinity;
  (forges || []).forEach((f, i) => { const d = (f.x - x) ** 2 + (f.z - z) ** 2; if (d < bd) { bd = d; best = i; } });
  return best;
}

/** Where the four shops stand round a forge hall at (x, z): `free(x, z)` says whether a spot is clear.
    Tries a ring at 22 m, then 16 m, starting from `turn` (radians) so each forge is laid out differently.
    Returns [{ id, x, z, a }] (a = the shop's facing, toward the hall). Spots that never come clear are left
    at the inner ring anyway, so a forge always has all four shops. */
export function layoutShops(x, z, free = () => true, turn = 0) {
  const out = [], used = [];
  FORGE_SHOPS.forEach((s, k) => {
    let spot = null;
    for (const r of [22, 16]) {
      for (let j = 0; j < 8 && !spot; j++) {
        const a = turn + (k / FORGE_SHOPS.length) * Math.PI * 2 + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * 0.22;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (used.some((u) => (u.x - px) ** 2 + (u.z - pz) ** 2 < 100)) continue;
        if (free(px, pz)) spot = { x: px, z: pz };
      }
      if (spot) break;
    }
    if (!spot) { const a = turn + (k / FORGE_SHOPS.length) * Math.PI * 2; spot = { x: x + Math.cos(a) * 16, z: z + Math.sin(a) * 16 }; }
    used.push(spot);
    out.push({ id: s.id, x: spot.x, z: spot.z, a: Math.atan2(x - spot.x, z - spot.z) });
  });
  return out;
}

/* Production hatches: each shop's roof hatch swings open while it builds (HATCH.open seconds of every
   HATCH.cycle, staggered by shop), glowing. A blast on an open hatch (a Sparrow's bomb, a grenade)
   drops into the works and kills the shop outright. */
export const HATCH = { cycle: 30, open: 9, r: 2.4, below: 1.5, above: 3 };
/** Is shop k's hatch open at sim time t (seconds)? */
export const hatchOpen = (t, k) => (((t + k * 7.5) % HATCH.cycle) + HATCH.cycle) % HATCH.cycle < HATCH.open;
/** Does a blast at pos land in a hatch at h ({ x, y, z } of the hatch mouth)? */
export const inHatch = (h, pos) => Math.hypot(pos.x - h.x, pos.z - h.z) < HATCH.r && pos.y > h.y - HATCH.below && pos.y < h.y + HATCH.above;

/* Hush-masts: each forge raises a lattice mast that floods the air round it. Near it a Sparrow's feed
   breaks up; inside `inner` the tether is lost and the bird falls back on its failsafe. A fibre tether
   has no radio to jam. Fell the mast on foot (it is a shop: shots and blasts hurt it), and the
   forge's air is clear again. */
export const MAST = { id: 'mast', name: 'Hush-mast', hp: 260, inner: 25, outer: 60, dist: 45, fell: 'the air round its forge is clear: Sparrows fly there again' };
/** Jamming at (x, z): 0 clear, rising to 1 at the inner ring and inside it. masts: [{ x, z }] standing. */
export function jamAt(masts, x, z) {
  let j = 0;
  for (const m of masts || []) {
    const d = Math.hypot(x - m.x, z - m.z);
    j = Math.max(j, d <= MAST.inner ? 1 : d >= MAST.outer ? 0 : (MAST.outer - d) / (MAST.outer - MAST.inner));
  }
  return j;
}
/** The tether figure a jam level forces (bot.js signalRatio: over 1 is lost). */
export const jamSignal = (j) => (j >= 1 ? 1.05 : j > 0 ? 0.55 + 0.4 * j : 0);

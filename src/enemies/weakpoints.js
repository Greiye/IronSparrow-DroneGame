/* Weak points and armour plates on the machines. Pure, so the game (enemies.js, crossbow.js) and the
   replays (sim/skirmish.js) share one rule.

   Where a hit lands decides what it does:
   - Joints (knees, a Testudo's leg joints) and power cores take bonus damage.
   - Some zones sit behind a plate. A plate soaks a share of each hit until enough hits pry it off;
     then the zone under it is bare. A bare core takes its bonus, and crossbow bolts bite there.
   - A Wyvern's rotor housing is a part, not armour: it soaks nothing, takes bonus damage, and once
     shot out the gunship flies low and slow.

   Hit positions are local to the machine and divided by its scale:
   h: metres above the feet; side: metres off the centre line; front: >= 0 when the hit comes from in
   front of it, < 0 from behind; r: for flyers, distance from the centre as a fraction of the radius. */

// shield: a shield bearer's shield is gone; pod: no rocket rack (never had one, or it cooked off).
export const PLATE_BIT = { chest: 1, back: 2, shell: 4, rotor: 8, shield: 16, pod: 32 };

// A bolt from the silent crossbow (the ARMOUR-limited tool) lodges in a plate's seams: the plate takes
// this share of the bolt's raw damage, not the armour-reduced damage the machine would take.
export const PRY = 0.6;

/* Per machine:
   knee / joint: bonus on a leg joint; core: bonus on a bare power core; rotor: bonus on a flyer's rotor;
   plates: { name: { hp, soak } }, where soak is the share of each hit the plate takes instead. */
export const WEAK = {
  walker: { knee: 1.5, core: 1.6, plates: { chest: { hp: 45, soak: 0.6 } } },
  runner: { knee: 1.4, core: 1.5 },
  heavy: { knee: 1.5, core: 2.5, plates: { back: { hp: 120, soak: 0.85 } } },
  sniper: { knee: 1.5, core: 1.6 },
  infiltrator: { knee: 1.5, core: 1.6 },
  commander: { knee: 1.3, core: 2, plates: { back: { hp: 400, soak: 0.85 } } },
  crawler: { joint: 1.5, core: 1.4, plates: { shell: { hp: 70, soak: 0.6 } } },
  hk: { rotor: 1.4, core: 1.3, plates: { rotor: { hp: 66, soak: 0 } } },
  diver: { core: 1.3 },
  swarmer: {},
};

// What a crossbow bolt does on a bare core or behind a lost plate (crossbow.js boltEffect: k at least this).
export const EXPOSED_K = { walker: 0.35, heavy: 0.2, commander: 0.08, sniper: 0.6, infiltrator: 0.6, runner: 0.8, crawler: 1.4 };

const ZONE_PLATE = { chest: 'chest', back: 'back', shell: 'shell', rotor: 'rotor' };

/* Which zone a hit lands on. kind: the machine's T.kind. */
export function zoneAt(kind, { h = 1, side = 0, front = 1, r = 0 } = {}, crouch = false) {
  if (kind === 'flyer') return r > 0.6 ? 'rotor' : 'core';
  if (kind === 'crawler') {
    if (h < 0.35) return 'joint';
    return front < 0 ? 'vent' : 'shell';
  }
  if (h > (crouch ? 1.22 : 1.5)) return 'sensor';
  if (h < 0.82) return h >= 0.35 && h < 0.62 ? 'knee' : 'leg';
  if (Math.abs(side) > 0.24) return 'arm';
  return front < 0 ? 'back' : 'chest';
}

export function freshPlates() { return { hp: {}, off: 0 }; }

const plateOf = (type, zone) => {
  const name = ZONE_PLATE[zone], cfg = name && WEAK[type]?.plates?.[name];
  return cfg ? { name, cfg } : null;
};
const isOff = (state, name) => !!((state?.off || 0) & PLATE_BIT[name]);

/* True when a hit on this zone reaches a bare core: no plate covers it, or its plate is gone.
   crossbow.js uses it to let bolts bite. */
export function exposed(type, zone, state) {
  const p = plateOf(type, zone);
  if (zone === 'vent') return true;
  if (zone === 'back' && !p) return true; // a humanoid's power core sits on its back
  return !!p && p.name !== 'rotor' && isOff(state, p.name);
}

/* The damage multiplier a zone carries, with its plate already gone where it had one. */
export function zoneMult(type, zone, state) {
  const W = WEAK[type] || {};
  switch (zone) {
    case 'knee': return W.knee || 1;
    case 'joint': return W.joint || 1;
    case 'vent': case 'core': return W.core || 1;
    case 'rotor': return W.rotor || 1;
    case 'back': return W.core || 1;
    case 'chest': return isOff(state, 'chest') ? 1.25 : 1;
    case 'shell': return isOff(state, 'shell') ? W.core || 1 : 1;
    default: return 1;
  }
}

/* Apply one hit. Mutates state (plate HP and the knocked-off bits).
   amount: damage after weapon, armour and headshot rules; pry: the plate damage of a crossbow bolt
   (raw damage × PRY), or 0 to use amount.
   Returns { dmg (what the machine takes), knocked (plate name or null), plate (name hit or null) }. */
export function strike(type, zone, amount, state, { pry = 0 } = {}) {
  const p = plateOf(type, zone);
  if (p && !isOff(state, p.name)) {
    const left = (state.hp[p.name] ?? p.cfg.hp) - (pry || amount);
    state.hp[p.name] = Math.max(0, left);
    let knocked = null;
    if (left <= 0) { state.off |= PLATE_BIT[p.name]; knocked = p.name; }
    const mult = p.name === 'rotor' ? zoneMult(type, zone, state) : 1;
    return { dmg: amount * (1 - p.cfg.soak) * mult, knocked, plate: p.name };
  }
  return { dmg: amount * zoneMult(type, zone, state), knocked: null, plate: null };
}

/* Local hit position from world coordinates: the machine at (px, py, pz) with yaw (forward is
   (-sin yaw, 0, -cos yaw), as enemies.js Enemy.forward), the shot travelling along dir (x, z). */
export function localHit({ x, y, z }, { px, py, pz, yaw, scale = 1 }, dir = null) {
  const dx = x - px, dz = z - pz;
  const side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / scale;
  // A shot travelling the same way the machine faces hits it from behind.
  let front = -(dx * Math.sin(yaw) + dz * Math.cos(yaw));
  if (dir) front = -((-Math.sin(yaw)) * dir.x + (-Math.cos(yaw)) * dir.z);
  return { h: (y - py) / scale, side, front };
}

export const PLATE_TOAST = {
  chest: (n) => `${n}: chest plate pried off · bolts bite now`,
  back: (n) => `${n}: back plate off · power core bare`,
  shell: (n) => `${n}: shell cracked away · internals bare`,
  rotor: (n) => `${n}: rotor shot out · it flies low and slow`,
};

/* Shield bearers (an Ironclad variant) carry a slab of plate on the off arm. It stops every hit from
   in front below its rim; flank it, shoot over the rim, come at it from above with a Sparrow, or
   break the off arm and it drops. One Ironclad in four carries one, by id, so every peer agrees
   and the AI's random stream is untouched. */
export const SHIELD = { hp: 160, rim: 1.62, front: 0.3, above: -0.55, every: 4 };
export const hasShield = (type, id) => type === 'walker' && id % SHIELD.every === 1;
/** loc: localHit with the shot's direction; dirY: the shot direction's y (normalised). */
export const shieldBlocks = (loc, dirY = 0) => loc.front > SHIELD.front && loc.h < SHIELD.rim && dirY > SHIELD.above;

/* Rocket pods: a machine carrying Fire-arrows wears them in a rack on its upper back. Shoot the
   rack and whatever rockets are left in it go off at once: the more it carries, the bigger the
   blast (fresh from rearming at its forge is worst; a Shot-foundry down means a smaller one). */
export const POD = { hp: 40, h: 1.15, base: 30, perRocket: 35, r0: 4, rPer: 1 };
/** Does this hit land on the rack? loc: localHit with the shot's direction. */
export const podHit = (loc) => loc.front < 0 && loc.h > POD.h;
/** The blast when n rockets cook off: { r, dmg }. */
export const cookOff = (n) => ({ r: POD.r0 + POD.rPer * Math.max(0, n), dmg: POD.base + POD.perRocket * Math.max(0, n) });

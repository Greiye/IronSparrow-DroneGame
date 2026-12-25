/* Where debug mode's "Go" button can take you (src/ui/devDebug.js). Each place gives a spot to stand and
   what to face, read from the live ward, so opened cages, dead junctions and broken relays drop off the
   list. Pure geometry on { x, z } points, no three.js: unit tested in tests/unit/devplaces.test.mjs. */

export const DEV_PLACES = [
  { id: 'cage', name: 'Cage' },
  { id: 'loom', name: 'Loom junction' },
  { id: 'forge', name: 'Demon Forge' },
  { id: 'shop', name: 'Forge shop' },
  { id: 'relay', name: 'Host relay' },
  { id: 'ladder', name: 'Caged ladder' },
  { id: 'lamp', name: 'Lamp post' },
  { id: 'vault', name: 'Vault' },
  { id: 'objective', name: 'Writ objective' },
  { id: 'postern', name: 'Exit postern' },
];

const CAGE_KIND = { hand: 'padlock', lockbox: 'lock box', hoist: 'hung cage', seal: 'ward-seal' };

const inBuilding = (w, x, z, pad = 1) => (w.buildings || []).some((b) => !b.wrecked && (b.ax !== undefined
  ? x > b.ax - pad && x < b.bx + pad && z > b.az - pad && z < b.bz + pad
  : Math.hypot(x - b.cx, z - b.cz) < Math.max(b.hx, b.hz) + pad));

/** A dry spot r metres from p outside every building, or the first one tried when there is none. */
export function standNear(w, p, r) {
  const B = w.bounds || Infinity;
  let first = null;
  for (const k of [1, 1.4, 0.7]) for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, x = p.x + Math.sin(a) * r * k, z = p.z + Math.cos(a) * r * k;
    first ||= { x, z };
    if (Math.abs(x) > B || Math.abs(z) > B || inBuilding(w, x, z) || (w.waterDepthAt?.(x, z) ?? 0) > 0.5) continue;
    return { x, z };
  }
  return first;
}

/** Every spot of one kind in the current ward: [{ at: {x, z}, look: {x, z}, note }]. */
export function placesOf(game, id) {
  const w = game.world, m = game.mission;
  if (!w) return [];
  const near = (p, r, note = '') => ({ at: standNear(w, p, r), look: p, note });
  switch (id) {
    case 'cage':
      return [...(m?.cages || []), ...(game.wardCages?.cages || [])].filter((c) => !c.open)
        .map((c) => ({ at: c.doorPos, look: c.pos, note: CAGE_KIND[c.kind] || '' }));
    case 'loom':
      return (game.loom?.junctions || []).filter((j) => !j.dead).map((j) => ({ at: j.stand, look: j.pos, note: 'hack deck in hand, hold interact' }));
    case 'forge':
      return (game.warfront?.works || []).filter((f) => !f.core.dead).map((f) => ({ at: f.door, look: f.pos, note: '' }));
    case 'shop':
      return (game.warfront?.works || []).flatMap((f) => f.shops).filter((s) => !s.dead).map((s) => near(s.pos, 9, s.name));
    case 'relay':
      return (game.relays?.list || []).filter((x) => !x.broken).map((x) => near(x.pos, 12, 'break it from above'));
    case 'ladder':
      return (game.ladderLocks?.list || []).filter((x) => !x.cut)
        .map(({ l }) => ({ at: { x: l.base.x + l.normal.x * 3, z: l.base.z + l.normal.z * 3 }, look: l.base, note: 'cut the chain with a Sparrow' }));
    case 'lamp':
      return (w.holds || []).filter((l) => l.post).map((l) => near(l.a, 1.6, 'jump at it to climb'));
    case 'vault':
      return (game.vaults?.list || []).map((v) => near(v.pos, 9));
    case 'objective': {
      if (!m || m.done) return [];
      const boss = m.commander && m.commander.alive !== false ? m.commander.position : null;
      return [
        ...(m.cores || []).filter((c) => c.hp > 0).map((c) => near(c.pos, 8, 'core')),
        ...(m.beacons || []).filter((b) => b.prog < 3).map((b) => near(b.pos, 6, 'wardstone')),
        ...(m.crates || []).filter((c) => c.state === 0).map((c) => near(c.pos, 3, 'provisions')),
        ...(m.survivors || []).filter((s) => !s.freed).map((s) => ({ at: s.cage.doorPos, look: s.pos, note: 'caged smallfolk' })),
        ...(m.zone ? [near(m.zone, 6, 'beacon')] : []),
        ...(boss ? [near(boss, 25, 'Iron Margrave')] : []),
      ];
    }
    case 'postern': // just short of the gate's zone, so arriving doesn't walk you through it
      return (w.gates || []).filter((g) => g.side === game.exitSide)
        .map((g) => ({ at: { x: g.pos.x + g.inward.x * ((g.zoneR || 6) + 4), z: g.pos.z + g.inward.z * ((g.zoneR || 6) + 4) }, look: g.pos, note: game.exitOpen ? 'open' : 'sealed until the writ is done' }));
    default: return [];
  }
}

/** The human yaw that faces look from at (yaw 0 faces -z). */
export const yawTo = (at, look) => Math.atan2(at.x - look.x, at.z - look.z);

import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export let R = null;
export const phys = { world: null, events: null, owners: new Map() };

// Collision groups (bit flags).
// FENCE: chain-link. Blocks movement, but not sight lines, bullets or cover checks.
export const GROUP = { STATIC: 1, BOT: 2, ENEMY: 4, DEBRIS: 8, PROJ: 16, REMOTE: 32, PROP: 64, FENCE: 128 };
export const groups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);
const ALL = 0xffff;
export const GROUPS = {
  static: groups(GROUP.STATIC, ALL),
  bot: groups(GROUP.BOT, ALL),
  enemy: groups(GROUP.ENEMY, ALL & ~GROUP.ENEMY),
  debris: groups(GROUP.DEBRIS, GROUP.STATIC | GROUP.DEBRIS | GROUP.BOT | GROUP.PROP | GROUP.REMOTE),
  proj: groups(GROUP.PROJ, ALL & ~GROUP.BOT & ~GROUP.PROJ),
  remote: groups(GROUP.REMOTE, ALL),
  prop: groups(GROUP.PROP, ALL),
};

export async function initPhysics() {
  await RAPIER.init();
  R = RAPIER;
  return R;
}

export function createWorld() {
  // A Rapier call that panicked leaves the old world flagged as borrowed; freeing it then throws
  // "attempted to take ownership of Rust value while it was borrowed". Leak it instead of failing Play.
  if (phys.world) { try { phys.world.free(); } catch (e) { console.warn('[physics] old world not freed:', e?.message || e); } }
  if (phys.events) { try { phys.events.free(); } catch { /* same */ } }
  phys.world = new R.World({ x: 0, y: -9.81, z: 0 });
  phys.world.timestep = 1 / 60;
  skipSoftBodySync(phys.world);
  phys.events = new R.EventQueue(true);
  phys.owners = new Map();
  return phys.world;
}

/* After every step Rapier's JS wrapper looks for bodies and colliders that soft bodies made or removed,
   by walking every collider in the world: 3.3 ms of a 4 ms step in a medium ward (35,000 colliders).
   The game has no soft bodies, and everything it adds or removes itself is registered at once. */
function skipSoftBodySync(world) {
  const sync = world.mapNewSoftBodies;
  if (!sync) return; // a Rapier version without soft bodies
  world.mapNewSoftBodies = () => { if (world.softBodies.len()) sync.call(world); };
}

// Owner registry: collider handle -> { type, ref }
export function own(collider, type, ref) {
  phys.owners.set(collider.handle, { type, ref });
  return collider;
}
export const ownerOf = (collider) => (collider ? phys.owners.get(collider.handle) : null);
export function disown(collider) { phys.owners.delete(collider.handle); }

export function removeBody(body) {
  // A handle that was already removed must not reach the wasm: Rapier panics ("unreachable") and the
  // world stays borrowed for good, which froze the game. Removing twice is a no-op instead.
  if (!body || !phys.world || !body.isValid()) return;
  for (let i = 0; i < body.numColliders(); i++) disown(body.collider(i));
  phys.world.removeRigidBody(body);
}

// Raycast helper. Returns { point: Vector3, normal: Vector3, distance, collider, owner } or null.
export function raycast(origin, dir, maxDist, opts = {}) {
  const ray = new R.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
  const hit = phys.world.castRayAndGetNormal(ray, maxDist, true, undefined, opts.groups, undefined, opts.excludeBody, opts.filter);
  if (!hit) return null;
  const t = hit.timeOfImpact;
  return {
    point: new THREE.Vector3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t),
    normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
    distance: t, collider: hit.collider, owner: ownerOf(hit.collider),
  };
}

// Distance-only ray (cover probes, auto lean): reuses one Ray, so it allocates no vectors. Returns
// the hit distance or -1; the hit normal lands in `out` ({ x, y, z }) when given.
let _ray = null;
export function rayDist(ox, oy, oz, dx, dy, dz, maxDist, opts = {}, out = null) {
  if (!_ray) _ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  const o = _ray.origin, d = _ray.dir;
  o.x = ox; o.y = oy; o.z = oz; d.x = dx; d.y = dy; d.z = dz;
  const hit = phys.world.castRayAndGetNormal(_ray, maxDist, true, undefined, opts.groups, undefined, opts.excludeBody, opts.filter);
  if (!hit) return -1;
  if (out) { out.x = hit.normal.x; out.y = hit.normal.y; out.z = hit.normal.z; }
  return hit.timeOfImpact;
}

// Sphere cast (camera spring arm): how far a ball of radius r gets from origin along unit dir before
// touching something, up to maxDist. Returns the free distance (maxDist when nothing is in the way).
let _ball = null, _rot = null;
export function sphereCast(origin, dir, r, maxDist, opts = {}) {
  if (!_ball || _ball.radius !== r) _ball = new R.Ball(r);
  _rot ||= { x: 0, y: 0, z: 0, w: 1 };
  const hit = phys.world.castShape({ x: origin.x, y: origin.y, z: origin.z }, _rot, { x: dir.x, y: dir.y, z: dir.z }, _ball, 0, maxDist, false, undefined, opts.groups, undefined, opts.excludeBody, opts.filter);
  return hit ? hit.time_of_impact : maxDist;
}

export const v3 = (v) => new THREE.Vector3(v.x, v.y, v.z);
export const quat = (q) => new THREE.Quaternion(q.x, q.y, q.z, q.w);

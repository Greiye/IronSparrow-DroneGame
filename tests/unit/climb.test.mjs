/* Climbing (src/game/climb.js) against real Rapier colliders: catching, shimmying, climbing up, bars, pipes,
   poles, zip lines, balancing and vaulting. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { R, phys, initPhysics, createWorld, own, GROUPS } from '../../src/core/physics.js';
import { Climber, CLIMB, mantlePath } from '../../src/game/climb.js';
import { freshStamina, tickStamina } from '../../src/game/stamina.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), DT = 1 / 60, NONE = V(0, 0, 0);
before(initPhysics);

// Boxes as [x, y, z (centre), w, h, d, owner?]; holds as { kind, a, b, r }.
function scene(boxes, holds, pos) {
  createWorld();
  for (const [x, y, z, w, h, d, type] of boxes) own(phys.world.createCollider(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z).setCollisionGroups(GROUPS.static)), type || 'building');
  const h = {
    game: { world: { holds: holds.map((l) => ({ ...l, a: V(...l.a), b: V(...l.b) })) } }, pos: V(...pos), vel: V(0, 0, 0), vy: -1, yaw: 0, grounded: false,
    S: { center: 0.9 }, st: freshStamina(), armsHurt: 0, setStance() {}, startRope(mode, a, b) { this.rope = { mode, a, b }; },
    body: phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos[0], pos[1] + 0.9, pos[2])),
  };
  phys.world.createCollider(R.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(GROUPS.bot), h.body);
  phys.world.step();
  h.climb = new Climber(h);
  return h;
}
const run = (h, secs, wish, inp = {}) => { for (let t = 0; t < secs && h.climb.held; t += DT) h.climb.step(DT, t === 0 ? inp : {}, wish); };
const GROUND = [0, -0.5, 0, 60, 1, 60], WALL = [0, 1.5, -1, 6, 3, 1]; // the wall's face is at z = -0.5, its top at 3 m
const FWD = V(0, 0, -1), RIGHT = V(1, 0, 0);

test('a ledge is caught in the air when pushed toward, and only then', () => {
  assert.ok(!scene([GROUND, WALL], [], [0, 1.1, 0]).climb.tryGrab(DT, NONE), 'not without pushing');
  assert.ok(!scene([GROUND, WALL], [], [0, 1.1, 0]).climb.tryGrab(DT, V(0, 0, 1)), 'not going away from it');
  assert.ok(!scene([GROUND, WALL], [], [0, 0.4, 0]).climb.tryGrab(DT, FWD), 'not out of reach');
  assert.ok(!scene([GROUND, [...WALL, 'gate']], [], [0, 1.1, 0]).climb.tryGrab(DT, FWD), 'not a gate');
  const h = scene([GROUND, WALL], [], [0, 1.1, 0]);
  assert.ok(h.climb.tryGrab(DT, FWD));
  run(h, 0.3, NONE);
  assert.ok(Math.abs(h.pos.y - (3 - CLIMB.REACH)) < 0.01 && Math.abs(h.pos.z - (-0.5 + CLIMB.OUT)) < 0.01, 'hangs at arm\'s length');
  assert.equal(h.climb.facing, 0);
});

test('shimmying goes right when you push right, and stops at the end of the wall', () => {
  const h = scene([GROUND, WALL], [], [0, 1.1, 0]);
  h.climb.tryGrab(DT, FWD); run(h, 0.3, NONE);
  run(h, 1, RIGHT);
  assert.ok(Math.abs(h.pos.x - CLIMB.SHIMMY) < 0.05, `${h.pos.x}`);
  run(h, 5, RIGHT);
  assert.ok(h.climb.held && h.pos.x > 2.6 && h.pos.x < 2.9, `${h.pos.x}`);
});

test('jump climbs up onto the wall; with no room on top it leaps to the ledge above; crouch drops', () => {
  const h = scene([GROUND, WALL], [], [0, 1.1, 0]);
  h.climb.tryGrab(DT, FWD); run(h, 0.3, NONE);
  h.climb.step(DT, { jump: true }, NONE);
  assert.ok(!h.climb.held && h.mantle?.climb);
  assert.ok(Math.abs(mantlePath(h.mantle, 1).y - 3) < 0.05 && mantlePath(h.mantle, 1).z < -0.7);
  assert.ok(mantlePath(h.mantle, 0.4).z > -0.2, 'up before over');
  // A wall face with two hand ledges 1.5 m apart (the handhold piece), 0.3 m deep.
  const g = scene([GROUND, [0, 4, -1, 6, 8, 1], [0, 2.4, -0.35, 2, 0.2, 0.3], [0, 3.9, -0.35, 2, 0.2, 0.3]], [], [0, 0.55, 0.3]);
  assert.ok(g.climb.tryGrab(DT, FWD)); run(g, 0.3, NONE);
  g.climb.step(DT, { jump: true }, NONE);
  assert.equal(g.climb.held?.edge.y.toFixed(2), '4.00');
  run(g, 0.6, NONE);
  g.climb.step(DT, { crouchPressed: true }, NONE);
  assert.equal(g.climb.held, null);
  assert.ok(!g.climb.tryGrab(DT, FWD), 'not caught again at once');
});

test('the hands slip when stamina runs out, and broken arms hold nothing', () => {
  const h = scene([GROUND, WALL], [], [0, 1.1, 0]);
  h.climb.tryGrab(DT, FWD);
  let t = 0, slipped = false; h.onSlip = () => { slipped = true; };
  for (; t < 60 && h.climb.held; t += DT) { tickStamina(h.st, DT, { hanging: true }); h.climb.step(DT, {}, NONE); }
  assert.ok(slipped && t > 10 && t < 15, `${t}`);
  const g = scene([GROUND, WALL], [], [0, 1.1, 0]); g.armsHurt = 2;
  assert.ok(!g.climb.tryGrab(DT, FWD));
});

test('a bar met across is swung on and builds height; lengthways it is a pipe to go along and get on top of', () => {
  const bar = { kind: 'bar', a: [-2, 3, 0], b: [2, 3, 0], r: 0.06 };
  const h = scene([GROUND], [bar], [0, 1.1, 0.2]); h.vel.set(0, 0, -3);
  assert.ok(h.climb.tryGrab(DT, FWD)); assert.equal(h.climb.held.kind, 'bar');
  let high = 0;
  for (let i = 0; i < 600; i++) { h.climb.step(DT, {}, V(0, 0, h.climb.held.w * h.climb.held.fwd.z >= 0 ? 1 : -1)); high = Math.max(high, Math.abs(h.climb.held.a)); }
  assert.ok(high > 1, `${high}`);
  while (!(h.climb.held.a > 0.4 && h.climb.held.w > 1)) h.climb.step(DT, {}, V(0, 0, Math.sign(h.climb.held.w) * h.climb.held.fwd.z));
  h.climb.step(DT, { jump: true }, NONE);
  assert.ok(!h.climb.held && h.vy > CLIMB.BAR_UP && h.vel.length() > 1, 'flies off along the swing');
  const g = scene([GROUND], [bar], [-1, 1.1, 0]); g.vel.set(3, 0, 0);
  assert.ok(g.climb.tryGrab(DT, RIGHT)); assert.equal(g.climb.held.kind, 'pipe');
  run(g, 1.5, RIGHT); assert.ok(g.pos.x > 0.3, `${g.pos.x}`);
  g.climb.step(DT, { jump: true }, NONE);
  assert.ok(Math.abs(g.mantle?.to.y - 3.09) < 0.01, 'gets on top');
});

test('a pole is climbed to its top, gone round, and leapt off', () => {
  const h = scene([GROUND], [{ kind: 'pole', a: [0, 0, 0], b: [0, 6, 0], r: 0.04 }], [0, 0.5, 0.45]);
  assert.ok(h.climb.tryGrab(DT, FWD)); assert.equal(h.climb.held.kind, 'pole');
  run(h, 6, FWD); assert.ok(Math.abs(h.pos.y - 4.4) < 0.01, `${h.pos.y}`);
  const a = h.climb.held.a; run(h, 0.5, RIGHT);
  assert.ok(h.pos.x > 0.2 && h.climb.held.a > a, 'pushing right goes round to the right');
  h.climb.step(DT, { jump: true }, RIGHT);
  assert.ok(h.vel.x > 3 && h.vy > 4);
});

test('a zip line is ridden from where the hands meet it, down to its low end', () => {
  const zip = { kind: 'zip', a: [0, 6, 0], b: [0, 4, -8], r: 0.02 };
  const h = scene([GROUND], [zip], [0, 3.9, -0.3]);
  assert.ok(h.climb.tryGrab(DT, FWD));
  assert.equal(h.rope.mode, 'zip'); assert.equal(h.rope.b.y, 4); assert.ok(h.rope.a.y < 6 && h.rope.a.y > 5.8);
  assert.ok(!scene([GROUND], [zip], [0, 1, -0.3]).climb.tryGrab(DT, FWD), 'not from the ground');
});

test('a beam in the open is balanced on; one lying in a floor is not', () => {
  const beam = { kind: 'bar', a: [-2, 2, 0], b: [2, 2, 0], r: 0.1 }, solid = [0, 2, 0, 4, 0.2, 0.2];
  const h = scene([GROUND, solid], [beam], [0, 2.1, 0.15]);
  assert.ok(h.climb.balance(RIGHT));
  assert.ok(h.vel.x === CLIMB.BEAM_SPEED && h.vel.z < 0, 'along it, drawn to the middle');
  assert.ok(!h.climb.balance(V(0, 0, 1)), 'sideways steps off');
  assert.ok(h.climb.swingUnder() && h.climb.held.kind === 'pipe');
  assert.ok(!scene([GROUND, solid, [0, 2, 0, 8, 0.2, 8]], [beam], [0, 2.1, 0]).climb.balance(RIGHT));
});

test('crouch at an edge climbs down to hang from it', () => {
  const h = scene([GROUND, [0, 2, 0, 6, 4, 4]], [], [0, 4, -1.7]);
  assert.ok(h.climb.dropDown(FWD)); run(h, 1, NONE);
  assert.ok(Math.abs(h.pos.y - 2.1) < 0.02 && h.pos.z < -2.3, `${h.pos.y} ${h.pos.z}`);
  assert.ok(!scene([GROUND, [0, 0.5, 0, 6, 1, 4]], [], [0, 1, -1.7]).climb.dropDown(FWD), 'not off a low step');
});

test('running at a low wall vaults it and keeps the speed; a deep or tall one is not vaulted', () => {
  const at = (box, sp = 6) => scene([GROUND, box], [], [0, 0, 0]).climb.vault(FWD, sp);
  const v = at([0, 0.5, -1.2, 4, 1, 0.5]);
  assert.ok(v && v.to.z < -1.8 && Math.abs(v.to.y) < 0.1 && v.exit.length() === 6);
  assert.ok(mantlePath(v, 0.5).y >= 1, 'over the top');
  assert.equal(at([0, 0.5, -1.2, 4, 1, 0.5], 2), null, 'not at a walk');
  assert.equal(at([0, 0.5, -2.5, 4, 1, 3]), null, 'too deep');
  assert.equal(at([0, 0.8, -1.2, 4, 1.6, 0.5]), null, 'too tall');
});

test('a collider nobody owns (drone-only fittings) is no handhold', () => {
  const h = scene([GROUND], [], [0, 1.1, 0]);
  phys.world.createCollider(R.ColliderDesc.cuboid(3, 1.5, 0.5).setTranslation(0, 1.5, -1).setCollisionGroups(GROUPS.static)); phys.world.step();
  assert.ok(!h.climb.tryGrab(DT, FWD));
});

test('a street post that leans is followed up its own line', () => {
  const h = scene([GROUND], [{ kind: 'pole', a: [0, 0, 0], b: [0.6, 9, 0], r: 0.17 }], [0.1, 0.3, 0.6]);
  assert.ok(h.climb.tryGrab(DT, FWD));
  run(h, 0.3, NONE);
  for (let i = 0; i < 180; i++) h.climb.step(DT, {}, FWD);
  assert.ok(h.pos.y > 3, `${h.pos.y}`);
  const x = 0.6 * (h.pos.y + 1.2) / 9;
  assert.ok(Math.abs(Math.hypot(h.pos.x - x, h.pos.z) - (0.17 + 0.37)) < 0.02, 'the same way off the post all the way');
});

test('the body keeps facing the wall while climbing up, and shimmying counts the hands along', () => {
  const h = scene([GROUND, WALL], [], [0, 1.1, 0]);
  h.climb.tryGrab(DT, FWD); run(h, 0.3, NONE); run(h, 0.5, RIGHT);
  assert.ok(h.climb.held.dist > 0.3);
  h.climb.step(DT, { jump: true }, NONE);
  assert.equal(h.climb.facing, 0);
  h.mantle = null;
  assert.equal(h.climb.facing, null);
});

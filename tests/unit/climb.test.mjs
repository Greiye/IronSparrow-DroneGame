// Climbing (src/game/climb.js) against a real Rapier world, driven by a stand-in for the Human.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { initPhysics, createWorld, phys, R, own, GROUPS, groups, GROUP } from '../../src/core/physics.js';
import { CLIMB, climbStep, jumpToPole, climbPath } from '../../src/game/climb.js';
import { CLIPS } from '../../src/game/climbClips.js';
import { sampleClip, applyClip, plantHands, handTargets, CLIP_POSES } from '../../src/game/climbPose.js';
import { freshStamina } from '../../src/game/stamina.js';
import { TURN, freshTurn, turnFeet } from '../../src/game/turnFeet.js';

await initPhysics();
const DT = 1 / 60;
const STANCES = { stand: { center: 0.9, half: 0.55 }, crouch: { center: 0.62, half: 0.28 } };

function box(x, y, z, sx, sy, sz, type = 'building') {
  return own(phys.world.createCollider(R.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setTranslation(x, y, z).setCollisionGroups(GROUPS.static)), type, null);
}
// A figure facing -z at (x, y, z); walls go at negative z.
function rig(build, at = [0, 0, 0]) {
  createWorld();
  box(0, -0.5, 0, 60, 1, 60, 'ground');
  build();
  const body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(at[0], at[1] + 0.9, at[2]));
  phys.world.createCollider(R.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(groups(GROUP.BOT, 0xffff)), body);
  phys.world.step(phys.events);
  return {
    body, pos: new THREE.Vector3(...at), vel: new THREE.Vector3(), vy: 0, grounded: true, stance: 'stand', stances: STANCES, slideT: 0,
    st: freshStamina(10), armsHurt: 0, swimNow: false, hold: null, holdCd: 0, game: {}, vma: { dip: { kick() {} } },
    get S() { return STANCES[this.stance]; }, setStance(s) { this.stance = s; }, flatForward: new THREE.Vector3(0, 0, -1),
  };
}
const idle = { moveX: 0, moveY: 0, jump: false, crouchPressed: false };
const V = (x, z) => new THREE.Vector3(x, 0, z).multiplyScalar(4);
const FWD = V(0, -1), NONE = V(0, 0);
const run = (h, secs, inp = idle, wish = NONE) => { for (let t = 0; t < secs; t += DT) { climbStep(h, DT, { ...idle, ...inp }, wish, true); phys.world.step(phys.events); } };
const tap = (h, inp, wish = NONE) => climbStep(h, DT, { ...idle, ...inp }, wish, true);
// In the air by a wall top at height H, hands level with it.
function hanging(H = 3.2, build = () => {}) {
  const h = rig(() => { box(0, H / 2, -3, 6, H, 4); build(); }, [0, H - CLIMB.HANG, -0.5]);
  h.grounded = false;
  assert.ok(climbStep(h, DT, idle, FWD, true), 'catches the ledge');
  run(h, 0.3);
  assert.equal(h.hold.state, 'hang');
  return h;
}

test('a ledge at hand height is caught in the air with the stick toward it, and only then', () => {
  const h = hanging();
  assert.ok(Math.abs(h.pos.y - (3.2 - CLIMB.HANG)) < 0.02, `hangs under the edge (${h.pos.y})`);
  assert.ok(Math.abs(h.pos.z - (-1 + CLIMB.DIST)) < 0.02);
  const up = () => { const k = rig(() => box(0, 1.6, -3, 6, 3.2, 4), [0, 1.2, -0.5]); k.grounded = false; return k; };
  let k = up(); assert.equal(climbStep(k, DT, idle, NONE, true), false, 'no stick, no grab');
  k = up(); k.vy = 4; assert.equal(climbStep(k, DT, idle, FWD, true), false, 'still shooting upward');
  k = up(); k.armsHurt = 2; assert.equal(climbStep(k, DT, idle, FWD, true), false, 'two broken arms');
  k = up(); k.st.winded = true; assert.equal(climbStep(k, DT, idle, FWD, true), false, 'winded');
});

test('drone-only fittings and ledges with no room to dangle are left alone', () => {
  const mast = rig(() => { phys.world.createCollider(R.ColliderDesc.cuboid(1, 1.6, 1).setTranslation(0, 1.6, -2).setCollisionGroups(GROUPS.static)); }, [0, 1.2, -0.5]);
  mast.grounded = false;
  assert.equal(climbStep(mast, DT, idle, FWD, true), false, 'an untagged collider is not a handhold');
  const low = rig(() => { box(0, 1.6, -3, 6, 3.2, 4); box(0, 0.6, 0, 6, 1.2, 1.9); }, [0, 1.2, -0.5]);
  low.grounded = false;
  assert.equal(climbStep(low, DT, idle, FWD, true), false, 'the feet are on something');
});

test('jump climbs up and stands on top', () => {
  const h = hanging();
  tap(h, { jump: true });
  assert.equal(h.hold.state, 'climb');
  run(h, CLIMB.CLIMB_T + 0.05);
  assert.equal(h.hold, null);
  assert.ok(Math.abs(h.pos.y - 3.22) < 0.03 && h.pos.z < -1.2 && h.grounded, `${h.pos.toArray()}`);
});

test('no climbing up into a wall; a low gap is entered crouched', () => {
  const wall = hanging(3.2, () => box(0, 5.2, -3.1, 6, 4, 4));
  tap(wall, { jump: true });
  assert.equal(wall.hold.state, 'hang');
  const gap = hanging(3.2, () => box(0, 5.7, -3, 6, 2, 4)); // 1.5 m of room
  tap(gap, { jump: true });
  run(gap, CLIMB.CLIMB_T + 0.05);
  assert.equal(gap.hold, null);
  assert.equal(gap.stance, 'crouch');
});

test('a parapet with the roof a step down behind it can be climbed over', () => {
  const h = rig(() => { box(0, 1.2, -3, 6, 2.4, 4); box(0, 1.6, -1.1, 6, 3.2, 0.2); }, [0, 1.2, -0.5]);
  h.grounded = false;
  climbStep(h, DT, idle, FWD, true); run(h, 0.3);
  tap(h, { jump: true });
  assert.equal(h.hold.state, 'climb');
});

test('shimmy follows the edge and stops at its end', () => {
  const h = hanging();
  run(h, 1, {}, V(1, 0));
  assert.ok(Math.abs(h.pos.x - CLIMB.SHIMMY) < 0.1, `${h.pos.x}`);
  run(h, 5, {}, V(1, 0));
  assert.ok(h.pos.x > 2.5 && h.pos.x < 3, `stops short of the corner (${h.pos.x})`);
  assert.equal(h.hold.state, 'hang');
});

test('leaps: up to a higher ledge, across a gap, not beyond reach', () => {
  const up = rig(() => { box(0, 4, -3.15, 6, 8, 4); for (const y of [3.2, 4.6]) box(0, y - 0.15, -1.1, 6, 0.3, 0.2); }, [0, 1.2, -0.5]); // a facade with two courses
  up.grounded = false; climbStep(up, DT, idle, FWD, true); run(up, 0.3);
  tap(up, { jump: true });
  assert.equal(up.hold.state, 'leap');
  run(up, 0.6); assert.ok(up.hold.state === 'hang' && Math.abs(up.hold.edge.y - 4.6) < 0.01, `${up.hold.edge.y}`);
  const gap = (w) => { const h = rig(() => { box(-1, 1.6, -3, 2, 3.2, 4); box(1 + w, 1.6, -3, 2, 3.2, 4); }, [-0.4, 1.2, -0.5]); h.grounded = false; climbStep(h, DT, idle, FWD, true); run(h, 0.3); tap(h, { jump: true }, V(1, 0)); return h; };
  const near = gap(0.6); assert.equal(near.hold.state, 'leap');
  run(near, 0.6); assert.ok(near.pos.x > 0.7 && near.hold.state === 'hang', `${near.pos.x}`);
  assert.equal(gap(2).hold.state, 'hang', 'too far');
});

test('push off, let go, and hands that slip when winded', () => {
  const off = hanging(); tap(off, { jump: true }, V(0, 1));
  assert.equal(off.hold, null); assert.ok(off.vel.z > 3 && off.vy > 3);
  const drop = hanging(); tap(drop, { crouchPressed: true });
  assert.equal(drop.hold, null); assert.equal(drop.vy, 0);
  assert.equal(climbStep(drop, DT, idle, FWD, true), false, 'does not catch the same ledge at once');
  const slip = hanging(); slip.st.winded = true; tap(slip, {});
  assert.equal(slip.hold, null);
  const flying = hanging(); climbStep(flying, DT, idle, NONE, false);
  assert.equal(flying.hold, null, 'taking the Sparrow lets go');
});

test('the wall coming down drops you', () => {
  let c; const h = rig(() => { c = box(0, 1.6, -3, 6, 3.2, 4); }, [0, 1.2, -0.5]);
  h.grounded = false; climbStep(h, DT, idle, FWD, true); run(h, 0.3);
  phys.world.removeCollider(c, true); phys.world.step(phys.events);
  tap(h, {});
  assert.equal(h.hold, null);
});

test('crouch at an edge lowers you to hang; not when running, not over a small step', () => {
  const at = (H, z = -1.35) => { const h = rig(() => box(0, H / 2, -3, 6, H, 4), [0, H, z]); h.flatForward = new THREE.Vector3(0, 0, 1); return h; };
  const h = at(3.2); assert.ok(tap(h, { crouchPressed: true }, V(0, 1)));
  assert.equal(h.hold.state, 'lower');
  run(h, CLIMB.LOWER_T + 0.05);
  assert.equal(h.hold.state, 'hang'); assert.ok(Math.abs(h.pos.y - 1.2) < 0.02);
  const fast = at(3.2); fast.vel.z = 9; assert.equal(tap(fast, { crouchPressed: true }, V(0, 1)), false);
  assert.equal(tap(at(1.5), { crouchPressed: true }, V(0, 1)), false);
  assert.equal(tap(at(3.2, -3), { crouchPressed: true }, V(0, 1)), false, 'the edge is too far');
});

test('lamp posts: jump on, climb, stop at the top, slide down, leap off; fallen ones are ignored', () => {
  const post = (rot) => rig(() => own(phys.world.createCollider(R.ColliderDesc.cylinder(2.5, 0.14).setTranslation(0, 2.5, -0.6).setRotation(rot || { x: 0, y: 0, z: 0, w: 1 }).setCollisionGroups(GROUPS.static)), 'pole', null));
  const h = post(); assert.ok(jumpToPole(h, FWD)); assert.equal(h.hold.kind, 'pole');
  run(h, 1, { moveY: 1 }, FWD); assert.ok(h.pos.y > 1.6, `${h.pos.y}`);
  run(h, 5, { moveY: 1 }, FWD); assert.ok(h.pos.y <= 3.31);
  tap(h, { crouchPressed: true }); run(h, 1.5);
  assert.equal(h.hold, null); assert.ok(h.pos.y < 0.1, `back down (${h.pos.y})`);
  const l = post(); jumpToPole(l, FWD); run(l, 0.5, { moveY: 1 }, FWD); tap(l, { jump: true }, V(1, 0));
  assert.equal(l.hold, null); assert.ok(l.vel.x > 3 && l.vy > 3);
  const a = Math.PI / 4; assert.equal(jumpToPole(post({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) }), FWD), false);
});

test('climb path: up first, then over', () => {
  const a = new THREE.Vector3(0, 0, 0), b = new THREE.Vector3(0, 2, -1), m = climbPath(a, b, 0.4);
  assert.ok(m.y > 1.2 && m.z > -0.01);
  assert.deepEqual(climbPath(a, b, 1).toArray(), b.toArray());
});

function figure() {
  const g = (p, par) => { const o = new THREE.Group(); o.position.set(...p); par?.add(o); return o; };
  const root = g([0, 0, 0]), pelvis = g([0, 0.98, 0], root), chest = g([0, 0.196, 0], pelvis), head = g([0, 0.47, 0], chest), arms = [], legs = [];
  for (const side of [1, -1]) {
    const sh = g([side * 0.167, 0.392, 0], chest), hip = g([side * 0.098, -0.02, 0], pelvis);
    arms.push({ side, sh, el: g([0, -0.31, 0], sh) }); legs.push({ side, hip, kn: g([0, -0.43, 0], hip) });
  }
  return { root, pelvis, chest, head, arms, legs };
}

test('every clip gives finite unit joints and hinges that bend the right way', () => {
  for (const [name, C] of Object.entries(CLIPS)) for (let p = 0; p <= 1; p += 0.05) {
    const r = sampleClip(name, p);
    for (const q of [3, 7, 11, 15, 20, 25, 30]) assert.ok(Math.abs(Math.hypot(r[q], r[q + 1], r[q + 2], r[q + 3]) - 1) < 1e-6, name);
    assert.ok(r[19] >= 0 && r[29] >= 0 && r[24] <= 0 && r[34] <= 0, `${name} elbows and knees`);
    assert.equal(C.rows[0].length, 35);
  }
  for (const pose of Object.keys(CLIP_POSES)) { const h = figure(); applyClip(h, { pose, poseK: 1, clipP: 0.5 }); assert.ok(Math.abs(h.legs[0].hip.quaternion.x) + Math.abs(h.arms[0].sh.quaternion.x) > 0.02, pose); }
});

test('the palms land on the edge while hanging and shimmying', () => {
  const h = figure(), H = { kind: 'ledge', state: 'hang', t: 0, edge: new THREE.Vector3(0, 3.2, -1), n: new THREE.Vector3(0, 0, 1), dist: 0 };
  for (const dist of [0, 0.1, 0.2, 0.3]) {
    H.dist = dist;
    applyClip(h, { pose: 'ledgeHang', poseK: 1, clipP: 0.3 });
    h.root.position.set(0, 1.3, -0.6);
    const T = handTargets(H, 1.3, {}); plantHands(h, T.p, T.k); h.root.updateMatrixWorld(true);
    for (const a of h.arms) {
      const palm = a.el.localToWorld(new THREE.Vector3(0, -0.36, 0)), to = T.p[a.side < 0 ? 0 : 1];
      assert.ok(palm.distanceTo(to) < 0.03, `dist ${dist} side ${a.side}: off by ${palm.distanceTo(to).toFixed(3)}`);
      assert.ok(a.el.rotation.x > 0, 'elbow bends forward');
    }
  }
});

test('turning on the spot: feet stay, then step round; they line up at once when walking', () => {
  const s = freshTurn(); turnFeet(s, DT, 0, true);
  turnFeet(s, DT, 0.6, true); assert.ok(Math.abs(s.twist + 0.6) < 1e-9); assert.equal(s.step, 0);
  turnFeet(s, DT, 1, true); let stepped = false;
  for (let i = 0; i < 30; i++) { turnFeet(s, DT, 1, true); stepped ||= s.step > 0; }
  assert.ok(stepped && Math.abs(s.twist) < 0.01);
  turnFeet(s, DT, 1.5, true); for (let i = 0; i < 30; i++) turnFeet(s, DT, 1.5, false);
  assert.ok(Math.abs(s.twist) < 0.01);
  turnFeet(s, DT, 1.5 + 2 * Math.PI, true); assert.ok(Math.abs(s.twist) < 0.02, 'wraps');
  turnFeet(s, DT, 4.4, true); assert.ok(Math.abs(s.twist) <= TURN.MAX * 1.15 + 1e-9);
});

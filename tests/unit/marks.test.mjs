import { test } from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { openMarks, openFloor, fillPlan, fillCounts, doorLamp } from '../../src/world/grid/marks.js';
import { floorLevels } from '../../src/world/furnish.js';
import { loadPool } from '../../src/world/grid/pool.node.js';
import { wardFor, wardSpan, WARD_MARGIN } from '../../src/world/grid/ward.js';
import { rng } from '../../src/world/grid/rng.js';

const POOL = loadPool(), BY_ID = new Map(POOL.map((p) => [p.id, p]));
const box = (x, y, z, w, h, d) => ({ x, y, z, w, h, d, yaw: 0, pitch: 0 });
// A 4 x 4 m room with a wall down x = 0.
const ROOM = [box(0, -0.1, 0, 4, 0.2, 4), box(0, 3.1, 0, 4, 0.2, 4), box(0, 1.5, 0, 0.2, 3, 4), box(-2, 1.5, 0, 0.2, 3, 4), box(2, 1.5, 0, 0.2, 3, 4)];
const sites = (seed, size) => wardFor(seed, size, { prefabs: POOL, layout: 'angled' }).buildings.filter((b) => b.style === 'prefab').map((b) => ({ ...b, markers: BY_ID.get(b.prefab).markers }));
const bounds = (size) => wardSpan(size) / 2 - WARD_MARGIN;

test('a mark in a wall or on a chest moves to open floor beside it', () => {
  const [a, b] = openMarks([{ kind: 'loot', x: 0.1, y: 0.5, z: 0 }, { kind: 'loot', x: 0.1, y: 0.5, z: 0 }], ROOM, [0]);
  for (const m of [a, b]) { assert.equal(m.y, 0); assert.ok(openFloor(ROOM, m.x, m.z, 0)); }
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.8, 'two marks never share a spot');
});

test('marks with no floor in reach, and other kinds, stay where they are', () => {
  const marks = [{ kind: 'loot', x: 30, y: 0, z: 0 }, { kind: 'iron-host', x: 0, y: 0, z: 0 }];
  assert.deepEqual(openMarks(marks, ROOM, [0]), marks);
});

test('every building file has a prize, loot and a lamp by its door, each on open floor you can walk to', () => {
  const C = 0.25;
  for (const p of POOL) {
    const levels = floorLevels(p.boxes), marks = p.markers.filter((m) => m.kind === 'loot' || m.kind === 'objective');
    assert.equal(marks.filter((m) => m.kind === 'objective').length, 1, p.id);
    assert.ok(marks.length > 1, `${p.id} has loot`);
    assert.ok(doorLamp(p), `${p.id} has a wall for its lamp`);
    for (const m of marks) {
      assert.ok(levels.includes(m.y) && openFloor(p.boxes, m.x, m.z, m.y), `${p.id}: ${m.kind} at ${m.x}, ${m.y}, ${m.z}`);
      // Not a sealed pocket: at least 2 square metres of standing room around it.
      const seen = new Set(['0,0']), q = [[0, 0]];
      for (let h = 0; h < q.length && q.length < 200; h++) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const i = q[h][0] + a, j = q[h][1] + b, k = `${i},${j}`;
        if (!seen.has(k) && openFloor(p.boxes, m.x + i * C, m.z + j * C, m.y)) { seen.add(k); q.push([i, j]); }
      }
      assert.ok(q.length * C * C >= 2, `${p.id}: ${m.kind} in a pocket of ${q.length * C * C} m2`);
    }
  }
});

test('small wards get 6 strongboxes and 20 piles, medium 10 and 33', () => {
  assert.deepEqual(fillCounts(bounds('small')), { prizes: 6, loot: 20 });
  assert.deepEqual(fillCounts(bounds('medium')), { prizes: 10, loot: 33 });
});

test('a ward deals its loot the same way for every peer, spread out, never two kinds in one building', () => {
  for (const size of ['small', 'medium']) for (let seed = 1; seed <= 5; seed++) {
    const S = sites(seed, size), deal = () => fillPlan(S, { bounds: bounds(size), r: rng(seed) }), a = deal(), want = fillCounts(bounds(size));
    assert.deepEqual(a, deal());
    assert.equal(a.loot.length, want.loot, `${size} ${seed}`);
    assert.ok(a.prizes.length >= want.prizes - 2, `${size} ${seed}: ${a.prizes.length} strongboxes`);
    for (const [i, p] of a.prizes.entries()) {
      for (const o of a.prizes.slice(i + 1)) assert.ok(Math.hypot(p.b.cx - o.b.cx, p.b.cz - o.b.cz) >= 60);
      assert.ok(!a.loot.some((l) => l.b === p.b));
    }
  }
});

test('turned-down buildings stay empty', () => {
  const S = sites(1, 'small'), bad = new Set(S.filter((_, i) => i % 2)), a = fillPlan(S, { bounds: 245, r: rng(1), ok: (b) => !bad.has(b) });
  assert.ok(![...a.prizes, ...a.loot].some((e) => bad.has(e.b)));
});

test('the operator can walk, step and jump to every strongbox and pile from the street, up the stairs', async () => {
  await R.init();
  for (const p of POOL) {
    const w = new R.World({ x: 0, y: -9.81, z: 0 });
    w.createCollider(R.ColliderDesc.cuboid(30, 0.5, 30).setTranslation(0, -0.5, 0));
    for (const q of p.boxes) w.createCollider(R.ColliderDesc.cuboid(q.w / 2, q.h / 2, q.d / 2).setTranslation(q.x, q.y, q.z).setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(q.pitch, q.yaw, 0, 'YXZ'))));
    // The operator's capsule and controller (src/game/human.js).
    const FEET = 0.85, body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased()), col = w.createCollider(R.ColliderDesc.capsule(0.55, 0.3), body), ctl = w.createCharacterController(0.05);
    ctl.enableAutostep(0.5, 0.2, false); ctl.enableSnapToGround(0.5); ctl.setMaxSlopeClimbAngle(52 * Math.PI / 180); w.step();
    const move = (a, x, y, z) => { col.setTranslation(a); ctl.computeColliderMovement(col, { x, y, z }, R.QueryFilterFlags.EXCLUDE_KINEMATIC); const m = ctl.computedMovement(); return { x: a.x + m.x, y: a.y + m.y, z: a.z + m.z }; };
    const drop = (a) => { for (let i = 0; i < 40; i++) { const b = move(a, 0, -0.15, 0); if (a.y - b.y < 0.01) return b; a = b; } return a; };
    const door = p.markers.find((m) => m.kind === 'entrance'), q = [], seen = new Set(), left = new Set(p.markers.filter((m) => m.kind === 'loot' || m.kind === 'objective'));
    const add = (a) => { const k = [a.x, a.y, a.z].map((v) => Math.round(v / 0.3)).join(); if (seen.has(k) || Math.abs(a.x) > p.w / 2 + 1 || Math.abs(a.z) > p.d / 2 + 1.5) return; seen.add(k); q.push(a); for (const m of left) if (Math.abs(a.y - FEET - m.y) < 0.3 && Math.hypot(a.x - m.x, a.z - m.z) < 0.9) left.delete(m); };
    add(drop({ x: door.x, y: 1.2, z: -p.d / 2 - 1 }));
    for (let h = 0; h < q.length && left.size; h++) for (let k = 0; k < 8; k++) {
      const x = Math.cos(k * Math.PI / 4), z = Math.sin(k * Math.PI / 4);
      for (const up of [0, 0.6, 1]) { let a = up ? move(q[h], 0, up, 0) : q[h]; for (let i = 0; i < 5; i++) a = move(a, x * 0.1, up ? 0 : -0.02, z * 0.1); add(drop(a)); }
    }
    assert.deepEqual([...left].map((m) => [m.kind, m.x, m.y, m.z]), [], `${p.id}: out of reach`);
    w.free();
  }
});

/* Working power in imported buildings: reading the circuits (prefab.js) and driving them (buildingPower.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { parseBuildingFile } from '../../src/world/grid/prefab.js';
import { BuildingPower, middle, segmentHits } from '../../src/game/buildingPower.js';

const FILE = JSON.parse(readFileSync(new URL('../fixtures/cottage.building.json', import.meta.url)));
const GEN = 21, BREAKER = 26, SWITCH = 27, LAMPS = [28, 29];
// A stand-in ward: one cottage, turned, off the origin.
function ward(opts) {
  const P = parseBuildingFile(FILE), yaw = 0.7, c = Math.cos(yaw), s = Math.sin(yaw), cx = 40, cz = -12, y0 = 2, R = Math.hypot(P.w, P.d);
  const b = { i: 3, power: P.power, live: { ranges: P.fittings.live.map((row) => ({ row })) }, cx, cz, c, s, y0, ax: cx - R, bx: cx + R, az: cz - R, bz: cz + R, wrecked: false,
    toWorld: (x, z, y = 0) => new THREE.Vector3(cx + x * c + z * s, y + y0, cz - x * s + z * c) };
  const shown = {}, world = { buildings: [{ i: 0 }, b], lamps: [], relight() {}, showLive: (q, state) => { for (const { row } of q.live.ranges) shown[`${row.id} ${row.what}`] = state(row.id, row.what); } };
  const sent = [], power = new BuildingPower(world, { send: (m) => sent.push(m), ...opts });
  return { b, world, power, site: power.sites[0], shown, sent, lit: () => world.lamps.filter((l) => l.on).length };
}
const lookAt = (w, id, dist = 1.2) => { const at = w.site.at.get(id), d = w.site.run.devices.get(id), out = new THREE.Vector3(...((m) => [m.x, 0, m.z])({ x: Math.sin(d.yaw + 0.7), z: Math.cos(d.yaw + 0.7) })); const eye = at.clone().addScaledVector(out, dist); return [eye, at.clone().sub(eye).normalize()]; };

test('circuits load in the building frame, beside the lamps they drive', () => {
  const p = parseBuildingFile(FILE);
  assert.equal(p.power.devices.length, 5);
  for (const id of LAMPS) {
    const d = p.power.devices.find((q) => q.id === id), row = p.fittings.live.find((l) => l.id === id), bulb = p.fittings.parts[row.part], m = middle(d);
    assert.ok(Math.hypot(bulb.x - m.x, bulb.y - m.y, bulb.z - m.z) < 0.15, 'the device sits on its bulb');
    assert.ok(row.on && row.off && row.what === 'powered');
  }
  assert.ok(p.fittings.live.some((l) => l.id === SWITCH && l.what === 'closed' && l.off === null), 'the lever has two positions');
});

test('damaged circuit tables are cut down to what makes sense, and files without power still load', () => {
  const bad = structuredClone(FILE);
  bad.power.devices.push({ id: 21, kind: 'load', pos: { x: 0, y: 0, z: 0 } }, { id: 90, kind: 'bomb', pos: { x: 0, y: 0, z: 0 } }, { id: 91, kind: 'load', pos: { x: 'a' } }, null);
  bad.power.controls.push(null, { id: 999, cuts: [] }, { id: 26, cuts: [999] }); bad.power.nets.push(null); bad.fittings.live.push([1e6, 1, 0, 0, 0], null, [0, 'x', 0, 0, 0]);
  const p = parseBuildingFile(bad), good = parseBuildingFile(FILE);
  assert.deepEqual(p.power.devices, good.power.devices); assert.equal(p.fittings.live.length, good.fittings.live.length);
  const none = structuredClone(FILE); none.power = { devices: 'x' }; assert.equal(parseBuildingFile(none).power, undefined);
  delete none.power; assert.equal(parseBuildingFile(none).power, undefined);
});

test('the switch turns the lamps off and on, for everyone in the room', () => {
  const a = ward(), z = ward();
  assert.equal(a.lit(), 2); assert.equal(a.shown[`${LAMPS[0]} powered`], true);
  const t = a.power.near(...lookAt(a, SWITCH));
  assert.equal(t.id, SWITCH); assert.equal(t.on, true);
  a.power.use(t);
  assert.equal(a.lit(), 0); assert.equal(a.shown[`${LAMPS[0]} powered`], false); assert.equal(a.shown[`${SWITCH} closed`], false);
  a.sent.forEach((m) => z.power.onMsg(JSON.parse(JSON.stringify(m)))); assert.equal(z.lit(), 0);
  const late = ward(); late.power.restore(JSON.parse(JSON.stringify(a.power.snapshots()))); assert.equal(late.lit(), 0);
  a.power.use(a.power.near(...lookAt(a, SWITCH))); assert.equal(a.lit(), 2);
  a.power.onMsg({ t: 'pw', i: 77, id: SWITCH, s: 'off' }); a.power.onMsg({ t: 'pw', i: 3, id: 12345, s: 'off' }); assert.equal(a.lit(), 2, 'unknown buildings and devices are ignored');
});

test('a switch needs you close, facing it, with nothing between', () => {
  const a = ward(), [eye, dir] = lookAt(a, SWITCH);
  assert.equal(a.power.near(eye, dir.clone().negate()), null);
  assert.equal(a.power.near(...lookAt(a, SWITCH, 3)), null);
  assert.equal(ward({ seen: () => false }).power.near(eye, dir), null);
});

test('shooting the generator darkens the building for good; a near miss does not', () => {
  const a = ward(), at = a.site.at.get(GEN), from = at.clone().add(new THREE.Vector3(6, 1, 0));
  a.power.shot(from.clone().setY(at.y + 2), at.clone().setY(at.y + 2), 500); assert.equal(a.lit(), 2);
  a.power.shot(from, at, 60); assert.equal(a.lit(), 2, 'it takes a few hits');
  a.power.shot(from, at, 60); a.power.shot(from, at, 60);
  assert.equal(a.lit(), 0); assert.deepEqual(a.sent.map((m) => m.s), ['dead']);
  const t = a.power.near(at.clone().add(new THREE.Vector3(1, 0, 0)), new THREE.Vector3(-1, 0, 0));
  assert.notEqual(t?.id, GEN, 'a dead generator cannot be restarted');
});

test('one lamp shot out leaves the other lit; a blast takes what it reaches; a collapse takes everything', () => {
  const a = ward(), l = a.site.at.get(LAMPS[0]), d = lookAt(a, LAMPS[0]);
  a.power.shot(d[0], l, 30); assert.equal(a.lit(), 1);
  const b = ward(); b.power.blast(b.site.at.get(GEN), 5, 200); assert.equal(b.lit(), 0);
  const c = ward(); c.b.wrecked = true; c.power.wreck(3); assert.equal(c.lit(), 0); assert.ok(Object.values(c.shown).every((v) => !v));
});

test('segmentHits: a box test in the device frame', () => {
  const d = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, mount: 'floor', size: [1, 1, 1] };
  assert.ok(segmentHits(d, { x: 5, y: 0.5, z: 0 }, { x: 0.5, y: 0.5, z: 0 }));
  assert.ok(!segmentHits(d, { x: 5, y: 0.5, z: 0 }, { x: 0.7, y: 0.5, z: 0 }), 'stopped short');
  assert.ok(!segmentHits(d, { x: 5, y: 1.2, z: 0 }, { x: -5, y: 1.2, z: 0 }), 'over the top');
});

const HUT = JSON.parse(readFileSync(new URL('../fixtures/gate-hut.building.json', import.meta.url))), SHUTTER = 30, HUT_GEN = 31, HUT_SWITCH = 32;
function hut() {
  const P = parseBuildingFile(HUT), door = { id: SHUTTER, at: null, free: true, set(k) { this.at = k; }, clear() { return this.free; } };
  const b = { i: 1, power: P.power, live: null, doors: [door], cx: 0, cz: 0, c: 1, s: 0, y0: 0, ax: -4, bx: 4, az: -4, bz: 4, wrecked: false, toWorld: (x, z, y = 0) => new THREE.Vector3(x, y, z) };
  const power = new BuildingPower({ buildings: [b], lamps: [], relight() {}, showLive() {} });
  return { P, b, door, power, site: power.sites[0], run: (s) => { for (let t = 0; t < s; t += 0.05) power.update(0.05); } };
}

test('a shutter comes with its panel, up while it has power', () => {
  const { P, door } = hut();
  assert.equal(P.fittings.live.filter((l) => l.what === 'panel' && l.id === SHUTTER).length, 9, 'nine slats');
  assert.equal(P.power.devices.find((d) => d.id === SHUTTER).door, true);
  assert.equal(door.at, 1);
});

test('a shutter rolls down when the power goes and up when it returns, but never onto someone', () => {
  const { door, power, site, run } = hut(), flip = () => power.use({ site, id: HUT_SWITCH });
  flip(); run(0.5); assert.ok(door.at > 0.3 && door.at < 0.8, `part way: ${door.at}`);
  run(1); assert.equal(door.at, 0); assert.equal(site.moving, false, 'at rest it costs nothing');
  flip(); run(1.5); assert.equal(door.at, 1);
  door.free = false; flip(); run(3); assert.ok(door.at > 0.9, 'held up by whoever stands there');
  door.free = true; run(1.5); assert.equal(door.at, 0);
});

test('a shut shutter can be shot through and then stays open; an open one is not in the way of shots', () => {
  const { door, power, site, run } = hut(), at = site.at.get(SHUTTER), from = at.clone().add(new THREE.Vector3(0, 0, -5)), far = at.clone().add(new THREE.Vector3(0, 0, 3));
  for (let i = 0; i < 20; i++) power.shot(from, far, 100);
  assert.equal(site.run.dead.has(SHUTTER), false);
  power.kill(site, HUT_GEN); run(1.5); assert.equal(door.at, 0, 'a dead generator shuts it');
  assert.equal(power.near(at.clone().add(new THREE.Vector3(0, 0.3, -1.5)), new THREE.Vector3(0, -0.2, 1).normalize()).kind, 'door');
  for (let i = 0; i < 3; i++) power.shot(from, at, 100);
  run(1.5); assert.equal(site.run.dead.has(SHUTTER), true); assert.equal(door.at, 1);
});

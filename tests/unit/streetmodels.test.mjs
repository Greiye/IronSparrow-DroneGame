import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import STREET from '../../src/assets/streetModels.js';
import { CAR_NAMES, PILE_CARS, streetGeo, streetSize } from '../../src/game/models.js';

const rng = (s) => () => { s = (s * 16807 + 11) % 2147483647; return s / 2147483647; };

test('every street model decodes, stands on the ground and matches its stated size', () => {
  for (const name of Object.keys(STREET)) {
    const g = streetGeo(name), n = g.attributes.position.count, [w, h, d] = streetSize(name);
    assert.equal(n, STREET[name].tris * 3, name);
    for (const a of ['normal', 'color', 'uv']) assert.equal(g.attributes[a].count, n, `${name} ${a}`); // the metal mesh merges with these
    g.computeBoundingBox();
    const s = g.boundingBox.getSize(new THREE.Vector3());
    assert.ok(Math.abs(s.x - w) < 0.01 && Math.abs(s.y - h) < 0.01 && Math.abs(s.z - d) < 0.01, `${name} ${s.toArray()}`);
    assert.ok(Math.abs(g.boundingBox.min.y) < 0.01, `${name} stands at ${g.boundingBox.min.y}`);
    assert.ok(g.attributes.color.array.every(Number.isFinite), name);
  }
});

test('cars fit the wreck collider and stay light', () => {
  for (const name of [...CAR_NAMES, ...PILE_CARS]) {
    const [w, , d] = streetSize(name);
    assert.ok(w < 2 && d < 4.4, `${name} ${w} x ${d}`); // collider: 1.9 x 4.3
    assert.ok(STREET[name].tris < 1000, name);
  }
  for (const name of PILE_CARS) assert.ok(STREET[name].tris < 450, `${name}: a ward holds hundreds`);
});

test('a wreck takes its paint, and rusts the same way for the same seed', () => {
  const red = new THREE.Color('#8a3020'), of = (seed, paint = red) => [...streetGeo('sedan', { paint, r: rng(seed) }).attributes.color.array];
  assert.deepEqual(of(5), of(5));
  assert.notDeepEqual(of(5), of(6));
  assert.notDeepEqual(of(5), of(5, new THREE.Color('#204080')));
});

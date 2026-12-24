import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCharacter } from '@greiye/character-designer';
import { registry } from '../../src/game/profile.js';
import { buildHumanoid } from '../../src/game/humanoid.js';
import { FALCONER_JOINTS } from '../../src/game/falconer.js';

const make = (parts = {}, tints = {}) => { const c = createCharacter(registry); return { ...c, parts: { ...c.parts, ...parts }, tints: { ...c.tints, ...tints } }; };
const colors = (fig) => { const s = new Set(); fig.root.traverse((m) => { if (m.isMesh) s.add('#' + m.material.color.getHexString()); }); return s; };
const meshes = (o) => { let n = 0; o.traverse((m) => { if (m.isMesh) n++; }); return n; };

test('a character replaces Kori with the same rig', () => {
  const f = buildHumanoid('kori', { character: make() });
  assert.equal(f.falconer, true);
  assert.ok(!f.kori);
  for (const k of ['pelvis', 'chest', 'head']) assert.deepEqual(f[k].position.toArray(), FALCONER_JOINTS[k]);
  assert.equal(f.arms.length, 2); assert.equal(f.legs.length, 2);
  assert.equal(f.hand, f.arms[0].el);
  assert.equal(typeof f.setExpression, 'function');
});

test('the character colours and parts show on the figure', () => {
  const f = buildHumanoid('kori', { character: make({ hair: 'hair.spiky' }, { skin: '#8d5524', hair: '#ff00ff', outfitPrimary: '#00aa44' }) });
  const c = colors(f);
  for (const hex of ['#8d5524', '#ff00ff', '#00aa44']) assert.ok(c.has(hex), `${hex} worn`);
  // A hat and glasses add meshes to the head.
  const bare = buildHumanoid('kori', { character: make({ hat: null, glasses: null }) });
  const dressed = buildHumanoid('kori', { character: make({ hat: 'hat.wizard', glasses: 'glasses.shades' }) });
  assert.ok(meshes(dressed.head) > meshes(bare.head));
});

test('the head is the maker head only (no chibi torso), sized to the body', () => {
  const f = buildHumanoid('kori', { character: make() });
  f.root.updateMatrixWorld(true);
  const holder = f.head.children.find((c) => c.isGroup);
  const box = new THREE.Box3().setFromObject(holder);
  assert.ok(box.min.y > 1.55, `head bottom ${box.min.y.toFixed(2)}`);
  assert.ok(box.max.y < 2.05, `head top ${box.max.y.toFixed(2)}`);
  assert.ok(box.max.x - box.min.x < 0.4, 'head width');
  const skin = []; holder.traverse((m) => { if (m.isMesh && m.material.color?.getHexString() === make().tints.skin.slice(1)) skin.push(m); });
  assert.ok(skin.length >= 2, 'skin head and ears kept');
});

test('body type and outfit change the build', () => {
  const width = (c) => { const f = buildHumanoid('kori', { character: c }); f.root.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(f.chest.children.find((m) => m.isMesh)); return b.max.x - b.min.x; };
  assert.ok(width(make({ body: 'body.broad' })) > width(make({ body: 'body.slim' })));
  for (const o of ['outfit.tee', 'outfit.jacket', 'outfit.robe', 'outfit.armor']) assert.ok(meshes(buildHumanoid('kori', { character: make({ outfit: o }) }).root) > 5, o);
});

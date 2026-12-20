import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPON_VOICES } from '../../src/core/audio.js';
import { HUMAN_WEAPONS } from '../../src/game/weapons.js';

test('every firing weapon has its own voice, and the Host has its own family', () => {
  const firing = Object.entries(HUMAN_WEAPONS).filter(([, w]) => !w.gadget && !w.tool).map(([id]) => id);
  for (const id of firing) assert.ok(WEAPON_VOICES[id], `no voice for ${id}`);
  for (const id of ['rifle', 'gunner', 'marksman', 'breacher', 'crossbow']) assert.ok(WEAPON_VOICES[id], `no voice for merc ${id}`);
  for (const id of ['host-gun', 'host-mg', 'host-rail', 'host-rocket', 'host-bolt']) assert.ok(WEAPON_VOICES[id], id);
  // The three Falconer crossbows no longer share one sound.
  const src = (id) => WEAPON_VOICES[id].play.toString();
  assert.notEqual(src('rifle'), src('pistol'));
  assert.notEqual(src('rifle'), src('shotgun'));
});

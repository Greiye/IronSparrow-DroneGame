import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Familiarity, FAM, FAMILY, xpFor, shotXp } from '../../src/game/familiarity.js';
import { HUMAN_WEAPONS } from '../../src/game/weapons.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('new hands are worse, half is as made, mastered is better; bolts never gain damage', () => {
  const f = new Familiarity();
  near(f.sway('rifle'), 2); near(f.time('rifle'), 1.25); near(f.damage('machete'), 1 / 1.15);
  for (const k of Object.keys(FAMILY)) { f.setLevel(k, 0.5); for (const m of ['sway', 'time', 'arc', 'damage']) assert.equal(f[m](k), 1, `${k} ${m}`); }
  f.setLevel('rifle', 1); f.setLevel('machete', 1);
  near(f.sway('rifle'), 0.5); near(f.time('rifle'), 0.8); assert.equal(f.damage('rifle'), 1); near(f.damage('machete'), 1.15);
  assert.equal(f.sway('hack'), 1, 'not a weapon to get used to');
});

test('misses teach half, and only up to the practice limit', () => {
  const f = new Familiarity();
  f.earn('pistol', 10, true); near(f.xp.pistol, 10);
  f.earn('pistol', 10, false); near(f.xp.pistol, 15);
  for (let i = 0; i < 2000; i++) f.earn('pistol', 10, false);
  near(f.level('pistol'), FAM.PRACTICE_LIMIT);
  for (let i = 0; i < 2000; i++) f.earn('pistol', 10, true);
  assert.equal(f.levelName('pistol'), 'Mastered');
});

test('a new weapon starts at half of the best in its family', () => {
  const f = new Familiarity(); f.setLevel('rifle', 0.8); f.drawn('pistol'); f.drawn('machete');
  near(f.level('pistol'), 0.4); assert.equal(f.level('machete'), 0);
  f.setLevel('pistol', 0.6); f.drawn('pistol'); near(f.level('pistol'), 0.6);
});

test('a change of weight costs up to 15 points and wears off with use', () => {
  const f = new Familiarity(); f.setWeight('rifle', 1); f.setLevel('rifle', 0.8);
  f.setWeight('rifle', 1.2); near(f.level('rifle'), 0.7);
  f.setWeight('rifle', 2); near(f.level('rifle'), 0.65);
  f.setWeight('rifle', 1.2); for (let i = 0; i < 60; i++) f.earn('rifle', 10, true);
  assert.ok(f.lostToWeight('rifle') < 0.001);
});

test('it survives a save, and a broken save is ignored', () => {
  const f = new Familiarity(); f.setWeight('rifle', 1.2); f.earn('rifle', 500, true);
  const g = new Familiarity(JSON.parse(JSON.stringify({ xp: f.xp, used: f.used })));
  near(g.level('rifle'), f.level('rifle'));
  assert.deepEqual(new Familiarity({ xp: { rifle: 'x', nope: 5, pistol: -3 }, used: 7 }).xp, {});
});

test('rates: frozen learns nothing, max masters everything without touching what was earned', () => {
  const f = new Familiarity(); f.rate = 'off'; f.earn('rifle', 10, true); assert.equal(f.level('rifle'), 0);
  f.rate = 'max'; assert.equal(f.level('rifle'), 1); f.earn('rifle', 10, true); assert.equal(f.learned('rifle'), 0);
  f.rate = 'x10'; f.earn('rifle', 10, true); near(f.xp.rifle, 100);
});

test('every weapon that shoots has a family, and a magazine teaches a fair share', () => {
  for (const [k, W] of Object.entries(HUMAN_WEAPONS)) if (W.dmg && k !== 'plasma') assert.ok(FAMILY[k], k);
  for (const k of ['rifle', 'pistol', 'shotgun']) { const m = shotXp(HUMAN_WEAPONS[k]) * HUMAN_WEAPONS[k].mag; assert.ok(m >= 40 && m <= 100, `${k} ${m}`); }
  near(xpFor(1), FAM.MAX_XP);
});

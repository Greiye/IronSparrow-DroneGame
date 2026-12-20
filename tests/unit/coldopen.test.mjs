import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, CO, OBJECTIVES, STEPS, createColdOpen, stepColdOpen, skipColdOpen, isActive, pickMark, seeded, shouldPlay } from '../../src/game/coldOpen.js';

const types = (acts) => acts.map((a) => a.type);
const stagesOf = (acts) => acts.filter((a) => a.type === 'stage').map((a) => a.stage);

// Drive the cold open with a scripted player until it ends; returns every action in order.
function play(sigFor, { dt = 0.1, max = 600 } = {}) {
  const s = createColdOpen(7), all = [];
  for (let i = 0; i < max && isActive(s); i++) all.push(...stepColdOpen(s, dt, sigFor(s)));
  return { s, all };
}

test('every stage but done has an objective, numbered within STEPS', () => {
  for (const st of STAGES.filter((x) => x !== 'done')) {
    const o = OBJECTIVES[st];
    assert.ok(o, st);
    assert.ok(o.t && o.s, st);
    assert.ok(o.n >= 1 && o.n <= STEPS, st);
  }
});

// Start it and have the player launch their Sparrow, so the test sits at the top of the flight stage.
function launched(seed) {
  const s = createColdOpen(seed);
  stepColdOpen(s, 0.1, {});
  stepColdOpen(s, 0.1, { humanAlive: true, droneAlive: true });
  return s;
}

test('the first tick shows the launch stage and does not launch the drone itself', () => {
  const s = createColdOpen(1);
  const a = stepColdOpen(s, 0.016, {});
  assert.deepEqual(types(a), ['stage']);
  assert.equal(a[0].stage, 'launch');
});

test('the launch stage waits for the player, however long, then follows their Sparrow', () => {
  const s = createColdOpen(2);
  stepColdOpen(s, 0.1, {});
  for (let i = 0; i < 3000; i++) assert.deepEqual(stepColdOpen(s, 0.1, { humanAlive: true, droneAlive: false, canLaunch: true }), []);
  assert.equal(s.stage, 'launch');
  const a = stepColdOpen(s, 0.1, { humanAlive: true, droneAlive: true, canLaunch: true });
  assert.deepEqual(types(a), ['adopt', 'stage']);
  assert.equal(s.stage, 'flight');
});

test('no Sparrow to launch skips the intro', () => {
  const s = createColdOpen(2);
  stepColdOpen(s, 0.1, {});
  const a = stepColdOpen(s, 0.1, { humanAlive: true, droneAlive: false, canLaunch: false });
  assert.equal(s.ended, 'skipped');
  assert.deepEqual(a.at(-1), { type: 'end', why: 'skipped' });
});

test('a full playthrough goes through every stage in order and ends done', () => {
  const { s, all } = play((st) => ({
    humanAlive: true, droneAlive: (st.stage === 'launch' && st.stageT > 1) || st.stage === 'flight', nearMark: st.stage === 'flight' && st.stageT > 5,
    bleeding: st.stage === 'wound' && st.stageT < 2, wreckDist: st.stage === 'wreck' ? Math.max(0, 20 - st.stageT * 5) : 50,
    magFull: st.stage === 'reload' && st.stageT > 3, foes: st.stage === 'fight' && st.stageT < 4 ? 1 : 0, inSafehouse: st.stage === 'extract' && st.stageT > 2,
  }));
  assert.deepEqual(stagesOf(all), STAGES);
  assert.equal(s.ended, 'done');
  assert.deepEqual(types(all).filter((t) => t !== 'stage'), ['adopt', 'scout', 'shootDown', 'woundArm', 'salvage', 'spawnFight', 'repair', 'end']);
  assert.equal(all.at(-1).why, 'done');
});

test('the scout comes when the drone reaches the mark, and the stone CO.markedS later', () => {
  const s = launched(3), t0 = s.t;
  let scoutT = -1, downT = -1;
  for (let i = 0; i < 200 && s.stage === 'flight'; i++) {
    const a = stepColdOpen(s, 0.1, { humanAlive: true, droneAlive: true, nearMark: s.stageT >= 2 });
    if (a.some((x) => x.type === 'scout')) scoutT = s.t;
    if (a.some((x) => x.type === 'shootDown')) downT = s.t;
  }
  assert.ok(scoutT - t0 > 1.9 && scoutT - t0 < 2.3, `scout at ${scoutT - t0}`);
  assert.ok(Math.abs(downT - scoutT - CO.markedS) < 0.15, `stone ${downT - scoutT}s after the scout`);
});

test('the scout finds the drone anyway after CO.flightMax', () => {
  const s = launched(3);
  let scoutT = -1;
  for (let i = 0; i < 1000 && scoutT < 0; i++) if (stepColdOpen(s, 0.1, { humanAlive: true, droneAlive: true, nearMark: false }).some((x) => x.type === 'scout')) scoutT = s.stageT;
  assert.ok(Math.abs(scoutT - CO.flightMax) < 0.15);
});

test('a drone that crashes on its own still moves the story on, without a scripted stone', () => {
  const s = launched(3);
  const a = [];
  for (let i = 0; i < 20 && s.stage === 'flight'; i++) a.push(...stepColdOpen(s, 0.1, { humanAlive: true, droneAlive: i < 8 }));
  assert.equal(s.stage, 'downed');
  assert.ok(!a.some((x) => x.type === 'shootDown'));
});

test('stages wait for the player: no bandage, no wreck, no reload, no win', () => {
  const s = launched(3);
  const hold = { humanAlive: true, droneAlive: false, bleeding: true, wreckDist: 30, magFull: false, foes: 1, inSafehouse: false };
  for (let i = 0; i < 3000; i++) stepColdOpen(s, 0.1, hold);
  assert.equal(s.stage, 'wound');
  for (let i = 0; i < 3000; i++) stepColdOpen(s, 0.1, { ...hold, bleeding: false });
  assert.equal(s.stage, 'wreck');
  for (let i = 0; i < 3000; i++) stepColdOpen(s, 0.1, { ...hold, bleeding: false, wreckDist: CO.wreckR - 0.5 });
  assert.equal(s.stage, 'reload');
  for (let i = 0; i < 3000; i++) stepColdOpen(s, 0.1, { ...hold, bleeding: false, wreckDist: 0, magFull: true });
  assert.equal(s.stage, 'fight');
  for (let i = 0; i < 3000; i++) stepColdOpen(s, 0.1, { ...hold, bleeding: false, wreckDist: 0, magFull: true, foes: 0 });
  assert.equal(s.stage, 'extract');
});

test('the Falconer going down ends it, from any stage', () => {
  for (const at of ['flight', 'wound', 'fight']) {
    const s = createColdOpen(5);
    stepColdOpen(s, 0.1, {});
    s.stage = at;
    const a = stepColdOpen(s, 0.1, { humanAlive: false });
    assert.equal(s.stage, 'done');
    assert.equal(s.ended, 'down');
    assert.deepEqual(a.at(-1), { type: 'end', why: 'down' });
  }
});

test('skip ends it once; a finished cold open does nothing', () => {
  const s = createColdOpen(5);
  stepColdOpen(s, 0.1, {});
  const a = skipColdOpen(s);
  assert.deepEqual(a.at(-1), { type: 'end', why: 'skipped' });
  assert.equal(s.ended, 'skipped');
  assert.ok(!isActive(s));
  assert.deepEqual(skipColdOpen(s), []);
  assert.deepEqual(stepColdOpen(s, 0.1, { humanAlive: true }), []);
});

test('pickMark prefers the middle of the band', () => {
  const from = { x: 0, z: 0 };
  const c = [{ x: 20, z: 0 }, { x: 0, z: 118 }, { x: 160, z: 0 }, { x: 100, z: 0 }];
  assert.deepEqual(pickMark(c, from), { x: 0, z: 118 });
  assert.deepEqual(pickMark([{ x: 20, z: 0 }, { x: 300, z: 0 }], from), { x: 20, z: 0 }); // nothing in the band: the nearest miss
  assert.equal(pickMark([], from), null);
});

test('seeded streams repeat for a seed and differ between seeds', () => {
  const a = seeded(42), b = seeded(42), c = seeded(43);
  const xs = Array.from({ length: 5 }, a), ys = Array.from({ length: 5 }, b), zs = Array.from({ length: 5 }, c);
  assert.deepEqual(xs, ys);
  assert.notDeepEqual(xs, zs);
  for (const x of xs) assert.ok(x >= 0 && x < 1);
});

test('shouldPlay: first solo run only, unless asked to replay', () => {
  assert.equal(shouldPlay({}), true);
  assert.equal(shouldPlay({ seen: true }), false);
  assert.equal(shouldPlay({ seen: true, replay: true }), true);
  assert.equal(shouldPlay({ mp: 'host' }), false);
  assert.equal(shouldPlay({ resume: true }), false);
  assert.equal(shouldPlay({ side: 'machine' }), false);
  assert.equal(shouldPlay({ ward: 2 }), false);
});

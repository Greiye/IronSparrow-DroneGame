import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_STEPS, advance, guideFacts, stepText } from '../../src/ui/guide.js';

const game = (o = {}) => ({ controlMode: 'human', mission: { beacons: [{ prog: 0 }, { prog: 0 }], returning: false, done: false }, ...o });

test('the guide walks the first ward in order and never skips ahead', () => {
  let g = game();
  assert.equal(advance(0, g, guideFacts(g, 0)), 0, 'stands still: step 1');
  assert.equal(advance(0, g, guideFacts(g, 6)), 1, 'walked: hood up next');
  g = game({ controlMode: 'drone' });
  assert.equal(advance(1, g, guideFacts(g, 6)), 2, 'flying: scry next');
  g.mission.beacons[0].prog = 3;
  assert.equal(advance(2, g, guideFacts(g, 6)), 3);
  g.mission.returning = true;
  assert.equal(advance(3, g, guideFacts(g, 6)), 4);
  g.mission.done = true;
  assert.equal(advance(4, g, guideFacts(g, 6)), 5);
  g.traveling = true;
  assert.equal(advance(5, g, guideFacts(g, 6)), GUIDE_STEPS.length, 'through the postern: finished');
});

test('a step done early (flying before walking) is passed at once', () => {
  const g = game({ controlMode: 'drone' });
  assert.equal(advance(0, g, guideFacts(g, 10)), 2);
});

test('every step has words for each device (falling back to the keyboard text)', () => {
  for (const s of GUIDE_STEPS) for (const d of ['kbm', 'pad', 'touch']) assert.ok(stepText(s, d).length > 10, `${s.id} ${d}`);
  assert.match(stepText(GUIDE_STEPS[1], 'pad'), /View/);
  assert.match(stepText(GUIDE_STEPS[1], 'kbm'), /<kbd>T<\/kbd>/);
});

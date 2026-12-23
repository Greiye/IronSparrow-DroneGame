import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHIELD, hasShield, shieldBlocks, POD, podHit, cookOff, localHit, PLATE_BIT } from '../../src/enemies/weakpoints.js';
import { HATCH, hatchOpen, inHatch, MAST, jamAt, jamSignal } from '../../src/game/forgeworks.js';

test('one Ironclad in four bears a shield, and only Ironclads', () => {
  const ids = Array.from({ length: 40 }, (_, i) => i + 1);
  assert.equal(ids.filter((id) => hasShield('walker', id)).length, 40 / SHIELD.every);
  assert.ok(!ids.some((id) => hasShield('heavy', id)));
});

test('the shield stops frontal hits below its rim, not flank, rim or top attacks', () => {
  const me = { px: 0, py: 0, pz: 0, yaw: 0 }; // faces -z
  const shot = (x, y, z, dir) => localHit({ x, y, z }, me, dir);
  assert.ok(shieldBlocks(shot(0, 1.2, -0.3, { x: 0, z: 1 }), 0), 'from in front');
  assert.ok(!shieldBlocks(shot(0, 1.2, 0.3, { x: 0, z: -1 }), 0), 'from behind');
  assert.ok(!shieldBlocks(shot(0.3, 1.2, 0, { x: -1, z: 0 }), 0), 'from the side');
  assert.ok(!shieldBlocks(shot(0, 1.7, -0.3, { x: 0, z: 1 }), 0), 'over the rim');
  assert.ok(!shieldBlocks(shot(0, 1.2, -0.3, { x: 0, z: 0.3 }), -0.95), 'a Sparrow from above');
});

test('the rocket rack: hit from behind, high; more rockets, bigger blast', () => {
  const me = { px: 0, py: 0, pz: 0, yaw: 0 };
  assert.ok(podHit(localHit({ x: 0, y: 1.4, z: 0.3 }, me, { x: 0, z: -1 })));
  assert.ok(!podHit(localHit({ x: 0, y: 1.0, z: 0.3 }, me, { x: 0, z: -1 })), 'too low');
  assert.ok(!podHit(localHit({ x: 0, y: 1.4, z: -0.3 }, me, { x: 0, z: 1 })), 'from in front');
  assert.ok(cookOff(3).dmg > cookOff(1).dmg && cookOff(3).r > cookOff(1).r);
  assert.deepEqual(cookOff(0), { r: POD.r0, dmg: POD.base });
  assert.ok(PLATE_BIT.shield && PLATE_BIT.pod && PLATE_BIT.shield !== PLATE_BIT.pod);
});

test('hatches open for HATCH.open seconds of each cycle, staggered by shop', () => {
  for (let k = 0; k < 4; k++) {
    let open = 0;
    for (let t = 0; t < HATCH.cycle; t += 0.5) if (hatchOpen(t, k)) open += 0.5;
    assert.equal(open, HATCH.open);
  }
  assert.notEqual(hatchOpen(0, 0), hatchOpen(0, 2));
  const h = { x: 10, y: 3, z: 10 };
  assert.ok(inHatch(h, { x: 10.5, y: 3.2, z: 9.5 }));
  assert.ok(!inHatch(h, { x: 14, y: 3.2, z: 10 }), 'beside it');
  assert.ok(!inHatch(h, { x: 10, y: 0.2, z: 10 }), 'on the ground under it');
});

test('Hush-mast jamming: lost inside the inner ring, breaking up out to the outer, clear beyond', () => {
  const m = [{ x: 0, z: 0 }];
  assert.equal(jamAt(m, 10, 0), 1);
  assert.equal(jamAt(m, MAST.outer + 1, 0), 0);
  const mid = jamAt(m, (MAST.inner + MAST.outer) / 2, 0);
  assert.ok(mid > 0.4 && mid < 0.6);
  assert.ok(jamSignal(1) > 1, 'tether lost');
  assert.ok(jamSignal(0.5) > 0.55 && jamSignal(0.5) < 1, 'static, still flying');
  assert.equal(jamSignal(0), 0);
  assert.equal(jamAt([], 0, 0), 0);
});

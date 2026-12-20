import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAM_RIG, freshRig, stepBlend, otsOffset, stepArm, blendFov, isFirstPerson, vmDrop } from '../../src/game/camRig.js';

const run = (rig, ots, secs) => { let t = rig.t; for (let s = 0; s < secs; s += 1 / 60) t = stepBlend(rig, ots, 1 / 60); return t; };

test('the view toggle eases over BLEND_T instead of cutting', () => {
  const rig = freshRig(false);
  const first = stepBlend(rig, true, 1 / 60);
  assert.ok(first > 0 && first < 0.05, 'starts slowly');
  assert.ok(run(rig, true, CAM_RIG.BLEND_T / 2) > 0.3);
  assert.equal(run(rig, true, CAM_RIG.BLEND_T), 1);
  assert.equal(run(rig, false, CAM_RIG.BLEND_T + 0.02), 0);
});

test('a big frame (CI ~2 fps, dt capped 0.1) still lands on the anchor', () => {
  const rig = freshRig(false);
  stepBlend(rig, true, 0.1); stepBlend(rig, true, 0.1); stepBlend(rig, true, 0.1);
  assert.equal(rig.t, 1);
});

test('shoulder offset: behind the look, out to the side, pulled in by ADS', () => {
  const o = {};
  // yaw 0 looks down -z; right is +x.
  const len = otsOffset(0, 0, -1, 0, 0, 1, o);
  assert.ok(Math.abs(o.z - CAM_RIG.OTS_BACK) < 1e-9 && Math.abs(o.x - CAM_RIG.OTS_RIGHT) < 1e-9 && Math.abs(o.y - CAM_RIG.OTS_UP) < 1e-9);
  otsOffset(0, 0, -1, 0, 0, -1, o);
  assert.ok(o.x < 0, 'left shoulder');
  assert.ok(otsOffset(0, 0, -1, 0, 1, 1, o) < len, 'ADS pulls in');
});

test('spring arm squeezes at once and grows back gently', () => {
  const rig = freshRig(true);
  assert.equal(stepArm(rig, 2.6, 2.6, 1 / 60), 2.6 - CAM_RIG.ARM_PAD);
  assert.equal(stepArm(rig, 2.6, 1.0, 1 / 60), 1.0 - CAM_RIG.ARM_PAD, 'instant in');
  const a = stepArm(rig, 2.6, 2.6, 1 / 60);
  assert.ok(a > 0.95 && a < 1.2, 'slow out');
  for (let i = 0; i < 120; i++) stepArm(rig, 2.6, 2.6, 1 / 60);
  assert.ok(rig.arm > 2.5);
  assert.equal(stepArm(rig, 2.6, 0, 1 / 60), CAM_RIG.ARM_MIN, 'never shorter than ARM_MIN');
});

test('FOV blends between anchors and narrows with ADS; the slate is not a scope', () => {
  assert.equal(blendFov(0, 0, false, false), CAM_RIG.FOV_FP);
  assert.equal(blendFov(0, 0, true, false), CAM_RIG.FOV_BODYCAM);
  assert.equal(blendFov(1, 0, true, false), CAM_RIG.FOV_OTS);
  assert.equal(blendFov(0.5, 1, true, false), CAM_RIG.FOV_ADS);
  assert.equal(blendFov(0, 1, false, true), CAM_RIG.FOV_FP);
});

test('body and viewmodel swap at VIS_SWAP_T; the gun has sunk out by then', () => {
  assert.ok(isFirstPerson(0) && isFirstPerson(CAM_RIG.VIS_SWAP_T - 0.01) && !isFirstPerson(CAM_RIG.VIS_SWAP_T));
  assert.equal(vmDrop(0), 0);
  assert.equal(vmDrop(CAM_RIG.VIS_SWAP_T), CAM_RIG.VM_DROP);
});

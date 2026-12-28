/* A player-controlled bot: rigid body + locomotion + battery + signal + tools. */
import * as THREE from 'three';
import { R, phys, GROUPS, own, disown, removeBody, v3, quat, raycast } from '../core/physics.js';
import { resolve, computeStats, motorPower, RHO_AIR, G, AIR_TYPES } from './parts.js';
import { Rider, Avian } from './locos.js';
import { animateLoco } from './locomeshes.js';
import { animateSparrow } from './sparrowAnim.js';
import { buildBotMesh } from './meshes.js';
import { createTool } from './tools.js';
import { StepPose } from '../core/stepPose.js';
import { sfx } from '../core/audio.js';
import { tetherPath } from './tether.js';
import { jamSignal } from '../game/forgeworks.js';
import { subDepthStep, subBallastForce, subThrust, subPower } from './ballast.js';
import { RateLoop, stickRates, propwashAmp, propwashNoise, impactSpin, MOTOR_TAU, IMPACT_MIN_DV } from './acro.js';

export const UP = new THREE.Vector3(0, 1, 0);
export const FWD = new THREE.Vector3(0, 0, -1);
export const RIGHT = new THREE.Vector3(1, 0, 0);
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Rotate the body toward a target orientation by steering its angular velocity.
function servo(body, q, target, kp, rate, dt) {
  const qe = target.clone().multiply(q.clone().invert());
  if (qe.w < 0) { qe.x = -qe.x; qe.y = -qe.y; qe.z = -qe.z; qe.w = -qe.w; }
  const angle = 2 * Math.acos(clamp(qe.w, -1, 1));
  const s = Math.sqrt(Math.max(0, 1 - qe.w * qe.w));
  const desired = s < 1e-4 ? new THREE.Vector3() : new THREE.Vector3(qe.x / s, qe.y / s, qe.z / s).multiplyScalar(angle * kp);
  const w = v3(body.angvel()).lerp(desired, Math.min(1, rate * dt));
  body.setAngvel(w, true);
}

function rateServo(body, q, localRates, rate, dt) {
  const desired = localRates.applyQuaternion(q);
  const w = v3(body.angvel()).lerp(desired, Math.min(1, rate * dt));
  body.setAngvel(w, true);
}

// ---------- locomotion ----------
// Betaflight-style rate curve (legacy RC-rate/super form), still used by Level mode's yaw.
function bfRate(x, rc = 1.0, sup = 0.7, expo = 0.0) {
  const ax = Math.abs(x);
  const e = x * ax * ax * ax * expo + x * (1 - expo);
  return (200 * rc * e) / Math.max(0.01, 1 - Math.abs(e) * sup);
}

// Scratch for the quad's acro path (one quad steps at a time, so sharing is safe).
const _qInv = new THREE.Quaternion(), _wLoc = new THREE.Vector3(), _tgt = new THREE.Vector3(), _pw = new THREE.Vector3();
const _dv = new THREE.Vector3(), _spin = new THREE.Vector3(), _bUp = new THREE.Vector3(), _bFwd = new THREE.Vector3();

export const FLIGHT_MODES = [
  { id: 'beginner', name: 'Beginner', desc: 'Self-levelling + altitude hold' },
  { id: 'level', name: 'Level', desc: 'Angle mode: self-levels, raw throttle' },
  { id: 'acro', name: 'Acro', desc: 'Rate mode: no self-level, raw throttle' },
  { id: '3d', name: '3D', desc: 'Acro with reversible motors (inverted flight)' },
];

class Quad {
  constructor(bot, yaw) { this.bot = bot; this.yaw = yaw; this.thrust = 0; this.thr = 0; this.rate = new RateLoop(); this.t = 0; }
  update(inp, dt) {
    const bot = this.bot, b = bot.body, q = bot.q, h = bot.stats.handling, L = bot.P.loco;
    // An unpiloted drone (operator on foot) holds position like Beginner mode.
    const mode = inp.hold ? 'beginner' : bot.game.flightMode || 'beginner';
    if (mode !== this.mode) { this.mode = mode; this.rate.reset(); }
    if (!bot.powered) { this.thrust = 0; return 0; }
    const up = UP.clone().applyQuaternion(q);
    const v = bot.preVel;
    // Real props lose thrust as inflow speed along the thrust axis approaches their pitch speed;
    // battery voltage sags as it drains; ground effect adds lift right above the ground.
    const vAxial = v.dot(up);
    const propEff = clamp(1 - vAxial / (L.propSpeed || 75), 0.25, 1.15);
    const sag = 0.82 + 0.18 * (bot.energy / bot.stats.energy);
    const ge = bot.agl != null && bot.agl < 0.6 ? 1 + 0.15 * (1 - bot.agl / 0.6) : 1;
    const eff = bot.motorEff;
    const maxT = L.thrust * (1 - 0.65 * bot.submerged) * propEff * sag * ge * eff;
    if (eff === 0) { this.thrust = 0; return 0; }
    let Tcmd;

    if (mode === 'beginner') {
      this.yaw -= inp.yaw * 3.0 * Math.min(1.2, h) * dt;
      const tilt = (inp.boost ? 72 : 55) * DEG; // real angle-mode limits; boost = race tilt
      const target = new THREE.Quaternion().setFromEuler(new THREE.Euler(-inp.pitch * tilt, this.yaw, -inp.roll * tilt, 'YXZ'));
      servo(b, q, target, 9 * h, 16 * h, dt);
      const vyT = inp.throttle * (inp.boost ? 20 : 12);
      Tcmd = (bot.mass * (G + 4 * (vyT - v.y))) / Math.max(0.3, up.y);
      this.thr = clamp(Tcmd / L.thrust, 0, 1);
    } else {
      // Raw throttle: gamepad/touch stick is absolute, keyboard nudges a held throttle level.
      const three = mode === '3d';
      // thr01: a radio's full-travel throttle (or a pad stick's upper half), linear 0..1.
      if (inp.stickActive && inp.thrKey === 0) this.thr = three ? inp.thrStick : inp.thr01 ?? Math.max(0, inp.thrStick);
      else this.thr = clamp(this.thr + inp.thrKey * 0.9 * dt, three ? -1 : 0, 1);
      Tcmd = this.thr * maxT;
      if (mode === 'level') {
        const fwd = FWD.clone().applyQuaternion(q);
        this.yaw = Math.atan2(-fwd.x, -fwd.z) - bfRate(inp.yaw) * DEG * dt * 2;
        const tilt = (inp.boost ? 78 : 68) * DEG;
        const target = new THREE.Quaternion().setFromEuler(new THREE.Euler(-inp.pitch * tilt, this.yaw, -inp.roll * tilt, 'YXZ'));
        servo(b, q, target, 12 * h, 20, dt);
      } else {
        // Rate mode (src/bots/acro.js): Actual Rates -> target body rates; a damped P/D loop, sub-stepped
        // at 240 Hz inside this 60 Hz physics step, drives the body toward them. Sticks centred = hold attitude.
        const a = acroRates.call(this, inp, q, b, dt, h, vAxial, v, up);
        b.setAngvel(a, true);
        this.washDone = true;
      }
    }
    // Prop wash (angle modes; acro feeds it through the rate loop above): sinking through your own
    // downwash, or pulling out of a dive on full throttle, shakes pitch and roll.
    this.t += dt;
    if (!this.washDone) {
      const horiz = Math.hypot(v.x - up.x * vAxial, v.z - up.z * vAxial);
      const amp = propwashAmp(vAxial, horiz, this.level);
      if (amp > 0) {
        propwashNoise(this.t, _pw).multiplyScalar(amp * dt).applyQuaternion(q);
        const w = b.angvel();
        b.setAngvel({ x: w.x + _pw.x, y: w.y + _pw.y, z: w.z + _pw.z }, true);
      }
    }
    this.washDone = false;
    // Motor spool lag, thrust along the body's up axis.
    Tcmd = clamp(Tcmd, mode === '3d' ? -maxT : 0, maxT);
    this.thrust += (Tcmd - this.thrust) * (1 - Math.exp(-dt / MOTOR_TAU));
    // A dead motor leaves its corner without lift: the quad wants to tip toward it.
    bot.parts.motors.forEach((hp, i) => {
      if (hp > 0) return;
      const r = new THREE.Vector3(i === 0 || i === 3 ? 0.42 : -0.42, 0, i < 2 ? -0.42 : 0.42).multiplyScalar(bot.P.frame.scale).applyQuaternion(q);
      const missing = up.clone().multiplyScalar(-this.thrust / 4 * dt * 0.35);
      b.applyTorqueImpulse(r.cross(missing), true);
    });
    b.applyImpulse(up.multiplyScalar(this.thrust * dt), true);
    return motorPower(this.thrust);
  }
  get level() { return Math.abs(this.thrust) / this.bot.P.loco.thrust; }

  // A hit (from Bot.postStep): tumble over the struck side; the rate loop restarts from there.
  impact(dv) {
    const bot = this.bot, q = bot.q;
    impactSpin(dv, _bUp.set(0, 1, 0).applyQuaternion(q), _bFwd.set(0, 0, -1).applyQuaternion(q), _spin);
    if (_spin.lengthSq() === 0) return;
    const w = bot.body.angvel();
    bot.body.setAngvel({ x: w.x + _spin.x, y: w.y + _spin.y, z: w.z + _spin.z }, true);
    this.rate.reset();
  }
}

// Acro step for a Quad (this = the Quad). Returns world angular velocity to set on the body.
function acroRates(inp, q, b, dt, h, vAxial, v, up) {
  _qInv.copy(q).invert();
  const w = b.angvel();
  _wLoc.set(w.x, w.y, w.z).applyQuaternion(_qInv); // start from the real rates, so collisions count
  stickRates(inp, _tgt, inp.boost ? 1.25 : 1);
  const horiz = Math.hypot(v.x - up.x * vAxial, v.z - up.z * vAxial);
  const amp = propwashAmp(vAxial, horiz, this.level);
  if (amp > 0) propwashNoise(this.t, _pw).multiplyScalar(amp);
  // Better handling = stiffer, quicker motors.
  this.rate.step(_wLoc, _tgt, amp > 0 ? _pw : null, dt, 10 * clamp(h, 0.6, 1.2));
  return _wLoc.applyQuaternion(q);
}

class Wing {
  constructor(bot) { this.bot = bot; this.thr = 0.75; }
  update(inp, dt) {
    const bot = this.bot, b = bot.body, q = bot.q, L = bot.P.loco;
    const fwd = FWD.clone().applyQuaternion(q), up = UP.clone().applyQuaternion(q), right = RIGHT.clone().applyQuaternion(q);
    const v = bot.preVel;
    const vf = v.dot(fwd), vu = v.dot(up), vr = v.dot(right), sp = v.length();
    this.thr = clamp(this.thr + inp.throttle * 0.7 * dt, 0, 1);
    const S = L.wingArea;
    const alpha = Math.atan2(-vu, Math.max(0.5, vf));
    const stall = 15 * DEG;
    const CL = Math.abs(alpha) < stall ? 0.35 + 4.8 * alpha : Math.sign(alpha) * 0.55 * Math.max(0, 1 - (Math.abs(alpha) - stall) / 0.7) + 0.1;
    const qd = 0.5 * RHO_AIR * (vf * vf + vu * vu) * (1 - 0.8 * bot.submerged);
    const F = new THREE.Vector3();
    if (vf > 0.5) F.addScaledVector(up.clone().multiplyScalar(vf).sub(fwd.clone().multiplyScalar(vu)).normalize(), qd * S * CL);
    if (sp > 0.1) F.addScaledVector(v.clone().normalize(), -0.5 * RHO_AIR * S * (0.035 + 0.06 * CL * CL) * sp * sp);
    F.addScaledVector(right, -vr * Math.abs(vr) * 0.5 * RHO_AIR * 0.15);
    const thrust = bot.powered ? this.thr * L.thrust * (inp.boost ? 1.35 : 1) * Math.max(0, bot.parts.motors[0] / 100) : 0;
    F.addScaledVector(fwd, thrust);
    b.applyImpulse(F.multiplyScalar(dt), true);

    const auth = clamp(sp / 12, 0.15, 1.3) * (bot.powered ? 1 : 0.6) * bot.stats.handling;
    let pr = -inp.pitch * 2.0 * auth, rr = -inp.roll * 3.4 * auth, yr = -inp.yaw * 0.9 * auth;
    if (sp > 3) { yr -= Math.atan2(vr, vf) * 2.5; pr -= alpha * 1.2; }
    rateServo(b, q, new THREE.Vector3(pr, yr, rr), 6, dt);
    this.level = this.thr;
    return bot.powered ? thrust * 3 + 2 : 0;
  }
}

class Wheels {
  constructor(bot) {
    this.bot = bot;
    const veh = phys.world.createVehicleController(bot.body);
    veh.indexUpAxis = 1;
    veh.setIndexForwardAxis = 2;
    const rest = 0.12;
    for (const p of bot.mesh.wheelPoints) {
      veh.addWheel({ x: p.x, y: p.y + rest, z: p.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, bot.mesh.wheelRadius);
    }
    for (let i = 0; i < veh.numWheels(); i++) {
      veh.setWheelSuspensionStiffness(i, 28);
      veh.setWheelSuspensionCompression(i, 2.4);
      veh.setWheelSuspensionRelaxation(i, 3.2);
      veh.setWheelMaxSuspensionTravel(i, 0.15);
      veh.setWheelMaxSuspensionForce(i, bot.mass * 80);
      veh.setWheelFrictionSlip(i, 2.2);
    }
    this.veh = veh;
    this.flipT = 0;
    this.level = 0;
  }
  update(inp, dt) {
    const bot = this.bot, veh = this.veh, L = bot.P.loco;
    const fs = -veh.currentVehicleSpeed();
    const top = bot.stats.topSpeed * (inp.boost ? 1.35 : 1);
    let engine = 0, brake = 0;
    if (bot.powered) {
      const t = inp.throttle;
      if (t > 0) { if (fs < -0.5) brake = 1.5 * t; else if (fs < top) engine = t * L.engine * (inp.boost ? 1.4 : 1); }
      else if (t < 0) { if (fs > 0.5) brake = -1.5 * t; else if (fs > -top * 0.4) engine = t * L.engine * 0.6; }
    } else brake = 0.3;
    const steer = (inp.steer * 0.55) / (1 + Math.abs(fs) / 12);
    for (let i = 0; i < veh.numWheels(); i++) {
      const dead = bot.parts.motors[i] <= 0;
      veh.setWheelEngineForce(i, dead ? 0 : -engine / 4);
      const hand = inp.action && i >= 2;
      veh.setWheelBrake(i, brake * 0.6 + (hand ? 1.2 : 0) + (dead ? 0.8 : 0));
      veh.setWheelFrictionSlip(i, dead ? 0.15 : hand ? 0.6 : 2.2);
      if (i < 2) veh.setWheelSteering(i, -steer);
    }
    veh.updateVehicle(dt);
    this.steer = steer;
    this.level = Math.abs(engine) / L.engine;

    // Auto-right when stuck upside down.
    const up = UP.clone().applyQuaternion(bot.q);
    if (up.y < 0.3 && Math.abs(fs) < 1.5) {
      this.flipT += dt;
      if (this.flipT > 1.2) { bot.uprightReset(); this.flipT = 0; }
    } else this.flipT = 0;
    return Math.abs(engine) * Math.max(2, Math.abs(fs)) * 0.12 + 3;
  }
  visual() {
    const veh = this.veh, s = this.bot.P.frame.scale;
    this.bot.mesh.wheels.forEach((w, i) => {
      const len = veh.wheelSuspensionLength(i) ?? 0.12;
      w.position.y = (this.bot.mesh.wheelPoints[i].y + 0.12 - len) / s;
      w.rotation.order = 'YXZ';
      w.rotation.y = veh.wheelSteering(i) || 0;
      w.rotation.x = veh.wheelRotation(i) || 0;
    });
  }
  dispose() { phys.world.removeVehicleController(this.veh); }
}

class Boat {
  constructor(bot) { this.bot = bot; this.level = 0; }
  update(inp, dt) {
    const bot = this.bot, b = bot.body, q = bot.q, L = bot.P.loco;
    const fwd = FWD.clone().applyQuaternion(q), right = RIGHT.clone().applyQuaternion(q), up = UP.clone().applyQuaternion(q);
    const v = bot.preVel, vf = v.dot(fwd), vr = v.dot(right);
    const prop = bot.mesh.propPoint.clone().applyQuaternion(q).add(bot.pos);
    const wl = bot.game.world.waterLevelAt(prop.x, prop.z);
    let power = 2;
    this.level = 0;
    if (prop.y < wl + 0.05 && bot.powered) {
      const T = inp.throttle * (inp.throttle > 0 ? 1 : 0.5) * L.thrust * (inp.boost ? 1.4 : 1) * Math.max(0, bot.parts.motors[0] / 100);
      b.applyImpulseAtPoint(fwd.clone().multiplyScalar(T * dt), prop, true);
      power += Math.abs(T) * 2.5;
      this.level = Math.abs(inp.throttle);
    }
    if (bot.submerged > 0.05) {
      b.applyImpulse(right.clone().multiplyScalar(-vr * bot.mass * 3 * bot.submerged * dt), true);
      const desired = -inp.steer * (0.5 + Math.min(1, Math.abs(vf) / 4) * 1.3) * (vf < -0.3 ? -1 : 1);
      const w = v3(b.angvel());
      w.addScaledVector(up, (desired - w.dot(up)) * Math.min(1, 4 * dt));
      b.setAngvel(w, true);
    }
    return power;
  }
}

/* Submarine: ballast trims to neutral buoyancy and holds the commanded depth; thrusters push
   along the hull; dive input moves the depth setpoint. On land it just flops about. */
class Sub {
  constructor(bot) { this.bot = bot; this.level = 0; this.depth = null; }
  update(inp, dt) {
    const bot = this.bot, b = bot.body, q = bot.q, L = bot.P.loco, m = bot.mass;
    const fwd = FWD.clone().applyQuaternion(q), up = UP.clone().applyQuaternion(q);
    const wl = bot.game.world.waterLevelAt(bot.pos.x, bot.pos.z);
    const wet = bot.submerged > 0.3;
    this.level = 0;
    if (!wet || !bot.powered) { this.depth = null; return 1; }
    const eff = Math.max(0, bot.motorEff);
    // Ballast: cancel the generic buoyancy and gravity, then spring toward the depth setpoint.
    const floatF = (bot.P.frame.float + (L.float || 0)) * G * bot.submerged;
    this.depth ??= bot.pos.y;
    const floor = bot.game.world.groundAt(bot.pos.x, bot.pos.z) + 0.35;
    this.depth = subDepthStep(this.depth, inp.dive, dt, { floor, y: bot.pos.y, wl });
    const vy = bot.preVel.y;
    const fy = subBallastForce({ m, G, floatF, depth: this.depth, y: bot.pos.y, vy, submerged: bot.submerged });
    b.applyImpulse({ x: 0, y: fy * dt * bot.submerged, z: 0 }, true);
    // Thrust along the flattened heading; tilt the nose with dive for looks.
    const flat = fwd.clone().setY(0).normalize();
    const T = subThrust(inp.throttle, L.thrust, inp.boost, eff);
    b.applyImpulse(flat.multiplyScalar(T * dt), true);
    const yawW = -(inp.steer || 0) * 1.8 * bot.stats.handling;
    const target = new THREE.Quaternion().setFromEuler(new THREE.Euler(clamp(vy * 0.12, -0.4, 0.4), Math.atan2(-fwd.x, -fwd.z), 0, 'YXZ'));
    servo(b, q, target, 4, 6, dt);
    const w = v3(b.angvel()); w.y += (yawW - w.y) * Math.min(1, 5 * dt); b.setAngvel(w, true);
    this.level = Math.max(Math.abs(inp.throttle || 0), Math.abs(inp.dive || 0) * 0.5);
    return subPower(T, inp.dive);
  }
}

const LOCOS = { quad: Quad, wing: Wing, wheels: Wheels, boat: Boat, avian: Avian, sub: Sub };
const locoClass = (L) => LOCOS[L.type] || (L.ground ? Rider : Quad);
const PART_NAME = { wheels: 'Wheel', quad: 'Motor', moto: 'Wheel', treads: 'Track', avian: 'Wing', biped: 'Leg', quadruped: 'Leg', spider: 'Leg', scorpion: 'Leg', centipede: 'Leg', cable: 'Gripper', sub: 'Thruster' };
const LANTERN_HOP = 220; // m between Signal-Lanterns
const path0 = (b) => Math.hypot(b.pos.x - b.game.operatorPos().x, b.pos.z - b.game.operatorPos().z); // laser: plain distance

// ---------- bot ----------
export class Bot {
  constructor(game, design, spawn) {
    this.game = game;
    this.id = game.selfId;
    this.design = design;
    this.P = resolve(design);
    this.primaryLoco = this.P.loco.id;
    this.loco2Id = this.P.loco2?.id || null;
    this.activeLoco = this.primaryLoco;
    this.stats = computeStats(design);
    if (game.upg?.has('windcraft')) this.stats = { ...this.stats, hp: Math.round(this.stats.hp * 0.9) }; // Wind-Craft: capacitors for plating
    this.type = this.P.loco.type;
    this.air = AIR_TYPES.has(this.type);
    this.transformT = 0;
    this.mass = this.stats.mass;
    this.hp = this.stats.hp;
    this.energy = this.stats.energy;
    this.alive = true;
    this.powered = true;
    this.lost = false;
    this.signalRatio = 0;
    this.submerged = 0;
    this.preVel = new THREE.Vector3();
    // Per-part health: motors/wheels/props and the camera, on top of frame HP.
    this.parts = { motors: Array(this.P.loco.parts ?? (this.type === 'quad' || this.type === 'wheels' ? 4 : 1)).fill(100), camera: 100 };
    if (this.loco2Id) this.parts.joint = 100; // the transform mechanism: one more thing to break
    this.pos = spawn.pos.clone();
    this.q = new THREE.Quaternion().setFromAxisAngle(UP, spawn.yaw);
    this.view = new StepPose();
    this.flash = 0;

    this.mesh = buildBotMesh(design);
    game.scene.add(this.mesh.group);
    game.thermal.add(this.mesh.group, this.P.frame.heat ?? 0.55);
    this.createBody(spawn);
    if (this.P.controller.fibre) {
      this.fibre = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 24 }, () => new THREE.Vector3())), new THREE.LineBasicMaterial({ color: '#e8f4ff', transparent: true, opacity: 0.55 }));
      this.fibre.frustumCulled = false;
      game.scene.add(this.fibre);
    }
    this.loco = new (locoClass(this.P.loco))(this, spawn.yaw);
    this.tools = this.mesh.tools.map((info, i) => createTool(this, info, i === 0 ? 'fire1' : 'fire2'));
    this.hasTargeting = this.tools.some((t) => t.kind === 'target');
    this.syncMesh();
  }

  createBody(spawn) {
    const s = this.P.frame.scale;
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(spawn.pos.x, spawn.pos.y, spawn.pos.z)
      .setRotation(this.q)
      .setCcdEnabled(true).setCanSleep(false)
      .setLinearDamping(this.air ? 0 : 0.05).setAngularDamping(this.type === 'wheels' ? 0.4 : 1.0);
    if (spawn.vel) desc.setLinvel(spawn.vel.x, spawn.vel.y, spawn.vel.z);
    this.body = phys.world.createRigidBody(desc);
    this.createColliders();
  }

  createColliders() {
    const h = this.mesh.half, s = this.P.frame.scale;
    const events = R.ActiveEvents.COLLISION_EVENTS;
    this.collider = own(phys.world.createCollider(
      R.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(0, 0, this.mesh.halfOffsetZ || 0).setMass(this.mass).setFriction(this.type === 'wing' ? 0.35 : 0.6)
        .setRestitution(0.15).setCollisionGroups(GROUPS.bot).setActiveEvents(events), this.body), 'bot', this);
    if (this.mesh.wingHalf) {
      const w = this.mesh.wingHalf;
      own(phys.world.createCollider(R.ColliderDesc.cuboid(w.x, w.y, w.z).setTranslation(0, 0.07 * s, -0.08 * s)
        .setDensity(0).setCollisionGroups(GROUPS.bot).setActiveEvents(events), this.body), 'bot', this);
    }
  }

  get forward() { return FWD.clone().applyQuaternion(this.q); }
  get maxHp() { return this.stats.hp; }

  // Before world.step.
  step(dt, inp) {
    const b = this.body, game = this.game;
    this.preVel.copy(v3(b.linvel()));
    this.pos.copy(v3(b.translation()));
    this.q.copy(quat(b.rotation()));
    this.view.before(this.pos, this.q);

    // Radio range is measured from the operator (the human who deployed this drone).
    const home = game.operatorPos(), C = this.P.controller;
    const flat = (a, c) => Math.hypot(a.x - c.x, a.z - c.z);
    if (C.fibre) {
      // A glass thread: no radio to jam, but a hard leash. Taut spool pulls the drone back.
      const d = flat(this.pos, home);
      this.signalRatio = Math.min(0.5, d / C.range * 0.5);
      this.lost = false;
      if (d > C.range) {
        const back = home.clone().sub(this.pos).setY(0).normalize();
        b.applyImpulse(back.multiplyScalar((d - C.range) * this.mass * 30 * dt + Math.max(0, -this.preVel.dot(back)) * this.mass * 0.8), true);
      }
    } else {
      const U = game.upg || new Set(), rs = game.rangeScale || 1, R0 = C.range * rs * (U.has('quiet') ? 0.75 : 1); // Quiet Tether: shorter reach
      // Tether physics: stone, flood water and canopy between source and bird eat the signal.
      this._tq = (this._tq || 0) - dt;
      const sources = [home];
      // Strongrooms smother radio; a fibre tail patched at the duct carries the link inside.
      const vin = game.vaults?.inside(this.pos), fib = vin && game.vaults.fibred(vin);
      const tp = fib ? vin.duct : this.pos, vLoss = vin && !fib ? (vin.open ? 70 : 240) : 0;
      this.fibreTail = !!fib;
      const path = (src) => { const a = src.clone(); a.y += 1.5; return tetherPath(game.world, a, tp, U.has('diversity') ? 0.6 : 1); };
      let best;
      // Lantern-link: hop through Signal-Lanterns (up to 4) chained from the operator.
      const L = C.lanternLink ? (game.lanterns || []) : [];
      if (L.length) {
        const reach = new Set(), hop = LANTERN_HOP * rs * (U.has('prophet') ? 1.3 : 1);
        let frontier = [home];
        for (let k = 0; k < (U.has('prophet') ? 6 : 4) && frontier.length; k++) {
          const next = [];
          for (const l of L) if (!reach.has(l) && frontier.some((f) => flat(f, l.pos) <= hop)) { reach.add(l); next.push(l.pos); }
          frontier = next;
        }
        for (const l of reach) sources.push(l.pos);
        this.relays = reach.size;
      }
      if (this._tq <= 0 || !this._tl) {
        this._tq = 0.25;
        let bt = null;
        for (const src of sources) { const t = path(src); if (!bt || t.eff < bt.eff) bt = t; }
        this._tl = bt;
        // Laser Tether: a clear line from the hand (not via lanterns), unsmoked.
        if (U.has('laser') && this === game.bot) { const a = home.clone(); a.y += 1.5; const t = path(home); this.laser = !vin && t.clear && !game.gadgets?.smoked(a, this.pos); }
        else this.laser = false;
      }
      best = (this.laser ? path0(this) : this._tl.eff + vLoss) / R0 * (this === game.bot && U.has('laser') ? (this.laser ? 0.5 : 1.35) : 1);
      this.tetherCause = best > 0.35 ? (vLoss ? 'vault' : this._tl.cause) : null;
      if (this.game.song?.jammed(this.pos)) { best = Math.max(best, 0.92); this.tetherCause = 'WITCH-STATIC'; }
      // A forge's Hush-mast floods the air (forgeworks.js): the feed breaks up, and close in the tether is lost.
      { const jm = game.warfront?.jamAt?.(this.pos) || 0; if (jm > 0) { best = Math.max(best, jamSignal(jm)); this.tetherCause = 'HUSH-MAST'; } }
      this.signalRatio = best;
      this.lost = best > 1;
    }
    this.empT = Math.max(0, (this.empT || 0) - dt);
    this.powered = this.alive && this.energy > 0 && this.empT <= 0;
    const piloted = !!inp;
    if (!inp) inp = this.holdInput();
    if (this.lost || !this.alive) inp = this.failsafe(inp);
    if (this.lagT > 0) { this.lagT -= dt; inp = this.failsafe(inp); } // Prophet's Lag: a surprise breaks the prediction
    if (this.throttleT > 0) this.throttleT -= dt; // Cold Bird: feed throttled, motors kept
    // Frequency hop blackout, or an intruder flying it at its own operator.
    if (this.hopT > 0) { this.hopT -= dt; inp = this.failsafe(inp); }
    else if (this.hijackT > 0) { this.hijackT -= dt; inp = this.hijackInput(); }

    // Water: buoyancy, drag, righting.
    const wl = game.world.waterLevelAt(this.pos.x, this.pos.z);
    const hh = Math.max(0.08, this.mesh.half.y * 1.4);
    this.submerged = clamp((wl - (this.pos.y - hh)) / (2 * hh), 0, 1);
    const v = this.preVel, sp = v.length();
    if (this.submerged > 0) {
      const up = UP.clone().applyQuaternion(this.q);
      const buoy = (this.P.frame.float + (this.P.loco.float || 0)) * G * this.submerged;
      b.applyImpulseAtPoint({ x: 0, y: buoy * dt, z: 0 }, this.pos.clone().addScaledVector(up, 0.15), true);
      b.applyImpulse(v.clone().multiplyScalar(-(this.mass * 2.2 + sp * 0.8) * this.submerged * dt), true);
      b.setAngvel(v3(b.angvel()).multiplyScalar(1 - Math.min(1, 2.5 * this.submerged * dt)), true);
    }
    const mine0 = this === game.bot;
    // Water in the electronics: unsealed builds short out after a moment fully under.
    if (this.submerged > 0.85 && !this.stats.sealed && this.alive) {
      this.wetT = (this.wetT || 0) + dt;
      if (this.wetT > 1.2) { this.damage(14 * dt, 'Flooded'); this.empT = Math.max(this.empT, mine0 && game.upg?.has('hardened') ? 0.1 : 0.2); if (Math.random() < dt * 3) sfx.short(); }
      if (this.wetT > 1.2 && !this.wetWarned) { this.wetWarned = true; game.hud?.toast('Water in the electronics — surface or lose it (Sealed Hull dives safely)', 2200); }
    } else { this.wetT = 0; this.wetWarned = false; }
    // Flooding can destroy it above; its body is already removed, so stop before touching it again.
    if (!this.alive) return;
    const cda = (this.P.loco.cda || 0.06) * this.P.frame.scale;
    if (sp > 0.1) b.applyImpulse(v.clone().multiplyScalar(-0.5 * RHO_AIR * cda * sp * dt), true);

    let power = this.loco.update(inp, dt) || 0;
    for (const t of this.tools) power += t.update(dt) || 0;
    if (!piloted && !this.lost && this.powered && !this.deadBattery && !(this.hijackT > 0)) this.guard(dt);
    const U = game.upg || new Set(), mine = this === game.bot;
    const drain = !mine ? 1 : (this.lost && U.has('perch') ? 0.2 : 1) * (U.has('windcraft') ? 0.8 : 1) * (U.has('quietwings') ? 1.1 : 1);
    this.energy = Math.max(0, this.energy - (power + 1.5) * dt * drain);
    // A flat battery is final: the drone is dead weight until recovered (the aura can't revive it).
    if (this.energy <= 0 && !this.deadBattery && this.alive) { this.deadBattery = true; game.onBatteryDead?.(this); }

    // Operators project a repair aura: fly into it to recharge, repair and rearm.
    this.charging = false;
    for (const p of game.supplyPoints()) {
      if (!this.deadBattery && this.pos.distanceTo(p.pos) < p.r && sp < 4) {
        this.charging = true;
        this.energy = Math.min(this.stats.energy, this.energy + this.stats.energy * 0.15 * dt * (mine && U.has('hardened') ? 0.7 : 1));
        if (!p.chargeOnly) this.tools.forEach((t) => t.refill && t.refill());
        break;
      }
    }
  }

  // Sentry-Sparrow: parked and unpiloted, an armed drone watches over its Falconer's body.
  // It fires on a machine it can see that is near the drone or closing on the operator.
  guard(dt) {
    if (this.sentry === false || (this.guardT = (this.guardT || 0) - dt) > 0) return;
    this.guardT = 0.2;
    const gun = this.tools.find((t) => t.kind === 'gun' && t.reloading <= 0 && t.cool <= 0 && t.ammo > 0);
    const game = this.game, h = game.human;
    if (!gun || !h?.alive || h.machine || game.controlMode === 'drone') return;
    const from = gun.muzzle(), op = h.pos;
    let best = null, bd = 1e9;
    for (const e of game.enemies?.list || []) {
      if (!e.alive) continue;
      const d = e.position.distanceTo(this.pos), dop = e.position.distanceTo(op);
      if (d > 40 || dop > 45) continue;
      const score = Math.min(d, dop * 0.8);
      if (score < bd) { bd = score; best = e; }
    }
    if (!best) { this.guardLock = null; return; }
    const to = best.center.sub(from), dist = to.length(); to.normalize();
    const hit = raycast(from, to, dist + 0.5, { excludeBody: this.body });
    if (hit && hit.owner?.type !== 'enemy') return; // no clear line
    if (this.guardLock !== best) { this.guardLock = best; this.guardAim = 0.6; if (op.distanceTo(this.pos) < 60) game.hud?.toast(`Sentry-Sparrow: engaging ${best.T.name}`, 1000); return; } // settle the aim first
    // Shooting blind from a parked gimbal: wide spread, worse at range.
    const sp = 0.02 + dist * 0.0012;
    to.x += (Math.random() - 0.5) * sp * 2; to.y += (Math.random() - 0.5) * sp * 2; to.z += (Math.random() - 0.5) * sp * 2;
    gun.fire(to.normalize());
    this.guardT = Math.max(this.guardT, 1 / gun.part.rate * 1.6);
  }

  // Hijacked: the intruder steers the drone at its own operator.
  hijackInput() {
    const target = this.game.operatorPos().clone().setY(this.game.operatorPos().y + 1.2);
    const to = target.sub(this.pos);
    const yaw = Math.atan2(-this.forward.x, -this.forward.z);
    const local = to.clone().applyAxisAngle(UP, -yaw);
    const clampF = (v) => Math.max(-1, Math.min(1, v));
    if (this.air) return { pitch: clampF(-local.z / 8), roll: clampF(local.x / 8), yaw: clampF(-local.x / 6), throttle: clampF(to.y / 3), thrKey: 0, thrStick: 0, stickActive: false, boost: true, hold: true };
    return { throttle: 1, steer: clampF(local.x / Math.max(2, -local.z)), action: false, boost: true };
  }

  holdInput() {
    if (this.type === 'quad' || this.type === 'avian') return { pitch: 0, roll: 0, yaw: 0, throttle: 0, hold: true, boost: false };
    if (this.type === 'wing') return { pitch: 0, roll: 0.35, yaw: 0, throttle: 0, boost: false };
    return { throttle: 0, steer: 0, action: true, boost: false };
  }

  // After world.step.
  postStep() {
    const v = v3(this.body.linvel());
    const dv = v.distanceTo(this.preVel);
    if (this.blastT > 0) { this.blastT -= 1 / 60; return; }
    if (dv > IMPACT_MIN_DV && this.alive && this.loco.impact) this.loco.impact(_dv.copy(v).sub(this.preVel));
    if (dv > 7 && this.alive) {
      const dmg = (dv - 7) * this.mass * 4 * (1 - this.stats.armor);
      this.damage(dmg, 'impact');
      if (dmg > 3) this.game.onBotImpact(this, dv);
    }
  }

  failsafe(inp) {
    if (this.type === 'quad' || this.type === 'avian') return { pitch: 0, roll: 0, yaw: 0, throttle: -0.25, thrKey: -0.6, thrStick: 0, stickActive: false, boost: false };
    if (this.type === 'wing') return { pitch: -0.05, roll: 0.25, yaw: 0, throttle: 0, boost: false };
    return { throttle: 0, steer: 0, action: true, boost: false };
  }

  damage(amount, cause) {
    if (!this.alive || amount <= 0) return;
    this.hp -= amount;
    if (this === this.game.bot && this.game.upg?.has('prophet') && amount > 2) this.lagT = 0.35;
    const m = this.parts.motors, i = Math.floor(Math.random() * m.length);
    if (m[i] > 0) {
      m[i] = Math.max(0, m[i] - amount * (0.9 - this.stats.armor));
      if (m[i] === 0) this.partBroken(i);
    }
    if (Math.random() < 0.25) this.parts.camera = Math.max(0, this.parts.camera - amount * 0.7);
    if (this.parts.joint > 0 && Math.random() < 0.2) {
      this.parts.joint = Math.max(0, this.parts.joint - amount * (1 - this.stats.armor));
      if (this.parts.joint === 0) this.game.hud?.toast('Transform joint broken — stuck in this form until welded', 1800);
    }
    this.flash = Math.min(1, this.flash + amount / 40);
    if (this.hp <= 0) this.destroy(cause === 'impact' ? 'Crashed' : cause || 'Destroyed');
  }

  get motorEff() { const m = this.parts.motors; return m.filter((v) => v > 0).length / m.length; }
  partBroken(i) {
    const name = PART_NAME[this.type] || 'Prop';
    this.game.hud?.toast(`${name} ${this.parts.motors.length > 1 ? i + 1 : ''} destroyed!`, 1200);
    this.mesh.props.forEach((p, k) => { if ((p.userData.motor ?? k) === i) p.visible = false; });
    if (this.type === 'wheels' && this.mesh.wheels[i]) this.mesh.wheels[i].scale.setScalar(0.6);
  }
  partFixed(i) {
    this.mesh.props.forEach((p, k) => { if ((p.userData.motor ?? k) === i) p.visible = true; });
    if (this.mesh.wheels[i]) this.mesh.wheels[i].scale.setScalar(1);
  }

  destroy(reason) {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;
    this.game.onBotDestroyed(this, reason);
  }

  uprightReset() {
    const fwd = this.forward; fwd.y = 0;
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    this.body.setRotation(new THREE.Quaternion().setFromAxisAngle(UP, yaw), true);
    const t = this.body.translation();
    this.body.setTranslation({ x: t.x, y: t.y + 0.6, z: t.z }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    if (this.loco.yaw !== undefined) this.loco.yaw = yaw;
  }

  // k: how far this frame is into the next physics step (stepPose.js); view is the pose as drawn.
  syncMesh(dt = 0, k = 1) {
    const view = this.view.at(this.body.translation(), this.body.rotation(), k);
    this.mesh.group.position.copy(view.p);
    this.mesh.group.quaternion.copy(view.q);
    const lvl = this.alive && this.powered ? (this.loco.level ?? 0.5) : 0;
    const spin = (this.alive && this.powered ? 25 + 60 * lvl : 0) * dt;
    for (const p of this.mesh.props) p.rotation[this.mesh.spinAxis] += spin;
    if (this.mesh.rig) animateSparrow(this.mesh, { dt, level: lvl, alive: this.alive && this.powered, agl: this.agl });
    if (this.loco.visual) this.loco.visual();
    if (this.mesh.legs) animateLoco(this.mesh, { dt, speed: this.loco.speed ?? this.preVel.length(), signedSpeed: this.loco.signed ?? 0, turn: this.loco.turn ?? 0, level: this.loco.level ?? 0, air: this.air || !this.loco.grounded, sting: this.loco.sting || 0, compress: this.loco.compress || 0 });
    this.transformT = Math.max(0, this.transformT - dt);
    if (this.popT > 0) { this.popT = Math.max(0, this.popT - dt); const k = 1 - this.popT / 0.35; this.mesh.group.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.12 - (1 - k) * 0.4 * (1 - k)); }
    for (const tool of this.tools) tool.visual && tool.visual(dt);
    this.flash = Math.max(0, this.flash - dt * 2);
    if (this.fibre) this.drawFibre();
  }

  // The thread sags from the operator's spool to the drone and lies on the ground in between.
  drawFibre() {
    const a = this.game.operatorPos().clone(), b = this.view.p, pos = this.fibre.geometry.attributes.position, n = pos.count;
    a.y += 1;
    const w = this.game.world;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const y = a.y + (b.y - a.y) * t - Math.sin(Math.PI * t) * Math.min(8, a.distanceTo(b) * 0.08);
      pos.setXYZ(i, x, Math.max(y, (w?.groundAt(x, z) ?? -Infinity) + 0.03), z);
    }
    pos.needsUpdate = true;
  }

  // Switch between the two locomotion forms. Costs a little battery; needs the joint intact.
  transform() {
    if (!this.loco2Id || !this.alive || this.deadBattery || this.transformT > 0) return false;
    if (this.parts.joint <= 0) { this.game.hud?.toast('Transform joint broken — weld it to transform again', 1500); return false; }
    const next = this.activeLoco === this.primaryLoco ? this.loco2Id : this.primaryLoco;
    const yaw = Math.atan2(-this.forward.x, -this.forward.z);
    if (this.loco.dispose) this.loco.dispose();
    this.body.setGravityScale(1, true);
    // New body shape and model.
    const old = this.mesh;
    this.game.thermal.remove(old.group); this.game.scene.remove(old.group);
    while (this.body.numColliders() > 0) { const c = this.body.collider(0); disown(c); phys.world.removeCollider(c, false); }
    this.activeLoco = next;
    this.P = resolve(this.design, { loco: next });
    this.type = this.P.loco.type;
    this.air = AIR_TYPES.has(this.type);
    const energy = this.energy;
    this.stats = computeStats(this.design, next);
    if (this.game.upg?.has('windcraft')) this.stats = { ...this.stats, hp: Math.round(this.stats.hp * 0.9) };
    this.energy = Math.max(0, energy - this.stats.energy * 0.03);
    this.mesh = buildBotMesh(this.design, { loco: next });
    this.game.scene.add(this.mesh.group);
    this.game.thermal.add(this.mesh.group, this.P.frame.heat ?? 0.55);
    this.createColliders();
    const avg = this.parts.motors.reduce((a, v) => a + v, 0) / this.parts.motors.length;
    this.parts.motors = Array(this.P.loco.parts ?? (this.type === 'quad' || this.type === 'wheels' ? 4 : 1)).fill(avg);
    this.tools.forEach((t, i) => { if (this.mesh.tools[i]) t.info = this.mesh.tools[i]; });
    this.loco = new (locoClass(this.P.loco))(this, yaw);
    this.body.setAngularDamping(this.type === 'wheels' ? 0.4 : 1.0);
    this.body.setLinearDamping(this.air ? 0 : 0.05);
    if (!this.air) { const t = this.body.translation(); this.body.setTranslation({ x: t.x, y: t.y + 0.2, z: t.z }, true); }
    this.transformT = 0.8;
    this.game.combat?.sparks(this.pos.clone(), UP.clone(), 16);
    this.game.hud?.toast(`Transformed: ${this.P.loco.name}`, 1100);
    this.mesh.group.scale.setScalar(0.6); this.popT = 0.35; // the new form unfolds
    return true;
  }

  dispose() {
    if (this.fibre) { this.game.scene.remove(this.fibre); this.fibre.geometry.dispose(); }
    this.tools.forEach((t) => t.dispose && t.dispose());
    if (this.loco.dispose) this.loco.dispose();
    this.game.thermal.remove(this.mesh.group);
    this.game.scene.remove(this.mesh.group);
    removeBody(this.body);
  }
}

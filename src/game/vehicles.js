/* Drivable cars and motorcycles. Most are wrecks: weld them back to life with drone spare parts
   (hold Interact). Then tap Interact to get in: the first player takes the wheel, a second rides as
   passenger, safe behind armour, free to put the goggles on and fly a drone while the driver keeps
   them moving. Bullets hit the vehicle, not the people inside; blasts are mostly absorbed.
   Multiplayer: whoever drives simulates the vehicle (the host when nobody does) and streams it. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, phys, GROUP, groups, own, disown, v3, quat } from '../core/physics.js';
import { StepPose } from '../core/stepPose.js';
import { rng } from '../world/arena.js';
import { modelGeometry, modelInfo, modelMaterial } from '../world/cc0.js';
import { sfx } from '../core/audio.js';

const UP = new THREE.Vector3(0, 1, 0);
const KINDS = {
  car: { name: 'Car', mass: 700, half: [0.95, 0.42, 2.1], wheels: [[0.85, -1.35], [-0.85, -1.35], [0.85, 1.35], [-0.85, 1.35]], radius: 0.38, engine: 5600, top: 46, steer: 0.55, hp: 600, parts: 3, seats: [[-0.42, 0.35, -0.2], [0.42, 0.35, -0.2]], armor: 0.85 },
  moto: { name: 'Motorcycle', mass: 190, half: [0.28, 0.38, 1.0], wheels: [[0.2, -0.75], [-0.2, -0.75], [0.2, 0.75], [-0.2, 0.75]], radius: 0.34, engine: 2600, top: 58, steer: 0.45, hp: 220, parts: 2, seats: [[0, 0.55, 0.05], [0, 0.6, 0.55]], armor: 0.3, lean: true },
};
// The Longship: the Free Folk's canal boat. Flat-bottomed, poled and motored, two aboard.
KINDS.boat = { name: 'Longship', half: [0.8, 0.3, 2.8], top: 9, turn: 1.1, hp: 320, parts: 2, seats: [[0, 0.25, 1.7], [0, 0.25, -0.6]], armor: 0.45 };
const VEH_GROUPS = groups(GROUP.PROP, 0xffff & ~GROUP.REMOTE);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Static body parts merged by look (colour, glass, lamp glow): a car went from 9 body meshes to 4 draw calls.
function bakeParts(lean, keep) {
  const groups = new Map();
  for (const o of [...lean.children]) {
    if (!o.isMesh || keep.includes(o)) continue;
    const m = o.material, k = `${m.color.getHex()}|${m.transparent}|${m.emissive?.getHex()}|${m.metalness}|${m.roughness}`;
    (groups.get(k) || groups.set(k, []).get(k)).push(o);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map((o) => { o.updateMatrix(); const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix); return g; });
    const mesh = new THREE.Mesh(mergeGeometries(geos), list[0].material); mesh.castShadow = true;
    for (const o of list) { lean.remove(o); o.geometry.dispose(); }
    geos.forEach((g) => g.dispose());
    lean.add(mesh);
  }
}

function buildMesh(kind, color) {
  const K = KINDS[kind];
  const g = new THREE.Group();
  const lean = new THREE.Group(); g.add(lean);
  const m = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.4, ...extra });
  const add = (geo, mat, x, y, z, p = lean) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
  const body = m(color), dark = m('#1b1d20'), glass = m('#9fc3d6', { transparent: true, opacity: 0.35, roughness: 0.1 }), chrome = m('#c9ced6', { metalness: 0.9, roughness: 0.25 });
  const wheels = [], HUB = -K.half[1] + 0.05; // wheel centres below the body's
  if (kind === 'car') { // an armoured pickup (CC0, src/world/cc0.js), its paint tinted by the vehicle's colour
    const paint = modelMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.55) }), at = modelInfo('driveWheel').at;
    add(modelGeometry('driveBody').clone(), paint, 0, HUB - at[1], 0);
    K.wheels.forEach(([x, z]) => {
      const w = new THREE.Group(); w.position.set(Math.sign(x) * Math.abs(at[0]), HUB, Math.sign(z) * Math.abs(at[2]));
      const tyre = new THREE.Mesh(modelGeometry('driveWheel').clone(), paint); tyre.castShadow = true;
      if (x > 0) tyre.rotation.y = Math.PI; // hubcaps outward
      w.add(tyre); lean.add(w); wheels.push(w);
    });
  } else {
    add(new THREE.BoxGeometry(0.26, 0.32, 1.1), body, 0, 0.15, 0);
    add(new THREE.BoxGeometry(0.3, 0.16, 0.5), body, 0, 0.42, -0.15);
    add(new THREE.BoxGeometry(0.28, 0.1, 0.55), dark, 0, 0.42, 0.35);
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 8), chrome, 0, 0.62, -0.62).rotation.z = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 8), chrome, 0, 0.3, -0.62).rotation.x = 0.35;
    add(new THREE.BoxGeometry(0.14, 0.1, 0.05), m('#fff6d0', { emissive: '#ffe9a0', emissiveIntensity: 0.6 }), 0, 0.5, -0.78);
  }
  // Visual wheels (moto shows only one per axle).
  if (kind !== 'car') K.wheels.forEach(([x, z], i) => {
    if (x < 0) { wheels.push(null); return; }
    const w = new THREE.Group(); w.position.set(0, -K.half[1] + 0.05, z);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(K.radius, K.radius, 0.12, 18), dark); tire.rotation.z = Math.PI / 2; tire.castShadow = true;
    w.add(tire, new THREE.Mesh(new THREE.BoxGeometry(0.13, K.radius * 1.1, 0.08), chrome));
    lean.add(w); wheels.push(w);
  });
  // Wreck dressing: rust patches and a smoke emitter point.
  const rust = new THREE.Mesh(new THREE.BoxGeometry(kind === 'car' ? 1.6 : 0.2, 0.02, kind === 'car' ? 1.4 : 0.6), m('#6b3a1f', { roughness: 1 }));
  rust.position.set(0, kind === 'car' ? 0.92 : 0.51, kind === 'car' ? 0.35 : -0.15);
  lean.add(rust);
  bakeParts(lean, [rust]);
  return { group: g, lean, wheels, rust };
}

class Vehicle {
  constructor(mgr, i, kind, pos, yaw, broken) {
    this.mgr = mgr; this.i = i; this.kind = kind; this.K = KINDS[kind];
    this.hp = this.K.hp; this.broken = broken; this.fixT = 0;
    this.seats = [null, null];
    this.buffer = [];
    const colors = ['#7a1f1f', '#2f4f6f', '#4d5a3a', '#8a8a8a', '#c9a227'];
    this.mesh = buildMesh(kind, colors[i % colors.length]);
    this.mesh.rust.visible = broken;
    mgr.game.scene.add(this.mesh.group);
    mgr.game.thermal.add(this.mesh.group, 0.4);
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y + 1, pos.z).setRotation(q).setCanSleep(true).setLinearDamping(0.1).setAngularDamping(0.8));
    const [hx, hy, hz] = this.K.half;
    this.collider = own(phys.world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setMassProperties(this.K.mass, { x: 0, y: -hy * 1.1, z: 0 }, { x: this.K.mass * (4 * hy * hy + 4 * hz * hz) / 12, y: this.K.mass * (4 * hx * hx + 4 * hz * hz) / 12, z: this.K.mass * (4 * hx * hx + 4 * hy * hy) / 12 }, { x: 0, y: 0, z: 0, w: 1 }).setFriction(0.5).setCollisionGroups(VEH_GROUPS), this.body), 'vehicle', this);
    const veh = phys.world.createVehicleController(this.body);
    veh.indexUpAxis = 1; veh.setIndexForwardAxis = 2;
    for (const [x, z] of this.K.wheels) veh.addWheel({ x, y: -hy + 0.15, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, 0.3, this.K.radius);
    for (let w = 0; w < veh.numWheels(); w++) {
      veh.setWheelSuspensionStiffness(w, 30); veh.setWheelSuspensionCompression(w, 2.5); veh.setWheelSuspensionRelaxation(w, 3.3);
      veh.setWheelMaxSuspensionTravel(w, 0.25); veh.setWheelMaxSuspensionForce(w, this.K.mass * 60); veh.setWheelFrictionSlip(w, 2.6);
    }
    this.veh = veh;
    this.pos = v3(this.body.translation()); this.q = quat(this.body.rotation()); this.view = new StepPose();
    this.speed = 0; this.steer = 0; this.smoke = 0;
  }

  get owner() { return this.seats[0] || 'host'; }
  get mine() { const g = this.mgr.game; return this.seats[0] ? this.seats[0] === g.selfId : !g.net || g.net.isHost; }
  get forward() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.q); }
  seatPos(s) { const [x, y, z] = this.K.seats[s]; return new THREE.Vector3(x, y, z).applyQuaternion(this.q).add(this.pos); }

  // Local simulation (this peer owns the vehicle). Centre of mass sits low (below the chassis) so
  // hard acceleration doesn't wheelie or roll the vehicle.
  drive(inp, dt) {
    const veh = this.veh, K = this.K;
    if (this.seats[0] && this.body.isSleeping()) this.body.wakeUp();
    const fs = -veh.currentVehicleSpeed();
    let engine = 0, brake = 0;
    const t = this.broken ? 0 : inp.throttle;
    if (t > 0) { if (fs < -0.5) brake = 25 * t; else if (fs < K.top * (inp.boost ? 1.2 : 1)) engine = t * K.engine * (inp.boost ? 1.3 : 1); }
    else if (t < 0) { if (fs > 0.5) brake = -25 * t; else if (fs > -8) engine = t * K.engine * 0.5; }
    else brake = this.seats[0] ? 2 : 8;
    if (inp.handbrake) brake += 40;
    this.steer += ((inp.steer * K.steer) / (1 + Math.abs(fs) / 18) - this.steer) * Math.min(1, 8 * dt);
    for (let i = 0; i < veh.numWheels(); i++) {
      veh.setWheelEngineForce(i, -engine / veh.numWheels());
      veh.setWheelBrake(i, brake * (inp.handbrake && i >= 2 ? 1.5 : 0.6));
      if (i < 2) veh.setWheelSteering(i, -this.steer);
    }
    veh.updateVehicle(dt);
    // Motorcycles balance themselves and lean into turns; cars get flipped back if they roll.
    const b = this.body, up = UP.clone().applyQuaternion(this.q);
    if (K.lean) {
      const fwd = this.forward;
      const leanTo = -this.steer * clamp(fs / 10, 0, 1) * 0.6;
      const targetUp = UP.clone().applyAxisAngle(fwd, leanTo);
      const err = up.clone().cross(targetUp).dot(fwd);
      const w = v3(b.angvel());
      const roll = w.dot(fwd);
      b.setAngvel(w.addScaledVector(fwd, (err * 10 - roll) * Math.min(1, 12 * dt)), true);
    } else if (up.y < 0.2 && Math.abs(fs) < 1) {
      this.flipT = (this.flipT || 0) + dt;
      if (this.flipT > 2) { const yaw = Math.atan2(-this.forward.x, -this.forward.z); b.setRotation(new THREE.Quaternion().setFromAxisAngle(UP, yaw), true); b.setTranslation({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, true); this.flipT = 0; }
    }
    this.speed = fs;
  }

  sync(dt) {
    if (this.mine) { const v = this.view.at(this.body.translation(), this.body.rotation(), this.mgr.game.stepK ?? 1); this.pos.copy(v.p); this.q.copy(v.q); }
    else {
      // Interpolate the owner's stream; keep a kinematic body so it still blocks things.
      const renderT = performance.now() - 120, buf = this.buffer;
      while (buf.length > 2 && buf[1].t <= renderT) buf.shift();
      if (buf.length) {
        let p = buf[0].p, q = buf[0].q;
        if (buf.length > 1 && renderT > buf[0].t) { const a = buf[0], c = buf[1], k = Math.min(1, (renderT - a.t) / Math.max(1, c.t - a.t)); p = a.p.clone().lerp(c.p, k); q = a.q.clone().slerp(c.q, k); }
        this.speed = this.pos.distanceTo(p) / Math.max(dt, 1e-3) * Math.sign(this.forward.dot(p.clone().sub(this.pos)) || 1);
        this.pos.copy(p); this.q.copy(q);
        this.body.setNextKinematicTranslation(p); this.body.setNextKinematicRotation(q);
      }
    }
    const M = this.mesh;
    M.group.position.copy(this.pos); M.group.quaternion.copy(this.q);
    M.wheels.forEach((w, i) => {
      if (!w) return;
      w.rotation.order = 'YXZ';
      w.rotation.x -= this.speed * dt / this.K.radius;
      if (i < 2) w.rotation.y = this.steer || 0;
    });
    if (this.K.lean) M.lean.rotation.z = 0;
    if ((this.broken || this.hp < this.K.hp * 0.35) && (this.smoke -= dt) <= 0) { this.smoke = 0.25; this.mgr.game.combat?.puff?.(this.pos.clone().add(new THREE.Vector3(0, this.K.half[1] + 0.3, 0).applyQuaternion(this.q)).addScaledVector(this.forward, this.K.half[2] * 0.7)); }
  }

  setOwner() {
    const dyn = this.mine;
    if (dyn === this.body.isDynamic()) return;
    this.body.setBodyType(dyn ? R.RigidBodyType.Dynamic : R.RigidBodyType.KinematicPositionBased, true);
    this.buffer = [];
  }

  dispose() {
    this.mgr.game.thermal.remove(this.mesh.group);
    this.mgr.game.scene.remove(this.mesh.group);
    phys.world.removeVehicleController(this.veh);
    disown(this.collider);
    if (phys.world.getRigidBody(this.body.handle)) phys.world.removeRigidBody(this.body);
  }
}

function buildBoatMesh() {
  const g = new THREE.Group(), lean = new THREE.Group(); g.add(lean);
  const wood = new THREE.MeshStandardMaterial({ color: '#5a4430', roughness: 0.9 }), dark = new THREE.MeshStandardMaterial({ color: '#2b241c', roughness: 0.95 });
  const iron = new THREE.MeshStandardMaterial({ color: '#3a3d40', roughness: 0.5, metalness: 0.6 });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; lean.add(o); return o; };
  add(new THREE.BoxGeometry(1.5, 0.12, 5.0), dark, 0, -0.22, 0); // bottom
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.08, 0.5, 5.0), wood, sx * 0.76, 0.0, 0, 0, 0, sx * -0.12); // sides
  add(new THREE.BoxGeometry(1.4, 0.5, 0.08), wood, 0, 0.0, 2.5); // transom
  const prow = new THREE.CylinderGeometry(0.02, 0.78, 1.2, 4, 1); prow.rotateX(-Math.PI / 2); prow.rotateZ(Math.PI / 4); prow.scale(1, 0.45, 1);
  add(prow, wood, 0, 0.0, -3.1);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6), iron, 0, 0.55, -3.4, 0.5); // prow post
  for (const z of [-1.2, 0.4, 1.7]) add(new THREE.BoxGeometry(1.45, 0.06, 0.3), wood, 0, 0.08, z); // thwarts
  add(new THREE.BoxGeometry(0.36, 0.42, 0.4), iron, 0, 0.12, 2.72); // outboard
  add(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), iron, 0, -0.2, 2.82);
  const rust = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.02, 1.4), new THREE.MeshStandardMaterial({ color: '#6b3a1f', roughness: 1 }));
  rust.position.set(0, -0.15, 0.3); lean.add(rust);
  bakeParts(lean, [rust]);
  return { group: g, lean, wheels: [], rust };
}

class Boat {
  constructor(mgr, i, pos, yaw, broken) {
    this.mgr = mgr; this.i = i; this.kind = 'boat'; this.K = KINDS.boat;
    this.hp = this.K.hp; this.broken = broken; this.fixT = 0;
    this.seats = [null, null]; this.buffer = [];
    this.mesh = buildBoatMesh(); this.mesh.rust.visible = broken;
    mgr.game.scene.add(this.mesh.group);
    mgr.game.thermal.add(this.mesh.group, 0.3);
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(q).setGravityScale(0).enabledRotations(false, true, false).setLinearDamping(0.5).setAngularDamping(2).setCanSleep(true));
    const [hx, hy, hz] = this.K.half;
    this.collider = own(phys.world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setMass(400).setFriction(0.2).setCollisionGroups(VEH_GROUPS), this.body), 'vehicle', this);
    this.pos = v3(this.body.translation()); this.q = quat(this.body.rotation()); this.view = new StepPose();
    this.speed = 0; this.steer = 0; this.smoke = 0; this.t = Math.random() * 10;
  }
  get owner() { return this.seats[0] || 'host'; }
  get mine() { const g = this.mgr.game; return this.seats[0] ? this.seats[0] === g.selfId : !g.net || g.net.isHost; }
  get forward() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.q); }
  seatPos(s) { const [x, y, z] = this.K.seats[s]; return new THREE.Vector3(x, y, z).applyQuaternion(this.q).add(this.pos); }

  // Floats at the flood line; pushes on in the direction it points. Runs aground in the shallows.
  drive(inp, dt) {
    const K = this.K, b = this.body, w = this.mgr.game.world;
    if (this.seats[0] && b.isSleeping()) b.wakeUp();
    const p = v3(b.translation()), fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat(b.rotation()));
    const t = this.broken ? 0 : inp.throttle;
    let want = t > 0 ? t * K.top * (inp.boost ? 1.25 : 1) : t * K.top * 0.4;
    const bow = p.clone().addScaledVector(fwd, Math.sign(this.speed || want || 1) * (K.half[2] + 0.4));
    if ((w.waterDepthAt?.(bow.x, bow.z) ?? 0) < 0.45 && Math.sign(want) === Math.sign(this.speed || want)) want = 0; // aground
    this.speed += (want - this.speed) * Math.min(1, (t ? 0.9 : 0.5) * dt);
    if (inp.handbrake) this.speed *= 1 - Math.min(1, 2.5 * dt);
    this.steer += ((inp.steer || 0) - this.steer) * Math.min(1, 6 * dt);
    const lvl = w.waterLevelAt(p.x, p.z), floatY = (lvl > -Infinity ? lvl : w.floodY ?? p.y) + 0.32;
    const v = fwd.multiplyScalar(this.speed);
    b.setLinvel({ x: v.x, y: (floatY - p.y) * 4, z: v.z }, true);
    b.setAngvel({ x: 0, y: -this.steer * K.turn * Math.min(1, 0.35 + Math.abs(this.speed) / 4) * Math.sign(this.speed || 1), z: 0 }, true);
  }
  sync(dt) { Vehicle.prototype.sync.call(this, dt); this.t += dt; this.mesh.lean.rotation.set(Math.sin(this.t * 1.3) * 0.02, 0, Math.sin(this.t * 0.9) * 0.035 + this.steer * Math.min(1, Math.abs(this.speed) / 6) * 0.08); }
  setOwner() { Vehicle.prototype.setOwner.call(this); }
  dispose() {
    this.mgr.game.thermal.remove(this.mesh.group);
    this.mgr.game.scene.remove(this.mesh.group);
    disown(this.collider);
    if (phys.world.getRigidBody(this.body.handle)) phys.world.removeRigidBody(this.body);
  }
}

export class Vehicles {
  constructor(game, world) {
    this.game = game;
    this.list = [];
    this.sendT = 0;
    const r = rng(((world.seed ?? 1) | 0) * 23 + 9);
    const base = game.gates?.base;
    const spots = [];
    // A working pair just outside the base's front gate, plus wrecks around town.
    if (base) {
      const front = base.center.clone().addScaledVector(base.inward, base.half + 7);
      spots.push({ kind: 'car', pos: front.clone().addScaledVector(base.side, 5), yaw: Math.atan2(-base.inward.x, -base.inward.z), broken: false });
      spots.push({ kind: 'moto', pos: front.clone().addScaledVector(base.side, -4), yaw: Math.atan2(-base.inward.x, -base.inward.z), broken: false });
    }
    for (let k = 0; k < 6; k++) {
      const p = world.randomGroundPoint(r);
      if (!p || world.buildings?.some((b) => p.x > b.ax - 3 && p.x < b.bx + 3 && p.z > b.az - 3 && p.z < b.bz + 3)) continue;
      spots.push({ kind: r() < 0.55 ? 'car' : 'moto', pos: p, yaw: r() * Math.PI * 2, broken: true });
    }
    spots.forEach((s, i) => { s.pos.y = world.groundAt(s.pos.x, s.pos.z); this.list.push(new Vehicle(this, i, s.kind, s.pos, s.yaw, s.broken)); });
    // Longships moored in open water near a bank: one ready, one needing a patch.
    if (world.deepAt) {
      const H = (world.bounds || 245) - 8;
      const open = (x, z) => [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([a, b]) => world.waterDepthAt(x + a, z + b) > 1.2);
      for (let tries = 0, made = 0; tries < 4000 && made < 2; tries++) {
        const x = (r() * 2 - 1) * H, z = (r() * 2 - 1) * H;
        if (!open(x, z)) continue;
        const shore = [0, 1, 2, 3, 4, 5, 6, 7].some((k) => !world.deepAt(x + Math.cos(k * 0.785) * 9, z + Math.sin(k * 0.785) * 9));
        if (!shore) continue;
        this.list.push(new Boat(this, this.list.length, new THREE.Vector3(x, world.floodY + 0.32, z), r() * Math.PI * 2, made === 1));
        made++;
      }
    }
  }

  near(pos, r = 3.2) {
    let best = null, bd = r;
    for (const v of this.list) { const d = v.pos.distanceTo(pos) - v.K.half[2] * 0.5; if (d < bd) { bd = d; best = v; } }
    return best;
  }
  seatOf(id) { for (const v of this.list) { const s = v.seats.indexOf(id); if (s >= 0) return { v, s }; } return null; }

  // ---- local player actions ----
  enter(v, h) {
    if (v.broken) return false;
    const s = v.seats[0] ? (v.seats[1] ? -1 : 1) : 0;
    if (s < 0) { this.game.hud.toast(`${v.K.name} is full`, 1000); return false; }
    this.setSeat(v, s, this.game.selfId);
    this.game.net?.send({ t: 'vseat', i: v.i, s, id: this.game.selfId });
    h.enterVehicle(v, s);
    this.game.hud.toast(s === 0 ? `Driving: W/S gas, A/D steer, Space handbrake, F to get out` : 'Passenger: you are covered — put the hood up (T) and fly while your partner drives', 2600);
    return true;
  }
  exit(h) {
    const at = this.seatOf(this.game.selfId);
    if (!at) return;
    this.setSeat(at.v, at.s, null);
    this.game.net?.send({ t: 'vseat', i: at.v.i, s: at.s, id: null });
    const side = new THREE.Vector3(at.s === 0 ? -1.6 : 1.6, 0, 0).applyQuaternion(at.v.q).add(at.v.pos);
    side.y = Math.max(this.game.world.groundAt(side.x, side.z), this.game.world.waterLevelAt(side.x, side.z) - 1.4);
    h.exitVehicle(side);
  }
  setSeat(v, s, id) {
    if (id) for (const o of this.list) o.seats = o.seats.map((x) => (x === id ? null : x));
    v.seats[s] = id;
    v.setOwner();
  }
  repair(v, h, dt) {
    if (!v.broken) return;
    if (h.spareParts < v.K.parts && v.fixT === 0) { this.game.hud.toast(`Need ${v.K.parts} scrap to fix the ${v.K.name.toLowerCase()} (you have ${h.spareParts})`, 1600); return 'noparts'; }
    v.fixT += dt;
    if (Math.random() < 0.4) this.game.combat.sparks(v.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), UP.clone(), 3);
    if (v.fixT >= 3) {
      h.spareParts -= v.K.parts; v.fixT = 0;
      this.fix(v);
      this.game.net?.send({ t: 'vfix', i: v.i });
      this.game.hud.toast(`${v.K.name} running`, 1400);
    }
  }
  fix(v) { v.broken = false; v.hp = v.K.hp; v.mesh.rust.visible = false; }

  damage(v, d) {
    if (v.hp <= 0) return;
    v.hp -= d * (1 - v.K.armor * 0.2);
    if (v.hp <= 0) {
      v.broken = true; v.mesh.rust.visible = true; v.hp = 0;
      this.game.combat.explosionFx(v.pos.clone(), v.kind === 'car' ? 4 : 2.5);
      sfx.explosion(this.game.camera.position.distanceTo(v.pos));
      // Everyone inside is thrown out, hurt.
      const me = this.seatOf(this.game.selfId);
      if (me?.v === v) { this.exit(this.game.human); this.game.human.damage(35, 'Vehicle destroyed', { part: 'blast' }); }
      v.seats = [null, null]; v.setOwner();
      setTimeout(() => { if (v.hp <= 0) v.hp = 1; }, 100); // wreck: can be welded again
    }
  }
  // Share of blast damage that reaches occupants.
  shield(id) { const at = this.seatOf(id); return at ? 1 - at.v.K.armor : 1; }

  update(dt, inp) {
    const g = this.game, me = this.seatOf(g.selfId);
    for (const v of this.list) {
      v.setOwner();
      if (v.mine) {
        v.view.before(v.body.translation(), v.body.rotation());
        const driving = me?.v === v && me.s === 0;
        v.drive(driving ? inp : { throttle: 0, steer: 0, handbrake: !v.seats[0] }, dt);
      }
    }
  }
  post(dt) {
    for (const v of this.list) v.sync(dt);
    // Stream the vehicles this peer owns.
    const g = this.game;
    if (g.net && (this.sendT -= dt) <= 0) {
      this.sendT = 1 / 12;
      const r = (x) => Math.round(x * 100) / 100;
      const mine = this.list.filter((v) => v.mine && (v.seats[0] || v.body.isMoving?.() || v.speed > 0.2 || !v._sentIdle));
      for (const v of mine) { v._sentIdle = v.speed < 0.2 && !v.seats[0]; }
      if (mine.length) g.net.send({ t: 'vst', v: mine.map((v) => [v.i, r(v.pos.x), r(v.pos.y), r(v.pos.z), +v.q.x.toFixed(3), +v.q.y.toFixed(3), +v.q.z.toFixed(3), +v.q.w.toFixed(3), Math.round(v.hp), v.broken ? 1 : 0]) });
    }
  }

  onMsg(m, from) {
    if (m.t === 'vseat') { const v = this.list[m.i]; if (v) this.setSeat(v, m.s, m.id); }
    if (m.t === 'vfix') { const v = this.list[m.i]; if (v) this.fix(v); }
    if (m.t === 'vst') for (const [i, x, y, z, qx, qy, qz, qw, hp, broken] of m.v) {
      const v = this.list[i];
      if (!v || v.mine) continue;
      v.buffer.push({ t: performance.now(), p: new THREE.Vector3(x, y, z), q: new THREE.Quaternion(qx, qy, qz, qw) });
      if (v.buffer.length > 10) v.buffer.shift();
      v.hp = hp; if (!!broken !== v.broken) { v.broken = !!broken; v.mesh.rust.visible = v.broken; }
    }
  }

  markers(pos) {
    return this.list.filter((v) => v.pos.distanceTo(pos) < 60 && !v.seats.includes(this.game.selfId))
      .map((v) => ({ pos: v.pos.clone().setY(v.pos.y + 1.8), label: `${v.K.name.toUpperCase()}${v.broken ? ' (needs repair)' : ''}`, color: v.broken ? '#c9a27a' : '#7cf3ff' }));
  }

  dispose() { for (const v of this.list) v.dispose(); this.list = []; }
}

/* The human operator: first-person shooter with magazine crossbows (repeater, hand-bow, fanbow; no guns
   among the Free Folk, by design) and grenades. Deploys drones and
   projects a repair aura that recharges, repairs and rearms friendly drones. */
import { ISSUE } from './stash.js';
import { hasBook } from './relics.js';
import { ROLE_K } from './roles.js';
import * as THREE from 'three';
import { R, phys, GROUPS, own, removeBody, raycast, rayDist, groups, GROUP } from '../core/physics.js';
import { buildHumanoid, buildWeapon, poseHumanoid, addGear, showArms } from './humanoid.js';
import { GAIT, STUMBLE, freshGait, gaitStep } from './gait.js';
import { FEEL, freshFeel, setLoad, feelTick, feelLand, feelStep, feelHit, feelPose, feelRoll, feelGear, feelReset } from './bodyFeel.js';
import { stepPose, pickPose } from './poses.js';
import { CLIP_POSES, clipFor, handTargets, plantHands } from './climbPose.js';
import { freshTurn, turnFeet } from './turnFeet.js';
import { Climber, mantlePath } from './climb.js';
import { FAM, shotXp } from './familiarity.js';
import { AUTO_LEAN, freshAutoLean, autoLeanStep } from './autoLean.js';
import { makeSpring, step as springStep } from '../core/spring.js';
import { COMFORT_KG } from './loadout.js';
import { buildViewModel, buildWristArm, ViewModelAnimator } from './viewmodel.js';
import { CAM_RIG, SHADOW_ONLY_LAYER } from './camRig.js';
import { loadoutStats } from './loadout.js';
import { modStats, applyModVisuals } from './gunsmith.js';
import { sfx } from '../core/audio.js';
import { stepIndex, stepLoudness } from '../core/audiomath.js';
import { freeSkins } from '../core/dispose.js';
import { STAMINA, freshStamina, tickStamina, spend, canSprint, canJump, groundAccel, breathing, swayAt } from './stamina.js';
import { BOLT_TRACER, newAmmo, spareBolts, reloadPlan, swapMagazine, finishLegacy, thumbBolt, thumbTime, packBolt, canPack, pickUpMagazine, fitCapacity, COUNT_TIME } from './magazine.js';
import { HUMAN_WEAPONS } from './weapons.js';
import { BODY_PARTS, randomPart, partAtHeight, woundHit, freshWounds, woundRoll, bleedTick, limbsHurt, triage, applyTreatment, freshMeds, MEDS, BLEED_NAME } from './wounds.js';

export { HUMAN_WEAPONS, BODY_PARTS }; // moved to pure modules (Node can load them: tests, replays)

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const AURA_RADIUS = 5;

const GRENADES = ISSUE.grenades; // the standard issue lives in stash.js (the pack is what you carry above it)
// Sprint is 1.6x the old 7.2 m/s.
export const SPRINT_SPEED = 11.5;
// Reload key on a magazine-fed crossbow: a tap reloads, a second tap soon after drops the magazine
// (fast reload), holding checks the magazine and, held on, packs loose bolts into the spares.
const TAP = 0.3, DOUBLE_TAP = 0.45, PACK_AFTER = 1.5;
const MAG_GEO = new THREE.BoxGeometry(0.05, 0.16, 0.09);
const MAG_MAT = new THREE.MeshStandardMaterial({ color: 0x3a2f24, roughness: 0.85 });

// Which part a point hits on a standing / crouching body at `feet` facing `yaw`.

export function partAt(feet, yaw, crouch, point) {
  if (!point) return randomPart();
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  return partAtHeight(point.y - feet.y, point.clone().sub(feet).setY(0).dot(right), crouch);
}

const STANCE = {
  stand: { center: 0.9, half: 0.55, eye: 1.62, speed: 5.6 },
  crouch: { center: 0.62, half: 0.28, eye: 1.08, speed: 3.0 },
  prone: { center: 0.32, half: 0.02, eye: 0.42, speed: 1.3 },
};
// Forgiving jumps: one pressed just after running off an edge, or just before landing, still counts.
export const LATE_JUMP = 0.12, EARLY_JUMP = 0.15; // s
const SLIDE = 13.5; // faster than a sprint (SPRINT_SPEED)

function machete() {
  const g = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.06, 0.42), new THREE.MeshStandardMaterial({ color: '#b9bec4', metalness: 0.9, roughness: 0.25 }));
  blade.position.z = -0.26;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.13), new THREE.MeshStandardMaterial({ color: '#2a1d14', roughness: 0.8 }));
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.08), new THREE.MeshStandardMaterial({ color: '#c99a7a' }));
  g.add(blade, handle, hand);
  return g;
}

// The gun the body holds for each carried weapon (humanoid.js buildWeapon kinds), and where its muzzle is.
const WORLD_GUN = { rifle: 'xb-repeater', pistol: 'xb-hand', shotgun: 'xb-fan', crossbow: 'crossbow' };
const WORLD_MUZZLE_Z = { 'xb-repeater': -0.52, 'xb-hand': -0.28, 'xb-fan': -0.52, crossbow: -0.45, plasma: -0.55, shotgun: -0.65 };
export const REMOTE_GUNS = new Set([...Object.values(WORLD_GUN), 'plasma', 'shotgun']); // what a peer may ask us to build
export function worldGunKind(w, machine) {
  if (w === 'hack' || w === 'hammer' || !w) return null;
  if (machine) return w === 'shotgun' ? 'shotgun' : 'plasma';
  return WORLD_GUN[w] || (HUMAN_WEAPONS[w]?.vm === 'plasma' || HUMAN_WEAPONS[w]?.captured ? 'plasma' : 'xb-repeater');
}
const HURTS = new Set(['enemy', 'remote', 'rhuman', 'core', 'shop']); // hits that teach a weapon in full (familiarity.js)
const shotFilter = (g) => (c) => { const o = g.ownerOf(c); return !o || (o.type !== 'bomb' && o.type !== 'grenade' && o.type !== 'fence'); };
const _aimD = new THREE.Vector3(), _aimO = new THREE.Vector3(), _aimM = new THREE.Vector3(), _aimB = new THREE.Vector3();

export class Human {
  constructor(game, pos, yaw) {
    this.game = game;
    this.id = game.selfId;
    this.machine = game.side === 'machine';
    this.hp = this.machine ? 300 : 100; this.maxHp = this.hp;
    this.alive = true;
    this.pos = pos.clone();           // feet
    this.vel = new THREE.Vector3();
    this.yaw = yaw; this.pitch = 0;
    this.vy = 0; this.grounded = false;
    this.stance = 'stand';
    this.lean = 0;
    this.slideT = 0; this.mantle = null; this.climbing = null;
    this.hurtT = 99; this.flash = 0; this.noiseT = 0;
    this.ammo = Object.fromEntries(Object.entries(HUMAN_WEAPONS).map(([k, w]) => [k, newAmmo(w, this.W(k).mag)]));
    this.droppedMags = []; this.plan = null; this.rHold = -1; this.packT = 0; this.checkHold = 0; this.magKnown = false;
    this.grenades = this.maxGrenades = GRENADES + (!this.machine && game.role === 'sapper' ? ROLE_K.sapper.grenades : 0); // the Sapper's satchel
    this.spareParts = ISSUE.scrap;
    game.gadgets?.issue(this);
    this.medkits = ISSUE.physick; this.healT = 0;
    // Loadout: weapons carried, armor per body part, weight.
    const L = loadoutStats(game.loadout);
    this.weapons = this.machine ? ['plasma', 'shotgun'] : [...(L.weapons.length ? L.weapons : ['pistol']), 'hammer'];
    this.armor = this.machine ? {} : L.parts;
    this.loadKg = L.kg; this.speedK = L.speedK;
    this.st = freshStamina(L.kg); this.sway = { x: 0, y: 0 }; this.swayT = 0; this.breathN = 0; // stamina.js
    this.cunning = this.machine ? new Set() : L.cunning; this.scent = this.machine ? 0 : L.scent; this.deckRegenK = L.regenK * (!this.machine && game.role === 'cunning' ? 2 : 1); // the Cunning-man's spare cell
    this.cyber = this.machine ? new Set() : L.cyber; this.healK = this.machine ? 1 : L.healK; this.govCd = 0; this.cyScanT = 0;
    this.weapon = this.weapons[0];
    this.fam = this.machine ? null : game.familiarity || null; // how used they are to each weapon (familiarity.js)
    this.climb = new Climber(this); // ledges, bars, poles, beams (climb.js)
    this.holdK = 0; this.faceYaw = yaw; this.bodyYaw = yaw; this.peekY = 0; // the body on the wall, and the eye over the edge
    this.lateJ = 0; this.earlyJ = 0; this.turn = freshTurn();
    this.cool = 0; this.reloading = 0; this.bloom = 0; this.recoilKick = 0; this.ads = 0; this.swapT = 0; this.meleeT = 0;
    // Bodycam free aim: the gun's offset from the view (f) and its sprung, drawn position (s, v).
    this.fa = { x: 0, y: 0, sx: 0, sy: 0, vx: 0, vy: 0 }; this.freeAim = false;
    this.anim = { phase: 0, move: 0, aim: 1, run: false };
    this.bob = 0;
    this.parts = Object.fromEntries(Object.keys(BODY_PARTS).map((k) => [k, BODY_PARTS[k].max]));
    this.wounds = freshWounds(); this.meds = freshMeds(); this.treating = null; // bleeds, fractures and field dressings (wounds.js)
    this.vma = new ViewModelAnimator();
    this.hurt = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }; // camera jolt spring
    this.wobble = 0; this.headBob = 0;

    // Free Folk wear the player's character from the maker (Prepare -> Falconer), or Kori without one.
    this.model = buildHumanoid(this.machine ? 'terminator' : 'kori', { character: game.profile?.character });
    this.worldGuns = {}; // the gun in the body's hand, one per carried kind (shown in 3rd person and to the drone)
    if (!this.machine) addGear(this.model); // spare Sparrow cradle + whip antenna (bodyFeel.js)
    game.scene.add(this.model.root);
    game.thermal.add(this.model.root, 0.9);
    // Heavy, grounded feel: gait states (gait.js), procedural lean/bank/gear (bodyFeel.js), auto lean.
    this.gait = freshGait(); this.feel = freshFeel(!this.machine); this.autoL = freshAutoLean(); this.peekUp = 0;
    setLoad(this.feel, this.machine ? 0 : (this.loadKg || 0) - COMFORT_KG);
    this.deathS = makeSpring(...FEEL.DEATH_SPRING);
    this._gs = { inMag: 0, inX: 0, inZ: 0, vx: 0, vz: 0, target: 0, grounded: false, land: 0, stumbleK: 1 };
    this._al = { on: false, x: 0, z: 0, feetY: 0, eyeY: 0, yaw: 0, crouched: false, shoulder: 1 };
    this._mvx = 0; this._mvz = 0; this._land = 0; this._fp = false;

    this.body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y + 0.9, pos.z));
    this.collider = own(phys.world.createCollider(R.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(GROUPS.bot), this.body), 'human', this);
    this.ctl = phys.world.createCharacterController(0.05);
    this.ctl.enableAutostep(0.5, 0.2, false);
    this.ctl.enableSnapToGround(0.5);
    this.ctl.setMaxSlopeClimbAngle(52 * DEG);
    this.ctl.setApplyImpulsesToDynamicBodies(true);

    const ring = new THREE.Mesh(new THREE.RingGeometry(AURA_RADIUS - 0.15, AURA_RADIUS, 48), new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(AURA_RADIUS, 48), new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    this.aura = new THREE.Group();
    this.aura.add(ring, disc);
    this.aura.traverse((o) => { o.userData.noHeat = true; });
    game.scene.add(this.aura);

    this.vmGroup = new THREE.Group();
    this.vms = Object.fromEntries(this.weapons.map((w) => [w, buildViewModel(w)]));
    this.refitMods();
    for (const v of Object.values(this.vms)) this.vmGroup.add(v);
    this.blade = machete();
    this.blade.visible = false;
    this.vmGroup.add(this.blade);
    this.wristArm = buildWristArm();
    game.camera.add(this.wristArm);
    game.camera.add(this.vmGroup);
    this.light = new THREE.SpotLight('#fff6e0', 0, 60, 0.45, 0.5, 1.2);
    this.light.position.set(0.12, -0.08, -1.1);
    this.light.target.position.set(0, 0, -10);
    game.camera.add(this.light, this.light.target);
    // Soft fill so the weapon in your hands stays readable at night (short range: lights only the gun).
    this.vmFill = new THREE.PointLight('#cfd8e6', 0.5, 1.4, 2);
    this.vmFill.position.set(0.05, 0.15, 0.05);
    game.camera.add(this.vmFill);
    this.showWeapon();
  }

  crippled(part) { return this.parts[part] <= 0; }
  // A limb is out of action when crippled (0) or broken.
  get legsHurt() { return limbsHurt(this.parts, this.wounds, 'leg'); }
  get armsHurt() { return limbsHurt(this.parts, this.wounds, 'arm'); }

  get S() { return STANCE[this.stance]; }
  get crouch() { return this.stance !== 'stand'; }
  // Popped up over a barricade (auto lean) a crouch sits part way to standing.
  get popped() { return this.stance === 'crouch' && this.peekUp >= AUTO_LEAN.POP_EXPOSED_AT; }
  get center() { return this.pos.clone().setY(this.pos.y + (this.popped ? STANCE.stand.center : this.S.center)); }
  get eyeH() { return this.stance === 'crouch' && this.peekUp > 0 ? this.S.eye + (AUTO_LEAN.POP_EYE - this.S.eye) * this.peekUp : this.S.eye; }
  // Both hands on a hold, or on the edge while climbing up. Only the hand-bow stays out.
  get holding() { return !!(this.climb.held || this.mantle?.climb); }
  get gunAway() { return this.holding && this.weapon !== 'pistol'; }
  get eye() {
    const e = this.pos.clone().setY(this.pos.y + this.eyeH + this.peekY);
    if (this.lean) e.add(new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).multiplyScalar(this.lean * 0.5)).setY(e.y - Math.abs(this.lean) * 0.08);
    return e;
  }
  // Breathing sway (stamina.js) moves the sights: what you see is where the bolt goes.
  get forward() { return new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.pitch + this.sway.y, this.yaw + this.sway.x, 0, 'YXZ')); }
  // Where the gun points (with free aim it leads or trails the view).
  get aimDir() { return new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.pitch + this.fa.sy + this.sway.y, this.yaw + this.fa.sx + this.sway.x, 0, 'YXZ')); }
  get flatForward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  // How easy this operator is to spot (machines multiply this into their detection rate).
  visibility() {
    const sp = Math.hypot(this.vel.x, this.vel.z);
    let v = this.popped ? 1 : { stand: 1, crouch: 0.55, prone: 0.25 }[this.stance];
    v *= sp < 0.3 ? 0.6 : sp > 7 ? 1.4 : 1;
    if (this.noiseT > 0) v *= 2.2; // gunfire gives you away
    const cov = this.game.world.coverAt?.(this.pos) || { bush: 0, grass: 0 };
    v *= 1 - cov.bush;
    if (this.stance !== 'stand' && !this.popped) v *= 1 - cov.grass;
    if (this.flashlight) v *= 1.6;
    if (this.under) v *= 0.08; // under the surface: no silhouette, no heat
    else if (this.swimNow) v *= 0.45; // canal lanes: only a head in the water
    return v;
  }

  // Pick up a captured Host weapon: a fresh charge, slotted after your own guns.
  takeCaptured(k) { return HUMAN_WEAPONS[k]?.captured ? this.giveWeapon(k) : false; }
  // Put any weapon in hand with a full issue of bolts (captured ones, and debug mode's Give).
  giveWeapon(k) {
    if (this.machine || !HUMAN_WEAPONS[k]) return false;
    if (!this.weapons.includes(k)) this.weapons.push(k);
    this.ammo[k] = newAmmo(HUMAN_WEAPONS[k], this.W(k).mag);
    if (!this.vms[k]) { const v = buildViewModel(k); this.vms[k] = v; applyModVisuals(v, this.game.mods?.[k]); this.vmGroup.add(v); }
    this.weapon = k; this.reloading = 0; this.plan = null; this.swapT = 0.35 * (HUMAN_WEAPONS[k].swap || 1); this.showWeapon();
    return true;
  }
  // A captured weapon ran dry: it burns out and is only scrap now.
  burnOut(k) {
    this.weapons = this.weapons.filter((w) => w !== k);
    if (this.vms[k]) this.vms[k].visible = false;
    this.spareParts = (this.spareParts || 0) + 1;
    this.weapon = this.weapons[0] || 'pistol';
    this.swapT = 0.35; this.showWeapon();
    this.game.hud?.toast(`The ${HUMAN_WEAPONS[k].name} burns out: 1 scrap`, 1600);
    sfx.dry();
  }

  showWeapon() {
    this.fam?.drawn(this.weapon);
    for (const [k, v] of Object.entries(this.vms)) v.visible = k === this.weapon && this.meleeT <= 0;
    // The body holds the same gun the viewmodel does. Slate and hammer: empty hands.
    const wk = worldGunKind(this.weapon, this.machine);
    if (wk && !this.worldGuns[wk]) {
      const gun = this.worldGuns[wk] = buildWeapon(wk);
      gun.userData.muzzleZ = WORLD_MUZZLE_Z[wk] ?? -0.62;
      this.model.hand.add(gun);
      if (this._shadowOnly) gun.traverse((o) => o.layers.set(SHADOW_ONLY_LAYER));
    }
    this.showWorldGun();
  }
  showWorldGun() {
    const wk = this.gunAway ? null : worldGunKind(this.weapon, this.machine);
    for (const [k, gun] of Object.entries(this.worldGuns)) gun.visible = k === wk;
  }
  // Muzzle of the gun in the body's hand (3rd person shots leave from here).
  gunMuzzle(out = new THREE.Vector3()) {
    const gun = this.worldGuns[worldGunKind(this.weapon, this.machine)];
    if (!gun) return out.copy(this.eye);
    this.model.root.updateMatrixWorld();
    return gun.localToWorld(out.set(0, 0.02, gun.userData.muzzleZ));
  }
  /* Crosshair point: a ray from the camera through the screen centre. It starts where it passes the
     eye, so nothing between the shoulder camera and the body can catch it. In first person the
     camera is the eye and this is just the point you look at. */
  aimPoint(range = CAM_RIG.AIM_RANGE, out = new THREE.Vector3()) {
    const cam = this.game.camera, o = cam.position, d = cam.getWorldDirection(_aimD), e = this.eye;
    const skip = Math.max(0, (e.x - o.x) * d.x + (e.y - o.y) * d.y + (e.z - o.z) * d.z);
    _aimO.copy(o).addScaledVector(d, skip);
    const hit = raycast(_aimO, d, range, { excludeBody: this.body, filter: shotFilter(this.game) });
    return out.copy(_aimO).addScaledVector(d, hit ? hit.distance : range);
  }
  // 3rd person: is the gun's own line to the crosshair point blocked well short of it?
  aimBlockedAt(P) {
    const m = this.gunMuzzle(_aimM), d = _aimB.copy(P).sub(m), len = d.length();
    if (len < CAM_RIG.BLOCK_WARN) return false;
    const hit = raycast(m, d.divideScalar(len), len, { excludeBody: this.body, filter: shotFilter(this.game) });
    return !!hit && hit.distance < len - CAM_RIG.BLOCK_WARN;
  }
  // First person: how hard a wall in front pushes the gun in (0 clear .. 1 against it).
  tuckAt() {
    const f = this.forward, e = this.eye;
    const d = rayDist(e.x, e.y, e.z, f.x, f.y, f.z, CAM_RIG.TUCK_DIST, { excludeBody: this.body, groups: groups(0xffff, GROUP.STATIC | GROUP.PROP) });
    return d < 0 ? 0 : 1 - d / CAM_RIG.TUCK_DIST;
  }
  // Show the body on the shadow-only layer in first person: it casts a shadow but the eye can't see it.
  // Hands on a ledge or pole (arms: 'both', or 'left' with the hand-bow out): the arms stay in view.
  setShadowOnly(on, arms = null) {
    if (this._shadowOnly === on && this._arms === arms) return;
    this._shadowOnly = on; this._arms = arms;
    this.model.root.traverse((o) => { if (on) o.layers.set(SHADOW_ONLY_LAYER); else o.layers.set(0); });
    showArms(this.model, on && !!arms, arms === 'left');
  }

  setStance(s) {
    if (s === this.stance) return;
    // Need head room to stand up.
    if (STANCE[s].center > this.S.center) {
      const hit = raycast(this.pos.clone().setY(this.pos.y + 0.3), new THREE.Vector3(0, 1, 0), STANCE[s].eye + 0.2, { excludeBody: this.body });
      if (hit) return;
    }
    const t = this.body.translation();
    this.collider.setHalfHeight(STANCE[s].half);
    this.body.setTranslation({ x: t.x, y: this.pos.y + STANCE[s].center + 0.02, z: t.z }, true);
    this.stance = s;
  }

  // Look for a ledge 0.4–2.3 m above the feet just ahead: vault/mantle onto it.
  tryMantle() {
    const fwd = this.flatForward;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && sp > 1) { // running at something low: over it without stopping
      const v = this.climb.vault(new THREE.Vector3(this.vel.x / sp, 0, this.vel.z / sp), sp);
      if (v) { this.mantle = v; sfx.whoosh(0.8); this.vma.dip.kick(-0.4); return true; }
    }
    const chest = this.pos.clone().setY(this.pos.y + 1.0);
    const hit = raycast(chest, fwd, 1.3, { excludeBody: this.body }) || raycast(this.pos.clone().setY(this.pos.y + 0.5), fwd, 1.3, { excludeBody: this.body });
    if (!hit) return false;
    const over = hit.point.clone().addScaledVector(fwd, 0.45).setY(this.pos.y + 2.6);
    const down = raycast(over, new THREE.Vector3(0, -1, 0), 2.4, { excludeBody: this.body });
    if (!down) return false;
    const h = down.point.y - this.pos.y;
    if (h < 0.4 || h > 2.3) return false;
    this.mantle = { from: this.pos.clone(), to: down.point.clone(), t: 0, dur: h > 1.3 ? 0.45 : 0.3 };
    sfx.whoosh(0.8); this.vma.dip.kick(-0.6);
    return true;
  }

  // The hands caught something, or gave out (climb.js).
  onHold() { sfx.ladder(); this.vma.dip.kick(-0.3); this.game.input.rumble(0.2, 60); }
  onSlip() { this.game.hud?.toast('Your hands give out', 1200); this.game.input.rumble(0.5, 150); }

  // Grapnel line (gadgets.js). mode 'reel': pulled to the anchor b, then vault the ledge if there is one.
  // mode 'zip': hang from a line a→b and slide down it under gravity. Jump lets go either way.
  startRope(mode, a, b) {
    this.rope = { mode, a: a.clone(), b: b.clone(), t: 0, s: 0, v: mode === 'zip' ? 3 : 0, stuck: 0 };
    this.mantle = null; this.climbing = null; this.slideT = 0;
    if (this.stance !== 'stand') this.setStance('stand');
    sfx.whoosh(1);
  }

  ropeStep(dt, inp) {
    const r = this.rope, g = this.game;
    r.t += dt;
    const let_go = (vel, vy) => { this.rope = null; this.vel.copy(vel); this.vy = vy; g.gadgets?.ropeDone?.(this); };
    if (inp.jump && r.t > 0.15) { let_go(this.vel.clone(), 4); return; }
    if (r.mode === 'reel') {
      const hand = this.pos.clone().setY(this.pos.y + 1.5), to = r.b.clone().sub(hand), d = to.length();
      if (d < 1.3 || r.t > 4) { let_go(new THREE.Vector3(), 2); this.tryMantle(); return; }
      const sp = Math.min(14, 4 + r.t * 30);
      to.multiplyScalar(sp / d);
      this.ctl.computeColliderMovement(this.collider, { x: to.x * dt, y: to.y * dt, z: to.z * dt }, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, (c) => {
        const o = g.ownerOf(c); return !o || (o.type !== 'bot' && o.type !== 'grenade' && o.type !== 'bomb' && o.type !== 'kit');
      });
      const mv = this.ctl.computedMovement(), got = Math.hypot(mv.x, mv.y, mv.z);
      // Hard against the wall below the anchor: try to vault; if that fails, hang and climb the line.
      if (got < sp * dt * 0.25) { if (this.tryMantle()) { this.rope = null; g.gadgets?.ropeDone?.(this); return; } if ((r.stuck += dt) > 0.6) { let_go(new THREE.Vector3(), 0); return; } } else r.stuck = 0;
      const t = this.body.translation(), next = { x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z };
      this.body.setNextKinematicTranslation(next);
      this.pos.set(next.x, next.y - this.S.center, next.z);
      this.vel.set(to.x, 0, to.z); this.vy = to.y; this.grounded = false;
      this.moved = sp;
      return;
    }
    // Zipline: the hand rides the line; the body hangs 1.9 m below it.
    const ab = r.b.clone().sub(r.a), len = ab.length(), dir = ab.multiplyScalar(1 / len);
    r.v = Math.min(17, Math.max(2, r.v + (-dir.y * 9.81 - 0.6) * dt));
    r.s += r.v * dt;
    if (r.s >= len - 1.2) { let_go(new THREE.Vector3(dir.x, 0, dir.z).multiplyScalar(r.v * 0.6), Math.min(0, dir.y * r.v * 0.3)); return; }
    const hand = r.a.clone().addScaledVector(dir, r.s), p = hand.setY(hand.y - 1.9);
    // A roof or the ground under the feet ends the ride (trees and poles just brush past).
    const below = raycast(p.clone().setY(p.y + 0.4), new THREE.Vector3(0, -1, 0), 0.45, { excludeBody: this.body });
    if (below && r.s > 1.5 && (!below.owner || below.owner.type === 'building')) { let_go(new THREE.Vector3(dir.x, 0, dir.z).multiplyScalar(r.v * 0.5), 0); return; }
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.S.center, z: p.z });
    this.pos.copy(p);
    this.vel.copy(dir).multiplyScalar(r.v); this.vy = 0; this.grounded = false; this.moved = r.v;
    if (Math.random() < dt * 6) sfx.slide?.();
  }

  // A ladder you can grab: at its foot / along it ('side'), or from the landing at its top ('top').
  nearLadder() {
    let top = null;
    for (const l of this.game.world.ladders || []) {
      if (l.locked) continue; // the Host has grilled its foot (droneJobs.js LadderLocks)
      const dx = this.pos.x - l.base.x, dz = this.pos.z - l.base.z;
      if (dx * dx + dz * dz < 0.81 && this.pos.y > l.base.y - 0.4 && this.pos.y < l.top - 0.3) return { l, at: 'side' };
      if (Math.abs(this.pos.y - l.roof.y) < 0.5 && Math.hypot(this.pos.x - l.roof.x, this.pos.z - l.roof.z) < 1.5) top = { l, at: 'top' };
    }
    return top;
  }

  // Ladders: walk into one facing the wall to grab it; forward/back climbs. Jump pushes off, strafe or
  // crouch lets go, back at the bottom steps off, the top puts you on the landing. Walking from the
  // landing toward the ladder climbs back down. Returns true while it owns movement this frame.
  ladderStep(dt, inp, move, active) {
    this.ladderCd = Math.max(0, (this.ladderCd || 0) - dt);
    const put = (p) => { this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.S.center, z: p.z }); this.pos.copy(p); this.vy = 0; this.vel.set(0, 0, 0); };
    const off = (push, vy = 0) => { this.climbing = null; this.ladderCd = 0.6; this.vel.copy(push); this.vy = vy; };
    if (!this.climbing) {
      if (!active || this.mantle || this.ladderCd > 0) return false;
      const near = this.nearLadder();
      if (!near) return false;
      const l = near.l, fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      if (near.at === 'side') {
        if (!(inp.moveY > 0.3 && fwd.dot(l.normal) < -0.25)) return false;
        this.climbing = l;
      } else {
        const to = new THREE.Vector3(l.base.x - this.pos.x, 0, l.base.z - this.pos.z);
        if (move.lengthSq() < 1 || to.lengthSq() < 1e-4 || move.clone().normalize().dot(to.normalize()) < 0.6) return false;
        this.climbing = l;
        this.ladderDown = true; // keep walking "forward" to go down until you let go of the stick
        put(new THREE.Vector3(l.base.x, l.top - 0.6, l.base.z));
        this.yaw = Math.atan2(l.normal.x, l.normal.z); // face the wall
        return true;
      }
    }
    const l = this.climbing;
    this.setStance('stand');
    if (inp.jump) { off(l.normal.clone().multiplyScalar(3.5), 3.2); return false; }
    if (inp.crouchPressed) { off(l.normal.clone().multiplyScalar(0.8)); return false; }
    if (Math.abs(inp.moveX) > 0.6) {
      const side = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).multiplyScalar(Math.sign(inp.moveX));
      off(side.multiplyScalar(2.5).addScaledVector(l.normal, 1.5));
      return false;
    }
    if (this.ladderDown && inp.moveY < 0.1) this.ladderDown = false;
    const climb = this.ladderDown ? -inp.moveY : inp.moveY;
    const y = this.pos.y + climb * 3.2 * dt;
    if (Math.floor(y / 0.45) !== Math.floor(this.pos.y / 0.45)) sfx.ladder(); // a rung under each hand
    if (y >= l.top) { put(l.roof.clone()); this.climbing = null; this.ladderCd = 0.6; return true; }
    if (y <= l.base.y) {
      if (climb < 0) { this.ladderDown = false; put(new THREE.Vector3(l.base.x, l.base.y, l.base.z).addScaledVector(l.normal, 0.4)); this.climbing = null; this.ladderCd = 0.6; return true; }
      put(new THREE.Vector3(l.base.x, l.base.y, l.base.z)); return true;
    }
    put(new THREE.Vector3(l.base.x, y, l.base.z));
    return true;
  }

  // inp: human axes; active = player is controlling the human (not the drone).
  update(dt, inp, active, firstPerson) {
    this.freeAim = (this.game.aimStyle ?? 'bodycam') === 'bodycam' && firstPerson && !this.vehicle;
    { // Weapon inertia: the drawn gun chases its offset on an underdamped spring (overshoot, settle).
      const F = this.fa;
      if (!this.freeAim) { F.x = F.y = 0; }
      const k = mix(140, 220, this.ads), c = 2 * Math.sqrt(k) * mix(0.8, 0.95, this.ads); // near-critically damped: no wobble
      F.vx += (k * (F.x - F.sx) - c * F.vx) * dt; F.vy += (k * (F.y - F.sy) - c * F.vy) * dt;
      F.sx += F.vx * dt; F.sy += F.vy * dt;
      const ch = this.freeAim ? 1 - this.ads : 0; // chest cam: the camera sits low, so the gun rides high in frame
      this.vmGroup.rotation.set(F.sy, F.sx, -F.sx * 0.6, 'YXZ');
      this.vmGroup.position.set(-0.02 * ch, 0.085 * ch, 0.02 * ch);
    }
    const g = this.game;
    this.hurtT += dt; this.noiseT = Math.max(0, this.noiseT - dt);
    this.flash = Math.max(0, this.flash - dt * 2);
    // Open bleeds drain HP until they are dressed (a light one clots after a while), and stop you healing.
    const bleed = this.alive ? bleedTick(this.wounds, dt) : 0;
    if (bleed > 0) {
      this.hp -= bleed * dt;
      g.stats.damageTaken = (g.stats.damageTaken || 0) + bleed * dt;
      if (this.hp <= 0) { this.hp = 0; this.alive = false; g.onHumanDown(this, 'Bled out'); }
    }
    if (this.alive && this.hurtT > 6 && bleed <= 0) {
      this.hp = Math.min(this.maxHp, this.hp + 6 * dt * this.healK);
      // Wounded parts heal slowly; crippled ones (0) need the ammo crate's med kit.
      for (const k in this.parts) if (this.parts[k] > 0) this.parts[k] = Math.min(BODY_PARTS[k].max, this.parts[k] + 3 * dt);
    }
    if (!this.alive) { // topple on a spring (a small bounce, no ragdoll)
      this.vmGroup.visible = false;
      this.model.root.rotation.x = Math.max(-Math.PI / 2 * 1.04, springStep(this.deathS, Math.min(dt, 1 / 20), -Math.PI / 2));
      this.model.root.visible = true; return;
    }
    if (this.vehicle) return this.seated(dt, inp, active);

    let move = new THREE.Vector3();
    const wish = new THREE.Vector3(); // where the player pushes, flat, length 0..1
    if (!active && this.climb.held) this.climb.letGo();
    const held = !!this.climb.held;
    const wl = g.world.waterLevelAt(this.pos.x, this.pos.z);
    const swimming = wl - this.pos.y > 1.3;
    this.swimNow = swimming;
    // Breath: the head under the surface drains it in ~20 s; then you drown.
    const under = this.pos.y + 1.55 < wl;
    this.under = under;
    this.breath = Math.max(0, Math.min(1, (this.breath ?? 1) + (under ? -dt / 20 : dt / 2.5)));
    if (under && this.breath <= 0) this.damage(10 * dt, 'drowned', { part: 'torso' });
    // Stamina: sprinting, climbing, jumping spend it; weight shrinks it and slows it coming back.
    tickStamina(this.st, dt, { sprinting: this.sprinting, climbing: !!(this.climbing || this.rope), hanging: !!this.climb.held, moving: (this.moved || 0) > 0.5, kg: this.machine ? 0 : this.loadKg });
    this.swayT += dt;
    if (this.alive && !this.vehicle && !this.machine) {
      const sw = swayAt(this.st, this.swayT, { ads: 0.25 + 0.75 * this.ads, stance: this.stance, kg: this.loadKg }), fk = this.fam?.sway(this.weapon) ?? 1;
      sw.yaw *= fk; sw.pitch *= fk;
      this.sway.x = sw.yaw * DEG; this.sway.y = sw.pitch * DEG;
      // Heavy breathing once tired, one breath per cycle: you hear yourself run out.
      const br = breathing(this.st), n = Math.floor(this.swayT * br.rate);
      if (n !== this.breathN) { this.breathN = n; if (br.tired > 0.35 && !under) sfx.breathe(br.tired); }
    } else { this.sway.x = this.sway.y = 0; }
    if (swimming !== !!this.wasSwim) { if (swimming) sfx.splash(Math.min(1.5, 0.5 + Math.abs(this.vy) / 6)); this.wasSwim = swimming; }
    if (active) {
      // Aiming down sights narrows the FOV 75° -> 45°: scale look speed to match so the view
      // does not swim and overshoot while zoomed.
      // adsSens scales the FOV-matched speed (1 = exact match); default 1.5 feels livelier.
      const adsK = Math.min(1.6, (Math.tan(22.5 * DEG) / Math.tan(37.5 * DEG)) * (g.adsSens ?? 1.5));
      const zoom = 1 + (adsK - 1) * this.ads;
      if (this.freeAim) {
        // The gun moves first inside a small deadzone; the view turns only while the gun is pushed
        // against its edge, so the view never keeps sliding after you stop moving the mouse. The
        // gun drifts back to centre on its own (the view stays put).
        // On a stick the gun-first deadzone reads as lag (the view waits while the gun crosses it): shrink it.
        const padDz = inp.padLook ? 0.3 : 1;
        const F = this.fa, dzX = mix(3, 0.6, this.ads) * DEG * padDz, dzY = mix(2, 0.5, this.ads) * DEG * padDz;
        F.x -= inp.lookX * zoom; F.y -= inp.lookY * zoom;
        const idle = Math.abs(inp.lookX) + Math.abs(inp.lookY) < 1e-5;
        const ck = 1 - Math.exp(-dt * (idle ? mix(2.5, 10, this.ads) : mix(0.6, 6, this.ads)));
        F.x -= F.x * ck; F.y -= F.y * ck;
        if (Math.abs(F.x) > dzX) { this.yaw += F.x - Math.sign(F.x) * dzX; F.x = Math.sign(F.x) * dzX; }
        if (Math.abs(F.y) > dzY) { this.pitch += F.y - Math.sign(F.y) * dzY; F.y = Math.sign(F.y) * dzY; }
        this.pitch = clamp(this.pitch, -85 * DEG, 85 * DEG);
      } else {
        this.yaw -= inp.lookX * zoom;
        this.pitch = clamp(this.pitch - inp.lookY * zoom, -85 * DEG, 85 * DEG);
      }
      // Stance: crouch hold/toggle, prone toggle, slide from a sprint.
      const toggle = g.crouchMode === 'toggle';
      const edge = !held && inp.crouchPressed && this.grounded && !this.sprinting && !this.mantle && !swimming; // climb down over it, or swing under the beam
      if (edge && inp.moveY ** 2 + inp.moveX ** 2 > 0.09) wish.set(inp.moveX, 0, -inp.moveY).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
      if (held || (edge && (this.climb.swingUnder() || this.climb.dropDown(wish)))) { /* hanging: crouch lets go (climb.js) */ }
      else if (inp.prone) this.setStance(this.stance === 'prone' ? 'stand' : 'prone');
      else if (inp.crouchPressed && this.sprinting && this.grounded) { this.slideT = 0.9; sfx.slide(); this.setStance('crouch'); this.vel.setLength(Math.max(this.vel.length(), SLIDE)); }
      else if (toggle && inp.crouchPressed) this.setStance(this.stance === 'crouch' ? 'stand' : 'crouch');
      else if (!toggle && this.stance !== 'prone' && this.slideT <= 0) this.setStance(inp.crouch ? 'crouch' : 'stand');
      if (swimming && this.stance !== 'stand') this.setStance('stand');
      { // Auto lean while aiming next to cover (autoLean.js); Q/E always wins.
        const L = this._al, sp0 = this.moved || 0;
        L.on = !inp.lean && this.ads > 0.2 && sp0 < AUTO_LEAN.MAX_SPEED && this.grounded && !this.sprinting && this.slideT <= 0 && this.stance !== 'prone'
          && !this.climbing && !this.mantle && !this.rope && !swimming && !this.vehicle;
        L.x = this.pos.x; L.z = this.pos.z; L.feetY = this.pos.y; L.eyeY = this.pos.y + this.S.eye; L.yaw = this.yaw;
        L.crouched = this.stance === 'crouch'; L.shoulder = g.shoulder ?? 1;
        autoLeanStep(this.autoL, dt, L, this._probe ||= (ox, oy, oz, dx, dz, max, n) => rayDist(ox, oy, oz, dx, 0, dz, max, { excludeBody: this.body, groups: groups(0xffff, GROUP.STATIC | GROUP.PROP) }, n));
        this.peekUp = this.stance === 'crouch' ? this.autoL.pop : 0;
      }
      this.lean += ((inp.lean || this.autoL.lean) - this.lean) * Math.min(1, 10 * dt);
      const legs = this.legsHurt;
      const hare = this.cyber.has('hare-tendons');
      const sprint = inp.sprint && inp.moveY > 0.3 && this.stance === 'stand' && this.ads < 0.5 && this.gait.state !== STUMBLE && (legs === 0 || hare) && (this.machine || canSprint(this.st));
      const wade = swimming ? 0 : Math.min(1, Math.max(0, (wl - this.pos.y) / 1.2)); // knee to chest deep
      if (wade > 0.15 && this.stance === 'prone') this.setStance('crouch');
      const speed = (swimming ? 2.5 : sprint ? SPRINT_SPEED * (hare ? 1.15 : 1) : this.S.speed) * (hare ? [1, 0.85, 0.85] : [1, 0.7, 0.5])[legs] * this.speedK * (1 - 0.5 * wade);
      this.wetT = wade > 0.1 || swimming ? 6 : Math.max(0, (this.wetT || 0) - dt); // wet boots squelch for a while
      move.set(inp.moveX, 0, -inp.moveY);
      if (move.lengthSq() > 1) move.normalize();
      wish.copy(move.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw));
      move.multiplyScalar(speed * (this.ads > 0.5 ? 0.7 : 1));
      this.sprinting = sprint && move.lengthSq() > 1 && !this.climb.held && !this.climb.balancing;
      { const G = this._gs; G.inMag = Math.min(1, Math.hypot(inp.moveX || 0, inp.moveY || 0)); G.inX = move.x; G.inZ = move.z; G.target = speed; }
      this.lateJ = this.grounded ? LATE_JUMP : Math.max(0, this.lateJ - dt);
      this.earlyJ = inp.jump && !held && !this.rope && !this.climbing ? EARLY_JUMP : Math.max(0, this.earlyJ - dt);
      const early = !inp.jump && this.earlyJ > 0 && this.grounded; // pressed just before touching down
      if ((inp.jump || early) && !this.mantle && !this.climb.held && this.legsHurt < 2) {
        if (this.stance !== 'stand') { this.setStance('stand'); this.earlyJ = 0; }
        else if (this.tryMantle()) { spend(this.st, STAMINA.mantle); this.earlyJ = 0; }
        else if ((this.lateJ > 0 || swimming) && (swimming || this.machine || canJump(this.st))) {
          if (!swimming && !this.machine) spend(this.st, STAMINA.jump);
          this.vy = swimming ? 3 : 5.6 * (this.cyber.has('spring-shanks') ? 1.2 : 1); this.grounded = false; this.jumped = true;
          this.lateJ = this.earlyJ = 0;
        }
      }
    } else { this.lean *= 0.8; this._gs.inMag = 0; this.peekUp = 0; }

    if (!active && this.climbing) this.climbing = null;
    if (this.rope && (!active || !this.alive || this.vehicle)) { this.rope = null; this.game.gadgets?.ropeDone?.(this); }
    if (this.rope) {
      this.ropeStep(dt, inp);
    } else if (this.mantle) {
      const m = this.mantle;
      m.t += dt / m.dur;
      const k = Math.min(1, m.t);
      const p = mantlePath(m, k);
      this.body.setNextKinematicTranslation({ x: p.x, y: p.y + this.S.center, z: p.z });
      this.pos.copy(p);
      this.vy = 0; this.vel.set(0, 0, 0);
      if (k >= 1) { this.mantle = null; if (m.exit) this.vel.copy(m.exit); } // a vault keeps its speed
    } else if (this.climb.held) {
      this.climb.step(dt, inp, wish);
    } else if (this.ladderStep(dt, inp, move, active)) {
      // on a ladder
    } else {
      if (this.slideT > 0) {
        this.slideT -= dt;
        const sp = this.vel.length();
        if (sp > 0.1) this.vel.setLength(Math.max(0, sp - 9 * dt));
        if (this.slideT <= 0 || sp < 3) this.slideT = 0;
      } else {
        // Weight: a heavy kit is slow to get going and slow to stop (stamina.js groundAccel).
        const acc = this.grounded ? groundAccel(this.machine ? 0 : this.loadKg) : 3;
        if (GAIT.AFFECTS_MOVE && this.gait.brake && this.grounded) {
          // Pivot: plant and shed speed before pushing off the new way (gait.js).
          const sp = Math.hypot(this.vel.x, this.vel.z), k = sp > 1e-3 ? Math.max(0, sp - GAIT.PIVOT_DECEL * dt) / sp : 0;
          this.vel.x *= k; this.vel.z *= k;
        } else {
          const sk = GAIT.AFFECTS_MOVE ? this.gait.speedK : 1; // a hard landing slows you for a moment
          this.vel.x += (move.x * sk - this.vel.x) * Math.min(1, acc * dt);
          this.vel.z += (move.z * sk - this.vel.z) * Math.min(1, acc * dt);
        }
        if (this.grounded && active && this.stance !== 'prone') this.climb.balance(wish); else this.climb.balancing = false;
      }
      this.vy -= 9.81 * dt * (swimming ? 0.2 : 1);
      // Crouch held while swimming dives (down to ~3 m); let go and you bob back up.
      this.diving = swimming && !!inp.crouch && active;
      if (swimming) { this.vy += (wl - (this.diving ? 3.4 : 1.4) - this.pos.y) * 3 * dt; this.vy *= 0.9; }
      const desired = { x: this.vel.x * dt, y: this.vy * dt, z: this.vel.z * dt };
      // Riding a Raft Hull: the deck carries you (and you weigh it down a little).
      const deck = this.rideBot?.alive ? this.rideBot : null;
      if (!deck) this.rideFrom = null;
      if (deck) {
        const dp = deck.body.translation();
        if (this.rideFrom) { desired.x += dp.x - this.rideFrom.x; desired.z += dp.z - this.rideFrom.z; if (dp.y > this.rideFrom.y) desired.y += dp.y - this.rideFrom.y; }
        this.rideFrom = { x: dp.x, y: dp.y, z: dp.z };
        deck.body.applyImpulseAtPoint({ x: 0, y: -3 * 9.81 * dt, z: 0 }, { x: this.pos.x, y: this.pos.y, z: this.pos.z }, true);
      }
      this.ctl.computeColliderMovement(this.collider, desired, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, (c) => {
        const o = g.ownerOf(c); return !o || ((o.type !== 'bot' || !!o.ref?.P?.frame?.barge) && o.type !== 'grenade' && o.type !== 'bomb');
      });
      const mv = this.ctl.computedMovement();
      const wasGrounded = this.grounded, impact = -this.vy;
      this.grounded = this.ctl.computedGrounded();
      if (this.grounded && !wasGrounded && !swimming && impact > 3) {
        this._land = impact; feelLand(this.feel, impact);
        this.vma.land(impact);
        sfx.land(impact / 8);
        this.hurt.vx -= Math.min(0.8, impact * 0.04);
        if (impact > 10 && !this.cyber.has('spring-shanks')) this.damage((impact - 10) * 7, 'Fell', { part: 'legs' });
      }
      if (this.grounded && this.vy < 0) this.vy = 0;
      // What are we standing on? (a barge deck carries us next frame)
      this.rideBot = null;
      if (this.grounded) { const hit = raycast(this.pos.clone().setY(this.pos.y + 0.15), new THREE.Vector3(0, -1, 0), 0.5, { excludeBody: this.body }); if (hit?.owner?.type === 'bot' && hit.owner.ref?.P?.frame?.barge) this.rideBot = hit.owner.ref; }
      const t = this.body.translation();
      const next = { x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z };
      this.body.setNextKinematicTranslation(next);
      this.pos.set(next.x, next.y - this.S.center, next.z);
      this.moved = Math.hypot(mv.x, mv.z) / Math.max(dt, 1e-3);
      this._mvx = mv.x / Math.max(dt, 1e-3); this._mvz = mv.z / Math.max(dt, 1e-3);
      if (active && !this.grounded && !swimming && this.climb.tryGrab(dt, wish)) { this.sprinting = false; this.airT = 0; }
    }
    { // Gait states from what the body actually did this frame (gait.js).
      const G = this._gs;
      if (this.rope || this.mantle || this.climbing || this.climb.held) { this._mvx = this._mvz = 0; }
      G.vx = this._mvx; G.vz = this._mvz; G.grounded = this.grounded && !this.swimNow; G.land = this._land;
      G.stumbleK = this.cyber.has('spring-shanks') ? 0.5 : 1;
      gaitStep(this.gait, dt, G);
      this._land = 0;
    }
    if (this.pos.y < -40) this.damage(999, 'Fell');

    // Weapons.
    this.cool -= dt; this.swapT -= dt;
    this.bloom = Math.max(0, this.bloom - dt * 4);
    this.recoilKick = Math.max(0, this.recoilKick - dt * 10);
    if (g.adsMode === 'toggle') { if (inp.aim && !this._aimPrev) this.aimLatch = !this.aimLatch; if (this.sprinting || this.reloading > 0 || !active) this.aimLatch = false; }
    this._aimPrev = inp.aim;
    // The hack deck has no sights: holding Fire (or aim) raises the slate up close to read it.
    const aimWant = !this.swimNow && !(this.climb.held && this.weapon !== 'pistol') && this.weapon !== 'hammer' && (this.weapon === 'hack' ? inp.fire || inp.aim : g.adsMode === 'toggle' ? this.aimLatch : inp.aim);
    this.ads += ((active && aimWant && !this.sprinting && this.slideT <= 0 && this.reloading <= 0 ? 1 : 0) - this.ads) * Math.min(1, 14 * dt);
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading > 0 && this.reloadMax) this.reloadP = 1 - this.reloading / this.reloadMax; else this.reloadP = -1;
      if (this.reloading <= 0) this.finishReload();
    }
    this.tickDroppedMags(dt);
    if (this.meleeT > 0) {
      const before = this.meleeT;
      this.meleeT -= dt / (this.fam?.time(this.meleeKind) ?? 1);
      if (before > 0.32 && this.meleeT <= 0.32) this.meleeHit();
      if (this.meleeT <= 0) this.showWeapon();
    }
    this.tickHeal(dt);
    this.cyberTick(dt);
    if (active && !this.climbing && !this.mantle && this.healT <= 0) this.handleWeapons(inp, dt);
    else { this.rHold = -1; this.packT = 0; this.checkHold = 0; }

    // Body model.
    const sp = this.moved || 0;
    this.anim.move = Math.min(1, sp / 2);
    this.anim.run = sp > 6;
    this.anim.phase += dt * Math.min(sp, 8) * (this.anim.run ? 2.0 : 3.2);
    this.anim.pilot = g.controlMode === 'drone' && g.gogglesOn;
    this.anim.crouch = this.stance === 'crouch';
    this.anim.aim = 1;
    // Working something with both hands (prying a cage lock): set each frame by interactions().
    this.workT = Math.max(0, (this.workT || 0) - dt);
    this.anim.work = Math.max(0, Math.min(1, (this.anim.work || 0) + (this.workT > 0 ? 6 : -6) * dt));
    this.anim.workPh = (this.anim.workPh || 0) + dt * 11;
    if (this._gunAway !== this.gunAway) { this._gunAway = this.gunAway; this.showWorldGun(); }
    // Move poses (poses.js): crawl, slide, vault, ladder, rope, jump/fall; hands on a ledge or pole: climbPose.js.
    const clip = clipFor(this);
    if (clip) { this.anim.clipP = clip[1]; this.anim.clipDt = dt; }
    this.anim.freeHand = this.holding && !this.gunAway;
    this.airT = this.grounded || this.climbing || this.mantle || this.rope || this.climb.held ? 0 : (this.airT || 0) + dt;
    const ps = stepPose(this._pose ||= { pose: null, k: 0 }, this.vehicle || this.anim.pilot ? null : pickPose({ stance: this.stance, slide: this.slideT > 0, mantle: !!this.mantle, climbing: !!this.climbing, rope: !!this.rope || !!this.climb.held, hold: clip?.[0], airT: this.airT, vy: this.vy, swim: this.swimNow }), dt);
    this.anim.pose = ps.pose; this.anim.poseK = ps.k;
    this.anim.mantleT = this.mantle?.t || 0;
    this.anim.climbPh = (this.pos.y / 0.45) * Math.PI;
    this.anim.t = (this.anim.t || 0) + dt;
    this.anim.rootX = this.stance === 'prone' ? -1.45 : 0;
    // Procedural feel on top of the pose: lean, bank, knees giving, gear sway (bodyFeel.js).
    const fk = this.stance === 'prone' ? 0 : (this.crouch ? FEEL.CROUCH_K : 1) * (1 - this.ads * (1 - FEEL.ADS_K));
    feelTick(this.feel, dt, this._mvx, this._mvz, this.yaw, this.gait, fk);
    feelPose(this.feel, this.anim);
    this.anim.crouchK = this.stance === 'crouch' ? 1 - this.peekUp * (AUTO_LEAN.POP_EYE - STANCE.crouch.eye) / (STANCE.stand.eye - STANCE.crouch.eye) : 0;
    // Holding on, the body faces the wall while the view stays free; on the ground the feet stay planted
    // until the view has turned far enough to step after it (turnFeet.js).
    const face = this.climb.facing, L = this.climb.held?.kind === 'ledge' ? this.climb.held : null;
    if (face !== null) this.faceYaw = face;
    this.holdK += ((face !== null ? 1 : 0) - this.holdK) * (1 - Math.exp(-14 * dt));
    if (this.holdK < 0.01 && face === null) this.holdK = 0;
    const off = angleTo(this.yaw, this.faceYaw) * this.holdK;
    this.bodyYaw = this.yaw + off;
    this.anim.look = clamp(-off, -1.2, 1.2);
    // On a ledge the eye peeks just over the edge, so you see your hands and what is up there.
    const peek = L ? Math.max(0, L.edge.y + 0.12 - this.pos.y - this.eyeH) * (L.leap && L.t < 1 ? 1 - Math.sin(L.t * Math.PI) : 1) : 0;
    this.peekY += (peek - this.peekY) * (1 - Math.exp(-12 * dt));
    if (this.peekY < 1e-3 && !L) this.peekY = 0;
    const T = turnFeet(this.turn, dt, this.yaw, sp < 0.4 && this.grounded && !this.holding && !ps.pose && !this.anim.pilot && this.stance !== 'prone', this.ads);
    this.anim.twist = T.twist; this.anim.turnStep = T.step;
    const m = this.model;
    m.root.position.copy(this.pos);
    m.root.rotation.set(this.stance === 'prone' ? -1.45 : 0, this.bodyYaw, this.lean * -0.25 + feelRoll(this.feel), 'YXZ');
    if (this.stance === 'prone') m.root.position.y += 0.2;
    poseHumanoid(m, this.anim);
    if (clip) { const H = handTargets(this, this._hands ||= {}); plantHands(m, H.p, H.k, this.anim.freeHand); }
    feelGear(this.feel, m.gear);
    this._fp = !!firstPerson;
    m.root.visible = true;
    this.setShadowOnly(!!firstPerson, clip ? (this.gunAway ? 'both' : 'left') : null); // first person: your shadow, not the inside of your head
    this.aura.position.set(this.pos.x, this.pos.y + 0.05, this.pos.z);
    this.aura.visible = !!g.bot && !firstPerson; // visible from the drone or in 3rd person, not around your own feet
    this.aura.children[0].material.opacity = 0.35 + Math.sin(performance.now() / 300) * 0.15;

    // View model: recoil springs, look sway, walk/sprint bob, landing dip, reload, swap.
    this.vmGroup.visible = firstPerson && !this.gunAway;
    const vm = this.vms[this.weapon];
    this.vma.update(vm, {
      kind: this.weapon, dt, ads: this.ads, lookX: active ? inp.lookX : 0, lookY: active ? inp.lookY : 0,
      speed: sp, grounded: this.grounded, sprinting: this.sprinting, crouch: this.crouch,
      reload: this.reloading > 0 ? this.reloadP ?? 0 : -1, thumb: this.reloading > 0 && this.plan?.kind === 'thumb', magCheck: this.checkHold > 0, swap: Math.max(0, this.swapT / 0.35),
      check: performance.now() - (g.checkT || -1e9) < 1600, heal: this.healT > 0,
      tuck: firstPerson ? this.tuckAt() : 0,
      steady: 1 + (this.cyber.has('steady-servos') ? 0 : this.armsHurt * 0.8) + (this.crippled('head') ? 0.6 : 0) + (this.hp < 30 ? 0.5 : 0),
    });
    // Watch check: the left forearm swings up from below, face turned to the eye.
    const ck = this.vma.checkK || 0;
    this.wristArm.visible = firstPerson && ck > 0.02;
    if (this.wristArm.visible) {
      const e = 1 - (1 - ck) ** 3;
      this.wristArm.position.set(-0.13 + 0.08 * e, -0.42 + 0.36 * e, -0.3);
      this.wristArm.rotation.set(0.4 + 0.45 * e, 0.25, 0.3 - 0.3 * e, 'YXZ');
    }
    // Head bob (limp with a crippled leg) and the hurt-camera spring.
    const moving = this.grounded ? Math.min(1, sp / 4.6) : 0;
    this.headBob += dt * sp * 1.9;
    // Footsteps on each down-beat of the bob: soft when crouched, silent prone, heavy sprinting.
    const stepN = Math.floor(this.headBob / Math.PI);
    if (stepN !== this.stepN) {
      this.stepN = stepN;
      if (this.grounded && sp > 0.8 && this.stance !== 'prone') feelStep(this.feel, this.sprinting ? 1.6 : 1);
      if (this.grounded && sp > 0.8 && this.stance !== 'prone' && firstPerson !== undefined) sfx.step((this.sprinting ? 1.3 : this.crouch ? 0.45 : 0.85) * Math.min(1.2, 0.4 + (this.loadKg || 8) / 14), wl - this.pos.y > 0.05);
    }
    if (this.jumped) { this.jumped = false; sfx.jump(); }
    const calm = (1 - this.ads * 0.75) * (this.freeAim ? 0.5 : 1); // chest cam: keep head bob gentle
    this.camBob = (Math.sin(this.headBob * 2) * 0.022 * (this.sprinting ? 1.6 : 1) - Math.max(0, Math.sin(this.headBob)) * 0.05 * this.legsHurt) * moving * calm;
    this.camRoll = Math.sin(this.headBob) * 0.008 * moving * calm * (this.sprinting ? 1.5 : 1);
    const H = this.hurt;
    for (const ax of ['x', 'y', 'z']) { const v = 'v' + ax; H[v] += (-70 * H[ax] - 11 * H[v]) * dt; H[ax] += H[v] * dt; }
    this.wobble += dt;
    if (this.meleeT > 0) {
      const k = 1 - this.meleeT / 0.5;
      this.blade.position.set(0.18 - k * 0.3, -0.1 + Math.sin(k * Math.PI) * 0.08, -0.3);
      this.blade.rotation.set(-0.3 + k * 0.6, 0.9 - k * 1.8, -0.4);
    }
    this.light.intensity = this.flashlight && this.game.controlMode !== 'drone' ? 40 : 0;
  }

  swing() { this.meleeT = 0.5; this.meleeKind = this.weapon === 'hammer' ? 'hammer' : 'machete'; this.fam?.drawn(this.meleeKind); }
  // An attack taught something: say so when it reached a new level.
  learn(k, xp, hit) {
    const now = this.fam?.earn(k, xp, hit);
    if (now) { this.game.hud?.toast(`${HUMAN_WEAPONS[k]?.name || 'Machete'}: ${now}`, 1600); this.game.saveFamiliarity?.(); }
  }

  handleWeapons(inp, dt = 1 / 60) {
    const g = this.game;
    // While a hack session is open, 1-3 answer the terminal instead of switching weapons.
    const deck = g.deck;
    if (this.weapon === 'hack' && deck?.active && (inp.weapon1 || inp.weapon2 || inp.weapon3)) {
      deck.choose(inp.weapon1 ? 1 : inp.weapon2 ? 2 : 3);
      inp = { ...inp, weapon1: false, weapon2: false, weapon3: false };
    }
    if (inp.swap || inp.weapon1 || inp.weapon2 || inp.weapon3 || inp.weapon4) {
      const W = this.weapons;
      const next = inp.weapon4 && W.includes('hammer') ? 'hammer' : inp.weapon1 ? W[0] : inp.weapon2 ? W[1] : inp.weapon3 ? W[2] : W[(W.indexOf(this.weapon) + 1) % W.length];
      if (next !== this.weapon) { this.weapon = next; this.reloading = 0; this.plan = null; this.rHold = -1; this.magKnown = false; this.swapT = 0.35 * (this.W(next).swap || 1) * (this.fam?.time(next) ?? 1); this.showWeapon(); sfx.swap(); }
    }
    if (inp.check) g.checkT = performance.now(); // diegetic HUD: look over your mag and yourself
    if (inp.flashlight) { if (this.machine) { g.redVision = !g.redVision; sfx.beep(); } else this.flashlight = !this.flashlight; }
    if (inp.melee && this.meleeT <= 0) {
      this.swing();
      if (this.weapon !== 'hammer') { for (const v of Object.values(this.vms)) v.visible = false; this.blade.visible = true; }
      sfx.slash();
    }
    if (this.meleeT > 0) return;
    this.blade.visible = false;
    const W = this.W(this.weapon), a = this.ammo[this.weapon];
    if (inp.reload && this.weapon === 'hack' && g.deck) g.deck.togglePause();
    if (inp.reload && W.bolt && a.mag >= W.mag && g.crossbow) g.crossbow.cycle();
    if (a.mags) this.magControls(inp, W, a, dt);
    else if (inp.reload && this.reloading <= 0 && a.mag < W.mag && a.reserve > 0) this.startReload(W);
    if (inp.grenade && this.weapon === 'hack' && g.song) { if (this.cunning?.has('harp')) g.song.harp(this); else g.hud?.toast('Witch-Static needs the Song-Harp (loadout)', 1400); inp = { ...inp, grenade: false }; }
    if (inp.grenade && this.grenades > 0 && this.cool <= 0) {
      this.grenades--; sfx.pin(); sfx.whoosh(0.6);
      this.cool = 0.6;
      const dir = this.forward;
      const p = this.eye.addScaledVector(dir, 0.6);
      const v = dir.multiplyScalar(17).add(new THREE.Vector3(0, 3, 0)).add(this.vel);
      g.combat.throwGrenade(p, v, g.selfId);
    }
    if (W.gadget) {
      if (W.tool) { // hammer swing: same arc and hit as the machete
        if (inp.firePressed && this.meleeT <= 0) { this.swing(); sfx.slash(); }
        return;
      }
      if (inp.firePressed && deck && !deck.active) {
        const t = deck.pick(g.camera.position.clone(), this.forward);
        if (t) deck.start(t); else deck.log1('$ no machine in the deck\'s sights — aim at one outlined in blue (55 m; 30 m through walls)');
      }
      return;
    }
    if ((this.swimNow || this.climb.held) && this.weapon !== 'pistol') { if (inp.firePressed) g.hud?.toast(`${this.swimNow ? 'Treading water' : 'Holding on'}: only the hand-bow fires`, 1000); return; }
    const want = W.auto ? inp.fire : inp.firePressed;
    // Thumbing bolts in one at a time: pulling the trigger stops and fires what is already in.
    if (want && this.reloading > 0 && this.plan?.kind === 'thumb' && a.mag > 0) { this.reloading = 0; this.plan = null; this.reloadP = -1; }
    if (want && this.cool <= 0 && this.reloading <= 0 && this.swapT <= 0 && !this.sprinting) {
      if (a.mag <= 0) { if (spareBolts(a) > 0) this.startReload(W); else sfx.dry(); return; }
      a.mag--; this.magKnown = false;
      this.cool = 1 / W.rate;
      this.noiseT = 2 * (W.noise ?? 1);
      const famK = this.fam?.sway(this.weapon) ?? 1, stanceK = { stand: 1, crouch: 0.75, prone: 0.5 }[this.stance] * famK; // unfamiliar hands scatter more and kick harder
      const spread = ((this.ads > 0.5 ? W.adsSpread : W.spread) + this.bloom + (this.vel.length() > 1 ? 0.8 : 0)) * stanceK * (this.cyber.has('steady-servos') ? 0.7 : [1, 1.8, 2.5][this.armsHurt]) + (this.crippled('head') ? 0.6 : 0);
      // 3rd person: the bolt leaves the gun in the body's hands, aimed at the crosshair point, so it
      // needs the body's own line of sight (no shooting round corners from the shoulder camera).
      const tp = !this._fp && !this.vehicle;
      const tpFrom = tp ? this.gunMuzzle() : null;
      const aim = tp ? this.aimPoint(W.range).sub(tpFrom).normalize() : this.freeAim ? this.aimDir : this.forward;
      const k = Math.tan(spread * DEG);
      aim.add(new THREE.Vector3((Math.random() - 0.5) * k * 2, (Math.random() - 0.5) * k * 2, (Math.random() - 0.5) * k * 2)).normalize();
      // Free aim: rounds leave the muzzle along the barrel, not the centre of the screen.
      const origin = tp ? tpFrom : this.freeAim ? this.vms[this.weapon].userData.muzzle.getWorldPosition(new THREE.Vector3()).addScaledVector(aim, -0.6) : g.camera.position.clone();
      let headshot = false, hurt = false;
      // One ray per pellet, spread in a cone around the aim point (short range keeps it a close-quarters gun).
      const cone = Math.tan((W.cone || 0) * DEG);
      for (let p = 0; p < (W.pellets || 1); p++) {
        const dir = aim.clone();
        if (cone) dir.add(new THREE.Vector3((Math.random() - 0.5) * cone * 2, (Math.random() - 0.5) * cone * 2, (Math.random() - 0.5) * cone * 2)).normalize();
        const cb = W.bolt && g.crossbow;
        if (cb) cb.fire();
        const res = g.combat.hitscan(origin, dir, W.range, W.dmg, this, false, W.tracer ?? (cb ? 0x6b5a44 : W.xbow ? BOLT_TRACER : undefined), 70 * (W.noise ?? 1), cb ? (e, hit, hs) => cb.onEnemy(e, hit, hs, origin) : null, !!W.xbow);
        if (cb) cb.landed(res, origin, dir);
        headshot ||= !!res?.headshot; hurt ||= HURTS.has(res?.hit?.owner?.type);
      }
      if (headshot) g.hud.toast('HEADSHOT', 500);
      this.learn(this.weapon, shotXp(W), hurt);
      const muzzle = tp ? tpFrom.clone() : this.vms[this.weapon].userData.muzzle.getWorldPosition(new THREE.Vector3());
      if (W.xbow) sfx.weapon(this.weapon); // a crossbow looses: no flash; each has its own voice (audio.js WEAPON_VOICES)
      else if (!W.bolt) { g.combat.muzzleFlash(muzzle, true); sfx.weapon(this.weapon); }
      const kick = [1, 1.35, 1.7][this.armsHurt] * stanceK * (this.cyber.has('grip-hands') ? 0.6 : 1);
      if (this.freeAim) { // recoil throws the gun; the view only takes a little of it
        const F = this.fa, rk = W.recoil * DEG * kick * (this.ads > 0.5 ? 0.55 : 1);
        F.y += rk * 0.7; F.x += (Math.random() - 0.5) * rk * 0.9;
        F.vy += rk * 9; F.vx += (Math.random() - 0.5) * rk * 10;
        this.pitch += rk * 0.3;
      } else {
        this.pitch += W.recoil * DEG * (this.ads > 0.5 ? 0.5 : 0.8) * kick;
        this.yaw += (Math.random() - 0.5) * W.recoil * 0.6 * DEG * kick;
      }
      this.vma.fire(this.weapon, kick * (this.ads > 0.5 ? 0.6 : 1));
      this.bloom = Math.min(4, this.bloom + 0.35);
      this.recoilKick = 1;
      g.input.rumble(0.25, 60);
      if (a.mag === 0 && spareBolts(a) > 0) this.startReload(W);
      if (a.mag === 0 && W.captured) this.burnOut(this.weapon);
    }
  }

  // ---- vehicles ----
  enterVehicle(v, seat) {
    this.vehicle = v; this.seat = seat;
    if (this.climb.held) this.climb.letGo();
    this.peekY = this.holdK = 0;
    this.collider.setEnabled(false);
    this.ads = 0; this.reloading = 0; this.setStance?.('stand');
    this.yaw = Math.atan2(-v.forward.x, -v.forward.z); this.pitch = -0.15;
  }
  exitVehicle(at) {
    feelReset(this.feel);
    this.vehicle = null;
    this.collider.setEnabled(true);
    this.body.setTranslation({ x: at.x, y: at.y + this.S.center + 0.1, z: at.z }, true);
    this.pos.copy(at); this.vel.set(0, 0, 0); this.vy = 0;
  }
  seated(dt, inp, active) {
    const v = this.vehicle;
    if (active) { this.yaw -= inp.lookX; this.pitch = clamp(this.pitch - inp.lookY, -70 * DEG, 50 * DEG); }
    const sp = v.seatPos(this.seat);
    this.pos.set(sp.x, sp.y - 0.55, sp.z);
    this.body.setNextKinematicTranslation({ x: sp.x, y: sp.y + 0.3, z: sp.z });
    this.vel.set(0, 0, 0); this.vy = 0; this.grounded = true; this.sprinting = false;
    this.ads = 0; this.moved = 0;
    this.tickHeal(dt);
    const m = this.model;
    m.root.position.copy(this.pos);
    m.root.quaternion.copy(v.q);
    this.anim.pilot = true; this.anim.move = 0; this.anim.crouch = true;
    poseHumanoid(m, this.anim);
    m.root.visible = v.kind !== 'car'; // riders show on a motorcycle; a car hides its occupants
    this.vmGroup.visible = false;
    this.aura.visible = false;
    const H = this.hurt;
    for (const ax of ['x', 'y', 'z']) { const vv = 'v' + ax; H[vv] += (-70 * H[ax] - 11 * H[vv]) * dt; H[ax] += H[vv] * dt; }
    this.light.intensity = 0;
  }

  /* Heal key (H, hold Y on a pad): treat the most urgent thing first. A heavy bleed takes a
     tourniquet, a light one a bandage, a broken limb a splint; a physick kit does any of them (it
     stops every bleed) and also restores health. Broken arms make dressing slower.
     force: use this item regardless (the Heart-governor graft forces a physick kit). */
  useMedkit(force) {
    if (this.healT > 0) return;
    const hud = this.game.hud;
    const hurt = this.hp < this.maxHp || Object.keys(this.parts).some((k) => this.parts[k] < BODY_PARTS[k].max);
    const kit = { ...this.meds, physick: this.medkits };
    const plan = force ? (kit[force] > 0 ? { item: force, part: null, need: 'hurt' } : null) : triage(this.wounds, kit, { hurt });
    if (!plan) { hud.toast(hurt ? 'No physick kits — search bodies and gear piles' : 'Not hurt', hurt ? 1400 : 800); return; }
    if (!plan.item) {
      const where = BODY_PARTS[plan.part].name.toLowerCase();
      hud.toast({ heavy: `No tourniquet or physick kit for the heavy bleed (${where})`, light: `No bandage or physick kit for the bleed (${where})`, fracture: `No splint or physick kit for the broken ${where}` }[plan.need], 1600);
      return;
    }
    if (plan.item === 'physick') this.medkits--; else this.meds[plan.item]--;
    this.treating = plan;
    this.healT = MEDS[plan.item].time * (1 + 0.25 * this.armsHurt);
    this.reloading = 0;
    hud.toast(`${MEDS[plan.item].name}${plan.part ? ` on the ${BODY_PARTS[plan.part].name.toLowerCase()}` : ''}…`, 1200);
    this.cue('bandage');
  }
  tickHeal(dt) {
    if (this.healT <= 0) return;
    this.healT -= dt;
    if (this.healT > 0) return;
    const plan = this.treating || { item: 'physick', part: null };
    this.treating = null;
    applyTreatment(this.wounds, plan);
    if (plan.item === 'physick') {
      this.hp = Math.min(this.maxHp, this.hp + 50 * this.healK * (hasBook('herbal') ? 1.25 : 1));
      const worst = Object.keys(this.parts).sort((a, b) => this.parts[a] / BODY_PARTS[a].max - this.parts[b] / BODY_PARTS[b].max)[0];
      this.parts[worst] = Math.max(this.parts[worst], BODY_PARTS[worst].max * 0.6);
      for (const k in this.parts) this.parts[k] = Math.min(BODY_PARTS[k].max, this.parts[k] + BODY_PARTS[k].max * 0.3);
      this.game.hud.toast(`Patched up (${BODY_PARTS[worst].name.toLowerCase()} treated)`, 1400);
    } else {
      // A splinted limb holds again, weakly; it heals on from there.
      if (plan.item === 'splint' && this.parts[plan.part] <= 0) this.parts[plan.part] = BODY_PARTS[plan.part].max * 0.2;
      this.game.hud.toast(`${{ tourniquet: 'Bleeding stopped', bandage: 'Bandaged', splint: 'Splinted' }[plan.item]}: ${BODY_PARTS[plan.part].name.toLowerCase()}`, 1400);
    }
    sfx.healed();
  }

  // Smith-grafts that act on their own: heart-governor, Lantern-eye, Owl-ear.
  cyberTick(dt) {
    const C = this.cyber, g = this.game;
    if (!C.size || !this.alive) return;
    this.govCd -= dt;
    if (C.has('heart-gov') && this.hp < 25 && this.medkits > 0 && this.healT <= 0 && this.govCd <= 0) {
      this.govCd = 90; this.useMedkit('physick'); g.hud.toast('Heart-governor: physick applied', 1400); sfx.graft();
    }
    if ((this.cyScanT -= dt) > 0) return;
    this.cyScanT = 0.25;
    const eye = this.eye, fwd = this.forward;
    for (const e of g.enemies?.list || []) {
      if (!e.alive || e.hackedT > 0) continue;
      const to = e.center.sub(eye), d = to.length();
      if (C.has('owl-ear') && d < 25 && !(e.spottedT > 3)) e.spottedT = 3;
      if (C.has('lantern-eye') && d < 90 && to.normalize().angleTo(fwd) < 0.12) {
        const hit = raycast(eye, to, d, { excludeBody: this.body, groups: groups(0xffff, GROUP.STATIC) });
        if (!hit || hit.distance > d - 1.2) { if (!(e.spottedT > 0)) sfx.graft(); e.spottedT = Math.max(e.spottedT || 0, 20); }
      }
    }
  }

  // Base weapon stats with this Falconer's fitted mods (see gunsmith.js).
  W(k) { return modStats(k, this.game.mods?.[k]); }
  refitMods() {
    for (const [k, vm] of Object.entries(this.vms || {})) applyModVisuals(vm, this.game.mods?.[k]);
    for (const [k, a] of Object.entries(this.ammo || {})) { fitCapacity(a, this.W(k).mag); this.fam?.setWeight(k, this.W(k).heft ?? 1); }
  }

  // Hurt arms slow every reload; the Grip-hands implant speeds it up.
  reloadK() { return (1 + 0.3 * this.armsHurt) * (this.cyber.has('grip-hands') ? 0.65 : 1) * (this.fam?.time(this.weapon) ?? 1); }
  startReload(W, fast = false) {
    const plan = reloadPlan(this.ammo[this.weapon], W, W.mag, { fast });
    if (!plan) return false;
    this.plan = plan; this.reloadMax = plan.time * this.reloadK(); this.reloading = this.reloadMax; this.reloadP = 0;
    this.cue('magOut');
    return true;
  }
  finishReload() {
    const k = this.weapon, a = this.ammo[k], W = this.W(k), plan = this.plan;
    this.plan = null;
    if (!plan || plan.kind === 'legacy') { finishLegacy(a, W.mag); if (k === 'shotgun') this.cue('rack'); else this.cue('magIn'); return; }
    if (plan.kind === 'thumb') { // one bolt at a time; keep going while there is room and bolts in the bag
      if (thumbBolt(a, W.mag)) this.cue('boltLoad');
      if (a.mag < W.mag && a.reserve > 0) { this.plan = plan; this.reloadMax = this.reloading = thumbTime(W) * this.reloadK(); this.reloadP = 0; }
      else { this.magKnown = true; if (k === 'shotgun') this.cue('rack'); }
      return;
    }
    const { dropped } = swapMagazine(a, plan.pick, plan.kind);
    if (dropped !== null) this.dropMag(k, dropped);
    this.magKnown = false;
    if (k === 'shotgun') this.cue('rack'); else this.cue('magIn');
  }

  /* Reload key on a magazine-fed crossbow (keyboard R, pad X):
     tap: reload (empty, or tactical: the part-used magazine goes back in its pouch);
     tap again within DOUBLE_TAP of starting: fast reload, the old magazine drops to the ground;
     hold: check the magazine (a rough feel at once, the exact count after COUNT_TIME);
     keep holding past PACK_AFTER: pack loose bolts into the spare magazines.
     Sprinting, aiming or swapping stops a check. */
  magControls(inp, W, a, dt) {
    if (inp.reload) {
      const p = this.plan;
      if (this.reloading > 0 && (p?.kind === 'empty' || p?.kind === 'tactical') && this.reloadMax - this.reloading < DOUBLE_TAP) {
        const fast = reloadPlan(a, W, W.mag, { fast: true });
        if (fast) {
          const done = this.reloadMax - this.reloading;
          this.plan = fast; this.reloadMax = fast.time * this.reloadK(); this.reloading = Math.max(0.05, this.reloadMax - done);
          this.cue('magDrop');
        }
        this.rHold = -1;
        return;
      }
      this.rHold = 0; this.packT = 0; this.checkHold = 0;
    }
    if (this.rHold < 0) return;
    if (inp.reloadHeld) {
      const was = this.rHold;
      this.rHold += dt;
      if (this.rHold <= TAP) return;
      if (this.sprinting || this.ads > 0.5 || this.reloading > 0 || this.swapT > 0) { this.rHold = -1; this.checkHold = 0; this.packT = 0; return; }
      if (was <= TAP) this.cue('magCheck'); // magazine half out, a look and a feel
      this.checkHold = this.rHold - TAP;
      if (this.checkHold >= COUNT_TIME && !this.magKnown) this.magKnown = true;
      if (this.rHold > PACK_AFTER && canPack(a, W.mag)) {
        this.packT += dt;
        if (this.packT >= thumbTime(W)) { this.packT -= thumbTime(W); if (packBolt(a, W.mag) >= 0) this.cue('boltLoad'); }
      } else this.packT = 0;
      return;
    }
    // Released.
    if (this.rHold <= TAP && this.reloading <= 0) this.startReload(W);
    this.rHold = -1; this.packT = 0; this.checkHold = 0;
  }
  // A reload or dressing sound: played here, and sent so other players hear it from where you stand.
  cue(k) {
    sfx[k]();
    this.game.net?.fx({ t: 'snd', k, p: this.pos.toArray().map((v) => +v.toFixed(1)) });
  }
  get packing() { return this.rHold > PACK_AFTER && this.packT > 0; }

  // A fast reload drops the old magazine at your feet; walk over it to pick it back up.
  dropMag(k, n) {
    const g = this.game, m = new THREE.Mesh(MAG_GEO, MAG_MAT);
    m.position.copy(this.pos).addScaledVector(this.flatForward, 0.35); m.position.y += 0.045;
    m.rotation.set(0, Math.random() * Math.PI * 2, Math.PI / 2);
    g.scene.add(m);
    this.droppedMags.push({ k, n, mesh: m, t: 1.2 });
    if (this.droppedMags.length > 6) g.scene.remove(this.droppedMags.shift().mesh);
    this.cue('magDrop');
  }
  tickDroppedMags(dt) {
    const g = this.game;
    for (let i = this.droppedMags.length - 1; i >= 0; i--) {
      const d = this.droppedMags[i];
      if ((d.t -= dt) > 0 || d.mesh.position.distanceToSquared(this.pos) > 1) continue;
      const a = this.ammo[d.k], W = this.W(d.k);
      if (!a) continue;
      const where = pickUpMagazine(a, d.n, W.mag, W.spares || 0);
      g.scene.remove(d.mesh); this.droppedMags.splice(i, 1);
      g.hud?.toast(where === 'pouch' ? 'Magazine back in its pouch' : d.n > 0 ? `Pouches full: ${d.n} bolts into the bag` : 'Pouches full: left the empty magazine', 1200);
      this.cue('magIn');
    }
  }

  // Machete: hits machines/mercenaries in front and clears foliage.
  meleeHit() {
    const g = this.game, k = this.meleeKind, dmg = 70 * (this.fam?.damage(k) ?? 1), arc = 0.8 * (this.fam?.arc(k) ?? 1);
    let hurt = false;
    const fwd = this.flatForward, eye = this.eye;
    const tip = this.pos.clone().setY(this.pos.y + 1).addScaledVector(fwd, 1.4);
    const cut = g.world.cut?.(tip, 1.6) || 0;
    if (cut) { g.net?.send({ t: 'cut', p: tip.toArray().map((v) => +v.toFixed(2)), r: 1.6 }); g.combat.leaves?.(tip); }
    for (const e of g.enemies?.list || []) {
      const to = e.center.sub(eye);
      if (to.length() < 2.6 + (e.T.scale || 1) * 0.3 && fwd.angleTo(to.setY(0).normalize()) < arc) { hurt = true; g.hitEnemy(e, dmg, fwd.clone().multiplyScalar(4), e.center); sfx.hit(); }
    }
    g.mercs?.meleeFrom(this, eye, fwd);
    this.learn(k, FAM.MELEE_XP, hurt);
  }

  resupply(dt) {
    for (const a of Object.values(this.armor || {})) a.dur = Math.min(a.max, a.dur + a.max * 0.2 * dt); // spare plates at the crate
    for (const k in this.parts) this.parts[k] = Math.min(BODY_PARTS[k].max, this.parts[k] + 30 * dt);
    for (const s of Object.values(this.wounds)) { s.bleed = 0; s.fracture = false; s.clot = 0; } // the crate's surgeon
    for (const [k, n] of Object.entries(freshMeds())) this.meds[k] = Math.max(this.meds[k], n);
    for (const [k, W] of Object.entries(HUMAN_WEAPONS)) { const a = this.ammo[k]; if (!a) continue; const f = newAmmo(W, this.W(k).mag); a.reserve = Math.max(a.reserve, f.reserve); if (f.mags) a.mags = f.mags; } // tops up, never takes your own bolts away
    this.grenades = Math.max(this.grenades, this.maxGrenades || GRENADES);
    this.spareParts = Math.max(this.spareParts, ISSUE.scrap);
    if (this.kit) for (const k of ['smoke', 'rattler']) this.kit[k] = Math.max(this.kit[k], 1);
    this.hp = Math.min(this.maxHp, this.hp + 25 * dt);
  }

  /* opts.part: a BODY_PARTS key, 'blast' (spread over the body), 'legs', or omitted;
     opts.point: hit position (picks the part); opts.from: where the damage came from (camera jolt). */
  damage(d, cause, opts = {}) {
    if (!this.alive || d <= 0 || this.game.dev?.god) return;
    if (this.vehicle) d *= 1 - this.vehicle.K.armor; // the vehicle takes most of it
    if (this.machine) d *= 0.6; // armored chassis
    let part = opts.part;
    if (!part || !(part in BODY_PARTS || part === 'blast' || part === 'legs')) part = partAt(this.pos, this.yaw, this.crouch && !this.popped, opts.point);
    // Spread over parts; armor on each part soaks its share first (wounds.js).
    const { total, hits } = woundHit(d, part, this.armor, { cause, headCrippled: this.crippled('head') });
    for (const { k, dd, broke } of hits) {
      if (broke) this.game.hud.toast(`${BODY_PARTS[k].name.toUpperCase()} ARMOR BROKEN`, 1400);
      this.hitPart(k, dd);
      if (this.machine) continue;
      const was = this.parts[k] + dd > 0, n = woundRoll(this.wounds, k, dd, Math.random, { cause, crippled: this.parts[k] <= 0 });
      const name = BODY_PARTS[k].name.toUpperCase();
      if (n.bleed) this.game.hud.toast(`${BLEED_NAME[n.bleed].toUpperCase()}: ${name}`, 1800);
      else if (n.fracture && !(was && this.parts[k] <= 0)) this.game.hud.toast(`${name} BROKEN`, 1800);
    }
    this.hp -= total;
    this.hurtT = 0;
    this.lastHit = part;
    this.flash = Math.min(1, this.flash + total / 30);
    // Camera jolt: snap up and roll away from the hit.
    const j = Math.min(1.2, total / 22) * (part === 'head' ? 1.6 : 1);
    let side = Math.random() - 0.5;
    if (opts.from) side = Math.sign(opts.from.clone().sub(this.pos).dot(new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)))) || side;
    this.hurt.vx += (0.6 + Math.random() * 0.4) * j;
    this.hurt.vy += (Math.random() - 0.5) * 0.8 * j;
    this.hurt.vz += -side * 1.4 * j;
    { // Body flinch away from the hit (third person, and what co-op partners see).
      let along = -1, sd = 0;
      if (opts.from) {
        const dx = this.pos.x - opts.from.x, dz = this.pos.z - opts.from.z, l = Math.hypot(dx, dz) || 1;
        along = (dx * -Math.sin(this.yaw) + dz * -Math.cos(this.yaw)) / l; sd = (dx * Math.cos(this.yaw) + dz * -Math.sin(this.yaw)) / l;
      }
      feelHit(this.feel, total, along, sd);
    }
    this.game.input.rumble(Math.min(1, total / 30), 120);
    this.game.stats.damageTaken = (this.game.stats.damageTaken || 0) + total;
    if (this.game.controlMode === 'drone') this.game.onOperatorHit?.(total, Math.sign(side) || 1, part);
    if (this.hp <= 0) { this.hp = 0; this.alive = false; this.game.onHumanDown(this, cause); }
  }

  hitPart(k, d) {
    const was = this.parts[k];
    this.parts[k] = Math.max(0, was - d);
    if (was > 0 && this.parts[k] <= 0) this.game.hud.toast(`${BODY_PARTS[k].name.toUpperCase()} CRIPPLED`, 1800);
  }

  applyCamera(camera) {
    const [px, py] = this.vma.camPunch, H = this.hurt, t = this.wobble;
    // Concussion wobble with a crippled head; heavy breathing when badly hurt.
    const daze = (this.crippled('head') ? 1 : 0) + Math.max(0, (30 - this.hp) / 30) * 0.4;
    const wobP = Math.sin(t * 0.9) * 0.02 * daze, wobR = Math.sin(t * 1.3) * 0.035 * daze, wobY = Math.sin(t * 0.7) * 0.012 * daze;
    camera.position.copy(this.eye);
    camera.position.y += this.camBob || 0;
    if (this._fp && this.holdK) { camera.position.x += Math.sin(this.faceYaw) * 0.12 * this.holdK; camera.position.z += Math.cos(this.faceYaw) * 0.12 * this.holdK; }
    if (this.freeAim && !this.holding) { // chest-mounted camera, rising to the eye when aiming down sights
      const ch = 1 - this.ads, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      camera.position.x += (0.06 * c - 0.08 * s) * ch; camera.position.z += (-0.06 * s - 0.08 * c) * ch; camera.position.y -= 0.24 * ch;
    }
    // First person: the body's lean, bank and knee dip reach the eye, steadied while aiming.
    const F = this.feel, fpK = this._fp && F ? 1 - this.ads : 0;
    const fP = fpK ? -F.leanP * FEEL.CAM_PITCH_K * fpK : 0, fR = fpK ? feelRoll(F) * FEEL.CAM_ROLL_K * fpK : 0;
    if (fpK) camera.position.y -= F.dipY * 0.5 * fpK;
    camera.quaternion.setFromEuler(new THREE.Euler(this.pitch + px + H.x + wobP + this.sway.y + fP, this.yaw + py + H.y + wobY + this.sway.x, H.z + wobR + (this.camRoll || 0) - this.lean * 0.2 + fR, 'YXZ'));
  }

  dispose() {
    this.game.saveFamiliarity?.();
    for (const d of this.droppedMags) this.game.scene.remove(d.mesh);
    this.droppedMags.length = 0;
    this.game.thermal.remove(this.model.root);
    this.game.scene.remove(this.model.root, this.aura);
    freeSkins(this.model.root);
    this.game.camera.remove(this.vmGroup, this.light, this.light.target, this.vmFill, this.wristArm);
    removeBody(this.body);
    phys.world.removeCharacterController(this.ctl);
  }
}

// Climbing poses a co-op partner sees: index in the net state (append only).
export const NET_POSES = [null, ...Object.keys(CLIP_POSES), 'hang'];
// Remote players' operators.
export class RemoteHuman {
  constructor(game, id, name) {
    this.game = game; this.id = id; this.name = name;
    this.alive = true; this.buffer = []; this.position = new THREE.Vector3(0, -1000, 0); this.vel = new THREE.Vector3();
    this.anim = { phase: 0, move: 0, aim: 1 };
    this.side = 'human';
    this.model = buildHumanoid('kori');
    this.guns = {}; this.gunKind = null;
    this.showGun('xb-repeater');
    addGear(this.model);
    this.feel = freshFeel(true); this._pvy = 0;
    game.scene.add(this.model.root);
    game.thermal.add(this.model.root, 0.9);
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -1000, 0));
    own(phys.world.createCollider(R.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(GROUPS.remote), this.body), 'rhuman', this);
    const ring = new THREE.Mesh(new THREE.RingGeometry(AURA_RADIUS - 0.15, AURA_RADIUS, 48), new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.userData.noHeat = true;
    this.aura = ring;
    game.scene.add(ring);
  }
  get center() { return this.position.clone().setY(this.position.y + 0.95); }
  // A player on the machine side shows up as an endoskeleton.
  setSide(side) {
    if (this.side === side) return;
    this.side = side;
    const g = this.game, old = this.model;
    g.scene.remove(old.root); g.thermal.remove(old.root); freeSkins(old.root);
    this.model = buildHumanoid(side === 'machine' ? 'terminator' : 'kori');
    this.guns = {}; this.gunKind = null;
    this.showGun(side === 'machine' ? 'plasma' : 'xb-repeater');
    if (side !== 'machine') addGear(this.model);
    this.feel = freshFeel(side !== 'machine');
    g.scene.add(this.model.root);
    g.thermal.add(this.model.root, side === 'machine' ? 0.5 : 0.9);
  }
  // The gun in their hand: whatever they have selected (sent as a world-gun kind; '' = empty hands).
  showGun(kind) {
    if (kind === this.gunKind) return;
    this.gunKind = kind;
    if (kind && !this.guns[kind]) { this.guns[kind] = buildWeapon(kind); this.model.hand.add(this.guns[kind]); }
    for (const [k, g] of Object.entries(this.guns)) g.visible = k === kind && (!this.holding || kind === 'xb-hand');
  }
  push(h) {
    this.setSide(h[10] === 1 ? 'machine' : 'human');
    // Older builds send no weapon: keep the side's default gun.
    if (typeof h[11] === 'string' && (h[11] === '' || REMOTE_GUNS.has(h[11]))) this.showGun(h[11] || null);
    this.buffer.push({ t: performance.now(), p: new THREE.Vector3(h[0], h[1], h[2]), yaw: h[3], alive: !!h[4], pilot: !!h[5], stance: h[6] || 0, hasBot: !!h[7], lean: h[8] || 0, inCar: h[9] === 1, pose: NET_POSES[h[12]] || null, bodyYaw: h[13], clipP: h[14] || 0 });
    if (this.buffer.length > 12) this.buffer.shift();
  }
  update(dt) {
    const renderT = performance.now() - 110, buf = this.buffer;
    while (buf.length > 2 && buf[1].t <= renderT) buf.shift();
    if (!buf.length) return;
    let p = buf[0].p, yaw = buf[0].yaw;
    if (buf.length > 1 && renderT > buf[0].t) {
      const a = buf[0], b = buf[1], k = Math.min(1, (renderT - a.t) / Math.max(1, b.t - a.t));
      p = a.p.clone().lerp(b.p, k);
      yaw = a.yaw + (((b.yaw - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;
    }
    const last = buf[buf.length - 1];
    const sp = this.position.distanceTo(p) / Math.max(dt, 1e-3);
    this.vel.copy(p).sub(this.position).divideScalar(Math.max(dt, 1e-3));
    this.position.copy(p);
    this.alive = last.alive;
    this.hasBot = last.hasBot;
    Object.assign(this.anim, { move: Math.min(1, sp / 2), run: sp > 6, pilot: last.pilot, crouch: last.stance === 1 });
    // Their crawl (prone is in the stance), or the climb they are in the middle of.
    const crawl = last.stance === 2, ps = stepPose(this._pose ||= { pose: null, k: 0 }, crawl ? null : last.pose, dt);
    const holding = !crawl && !!last.pose && typeof last.bodyYaw === 'number';
    Object.assign(this.anim, { pose: crawl ? 'prone' : ps.pose, poseK: crawl ? 1 : ps.k, rootX: crawl ? -1.45 : 0, clipP: last.clipP, clipDt: dt, freeHand: this.gunKind === 'xb-hand' });
    if (holding !== !!this.holding) { this.holding = holding; const k = this.gunKind; this.gunKind = undefined; this.showGun(k); }
    this.stance = ['stand', 'crouch', 'prone'][last.stance] || 'stand';
    this.anim.phase += dt * Math.min(sp, 7) * 3;
    // Their footfalls, placed where they are: a machine-side player clanks like an Ironclad.
    const n = stepIndex(this.anim.phase);
    if (n !== this.stepN) {
      this.stepN = n;
      if (this.alive && !last.inCar && !last.pilot) sfx.footfall(this.side === 'machine' ? 'walker' : 'soldier', p, stepLoudness({ speed: sp, stance: this.stance, sprint: sp > 6, kg: 12 }));
    }
    this.yaw = yaw; this.crouch = !!last.crouch;
    const m = this.model;
    m.root.visible = this.alive && !last.inCar;
    m.root.position.copy(p);
    // Same procedural feel as the local operator, from their interpolated motion (no extra net data).
    const F = this.feel;
    if (this._pvy < -3 && this.vel.y > -0.5) feelLand(F, -this._pvy);
    this._pvy = this.vel.y;
    feelTick(F, dt, this.vel.x, this.vel.z, yaw, null, !this.alive || this.stance === 'prone' || last.inCar ? 0 : this.stance === 'crouch' ? FEEL.CROUCH_K : 1);
    feelPose(F, this.anim);
    m.root.rotation.set(!this.alive || this.stance === 'prone' ? -1.45 : 0, holding ? last.bodyYaw : yaw, -(last.lean || 0) * 0.25 + feelRoll(F), 'YXZ');
    if (this.stance === 'prone') m.root.position.y += 0.2;
    poseHumanoid(m, this.anim);
    feelGear(F, m.gear);
    this.body.setNextKinematicTranslation(this.alive ? { x: p.x, y: p.y + 0.9, z: p.z } : { x: 0, y: -1000, z: 0 });
    this.aura.position.set(p.x, p.y + 0.05, p.z);
    this.aura.visible = this.alive && this.hasBot;
  }
  dispose(physicsGone = false) {
    this.game.thermal.remove(this.model.root);
    this.game.scene.remove(this.model.root, this.aura);
    freeSkins(this.model.root);
    if (!physicsGone) removeBody(this.body);
  }
}

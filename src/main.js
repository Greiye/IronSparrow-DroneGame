import './styles.css';
import './ui/theme.css';
import './ui/menu.css';
import './ui/coldOpen.css';
import './ui/accent.css';
import './ui/fieldHud.css';
import './ui/terminal.css';
import './ui/menuIntro.css';
import './ui/briefSide.css';
import { mountAbout } from './ui/aboutView.js';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { initPhysics, createWorld, phys, raycast, sphereCast, groups as pgroups, GROUP, R, GROUPS, own, disown } from './core/physics.js';
import { CAM_RIG, SHADOW_ONLY_LAYER, freshRig, stepBlend, otsOffset, stepArm, blendFov, isFirstPerson, vmDrop } from './game/camRig.js';
import { Input } from './core/input.js';
import { Feed, Thermal } from './core/effects.js';
import { SLATE_SCREEN } from './game/viewmodel.js';
import { initAudio, sfx, motorSound, silenceMotor, setListener, setUnderwater, setOcclusion, updateListener, setVolume, setBackgroundMute } from './core/audio.js';
import { initOptionInfo } from './ui/optionInfo.js';
import { FirstRunGuide } from './ui/guide.js';
import { wallsBetween } from './core/audiomath.js';
import { stepNoiseR } from './game/stamina.js';
import { createArena, rng } from './world/arena.js';
import { snapSpan, spanAreaScale, wardSpan } from './world/grid/ward.js';
import { mountCostBars, fmtSpan } from './ui/perfCost.js';
import { BuildingPower } from './game/buildingPower.js';
import { readBuilding, findTestWard, receiveFromOpener, TEST_WARD } from './game/testBuilding.js';
import { prebake, takeBake, hasBake } from './world/bake/prebake.js';
import { PLACES } from './world/places.js'; // google.js (3d-tiles) loads on demand, only for Real world
import { Mercs } from './game/mercs.js';
import { glyph } from './core/input.js';
import { wardMode, normalizeWardSize } from './game/wardmodes.js';
import { Bot, UP, FLIGHT_MODES } from './bots/bot.js';
import { CAM_UPTILT_DEG } from './bots/acro.js';
import { resolve, computeStats, loadDesigns } from './bots/parts.js';
import { Combat } from './game/combat.js';
import { Human, AURA_RADIUS, partAt, HUMAN_WEAPONS } from './game/human.js';
import { halveAmmo, spareBolts } from './game/magazine.js';
import { createColdOpen, stepColdOpen, skipColdOpen, isActive as coldOpenOn, OBJECTIVES as CO_OBJ, STEPS as CO_STEPS, CO, pickMark, seeded, shouldPlay as coldOpenWanted } from './game/coldOpen.js';
import { LOADOUT_WEAPONS, ARMOR, CYBER, CUNNING, POWER_OK, RUST_HEAL, TIER_NAMES, tierOpen, loadoutStats, normalize as normalizeLoadout } from './game/loadout.js';
import { Mission, generateMission, MODIFIERS, MISSION_TYPES } from './game/missions.js';
import { Enemies, ENEMY_TYPES, ENEMY_WEAPONS, SENSE_TABLES } from './enemies/enemies.js';
import { createTransport, randomRoomCode } from './net/transport.js';
import { Session } from './net/session.js';
// Builder and OperatorView are lazy chunks: menu-only 3D previews, not needed to play.
import { Ambient } from './world/ambient.js';
import { soldierMaterial, SOLDIER_MODELS } from './game/models.js';
import { snapshot as photoSnapshot, encode as photoEncode, save as photoSave } from './ui/photo.js';
import { scrub, vec, photoName, footerText } from './core/bundle.js';
import { Clips } from './ui/clip.js';
import { readTextChunks, BUNDLE_KEY } from './core/pngText.js';
import { reproOf, reproLink, decodeRepro } from './core/repro.js';
import { physicsBudget, SETTLE_STEPS } from './core/physicsBudget.js';
import { MACHINE_BUDGET, machineBudget } from './ai/budget.js';
import { CoverMap } from './ai/cover.js';
import { NavGrid } from './ai/nav.js';
import { AlertMap, ALERT_NAMES } from './ai/alert.js';
import { Director, playerStress } from './ai/director.js';
import { NoiseBoard } from './ai/noise.js';
import { Gates } from './world/gates.js';
import { Hangar, Workbenches, MAX_DRONES, BUILD_PARTS } from './game/hangar.js';
import { MOD_SLOTS, MODDABLE, loadMods, saveMods } from './game/gunsmith.js';
import { WaterMines } from './game/watermines.js';
import { Lampreys } from './game/lampreys.js';
import { Blinds } from './game/blinds.js';
import { Shepherd } from './game/shepherd.js';
import { Rites } from './game/rites.js';
import { mountHubReturn } from './ui/hubReturn.js';
import { mountMenu } from './ui/menuView.js';
import { createPadNav } from './ui/padNav.js';
import { Relics } from './game/relics.js';
import { mountLoreShelf } from './ui/loreShelf.js';
import { Loom } from './game/loom.js';
import { Hints } from './ui/hints.js';
import { pickRoad, roadById } from './game/roads.js';
import { makeRoute, pickNode, take, nextCol, roadOf, isValidRoute } from './game/route.js';
import { RunLog } from './game/runlog.js';
import { ROLES, ROLE_K, role as roleOf, normalizeRole } from './game/roles.js';
import { COUNTER_HEXES, SLOTS, SLOT_NAMES, counterHex, normalizeCounterHexes, getStanding, addStanding, standingName, blackBoxLines, isUnbound } from './game/counterhex.js';
import { Cables } from './game/cables.js';
import { Telemetry } from './ui/telemetry.js';
import { Song } from './game/song.js';
import { Dressing } from './world/dressing.js';
import { Crossbow } from './game/crossbow.js';
import { Gadgets } from './game/gadgets.js';
import { showPrologue, showRecall } from './ui/prologue.js';
import { mountSpin } from './ui/asciiSpin.js';
mountSpin(document.querySelector('#menu .menu-spin'), { cols: 54, rows: 26 });
import { eyrieName } from './ui/hud.js';
import { Vaults } from './world/vaults.js';
import { WardCages } from './game/wardCages.js';
import { RelayPylons, LadderLocks } from './game/droneJobs.js';
import { cagePrompt } from './game/cages.js';
import { Drains } from './world/drains.js';
import { Voids } from './world/voids.js';
import { Loot } from './game/loot.js';
import { Warfront } from './game/warfront.js';
import { HackDeck } from './game/hacking.js';
import { Vehicles } from './game/vehicles.js';
import { Hud } from './ui/hud.js';
import { FieldHud } from './ui/fieldHud.js';
import { ProfileCard } from './ui/profileView.js';
import { callsign, epithet } from './game/profile.js';
import { patchFlatLight } from './core/flatLight.js';
import { ScreenFx } from './ui/screenFx.js';
import { ActionWheel } from './ui/actionWheel.js';
import { AiDebug } from './ui/aiDebug.js';
import { DevDebug } from './ui/devDebug.js';
import { placesOf, yawTo, DEV_PLACES } from './game/devPlaces.js';
import { KIT, KIT_MAX } from './game/kit.js';
import { ISSUE, surplus, apply as applyPack, fit as fitPack, deposit, loadStash, saveStash, takeOutbound, clean as cleanPack, add as addPack, isEmpty, describe as describePack, total as packTotal } from './game/stash.js';
import { openStash } from './ui/stashScreen.js';
import { modStats } from './game/gunsmith.js';
import { Familiarity } from './game/familiarity.js';
import { initMenuBg } from './ui/menuBg.js';

const $ = (s) => document.querySelector(s);
// Build version from package.json (vite define); bump package.json "version" to change it.
$('#ms-version').textContent = `v${typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'}`;
mountAbout(document, typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''); // Versions + Credits panes (src/ui/changelog.js)
const FIXED = 1 / 60;
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};
let settings = {};
try { settings = JSON.parse(store.get('skydrone.settings')) || {}; } catch (e) { settings = {}; }
// The world filter is off by default now; clear the old woodcut default once (Settings can turn it back on).
if (!settings.gradeOff) { settings.grade = 0; settings.gradeOff = 1; try { store.set('skydrone.settings', JSON.stringify(settings)); } catch { /* private mode */ } }
// Missions default to day (was random). One-off move for players who never picked a time.
if (!settings.dayDefault) { if (!settings.timeOfDay || settings.timeOfDay === 'random') { settings.timeOfDay = settings.nightRun ? 'night' : 'day'; delete settings.nightRun; } settings.dayDefault = 1; try { store.set('skydrone.settings', JSON.stringify(settings)); } catch { /* private mode */ } }
// Golden-hour look by default, once: low warm sun, the Sunbaked grade, the field HUD and the
// over-the-shoulder camera on foot. Players who picked something else keep it.
if (!settings.goldenDefault) {
  if (!settings.timeOfDay || settings.timeOfDay === 'day') settings.timeOfDay = 'golden';
  if (!settings.grade) settings.grade = 4;
  if (!settings.hudStyle || settings.hudStyle === 'diegetic') settings.hudStyle = 'field';
  if (settings.shoulderCam === undefined) settings.shoulderCam = true;
  if (settings.flatLight === undefined) settings.flatLight = true;
  settings.goldenDefault = 1;
  try { store.set('skydrone.settings', JSON.stringify(settings)); } catch { /* private mode */ }
}
// Angled city (districts turned in 15 degree steps) by default, once: players on the square grid move over.
if (!settings.angledDefault) { if (!settings.cityLayout || settings.cityLayout === 'grid') settings.cityLayout = 'angled'; settings.angledDefault = 1; try { store.set('skydrone.settings', JSON.stringify(settings)); } catch { /* private mode */ } }
if (settings.flatLight) patchFlatLight(); // before any shader compiles
// Distance blur off by default, once (Settings can turn it back on).
if (!settings.blurDefault) { settings.blur = false; settings.blurDefault = 1; try { store.set('skydrone.settings', JSON.stringify(settings)); } catch { /* private mode */ } }
// Bodycam sensor chain is the Falconer view now: on by default, once (Settings can turn it off).
if (!settings.bodycamDefault) { settings.bodycam = true; settings.bodycamDefault = 1; try { store.set('skydrone.settings', JSON.stringify(settings)); } catch { /* private mode */ } }
// Scanlines + light glitch on the menu and intro art (Options > Display can turn it off).
document.body.classList.toggle('art-fx', settings.artFx !== false);
const CO_SEEN = 'skydrone.coldopen'; // set once the cold open was finished or skipped
const saveSettings = () => store.set('skydrone.settings', JSON.stringify(settings));
let menuUI = null; // the main menu (src/ui/menuView.js), mounted once the menu's controls are wired

// ---------- renderer ----------
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.info.autoReset = false; // frame() resets it once per frame, so the counts cover every pass
// Fetching shader info logs forces a synchronous wait on every compile; only worth it while developing.
renderer.debug.checkShaderErrors = !!import.meta.env.DEV;
// If the GPU drops the context (phones under memory pressure), say so instead of freezing silently.
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); document.getElementById('loading').hidden = false; document.getElementById('loading-msg').textContent = 'Graphics context lost — restoring… (try a lower Graphics preset)'; });
canvas.addEventListener('webglcontextrestored', () => { location.reload(); });
const COARSE = matchMedia('(pointer: coarse)').matches;
const BASE_PR = Math.min(COARSE ? 1.5 : 1.75, devicePixelRatio); // bodycam grain masks the softness
renderer.setPixelRatio(BASE_PR);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = settings.shadows !== false;
renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft is gone in r187: the renderer swapped it on the first shadow pass and every program recompiled
renderer.shadowMap.autoUpdate = false; // re-rendered on demand in frame(): the city is static, casters mostly are too
const scene = new THREE.Scene();
const envTex = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.03, 4000);
setListener(camera);
// Sound through walls: a ray each way between the ear and the source, against the level only.
setOcclusion((from, to) => {
  if (!phys.world) return 0;
  const dir = new THREE.Vector3(to.x - from.x, to.y - from.y, to.z - from.z), d = dir.length();
  if (d < 1) return 0;
  dir.divideScalar(d);
  const opt = { groups: pgroups(0xffff, GROUP.STATIC) };
  const a = raycast(from, dir, d - 0.3, opt);
  if (!a) return 0;
  const b = raycast(to, dir.clone().negate(), d - 0.3, opt);
  return wallsBetween(d, a.distance, b ? b.distance : null);
});
scene.add(camera); // the operator's view model and flashlight hang off the camera
const pipCam = new THREE.PerspectiveCamera(60, 4 / 3, 0.05, 600);
// Drone-cam viewport shown while on foot: rendered small into a texture a few times a second,
// then drawn into a corner of the screen every frame (cheap).
const droneCam = {
  cam: new THREE.PerspectiveCamera(90, 16 / 9, 0.05, 900),
  rt: new THREE.WebGLRenderTarget(384, 216),
  t: 0,
};
// Cameras that look at the operator from outside see the body even in first person (camRig.js).
pipCam.layers.enable(SHADOW_ONLY_LAYER); droneCam.cam.layers.enable(SHADOW_ONLY_LAYER);
droneCam.quadScene = new THREE.Scene();
droneCam.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
droneCam.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: droneCam.rt.texture }));
droneCam.quadScene.add(droneCam.quad);
// Turned-machine POV: what a hacked (IFF-rewritten) machine sees, through its own coarse optics —
// low-res target, nearest upscale, 4-colour terminal palette with ordered dither.
const hackCam = {
  cam: new THREE.PerspectiveCamera(75, 16 / 9, 0.3, 700),
  rt: new THREE.WebGLRenderTarget(192, 108, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
  t: 0,
};
hackCam.quadScene = new THREE.Scene();
hackCam.mat = new THREE.ShaderMaterial({
  uniforms: { map: { value: hackCam.rt.texture }, res: { value: new THREE.Vector2(192, 108) }, dither: { value: 1 }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D map; uniform vec2 res; uniform float dither, time; varying vec2 vUv;
    float b2(vec2 a){ a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
    float b4(vec2 a){ return b2(0.5 * a) * 0.25 + b2(a); }
    void main(){
      vec2 px = floor(vUv * res);
      vec3 c = texture2D(map, (px + 0.5) / res).rgb;
      float l = pow(clamp(dot(c, vec3(0.299, 0.587, 0.114)) * 1.5, 0.0, 1.0), 0.8);
      vec3 col;
      if (dither > 0.5) {
        float k = floor(clamp(l * 3.0 + (b4(px) - 0.5) * 0.95, 0.0, 3.0) + 0.5);
        col = k < 0.5 ? vec3(0.02, 0.004, 0.008) : k < 1.5 ? vec3(0.29, 0.04, 0.055) : k < 2.5 ? vec3(0.89, 0.15, 0.18) : vec3(0.92, 0.87, 0.78);
      } else col = vec3(0.1 + l, l * l * 0.35, l * l * 0.25);
      col *= 0.9 + 0.1 * step(0.5, fract(px.y * 0.5 + time * 0.0));
      gl_FragColor = vec4(col, 1.0);
    }`,
  depthTest: false, depthWrite: false,
});
hackCam.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), hackCam.mat));
const feed = new Feed(renderer, scene, camera);
feed.setSize(innerWidth, innerHeight, renderer.getPixelRatio());
const rectCache = new Map();
const cachedRect = (el) => { let r = rectCache.get(el); if (!r) { r = el.getBoundingClientRect(); rectCache.set(el, r); } return r; };
function applySize() {
  rectCache.clear();
  renderer.setSize(innerWidth, innerHeight);
  feed.setSize(innerWidth, innerHeight, renderer.getPixelRatio());
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', applySize);
// The HUD layout follows body classes (touch, pad, field…): a class change can move a camera window
// (the top-right Sparrow-cam on phones) without a resize, so its cached rect must go too.
new MutationObserver(() => rectCache.clear()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
// Dynamic resolution: drop the render scale when the frame rate sags (e.g. zoomed in on a busy
// city block while aiming down sights) and restore it when there is headroom again.
const dynRes = { t: 0, pr: BASE_PR, low: 0, high: 0, cool: 0 };
function updateDynamicResolution(dt) {
  // A phone that stays under 24 FPS on Medium for 20 s drops to Low once, and says so.
  const pp = perf();
  if (pp.preset === 'medium' && !settings.autoLowDone && matchMedia('(pointer: coarse)').matches && game.running && !game.paused) {
    dynRes.slow = fpsAvg < Math.min(24, (fpsCap() || 60) * 0.8) ? (dynRes.slow || 0) + dt : 0;
    if (dynRes.slow > 20) {
      settings.autoLowDone = true; Object.assign(pp, perfPresets().low, { preset: 'low' }); settings.shadows = pp.shadows; settings.blur = pp.dof;
      writePerfUI(); applyPerf(); saveSettings(); hud.toast('Running slow: switched Graphics to Low (Settings → Graphics to change)', 3200);
    }
  }
  if (perf().scale !== 'auto') return;
  // Resizing reallocates the render targets (a stall of its own), so only change after the frame
  // rate has stayed low (or high) for a while, and never twice within a few seconds.
  const cap = fpsCap() || 60; // a 30 FPS cap is not a sagging frame rate
  dynRes.low = fpsAvg < Math.min(45, cap * 0.75) ? dynRes.low + dt : 0;
  dynRes.high = fpsAvg > Math.min(58, cap * 0.95) ? dynRes.high + dt : 0;
  if ((dynRes.cool -= dt) > 0) return;
  let pr = dynRes.pr;
  if (dynRes.low > 1.5) pr = Math.max(BASE_PR * 0.45, pr - 0.2);
  else if (dynRes.high > 10 && pr < BASE_PR) pr = Math.min(BASE_PR, pr + 0.1);
  if (Math.abs(pr - dynRes.pr) < 0.01) return;
  dynRes.cool = 6; dynRes.low = 0; dynRes.high = 0;
  dynRes.pr = pr;
  renderer.setPixelRatio(pr);
  applySize();
}

const input = new Input();
const padNav = createPadNav();
input.bindCanvas(canvas);
input.bindStick($('#stick-l'), 'l');
input.bindStick($('#stick-r'), 'r');
{ // On foot, touch: left half moves, right half looks (the fixed sticks stay for the Sparrow).
  const zones = document.createElement('div'); zones.id = 'touch-zones'; zones.className = 'touch-only';
  const ring = document.createElement('div'); ring.id = 'zone-stick'; ring.hidden = true; ring.innerHTML = '<i></i>';
  $('#hud').prepend(zones); $('#hud').appendChild(ring);
  input.bindZones(zones, ring);
}
for (const [id, a] of [['#btn-fire1', 'fire1'], ['#btn-fire2', 'fire2'], ['#btn-action', 'action'], ['#btn-jump', 'jump'], ['#btn-boost', 'boost']]) input.bindButton($(id), a);
// Touch fire buttons also drive the operator's actions.
$('#btn-fire1').addEventListener('pointerdown', () => input.touch.held.add('fire'));
$('#btn-fire1').addEventListener('pointerup', () => input.touch.held.delete('fire'));
$('#btn-fire2').addEventListener('pointerdown', () => input.touch.held.add('grenade'));
$('#btn-fire2').addEventListener('pointerup', () => input.touch.held.delete('grenade'));
input.bindButton($('#btn-kit'), 'kit');
const actionWheel = new ActionWheel(input);
// Two flags: .phone = a touch device (never cleared), .touch = the touch HUD is on (a gamepad can turn it off).
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch', 'phone');
// Share of buildings with walk-in interiors (the host's value is used by everyone in multiplayer).
const INTERIORS = matchMedia('(pointer: coarse)').matches ? 0.25 : 0.5;
addEventListener('touchstart', () => { document.body.classList.add('touch', 'phone'); applyPadUI(); }, { once: true, passive: true });

const hud = new Hud();
const fieldHud = new FieldHud();
const screenFx = new ScreenFx((Date.now() / 86400000) | 0); // same wear all day: it is your rig
// F8 (or ?aidebug): what every nearby machine is thinking, drawn over the game.
const aiDebug = new AiDebug();
aiDebug.onToggle = (on) => hud.toast(on ? 'AI debug overlay on (F8)' : 'AI debug overlay off', 1400);
// F9 (or ?debug, or Settings): developer debug mode for testing, spawning and getting around a ward.
const devFocus = () => (game.controlMode === 'drone' && game.bot ? game.bot : game.human?.alive ? game.human : null);
function devTeleport(where) {
  const who = devFocus(), w = game.world; if (!who || !w) return;
  let x, z;
  if (where === 'home') ({ x, z } = w.home);
  else if (where === 'random') { const p = w.randomGroundPoint?.(); if (!p) return; ({ x, z } = p); }
  else { const yaw = who === game.human ? who.yaw : Math.atan2(-camera.getWorldDirection(_devV).x, -_devV.z); x = who.pos.x - Math.sin(yaw) * 30; z = who.pos.z - Math.cos(yaw) * 30; }
  devPlace(who, x, z);
}
// Put whoever you control on the ground at (x, z), or 3 m over it for a Sparrow. False if they can't move.
function devPlace(who, x, z) {
  const y = game.world.groundAt(x, z);
  if (who === game.human) {
    if (who.vehicle) { hud.toast('Leave the vehicle first', 1200); return false; }
    who.body.setTranslation({ x, y: y + who.S.center + 0.1, z }, true); who.pos.set(x, y, z); who.vel.set(0, 0, 0); who.vy = 0;
  } else {
    who.body.setTranslation({ x, y: y + 3, z }, true); who.body.setLinvel({ x: 0, y: 0, z: 0 }, true); who.pos?.set(x, y + 3, z);
  }
  return true;
}
// Go: the next place of a kind in this ward, facing it. Pressing again moves on to the following one.
const devNext = {};
function devGo(id) {
  const who = devFocus(); if (!who || !game.running) return;
  if (game.loom?.active) return hud.toast('Leave the Loom first', 1200);
  const name = DEV_PLACES.find((p) => p.id === id).name, list = placesOf(game, id);
  if (!list.length) return hud.toast(`No ${name.toLowerCase()} left in this ward`, 1600);
  const i = (devNext[id] ?? 0) % list.length, p = list[i];
  if (!devPlace(who, p.at.x, p.at.z)) return;
  devNext[id] = i + 1;
  if (who === game.human) {
    who.yaw = yawTo(p.at, p.look); who.pitch = 0;
    if (id === 'loom') who.giveWeapon('hack'); // the junction only answers the hack deck
  }
  hud.toast(`${name} ${i + 1} of ${list.length}${p.note ? ` · ${p.note}` : ''}`, 1800);
}
function devGive(what) {
  const h = game.human; if (!game.running || !h?.alive) return;
  if (what === 'silver') return game.earn(500, 'debug');
  if (h.machine) return hud.toast('Free Folk gear: Falconers only', 1400);
  if (what === 'supplies') {
    h.resupply(10); // plates, limbs, dressings, bolts, grenades, health
    for (const k of h.weapons) if (HUMAN_WEAPONS[k].mag) h.ammo[k].mag = h.W(k).mag;
    if (h.kit) for (const k of Object.keys(KIT)) h.kit[k] = KIT_MAX;
    h.medkits = 3; h.spareParts = Math.max(h.spareParts, 20);
    game.hangar?.chargeAll(1);
    if (game.bot) { game.bot.energy = game.bot.stats.energy; game.bot.tools.forEach((t) => t.refill?.()); }
    hud.toast('Full ammo, kit, scrap and Sparrow batteries', 1600);
  } else if (what === 'sparrow') {
    if (game.hangar.count >= MAX_DRONES) return hud.toast(`You carry ${MAX_DRONES} Sparrows already`, 1400);
    game.hangar.drones.push(game.hangar.fresh(game.design));
    hud.toast(`Sparrow added (${game.hangar.count}/${MAX_DRONES})`, 1400);
  } else if (what === 'fittings') openGunsmith(true);
  else if (what === 'builder') openRedesign(true);
}
// Writs: the host decides, and a building test has none.
function devWritOk() {
  if (!game.running || !game.mission) { if (game.testing) hud.toast('No writs in a building test', 1400); return false; }
  if (game.net && !game.net.isHost) { hud.toast('Only the host can change the writ', 1400); return false; }
  return true;
}
function devMission(type) {
  if (!devWritOk() || game.traveling || game.runOver) return;
  if (game.side === 'machine') return hud.toast('Free Folk writs only', 1400);
  game.exitOpen = false; game.huntOn = false;
  const cfg = { ...generateMission(Math.floor(Math.random() * 1e9), type), mods: [] }; // no random trials
  game.startMission(cfg);
  game.net?.send({ t: 'mnew', mission: cfg });
  hud.toast(`Writ started: ${game.mission.name}`, 1600);
}
function devEndMission(win) {
  if (!devWritOk()) return;
  if (game.mission.done) return hud.toast('This writ is already over: start another', 1600);
  game.mission.finish(win, win ? 'Won from debug mode.' : 'Lost from debug mode.');
}
const _devV = new THREE.Vector3();
const devDebug = new DevDebug({
  onToggle: (on) => { settings.devDebug = on; saveSettings(); const c = $('#opt-devdebug'); if (c) c.checked = on; hud.toast(on ? 'Debug mode on (F9)' : 'Debug mode off', 1400); },
  toggleAi: () => aiDebug.toggle(),
  aiOn: () => aiDebug.on,
  spawn: (type) => {
    const who = devFocus(); if (!who || !game.enemies) return;
    camera.getWorldDirection(_devV); _devV.y = 0; _devV.normalize();
    const x = who.pos.x + _devV.x * 14, z = who.pos.z + _devV.z * 14;
    const e = game.enemies.spawn(type, new THREE.Vector3(x, game.world.groundAt(x, z) + 0.3, z));
    hud.toast(e ? `Spawned ${e.T?.name || type}` : 'Machine cap reached', 900);
  },
  teleport: devTeleport,
  go: devGo,
  give: devGive,
  weapon: (k) => {
    if (!game.running || !game.human?.alive) return;
    hud.toast(game.human.giveWeapon(k) ? `${HUMAN_WEAPONS[k].name} in hand` : 'Free Folk gear: Falconers only', 1400);
  },
  // Weapon familiarity: how fast it is learned, or a level for the weapon in hand. Not saved once touched here.
  famRate: (rate) => { game.familiarity.testing = true; game.familiarity.rate = rate; },
  famLevel: (level) => {
    const F = game.familiarity, h = game.human; F.testing = true;
    if (level === null) { F.reset(); return hud.toast('Weapon familiarity reset', 1200); }
    if (h?.weapon) { F.setLevel(h.weapon, level); hud.toast(`${HUMAN_WEAPONS[h.weapon].name}: ${F.text(h.weapon)}`, 1400); }
  },
  mission: devMission,
  endMission: devEndMission,
  clear: () => { for (const e of [...(game.enemies?.list || [])]) game.enemies.kill(e, null, null, true); },
  readout: () => {
    const who = devFocus(), p = who?.pos;
    return `pos ${p ? `${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}` : '-'}\nseed ${game.world?.seed ?? '-'}  machines ${game.enemies?.list.length ?? 0}\n${fpsAvg.toFixed(0)} fps${devDebug.god ? '  GOD' : ''}`;
  },
});
let builder = null;
const ensureBuilder = async () => builder ||= new (await import('./ui/builder.js')).Builder();
input.onDevice = () => { applyPadUI(); if (game.bot) hud.setupDrone(game.bot); };

/* Phone with a gamepad (Settings → Game). On a touch device the sticks and buttons cover the screen;
   with a pad in hand they only get in the way. settings.padTouch: 'auto' hides them while the pad is the
   last thing used (touch the screen and they come back), 'connected' whenever a pad is plugged in, 'show'
   never hides them. settings.padLayout 'full' drops the thumb-room phone layout for the desktop one while
   the pad drives; padNav keeps Menu and Full-screen; padScale sizes the HUD for a phone held at arm's length. */
function applyPadUI() {
  const b = document.body;
  const phone = b.classList.contains('phone');
  const padUsed = input.device === 'pad', padIn = !!input.pad.connected || padUsed;
  const mode = settings.padTouch || 'auto';
  const padDrives = phone && (mode === 'connected' ? padIn : mode === 'auto' && padUsed);
  b.classList.toggle('hud-min', phone && settings.hudMin !== false);
  b.classList.toggle('pad-notouch', padDrives);
  const full = padDrives && settings.padLayout === 'full';
  b.classList.toggle('touch', phone && !full);
  b.classList.toggle('pad-full', full); // desktop placement, but still sized for a phone screen
  b.classList.toggle('pad-nonav', padDrives && settings.padNav === false);
  b.style.setProperty('--pad-hud', padDrives ? String((settings.padScale ?? 100) / 100) : '1');
  if (padDrives && !store.get('skydrone.padhint')) { store.set('skydrone.padhint', '1'); hud.toast('Gamepad: touch controls hidden. Settings → Game → Phone with a gamepad', 4000); }
}
addEventListener('gamepadconnected', () => { input.poll?.(); applyPadUI(); });
addEventListener('gamepaddisconnected', () => setTimeout(() => { input.setDevice(document.body.classList.contains('phone') ? 'touch' : 'kbm'); applyPadUI(); }, 0));

// ---------- game state ----------
const game = {
  runlog: new RunLog(),
  get standing() { return getStanding(); },
  get perfPreset() { return perf().preset; },
  scene, camera, renderer, input, hud,
  thermal: new Thermal(),
  combat: null, enemies: null, world: null, bot: null, human: null, net: null, mission: null,
  selfId: 'local',
  pilotName: settings.pilot || 'Pilot',
  design: null,
  worldConfig: { kind: 'arena' },
  missionCfg: null,
  enemyCfg: null,
  physicsBudget: physicsBudget({ phone: COARSE }),
  friendlyFire: false,
  scores: new Map(),
  controlMode: 'human',
  droneState: 'ready',
  rebuildT: 0,
  camMode: settings.cam || 'fpv',
  thirdPerson: settings.shoulderCam !== false, // over the shoulder on foot by default (V/B toggles)
  shoulder: 1, // 1 right shoulder, -1 left; leaning swaps it
  gimbal: 0,
  heatOn: false,
  blackHot: !!settings.blackHot,
  flightMode: settings.flightMode || 'beginner',
  rangeScale: 1,
  crouchMode: settings.crouchMode || 'toggle',
  money: 0,
  mods: loadMods(),
  familiarity: Familiarity.load(), // weapon XP, kept between runs
  saveFamiliarity: () => { if (!game.familiarity.testing) game.familiarity.save(); }, // levels set from debug mode are not kept
  mercs: null,
  mode: settings.mode || 'skirmish',
  mapIndex: 0,
  gogglesOn: false,
  sideMissions: 0,
  playerStats: new Map(),
  drops: [],
  agl: null,
  running: false,
  paused: false,
  stats: { kills: 0, operatorDowns: 0, dronesLost: 0, start: 0, damage: 0, ff: 0, style: 0, droneTime: 0, mercKills: 0 },
  lastPos: new THREE.Vector3(),

  ownerOf: (c) => (c ? phys.owners.get(c.handle) : null),
  getFocus: () => (game.controlMode === 'drone' && game.bot ? game.bot.pos : game.human ? game.human.pos : game.lastPos),
  toast: (m, ms) => hud.toast(m, ms),
  lanterns: [],
  pings: [],
  // Signal-Lantern relay: a brass lamp on a tripod. Lantern-link controllers hop through these.
  placeLantern(pos) {
    const g = new THREE.Group();
    const brass = new THREE.MeshStandardMaterial({ color: '#8a6a2a', metalness: 0.6, roughness: 0.4 });
    // Set down on flood water it becomes a buoy: a tarred drum that rides the surface.
    const buoy = game.world.waterDepthAt?.(pos.x, pos.z) > 0.35;
    if (buoy) {
      const tar = new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 0.8 }), band = new THREE.MeshStandardMaterial({ color: '#8a2a1e', roughness: 0.7 });
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.5, 10), tar); drum.position.y = 0.05; g.add(drum);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.325, 0.31, 0.12, 10), band); b.position.y = 0.2; g.add(b);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 5), brass); mast.position.y = 0.65; g.add(mast);
    }
    for (let k = 0; k < (buoy ? 0 : 3); k++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.05, 5), brass);
      const a = (k * Math.PI * 2) / 3; leg.position.set(Math.cos(a) * 0.18, 0.5, Math.sin(a) * 0.18); leg.rotation.set(Math.sin(a) * 0.17, 0, -Math.cos(a) * 0.17);
      g.add(leg);
    }
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.16), new THREE.MeshStandardMaterial({ color: '#ffcf7a', emissive: '#ff9a1f', emissiveIntensity: 2.2 }));
    lamp.position.y = 1.1; g.add(lamp);
    g.position.copy(pos);
    scene.add(g);
    game.thermal?.add(g, 0.7);
    const l = { pos: pos.clone().setY(pos.y + 1.1), g, lamp, t: 0, hp: buoy ? 45 : 30, buoy };
    // A collider so machines (and stray rounds) can knock it out.
    l.col = own(phys.world.createCollider(R.ColliderDesc.cuboid(0.2, 0.6, 0.2).setTranslation(pos.x, pos.y + 0.6, pos.z).setCollisionGroups(GROUPS.prop)), 'lantern', l);
    game.lanterns.push(l);
    hud.toast(buoy ? `Signal-Lantern buoy afloat (${game.lanterns.length})` : `Signal-Lantern set (${game.lanterns.length})`, 1000);
    g.scale.set(1, 0.01, 1); sfx.lantern();
    return l;
  },
  // A lantern glows warm and hums on the Song's own bands: the Host hunts them.
  breakLantern(l, d = 99) {
    if (!game.lanterns.includes(l)) return;
    l.hp -= d;
    if (l.hp > 0) return;
    game.lanterns.splice(game.lanterns.indexOf(l), 1);
    if (l.col) { disown(l.col); phys.world.removeCollider(l.col, true); }
    scene.remove(l.g); game.thermal?.remove(l.g);
    game.combat?.sparks(l.pos.clone(), new THREE.Vector3(0, 1, 0), 10);
    hud.toast('A Signal-Lantern went dark', 1600);
  },
  operatorPos: () => (game.human?.alive ? game.human.pos : game.world.home),

  supplyPoints() {
    const pts = [];
    if (game.human?.alive) pts.push({ pos: game.human.center, r: AURA_RADIUS + 0.5 });
    for (const h of game.net?.humans.values() || []) if (h.alive) pts.push({ pos: h.center, r: AURA_RADIUS + 0.5 });
    // Rooftop helipads charge drones (no repairs or ammo).
    for (const p of game.world?.pads || []) if (p.kind === 'helipad') pts.push({ pos: (p.v ||= new THREE.Vector3(p.x, p.y + 0.8, p.z)), r: 4.5, chargeOnly: true });
    return pts;
  },

  // Everything the machines can shoot at.
  targets() {
    const T = [];
    const h = game.human, b = game.bot;
    // vis: how conspicuous the target is (stance, motion, cover); noise: recent gunfire; lit: own light source.
    // noiseR: how far your movement can be heard (sprinting is loud, prone is silent; drones whine).
    const stepNoise = (sp, stance, sprint, kg) => stepNoiseR(sp, stance, sprint, kg); // stamina.js: weight makes each step louder
    const cv = h?.alive && game.blinds ? game.blinds.cover(h.pos) : { vis: 1, noise: 1 }, shroud = cv.vis;
    if (h?.alive) T.push({ id: game.selfId, kind: 'human', local: true, alive: true, pos: h.center, vel: h.vel, vis: h.visibility() * shroud, noise: h.noiseT > 0, lit: !!h.flashlight, noiseR: h.vehicle ? 40 : (h.weapon === 'hack' ? (h.scent || 0) * 5 : 0) + stepNoise(h.moved || 0, h.stance, h.sprinting, h.machine ? 0 : h.loadKg) * (h.swimNow ? 0.3 : h.wetT > 0 && (h.moved || 0) > 0.3 ? 1.6 : 1) * cv.noise + (cv.hot ? 14 : 0), side: game.side });
    if (b?.alive) {
      const sp = b.preVel.length(), lvl = b.loco.level || 0;
      // Cold frames are seen late; cable-crawlers are near silent; fibre has no radio to hack.
      const U = game.upg, dark = b.lost && U.has('perch'); // Link-Loss Perch: settled and dark
      const cold = (b.P.frame.cold ? 0.6 : 1) * (dark ? 0.3 : 1) * (U.has('coldbird') ? 1.15 : 1), quiet = (b.P.loco.quiet ? 0.3 : 1) * (U.has('quietwings') ? 0.6 : 1) * (U.has('diversity') ? 1.25 : 1) * (dark ? 0 : 1);
      T.push({ id: game.selfId, kind: 'bot', local: true, alive: true, pos: b.pos.clone(), vel: b.preVel, vis: Math.min(1.4, 0.35 + lvl * 0.6 + sp / 40) * cold, noise: b.tools.some((t) => t.cool > 0 && t.kind === 'gun'), noiseR: b.powered ? (b.air ? 10 + lvl * 35 : 3 + lvl * 12) * quiet : 0, side: game.side, wired: !!b.P.controller.fibre,
        sealed: U.has('sealed') || !!b.laser, hard: (U.has('quiet') ? 2 : 1) * (U.has('hardened') ? 2 : 1) });
    }
    for (const [id, rh] of game.net?.humans || []) if (rh.alive) T.push({ id, kind: 'human', local: false, alive: true, pos: rh.center, vel: rh.vel, vis: rh.stance === 'prone' ? 0.3 : rh.stance === 'crouch' ? 0.6 : 0.9, noiseR: stepNoise(rh.vel.length(), rh.stance, rh.vel.length() > 7), side: rh.side });
    for (const [id, r] of game.net?.remotes || []) if (r.alive) { const U = game.net.upgs?.get(id) || new Set(); T.push({ id, kind: 'bot', local: false, alive: true, pos: r.position.clone(), vel: new THREE.Vector3(), vis: 0.8, side: game.net.humans.get(id)?.side, sealed: U.has('sealed'), hard: (U.has('quiet') ? 2 : 1) * (U.has('hardened') ? 2 : 1) }); }
    if (!game.net || game.net.isHost) for (const m of game.mercs?.list || []) if (m.alive && !m.inside) T.push({ id: m.id, kind: 'merc', local: true, alive: true, pos: m.center, vel: m.vel, vis: m.anim.prone ? 0.25 : m.anim.crouch ? 0.6 : 1.0, noise: m.firedT > 0, ref: m, noiseR: m.vel.length() > 4 ? 18 : m.vel.length() > 0.5 && !m.anim.crouch ? 7 : 0 });
    if (game.side !== 'machine') game.lanterns.forEach((l, i) => T.push({ id: 'L' + i, kind: 'lantern', local: true, alive: true, pos: l.pos.clone().setY(l.pos.y + 0.7), vel: new THREE.Vector3(), vis: 1.1, lit: true, noiseR: 6, ref: l, side: 'human' }));
    return T;
  },

  // What the machines hunt: everyone not on their side.
  machineTargets() { return game.targets().filter((t) => t.side !== 'machine'); },
  alliedOwner(o) {
    if (o.type === 'human' || o.type === 'bot') return game.side === 'machine';
    if (o.type === 'rhuman' || o.type === 'remote') return game.net?.humans.get(o.ref.id)?.side === 'machine';
    return false;
  },

  players() {
    const P = [{ id: game.selfId, human: game.human?.alive ? game.human.pos.clone() : null, bot: game.bot?.alive ? game.bot.pos.clone() : null }];
    for (const [id, h] of game.net?.humans || []) {
      const r = game.net.remotes.get(id);
      P.push({ id, human: h.alive ? h.position.clone() : null, bot: r?.alive ? r.position.clone() : null });
    }
    return P;
  },

  aimDirection(bot) {
    const q = bot.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), game.gimbal));
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    // Target Identifier aim assist: bend shots onto a locked target within 6°.
    const lock = hud.lock;
    if (bot.hasTargeting && lock?.alive) {
      const to = lock.center.add(new THREE.Vector3(0, lock.T.kind === 'flyer' ? 0 : 0.3, 0)).sub(bot.pos);
      if (dir.angleTo(to) < 6 * DEG) return to.normalize();
    }
    // Tracker, Not Pilot (†): hold on the machine nearest the aim, within 8° and 80 m.
    if (game.upg.has('tracker') && bot === game.bot) {
      let best = null, ba = 8 * DEG;
      for (const e of game.enemies?.list || []) {
        if (!e.alive) continue;
        const to = e.center.sub(bot.pos), d = to.length(); if (d > 80) continue;
        const a = dir.angleTo(to); if (a < ba) { ba = a; best = to; }
      }
      if (best) return best.normalize();
    }
    return dir;
  },

  nearestThreat(pos, r) {
    for (const e of game.enemies?.list || []) if (e.center.distanceTo(pos) < r + 0.8) return e;
    if (game.friendlyFire) for (const p of game.net?.remotes.values() || []) if (p.alive && p.position.distanceTo(pos) < r) return p;
    return null;
  },

  // ---------- damage routing ----------
  // opt.aimed: an aimed shot (weak points and plates apply); opt.pry: a silent crossbow bolt's plate damage.
  hitEnemy(e, dmg, impulse, point, opt = {}) {
    if (!e?.alive || game.side === 'machine') return;
    if (e.spottedT > 0) dmg *= SPOT_BONUS * (game.role === 'sapper' ? ROLE_K.sapper.markedDmg : 1); // marked by a Sparrow: you know where to hit (a sapper knows best)
    game.stats.damage += dmg;
    if (!game.net || game.net.isHost) game.enemies.damage(e, dmg, impulse, point, game.selfId, opt);
    else { game.net.send({ t: 'hit', id: e.id, d: dmg, i: impulse.toArray(), p: point.toArray(), a: opt.aimed ? 1 : 0, y: opt.pry || 0 }); game.enemies.flinch(e, dmg, new THREE.Vector3(impulse.x, 0, impulse.z).normalize()); }
    $('#reticle').classList.add('hit');
    clearTimeout(game._hm);
    game._hm = setTimeout(() => $('#reticle').classList.remove('hit'), 120);
  },
  hitCore(ref, d) { game.mission?.hitCore(ref, d, game.selfId); },
  hitMerc(m, d) {
    if (!m?.alive) return;
    game.stats.damage += d;
    if (!game.net || game.net.isHost) game.mercs.damage(m, d, game.selfId);
    else game.net.send({ t: 'hitm', id: m.id, d });
  },
  payBounty(id, amt) {
    if (id === game.selfId) { game.earn(amt, 'Sellsword bounty'); game.stats.mercKills++; }
    else game.net?.t.sendTo(id, { t: 'money', amt, why: 'Sellsword bounty', merc: 1 });
  },
  earn(amt, why) { game.money += amt; hud.toast(`+${amt} silver · ${why}`, 1200); },
  empMachines(pos, r, secs) {
    if (game.role === 'sapper') { r *= ROLE_K.sapper.empR; secs *= ROLE_K.sapper.empSecs; }
    if (!game.net || game.net.isHost) game.enemies.emp(pos, r, secs, game.selfId);
    else game.net.send({ t: 'empm', p: pos.toArray(), r, s: secs });
    game.mission?.empLocks?.(pos, r); // a lock box shorts open (clients forward it as a hit)
    game.wardCages?.empLocks(pos, r);
    game.relays?.empLocks(pos, r);
  },
  // Lance hand-off: marks called over the radio. Local marks are set here; the lance gets them by id.
  callMarks(list, secs, quiet) {
    const ids = [];
    for (const e of list) { if (!e?.alive) continue; e.spottedT = Math.max(e.spottedT || 0, secs); e.markBy = game.selfId; ids.push(e.id); }
    if (ids.length && game.net) game.net.send({ t: 'mark', ids, s: secs, r: game.role, n: game.pilotName });
    if (!quiet && ids.length) hud.toast(`Called ${ids.length} mark${ids.length > 1 ? 's' : ''} to the lance`, 1000);
  },
  onMarks(m, from) {
    let n = 0;
    for (const id of m.ids || []) { const e = game.enemies?.byId?.(id); if (e?.alive) { if (!(e.spottedT > 0)) n++; e.spottedT = Math.max(e.spottedT || 0, m.s || 10); if (from) e.markBy = from; } }
    if (n && performance.now() > (game.markToastT || 0)) { game.markToastT = performance.now() + 3500; sfx.mark(); hud.toast(`${m.n || 'A lance-mate'} (${roleOf(m.r).name}) calls ${n} mark${n > 1 ? 's' : ''}`, 1300); game.telemetry?.push?.(`LANCE ${roleOf(m.r).tag} MARK ×${n}`, 'ok'); }
  },
  tetherMachine(e, len) {
    if (!game.net || game.net.isHost) game.enemies.tether(e, () => (game.bot?.alive ? game.bot.pos : null), len, 14, game.selfId);
    else game.net.send({ t: 'tether', id: e.id, len });
  },
  releaseTether(e) {
    if (!game.net || game.net.isHost) game.enemies.release(e);
    else game.net.send({ t: 'untether', id: e.id });
  },
  // Diegetic cue while you wear the goggles: you feel the hit. The headset jolts the feed, the
  // goggles slip and daylight leaks in at the edge, and you hear the impact through your body.
  // Rare: a machine traced a drone's control link back to its operator. Squadmates nearby head there.
  traceLink(ownerId, e) {
    const op = ownerId === game.selfId ? game.human?.pos : game.net?.humans.get(ownerId)?.position;
    if (!op || !game.enemies) return;
    const U = ownerId === game.selfId ? game.upg : game.net?.upgs?.get(ownerId);
    if (U?.has('quiet') && Math.random() < 0.5) return; // Quiet Tether
    if (ownerId === game.selfId && game.bot?.laser) return; // Laser Tether: no radio to trace
    // Offset Voice: the trace resolves to the nearest Signal-Lantern, and they go to break it.
    const lan = U?.has('offset') && (game.lanterns || []).filter((l) => l.pos.distanceTo(op) < 250).sort((a, b) => a.pos.distanceTo(op) - b.pos.distanceTo(op))[0];
    if (lan) {
      for (const m of game.enemies.list) if (m.alive && !m.target && m.position.distanceTo(e.position) < 120) { m.heard = lan.pos.clone(); m.heardT = 0; }
      game.alert?.raise(lan.pos, 0.8);
      if (ownerId === game.selfId) { game.bb.traced++; hud.toast('Your signal was traced — to your Signal-Lantern. They go to break it.', 3000); }
      return;
    }
    if (ownerId === game.selfId) game.bb.traced++;
    const decoy = game.gadgets?.mimicNear(op);
    const guess = decoy || op.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, 0, (Math.random() - 0.5) * 30));
    for (const m of game.enemies.list) if (m.alive && !m.target && m.position.distanceTo(e.position) < 120) { m.heard = guess.clone(); m.heardT = 0; }
    game.alert?.raise(guess, 0.8);
    if (decoy) { if (ownerId === game.selfId) hud.toast('Your signal was traced — to the Mimic-Beacon. They go there.', 3000); return; }
    if (ownerId === game.selfId) hud.toast('⚠ Your Sparrow signal was traced — machines are moving on your position', 3000);
    else game.net?.t.sendTo(ownerId, { t: 'traced' });
  },
  // Rare, gentle: lean the machine mix against how you've been winning lately.
  adaptSpawns() {
    const log = (game.killLog || []).splice(0);
    const cfg = game.enemies?.cfg;
    if (!cfg || log.length < 8) return;
    const drone = log.filter((k) => k.drone).length / log.length, far = log.filter((k) => k.far).length / log.length;
    cfg.typeBoost = {};
    if (drone > 0.6) Object.assign(cfg.typeBoost, { hk: 1.5, swarmer: 1.3, infiltrator: 1.3 });
    if (far > 0.5) Object.assign(cfg.typeBoost, { runner: 1.4, crawler: 1.2 });
  },

  // ---- hacking ----
  applyHack(e, payload) { game.enemies?.applyHack(e, payload, game.selfId); },
  // Host -> drone owner: a T-Infiltrator is breaking into your drone's control link.
  droneIntrusion(id, hid, eta, pos) {
    if (id === game.selfId) onIntrusion(hid, eta);
    else game.net?.t.sendTo(id, { t: 'intr', h: hid, eta });
  },
  droneIntrusionEnd(id, hid, why) {
    if (id === game.selfId) endIntrusion(why);
    else game.net?.t.sendTo(id, { t: 'intrx', h: hid, w: why });
  },
  droneHijack(id, hid, secs) {
    if (id === game.selfId) onHijack(hid, secs);
    else game.net?.t.sendTo(id, { t: 'hijack', h: hid, s: secs });
  },

  onOperatorHit(d, side = 0, part = 'torso') {
    const k = Math.min(1, d / 25);
    game.jolt = { t: 0.45, max: 0.45, k: Math.max(0.35, k), side: side || (Math.random() < 0.5 ? -1 : 1), head: part === 'head' };
    sfx.bodyHit(0.5 + k * 0.5);
    input.rumble(0.5 + k * 0.5, 220);
  },
  damagePlayer(id, d, which = 'b') { if (game.friendlyFire || (game.net?.humans.get(id)?.side || 'human') !== game.side) { game.stats.ff += d; game.net?.t.sendTo(id, { t: 'dmg', d, w: which }); } },
  applyLocalDamage(w, d, cause, opts) {
    if (w === 'h') game.human?.damage(d, cause, opts);
    else if (game.bot) game.bot.damage(d * (1 - game.bot.stats.armor), cause);
  },
  applyLocalEmp(w, secs) {
    if (w === 'b' && game.bot) { const k = game.upg.has('hardened') ? 0.5 : 1; if (game.upg.has('coldbird')) { game.bot.throttleT = secs * k; game.bot.empT = secs * k * 0.25; } else game.bot.empT = secs * k; hud.toast('EMP — Sparrow systems down', 1500); }
    if (w === 'h' && game.human) { game.human.flash = 1; game.screenFx?.event('emp', { secs }); hud.toast('EMP blast', 900); }
  },
  damageOwner(o, d, cause, opts = {}) {
    if (!opts.merc && game.alliedOwner(o)) return; // machines don't hurt their own
    if (o.type === 'gate') { game.gates?.damage(o.ref, d, false); return; }
    if (o.type === 'pavise') { game.gadgets?.damage(o.ref, d); return; }
    if (o.type === 'lantern') { game.breakLantern(o.ref, d); return; }
    if (o.type === 'mast') { o.ref.hitMast(d); return; }
    if (o.type === 'shepherd') { o.ref.hit(d); return; }
    if (o.type === 'vehicle') { game.vehicles?.damage(o.ref, d); return; }
    if (o.type === 'merc') { if (!game.net || game.net.isHost) game.mercs?.damage(o.ref, d, 'machine'); return; }
    if (o.type === 'human') game.human?.damage(d, cause, opts);
    else if (o.type === 'bot') game.bot?.damage(d * (1 - game.bot.stats.armor), cause);
    else if (o.type === 'rhuman') game.net?.t.sendTo(o.ref.id, { t: 'edmg', w: 'h', d, c: cause, p: partAt(o.ref.position, o.ref.yaw || 0, o.ref.crouch, opts.point) });
    else if (o.type === 'remote') game.net?.t.sendTo(o.ref.id, { t: 'edmg', w: 'b', d, c: cause });
    else if (o.type === 'merc') game.mercs?.damage(o.ref, d, 'machine');
  },
  damageTarget(t, d, cause, opts = {}) {
    if (t.side === 'machine') return;
    if (t.kind === 'merc') { game.mercs?.damage(t.ref, d, 'machine'); return; }
    if (t.kind === 'lantern') { game.breakLantern(t.ref, d); return; }
    if (t.local) game.applyLocalDamage(t.kind === 'human' ? 'h' : 'b', d, cause, opts);
    else game.net?.t.sendTo(t.id, { t: 'edmg', w: t.kind === 'human' ? 'h' : 'b', d, c: cause, p: opts.part });
  },
  // A building's integrity ran out (decided by the host / solo player): bring it down everywhere.
  wreckBuilding(i, instant = false) {
    const b = game.world?.collapse?.(i, instant);
    if (!b) return;
    if (game.net?.isHost) game.net.send({ t: 'bwreck', i });
    game.loot?.settle(b); game.power?.wreck(i);
    if (instant) return;
    const cam = game.camera.position, dist = Math.hypot(cam.x - b.cx, cam.z - b.cz);
    sfx.explosion(dist * 0.5);
    game.input.rumble(Math.max(0.2, 1 - dist / 90), 900);
    game.enemies?.noise(new THREE.Vector3(b.cx, 0, b.cz), 140);
    const inside = (p) => { const dx = p.x - b.cx, dz = p.z - b.cz; return Math.abs(b.c * dx - b.s * dz) < b.hx + 0.4 && Math.abs(b.s * dx + b.c * dz) < b.hz + 0.4 && p.y < (b.y0 || 0) + b.h + 2; };
    const h = game.human;
    if (h?.alive && !h.vehicle && inside(h.pos)) {
      // Caught inside: badly hurt, and left on top of the rubble.
      const y = game.world.groundAt(h.pos.x, h.pos.z) + b.rubbleY(h.pos.x, h.pos.z) + 0.3;
      h.body.setTranslation({ x: h.pos.x, y: y + h.S.center + 0.1, z: h.pos.z }, true);
      h.pos.y = y; h.vy = 0;
      h.damage(65, 'Crushed by a collapsing building', { part: 'blast', from: new THREE.Vector3(b.cx, (b.y0 || 0) + b.h, b.cz) });
    }
    const bot = game.bot;
    if (bot?.alive && inside(bot.pos)) bot.damage(bot.maxHp * 0.7, 'Crushed');
    if (!game.net || game.net.isHost) {
      const buried = (game.enemies?.list || []).filter((e) => e.alive && inside(e.position));
      for (const e of buried) game.enemies.kill(e, null, null, false, false);
      if (buried.length && dist < 160) hud.poster({ k: 'The hall falls', t: buried.length > 1 ? `${buried.length} Buried` : 'Buried', s: buried.length > 1 ? 'Machines crushed beneath the stones.' : 'A machine crushed beneath the stones.', m: 'Collapse', ms: 2200 });
    }
  },
  enemyBlast(pos, r, dmg, cause) {
    for (const t of game.machineTargets()) {
      const d = t.pos.distanceTo(pos);
      if (d < r) game.damageTarget(t, dmg * (1 - d / r), cause, { part: 'blast', from: pos });
    }
    game.combat.blast(pos, r, dmg);
    game.gates?.blast(pos, r, dmg);
    game.net?.send({ t: 'eboom', p: pos.toArray().map((v) => +v.toFixed(2)), r, d: dmg });
  },
  enemyEmp(pos, r) {
    for (const t of game.machineTargets()) {
      if (t.pos.distanceTo(pos) > r) continue;
      if (t.kind === 'merc') continue;
      const secs = t.kind === 'bot' ? 4 : 1;
      if (t.local) game.applyLocalEmp(t.kind === 'bot' ? 'b' : 'h', secs);
      else game.net?.t.sendTo(t.id, { t: 'emp', w: t.kind === 'bot' ? 'b' : 'h', d: secs });
    }
  },
  replayEnemyFire(m) {
    const f = game.enemies?.fire;
    if (!f) return;
    if (m.k === 'line' || m.k === 'rail') f.beam(new THREE.Vector3(...m.a), new THREE.Vector3(...m.b), m.k);
    else f.spawn(m.k, new THREE.Vector3(...m.p), new THREE.Vector3(...m.v), { visual: true, ballistic: !!m.b, life: m.l });
  },
  announce(text) { hud.toast(text, 1800); game.net?.send({ t: 'ann', text }); },

  onEnemyKilled(e, by) {
    game.mission?.onEnemyKilled(e, by);
    if (by === game.selfId) game.dirKills = (game.dirKills || 0) + 1;
    if (by === game.selfId) game.killLog?.push({ drone: game.controlMode === 'drone', far: game.human ? game.human.pos.distanceTo(e.position) > 80 : false });
    if (!by || by === 'merc' || by === 'hack') return;
    const name = by === game.selfId ? game.pilotName : game.net?.remotes.get(by)?.name || 'Pilot';
    game.addKill(by, name);
    game.net?.send({ t: 'kill', by, name });
    if (by === game.selfId) game.money += 5; else game.net?.t.sendTo(by, { t: 'money', amt: 5 });
    // Lance hand-off: a mark one lance-mate called, broken by another, pays both.
    const caller = e.markBy;
    if (game.net && caller && caller !== by && e.spottedT > 0 && (caller === game.selfId || game.net.humans?.has(caller))) {
      for (const id of [caller, by]) {
        if (id === game.selfId) game.onHandoff(ROLE_K.handoff, id === caller ? name : null);
        else game.net.t.sendTo(id, { t: 'handoff', amt: ROLE_K.handoff, breaker: id === caller ? name : null });
      }
    }
  },
  onHandoff(amt, breaker) {
    game.stats.handoffs = (game.stats.handoffs || 0) + 1;
    game.earn(amt, breaker ? `Hand-off · ${breaker} broke your mark` : 'Hand-off · you broke a called mark');
    game.telemetry?.push?.(`LANCE HAND-OFF +${amt}`, 'ok');
  },
  addKill(by, name) {
    const s = game.scores.get(by) || { name, kills: 0 };
    s.kills++; s.name = name;
    game.scores.set(by, s);
    if (by === game.selfId) { game.stats.kills++; input.rumble(0.4, 120); }
    hud.scores(game);
  },
  onPlayersChanged() {
    for (const [id, r] of game.net?.remotes || []) if (!game.scores.has(id)) game.scores.set(id, { name: r.name, kills: 0 });
    hud.scores(game);
  },

  onBotImpact(bot, dv) {
    document.body.classList.add('shake');
    setTimeout(() => document.body.classList.remove('shake'), 400);
    input.rumble(Math.min(1, dv / 20), 200);
    if (dv > 10) sfx.crash();
  },

  onBotDestroyed(bot, reason) {
    const stray = bot !== game.bot;
    const meshes = [];
    bot.mesh.group.traverse((m) => { if (m.isMesh && !m.userData.noHeat) meshes.push(m); });
    game.combat.explosionFx(bot.pos.clone(), 2);
    sfx.explosion(game.camera.position.distanceTo(bot.pos));
    game.combat.spawnDebris(meshes, bot.pos.clone(), 4, 0.6);
    game.lastPos.copy(bot.pos);
    bot.dispose();
    game.stats.dronesLost++;
    if (!stray) game.bb.lost++;
    // Sealed Tether's catch: a bird lost near machines gives up its keys.
    if (!stray && game.upg.has('sealed') && game.enemies?.list.some((e) => e.alive && e.position.distanceTo(bot.pos) < 40)) {
      game.song?.raiseTrace(20, bot.pos); setTimeout(() => hud.toast('The Host reads the sealed keys off the wreck: Trace +20', 2200), 1900);
    }
    if (stray) { game.strays = game.strays.filter((s) => s !== bot); hud.toast(`A parked Sparrow was lost: ${reason}`, 1800); return; }
    game.bot = null;
    game.droneState = 'ready';
    silenceMotor();
    setControl('human');
    const n = game.hangar?.count ?? 0;
    hud.poster({ art: true, ascii: 'perch', k: 'Fallen from the sky', t: 'Sparrow Lost', s: reason, m: n ? `${n} Sparrow${n > 1 ? 's' : ''} left in your pack` : 'The mews is empty — build one at a forge', tone: 'lose', ms: 2600 });
    input.rumble(0.8, 400);
  },

  onHumanDown(h, cause) {
    if (h.vehicle) game.vehicles?.exit(h);
    // No gear loss: what you carried above the issue goes onto the operator you respawn as.
    if (h === game.human && !h.machine) { game.pack = surplus(h, packCtx(h)); game.packReady = true; }
    game.stats.operatorDowns++;
    game.lastPos.copy(h.pos);
    if (game.bot) game.bot.destroy('Falconer down — link lost');
    game.deadAt = performance.now();
    $('#dead-title').textContent = 'FALCONER DOWN';
    $('#dead-msg').textContent = cause || 'You were killed';
    $('#dead').hidden = false;
    setControl('human');
    sfx.crash();
    const anyAlive = [...(game.net?.humans.values() || [])].some((rh) => rh.alive);
    if (!anyAlive) { game.runlog.wardEnd(game, 'wiped'); setTimeout(() => showScoreboard('SQUAD WIPED', 'Every Falconer is down.'), 1200); }
  },

  onMissionEnd(win, text) {
    const ward = (game.mapIndex || 0) + 1, final = ward >= RUN_WARDS;
    const pay = win ? missionReward() : 0;
    if (win) game.earn(pay, 'Writ fulfilled');
    game.runlog.wardEnd(game, win ? 'win' : 'lose');
    if (!(final && win)) {
      hud.poster(win ? { ascii: 'knight', k: 'Writ fulfilled', t: 'Victory', s: text, m: `+${pay} silver  ·  Ward ${ward} of ${RUN_WARDS}`, tone: 'win' }
        : { k: 'The writ is broken', t: 'The Day is Lost', s: `${text} No bounty — but the postern still opens.`, m: `Ward ${ward} of ${RUN_WARDS}`, tone: 'lose' });
      if (final) { if (!game.net || game.net.isHost) setTimeout(() => game.newMission(), 5000); return; } // the Margrave still stands: try again
      game.openExit(EXIT_TIME * 1000);
      return;
    }
    // Ward 5 won: the run is over. The pack goes into the stash.
    bankPack('The run is over: your pack goes into the Eyrie stash');
    game.runOver = true;
    clearRun(); game.runlog.end(game, 'freed');
    game.exitOpen = false; game.huntOn = false;
    const el = $('#mission-end');
    el.querySelector('.panel').className = `panel end ${win ? 'win' : 'lose'}`;
    $('#me-title').textContent = 'The Burgh is Freed';
    $('#me-text').textContent = text;
    const mins = Math.floor((performance.now() - game.stats.start) / 60000), secs = Math.floor(((performance.now() - game.stats.start) / 1000) % 60);
    $('#me-stats').innerHTML = `<div><b>${game.stats.kills}</b>machines</div><div><b>${mins}:${String(secs).padStart(2, '0')}</b>time</div><div><b>${game.stats.dronesLost}</b>Sparrows lost</div><div><b>${game.stats.operatorDowns}</b>Falconer downs</div><div><b>${game.money}</b>silver</div><div><b>${Math.round(game.stats.style)}</b>style</div>`;
    $('#me-awards').innerHTML = awardsHtml();
    const canNext = !game.net || game.net.isHost;
    $('#btn-next').hidden = !canNext;
    $('#btn-next').textContent = game.repro ? 'Leave' : 'New run';
    $('#me-wait').hidden = canNext;
    el.hidden = false;
    input.enabled = false;
    document.exitPointerLock?.();
    sfx.beep();
  },

  onWelcome(m) { game._welcome?.(m); },

  onNetClosed(reason) {
    if (!game.running) return;
    leaveGame();
    msg(reason || 'Disconnected from the room.', true);
  },

  startMission(cfg) {
    game.mission?.dispose();
    game.runlog.wardStart(game, cfg);
    $('#mission-end').hidden = true;
    input.enabled = !game.paused;
    // Time of day: the host's / solo player's menu choice overrides the mission's (clients get it in the cfg).
    const tod = settings.timeOfDay || (settings.nightRun ? 'night' : 'day');
    if ((!game.net || game.net.isHost) && tod !== 'random' && !game.repro) cfg.time = tod; // a repro link keeps the photo's
    cfg.dark ??= settings.nightDark || 'dark'; // the host's choice travels with the mission
    game.missionCfg = cfg;
    game.world.setTime?.(cfg.time, cfg.dark);
    game.world.setFog?.(settings.fogOn !== false, settings.fogMult || 1);
    const mods = cfg.mods;
    game.rangeScale = mods.includes('interference') ? 0.6 : 1;
    if (game.enemies) {
      game.enemies.hpScale = mods.includes('elite') ? 1.25 : 1;
      game.enemyCfg.typeBoost = { heavy: mods.includes('elite') ? 2.5 : 1, sniper: mods.includes('elite') ? 2 : 1, swarmer: mods.includes('swarm') ? 4 : 1, hk: mods.includes('air') ? 4 : 1 };
    }
    game.mission = new Mission(game, cfg, !game.net || game.net.isHost);
    game.stats.start = performance.now();
    if (game.human) {
      game.human.flashlight = cfg.time === 'night' && !game.human.machine;
      if (mods.includes('lowammo')) { for (const a of Object.values(game.human.ammo)) halveAmmo(a); game.human.grenades = 2; }
    }
    const todName = { day: 'Lauds', golden: 'Nones', dusk: 'Vespers', night: 'Compline', fog: 'The Murk' }[cfg.time] || '';
    clearInterval(game._posterWait);
    const m = game.mission;
    game._posterWait = setInterval(() => {
      if (game.intro || game.coldOpen || game._coldOpenNext || !game.running || game.mission !== m) { if (game.mission !== m) clearInterval(game._posterWait); return; }
      clearInterval(game._posterWait);
      hud.poster({ ascii: game.side === 'machine' ? 'error' : 'roundel', k: game.side === 'machine' ? 'Directive of the Host' : 'A Writ of the Free Folk', t: m.name, s: m.brief, m: [`Ward ${(game.mapIndex || 0) + 1} of ${RUN_WARDS}`, `Bounty ${missionReward()} silver`, todName, ...(cfg.mods || []).map((x) => m.modInfo?.[x]?.name).filter(Boolean)].join('  ·  '), ms: 3200 });
      clearTimeout(game._briefT);
      game._briefT = setTimeout(() => hud.briefing(m), 3500);
    }, 200);
  },

  // After the writ: the far postern opens on a timer; when it runs out the Host hunts the party down.
  openExit(ms) {
    game.exitOpen = true; game.exitUntil = performance.now() + ms; game.huntOn = false; game.huntT = 0;
    setTimeout(() => {
      if (!game.exitOpen) return;
      hud.poster({ k: `The ${game.exitSide} postern opens`, t: 'Run for the Gate', s: `${Math.round(ms / 1000)} seconds before the bell tolls. Then the Host hunts you.`, m: `Exit: ${game.exitSide} gate  ·  next: Ward ${(game.mapIndex || 0) + 2} of ${RUN_WARDS}${(game.mapIndex || 0) + 2 === RUN_WARDS ? ' — the Iron Margrave' : ''}`, ms: 3200 });
    }, 3300);
  },

  tickExit(dt) {
    const el = $('#exit-chip');
    if (!game.exitOpen || !game.running) { if (!el.hidden) el.hidden = true; return; }
    const left = Math.max(0, (game.exitUntil - performance.now()) / 1000);
    const side = game.exitSide.toUpperCase();
    const txt = game.huntOn ? `HUNTED · reach the ${side} gate` : `POSTERN OPEN · ${side} GATE · ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    if (el.textContent !== txt) el.textContent = txt;
    el.hidden = false;
    el.classList.toggle('hunt', game.huntOn);
    el.classList.toggle('low', !game.huntOn && left < 20);
    if (!game.huntOn && left <= 0) {
      game.huntOn = true; game.huntT = 0.5;
      hud.poster({ k: 'The bell tolls', t: 'The Hunt', ascii: 'hound', s: 'The Host has your scent. Waves will run you down until you leave the ward.', m: `Exit: ${side} gate`, tone: 'lose', ms: 2800 });
      sfx.beep();
    }
    if (game.huntOn && (!game.net || game.net.isHost) && (game.huntT -= dt) <= 0) {
      const ward = game.mapIndex || 0;
      game.huntT = Math.max(12, 24 - ward * 3);
      const tgt = game.machineTargets().filter((t) => t.kind === 'human');
      const near = tgt.length ? tgt[Math.floor(Math.random() * tgt.length)].pos : game.human?.pos;
      if (near) {
        const before = game.enemies.list.length;
        game.enemies.spawnWave(3 + ward, near.clone(), 'swarm');
        for (const e of game.enemies.list.slice(before)) { e.aggro = true; e.aggroT = 60; e.hunter = true; }
      }
    }
  },

  newMission() {
    if (game.net && !game.net.isHost) return;
    const forced = forcedMission();
    const cfg = generateMission(Math.floor(Math.random() * 1e9), forced);
    if (game.road && game.side !== 'machine') cfg.mods = [...game.road.mods]; // the road chosen at the postern sets the trials
    game.startMission(cfg);
    game.net?.send({ t: 'mnew', mission: cfg });
  },
};
game.dev = devDebug;
if (settings.devDebug && !devDebug.on) devDebug.toggle(true, true);
{ const c = $('#opt-devdebug'); if (c) { c.checked = devDebug.on; c.addEventListener('change', () => devDebug.toggle(c.checked)); } }

// ---------- operator / drone ----------
function setControl(mode) {
  if (mode === 'drone' && !game.bot) mode = 'human';
  game.controlMode = mode;
  input.scheme = mode === 'drone' ? 'drone' : 'human';
  if (mode === 'human' && game.heatOn) setHeat(false);
  camera.fov = mode === 'drone' && game.bot ? game.bot.P.camera.fov : 75;
  camera.updateProjectionMatrix();
  hud.setMode(game);
}

// Putting the FPV goggles on / taking them off.
function goggles(mode) {
  if (game.switching) return;
  const el = $('#goggles');
  game.switching = true;
  el.className = mode === 'drone' ? 'on' : 'off';
  el.hidden = false;
  if (mode === 'drone') game.gogglesOn = true;
  setTimeout(() => { setControl(mode); if (mode !== 'drone') game.gogglesOn = false; }, 350);
  setTimeout(() => { el.hidden = true; el.className = ''; game.switching = false; }, 720);
}

function spawnHuman(intro = false) {
  $('#dead').hidden = true;
  game.human?.dispose();
  let sp = (game.testing && game.world.showcaseSpawn()) || game.world.humanSpawn(Math.floor(Math.random() * 4));
  const fd = game.side === 'machine' && game.warfront?.factoryDoor;
  if (fd) { const p = fd.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, 0, 2 + Math.random() * 3)); p.y = game.world.groundAt(p.x, p.z) + 0.1; sp = { pos: p, yaw: Math.atan2(game.world.home.x - p.x, game.world.home.z - p.z) + Math.PI }; intro = false; }
  game.human = new Human(game, sp.pos, sp.yaw);
  game.human.money = game.money;
  putOnPack(game.human, intro);
  if (game.missionCfg?.time === 'night' && !game.human.machine) game.human.flashlight = true;
  if (game.human.machine && game.redVision === undefined) game.redVision = true;
  game.gogglesOn = false;
  setControl('human');
  // Never leave a respawned operator with no way to get a drone.
  if (game.hangar && !game.hangar.count && !game.bot) game.hangar.drones.push(game.hangar.fresh(game.design));
  // Walk-in: the Falconer strides into the ward for a few paces.
  if (intro) {
    game.intro = { t: 0, dur: 2.6, hold: 0 };
    // A new run: first remember what a Falconer is for.
    if (!(game.mapIndex > 0) && game.side !== 'machine') {
      const it = game.intro; it.hold = 60;
      showRecall(eyrieName(game)).then(() => { it.hold = 0; });
    }
  }
}

function deployDrone() {
  const h = game.human;
  if (!h?.alive) return;
  const seat = game.vehicles?.seatOf(game.selfId);
  if (seat?.s === 0 && game.controlMode !== 'drone') { hud.toast('You are driving — let your partner fly, or pull over and get out', 1600); return; }
  if (game.bot && !game.bot.deadBattery) { goggles(game.controlMode === 'drone' ? 'human' : 'drone'); return; }
  launchDrone();
}

// Launch a carried drone. If one is already out it stays where it is (holding position) and you
// take control of the new one; Launch again cycles between your drones in the air.
function launchDrone(swap = false) {
  const h = game.human;
  if (!h?.alive) return;
  const hg = game.hangar;
  const flying = [game.bot, ...game.strays].filter((b) => b?.alive && !b.deadBattery);
  if (swap && !hg?.ready && flying.length > 1) { switchDrone(); return; }
  if (hg?.job?.kind === 'refit') { hud.toast('Your carried Sparrows are being refitted', 1400); return; }
  if (!hg?.ready) { hud.toast(hg?.count ? 'Your carried Sparrows are flat — recharge at a forge or in the base' : 'No Sparrows in your pack — recover yours, or build one at a forge', 2400); return; }
  const kit = hg.take();
  sfx.launch();
  // The drone already out is parked (holds position); a dead one stays where it fell.
  if (game.bot) { game.strays.push(game.bot); game.bot = null; }
  const type = resolve(kit.design).loco.type;
  const fwd = new THREE.Vector3(-Math.sin(h.yaw), 0, -Math.cos(h.yaw));
  let pos, vel = h.vel.clone();
  if (type === 'wing') { pos = h.eye.addScaledVector(fwd, 1); vel = fwd.clone().multiplyScalar(14).add(new THREE.Vector3(0, 2.5, 0)); }
  else if (type === 'boat' || type === 'sub') {
    for (let d = 2; d <= 14 && !pos; d += 1.5) for (const a of [0, 0.5, -0.5, 1, -1]) {
      const p = h.pos.clone().addScaledVector(fwd.clone().applyAxisAngle(UP, a), d);
      const wl = game.world.waterLevelAt(p.x, p.z);
      if (wl > -Infinity && game.world.groundAt(p.x, p.z) < wl - 0.3) { pos = p.setY(wl + 0.3); break; }
    }
    if (!pos) { hud.toast('Boats launch from the water: walk to the water\'s edge and face it', 2500); return; }
  } else {
    pos = h.pos.clone().addScaledVector(fwd, 1.6);
    const hit = raycast(pos.clone().setY(pos.y + 2), new THREE.Vector3(0, -1, 0), 6);
    pos.y = (hit ? hit.point.y : h.pos.y) + (type === 'quad' || type === 'avian' ? 0.25 : Math.max(0.45, (resolve(kit.design).loco.ride || 0) + 0.15));
  }
  game.bot = new Bot(game, kit.design, { pos, yaw: h.yaw, vel });
  game.bot.energy = kit.energy * game.bot.stats.energy;
  game.bot.hp = kit.hp * game.bot.maxHp;
  if (kit.motors && kit.motors.length === game.bot.parts.motors.length) { game.bot.parts.motors = kit.motors.slice(); kit.motors.forEach((v, i) => { if (v <= 0) game.bot.partBroken(i); }); }
  game.bot.parts.camera = kit.camera ?? 100;
  game.droneState = 'deployed';
  game.gimbal = (type === 'quad' && (game.flightMode === 'acro' || game.flightMode === '3d') ? CAM_UPTILT_DEG : { quad: 24, wing: 0, wheels: -4, boat: -2, avian: 8 }[type] ?? -4) * DEG;
  hud.setupDrone(game.bot);
  game.chase = null;
  if (game.controlMode === 'drone') { setControl('drone'); hud.toast(`Cast ${kit.design.name || 'the Familiar'}`, 1200); }
  else goggles('drone');
  // First flight of the session in the Falconers' own airframe: a title plate with the concept art.
  if (!game._aloftShown && resolve(kit.design).loco.shape === 'sparrow') {
    game._aloftShown = true;
    hud.poster({ tone: 'accolade', k: 'The Falconer\'s bird', t: 'Sparrow Aloft', s: 'Six shrouded fans on a frame of iron. Fly it like a hawk, guard it like a child.', m: 'Launch again to cycle Sparrows  ·  Goggles to look up from the feed', art: true, ms: 3000 });
  }
}

// Take control of the next drone in the air (the current one parks and holds position).
// Sentry-Sparrow on/off (O, or a tap on the orders box).
function toggleSentry() {
  const b = game.bot;
  if (!b?.alive || game.controlMode === 'drone') return;
  b.sentry = b.sentry === false;
  hud.toast(b.sentry ? 'Sentry-Sparrow: it will guard you while parked' : 'Sentry-Sparrow: holding fire', 1600);
  birdOrders();
}
// "Sparrow · awaiting orders": while you are on foot with a bird out, a small box says what it is doing
// and which orders it takes, so the player remembers the parked bird is there and can be told things.
function birdOrders() {
  const el = $('#bird-orders'), b = game.bot, h = game.human;
  const show = !!(game.running && !game.runOver && game.side !== 'machine' && game.controlMode !== 'drone' && h?.alive && !h.machine && b?.alive);
  if (el.hidden !== !show) el.hidden = !show;
  if (!show) return;
  const armed = b.tools?.some((t) => t.kind === 'gun'), sentry = armed && b.sentry !== false;
  const lock = sentry && b.guardLock?.alive ? b.guardLock : null;
  const state = b.deadBattery ? 'battery flat' : b.lost ? 'link lost' : lock ? `engaging ${lock.T.name}` : sentry ? 'on sentry' : 'awaiting orders';
  const bat = Math.round((b.energy / b.stats.energy) * 100), d = Math.round(b.pos.distanceTo(h.pos));
  const more = (game.strays || []).filter((s) => s?.alive && !s.deadBattery).length;
  const fly = glyph('common', 'deploy', input.device) || (input.device === 'touch' ? '⌁' : ''), sk = input.device === 'pad' ? '' : glyph('human', 'sentry', input.device); // Sentry has no pad button: phones tap the box
  const touchy = document.body.classList.contains('touch');
  const orders = [`${fly ? `${fly} ` : ''}fly`];
  if (armed) orders.push(sk ? `${sk} ${sentry ? 'hold fire' : 'sentry'}` : touchy || document.body.classList.contains('phone') ? `tap: ${sentry ? 'hold fire' : 'sentry'}` : '');
  const t = `Sparrow · ${state}`, s = `${d} m · bat ${bat}%${more ? ` · +${more} parked` : ''}  ·  ${orders.filter(Boolean).join('  ')}`;
  const [bt, st] = el.children;
  if (bt.textContent !== t) bt.textContent = t;
  if (st.innerHTML !== s) st.innerHTML = s;
  el.className = lock ? 'hot' : b.lost || b.deadBattery || bat < 20 ? 'warn' : sentry ? 'armed' : '';
}
$('#bird-orders').addEventListener('click', toggleSentry);

function switchDrone() {
  const flying = game.strays.filter((b) => b.alive && !b.deadBattery);
  if (!flying.length) { hud.toast('No other Sparrow in the air', 1000); return; }
  const next = flying[0];
  game.strays = game.strays.filter((b) => b !== next);
  if (game.bot) game.strays.push(game.bot);
  game.bot = next;
  hud.setupDrone(next);
  game.chase = null;
  if (game.controlMode === 'drone') setControl('drone');
  hud.toast(`Switched to ${next.design.name || 'the next Familiar'}`, 1000);
}

// In-game redesign: opens the Bot Builder over the game (paused in solo, live in multiplayer).
// ---------- gunsmith (workbench) ----------
let gsWeapon = null;
let gsFree = false; // opened from debug mode: every fitting is free, and nothing is bought or saved
function openGunsmith(free = false) {
  if (!game.running || !$('#gunsmith').hidden) return;
  gsFree = free;
  game.paused = !game.net; input.enabled = false; document.exitPointerLock?.(); silenceMotor();
  const h = game.human;
  const carried = (h?.weapons || []).filter((w) => MODDABLE.includes(w));
  gsWeapon = carried.includes(h?.weapon) ? h.weapon : carried[0] || null;
  $('#gs-msg').textContent = carried.length ? '' : 'No moddable crossbow carried.';
  $('#gunsmith').hidden = false;
  renderGunsmith();
}
function closeGunsmith(resume = true) {
  $('#gunsmith').hidden = true;
  if (!resume) return;
  game.paused = false; input.enabled = $('#mission-end').hidden; last = performance.now();
}
function renderGunsmith() {
  const h = game.human, owned = new Set(game.mods._owned || []);
  const carried = (h?.weapons || []).filter((w) => MODDABLE.includes(w));
  $('#gs-tabs').innerHTML = carried.map((w) => `<button type="button" data-w="${w}" aria-pressed="${w === gsWeapon}">${HUMAN_WEAPONS[w].name}</button>`).join('');
  const fit = game.mods[gsWeapon];
  $('#gs-slots').innerHTML = !fit ? '' : Object.entries(MOD_SLOTS).map(([sk, S]) => `<section><label>${S.name}</label><div class="gs-opts">${
    Object.entries(S.opts).map(([ok, o]) => { const id = `${gsWeapon}.${sk}.${ok}`, have = gsFree || !o.cost || owned.has(id);
      return `<button type="button" class="gs-opt${fit[sk] === ok ? ' on' : ''}" data-s="${sk}" data-o="${ok}"><b>${o.name}</b><small>${have ? (fit[sk] === ok ? 'fitted' : 'owned') : `${o.cost} silver`}</small>${o.info ? `<i>${o.info}</i>` : ''}</button>`; }).join('')
  }</div></section>`).join('') + `<p class="hint">Silver: ${game.money}${gsWeapon && h?.fam ? ` · Your hand with it: ${h.fam.text(gsWeapon)}` : ''}</p>`;
}
$('#gs-tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-w]'); if (b) { gsWeapon = b.dataset.w; renderGunsmith(); } });
$('#gs-slots').addEventListener('click', (e) => {
  const b = e.target.closest('.gs-opt'); if (!b || !gsWeapon) return;
  const sk = b.dataset.s, ok = b.dataset.o, o = MOD_SLOTS[sk].opts[ok], id = `${gsWeapon}.${sk}.${ok}`;
  const owned = new Set(game.mods._owned || []);
  if (o.cost && !owned.has(id) && !gsFree) {
    if (game.money < o.cost) { $('#gs-msg').textContent = `${o.name} costs ${o.cost} silver; you have ${game.money}. Strip salvage (◈) for more.`; return; }
    game.money -= o.cost; game.runlog.spend(o.cost); owned.add(id); game.mods._owned = [...owned];
  }
  game.mods[gsWeapon][sk] = ok; if (!gsFree) saveMods(game.mods);
  game.human?.refitMods(); sfx.click?.();
  $('#gs-msg').textContent = `${HUMAN_WEAPONS[gsWeapon].name}: ${o.name} ${MOD_SLOTS[sk].name.toLowerCase()} fitted.`;
  renderGunsmith();
});
game.openGunsmith = () => openGunsmith();
$('#gs-close').addEventListener('click', () => closeGunsmith());
$('#gs-mews').addEventListener('click', () => { closeGunsmith(false); openRedesign(true); });

async function openRedesign(atBench = false) {
  if (!game.running || !$('#builder').hidden) return;
  const before = JSON.stringify(currentDesign());
  game.paused = !game.net;
  input.enabled = false;
  document.exitPointerLock?.();
  silenceMotor();
  void before;
  (await ensureBuilder()).open(currentDesign(), {
    onSave: (d) => { settings.designId = d.id; saveSettings(); syncDesigns(); hud.toast(`Saved “${d.name}” — new Sparrows use it; Retrofit rebuilds the ones you carry`, 2200); },
    // Retrofit: rebuild the carried drones to this design (quick at a forge, slow in the field).
    // A drone already out keeps flying as it is; Launch sends out a refitted one.
    retrofit: { label: atBench ? 'Retrofit (forge, quick)' : 'Retrofit (field, slow)', run: (d) => { settings.designId = d.id; saveSettings(); syncDesigns(); if (!game.hangar?.startRefit(game.design, atBench)) hud.toast('No Sparrows carried — new ones will be built to this design', 2000); } },
    onClose: () => {
      syncDesigns();
      game.net?.announce();
      game.paused = false;
      input.enabled = $('#mission-end').hidden;
      last = performance.now();
    },
  });
}

function setHeat(on) {
  if (on && !(game.controlMode === 'drone' && game.bot?.P.camera.thermal)) { hud.toast('This camera has no thermal sensor'); return; }
  game.heatOn = on;
  game.thermal.set(on);
}

// Fixed ward/mission seed for the frame-budget benchmark (bench/run.mjs sets window.__wardSeed before boot).
// Unset in normal play, so the ward stays random.
function benchSeed() { const s = window.__wardSeed; return Number.isFinite(s) ? s : null; }

// Which mission a ward must be, or null for random. The player's very first run opens on a
// surveillance mission (Scrying Flight: fly the Sparrow over wardstones and bring it home), which teaches
// the core loop before a firefight (playtest, Dec 2026). Kept once per device; the benchmark's fixed
// seed and an explicit Mission choice are left alone.
const FIRST_RUN = 'skydrone.firstRunDone';
function forcedMission() {
  if (game.side === 'machine') return 'purge';
  if ((game.mapIndex || 0) >= RUN_WARDS - 1) return 'commander';
  if (settings.mission && settings.mission !== 'random') return settings.mission;
  if ((game.mapIndex || 0) === 0 && !game.net && benchSeed() == null && !store.get(FIRST_RUN)) {
    store.set(FIRST_RUN, '1');
    game.firstRun = true;
    return 'recon';
  }
  return null;
}

// ---------- main loop ----------
let acc = 0, last = performance.now(), fpsAvg = 60, capNext = 0;
// Game-time clock for recording (window.__clock, tests and CI): while held, the display no longer drives
// frames; each step runs one frame with a simulated timestamp, so a clip has exactly 1/fps of game time per
// frame however slow the machine renders (SwiftShader: about a second a frame).
const CLOCK = { held: false, stepping: false, t: 0 };
function frame(now) {
  if (CLOCK.held && !CLOCK.stepping) return; // a display frame queued before hold()
  if (!CLOCK.held) requestAnimationFrame(frame);
  // FPS limit (Settings → Graphics): skip display frames until the next slot. 2 ms slack so a
  // 60 cap on a 60 Hz screen never drops a frame to jitter.
  const cap = fpsCap();
  if (cap) {
    const iv = 1000 / cap;
    if (now < capNext - 2) return;
    capNext = now - capNext > iv ? now + iv : capNext + iv;
  }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fpsAvg += (1 / Math.max(dt, 1e-3) - fpsAvg) * 0.02;
  input.poll();
  // Every overlay but the main menu (road map, stash, builder, loadout, maker, workbench, mission end,
  // death) takes pad focus first; the main menu's own pad nav runs only when none is up.
  input.padMute = input.pad.connected && padNav.update(input.pad.navButtons, input.pad.navLx, input.pad.navLy, now);
  if (!input.padMute) menuPad();
  if (!game.running) return;
  if (!game.enemies) return; // between wards: the zone is torn down and the loading screen is up
  try { simStep(dt); } catch (e) { loopError('update', e); }
  updateListener();
  // Rendering runs even if a system above threw, so one bad update can't freeze the picture.
  try {
    updateCamera(dt);
    if (!game.paused) updateDynamicResolution(dt);
    game.enemies.render(camera.position);
    aiDebug.draw(game, camera);
    devDebug.update(dt);
    if (devDebug.god && game.bot) game.bot.energy = game.bot.stats.energy;
    updateFeed(now);
    trackLateShaders();
    goggleFx(dt);
    hud.update(game);
    if (game.fieldHud && game.controlMode !== 'drone' && game.human?.alive && !game.paused) fieldHud.update(game); else fieldHud.hide();
    { const live = settings.wear !== false && game.running && !!game.human?.alive && !game.paused;
      screenFx.update(game, dt, live && !!game.fieldHud && game.controlMode !== 'drone', live); }
    actionWheel.update(game.running && game.controlMode !== 'drone' && !!game.human?.alive && !game.paused && !game.human?.machine);
    if (now - (game.birdAt || 0) > 150) { game.birdAt = now; birdOrders(); } // wall clock, not frames: slow devices update too
    // Telemetry feed: ~30 Hz is plenty for a terminal.
    const telNow = performance.now(), telDt = Math.min(0.25, (telNow - (game.telAt || telNow)) / 1000); // wall clock: the feed streams even when the sim is clamped
    if ((game.telT = (game.telT || 0) + telDt) > 1 / 30) {
      game.fps = fpsAvg; game.elapsed = (game.elapsed || 0) + game.telT;
      game.telemetry?.update(game.telT, settings.telemetry !== false && !(game.fieldHud && game.controlMode !== 'drone') && !game.paused && !game.loom?.active);
      const noteOn = settings.hints !== false && !game.paused && !game.intro && !game.coldOpen && !game.traveling;
      // First-run guide (src/ui/guide.js): step by step through the first ward; field notes wait for it.
      if (game.running && game.firstRun) {
        (game.guide ||= new FirstRunGuide(game, input)).update(noteOn && game.human?.alive !== false);
        if (game.guide.finished) { game.firstRun = false; game.guide.dispose(); game.guide = null; }
      }
      if (game.running) (game.hints ||= new Hints(game)).update(game.telT, noteOn && !game.firstRun);
      game.telT = 0;
    }
    game.telAt = telNow;
    hideEmptyInstances(game.scene);
    // Shadow map on demand: when the focus has moved (the sun's box follows it) or twice a second for
    // moving machines, instead of a 2048px pass every frame. A refresh draws the area a second time, so
    // at speed it is the heaviest frame there is: on foot every 3 m keeps your own shadow at your feet;
    // flying, 10 m is plenty for a box that reaches 90 m each way.
    const focus = game.getFocus?.(), shadowMove = game.controlMode === 'drone' ? 10 : 3;
    if (renderer.shadowMap.enabled && (!game._shadowAt || now - game._shadowAt > 500 || (focus && game._shadowPos?.distanceToSquared(focus) > shadowMove ** 2))) {
      renderer.shadowMap.needsUpdate = true;
      game._shadowAt = now;
      game._shadowPos = focus?.clone();
    }
    renderer.info.reset(); // counted across the whole frame (autoReset is off): photos and play shots report it
    if (!game.loom?.render(renderer, now / 1000)) feed.render(now / 1000, camera);
    mapSlate();
    if (!game.paused) animateWorld(dt);
    cullProps(dt);
    renderPip(dt);
    renderDroneCam(dt);
    renderHackCam(dt);
    renderSlateFeed(dt);
    if (settings.clips === true || clips.on) clipFrame(now);
    if (game.photoReq) flushPhoto(); // after every pass of this frame, while the drawing buffer is intact
  } catch (e) { loopError('render', e); }
}

// Small props are many draw calls each (a fallen soldier is a whole humanoid): draw them only near the camera.
let cullT = 0;
// Counter-Hexes fitted for this ward; a crossed ward earns Eyrie standing, each † spends it.
function applyCounterHexes(crossed) {
  if (crossed) addStanding(4);
  game.upg = new Set(normalizeCounterHexes(game.loadout?.upg));
  game.role = normalizeRole(game.loadout?.role);
  const daggers = [...game.upg].filter((id) => counterHex(id).dagger);
  if (daggers.length && !isUnbound() && !game.repro) {
    const v = addStanding(-5 * daggers.length);
    setTimeout(() => hud.toast(`The Eyrie marks your ${daggers.map((id) => counterHex(id).name).join(', ')}: standing ${v} (${standingName(v)})`, 2600), 3500);
  } else if (crossed) setTimeout(() => hud.toast(`Ward crossed · Eyrie standing ${getStanding()}`, 1800), 3500);
}
// Black Box: count the moments, cheaply (rising edges).
function blackBox(dt) {
  const bb = game.bb, b = game.bot; if (!bb) return;
  if (b?.alive && b.lost && !bb._lost) bb.drops++;
  bb._lost = !!(b?.alive && b.lost);
  if ((bb._t = (bb._t || 0) - dt) > 0) return;
  bb._t = 0.5;
  const seen = (game.enemies?.list || []).some((e) => e.alive && e.visible && (e.target?.id === game.selfId));
  if (seen && !bb._seen) bb.seen++;
  bb._seen = seen;
  bb.trace = Math.max(bb.trace, game.song?.trace || 0);
}

// three still binds and issues a (zero-instance) draw for an InstancedMesh with count 0, in every pass
// (main, shadows, PiP). Most machine/outline/sigil batches sit empty: hide them while empty. Only meshes
// hidden here are shown again, so code that hides an InstancedMesh on purpose keeps it hidden.
function hideEmptyInstances(root, depth = 0) {
  for (const o of root.children) {
    if (o.isInstancedMesh) {
      if (o.count === 0) { if (o.visible) { o.visible = false; o.userData._zh = true; } }
      else if (o.userData._zh) { o.visible = true; o.userData._zh = false; }
    } else if (depth < 1 && o.children.length && o.visible) hideEmptyInstances(o, depth + 1);
  }
}

function cullProps(dt) {
  blackBox(dt);
  if ((cullT -= dt) > 0) return;
  cullT = 0.25;
  const c = camera.position, near = (o, r) => o.position.distanceToSquared(c) < r * r;
  for (const it of game.loot?.items?.values() || []) { const v = near(it.g, it.indoors ? 40 : it.kind === 'body' ? 55 : 75); if (it.g.visible !== v) it.g.visible = v; }
  for (const j of game.loom?.junctions || []) j.group.visible = near(j.group, 110);
  for (const k of game.cables?.list || []) k.group.visible = near(k.group, 70);
  // Tagged prop groups (animals, yards, mines, lampreys): moved to an unrendered layer when far, so a
  // module's own visible flag is never fought over. Layers also drop them from the shadow pass.
  for (const o of scene.children) {
    const R = o.userData.cullR; if (!R) continue;
    const far = !near(o, R);
    if (o.userData.far !== far) { o.userData.far = far; o.traverse((m) => m.layers.set(far ? 7 : 0)); }
  }
}

// ---- Scrying-slate on the tablet ----
// The slate UI is DOM; in first person it is warped (CSS homography) onto the 3D tablet's screen so it
// sits in your hands, tilts and bobs with them. Elsewhere (3rd person, touch) it docks at the bottom.
const SLATE_PX = { w: 800, h: 500 };
const _sc = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function adj(m) { return [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]]; }
function mulMM(a, b) { const c = Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let x = 0; for (let k = 0; k < 3; k++) x += a[3 * i + k] * b[3 * k + j]; c[3 * i + j] = x; } return c; }
function mulMV(m, v) { return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]; }
function basis(p) { const m = [p[0], p[2], p[4], p[1], p[3], p[5], 1, 1, 1]; const v = mulMV(adj(m), [p[6], p[7], 1]); return mulMM(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]); }
function homography(src, dst) { const t = mulMM(basis(dst), adj(basis(src))); for (let i = 0; i < 9; i++) t[i] /= t[8]; return `matrix3d(${t[0]},${t[3]},0,${t[6]},${t[1]},${t[4]},0,${t[7]},0,0,1,0,${t[2]},${t[5]},0,${t[8]})`; }
// Keep the whole tablet (screen + bezel) inside the view whatever the window shape or zoom: measure its
// corners in NDC and steer an offset on the held slate — back off when it is too big, lift it when the
// bottom edge drops below the frame, and relax back once there is room. Applied by the viewmodel next frame.
const _fc = new THREE.Vector3();
function fitSlate(vm, scr, hw, hh) {
  const m = 0.03, xs = [], ys = [];
  for (const [x, y] of [[-hw - m, hh + m], [hw + m, hh + m], [-hw - m, -hh - m], [hw + m, -hh - m]]) {
    const v = _fc.set(x, y, 0).applyMatrix4(scr.matrixWorld).project(camera); xs.push(v.x); ys.push(v.y);
  }
  const top = Math.max(...ys), bot = Math.min(...ys), wide = Math.max(...xs.map(Math.abs));
  const c = camera.worldToLocal(_fc.setFromMatrixPosition(scr.matrixWorld)), d = Math.max(0.1, -c.z);
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const f = vm.userData.fit ||= new THREE.Vector3();
  const span = Math.max((top - bot) / 1.8, wide / 0.97); // > 1: too big for the view
  f.z = Math.min(0, f.z - (d * span - d) * 0.25);
  let dy = 0;                                            // NDC shift wanted
  if (bot < -0.95) dy = -0.95 - bot;
  else if (top > 0.88) dy = 0.88 - top;
  else if (f.y > 0) dy = -Math.min(bot + 0.95, f.y / (d * t));
  f.y = Math.max(0, f.y + dy * d * t * 0.3);
}
function mapSlate() {
  const el = $('#hack-panel'), h = game.human;
  const scr = h?.vms?.hack?.userData.screenMesh;
  const on = !el.hidden && scr && h.weapon === 'hack' && h.vmGroup.visible && game.controlMode !== 'drone' && !document.body.classList.contains('touch');
  if (!on) { if (el.classList.contains('onslate')) { el.classList.remove('onslate'); el.style.transform = ''; } return; }
  const hw = SLATE_SCREEN.w / 2, hh = SLATE_SCREEN.h / 2, W = innerWidth, H = innerHeight;
  fitSlate(h.vms.hack, scr, hw, hh);
  const dst = [];
  [[-hw, hh], [hw, hh], [-hw, -hh], [hw, -hh]].forEach(([x, y], i) => {
    const v = _sc[i].set(x, y, 0).applyMatrix4(scr.matrixWorld).project(camera);
    dst.push((v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H);
  });
  el.classList.add('onslate');
  el.style.transform = homography([0, 0, SLATE_PX.w, 0, 0, SLATE_PX.h, SLATE_PX.w, SLATE_PX.h], dst);
}

// Errors inside the loop are caught, logged (window.__errLog) and shown in the pause menu, once per message.
const errLog = window.__errLog = [];
// A Rapier panic ("unreachable" in the wasm) poisons the physics world: every later call throws
// "recursive use of an object …" and the game is frozen in place. It is rare and not reproducible
// on demand, so recover instead: save the run where it stands and reload straight back into it.
const PHYS_FAULT = /unreachable|unsafe aliasing|while it was borrowed|null pointer passed to rust/i;
let physFaulted = false;
function physicsFault(e) {
  if (physFaulted) return; physFaulted = true;
  // Keep the first stack: it names the code that touched a removed body. Later errors only say "recursive use".
  const fault = { msg: `${e?.message || e}`, stack: `${e?.stack || ''}`.split('\n').slice(0, 12).join('\n'), t: Math.round(game.elapsed || 0), ward: game.mapIndex };
  window.__physFault = fault;
  try { sessionStorage.setItem('skydrone.physfault', JSON.stringify(fault)); } catch { /* ignore */ }
  console.error(`[physics] world poisoned, reloading: ${fault.msg}\n${fault.stack}`);
  game.saveFamiliarity();
  try { if (game.running && !game.net) saveRun(); } catch { /* best effort */ }
  try { sessionStorage.setItem('skydrone.autoresume', game.running && !game.testing && !game.repro && !game.net && loadRun(true) ? '1' : '0'); } catch { /* ignore */ }
  try { loading('The physics engine faulted — rebuilding the ward…'); } catch { /* ignore */ }
  setTimeout(() => location.reload(), 600);
}
function loopError(where, e) {
  const msgText = `${where}: ${e?.message || e}`;
  if (PHYS_FAULT.test(`${e?.message || e}`)) physicsFault(e);
  const top = (e?.stack || '').split('\n').slice(1, 3).map((x) => x.trim()).join(' | ');
  const last = errLog[errLog.length - 1];
  if (last && last.msg === msgText) { last.n++; return; }
  errLog.push({ msg: msgText, top, t: Math.round(performance.now() / 1000), n: 1 });
  if (errLog.length > 20) errLog.shift();
  console.error('[loop]', e);
  hud?.toast?.('Recovered from an error — details in the pause menu', 1500);
  const el = document.getElementById('err-report');
  if (el) { el.hidden = false; el.textContent = errLog.slice(-3).map((x) => `[${x.t}s ×${x.n}] ${x.msg} — ${x.top}`).join('\n'); }
}
addEventListener('error', (ev) => loopError('window', ev.error || ev.message));
addEventListener('unhandledrejection', (ev) => loopError('promise', ev.reason));

function simStep(dt) {
  game.simTime = (game.simTime || 0) + dt; // game seconds this ward (window.__clock steps it exactly)
  handleActions(dt);

  const simulate = !game.paused || game.net;
  const bot = game.bot, h = game.human;
  const droneCtl = game.controlMode === 'drone' && bot;
  if (simulate) {
    input.hackMode = !!(game.human?.weapon === 'hack' && game.deck?.s?.choices);
    let hin = !droneCtl ? input.human(dt) : { moveX: 0, moveY: 0, lookX: 0, lookY: 0 };
    // In the Loom the operator's input flies the weaver's view; the body crouches at the junction.
    const inLoom = !!game.loom?.active;
    if (inLoom) { if (!game.paused) game.loom.control(dt, hin); hin = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, crouch: true }; }
    const axes = droneCtl ? input.axes(bot.air ? (bot.type === 'wing' ? 'wing' : 'quad') : bot.type === 'sub' ? 'sub' : 'ground') : null;
    game.enemies.targets = game.machineTargets();
    if (game.nav) game.nav.budget = 5; // A* searches allowed this frame
    if (h) {
      const it = game.intro, introOn = !!it;
      let walk = 0;
      if (it) { if (it.hold > 0) it.hold -= dt; else { it.t += dt; walk = 0.75 * (1 - smooth(0.7, 1, it.t / it.dur)); } if (it.t >= it.dur || !h.alive) game.intro = null; }
      h.update(dt, introOn ? { moveX: 0, moveY: walk, lookX: 0, lookY: 0 } : hin, !droneCtl && !game.paused && !(introOn && it.hold > 0), !droneCtl && isFirstPerson(game.camRig?.t ?? (game.thirdPerson ? 1 : 0)) && !introOn);
      const crate = h.machine && game.warfront ? h.pos.distanceTo(game.warfront.factoryDoor) < 7 : game.world.ammoPos && h.pos.distanceTo(game.world.ammoPos) < 3;
      if (h.alive && crate) { h.resupply(dt); if (game.deck) game.deck.battery = Math.min(100, game.deck.battery + 30 * dt); }
      if (h.alive) game.deck?.update(dt, h); else { if (game.deck?.active) game.deck.abort('Falconer down.'); game.deck?.idleTick(dt, h); }
      if (h.alive && !droneCtl && !inLoom) interactions(dt, hin); else $('#prompt').hidden = true;
      if (!droneCtl && !introOn && !game.paused && !inLoom) game.gadgets?.input(dt, hin, h);
    }
    game.mercs?.update(dt);
    updateDrops(dt);
    if (droneCtl) { game.stats.droneTime += dt; styleTick(dt); }
    checkGates();
    game.tickExit(dt);
    tickColdOpen(dt);
    if (game.net && (game.statT = (game.statT || 0) - dt) <= 0) { game.statT = 2; game.net.send({ t: 'st', s: myStats(), u: [...game.upg] }); } // u: Counter-Hexes, so the host hacks/traces this bird as fitted
    acc += dt;
    let steps = 0;
    const maxSteps = game.physicsBudget.stepsPerFrame; // a slow frame must not multiply the sim work (spiral)
    while (acc >= FIXED && steps < maxSteps) {
      game.bot?.step(FIXED, droneCtl && !game.bot.deadBattery ? axes : null);
      for (const s of game.strays) s.step(FIXED, null);
      game.vehicles?.update(FIXED, { throttle: hin.moveY || 0, steer: hin.moveX || 0, handbrake: !!hin.jumpHeld, boost: !!hin.sprint });
      phys.world.step(phys.events);
      phys.events.drainCollisionEvents(onCollision);
      game.bot?.postStep();
      for (const s of game.strays) s.postStep();
      acc -= FIXED; steps++;
    }
    if (steps === maxSteps) acc = 0;
    game.stepK = acc / FIXED; // how far this frame is into the next step: bodies are drawn that far along (stepPose.js)
    // Enemy AI ticks at 30 Hz, separate from the 60 Hz physics step.
    game.aiAcc = (game.aiAcc || 0) + dt;
    let aiSteps = 0;
    while (game.aiAcc >= 1 / 30 && aiSteps < 2) { game.enemies.update(1 / 30); game.aiAcc -= 1 / 30; aiSteps++; }
    if (aiSteps === 2) game.aiAcc = 0;
    game.mission?.update(dt);
    game.warfront?.update?.(dt);
    if (game.mission && h) {
      const obs = [];
      if (h.alive) obs.push({ pos: h.pos, r: 30 });
      for (const b of [game.bot, ...(game.strays || [])]) if (b?.alive && !b.deadBattery) obs.push({ pos: b.pos, r: 60 });
      for (const r of game.net?.humans?.values() || []) if (r.alive) obs.push({ pos: r.position, r: 30 });
      for (const r of game.net?.remotes?.values() || []) if (r.alive) obs.push({ pos: r.position, r: 60 });
      game.mission.discover?.(obs);
    }
    spotEnemies(dt);
    if (h?.alive && game.hangar) {
      const B = game.gates?.base;
      const inBase = !!B && Math.abs(h.pos.clone().sub(B.center).dot(B.side)) < B.half && Math.abs(h.pos.clone().sub(B.center).dot(B.inward)) < B.half;
      game.atBench = !!game.benches?.near(h.pos);
      game.hangar.update(dt, game.atBench, inBase, game.controlMode !== 'drone');
    }
    game.combat.update(dt);
    game.world.update(dt, game.getFocus(), camera.position);
    game.gates?.update(dt);
    if (game.director) {
      // Pacing: how hard the Falconer is being pushed decides when the next hunt wave may come.
      const hh = game.human;
      game.director.update(dt, playerStress(hh, game.dirHp ?? hh?.hp, game.hunted || 0, game.dirKills || 0, HUMAN_WEAPONS));
      game.dirHp = hh?.hp; game.dirKills = 0;
    }
    game.alert?.update(dt);
    // Tell the player when the machines have lost their trail.
    if ((game.huntT = (game.huntT || 0) - dt) <= 0 && game.enemies) {
      game.huntT = 0.5;
      const me = ['human' + game.selfId, 'bot' + game.selfId];
      const n = game.enemies.list.filter((e) => e.alive && me.includes(e.targetKey)).length;
      if (game.hunted > 0 && n === 0) hud.toast('Contact lost — the Host gave up the search', 1800);
      game.hunted = n;
    }
    game.net?.update(dt);
    if (!h?.alive && game.deadAt && performance.now() - game.deadAt > 8000) spawnHuman();
  }
  for (const s of game.strays || []) s.syncMesh(dt, game.stepK);
  game.vehicles?.post(dt);
  game.mines?.update(dt);
  game.lampreys?.update(dt);
  game.blinds?.update(dt);
  game.song?.update(dt);
  game.shepherd?.update(dt);
  game.rites?.update(dt);
  game.relics?.update(dt);
  game.loom?.update(dt);
  game.dressing?.update(dt);
  game.crossbow?.update(dt);
  game.gadgets?.update(dt);
  game.vaults?.update(dt);
  game.wardCages?.update(dt);
  game.relays?.update(dt);
  game.ladderLocks?.update(dt);
  game.drains?.update(dt);
  game.voids?.update(dt);
  game.power?.update(dt);
  if (game.bot) {
    game.bot.syncMesh(dt, game.stepK);
    if (hud.frame % 4 === 0) {
      const hit = raycast(game.bot.pos, new THREE.Vector3(0, -1, 0), 500, { excludeBody: game.bot.body });
      game.agl = hit ? hit.distance + game.bot.mesh.bottom : null;
      game.bot.agl = hit ? hit.distance + game.bot.mesh.bottom : null;
    }
    const lvl = game.bot.alive && game.bot.powered ? (game.bot.loco.level ?? 0) : 0;
    // Flying it: full engine in your ears. On foot: the sound comes from the drone (distance + direction).
    let mk = 1, pan = 0;
    if (!droneCtl) {
      const to = game.bot.pos.clone().sub(camera.position), d = to.length();
      mk = Math.max(0, 1 - d / 70) ** 2 * 0.8;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      pan = d > 0.5 ? Math.max(-1, Math.min(1, to.normalize().dot(right))) * 0.8 : 0;
    }
    motorSound(game.paused ? 0 : lvl * mk, game.bot.type, game.bot.tools.some((t) => t.on) && mk > 0.05, pan);
  }
}

// ---------- goggles: feel the operator's body while piloting ----------
function goggleFx(dt) {
  const el = $('#goggle-slip'), view = $('#view');
  const j = game.jolt, piloting = game.controlMode === 'drone' && game.gogglesOn;
  let tx = 0, ty = 0, rot = 0, leak = 0;
  if (j && piloting) {
    j.t -= dt;
    const f = Math.max(0, j.t / j.max);
    const shake = j.k * f;
    tx = (Math.random() - 0.5) * 26 * shake + j.side * 18 * shake;
    ty = 30 * shake * (j.head ? 1.6 : 1) + (Math.random() - 0.5) * 12 * shake;
    rot = j.side * 3.5 * shake;
    leak = Math.min(1, j.k * 1.4) * f;
    if (j.t <= 0) game.jolt = null;
  } else game.jolt = null;
  // Heartbeat through the headset when the operator is badly hurt.
  const h = game.human;
  if (piloting && h?.alive && h.hp < 40) {
    game.beatT = (game.beatT ?? 0) - dt;
    if (game.beatT <= 0) { game.beatT = 0.45 + h.hp / 60; sfx.heartbeat(1 - h.hp / 60); game.beatPulse = 1; }
  }
  game.beatPulse = Math.max(0, (game.beatPulse || 0) - dt * 3);
  const css = tx || ty || rot ? `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(1.04)` : '';
  if (view.style.transform !== css) view.style.transform = css;
  const lowHp = piloting && h?.alive ? Math.max(0, (40 - h.hp) / 40) : 0;
  const show = leak > 0.01 || lowHp > 0;
  el.hidden = !show;
  if (show) {
    el.style.setProperty('--leak', leak.toFixed(3));
    el.style.setProperty('--edge', (0.15 + lowHp * 0.25 + game.beatPulse * lowHp * 0.25).toFixed(3));
    el.style.setProperty('--side', `${50 + (j?.side || 0) * 30}%`);
  }
}

// ---------- interactions: payphones, welding, supply drops ----------
// ---- drone link intrusion (T-Infiltrator) ----
// Defence: frequency-hop (J / touch ⌁). The link drops for a moment but the intruder loses its session.
function onIntrusion(hid, eta) {
  game.bb.intrusions++;
  if (!game.bot?.alive) return;
  game.intrusion = { h: hid, t: eta, max: eta };
  hud.toast('⚠ UNAUTHORIZED UPLINK on your Sparrow — frequency hop (J)!', 2500);
  sfx.beep();
}
function endIntrusion(why) {
  if (!game.intrusion) return;
  game.intrusion = null;
  if (why === 'lost') hud.toast('Intrusion dropped', 1000);
}
function onHijack(hid, secs) {
  game.bb.hijacks++;
  game.intrusion = null;
  const bot = game.bot;
  if (!bot?.alive) return;
  bot.hijackT = secs;
  hud.toast('✖ SPARROW HIJACKED — it is coming for you. Frequency hop (J) or take cover!', 3000);
  input.rumble(0.8, 400);
}
function frequencyHop() {
  const bot = game.bot;
  if (!bot?.alive || (!game.intrusion && !(bot.hijackT > 0))) return;
  if ((game.hopCd || 0) > 0) { hud.toast(`Radio still re-keying: ${Math.ceil(game.hopCd)} s`, 900); return; }
  const h = game.intrusion?.h;
  game.intrusion = null;
  bot.hijackT = 0;
  bot.hopT = 1.5;
  game.hopCd = 5;
  hud.toast('Frequency hop: link re-keyed (1.5 s blackout)', 1500);
  if (h != null) {
    if (!game.net || game.net.isHost) game.enemies?.byId(h)?.dropHack(false);
    else game.net.send({ t: 'hop', h });
  }
}

const SUPPLY_COST = 150;
// A flat battery kills the drone: it drops where it is (no explosion) and the feed dies.
function batteryDead(bot) {
  bot.deadBattery = true;
  bot.powered = false;
  if (bot !== game.bot) { hud.toast('A parked Sparrow ran out of battery', 1600); return; }
  bot.lost = true;
  hud.toast('Sparrow battery dead — it is down. Recover it, or launch another Sparrow', 3000);
  if (game.controlMode === 'drone') setTimeout(() => { if (game.controlMode === 'drone' && game.bot?.deadBattery) goggles('human'); }, 1200);
}

function packDrone(bot) {
  if (!game.hangar.store(bot)) { hud.toast(`Pack full: you carry ${MAX_DRONES} Familiars`, 1400); return; }
  if (bot === game.bot) {
    game.bot = null; silenceMotor();
    // Another drone still in the air becomes the active one.
    const next = game.strays.find((b) => b.alive);
    if (next) { game.strays = game.strays.filter((b) => b !== next); game.bot = next; hud.setupDrone(next); }
  } else game.strays = game.strays.filter((s) => s !== bot);
  bot.dispose();
  game.droneState = 'ready';
  hud.toast(`Sparrow packed (${game.hangar.count}/${MAX_DRONES})`, 1200);
}

// Interact: tap for the main action, hold for the secondary one (weld, build).
function interactions(dt, hin) {
  const h = game.human, w = game.world;
  let prompt = '';
  const key = glyph('human', 'interact', input.device);
  const held = hin.interact;
  const wasHeld = game.fHeld || 0;
  game.fHeld = held ? wasHeld + dt : 0;
  const tap = !held && wasHeld > 0 && wasHeld < 0.35;
  const hold = held && game.fHeld >= 0.35;
  const holdStart = hold && wasHeld < 0.35;
  const phone = w.payphones?.find((p) => p.pos.distanceTo(h.pos) < 2.4);
  const bench = game.benches?.near(h.pos);
  const door = w.npcDoors?.find((d) => Math.hypot(d.pos.x - h.pos.x, d.pos.z - h.pos.z) < 1.8);
  const loot = game.loot?.nearest(h.pos);
  const cage = h.machine ? null : game.mission?.cageNear?.(h.pos) || game.wardCages?.cageNear(h.pos);
  const mine = [game.bot, ...game.strays].filter(Boolean).find((b) => b.alive && b.pos.distanceTo(h.center) < 3.5 && b.preVel.length() < 3);
  const hg = game.hangar;
  const car = h.vehicle ? null : game.vehicles?.near(h.pos);
  if (h.vehicle) {
    prompt = `${key} Get out`;
    if (tap) game.vehicles.exit(h);
    const el0 = $('#prompt'); el0.hidden = false; if (el0.innerHTML !== prompt) el0.innerHTML = prompt;
    if (hin.heal) h.useMedkit();
    return;
  }
  const wired = h.weapon === 'hack' ? null : game.power?.near(h.eye, h.aimDir);
  if (wired) {
    prompt = wired.kind === 'door' ? wired.verb : `${key} ${wired.verb}`;
    if (tap && game.power.use(wired)) {
      sfx.ui();
      if (wired.kind === 'breaker' && !wired.on && !wired.site.run.closed(wired.id)) hud.toast('The breaker trips again: too much load behind it', 1800);
    }
  } else if (phone) {
    prompt = `${key} Call supply drop (${SUPPLY_COST} silver) · you have ${game.money}`;
    if (hin.interactPressed) {
      if (game.money >= SUPPLY_COST) { game.money -= SUPPLY_COST; game.runlog.spend(SUPPLY_COST); callSupply(phone.pos); }
      else hud.toast('Not enough silver — slay sellswords or finish missions', 1800);
    }
  } else if (game.ladderLocks?.near(h.pos)) {
    prompt = 'Ladder grilled shut: its chain hangs off the wall above. Send a Sparrow to saw or ram it';
  } else if (cage) {
    if (cage.gate().ok) {
      if (hold) { cage.owner.pryCage(cage, dt); h.workT = 0.2; }
      else if (!held) cage.pry = 0;
    }
    prompt = cagePrompt(cage, key);
  } else if (loot) {
    prompt = `${key} ${game.loot.label(loot)}`;
    if (tap) game.loot.take(loot, h);
  } else if (mine) {
    const broken = mine.parts.motors.filter((v) => v <= 0).length;
    const needs = broken || mine.hp < mine.maxHp || mine.parts.camera < 100;
    prompt = `${key} Pick up Sparrow${mine.deadBattery ? ' (battery dead)' : ''}${needs ? ` · hold ${key} weld & repair (parts: ${h.spareParts})` : ''}`;
    if (tap) packDrone(mine);
    else if (hold && needs) repairDrone(dt, mine);
  } else if (car) {
    if (car.broken) {
      prompt = `Hold ${key} repair ${car.K.name.toLowerCase()} (${car.K.parts} scrap, you have ${h.spareParts})${car.fixT > 0 ? ` · ${Math.round((car.fixT / 3) * 100)}%` : ''}`;
      if (hold) game.vehicles.repair(car, h, dt); else car.fixT = 0;
    } else {
      const free = car.seats[0] ? (car.seats[1] ? null : 'ride as passenger') : 'drive';
      prompt = free ? `${key} Get in: ${free} (${car.K.name.toLowerCase()})` : `${car.K.name} is full`;
      if (tap && free) game.vehicles.enter(car, h);
    }
  } else if (bench) {
    const rk = glyph('human', 'reload', input.device);
    const hammer = h.weapon === 'hammer';
    prompt = `${key} Workbench: gunsmith & Mews${hammer ? ` · hold ${key} build a Sparrow (${BUILD_PARTS.bench} parts, you have ${h.spareParts})` : ''} · ${hg.status(true)}${game.benches.mine(bench) ? ` · ${rk} pack it up` : ''}`;
    if (tap) openGunsmith();
    else if (hammer && holdStart && !hg.busy) hg.startBuild(true, h);
    if (hin.reload && game.benches.pack(bench)) hud.toast('Workbench folded and shouldered', 1200);
  } else if (game.cables?.near(h)) {
    const cb = game.cables, c = cb.near(h);
    prompt = `Hold ${key} cut the Host cable${cb.t > 0 ? ` · ${Math.round((cb.t / 3) * 100)}%` : ' (that block goes deaf to the Song)'}`;
    if (hold) cb.work(dt, h, c); else cb.t = 0;
  } else if (game.loom?.near(h)) {
    const j = game.loom.near(h);
    prompt = `Hold ${key} plug the slate into the Crown-Web junction: walk the Loom`;
    if (holdStart) game.loom.enter(j);
  } else if (game.rites?.margrave(h)) {
    const rt = game.rites, mg = rt.margrave(h);
    prompt = `Hold ${key} hard-link the Margrave's service port: forge a courier writ${rt.linkT > 0 ? ` · ${Math.round((rt.linkT / 4) * 100)}%` : ' (Trace +25)'}`;
    if (hold) rt.hardLink(dt, h, mg); else rt.linkT = 0;
  } else if (game.rites?.forge(h)) {
    const rt = game.rites, sh = rt.forge(h);
    prompt = `Hold ${key} pull the Shepherd's core${rt.coreT > 0 ? ` · ${Math.round((rt.coreT / 6) * 100)}%` : sh.blind() ? ' (it is Blind: it will not hear you)' : ' (it hears you working: Trace rises)'}`;
    if (hold) rt.pullCore(dt, h, sh); else rt.coreT = 0;
  } else if (h.weapon === 'hack' && game.song?.m && !game.song.m.down && !game.song.m.tasked && game.song.m.pos.distanceTo(h.pos) < 4) {
    const sg = game.song;
    prompt = `Hold ${key} post false tasking on the muster-mast${sg.taskT > 0 ? ` · ${Math.round((sg.taskT / 3) * 100)}%` : ' (Trace +20)'}`;
    if (hold) sg.task(dt, h); else sg.taskT = 0;
  } else if (door && h.cunning?.has('key') && !door.looted) {
    prompt = `Hold ${key} work the Skeleton Key on the Smallfolk door${door.keyT > 0 ? ` · ${Math.round((door.keyT / 2.5) * 100)}%` : ''}`;
    if (hold) {
      door.keyT = (door.keyT || 0) + dt;
      if (door.keyT >= 2.5) {
        door.looted = true; door.hold = 6; door.keyT = 0;
        const m = 25 + Math.floor(Math.random() * 50), n = 1 + Math.floor(Math.random() * 3);
        game.money += m; h.spareParts += n; if (h.medkits < 3 && Math.random() < 0.4) h.medkits++;
        sfx.pickup(); hud.toast(`The Smallfolk cache: ${m} silver, ${n} scrap`, 2200);
      }
    } else door.keyT = 0;
  } else if (door) {
    prompt = door.looted ? 'Smallfolk door · their cache is already empty' : 'Smallfolk door · barred from inside. Only scavengers know the knock (or a Skeleton Key).';
  } else if (h.weapon === 'hammer' && hg && !hg.count && !game.bot && !hg.busy) {
    prompt = `Hold ${key} assemble a Sparrow in the field (${BUILD_PARTS.field} scrap, slow)${game.benches?.kit ? ` · ${key} deploy your workbench` : ''}`;
    if (holdStart) hg.startBuild(false, h);
    else if (tap && game.benches?.deploy(h)) hud.toast('Workbench deployed', 1200);
  } else if (h.weapon === 'hammer' && game.blinds?.canBar(h)) {
    const bl = game.blinds, enough = (h.spareParts || 0) >= 2;
    prompt = enough ? `Hold ${key} raise a barricade where you look (2 scrap · ${bl.blind.bars.length}/2)${bl.barT > 0 ? ` · ${Math.round((bl.barT / 2.5) * 100)}%` : ''}` : `Barricade: needs 2 scrap (you have ${h.spareParts || 0})`;
    if (hold && enough) bl.barricade(dt, h); else bl.barT = 0;
  } else if (h.weapon === 'hammer' && game.blinds?.canRig(h)) {
    const bl = game.blinds, kit = game.benches?.kit;
    if (!bl.here || (bl.roostT = (bl.roostT || 0) - dt) <= 0) { bl.roostT = 0.5; bl.here = bl.roost(h.pos, h.body); }
    prompt = `Hold ${key} rig a Field-Blind (${bl.here?.label || 'roost'})${bl.rigT > 0 ? ` · ${Math.round((bl.rigT / 4) * 100)}%` : bl.blind ? ' (strikes the old one)' : ''}${kit ? ` · ${key} deploy workbench` : ''}`;
    if (hold) bl.rig(dt, h); else bl.rigT = 0;
    if (tap && kit && game.benches.deploy(h)) hud.toast('Workbench deployed', 1200);
  } else if (game.benches?.kit && h.weapon === 'hammer' && (h.moved || 0) < 0.3 && h.stance !== 'prone' && !h.swimNow && !(h.wetT > 5.5)) {
    prompt = `${key} Deploy workbench`;
    if (tap && game.benches.deploy(h)) hud.toast('Workbench deployed', 1200);
  }
  if (hin.heal) h.useMedkit();
  const el = $('#prompt');
  el.hidden = !prompt;
  if (prompt && el.innerHTML !== prompt) el.innerHTML = prompt;
}

function repairDrone(dt, bot = game.bot) {
  const h = game.human;
  game.repairT = (game.repairT || 0) + dt;
  if (Math.random() < 0.5) game.combat.sparks(bot.pos.clone(), new THREE.Vector3(0, 1, 0), 3);
  const i = bot.parts.motors.findIndex((v) => v <= 0);
  if (i >= 0) {
    if (h.spareParts <= 0) { hud.toast('No scrap — call a supply drop', 1500); return; }
    if (game.repairT > 1.2) { game.repairT = 0; h.spareParts--; bot.parts.motors[i] = 100; bot.partFixed(i); hud.toast('Part replaced', 800); }
    return;
  }
  bot.hp = Math.min(bot.maxHp, bot.hp + 22 * dt);
  bot.parts.camera = Math.min(100, bot.parts.camera + 30 * dt);
  bot.parts.motors = bot.parts.motors.map((v) => Math.min(100, v + 20 * dt));
}

function callSupply(at, remote = false) {
  const pos = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6));
  pos.y = game.world.groundAt(pos.x, pos.z);
  const g = new THREE.Group();
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 0.8, 1), new THREE.MeshStandardMaterial({ color: '#4d5a3a', emissive: '#ffb020', emissiveIntensity: 0.15 }));
  const chute = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#d9d2c0', side: THREE.DoubleSide }));
  chute.position.y = 3.2;
  const flare = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#ff4d5e', map: game.combat.flashTex, blending: THREE.AdditiveBlending, depthWrite: false }));
  flare.scale.setScalar(1.6); flare.userData.noHeat = true;
  g.add(crate, chute, flare);
  g.position.copy(pos).setY(pos.y + 70);
  scene.add(g);
  const id = remote?.id ?? Math.random().toString(36).slice(2, 8);
  game.drops.push({ id, g, chute, pos, landed: false });
  if (!remote) { game.net?.send({ t: 'drop', id, p: pos.toArray() }); hud.toast('Supply drop inbound', 1800); }
}
function updateDrops(dt) {
  for (const d of [...game.drops]) {
    if (!d.landed) {
      d.g.position.y -= 7 * dt;
      if (d.g.position.y <= d.pos.y + 0.4) { d.g.position.y = d.pos.y + 0.4; d.landed = true; d.chute.visible = false; }
    } else if (game.human?.alive && game.human.pos.distanceTo(d.g.position) < 2) {
      takeDrop(d);
      game.net?.send({ t: 'dropTaken', id: d.id });
    }
  }
}
function takeDrop(d, remote) {
  scene.remove(d.g);
  game.drops = game.drops.filter((x) => x !== d);
  if (remote) return;
  const h = game.human;
  h.resupply(10);
  h.hp = h.maxHp;
  h.spareParts += 3;
  h.medkits = Math.min(3, (h.medkits || 0) + 1);
  game.hangar?.chargeAll(1);
  if (game.bot) { game.bot.energy = game.bot.stats.energy; game.bot.tools.forEach((t) => t.refill && t.refill()); }
  hud.toast('Supplies: ammo, grenades, +3 scrap, physick kit, Sparrow battery', 2500);
}

// Sonar ping: a pale ring sweeping out to 60 m.
function sonarRing(pos) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: '#5eead4', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.copy(pos); m.userData.noHeat = true;
  scene.add(m); game.pings.push({ m, t: 0 });
}
// Little world animations: lanterns unfolding and flickering, sonar rings, dropped kits falling.
function animateWorld(dt) {
  for (const l of game.lanterns) {
    l.t += dt;
    const k = Math.min(1, l.t * 2.5); l.g.scale.y = k < 1 ? 1 - (1 - k) ** 3 : 1;
    l.lamp.material.emissiveIntensity = 1.8 + Math.sin(l.t * 7) * 0.25 + Math.sin(l.t * 23) * 0.15 + Math.sin(l.t * 1.3) * 0.3;
    if (l.buoy) { // ride the surface (the flood rises and falls), bob and lean
      const wl = game.world.waterLevelAt(l.g.position.x, l.g.position.z), y = wl + Math.sin(l.t * 1.7) * 0.06;
      l.g.position.y = y; l.g.rotation.x = Math.sin(l.t * 1.1) * 0.08; l.g.rotation.z = Math.sin(l.t * 1.4 + 1) * 0.08;
      l.pos.y = y + 1.1; l.col?.setTranslation({ x: l.g.position.x, y: y + 0.6, z: l.g.position.z });
    }
  }
  for (let i = game.pings.length - 1; i >= 0; i--) {
    const p = game.pings[i]; p.t += dt;
    const r = 1 + p.t * 75; p.m.scale.set(r, r, r); p.m.material.opacity = 0.5 * Math.max(0, 1 - p.t / 0.8);
    if (p.t > 0.8) { scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); game.pings.splice(i, 1); }
  }
  game.loot?.tick?.(dt);
  if (game.world && !game.world.google) {
    if (!game.ambient) game.ambient = new Ambient(scene, game.world.groundAt);
    game.ambient.update(dt, game.getFocus(), game.world.time);
    game.world.overgrowth?.update(dt, game.getFocus(), game.world.time, renderer, scene, [...camera.children.filter((o) => !o.isLight), game.ambient.root]); // keep the camera's lights: hiding them changes the light count and recompiles every lit program for the reflection
  }
}

// ---------- Sparrow spotting ----------
// Anything a Sparrow's camera sees (flying or parked) is marked for SPOT_TIME seconds: tagged on
// everyone's HUD, takes +25% damage from you, and hacks into it skip the recon scan.
const SPOT_TIME = 20, SPOT_MAX = 40, SPOT_BONUS = 1.25, SPOT_RANGE = 130, SPOT_CONE = 0.62; // rad half-angle
const SPOT_LOS = pgroups(0xffff, GROUP.STATIC);
const _sp = new THREE.Vector3(), _sq = new THREE.Quaternion(), _sf = new THREE.Vector3();
function spotEnemies(dt) {
  for (const e of game.enemies?.list || []) if (e.spottedT > 0) e.spottedT -= dt;
  if ((game.spotScanT = (game.spotScanT || 0) - dt) > 0) return;
  game.spotScanT = 0.2;
  const eyes = [game.bot, ...(game.strays || [])].filter((b) => b?.alive && !b.deadBattery && b.mesh?.camMount);
  let fresh = 0; const called = [];
  for (const b of eyes) {
    b.mesh.camMount.getWorldPosition(_sp); b.mesh.camMount.getWorldQuaternion(_sq); _sf.set(0, 0, -1).applyQuaternion(_sq);
    for (const e of game.enemies.list) {
      if (!e.alive || e.hackedT > 0) continue;
      const to = e.center.sub(_sp), d = to.length();
      if (d > SPOT_RANGE || to.normalize().angleTo(_sf) > SPOT_CONE * (game.upg.has('sharedsight') ? 1.3 : 1)) continue;
      const hit = raycast(_sp, to, d, { groups: SPOT_LOS });
      if (hit && hit.distance < d - 1.2) continue;
      if (!(e.spottedT > 0)) { fresh++; called.push(e); if (game.upg.has('sharedsight')) game.song?.raiseTrace(0.6, e.position); }
      e.spottedT = Math.min(SPOT_MAX, SPOT_TIME * (game.upg.has('sharedsight') ? 2 : 1) * (game.role === 'falconer' ? ROLE_K.falconer.markTime : 1)); // stacked bonuses cap
    }
  }
  // Sonar: a ping every 2.5 s marks every machine within 60 m — through walls, water and murk.
  const son = game.bot;
  if (son?.alive && son.P.camera.sonar && son.powered && (game.sonarT = (game.sonarT || 0) - 0.2) <= 0) {
    game.sonarT = 2.5;
    sfx.ping(); sonarRing(son.pos);
    for (const e of game.enemies.list) {
      if (!e.alive || e.hackedT > 0 || e.center.distanceTo(son.pos) > 60) continue;
      if (!(e.spottedT > 0)) fresh++;
      e.spottedT = Math.max(e.spottedT || 0, 4);
    }
  }
  // Falconer's Hood-glass: on foot, aiming down sights at a machine for a moment marks it and calls it.
  const H = game.human;
  if (game.role === 'falconer' && H?.alive && !H.machine && game.controlMode !== 'drone' && H.ads > 0.8) {
    camera.getWorldDirection(_sf);
    let best = null, ba = ROLE_K.falconer.glassCone * DEG;
    for (const e of game.enemies.list) {
      if (!e.alive || e.hackedT > 0 || e.spottedT > 2) continue;
      const to = e.center.sub(camera.position), d = to.length(); if (d > ROLE_K.falconer.glassR) continue;
      const a = to.normalize().angleTo(_sf); if (a >= ba) continue;
      const hit = raycast(camera.position, to, d, { groups: SPOT_LOS }); if (hit && hit.distance < d - 1.2) continue;
      best = e; ba = a;
    }
    if (best && best === game.glassE) {
      if ((game.glassT += 0.2) >= ROLE_K.falconer.glassT) { best.spottedT = 0; called.push(best); fresh++; game.glassE = null; sfx.mark(); }
    } else { game.glassE = best; game.glassT = 0; }
  } else game.glassE = null;
  if (called.length && game.role === 'falconer') game.callMarks(called, SPOT_TIME * ROLE_K.falconer.markTime, true);
  if (fresh && performance.now() > (game.spotToastT || 0)) { game.spotToastT = performance.now() + 4000; hud.toast(`Sparrow marked ${fresh} machine${fresh > 1 ? 's' : ''}`, 1200); }
}

// ---------- style points ----------
const STYLE = { ring: 100, slot: 150, flip: 150 };
function addStyle(n, label) {
  game.stats.style += n;
  const el = $('#style-pop');
  el.textContent = `${label} +${Math.round(n)}`;
  el.hidden = false;
  clearTimeout(game._sp);
  game._sp = setTimeout(() => { el.hidden = true; }, 900);
}
function styleTick(dt) {
  const bot = game.bot;
  if (!bot?.alive) return;
  const p = bot.pos, sp = bot.preVel.length();
  // Rings and slots: crossing the plane inside the radius.
  for (const r of game.world.rings || []) {
    const s = p.clone().sub(r.pos).dot(r.normal);
    const prev = r._side ?? s;
    r._side = s;
    if (Math.sign(prev) !== Math.sign(s) && p.distanceTo(r.pos) < r.rad + 0.3 && p.distanceTo(r.pos) < r.rad * 1.2) addStyle(r.slot ? STYLE.slot : STYLE.ring, r.slot ? 'THREAD THE SLOT' : 'HALO · RECKONING SYNCED');
  }
  // Tight gaps between obstacles at speed.
  if (sp > 9 && hud.frame % 3 === 0) {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(bot.q); right.y = 0; right.normalize();
    const a = raycast(p, right, 2.2, { excludeBody: bot.body }), b = raycast(p, right.clone().negate(), 2.2, { excludeBody: bot.body });
    if (a && b) addStyle(40 * dt * 3 * (sp / 10), 'THREADING');
  }
  // Low pass and flips.
  if (sp > 25 && game.agl !== null && game.agl < 2.5) addStyle(30 * dt, 'LOW PASS');
  const w = bot.body.angvel();
  game.flipAcc = (game.flipAcc || 0) + Math.hypot(w.x, w.z) * dt;
  if (Math.hypot(w.x, w.z) < 2) game.flipAcc = Math.max(0, game.flipAcc - dt * 3);
  if (game.flipAcc > Math.PI * 2) { game.flipAcc = 0; addStyle(STYLE.flip, 'FLIP'); }
}

// ---------- gates, campaign, travel ----------
const CAMPAIGN_SIDE_MISSIONS = 2; // legacy (campaign hint text)
const RUN_WARDS = 5;   // a run: five wards, the Iron Margrave waits in the fifth
const EXIT_TIME = 90;  // seconds the postern stays open before the hunt begins
// Save/resume between wards (solo Falconer runs on the generated Burgh): written as each ward is
// entered, cleared when the run ends. Standing, loadout and Counter-Hexes already live in settings.
const RUN_KEY = 'skydrone.run';
function saveRun() {
  if (game.testing || game.repro || game.net || game.side === 'machine' || game.world?.kind === 'google' || game.runOver) return;
  const st = { ...game.stats, start: performance.now() - game.stats.start }; // elapsed ms, rebased on resume
  try { localStorage.setItem(RUN_KEY, JSON.stringify({ v: 1, ward: game.mapIndex || 0, money: game.money, stats: st, bb: game.bb, road: game.road?.id || null, pack: currentPack(), runId: game.runlog.run?.id || null, mode: game.mode, size: game.wardMode?.key || normalizeWardSize(settings.citySize), route: game.route || null, at: Date.now() })); } catch { /* storage full / private mode: no save */ }
  syncContinue();
}
function loadRun(anyWard = false) { try { const r = JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); return r?.v === 1 && (r.ward > 0 || anyWard) ? r : null; } catch { return null; } }
function clearRun(bank = false) {
  if (game.repro) return; // off the record
  // An abandoned run's pack is not lost: it goes into the stash.
  if (bank) { const r = loadRun(true), p = cleanPack(r?.pack); if (!isEmpty(p)) deposit(p); }
  try { localStorage.removeItem(RUN_KEY); } catch { /* ignore */ }
  syncContinue();
}

/* ---------- the pack and the Eyrie stash (stash.js) ----------
   game.pack: items above the standard issue waiting to go onto the next operator (set at the postern,
   on a fall, on resume and at the start of a run from what was packed in the menu). game.packReady
   says it is already decided; otherwise travel takes it from the operator as it stands. */
function packCtx(h) {
  if (h?.W) return { magOf: (k) => h.W(k).mag, maxGrenades: h.maxGrenades };
  return { magOf: (k) => modStats(k, game.mods?.[k]).mag, maxGrenades: ISSUE.grenades + (normalizeRole(game.loadout?.role) === 'sapper' ? ROLE_K.sapper.grenades : 0) };
}
function currentPack() {
  if (game.side === 'machine') return {};
  if (game.packReady || !game.human?.alive || game.human.machine) return cleanPack(game.pack);
  return surplus(game.human, packCtx(game.human));
}
function putOnPack(h, entering) {
  const pack = cleanPack(game.pack);
  game.pack = {}; game.packReady = false;
  if (h.machine || isEmpty(pack)) return;
  const left = applyPack(h, pack, packCtx(h));
  if (!isEmpty(left) && !game.testing && !game.repro) deposit(left);
  const carried = describePack(addPack({}, Object.fromEntries(Object.entries(pack).map(([id, n]) => [id, n - (left[id] || 0)]))));
  if (carried) setTimeout(() => hud.toast(`${entering ? 'Your pack comes with you' : 'Your pack is still on you'}: ${carried}${isEmpty(left) ? '' : ' (the rest went to the stash)'}`, 3000), entering ? 3000 : 400);
}
function bankPack(why) {
  const p = currentPack();
  game.pack = {}; game.packReady = true;
  if (isEmpty(p) || game.repro) return;
  deposit(p);
  hud.toast(`${why}: ${describePack(p)}`, 3500);
}
// Between wards, after the road: move what you carry into the stash, or take from it.
async function stashBetweenWards(nextWard) {
  const h = game.human;
  if (game.side === 'machine' || !h || h.machine) return;
  const ctx = packCtx(h), { pack, over } = fitPack(currentPack(), ctx), s = loadStash();
  const r = await openStash({ title: `Before Ward ${nextWard}`, sub: `The Eyrie stash · ${packTotal(s.items)} kept · carry goes through the postern with you`, pack, items: addPack(s.items, over), ctx, doneLabel: 'Through the postern' });
  s.items = r.items; saveStash(s);
  game.pack = r.pack; game.packReady = true;
  saveRun();
}

function syncContinue() {
  runLogCount();
  const b = document.getElementById('btn-continue'); if (!b) return;
  const r = loadRun(); b.hidden = !r || game.running;
  if (r) document.getElementById('continue-sub').textContent = `Ward ${r.ward + 1} of ${RUN_WARDS} · ${r.money} silver`;
  const ns = document.getElementById('new-sub');
  if (ns) ns.textContent = r ? 'Start over. Your saved run ends and its pack goes to the stash' : 'Kit your Falconer and Sparrow, pick the ward, deploy';
  menuUI?.sync();
}
function missionReward() { const w = game.mapIndex || 0; return Math.round((w >= RUN_WARDS - 1 ? 1200 : 200 + w * 100) * (game.road?.k || 1)); }
game.missionReward = missionReward;
const CAMPAIGN_UNLOCKS = [['walker', 'crawler'], ['runner', 'swarmer', 'diver'], ['heavy', 'hk', 'infiltrator'], ['sniper']];
const OPPOSITE = { east: 'west', west: 'east', north: 'south', south: 'north' };
function checkGates() {
  const h = game.human, w = game.world;
  if (!h?.alive || game.traveling || game.intro || game.roadOpen) return;
  for (const g of w.gates || []) {
    if (Math.hypot(h.pos.x - g.pos.x, h.pos.z - g.pos.z) > g.zoneR) continue;
    if (!game.exitOpen || g.side !== game.exitSide) {
      if (!game._gateMsg || performance.now() - game._gateMsg > 4000) { game._gateMsg = performance.now(); hud.toast(game.exitOpen ? `Wrong gate — the postern is ${game.exitSide.toUpperCase()}` : 'The postern is sealed — fulfil the writ first', 2000); }
      continue;
    }
    if (!game.net || game.net.isHost) roadTravel(g.side);
    else if (!game._gateReq) { game._gateReq = true; game.net.send({ t: 'gate', side: g.side }); setTimeout(() => { game._gateReq = false; }, 3000); }
    return;
  }
}

// The road between wards: pick it at the postern (host or solo), then cross.
async function roadTravel(side) {
  if (game.roadOpen || game.traveling) return;
  if (game.repro) { if (!game._gateMsg || performance.now() - game._gateMsg > 4000) { game._gateMsg = performance.now(); hud.toast('This ward was opened from a photo: the road ends here', 2400); } return; }
  if (game.side === 'machine') { travel(Math.floor(Math.random() * 1e9), OPPOSITE[side]); return; }
  game.roadOpen = true; input.enabled = false; document.exitPointerLock?.();
  let r, size = settings.citySize;
  const route = game.route;
  if (isValidRoute(route) && route.path.length === (game.mapIndex || 0) + 1 && nextCol(route)) {
    const st = getStanding();
    const j = await pickNode(route, { standing: st, unbound: isUnbound(st), mods: MODIFIERS });
    const node = take(route, j);
    r = roadOf(node); size = node.size;
  } else r = await pickRoad((game.mapIndex || 0) + 2); // past the chalked route (or a save from before it)
  game.nextSize = normalizeWardSize(size);
  // Bake the next ward in a worker while the stash is open (src/world/bake).
  const nextSeed = Math.floor(Math.random() * 1e9);
  prebake(arenaBakeCfg({ seed: nextSeed, size: game.nextSize, span: settings.citySpan, layout: settings.cityLayout || 'angled' }));
  await stashBetweenWards((game.mapIndex || 0) + 2);
  game.roadOpen = false; input.enabled = true;
  game.road = r;
  if (r.st) addStanding(r.st);
  game.net?.send({ t: 'ann', text: `The party takes ${r.name}` });
  travel(nextSeed, OPPOSITE[side]);
}
game.roadTravel = roadTravel;
// What the ward bake depends on: the ward (seed, size, layout) and the Low graphics preset (lite boxes).
function arenaBakeCfg(cfg) { return { seed: cfg.seed, size: cfg.size || 'medium', span: snapSpan(cfg.span), layout: cfg.layout || 'organic', lite: perf().preset === 'low' }; }

function campaignTypes(i) {
  const types = {};
  for (const k of Object.keys(ENEMY_TYPES)) types[k] = false;
  CAMPAIGN_UNLOCKS.slice(0, i + 1).flat().forEach((k) => { types[k] = true; });
  return types;
}

async function buildZone(cfg) {
  createWorld();
  cfg.size = normalizeWardSize(cfg.size);
  game.wardMode = wardMode(cfg.size);
  game.worldConfig = cfg;
  game.mapIndex = cfg.mapIndex || 0;
  if (cfg.kind === 'google') {
    const key = (settings.gkey || '').trim();
    if (!key) throw new Error('Real world needs your Google Maps API key (Map Tiles API) — enter it under World.');
    loading('Connecting to Google 3D tiles…');
    const { createGoogleWorld } = await import('./world/google.js');
    game.world = await createGoogleWorld({ scene, camera, renderer }, { key, lat: cfg.lat, lng: cfg.lng, seed: cfg.seed });
    applyPerf();
    await game.world.prepare((p) => loading(`Streaming ${cfg.place || 'the city'} — ${Math.round(p * 100)}%`));
    loading('Building world…');
  } else {
    await step('Raising the ward · streets, halls, water');
    const bc = arenaBakeCfg(cfg);
    const pb = !cfg.showcase && hasBake(bc) ? await takeBake(bc) : null; // baked ahead in a worker, else the arena bakes it here
    game.world = createArena(game, { seed: cfg.seed, size: cfg.size, span: snapSpan(cfg.span), layout: cfg.layout || 'organic', vegetation: cfg.vegetation, entry: cfg.entry, interiors: cfg.interiors ?? INTERIORS, lite: bc.lite, bake: pb?.bake, bakeSource: pb && `${pb.source}, ${Math.round(pb.ms)} ms`, showcase: cfg.showcase });
    if (game.world.stats) console.info('[ward]', JSON.stringify(game.world.stats));
  }
  applyPerf();
  await step(`Charting cover and paths · ${game.world.buildings?.length || 0} buildings`);
  game.cover = new CoverMap(game.world);
  game.gates = new Gates(game, game.world);
  game.world.settleProps?.(SETTLE_STEPS);
  game.nav = new NavGrid(game.world, game.gates);
  game.warfront = new Warfront(game, game.world);
  game.alert = new AlertMap(game);
  game.director = new Director();
  game.noise = new NoiseBoard(); // shared fight noise every faction hears (ai/noise.js)
  game.killLog = [];
  await step('Laying salvage, books and the Crown-Web');
  game.loot = new Loot(game, game.world);
  game.relics = new Relics(game, game.world, game.loot, rng(((game.world.seed ?? 1) | 0) * 31 + 3));
  game.loom = new Loom(game, hud, rng(((game.world.seed ?? 1) | 0) * 37 + 5));
  game.cables = new Cables(game, hud, rng(((game.world.seed ?? 1) | 0) * 41 + 7));
  game.telemetry?.dispose(); game.telemetry = new Telemetry(game, hud); game.elapsed = 0;
  game.vehicles = new Vehicles(game, game.world);
  game.benches = new Workbenches(game, game.world);
  game.mines = new WaterMines(game, game.world);
  game.lampreys = new Lampreys(game, game.world);
  game.blinds = new Blinds(game, hud);
  game.song = new Song(game, hud);
  game.shepherd = new Shepherd(game, hud);
  game.rites = new Rites(game, hud);
  game.dressing = new Dressing(game);
  game.crossbow = new Crossbow(game, hud);
  game.gadgets = new Gadgets(game, hud);
  game.vaults = new Vaults(game, game.world);
  game.wardCages = new WardCages(game, game.world);
  game.relays = new RelayPylons(game, game.world);
  game.ladderLocks = new LadderLocks(game, game.world);
  game.drains = new Drains(game, game.world);
  game.voids = new Voids(game, game.world);
  game.power = game.world.buildings?.some((b) => b.power) ? new BuildingPower(game.world, {
    send: (m) => game.net?.send(m),
    seen: (from, to, slack) => { const d = to.clone().sub(from), len = d.length(), hit = raycast(from, d.divideScalar(len), len, { groups: pgroups(0xffff, GROUP.STATIC) }); return !hit || hit.distance > len - slack; },
    fx: { door: (p) => { if (game.human && game.human.pos.distanceTo(p) < 25) sfx.servo(1.5); }, spark: (p) => { game.combat?.sparks(p.clone(), new THREE.Vector3(0, 1, 0), 10); sfx.short(); }, out: (site, d) => { if (d.kind === 'source' && game.human && game.human.pos.distanceTo(site.at.get(d.id)) < 60) hud.toast('The generator is dead', 1600); } },
  }) : null;
  game.hangar ||= new Hangar(game, game.design);
  game.deck ||= new HackDeck(game);
  game.deck.input = input;
  game.strays = [];
  game.combat = new Combat(game);
  const isAuthority = !game.net || game.net.isHost;
  if (game.mode === 'campaign') game.enemyCfg = { ...game.enemyCfg, types: campaignTypes(game.mapIndex) };
  await step('Mustering the Host');
  game.enemies = new Enemies(game, isAuthority, game.enemyCfg);
  {
    const r = rng(((game.world.seed ?? 1) | 0) * 17 + 3), rival = r() < 0.3, stale = !rival && r() < 0.3;
    const kinds = ['plain', 'ember', 'deaf', 'glass'], s0 = kinds[Math.floor(r() * 4)], s1 = kinds[Math.floor(r() * 4)];
    game.enemies.setWard(rival, stale, [s0, s1]);
    game.wardLore = [`${game.wardMode.name}: ${game.wardMode.blurb}`, rival ? 'Two hosts contest this ward: where their patrols meet, they fight.' : stale ? 'This ward keeps a stale writ: fixed posts, deaf to noise, until a Falconer is seen.' : ''].filter(Boolean).join(' ');
    if (s0 !== 'plain' || (rival && s1 !== s0)) game.wardLore = [game.wardLore, `Sense-tables: ${SENSE_TABLES[s0].name}${rival && s1 !== s0 ? `; the rival host: ${SENSE_TABLES[s1].name}` : ''}.`].filter(Boolean).join(' ');
    if (game.world.greenwood) game.wardLore = (game.wardLore ? game.wardLore + ' ' : '') + 'Greenwood: the forest has taken this ward. Roads under soil, trees in the towers.';
  }
  game.mercs = new Mercs(game, isAuthority);
  game.net?.rebuildProxies?.();
  game.exitSide = OPPOSITE[game.world.insertion?.id];
  game.exitOpen = false; game.huntOn = false;
  game.sideMissions = 0;
  game.mapStart = performance.now();
  spawnHuman(!game.testing && !game.repro);
  game.enemies.targets = game.machineTargets();
  if (isAuthority && !game.testing) {
    // Close Ward fields dense patrols; a ward-size setting scales them with the ward's area (clamped)
    const areaK = Math.min(1.6, Math.max(0.35, spanAreaScale(game.worldConfig?.size, game.worldConfig?.span)));
    game.enemies.populate(Math.max(1, Math.round(game.enemyCfg.count * game.wardMode.patrols * areaK)));
    const npc = game.enemyCfg.npc || { on: true, squads: 2 };
    if (npc.on || game.side === 'machine') game.mercs.spawnSquads(npc.squads);
  }
  game.droneState = 'ready';
  if (!game.world.google && !game.ambient) game.ambient = new Ambient(scene, game.world.groundAt); // built now so its shaders warm with the rest
  game.enemies.prewarm?.(); // every machine kind's renderer, so a new kind walking in mid-ward doesn't stall
  await step(`Compiling shaders · ${game.enemies.list.length} machines in the ward`);
  await warmShaders();
}
// A loading stage: log it on the loading screen and give the browser a frame to paint it.
async function step(text) { loading(text); await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 60); }); }

/* Compile every material in the new zone behind the loading screen (in parallel where the driver
   supports KHR_parallel_shader_compile), instead of stalling the first seconds of play.
   compile() walks hidden meshes too, so viewmodels and effect pools are covered; what it can't see
   is the render state, so everything is compiled in the state play draws it in (tests/e2e/07-shaders
   lists anything that still compiles late: game.lateShaders). */
async function warmShaders() {
  const t0 = performance.now();
  game.dressing?.ensureBlight?.(); // forge-blight moss: built once the mission's forges exist
  const hidden = [];
  // Unhide hidden meshes for the one real pass below, so their shadow-depth programs compile too
  // (e.g. the props the city-rise hides). Phones unhide only shadow casters (peak GPU memory).
  // Never unhide lights: that would warm the wrong variants.
  const lite = document.body.classList.contains('phone') || perf().preset === 'low';
  scene.traverse((o) => { if (!o.visible && !o.isLight && (!lite || o.castShadow)) { hidden.push(o); o.visible = true; } });
  // Full-screen quads drawn straight to the screen (sRGB + tone mapping): the PiP and turned-machine POV.
  // Things that join the scene only later (the first soldier, a hunt wave's kit) get a stand-in, lit by the scene.
  const zoo = new THREE.Group();
  const zooGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  for (const sm of SOLDIER_MODELS) zoo.add(new THREE.Mesh(zooGeo, soldierMaterial('rifle', 0, sm)), new THREE.InstancedMesh(zooGeo, soldierMaterial('rifle', 0, sm), 1)); // both soldier models draw both ways
  const toScreen = new THREE.Scene();
  for (const m of [hackCam.mat, droneCam.quad.material]) toScreen.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m));
  const prevRT = renderer.getRenderTarget();
  let jobs;
  try {
    // The world renders into the composer's target: linear output, no tone mapping.
    renderer.setRenderTarget(feed.composer.readBuffer);
    jobs = [renderer.compileAsync(scene, camera), renderer.compileAsync(zoo, camera, scene)];
    renderer.setRenderTarget(feed.meterRT); // the bodycam exposure meter's downsample
    jobs.push(renderer.compileAsync(feed.meterScene, feed.meterCam));
    renderer.setRenderTarget(null);
    jobs.push(renderer.compileAsync(toScreen, camera));
  } finally { renderer.setRenderTarget(prevRT); }
  try {
    await Promise.race([
      Promise.all(jobs),
      new Promise((r) => setTimeout(r, lite ? 3000 : 6000)), // never hold the loading screen hostage
    ]);
  } catch (err) { console.warn('shader warm-up', err); }
  // One real frame through the composer, feed pass forced on: compiles the shadow-depth programs
  // (compileAsync skips them), the feed shader into its target and the OutputPass with the defines
  // it sets on first render.
  // The shadow pass culls casters outside the sun's box, so their depth shaders would compile when
  // you walk up to them: un-cull one caster per distinct material for this frame.
  const unculled = [], seen = new Set();
  scene.traverseVisible((o) => {
    if (!o.isMesh || !o.castShadow || !o.frustumCulled) return;
    const k = `${[].concat(o.material)[0]?.uuid}|${!!o.isInstancedMesh}|${!!o.isSkinnedMesh}`;
    if (seen.has(k)) return;
    seen.add(k); o.frustumCulled = false; unculled.push(o);
  });
  const fp = feed.pass.enabled;
  try { feed.pass.enabled = true; renderer.shadowMap.needsUpdate = true; feed.composer.render(); } catch (err) { console.warn('warm-up frame', err); } finally { feed.pass.enabled = fp; renderer.setRenderTarget(prevRT); }
  for (const o of unculled) o.frustumCulled = true;
  for (const o of hidden) o.visible = false;
  toScreen.traverse((o) => o.geometry?.dispose());
  zooGeo.dispose();
  if (import.meta.env.DEV) console.log(`shaders warmed in ${Math.round(performance.now() - t0)} ms`);
  game.progBase = renderer.info.programs.map((p) => p.cacheKey);
  game.progSeen = new Set(renderer.info.programs); // baseline: anything compiled after this is a mid-play hitch
}

/* Photos (src/ui/photo.js): P, View + Menu on a pad, or Photo in the pause menu. The request is
   served at the end of the next rendered frame; the PNG carries the debug bundle (tools/bundle.cjs
   reads it back). Tests call window.__photo() for the image and bundle without saving a file. */
function takePhoto(opts = {}) {
  if (!game.running) return Promise.resolve(null);
  if (game.photoReq) return game.photoReq.promise;
  let resolve; const promise = new Promise((r) => { resolve = r; });
  game.photoReq = { opts, resolve, promise };
  return promise;
}
function flushPhoto() {
  const req = game.photoReq; game.photoReq = null;
  let bundle, shot;
  try {
    bundle = debugBundle();
    shot = photoSnapshot(renderer.domElement, bundle, { hud: (req.opts.hud ?? settings.photoHud === true) && !$('#hud').hidden ? document.body : null });
  } catch (err) { console.warn('photo', err); hud.toast('Photo failed', 1600); req.resolve(null); return; }
  if (req.opts.save === false) {
    if (!req.opts.embed) { req.resolve({ dataUrl: shot.toDataURL('image/png'), bundle }); return; }
    // embed: the same PNG a player saves, bundle inside (play shots, tools/play-shots.cjs)
    photoEncode(shot, bundle).then((blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); }))
      .then((dataUrl) => req.resolve({ dataUrl, bundle }), (err) => { console.warn('photo', err); req.resolve(null); });
    return;
  }
  const flash = $('#photo-flash'); flash.hidden = false; flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
  setTimeout(() => { flash.hidden = true; }, 400);
  // The photo never waits for the clip on a computer: it saves first and the clip follows under the same
  // name. A phone's share sheet takes both at once, so there it waits, but not longer than 4 s.
  const phone = document.body.classList.contains('phone'), name = photoName(bundle);
  const clipJob = clips.on ? clips.save(bundle).catch((err) => { console.warn('clip', err); return null; }) : null;
  const file = (clip) => ({ blob: clip.blob, name: name.replace(/png$/, clip.ext) }), secs = (clip) => `${Math.round(clip.seconds)} s clip`;
  const both = phone && clipJob ? Promise.race([clipJob, new Promise((r) => { setTimeout(r, 4000, null); })]) : null;
  Promise.all([photoEncode(shot, bundle), both])
    .then(async ([blob, clip]) => {
      const how = await photoSave(blob, name, { share: phone, also: clip ? [file(clip)] : [] }), what = clip ? `Photo and ${secs(clip)}` : 'Photo';
      if (how !== 'cancelled') hud.toast(how === 'shared' ? `${what} shared` : `${what} saved · the ward's details are inside the file`, 2200);
      if (!phone && (clip = await clipJob)) { const f = file(clip); await photoSave(f.blob, f.name); hud.toast(`Photo and ${secs(clip)} saved · the ward's details are inside both`, 2200); }
      req.resolve({ bundle, how, clip: clip && { ext: clip.ext, seconds: clip.seconds } });
    })
    .catch((err) => { console.warn('photo', err); hud.toast('Photo failed', 1600); req.resolve(null); });
}
/* Rolling clips (src/ui/clip.js): opt-in, never on the Low preset. Runs at the end of the frame, like the photo. */
const clips = new Clips();
clips.onfail = () => hud.toast('This browser can\'t record clips', 2600);
function clipFrame(now) {
  if (settings.clips !== true || game.perfLow) { clips.stop(); return; }
  if (game.paused || game.traveling) { clips.hold(now); return; }
  clips.frame(renderer.domElement, now, {
    seconds: settings.clipLen || 15, long: perf().preset === 'medium' ? 960 : 1280, ward: game.world?.seed,
    hud: settings.clipHud === true && !$('#hud').hidden ? document.body : null,
    footer: () => { const b = debugBundle(); return { left: footerText(b).left, right: `v${b.version}${b.commit ? ` ${b.commit}` : ''}` }; },
  });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) clips.hold(); });
// Tests (t.clip): the clip as a data URL with its facts, nothing saved to disk. peek: the facts alone.
window.__clip = async ({ peek = false } = {}) => {
  const c = clips.on && !peek ? await clips.save(debugBundle()) : null;
  const facts = { state: clips.state, fails: clips.fails, stats: { ...clips.stats }, held: clips.held, step: clips.step, sound: clips.sound, size: clips.size, hw: clips.pick?.hw, bytes: clips.ring?.bytes };
  if (!c) return { ...facts, dataUrl: null };
  const dataUrl = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(c.blob); });
  return { ...facts, dataUrl, ext: c.ext, seconds: c.seconds, codec: c.codec, audio: c.audio };
};
// What the game was doing when the photo was taken. scrub() drops the pilot name, room code and peer ids.
function debugBundle() {
  const h = game.human, b = game.bot, ri = renderer.info, gl = renderer.getContext();
  const wc = game.worldConfig || {}, f = b?.forward;
  let gpu = null;
  try { const x = gl.getExtension('WEBGL_debug_renderer_info'); gpu = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch { /* not exposed */ }
  return scrub({
    app: 'iron-sparrow', bundle: 1,
    version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
    commit: typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : '',
    time: new Date().toISOString(),
    page: location.origin + location.pathname,
    side: game.side, mode: game.mode, net: game.net ? (game.net.isHost ? 'host' : 'client') : 'solo',
    ward: { kind: wc.kind, index: game.mapIndex || 0, seed: game.world?.seed, size: game.world?.size, span: wc.span || 0, layout: wc.layout, veg: wc.vegetation, entry: wc.entry, mission: MISSION_TYPES[game.missionCfg?.type]?.name || game.missionCfg?.type || null, missionCfg: game.missionCfg, time: game.missionCfg?.time || game.world?.time, road: game.road?.id || null },
    view: { control: game.controlMode, cam: game.camMode, third: !!game.thirdPerson, gimbal: game.gimbal, camera: { pos: vec(camera.position), quat: camera.quaternion.toArray().map((x) => Math.round(x * 1e4) / 1e4), fov: camera.fov } },
    human: h ? { pos: vec(h.pos), yaw: h.yaw, pitch: h.pitch, hp: h.hp, alive: h.alive, machine: !!h.machine } : null,
    bot: b ? { type: b.type, pos: vec(b.pos), yaw: f ? Math.atan2(-f.x, -f.z) : 0, energy: b.energy, alive: b.alive, lost: !!b.lost, sentry: b.sentry !== false } : null,
    enemies: game.enemies ? { alive: game.enemies.list.filter((e) => e.alive).length, kinds: [...new Set(game.enemies.list.filter((e) => e.alive).map((e) => e.type))] } : null,
    perf: { fps: game.fps ?? fpsAvg, preset: perf().preset, pixelRatio: renderer.getPixelRatio(), size: [renderer.domElement.width, renderer.domElement.height], calls: ri.render.calls, triangles: ri.render.triangles, programs: ri.programs?.length, geometries: ri.memory.geometries, textures: ri.memory.textures, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null },
    device: { input: input.device, ua: navigator.userAgent, platform: navigator.platform, dpr: devicePixelRatio, screen: [screen.width, screen.height], viewport: [innerWidth, innerHeight], cores: navigator.hardwareConcurrency, memGB: navigator.deviceMemory, gpu, body: document.body.className },
    settings,
    errors: errLog.slice(-20),
    lateShaders: (game.lateShaders || []).slice(-30).map((l) => ({ program: l.name, t: l.t })), // not 'name': scrub() drops that key
    runlog: game.runlog?.ward || null,
  });
}
window.__photo = (opts = {}) => takePhoto({ save: false, ...opts });
// Game-time recording: hold() stops display frames, step() runs frames at a fixed dt, grab() returns the
// frame just drawn (JPEG; HUD redrawn and the footer stamped, like a photo), release() hands back to the display.
// tests/lib.cjs gameClip() turns the grabs into an MP4 and a GIF.
window.__clock = {
  hold() { if (!CLOCK.held) { CLOCK.held = true; CLOCK.t = last; CLOCK.bundle = null; } return CLOCK.t; },
  release() { if (CLOCK.held) { CLOCK.held = false; requestAnimationFrame(frame); } },
  get held() { return CLOCK.held; },
  // n frames of `ms` each; capNext reset so the FPS limit can't skip a stepped frame.
  step(n = 1, ms = 1000 / 30) {
    if (!CLOCK.held) this.hold();
    CLOCK.stepping = true;
    try { for (let i = 0; i < n; i++) { CLOCK.t += ms; capNext = 0; frame(CLOCK.t); } } finally { CLOCK.stepping = false; }
    return CLOCK.t;
  },
  // Same task as the step, so the drawing buffer still holds the frame.
  grab({ ms = 1000 / 30, hud = true, quality = 0.85 } = {}) {
    this.step(1, ms);
    CLOCK.bundle ||= debugBundle();
    const c = photoSnapshot(renderer.domElement, CLOCK.bundle, { hud: hud && !$('#hud').hidden ? document.body : null });
    return c.toDataURL('image/jpeg', quality);
  },
};

/* Programs compiled during play (after the warm-up) are hitches. Record them so tests and the dev
   console can name what slipped past warmShaders. Cheap: one length compare per frame. */
function trackLateShaders() {
  const progs = renderer.info.programs;
  if (!progs || !game.progSeen || progs.length === game.progN) return;
  game.progN = progs.length;
  if (game.traveling) return;
  for (const p of progs) {
    if (game.progSeen.has(p)) continue;
    game.progSeen.add(p);
    (game.lateShaders ||= []).push({ name: p.name || p.cacheKey.split(',')[0].slice(0, 40), key: p.cacheKey, t: Math.round(game.elapsed || 0) });
    if (import.meta.env.DEV) console.warn('late shader compile:', p.name);
  }
}

async function travel(seed, entry, remoteCfg) {
  if (game.traveling) return;
  game.traveling = true;
  loading('Crossing into the next zone…');
  await new Promise((r) => setTimeout(r, 50));
  const cfg = remoteCfg || { kind: 'arena', seed, size: normalizeWardSize(game.nextSize || settings.citySize), span: snapSpan(settings.citySpan), layout: settings.cityLayout || 'angled', vegetation: (settings.veg ?? 60) / 100, interiors: INTERIORS, entry, mapIndex: (game.mapIndex || 0) + 1 };
  if (!remoteCfg) game.net?.send({ t: 'mapnext', cfg });
  game.exitOpen = false; game.huntOn = false; // the hunt must not tick against a torn-down zone
  if (game.side !== 'machine' && !game.packReady && game.human?.alive && !game.human.machine) { game.pack = surplus(game.human, packCtx(game.human)); game.packReady = true; } // what you carry comes with you
  try {
    teardownZone();
    await buildZone(cfg);
  } catch (err) {
    console.error('travel failed', err);
    if (PHYS_FAULT.test(`${err?.message || err}`)) { game.traveling = false; physicsFault(err); return; }
    loading(null); game.traveling = false;
    hud.toast('The road to the next ward collapsed — try the gate again, or lower Graphics', 4000);
    return;
  }
  if (!game.net || game.net.isHost) game.newMission();
  if (game.mode === 'campaign') {
    const fresh = CAMPAIGN_UNLOCKS[Math.min(game.mapIndex, CAMPAIGN_UNLOCKS.length - 1)];
    if (game.mapIndex > 0 && game.mapIndex < CAMPAIGN_UNLOCKS.length) setTimeout(() => hud.toast(`Zone ${game.mapIndex + 1}: new machines — ${fresh.map((k) => ENEMY_TYPES[k].name).join(', ')}`, 4000), 2600);
  }
  const pend = game.pendingMission;
  if (pend) { game.startMission(pend); game.pendingMission = null; }
  applyCounterHexes(true);
  saveRun();
  loading('Warming the forge-shaders…');
  await warmShaders(); // the mission's own props (forge, junctions, cable pods) compile here, not mid-play
  loading(null);
  game.traveling = false;
  if (!pend) hud.poster({ ascii: 'lion', k: 'The Unending Burgh', t: `Ward the ${['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'][game.mapIndex || 0] || (game.mapIndex + 1)}`, s: 'Through the postern, into streets no map remembers.', m: `${(game.wardMode || wardMode(settings.citySize)).name} · seed ${String(seed).slice(-6)}`, ms: 2600 });
}

// Collect every GPU resource the scene graph references (geometry, materials, their textures).
function sceneResources(root) {
  const geos = new Set(), mats = new Set(), texs = new Set();
  root.traverse((o) => {
    if (o.geometry) geos.add(o.geometry);
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      mats.add(m);
      for (const v of Object.values(m)) if (v?.isTexture) texs.add(v);
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u?.value?.isTexture) texs.add(u.value);
    }
    for (const k of ['customDepthMaterial', 'customDistanceMaterial']) if (o[k]) mats.add(o[k]);
  });
  return { geos, mats, texs };
}

function teardownZone() {
  // Sweep: everything the old ward put on the GPU is freed after the modules tear down. Shared assets
  // (atlases, cached materials) simply re-upload / recompile on next use. Without this, each ward
  // leaked ~700 geometries and ~16 textures, and phones lost the WebGL context a few wards in.
  const res = sceneResources(scene);
  const keep = new Set([hackCam.rt.texture, droneCam.rt.texture]);
  game.bot?.dispose(); game.bot = null;
  game.human?.dispose(); game.human = null;
  game.mission?.dispose(); game.mission = null;
  game.enemies?.clear(); game.enemies = null;
  game.mercs?.clear(); game.mercs = null;
  game.combat?.clear(); game.combat = null;
  for (const d of game.drops) scene.remove(d.g);
  game.drops = [];
  game.power = null;
  game.gates?.dispose(); game.gates = null; game.nav = null;
  game.warfront?.dispose(); game.warfront = null;
  game.loot?.dispose(); game.loot = null;
  for (const l of game.lanterns || []) { scene.remove(l.g); if (l.col) { disown(l.col); phys.world.removeCollider(l.col, true); } }
  game.lanterns = [];
  for (const p of game.pings || []) scene.remove(p.m);
  game.pings = [];
  game.vehicles?.dispose(); game.vehicles = null;
  game.benches?.dispose(); game.benches = null;
  game.mines?.dispose(); game.mines = null;
  game.lampreys?.dispose(); game.lampreys = null;
  game.blinds?.dispose(); game.blinds = null;
  game.song?.dispose(); game.song = null;
  game.shepherd?.dispose(); game.shepherd = null; game.rites = null;
  game.loom?.dispose(); game.loom = null;
  game.cables?.dispose(); game.cables = null;
  game.telemetry?.dispose(); game.telemetry = null;
  game.dressing?.dispose(); game.dressing = null;
  game.crossbow?.dispose(); game.crossbow = null;
  game.gadgets?.clear(); game.gadgets = null;
  game.vaults?.dispose(); game.vaults = null;
  game.wardCages?.dispose(); game.wardCages = null;
  game.relays?.dispose(); game.relays = null;
  game.ladderLocks?.dispose(); game.ladderLocks = null;
  game.drains?.dispose(); game.drains = null;
  game.voids?.dispose(); game.voids = null;
  for (const s of game.strays || []) s.dispose();
  game.strays = [];
  game.ambient?.dispose(); game.ambient = null;
  game.world?.dispose(); game.world = null; game.cover = null;
  game.thermal.set(false); game.heatOn = false;
  game.thermal.items.clear();
  // Anything still parented to the scene that belonged to the zone (stray effects, decals) goes too.
  for (const o of [...scene.children]) if (!o.userData.persistent && !o.isLight && !o.isCamera && o !== camera) scene.remove(o);
  const still = sceneResources(scene);
  for (const g of res.geos) if (!still.geos.has(g)) g.dispose();
  for (const m of res.mats) if (!still.mats.has(m)) m.dispose();
  for (const t of res.texs) if (!still.texs.has(t) && !keep.has(t) && !t.isRenderTargetTexture) t.dispose();
  renderer.renderLists.dispose();
}

// ---------- scoreboard & awards ----------
function myStats() {
  return { name: game.pilotName, role: game.role, kills: game.stats.kills, damage: Math.round(game.stats.damage), ff: Math.round(game.stats.ff), style: Math.round(game.stats.style), drone: Math.round(game.stats.droneTime), deaths: game.stats.operatorDowns, drones: game.stats.dronesLost, mercs: game.stats.mercKills, cash: game.money, handoffs: game.stats.handoffs || 0 };
}
function allStats() {
  const list = [{ id: game.selfId, ...myStats() }];
  for (const [id, st] of game.playerStats) if (id !== game.selfId && game.net?.humans.has(id)) list.push({ id, ...st });
  return list;
}
function awardsHtml() {
  const list = allStats();
  const best = (k, label, desc, min = 1) => {
    const top = [...list].sort((a, b) => (b[k] || 0) - (a[k] || 0))[0];
    return top && (top[k] || 0) >= min ? `<div class="award"><b>${label}</b>${top.name} · ${desc(top[k])}</div>` : '';
  };
  return [
    best('kills', 'Most Kills', (v) => `${v} machines`),
    best('damage', 'Most Damage', (v) => `${v} dmg`),
    best('ff', 'Most Friendly Fire', (v) => `${v} on teammates`),
    best('style', 'Most Stylish', (v) => `${v} style`),
    best('drone', 'Falconer of the Company', (v) => `${Math.round(v / 60)} min piloting`, 10),
    best('mercs', 'Sellsword Hunter', (v) => `${v} sellswords`),
    best('cash', 'Richest', (v) => `${v} silver`),
    best('handoffs', 'Best of the Lance', (v) => `${v} hand-offs`),
  ].join('');
}
function showScoreboard(title, sub) {
  const list = allStats().sort((a, b) => b.kills - a.kills);
  $('#sb-title').textContent = title;
  $('#sb-sub').textContent = (sub || '') + (game.upg?.has('blackbox') ? `\n${blackBoxLines(game.bb)}` : '');
  $('#sb-table').innerHTML = '<tr><th>Player</th><th>Kills</th><th>Damage</th><th>FF</th><th>Style</th><th>Familiar</th><th>Deaths</th><th>Cash</th></tr>'
    + list.map((p) => `<tr><td>${p.name}${p.role ? ` <small>${roleOf(p.role).tag}</small>` : ''}${p.id === game.selfId ? ' (you)' : ''}</td><td>${p.kills}</td><td>${p.damage}</td><td>${p.ff}</td><td>${p.style}</td><td>${Math.round(p.drone / 60)}m</td><td>${p.deaths}</td><td>$${p.cash}</td></tr>`).join('');
  $('#sb-awards').innerHTML = awardsHtml();
  $('#scoreboard').hidden = false;
  document.exitPointerLock?.();
}
requestAnimationFrame(frame);

// Gamepad on the menu: D-pad / left stick move, A selects, B backs out, LB / RB switch tabs (src/ui/menuView.js).
// Start while a game runs is the input action "menu", handled in handleActions.
let padYPrev = false;
function menuPad() {
  if ($('#menu').hidden || !$('#builder').hidden || !$('#loadout').hidden || !input.pad.connected) return;
  // Y opens the ⓘ of the focused option (B or any move closes it, through the menu's own handling).
  const y = !!input.pad.buttons[3];
  if (y && !padYPrev && optInfo?.padInfo()) { padYPrev = y; return; }
  padYPrev = y;
  if (optInfo?.open && input.pad.buttons.some(Boolean)) optInfo.close();
  menuUI?.pad(input.pad.buttons, input.pad.lx, input.pad.ly);
}

function onCollision(h1, h2, started) {
  if (!started) return;
  const a = phys.owners.get(h1), b = phys.owners.get(h2);
  pair(a, b); pair(b, a);
}
function pair(a, b) {
  if (!a) return;
  if (a.type === 'bomb') game.combat.bombContact(a.ref);
  if (a.type === 'bot' && b?.type === 'merc' && a.ref.preVel.length() > 4) game.hitMerc(b.ref, a.ref.preVel.length() * a.ref.mass * a.ref.P.frame.ram * 4);
  if (a.type === 'bot' && (b?.type === 'enemy' || b?.type === 'core' || b?.type === 'shop' || b?.type === 'lockbox' || b?.type === 'chain')) {
    const bot = a.ref, speed = bot.preVel.length();
    if (speed > 3.5) {
      const dmg = speed * bot.mass * bot.P.frame.ram * 5.5;
      if (b.type === 'enemy') game.hitEnemy(b.ref, dmg, bot.preVel.clone().multiplyScalar(0.6), bot.pos.clone());
      else if (b.type === 'shop') game.warfront?.hitShop(b.ref, dmg);
      else if (b.type === 'lockbox') b.ref.owner?.hitLock(b.ref, dmg);
      else if (b.type === 'chain') b.ref.owner?.cutChain(b.ref, dmg);
      else game.hitCore(b.ref, dmg);
      game.combat.sparks(bot.pos.clone(), new THREE.Vector3(0, 1, 0), 10);
    }
  }
}

const HOLD_REDESIGN = 0.5; // seconds the deploy button must be held to open the Bot Builder
function handleActions(dt) {
  if (!$('#builder').hidden) { if (input.pressed('menu')) builder?.close(); return; }
  if (input.pressed('menu') && !$('#gunsmith').hidden) closeGunsmith();
  else if (input.pressed('menu')) { if ($('#menu').hidden) openMenu(); else if (!menuUI?.back()) resume(); }
  if (input.pressed('photo')) { takePhoto(); game.holdFired = true; } // pad: View + Menu; the View press is used up
  if (game.paused || !$('#mission-end').hidden) { game.deployHold = 0; return; }
  if (input.pressed('redeploy') || input.pressed('launch')) launchDrone(true);
  if (input.pressed('hop')) frequencyHop();
  game.hopCd = Math.max(0, (game.hopCd || 0) - dt);
  if (game.intrusion && (game.intrusion.t -= dt) < -2) game.intrusion = null;
  if (input.pressed('transform') && game.controlMode === 'drone' && game.bot?.transform()) { sfx.servo(1.4); hud.setupDrone(game.bot); hud.setMode(game); camera.fov = game.bot.P.camera.fov; camera.updateProjectionMatrix(); }
  // Deploy button: tap = deploy / switch, hold = redesign the drone.
  if (input.held('deploy')) {
    game.deployHold = (game.deployHold || 0) + dt;
    if (game.deployHold >= HOLD_REDESIGN && !game.holdFired) { game.holdFired = true; openRedesign(); }
  } else {
    if (game.deployHold > 0 && !game.holdFired) deployDrone();
    game.deployHold = 0; game.holdFired = false;
  }
  const hold = `${Math.round(Math.min(100, ((game.holdFired ? 0 : game.deployHold || 0) / HOLD_REDESIGN) * 100))}%`;
  if (hold !== game._holdCss) { game._holdCss = hold; $('#drone-chip').style.setProperty('--hold', hold); }
  if (input.pressed('respawn') && !game.human?.alive && performance.now() - game.deadAt > 3000) spawnHuman();
  const drone = game.controlMode === 'drone' && game.bot;
  if (drone) {
    if (input.pressed('view')) { game.camMode = game.camMode === 'fpv' ? 'chase' : 'fpv'; settings.cam = game.camMode; saveSettings(); }
    if (input.pressed('heat')) setHeat(!game.heatOn);
    if (input.pressed('mode') && game.bot.type === 'quad') {
      const i = FLIGHT_MODES.findIndex((m) => m.id === game.flightMode);
      const m = FLIGHT_MODES[(i + 1) % FLIGHT_MODES.length];
      game.flightMode = m.id; settings.flightMode = m.id; saveSettings();
      if (game.bot.loco.thr !== undefined) game.bot.loco.thr = Math.max(0, Math.abs(game.bot.loco.thrust) / game.bot.P.loco.thrust);
      hud.toast(`${m.name.toUpperCase()} — ${m.desc}`, 1800);
    }
    const w = input.takeWheel();
    if (w) game.gimbal = clamp(game.gimbal - w * 0.0006, -80 * DEG, 40 * DEG);
    // On a pad the sub uses D-pad up/down to rise and dive (input.axes), so they don't tilt the camera there.
    const subPad = game.bot.type === 'sub' && input.device === 'pad';
    if (input.held('tiltUp') && !subPad) game.gimbal = clamp(game.gimbal + 0.02, -80 * DEG, 40 * DEG);
    if (input.held('tiltDown') && !subPad) game.gimbal = clamp(game.gimbal - 0.02, -80 * DEG, 40 * DEG);
  } else {
    if (input.pressed('view')) game.thirdPerson = !game.thirdPerson;
    if (input.pressed('sentry')) toggleSentry();
    const w = input.takeWheel();
    if (w && game.human) { { const W = game.human.weapons; game.human.weapon = W[(W.indexOf(game.human.weapon) + (w > 0 ? 1 : W.length - 1)) % W.length]; } game.human.swapT = 0.35; game.human.reloading = 0; game.human.showWeapon(); }
  }
}

// ---------- camera ----------
const chaseCfg = { quad: [3, 1.0], wing: [5, 1.3], wheels: [3.2, 1.2], boat: [4.2, 1.6] };
const camFilter = (c) => { const o = game.ownerOf(c); return !o || (o.type !== 'enemy' && o.type !== 'debris' && o.type !== 'prop' && o.type !== 'bot' && o.type !== 'human'); };
function updateCamera(dt) {
  const bot = game.bot, h = game.human;
  if (bot) bot.mesh.group.visible = true;
  if (game.controlMode === 'drone' && bot) {
    const s = bot.P.frame.scale;
    if (game.camMode === 'fpv') {
      bot.mesh.camMount.getWorldPosition(camera.position);
      camera.quaternion.copy(bot.view.q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), game.gimbal));
      bot.mesh.group.visible = false;
      return;
    }
    const [dist, height] = chaseCfg[bot.type] || [bot.mesh.halfOffsetZ ? 4 : 3, 1.2];
    const at = bot.view.p, fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(bot.view.q); fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const target = at.clone().addScaledVector(UP, 0.35 * s);
    let desired = at.clone().addScaledVector(fwd, -dist * s).addScaledVector(UP, height * s);
    const toCam = desired.clone().sub(target);
    const len = toCam.length();
    const hit = raycast(target, toCam.normalize(), len, { excludeBody: bot.body, filter: camFilter });
    if (hit) desired = target.clone().addScaledVector(toCam, Math.max(0.3, hit.distance - 0.25));
    if (!game.chase || game.chase.distanceTo(desired) > 30) game.chase = desired.clone();
    else game.chase.lerp(desired, 1 - Math.exp(-8 * dt));
    camera.position.copy(game.chase);
    camera.lookAt(target.addScaledVector(fwd, 2).addScaledVector(UP, Math.tan(game.gimbal) * 2));
    return;
  }
  if (!h) return;
  if (!h.alive) {
    camera.position.lerp(h.pos.clone().add(new THREE.Vector3(3, 4, 3)), 1 - Math.exp(-2 * dt));
    camera.lookAt(h.pos);
    return;
  }
  // In a vehicle: chase camera orbiting the car with mouse/stick look.
  if (h.vehicle) {
    const v = h.vehicle;
    if (Math.abs(camera.fov - 75) > 0.1) { camera.fov = 75; camera.updateProjectionMatrix(); }
    const target = v.pos.clone().add(new THREE.Vector3(0, v.kind === 'car' ? 1.4 : 1.2, 0));
    const look = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(h.pitch, h.yaw, 0, 'YXZ'));
    const dist = v.kind === 'car' ? 6.5 : 4.2;
    const dir = look.clone().negate();
    const hit = raycast(target, dir, dist, { excludeBody: v.body, filter: camFilter });
    camera.position.copy(target).addScaledVector(dir, hit ? Math.max(0.6, hit.distance - 0.3) : dist);
    camera.lookAt(target.clone().addScaledVector(look, 4));
    return;
  }
  // One camera, two anchors (camRig.js): the view toggle eases between the eye and the shoulder.
  const rig = game.camRig ||= freshRig(game.thirdPerson);
  const t = stepBlend(rig, game.thirdPerson, dt);
  // Bodycam: render wider than the lens shows (100 deg vertical) so the equidistant fisheye in
  // the feed shader has real peripheral image to bend, instead of stretching the edges.
  const fov = blendFov(t, h.ads || 0, !!settings.bodycam, h.weapon === 'hack');
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov = fov; camera.updateProjectionMatrix(); }
  h.applyCamera(camera);
  if (h.vmGroup) h.vmGroup.position.y = -vmDrop(t); // the gun sinks out of view on the way to the shoulder
  if (settings.bodycam && t < 1) {
    // Chest rig: the camera is strapped to a torso, not bolted to the eyes. It lags the look,
    // overshoots on stops, dips at every footfall and rolls foot to foot. This motion, more
    // than the grade, is what reads as "bodycam". ADS steadies it toward the eye.
    const chest = game._rig ||= { yaw: h.yaw, pitch: h.pitch, vy: 0, vp: 0 };
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const stiff = 55, damp = 9; // underdamped: overshoot is the point
    chest.vy += (wrap(h.yaw - chest.yaw) * stiff - chest.vy * damp) * dt;
    chest.vp += ((h.pitch - chest.pitch) * stiff - chest.vp * damp) * dt;
    chest.yaw += chest.vy * dt;
    chest.pitch += chest.vp * dt;
    const k = (1 - h.ads * 0.85) * (h.weapon === 'hack' ? 0.3 : 1) * (1 - t);
    const sp = Math.hypot(h.vel.x, h.vel.z);
    const moving = h.grounded ? Math.min(1, sp / 4.6) : 0;
    const step = h.headBob || 0;
    const dip = -Math.abs(Math.sin(step)) * 0.045 * moving * (h.sprinting ? 1.5 : 1);
    const roll = Math.sin(step) * 0.038 * moving * (h.sprinting ? 1.4 : 1);
    const sway = Math.sin(step) * 0.03 * moving;
    const breathe = Math.sin(performance.now() / 1000 * 1.4) * 0.004 * (1 - moving);
    camera.position.y += (dip + breathe) * k;
    camera.position.x += Math.cos(h.yaw) * sway * k;
    camera.position.z += -Math.sin(h.yaw) * sway * k;
    const off = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      wrap(chest.pitch - h.pitch) * 0.55 * k,
      wrap(chest.yaw - h.yaw) * 0.55 * k,
      roll * k, 'YXZ'));
    camera.quaternion.multiply(off);
  }
  // Over the shoulder: low and close, the Falconer off to one side; aiming pulls in tight.
  // Leaning swaps shoulders so you can peek either side of cover.
  if (h.lean > 0.3) game.shoulder = 1; else if (h.lean < -0.3) game.shoulder = -1;
  game.shoulderK = (game.shoulderK ?? game.shoulder) + (game.shoulder - (game.shoulderK ?? game.shoulder)) * Math.min(1, dt * 8);
  if (t <= 0) { rig.arm = -1; return; }
  // Spring arm: a sphere cast from the eye; squeezes at once, grows back gently. The blend
  // slides along the arm, so the camera can never pass through what the probe found.
  const eye = h.eye, f = h.forward, off = rig._off ||= { x: 0, y: 0, z: 0 };
  const len = otsOffset(f.x, f.y, f.z, h.yaw, clamp(h.ads || 0, 0, 1), game.shoulderK, off);
  const dir = rig._dir ||= new THREE.Vector3();
  dir.set(off.x / len, off.y / len, off.z / len);
  const arm = stepArm(rig, len, sphereCast(eye, dir, CAM_RIG.PROBE_R, len, { excludeBody: h.body, filter: camFilter }), dt);
  camera.position.copy(eye).addScaledVector(dir, arm * t);
}

const hudVars = { x: '', y: '', o: '' };
function hudStatic(n, analog) {
  let x = 0, y = 0, o = 1;
  if (n > 0.01) {
    if (analog) {
      if (Math.random() < 0.25 + n * 0.6) { x = (Math.random() - 0.5) * 34 * n; y = (Math.random() - 0.5) * 8 * n; }
      o = 1 - n * (0.3 + Math.random() * 0.55);
      if (Math.random() < n * n * 0.5) o = 0.05; // drop-out
    } else if (Math.random() < n * 0.15) { x = (Math.random() - 0.5) * 20 * n; o = Math.random() < n * 0.5 ? 0 : 1; }
  }
  const b = document.body.style, vx = `${x.toFixed(1)}px`, vy = `${y.toFixed(1)}px`, vo = o.toFixed(2);
  if (vx !== hudVars.x) b.setProperty('--hjx', hudVars.x = vx);
  if (vy !== hudVars.y) b.setProperty('--hjy', hudVars.y = vy);
  if (vo !== hudVars.o) b.setProperty('--hop', hudVars.o = vo);
}

function updateFeed(now) {
  const u = feed.u, bot = game.bot, h = game.human;
  game.diegetic = (settings.hudStyle || 'field') === 'diegetic';
  game.fieldHud = (settings.hudStyle || 'field') === 'field';
  document.body.classList.toggle('diegetic', game.diegetic);
  document.body.classList.toggle('field', game.fieldHud);
  const bodycam = !!settings.bodycam && game.controlMode !== 'drone' && isFirstPerson(game.camRig?.t ?? (game.thirdPerson ? 1 : 0)); // over the shoulder is no head camera
  feed.setSamples(COARSE ? 0 : bodycam ? 2 : 4);
  u.bodycam.value = bodycam ? 1 : 0;
  u.night.value = game.missionCfg?.time === 'night' ? 1 : 0; // meter protects the torch spot at night
  u.dof.value = settings.blur === true ? 1 : 0; // distance blur: far machines are hard to read
  u.camDamage.value = game.controlMode === 'drone' && bot ? 1 - bot.parts.camera / 100 : 0;
  document.body.classList.toggle('bodycam', bodycam);
  const ts = $('#bodycam-ts');
  ts.hidden = !bodycam;
  if (bodycam && Math.floor(now / 1000) !== game._tsSec) {
    game._tsSec = Math.floor(now / 1000);
    const d = new Date();
    ts.textContent = `● REC  CAM 0${(game.pilotName.length % 7) + 1} · ${game.pilotName.toUpperCase()}\n${d.toISOString().slice(0, 10)} ${d.toTimeString().slice(0, 8)}`;
  }
  const drone = game.controlMode === 'drone' && bot;
  const fpv = drone && game.camMode === 'fpv';
  const cam = bot?.P.camera;
  const ratio = drone ? bot.signalRatio : 0;
  const lost = drone && bot.lost && bot.alive;
  u.analog.value = fpv && cam.analog ? 1 : 0; // analog static is always on (Dec 17 canon)
  let st = 0.05 + (game.upg.has('fovea') ? 0.45 : 0.9) * smooth(0.55, 1, ratio); // Foveated Feed: half the weak-signal static
  document.body.classList.toggle('fovea', !!(drone && fpv && game.upg.has('fovea')));
  if (drone && bot.energy < bot.stats.energy * 0.1) st += 0.12;
  if (drone) st += bot.flash * 0.35 + (bot.empT > 0 ? 0.6 : 0) + (1 - bot.parts.camera / 100) * 0.4;
  if (drone && game.intrusion) st += 0.25 + 0.4 * (1 - game.intrusion.t / game.intrusion.max);
  if (drone && bot.throttleT > 0) st += 0.55;
  if (drone && (bot.hijackT > 0 || bot.hopT > 0)) st += bot.hopT > 0 ? 0.8 : 0.35;
  u.staticAmt.value = lost ? 0.93 : clamp(st, 0, 0.95);
  u.pixelate.value = fpv && !cam.analog ? smooth(0.7, 1, ratio) * 0.5 + (bot.empT > 0 ? 0.4 : 0) : 0;
  feed.frozen = !!(fpv && !cam.analog && lost);
  // The OSD rides on the same analog signal: as static rises it jitters, rolls and drops out.
  // Digital feeds stutter instead (the overlay holds still, then jumps).
  let hn = 0;
  if (fpv) hn = cam.analog ? clamp((u.staticAmt.value - 0.1) / 0.8, 0, 1) : u.pixelate.value * 1.4 + (lost ? 1 : 0);
  hudStatic(hn, cam?.analog);
  u.thermal.value = game.heatOn && drone ? 1 : 0;
  u.blackHot.value = game.blackHot ? 1 : 0;
  const wl = game.world ? game.world.waterLevelAt(camera.position.x, camera.position.z) : -Infinity;
  u.underwater.value = camera.position.y < wl && !(fpv && cam.sonar) ? 1 : 0;
  setUnderwater(camera.position.y < wl);
  u.damage.value = drone ? bot.flash : h ? h.flash : 0;
  // Diegetic health: vision greys out, narrows and pulses as the operator weakens.
  u.hurt.value = !drone && h?.alive && game.diegetic ? clamp((60 - h.hp) / 50, 0, 1) : 0;
  u.redVision.value = !drone && h?.alive && h.machine && game.redVision ? 1 : 0;
  u.mvDither.value = 0; // the chunky dither lives in the turned-machine POV window only (renderHackCam)
  if (game._ringsWorld !== game.world || game._ringsVis !== !!drone) {
    game._ringsWorld = game.world; game._ringsVis = !!drone;
    for (const r of game.world?.rings || []) if (r.mesh) r.mesh.visible = !!drone;
  }
  u.pxSize.value = Math.max(2, Math.round(innerHeight / 260));
  u.grade.value = !drone || !fpv ? (settings.grade ?? 0) : 0;
  if (u.grade.value > 3.5) {
    // Sunbaked grade: the camera frame for its depth haze, and the haze tinted by the time of day.
    camera.updateMatrixWorld();
    u.camRot.value.setFromMatrix4(camera.matrixWorld);
    u.camPos.value.copy(camera.position);
    const ty = Math.tan((camera.fov * Math.PI) / 360);
    u.tanHalf.value.set(ty * camera.aspect, ty);
    const tc = game.world?.timeCfg;
    if (tc && tc !== feed._tc) {
      feed._tc = tc;
      if (tc.pos) u.sunDir.value.set(...tc.pos).normalize();
      u.hazeCol.value.set(tc.sky?.horizon || tc.fog);
      u.sunCol.value.set(tc.sky?.glow || tc.sunColor);
      u.hazeDen.value = tc.sky ? 0.0016 : game.world?.time === 'night' ? 0 : 0.0008;
    }
  }
  feed.vignette = !!drone;
}

function renderDroneCam(dt) {
  const el = $('#dronecam');
  const bot = game.bot, h = game.human;
  const show = perf().pip && game.running && game.controlMode !== 'drone' && h?.alive && bot?.alive && !bot.deadBattery && !game.paused;
  if (el.hidden === !!show) el.hidden = !show;
  if (!show) return;
  const r = cachedRect(el);
  if (r.width < 10) return;
  // Signal: static grows toward the edge of radio range; past it, the picture is gone.
  const lost = bot.lost;
  const noise = (lost ? 1 : Math.max(0, Math.min(1, (bot.signalRatio - 0.55) / 0.45))) * (game.upg.has('fovea') && !lost ? 0.5 : 1);
  el.style.setProperty('--noise', (bot.P.camera.analog ? noise : noise * 0.4).toFixed(2));
  el.classList.toggle('lost', lost);
  const label = `SPARROW CAM · ${Math.round(bot.pos.distanceTo(h.pos))} m · BAT ${Math.round((bot.energy / bot.stats.energy) * 100)}%`;
  if (el.firstChild.textContent !== label) el.firstChild.textContent = label;
  if ((droneCam.t -= dt) <= 0 && !lost) {
    droneCam.t = 1 / 15;
    const c = droneCam.cam;
    bot.mesh.camMount.getWorldPosition(c.position);
    c.quaternion.copy(bot.view.q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), game.gimbal || 0));
    c.fov = bot.P.camera.fov; c.aspect = r.width / r.height; c.updateProjectionMatrix();
    const vis = bot.mesh.group.visible, vm = h.vmGroup.visible;
    bot.mesh.group.visible = false; h.vmGroup.visible = false;
    renderer.setRenderTarget(droneCam.rt);
    renderer.render(scene, c);
    renderer.setRenderTarget(null);
    bot.mesh.group.visible = vis; h.vmGroup.visible = vm;
  }
  renderer.setScissorTest(true);
  renderer.setViewport(r.left, innerHeight - r.bottom, r.width, r.height);
  renderer.setScissor(r.left, innerHeight - r.bottom, r.width, r.height);
  renderer.render(droneCam.quadScene, droneCam.quadCam);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, innerWidth, innerHeight);
}

function renderHackCam(dt) {
  const el = $('#hackcam');
  const hc = game.hackCam, e = hc?.e, h = game.human;
  // The window lasts only while the machine fights for the hacker: IFF timer, alive, and (host) still turned.
  const turned = !!e && e.alive && performance.now() < hc.until && (!(game.net && !game.net.isHost) ? (e.hackedT ?? 1) > 0 : true);
  if (hc && !turned) { game.hackCam = null; if (e) hud.toast(e.alive ? 'Turned machine slipped its leash — POV lost' : 'Turned machine destroyed — POV lost', 1600); }
  const show = turned && game.running && h?.alive && game.controlMode !== 'drone' && !game.paused;
  if (el.hidden === !!show) el.hidden = !show;
  if (!show) return;
  const r = cachedRect(el);
  if (r.width < 10) return;
  const label = `TURNED · ${e.T.name.toUpperCase()} · ${Math.round(e.position.distanceTo(h.pos))} m · IFF ${Math.max(0, Math.ceil((hc.until - performance.now()) / 1000))}s`;
  if (el.firstChild.textContent !== label) el.firstChild.textContent = label;
  if ((hackCam.t -= dt) <= 0) {
    hackCam.t = 1 / 12;
    const c = hackCam.cam;
    c.position.copy(e.eye).addScaledVector(e.forward, 0.45);
    c.lookAt(c.position.clone().add(e.forward));
    c.aspect = r.width / r.height; c.updateProjectionMatrix();
    const m = e.mesh || e.model?.root, mv = m?.visible;
    if (m) m.visible = false;
    renderer.setRenderTarget(hackCam.rt);
    renderer.render(scene, c);
    renderer.setRenderTarget(null);
    if (m) m.visible = mv;
  }
  hackCam.mat.uniforms.dither.value = settings.mvDither !== false ? 1 : 0;
  renderer.setScissorTest(true);
  renderer.setViewport(r.left, innerHeight - r.bottom, r.width, r.height);
  renderer.setScissor(r.left, innerHeight - r.bottom, r.width, r.height);
  renderer.render(hackCam.quadScene, droneCam.quadCam);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, innerWidth, innerHeight);
}

// Slate raised (Fire held) on a networked machine: tap its own camera and show the feed over the radar.
// Rendered small and slow (12 fps) into a render target, read back into the slate's <canvas>.
const slateFeed = { t: 0, cam: new THREE.PerspectiveCamera(62, 192 / 120, 0.1, 400), rt: Object.assign(new THREE.WebGLRenderTarget(192, 120), {}), buf: new Uint8Array(192 * 120 * 4), img: null };
function renderSlateFeed(dt) {
  slateFeed.rt.texture.colorSpace = THREE.SRGBColorSpace;
  const deck = game.deck, h = game.human, F = deck?.feed;
  if (!F) return;
  const e = deck.s?.e || deck.aimE;
  const show = !!e && e.alive && !!e.hackOutline && h?.alive && h.weapon === 'hack' && h.ads > 0.6 && game.controlMode !== 'drone' && !game.paused;
  if (F.box.hidden === show) F.box.hidden = !show;
  if (!show) return;
  if ((slateFeed.t -= dt) > 0) return;
  slateFeed.t = 1 / 12;
  const c = slateFeed.cam;
  c.position.copy(e.eye).addScaledVector(e.forward, e.T.kind === 'flyer' ? 1.4 : 0.45);
  c.lookAt(c.position.clone().add(e.forward).add(new THREE.Vector3(0, e.T.kind === 'flyer' ? -0.35 : -0.05, 0)));
  const m = e.mesh, mv = m?.visible, vm = h.vmGroup.visible;
  if (m) m.visible = false;
  h.vmGroup.visible = false;
  renderer.setRenderTarget(slateFeed.rt);
  renderer.render(scene, c);
  renderer.readRenderTargetPixels(slateFeed.rt, 0, 0, 192, 120, slateFeed.buf);
  renderer.setRenderTarget(null);
  if (m) m.visible = mv;
  h.vmGroup.visible = vm;
  const ctx = F.cv.getContext('2d'), img = slateFeed.img ||= ctx.createImageData(192, 120), b = slateFeed.buf;
  for (let y = 0; y < 120; y++) img.data.set(b.subarray((119 - y) * 768, (120 - y) * 768), y * 768); // GL rows are bottom-up
  ctx.putImageData(img, 0, 0);
  const d = Math.round(e.position.distanceTo(h.pos));
  F.lab.textContent = `CAM ${String(e.id).padStart(3, '0')} · ${e.T.name.toUpperCase()} · ${deck.s?.e === e ? 'LOCKED' : 'TAPPED'} · ${d} m · REC ●`;
}

// PiP scene render throttled to 15 Hz into a small target (like the drone/hack cams),
// blitted into its frame every frame. It used to re-render the whole scene per frame.
const pipRt = new THREE.WebGLRenderTarget(384, 288);
const pipQuadScene = new THREE.Scene();
pipQuadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: pipRt.texture })));
let pipT = 0;
function renderPip(dt) {
  const bot = game.bot;
  const frameEl = $('#pip-frame');
  const toolCam = bot?.mesh.tools.find((t) => t.cam);
  if (!bot || (!bot.mesh.pipMount && !toolCam) || frameEl.hidden) return;
  const r = cachedRect(frameEl);
  if ((pipT -= dt) <= 0) {
    pipT = 1 / 15;
    if (toolCam) {
      // Tool-mounted FPV camera.
      toolCam.cam.getWorldPosition(pipCam.position);
      toolCam.cam.getWorldQuaternion(pipCam.quaternion);
      frameEl.firstChild.textContent = `${toolCam.tool.name.toUpperCase()} CAM`;
    } else {
      bot.mesh.pipMount.getWorldPosition(pipCam.position);
      const fwd = bot.forward; fwd.y = 0; fwd.normalize();
      pipCam.up.copy(fwd);
      pipCam.lookAt(pipCam.position.x, pipCam.position.y - 1, pipCam.position.z);
      frameEl.firstChild.textContent = 'UNDERCARRIAGE';
    }
    pipCam.aspect = r.width / r.height;
    pipCam.updateProjectionMatrix();
    const wasVis = bot.mesh.group.visible;
    bot.mesh.group.visible = false;
    renderer.setRenderTarget(pipRt);
    renderer.render(scene, pipCam);
    renderer.setRenderTarget(null);
    bot.mesh.group.visible = wasVis;
  }
  renderer.setScissorTest(true);
  renderer.setViewport(r.left, innerHeight - r.bottom, r.width, r.height);
  renderer.setScissor(r.left, innerHeight - r.bottom, r.width, r.height);
  renderer.render(pipQuadScene, droneCam.quadCam);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, innerWidth, innerHeight);
}

// ---------- start / stop ----------
async function startGame() {
  if (game.running) return;
  initAudio();
  readMenu();
  const test = game._testBuilding || null; game._testBuilding = null; game.testing = !!test;
  const rep = test ? null : game._repro || null; game._repro = null; game.repro = rep; // a repro link: a real writ, off the record
  if (test) game.side = 'human'; // the menu's side comes back with the next readMenu
  if (rep) { game.side = rep.side; game._resume = null; game._coldOpenNext = false; }
  const mode = test || rep || game._resume ? 'solo' : settings.mp || 'solo';
  const btn = $('#btn-play');
  btn.disabled = true;
  loading('Starting…');
  try {
    let worldConfig = { kind: 'arena' };
    let missionCfg = null;
    createWorld(); // physics first, so remote players arriving early have somewhere to live
    game.enemyCfg = enemyConfig();
    if (mode !== 'solo') {
      const t = await createTransport(settings.netKind || 'peerjs', { url: settings.wsUrl });
      if (mode === 'host') {
        loading('Opening room…');
        await t.host(randomRoomCode());
      } else {
        const code = ($('#room-code').value || '').trim().toUpperCase();
        if (!code) throw new Error('Enter a room code to join.');
        loading(`Joining ${code}…`);
        await t.join(code);
      }
      game.net = new Session(game, t);
      game.selfId = t.selfId;
      if (mode === 'join') {
        const welcome = new Promise((res, rej) => { game._welcome = res; setTimeout(() => rej(new Error('Host did not answer.')), 12000); });
        game.net.announce();
        const w = await welcome;
        worldConfig = w.world || worldConfig;
        missionCfg = w.mission;
        if (w.enemyCfg) game.enemyCfg = w.enemyCfg;
        game.friendlyFire = !!w.ff;
        for (const [id, s] of w.scores || []) game.scores.set(id, s);
        game._wrecks = w.wrecks; game._power = w.power;
      } else game.friendlyFire = $('#ff').checked;
    } else game.selfId = 'local';

    loading('Building world…');
    if (!game.net || game.net.isHost) {
      game.mode = settings.mode || 'skirmish';
      worldConfig = settings.world === 'google'
        ? { kind: 'google', seed: Math.floor(Math.random() * 1e9), lat: settings.glat ?? PLACES[0].lat, lng: settings.glng ?? PLACES[0].lng, place: settings.gplace || '', mapIndex: 0, mode: game.mode }
        : { kind: 'arena', seed: benchSeed() ?? Math.floor(Math.random() * 1e9), size: normalizeWardSize(settings.citySize), span: snapSpan(settings.citySpan), layout: settings.cityLayout || 'angled', vegetation: (settings.veg ?? 60) / 100, interiors: INTERIORS, mapIndex: 0, mode: game.mode };
    } else game.mode = worldConfig.mode || 'skirmish';
    const resume = mode === 'solo' && game.side !== 'machine' ? game._resume : null; game._resume = null;
    game.money = 0;
    game.stats = { kills: 0, operatorDowns: 0, dronesLost: 0, start: performance.now(), damage: 0, ff: 0, style: 0, droneTime: 0, mercKills: 0 };
    game.bb = { seen: 0, traced: 0, intrusions: 0, hijacks: 0, lost: 0, drops: 0, trace: 0 };
    game.road = null; game.nextSize = null;
    game.route = !game.net || game.net.isHost ? makeRoute(Math.floor(Math.random() * 2 ** 31), { standing: getStanding(), startSize: settings.citySize, wards: RUN_WARDS }) : null;
    if (resume) {
      game.route = isValidRoute(resume.route) ? resume.route : null;
      game.mode = resume.mode || game.mode;
      worldConfig = { kind: 'arena', seed: Math.floor(Math.random() * 1e9), size: normalizeWardSize(resume.size), span: snapSpan(settings.citySpan), layout: settings.cityLayout || 'angled', vegetation: (settings.veg ?? 60) / 100, interiors: INTERIORS, mapIndex: resume.ward, mode: game.mode };
      game.money = resume.money || 0;
      Object.assign(game.stats, resume.stats || {}, { start: performance.now() - (resume.stats?.start || 0) });
      Object.assign(game.bb, resume.bb || {});
      game.road = roadById(resume.road);
    } else if (test) {
      game.route = null; game.mode = 'skirmish';
      worldConfig = { kind: 'arena', ...TEST_WARD, seed: test.seed, showcase: test.prefab, vegetation: (settings.veg ?? 60) / 100, interiors: INTERIORS, mapIndex: 0, mode: game.mode };
    } else if (rep) {
      game.route = null; game.mode = rep.mode; game.road = roadById(rep.road);
      const w = rep.ward;
      worldConfig = { kind: 'arena', seed: w.seed, size: w.size, span: snapSpan(w.span), layout: w.layout, vegetation: w.veg, interiors: INTERIORS, entry: w.entry, mapIndex: w.index, mode: game.mode };
    } else if (mode === 'solo') clearRun(true); // a fresh run replaces the old save (its pack goes to the stash)
    game.runOver = false;
    game.pack = game.side === 'machine' || test || rep ? {} : resume ? cleanPack(resume.pack) : takeOutbound(); game.packReady = true;
    if (!test) applyCounterHexes(false);
    await buildZone(worldConfig);
    for (const i of game._wrecks || []) game.wreckBuilding(i, true); // late join: buildings already down
    game._wrecks = null;
    if (game._power) game.power?.restore(game._power);
    game._power = null;
    const isAuthority = !game.net || game.net.isHost;
    game.scores.set(game.selfId, { name: game.pilotName, kills: game.scores.get(game.selfId)?.kills || 0 });
    game.firstRun = false; game.guide?.dispose(); game.guide = null; // forcedMission sets it on the very first run
    if (rep) missionCfg = { ...rep.writ, mods: rep.writ.mods.filter((k) => Object.hasOwn(MODIFIERS, k)) };
    else if (isAuthority && !test) {
      const forced = forcedMission();
      missionCfg = generateMission(benchSeed() != null ? benchSeed() * 7 + 1 : Math.floor(Math.random() * 1e9), forced);
    }
    if (test) startBuildingTest(test.prefab);
    else {
      if (rep) { game.runlog.run = null; game.runlog.ward = null; } else game.runlog.begin(game, resume?.runId);
      game.startMission(missionCfg);
      if (rep) placeRepro(rep);
    }
    loading('Warming the forge-shaders…');
    await warmShaders(); // the mission's own props compile behind the loading screen too
    if (game.net?.isHost) game.net.announce();
    hud.scores(game);
    game.running = true; syncContinue();
    game.paused = false;
    input.enabled = true;
    $('#menu').hidden = true;
    $('#hud').hidden = false;
    $('#btn-resume').hidden = false;
    $('#btn-leave').hidden = false;
    $('#btn-play').hidden = true;
    if (game.net) { $('#room-info').innerHTML = `Room code: <b>${game.net.code}</b>`; $('#ms-room').textContent = ` · Room ${game.net.code}`; }
    if (game.net?.isHost) setTimeout(() => hud.toast(`Room ${game.net.code} — share this code`, 4000), 9500);
    msg('');
  } catch (err) {
    console.error(err);
    msg(err.message || String(err), true);
    teardownZone();
    game.net?.close(); game.net = null;
  } finally {
    btn.disabled = false;
    loading(null);
  }
}

// ---------- testing a building (src/game/testBuilding.js) ----------
// Stands in for startMission: a time of day and fog, but no writ.
function startBuildingTest(prefab) {
  const tod = settings.timeOfDay || 'day', time = tod === 'random' ? 'day' : tod;
  game.missionCfg = { type: null, time, dark: settings.nightDark || 'dark', mods: [] };
  game.world.setTime?.(time, game.missionCfg.dark);
  game.world.setFog?.(settings.fogOn !== false, settings.fogMult || 1);
  game.rangeScale = 1; game.stats.start = performance.now();
  if (game.human) game.human.flashlight = time === 'night';
  setTimeout(() => { if (game.testing && game.running) hud.toast(`Testing "${prefab.name}" · ${prefab.floors} floor${prefab.floors > 1 ? 's' : ''} · ${prefab.w.toFixed(1)} × ${prefab.d.toFixed(1)} × ${prefab.h.toFixed(1)} m`, 5000); }, 800);
}
async function testBuilding(json) {
  try {
    const prefab = readBuilding(json);
    if (game.running) { if (!game.testing) throw new Error('Leave the current run first, then test the building.'); leaveGame(); }
    game._testBuilding = { prefab, seed: findTestWard(prefab).seed };
  } catch (err) { msg(err.message || String(err), true); hud.toast(err.message || String(err), 4000); return; }
  await startGame();
}
game.testBuilding = testBuilding;

// ---------- repro links (src/core/repro.js) ----------
// ?repro=…, or a photo dropped on the page: the ward the photo was taken in, with the same writ, standing
// where it was taken. Off the record like a building test: no save, stash, standing or run log. The
// machines start from their posts, and the Sparrow is the one in this player's own kit.
const REPRO_TIMES = ['day', 'golden', 'dusk', 'night', 'fog'];
async function startRepro(r) {
  try {
    if (!r) throw new Error('This photo has no ward to go back to.');
    if (!Object.hasOwn(MISSION_TYPES, r.writ.type) || !REPRO_TIMES.includes(r.writ.time)) throw new Error('That link needs a newer version of the game.');
    if (game.running) { if (!game.testing && !game.repro) throw new Error('Leave the current run first, then open the photo.'); leaveGame(); }
    game._repro = r;
  } catch (err) { msg(err.message || String(err), true); hud.toast(err.message || String(err), 4000); return; }
  await startGame();
}
async function openPhoto(file) {
  let b = null;
  try { b = JSON.parse(readTextChunks(new Uint8Array(await file.arrayBuffer()))[BUNDLE_KEY]); } catch { /* not one of ours */ }
  return startRepro(reproOf(b));
}
function placeRepro(r) {
  const h = game.human, B = (game.world.bounds || 400) + 50;
  const put = ([x, y, z]) => { const v = new THREE.Vector3(clamp(x, -B, B), 0, clamp(z, -B, B)); return v.setY(clamp(y, game.world.groundAt(v.x, v.z) - 60, 600)); };
  h.pos.copy(put(r.at.pos)); h.vel?.set(0, 0, 0); h.yaw = r.at.yaw; h.pitch = r.at.pitch;
  h.body.setTranslation({ x: h.pos.x, y: h.pos.y + (h.S?.center ?? 0.9) + 0.02, z: h.pos.z }, true);
  game.camMode = r.cam; game.thirdPerson = r.third;
  if (r.bird) {
    game._aloftShown = true; game.controlMode = 'drone'; // straight to the feed, no goggles wipe
    launchDrone();
    if (game.bot) {
      game.bot.pos.copy(put(r.bird.pos)); game.bot.body.setTranslation(game.bot.pos, true); game.bot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      game.bot.body.setRotation(new THREE.Quaternion().setFromAxisAngle(UP, r.bird.yaw), true);
      if (game.bot.loco.yaw !== undefined) game.bot.loco.yaw = r.bird.yaw;
      game.gimbal = r.bird.gimbal;
    }
    setControl(game.bot ? r.control : 'human'); game.gogglesOn = game.controlMode === 'drone';
  }
  const here = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
  setTimeout(() => { if (game.repro === r && game.running) hud.toast(`Ward ${r.ward.index + 1} · seed ${r.ward.seed} · opened from a photo${r.from.version && r.from.version !== here ? ` taken on v${r.from.version}: the ward may differ` : ''}`, 5000); }, 4200);
}
game.startRepro = startRepro;
// Pause menu: a link to this ward and spot, for a bug report or a friend.
async function copyRepro() {
  const link = reproLink(debugBundle(), location.origin + location.pathname), sub = $('#btn-repro small');
  let text = 'This ward has no link';
  if (link) { try { await navigator.clipboard.writeText(link); text = 'Copied'; } catch { window.prompt('Copy this link', link); text = ''; } }
  if (!text) return link;
  const was = sub.dataset.was ||= sub.textContent; sub.textContent = text;
  clearTimeout(game._reproT); game._reproT = setTimeout(() => { sub.textContent = was; }, 2500);
  return link;
}

function leaveGame() {
  game.runlog.end(game, 'left');
  if (game.repro) { game.camMode = settings.cam || 'fpv'; game.thirdPerson = settings.shoulderCam !== false; }
  game.running = false; game.testing = false; game.repro = null; setTimeout(syncContinue, 0);
  clips.stop();
  teardownZone();
  game.hangar = null;
  game.net?.close(); game.net = null;
  game.scores.clear();
  game.playerStats.clear();
  game.intro = null;
  game._coldOpenNext = false; game.coldOpen = null; $('#coldopen').hidden = true;
  $('#scoreboard').hidden = true;
  $('#prompt').hidden = true;
  silenceMotor();
  document.exitPointerLock?.();
  $('#hud').hidden = true;
  $('#dead').hidden = true;
  $('#mission-end').hidden = true;
  $('#menu').hidden = false;
  $('#btn-resume').hidden = true;
  $('#btn-leave').hidden = true;
  $('#btn-play').hidden = false;
  $('#room-info').textContent = '';
  $('#ms-room').textContent = '';
  menuUI?.home({ focus: false });
  syncMenu();
}

function openMenu() {
  if (!game.running) return;
  game.paused = true;
  input.enabled = false;
  document.exitPointerLock?.();
  menuUI?.home({ focus: false });
  $('#menu').hidden = false;
  silenceMotor();
}
function resume() {
  if (!game.running) return;
  readMenu();
  $('#menu').hidden = true;
  game.paused = false;
  input.enabled = $('#mission-end').hidden;
  last = performance.now();
}

const LD_ART = ['joan', 'raptor', 'hound', 'beast', 'pilgrim', 'perch', 'ascent', 'seraph', 'ms-knight', 'ms-wheel', 'ms-roundel', 'ms-lion', 'ms-wheel', 'ms-roundel'];
let ldStop = null;
function loading(text) {
  const el = $('#loading');
  if (text && el.hidden) {
    el.querySelector('.ld-joan').dataset.art = LD_ART[(Math.random() * LD_ART.length) | 0];
    ldStop = mountSpin(el.querySelector('.ld-spin'), { cols: 44, rows: 20, cycle: 5 });
  } else if (!text && ldStop) { ldStop(); ldStop = null; }
  // Boot log: every stage with the time the one before it took (a real terminal, not decoration).
  let log = $('#ld-log');
  if (!log) { log = document.createElement('pre'); log.id = 'ld-log'; el.appendChild(log); }
  const now = performance.now();
  if (text && el.hidden) { ldLog = []; ldT = now; }
  if (ldLog.length) { const l = ldLog[ldLog.length - 1]; if (!l.done) { l.done = true; l.ms = now - ldT; } }
  ldT = now;
  if (text) ldLog.push({ text, done: false });
  log.textContent = ldLog.slice(-7).map((l) => l.done ? `[${(l.ms / 1000).toFixed(2).padStart(5, ' ')}s] OK  ${l.text}` : `[ ....  ] >>  ${l.text}`).join('\n') + (text ? `\nheap ${performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + 'MB' : '—'} · ${navigator.hardwareConcurrency || '?'} cores` : '');
  el.hidden = !text;
  if (text) $('#loading-msg').textContent = text;
}
let ldLog = [], ldT = 0;
function msg(text, err) {
  const el = $('#menu-msg');
  el.textContent = text; el.classList.toggle('err', !!err);
}

// ---------- menu ----------
function enemyConfig() {
  const types = {}, weapons = {};
  document.querySelectorAll('#enemy-types input').forEach((c) => { types[c.dataset.k] = c.checked; });
  document.querySelectorAll('#enemy-weapons input').forEach((c) => { weapons[c.dataset.k] = c.checked; });
  const count = +$('#enemy-count').value;
  const budget = machineBudget({ phone: COARSE, unlock: $('#enemy-unlock').checked, count });
  return { v2: true, count, maxCount: Math.max(100, count), budget, behavior: $('#enemy-behavior').value, difficulty: $('#enemy-difficulty').value, types, weapons, npc: { on: $('#npc-on').checked, squads: +$('#npc-squads').value } };
}

function buildEnemyChecks() {
  const saved = settings.enemy || {};
  const t = $('#enemy-types'), w = $('#enemy-weapons');
  t.innerHTML = '<h4>Machine types</h4>' + Object.entries(ENEMY_TYPES).filter(([, T]) => !T.boss)
    .map(([k, T]) => `<label class="check"><input type="checkbox" data-k="${k}" ${saved.types?.[k] === false ? '' : 'checked'}> ${T.name}</label>`).join('');
  w.innerHTML = '<h4>Machine weapons</h4>' + Object.entries(ENEMY_WEAPONS).filter(([, W]) => !W.always)
    .map(([k, W]) => `<label class="check"><input type="checkbox" data-k="${k}" ${saved.weapons?.[k] === false ? '' : 'checked'}> ${W.name}</label>`).join('');
  $('#enemy-unlock').checked = !!saved.unlock;
  $('#enemy-unlock').closest('label').hidden = COARSE; // a phone keeps to its budget
  $('#enemy-count').max = maxMachines(saved.unlock);
  // Fewer, tougher-feeling machines: the default fell from 40 to 24 once hits started to shove them. A saved 40 was the old default.
  $('#enemy-count').value = saved.count == null || (saved.count === 40 && !saved.v2) ? 24 : saved.count;
  $('#enemy-behavior').value = saved.behavior || 'patrol';
  $('#npc-on').checked = saved.npc?.on ?? true;
  $('#npc-squads').value = saved.npc?.squads ?? 2;
  $('#enemy-difficulty').value = saved.difficulty || 'veteran';
  syncCountLabel();
}
// Top of the machine-count slider: what this device's AI budget (ai/budget.js) can field.
function maxMachines(unlock) { return machineBudget({ phone: COARSE, unlock, count: 250 }).ambient; }
function syncCountLabel() {
  const n = +$('#enemy-count').value;
  $('#enemy-count-label').textContent = n > MACHINE_BUDGET.desktop.ambient ? `${n} (heavy load)` : n === 0 ? '0 (mission machines only)' : n;
}

function designs() { return loadDesigns(); }
function currentDesign() {
  const list = designs();
  return list.find((d) => d.id === settings.designId) || list[0];
}
function syncDesigns() {
  const sel = $('#design-select');
  const list = designs();
  sel.innerHTML = list.map((d) => `<option value="${d.id}">${d.builtin ? '★ ' : ''}${d.name}</option>`).join('');
  game.design = currentDesign();
  sel.value = game.design.id;
  const s = computeStats(game.design);
  const P = resolve(game.design);
  $('#design-summary').textContent = `${P.loco.name} · ${P.frame.name} frame · ${s.mass.toFixed(2)} kg · ${Math.round(s.topSpeed * 3.6)} km/h${P.tools.length ? ' · ' + P.tools.map((t) => t.name).join(', ') : ''}`;
}
function syncMenu() {
  $('#pilot').value = game.pilotName;
  syncDesigns();
  const mp = settings.mp || 'solo';
  document.querySelectorAll('#mp-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mp === mp)));
  $('#join-opts').hidden = mp !== 'join';
  $('#ff-opt').hidden = mp !== 'host';
  $('#flight-mode').value = game.flightMode;
  $('#opt-blackhot').checked = game.blackHot;
  $('#opt-shadows').checked = settings.shadows !== false;
  writePerfUI();
  $('#opt-sens').value = settings.sens || 1;
  $('#opt-invert').checked = !!settings.invert;
  $('#opt-radio').value = settings.radio || 'auto';
  $('#opt-fs').checked = settings.fullscreen ?? matchMedia('(pointer: coarse)').matches;
  $('#mission-select').value = settings.mission || 'random';
  document.querySelectorAll('#mode-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === (settings.mode || 'skirmish'))));
  $('#mode-hint').textContent = (settings.mode || 'skirmish') === 'campaign'
    ? `Campaign: a run of ${RUN_WARDS} wards. Fulfil each writ, then reach the postern before the hunt. New machine types join each ward; the Iron Margrave waits in the last.`
    : `Skirmish: a run of ${RUN_WARDS} wards with every machine type. Fulfil each writ, then reach the postern before the hunt. The Iron Margrave waits in the last.`;
  $('#city-size').value = normalizeWardSize(settings.citySize);
  writeSpanUI();
  $('#city-layout').value = settings.cityLayout || 'angled';
  $('#side').value = settings.side || 'human';
  applySide($('#side').value);
  $('#veg').value = settings.veg ?? 60; $('#veg-label').textContent = `${$('#veg').value}%`;
  $('#opt-time').value = settings.timeOfDay || (settings.nightRun ? 'night' : 'day');
  $('#opt-dark').value = settings.nightDark || 'dark';
  $('#opt-hud').value = settings.hudStyle || 'field';
  $('#opt-shoulder').checked = settings.shoulderCam !== false;
  $('#opt-flatlight').checked = !!settings.flatLight;
  $('#opt-wear').checked = settings.wear !== false;
  $('#opt-hudskin').value = settings.hudSkin || 'terminal';
  applyHudSkin();
  $('#opt-fog').checked = settings.fogOn !== false;
  $('#opt-mvdither').checked = settings.mvDither !== false;
  $('#opt-grade').value = String(settings.grade ?? 0);
  $('#opt-fogd').value = Math.round((settings.fogMult || 1) * 100); $('#fogd-label').textContent = `${$('#opt-fogd').value}%`;
  $('#opt-bodycam').checked = !!settings.bodycam;
  $('#opt-telemetry').checked = settings.telemetry !== false;
  $('#opt-artfx').checked = settings.artFx !== false;
  $('#opt-hints').checked = settings.hints !== false;
  $('#opt-intro').checked = !store.get(CO_SEEN) || !!settings.replayIntro;
  $('#opt-dof').checked = settings.blur === true;
  $('#opt-crouch').value = settings.crouchMode || 'toggle';
  $('#opt-padtouch').value = settings.padTouch || 'auto';
  $('#opt-padlayout').value = settings.padLayout || 'phone';
  $('#opt-padnav').checked = settings.padNav !== false;
  $('#opt-hudmin').checked = settings.hudMin !== false;
  $('#opt-photohud').checked = settings.photoHud === true;
  $('#opt-clips').checked = settings.clips === true; $('#opt-cliplen').value = String(settings.clipLen || 15); $('#opt-cliphud').checked = settings.clipHud === true;
  $('#opt-padscale').value = settings.padScale ?? 100; $('#padscale-label').textContent = `${$('#opt-padscale').value}%`;
  applyPadUI();
  $('#opt-adssens').value = settings.adsSens ?? 1.5; $('#adssens-label').textContent = `${Math.round($('#opt-adssens').value * 100)}%`;
  $('#opt-adsmode').value = settings.adsMode || 'hold';
  $('#opt-aimstyle').value = settings.aimStyle || 'bodycam';
  $('#net-kind').value = settings.netKind || 'peerjs';
  $('#ws-url').value = settings.wsUrl || '';
  $('#ws-url').hidden = $('#net-kind').value !== 'websocket';
}
function readMenu() {
  game.pilotName = ($('#pilot').value || 'Pilot').trim().slice(0, 16);
  settings.pilot = game.pilotName;
  game.flightMode = $('#flight-mode').value; settings.flightMode = game.flightMode;
  game.blackHot = $('#opt-blackhot').checked; settings.blackHot = game.blackHot;
  settings.shadows = $('#opt-shadows').checked;
  readPerf();
  renderer.shadowMap.enabled = settings.shadows;
  settings.sens = +$('#opt-sens').value; input.sensitivity = settings.sens;
  settings.invert = $('#opt-invert').checked; input.invertY = settings.invert;
  settings.radio = $('#opt-radio').value; input.radioProfile = settings.radio;
  settings.fullscreen = $('#opt-fs').checked;
  settings.mission = $('#mission-select').value;
  game.side = $('#side').value; settings.side = game.side;
  settings.citySize = $('#city-size').value;
  settings.citySpan = $('#city-span-on').checked ? snapSpan(+$('#city-span').value) : 0;
  settings.cityLayout = $('#city-layout').value;
  settings.veg = +$('#veg').value;
  settings.timeOfDay = $('#opt-time').value; delete settings.nightRun;
  settings.nightDark = $('#opt-dark').value;
  settings.hudStyle = $('#opt-hud').value;
  if ($('#opt-shoulder').checked !== (settings.shoulderCam !== false)) { settings.shoulderCam = $('#opt-shoulder').checked; game.thirdPerson = settings.shoulderCam; }
  settings.flatLight = $('#opt-flatlight').checked;
  settings.wear = $('#opt-wear').checked;
  settings.hudSkin = $('#opt-hudskin').value;
  applyHudSkin();
  settings.fogOn = $('#opt-fog').checked;
  settings.mvDither = $('#opt-mvdither').checked;
  settings.grade = +$('#opt-grade').value;
  settings.fogMult = +$('#opt-fogd').value / 100;
  settings.bodycam = $('#opt-bodycam').checked;
  settings.telemetry = $('#opt-telemetry').checked;
  settings.artFx = $('#opt-artfx').checked; document.body.classList.toggle('art-fx', settings.artFx);
  settings.hints = $('#opt-hints').checked;
  { const want = $('#opt-intro').checked; if (!want && !store.get(CO_SEEN)) store.set(CO_SEEN, '1'); settings.replayIntro = want && !!store.get(CO_SEEN); }
  settings.blur = $('#opt-dof').checked;
  settings.crouchMode = $('#opt-crouch').value; game.crouchMode = settings.crouchMode;
  settings.padTouch = $('#opt-padtouch').value; settings.padLayout = $('#opt-padlayout').value; settings.padNav = $('#opt-padnav').checked; settings.hudMin = $('#opt-hudmin').checked; settings.photoHud = $('#opt-photohud').checked;
  settings.clips = $('#opt-clips').checked; settings.clipLen = +$('#opt-cliplen').value || 15; settings.clipHud = $('#opt-cliphud').checked;
  settings.padScale = +$('#opt-padscale').value; $('#padscale-label').textContent = `${settings.padScale}%`;
  applyPadUI();
  settings.adsSens = +$('#opt-adssens').value; game.adsSens = settings.adsSens; $('#adssens-label').textContent = `${Math.round(settings.adsSens * 100)}%`;
  settings.adsMode = $('#opt-adsmode').value; game.adsMode = settings.adsMode;
  settings.aimStyle = $('#opt-aimstyle').value; game.aimStyle = settings.aimStyle;
  game.world?.setFog?.(settings.fogOn, settings.fogMult);
  settings.netKind = $('#net-kind').value;
  settings.wsUrl = $('#ws-url').value.trim();
  const ec = enemyConfig();
  settings.enemy = { ...ec, unlock: $('#enemy-unlock').checked };
  saveSettings();
}

$('#design-select').addEventListener('change', (e) => {
  settings.designId = e.target.value; saveSettings(); syncDesigns();
  if (game.running) game.hangar?.startRefit(game.design, !!game.atBench);
  if (game.running) game.net?.announce();
});
$('#btn-builder').addEventListener('click', async () => {
  game._menuDesign = JSON.stringify(game.design);
  $('#menu').hidden = true;
  (await ensureBuilder()).open(currentDesign(), {
    onSave: (d) => { settings.designId = d.id; saveSettings(); syncDesigns(); msg(`Saved “${d.name}”.`); },
    retrofit: game.running ? { label: game.atBench ? 'Retrofit (forge, quick)' : 'Retrofit (field, slow)', run: (d) => { settings.designId = d.id; saveSettings(); syncDesigns(); game.hangar?.startRefit(game.design, !!game.atBench); } } : null,
    onClose: () => {
      $('#menu').hidden = false;
      syncDesigns();
      if (game.running) game.net?.announce();
    },
  });
});
document.querySelectorAll('#mp-seg button').forEach((b) => b.addEventListener('click', () => {
  if (game.running) { msg('Leave the current game to change multiplayer mode.', true); return; }
  readMenu();
  settings.mp = b.dataset.mp; saveSettings(); syncMenu();
}));
$('#enemy-unlock').addEventListener('change', (e) => {
  $('#enemy-count').max = maxMachines(e.target.checked); // the browser pulls the value down with it
  syncCountLabel(); readMenu();
});
$('#enemy-count').addEventListener('input', syncCountLabel);
$('#net-kind').addEventListener('change', () => { $('#ws-url').hidden = $('#net-kind').value !== 'websocket'; readMenu(); });
['#side', '#npc-on', '#npc-squads', '#ws-url', '#pilot', '#flight-mode', '#opt-fs', '#opt-blackhot', '#opt-sens', '#opt-invert', '#opt-radio', '#mission-select', '#enemy-count', '#enemy-behavior', '#enemy-difficulty']
  .forEach((s) => $(s).addEventListener('change', readMenu));
document.querySelector('#enemy-types').addEventListener('change', readMenu);
document.querySelector('#enemy-weapons').addEventListener('change', readMenu);
document.querySelectorAll('#mode-seg button').forEach((b) => b.addEventListener('click', () => {
  if (game.running) { msg('Leave the current game to change mode.', true); return; }
  readMenu(); settings.mode = b.dataset.mode; saveSettings(); syncMenu();
}));
// Ward size: off = the mode's own size; on = every ward this edge length (400–1500 m).
function spanNow() { return $('#city-span-on').checked ? snapSpan(+$('#city-span').value) : wardSpan($('#city-size').value); }
function writeSpanUI() {
  const s = snapSpan(settings.citySpan);
  $('#city-span-on').checked = !!s;
  $('#city-span').value = String(s || wardSpan(normalizeWardSize(settings.citySize)));
  showSpan();
}
function showSpan() {
  const on = $('#city-span-on').checked;
  $('#city-span-row').classList.toggle('off', !on); $('#city-span').disabled = !on;
  if (!on) $('#city-span').value = String(wardSpan($('#city-size').value));
  $('#city-span-label').textContent = (on ? '' : 'Mode size: ') + fmtSpan(spanNow());
  refreshCostBars?.();
}
['#city-span-on', '#city-size'].forEach((q) => $(q).addEventListener('change', () => { showSpan(); settings.citySpan = $('#city-span-on').checked ? snapSpan(+$('#city-span').value) : 0; saveSettings(); }));
$('#city-span').addEventListener('input', showSpan);
$('#city-span').addEventListener('change', () => { settings.citySpan = snapSpan(+$('#city-span').value); saveSettings(); });
$('#veg').addEventListener('input', () => { $('#veg-label').textContent = `${$('#veg').value}%`; });
$('#opt-fogd').addEventListener('input', () => { $('#fogd-label').textContent = `${$('#opt-fogd').value}%`; readMenu(); });
['#city-size', '#city-layout', '#veg', '#opt-time', '#opt-dark', '#opt-hud', '#opt-shoulder', '#opt-flatlight', '#opt-wear', '#opt-hudskin', '#opt-fog', '#opt-mvdither', '#opt-grade', '#opt-bodycam', '#opt-telemetry', '#opt-artfx', '#opt-hints', '#opt-intro', '#opt-crouch', '#opt-adsmode', '#opt-aimstyle', '#opt-adssens', '#opt-padtouch', '#opt-padlayout', '#opt-padnav', '#opt-padscale', '#opt-hudmin', '#opt-photohud', '#opt-clips', '#opt-cliplen', '#opt-cliphud'].forEach((q) => $(q).addEventListener('change', readMenu));
$('#opt-padscale').addEventListener('input', readMenu);
$('#opt-adssens').addEventListener('input', () => { $('#adssens-label').textContent = `${Math.round($('#opt-adssens').value * 100)}%`; });
$('#btn-sb-close').addEventListener('click', () => { $('#scoreboard').hidden = true; });
// ---------- cold open (src/game/coldOpen.js) ----------
// The crash-landing intro on the first ward of a fresh solo run. coldOpen.js decides the stages from
// plain signals; this block reads those signals from the game and carries out what it asks for.
// game.intro is the separate walk-in at the insertion point; the cold open starts once that ends.
function coldOpenSafe(h) {
  const B = game.gates?.base;
  if (B) return Math.abs(h.pos.clone().sub(B.center).dot(B.side)) < B.half && Math.abs(h.pos.clone().sub(B.center).dot(B.inward)) < B.half;
  const ins = game.world.insertionPos || game.world.basePos;
  return !!ins && h.pos.distanceTo(ins) < 12;
}
function coldOpenSafePos() {
  const B = game.gates?.base;
  const c = B ? B.center.clone() : (game.world.insertionPos || game.world.basePos || game.human.pos).clone();
  return c.setY(game.world.groundAt(c.x, c.z));
}
function startColdOpen() {
  const h = game.human;
  game._coldOpenNext = false;
  if (!h?.alive || !game.world.randomGroundPoint) return;
  const seed = ((game.world.seed ?? 1) ^ 0x5eed) >>> 0, r = seeded(seed);
  const spots = [];
  for (let i = 0; i < 28; i++) { const p = game.world.randomGroundPoint(r); if (p) spots.push(p); }
  const mark = pickMark(spots, h.pos);
  if (!mark) return;
  game.coldOpen = { s: createColdOpen(seed), mark: mark.clone(), spots, wreck: null, foes: [], bot: null, weapon: null };
}
function endColdOpen(why) {
  const co = game.coldOpen;
  if (!co) return;
  if (why !== 'down') { store.set(CO_SEEN, '1'); $('#opt-intro').checked = false; if (settings.replayIntro) { settings.replayIntro = false; saveSettings(); } }
  co.ended = why; coldOpenDebug.last = why;
  $('#coldopen').hidden = true;
  if (why === 'done') hud.poster({ ascii: 'roundel', k: 'The Falconer endures', t: 'Safe Behind the Walls', s: 'A fresh Sparrow waits in the mews. The ward is yours to work.', m: 'Your writ comes next', tone: 'win', ms: 2600 });
  else if (why === 'skipped') hud.toast('Intro skipped', 1200);
  game.coldOpen = null;
  menuUI?.sync();
}
function skipColdOpenNow() {
  if (!game.coldOpen) return;
  for (const a of skipColdOpen(game.coldOpen.s)) coldOpenAct(a);
}
function coldOpenPanel(stage) {
  const el = $('#coldopen'), o = CO_OBJ[stage];
  if (!o) { el.hidden = true; return; }
  const key = o.act ? glyph('human', o.act, input.device) || (o.act === 'deploy' && input.device === 'touch' ? '⌁' : '') : '';
  el.querySelector('.co-step').textContent = `Intro · step ${o.n} of ${CO_STEPS}`;
  el.querySelector('.co-t').textContent = o.t;
  el.querySelector('.co-s').textContent = o.s;
  el.querySelector('.co-k').innerHTML = (key ? `${key} ${{ heal: 'Dress the wound', reload: 'Reload', fire: 'Shoot', deploy: 'Launch' }[o.act]}  ·  ` : '') + 'Skip from the pause menu';
  el.hidden = false;
  el.classList.remove('co-new'); void el.offsetWidth; el.classList.add('co-new');
}
function coldOpenAct(a) {
  const co = game.coldOpen, h = game.human;
  if (!co) return;
  switch (a.type) {
    case 'stage': coldOpenDebug.log.push(a.stage); coldOpenPanel(a.stage); menuUI?.sync(); break;
    case 'adopt': co.bot = game.bot; break; // the player launched it themselves (no auto-launch)
    case 'scout': {
      sfx.mark(); setTimeout(() => sfx.mark(), 260);
      const at = (co.bot?.alive ? co.bot.pos : co.mark).clone();
      const e = game.enemies?.spawn('scout', at.add(new THREE.Vector3(18, 22, 8)));
      if (e) { e.aggro = true; e.aggroT = 20; }
      hud.toast('A Magpie chirps: it has seen the Sparrow. Stones are coming', 2600);
      break;
    }
    case 'shootDown': {
      const b = co.bot;
      if (b?.alive) { sfx.whoosh(1.4); b.destroy('A Mangonel stone, called down by a Magpie'); }
      break;
    }
    case 'woundArm': {
      if (!h?.alive) break;
      const at = h.pos.clone().add(new THREE.Vector3(Math.sin(h.yaw) * 5, 0, Math.cos(h.yaw) * 5));
      game.combat.explosionFx(at, 1.2);
      sfx.explosion(5);
      h.damage(CO.armDamage, 'Mangonel stone', { part: 'armL', from: at });
      if (h.alive) { h.wounds.armL.bleed = Math.max(1, h.wounds.armL.bleed); h.meds.bandage = Math.max(1, h.meds.bandage || 0); }
      break;
    }
    case 'salvage': {
      const k = h.weapons.find((w) => h.ammo[w]?.mags) || h.weapons.find((w) => (HUMAN_WEAPONS[w]?.mag || 0) > 1);
      co.weapon = k || null;
      if (!k) break;
      if (h.weapon !== k) { h.weapon = k; h.reloading = 0; h.plan = null; h.swapT = 0.35; h.showWeapon(); }
      const a2 = h.ammo[k], W = h.W(k);
      const loose = spareBolts(a2) + a2.mag;
      a2.mag = 0; if (a2.mags) a2.mags = a2.mags.map(() => 0);
      a2.reserve = Math.max(loose, W.mag);
      sfx.pickup();
      hud.toast(`You pull the Sparrow's bolt-box from the wreck: ${a2.reserve} loose bolts`, 2400);
      break;
    }
    case 'spawnFight': {
      const e = game.enemies?.spawnRandom('walker', { near: h.pos.clone(), rMin: CO.fightDist[0], rMax: CO.fightDist[1], behavior: 'hunt' });
      if (e) { e.aggro = true; e.aggroT = 60; co.foes = [e]; }
      hud.toast('An Ironclad heard the stones. Its plates turn bolts: hit the joints', 2800);
      break;
    }
    case 'repair': {
      const hg = game.hangar;
      if (hg) { while (hg.count < 2) hg.drones.push(hg.fresh(game.design)); for (const d of hg.drones) { d.energy = 1; d.hp = 1; } }
      sfx.healed();
      break;
    }
    case 'end': endColdOpen(a.why); break;
  }
}
function tickColdOpen(dt) {
  const co = game.coldOpen;
  if (!co) {
    if (game._coldOpenNext && game.running && !game.intro && !game.paused && !game.traveling && game.human?.alive) startColdOpen();
    return;
  }
  const h = game.human, s = co.s;
  if (s.stage === 'downed' && !co.wreck) {
    const at = co.bot?.pos || co.mark;
    const best = [co.mark, ...co.spots].reduce((b, p) => (Math.hypot(p.x - at.x, p.z - at.z) < Math.hypot(b.x - at.x, b.z - at.z) ? p : b));
    co.wreck = best.clone().setY(game.world.groundAt(best.x, best.z));
  }
  const W = co.weapon ? h?.W(co.weapon) : null, am = co.weapon ? h?.ammo[co.weapon] : null;
  const sig = {
    humanAlive: !!h?.alive,
    droneAlive: s.stage === 'launch' ? !!game.bot?.alive && !game.bot.deadBattery : !!co.bot?.alive,
    canLaunch: !!game.hangar?.ready || !!game.bot?.alive,
    nearMark: !!co.bot?.alive && Math.hypot(co.bot.pos.x - co.mark.x, co.bot.pos.z - co.mark.z) < CO.markR,
    bleeding: !!h && Object.values(h.wounds).some((w) => w.bleed > 0),
    wreckDist: co.wreck && h ? Math.hypot(h.pos.x - co.wreck.x, h.pos.z - co.wreck.z) : null,
    magFull: !co.weapon || (am && (am.mag >= W.mag || spareBolts(am) <= 0) && !(h.reloading > 0)),
    foes: co.foes.filter((e) => e.alive).length,
    inSafehouse: !!h?.alive && coldOpenSafe(h),
  };
  for (const a of stepColdOpen(s, dt, sig)) coldOpenAct(a);
}
// Where the cold open points: the marked street, the wreck, then the safehouse (hud.markers).
function coldOpenMarkers(cam) {
  const co = game.coldOpen;
  if (!co || !coldOpenOn(co.s)) return [];
  const st = co.s.stage, out = [];
  const tag = (p, label, color) => out.push({ p: p.clone().setY(p.y + 3), label: `${label} ${Math.round(p.distanceTo(cam))}m`, color });
  if (st === 'flight') tag(co.mark, 'MARKED STREET', '#ffd166');
  if ((st === 'wound' || st === 'wreck') && co.wreck) tag(co.wreck, 'WRECK', '#ff9f5a');
  if (st === 'extract') tag(coldOpenSafePos(), 'SAFEHOUSE', '#7cf3ff');
  return out;
}
game.coldOpenMarkers = coldOpenMarkers;
// For the browser test (tests/e2e/11-cold-open.cjs): read the stage, speed the timers, move the
// Falconer and finish the fight without walking the whole ward.
const coldOpenDebug = {
  CO,
  get stage() { return game.coldOpen?.s.stage ?? (game._coldOpenNext ? 'pending' : 'none'); },
  last: null, // how the last cold open ended: 'done', 'skipped' or 'down'
  log: [], // every stage the cold opens of this page have entered, in order (for tests)
  warp(to) {
    const co = game.coldOpen, h = game.human;
    if (!co || !h) return false;
    const p = to === 'wreck' ? co.wreck : to === 'safehouse' ? coldOpenSafePos() : null;
    if (!p) return false;
    h.pos.set(p.x, p.y + 0.05, p.z); h.vel?.set(0, 0, 0);
    h.body.setTranslation({ x: p.x, y: p.y + (h.S?.center ?? 0.9) + 0.1, z: p.z }, true);
    return true;
  },
  clearFoes() { for (const e of game.coldOpen?.foes || []) if (e.alive) game.enemies.damage(e, 1e6, null, e.position.clone(), game.selfId); },
  skip: () => skipColdOpenNow(),
};
window.__coldOpen = coldOpenDebug;

async function deploy() {
  if (game.running) return;
  game._coldOpenNext = coldOpenWanted({ mp: settings.mp || 'solo', resume: !!game._resume, side: game.side, ward: 0, seen: !!store.get(CO_SEEN), replay: !!settings.replayIntro }) && settings.world !== 'google';
  return startGame();
}
$('#btn-play').addEventListener('click', deploy);
$('#btn-continue').addEventListener('click', () => { const r = loadRun(); if (!r) { syncContinue(); return; } game._resume = r; startGame(); });
{
  const pick = $('#building-file');
  $('#btn-building').addEventListener('click', () => pick.click());
  pick.addEventListener('change', async () => { const f = pick.files[0]; pick.value = ''; if (f) testBuilding(await f.text()); });
  addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  addEventListener('drop', async (e) => {
    const f = e.dataTransfer?.files?.[0]; if (!f || e.defaultPrevented) return; // the profile card takes its own drops
    e.preventDefault();
    if (/\.json$/i.test(f.name)) testBuilding(await f.text());
    else if (/\.png$/i.test(f.name)) openPhoto(f);
  });
  receiveFromOpener((file) => { const go = () => (document.getElementById('loading').hidden && window.__game ? testBuilding(file) : setTimeout(go, 200)); go(); });
}
syncContinue();
// Back from a physics-fault reload: continue the saved run as soon as the menu is ready.
let ar = null;
try {
  ar = sessionStorage.getItem('skydrone.autoresume'); sessionStorage.removeItem('skydrone.autoresume');
  if (ar === '1') { const go = () => { if (document.getElementById('loading').hidden && window.__game) { const r = loadRun(true); if (r) { game._resume = r; startGame(); } } else setTimeout(go, 300); }; setTimeout(go, 300); }
  else if (ar === '0') msg('The physics engine faulted and the game was reloaded.', true);
} catch { /* storage blocked */ }
// ?repro=…: straight into the photo's ward (not again after a physics fault, which a repro may well cause).
const reproParam = new URLSearchParams(location.search).get('repro');
if (reproParam && ar == null) {
  let r = null;
  try { r = decodeRepro(reproParam); } catch (err) { msg(err.message, true); }
  if (r) { const go = () => { if (document.getElementById('loading').hidden && window.__game) startRepro(r); else setTimeout(go, 200); }; go(); }
}
$('#btn-prologue')?.addEventListener('click', () => showPrologue());
mountHubReturn();   // Mike 2026-12-16: "Back to Artheria" when the hub's game portal sent us here
mountLoreShelf();   // Codex > Shared lore: lore file export and import (src/ui/loreShelf.js)
// The prologue plays once, the first time the menu comes up.
{
  const w = setInterval(() => {
    if (!$('#loading').hidden) return;
    clearInterval(w);
    if (!store.get('skydrone.prologue') && !reproParam) { store.set('skydrone.prologue', '1'); showPrologue(); }
  }, 300);
}
$('#btn-resume').addEventListener('click', resume);
$('#btn-photo').addEventListener('click', () => takePhoto()); // the world behind the pause menu: the menu is DOM, not in the picture
$('#btn-repro').addEventListener('click', copyRepro);
$('#btn-skip-intro').addEventListener('click', () => { skipColdOpenNow(); resume(); });
$('#btn-leave').addEventListener('click', leaveGame);
$('#btn-respawn').addEventListener('click', () => { if (!game.human?.alive) spawnHuman(); });
$('#btn-menu').addEventListener('click', openMenu);
$('#btn-view').addEventListener('click', () => { if (game.controlMode === 'drone') game.camMode = game.camMode === 'fpv' ? 'chase' : 'fpv'; else game.thirdPerson = !game.thirdPerson; });
$('#btn-heat').addEventListener('click', () => setHeat(!game.heatOn));
input.bindButton($('#btn-deploy'), 'deploy'); // tap = deploy, hold = redesign
input.bindButton($('#btn-reload'), 'reload');
input.bindButton($('#btn-check'), 'check');
input.bindButton($('#btn-use'), 'interact');
input.bindButton($('#btn-heal'), 'heal');
input.bindButton($('#btn-launch'), 'launch');
input.bindButton($('#btn-transform'), 'transform');
input.bindButton($('#btn-hop'), 'hop');
const latch = (id, key) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); input[key] = !input[key]; $(id).classList.toggle('on', input[key]); });
latch('#btn-aim', 'aimToggle');
latch('#btn-crouch', 'crouchToggle');

// ---------- UI sounds ----------
// Every button, card and menu item clicks; menu items tick on hover; panes whoosh open.
// iOS Safari only unlocks Web Audio inside touchend / click (not pointerdown), and suspends it when the
// app goes to the background, so keep trying on every gesture and resume on return.
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(ev, () => initAudio(), { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) initAudio(); });
// Safari pinch gestures (two thumbs on the sticks) would otherwise zoom the page.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('click', (e) => {
  const b = e.target.closest('button, .card, summary, select, input[type=checkbox]');
  if (!b) return;
  sfx.ui(b.matches('.ms-item, .ms-tab') ? 'open' : b.classList.contains('ms-back') || b.id === 'lo-close' ? 'close' : 'click');
}, true);
document.addEventListener('pointerover', (e) => {
  const b = e.target.closest('.ms-item, .ms-tab, .ms-deploy button, .card, .tfchip');
  if (b && b !== document._hov) { document._hov = b; sfx.ui('hover'); }
}, true);

// ---------- loadout ----------
game.loadout = normalizeLoadout(settings.loadout);
game.screenFx = screenFx; // the deck (traced) and EMPs push events into it
game.upg = new Set(); game.bb = { seen: 0, traced: 0, intrusions: 0, hijacks: 0, lost: 0, drops: 0, trace: 0 };
const LO_PART_NAMES = { head: 'Head', torso: 'Torso', arms: 'Arms', legs: 'Legs' };
function loadoutSummary() {
  const L = loadoutStats(game.loadout), l = game.loadout;
  const name = (slot, id) => LOADOUT_WEAPONS[slot].find((w) => w.id === id)?.name;
  const armor = Object.entries(l.armor).flatMap(([s, ids]) => ids.map((id) => ARMOR[s].find((a) => a.id === id).name));
  $('#loadout-summary').textContent = `${[name('primary', l.primary), l.secondary !== 'none' && name('secondary', l.secondary), l.gadget !== 'none' && name('gadget', l.gadget)].filter(Boolean).join(' · ')} — ${armor.length ? armor.join(', ') : 'no armor'}${L.cyberNames.length ? ` · grafts: ${L.cyberNames.join(', ')}` : ''}${L.cunning.size ? ` · tools: ${[...L.cunning].map((id) => CUNNING.find((t) => t.id === id).name).join(', ')}` : ''}${normalizeCounterHexes(l.upg).length ? ` · counter-hexes: ${normalizeCounterHexes(l.upg).map((id) => counterHex(id).name).join(', ')}` : ''} · ${L.kg.toFixed(1)} kg${L.speedK < 1 ? ` (−${Math.round((1 - L.speedK) * 100)}% speed)` : ''}`;
}
function renderLoadout() {
  const l = game.loadout, wrap = $('#lo-slots');
  wrap.innerHTML = '';
  const card = (label, desc, stat, on, click) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'card'; b.setAttribute('aria-pressed', String(on));
    b.innerHTML = `<b>${label}</b><span>${desc}</span><em>${stat}</em>`;
    b.addEventListener('click', click);
    return b;
  };
  const section = (title, sub) => { const sec = document.createElement('div'); sec.className = 'slot'; sec.innerHTML = `<h3>${title}${sub ? ` <small>${sub}</small>` : ''}</h3>`; const c = document.createElement('div'); c.className = 'cards'; sec.appendChild(c); wrap.appendChild(sec); return c; };
  {
    const c = section('Lance role', 'co-op trades hand work to each other · solo it is just your training');
    for (const r of ROLES) c.appendChild(card(r.name, `${r.desc} Gear: ${r.gear} — ${r.gearDesc}`, r.hand, (l.role || 'falconer') === r.id, () => { l.role = r.id; saveLoadout(); }));
  }
  for (const [slot, title] of [['primary', 'Primary'], ['secondary', 'Secondary'], ['gadget', 'Gadget']]) {
    const c = section(title);
    for (const w of LOADOUT_WEAPONS[slot]) {
      const taken = w.id !== 'none' && ((slot === 'secondary' && w.id === l.primary) || (slot === 'gadget' && w.id === l.secondary));
      const why = slot === 'gadget' ? 'Already your secondary.' : 'Already your primary.';
      c.appendChild(card(w.name, taken ? why : w.desc, `${w.kg} kg`, l[slot] === w.id, () => { if (!taken) { l[slot] = w.id; if (slot === 'primary' && l.secondary === w.id) l.secondary = 'none'; if (slot === 'secondary' && l.gadget === w.id) l.gadget = 'none'; saveLoadout(); } }));
    }
  }
  for (const [sec, items] of Object.entries(ARMOR)) {
    const c = section(`Armor · ${LO_PART_NAMES[sec]}`, 'layers stack');
    for (const a of items) {
      const on = l.armor[sec].includes(a.id);
      c.appendChild(card(a.name, `Stops ${Math.round(a.protect * 100)}% of hits here until worn out.`, `${a.kg} kg · ${a.dur} durability`, on, () => {
        l.armor[sec] = on ? l.armor[sec].filter((x) => x !== a.id) : [...l.armor[sec], a.id];
        saveLoadout();
      }));
    }
  }
  for (const [sec, items] of Object.entries(CYBER)) {
    const c = section(`Smith-grafts · ${LO_PART_NAMES[sec]}`, 'iron in the body · adds Rust');
    for (const a of items) {
      const on = l.cyber[sec].includes(a.id);
      c.appendChild(card(a.name, a.desc, `${a.kg} kg · ${a.rust} Rust`, on, () => {
        l.cyber[sec] = on ? l.cyber[sec].filter((x) => x !== a.id) : [...l.cyber[sec], a.id];
        sfx.graft(); saveLoadout();
      }));
    }
  }
  {
    const st = getStanding();
    const c = section('Cunning-man tools', `${l.gadget === 'hack' ? 'travel with the hack deck · weight, power, scent' : 'need the hack deck in the gadget slot'} · ${standingName(st)}`);
    for (const t of CUNNING) {
      const on = l.cunning.includes(t.id), open = tierOpen(t.tier, st);
      c.appendChild(card(`${t.name}${t.tier && t.tier !== 'pocket' ? ` · ${TIER_NAMES[t.tier]}` : ''}`, open ? t.desc : `${t.desc} The Eyrie keeps it back: ${t.tier === 'bench' ? 'standing 30+' : 'standing 0+'}.`, `${t.kg} kg · ${t.w} W${t.scent ? ` · scent ${t.scent}` : ''}${open ? '' : ' · locked'}`, on, () => { if (!open) { hud.toast(`${TIER_NAMES[t.tier]} tools need more Eyrie standing`, 1400); return; } l.cunning = on ? l.cunning.filter((x) => x !== t.id) : [...l.cunning, t.id]; saveLoadout(); }));
    }
  }
  {
    // Counter-Hexes: slots per kind; † items spend Eyrie standing and need it above 0.
    const st = getStanding(), fit = new Set(normalizeCounterHexes(l.upg, st));
    for (const slot of Object.keys(SLOTS)) {
      const used = [...fit].filter((id) => counterHex(id).slot === slot).length;
      const c = section(`Counter-Hexes · ${SLOT_NAMES[slot]}`, `${used}/${SLOTS[slot]} fitted${slot === 'bird' ? ` · Eyrie standing ${st} (${standingName(st)})` : ''}`);
      for (const x of COUNTER_HEXES.filter((x) => x.slot === slot)) {
        const on = fit.has(x.id), barred = x.dagger && st <= 0, full = !on && used >= SLOTS[slot];
        c.appendChild(card(`${x.name}${x.dagger ? ' †' : ''}`, `${x.desc} Catch: ${x.catch}`, barred ? 'the Eyrie refuses it (standing ≤ 0)' : full ? `${SLOT_NAMES[slot]} slots full` : x.upg, on, () => {
          if (on) l.upg = l.upg.filter((id) => id !== x.id);
          else if (barred) { hud.toast('The Eyrie will not fit that while your standing is spent', 1600); return; }
          else if (full) { const drop = [...fit].find((id) => counterHex(id).slot === slot); l.upg = [...l.upg.filter((id) => id !== drop), x.id]; }
          else l.upg = [...(l.upg || []), x.id];
          l.upg = normalizeCounterHexes(l.upg, st); saveLoadout();
        }));
      }
    }
  }
  const L = loadoutStats(l);
  opView?.set(l);
  const pct = (p) => Math.round((L.parts[p]?.protect || 0) * 100);
  $('#lo-weight').textContent = `${L.kg.toFixed(1)} kg carried`;
  $('#lo-stats').innerHTML = `<div class="stat"><span>Weight</span><div class="track"><i style="width:${Math.min(100, (L.kg / 20) * 100)}%"></i></div><span class="v">${L.kg.toFixed(1)} kg</span></div>`
    + `<div class="stat"><span>Move speed</span><div class="track"><i style="width:${L.speedK * 100}%"></i></div><span class="v ${L.speedK < 1 ? 'heavy' : ''}">${Math.round(L.speedK * 100)}%</span></div>`
    + ['head', 'torso', 'armL', 'legL'].map((p) => `<div class="stat"><span>${{ head: 'Head', torso: 'Torso', armL: 'Arms', legL: 'Legs' }[p]}</span><div class="track"><i style="width:${pct(p)}%"></i></div><span class="v">${pct(p)}%</span></div>`).join('')
    + `<div class="stat"><span>Rust</span><div class="track"><i style="width:${Math.min(100, L.rust * 10)}%;background:#b5652b"></i></div><span class="v ${L.rust ? 'heavy' : ''}">${L.rust} · heal ${Math.round(L.healK * 100)}%</span></div>`
    + (L.cunning.size || l.gadget === 'hack' ? `<div class="stat"><span>Power</span><div class="track"><i style="width:${Math.min(100, L.watts)}%"></i></div><span class="v ${L.watts > POWER_OK ? 'heavy' : ''}">${L.watts} W · deck ${Math.round(L.regenK * 100)}%</span></div><div class="stat"><span>Scent</span><div class="track"><i style="width:${Math.min(100, L.scent * 20)}%"></i></div><span class="v ${L.scent ? 'heavy' : ''}">${L.scent}${L.scent ? ` · +${L.scent * 5} m heard (slate up)` : ''}</span></div>` : '')
    + `<p class="note">Over ${8} kg you slow down. Over ${POWER_OK} W the deck recharges slower; scent widens how far machines notice you while the slate is up. Armor soaks part of each hit on its section until its durability runs out; refill at the ammo crate. Smith-grafts never wear out, but each point of Rust makes physick and natural healing ${Math.round(RUST_HEAL * 100)}% weaker.</p>`;
}
function saveLoadout() { game.loadout = normalizeLoadout(game.loadout); settings.loadout = game.loadout; saveSettings(); renderLoadout(); loadoutSummary(); }
let opView = null;
$('#btn-stash').addEventListener('click', async () => {
  if (game.running) { hud.toast('The stash opens between wards, at the postern', 2000); return; }
  const s = loadStash();
  $('#menu').hidden = true;
  const r = await openStash({ title: 'The Eyrie stash', sub: 'Pack for your next sortie: what you carry goes into the first ward on top of the issue', pack: s.pack, items: s.items, ctx: packCtx(null), doneLabel: 'Back' });
  s.pack = r.pack; s.items = r.items; saveStash(s);
  $('#menu').hidden = false; stashSummary();
});
function stashSummary() { const el = $('#stash-summary'); if (!el) return; const s = loadStash(); el.textContent = `${packTotal(s.items)} kept${isEmpty(s.pack) ? '' : ` · packed for the next sortie: ${describePack(s.pack, 3)}`}`; }
stashSummary();
$('#btn-loadout').addEventListener('click', async () => { $('#menu').hidden = true; $('#loadout').hidden = false; renderLoadout(); opView ||= new (await import('./ui/operatorView.js')).OperatorView($('#lo-view')); opView.set(game.loadout, game.profile?.character); opView.open(); });
$('#lo-close').addEventListener('click', () => { $('#loadout').hidden = true; $('#menu').hidden = false; if (game.running) hud.toast('New loadout applies when you respawn', 2200); });
loadoutSummary();
function runLogCount() { const r = RunLog.all(); const el = document.getElementById('runlog-n'); if (el) el.textContent = `${r.length} run${r.length === 1 ? '' : 's'} · ${r.reduce((a, x) => a + (x.wards?.length || 0), 0)} wards`; }
$('#btn-runlog-json').addEventListener('click', () => RunLog.download('json'));
$('#btn-runlog-csv').addEventListener('click', () => RunLog.download('csv'));
$('#btn-runlog-clear').addEventListener('click', () => { if (confirm('Clear the run log on this device?')) { RunLog.clear(); runLogCount(); } });
runLogCount(); document.querySelectorAll('#settings-tabs button').forEach((b) => b.addEventListener('click', runLogCount));
$('#btn-hints-reset').addEventListener('click', (ev) => { ev.preventDefault(); Hints.reset(); if (game.hints) game.hints.done.clear(); hud.toast('Field notes will show again', 1200); });

// ---------- full screen ----------
const fsEl = document.documentElement;
const canFullscreen = !!(fsEl.requestFullscreen || fsEl.webkitRequestFullscreen);
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function setFullscreen(on) {
  if (!canFullscreen) {
    const t = 'Full screen is not available in this browser: use its menu → Add to Home Screen and open the game from there';
    if (game.running) hud.toast(t, 3500); else msg(t);
    return;
  }
  if (on && !isFullscreen()) {
    const req = fsEl.requestFullscreen ? fsEl.requestFullscreen({ navigationUI: 'hide' }) : fsEl.webkitRequestFullscreen();
    Promise.resolve(req).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  } else if (!on && isFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
}
const syncFsButtons = () => { const on = isFullscreen(); $('#btn-fs').classList.toggle('on', on); $('#btn-fs-menu').textContent = on ? '⛶ Exit full screen' : '⛶ Full screen'; };
document.addEventListener('fullscreenchange', syncFsButtons);
document.addEventListener('webkitfullscreenchange', syncFsButtons);
$('#btn-fs').addEventListener('click', () => setFullscreen(!isFullscreen()));
// Landscape lock on phones: browsers only lock orientation in full screen, so the first touch goes full
// screen and locks landscape (the installed app is landscape by its manifest).
if (matchMedia('(pointer: coarse)').matches) {
  const lockLandscape = () => {
    if (isFullscreen()) { screen.orientation?.lock?.('landscape').catch(() => {}); return; }
    if (canFullscreen) setFullscreen(true);
  };
  addEventListener('pointerup', lockLandscape, { passive: true });
  document.addEventListener('fullscreenchange', () => { if (isFullscreen()) screen.orientation?.lock?.('landscape').catch(() => {}); });
}
$('#btn-fs-menu').addEventListener('click', () => setFullscreen(!isFullscreen()));
// Starting or resuming a game goes full screen when the setting is on (needs this click as the gesture).
// (iPhone Safari has no full-screen API: skip quietly here; the full-screen buttons explain Add to Home Screen.)
for (const id of ['#btn-play', '#btn-resume']) $(id).addEventListener('click', () => { if ($('#opt-fs').checked && canFullscreen) setFullscreen(true); });
if (!canFullscreen && navigator.standalone) { $('#btn-fs').hidden = true; $('#btn-fs-menu').hidden = true; } // already full screen from the home screen
$('#btn-next').addEventListener('click', () => { if (game.repro) { leaveGame(); return; } clearRun(); game.runOver = false; game.pack = game.side === 'machine' ? {} : takeOutbound(); game.packReady = true; $('#mission-end').hidden = true; input.enabled = true; game.mapIndex = -1; game.money = 0; game.runlog.begin(game); game.route = makeRoute(Math.floor(Math.random() * 2 ** 31), { standing: getStanding(), startSize: settings.citySize, wards: RUN_WARDS }); game.nextSize = game.route.cols[0][0].size; travel(Math.floor(Math.random() * 1e9), null); });
$('#btn-end-menu').addEventListener('click', () => { $('#mission-end').hidden = true; openMenu(); });

buildEnemyChecks();
syncMenu();
input.sensitivity = settings.sens || 1;
input.invertY = !!settings.invert;
input.radioProfile = settings.radio || 'auto';
// Gamepad stick look (Settings → Game → Gamepad stick look; src/core/padLook.js).
function padLookUI(read) {
  const P = settings.padLook || (settings.padLook = {});
  if (read) {
    P.sens = +$('#opt-padsens').value; P.dz = +$('#opt-paddz').value; P.curve = $('#opt-padcurve').value;
    P.boost = $('#opt-padboost').checked; P.lag = $('#opt-padlag').checked;
  }
  input.padSens = P.sens ?? 1;
  Object.assign(input.padLookOpts, { deadzone: P.dz ?? 0.12, curve: P.curve || 'curved', boost: P.boost !== false });
  $('#opt-padsens').value = input.padSens; $('#padsens-label').textContent = `${Math.round(input.padSens * 100)}%`;
  $('#opt-paddz').value = input.padLookOpts.deadzone; $('#paddz-label').textContent = `${Math.round(input.padLookOpts.deadzone * 100)}%`;
  $('#opt-padcurve').value = input.padLookOpts.curve; $('#opt-padboost').checked = input.padLookOpts.boost; $('#opt-padlag').checked = !!P.lag;
  if (read) saveSettings();
}
['#opt-padsens', '#opt-paddz', '#opt-padcurve', '#opt-padboost', '#opt-padlag'].forEach((q) => $(q).addEventListener('change', () => padLookUI(true)));
['#opt-padsens', '#opt-paddz'].forEach((q) => $(q).addEventListener('input', () => padLookUI(true)));
padLookUI(false);

// Options ⓘ (src/ui/optionInfo.js) and the Controls reference per device (Keyboard / Gamepad / Touch).
const optInfo = initOptionInfo(document.querySelector('[data-screen="options"] .ms-body'));
function showControls(dev) {
  document.querySelectorAll('.ctl-tabs [data-ctl]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ctl === dev)));
  document.querySelectorAll('table.ctl').forEach((t) => { t.hidden = t.dataset.ctl !== dev; });
}
document.querySelectorAll('.ctl-tabs [data-ctl]').forEach((b) => b.addEventListener('click', () => showControls(b.dataset.ctl)));
$('#mt-controls').addEventListener('click', () => showControls(input.device === 'pad' ? 'pad' : input.device === 'touch' ? 'touch' : 'kbm'));
showControls(input.device === 'touch' ? 'touch' : 'kbm');

// Audio (Settings → Audio).
function audioUI(read) {
  if (read) { settings.vol = +$('#opt-vol').value; settings.muteBg = $('#opt-mutebg').checked; saveSettings(); }
  const v = settings.vol ?? 1;
  $('#opt-vol').value = v; $('#vol-label').textContent = `${Math.round(v * 100)}%`; $('#opt-mutebg').checked = settings.muteBg !== false;
  setVolume(v);
}
['#opt-vol', '#opt-mutebg'].forEach((q) => $(q).addEventListener('change', () => audioUI(true)));
$('#opt-vol').addEventListener('input', () => audioUI(true));
document.addEventListener('visibilitychange', () => setBackgroundMute(document.hidden && settings.muteBg !== false));
audioUI(false);
loading('Loading physics…');
initPhysics().then(() => loading(null)).catch((e) => { loading(null); msg('Physics failed to load: ' + e.message, true); });

game.travel = travel;
game.callSupply = callSupply;
game.onBatteryDead = batteryDead;
game.onIntrusion = onIntrusion; game.endIntrusion = endIntrusion; game.onHijack = onHijack;
game.takeDropById = (id) => { const d = game.drops.find((x) => x.id === id); if (d) takeDrop(d, true); };
game.showScoreboard = showScoreboard;

// Dev/test hook.
window.__game = game; window.__launch = () => launchDrone(); window.__openGunsmith = () => openGunsmith(); window.__hud = hud;
window.__fps = () => fpsAvg;
window.__enemyTypes = Object.keys(ENEMY_TYPES);
window.__renderer = renderer; window.__phys = phys; window.__input = input;

// ---------- performance settings ----------
// A function (hoisted): menu code runs before this part of the module does.
function perfPresets() { return {
  low: { scale: '0.5', dist: 300, shadows: false, shadowQ: 1024, pixel: true, detail: false, grow: false, grass: false, grassD: 0.3, fx: false, fires: false, pip: false, dof: false },
  medium: { scale: 'auto', dist: 700, shadows: true, shadowQ: 1024, pixel: true, detail: true, grow: true, grass: true, grassD: 0.6, fx: true, fires: true, pip: true, dof: false },
  high: { scale: 'auto', dist: 4000, shadows: true, shadowQ: 2048, pixel: true, detail: true, grow: true, grass: true, grassD: 1, fx: true, fires: true, pip: true, dof: false },
}; }
// Phones start on Medium the first time, everything else on High.
// Phones with little memory or few cores start on Low (navigator.deviceMemory is Chrome-only; absent = unknown).
function weakDevice() { return matchMedia('(pointer: coarse)').matches && ((navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4); }
function perf() { if (!settings.perf) { const k = weakDevice() ? 'low' : matchMedia('(pointer: coarse)').matches ? 'medium' : 'high'; settings.perf = { preset: k, ...perfPresets()[k], fps: false }; } return settings.perf; }
function writePerfUI() {
  const p = perf();
  $('#perf-preset').value = p.preset; $('#perf-scale').value = p.scale; $('#perf-dist').value = String(p.dist);
  $('#perf-shadowq').value = String(p.shadowQ); $('#perf-pixel').checked = p.pixel; $('#perf-detail').checked = p.detail; $('#perf-grow').checked = p.grow;
  $('#perf-grass').checked = p.grass; $('#perf-grassd').value = String(p.grassD); $('#perf-fx').checked = p.fx; $('#perf-fires').checked = p.fires;
  $('#perf-pip').checked = p.pip; $('#perf-fps').checked = !!p.fps;
  $('#perf-fpscap').value = String(p.fpsCap || 0);
  $('#opt-shadows').checked = settings.shadows !== false; $('#opt-dof').checked = settings.blur === true;
  if (typeof refreshCostBars === 'function') refreshCostBars();
}
function readPerf() {
  const p = perf();
  Object.assign(p, {
    scale: $('#perf-scale').value, dist: +$('#perf-dist').value, shadowQ: +$('#perf-shadowq').value, pixel: $('#perf-pixel').checked, detail: $('#perf-detail').checked,
    grow: $('#perf-grow').checked, grass: $('#perf-grass').checked, grassD: +$('#perf-grassd').value, fx: $('#perf-fx').checked, fires: $('#perf-fires').checked,
    pip: $('#perf-pip').checked, fps: $('#perf-fps').checked, fpsCap: +$('#perf-fpscap').value || 0,
  });
  p.shadows = settings.shadows = $('#opt-shadows').checked; p.dof = settings.blur = $('#opt-dof').checked;
}
// Render resolution: 'auto' (dynamic), a scale of the base pixel ratio ('0.5'…'1'), a target height
// ('h540', 'h720', 'h1080': the drawing buffer is that many pixels tall, whatever the window) or 'native'
// (every device pixel). Returns the pixel ratio to render at, or null for auto.
function fixedPixelRatio(scale) {
  if (scale === 'auto') return null;
  if (scale === 'native') return devicePixelRatio || 1;
  const m = /^h(\d+)$/.exec(scale);
  if (m) return Math.max(0.25, Math.min(devicePixelRatio || 1, +m[1] / Math.max(1, innerHeight)));
  return BASE_PR * (+scale || 1);
}
function fpsCap() { return +(settings.perf?.fpsCap) || 0; }
function resLabel() {
  const pr = renderer.getPixelRatio(), el = $('#res-label');
  if (el) el.textContent = `${Math.round(innerWidth * pr)}×${Math.round(innerHeight * pr)}`;
}
function applyPerf() {
  const p = perf();
  renderer.shadowMap.enabled = settings.shadows !== false;
  const fixed = fixedPixelRatio(p.scale);
  if (fixed != null) { const pr = fixed; if (Math.abs(renderer.getPixelRatio() - pr) > 0.01) { dynRes.pr = pr; renderer.setPixelRatio(pr); applySize(); } }
  else if (dynRes.pr !== renderer.getPixelRatio()) { dynRes.pr = BASE_PR; renderer.setPixelRatio(BASE_PR); applySize(); }
  const real = game.world?.kind === 'google';
  camera.far = real ? { 300: 1500, 700: 3000 }[p.dist] || 6000 : p.dist; camera.updateProjectionMatrix();
  game.fxOn = p.fx; game.perfLow = p.preset === 'low';
  scene.environment = (p.preset === 'low' || p.preset === 'medium') ? null : envTex; // IBL fragment cost; hemi carries Low/Medium
  renderer.shadowMap.needsUpdate = true;
  game.world?.setPerf?.({ pixel: p.pixel, detail: p.detail, overgrowth: p.grow, grass: p.grass, grassDensity: p.grassD, fireLights: p.fires, shadowSize: p.shadowQ, dist: p.dist, tileError: { 300: 32, 700: 18 }[p.dist] || 10 });
  $('#fps-chip').hidden = !p.fps;
  capNext = 0;
  resLabel();
}
// A target-height resolution follows the window: re-apply it on resize.
addEventListener('resize', () => { if (/^h\d+$/.test(perf().scale)) applyPerf(); else resLabel(); });
$('#perf-preset').addEventListener('change', () => {
  const k = $('#perf-preset').value;
  const P = perfPresets(); if (P[k]) { Object.assign(perf(), P[k], { preset: k }); settings.shadows = perf().shadows; settings.blur = perf().dof; } else perf().preset = 'custom';
  writePerfUI(); applyPerf(); saveSettings();
});
['#perf-scale', '#perf-dist', '#perf-shadowq', '#perf-pixel', '#perf-detail', '#perf-grow', '#perf-grass', '#perf-grassd', '#perf-fx', '#perf-fires', '#perf-pip', '#opt-shadows', '#opt-dof']
  .forEach((q) => $(q).addEventListener('change', () => { readPerf(); perf().preset = 'custom'; $('#perf-preset').value = 'custom'; applyPerf(); saveSettings(); }));
['#perf-fps', '#perf-fpscap'].forEach((q) => $(q).addEventListener('change', () => { readPerf(); applyPerf(); saveSettings(); }));
document.querySelectorAll('#settings-tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#settings-tabs button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  document.querySelectorAll('.stab').forEach((d) => { d.hidden = d.dataset.tab !== b.dataset.tab; });
}));
// FPS chip; with "Show controller delay" it adds the pad's report age and the frame time, so a tester
// can tell Bluetooth delay (pad ms high) from the game's own (frame ms high).
setInterval(() => {
  const el = $('#fps-chip'); if (el.hidden) return;
  const lag = settings.padLook?.lag && input.pad.connected && Number.isFinite(input.pad.age) ? ` · pad ${Math.round(input.pad.age)} ms · frame ${Math.round(1000 / Math.max(1, fpsAvg))} ms` : '';
  el.textContent = `${Math.round(fpsAvg)} FPS${lag}`;
}, 500);
writePerfUI(); applyPerf();
// Cost bars beside each graphics option, plus a total; they follow every change in the pane.
const readCtl = (id) => { const el = document.getElementById(id); if (!el) return undefined; if (el.type === 'checkbox') return el.checked; const v = el.value; return v !== '' && !Number.isNaN(+v) ? +v : v; };
var refreshCostBars = mountCostBars({ read: readCtl, span: spanNow });
document.getElementById('mp-graphics')?.addEventListener('change', () => refreshCostBars());
document.getElementById('perf-preset')?.addEventListener('change', () => refreshCostBars());


// ---------- Real world (Google Photorealistic 3D Tiles) ----------
function syncWorldUI() {
  const g = settings.world === 'google';
  document.querySelectorAll('#world-seg button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.world === 'google') === g)));
  $('#google-opts').hidden = !g;
  $('#map-section').hidden = g;
  $('#api-key').value = settings.gkey || '';
  $('#g-place').textContent = settings.glat != null ? `📍 ${settings.gplace || 'Custom'} (${(+settings.glat).toFixed(4)}, ${(+settings.glng).toFixed(4)})` : `📍 ${PLACES[0].name}`;
  document.querySelectorAll('#presets button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === settings.gplace)));
}
function pickPlace(name, lat, lng) {
  settings.gplace = name; settings.glat = lat; settings.glng = lng; saveSettings(); syncWorldUI();
}
document.querySelectorAll('#world-seg button').forEach((b) => b.addEventListener('click', () => { settings.world = b.dataset.world; saveSettings(); syncWorldUI(); }));
$('#presets').innerHTML = '';
for (const p of PLACES) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = p.name;
  b.addEventListener('click', () => pickPlace(p.name, p.lat, p.lng));
  $('#presets').appendChild(b);
}
$('#api-key').addEventListener('change', () => { settings.gkey = $('#api-key').value.trim(); saveSettings(); });
$('#btn-showkey').addEventListener('click', () => { const k = $('#api-key'); k.type = k.type === 'password' ? 'text' : 'password'; });
$('#search-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('#search').value.trim(), ul = $('#results');
  ul.innerHTML = '';
  if (!q) return;
  const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m) { pickPlace('Custom', +m[1], +m[2]); return; }
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
    const list = await r.json();
    if (!list.length) { ul.innerHTML = '<li class="hint">No results</li>'; return; }
    for (const it of list) {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.textContent = it.display_name;
      b.addEventListener('click', () => { pickPlace(it.display_name.split(',')[0], +it.lat, +it.lon); ul.innerHTML = ''; });
      li.appendChild(b); ul.appendChild(li);
    }
  } catch { ul.innerHTML = '<li class="hint">Search failed — paste “lat, lng” instead.</li>'; }
});
syncWorldUI();
setInterval(() => {
  const el = $('#g-attrib'), w = game.world;
  el.hidden = !(game.running && w?.kind === 'google');
  if (!el.hidden) el.textContent = `Google${w.attributions() ? ' · ' + w.attributions() : ''}`;
}, 1000);

// ---------- main menu: title screen, then Prepare / Options / Codex (src/ui/menuNav.js, menuView.js) ----------
// Mike 2026-12-16: the old eleven-item list "feels outdated now and doesn't seem to flow well".
// New run -> Prepare (Falconer, Sparrow, Mission, World, Machines, Co-op) -> Deploy. Continue goes straight in.
{
  const opt = (q) => { const el = $(q); return el?.selectedOptions?.[0]?.textContent.split(' — ')[0] || ''; };
  const pressed = (q) => document.querySelector(`${q} button[aria-pressed=true]`)?.textContent || '';
  const set = (id, t) => { const el = document.getElementById(id); if (el && el.textContent !== t) el.textContent = t; };
  // One-line summaries under each Prepare tab, the Options choice and the Deploy bar.
  function summaries() {
    const mission = opt('#mission-select').replace('Random every game', 'Random mission');
    const world = settings.world === 'google' ? `Real world · ${settings.gplace || PLACES[0].name}` : `${opt('#city-size')}${$('#city-span-on').checked ? ` ${snapSpan(+$('#city-span').value)} m` : ''} · ${opt('#city-layout')}`;
    set('sum-operator', `${$('#pilot').value || 'Pilot'}${game.profile ? ` ${epithet(game.profile.character)}`.trimEnd() : ''} · ${$('#side').value === 'machine' ? 'Iron Host' : 'Free Folk'}`);
    set('sum-drone', opt('#design-select') || 'Mews');
    set('sum-mission', `${pressed('#mode-seg')} · ${mission} · ${opt('#opt-time').replace(' missions', '').replace('Mission decides (random)', 'Any time')}`);
    set('sum-world', settings.world === 'google' ? world : `${world} · overgrowth ${$('#veg').value}%`);
    set('sum-machines', `${$('#enemy-count').value} · ${opt('#enemy-difficulty')} · ${opt('#enemy-behavior')}`);
    set('sum-mp', pressed('#mp-seg'));
    const short = (t) => t.replace(/\s*[(—].*$/, ''); // first word only, so the title line stays one line on phones
    set('sum-options', `${opt('#opt-hud')} HUD · ${short(opt('#flight-mode'))} flight · ${short(opt('#perf-preset'))} graphics`);
    set('ms-ready', `${pressed('#mode-seg')} · ${mission} · ${world} · ${$('#enemy-count').value} machines · ${pressed('#mp-seg')}`);
  }
  menuUI = mountMenu({
    state: () => ({ running: game.running, hasRun: !game.running && !!loadRun(), hub: !!document.getElementById('hub-back'), intro: !!game.coldOpen }),
    actions: { resume: () => resume() },
    remembered: settings.menuTabs,
    remember: (tabs) => { settings.menuTabs = tabs; saveSettings(); },
    onChange: () => summaries(),
  });
  const panel = $('#menu');
  panel.addEventListener('input', () => queueMicrotask(summaries));
  panel.addEventListener('change', () => queueMicrotask(summaries));
  panel.addEventListener('click', () => setTimeout(summaries, 0));
  // Player profile: a character from the Greiye character maker is your Falconer (name, epithet, HUD face).
  new ProfileCard($('#profile-sec'), {
    onApply: (p, chosen) => {
      game.profile = p;
      fieldHud.setProfile(p?.character || null);
      // A character chosen here names the pilot; one picked up from the web maker only fills a default name.
      if (p && (chosen || !settings.pilot || settings.pilot === 'Pilot')) {
        game.pilotName = settings.pilot = callsign(p.character);
        $('#pilot').value = game.pilotName;
        saveSettings();
      }
      summaries();
    },
  });
  summaries();
  // The menu reopens after the loadout, stash and Mews screens close: refresh, but stay on the same screen.
  new MutationObserver(() => { if (!$('#menu').hidden) { summaries(); menuUI.sync(); menuUI.focusDefault(); } }).observe($('#menu'), { attributes: true, attributeFilter: ['hidden'] });
  menuUI.focusDefault();
}
initMenuBg(() => !$('#menu').hidden && !game.running);

// ---- faction theme: Free Folk (slate/steel/blue-green) vs Iron Host (black/crimson/bone pixel terminal)
function applySide(side) {
  const m = side === 'machine';
  document.body.classList.toggle('side-machine', m);
  document.body.classList.toggle('side-human', !m);
  applyHudSkin();
}
// HUD skin: Vellum (manuscript) for the Falconer, the Host always speaks in terminal.
function applyHudSkin() {
  const skin = settings.hudSkin || 'terminal', machine = document.body.classList.contains('side-machine');
  document.body.classList.toggle('hud-term', skin === 'terminal' || (skin === 'vellum' && machine));
  document.body.classList.toggle('hud-vellum', skin === 'vellum' && !machine);
}
document.getElementById('side')?.addEventListener('change', (e) => applySide(e.target.value));

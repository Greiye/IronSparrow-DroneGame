/* First-person weapons: detailed low-poly models with real sights, and a spring-driven animator for
   recoil, look sway, walk/sprint bob, landing dip, reload and swap.
   Model space: -Z is forward, the sight line runs along x = 0, y = SIGHT[kind].y. */
import * as THREE from 'three';
import { loadRifle } from './models.js';

const DEG = Math.PI / 180;

const mats = {};
function mat(key, color, extra = {}) {
  if (!mats[key]) mats[key] = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.5, ...extra });
  return mats[key];
}
const M = {
  metal: () => mat('metal', '#2b2e33', { metalness: 0.75, roughness: 0.38 }),
  dark: () => mat('dark', '#16181b', { metalness: 0.6, roughness: 0.5 }),
  poly: () => mat('poly', '#3a3d34', { metalness: 0.05, roughness: 0.85 }),
  tan: () => mat('tan', '#7a6a4f', { metalness: 0.05, roughness: 0.8 }),
  slide: () => mat('slide', '#202226', { metalness: 0.8, roughness: 0.3 }),
  skin: () => mat('skin', '#c4936f', { metalness: 0, roughness: 0.8 }),
  glove: () => mat('glove', '#2a2a2a', { metalness: 0, roughness: 0.9 }),
  sleeve: () => mat('sleeve', '#3c4a36', { metalness: 0, roughness: 0.95 }),
};

function add(g, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z); o.rotation.set(rx, ry, rz);
  o.castShadow = false; o.receiveShadow = false;
  o.userData.heat = 0.5;
  g.add(o);
  return o;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, len, seg = 12, r2 = r) => { const c = new THREE.CylinderGeometry(r, r2, len, seg); c.rotateX(Math.PI / 2); return c; };

// Where each weapon's sight line is, and how far in front of the eye it sits when aiming.
export const SIGHT = {
  rifle: { y: 0.087, adsZ: -0.25, hip: new THREE.Vector3(0.15, -0.165, -0.3) },
  pistol: { y: 0.0255, adsZ: -0.3, hip: new THREE.Vector3(0.14, -0.15, -0.36) },
  shotgun: { y: 0.034, adsZ: -0.2, hip: new THREE.Vector3(0.15, -0.16, -0.3) },
  crossbow: { y: 0.05, adsZ: -0.24, hip: new THREE.Vector3(0.15, -0.16, -0.32) },
  hack: { y: 0.11, adsZ: -0.3, hip: new THREE.Vector3(0.25, -0.2, -0.46) }, // held low at bottom right; Fire raises it
  hammer: { y: 0.05, adsZ: -0.3, hip: new THREE.Vector3(0.17, -0.17, -0.34) },
};

/* Wrist watch: one shared LCD canvas, drawn by setWatch() and shown on every view model's left wrist. */
const WATCH = (() => {
  const c = document.createElement('canvas'); c.width = 192; c.height = 144;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return { c, x: c.getContext('2d'), tex, last: '' };
})();
// heading: degrees clockwise from north. Draws time, a compass tape and a status line.
export function setWatch(heading, time, sub = '') {
  const hd = Math.round(heading / 3) * 3;
  const key = hd + '|' + time + '|' + sub;
  if (key === WATCH.last) return;
  WATCH.last = key;
  const x = WATCH.x, W = 192;
  x.fillStyle = '#8f9a76'; x.fillRect(0, 0, W, 144);              // backlit LCD
  x.fillStyle = 'rgba(0,0,0,.07)'; for (let y = 0; y < 144; y += 3) x.fillRect(0, y, W, 1);
  x.fillStyle = '#1b2016'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 50px ui-monospace, Menlo, monospace'; x.fillText(time, W / 2, 34);
  // Compass tape: ±60° around the heading.
  x.fillRect(8, 66, W - 16, 2);
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  x.font = 'bold 18px ui-monospace, Menlo, monospace';
  for (let b = 0; b < 360; b += 15) {
    const d = ((b - hd + 540) % 360) - 180;
    if (Math.abs(d) > 60) continue;
    const px = W / 2 + (d / 60) * (W / 2 - 14);
    if (b % 45 === 0) x.fillText(names[b / 45], px, 84); else x.fillRect(px - 1, 60, 2, 8);
  }
  x.beginPath(); x.moveTo(W / 2 - 6, 52); x.lineTo(W / 2 + 6, 52); x.lineTo(W / 2, 60); x.fill();
  x.font = 'bold 20px ui-monospace, Menlo, monospace';
  x.fillText(`${String(hd % 360).padStart(3, '0')}°  ${sub}`, W / 2, 120);
  WATCH.tex.needsUpdate = true;
}
setWatch(0, '10:00', '');
function watch(parent) {
  const w = new THREE.Group();
  add(w, box(0.072, 0.008, 0.04), M.dark(), 0, -0.004, 0);                                  // strap
  add(w, box(0.038, 0.012, 0.042), mat('watchcase', '#24282c', { metalness: 0.4, roughness: 0.6 }), 0, 0.004, 0);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.024), new THREE.MeshBasicMaterial({ map: WATCH.tex, toneMapped: false }));
  face.rotation.x = -Math.PI / 2; face.position.y = 0.0105; face.userData.noHeat = true;
  w.add(face);
  parent.add(w);
  return w;
}

// Left forearm raised to read the watch (I / ◔ check). Lives on the camera, hidden below the view.
export function buildWristArm() {
  const g = new THREE.Group();
  add(g, cyl(0.036, 0.34, 10), M.sleeve(), 0, 0, 0.12);          // forearm, pointing away from the eye
  add(g, box(0.06, 0.04, 0.1), M.glove(), 0, -0.004, -0.09, 0, 0, 0.1); // fist
  const w = watch(g); w.position.set(0, 0.036, -0.005); w.scale.setScalar(1.25);
  g.visible = false;
  return g;
}

function hands(g, grip, support) {
  // Gloved hands + sleeves reaching back toward the camera. The left (support) wrist wears the watch.
  const hand = (p, rz, left) => {
    add(g, box(0.05, 0.035, 0.09), M.glove(), p.x, p.y, p.z, 0.2, 0, rz);
    const sl = new THREE.Group(); sl.position.set(p.x + (rz > 0 ? 0.03 : -0.02), p.y - 0.045, p.z + 0.16); sl.rotation.set(0.35, rz * 0.4, 0); g.add(sl);
    add(sl, cyl(0.032, 0.26, 10), M.sleeve(), 0, 0, 0);
    if (left) { const w = watch(sl); w.position.set(0, 0.031, -0.075); w.rotation.z = 0.35; g.userData.watch = w; }
  };
  hand(grip, -0.25, false);
  if (support) hand(support, 0.35, true);
}

function buildRifle(tint = 1) {
  const root = new THREE.Group();
  // Procedural receiver/barrel; swapped for the detailed model once it has streamed in.
  let g = new THREE.Group(); root.add(g);
  const s = SIGHT.rifle.y;
  // Upper / lower receiver.
  add(g, box(0.05, 0.05, 0.27), M.metal(), 0, 0.012, -0.04);
  add(g, box(0.046, 0.045, 0.2), M.metal(), 0, -0.035, -0.02);
  add(g, box(0.052, 0.012, 0.03), M.dark(), 0.026, 0.02, -0.02); // ejection port cover
  add(g, box(0.012, 0.012, 0.035), M.dark(), 0.0, 0.032, 0.085); // charging handle
  // Top rail with slots.
  add(g, box(0.026, 0.01, 0.42), M.dark(), 0, 0.042, -0.11);
  for (let i = 0; i < 14; i++) add(g, box(0.03, 0.004, 0.012), M.dark(), 0, 0.048, 0.08 - i * 0.03);
  // Handguard (octagonal) and barrel.
  add(g, cyl(0.033, 0.27, 8), M.poly(), 0, 0.005, -0.31).rotation.z = Math.PI / 8;
  add(g, cyl(0.011, 0.2, 10), M.dark(), 0, 0.005, -0.54);
  add(g, cyl(0.017, 0.055, 8), M.metal(), 0, 0.005, -0.66);
  // Magazine (curved look: two angled boxes).
  add(g, box(0.028, 0.1, 0.07), M.dark(), 0, -0.1, -0.075, 0.12);
  add(g, box(0.028, 0.08, 0.066), M.dark(), 0, -0.185, -0.06, 0.32);
  // Grip, trigger guard, trigger.
  add(g, box(0.032, 0.1, 0.045), M.poly(), 0, -0.09, 0.07, -0.35);
  add(g, box(0.008, 0.006, 0.07), M.metal(), 0, -0.068, 0.02);
  add(g, box(0.004, 0.022, 0.006), M.metal(), 0, -0.055, 0.02, 0.3);
  // Buffer tube + stock.
  add(g, cyl(0.016, 0.16, 10), M.dark(), 0, 0.0, 0.17);
  add(g, box(0.042, 0.075, 0.14), M.poly(), 0, -0.012, 0.25);
  add(g, box(0.044, 0.09, 0.02), M.dark(), 0, -0.02, 0.325);
  const proc = g; g = root;
  hands(g, new THREE.Vector3(0.0, -0.085, 0.085), new THREE.Vector3(-0.02, -0.035, -0.3));
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.005, -0.7); g.add(muzzle);
  g.userData.muzzle = muzzle;
  loadRifle().then((parts) => attachRifleModel(root, proc, parts, tint)).catch(() => {});
  return g;
}

/* Detailed rifle (CC0 "Weapon_3", painted black/grey). Shifted so its top rail meets the reflex mount
   and its grip sits in the hand; the magazine and trigger stay separate parts for reload and fire. */
const RIFLE_OFFSET = new THREE.Vector3(0, -0.059, -0.075);
const RIFLE_MATS = { Body: 'metal', Grip: 'poly', Stock: 'poly', Magazine: 'dark', Trigger: 'dark', Attach_1: 'dark', Attach_3: 'dark', Attach_4: 'slide', Attach_5: 'dark', Attach_6: 'dark' };
function attachRifleModel(root, proc, parts, tint) {
  const model = new THREE.Group();
  model.position.copy(RIFLE_OFFSET);
  for (const [k, geo] of Object.entries(parts)) {
    if (!RIFLE_MATS[k]) continue; // Attach_2: the model's own rear sight (no sights: bodycam aim)
    let m = M[RIFLE_MATS[k]]();
    if (tint !== 1) { m = m.clone(); m.color.multiplyScalar(tint); }
    const mesh = new THREE.Mesh(geo, m);
    mesh.userData.heat = 0.5;
    if (k === 'Trigger') {
      // Pivot at the top of the trigger so a pull swings the blade back.
      const piv = new THREE.Group(); piv.position.set(-0.0145, 0.005, 0.074);
      mesh.position.set(0.0145, -0.005, -0.074); piv.add(mesh); model.add(piv);
      root.userData.trigger = piv;
    } else if (k === 'Magazine') {
      const mg = new THREE.Group(); mg.add(mesh); model.add(mg);
      root.userData.mag = mg;
    } else model.add(mesh);
  }
  root.add(model);
  proc.visible = false;
  root.userData.muzzle.position.set(0, 0.071 + RIFLE_OFFSET.y, -0.434 + RIFLE_OFFSET.z); // barrel tip
}

// Two hands gripping the slate's sides like a tablet: palms and fingers behind it, a thumb on the front
// bezel, wrists and forearms angling back and down toward the elbows outside the view. Hand parts
// live in the tablet's frame (x across, y = out of the screen, z = down the screen) so they follow
// its tilt; forearms are built in the deck frame from the wrist to an elbow point.
function tabletHands(g, tab) {
  const hw = SLATE_SCREEN.w / 2 + 0.015;
  tab.updateMatrix();
  for (const sd of [-1, 1]) {
    const h = new THREE.Group(); tab.add(h);
    add(h, box(0.06, 0.02, 0.095), M.glove(), sd * (hw - 0.012), -0.02, 0.03);            // palm behind
    add(h, box(0.024, 0.05, 0.095), M.glove(), sd * (hw + 0.01), -0.005, 0.03);           // heel of the hand round the edge
    for (let i = 0; i < 4; i++) add(h, box(0.055, 0.013, 0.017), M.glove(), sd * (hw - 0.05), -0.017, -0.005 + i * 0.021); // fingers behind
    add(h, box(0.02, 0.014, 0.052), M.glove(), sd * (hw - 0.006), 0.014, 0.012, 0, sd * 0.35, 0); // thumb on the bezel
    // Forearm: wrist (behind the lower side of the grip) back to an elbow down and outside the view.
    const wrist = new THREE.Vector3(sd * (hw + 0.012), -0.03, 0.09).applyMatrix4(tab.matrix);
    const elbow = new THREE.Vector3(sd * 0.29, -0.3, 0.3);
    const dir = elbow.clone().sub(wrist), len = dir.length(); dir.normalize();
    const arm = new THREE.Group(); arm.position.copy(wrist).addScaledVector(dir, len / 2);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir); g.add(arm);
    add(arm, cyl(0.03, 0.06, 10), M.glove(), 0, 0, -len / 2 + 0.03);                      // cuff
    add(arm, cyl(0.034, len - 0.04, 10, 0.04), M.sleeve(), 0, 0, 0.02);                  // sleeve, wider toward the elbow
    if (sd < 0) { const w = watch(arm); w.position.set(0, 0.032, -len / 2 + 0.075); w.rotation.z = -0.5; g.userData.watch = w; }
  }
}

// Ruggedised hack deck (the Scrying-slate): a tablet held up to read, with a directional antenna.
// The slate's live UI (DOM) is projected onto `screenMesh` each frame by main.js (mapSlate).
export const SLATE_SCREEN = { w: 0.3, h: 0.1875 }; // metres, 16:10
function buildHack() {
  const g = new THREE.Group();
  const tab = new THREE.Group(); tab.position.set(0, 0.02, 0); tab.rotation.x = 1.12; g.add(tab); // tilted up toward your eyes
  add(tab, box(SLATE_SCREEN.w + 0.03, 0.016, SLATE_SCREEN.h + 0.03), M.poly(), 0, 0, 0);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(tab, box(0.03, 0.022, 0.03), M.dark(), x * (SLATE_SCREEN.w / 2 + 0.012), 0, z * (SLATE_SCREEN.h / 2 + 0.012)); // rubber corners
  const c = document.createElement('canvas'); c.width = 256; c.height = 160;
  const x = c.getContext('2d'); x.fillStyle = '#04120a'; x.fillRect(0, 0, 256, 160); x.fillStyle = '#8dffb0'; x.font = '14px monospace';
  ['SCRYING-SLATE', '$ airmon-ng start wlan0', '$ nmap -sV 10.66.0.0/16', '> _'].forEach((l, i) => x.fillText(l, 10, 24 + i * 22));
  const tex = new THREE.CanvasTexture(c);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(SLATE_SCREEN.w, SLATE_SCREEN.h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  scr.rotation.x = -Math.PI / 2; scr.position.y = 0.0085; scr.userData.noHeat = true;
  tab.add(scr);
  add(g, box(0.012, 0.012, 0.16), M.dark(), 0.13, 0.1, -0.12, 0.5);   // antenna mast
  add(g, box(0.06, 0.004, 0.06), M.metal(), 0.13, 0.13, -0.19, 0.5);  // panel antenna
  tabletHands(g, tab);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0.13, 0.13, -0.2); g.add(muzzle);
  g.userData.muzzle = muzzle; g.userData.screen = tex; g.userData.screenMesh = scr;
  return g;
}

// Plasma rifle: the rifle body in gunmetal with a glowing red coil.
function buildPlasma() {
  const g = buildRifle(0.55);
  g.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color?.multiplyScalar(0.55); } });
  const coil = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.3), new THREE.MeshBasicMaterial({ color: '#ff2a3d' }));
  coil.position.set(0.026, 0.03, -0.25); g.add(coil);
  const coil2 = coil.clone(); coil2.position.x = -0.026; g.add(coil2);
  return g;
}
// Crossbow: wooden tiller, steel prod, a string and a bolt laid in the groove; peep and post on the sight line.
function buildCrossbow() {
  const g = new THREE.Group();
  const s = SIGHT.crossbow.y;
  const wood = mat('wood', '#6b4527', { metalness: 0.05, roughness: 0.7 });
  add(g, box(0.04, 0.045, 0.46), wood, 0, 0, -0.12);                 // tiller
  add(g, box(0.035, 0.09, 0.06), wood, 0, -0.06, 0.06, -0.25);       // grip
  add(g, box(0.6, 0.02, 0.03), M.metal(), 0, 0.02, -0.34);           // prod
  add(g, box(0.004, 0.004, 0.2), M.dark(), -0.2, 0.022, -0.26, 0, 0.9); // string
  add(g, box(0.004, 0.004, 0.2), M.dark(), 0.2, 0.022, -0.26, 0, -0.9);
  add(g, cyl(0.004, 0.4, 6), mat('bolt', '#5a4530', { roughness: 0.8 }), 0, 0.03, -0.25);
  add(g, box(0.012, 0.02, 0.006), M.dark(), 0, s - 0.01, 0.06);       // peep
  add(g, box(0.004, 0.02, 0.004), M.dark(), 0, s - 0.01, -0.33);      // post
  hands(g, new THREE.Vector3(0.0, -0.08, 0.06), new THREE.Vector3(-0.02, -0.03, -0.2));
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -0.46); g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

/* Magazine crossbows (the Free Folk carry no guns): a prod and string over a tiller, fed from a box
   magazine, a clip or a cocking fore-grip. Shared parts below; U.mag drops out on reload, U.trigger pulls. */
const xbWood = () => mat('wood', '#6b4527', { metalness: 0.05, roughness: 0.7 });
const xbBolt = () => mat('bolt', '#5a4530', { roughness: 0.8 });
// Prod (two limbs swept slightly back) and a drawn string from the tips to the nut. Returns the limb tips.
function prod(g, span, y, z, thick = 0.02) {
  const half = span / 2;
  for (const sd of [-1, 1]) {
    add(g, box(half, thick, 0.028), M.metal(), sd * half / 2, y, z, 0, sd * -0.12, 0);
    const len = Math.hypot(half, 0.11);
    add(g, box(0.003, 0.003, len), M.dark(), sd * half / 2, y + 0.002, z + 0.055 + half * 0.06, 0, sd * Math.atan2(half, 0.11), 0);
  }
  return [new THREE.Vector3(-half, y, z + half * 0.06), new THREE.Vector3(half, y, z + half * 0.06)];
}
function trigger(g, x, y, z) {
  const piv = new THREE.Group(); piv.position.set(x, y, z); g.add(piv);
  add(piv, box(0.004, 0.02, 0.006), M.metal(), 0, -0.01, 0, 0.3);
  g.userData.trigger = piv;
}
function magGroup(g) { const mg = new THREE.Group(); g.add(mg); g.userData.mag = mg; return mg; }

// Rattler repeater (rifle slot): 30-bolt box magazine under the tiller, peep and post on the sight line.
function buildRepeater() {
  const g = new THREE.Group();
  const s = SIGHT.rifle.y, wood = xbWood();
  add(g, box(0.046, 0.05, 0.5), wood, 0, 0.0, -0.17);                 // tiller
  add(g, box(0.03, 0.012, 0.44), M.dark(), 0, 0.03, -0.2);           // bolt rail
  add(g, box(0.05, 0.04, 0.12), M.metal(), 0, 0.015, -0.02);         // lock housing
  add(g, box(0.008, 0.03, 0.05), M.metal(), 0.03, 0.02, 0.0, 0, 0, 0.3); // cocking lever
  add(g, cyl(0.0035, 0.32, 6), xbBolt(), 0, 0.04, -0.25);            // bolt in the groove
  g.userData.limbTips = prod(g, 0.56, 0.02, -0.42);
  const mg = magGroup(g);
  add(mg, box(0.03, 0.13, 0.075), M.dark(), 0, -0.085, -0.12, 0.1);  // box magazine
  for (let i = 0; i < 3; i++) add(mg, box(0.032, 0.004, 0.077), M.metal(), 0, -0.04 - i * 0.04, -0.12 + i * 0.004, 0.1);
  add(g, box(0.032, 0.1, 0.045), wood, 0, -0.09, 0.07, -0.35);       // grip
  add(g, box(0.008, 0.006, 0.07), M.metal(), 0, -0.05, 0.02);        // trigger guard
  trigger(g, 0, -0.03, 0.02);
  add(g, box(0.042, 0.075, 0.16), wood, 0, -0.012, 0.24);            // stock
  add(g, box(0.044, 0.09, 0.02), M.dark(), 0, -0.02, 0.325);         // butt plate
  // Peep (a ring on posts) at the back, a post at the front, both on the sight line.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.007, 0.0018, 8, 18), M.dark()); ring.position.set(0, s, 0.05); g.add(ring);
  add(g, box(0.004, s - 0.04, 0.006), M.dark(), 0, 0.04 + (s - 0.04) / 2 - 0.007, 0.05);
  add(g, box(0.003, s - 0.035, 0.004), M.dark(), 0, 0.035 + (s - 0.035) / 2, -0.4);
  hands(g, new THREE.Vector3(0.0, -0.085, 0.085), new THREE.Vector3(-0.02, -0.035, -0.3));
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.035, -0.46); g.add(muzzle);
  g.userData.muzzle = muzzle; g.userData.xbow = true;
  return g;
}

// Hand-bow (pistol slot): a small prod over a pistol frame, 12-bolt clip in the grip, notch and post.
function buildHandbow() {
  const g = new THREE.Group();
  const s = SIGHT.pistol.y, wood = xbWood();
  add(g, box(0.03, 0.03, 0.2), M.slide(), 0, 0.0, -0.06);            // tiller
  add(g, box(0.012, 0.006, 0.18), M.dark(), 0, 0.017, -0.07);        // bolt groove
  add(g, cyl(0.0025, 0.14, 6), xbBolt(), 0, 0.022, -0.08);
  g.userData.limbTips = prod(g, 0.22, 0.006, -0.15, 0.012);
  add(g, box(0.029, 0.03, 0.05), wood, 0, -0.03, 0.0);               // lock and frame
  const mg = magGroup(g);
  add(mg, box(0.024, 0.1, 0.038), M.dark(), 0, -0.088, 0.016, -0.28); // clip in the grip
  add(g, box(0.031, 0.11, 0.05), wood, 0, -0.082, 0.014, -0.28);     // grip shell (clip shows at the base)
  add(g, box(0.006, 0.005, 0.05), M.dark(), 0, -0.05, -0.04);        // trigger guard
  trigger(g, 0, -0.033, -0.035);
  for (const x of [-0.0065, 0.0065]) add(g, box(0.006, 0.0095, 0.008), M.dark(), x, s - 0.0047, 0.025);
  add(g, box(0.026, 0.004, 0.008), M.dark(), 0, s - 0.0075, 0.025);
  add(g, box(0.003, 0.009, 0.006), M.dark(), 0, s - 0.0045, -0.145);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0013, 8, 6), new THREE.MeshBasicMaterial({ color: '#7dff9a' }));
  dot.position.set(0, s - 0.0018, -0.1415); g.add(dot);
  hands(g, new THREE.Vector3(0.0, -0.08, 0.03), new THREE.Vector3(-0.022, -0.09, 0.02));
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.01, -0.17); g.add(muzzle);
  g.userData.muzzle = muzzle; g.userData.xbow = true;
  return g;
}

// Fanbow (shotgun slot): a wide heavy prod over three grooves, a cocking fore-grip that racks like a pump,
// a 6-volley clip under the lock, ghost ring and brass bead on the sight line.
function buildFanbow() {
  const g = new THREE.Group();
  const s = SIGHT.shotgun.y, wood = xbWood();
  add(g, box(0.05, 0.055, 0.56), wood, 0, -0.005, -0.2);             // tiller
  add(g, box(0.05, 0.05, 0.14), M.metal(), 0, 0.005, -0.02);         // lock housing
  for (const x of [-0.012, 0, 0.012]) add(g, cyl(0.0028, 0.3, 6), xbBolt(), x, 0.026, -0.3); // three darts of the fan
  add(g, box(0.008, 0.005, 0.44), M.dark(), 0, 0.0285, -0.36);       // rib under the bead
  g.userData.limbTips = prod(g, 0.66, 0.012, -0.5, 0.026);
  const pump = new THREE.Group();
  add(pump, box(0.05, 0.04, 0.16), wood, 0, -0.04, 0);               // cocking fore-grip
  for (let i = 0; i < 4; i++) add(pump, box(0.054, 0.004, 0.012), M.dark(), 0, -0.04, -0.06 + i * 0.04);
  pump.position.z = -0.32; g.add(pump); g.userData.pump = pump;
  const mg = magGroup(g);
  add(mg, box(0.06, 0.05, 0.09), M.dark(), 0, -0.055, -0.06);        // clip
  add(g, box(0.034, 0.09, 0.045), wood, 0, -0.07, 0.11, -0.4);        // grip
  add(g, box(0.042, 0.075, 0.2), wood, 0, -0.03, 0.24, 0.08);         // stock
  add(g, box(0.044, 0.085, 0.02), M.dark(), 0, -0.04, 0.345, 0.08);   // butt pad
  add(g, box(0.008, 0.005, 0.06), M.metal(), 0, -0.045, 0.04);        // trigger guard
  trigger(g, 0, -0.028, 0.04);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0075, 0.0018, 8, 20), M.dark());
  ring.position.set(0, s, 0.06); g.add(ring);
  add(g, box(0.004, s - 0.03, 0.006), M.dark(), 0.0085, 0.03 + (s - 0.03) / 2 - 0.0075, 0.06);
  add(g, box(0.004, s - 0.03, 0.006), M.dark(), -0.0085, 0.03 + (s - 0.03) / 2 - 0.0075, 0.06);
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 10, 8), new THREE.MeshStandardMaterial({ color: '#f2c14e', emissive: '#a87b10', emissiveIntensity: 0.6, metalness: 0.9, roughness: 0.25 }));
  bead.position.set(0, s - 0.0015, -0.6); g.add(bead);
  add(g, box(0.003, s - 0.031, 0.004), M.dark(), 0, 0.031 + (s - 0.031) / 2 - 0.002, -0.6);
  hands(g, new THREE.Vector3(0.0, -0.08, 0.1), new THREE.Vector3(-0.02, -0.06, -0.32));
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.026, -0.62); g.add(muzzle);
  g.userData.muzzle = muzzle; g.userData.xbow = true;
  return g;
}

// Claw hammer: wooden haft, steel head with a striking face and a curved claw.
function buildHammer() {
  const g = new THREE.Group();
  const wood = mat('haft', '#8a6a42', { metalness: 0.05, roughness: 0.75 });
  add(g, cyl(0.016, 0.34, 10), wood, 0, 0.02, -0.08, 1.15);            // haft, tilted up-forward
  add(g, box(0.035, 0.045, 0.16), M.metal(), 0, 0.155, -0.155, 0.35);  // head block
  add(g, cyl(0.024, 0.03, 12), M.slide(), 0, 0.135, -0.225, 0.35);     // striking face
  add(g, box(0.03, 0.02, 0.09), M.metal(), 0, 0.185, -0.075, -0.5);    // claw, curving back
  hands(g, new THREE.Vector3(0, -0.09, 0.02), null);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.14, -0.24); g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

export function buildViewModel(kind) { if (kind === 'hammer') return buildHammer(); if (kind === 'wyrmfire' || kind === 'hailgun') { const v = buildPlasma(); if (kind === 'hailgun') v.scale.set(1.15, 1.15, 0.9); return v; } return kind === 'crossbow' ? buildCrossbow() : kind === 'plasma' ? buildPlasma() : kind === 'rifle' ? buildRepeater() : kind === 'shotgun' ? buildFanbow() : kind === 'hack' ? buildHack() : buildHandbow(); }

// Critically damped-ish spring on a scalar.
class Spring {
  constructor(k = 120, c = 16) { this.x = 0; this.v = 0; this.k = k; this.c = c; }
  kick(v) { this.v += v; }
  step(dt, target = 0) { const a = -this.k * (this.x - target) - this.c * this.v; this.v += a * dt; this.x += this.v * dt; return this.x; }
}

// Recoil profiles: gun kick (back, up, roll/yaw jitter) and camera punch.
const RECOIL = {
  rifle: { back: 0.9, up: 9, side: 3.5, roll: 5, cam: 1.6 },
  pistol: { back: 1.2, up: 18, side: 4, roll: 3, cam: 2.4 },
  shotgun: { back: 2.2, up: 22, side: 5, roll: 6, cam: 4.5 },
  hack: { back: 0, up: 0, side: 0, roll: 0, cam: 0 },
  crossbow: { back: 0.6, up: 4, side: 1, roll: 1, cam: 0.6 },
  plasma: { back: 0.7, up: 6, side: 2.5, roll: 3, cam: 1.1 },
  hammer: { back: 0, up: 0, side: 0, roll: 0, cam: 0 },
};

SIGHT.plasma = SIGHT.rifle;
SIGHT.wyrmfire = SIGHT.hailgun = SIGHT.rifle;
RECOIL.wyrmfire = RECOIL.plasma; RECOIL.hailgun = { ...RECOIL.plasma, up: 4, side: 3.5 };

export class ViewModelAnimator {
  constructor() {
    this.back = new Spring(260, 26); this.rx = new Spring(160, 18); this.ry = new Spring(140, 16); this.rz = new Spring(140, 16);
    this.camX = new Spring(90, 14); this.camY = new Spring(90, 14);
    this.dip = new Spring(110, 12);
    this.swayX = 0; this.swayY = 0;
    this.bob = 0; this.breath = 0; this.sprint = 0; this.crouch = 0; this.checkK = 0; this.healK = 0; this.tipK = 0;
  }

  fire(kind, scale = 1) {
    const R = RECOIL[kind];
    this.triggerT = 0.07;
    const r = () => Math.random() - 0.5;
    this.back.kick(R.back * scale);
    this.rx.kick(R.up * scale);
    this.ry.kick(r() * R.side * scale);
    this.rz.kick(r() * R.roll * scale);
    this.camX.kick(R.cam * scale);
    if (kind === 'shotgun') this.pumpT = 0.55;
    this.camY.kick(r() * R.cam * 0.5 * scale);
  }
  land(speed) { this.dip.kick(-Math.min(1.2, speed * 0.12)); }

  /* s: { kind, dt, ads (0..1), lookX, lookY, speed, grounded, sprinting, crouch, reload (0..1 or -1), swap (0..1), steady (1 normal, >1 shakier), tuck (0..1 wall in front) } */
  update(vm, s) {
    const { dt, ads } = s;
    const free = 1 - ads * 0.85;
    // Look sway: the gun lags behind the view.
    const k = Math.min(1, 10 * dt);
    this.swayX += (THREE.MathUtils.clamp(-s.lookX * 3, -0.06, 0.06) - this.swayX) * k;
    this.swayY += (THREE.MathUtils.clamp(s.lookY * 3, -0.05, 0.05) - this.swayY) * k;
    // Walk bob (figure eight), sprint pose, crouch, breathing.
    const moving = s.grounded ? Math.min(1, s.speed / 4.5) : 0;
    this.bob += dt * (s.sprinting ? 13 : 8.5) * Math.min(1, s.speed / 3 + 0.05);
    this.breath += dt * (1.3 + (s.steady - 1) * 1.5);
    this.sprint += ((s.sprinting ? 1 : 0) - this.sprint) * Math.min(1, 8 * dt);
    this.crouch += ((s.crouch ? 1 : 0) - this.crouch) * Math.min(1, 8 * dt);
    const amp = moving * (s.sprinting ? 2 : 1) * free;
    const bx = Math.sin(this.bob) * 0.011 * amp;
    const by = -Math.abs(Math.cos(this.bob)) * 0.009 * amp;
    const br = Math.sin(this.bob) * 1.4 * DEG * amp;
    const breathe = s.steady * (1 - ads * 0.7);
    const idleX = Math.sin(this.breath * 0.9) * 0.0018 * breathe, idleY = Math.sin(this.breath * 1.7) * 0.0022 * breathe;

    const back = this.back.step(dt), rx = this.rx.step(dt), ry = this.ry.step(dt), rz = this.rz.step(dt), dip = this.dip.step(dt);
    this.camX.step(dt); this.camY.step(dt);

    const sight = SIGHT[s.kind];
    const ads3 = new THREE.Vector3(0, -sight.y, sight.adsZ);
    vm.position.lerpVectors(sight.hip, ads3, ads);
    if (vm.userData.fit) vm.position.add(vm.userData.fit); // the slate backs off / lifts to stay in view (main.js fitSlate)
    vm.position.x += bx + this.swayX * free + idleX - this.sprint * 0.04 + this.crouch * -0.01 * free;
    vm.position.y += by + this.swayY * free + idleY + dip * 0.03 - this.sprint * 0.03;
    vm.position.z += back * 0.06 * (1 - ads * 0.4);
    let rotX = rx * DEG * (1 - ads * 0.55) - this.sprint * 0.35 + this.swayY * 1.5 * free;
    let rotY = ry * DEG + this.swayX * 2 * free + this.sprint * 0.55;
    let rotZ = rz * DEG + br + this.sprint * 0.25 + this.crouch * 0.12 * free;
    // Reload: tip the gun down and roll it over.
    // Thumbing bolts in, or checking the magazine: the gun stays tipped while the hands work.
    this.tipK += ((s.thumb || s.magCheck ? 1 : 0) - this.tipK) * Math.min(1, 9 * dt);
    if (this.tipK > 0.001) { const t = this.tipK; vm.position.y -= 0.06 * t; rotX -= 0.3 * t; rotZ += 0.6 * t; }
    if (s.reload >= 0 && !s.thumb) {
      const p = Math.sin(Math.PI * s.reload);
      vm.position.y -= 0.07 * p; vm.position.x -= 0.02 * p;
      rotX -= 0.45 * p; rotZ += 0.8 * p;
    }
    if (s.swap > 0) { vm.position.y -= s.swap * 0.5; rotX -= s.swap * 1.2; }
    // Wall tuck: close to a wall the gun pulls back and points up instead of sinking into it.
    this.tuckK = (this.tuckK || 0) + ((s.tuck || 0) - (this.tuckK || 0)) * Math.min(1, 12 * dt);
    if (this.tuckK > 0.001) { const t = this.tuckK; vm.position.z += 0.14 * t; vm.position.y -= 0.05 * t; vm.position.x -= 0.02 * t; rotX += 0.7 * t; rotZ += 0.15 * t; }
    // Glance at the watch: cant the gun right so the left wrist turns up into view.
    this.checkK += ((s.check ? 1 : 0) - (this.checkK || 0)) * Math.min(1, 7 * dt);
    if (this.checkK > 0.001) { const c = this.checkK; vm.position.x += 0.06 * c; vm.position.y -= 0.08 * c; rotZ -= 0.35 * c; rotX -= 0.25 * c; }
    // Physick: gun lowered and turned away while both hands work the kit.
    this.healK += ((s.heal ? 1 : 0) - (this.healK || 0)) * Math.min(1, 8 * dt);
    if (this.healK > 0.001) { const h = this.healK, w = Math.sin(performance.now() / 90) * 0.01 * h; vm.position.y -= 0.22 * h; vm.position.x += 0.08 * h + w; rotX -= 0.7 * h; rotY += 0.5 * h; }
    // Rack the pump after each shell.
    if (vm.userData.pump) {
      this.pumpT = Math.max(0, (this.pumpT || 0) - dt);
      const k = this.pumpT > 0.3 ? 0 : this.pumpT > 0 ? Math.sin(((0.3 - this.pumpT) / 0.3) * Math.PI) : 0;
      vm.userData.pump.position.z = -0.32 + k * 0.09;
      rotZ += k * 0.08;
    }
    // Trigger pull, and the magazine dropping out and a fresh one going in during a reload.
    const U = vm.userData;
    this.triggerT = Math.max(0, (this.triggerT || 0) - dt);
    if (U.trigger) U.trigger.rotation.x = this.triggerT > 0 ? -0.35 : 0;
    if (U.mag) {
      const r = s.thumb ? -1 : s.reload;
      let drop = s.magCheck ? 0.35 : 0;
      if (r >= 0.12 && r < 0.42) drop = ((r - 0.12) / 0.3) ** 2;      // falls away, accelerating
      else if (r >= 0.42 && r < 0.62) drop = 1;                         // out of view
      else if (r >= 0.62 && r < 0.85) drop = 1 - (r - 0.62) / 0.23;     // pushed back up into the well
      U.mag.position.set(0, -0.35 * drop, 0.04 * drop);
      U.mag.rotation.x = 0.4 * drop;
      U.mag.visible = drop < 0.98;
    }
    // Slate at rest: turned in toward you from the bottom right; raised, it comes square and more upright.
    if (s.kind === 'hack') { rotY += 0.32 * (1 - ads); rotZ += 0.06 * (1 - ads); rotX += 0.28 * ads; }
    vm.rotation.set(rotX, rotY, rotZ);
  }

  // Visual camera punch from recoil (radians): [pitch, yaw].
  get camPunch() { return [this.camX.x * DEG, this.camY.x * DEG]; }
}

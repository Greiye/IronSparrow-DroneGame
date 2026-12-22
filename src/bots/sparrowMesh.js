/* The Iron Sparrow: six ducted fans on a steel bird frame, built from primitives.
   Traced from the concept art (seen from below, nose up): two big front ducts inside swept wings,
   two small mid ducts, two rear ducts on swept tail-wings and a forked tail. Forward is -Z. */
import * as THREE from 'three';

const PX = 850, CX = 448, CY = 560; // concept-art pixels -> body units
const ux = (px) => (px - CX) / PX, uz = (py) => (py - CY) / PX;

const mats = new Map();
const M = (key, make) => { if (!mats.has(key)) mats.set(key, make()); return mats.get(key); };
const steel = (heavy) => M('steel' + heavy, () => new THREE.MeshStandardMaterial({ color: heavy ? '#7d8178' : '#a9afb5', metalness: 0.85, roughness: 0.38 }));
const carbon = () => M('carbon', () => new THREE.MeshStandardMaterial({ color: '#25282c', metalness: 0.4, roughness: 0.7 }));
const joint = () => M('joint', () => new THREE.MeshStandardMaterial({ color: '#4d5257', metalness: 0.7, roughness: 0.45 }));
const glass = () => M('glass', () => new THREE.MeshStandardMaterial({ color: '#0b0d10', metalness: 0.9, roughness: 0.15 }));
const blade = () => M('blade', () => new THREE.MeshStandardMaterial({ color: '#c7ccd2', metalness: 0.6, roughness: 0.4 }));
const blur = () => M('blur', () => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }));
const led = (c) => M('led' + c, () => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.2 }));
const wire = () => M('wire', () => new THREE.MeshStandardMaterial({ color: '#8a2a1e', roughness: 0.8 }));

const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m; };

// Flat plate from an art-space outline, extruded downward. mirror=true builds the +X twin.
function plate(pts, thick, mat, mirror = false, holes = []) {
  const X = (px) => (mirror ? -ux(px) : ux(px));
  const s = new THREE.Shape(pts.map(([px, py]) => new THREE.Vector2(X(px), uz(py))));
  for (const [cx, cy, r] of holes) { const h = new THREE.Path(); h.absarc(X(cx), uz(cy), r / PX, 0, Math.PI * 2, false); s.holes.push(h); }
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.25, bevelSize: 0.004, bevelSegments: 1 });
  g.rotateX(Math.PI / 2); // shape Y -> world Z, depth -> -Y
  g.translate(0, thick / 2, 0);
  return mesh(g, mat);
}

// One ducted fan: torus lip, open shroud, hub, three struts, two-blade prop + blur disc.
function duct(r, mat, motor) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.TorusGeometry(r, r * 0.13, 8, 28).rotateX(Math.PI / 2), mat, 0, 0.012, 0));
  g.add(mesh(new THREE.CylinderGeometry(r * 1.02, r * 0.98, r * 0.42, 28, 1, true), carbon(), 0, -0.004, 0));
  g.add(mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.2, r * 0.36, 12), joint()));
  for (let k = 0; k < 3; k++) {
    const st = mesh(new THREE.BoxGeometry(r * 0.08, r * 0.06, r), joint());
    const a = k * (Math.PI * 2 / 3) + Math.PI / 6;
    st.position.set(Math.sin(a) * r / 2, -0.006, Math.cos(a) * r / 2); st.rotation.y = a;
    g.add(st);
  }
  const prop = new THREE.Group();
  prop.position.y = r * 0.12;
  for (let k = 0; k < 3; k++) {
    const b = mesh(new THREE.BoxGeometry(r * 0.86, 0.005, r * 0.17), blade());
    b.geometry.translate(r * 0.43, 0, 0); b.rotation.y = k * (Math.PI * 2 / 3); b.rotation.x = 0.25;
    prop.add(b);
  }
  const disc = mesh(new THREE.CircleGeometry(r * 0.9, 24).rotateX(-Math.PI / 2), blur());
  disc.userData.noHeat = true; disc.castShadow = false;
  prop.add(disc);
  prop.userData.motor = motor;
  g.add(prop);
  return { g, prop };
}

export function buildSparrowFrame(body, out, { heavy }) {
  const S = steel(heavy);
  // Joints for sparrowAnim.js. hinge(x, y, z) is a pivot whose `.in` group keeps body coordinates, so
  // parts are placed as if they were bolted straight to the body and still turn about the hinge.
  const rig = out.rig = { wings: [], feathers: [], forks: [], fingers: [] };
  const hinge = (x, y, z, parent = body) => {
    const g = new THREE.Group(), inner = new THREE.Group();
    g.position.set(x, y, z); inner.position.set(-x, -y, -z);
    g.add(inner); parent.add(g); g.in = inner;
    return g;
  };
  const neck = rig.head = hinge(0, 0.015, -0.33);

  // ---- fuselage: a lathed spindle, flattened into a bird's keel ----
  const prof = [[0, 0.5], [0.03, 0.46], [0.058, 0.38], [0.072, 0.25], [0.08, 0.12], [0.105, 0.0], [0.118, -0.09], [0.1, -0.2], [0.075, -0.32], [0.045, -0.4], [0, -0.43]];
  prof.reverse(); // increasing height = outward-facing lathe
  const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 16);
  lathe.rotateX(-Math.PI / 2); // lathe axis Y -> -Z (y=+0.5 is the nose)
  const fus = mesh(lathe, S, 0, 0, -0.06);
  fus.scale.set(1, 0.5, 1);
  body.add(fus);
  // Spine plates and panel seams.
  body.add(mesh(new THREE.BoxGeometry(0.035, 0.014, 0.44), joint(), 0, 0.052, -0.05));
  // Head: hooded skull and a dark beak.
  const head = mesh(new THREE.SphereGeometry(0.075, 14, 10), S, 0, 0.02, -0.4);
  head.scale.set(1, 0.7, 1.25); neck.in.add(head);
  neck.in.add(mesh(new THREE.ConeGeometry(0.035, 0.11, 10).rotateX(-Math.PI / 2), carbon(), 0, 0.012, -0.53));
  for (const sx of [-1, 1]) neck.in.add(mesh(new THREE.SphereGeometry(0.014, 8, 6), led('#ff2a2a'), sx * 0.045, 0.04, -0.45));
  // Belly: eye camera, grippers, wiring.
  body.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 14), glass(), 0, -0.05, -0.2));
  body.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12), glass(), 0, -0.05, 0.25));
  for (const sx of [-1, 1]) {
    const claw = new THREE.Group(); claw.position.set(sx * 0.055, -0.055, 0.02);
    claw.add(mesh(new THREE.BoxGeometry(0.02, 0.03, 0.1), joint()));
    for (const k of [-1, 1]) { const f = mesh(new THREE.BoxGeometry(0.008, 0.008, 0.05), joint(), k * 0.012, -0.02, -0.06); f.rotation.x = 0.5; claw.add(f); rig.fingers.push(f); }
    body.add(claw);
    body.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.1, 6).rotateZ(Math.PI / 2), wire(), sx * 0.12, -0.01, 0.06));
  }

  // ---- wings, tail-wings and forked tail (mirrored) ----
  // Front wing: a crescent that wraps the outside and top of the big duct (centre 270,390).
  const arc = [];
  for (let a = 130; a <= 322; a += 12) { const r = a * Math.PI / 180; arc.push([270 + Math.cos(r) * 122, 390 + Math.sin(r) * 122]); }
  const wing = [[372, 300], [300, 248], [200, 205], [48, 140], [62, 168], [118, 262], [140, 370], [165, 470], [200, 500], ...arc];
  const feather = [[140, 300], [70, 262], [92, 300], [150, 440], [190, 495], [150, 390]];
  const panel = [[320, 258], [200, 214], [110, 186], [135, 212], [250, 262]];
  const tailWing = [[388, 640], [300, 660], [240, 720], [175, 925], [228, 885], [300, 830], [388, 790]];
  const tailFork = [[425, 815], [400, 860], [360, 950], [328, 1028], [362, 1010], [430, 900], [446, 850]];
  for (const mirror of [false, true]) {
    const side = new THREE.Group();
    const sx = mirror ? 1 : -1;
    // Shoulder: the wing, its big duct and the strut that carries them turn together.
    const wingJ = hinge(sx * 0.08, 0, -0.18); wingJ.side = sx; rig.wings.push(wingJ);
    const w = plate(wing, 0.022, S, mirror); side.add(w);
    const f = plate(feather, 0.016, S, mirror); f.position.y = -0.016;
    const featherJ = hinge(sx * -ux(180), -0.016, uz(480), side); featherJ.side = sx; featherJ.in.add(f); rig.feathers.push(featherJ);
    const p = plate(panel, 0.006, carbon(), mirror); p.position.y = 0.016; side.add(p);
    side.rotation.z = sx * -0.14; // dihedral
    wingJ.in.add(side);
    body.add(plate(tailWing, 0.018, S, mirror, [[300, 745, 62]]));
    const fork = plate(tailFork, 0.016, S, mirror); fork.position.y = 0.006;
    const forkJ = hinge(sx * 0.02, 0, 0.3); forkJ.side = sx; forkJ.in.add(fork); rig.forks.push(forkJ);
    const forkPanel = plate([[420, 860], [380, 950], [400, 945], [432, 880]], 0.005, carbon(), mirror); forkPanel.position.y = 0.02; forkJ.in.add(forkPanel);
    // Struts from the keel out to the ducts.
    wingJ.in.add(mesh(new THREE.BoxGeometry(0.16, 0.025, 0.04), joint(), sx * 0.13, 0, -0.18));
    body.add(mesh(new THREE.BoxGeometry(0.14, 0.02, 0.03), joint(), sx * 0.16, -0.005, -0.02));
    body.add(mesh(new THREE.BoxGeometry(0.1, 0.02, 0.03), joint(), sx * 0.11, -0.005, 0.22));
  }

  // ---- six ducted fans; motors map to the four physics corners (FR, FL, RL, RR) ----
  // Front big pair, mid small pair (share the rear motors), rear pair.
  const fans = [
    { x: 625, y: 390, r: 0.13, motor: 0, y0: 0.01 },
    { x: 270, y: 390, r: 0.13, motor: 1, y0: 0.01 },
    { x: 300, y: 745, r: 0.065, motor: 2, y0: 0.0 },
    { x: 590, y: 745, r: 0.065, motor: 3, y0: 0.0 },
    { x: 238, y: 545, r: 0.042, motor: 2, y0: -0.005 },
    { x: 658, y: 545, r: 0.042, motor: 3, y0: -0.005 },
  ];
  for (const f of fans) {
    const { g, prop } = duct(f.r, S, f.motor);
    g.position.set(ux(f.x), f.y0, uz(f.y));
    // The two big ducts ride on the wings; the rest are bolted to the body.
    const mount = f.motor < 2 ? rig.wings[ux(f.x) < 0 ? 0 : 1].in : body;
    mount.add(g);
    out.props.push(prop);
    // Running lights on the duct lips: blue to port, red to starboard.
    const c = ux(f.x) < 0 ? '#3b82f6' : '#ff3b4a';
    mount.add(mesh(new THREE.SphereGeometry(0.011, 8, 6), led(c), ux(f.x) + (ux(f.x) < 0 ? f.r * 0.7 : -f.r * 0.7), f.y0 + 0.01, uz(f.y) + f.r * 0.75));
  }

  return { half: new THREE.Vector3(0.48, 0.07, 0.5), top: 0.07, front: -0.47, bottom: -0.07 };
}

/* Loadout sheet: the Falconer in 3D on a drafting grid, with round magnified insets on head, torso,
   arms and legs (linked by leader lines) showing the armor and smith-grafts fitted there. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildHumanoid } from '../game/humanoid.js';
import { freeSkins } from '../core/dispose.js';
import { ARMOR, CYBER } from '../game/loadout.js';

const std = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
const M = {
  plate: std('#4c5346', 0.35, 0.6),
  pad: std('#24272a', 0.1, 0.8),
  iron: std('#9aa3ab', 0.95, 0.32),
  brass: std('#b08a3e', 0.9, 0.35),
  glow: std('#ffb347', 0, 0.4, { emissive: '#ff8a1f', emissiveIntensity: 2.2 }),
  rust: std('#7a4426', 0.6, 0.7),
};
const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
const cyl = (r, h, m, x = 0, y = 0, z = 0, rx = 0, rz = 0) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 14), m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); return o; };
const ring = (r, t, m, y = 0) => { const o = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 18), m); o.rotation.x = Math.PI / 2; o.position.y = y; return o; };

// Inset placement (fractions of the sheet) and which joint each one looks at.
const INSETS = [
  { sec: 'head', title: 'Head', fx: 0.2, fy: 0.17 },
  { sec: 'arms', title: 'Arms', fx: 0.17, fy: 0.56 },
  { sec: 'torso', title: 'Torso', fx: 0.82, fy: 0.27 },
  { sec: 'legs', title: 'Legs', fx: 0.8, fy: 0.72 },
];

export class OperatorView {
  constructor(root) {
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.svg = root.querySelector('svg');
    this.layer = root.querySelector('.lo-insets');
    this.renderer = null;
    this.turn = -0.35; this.drag = null; this.idleT = 0;
    root.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX }; root.setPointerCapture(e.pointerId); });
    root.addEventListener('pointermove', (e) => { if (!this.drag) return; this.turn += (e.clientX - this.drag.x) * 0.01; this.drag.x = e.clientX; this.idleT = 0; });
    const up = () => { this.drag = null; };
    root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
  }

  init() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    // Insets: one small offscreen renderer, copied into each round 2D canvas right after it draws.
    this.inR = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.inR.setPixelRatio(1);
    this.inR.setSize(176, 176, false);
    this.scene = new THREE.Scene();
    this.scene.environment = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#3a3f44', 1.3));
    const sun = new THREE.DirectionalLight('#ffffff', 2.4); sun.position.set(1.5, 4, 4); this.scene.add(sun);
    const rim = new THREE.DirectionalLight('#cfe0ff', 1.2); rim.position.set(-3, 2, -2); this.scene.add(rim);
    const sh = document.createElement('canvas'); sh.width = sh.height = 64;
    const g = sh.getContext('2d'), rg = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    rg.addColorStop(0, 'rgba(0,0,0,.4)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.005; this.scene.add(shadow);
    this.cam = new THREE.PerspectiveCamera(24, 1, 0.05, 30);
    this.inCam = new THREE.PerspectiveCamera(22, 1, 0.02, 10);
    this.layer.innerHTML = '';
    for (const it of INSETS) {
      const el = document.createElement('div');
      el.className = 'lo-inset';
      el.innerHTML = `<div class="ring"><canvas width="176" height="176"></canvas></div><div class="cap"><b>${it.title}</b><span></span></div>`;
      this.layer.appendChild(el);
      it.el = el; it.ctx = el.querySelector('canvas').getContext('2d'); it.cap = el.querySelector('.cap span');
    }
  }

  // Rebuild the figure with what is fitted. L = loadoutStats(loadout). character: the player's profile (or Kori).
  set(loadout, character = null) {
    this.init();
    if (this.fig) { this.scene.remove(this.fig.root); freeSkins(this.fig.root); }
    const f = this.fig = buildHumanoid('kori', { character });
    this.scene.add(f.root);
    // Relaxed A-pose so arms and hands read clearly.
    for (const a of f.arms) { a.sh.rotation.z = a.side * 0.2; a.el.rotation.x = 0.4; }
    for (const l of f.legs) l.hip.rotation.z = l.side * 0.05;
    const has = (sec, id) => loadout.armor[sec]?.includes(id) || loadout.cyber[sec]?.includes(id);
    const [armR, armL] = f.arms, [legR, legL] = f.legs;
    // ---- armor ---- (offsets fit the soldier model: chest 0..0.56 up, head 0.07..0.3, front is -z)
    if (has('head', 'helmet')) { f.head.add(box(0.2, 0.09, 0.25, M.plate, 0, 0.29, -0.02)); f.head.add(box(0.21, 0.03, 0.04, M.plate, 0, 0.255, -0.14)); }
    if (has('head', 'visor')) f.head.add(box(0.18, 0.07, 0.02, std('#3b4b55', 0.8, 0.15, { transparent: true, opacity: 0.8 }), 0, 0.2, -0.145));
    if (has('torso', 'vest')) f.chest.add(box(0.41, 0.34, 0.31, M.pad, 0, 0.28, -0.01));
    if (has('torso', 'plates')) { f.chest.add(box(0.3, 0.26, 0.04, M.plate, 0, 0.3, -0.18)); f.chest.add(box(0.3, 0.26, 0.04, M.plate, 0, 0.3, 0.15)); }
    for (const a of f.arms) {
      if (has('arms', 'armguards')) a.el.add(box(0.12, 0.18, 0.12, M.plate, 0, -0.15, 0));
      if (has('arms', 'gloves')) a.el.add(box(0.1, 0.08, 0.1, M.pad, 0, -0.34, 0));
    }
    for (const l of f.legs) {
      if (has('legs', 'kneepads')) l.kn.add(box(0.14, 0.13, 0.05, M.pad, 0, -0.01, -0.1));
      if (has('legs', 'legarmor')) { l.hip.add(box(0.2, 0.3, 0.23, M.plate, 0, -0.24, 0)); l.kn.add(box(0.13, 0.26, 0.05, M.plate, 0, -0.22, -0.1)); }
    }
    // ---- smith-grafts: bare iron and lantern-glow ----
    if (has('head', 'lantern-eye')) { f.head.add(cyl(0.026, 0.04, M.brass, 0.04, 0.2, -0.13, Math.PI / 2)); f.head.add(cyl(0.018, 0.012, M.glow, 0.04, 0.2, -0.152, Math.PI / 2)); }
    if (has('head', 'owl-ear')) for (const s of [1, -1]) { f.head.add(cyl(0.034, 0.02, M.brass, s * 0.088, 0.19, 0, 0, Math.PI / 2)); f.head.add(cyl(0.014, 0.024, M.glow, s * 0.095, 0.19, 0, 0, Math.PI / 2)); }
    if (has('torso', 'heart-gov')) { f.chest.add(cyl(0.055, 0.04, M.iron, -0.08, 0.34, -0.17, Math.PI / 2)); f.chest.add(cyl(0.032, 0.045, M.glow, -0.08, 0.34, -0.178, Math.PI / 2)); }
    if (has('torso', 'bone-lattice')) for (let i = 0; i < 4; i++) f.chest.add(box(0.4, 0.018, 0.31, M.iron, 0, 0.14 + i * 0.07, -0.01));
    for (const a of f.arms) {
      if (has('arms', 'grip-hands')) { a.el.add(box(0.09, 0.1, 0.09, M.iron, 0, -0.34, 0)); for (let i = -1; i <= 1; i++) a.el.add(box(0.016, 0.07, 0.016, M.iron, i * 0.026, -0.42, -0.03)); }
      if (has('arms', 'steady-servos')) { a.el.add(ring(0.07, 0.015, M.brass, 0)); a.el.add(cyl(0.012, 0.24, M.iron, a.side * 0.06, -0.12, 0)); a.el.add(box(0.03, 0.03, 0.03, M.glow, a.side * 0.07, 0, 0)); }
    }
    for (const l of f.legs) {
      if (has('legs', 'spring-shanks')) { l.kn.add(ring(0.095, 0.017, M.iron, 0)); for (const z of [-0.06, 0.06]) l.kn.add(cyl(0.012, 0.36, M.iron, l.side * 0.08, -0.2, z)); }
      if (has('legs', 'hare-tendons')) { l.kn.add(ring(0.07, 0.015, M.brass, -0.4)); l.kn.add(cyl(0.011, 0.3, M.rust, 0, -0.25, 0.085)); l.kn.add(box(0.026, 0.026, 0.026, M.glow, 0, -0.4, 0.08)); }
    }
    f.root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    // Anchor (on the figure) and magnifier aim for each inset.
    const pin = (parent, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
    const anchors = {
      head: pin(f.head, 0, 0.19, -0.1),
      torso: pin(f.chest, 0, 0.3, -0.15),
      arms: pin(armL.el, 0, -0.22, 0),
      legs: pin(legL.kn, 0, -0.12, -0.06),
    };
    for (const it of INSETS) {
      it.anchor = anchors[it.sec];
      const names = [...(loadout.armor[it.sec] || []).map((id) => ARMOR[it.sec].find((a) => a.id === id)?.name),
        ...(loadout.cyber[it.sec] || []).map((id) => `⚙ ${CYBER[it.sec].find((a) => a.id === id)?.name}`)].filter(Boolean);
      it.cap.innerHTML = names.length ? names.join('<br>') : '<i>bare</i>';
      it.el.classList.toggle('grafted', !!loadout.cyber[it.sec]?.length);
    }
    this.armR = armR;
  }

  open() {
    this.init();
    this.on = true;
    const loop = () => { if (!this.on || this.root.closest('[hidden]')) { this.on = false; return; } this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  draw() {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    if (!w || !h || !this.fig) return;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) this.renderer.setSize(w, h, false);
    if (!this.drag && (this.idleT += 1 / 60) > 4) this.turn += 0.0025;
    this.fig.root.rotation.y = Math.PI + this.turn; // model faces -z; show the front
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    const dist = 1.12 / Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) * Math.max(1, 0.62 / this.cam.aspect);
    this.cam.position.set(0, 1.0, dist); this.cam.lookAt(0, 0.92, 0);
    this.fig.root.updateMatrixWorld(true);
    this.renderer.render(this.scene, this.cam);
    // Insets + leader lines.
    const v = new THREE.Vector3(), r = Math.max(44, Math.min(70, w * 0.12));
    let lines = '';
    for (const it of INSETS) {
      const cx = it.fx * w, cy = it.fy * h;
      it.el.style.left = `${cx}px`; it.el.style.top = `${cy}px`; it.el.style.setProperty('--r', `${r}px`);
      it.anchor.getWorldPosition(v);
      const world = v.clone();
      v.project(this.cam);
      const ax = (v.x * 0.5 + 0.5) * w, ay = (-v.y * 0.5 + 0.5) * h;
      const dx = ax - cx, dy = ay - cy, d = Math.hypot(dx, dy) || 1;
      const ex = cx + (dx / d) * r, ey = cy + (dy / d) * r;
      lines += `<line x1="${ex.toFixed(1)}" y1="${ey.toFixed(1)}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}"/><circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="3"/>`;
      // Magnified view: same angle as the main camera, pulled in close on the anchor.
      const dir = this.cam.position.clone().sub(world).normalize();
      this.inCam.position.copy(world).addScaledVector(dir, it.sec === 'torso' ? 1.3 : it.sec === 'head' ? 0.8 : 1.0);
      this.inCam.lookAt(world);
      this.inR.render(this.scene, this.inCam);
      it.ctx.clearRect(0, 0, 176, 176);
      it.ctx.drawImage(this.inR.domElement, 0, 0, 176, 176);
    }
    this.svg.innerHTML = lines;
  }
}

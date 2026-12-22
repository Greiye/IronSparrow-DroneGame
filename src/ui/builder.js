/* Bot Builder: mix and match parts, preview the bot in 3D, see stats, save designs. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SLOTS, PARTS, computeStats, newDesignId, part, loadDesigns } from '../bots/parts.js';
import { buildBotMesh } from '../bots/meshes.js';
import { animateSparrow } from '../bots/sparrowAnim.js';

const KEY = 'skydrone.designs';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
};

function saveCustom(list) { store.set(KEY, JSON.stringify(list.filter((d) => !d.builtin))); }

const $ = (s) => document.querySelector(s);
const clone = (d) => JSON.parse(JSON.stringify(d));

function partStat(p) {
  const bits = [`${p.mass} kg`];
  if (p.range) bits.push(`${p.range} m range`);
  if (p.hp) bits.push(`${p.hp} HP`);
  if (p.capacity) bits.push(`${p.capacity} mAh`);
  if (p.thrust) bits.push(`${p.thrust} N thrust`);
  if (p.engine) bits.push(`${p.engine} N drive`);
  if (p.damage) bits.push(`${p.damage} dmg`);
  if (p.dps) bits.push(`${p.dps} dmg/s`);
  if (p.thermal) bits.push('thermal');
  return bits.join(' · ');
}

export class Builder {
  constructor() {
    this.el = $('#builder');
    this.canvas = $('#b-preview');
    this.renderer = null;
    $('#b-close').addEventListener('click', () => this.close());
    $('#b-save').addEventListener('click', () => this.save(false));
    $('#b-saveas').addEventListener('click', () => this.save(true));
    $('#b-retrofit').addEventListener('click', () => this.retrofitNow());
    $('#b-delete').addEventListener('click', () => this.remove());
    $('#b-name').addEventListener('input', (e) => { this.design.name = e.target.value; $('#b-plate-name').textContent = e.target.value; this.status(); });
  }

  initPreview() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.scene = new THREE.Scene();
    this.scene.environment = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#334455', 1.4));
    const sun = new THREE.DirectionalLight('#ffffff', 2); sun.position.set(2, 4, 3); this.scene.add(sun);
    // Contact shadow so the drawing sits on the sheet.
    const sh = document.createElement('canvas'); sh.width = sh.height = 64;
    const g2 = sh.getContext('2d'), rg = g2.createRadialGradient(32, 32, 2, 32, 32, 32);
    rg.addColorStop(0, 'rgba(0,0,0,.35)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g2.fillStyle = rg; g2.fillRect(0, 0, 64, 64);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; this.scene.add(this.shadow);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
    this.turn = 0.7; this.pitch = 0.42; this.drag = null;
    const view = $('#b-view');
    view.addEventListener('pointerdown', (e) => { if (e.target.closest('.b-call')) return; this.drag = { x: e.clientX, y: e.clientY }; view.setPointerCapture(e.pointerId); });
    view.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      this.turn -= (e.clientX - this.drag.x) * 0.01;
      this.pitch = Math.max(-0.2, Math.min(1.2, this.pitch + (e.clientY - this.drag.y) * 0.006));
      this.drag = { x: e.clientX, y: e.clientY }; this.idleT = 0;
    });
    const up = () => { this.drag = null; };
    view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    view.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.max(0.6, Math.min(1.8, (this.zoom || 1) * (e.deltaY > 0 ? 1.08 : 0.92))); }, { passive: false });
    this.idleT = 0;
  }

  // retrofit: { label, run(design) } when in a game: rebuilds the carried Familiars to this design.
  open(design, { onSave, onClose, retrofit = null }) {
    this.initPreview();
    this.onSave = onSave; this.onClose = onClose; this.retrofit = retrofit;
    this.original = design;
    this.design = clone(design);
    if (this.design.builtin) { this.design.name = `${this.design.name} (custom)`; }
    this.snap = this.key();
    this.el.hidden = false;
    $('#b-name').value = this.design.name;
    $('#b-retrofit').hidden = !retrofit;
    if (retrofit) $('#b-retrofit').textContent = retrofit.label;
    this.renderSlots();
    this.refresh();
    const loop = () => { if (this.el.hidden) return; this.drawPreview(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  key() { return JSON.stringify([this.design.name, this.design.parts]); }
  get dirty() { return this.key() !== this.snap; }
  // Buttons and the status line follow the design's state: a preset can only be saved as a copy,
  // Save lights up only with unsaved changes, Delete only for your own saved designs.
  status() {
    const d = this.design, builtin = !!d.builtin, dirty = this.dirty;
    const st = $('#b-status');
    st.textContent = builtin ? 'Preset: changes are kept as a copy (Save copy or Retrofit).' : dirty ? '● Unsaved changes' : 'Saved.';
    st.classList.toggle('dirty', dirty && !builtin);
    $('#b-save').hidden = builtin;
    $('#b-save').disabled = !dirty;
    $('#b-delete').hidden = builtin;
  }

  close() {
    if (this.dirty && !confirm('Close without saving? Your changes to this design will be lost.')) return;
    this.el.hidden = true;
    this.onClose && this.onClose();
  }

  retrofitNow() {
    if (this.design.builtin || this.dirty) this.save(!!this.design.builtin);
    this.retrofit?.run(clone(this.design));
    this.el.hidden = true;
    this.onClose && this.onClose();
  }

  renderSlots() {
    const wrap = $('#b-slots');
    wrap.innerHTML = '';
    for (const slot of SLOTS) {
      if (slot.id === 'locomotion2') continue; // shown compactly under Locomotion
      const sec = document.createElement('div');
      sec.className = 'slot';
      sec.dataset.slot = slot.id;
      sec.innerHTML = `<h3>${slot.name}${slot.multi ? ` <small>pick up to ${slot.multi}</small>` : ''}</h3>`;
      const cards = document.createElement('div');
      cards.className = 'cards';
      const list = slot.id === 'locomotion2' ? [{ id: '', name: 'None', desc: 'Single form.', mass: 0 }, ...PARTS.locomotion] : PARTS[slot.id];
      for (const p of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'card';
        b.dataset.id = p.id;
        b.dataset.slot = slot.id;
        b.innerHTML = `<b>${p.name}</b><span>${p.desc}</span><em>${partStat(p)}</em>`;
        b.addEventListener('click', () => this.pick(slot, p.id));
        cards.appendChild(b);
      }
      sec.appendChild(cards);
      if (slot.id === 'locomotion') { const tf = document.createElement('div'); tf.id = 'b-transform'; tf.className = 'b-transform'; sec.appendChild(tf); }
      if (slot.multi) { const tc = document.createElement('div'); tc.id = 'b-toolcams'; tc.className = 'checks'; sec.appendChild(tc); }
      wrap.appendChild(sec);
    }
    this.syncCards();
  }

  // Transform: a single "add a second form" chip; the form list appears only once it is added.
  renderTransform() {
    const tf = $('#b-transform');
    if (!tf) return;
    const p = this.design.parts;
    if (p.locomotion2 === p.locomotion) delete p.locomotion2;
    if (!p.locomotion2 && !this.tfOpen) {
      tf.innerHTML = '<button type="button" class="tfchip add">⇄ Add a second form (transform)</button>';
      tf.firstChild.addEventListener('click', () => { this.tfOpen = true; this.renderTransform(); });
      return;
    }
    tf.innerHTML = '<span>Transforms into:</span>' + PARTS.locomotion.filter((l) => l.id !== p.locomotion)
      .map((l) => `<button type="button" class="tfchip" data-id="${l.id}" aria-pressed="${p.locomotion2 === l.id}" title="${l.desc.replace(/"/g, '&quot;')}">${l.name}</button>`).join('')
      + '<button type="button" class="tfchip" data-id="">✕ Remove</button>';
    tf.querySelectorAll('.tfchip').forEach((c) => c.addEventListener('click', () => {
      if (c.dataset.id) p.locomotion2 = c.dataset.id; else { delete p.locomotion2; this.tfOpen = false; }
      this.renderTransform(); this.refresh();
    }));
  }

  pick(slot, id) {
    const parts = this.design.parts;
    if (slot.multi) {
      const list = parts.tools || [];
      const i = list.indexOf(id);
      if (i >= 0) list.splice(i, 1);
      else { list.push(id); while (list.length > slot.multi) list.shift(); }
      parts.tools = list;
    } else if (slot.optional && !id) delete parts[slot.id];
    else parts[slot.id] = id;
    this.syncCards();
    this.refresh();
  }

  syncCards() {
    this.renderTransform();
    const p = this.design.parts;
    document.querySelectorAll('#b-slots .card').forEach((c) => {
      const id = c.dataset.id, v = p[c.dataset.slot];
      const on = Array.isArray(v) ? v.includes(id) : (v || '') === id;
      c.setAttribute('aria-pressed', String(on));
    });
  }

  refresh() {
    // Optional FPV cameras on the selected tools.
    const tc = $('#b-toolcams');
    if (tc) {
      const p = this.design.parts;
      p.toolCams = (p.toolCams || []).filter((id) => (p.tools || []).includes(id));
      tc.innerHTML = (p.tools || []).length ? '<h4>FPV camera attachments (+0.06 kg each)</h4>' + p.tools.map((id) => `<label class="check"><input type="checkbox" data-cam="${id}" ${p.toolCams.includes(id) ? 'checked' : ''}> ${part(id).name} cam</label>`).join('') : '';
      tc.querySelectorAll('input').forEach((c) => c.addEventListener('change', () => {
        const id = c.dataset.cam;
        p.toolCams = c.checked ? [...new Set([...p.toolCams, id])] : p.toolCams.filter((x) => x !== id);
        this.refresh();
      }));
    }
    this.status();
    const s = computeStats(this.design);
    const type = part(this.design.parts.locomotion)?.type;
    const rows = [
      ['Weight', s.mass, 5, `${s.mass.toFixed(2)} kg`],
      s.twr !== undefined ? ['Thrust / weight', s.twr, 4, `${s.twr.toFixed(2)}×`] : ['Acceleration', s.accel || s.topSpeed / 4, 20, s.accel ? `${s.accel.toFixed(1)} m/s²` : '—'],
      ['Top speed', s.topSpeed, 50, `${Math.round(s.topSpeed * 3.6)} km/h`],
      ['Endurance', s.endurance, 14, `${s.endurance.toFixed(1)} min`],
      ['Handling', s.handling, 1.6, `${Math.round(s.handling * 100)}%`],
      ['Armor', s.hp, 160, `${s.hp} HP${s.armor ? ` · ${Math.round(s.armor * 100)}%` : ''}`],
      ['Ram power', s.ram, 8, s.ram.toFixed(1)],
      ['Radio range', s.range, 1500, `${s.range} m`],
    ];
    if (s.stallSpeed) rows.push(['Stall speed', s.stallSpeed, 20, `${Math.round(s.stallSpeed * 3.6)} km/h`]);
    const html = rows.map(([name, v, max, label]) => `<div class="stat"><span>${name}</span><div class="track"><i style="width:${Math.max(2, Math.min(100, (v / max) * 100))}%"></i></div><span class="v">${label}</span></div>`).join('');
    const notes = [
      `<p class="note">${s.floats ? 'Floats in water.' : 'Sinks in water.'}${s.notes ? ' ' + s.notes : ''}</p>`,
      ...s.warnings.map((w) => `<p class="warn">${w}</p>`),
    ].join('');
    $('#b-stats').innerHTML = html + notes;

    if (this.mesh) this.scene.remove(this.mesh.group);
    this.mesh = buildBotMesh(this.design);
    this.scene.add(this.mesh.group);
    const box = new THREE.Box3().setFromObject(this.mesh.group);
    this.radius = box.getSize(new THREE.Vector3()).length() * 0.55 + 0.2;
    const sz = box.getSize(new THREE.Vector3());
    this.shadow.position.y = box.min.y - 0.01;
    this.shadow.scale.set(sz.x * 1.5 + 0.2, sz.z * 1.5 + 0.2, 1);
    this.buildCallouts();
  }

  // Annotated fitting drawing: one label per fitted part, leader line to where it sits on the model.
  buildCallouts() {
    const p = this.design.parts, a = this.mesh.anchors || {};
    const wrap = $('#b-callouts');
    wrap.innerHTML = '';
    $('#b-plate-name').textContent = this.design.name || 'Untitled';
    const list = [];
    const add = (slotId, obj, title, partId, side) => {
      if (!obj || !partId) return;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'b-call';
      el.innerHTML = `${title}<small>${part(partId)?.name || partId}</small>`;
      el.title = `Change ${title.toLowerCase()}`;
      el.addEventListener('click', () => this.focusSlot(slotId));
      wrap.appendChild(el);
      list.push({ el, obj, side, w: 0 });
    };
    add('controller', a.controller, 'Controller', p.controller, 'l');
    add('frame', a.frame, 'Frame', p.frame, 'r');
    add('battery', a.battery, 'Battery', p.battery, 'r');
    add('locomotion', a.locomotion, p.locomotion2 ? `Locomotion ⇄ ${part(p.locomotion2)?.name || ''}` : 'Locomotion', p.locomotion, 'r');
    add('camera', a.camera, 'Camera', p.camera, 'l');
    (p.tools || []).forEach((id, i) => add('tools', a.tools?.[i], `Tool ${i + 1}`, id, i ? 'r' : 'l'));
    this.calls = list;
    this.callW = 0;
  }

  focusSlot(id) {
    const sec = document.querySelector(`#b-slots .slot[data-slot="${id}"]`);
    if (!sec) return;
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    sec.classList.remove('flash'); void sec.offsetWidth; sec.classList.add('flash');
  }

  layoutCallouts(w, h) {
    const svg = $('#b-lines');
    if (!this.calls?.length) { svg.innerHTML = ''; return; }
    if (this.callW !== w) { for (const c of this.calls) c.w = c.el.offsetWidth; this.callW = w; }
    const v = new THREE.Vector3(), pad = 12, top = 24, bot = h - 40;
    for (const c of this.calls) {
      c.obj.getWorldPosition(v).project(this.camera);
      c.ax = (v.x * 0.5 + 0.5) * w; c.ay = (-v.y * 0.5 + 0.5) * h;
    }
    let svgHtml = '';
    for (const side of ['l', 'r']) {
      const col = this.calls.filter((c) => c.side === side).sort((x, y) => x.ay - y.ay);
      if (!col.length) continue;
      // Spread evenly around the anchors' own heights, at least 46 px apart, inside the sheet.
      const gap = 46;
      let ys = col.map((c) => c.ay);
      for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + gap);
      const over = ys[ys.length - 1] - bot;
      if (over > 0) ys = ys.map((y) => y - over);
      for (let i = 0; i < ys.length; i++) ys[i] = Math.max(ys[i], top + i * gap);
      col.forEach((c, i) => {
        const y = ys[i];
        const x = side === 'l' ? pad : w - pad;
        c.el.style.left = `${x}px`; c.el.style.top = `${y}px`;
        c.el.classList.toggle('r', side === 'r');
        const ex = side === 'l' ? pad + c.w + 6 : w - pad - c.w - 6;
        svgHtml += `<line x1="${ex}" y1="${y}" x2="${c.ax.toFixed(1)}" y2="${c.ay.toFixed(1)}"/><circle cx="${c.ax.toFixed(1)}" cy="${c.ay.toFixed(1)}" r="2.6"/>`;
      });
    }
    svg.innerHTML = svgHtml;
  }

  drawPreview() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    // Slow turntable unless the player is turning it by hand (resumes a few seconds after).
    if (!this.drag && (this.idleT += 1 / 60) > 3) this.turn += 0.003;
    const r = this.radius * 2.5 * (this.zoom || 1);
    this.camera.position.set(Math.sin(this.turn) * Math.cos(this.pitch) * r, Math.sin(this.pitch) * r, Math.cos(this.turn) * Math.cos(this.pitch) * r);
    this.camera.lookAt(0, 0, 0);
    for (const p of this.mesh.props) p.rotation[this.mesh.spinAxis] += 0.05;
    if (this.mesh.rig) animateSparrow(this.mesh, { dt: 1 / 60, level: 0.3, alive: true });
    this.renderer.render(this.scene, this.camera);
    this.mesh.group.updateMatrixWorld(true);
    this.layoutCallouts(w, h);
  }

  save(asNew) {
    const list = loadDesigns();
    const d = this.design;
    d.name = ($('#b-name').value || 'My Bot').trim();
    if (asNew || d.builtin || !list.some((x) => x.id === d.id)) { d.id = newDesignId(); delete d.builtin; list.push(d); }
    else list.splice(list.findIndex((x) => x.id === d.id), 1, d);
    saveCustom(list);
    this.original = clone(d);
    $('#b-name').value = d.name;
    this.snap = this.key();
    this.status();
    this.onSave && this.onSave(clone(d));
  }

  remove() {
    if (this.design.builtin || !confirm(`Delete “${this.design.name}”?`)) return;
    const list = loadDesigns().filter((x) => x.id !== this.design.id);
    saveCustom(list);
    this.onSave && this.onSave(clone(PRESETS[0]));
    this.snap = this.key();
    this.close();
  }
}

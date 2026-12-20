/* Field HUD: a minimal on-foot HUD. Compass strip with bearing, objective pips and the postern
   timer at top centre; name, health and stamina as thin bars bottom left; weapon cards bottom right
   (the active weapon large, with its magazine). Shown for hudStyle 'field' while on foot.
   Pure DOM, built once; update() only writes what changed. */
import { HUMAN_WEAPONS } from '../game/human.js';
import { spareBolts } from '../game/magazine.js';

import { FaceMood, epithet as epithetOf } from '../game/profile.js';
import { drawPortrait } from './profileView.js';
import { DIRS, STRIP_W, bearingOf, angDiff, stripX, whiteIfCool } from './compass.js';

const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; parent?.appendChild(e); return e; };
const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };

export class FieldHud {
  constructor() {
    const root = this.root = el('div', '', document.body);
    root.id = 'field-hud';
    root.hidden = true;
    // Compass
    const cp = this.compass = el('div', 'fh-compass', root);
    this.strip = el('div', 'fh-strip', cp);
    this.ticks = [];
    for (let b = 0; b < 360; b += 5) {
      const major = b % 45 === 0, mid = b % 15 === 0;
      const t = el('div', major ? 'fh-tick major' : mid ? 'fh-tick mid' : 'fh-tick', this.strip);
      if (major) el('span', '', t, DIRS[b / 45]);
      this.ticks.push({ b, e: t });
    }
    this.pips = [];
    this.bearing = el('div', 'fh-bearing', cp);
    this.objLine = el('div', 'fh-obj', cp);
    this.timer = el('div', 'fh-timer', cp);
    // Vitals
    const v = el('div', 'fh-vitals', root);
    this.face = el('canvas', 'fh-face', v); this.face.width = this.face.height = 96; this.face.hidden = true;
    this.name = el('div', 'fh-name', v);
    this.hp = el('div', 'fh-bar hp', v, '<i></i>');
    this.st = el('div', 'fh-bar st', v, '<i></i>');
    // Weapon cards
    this.cards = el('div', 'fh-cards', root);
    this.cardEls = [];
    this.big = el('div', 'fh-card big', this.cards, '<b class="slot"></b><b class="nm"></b><div class="ammo"><span class="mag"></span><small></small></div>');
  }

  // The player profile's face (null: none). It reacts to the fight through FaceMood.
  setProfile(character) {
    this.character = character; this.mood = character ? new FaceMood(character) : null; this.expr = null;
    this.face.hidden = !character;
    this.title = character ? epithetOf(character) : '';
  }

  hide() { if (!this.root.hidden) this.root.hidden = true; }

  update(game) {
    const h = game.human, cam = game.camera;
    if (!h || !cam) return this.hide();
    if (this.root.hidden) this.root.hidden = false;
    // ---- compass ----
    const f = cam.getWorldDirection(this._v ||= cam.position.clone());
    const heading = bearingOf(f.x, f.z);
    for (const t of this.ticks) {
      const x = stripX(t.b, heading);
      const on = x !== null;
      if (t.e.hidden === on) t.e.hidden = !on;
      if (on) t.e.style.transform = `translateX(${x.toFixed(1)}px)`;
    }
    setText(this.bearing, String(Math.round(heading) % 360).padStart(3, '0'));
    // Objective pips: mission markers, the open postern, your Sparrow.
    const pts = [];
    for (const m of game.mission?.markers?.() || []) pts.push({ p: m.pos, c: m.color || '#f2b544', label: m.label, obj: true });
    for (const g of game.world?.gates || []) if (game.exitOpen && g.side === game.exitSide) pts.push({ p: g.pos, c: '#7cf3ff', label: 'Postern', obj: true });
    if (game.controlMode !== 'drone' && game.bot?.alive) pts.push({ p: game.bot.pos, c: '#e8e2d4', label: 'Sparrow' });
    let nearest = null;
    pts.forEach((q, i) => {
      const dx = q.p.x - cam.position.x, dz = q.p.z - cam.position.z, d = Math.hypot(dx, dz);
      let pe = this.pips[i];
      if (!pe) { pe = this.pips[i] = el('div', 'fh-pip', this.compass, '<i></i><span></span>'); }
      const x = stripX(bearingOf(dx, dz), heading);
      // Off the strip: pin to the nearer end so you know which way to turn.
      const px = x ?? (angDiff(bearingOf(dx, dz), heading) < 0 ? -STRIP_W / 2 : STRIP_W / 2);
      pe.style.transform = `translateX(${px.toFixed(1)}px)`;
      pe.style.setProperty('--c', whiteIfCool(q.c));
      pe.classList.toggle('edge', x === null);
      setText(pe.lastChild, `${Math.round(d)}m`);
      if (pe.hidden) pe.hidden = false;
      if (q.obj && (!nearest || d < nearest.d)) nearest = { d, label: q.label };
    });
    for (let i = pts.length; i < this.pips.length; i++) if (!this.pips[i].hidden) this.pips[i].hidden = true;
    setText(this.objLine, nearest ? `${nearest.label}  ${Math.round(nearest.d)}m` : '');
    // Timer: the open postern's window, else none.
    const left = game.exitOpen && game.exitUntil ? Math.max(0, (game.exitUntil - performance.now()) / 1000) : null;
    const tt = game.huntOn ? 'HUNTED' : left === null ? '' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    setText(this.timer, tt);
    this.timer.classList.toggle('low', !!game.huntOn || (left !== null && left < 20));
    // ---- vitals ----
    setText(this.name, `${game.pilotName || 'Falconer'}${this.title ? ` ${this.title}` : ''}`);
    if (this.mood) {
      const now = performance.now(), dt = Math.min(0.25, (now - (this.lastT || now)) / 1000); this.lastT = now;
      const ex = this.mood.update(dt, { hp: h.hp, maxHp: h.maxHp || 100, kills: game.stats?.kills || 0 });
      if (ex !== this.expr) { this.expr = ex; drawPortrait(this.face, this.character, ex); h.model?.setExpression?.(ex); }
    }
    const hpF = Math.max(0, h.hp / (h.maxHp || 100));
    this.hp.firstChild.style.width = `${(hpF * 100).toFixed(1)}%`;
    this.hp.classList.toggle('low', hpF < 0.35);
    const st = h.st, sv = st ? st.v / Math.max(1, st.max) : 1;
    this.st.firstChild.style.width = `${(sv * 100).toFixed(1)}%`;
    this.st.classList.toggle('low', !!st?.winded || sv < 0.3);
    // ---- weapon cards ----
    const list = h.weapons || [];
    const W = (k) => (h.W ? h.W(k) : HUMAN_WEAPONS[k]) || { name: k };
    const key = list.join(',') + '|' + h.weapon;
    if (key !== this._wkey) {
      this._wkey = key;
      this.cardEls.forEach((c) => c.remove());
      this.cardEls = list.map((k, i) => {
        if (k === h.weapon) return null;
        const c = el('div', 'fh-card', null, `<b class="slot">${i + 1}</b><span>${W(k).name}</span>`);
        this.cards.insertBefore(c, this.big);
        return c;
      }).filter(Boolean);
      if (h.grenades !== undefined) { const g = el('div', 'fh-card util', null, '<b class="slot">G</b><span class="gren"></span>'); this.cards.insertBefore(g, this.big); this.cardEls.push(g); this.grenEl = g.lastChild; }
      this.big.querySelector('.slot').textContent = String(list.indexOf(h.weapon) + 1);
      this.big.querySelector('.nm').textContent = W(h.weapon).name;
    }
    if (this.grenEl) setText(this.grenEl, `Grenade ×${h.grenades}`);
    const Wc = W(h.weapon), a = h.ammo?.[h.weapon];
    let mag = '', res = '';
    if (Wc.gadget) mag = `${Math.round(game.deck?.battery ?? 100)}%`;
    else if (a && h.reloading > 0) { mag = '··'; res = 'reloading'; }
    else if (a && Number.isFinite(a.mag)) { mag = String(a.mag).padStart(2, '0'); res = String(a.mags ? spareBolts(a) : a.reserve ?? ''); }
    else mag = '—';
    setText(this.big.querySelector('.mag'), mag);
    setText(this.big.querySelector('small'), res);
  }
}

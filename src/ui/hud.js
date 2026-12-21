import { setWatch } from '../game/viewmodel.js';
/* In-game HUD for both the human operator and the drone. */
import * as THREE from 'three';
import { sfx } from '../core/audio.js';
import { HUMAN_WEAPONS, BODY_PARTS } from '../game/human.js';
import { glyph } from '../core/input.js';
import { magFeel, spareBolts, spareSummary } from '../game/magazine.js';
import { woundSummary } from '../game/wounds.js';

const RELOAD_WORD = { empty: 'RELOADING', tactical: 'SWAPPING MAGAZINE', fast: 'DROPPING MAGAZINE', thumb: 'THUMBING BOLTS IN', legacy: 'RELOADING' };
import { ALERT_NAMES } from '../ai/alert.js';
import { whiteIfCool } from './compass.js';

const $ = (s) => document.querySelector(s);
const DEG = Math.PI / 180;

// Dated the Free Folk way: Unending years, and the year of the Sparrows. Flown out of a named Eyrie.
const EYRIES = ['Kestrel Loft', 'Gorse Eyrie', 'Cinder Mews', 'Highwater Eyrie', 'Rook Tower', 'Saltmarsh Perch', 'Lantern Hill Eyrie', 'Brackenfold'];
export const eyrieName = (game) => EYRIES[(((game?.world?.seed ?? 1) | 0) >>> 0) % EYRIES.length];
function eyrieDate(game) {
  const seed = ((game?.world?.seed ?? 1) | 0) >>> 0, day = 1 + (seed % 28) + (game?.mapIndex || 0);
  const ord = (n) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
  return `${ord(day)} day · 150 AU · 31st year of the Sparrows · flown out of ${EYRIES[seed % EYRIES.length]}`;
}

export class Hud {
  constructor() {
    this.readouts = [];
    this.pool = [];
    this.frame = 0;
    this.toastTimer = 0;
    this.lock = null;
  }

  setupDrone(bot) {
    const box = $('#readouts');
    box.innerHTML = '';
    const names = ['SPD', 'ALT', 'BAT', 'SIG'];
    if (bot.air) names.splice(2, 0, 'THR', 'CAM');
    this.readouts = names.map(() => {
      const d = document.createElement('div');
      d.className = 'readout';
      d.innerHTML = '<span class="lbl"></span><span class="val"></span><span class="unit"></span>';
      box.appendChild(d);
      return d;
    });
    const tp = $('#tools-panel');
    tp.innerHTML = '';
    this.toolEls = bot.tools.map((t, i) => {
      const d = document.createElement('div');
      d.className = 'tool';
      d.innerHTML = `<span>${glyph('drone', i === 0 ? 'fire1' : 'fire2', this.device)} ${t.part.name}</span><b></b>`;
      tp.appendChild(d);
      return d.querySelector('b');
    });
    const air = bot.air;
    this.droneSticks = air ? ['THROTTLE / YAW', 'PITCH / ROLL'] : ['STEER', 'GAS / BRAKE'];
    this.droneAir = air;
  }

  setMode(game) {
    const drone = game.controlMode === 'drone' && game.bot;
    document.body.classList.toggle('mode-drone', !!drone);
    document.body.classList.toggle('mode-human', !drone);
    $('#readouts').hidden = !drone;
    $('#tools-panel').hidden = !drone;
    $('#human-hud').hidden = !!drone;
    $('#pip-frame').hidden = !(drone && (game.bot.mesh.pipMount || game.bot.mesh.tools.some((t) => t.cam)));
    const [l, r] = drone ? this.droneSticks : ['MOVE', 'LOOK'];
    $('#stick-l span').textContent = l;
    $('#stick-r span').textContent = r;
    $('#btn-action').hidden = !drone || this.droneAir;
    $('#btn-jump').hidden = !!drone;
    for (const id of ['#btn-aim', '#btn-reload', '#btn-crouch', '#btn-use', '#btn-heal', '#btn-kit']) $(id).hidden = !!drone;
    for (const id of ['#btn-heat', '#btn-boost']) $(id).hidden = !drone;
    $('#btn-transform').hidden = !(drone && game.bot.loco2Id);
    $('#btn-fire1').textContent = drone ? '①' : '✛';
    $('#btn-fire2').textContent = drone ? '②' : '●';
  }

  // Rebel name tags (Yeoman 2, Longshot 1, …) for rebels close to you and in view.
  npcTags(game) {
    const el = this.tagEl || (this.tagEl = document.getElementById('npc-tags'));
    const h = game.human;
    const on = h?.alive && !(h.machine && game.redVision) && game.controlMode !== 'drone';
    if (!on) { if (el.childElementCount) el.innerHTML = ''; return; }
    if (this.frame % 3) return;
    const cam = game.camera, v = new THREE.Vector3(), out = [];
    for (const m of game.mercs?.list || []) {
      if (!m.alive) continue;
      const d = m.pos.distanceTo(cam.position);
      if (d > 35) continue;
      v.copy(m.pos).setY(m.pos.y + 2.1).project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
      out.push(`<span style="left:${((v.x + 1) / 2 * innerWidth).toFixed(0)}px;top:${((1 - v.y) / 2 * innerHeight).toFixed(0)}px;opacity:${(1 - d / 40).toFixed(2)}">${m.name}</span>`);
      if (out.length >= 10) break;
    }
    el.innerHTML = out.join('');
  }

  // Red machine-vision overlay: a scrolling readout and target boxes on humans in view.
  machineVision(game) {
    const el = this.tvEl || (this.tvEl = document.getElementById('tvision'));
    const h = game.human, on = !!(h?.alive && h.machine && game.redVision && game.controlMode !== 'drone');
    if (el.hidden === on) el.hidden = !on;
    if (!on) return;
    const cam = game.camera, now = performance.now();
    const T = [];
    for (const m of game.mercs?.list || []) if (m.alive) T.push({ p: m.pos, id: '', role: m.name.toUpperCase(), hostile: true });
    for (const [id, rh] of game.net?.humans || []) if (rh.alive && rh.side !== 'machine') T.push({ p: rh.position, id: 'P' + String(id).slice(0, 4), role: 'FALCONER', hostile: true });
    const boxes = [];
    const v = new THREE.Vector3(), w = innerWidth, hh = innerHeight;
    for (const t of T) {
      const d = t.p.distanceTo(cam.position);
      if (d > 140) continue;
      v.copy(t.p).setY(t.p.y + 1.85).project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      const top = (1 - v.y) / 2 * hh, x = (v.x + 1) / 2 * w;
      v.copy(t.p).project(cam);
      const bot = (1 - v.y) / 2 * hh, ht = Math.max(14, bot - top);
      boxes.push({ x, top, ht, d, t });
      if (boxes.length >= 8) break;
    }
    const wrap = el.lastElementChild;
    wrap.innerHTML = boxes.map((b) => `<div class="tv-box" style="left:${(b.x - b.ht * 0.3).toFixed(0)}px;top:${b.top.toFixed(0)}px;width:${(b.ht * 0.6).toFixed(0)}px;height:${b.ht.toFixed(0)}px"><span>${b.t.role}${b.t.id ? ' ' + b.t.id : ''} · ${b.d.toFixed(0)}M</span></div>`).join('');
    if (!this.tvT || now - this.tvT > 450) {
      this.tvT = now;
      const near = boxes.length ? boxes.reduce((a, b) => (a.d < b.d ? a : b)) : null;
      const hex = () => Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, '0');
      el.firstElementChild.textContent = [
        `SCAN ${hex()}-${hex()}`, `CHASSIS ${Math.round(h.hp / h.maxHp * 100)}%`,
        `TARGETS IN VIEW: ${boxes.length}`,
        near ? `PRIORITY: ${near.t.role}` : 'PRIORITY: NONE',
        near ? `RANGE ${near.d.toFixed(1)} M` : 'SWEEPING…',
        near ? `THREAT ${near.d < 30 ? 'HIGH' : near.d < 70 ? 'MODERATE' : 'LOW'}` : '',
        `${hex()} ${hex()} ${hex()}`,
      ].join('\n');
    }
  }

  update(game) {
    this.frame++;
    this.device = game.input.device;
    const bot = game.bot, h = game.human;
    const drone = game.controlMode === 'drone' && bot;
    if (this.frame % 3 === 0) {
      if (drone) { this.droneReadouts(game, bot); if (this._breath) this._breath.hidden = true; if (this._stam) this._stam.hidden = true; }
      else if (h) this.humanReadouts(game, h);
      this.droneChip(game);
      this.objectives(game);
      $('#money').textContent = `${game.money} ⛁`;
      this.partsHud(game);
      this.detection(game);
    }
    this.markers(game);
    this.intrusion(game);
    this.machineVision(game);
    this.npcTags(game);
    if (this.frame % 10 === 0) {
      const el = document.getElementById('alert-chip');
      const lvl = game.alert && game.human ? Math.floor(game.alert.level(game.human.pos)) : 0;
      if (el.hidden !== (lvl === 0)) el.hidden = lvl === 0;
      const txt = `AREA: ${ALERT_NAMES[lvl]}`;
      if (lvl && el.textContent !== txt) { el.textContent = txt; el.className = `l${lvl}`; }
    }
  }

  droneReadouts(game, bot) {
    const sp = Math.round(Math.hypot(bot.preVel.x, bot.preVel.y, bot.preVel.z) * 3.6);
    const vals = [['SPD', sp, 'km/h'], ['ALT', game.agl === null ? '—' : Math.max(0, Math.round(game.agl)), 'm']];
    if (bot.air) vals.push(['THR', Math.round(Math.abs(bot.loco.thr ?? bot.loco.level ?? 0) * 100), '%']);
    // Camera uptilt (Liftoff-style): always in the OSD, plus a big centre readout while it changes.
    const tiltDeg = Math.round((game.gimbal || 0) * 180 / Math.PI);
    if (bot.air) vals.push(['CAM', `${tiltDeg > 0 ? '↑' : tiltDeg < 0 ? '↓' : ''}${Math.abs(tiltDeg)}`, '°']);
    if (tiltDeg !== this._tiltDeg) {
      const el = $('#cam-tilt');
      if (this._tiltDeg !== undefined && el) { el.textContent = `CAMERA ANGLE  ${tiltDeg}°`; el.hidden = false; clearTimeout(this._tiltT); this._tiltT = setTimeout(() => { el.hidden = true; }, 1200); }
      this._tiltDeg = tiltDeg;
    }
    const bat = Math.round((bot.energy / bot.stats.energy) * 100);
    vals.push(['BAT', bat, bot.charging ? '⚡' : '%']);
    vals.push(['SIG', Math.max(0, Math.round((1 - bot.signalRatio) * 100)), '%']);
    vals.forEach(([l, v, u], i) => {
      const r = this.readouts[i];
      if (!r) return;
      r.children[0].textContent = l; r.children[1].textContent = v; r.children[2].textContent = u;
      r.classList.toggle('warn-r', (l === 'BAT' && v < 20) || (l === 'SIG' && v < 15));
    });
    $('#bar-hp').style.width = `${Math.max(0, (bot.hp / bot.maxHp) * 100)}%`;
    $('#bar-bat').style.width = `${Math.max(0, bat)}%`;
    $('#bar-bat').parentElement.hidden = false;
    bot.tools.forEach((t, i) => { if (this.toolEls[i]) this.toolEls[i].textContent = t.hud(); });
    const bits = [bot.design.name.toUpperCase(), game.camMode === 'fpv' ? 'FPV' : 'CHASE'];
    if (bot.type === 'quad') bits.push(game.flightMode.toUpperCase());
    if (game.heatOn) bits.push(game.blackHot ? 'BLACK-HOT' : 'WHITE-HOT');
    if (bot.pos.y < game.world.waterLevelAt(bot.pos.x, bot.pos.z) - 0.25) bits.push('UNDERWATER');
    if (bot.tetherCause) bits.push({ stone: 'STONE DAMPS TETHER', hall: 'WALLS DAMP TETHER', water: 'WATER DAMPS TETHER', canopy: 'CANOPY DAMPS TETHER', vault: 'VAULT SMOTHERS TETHER: SPOOL FIBRE AT THE DUCT', 'WITCH-STATIC': 'WITCH-STATIC DROWNS TETHER' }[bot.tetherCause]);
    if (bot.empT > 0) bits.push('EMP!');
    else if (!bot.powered && bot.alive) bits.push('BATTERY DEAD');
    if (bat < 20) bits.push('RTB');
    $('#h-mode').textContent = bits.join(' · ');
    $('#signal-lost').hidden = !bot.lost || !bot.alive;
    $('#reticle').className = 'reticle';
    $('#reticle').hidden = game.camMode !== 'fpv';
    $('#warn').hidden = !this.incoming(game, bot);
  }

  /* Wrist watch: LCD time + compass tape with cardinal points; points at the open postern.
     Diegetic HUD: raised when you check (I / ◔) or when the postern opens; otherwise always on. */
  watch(game, h, visible) {
    const now = performance.now();
    { // The watch on the operator's left wrist (first-person arms) always runs.
      const base = { day: 10, dusk: 19, night: 1, fog: 6 }[game.world?.time] ?? 12;
      const mins = Math.floor((now - (game.stats?.start || now)) / 1000);
      const hh = (base + Math.floor(mins / 60)) % 24, mm = mins % 60;
      const left = game.exitOpen ? Math.max(0, (game.exitUntil - now) / 1000) : 0;
      setWatch(((-h.yaw * 180 / Math.PI) % 360 + 360) % 360, `${String(hh).padStart(2, '0')}${Math.floor(now / 500) % 2 ? ':' : ' '}${String(mm).padStart(2, '0')}`, game.exitOpen ? (game.huntOn ? 'HUNT' : `EXIT ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`) : `WARD ${(game.mapIndex || 0) + 1}/5`);
    }
    if (!visible) return;
    if (now - (this._watchDraw || 0) < 66) return;
    this._watchDraw = now;
    const el = this._w ||= { lcd: $('#watch .w-tape'), card: $('#watch .w-card'), deg: $('#watch .w-deg'), time: $('#watch .w-time'), sub: $('#watch .w-sub') };
    const hd = ((-h.yaw * 180 / Math.PI) % 360 + 360) % 360; // north = -z, bearings clockwise
    const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const card = names[Math.round(hd / 45) % 8];
    const rel = (b) => ((b - hd + 540) % 360) - 180;
    let tape = '';
    for (let b = 0; b < 360; b += 15) {
      const d = rel(b);
      if (Math.abs(d) > 62) continue;
      const x = 50 + (d / 62) * 50;
      tape += b % 45 === 0 ? `<b style="left:${x.toFixed(1)}%">${names[b / 45]}</b>` : `<i style="left:${x.toFixed(1)}%"></i>`;
    }
    let sub = `WARD ${(game.mapIndex || 0) + 1}/5`;
    const gate = game.exitOpen && game.world?.gates?.find((g) => g.side === game.exitSide);
    if (gate) {
      const brg = ((Math.atan2(gate.pos.x - h.pos.x, -(gate.pos.z - h.pos.z)) * 180 / Math.PI) + 360) % 360;
      const d = rel(brg), dist = Math.round(Math.hypot(gate.pos.x - h.pos.x, gate.pos.z - h.pos.z));
      tape += `<u style="left:${(50 + Math.max(-1, Math.min(1, d / 62)) * 50).toFixed(1)}%">${Math.abs(d) > 62 ? (d < 0 ? '◄' : '►') : '▼'}</u>`;
      const left = Math.max(0, (game.exitUntil - now) / 1000);
      sub = `${game.huntOn ? 'HUNT' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`} ${names[Math.round(brg / 45) % 8]} ${dist}m`;
    }
    // In-world clock: the hour follows the mission's light, minutes tick with mission time.
    const base = { day: 10, dusk: 19, night: 1, fog: 6 }[game.world?.time] ?? 12;
    const mins = Math.floor((now - (game.stats?.start || now)) / 1000); // one game-minute per second
    const hh = (base + Math.floor(mins / 60)) % 24, mm = mins % 60;
    const t = `${String(hh).padStart(2, '0')}${Math.floor(now / 500) % 2 ? ':' : ' '}${String(mm).padStart(2, '0')}`;
    el.lcd.innerHTML = tape;
    if (el.card.textContent !== card) el.card.textContent = card;
    el.deg.textContent = `${String(Math.round(hd) % 360).padStart(3, '0')}°`;
    el.time.textContent = t;
    if (el.sub.textContent !== sub) el.sub.textContent = sub;
  }

  humanReadouts(game, h) {
    const W = h.W ? h.W(h.weapon) : HUMAN_WEAPONS[h.weapon], a = h.ammo[h.weapon];
    $('#hh-weapon').textContent = (W.bolt && game.crossbow ? `${W.name} · ${game.crossbow.label()}` : W.name).toUpperCase();
    // Breath: a thin bar that shows only while it is being spent or coming back.
    let br = this._breath;
    if (!br) { br = this._breath = document.createElement('div'); br.id = 'breath'; br.innerHTML = '<i></i><span>BREATH</span>'; document.body.appendChild(br); }
    const bv = h.breath ?? 1;
    br.hidden = bv >= 0.999 || !h.alive;
    if (!br.hidden) { br.firstChild.style.width = `${Math.round(bv * 100)}%`; br.classList.toggle('low', bv < 0.3); }
    const now = performance.now(), dg = game.diegetic;
    // Stamina: a bar on the classic HUD while it is not full. Diegetic shows none: you hear yourself
    // breathe and see the sights sway.
    let sb = this._stam;
    if (!sb) { sb = this._stam = document.createElement('div'); sb.id = 'stamina'; sb.innerHTML = '<i></i><span>STAMINA</span>'; document.body.appendChild(sb); }
    const st = h.st, sv = st ? st.v / Math.max(1, st.max) : 1;
    sb.hidden = dg || !st || sv >= 0.999 || !h.alive;
    if (!sb.hidden) { sb.firstChild.style.width = `${Math.round(sv * 100)}%`; sb.classList.toggle('low', !!st.winded || sv < 0.3); }
    // Diegetic: the ammo readout is a mag check (estimate, like feeling the magazine), shown when you
    // check (I), reload or switch weapons; the body diagram when you check, get hit or patch up.
    const wk = h.weapon + (h.reloading > 0 ? 'r' : '');
    if (wk !== this._wk) { if (this._wk !== undefined) this.ammoT = now + 2600; this._wk = wk; }
    if (game.checkT && game.checkT !== this._checkT) { this._checkT = game.checkT; this.ammoT = this.bodyT = this.objT = this.watchT = now + 4500; }
    const ex = `${!!game.exitOpen}${!!game.huntOn}`;
    if (ex !== this._ex) { if (this._ex !== undefined && game.exitOpen) { this.watchT = now + 5000; game.checkT = now; } this._ex = ex; }
    if (h.medkits !== this._med) { if (this._med !== undefined) this.bodyT = now + 2500; this._med = h.medkits; }
    if (game.money !== this._money) { if (this._money !== undefined) this.moneyT = now + 2500; this._money = game.money; }
    let ammo;
    if (W.gadget) ammo = `BATT ${Math.round(game.deck?.battery ?? 100)}%`;
    else if (h.reloading > 0) ammo = RELOAD_WORD[h.plan?.kind] || 'RELOADING';
    else if (!dg) ammo = a.mags ? `${a.mag} | ${spareBolts(a)}<small>${spareSummary(a, W.mag)}</small>` : `${a.mag} | ${a.reserve}`;
    else if (a.mags) {
      // Holding reload checks the magazine: a feel at once, the exact count once you have counted.
      const est = h.magKnown ? `${a.mag} in the magazine` : magFeel(a.mag, W.mag);
      const sub = h.packing ? `packing spares · ${spareSummary(a, W.mag)}` : h.checkHold > 0 && !h.magKnown ? 'counting…' : spareSummary(a, W.mag);
      ammo = `${est}<small>${sub}</small>`;
    } else {
      const mags = Math.round(a.reserve / W.mag);
      ammo = `${magFeel(a.mag, W.mag)}<small>${mags > 0 ? `~${mags} mag${mags > 1 ? 's' : ''} left` : a.reserve > 0 ? 'a few bolts left' : 'no spare ammo'}</small>`;
    }
    const ae = $('#hh-ammo');
    if (ae.innerHTML !== ammo) ae.innerHTML = ammo;
    const show = (sel, on) => { const el = $(sel); if (el.classList.contains('show') !== on) el.classList.toggle('show', on); };
    if (h.checkHold > 0) this.ammoT = now + 2500; // the readout stays a moment after a magazine check
    show('#human-hud', now < (this.ammoT || 0));
    show('#body-hud', now < (this.bodyT || 0));
    show('#objectives', now < (this.objT || 0));
    show('#money', now < (this.moneyT || 0));
    // One watch: in first person on foot it is the one on your wrist (I raises it); the 2D one is for 3rd person.
    const wristFP = !game.thirdPerson && !h.vehicle;
    if ($('#watch').hidden !== wristFP) $('#watch').hidden = wristFP;
    show('#watch', now < (this.watchT || 0));
    this.watch(game, h, !dg || now < (this.watchT || 0));
    $('#hh-gren').textContent = '● '.repeat(h.grenades).trim() || '—';
    { const kt = h.kit && game.gadgets ? `${game.gadgets.label(h)}${game.gadgets.craftT > 0 ? ` · making ${Math.round(game.gadgets.craftT / 1.6 * 100)}%` : ''}` : ''; const ke = $('#hh-kit'); if (ke.textContent !== kt) ke.textContent = kt; }
    $('#bar-hp').style.width = `${Math.max(0, h.hp)}%`;
    $('#bar-bat').parentElement.hidden = true;
    this.bodyParts(h);
    const bits = [game.pilotName.toUpperCase(), 'FALCONER'];
    if (h.flashlight) bits.push('LIGHT');
    if (game.thirdPerson) bits.push('3RD PERSON');
    $('#h-mode').textContent = bits.join(' · ');
    $('#signal-lost').hidden = true;
    const r = $('#reticle');
    const hide = h.ads > 0.6 || !h.alive || !!h.vehicle || h.freeAim; // bodycam aim: no crosshair, read the muzzle
    if (r.hidden !== hide) r.hidden = hide;
    if (!r.classList.contains('cross')) r.className = 'reticle cross';
    const spread = (h.ads > 0.5 ? W.adsSpread : W.spread) + h.bloom + (h.vel.length() > 1 ? 0.8 : 0);
    const gap = `${Math.round(8 + spread * 7)}px`;
    if (gap !== this._gap) { this._gap = gap; r.style.setProperty('--gap', gap); }
    // 3rd person: the shot leaves the gun, not the camera. When the gun's own line to the crosshair
    // point is cut by cover, say so (checked ten times a second, render side only).
    if ((this._blkT = (this._blkT || 0) - 1) <= 0) {
      this._blkT = 6;
      const blocked = !hide && !h._fp && !!h.aimBlockedAt && !W.gadget && h.aimBlockedAt(h.aimPoint(W.range));
      if (r.classList.contains('blocked') !== blocked) r.classList.toggle('blocked', blocked);
    }
    $('#warn').hidden = true;
  }

  // Body diagram: green → yellow → orange by part health, blinking red when crippled; a red rim for a
  // bleed (pulsing when heavy), a dashed rim for a broken limb. Under it: the wounds and your dressings.
  bodyParts(h) {
    this.partEls ||= Object.fromEntries(Object.keys(BODY_PARTS).map((k) => [k, document.getElementById(`bp-${k}`)]));
    const w = h.wounds;
    if (w) {
      const sum = woundSummary(w), m = h.meds || {};
      const txt = `${sum ? `${sum}\n` : ''}Bandages ${m.bandage ?? 0} · Tourniquets ${m.tourniquet ?? 0} · Splints ${m.splint ?? 0} · Physick ${h.medkits || 0}`;
      const ce = document.getElementById('body-cond');
      if (ce && ce.textContent !== txt) ce.textContent = txt;
      if (sum !== this._wsum) { if (sum && sum.length > (this._wsum || '').length) this.bodyT = performance.now() + 3500; this._wsum = sum; }
    }
    if (h.lastHit) { this.hitPart = h.lastHit; this.hitT = performance.now(); this.bodyT = this.hitT + 2500; h.lastHit = null; }
    const recent = performance.now() - (this.hitT || 0) < 400;
    for (const [k, el] of Object.entries(this.partEls)) {
      const f = h.parts[k] / BODY_PARTS[k].max;
      const ar = h.armor?.[k];
      const s = w?.[k];
      const cls = (f <= 0 ? 'out' : f < 0.35 ? 'bad' : f < 0.7 ? 'hurt' : '') + (s?.bleed ? ` bleed${s.bleed}` : '') + (s?.fracture ? ' broken' : '') + (ar?.max ? (ar.dur > 0 ? ' armored' : ' armored worn') : '') + (recent && (this.hitPart === k || this.hitPart === 'blast' || (this.hitPart === 'legs' && k.startsWith('leg'))) ? ' hit' : '');
      if (el.getAttribute('class') !== cls) el.setAttribute('class', cls);
    }
  }

  intrusion(game) {
    const el = document.getElementById('intrusion'), hop = document.getElementById('btn-hop');
    const bot = game.bot, i = game.intrusion, hj = bot?.hijackT > 0;
    const show = !!(bot?.alive && (i || hj));
    if (el.hidden === show) el.hidden = !show;
    if (hop.hidden === show) hop.hidden = !show;
    if (!show) return;
    const k = document.body.classList.contains('touch') ? '⌁' : '<kbd>J</kbd>';
    el.innerHTML = hj ? `✖ SPARROW HIJACKED ${Math.ceil(bot.hijackT)}s — ${k} FREQUENCY HOP` : `⚠ UNAUTHORIZED UPLINK — ${k} FREQUENCY HOP<i style="width:${Math.max(0, (i.t / i.max) * 100).toFixed(0)}%"></i>`;
  }

  droneChip(game) {
    const el = $('#drone-chip');
    const touch = document.body.classList.contains('touch');
    const k = touch ? '⇄' : glyph('common', 'deploy', this.device);
    let t;
    const hg = game.hangar, kl = touch ? '⇪' : glyph('common', 'launch', this.device);
    if (!game.bot || game.bot.deadBattery) t = hg?.ready && !hg.busy ? `${hg.status(game.atBench)} — ${k} hood up & launch` : (hg ? hg.status(game.atBench) : 'NO SPARROW');
    else if (game.controlMode === 'drone') t = `PILOTING — ${k} hood down`;
    else t = `SPARROW ${Math.round((game.bot.energy / game.bot.stats.energy) * 100)}% — ${k} hood up`;
    if (game.bot && !game.bot.deadBattery && hg) t += ` · ${hg.status(game.atBench)}${hg.ready && !hg.busy ? ` · ${kl} launch another` : ''}`;
    if (game.controlMode !== 'drone') t += ` · hold ${k} redesign`;
    if (el.innerHTML !== t) el.innerHTML = t;
  }

  partsHud(game) {
    const el = $('#parts-hud'), bot = game.bot;
    const show = game.controlMode === 'drone' && bot;
    el.hidden = !show;
    if (game.human) $('#hh-parts').textContent = `Scrap: ${game.human.spareParts} · ✚ ${game.human.medkits || 0}`;
    if (!show) return;
    const name = { wheels: 'W', moto: 'W', quad: 'M', treads: 'T', avian: 'WG' }[bot.type] || (bot.mesh.legs?.length ? 'L' : 'P');
    const cls = (v) => (v <= 0 ? 'bad' : v < 50 ? 'warn' : v >= 99.5 ? 'ok' : '');
    const html = `<span class="${cls((bot.hp / bot.maxHp) * 100)}">FRAME ${Math.max(0, Math.round((bot.hp / bot.maxHp) * 100))}%</span>`
      + bot.parts.motors.map((v, i) => `<span class="${cls(v)}">${name}${bot.parts.motors.length > 1 ? i + 1 : ''} ${v <= 0 ? '✗' : Math.round(v) + '%'}</span>`).join('')
      + `<span class="${cls(bot.parts.camera)}">CAM ${Math.round(bot.parts.camera)}%</span>`;
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  // How aware the nearest machine is of you (host/solo knows the AI state).
  detection(game) {
    const el = $('#detect');
    const key = (game.controlMode === 'drone' ? 'bot' : 'human') + game.selfId;
    let best = 0;
    for (const e of game.enemies?.list || []) if (e.aw && e.aw[key] > best) best = e.aw[key];
    el.hidden = best < 0.05;
    el.firstChild.style.height = `${Math.min(100, best * 100)}%`;
    el.classList.toggle('spotted', best >= 1);
  }

  objectives(game) {
    const m = game.mission;
    const el = $('#objectives');
    if (!m) { el.hidden = true; return; }
    el.hidden = false;
    let extra = '';
    extra = `<div class="ob-meta">Ward ${(game.mapIndex || 0) + 1} of 5 · bounty ${game.missionReward?.() ?? ''} silver</div>`
      + (game.exitOpen ? `<div class="ob-exit">${m.done ? '' : ''}${game.huntOn ? 'HUNTED — ' : ''}Postern open: ${game.exitSide.toUpperCase()} gate</div>` : '');
    const html = `<b>${m.T.icon} ${m.name}</b>${m.lines().map((l) => `<div>${l}</div>`).join('')}${extra}`;
    if (el.innerHTML !== html) {
      // Diegetic HUD: objectives surface when something changes (the radio), then fade.
      const head = html.replace(/\d+/g, '#');
      if (head !== this._objHead) { this._objHead = head; this.objT = performance.now() + 7000; }
      el.innerHTML = html;
    }
  }

  // Is any machine aiming at this drone? (Target Identifier only.)
  incoming(game, bot) {
    if (!bot.hasTargeting) return false;
    for (const e of game.enemies?.list || []) {
      if (e.anim.aim < 0.5) continue;
      const to = bot.pos.clone().sub(e.position);
      if (to.length() > 200) continue;
      to.y = 0;
      if (e.forward.angleTo(to.normalize()) < 15 * DEG) return true;
    }
    return false;
  }

  reveal(ms = 3500) { this.revealT = performance.now() + ms; }

  // Screen-space markers: enemies (Target Identifier), team, objectives, operator.
  markers(game) {
    const cam = game.camera, w = innerWidth, h = innerHeight;
    const marks = [];
    const bot = game.bot, drone = game.controlMode === 'drone' && bot;
    this.lock = null;
    if (drone && bot.hasTargeting) {
      let best = 40;
      for (const e of game.enemies?.list || []) {
        const d = e.position.distanceTo(cam.position);
        if (d > 400) continue;
        const m = { p: e.center.setY(e.center.y + (e.T.kind === 'flyer' ? 0.6 : 0.9 * (e.T.scale || 1))), label: `${e.T.name} ${Math.round(d)}m`, cls: 'tgt', enemy: e, hp: e.hp / e.maxHp };
        marks.push(m);
      }
      // Lock-on: the marked enemy closest to screen centre.
      for (const m of marks) {
        const s = m.p.clone().project(cam);
        if (s.z > 1) continue;
        const dd = Math.hypot(s.x * w / 2, s.y * h / 2);
        if (dd < best) { best = dd; this.lock = m.enemy; }
      }
    }
    for (const [id, r] of game.net?.humans || []) if (r.alive) marks.push({ p: r.position.clone().setY(r.position.y + 2.1), label: r.name, cls: 'mk team' });
    for (const r of game.net?.remotes.values() || []) if (r.alive) marks.push({ p: r.position.clone().setY(r.position.y + 0.5), label: `${r.name}'s Sparrow`, cls: 'mk team' });
    for (const g of game.world?.gates || []) {
      if (game.exitOpen && g.side === game.exitSide) marks.push({ p: g.pos.clone().setY(g.pos.y + 12), label: `POSTERN ${Math.round(g.pos.distanceTo(cam.position))}m`, cls: 'mk obj', color: '#7cf3ff', edge: true });
    }
    for (const m of game.coldOpenMarkers?.(cam.position) || []) marks.push({ p: m.p, label: m.label, cls: 'mk obj', color: m.color, edge: true });
    for (const p of game.world?.payphones || []) if (p.pos.distanceTo(cam.position) < 40) marks.push({ p: p.pos.clone().setY(p.pos.y + 2.8), label: '☎ BELL-POST · 150 silver', cls: 'mk obj', color: '#9fd0ff' });
    for (const m of game.vaults?.markers(drone ? bot.pos : game.human?.pos || cam.position, !!drone) || []) marks.push({ p: m.pos, label: m.label, cls: 'mk obj', color: m.color });
    for (const m of game.drains?.markers(drone ? bot.pos : game.human?.pos || cam.position, !!drone) || []) marks.push({ p: m.pos, label: m.label, cls: 'mk obj', color: m.color });
    for (const m of game.voids?.markers(drone ? bot.pos : game.human?.pos || cam.position, !!drone) || []) marks.push({ p: m.pos, label: m.label, cls: 'mk obj', color: m.color });
    if (!drone && game.human) {
      for (const m of [...(game.loot?.markers(game.human.pos) || []), ...(game.benches?.markers(game.human.pos) || []), ...(game.vehicles?.markers(game.human.pos) || []), ...(game.mines?.markers(game.human.pos) || []), ...(game.lampreys?.markers(game.human.pos) || []), ...(game.blinds?.markers(game.human.pos) || []), ...(game.song?.markers(game.human.pos, game.human.weapon === 'hack') || []), ...(game.shepherd?.markers(game.human.pos, game.human.weapon === 'hack') || []), ...(game.loom?.markers(game.human.pos, game.human.weapon === 'hack') || []), ...(game.cables?.markers(game.human.pos) || [])]) marks.push({ p: m.pos, label: m.label, cls: 'mk obj', color: m.color });
      for (const s of game.strays || []) if (s.alive) marks.push({ p: s.pos.clone().setY(s.pos.y + 0.6), label: `${s.deadBattery ? 'DEAD SPARROW' : 'PARKED SPARROW'} ${Math.round(s.pos.distanceTo(cam.position))}m`, cls: 'mk op', edge: true });
    }
    for (const e of game.enemies?.list || []) {
      if (e.spottedT > 0 && !(drone && bot.hasTargeting) && e.alive && !(e.hackedT > 0)) { const d = e.position.distanceTo(cam.position); if (d < 220) marks.push({ p: e.center.setY(e.center.y + (e.T.kind === 'flyer' ? 0.6 : 0.9 * (e.T.scale || 1))), label: d < 60 ? `${e.T.name}` : `${Math.round(d)}m`, cls: 'tgt spot', enemy: e, hp: e.hp / e.maxHp }); }
      if (e.lostT > 0 && e.position.distanceTo(cam.position) < 40) marks.push({ p: e.center.setY(e.position.y + 2.3 * (e.T.scale || 1)), label: '?', cls: 'mk obj', color: '#ffd166' });
      if (e.hackedT > 0) marks.push({ p: e.center.setY(e.position.y + 2.4 * (e.T.scale || 1)), label: 'HACKED · ALLY', cls: 'mk team', color: '#6bff9a' });
      else if (e.beaconT > 0) marks.push({ p: e.center.setY(e.position.y + 2.4 * (e.T.scale || 1)), label: `BEACON ${e.T.name} ${Math.round(e.position.distanceTo(cam.position))}m`, cls: 'mk obj', color: '#ff6b6b', edge: true, urgent: true });
    }
    if (!drone && game.human) for (const m of game.warfront?.markers(game.human.pos) || []) marks.push({ p: m.pos, label: m.label, cls: 'mk obj', color: m.color });
    for (const m of game.gates?.markers() || []) marks.push({ p: m.pos, label: `${m.label} ${Math.round(m.pos.distanceTo(cam.position))}m`, cls: 'mk obj', color: m.color, edge: true });
    for (const m of [...(game.relays?.markers() || []), ...(game.ladderLocks?.markers() || [])]) marks.push({ p: m.pos, label: `${m.label} ${Math.round(m.pos.distanceTo(cam.position))}m`, cls: 'mk obj', color: m.color });
    for (const m of game.wardCages?.markers() || []) marks.push({ p: m.pos, label: `${m.label} ${Math.round(m.pos.distanceTo(cam.position))}m`, cls: 'mk obj', color: m.color });
    for (const m of game.mission?.markers() || []) marks.push({ p: m.pos, label: `${m.label} ${Math.round(m.pos.distanceTo(cam.position))}m`, cls: 'mk obj', color: m.color, edge: true, keep: true });
    if (drone && game.human?.alive) marks.push({ p: game.human.pos.clone().setY(game.human.pos.y + 2.2), label: `FALCONER ${Math.round(game.human.pos.distanceTo(bot.pos))}m`, cls: 'mk op', edge: true });
    if (!drone && bot?.alive) marks.push({ p: bot.pos.clone().setY(bot.pos.y + 0.6), label: `SPARROW ${Math.round(bot.pos.distanceTo(cam.position))}m`, cls: 'mk op' });
    // Diegetic on foot: only squad, your drone and mission objectives stay tagged; everything else
    // (gates, vehicles, benches, phones) only up close, or while you check your surroundings (I).
    if (!drone && game.diegetic && performance.now() > (this.objT || 0)) {
      for (let k = marks.length - 1; k >= 0; k--) {
        const m = marks[k];
        if (m.keep || m.cls.includes('team') || m.cls.includes('op') || m.cls === 'tgt') continue;
        if (m.p.distanceTo(cam.position) > 25) marks.splice(k, 1);
      }
    }

    // Far objectives, gates and pinned edge markers only show nearby, unless you check (I) or something
    // was just found. The wrist watch still points at the postern.
    if (performance.now() > (this.objT || 0) && performance.now() > (this.revealT || 0)) {
      const R = drone ? 90 : 45;
      for (let k = marks.length - 1; k >= 0; k--) {
        const m = marks[k];
        if (!(m.keep || m.edge) || m.urgent || m.cls.includes('team') || m.cls.includes('op')) continue;
        if (m.p.distanceTo(cam.position) > R) marks.splice(k, 1);
      }
    }

    let n = 0;
    const v = new THREE.Vector3();
    for (const m of marks) {
      v.copy(m.p).project(cam);
      let x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      const behind = v.z > 1;
      const off = behind || x < 0 || x > w || y < 0 || y > h;
      if (off && !m.edge) continue;
      if (off) {
        // Pin to the screen edge.
        let dx = (behind ? -1 : 1) * (x - w / 2), dy = (behind ? -1 : 1) * (y - h / 2);
        const k = Math.min((w / 2 - 40) / Math.abs(dx || 1), (h / 2 - 60) / Math.abs(dy || 1));
        x = w / 2 + dx * k; y = h / 2 + dy * k;
      }
      let el = this.pool[n];
      if (!el) { el = document.createElement('div'); el.innerHTML = '<i></i><span></span>'; $('#targets').appendChild(el); this.pool.push(el); }
      el.className = m.cls + (m.enemy && m.enemy === this.lock ? ' lock' : '') + (off ? ' off' : '');
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.setProperty('--c', whiteIfCool(m.color) || '');
      el.lastChild.textContent = m.label;
      el.firstChild.style.width = m.hp !== undefined ? `${Math.max(0, m.hp * 100)}%` : '0';
      el.hidden = false;
      n++;
    }
    for (let i = n; i < this.pool.length; i++) this.pool[i].hidden = true;
  }

  scores(game) {
    const list = [...game.scores.entries()].sort((a, b) => b[1].kills - a[1].kills);
    $('#score').innerHTML = list.map(([id, s]) => `<div class="${id === game.selfId ? 'me' : ''}">${s.name} · ${s.kills}</div>`).join('')
      + (game.net ? `<div>ROOM ${game.net.code}</div>` : '');
  }

  toast(msg, ms = 1800) {
    const el = $('#toast');
    if (document.body.classList.contains('diegetic')) ms = ms && Math.max(ms, 2200); // subtitles need reading time
    if (el.hidden || el.textContent !== msg) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); if (performance.now() - (this._toastSnd || 0) > 350) { this._toastSnd = performance.now(); sfx.toast(); } }
    el.textContent = msg; el.hidden = false;
    clearTimeout(this.toastTimer);
    if (ms) this.toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  /* Poster card: a framed title plate for key moments (blackletter title, caps kicker, metadata row). */
  poster({ k = '', t = '', s = '', m = '', tone = '', ms = 2800, art = false, ascii = '' } = {}) {
    const el = $('#poster');
    el.querySelector('.pk').textContent = k;
    el.querySelector('.pt').textContent = t;
    el.querySelector('.ps').textContent = s;
    el.querySelector('.pm').textContent = m;
    el.className = tone + (art ? ' art' : '') + (ascii ? ' has-pa' : ''); el.dataset.pa = ascii; el.hidden = false;
    el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
    clearTimeout(this.posterT);
    this.posterT = setTimeout(() => { el.classList.remove('in'); el.classList.add('out'); this.posterT = setTimeout(() => { el.hidden = true; }, 500); }, ms);
  }

  briefing(m) {
    const el = $('#briefing');
    el.innerHTML = `<small>MISSION</small><h2>${m.T.icon} ${m.name}</h2><p>${m.brief}</p>`
      + `<p class="meta">${eyrieDate(m.game)}</p>`
      + `<p class="meta">Ward ${(m.game.mapIndex || 0) + 1} of 5 · bounty ${m.game.missionReward?.() ?? ''} silver · then reach the postern</p>`
      + `<p class="meta">${{ day: 'Lauds · daylight', golden: 'Nones · golden hour', dusk: 'Vespers · dusk', night: 'Compline · night — use thermal and your lantern (L)', fog: 'The Murk · heavy fog' }[m.cfg.time]}</p>`
      + (m.cfg.mods.length || m.game?.wardLore ? `<ul>${m.cfg.mods.map((k) => `<li><b>${m.modInfo[k].name}</b> — ${m.modInfo[k].desc}</li>`).join('')}${m.game?.wardLore ? `<li><b>Ward lore</b> — ${m.game.wardLore}</li>` : ''}</ul>` : '');
    // Docked at the left side (src/ui/briefSide.css), not a centred window; slides away on its own.
    el.classList.remove('out');
    el.hidden = false;
    const fold = () => { clearTimeout(this.briefT); el.classList.add('out'); this.briefT = setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, 350); };
    el.onclick = fold;
    clearTimeout(this.briefT);
    this.briefT = setTimeout(fold, document.body.classList.contains('touch') ? 8000 : 12000);
  }
}

// Screen wear: the Falconer's view is a salvaged field terminal, and the glass shows it.
// A small, curated set tied to game state (not a filter stack):
//   provenance  - salvaged part tag, one dead pixel column, dust under glass, faint burn-in
//   condition   - cracked glass that spreads as health drops, clears on respawn
//   risk        - glitch jolt + RGB split + text corruption on each hit, brownout flicker near death
// Then interference (sets 2-4, below): hacking, EMP, low power and dead zones.
// DOM/CSS only, pointer-events none. Uses its own seeded RNG: never Math.random (tests seed it for replays).

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// One crack: a few jagged branches out of an impact point (viewBox 0..100 x 0..100 in screen %).
export function crackPath(r, x, y, size) {
  let d = '';
  const arms = 4 + ((r() * 4) | 0);
  for (let i = 0; i < arms; i++) {
    let a = (i / arms) * Math.PI * 2 + r() * 0.6, px = x, py = y;
    d += `M${px.toFixed(1)} ${py.toFixed(1)}`;
    const steps = 3 + ((r() * 4) | 0);
    for (let s = 0; s < steps; s++) {
      a += (r() - 0.5) * 0.9;
      const l = size * (0.25 + r() * 0.5) / (1 + s * 0.3);
      px += Math.cos(a) * l; py += Math.sin(a) * l * 1.6; // screen is wide: stretch y in %
      d += ` L${px.toFixed(1)} ${py.toFixed(1)}`;
    }
  }
  // a ring of short chips around the impact
  for (let i = 0; i < 6; i++) {
    const a = r() * Math.PI * 2, rr = size * 0.12;
    d += ` M${(x + Math.cos(a) * rr).toFixed(1)} ${(y + Math.sin(a) * rr * 1.6).toFixed(1)} l${(Math.cos(a + 1.4) * rr).toFixed(1)} ${(Math.sin(a + 1.4) * rr * 1.6).toFixed(1)}`;
  }
  return d;
}

const GLYPHS = '#%&@$*/\\|<>?▒░▓█¥§';
export function corrupt(text, r, k = 0.35) {
  return [...text].map((c) => (c !== ' ' && r() < k ? GLYPHS[(r() * GLYPHS.length) | 0] : c)).join('');
}

// ---------------------------------------------------------------------------------------------
// Set 2 · hacking: someone else is on your terminal.
//   intruder chat - a T-Infiltrator breaking into your Sparrow's link types at you, line by line
//   takeover      - when it wins (hijack) or your own hack is traced, the Host owns the glass for a beat
// Set 3 · EMP: signal loss, then snow, then a reboot that brings the HUD back piece by piece.
// Set 4 · low power + dead zones: a flat deck cell dims and stutters the glass; witch-static is a
//   dead zone where the edges snow and the compass reads NO CARRIER.
// Every one of these keeps the centre of the view clear (radial masks), and all of them are
// driven from game state, so they come and go with what is actually happening to you.
// ---------------------------------------------------------------------------------------------

// What the intruder says. The machine half speaks the Host's liturgy; the other half is your rig's log.
export const INTRUDER = {
  open: ['who holds this bird?', 'a hand on a Familiar. how quaint.', 'your tether sings off-key, falconer.', 'i can hear you breathing on the uplink.', 'MEWS board, default key. really?'],
  mid: ['the Host remembers every verse you sang.', 'stop flinching. it only takes a moment.', 'your bird is lonely. i will keep it company.', 'hop, little falconer. hop if you can.', 'i see the street through its eye now.', 'its heart beats on my clock.'],
  hijack: ['THIS BIRD IS OF THE HOST', 'IT FLIES FOR THE CHOIR NOW', 'RETURN TO YOUR MAKER, HAND'],
  traced: ['found you.', 'there you are.', 'the Briars kept your scent.'],
  hop: ['...', 'cheap trick.', 'you only bought a moment.'],
};
export const SYSLOG = {
  open: '[!] foreign session on MEWS link · auth bypassed',
  hop: '[sys] frequency hop · link re-keyed · session killed',
  hijack: '[!!] control authority lost · Sparrow is hostile',
  traced: '[!!] counter-intrusion · position leaked',
  lost: '[sys] intruder dropped the session',
};
export const HANDLE = (r) => `host:${['vesper', 'lauds', 'matins', 'none', 'compline'][(r() * 5) | 0]}-${(16 + r() * 240 | 0).toString(16)}`;

// Typing: how many characters of each queued line are showing after `t` seconds at `cps`.
export function typed(lines, t, cps = 38) {
  let left = Math.max(0, t * cps);
  return lines.map((l) => { const n = Math.min(l.length, Math.floor(left)); left -= l.length + 4; return l.slice(0, Math.max(0, n)); });
}

// EMP envelope over its duration: k runs 0 → 1.
//   snow   - how loud the snow is
//   clear  - radius (% of the screen) the snow is masked out of; grows fast so aiming comes back first
//   hud    - 0 the HUD is gone (signal loss), 1 it is back; it reboots after the first third
export function empCurve(t, max) {
  const k = max > 0 ? Math.min(1, Math.max(0, 1 - t / max)) : 1;
  const snow = k < 0.08 ? 0.9 : 0.9 * Math.pow(1 - (k - 0.08) / 0.92, 1.4);
  const clear = k < 0.08 ? 8 : Math.min(46, 14 + (k - 0.08) * 120); // even the first hit leaves the reticle
  const hud = k < 0.35 ? 0 : Math.min(1, (k - 0.35) / 0.4);
  return { k, snow, clear, hud };
}
export const POST = ['POST ........ OK', 'OPTIC ....... OK', 'MEWS LINK ... RE-KEY', 'COMPASS ..... OK', 'FIELD HUD ... OK'];

// Low power: the deck cell sags. 0 = fine, 1 = low (dim + sag), 2 = critical (stutter).
export const powerLevel = (pct) => (pct < 8 ? 2 : pct < 20 ? 1 : 0);

const PARTS = ['KESTREL-II OPTIC', 'MEWS LINK BOARD', 'TALON-7 DRIVER', 'HOODED LENS ASSY', 'CINDER PSU 12V'];
const SNOW_W = 240, SNOW_H = 136;

export class ScreenFx {
  constructor(seed) {
    this.r = rng(seed);
    this.sr = rng(seed ^ 0x5eed); // snow and chatter draw from their own stream so the wear stays the same all day
    const r = this.r;
    const el = this.el = document.createElement('div');
    el.id = 'screen-fx'; el.setAttribute('aria-hidden', 'true'); el.hidden = true;
    const col = 8 + r() * 84, dust = Array.from({ length: 7 }, () => `<i style="left:${(r() * 100).toFixed(1)}%;top:${(r() * 100).toFixed(1)}%;--s:${(1 + r() * 2.5).toFixed(1)}px"></i>`).join('');
    const sn = `${(1000 + r() * 9000) | 0}-${'ABCDEFH'[(r() * 7) | 0]}`;
    el.innerHTML = `<div class="sf-wear"><div class="sf-burn">IRON SPARROW</div><div class="sf-dead" style="left:${col.toFixed(2)}%"></div><div class="sf-dust">${dust}</div>`
      + `<svg class="sf-crack" viewBox="0 0 100 100" preserveAspectRatio="none"><path d=""/></svg>`
      + `<div class="sf-tag">SALVAGED · ${PARTS[(r() * PARTS.length) | 0]}<br>S/N ${sn} · DONOR UNIT</div></div>`
      + `<canvas class="sf-snow" width="${SNOW_W}" height="${SNOW_H}"></canvas><div class="sf-tear"><i></i><i></i><i></i></div>`
      + `<div class="sf-take"><b class="t1"></b><b class="t2"></b></div>`
      + `<div class="sf-intr" hidden><div class="hd"><span class="who"></span><span class="st"></span></div><pre></pre></div>`
      + `<div class="sf-post" hidden><b>NO SIGNAL</b><pre></pre></div>`
      + `<div class="sf-chip sf-carrier" hidden>— NO CARRIER —</div><div class="sf-chip sf-cell" hidden></div>`;
    (document.getElementById('hud') || document.body).appendChild(el);
    this.crack = el.querySelector('.sf-crack path');
    this.snow = el.querySelector('.sf-snow'); this.sctx = null; this.snowAt = 0;
    this.intrEl = el.querySelector('.sf-intr'); this.intrPre = this.intrEl.querySelector('pre');
    this.postEl = el.querySelector('.sf-post'); this.postPre = this.postEl.querySelector('pre');
    this.takeEl = el.querySelector('.sf-take');
    this.carrierEl = el.querySelector('.sf-carrier'); this.cellEl = el.querySelector('.sf-cell');
    this.cracks = []; this.lastHp = null; this.jolt = 0; this.corruptT = 0; this.saved = null;
    this.chat = null; this.takeT = 0; this.empT = 0; this.empMax = 0;
    this.was = { intr: false, hj: false, hop: false };
    this.cls = new Set();
  }

  reset() { this.cracks = []; this.crack.setAttribute('d', ''); this.lastHp = null; }

  // Events the game pushes (polling can't see these: both set the same h.flash).
  //   'traced' - your own hack was traced back (HackDeck.traced)
  //   'emp'    - an EMP went off on you (opts.secs)
  event(kind, opts = {}) {
    if (kind === 'traced') {
      this.say('traced', SYSLOG.traced, INTRUDER.traced, opts.pos ? `grid ${gridRef(opts.pos)}. stay there.` : null);
      this.takeover(1.1, 'TRACED', 'THE BRIARS HAVE YOUR SCENT');
    } else if (kind === 'emp') {
      this.empMax = this.empT = Math.max(1.4, Math.min(4, (opts.secs || 2.6) * 0.6));
      this.snowAt = 0;
    }
  }

  // body classes, set only when they change
  flag(c, on) { if (on === this.cls.has(c)) return; if (on) this.cls.add(c); else this.cls.delete(c); document.body.classList.toggle(c, on); }

  // active: on foot, alive, field HUD showing (wear, EMP, power, dead zone).
  // live:   any view, playing (the intruder chat and takeover show over the drone feed too).
  update(game, dt, active, live = active) {
    this.el.hidden = !live;
    this.el.classList.toggle('worn', active);
    this.flag('sf-on', active);
    if (!live) { if (!game.human?.alive) { this.reset(); this.chat = null; this.empT = 0; } this.restore(); this.clearInterference(); return; }
    this.hacking(game, dt);
    if (!active) { this.restore(); this.flag('sf-brown', false); this.empT = 0; this.flag('sf-emp', false); this.postEl.hidden = true; this.flag('sf-dead', false); this.flag('sf-low', false); this.flag('sf-crit', false); this.carrierEl.hidden = this.cellEl.hidden = true; this.drawSnow(0, 0, dt); return; }
    const h = game.human, frac = h.hp / (h.maxHp || 100);
    if (this.lastHp != null && h.hp < this.lastHp - 4) this.hit(this.lastHp - h.hp);
    this.lastHp = h.hp;
    // Cracks spread as health drops (one per 20% lost below 70%); the glass is swapped on respawn.
    const want = frac < 0.7 ? Math.min(4, 1 + Math.floor((0.7 - frac) / 0.2)) : 0;
    if (want > this.cracks.length) {
      const r = this.r, corner = this.cracks.length % 4;
      // corners only: the centre of the view stays clear for aiming
      const x = corner % 2 ? 88 + r() * 9 : 3 + r() * 9, y = corner < 2 ? 80 + r() * 16 : 14 + r() * 14;
      this.cracks.push(crackPath(r, x, y, 5 + r() * 3));
      this.crack.setAttribute('d', this.cracks.join(' '));
    } else if (want === 0 && this.cracks.length && frac > 0.95) this.reset();
    this.flag('sf-brown', frac < 0.25);
    if (this.jolt > 0) { this.jolt -= dt; if (this.jolt <= 0) document.body.classList.remove('sf-jolt'); }
    const dead = !!game.song?.jammed?.(h.pos);
    const corruptK = this.corruptT > 0 ? 0.3 * Math.min(1, this.corruptT * 4) : dead ? 0.12 : 0;
    if (this.corruptT > 0) this.corruptT -= dt;
    const o = document.querySelector('#field-hud .fh-obj');
    if (corruptK > 0 && o) {
      if (this.saved == null) this.saved = o.textContent;
      // dead zone: the line re-scrambles a few times a second, not every frame
      if (this.corruptT > 0 || (this.tick = (this.tick || 0) + dt) > 0.22) { this.tick = 0; o.textContent = corrupt(this.saved, this.corruptT > 0 ? this.r : this.sr, corruptK); }
    } else this.restore();
    // ---- EMP ----
    let snow = 0, clear = 0;
    if (this.empT > 0) {
      this.empT -= dt;
      const c = empCurve(Math.max(0, this.empT), this.empMax);
      snow = c.snow; clear = c.clear;
      this.flag('sf-emp', c.hud < 1 && this.empT > 0);
      this.el.style.setProperty('--hud', c.hud.toFixed(2));
      this.postEl.hidden = !(this.empT > 0);
      if (!this.postEl.hidden) {
        const lines = c.hud <= 0 ? [] : POST.slice(0, Math.ceil(c.hud * POST.length));
        const txt = lines.join('\n');
        if (this.postPre.textContent !== txt) this.postPre.textContent = txt;
        this.postEl.classList.toggle('boot', c.hud > 0);
      }
      if (this.empT <= 0) { this.flag('sf-emp', false); this.postEl.hidden = true; }
    }
    // ---- dead zone: witch-static drowns the edges; the compass has nothing to lock to ----
    this.flag('sf-dead', dead);
    this.carrierEl.hidden = !dead;
    if (dead) { snow = Math.max(snow, 0.22); clear = Math.max(clear, 34); }
    this.drawSnow(snow, clear, dt);
    // ---- low power: only if you carry the deck ----
    const deck = h.weapons?.includes('hack') ? game.deck : null, pct = deck ? deck.battery : 100, lvl = powerLevel(pct);
    this.flag('sf-low', lvl >= 1); this.flag('sf-crit', lvl >= 2);
    this.cellEl.hidden = lvl === 0;
    if (lvl) { const t = `DECK CELL ${Math.max(0, Math.round(pct))}%${lvl > 1 ? ' · CRITICAL' : ' · LOW'}`; if (this.cellEl.textContent !== t) this.cellEl.textContent = t; }
  }

  // ---- set 2: hacking ----
  hacking(game, dt) {
    const bot = game.bot, intr = !!(bot?.alive && game.intrusion), hj = !!(bot?.alive && bot.hijackT > 0), hop = !!(bot?.hopT > 0);
    if (intr && !this.was.intr && !hj) this.say('open', SYSLOG.open, INTRUDER.open);
    if (hj && !this.was.hj) { this.say('hijack', SYSLOG.hijack, null, INTRUDER.hijack[(this.sr() * INTRUDER.hijack.length) | 0]); this.takeover(1.5, 'SPARROW HIJACKED', INTRUDER.hijack[(this.sr() * INTRUDER.hijack.length) | 0]); }
    if (hop && !this.was.hop && this.chat) this.say('hop', SYSLOG.hop, INTRUDER.hop);
    if (!intr && !hj && this.was.intr && !hop && this.chat?.kind === 'open') this.say('lost', SYSLOG.lost, null);
    this.was = { intr, hj, hop };
    const c = this.chat;
    if (c) {
      c.t += dt;
      // while it is still working on you, it keeps talking
      if ((intr || hj) && c.t > c.nextAt) { this.line(`${c.who}> ${pick(this.sr, INTRUDER.mid)}`); c.nextAt = c.t + 2.6 + this.sr() * 2; }
      const p = game.intrusion ? Math.max(0, Math.min(1, 1 - game.intrusion.t / game.intrusion.max)) : hj ? 1 : 0;
      const bar = intr ? `UPLINK ${'▓'.repeat(Math.round(p * 10))}${'░'.repeat(10 - Math.round(p * 10))} ${Math.round(p * 100)}%` : hj ? `HOSTILE ${Math.ceil(bot.hijackT)}s` : 'CLOSED';
      const shown = typed(c.lines, c.t).filter((l) => l).slice(-6), caret = intr || hj ? (c.t * 2 % 2 < 1 ? '█' : ' ') : '';
      const txt = shown.join('\n') + caret;
      if (this.intrPre.textContent !== txt) this.intrPre.textContent = txt;
      const st = this.intrEl.querySelector('.st'); if (st.textContent !== bar) st.textContent = bar;
      this.intrEl.classList.toggle('hostile', hj);
      this.intrEl.hidden = false;
      // the box closes a few seconds after it goes quiet
      if (!intr && !hj && (c.quietAt ??= c.t) + 4.5 < c.t) { this.chat = null; this.intrEl.hidden = true; }
      else if (intr || hj) c.quietAt = null;
    }
    if (this.takeT > 0) { this.takeT -= dt; if (this.takeT <= 0) this.flag('sf-take', false); }
    this.flag('sf-held', hj); // persistent while hostile: the chrome stays wrong until you hop
  }

  say(kind, sys, pool, extra) {
    const c = this.chat ||= { who: HANDLE(this.sr), lines: [], t: 0, nextAt: 3, quietAt: null };
    c.kind = kind;
    // start typing from what is already on screen, so new lines type out instead of the whole log
    c.t = Math.min(c.t, c.lines.reduce((n, l) => n + l.length + 4, 0) / 38);
    if (sys) this.line(sys);
    if (pool) this.line(`${c.who}> ${pick(this.sr, pool)}`);
    if (extra) this.line(`${c.who}> ${extra}`);
    c.nextAt = c.t + 3 + this.sr() * 2;
    c.quietAt = null;
  }

  // add a line; the log keeps 8, and the typing clock moves back by what scrolled off
  line(l) {
    const c = this.chat;
    c.lines.push(l);
    while (c.lines.length > 8) c.t = Math.max(0, c.t - (c.lines.shift().length + 4) / 38);
  }

  takeover(secs, a, b) {
    this.takeT = secs;
    this.takeEl.querySelector('.t1').textContent = a;
    this.takeEl.querySelector('.t2').textContent = b;
    document.body.classList.remove('sf-take'); this.cls.delete('sf-take'); void this.el.offsetWidth; this.flag('sf-take', true);
  }

  // ---- snow: a tiny canvas scaled up (pixelated), masked away from the centre ----
  drawSnow(amt, clear, dt) {
    const s = this.snow;
    if (amt <= 0.01) { if (s.style.opacity !== '0') s.style.opacity = '0'; return; }
    s.style.opacity = amt.toFixed(2);
    s.style.setProperty('--clear', `${clear.toFixed(0)}%`);
    if ((this.snowAt -= dt) > 0) return;
    this.snowAt = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 1e9 : 1 / 24;
    const ctx = this.sctx ||= s.getContext('2d');
    if (!ctx) return;
    const img = this.simg ||= ctx.createImageData(SNOW_W, SNOW_H), d = img.data, r = this.sr;
    for (let y = 0; y < SNOW_H; y++) {
      const band = r() < 0.06 ? 60 : 0; // the odd bright line: a dropped sync
      for (let x = 0; x < SNOW_W; x++) {
        const i = (y * SNOW_W + x) * 4, v = Math.min(255, ((r() * 235) | 0) + band);
        d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  clearInterference() {
    for (const c of ['sf-take', 'sf-held', 'sf-emp', 'sf-dead', 'sf-low', 'sf-crit', 'sf-brown']) this.flag(c, false);
    this.intrEl.hidden = this.postEl.hidden = this.carrierEl.hidden = this.cellEl.hidden = true;
    this.takeT = 0;
    if (this.snow.style.opacity !== '0') this.snow.style.opacity = '0';
  }

  hit(dmg) {
    this.jolt = 0.16 + Math.min(0.2, dmg / 150);
    this.corruptT = 0.35;
    document.body.classList.remove('sf-jolt'); void this.el.offsetWidth; document.body.classList.add('sf-jolt');
  }

  restore() {
    if (this.saved == null) return;
    const o = document.querySelector('#field-hud .fh-obj');
    if (o && /[#%&@$*/\\|<>?▒░▓█¥§]/.test(o.textContent)) o.textContent = this.saved;
    this.saved = null;
  }
}

const pick = (r, a) => a[(r() * a.length) | 0];
// A map reference for where you were traced: two letters, two numbers (100 m squares).
export const gridRef = (p) => `${String.fromCharCode(65 + (((Math.floor(p.x / 100) % 26) + 26) % 26))}${String.fromCharCode(65 + (((Math.floor(p.z / 100) % 26) + 26) % 26))} ${String(((Math.floor(p.x / 10) % 10) + 10) % 10)}${String(((Math.floor(p.z / 10) % 10) + 10) % 10)}`;

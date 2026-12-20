/* Hacking, modelled loosely on a penetration test:
   1. RECON    — port-scan the machine and fingerprint its services (nmap-style).
   2. EXPLOIT  — pick an exploit that fits one of the services you found. Wrong guesses are noisy.
   3. PAYLOAD  — once you have a shell, choose what to do with it:
                 IFF rewrite (it fights for you), kill switch (it shuts down), or a beacon implant
                 (you see it through walls; quiet).
   The machine runs intrusion detection: a TRACE meter rises while you're connected (faster on
   hardened models and after failed exploits). At 100% you are traced: the link drops, you take a
   feedback shock and nearby machines learn where you are.
   Machine drones speak MAVLink with no authentication; walkers still ship telnet with default
   credentials; heavies are hardened (SSH, signed firmware, a firewall). The Iron Margrave is air-gapped.
   NPC hackers run the same profiles without the UI. */
import { hasBook } from './relics.js';
import { ROLE_K } from './roles.js';
import { addStanding, getStanding, isUnbound } from './counterhex.js';
import * as THREE from 'three';
import { raycast, groups, GROUP } from '../core/physics.js';
import { sfx } from '../core/audio.js';
import { setMeshOutline, outlineUniforms, setOutlineWidth } from './outline.js';
import { tierOf, catechism, library, learn } from './song.js';

const LINK = 90;  // m: deck radio range once a session is open
const RELAY = 60; // m: a flying Sparrow within this of the target relays the link

export const EXPLOITS = {
  'default-creds': { name: 'Default credentials (admin:admin)', time: 1.6, svc: ['telnet', 'http'] },
  'weak-key': { name: 'Crack weak SSH key (512-bit RSA)', time: 3.6, svc: ['ssh'] },
  'mqtt-noauth': { name: 'Publish to unauthenticated MQTT topic', time: 1.8, svc: ['mqtt'] },
  'mav-inject': { name: 'Inject MAVLink commands (no signing)', time: 1.4, svc: ['mavlink'] },
  'unsigned-fw': { name: 'Push unsigned firmware update', time: 4.2, svc: ['fwupd'] },
  'can-spoof': { name: 'Spoof CAN bus frames', time: 2.6, svc: ['canbus'] },
  'overflow': { name: 'Stack overflow in web admin (CVE-2029-4410)', time: 3, svc: ['http'] },
  // T2 sealed machines: only these get in.
  'seal-sign': { name: 'Sign the payload with a stolen ward seal', time: 1.2, svc: [], sealed: true },
  'known-flaw': { name: 'Exact-version flaw from the catechism library', time: 2.4, svc: [], sealed: true },
  'jtag': { name: 'Joint-Tapper on the service port (physical)', time: 3.2, svc: [], sealed: true },
};
const SEALED_OK = (k, s, e, h) => k === 'seal-sign' ? (s.song?.seals || 0) > 0 : k === 'known-flaw' ? library.has(catechism(e)) : k === 'jtag' ? !!h.cunning?.has('tapper') && e.center.distanceTo(h.eye) < 4 : false;
export const SERVICES = {
  telnet: { port: 23, banner: 'telnetd BusyBox 1.21' },
  ssh: { port: 22, banner: 'OpenSSH 6.2 (legacy keys)' },
  http: { port: 8080, banner: 'skynetd-admin/0.9 httpd' },
  mqtt: { port: 1883, banner: 'MQTT 3.1 broker, anonymous' },
  mavlink: { port: 14550, banner: 'MAVLink v1 telemetry (udp)' },
  fwupd: { port: 8443, banner: 'firmware-update daemon, signature check OFF' },
  canbus: { port: 'can0', banner: 'CAN bus bridge, 500 kbit' },
};
// Per machine: exposed services, how fast intrusion detection traces you (/s), and payload limits.
export const PROFILES = {
  walker: { svc: ['telnet', 'fwupd'], trace: 7 },
  runner: { svc: ['mqtt', 'telnet'], trace: 8 },
  sniper: { svc: ['ssh', 'http'], trace: 10 },
  heavy: { svc: ['ssh', 'fwupd'], trace: 14, firewall: true },
  crawler: { svc: ['canbus', 'http'], trace: 9 },
  hk: { svc: ['mavlink', 'fwupd'], trace: 9 },
  swarmer: { svc: ['mavlink'], trace: 5 },
  diver: { svc: ['mavlink'], trace: 6 },
  scout: { svc: ['mavlink', 'http'], trace: 5 },
  artillery: { svc: ['canbus', 'fwupd'], trace: 12 },
  infiltrator: { svc: ['ssh', 'mqtt'], trace: 16, firewall: true },
  commander: null, // air-gapped
};
// Hexes, offered two to a page (the third key turns the page).
const TIER_OF_P = { heavy: 2, infiltrator: 2, commander: 3 };
export const PAYLOADS = [
  { id: 'verse', name: 'Forged Verse → it (and T0 kin) go look where you aim', trace: 8 },
  { id: 'claim', name: 'False Claim → nearby bidders stand down (15 s)', trace: 10 },
  { id: 'eyes', name: 'Borrowed Eyes → see through its camera (20 s, direct link only)', trace: 6 },
  { id: 'ears', name: 'Borrowed Ears → mark everything within 50 m of it (30 s)', trace: 4 },
  { id: 'fever', name: 'Fever → throttles, then trips and reboots', trace: 10 },
  { id: 'halt', name: 'Watchdog → it shuts down (10 s)', trace: 12 },
  { id: 'beacon', name: 'Implant beacon → tracked through walls (90 s)', trace: 4 },
  { id: 'iff', name: 'Rewrite IFF table → fights for you (25 s)', trace: 25 },
  { id: 'stale', name: 'Stale Verse → replay all-clear: it and kin within 30 m drop the hunt', trace: 3 },
  { id: 'unbal', name: 'Unbalancing → PID tamper: its aim goes wide (60 s)', trace: 12 },
  { id: 'starve', name: 'Watchdog Starve → kneels and reboots in a loop (30 s)', trace: 10 },
  { id: 'rollback', name: 'Catechism Rollback → downgrade to T0 for good (T1 only)', trace: 20, need: (s) => s.tier === 1 },
  { id: 'friend', name: 'Friend-Sign → "I am of the host": holds fire 8 s (needs a seal)', trace: 4, need: (s, g) => (g.song?.seals || 0) > 0 },
  { id: 'bell', name: 'Bell-Skew → clock offset: it and kin in 40 m drop the Song (45 s)', trace: 10 },
  { id: 'writ', name: 'False Writ → squad in 60 m holds where you aim (20 s; T2 near needs a seal)', trace: 15, need: (s, g) => !g.enemies?.near(s.e, 60).some((o) => (TIER_OF_P[o.type] ?? 1) >= 2 && !o.rollback) || (g.song?.seals || 0) > 0 },
  { id: 'honey', name: 'Honey-Mast → machines in 50 m report to you (60 s; with a Shepherd core: Wolf-Mast)', trace: 20, need: (s) => !!s.h?.cunning?.has('honey') },
  { id: 'hollow', name: 'Hollowing → ride it: it fights its own 25 s (FORBIDDEN · Joint-Tapper, 12 m, T0-T1)', trace: 30, need: (s) => !!s.h?.cunning?.has('tapper') && !s.relay && s.tier <= 1 && s.e.center.distanceTo(s.h.eye) < 12 },
  { id: 'sunder', name: 'Sundering → split its host: two halves fight (20 s, needs the Harp)', trace: 25, need: (s) => !!s.h?.cunning?.has('harp') },
  { id: 'dazzle', name: 'Dazzle → blind it and any in your cone (5 s, Dazzler, 25 m)', trace: 2, need: (s) => !!s.h?.cunning?.has('dazzler') && s.e.center.distanceTo(s.h.eye) < 25 },
  { id: 'landmark', name: 'False Landmark → its map warps: wanders off, shots drift (40 s)', trace: 5 },
  { id: 'tremor', name: 'Tremor-Lie → false footfalls where you aim (walkers in 40 m, Thumper)', trace: 3, need: (s) => !!s.h?.cunning?.has('thumper') },
  { id: 'whisper', name: 'Whisper → "fall back": a T0-T1 walks away (Horn, 8 m)', trace: 2, need: (s) => !!s.h?.cunning?.has('horn') && s.tier <= 1 && s.e.center.distanceTo(s.h.eye) < 8 },
  { id: 'gyro', name: 'Gyro-Song → IMU resonance: flyers fall, walkers stagger (Horn, 10 m)', trace: 4, need: (s) => !!s.h?.cunning?.has('horn') && s.e.center.distanceTo(s.h.eye) < 10 },
  { id: 'stall', name: 'Stall → joints against hard stops: grinds and slows it (10 s)', trace: 6 },
  { id: 'wake', name: 'Wakefulness → no sleep, no cooling: it slows, fevers run long (60 s)', trace: 2 },
  { id: 'forgeq', name: 'Forge-Queue Lie → machines in 60 m queue dark at the mast (20 s)', trace: 6 },
  { id: 'busoff', name: 'Bus-Off → CAN flood: limbs go limp (Joint-Tapper only)', trace: 5, need: (s) => !!s.h?.cunning?.has('tapper') && (s.exploit === 'jtag' || s.e.center.distanceTo(s.h.eye) < 4) },
];
const MORE = 'more';
// Only the Hexes this link and this kit can render are offered (tool, tier, seal and range gates).
const payPage = (n, ids = PAYLOADS.map((p) => p.id)) => [...ids.slice(n * 2, n * 2 + 2), MORE];
const offer = (s, g) => PAYLOADS.filter((p) => !p.need || p.need({ ...s, h: g.human }, g)).map((p) => p.id);
const LOS = groups(0xffff, GROUP.STATIC);
const ip = (id) => `10.66.${(id * 37) % 250}.${(id * 101) % 250 + 2}`;
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* The player's hack session (one at a time), drawn as a terminal panel. */
export class HackDeck {
  constructor(game) {
    this.game = game;
    this.s = null;
    this.battery = 100;
    this.el = document.getElementById('hack-panel');
    this.el.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) this.choose(+b.dataset.c); });
  }
  get active() { return !!this.s; }

  // Aim check: a machine near the crosshair; within 30 m no sight is needed.
  pick(origin, dir, range = 55, sniff = 30) {
    let best = null, bestA = 0.12;
    for (const e of this.game.enemies?.list || []) {
      if (!e.alive) continue;
      const to = e.center.sub(origin), d = to.length();
      if (d > range) continue;
      const a = to.normalize().angleTo(dir);
      // Close machines can be sniffed through walls; farther ones need sight to acquire.
      if (a < bestA && (d < sniff || this.see(origin, e.center, d))) { bestA = a; best = e; }
    }
    return best;
  }
  see(a, b, d) { const h = raycast(a, b.clone().sub(a).normalize(), d, { groups: LOS }); return !h || h.distance > d - 1.2; }

  start(e) {
    if (this.s) return;
    const prof = PROFILES[e.type];
    if (!prof) { this.log1(`${e.T.name}: no network interface — air-gapped. Shoot it.`); this.game.hud.toast('Air-gapped: cannot hack the Commander', 1800); return; }
    const cost = Math.round((hasBook('bestiary') ? 18 : 25) * (this.game.role === 'cunning' ? ROLE_K.cunning.battery : 1)); // the Bestiary: fewer wasted probes; a cunning-man wastes fewer still
    if (this.battery < cost) { this.game.hud.toast('Deck battery low — recharge at the ammo crate or a forge', 1600); return; }
    this.battery -= cost;
    if (this.game.song?.jammed(this.game.human.pos)) { this.game.hud.toast('Witch-static: your own slate is deaf here', 1400); this.battery += cost; return; }
    const spotted = e.spottedT > 0; // a Sparrow already mapped it: skip most of the scan
    const tier = tierOf(e);
    const tk = (tier === 0 ? 0.6 : 1) * (this.game.role === 'cunning' ? ROLE_K.cunning.trace : 1);
    this.s = { e, tier, prof: tk !== 1 ? { ...prof, trace: prof.trace * tk } : prof, stage: 'recon', t: 0, dur: (spotted ? 0.3 : 1.6) * (hasBook('psalter') ? 0.75 : 1), trace: 0, lines: [`$ nmap -sS -sV -Pn ${ip(e.id)}`, 'Starting Nmap 7.94 … scanning'], choices: null, lostT: 0, exploit: null };
    sfx.beep();
    this.render();
  }

  abort(msg) {
    if (!this.s) return;
    this.s.lines.push(msg);
    this.lastLines = this.s.lines.slice(-6);
    this.render(true);
    this.s = null;
  }
  log1(msg) { this.lastLines = [msg]; this.render(true); }

  choose(i) {
    const s = this.s;
    if (!s || !s.choices || !s.choices[i - 1]) return;
    const c = s.choices[i - 1];
    s.choices = null;
    if (s.stage === 'pick-exploit') {
      const fits = s.tier === 2 ? !!EXPLOITS[c].sealed && SEALED_OK(c, { song: this.game.song }, s.e, this.game.human) : s.prof.svc.some((v) => EXPLOITS[c].svc.includes(v)) && !(s.prof.firewall && c === 'default-creds');
      const t = ip(s.e.id);
      const cmd = { 'default-creds': `hydra -l admin -p admin telnet://${t}`, 'weak-key': `RsaCtfTool --publickey ${t}.pub --private`, 'mqtt-noauth': `mosquitto_pub -h ${t} -t host/cmd/override -m stand_down`,
        'mav-inject': `mavproxy.py --master=udpout:${t}:14550 --cmd="mode MANUAL"`, 'unsigned-fw': `curl -k -F fw=@unsigned.bin https://${t}:8443/fw/upload`,
        'can-spoof': 'cansend can0 0A0#DEADBEEF', overflow: 'msf6 > use exploit/linux/http/skynetd_admin_bof',
        'seal-sign': `sigtool --seal ward.epoch --sign payload.bin && push ${t}`, 'known-flaw': `catechism --exploit ${catechism(s.e)} ${t}`, jtag: 'openocd -f joint-tapper.cfg -c "halt; load_image payload.bin"' }[c];
      s.lines.push(`$ ${cmd}`);
      s.stage = 'exploit'; s.t = 0; s.dur = EXPLOITS[c].time * (s.tier === 0 ? 0.7 : 1); s.exploit = c; s.fits = fits;
    } else if (s.stage === 'pick-payload') {
      if (c === MORE) { s.page = ((s.page || 0) + 1) % Math.ceil(s.offer.length / 2); s.choices = payPage(s.page, s.offer); this.render(); return; }
      const p = PAYLOADS.find((x) => x.id === c);
      const R2 = ['verse', 'claim', 'stale', 'friend', 'bell', 'writ', 'forgeq'];
      if (R2.includes(p.id) && !this.game.human.cunning?.has('harp') && s.e.center.distanceTo(this.game.human.eye) > 30) { s.lines.push(`[-] ${p.name.split(' →')[0]} refused: past 30 m a lie needs the Song-Harp's reach (loadout)`); s.choices = payPage(s.page || 0, s.offer); this.render(); sfx.fail(); return; }
      if (p.need && !p.need({ ...s, h: this.game.human }, this.game)) { s.lines.push(`[-] ${p.name.split(' →')[0]} refused: ${{ rollback: 'only a T1 catechism rolls back', friend: 'no seal to sign with', busoff: 'needs bus contact (Joint-Tapper in the loadout, 4 m)', writ: 'a T2 is in the squad: the writ needs a seal', honey: 'no Honey-Mast in the loadout', sunder: 'splitting a host needs the Song-Harp', dazzle: 'needs the Dazzler, within 25 m', tremor: 'no Tremor Thumper in the loadout', whisper: 'needs the Whisper Horn, a T0-T1, within 8 m', gyro: 'needs the Whisper Horn, within 10 m' }[p.id]}`); s.choices = payPage(s.page || 0, s.offer); this.render(); sfx.fail(); return; }
      if (c === 'eyes' && s.relay) { s.lines.push('[-] Borrowed Eyes refused: a relayed link cannot carry the feed (R1 only). Get within 90 m.'); s.choices = payPage(s.page || 0, s.offer); this.render(); sfx.fail(); return; }
      s.lines.push(`# ${p.name}`);
      s.stage = 'payload'; s.t = 0; s.dur = 1.2; s.payload = p;
      s.trace += p.trace;
    }
    this.render();
  }

  update(dt, h, holding) {
    this.battery = Math.min(100, this.battery + dt * 1.2 * (h.deckRegenK ?? 1));
    if (h.weapon === 'hack' && (this.aimT = (this.aimT || 0) - dt) <= 0) {
      this.aimT = 0.25;
      const ear = h.cunning?.has('ear');
      this.aimE = this.pick(this.game.camera.position.clone(), h.forward, ear ? 85 : 55, ear ? 45 : 30);
      // Line of sight for the machine list, refreshed at a slow rate.
      this.losCache = new Map((this.near || []).slice(0, 6).map(({ e, d }) => [e, d < 70 && this.see(h.eye, e.center, d)]));
      // Blue outline on every machine the deck could breach from here: networked, within 55 m, and
      // in sight (or within 30 m, sniffed through walls). The open session's target stays outlined.
      const want = new Set();
      for (const { e, d } of this.near || []) {
        if (!PROFILES[e.type] || e.hackedT > 0 || d > (ear ? 85 : 55)) continue;
        if (d < (ear ? 45 : 30) || (this.losCache.has(e) ? this.losCache.get(e) : this.see(h.eye, e.center, d))) want.add(e);
      }
      if (this.s?.e?.alive) want.add(this.s.e);
      this.markOutlines(this.game.song?.jammed(h.pos) ? new Set() : want);
    }
    if (h.weapon !== 'hack' && this.outlined?.size && !this.s) this.markOutlines(new Set());
    outlineUniforms.uPulse.value = 0.75 + 0.35 * Math.sin(performance.now() / 260);
    setOutlineWidth(this.s ? 3 : 2);
    this.idleTick(dt, h);
    const s = this.s;
    if (!s) return;
    const e = s.e;
    if (!e.alive) return this.abort('Connection closed: target destroyed.');
    // Keep the link: radio range only, no sight needed once connected. A Sparrow in the air relays it.
    const relay = [this.game.bot, ...(this.game.strays || [])].filter((b) => b?.alive && !b.deadBattery && b.pos)
      .reduce((m, b) => Math.min(m, b.pos.distanceTo(e.center)), Infinity);
    const d = e.center.distanceTo(h.eye);
    s.relay = d > LINK && relay < RELAY;
    if (d > LINK && relay >= RELAY) { if ((s.lostT += dt) > 3) return this.abort('Connection lost (out of radio range — fly a Sparrow closer to relay).'); }
    else s.lostT = 0;
    if (h.weapon !== 'hack') return this.abort('Session closed.');
    if (this.game.song?.jammed(h.pos)) return this.abort('Link drowned in witch-static (your own).');
    s.trace += s.prof.trace * dt * (s.stage.startsWith('pick') ? 0.15 : 0.5); // time to read and choose
    if (s.trace >= 100) return this.traced(h);
    // Keystrokes while a stage runs; an alarm chirp as the trace climbs past 70%.
    if (!s.stage.startsWith('pick') && Math.random() < dt * 14) sfx.key();
    if (s.trace > 70 && (s.alarmT = (s.alarmT || 0) - dt) <= 0) { s.alarmT = 1.4; sfx.alarm(); }
    s.t += dt;
    if (s.stage === 'recon' && s.t >= s.dur) {
      s.lines.push('PORT      STATE SERVICE  VERSION');
      s.lines.push(`catechism ${catechism(e)} · tier T${s.tier}${[' (old: quick to breach, slow to trace)', ' (hardened)', ' (sealed)'][s.tier] || ''}`);
      for (const v of s.prof.svc) { const S = SERVICES[v]; s.lines.push(`${(S.port + (v === 'mavlink' ? '/udp' : v === 'canbus' ? '' : '/tcp')).padEnd(9)} open  ${v.padEnd(8)} ${S.banner}`); }
      if (s.prof.firewall) s.lines.push('note: host firewall drops brute-force logins');
      if (s.tier === 2) {
        // Sealed: signed firmware and a secure element. No universal key.
        const so = Object.keys(EXPLOITS).filter((k) => EXPLOITS[k].sealed && SEALED_OK(k, { song: this.game.song }, e, h));
        s.lines.push(`sealed (T2): signed firmware · secure element · seals ${this.game.song?.seals || 0} · ${library.has(catechism(e)) ? 'flaw on file for ' + catechism(e) : 'no flaw on file for ' + catechism(e)}`);
        if (!so.length) s.lines.push('[!] no seal, no known flaw, no physical access (4 m): only noise from here');
        const dec = shuffle(Object.keys(EXPLOITS).filter((k) => !EXPLOITS[k].sealed));
        s.choices = shuffle([...so, ...dec].slice(0, 3));
        s.stage = 'pick-exploit';
        this.render();
        return;
      }
      // Three exploits: at least one that fits, the rest decoys.
      const good = Object.keys(EXPLOITS).filter((k) => !EXPLOITS[k].sealed && s.prof.svc.some((v) => EXPLOITS[k].svc.includes(v)) && !(s.prof.firewall && k === 'default-creds'));
      const bad = Object.keys(EXPLOITS).filter((k) => !good.includes(k) && !EXPLOITS[k].sealed);
      s.choices = shuffle([good[Math.floor(Math.random() * good.length)], ...shuffle(bad).slice(0, 2)]);
      s.stage = 'pick-exploit';
    } else if (s.stage === 'exploit' && s.t >= s.dur) {
      if (s.fits) {
        sfx.ok(); s.lines.push(`[+] invocation granted · root@${e.T.name.replace(/\s/g, '').toLowerCase()}`); s.page = 0; s.offer = offer(s, this.game); s.choices = payPage(0, s.offer); s.stage = 'pick-payload';
        if (s.exploit === 'seal-sign') { s.trace += 15; this.game.song?.raiseTrace(12, e.position); s.lines.push('note: a seal spent loudly; the ward may notice and rotate'); }
        if (learn(catechism(e))) s.lines.push(`catechism ${catechism(e)} filed in the library`);
      } else if (s.tier === 2) {
        s.lines.push(EXPLOITS[s.exploit].sealed ? '[-] refused: you lack what it needs (seal / flaw / contact)' : '[-] signature check: rejected (sealed T2) — IDS alert raised');
        s.trace += 25;
        this.game.song?.raiseTrace(15, e.position);
        this.game.enemies?.alert?.(e, h.pos.clone(), 30);
        const so = Object.keys(EXPLOITS).filter((k) => EXPLOITS[k].sealed && SEALED_OK(k, { song: this.game.song }, e, h));
        s.choices = shuffle([...so, ...shuffle(Object.keys(EXPLOITS).filter((k) => !EXPLOITS[k].sealed && k !== s.exploit))].slice(0, 3));
        s.stage = 'pick-exploit';
        sfx.fail();
      } else {
        s.lines.push('[-] exploit failed — IDS alert raised');
        s.trace += 25;
        this.game.song?.raiseTrace(15, e.position);
        this.game.enemies?.alert?.(e, h.pos.clone(), 30);
        const good = Object.keys(EXPLOITS).filter((k) => !EXPLOITS[k].sealed && s.prof.svc.some((v) => EXPLOITS[k].svc.includes(v)) && !(s.prof.firewall && k === 'default-creds'));
        s.choices = shuffle([good[0], ...shuffle(Object.keys(EXPLOITS).filter((k) => !good.includes(k) && k !== s.exploit && !EXPLOITS[k].sealed)).slice(0, 2)]);
        s.stage = 'pick-exploit';
        sfx.fail();
      }
    } else if (s.stage === 'payload' && s.t >= s.dur) {
      let pid = s.payload.id;
      if (pid === 'honey' && this.game.human?.shepherdCore) { pid = 'honey:wolf'; this.game.human.shepherdCore = false; s.lines.push('[!] the Shepherd core takes the mast: a rival planner sings. Running a planner smells of Hollowing.'); }
      if (pid === 'verse' || pid === 'writ' || pid === 'tremor') { const a = this.game.human.aimPoint?.() || h.pos.clone().addScaledVector(h.forward, 45); pid = `${pid}:${a.x.toFixed(1)}:${a.z.toFixed(1)}`; }
      this.game.applyHack(e, pid);
      if (this.game.role === 'cunning') this.game.callMarks?.([e], ROLE_K.cunning.callMark); // hand-off: the lance sees what the deck opened
      if (pid === 'rollback') e.rollback = true;
      this.game.song?.raiseTrace(s.payload.trace * 0.5 * (hasBook('canons') ? 0.85 : 1), e.position);
      if (s.payload.id === 'iff') this.game.hackCam = { e, until: performance.now() + 25000 };
      if (s.payload.id === 'eyes') this.game.hackCam = { e, until: performance.now() + 20000 };
      if (s.payload.id === 'hollow') { this.game.hackCam = { e, until: performance.now() + 25000 }; const v = isUnbound() ? getStanding() : addStanding(-8); this.game.hud.toast(`Hood down. It is awake in there, and it is reading you back. (Eyrie standing ${v})`, 2600); }
      s.lines.push(`[+] the Word is rendered. ${{ iff: 'Target now treats machines as hostile.', halt: 'Watchdog cut its power.', beacon: 'Beacon live.', verse: 'Verse sung: they walk to your mark.', claim: 'Claim posted: the bidders stand down.', eyes: 'Feed open.', hollow: 'You are inside it. It is inside you.', ears: 'Every voice near it plotted.', fever: 'Its cores run hot.', stale: 'Old all-clear replayed.', unbal: 'Its gimbals drift.', starve: 'Heartbeat starved.', rollback: 'Catechism rolled back to an old version.', friend: 'It takes you for kin, for now.', busoff: 'The bus floods; its limbs fall slack.', bell: 'Its clock drifts: the Song passes it by.', writ: 'Writ posted: the squad holds your mark.', honey: 'They associate to your mast.', sunder: 'The host splits: two maps, two minds.', dazzle: 'Strobe: its sense-table is white.', landmark: 'Its reckoning drifts.', tremor: 'Footfalls through the stone.', whisper: 'It hears an order you never spoke.', gyro: 'Its gyros sing themselves sick.', stall: 'Joints grind against the stops.', wake: 'It will not sleep.', forgeq: 'The charge queue fills with ghosts.' }[s.payload.id]}`);
      s.lines.push('logout');
      sfx.ok();
      this.lastLines = s.lines.slice(-6);
      this.render(true);
      this.s = null;
      return;
    }
    this.render();
  }

  traced(h) {
    const s = this.s;
    s.lines.push('!! TRACED — counter-intrusion: link burned, position exposed');
    this.game.song?.raiseTrace(40, h.pos);
    this.lastLines = s.lines.slice(-6);
    this.render(true);
    this.s = null;
    h.flash = 1;
    this.game.screenFx?.event('traced', { pos: h.pos });
    h.damage(12, 'Hack feedback', { part: 'head' });
    this.game.enemies?.alert?.(s.e, h.pos.clone(), 90);
    s.e.aggro = true;
    sfx.explosion(20);
  }

  markOutlines(want) {
    const prev = this.outlined || new Set();
    for (const e of prev) if (!want.has(e)) { e.hackOutline = false; if (e.mesh) setMeshOutline(e.mesh, false); }
    for (const e of want) if (!prev.has(e)) { e.hackOutline = true; if (e.mesh) setMeshOutline(e.mesh, true); }
    this.outlined = want;
  }

  render(final = false) {
    this.dirty = true;
    if (final) this.finalT = 2;
  }

  /* ---------------- Scrying-slate: the tablet UI ----------------
     Built once, refreshed ~10x a second while the hack deck is in hand: ASCII radar, nearest
     machines, a Wireshark-style capture of the machines' chatter, hex dump, and the breach terminal. */
  buildSlate() {
    this.el.innerHTML = `<div class="sl-bezel"><div class="sl-screen">
      <div class="sl-head"><b>SCRYING-SLATE</b><span class="sl-if">Capturing from wlan0mon · [R] pause</span><span class="sl-bat"></span><span class="sl-clock"></span></div>
      <div class="sl-filter"><span class="sl-fi">⏵</span><span class="sl-ftxt"></span></div>
      <div class="sl-top"><div class="sl-rwrap"><pre class="sl-radar"></pre><div class="sl-feed" hidden><canvas width="192" height="120"></canvas><i class="sl-br"></i><span class="sl-flab"></span></div></div>
        <div class="sl-near"><div class="sl-cap">airodump-ng · wlan0mon · CH 6</div><table class="sl-tab"><thead><tr><th>ID</th><th>TYPE</th><th>PWR</th><th>RNG</th><th>BRG</th><th>ADDR</th><th>ENC</th><th>SVC</th></tr></thead><tbody></tbody></table></div></div>
      <div class="sl-pkw"><table class="sl-pk"><thead><tr><th>No.</th><th>Time</th><th>Source</th><th>Destination</th><th>Protocol</th><th>Length</th><th>Info</th></tr></thead><tbody></tbody></table></div>
      <div class="sl-bot"><div class="sl-det"><pre class="sl-tree"></pre><pre class="sl-hex"></pre></div><div class="sl-term"></div></div>
      <div class="sl-status"><span class="sl-dot">●</span><span class="sl-st1">wlan0mon: &lt;live capture in progress&gt;</span><span class="sl-st2"></span><span>Profile: Default</span></div>
    </div></div>`;
    this.q = (c) => this.el.querySelector(c);
    this.feed = { box: this.q('.sl-feed'), cv: this.q('.sl-feed canvas'), lab: this.q('.sl-flab') };
    this.pk = []; this.pkN = 0; this.pkT = 0; this.t0 = performance.now(); this.sweep = 0; this.uiT = 0;
    this.built = true;
  }

  idleTick(dt, h) {
    const g = this.game;
    const show = h.alive && h.weapon === 'hack' && g.controlMode !== 'drone' && !h.vehicle;
    if (!show && !this.s && !(this.finalT > 0)) { if (!this.el.hidden) { this.el.hidden = true; this.el.classList.remove('up'); } return; }
    if (!this.built) this.buildSlate();
    if (this.el.hidden) { this.el.hidden = false; requestAnimationFrame(() => this.el.classList.add('up')); }
    const now = performance.now(); dt = Math.min(0.25, (now - (this.lastNow || now)) / 1000); this.lastNow = now; // wall clock: low frame rates must not thin the capture
    this.finalT = Math.max(0, (this.finalT || 0) - dt);
    this.sweep += dt * 2.2;
    // Traffic: nearby machines chatter on their services; our own probes during a session.
    this.near = (g.enemies?.list || []).filter((e) => e.alive && e.position.distanceTo(h.pos) < 140)
      .map((e) => ({ e, d: e.position.distanceTo(h.pos) })).sort((a, b) => a.d - b.d).slice(0, 12);
    if (!this.paused && (this.pkT -= dt) <= 0) {
      this.pkT = 0.08 + Math.random() * 0.22;
      const p = this.s && Math.random() < 0.65 ? this.sessionPacket() : this.ambientPacket();
      if (p) { p.no = ++this.pkN; p.t = ((performance.now() - this.t0) / 1000).toFixed(3); this.pk.push(p); if (this.pk.length > 120) this.pk.shift(); this.dirty = true; }
    }
    if ((this.uiT -= dt) > 0 && !this.dirty) return;
    this.uiT = 0.1; this.dirty = false;
    this.draw(h);
  }

  // Stop/start the capture, like Wireshark's red square: the list freezes so a row can be read.
  togglePause() {
    if (!this.built) return;
    this.paused = !this.paused;
    this.q('.sl-st1').textContent = this.paused ? 'wlan0mon: <capture stopped>' : 'wlan0mon: <live capture in progress>';
    this.q('.sl-dot').classList.toggle('off', this.paused);
    this.q('.sl-if').textContent = this.paused ? 'Capture stopped · [R] resume' : 'Capturing from wlan0mon · [R] pause';
    this.dirty = true;
  }

  ambientPacket() {
    const n = this.near;
    if (!n?.length || Math.random() < 0.12) {
      const a = `10.66.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;
      return { src: a, dst: 'ff:ff:ff:ff:ff:ff', proto: 'ARP', len: 42, info: `Who has 10.66.0.1? Tell ${a}` };
    }
    const { e } = n[Math.min(n.length - 1, Math.floor(Math.random() ** 2 * n.length))];
    const prof = PROFILES[e.type];
    const me = ip(e.id), sys = (e.id * 7) % 250;
    if (!prof) return { src: me, dst: '—', proto: 'RF', len: 0, info: 'air-gapped: no emissions' };
    const v = prof.svc[Math.floor(Math.random() * prof.svc.length)];
    const P = e.position;
    const T = {
      mavlink: () => (Math.random() < 0.5
        ? { proto: 'MAVLink', len: 17 + 9, info: `HEARTBEAT sys=${sys} type=${e.T.kind === 'flyer' ? 'QUADROTOR' : 'GROUND_ROVER'} armed` }
        : { proto: 'MAVLink', len: 28 + 9, info: `GLOBAL_POSITION_INT x=${P.x.toFixed(0)} z=${P.z.toFixed(0)} alt=${P.y.toFixed(0)}` }),
      mqtt: () => ({ proto: 'MQTT', len: 60 + ((Math.random() * 40) | 0), info: `Publish Message [host/ward/${['tasking', 'contacts', 'muster', 'status'][(Math.random() * 4) | 0]}]` }),
      telnet: () => ({ proto: 'TELNET', len: 66, info: Math.random() < 0.5 ? 'Telnet Data: BusyBox v1.21 login:' : 'Telnet Data: keepalive' }),
      ssh: () => ({ proto: 'SSHv2', len: 90 + ((Math.random() * 300) | 0), info: 'Server: Encrypted packet' }),
      http: () => ({ proto: 'HTTP', len: 200 + ((Math.random() * 200) | 0), info: Math.random() < 0.5 ? 'GET /api/status HTTP/1.1' : 'HTTP/1.1 200 OK (application/json)' }),
      fwupd: () => ({ proto: 'TLSv1.2', len: 120 + ((Math.random() * 900) | 0), info: 'Application Data (fwupd)' }),
      canbus: () => ({ proto: 'CAN', len: 16, info: `ID 0x${(0x100 + ((Math.random() * 0x500) | 0)).toString(16)} DLC 8 ${Array.from({ length: 4 }, () => ((Math.random() * 256) | 0).toString(16).padStart(2, '0')).join(' ')}` }),
    }[v]();
    return { src: me, dst: v === 'mavlink' ? '10.66.0.1' : v === 'canbus' ? 'can0' : `10.66.0.${(e.id % 9) + 1}`, ...T, e };
  }

  sessionPacket() {
    const s = this.s, me = '10.66.250.7', tgt = ip(s.e.id);
    const svc = s.prof.svc, port = () => SERVICES[svc[(Math.random() * svc.length) | 0]].port;
    if (s.stage === 'recon') {
      const pt = Math.random() < 0.3 ? port() : [21, 22, 23, 80, 443, 1883, 8080, 8443, 14550][(Math.random() * 9) | 0];
      return Math.random() < 0.5 ? { src: me, dst: tgt, proto: 'TCP', len: 58, info: `54012 → ${pt} [SYN] Seq=0 Win=1024`, mine: true }
        : { src: tgt, dst: me, proto: 'TCP', len: 54, info: `${pt} → 54012 [${svc.some((v) => SERVICES[v].port === pt) ? 'SYN, ACK' : 'RST, ACK'}]`, mine: true };
    }
    if (s.stage.startsWith('pick')) return { src: me, dst: tgt, proto: 'TCP', len: 54, info: '[TCP Keep-Alive]', mine: true };
    const x = s.exploit;
    const lab = s.stage === 'payload' ? { proto: 'DATA', info: `payload chunk ${((Math.random() * 64) | 0)}/64 → /tmp/.${s.payload?.id}` }
      : { 'default-creds': { proto: 'TELNET', info: 'Telnet Data: admin / admin' }, 'weak-key': { proto: 'SSHv2', info: 'Client: Key Exchange Init (rsa-512)' },
        'mqtt-noauth': { proto: 'MQTT', info: 'Publish Message [host/cmd/override]' }, 'mav-inject': { proto: 'MAVLink', info: 'COMMAND_LONG cmd=MAV_CMD_DO_SET_MODE' },
        'unsigned-fw': { proto: 'TLSv1.2', info: 'POST /fw/upload (unsigned.bin)' }, 'can-spoof': { proto: 'CAN', info: 'ID 0x0A0 DLC 8 de ad be ef' },
        overflow: { proto: 'HTTP', info: 'POST /cgi-bin/admin.cgi (Content-Length: 4096 AAAA…)' } }[x] || { proto: 'TCP', info: '' };
    return Math.random() < 0.7 ? { src: me, dst: tgt, len: 60 + ((Math.random() * 400) | 0), ...lab, mine: true } : { src: tgt, dst: me, proto: 'TCP', len: 54, info: '[ACK]', mine: true };
  }

  // Wireshark's default colouring rules (pastel rows, dark text), first match wins.
  colorRule(p) {
    if (p.proto === 'RF') return 'c-bad';
    if (p.proto === 'ARP') return 'c-arp';
    if (p.proto === 'TCP' && /RST/.test(p.info)) return 'c-rst';
    if (p.proto === 'TCP' && /SYN|FIN/.test(p.info)) return 'c-syn';
    if (p.proto === 'HTTP') return 'c-http';
    if (p.proto === 'MAVLink') return 'c-udp';
    if (p.proto === 'CAN') return 'c-can';
    return 'c-tcp';
  }

  // Packet details pane: the protocol tree for the selected packet, outer layers collapsed (▸) and the
  // innermost one expanded (▾), the way Wireshark opens a packet.
  dissect(p) {
    const hex = (n) => Array.from({ length: n }, (_, i) => ((p.no * 31 + i * 97) & 255).toString(16).padStart(2, '0')).join('');
    const mac = (a) => (a.startsWith('ff:') ? a : a === 'can0' ? '—' : '02:00:' + a.split('.').map((n) => (+n || 0).toString(16).padStart(2, '0')).join(':'));
    const T = [`▸ Frame ${p.no}: ${p.len} bytes on wire (${p.len * 8} bits), ${p.len} bytes captured on interface wlan0mon`];
    if (p.proto === 'RF') return [...T, '▾ Radiotap Header v0', '    Antenna signal: none — air-gapped, no emissions'];
    if (p.proto === 'CAN') {
      const [, id, , , ...b] = p.info.split(' ');
      return [...T, '▸ Linux cooked capture v2', `▾ Controller Area Network, ID: ${parseInt(id, 16)} (${id}), Length: 8`, `    Identifier: ${id}`, '    Frame-Type: Data', `    Data: ${b.join('')}`];
    }
    T.push(`▸ IEEE 802.11 QoS Data, Flags: .p.....T`, `▸ Logical-Link Control`);
    if (p.proto === 'ARP') {
      const who = p.info.match(/Tell (\S+)/)?.[1] || p.src;
      return [...T, '▾ Address Resolution Protocol (request)', '    Hardware type: Ethernet (1)', '    Protocol type: IPv4 (0x0800)', '    Opcode: request (1)', `    Sender MAC address: ${mac(who)}`, `    Sender IP address: ${who}`, '    Target MAC address: 00:00:00:00:00:00', '    Target IP address: 10.66.0.1'];
    }
    T.push(`▸ Internet Protocol Version 4, Src: ${p.src}, Dst: ${p.dst}`);
    const svcPort = { MAVLink: 14550, MQTT: 1883, TELNET: 23, SSHv2: 22, HTTP: 8080, 'TLSv1.2': 8443 }[p.proto];
    const eph = 40000 + ((p.src + p.dst).split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 20000);
    const raw = p.info.match(/^(\d+) → (\d+)/);
    const server = /^(Server:|HTTP\/1\.1 \d|Telnet Data: BusyBox)/.test(p.info);
    const [sp, dp] = raw ? [raw[1], raw[2]] : p.proto === 'MAVLink' ? [14550, 14550] : server ? [svcPort, eph] : [eph, svcPort || 4444];
    const plen = Math.max(0, p.len - 54), seq = 1 + ((p.no * 977) % 9000);
    if (p.proto === 'MAVLink') T.push(`▸ User Datagram Protocol, Src Port: ${sp}, Dst Port: ${dp}`);
    else T.push(`${p.proto === 'TCP' ? '▾' : '▸'} Transmission Control Protocol, Src Port: ${sp}, Dst Port: ${dp}, Seq: ${seq}, Len: ${plen}`);
    const f = (...l) => l.map((x) => '    ' + x);
    switch (p.proto) {
      case 'TCP': {
        const fl = p.info.match(/\[([A-Z, ]+)\]/)?.[1] || 'ACK';
        const bits = { SYN: 0x002, ACK: 0x010, RST: 0x004, FIN: 0x001, PSH: 0x008 };
        const v = fl.split(', ').reduce((a, k) => a | (bits[k] || 0), 0);
        return [...T, ...f(`Flags: 0x${v.toString(16).padStart(3, '0')} (${fl})`, `Window: ${/Win=(\d+)/.exec(p.info)?.[1] || 502}`, `[Stream index: ${eph % 97}]`)];
      }
      case 'MAVLink': {
        const m = p.info.split(' ')[0], id = { HEARTBEAT: 0, GLOBAL_POSITION_INT: 33, COMMAND_LONG: 76 }[m] ?? 0;
        const kv = Object.fromEntries([...p.info.matchAll(/(\w+)=(\S+)/g)].map((x) => [x[1], x[2]]));
        const body = m === 'HEARTBEAT' ? [`type: MAV_TYPE_${kv.type} (${kv.type === 'QUADROTOR' ? 2 : 10})`, 'autopilot: MAV_AUTOPILOT_GENERIC (0)', 'base_mode: MAV_MODE_FLAG_SAFETY_ARMED (0x80)']
          : m === 'COMMAND_LONG' ? ['command: MAV_CMD_DO_SET_MODE (176)', 'param1: 1 (custom mode)', '[!] Message not signed']
          : [`x: ${kv.x} m`, `z: ${kv.z} m`, `relative_alt: ${kv.alt} m`];
        return [...T, '▾ MAVLink Protocol (v1)', ...f(`Message id: ${m} (${id})`, `System id: ${kv.sys || (p.no % 250)}`, 'Component id: MAV_COMP_ID_AUTOPILOT1 (1)', ...body)];
      }
      case 'MQTT': {
        const topic = p.info.match(/\[(.+)\]/)?.[1] || 'host/status';
        return [...T, '▾ MQ Telemetry Transport Protocol, Publish Message', ...f('Header Flags: 0x30, Message Type: Publish Message, QoS Level: At most once delivery (0)', `Topic Length: ${topic.length}`, `Topic: ${topic}`, `Message: ${topic.endsWith('override') ? 'stand_down' : '{"ward":' + (p.no % 5 + 1) + ',"state":"armed"}'}`)];
      }
      case 'TELNET': return [...T, '▾ Telnet', ...f(`Data: ${p.info.replace('Telnet Data: ', '')}`)];
      case 'SSHv2': return [...T, '▾ SSH Protocol', ...(p.info.startsWith('Client: Key Exchange') ? f('Message Code: Key Exchange Init (20)', 'server_host_key_algorithms: ssh-rsa', '[!] host key: RSA 512 bit (factorable)') : f(`Packet Length (encrypted): ${hex(4)}`, `Encrypted Packet: ${hex(14)}…`))];
      case 'HTTP': return [...T, '▾ Hypertext Transfer Protocol', ...f(`${p.info.replace(/ \(.*\)$/, '')}\\r\\n`, server ? 'Server: skynetd-admin/0.9\\r\\n' : `Host: ${p.dst}:8080\\r\\n`, server ? 'Content-Type: application/json\\r\\n' : 'User-Agent: ward-relay/2\\r\\n', '\\r\\n')];
      case 'TLSv1.2': return [...T, '▾ Transport Layer Security', ...f('TLSv1.2 Record Layer: Application Data Protocol: Application Data', 'Content Type: Application Data (23)', `Length: ${plen}`, `Encrypted Application Data: ${hex(14)}…`)];
      default: return [...T, `▾ Data (${plen} bytes)`, ...f(`Data: ${hex(16)}…`, `[Length: ${plen}]`)];
    }
  }

  draw(h) {
    const q = this.q, s = this.s;
    q('.sl-bat').textContent = `BAT ${Math.round(this.battery)}%`;
    q('.sl-clock').textContent = new Date().toTimeString().slice(0, 8);
    // Radar: 23 x 9 characters, 120 m radius, forward is up.
    const W = 23, H = 9, R = 120, cx = 11, cy = 4;
    const grid = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => {
      const dx = (x - cx) / cx, dy = (y - cy) / cy, rr = Math.hypot(dx, dy);
      if (rr > 1.04) return ' ';
      if (Math.abs(rr - 1) < 0.09 || Math.abs(rr - 0.5) < 0.07) return '·';
      const a = Math.atan2(dx, -dy), sw = ((this.sweep % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const da = (((a - sw) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      if (da < 0 && da > -0.35) return da > -0.12 ? '▓' : '░';
      return ' ';
    }));
    const sy = Math.sin(h.yaw), cyw = Math.cos(h.yaw);
    const glyph = { walker: 'W', runner: 'r', heavy: 'H', sniper: 'A', crawler: 'T', hk: 'V', swarmer: 'h', diver: 'k', scout: 'm', artillery: 'G', infiltrator: '?', commander: 'M' };
    const now = performance.now() / 1000;
    for (const { e } of this.near || []) {
      // The Song is thin: a sector in eighths and a range band, refreshed when the machine next sings.
      // Only the machine you are inside reads exactly.
      let px = e.position.x, pz = e.position.z;
      const ear = !this.game.song?.jammed(h.pos) && e.position.distanceTo(h.pos) < 45; // Ear-Trumpet: close verses read true
      if (!(s && s.e === e) && !ear) {
        const r = e._rumour;
        if (!r || now - r.t > 3 + (e.id % 5) * 0.4) {
          const ddx = px - h.pos.x, ddz = pz - h.pos.z, a = Math.round(Math.atan2(ddx, ddz) / (Math.PI / 4)) * (Math.PI / 4);
          const band = Math.max(15, Math.round(Math.hypot(ddx, ddz) / 30) * 30);
          e._rumour = { x: h.pos.x + Math.sin(a) * band, z: h.pos.z + Math.cos(a) * band, t: now };
        }
        px = e._rumour.x; pz = e._rumour.z;
      }
      const dx = px - h.pos.x, dz = pz - h.pos.z;
      const fx = dx * cyw - dz * sy, fz = -(dx * sy + dz * cyw); // right, forward
      const gx = Math.round(cx + (fx / R) * cx), gy = Math.round(cy - (fz / R) * cy);
      if (gy >= 0 && gy < H && gx >= 0 && gx < W) grid[gy][gx] = (s && s.e === e) ? '◆' : (glyph[e.type] || 'x');
    }
    // The Listening Map: a Shepherd in earshot shows its forge, its beliefs and the gap it is closing.
    for (const m of this.game.shepherd?.listening(h.pos) || []) {
      const dx = m.pos.x - h.pos.x, dz = m.pos.z - h.pos.z, fx = dx * cyw - dz * sy, fz = -(dx * sy + dz * cyw);
      const gx = Math.round(cx + (fx / R) * cx), gy = Math.round(cy - (fz / R) * cy);
      if (gy >= 0 && gy < H && gx >= 0 && gx < W && grid[gy][gx] === ' ') grid[gy][gx] = m.ch;
    }
    grid[cy][cx] = '@';
    q('.sl-radar').textContent = grid.map((r) => r.join('')).join('\n');
    // Access points / stations, airodump-ng style: signal (dBm), encryption, plus bearing for the hunter.
    const aim = this.aimE;
    q('.sl-tab tbody').innerHTML = (this.near || []).slice(0, 5).map(({ e, d }) => {
      const prof = PROFILES[e.type];
      const brg = ((Math.atan2(e.position.x - h.pos.x, -(e.position.z - h.pos.z)) * 180 / Math.PI + 360) % 360) | 0;
      const pwr = prof ? Math.round(-28 - 20 * Math.log10(Math.max(1, d))) : '';
      const enc = !prof ? '—' : prof.firewall ? 'WPA2' : prof.svc.some((v) => v === 'mavlink' || v === 'mqtt') ? 'OPN' : prof.svc.includes('telnet') ? 'WEP' : 'WPA';
      const cls0 = s?.e === e ? 'tgt' : aim === e ? 'aim' : e.hackedT > 0 ? 'own' : e.hackOutline ? 'hk' : '';
      const cls = cls0;
      return `<tr class="${cls}"><td>${String(e.id).padStart(3, '0')}</td><td>${e.T.name} <small>T${tierOf(e)}·${prof ? catechism(e) : '—'}</small></td><td>${pwr}</td><td>${d.toFixed(0)}m</td><td>${String(brg).padStart(3, '0')}°</td><td>${prof ? ip(e.id) : '—'}</td><td>${enc}</td><td>${prof ? prof.svc.join(',') : 'air-gap'}</td></tr>`;
    }).join('') || '<tr><td colspan="8">no emitters in range</td></tr>';
    // Display filter: a live session narrows the capture to the target, like typing ip.addr == … in Wireshark.
    const tip = s ? ip(s.e.id) : null;
    const shown = tip ? this.pk.filter((p) => p.src === tip || p.dst === tip) : this.pk;
    const ft = q('.sl-filter');
    ft.classList.toggle('on', !!tip);
    q('.sl-ftxt').textContent = tip ? `ip.addr == ${tip}` : 'Apply a display filter … <Ctrl-/>';
    // Packet list: as many rows as the pane holds, newest at the bottom, newest one selected.
    const wrap = q('.sl-pkw'), rowH = this.rowH || 15, headH = q('.sl-pk thead').offsetHeight || 14;
    const nRows = Math.max(2, Math.floor((wrap.clientHeight - headH) / rowH));
    const rows = shown.slice(-nRows), sel = rows[rows.length - 1];
    q('.sl-pk tbody').innerHTML = rows.map((p) => `<tr class="${this.colorRule(p)}${p === sel ? ' sel' : ''}"><td>${p.no}</td><td>${p.t}</td><td>${p.src}</td><td>${p.dst}</td><td>${p.proto}</td><td>${p.len}</td><td>${p.info}</td></tr>`).join('');
    const r0 = q('.sl-pk tbody tr'); if (r0 && r0.offsetHeight) this.rowH = r0.offsetHeight;
    q('.sl-st2').textContent = `Packets: ${this.pkN} · Displayed: ${tip ? shown.length : this.pkN} (${tip ? ((shown.length / Math.max(1, this.pkN)) * 100).toFixed(1) : '100.0'}%)`;
    // Details + bytes panes for the selected packet.
    if (sel && sel !== this.hexOf) {
      this.hexOf = sel;
      q('.sl-tree').textContent = this.dissect(sel).join('\n');
      const bytes = Array.from(`${sel.src}>${sel.dst}|${sel.info}`).map((c) => c.charCodeAt(0) & 255);
      const lines = [];
      for (let o = 0; o < Math.min(48, bytes.length); o += 16) {
        const b = bytes.slice(o, o + 16);
        lines.push(`${o.toString(16).padStart(4, '0')}  ${b.map((x) => x.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${b.map((x) => (x > 31 && x < 127 ? String.fromCharCode(x) : '.')).join('')}`);
      }
      q('.sl-hex').textContent = lines.join('\n');
    }
    // Terminal.
    const S = s || {};
    const bar = (k) => `<i style="width:${Math.min(100, k * 100).toFixed(0)}%"></i>`;
    const stage = { recon: 'RECON', 'pick-exploit': 'EXPLOIT', exploit: 'EXPLOIT', 'pick-payload': 'PAYLOAD', payload: 'PAYLOAD' }[S.stage] || 'IDLE';
    const song = this.game.song;
    let html = `<div class="hk-head ward"><span>WARD TRACE ${Math.round(song?.trace || 0)}%${song?.pend.length ? ' · gossip travelling' : ''}</span><span>HARP ${song?.harps ?? 0}${song?.jammed(h.pos) ? ' · DEAF (witch-static)' : ''}</span></div>`;
    html += `<div class="hk-head"><b>${S.e ? `${S.e.T.name} · ${ip(S.e.id)}` : aim ? `aimed: ${aim.T.name} · ${PROFILES[aim.type] ? ip(aim.id) : 'air-gapped'}` : 'no target'}</b><span>${stage}</span></div>`;
    const lines = s ? s.lines.slice(-6) : (this.lastLines || ['$ _', 'Aim the slate at a machine within 55 m (30 m through walls) and press Fire. Once in, no sight needed: the link holds to 90 m, farther via a Sparrow.', 'Listening is free: verses within 45 m read true. [G] Song-Harp: witch-static.']);
    html += `<pre>${lines.join('\n')}</pre>`;
    if (S.stage && !S.stage.startsWith('pick') && S.dur) html += `<div class="hk-bar">${bar(S.t / S.dur)}</div>`;
    const pad = this.input?.device === 'pad', touch = this.input?.device === 'touch';
    const keyName = (i) => (pad ? ['X', 'Y', 'B'][i] : String(i + 1));
    if (S.choices) html += `<div class="hk-choices">${S.choices.map((c, i) => `<button type="button" data-c="${i + 1}">${touch ? '' : `<kbd${pad ? ` class="pad pad-${keyName(i).toLowerCase()}"` : ''}>${keyName(i)}</kbd>`} ${EXPLOITS[c]?.name || PAYLOADS.find((p) => p.id === c)?.name || 'More hexes…'}</button>`).join('')}</div>`;
    if (s) html += `<div class="hk-trace"><span>TRACE</span><div class="hk-bar bad">${bar((S.trace || 0) / 100)}</div></div>`;
    if (s) html += `<div class="hk-trace"><span>LINK</span><small>${s.lostT > 0 ? 'SIGNAL LOST ' + (3 - s.lostT).toFixed(1) + 's' : s.relay ? 'RELAY via Sparrow' : 'direct radio'}</small></div>`;
    q('.sl-term').innerHTML = html;
  }
}

// Simulated hack for NPC hackers: returns seconds needed and success odds for a machine.
export function npcHackPlan(e) {
  const prof = PROFILES[e.type];
  if (!prof) return null;
  const best = Math.min(...Object.values(EXPLOITS).filter((x) => prof.svc.some((v) => x.svc.includes(v))).map((x) => x.time));
  return { time: 1.6 + best + 1.2 + (prof.firewall ? 1.5 : 0), odds: prof.firewall ? 0.55 : 0.85 };
}

/* First-time hints: each system explains itself once, the first time it matters, then never again
   (kept per device; Settings → "First-time hints" turns them off, "Show hints again" resets them).
   One at a time, queued, quiet: a small terminal card under the compass, not a toast. */

const KEY = 'skydrone.hints';
const touch = () => document.body.classList.contains('touch');
// Input.setDevice keeps body[data-device] current: 'pad' gets the gamepad wording where a rule has one.
const onPad = () => document.body.dataset.device === 'pad';

// [id, test(game) -> bool, desktop text, touch text?, gamepad text?]
const RULES = [
  ['start', (g) => g.elapsed > 4, 'You are the Falconer. WASD move · Shift sprint · C crouch · T hood up and launch a Sparrow · F use what is in front of you.', 'You are the Falconer. Left stick moves · ⌁ hood up and launch a Sparrow · the hand button uses what is in front of you.', 'You are the Falconer. Left stick moves · L3 sprint · B crouch · View hood up and launch a Sparrow · D-pad ▼ uses what is in front of you. Hold RB for the action wheel.'],
  ['drone', (g) => g.controlMode === 'drone', 'Flying. Your body stands where you left it: blind and deaf. T again lifts the hood. The SIG bar is your tether: stone, water and canopy eat it.', 'Flying. Your body stands where you left it, blind and deaf. ⌁ lifts the hood. Watch SIG: stone, water and canopy eat it.', 'Flying. Your body stands where you left it: blind and deaf. View again lifts the hood. The SIG bar is your tether: stone, water and canopy eat it.'],
  ['parked', (g) => g.controlMode !== 'drone' && !!g.bot?.alive && !!g.human?.alive && g.elapsed > 6, 'Your Sparrow holds where you left it, awaiting orders. T flies it again. An armed bird stands Sentry over you: O toggles it.', 'Your Sparrow holds where you left it, awaiting orders. ⌁ flies it again. An armed bird stands Sentry over you: press ✦ and pick Sentry to toggle it.', 'Your Sparrow holds where you left it, awaiting orders. View flies it again. An armed bird stands Sentry over you: hold RB, pick Sentry.'],
  ['signal', (g) => g.controlMode === 'drone' && g.bot?.signalRatio > 0.65, 'Signal thinning. Climb, get a clear line back to your hand, or set Signal-Lanterns (kit, K) to relay it further.'],
  ['seen', (g) => (g.bb?.seen || 0) > 0, 'A machine has your scent. Break line of sight, crouch in shadow, or go prone: they search where they last saw you, then give up.'],
  ['slate', (g) => g.human?.weapon === 'hack', 'The hack slate. Aim at a machine and hold Fire to scan; pick an exploit, then a payload. Everything you send raises the ward’s Trace.', 'The hack slate. Aim at a machine and hold Fire to scan; pick an exploit, then a payload. Every send raises the ward’s Trace.'],
  ['trace', (g) => (g.song?.trace || 0) > 35, 'Trace is how loudly the Host hears you. High Trace brings raids and the Fetch. It ebbs if you go quiet; witch-static and cut cables deafen it.'],
  ['junction', (g) => !!g.loom?.junctions?.some((j) => !j.dead && g.human && j.pos.distanceTo(g.human.pos) < 12), 'A Crown-Web junction box. With the slate out, hold F at it to drop into the Loom: fly the wire and cast Hexes at nodes. Your body stays here.'],
  ['loom', (g) => !!g.loom?.active, 'The Loom. 1–4 pick a Hex, Fire at a node casts it. Thread pays, Trace builds: past 40 Briars grow toward you. R unplugs, G cuts the thread.'],
  ['loot', (g) => !!(g.human && g.loot?.nearest?.(g.human.pos)), 'Salvage. Hold F over bodies, gear and machine wrecks: ammo, physick, scrap. Scrap crafts kit (hold U) and mends Sparrows.', undefined, 'Salvage. Hold D-pad ▼ over bodies, gear and machine wrecks: ammo, physick, scrap. Scrap crafts kit (action wheel: Craft) and mends Sparrows.'],
  ['hurt', (g) => g.human?.alive && g.human.hp < 45, 'Hurt. H applies a physick kit. Armour wears down where it is struck; refill it at an ammo crate.', 'Hurt. The ✚ button applies a physick kit.', 'Hurt. Hold Y to treat the worst wound. Armour wears down where it is struck; refill it at an ammo crate.'],
  ['water', (g) => !!g.human?.swimNow, 'In the water. Swimming hides you well and drowns your footsteps, but your breath is short and unsealed Sparrows short out under it.'],
  ['hold', (g) => !!g.human?.climb?.held, 'Holding on. Space climbs up or leaps, A and D move along, C lets go. Hanging costs stamina: run out and your hands slip.', 'Holding on. Jump climbs up or leaps, the stick moves you along, crouch lets go. Hanging costs stamina: run out and your hands slip.', 'Holding on. A climbs up or leaps, the left stick moves you along, B lets go. Hanging costs stamina: run out and your hands slip.'],
  ['forge', (g) => !!(g.shepherd?.forge && !g.shepherd.forge.dead && g.human && g.shepherd.forge.pos.distanceTo(g.human.pos) < 40), 'A Demon Forge: the Shepherd plans this ward from here. Shoot it to quench it, or hold F at it with the slate to pull its core quietly.'],
  ['vehicle', (g) => !!(g.human && g.vehicles?.list?.some((v) => v.mesh.group.position.distanceTo(g.human.pos) < 6)), 'A wreck. Hold F to weld it running with scrap; tap F to get in. A passenger can fly a Sparrow while the driver keeps moving.'],
  ['dronelost', (g) => (g.stats?.dronesLost || 0) > 0, 'Sparrow lost. You carry a spare; build or refit more at a forge workbench. A flat battery is final until you recover the bird.'],
  ['intrusion', (g) => !!g.intrusion, 'A machine is breaking into your link! Press J to frequency-hop (a short blackout), or break its line of sight.', undefined, 'A machine is breaking into your link! Hold RB and pick Frequency hop (a short blackout), or break its line of sight.'],
  [(g) => `role:${g.role}`, (g) => g.elapsed > 12 && (!!g.net || (g.role && g.role !== 'falconer')), (g) => ({ falconer: 'Lance role: Falconer. Your marks last longer and reach the whole lance. Hood-glass: aim down sights at a machine for half a second to mark it on foot.', cunning: 'Lance role: Cunning-man. Cheaper, quieter probes and a deck that recharges twice as fast. Every machine you hijack is called to the lance as a mark.', sapper: 'Lance role: Sapper. Wider, longer EMP; two extra grenades; called marks take more from you. A lance-mate’s mark you break pays you both.' }[g.role] || '')],
  ['counterhex', (g) => g.upg?.size > 0, 'Counter-Hexes fitted. Each has a catch; † items cost Eyrie standing every ward you fly them.'],
];

export class Hints {
  constructor(game) {
    this.game = game; this.t = 0; this.queue = []; this.showT = 0;
    try { this.done = new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { this.done = new Set(); }
    this.el = document.createElement('div'); this.el.id = 'hint'; this.el.hidden = true;
    (document.getElementById('hud') || document.body).appendChild(this.el);
  }
  static reset() { try { localStorage.removeItem(KEY); } catch {} }
  save() { try { localStorage.setItem(KEY, JSON.stringify([...this.done])); } catch {} }
  update(dt, on) {
    if (this.showT > 0 && (this.showT -= dt) <= 0) this.el.hidden = true;
    if (!on) { if (!this.el.hidden) this.el.hidden = true; return; }
    if ((this.t -= dt) > 0) return;
    this.t = 0.5;
    const g = this.game;
    for (const [rid, test, text, ttext, ptext] of RULES) {
      const id = typeof rid === 'function' ? rid(g) : rid; // per-variant ids (one note per lance role)
      if (this.done.has(id) || this.queue.some((q) => q.id === id)) continue;
      let hit = false; try { hit = !!test(g); } catch { hit = false; }
      if (!hit) continue;
      const t = onPad() && ptext ? ptext : touch() && ttext ? ttext : text, msg = typeof t === 'function' ? t(g) : t;
      this.done.add(id); this.save(); if (msg) this.queue.push({ id, text: msg });
    }
    if (this.showT <= 0 && this.queue.length) {
      const q = this.queue.shift();
      this.el.innerHTML = `<b>▸ FIELD NOTE</b> ${q.text}`;
      this.el.hidden = false; this.showT = 7 + q.text.length / 40;
    }
  }
  dispose() { this.el.remove(); }
}

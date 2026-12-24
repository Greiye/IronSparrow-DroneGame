/* Weapon familiarity: how used the Falconer is to each weapon, 0 to 1, kept between runs. A new weapon sways,
   scatters and reloads worse than its card says; halfway it is exactly as made; mastered, it is steadier and
   faster. Ported from Parkour-Movement (addons/parkour_weapons/WeaponFamiliarity.cs), whose XP per weapon is
   adapted from Weapon Mastery by Sk (MIT, see weapon-mastery-LICENSE.txt). Pure, so the rules can be tested.

   Any attack teaches at first. Past PRACTICE_LIMIT only hits do. A fitting that changes the weight takes some of
   it away until the hands adjust. */
export const FAM = {
  MAX_XP: 3000, CURVE: 0.6,
  CARRY: 0.5, // of the best weapon in the same family
  PRACTICE_LIMIT: 0.25, PRACTICE_SHARE: 0.5, // attacks that hit nothing
  WEIGHT_LOSS: 0.5, WEIGHT_MOST: 0.15, WEIGHT_XP: 100, // lost per 100% change of weight, at most, and the XP that closes two thirds of it
  MELEE_XP: 15,
};
export const FAMILY = {
  rifle: 'bows', pistol: 'bows', shotgun: 'bows', crossbow: 'bows',
  wyrmfire: 'host', hailgun: 'host',
  machete: 'melee', hammer: 'melee',
};
export const RATES = { off: 0, normal: 1, x10: 10, x100: 100, max: 0 }; // max: everything counts as mastered, nothing is learned
const KEY = 'skydrone.familiarity';
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export const xpFor = (level) => FAM.MAX_XP * clamp01(level) ** (1 / FAM.CURVE);
// XP for one shot that hits: slow weapons teach more a shot, so a magazine of any of them is worth about the same.
export const shotXp = (W) => Math.min(20, Math.max(2, 20 / (W.rate || 1)));

export class Familiarity {
  constructor(saved = null) {
    const nums = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => k in FAMILY && Number.isFinite(v) && v >= 0));
    this.xp = nums(saved?.xp); // weapon -> XP
    this.used = nums(saved?.used); // weapon -> the weight the hands expect (1 = as made)
    this.weight = {};
    this.rate = 'normal';
  }
  // From XP alone, whatever the weight or the rate.
  learned(k) { return clamp01((this.xp[k] || 0) / FAM.MAX_XP) ** FAM.CURVE; }
  lostToWeight(k) {
    const real = this.weight[k], used = this.used[k];
    return real && used ? Math.min(FAM.WEIGHT_MOST, FAM.WEIGHT_LOSS * Math.abs(real - used) / used) : 0;
  }
  level(k) { return this.rate === 'max' ? 1 : Math.max(0, this.learned(k) - this.lostToWeight(k)); }
  levelName(k) { const l = this.level(k); return l >= 0.995 ? 'Mastered' : l >= 0.75 ? 'Practised' : l >= 0.5 ? 'Comfortable' : l >= 0.25 ? 'Learning' : 'Unfamiliar'; }
  text(k) { const lost = this.rate === 'max' ? 0 : this.lostToWeight(k); return `${this.levelName(k)} ${Math.floor(this.level(k) * 100 + 0.01)}%${lost >= 0.005 ? ` (new weight −${Math.round(lost * 100)})` : ''}`; }

  // A weapon taken in hand: what was learned with its family helps with it.
  drawn(k) {
    if (!FAMILY[k]) return;
    const best = Math.max(0, ...Object.keys(FAMILY).filter((o) => o !== k && FAMILY[o] === FAMILY[k]).map((o) => this.learned(o)));
    this.xp[k] = Math.max(this.xp[k] || 0, xpFor(best * FAM.CARRY));
  }
  // Once per attack, whether or not it hurt anything. Returns the new level's name when it changed, else null.
  earn(k, xp, hit) {
    xp *= RATES[this.rate] || 0;
    if (!FAMILY[k] || !(xp > 0)) return null;
    const was = this.levelName(k), real = this.weight[k], had = this.xp[k] || 0, limit = hit ? FAM.MAX_XP : xpFor(FAM.PRACTICE_LIMIT);
    if (real && this.used[k]) this.used[k] = real + (this.used[k] - real) * Math.exp(-xp / FAM.WEIGHT_XP);
    if (had < limit) this.xp[k] = Math.min(limit, had + xp * (hit ? 1 : FAM.PRACTICE_SHARE));
    const now = this.levelName(k);
    return now === was ? null : now;
  }
  // Again whenever a fitting changes it.
  setWeight(k, w) { if (!FAMILY[k]) return; this.weight[k] = w; this.used[k] ||= w; }
  setLevel(k, level) { if (!FAMILY[k]) return; this.xp[k] = xpFor(level); if (this.weight[k]) this.used[k] = this.weight[k]; }
  reset() { this.xp = {}; this.used = { ...this.weight }; }

  // Multipliers: 1 at half. Bows and guns gain no damage; a bolt is as deadly whoever looses it.
  scale(mastered, k) { return FAMILY[k] ? mastered ** (Math.round((2 * this.level(k) - 1) * 1e4) / 1e4) : 1; }
  sway(k) { return this.scale(0.5, k); } // sight sway, scatter and recoil
  time(k) { return this.scale(0.8, k); } // reload, draw and swing
  arc(k) { return this.scale(1.15, k); }
  damage(k) { return FAMILY[k] === 'melee' ? this.scale(1.15, k) : 1; }

  save() { try { localStorage.setItem(KEY, JSON.stringify({ xp: this.xp, used: this.used })); } catch { /* private mode */ } }
  static load() { let s = null; try { s = JSON.parse(localStorage.getItem(KEY)); } catch { s = null; } return new Familiarity(s); }
}

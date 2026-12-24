/* Gunsmith (the bowyer's bench; the file keeps its old name): mods fitted to the magazine crossbows.
   Four slots per crossbow (sight, rail, magazine, stock); each option scales the base HUMAN_WEAPONS stats.
   heft: how it changes the weight, which costs a little familiarity until the hands adjust (familiarity.js).
   Fitted mods persist between runs; fitting costs silver. A few mods also show on the viewmodel
   (string-hush dampers, long rail, long glass). */
import * as THREE from 'three';
import { HUMAN_WEAPONS } from './human.js';

export const MOD_SLOTS = {
  sight: {
    name: 'Sight',
    opts: {
      iron: { name: 'Iron', cost: 0, info: 'Bodycam aim.' },
      reflex: { name: 'Reflex', cost: 60, info: 'Aimed spread −20%.', fx: { heft: 1.03, adsSpread: 0.8 } },
      glass: { name: 'Long glass', cost: 120, info: 'Aimed spread −40%, hip spread +15%.', fx: { heft: 1.12, adsSpread: 0.6, spread: 1.15 } },
    },
  },
  barrel: {
    name: 'Rail',
    opts: {
      std: { name: 'Standard', cost: 0, info: '' },
      long: { name: 'Long rail', cost: 80, info: 'Range +30%, spread −15%, recoil +10%.', fx: { heft: 1.15, range: 1.3, spread: 0.85, adsSpread: 0.85, recoil: 1.1 } },
      hush: { name: 'String-hush', cost: 140, info: 'Felt dampers on the string: machines hear the loose at 40% range. Damage −8%.', fx: { heft: 1.05, dmg: 0.92, noise: 0.4 } },
    },
  },
  mag: {
    name: 'Magazine',
    opts: {
      std: { name: 'Standard', cost: 0, info: '' },
      ext: { name: 'Tall magazine', cost: 90, info: 'Capacity +50%, reload +20%.', fx: { heft: 1.2, mag: 1.5, reload: 1.2 } },
      quick: { name: 'Twin clips', cost: 70, info: 'Reload −30%.', fx: { heft: 1.12, reload: 0.7 } },
    },
  },
  stock: {
    name: 'Stock',
    opts: {
      std: { name: 'Standard', cost: 0, info: '' },
      heavy: { name: 'Weighted', cost: 70, info: 'Recoil −30%, swap slower.', fx: { heft: 1.25, recoil: 0.7, swap: 1.3 } },
      skel: { name: 'Skeleton', cost: 50, info: 'Swap faster, recoil +15%.', fx: { heft: 0.85, recoil: 1.15, swap: 0.7 } },
    },
  },
};
export const MODDABLE = ['rifle', 'pistol', 'shotgun'];
const DEFAULT = { sight: 'iron', barrel: 'std', mag: 'std', stock: 'std' };
const KEY = 'skydrone.mods';

export function loadMods() {
  let m = {};
  try { m = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { m = {}; }
  const out = {};
  for (const w of MODDABLE) {
    out[w] = { ...DEFAULT };
    for (const s of Object.keys(MOD_SLOTS)) if (MOD_SLOTS[s].opts[m[w]?.[s]]) out[w][s] = m[w][s];
  }
  out._owned = Array.isArray(m._owned) ? m._owned.filter((x) => typeof x === 'string') : [];
  return out;
}
export function saveMods(mods) { try { localStorage.setItem(KEY, JSON.stringify(mods)); } catch (e) { /* private mode */ } }

// Base stats × every fitted mod. Cached per (weapon, mod string).
const cache = new Map();
export function modStats(key, fit) {
  const W = HUMAN_WEAPONS[key];
  if (!fit || !MODDABLE.includes(key)) return W;
  const id = key + JSON.stringify(fit);
  let s = cache.get(id);
  if (s) return s;
  s = { ...W, noise: 1, swap: 1, heft: 1 };
  for (const slot of Object.keys(MOD_SLOTS)) {
    const fx = MOD_SLOTS[slot].opts[fit[slot]]?.fx;
    if (fx) for (const [k, v] of Object.entries(fx)) s[k] = (s[k] ?? 1) * v;
  }
  s.mag = Math.round(s.mag);
  cache.set(id, s);
  return s;
}

/* Viewmodel attachments: rail and glass at the crossbow's nose, string-hush dampers at the prod tips
   (an old firearm view model, if any, gets the can at its muzzle). */
export function applyModVisuals(vm, fit) {
  if (!vm) return;
  vm.userData.modGroup?.removeFromParent();
  const grp = new THREE.Group(); vm.userData.modGroup = grp;
  if (!fit) return;
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.55, metalness: 0.6 });
  const muzzle = vm.userData.muzzle;
  if (muzzle) {
    const m = new THREE.Group(); m.position.copy(muzzle.position); grp.add(m);
    if (fit.barrel === 'hush' && vm.userData.limbTips) {
      for (const t of vm.userData.limbTips) { const d = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3b3a34, roughness: 1 })); d.position.copy(t).sub(muzzle.position); d.position.x *= 0.85; m.add(d); }
    } else if (fit.barrel === 'hush') { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 12), dark); c.rotation.x = Math.PI / 2; c.position.z = -0.08; m.add(c); }
    if (fit.barrel === 'long') { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.12, 10), dark); c.rotation.x = Math.PI / 2; c.position.z = -0.06; m.add(c); }
    if (fit.sight === 'glass') {
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.15, 12), dark); sc.rotation.x = Math.PI / 2;
      sc.position.set(0, 0.035, Math.max(0.1, -muzzle.position.z * 0.55)); m.add(sc);
    }
  }
  vm.add(grp);
}

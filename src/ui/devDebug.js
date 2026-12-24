/* Developer debug mode (F9, ?debug, or Settings → Developer debug mode).
   A small terminal panel for testing a ward without playing it straight:
   - God mode: the Falconer takes no damage and the flying Sparrow never runs out of wind.
   - Go: jump to each cage, Loom junction, forge, relay, objective… in turn (src/game/devPlaces.js).
   - Give: any weapon, full ammo and kit, silver, a Sparrow, free crossbow fittings, the Sparrow builder.
   - Familiarity: how fast weapons are learned, and a level for the one in hand (not saved).
   - Writ: start any mission type here, or win / lose the one running.
   - Spawn: any machine kind, a few metres ahead of whoever you are controlling.
   - Navigation: teleport ahead, back home, or to a random street; clear every machine; the F8 AI overlay.
   - A readout of position, ward seed, machine count and frame time.
   The title bar folds the panel to a chip; phones start folded, under the menu and full-screen buttons.
   The panel only calls the hooks main.js gives it, so it holds no game state of its own. */
import { ENEMY_TYPES, TYPE_IDS } from '../enemies/enemies.js';
import { HUMAN_WEAPONS } from '../game/weapons.js';
import { MISSION_TYPES } from '../game/missions.js';
import { DEV_PLACES } from '../game/devPlaces.js';

const CSS = `
#dev-debug{position:fixed;top:8px;left:8px;z-index:60;width:250px;max-height:calc(100dvh - 16px);overflow-y:auto;box-sizing:border-box;padding:8px 10px;font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;
  color:#e8f0e8;background:rgba(10,12,10,.82);border:1px solid rgba(232,240,232,.35);border-radius:4px;user-select:none;touch-action:pan-y}
#dev-debug button,#dev-debug select{font:inherit;color:inherit;background:rgba(255,255,255,.06);border:1px solid rgba(232,240,232,.3);
  border-radius:3px;padding:2px 6px;margin:0;cursor:pointer;letter-spacing:0;text-transform:none;min-width:0;min-height:0}
#dev-debug select{flex:1;width:0}
#dev-debug option{color:#e8f0e8;background:#0a0c0a}
#dev-debug button:hover{background:rgba(255,255,255,.16)}
#dev-debug label{display:flex;align-items:center;gap:6px;margin:4px 0;cursor:pointer;font:inherit;color:inherit;letter-spacing:0;text-transform:none}
#dev-debug .row{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0}
#dev-debug .fold{display:block;width:100%;text-align:left;border:0;background:none;padding:0;font-size:11px;letter-spacing:.12em}
#dev-debug.folded{width:auto;overflow:visible;padding:4px 8px}
#dev-debug.folded>:not(.fold){display:none}
#dev-debug pre{margin:6px 0 0;white-space:pre-wrap;opacity:.85}
body.phone #dev-debug{left:calc(62px + env(safe-area-inset-left))}
body.phone #dev-debug.folded{top:108px;left:calc(8px + env(safe-area-inset-left))}
body.phone #dev-debug button,body.phone #dev-debug select{min-height:34px;padding:4px 9px}
body.phone #dev-debug label{min-height:30px}
body.phone:has(#menu:not([hidden])) #dev-debug{display:none!important}`;

const option = ([id, name]) => `<option value="${id}">${name}</option>`;
const options = (list) => list.map(option).join('');
const isPhone = () => !!document.body.classList?.contains('phone');

export class DevDebug {
  /* hooks: { spawn(type), teleport(where), go(place), give(what), weapon(id), mission(type), endMission(win),
     clear(), toggleAi(), aiOn(), readout() → string, onToggle(on) } */
  constructor(hooks = {}) {
    this.hooks = hooks;
    this.on = false;
    this.god = false;
    this.el = null;
    this.t = 0;
    if (typeof addEventListener === 'function') addEventListener('keydown', (ev) => { if (ev.code === 'F9') { ev.preventDefault?.(); this.toggle(); } });
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')) this.toggle(true, true);
  }

  toggle(on = !this.on, quiet = false) {
    this.on = !!on;
    if (!this.on) this.god = false;
    if (this.on) this.ensure();
    if (this.el) { this.el.style.display = this.on ? 'block' : 'none'; this.sync(); }
    if (!quiet) this.hooks.onToggle?.(this.on);
  }

  fold(folded = !this.folded) {
    this.folded = folded;
    if (!this.el) return;
    this.el.classList.toggle('folded', folded);
    const b = this.el.querySelector('.fold');
    b.textContent = folded ? 'DEBUG ▸' : 'DEBUG MODE · F9 ▾';
    b.setAttribute('aria-expanded', String(!folded));
  }

  ensure() {
    if (this.el || typeof document === 'undefined' || !document.body?.appendChild) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const el = document.createElement('div'); el.id = 'dev-debug';
    const weapons = Object.entries(HUMAN_WEAPONS).filter(([k]) => k !== 'plasma' && k !== 'hammer').map(([k, w]) => [k, w.name]);
    const writs = Object.entries(MISSION_TYPES).filter(([, m]) => !m.side).map(([k, m]) => [k, m.name]);
    el.innerHTML = `<button type="button" class="fold" data-a="fold"></button>
      <label><input type="checkbox" data-k="god"> God mode</label>
      <label><input type="checkbox" data-k="ai"> AI overlay (F8)</label>
      <div class="row"><select data-k="place" aria-label="Place">${options(DEV_PLACES.map((p) => [p.id, p.name]))}</select><button type="button" data-a="go">Go</button></div>
      <div class="row"><button type="button" data-a="ahead">Jump 30 m</button><button type="button" data-a="home">Home</button><button type="button" data-a="random">Random street</button></div>
      <div class="row"><select data-k="weapon" aria-label="Weapon">${options(weapons)}</select><button type="button" data-a="weapon">Give</button></div>
      <div class="row"><button type="button" data-a="supplies">Ammo + kit</button><button type="button" data-a="silver">+500 silver</button><button type="button" data-a="sparrow">+Sparrow</button><button type="button" data-a="fittings">Free fittings</button><button type="button" data-a="builder">Sparrow builder</button></div>
      <div class="row"><select data-k="famrate" aria-label="Weapon familiarity rate">${options([['normal', 'Familiarity: normal'], ['off', 'Familiarity: frozen'], ['x10', 'Familiarity: ×10'], ['x100', 'Familiarity: ×100'], ['max', 'Familiarity: all mastered']])}</select></div>
      <div class="row"><button type="button" data-f="0">New to it</button><button type="button" data-f="0.5">Half</button><button type="button" data-f="1">Mastered</button><button type="button" data-f="reset">Reset all</button></div>
      <div class="row"><select data-k="writ" aria-label="Writ">${options(writs)}</select><button type="button" data-a="writ">Start</button></div>
      <div class="row"><button type="button" data-a="win">Win writ</button><button type="button" data-a="lose">Lose writ</button></div>
      <div class="row"><select data-k="type" aria-label="Machine">${options(TYPE_IDS.map((k) => [k, ENEMY_TYPES[k].name]))}</select><button type="button" data-a="spawn">Spawn</button></div>
      <div class="row"><button type="button" data-a="clear">Clear machines</button></div>
      <pre data-k="out"></pre>`;
    // Keep game keys from firing while the panel has focus.
    el.addEventListener('keydown', (ev) => { if (ev.code !== 'F9') ev.stopPropagation(); });
    el.addEventListener('change', (ev) => {
      const k = ev.target.dataset.k;
      if (k === 'god') this.god = ev.target.checked;
      if (k === 'ai') this.hooks.toggleAi?.();
      if (k === 'famrate') { this.hooks.famRate?.(ev.target.value); ev.target.blur(); }
    });
    const picked = (k) => el.querySelector(`[data-k=${k}]`).value;
    const H = this.hooks;
    const acts = {
      fold: () => this.fold(),
      spawn: () => H.spawn?.(picked('type')),
      clear: () => H.clear?.(),
      go: () => H.go?.(picked('place')),
      weapon: () => H.weapon?.(picked('weapon')),
      writ: () => H.mission?.(picked('writ')),
      win: () => H.endMission?.(true),
      lose: () => H.endMission?.(false),
    };
    el.addEventListener('click', (ev) => {
      const f = ev.target.dataset?.f; if (f) { this.hooks.famLevel?.(f === 'reset' ? null : +f); ev.target.blur(); return; }
      const a = ev.target.dataset?.a; if (!a) return;
      if (acts[a]) acts[a]();
      else if (['ahead', 'home', 'random'].includes(a)) H.teleport?.(a);
      else {
        if ((a === 'fittings' || a === 'builder') && isPhone()) this.fold(true); // out of the way of the screen it opens
        H.give?.(a);
      }
      ev.target.blur();
    });
    document.body.appendChild(el);
    this.el = el;
    this.fold(isPhone());
  }

  sync() {
    if (!this.el) return;
    this.el.querySelector('[data-k=god]').checked = this.god;
    this.el.querySelector('[data-k=ai]').checked = !!this.hooks.aiOn?.();
  }

  // Called once a frame; refreshes the readout four times a second.
  update(dt) {
    if (!this.on || !this.el) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.25;
    this.el.querySelector('[data-k=out]').textContent = this.hooks.readout?.() || '';
    this.el.querySelector('[data-k=ai]').checked = !!this.hooks.aiOn?.();
  }
}

// Copied unchanged from Greiye/BuildingModule core/PowerRuntime.js: change it there, then copy it here.
// PowerRuntime — the few-KB side of the electrical system for games that load exported buildings.
// It reads the circuit table that BuildingFile puts in `file.power` (PowerGrid.circuits()) and answers
// "is this light / door / charger powered?" without wires, graphs or solving. It does work only when
// something changes. No dependencies: copy this file into a game as it is.
//
//   const power = new PowerRuntime(file.power);
//   power.on(e => updateLights(e));          // { id, powered, level, closed, device } for each device that changed
//   power.use(id);                            // the Use action: flip a switch / breaker / generator, press a button
//   power.setControl(switchId, false);        // a player flips a switch, a hacker opens a breaker
//   power.press(buttonId);  power.update(dt); // buttons stay closed for `hold` seconds
//   power.destroy(generatorId);               // a drone shot the generator: its network loses that supply
//   power.powered(lampId) → true / false, power.level(lampId) → 0..1
//   power.restore(other.snapshot())           // multiplayer: bring a late joiner up to date
const CONTROL = new Set(['switch', 'button', 'breaker']);
export class PowerRuntime {
  constructor(table = { devices: [], controls: [], nets: [] }) {
    this.devices = new Map(table.devices.map(d => [d.id, { ...d, on0: d.on }]));
    this.nets = new Map(table.nets.map(n => [n.id, { ...n }]));
    this.cuts = new Map();    // control id → load ids it cuts
    this.cutBy = new Map();   // load id → control ids that cut it
    for (const c of table.controls) { this.cuts.set(c.id, c.cuts); for (const l of c.cuts) (this.cutBy.get(l) || this.cutBy.set(l, []).get(l)).push(c.id); }
    this.open = new Set(); this.held = new Map(); this.dead = new Set(); this.fns = [];
    for (const d of this.devices.values()) if (CONTROL.has(d.kind) && !d.on) this.open.add(d.id);
    this._net = new Map(); this._last = new Map(); this._emit();
  }
  on(fn) { this.fns.push(fn); return () => { this.fns = this.fns.filter(f => f !== fn); }; }
  _cut(id) { return (this.cutBy.get(id) || []).some(c => this.open.has(c) || this.dead.has(c)); }
  /** A load that draws power now: switched on, not destroyed, nothing open in front of it. */
  _draws(d) { return d.kind === 'load' && d.on && !this.dead.has(d.id) && !this._cut(d.id); }
  /** Supply left on a network (exported supply, less destroyed or switched-off sources) over what it draws now. */
  netLevel(net) {
    if (this._net.has(net)) return this._net.get(net);
    const n = this.nets.get(net); let supply = n?.supply ?? 0, demand = 0;
    for (const d of this.devices.values()) {
      if (d.net !== net) continue;
      if (d.kind === 'load') { if (this._draws(d)) demand += d.watts; continue; }
      if (CONTROL.has(d.kind) || d.kind === 'junction') continue;
      const was = d.kind !== 'source' || d.on0, now = !this.dead.has(d.id) && (d.kind !== 'source' || d.on);
      if (was !== now) supply += (now ? 1 : -1) * (d.watts || d.rate || 0);
    }
    const lvl = supply <= 1e-6 ? 0 : demand <= 0 ? 1 : Math.min(1, supply / demand);
    this._net.set(net, lvl);
    return lvl;
  }
  level(id) {
    const d = this.devices.get(id); if (!d || this.dead.has(id)) return 0;
    if ((d.kind === 'load' || d.kind === 'source') && !d.on) return 0;
    if (this.open.has(id) || this._cut(id)) return 0;
    return this.netLevel(d.net);
  }
  powered(id) { const d = this.devices.get(id); return this.level(id) >= (d?.door ? 0.5 : 0.05); }
  /** Where a switch, button or breaker stands (true = closed); for anything else, whether it is switched on. */
  closed(id) { const d = this.devices.get(id); return !!d && !this.dead.has(id) && (CONTROL.has(d.kind) ? !this.open.has(id) : !!d.on); }
  setControl(id, closed) { if (closed) this.open.delete(id); else { this.open.add(id); this.held.delete(id); } this._emit(); }
  /** Switch a load or a generator on or off. */
  setLoad(id, on) { const d = this.devices.get(id); if (d) { d.on = !!on; this._emit(); } }
  press(id) { const d = this.devices.get(id); if (!d) return; this.held.set(id, d.hold ?? 6); this.open.delete(id); this._emit(); }
  /** The Use action. Returns false for a destroyed or unknown device. */
  use(id) {
    const d = this.devices.get(id); if (!d || this.dead.has(id)) return false;
    if (d.kind === 'button') this.press(id); else if (CONTROL.has(d.kind)) this.setControl(id, this.open.has(id)); else this.setLoad(id, !d.on);
    return true;
  }
  destroy(id) { if (!this.devices.has(id) || this.dead.has(id)) return; this.dead.add(id); this.held.delete(id); this._emit(); }
  update(dt) {
    if (!this.held.size) return;
    let changed = false;
    for (const [id, t] of this.held) { const r = t - dt; if (r <= 0) { this.held.delete(id); this.open.add(id); changed = true; } else this.held.set(id, r); }
    if (changed) this._emit();
  }
  /** Plain-data state (open controls, switched-off devices, destroyed devices, buttons still held). */
  snapshot() { return { open: [...this.open], off: [...this.devices.values()].filter(d => !CONTROL.has(d.kind) && !d.on).map(d => d.id), dead: [...this.dead], held: [...this.held] }; }
  restore(s) {
    this.open = new Set(s.open); this.dead = new Set(s.dead); this.held = new Map(s.held);
    for (const d of this.devices.values()) if (!CONTROL.has(d.kind)) d.on = !s.off.includes(d.id);
    this._emit();
  }
  /** A closed breaker opens when the loads behind it draw more than its rating. */
  _trip() {
    for (const [id, cuts] of this.cuts) {
      const b = this.devices.get(id); if (b?.kind !== 'breaker' || !(b.rating > 0) || this.open.has(id) || this.dead.has(id)) continue;
      let watts = 0; for (const l of cuts) { const d = this.devices.get(l); if (d && this._draws(d)) watts += d.watts; }
      if (watts > b.rating) this.open.add(id);
    }
  }
  _emit() {
    this._trip(); this._net.clear();
    for (const d of this.devices.values()) {
      const level = this.level(d.id), closed = this.closed(d.id), powered = this.powered(d.id), key = `${level.toFixed(2)} ${powered} ${closed}`;
      if (this._last.get(d.id) === key) continue;
      this._last.set(d.id, key); for (const fn of this.fns) fn({ id: d.id, type: d.type, powered, level, closed, device: d });
    }
  }
}

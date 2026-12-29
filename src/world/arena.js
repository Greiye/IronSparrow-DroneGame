/* Generated arena: an overgrown, long-abandoned city filling the ward (opts.park: the old layout, city
   beside a park, pond and runway).
   Fully deterministic from (seed, size, vegetation) so every multiplayer peer builds the same world. */
import * as THREE from 'three';
import { SHADOW_ONLY_LAYER } from '../game/camRig.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { R, phys, GROUP, GROUPS, groups as pgroups, own, disown, raycast } from '../core/physics.js';
import { pixelTextures, projUV, facadeAtlas } from './pixeltex.js';
import { generateCity } from './citygen.js';
import { generateGridWard } from './grid/gridgen.js';
import { generateAngledWard, RING, frame as wardFrame } from './grid/angled.js';
import { wardLayout } from './grid/ward.js';
import { BUILDING_POOL } from './buildings/index.js';
import { MAT_COL } from './gridward.js';
import { bakeGrid, withPacks, wardSig, COLLIDER_TYPES } from './bake/bake.js';
import { createModels, modelGeometry, modelMaterial, modelSize } from './cc0.js';
import { NearInstances } from './nearInstances.js';
import { furnish, floorLevels } from './furnish.js';
import { buildOvergrowth } from './overgrowth.js';
import { prefabVines } from './grid/vines.js';
import { propGeo, propSize, paletteMaterial, kitGeo, kitSize, kitTexture, streetGeo, streetSize, plainable, CAR_NAMES } from '../game/models.js';

export function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const DEG = Math.PI / 180;

export { SIZES } from './grid/ward.js';
import { wardSpan, WARD_MARGIN } from './grid/ward.js';
export const WATER_Y = -0.4;

const tinted = (geo, tint) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) { col[i] = tint.r; col[i + 1] = tint.g; col[i + 2] = tint.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
};

// Helipad marking: yellow ring and a white H.
let padTex = null;
function helipadTexture() {
  if (padTex) return padTex;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#3a3d40'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#f2c230'; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#f4f4f4'; g.fillRect(40, 32, 12, 64); g.fillRect(76, 32, 12, 64); g.fillRect(40, 58, 48, 12);
  padTex = new THREE.CanvasTexture(cv); padTex.colorSpace = THREE.SRGBColorSpace; padTex.magFilter = THREE.NearestFilter;
  return padTex;
}

export function createArena(ctx, opts = {}) {
  const T_ARENA = performance.now();
  const { scene } = ctx;
  const world = phys.world;
  const seed = opts.seed ?? 1337;
  const S = wardSpan(opts.size, opts.span); // the ward-size setting overrides the mode's size
  const H = S / 2 - WARD_MARGIN;                     // playable half-extent
  // Greenwood ward (seeded, ~1 in 4 unless the player turned vegetation right down): a mature forest
  // has taken the city: roads under soil, giant trees against the facades, trees rooted on tower roofs.
  const greenwood = rng(seed + 97)() < 0.25 && (opts.vegetation ?? 0.6) > 0.2;
  const veg = greenwood ? 1 : Math.max(0, Math.min(1, opts.vegetation ?? 0.6));
  const r = rng(seed);
  const root = new THREE.Group();
  root.name = 'arena';
  scene.add(root);

  // ---------- layout ----------
  // The city fills the whole ward. opts.park brings back the old layout: city on the west half, and a
  // park with a pond, paths and a runway on the east half.
  const PARK = opts.park === true;
  const LAYOUT = wardLayout(H, { park: PARK });
  const CITY = { x0: LAYOUT.x0, x1: LAYOUT.x1, z0: LAYOUT.z0, z1: LAYOUT.z1, street: 14, pitch: 70 };
  const POND = { x: 0.45 * H, z: 0.12 * H, rx: 0.2 * H, rz: 0.14 * H };
  const RUNWAY = PARK ? { x: 0.8 * H, half: 12, z0: -0.7 * H, z1: 0.7 * H } : { x: 1e9, half: 0, z0: 0, z1: 0 };
  const pondD = PARK ? (x, z) => Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz) : () => Infinity;
  // City ground runs to x <= CITY_EDGE; park ground starts past PARK_EDGE (both off the map without a park).
  const CITY_EDGE = PARK ? 8 : Infinity, PARK_EDGE = PARK ? 12 : Infinity;
  const inCity = (x, z) => x >= CITY.x0 && x <= CITY.x1 && z >= CITY.z0 && z <= CITY.z1;
  // Organic street network + building footprints (see citygen.js). Gate approaches stay clear.
  const GATE_RES = LAYOUT.GATE_RES;
  // Layout: 'grid' (square tiles on terrace levels, snapped props, building files; src/world/grid) or
  // 'organic' (the older curving streets over rolling hills). Organic unless asked, so old saves and
  // seeds still make the same city; the menu asks for grid.
  // 'angled': grid districts turned in 15 degree steps, joined by seam roads (src/world/grid/angled.js).
  // It is a grid ward to everything below; the seams are plain ground at level 0.
  const ANGLED = opts.layout === 'angled' && !PARK;
  const GRID = opts.layout === 'grid' || ANGLED;
  const cityOpts = {
    r: rng(seed + 7), x0: CITY.x0, x1: CITY.x1, z0: CITY.z0, z1: CITY.z1,
    gates: LAYOUT.gates, reserved: LAYOUT.reserved,
  };
  // Same streams as src/world/grid/ward.js (wardFor), so the CI ward snapshots are this exact ward.
  const city = ANGLED ? generateAngledWard({ ...cityOpts, prefabs: BUILDING_POOL }) : GRID ? generateGridWard({ ...cityOpts, park: PARK, propRng: rng(seed + 8), prefabRng: rng(seed + 9), blockRng: rng(seed + 10), prefabs: BUILDING_POOL, showcase: opts.showcase || null }) : generateCity(cityOpts);
  const GX0 = GRID ? city.gx0 : 0, GZ0 = GRID ? city.gz0 : 0, GX1 = GRID ? city.gx0 + city.nx * city.TILE : 0, GZ1 = GRID ? city.gz0 + city.nz * city.TILE : 0;
  const inGridRect = (x, z) => GRID && x >= GX0 && x < GX1 && z >= GZ0 && z < GZ1;
  // The ward's bake (src/world/bake): ground chunks, merged box geometry, colliders, nav lines,
  // prop lists. A bake made in a worker is used when it is of this very ward; otherwise bake here.
  const T_WARD = performance.now() - T_ARENA;
  let GB = null, bakeSource = null;
  if (GRID) {
    const ext = opts.bake;
    if (ext && ext.packs && ext.sig === wardSig(city) && !!ext.lite === !!opts.lite) { GB = ext; bakeSource = opts.bakeSource || 'worker'; }
    else { GB = withPacks(bakeGrid(city, { seed, lite: !!opts.lite })); bakeSource = ext ? 'main (stale bake)' : 'main'; }
  }
  // "Block" = city ground that is not street (sidewalks, yards, building footprints).
  const inCityBlock = (x, z) => inCity(x, z) && !city.isStreet(x, z);
  // Machine roads: the arterials and district borders the Host walks every day (raster kind 2).
  const machineRoad = (x, z) => inCity(x, z) && city.roadKind(x, z) === 2;
  const onPath = (x, z) => PARK && Math.abs(pondD(x, z) - 1.28) < 0.035 || (Math.abs(z) < 2.2 && x > 10 && x < POND.x) || (Math.abs(x - 0.15 * H) < 2 && Math.abs(z) < H - 20);

  // The city rolls over hills (0..~11 m): long gentle swells plus a cross-ridge, fading out toward the park.
  const cityW = (x) => (PARK ? 1 - smooth(-30, 12, x) : 1);
  function cityHill(x, z) {
    const a = 0.5 + 0.5 * Math.sin(x * 0.024 + seed * 0.37) * Math.cos(z * 0.0285 + seed * 0.21);
    const b = 0.5 + 0.5 * Math.sin((x + z) * 0.031 + seed * 1.3);
    return 8 * a + 3 * b;
  }
  // Grid wards: the tiles inside the grid; outside it the ground eases from the edge tiles into the
  // park and the mountain slopes over 24 m.
  function baseHeight(x, z) {
    if (!GRID) return baseHeight0(x, z);
    const cx = Math.min(GX1 - 1e-3, Math.max(GX0, x)), cz = Math.min(GZ1 - 1e-3, Math.max(GZ0, z)), d = Math.hypot(x - cx, z - cz);
    const g = city.heightAt(cx, cz);
    return d === 0 ? g : mix(g, baseHeight0(x, z), smooth(0, 24, d));
  }
  function baseHeight0(x, z) {
    let h = x < PARK_EDGE ? cityHill(x, z) * cityW(x) : 0;
    if (PARK && x > 20) {
      const k = smooth(20, 60, x);
      h = k * (1.6 * Math.sin(x * 0.021 + seed) * Math.cos(z * 0.017) + 0.8 * Math.sin(x * 0.05 + z * 0.03) + 2.6); // the park is a raised meadow; its hollows hold the flood
      h *= smooth(RUNWAY.half + 2, RUNWAY.half + 22, Math.abs(x - RUNWAY.x));
    }
    const d = pondD(x, z);
    if (d < 1.2) h = mix(-4.5 * (1 - smooth(0.5, 1.05, d)), h, smooth(0.95, 1.2, d));
    const e = Math.max(Math.abs(x), Math.abs(z));
    if (e > H + 15) h += (e - H - 15) * 0.8 + 4 * Math.sin(x * 0.05) * Math.cos(z * 0.04) * smooth(H + 15, H + 50, e);
    return h;
  }

  // ---------- flood line ----------
  // The Burgh is drowned: every ward floods to its own line. Pick it as a seeded share of the ward's
  // ground (6-26% under water, plus the pond), but keep each postern no more than knee deep.
  const FLOOD_Y = (() => {
    if (opts.flood === false) return WATER_Y;
    const fr = rng(seed + 91), want = 0.1 + fr() * 0.16, hs = [];
    // Angled wards: the seam roads and every level-0 tile drown ankle to knee deep (never past DEEP,
    // so walkers and road machines still cross everywhere); the gates stand on causeways.
    if (ANGLED) return 0.15 + fr() * 0.3;
    for (let x = -H; x <= H; x += 10) for (let z = -H; z <= H; z += 10) hs.push(baseHeight(x, z));
    hs.sort((a, b) => a - b);
    const y = Math.max(WATER_Y + 0.6, Math.min(3.5, hs[Math.floor(hs.length * want)]));
    if (!GRID) return y;
    // Grid wards: the lowest terrace (level 0) may drown, but every gate stays dry.
    const gateMin = Math.min(...cityOpts.gates.map((g) => baseHeight(g.x, g.z)));
    return Math.max(WATER_Y + 0.2, Math.min(y, 0.9, gateMin - 0.4));
  })();
  // Posterns stand on causeways: the ground within ~34 m of each exit is banked up out of the flood.
  const FORDS = [0.04 * H, -0.55 * H, 0.6 * H];
  const POSTERNS = [[H - 2, 0, -1, 0], [-H + 2, 0, 1, 0], [-4, -H + 2, 0, 1], [-4, H - 2, 0, -1]];
  // ---------- flooded underpasses (BACKLOG W7) ----------
  /* Cut-and-cover tunnels under straight street runs: ramps down from street level at both ends, a
     concrete deck carries the street over the middle. The floor is below the flood line, so the middle
     is drowned: swim it, dive it when the water meets the deck, or go over the top. The terrain
     heightfield takes the trench; walls and deck are static boxes. */
  const TUN = { L: 64, RAMP: 15, HW: 4.5 };
  const TUNNELS = (() => {
    const out = [];
    if (opts.flood === false || (GRID && !ANGLED)) return out; // grid wards cut their own, at crossroads (src/world/grid/gridgen.js)
    const tr = rng(seed + 313), { L, RAMP, HW } = TUN;
    // Angled wards: under the straight seam roads between districts (they are long, flat and open).
    const clear = ANGLED ? (x, z) => city.onSeam(x, z) : (x, z) => city.isStreet(x, z) && !city.occupied(x, z);
    const seams = ANGLED ? city.arterials.filter((a) => a.seam && a.w < 20) : [];
    for (let tries = 0; tries < 1500 && out.length < (ANGLED ? 1 + Math.floor((S / 800) ** 2) : 2); tries++) {
      const sa = ANGLED ? seams[Math.floor(tr() * seams.length)] : null, sp = sa ? sa.pts[Math.floor(tr() * sa.pts.length)] : null;
      if (ANGLED && !sp) break;
      const cx = sp ? sp.x : CITY.x0 + 45 + tr() * (CITY.x1 - CITY.x0 - 90), cz = sp ? sp.z : CITY.z0 + 45 + tr() * (CITY.z1 - CITY.z0 - 90);
      if (!clear(cx, cz)) continue;
      if (GATE_RES.some(([a, b]) => Math.hypot(cx - a, cz - b) < 70) || out.some((t) => Math.hypot(cx - t.cx, cz - t.cz) < 130)) continue;
      for (let k = 0; k < (sp ? 1 : 8); k++) {
        const a = sp ? sp.a : k * Math.PI / 8 + tr() * 0.05, ux = Math.cos(a), uz = Math.sin(a), px = uz, pz = -ux;
        let ok = true, lo = Infinity, hi = -Infinity;
        for (let t = -L / 2; t <= L / 2 && ok; t += 3) for (const l of [-HW, 0, HW]) {
          const x = cx + ux * t + px * l, z = cz + uz * t + pz * l;
          if (!clear(x, z)) { ok = false; break; }
          for (const w of [-HW - 2.5, HW + 2.5]) if (city.occupied(cx + ux * t + px * w, cz + uz * t + pz * w)) { ok = false; break; }
          if (Math.abs(t) < L / 2 - RAMP) { const g = baseHeight(x, z); lo = Math.min(lo, g); hi = Math.max(hi, g); }
        }
        if (!ok || hi - lo > 2.6) continue;
        const e0 = baseHeight(cx - ux * L / 2, cz - uz * L / 2), e1 = baseHeight(cx + ux * L / 2, cz + uz * L / 2);
        if (!ANGLED && (Math.min(e0, e1) < FLOOD_Y + 0.6 || lo < FLOOD_Y + 1.2)) continue; // dry street at both mouths and over the top (angled: the seams wade anyway)
        out.push({ cx, cz, ux, uz, px, pz, floorY: Math.min(lo - 5, FLOOD_Y - 2.2), deckY: hi + 0.1, cover: L / 2 - RAMP });
        break;
      }
    }
    return out;
  })();
  const tunnelLocal = (T, x, z) => ({ t: (x - T.cx) * T.ux + (z - T.cz) * T.uz, l: (x - T.cx) * T.px + (z - T.cz) * T.pz });
  function tunnelCut(x, z, h) {
    for (const T of TUNNELS) {
      const { t, l } = tunnelLocal(T, x, z), at = Math.abs(t), al = Math.abs(l);
      if (at > TUN.L / 2 || al > TUN.HW + 3.5) continue;
      const k = smooth(TUN.L / 2, TUN.L / 2 - TUN.RAMP, at) * smooth(TUN.HW + 3.5, TUN.HW + 0.5, al);
      if (k > 0) h = Math.min(h, mix(h, T.floorY, k));
    }
    return h;
  }
  // The street on the deck over a tunnel's drowned middle (null elsewhere).
  function deckAt(x, z) {
    if (GRID && !ANGLED) return city.deckAt(x, z); // grid wards: underpasses at crossroads (src/world/grid/gridgen.js)
    for (const T of TUNNELS) { const { t, l } = tunnelLocal(T, x, z); if (Math.abs(t) < T.cover && Math.abs(l) < TUN.HW + 0.8) return T.deckY; }
    return null;
  }
  const heightAt = (x, z) => tunnelCut(x, z, heightAt0(x, z));
  function heightAt0(x, z) {
    let h = baseHeight(x, z);
    const seam = ANGLED && city.onSeam(x, z);
    if (h > FLOOD_Y + 0.3 || (inGridRect(x, z) && !seam)) return h; // tiles keep their levels
    // Angled wards: the causeways stay on the ring road, in front of each gate.
    const ringIn = ANGLED ? H - Math.max(Math.abs(x), Math.abs(z)) : 0;
    for (const [gx, gz, ix, iz] of ANGLED && ringIn > RING - 2 ? [] : POSTERNS) {
      const t = (x - gx) * ix + (z - gz) * iz, lat = Math.abs((x - gx) * iz - (z - gz) * ix);
      if (t < -40 || t > 40) continue;
      const k = smooth(40, 24, Math.abs(t)) * smooth(26, 14, lat);
      if (k > 0) h = Math.max(h, mix(h, FLOOD_Y + 0.3, k));
    }
    // Old causeways cross the canals east-west, so the city and the meadow stay joined on foot.
    if (x > -40 && !ANGLED) for (const fz of FORDS) { const k = smooth(8, 4, Math.abs(z - fz)); if (k > 0) h = Math.max(h, mix(h, FLOOD_Y + 0.15, k)); }
    return h;
  }
  // Flooded hollow ground floors (filled in after the buildings are made): their own water line indoors.
  const floodRooms = [];
  const roomWater = (x, z) => {
    for (const f of floodRooms) {
      if (f.drained > 0) continue; // sluiced by a Loom-Weaver
      const dx = x - f.cx, dz = z - f.cz, lx = dx * f.c - dz * f.s, lz = dx * f.s + dz * f.c;
      if (Math.abs(lx) < f.hx && Math.abs(lz) < f.hz) return f.y;
    }
    return -Infinity;
  };
  const waterLevelAt = (x, z) => (pondD(x, z) < 1.0 || heightAt(x, z) < FLOOD_Y ? FLOOD_Y : floodRooms.length ? roomWater(x, z) : -Infinity);
  // Over a tunnel deck the street is dry (nav, spawns, wading); under it the water is still there.
  const waterDepthAt = (x, z) => (deckAt(x, z) !== null ? 0 : Math.max(0, FLOOD_Y - heightAt(x, z)));
  const DEEP = 0.6; // deeper than this: swim, boat or fly
  const deepAt = (x, z) => waterDepthAt(x, z) > DEEP;

  function groundColor(x, z, h, out) {
    const n = (Math.sin(x * 0.7) * Math.cos(z * 0.9) + Math.sin(x * 0.13 + z * 0.17)) * 0.03;
    // Overgrowth: grass creeping through the asphalt in patches.
    const moss = veg * smooth(0.2, 0.8, 0.5 + 0.5 * Math.sin(x * 0.11 + Math.cos(z * 0.07) * 3) * Math.cos(z * 0.09 + x * 0.02));
    const asphalt = (o, base, m = moss) => o.setRGB(mix(base, 0.24, m) + n, mix(base, 0.36, m) + n, mix(base + 0.01, 0.16, m) + n);
    if (Math.max(Math.abs(x), Math.abs(z)) > H + 18) return out.setRGB(0.34 + n, 0.34 + n, 0.3 + n);
    if (h < FLOOD_Y + 0.15) { const k = smooth(FLOOD_Y + 0.15, FLOOD_Y - 1.2, h); return out.setRGB(mix(0.3, 0.17, k) + n, mix(0.29, 0.18, k) + n, mix(0.22, 0.12, k) + n); } // silt and tide-wrack
    if (x <= CITY_EDGE) {
      if (inCityBlock(x, z)) return asphalt(out, 0.38, Math.min(1, moss * 1.3 + veg * 0.25));
      const crack = Math.abs(Math.sin(x * 0.9 + Math.sin(z * 0.3) * 2)) < 0.03 ? -0.06 : 0;
      // Bare roads are machine roads: the arterials stay worn bare (feet and treads keep the weeds down,
      // with a darker tread band down the middle); the side streets the Host never walks have gone green.
      if (greenwood) { // roads under soil: leaf litter and loam, the machine roads only a trodden track
        const soil = machineRoad(x, z) ? 0.55 : 0.15 + 0.15 * Math.sin(x * 0.31 + z * 0.23);
        return out.setRGB(mix(0.2, 0.3, soil) + n, mix(0.33, 0.25, soil) + n, mix(0.13, 0.16, soil) + n);
      }
      if (machineRoad(x, z)) { const tread = Math.abs(Math.sin(x * 0.05 + z * 0.05)) < 0.5 ? -0.02 : 0; return asphalt(out, 0.14 + crack + tread, moss * 0.08); }
      return asphalt(out, 0.15 + crack, Math.min(1, moss * 1.25 + veg * 0.45));
    }
    if (Math.abs(x - RUNWAY.x) < RUNWAY.half && Math.abs(z) < RUNWAY.z1) return asphalt(out, Math.abs(x - RUNWAY.x) < 0.6 && Math.floor(z / 12) % 2 === 0 ? 0.8 : 0.2);
    const d = pondD(x, z);
    if (d < 1.05) return h < WATER_Y - 0.5 ? out.setRGB(0.28, 0.25, 0.18) : out.setRGB(0.66, 0.6, 0.44);
    if (onPath(x, z)) return asphalt(out, 0.55);
    return out.setRGB(0.24 + n * 2, 0.42 + n * 2, 0.17 + n);
  }

  // ---------- physics helpers ----------
  const statics = [];
  // While building inside a local frame (rotated buildings, bridges), colliders are moved into the world.
  let FR = null;
  const _fq = new THREE.Quaternion();
  const holds = []; // bars, poles and zip lines of building files, and street posts, to climb on (src/game/climb.js)
  const addStatic = (desc, type = 'static', ref = null) => {
    if (FR) {
      const t = desc.translation, x = t.x, z = t.z, q = desc.rotation;
      desc.setTranslation(FR.x + x * FR.c + z * FR.s, t.y + (FR.y || 0), FR.z - x * FR.s + z * FR.c);
      _fq.set(q.x, q.y, q.z, q.w).premultiply(FR.q);
      desc.setRotation({ x: _fq.x, y: _fq.y, z: _fq.z, w: _fq.w });
    }
    const c = world.createCollider(desc.setCollisionGroups(GROUPS.static));
    own(c, type, ref);
    statics.push(c);
    if (type === 'pole') { // street lamps, traffic lights, utility poles: the ones still upright can be climbed (climb.js)
      const up = new THREE.Vector3(0, c.halfHeight(), 0).applyQuaternion(c.rotation()), at = c.translation();
      if (up.y > 0.985 * c.halfHeight()) holds.push({ kind: 'pole', r: c.radius(), a: new THREE.Vector3(at.x, at.y, at.z).sub(up), b: up.add(at), building: -1, gone: false, post: true });
    }
    return c;
  };
  const rotBox = (w, h, d, x, y, z, q, type) => addStatic(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z).setRotation(q), type);

  // ---------- sky, light, fog ----------
  scene.background = new THREE.Color('#9cc7ee');
  const hemi = new THREE.HemisphereLight('#eef6ff', '#3f5a35', 0.6);
  scene.environmentIntensity = 0.35;
  const moonGlow = new THREE.Mesh(new THREE.SphereGeometry(18, 16, 12), new THREE.MeshBasicMaterial({ color: '#e8eefc', fog: false }));
  moonGlow.visible = false;
  root.add(moonGlow, hemi);
  const sun = new THREE.DirectionalLight('#fff3dd', 2.0);
  sun.castShadow = true; sun.userData.shadowSun = true; // stays on: the city-rise fades the shadow instead (same shader variant)
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 500 });
  sun.shadow.bias = -0.0005;
  sun.shadow.camera.layers.enable(SHADOW_ONLY_LAYER); // the first-person operator: a shadow, no body in view
  root.add(sun, sun.target);
  // Gradient sky dome (golden hour): drawn at the far plane around the camera, horizon to zenith, with a
  // soft glow toward the sun. Hidden for the other times, which use the flat background colour.
  const skyU = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) } };
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.ShaderMaterial({
    uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 top, horizon, glow, sunDir; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 c = mix(horizon, top, pow(h, 0.55));
        float s = max(dot(d, sunDir), 0.0);
        c += glow * (pow(s, 6.0) * 0.45 + pow(s, 64.0) * 0.6) * (1.0 - h * 0.5);
        c = mix(c, horizon * 0.92, smoothstep(0.0, -0.15, d.y));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  skyDome.frustumCulled = false; skyDome.renderOrder = -10; skyDome.visible = false; skyDome.userData.noHeat = true;
  root.add(skyDome);

  // ---------- terrain ----------
  const TS = S + 160;
  const CELLS = Math.min(360, Math.round(TS / 3));
  const STEP = TS / CELLS;
  const geo = new THREE.PlaneGeometry(TS, TS, CELLS, CELLS);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  // Grid wards: the heightfield sinks under the tiles (they carry their own meshes and colliders).
  const terrainH = (x, z) => {
    if (!inGridRect(x, z)) return heightAt(x, z);
    // Angled wards: the seam roads (level 0, causeways at the gates, underpass cuts), a hair under the
    // district tiles; under the tiles a flat sheet (no tile stands below level 0).
    if (ANGLED) return city.onSeam(x, z) ? heightAt(x, z) - 0.04 : -0.04;
    let m = Infinity;
    for (const dx of [-4, 0, 4]) for (const dz of [-4, 0, 4]) m = Math.min(m, heightAt(x + dx, z + dz));
    return m - 0.6;
  };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainH(x, z);
    pos.setY(i, h);
    groundColor(x, z, h, c);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Which texture each vertex uses: cobbles/tiles on streets, paths and the runway; grass elsewhere.
  const paved = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    paved[i] = (x <= CITY_EDGE && Math.max(Math.abs(x), Math.abs(z)) < H + 18 && !(greenwood && !machineRoad(x, z))) || onPath(x, z) || (Math.abs(x - RUNWAY.x) < RUNWAY.half && Math.abs(z) < RUNWAY.z1) ? 1 : 0;
  }
  geo.setAttribute('paved', new THREE.BufferAttribute(paved, 1));
  geo.computeVertexNormals();
  const PT = pixelTextures();
  const terrainPix = { value: 1 };
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  terrainMat.onBeforeCompile = (sh) => {
    sh.uniforms.tGrass = { value: PT.grass }; sh.uniforms.tStone = { value: PT.stone }; sh.uniforms.uPix = terrainPix;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float paved; varying float vPaved; varying vec2 vWXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaved = paved; vWXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tGrass, tStone; uniform float uPix; varying float vPaved; varying vec2 vWXZ;')
      .replace('#include <map_fragment>', 'vec2 tuv = vWXZ / 4.0; diffuseColor.rgb *= mix(vec3(1.0), mix(texture2D(tGrass, tuv).rgb, texture2D(tStone, tuv).rgb, step(0.5, vPaved)) * 1.55, uPix);');
  };
  terrainMat.customProgramCacheKey = () => 'pixel-terrain';
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.receiveShadow = true;
  root.add(terrain);
  const heights = new Float32Array((CELLS + 1) * (CELLS + 1));
  for (let col = 0; col <= CELLS; col++) for (let row = 0; row <= CELLS; row++) heights[col * (CELLS + 1) + row] = terrainH(-TS / 2 + col * STEP, -TS / 2 + row * STEP);
  addStatic(R.ColliderDesc.heightfield(CELLS, CELLS, heights, { x: TS, y: 1, z: TS }).setFriction(0.9), 'terrain');

  // ---------- grid ward ground: tiles and retaining walls ----------
  // One mesh and one trimesh collider per 64 m chunk; per-vertex AO baked at the foot of the walls.
  // Wall faces (paved = 2) take the stone texture projected sideways, not from above.
  const gridChunks = [];
  if (GRID) {
    const gridMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    gridMat.onBeforeCompile = (sh) => {
      sh.uniforms.tGrass = { value: PT.grass }; sh.uniforms.tStone = { value: PT.stone }; sh.uniforms.uPix = terrainPix;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float paved; varying float vPaved; varying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaved = paved; vW = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tGrass, tStone; uniform float uPix; varying float vPaved; varying vec3 vW;')
        .replace('#include <map_fragment>', 'vec2 tuv = vPaved > 1.5 ? vec2(vW.x + vW.z, vW.y) / 4.0 : vW.xz / 4.0; diffuseColor.rgb *= mix(vec3(1.0), mix(texture2D(tGrass, tuv).rgb, texture2D(tStone, tuv).rgb, step(0.5, vPaved)) * 1.55, uPix);');
    };
    gridMat.customProgramCacheKey = () => 'pixel-grid-ground';
    for (const C of GB.ground) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(C.pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(C.col, 3));
      g.setAttribute('paved', new THREE.BufferAttribute(C.paved, 1));
      g.setAttribute('uv1', new THREE.BufferAttribute(C.uv1, 2)); // lightmap hook (setGroundLightmap)
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, gridMat);
      m.receiveShadow = true; m.castShadow = true; m.userData.gridChunk = [C.ci, C.cj];
      m.geometry.computeBoundingSphere(); m.userData.cullC=m.geometry.boundingSphere.center.clone(); m.userData.cullR=m.geometry.boundingSphere.radius; root.add(m); gridChunks.push(m);
      const idx = new Uint32Array(C.pos.length / 3); for (let i = 0; i < idx.length; i++) idx[i] = i;
      addStatic(R.ColliderDesc.trimesh(C.pos, idx).setFriction(0.9), 'terrain');
    }
  }

  // ---------- skyline: the Unending Burgh beyond the walls ----------
  // Low-poly tower volumes (boxes, some with a setback or a spire) in three overlapping rows up the
  // slopes, so the sky never shows between silhouettes from any angle. In front of them, a ring of
  // tall facade blocks stands just past the playable edge: unenterable, impassable (one box collider
  // each) and tall enough to hide the old mountain slope. All of it is one merged mesh with an
  // opaque facade atlas; a second, additive copy carries the lit windows for dusk and night.
  const sky = facadeAtlas(seed);
  const skyGeos = [];
  const FACE_SHADE = [1, 0.7, 0.96, 0.5, 0.86, 0.78]; // +x -x +y -y +z -z: a cheap fixed light on unlit material
  const skyVol = (x, z, yaw, w, d, h, y0, sr, crown = true) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(0, h / 2, 0);
    const uv = g.attributes.uv, n = uv.count, col = new Float32Array(n * 3);
    for (let f = 0; f < 6; f++) {
      const c = Math.floor(sr() * 8), top = f === 2 || f === 3;
      for (let i = f * 4; i < f * 4 + 4; i++) {
        if (top) uv.setXY(i, (c + 0.5) / 8, sky.roofV);
        else uv.setXY(i, (c + 0.04 + uv.getX(i) * 0.92) / 8, uv.getY(i) * h / 160);
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = FACE_SHADE[f];
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.rotateY(yaw); g.translate(x, y0, z);
    skyGeos.push(g);
    if (!crown) return;
    const k = sr();
    if (k < 0.3) skyVol(x, z, yaw, w * (0.45 + sr() * 0.25), d * (0.45 + sr() * 0.25), h * (0.08 + sr() * 0.1), y0 + h, sr, sr() < 0.4);
    else if (k < 0.42) { // gothic spire: a four-sided cone, all roof
      const sh = Math.min(w, d) * (0.9 + sr() * 0.8), cg = new THREE.ConeGeometry(Math.min(w, d) * 0.5, sh, 4, 1, true).toNonIndexed();
      const ci = new THREE.BufferGeometry();
      ci.setAttribute('position', cg.attributes.position); ci.setAttribute('normal', cg.attributes.normal);
      const m = cg.attributes.position.count, cu = new Float32Array(m * 2), cc = new Float32Array(m * 3).fill(0.8);
      for (let i = 0; i < m; i++) { cu[i * 2] = (Math.floor(sr() * 8) + 0.5) / 8; cu[i * 2 + 1] = sky.roofV; }
      ci.setAttribute('uv', new THREE.BufferAttribute(cu, 2)); ci.setAttribute('color', new THREE.BufferAttribute(cc, 3));
      ci.rotateY(yaw + Math.PI / 4); ci.translate(x, y0 + h + sh / 2, z);
      skyGeos.push(ci); cg.dispose();
    }
  };
  {
    const sr = rng(seed + 41);
    // Three rows of volumes; each advance is shorter than the volume, so neighbours always overlap.
    const rows = [{ e: H + 52, w: [26, 46], h: [70, 130] }, { e: H + 88, w: [34, 60], h: [110, 190] }, { e: H + 126, w: [44, 78], h: [160, 280] }];
    for (const row of rows) {
      for (let face = 0; face < 4; face++) {
        for (let t = -row.e - 20; t < row.e + 20; ) {
          const w = mix(row.w[0], row.w[1], sr()), hgt = mix(row.h[0], row.h[1], sr()), d = w * (0.6 + sr() * 0.5);
          const u = t + w / 2 + (sr() - 0.5) * 6, off = (sr() - 0.5) * 16;
          t += w * (0.55 + sr() * 0.3);
          const [x, z] = face === 0 ? [u, -row.e - off] : face === 1 ? [row.e + off, u] : face === 2 ? [-u, row.e + off] : [-row.e - off, -u];
          skyVol(x, z, Math.atan2(-x, -z) + (sr() - 0.5) * 0.35, w, d, hgt, heightAt(x, z) - 6, sr);
        }
      }
    }
    // The edge wall: contiguous facade blocks round the ward, just past the playable edge.
    const E = H + 30, er = rng(seed + 43);
    for (let face = 0; face < 4; face++) {
      for (let t = -E - 12; t < E + 12; ) {
        const w = 16 + er() * 14, d = 14 + er() * 8, hgt = 34 + er() * 30, u = t + w / 2;
        t += w * 0.94;
        const off = d / 2 + (er() - 0.5) * 3;
        const [x, z] = face === 0 ? [u, -E - off] : face === 1 ? [E + off, u] : face === 2 ? [-u, E + off] : [-E - off, -u];
        const yaw = face === 0 || face === 2 ? 0 : Math.PI / 2;
        const [hw, hd] = yaw ? [d / 2, w / 2] : [w / 2, d / 2];
        const y0 = Math.min(heightAt(x - hw, z - hd), heightAt(x + hw, z - hd), heightAt(x - hw, z + hd), heightAt(x + hw, z + hd), heightAt(x, z)) - 3;
        skyVol(x, z, yaw, w, d, hgt, y0, er, er() < 0.5);
        addStatic(R.ColliderDesc.cuboid(w / 2, hgt / 2, d / 2).setTranslation(x, y0 + hgt / 2, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }), 'building');
      }
    }
  }
  const skyGeo = mergeGeometries(skyGeos.map((g) => (g.index ? g.toNonIndexed() : g))); skyGeos.forEach((g) => g.dispose());
  const skyMat = new THREE.MeshBasicMaterial({ map: sky.day, vertexColors: true, color: '#9aa5ad' });
  const skyLitMat = new THREE.MeshBasicMaterial({ map: sky.lit, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
  const skyline = new THREE.Mesh(skyGeo, skyMat), skylineLit = new THREE.Mesh(skyGeo, skyLitMat);
  for (const m of [skyline, skylineLit]) { m.userData.noHeat = true; m.frustumCulled = false; m.renderOrder = -1; root.add(m); }
  skylineLit.visible = false;

  // ---------- water ----------
  // One sheet at the flood line over the whole ward; higher ground and floors hide it by depth.
  const waterGeo = new THREE.PlaneGeometry(2 * H + 90, 2 * H + 90);
  waterGeo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(waterGeo, new THREE.MeshStandardMaterial({ color: '#2b4f4a', transparent: true, opacity: 0.8, roughness: 0.12, metalness: 0.25, depthWrite: false }));
  water.position.set(0, FLOOD_Y, 0);
  water.renderOrder = 2;
  water.userData.noHeat = true;
  root.add(water);

  // Reserved areas (no clutter): gates, insertion.
  const sides = [
    { id: 'east', pos: new THREE.Vector3(H - 2, 0, 0), yaw: -Math.PI / 2, inward: new THREE.Vector3(-1, 0, 0) },
    { id: 'west', pos: new THREE.Vector3(-H + 2, 0, 0), yaw: Math.PI / 2, inward: new THREE.Vector3(1, 0, 0) },
    { id: 'north', pos: new THREE.Vector3(-4, 0, -H + 2), yaw: 0, inward: new THREE.Vector3(0, 0, 1) },
    { id: 'south', pos: new THREE.Vector3(-4, 0, H - 2), yaw: Math.PI, inward: new THREE.Vector3(0, 0, -1) },
  ];
  const insertion = sides.find((s) => s.id === opts.entry) || sides[Math.floor(r() * 4)];
  const reserved = sides.map((s) => ({ p: s.pos.clone().addScaledVector(s.inward, 14), r: 22 }));
  const isReserved = (x, z, pad = 0) => reserved.some((q) => Math.hypot(x - q.p.x, z - q.p.z) < q.r + pad);

  // ---------- city ----------
  // Buildings are stacks of primitives: a podium of up to three storeys (every one of them reachable by
  // outside stairs, catwalks and ladders), then on taller lots an inset tower — a box (sometimes in two
  // tiers, sometimes with a gable roof) or a cylinder (sometimes with a cone cap).
  const cityGeos = [], roofGeos = [], concreteGeos = [], metalGeos = [];
  const ironGeos = [], railGeos = [], vineGeos = [], tuftGeos = [], detailMetal = [], detailConcrete = [];
  const buildings = [], lotProps = [], ladders = [], blocks = [];
  const STORY = 4, WHITE = new THREE.Color(1, 1, 1), METAL = new THREE.Color('#9aa0a4'), ROOFT = new THREE.Color(1, 1, 1);
  const padGeos = [], helipads = [];
  const models = []; // CC0 vehicles, war assets, props and furniture: two batches, two draw calls (cc0.js)
  const plasterGeos = [], woodGeos = [], interiorSpots = [], kitGeos = [], fitGeos = [], fitGlowGeos = [], liveGeos = [], streetGeos = [];
  // Facade variant (layer of the facade texture array) and weathering, set per building before its walls
  // are built. Their own rng stream so street-level dressing doesn't reshuffle the city layout.
  const vr = rng(seed + 23);
  let FV = 0, WEAR = 0.5;
  const FACADES = { old: [1, 2, 3, 1, 0, 2], mid: [0, 4, 7, 2, 1, 4], tower: [5, 6, 4, 5, 6] };
  const facadeAttrs = (g) => {
    const n = g.attributes.position.count;
    g.setAttribute('fv', new THREE.BufferAttribute(new Float32Array(n).fill(FV), 1));
    g.setAttribute('wear', new THREE.BufferAttribute(new Float32Array(n).fill(WEAR), 1));
    return g;
  };
  const wallTint = (tint) => (FV ? tint.clone().lerp(new THREE.Color(1, 1, 1), 0.55) : tint); // painted textures carry their own colour
  const winInst = [], doorInst = []; // local instance matrices for the window / door models
  const npcDoorLocal = []; // Smallfolk doors on solid buildings (scavengers only)
  // Local frames: geometry made inside inFrame() is built around the origin and then moved/rotated into
  // place (colliders through addStatic, ladders, stair blocks and helipads too). `rise` tags the
  // geometry with its start time for the rising-buildings intro.
  const frame = (x, z, yaw, rise = 0, y = 0) => ({ x, y, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw), rise, q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), mat: new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z) });
  // Base height of the frame, so the rise intro and collapses work relative to a building's own footing.
  const setBy = (g, y) => { g.setAttribute('by', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(y), 1)); return g; };
  const setRise = (g, t) => { g.setAttribute('rise', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(t), 1)); return g; };
  const LOCAL_UV = new Map([[roofGeos, 4], [concreteGeos, 2], [metalGeos, 2], [detailMetal, 2], [detailConcrete, 2], [plasterGeos, 3], [woodGeos, 1]]); // box-projected UVs, computed before rotating
  function inFrame(f, fn) {
    const lists = [cityGeos, roofGeos, concreteGeos, metalGeos, ironGeos, railGeos, vineGeos, tuftGeos, detailMetal, detailConcrete, padGeos, plasterGeos, woodGeos, kitGeos, fitGeos, fitGlowGeos, liveGeos, streetGeos];
    const lens = lists.map((l) => l.length), nL = ladders.length, nB = blocks.length, nP = helipads.length;
    const nW = winInst.length, nD = doorInst.length, nS = interiorSpots.length, nN = npcDoorLocal.length;
    FR = f;
    try { fn(); } finally { FR = null; }
    lists.forEach((l, i) => {
      for (let k = lens[i]; k < l.length; k++) {
        const g = l[k], tile = LOCAL_UV.get(l);
        if (tile) { projUV(g, tile); g.userData.uvDone = true; }
        g.applyMatrix4(f.mat);
        if (f.rise) setRise(g, f.rise);
        if (f.y) setBy(g, f.y);
        if (f.bid) g.setAttribute('bid', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(f.bid), 1));
      }
    });
    for (let k = nL; k < ladders.length; k++) { const L = ladders[k]; L.base.applyMatrix4(f.mat); L.top += f.y; /* top is a height: the frame lifts it with the base */ L.normal.transformDirection(f.mat); if (L.roof) L.roof.applyMatrix4(f.mat); }
    for (let k = nB; k < blocks.length; k++) blocks[k] = obbRect(f, blocks[k].x0, blocks[k].z0, blocks[k].x1, blocks[k].z1);
    for (let k = nP; k < helipads.length; k++) helipads[k].applyMatrix4(f.mat);
    for (let k = nS; k < interiorSpots.length; k++) interiorSpots[k].applyMatrix4(f.mat);
    for (let k = nW; k < winInst.length; k++) winInst[k].premultiply(f.mat);
    for (let k = nD; k < doorInst.length; k++) doorInst[k].premultiply(f.mat);
    for (let k = nN; k < npcDoorLocal.length; k++) { npcDoorLocal[k].p.applyMatrix4(f.mat); npcDoorLocal[k].n.transformDirection(f.mat); }
  }
  // A local rectangle as an oriented box in the world (plus its world AABB for coarse tests).
  function obbRect(f, lx0, lz0, lx1, lz1) {
    const lcx = (lx0 + lx1) / 2, lcz = (lz0 + lz1) / 2, hx = Math.abs(lx1 - lx0) / 2, hz = Math.abs(lz1 - lz0) / 2;
    const cx = f.x + lcx * f.c + lcz * f.s, cz = f.z - lcx * f.s + lcz * f.c;
    const ex = Math.abs(f.c) * hx + Math.abs(f.s) * hz, ez = Math.abs(f.s) * hx + Math.abs(f.c) * hz;
    return { cx, cz, hx, hz, c: f.c, s: f.s, x0: cx - ex, x1: cx + ex, z0: cz - ez, z1: cz + ez };
  }
  function sidesBox(w, h, d) {
    const bx = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    const P = bx.attributes.position.array, N = bx.attributes.normal.array, pp = [], nn = [];
    for (const f of [0, 1, 4, 5]) for (let i = f * 6; i < f * 6 + 6; i++) { pp.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); nn.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
    return g;
  }
  function boxWalls(x0, y0, z0, x1, y1, z1, tint, collide = true) {
    const g = sidesBox(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    cityGeos.push(facadeAttrs(projUV(tinted(g, wallTint(tint)), 8)));
    const t = new THREE.PlaneGeometry(x1 - x0, z1 - z0); t.rotateX(-Math.PI / 2); t.translate((x0 + x1) / 2, y1, (z0 + z1) / 2);
    roofGeos.push(tinted(t, ROOFT));
    if (collide) addStatic(R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), 'building');
  }
  function cylWalls(cx, cz, rad, y0, y1, tint) {
    const h = y1 - y0, g = new THREE.CylinderGeometry(rad, rad, h, 16, 1, true); g.translate(cx, y0 + h / 2, cz);
    const uv = g.attributes.uv, p = g.attributes.position, k = Math.max(1, Math.round((2 * Math.PI * rad) / 8));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k, p.getY(i) / 8);
    cityGeos.push(facadeAttrs(tinted(g, wallTint(tint))));
    const t = new THREE.CircleGeometry(rad, 16); t.rotateX(-Math.PI / 2); t.translate(cx, y1, cz);
    roofGeos.push(tinted(t, ROOFT));
    addStatic(R.ColliderDesc.cylinder(h / 2, rad).setTranslation(cx, y0 + h / 2, cz), 'building');
  }
  // Rooftop machinery (street models), on its own stream so the city's layout never moves with it.
  const rr = rng(seed + 71), wear = rng(seed + 73); // wear: which panels rust, apart from anything that is placed
  const roofPiece = (name, x, y, z, yaw) => { const g = streetGeo(name, { r: wear, rust: 0.1 }); g.rotateY(yaw); g.translate(x, y, z); streetGeos.push(g); };
  // An air-conditioning unit in the 1.4 m block that stands on low roofs.
  const roofUnit = (x, y, z) => roofPiece(rr() < 0.75 ? 'acUnit' : 'acStack', x, y, z, Math.floor(rr() * 4) * Math.PI / 2);
  // A dish or an aerial just inside a corner of the roof edge: too thin to stand in anyone's way.
  function roofMast(x0, z0, x1, z1, y) {
    if (rr() > 0.4) return;
    const x = rr() < 0.5 ? x0 + 0.8 : x1 - 0.8, z = rr() < 0.5 ? z0 + 0.8 : z1 - 0.8;
    roofPiece(rr() < 0.5 ? 'dish' : 'mast', x, y, z, rr() * Math.PI * 2);
  }
  function gable(x0, z0, x1, z1, y0, rh) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, alongX = x1 - x0 >= z1 - z0, y1 = y0 + rh;
    const A = [x0, y0, z0], B = [x1, y0, z0], C = [x1, y0, z1], D = [x0, y0, z1];
    const E = alongX ? [x0, y1, cz] : [cx, y1, z0], F = alongX ? [x1, y1, cz] : [cx, y1, z1];
    const tris = alongX ? [A, E, F, A, F, B, D, C, F, D, F, E, A, D, E, B, F, C] : [A, D, F, A, F, E, B, E, F, B, F, C, A, E, B, D, C, F];
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3)); g.computeVertexNormals();
    roofGeos.push(tinted(g, ROOFT));
    const hull = R.ColliderDesc.convexHull(new Float32Array([...A, ...B, ...C, ...D, ...E, ...F]));
    if (hull) addStatic(hull, 'building');
  }
  const mbox = (w, h, d, x, y, z, rot, list = metalGeos, col = METAL) => { const g = new THREE.BoxGeometry(w, h, d); if (rot) g.applyQuaternion(rot); g.translate(x, y, z); list.push(tinted(g, col)); };
  // A vertical quad on the plane x = const (facing ±x), spanning z: for ladders, railings, vines.
  function quadX(x, y0, y1, z0, z1, list, uRep, vRep, n) {
    const g = new THREE.PlaneGeometry(z1 - z0, y1 - y0); g.rotateY(n > 0 ? Math.PI / 2 : -Math.PI / 2); g.translate(x, (y0 + y1) / 2, (z0 + z1) / 2);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uRep, uv.getY(i) * vRep);
    list.push(tinted(g, WHITE));
  }
  function quadZ(z, y0, y1, x0, x1, list, uRep, vRep) {
    const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uRep, uv.getY(i) * vRep);
    list.push(tinted(g, WHITE));
  }
  function tuftAt(x, y, z, s = 1) {
    for (const a of [0, Math.PI / 2]) {
      const g = new THREE.PlaneGeometry(0.9 * s, 0.7 * s); g.translate(0, 0.35 * s, 0); g.rotateY(a + r()); g.translate(x, y, z);
      const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
      tuftGeos.push(tinted(g, new THREE.Color().setHSL(0.25, 0.3, 0.75 + r() * 0.25)));
    }
  }

  // Outside access on the street face (n = ±1 along x): ground -> catwalk 1 -> catwalk 2 -> roof.
  function climbRoute(bd, n, pod) {
    const wx = n > 0 ? bd.bx : bd.ax, Lf = bd.bz - bd.az;
    const X = (o) => wx + n * o, Z = (sv) => bd.az + sv;
    const D = 2, Hp = pod * STORY;
    const ladder = (sv, y0, y1, land) => {
      quadX(X(0.1), y0, y1 + 1, Z(sv) - 0.35, Z(sv) + 0.35, ironGeos, 1, (y1 + 1 - y0) / 0.5, n);
      ladders.push({ base: new THREE.Vector3(X(0.6), y0, Z(sv)), top: y1, normal: new THREE.Vector3(n, 0, 0), roof: land });
    };
    const catwalk = (a0, a1, y) => {
      const len = a1 - a0, cs = Z((a0 + a1) / 2);
      mbox(D, 0.3, len, X(D / 2), y - 0.15, cs);
      addStatic(R.ColliderDesc.cuboid(D / 2, 0.15, len / 2).setTranslation(X(D / 2), y - 0.15, cs), 'stairs');
      quadX(X(D - 0.05), y, y + 1.05, Z(a0), Z(a1), railGeos, len, 1, n);
      addStatic(R.ColliderDesc.cuboid(0.05, 0.55, len / 2).setTranslation(X(D - 0.05), y + 0.55, cs), 'stairs');
      for (const sv of [a0 + 0.5, a1 - 0.5]) mbox(0.12, 1.9, 0.12, X(0.75), y - 0.95, Z(sv), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -n * 0.75)), detailMetal);
      for (let k = 0; k < 1 + Math.floor(r() * 3 * (0.4 + veg)); k++) { const sv = a0 + r() * len, l = 1.2 + r() * 3; quadX(X(D + 0.03), y - 0.2 - l, y + 0.15, Z(sv) - 0.6, Z(sv) + 0.6, vineGeos, 1, l / 3, n); }
      for (let k = 0; k < Math.round(2 * veg); k++) tuftAt(X(D - 0.35), y, Z(a0 + r() * len), 0.8);
    };
    let c1a;
    if (Lf > 12 && r() < 0.75) {
      const s0 = 0.6, run = 4.8, steps = 9, dz = run / steps, dy = STORY / steps;
      for (let k = 0; k < steps; k++) mbox(1.6, dy * 0.6, dz + 0.02, X(0.9), (k + 1) * dy - dy * 0.3, Z(s0 + (k + 0.5) * dz));
      const len = Math.hypot(run, STORY), ang = Math.atan2(STORY, run), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-ang, 0, 0));
      rotBox(1.6, 0.25, len, X(0.9), STORY / 2 - 0.05, Z(s0 + run / 2), q, 'stairs');
      const hr = new THREE.PlaneGeometry(len, 1); hr.rotateY(Math.PI / 2); hr.rotateX(-ang); hr.translate(X(1.72), STORY / 2 + 0.5, Z(s0 + run / 2));
      { const uv = hr.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i)); }
      railGeos.push(tinted(hr, WHITE));
      blocks.push({ x0: Math.min(X(0), X(1.8)), x1: Math.max(X(0), X(1.8)), z0: Z(s0), z1: Z(s0 + run) });
      c1a = s0 + run;
    } else { c1a = 1.8; ladder(1.0, 0, STORY, new THREE.Vector3(X(1.0), STORY, Z(3.2))); }
    catwalk(c1a, Lf - 0.5, STORY);
    let topY = STORY;
    if (pod === 3) {
      const a2 = Math.max(c1a + 3.6, Lf * 0.35);
      if (Lf - 0.5 - a2 >= 3.5) { ladder(a2 - 0.6, STORY, 2 * STORY, new THREE.Vector3(X(1.0), 2 * STORY, Z(a2 + 0.9))); catwalk(a2, Lf - 0.5, 2 * STORY); topY = 2 * STORY; }
    }
    if (Hp > topY) ladder(Lf - 1.1, topY, Hp, new THREE.Vector3(X(-1.4), Hp, Z(Lf - 1.1)));
  }

  /* Hollow podium (interior rules after Random3Dcity, TU Delft, MIT): one wall thickness (0.2-0.4 m) and
     one slab thickness (0.2-0.3 m) per building; each side has one window size and sill height
     (1-1.5 m) and 1..max evenly spaced windows per storey (firstW = (L - max*w)/(max+1),
     distW = (L - n*w - 2*firstW)/(n-1)); no ground-floor windows on the door side. Inside: slabs, a
     scissor stair against the back wall (lanes divided, wells railed), and a partition with a doorway.
     Frame (makeBuilding's): x = depth, the street face is x = ax; z runs along the frontage. */
  function hollowPodium(ax, az, bx, bz, pod, capped, tint) {
    const T = 0.2 + r() * 0.2, J = 0.2 + r() * 0.1, D = bx - ax, W = bz - az, solids = []; // solids: what furnish() works from
    const inner = tint.clone().multiplyScalar(0.82);
    const piece = (x0, y0, z0, x1, y1, z1, col = tint, list = plasterGeos, collide = true) => {
      if (x1 - x0 < 0.01 || y1 - y0 < 0.01 || z1 - z0 < 0.01) return;
      const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      list.push(tinted(g, col));
      solids.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0 });
      if (collide) addStatic(R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), 'building');
    };
    // Faces: origin, tangent axis ('x' | 'z'), outward sign, length. F0 is the street (door) face.
    const faces = [
      { axis: 'z', at: ax, out: -1, s0: az + T, L: W - 2 * T, door: true },
      { axis: 'z', at: bx, out: 1, s0: az + T, L: W - 2 * T, back: true },
      { axis: 'x', at: az, out: -1, s0: ax, L: D },
      { axis: 'x', at: bz, out: 1, s0: ax, L: D },
    ];
    // Wall box from s = a..b along the face, y = y0..y1.
    const wallBox = (f, a, b, y0, y1) => {
      const p0 = f.out < 0 ? f.at : f.at - T, p1 = p0 + T;
      if (f.axis === 'z') piece(p0, y0, f.s0 + a, p1, y1, f.s0 + b); else piece(f.s0 + a, y0, p0, f.s0 + b, y1, p1);
    };
    const RUN = 4.8, laneW = 1.2, sx1 = bx - T, sx0 = sx1 - 2 * laneW, zs = az + T + 1.4;
    for (const f of faces) {
      const ww = 0.8 + r() * 0.6, wh = 1.2 + r() * 0.4, sill = Math.min(1 + r() * 0.5, STORY - J - wh - 0.3);
      const max = Math.max(1, Math.floor((f.L - 0.6) / (ww + 0.9))), nW = 1 + Math.floor(r() * max);
      const firstW = (f.L - max * ww) / (max + 1), distW = nW > 1 ? (f.L - nW * ww - 2 * firstW) / (nW - 1) : 0;
      const wins = nW === 1 ? [(f.L - ww) / 2] : Array.from({ length: nW }, (_, i) => firstW + i * (ww + distW));
      const doorS = f.door || (f.back && r() < 0.4) ? Math.min(f.L - 2.2, Math.max(0.4, f.L * (0.25 + r() * 0.5))) : -1;
      for (let k = 0; k < pod; k++) {
        const y0 = k * STORY, y1 = y0 + STORY, op = [];
        if (k === 0 && doorS >= 0) op.push({ a: doorS, b: doorS + 1.8, lo: 0, hi: 2.4, door: true });
        if (!(k === 0 && f.door)) for (const a of wins) if (!op.some((o) => a < o.b + 0.3 && a + ww > o.a - 0.3)) op.push({ a, b: a + ww, lo: sill, hi: sill + wh });
        op.sort((p, q) => p.a - q.a);
        let s = 0;
        for (const o of op) {
          wallBox(f, s, o.a, y0, y1);
          if (o.lo > 0) wallBox(f, o.a, o.b, y0, y0 + o.lo);
          wallBox(f, o.a, o.b, y0 + o.hi, y1);
          s = o.b;
          // Window frame / open door (CC0 models, instanced later).
          const mid = f.s0 + (o.a + o.b) / 2, wc = f.out < 0 ? f.at + T / 2 : f.at - T / 2;
          const m = new THREE.Matrix4();
          if (o.door) {
            // Door swung open inward against the jamb.
            const hinge = f.s0 + o.a, inward = -f.out;
            const pos = f.axis === 'z' ? new THREE.Vector3(wc + inward * 0.6, y0, hinge + 0.02) : new THREE.Vector3(hinge + 0.02, y0, wc + inward * 0.6);
            m.compose(pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.axis === 'z' ? Math.PI / 2 : 0), new THREE.Vector3(0.6, 2.4 / 2.28, 1.2 / 1.19));
            doorInst.push(m);
          } else {
            const pos = f.axis === 'z' ? new THREE.Vector3(wc, y0 + o.lo, mid) : new THREE.Vector3(mid, y0 + o.lo, wc);
            m.compose(pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.axis === 'z' ? 0 : Math.PI / 2), new THREE.Vector3(Math.max(0.6, T / 0.183), (o.hi - o.lo) / 1.135, (o.b - o.a) / 1.123));
            winInst.push(m);
          }
        }
        wallBox(f, s, f.L, y0, y1);
      }
    }
    // Slabs (with the stair well over the flight that arrives on that level) and the roof.
    const ix0 = ax + T, ix1 = bx - T, iz0 = az + T, iz1 = bz - T;
    for (let L = 1; L <= pod; L++) {
      const y1 = L * STORY, y0 = y1 - J, laneA = (L - 1) % 2 === 0;
      const roof = L === pod;
      const hole = roof && capped ? null : { x0: laneA ? sx0 : sx0 + laneW, x1: laneA ? sx0 + laneW : sx1, z0: zs, z1: zs + RUN };
      const col = roof ? tint : inner;
      if (!hole) piece(ix0, y0, iz0, ix1, y1, iz1, col);
      else {
        piece(ix0, y0, iz0, hole.x0, y1, iz1, col);
        piece(hole.x1, y0, iz0, ix1, y1, iz1, col);
        piece(hole.x0, y0, iz0, hole.x1, y1, hole.z0, col);
        piece(hole.x0, y0, hole.z1, hole.x1, y1, iz1, col);
        // Railings round the well (the arrival end stays open).
        const railZ = laneA ? hole.z0 : hole.z1;
        piece(hole.x0, y1, railZ - 0.04, hole.x1, y1 + 1, railZ + 0.04, METAL, metalGeos);
        if (laneA) piece(hole.x0 - 0.06, y1, hole.z0, hole.x0, y1 + 1, hole.z1, METAL, metalGeos);
      }
      if (roof) { const t = new THREE.PlaneGeometry(D, W); t.rotateX(-Math.PI / 2); t.translate((ax + bx) / 2, y1 + 0.01, (az + bz) / 2); if (!hole) roofGeos.push(tinted(t, ROOFT)); }
    }
    // Scissor stair: flight k climbs from floor k to k+1, lane A (+z) on even storeys, lane B (-z) on odd.
    const flights = capped ? pod - 1 : pod;
    for (let k = 0; k < flights; k++) {
      const laneA = k % 2 === 0, lx = laneA ? sx0 + laneW / 2 : sx0 + laneW * 1.5, y0 = k * STORY;
      const steps = 10, dz = RUN / steps, dy = STORY / steps;
      for (let i = 0; i < steps; i++) {
        const zc = laneA ? zs + (i + 0.5) * dz : zs + RUN - (i + 0.5) * dz;
        solids.push({ x: lx, y: y0 + (i + 1) * dy - dy * 0.35, z: zc, w: laneW - 0.1, h: dy * 0.7, d: dz + 0.02 });
        mbox(laneW - 0.1, dy * 0.7, dz + 0.02, lx, y0 + (i + 1) * dy - dy * 0.35, zc, null, detailConcrete, inner);
      }
      const len = Math.hypot(RUN, STORY), ang = Math.atan2(STORY, RUN);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(laneA ? -ang : ang, 0, 0));
      rotBox(laneW - 0.1, 0.25, len, lx, y0 + STORY / 2 - 0.05, zs + RUN / 2, q, 'stairs');
      // Lane divider for this storey.
      piece(sx0 + laneW - 0.06, y0, zs, sx0 + laneW + 0.06, y0 + STORY, zs + RUN, inner);
      interiorSpots.push(new THREE.Vector3(ix0 + (sx0 - ix0) * 0.22, y0 + 0.05, (iz0 + iz1) / 2));
    }
    if (flights < pod) interiorSpots.push(new THREE.Vector3(ix0 + (sx0 - ix0) * 0.22, (pod - 1) * STORY + 0.05, (iz0 + iz1) / 2));
    // A partition per storey splitting the front room from the back, with a doorway.
    if (sx0 - ix0 > 7) for (let k = 0; k < pod; k++) {
      const px = ix0 + (sx0 - ix0) * (0.45 + r() * 0.15), y0 = k * STORY, gz = iz0 + 0.8 + r() * (iz1 - iz0 - 2.8);
      piece(px - 0.06, y0, iz0, px + 0.06, y0 + STORY - J, gz, inner);
      piece(px - 0.06, y0, gz + 1.2, px + 0.06, y0 + STORY - J, iz1, inner);
      piece(px - 0.06, y0 + 2.2, gz, px + 0.06, y0 + STORY - J, gz + 1.2, inner);
    }
    solids.push({ x: (ax + bx) / 2, y: -0.1, z: (az + bz) / 2, w: D, h: 0.2, d: W }); // the ground floor
    return { T, J, zs, sx0, laneW, RUN, solids, levels: Array.from({ length: pod }, (_, k) => k * STORY) };
  }
  // Furniture (furnish.js), on a stream of its own so the rest of the ward is unchanged. Called inside the
  // building's frame; its colliders are the building's own, so a collapse takes the lot.
  const furnR = rng(seed + 211);
  // Buildings made from one file share a few layouts (`cache`), worked out once each.
  const LAYOUTS = 5, layouts = new Map();
  function furnishBuilding(f, { boxes, levels, keep, use, cache }) {
    const make = (rr) => furnish({ boxes, levels, keep, use, sizes: modelSize, r: rr });
    let items;
    if (cache) {
      const k = Math.floor(furnR() * LAYOUTS), key = `${cache}|${k}`;
      if (!layouts.has(key)) layouts.set(key, make(rng(seed + 223 + k)));
      items = layouts.get(key);
    } else items = make(furnR);
    for (const q of items) {
      const p = new THREE.Vector3(q.x, q.y, q.z).applyMatrix4(f.mat);
      models.push({ n: q.n, x: p.x, y: p.y, z: p.z, yaw: q.yaw + f.yaw, tint: 0.85 + furnR() * 0.3, b: f.bid - 1, inside: true });
      if (q.solid) addStatic(R.ColliderDesc.cuboid(q.w / 2, q.h / 2, q.d / 2).setTranslation(q.x, q.y + q.h / 2, q.z).setRotation({ x: 0, y: Math.sin(q.yaw / 2), z: 0, w: Math.cos(q.yaw / 2) }), 'building');
    }
  }
  // Solid buildings: a closed door with planks nailed across it on the street face.
  function boardedDoor(ax, az, bz) {
    const z = az + (bz - az) * (0.3 + r() * 0.4);
    // Some are not boarded: Smallfolk use them, barred from inside. Scavengers come and go through
    // them; a Falconer can't get in.
    if (r() < 0.45) { npcDoorLocal.push({ p: new THREE.Vector3(ax, 0, z), n: new THREE.Vector3(-1, 0, 0) }); return; }
    doorInst.push(new THREE.Matrix4().compose(new THREE.Vector3(ax - 0.12, 0, z), new THREE.Quaternion(), new THREE.Vector3(0.5, 1, 1)));
    for (const a of [0.6, -0.6]) {
      const g = new THREE.BoxGeometry(0.06, 0.18, 1.5); g.rotateX(a); g.translate(ax - 0.25, 1.1 + a * 0.3, z);
      woodGeos.push(tinted(g, new THREE.Color('#9a7a55')));
    }
  }

  /* Street-level dressing on the street face (plane x = ax, facing -x; z runs along the frontage).
     Bays line up with the facade textures: window centres at z = 2, 6 (mod 8), slabs every 4 m. */
  const GLASS = new THREE.Color('#4d6a80'), FRAME = new THREE.Color('#3a3f44');
  const AWN = ['#8a2b22', '#2f5d4a', '#2b4a78', '#8a6a22', '#5a3a6a', '#7a4a2a'];
  const SIGN = ['#c9b37a', '#8fa3a8', '#b45a3c', '#d8d2c0', '#4e6d5a'];
  const box = (x0, y0, z0, x1, y1, z1, list, col, rot) => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    if (rot) g.applyQuaternion(rot);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    list.push(tinted(g, col));
  };
  const solid = (x0, y0, z0, x1, y1, z1) => addStatic(R.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), 'building');
  function streetFront(kind, ax, az, bz) {
    const z0 = az + 0.8, z1 = bz - 0.8, L = z1 - z0;
    if (kind === 'shop') {
      // One or two shop units, each: dark glazing with mullions, a riser, a sign band and maybe an awning.
      const units = L > 14 && vr() < 0.6 ? 2 : 1, gap = 0.6, uw = (L - gap * (units - 1)) / units;
      for (let u = 0; u < units; u++) {
        const a = z0 + u * (uw + gap), b = a + uw;
        box(ax - 0.08, 0, a, ax, 0.45, b, detailConcrete, new THREE.Color('#6d6f6c'));
        box(ax - 0.05, 0.45, a, ax, 2.9, b, plasterGeos, GLASS);
        const nm = Math.max(1, Math.round(uw / 2.2));
        for (let k = 0; k <= nm; k++) { const z = a + (uw * k) / nm; box(ax - 0.12, 0.45, z - 0.06, ax, 2.9, z + 0.06, detailMetal, FRAME); }
        box(ax - 0.12, 2.9, a, ax, 3.0, b, detailMetal, FRAME);
        box(ax - 0.16, 3.0, a, ax, 3.7, b, plasterGeos, new THREE.Color(SIGN[Math.floor(vr() * SIGN.length)]));
        if (vr() < 0.7) {
          const dep = 1.3 + vr() * 0.6, ang = 0.32, c1 = new THREE.Color(AWN[Math.floor(vr() * AWN.length)]), c2 = new THREE.Color('#d8d0bc');
          const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang);
          const yc = 3.0 - Math.sin(ang) * dep / 2, xc = ax - Math.cos(ang) * dep / 2, ns = Math.max(2, Math.round(uw / 0.8)), sw = uw / ns;
          const torn = vr() < 0.3 ? Math.floor(vr() * ns) : -1;
          for (let k = 0; k < ns; k++) {
            if (k === torn) continue;
            const za = a + k * sw;
            box(xc - dep / 2, yc - 0.025, za, xc + dep / 2, yc + 0.025, za + sw, plasterGeos, k % 2 ? c2 : c1, q);
            box(ax - Math.cos(ang) * dep - 0.03, 3.0 - Math.sin(ang) * dep - 0.32, za, ax - Math.cos(ang) * dep + 0.03, 3.0 - Math.sin(ang) * dep, za + sw, plasterGeos, k % 2 ? c2 : c1);
          }
          solid(ax - dep * Math.cos(ang), yc - 0.05, a, ax, yc + 0.05, b);
        }
      }
    } else if (kind === 'garage') {
      const nd = L > 9 && vr() < 0.6 ? 2 : 1;
      for (let k = 0; k < nd; k++) {
        const zc = z0 + (L * (k + 0.5)) / nd, half = 1.5, open = vr() < 0.25 ? 1.2 + vr() * 1.2 : 0; // some doors jammed half open
        box(ax - 0.1, 0, zc - half - 0.2, ax, 3.0, zc - half, detailConcrete, new THREE.Color('#7f817e'));
        box(ax - 0.1, 0, zc + half, ax, 3.0, zc + half + 0.2, detailConcrete, new THREE.Color('#7f817e'));
        box(ax - 0.14, 3.0, zc - half - 0.2, ax, 3.4, zc + half + 0.2, detailConcrete, new THREE.Color('#8a8c89'));
        if (open) box(ax - 0.03, 0, zc - half, ax, open, zc + half, detailMetal, new THREE.Color('#0c0e10'));
        const col = new THREE.Color().setHSL(0.05 + vr() * 0.55, 0.12, 0.42);
        box(ax - 0.06, open, zc - half, ax, 3.0, zc + half, metalGeos, col);
        for (let y = open + 0.15; y < 3.0; y += 0.3) box(ax - 0.1, y, zc - half, ax - 0.06, y + 0.05, zc + half, metalGeos, col.clone().multiplyScalar(0.75));
      }
    } else if (kind === 'arcade') {
      // Colonnade: a covered walk 2 m deep, columns on the bay lines, lobby glazing behind.
      const out = 2.2, H = 4.4, CON = new THREE.Color('#9a9c98');
      box(ax - out, H - 0.4, az, ax, H, bz, detailConcrete, CON);
      solid(ax - out, H - 0.4, az, ax, H, bz);
      for (let z = az + 0.6; z <= bz - 0.5; z += 4) {
        box(ax - out + 0.05, 0, z - 0.25, ax - out + 0.55, H - 0.4, z + 0.25, detailConcrete, CON);
        solid(ax - out + 0.05, 0, z - 0.25, ax - out + 0.55, H - 0.4, z + 0.25);
      }
      box(ax - 0.05, 0.2, z0, ax, 3.6, z1, plasterGeos, GLASS);
      for (let z = z0; z <= z1 + 0.01; z += 1.5) box(ax - 0.1, 0.2, z - 0.04, ax, 3.6, z + 0.04, detailMetal, FRAME);
    }
  }
  // Balconies on upper podium floors, centred on window bays of the street face.
  function balconies(ax, az, bz, pod, p) {
    const BAL = new THREE.Color('#8d8f8b');
    for (let k = 1; k < pod; k++) {
      const y = k * STORY;
      for (let zc = Math.ceil((az + 1.6 - 2) / 4) * 4 + 2; zc <= bz - 1.6; zc += 4) {
        if (vr() >= p) continue;
        const za = zc - 1.15, zb = zc + 1.15, out = 1.0;
        box(ax - out, y - 0.14, za, ax, y, zb, detailConcrete, BAL);
        solid(ax - out, y - 0.14, za, ax, y, zb);
        quadX(ax - out, y, y + 1.0, za, zb, railGeos, 2.3, 1, -1);
        quadZ(za, y, y + 1.0, ax - out, ax, railGeos, 1, 1);
        quadZ(zb, y, y + 1.0, ax - out, ax, railGeos, 1, 1);
        addStatic(R.ColliderDesc.cuboid(0.04, 0.5, 1.15).setTranslation(ax - out, y + 0.5, zc), 'building');
      }
    }
  }

  function makeBuilding(ax, az, bx2, bz2, h, n, tint, spec = {}) {
    const w = bx2 - ax, d = bz2 - az, cx = (ax + bx2) / 2, cz = (az + bz2) / 2;
    const floors = Math.max(2, Math.round(h / STORY));
    const pod = Math.min(3, floors), Hp = pod * STORY;
    const bd = { ax, az, bx: bx2, bz: bz2, cx, cz, w, d, h: Hp, hp: Hp };
    const tower = spec.style === 'tower', old = spec.style === 'old';
    const climb = !spec.hollow && r() < (tower ? 0.45 : old ? 0.4 : 0.6);
    // Ground floor: shopfront, garage or (towers) a colonnade; otherwise a boarded door.
    let gf = null;
    if (!spec.hollow && !climb && d > 7) {
      const k = vr();
      gf = tower ? (k < 0.45 ? 'arcade' : k < 0.8 ? 'shop' : null) : old ? (k < 0.6 ? 'shop' : null) : (k < 0.4 ? 'shop' : k < 0.6 ? 'garage' : null);
    }
    if (spec.hollow) bd.interior = hollowPodium(ax, az, bx2, bz2, pod, floors > pod, tint);
    else { boxWalls(ax, 0, az, bx2, Hp, bz2, tint); if (!gf) boardedDoor(ax, az, bz2); }
    if (gf) streetFront(gf, ax, az, bz2);
    if (!spec.hollow && !climb) balconies(ax, az, bz2, pod, old ? 0.35 : tower ? 0.2 : 0.5);
    if (!spec.hollow) for (let k = 1; k < pod; k++) mbox(w + 0.4, 0.3, d + 0.4, cx, k * STORY - 0.15, cz, null, detailConcrete, tint);
    let top = Hp;
    const inset = tower ? 0.8 + r() * 1.4 : 2.8;
    // Asymmetric set-back: the upper part sits off-centre on the podium.
    const ix0 = inset * (0.4 + r() * 1.2), ix1 = inset * (0.4 + r() * 1.2), iz0 = inset * (0.4 + r() * 1.2), iz1 = inset * (0.4 + r() * 1.2);
    const tw = w - ix0 - ix1, td = d - iz0 - iz1, tcx = (ax + ix0 + bx2 - ix1) / 2, tcz = (az + iz0 + bz2 - iz1) / 2;
    let roofTerrace = true;
    if (floors > pod && tw > 4 && td > 4) {
      const th = (floors - pod) * STORY;
      if (!tower && r() < 0.35) {
        const rad = Math.min(tw, td) / 2;
        cylWalls(tcx, tcz, rad, Hp, Hp + th, tint);
        top = Hp + th;
        if (r() < 0.5) { const ch = rad * 0.9, cg = new THREE.ConeGeometry(rad * 1.04, ch, 16); cg.translate(tcx, top + ch / 2, tcz); metalGeos.push(tinted(cg, METAL)); addStatic(R.ColliderDesc.cone(ch / 2, rad).setTranslation(tcx, top + ch / 2, tcz), 'building'); top += ch; }
      } else {
        const tiers = th > 20 && r() < (tower ? 0.75 : 0.6) ? (tower && th > 48 && r() < 0.5 ? 3 : 2) : 1;
        let x0 = ax + ix0, x1 = bx2 - ix1, z0 = az + iz0, z1 = bz2 - iz1, y = Hp;
        const per = Math.max(1, Math.round(th / STORY / tiers));
        for (let t = 0; t < tiers; t++) {
          const hh = t < tiers - 1 ? per * STORY : th - per * STORY * (tiers - 1);
          if (hh <= 0) break;
          boxWalls(x0, y, z0, x1, y + hh, z1, tint);
          y += hh;
          // Step back unevenly for the next tier.
          if (t < tiers - 1) { const k = Math.min((x1 - x0) * 0.2, (z1 - z0) * 0.2, 3.5); x0 += k * r() * 1.6; x1 -= k * r() * 1.6; z0 += k * r() * 1.6; z1 -= k * r() * 1.6; }
        }
        top = y;
        const roofW = Math.min(x1 - x0, z1 - z0), px = (x0 + x1) / 2, pz = (z0 + z1) / 2;
        if (tower && roofW > 6 && r() < 0.8) {
          // Helipad: doubles as a drone charging pad.
          const pr = Math.min(roofW * 0.42, 6.5);
          const pc = new THREE.CylinderGeometry(pr, pr, 0.25, 24); pc.translate(px, top + 0.125, pz); concreteGeos.push(tinted(pc, new THREE.Color('#5d6063')));
          addStatic(R.ColliderDesc.cylinder(0.125, pr).setTranslation(px, top + 0.125, pz), 'building');
          const dg = new THREE.CircleGeometry(pr * 0.96, 24); dg.rotateX(-Math.PI / 2); dg.translate(px, top + 0.27, pz); padGeos.push(tinted(dg, WHITE));
          helipads.push(new THREE.Vector3(px, top + 0.27, pz));
        } else if (!tower && r() < 0.35) { const rh = roofW * 0.35; gable(x0, z0, x1, z1, top, rh); top += rh; }
        else if (r() < 0.5) { const tr = 1.3; const tg = new THREE.CylinderGeometry(tr, tr, 2.2, 12); tg.translate(px, top + 2.4, pz); metalGeos.push(tinted(tg, METAL)); for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mbox(0.15, 1.3, 0.15, px + lx * 0.9, top + 0.65, pz + lz * 0.9, null, detailMetal); addStatic(R.ColliderDesc.cylinder(1.75, tr).setTranslation(px, top + 1.75, pz), 'building'); top += 3.5; }
      }
    } else if (spec.style === 'old' && r() < 0.55) {
      // Old quarter: pitched roofs.
      const rh = Math.min(w, d) * (0.22 + r() * 0.14);
      gable(ax, az, bx2, bz2, Hp, rh); top = Hp + rh; roofTerrace = false;
    } else {
      // Low building: a walkable roof with a vent or a water tank to hide behind.
      if (r() < 0.6) { const vx = cx + (r() - 0.5) * w * 0.4, vz = cz + (r() - 0.5) * d * 0.4; roofUnit(vx, Hp, vz); addStatic(R.ColliderDesc.cuboid(0.7, 0.55, 0.7).setTranslation(vx, Hp + 0.55, vz), 'building'); }
    }
    if (roofTerrace) roofMast(ax, az, bx2, bz2, Hp);
    // Pipes and machinery on a back face.
    if (r() < 0.6) {
      const px = n > 0 ? ax - 0.35 : bx2 + 0.35, py = 1.5 + r() * (Hp - 2.5), pr = 0.18 + r() * 0.2;
      const pg = new THREE.CylinderGeometry(pr, pr, d * 0.85, 8); pg.rotateX(Math.PI / 2); pg.translate(px, py, cz); detailMetal.push(tinted(pg, METAL));
      const vg = new THREE.CylinderGeometry(pr, pr, py, 8); vg.translate(px, py / 2, cz + d * 0.42); detailMetal.push(tinted(vg, METAL));
    }
    // Overgrowth: tufts on the roof terrace, vines cascading off the roof edge.
    if (roofTerrace) for (let k = 0; k < Math.round(4 * veg); k++) tuftAt(mix(ax + 0.6, ax + Math.max(0.9, ix0) - 0.3, r()), Hp, mix(az + 0.6, bz2 - 0.6, r()));
    for (let k = 0; k < Math.round(1 + 2 * veg); k++) {
      const l = 2 + r() * Math.min(7, Hp - 1), side = r() < 0.5;
      if (side) { const zz = mix(az + 1, bz2 - 1, r()), xx = r() < 0.5 ? ax - 0.04 : bx2 + 0.04; quadX(xx, Hp - l, Hp + 0.2, zz - 0.9, zz + 0.9, vineGeos, 1.2, l / 3, xx > cx ? 1 : -1); }
      else { const xx = mix(ax + 1, bx2 - 1, r()), zz = r() < 0.5 ? az - 0.04 : bz2 + 0.04; quadZ(zz, Hp - l, Hp + 0.2, xx - 0.9, xx + 0.9, vineGeos, 1.2, l / 3); }
    }
    if (climb) climbRoute(bd, n, pod);
    bd.h = top;
    return bd;
  }

  // Buildings from the organic layout. makeBuilding works in a frame turned -90 deg from the building's own
  // (x along the frontage, local -z facing the street), so its outside stairs land on the street face.
  const STONE = new THREE.Color('#8f877a'), STONE_D = new THREE.Color('#7a7368');
  // Ground under a building (makeBuilding frame: x = depth with the street face at -d/2, z along the frontage).
  function footing(cx, cz, yaw, d, w) {
    const c = Math.cos(yaw), s = Math.sin(yaw), G = (lx, lz) => heightAt(cx + lx * c + lz * s, cz - lx * s + lz * c);
    let maxG = -Infinity, minG = Infinity;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const g = G(-d / 2 + (d * i) / 4, -w / 2 + (w * j) / 4); maxG = Math.max(maxG, g); minG = Math.min(minG, g); }
    let gS = Infinity;
    for (const t of [-0.35, 0, 0.35]) gS = Math.min(gS, G(-d / 2 - 3, w * t));
    const base = maxG + 0.08, drop = Math.max(0, base - gS);
    const T = drop > 0.45 ? 2.6 : 0;
    return { base, minG, drop, T, plinth: base - Math.min(minG, gS) > 0.2, G };
  }
  function buildFooting(d, w, ft) {
    const { base, T, drop } = ft;
    const yb = Math.min(ft.minG, base - drop) - base - 0.6; // down into the ground everywhere
    const x0 = -d / 2 - T, x1 = d / 2 + 0.25, z0 = -w / 2 - 0.25, z1 = w / 2 + 0.25;
    const g = new THREE.BoxGeometry(x1 - x0, -yb, z1 - z0); g.translate((x0 + x1) / 2, yb / 2, 0);
    concreteGeos.push(tinted(g, STONE));
    addStatic(R.ColliderDesc.cuboid((x1 - x0) / 2, -yb / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, yb / 2, 0), 'building');
    // Coping along the terrace edge.
    if (T) { const cg = new THREE.BoxGeometry(0.35, 0.12, z1 - z0); cg.translate(x0 + 0.17, 0.06, 0); concreteGeos.push(tinted(cg, STONE_D)); }
    if (T) blocks.push({ x0, z0, x1: -d / 2, z1 });
    if (!T && drop > 0.12) { // a single kerb step along the frontage
      const sg = new THREE.BoxGeometry(0.45, drop / 2 + 0.3, z1 - z0); sg.translate(x0 - 0.22, (-drop / 2 + (-drop - 0.3)) / 2, 0);
      concreteGeos.push(tinted(sg, STONE_D));
      return;
    }
    if (!T) return;
    // Stair flights from the terrace down to the street, at right angles to the facade.
    const n = Math.max(2, Math.ceil(drop / 0.27)), rise = drop / n, run = 0.32, L = n * run, sw = 3.2;
    for (const zc of w > 18 ? [-w / 4, w / 4] : [0]) {
      for (let i = 0; i < n; i++) {
        const top = -(i + 1) * rise, xa = x0 - (i + 1) * run, xb = x0 - i * run, bot = -drop - 0.5;
        const sg = new THREE.BoxGeometry(xb - xa, top - bot, sw); sg.translate((xa + xb) / 2, (top + bot) / 2, zc);
        concreteGeos.push(tinted(sg, i % 2 ? STONE : STONE_D));
      }
      const th = Math.atan2(drop, L), len = Math.hypot(drop, L);
      for (const side of [-1, 1]) { // sloped cheek walls
        const cw = new THREE.BoxGeometry(len, 0.55, 0.25); cw.rotateZ(th); cw.translate(x0 - L / 2, -drop / 2 + 0.2, zc + side * (sw / 2 + 0.12));
        concreteGeos.push(tinted(cw, STONE_D));
      }
      // One smooth ramp collider so walkers and wheels glide up the steps.
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), th);
      addStatic(R.ColliderDesc.cuboid(len / 2, 0.1, sw / 2).setTranslation(x0 - L / 2 + 0.1 * Math.sin(th), -drop / 2 - 0.1 * Math.cos(th), zc).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }), 'stairs');
    }
  }
  // Hand-made buildings (headless-Blender cut of a low-poly kit) mixed in with the generated ones: a share
  // of the low lots get one at the street front, scaled to fit, with a yard of containers and fences behind.
  const KIT_BLD = ['house01', 'house02', 'house03', 'barn01', 'barn03', 'barrack04', 'barrack02', 'barrack03', 'barrack01'];
  const KIT_YARD = ['container02', 'container03', 'container01', 'trailer01', 'trailer02', 'generator01', 'cable_reel01', 'watertank01', 'utilitybox03', 'truck01'];
  const kr = rng(seed + 57), KIT_SHARE = 0.22;
  const kitFit = (w, d) => {
    const c = [];
    for (const n of KIT_BLD) { const [sx, , sz] = kitSize(n), s = Math.min(1.3, (w - 1) / sx, (d - 1.5) / sz); if (s >= 0.9) c.push({ n, s }); }
    if (!c.length) return null;
    c.sort((a, b) => kitSize(b.n)[0] * kitSize(b.n)[2] - kitSize(a.n)[0] * kitSize(a.n)[2]);
    return c[Math.floor(kr() * Math.min(3, c.length))]; // one of the three largest that fit
  };
  const kitTint = () => new THREE.Color().setHSL(0.08, 0.05 + kr() * 0.1, 0.82 + kr() * 0.18);
  // A kit piece in the current frame at local (x, z), yaw 0/90/180/270, standing at local height y.
  function kitPiece(n, s, x, y, z, rot = 0, collide = 'building') {
    const g = kitGeo(n).clone(); g.scale(s, s, s); if (rot) g.rotateY(rot); g.translate(x, y, z);
    kitGeos.push(tinted(g, kitTint()));
    const hull = R.ColliderDesc.convexHull(g.attributes.position.array);
    if (hull) addStatic(hull, collide);
    else { const [sx, sy, sz] = kitSize(n); addStatic(R.ColliderDesc.cuboid(sx * s / 2, sy * s / 2, sz * s / 2).setTranslation(x, y + sy * s / 2, z), collide); }
  }
  // Yard behind a kit building: props on their own ground (building-frame z from z0 to z1, x from x0 to x1).
  function kitYard(F, base, x0, x1, z0, z1) {
    const taken = [];
    const groundY = (lx, lz) => heightAt(F.x + lx * F.c + lz * F.s, F.z - lx * F.s + lz * F.c) - base;
    if (z1 - z0 > 2.5 && kr() < 0.65) { // a fence along the back line, with a gap
      const fw = kitSize('fence01')[0], gap = Math.floor(kr() * 8);
      for (let i = 0, x = x0 + fw / 2; x + fw / 2 <= x1; i++, x += fw) if (i !== gap) kitPiece(kr() < 0.5 ? 'fence01' : 'fence02', 1, x, groundY(x, z1 - 0.2), z1 - 0.2, 0, 'static');
    }
    const n = Math.floor(1 + kr() * 3);
    for (let k = 0; k < n * 3 && taken.length < n; k++) {
      const p = KIT_YARD[Math.floor(kr() * KIT_YARD.length)], [sx, , sz] = kitSize(p), turn = kr() < 0.5;
      const hx = (turn ? sz : sx) / 2 + 0.3, hz = (turn ? sx : sz) / 2 + 0.3;
      if (x1 - x0 < hx * 2 || z1 - 0.6 - z0 < hz * 2) continue;
      const x = mix(x0 + hx, x1 - hx, kr()), z = mix(z0 + hz, z1 - 0.6 - hz, kr());
      if (taken.some((t) => Math.abs(t.x - x) < t.hx + hx && Math.abs(t.z - z) < t.hz + hz)) continue;
      taken.push({ x, z, hx, hz });
      const ys = [groundY(x - hx, z - hz), groundY(x + hx, z - hz), groundY(x - hx, z + hz), groundY(x + hx, z + hz)];
      kitPiece(p, 1, x, Math.min(...ys), z, turn ? Math.PI / 2 : 0, 'static');
    }
  }
  // Building files (src/world/buildings): designed in the BuildingModule, placed by the grid ward
  // generator in a building slot. Their boxes go into the same material lists as everything else;
  // they stand on a footing like any building, block the nav grid and can collapse.
  const PREFABS = new Map([...BUILDING_POOL, ...(opts.showcase ? [opts.showcase] : [])].map((p) => [p.id, p]));
  const PREFAB_LIST = { concrete: concreteGeos, wood: woodGeos, metal: metalGeos, plaster: plasterGeos, roof: roofGeos };
  // Vines hanging off wall tops, slab rims and roof edges, and short ones under ceilings inside
  // (src/world/grid/vines.js). Their own rng stream, so they never move the rest of the ward; they go
  // into vineGeos, the merged vine mesh, so they add no draw calls, and fall with the building.
  const vineR = rng(seed + 211), VINE_AMOUNT = veg * (opts.lite ? 0.5 : 1);
  const VINE_GREEN = new THREE.Color();
  function prefabVineQuads(P) {
    for (const v of prefabVines(P, vineR, { amount: VINE_AMOUNT })) {
      const g = new THREE.PlaneGeometry(v.w, v.len, 1, 3), ph = (v.x + v.z) * 3;
      const pp = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pp.count; i++) {
        const y = pp.getY(i);
        pp.setX(i, pp.getX(i) * (0.75 + 0.25 * Math.sin(y * 2 + ph)));                  // a ragged outline
        if (y < -v.len / 2 + 0.01) pp.setY(i, y + (0.5 + 0.5 * Math.sin(pp.getX(i) * 5 + ph)) * Math.min(0.5, v.len * 0.3)); // uneven tips
        uv.setXY(i, uv.getX(i) * v.w / 1.5, 1 - (1 - uv.getY(i)) * v.len / 3);         // texture top at the edge
      }
      g.rotateY(Math.atan2(v.nx, v.nz)); g.translate(v.x, v.y - v.len / 2, v.z);
      const n = Math.sin(v.x * 12.9898 + v.z * 78.233 + v.y) * 43758.5453;
      vineGeos.push(tinted(g, VINE_GREEN.setHSL(0.23 + (n - Math.floor(n)) * 0.05, 0.28, 0.66 + (n * 7 - Math.floor(n * 7)) * 0.3)));
    }
  }
  // Furniture baked into a building file: plain coloured shapes, merged per tile like everything else.
  // Parts that follow the power stay out of the merge: they go in the building's own small mesh (liveParts).
  function prefabFittings({ parts, solids, live }) {
    const q = new THREE.Quaternion(), col = new THREE.Color(), follows = new Set(live.map((l) => l.part));
    for (const [i, p] of parts.entries()) {
      const [a, b, c] = p.dims;
      const g = p.shape === 'b' ? new THREE.BoxGeometry(a, b, c) : p.shape === 'c' ? new THREE.CylinderGeometry(a, b, c, 8)
        : p.shape === 's' ? new THREE.SphereGeometry(a, 8, 6) : new THREE.TorusGeometry(a, b, 4, 16);
      g.applyQuaternion(q.fromArray(p.q).normalize()); g.translate(p.x, p.y, p.z);
      if (follows.has(i)) { for (const l of live) if (l.part === i) liveGeos.push(tinted(g, col.set(l.off || l.on || p.color))); continue; }
      (p.glow ? fitGlowGeos : fitGeos).push(tinted(g, col.set(p.color)));
    }
    for (const s of solids) addStatic(R.ColliderDesc.cuboid(s.w / 2, s.h / 2, s.d / 2).setTranslation(s.x, s.y, s.z).setRotation({ x: 0, y: Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) }), 'building');
  }
  function buildPrefab(spec, P, tint, rise) {
    const { cx, cz, w, d, yaw } = spec;
    const ft = footing(cx, cz, yaw - Math.PI / 2, d, w), base = ft.base;
    if (ft.plinth) inFrame(frame(cx, cz, yaw - Math.PI / 2, rise, base), () => buildFooting(d, w, ft));
    // Sunk a little below the footing: a BuildingModule floor slab is 0.5 m thick, the most the operator can
    // step up (human.js autostep), so standing on top of the footing (0.08 m) would shut every door.
    const sit = base - 0.12, fk = frame(cx, cz, yaw, rise, sit);
    fk.bid = buildings.length + 1;
    const r0 = { col: statics.length, live: liveGeos.length };
    const shade = 0.85 + vr() * 0.3;
    inFrame(fk, () => {
      for (const q of P.boxes) {
        // Round parts (bars, pipes, poles, logs, towers) are cylinders; ones lying along x are turned over first.
        const rad = q.h > q.w || q.round === 'y' ? q.w / 2 : q.h / 2, len = q.round === 'x' ? q.w : q.h;
        const g = q.round ? new THREE.CylinderGeometry(rad, rad, len, rad > 1 ? 24 : 10) : new THREE.BoxGeometry(q.w, q.h, q.d);
        const rq = new THREE.Quaternion().setFromEuler(new THREE.Euler(q.pitch, q.yaw, q.round === 'x' ? Math.PI / 2 : 0, 'YXZ'));
        g.applyQuaternion(rq); g.translate(q.x, q.y, q.z);
        (PREFAB_LIST[q.mat] || concreteGeos).push(tinted(g, new THREE.Color(MAT_COL[q.mat] || MAT_COL.concrete).multiplyScalar(shade)));
        addStatic((q.round ? R.ColliderDesc.cylinder(len / 2, rad) : R.ColliderDesc.cuboid(q.w / 2, q.h / 2, q.d / 2)).setTranslation(q.x, q.y, q.z).setRotation(rq), 'building');
      }
      for (const l of P.holds || []) if (l.kind === 'zip') { // the cable itself: seen, not bumped into
        const a = new THREE.Vector3(...l.a), way = new THREE.Vector3(...l.b).sub(a), len = way.length();
        const g = new THREE.CylinderGeometry(0.02, 0.02, len, 5);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().divideScalar(len))); g.translate(...a.addScaledVector(way, 0.5).toArray());
        metalGeos.push(tinted(g, new THREE.Color('#3a3d40')));
      }
      if (P.fittings) prefabFittings(P.power ? P.fittings : { ...P.fittings, live: [] });
      else if (P !== opts.showcase) furnishBuilding(fk, { cache: P.id, boxes: P.boxes, levels: P.levels ||= floorLevels(P.boxes), keep: P.markers, use: /outpost|watch|nest/.test(P.id) ? 'army' : 'home' });
      prefabVineQuads(P);
    });
    for (const l of P.holds || []) { const [a, b] = [l.a, l.b].map(([x, y, z]) => new THREE.Vector3(x, y, z).applyMatrix4(fk.mat)); holds.push({ kind: l.kind, r: l.r, a, b, building: buildings.length, gone: false }); }
    const parts = { cols: statics.slice(r0.col), lads: [], window: [winInst.length, winInst.length], door: [doorInst.length, doorInst.length] };
    const box = obbRect(fk, -w / 2, -d / 2, w / 2, d / 2);
    buildings.push({
      ax: box.x0, bx: box.x1, az: box.z0, bz: box.z1, cx, cz, w, d, hx: w / 2, hz: d / 2, yaw, c: fk.c, s: fk.s,
      h: P.h, hp: Math.min(P.h, 9), y0: sit, front: ft.T, style: 'prefab', prefab: P.id, power: P.power || null, live: P.power && P.fittings?.live.length ? { rows: P.fittings.live, geos: liveGeos.slice(r0.live) } : null, frame: fk, rise, hollow: false,
      i: buildings.length, tint, parts, wrecked: false, canCollapse: true, integrity: 200 + w * d * 2.5,
      markers: P.markers.map((m) => ({ ...m, pos: new THREE.Vector3(cx + m.x * fk.c + m.z * fk.s, sit + m.y, cz - m.x * fk.s + m.z * fk.c) })),
      lamp: P.lamp && new THREE.Vector3(cx + P.lamp.x * fk.c + P.lamp.z * fk.s, sit + P.lamp.y, cz - P.lamp.x * fk.s + P.lamp.z * fk.c), // where a prize lamp hangs (loot.js)
      toWorld: (lx, lz, y = 0) => new THREE.Vector3(cx + lx * fk.c + lz * fk.s, y + sit, cz - lx * fk.s + lz * fk.c),
    });
  }
  const down = city.centres[0];
  const interiors = opts.interiors ?? 0.5, hr = rng(seed + 11);
  let riseEnd = 0;
  for (const spec of city.buildings) {
    if (isReserved(spec.cx, spec.cz, 6)) continue;
    const { cx, cz, w, d, yaw } = spec;
    const tint = spec.style === 'tower' ? new THREE.Color().setHSL(0.55 + r() * 0.08, 0.05 + r() * 0.08, 0.72 + r() * 0.16)
      : spec.style === 'old' ? new THREE.Color().setHSL(0.02 + r() * 0.11, 0.18 + r() * 0.22, 0.7 + r() * 0.16)
        : new THREE.Color().setHSL(0.08 + r() * 0.14, 0.04 + r() * 0.1, 0.74 + r() * 0.2);
    // Rising intro: the city grows outward from downtown.
    const rise = 0.05 + (Math.hypot(cx - down.x, cz - down.z) / H) * 3.2 + r() * 0.4;
    riseEnd = Math.max(riseEnd, rise + 1.7);
    // Interiors: a share of the low and mid-rise buildings are hollow (deterministic per seed and setting).
    spec.hollow = spec.style !== 'tower' && !spec.prefab && w >= 10 && d >= 8.5 && hr() < interiors;
    if (spec.prefab && PREFABS.has(spec.prefab)) { buildPrefab(spec, PREFABS.get(spec.prefab), tint, rise); continue; }
    const kit = spec.style !== 'tower' && kr() < KIT_SHARE ? kitFit(w, d) : null;
    if (kit) {
      const [sx, sy, sz] = kitSize(kit.n), kw = sx * kit.s, kd = sz * kit.s;
      const fl0 = frame(cx, cz, yaw), lx = (kr() - 0.5) * Math.max(0, w - kw - 1), lz = -d / 2 + kd / 2 + 0.6;
      const kx = cx + lx * fl0.c + lz * fl0.s, kz = cz - lx * fl0.s + lz * fl0.c;
      const ft = footing(kx, kz, yaw - Math.PI / 2, kd, kw), base = ft.base;
      if (ft.plinth) inFrame(frame(kx, kz, yaw - Math.PI / 2, rise, base), () => buildFooting(kd, kw, ft));
      const fk = frame(kx, kz, yaw, rise, base);
      fk.bid = buildings.length + 1;
      const r0 = { col: statics.length, lad: ladders.length };
      inFrame(fk, () => { kitPiece(kit.n, kit.s, 0, 0, 0); });
      const parts = { cols: statics.slice(r0.col), lads: [], window: [winInst.length, winInst.length], door: [doorInst.length, doorInst.length] };
      inFrame(frame(kx, kz, yaw, rise, base), () => kitYard(fk, base, -w / 2 - lx + 0.3, w / 2 - lx - 0.3, kd / 2 + 0.4, d / 2 - lz - 0.2));
      const fn = frame(kx, kz, yaw, rise, base), box = obbRect(fn, -kw / 2, -kd / 2, kw / 2, kd / 2), kh = sy * kit.s;
      buildings.push({
        ax: box.x0, bx: box.x1, az: box.z0, bz: box.z1, cx: kx, cz: kz, w: kw, d: kd, hx: kw / 2, hz: kd / 2, yaw, c: fn.c, s: fn.s,
        h: kh, hp: kh * 0.6, y0: base, front: ft.T, style: spec.style, kit: kit.n, frame: fn, rise, hollow: false,
        i: buildings.length, tint, parts, wrecked: false, canCollapse: true, integrity: 150 + kw * kd * 2,
        toWorld: (x, z, y = 0) => new THREE.Vector3(kx + x * fn.c + z * fn.s, y + base, kz - x * fn.s + z * fn.c),
      });
      continue;
    }
    const fl = FACADES[spec.style] || FACADES.mid;
    FV = fl[Math.floor(vr() * fl.length)]; WEAR = 0.2 + vr() * 0.8;
    // Footing on the hills: the ground floor sits at the highest ground under the footprint; a stone
    // plinth fills in below it, and where the street falls away a terrace with steps leads up to it.
    const ft = footing(cx, cz, yaw - Math.PI / 2, d, w);
    const base = ft.base;
    if (ft.plinth) inFrame(frame(cx, cz, yaw - Math.PI / 2, rise, base), () => buildFooting(d, w, ft));
    const fb = frame(cx, cz, yaw - Math.PI / 2, rise, base), fn = frame(cx, cz, yaw, rise, base);
    fb.bid = buildings.length + 1; // shader id for the collapse state
    const r0 = { col: statics.length, lad: ladders.length, win: winInst.length, door: doorInst.length };
    let bd;
    inFrame(fb, () => {
      const n0 = interiorSpots.length;
      bd = makeBuilding(-d / 2, -w / 2, d / 2, w / 2, spec.h, -1, tint, spec);
      if (bd.interior) furnishBuilding(fb, { boxes: bd.interior.solids, levels: bd.interior.levels, keep: interiorSpots.slice(n0).map((p) => ({ x: p.x, y: p.y, z: p.z, r: 1.1 })), use: spec.style === 'old' ? 'home' : 'work' });
    });
    const parts = { cols: statics.slice(r0.col), lads: ladders.slice(r0.lad), window: [r0.win, winInst.length], door: [r0.door, doorInst.length] };
    const box = obbRect(fn, -w / 2, -d / 2, w / 2, d / 2);
    buildings.push({
      ax: box.x0, bx: box.x1, az: box.z0, bz: box.z1, cx, cz, w, d, hx: w / 2, hz: d / 2, yaw, c: fn.c, s: fn.s,
      h: bd.h, hp: bd.hp, y0: base, front: ft.T, style: spec.style, frame: fn, rise, hollow: spec.hollow, interior: bd.interior,
      // Destruction: structural integrity (towers only lose facade chunks), the parts a collapse removes.
      i: buildings.length, tint, parts, wrecked: false, canCollapse: spec.style !== 'tower',
      integrity: 250 + w * d * Math.min(bd.hp, 12) * 0.35,
      // Building-local (x along the frontage, -z toward the street) -> world.
      toWorld: (lx, lz, y = 0) => new THREE.Vector3(cx + lx * fn.c + lz * fn.s, y + base, cz - lx * fn.s + lz * fn.c),
    });
  }
  for (const lot of city.lots) if (!isReserved(lot.x, lot.z, 6)) lotProps.push(lot);
  // Flooded hollow interiors: hollow buildings that stand low or by the water take the canal in on the ground floor
  // (0.9 m: wading; machines wade too, which the Loom's Arc-Surge likes).
  {
    const bagMat = new THREE.MeshStandardMaterial({ map: PT.crate, color: '#8a7a5c', roughness: 1 });
    const fr = rng(seed + 131), murk = new THREE.MeshStandardMaterial({ color: '#25372f', roughness: 0.4, metalness: 0.1, transparent: true, opacity: 0.84, depthWrite: false });
    for (const b of buildings) {
      if (!b.hollow || floodRooms.length >= 4) continue;
      let wet = b.y0 - FLOOD_Y < 1.2;
      for (let k = 0; k < 8 && !wet; k++) { const a = (k / 8) * Math.PI * 2, R = Math.max(b.hx, b.hz) + 6; if (waterLevelAt(b.cx + Math.cos(a) * R, b.cz + Math.sin(a) * R) > -Infinity) wet = true; }
      if (!wet || fr() > 0.6) continue;
      const f = { b, cx: b.cx, cz: b.cz, c: b.c, s: b.s, hx: b.hx - 0.25, hz: b.hz - 0.25, y: b.y0 + 0.9 };
      floodRooms.push(f);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(f.hx * 2, f.hz * 2), murk);
      m.rotation.order = 'YXZ'; m.rotation.set(-Math.PI / 2, b.yaw, 0);
      m.position.copy(b.toWorld(0, 0, 0.9)); m.renderOrder = 2;
      root.add(m); f.mesh = m;
      // Sandbag course just inside the walls (1 m): it holds the water at the doorways. Vaultable.
      const bags = [], th = 0.4, hh = 1.0, q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw);
      for (const [lx, lz, sx, sz] of [[0, -f.hz + th / 2, f.hx * 2, th], [0, f.hz - th / 2, f.hx * 2, th], [-f.hx + th / 2, 0, th, f.hz * 2 - 2 * th], [f.hx - th / 2, 0, th, f.hz * 2 - 2 * th]]) {
        const c = b.toWorld(lx, lz, hh / 2), g = new THREE.BoxGeometry(sx, hh, sz);
        g.applyQuaternion(q); g.translate(c.x, c.y, c.z); bags.push(g.toNonIndexed());
        addStatic(R.ColliderDesc.cuboid(sx / 2, hh / 2, sz / 2).setTranslation(c.x, c.y, c.z).setRotation(q), 'building');
      }
      const sb = new THREE.Mesh(mergeGeometries(bags), bagMat); sb.receiveShadow = true; root.add(sb); f.bags = sb;
    }
  }
  const lotPt = (lot, u, v) => ({ x: lot.x + u * Math.cos(lot.yaw) + v * Math.sin(lot.yaw), z: lot.z - u * Math.sin(lot.yaw) + v * Math.cos(lot.yaw) });

  // Collapsed buildings leaning across streets at 30/45/60 degrees.
  const leanAngles = [30, 45, 60];
  const nLean = Math.max(2, Math.round(buildings.length * 0.035));
  for (let k = 0; k < (buildings.length ? nLean : 0); k++) {
    const b = buildings[Math.floor(r() * buildings.length)];
    if (b.style === 'tower' || b.kit || b.prefab) continue;
    const angle = leanAngles[Math.floor(r() * 3)] * DEG;
    const len = 18 + r() * 18, wid = Math.min(b.w - 1, 6 + r() * 4), thick = 5;
    const lx = (r() - 0.5) * (b.w - wid), lz0 = -b.hz - 1;
    // Tip the slab over the street (toward local -z), pivoting on its base edge.
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-angle, 0, 0));
    const ly = Math.cos(angle) * len / 2, lz = lz0 - Math.sin(angle) * len / 2;
    inFrame({ ...b.frame, rise: b.rise }, () => {
      const g = new THREE.BoxGeometry(wid, len, thick);
      g.applyQuaternion(q); g.translate(lx, ly, lz);
      FV = 0; WEAR = 1;
      cityGeos.push(facadeAttrs(projUV(tinted(g, new THREE.Color().setHSL(0.08, 0.06, 0.62)), 8)));
      rotBox(wid, len, thick, lx, ly, lz, q, 'building');
    });
    const rb = b.toWorld(lx, lz0 - 3);
    rubbleAt(rb.x, rb.z, 5);
  }

  // ---------- generic clutter helpers ----------
  const streetPoint = (tries = 30) => {
    for (let i = 0; i < tries; i++) {
      const x = CITY.x0 + r() * (CITY.x1 - CITY.x0), z = CITY.z0 + r() * (CITY.z1 - CITY.z0);
      if (!inCityBlock(x, z) && !isReserved(x, z)) return new THREE.Vector3(x, 0, z);
    }
    return null;
  };
  const parkPoint = (tries = 30, avoidPath = true) => {
    if (!PARK) return null;
    for (let i = 0; i < tries; i++) {
      const x = 20 + r() * (H - 30), z = -H + 10 + r() * (2 * H - 20);
      if (pondD(x, z) < 1.18 || (avoidPath && onPath(x, z)) || Math.abs(x - RUNWAY.x) < RUNWAY.half + 4 || isReserved(x, z)) continue;
      return new THREE.Vector3(x, heightAt(x, z), z);
    }
    return null;
  };

  // Rubble heaps: piles of slabs, also act as small ramps.
  function rubbleAt(x, z, rad) {
    const n = 8 + Math.floor(r() * 10);
    for (let i = 0; i < n; i++) {
      const s = 0.4 + r() * 1.4;
      const g = new THREE.BoxGeometry(s * (1 + r()), s * 0.5, s);
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r() * 0.6, r() * 3, r() * 0.6)));
      const a = r() * Math.PI * 2, d = r() * rad;
      g.translate(x + Math.cos(a) * d, heightAt(x, z) + s * 0.2 * (1 - d / rad) + 0.1, z + Math.sin(a) * d);
      concreteGeos.push(tinted(g, new THREE.Color().setHSL(0.08, 0.05, 0.35 + r() * 0.2)));
    }
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r() * 3, 0.18));
    rotBox(rad * 1.4, 1.2, rad * 1.2, x, heightAt(x, z) - 0.2, z, q, 'rubble');
  }
  const areaK = (S / 800) ** 2;
  for (let i = 0; i < Math.round(22 * areaK); i++) { const p = streetPoint(); if (p) rubbleAt(p.x, p.z, 2 + r() * 3); }

  // Ramps everywhere (streets, and the park and runway in the old park layout).
  const rampMat = [];
  function ramp(x, z, yaw, len = 8, wid = 4, ang = 16) {
    const y0 = heightAt(x, z);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(ang * DEG, yaw, 0, 'YXZ'));
    const g = new THREE.BoxGeometry(wid, 0.3, len); g.applyQuaternion(q);
    const cy = y0 + Math.sin(ang * DEG) * len / 2 - 0.1;
    g.translate(x, cy, z);
    rampMat.push(tinted(g, new THREE.Color(r() < 0.5 ? '#6a5a42' : '#55595e')));
    rotBox(wid, 0.3, len, x, cy, z, q, 'ramp');
    // Support under the high end.
    const hi = new THREE.Vector3(0, 0, -len / 2).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    const sh = Math.sin(ang * DEG) * len;
    const sup = new THREE.BoxGeometry(wid, sh, 0.4); sup.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw)); sup.translate(x + hi.x, y0 + sh / 2, z + hi.z);
    rampMat.push(tinted(sup, new THREE.Color('#3d3f42')));
  }
  const alongRoad = (p) => Math.PI / 2 - city.roadDir(p.x, p.z) + (r() < 0.5 ? Math.PI : 0); // yaw whose local +z runs along the street
  for (let i = 0; i < (GRID ? 0 : Math.round(14 * areaK)); i++) { const p = streetPoint(); if (p) ramp(p.x, p.z, alongRoad(p), 7 + r() * 5, 4, 12 + r() * 12); }
  for (let i = 0; i < Math.round(10 * areaK); i++) { const p = parkPoint(); if (p) ramp(p.x, p.z, r() * Math.PI * 2, 6 + r() * 6, 3.5, 14 + r() * 14); }
  for (let i = 0; i < (PARK ? 4 : 0); i++) ramp(RUNWAY.x, mix(RUNWAY.z0 + 60, RUNWAY.z1 - 60, i / 3), Math.PI, 10, 6, 18);

  // Skybridges: walkways between the podium roofs of neighbours across a street (sloped when the roofs
  // differ, up to ~13 deg), with railings. They make a second, elevated street level over the hills.
  {
    const exitT = (b, ox, oz, dx, dz) => { // distance along the ray from inside b's footprint to its wall
      const lx = b.c * (ox - b.cx) - b.s * (oz - b.cz), lz = b.s * (ox - b.cx) + b.c * (oz - b.cz);
      const ldx = b.c * dx - b.s * dz, ldz = b.s * dx + b.c * dz;
      const tx = ldx ? (Math.sign(ldx) * b.hx - lx) / ldx : Infinity, tz = ldz ? (Math.sign(ldz) * b.hz - lz) / ldz : Infinity;
      return Math.min(tx, tz);
    };
    const want = Math.round(8 * areaK), used = new Set();
    let made = 0;
    const cand = buildings.filter((b) => !b.hollow && !b.prefab && b.hp >= 8 && !isReserved(b.cx, b.cz, 10));
    for (let tries = 0; tries < want * 30 && made < want && cand.length > 1; tries++) {
      const A = cand[Math.floor(r() * cand.length)];
      if (used.has(A.i)) continue;
      let best = null, bd2 = Infinity;
      for (const B of cand) {
        if (B === A || used.has(B.i)) continue;
        const dd = Math.hypot(B.cx - A.cx, B.cz - A.cz);
        if (dd < bd2 && dd > 12) { bd2 = dd; best = B; }
      }
      if (!best || bd2 > 46) continue;
      const B = best, dx = (B.cx - A.cx) / bd2, dz = (B.cz - A.cz) / bd2;
      const ta = exitT(A, A.cx, A.cz, dx, dz), tb = exitT(B, B.cx, B.cz, -dx, -dz);
      const gap = bd2 - ta - tb;
      if (!(gap > 6 && gap < 30)) continue;
      const pa = { x: A.cx + dx * (ta - 0.6), z: A.cz + dz * (ta - 0.6) }, pb = { x: B.cx - dx * (tb - 0.6), z: B.cz - dz * (tb - 0.6) };
      const ya = A.y0 + A.hp, yb = B.y0 + B.hp, run = gap + 1.2;
      if (Math.abs(yb - ya) / run > 0.23) continue;
      // Must cross open ground (a street), not clip a third building.
      let clear = true;
      for (let k = 1; k < 8 && clear; k++) {
        const t = k / 8, x = mix(pa.x, pb.x, t), z = mix(pa.z, pb.z, t);
        if (buildings.some((o) => o !== A && o !== B && Math.abs(o.c * (x - o.cx) - o.s * (z - o.cz)) < o.hx + 1.5 && Math.abs(o.s * (x - o.cx) + o.c * (z - o.cz)) < o.hz + 1.5 && o.y0 + o.h > Math.min(ya, yb) - 1)) clear = false;
      }
      if (!clear) continue;
      used.add(A.i); used.add(B.i); made++;
      const yaw = Math.atan2(-(pb.z - pa.z), pb.x - pa.x), mx = (pa.x + pb.x) / 2, mz = (pa.z + pb.z) / 2;
      inFrame(frame(mx, mz, yaw), () => {
        const tilt = Math.atan2(yb - ya, run), L = Math.hypot(run, yb - ya), ym = (ya + yb) / 2, W = 2.6;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt);
        const deck = new THREE.BoxGeometry(L, 0.3, W); deck.applyQuaternion(q); deck.translate(0, ym - 0.15, 0);
        concreteGeos.push(tinted(deck, new THREE.Color('#77797a')));
        rotBox(L, 0.3, W, 0, ym - 0.15, 0, q, 'bridge');
        for (const side of [-1, 1]) {
          const rg = new THREE.PlaneGeometry(L, 1.05); rg.applyQuaternion(q); rg.translate(0, ym + 0.52, side * W / 2);
          const uv = rg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * L, uv.getY(i));
          railGeos.push(tinted(rg, WHITE));
          rotBox(L, 1.05, 0.08, 0, ym + 0.52, side * W / 2, q, 'bridge');
        }
        // A steel truss under the span.
        const tr = new THREE.BoxGeometry(L, 0.5, 0.18);
        for (const side of [-1, 1]) { const g = tr.clone(); g.applyQuaternion(q); g.translate(0, ym - 0.55, side * (W / 2 - 0.2)); metalGeos.push(tinted(g, METAL)); }
      });
    }
  }

  // Overpasses: elevated decks along straight stretches of the arterials, ramps at both ends.
  const overpasses = [];
  const nBridges = Math.max(2, Math.round(3 * Math.sqrt(areaK)));
  let bridgesMade = 0;
  for (const art of [...city.arterials].sort((a, b) => b.straight - a.straight)) {
    if (bridgesMade >= nBridges) break;
    const P = art.pts, hgt = 8.5, wid = 9, rl = hgt / Math.sin(14 * DEG), rx = Math.cos(14 * DEG) * rl;
    const len = 80 + r() * 50, span = Math.ceil(len + 2 * rx + 6);
    for (let i = 20; i + span < P.length - 20; i += 7) {
      const A = P[i], B = P[i + span];
      const a = Math.atan2(B.z - A.z, B.x - A.x);
      let ok = Math.hypot(B.x - A.x, B.z - A.z) > span * 0.97;
      for (let k = i; ok && k <= i + span; k += 3) {
        const p = P[k];
        ok = inCity(p.x, p.z) && !isReserved(p.x, p.z, 8) && Math.abs(Math.atan2(Math.sin(p.a - a), Math.cos(p.a - a))) < 0.08 && city.isStreet(p.x, p.z);
      }
      if (!ok) continue;
      // Local frame: +x runs along the road from A, z across it. On the hills the deck stays level at
      // 8.5 m over the highest ground it crosses, so across a dip it becomes a viaduct on tall piers.
      const F = frame(A.x, A.z, -a);
      const gl = (x, l = 0) => heightAt(F.x + x * F.c + l * F.s, F.z - x * F.s + l * F.c);
      const free = (x, l) => { const wx = F.x + x * F.c + l * F.s, wz = F.z - x * F.s + l * F.c; return inCity(wx, wz) && city.isStreet(wx, wz) && !city.occupied(wx, wz) && deckAt(wx, wz) === null && !isReserved(wx, wz, 4); };
      const x0 = rx + 3;
      let top = -Infinity;
      for (let x = x0; x <= x0 + len; x += 4) top = Math.max(top, gl(x));
      const hd = top + hgt, ends = [gl(x0 - rx), gl(x0 + len + rx)];
      if (ends.some((g) => Math.atan2(hd - g, rx) > 20 * DEG)) continue;
      // Ramps that start where a machine can drive onto them: open street the whole width under the
      // ramp and a few metres past its foot, the foot flat across the road (no kerb or terrace step to
      // climb first), and no ground rising up into the ramp on its way up.
      let rampOK = true;
      for (const end of [0, 1]) {
        const dir = end ? 1 : -1, xf = end ? x0 + len + rx : x0 - rx, g = ends[end];
        for (let u = -2; u <= rx + 8 && rampOK; u += 2) {
          const x = xf - dir * rx + dir * u; // from the deck end (u = 0 at the ramp top... foot at u = rx) out past the foot
          for (const l of [-wid / 2 + 0.5, 0, wid / 2 - 0.5]) {
            if (!free(x, l)) { rampOK = false; break; }
            const surf = u >= rx ? g : g + (hd - g) * (1 - u / rx);
            if (u >= rx - 6 && Math.abs(gl(x, l) - g) > 0.25) { rampOK = false; break; } // the foot and its run-up are flat
            if (gl(x, l) > surf - 0.3 && u < rx - 6) { rampOK = false; break; }
          }
        }
      }
      if (!rampOK) continue;
      inFrame(F, () => {
        const deck = new THREE.BoxGeometry(len, 0.8, wid); deck.translate(x0 + len / 2, hd, 0);
        concreteGeos.push(tinted(deck, new THREE.Color('#6d6f70')));
        addStatic(R.ColliderDesc.cuboid(len / 2, 0.4, wid / 2).setTranslation(x0 + len / 2, hd, 0), 'bridge');
        for (const side of [-1, 1]) { const rail = new THREE.BoxGeometry(len, 0.9, 0.3); rail.translate(x0 + len / 2, hd + 0.85, side * (wid / 2 - 0.15)); concreteGeos.push(tinted(rail, new THREE.Color('#7a7c7d'))); addStatic(R.ColliderDesc.cuboid(len / 2, 0.45, 0.15).setTranslation(x0 + len / 2, hd + 0.85, side * (wid / 2 - 0.15)), 'bridge'); }
        for (let px = x0 + 12; px < x0 + len - 6; px += 22) {
          const g0 = gl(px) - 1, ph = hd - g0;
          const pil = new THREE.CylinderGeometry(0.9, 1.1 + ph * 0.012, ph, 10); pil.translate(px, g0 + ph / 2, 0); concreteGeos.push(tinted(pil, new THREE.Color('#5f6162')));
          addStatic(R.ColliderDesc.cylinder(ph / 2, 1).setTranslation(px, g0 + ph / 2, 0), 'bridge');
        }
        for (const end of [0, 1]) {
          // The ramp's top face runs from the ground at its foot to the deck's top face, and its slab
          // carries on a metre into the ground past the foot, so the road meets it with no lip.
          const dir = end ? 1 : -1, g = ends[end], dh = hd + 0.4 - g, BURY = 1;
          const ang = Math.atan2(dh, rx), rl2 = Math.hypot(dh, rx) * (1 + BURY / rx);
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -dir * ang));
          const xt = end ? x0 + len : x0, xf = xt + dir * rx * (1 + BURY / rx), yf = g - dh * (BURY / rx);
          const ex = (xt + xf) / 2 - dir * Math.sin(ang) * 0.4, ey = (hd + 0.4 + yf) / 2 - Math.cos(ang) * 0.4;
          const rg = new THREE.BoxGeometry(rl2, 0.8, wid); rg.applyQuaternion(q); rg.translate(ex, ey, 0);
          concreteGeos.push(tinted(rg, new THREE.Color('#6d6f70')));
          rotBox(rl2, 0.8, wid, ex, ey, 0, q, 'bridge');
        }
      });
      // For the walkers' deck graph (src/ai/decks.js): the deck as a floor, each ramp as a flight from
      // its foot up to the deck's edge, in the overpass's own frame (x along the road).
      const W = wardFrame(A.x, A.z, -a), y = hd + 0.4;
      overpasses.push({
        F: W, y, len, wid,
        a: { x: W.toWorld(x0, 0)[0], z: W.toWorld(x0, 0)[1] }, b: { x: W.toWorld(x0 + len, 0)[0], z: W.toWorld(x0 + len, 0)[1] },
        feet: [W.toWorld(x0 - rx, 0), W.toWorld(x0 + len + rx, 0)],
        S: { kind: 'bridge', parts: [
          { t: 'slab', x0, z0: -wid / 2 + 0.3, x1: x0 + len, z1: wid / 2 - 0.3, y },
          { t: 'flight', x0: x0 - rx, z0: 0, x1: x0, z1: 0, y0: ends[0], y1: y, w: wid },
          { t: 'flight', x0: x0 + len + rx, z0: 0, x1: x0 + len, z1: 0, y0: ends[1], y1: y, w: wid },
        ] },
      });
      bridgesMade++;
      break;
    }
  }

  // Wrecked cars (some burn at night).
  const cars = [];
  const CAR_MODELS = ['pickup', 'carBurnt', 'sports', 'carBurnt', 'pickupArmored'];
  const sr = rng(seed + 67); // car models and street litter: a stream of their own, so the layout never moves
  const CAR_PAINT = ['#6b2b26', '#2f4a5e', '#7b7a6e', '#3e4b36', '#9a8b6a', '#222'];
  // A dead family car (street model) turning about the point (x, y, z), 0.75 m above its wheels.
  function wreckCar(x, y, z, q) {
    const k = sr(), name = CAR_NAMES[k < 0.3 ? 0 : k < 0.58 ? 1 : k < 0.84 ? 2 : k < 0.93 ? 3 : 4];
    const paint = new THREE.Color(CAR_PAINT[Math.floor(sr() * CAR_PAINT.length)]).multiplyScalar(0.7 + sr() * 0.3);
    const g = streetGeo(name, { paint, r: wear });
    g.translate(0, -0.75, 0); g.applyQuaternion(q); g.translate(x, y, z);
    streetGeos.push(g);
  }
  for (let i = 0; i < Math.round(45 * areaK); i++) {
    const p = PARK && i % 5 === 4 ? parkPoint() : streetPoint();
    if (!p) continue;
    const yaw = r() < 0.7 ? (i % 5 === 4 ? Math.round(r() * 2) * Math.PI / 2 : alongRoad(p)) + (r() - 0.5) * 0.4 : r() * Math.PI * 2;
    const roll = r() < 0.15 ? Math.PI / 2 : r() < 0.08 ? Math.PI : 0;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, roll, 'YXZ'));
    const tone = (r() + r()) / 2;
    const y = heightAt(p.x, p.z) + (roll === Math.PI / 2 ? 0.95 : 0.75);
    if (i % 2) wreckCar(p.x, y, p.z, q); // family cars among the pickups, sports cars and burnt-out shells
    else {
      const n = CAR_MODELS[(i / 2) % CAR_MODELS.length], [mw, mh] = modelSize(n), up = roll === Math.PI / 2 ? mw / 2 : mh / 2;
      // Turned about its middle: on its wheels, its side or its roof.
      const lx = -Math.sin(roll) * mh / 2, ly = Math.cos(roll) * mh / 2;
      models.push({ n, x: p.x - lx * Math.cos(yaw), y: heightAt(p.x, p.z) + up - ly, z: p.z + lx * Math.sin(yaw), yaw, roll, tint: 0.55 + tone * 0.5 });
    }
    rotBox(1.9, 1.5, 4.3, p.x, y + 0.3, p.z, q, 'car');
    cars.push({ pos: new THREE.Vector3(p.x, y + 0.8, p.z), x: p.x, z: p.z, yaw });
  }

  // ---------- overgrowth dressing: derelict trains, power lines, puddles (src/world/overgrowth.js) ----------
  const overgrowth = buildOvergrowth({ root, r: rng(seed + 41), H, heightAt, city, inCity, isReserved, reserved, addStatic, R, blocks, obbRect, frame, highCover: [], PT, areaK, veg, siding: PARK });
  interiorSpots.push(...overgrowth.interiorSpots);

  // ---------- barricades and street dressing (war-torn downtown) ----------
  // Sandbag walls, Czech hedgehogs, jersey barriers, shipping containers, rubble piles and traffic
  // lights. All are static, block the nav grid and register as AI cover (containers as high cover,
  // the rest low cover).
  const lowCover = [], highCover = [...overgrowth.cover];
  const SAND = new THREE.Color('#a8956a'), JERSEY = new THREE.Color('#9d9b94'), RUST = ['#7a3b2a', '#2f5466', '#5d6b3a', '#8a6a2a', '#5a5a5e', '#6b2f2f'];
  // A static box placed in the world with a yaw: geometry, collider and nav block.
  function wbox(w, h, d, x, y, z, yaw, list, col, type = 'barricade', nav = true) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const g = new THREE.BoxGeometry(w, h, d); projUV(g, 2); g.userData.uvDone = true; g.applyQuaternion(q); g.translate(x, y, z);
    list.push(tinted(g, col));
    addStatic(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z).setRotation(q), type);
    if (nav) blocks.push(obbRect(frame(x, z, yaw), -w / 2, -d / 2, w / 2, d / 2));
  }
  // Sandbag wall along the local x axis of `yaw`, bowed toward local +z by `arc` (low cover).
  function sandbags(x, z, yaw, len = 4 + r() * 4, arc = r() * 1.2) {
    const n = Math.max(3, Math.round(len / 0.7)), y0 = heightAt(x, z), c = Math.cos(yaw), sn = Math.sin(yaw), A = arc * len * 0.5;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1) - 0.5, lx = t * len, lz = A * (0.25 - t * t);
      const bx = x + lx * c + lz * sn, bz = z - lx * sn + lz * c, by = yaw + Math.atan(arc * t * 2);
      for (let k = 0; k < 3; k++) {
        const g = new THREE.BoxGeometry(0.72, 0.3, 0.42);
        const ps = g.attributes.position; for (let v = 0; v < ps.count; v++) ps.setY(v, ps.getY(v) * (1 - 0.25 * Math.abs(ps.getX(v)) / 0.36));
        g.rotateY(by + (k % 2) * 0.08); g.translate(bx, y0 + 0.15 + k * 0.28, bz);
        concreteGeos.push(tinted(g, SAND.clone().multiplyScalar(0.85 + r() * 0.25)));
      }
      lowCover.push({ x: bx, z: bz, r: 0.45, low: true });
    }
    const L = len + 0.4, mz = A * 0.12;
    const cq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    addStatic(R.ColliderDesc.cuboid(L / 2, 0.45, 0.35 + A * 0.13).setTranslation(x + mz * sn, y0 + 0.45, z + mz * c).setRotation(cq), 'barricade');
    blocks.push(obbRect(frame(x, z, yaw), -L / 2, -0.5, L / 2, A * 0.25 + 0.5));
  }
  // Czech hedgehog: three crossed steel beams.
  function hedgehog(x, z) {
    const y0 = heightAt(x, z), yaw = r() * Math.PI;
    for (const [rx, rz] of [[0.62, 0], [-0.62, 0], [0, 0.62]]) {
      const g = new THREE.BoxGeometry(0.16, 1.9, 0.16); g.rotateZ(rx * 1.2); g.rotateX(rz * 1.2); g.rotateY(yaw + (rz ? Math.PI / 4 : 0)); g.translate(x, y0 + 0.62, z);
      metalGeos.push(tinted(g, new THREE.Color('#4a4644')));
    }
    addStatic(R.ColliderDesc.cuboid(0.7, 0.62, 0.7).setTranslation(x, y0 + 0.62, z), 'barricade');
    blocks.push(obbRect(frame(x, z, 0), -0.8, -0.8, 0.8, 0.8));
  }
  function jersey(x, z, yaw) {
    const y0 = heightAt(x, z);
    models.push({ n: 'barrierLow', x, y: y0, z, yaw, s: [3 / 2.4, 1, 1] });
    addStatic(R.ColliderDesc.cuboid(1.5, 0.425, 0.31).setTranslation(x, y0 + 0.425, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }), 'barricade');
    blocks.push(obbRect(frame(x, z, yaw), -1.6, -0.45, 1.6, 0.45));
    lowCover.push({ x, z, r: 0.9, low: true });
  }
  // Shipping container (sometimes stacked or tipped on its side).
  function container(x, z, yaw, stack = 1) {
    const y0 = heightAt(x, z);
    for (let k = 0; k < stack; k++) {
      const yk = yaw + (k ? (r() - 0.5) * 0.3 : 0);
      models.push({ n: r() < 0.55 ? 'containerA' : 'containerB', x, y: y0 + k * 2.6, z, yaw: yk, tint: 0.7 + r() * 0.5 });
      addStatic(R.ColliderDesc.cuboid(1.22, 1.3, 3.03).setTranslation(x, y0 + 1.3 + k * 2.6, z).setRotation({ x: 0, y: Math.sin(yk / 2), z: 0, w: Math.cos(yk / 2) }), 'container');
      if (!k) blocks.push(obbRect(frame(x, z, yk), -1.22, -3.03, 1.22, 3.03));
    }
    highCover.push({ cx: x, cz: z, hx: 1.22, hz: 3.03, c: Math.cos(yaw), s: Math.sin(yaw) });
  }
  // Flooded underpasses: retaining walls with a parapet, the deck over the middle, lintels at the mouths.
  const TUN_WALL = new THREE.Color('#8e8a80'), TUN_DECK = new THREE.Color('#77746c');
  for (const T of TUNNELS) {
    const yaw = Math.atan2(-T.uz, T.ux), half = TUN.L / 2, HW = TUN.HW;
    const W = (t, l) => [T.cx + T.ux * t + T.px * l, T.cz + T.uz * t + T.pz * l];
    for (let t = -half + 2; t < half - 1; t += 4) {
      const tm = t + 2, [x0, z0] = W(tm, 0), floor = heightAt(x0, z0);
      for (const side of [-1, 1]) {
        const [x, z] = W(tm, side * (HW + 0.35)), top = heightAt0(x, z) + 0.9, hgt = top - floor + 0.6;
        if (hgt < 1.2) continue;
        wbox(4.05, hgt, 0.7, x, floor - 0.6 + hgt / 2, z, yaw, concreteGeos, TUN_WALL, 'static', true);
      }
    }
    const [dx, dz] = W(0, 0);
    // Deck: the street over the top (no nav block: it is walkable).
    wbox(T.cover * 2 + 0.4, 0.6, HW * 2 + 1.4, dx, T.deckY - 0.3, dz, yaw, concreteGeos, TUN_DECK, 'static', false);
    for (const s of [-1, 1]) { const [x, z] = W(s * T.cover, 0); wbox(0.6, 1.1, HW * 2 + 1.4, x, T.deckY - 0.85, z, yaw, concreteGeos, TUN_WALL, 'static', false); }
  }

  // Checkpoints: barricade clusters on the arterials (and the odd street corner).
  function placeCheck(p, art) {
    const nx = -Math.sin(p.a), nz = Math.cos(p.a), tx = Math.cos(p.a), tz = Math.sin(p.a);
    const across = -p.a - Math.PI / 2; // yaw whose local x runs across the road (local z along it)
    const hw = art.w / 2 - 1.5, kind = r();
    if (kind < 0.4) {
      // Staggered jersey barriers (a chicane) with sandbag nests at the ends.
      for (const [o, t] of [[-hw * 0.45, -3], [hw * 0.45, 3]]) jersey(p.x + nx * o + tx * t, p.z + nz * o + tz * t, across);
      sandbags(p.x + nx * hw * 0.7 + tx * 7, p.z + nz * hw * 0.7 + tz * 7, across, 4);
    } else if (kind < 0.7) {
      // Hedgehog line across the road with a gap.
      const gap = (r() - 0.5) * hw;
      for (let o = -hw; o <= hw; o += 2.2) if (Math.abs(o - gap) > 2) hedgehog(p.x + nx * o + (r() - 0.5) * 0.6, p.z + nz * o + (r() - 0.5) * 0.6);
      sandbags(p.x + nx * gap + tx * 5, p.z + nz * gap + tz * 5, across, 3.5, 1.4);
    } else {
      // Container roadblock: two boxes leaving a lane, sandbags behind.
      // (container's long side = local z; across + PI/2 puts it across the road)
      container(p.x + nx * (hw - 3), p.z + nz * (hw - 3), across + Math.PI / 2, r() < 0.3 ? 2 : 1);
      container(p.x - nx * (hw - 3.5) + tx * 4, p.z - nz * (hw - 3.5) + tz * 4, across + Math.PI / 2 + (r() - 0.5) * 0.4, 1);
      sandbags(p.x + tx * 9, p.z + tz * 9, across, 5, 0.8);
    }
  }  // Angled wards: the districts snap their own at junctions; the seams get a few, and the ring road a
  // pair either side of each gate, 36-50 m off it (clear of the gate's reserve and of the causeway's top).
  const nCheck = GRID && !ANGLED ? 0 : ANGLED ? Math.round(4 * areaK) : Math.round(9 * areaK); // grid wards snap their checkpoints to junctions (below)
  const checkArts = ANGLED ? city.arterials.filter((q) => q.seam) : city.arterials;
  const nearInsertion = (p) => Math.hypot(p.x - (insertion?.pos?.x ?? 1e9), p.z - (insertion?.pos?.z ?? 1e9)) < 40;
  const checkSpots = [];
  if (ANGLED) for (const g of cityOpts.gates) for (const art of checkArts.filter((q) => q.w >= RING)) {
    const near = art.pts.filter((p) => { const d = Math.hypot(p.x - g.x, p.z - g.z); return d > 36 && d < 50; });
    for (const side of [-1, 1]) {
      const p = near.find((q) => ((q.x - g.x) * Math.cos(q.a) + (q.z - g.z) * Math.sin(q.a)) * side > 0);
      if (p && !isReserved(p.x, p.z, 12) && !nearInsertion(p) && !checkSpots.some((c) => Math.hypot(c.p.x - p.x, c.p.z - p.z) < 30)) checkSpots.push({ p, art });
    }
  }
  for (let k = 0, made = 0; k < nCheck * 6 && made < nCheck; k++) {
    const art = checkArts[Math.floor(r() * checkArts.length)];
    if (!art) break;
    const p = art.pts[Math.floor(r() * art.pts.length)];
    if (!inCity(p.x, p.z) || isReserved(p.x, p.z, 12) || nearInsertion(p)) continue;
    if (ANGLED && (deckAt(p.x, p.z) !== null || heightAt(p.x, p.z) < -0.5 || checkSpots.some((c) => Math.hypot(c.p.x - p.x, c.p.z - p.z) < 60))) continue; // not on an underpass
    made++;
    if (ANGLED) checkSpots.push({ p, art }); else placeCheck(p, art); // organic: placed as picked (same stream as before)
  }
  for (const { p, art } of checkSpots) placeCheck(p, art);

  // Loose containers in yards and plazas, and sandbag nests on street corners.
  for (const lot of lotProps) if (!GRID && r() < 0.6) { const q = lotPt(lot, (r() - 0.5) * lot.w * 0.4, (r() - 0.5) * lot.d * 0.4); container(q.x, q.z, lot.yaw + (r() < 0.5 ? Math.PI / 2 : 0) + (r() - 0.5) * 0.3, r() < 0.25 ? 2 : 1); }
  for (let i = 0; i < (GRID ? 0 : Math.round(14 * areaK)); i++) { const q = streetPoint(); if (q && !isReserved(q.x, q.z, 10)) sandbags(q.x, q.z, alongRoad(q), 3 + r() * 3, 0.6 + r() * 1.2); }
  // ---------- grid ward: structures and snapped props ----------
  // Stairs up the terraces, towers, galleries, gantries and scaffolds three and four floors high,
  // outside stairs and bridges (src/world/grid/structures.js), then every prop the snap rules placed
  // (src/world/grid/snaprules.js): checkpoints with crossbow nests at gates and main junctions,
  // market stalls, industrial yards, residential benches and wells, ruined debris.
  const gridLamps = [], gridDyn = [];
  if (GRID) {
    // Visual boxes arrive merged per material and per 192 m tile; addMerged folds them in with the rest.
    const GRID_LIST = { concrete: concreteGeos, wood: woodGeos, metal: metalGeos, plaster: plasterGeos, roof: roofGeos };
    for (const [list, packs] of Object.entries(GB.packs)) for (const pk of packs) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pk.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(pk.normal, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(pk.uv, 2));
      g.setAttribute('color', new THREE.BufferAttribute(pk.color, 3));
      g.userData.uvDone = true;
      (GRID_LIST[list] || concreteGeos).push(g);
    }
    // Colliders: 9 floats a box (x y z w h d yaw pitch type).
    const gq = new THREE.Quaternion(), ge = new THREE.Euler(0, 0, 0, 'YXZ'), CB = GB.colliders;
    for (let o = 0; o < CB.length; o += 9) {
      gq.setFromEuler(ge.set(CB[o + 7], CB[o + 6], 0, 'YXZ'));
      addStatic(R.ColliderDesc.cuboid(CB[o + 3] / 2, CB[o + 4] / 2, CB[o + 5] / 2).setTranslation(CB[o], CB[o + 1], CB[o + 2]).setRotation({ x: gq.x, y: gq.y, z: gq.z, w: gq.w }), COLLIDER_TYPES[CB[o + 8]] || 'static');
    }
    const GP = GB.props;
    gridLamps.push(...GP.lamps);
    gridDyn.push(...GP.dynamic);
    models.push(...GP.models);
    for (const c of GP.containers) container(c.x, c.z, c.yaw);
    for (const q of GP.navRects) blocks.push(obbRect(frame(q.x, q.z, q.yaw), -q.w / 2, -q.d / 2, q.w / 2, q.d / 2));
    lowCover.push(...GP.lowCover);
    highCover.push(...GP.highCover);
  }
  // ---------- street litter (CC0 models) ----------
  // Barriers, tyres and pallets are solid, low cover; cones, bags and loose blocks are scenery you walk over.
  const litterAt = [];
  function litter(name, x, z, yaw, solid = false) {
    if (!inCity(x, z) || isReserved(x, z, 3) || city.occupied(x, z) || litterAt.some((q) => Math.hypot(q.x - x, q.z - z) < 0.9)) return;
    if (deckAt(x, z) !== null) return; // over an underpass the ground is not where the street is
    const [w, h, d] = streetSize(name), y = heightAt(x, z), g = streetGeo(name);
    g.rotateY(yaw); g.translate(x, y, z); streetGeos.push(g); litterAt.push({ x, z });
    if (!solid) return;
    rotBox(w, h, d, x, y + h / 2, z, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), 'barricade');
    blocks.push(obbRect(frame(x, z, yaw), -w / 2, -d / 2, w / 2, d / 2));
    if (h > 0.6) lowCover.push({ x, z, r: w * 0.45, low: true });
  }
  // Someone tried to close the road round a wreck, or stripped it where it stopped.
  for (const c of cars) {
    const at = (lx, lz) => [c.x + lx * Math.cos(c.yaw) + lz * Math.sin(c.yaw), c.z - lx * Math.sin(c.yaw) + lz * Math.cos(c.yaw)], k = sr(), sd = sr() < 0.5 ? -1 : 1;
    if (k < 0.2) { litter(sr() < 0.5 ? 'barrierTall' : 'barrierLow', ...at(sr() - 0.5, sd * 3.6), c.yaw + (sr() - 0.5) * 0.6, true); for (const lx of [-1.6, 1.6]) if (sr() < 0.7) litter('cone', ...at(lx, sd * 3.4), 0); }
    else if (k < 0.34) litter('tires', ...at(sd * 1.7, (sr() - 0.5) * 3), sr() * 6.28, true);
    else if (k < 0.44) litter('barrierPlastic', ...at(sd * 2.2, (sr() - 0.5) * 2), c.yaw + Math.PI / 2 + (sr() - 0.5) * 0.5, true);
    else if (k < 0.6) for (let i = 0; i < 3; i++) litter('cone', ...at(sd * 1.9 + (sr() - 0.5) * 0.5, -2 + i * 2 + sr() * 0.6), 0);
  }
  // Rubbish against the house fronts and side walls.
  for (let i = 0; i < Math.round(60 * areaK) && buildings.length; i++) {
    const b = buildings[Math.floor(sr() * buildings.length)], side = sr() < 0.5 ? -1 : 1, front = sr() < 0.6;
    const q = front ? b.toWorld(side * (b.hx - 0.9 - sr()), -b.hz - b.front - 0.7) : b.toWorld(side * (b.hx + 0.7), (sr() - 0.5) * b.d * 0.8), k = sr();
    if (k < 0.45) { litter('trashBag', q.x, q.z, sr() * 6.28); if (sr() < 0.6) litter('trashBag', q.x + sr() - 0.5, q.z + 0.95, sr() * 6.28); }
    else if (k < 0.7) litter(sr() < 0.5 ? 'pallet' : 'palletBroken', q.x, q.z, b.yaw + (sr() - 0.5));
    else if (k < 0.82) litter('tires', q.x, q.z, sr() * 6.28, !front);
    else if (k < 0.93) for (let j = 0; j < 2; j++) litter('cinderBlock', q.x + j * 0.95, q.z, sr() * 6.28);
    else if (front) litter('hydrant', q.x, q.z, b.yaw);
  }

  // Rubble piles (CC0 model, palette atlas) where facades came down.
  const rubSpots = [];
  for (let i = 0; i < Math.round(28 * areaK); i++) {
    const b = buildings[Math.floor(r() * buildings.length)];
    if (!b) break;
    const q = b.toWorld((r() - 0.5) * b.w, -b.hz - b.front - 1.8);
    if (inCity(q.x, q.z) && !isReserved(q.x, q.z, 8)) rubSpots.push({ x: q.x, z: q.z, yaw: r() * 6.28, s: 0.8 + r() * 0.9 });
  }
  if (rubSpots.length) {
    const RS = propSize('rubblePile');
    const rub = new THREE.InstancedMesh(propGeo('rubblePile'), paletteMaterial(), rubSpots.length);
    rubSpots.forEach((q, i) => {
      const qq2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), q.yaw);
      rub.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(q.x, heightAt(q.x, q.z) - 0.05, q.z), qq2, new THREE.Vector3(q.s, q.s, q.s)));
      // A low wedge collider: climbable like the slab rubble.
      addStatic(R.ColliderDesc.cuboid(RS[0] * q.s * 0.4, RS[1] * q.s * 0.35, RS[2] * q.s * 0.4).setTranslation(q.x, heightAt(q.x, q.z) + RS[1] * q.s * 0.3, q.z).setRotation(qq2), 'rubble');
      lowCover.push({ x: q.x, z: q.z, r: RS[0] * q.s * 0.4, low: true });
    });
    rub.castShadow = rub.receiveShadow = true;
    root.add(rub);
  }
  // Traffic lights on corners where streets cross the arterials.
  for (const art of city.arterials) {
    for (let i = 8; i < art.pts.length - 8; i += 5) {
      const p = art.pts[i], nx = -Math.sin(p.a), nz = Math.cos(p.a), tx = Math.cos(p.a), tz = Math.sin(p.a), o = art.w / 2 + 5;
      if (!city.isStreet(p.x + nx * o, p.z + nz * o) || !city.isStreet(p.x - nx * o, p.z - nz * o) || r() > 0.5) continue;
      for (const sd of [1, -1]) {
        const x = p.x + nx * sd * (art.w / 2 - 0.6) + tx * sd * 6, z = p.z + nz * sd * (art.w / 2 - 0.6) + tz * sd * 6;
        if (!inCity(x, z) || city.occupied(x, z) || isReserved(x, z, 4)) continue;
        const y0 = heightAt(x, z), fallen = r() < 0.15;
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -p.a + (sd > 0 ? Math.PI : 0), fallen ? 1.1 : 0, 'YXZ'));
        const place = (g, ox, oy, oz) => { g.translate(ox, oy, oz); g.applyQuaternion(q); g.translate(x, y0, z); metalGeos.push(tinted(g, new THREE.Color('#33373a'))); };
        place(new THREE.CylinderGeometry(0.09, 0.11, 5.2, 6), 0, 2.6, 0);
        place(new THREE.BoxGeometry(0.1, 0.1, 3.2), 0, 5.1, -1.6);
        place(new THREE.BoxGeometry(0.34, 1.0, 0.3), 0, 4.55, -3.0);
        // Dead lamps: red / amber / green lenses.
        ['#5a1410', '#5a4210', '#123a1a'].forEach((cc, k) => { const g = new THREE.CylinderGeometry(0.1, 0.1, 0.04, 8); g.rotateX(Math.PI / 2); g.translate(0, 4.85 - k * 0.3, -2.84); g.applyQuaternion(q); g.translate(x, y0, z); detailMetal.push(tinted(g, new THREE.Color(cc))); });
        const up = new THREE.Vector3(0, 2.6, 0).applyQuaternion(q);
        addStatic(R.ColliderDesc.cylinder(2.6, 0.12).setTranslation(x + up.x, y0 + up.y, z + up.z).setRotation(q), 'pole');
      }
      i += 30;
    }
  }

  // Boulders on the mountain edge (and in the park, in the old park layout).
  const boulderGeos = [];
  for (let i = 0; i < Math.round(60 * areaK); i++) {
    const p = parkPoint(30, false);
    if (!p) continue;
    const s = 0.7 + r() * 2.4;
    const g = new THREE.IcosahedronGeometry(s, 1);
    const ps = g.attributes.position;
    for (let k = 0; k < ps.count; k++) ps.setXYZ(k, ps.getX(k) * (0.8 + r() * 0.4), ps.getY(k) * (0.6 + r() * 0.3), ps.getZ(k) * (0.8 + r() * 0.4));
    g.computeVertexNormals();
    g.translate(p.x, p.y + s * 0.3, p.z);
    boulderGeos.push(tinted(g, new THREE.Color().setHSL(0.1, 0.06, 0.38 + r() * 0.12)));
    addStatic(R.ColliderDesc.ball(s * 0.8).setTranslation(p.x, p.y + s * 0.3, p.z), 'boulder');
  }

  // Street lamps (CC0 lamp-post model, palette atlas): along the arterials and in front of buildings,
  // facing the street; some knocked over at 30/45/60 degrees.
  const poleGeos = [];
  const lampSpots = [];
  const LAMP = propSize('lampPost'), lampH = LAMP[1];
  for (const L of gridLamps) lampSpots.push({ x: L.x, z: L.z, face: L.face }); // grid: lamps snapped to road sides
  for (const art of GRID ? [] : city.arterials) {
    for (let i = 10, side = 1; i < art.pts.length; i += 26, side = -side) {
      const p = art.pts[i], off = art.w / 2 - 0.7;
      const x = p.x - Math.sin(p.a) * off * side, z = p.z + Math.cos(p.a) * off * side;
      if (!inCity(x, z) || isReserved(x, z, 2) || city.occupied(x, z)) continue;
      lampSpots.push({ x, z, face: Math.atan2(Math.cos(p.a) * side, Math.sin(p.a) * side) }); // arm (model +x) over the road
    }
  }
  for (const b of GRID ? [] : buildings) {
    if (r() > 0.28) continue;
    const p = b.toWorld((r() - 0.5) * b.w * 0.8, -b.hz - (b.front ? b.front + 3.2 : 1.6));
    if (!inCity(p.x, p.z) || isReserved(p.x, p.z, 2)) continue;
    lampSpots.push({ x: p.x, z: p.z, face: b.yaw + Math.PI / 2 });
  }
  const lampMesh = new THREE.InstancedMesh(propGeo('lampPost'), paletteMaterial(), Math.max(1, lampSpots.length));
  lampSpots.forEach((L, i) => {
    const fallen = r() < 0.12;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, L.face, fallen ? leanAngles[Math.floor(r() * 3)] * DEG : 0, 'YXZ'));
    lampMesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(L.x, heightAt(L.x, L.z), L.z), q, new THREE.Vector3(1, 1, 1)));
    const up = new THREE.Vector3(0, lampH / 2, 0).applyQuaternion(q);
    addStatic(R.ColliderDesc.cylinder(lampH / 2, 0.14).setTranslation(L.x + up.x, heightAt(L.x, L.z) + up.y, L.z + up.z).setRotation(q), 'pole');
  });
  lampMesh.count = lampSpots.length;
  lampMesh.castShadow = true;
  root.add(lampMesh);
  const nearSets = [new NearInstances(lampMesh, 300)]; // drawn only near the action, picked in update()

  // Exits on every side: just an opening at the map edge between two large towers.
  const gates = [];
  for (const sd of sides) {
    const grp = new THREE.Group();
    grp.position.copy(sd.pos).setY(heightAt(sd.pos.x, sd.pos.z));
    grp.rotation.y = sd.yaw;
    const towerMat = new THREE.MeshStandardMaterial({ map: PT.facade, color: '#b8b4aa', roughness: 0.85 });
    const TW = 12, TH = 46, OFF = 13; // tower width/height and offset: a ~14 m opening between them
    for (const sx of [-OFF, OFF]) {
      const t = new THREE.Mesh(projUV(new THREE.BoxGeometry(TW, TH, TW).translate(0, TH / 2, 0), 8), towerMat); t.position.set(sx, 0, 0); t.castShadow = true; grp.add(t);
    }
    root.add(grp);
    grp.updateMatrixWorld(true);
    for (const sx of [-OFF, OFF]) { const wp = new THREE.Vector3(sx, TH / 2, 0).applyMatrix4(grp.matrixWorld); addStatic(R.ColliderDesc.cuboid(TW / 2, TH / 2, TW / 2).setTranslation(wp.x, wp.y, wp.z).setRotation(grp.quaternion), 'building'); }
    gates.push({ side: sd.id, pos: grp.position.clone(), inward: sd.inward.clone(), zoneR: 9 });
  }
  // Walls between gates keep players inside the map.
  for (const [w, h2, x, z] of [[4, 2 * H, H + 2, 0], [4, 2 * H, -H - 2, 0], [2 * H, 4, 0, H + 2], [2 * H, 4, 0, -H - 2]]) addStatic(R.ColliderDesc.cuboid(w / 2, 30, h2 / 2).setTranslation(x, 25, z), 'wall');

  // Payphone booths on street corners.
  const payphones = [];
  for (let i = 0; i < Math.max(3, Math.round(6 * Math.sqrt(areaK))); i++) {
    const p = streetPoint();
    if (!p) continue;
    const grp = new THREE.Group();
    grp.position.copy(p);
    grp.rotation.y = r() * Math.PI * 2;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.3, 1.1), new THREE.MeshStandardMaterial({ color: '#1f4e8c', metalness: 0.4, roughness: 0.6 }));
    frame.position.y = 1.15;
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.3, 1.12), new THREE.MeshStandardMaterial({ color: '#e8eefc', emissive: '#9fd0ff', emissiveIntensity: 0.6 }));
    sign.position.y = 2.2;
    grp.add(frame, sign);
    frame.castShadow = true;
    root.add(grp);
    addStatic(R.ColliderDesc.cuboid(0.55, 1.15, 0.55).setTranslation(p.x, 1.15, p.z), 'payphone');
    payphones.push({ pos: p.clone(), mesh: grp });
  }

  // Wardstone halos (style points): the old Host's ranging beacons still pulse on the Song, and a
  // Sparrow's receiver draws each one as a ring in the hood, so only a pilot ever sees them. Flying
  // through one re-syncs the bird's reckoning (lore: docs/LORE.md, "Wardstone halos").
  const rings = [];
  const ringMat = new THREE.MeshStandardMaterial({ color: '#ffb020', emissive: '#ff9500', emissiveIntensity: 0.8, metalness: 0.4, transparent: true, opacity: 0.55, depthWrite: false });
  for (let i = 0; i < Math.round(26 * Math.sqrt(areaK)); i++) {
    const p = i % 2 || !PARK ? streetPoint() : parkPoint();
    if (!p) continue;
    const rad = 1.4 + r() * 1.6, yaw = r() * Math.PI;
    const y = heightAt(p.x, p.z) + 3 + r() * 14;
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.12, 8, 32), ringMat);
    mesh.position.set(p.x, y, p.z);
    mesh.rotation.y = yaw;
    mesh.userData.noHeat = true;
    root.add(mesh);
    rings.push({ pos: mesh.position.clone(), normal: new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw), rad, mesh });
  }

  // Insertion point: where the Falconer starts; anchors home, ammo and the base perimeter.
  const insertionPos = insertion.pos.clone().addScaledVector(insertion.inward, 16).setY(0);
  insertionPos.y = heightAt(insertionPos.x, insertionPos.z);
  const ammoPos = insertionPos.clone().add(new THREE.Vector3(0, 0, 0).addScaledVector(insertion.inward, -3.2));
  const home = insertionPos.clone().addScaledVector(insertion.inward, 5);

  // ---------- vegetation (overgrowth) ----------
  const trees = [];
  const nPark = Math.round(220 * areaK * (0.4 + veg));
  for (let i = 0; i < nPark; i++) { const p = parkPoint(); if (p) trees.push({ x: p.x, z: p.z, s: 0.7 + r() * 0.8, y: p.y }); }
  // Boulevard trees along the arterials, between the lamps.
  for (const art of city.arterials) for (let i = 23, side = -1; i < art.pts.length; i += 26, side = -side) {
    const p = art.pts[i], off = art.w / 2 - 1.1;
    const x = p.x - Math.sin(p.a) * off * side, z = p.z + Math.cos(p.a) * off * side;
    if (inCity(x, z) && !isReserved(x, z, 3) && !city.occupied(x, z) && r() < 0.15 + veg * 0.2) trees.push({ x, z, s: 0.55 + r() * 0.4, y: 0, city: true });
  }
  const nCity = Math.round(buildings.length * 1.3 * veg);
  for (let i = 0; i < nCity; i++) { const p = streetPoint(); if (p && !machineRoad(p.x, p.z) && Math.hypot(p.x - insertionPos.x, p.z - insertionPos.z) > 12) trees.push({ x: p.x, z: p.z, s: 0.6 + r() * 0.7, y: 0, city: true }); }
  for (const lot of lotProps) for (let i = 0; i < Math.round(3 * veg); i++) { const p = lotPt(lot, (r() - 0.5) * lot.w * 0.7, (r() - 0.5) * lot.d * 0.7); trees.push({ x: p.x, z: p.z, s: 0.8 + r() * 0.9, y: 0, city: true }); }
  const roofTrees = [];
  if (greenwood) {
    // Giants against the facades, crowns over the podium roofs.
    for (const b of buildings) for (let k = 0; k < 2; k++) {
      if (r() < 0.35) continue;
      const side = r() < 0.5 ? -1 : 1, q = b.toWorld(side * (b.hx + 2.2), (r() - 0.5) * b.d * 0.8);
      if (!inCity(q.x, q.z) || inCityBlock(q.x, q.z) || machineRoad(q.x, q.z) || isReserved(q.x, q.z, 2) || deepAt(q.x, q.z)) continue;
      if (Math.hypot(q.x - insertionPos.x, q.z - insertionPos.z) < 12) continue;
      trees.push({ x: q.x, z: q.z, s: 1.5 + r() * 1.1, y: heightAt(q.x, q.z), city: true });
    }
    // Trees rooted in the towers: on the roofs of the buildings that will not fall. Roof heights vary
    // (setbacks, wells, crowns), so the spots are dropped onto the real roof once physics has stepped.
    for (const b of buildings) {
      if (b.canCollapse || b.hollow || r() < 0.3) continue;
      for (let k = 0, n = 1 + Math.floor(r() * 3); k < n; k++) roofTrees.push({ q: b.toWorld((r() - 0.5) * (b.w - 3), (r() - 0.5) * (b.d - 3), b.h + 6), s: 0.65 + r() * 0.4, rot: r() * 6, hue: r() });
    }
  }
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 4, 6); trunkGeo.translate(0, 2, 0);
  // Foliage: crossed pixel-art quads plus a flat one on top (so it still reads from a drone overhead).
  const foliage = (w, hgt, y, top = true) => {
    const parts = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => { const g = new THREE.PlaneGeometry(w, hgt); g.rotateY(a); g.translate(0, y, 0); return g; });
    if (top) { const t = new THREE.PlaneGeometry(w * 0.85, w * 0.85); t.rotateX(-Math.PI / 2); t.translate(0, y + hgt * 0.15, 0); parts.push(t); }
    const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
    const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
    return g;
  };
  const leafGeo = foliage(6.2, 5.4, 5.4);
  const leafMat = new THREE.MeshStandardMaterial({ map: PT.leaves, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ map: PT.metal, color: '#7a5a3c' }), Math.max(1, trees.length));
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, Math.max(1, trees.length));
  const mtx = new THREE.Matrix4(), qq = new THREE.Quaternion(), sc = new THREE.Vector3();
  trees.forEach((t, i) => {
    mtx.compose(new THREE.Vector3(t.x, t.y, t.z), qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6), sc.set(t.s, t.s * (0.9 + r() * 0.4), t.s));
    trunks.setMatrixAt(i, mtx); leaves.setMatrixAt(i, mtx);
    leaves.setColorAt(i, c.setHSL(0.2 + r() * 0.1, 0.25 + r() * 0.2, 0.7 + r() * 0.25));
    addStatic(R.ColliderDesc.cylinder(2 * t.s, 0.3 * t.s).setTranslation(t.x, t.y + 2 * t.s, t.z), 'tree');
    addStatic(R.ColliderDesc.ball(2.3 * t.s).setTranslation(t.x, t.y + 5.6 * t.s, t.z), 'tree');
  });
  trunks.count = leaves.count = trees.length;
  trunks.castShadow = leaves.castShadow = true;
  root.add(trunks, leaves);
  // Planted on the first update (raycasts only see colliders after a physics step).
  const roofTrunks = roofTrees.length ? new THREE.InstancedMesh(trunkGeo, trunks.material, roofTrees.length) : null;
  const roofLeaves = roofTrees.length ? new THREE.InstancedMesh(leafGeo, leafMat, roofTrees.length) : null;
  if (roofTrunks) { roofTrunks.count = roofLeaves.count = 0; roofTrunks.castShadow = roofLeaves.castShadow = true; root.add(roofTrunks, roofLeaves); }
  const plantRoofTrees = () => {
    let n = 0;
    for (const t of roofTrees) {
      const hit = raycast(t.q, new THREE.Vector3(0, -1, 0), 60, {});
      if (!hit || hit.owner?.type !== 'building' || hit.distance < 0.5) continue;
      const y = t.q.y - hit.distance;
      mtx.compose(new THREE.Vector3(t.q.x, y, t.q.z), qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot), sc.set(t.s, t.s, t.s));
      roofTrunks.setMatrixAt(n, mtx); roofLeaves.setMatrixAt(n, mtx); roofPlantedAt.push(new THREE.Vector3(t.q.x, y, t.q.z));
      roofLeaves.setColorAt(n, c.setHSL(0.2 + t.hue * 0.1, 0.3, 0.75));
      addStatic(R.ColliderDesc.ball(2.3 * t.s).setTranslation(t.q.x, y + 5.6 * t.s, t.q.z), 'tree');
      n++;
    }
    roofTrunks.count = roofLeaves.count = n;
    roofTrunks.instanceMatrix.needsUpdate = roofLeaves.instanceMatrix.needsUpdate = true;
    if (roofLeaves.instanceColor) roofLeaves.instanceColor.needsUpdate = true;
    roofTrunks.computeBoundingSphere(); roofLeaves.computeBoundingSphere();
  };
  let roofPlanted = !roofTrunks;
  const roofPlantedAt = [];

  // Bushes: soft cover (no collision) that hides you from machines. Machetes cut them.
  const bushGrid = new Map();
  const bushes = [];
  const nBush = Math.round(2200 * areaK * veg);
  for (let i = 0; i < nBush; i++) {
    const city = !PARK || r() < 0.45;
    const p = city ? streetPoint(5) : parkPoint(5, false);
    if (!p) continue;
    if (city) { // hug building edges
      const b = buildings[Math.floor(r() * buildings.length)];
      if (b && r() < 0.6) { const side = r() < 0.5 ? -1 : 1, q = b.toWorld(side * (b.hx + 0.8), (r() - 0.5) * b.d); p.x = q.x; p.z = q.z; }
    }
    p.y = heightAt(p.x, p.z);
    if (pondD(p.x, p.z) < 1.02 || Math.hypot(p.x - insertionPos.x, p.z - insertionPos.z) < 10 || machineRoad(p.x, p.z)) continue;
    bushes.push({ pos: p, s: 0.6 + r() * 1.1, alive: true });
  }
  const bushMesh = new THREE.InstancedMesh(foliage(2.2, 1.8, 0.2), leafMat, Math.max(1, bushes.length));
  bushes.forEach((b, i) => {
    mtx.compose(b.pos.clone().setY(b.pos.y + b.s * 0.45), qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6), sc.set(b.s * (1 + r() * 0.5), b.s * 0.75, b.s));
    bushMesh.setMatrixAt(i, mtx);
    bushMesh.setColorAt(i, c.setHSL(0.2 + r() * 0.12, 0.3, 0.65 + r() * 0.3));
    const key = `${Math.floor(b.pos.x / 6)},${Math.floor(b.pos.z / 6)}`;
    (bushGrid.get(key) || bushGrid.set(key, []).get(key)).push(i);
  });
  bushMesh.count = bushes.length;
  bushMesh.castShadow = true;
  root.add(bushMesh);

  // Vines: climbing up facades (visual) and hanging curtains across streets/alleys (drone obstacles, cuttable).
  for (const b of buildings) {
    if (r() > veg * 0.9) continue;
    const n = 1 + Math.floor(r() * 3 * veg);
    for (let k = 0; k < n; k++) {
      const face = Math.floor(r() * 4);
      const hgt = b.hp * (0.3 + r() * 0.7), w = 2 + r() * 5;
      const g = new THREE.PlaneGeometry(w, hgt, 1, 4);
      const pp = g.attributes.position, uvv = g.attributes.uv;
      for (let v = 0; v < pp.count; v++) { pp.setX(v, pp.getX(v) * (0.6 + 0.4 * Math.sin(pp.getY(v) * 2 + k))); uvv.setXY(v, uvv.getX(v) * w / 1.5, 1 - (1 - uvv.getY(v)) * hgt / 3); }
      let x, z, ry;
      if (face === 0) { x = b.hx + 0.05; z = mix(-b.hz + w / 2, b.hz - w / 2, r()); ry = Math.PI / 2; }
      else if (face === 1) { x = -b.hx - 0.05; z = mix(-b.hz + w / 2, b.hz - w / 2, r()); ry = -Math.PI / 2; }
      else if (face === 2) { z = b.hz + 0.05; x = mix(-b.hx + w / 2, b.hx - w / 2, r()); ry = 0; }
      else { z = -b.hz - 0.05; x = mix(-b.hx + w / 2, b.hx - w / 2, r()); ry = Math.PI; }
      g.rotateY(ry); g.translate(x, hgt / 2, z); g.applyMatrix4(b.frame.mat);
      vineGeos.push(setBy(setRise(tinted(g, new THREE.Color().setHSL(0.25, 0.25, 0.7 + r() * 0.3)), b.rise), b.y0));
    }
  }
  const vines = [];
  const vineMat = new THREE.MeshStandardMaterial({ map: PT.vine, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
  for (let i = 0; i < Math.round(60 * areaK * veg); i++) {
    const b = buildings[Math.floor(r() * buildings.length)];
    if (!b) continue;
    const alongX = r() < 0.5; // building-local: curtain parallel to a side face (true) or the front/back
    const lp = alongX ? b.toWorld(r() < 0.5 ? -b.hx - 1.75 : b.hx + 1.75, (r() - 0.5) * b.d) : b.toWorld((r() - 0.5) * b.w, r() < 0.5 ? -b.hz - b.front - 1.75 : b.hz + 1.75);
    const x = lp.x, z = lp.z;
    const top = Math.min(b.hp, 6 + r() * 10), len = 3 + r() * (top - 2);
    const g = new THREE.PlaneGeometry(3.6, len, 6, 4);
    { const uvv = g.attributes.uv; for (let v = 0; v < uvv.count; v++) uvv.setXY(v, uvv.getX(v) * 2.4, 1 - (1 - uvv.getY(v)) * len / 3); }
    const pp = g.attributes.position;
    for (let v = 0; v < pp.count; v++) { const yy = pp.getY(v); pp.setZ(v, Math.sin(pp.getX(v) * 3 + yy) * 0.15); if (yy < -len / 2 + 0.01) pp.setY(v, yy + (Math.sin(pp.getX(v) * 4) * 0.6)); }
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, vineMat);
    mesh.position.set(x, b.y0 + top - len / 2, z);
    mesh.rotation.y = b.yaw + (alongX ? Math.PI / 2 : 0);
    root.add(mesh);
    const ref = { mesh, alive: true, pos: mesh.position.clone(), b: b.i };
    ref.collider = addStatic(R.ColliderDesc.cuboid(1.8, len / 2, 0.05).setTranslation(x, top - len / 2, z).setRotation(mesh.quaternion), 'vine', ref);
    vines.push(ref);
  }

  // ---------- merge static geometry ----------
  // Static geometry is merged per material and per 192 m tile (128 m cost ~150 more draw calls for 6% fewer triangles), so off-screen parts of the city are culled.
  const TILE = 192;
  const cullMeshes = [...gridChunks]; // merged buckets + ground chunks distance-culled in update()
  const addMerged = (geos, mat, shadow = true) => {
    if (!geos.length) return [];
    const buckets = new Map();
    for (let g of geos) {
      if (g.index) g = g.toNonIndexed();
      if (!g.attributes.rise) setRise(g, 0);
      if (!g.attributes.by) setBy(g, 0);
      if (!g.attributes.bid) g.setAttribute('bid', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
      g.computeBoundingSphere();
      const key = `${Math.floor(g.boundingSphere.center.x / TILE)},${Math.floor(g.boundingSphere.center.z / TILE)}`;
      (buckets.get(key) || buckets.set(key, []).get(key)).push(g);
    }
    const out = [];
    for (const list of buckets.values()) {
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.geometry.computeBoundingSphere();
      m.userData.cullC = m.geometry.boundingSphere.center.clone();
      m.userData.cullR = m.geometry.boundingSphere.radius;
      cullMeshes.push(m);
      m.castShadow = shadow; m.receiveShadow = true;
      if (shadow) m.customDepthMaterial = depthMat; // shadows follow the rise / collapse too
      root.add(m);
      out.push(m);
      list.forEach((g) => g.dispose());
    }
    return out;
  };
  const P8 = (list, tile) => list.map((g) => (g.userData.uvDone ? g : projUV(g.index ? g.toNonIndexed() : g, tile)));
  // Rising intro: vertices tagged with a start time grow up out of the ground (visual only).
  const riseT = { value: 0 };
  // Collapse state per building (64 per row): r = progress 0..1, g/b = topple direction.
  const WRECK_W = 64, WRECK_H = Math.max(1, Math.ceil((buildings.length + 1) / WRECK_W));
  const wreckData = new Float32Array(WRECK_W * WRECK_H * 4);
  const wreckTex = new THREE.DataTexture(wreckData, WRECK_W, WRECK_H, THREE.RGBAFormat, THREE.FloatType);
  wreckTex.needsUpdate = true;
  const wreckU = { value: wreckTex };
  const riseify = (m) => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uRiseT = riseT; sh.uniforms.uWreck = wreckU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute float rise; attribute float bid; attribute float by; uniform float uRiseT; uniform sampler2D uWreck; varying float vAoH; varying float vAoNy;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAoH = rise > 0.0 ? position.y - by : 99.0; vAoNy = normal.y;
        if (rise > 0.0) { float rk = clamp((uRiseT - rise) / 1.6, 0.0, 1.0); rk = 1.0 - pow(1.0 - rk, 3.0); transformed.y = by + (transformed.y - by) * rk; if (rk <= 0.0) transformed.y -= 500.0; }
        if (bid > 0.5) {
          float wid = bid - 1.0;
          vec4 wk = texture2D(uWreck, vec2((mod(wid, ${WRECK_W}.0) + 0.5) / ${WRECK_W}.0, (floor(wid / ${WRECK_W}.0) + 0.5) / ${WRECK_H}.0));
          if (wk.r > 0.0) {
            float y0 = transformed.y - by, hn = fract(sin(dot(transformed.xz, vec2(12.9898, 78.233))) * 43758.5453);
            transformed.y = by + y0 * (1.0 - 0.9 * wk.r) + (hn - 0.5) * 1.5 * wk.r * step(0.5, y0);
            transformed.xz += wk.gb * min(y0, 14.0) * 0.12 * wk.r;
            if (wk.r > 0.995) transformed.y -= 500.0;
          }
        }`);
      // Baked-style ambient occlusion: walls darken toward the street they stand on (ground contact, from the
      // building's base height) and faces looking down (eaves, balconies, ceilings) sit in shade.
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying float vAoH; varying float vAoNy;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= (1.0 - 0.32 * (1.0 - smoothstep(0.0, 1.6, vAoH)) * step(-0.25, vAoH) * (1.0 - abs(vAoNy))) * (vAoNy < -0.5 ? 0.74 : 1.0);`);
    };
    m.customProgramCacheKey = () => 'rise';
    return m;
  };
  const depthMat = riseify(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
  const pixelMats = []; // [material, its pixel texture]
  const pm = (map, o) => { const m = riseify(new THREE.MeshStandardMaterial({ map, vertexColors: true, ...o })); pixelMats.push([m, map]); return m; };
  const concreteMat = pm(PT.concrete, { roughness: 0.9 }), metalMat = plainable(pm(PT.metal, { roughness: 0.6, metalness: 0.4 }));
  // Facades: per-vertex layer into the facade texture array, plus soot streaks and grime scaled by wear.
  const facadeMat = pm(PT.facade, { roughness: 0.85 });
  const riseHook = facadeMat.onBeforeCompile;
  facadeMat.onBeforeCompile = (sh, rd) => {
    riseHook(sh, rd);
    sh.uniforms.uFacades = { value: PT.facades }; sh.uniforms.uFlood = { value: FLOOD_Y };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float fv; attribute float wear; varying float vFv; varying float vWear; varying vec3 vLp;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vFv = fv; vWear = wear;
      #ifdef USE_MAP
        vLp = vec3(vMapUv, position.y);
      #else
        vLp = vec3((position.x + position.z) / 8.0, position.y / 8.0, position.y);
      #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform mediump sampler2DArray uFacades; uniform float uFlood; varying float vFv; varying float vWear; varying vec3 vLp;
      float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `
      #ifdef USE_MAP
        diffuseColor *= texture(uFacades, vec3(vMapUv, floor(vFv + 0.5)));
      #endif
      {
        // Weathering on the texel grid: soot runs under each slab, grime blotches, a dirty plinth.
        vec2 tp = floor(vLp.xy * 64.0);
        float fs = fract(vLp.z / 4.0);
        float col = fh(vec2(tp.x, floor(vLp.z / 4.0)));
        float run = step(1.0 - 0.35 * vWear, col) * smoothstep(0.35 + col * 0.4, 1.0, fs);
        float blot = step(0.86 - 0.12 * vWear, fh(floor(tp / 9.0) + 17.0)) * (0.5 + 0.5 * fh(tp));
        float foot = 1.0 - smoothstep(0.0, 2.5, vLp.z);
        diffuseColor.rgb *= 1.0 - vWear * (0.42 * run + 0.18 * blot + 0.3 * foot);
        // The flood's mark: drowned stone goes green-black, a dark scum line rides the surface and a
        // pale, ragged salt line sits where the water stood highest.
        float wl = vLp.z - uFlood, rag = (fh(vec2(tp.x, 3.0)) - 0.5) * 0.12;
        if (wl < 0.75) {
          float under = 1.0 - smoothstep(-0.05, 0.05, wl);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.5, 0.44), under * 0.85);
          float scum = 1.0 - smoothstep(0.0, 0.32 + rag, abs(wl - 0.12));
          diffuseColor.rgb *= 1.0 - 0.45 * scum;
          float salt = 1.0 - smoothstep(0.0, 0.05, abs(wl - (0.5 + rag)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.76, 0.68), salt * 0.55 * step(0.4, fh(tp + 5.0)));
        }
      }`);
  };
  facadeMat.customProgramCacheKey = () => 'rise-facade';
  for (const g of cityGeos) if (!g.attributes.fv) { FV = 0; WEAR = 0.5; facadeAttrs(g); }
  addMerged(cityGeos, facadeMat);
  addMerged(P8(roofGeos, 4), pm(PT.roof, { roughness: 0.95, side: THREE.DoubleSide }));
  addMerged(P8([...concreteGeos, ...boulderGeos, ...rampMat], 2), concreteMat);
  addMerged([...P8([...metalGeos, ...poleGeos], 2), ...streetGeos], metalMat); // street models carry their own colours, so they ride along for no extra draw calls
  const detailMeshes = [...addMerged(P8(detailMetal, 2), metalMat), ...addMerged(P8(detailConcrete, 2), concreteMat)];

  // ---------- skyline clutter, landmarks, foreground framing ----------
  // Visual only (no colliders) and on a seed of their own, so the ward's layout and the AI are untouched.
  // Big readable shapes at mid-distance to steer by, busy tower tops against the sky, rebar and cloth
  // in the foreground, and sand banked against walls in golden hour (shown by setTime).
  const dr = rng(seed + 97);
  const flatMat = riseify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }));
  const clutterGeos = [], landGeos = [], driftGeos = [];
  const D_RUST = new THREE.Color('#8e5136'), D_BLEACH = new THREE.Color('#d9c6a3'), D_STEEL = new THREE.Color('#6f7378'), D_CLOTHS = ['#c9472f', '#d8b25a', '#e6dccb', '#3f6f86'];
  const onTower = (b, g, col) => { setRise(g, b.rise); setBy(g, b.y0); clutterGeos.push(tinted(g, col)); };
  for (const b of buildings) {
    if (b.style !== 'tower' || dr() > 0.8) continue;
    const n = 1 + Math.floor(dr() * 3), top = b.h;
    for (let k = 0; k < n; k++) {
      const lx = (dr() - 0.5) * b.w * 0.7, lz = (dr() - 0.5) * b.d * 0.7, p = b.toWorld(lx, lz, top);
      const kind = dr();
      if (kind < 0.45) { // mast with cross-arms
        const mh = 4 + dr() * 9;
        const m = new THREE.BoxGeometry(0.22, mh, 0.22); m.translate(p.x, p.y + mh / 2, p.z); onTower(b, m, D_STEEL);
        for (let a = 0; a < 2 + Math.floor(dr() * 3); a++) { const arm = new THREE.BoxGeometry(1.2 + dr() * 1.6, 0.1, 0.1); arm.rotateY(b.yaw + dr() * 0.4); arm.translate(p.x, p.y + mh * (0.55 + a * 0.12), p.z); onTower(b, arm, D_STEEL); }
      } else if (kind < 0.8) { // dish on a stub
        const r0 = 0.9 + dr() * 1.6;
        const post = new THREE.BoxGeometry(0.3, 1.4, 0.3); post.translate(p.x, p.y + 0.7, p.z); onTower(b, post, D_STEEL);
        const dish = new THREE.CylinderGeometry(r0, r0 * 0.25, r0 * 0.45, 9, 1, true); dish.rotateX(-Math.PI / 2 + 0.5); dish.rotateY(dr() * Math.PI * 2); dish.translate(p.x, p.y + 1.6 + r0 * 0.4, p.z);
        dish.setAttribute('normal', dish.attributes.normal); onTower(b, dish, D_BLEACH);
      } else { // flag pole with a cloth strip
        const ph = 3 + dr() * 3;
        const pole = new THREE.BoxGeometry(0.12, ph, 0.12); pole.translate(p.x, p.y + ph / 2, p.z); onTower(b, pole, D_STEEL);
        const cloth = new THREE.PlaneGeometry(1.6 + dr(), 0.7); cloth.translate(0.8, 0, 0); cloth.rotateZ(-0.15 - dr() * 0.3); cloth.rotateY(dr() * Math.PI * 2); cloth.translate(p.x, p.y + ph - 0.45, p.z);
        onTower(b, cloth, new THREE.Color(D_CLOTHS[Math.floor(dr() * D_CLOTHS.length)]));
      }
    }
  }
  // Rebar: bent rods out of the empty lots.
  for (const lot of lotProps) {
    for (let k = 0, n = Math.floor(dr() * 4); k < n; k++) {
      const q = lotPt(lot, (dr() - 0.5) * lot.w * 0.8, (dr() - 0.5) * lot.d * 0.8), y = heightAt(q.x, q.z), len = 1.4 + dr() * 2.2;
      for (let j = 0; j < 2 + Math.floor(dr() * 3); j++) {
        const rod = new THREE.CylinderGeometry(0.035, 0.035, len, 4); rod.translate(0, len / 2, 0);
        rod.rotateZ((dr() - 0.5) * 0.7); rod.rotateX((dr() - 0.5) * 0.7); rod.translate(q.x + (dr() - 0.5) * 0.8, y - 0.1, q.z + (dr() - 0.5) * 0.8);
        clutterGeos.push(tinted(rod, D_RUST));
      }
    }
  }
  // Sand drifts: low wedges banked against the long walls (golden hour only).
  for (const b of buildings) {
    if (dr() > 0.55) continue;
    const side = dr() < 0.5 ? 1 : -1, len = b.w * (0.4 + dr() * 0.5), ht = 0.35 + dr() * 0.6, dep = ht * (2.5 + dr() * 1.5);
    const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(dep, 0), new THREE.Vector2(0, ht)]);
    const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false });
    g.translate(0, 0, -len / 2); g.rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
    const lx = (dr() - 0.5) * (b.w - len) * 0.8, lz = side * (b.d / 2 + 0.02);
    g.rotateY(b.yaw); const p = b.toWorld(lx, lz, 0); g.translate(p.x, Math.min(p.y, heightAt(p.x, p.z)) - 0.05, p.z);
    driftGeos.push(tinted(g, new THREE.Color('#d6b98a')));
  }
  // Landmarks past the walls: a broken viaduct, a radio mast, a cracked dome. Two per ward, on different sides.
  {
    const R0 = H + 34, sides = [0, 1, 2, 3].sort(() => dr() - 0.5).slice(0, 2), kinds = ['viaduct', 'mast', 'dome'].sort(() => dr() - 0.5);
    sides.forEach((sd, i) => {
      const ang = sd * Math.PI / 2 + (dr() - 0.5) * 0.6, cx0 = Math.cos(ang) * R0, cz0 = Math.sin(ang) * R0, gy = heightAt(cx0, cz0);
      const kind = kinds[i];
      if (kind === 'viaduct') {
        const tang = ang + Math.PI / 2, deckY = gy + 16 + dr() * 6, span = 22, n = 8, gap = 2 + Math.floor(dr() * 4);
        for (let k = 0; k < n; k++) {
          const t = (k - n / 2) * span, bend = (k - n / 2) ** 2 * 0.9;
          const x = cx0 + Math.cos(tang) * t + Math.cos(ang) * bend, z = cz0 + Math.sin(tang) * t + Math.sin(ang) * bend, y = heightAt(x, z);
          const pier = new THREE.BoxGeometry(3, deckY - y + 1, 4); pier.translate(x, (deckY + y) / 2 - 0.5, z); landGeos.push(tinted(pier, D_BLEACH));
          if (k === n - 1 || k === gap) continue; // the broken span
          const deck = new THREE.BoxGeometry(span + 0.5, 2.2, 9); deck.translate(span / 2, 0, 0);
          if (k === gap - 1) deck.rotateZ(-0.35); // the hanging end
          deck.rotateY(-tang); deck.translate(x, deckY + 1, z); landGeos.push(tinted(deck, D_BLEACH));
          const rail = new THREE.BoxGeometry(span, 1, 0.4); rail.translate(span / 2, 1.6, 4.3); rail.rotateY(-tang); rail.translate(x, deckY + 1, z); landGeos.push(tinted(rail, new THREE.Color('#bfa985')));
        }
      } else if (kind === 'mast') {
        const mh = 85 + dr() * 30;
        const tw = new THREE.CylinderGeometry(0.8, 5, mh, 4, 6); tw.translate(cx0, gy + mh / 2, cz0); landGeos.push(tinted(tw, D_RUST));
        for (let k = 1; k < 5; k++) { const pl = new THREE.CylinderGeometry(6 - k, 6 - k, 0.6, 4); pl.translate(cx0, gy + mh * k / 5, cz0); landGeos.push(tinted(pl, D_RUST)); }
        for (let k = 0; k < 3; k++) { const dsh = new THREE.CylinderGeometry(3, 0.8, 1.4, 9, 1, true); dsh.rotateX(Math.PI / 2 - 0.3); dsh.rotateY(k * 2.1); dsh.translate(cx0, gy + mh * (0.62 + k * 0.09), cz0); landGeos.push(tinted(dsh, D_BLEACH)); }
      } else {
        const rr = 38 + dr() * 14;
        const dome = new THREE.SphereGeometry(rr, 14, 7, 0, Math.PI * 1.55, 0, Math.PI / 2); dome.rotateY(dr() * Math.PI * 2); dome.translate(cx0, gy - 4, cz0); landGeos.push(tinted(dome, D_BLEACH));
        const ring = new THREE.CylinderGeometry(rr + 1, rr + 1, 4, 14, 1, true); ring.translate(cx0, gy - 2, cz0); landGeos.push(tinted(ring, new THREE.Color('#a98e6c')));
      }
    });
  }
  addMerged(clutterGeos, flatMat);
  addMerged(landGeos, flatMat, false);
  const driftMeshes = addMerged(driftGeos, flatMat, false);
  driftMeshes.forEach((m) => { m.userData.perfVisible = false; m.visible = false; });
  const alphaMat = (map) => riseify(new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }));
  addMerged(plasterGeos, pm(PT.concrete, { roughness: 0.92 }));
  addMerged(woodGeos, pm(PT.crate, { roughness: 0.9 }));
  addMerged(fitGeos, flatMat);
  const glowMat = riseify(new THREE.MeshBasicMaterial({ vertexColors: true }));
  addMerged(fitGlowGeos, glowMat, false);
  // Lamp bulbs, status lights and levers of a powered building: one lit mesh and one unlit mesh over the same
  // shapes. showLive() picks which shapes each draws, so a switch rewrites a few index entries and nothing else.
  for (const b of buildings) {
    if (!b.live) continue;
    const all = b.live.rows, order = [...all.keys()].sort((x, y) => all[x].part - all[y].part); // the order prefabFittings pushed them in
    const pairs = b.live.geos.map((g, k) => ({ row: all[order[k]], g: g.index ? g.toNonIndexed() : g }));
    shutterDoors(b, pairs.filter((p) => p.row.what === 'panel'));
    const still = pairs.filter((p) => p.row.what !== 'panel'), geos = still.map((p) => p.g), ranges = [], list = geos;
    if (!list.length) { b.live = null; continue; }
    let n = 0; still.forEach(({ row, g }) => { ranges.push({ row, from: n, to: n += g.attributes.position.count }); });
    const unlit = mergeGeometries(list), lit = new THREE.BufferGeometry(), on = new Float32Array(n * 3), c = new THREE.Color();
    for (const { row, from, to } of ranges) { c.set(row.on || '#000000'); for (let v = from; v < to; v++) c.toArray(on, v * 3); }
    for (const [k, a] of Object.entries(unlit.attributes)) lit.setAttribute(k, k === 'color' ? new THREE.BufferAttribute(on, 3) : a);
    unlit.computeBoundingSphere(); lit.boundingSphere = unlit.boundingSphere.clone();
    const meshes = [lit, unlit].map((g, k) => {
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(n), 1)); g.setDrawRange(0, 0);
      const m = new THREE.Mesh(g, k ? flatMat : glowMat);
      m.userData = { cullC: g.boundingSphere.center.clone(), cullR: g.boundingSphere.radius, cullMax: 120, perfVisible: false };
      m.receiveShadow = true; cullMeshes.push(m); root.add(m);
      return m;
    });
    b.live = { ranges, meshes };
    for (const g of list) g.dispose();
  }
  // Shutter doors: the panel is a mesh hung from its header, so rolling it up is a scale, and its collider
  // follows the bottom edge. set(open 0..1) moves both; clear() says whether anyone stands in the doorway.
  function shutterDoors(b, panels) {
    b.doors = [];
    for (const d of b.power.devices) {
      const list = panels.filter((p) => p.row.id === d.id).map((p) => p.g);
      if (!d.door || !list.length) continue;
      const geo = mergeGeometries(list); for (const g of list) g.dispose();
      geo.computeBoundingBox();
      const [w, , dp] = d.size, top = geo.boundingBox.max.y, foot = geo.boundingBox.min.y, H = top - foot, at = b.toWorld(d.pos.x, d.pos.z, 0);
      geo.translate(-at.x, -top, -at.z); setBy(geo, b.y0 - top); // the rise and collapse shaders work from the building's foot
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, flatMat);
      mesh.position.set(at.x, top, at.z); mesh.castShadow = mesh.receiveShadow = true; mesh.customDepthMaterial = depthMat;
      mesh.userData = { cullC: new THREE.Vector3(at.x, top, at.z), cullR: geo.boundingSphere.radius };
      cullMeshes.push(mesh); root.add(mesh);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw + d.yaw);
      const col = addStatic(R.ColliderDesc.cuboid(w / 2, H / 2, 0.05).setTranslation(at.x, foot + H / 2, at.z).setRotation(q), 'building');
      b.parts.cols.push(col); // goes with the building when it collapses
      const zone = new R.Cuboid(w / 2 - 0.02, H / 2 - 0.05, Math.min(dp / 2, 0.2)), mid = { x: at.x, y: foot + H / 2, z: at.z };
      b.doors.push({
        id: d.id,
        set(open) {
          mesh.scale.y = Math.max(0.06, 1 - open);
          if (b.wrecked) return; // the collapse took the collider
          const h = H * (1 - open);
          col.setEnabled(h > 0.1);
          if (h > 0.1) { col.setHalfExtents({ x: w / 2, y: h / 2, z: 0.05 }); col.setTranslation({ x: at.x, y: top - h / 2, z: at.z }); }
        },
        clear() {
          let free = true;
          world.intersectionsWithShape(mid, q, zone, (c) => { free = c.isSensor(); return free; }, undefined, pgroups(0xffff, 0xffff & ~(GROUP.STATIC | GROUP.DEBRIS | GROUP.PROJ | GROUP.FENCE)));
          return free;
        },
      });
    }
  }
  // state(id, what) -> true / false, what = 'powered' | 'closed'.
  function showLive(b, state) {
    if (!b.live) return;
    const n = [0, 0], idx = b.live.meshes.map((m) => m.geometry.index);
    for (const { row, from, to } of b.live.ranges) {
      const yes = state(row.id, row.what), k = yes && row.what === 'powered' ? 0 : 1;
      if (!(yes ? row.on : row.off)) continue;
      for (let v = from; v < to; v++) idx[k].array[n[k]++] = v;
    }
    b.live.meshes.forEach((m, k) => { idx[k].needsUpdate = true; m.geometry.setDrawRange(0, n[k]); m.userData.perfVisible = n[k] > 0; m.visible = n[k] > 0; });
  }
  addMerged(kitGeos, riseify(new THREE.MeshStandardMaterial({ map: kitTexture(), vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })));
  // Window frames and doors (CC0 models, palette atlas), shown once the city has risen.
  const modelInst = [];
  for (const [name, list] of [['window', winInst], ['door', doorInst]]) {
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(propGeo(name), paletteMaterial(), list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = false; im.receiveShadow = true; im.visible = false;
    root.add(im); modelInst.push(im); im.userData.kind = name;
  }
  // Smallfolk doors: a hinged plank door in a dark frame. It swings open when a scavenger is at it.
  const npcDoors = [];
  {
    const wood = new THREE.MeshStandardMaterial({ color: '#5a4330', roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: '#141210', roughness: 1 });
    const jamb = new THREE.MeshStandardMaterial({ color: '#2c2824', roughness: 0.9 });
    // Batched: every door's frame is merged into two meshes and the swinging leaves are two InstancedMeshes
    // (was six meshes per door: ~350 draw calls a ward, plus shadows).
    const N = npcDoorLocal.length, holes = [], jambs = [];
    const leafGeo = new THREE.BoxGeometry(1.2, 2.2, 0.06).translate(0.6, 1.1, 0), barGeo = new THREE.BoxGeometry(1.1, 0.1, 0.03).translate(0.6, 1.0, 0.04);
    const leaves = new THREE.InstancedMesh(leafGeo, wood, Math.max(1, N)), bars = new THREE.InstancedMesh(barGeo, jamb, Math.max(1, N));
    leaves.castShadow = true; leaves.receiveShadow = true; leaves.count = bars.count = N;
    const M = new THREE.Matrix4(), R = new THREE.Matrix4();
    const part = (geo, x, y, z, m, list) => list.push(geo.translate(x, y, z).applyMatrix4(m));
    npcDoorLocal.forEach((d, i) => {
      const y = d.p.y || heightAt(d.p.x, d.p.z), yaw = Math.atan2(d.n.x, d.n.z);
      const base = new THREE.Matrix4().makeRotationY(yaw).setPosition(d.p.x + d.n.x * 0.02, y, d.p.z + d.n.z * 0.02);
      part(new THREE.BoxGeometry(1.2, 2.2, 0.02), 0, 1.1, 0.01, base, holes);
      for (const sx of [-0.66, 0.66]) part(new THREE.BoxGeometry(0.12, 2.32, 0.14), sx, 1.16, 0.05, base, jambs);
      part(new THREE.BoxGeometry(1.44, 0.12, 0.14), 0, 2.32, 0.05, base, jambs);
      const hinge = base.clone().multiply(new THREE.Matrix4().makeTranslation(-0.6, 0, 0.06));
      const set = (o) => { M.copy(hinge).multiply(R.makeRotationY(-1.45 * o)); leaves.setMatrixAt(i, M); bars.setMatrixAt(i, M); leaves.instanceMatrix.needsUpdate = bars.instanceMatrix.needsUpdate = true; };
      set(0);
      // mercs.js swings it through pivot.rotation.y, as before.
      const pivot = { rotation: { get y() { return this._y || 0; }, set y(v) { this._y = v; set(-v / 1.45); } } };
      npcDoors.push({ pos: new THREE.Vector3(d.p.x + d.n.x * 0.9, y, d.p.z + d.n.z * 0.9), at: new THREE.Vector3(d.p.x, y, d.p.z), out: d.n.clone(), pivot, open: 0, hold: 0 });
    });
    if (N) {
      leaves.computeBoundingSphere(); bars.computeBoundingSphere();
      const hm = new THREE.Mesh(mergeGeometries(holes), dark), jm = new THREE.Mesh(mergeGeometries(jambs), jamb);
      jm.receiveShadow = true; hm.matrixAutoUpdate = jm.matrixAutoUpdate = false;
      root.add(hm, jm, leaves, bars);
      holes.forEach((g) => g.dispose()); jambs.forEach((g) => g.dispose());
    }
  }
  // ---------- destruction ----------
  // Explosions chip facades (debris and scorch marks, on every peer); the authority (host or solo)
  // tracks structural integrity, and low/mid-rise buildings that run out collapse into a rubble mound.
  // The collapse is a per-building state in the shader (no geometry rebuild), plus a seeded rubble mesh
  // and a convex-hull collider, so every peer builds the same wreck from just the building index.
  const scorchTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(10,8,6,0.95)'); gr.addColorStop(0.45, 'rgba(25,20,16,0.7)'); gr.addColorStop(1, 'rgba(30,25,20,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(15,12,10,${0.3 + Math.random() * 0.4})`; const a = Math.random() * 6.28, d = Math.random() * 26; g.fillRect(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 2 + Math.random() * 3, 2 + Math.random() * 3); }
    return new THREE.CanvasTexture(cv);
  })();
  const SCORCH_N = 160;
  const scorch = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), SCORCH_N);
  scorch.count = 0; scorch.frustumCulled = false; scorch.userData.noHeat = true;
  root.add(scorch);
  let scorchI = 0;
  const _m4 = new THREE.Matrix4(), _q4 = new THREE.Quaternion(), _e4 = new THREE.Euler(0, 0, 0, 'YXZ'), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const chunkGeos = [0.25, 0.4, 0.6].map((k) => new THREE.BoxGeometry(k * 1.4, k * 0.6, k));
  const wrecking = [];
  function facadeHit(b, lx, lz, y, k, inside) {
    // Nearest wall (from inside: the closest face; from outside: the face the blast is in front of).
    const ax = Math.abs(lx) - b.hx, az = Math.abs(lz) - b.hz;
    const sideX = inside ? ax > az : ax > az;
    const nx = sideX ? Math.sign(lx) || 1 : 0, nz = sideX ? 0 : Math.sign(lz) || 1;
    const px = sideX ? nx * b.hx : THREE.MathUtils.clamp(lx, -b.hx + 0.3, b.hx - 0.3);
    const pz = sideX ? THREE.MathUtils.clamp(lz, -b.hz + 0.3, b.hz - 0.3) : nz * b.hz;
    const py = THREE.MathUtils.clamp(y, 0.4, b.h - 0.3);
    const wn = new THREE.Vector3(nx * b.c + nz * b.s, 0, -nx * b.s + nz * b.c);
    const at = b.toWorld(px, pz, py);
    if (py < b.hp - 0.2) { // scorch on the podium walls (upper tiers are set back)
      const sz = Math.min(5.5, 1.6 + k / 70) * (0.8 + Math.random() * 0.4);
      _e4.set(0, Math.atan2(wn.x, wn.z), Math.random() * 6.28);
      _m4.compose(at.clone().addScaledVector(wn, inside ? -0.05 : 0.05), _q4.setFromEuler(_e4), new THREE.Vector3(sz, sz, 1));
      scorch.setMatrixAt(scorchI, _m4); (b.scorch ||= []).push(scorchI); scorchI = (scorchI + 1) % SCORCH_N;
      scorch.count = Math.max(scorch.count, scorchI || SCORCH_N); scorch.instanceMatrix.needsUpdate = true;
    }
    if (ctx.fxOn === false || !ctx.combat) return;
    b.chunkMat ||= new THREE.MeshStandardMaterial({ color: b.tint.clone().multiplyScalar(0.62), map: PT.concrete, roughness: 0.95 });
    const meshes = [];
    for (let n = Math.min(7, 2 + Math.floor(k / 45)), j = 0; j < n; j++) {
      const m = new THREE.Mesh(chunkGeos[Math.floor(Math.random() * 3)], b.chunkMat);
      m.position.copy(at).addScaledVector(wn, inside ? -0.4 : 0.4).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2));
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      m.castShadow = true;
      meshes.push(m);
    }
    ctx.combat.spawnDebris(meshes, at.clone().addScaledVector(wn, inside ? 1 : -1), 3 + k / 60, 0.3);
  }
  // Rubble mound: a convex hull (visual base and collider) with seeded slabs scattered over it.
  function rubbleMound(b) {
    const rr = rng(seed * 31 + b.i * 7919 + 1);
    const H0 = THREE.MathUtils.clamp(1.1 + Math.min(b.hp, 12) * 0.12 + (b.h - b.hp) * 0.03, 1.4, 3.2);
    b.rubH = H0;
    const pts = [];
    const ring = (sx, sz, y, nPts) => { for (let k = 0; k < nPts; k++) { const a = (k / nPts) * Math.PI * 2 + rr() * 0.3; const ux = Math.cos(a), uz = Math.sin(a), m = 1 / Math.max(Math.abs(ux), Math.abs(uz)); pts.push(new THREE.Vector3(ux * m * b.hx * sx * (0.92 + rr() * 0.16), y, uz * m * b.hz * sz * (0.92 + rr() * 0.16))); } };
    ring(1.12, 1.12, 0, 12); ring(0.8, 0.8, H0 * (0.6 + rr() * 0.15), 10); ring(0.4, 0.4, H0 * (0.9 + rr() * 0.1), 6);
    const L = b.frame.mat;
    const hull = new ConvexGeometry(pts);
    hull.applyMatrix4(L);
    const dark = b.tint.clone().multiplyScalar(0.62);
    const geos = [projUV(tinted(hull, dark), 2)];
    const n = THREE.MathUtils.clamp(Math.round((b.w * b.d) / 3.5), 30, 120);
    const surf = (e) => (e < 0.4 ? 0.95 : e < 0.8 ? 0.95 - (e - 0.4) * 0.7 : Math.max(0, 0.67 * (1.12 - e) / 0.32)) * H0;
    for (let k = 0; k < n; k++) {
      const lx = (rr() - 0.5) * b.w * 1.1, lz = (rr() - 0.5) * b.d * 1.1;
      const e = Math.max(Math.abs(lx) / b.hx, Math.abs(lz) / b.hz);
      const sz = 0.4 + rr() * 1.5, beam = rr() < 0.12;
      const g = beam ? new THREE.BoxGeometry(0.18, 0.18, 2.5 + rr() * 3) : new THREE.BoxGeometry(sz * (1 + rr() * 1.5), sz * (0.3 + rr() * 0.4), sz);
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((rr() - 0.5) * (beam ? 1.6 : 0.9), rr() * 6, (rr() - 0.5) * 0.9)));
      g.translate(lx, surf(e) + (beam ? 0.3 : sz * 0.12), lz);
      g.applyMatrix4(L);
      geos.push(projUV(tinted(g, beam ? new THREE.Color('#5a4a3e') : b.tint.clone().multiplyScalar(0.45 + rr() * 0.45)), 2));
    }
    const merged = mergeGeometries(geos.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const a of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(a)) q.deleteAttribute(a); if (!q.attributes.normal) q.computeVertexNormals(); setRise(q, 0); q.setAttribute('bid', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count), 1)); return q; }));
    const mesh = new THREE.Mesh(merged, concreteMat);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.customDepthMaterial = depthMat;
    root.add(mesh);
    const wp = new Float32Array(pts.length * 3);
    pts.forEach((p, k) => { const v = p.clone().applyMatrix4(L); wp.set([v.x, v.y, v.z], k * 3); });
    const desc = R.ColliderDesc.convexHull(wp);
    if (desc) b.rubbleCol = addStatic(desc.setFriction(0.9), 'rubble');
    // Mound surface height (approximate) for things that land on it.
    b.rubbleY = (x, z) => { const dx = x - b.cx, dz = z - b.cz, lx = b.c * dx - b.s * dz, lz = b.s * dx + b.c * dz; const e = Math.max(Math.abs(lx) / b.hx, Math.abs(lz) / b.hz); return e > 1.12 ? 0 : Math.max(0, b.y0 - heightAt(x, z)) + H0 * Math.min(1, Math.max(0, (1.12 - e) / 0.75)); }; // above the ground (the mound sits on the plinth)
  }
  function collapse(i, instant = false) {
    const b = buildings[i];
    if (!b || b.wrecked) return null;
    b.wrecked = true; b.integrity = 0;
    for (const c of b.parts.cols) { disown(c); world.removeCollider(c, false); }
    for (const L of b.parts.lads) { const k = ladders.indexOf(L); if (k >= 0) ladders.splice(k, 1); }
    for (let k = holds.length - 1; k >= 0; k--) if (holds[k].building === i) { holds[k].gone = true; holds.splice(k, 1); }
    for (const im of modelInst) { const [a, z] = b.parts[im.userData.kind]; for (let j = a; j < z; j++) im.setMatrixAt(j, ZERO); im.instanceMatrix.needsUpdate = true; }
    modelBatch.hideBuilding(i);
    for (const v of vines) if (v.b === i) api.removeVine(v);
    for (const j of b.scorch || []) scorch.setMatrixAt(j, ZERO);
    scorch.instanceMatrix.needsUpdate = true;
    rubbleMound(b);
    const a = Math.random() * Math.PI * 2, o = i * 4;
    wreckData[o + 1] = Math.cos(a) * 0.6; wreckData[o + 2] = Math.sin(a) * 0.6;
    if (instant) { wreckData[o] = 1; wreckTex.needsUpdate = true; }
    else {
      wrecking.push({ b, t: 0 });
      if (ctx.combat && ctx.fxOn !== false) for (let k = 0; k < 16; k++) {
        const p = b.toWorld((Math.random() - 0.5) * b.w * 1.2, (Math.random() - 0.5) * b.d * 1.2, Math.random() * Math.min(b.h, 14));
        ctx.combat.dust?.(p, 3 + Math.random() * Math.min(8, b.w * 0.4), 4 + Math.random() * 4);
      }
    }
    return b;
  }

  addMerged(padGeos, riseify(new THREE.MeshStandardMaterial({ map: helipadTexture(), vertexColors: true, roughness: 0.8, emissive: '#ffffff', emissiveMap: helipadTexture(), emissiveIntensity: 0.15 })), false);
  addMerged(ironGeos, alphaMat(PT.ladder), false);
  addMerged(railGeos, alphaMat(PT.railing), false);
  const growMeshes = [...addMerged(vineGeos, alphaMat(PT.vine), false), ...addMerged(tuftGeos, alphaMat(PT.tuft), false)];

  // ---------- grass field that follows the camera ----------
  const GRASS_R = 40, GRASS_N = Math.round(9000 * veg + 2000);
  const blade = mergeGeometries([0, Math.PI / 2].map((a) => { const g = new THREE.PlaneGeometry(0.8, 0.6); g.translate(0, 0.3, 0); g.rotateY(a); return g.toNonIndexed(); }));
  { const nn = blade.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0); }
  const grass = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ map: PT.tuft, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 }), GRASS_N);
  grass.frustumCulled = false;
  root.add(grass);
  const grassSeeds = [];
  const gr = rng(seed + 99);
  for (let i = 0; i < GRASS_N; i++) grassSeeds.push([gr() * 2 - 1, gr() * 2 - 1, 0.5 + gr() * 0.7, gr() * 6, gr()]);
  let grassCenter = null;
  let grassFrac = 1;
  function placeGrass(cx, cz) {
    grassCenter = new THREE.Vector2(cx, cz);
    let n = 0;
    const lim = Math.floor(grassSeeds.length * grassFrac);
    for (let gi = 0; gi < lim; gi++) {
      const [u, v, s, rot, hue] = grassSeeds[gi];
      const x = cx + u * GRASS_R, z = cz + v * GRASS_R;
      const inPark = x > PARK_EDGE && pondD(x, z) > 1.05 && !onPath(x, z) && Math.abs(x - RUNWAY.x) > RUNWAY.half;
      // Machine roads stay bare but for the odd blade in a crack; a Greenwood ward is grass everywhere.
      const cityGrass = x <= CITY_EDGE && veg > 0.3 && !inCityBlock(x, z) && (greenwood ? (!machineRoad(x, z) || hue < 0.15) : hue < (machineRoad(x, z) ? 0.04 : veg * 0.8));
      if (!inPark && !cityGrass) continue;
      const gy = heightAt(x, z);
      if (gy < FLOOD_Y - 0.4 && heightAt0(x, z) - gy > 0.5) continue; // no grass on a drowned tunnel floor
      mtx.compose(new THREE.Vector3(x, gy, z), qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), sc.set(s, s * (0.8 + veg), s));
      grass.setMatrixAt(n, mtx);
      grass.setColorAt(n, c.setHSL(0.2 + hue * 0.08, 0.3, 0.65 + hue * 0.3));
      n++;
    }
    grass.count = n;
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  }

  // ---------- dynamic props ----------
  const props = [];
  const cc0Mat = modelMaterial();
  const barrels = [];
  // Physics props are drawn as one InstancedMesh per kind (built after placement); each prop keeps
  // its instance index and the per-frame sync writes the awake ones' matrices.
  const PROP_KIND = { crate: 'crate', barrel: 'barrel', bin: 'dumpster', cone: 'cone' }; // CC0 models, middle on the body's centre
  function addProp(kind, x, z, y0 = 0) {
    const y = heightAt(x, z) + y0;
    let desc, mass;
    if (kind === 'crate') { desc = R.ColliderDesc.cuboid(0.45, 0.45, 0.45); mass = 4; }
    else if (kind === 'barrel') { desc = R.ColliderDesc.cylinder(0.45, 0.3); mass = 6; barrels.push(new THREE.Vector3(x, y + 0.9, z)); }
    else if (kind === 'bin') { desc = R.ColliderDesc.cuboid(0.9, 0.6, 0.5); mass = 120; }
    else { kind = 'cone'; desc = R.ColliderDesc.cone(0.3, 0.22); mass = 0.8; }
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y + 1, z).setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r() * 6, 0))).setCanSleep(true));
    own(world.createCollider(desc.setMass(mass).setFriction(0.7).setCollisionGroups(GROUPS.prop), body), 'prop', null);
    props.push({ body, kind });
  }
  const propMeshes = {};
  const propM = new THREE.Matrix4(), propQ = new THREE.Quaternion(), propP = new THREE.Vector3(), PROP_S = new THREE.Vector3(1, 1, 1);
  function propMatrix(p) { const t = p.body.translation(), q = p.body.rotation(); propM.compose(propP.set(t.x, t.y, t.z), propQ.set(q.x, q.y, q.z, q.w), PROP_S); p.set.set(p.i, propM); }
  const PROP_FAR = { crate: 140, barrel: 140, bin: 220, cone: 110 }; // metres; under about 5 px tall past that
  function buildPropMeshes() {
    const by = {};
    for (const p of props) (by[p.kind] ||= []).push(p);
    for (const [kind, list] of Object.entries(by)) {
      const n = PROP_KIND[kind], im = new THREE.InstancedMesh(modelGeometry(n).clone().translate(0, -modelSize(n)[1] / 2, 0), cc0Mat, list.length);
      const set = new NearInstances(im, PROP_FAR[kind]);
      im.castShadow = im.receiveShadow = true;
      list.forEach((p, i) => { p.set = set; p.i = i; propMatrix(p); });
      nearSets.push(set);
      root.add(im); propMeshes[kind] = im;
    }
  }
  for (let i = 0; i < Math.round(40 * areaK); i++) {
    const b = buildings[Math.floor(r() * buildings.length)];
    if (!b) continue;
    const p = r() < 0.5 ? b.toWorld(b.hx + 1.75, (r() - 0.5) * b.d) : b.toWorld((r() - 0.5) * b.w, -b.hz - b.front - 1.75);
    addProp(r() < 0.3 ? 'bin' : r() < 0.6 ? 'crate' : 'barrel', p.x, p.z);
  }
  for (const lot of lotProps) if (!isReserved(lot.x, lot.z)) for (let i = 0; i < 5; i++) { const p = lotPt(lot, (r() - 0.5) * lot.w * 0.6, (r() - 0.5) * lot.d * 0.6); addProp(r() < 0.5 ? 'crate' : 'barrel', p.x, p.z, (i % 2) * 1); }
  for (const q of gridDyn) addProp(q.kind, q.x, q.z, q.y - heightAt(q.x, q.z)); // grid: snapped crates and barrels (decks too)
  for (let i = 0; i < 8; i++) addProp(r() < 0.5 ? 'crate' : 'barrel', insertionPos.x + (r() - 0.5) * 16 + insertion.inward.x * 8, insertionPos.z + (r() - 0.5) * 16 + insertion.inward.z * 8);
  buildPropMeshes();
  const modelBatch = createModels(models, cc0Mat);
  modelBatch.setInside(false); modelBatch.update([], 0);
  for (const m of modelBatch.meshes) root.add(m);
  // Lets the props land before play starts. Call it before anything that needs its own per-step update
  // (vehicles, Sparrows) is in the physics world.
  function settleProps(steps) {
    for (let i = 0; i < steps; i++) world.step();
    for (const p of props) { propMatrix(p); p.awake = !p.body.isSleeping(); }
  }

  // ---------- fires (night) ----------
  const fireSpots = [...cars.filter(() => r() < 0.35).map((cc) => cc.pos.clone()), ...barrels.filter(() => r() < 0.3)];
  for (const b of buildings) if (r() < 0.05) fireSpots.push(b.toWorld(r() < 0.5 ? -b.hx - 0.3 : b.hx + 0.3, (r() - 0.5) * b.d, 3 + r() * Math.max(1, b.hp - 4)));
  const fireTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'); const grd = g.createRadialGradient(32, 40, 2, 32, 34, 30);
    grd.addColorStop(0, 'rgba(255,250,200,1)'); grd.addColorStop(0.35, 'rgba(255,150,40,0.9)'); grd.addColorStop(1, 'rgba(200,40,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const fires = fireSpots.map((p) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.position.copy(p); s.scale.set(2, 2.6, 1); s.visible = false;
    root.add(s);
    return { pos: p, sprite: s, phase: r() * 10 };
  });
  // The same six lights serve the fires and the lamps of powered buildings (api.lamps, src/game/buildingPower.js):
  // they go to the nearest sources. No light is ever added, so lamps cost no extra shading and no recompile.
  const lamps = [], LAMP_R = 60, FIRE = new THREE.Color('#ff8a3a');
  let lightT = 0;
  function pickLights(cp) {
    const all = [], add = (src, r) => { const d = src.pos.distanceToSquared(cp); if (d < r * r) all.push([d, src]); };
    if (firesOn && fireLightsOn) for (const f of fires) add(f, Infinity);
    for (const l of lamps) if (l.on) add(l, LAMP_R);
    const near = new Set(all.sort((a, b) => a[0] - b[0]).slice(0, fireLights.length).map((e) => e[1]));
    for (const l of fireLights) { if (near.has(l.userData.src)) near.delete(l.userData.src); else l.userData.src = null; }
    const rest = [...near];
    for (const l of fireLights) {
      if (l.userData.src || !rest.length) continue;
      const src = l.userData.src = rest.shift();
      l.position.copy(src.pos); l.userData.k = 0;
      if (src.color) { l.color.copy(src.color); l.distance = src.reach; l.decay = 1.4; } else { l.position.y += 0.8; l.color.copy(FIRE); l.distance = 22; l.decay = 1.6; }
    }
  }
  const fireLights = Array.from({ length: 6 }, () => { const l = new THREE.PointLight('#ff8a3a', 0, 22, 1.6); root.add(l); return l; });
  let firesOn = false, fireT = 0, fireLightsOn = true;
  let perfDist = 4000, cullT = 0, propTick = 0;

  // ---------- API ----------
  const TIMES = {
    day: { bg: '#c4d6d4', fog: '#c8d6d0', density: 0.0019, hemi: 0.62, sun: 2.0, sunColor: '#fff3dd', env: 0.35, pos: [120, 200, 80] },
    dusk: { bg: '#e9926a', fog: '#c98a72', density: 0.0016, hemi: 0.35, sun: 1.6, sunColor: '#ff9a5a', env: 0.2, pos: [200, 40, -60] },
    night: { bg: '#04070f', fog: '#070b16', density: 0.0024, hemi: 0.1, sun: 0.28, sunColor: '#9fb4ff', env: 0.04, pos: [-80, 160, 120], moon: true },
    fog: { bg: '#a7adb3', fog: '#a7adb3', density: 0.012, hemi: 0.6, sun: 0.8, sunColor: '#ffffff', env: 0.3, pos: [120, 200, 80] },
    // Golden hour: a low sun (about 15 degrees) as a warm key, a cool sky fill and a sand bounce, so
    // shadows read blue instead of black; pale warm haze at the horizon, a gradient sky with a sun glow.
    golden: {
      bg: '#8fbde6', fog: '#d8c3a2', density: 0.0012, hemi: 1.0, hemiSky: '#8ab8ee', hemiGround: '#b5835a', sun: 3.4, sunColor: '#ffb469', env: 0.3, pos: [240, 70, 90], normalBias: 0.06,
      skyline: '#b9a58b', sky: { top: '#3d82d1', horizon: '#d3e1e6', glow: '#ffd59a' },
    },
  };
  // Night darkness levels. 'dark' is close to Tarkov: shapes against the sky at best, a flashlight,
  // fires or thermal needed for anything else. `see` scales how well the machines spot unlit targets.
  const NIGHTS = {
    moonlit: { bg: '#060a16', fog: '#080d1a', density: 0.0024, hemi: 0.12, sun: 0.32, env: 0.04, moon: true, see: 0.55 },
    dark: { bg: '#04070f', fog: '#03050b', density: 0.0028, hemi: 0.045, sun: 0.1, env: 0.01, moon: true, see: 0.4 },
    pitch: { bg: '#010205', fog: '#010103', density: 0.0032, hemi: 0.012, sun: 0.02, env: 0.003, moon: false, see: 0.28 },
  };
  let sunOffset = new THREE.Vector3(120, 200, 80);
  let fogCfg = { on: true, mult: 1 };
  const api = {
    name: 'Arena', seed, size: opts.size || 'medium', span: S, root, home, sun, ammoPos, bounds: H, buildings, lots: lotProps, trees, city,
    // Helipads on downtown towers: drone charging pads.
    pads: helipads.map((p) => ({ x: p.x, y: p.y, z: p.z, kind: 'helipad' })),
    interiorSpots, overgrowth, cc0: modelBatch, // cc0: placed CC0 models (cc0.js)
    gates, insertion, payphones, rings, npcDoors, ladders, holds, vines, blocks, basePos: insertionPos,
    time: 'day',
    setTime(kind, dark = 'dark') {
      const t = kind === 'night' ? { ...TIMES.night, ...(NIGHTS[dark] || NIGHTS.dark) } : TIMES[kind] || TIMES.day;
      this.time = kind;
      this.darkness = kind === 'night' ? dark : null;
      this.nightSee = t.see ?? 0.5;
      this.timeCfg = t;
      scene.background = new THREE.Color(t.bg);
      this.applyFog();
      hemi.intensity = t.hemi;
      hemi.color.set(t.hemiSky || '#eef6ff'); hemi.groundColor.set(t.hemiGround || '#3f5a35');
      sun.shadow.normalBias = t.normalBias ?? 0; // a low sun grazes the walls: push the lookup out or they speckle with acne
      skyDome.visible = !!t.sky;
      if (t.sky) { skyU.top.value.set(t.sky.top); skyU.horizon.value.set(t.sky.horizon); skyU.glow.value.set(t.sky.glow); skyU.sunDir.value.set(...t.pos).normalize(); }
      for (const m of driftMeshes) { m.userData.perfVisible = kind === 'golden'; m.visible = kind === 'golden'; }
      sun.intensity = t.sun; sun.color.set(t.sunColor);
      scene.environmentIntensity = t.env;
      sunOffset = new THREE.Vector3(...t.pos);
      moonGlow.visible = !!t.moon;
      moonGlow.position.set(-900, 700, 800);
      firesOn = kind === 'night';
      skyMat.color.set(t.skyline || (kind === 'night' ? '#202838' : kind === 'dusk' ? '#8a6e66' : kind === 'fog' ? '#a9afb4' : '#9aa5ad'));
      skyLitMat.opacity = kind === 'night' ? 1 : kind === 'dusk' ? 0.45 : 0; skylineLit.visible = skyLitMat.opacity > 0;
      for (const f of fires) f.sprite.visible = firesOn;
    },
    setFog(on, mult) { fogCfg = { on, mult }; this.applyFog(); },
    // Performance settings that apply live (visual only: colliders and gameplay are untouched).
    setPerf(o = {}) {
      if (o.pixel !== undefined) {
        terrainPix.value = o.pixel ? 1 : 0;
        for (const [m, map] of pixelMats) { const want = o.pixel ? map : null; if (m.map !== want) { m.map = want; m.needsUpdate = true; } }
        for (const m of [trunks.material]) { m.userData.pix ||= m.map; const want = o.pixel ? m.userData.pix : null; if (m.map !== want) { m.map = want; m.needsUpdate = true; } }
      }
      if (o.detail !== undefined) for (const m of detailMeshes) { m.userData.perfVisible = o.detail; if (!o.detail) m.visible = false; }
      if (o.overgrowth !== undefined) for (const m of growMeshes) { m.userData.perfVisible = o.overgrowth; if (!o.overgrowth) m.visible = false; }
      if (o.dist !== undefined) perfDist = o.dist;
      if (o.grass !== undefined) grass.visible = o.grass;
      if (o.grassDensity !== undefined && o.grassDensity !== grassFrac) { grassFrac = o.grassDensity; grassCenter = null; }
      if (o.fireLights !== undefined) { fireLightsOn = o.fireLights; if (!o.fireLights) fireLights.forEach((l) => { l.intensity = 0; }); }
      if (o.shadowSize && sun.shadow.mapSize.x !== o.shadowSize) { sun.shadow.mapSize.set(o.shadowSize, o.shadowSize); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    },
    applyFog() {
      const t = this.timeCfg || TIMES.day;
      scene.fog = fogCfg.on ? new THREE.FogExp2(t.fog, t.density * fogCfg.mult) : null;
    },
    get fogDensity() { return scene.fog ? scene.fog.density : 0; },
    waterLevelAt, waterDepthAt, deepAt, floodY: FLOOD_Y, machineRoad, greenwood, floodRooms, blockades: GRID ? city.blockades || [] : [],
    get roofTreesPlanted() { return roofPlantedAt; },
    overpasses, groundAt: (x, z) => deckAt(x, z) ?? heightAt(x, z), tunnels: GRID && !ANGLED ? city.tunnels : TUNNELS,
    // Grid wards: retaining walls block the nav grid; stair runs open them again (src/world/gridward.js).
    layout: GRID ? 'grid' : 'organic', angled: ANGLED, ward: GRID ? city : null, gridChunks,
    // Lightmap hook: give one ground chunk a baked lightmap (a texture over the chunk, read with uv1).
    setGroundLightmap(ci, cj, tex, intensity = 1) {
      const m = gridChunks.find((c) => c.userData.gridChunk[0] === ci && c.userData.gridChunk[1] === cj);
      if (!m) return false;
      const base = m.userData.baseMat ||= m.material, mat = base.clone();
      mat.onBeforeCompile = base.onBeforeCompile; mat.customProgramCacheKey = () => 'pixel-grid-ground-lm';
      tex.channel = 1; mat.lightMap = tex; mat.lightMapIntensity = intensity; m.material = mat;
      return true;
    },
    navMask: GRID ? (nav) => {
      const L = GB.nav, walled = new Set();
      const walk = (x0, z0, x1, z1, fn) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5)); for (let k = 0; k <= n; k++) fn(nav.idx(x0 + (x1 - x0) * (k / n), z0 + (z1 - z0) * (k / n))); };
      for (let o = 0; o < L.block.length; o += 4) walk(L.block[o], L.block[o + 1], L.block[o + 2], L.block[o + 3], (k) => { if (k >= 0 && nav.cost[k] !== 255) { nav.cost[k] = 255; walled.add(k); } });
      for (let o = 0; o < L.open.length; o += 4) walk(L.open[o], L.open[o + 1], L.open[o + 2], L.open[o + 3], (k) => { if (walled.has(k)) nav.cost[k] = 0; });
    } : undefined,
    // Geometry the AI can hide behind (see src/ai/cover.js).
    coverSources() {
      const R0 = { bin: 0.75, crate: 0.5, barrel: 0.35 };
      const props2 = props.filter((p) => R0[p.kind]);
      return {
        boxes: [...buildings.map((a) => ({ cx: a.cx, cz: a.cz, hx: a.hx, hz: a.hz, c: a.c, s: a.s })), ...highCover],
        posts: [...trees.map((t) => ({ x: t.x, z: t.z, r: 0.35 * t.s })), ...lowCover],
        props: () => props2.map((p) => { const t = p.body.translation(); return { x: t.x, z: t.z, r: R0[p.kind], low: true }; }),
      };
    },
    inCity,
    settleProps,
    isStreet: (x, z) => inCity(x, z) && city.isStreet(x, z),
    // Destruction (see the destruction section above).
    blastBuildings(pos, radius, dmg, authority) {
      const down = [];
      for (const b of buildings) {
        if (b.wrecked || pos.x < b.ax - radius || pos.x > b.bx + radius || pos.z < b.az - radius || pos.z > b.bz + radius) continue;
        const dx = pos.x - b.cx, dz = pos.z - b.cz, lx = b.c * dx - b.s * dz, lz = b.s * dx + b.c * dz;
        const ly = pos.y - b.y0, qx = Math.max(Math.abs(lx) - b.hx, 0), qz = Math.max(Math.abs(lz) - b.hz, 0), qy = Math.max(ly - b.h, 0);
        const dist = Math.hypot(qx, qy, qz);
        if (dist > radius) continue;
        const inside = qx === 0 && qz === 0 && ly < b.h && ly > -0.5;
        const k = dmg * (1 - dist / radius) * (inside ? 1.6 : 1);
        if (qy <= Math.max(qx, qz) || inside) facadeHit(b, lx, lz, ly, k, inside);
        if (authority && b.canCollapse) { b.integrity -= k; if (b.integrity <= 0) down.push(b.i); }
      }
      return down;
    },
    collapse, showLive, lamps, relight() { lightT = 0; },
    wrecked: () => buildings.filter((b) => b.wrecked).map((b) => b.i),
    replayRise() { if (riseT.value >= riseEnd) { riseT.value = 0; } },
    // 0..1 concealment at a point: bushes and tall grass.
    coverAt(p) {
      let best = 0;
      const kx = Math.floor(p.x / 6), kz = Math.floor(p.z / 6);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const i of bushGrid.get(`${kx + dx},${kz + dz}`) || []) {
          const b = bushes[i];
          if (!b.alive) continue;
          const d = Math.hypot(p.x - b.pos.x, p.z - b.pos.z);
          if (d < b.s * 1.3 && p.y < b.pos.y + b.s * 1.4) best = Math.max(best, 0.85);
        }
      }
      const grassy = p.x > PARK_EDGE && pondD(p.x, p.z) > 1.05 && !onPath(p.x, p.z);
      return { bush: best, grass: grassy ? 0.35 + veg * 0.3 : veg * 0.25 };
    },
    // Machete: clear bushes and vines near a point. Returns number cleared.
    cut(p, radius) {
      let n = 0;
      const kx = Math.floor(p.x / 6), kz = Math.floor(p.z / 6);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const i of bushGrid.get(`${kx + dx},${kz + dz}`) || []) {
          const b = bushes[i];
          if (!b.alive || b.pos.distanceTo(p) > radius + b.s) continue;
          b.alive = false; n++;
          bushMesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
          bushMesh.instanceMatrix.needsUpdate = true;
        }
      }
      for (const v of vines) if (v.alive && v.pos.distanceTo(p) < radius + 3) { this.removeVine(v); n++; }
      return n;
    },
    removeVine(v) {
      if (!v.alive) return;
      v.alive = false;
      root.remove(v.mesh);
      disown(v.collider);
      world.removeCollider(v.collider, false);
    },
    // In front of a building under test, facing its door (src/game/testBuilding.js).
    showcaseSpawn() {
      const b = buildings.find((q) => q.prefab && q.prefab === opts.showcase?.id); if (!b) return null;
      const pos = b.toWorld(0, -b.hz - 9); pos.y = heightAt(pos.x, pos.z) + 0.1;
      return { pos, yaw: b.yaw + Math.PI };
    },
    humanSpawn(i = 0) {
      const side = new THREE.Vector3(insertion.inward.z, 0, -insertion.inward.x);
      const p = insertionPos.clone().addScaledVector(side, (i % 2 ? -1 : 1) * 2.2).addScaledVector(insertion.inward, -0.4 + Math.floor(i / 2) * 1.2);
      p.y = heightAt(p.x, p.z) + 0.1;
      return { pos: p, yaw: Math.atan2(-insertion.inward.x, -insertion.inward.z) };
    },
    // Random walkable point (street level, not water, not inside buildings).
    randomGroundPoint(rand = Math.random) {
      for (let i = 0; i < 40; i++) {
        const x = -H + 10 + rand() * (2 * H - 20), z = -H + 10 + rand() * (2 * H - 20);
        if (pondD(x, z) < 1.15 || inCityBlock(x, z) || deepAt(x, z)) continue;
        return new THREE.Vector3(x, heightAt(x, z), z);
      }
      return new THREE.Vector3(30, heightAt(30, 20), 20);
    },
    update(dt, focus, camPos) {
      // Distance-cull merged city buckets / ground chunks beyond fog-effective range.
      // Day fog (0.0019) is ~99% opaque at 1,100 m, yet High renders to 4,000 m: in a huge
      // ward most of the 215 buckets + 484 ground chunks were vertex-processed invisibly.
      // Throttled to 4 Hz; a bucket shows if near camera OR focus (drone/PiP), with its
      // bounding radius as margin so nothing pops at the edge.
      cullT -= dt;
      if (cullT <= 0 && (camPos || focus)) {
        cullT = 0.25;
        const fogD = scene.fog?.density || 0;
        const viewR = fogD ? Math.min(Math.max(perfDist, 300), 2.3 / fogD) : perfDist;
        for (const m of cullMeshes) {
          if (m.userData.perfVisible === false) { m.visible = false; continue; }
          const c = m.userData.cullC, lim = Math.min(viewR, m.userData.cullMax ?? Infinity) + (m.userData.cullR || 0);
          m.visible = !!((camPos && Math.hypot(c.x - camPos.x, c.z - camPos.z) < lim) || (focus && Math.hypot(c.x - focus.x, c.z - focus.z) < lim));
        }
        modelBatch.setInside(riseT.value >= riseEnd);
        modelBatch.update([camPos, focus], viewR);
        for (const s of nearSets) s.update([camPos, focus], viewR);
        // Fire sprites: one draw call each, hundreds at huge; only near ones burn on screen.
        if (firesOn) { const cp2 = camPos || focus; for (const f of fires) f.sprite.visible = Math.hypot(f.pos.x - cp2.x, f.pos.z - cp2.z) < 260; }
      }
      if (!roofPlanted) { roofPlanted = true; plantRoofTrees(); }
      if (wrecking.length) {
        for (let k = wrecking.length - 1; k >= 0; k--) {
          const w = wrecking[k];
          w.t += dt;
          const p = Math.min(1, w.t / 1.6);
          wreckData[w.b.i * 4] = p * p; // accelerating, like falling
          if (p >= 1) wrecking.splice(k, 1);
        }
        wreckTex.needsUpdate = true;
      }
      if (riseT.value < riseEnd) {
        // No sun shadow while the city rises. Fade it and stop its map updating rather than turning
        // castShadow off: that would change every lit shader's variant and recompile them all mid-play.
        if (riseT.value === 0) { sun.shadow.intensity = 0; sun.shadow.autoUpdate = false; modelInst.forEach((m) => { m.visible = false; }); }
        riseT.value = Math.min(riseEnd, riseT.value + Math.min(dt, 0.05));
        if (riseT.value >= riseEnd) { sun.shadow.intensity = 1; sun.shadow.autoUpdate = true; modelInst.forEach((m) => { m.visible = true; }); }
      }
      // Dynamic props scale with area (380 medium -> 1,534 huge): only awake props near the
      // action sync matrices every frame; far sleepers are re-checked at 2 Hz staggered.
      propTick++;
      for (const p of props) {
        if (!p.set) continue;
        if (p.awake) { if (p.body.isSleeping()) { p.awake = false; propMatrix(p); } else propMatrix(p); }
        else if ((propTick + p.i) % 30 === 0 && !p.body.isSleeping()) { p.awake = true; propMatrix(p); }
      }
      if (focus) { sun.target.position.copy(focus); sun.position.copy(focus).add(sunOffset); }
      const cp = camPos || focus;
      if (cp && (!grassCenter || Math.hypot(cp.x - grassCenter.x, cp.z - grassCenter.y) > GRASS_R * 0.35)) placeGrass(cp.x, cp.z);
      if (firesOn && cp && fireLightsOn) {
        fireT += dt;
        for (const f of fires) { const k = 0.85 + Math.sin(fireT * 9 + f.phase) * 0.1 + Math.sin(fireT * 23 + f.phase) * 0.05; f.sprite.scale.set(2 * k, 2.6 * k, 1); }
        if (Math.random() < dt * 4 && ctx.combat) { const f = fires[Math.floor(Math.random() * fires.length)]; if (f && f.pos.distanceTo(cp) < 120) ctx.combat.puff(f.pos.clone().add(new THREE.Vector3(0, 1.2, 0))); }
      }
      if (cp && (lightT -= dt) <= 0) { lightT = 0.5; pickLights(cp); }
      fireLights.forEach((l, i) => {
        const src = l.userData.src, lit = src && (src.color ? src.on : firesOn && fireLightsOn);
        l.userData.k = lit ? Math.min(1, (l.userData.k || 0) + dt * 6) : 0;
        l.intensity = !lit ? 0 : l.userData.k * (src.color ? src.power : 14 * (0.8 + Math.sin(fireT * 11 + i) * 0.2));
      });
    },
    fires,
    dispose() {
      scene.remove(root); overgrowth.dispose();
      modelBatch.dispose();
      root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      scene.fog = null;
    },
  };
  api.setTime('day');
  api.stats = {
    layout: GRID ? 'grid' : 'organic',
    ms: { ward: Math.round(T_WARD), arena: Math.round(performance.now() - T_ARENA) },
    bake: GB ? { source: bakeSource, ms: Object.fromEntries(Object.entries(GB.stats.ms).map(([k, v]) => [k, Math.round(v)])), chunks: GB.stats.chunks, groundTris: GB.stats.groundTris, boxes: GB.stats.boxes, colliders: GB.stats.colliders } : null,
  };
  return api;
}

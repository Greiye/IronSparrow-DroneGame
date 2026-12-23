/* "Test a building": try a BuildingModule export in a quiet ward without adding it to the game's files.
   The building stands on a block of a small grid ward, its door to the street, and you start in front
   of it. No machines, no writ, and nothing is written to the saved run, stash or run log.

   A file gets here three ways: picked from the title menu, dropped on the page, or sent by the
   BuildingModule sandbox, which opens the game with ?building=1 and answers our "ready" message. */
import { parseBuildingFile } from '../world/grid/prefab.js';
import { wardFor } from '../world/grid/ward.js';

export const TEST_ID = 'test-building';
export const TEST_WARD = { size: 'small', span: 450, layout: 'grid' };
const MAX_CHARS = 20e6;

/** A building file (text or object) as a prefab under TEST_ID. Throws with a reason to show the player. */
export function readBuilding(json) {
  if (typeof json === 'string') {
    if (json.length > MAX_CHARS) throw new Error('The building file is too large.');
    try { json = JSON.parse(json); } catch { throw new Error('That is not a building file: it is not valid JSON.'); }
  }
  let p;
  try { p = parseBuildingFile(json, { id: TEST_ID }); } catch (e) { throw new Error(`Could not read the building: ${e.message}`); }
  if (![p.w, p.d, p.h].every(Number.isFinite)) throw new Error('Could not read the building: it has parts without a position.');
  return p;
}

/** The first seed whose test ward has room for the building on dry, level ground: { seed, ward }. The
    order is fixed, so the same footprint always stands on the same street. Throws when none has. */
export function findTestWard(prefab, { tries = 24 } = {}) {
  let fallback = null;
  for (let seed = 1; seed <= tries; seed++) {
    const ward = wardFor(seed, TEST_WARD.size, { span: TEST_WARD.span, layout: TEST_WARD.layout, showcase: prefab }), b = ward.showcase;
    if (!b) continue;
    const reach = b.d / 2 + 9, street = ward.heightAt(b.cx - Math.sin(b.yaw) * reach, b.cz - Math.cos(b.yaw) * reach), ground = ward.heightAt(b.cx, b.cz);
    if (ground >= 1 && Math.abs(street - ground) < 0.1) return { seed, ward };
    fallback ||= { seed, ward };
  }
  if (fallback) return fallback;
  throw new Error(`The building is too big for a city block: it needs ${prefab.tw} × ${prefab.td} tiles (${Math.ceil(prefab.w)} × ${Math.ceil(prefab.d)} m).`);
}

/** Ask the page that opened us for its building (the sandbox's "Test in Iron Sparrow" button). Only the
    opener is listened to, once, and what it sends is only ever read as a building file. */
export function receiveFromOpener(onFile, { win = window, search = location.search, everyMs = 500, tries = 60 } = {}) {
  if (!win.opener || !new URLSearchParams(search).has('building')) return false;
  let left = tries, timer = 0;
  const hello = () => { if (left-- > 0) win.opener?.postMessage({ type: 'iron-sparrow:ready' }, '*'); else stop(); };
  const got = (e) => { if (e.source !== win.opener || e.data?.type !== 'iron-sparrow:building') return; stop(); onFile(e.data.file); };
  const stop = () => { win.clearInterval(timer); win.removeEventListener('message', got); };
  win.addEventListener('message', got);
  timer = win.setInterval(hello, everyMs); hello();
  return true;
}

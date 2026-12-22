/* Level of detail for the ward's merged static geometry. Pure functions: no three.js, no DOM.

   Each merged mesh (one material on one 192 m tile) keeps its parts sorted from large to small, so
   "only the parts that still show at this distance" is a prefix of the vertex buffer and drawing it is
   a draw range: no second copy of the geometry, no extra draw calls, and the rise and collapse shaders,
   shadows and materials work as before.

   A part's size is its middle extent: a 9 m mast 0.2 m thick shows as a 0.2 m line, and a 4 x 3 m wall
   panel 0.2 m thick shows as 3 m of wall. A part goes once that is under LOD_PX pixels at the nearest
   point of its tile, for every viewpoint that can see the ward. */

export const LOD_PX = 1.5;
export const LOD_LINES = 1080; // a smaller window or a dropped render scale never drops more than this would
export const LOD_LEAD = 12;    // metres: what the fastest Sparrow covers between two LOD updates
// Part-size classes in metres; parts are sorted by class, not exactly, so big merges stay cheap.
export const CLASSES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.25, 1.5, 2, 3, 4, 6];

export const midExtent = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
export function sizeClass(size) { let k = 0; while (k < CLASSES.length && size >= CLASSES[k] - 1e-6) k++; return k; }

/** Pixels per metre at 1 m for a view: `lines` rows over a vertical field of view in degrees. */
export const viewScale = (fov, lines = 0) => Math.max(LOD_LINES, lines) / (2 * Math.tan((fov * Math.PI) / 360));

/** Metres from a point to an axis-aligned box ({ min, max }), 0 inside. */
export function boxDistance(b, p) {
  return Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.y - p.y, 0, p.y - b.max.y), Math.max(b.min.z - p.z, 0, p.z - b.max.z));
}

/** Smallest part (m) worth drawing in a box, over all views ({ pos, scale }). No views: draw everything. */
export function minPartSize(box, views) {
  let m = Infinity;
  for (const v of views) m = Math.min(m, (LOD_PX * Math.max(0, boxDistance(box, v.pos) - LOD_LEAD)) / v.scale);
  return m === Infinity ? 0 : m;
}

/** Parts ({ size, count }) already ordered large class to small, as steps { size: largest in the class, end }. */
export function lodSteps(parts) {
  const steps = [];
  let end = 0, cls = -1;
  for (const p of parts) {
    const k = sizeClass(p.size);
    end += p.count;
    if (k !== cls) { steps.push({ size: p.size, end }); cls = k; }
    else { const s = steps[steps.length - 1]; s.size = Math.max(s.size, p.size); s.end = end; }
  }
  return steps;
}

/** Vertices to draw: every class whose largest part is at least `min`. */
export function drawCount(steps, min) {
  let n = 0;
  for (const s of steps) { if (s.size < min) break; n = s.end; }
  return n;
}

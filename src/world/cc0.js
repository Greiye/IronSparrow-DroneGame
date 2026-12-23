/* CC0 models in the ward: street vehicles, war assets, props and furniture.
   The models (src/assets/cc0Models.js, made by tools/convert-cc0.mjs from packs by Quaternius and
   KayKit) carry no textures: every triangle has one flat colour. Fronts face local -z, feet stand on y = 0.

   - modelGeometry(name, far): the model (or its low-detail far version) as a non-indexed geometry
     (position, normal, colour), cached;
   - createModels(items): every placed model in two THREE.BatchedMesh (outdoors, and furniture, which
     casts no sun shadow), so the lot is two draw calls, whatever the mix. Each object is frustum culled by three and distance culled here. */
import * as THREE from 'three';
import MODELS from '../assets/cc0Models.js';

const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const cache = new Map();

export const modelSize = (name) => MODELS[name].size;
export const modelInfo = (name) => MODELS[name];

export function modelGeometry(name, far = false) {
  const key = far ? `${name}~` : name;
  if (cache.has(key)) return cache.get(key);
  const m = far ? MODELS[name]?.far : MODELS[name];
  if (!m) throw new Error(`no CC0 model "${name}"`);
  const P = new Int16Array(bytes(m.p).buffer), I = new Uint16Array(bytes(m.i).buffer), C = bytes(m.c), n = I.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), k = m.R / 32767;
  for (let v = 0; v < n; v++) for (let a = 0; a < 3; a++) {
    pos[v * 3 + a] = P[I[v] * 3 + a] * k;
    col[v * 3 + a] = (C[Math.floor(v / 3) * 3 + a] / 255) ** 2; // stored as the square root, for finer darks
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals(); // no shared vertices, so these are the flat face normals
  g.computeBoundingBox(); g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

export const modelMaterial = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.05, ...o });

/* items: { n: model name, x, y, z, yaw, pitch, roll, s: scale (a number or [x, y, z]), tint: brightness,
     far: metres it is drawn within (default by size), b: building it stands in (hidden with it), inside }
   update(points, dist): show what is near any of the points; hideBuilding(i): it came down;
   setInside(on): furniture waits until the city's rising intro is over. */
export function createModels(items, material = modelMaterial()) {
  const batches = [items.filter((q) => !q.inside), items.filter((q) => q.inside)].filter((l) => l.length).map((l) => createModelBatch(l, material));
  const all = (fn) => (...a) => { for (const b of batches) b[fn](...a); };
  return { items, meshes: batches.map((b) => b.mesh), update: all('update'), setInside: all('setInside'), hideBuilding: all('hideBuilding'), dispose: all('dispose') };
}

function createModelBatch(items, material) {
  const names = [...new Set(items.map((q) => q.n))], geo = new Map(names.map((n) => [n, modelGeometry(n)])), low = names.filter((n) => MODELS[n].far);
  const verts = (g) => g.attributes.position.count;
  const mesh = new THREE.BatchedMesh(items.length, names.reduce((a, n) => a + verts(geo.get(n)), 0) + low.reduce((a, n) => a + verts(modelGeometry(n, true)), 0), 0, material);
  const id = new Map(names.map((n) => [n, mesh.addGeometry(geo.get(n))])), idFar = new Map(low.map((n) => [n, mesh.addGeometry(modelGeometry(n, true))]));
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  const X = new Float32Array(items.length), Z = new Float32Array(items.length), far = new Float32Array(items.length), mid = new Float32Array(items.length), gone = new Uint8Array(items.length), shown = new Uint8Array(items.length).fill(2);
  items.forEach((q, i) => {
    const s = q.s ?? 1, k = mesh.addInstance(id.get(q.n)); // ids run 0, 1, 2... in a fresh batch
    Q.setFromEuler(E.set(q.pitch || 0, q.yaw || 0, q.roll || 0));
    mesh.setMatrixAt(k, M.compose(P.set(q.x, q.y, q.z), Q, Array.isArray(s) ? S.fromArray(s) : S.setScalar(s)));
    mesh.setColorAt(k, C.setScalar(q.tint ?? 1));
    const R = geo.get(q.n).boundingSphere.radius;
    mid[i] = idFar.has(q.n) ? 14 + R * 14 : Infinity; // metres past which the far version will do
    X[i] = q.x; Z[i] = q.z; far[i] = q.far ?? (q.inside ? 24 + R * 12 : Math.min(600, 40 + R * 90));
  });
  mesh.sortObjects = false; // opaque; the depth buffer sorts it
  mesh.frustumCulled = false; // the batch spans the ward: its objects are culled one by one
  mesh.castShadow = !items[0].inside; mesh.receiveShadow = true;
  const full = new Uint8Array(items.length).fill(2); // which version each object holds
  let inside = true;
  return {
    mesh,
    update(points, dist = Infinity) {
      for (let i = 0; i < items.length; i++) {
        let on = 0; // 0 hidden, 1 far version, 2 full
        if (!gone[i] && (inside || !items[i].inside)) {
          let d = Infinity;
          for (const p of points) if (p) d = Math.min(d, (p.x - X[i]) ** 2 + (p.z - Z[i]) ** 2);
          const f = Math.min(far[i], dist);
          if (d < f * f) on = d < mid[i] * mid[i] ? 2 : 1;
        }
        const was = shown[i]; if (on === was) continue;
        shown[i] = on;
        if (!on || !was) mesh.setVisibleAt(i, !!on);
        if (on && on !== full[i]) { full[i] = on; mesh.setGeometryIdAt(i, (on === 2 ? id : idFar).get(items[i].n)); }
      }
    },
    setInside(on) { inside = on; },
    hideBuilding(b) { items.forEach((q, i) => { if (q.b === b) { gone[i] = 1; if (shown[i]) { shown[i] = 0; mesh.setVisibleAt(i, false); } } }); },
    dispose() { mesh.dispose(); },
  };
}

/* Mesh readers for tools/convert-cc0.mjs. Each returns a list of parts
     { name, tris: Float32Array (9 per triangle, metres, y up), cols: [r, g, b] 0..1 sRGB per triangle }
   with every node transform applied. Textures in these packs are flat colour swatches, so one sample at
   a triangle's UV centre is its colour. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as THREE from 'three';

const toSrgb = (c) => c.map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/* PNG, 8 bits a channel, no interlace: all these packs use. -> at(u, v) with v up. */
const pngs = new Map();
export function readPng(file) {
  if (pngs.has(file)) return pngs.get(file);
  const b = fs.readFileSync(file), idat = [];
  let w = 0, h = 0, type = 0, pal = null;
  for (let o = 8; o < b.length;) {
    const n = b.readUInt32BE(o), k = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n);
    if (k === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; if (d[8] !== 8 || d[12]) throw new Error(`${file}: unsupported PNG`); }
    if (k === 'PLTE') pal = d;
    if (k === 'IDAT') idat.push(d);
    o += 12 + n;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], raw = zlib.inflateSync(Buffer.concat(idat)), st = w * ch, px = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)];
    for (let x = 0; x < st; x++) {
      const a = x >= ch ? px[y * st + x - ch] : 0, up = y ? px[(y - 1) * st + x] : 0, c = x >= ch && y ? px[(y - 1) * st + x - ch] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      px[y * st + x] = raw[y * (st + 1) + 1 + x] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f];
    }
  }
  const at = (u, v) => {
    const x = Math.min(w - 1, Math.floor((u - Math.floor(u)) * w)), y = Math.min(h - 1, Math.floor((1 - (v - Math.floor(v))) * h)), i = (y * w + x) * ch;
    const p = type === 3 ? [...pal.subarray(px[i] * 3, px[i] * 3 + 3)] : ch < 3 ? [px[i], px[i], px[i]] : [px[i], px[i + 1], px[i + 2]];
    return p.map((c) => c / 255);
  };
  pngs.set(file, at);
  return at;
}

/* USD text, as Blender writes it: Xform trees, polygon meshes, UsdPreviewSurface materials. */
const nums = (v) => (v?.match(/-?\d+\.?\d*(?:e[-+]?\d+)?/gi) || []).map(Number);
function parseUsda(file) {
  const root = { type: 'root', name: '', kids: [], p: {} };
  let cur = root, pend = null; const stack = [];
  const open = (n) => { stack.push(cur); cur = n; };
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const s = line.trim(), d = /^def (\w+)\s*"([^"]+)"/.exec(s);
    if (d) { pend = { type: d[1], name: d[2], kids: [], p: {} }; cur.kids.push(pend); if (s.endsWith('{')) { open(pend); pend = null; } } else if (s === '{') { open(pend || { kids: [], p: {} }); pend = null; } else if (s.endsWith('{')) open({ kids: [], p: {} });
    else if (/^\},?$/.test(s)) cur = stack.pop();
    else { const m = /^(?:(?:uniform|custom|prepend) )*[\w\[\]]+ ([\w:.]+) = (.*)$/.exec(s); if (m) cur.p[m[1]] ??= m[2]; }
  }
  return root;
}
export function readUsda(file) {
  const root = parseUsda(file), mats = new Map(), out = [];
  (function scan(n, at) {
    if (n.type === 'Material') {
      const sh = n.kids.find((k) => k.p['inputs:diffuseColor'] || k.p['inputs:diffuseColor.connect']), tex = n.kids.find((k) => k.p['inputs:file']);
      mats.set(`${at}/${n.name}`, tex ? { tex: readPng(path.join(path.dirname(file), tex.p['inputs:file'].replaceAll('@', ''))) } : { col: toSrgb(nums(sh?.p['inputs:diffuseColor']).concat(0.5, 0.5, 0.5).slice(0, 3)) });
    }
    for (const k of n.kids) scan(k, n.type === 'root' ? '' : `${at}/${n.name}`);
  })(root, '');
  const matOf = (p) => mats.get(p['material:binding']?.replace(/[<>]/g, ''));
  (function walk(n, M, owner) {
    const p = n.p, L = new THREE.Matrix4();
    for (const op of p.xformOpOrder?.match(/xformOp:\w+/g) || []) {
      const v = nums(p[op]), k = op.slice(8), D = Math.PI / 180;
      L.multiply(k === 'translate' ? new THREE.Matrix4().makeTranslation(...v) : k === 'scale' ? new THREE.Matrix4().makeScale(...v) : new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(v[0] * D, v[1] * D, v[2] * D, 'ZYX')));
    }
    const W = M.clone().multiply(L);
    if (n.type === 'Mesh') {
      const P = nums(p.points), I = nums(p.faceVertexIndices), cnt = nums(p.faceVertexCounts), st = nums(p['primvars:st']), si = p['primvars:st:indices'] ? nums(p['primvars:st:indices']) : null;
      const face = new Array(cnt.length).fill(matOf(p));
      for (const g of n.kids) if (g.type === 'GeomSubset') { const m = matOf(g.p); for (const f of nums(g.p.indices)) face[f] = m; }
      const tris = [], cols = [], v = new THREE.Vector3(), flip = W.determinant() < 0;
      let o = 0;
      cnt.forEach((c, f) => {
        let u = 0, w = 0;
        for (let k = 0; k < c; k++) { const q = si ? si[o + k] : o + k; u += (st[q * 2] ?? 0) / c; w += (st[q * 2 + 1] ?? 0) / c; }
        const m = face[f], col = m?.tex ? m.tex(u, w) : m?.col || [0.5, 0.5, 0.5];
        for (let k = 1; k + 1 < c; k++) {
          for (const j of flip ? [0, k + 1, k] : [0, k, k + 1]) { v.fromArray(P, I[o + j] * 3).applyMatrix4(W); tris.push(v.x, v.y, v.z); }
          cols.push(col);
        }
        o += c;
      });
      out.push({ name: owner, tris, cols });
    }
    for (const k of n.kids) walk(k, W, k.type === 'Mesh' ? n.name : k.name);
  })(root, new THREE.Matrix4(), '');
  return out;
}

/* glTF / GLB: triangles, node transforms, one base-colour texture or factor per material. */
export function readGltf(file) {
  const b = fs.readFileSync(file), glb = file.endsWith('.glb'), jl = glb ? b.readUInt32LE(12) : 0;
  const j = JSON.parse(glb ? b.subarray(20, 20 + jl).toString() : b.toString()), dir = path.dirname(file);
  const bufs = (j.buffers || []).map((q) => (q.uri ? (q.uri.startsWith('data:') ? Buffer.from(q.uri.split(',')[1], 'base64') : fs.readFileSync(path.join(dir, decodeURIComponent(q.uri)))) : b.subarray(28 + jl)));
  const read = (i) => {
    const a = j.accessors[i], bv = j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], B = bufs[bv.buffer], out = [];
    const [sz, get] = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] }[a.componentType], st = bv.byteStride || sz * n, o = (bv.byteOffset || 0) + (a.byteOffset || 0);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out.push(B[get](o + k * st + c * sz));
    return out;
  };
  const texOf = (m) => {
    const t = m?.pbrMetallicRoughness?.baseColorTexture; if (!t) return null;
    const im = j.images[j.textures[t.index].source];
    if (im.uri) return readPng(path.join(dir, decodeURIComponent(im.uri)));
    return readPng(path.join(dir, '../texture/dungeon_texture.png')); // KayKit's .glb files embed their pack's atlas, which also ships beside them
  };
  const out = [];
  (function walk(i, M) {
    const n = j.nodes[i], L = n.matrix ? new THREE.Matrix4().fromArray(n.matrix) : new THREE.Matrix4().compose(new THREE.Vector3(...(n.translation || [0, 0, 0])), new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1])), new THREE.Vector3(...(n.scale || [1, 1, 1])));
    const W = M.clone().multiply(L), v = new THREE.Vector3();
    if (n.mesh !== undefined) for (const pr of j.meshes[n.mesh].primitives) {
      const P = read(pr.attributes.POSITION), uv = pr.attributes.TEXCOORD_0 !== undefined ? read(pr.attributes.TEXCOORD_0) : null, I = pr.indices !== undefined ? read(pr.indices) : P.slice(0, P.length / 3).map((_, k) => k);
      const m = j.materials?.[pr.material], tex = texOf(m), col = toSrgb((m?.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1]).slice(0, 3)), tris = [], cols = [];
      for (let k = 0; k < I.length; k += 3) {
        for (const q of [I[k], I[k + 1], I[k + 2]]) { v.fromArray(P, q * 3).applyMatrix4(W); tris.push(v.x, v.y, v.z); }
        const a = I[k], c = I[k + 1], d = I[k + 2];
        cols.push(tex && uv ? tex((uv[a * 2] + uv[c * 2] + uv[d * 2]) / 3, 1 - (uv[a * 2 + 1] + uv[c * 2 + 1] + uv[d * 2 + 1]) / 3) : col);
      }
      out.push({ name: n.name, tris, cols });
    }
    for (const k of n.children || []) walk(k, W);
  }).call(null, j.scenes[j.scene || 0].nodes[0], new THREE.Matrix4());
  return out;
}

/* A crowd of jointed figures in one draw call per material.

   A machine is about 17 rigid parts on a skeleton. As one InstancedMesh per part, every kind on the
   field cost 17 draw calls, and again in the shadow pass. Here the parts that share a material are
   merged into one geometry whose vertices carry their part's number, and each part's matrix comes from a
   texture: one row per machine, four texels (a mat4) per part.

   The shaders are three's own. Its chunks read the per-instance matrix by the name instanceMatrix, so
   that name is pointed at the matrix read from the texture. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEAD = `
uniform highp sampler2D partTex;
attribute float aPart;
mat4 partMatrix;
#define instanceMatrix partMatrix
`;
const READ = `void main() {
  { int c = int(aPart + 0.5) * 4;
    partMatrix = mat4(texelFetch(partTex, ivec2(c, gl_InstanceID), 0), texelFetch(partTex, ivec2(c + 1, gl_InstanceID), 0), texelFetch(partTex, ivec2(c + 2, gl_InstanceID), 0), texelFetch(partTex, ivec2(c + 3, gl_InstanceID), 0)); }`;

export const partShader = (src) => HEAD + src.replace(/void\s+main\s*\(\s*\)\s*\{/, READ);

/** Makes a material read its per-instance matrix from tex (a { value: texture } uniform). */
export function usePartTexture(mat, tex) {
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    before?.call(mat, sh, r);
    sh.uniforms.partTex = tex;
    sh.vertexShader = partShader(sh.vertexShader);
  };
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => `parts|${key}`; // every kind shares the compiled programs
  return mat;
}

/** Every part's matrix for up to max figures. */
export class PartMatrices {
  constructor(parts, max) {
    this.parts = parts;
    this.data = new Float32Array(parts * 16 * max);
    this.texture = new THREE.DataTexture(this.data, parts * 4, max, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
  }
  set(figure, part, m) { m.toArray(this.data, (figure * this.parts + part) * 16); }
  upload() { this.texture.needsUpdate = true; }
  dispose() { this.texture.dispose(); }
}

/** Merges geometries into one that knows which part each vertex belongs to. list: [{ geo, part }] */
export function mergeByPart(list) {
  const uv = list.every(({ geo }) => geo.attributes.uv); // kept for textured figures
  return mergeGeometries(list.map(({ geo, part }) => {
    const src = geo.index ? geo.toNonIndexed() : geo, g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position); g.setAttribute('normal', src.attributes.normal);
    g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(src.attributes.position.count).fill(part), 1));
    if (uv) g.setAttribute('uv', src.attributes.uv);
    return g;
  }));
}

/* An InstancedMesh that only draws the instances near the action. three draws every instance of an
   InstancedMesh or none, in the main view and again in the shadow pass, so a ward's thousand crates cost
   their triangles wherever you stand. Here all matrices are kept aside and the near ones are packed to
   the front of the drawn buffer.

   set(i, matrix) moves an instance; update(points, dist) picks what is within `far` metres (or dist, if
   that is less) of any of the points. Call it a few times a second. */
export class NearInstances {
  constructor(mesh, far) {
    this.mesh = mesh; this.far = far;
    this.n = mesh.count;
    this.all = new Float32Array(mesh.instanceMatrix.array.subarray(0, this.n * 16));
    this.slot = new Int32Array(this.n).fill(-1); // where each instance is in the drawn buffer
    for (let i = 0; i < this.n; i++) this.slot[i] = i;
    mesh.frustumCulled = false; // the near ones surround the camera
  }
  set(i, m) {
    m.toArray(this.all, i * 16);
    if (this.slot[i] < 0) return;
    m.toArray(this.mesh.instanceMatrix.array, this.slot[i] * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  update(points, dist = Infinity) {
    const { all, slot, mesh } = this, out = mesh.instanceMatrix.array, r = Math.min(this.far, dist), r2 = r * r;
    let c = 0, changed = false;
    for (let i = 0; i < this.n; i++) {
      const x = all[i * 16 + 12], z = all[i * 16 + 14];
      let near = false;
      for (const p of points) if (p && (p.x - x) ** 2 + (p.z - z) ** 2 < r2) { near = true; break; }
      const s = near ? c++ : -1;
      if (s === slot[i]) continue;
      slot[i] = s; changed = true;
      if (s >= 0) out.set(all.subarray(i * 16, i * 16 + 16), s * 16);
    }
    if (!changed) return;
    mesh.count = c;
    mesh.instanceMatrix.needsUpdate = true;
  }
}

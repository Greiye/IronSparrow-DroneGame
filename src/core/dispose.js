// Free the GPU buffers behind a detached object tree. scene.remove() alone keeps every geometry
// (and material programs/uniforms) alive on the GPU until the page closes, which over a long session
// adds up to thousands of buffers. Geometries flagged keepGeometry (shared instanced parts) are left
// alone; materials are only freed when the mesh owns them (ownMat) or when all = true.
export function freeTree(root, all = false) {
  if (!root) return;
  root.traverse((o) => {
    if (o.isSkinnedMesh) o.skeleton.dispose(); // its bone texture; the geometry may be shared
    if (o.geometry && !o.userData.keepGeometry && !o.isSprite) o.geometry.dispose();
    if (o.material && (all || o.userData.ownMat)) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}

// Free only the bone textures of skinned figures that share geometry and materials (KORI).
export function freeSkins(root) {
  root?.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
}

// Free what a scene that is going away holds on the GPU (a planet surface on lift-off, a star system's bodies
// and stations on a jump).
// three keeps a compiled state for every material it has drawn, and that state points at the scene's lights,
// so a scene left to the garbage collector is never collected: each visit would stay in memory, GPU buffers
// and all, for the rest of the session. Disposing the materials releases it; geometries free their buffers.
// `root`: an object or a list of them. `keep`: a scene still in use (space) whose materials and geometries must
// survive, if it shares any.
// Textures are left alone: the surface's own are freed by their owners, the rest are shared caches.
export function disposeTree(root, keep = null) {
  const kept = new Set();
  if (keep) keep.traverse((o) => { if (o.geometry) kept.add(o.geometry); if (o.material) for (const m of [].concat(o.material)) kept.add(m); });
  const geos = new Set(), mats = new Set();
  for (const r of [].concat(root)) r.traverse((o) => {
    if (o.geometry && !kept.has(o.geometry)) geos.add(o.geometry);
    if (o.material) for (const m of [].concat(o.material)) if (m && !kept.has(m)) mats.add(m);
  });
  for (const m of mats) m.dispose();
  for (const g of geos) g.dispose();
  return mats.size + geos.size;
}

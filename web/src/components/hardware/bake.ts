import { Float32BufferAttribute, type BufferGeometry, type Matrix4 } from "three";

/** Transform a decoded GLB mesh to the shared part origin once, before instancing.
 * Meshopt positions can be signed normalised shorts. Writing metre coordinates
 * directly into them wraps values outside [-1,1] onto the other side of the part.
 * Keep compressed normals, UVs and indices, and never mutate the loader cache.
 */
export function bakePart(source: BufferGeometry, matrix: Matrix4) {
  const geo = source.clone();
  const p = source.getAttribute("position");
  if (!(p.array instanceof Float32Array)) {
    const metres = new Float32BufferAttribute(p.count * 3, 3);
    for (let i=0; i<p.count; i++) metres.setXYZ(i,p.getX(i),p.getY(i),p.getZ(i));
    geo.setAttribute("position", metres);
  }
  return geo.applyMatrix4(matrix);
}

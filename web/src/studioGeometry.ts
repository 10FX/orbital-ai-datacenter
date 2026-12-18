import * as T from "three";

// Blender joins parts by finish. Recover disconnected islands using coincident
// positions, including vertices duplicated for hard normals or texture seams.
export function islands(source: T.BufferGeometry) {
  const pos = source.getAttribute("position");
  const count = source.index?.count ?? pos.count;
  const owner = new Map<string, number>();
  const parent = Array.from({length:pos.count}, (_,i) => i);
  function root(i:number) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i=0; i<pos.count; i++) {
    const key = [pos.getX(i),pos.getY(i),pos.getZ(i)].join(",");
    parent[i] = owner.get(key) ?? i;
    owner.set(key, i);
  }
  const at = (i:number) => source.index?.getX(i) ?? i;
  for (let i=0; i<count; i+=3) {
    const a = root(at(i));
    parent[root(at(i+1))] = a;
    parent[root(at(i+2))] = a;
  }
  const sets = new Map<number, number[]>();
  for (let i=0; i<count; i+=3) {
    const id = root(at(i));
    const set = sets.get(id) ?? [];
    set.push(i);
    sets.set(id,set);
  }
  return [...sets.values()].sort((a,b) => b.length-a.length);
}

export function extract(source:T.Mesh, triangles:number[]) {
  const src = source.geometry;
  const geo = new T.BufferGeometry();
  for (const [name,attr] of Object.entries(src.attributes)) {
    const data = new Float32Array(triangles.length * 3 * attr.itemSize);
    let offset = 0;
    for (const t of triangles) for (let i=t; i<t+3; i++) {
      const index = src.index?.getX(i) ?? i;
      for(let j=0; j<attr.itemSize; j++) data[offset++] = attr.getComponent(index,j);
    }
    geo.setAttribute(name,new T.BufferAttribute(data,attr.itemSize));
  }
  const group = src.groups.find(g => triangles[0]>=g.start && triangles[0]<g.start+g.count);
  const material = Array.isArray(source.material) ? source.material[group?.materialIndex ?? 0] : source.material;
  const mesh = new T.Mesh(geo,material);
  mesh.applyMatrix4(source.matrixWorld);
  return mesh;
}

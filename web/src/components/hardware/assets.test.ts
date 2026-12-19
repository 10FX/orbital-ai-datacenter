import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { bakePart } from "./bake";
import { LOOKS } from "./kit";
import { ALL_PARTS, type PartName } from "./partNames";

const lines: Record<PartName, string[]> = {
  hall: ["propulsion"], cmg: ["adcs"], wheel: ["adcs"], laser: ["isl"],
  battery: ["battery"], sada: ["solar"], pump: ["thermal_loop"], dish: ["downlink"],
  gputray: ["compute", "thermal_loop", "host", "pmad"], astronaut: ["_"],
};
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function inspect(name: PartName, lod: number) {
  const dir = process.env.STAGED_PARTS?.split(",").includes(name) ? "blender/stage" : "public/models";
  const bytes = await readFile(`${dir}/${name}.lod${lod}.glb`);
  const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const keys = new Set<string>();
  let triangles = 0;
  scene.updateMatrixWorld(true);
  const baked = new Box3();
  scene.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const [key, look, ...extra] = mesh.material.name.split("|");
    expect(extra).toHaveLength(0);
    expect(look).toBeTruthy();
    if (key !== "_") expect(Object.hasOwn(LOOKS, look), look).toBe(true);
    keys.add(key);
    const geo = mesh.geometry;
    const rendered = bakePart(geo,mesh.matrixWorld);
    rendered.computeBoundingBox();
    baked.union(rendered.boundingBox!);
    rendered.dispose();
    for (const attr of ["position", "normal"]) {
      expect(geo.getAttribute(attr).array.every(Number.isFinite)).toBe(true);
    }
    triangles += (geo.index?.count ?? geo.attributes.position.count) / 3;
  });
  expect(keys).toEqual(new Set(lines[name]));
  expect(triangles).toBeGreaterThan(0);
  expect(triangles).toBeLessThanOrEqual(lod ? 5000 : 16000);
  expect(bytes.length).toBeLessThanOrEqual(160 * 1024);
  const box = new Box3().setFromObject(scene, true);
  for (const corner of ["min","max"] as const) {
    expect(baked[corner].distanceTo(box[corner]),name+" after instancing").toBeLessThan(0.00001);
  }
  const size = box.getSize(new Vector3());
  expect(Math.min(...size.toArray())).toBeGreaterThan(0);
  return { box, triangles, size };
}

test.each(ALL_PARTS)("%s loads at both detail levels", async name => {
  const high = await inspect(name, 0);
  const low = await inspect(name, 1);
  expect(low.triangles).toBeLessThan(high.triangles);
  for (const corner of ["min", "max"] as const) {
    expect(low.box[corner].distanceTo(high.box[corner])).toBeLessThan(high.size.length() * 0.05);
  }
});

import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { Box3, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { previewMotions } from "../../studioMotion";
import { OPTICAL } from "./dims";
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
  const moving: Mesh[] = [];
  const joints = new Set<string>();
  let triangles = 0;
  scene.updateMatrixWorld(true);
  const baked = new Box3();
  scene.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const [key, look, ...extra] = mesh.material.name.split("|");
    if(name==="laser" && extra.length===1) {
      joints.add(extra[0]);
      mesh.userData.drive=extra[0];
      moving.push(mesh);
    }
    else expect(extra).toHaveLength(0);
    expect(look).toBeTruthy();
    if (key !== "_") expect(Object.hasOwn(LOOKS, look), look).toBe(true);
    keys.add(key);
    const geo = mesh.geometry;
    if(["trayCompute","pcb","opticalWindow","opticalLabel"].includes(look)){
      expect(geo.attributes.uv?.count).toBe(geo.attributes.position.count);
      // The short network board occupies only 170 mm of the 620 mm PCB tile.
      const minSpan=look==="pcb" && key==="host" ? 0.25 : 0.8;
      const uv=geo.attributes.uv;
      const coords=Array.from({length:uv.count},(_,i)=>i);
      for(const field of ["getX","getY"] as const){
        const values=coords.map(i=>uv[field](i));
        expect(Math.max(...values)-Math.min(...values),look+" UV coverage").toBeGreaterThan(minSpan);
      }
    }
    const rendered = bakePart(geo,mesh.matrixWorld);
    rendered.computeBoundingBox();
    baked.union(rendered.boundingBox!);
    rendered.dispose();
    for (const attr of ["position", "normal"]) {
      expect(geo.getAttribute(attr).array.every(Number.isFinite)).toBe(true);
    }
    triangles += (geo.index?.count ?? geo.attributes.position.count) / 3;
  });
  if(name==="laser") expect(joints).toEqual(new Set(["azimuth","elevation"]));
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
  if(name==="laser"){
    const axis=new Vector3(0,OPTICAL.pivot,0);
    const points=moving.map(mesh=>mesh.worldToLocal(axis.clone()));
    const motions=previewMotions(moving,"laser");
    for(const phase of [0.25,0.5,0.75,1]){
      motions.forEach(sample=>sample(phase));
      moving.forEach((mesh,i)=>{
        const turned=mesh.localToWorld(points[i].clone());
        expect(turned.distanceTo(axis),"shared optical pivot").toBeLessThan(1e-6);
      });
    }
  }
  return { box, triangles, size };
}

test.each(ALL_PARTS)("%s loads at both detail levels", async name => {
  const high = await inspect(name, 0);
  const low = await inspect(name, 1);
  expect(low.triangles).toBeLessThan(high.triangles);
  if(name==="astronaut"){
    for(const {box,size} of [high,low]){
      expect(size.y).toBeCloseTo(1.8,1);
      expect(box.min.x).toBeLessThan(-0.49);
      expect(box.max.z).toBeGreaterThan(0.5);
      expect(box.min.z).toBeLessThan(-0.38);
    }
  }
  for (const corner of ["min", "max"] as const) {
    expect(low.box[corner].distanceTo(high.box[corner])).toBeLessThan(high.size.length() * 0.05);
  }
});

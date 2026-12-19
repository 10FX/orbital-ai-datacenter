import { test, expect } from "vitest";
import { BoxGeometry, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { islands, extract } from "./studioGeometry";

test("separates welded components while retaining seams, material groups and UVs", () => {
  const geo = mergeGeometries([new BoxGeometry(),new BoxGeometry().translate(3,0,0)],true);
  const mesh = new Mesh(geo,[new MeshStandardMaterial(),new MeshStandardMaterial()]);
  const pieces = islands(geo);
  expect(pieces.map(p => p.length)).toEqual([12,12]);
  const part = extract(mesh,pieces[1]);
  expect(part.material).toBe(mesh.material[1]);
  expect(part.geometry.attributes.uv.count).toBe(36);
  part.geometry.computeBoundingBox();
  expect(part.geometry.boundingBox!.getCenter(new Vector3()).x).toBe(3);
  expect(islands(geo.toNonIndexed())).toHaveLength(2);
});

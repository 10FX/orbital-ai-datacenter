import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { Vector3 } from "three";
import { starGeometry } from "./skyGeometry";
import { OrbitalMotion } from "./orbitalMotion";
import { orbitInfo } from "../engine/orbit";
import { catalog } from "../engine/catalog";

describe("orbital view", () => {
  it("places the opening ground track over northern Africa with the Mediterranean ahead", () => {
    const { earth } = new OrbitalMotion(orbitInfo(600, "sso_dawn_dusk", 0, 65, catalog), 0);
    const nadir = new Vector3(0, 1, 0).applyQuaternion(earth.clone().invert());
    const lat = Math.asin(nadir.y) * 180 / Math.PI;
    const lon = Math.atan2(nadir.z, -nadir.x) * 180 / Math.PI;
    expect(lat).toBeCloseTo(30);
    expect(lon).toBeCloseTo(16);
    const north = new Vector3(0, 1, 0).applyQuaternion(earth);
    const view = new Vector3(-.55, 0, -.95).normalize();
    expect(north.dot(view)).toBeGreaterThan(.8);
  });

  it("orders the local catalogue by magnitude and preserves directions across quality levels", () => {
    const buffer = readFileSync("public/textures/hyg41.bin");
    const geometry = starGeometry(Uint8Array.from(buffer).buffer);
    const { position, photometry } = geometry.attributes;
    expect(position.count).toBe(15598);
    expect(photometry.count).toBe(position.count);
    // Sirius heads the catalogue. The Sun has a separate light source.
    expect(photometry.getX(0)).toBeCloseTo(-1.44, 1);
    const dir = new Vector3();
    let maxLengthError = 0, orderError = 0;
    for (let i = 0; i < position.count; i++) {
      maxLengthError = Math.max(maxLengthError, Math.abs(dir.fromBufferAttribute(position, i).length() - 1));
      if (i) orderError = Math.max(orderError, photometry.getX(i - 1) - photometry.getX(i));
    }
    expect(maxLengthError).toBeLessThan(1e-6);
    expect(orderError).toBe(0);
    geometry.dispose();
  });

  it.each([1024, 2048, 4096])("ships matched regional textures at %i px", async width => {
    const { default: sharp } = await import("sharp");
    const maps = await Promise.all(["day", "relief"].map(kind =>
      sharp(`public/textures/med_${kind}_${width}.webp`).metadata()));
    for (const map of maps) {
      expect([map.width, map.height]).toEqual([width, width]);
      expect(map.channels).toBe(3);
    }
  });
});

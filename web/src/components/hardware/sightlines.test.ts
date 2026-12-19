import { describe, expect, it } from "vitest";
import { presets } from "../../engine/catalog";
import { sightlines } from "./sightlines";

function fleet(planes: number, per_plane: number) {
  const sc = structuredClone(presets[0]);
  sc.fleet = { ...sc.fleet, layout: "walker", planes, per_plane, phasing: 0 };
  return sc;
}

describe("laser bearings in the station view", () => {
  it("shows nothing for a lone satellite or when its lasers are removed", () => {
    expect(sightlines(fleet(1, 1))).toEqual([]);
    const sc = fleet(3, 24);
    sc.satellite.isl_count = 0;
    expect(sightlines(sc)).toEqual([]);
  });

  it("resolves both directions of travel and limits the number of apertures", () => {
    const sc = fleet(1, 24);
    const lines = sightlines(sc);
    expect(lines).toHaveLength(2);
    expect(lines.every(l => l.active && l.dir.y < 0)).toBe(true);
    expect(lines[0].dir.z).toBeCloseTo(-lines[1].dir.z);
    sc.satellite.isl_count = 1;
    expect(sightlines(sc)).toHaveLength(1);
  });

  it("includes adjacent planes but never counts a two-plane neighbour twice", () => {
    expect(sightlines(fleet(2, 1))).toHaveLength(1);
    expect(sightlines(fleet(3, 24))).toHaveLength(4);
  });

  it("stops a bearing at the horizon when Earth blocks the neighbour", () => {
    const [far] = sightlines(fleet(1, 2));
    expect(far.active).toBe(false);
    expect(far.dir.y).toBeGreaterThan(-0.5);
    expect(far.dir.length()).toBeCloseTo(1);
  });

  it("handles both neighbours in a train and respects the selected laser range", () => {
    const sc = fleet(1, 5);
    sc.fleet.layout = "cluster";
    sc.satellite.isl = "dwdm_short";
    sc.fleet.cluster_spacing_km = 0.2;
    expect(sightlines(sc).map(l => l.active)).toEqual([true, true]);
    sc.fleet.cluster_spacing_km = 10;
    expect(sightlines(sc).map(l => l.active)).toEqual([false, false]);
  });
});

it("points at the true four neighbours of a 4 × 23 sun-synchronous fleet", () => {
  const sc = fleet(4, 23);
  sc.satellite.altitude_km = 550;
  const lines = sightlines(sc);
  expect(lines).toHaveLength(4);
  expect(new Set(lines.map(l => l.index))).toEqual(new Set([0, 24, 45, 46]));
  for (const { dir, active, distance } of lines) {
    expect(active).toBe(true);
    const radius = 6371 + sc.satellite.altitude_km;
    const target = dir.clone().multiplyScalar(distance);
    target.y += radius;
    expect(target.length()).toBeCloseTo(radius, 2);
  }
});

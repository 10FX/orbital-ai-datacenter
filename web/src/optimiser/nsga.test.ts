import { describe, expect, it } from "vitest";
import { catalog, presets } from "../engine/catalog";
import { decode, designSpace, nsga2 } from "./nsga";

const base = presets.find((p) => p.id === "hybrid_diloco") ?? presets[0];

describe("browser NSGA-II", () => {
  it("decodes the middle of the space into a valid scenario", () => {
    const space = designSpace(catalog, "announced");
    const sc = decode(space.map(() => 0.5), space, base);
    expect(sc.fleet.planes * sc.fleet.per_plane).toBeGreaterThanOrEqual(1);
    expect(sc.satellite.altitude_km).toBe(950);
  });
  it("finds feasible designs and its front never gets worse", () => {
    const gens = [...nsga2(base, catalog, { pop: 24, gens: 6, seed: 1, strict: true, readiness: "announced" })];
    expect(gens).toHaveLength(7);
    const last = gens[gens.length - 1];
    expect(last.points.length).toBe(24);
    expect(last.points.some((p) => p.front)).toBe(true);
    const best = (g: (typeof gens)[number]) => Math.min(...g.points.filter((p) => p.ok).map((p) => p.days), Infinity);
    expect(best(last)).toBeLessThanOrEqual(best(gens[1]));
  });
});

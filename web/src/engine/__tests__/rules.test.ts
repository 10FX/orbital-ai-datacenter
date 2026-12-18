// Constraint kinds, readiness modes, the training window and the wing-count rule (catalog.rules).
import { describe, expect, test } from "vitest";
import { catalog, presets, projects } from "../catalog";
import { evaluateScenario, firstHardWall, scalingWalls } from "../scenario";
import { allowedIds, closeness, constraintRule, partReadiness, satisfies, scenarioReadiness, searchParts, verdict } from "../rules";
import type { Scenario } from "../types";

const preset = (id: string) => structuredClone(presets.find((p) => p.id === id)!) as Scenario;
const designs: Scenario[] = [...presets, ...projects.flatMap((p) => (p.design ? [p.design] : []))];

describe("constraint kinds", () => {
  test("every limit the engine emits has a kind, and the kinds say where it blocks", () => {
    for (const sc of designs) {
      for (const l of evaluateScenario(sc, catalog).limits) {
        expect(catalog.rules.limits[l.id], l.id).toBeDefined();
        const r = constraintRule(catalog, l.id);
        expect(l.kind).toBe(r.kind);
        expect(l.blocks).toEqual(r.blocks);
        expect(l.soft).toBe(!r.blocks.includes("beyond_heritage"));
      }
    }
  });
  test("heritage markers block only in the heritage mode; obsolescence never blocks", () => {
    for (const id of ["deployed_area", "station_mass", "debris_sat", "station_debris"]) expect(constraintRule(catalog, id).blocks, id).toEqual(["heritage"]);
    expect(constraintRule(catalog, "obsolescence").blocks).toEqual([]);
    for (const id of ["launch_mass", "solar_wing_stiffness", "solar_wing_count", "training_window", "budget"])
      expect(constraintRule(catalog, id).blocks.sort(), id).toEqual(["beyond_heritage", "heritage"]);
  });
  test("an obsolete design is not blocked by its economic life", () => {
    const sc = preset("ref_100kw");
    sc.satellite.lifetime_years = 15;
    const r = evaluateScenario(sc, catalog);
    expect(r.limits.find((l) => l.id === "obsolescence")!.ratio).toBeGreaterThan(1);
    for (const m of ["heritage", "beyond_heritage"] as const) expect(verdict(r, m).blocking).not.toContain("obsolescence");
  });
});

describe("readiness modes", () => {
  test("each mode allows a superset of the stricter one, and flown parts have all flown", () => {
    const flown = searchParts(catalog, "flown"), announced = searchParts(catalog, "announced"), prospective = searchParts(catalog, "prospective");
    for (const k of Object.keys(flown) as (keyof typeof flown)[]) {
      for (const id of flown[k]) expect(announced[k], `${k}/${id}`).toContain(id);
      for (const id of announced[k]) expect(prospective[k], `${k}/${id}`).toContain(id);
      expect(flown[k].length, k).toBeGreaterThan(0);
    }
    expect(flown.gpus).toEqual(["h100"]);
    expect(flown.pmad).toContain("pmad_100v");
    expect(flown.thrusters).toContain("xr5_xenon");
    expect(announced.gpus).toContain("rubin");
    // The 200 t Starship price is a mid-2030s projection: never searched.
    expect(allowedIds(catalog, "launchers", "prospective", true)).not.toContain("future_200");
  });
  test("a design's readiness is its least mature part", () => {
    const sc = preset("ref_100kw");
    const r = scenarioReadiness(sc, catalog);
    const rank = (m: string) => catalog.rules.readiness.order.indexOf(m as never);
    expect(Math.max(...partReadiness(sc, catalog).map((p) => rank(p.mode)))).toBe(rank(r.mode));
    expect(satisfies(sc, catalog, r.mode)).toBe(true);
    expect(satisfies(sc, catalog, "prospective")).toBe(true);
  });
});

describe("training window", () => {
  const sc = preset("biggest_starship");
  test("a run longer than the fleet's life is blocked; renewals widen the window and are paid", () => {
    const r = evaluateScenario(sc, catalog);
    const w = r.limits.find((l) => l.id === "training_window")!;
    const life = sc.satellite.lifetime_years;
    expect(w.value).toBeCloseTo(r.workload.train_days!, 6);
    expect(w.limit).toBeCloseTo(365.25 * (life - r.fleet.launch_years), 6);
    expect(w.ratio).toBeGreaterThan(1);
    expect(verdict(r, "beyond_heritage").blocking).toContain("training_window");

    const renewed = { ...structuredClone(sc), renewals: 1 };
    const r2 = evaluateScenario(renewed, catalog);
    const w2 = r2.limits.find((l) => l.id === "training_window")!;
    expect(w2.limit).toBeCloseTo(365.25 * (2 * life - r.fleet.launch_years), 6);
    expect(w2.ratio).toBeLessThan(1);
    expect(r2.cost_usd.total).toBeCloseTo(2 * r.cost_usd.total, -3);
  });
  test("no window when the model cannot train", () => {
    const one = preset("ref_100kw");
    const r = evaluateScenario(one, catalog);
    if (r.workload.train_days === null) expect(r.limits.some((l) => l.id === "training_window")).toBe(false);
  });
});

describe("solar wing count", () => {
  test("eight wings is the most one satellite may carry", () => {
    const sc = preset("ref_100kw");
    sc.satellite.solar_wings = 12;
    const r = evaluateScenario(sc, catalog);
    const w = r.limits.find((l) => l.id === "solar_wing_count")!;
    expect(w.limit).toBe(catalog.limits.max_solar_wings);
    expect(w.ratio).toBeCloseTo(1.5, 9);
    expect(verdict(r, "beyond_heritage").blocking).toContain("solar_wing_count");
    sc.satellite.solar_wings = 8;
    expect(evaluateScenario(sc, catalog).limits.find((l) => l.id === "solar_wing_count")!.ratio).toBe(1);
  });
  test("the scaling walls grow a satellite with exactly the maximum wing count", () => {
    const sc = preset("ref_100kw");
    const walls = scalingWalls(sc, catalog);
    expect(walls.find((w) => w.id === "solar_wing_count")).toBeUndefined();
    const first = firstHardWall(walls)!;
    expect(first.id).toBe("solar_wing_stiffness");
    // The same wall, computed by hand with the satellite already at eight wings, is where it was.
    const eight = { ...structuredClone(sc), satellite: { ...sc.satellite, solar_wings: catalog.limits.max_solar_wings! } };
    expect(firstHardWall(scalingWalls(eight, catalog))!.max_power_kw).toBeCloseTo(first.max_power_kw!, 6);
  });
  test("presets fly at most eight wings; an older design with more still loads and shows the limit", () => {
    for (const p of presets) expect(p.satellite.solar_wings, p.id).toBeLessThanOrEqual(catalog.limits.max_solar_wings!);
    const old = preset("biggest_starship");
    old.satellite.solar_wings = 12;
    expect(evaluateScenario(old, catalog).limits.find((l) => l.id === "solar_wing_count")!.ratio).toBeCloseTo(1.5, 9);
  });
  test("eight wings, the cap reached, is not 'near a limit': it sorts below the others until exceeded", () => {
    const sc = preset("ref_100kw");
    sc.satellite.solar_wings = catalog.limits.max_solar_wings!;
    const at = evaluateScenario(sc, catalog).limits;
    const w = at.find((l) => l.id === "solar_wing_count")!;
    expect(w.cap).toBe(true);
    expect(closeness(w)).toBe(0);
    expect(at[0].id).not.toBe("solar_wing_count");
    expect(at.at(-1)!.id).toBe("solar_wing_count");
    sc.satellite.solar_wings = catalog.limits.max_solar_wings! + 1;
    const over = evaluateScenario(sc, catalog).limits.find((l) => l.id === "solar_wing_count")!;
    expect(closeness(over)).toBe(over.ratio);
  });
});

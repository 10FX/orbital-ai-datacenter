import { expect, test } from "vitest";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { assemblyReason, maxLineRadiatorK, MAX_WINGS, stationFromScenario, stiffnessAtMaxWings } from "./fromScenario";

const ref = (gpus: number) => {
  const sc = structuredClone(presets.find((p) => p.id === "ref_100kw")!);
  sc.satellite.gpu_count = gpus;
  return sc;
};
const ratioIn = (rs: { checks: { id: string; ratio: number }[] }, id: string) => rs.checks.find((c) => c.id === id)?.ratio ?? 0;

test("a small satellite stays a satellite", () => {
  expect(assemblyReason(evaluateScenario(ref(35), catalog), 2, ref(35).satellite.solar)).toBeNull();
});

test.each([1600, 8000])("%i GPUs become trusses of modules that each fit one launch, with at most 8 wings a power segment", (gpus) => {
  const sc = ref(gpus);
  expect(assemblyReason(evaluateScenario(sc, catalog), sc.satellite.solar_wings, sc.satellite.solar)).not.toBeNull();
  const b = stationFromScenario(sc, catalog);
  for (const r of b.results)
    for (const id of ["module_launch", "module_length", "power_balance", "heat_balance", "wing_mode", "truss_mode", "solar_wing_count", "junction"]) expect(ratioIn(r, id), id).toBeLessThanOrEqual(1);
  expect(b.wings).toBeLessThanOrEqual(MAX_WINGS);
  for (const a of b.trusses) for (const m of a.modules) if (m.kind === "power") expect(2 * (m.wing_pairs ?? 1)).toBeLessThanOrEqual(MAX_WINGS);
  expect(Math.abs(b.merged.gpus - gpus)).toBeLessThanOrEqual(b.computeModules);
});

test("a 4.5 MW station closes every physical check, cross truss included", () => {
  const b = stationFromScenario(ref(1600), catalog);
  expect(b.merged.checks.filter((c) => c.ratio > 1 && !c.soft).map((c) => c.id)).toEqual([]);
});

test("a big station is not capped at 12 trusses: the cross truss joining them is what stops it", () => {
  const b = stationFromScenario(ref(30000), catalog);
  expect(b.trusses.length).toBeGreaterThan(12);
  for (const r of b.results) expect(ratioIn(r, "truss_mode")).toBeLessThanOrEqual(1);
  expect(ratioIn(b.merged, "cross_truss_mode")).toBeGreaterThan(1);
  // Identical trusses share one evaluation: at most two shapes.
  expect(new Set(b.results).size).toBeLessThanOrEqual(2);
});

test("radiators run cool enough for the fluid line to the radiator segments", () => {
  const sc = ref(1600);
  sc.satellite.radiator_temp_k = 370;
  const b = stationFromScenario(sc, catalog);
  expect(b.radiatorK).toBeCloseTo(maxLineRadiatorK(sc.satellite.gpu, catalog), 9);
  expect(ratioIn(b.merged, "junction")).toBeLessThanOrEqual(1 + 1e-9);
});

test("an older design asking for more than 8 wings a segment loads and shows the wing rule", () => {
  const sc = ref(1600);
  sc.satellite.solar_wings = 20;
  const b = stationFromScenario(sc, catalog);
  expect(b.wings).toBe(20);
  expect(ratioIn(b.merged, "solar_wing_count")).toBeCloseTo(20 / MAX_WINGS, 9);
});

test("the wing-count rescaling follows the chosen part's stiffness law", () => {
  const id = catalog.solar[0].id;
  // n = 1: ratio scales as √(wings / 8); a part without the exponent keeps 1/L² (ratio × wings / 8).
  expect(stiffnessAtMaxWings(3, 2, id)).toBeCloseTo(3 * Math.sqrt(2 / MAX_WINGS));
  expect(stiffnessAtMaxWings(3, 2, "unknown_custom")).toBeCloseTo((3 * 2) / MAX_WINGS);
});

import { expect, test } from "vitest";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { assemblyReason, MAX_WINGS, stationFromScenario, stiffnessAtMaxWings } from "./fromScenario";

const ref = (gpus: number) => {
  const sc = structuredClone(presets.find((p) => p.id === "ref_100kw")!);
  sc.satellite.gpu_count = gpus;
  return sc;
};

test("a small satellite stays a satellite", () => {
  expect(assemblyReason(evaluateScenario(ref(35), catalog), 2, ref(35).satellite.solar)).toBeNull();
});

test.each([1600, 8000])("%i GPUs become a station of modules that each fit one launch", (gpus) => {
  const sc = ref(gpus);
  expect(assemblyReason(evaluateScenario(sc, catalog), sc.satellite.solar_wings, sc.satellite.solar)).not.toBeNull();
  const b = stationFromScenario(sc, catalog);
  const ratio = (id: string) => b.merged.checks.find((c) => c.id === id)?.ratio ?? 0;
  for (const id of ["module_launch", "module_length", "power_balance", "heat_balance", "wing_mode", "truss_mode"]) expect(ratio(id), id).toBeLessThanOrEqual(1);
  expect(Math.abs(b.merged.gpus - gpus)).toBeLessThanOrEqual(b.trusses.length * b.computeModules);
});

test("past ~12 parallel trusses the station hits a real wall instead of growing forever", () => {
  const b = stationFromScenario(ref(30000), catalog);
  expect(b.trusses.length).toBe(12);
  expect(b.merged.checks.some((c) => c.ratio > 1)).toBe(true);
});

test("the wing-count rescaling follows the chosen part's stiffness law", () => {
  const id = catalog.solar[0].id;
  // n = 1: ratio scales as √(wings / 8); a part without the exponent keeps 1/L² (ratio × wings / 8).
  expect(stiffnessAtMaxWings(3, 2, id)).toBeCloseTo(3 * Math.sqrt(2 / MAX_WINGS));
  expect(stiffnessAtMaxWings(3, 2, "unknown_custom")).toBeCloseTo((3 * 2) / MAX_WINGS);
});

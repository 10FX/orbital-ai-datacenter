import { expect, test } from "vitest";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { assemblyReason, stationFromScenario } from "./fromScenario";

const ref = (gpus: number) => {
  const sc = structuredClone(presets.find((p) => p.id === "ref_100kw")!);
  sc.satellite.gpu_count = gpus;
  return sc;
};

test("a small satellite stays a satellite", () => {
  expect(assemblyReason(evaluateScenario(ref(35), catalog))).toBeNull();
});

test.each([1600, 8000])("%i GPUs become a station of modules that each fit one launch", (gpus) => {
  const sc = ref(gpus);
  expect(assemblyReason(evaluateScenario(sc, catalog))).not.toBeNull();
  const b = stationFromScenario(sc, catalog);
  const ratio = (id: string) => b.merged.checks.find((c) => c.id === id)?.ratio ?? 0;
  for (const id of ["module_launch", "module_length", "power_balance", "heat_balance", "wing_mode", "truss_mode"]) expect(ratio(id), id).toBeLessThanOrEqual(1);
  expect(Math.abs(b.merged.gpus - gpus)).toBeLessThanOrEqual(b.trusses.length * b.computeModules);
});

test("past ~12 parallel trusses the station hits a real wall instead of growing forever", () => {
  const b = stationFromScenario(ref(20000), catalog);
  expect(b.trusses.length).toBe(12);
  expect(b.merged.checks.some((c) => c.ratio > 1)).toBe(true);
});

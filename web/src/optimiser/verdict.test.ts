// The three searches (grid here, NSGA-II here, NSGA-II in Python) share one verdict (engine/rules.ts,
// orbitalsim/rules.py): the same design is feasible or blocked by the same limits in all of them.
// `orbitalsim reference` writes the Python verdicts of presets, project designs and 40 designs decoded
// from the announced design space into data/reference_results.json.
import { describe, expect, it } from "vitest";
import reference from "../../../data/reference_results.json";
import { catalog } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { VERDICT_MODES, verdict } from "../engine/rules";
import type { Scenario, VerdictMode } from "../engine/types";
import { candidateOf, type Tech } from "./grid";
import { assess } from "./nsga";

type Cases = Record<string, { scenario: Scenario; verdicts: Record<VerdictMode, { feasible: boolean; blocking: string[] }> }>;
const cases = (reference as unknown as { verdicts: Cases }).verdicts;
const sorted = (xs: string[]) => [...xs].sort();

describe("one verdict for every search", () => {
  it("covers feasible and blocked designs, and designs the heritage mode alone blocks", () => {
    const vs = Object.values(cases);
    expect(vs.length).toBeGreaterThanOrEqual(50);
    expect(vs.some((c) => c.verdicts.heritage.feasible)).toBe(true);
    expect(vs.some((c) => c.verdicts.beyond_heritage.feasible && !c.verdicts.heritage.feasible)).toBe(true);
    expect(vs.some((c) => !c.verdicts.beyond_heritage.feasible)).toBe(true);
  });

  for (const [id, { scenario, verdicts }] of Object.entries(cases)) {
    it(id, () => {
      const r = evaluateScenario(scenario, catalog);
      const tech: Tech = { gpu: scenario.satellite.gpu, solar: scenario.satellite.solar, radiator: scenario.satellite.radiator, launcher: scenario.satellite.launcher, isl: scenario.satellite.isl, satKw: 0 };
      for (const mode of VERDICT_MODES) {
        const want = verdicts[mode];
        const strict = mode === "heritage";
        const v = verdict(r, mode);
        expect(v.feasible, `${mode} engine`).toBe(want.feasible);
        expect(sorted(v.blocking), `${mode} engine`).toEqual(sorted(want.blocking));
        const grid = candidateOf("walker_diloco", tech, scenario, { model: scenario.workload, fleetMw: 1, heritage: strict, merchantOnly: false });
        expect(grid.feasible, `${mode} grid`).toBe(want.feasible);
        expect(sorted(grid.verdict.blocking), `${mode} grid`).toEqual(sorted(want.blocking));
        const nsga = assess(scenario, catalog, strict);
        expect(nsga.feasible, `${mode} NSGA-II`).toBe(want.feasible);
        expect(sorted(nsga.blocking), `${mode} NSGA-II`).toEqual(sorted(want.blocking));
        expect(nsga.violation > 0, `${mode} NSGA-II violation`).toBe(!want.feasible);
      }
    });
  }
});

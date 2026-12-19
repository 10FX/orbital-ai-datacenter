// The robust picks are written by the Python engine (engine/src/orbitalsim/robust.py, MODEL.md §25).
// The TypeScript Monte-Carlo, run on the same seed and draws, must find the same success frequencies.
import { describe, expect, it } from "vitest";
import pareto from "../../../data/pareto_frontier.json";
import { catalog } from "../engine/catalog";
import { monteCarlo } from "../engine/montecarlo";
import type { ReadinessMode, VerdictMode } from "../engine/types";
import { designScenario, robustDesign, type ParetoData } from "./pareto";

const data = pareto as unknown as ParetoData;

describe("robust picks agree across engines", () => {
  for (const [ready, r] of Object.entries(data.readiness)) {
    for (const [mode, m] of Object.entries(r!.modes)) {
      it(`${ready} / ${mode}`, () => {
        const rb = m.robust;
        expect(rb, "pareto_frontier.json has no robust block: run `orbitalsim robust`").toBeTruthy();
        for (const p of rb!.picks) {
          for (const e of [p.central, p.robust, p.middle]) {
            if (!e) continue;
            const des = robustDesign(m, e.index)!;
            const sc = designScenario(data, des);
            const { summary } = monteCarlo(sc, catalog, { n: rb!.n, seed: rb!.seed, deadline: p.days, mode: mode as VerdictMode });
            expect(summary.success, `${ready as ReadinessMode}/${mode} ≤ ${p.days} d, design ${e.index}`).toBeCloseTo(e.success, 6);
          }
        }
      });
    }
  }
});

import { describe, expect, it } from "vitest";
import { CASES, projectCandidates, runCase, type GridQuery } from "./grid";

const q: GridQuery = { model: "frontier_closed_2026", fleetMw: 30, heritage: true, merchantOnly: true };

describe("grid optimiser", () => {
  it("covers every case and finds a feasible station + DiLoCo design for a GPT-6 class run", () => {
    const t = performance.now();
    const res = CASES.map((c) => runCase(c, q));
    console.log("ms", Math.round(performance.now() - t), res.map((r) => `${r.case} ${r.evaluated}/${r.feasible} ${r.best.days?.metrics.days?.toFixed(0)}d ${r.best.days?.tech.gpu} ${r.best.days?.node_kw.toFixed(0)}kW x${r.best.days?.nodes} | closest ${r.closest?.wall?.id}`));
    const st = res.find((r) => r.case === "stations_diloco")!;
    expect(st.feasible).toBeGreaterThan(0);
    expect(st.best.days!.metrics.days!).toBeLessThan(400);
    // A synchronous walker constellation of separate satellites is blocked by the lasers.
    const sync = res.find((r) => r.case === "walker_sync")!;
    expect(sync.best.days === null || sync.best.days.metrics.days! > st.best.days!.metrics.days!).toBe(true);
  }, 60000);

  it("rebuilds known projects at the same fleet power", () => {
    const ps = projectCandidates(q);
    expect(ps.length).toBeGreaterThan(2);
    for (const p of ps) expect(p.metrics.w_per_kusd).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from "vitest";
import { catalog, presets } from "./catalog";
import { evaluateScenario } from "./scenario";

describe("hand-set parts", () => {
  it("a zero solar array or radiator is an undersized part, not auto", () => {
    const sc = structuredClone(presets.find((p) => p.id === "ref_100kw")!);
    sc.satellite.solar_kw = 0;
    sc.satellite.radiator_m2 = 0;
    const r = evaluateScenario(sc, catalog);
    expect(r.sat.sizing.solar_kw.auto).toBe(false);
    expect(r.sat.sizing.radiator_m2.auto).toBe(false);
    expect(Number.isFinite(r.sat.thermal.junction_k)).toBe(true);
    const lim = Object.fromEntries(r.limits.map((l) => [l.id, l.ratio]));
    expect(lim.junction_temp).toBeGreaterThan(1);
    expect(lim.power_supply).toBeGreaterThan(1);
  });
});

import { describe, expect, it } from "vitest";
import { catalog } from "../catalog";
import { removeCustom, saveCustom, type Part } from "../custom";
import { evaluateScenario } from "../scenario";
import { presets } from "../catalog";
import { CATEGORIES, type Item } from "../../pages/componentSpecs";
import { editFields, getPath, setPath } from "../../pages/customFields";

describe("custom parts", () => {
  it("every group has a most advanced part and a form covering all its figures", () => {
    for (const cat of CATEGORIES) {
      const best = cat.best(cat.items());
      expect(cat.items()).toContain(best);
      const fields = editFields(cat, best);
      expect(fields.length).toBeGreaterThan(2);
      for (const fd of fields) expect(getPath(best, fd.path)).not.toBeUndefined();
    }
  });

  it("nested figures are edited without touching the original", () => {
    const gpu = catalog.gpus[0] as unknown as Item;
    const out = setPath(gpu, "see.sdc_rad_per_event", 1);
    expect(getPath(out, "see.sdc_rad_per_event")).toBe(1);
    expect(getPath(gpu, "see.sdc_rad_per_event")).not.toBe(1);
    const isl = catalog.isl_terminals[0] as unknown as Item;
    const out2 = setPath(isl, "dims_m.1", 0.5);
    expect(Array.isArray(out2.dims_m)).toBe(true);
    expect(out2.dims_m).toEqual([(isl.dims_m as number[])[0], 0.5, (isl.dims_m as number[])[2]]);
  });

  it("a saved part is used by the engine, and a deleted one falls back", () => {
    const cat = CATEGORIES.find((c) => c.list === "gpus")!;
    const best = cat.best(cat.items());
    const part = saveCustom(catalog, "gpus", { ...best, id: "custom-test-gpu", name: "Test GPU", pflops_fp8: (best.pflops_fp8 as number) * 2 } as Part);
    expect(catalog.gpus.some((g) => g.id === part.id)).toBe(true);
    const base = presets[0];
    const sc = { ...base, satellite: { ...base.satellite, gpu: part.id } };
    expect(evaluateScenario(sc, catalog).sat.mass_kg.total).toBeGreaterThan(0);
    removeCustom(catalog, "gpus", part.id);
    expect(catalog.gpus.some((g) => g.id === part.id)).toBe(false);
    expect(() => evaluateScenario(sc, catalog)).not.toThrow();
  });
});

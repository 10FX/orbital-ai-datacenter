import { expect,test } from "vitest";
import { presets } from "../engine/catalog";
import { MAX_DRAWN } from "../assembly/fromScenario";
import { assemblyView } from "./assemblyView";

test("the orbit magnifier frames every visible truss and reuses the same model", () => {
  const sc = structuredClone(presets.find(p=>p.id==="ref_100kw")!);
  sc.satellite.gpu_count = 8000;
  const view = assemblyView(sc);
  expect(assemblyView(sc)).toBe(view);
  expect(view.items.length).toBeGreaterThan(1);
  expect(view.items.length).toBeLessThanOrEqual(MAX_DRAWN);
  for(const {r} of view.items) {
    const core = r.com.core_x!;
    expect(view.span/2).toBeGreaterThanOrEqual(Math.max(core,r.length_m-core));
    for (const m of r.modules) {
      expect(view.span/2).toBeGreaterThanOrEqual((view.items.length-1)*view.pitch/2+m.wing_len_m);
    }
  }
});

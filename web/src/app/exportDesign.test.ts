import { describe, expect, it } from "vitest";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { designCsv, importJson } from "./exportDesign";

describe("design files", () => {
  const sc = { ...presets[0], name: 'Ref, "quoted"' };
  it("CSV has the key figures, every limit and the mass breakdown", () => {
    const r = evaluateScenario(sc, catalog);
    const csv = designCsv(sc, r).trim().split("\n");
    expect(csv[0]).toBe("section,item,value,limit,unit,ratio");
    expect(csv.filter((l) => l.startsWith("limit,")).length).toBe(r.limits.length);
    expect(csv.some((l) => l.startsWith("mass,compute,"))).toBe(true);
    expect(csv[1]).toBe('design,name,"Ref, ""quoted""",,,');
  });
  it("JSON round-trips and rejects other files", async () => {
    const file = (s: string) => ({ text: async () => s }) as unknown as File;
    const back = await importJson(file(JSON.stringify({ format: "orbital-design", version: 1, scenario: sc })));
    expect(back.satellite.gpu).toBe(sc.satellite.gpu);
    await expect(importJson(file('{"hello":1}'))).rejects.toThrow();
    await expect(importJson(file('{"satellite":{},"fleet":{},"node":{}}'))).rejects.toThrow();
  });
});

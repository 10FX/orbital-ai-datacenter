import { describe, expect, it } from "vitest";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { CATALOG_FINGERPRINT, CATALOG_VERSION, ENGINE_VERSION } from "../engine/version";
import { designCsv, designFile, importJson, readDesignFile } from "./exportDesign";
import { readShareHash, readSharePayload, shareHash } from "./share";

const file = (s: string) => ({ text: async () => s }) as unknown as File;

describe("design files", () => {
  const sc = { ...presets[0], name: 'Ref, "quoted"' };
  it("CSV has the key figures, every limit, the mass breakdown and what it was computed with", () => {
    const r = evaluateScenario(sc, catalog);
    const csv = designCsv(sc, r, { launch_price: 0.5 }).trim().split("\n");
    expect(csv[0]).toBe("section,item,value,limit,unit,ratio");
    expect(csv.filter((l) => l.startsWith("limit,")).length).toBe(r.limits.length);
    expect(csv.some((l) => l.startsWith("mass,compute,"))).toBe(true);
    expect(csv[1]).toBe('design,name,"Ref, ""quoted""",,,');
    expect(csv).toContain(`computed with,catalogue fingerprint,${CATALOG_FINGERPRINT},,,`);
    expect(csv).toContain(`computed with,catalogue version,${CATALOG_VERSION},,,`);
    expect(csv).toContain("computed with,assumption launch_price,0.5,,x published,");
  });
  it("version 1 files and bare scenarios still import", async () => {
    const back = await importJson(file(JSON.stringify({ format: "orbital-design", version: 1, scenario: sc })));
    expect(back.satellite.gpu).toBe(sc.satellite.gpu);
    const v1 = await readDesignFile(file(JSON.stringify({ format: "orbital-design", version: 1, scenario: sc })));
    expect(v1.stamp).toBeNull();
    expect(v1.catalogChanged).toBe(false);
    expect((await importJson(file(JSON.stringify(sc)))).satellite.gpu).toBe(sc.satellite.gpu);
    await expect(importJson(file('{"hello":1}'))).rejects.toThrow();
    await expect(importJson(file('{"satellite":{},"fleet":{},"node":{}}'))).rejects.toThrow();
  });
  it("version 2 round-trips with its stamp and assumptions", async () => {
    const f = designFile(sc, { launch_price: 0.8 });
    expect(f.version).toBe(2);
    expect(f.catalog).toEqual({ version: CATALOG_VERSION, fingerprint: CATALOG_FINGERPRINT });
    expect(f.engine).toBe(ENGINE_VERSION);
    expect(f.custom_parts).toBeUndefined();
    const back = await readDesignFile(file(JSON.stringify(f)));
    expect(back.scenario).toEqual(sc);
    expect(back.stamp).toEqual({ catalog: f.catalog, engine: f.engine });
    expect(back.assumptions).toEqual({ launch_price: 0.8 });
    expect(back.catalogChanged).toBe(false);
    expect(designFile(sc, {}).assumptions).toBeUndefined();
  });
  it("a file computed with another catalogue imports and says so", async () => {
    const f = { ...designFile(sc, {}), catalog: { version: "1.9", fingerprint: "0123456789ab" } };
    const back = await readDesignFile(file(JSON.stringify(f)));
    expect(back.scenario.satellite.gpu).toBe(sc.satellite.gpu);
    expect(back.catalogChanged).toBe(true);
  });
});

describe("shared links", () => {
  const sc = presets[0];
  it("carry the catalogue fingerprint and give back the scenario without it", () => {
    const h = shareHash(sc);
    expect(h.startsWith("#s=")).toBe(true);
    const back = readShareHash(h)!;
    expect(back.fingerprint).toBe(CATALOG_FINGERPRINT);
    expect(back.scenario).toEqual(sc);
  });
  it("links made before the stamp still open", () => {
    const old = btoa(encodeURIComponent(JSON.stringify(sc)));
    expect(readShareHash(`#s=${old}`)).toEqual({ scenario: sc, fingerprint: null });
    expect(readSharePayload("not base64!")).toBeNull();
    expect(readShareHash("#o=abc")).toBeNull();
  });
});

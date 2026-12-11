// Data quality: every figure points to a source that exists, every id is unique,
// and every known project's reconstructed design runs through the engine.
import { describe, expect, test } from "vitest";
import { catalog, presets, projectSources, projects } from "../catalog";
import { evaluateScenario } from "../scenario";

const lists = ["gpus", "hosts", "solar", "radiators", "batteries", "pmad", "isl_terminals", "downlinks", "adcs", "avionics", "thrusters", "launchers", "models"] as const;

describe("catalogue", () => {
  test("ids are unique within each list", () => {
    for (const k of lists) {
      const ids = (catalog[k] as { id: string }[]).map((x) => x.id);
      expect(new Set(ids).size, k).toBe(ids.length);
    }
  });
  test("every source id exists", () => {
    for (const k of lists) {
      for (const item of catalog[k] as { id: string; sources?: string[] }[]) {
        for (const s of item.sources ?? []) expect(catalog.sources[s], `${k}/${item.id} -> ${s}`).toBeDefined();
      }
    }
  });
  test("every part says how mature it is (status, TRL, what proves it)", () => {
    const parts = lists.filter((k) => k !== "models");
    const statuses = ["flown", "qualified", "ground", "announced", "concept"];
    for (const k of parts) {
      for (const item of catalog[k] as { id: string; evidence?: { status: string; trl: number; heritage: string; heritage_fr: string } }[]) {
        const e = item.evidence;
        expect(e, `${k}/${item.id}`).toBeDefined();
        expect(statuses, `${k}/${item.id}`).toContain(e!.status);
        expect(e!.trl, `${k}/${item.id}`).toBeGreaterThanOrEqual(1);
        expect(e!.trl, `${k}/${item.id}`).toBeLessThanOrEqual(9);
        if (e!.status === "flown") expect(e!.trl, `${k}/${item.id} flown`).toBeGreaterThanOrEqual(6);
        expect(e!.heritage.length && e!.heritage_fr.length, `${k}/${item.id}`).toBeTruthy();
      }
    }
    for (const k of ["thermal_loop", "structure"] as const) expect(catalog[k].evidence, k).toBeDefined();
  });
  test("every source is dated", () => {
    for (const [id, s] of Object.entries(catalog.sources)) expect(s.date, id).toMatch(/^(checked )?\d{4}(-\d{2}(-\d{2})?)?$/);
  });
  test("every accelerator has a host part", () => {
    for (const g of catalog.gpus) expect(catalog.hosts.find((h) => h.id === g.host), g.id).toBeDefined();
  });
  // The catalogue runs from an on-device model (Qwen4 35B-A3B, ~6e23) to the next frontier.
  test("models: training FLOPs are those of 2026 (5e23 to 2e28)", () => {
    for (const m of catalog.models) {
      const flops = 6 * m.params_t * 1e12 * m.active_fraction * m.tokens_t * 1e12;
      expect(flops, m.id).toBeGreaterThan(5e23);
      expect(flops, m.id).toBeLessThan(2e28);
    }
  });
  test("presets train a model of the catalogue", () => {
    for (const p of presets) expect(catalog.models.find((m) => m.id === p.workload), p.id).toBeDefined();
  });
});

describe("known projects", () => {
  test("sources exist", () => {
    for (const p of projects) for (const s of p.sources) expect(projectSources[s], `${p.id} -> ${s}`).toBeDefined();
  });
  for (const p of projects.filter((x) => x.design)) {
    test(`${p.id} evaluates`, () => {
      const r = evaluateScenario(p.design!, catalog);
      expect(Number.isFinite(r.sat.mass_kg.total)).toBe(true);
      expect(r.sat.power.compute_kw).toBeGreaterThan(0);
    });
  }
  test("SpaceX AI1 reconstruction lands near its published ~140 kW", () => {
    const r = evaluateScenario(projects.find((p) => p.id === "spacex_ai1")!.design!, catalog);
    expect(r.sat.power.compute_kw).toBeGreaterThan(120);
    expect(r.sat.power.compute_kw).toBeLessThan(160);
  });
});

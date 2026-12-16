// The validation bench runs, cites real sources, and its verdicts only change on purpose.
import { describe, expect, test } from "vitest";
import { catalog } from "../engine/catalog";
import { runBench } from "./benchmarks";

const results = runBench();

describe("validation bench", () => {
  test("every case computes and cites existing sources", () => {
    for (const r of results) {
      expect(Number.isFinite(r.value), r.id).toBe(true);
      expect(r.reality, r.id).toBeGreaterThan(0);
      expect(r.sources.length, r.id).toBeGreaterThan(0);
      for (const s of r.sources) expect(catalog.sources[s], `${r.id} -> ${s}`).toBeDefined();
    }
  });
  test("ids are unique", () => {
    expect(new Set(results.map((r) => r.id)).size).toBe(results.length);
  });
  // If the engine or the catalogue changes a verdict, update this list and the page text with it.
  test("verdicts", () => {
    expect(Object.fromEntries(results.map((r) => [r.id, r.verdict]))).toEqual({
      iss_period: "match",
      iss_radiator_flux: "pessimistic",
      iss_radiator_mass: "optimistic",
      irosa_power_density: "calibrated",
      rosa_first_mode: "calibrated",
      iss_wing_first_mode: "match",
      starcloud1_mass: "pessimistic",
      suncatcher_tpus: "match",
      ai1_radiator: "pessimistic",
      solar_open_throughput: "optimistic",
      mfu_best_runs: "match",
      dp_sync_bandwidth: "calibrated",
      diloco_bandwidth: "match",
      laser_rate: "pessimistic",
    });
  });
});

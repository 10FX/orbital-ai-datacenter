// The Results search: limits as ranges (ranges.ts) agree with the growth walls, every ranked
// design passes the shared verdict, fleets stay inside the budget, the largest model trains in time.
import { describe, expect, it } from "vitest";
import { catalog, presets, projects } from "../engine/catalog";
import { evaluateScenario, firstHardWall, scalingWalls } from "../engine/scenario";
import { verdict } from "../engine/rules";
import { satelliteBand, satOk, withGpus } from "./ranges";
import { rankBy, searchBiggest, searchFleets, searchSatellites, usdPerKwh, type ResultsQuery } from "./results";

const ref = presets.find((p) => p.id === "ref_100kw")!;
const eight = { ...ref, satellite: { ...ref.satellite, solar_wings: catalog.limits.max_solar_wings ?? 8 } };
const q: ResultsQuery = { model: "frontier_closed_2026", budgetUsd: 30e9, heritage: false, merchantOnly: true, futureLaunch: false, readiness: "announced" };

describe("limits as ranges", () => {
  it("caps a satellite where the growth walls put its first physical wall", () => {
    const band = satelliteBand(eight, catalog, "beyond_heritage");
    const wall = firstHardWall(scalingWalls(eight, catalog))!;
    expect(band.cap).toBe(wall.id);
    expect(Math.abs(band.hi_gpus! - wall.max_size!)).toBeLessThanOrEqual(1);
  });

  it("finds floors too, and every size inside the band passes", () => {
    const band = satelliteBand(eight, catalog, "beyond_heritage");
    expect(band.lo_gpus).toBeGreaterThanOrEqual(1);
    for (const n of [band.lo_gpus!, Math.round((band.lo_gpus! + band.hi_gpus!) / 2), band.hi_gpus!])
      expect(satOk(evaluateScenario(withGpus(eight, n), catalog), "beyond_heritage")).toBe(true);
    expect(satOk(evaluateScenario(withGpus(eight, band.hi_gpus! + 1), catalog), "beyond_heritage")).toBe(false);
  });

  it("names the limit that rules a design out at every size", () => {
    const body = { ...eight, satellite: { ...eight.satellite, radiator: "single_sided" } };
    const band = satelliteBand(body, catalog, "beyond_heritage");
    expect(band.lo_gpus).toBeNull();
    expect(band.ranges.some((r) => r.never)).toBe(true);
  });
});

describe("rankings", () => {
  const sats = searchSatellites({ ...ref, workload: q.model }, catalog, q, projects);
  const fleets = searchFleets(sats.ranked, catalog, q);

  it("ranks passing satellites by cost per kWh, cheapest first", () => {
    const ok = sats.ranked.filter((s) => s.feasible);
    expect(ok.length).toBeGreaterThan(3);
    for (let i = 1; i < ok.length; i++) expect(ok[i].usd_per_kwh).toBeGreaterThanOrEqual(ok[i - 1].usd_per_kwh);
    for (const s of ok.filter((x) => !x.project)) expect(satOk(evaluateScenario(s.scenario, catalog), "beyond_heritage")).toBe(true);
    // Space costs more than the ground, but not absurdly so for the best design.
    expect(ok[0].usd_per_kwh).toBeGreaterThan(sats.ground_usd_per_kwh);
    expect(ok[0].usd_per_kwh).toBeLessThan(20 * sats.ground_usd_per_kwh);
    expect(usdPerKwh(catalog.economics.ground_usd_per_mw_20y)).toBeCloseTo(sats.ground_usd_per_kwh, 9);
  });

  it("keeps every fleet within the budget and the shared verdict", () => {
    expect(fleets.fastest.length).toBeGreaterThan(0);
    for (const f of [...fleets.fastest, ...fleets.cheapest]) {
      const r = evaluateScenario(f.scenario, catalog);
      expect(verdict(r, "beyond_heritage").feasible).toBe(true);
      expect(r.cost_usd.total).toBeLessThanOrEqual(q.budgetUsd);
      expect(r.workload.train_days).toBeCloseTo(f.days, 6);
    }
    for (const f of fleets.cheapest) expect(f.days).toBeLessThanOrEqual(fleets.max_days);
  });

  it("says why a frontier model cannot fly on separate satellites", () => {
    const c = fleets.ruled_out.find((x) => x.arch === "constellation_diloco");
    expect(c?.limit.id).toBe("model_fit");
    expect(c!.detail!.min_kw).toBeGreaterThan(c!.detail!.max_kw!);
  });

  it("grows the model until the run takes three months", () => {
    const big = searchBiggest(fleets.fastest, sats.ranked, catalog, q, 90, 2);
    expect(big.length).toBeGreaterThan(0);
    for (const b of big) {
      expect(b.pick.days).toBeLessThanOrEqual(90);
      expect(b.scale).toBeGreaterThan(0);
    }
  });

  it("breaks near-ties on cost", () => {
    const xs = [{ d: 100, c: 9 }, { d: 102, c: 5 }, { d: 150, c: 1 }];
    expect(rankBy(xs, (x) => x.d, (x) => x.c).map((x) => x.c)).toEqual([5, 9, 1]);
  });
});

// The Monte-Carlo must give the same draws and results as the Python engine (orbitalsim/montecarlo.py):
// `orbitalsim reference` writes 40 draws (seed 1) of three presets into data/reference_results.json.
import { describe, expect, it } from "vitest";
import reference from "../../../../data/reference_results.json";
import { KNOBS, withAssumptions } from "../assumptions";
import { catalog, presets } from "../catalog";
import { drawKnobs, logTriangular, MC_OUTPUTS, monteCarlo, mulberry32, normCdf, quantile, spearman, wallMonteCarlo } from "../montecarlo";
import { evaluateScenario } from "../scenario";
import type { Scenario } from "../types";

type Ref = Record<string, { n: number; seed: number; success: number; draws: { knobs: Record<string, number>; out: Record<string, number | null>; feasible: boolean; blocking: string[] }[] }>;
const ref = (reference as unknown as { montecarlo: Ref }).montecarlo;
const close = (a: number | null, b: number | null, tol: number) => (a === null || b === null ? a === b : Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)));

describe("Monte-Carlo building blocks", () => {
  it("mulberry32(1) gives the same first numbers as the Python port", () => {
    const r = mulberry32(1);
    expect([r.u32(), r.u32(), r.u32(), r.u32(), r.u32()]).toEqual([2693262067, 11749833, 2265367787, 4213581821, 4159151403]);
  });
  it("normal CDF and log-triangular law", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 7);
    expect(normCdf(1.959964)).toBeCloseTo(0.975, 6);
    for (const k of KNOBS) {
      expect(logTriangular(0, k.low, k.high)).toBeCloseTo(k.low, 9);
      expect(logTriangular(1, k.low, k.high)).toBeCloseTo(k.high, 9);
      // Mode at 1: the catalogue value sits at the CDF's kink.
      expect(logTriangular(Math.log(k.low) / (Math.log(k.low) - Math.log(k.high)), k.low, k.high)).toBeCloseTo(1, 9);
    }
  });
  it("draws stay in range and the grouped knobs correlate as declared", () => {
    const d = drawKnobs(catalog, 2000, 7);
    for (const k of KNOBS) for (const x of d) expect(x[k.id] >= k.low - 1e-12 && x[k.id] <= k.high + 1e-12).toBe(true);
    const rho = (a: string, b: string) => spearman(d.map((x) => x[a]), d.map((x) => x[b]));
    expect(rho("radiation_errors", "gpu_failures")).toBeGreaterThan(0.35);
    expect(rho("atmosphere", "debris_flux")).toBeLessThan(-0.15);
    expect(Math.abs(rho("launch_price", "gpu_price"))).toBeLessThan(0.08);
  });
  it("quantiles treat runs that cannot happen as beyond every finite one", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, Infinity], 0.5)).toBe(2);
    expect(quantile([1, 2, Infinity], 0.95)).toBeNull();
  });
  it("one draw of the Monte-Carlo is the engine under those multipliers", () => {
    const sc = presets.find((p) => p.id === "hybrid_diloco")! as Scenario;
    const before = JSON.stringify(catalog);
    const { draws } = monteCarlo(sc, catalog, { n: 3, seed: 5 });
    expect(JSON.stringify(catalog)).toBe(before);
    const r = evaluateScenario(sc, withAssumptions(catalog, draws[2].knobs));
    expect(draws[2].out.cost_usd).toBe(r.cost_usd.total);
  });
});

describe("same draws and results as the Python engine", () => {
  it("covers three presets", () => expect(Object.keys(ref).sort()).toEqual(["hybrid_diloco", "ref_100kw", "station_100mw"]));
  for (const [id, want] of Object.entries(ref))
    it(id, () => {
      const sc = presets.find((p) => p.id === id)! as Scenario;
      const { draws, summary } = monteCarlo(sc, catalog, { n: want.n, seed: want.seed });
      want.draws.forEach((w, i) => {
        for (const k of KNOBS) expect(close(draws[i].knobs[k.id], w.knobs[k.id], 1e-9), `${id} draw ${i} ${k.id}`).toBe(true);
        for (const o of MC_OUTPUTS) expect(close(draws[i].out[o], w.out[o] as number | null, 1e-6), `${id} draw ${i} ${o}: ${draws[i].out[o]} vs ${w.out[o]}`).toBe(true);
        expect(draws[i].feasible, `${id} draw ${i}`).toBe(w.feasible);
        expect([...draws[i].blocking].sort(), `${id} draw ${i}`).toEqual([...w.blocking].sort());
      });
      expect(summary.success).toBeCloseTo(want.success, 12);
    });
});

type WallRef = Record<string, { n: number; seed: number; draws: { wall_kw: number | null; wall_id: string | null }[] }>;
const wallRef = (reference as unknown as { montecarlo_walls: WallRef }).montecarlo_walls;

describe("maximum power of a satellite under the draws, same as Python", () => {
  for (const [id, want] of Object.entries(wallRef))
    it(id, () => {
      const sc = presets.find((p) => p.id === id)! as Scenario;
      const { draws } = wallMonteCarlo(sc, catalog, { n: want.n, seed: want.seed });
      want.draws.forEach((w, i) => {
        expect(draws[i].wall_id, `${id} draw ${i}`).toBe(w.wall_id);
        expect(close(draws[i].wall_kw, w.wall_kw, 1e-6), `${id} draw ${i}: ${draws[i].wall_kw} vs ${w.wall_kw}`).toBe(true);
      });
    }, 30000);
});

describe("performance", () => {
  it("500 draws of the 100 MW assembled satellite", () => {
    const sc = presets.find((p) => p.id === "station_100mw")! as Scenario;
    const t = performance.now();
    monteCarlo(sc, catalog, { n: 500, seed: 1 });
    console.log(`monteCarlo station_100mw n=500: ${Math.round(performance.now() - t)} ms`);
  }, 60000);
});

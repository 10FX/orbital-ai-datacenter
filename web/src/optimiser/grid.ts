// Grid optimiser (Optimiser tab): every combination of catalogue technologies, for
// each architecture case, sized to the same fleet compute power, training only.
// Pure functions so the search can run in a web worker and in tests.
import { catalog, presets, projects } from "../engine/catalog";
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import type { Limit, Scenario } from "../engine/types";

export type CaseId = "walker_sync" | "walker_diloco" | "formation" | "station" | "stations_diloco";
export const CASES: CaseId[] = ["walker_diloco", "walker_sync", "formation", "station", "stations_diloco"];

export type Metric = "days" | "run_cost" | "w_per_kusd" | "kg_per_kw";
export const METRICS: Metric[] = ["days", "run_cost", "w_per_kusd", "kg_per_kw"];
/** Lower is better, except W per k$. */
export const better = (m: Metric, a: number, b: number) => (m === "w_per_kusd" ? a > b : a < b);

export interface GridQuery {
  model: string;
  /** Compute power of the whole fleet, MW. */
  fleetMw: number;
  /** Soft limits (beyond what has flown) count as failures. */
  heritage: boolean;
  /** Leave out chips their makers do not sell. */
  merchantOnly: boolean;
  /** Also try launch prices that are only projected (mid-2030s). */
  futureLaunch?: boolean;
  /** Platform parts (solar, radiators, lasers, launchers) limited to TRL >= 7. */
  provenOnly?: boolean;
}

/** Readiness a platform part needs in the "flight-proven parts" search. */
export const PROVEN_TRL = 7;
const proven = (q: GridQuery) => (x: { evidence?: { trl: number } }) => !q.provenOnly || (x.evidence?.trl ?? 0) >= PROVEN_TRL;

export interface Tech {
  gpu: string; solar: string; radiator: string; launcher: string; isl: string;
  /** Target compute power of one satellite (or one station cell), kW. */
  satKw: number;
}

export interface Metrics {
  days: number | null;
  /** Fleet cost (hardware + launch + operations) for the share of its life the run takes. */
  run_cost: number | null;
  w_per_kusd: number;
  kg_per_kw: number;
}

export interface Candidate {
  case: CaseId;
  tech: Tech;
  scenario: Scenario;
  metrics: Metrics;
  feasible: boolean;
  /** Tightest limit that is over 1 (or the tightest one when everything passes). */
  wall: Pick<Limit, "id" | "label" | "ratio" | "soft"> | null;
  nodes: number;
  node_kw: number;
}

const BASE = presets.find((p) => p.id === "ref_100kw") ?? presets[0];
const SIZES_SAT = [10, 30, 60, 100, 150, 250, 400, 700, 1200, 2400];
const SIZES_CELL = [50, 100, 150, 250];
const STATION_COUNTS = [2, 3, 4, 6, 8, 12, 16];

/** kW of compute one accelerator brings with its host share. */
const kwPerGpu = new Map<string, number>();
function gpuKw(gpu: string): number {
  if (!kwPerGpu.has(gpu)) {
    const r = evaluateScenario({ ...BASE, satellite: { ...BASE.satellite, gpu, gpu_count: 10 } }, catalog);
    kwPerGpu.set(gpu, r.sat.power.compute_kw / 10);
  }
  return kwPerGpu.get(gpu)!;
}

function failing(limits: Limit[], heritage: boolean): Limit[] {
  return limits.filter((l) => l.id !== "budget" && l.ratio > 1 && (heritage || !l.soft));
}

export function metricsOf(r: ScenarioResult, sc: Scenario): Metrics {
  const days = r.workload.train_days;
  const lifeDays = sc.satellite.lifetime_years * 365;
  const kw = r.fleet.power_mw * 1000;
  return {
    days,
    run_cost: days === null ? null : (r.cost_usd.total * days) / lifeDays,
    w_per_kusd: (kw * 1000) / Math.max(1, r.cost_usd.capex / 1000),
    kg_per_kw: kw > 0 ? (r.fleet.mass_t * 1000) / kw : Infinity,
  };
}

export function candidateOf(c: CaseId, tech: Tech, sc: Scenario, q: GridQuery): Candidate {
  const r = evaluateScenario(sc, catalog);
  const fails = failing(r.limits, q.heritage);
  const metrics = metricsOf(r, sc);
  const w = fails[0] ?? r.limits.find((l) => l.id !== "budget") ?? null;
  return {
    case: c, tech, scenario: sc, metrics, nodes: r.fleet.nodes, node_kw: r.node.power_kw,
    feasible: !fails.length && metrics.days !== null,
    wall: w ? { id: w.id, label: w.label, ratio: w.ratio, soft: w.soft } : null,
  };
}

function walker(nodes: number) {
  const planes = Math.max(1, Math.round(nodes / 24));
  return { layout: "walker" as const, planes, per_plane: Math.max(1, Math.ceil(nodes / planes)), phasing: 0, cluster_spacing_km: 1 };
}

/** All scenarios of one case for the query. */
export function* scenarios(c: CaseId, q: GridQuery): Generator<{ tech: Tech; sc: Scenario }> {
  const gpus = catalog.gpus.filter((g) => !q.merchantOnly || g.availability !== "captive").map((g) => g.id);
  const station = c === "station" || c === "stations_diloco";
  const ok = proven(q);
  const isls = catalog.isl_terminals.filter(ok).filter((t) => (c === "formation" ? t.range_km < 50 : t.range_km >= 50)).map((t) => t.id);
  const sizes = station ? SIZES_CELL : SIZES_SAT;
  for (const gpu of gpus)
    for (const solar of catalog.solar.filter(ok).map((x) => x.id))
      for (const radiator of catalog.radiators.filter(ok).map((x) => x.id))
        for (const launcher of catalog.launchers.filter(ok).filter((x) => q.futureLaunch || !x.id.startsWith("future")).map((x) => x.id))
          for (const isl of isls)
            for (const satKw of sizes) {
              const gpu_count = Math.max(1, Math.round(satKw / gpuKw(gpu)));
              const satellite = { ...BASE.satellite, gpu, gpu_count, solar, radiator, launcher, isl, isl_count: c === "formation" ? 8 : 4 };
              const nodeKw = gpu_count * gpuKw(gpu);
              const tech = { gpu, solar, radiator, launcher, isl, satKw };
              const common = { ...BASE, id: undefined, name: undefined, description: undefined, satellite, workload: q.model, budget_usd: 1e15 };
              const total = Math.max(1, Math.round((q.fleetMw * 1000) / nodeKw));
              if (c === "walker_sync" || c === "walker_diloco") {
                yield { tech, sc: { ...common, node: { type: "satellite", cells: 1 }, fleet: walker(total), strategy: c === "walker_sync" ? "sync" : "diloco" } };
              } else if (c === "formation") {
                // ~3 spans apart, the tightest the formation limit allows.
                const one = { ...common, node: { type: "satellite" as const, cells: 1 }, fleet: walker(1), strategy: "sync" as const };
                const span = evaluateScenario(one, catalog).node.span_m;
                yield { tech, sc: { ...common, node: { type: "satellite", cells: 1 }, fleet: { layout: "cluster", planes: 1, per_plane: total, phasing: 0, cluster_spacing_km: Math.max(0.1, (3.1 * span) / 1000) }, strategy: "sync" } };
              } else if (c === "station") {
                yield { tech, sc: { ...common, node: { type: "station", cells: total }, fleet: walker(1), strategy: "diloco" } };
              } else {
                for (const k of STATION_COUNTS) {
                  const cells = Math.max(1, Math.round(total / k));
                  yield { tech, sc: { ...common, node: { type: "station", cells }, fleet: { ...walker(k), layout: "walker", planes: 1, per_plane: k }, strategy: "diloco" } };
                }
              }
            }
}

export interface CaseResult {
  case: CaseId;
  evaluated: number;
  feasible: number;
  /** Best feasible design per metric (null when nothing passes). */
  best: Record<Metric, Candidate | null>;
  /** When nothing passes: the design that comes closest (smallest worst ratio). */
  closest: Candidate | null;
}

function metricValue(c: Candidate, m: Metric): number | null {
  return c.metrics[m];
}

export function runCase(c: CaseId, q: GridQuery): CaseResult {
  const best: Record<Metric, Candidate | null> = { days: null, run_cost: null, w_per_kusd: null, kg_per_kw: null };
  let evaluated = 0, feasible = 0;
  let closest: Candidate | null = null;
  for (const { tech, sc } of scenarios(c, q)) {
    const cand = candidateOf(c, tech, sc, q);
    evaluated++;
    if (!cand.feasible) {
      if (cand.metrics.days !== null && (!closest || (cand.wall?.ratio ?? Infinity) < (closest.wall?.ratio ?? Infinity))) closest = cand;
      continue;
    }
    feasible++;
    for (const m of METRICS) {
      const v = metricValue(cand, m);
      const b = best[m];
      if (v === null) continue;
      if (!b) { best[m] = cand; continue; }
      const w = metricValue(b, m)!;
      // Near-ties (within 0.5 %) go to the cheaper run, then the lighter fleet.
      const tie = Math.abs(v - w) <= 0.005 * Math.abs(w);
      if (tie ? (cand.metrics.run_cost ?? Infinity) < (b.metrics.run_cost ?? Infinity) : better(m, v, w)) best[m] = cand;
    }
  }
  return { case: c, evaluated, feasible, best, closest };
}

/** Known projects that we could rebuild, flown as a fleet of the same total power. */
export function projectCandidates(q: GridQuery): Candidate[] {
  return projects
    .filter((p) => p.design && (!q.merchantOnly || catalog.gpus.find((g) => g.id === p.design!.satellite.gpu)?.availability !== "captive"))
    .map((p) => {
      const d = p.design!;
      const nodeKw = gpuKw(d.satellite.gpu) * d.satellite.gpu_count * (d.node.type === "station" ? d.node.cells : 1);
      const total = Math.max(1, Math.round((q.fleetMw * 1000) / nodeKw));
      const cluster = d.fleet.layout === "cluster";
      const sc: Scenario = {
        ...d, workload: q.model, budget_usd: 1e15, strategy: cluster ? "sync" : "diloco",
        fleet: cluster ? { ...d.fleet, planes: 1, per_plane: total } : walker(total),
      };
      const tech: Tech = { gpu: d.satellite.gpu, solar: d.satellite.solar, radiator: d.satellite.radiator, launcher: d.satellite.launcher, isl: d.satellite.isl, satKw: nodeKw };
      return { ...candidateOf(cluster ? "formation" : "walker_diloco", tech, sc, q), project: p.id } as Candidate & { project: string };
    });
}

/** The design being built, flown as a fleet of the same total power, so it sits next to the best of each case. */
export function designCandidate(design: Scenario, q: GridQuery): Candidate {
  const one = evaluateScenario({ ...design, workload: q.model, fleet: { ...design.fleet, planes: 1, per_plane: 1 } }, catalog);
  const total = Math.max(1, Math.round((q.fleetMw * 1000) / Math.max(1, one.node.power_kw)));
  const cluster = design.fleet.layout === "cluster";
  const sc: Scenario = { ...design, workload: q.model, budget_usd: 1e15, fleet: cluster ? { ...design.fleet, planes: 1, per_plane: total } : walker(total) };
  const s = design.satellite;
  const tech: Tech = { gpu: s.gpu, solar: s.solar, radiator: s.radiator, launcher: s.launcher, isl: s.isl, satKw: one.node.power_kw };
  return candidateOf(cluster ? "formation" : design.node.type === "station" || total <= 16 ? "stations_diloco" : "walker_diloco", tech, sc, q);
}


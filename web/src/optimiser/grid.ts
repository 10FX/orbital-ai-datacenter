// Grid optimiser (Optimiser tab): every combination of catalogue technologies, for
// each architecture case, sized to the same fleet compute power, training only.
// Pure functions so the search can run in a web worker and in tests.
import { catalog, presets, projects } from "../engine/catalog";
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import { allowedIds, verdict, verdictMode, type Verdict } from "../engine/rules";
import type { Limit, ReadinessMode, Scenario } from "../engine/types";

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
  /** The "heritage" verdict mode: flight-experience markers (ISS area and mass) block too. */
  heritage: boolean;
  /** Leave out chips their makers do not sell. */
  merchantOnly: boolean;
  /** Also try launch prices that are only projected (mid-2030s): an economic what-if, added in every readiness mode. */
  futureLaunch?: boolean;
  /** Parts allowed (catalog.rules.readiness): flown, announced (default) or prospective. Applies to every part, GPUs and auxiliaries included. */
  readiness?: ReadinessMode;
  /** @deprecated Older switch: true = "flown". */
  provenOnly?: boolean;
}

/** The readiness mode of a query (older queries: provenOnly true = flown). */
export const readinessOf = (q: GridQuery): ReadinessMode => q.readiness ?? (q.provenOnly ? "flown" : catalog.rules.readiness.default);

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
  /** The shared verdict (engine/rules.ts), the same as both NSGA-II searches. */
  verdict: Verdict;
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
  const v = verdict(r, verdictMode(q.heritage));
  const metrics = metricsOf(r, sc);
  const first = v.blocking.length ? r.limits.find((l) => l.id === v.blocking[0]) : undefined;
  const w: Limit | null = first ?? r.limits.find((l) => l.id !== "budget") ?? null;
  return {
    case: c, tech, scenario: sc, metrics, nodes: r.fleet.nodes, node_kw: r.node.power_kw,
    feasible: v.feasible, verdict: v,
    wall: w ? { id: w.id, label: w.label, ratio: w.ratio, soft: w.soft } : null,
  };
}

function walker(nodes: number) {
  const planes = Math.max(1, Math.round(nodes / 24));
  return { layout: "walker" as const, planes, per_plane: Math.max(1, Math.ceil(nodes / planes)), phasing: 0, cluster_spacing_km: 1 };
}

/** All scenarios of one case for the query. */
export function* scenarios(c: CaseId, q: GridQuery): Generator<{ tech: Tech; sc: Scenario }> {
  // Every part from the readiness mode, auxiliaries included (rules.ts, the same lists as the NSGA-II searches).
  const mode = readinessOf(q);
  const ok = (list: string, search = true) => new Set(allowedIds(catalog, list, mode, search));
  const okGpu = ok("gpus");
  const gpus = catalog.gpus.filter((g) => okGpu.has(g.id) && (!q.merchantOnly || g.availability !== "captive")).map((g) => g.id);
  const station = c === "station" || c === "stations_diloco";
  const okIsl = ok("isl_terminals");
  const isls = catalog.isl_terminals.filter((t) => okIsl.has(t.id)).filter((t) => (c === "formation" ? t.range_km < 50 : t.range_km >= 50)).map((t) => t.id);
  const solars = [...ok("solar")];
  const radiators = [...ok("radiators")];
  // Launch-price scenarios (exclude_from_search) are economic what-ifs, not hardware: the 2030s switch adds them in every readiness mode.
  const prices = catalog.launchers.filter((l) => catalog.rules.readiness.exclude_from_search.includes(l.id)).map((l) => l.id);
  const launchers = [...ok("launchers"), ...(q.futureLaunch ? prices : [])];
  const pmad = [...ok("pmad")][0];
  const thruster = [...ok("thrusters")][0];
  const sizes = station ? SIZES_CELL : SIZES_SAT;
  for (const gpu of gpus)
    for (const solar of solars)
      for (const radiator of radiators)
        for (const launcher of launchers)
          for (const isl of isls)
            for (const satKw of sizes) {
              const gpu_count = Math.max(1, Math.round(satKw / gpuKw(gpu)));
              const satellite = { ...BASE.satellite, gpu, gpu_count, solar, radiator, launcher, isl, isl_count: c === "formation" ? 8 : 4, pmad, thruster };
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


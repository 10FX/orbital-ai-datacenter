// The Results page search, in two stages (MODEL.md §30).
// 1. Satellites: for every combination of parts the readiness mode allows, the band of sizes its
//    limits allow (ranges.ts), the settings that make its kWh cheapest (radiator temperature,
//    altitude, spares, shielding, by coordinate descent), and the size inside the band where the
//    kWh is cheapest. Ranked by cost per kWh of useful compute.
// 2. Fleets: the best satellites flown as constellations, formations or assembled satellites,
//    sized inside a budget: the fastest run, the cheapest run that ends within six months, and
//    the largest model of the same family that trains in three months.
// Pure functions: the page runs them in a web worker (results.worker.ts), tests run them in Node.
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import { allowedIds, verdict, verdictMode } from "../engine/rules";
import { find } from "../engine/catalog";
import type { Catalog, Limit, Model, Project, ReadinessMode, Scenario, VerdictMode } from "../engine/types";
import { logSteps, satelliteBand, satLimits, satOk, withGpus, type Band } from "./ranges";

export interface ResultsQuery {
  model: string;
  /** Total budget of the fleet: hardware, launches and operations over its life, USD. */
  budgetUsd: number;
  /** Flight-experience markers (ISS area and mass, debris) block too. */
  heritage: boolean;
  /** Leave out chips their makers do not sell. */
  merchantOnly: boolean;
  /** Add the projected 2030s launch price (an economic what-if). */
  futureLaunch: boolean;
  readiness: ReadinessMode;
}

/** Hours in a year (365.25 days). */
const HOURS_YR = 8766;
/** USD per kWh of useful compute from a cost per MW over 20 years. */
export const usdPerKwh = (usdPerMw20y: number) => usdPerMw20y / (1000 * 20 * HOURS_YR);

export interface Settings { radiator_temp_k: number; altitude_km: number; spare_gpu_fraction: number; shielding_kg_per_gpu: number }
/** The values the coordinate descent tries for each setting. */
export const SETTING_VALUES: Record<keyof Settings, number[]> = {
  radiator_temp_k: [300, 310, 320, 330, 340, 350, 360],
  altitude_km: [450, 550, 650, 800, 1000],
  spare_gpu_fraction: [0, 0.05, 0.1, 0.2],
  shielding_kg_per_gpu: [0, 1, 2, 4],
};
const START: Settings = { radiator_temp_k: 330, altitude_km: 600, spare_gpu_fraction: 0, shielding_kg_per_gpu: 1 };

export interface SatPick {
  key: string;
  /** One satellite at its best size (a project keeps its own design). */
  scenario: Scenario;
  gpus: number;
  kw: number;
  usd_per_kwh: number;
  usd_per_gpu_hour: number;
  /** Cost per kWh against the ground (BCG 2026 estimate). */
  vs_ground: number;
  mass_t: number;
  /** One launch, or assembled in orbit from several. */
  launches: number;
  band: Band | null;
  /** What stops it growing (the cap of its band), or what blocks it (a project that does not pass). */
  wall: string | null;
  feasible: boolean;
  project?: string;
}

export function parts(cat: Catalog, q: ResultsQuery) {
  const ok = (list: string) => allowedIds(cat, list, q.readiness, true);
  const gpus = ok("gpus").filter((id) => !q.merchantOnly || find(cat.gpus, id).availability !== "captive");
  const prices = cat.launchers.filter((l) => cat.rules.readiness.exclude_from_search.includes(l.id)).map((l) => l.id);
  const isl = ok("isl_terminals");
  return {
    gpus,
    solar: ok("solar"),
    radiators: ok("radiators"),
    launchers: [...ok("launchers"), ...(q.futureLaunch ? prices : [])],
    longIsl: isl.filter((id) => find(cat.isl_terminals, id).range_km >= 50),
    shortIsl: isl.filter((id) => find(cat.isl_terminals, id).range_km < 50),
    pmad: ok("pmad")[0],
    thruster: ok("thrusters")[0],
  };
}

/** Base of every searched design: the reference satellite with the most wings allowed. */
export function baseScenario(base: Scenario, cat: Catalog, q: ResultsQuery): Scenario {
  const p = parts(cat, q);
  const s = { ...base.satellite, solar_wings: cat.limits.max_solar_wings ?? base.satellite.solar_wings };
  if (p.longIsl[0]) s.isl = p.longIsl[0];
  if (p.pmad) s.pmad = p.pmad;
  if (p.thruster) s.thruster = p.thruster;
  delete s.host;
  return { ...base, id: undefined, name: undefined, description: undefined, satellite: s, workload: q.model, budget_usd: 1e15, node: { type: "satellite", cells: 1 }, fleet: { ...base.fleet, planes: 1, per_plane: 1 } };
}

const apply = (sc: Scenario, s: Settings): Scenario => ({ ...sc, satellite: { ...sc.satellite, ...s } });

function pickOf(key: string, sc: Scenario, r: ScenarioResult, band: Band | null, wall: string | null, feasible: boolean): SatPick {
  const kwh = usdPerKwh(r.cost_usd.per_useful_mw_20y);
  const kwPerGpu = r.node.gpus > 0 ? r.node.power_kw / r.node.gpus : 0;
  return {
    key, scenario: sc, gpus: r.node.gpus, kw: r.node.power_kw, usd_per_kwh: kwh, usd_per_gpu_hour: kwh * kwPerGpu,
    vs_ground: r.cost_usd.vs_ground, mass_t: r.node.mass_kg / 1000, launches: r.node.launches, band, wall, feasible,
  };
}

/** Cheapest kWh inside a band: a few sizes from its floor to its cap. */
function bestInBand(sc: Scenario, band: Band, cat: Catalog, mode: VerdictMode, k: number) {
  let best: { n: number; r: ScenarioResult; kwh: number } | null = null;
  for (const n of logSteps(band.lo_gpus!, band.hi_gpus!, k)) {
    const r = evaluateScenario(withGpus(sc, n), cat);
    if (!satOk(r, mode)) continue;
    const kwh = usdPerKwh(r.cost_usd.per_useful_mw_20y);
    if (!best || kwh < best.kwh) best = { n, r, kwh };
  }
  return best;
}

/** One combination of parts: settings by coordinate descent, then the cheapest size in its refined band. */
export function bestSatellite(sc0: Scenario, cat: Catalog, mode: VerdictMode): { sc: Scenario; band: Band; r: ScenarioResult } | { sc: Scenario; band: Band; r: null } {
  let s = { ...START };
  const score = (x: Settings) => {
    const sc = apply(sc0, x);
    const band = satelliteBand(sc, cat, mode, false);
    if (band.lo_gpus === null) return { kwh: Infinity, band };
    const b = bestInBand(sc, band, cat, mode, 6);
    return { kwh: b ? b.kwh : Infinity, band };
  };
  let cur = score(s);
  for (let round = 0; round < 2; round++) {
    let moved = false;
    for (const key of Object.keys(SETTING_VALUES) as (keyof Settings)[]) {
      for (const v of SETTING_VALUES[key]) {
        if (v === s[key]) continue;
        const x = { ...s, [key]: v };
        const t = score(x);
        if (t.kwh < cur.kwh * (1 - 1e-4)) { s = x; cur = t; moved = true; }
      }
    }
    if (!moved) break;
  }
  const sc = apply(sc0, s);
  const band = satelliteBand(sc, cat, mode, true);
  if (band.lo_gpus === null) return { sc, band, r: null };
  const b = bestInBand(sc, band, cat, mode, 9);
  return b ? { sc: withGpus(sc, b.n), band, r: b.r } : { sc, band, r: null };
}

export interface SatSearch {
  /** Satellites that pass, cheapest kWh first. */
  ranked: SatPick[];
  /** Combinations with no size that passes: the limits that rule them out. */
  ruled_out: { key: string; scenario: Scenario; band: Band }[];
  /** Ground reference, USD per kWh. */
  ground_usd_per_kwh: number;
  evaluated: number;
}

export const satKey = (s: Scenario["satellite"]) => [s.gpu, s.solar, s.radiator, s.launcher].join("/");

export function searchSatellites(base: Scenario, cat: Catalog, q: ResultsQuery, projects: Project[] = []): SatSearch {
  const mode = verdictMode(q.heritage);
  const p = parts(cat, q);
  const b0 = baseScenario(base, cat, q);
  const ranked: SatPick[] = [];
  const ruled: SatSearch["ruled_out"] = [];
  let evaluated = 0;
  for (const gpu of p.gpus)
    for (const solar of p.solar)
      for (const radiator of p.radiators)
        for (const launcher of p.launchers) {
          const sc0: Scenario = { ...b0, satellite: { ...b0.satellite, gpu, solar, radiator, launcher } };
          const key = satKey(sc0.satellite);
          const res = bestSatellite(sc0, cat, mode);
          evaluated++;
          if (!res.r) { ruled.push({ key, scenario: res.sc, band: res.band }); continue; }
          ranked.push(pickOf(key, res.sc, res.r, res.band, res.band.cap, true));
        }
  // Known projects, as their makers designed them, on the same scale.
  for (const pr of projects) {
    if (!pr.design) continue;
    if (q.merchantOnly && find(cat.gpus, pr.design.satellite.gpu).availability === "captive") continue;
    const sc: Scenario = { ...pr.design, workload: q.model, budget_usd: 1e15, fleet: { ...pr.design.fleet, planes: 1, per_plane: 1 } };
    const r = evaluateScenario(sc, cat);
    const over = satLimits(r, mode).filter((l) => !(l.ratio <= 1)).sort((a, b) => b.ratio - a.ratio);
    ranked.push({ ...pickOf(`project:${pr.id}`, sc, r, null, over[0]?.id ?? null, !over.length), project: pr.id });
  }
  // Designs that pass first, cheapest kWh first; known projects that do not pass after them.
  ranked.sort((a, b) => Number(b.feasible) - Number(a.feasible) || a.usd_per_kwh - b.usd_per_kwh);
  return { ranked, ruled_out: ruled, ground_usd_per_kwh: usdPerKwh(cat.economics.ground_usd_per_mw_20y), evaluated };
}

// ---- Fleets --------------------------------------------------------------------------------

export type Arch =
  | "constellation_diloco" | "constellation_sync" | "constellation_pipeline" | "formation" | "formation_pipeline"
  | "assembled_diloco" | "assembled_one";
export const ARCHS: Arch[] = [
  "assembled_diloco", "assembled_one", "constellation_diloco", "constellation_sync", "constellation_pipeline", "formation", "formation_pipeline",
];
const NODE_COUNTS = [2, 3, 4, 6, 8, 12, 16, 24, 32];
const ISL_COUNTS = [4, 16];

export interface FleetConfig { arch: Arch; module: string; isl: string; isl_count: number; nodes: number }

export interface FleetPick {
  config: FleetConfig;
  scenario: Scenario;
  nodes: number;
  cells: number;
  node_kw: number;
  fleet_mw: number;
  days: number;
  total_usd: number;
  /** Share of the fleet cost the run uses (over the economic life). */
  run_usd: number;
  /** The blocking limit closest to 1 at this size. */
  wall: Pick<Limit, "id" | "label" | "ratio"> | null;
  /** What stops it growing: the budget, or the limit the next size up breaks (null: not searched). */
  stop: Pick<Limit, "id" | "label" | "ratio"> | null;
}

/** The "limit" of a fleet that the budget stops. */
export const BUDGET_STOP = { id: "budget", label: "Budget", ratio: 1 };

function walker(n: number) {
  const planes = Math.max(1, Math.round(n / 24));
  return { layout: "walker" as const, planes, per_plane: Math.max(1, Math.ceil(n / planes)), phasing: 0, cluster_spacing_km: 1 };
}

/** The scenario of a configuration at size `size` (satellites, or modules per assembled satellite). */
export function fleetScenario(mod: Scenario, c: FleetConfig, size: number, spanM: number): Scenario {
  const sat = { ...mod.satellite, isl: c.isl, isl_count: c.isl_count };
  const common = { ...mod, satellite: sat, budget_usd: 1e15 };
  switch (c.arch) {
    case "constellation_diloco":
    case "constellation_sync":
    case "constellation_pipeline":
      return { ...common, node: { type: "satellite", cells: 1 }, fleet: walker(size), strategy: c.arch === "constellation_sync" ? "sync" : c.arch === "constellation_pipeline" ? "pipeline" : "diloco" };
    case "formation":
    case "formation_pipeline":
      return {
        ...common, node: { type: "satellite", cells: 1 },
        fleet: { layout: "cluster", planes: 1, per_plane: size, phasing: 0, cluster_spacing_km: Math.max(0.1, (3.1 * spanM) / 1000) },
        strategy: c.arch === "formation_pipeline" ? "pipeline" : "sync",
      };
    case "assembled_one":
      return { ...common, node: { type: "station", cells: size }, fleet: walker(1), strategy: "diloco" };
    default:
      return { ...common, node: { type: "station", cells: size }, fleet: { ...walker(c.nodes), planes: 1, per_plane: c.nodes }, strategy: "diloco" };
  }
}

/** Economic life the cost is spread over, years. */
const amortYears = (sc: Scenario, cat: Catalog) => Math.min(sc.satellite.lifetime_years, cat.economics.economic_life_years ?? sc.satellite.lifetime_years) * (1 + Math.max(0, sc.renewals ?? 0));

function fleetPick(c: FleetConfig, sc: Scenario, r: ScenarioResult, cat: Catalog, mode: VerdictMode, stop: FleetPick["stop"] = null): FleetPick {
  const days = r.workload.train_days ?? Infinity;
  const blocking = r.limits.filter((l) => l.blocks.includes(mode) && l.id !== "budget" && !(l.cap && l.ratio <= 1));
  const w = blocking.reduce<Limit | null>((m, l) => (!m || l.ratio > m.ratio ? l : m), null);
  return {
    config: c, scenario: sc, nodes: r.fleet.nodes, cells: r.node.cells, node_kw: r.node.power_kw, fleet_mw: r.fleet.power_mw,
    days, total_usd: r.cost_usd.total, run_usd: (r.cost_usd.total * days) / (amortYears(sc, cat) * 365.25),
    wall: w ? { id: w.id, label: w.label, ratio: w.ratio } : null,
    stop,
  };
}

/** What a size that fails breaks first: the budget, or its most exceeded blocking limit. */
function stopOf(p: Probe | null, budget: number, mode: VerdictMode): FleetPick["stop"] {
  if (!p || p.r.cost_usd.total > budget) return BUDGET_STOP;
  const v = verdict(p.r, mode);
  const l = p.r.limits.find((x) => x.id === v.blocking[0]);
  return l ? { id: l.id, label: l.label, ratio: l.ratio } : BUDGET_STOP;
}

interface Probe { size: number; r: ScenarioResult; ok: boolean }

/** Evaluate a configuration over sizes 1…max (log-spaced), within the budget. */
function probe(mod: Scenario, c: FleetConfig, cat: Catalog, mode: VerdictMode, budget: number, spanM: number) {
  const unit = evaluateScenario(fleetScenario(mod, c, 1, spanM), cat).cost_usd.total;
  const max = Math.max(0, Math.floor(budget / Math.max(1, unit)));
  const run = (n: number): Probe => {
    const sc = fleetScenario(mod, c, n, spanM);
    const r = evaluateScenario(sc, cat);
    return { size: n, r, ok: verdict(r, mode).feasible && r.cost_usd.total <= budget };
  };
  const pts = max >= 1 ? logSteps(1, max, 14).map(run) : [];
  return { max, pts, run };
}

/** The fastest run of a configuration within the budget (the largest size that passes). */
export function fastest(mod: Scenario, c: FleetConfig, cat: Catalog, mode: VerdictMode, budget: number, spanM: number): { pick: FleetPick | null; closest: ScenarioResult | null } {
  const { max, pts, run } = probe(mod, c, cat, mode, budget, spanM);
  let i = -1;
  for (let k = pts.length - 1; k >= 0; k--) if (pts[k].ok) { i = k; break; }
  if (i < 0) {
    const closest = pts.reduce<ScenarioResult | null>((m, p) => (!m || verdict(p.r, mode).violation < verdict(m, mode).violation ? p.r : m), null);
    return { pick: null, closest };
  }
  let best = pts[i];
  let above: Probe | null = i < pts.length - 1 ? pts[i + 1] : null;
  if (above) {
    let a = pts[i].size, b = above.size;
    while (b - a > 1) {
      const m = Math.floor((a + b) / 2);
      const p = run(m);
      if (p.ok) { a = m; best = p; } else { b = m; above = p; }
    }
  } else if (best.size === max) {
    above = null; // the budget buys no more
  }
  // The largest is not always the quickest (more replicas, slower syncs): keep the quickest that passes.
  for (const p of pts) if (p.ok && (p.r.workload.train_days ?? Infinity) < (best.r.workload.train_days ?? Infinity)) { best = p; above = null; }
  const stop = above ? stopOf(above, budget, mode) : best.size >= max ? BUDGET_STOP : null;
  return { pick: fleetPick(c, fleetScenario(mod, c, best.size, spanM), best.r, cat, mode, stop), closest: null };
}

/** The cheapest run of a configuration that ends within `maxDays` (the smallest size that does). */
export function cheapest(mod: Scenario, c: FleetConfig, cat: Catalog, mode: VerdictMode, budget: number, spanM: number, maxDays: number): FleetPick | null {
  const { pts, run } = probe(mod, c, cat, mode, budget, spanM);
  const good = (p: Probe) => p.ok && (p.r.workload.train_days ?? Infinity) <= maxDays;
  const i = pts.findIndex(good);
  if (i < 0) return null;
  let best = pts[i];
  if (i > 0) {
    let a = pts[i - 1].size, b = pts[i].size;
    while (b - a > 1) {
      const m = Math.floor((a + b) / 2);
      const p = run(m);
      if (good(p)) { b = m; best = p; } else a = m;
    }
  }
  return fleetPick(c, fleetScenario(mod, c, best.size, spanM), best.r, cat, mode);
}

/** Every configuration worth trying for the best satellites. */
export function configs(mods: SatPick[], cat: Catalog, q: ResultsQuery): FleetConfig[] {
  const p = parts(cat, q);
  const out: FleetConfig[] = [];
  for (const m of mods) {
    for (const isl of p.longIsl)
      for (const n of ISL_COUNTS) {
        out.push({ arch: "constellation_diloco", module: m.key, isl, isl_count: n, nodes: 0 });
        out.push({ arch: "constellation_sync", module: m.key, isl, isl_count: n, nodes: 0 });
        out.push({ arch: "constellation_pipeline", module: m.key, isl, isl_count: n, nodes: 0 });
        out.push({ arch: "assembled_one", module: m.key, isl, isl_count: n, nodes: 1 });
        for (const k of NODE_COUNTS) out.push({ arch: "assembled_diloco", module: m.key, isl, isl_count: n, nodes: k });
      }
    for (const isl of p.shortIsl) {
      out.push({ arch: "formation", module: m.key, isl, isl_count: 8, nodes: 0 });
      // A pipeline only talks to the stage before and after it: two short-range terminals carry it.
      out.push({ arch: "formation_pipeline", module: m.key, isl, isl_count: 2, nodes: 0 });
    }
  }
  return out;
}

export interface FleetSearch {
  /** Fastest run within the budget, quickest first (one per architecture and satellite). */
  fastest: FleetPick[];
  /** Cheapest run that ends within `max_days`, cheapest first. */
  cheapest: FleetPick[];
  max_days: number;
  /** Architectures where nothing passes, with the limit that stops the closest design. */
  ruled_out: { arch: Arch; limit: Pick<Limit, "id" | "label" | "ratio">; scenario: Scenario; detail?: { min_kw: number; max_kw: number | null } }[];
  evaluated: number;
}

/** Near-ties (within 5 %) go to the cheaper option: a few days are not worth billions. */
const TIE = 0.05;
export function rankBy<T>(xs: T[], key: (x: T) => number, cost: (x: T) => number): T[] {
  return [...xs].sort((a, b) => {
    const x = key(a), y = key(b);
    if (Math.abs(x - y) <= TIE * Math.min(x, y)) return cost(a) - cost(b);
    return x - y;
  });
}

/** One row per architecture and satellite (the best of its laser and node-count options). */
function distinct(xs: FleetPick[], better: (a: FleetPick, b: FleetPick) => boolean): FleetPick[] {
  const by = new Map<string, FleetPick>();
  for (const x of xs) {
    const k = `${x.config.arch}|${x.config.module}`;
    const y = by.get(k);
    if (!y || better(x, y)) by.set(k, x);
  }
  return [...by.values()];
}

export function searchFleets(sats: SatPick[], cat: Catalog, q: ResultsQuery, maxDays = 180, top = 10): FleetSearch {
  const mode = verdictMode(q.heritage);
  const mods = sats.filter((s) => s.feasible && !s.project).slice(0, top);
  const byKey = new Map(mods.map((m) => [m.key, m]));
  const spans = new Map(mods.map((m) => [m.key, evaluateScenario(m.scenario, cat).node.span_m]));
  const fast: FleetPick[] = [];
  const cheap: FleetPick[] = [];
  const closest = new Map<Arch, { r: ScenarioResult; v: number; module: SatPick }>();
  let evaluated = 0;
  for (const c of configs(mods, cat, q)) {
    const m = byKey.get(c.module)!;
    const span = spans.get(c.module)!;
    const f = fastest(m.scenario, c, cat, mode, q.budgetUsd, span);
    evaluated++;
    if (f.pick) {
      fast.push(f.pick);
      const ch = cheapest(m.scenario, c, cat, mode, q.budgetUsd, span, maxDays);
      if (ch) cheap.push(ch);
    } else if (f.closest) {
      const v = verdict(f.closest, mode).violation;
      const o = closest.get(c.arch);
      if (!o || v < o.v) closest.set(c.arch, { r: f.closest, v, module: m });
    }
  }
  const passed = new Set(fast.map((x) => x.config.arch));
  const biggestSat = Math.max(0, ...mods.map((m) => m.band?.hi_kw ?? m.kw));
  const ruled_out: FleetSearch["ruled_out"] = [];
  for (const a of ARCHS) {
    const o = closest.get(a);
    if (passed.has(a) || !o) continue;
    const v = verdict(o.r, mode);
    const l = o.r.limits.find((x) => x.id === v.blocking[0]);
    if (!l) continue;
    const detail = l.id === "model_fit" ? { min_kw: o.r.workload.min_gpus_per_replica * (o.r.node.power_kw / Math.max(1, o.r.node.gpus)), max_kw: biggestSat || null } : undefined;
    ruled_out.push({ arch: a, limit: { id: l.id, label: l.label, ratio: l.ratio }, scenario: { ...o.module.scenario }, detail });
  }
  return {
    fastest: rankBy(distinct(fast, (a, b) => a.days < b.days), (x) => x.days, (x) => x.total_usd),
    cheapest: rankBy(distinct(cheap, (a, b) => a.run_usd < b.run_usd), (x) => x.run_usd, (x) => x.days),
    max_days: maxDays,
    ruled_out,
    evaluated,
  };
}

// ---- Largest model in a given time ------------------------------------------------------------

/** The chosen model grown (or shrunk) by `s` in compute: parameters and tokens each × √s. */
export function scaledModel(m: Model, s: number): Model {
  const k = Math.sqrt(s);
  return { ...m, id: `${m.id}__x${s.toPrecision(6)}`, name: `${m.name} ×${s.toPrecision(3)}`, params_t: m.params_t * k, tokens_t: m.tokens_t * k };
}

export interface BiggestPick { pick: FleetPick; scale: number; flops: number; params_t: number; tokens_t: number }

/** Largest scale of the chosen model a configuration trains within `days`, inside the budget. */
export function biggest(f: FleetPick, mod: Scenario, cat: Catalog, q: ResultsQuery, days = 90): BiggestPick | null {
  const mode = verdictMode(q.heritage);
  const base = find(cat.models, q.model);
  const span = evaluateScenario(mod, cat).node.span_m;
  const at = (s: number) => {
    const m = scaledModel(base, s);
    const c2: Catalog = { ...cat, models: [...cat.models, m] };
    const res = fastest({ ...mod, workload: m.id }, f.config, c2, mode, q.budgetUsd, span);
    return res.pick && res.pick.days <= days ? { pick: res.pick, m } : null;
  };
  // Bisection on log2(scale), from 1/256 to 4096 times the chosen model.
  let lo = -8, hi = 12;
  let best = at(2 ** lo);
  if (!best) return null;
  const top = at(2 ** hi);
  if (top) { best = top; lo = hi; }
  for (let i = 0; i < 12 && hi - lo > 0.02; i++) {
    const mid = (lo + hi) / 2;
    const r = at(2 ** mid);
    if (r) { lo = mid; best = r; } else hi = mid;
  }
  const s = 2 ** lo;
  const flops = 6 * best.m.params_t * 1e12 * best.m.active_fraction * best.m.tokens_t * 1e12;
  return { pick: best.pick, scale: s, flops, params_t: best.m.params_t, tokens_t: best.m.tokens_t };
}

/** The largest model in `days` for the fastest configurations (one per architecture and satellite). */
export function searchBiggest(fleets: FleetPick[], sats: SatPick[], cat: Catalog, q: ResultsQuery, days = 90, top = 6): BiggestPick[] {
  const byKey = new Map(sats.map((s) => [s.key, s]));
  const out: BiggestPick[] = [];
  for (const f of fleets.slice(0, top)) {
    const mod = byKey.get(f.config.module);
    if (!mod) continue;
    const b = biggest(f, mod.scenario, cat, q, days);
    if (b) out.push(b);
  }
  return out.sort((a, b) => b.scale - a.scale || a.pick.total_usd - b.pick.total_usd);
}

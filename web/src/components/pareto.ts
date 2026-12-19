import { catalog, presets } from "../engine/catalog";
import type { ReadinessMode, Scenario, VerdictMode } from "../engine/types";
import { busd, fmt } from "../format";
import { t } from "../i18n";
import { archetype, itemName, paretoLimit } from "../i18n/domain";

// Output of `orbitalsim optimise` (engine/src/orbitalsim/constellation.py).
export interface Design {
  archetype: string;
  cost_busd: number;
  train_days: number;
  margin: number;
  closest_limit: string | null;
  soft_over: string[];
  nodes: number;
  node_type: "satellite" | "station";
  node_mw: number;
  node_mass_t: number;
  node_span_m: number;
  fleet_mw: number;
  gpus: number;
  pflops_fp8: number;
  efficiency: number;
  launches: number;
  launch_years: number;
  kg_per_kw: number;
  run_cost_busd: number | null;
  /** Cost per MW of compute over 20 years, USD. */
  usd_per_mw_20y: number;
  altitude_km?: number;
  on_2d_front: boolean;
  patch: Record<string, unknown>;
}
export interface Mode {
  strict: boolean;
  /** Readiness mode of the parts searched (catalog.rules.readiness). */
  tech: ReadinessMode;
  evaluations: number;
  designs: Design[];
  highlights: { label: string; index: number }[];
  history: { generation: number; hypervolume: number }[];
  /** How each design holds up under the documented uncertainties (engine/src/orbitalsim/robust.py, MODEL.md §25). */
  robust?: Robust;
}
/** One design's outcome under the shared Monte-Carlo draws. */
export interface RobustEntry {
  /** Index in designs, or designs.length + i for variants[i]. */
  index: number;
  /** Share of draws feasible under the study's verdict and done within the deadline. */
  success: number;
  p50_days: number | null;
  p90_days: number | null;
  p50_cost_busd?: number | null;
  p90_cost_busd?: number | null;
}
export interface RobustPick {
  days: number;
  central: RobustEntry;
  /** Cheapest design reaching `threshold`, null when none does. */
  robust: RobustEntry | null;
  /** Cheapest design reaching `middle`. */
  middle: RobustEntry | null;
  why_none?: { best_success: number; late: number; blocked_by: { id: string; share: number }[] };
}
export interface Robust {
  threshold: number;
  middle: number;
  n: number;
  seed: number;
  deadlines: number[];
  picks: RobustPick[];
  evaluated_variants: number;
  /** Margin variants of the central picks (more spares, more nodes...), same shape as designs. */
  variants: Design[];
  /** Per design then variant: success per deadline. */
  success: number[][];
  /** Per design then variant: P50 and P90 training days. */
  days: (number | null)[][];
  cost_busd: (number | null)[][];
}
/** A design of a study by robust index (designs, then the margin variants). */
export const robustDesign = (m: Mode, index: number): Design | undefined =>
  index < m.designs.length ? m.designs[index] : m.robust?.variants[index - m.designs.length];
export interface ParetoData {
  /** What the study was computed with (orbitalsim/version.py); older files carry the version only. */
  catalog_version?: string;
  catalog_fingerprint?: string;
  engine_version?: string;
  base_preset: string;
  workload: { id: string; name: string };
  budget_busd: number;
  deploy_years: number;
  algorithm: { name: string; pop_size: number; generations: number; seeds: number[]; readiness: ReadinessMode[] };
  /** Readiness mode the site shows first. */
  default_readiness: ReadinessMode;
  /** One NSGA-II study per readiness mode (parts allowed) and verdict mode (heritage = flight-experience markers block too). */
  readiness: Partial<Record<ReadinessMode, { modes: Record<VerdictMode, Mode> }>>;
}

/** The readiness modes the file holds, in catalogue order. */
export const paretoReadiness = (d: ParetoData, order: ReadinessMode[]): ReadinessMode[] => order.filter((r) => d.readiness[r]);

/** One study: a readiness mode (default: the file's) and a verdict mode. */
export function paretoMode(d: ParetoData, mode: VerdictMode, readiness: ReadinessMode = d.default_readiness): Mode {
  const r = d.readiness[readiness] ?? d.readiness[d.default_readiness];
  if (!r) throw new Error(`pareto_frontier.json has no study for readiness ${readiness}`);
  return r.modes[mode];
}

/** Loads the optimiser output (a separate chunk, ~400 kB: four studies). */
export const loadPareto = () => import("../../../data/pareto_frontier.json").then((m) => m.default as unknown as ParetoData);

function mergeDeep<T>(base: T, patch: Record<string, unknown>): T {
  const out = structuredClone(base) as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...(out[k] as object), ...(v as object) } : v;
  }
  return out as T;
}

export function designScenario(data: ParetoData, d: Design): Scenario {
  const base = presets.find((p) => p.id === data.base_preset) ?? presets[0];
  const sc = mergeDeep(base, d.patch);
  sc.id = undefined;
  const type = d.node_type === "station" ? t.pareto.stationWord : t.pareto.satelliteWord;
  sc.name = t.pareto.optimisedName(d.nodes, fmt(d.node_mw, 1), type);
  sc.description = t.pareto.optimisedDesc(archetype(d.archetype), fmt(d.train_days, 0), busd(d.cost_busd));
  return sc;
}

/** What one published study says, read from the JSON so the notes never carry hand-typed numbers. */
export interface FrontFacts {
  /** The cheapest design reaching a deadline (one of the study's highlights), if any. */
  pick: (days: number) => Design | null;
  /** Node power across the highlighted picks, MW. */
  nodeMw: [number, number];
  /** Node count across the highlighted picks. */
  nodes: [number, number];
  /** Altitude across the 2-D front (cost vs days), km. */
  altKm: [number, number];
  /** Cost per MW over 20 years across the picks, USD. */
  usdPerMw: [number, number];
  /** Radiator temperature across the picks, K. */
  radK: [number, number];
  /** Radiators the picks use (catalogue ids). */
  radiators: string[];
  /** GPUs the picks use (catalogue ids). */
  gpus: string[];
  /** The biggest single node of the study (one satellite, assembled or not), and the fastest design. */
  biggest: Design | null;
  fastest: Design;
  /** Whether any single-launch satellite design is on the 2-D front. */
  satellitesOnFront: boolean;
}

const span = (xs: number[]): [number, number] => {
  const v = xs.filter((x) => Number.isFinite(x));
  return v.length ? [Math.min(...v), Math.max(...v)] : [NaN, NaN];
};

export function frontFacts(d: ParetoData, mode: VerdictMode, readiness: ReadinessMode): FrontFacts | null {
  if (!d.readiness[readiness]) return null;
  const m = paretoMode(d, mode, readiness);
  const picks = m.highlights.map((h) => m.designs[h.index]);
  const scs = picks.map((x) => designScenario(d, x));
  const singles = m.designs.filter((x) => x.nodes === 1);
  return {
    pick: (days) => {
      const h = m.highlights.find((x) => x.label.includes(`≤ ${days} days`));
      return h ? m.designs[h.index] : null;
    },
    nodeMw: span(picks.map((x) => x.node_mw)),
    nodes: span(picks.map((x) => x.nodes)),
    altKm: span(m.designs.filter((x) => x.on_2d_front).map((x) => x.altitude_km ?? NaN)),
    usdPerMw: span(picks.map((x) => x.usd_per_mw_20y)),
    radK: span(scs.map((s) => s.satellite.radiator_temp_k)),
    radiators: [...new Set(scs.map((s) => s.satellite.radiator))],
    gpus: [...new Set(scs.map((s) => s.satellite.gpu))],
    biggest: singles.length ? singles.reduce((a, b) => (b.node_mw > a.node_mw ? b : a)) : null,
    fastest: m.designs.reduce((a, b) => (b.train_days < a.train_days ? b : a)),
    satellitesOnFront: m.designs.some((x) => x.on_2d_front && x.node_type === "satellite"),
  };
}

/** Everything the "What the front says" notes quote: the study shown, its twins, and a few engine figures. */
export interface NoteFacts {
  study: FrontFacts;
  /** The same verdict mode with announced parts (for the flown notes' comparison). */
  announced: FrontFacts | null;
  /** The flown study in both verdict modes (its picks span both). */
  flownBoth: FrontFacts[];
  /** Label of the limit that stops the biggest single node. */
  biggestLimit: string;
  /** Name of the only GPU the picks use, when there is one. */
  gpuName: string | null;
  workload: string;
  engine: { minGpus: number; copyMw: number; laserGap: number; stationMw: number; wasteHigh: number; wasteLow: number; highKm: number; lowKm: number };
  wings: number;
  eolPct: number;
  lifeYears: number;
  groundUsdPerMw: number;
}

/** Every figure the optimiser's notes quote, from the published study and a few engine evaluations
 *  (site/figures.ts noteFigures): nothing in the notes is typed by hand. Null when the file lacks that study. */
export function noteFacts(d: ParetoData, mode: VerdictMode, ready: ReadinessMode, engine: NoteFacts["engine"]): NoteFacts | null {
  const study = frontFacts(d, mode, ready);
  if (!study) return null;
  const gpus = study.gpus.map((id) => catalog.gpus.find((g) => g.id === id)?.name ?? id);
  return {
    study,
    announced: frontFacts(d, mode, "announced"),
    flownBoth: (["heritage", "beyond_heritage"] as VerdictMode[]).map((v) => frontFacts(d, v, "flown")).filter((x): x is FrontFacts => !!x),
    biggestLimit: study.biggest?.closest_limit ? paretoLimit(study.biggest.closest_limit) : "",
    gpuName: gpus.length === 1 ? gpus[0].replace(/\s*\(.*?\)\s*/g, " ").trim() : null,
    workload: itemName(d.workload),
    engine,
    wings: catalog.limits.max_solar_wings ?? 8,
    eolPct: Math.round(catalog.limits.min_eol_capacity * 100),
    lifeYears: designScenario(d, paretoMode(d, mode, ready).designs[0]).satellite.lifetime_years,
    groundUsdPerMw: catalog.economics.ground_usd_per_mw_20y,
  };
}

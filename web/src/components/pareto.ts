import { presets } from "../engine/catalog";
import type { Scenario } from "../engine/types";
import { busd, fmt } from "../format";
import { t } from "../i18n";
import { archetype } from "../i18n/domain";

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
  altitude_km?: number;
  on_2d_front: boolean;
  patch: Record<string, unknown>;
}
export interface Mode {
  strict: boolean;
  evaluations: number;
  designs: Design[];
  highlights: { label: string; index: number }[];
  history: { generation: number; hypervolume: number }[];
}
export interface ParetoData {
  base_preset: string;
  workload: { id: string; name: string };
  budget_busd: number;
  deploy_years: number;
  algorithm: { name: string; pop_size: number; generations: number; seeds: number[]; tech: string };
  modes: Record<"heritage" | "beyond_heritage", Mode>;
}

/** Loads the optimiser output (a separate chunk, ~400 kB). */
export const loadPareto = () => import("../../../data/pareto_frontier_10t_moe.json").then((m) => m.default as unknown as ParetoData);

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

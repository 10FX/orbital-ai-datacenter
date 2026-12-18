// One builder for everything: a satellite design that no longer fits one launch (mass, stowed
// volume) or one pair of wings and radiators (stiffness) is built in orbit instead. The same
// choices (accelerator and count, solar cells, radiators, orbit, launcher) become modules that
// each fit the launcher, docked along one truss, or several parallel trusses once one truss gets
// too long or too soft. TS only, like the rest of the assembly model.
import { catalog } from "../engine/catalog";
import type { ScenarioResult } from "../engine/scenario";
import type { Catalog, Scenario } from "../engine/types";
import { evaluateAssembly, type Assembly, type AssemblyResult, type Check } from "./model";
import { buildStation } from "./recipe";

/** Satellite limits that mean "this cannot be one satellite": it is assembled instead. */
export const ASSEMBLE_WHEN = ["launch_mass", "launch_volume", "solar_wing_stiffness", "radiator_stiffness"] as const;

/** Most wings one satellite can carry (catalog limits.max_solar_wings: the ISS flies eight). Wing
 *  stiffness falls as 1/L, so more, shorter wings fix a soft wing until this count: past it, the
 *  satellite has to be assembled. The engine's solar_wing_count limit uses the same number. */
export const MAX_WINGS = catalog.limits.max_solar_wings ?? 8;

/** A stiffness ratio (floor / first mode) with `wings` wings, recomputed with MAX_WINGS wings sharing
 *  the same area: f ∝ (1/L)^n and L ∝ 1/√wings, so the ratio scales as wings^(n/2). */
export function stiffnessAtMaxWings(ratio: number, wings: number, solar?: string, cat: Catalog = catalog): number {
  // Same fallback as wingModeHz, so custom parts saved before the exponent existed keep 1/L².
  const n = cat.solar.find((s) => s.id === solar)?.mode_length_exponent ?? 2;
  return ratio * (Math.max(1, wings) / MAX_WINGS) ** (n / 2);
}

export function assemblyReason(r: ScenarioResult, wings = 2, solar?: string, cat: Catalog = catalog) {
  if (r.node.type !== "satellite") return null;
  const stiff = (id: string) => id === "solar_wing_stiffness" || id === "radiator_stiffness";
  // Stiffness the design would still miss with the most wings one satellite can carry (wing
  // stiffness goes as (1/L)^n and L as 1/√wings, so the ratio scales as wings^(n/2)). Judged at MAX_WINGS whatever
  // the count, so raising the wings of an assembled design never turns it back into one satellite.
  const at = (l: { id: string; ratio: number }) => (stiff(l.id) ? stiffnessAtMaxWings(l.ratio, wings, solar, cat) : l.ratio);
  return r.limits.filter((l) => (ASSEMBLE_WHEN as readonly string[]).includes(l.id) && at(l) > 1).sort((a, b) => at(b) - at(a))[0] ?? null;
}

export interface BuiltStation {
  trusses: Assembly[];
  results: AssemblyResult[];
  merged: AssemblyResult;
  /** Distance between parallel trusses (m). */
  pitch_m: number;
  gpusPerModule: number;
  computeModules: number;
  /** Solar wings on each power segment, and the fewest that keep them stiff enough. */
  wings: number;
  wingsNeeded: number;
}

const MAX_TRUSSES = 12;

function baseOf(sc: Scenario): Omit<Assembly, "modules"> {
  const s = sc.satellite;
  return {
    name: sc.name ?? "Station", truss: "cfrp_3m", launcher: s.launcher, gpu: s.gpu, shielding_kg_per_gpu: s.shielding_kg_per_gpu,
    solar: s.solar, radiator: s.radiator, radiator_temp_k: s.radiator_temp_k, isl: s.isl,
    altitude_km: s.altitude_km, orbit: s.orbit, inclination_deg: s.inclination_deg, beta_worst_deg: s.beta_worst_deg, lifetime_years: s.lifetime_years,
    attitude: s.orbit === "sso_dawn_dusk" ? "gravity_gradient" : "tea", joining: "berth",
  };
}

const ratioOf = (r: AssemblyResult, id: string) => r.checks.find((c) => c.id === id)?.ratio ?? 0;

/** The station a too-big satellite design becomes. */
export function stationFromScenario(sc: Scenario, cat: Catalog): BuiltStation {
  const base = baseOf(sc);
  const total = Math.max(1, Math.round(sc.satellite.gpu_count));
  // The builder's wing count is the wings of each power segment, if that keeps them stiff enough.
  const wing_pairs = Math.max(1, Math.ceil(sc.satellite.solar_wings / 2));
  // Largest compute module (with its power and radiator segments) that each fits one launch.
  let per = Math.min(total, 2016);
  for (let i = 0; i < 30 && per > 8; i++) {
    const r = evaluateAssembly(buildStation(base, { layout: "interleaved", count: 1, gpus: per, cell: "ref_100kw", wing_pairs }, cat), cat);
    if (ratioOf(r, "module_launch") <= 1 && ratioOf(r, "module_length") <= 1) break;
    per = Math.floor(per * 0.8);
  }
  const count = Math.ceil(total / per);
  // As few parallel trusses as keep each one stiff enough.
  let best: { trusses: Assembly[]; results: AssemblyResult[] } | null = null;
  for (let k = 1; k <= Math.min(MAX_TRUSSES, count); k++) {
    const trusses: Assembly[] = [];
    let left = total;
    for (let t = 0; t < k; t++) {
      const n = Math.ceil((count - t) / k); // compute modules on this truss
      const g = Math.min(left, n * Math.ceil(total / count));
      left -= g;
      trusses.push(buildStation(base, { layout: "interleaved", count: n, gpus: Math.max(1, Math.round(g / n)), cell: "ref_100kw", wing_pairs }, cat));
    }
    const results = trusses.map((a) => evaluateAssembly(a, cat));
    best = { trusses, results };
    // Only physics decides: each truss stiff enough (the span is a heritage marker).
    if (results.every((r) => ratioOf(r, "truss_mode") <= 1)) break;
  }
  const { trusses, results } = best!;
  const pitch = Math.max(...results.map((r) => 2 * (Math.max(0, ...r.modules.map((m) => m.wing_len_m)) + 4) + 6));
  const pairsOf = (a: Assembly) => Math.max(1, ...a.modules.filter((m) => m.kind === "power").map((m) => m.wing_pairs ?? 1));
  const fewest = buildStation(base, { layout: "interleaved", count: 1, gpus: Math.ceil(total / count), cell: "ref_100kw", wing_pairs: 1 }, cat);
  return {
    trusses, results, merged: mergeResults(results, pitch, cat), pitch_m: pitch, gpusPerModule: Math.ceil(total / count), computeModules: count,
    wings: 2 * pairsOf(trusses[0]), wingsNeeded: 2 * pairsOf(fewest),
  };
}

/** Several trusses as one station: totals add up, each check keeps its worst truss. */
export function mergeResults(rs: AssemblyResult[], pitch: number, cat: Catalog): AssemblyResult {
  if (rs.length === 1) return rs[0];
  const sum = (f: (r: AssemblyResult) => number) => rs.reduce((s, r) => s + f(r), 0);
  const m = structuredClone(rs[0]);
  m.modules = rs.flatMap((r) => r.modules);
  m.gpus = sum((r) => r.gpus);
  m.power = { ...m.power, compute_kw: sum((r) => r.power.compute_kw), cable_loss_kw: sum((r) => r.power.cable_loss_kw), pump_kw: sum((r) => r.power.pump_kw) };
  m.mass = { modules: sum((r) => r.mass.modules), truss: sum((r) => r.mass.truss), cables: sum((r) => r.mass.cables), pipes: sum((r) => r.mass.pipes), docking: sum((r) => r.mass.docking), total: sum((r) => r.mass.total) };
  m.cells_equivalent_kg = sum((r) => r.cells_equivalent_kg);
  m.cost_usd = sum((r) => r.cost_usd);
  m.launch = { ...m.launch, launches: sum((r) => r.launch.launches) };
  m.length_m = Math.max(...rs.map((r) => r.length_m));
  m.mode_hz = Math.min(...rs.map((r) => r.mode_hz));
  const worst = new Map<string, Check>();
  for (const r of rs) for (const c of r.checks) if (!worst.has(c.id) || c.ratio > worst.get(c.id)!.ratio) worst.set(c.id, c);
  const fix = (id: string, value: number) => {
    const c = worst.get(id);
    if (c) worst.set(id, { ...c, value, ratio: c.upper ? value / Math.max(1e-12, c.limit) : c.limit / Math.max(1e-12, value) });
  };
  // Whole-station checks: assembled mass and span count every truss.
  fix("station_mass", m.mass.total / 1000);
  fix("station_span", Math.max(m.length_m, (rs.length - 1) * pitch + Math.max(...rs.map((r) => 2 * Math.max(0, ...r.modules.map((x) => x.wing_len_m)) + 8))));
  m.checks = rs[0].checks.map((c) => worst.get(c.id)!);
  void cat;
  return m;
}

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

export const MAX_DRAWN = 12;
export interface BuiltStation {
  /** One entry per truss (identical trusses share the same object). */
  trusses: Assembly[];
  results: AssemblyResult[];
  merged: AssemblyResult;
  /** Distance between parallel trusses (m). */
  pitch_m: number;
  gpusPerModule: number;
  computeModules: number;
  /** Compute modules on the most loaded truss. */
  unitsPerTruss: number;
  /** Power segments beside each compute module (more than one when 8 wings are not enough). */
  powerPerModule: number;
  /** Solar wings on each power segment (at most 8, the wing rule), and the fewest that keep them stiff enough. */
  wings: number;
  wingsNeeded: number;
  /** Radiator temperature of the assembly (K): the design's, or lower if the transport line needs room. */
  radiatorK: number;
}

/** Warmest radiators that keep the GPU junction at its maximum once heat crosses a transport line:
 *  a satellite's own radiators sit next to its chips, an assembled one's radiator segments are reached
 *  by a fluid line that warms by delta_t_k (the junction sees half of it). */
export function maxLineRadiatorK(gpu: string, cat: Catalog): number {
  const g = cat.gpus.find((x) => x.id === gpu) ?? cat.gpus[0];
  return g.t_junction_max_k - cat.thermal_loop.chip_to_radiator_dt_k - cat.assembly.fluid_lines.delta_t_k / 2;
}

function baseOf(sc: Scenario, cat: Catalog): Omit<Assembly, "modules"> {
  const s = sc.satellite;
  return {
    name: sc.name ?? "Station", truss: "cfrp_3m", launcher: s.launcher, gpu: s.gpu, shielding_kg_per_gpu: s.shielding_kg_per_gpu,
    // Radiators no warmer than the transport line allows (bigger radiator segments, same junction).
    solar: s.solar, radiator: s.radiator, radiator_temp_k: Math.min(s.radiator_temp_k, maxLineRadiatorK(s.gpu, cat)), isl: s.isl,
    altitude_km: s.altitude_km, orbit: s.orbit, inclination_deg: s.inclination_deg, beta_worst_deg: s.beta_worst_deg, lifetime_years: s.lifetime_years,
    attitude: s.orbit === "sso_dawn_dusk" ? "gravity_gradient" : "tea", joining: "berth",
    // The satellite's own power conditioning, battery and thrusters (the builder used the catalogue's first ones).
    ...(s.pmad ? { pmad: s.pmad } : {}), battery: s.battery, thruster: s.thruster,
  };
}

const ratioOf = (r: AssemblyResult, id: string) => r.checks.find((c) => c.id === id)?.ratio ?? 0;

/** Compute modules one truss may carry, at most `most`: 0 if even one is too soft. The mode falls as a
 *  truss grows, except from one module to two, where the core moves from the end to the middle. */
function unitsPerTruss(build: (units: number) => AssemblyResult, most: number): number {
  let best = 0;
  for (let u = 1; u <= most; u++) {
    if (ratioOf(build(u), "truss_mode") <= 1) best = u;
    else if (u >= 2) break;
  }
  return best;
}

/** The station a too-big satellite design becomes. */
export function stationFromScenario(sc: Scenario, cat: Catalog): BuiltStation {
  const base = baseOf(sc, cat);
  const total = Math.max(1, Math.round(sc.satellite.gpu_count));
  // The design's wing count is the wings of each power segment, if that keeps them stiff enough.
  const wing_pairs = Math.max(1, Math.ceil(sc.satellite.solar_wings / 2));
  const recipe = (count: number, gpus: number) => ({ layout: "interleaved" as const, count, gpus: Math.max(1, gpus), cell: "ref_100kw", wing_pairs });
  const evalOf = (a: Assembly) => evaluateAssembly(a, cat);
  // Largest compute module (with its power and radiator segments) that each fits one launch.
  let per = Math.min(total, 2016);
  for (let i = 0; i < 30 && per > 8; i++) {
    const r = evalOf(buildStation(base, recipe(1, per), cat));
    if (ratioOf(r, "module_launch") <= 1 && ratioOf(r, "module_length") <= 1) break;
    per = Math.floor(per * 0.8);
  }
  // Smaller compute modules while even the shortest truss is too soft (a module's wings set the truss length).
  let units = 0;
  for (let i = 0; i < 30; i++) {
    const count = Math.ceil(total / per);
    units = unitsPerTruss((u) => evalOf(buildStation(base, recipe(u, per), cat)), Math.min(count, 64));
    if (units > 0 || per <= 8) break;
    per = Math.max(8, Math.floor(per * 0.8));
  }
  units = Math.max(1, units);
  const count = Math.ceil(total / per);
  const gpus = Math.ceil(total / count);
  // As many parallel trusses as the modules need, as evenly loaded as possible: at most two shapes.
  const k = Math.ceil(count / units);
  const small = Math.floor(count / k), big = small + 1;
  const nBig = count - small * k;
  const shapes = new Map<number, { a: Assembly; r: AssemblyResult }>();
  const shape = (n: number) => {
    if (!shapes.has(n)) {
      const a = buildStation(base, recipe(n, gpus), cat);
      shapes.set(n, { a, r: evalOf(a) });
    }
    return shapes.get(n)!;
  };
  const layout = Array.from({ length: k }, (_, t) => shape(t < nBig ? big : small));
  const trusses = layout.map((x) => x.a);
  const results = layout.map((x) => x.r);
  const pitch = Math.max(...results.map((r) => 2 * (Math.max(0, ...r.modules.map((m) => m.wing_len_m)) + 4) + 6));
  const powerOf = (a: Assembly) => a.modules.filter((m) => m.kind === "power");
  const pairsOf = (a: Assembly) => Math.max(1, ...powerOf(a).map((m) => m.wing_pairs ?? 1));
  const fewest = buildStation(base, { ...recipe(1, gpus), wing_pairs: 1 }, cat);
  return {
    trusses, results, merged: mergeResults(results, pitch, cat), pitch_m: pitch, gpusPerModule: gpus, computeModules: count,
    unitsPerTruss: Math.max(small, big), powerPerModule: Math.max(1, Math.round(trusses[0].recipe?.power_split ?? 1)),
    wings: 2 * pairsOf(trusses[0]), wingsNeeded: 2 * pairsOf(fewest), radiatorK: base.radiator_temp_k,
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
  // The cross truss joining the trusses at their cores bends too: each truss hangs on it as a point mass.
  const cross = crossTrussModeHz(rs, pitch);
  const floor = cat.limits.station.min_truss_mode_hz ?? cat.limits.min_first_mode_hz;
  const tm = m.checks.findIndex((c) => c.id === "truss_mode");
  m.checks.splice(tm + 1, 0, {
    id: "cross_truss_mode", label: ["First bending mode of the cross truss", "Premier mode de flexion de la poutre transversale"],
    value: cross, limit: floor, unit: "Hz", upper: false, ratio: cross > 0 ? floor / cross : Infinity, soft: true,
    detail: [
      `The ${rs.length} parallel trusses hang on a cross truss joining their cores, ${Math.round((rs.length - 1) * pitch)} m long. Rayleigh estimate, each half cantilevered from the middle, every truss as a point mass, with the same 3 m truss section: below ~0.01 Hz attitude control and docking shocks would excite it. Shown, not blocking: this one beam is a pessimistic layout (a braced grid or a deeper cross truss is stiffer) and is not validated; the engine bounds the same satellite by its span instead. A modal model of the whole station (point 13) will replace both.`,
      `Les ${rs.length} poutres parallèles sont accrochées à une poutre transversale qui relie leurs cœurs, longue de ${Math.round((rs.length - 1) * pitch)} m. Estimation de Rayleigh, chaque moitié encastrée au milieu, chaque poutre en masse ponctuelle, avec la même section de poutre de 3 m : sous ~0,01 Hz, le contrôle d'attitude et les chocs d'amarrage la feraient vibrer. Affiché, non bloquant : cette poutre unique est un agencement pessimiste (une grille contreventée ou une poutre transversale plus haute est plus rigide) et n'est pas validée ; le moteur borne le même satellite par son envergure. Un modèle modal de toute la station (point 13) remplacera les deux.`,
    ],
  });
  return m;
}

/** First bending mode of the cross truss that joins parallel trusses at their cores (same truss section,
 *  Rayleigh with the 1 − cos(πx/2a) shape, each half cantilevered from the middle). */
export function crossTrussModeHz(rs: AssemblyResult[], pitch: number): number {
  const n = rs.length;
  if (n < 2) return Infinity;
  const a2 = Math.max(1, ((n - 1) / 2) * pitch);
  const mu = rs[0].truss.kg_per_m;
  const EI = rs[0].truss.ei_n_m2;
  const k = Math.PI / (2 * a2);
  let tip = mu * a2 * (1.5 - 4 / Math.PI);
  rs.forEach((r, i) => {
    const xi = (i - (n - 1) / 2) * pitch;
    if (xi <= 0) return;
    tip += r.mass.total * (1 - Math.cos(k * Math.min(xi, a2))) ** 2;
  });
  return Math.sqrt((EI * k ** 4 * (a2 / 2)) / tip) / (2 * Math.PI);
}

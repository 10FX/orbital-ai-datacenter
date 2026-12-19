// Every engine figure quoted in README.md, docs/GUIDE.md and docs/MODEL.md, and the blocks generated whole.
// `npm run figures` (in web/) writes them between markers; figures.test.ts fails when a doc no longer matches,
// and when a results section quotes a number that is neither generated nor allowed (see docs/GUIDE.md).
//   <!--f:key-->value<!--/f-->   an engine figure          (key_fr: the same figure in French notation)
//   <!--c:key-->value<!--/c-->   a catalogue count or input
//   <!--g:name-->                lines generated whole (tables, CLI output)
//   …
//   <!--/g-->
import { ASSEMBLY_PRESETS } from "../assembly/presets";
import { evaluateAssembly } from "../assembly/model";
import { paretoMode, type ParetoData } from "../components/pareto";
import { catalog, presets, projects } from "../engine/catalog";
import { doseRate, solarDegradation } from "../engine/radiation";
import { evaluateScenario, scalingWalls } from "../engine/scenario";
import type { Catalog, ReadinessMode, Scenario, VerdictMode } from "../engine/types";
import { simulateLife } from "../mission/simulate";
import { projectCandidates } from "../optimiser/grid";
import { designSpace } from "../optimiser/nsga";
import { runBench } from "../validation/benchmarks";
import { stationTruss } from "../engine/station";
import { frontPick, keyFigures, LOW_KM, rangeOf, robustPick, wallsAt } from "./figures";

const preset = (id: string): Scenario => structuredClone(presets.find((p) => p.id === id)!);
const round = (x: number, step: number) => Math.round(x / step) * step;
const fmt = (locale: string) => (x: number, digits = 0) =>
  (Object.is(Math.round(x * 10 ** digits), -0) ? 0 : x).toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const en = fmt("en-US");
export const fr = fmt("fr-FR");
/** Two significant figures (doses). */
const sig2 = (x: number) => round(x, 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(x))) - 1));
/** MW as the docs quote them: tens above 100 MW, units above 10 MW, one decimal below. */
const mwDigits = (x: number) => (x >= 10 ? 0 : 1);
const mwRound = (x: number) => (x >= 100 ? round(x, 10) : x);

/** The limit that binds a design, as a short phrase after a comma: "5 × 21 MW (~$25 B, wings at the 0.06 Hz floor)". */
const BINDING: Record<string, [en: string, fr: string]> = {
  solar_wing_stiffness: ["wings at the 0.06 Hz floor", "ailes au plancher de 0,06 Hz"],
  station_span: ["span at the rigidity limit", "envergure à la limite de rigidité"],
  deployed_area: ["at the ISS array area", "à la surface des panneaux de l'ISS"],
  isl_bandwidth: ["lasers binding", "lasers à saturation"],
  station_mass: ["at the ISS mass", "à la masse de l'ISS"],
  radiation_restarts: ["radiation restarts binding", "redémarrages dus aux radiations"],
  training_window: ["training window binding", "fenêtre d'entraînement atteinte"],
  eol_capacity: ["GPU wear binding", "usure des GPU atteinte"],
};
/** What blocks a rebuilt project, as a noun. */
const BLOCKER: Record<string, [en: string, fr: string]> = {
  isl_bandwidth: ["the lasers", "les lasers"],
  solar_wing_stiffness: ["the wings", "les ailes"],
  training_window: ["the training window", "la fenêtre d'entraînement"],
  model_fit: ["the model's size", "la taille du modèle"],
};
const phrase = (table: Record<string, [string, string]>, id: string | null | undefined, what: string): [string, string] => {
  const p = id ? table[id] : undefined;
  if (!p) throw new Error(`docFigures: no phrase for ${what} "${id}": add one to ${table === BINDING ? "BINDING" : "BLOCKER"}`);
  return p;
};
const list = (items: string[], or: string) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} ${or} ${items[items.length - 1]}`);

/** Largest cell count (1…upper) that keeps one limit at or under 1, by bisection. */
function cellsWithin(sc: Scenario, id: string, cat: Catalog, upper = 100000): number {
  const ratio = (cells: number) => evaluateScenario({ ...sc, node: { ...sc.node, cells } }, cat).limits.find((l) => l.id === id)?.ratio ?? 0;
  let lo = 1, hi = upper;
  if (ratio(lo) > 1) return 0;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (ratio(mid) <= 1) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** `orbitalsim walls <id>` as the Python CLI prints it (engine/src/orbitalsim/cli.py), without its leading blank line. */
export function cliWalls(id: string): string {
  const sc = preset(id);
  const unit = sc.node.type === "station" ? "cells" : "GPUs";
  const lines = [`Growing ${sc.name ?? "scenario"} until each limit binds:`];
  for (const w of scalingWalls(sc, catalog)) {
    if (w.max_size === null || w.max_power_kw === null) {
      lines.push(`  never in range          ${w.label}`);
      continue;
    }
    const tag = w.soft ? "  (indicative: soft limit, does not block)" : "";
    lines.push(`  ${en(w.max_size).padStart(7)} ${unit.padEnd(5)} ${`${en(w.max_power_kw / 1000, 2)} MW`.padStart(10)}  ${w.label}${tag}`);
  }
  return lines.join("\n");
}

export const RADIATION_ALTS = [400, 500, 650, 800, 1000, 1400] as const;
/** Inclination of the dose tables quoted in the docs (dawn-dusk sun-synchronous orbits fly at ~97-99°). */
const DOSE_INC = 98;
const DOSE_MM = 10;

/** One pick of a published study: the cheapest design that trains within `days`. Throws if the study has none. */
function pick(d: ParetoData, days: 60 | 100 | 180 | 365, readiness: ReadinessMode, mode: VerdictMode) {
  const p = frontPick(d, days, readiness, mode);
  if (!p || !(p.days <= days * 1.001)) throw new Error(`docFigures: the ${readiness}/${mode} study has no design within ${days} days`);
  const m = paretoMode(d, mode, readiness);
  const h = m.highlights.find((x) => new RegExp(`≤ ${days} days`).test(x.label))!;
  return { ...p, closest: m.designs[h.index].closest_limit, design: m.designs[h.index] };
}

export interface DocFigures {
  /** Inline figures by key (f: and c: markers). */
  inline: Record<string, string>;
  /** Generated blocks by name (g: markers), without the marker lines. */
  blocks: Record<string, string>;
}

export function docFigures(d: ParetoData): DocFigures {
  const num: Record<string, [number, number]> = {};
  const txt: Record<string, string> = {};
  /** A number, written en-US as `key` and fr-FR as `key_fr`. */
  const put = (k: string, x: number, digits = 0) => {
    if (!Number.isFinite(x)) throw new Error(`docFigures: ${k} is not finite (${x})`);
    num[k] = [x, digits];
  };
  /** A range "a–b" (a single value when both ends read the same). */
  const range = (k: string, lo: number, hi: number, digits = 0) => {
    for (const [suffix, f] of [["", en], ["_fr", fr]] as const) {
      const a = f(lo, digits), b = f(hi, digits);
      txt[k + suffix] = a === b ? a : `${a}–${b}`;
    }
  };
  const text = (k: string, [e, f]: [string, string]) => {
    txt[k] = e;
    txt[`${k}_fr`] = f;
  };

  // ---- Headline figures (landing page, keyFigures)
  const f = keyFigures();
  const mw = (k: string, x: number) => put(k, mwRound(x), mwDigits(x));
  put("kg_per_kw", f.kgPerKw);
  put("sat_wall_kw", round(f.satWallKw, 10));
  put("heritage_kw", round(f.satHeritageKw, 10));
  mw("iss_mw", f.issMw);
  mw("debris_mw", f.debrisMw);
  mw("span_mw", f.spanMw);
  put("max_span_m", round(stationTruss(catalog).max_span_m, 10));
  mw("rad_high_mw", f.radHighMw);
  mw("rad_low_mw", f.radLowMw);
  put("high_km", f.highKm);
  put("low_km", LOW_KM);
  mw("ceiling_mw", f.ceilingMw);
  put("laser_gap", round(f.needTbps / f.haveTbps, 10));
  put("need_tbps", f.needTbps);
  put("have_tbps", f.haveTbps, 1);
  put("min_gpus", f.minGpus);
  put("cs_nodes", f.csNodes);

  // ---- Reference satellite (ref_100kw)
  const ref = preset("ref_100kw");
  const refR = evaluateScenario(ref, catalog);
  const sat = refR.sat;
  put("l_per_kw", sat.kpi.l_per_kw);
  put("m2_per_kw", sat.kpi.m2_per_kw, 1);
  put("arr_per_kw", sat.power.array_bol_kw / sat.power.compute_kw, 1);
  put("rad_m2_per_kw", sat.area_m2.radiators / sat.power.compute_kw, 1);
  put("sat_density", round((sat.kpi.kg_per_kw / sat.kpi.l_per_kw) * 1000, 10));
  const refWalls = scalingWalls(ref, catalog);
  put("f9_mass_kw", round(refWalls.find((w) => w.id === "launch_mass")!.max_power_kw!, 10));
  const twoWings = structuredClone(catalog);
  twoWings.limits.max_solar_wings = 2;
  put("sat_wall_2w_kw", round(scalingWalls(ref, twoWings).find((w) => w.id === "solar_wing_stiffness")!.max_power_kw!, 10));

  // ---- Biggest satellite on one Starship
  const big = evaluateScenario(preset("biggest_starship"), catalog);
  put("biggest_mw", big.node.power_kw / 1000, 1);
  put("biggest_solar_m2", round(big.sat.area_m2.solar, 100));
  put("biggest_iss_x", big.sat.area_m2.solar / catalog.limits.max_deployed_area_heritage_m2);
  put("biggest_wing_x", big.limits.find((l) => l.id === "solar_wing_stiffness")!.ratio, 1);

  // ---- Assembled station (station_100mw): radiation walls by altitude, restarts of a ~6 MW station, launch cadence
  const st = preset("station_100mw");
  for (const alt of [500, 600]) mw(`rad_${alt}_mw`, wallsAt(alt).find((w) => w.id === "radiation_restarts")!.mw);
  const cellKw = evaluateScenario({ ...st, node: { ...st.node, cells: 1 } }, catalog).node.power_kw;
  const cells6 = Math.round(6000 / cellKw);
  put("waste6_mw", (cells6 * cellKw) / 1000);
  put("waste6_hi_km", 800);
  for (const alt of [800, LOW_KM]) {
    const sc = { ...st, node: { ...st.node, cells: cells6 }, satellite: { ...st.satellite, altitude_km: alt } };
    put(`waste6_${alt}_pct`, evaluateScenario(sc, catalog).radiation.waste * 100);
  }
  const cadence = evaluateScenario({ ...st, node: { ...st.node, cells: cellsWithin(st, "launch_cadence", catalog) } }, catalog);
  put("cadence_mw", round(cadence.node.power_kw / 1000, 10));
  put("cadence_cost_20y_b", round((cadence.cost_usd.per_mw_20y * cadence.node.power_kw) / 1000 / 1e9, 10));

  // ---- Radiation environment and solar cells
  const dose = (alt: number) => doseRate(alt, DOSE_INC, DOSE_MM, catalog).total;
  put("dose_650", sig2(dose(650)));
  put("dose_x400", dose(1400) / dose(1000));
  const si = catalog.solar.find((s) => s.id === ref.satellite.solar)!;
  for (const alt of [1000, 1400]) put(`deg_${alt}`, solarDegradation(si.degradation_per_year, alt, DOSE_INC, catalog) * 100);

  // ---- Published optimiser front (data/pareto_frontier.json)
  const R = d.default_readiness;
  put("budget_b", d.budget_busd);
  const picks = {
    d60: pick(d, 60, R, "beyond_heritage"), d100: pick(d, 100, R, "beyond_heritage"),
    d180: pick(d, 180, R, "beyond_heritage"), d365: pick(d, 365, R, "beyond_heritage"),
    h60: pick(d, 60, R, "heritage"), h100: pick(d, 100, R, "heritage"),
    h180: pick(d, 180, R, "heritage"), h365: pick(d, 365, R, "heritage"),
    f365: pick(d, 365, "flown", "beyond_heritage"), fh365: pick(d, 365, "flown", "heritage"),
  };
  for (const [k, p] of Object.entries(picks)) {
    put(`${k}_nodes`, p.nodes);
    put(`${k}_node_mw`, p.nodeMw, k === "d100" ? 0 : 1);
    put(`${k}_days`, p.days);
    put(`${k}_cost_b`, p.costB);
    if (p.closest) text(`${k}_bind`, phrase(BINDING, p.closest, `the binding limit of ${k}`));
  }
  // Plausible ranges of two picks under the documented uncertainties (500 draws, seed 1; MODEL.md §24).
  for (const [k, days] of [["d60", 60], ["d180", 180]] as const) {
    const g = rangeOf(picks[k].sc, days);
    const [d5, d50, d95] = g.days, [c5, , c95] = g.costB;
    if (d5 === null || d50 === null || d95 === null || c5 === null || c95 === null) throw new Error(`docFigures: ${k} never finishes in some draws`);
    range(`${k}_days_range`, d5, d95);
    put(`${k}_days_p50`, d50);
    range(`${k}_cost_range`, c5, c95);
    put(`${k}_success_pct`, 100 * g.success);
  }
  // Robust picks (shared draws of robust.py, MODEL.md §25): read from the published study.
  const central: number[] = [];
  for (const [k, days] of [["d60", 60], ["d100", 100], ["d180", 180], ["d365", 365]] as const) {
    const rp = robustPick(d, days, R, "beyond_heritage");
    if (!rp) throw new Error(`docFigures: no robust block for ${k}`);
    central.push(100 * rp.centralSuccess);
    if (rp.robust) {
      put(`${k}_robust_nodes`, rp.robust.nodes);
      put(`${k}_robust_mw`, rp.robust.nodeMw, 1);
      put(`${k}_robust_cost_b`, rp.robust.costB);
      put(`${k}_robust_success_pct`, 100 * rp.robust.success);
    } else put(`${k}_robust_best_pct`, 100 * (rp.best ?? 0));
  }
  range("central_success_range", Math.min(...central), Math.max(...central));
  put("robust_threshold_pct", 100 * paretoMode(d, "beyond_heritage", R).robust!.threshold);
  put("robust_n", paretoMode(d, "beyond_heritage", R).robust!.n);
  const pickMw = [picks.d60, picks.d100, picks.d180].map((p) => p.nodeMw);
  range("pick_mw", Math.min(...pickMw), Math.max(...pickMw), 1);
  const herMw = [picks.h60, picks.h100, picks.h180];
  range("h_mw", Math.min(...herMw.map((p) => p.nodeMw)), Math.max(...herMw.map((p) => p.nodeMw)), 1);
  range("h_nodes", Math.min(...herMw.map((p) => p.nodes)), Math.max(...herMw.map((p) => p.nodes)));
  const beyond = paretoMode(d, "beyond_heritage", R);
  const singles = beyond.designs.filter((x) => x.nodes === 1);
  const single = singles.reduce((a, b) => (b.node_mw > a.node_mw ? b : a), singles[0]);
  put("single_mw", single.node_mw);
  put("single_days", round(single.train_days, 10));
  put("single_cost_b", single.cost_busd);
  text("single_bind", phrase(BINDING, single.closest_limit, "the binding limit of the biggest single node"));
  const fastest = (r: ReadinessMode, m: VerdictMode) => Math.min(...paretoMode(d, m, r).designs.map((x) => x.train_days));
  put("flown_fastest_days", round(fastest("flown", "beyond_heritage"), 10));
  put("flown_fastest_h_days", round(fastest("flown", "heritage"), 10));
  // Across the eight picks of the default readiness (both verdicts): altitude, radiators, spares, cost, overheads.
  const eight = [picks.d60, picks.d100, picks.d180, picks.d365, picks.h60, picks.h100, picks.h180, picks.h365].map((p) => ({ p, r: evaluateScenario(p.sc, catalog) }));
  const span = (k: string, xs: number[], digits = 0, step = 0) => range(k, step ? round(Math.min(...xs), step) : Math.min(...xs), step ? round(Math.max(...xs), step) : Math.max(...xs), digits);
  span("pick_alt_km", eight.map(({ p }) => p.altKm), 0, 10);
  span("pick_rad_k", eight.map(({ p }) => p.sc.satellite.radiator_temp_k));
  span("pick_junction_c", eight.map(({ r }) => r.sat.thermal.junction_k - 273.15));
  const spares = eight.map(({ p }) => (p.sc.satellite.spare_gpu_fraction ?? 0) * 100);
  txt.pick_spares = `${en(Math.min(...spares), 1)}–${en(Math.max(...spares))}`;
  txt.pick_spares_fr = `${fr(Math.min(...spares), 1)}–${fr(Math.max(...spares))}`;
  span("pick_cost_mw_b", eight.map(({ r }) => r.cost_usd.per_useful_mw_20y / 1e9), 1);
  span("pick_vs_ground", eight.map(({ r }) => r.cost_usd.vs_ground), 1);
  span("pick_rad_pct", eight.map(({ r }) => (1 / r.radiation.goodput - 1) * 100));
  span("pick_dead_pct", eight.map(({ r }) => (1 / r.sat.reliability.capacity_mean - 1) * 100));
  const radiators = new Set(eight.map(({ p }) => p.sc.satellite.radiator));
  if (radiators.size !== 1 || !radiators.has("iss_heritage")) throw new Error(`docFigures: the picks no longer all fly the ISS radiators (${[...radiators]}): update the text`);
  if (eight.some(({ p }) => p.design.archetype.toLowerCase().includes("constellation"))) throw new Error("docFigures: a constellation made the front: update the text");

  // ---- Known projects at 30 MW (Optimiser tab defaults: chips for sale, default readiness, beyond heritage)
  const PROJ_MW = 30;
  put("proj_mw", PROJ_MW);
  const cands = projectCandidates({ model: d.workload.id, fleetMw: PROJ_MW, heritage: false, merchantOnly: true });
  const pass = cands.filter((c) => c.feasible).length;
  const blockers = [...new Set(cands.filter((c) => !c.feasible).map((c) => c.verdict.blocking[0] ?? c.wall?.id))];
  const nouns = blockers.map((id) => phrase(BLOCKER, id, "what blocks a project"));
  text("proj_verdict", [
    pass === 0 ? `none of the ${cands.length} rebuilt on chips for sale passes (${list(nouns.map((n) => n[0]), "or")} block them)`
      : `${pass} of the ${cands.length} rebuilt on chips for sale pass`,
    pass === 0 ? `aucun des ${cands.length} reconstruits sur des puces en vente ne passe (${list(nouns.map((n) => n[1]), "ou")} les bloquent)`
      : `${pass} des ${cands.length} reconstruits sur des puces en vente passent`,
  ]);

  // ---- Hybrid 6 × 6 MW with DiLoCo (hybrid_diloco)
  const hyb = evaluateScenario(preset("hybrid_diloco"), catalog);
  const tbps = hyb.workload.required_gbps_per_node / 1000;
  const net = catalog.networking;
  put("hyb_nodes", hyb.fleet.nodes);
  put("hyb_node_mw", hyb.node.power_kw / 1000, 1);
  put("hyb_days", hyb.workload.train_days ?? NaN);
  put("hyb_months", (hyb.workload.train_days ?? NaN) / 30.44);
  const gpuDays = hyb.fleet.gpus * (hyb.workload.train_days ?? NaN) * hyb.radiation.goodput;
  txt.hyb_gpu_days = `${en(gpuDays / 1e6, 1)} × 10⁶`;
  put("hyb_step_s", hyb.workload.step_s, 1);
  put("hyb_tbps", tbps, 1);
  put("hyb_tbps_h100", (tbps * net.diloco_sync_steps) / 100, 2);
  put("hyb_tbps_16bit", (tbps * 16) / net.diloco_bits, 1);

  // ---- Life of the reference satellite (Orbit page) and Starcloud-1's decay
  const life = simulateLife(ref.satellite, catalog);
  put("life_compute_pct", life.samples[0].compute * 100);
  put("life_power_years", life.events.find((e) => e.id === "power")!.years, 1);
  put("reentry_months", life.reentry_days / 30.44);
  const sc1 = projects.find((p) => p.id === "starcloud_1")!.design!;
  put("sc1_reentry_months", simulateLife(sc1.satellite, catalog).reentry_days / 30.44);

  // ---- Wear: reference satellite, 25 % cold spares, robotic servicing
  const rel = sat.reliability;
  put("wear_eol", rel.capacity_eol * 100);
  put("wear_mean", rel.capacity_mean * 100);
  put("wear_useful", (1 / rel.capacity_mean - 1) * 100);
  const spared = evaluateScenario({ ...ref, satellite: { ...ref.satellite, spare_gpu_fraction: 0.25 } }, catalog);
  put("spare25_eol", spared.sat.reliability.capacity_eol * 100);
  put("spare25_cost", (spared.cost_usd.total / refR.cost_usd.total - 1) * 100);
  put("spare25_useful", (1 - spared.cost_usd.per_useful_mw_20y / refR.cost_usd.per_useful_mw_20y) * 100);
  const robotic = (sc: Scenario) => evaluateScenario({ ...sc, satellite: { ...sc.satellite, maintenance: "robotic" } }, catalog).cost_usd.total / evaluateScenario(sc, catalog).cost_usd.total - 1;
  put("robot_ref_pct", round(robotic(ref) * 100, 10));
  const node5 = { ...st, node: { ...st.node, cells: Math.round(5000 / cellKw) }, fleet: { ...st.fleet, planes: 1, per_plane: 1 } };
  put("robot_node_mw", (node5.node.cells * cellKw) / 1000);
  put("robot_node_pct", round(robotic(node5) * 100, 10));

  // ---- Assembled stations: specialised modules vs. cells (Satellites tab, assembly presets)
  const asm = Object.fromEntries(ASSEMBLY_PRESETS.map((p) => [p.id, evaluateAssembly(p.make(), catalog)]));
  const { distributed: dis, centralised: cen, cells } = asm;
  put("asm_mw", dis.power.compute_kw / 1000, 1);
  const masses = [dis, cen, cells].map((a) => a.mass.total / 1000);
  range("asm_t", round(Math.min(...masses), 10), round(Math.max(...masses), 10));
  put("cable_x", cen.mass.cables / dis.mass.cables);
  put("pipe_x", cen.mass.pipes / dis.mass.pipes);
  put("grouped_mhz", cen.mode_hz * 1000);
  put("distributed_mhz", dis.mode_hz * 1000, 1);
  put("lines_pct", ((dis.mass.cables + dis.mass.pipes) / dis.mass.total) * 100, 1);
  put("truss_dist_m", round(dis.length_m, 5));
  const truss = [dis, cells].map((a) => a.length_m);
  range("truss_m", round(Math.min(...truss), 10), round(Math.max(...truss), 10));

  // ---- Catalogue counts and design-space bounds (c: markers)
  put("n_gpus", catalog.gpus.length);
  put("n_models", catalog.models.length);
  put("n_projects", projects.length);
  put("n_rebuilt", projects.filter((p) => p.design).length);
  put("n_presets", presets.length);
  const space = designSpace(catalog, R);
  put("n_vars", space.length);
  const wings = space.find((v) => v.name === "solar_wings")!;
  put("wings_lo", wings.lo!);
  put("wings_hi", wings.hi!);

  const inline: Record<string, string> = { ...txt };
  for (const [k, [x, digits]] of Object.entries(num)) {
    inline[k] = en(x, digits);
    inline[`${k}_fr`] = fr(x, digits);
  }
  return { inline, blocks: docBlocks() };
}

/** The tables and CLI outputs generated whole. */
function docBlocks(): Record<string, string> {
  const fence = (cmd: string, body: string) => ["```", `$ ${cmd}`, body, "```"].join("\n");
  const table = (rows: string[][]) => ["", ...rows.map((r) => `| ${r.join(" | ")} |`), ""].join("\n");
  const head = (cols: string[]) => [cols, cols.map(() => "---")];
  const st = preset("station_100mw");
  const doses = RADIATION_ALTS.map((alt) => en(sig2(doseRate(alt, DOSE_INC, DOSE_MM, catalog).total)));
  const walls = RADIATION_ALTS.map((alt) => {
    const w = wallsAt(alt).find((x) => x.id === "radiation_restarts")!.mw;
    return `~${en(mwRound(w), mwDigits(w))} MW`;
  });
  const alts = RADIATION_ALTS.map((a) => `${en(a)} km`);
  const bench = runBench();
  const verdict = { match: "match", calibrated: "calibrated on this case", optimistic: "engine optimistic", pessimistic: "engine prudent" } as const;
  const pct = (g: number) => `${g >= 0.005 ? "+" : g <= -0.005 ? "−" : ""}${en(Math.abs(g) * 100)} %`;
  return {
    walls_ref_100kw: fence("uv run orbitalsim walls ref_100kw", cliWalls("ref_100kw")),
    walls_station_100mw: fence("uv run orbitalsim walls station_100mw", cliWalls("station_100mw")),
    radiation_table: table([
      ...head([`Orbit (dawn-dusk SSO, ${DOSE_MM} mm Al)`, ...alts]),
      ["Dose, rad(Si)/year", ...doses],
      [`Largest useful synchronous station (${en(st.satellite.shielding_kg_per_gpu, 1)} kg/GPU)`, ...walls],
    ]),
    model_dose_table: table([
      ...head([`Dose behind ${DOSE_MM} mm Al, ${DOSE_INC}° (rad(Si)/year)`, ...alts]),
      ["Protons + electrons", ...doses.map((x) => `~${x}`)],
    ]),
    validation_table: table([
      ...head(["Case", "Quantity", "Basis", "Reality", "Engine", "Reading (gap)"]),
      ...bench.map((b) => [
        b.craft, b.title[0], b.basis,
        `${en(b.reality, b.digits)} ${b.unit}`, `${en(b.value, b.digits)} ${b.unit}`, `${verdict[b.verdict]} (${pct(b.gap)})`,
      ]),
    ]),
  };
}

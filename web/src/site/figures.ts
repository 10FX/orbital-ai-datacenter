// The headline figures of the project, computed by the engine. The landing page shows them live,
// and `npm run figures` writes them into README.md and docs/MODEL.md so the text never drifts from the model.
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario, firstHardWall, scalingWalls } from "../engine/scenario";
import { designScenario, paretoMode, type ParetoData } from "../components/pareto";
import type { ReadinessMode, Scenario, VerdictMode } from "../engine/types";
import { MC_PROBS, monteCarlo } from "../engine/montecarlo";

export const WALL_IDS = ["station_mass", "radiation_restarts", "station_debris", "station_span"] as const;
export const LOW_KM = 420;
const preset = (id: string) => presets.find((p) => p.id === id)!;

/** Every engine figure of the landing page (no UI, no catalogue counts). */
/** The station's scaling walls (MW) at one altitude: what the landing page's altitude slider shows. */
export function wallsAt(altitudeKm: number) {
  const sc = structuredClone(preset("station_100mw"));
  sc.satellite.altitude_km = altitudeKm;
  const ws = scalingWalls(sc, catalog);
  return WALL_IDS.map((id) => ({ id, mw: (ws.find((w) => w.id === id)?.max_power_kw ?? NaN) / 1000 }));
}

export function keyFigures() {
  const ref = preset("ref_100kw");
  const refR = evaluateScenario(ref, catalog);
  const refWalls = scalingWalls(ref, catalog);
  const st = preset("station_100mw");
  const stR = evaluateScenario(st, catalog);
  const wall = (ws: ReturnType<typeof scalingWalls>, id: string) => (ws.find((w) => w.id === id)?.max_power_kw ?? NaN) / 1000;
  const stationAt = (alt: number) => {
    const sc = structuredClone(st);
    sc.satellite.altitude_km = alt;
    const ws = scalingWalls(sc, catalog);
    return WALL_IDS.map((id) => ({ id, mw: wall(ws, id) }));
  };
  const high = st.satellite.altitude_km;
  const walls = { high: stationAt(high), low: stationAt(LOW_KM) };
  const get = (k: "high" | "low", id: string) => walls[k].find((w) => w.id === id)!.mw;
  const cs = evaluateScenario(preset("constellation_sync"), catalog);
  return {
    kgPerKw: refR.sat.kpi.kg_per_kw,
    wingShare: (refR.sat.mass_kg.solar + refR.sat.mass_kg.radiators) / refR.sat.mass_kg.total,
    satWallKw: firstHardWall(refWalls)?.max_power_kw ?? NaN,
    satWallId: firstHardWall(refWalls)?.id ?? "",
    satHeritageKw: refWalls.find((w) => w.id === "deployed_area")?.max_power_kw ?? NaN,
    highKm: high,
    walls,
    issMw: get("high", "station_mass"),
    debrisMw: get("high", "station_debris"),
    spanMw: get("high", "station_span"),
    radHighMw: get("high", "radiation_restarts"),
    radLowMw: get("low", "radiation_restarts"),
    // Biggest single satellite: the lowest physical wall (not assembly experience) in a low orbit; rigidity barely
    // depends on altitude, so the tighter of the two orbits is kept and the page quotes one rigidity figure.
    ceilingMw: Math.min(get("low", "radiation_restarts"), get("low", "station_debris"), get("low", "station_span"), get("high", "station_span")),
    stationSpan: stR.limits.find((l) => l.id === "station_span")?.limit ?? stR.node.span_m,
    needTbps: cs.workload.required_gbps_per_node / 1000,
    haveTbps: cs.workload.provided_gbps_per_node / 1000,
    csNodes: cs.fleet.nodes,
    minGpus: cs.workload.min_gpus_per_replica,
  };
}
export type KeyFigures = ReturnType<typeof keyFigures>;

/** One design of the optimiser's front (parts of the given readiness, default the file's: flown or announced;
 *  verdict default beyond heritage: heritage size limits shown but not blocking), re-evaluated live.
 *  Null when that study has no design within `days` (the flown parts train nothing in 60 days). */
export function frontPick(d: ParetoData, days: 60 | 100 | 180 | 365, readiness: ReadinessMode = d.default_readiness, mode: VerdictMode = "beyond_heritage") {
  const m = paretoMode(d, mode, readiness);
  const pick = m.highlights.find((h) => new RegExp(`≤ ${days} days`).test(h.label));
  if (!pick) return null;
  const sc = designScenario(d, m.designs[pick.index]);
  const r = evaluateScenario(sc, catalog);
  return {
    sc,
    nodes: r.fleet.nodes,
    nodeMw: r.node.power_kw / 1000,
    fleetMw: r.fleet.power_mw,
    days: r.workload.train_days ?? NaN,
    costB: r.cost_usd.total / 1e9,
    vsGround: r.cost_usd.vs_ground,
    gpus: r.fleet.gpus,
    altKm: sc.satellite.altitude_km,
    spacingKm: r.fleet.neighbour_km,
  };
}

/** Engine figures quoted in the optimiser's notes (a few evaluations): one model copy, the laser gap of a
 *  synchronous constellation, and the time a ~6 MW assembled satellite loses to radiation restarts high and low. */
export function noteFigures(highKm = 800) {
  const cs = evaluateScenario(preset("constellation_sync"), catalog);
  const st = preset("station_100mw");
  const cellKw = evaluateScenario({ ...st, node: { ...st.node, cells: 1 } }, catalog).node.power_kw;
  const cells = Math.max(1, Math.round(6000 / cellKw));
  const waste = (alt: number) =>
    evaluateScenario({ ...st, node: { ...st.node, cells }, satellite: { ...st.satellite, altitude_km: alt } }, catalog).radiation.waste;
  return {
    minGpus: cs.workload.min_gpus_per_replica,
    copyMw: (cs.workload.min_gpus_per_replica * cs.node.power_kw) / Math.max(1, cs.node.gpus) / 1000,
    laserGap: cs.workload.required_gbps_per_node / Math.max(1e-9, cs.workload.provided_gbps_per_node),
    stationMw: (cells * cellKw) / 1000,
    wasteHigh: waste(highKm),
    wasteLow: waste(LOW_KM),
    highKm,
    lowKm: LOW_KM,
  };
}

// ---- Ranges under the documented uncertainties (Monte-Carlo, MODEL.md §24) -----------------------
/** Draws and seed of every range quoted on the landing page and in the docs. */
export const RANGE_N = 500;
export const RANGE_SEED = 1;

/** P5/P50/P95 of training days and cost, and the share of draws that pass and finish within `deadline`. */
export function rangeOf(sc: Scenario, deadline: number | null = null, mode: VerdictMode = "beyond_heritage") {
  const { summary: s } = monteCarlo(sc, catalog, { n: RANGE_N, seed: RANGE_SEED, deadline, mode });
  const q = (k: "train_days" | "cost_usd", p: number) => s.quantiles[k][MC_PROBS.indexOf(p)];
  return {
    days: [q("train_days", 0.05), q("train_days", 0.5), q("train_days", 0.95)] as (number | null)[],
    costB: [q("cost_usd", 0.05), q("cost_usd", 0.5), q("cost_usd", 0.95)].map((x) => (x === null ? null : x / 1e9)),
    success: s.success,
    daysDrivers: s.drivers.train_days,
    costDrivers: s.drivers.cost_usd,
    summary: s,
  };
}

/** A robust pick for a deadline, if the published study has one (written by the robust search, point 56):
 *  read loosely, since only {days, index, success} is relied on. Null when the file has none. */
export function robustPick(d: ParetoData, days: number, readiness: ReadinessMode = d.default_readiness, mode: VerdictMode = "beyond_heritage") {
  const m = paretoMode(d, mode, readiness) as unknown as { robust?: unknown; designs: ReturnType<typeof paretoMode>["designs"] };
  const raw = m.robust;
  const list: unknown[] = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw as Record<string, unknown>) : [];
  const hit = list.find((x): x is { days: number; index: number; success: number } => {
    const o = x as { days?: unknown; index?: unknown; success?: unknown };
    return typeof o?.days === "number" && o.days === days && typeof o.index === "number" && typeof o.success === "number";
  });
  if (!hit || !m.designs[hit.index]) return null;
  const sc = designScenario(d, m.designs[hit.index]);
  const r = evaluateScenario(sc, catalog);
  return { sc, success: hit.success, nodes: r.fleet.nodes, nodeMw: r.node.power_kw / 1000, days: r.workload.train_days ?? NaN, costB: r.cost_usd.total / 1e9 };
}

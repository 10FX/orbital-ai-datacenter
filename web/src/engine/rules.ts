// Rules shared by both engines and by the three searches (grid, NSGA-II here and in Python):
// which parts a readiness mode allows, what kind of constraint each limit is, and in which
// verdict mode it blocks a design. The data lives in data/catalog.json (`rules`); the Python
// twin is engine/src/orbitalsim/rules.py.
import { partsOf } from "./satellite";
import type { ScenarioResult } from "./scenario";
import type { Catalog, ConstraintKind, Limit, ReadinessMode, ReadinessStatus, Scenario, VerdictMode } from "./types";

export const VERDICT_MODES: VerdictMode[] = ["beyond_heritage", "heritage"];
export const READINESS_MODES: ReadinessMode[] = ["flown", "announced", "prospective"];

// ---- Constraints ----------------------------------------------------------------------------

/** Kind of a limit and the verdict modes where it blocks, read from the catalogue (every limit id must be listed). */
export function constraintRule(cat: Catalog, id: string): { kind: ConstraintKind; blocks: VerdictMode[]; cap: boolean } {
  const r = cat.rules.limits[id];
  if (!r) throw new Error(`Limit "${id}" has no entry in catalog.rules.limits`);
  return { kind: r.kind, blocks: [...(r.blocks ?? cat.rules.constraint_kinds[r.kind].blocks)], cap: !!r.cap };
}

/** How close a limit is, for sorting and "near a limit": a count cap (8 wings) at or under its value is not near anything. */
export const closeness = (l: Pick<Limit, "ratio" | "cap">) => (l.cap && l.ratio <= 1 ? 0 : l.ratio);

/** Whether this limit, when exceeded, stops a design in this verdict mode. */
export const blocksIn = (l: Pick<Limit, "blocks">, mode: VerdictMode) => l.blocks.includes(mode);

/** Exceeded: a ratio above 1, or not a number at all. */
export const exceeded = (l: Pick<Limit, "ratio">) => !(l.ratio <= 1);

export interface Verdict {
  feasible: boolean;
  /** Ids of the blocking limits that are exceeded, most exceeded first. */
  blocking: string[];
  /** Sum of the excess of the blocking limits (10 per non-finite ratio, +10 if the run cannot happen): the optimisers' constraint. */
  violation: number;
}

/** The one verdict every search uses: blocking limits within 1, and a training run that can happen. */
export function verdict(r: ScenarioResult, mode: VerdictMode): Verdict {
  let violation = 0;
  const over: Limit[] = [];
  for (const l of r.limits) {
    if (!blocksIn(l, mode)) continue;
    if (exceeded(l)) over.push(l);
    violation += Number.isFinite(l.ratio) ? Math.max(0, l.ratio - 1) : 10;
  }
  const d = r.workload.train_days;
  const runs = r.workload.feasible && d !== null && Number.isFinite(d) && d > 0;
  if (!runs) violation += 10;
  return { feasible: !over.length && runs, blocking: over.map((l) => l.id), violation };
}

/** The verdict mode of the "heritage" switch of the optimisers and the Pareto JSON. */
export const verdictMode = (heritage: boolean): VerdictMode => (heritage ? "heritage" : "beyond_heritage");

// ---- Readiness ------------------------------------------------------------------------------

type WithEvidence = { id: string; evidence?: { status: ReadinessStatus; trl: number } };

/** A part with no readiness block (a custom part) is a hypothesis: treated as a concept. */
export const statusOf = (x: WithEvidence | { evidence?: { status: ReadinessStatus } }): ReadinessStatus => x.evidence?.status ?? "concept";

export const allowsStatus = (cat: Catalog, mode: ReadinessMode, status: ReadinessStatus) => cat.rules.readiness.modes[mode].statuses.includes(status);

/** The strictest readiness mode that allows this status. */
export function modeOfStatus(cat: Catalog, status: ReadinessStatus): ReadinessMode {
  return cat.rules.readiness.order.find((m) => allowsStatus(cat, m, status)) ?? "prospective";
}

/** Ids of a catalogue list allowed by a readiness mode, in catalogue order. `search` also drops what the optimisers leave out. */
export function allowedIds(cat: Catalog, list: string, mode: ReadinessMode, search = false): string[] {
  const items = (cat as unknown as Record<string, WithEvidence[]>)[list];
  const skip = new Set(search ? cat.rules.readiness.exclude_from_search : []);
  return items.filter((x) => allowsStatus(cat, mode, statusOf(x)) && !skip.has(x.id)).map((x) => x.id);
}

/** The parts each search may pick in a readiness mode (merchant GPUs only: a captive chip flies only on its maker's satellites). */
export function searchParts(cat: Catalog, mode: ReadinessMode) {
  const merchant = new Set(cat.gpus.filter((g) => g.availability !== "captive").map((g) => g.id));
  return {
    gpus: allowedIds(cat, "gpus", mode, true).filter((id) => merchant.has(id)),
    solar: allowedIds(cat, "solar", mode, true),
    radiators: allowedIds(cat, "radiators", mode, true),
    isl: allowedIds(cat, "isl_terminals", mode, true),
    launchers: allowedIds(cat, "launchers", mode, true),
    pmad: allowedIds(cat, "pmad", mode, true),
    thrusters: allowedIds(cat, "thrusters", mode, true),
  };
}

export interface PartReadiness { list: string; id: string; name: string; status: ReadinessStatus; trl: number; mode: ReadinessMode }

/** Readiness of every part a design flies (auxiliaries at their defaults when left on auto) and of the cooling loop. */
export function partReadiness(sc: Scenario, cat: Catalog): PartReadiness[] {
  const s = sc.satellite;
  const p = partsOf(s, cat);
  const ids: [string, string][] = [
    ["gpus", s.gpu], ["hosts", p.host], ["solar", s.solar], ["radiators", s.radiator], ["batteries", s.battery],
    ["pmad", p.pmad], ["adcs", p.adcs], ["avionics", p.avionics], ["downlinks", p.downlink],
    ["isl_terminals", s.isl], ["thrusters", s.thruster], ["launchers", s.launcher],
  ];
  const out: PartReadiness[] = [];
  for (const [list, id] of ids) {
    const item = ((cat as unknown as Record<string, (WithEvidence & { name: string })[]>)[list] ?? []).find((x) => x.id === id);
    if (!item) continue;
    const status = statusOf(item);
    out.push({ list, id, name: item.name, status, trl: item.evidence?.trl ?? 1, mode: modeOfStatus(cat, status) });
  }
  for (const sys of cat.rules.readiness.systems) {
    const e = (cat as unknown as Record<string, { evidence?: { status: ReadinessStatus; trl: number } }>)[sys]?.evidence;
    if (!e) continue;
    out.push({ list: sys, id: sys, name: sys, status: e.status, trl: e.trl, mode: modeOfStatus(cat, e.status) });
  }
  return out;
}

/** The strictest readiness mode a design satisfies, and the parts that set it (the least mature ones). */
export function scenarioReadiness(sc: Scenario, cat: Catalog): { mode: ReadinessMode; parts: PartReadiness[]; weakest: PartReadiness[] } {
  const parts = partReadiness(sc, cat);
  const order = cat.rules.readiness.order;
  const rank = (m: ReadinessMode) => order.indexOf(m);
  const worst = parts.reduce((m, x) => (rank(x.mode) > rank(m) ? x.mode : m), order[0]);
  return { mode: worst, parts, weakest: parts.filter((x) => x.mode === worst && worst !== order[0]) };
}

/** Whether a design only uses parts a readiness mode allows. */
export const satisfies = (sc: Scenario, cat: Catalog, mode: ReadinessMode) => partReadiness(sc, cat).every((p) => allowsStatus(cat, mode, p.status));

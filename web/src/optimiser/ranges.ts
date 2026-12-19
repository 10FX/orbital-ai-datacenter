// Limits as ranges (Results page). Every limit of one satellite is turned into the range of
// sizes it allows: a floor, a cap, both, or none at all. Their intersection is the band of
// sizes that can be built; an empty band names the two limits that cross. Pure functions, so
// the search runs in a web worker and in tests. The physics stays in engine/scenario.ts: this
// file only asks it, size after size, where each ratio crosses 1.
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import { blocksIn, exceeded } from "../engine/rules";
import type { Catalog, Limit, Scenario, VerdictMode } from "../engine/types";

/** Limits that belong to the fleet or the run, not to one satellite: left out of a satellite's band. */
export const FLEET_LIMITS = new Set([
  "model_fit", "training_window", "launch_cadence", "budget", "isl_bandwidth", "isl_terminals", "isl_range",
  "cluster_spacing", "station_span", "station_mass", "station_debris",
]);

export interface LimitRange {
  id: string;
  label: string;
  group: Limit["group"];
  kind: Limit["kind"];
  /** Smallest compute power it allows, kW (null = no floor in the range searched). */
  lo_kw: number | null;
  /** Largest compute power it allows, kW (null = no cap in the range searched). */
  hi_kw: number | null;
  /** Exceeded at every size: this limit alone rules the design out. */
  never: boolean;
}

export interface Band {
  /** Compute kW one GPU brings with its host share. */
  kw_per_gpu: number;
  /** The sizes every blocking limit allows, in GPUs and in kW (null when the band is empty). */
  lo_gpus: number | null; hi_gpus: number | null;
  lo_kw: number | null; hi_kw: number | null;
  /** The limit that sets the floor and the one that sets the cap of the band. */
  floor: string | null; cap: string | null;
  /** Every blocking limit that bounds the size, or rules the design out. */
  ranges: LimitRange[];
}

const MAX_GPUS = 40000;
/** Log-spaced GPU counts from 1 to MAX_GPUS: where every limit is first sampled. */
export const SCAN: number[] = (() => {
  const out: number[] = [];
  for (let k = 0; k <= 30; k++) {
    const n = Math.round(MAX_GPUS ** (k / 30));
    if (!out.includes(n)) out.push(n);
  }
  return out;
})();

/** One satellite of `gpus` accelerators, flown alone. */
export const withGpus = (sc: Scenario, gpus: number): Scenario => ({
  ...sc, satellite: { ...sc.satellite, gpu_count: gpus }, node: { type: "satellite", cells: 1 },
  fleet: { ...sc.fleet, planes: 1, per_plane: 1 },
});

/** The satellite-level limits of a result that block in this mode. */
export const satLimits = (r: ScenarioResult, mode: VerdictMode) => r.limits.filter((l) => !FLEET_LIMITS.has(l.id) && blocksIn(l, mode));

/** Whether every satellite-level blocking limit holds. */
export const satOk = (r: ScenarioResult, mode: VerdictMode) => satLimits(r, mode).every((l) => !exceeded(l));

/** Largest n in [a, b] where ok(n) holds, given ok(a) and not ok(b). */
function edgeUp(a: number, b: number, ok: (n: number) => boolean): number {
  while (b - a > 1) {
    const m = Math.floor((a + b) / 2);
    if (ok(m)) a = m; else b = m;
  }
  return a;
}
/** Smallest n in [a, b] where ok(n) holds, given not ok(a) and ok(b). */
function edgeDown(a: number, b: number, ok: (n: number) => boolean): number {
  while (b - a > 1) {
    const m = Math.floor((a + b) / 2);
    if (ok(m)) b = m; else a = m;
  }
  return b;
}

/**
 * The band of sizes one satellite design can take: every blocking limit sampled on SCAN, its
 * floor and cap refined by bisection when `refine` is set (the quick pass of the search skips it).
 */
export function satelliteBand(sc: Scenario, cat: Catalog, mode: VerdictMode, refine = true): Band {
  const cache = new Map<number, ScenarioResult>();
  const run = (n: number) => {
    let r = cache.get(n);
    if (!r) { r = evaluateScenario(withGpus(sc, n), cat); cache.set(n, r); }
    return r;
  };
  const kwPerGpu = run(SCAN[SCAN.length - 1]).sat.power.compute_kw / SCAN[SCAN.length - 1];
  const scans = SCAN.map((n) => satLimits(run(n), mode));
  const ids = [...new Set(scans.flatMap((ls) => ls.map((l) => l.id)))];
  const ranges: LimitRange[] = [];
  let lo = 1, hi = SCAN[SCAN.length - 1];
  let floor: string | null = null, cap: string | null = null;
  let empty = false;
  for (const id of ids) {
    const okAt = scans.map((ls) => { const l = ls.find((x) => x.id === id); return !l || !exceeded(l); });
    const first = okAt.indexOf(true);
    const label = scans.flatMap((ls) => ls).find((l) => l.id === id)!;
    if (first < 0) {
      ranges.push({ id, label: label.label, group: label.group, kind: label.kind, lo_kw: null, hi_kw: null, never: true });
      empty = true;
      continue;
    }
    // The first run of sizes that pass (limits here are monotone in size, or flat).
    let last = first;
    while (last + 1 < okAt.length && okAt[last + 1]) last++;
    const okN = (n: number) => { const l = satLimits(run(n), mode).find((x) => x.id === id); return !l || !exceeded(l); };
    let a = SCAN[first], b = SCAN[last];
    if (first > 0) a = refine ? edgeDown(SCAN[first - 1], SCAN[first], okN) : SCAN[first];
    if (last < SCAN.length - 1) b = refine ? edgeUp(SCAN[last], SCAN[last + 1], okN) : SCAN[last];
    const hasFloor = first > 0, hasCap = last < SCAN.length - 1;
    if (!hasFloor && !hasCap) continue;
    ranges.push({ id, label: label.label, group: label.group, kind: label.kind, lo_kw: hasFloor ? a * kwPerGpu : null, hi_kw: hasCap ? b * kwPerGpu : null, never: false });
    if (hasFloor && a > lo) { lo = a; floor = id; }
    if (hasCap && b < hi) { hi = b; cap = id; }
  }
  if (lo > hi) empty = true;
  ranges.sort((x, y) => (x.never === y.never ? (x.hi_kw ?? Infinity) - (y.hi_kw ?? Infinity) : x.never ? -1 : 1));
  return {
    kw_per_gpu: kwPerGpu,
    lo_gpus: empty ? null : lo, hi_gpus: empty ? null : hi,
    lo_kw: empty ? null : lo * kwPerGpu, hi_kw: empty ? null : hi * kwPerGpu,
    floor, cap, ranges,
  };
}

/** Up to `k` log-spaced integers from a to b, both ends included. */
export function logSteps(a: number, b: number, k: number): number[] {
  if (b <= a) return [a];
  const out: number[] = [];
  for (let i = 0; i < k; i++) {
    const n = Math.round(a * (b / a) ** (i / (k - 1)));
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

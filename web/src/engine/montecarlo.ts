// Monte-Carlo over the uncertain assumptions (catalog.uncertainty, MODEL.md §24). Each draw sets
// every knob at once: log-triangular on its plausible range [low, high] with its mode at 1 (the
// catalogue value), knobs of a group correlated through a shared normal factor. The scenario is
// evaluated under each draw; the summary gives quantiles, how often the design passes, and which
// knobs drive each output. Same seed, same draws and results as orbitalsim/montecarlo.py.
import { applyAssumptions, KNOBS, type Assumptions } from "./assumptions";
import { verdict } from "./rules";
import { evaluateScenario, firstHardWall, scalingWalls } from "./scenario";
import type { Catalog, Scenario, VerdictMode } from "./types";

/** Deterministic uniform numbers in [0, 1) (mulberry32, as the NSGA-II search). */
export function mulberry32(seed: number) {
  let t = seed >>> 0;
  const next = () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return (r ^ (r >>> 14)) >>> 0;
  };
  return { u32: next, next: () => next() / 4294967296 };
}

/** Standard normal from two uniforms (Box-Muller, cosine branch only). */
function normal(rand: () => number): number {
  const u1 = rand(), u2 = rand();
  return Math.sqrt(-2 * Math.log(1 - u1)) * Math.cos(2 * Math.PI * u2);
}

/** Normal CDF via erfc (Numerical Recipes erfcc, fractional error < 1.2e-7: enough for sampling). */
export function normCdf(z: number): number {
  const x = -z / Math.SQRT2;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.5 * ax);
  const e = t * Math.exp(-ax * ax - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return 0.5 * (x >= 0 ? e : 2 - e);
}

/** Inverse CDF of the log-triangular law on [low, high] with its mode at 1. */
export function logTriangular(u: number, low: number, high: number): number {
  const a = Math.log(low), b = Math.log(high);
  if (!(b > a)) return 1;
  const fc = -a / (b - a);
  const x = u < fc ? a + Math.sqrt(u * (b - a) * -a) : b - Math.sqrt((1 - u) * (b - a) * b);
  return Math.exp(x);
}

/** n draws of every knob, as multipliers. */
export function drawKnobs(cat: Catalog, n: number, seed: number): Assumptions[] {
  const rand = mulberry32(seed).next;
  const groups = cat.uncertainty.groups;
  const out: Assumptions[] = [];
  for (let i = 0; i < n; i++) {
    const g = groups.map(() => normal(rand));
    const d: Assumptions = {};
    for (const k of KNOBS) {
      const gi = groups.findIndex((x) => k.id in x.loadings);
      const lam = gi >= 0 ? groups[gi].loadings[k.id] : 0;
      const z = lam * (gi >= 0 ? g[gi] : 0) + Math.sqrt(1 - lam * lam) * normal(rand);
      d[k.id] = logTriangular(normCdf(z), k.low, k.high);
    }
    out.push(d);
  }
  return out;
}

export const MC_OUTPUTS = ["train_days", "cost_usd", "node_kw", "radiation_waste"] as const;
export type McOutput = (typeof MC_OUTPUTS)[number];

export interface McDraw {
  knobs: Assumptions;
  /** Null when the run cannot happen (no finite training time). */
  out: Record<McOutput, number | null>;
  feasible: boolean;
  blocking: string[];
  /** Ratios of the limits asked for with `track` (to find which knobs push a given limit). */
  ratios?: Record<string, number>;
}

export interface McSummary {
  n: number;
  seed: number;
  mode: VerdictMode;
  deadline: number | null;
  /** Share of draws feasible under the verdict (and within the deadline, if any). */
  success: number;
  /** P5, P25, P50, P75, P95 of each output (null = beyond every finite draw). */
  quantiles: Record<McOutput, (number | null)[]>;
  /** Spearman rank correlation of each knob with each output, strongest first. */
  drivers: Record<McOutput, { id: string; rho: number }[]>;
  /** How often each limit blocks. */
  blockedBy: { id: string; share: number }[];
}

export const MC_PROBS = [0.05, 0.25, 0.5, 0.75, 0.95];

const fin = (x: number | null | undefined) => (x !== null && x !== undefined && Number.isFinite(x) ? x : null);

/** Linear-interpolated quantile (numpy's default); null values count as +∞. */
export function quantile(sorted: number[], p: number): number | null {
  const n = sorted.length;
  if (!n) return null;
  const pos = (n - 1) * p;
  const lo = Math.floor(pos), hi = Math.min(n - 1, lo + 1), f = pos - lo;
  const a = sorted[lo], b = sorted[hi];
  if (!Number.isFinite(a)) return null;
  if (!Number.isFinite(b)) return f === 0 ? a : null;
  return a + (b - a) * f;
}

/** Ranks from 1, ties averaged. */
function ranks(v: number[]): number[] {
  const idx = v.map((_, i) => i).sort((i, j) => (v[i] === v[j] ? i - j : v[i] < v[j] ? -1 : 1));
  const r = new Array<number>(v.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && v[idx[j + 1]] === v[idx[i]]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k]] = avg;
    i = j + 1;
  }
  return r;
}

export function spearman(x: number[], y: number[]): number {
  const rx = ranks(x), ry = ranks(y);
  const n = x.length;
  const mx = rx.reduce((s, v) => s + v, 0) / n, my = ry.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (rx[i] - mx) * (ry[i] - my);
    sxx += (rx[i] - mx) ** 2;
    syy += (ry[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

export interface McOptions {
  n?: number;
  seed?: number;
  mode?: VerdictMode;
  /** Days the run must finish in to count as a success. */
  deadline?: number | null;
  /** Limit ids whose ratio each draw records. */
  track?: string[];
}

/** Evaluates a scenario under n draws of the uncertain knobs (on top of the given catalogue, left alone). */
export function monteCarlo(sc: Scenario, cat: Catalog, opt: McOptions = {}): { draws: McDraw[]; summary: McSummary } {
  const n = opt.n ?? 200, seed = opt.seed ?? 1, mode = opt.mode ?? "beyond_heritage", deadline = opt.deadline ?? null, track = opt.track ?? [];
  const work = structuredClone(cat);
  const bases = new WeakMap<object, Record<string, number>>();
  const draws: McDraw[] = drawKnobs(cat, n, seed).map((knobs) => {
    applyAssumptions(work, knobs, bases);
    const r = evaluateScenario(sc, work);
    const v = verdict(r, mode);
    return {
      knobs,
      out: { train_days: fin(r.workload.train_days), cost_usd: fin(r.cost_usd.total), node_kw: fin(r.node.power_kw), radiation_waste: fin(r.radiation.waste) },
      feasible: v.feasible,
      blocking: v.blocking,
      ...(track.length ? { ratios: Object.fromEntries(track.map((id) => [id, r.limits.find((l) => l.id === id)?.ratio ?? 0])) } : {}),
    };
  });
  return { draws, summary: summarise(draws, { n, seed, mode, deadline }) };
}

export function summarise(draws: McDraw[], o: { n: number; seed: number; mode: VerdictMode; deadline: number | null }): McSummary {
  const val = (d: McDraw, k: McOutput) => d.out[k] ?? Infinity;
  const ok = draws.filter((d) => d.feasible && (o.deadline === null || (d.out.train_days !== null && d.out.train_days <= o.deadline))).length;
  const quantiles = {} as McSummary["quantiles"];
  const drivers = {} as McSummary["drivers"];
  for (const k of MC_OUTPUTS) {
    const v = draws.map((d) => val(d, k));
    const sorted = [...v].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    quantiles[k] = MC_PROBS.map((p) => quantile(sorted, p));
    drivers[k] = KNOBS.map((kn) => ({ id: kn.id, rho: spearman(draws.map((d) => d.knobs[kn.id]), v) })).sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho) || (a.id < b.id ? -1 : 1));
  }
  const count = new Map<string, number>();
  for (const d of draws) for (const id of d.blocking) count.set(id, (count.get(id) ?? 0) + 1);
  const blockedBy = [...count].map(([id, c]) => ({ id, share: c / draws.length })).sort((a, b) => b.share - a.share || (a.id < b.id ? -1 : 1));
  return { ...o, success: draws.length ? ok / draws.length : 0, quantiles, drivers, blockedBy };
}

// ---- Maximum power of one satellite under the draws -----------------------------------------
// The first scaling wall (scalingWalls: the design grown until a blocking limit binds) costs a few
// milliseconds per draw, ~100× an evaluation, so it runs on its own, usually on fewer draws: the
// first n draws of a seed are the same whatever the total, so they match the main run's first n.

export interface WallDraw {
  knobs: Assumptions;
  /** Compute power at the first blocking wall, kW (null: no wall below the search's upper size). */
  wall_kw: number | null;
  wall_id: string | null;
}

export interface WallSummary {
  n: number;
  seed: number;
  /** P5, P25, P50, P75, P95 of the wall, kW (null = no wall). */
  quantiles: (number | null)[];
  drivers: { id: string; rho: number }[];
  /** Which limit is the first wall, how often. */
  walls: { id: string; share: number }[];
}

/** One draw's first blocking wall (the catalogue given is the draw's). */
export function wallDraw(sc: Scenario, cat: Catalog, knobs: Assumptions): WallDraw {
  const w = firstHardWall(scalingWalls(sc, cat));
  return { knobs, wall_kw: w ? fin(w.max_power_kw) : null, wall_id: w ? w.id : null };
}

/** First wall of a satellite under n draws (seed as monteCarlo). */
export function wallMonteCarlo(sc: Scenario, cat: Catalog, opt: { n?: number; seed?: number } = {}): { draws: WallDraw[]; summary: WallSummary } {
  const n = opt.n ?? 100, seed = opt.seed ?? 1;
  const work = structuredClone(cat);
  const bases = new WeakMap<object, Record<string, number>>();
  const draws = drawKnobs(cat, n, seed).map((k) => {
    applyAssumptions(work, k, bases);
    return wallDraw(sc, work, k);
  });
  return { draws, summary: summariseWalls(draws, n, seed) };
}

export function summariseWalls(draws: WallDraw[], n: number, seed: number): WallSummary {
  const v = draws.map((d) => d.wall_kw ?? Infinity);
  const sorted = [...v].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const drivers = KNOBS.map((kn) => ({ id: kn.id, rho: spearman(draws.map((d) => d.knobs[kn.id]), v) })).sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho) || (a.id < b.id ? -1 : 1));
  const count = new Map<string, number>();
  for (const d of draws) if (d.wall_id) count.set(d.wall_id, (count.get(d.wall_id) ?? 0) + 1);
  const walls = [...count].map(([id, c]) => ({ id, share: c / draws.length })).sort((a, b) => b.share - a.share || (a.id < b.id ? -1 : 1));
  return { n, seed, quantiles: MC_PROBS.map((p) => quantile(sorted, p)), drivers, walls };
}

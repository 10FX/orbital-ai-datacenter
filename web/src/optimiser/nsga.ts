// NSGA-II in the browser: the same design space, decoding and constraints as the Python study
// (engine/src/orbitalsim/constellation.py), with two objectives shown live: total cost and training days.
// Runs in a Web Worker (nsga.worker.ts) so the page stays smooth; pure functions, testable in Node.
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import { blocksIn, searchParts, verdict, verdictMode } from "../engine/rules";
import type { Catalog, ReadinessMode, Scenario, Strategy } from "../engine/types";

/** Fewest wings a searched satellite flies; the most is the catalogue's rule (limits.max_solar_wings). */
const MIN_WINGS = 2;

interface Var { name: string; kind: "choice" | "int" | "real"; options?: readonly string[]; lo?: number; hi?: number; log?: boolean }

const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
function decodeVar(v: Var, u: number): string | number {
  u = clamp01(u);
  if (v.kind === "choice") return v.options![Math.min(v.options!.length - 1, Math.floor(u * v.options!.length))];
  const lo = v.lo!, hi = v.hi!;
  const x = v.log ? Math.exp(Math.log(lo) + u * (Math.log(hi) - Math.log(lo))) : lo + u * (hi - lo);
  return v.kind === "int" ? Math.round(x) : x;
}

/** Parts allowed by the readiness mode (catalog.rules.readiness), in the same order as the Python study. */
export function designSpace(cat: Catalog, readiness: ReadinessMode): Var[] {
  const t = searchParts(cat, readiness);
  return [
    { name: "node_type", kind: "choice", options: ["satellite", "station"] },
    { name: "gpu", kind: "choice", options: t.gpus },
    { name: "gpu_count", kind: "int", lo: 8, hi: 2000, log: true },
    { name: "cells", kind: "int", lo: 2, hi: 3000, log: true },
    { name: "solar", kind: "choice", options: t.solar },
    { name: "solar_wings", kind: "int", lo: MIN_WINGS, hi: cat.limits.max_solar_wings ?? 8 },
    { name: "radiator", kind: "choice", options: t.radiators },
    { name: "radiator_temp_k", kind: "real", lo: 300, hi: 365 },
    { name: "isl", kind: "choice", options: t.isl },
    { name: "isl_count", kind: "int", lo: 1, hi: 16 },
    { name: "launcher", kind: "choice", options: t.launchers },
    { name: "altitude_km", kind: "real", lo: 400, hi: 1500 },
    { name: "shielding_kg_per_gpu", kind: "real", lo: 0, hi: 12 },
    { name: "orbit", kind: "choice", options: ["sso_dawn_dusk", "inclined"] },
    { name: "nodes", kind: "int", lo: 1, hi: 1000, log: true },
    { name: "layout", kind: "choice", options: ["walker", "cluster"] },
    { name: "planes_exp", kind: "real", lo: 0, hi: 1 },
    { name: "cluster_spacing_km", kind: "real", lo: 0.1, hi: 500, log: true },
    { name: "strategy", kind: "choice", options: ["diloco", "sync", "sparseloco", "pipeline"] },
    { name: "spare_gpu_fraction", kind: "real", lo: 0, hi: 0.6 },
    { name: "maintenance", kind: "choice", options: ["none", "robotic"] },
    { name: "pmad", kind: "choice", options: t.pmad },
    { name: "thruster", kind: "choice", options: t.thrusters },
  ];
}

export function decode(u: number[], space: Var[], base: Scenario): Scenario {
  const v: Record<string, string | number> = {};
  space.forEach((x, i) => (v[x.name] = decodeVar(x, u[i])));
  const sc = structuredClone(base);
  const s = sc.satellite as unknown as Record<string, unknown>;
  for (const k of ["gpu", "gpu_count", "solar", "solar_wings", "radiator", "isl", "isl_count", "launcher", "orbit", "pmad", "thruster"]) s[k] = v[k];
  delete sc.satellite.host; // the accelerator's own host
  sc.satellite.radiator_temp_k = Math.round((v.radiator_temp_k as number) * 10) / 10;
  sc.satellite.altitude_km = Math.round(v.altitude_km as number);
  sc.satellite.shielding_kg_per_gpu = Math.round((v.shielding_kg_per_gpu as number) * 100) / 100;
  sc.satellite.spare_gpu_fraction = Math.round((v.spare_gpu_fraction as number) * 1000) / 1000;
  sc.satellite.maintenance = v.maintenance as "none" | "robotic";
  if (v.orbit === "inclined") sc.satellite.inclination_deg = 53;
  sc.satellite.thruster_count = Math.max(2, Math.ceil(sc.satellite.gpu_count / 200));
  const station = v.node_type === "station";
  sc.node = { ...sc.node, type: v.node_type as "satellite" | "station", cells: station ? (v.cells as number) : 1 };
  const nodes = v.nodes as number;
  let planes = 1, per = nodes;
  if (v.layout === "walker") {
    planes = Math.max(1, Math.round(nodes ** (v.planes_exp as number)));
    per = Math.ceil(nodes / planes);
  }
  sc.fleet = { layout: v.layout as "walker" | "cluster", planes, per_plane: per, phasing: planes > 1 ? 1 : 0, cluster_spacing_km: Math.round((v.cluster_spacing_km as number) * 100) / 100 };
  sc.strategy = v.strategy as Strategy;
  sc.id = undefined;
  return sc;
}

/** Inverse of decode (approximately): to start the search from known designs. */
export function encode(sc: Scenario, space: Var[]): number[] {
  const s = sc.satellite as unknown as Record<string, string | number>;
  const nodes = Math.max(1, sc.fleet.planes * sc.fleet.per_plane);
  const val: Record<string, string | number> = {
    ...s,
    node_type: sc.node.type,
    cells: sc.node.cells,
    nodes,
    layout: sc.fleet.layout,
    planes_exp: nodes > 1 ? Math.log(sc.fleet.planes) / Math.log(nodes) : 0,
    cluster_spacing_km: sc.fleet.cluster_spacing_km,
    strategy: sc.strategy,
    spare_gpu_fraction: sc.satellite.spare_gpu_fraction ?? 0,
    maintenance: sc.satellite.maintenance ?? "none",
  };
  return space.map((v) => {
    const x = val[v.name];
    if (v.kind === "choice") {
      // Left on auto (undefined): the first option, the catalogue's default; unknown: the middle.
      const i = x === undefined || x === null ? 0 : v.options!.indexOf(x as string);
      return i < 0 ? 0.5 : (i + 0.5) / v.options!.length;
    }
    const c = Math.max(v.lo!, Math.min(v.hi!, x as number));
    return v.log ? (Math.log(c) - Math.log(v.lo!)) / (Math.log(v.hi!) - Math.log(v.lo!)) : (c - v.lo!) / (v.hi! - v.lo!);
  });
}

/** One hand-made starting point per architecture family (as in the Python study), so none is missed by chance. */
export function archetypeSeeds(base: Scenario): Scenario[] {
  const rows: [Scenario["node"]["type"], number, number, number, number, "walker" | "cluster", Strategy][] = [
    ["satellite", 83, 1, 2, 200, "walker", "sync"],
    ["satellite", 600, 1, 8, 36, "cluster", "diloco"],
    ["satellite", 1200, 1, 8, 1, "cluster", "diloco"],
    ["station", 55, 60, 2, 6, "cluster", "diloco"],
    ["station", 55, 400, 4, 1, "cluster", "diloco"],
    ["station", 55, 30, 2, 40, "walker", "sync"],
    ["station", 106, 16, 8, 25, "cluster", "diloco"],
    ["satellite", 400, 1, 8, 168, "walker", "pipeline"],
  ];
  return rows.map(([type, gpus, cells, wings, nodes, layout, strategy]) => {
    const sc = structuredClone(base);
    // Radiators at 350 K (junction 92 °C): hotter chips die ~2× faster every 10 K.
    Object.assign(sc.satellite, { gpu_count: gpus, solar_wings: wings, isl: "lct_100g", isl_count: 4, altitude_km: 650, radiator_temp_k: 350 });
    if (type === "station" && gpus === 106 && cells === 16 && nodes === 25) {
      // Last front's 2-month design, cooled to 355 K (it ran at 363 K) with two terminals per cell.
      Object.assign(sc.satellite, { radiator: "iss_heritage", radiator_temp_k: 355, isl_count: 2, altitude_km: 520, shielding_kg_per_gpu: 6.7 });
    }
    sc.node = { ...sc.node, type, cells };
    sc.fleet = { layout, planes: 1, per_plane: nodes, phasing: 0, cluster_spacing_km: 10 };
    sc.strategy = strategy;
    return sc;
  });
}

export interface Assessed { cost: number; days: number; violation: number; feasible: boolean; blocking: string[]; r: ScenarioResult }

/** Objectives (B USD, days) and the shared verdict (engine/rules.ts); strict = the "heritage" verdict mode. */
export function assess(sc: Scenario, cat: Catalog, strict: boolean): Assessed {
  const r = evaluateScenario(sc, cat);
  const v = verdict(r, verdictMode(strict));
  return { cost: r.cost_usd.total / 1e9, days: r.workload.train_days || 1e6, violation: v.violation, feasible: v.feasible, blocking: v.blocking, r };
}

/** Limits that block in this mode and grow with the design, money and schedule aside: the Python study's margin. */
export const physicalWorst = (r: ScenarioResult, strict = false) =>
  r.limits
    .filter((l) => l.scales && l.kind !== "programme" && blocksIn(l, verdictMode(strict)))
    .reduce<{ id: string; ratio: number } | null>((m, l) => (!m || l.ratio > m.ratio ? { id: l.id, ratio: l.ratio } : m), null);

// --- NSGA-II -----------------------------------------------------------------------------------

interface Ind { x: number[]; f: [number, number]; cv: number; rank: number; crowd: number; a: Assessed }

/** Deterministic random numbers (mulberry32), so a run can be replayed. */
export function rng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Constrained domination (Deb): feasible beats infeasible, lower violation beats higher, then Pareto.
function dominates(a: Ind, b: Ind) {
  if (a.cv > 0 || b.cv > 0) return a.cv < b.cv;
  return a.f[0] <= b.f[0] && a.f[1] <= b.f[1] && (a.f[0] < b.f[0] || a.f[1] < b.f[1]);
}

function sortFronts(pop: Ind[]): Ind[][] {
  const S = pop.map(() => [] as number[]);
  const n = pop.map(() => 0);
  const fronts: number[][] = [[]];
  for (let p = 0; p < pop.length; p++) {
    for (let q = 0; q < pop.length; q++) {
      if (p === q) continue;
      if (dominates(pop[p], pop[q])) S[p].push(q);
      else if (dominates(pop[q], pop[p])) n[p]++;
    }
    if (n[p] === 0) { pop[p].rank = 0; fronts[0].push(p); }
  }
  for (let i = 0; fronts[i].length; i++) {
    const next: number[] = [];
    for (const p of fronts[i]) for (const q of S[p]) if (--n[q] === 0) { pop[q].rank = i + 1; next.push(q); }
    fronts.push(next);
  }
  return fronts.filter((f) => f.length).map((f) => f.map((i) => pop[i]));
}

function crowding(front: Ind[]) {
  for (const i of front) i.crowd = 0;
  for (let m = 0; m < 2; m++) {
    front.sort((a, b) => a.f[m] - b.f[m]);
    const span = front[front.length - 1].f[m] - front[0].f[m] || 1;
    front[0].crowd = front[front.length - 1].crowd = Infinity;
    for (let k = 1; k < front.length - 1; k++) front[k].crowd += (front[k + 1].f[m] - front[k - 1].f[m]) / span;
  }
}

function sbx(a: number[], b: number[], r: () => number, eta = 15): [number[], number[]] {
  const c1 = [...a], c2 = [...b];
  if (r() > 0.9) return [c1, c2];
  for (let i = 0; i < a.length; i++) {
    if (r() > 0.5 || Math.abs(a[i] - b[i]) < 1e-12) continue;
    const u = r();
    const beta = u <= 0.5 ? (2 * u) ** (1 / (eta + 1)) : (1 / (2 * (1 - u))) ** (1 / (eta + 1));
    c1[i] = clamp01(0.5 * ((1 + beta) * a[i] + (1 - beta) * b[i]));
    c2[i] = clamp01(0.5 * ((1 - beta) * a[i] + (1 + beta) * b[i]));
  }
  return [c1, c2];
}

function mutate(x: number[], r: () => number, eta = 20) {
  const p = 1 / x.length;
  for (let i = 0; i < x.length; i++) {
    if (r() > p) continue;
    const u = r();
    const d = u < 0.5 ? (2 * u) ** (1 / (eta + 1)) - 1 : 1 - (2 * (1 - u)) ** (1 / (eta + 1));
    x[i] = clamp01(x[i] + d);
  }
  return x;
}

export interface Point { cost: number; days: number; ok: boolean; front: boolean; nodes: number; nodeMw: number; station: boolean; x: number[] }
export interface Generation { gen: number; evals: number; points: Point[] }

/** A full NSGA-II run, one generation at a time (the caller decides when to stop). */
export function* nsga2(base: Scenario, cat: Catalog, o: { pop: number; gens: number; seed: number; strict: boolean; readiness: ReadinessMode }): Generator<Generation> {
  const space = designSpace(cat, o.readiness);
  const r = rng(o.seed);
  let evals = 0;
  const make = (x: number[]): Ind => {
    const a = assess(decode(x, space, base), cat, o.strict);
    evals++;
    return { x, f: [a.cost, Math.log10(a.days)], cv: a.violation, rank: 0, crowd: 0, a };
  };
  // Start: the archetypes, three jittered copies of each, then random designs (as the Python study does).
  const seeds = archetypeSeeds(base).map((sc) => encode(sc, space));
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const start = [...seeds, ...seeds.flatMap((x) => [0, 1, 2].map(() => x.map((u) => clamp01(u + 0.03 * gauss()))))].slice(0, o.pop);
  while (start.length < o.pop) start.push(space.map(() => r()));
  let pop: Ind[] = start.map(make);
  const tournament = () => {
    const a = pop[Math.floor(r() * pop.length)], b = pop[Math.floor(r() * pop.length)];
    if (a.rank !== b.rank) return a.rank < b.rank ? a : b;
    return a.crowd >= b.crowd ? a : b;
  };
  const snapshot = (gen: number): Generation => ({
    gen,
    evals,
    points: pop.map((i) => ({
      cost: i.a.cost,
      days: i.a.days,
      ok: i.cv <= 0,
      front: i.cv <= 0 && i.rank === 0,
      nodes: i.a.r.fleet.nodes,
      nodeMw: i.a.r.node.power_kw / 1000,
      station: i.a.r.node.type === "station",
      x: i.x,
    })),
  });
  for (const f of sortFronts(pop)) crowding(f);
  yield snapshot(0);
  for (let g = 1; g <= o.gens; g++) {
    const kids: Ind[] = [];
    while (kids.length < o.pop) {
      const [c1, c2] = sbx(tournament().x, tournament().x, r);
      kids.push(make(mutate(c1, r)));
      if (kids.length < o.pop) kids.push(make(mutate(c2, r)));
    }
    const all = [...pop, ...kids];
    const next: Ind[] = [];
    for (const f of sortFronts(all)) {
      crowding(f);
      if (next.length + f.length <= o.pop) next.push(...f);
      else {
        f.sort((a, b) => b.crowd - a.crowd);
        next.push(...f.slice(0, o.pop - next.length));
        break;
      }
    }
    pop = next;
    yield snapshot(g);
  }
}

/** The scenario behind a point of the live front. */
export const pointScenario = (p: Point, base: Scenario, cat: Catalog, readiness: ReadinessMode) => decode(p.x, designSpace(cat, readiness), base);

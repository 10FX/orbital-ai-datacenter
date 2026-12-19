// A station from a few numbers, like the satellite builder: how many compute modules, how many
// GPUs in each, and a layout. Power and radiator modules (count, size, wing pairs), the core's
// gyroscopes and the order along the truss follow automatically, so the defaults always close.
import type { Catalog } from "../engine/types";
import { evaluateAssembly, maxWingPairs, type Assembly, type AssemblyResult, type StationModule } from "./model";

export type Layout = "interleaved" | "grouped" | "cells";

export interface Recipe {
  layout: Layout;
  /** Compute modules (interleaved, grouped) or self-contained cells (cells). */
  count: number;
  /** GPUs in each compute module. */
  gpus: number;
  /** Self-contained cell: id of a preset satellite. */
  cell: string;
  /** Solar wing pairs on each power segment, at least (more are added if the wings are too soft, up to
   *  the wing rule's 4 pairs; past that the compute module gets more power segments). */
  wing_pairs?: number;
  /** Power segments per compute module (default 1; buildStation adds more when 8 wings are not enough). */
  power_split?: number;
}

export const DEFAULT_RECIPE: Recipe = { layout: "interleaved", count: 4, gpus: 400, cell: "ref_100kw" };

let uidN = 0;
const uid = () => `r${++uidN}`;

/** Modules in order along the truss; power and radiators get first-guess sizes. */
function layoutModules(r: Recipe, kwPerCompute: number): StationModule[] {
  const n = Math.max(1, Math.round(r.count));
  const k = Math.max(1, Math.round(r.power_split ?? 1));
  const P1 = (): StationModule => ({ uid: uid(), kind: "power", side: 1, solar_kw: (kwPerCompute * 1.25) / k, wing_pairs: Math.max(1, Math.round(r.wing_pairs ?? 4)), wing_pairs_min: r.wing_pairs });
  // A compute module's power segments sit side by side (k of them when one segment's 8 wings are not enough).
  const P = (): StationModule[] => Array.from({ length: k }, P1);
  const R = (): StationModule => ({ uid: uid(), kind: "radiator", side: 1, radiator_m2: kwPerCompute * 1.2, wing_pairs: 2 });
  const C = (): StationModule => ({ uid: uid(), kind: "compute", side: -1, gpus: Math.max(1, Math.round(r.gpus)) });
  const K = (): StationModule => ({ uid: uid(), kind: "core", side: -1, thrusters: 4 });
  const M = (): StationModule => ({ uid: uid(), kind: "comms", side: 1, isl_count: 8 });
  const left = Math.ceil(n / 2), right = n - left;
  if (r.layout === "cells") {
    // Cells alternate sides so their radiators, which open along the truss, clear each other.
    const cell = (i: number): StationModule => ({ uid: uid(), kind: "cell", cell: r.cell, side: i % 2 ? -1 : 1 });
    return [...Array.from({ length: left }, (_, i) => cell(i)), K(), M(), ...Array.from({ length: right }, (_, i) => cell(i + 1))];
  }
  if (r.layout === "grouped") {
    return [...Array.from({ length: n }, P).flat(), ...Array.from({ length: left }, C), K(), M(), ...Array.from({ length: right }, C), ...Array.from({ length: n }, R)];
  }
  // Interleaved: each compute module berths across from a radiator segment, next to its power segment(s).
  const unitL = () => [...P(), R(), C()], unitR = () => [R(), C(), ...P()];
  return [...Array.from({ length: left }, unitL).flat(), K(), M(), ...Array.from({ length: right }, unitR).flat()];
}

/**
 * Sizes the power and radiator modules so supply covers demand and the radiators reject the heat
 * (3 % margin), gives the core enough thrusters for drag, and each wing enough pairs to stay above the stiffness floor.
 */
export function sizeStation(base: Omit<Assembly, "modules">, modules: StationModule[], cat: Catalog): Assembly {
  let a: Assembly = { ...base, modules };
  const nP = modules.filter((m) => m.kind === "power").length;
  const nR = modules.filter((m) => m.kind === "radiator").length;
  if (!nP && !nR && !modules.some((m) => m.kind === "core")) return a;
  const floor = cat.limits.min_first_mode_hz;
  // f ∝ (L_ref / L)^n and L ∝ 1/√pairs, so f ∝ pairs^(n/2): pairs needed scale as (floor / f)^(2/n).
  const modeExp = 2 / (cat.solar.find((s) => s.id === a.solar)?.mode_length_exponent ?? 2);
  // Wing rule: stiffness adds solar pairs up to 4 (8 wings) a segment, never past it. A design asking
  // for more (wing_pairs_min, from an older design) keeps them and shows the solar_wing_count check.
  const capPairs = maxWingPairs(cat);
  for (let i = 0; i < 6; i++) {
    const r = evaluateAssembly(a, cat);
    const byUid = new Map(r.modules.map((m) => [m.uid, m]));
    const check = (id: string) => r.checks.find((c) => c.id === id)?.ratio ?? 1;
    const pScale = check("power_balance") * 1.03, hScale = check("heat_balance") * 1.03;
    a = {
      ...a,
      modules: a.modules.map((m) => {
        const res = byUid.get(m.uid);
        // Enough Hall thrusters on the core(s) to beat drag, with 10 % margin.
        if (m.kind === "core") return { ...m, thrusters: Math.max(2, Math.ceil((m.thrusters ?? 4) * check("reboost") * 1.1)) };
        if (!res || (m.kind !== "power" && m.kind !== "radiator")) return m;
        const pairs = res.wing_mode_hz ? Math.max(1, Math.ceil((m.wing_pairs ?? 1) * (floor / res.wing_mode_hz) ** modeExp * 1.02 - 1e-9)) : m.wing_pairs;
        const stiff = m.kind === "power" ? Math.min(pairs ?? 1, capPairs) : pairs ?? 1;
        const keep = Math.max(stiff, m.wing_pairs_min ?? 1, 1);
        if (m.kind === "power") return { ...m, solar_kw: round(m.solar_kw! * pScale, 10), wing_pairs: keep };
        return { ...m, radiator_m2: round(m.radiator_m2! * hScale, 10), wing_pairs: keep };
      }),
    };
  }
  return a;
}

const round = (v: number, step: number) => Math.max(step, Math.ceil(v / step) * step);

/** The whole station from a recipe. When a power segment's 8 wings stay too soft (more area than 8 stiff
 *  wings carry), each compute module gets more power segments, sharing its solar array. */
export function buildStation(base: Omit<Assembly, "modules">, r: Recipe, cat: Catalog): Assembly {
  const gpu = cat.gpus.find((g) => g.id === base.gpu) ?? cat.gpus[0];
  const kw = Math.max(1, r.gpus) * gpu.power_kw * 1.25;
  const floor = cat.limits.min_first_mode_hz;
  const modeExp = 2 / (cat.solar.find((s) => s.id === base.solar)?.mode_length_exponent ?? 2);
  const capPairs = maxWingPairs(cat);
  let rec = r;
  let a = sizeStation(base, layoutModules(rec, kw), cat);
  if (r.layout === "cells" || (r.wing_pairs ?? 0) > capPairs) return { ...a, recipe: rec };
  for (let i = 0; i < 6; i++) {
    const res = evaluateAssembly(a, cat);
    // Softest power wing (radiator panels are not solar wings: their pairs are not capped).
    const soft = res.modules.filter((m) => m.kind === "power" && m.wing_mode_hz !== null && m.wing_mode_hz < floor * (1 - 1e-9));
    if (!soft.length) break;
    const worst = Math.min(...soft.map((m) => m.wing_mode_hz!));
    const split = Math.max(1, Math.round(rec.power_split ?? 1));
    // Total pairs a compute module needs scale as (floor / f)^(2/n): spread them over more segments.
    rec = { ...rec, power_split: Math.max(split + 1, Math.ceil(split * (floor / worst) ** modeExp * 1.02 - 1e-9)) };
    a = sizeStation(base, layoutModules(rec, kw), cat);
  }
  return { ...a, recipe: rec };
}

/** What the recipe came to, for the panel's summary lines. */
export function recipeSummary(res: AssemblyResult) {
  const count = (k: string) => res.modules.filter((m) => m.kind === k).length;
  return { power: count("power"), radiator: count("radiator"), compute: count("compute"), cell: count("cell") };
}

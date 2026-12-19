// Global assumptions: multipliers on the catalogue's most uncertain figures (catalog.uncertainty,
// the single source shared with the Python engine, orbitalsim/assumptions.py). The same knobs
// drive the sensitivity chart (each one moved to the low and high end of its plausible range),
// the Assumptions sheet, where the visitor sets them for the whole app, and the Monte-Carlo
// (montecarlo.ts), which draws them all at once.
import catalogJson from "../../../data/catalog.json";
import type { Catalog, UncertainKnob } from "./types";

export interface Knob {
  id: string;
  label: [string, string];
  /** Plausible range today, as multipliers (used by the sensitivity chart and the Monte-Carlo). */
  low: number;
  high: number;
  /** Slider range in the Assumptions sheet. */
  min: number;
  max: number;
  note: [string, string];
  targets: UncertainKnob["targets"];
}

const unc = (catalogJson as unknown as Catalog).uncertainty;

export const KNOBS: Knob[] = unc.knobs.map((k) => ({
  id: k.id, label: [k.en, k.fr], low: k.low, high: k.high, min: k.slider[0], max: k.slider[1], note: [k.note, k.note_fr], targets: k.targets,
}));

/** Every (object, key) a catalogue path names: `list[]` walks every item, `*_suffix` every key ending so. */
export function resolveTargets(root: unknown, path: string): [Record<string, number>, string][] {
  let nodes: unknown[] = [root];
  const segs = path.split(".");
  const out: [Record<string, number>, string][] = [];
  segs.forEach((seg, i) => {
    const last = i === segs.length - 1;
    const next: unknown[] = [];
    const each = seg.endsWith("[]");
    const key = each ? seg.slice(0, -2) : seg;
    for (const n of nodes) {
      if (typeof n !== "object" || n === null) continue;
      const o = n as Record<string, unknown>;
      const keys = key.startsWith("*") ? Object.keys(o).filter((k) => k.endsWith(key.slice(1))) : [key];
      for (const k of keys) {
        if (!(k in o)) continue;
        if (last && !each) {
          if (typeof o[k] === "number") out.push([o as Record<string, number>, k]);
        } else if (each) {
          if (Array.isArray(o[k])) next.push(...(o[k] as unknown[]));
        } else next.push(o[k]);
      }
    }
    nodes = next;
  });
  return out;
}

export type Assumptions = Record<string, number>;

/** Applies multipliers in place, always from the figures first seen, so it can be called again and again. */
export function applyAssumptions(c: Catalog, a: Assumptions, bases = new WeakMap<object, Record<string, number>>()): Catalog {
  for (const k of KNOBS) {
    const m = a[k.id] ?? 1;
    for (const t of k.targets)
      for (const [o, key] of resolveTargets(c, t.path)) {
        let b = bases.get(o);
        if (!b) bases.set(o, (b = {}));
        if (!(key in b)) b[key] = o[key];
        // A divisor is applied as a multiplication by its inverse (the same rounding as before, and in Python).
        // A per-part weight narrows or widens the knob for that part: m^w (w = 1: the knob as drawn).
        const w = t.weight !== undefined && typeof o[t.weight] === "number" ? o[t.weight] : 1;
        const mw = w === 1 ? m : m ** w;
        o[key] = b[key] * (t.op === "div" ? 1 / mw : mw);
      }
  }
  return c;
}

/** A copy of the catalogue with one set of assumptions (the live one is left alone). */
export const withAssumptions = (c: Catalog, a: Assumptions): Catalog => applyAssumptions(structuredClone(c), a);

// Provenance of each catalogue value: measured, announced, extrapolated, estimated or speculative,
// with its source and date. The rule lives in data/catalog.json (`rules.provenance`); the Python
// twin is engine/src/orbitalsim/provenance.py and both must give the same answer for every value
// (shared cases in data/provenance_cases.json). Numbers are untouched: this only labels them.
import type { Catalog, ProvenanceEntry, ProvenanceStatus } from "./types";

/** Why a value got its status: an explicit entry, a custom part, an `approx` flag, the part's readiness, its section, or the fallback. */
export type ProvenanceReason = "explicit" | "custom" | "approx" | "evidence" | "section" | "fallback";

export interface Provenance {
  path: string;
  status: ProvenanceStatus;
  reason: ProvenanceReason;
  /** Key of catalog.sources (explicit entries only; otherwise the part's own sources apply). */
  source?: string;
  /** YYYY or YYYY-MM: the entry's date, else its source's. */
  date?: string;
  /** The date is when the source was last checked, not when it was published. */
  checked?: boolean;
  note?: string;
}

/** Bookkeeping keys: never values. */
const META = new Set(["$comment", "approx", "sources", "notes", "evidence", "provenance", "id", "name", "custom"]);
/** Catalogue sections that hold no values. */
const NOT_VALUES = new Set(["$comment", "version", "sources", "rules"]);

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const isNum = (x: unknown): boolean => typeof x === "number" || (Array.isArray(x) && x.length > 0 && x.every(isNum));
/** A part or block that carries bookkeeping (approx, sources, evidence, provenance, custom). */
const isSourced = (x: Obj) => "approx" in x || "sources" in x || "evidence" in x || "provenance" in x || "custom" in x;

function child(node: unknown, seg: string): unknown {
  if (Array.isArray(node)) return node.find((e) => isObj(e) && e.id === seg) ?? (/^\d+$/.test(seg) ? node[Number(seg)] : undefined);
  return isObj(node) ? node[seg] : undefined;
}

/** "checked 2026-12" → "2026-12"; anything that is not YYYY or YYYY-MM → undefined. */
export function cleanDate(d: string | undefined | null): string | undefined {
  const m = /(\d{4}(?:-\d{2})?)\s*$/.exec(d ?? "");
  return m ? m[1] : undefined;
}

/** The explicit entry for `rel` in a provenance map: exact field, else the longest dotted prefix, else "*". */
function explicitIn(map: Record<string, ProvenanceEntry> | undefined, rel: string[]): ProvenanceEntry | undefined {
  if (!map) return undefined;
  for (let i = rel.length; i >= 1; i--) {
    const e = map[rel.slice(0, i).join(".")];
    if (e) return e;
  }
  return map["*"];
}

const flagged = (approx: unknown, rel: string[]) =>
  Array.isArray(approx) && rel.some((_, i) => approx.includes(rel.slice(0, i + 1).join(".")));

/** Provenance of the value at a dotted path, e.g. "gpus.rubin.power_kw" or "radiation.training.step_s". */
export function provenance(cat: Catalog, path: string): Provenance {
  const segs = path.split(".");
  const rules = cat.rules.provenance;
  // Parts and blocks along the path, innermost last, with the path of the value inside each.
  const chain: { obj: Obj; rel: string[] }[] = [];
  let node: unknown = cat;
  segs.forEach((seg, i) => {
    node = child(node, seg);
    if (isObj(node) && isSourced(node) && i < segs.length - 1) chain.push({ obj: node, rel: segs.slice(i + 1) });
  });
  const inner = [...chain].reverse();
  // A custom part's figures are the visitor's, whatever the part it started from.
  if (inner.some(({ obj }) => obj.custom === true)) return { path, status: rules.custom, reason: "custom" };
  for (const { obj, rel } of inner) {
    const e = explicitIn(obj.provenance as Record<string, ProvenanceEntry> | undefined, rel);
    if (e) {
      const src = e.source ? cat.sources[e.source] : undefined;
      const own = cleanDate(e.date);
      const date = own ?? cleanDate(src?.date);
      const checked = !own && !!date && /checked/i.test(src?.date ?? "");
      return { path, status: e.status, reason: "explicit", source: e.source, date, ...(checked ? { checked } : {}), note: e.note };
    }
  }
  if (inner.some(({ obj, rel }) => flagged(obj.approx, rel))) return { path, status: rules.approx, reason: "approx" };
  const ev = inner.find(({ obj }) => isObj(obj.evidence))?.obj.evidence as { status: keyof typeof rules.by_evidence } | undefined;
  if (ev && rules.by_evidence[ev.status]) return { path, status: rules.by_evidence[ev.status], reason: "evidence" };
  if (rules.by_section[segs[0]]) return { path, status: rules.by_section[segs[0]], reason: "section" };
  return { path, status: rules.fallback, reason: "fallback" };
}

/** Provenance of one field of a catalogue part, e.g. ("gpus", "rubin", "power_kw"); id null for a block ("networking"). */
export const fieldProvenance = (cat: Catalog, section: string, id: string | null, field: string) =>
  provenance(cat, [section, ...(id ? [id] : []), field].join("."));

/** Every value of the catalogue (numbers and numeric tables), as dotted paths: labels, ids, text and `skip` fields left out. */
export function valuePaths(cat: Catalog): string[] {
  const skip = new Set(cat.rules.provenance.skip);
  const out: string[] = [];
  const walk = (x: unknown, path: string[]) => {
    if (isNum(x)) {
      out.push(path.join("."));
    } else if (Array.isArray(x)) {
      x.forEach((e, i) => walk(e, [...path, isObj(e) && typeof e.id === "string" ? e.id : String(i)]));
    } else if (isObj(x)) {
      for (const [k, v] of Object.entries(x)) if (!META.has(k) && !skip.has(k)) walk(v, [...path, k]);
    }
  };
  for (const [k, v] of Object.entries(cat)) if (!NOT_VALUES.has(k)) walk(v, [k]);
  return out;
}

/** Statuses in display order with how many values have each. */
export function provenanceCounts(cat: Catalog): { status: ProvenanceStatus; n: number }[] {
  const n = new Map<ProvenanceStatus, number>();
  for (const p of valuePaths(cat)) {
    const s = provenance(cat, p).status;
    n.set(s, (n.get(s) ?? 0) + 1);
  }
  return cat.rules.provenance.order.map((status) => ({ status, n: n.get(status) ?? 0 }));
}

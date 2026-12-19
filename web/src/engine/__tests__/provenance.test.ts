// Provenance of each catalogue value (catalog.rules.provenance, engine/provenance.ts). The Python twin
// (engine/tests/test_provenance.py) checks the same shared cases (data/provenance_cases.json) and the
// same coverage, so both engines label every value alike.
import { describe, expect, it } from "vitest";
import shared from "../../../../data/provenance_cases.json";
import { catalog } from "../catalog";
import { provenance, provenanceCounts, valuePaths } from "../provenance";
import type { Catalog, ProvenanceEntry } from "../types";
import { PROVENANCE_NOTES_FR } from "../../i18n/provenanceNotes";

const RULES = catalog.rules.provenance;
const STATUSES = new Set<string>(RULES.order);
const REASONS = new Set(["explicit", "custom", "approx", "evidence", "section", "fallback"]);
const DATE = /^\d{4}(-(0[1-9]|1[0-2]))?$/;
type Case = { path: string; status: string; reason: string; source?: string; date?: string; checked?: boolean };
const CASES = (shared as { cases: Case[] }).cases;

/** Every explicit provenance map, with the path of the part or block holding it. */
function explicitMaps(x: unknown, path: string[] = []): [string, Record<string, ProvenanceEntry>][] {
  if (Array.isArray(x)) return x.flatMap((e, i) => explicitMaps(e, [...path, typeof e === "object" && e && "id" in e ? String(e.id) : String(i)]));
  if (typeof x !== "object" || x === null) return [];
  const o = x as Record<string, unknown>;
  const own: [string, Record<string, ProvenanceEntry>][] = o.provenance && path.length && path[0] !== "rules" ? [[path.join("."), o.provenance as Record<string, ProvenanceEntry>]] : [];
  return [...own, ...Object.entries(o).flatMap(([k, v]) => (k === "provenance" ? [] : explicitMaps(v, [...path, k])))];
}

describe("provenance of each value", () => {
  const paths = valuePaths(catalog);

  it("lists five statuses in both languages, and every default is one of them", () => {
    expect(RULES.order).toEqual(["measured", "announced", "extrapolated", "estimated", "speculative"]);
    expect(new Set(Object.keys(RULES.statuses))).toEqual(STATUSES);
    for (const s of Object.values(RULES.statuses)) for (const k of ["en", "fr", "about", "about_fr"] as const) expect(s[k]).toBeTruthy();
    for (const s of [RULES.approx, RULES.custom, RULES.fallback, ...Object.values(RULES.by_evidence), ...Object.values(RULES.by_section)]) expect(STATUSES.has(s)).toBe(true);
  });

  it("resolves every value to one of the five statuses", () => {
    expect(paths.length).toBeGreaterThan(400);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) {
      const r = provenance(catalog, p);
      expect(STATUSES.has(r.status), p).toBe(true);
      expect(REASONS.has(r.reason), p).toBe(true);
    }
    expect(paths.some((p) => p.endsWith(".year") || p.endsWith(".trl"))).toBe(false);
    expect(provenanceCounts(catalog).reduce((s, x) => s + x.n, 0)).toBe(paths.length);
  });

  for (const c of CASES)
    it(`shared case ${c.path}`, () => {
      expect(paths).toContain(c.path);
      const r = provenance(catalog, c.path);
      expect({ status: r.status, reason: r.reason, source: r.source, date: r.date, checked: r.checked }).toEqual({ status: c.status, reason: c.reason, source: c.source, date: c.date, checked: c.checked });
    });

  it("explicit entries name existing values, with a valid status, source and date", () => {
    const maps = explicitMaps(catalog);
    expect(maps.length).toBeGreaterThanOrEqual(20);
    let n = 0;
    for (const [where, map] of maps)
      for (const [field, e] of Object.entries(map)) {
        n++;
        if (field !== "*") expect(paths.some((p) => p === `${where}.${field}` || p.startsWith(`${where}.${field}.`)), `${where}.${field}`).toBe(true);
        expect(STATUSES.has(e.status), `${where}.${field}`).toBe(true);
        if (e.source) expect(e.source in catalog.sources || e.source.startsWith("http"), `${where}.${field}`).toBe(true);
        if (e.date) expect(e.date).toMatch(DATE);
        expect(Object.keys(e).every((k) => ["status", "source", "date", "note"].includes(k)), `${where}.${field}`).toBe(true);
      }
    expect(n).toBeGreaterThanOrEqual(80);
  });

  it("labels the hypothetical model classes speculative throughout", () => {
    for (const id of ["frontier_closed_2026", "fable_5_class", "next_frontier_1e28"])
      for (const f of ["params_t", "active_fraction", "tokens_t", "mfu"]) expect(provenance(catalog, `models.${id}.${f}`).status).toBe("speculative");
  });

  it("has a French version of every provenance note", () => {
    const notes = explicitMaps(catalog).flatMap(([, map]) => Object.values(map).map((e) => e.note).filter((x): x is string => !!x));
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.filter((x) => !PROVENANCE_NOTES_FR[x])).toEqual([]);
  });

  it("labels a custom part's figures as the visitor's estimate", () => {
    const cat = structuredClone(catalog) as Catalog;
    cat.gpus.push({ ...cat.gpus.find((g) => g.id === "h100")!, id: "custom_x", custom: true } as Catalog["gpus"][number]);
    expect(provenance(cat, "gpus.custom_x.power_kw")).toEqual({ path: "gpus.custom_x.power_kw", status: "estimated", reason: "custom" });
  });
});

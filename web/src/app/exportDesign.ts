// Files a design can leave the site as: its scenario in JSON (to import again or share), and its
// figures in CSV (key numbers, every limit, the mass breakdown) for a spreadsheet. Both say what they
// were computed with: catalogue version and fingerprint, engine version (engine/version.ts), the
// visitor's assumption sliders when moved, and the custom parts the design uses.
import type { Assumptions } from "../engine/assumptions";
import { catalog } from "../engine/catalog";
import { CUSTOM_LISTS, isCustomId, type CustomList, type Part } from "../engine/custom";
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { catalogChanged, currentStamp, type Stamp } from "../engine/version";
import { getAssumptions } from "./assumptions";

const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "design";

export function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A custom part the design uses, as saved in this browser (engine/custom.ts). */
export interface CustomPart {
  list: CustomList;
  item: Part;
}

/** Version 2 of the design file (version 1: format, version and scenario only). */
export interface DesignFile extends Stamp {
  format: "orbital-design";
  version: 2;
  scenario: Scenario;
  /** The visitor's assumption sliders, when any differs from the published value (factor per knob). */
  assumptions?: Assumptions;
  custom_parts?: CustomPart[];
}

/** Custom parts the scenario names (GPU, solar wing, launcher, model…), from the live catalogue. */
export function customPartsOf(sc: Scenario): CustomPart[] {
  const ids = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string" && isCustomId(v)) ids.add(v);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(sc);
  const out: CustomPart[] = [];
  for (const list of CUSTOM_LISTS) for (const item of catalog[list] as unknown as Part[]) if (ids.has(item.id)) out.push({ list, item });
  return out;
}

export function designFile(sc: Scenario, assumptions: Assumptions = getAssumptions()): DesignFile {
  const custom = customPartsOf(sc);
  return {
    format: "orbital-design",
    version: 2,
    ...currentStamp(),
    scenario: sc,
    ...(Object.keys(assumptions).length ? { assumptions } : {}),
    ...(custom.length ? { custom_parts: custom } : {}),
  };
}

export function exportJson(sc: Scenario) {
  download(`${slug(sc.name ?? "design")}.json`, JSON.stringify(designFile(sc), null, 2), "application/json");
}

/** What an imported file says beyond the scenario. */
export interface ImportedDesign {
  scenario: Scenario;
  /** What it was computed with (version 2 files), else null. */
  stamp: Stamp | null;
  assumptions: Assumptions;
  customParts: CustomPart[];
  /** It was computed with another catalogue than this one: its figures may differ now. */
  catalogChanged: boolean;
}

/** Reads a design file (version 2 or 1) or a bare scenario. Throws on anything else. */
export async function readDesignFile(file: File): Promise<ImportedDesign> {
  const data = JSON.parse(await file.text()) as Partial<DesignFile> & Partial<Scenario>;
  const sc = (data.scenario ?? data) as Scenario;
  if (!sc || typeof sc !== "object" || !sc.satellite || !sc.fleet || !sc.node) throw new Error("not a design");
  // A design is only taken if the engine can evaluate it and its figures are numbers (unknown parts, missing fields).
  const r = evaluateScenario(sc, catalog);
  if (!Number.isFinite(r.node.power_kw) || !Number.isFinite(r.node.mass_kg)) throw new Error("not a design");
  const stamp = data.scenario && data.catalog && typeof data.catalog.fingerprint === "string" ? { catalog: data.catalog, engine: String(data.engine ?? "") } : null;
  return {
    scenario: sc,
    stamp,
    assumptions: data.scenario && data.assumptions && typeof data.assumptions === "object" ? data.assumptions : {},
    customParts: data.scenario && Array.isArray(data.custom_parts) ? data.custom_parts : [],
    catalogChanged: catalogChanged(stamp?.catalog.fingerprint),
  };
}

/** The scenario of a design file (kept for callers that need only that). */
export const importJson = async (file: File): Promise<Scenario> => (await readDesignFile(file)).scenario;

const cell = (v: unknown) => {
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(Number(v.toPrecision(6))) : "") : String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function designCsv(sc: Scenario, r: ScenarioResult, assumptions: Assumptions = getAssumptions()): string {
  const rows: unknown[][] = [["section", "item", "value", "limit", "unit", "ratio"]];
  const kv = (item: string, value: number | string | null, unit: string) => rows.push(["design", item, value, "", unit, ""]);
  kv("name", sc.name ?? "", "");
  const st = currentStamp();
  rows.push(["computed with", "catalogue version", st.catalog.version, "", "", ""]);
  rows.push(["computed with", "catalogue fingerprint", st.catalog.fingerprint, "", "", ""]);
  rows.push(["computed with", "engine version", st.engine, "", "", ""]);
  for (const [k, v] of Object.entries(assumptions)) rows.push(["computed with", `assumption ${k}`, v, "", "x published", ""]);
  kv("model to train", sc.workload, "");
  kv("compute power", r.node.power_kw, "kW");
  kv("GPUs", r.node.gpus, "");
  kv("mass", r.node.mass_kg, "kg");
  kv("span", r.node.span_m, "m");
  kv("kg per kW", r.sat.kpi.kg_per_kw, "kg/kW");
  kv("fleet nodes", r.fleet.nodes, "");
  kv("fleet power", r.fleet.power_mw, "MW");
  kv("lifetime cost", r.cost_usd.total, "USD");
  kv("cost per working MW vs ground", r.cost_usd.vs_ground, "x");
  kv("GPUs working at end of life", r.sat.reliability.capacity_eol * 100, "%");
  kv("GPUs working, average over the life", r.sat.reliability.capacity_mean * 100, "%");
  kv("training days", r.workload.train_days, "days");
  for (const l of r.limits) rows.push(["limit", l.label, l.value, l.limit, l.unit, l.ratio]);
  for (const [k, v] of Object.entries(r.sat.mass_kg)) if (k !== "total" && typeof v === "number") rows.push(["mass", k, v, "", "kg", ""]);
  return rows.map((x) => x.map(cell).join(",")).join("\n") + "\n";
}

export const exportCsv = (sc: Scenario, r: ScenarioResult) => download(`${slug(sc.name ?? "design")}.csv`, designCsv(sc, r), "text/csv");

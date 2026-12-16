// Files a design can leave the site as: its scenario in JSON (to import again or share), and its
// figures in CSV (key numbers, every limit, the mass breakdown) for a spreadsheet.
import { catalog } from "../engine/catalog";
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";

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

export function exportJson(sc: Scenario) {
  download(`${slug(sc.name ?? "design")}.json`, JSON.stringify({ format: "orbital-design", version: 1, scenario: sc }, null, 2), "application/json");
}

/** Reads a file written by exportJson (or a bare scenario). Throws on anything else. */
export async function importJson(file: File): Promise<Scenario> {
  const data = JSON.parse(await file.text()) as { scenario?: Scenario } & Partial<Scenario>;
  const sc = (data.scenario ?? data) as Scenario;
  if (!sc || typeof sc !== "object" || !sc.satellite || !sc.fleet || !sc.node) throw new Error("not a design");
  // A design is only taken if the engine can evaluate it and its figures are numbers (unknown parts, missing fields).
  const r = evaluateScenario(sc, catalog);
  if (!Number.isFinite(r.node.power_kw) || !Number.isFinite(r.node.mass_kg)) throw new Error("not a design");
  return sc;
}

const cell = (v: unknown) => {
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(Number(v.toPrecision(6))) : "") : String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function designCsv(sc: Scenario, r: ScenarioResult): string {
  const rows: unknown[][] = [["section", "item", "value", "limit", "unit", "ratio"]];
  const kv = (item: string, value: number | string | null, unit: string) => rows.push(["design", item, value, "", unit, ""]);
  kv("name", sc.name ?? "", "");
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

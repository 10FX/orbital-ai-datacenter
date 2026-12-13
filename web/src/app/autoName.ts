// A name that says what a design is, built from its figures: power, GPUs, mass, size, and the
// fleet when there is more than one node. Used when a design goes to orbit without a name of
// its own (or still under the name of the preset it was opened from).
import { catalog, presets, projects } from "../engine/catalog";
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { fmt } from "../format";
import { itemName, presetName } from "../i18n/domain";
import { tr } from "../i18n/tr";

const shortGpu = (id: string) => {
  const g = catalog.gpus.find((x) => x.id === id);
  if (!g) return "GPU";
  const words = itemName(g).replace(/\s*\(.*\)\s*/g, " ").trim().split(" ");
  // "NVIDIA Rubin" → "Rubin", "AMD Instinct MI455X" → "MI455X", custom names are kept short.
  return (g as { custom?: boolean }).custom ? words.slice(0, 3).join(" ") : words.length > 1 ? words.slice(-1)[0] : words[0];
};

const pw = (kw: number) => (kw >= 1000 ? `${fmt(kw / 1000, kw >= 10000 ? 0 : 1)} MW` : `${fmt(kw, 0)} kW`);
const tons = (kg: number) => (kg >= 10000 ? `${fmt(kg / 1000, 0)} t` : kg >= 1000 ? `${fmt(kg / 1000, 1)} t` : `${fmt(kg, 0)} kg`);

/** A short name, one line: the power of one satellite and its chip, and the fleet size when there is one. */
export function autoName(sc: Scenario, r: ScenarioResult = evaluateScenario(sc, catalog)): string {
  const base = `${pw(r.node.power_kw)} ${shortGpu(sc.satellite.gpu)}`;
  const nodes = r.fleet.nodes;
  return nodes > 1 ? `${fmt(nodes, 0)} × ${base}` : base;
}

/** The figures that go under the name: GPUs, mass, size, and the orbital planes. */
export function autoDetail(sc: Scenario, r: ScenarioResult = evaluateScenario(sc, catalog)): string {
  const n = r.node;
  const parts = [`${fmt(n.gpus, 0)} GPU`, tons(n.mass_kg), `${fmt(n.span_m, 0)} m`];
  const planes = sc.fleet.layout === "walker" ? sc.fleet.planes : 1;
  if (r.fleet.nodes > 1 && planes > 1) parts.push(tr(`${planes} planes`, `${planes} plans`));
  return parts.join(" · ");
}

/** The names a design has before anyone renames it: its preset's or project's. */
function stockNames(sc: Scenario): string[] {
  const p = presets.find((x) => x.id === sc.id);
  const pr = projects.find((x) => x.design && (x.design as Scenario).id === sc.id);
  return [p?.name, p ? presetName(p) : undefined, pr?.name].filter((x): x is string => !!x);
}

/** The design's own name if someone gave it one, else a name built from its figures. */
export function nameFor(sc: Scenario, r?: ScenarioResult): { name: string; auto: boolean } {
  const own = sc.name?.trim();
  if (own && !stockNames(sc).includes(own)) return { name: own, auto: false };
  return { name: autoName(sc, r), auto: true };
}

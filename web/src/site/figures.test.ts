import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import pareto from "../../../data/pareto_frontier.json";
import type { ParetoData } from "../components/pareto";
import { docFigures } from "./docFigures";

// README.md, docs/GUIDE.md and docs/MODEL.md quote the engine between markers (docFigures.ts):
//   <!--f:key-->value<!--/f-->, <!--c:key-->value<!--/c--> and <!--g:name--> … <!--/g--> blocks.
// This test fails when they no longer match the engine; `npm run figures` (in web/) rewrites them.
// Between <!--results--> and <!--/results--> every number must be generated or allowed below, with its reason:
// a number typed by hand there goes stale the day the engine or the catalogue moves.
const ROOT = resolve(__dirname, "../../..");
export const FILES = ["README.md", "docs/GUIDE.md", "docs/MODEL.md"];

const d = pareto as unknown as ParetoData;
const { inline, blocks } = docFigures(d);
/** The inline figures by key (kept for older callers). */
export const figureStrings = () => inline;

const MARK = /<!--([fc]):([a-z0-9_]+)-->([^`]*?)<!--\/\1-->/g;
const BLOCK = /<!--g:([a-z0-9_]+)-->\n([\s\S]*?)\n?<!--\/g-->/g;
const RESULTS = /<!--results-->([\s\S]*?)<!--\/results-->/g;

function fill(text: string): string {
  return text
    .replace(MARK, (all, kind: string, key: string) => (key in inline ? `<!--${kind}:${key}-->${inline[key]}<!--/${kind}-->` : all))
    .replace(BLOCK, (all, key: string) => (key in blocks ? `<!--g:${key}-->\n${blocks[key]}\n<!--/g-->` : all));
}

/** Numbers a results section may quote by hand: catalogue inputs, design choices, sources, names and dated history. */
const ALLOW: [phrase: string, reason: string][] = [
  // Names, identifiers and links
  ["GPT-6", "model name"],
  ["8T", "catalogue: parameters of the GPT-6 class (models)"],
  ["Falcon 9", "launcher name"],
  ["Starcloud-1", "project name"],
  ["Llama 3", "model name (source)"],
  ["AP8/AE8", "radiation model name"],
  ["H100", "GPU name"],
  ["iROSA", "wing name"],
  ["3D", "name of the view"],
  ["§17–21", "section numbers"],
  ["[100 MW station]", "link to the station_100mw preset, by its name"],
  ["100 kW reference", "preset name (ref_100kw)"],
  // Catalogue inputs, preset inputs and study inputs
  ["0.06 Hz", "catalogue: wing stiffness floor (limits.min_first_mode_hz, ISS wings in flight)"],
  ["0,06 Hz", "catalogue: wing stiffness floor (limits.min_first_mode_hz), French notation"],
  ["10 mHz", "catalogue: truss stiffness floor (limits.station.min_truss_mode_hz)"],
  ["100 t", "catalogue: Starship V3 payload"],
  ["~800 m span", "catalogue: largest rigid station span (limits.station.max_rigid_span_m)"],
  ["40 J/g", "catalogue: energy per gram that destroys a module (debris model)"],
  ["(75 % of the GPUs alive after 5 years)", "catalogue: end-of-life capacity rule (limits.min_eol_capacity) over the design life"],
  ["~4 × V^(2/3)", "model rule: body radiators capped by the four side walls of the packed bus"],
  ["(14 kg/m², flown)", "catalogue: ISS radiator panel mass per m²"],
  ["(3.5 robots per MW)", "catalogue: robots per MW (reliability.maintenance, after Turyshev 2026)"],
  ["needs 2 robots", "catalogue: fewest robots per node (reliability.maintenance.min_robots)"],
  ["flies its 5 years", "preset input: design life of ref_100kw"],
  ["after 5 years", "preset input: design life of ref_100kw"],
  ["over a 5-year life", "preset input: design life"],
  ["25 % more GPUs", "study input: share of cold spares tried"],
  ["over 20 years", "definition of the cost per MW (20-year horizon)"],
  ["to 6 decimals", "test tolerance of the TypeScript/Python agreement (1e-6)"],
  ["150 rad/year at 650 km", "source: dose published in Google's Suncatcher paper"],
  ["2027", "announcement: first flight of the Rubin space module (catalogue evidence, dated)"],
  // Dated history: the state before a change, kept on purpose
  ["16 Dec. 2026", "date of the change of default verdict"],
  ["at 363 K, the hottest the junction allows", "history: optimum before GPU wear was modelled (16 Dec. 2026)"],
  ["at 105 °C they die ~2× faster and only ~64 % are left after 5 years", "history: that optimum's wear, computed when the change was made"],
  ["pushed radiators to 363 K (junction 105 °C): its GPUs died ~2× faster and only ~64 % were left after 5 years", "history: the optimum before GPU wear was modelled, and its wear"],
];

/** The numbers of the results sections that are neither generated nor allowed, with a little context. */
function strayNumbers(text: string): string[] {
  const stray: string[] = [];
  for (const [, section] of text.matchAll(RESULTS)) {
    let s = section
      .replace(MARK, " ")
      .replace(/<!--g:[a-z0-9_]+-->[\s\S]*?<!--\/g-->/g, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/\]\([^)]*\)/g, "] ") // link targets
      .replace(/`[^`]*`/g, " "); // code: identifiers, commands
    for (const [phrase] of [...ALLOW].sort((a, b) => b[0].length - a[0].length)) s = s.split(phrase).join(" ");
    for (const m of s.matchAll(/\S*\d\S*/g)) stray.push(`"${m[0]}" in "…${s.slice(Math.max(0, m.index! - 40), m.index! + m[0].length + 20).replace(/\s+/g, " ")}…"`);
  }
  return stray;
}

describe("engine figures in the docs", () => {
  const texts: Record<string, string> = {};
  for (const file of FILES) {
    it(`${file} matches the engine`, () => {
      const path = resolve(ROOT, file);
      const text = readFileSync(path, "utf-8");
      for (const [, , key] of text.matchAll(MARK)) expect(inline, `unknown figure "${key}" in ${file}`).toHaveProperty(key);
      for (const [, key] of text.matchAll(BLOCK)) expect(blocks, `unknown block "${key}" in ${file}`).toHaveProperty(key);
      const next = fill(text);
      texts[file] = next;
      if (process.env.npm_lifecycle_event === "figures") writeFileSync(path, next);
      else expect(next, `${file} is out of date: run \`npm run figures\` in web/`).toBe(text);
    });
    it(`${file}: results sections quote no number by hand`, () => {
      const text = texts[file] ?? readFileSync(resolve(ROOT, file), "utf-8");
      expect(text.split("<!--results-->").length, `${file}: unbalanced results markers`).toBe(text.split("<!--/results-->").length);
      expect(strayNumbers(text), `${file}: numbers typed by hand in a results section. Generate them (docFigures.ts) or allow them with a reason (ALLOW).`).toEqual([]);
    });
  }
  it("every allowed phrase is still used", () => {
    const all = FILES.map((f) => [...readFileSync(resolve(ROOT, f), "utf-8").matchAll(RESULTS)].map((m) => m[1]).join("\n")).join("\n");
    expect(ALLOW.filter(([phrase]) => !all.includes(phrase)).map(([p]) => p)).toEqual([]);
  });
  it("every generated block is used", () => {
    const all = FILES.map((f) => readFileSync(resolve(ROOT, f), "utf-8")).join("\n");
    expect(Object.keys(blocks).filter((k) => !all.includes(`<!--g:${k}-->`))).toEqual([]);
  });
  it("prints the figures", () => {
    console.log(JSON.stringify(Object.fromEntries(Object.entries(inline).filter(([k]) => !k.endsWith("_fr"))), null, 1));
  });
});

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import pareto from "../../../data/pareto_frontier.json";
import type { ParetoData } from "../components/pareto";
import { frontPick, keyFigures } from "./figures";

// README.md and docs/MODEL.md carry the headline figures between <!--f:key--> and <!--/f--> markers.
// This test fails when they no longer match the engine; `npm run figures` rewrites them.
const ROOT = resolve(__dirname, "../../..");
const FILES = ["README.md", "docs/MODEL.md"];
const round = (x: number, step: number) => Math.round(x / step) * step;
const n = (x: number, digits = 0) => x.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });

export function figureStrings(): Record<string, string> {
  const f = keyFigures();
  const d = pareto as unknown as ParetoData;
  const p60 = frontPick(d, 60);
  const p180 = frontPick(d, 180);
  const mw = (x: number) => n(round(x, x >= 100 ? 10 : 1));
  return {
    kg_per_kw: n(f.kgPerKw, 0),
    sat_wall_kw: n(round(f.satWallKw, 10)),
    iss_mw: mw(f.issMw),
    debris_mw: mw(f.debrisMw),
    span_mw: mw(f.spanMw),
    rad_high_mw: mw(f.radHighMw),
    rad_low_mw: mw(f.radLowMw),
    high_km: n(f.highKm),
    ceiling_mw: mw(f.ceilingMw),
    laser_gap: n(round(f.needTbps / f.haveTbps, 10)),
    need_tbps: n(f.needTbps, 0),
    have_tbps: n(f.haveTbps, 1),
    min_gpus: n(f.minGpus),
    d60_nodes: n(p60.nodes),
    d60_node_mw: n(p60.nodeMw, 1),
    d60_days: n(p60.days, 0),
    d60_cost_b: n(p60.costB, 0),
    d180_nodes: n(p180.nodes),
    d180_node_mw: n(p180.nodeMw, 1),
    d180_days: n(p180.days, 0),
    d180_cost_b: n(p180.costB, 0),
  };
}

const MARK = /<!--f:([a-z0-9_]+)-->(.*?)<!--\/f-->/g;
const fill = (text: string, v: Record<string, string>) =>
  text.replace(MARK, (all, key: string) => (key in v ? `<!--f:${key}-->${v[key]}<!--/f-->` : all));

describe("headline figures in the docs", () => {
  const v = figureStrings();
  for (const file of FILES) {
    it(`${file} matches the engine`, () => {
      const path = resolve(ROOT, file);
      const text = readFileSync(path, "utf-8");
      for (const [, key] of text.matchAll(MARK)) expect(v, `unknown figure "${key}" in ${file}`).toHaveProperty(key);
      const next = fill(text, v);
      if (process.env.npm_lifecycle_event === "figures") writeFileSync(path, next);
      else expect(next, `${file} is out of date: run \`npm run figures\` in web/`).toBe(text);
    });
  }
  it("prints the figures", () => {
    console.log(JSON.stringify(v, null, 1));
    const f = keyFigures();
    console.log(JSON.stringify({ walls: f.walls, satWallId: f.satWallId, stationSpan: f.stationSpan }));
  });
});

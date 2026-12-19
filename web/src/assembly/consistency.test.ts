// The Satellites tab builds an assembled design from modules on trusses (this folder); the engines judge
// the same design as docked self-contained cells (scenario.ts). Both must agree: a design the engine
// passes opens in the builder with every physical check closed and at most 8 solar wings a module.
// The cross truss joining parallel trusses is a marker for now (see KNOWN below).
import { describe, expect, it } from "vitest";
import pareto from "../../../data/pareto_frontier.json";
import { flatten } from "../app/launch";
import type { ParetoData } from "../components/pareto";
import { catalog, presets } from "../engine/catalog";
import { verdict } from "../engine/rules";
import { evaluateScenario } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { frontPick } from "../site/figures";
import { assemblyReason, MAX_WINGS, stationFromScenario } from "./fromScenario";

const d = pareto as unknown as ParetoData;

/** Builder checks the engine has no counterpart for yet, with why a design may pass one and fail the other.
 *  Empty: the cross-truss mode (parallel trusses joined at their cores) is shown as a marker, not blocking,
 *  until point 13 replaces it and the engine's span proxy with one modal model of the station. */
const KNOWN: Record<string, string> = {};

const cases: [string, Scenario][] = [];
for (const ready of Object.keys(d.readiness) as (keyof typeof d.readiness)[])
  for (const mode of ["beyond_heritage", "heritage"] as const)
    for (const days of [60, 100, 180, 365] as const) {
      const p = frontPick(d, days, ready, mode);
      if (p) cases.push([`front ${ready}/${mode}/${days} d`, p.sc]);
    }
for (const p of presets) cases.push([`preset ${p.id}`, p as Scenario]);

describe("builder and engine agree", () => {
  for (const [name, sc] of cases)
    it(name, () => {
      const r = evaluateScenario(sc, catalog);
      if (!verdict(r, "beyond_heritage").feasible) return;
      const flat = flatten(sc);
      const fr = evaluateScenario(flat, catalog);
      // What the Satellites tab assembles: a station design, or a satellite too big for one launch or its wings.
      if (fr.node.type !== "station" && !assemblyReason(fr, flat.satellite.solar_wings, flat.satellite.solar)) return;
      const b = stationFromScenario(flat, catalog);
      expect(b.wings).toBeLessThanOrEqual(MAX_WINGS);
      const blocked = b.merged.checks.filter((c) => c.ratio > 1 && !c.soft).map((c) => c.id);
      expect(blocked.filter((id) => !(id in KNOWN)), `${name}: blocked in the builder only`).toEqual([]);
    });

  it("designs held to ISS size open with nothing blocking, cross truss included", () => {
    // Every pick held to ISS size, and every flown-parts pick, opens in the builder with nothing blocking.
    for (const ready of Object.keys(d.readiness) as (keyof typeof d.readiness)[])
      for (const days of [60, 100, 180, 365] as const) {
        const p = frontPick(d, days, ready, "heritage");
        if (!p) continue;
        const b = stationFromScenario(flatten(p.sc), catalog);
        expect(b.merged.checks.filter((c) => c.ratio > 1 && !c.soft).map((c) => c.id), `${ready}/heritage/${days} d`).toEqual([]);
      }
  });
});

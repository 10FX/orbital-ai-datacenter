import { describe, expect, it } from "vitest";
import { catalog, presets } from "./catalog";
import { fleetLinkPairs, pulseInterval, requiredTerminals } from "./optical";
import { evaluateScenario } from "./scenario";

describe("optical network", () => {
  it("uses a bounded visual cadence per terminal", () => {
    expect([1, 10, 100, 1600].map(pulseInterval)).toEqual([30, 3, 0.3, 0.25]);
    expect(pulseInterval(0)).toBe(Infinity);
  });

  it("counts unique adjacent neighbours, including pairs and trains", () => {
    const sc = structuredClone(presets[0]);
    for (const [planes, per_plane, expected] of [[1,1,0],[1,2,1],[1,3,2],[2,2,2],[2,23,3],[4,23,4],[12,47,4]]) {
      expect(requiredTerminals({ ...sc.fleet, layout:"walker", planes, per_plane })).toBe(expected);
    }
    expect(requiredTerminals({ ...sc.fleet, layout:"cluster", planes:1, per_plane:5 })).toBe(2);
  });

  it("never allocates the same terminal twice at either end", () => {
    const sc = structuredClone(presets[0]);
    for (const layout of ["walker", "cluster"] as const) {
      sc.fleet = { ...sc.fleet, layout, planes:4, per_plane:23 };
      for (let count=0; count<=4; count++) {
        sc.satellite.isl_count = count;
        const pairs = fleetLinkPairs(sc, 92);
        const load = new Uint8Array(92);
        for (const [a,b] of pairs) { load[a]++; load[b]++; }
        expect(Math.max(...load)).toBeLessThanOrEqual(count);
        if (count === 4) expect(pairs.length).toBe(layout === "walker" ? 184 : 91);
        const limit = evaluateScenario(sc, catalog).limits.find(l => l.id === "isl_terminals")!;
        expect(limit.ratio > 1).toBe(count < (layout === "walker" ? 4 : 2));
        expect(limit.soft).toBe(false);
      }
    }
  });
});

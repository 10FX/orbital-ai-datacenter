import { describe, expect, it } from "vitest";
import { presets } from "../engine/catalog";
import { combine, contacts, newGroup } from "./constellation";

const hybrid = presets.find((p) => p.id === "hybrid_diloco")!;

describe("constellation", () => {
  it("groups on the same orbit a few degrees apart stay in laser range", () => {
    const a = newGroup(hybrid, "a", 0);
    const b = { ...newGroup(hybrid, "b", 1), phaseDeg: 5 };
    const [c] = contacts([a, b], 24, 20);
    expect(c.inRange).toBe(1);
    expect(c.maxKm).toBeLessThan(c.rangeKm);
  });

  it("groups on opposite sides of the Earth never see each other", () => {
    const one = { ...hybrid, fleet: { ...hybrid.fleet, planes: 1, per_plane: 1 } };
    const a = newGroup(one, "a", 0);
    const b = { ...newGroup(one, "b", 1), phaseDeg: 180 };
    const [c] = contacts([a, b], 24, 20);
    expect(c.inRange).toBe(0);
  });

  it("linked groups train faster than either alone", () => {
    const a = newGroup(hybrid, "a", 0);
    const b = { ...newGroup(hybrid, "b", 1), phaseDeg: 5 };
    const comb = combine([a, b], contacts([a, b], 24, 20));
    const alone = comb.results[0].workload.train_days!;
    expect(comb.best!.cluster).toHaveLength(2);
    expect(comb.best!.days).toBeLessThan(alone);
    expect(comb.best!.days).toBeGreaterThan(alone / 2.2);
  });
});

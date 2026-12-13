import { describe, expect, it } from "vitest";
import catalogJson from "../../../data/catalog.json";
import type { Catalog } from "./types";
import { applyAssumptions, KNOBS, withAssumptions } from "./assumptions";

const base = () => structuredClone(catalogJson) as unknown as Catalog;

describe("assumptions", () => {
  it("scale from the first figures seen, so applying twice does not compound", () => {
    const c = base();
    const bases = new WeakMap<object, Record<string, number>>();
    const p0 = c.launchers[0].usd_per_kg;
    applyAssumptions(c, { launch_price: 2 }, bases);
    applyAssumptions(c, { launch_price: 2 }, bases);
    expect(c.launchers[0].usd_per_kg).toBeCloseTo(p0 * 2);
    applyAssumptions(c, {}, bases);
    expect(c.launchers[0].usd_per_kg).toBeCloseTo(p0);
  });
  it("a copy leaves the original alone, and every knob changes something", () => {
    const c = base();
    const before = JSON.stringify(c);
    for (const k of KNOBS) {
      const d = withAssumptions(c, { [k.id]: k.high });
      expect(JSON.stringify(d), k.id).not.toBe(before);
    }
    expect(JSON.stringify(c)).toBe(before);
  });
});

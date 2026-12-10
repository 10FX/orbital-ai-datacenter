import { describe, expect, it } from "vitest";
import { RACK, packWall, rackHeight, rackSlots, tankSet } from "./dims";

describe("hardware dimensions", () => {
  it("lays out a full NVL72 rack like the real one", () => {
    const s = rackSlots(72, 72);
    expect(s.filter((x) => x === "compute")).toHaveLength(18);
    expect(s.filter((x) => x === "switch")).toHaveLength(9);
    expect(s.filter((x) => x === "power")).toHaveLength(8);
    expect(rackHeight(72, 72)).toBe(RACK.h);
  });

  it("makes a partly filled rack shorter", () => {
    expect(rackHeight(8, 72)).toBeLessThan(RACK.h / 2);
    expect(rackSlots(8, 72).filter((x) => x === "compute")).toHaveLength(2);
  });

  it("sizes argon tanks to hold the stored volume", () => {
    for (const v of [5, 80, 400, 3000]) {
      const t = tankSet(v);
      const r = t.d / 2;
      const each = Math.PI * r * r * (t.l - t.d) + (4 / 3) * Math.PI * r ** 3;
      expect(t.n * each * 1000).toBeGreaterThanOrEqual(v * 0.99);
    }
  });

  it("packs boxes on a wall without overlap, then in a new layer", () => {
    const items = Array.from({ length: 7 }, () => ({ w: 1, h: 1, d: 0.5 }));
    const p = packWall(items, 2.2, 2.2);
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length; j++) {
        const same = Math.abs(p[i].out - p[j].out) < 1e-9;
        const apart = Math.abs(p[i].u - p[j].u) >= 1 || Math.abs(p[i].v - p[j].v) >= 1;
        expect(!same || apart).toBe(true);
      }
    expect(p[4].out).toBeGreaterThan(p[0].out);
  });
});

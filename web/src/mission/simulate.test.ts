import { describe, expect, test } from "vitest";
import { catalog, presets, projects } from "../engine/catalog";
import { simulateLife, simulateOrbit } from "./simulate";

const preset = (id: string) => presets.find((p) => p.id === id)!.satellite;

describe("one orbit, step by step", () => {
  test("the reference satellite rides through its eclipse as sized", () => {
    const o = simulateOrbit(preset("ref_100kw"), catalog);
    expect(o.eclipse_min).toBeGreaterThan(5);
    expect(o.brownout).toBe(false);
    // The battery is sized to reach the compute floor, not to cross it.
    expect(o.soc_min).toBeGreaterThanOrEqual(o.soc_floor - 0.01);
    expect(o.junction_max_k).toBeLessThanOrEqual(o.junction_limit_k);
    // Compute runs fully in sunlight and at the eclipse load in the shadow.
    expect(o.compute_delivered).toBeGreaterThan(0.85);
    expect(o.compute_delivered).toBeLessThan(1);
    for (const s of o.samples.filter((x) => x.sun)) expect(s.array_kw).toBeGreaterThanOrEqual(s.load_kw - 1e-9);
    // The radiator cools in the shadow and warms back in the sun.
    expect(o.radiator_max_k - o.radiator_min_k).toBeGreaterThan(5);
  });

  test("a dawn-dusk station never sees the shadow", () => {
    const o = simulateOrbit(preset("station_100mw"), catalog);
    expect(o.eclipse_min).toBe(0);
    expect(o.compute_delivered).toBeCloseTo(1, 6);
  });
});

describe("a life, month by month", () => {
  test("the reference design holds its design life", () => {
    const d = preset("ref_100kw");
    const l = simulateLife(d, catalog);
    for (const e of l.events) expect(e.years).toBeGreaterThanOrEqual(d.lifetime_years - 0.1);
    expect(l.samples[0].battery_share).toBe(1);
    expect(l.samples.at(-1)!.battery_share).toBeLessThan(1);
    expect(l.thruster_duty).toBeLessThan(0.1);
  });

  test("a satellite without thrusters comes down", () => {
    const sc1 = projects.find((p) => p.id === "starcloud_1")!.design!.satellite;
    const l = simulateLife(sc1, catalog);
    expect(l.thruster_duty).toBe(Infinity);
    expect(l.events[0]?.id).toBe("reentry");
    expect(l.reentry_days).toBeLessThan(365 * 2);
  });

  test("decay is faster lower down", () => {
    const hi = simulateLife({ ...preset("ref_100kw"), altitude_km: 700 }, catalog);
    const lo = simulateLife({ ...preset("ref_100kw"), altitude_km: 450 }, catalog);
    expect(lo.decay_km_per_day).toBeGreaterThan(hi.decay_km_per_day * 10);
  });
});

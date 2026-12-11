import { describe, expect, test } from "vitest";
import { catalog } from "../engine/catalog";
import { evaluateAssembly, type Assembly } from "./model";
import { ASSEMBLY_PRESETS } from "./presets";

const make = (id: string): Assembly => ASSEMBLY_PRESETS.find((p) => p.id === id)!.make();
const check = (a: Assembly, id: string) => evaluateAssembly(a, catalog).checks.find((c) => c.id === id)!;

describe("modular station", () => {
  test("the interleaved preset passes every check", () => {
    const r = evaluateAssembly(make("distributed"), catalog);
    for (const c of r.checks) expect(c.ratio, c.id).toBeLessThanOrEqual(1);
    expect(r.power.compute_kw).toBeGreaterThan(4000);
  });

  test("grouping modules by kind costs line mass and stiffness", () => {
    const i = evaluateAssembly(make("distributed"), catalog);
    const g = evaluateAssembly(make("centralised"), catalog);
    expect(g.mass.cables).toBeGreaterThan(2.5 * i.mass.cables);
    expect(g.mass.pipes).toBeGreaterThan(3 * i.mass.pipes);
    expect(g.power.cable_loss_kw).toBeGreaterThan(2.5 * i.power.cable_loss_kw);
    expect(g.mode_hz).toBeLessThan(i.mode_hz);
    expect(g.com.offset_m).toBeGreaterThan(20);
  });

  test("cable mass follows P x L / (V x J)", () => {
    const a = make("distributed");
    const hiV = { ...catalog, assembly: { ...catalog.assembly, power_bus: { ...catalog.assembly.power_bus, voltage_v: 2000 } } };
    const r1 = evaluateAssembly(a, catalog);
    const r2 = evaluateAssembly(a, hiV);
    expect(r2.mass.cables / r1.mass.cables).toBeCloseTo(0.5, 3);
    expect(r2.power.cable_loss_kw / r1.power.cable_loss_kw).toBeCloseTo(0.5, 3);
  });

  test("a mirror-symmetric station has its centre of mass on the core", () => {
    const a = make("distributed");
    const core = a.modules.find((m) => m.kind === "core")!;
    // The core on the pallets' side, so it cannot berth across from the first power segment.
    const sym: Assembly = { ...a, modules: [{ ...a.modules[0], uid: "l" }, { ...core, side: a.modules[0].side }, { ...a.modules[0], uid: "r" }] };
    const r = evaluateAssembly(sym, catalog);
    expect(r.com.offset_m).toBeLessThan(0.01);
  });

  test("docking at 0.1 m/s loads the truss far more than berthing at 1 cm/s", () => {
    const a = make("distributed");
    const dock = check({ ...a, joining: "dock" }, "docking_moment").value;
    const berth = check({ ...a, joining: "berth" }, "docking_moment").value;
    expect(dock / berth).toBeGreaterThan(80);
  });

  test("an inertially flown long station needs far more gyroscopes", () => {
    const a = make("distributed");
    const gg = evaluateAssembly({ ...a, attitude: "gravity_gradient" }, catalog).cmg_needed;
    const tea = evaluateAssembly({ ...a, attitude: "tea" }, catalog).cmg_needed;
    expect(tea).toBeGreaterThan(5 * gg);
  });

  test("a stiffer truss raises the first mode", () => {
    const a = make("centralised");
    expect(evaluateAssembly({ ...a, truss: "iss_its" }, catalog).mode_hz).toBeGreaterThan(evaluateAssembly(a, catalog).mode_hz);
  });
});

describe("cell spacing", () => {
  test("keeps each cell's radiators clear of the next cell on the same side", () => {
    const a = ASSEMBLY_PRESETS.find((p) => p.id === "cells")!.make();
    const r = evaluateAssembly(a, catalog);
    const cells = r.modules.filter((m) => m.kind === "cell");
    for (let i = 0; i < cells.length; i++)
      for (let j = i + 1; j < cells.length; j++) {
        if (cells[i].side !== cells[j].side) continue;
        expect(cells[j].x_m - cells[i].x_m).toBeGreaterThanOrEqual(cells[i].along_m - 1e-9);
        break;
      }
    // Specialised modules have nothing opening along the truss: their spacing is unchanged.
    const d = evaluateAssembly(ASSEMBLY_PRESETS[0].make(), catalog);
    expect(d.modules.every((m) => m.along_m === 0)).toBe(true);
  });
});

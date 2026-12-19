// An assembled station shown on the Orbit page goes through flatten() then asAssembled():
// that round trip must give back the same design, so both pages show the same numbers.
import { expect, test } from "vitest";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { asAssembled, flatten } from "./launch";

test("flatten then asAssembled gives back each station preset", () => {
  for (const p of presets.filter((s) => s.node?.type === "station")) {
    const a = evaluateScenario(p, catalog);
    const b = evaluateScenario(asAssembled(flatten(structuredClone(p))), catalog);
    expect(b.node.mass_kg).toBeCloseTo(a.node.mass_kg, 0);
    expect(b.node.isl_gbps).toBeCloseTo(a.node.isl_gbps, 3);
    expect(b.workload.train_days ?? -1).toBeCloseTo(a.workload.train_days ?? -1, 3);
  }
});

test("single-launch satellites are left alone", () => {
  for (const p of presets.filter((s) => s.node?.type !== "station")) {
    const r = evaluateScenario(p, catalog);
    const f = flatten(structuredClone(p));
    const b = evaluateScenario(asAssembled(f), catalog);
    if (asAssembled(f).node.type === "satellite") expect(b.workload.train_days ?? -1).toBeCloseTo(r.workload.train_days ?? -1, 3);
  }
});

test("splitting a large design never invents optical terminals", () => {
  const sc = flatten(structuredClone(presets.find(p => p.id === "hybrid_diloco")!));
  sc.satellite.isl_count = 3;
  const assembled = asAssembled(sc);
  expect(assembled.node.cells).toBeGreaterThan(3);
  expect(flatten(assembled).satellite.isl_count).toBe(3);
  const terminal = catalog.isl_terminals.find(t => t.id === sc.satellite.isl)!;
  expect(evaluateScenario(assembled, catalog).node.isl_gbps).toBeCloseTo(3 * terminal.gbps);
});

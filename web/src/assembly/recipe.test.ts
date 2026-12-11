import { expect, test } from "vitest";
import { catalog } from "../engine/catalog";
import { evaluateAssembly } from "./model";
import { BASE } from "./presets";
import { buildStation } from "./recipe";

const ratio = (a: ReturnType<typeof buildStation>, id: string) => evaluateAssembly(a, catalog).checks.find((c) => c.id === id)?.ratio ?? 0;

test.each([
  ["interleaved", 1, 144],
  ["interleaved", 6, 900],
  ["grouped", 3, 400],
] as const)("a %s station of %i x %i GPUs closes its power, heat, wings and drag on its own", (layout, count, gpus) => {
  const a = buildStation(BASE, { layout, count, gpus, cell: "ref_100kw" }, catalog);
  for (const id of ["power_balance", "heat_balance", "wing_mode", "reboost"]) expect(ratio(a, id), id).toBeLessThanOrEqual(1);
  expect(a.modules.filter((m) => m.kind === "compute")).toHaveLength(count);
});

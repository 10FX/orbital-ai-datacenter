// Display geometry in metres. Only the vessel dimensions and service flow
// rates come from the sizing engine. Fittings and allowances are illustrative.
import type { AssemblyResult } from "./model";
import { catalog } from "../engine/catalog";

export const ADAPTER = 0.8;
export const PALLET_GAP = 0.12;
export const DRIVE_OFFSET = 0.24;
export const wingStation = (index:number, count:number, width:number) =>
  (index - (count - 1) / 2) * (width + 1);

export function serviceLayout(r: AssemblyResult, width:number) {
  const { power_bus: p, fluid_lines: f } = catalog.assembly;
  const h = width / 2 - 0.25;
  const segments = r.segments.map(s => {
    const mm2 = s.power_kw * 1000 / p.voltage_v / p.current_density_a_mm2;
    const cable = Math.sqrt(2 * mm2 * p.harness_factor / Math.PI) / 1000 + 0.01;
    const pipe = s.bore_mm / 2000 + f.tube_wall_mm / 1000 + 0.012;
    return { ...s, mm2, cable, pipe };
  });
  // The return pipe must keep its centreline across a change of bore.
  const pitch = 2 * Math.max(0.06, ...segments.map(s => s.pipe)) + 0.08;
  return { h, pitch, segments };
}

export function palletLayout(length:number, width:number, volume:number) {
  // Leave the upper bay clear for the distribution box and its leads.
  const cols = Math.max(1, Math.floor((width - 0.2) / 1.04));
  const rows = Math.max(1, Math.floor((length - 1.1) / 0.68));
  const count = Math.min(24, rows*cols, Math.max(2, Math.ceil(volume/6)));
  return { cols, count, y: (i:number) => -length/2 + 0.37 + Math.floor(i/cols)*0.68 };
}

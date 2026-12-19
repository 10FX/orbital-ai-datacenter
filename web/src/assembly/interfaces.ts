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

// Install from the core outwards. Keep the original module indices for
// flow segments and picking, including when a custom design has no core.
export function installationOrder(r: AssemblyResult) {
  const centre = r.com.core_x ?? r.com.x;
  return r.modules.map((_, i) => i).sort((a,b) => {
    const m = r.modules[a], n = r.modules[b];
    return Number(n.kind === "core") - Number(m.kind === "core")
      || Math.abs(m.x_m-centre) - Math.abs(n.x_m-centre) || a-b;
  });
}

// Each cross-bay butts against a bolted shoe at both ends. Never run
// the secondary chords straight through a primary beam.
export function crossBays(count: number, pitch: number, width: number) {
  const shoe = 0.22;
  const length = pitch - width - 2*shoe;
  if (length <= 0) return [];
  return Array.from({length: count-1}, (_,i) => ({
    z: (i+1-count/2)*pitch, length, shoe,
  }));
}

// Four square CMG bases fit on a 2.64 m carrier. Alternate diagonals
// first so that a half-filled deck stays balanced.
export function gyroLayout(radius: number, length: number, units: number) {
  const perDeck = radius >= 1.95 ? 4 : 1;
  const decks = Math.min(Math.floor(length/1.49), Math.ceil(units/perDeck));
  const slots = perDeck === 4 ? [[1,1],[-1,-1],[1,-1],[-1,1]] : [[0,0]];
  return Array.from({length: decks}, (_,d) => ({
    y: -length/2 + 0.068 + d*1.49,
    half: perDeck === 4 ? 1.32 : 0.66,
    seats: slots.slice(0, units-d*perDeck).map(([x,z]) => [x*0.66,z*0.66]),
  }));
}

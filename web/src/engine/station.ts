import type { Catalog } from "./types";

/** First bending mode of an assembled satellite (MODEL.md §26), twin of engine/src/orbitalsim/station.py.
 *
 *  The docked cells hang on parallel trusses of the catalogue's station truss (`limits.station.truss`), each
 *  cantilevered from the middle of the span. The structure share of the node mass (`structure_overhead`) pays
 *  for the trusses, so each metre of truss carries `1 / overhead` times its own mass in cells, whatever the
 *  station's size: the line mass μ = m_truss (1 + 1/overhead). Rayleigh's quotient with the shape
 *  1 − cos(πx / 2a) (as in the assembly builder) then gives ω² = EI_eff (π / 2a)⁴ / (2 μ (3/2 − 4/π)),
 *  with a the half span and EI_eff the truss bending stiffness times the joint factor. */
export function stationTruss(cat: Catalog) {
  const SL = cat.limits.station;
  const truss = cat.assembly.trusses.find((x) => x.id === SL.truss) ?? cat.assembly.trusses[0];
  const ro = truss.longeron_od_mm / 2000;
  const t = truss.longeron_wall_mm / 1000;
  const areaL = Math.PI * 2 * ro * t;
  const kgPerM = 4 * areaL * truss.density_kg_m3 * truss.bracing_factor;
  const ei = truss.e_gpa * 1e9 * 4 * areaL * (truss.width_m / 2) ** 2 * SL.joint_ei_factor;
  const mu = kgPerM * (1 + 1 / SL.structure_overhead);
  const shape = 1.5 - 4 / Math.PI;
  const floorHz = SL.min_truss_mode_hz;
  const w = 2 * Math.PI * floorHz;
  const maxSpan = 2 * (Math.PI / 2) * ((ei / (2 * mu * shape * w * w)) ** 0.25);
  return { id: truss.id, kg_per_m: kgPerM, ei_n_m2: ei, mu_kg_m: mu, floor_hz: floorHz, max_span_m: maxSpan };
}

/** First bending mode (Hz) of an assembled satellite of this span. */
export function stationModeHz(cat: Catalog, spanM: number): number {
  const s = stationTruss(cat);
  const k = Math.PI / Math.max(1e-9, spanM); // π / (2a), a = span / 2
  return Math.sqrt((s.ei_n_m2 * k ** 4) / (2 * s.mu_kg_m * (1.5 - 4 / Math.PI))) / (2 * Math.PI);
}

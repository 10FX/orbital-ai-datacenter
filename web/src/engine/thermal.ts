import type { Catalog, Radiator, SatelliteDesign } from "./types";

/** View factor from a flat plate whose plane contains the nadir (normal horizontal) to the Earth, at altitude h:
 *  F = (1/π) [atan(1/√(H²−1)) − √(H²−1)/H²], H = (R + h)/R (vertical plate, e.g. Gilmore, Spacecraft Thermal
 *  Control Handbook, ch. 2). 0.27 at 500 km, 0.24 at 700 km. */
export function earthViewFactor(altitudeKm: number, cat: Catalog): number {
  const H = (cat.physics.earth_radius_km + altitudeKm) / cat.physics.earth_radius_km;
  const s = Math.sqrt(H * H - 1);
  return (Math.atan(1 / s) - s / (H * H)) / Math.PI;
}

/** Orbit-averaged flux absorbed per radiator face (W/m², MODEL.md §27). The panel flies edge-on to the Sun with
 *  its plane containing the nadir, so each face sees the Earth with the vertical-plate view factor:
 *  Earth infrared (absorbed with the IR emissivity), albedo and the Sun that the attitude lets in (absorbed with the
 *  coating's solar absorptivity α), plus the infrared of the satellite's own wings and structure. */
export function absorbedPerFace(rad: Radiator, d: Pick<SatelliteDesign, "orbit" | "altitude_km">, cat: Catalog, alpha: number): number {
  const env = cat.physics.thermal_environment;
  const S = cat.physics.solar_constant_w_m2;
  const F = earthViewFactor(d.altitude_km, cat);
  const sunView = cat.reliability.radiator_coating.sun_view_fraction;
  const fSun = sunView[d.orbit] ?? sunView.inclined;
  const kAlb = env.albedo_orbit_factor[d.orbit] ?? env.albedo_orbit_factor.inclined;
  const ir = rad.emissivity * F * env.earth_ir_w_m2;
  const albedo = alpha * F * env.albedo * S * kAlb;
  const sun = alpha * S * fSun;
  return env.absorbed_scale * (ir + albedo + sun + rad.structure_w_m2_per_face);
}

/** New coating (beginning of life) and darkened coating (end of life). */
export function absorbedBolEol(rad: Radiator, d: Pick<SatelliteDesign, "orbit" | "altitude_km">, cat: Catalog) {
  const c = cat.reliability.radiator_coating;
  const bol = absorbedPerFace(rad, d, cat, c.alpha_bol);
  return { bol, eol: absorbedPerFace(rad, d, cat, c.alpha_eol), delta: absorbedPerFace(rad, d, cat, c.alpha_eol) - bol };
}

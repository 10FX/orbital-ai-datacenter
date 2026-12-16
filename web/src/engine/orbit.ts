// Orbital mechanics helpers: circular orbits, eclipses, sun-synchronous
// inclination, drag and simple Walker / cluster geometry for the 3D view.
import type { Catalog, Scenario } from "./types";

const DEG = Math.PI / 180;
const R_EQ_KM = 6378.137; // equatorial radius used by the J2 formula

export interface OrbitInfo {
  radius_km: number;
  period_min: number;
  velocity_km_s: number;
  inclination_deg: number;
  beta_worst_deg: number;
  beta_critical_deg: number;
  eclipse_fraction: number;
  eclipse_min: number;
  sun_min: number;
}

/** Inclination that makes the node precess 360 deg/year (J2 only, circular orbit). */
export function ssoInclinationDeg(altitudeKm: number, cat: Catalog): number {
  const { mu_km3_s2: mu, j2 } = cat.physics;
  const a = R_EQ_KM + altitudeKm;
  const n = Math.sqrt(mu / a ** 3);
  const raanRate = (2 * Math.PI) / (365.2422 * 86400);
  const cosI = -raanRate / (1.5 * n * j2 * (R_EQ_KM / a) ** 2);
  return Math.acos(Math.max(-1, Math.min(1, cosI))) / DEG;
}

/** Fraction of a circular orbit spent in Earth's cylindrical shadow for a given beta angle. */
export function eclipseFraction(altitudeKm: number, betaDeg: number, earthRadiusKm: number): number {
  const r = earthRadiusKm + altitudeKm;
  const betaCrit = Math.asin(earthRadiusKm / r);
  const beta = Math.abs(betaDeg) * DEG;
  if (beta >= betaCrit) return 0;
  const x = Math.sqrt(altitudeKm ** 2 + 2 * earthRadiusKm * altitudeKm) / (r * Math.cos(beta));
  return Math.acos(Math.min(1, x)) / Math.PI;
}

export function orbitInfo(
  altitudeKm: number,
  kind: "sso_dawn_dusk" | "inclined",
  inclinationDeg: number,
  betaWorstDeg: number,
  cat: Catalog,
): OrbitInfo {
  const { earth_radius_km: R, mu_km3_s2: mu } = cat.physics;
  const r = R + altitudeKm;
  const periodS = 2 * Math.PI * Math.sqrt(r ** 3 / mu);
  const inc = kind === "sso_dawn_dusk" ? ssoInclinationDeg(altitudeKm, cat) : inclinationDeg;
  // Dawn-dusk SSO keeps beta high (approx. 60-90 deg over the year); any other orbit sees beta = 0 at worst.
  const beta = kind === "sso_dawn_dusk" ? betaWorstDeg : 0;
  const f = eclipseFraction(altitudeKm, beta, R);
  return {
    radius_km: r,
    period_min: periodS / 60,
    velocity_km_s: Math.sqrt(mu / r),
    inclination_deg: inc,
    beta_worst_deg: beta,
    beta_critical_deg: Math.asin(R / r) / DEG,
    eclipse_fraction: f,
    eclipse_min: (f * periodS) / 60,
    sun_min: ((1 - f) * periodS) / 60,
  };
}

/** NRLMSIS 2.1 table at high solar activity, log-interpolated (log-extrapolated past its ends). */
export function airDensity(altitudeKm: number, cat: Catalog): number {
  const pts = cat.physics.atmosphere.points;
  let i = 0;
  while (i < pts.length - 2 && altitudeKm > pts[i + 1][0]) i++;
  const [h0, r0] = pts[i];
  const [h1, r1] = pts[i + 1];
  const t = (altitudeKm - h0) / (h1 - h0);
  return Math.exp(Math.log(r0) + t * (Math.log(r1) - Math.log(r0)));
}

/** First bending mode of a wing (or panel) of length L: f_ref (L_ref / L)^n. */
export function wingModeHz(solar: { ref_first_mode_hz: number; ref_wing_length_m: number; mode_length_exponent?: number }, lengthM: number): number {
  const n = solar.mode_length_exponent ?? 2;
  return solar.ref_first_mode_hz * (solar.ref_wing_length_m / Math.max(lengthM, 0.01)) ** n;
}

/** Linear interpolation in the debris flux table (impacts of 1-10 cm objects per km2 per year). */
export function debrisFlux(altitudeKm: number, cat: Catalog): number {
  const pts = cat.physics.debris_flux_1_10cm_per_km2_yr.points;
  if (altitudeKm <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [h1, f1] = pts[i];
    const [h0, f0] = pts[i - 1];
    if (altitudeKm <= h1) return f0 + ((f1 - f0) * (altitudeKm - h0)) / (h1 - h0);
  }
  return pts[pts.length - 1][1];
}

/** Smallest debris (cm) that destroys a module of this mass: impact energy above ~40 J per gram of the module. */
export function lethalDebrisCm(moduleKg: number, cat: Catalog): number {
  const L = cat.physics.debris_lethality;
  const v = L.impact_velocity_km_s * 1000;
  const projectileKg = (2 * L.specific_energy_j_per_g * 1000 * moduleKg) / (v * v);
  return Math.cbrt((6 * projectileKg) / (Math.PI * L.projectile_density_kg_m3)) * 100;
}

/** Modules lost per year: the ≥1 cm flux, thinned to the lethal size (flux ∝ d^-k), on the exposed area. */
export function debrisLossesPerYear(altitudeKm: number, areaM2: number, moduleKg: number, cat: Catalog): number {
  const d = Math.max(1, lethalDebrisCm(moduleKg, cat));
  return debrisFlux(altitudeKm, cat) * d ** -cat.physics.debris_lethality.size_exponent * (areaM2 / 1e6);
}

/** Distance to the nearest neighbour along the orbit (km). */
export function neighbourDistanceKm(sc: Scenario, cat: Catalog): number {
  const { fleet } = sc;
  const nodes = fleet.planes * fleet.per_plane;
  if (nodes <= 1) return 0;
  if (fleet.layout === "cluster") return fleet.cluster_spacing_km;
  const r = cat.physics.earth_radius_km + sc.satellite.altitude_km;
  if (fleet.per_plane > 1) return 2 * r * Math.sin(Math.PI / fleet.per_plane);
  // one satellite per plane: neighbour is in the next plane, roughly at the equator crossing
  const dRaan = (2 * Math.PI) / fleet.planes;
  return 2 * r * Math.sin(dRaan / 2);
}

export interface OrbitalSlot {
  plane: number;
  index: number;
  raanDeg: number;
  incDeg: number;
  /** argument of latitude at t = 0 (deg) */
  u0Deg: number;
  radiusKm: number;
}

/**
 * Orbital slots for the whole fleet. The sun is placed along +X in the 3D scene,
 * so a dawn-dusk plane has its normal along X (RAAN = 90 deg in this frame).
 */
export function fleetSlots(sc: Scenario, cat: Catalog): OrbitalSlot[] {
  const s = sc.satellite;
  const info = orbitInfo(s.altitude_km, s.orbit, s.inclination_deg, s.beta_worst_deg, cat);
  const r = info.radius_km;
  const { planes, per_plane, phasing, layout, cluster_spacing_km } = sc.fleet;
  const total = planes * per_plane;
  const slots: OrbitalSlot[] = [];
  if (layout === "cluster") {
    const du = (cluster_spacing_km / r) / DEG;
    for (let i = 0; i < total; i++) {
      slots.push({ plane: 0, index: i, raanDeg: 90, incDeg: info.inclination_deg, u0Deg: (i - (total - 1) / 2) * du, radiusKm: r });
    }
    return slots;
  }
  const dawnDusk = s.orbit === "sso_dawn_dusk";
  const spread = dawnDusk ? Math.min(6, 40 / Math.max(1, planes)) : 360 / planes;
  for (let p = 0; p < planes; p++) {
    const raan = dawnDusk ? 90 + (p - (planes - 1) / 2) * spread : p * spread;
    for (let j = 0; j < per_plane; j++) {
      const u0 = (360 * j) / per_plane + (360 * phasing * p) / Math.max(1, total);
      slots.push({ plane: p, index: j, raanDeg: raan, incDeg: info.inclination_deg, u0Deg: u0, radiusKm: r });
    }
  }
  return slots;
}

/** ECI position (km) of a slot after t seconds, circular Keplerian motion. Y is the polar axis (three.js convention). */
export function slotPosition(slot: OrbitalSlot, tS: number, cat: Catalog): [number, number, number] {
  const n = Math.sqrt(cat.physics.mu_km3_s2 / slot.radiusKm ** 3);
  const u = slot.u0Deg * DEG + n * tS;
  const O = slot.raanDeg * DEG;
  const i = slot.incDeg * DEG;
  const xo = slot.radiusKm * Math.cos(u);
  const yo = slot.radiusKm * Math.sin(u);
  // standard rotation: x = xo cosO - yo cosi sinO ; y = xo sinO + yo cosi cosO ; z = yo sin i
  const x = xo * Math.cos(O) - yo * Math.cos(i) * Math.sin(O);
  const y = xo * Math.sin(O) + yo * Math.cos(i) * Math.cos(O);
  const z = yo * Math.sin(i);
  // map z (north) -> three.js Y, y -> -Z
  return [x, z, -y];
}

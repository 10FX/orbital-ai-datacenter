// Wear over the lifetime: GPUs that die (heat, dose, latch-up), spares that replace them,
// robots that service them, solder that fatigues, films eaten by atomic oxygen, radiator
// coatings that darken. TypeScript twin of engine/src/orbitalsim/reliability.py.
// Method and sources: docs/MODEL.md (section "Wear over the lifetime") and docs/LIMITES-ET-SOLUTIONS.md.
import type { Catalog, Gpu, SatelliteDesign } from "./types";
import { airDensity, type OrbitInfo } from "./orbit";

const K_B_EV = 8.617333262e-5; // Boltzmann constant, eV/K
const AMU_KG = 1.6605390666e-27;

/** Failure-rate law of one GPU: hot(t) = base (1 + dose t / tolerance) AF + latch-up, cold = base (1 + ...) x cold factor. */
export interface GpuRates {
  /** Base wear-out rate at the reference junction and zero dose, per year. */
  base: number;
  /** Arrhenius factor of the junction temperature. */
  af: number;
  /** Latch-up losses, per GPU-year (powered GPUs only). */
  sel: number;
  /** Dose rate, krad/year, and the dose that doubles the base rate (the HBM tolerance), krad. */
  dose_krad_yr: number;
  tolerance_krad: number;
  /** Rate of a powered-off spare, as a share of the base rate. */
  cold: number;
}

export interface Reliability {
  rates: GpuRates;
  spare_fraction: number;
  repairable: boolean;
  /** Years between two resupplies of a serviced satellite (null = never serviced). */
  service_interval_years: number | null;
  temperature_factor: number;
  latchup_per_gpu_yr: number;
  /** Failures per powered GPU-year at launch and at end of life. */
  gpu_failures_per_yr: number;
  gpu_failures_per_yr_eol: number;
  /** Share of the powered GPU slots still filled at end of life, and on average over the life. */
  capacity_eol: number;
  capacity_mean: number;
  /** Share of the slots filled, every 1/20 of the design life up to 1.5 x the life (31 points). */
  curve: number[];
  /** Laser terminals still working at end of life (share). */
  isl_alive_eol: number;
  /** Solder fatigue: eclipse power cycles. */
  cycles_per_yr: number; cycle_dt_k: number; cycles_allowed: number; cycling_damage: number;
  /** Atomic oxygen on the array films. */
  ao_fluence_cm2_yr: number; ao_erosion_um: number; ao_allowed_um: number;
  /** Extra sunlight absorbed per radiator face at end of life, W/m². */
  coating_delta_w_m2: number;
}

/** Galactic heavy ions reach low orbits through the geomagnetic field above ~50° of latitude. */
export function latchupInclinationFactor(inclinationDeg: number, cat: Catalog): number {
  const pts = cat.reliability.latchup.inclination_factor;
  const inc = Math.min(Math.abs(inclinationDeg), 180 - Math.abs(inclinationDeg));
  if (inc <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x0, y0] = pts[i - 1];
    if (inc <= x1) return y0 + ((y1 - y0) * (inc - x0)) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
}

/** Extra sunlight absorbed per radiator face once the coating has aged (end of life), W/m². */
export function coatingDelta(orbit: SatelliteDesign["orbit"], cat: Catalog): number {
  const c = cat.reliability.radiator_coating;
  const f = c.sun_view_fraction[orbit] ?? c.sun_view_fraction.inclined;
  return cat.physics.solar_constant_w_m2 * f * (c.alpha_eol - c.alpha_bol);
}

export function gpuRates(d: SatelliteDesign, gpu: Gpu, junctionK: number, doseRadYr: number, inclinationDeg: number, cat: Catalog): GpuRates {
  const R = cat.reliability;
  const af = Math.exp((R.gpu.activation_ev / K_B_EV) * (1 / R.gpu.ref_junction_k - 1 / junctionK));
  const protectedShare = d.latchup_protection === false ? 0 : R.latchup.protection_coverage;
  const sel = R.latchup.per_gpu_year_unprotected * latchupInclinationFactor(inclinationDeg, cat) * (1 - protectedShare);
  return { base: R.gpu.failures_per_year, af, sel, dose_krad_yr: doseRadYr / 1000, tolerance_krad: Math.max(1e-6, gpu.tid_tolerance_krad), cold: R.gpu.cold_spare_factor };
}

/** Hot (powered) failure rate at time t, per year. */
export function hotRate(r: GpuRates, t: number): number {
  return r.base * r.af * (1 + (r.dose_krad_yr * t) / r.tolerance_krad) + r.sel;
}

/**
 * Share of the powered GPU slots filled over time. Each step, powered GPUs and cold spares die at
 * their own rates (integrated exactly over the step); spares fill the empty slots at once. A serviced
 * satellite gets every slot and every spare back at each resupply. Returns steps + 1 values.
 */
export function capacityRun(r: GpuRates, spare: number, years: number, steps: number, interval: number | null): number[] {
  const dt = years / steps;
  const k = r.dose_krad_yr / r.tolerance_krad;
  let a = 1;
  let c = Math.max(0, spare);
  const out = [a];
  for (let i = 0; i < steps; i++) {
    const t = i * dt;
    // ∫ base (1 + k t) dt over the step.
    const wear = r.base * (dt + k * (t * dt + (dt * dt) / 2));
    a *= Math.exp(-(wear * r.af + r.sel * dt));
    c *= Math.exp(-wear * r.cold);
    const fill = Math.min(c, 1 - a);
    a += fill;
    c -= fill;
    out.push(a);
    if (interval !== null && interval > 0 && Math.floor(((i + 1) * dt) / interval + 1e-9) > Math.floor((i * dt) / interval + 1e-9)) {
      a = 1;
      c = Math.max(0, spare);
    }
  }
  return out;
}

/** Mean of the slots filled over the first `years` (trapezoids). */
export function meanCapacity(rel: Reliability, years: number, steps = 48): number {
  if (!(years > 0)) return 1;
  const v = capacityRun(rel.rates, rel.spare_fraction, years, steps, rel.service_interval_years);
  let acc = 0;
  for (let i = 0; i < steps; i++) acc += (v[i] + v[i + 1]) / 2;
  return acc / steps;
}

export interface CyclingInputs {
  heat_kw: number; compute_kw: number; radiator_area_m2: number; absorbed_w_m2: number; junction_k: number;
  /** Heat capacity of the radiators, loop and boards, J/K: it slows the cool-down in eclipse. */
  heat_capacity_j_k: number;
}

export function evaluateReliability(
  d: SatelliteDesign, gpu: Gpu, orbit: OrbitInfo, doseRadYr: number, th: CyclingInputs,
  faces: number, emissivity: number, cat: Catalog,
): Reliability {
  const R = cat.reliability;
  const life = Math.max(0.1, d.lifetime_years);
  const spare = Math.max(0, d.spare_gpu_fraction ?? 0);
  const repairable = d.maintenance === "robotic";
  const interval = repairable ? 1 / R.maintenance.resupply_per_year : null;
  const rates = gpuRates(d, gpu, th.junction_k, doseRadYr, orbit.inclination_deg, cat);

  // ---- GPUs over the life (to 1.5x, for the Orbit page) --------------------
  const n = Math.max(20, Math.round(R.steps_per_life / 20) * 20);
  const run = capacityRun(rates, spare, life * 1.5, (n * 3) / 2, interval);
  const every = n / 20;
  const curve = run.filter((_, i) => i % every === 0);
  let acc = 0;
  for (let i = 0; i < n; i++) acc += (run[i] + run[i + 1]) / 2;

  // ---- Solder fatigue: one power cycle per eclipse (Coffin-Manson, Miner) --
  const sb = cat.physics.stefan_boltzmann;
  const f = Math.max(0, Math.min(1, d.eclipse_load_fraction));
  const heatEcl = Math.max(0, th.heat_kw - th.compute_kw * (1 - f));
  const area = Math.max(th.radiator_area_m2, 0.01) * faces;
  const absEcl = th.absorbed_w_m2 * cat.mission.eclipse_absorbed_fraction;
  const dtLoop = cat.thermal_loop.chip_to_radiator_dt_k;
  const tRadEcl = ((heatEcl * 1000) / area / (emissivity * sb) + absEcl / (emissivity * sb)) ** 0.25;
  // The radiator cools towards its eclipse temperature with time constant C / (4 ε σ T³ A); the
  // cold-plate drop follows the chip power at once.
  const tRad = th.junction_k - dtLoop;
  const conductance = 4 * emissivity * sb * tRad ** 3 * area;
  const tau = conductance > 0 ? th.heat_capacity_j_k / conductance : 0;
  const eclS = orbit.eclipse_min * 60;
  const settle = tau > 0 ? 1 - Math.exp(-eclS / tau) : 1;
  const loopDrop = th.heat_kw > 0 ? dtLoop * (1 - heatEcl / th.heat_kw) : 0;
  const cycleDt = Math.max(0, (tRad - tRadEcl) * settle + loopDrop);
  let season = 0;
  if (orbit.eclipse_fraction > 0) {
    if (d.orbit === "sso_dawn_dusk") {
      // Beta swings between its worst value and 90° over the year; eclipses only while beta < critical.
      const x = (orbit.beta_critical_deg - orbit.beta_worst_deg) / Math.max(1e-6, 90 - orbit.beta_worst_deg);
      season = 1 - Math.acos(Math.max(-1, Math.min(1, 2 * x - 1))) / Math.PI;
    } else season = 1;
  }
  const cyclesPerYr = (season * 365.25 * 1440) / orbit.period_min;
  const TC = R.thermal_cycling;
  const allowed = cycleDt > 0 ? TC.ref_cycles * (TC.ref_dt_k / cycleDt) ** TC.exponent : Infinity;
  const damage = Number.isFinite(allowed) ? (cyclesPerYr * life) / allowed : 0;

  // ---- Atomic oxygen on the array films ------------------------------------
  const AO = R.atomic_oxygen;
  const nO = (airDensity(d.altitude_km, cat) * AO.o_mass_fraction) / (16 * AMU_KG); // atoms/m³
  const fluence = ((nO * orbit.velocity_km_s * 1000) / 1e4) * cat.physics.seconds_per_year; // atoms/cm²/yr
  const erosionUm = fluence * life * AO.erosion_yield_cm3_per_atom * AO.protected_yield_fraction * 1e4;

  return {
    rates,
    spare_fraction: spare,
    repairable,
    service_interval_years: interval,
    temperature_factor: rates.af,
    latchup_per_gpu_yr: rates.sel,
    gpu_failures_per_yr: hotRate(rates, 0),
    gpu_failures_per_yr_eol: hotRate(rates, life),
    capacity_eol: run[n],
    capacity_mean: acc / n,
    curve,
    isl_alive_eol: Math.exp(-R.isl_failures_per_year * (interval !== null ? Math.min(life, interval) : life)),
    cycles_per_yr: cyclesPerYr,
    cycle_dt_k: cycleDt,
    cycles_allowed: allowed,
    cycling_damage: damage,
    ao_fluence_cm2_yr: fluence,
    ao_erosion_um: erosionUm,
    ao_allowed_um: AO.film_um * AO.max_eroded_fraction,
    coating_delta_w_m2: coatingDelta(d.orbit, cat),
  };
}

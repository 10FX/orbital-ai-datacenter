// Test in orbit: the steady-state engine sizes a satellite for its worst orbit; this module
// flies it. One orbit is replayed step by step (sunlight, eclipse, battery, radiator
// temperature), then the years are fast-forwarded month by month (arrays and battery
// age, dose builds up, propellant runs down, debris hits add up).
// One satellite, or one cell of an assembled station: cells are identical.
import { airDensity, debrisFlux } from "../engine/orbit";
import { evaluateSatellite, type SatelliteResult } from "../engine/satellite";
import { find } from "../engine/catalog";
import type { Catalog, SatelliteDesign } from "../engine/types";

export interface OrbitSample {
  t_min: number;
  sun: boolean;
  /** Power the arrays deliver to the bus, kW. */
  array_kw: number;
  /** Power the loads draw, kW (compute as throttled + everything else). */
  load_kw: number;
  /** Compute running, as a share of full compute. */
  compute: number;
  /** Battery charge, share of installed capacity. */
  soc: number;
  radiator_k: number;
  junction_k: number;
}

export interface OrbitRun {
  samples: OrbitSample[];
  period_min: number;
  eclipse_min: number;
  /** Compute delivered over the orbit, share of full compute all the time. */
  compute_delivered: number;
  soc_min: number;
  /** Lowest charge the battery may reach before compute stops (safe-mode reserve kept). */
  soc_floor: number;
  radiator_min_k: number;
  radiator_max_k: number;
  junction_max_k: number;
  junction_limit_k: number;
  /** Housekeeping could not be powered at some point. */
  brownout: boolean;
}

export interface Age {
  /** Years since launch. */
  years: number;
  /** Array output as a share of BOL. */
  array_share: number;
  /** Battery capacity as a share of new. */
  battery_share: number;
}

const DAY_S = 86400;

function heatCapacity(sat: SatelliteResult, cat: Catalog): number {
  const M = cat.mission;
  const m = sat.mass_kg;
  return M.heat_capacity_j_kg_k * (m.radiators + m.thermal_loop + M.compute_thermal_share * (m.compute + m.host));
}

/** Replays orbits step by step and returns the last one (the cycle has settled by then). */
export function simulateOrbit(d: SatelliteDesign, cat: Catalog, age: Age = { years: 0, array_share: 1, battery_share: 1 }, sat = evaluateSatellite(d, cat)): OrbitRun {
  const M = cat.mission;
  const rad = find(cat.radiators, d.radiator);
  const bat = find(cat.batteries, d.battery);
  const pmad = find(cat.pmad, sat.parts.pmad);
  const sb = cat.physics.stefan_boltzmann;
  const o = sat.orbit;
  const P = o.period_min * 60;
  const f = o.eclipse_fraction;
  const dt = M.step_s;
  const steps = Math.max(24, Math.round(P / dt));
  const h = P / steps / 3600;

  const computeFull = sat.power.compute_kw;
  const base = sat.power.isl_kw + sat.power.housekeeping_kw;
  const arrayKw = sat.power.array_bol_kw * age.array_share * pmad.efficiency;
  const cap = Math.max(1e-6, sat.battery.energy_kwh * age.battery_share);
  const reserve = sat.power.housekeeping_kw * cat.power.safe_mode_reserve_h;
  const hardFloor = cap * (1 - bat.depth_of_discharge);
  const computeFloor = Math.min(cap, hardFloor + reserve);

  const area = Math.max(sat.area_m2.radiators, 0.01) * rad.faces;
  const C = Math.max(1, heatCapacity(sat, cat));
  const dtLoop = cat.thermal_loop.chip_to_radiator_dt_k;
  // The coating darkens over the life (UV, atomic oxygen): linear from new to end of life.
  const absorbedSun = (sat.thermal.absorbed_w_m2 - sat.reliability.coating_delta_w_m2) + sat.reliability.coating_delta_w_m2 * Math.min(1, age.years / Math.max(0.1, d.lifetime_years));
  const heatDesign = Math.max(1e-6, sat.thermal.heat_kw);
  const heatOf = (load: number) => load / pmad.efficiency;
  // Start from the sunlit steady state at full load.
  let T = ((heatOf(base + computeFull) * 1000) / area / (rad.emissivity * cat.thermal_loop.radiator_panel_efficiency) / sb + absorbedSun / ((rad.emissivity * cat.thermal_loop.radiator_panel_efficiency) * sb)) ** 0.25;
  if (!Number.isFinite(T)) T = d.radiator_temp_k;
  let E = cap;

  const eclStart = (0.5 - f / 2) * P;
  const eclEnd = (0.5 + f / 2) * P;
  let samples: OrbitSample[] = [];
  let brownout = false;
  const ORBITS = 4;
  for (let k = 0; k < ORBITS; k++) {
    samples = [];
    brownout = false;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * P;
      const sun = f <= 0 || t < eclStart || t >= eclEnd;
      const want = computeFull * (sun ? 1 : d.eclipse_load_fraction);
      const supply = sun ? arrayKw : 0;
      // Battery can give this much (kW) this step before compute must stop.
      const spare = Math.max(0, (E - computeFloor) / h);
      let compute = Math.min(want, Math.max(0, supply + spare - base));
      let load = base + compute;
      let net = supply - load; // > 0 charges, < 0 discharges
      if (net < 0 && E + net * h < hardFloor) {
        // Even housekeeping runs dry: drop what cannot be powered.
        compute = 0;
        load = Math.min(base, supply + Math.max(0, (E - hardFloor) / h));
        net = supply - load;
        brownout = brownout || load < base - 1e-9;
      }
      E = net > 0 ? Math.min(cap, E + net * bat.round_trip * h) : Math.max(0, E + net * h);

      const heat = heatOf(load) * 1000;
      const absorbed = absorbedSun * (sun ? 1 : M.eclipse_absorbed_fraction);
      const out = area * ((rad.emissivity * cat.thermal_loop.radiator_panel_efficiency) * sb * T ** 4 - absorbed);
      T += ((heat - out) * (P / steps)) / C;
      const junction = T + dtLoop * (heat / 1000 / heatDesign);
      samples.push({ t_min: t / 60, sun, array_kw: supply, load_kw: load, compute: computeFull > 0 ? compute / computeFull : 0, soc: E / cap, radiator_k: T, junction_k: junction });
    }
  }
  const body = samples.slice(0, -1);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  return {
    samples,
    period_min: o.period_min,
    eclipse_min: o.eclipse_min,
    compute_delivered: mean(body.map((s) => s.compute)),
    soc_min: Math.min(...samples.map((s) => s.soc)),
    soc_floor: computeFloor / cap,
    radiator_min_k: Math.min(...samples.map((s) => s.radiator_k)),
    radiator_max_k: Math.max(...samples.map((s) => s.radiator_k)),
    junction_max_k: Math.max(...samples.map((s) => s.junction_k)),
    junction_limit_k: sat.thermal.junction_max_k,
    brownout,
  };
}

export interface LifeSample {
  years: number;
  /** Compute delivered over an orbit at that age, share of full (live GPUs x what power allows). */
  compute: number;
  /** Share of the GPU slots still filled (dead GPUs, spares, servicing). */
  gpus: number;
  /** What power and the battery allow over one orbit, share of full. */
  orbit_compute: number;
  array_share: number;
  battery_share: number;
  /** Each limit as a share of what it allows (1 = limit reached). */
  use: { power: number; battery: number; dose: number; propellant: number; debris: number; gpus: number };
}

export type LifeEventId = "power" | "battery" | "dose" | "propellant" | "debris" | "compute" | "gpus" | "reentry";
export interface LifeEvent { id: LifeEventId; years: number }

export interface LifeRun {
  samples: LifeSample[];
  lifetime_years: number;
  events: LifeEvent[];
  /** Days to fall to re-entry if the thrusters stop now. */
  reentry_days: number;
  /** Altitude lost per day without thrust, km. */
  decay_km_per_day: number;
  /** Share of the time the thrusters fire to hold the altitude. */
  thruster_duty: number;
  /** Expected GPU or host crashes from radiation over the lifetime. */
  crashes_lifetime: number;
  dose_krad_lifetime: number;
}

/** Orbital decay without thrust: da/dt = -rho * sqrt(mu * a) * Cd * A / m. Returns km/day. */
function decayRate(altKm: number, ballistic: number, cat: Catalog): number {
  const a = (cat.physics.earth_radius_km + altKm) * 1000;
  return (airDensity(altKm, cat) * Math.sqrt(cat.physics.mu_km3_s2 * 1e9 * a) * ballistic * DAY_S) / 1000;
}

export function reentryDays(altKm: number, ballistic: number, cat: Catalog): number {
  const floor = cat.mission.reentry_altitude_km;
  let days = 0;
  for (let h = altKm; h > floor; h -= 1) {
    const r = decayRate(Math.max(floor, h - 0.5), ballistic, cat);
    if (r <= 0) return Infinity;
    days += Math.min(1, h - floor) / r;
    if (days > 365.25 * 1000) return Infinity;
  }
  return days;
}

/** Fast-forwards the satellite's life month by month (to 1.5x its design life). */
export function simulateLife(d: SatelliteDesign, cat: Catalog, sat = evaluateSatellite(d, cat)): LifeRun {
  const bat = find(cat.batteries, d.battery);
  const thr = find(cat.thrusters, d.thruster);
  const pmad = find(cat.pmad, sat.parts.pmad);
  const o = sat.orbit;
  const life = Math.max(0.1, d.lifetime_years);
  const thrust = (d.thruster_count * thr.thrust_mn) / 1000;
  const hasThrust = thrust > 0;
  const frontal = cat.physics.drag.frontal_area_fraction * sat.area_m2.total;
  const ballistic = (cat.physics.drag.cd * frontal) / Math.max(1, sat.mass_kg.total);
  const reentry = reentryDays(d.altitude_km, ballistic, cat);
  // Without thrusters the story ends at re-entry.
  const span = hasThrust ? life * 1.5 : Math.min(life * 1.5, reentry / 365.25);
  const months = Math.max(6, Math.ceil(span * 12));
  const orbitsPerYear = (365.25 * 1440) / o.period_min;
  const deg = sat.radiation.solar_degradation_per_year;

  const eclipseKwh = sat.power.load_kw * d.eclipse_load_fraction * (o.eclipse_min / 60);
  const reserveKwh = sat.power.housekeeping_kw * cat.power.safe_mode_reserve_h;
  const sunH = o.sun_min / 60;
  const needSun = sat.power.load_kw + (sunH > 0 ? eclipseKwh / (sunH * bat.round_trip) : 0);
  const R = sat.radiation;
  const designRate = R.dose_rad_per_yr * cat.radiation.design_margin;
  const tolRad = R.tid_tolerance_krad * 1000;
  const propYears = !hasThrust ? Infinity : sat.propulsion.dv_per_year_m_s > 0 ? Math.max(0, sat.propulsion.dv_total_m_s - d.extra_dv_m_s) / sat.propulsion.dv_per_year_m_s : Infinity;
  const hitsPerYear = debrisFlux(d.altitude_km, cat) * (sat.area_m2.total / 1e6);
  const maxHits = cat.limits.max_expected_debris_hits_lifetime;
  // GPU slots filled, sampled every 1/20 of the design life up to 1.5x (engine/reliability.ts).
  const curve = sat.reliability.curve;
  const gpusAt = (y: number) => {
    const x = (y / life) * 20;
    const i = Math.min(curve.length - 2, Math.max(0, Math.floor(x)));
    const w = Math.min(1, Math.max(0, x - i));
    return curve[i] * (1 - w) + curve[i + 1] * w;
  };
  const minGpus = cat.limits.min_eol_capacity;

  const samples: LifeSample[] = [];
  for (let i = 0; i <= months; i++) {
    const y = Math.min(span, i / 12);
    const array_share = (1 - deg) ** y;
    const cycles = o.eclipse_fraction > 0 ? orbitsPerYear * y : 0;
    const battery_share = Math.max(0, 1 - ((bat.fade_per_1000_cycles ?? 0) * cycles) / 1000);
    const run = simulateOrbit(d, cat, { years: y, array_share, battery_share }, sat);
    const arrayBus = sat.power.array_bol_kw * array_share * pmad.efficiency;
    const usable = sat.battery.energy_kwh * battery_share * bat.depth_of_discharge;
    const gpus = gpusAt(y);
    samples.push({
      years: y,
      compute: run.compute_delivered * gpus,
      gpus,
      orbit_compute: run.compute_delivered,
      array_share,
      battery_share,
      use: {
        power: arrayBus > 0 ? needSun / arrayBus : Infinity,
        battery: usable > 0 ? (eclipseKwh + reserveKwh) / usable : eclipseKwh + reserveKwh > 0 ? Infinity : 0,
        dose: tolRad > 0 ? (designRate * y) / tolRad : 0,
        propellant: Number.isFinite(propYears) && propYears > 0 ? y / propYears : 0,
        // Debris hits as a share of the hits the design rule allows over the same time.
        debris: maxHits > 0 ? (hitsPerYear * y) / maxHits : 0,
        // GPUs lost, as a share of the losses the end-of-life rule allows.
        gpus: minGpus < 1 ? (1 - gpus) / (1 - minGpus) : 0,
      },
    });
  }

  const first = (id: LifeEventId, test: (s: LifeSample) => boolean): LifeEvent | null => {
    const s = samples.find((x) => x.years > 0 && test(x));
    return s ? { id, years: s.years } : null;
  };
  const events: LifeEvent[] = [
    first("compute", (s) => s.orbit_compute < 0.98 * samples[0].orbit_compute),
    first("gpus", (s) => s.use.gpus > 1),
    first("power", (s) => s.use.power > 1),
    first("battery", (s) => s.use.battery > 1),
    first("dose", (s) => s.use.dose > 1),
    first("propellant", (s) => s.use.propellant > 1),
    first("debris", (s) => s.use.debris > 1),
  ].filter((e): e is LifeEvent => e !== null).sort((a, b) => a.years - b.years);

  if (!hasThrust && reentry / 365.25 <= life * 1.5) {
    events.push({ id: "reentry", years: reentry / 365.25 });
    events.sort((a, b) => a.years - b.years);
  }
  return {
    samples,
    lifetime_years: life,
    events,
    reentry_days: reentry,
    decay_km_per_day: decayRate(d.altitude_km, ballistic, cat),
    thruster_duty: hasThrust ? sat.propulsion.drag_n / thrust : Infinity,
    crashes_lifetime: R.interrupts_per_gpu_yr * d.gpu_count * life,
    dose_krad_lifetime: (R.dose_rad_per_yr * life) / 1000,
  };
}

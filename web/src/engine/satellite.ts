// Budgets of one satellite (or one "cell" of an assembled station).
// Every step is documented in docs/MODEL.md; the Python twin is engine/src/orbitalsim/satellite.py.
import type { Catalog, SatelliteDesign } from "./types";
import { airDensity, debrisFlux, orbitInfo, type OrbitInfo } from "./orbit";
import { find } from "./catalog";
import { radiationEffects, solarDegradation, type RadiationEffects } from "./radiation";

export interface Breakdown {
  compute: number; shielding: number; solar: number; radiators: number; thermal_loop: number;
  battery: number; isl: number; propulsion: number; propellant: number; structure: number;
}

export interface SatelliteResult {
  orbit: OrbitInfo;
  radiation: RadiationEffects & { solar_degradation_per_year: number };
  power: {
    compute_kw: number; isl_kw: number; housekeeping_kw: number; load_kw: number;
    array_eol_kw: number; array_bol_kw: number; pmad_loss_kw: number;
  };
  thermal: { heat_kw: number; flux_w_m2: number; radiator_area_m2: number; junction_k: number; junction_max_k: number };
  battery: { energy_kwh: number };
  propulsion: { drag_n: number; dv_per_year_m_s: number; dv_total_m_s: number; propellant_kg: number };
  mass_kg: Breakdown & { total: number };
  volume_l: Breakdown & { raw: number; packed: number };
  area_m2: { solar: number; radiators: number; total: number };
  geometry: {
    wing_length_m: number; wing_width_m: number; wing_mode_hz: number;
    rad_panels: number; rad_length_m: number; rad_width_m: number; rad_mode_hz: number;
    racks: number; rack_dims_m: [number, number, number];
  };
  perf: { gpus: number; pflops_fp8: number; pflops_fp4: number; hbm_tb: number; isl_gbps: number };
  launch: { per_launch_by_mass: number; per_launch_by_volume: number; per_launch: number; binding: "mass" | "volume" };
  cost_usd: { gpus: number; solar: number; bus: number; launch: number; capex: number; opex: number; total: number };
  kpi: {
    kg_per_kw: number; l_per_kw: number; m2_per_kw: number;
    usd_per_kw: number; usd_per_mw_20y: number; vs_ground: number;
    debris_hits_lifetime: number;
  };
}

export function evaluateSatellite(d: SatelliteDesign, cat: Catalog): SatelliteResult {
  const gpu = find(cat.gpus, d.gpu);
  const solar = find(cat.solar, d.solar);
  const rad = find(cat.radiators, d.radiator);
  const bat = find(cat.batteries, d.battery);
  const isl = find(cat.isl_terminals, d.isl);
  const thr = find(cat.thrusters, d.thruster);
  const launcher = find(cat.launchers, d.launcher);
  const ph = cat.physics;

  const orbit = orbitInfo(d.altitude_km, d.orbit, d.inclination_deg, d.beta_worst_deg, cat);
  const radiation = radiationEffects(d, gpu, orbit.inclination_deg, cat);
  const degradation = solarDegradation(solar.degradation_per_year, d.altitude_km, orbit.inclination_deg, cat);

  // ---- Power -----------------------------------------------------------
  const compute_kw = d.gpu_count * gpu.power_kw;
  const isl_kw = (d.isl_count * isl.power_w) / 1000;
  const housekeeping_kw = cat.power.housekeeping_fraction * compute_kw;
  const load_kw = compute_kw + isl_kw + housekeeping_kw;

  // Battery: keeps a fraction of the load through the worst eclipse + a safe-mode reserve.
  const eclipse_h = orbit.eclipse_min / 60;
  const sun_h = orbit.sun_min / 60;
  const eclipse_energy_kwh = load_kw * d.eclipse_load_fraction * eclipse_h;
  const reserve_kwh = housekeeping_kw * cat.power.safe_mode_reserve_h;
  const battery_kwh = (eclipse_energy_kwh + reserve_kwh) / bat.depth_of_discharge;

  // Solar array: supply the load in sunlight and recharge what the eclipse used.
  const recharge_kw = sun_h > 0 ? eclipse_energy_kwh / (sun_h * bat.round_trip) : 0;
  const array_eol_kw = (load_kw + recharge_kw) / cat.power.pmad_efficiency;
  const array_bol_kw = array_eol_kw / (1 - degradation) ** d.lifetime_years;
  const pmad_loss_kw = array_eol_kw * (1 - cat.power.pmad_efficiency);
  const solar_area = (array_bol_kw * 1000) / (ph.solar_constant_w_m2 * solar.efficiency * solar.packing);

  // ---- Heat --------------------------------------------------------------
  const heat_kw = load_kw + pmad_loss_kw;
  const emitted = rad.emissivity * ph.stefan_boltzmann * d.radiator_temp_k ** 4;
  const flux_w_m2 = rad.faces * Math.max(1, emitted - rad.absorbed_w_m2_per_face);
  const radiator_area = (heat_kw * 1000) / flux_w_m2;
  const junction_k = d.radiator_temp_k + cat.thermal_loop.chip_to_radiator_dt_k;

  // ---- Geometry & stiffness ---------------------------------------------
  const wings = Math.max(1, d.solar_wings);
  const wingArea = solar_area / wings;
  const wing_length = Math.sqrt(wingArea * solar.aspect_ratio);
  const wing_mode = solar.ref_first_mode_hz * (solar.ref_wing_length_m / wing_length) ** 2;
  const radPanels = wings; // one radiator wing per solar wing, flown edge-on to the sun
  const radArea = radiator_area / radPanels; // planform area of one radiator wing
  const rad_length = Math.sqrt(radArea * rad.aspect_ratio);
  const rad_width = rad_length / rad.aspect_ratio;
  const rad_mode = solar.ref_first_mode_hz * (solar.ref_wing_length_m / rad_length) ** 2;

  // ---- Masses (kg) -------------------------------------------------------
  const m: Breakdown = {
    compute: d.gpu_count * gpu.mass_kg,
    shielding: d.gpu_count * d.shielding_kg_per_gpu,
    solar: (array_bol_kw * 1000) / solar.w_per_kg,
    radiators: radiator_area * rad.kg_per_m2,
    thermal_loop: heat_kw * cat.thermal_loop.kg_per_kw_heat,
    battery: (battery_kwh * 1000) / bat.pack_wh_per_kg,
    isl: d.isl_count * isl.mass_kg,
    propulsion: d.thruster_count * thr.mass_kg,
    propellant: 0,
    structure: 0,
  };

  // Drag and propellant depend on the total mass: iterate a few times.
  const v_m_s = orbit.velocity_km_s * 1000;
  const frontal = ph.drag.frontal_area_fraction * (solar_area + radiator_area);
  const drag_n = 0.5 * airDensity(d.altitude_km, cat) * v_m_s ** 2 * ph.drag.cd * frontal;
  let dry = 0;
  let dv_per_year = 0;
  let dv_total = 0;
  for (let it = 0; it < 6; it++) {
    const rest = m.compute + m.shielding + m.solar + m.radiators + m.thermal_loop + m.battery + m.isl + m.propulsion + m.propellant * thr.tank_fraction;
    m.structure = cat.structure.factor_on_rest * rest;
    dry = rest + m.structure;
    dv_per_year = (drag_n / (dry + m.propellant)) * ph.seconds_per_year;
    dv_total = dv_per_year * d.lifetime_years + d.extra_dv_m_s;
    m.propellant = dry * (Math.exp(dv_total / (thr.isp_s * ph.g0)) - 1);
  }
  m.propulsion += m.propellant * thr.tank_fraction; // tanks shown with the thrusters
  const mass_total = dry + m.propellant;

  // ---- Stowed volumes (litres) -------------------------------------------
  const v: Breakdown = {
    compute: d.gpu_count * gpu.stowed_l,
    shielding: (d.gpu_count * d.shielding_kg_per_gpu) / 2.7, // aluminium-equivalent
    solar: array_bol_kw / solar.kw_per_m3_stowed * 1000,
    radiators: radiator_area * rad.thickness_m * 1000,
    thermal_loop: heat_kw * cat.thermal_loop.l_per_kw_heat,
    battery: (battery_kwh * 1000) / bat.wh_per_l,
    isl: d.isl_count * isl.volume_l,
    propulsion: d.thruster_count * 50,
    propellant: m.propellant / thr.propellant_kg_per_l,
    structure: compute_kw * cat.structure.l_per_kw_compute,
  };
  const raw = Object.values(v).reduce((a, b) => a + b, 0);
  const packed = raw / cat.structure.stowed_fill_factor;

  // ---- Launch ------------------------------------------------------------
  const by_mass = Math.floor((launcher.payload_t * 1000) / mass_total);
  const by_volume = Math.floor((launcher.usable_volume_m3 * 1000) / packed);
  const per_launch = Math.min(by_mass, by_volume);

  // ---- Performance --------------------------------------------------------
  const perf = {
    gpus: d.gpu_count,
    pflops_fp8: d.gpu_count * gpu.pflops_fp8,
    pflops_fp4: d.gpu_count * gpu.pflops_fp4,
    hbm_tb: (d.gpu_count * gpu.hbm_gb) / 1000,
    isl_gbps: d.isl_count * isl.gbps,
  };

  // ---- Cost ----------------------------------------------------------------
  const eco = cat.economics;
  const c_gpus = d.gpu_count * gpu.price_usd;
  const c_solar = array_bol_kw * 1000 * solar.usd_per_w;
  const c_bus = (dry - m.compute - m.solar) * eco.bus_usd_per_kg;
  const c_launch = mass_total * launcher.usd_per_kg;
  const capex = c_gpus + c_solar + c_bus + c_launch;
  const opex = capex * eco.opex_fraction_per_year * d.lifetime_years;
  const total = capex + opex;
  const usd_per_mw_20y = compute_kw > 0 ? (total / (compute_kw / 1000)) * (20 / d.lifetime_years) : 0;

  const area_total = solar_area + radiator_area;
  const rackCount = Math.max(1, Math.ceil(d.gpu_count / gpu.gpus_per_rack));
  const rackVol = (Math.min(d.gpu_count, gpu.gpus_per_rack) * gpu.stowed_l) / 1000;
  const rackDims: [number, number, number] = [0.6, Math.max(0.2, rackVol / (0.6 * 1.068)), 1.068];

  return {
    orbit,
    radiation: { ...radiation, solar_degradation_per_year: degradation },
    power: { compute_kw, isl_kw, housekeeping_kw, load_kw, array_eol_kw, array_bol_kw, pmad_loss_kw },
    thermal: { heat_kw, flux_w_m2, radiator_area_m2: radiator_area, junction_k, junction_max_k: gpu.t_junction_max_k },
    battery: { energy_kwh: battery_kwh },
    propulsion: { drag_n, dv_per_year_m_s: dv_per_year, dv_total_m_s: dv_total, propellant_kg: m.propellant },
    mass_kg: { ...m, total: mass_total },
    volume_l: { ...v, raw, packed },
    area_m2: { solar: solar_area, radiators: radiator_area, total: area_total },
    geometry: {
      wing_length_m: wing_length, wing_width_m: wing_length / solar.aspect_ratio, wing_mode_hz: wing_mode,
      rad_panels: radPanels, rad_length_m: rad_length, rad_width_m: rad_width, rad_mode_hz: rad_mode,
      racks: rackCount, rack_dims_m: rackDims,
    },
    perf,
    launch: { per_launch_by_mass: by_mass, per_launch_by_volume: by_volume, per_launch, binding: by_mass <= by_volume ? "mass" : "volume" },
    cost_usd: { gpus: c_gpus, solar: c_solar, bus: c_bus, launch: c_launch, capex, opex, total },
    kpi: {
      kg_per_kw: compute_kw > 0 ? mass_total / compute_kw : 0,
      l_per_kw: compute_kw > 0 ? packed / compute_kw : 0,
      m2_per_kw: compute_kw > 0 ? area_total / compute_kw : 0,
      usd_per_kw: compute_kw > 0 ? total / compute_kw : 0,
      usd_per_mw_20y,
      vs_ground: usd_per_mw_20y / eco.ground_usd_per_mw_20y,
      debris_hits_lifetime: debrisFlux(d.altitude_km, cat) * (area_total / 1e6) * d.lifetime_years,
    },
  };
}

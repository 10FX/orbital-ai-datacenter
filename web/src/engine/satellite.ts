// Budgets of one satellite (or one "cell" of an assembled station).
// Every step is documented in docs/MODEL.md; the Python twin is engine/src/orbitalsim/satellite.py.
import type { Catalog, SatelliteDesign } from "./types";
import { airDensity, debrisFlux, orbitInfo, wingModeHz, type OrbitInfo } from "./orbit";
import { find } from "./catalog";
import { radiationEffects, solarDegradation, type RadiationEffects } from "./radiation";
import { evaluateReliability, type Reliability } from "./reliability";
import { absorbedBolEol } from "./thermal";

export interface Breakdown {
  compute: number; host: number; shielding: number; solar: number; radiators: number; thermal_loop: number;
  battery: number; pmad: number; isl: number; downlink: number; adcs: number; avionics: number;
  propulsion: number; propellant: number; structure: number;
}

/** What the design asked for (installed) against what the loads need (required). */
export interface Sizing { required: number; installed: number; auto: boolean }

export interface SatelliteResult {
  orbit: OrbitInfo;
  radiation: RadiationEffects & { solar_degradation_per_year: number };
  power: {
    gpu_kw: number; host_kw: number; compute_kw: number; isl_kw: number; housekeeping_kw: number; load_kw: number;
    array_eol_kw: number; array_bol_kw: number; pmad_loss_kw: number;
    /** Share of the load the array can carry at end of life (1 = enough). */
    supply_ratio: number;
  };
  thermal: {
    heat_kw: number; flux_w_m2: number; radiator_area_m2: number; radiator_temp_k: number;
    /** Junction at end of life (aged radiator coating), the value the limits check. */
    junction_k: number; junction_max_k: number;
    /** Junction on day one, with a fresh coating. */
    junction_bol_k: number;
    /** Light and Earth infrared absorbed per radiator face at end of life, W/m². */
    absorbed_w_m2: number;
  };
  reliability: Reliability;
  battery: { energy_kwh: number; required_kwh: number; /** Capacity left at end of life, share of new. */ eol_share: number };
  propulsion: { drag_n: number; dv_per_year_m_s: number; dv_total_m_s: number; propellant_kg: number };
  adcs: { torque_mn_m: number; momentum_nms: number; units: number; units_required: number };
  sizing: { solar_kw: Sizing; radiator_m2: Sizing; battery_kwh: Sizing; adcs_units: Sizing };
  parts: { host: string; pmad: string; avionics: string; downlink: string; adcs: string };
  mass_kg: Breakdown & { total: number };
  volume_l: Breakdown & { raw: number; packed: number };
  area_m2: { solar: number; radiators: number; total: number };
  geometry: {
    wing_length_m: number; wing_width_m: number; wing_mode_hz: number;
    rad_panels: number; rad_length_m: number; rad_width_m: number; rad_mode_hz: number;
    racks: number; rack_dims_m: [number, number, number];
  };
  perf: { gpus: number; gpus_installed: number; pflops_fp8: number; pflops_fp4: number; pflops_fp4_train: number; hbm_tb: number; isl_gbps: number };
  launch: { per_launch_by_mass: number; per_launch_by_volume: number; per_launch: number; binding: "mass" | "volume" };
  cost_usd: { gpus: number; host: number; solar: number; bus: number; launch: number; capex: number; opex: number; total: number };
  kpi: {
    kg_per_kw: number; l_per_kw: number; m2_per_kw: number;
    usd_per_kw: number; usd_per_mw_20y: number;
    /** Cost per MW that still computes, averaged over the life (dead GPUs do not count). */
    usd_per_useful_mw_20y: number; vs_ground: number;
    debris_hits_lifetime: number;
  };
}

/** Part ids of a design, with the defaults v1 designs relied on. */
export function partsOf(d: SatelliteDesign, cat: Catalog) {
  const gpu = find(cat.gpus, d.gpu);
  return {
    host: d.host ?? gpu.host,
    pmad: d.pmad ?? cat.pmad[0].id,
    avionics: d.avionics ?? cat.avionics[0].id,
    downlink: d.downlink ?? cat.downlinks[0].id,
    adcs: d.adcs ?? cat.adcs[0].id,
  };
}

const given = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
// Floors that keep a zero hand-set solar array or radiator from dividing by zero.
const MIN_AREA_M2 = 0.01;
const MIN_LENGTH_M = 0.01;

export function evaluateSatellite(d: SatelliteDesign, cat: Catalog): SatelliteResult {
  const gpu = find(cat.gpus, d.gpu);
  const solar = find(cat.solar, d.solar);
  const rad = find(cat.radiators, d.radiator);
  const bat = find(cat.batteries, d.battery);
  const isl = find(cat.isl_terminals, d.isl);
  const thr = find(cat.thrusters, d.thruster);
  const launcher = find(cat.launchers, d.launcher);
  const parts = partsOf(d, cat);
  const host = find(cat.hosts, parts.host);
  const pmad = find(cat.pmad, parts.pmad);
  const avio = find(cat.avionics, parts.avionics);
  const dl = find(cat.downlinks, parts.downlink);
  let cmg = find(cat.adcs, parts.adcs);
  const dlCount = Math.max(0, d.downlink_count ?? 1);
  const ph = cat.physics;
  const TL = cat.thermal_loop;
  // Powered-off spares fly with the working GPUs: they weigh and cost, but draw no power.
  const nInst = d.gpu_count * (1 + Math.max(0, d.spare_gpu_fraction ?? 0));
  // Radiators are sized for end of life, when UV and atomic oxygen have darkened the coating.
  const flux = absorbedBolEol(rad, d, cat);
  const absorbed = flux.eol;
  // Panel efficiency: fins and the fluid-to-surface drop make a panel radiate less than a plate at the loop temperature.
  const epsEmit = rad.emissivity * TL.radiator_panel_efficiency;

  const orbit = orbitInfo(d.altitude_km, d.orbit, d.inclination_deg, d.beta_worst_deg, cat);
  const radiation = radiationEffects(d, gpu, orbit.inclination_deg, cat);
  const degradation = solarDegradation(solar.degradation_per_year, d.altitude_km, orbit.inclination_deg, cat);

  // ADCS units are sized from the deployed area (below), which depends on the load: start
  // from the user's count or 4 and iterate the power / area / attitude loop a few times.
  let adcsUnits = given(d.adcs_count) ? d.adcs_count : 4;
  let adcsRequired = 4;
  let torque = 0;
  let momentum = 0;

  let gpu_kw = 0, host_kw = 0, compute_kw = 0, isl_kw = 0, housekeeping_kw = 0, load_kw = 0;
  let array_eol_kw = 0, array_bol_kw = 0, pmad_loss_kw = 0, supply_ratio = 1;
  let solar_area = 0, heat_kw = 0, flux_w_m2 = 0, radiator_area = 0, radiator_temp = d.radiator_temp_k;
  let battery_kwh = 0, battery_required = 0, battery_eol = 1, array_required_bol = 0, radiator_required = 0;

  for (let pass = 0; pass < 4; pass++) {
    // ---- Power -----------------------------------------------------------
    gpu_kw = d.gpu_count * gpu.power_kw;
    host_kw = d.gpu_count * host.kw_per_gpu;
    compute_kw = gpu_kw + host_kw;
    isl_kw = (d.isl_count * isl.power_w) / 1000;
    const pumps_kw = (compute_kw * TL.pump_w_per_kw_heat) / 1000;
    housekeeping_kw = (avio.power_w + dlCount * dl.power_w + adcsUnits * cmg.power_w) / 1000 + pumps_kw;
    load_kw = compute_kw + isl_kw + housekeeping_kw;

    // Battery: keeps a fraction of the load through the worst eclipse + a safe-mode reserve.
    const eclipse_h = orbit.eclipse_min / 60;
    const sun_h = orbit.sun_min / 60;
    const eclipse_energy_kwh = load_kw * d.eclipse_load_fraction * eclipse_h;
    const reserve_kwh = housekeeping_kw * cat.power.safe_mode_reserve_h;
    // Size the pack for its end-of-life capacity: one charge cycle per eclipse.
    const cycles = orbit.eclipse_fraction > 0 ? (d.lifetime_years * 365.25 * 1440) / orbit.period_min : 0;
    battery_eol = Math.max(0.5, 1 - ((bat.fade_per_1000_cycles ?? 0) * cycles) / 1000);
    battery_required = (eclipse_energy_kwh + reserve_kwh) / bat.depth_of_discharge / battery_eol;
    battery_kwh = given(d.battery_kwh) ? d.battery_kwh : battery_required;

    // Solar array: supply the load in sunlight and recharge what the eclipse used.
    const recharge_kw = sun_h > 0 ? eclipse_energy_kwh / (sun_h * bat.round_trip) : 0;
    const needed_eol = (load_kw + recharge_kw) / pmad.efficiency;
    const life = (1 - degradation) ** d.lifetime_years;
    array_required_bol = needed_eol / life;
    array_bol_kw = given(d.solar_kw) ? d.solar_kw : array_required_bol;
    array_eol_kw = array_bol_kw * life;
    supply_ratio = needed_eol > 0 ? array_eol_kw / needed_eol : 1;
    pmad_loss_kw = Math.min(array_eol_kw, needed_eol) * (1 - pmad.efficiency);
    solar_area = (array_bol_kw * 1000) / (ph.solar_constant_w_m2 * solar.efficiency * solar.packing);

    // ---- Heat --------------------------------------------------------------
    heat_kw = load_kw + pmad_loss_kw;
    const emitted = epsEmit * ph.stefan_boltzmann * d.radiator_temp_k ** 4;
    flux_w_m2 = rad.faces * Math.max(1, emitted - absorbed);
    radiator_required = (heat_kw * 1000) / flux_w_m2;
    if (given(d.radiator_m2)) {
      // Fixed area: the radiator runs as hot as it must to reject the heat. A zero area is
      // hand-set (undersized), not "auto": floor it so the junction limit reports it.
      radiator_area = Math.max(0, d.radiator_m2);
      const perFace = (heat_kw * 1000) / (Math.max(radiator_area, MIN_AREA_M2) * rad.faces) + absorbed;
      radiator_temp = (perFace / (epsEmit * ph.stefan_boltzmann)) ** 0.25;
      flux_w_m2 = (heat_kw * 1000) / Math.max(radiator_area, MIN_AREA_M2);
    } else {
      radiator_area = radiator_required;
      radiator_temp = d.radiator_temp_k;
    }

    // ---- Attitude control ----------------------------------------------------
    // Drag and light pressure push on the wings a little off the centre of mass, the gravity
    // gradient twists long wings; momentum builds up for a quarter orbit before it is dumped.
    const A = ph.drag;
    const span = Math.max(Math.sqrt(solar_area * solar.aspect_ratio / Math.max(1, d.solar_wings)), 1) * 2;
    const arm = cat.adcs_model.cp_cg_offset_fraction * span;
    const v = orbit.velocity_km_s * 1000;
    const dragN = 0.5 * airDensity(d.altitude_km, cat) * v ** 2 * A.cd * A.frontal_area_fraction * (solar_area + radiator_area);
    const srpN = cat.adcs_model.srp_n_m2 * solar_area;
    const r = orbit.radius_km * 1000;
    const wingMass = (array_bol_kw * 1000) / solar.w_per_kg + radiator_area * rad.kg_per_m2;
    const inertia = (wingMass * span ** 2) / 12;
    const gg = (3 * (ph.mu_km3_s2 * 1e9) / r ** 3) * inertia * Math.sin(2 * cat.adcs_model.gg_error_deg * Math.PI / 180) / 2;
    torque = (dragN + srpN) * arm + gg;
    momentum = torque * (orbit.period_min * 60) / 4 * cat.adcs_model.margin;
    const unitsFor = (u: { momentum_nms: number }) => Math.max(4, Math.ceil(momentum / u.momentum_nms) + 1);
    if (!d.adcs) {
      // No part chosen: take the lightest set of wheels or gyros that stores the momentum.
      cmg = cat.adcs.reduce((best, u) => (unitsFor(u) * u.mass_kg < unitsFor(best) * best.mass_kg ? u : best));
      parts.adcs = cmg.id;
    }
    adcsRequired = unitsFor(cmg);
    if (!given(d.adcs_count)) adcsUnits = adcsRequired;
  }
  const junction_k = radiator_temp + TL.chip_to_radiator_dt_k;
  const perFaceBol = (heat_kw * 1000) / (Math.max(radiator_area, MIN_AREA_M2) * rad.faces) + flux.bol;
  const junction_bol_k = Math.min(junction_k, (perFaceBol / (epsEmit * ph.stefan_boltzmann)) ** 0.25 + TL.chip_to_radiator_dt_k);

  // ---- Geometry & stiffness ---------------------------------------------
  const wings = Math.max(1, d.solar_wings);
  const wingArea = solar_area / wings;
  const wing_length = Math.sqrt(wingArea * solar.aspect_ratio);
  const wing_mode = wingModeHz(solar, Math.max(wing_length, MIN_LENGTH_M));
  const radPanels = wings; // one radiator wing per solar wing, flown edge-on to the sun
  const radArea = radiator_area / radPanels; // planform area of one radiator wing
  const rad_length = Math.sqrt(radArea * rad.aspect_ratio);
  const rad_width = rad_length / rad.aspect_ratio;
  const rad_mode = wingModeHz(solar, Math.max(rad_length, MIN_LENGTH_M));

  // ---- Masses (kg) -------------------------------------------------------
  const m: Breakdown = {
    compute: nInst * gpu.mass_kg,
    host: nInst * host.kg_per_gpu,
    shielding: nInst * d.shielding_kg_per_gpu,
    solar: (array_bol_kw * 1000) / solar.w_per_kg,
    radiators: radiator_area * rad.kg_per_m2,
    thermal_loop: heat_kw * TL.kg_per_kw_heat,
    battery: (battery_kwh * 1000) / bat.pack_wh_per_kg,
    pmad: array_eol_kw * pmad.kg_per_kw,
    isl: d.isl_count * isl.mass_kg,
    downlink: dlCount * dl.mass_kg,
    adcs: adcsUnits * cmg.mass_kg,
    avionics: avio.mass_kg,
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
    const rest = m.compute + m.host + m.shielding + m.solar + m.radiators + m.thermal_loop + m.battery + m.pmad
      + m.isl + m.downlink + m.adcs + m.avionics + m.propulsion + m.propellant * thr.tank_fraction;
    m.structure = cat.structure.factor_on_rest * rest;
    dry = rest + m.structure;
    dv_per_year = (drag_n / (dry + m.propellant)) * ph.seconds_per_year;
    dv_total = dv_per_year * d.lifetime_years + d.extra_dv_m_s;
    m.propellant = dry * (Math.exp(dv_total / (thr.isp_s * ph.g0)) - 1);
  }
  m.propulsion += m.propellant * thr.tank_fraction; // tanks shown with the thrusters
  const mass_total = dry + m.propellant;

  // ---- Wear over the life (GPU deaths, solder fatigue, atomic oxygen) -----
  const heatCapacity = cat.mission.heat_capacity_j_kg_k * (m.radiators + m.thermal_loop + cat.mission.compute_thermal_share * (m.compute + m.host));
  const reliability = evaluateReliability(d, gpu, orbit, radiation.dose_rad_per_yr,
    { heat_kw, compute_kw, radiator_area_m2: radiator_area, absorbed_w_m2: absorbed, junction_k, heat_capacity_j_k: heatCapacity }, rad.faces, epsEmit, cat);

  // ---- Stowed volumes (litres) -------------------------------------------
  const v: Breakdown = {
    compute: nInst * gpu.stowed_l,
    host: nInst * host.l_per_gpu,
    shielding: (nInst * d.shielding_kg_per_gpu) / 2.7, // aluminium-equivalent
    solar: array_bol_kw / solar.kw_per_m3_stowed * 1000,
    radiators: radiator_area * rad.thickness_m * 1000,
    thermal_loop: heat_kw * TL.l_per_kw_heat,
    battery: (battery_kwh * 1000) / bat.wh_per_l,
    pmad: array_eol_kw * pmad.l_per_kw,
    isl: d.isl_count * isl.volume_l,
    downlink: dlCount * dl.volume_l,
    adcs: adcsUnits * cmg.volume_l,
    avionics: avio.volume_l,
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
    gpus_installed: nInst,
    pflops_fp8: d.gpu_count * gpu.pflops_fp8,
    pflops_fp4: d.gpu_count * gpu.pflops_fp4,
    pflops_fp4_train: d.gpu_count * gpu.pflops_fp4_train,
    hbm_tb: (d.gpu_count * gpu.hbm_gb) / 1000,
    isl_gbps: d.isl_count * isl.gbps,
  };

  // ---- Cost ----------------------------------------------------------------
  const eco = cat.economics;
  const c_gpus = nInst * gpu.price_usd;
  const c_host = nInst * host.usd_per_gpu;
  const c_solar = array_bol_kw * 1000 * solar.usd_per_w;
  // Bus: priced parts at their own price, the rest (structure, radiators, battery, tanks…) per kg.
  const priced = avio.price_usd + dlCount * dl.price_usd + adcsUnits * cmg.price_usd
    + array_eol_kw * pmad.usd_per_kw + heat_kw * TL.usd_per_kw_heat;
  const c_bus = priced + (dry - m.compute - m.host - m.solar - m.avionics - m.downlink - m.adcs - m.pmad - m.thermal_loop) * eco.bus_usd_per_kg;
  const c_launch = mass_total * launcher.usd_per_kg;
  const capex = c_gpus + c_host + c_solar + c_bus + c_launch;
  const opex = capex * eco.opex_fraction_per_year * d.lifetime_years;
  const total = capex + opex;
  // Amortised over the physical life, but never beyond the GPUs' economic life (obsolescence).
  const amortYears = Math.min(d.lifetime_years, eco.economic_life_years ?? d.lifetime_years);
  const usd_per_mw_20y = compute_kw > 0 ? (total / (compute_kw / 1000)) * (20 / amortYears) : 0;
  const usd_per_useful_mw_20y = usd_per_mw_20y / Math.max(1e-9, reliability.capacity_mean);

  const area_total = solar_area + radiator_area;
  const rackCount = Math.max(1, Math.ceil(nInst / gpu.gpus_per_rack));
  const rackVol = (Math.min(nInst, gpu.gpus_per_rack) * gpu.stowed_l) / 1000;
  const rackDims: [number, number, number] = [0.6, Math.max(0.2, rackVol / (0.6 * 1.068)), 1.068];

  return {
    orbit,
    radiation: { ...radiation, solar_degradation_per_year: degradation },
    power: { gpu_kw, host_kw, compute_kw, isl_kw, housekeeping_kw, load_kw, array_eol_kw, array_bol_kw, pmad_loss_kw, supply_ratio },
    thermal: { heat_kw, flux_w_m2, radiator_area_m2: radiator_area, radiator_temp_k: radiator_temp, junction_k, junction_max_k: gpu.t_junction_max_k, junction_bol_k, absorbed_w_m2: absorbed },
    reliability,
    battery: { energy_kwh: battery_kwh, required_kwh: battery_required, eol_share: battery_eol },
    adcs: { torque_mn_m: torque * 1000, momentum_nms: momentum, units: adcsUnits, units_required: adcsRequired },
    sizing: {
      solar_kw: { required: array_required_bol, installed: array_bol_kw, auto: !given(d.solar_kw) },
      radiator_m2: { required: radiator_required, installed: radiator_area, auto: !given(d.radiator_m2) },
      battery_kwh: { required: battery_required, installed: battery_kwh, auto: !given(d.battery_kwh) },
      adcs_units: { required: adcsRequired, installed: adcsUnits, auto: !given(d.adcs_count) },
    },
    parts,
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
    cost_usd: { gpus: c_gpus, host: c_host, solar: c_solar, bus: c_bus, launch: c_launch, capex, opex, total },
    kpi: {
      kg_per_kw: compute_kw > 0 ? mass_total / compute_kw : 0,
      l_per_kw: compute_kw > 0 ? packed / compute_kw : 0,
      m2_per_kw: compute_kw > 0 ? area_total / compute_kw : 0,
      usd_per_kw: compute_kw > 0 ? total / compute_kw : 0,
      usd_per_mw_20y,
      usd_per_useful_mw_20y,
      vs_ground: usd_per_useful_mw_20y / eco.ground_usd_per_mw_20y,
      debris_hits_lifetime: debrisFlux(d.altitude_km, cat) * (area_total / 1e6) * d.lifetime_years,
    },
  };
}

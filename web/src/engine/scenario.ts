// Scenario = one satellite design, grouped into nodes (a lone satellite or an
// assembled station of N cells), flown as a fleet, running a workload.
// Produces budgets and the list of physical limits sorted by how close they are.
import { stationModeHz, stationTruss } from "./station";
import type { Catalog, Gpu, Limit, Model, Scenario } from "./types";
import { requiredTerminals, terminalCount } from "./optical";
import { evaluateSatellite, type SatelliteResult } from "./satellite";
import { debrisLossesPerYear, lethalDebrisCm, neighbourDistanceKm } from "./orbit";
import { find } from "./catalog";
import { restartWaste, type RestartWaste } from "./radiation";
import { meanCapacity } from "./reliability";
import { closeness, constraintRule } from "./rules";

export interface ScenarioResult {
  sat: SatelliteResult;
  node: {
    type: "satellite" | "station"; cells: number; gpus: number; power_kw: number;
    mass_kg: number; area_m2: number; span_m: number; isl_gbps: number; launches: number;
  };
  fleet: {
    nodes: number; gpus: number; power_mw: number; mass_t: number; launches: number;
    launch_years: number; neighbour_km: number; pflops_fp8: number; pflops_fp4: number;
  };
  workload: {
    id: string; name: string; kind: "training"; min_gpus_per_replica: number; fits_in_node: boolean;
    required_gbps_per_node: number; provided_gbps_per_node: number; efficiency: number;
    /** MFU multiplier for the size of the synchronous group. */
    mfu_scale: number;
    /** Training FLOPs of the model (6 x active parameters x tokens). */
    flops: number;
    /** Seconds per training step of one synchronous group (0 when nothing is exchanged). */
    step_s: number;
    /** Gbit each node sends per gradient sync, and seconds between syncs. */
    sync_gbit: number; sync_interval_s: number;
    /** Dense training throughput of one GPU for this model's FP8/FP4 mix, PFLOPS. */
    pflops_per_gpu: number;
    /** Share of the GPU slots filled, on average over the training run (dead GPUs without spares). */
    gpu_capacity: number;
    train_days: number | null; feasible: boolean; note: string;
  };
  radiation: RestartWaste & { domain_gpus: number };
  cost_usd: {
    capex: number;
    /** Robots, replacement GPUs and their launches over the life (serviced designs only). */
    maintenance: number;
    total: number; per_mw_20y: number;
    /** Per MW that still computes, averaged over the life: the honest figure. */
    per_useful_mw_20y: number; vs_ground: number;
  };
  maintenance: { robots_per_node: number; gpus_replaced_per_node_yr: number };
  limits: Limit[];
  first: Limit | null;
}

// Kind and blocking modes come from the catalogue rules (classify, at the end of evaluateScenario).
function lim(
  id: string, label: string, group: Limit["group"], value: number, limit: number, unit: string,
  scales: boolean, detail: string, approx = true, inverse = false,
): Limit {
  const ratio = inverse ? (value > 0 ? limit / value : Infinity) : limit > 0 ? value / limit : Infinity;
  return { id, label, group, value, limit, unit, ratio, scales, detail, approx, soft: false, kind: "physics", blocks: [], cap: false };
}

/** Each limit gets its kind and the verdict modes where it blocks (catalog.rules); soft = not blocking by default. */
function classify(limits: Limit[], cat: Catalog): Limit[] {
  for (const l of limits) {
    const r = constraintRule(cat, l.id);
    l.kind = r.kind;
    l.blocks = r.blocks;
    l.soft = !r.blocks.includes("beyond_heritage");
    l.cap = r.cap;
  }
  return limits;
}

/** Training FLOPs: 6 x active parameters x tokens. */
export function trainingFlops(wl: Model): number {
  return 6 * wl.params_t * 1e12 * wl.active_fraction * wl.tokens_t * 1e12;
}

/** Dense training PFLOPS of one GPU for a model that runs `fp4_fraction` of its FLOPs in FP4. */
export function trainPflopsPerGpu(gpu: Gpu, wl: Model): number {
  const f = Math.max(0, Math.min(1, wl.fp4_fraction ?? 0));
  return 1 / ((1 - f) / gpu.pflops_fp8 + f / gpu.pflops_fp4_train);
}

/** Seconds per training step of a group of `gpus` that processes one batch (6 x active params x tokens). */
export function stepSeconds(wl: Model, gpus: number, pfPerGpu: number, cat: Catalog): number {
  const tokens = cat.networking.batch_tokens_m * 1e6;
  return (6 * wl.params_t * 1e12 * wl.active_fraction * tokens) / (Math.max(1, gpus) * pfPerGpu * 1e15 * wl.mfu);
}

/** Hidden width d of the model, from its active parameters: N_active ~ coeff x d^3 (12 L d^2, L ~ d / 128). */
export function hiddenWidth(wl: Model, cat: Catalog): number {
  return Math.cbrt((wl.params_t * 1e12 * wl.active_fraction) / cat.networking.pipeline.d_model_coeff);
}

export interface PipelinePlan {
  feasible: boolean; k: number; groups: number; required: number; eff: number; step_s: number;
  sync_gbit: number; interval_s: number; domain: number; compressed: boolean;
}

/** Model split in pipeline stages across k nodes, replicas synced with SparseLoCo (MODEL.md §31).
 * Each node sends the activations of every token forward and their gradients backward (16-bit, hidden
 * width d) at each step; if the lasers cannot carry them, the activations are projected to 1/8 of their
 * width (Heterogeneous SparseLoCo), which costs ~20 % more tokens for the same loss. */
export function pipelinePlan(wl: Model, nodeGpus: number, nodes: number, minGpus: number, provided: number, pfStep: number, cat: Catalog): PipelinePlan {
  const net = cat.networking;
  const P = net.pipeline;
  const k = Math.max(1, Math.ceil(minGpus / Math.max(1, nodeGpus)));
  const groups = Math.floor(nodes / k);
  if (groups < 1) return { feasible: false, k, groups: 0, required: 0, eff: 1, step_s: 0, sync_gbit: 0, interval_s: 0, domain: nodeGpus * nodes, compressed: false };
  const stepS = stepSeconds(wl, k * nodeGpus, pfStep, cat);
  let actGbit = (2 * net.batch_tokens_m * 1e6 * hiddenWidth(wl, cat) * P.act_bits) / 1e9;
  const shardGbit = ((groups - 1) * ((wl.params_t * 1e12) / k) * net.sparseloco_bits_per_param) / 1e9;
  const shard = shardGbit / (net.diloco_sync_steps * stepS);
  const windowS = stepS * P.comm_window;
  let required = actGbit / windowS + shard;
  const compressed = provided < required;
  if (compressed) {
    actGbit *= P.compression_keep;
    required = actGbit / windowS + shard;
  }
  const m = Math.max(P.microbatches, 4 * k); // at least 4 microbatches per stage
  let eff = m / (m + k - 1); // pipeline bubble
  eff *= (groups * k) / nodes; // nodes left over cannot form a replica
  if (groups > 1) eff *= net.diloco_efficiency * dilocoReplicaFactor(groups, cat);
  if (compressed) eff *= P.compressed_efficiency;
  return {
    feasible: true, k, groups, required, eff, step_s: stepS,
    sync_gbit: actGbit + shardGbit / net.diloco_sync_steps, interval_s: stepS, domain: k * nodeGpus, compressed,
  };
}

/** Compute-efficiency factor of DiLoCo with M replicas: 1 / (1 + k log2(M)^2). */
export function dilocoReplicaFactor(replicas: number, cat: Catalog): number {
  const k = cat.networking.diloco_replica_penalty ?? 0;
  return 1 / (1 + k * Math.log2(Math.max(1, replicas)) ** 2);
}

export function satelliteLimits(sat: SatelliteResult, sc: Scenario, cat: Catalog): Limit[] {
  const L = cat.limits;
  const launcher = find(cat.launchers, sc.satellite.launcher);
  // Parts the user sized by hand are checked against what the loads need.
  const z = sat.sizing;
  const checked: Limit[] = [];
  if (!z.solar_kw.auto) checked.push(
    lim("power_supply", "Solar array supply (end of life)", "power", 1, sat.power.supply_ratio, "×", false,
      `The installed array gives ${(sat.power.supply_ratio * 100).toFixed(0)} % of what the loads and the battery recharge need at end of life.`, true, false));
  if (!z.battery_kwh.auto) checked.push(
    lim("battery_energy", "Battery energy", "power", sat.sizing.battery_kwh.required, sat.sizing.battery_kwh.installed, "kWh", false,
      "Energy to ride through the worst eclipse at the chosen load, plus a safe-mode reserve, at the allowed depth of discharge.", true));
  if (!z.adcs_units.auto) checked.push(
    lim("adcs_momentum", "Attitude control momentum", "structure", sat.adcs.momentum_nms, sat.adcs.units > 1 ? (sat.adcs.units - 1) * find(cat.adcs, sat.parts.adcs).momentum_nms : 0, "N·m·s", true,
      `Drag, light pressure and gravity gradient twist the satellite by ~${sat.adcs.torque_mn_m.toFixed(1)} mN·m; the wheels must soak it up for a quarter orbit (one unit kept spare).`, true));
  // Body-mounted radiators sit on the bus walls: their area cannot exceed what the bus offers.
  const rad = find(cat.radiators, sc.satellite.radiator);
  if (rad.body_area_factor) {
    const v = sat.volume_l;
    const busM3 = Math.max(0, v.raw - v.solar - v.radiators) / cat.structure.stowed_fill_factor / 1000;
    const wall = rad.body_area_factor * busM3 ** (2 / 3);
    checked.push(lim("body_radiator_area", "Body-mounted radiator area", "thermal", sat.area_m2.radiators, wall, "m²", true,
      `One-sided panels on the bus walls: ${busM3.toFixed(1)} m³ of hardware offers ~${wall.toFixed(0)} m² of side walls. Beyond that, the radiators must be deployed.`));
  }
  return [...checked,
    lim("launch_mass", `Launcher mass (${launcher.name})`, "launch", sat.mass_kg.total / 1000, launcher.payload_t, "t", true,
      "Satellite mass against what the launcher puts in low orbit. At ~40 kg/kW this is usually the first wall.", false),
    lim("launch_volume", `Fairing volume (${launcher.name})`, "launch", sat.volume_l.packed / 1000, launcher.usable_volume_m3, "m³", true,
      "Stowed volume (with ~50 % fill factor) against usable fairing volume."),
    lim("solar_wing_stiffness", "Solar wing stiffness", "structure", sat.geometry.wing_mode_hz, L.min_first_mode_hz, "Hz", true,
      `First bending mode of each ${sat.geometry.wing_length_m.toFixed(0)} m wing (scales about as 1/L, fitted on ROSA and the ISS wings) against the minimum the attitude control can live with. Add wings to push it back.`, true, true),
    lim("radiator_stiffness", "Radiator wing stiffness", "structure", sat.geometry.rad_mode_hz, L.min_first_mode_hz, "Hz", true,
      "Same law for the deployable radiators.", true, true),
    lim("solar_wing_count", "Solar wings per satellite", "structure", sc.satellite.solar_wings, L.max_solar_wings ?? Infinity, "wings", false,
      `${sc.satellite.solar_wings} wings on this satellite (on each module, when it is assembled in orbit). The ISS, the most winged spacecraft, flies ${L.max_solar_wings ?? 8}: more would crowd the masts and shade each other. An assembled satellite has no cap on its total, each module brings its own.`, false),
    lim("deployed_area", "Deployed area vs. heritage", "structure", sat.area_m2.total, L.max_deployed_area_heritage_m2, "m²", true,
      "Largest area ever deployed in orbit is the ISS (~3,000 m² of arrays). Beyond it, nothing has been designed or flown."),
    lim("junction_temp", "GPU junction temperature", "thermal", sat.thermal.junction_k - 273.15, sat.thermal.junction_max_k - 273.15, "°C", false,
      `Radiator temperature + cold plate and loop drop, at end of life (the coating has darkened: ${sat.thermal.absorbed_w_m2.toFixed(0)} W/m² absorbed per face). Hotter radiators are smaller (T⁴) but the chips cook and die faster (×2 every ~10 °C).`),
    lim("propellant", "Propellant fraction", "orbit", sat.propulsion.propellant_kg / sat.mass_kg.total, L.max_propellant_fraction, "", false,
      `Drag makeup over the lifetime (${sat.propulsion.dv_total_m_s.toFixed(0)} m/s). Low orbits burn fuel fast.`),
    lim("debris_sat", "Debris impacts (≥1 cm) over lifetime", "orbit", sat.kpi.debris_hits_lifetime, L.max_expected_debris_hits_lifetime, "hits", true,
      "Expected impacts by objects too small to track and avoid, on the whole deployed area."),
    lim("tid_lifetime", "Total ionising dose over lifetime (x2 margin)", "radiation", sat.radiation.design_krad, sat.radiation.tid_tolerance_krad, "krad", false,
      `Trapped-belt dose behind ${sat.radiation.shield_mm.toFixed(1)} mm of aluminium, x2 design margin, against the dose where commercial HBM starts to fail (~2 krad). More shielding or a lower orbit.`),
    ...wearLimits(sat, sc, cat),
  ];
}

/** Limits on what wears out over the life: dead GPUs, latch-up, solder fatigue, atomic oxygen, obsolescence. */
export function wearLimits(sat: SatelliteResult, sc: Scenario, cat: Catalog): Limit[] {
  const L = cat.limits;
  const rel = sat.reliability;
  const d = sc.satellite;
  const pct = (x: number) => (x * 100).toFixed(x < 0.1 ? 1 : 0);
  const out: Limit[] = [
    lim("eol_capacity", "GPUs still working at end of life", "wear", rel.capacity_eol, L.min_eol_capacity, "", false,
      `GPUs die at ~${pct(rel.gpu_failures_per_yr)} %/yr on day one and ~${pct(rel.gpu_failures_per_yr_eol)} %/yr at the end (junction ${(sat.thermal.junction_k - 273.15).toFixed(0)} °C, dose, latch-up)${rel.repairable ? ", robots swap them at each resupply" : ", nobody replaces them"}${rel.spare_fraction > 0 ? `, ${pct(rel.spare_fraction)} % cold spares on board` : ""}. ${pct(rel.capacity_eol)} % of the slots still compute after ${d.lifetime_years} years.`, true, true),
    lim("latchup", "Heavy-ion latch-up losses", "wear", rel.latchup_per_gpu_yr * 100, L.max_latchup_per_gpu_year * 100, "%/yr", false,
      `Galactic heavy ions can short a chip (latch-up) and burn it unless the power is cut within a millisecond. ${d.latchup_protection === false ? "No current-limit cutoff" : "A current-limit cutoff saves most of them"}; polar orbits see more ions.`),
    lim("ao_erosion", "Atomic oxygen erosion of the array films", "wear", rel.ao_erosion_um, rel.ao_allowed_um, "µm", false,
      `Atomic oxygen hits the films at 7.7 km/s (${rel.ao_fluence_cm2_yr.toExponential(1)} atoms/cm² a year here). Protected films still lose ~${rel.ao_erosion_um.toFixed(1)} µm over the life.`),
  ];
  if (rel.cycles_per_yr > 0) out.push(
    lim("thermal_cycling", "Solder fatigue (eclipse power cycles)", "wear", rel.cycling_damage, L.max_cycling_damage, "", false,
      `${Math.round(rel.cycles_per_yr)} eclipses a year swing the junction by ~${rel.cycle_dt_k.toFixed(0)} K; the solder joints survive ~${Math.round(rel.cycles_allowed)} such cycles (Coffin-Manson).`));
  const econ = cat.economics.economic_life_years;
  if (econ && d.lifetime_years > econ) out.push(
    lim("obsolescence", "Physical life vs. economic life", "economics", d.lifetime_years, econ, "years", false,
      `Newer GPUs do 2-3× more per watt every few years: past ~${econ} years the hardware is obsolete, so the cost is not spread over more years than that.`));
  return out;
}

export function evaluateScenario(sc: Scenario, cat: Catalog): ScenarioResult {
  const sat = evaluateSatellite(sc.satellite, cat);
  const wl = find(cat.models, sc.workload);
  const gpu = find(cat.gpus, sc.satellite.gpu);
  const isl = find(cat.isl_terminals, sc.satellite.isl);
  const launcher = find(cat.launchers, sc.satellite.launcher);
  const net = cat.networking;
  const SL = cat.limits.station;
  const st = stationTruss(cat);

  // ---- Node --------------------------------------------------------------
  const isStation = sc.node.type === "station";
  const cells = isStation ? Math.max(1, sc.node.cells) : 1;
  const overhead = isStation ? 1 + SL.structure_overhead : 1;
  const nodeMass = sat.mass_kg.total * cells * overhead;
  const nodeArea = sat.area_m2.total * cells;
  const span = isStation ? Math.sqrt(nodeArea) : Math.max(sat.geometry.wing_length_m * 2, sat.geometry.rad_length_m * 2);
  const perLaunch = Math.max(0, sat.launch.per_launch);
  const nodeLaunches = perLaunch > 0 ? Math.ceil((cells * overhead) / perLaunch) : Infinity;
  const node = {
    type: sc.node.type, cells, gpus: sat.perf.gpus * cells, power_kw: sat.power.compute_kw * cells,
    mass_kg: nodeMass, area_m2: nodeArea, span_m: span, isl_gbps: sat.perf.isl_gbps * cells, launches: nodeLaunches,
  };

  // ---- Fleet ---------------------------------------------------------------
  const nodes = Math.max(1, sc.fleet.planes * sc.fleet.per_plane);
  const launches = isStation ? nodeLaunches * nodes : perLaunch > 0 ? Math.ceil(nodes / perLaunch) : Infinity;
  const fleet = {
    nodes, gpus: node.gpus * nodes, power_mw: (node.power_kw * nodes) / 1000, mass_t: (nodeMass * nodes) / 1000,
    launches, launch_years: launches / launcher.launches_per_year, neighbour_km: neighbourDistanceKm(sc, cat),
    pflops_fp8: sat.perf.pflops_fp8 * cells * nodes, pflops_fp4: sat.perf.pflops_fp4 * cells * nodes,
  };

  // ---- Model to train ------------------------------------------------------
  const minGpus = Math.ceil((wl.params_t * 1e12 * wl.bytes_per_param) / (gpu.hbm_gb * 1e9));
  const fits = node.gpus >= minGpus;
  let required = 0;
  let effFactor = 1;
  let note = "";
  // Gradient exchange from first principles: bits moved per sync, and how often.
  const pfStep = trainPflopsPerGpu(gpu, wl);
  const ring = (n: number) => (2 * (n - 1)) / Math.max(1, n);
  let stepS = 0;
  let syncGbit = 0;
  let syncIntervalS = 0;
  let feasible = true;
  // Laser terminals fail too: the link must still carry the traffic at end of life.
  const provided = node.isl_gbps * sat.reliability.isl_alive_eol;
  let domain = fleet.gpus;
  if (nodes === 1) {
    required = 0;
    note = fits ? "Single node: training stays inside the node." : "The model does not fit in this node and there is no other node to share it with.";
    feasible = fits;
  } else if (fits && sc.strategy === "diloco") {
    // Outer gradients of every parameter, 4-bit, once every H inner steps, streamed over the interval.
    stepS = stepSeconds(wl, node.gpus, pfStep, cat);
    syncGbit = (ring(nodes) * wl.params_t * 1e12 * net.diloco_bits) / 1e9;
    syncIntervalS = net.diloco_sync_steps * stepS;
    required = syncGbit / syncIntervalS;
    effFactor = net.diloco_efficiency * dilocoReplicaFactor(nodes, cat);
    domain = node.gpus;
    note = "Each node holds a full replica; DiLoCo sends 4-bit outer gradients once every H inner steps.";
  } else if (fits && (sc.strategy === "sparseloco" || sc.strategy === "pipeline")) {
    // SparseLoCo: top-k 3 % of the outer gradients, 2-bit values plus indices, gathered from every other replica.
    stepS = stepSeconds(wl, node.gpus, pfStep, cat);
    syncGbit = ((nodes - 1) * wl.params_t * 1e12 * net.sparseloco_bits_per_param) / 1e9;
    syncIntervalS = net.diloco_sync_steps * stepS;
    required = syncGbit / syncIntervalS;
    effFactor = net.diloco_efficiency * dilocoReplicaFactor(nodes, cat);
    domain = node.gpus;
    note = "Each node holds a full replica; SparseLoCo sends 3 % of the outer gradients (2-bit) once every H inner steps.";
  } else if (fits) {
    // Data parallel: every step, all gradients in a ring all-reduce, within a window of the step.
    stepS = stepSeconds(wl, fleet.gpus, pfStep, cat);
    syncGbit = (ring(nodes) * wl.params_t * 1e12 * net.grad_bits) / 1e9;
    syncIntervalS = stepS;
    required = syncGbit / (stepS * net.dp_comm_window);
    note = "Synchronous data-parallel training across nodes: every GPU exchanges gradients every step.";
  } else if (sc.strategy === "pipeline") {
    const pp = pipelinePlan(wl, node.gpus, nodes, minGpus, provided, pfStep, cat);
    feasible = pp.feasible;
    required = pp.required;
    effFactor = pp.eff;
    domain = pp.domain;
    stepS = pp.step_s;
    syncGbit = pp.sync_gbit;
    syncIntervalS = pp.interval_s;
    note = feasible
      ? `The model is split in pipeline stages over ${pp.k} nodes (${pp.groups} replicas synced with SparseLoCo); ` +
        (pp.compressed ? "activations projected to 1/8 of their width." : "activations sent uncompressed.")
      : `The model needs ${pp.k} nodes per pipeline and the fleet has fewer.`;
  } else {
    required = net.sync_gbps_per_gpu * node.gpus;
    note = "The model does not fit in one node: it must be split across nodes, which needs datacenter-class bandwidth between them.";
    feasible = fleet.gpus >= minGpus;
  }
  const bwFactor = required > 0 ? Math.min(1, provided / required) : 1;
  // Failure domain hit by one radiation-induced crash: the synchronous group that must roll back.
  if (nodes === 1) domain = node.gpus;
  const rw = restartWaste(domain, sat.radiation, cat, "training");
  // An array that cannot carry the load throttles the GPUs.
  const powerFactor = Math.min(1, sat.power.supply_ratio);
  // MFU falls a few % per doubling of the synchronous group (more parallelism, longer collectives); the models' MFU is read at ref_gpus.
  const ms = net.mfu_scale;
  const scaleFactor = Math.min(ms.max, Math.max(ms.min, 1 - ms.per_doubling * Math.log2(Math.max(1, domain) / ms.ref_gpus)));
  const efficiency = feasible ? wl.mfu * scaleFactor * effFactor * bwFactor * rw.goodput * powerFactor : 0;
  const avail = cat.economics.availability;
  const flops = trainingFlops(wl);
  const pfPerGpu = trainPflopsPerGpu(gpu, wl);
  const rate = fleet.gpus * pfPerGpu * 1e15 * efficiency * avail;
  const days0 = rate > 0 ? flops / rate / 86400 : null;
  // GPUs die during the run: average the slots still filled over its length (two passes; a run
  // longer than the life is capped at the life).
  let gpuCapacity = 1;
  if (days0 !== null) for (let k = 0; k < 2; k++) gpuCapacity = meanCapacity(sat.reliability, Math.min(sc.satellite.lifetime_years, days0 / gpuCapacity / 365.25));
  const trainDays = days0 !== null ? days0 / gpuCapacity : null;

  // ---- Cost ------------------------------------------------------------------
  const capex = sat.cost_usd.capex * cells * overhead * nodes;
  const rel = sat.reliability;
  const life = sc.satellite.lifetime_years;
  let maintenance = 0;
  let robots = 0;
  let replacedPerYr = 0;
  if (rel.repairable) {
    // Robots on each node swap failed GPUs; replacements and new robots ride up with the resupplies.
    const M = cat.reliability.maintenance;
    const host = find(cat.hosts, sat.parts.host);
    robots = Math.max(M.min_robots, Math.ceil((M.robots_per_mw * node.power_kw) / 1000));
    const r = rel.rates;
    const meanHot = r.base * r.af * (1 + (r.dose_krad_yr * life) / (2 * r.tolerance_krad)) + r.sel;
    replacedPerYr = node.gpus * meanHot;
    const robotUnit = M.robot_usd + M.robot_mass_kg * launcher.usd_per_kg;
    const gpuUnit = gpu.price_usd + host.usd_per_gpu + (gpu.mass_kg + host.kg_per_gpu) * (1 + M.packaging_mass_fraction) * launcher.usd_per_kg;
    maintenance = (robots * robotUnit * (1 + M.robot_failures_per_year * life) + replacedPerYr * life * gpuUnit) * nodes;
  }
  // Funded renewals buy and launch the whole fleet again at each end of life.
  const renewals = Math.max(0, sc.renewals ?? 0);
  const total = (sat.cost_usd.total * cells * overhead * nodes + maintenance) * (1 + renewals);
  const amortYears = Math.min(life, cat.economics.economic_life_years ?? life) * (1 + renewals);
  const per_mw_20y = fleet.power_mw > 0 ? (total / fleet.power_mw) * (20 / amortYears) : 0;
  const per_useful_mw_20y = per_mw_20y / Math.max(1e-9, rel.capacity_mean);

  // ---- Limits -------------------------------------------------------------
  const limits: Limit[] = satelliteLimits(sat, sc, cat);
  if (isStation) {
    limits.push(
      lim("station_span", "Station span (truss bending mode)", "assembly", span, st.max_span_m, "m", true,
        `Docked cells on parallel ${st.id} trusses, each cantilevered from the middle. At this span the first bending mode is ${(stationModeHz(cat, span) * 1000).toFixed(1)} mHz; under ${(st.floor_hz * 1000).toFixed(0)} mHz, attitude control and docking shocks excite the whole structure.`),
      lim("station_mass", "Assembly experience (ISS mass)", "assembly", nodeMass / 1000, SL.iss_mass_t, "t", true,
        "Mass assembled in orbit compared with the ISS (~420 t in 42 flights over 13 years). Beyond 1× is new territory."),
      lim("station_debris", "Modules lost to debris per year", "orbit", debrisLossesPerYear(sc.satellite.altitude_km, nodeArea, sat.mass_kg.total, cat), SL.max_modules_lost_per_year, "modules/yr", true,
        `Untracked debris above ~${lethalDebrisCm(sat.mass_kg.total, cat).toFixed(0)} cm carries more than 40 J per gram of a ${(sat.mass_kg.total / 1000).toFixed(1)} t cell and destroys it; smaller hits cost an inspection. Compared with about one replacement flight a year.`),
    );
  }
  {
    limits.push(lim("radiation_restarts", "Radiation restarts (marginal compute)", "radiation", rw.marginal, 1, "", true,
      `Proton hits crash a GPU or its host ~${rw.interrupts_per_day.toFixed(rw.interrupts_per_day < 10 ? 1 : 0)} times a day in this ${Math.round(domain)}-GPU synchronous group; each crash rolls the whole group back to its last checkpoint (${(rw.waste * 100).toFixed(0)} % of the time lost). Above 1, adding GPUs to the group lowers its useful compute.`));
  }
  if (nodes > 1 || !fits) {
    if (required > 0) {
      limits.push(lim("isl_bandwidth", "Laser link bandwidth per node", "network", required / 1000, provided / 1000, "Tbit/s", true,
        `${note} Provided by ${sc.satellite.isl_count * cells} × ${isl.name}.`, true));
    }
  }
  if (nodes > 1) {
    limits.push(lim("isl_terminals", "Simultaneous optical links per node", "network",
      requiredTerminals(sc.fleet), terminalCount(sc), "", false,
      "Each neighbour needs one terminal at both ends. In a ring, nodes link to the previous and next satellites and the two adjacent planes.", false));
    limits.push(lim("isl_range", "Laser link range to neighbour", "network", fleet.neighbour_km, isl.range_km, "km", false,
      `Nearest node is ${fleet.neighbour_km.toFixed(fleet.neighbour_km < 10 ? 2 : 0)} km away; ${isl.name} reaches ~${isl.range_km} km.`));
    const spans = cat.limits.min_cluster_spacing_spans;
    if (sc.fleet.layout === "cluster" && spans) {
      limits.push(lim("cluster_spacing", "Formation spacing vs. node size", "orbit", (spans * span) / 1000, sc.fleet.cluster_spacing_km, "km", true,
        `Nodes flying in formation must stay ~${spans} spans apart (span ${span.toFixed(0)} m).`));
    }
  }
  if (!fits && nodes === 1) {
    limits.push(lim("model_fit", `Model fits in one node (${wl.name})`, "workload", minGpus, node.gpus, "GPUs", false,
      `${wl.params_t}T parameters × ${wl.bytes_per_param} bytes need ${minGpus} GPUs of ${gpu.hbm_gb} GB HBM.`, false));
  }
  // The run needs the whole fleet: it starts when the last node is up, and the first node launched retires first.
  const windowYears = Math.max(0, life * (1 + renewals) - fleet.launch_years);
  if (trainDays !== null) {
    limits.push(lim("training_window", "Training within the fleet's life", "workload", trainDays, windowYears * 365.25, "days", false,
      `The run needs every node: it can start once the last one is launched (${fleet.launch_years.toFixed(fleet.launch_years < 1 ? 2 : 1)} years of launches) and must end before the first one retires, ${life} years after its launch${renewals > 0 ? `, extended by ${renewals} funded renewal${renewals > 1 ? "s" : ""} of the whole fleet (each one paid in the total cost)` : ""}: ${Math.round(windowYears * 365.25)} days.`));
  }
  limits.push(
    lim("launch_cadence", "Launch cadence", "launch", fleet.launch_years, sc.deploy_years, "years", true,
      `${Number.isFinite(launches) ? launches : "∞"} launches at ${launcher.launches_per_year}/year for ${launcher.name}.`),
    lim("budget", "Budget", "economics", total / 1e9, sc.budget_usd / 1e9, "B USD", true,
      "Hardware + launch + operations over the satellite lifetime."),
  );

  classify(limits, cat);
  limits.sort((a, b) => closeness(b) - closeness(a));
  return {
    sat, node, fleet,
    workload: {
      id: wl.id, name: wl.name, kind: "training", min_gpus_per_replica: minGpus, fits_in_node: fits,
      required_gbps_per_node: required, provided_gbps_per_node: provided, efficiency, mfu_scale: scaleFactor,
      flops, step_s: stepS, sync_gbit: syncGbit, sync_interval_s: syncIntervalS, pflops_per_gpu: pfPerGpu, gpu_capacity: gpuCapacity, train_days: trainDays, feasible, note,
    },
    radiation: { domain_gpus: domain, ...rw },
    cost_usd: { capex, maintenance, total, per_mw_20y, per_useful_mw_20y, vs_ground: per_useful_mw_20y / cat.economics.ground_usd_per_mw_20y },
    maintenance: { robots_per_node: robots, gpus_replaced_per_node_yr: replacedPerYr },
    limits,
    first: limits[0] ?? null,
  };
}

export interface ScalingWall {
  id: string; label: string; group: Limit["group"];
  /** Largest size (GPUs per satellite, or cells per station) that still respects this limit; null = never binds in range. */
  max_size: number | null;
  max_power_kw: number | null;
  /** A heritage marker (what has been done before): shown, but it does not stop growth. */
  soft: boolean;
}

/** The first wall physics imposes (heritage markers skipped). */
export const firstHardWall = (walls: ScalingWall[]) => walls.find((w) => !w.soft);

/**
 * Grow the design until each limit is reached. For a satellite we grow the GPU count,
 * for a station the number of cells. Returns walls sorted from the first one hit.
 */
export function scalingWalls(sc: Scenario, cat: Catalog, maxSize?: number): ScalingWall[] {
  const station = sc.node.type === "station";
  const upper = maxSize ?? (station ? 100000 : 20000);
  // A growing satellite gets more, shorter wings, up to the most one satellite carries (the ISS flies eight).
  // Growth always uses the allowed maximum (rule `solar_wing_count`), whatever the design started with.
  const wings = cat.limits.max_solar_wings ?? sc.satellite.solar_wings;
  const make = (size: number): Scenario =>
    station
      ? { ...sc, fleet: { ...sc.fleet, planes: 1, per_plane: 1 }, node: { ...sc.node, cells: size } }
      : { ...sc, fleet: { ...sc.fleet, planes: 1, per_plane: 1 }, satellite: { ...sc.satellite, gpu_count: size, solar_wings: wings } };
  const kwPer = (size: number) =>
    station ? evaluateSatellite(sc.satellite, cat).power.compute_kw * size : evaluateSatellite({ ...sc.satellite, gpu_count: size, solar_wings: wings }, cat).power.compute_kw;

  const cellLevel = new Set(["launch_mass", "launch_volume", "solar_wing_stiffness", "radiator_stiffness", "deployed_area", "debris_sat", "adcs_momentum"]);
  const probe = evaluateScenario(make(1), cat).limits.filter(
    (l) => l.scales && l.kind !== "programme" && !(station && cellLevel.has(l.id)),
  );
  const ids = probe.map((l) => l.id);
  const ratioAt = (size: number, id: string) => evaluateScenario(make(size), cat).limits.find((l) => l.id === id)?.ratio ?? 0;

  const walls: ScalingWall[] = ids.map((id) => {
    const l0 = probe.find((l) => l.id === id)!;
    const soft = !!l0.soft;
    if (ratioAt(1, id) > 1) return { id, label: l0.label, group: l0.group, max_size: 0, max_power_kw: 0, soft };
    if (ratioAt(upper, id) <= 1) return { id, label: l0.label, group: l0.group, max_size: null, max_power_kw: null, soft };
    let lo = 1, hi = upper;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (ratioAt(mid, id) <= 1) lo = mid; else hi = mid;
    }
    return { id, label: l0.label, group: l0.group, max_size: lo, max_power_kw: kwPer(lo), soft };
  });
  walls.sort((a, b) => (a.max_size ?? Infinity) - (b.max_size ?? Infinity));
  return walls;
}

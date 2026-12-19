// Modular station: specialised modules docked along a truss and linked by real lines.
// Power travels on DC cables, heat on fluid loops, data on fibre; the truss carries it all.
// The model sizes those lines from what flows through each segment, then checks the
// station as a structure: centre of mass, inertia, first bending mode, docking and
// launch loads, attitude control. TS only (like the Orbit and Test-in-orbit pages).
import { absorbedBolEol } from "../engine/thermal";
import { stationTruss } from "../engine/station";
import { find, presets } from "../engine/catalog";
import { airDensity, debrisLossesPerYear, lethalDebrisCm, orbitInfo, wingModeHz } from "../engine/orbit";
import { evaluateSatellite, partsOf } from "../engine/satellite";
import type { Catalog, OrbitKind, SatelliteDesign } from "../engine/types";
import type { Recipe } from "./recipe";
import { rackBay, rackHeight } from "../components/hardware/dims";

export type ModuleKind = "core" | "compute" | "power" | "radiator" | "comms" | "cell";

export interface StationModule {
  uid: string;
  kind: ModuleKind;
  /** Which side of the truss the module body hangs on (+y or -y). */
  side: 1 | -1;
  gpus?: number;
  solar_kw?: number;
  radiator_m2?: number;
  cmgs?: number;
  thrusters?: number;
  isl_count?: number;
  /** Power and radiator modules: pairs of wings sharing the area (more pairs, shorter and stiffer wings). */
  wing_pairs?: number;
  /** Fewest wing pairs the sizing may leave (the builder's wing count); it adds pairs, never removes them below this. */
  wing_pairs_min?: number;
  /** Self-contained cell: id of a preset satellite. */
  cell?: string;
}

export interface Assembly {
  name: string;
  truss: string;
  launcher: string;
  gpu: string;
  shielding_kg_per_gpu: number;
  solar: string;
  radiator: string;
  radiator_temp_k: number;
  isl: string;
  altitude_km: number;
  orbit: OrbitKind;
  inclination_deg: number;
  beta_worst_deg: number;
  lifetime_years: number;
  /** "tea": flown inertially, the gyroscopes store the gravity-gradient momentum.
   *  "gravity_gradient": truss pointing at Earth, wings in the orbit plane facing the sun
   *  (dawn-dusk orbits only); the gravity gradient then holds the station upright. */
  attitude?: "tea" | "gravity_gradient";
  /** "berth": a robotic arm brings each module in at ~1 cm/s (ISS modules). "dock": it flies in at 0.1 m/s. */
  joining?: "berth" | "dock";
  /** Parts chosen on the satellite this assembly comes from (left out: the catalogue's first, as before). */
  pmad?: string;
  battery?: string;
  thruster?: string;
  modules: StationModule[];
  /** The few numbers the modules were built from (absent once edited module by module). */
  recipe?: Recipe;
}

export interface ModuleResult {
  uid: string;
  kind: ModuleKind;
  side: 1 | -1;
  mass_kg: number;
  /** Part of the mass on the deployable wings (solar or radiator). */
  wing_kg: number;
  /** Length of one wing, out from the body along z (pairs of wings, one each side). */
  wing_len_m: number;
  wing_pairs: number;
  wing_width_m: number;
  wing_mode_hz: number | null;
  gen_kw: number;
  use_kw: number;
  heat_kw: number;
  reject_kw: number;
  compute_kw: number;
  gpus: number;
  cmg_nms: number;
  thrust_n: number;
  isl_gbps: number;
  packed_m3: number;
  body_len_m: number;
  /** Docked modules: radius of the cylinder. Truss-mounted pallets: half their depth off the truss face. */
  body_radius_m: number;
  /** "truss": power and radiator segments bolted on the truss, wings on masts off its faces (as on the ISS); "docked": a cylinder on a port beside it. */
  mount: "truss" | "docked";
  /** Deployed extent along the truss beyond the body and wings (a cell's radiators). */
  along_m: number;
  footprint_m: number;
  /** Centre along the truss. */
  x_m: number;
  cost_usd: number;
}

export interface Segment { x0: number; x1: number; power_kw: number; heat_kw: number; cable_kg: number; pipe_kg: number; loss_kw: number; pump_kw: number; bore_mm: number }

export interface Check {
  id: string;
  label: [string, string];
  value: number;
  limit: number;
  unit: string;
  /** true: value must stay below limit; false: above. */
  upper: boolean;
  ratio: number;
  detail: [string, string];
  /** A heritage marker (what has been done before), not physics: shown, never blocks. */
  soft?: boolean;
  /** A count allowed up to its limit (8 wings): reaching it is not "near a limit". */
  cap?: boolean;
}

/** How close a check is to stopping the design: a cap reached exactly counts as 0 (rules.ts `closeness`). */
export const nearness = (c: Pick<Check, "ratio" | "cap">) => (c.cap && c.ratio <= 1 ? 0 : c.ratio);

/** Most solar wings one module (power segment or self-contained cell) may carry: the engine's
 *  `solar_wing_count` rule (catalog limits.max_solar_wings, the ISS's eight). */
export const maxWingPairs = (cat: Catalog) => Math.max(1, Math.floor((cat.limits.max_solar_wings ?? 8) / 2));

export interface AssemblyResult {
  modules: ModuleResult[];
  segments: Segment[];
  length_m: number;
  span_m: number;
  mass: { modules: number; truss: number; cables: number; pipes: number; docking: number; total: number };
  power: { gen_kw: number; use_kw: number; compute_kw: number; cable_loss_kw: number; pump_kw: number };
  heat: { heat_kw: number; reject_kw: number };
  com: { x: number; y: number; core_x: number | null; offset_m: number };
  inertia: { ixx: number; iyy: number; izz: number };
  truss: { kg_per_m: number; ei_n_m2: number; moment_capacity_n_m: number };
  mode_hz: number;
  wing_mode_hz: number | null;
  gg_torque_n_m: number;
  disturbance_torque_n_m: number;
  cmg_needed: number;
  cmg_installed: number;
  cmg_unit_nms: number;
  /** Gyroscope count was sized automatically. */
  cmg_auto?: boolean;
  docking: { worst_force_n: number; worst_moment_n_m: number; worst_momentum_nms: number; worst_module: string | null };
  launch: { launches: number; heaviest_kg: number; axial_kn: number; longest_m: number };
  drag_n: number;
  thrust_n: number;
  /** Mass of self-contained cells (the default station model) for the same compute. */
  cells_equivalent_kg: number;
  gpus: number;
  cost_usd: number;
  checks: Check[];
}

const G0 = 9.80665;

/** Design of a self-contained cell: its preset, with the station's parts so the comparison with specialised modules is fair. */
export function cellDesign(m: StationModule, a: Assembly): SatelliteDesign {
  const p = presets.find((x) => x.id === m.cell) ?? presets[0];
  const parts = { ...(a.pmad ? { pmad: a.pmad } : {}), ...(a.battery ? { battery: a.battery } : {}), ...(a.thruster ? { thruster: a.thruster } : {}) };
  return { ...p.satellite, ...parts, gpu: a.gpu, shielding_kg_per_gpu: a.shielding_kg_per_gpu, solar: a.solar, radiator: a.radiator, radiator_temp_k: a.radiator_temp_k, altitude_km: a.altitude_km, orbit: a.orbit, inclination_deg: a.inclination_deg, beta_worst_deg: a.beta_worst_deg, lifetime_years: a.lifetime_years, launcher: a.launcher };
}

/** Depth of a power or radiator pallet off the truss face (m). */
export const PALLET_DEPTH = 1.6;
/** Radius of a docked module's pressure-shell-like cylinder (m). */
export const DOCKED_RADIUS = 2.9;
/** Mast between the truss face and a wing's rotary joint (m). */
export const WING_MAST = 1.2;

/** Docked modules (not cells) berth end-on, as on the ISS: their axis points away from the truss. */
export const endOn = (m: Pick<ModuleResult, "mount" | "kind">) => m.mount === "docked" && m.kind !== "cell";
/** Size of a module body along the truss. */
const bodyAlong = (m: ModuleResult | Omit<ModuleResult, "x_m" | "footprint_m">) => (endOn(m) ? 2 * m.body_radius_m : m.body_len_m);

function moduleResult(m: StationModule, a: Assembly, cat: Catalog, f: number): Omit<ModuleResult, "x_m" | "footprint_m"> {
  const A = cat.assembly;
  const launcher = find(cat.launchers, a.launcher);
  const gpu = find(cat.gpus, a.gpu);
  const host = find(cat.hosts, partsOf({ ...presets[0].satellite, gpu: a.gpu }, cat).host);
  const solar = find(cat.solar, a.solar);
  const rad = find(cat.radiators, a.radiator);
  const bat = a.battery ? find(cat.batteries, a.battery) : cat.batteries[0];
  const pmad = a.pmad ? find(cat.pmad, a.pmad) : cat.pmad[0];
  const isl = find(cat.isl_terminals, a.isl);
  const cmg = find(cat.adcs, "cmg_large");
  const thr = a.thruster ? find(cat.thrusters, a.thruster) : cat.thrusters[0];
  const avio = cat.avionics[0];
  const TL = cat.thermal_loop;
  const fill = cat.structure.stowed_fill_factor;
  const out = {
    uid: m.uid, kind: m.kind, side: m.side, mass_kg: 0, wing_kg: 0, wing_len_m: 0, wing_pairs: 0, wing_width_m: 0, wing_mode_hz: null as number | null,
    gen_kw: 0, use_kw: 0, heat_kw: 0, reject_kw: 0, compute_kw: 0, gpus: 0, cmg_nms: 0, thrust_n: 0, isl_gbps: 0, packed_m3: 0, body_len_m: 0, body_radius_m: 0, mount: (m.kind === "power" || m.kind === "radiator" ? "truss" : "docked") as "truss" | "docked", along_m: 0, cost_usd: 0,
  };
  let parts = 0;
  let volume_l = 0;
  let price = 0;
  const wings = (area: number, kg: number, aspect: number) => {
    const pairs = Math.max(1, Math.round(m.wing_pairs ?? 1));
    const len = Math.sqrt((area / (2 * pairs)) * aspect);
    out.wing_pairs = pairs;
    out.wing_kg = kg;
    out.wing_len_m = len;
    out.wing_width_m = len / aspect;
    out.wing_mode_hz = wingModeHz(solar, len);
  };
  switch (m.kind) {
    case "compute": {
      const n = Math.max(0, Math.round(m.gpus ?? 0));
      out.gpus = n;
      out.compute_kw = n * (gpu.power_kw + host.kw_per_gpu);
      out.use_kw = out.compute_kw * (1 + TL.pump_w_per_kw_heat / 1000);
      out.heat_kw = out.use_kw;
      parts = n * (gpu.mass_kg + host.kg_per_gpu + a.shielding_kg_per_gpu) + out.heat_kw * TL.kg_per_kw_heat;
      volume_l = n * (gpu.stowed_l + host.l_per_gpu) + (n * a.shielding_kg_per_gpu) / 2.7 + out.heat_kw * TL.l_per_kw_heat;
      price = n * (gpu.price_usd + host.usd_per_gpu) + out.heat_kw * TL.usd_per_kw_heat;
      break;
    }
    case "power": {
      const kw = Math.max(0, m.solar_kw ?? 0);
      const life = (1 - solar.degradation_per_year) ** a.lifetime_years;
      // Continuous power: the arrays also recharge the battery that carries the eclipse.
      out.gen_kw = (kw * life * pmad.efficiency * (1 - f)) / Math.max(1e-6, 1 - f + f / bat.round_trip);
      out.heat_kw = kw * life * (1 - pmad.efficiency) * (1 - f);
      const periodH = orbitInfo(a.altitude_km, a.orbit, a.inclination_deg, a.beta_worst_deg, cat).period_min / 60;
      const batteryKwh = (out.gen_kw * f * periodH) / bat.depth_of_discharge / 0.8;
      const area = (kw * 1000) / (cat.physics.solar_constant_w_m2 * solar.efficiency * solar.packing);
      const solarKg = (kw * 1000) / solar.w_per_kg;
      parts = solarKg + (batteryKwh * 1000) / bat.pack_wh_per_kg + kw * life * pmad.kg_per_kw;
      volume_l = (kw / solar.kw_per_m3_stowed) * 1000 + (batteryKwh * 1000) / bat.wh_per_l + kw * pmad.l_per_kw;
      price = kw * 1000 * solar.usd_per_w + kw * pmad.usd_per_kw;
      wings(area, solarKg, solar.aspect_ratio);
      break;
    }
    case "radiator": {
      const area = Math.max(0, m.radiator_m2 ?? 0);
      const emitted = rad.emissivity * TL.radiator_panel_efficiency * cat.physics.stefan_boltzmann * a.radiator_temp_k ** 4;
      out.reject_kw = (area * rad.faces * Math.max(0, emitted - absorbedBolEol(rad, { orbit: a.orbit === "sso_dawn_dusk" ? "sso_dawn_dusk" : "inclined", altitude_km: a.altitude_km }, cat).bol)) / 1000;
      out.use_kw = (out.reject_kw * TL.pump_w_per_kw_heat) / 1000;
      const kg = area * rad.kg_per_m2;
      parts = kg;
      volume_l = area * rad.thickness_m * 1000;
      price = out.reject_kw * TL.usd_per_kw_heat;
      wings(area, kg, rad.aspect_ratio);
      break;
    }
    case "core": {
      const c = Math.max(0, Math.round(m.cmgs ?? 4));
      const t = Math.max(0, Math.round(m.thrusters ?? 2));
      out.cmg_nms = c * cmg.momentum_nms;
      out.thrust_n = (t * thr.thrust_mn) / 1000;
      out.use_kw = (avio.power_w + c * cmg.power_w) / 1000;
      out.heat_kw = out.use_kw;
      const propellant = 2000;
      parts = avio.mass_kg + c * cmg.mass_kg + t * thr.mass_kg + propellant * (1 + thr.tank_fraction);
      volume_l = avio.volume_l + c * cmg.volume_l + t * 50 + propellant / thr.propellant_kg_per_l;
      price = avio.price_usd + c * cmg.price_usd;
      break;
    }
    case "comms": {
      const n = Math.max(0, Math.round(m.isl_count ?? 4));
      out.isl_gbps = n * isl.gbps;
      out.use_kw = (n * isl.power_w) / 1000;
      out.heat_kw = out.use_kw;
      parts = n * isl.mass_kg;
      volume_l = n * isl.volume_l;
      break;
    }
    case "cell": {
      const d = cellDesign(m, a);
      const s = evaluateSatellite(d, cat);
      out.gpus = s.perf.gpus;
      out.compute_kw = s.power.compute_kw;
      out.isl_gbps = s.perf.isl_gbps;
      out.thrust_n = 0;
      out.cmg_nms = 0;
      out.wing_kg = s.mass_kg.solar + s.mass_kg.radiators;
      out.wing_len_m = s.geometry.wing_length_m;
      out.wing_pairs = 1;
      out.wing_width_m = s.geometry.wing_width_m;
      out.wing_mode_hz = s.geometry.wing_mode_hz;
      // Its radiators open along the truss (edge-on to the sun): neighbours must clear them.
      out.along_m = 2 * (s.geometry.rad_length_m + 2);
      out.mass_kg = s.mass_kg.total + A.docking.mechanism_kg;
      out.packed_m3 = s.volume_l.packed / 1000;
      out.cost_usd = s.cost_usd.capex - s.cost_usd.launch;
      break;
    }
  }
  if (m.kind !== "cell") {
    out.mass_kg = parts * (1 + A.module_structure_factor) + A.docking.mechanism_kg;
    out.packed_m3 = volume_l / fill / 1000;
    out.cost_usd = price + (out.mass_kg - parts) * cat.economics.bus_usd_per_kg;
  }
  if (out.mount === "truss") {
    // An ORU pallet on the truss face, as wide as the truss: at least PALLET_DEPTH deep, no longer
    // than the fairing allows (90 %) nor than the wings it carries; deeper if the volume needs it.
    const w = find(cat.assembly.trusses, a.truss).width_m;
    const len = Math.max(2, Math.min(out.packed_m3 / (PALLET_DEPTH * w), launcher.fairing_height_m * 0.9, out.wing_pairs * (out.wing_width_m + 1) - 1));
    out.body_len_m = len;
    out.body_radius_m = Math.max(PALLET_DEPTH, out.packed_m3 / (len * w)) / 2;
    return out;
  }
  // Docked modules: ~⌀5.8 m (room for NVL72 racks lying radially), within 90 % of the fairing.
  const r = Math.min((launcher.fairing_diameter_m / 2) * 0.9, DOCKED_RADIUS);
  out.body_radius_m = r;
  // 3 m at least: end rings, docking port, cooling manifolds.
  out.body_len_m = Math.max(3, out.packed_m3 / (Math.PI * r * r));
  if (m.kind === "compute" && out.gpus > 0) {
    // Long enough for ground-size NVL72 racks, not just the catalogue's packed volume.
    const per = gpu.gpus_per_rack;
    out.body_len_m = Math.max(out.body_len_m, rackBay(r, Math.ceil(out.gpus / per), rackHeight(Math.min(out.gpus, per), per)).len);
  }
  return out;
}

const lim = (id: string, label: [string, string], value: number, limit: number, unit: string, upper: boolean, detail: [string, string], soft = false): Check => ({
  id, label, value, limit, unit, upper, detail, soft,
  ratio: upper ? value / Math.max(1e-12, limit) : value > 0 ? limit / value : Infinity,
});

/** Evaluates the station. Core modules with no gyroscope count set get as many as the attitude needs. */
export function evaluateAssembly(a: Assembly, cat: Catalog): AssemblyResult {
  const auto = a.modules.filter((m) => m.kind === "core" && (m.cmgs === undefined || m.cmgs === null));
  if (!auto.length) return evaluateOnce(a, cat);
  let cur = a;
  let r = evaluateOnce(cur, cat);
  for (let i = 0; i < 3; i++) {
    const fixed = a.modules.filter((m) => m.kind === "core" && !auto.includes(m)).reduce((s, m) => s + (m.cmgs ?? 0), 0);
    const per = Math.max(4, Math.ceil(Math.max(r.cmg_needed, docksNeed(r)) - fixed) / auto.length);
    cur = { ...a, modules: a.modules.map((m) => (auto.includes(m) ? { ...m, cmgs: Math.ceil(per) } : m)) };
    r = evaluateOnce(cur, cat);
  }
  r.cmg_auto = true;
  return r;
}

/** Gyroscopes the worst docking needs (in CMG units). */
function docksNeed(r: AssemblyResult): number {
  return r.cmg_unit_nms > 0 ? r.docking.worst_momentum_nms / r.cmg_unit_nms : 0;
}

function evaluateOnce(a: Assembly, cat: Catalog): AssemblyResult {
  const A = cat.assembly;
  const truss = find(cat.assembly.trusses, a.truss);
  const launcher = find(cat.launchers, a.launcher);
  const gpu = find(cat.gpus, a.gpu);
  const o = orbitInfo(a.altitude_km, a.orbit, a.inclination_deg, a.beta_worst_deg, cat);
  const f = o.eclipse_fraction;

  // ---- Modules along the truss -----------------------------------------------
  // Modules keep their order. A module only needs truss length clear of the modules it would hit:
  // truss segments (power, radiators) hit each other through their wings on both faces; a docked
  // module hits what sits on its own side (other docked modules, a segment's pallet) but can berth
  // across from a segment, between its wing masts (wings start beyond the docked radius). Cells
  // hit everything; what opens along the truss (a cell's radiators) only has to clear its own side.
  const placed: ModuleResult[] = [];
  const gap = A.module_gap_m;
  const extentOf = (m: Pick<ModuleResult, "footprint_m" | "along_m">) => Math.max(m.footprint_m, m.along_m + gap);
  const clash = (p: ModuleResult, q: Pick<ModuleResult, "kind" | "mount" | "side">) =>
    p.kind === "cell" || q.kind === "cell" || (p.mount === "truss" && q.mount === "truss") || p.side === q.side;
  let end = 0;
  const modules: ModuleResult[] = a.modules.map((m) => {
    const r = moduleResult(m, a, cat, f);
    const footprint = Math.max(bodyAlong(r), r.wing_pairs * (r.wing_width_m + 1)) + gap;
    const extent = Math.max(footprint, r.along_m + gap);
    let xm = Math.max(extent / 2, placed.length ? placed[placed.length - 1].x_m : 0);
    for (const q of placed)
      if (clash(q, r)) xm = Math.max(xm, q.x_m + (q.side === r.side ? extentOf(q) + extent : q.footprint_m + footprint) / 2);
    const res: ModuleResult = { ...r, footprint_m: footprint, x_m: xm };
    placed.push(res);
    end = Math.max(end, xm + extent / 2);
    return res;
  });
  const L = Math.max(end, truss.bay_m);

  // ---- Truss section -----------------------------------------------------------
  const ro = truss.longeron_od_mm / 2000;
  const t = truss.longeron_wall_mm / 1000;
  const areaL = Math.PI * 2 * ro * t; // thin tube
  const E = truss.e_gpa * 1e9;
  const kgPerM = 4 * areaL * truss.density_kg_m3 * truss.bracing_factor;
  const EI = E * 4 * areaL * (truss.width_m / 2) ** 2;
  const iTube = Math.PI * ro ** 3 * t;
  const pCrit = (Math.PI ** 2 * E * iTube) / truss.bay_m ** 2;
  const pAllow = Math.min(truss.allowable_mpa * 1e6 * areaL, pCrit);
  const mCap = 2 * truss.width_m * pAllow;
  const trussKg = kgPerM * L;

  // ---- Power and heat flows along the truss ------------------------------------
  const gen = modules.reduce((s, m) => s + m.gen_kw, 0);
  const use = modules.reduce((s, m) => s + m.use_kw, 0);
  const heat = modules.reduce((s, m) => s + m.heat_kw, 0);
  const reject = modules.reduce((s, m) => s + m.reject_kw, 0);
  // Sources only deliver what the sinks draw (and sinks only get what exists).
  const gScale = gen > 0 ? Math.min(1, use / gen) : 0;
  const uScale = use > 0 ? Math.min(1, gen / use) : 0;
  const rScale = reject > 0 ? Math.min(1, heat / reject) : 0;
  const hScale = heat > 0 ? Math.min(1, reject / heat) : 0;
  const PB = A.power_bus;
  const FL = A.fluid_lines;
  const J = PB.current_density_a_mm2 * 1e6;
  const segments: Segment[] = [];
  let pCum = 0;
  let hCum = 0;
  for (let i = 0; i < modules.length - 1; i++) {
    const m = modules[i];
    pCum += m.gen_kw * gScale - m.use_kw * uScale;
    hCum += m.heat_kw * hScale - m.reject_kw * rScale;
    const x0 = m.x_m;
    const x1 = modules[i + 1].x_m;
    const len = x1 - x0;
    const P = Math.abs(pCum) * 1000;
    const Q = Math.abs(hCum) * 1000;
    const cable = (2 * PB.conductor_density_kg_m3 * len * (P / PB.voltage_v)) / J * PB.harness_factor;
    const loss = (P * 2 * PB.conductor_resistivity_ohm_m * len * J) / PB.voltage_v;
    const mdot = Q / (FL.cp_j_kg_k * FL.delta_t_k);
    const bore = mdot > 0 ? Math.sqrt((4 * (mdot / (FL.density_kg_m3 * FL.velocity_m_s))) / Math.PI) : 0;
    const fluid = 2 * (mdot / FL.velocity_m_s) * len;
    const tube = bore > 0 ? 2 * Math.PI * bore * (FL.tube_wall_mm / 1000) * FL.tube_density_kg_m3 * len : 0;
    const dp = bore > 0 ? FL.friction_factor * (len / bore) * (FL.density_kg_m3 * FL.velocity_m_s ** 2) / 2 : 0;
    const pump = bore > 0 ? (2 * (mdot / FL.density_kg_m3) * dp) / FL.pump_efficiency : 0;
    segments.push({ x0, x1, power_kw: P / 1000, heat_kw: Q / 1000, cable_kg: cable, pipe_kg: fluid + tube, loss_kw: loss / 1000, pump_kw: pump / 1000, bore_mm: bore * 1000 });
  }
  const cablesKg = segments.reduce((s, g) => s + g.cable_kg, 0);
  const pipesKg = segments.reduce((s, g) => s + g.pipe_kg, 0);
  const cableLoss = segments.reduce((s, g) => s + g.loss_kw, 0);
  const pumpKw = segments.reduce((s, g) => s + g.pump_kw, 0);
  const modulesKg = modules.reduce((s, m) => s + m.mass_kg, 0);
  const dockingKg = modules.length * A.docking.mechanism_kg;
  const total = modulesKg + trussKg + cablesKg + pipesKg;

  // ---- Centre of mass and inertia (x along the truss, y module side, z wings) ----
  const yOf = (m: ModuleResult) => m.side * (truss.width_m / 2 + (endOn(m) ? m.body_len_m / 2 : m.body_radius_m));
  type P = { m: number; x: number; y: number; ix: number; iy: number; iz: number };
  const pts: P[] = [];
  for (const m of modules) {
    // Body as a point; wings as a rod along z (two wings of length l: m l^2 / 3).
    const wingI = (m.wing_kg * (m.wing_len_m + m.body_radius_m) ** 2) / 3;
    pts.push({ m: m.mass_kg, x: m.x_m, y: yOf(m), ix: wingI, iy: wingI, iz: 0 });
  }
  pts.push({ m: trussKg, x: L / 2, y: 0, ix: 0, iy: (trussKg * L * L) / 12, iz: (trussKg * L * L) / 12 });
  for (const s of segments) pts.push({ m: s.cable_kg + s.pipe_kg, x: (s.x0 + s.x1) / 2, y: 0, ix: 0, iy: 0, iz: 0 });
  const M = pts.reduce((s, p) => s + p.m, 0) || 1;
  const cx = pts.reduce((s, p) => s + p.m * p.x, 0) / M;
  const cy = pts.reduce((s, p) => s + p.m * p.y, 0) / M;
  let ixx = 0, iyy = 0, izz = 0;
  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    ixx += p.ix + p.m * dy * dy;
    iyy += p.iy + p.m * dx * dx;
    izz += p.iz + p.m * (dx * dx + dy * dy);
  }
  const cores = modules.filter((m) => m.kind === "core");
  const coreX = cores.length ? cores[0].x_m : null;

  // ---- First bending mode (Rayleigh, each side cantilevered from the core) ------
  const root = coreX ?? cx;
  const mu = (trussKg + cablesKg + pipesKg) / L;
  const modeSide = (sign: 1 | -1) => {
    const a2 = Math.max(truss.bay_m, sign > 0 ? L - root : root);
    const k = Math.PI / (2 * a2);
    let tip = mu * a2 * (1.5 - 4 / Math.PI);
    for (const m of modules) {
      const xi = (m.x_m - root) * sign;
      if (xi <= 0) continue;
      tip += m.mass_kg * (1 - Math.cos(k * Math.min(xi, a2))) ** 2;
    }
    const w2 = (EI * k ** 4 * (a2 / 2)) / tip;
    return Math.sqrt(w2) / (2 * Math.PI);
  };
  const modeHz = Math.min(modeSide(1), modeSide(-1));
  const wingModes = modules.map((m) => m.wing_mode_hz).filter((v): v is number => v !== null);
  const wingMode = wingModes.length ? Math.min(...wingModes) : null;

  // ---- Attitude: gravity gradient, CMGs -----------------------------------------
  const mu_e = cat.physics.mu_km3_s2 * 1e9;
  const r = o.radius_km * 1000;
  const ggErr = (cat.adcs_model.gg_error_deg * Math.PI) / 180;
  const dI = Math.max(Math.abs(izz - iyy), Math.abs(izz - ixx), Math.abs(iyy - ixx));
  const ggStable = a.attitude === "gravity_gradient";
  const ggTorque = ((3 * mu_e) / r ** 3) * dI * Math.sin(2 * ggErr) / 2;
  const cmg = find(cat.adcs, "cmg_large");
  // Drag and light pressure act a little off the centre of mass, as for a satellite.
  const srp = cat.adcs_model.srp_n_m2 * modules.reduce((s2, m) => s2 + (m.kind === "power" ? 2 * m.wing_pairs * m.wing_len_m * m.wing_width_m : 0), 0);
  const dragEarly = 0.5 * airDensity(a.altitude_km, cat) * (o.velocity_km_s * 1000) ** 2 * cat.physics.drag.cd * cat.physics.drag.frontal_area_fraction * (modules.reduce((s2, m) => s2 + 2 * m.wing_pairs * m.wing_len_m * m.wing_width_m, 0) + L * truss.width_m);
  const spanEarly = Math.max(L, ...modules.map((m) => 2 * (m.wing_len_m + m.body_radius_m)));
  const distTorque = (dragEarly + srp) * cat.adcs_model.cp_cg_offset_fraction * spanEarly;
  // Gravity-gradient stable: the gradient is a restoring torque, gyroscopes only fight the rest.
  const holdTorque = ggStable ? distTorque : ggTorque + distTorque;
  const momentum = holdTorque * (o.period_min * 60) / 4 * cat.adcs_model.margin;
  const cmgNeeded = Math.max(4, Math.ceil(momentum / cmg.momentum_nms) + 1);
  const cmgInstalled = modules.reduce((s, m) => s + m.cmg_nms, 0) / cmg.momentum_nms;

  // ---- Docking: the core flies first, then modules dock outward from it, at 0.1 m/s ----
  const D = A.docking;
  const vJoin = a.joining === "dock" ? D.closing_velocity_m_s : D.berthing_velocity_m_s;
  let built = 0;
  let builtX = 0;
  let cmgSoFar = 0;
  let worstF = 0, worstM = 0, worstH = 0, worstHcap = 0;
  let worstModule: string | null = null;
  const sequence = [...modules].sort((p, q) => Math.abs(p.x_m - root) - Math.abs(q.x_m - root));
  sequence.forEach((m, i) => {
    const mTruss = kgPerM * m.footprint_m;
    if (i > 0 && built > 0) {
      const mm = m.mass_kg + mTruss;
      const red = (mm * built) / (mm + built);
      const energy = 0.5 * red * vJoin ** 2;
      const F = energy / D.stroke_m;
      const arm = Math.abs(m.x_m - builtX / built);
      const Mb = F * arm;
      const H = red * vJoin * arm;
      if (Mb > worstM) { worstM = Mb; worstF = F; worstModule = m.uid; }
      // Compare with the gyroscopes already on the station when this module arrives.
      if (worstH === 0 || H / Math.max(1e-9, cmgSoFar) > worstH / Math.max(1e-9, worstHcap)) { worstH = H; worstHcap = cmgSoFar; }
    }
    built += m.mass_kg + mTruss;
    builtX += (m.mass_kg + mTruss) * m.x_m;
    cmgSoFar += m.cmg_nms;
  });

  // ---- Launch ---------------------------------------------------------------------
  const perLaunchKg = launcher.payload_t * 1000;
  let launches = 0;
  for (const m of modules) launches += Math.max(1, Math.ceil(m.mass_kg / perLaunchKg));
  launches += Math.ceil((trussKg + cablesKg + pipesKg) / perLaunchKg);
  const heaviest = modules.reduce((s, m) => Math.max(s, m.mass_kg), 0);
  const longest = modules.reduce((s, m) => Math.max(s, m.body_len_m), 0);

  // ---- Drag and reboost ---------------------------------------------------------
  const meanModuleKg = modules.length ? modulesKg / modules.length : 0;
  const lethalCm = lethalDebrisCm(meanModuleKg, cat);
  const areaTotal = modules.reduce((s, m) => s + 2 * m.wing_pairs * m.wing_len_m * m.wing_width_m, 0) + L * truss.width_m;
  const v = o.velocity_km_s * 1000;
  const drag = 0.5 * airDensity(a.altitude_km, cat) * v * v * cat.physics.drag.cd * cat.physics.drag.frontal_area_fraction * areaTotal;
  const thrust = modules.reduce((s, m) => s + m.thrust_n, 0);

  const span = Math.max(L, ...modules.map((m) => 2 * (m.wing_len_m + m.body_radius_m)));
  const computeKw = modules.reduce((s, m) => s + m.compute_kw, 0);
  const gpus = modules.reduce((s, m) => s + m.gpus, 0);
  const ref = presets[0].satellite;
  const refSat = evaluateSatellite({ ...ref, ...(a.pmad ? { pmad: a.pmad } : {}), ...(a.battery ? { battery: a.battery } : {}), ...(a.thruster ? { thruster: a.thruster } : {}), gpu: a.gpu, shielding_kg_per_gpu: a.shielding_kg_per_gpu, solar: a.solar, radiator: a.radiator, radiator_temp_k: a.radiator_temp_k, altitude_km: a.altitude_km, orbit: a.orbit, inclination_deg: a.inclination_deg, beta_worst_deg: a.beta_worst_deg, lifetime_years: a.lifetime_years, launcher: a.launcher }, cat);
  const cellsKg = refSat.kpi.kg_per_kw * computeKw * (1 + cat.limits.station.structure_overhead);
  const cost = modules.reduce((s, m) => s + m.cost_usd, 0) + trussKg * truss.usd_per_kg + (cablesKg + pipesKg) * cat.economics.bus_usd_per_kg + total * launcher.usd_per_kg;
  const junction = a.radiator_temp_k + cat.thermal_loop.chip_to_radiator_dt_k + FL.delta_t_k / 2;

  // ---- Checks ---------------------------------------------------------------------
  const SL = cat.limits.station;
  const hasCells = modules.some((m) => m.kind === "cell");
  // Solar wings on the most-winged module: a power segment's pairs, or a cell's own wings.
  const wingsOf = (m: StationModule) => (m.kind === "power" ? 2 * Math.max(1, Math.round(m.wing_pairs ?? 1)) : m.kind === "cell" ? cellDesign(m, a).solar_wings : 0);
  const mostWings = a.modules.reduce((s, m) => Math.max(s, wingsOf(m)), 0);
  const maxWings = cat.limits.max_solar_wings ?? 8;
  const checks: Check[] = [
    ...(gen > 0 || !hasCells ? [lim("power_balance", ["Power: modules' demand vs supply", "Puissance : demande des modules vs production"], use + cableLoss + pumpKw, gen, "kW", true,
      ["Power modules give their continuous output (eclipse included, end of life). Cable losses and line pumps are added to the demand.", "Les modules d'énergie donnent leur puissance continue (éclipse comprise, fin de vie). Les pertes des câbles et les pompes des lignes s'ajoutent à la demande."])] : []),
    ...(reject > 0 || !hasCells ? [lim("heat_balance", ["Heat: produced vs rejected", "Chaleur : produite vs évacuée"], heat + cableLoss + pumpKw, reject, "kW", true,
      ["Every watt used ends up as heat; radiator modules reject it at their temperature. Self-contained cells handle their own.", "Chaque watt consommé finit en chaleur ; les modules radiateurs l'évacuent à leur température. Les cellules autonomes gèrent la leur."])] : []),
    lim("junction", ["GPU junction (radiators + loop + line)", "Jonction GPU (radiateurs + boucle + ligne)"], junction, gpu.t_junction_max_k, "K", true,
      ["Radiator temperature, plus the cold-plate drop, plus half the temperature rise along the transport line.", "Température des radiateurs, plus l'écart des plaques froides, plus la moitié de l'échauffement le long de la ligne."]),
    lim("truss_mode", ["First bending mode of the truss", "Premier mode de flexion de la poutre"], modeHz, cat.limits.station.min_truss_mode_hz ?? cat.limits.min_first_mode_hz, "Hz", false,
      ["Rayleigh estimate: each half of the truss cantilevered from the core, modules as point masses. Below ~0.01 Hz attitude control and docking shocks excite the structure.", "Estimation de Rayleigh : chaque moitié de la poutre encastrée sur le module cœur, les modules en masses ponctuelles. Sous ~0,01 Hz, le contrôle d'attitude et les chocs d'amarrage font vibrer la structure."]),
    ...(wingMode !== null ? [lim("wing_mode", ["First mode of the softest wing", "Premier mode de l'aile la plus souple"], wingMode, cat.limits.min_first_mode_hz, "Hz", false,
      ["Solar and radiator wings follow the stiffness law fitted on ROSA and the ISS wings (about 1/L).", "Les ailes solaires et de radiateurs suivent la loi de rigidité calée sur ROSA et les ailes de l\u2019ISS (environ 1/L)."])] : []),
    ...(mostWings > 0 ? [{ ...lim("solar_wing_count", ["Solar wings per module", "Ailes solaires par module"], mostWings, maxWings, "wings", true,
      [`At most ${maxWings} solar wings on one module, the ISS count: the same rule as for a satellite launched whole. A segment that needs more wing area gets more power segments, not more wings.`, `Au plus ${maxWings} ailes solaires par module, autant que l'ISS : la même règle que pour un satellite lancé d'un bloc. Un segment qui a besoin de plus de surface reçoit plus de segments énergie, pas plus d'ailes.`]), cap: true }] : []),
    lim("docking_moment", ["Docking: bending moment on the truss", "Amarrage : moment de flexion sur la poutre"], worstM, mCap, "kN·m", true,
      [
        `A module ${a.joining === "dock" ? "docks at 0.1 m/s" : "is berthed by the arm at 1 cm/s"}; the attenuators stop it over 15 cm. The push, times its distance to the centre of mass already built, bends the truss; longerons yield or buckle at the limit.`,
        `${a.joining === "dock" ? "Un module s'amarre à 0,1 m/s" : "Le bras amène un module à 1 cm/s"} ; les amortisseurs l'arrêtent sur 15 cm. La poussée, multipliée par sa distance au centre de masse déjà construit, plie la poutre ; à la limite, les longerons plastifient ou flambent.`,
      ]),
    lim("docking_momentum", ["Docking: spin absorbed by the gyroscopes", "Amarrage : rotation absorbée par les gyroscopes"], worstH, Math.max(1e-9, worstHcap), "N·m·s", true,
      ["An off-centre docking sets the satellite turning; the core's gyroscopes must soak up that angular momentum.", "Un amarrage décentré met le satellite en rotation ; les gyroscopes du module cœur doivent absorber ce moment cinétique."]),
    lim("attitude", ["Gyroscopes vs disturbance torques", "Gyroscopes vs couples perturbateurs"], cmgNeeded, cmgInstalled, "CMGs", true,
      ggStable
        ? ["Truss pointing at Earth: the gravity gradient holds it. Drag and light pressure, acting off the centre of mass, still build momentum for a quarter orbit.", "Poutre pointée vers la Terre : le gradient de gravité la tient. La traînée et la pression de la lumière, décentrées, accumulent encore du moment pendant un quart d'orbite."]
        : ["Flown inertially, a long and uneven satellite is twisted by the gravity gradient (1° off its equilibrium attitude); momentum builds for a quarter orbit before it is dumped.", "En vol inertiel, un satellite long et inégal est tordu par le gradient de gravité (1° hors de son attitude d'équilibre) ; le moment s'accumule un quart d'orbite avant d'être évacué."]),
    ...(ggStable && a.orbit !== "sso_dawn_dusk" ? [lim("attitude_orbit", ["Earth-pointing truss needs a dawn-dusk orbit", "Poutre vers la Terre : orbite aube-crépuscule requise"], 1, 0, "", true,
      ["With the truss along the vertical, fixed wings only face the sun if the sun stays beside the orbit plane.", "Avec la poutre à la verticale, des ailes fixes ne voient le soleil que s'il reste à côté du plan de l'orbite."])] : []),
    lim("reboost", ["Thrust vs drag", "Poussée vs traînée"], drag, thrust, "N", true,
      ["The core's thrusters must at least cancel drag on the whole satellite (panels edge-on).", "Les propulseurs du cœur doivent au moins compenser la traînée de tout le satellite (panneaux par la tranche)."]),
    lim("module_launch", ["Heaviest module vs launcher", "Module le plus lourd vs lanceur"], heaviest / 1000, launcher.payload_t, "t", true,
      ["Each module flies in one piece.", "Chaque module vole d'un seul tenant."]),
    lim("module_length", ["Longest module vs fairing", "Module le plus long vs coiffe"], longest, launcher.fairing_height_m, "m", true,
      ["Stowed length in the fairing (90 % of its diameter usable).", "Longueur repliée dans la coiffe (90 % du diamètre utilisable)."]),
    lim("station_mass", ["Assembly experience (ISS mass)", "Expérience d'assemblage (masse de l'ISS)"], total / 1000, SL.iss_mass_t, "t", true,
      ["Mass assembled in orbit compared with the ISS (~420 t). A marker of what has been done, not a physical limit: nothing stops assembling more as long as the stiffness, attitude, docking and launch checks hold.", "Masse assemblée en orbite comparée à l'ISS (~420 t). Un repère de ce qui a déjà été fait, pas une limite physique : rien n'empêche d'assembler plus tant que la rigidité, l'attitude, l'amarrage et les lancements tiennent."], true),
    lim("station_span", ["Assembled span", "Envergure assemblée"], span, stationTruss(cat).max_span_m, "m", true,
      ["Longest dimension, truss or wings, against the largest span the scenario engine allows (trusses evenly loaded, first mode at its floor). Here the bending-mode checks above are computed on the real layout, so this one is a marker and does not block.", "Plus grande dimension, poutre ou ailes, comparée à la plus grande envergure que le moteur de scénario admet (poutres chargées uniformément, premier mode à son plancher). Ici les vérifications de modes ci-dessus sont calculées sur la vraie disposition : celle-ci est un repère, elle ne bloque pas."], true),
    lim("station_debris", ["Modules lost to debris per year", "Modules perdus par an à cause des débris"], debrisLossesPerYear(a.altitude_km, areaTotal, meanModuleKg, cat), SL.max_modules_lost_per_year, "modules/yr", true,
      [`Untracked debris above ~${lethalCm.toFixed(0)} cm carries more than 40 J per gram of a ${(meanModuleKg / 1000).toFixed(1)} t module and destroys it; smaller hits cost an inspection. Compared with about one replacement flight a year.`, `Un débris non suivi de plus de ~${lethalCm.toFixed(0)} cm apporte plus de 40 J par gramme d'un module de ${(meanModuleKg / 1000).toFixed(1)} t et le détruit ; les impacts plus petits coûtent une inspection. Comparé à environ un vol de remplacement par an.`], true),
  ];
  // Unit tweak: report docking moments in kN·m.
  const dm = checks.find((c) => c.id === "docking_moment")!;
  dm.value /= 1000;
  dm.limit /= 1000;

  return {
    modules, segments, length_m: L, span_m: span,
    mass: { modules: modulesKg - dockingKg, truss: trussKg, cables: cablesKg, pipes: pipesKg, docking: dockingKg, total },
    power: { gen_kw: gen, use_kw: use, compute_kw: computeKw, cable_loss_kw: cableLoss, pump_kw: pumpKw },
    heat: { heat_kw: heat, reject_kw: reject },
    com: { x: cx, y: cy, core_x: coreX, offset_m: coreX === null ? 0 : Math.abs(cx - coreX) },
    inertia: { ixx, iyy, izz },
    truss: { kg_per_m: kgPerM, ei_n_m2: EI, moment_capacity_n_m: mCap },
    mode_hz: modeHz,
    wing_mode_hz: wingMode,
    gg_torque_n_m: ggStable ? 0 : ggTorque,
    disturbance_torque_n_m: distTorque,
    cmg_needed: cmgNeeded,
    cmg_installed: cmgInstalled,
    cmg_unit_nms: cmg.momentum_nms,
    docking: { worst_force_n: worstF, worst_moment_n_m: worstM, worst_momentum_nms: worstH, worst_module: worstModule },
    launch: { launches, heaviest_kg: heaviest, axial_kn: (heaviest * A.launch_loads.axial_g * G0) / 1000, longest_m: longest },
    drag_n: drag,
    thrust_n: thrust,
    cells_equivalent_kg: cellsKg,
    gpus,
    cost_usd: cost,
    checks,
  };
}

// Types shared by the engine and the UI. Field names mirror data/catalog.json
// and the Python engine (engine/src/orbitalsim) so results can be cross-checked.

/** How far a part is from flying: what it has done, its NASA readiness level, and what proves it. */
export interface Evidence {
  /** flown = works in orbit today; qualified = flight hardware or proven family, not this exact use;
   *  ground = works on the ground only; announced = a product or flight announced; concept = study or target. */
  status: "flown" | "qualified" | "ground" | "announced" | "concept";
  /** Technology readiness level, 1 (idea) to 9 (proven in operation). */
  trl: number;
  heritage: string;
  heritage_fr: string;
}

/** Where one value comes from (catalog.rules.provenance): measured, announced, extrapolated, estimated or speculative. */
export type ProvenanceStatus = "measured" | "announced" | "extrapolated" | "estimated" | "speculative";

/** An explicit provenance entry: status, a key of catalog.sources (or a URL), a date (YYYY or YYYY-MM) and a note. */
export interface ProvenanceEntry {
  status: ProvenanceStatus;
  source?: string;
  date?: string;
  note?: string;
}

export interface Sourced {
  approx?: string[];
  sources?: string[];
  notes?: string;
  evidence?: Evidence;
  /** Explicit provenance by field (dotted path inside the part, a prefix of it, or "*" for every field). */
  provenance?: Record<string, ProvenanceEntry>;
}

export interface Gpu extends Sourced {
  id: string; name: string; maker: string; year: number;
  /** merchant = anyone can buy it; captive = only its maker can fly it. */
  availability: "merchant" | "captive";
  /** Default host part (CPUs, switches) for this accelerator. */
  host: string;
  /** Chip power (TDP), without its host share. */
  power_kw: number; pflops_fp4_train: number; mass_kg: number; stowed_l: number;
  pflops_fp8: number; pflops_fp4: number; hbm_gb: number;
  price_usd: number; t_junction_max_k: number; gpus_per_rack: number;
  /** Total ionising dose where the chip (its HBM first) starts to misbehave, krad(Si). */
  tid_tolerance_krad: number;
  /** Single-event effects, as proton dose (rad) per event and per GPU (Suncatcher tests). */
  see: {
    sdc_rad_per_event: number; hbm_uecc_rad_per_event: number; chip_crash_rad_per_event: number;
    host_sefi_rad_per_event: number; hosts_per_gpu: number;
  };
}
export interface Solar extends Sourced {
  id: string; name: string;
  efficiency: number; packing: number; w_per_kg: number; kw_per_m3_stowed: number;
  degradation_per_year: number; usd_per_w: number;
  aspect_ratio: number; ref_wing_length_m: number; ref_first_mode_hz: number; mode_length_exponent?: number;
}
export interface Radiator extends Sourced {
  id: string; name: string;
  faces: number; emissivity: number; structure_w_m2_per_face: number;
  kg_per_m2: number; thickness_m: number; aspect_ratio: number;
  /** Body-mounted panels only: area cap = factor x (bus hardware volume, m3)^(2/3). */
  body_area_factor?: number;
}
export interface Truss extends Sourced {
  id: string; name: string; width_m: number; bay_m: number;
  longeron_od_mm: number; longeron_wall_mm: number; e_gpa: number; density_kg_m3: number;
  allowable_mpa: number; bracing_factor: number; usd_per_kg: number;
}
export interface Battery extends Sourced {
  id: string; name: string;
  cell_wh_per_kg: number; pack_wh_per_kg: number; wh_per_l: number;
  depth_of_discharge: number; round_trip: number;
  /** Capacity lost per 1,000 charge cycles (share of new). */
  fade_per_1000_cycles?: number;
}
export interface IslTerminal extends Sourced {
  id: string; name: string;
  gbps: number; mass_kg: number; power_w: number; volume_l: number;
  range_km: number; trl: number; dims_m: [number, number, number];
}
export interface Thruster extends Sourced {
  id: string; name: string;
  thrust_mn: number; isp_s: number; mass_kg: number;
  propellant_kg_per_l: number; tank_fraction: number;
}
export interface Launcher extends Sourced {
  id: string; name: string;
  payload_t: number; usable_volume_m3: number;
  fairing_diameter_m: number; fairing_height_m: number;
  usd_per_kg: number; launches_per_year: number;
}
export interface Host extends Sourced {
  id: string; name: string;
  kw_per_gpu: number; kg_per_gpu: number; l_per_gpu: number; usd_per_gpu: number; cpus_per_gpu: number;
}
export interface Pmad extends Sourced {
  id: string; name: string; efficiency: number; kg_per_kw: number; l_per_kw: number; usd_per_kw: number;
}
export interface Adcs extends Sourced {
  id: string; name: string; momentum_nms: number; mass_kg: number; power_w: number; volume_l: number; price_usd: number;
}
export interface Avionics extends Sourced {
  id: string; name: string; mass_kg: number; power_w: number; volume_l: number; price_usd: number;
}
export interface Downlink extends Sourced {
  id: string; name: string; gbps: number; mass_kg: number; power_w: number; volume_l: number; price_usd: number;
}
/** An AI model to train. Training only: the site no longer models inference. */
export interface Model extends Sourced {
  id: string; name: string; kind: "training";
  developer: string; released: string; open_weights: boolean;
  params_t: number; active_fraction: number; tokens_t: number;
  /** Training memory per parameter (weights, gradients, optimiser states). */
  bytes_per_param: number; mfu: number;
  /** Share of the training FLOPs run in FP4 (the rest in FP8). */
  fp4_fraction: number;
  architecture: string; attention: string; context_k: number; precision: string; optimizer: string;
}
/** Kept for older code paths: a workload is a model to train. */
export type Workload = Model;

export interface Catalog {
  version: string;
  sources: Record<string, { title: string; url: string | null; date: string }>;
  physics: {
    solar_constant_w_m2: number; stefan_boltzmann: number;
    earth_radius_km: number; mu_km3_s2: number; j2: number; g0: number;
    seconds_per_year: number;
    thermal_environment: { earth_ir_w_m2: number; albedo: number; albedo_orbit_factor: Record<string, number>; absorbed_scale: number } & Sourced;
    atmosphere: { points: [number, number][] } & Sourced;
    drag: { cd: number; frontal_area_fraction: number } & Sourced;
    debris_flux_1_10cm_per_km2_yr: { points: [number, number][] } & Sourced;
    debris_lethality: { specific_energy_j_per_g: number; impact_velocity_km_s: number; projectile_density_kg_m3: number; size_exponent: number } & Sourced;
  };
  gpus: Gpu[]; solar: Solar[]; radiators: Radiator[]; batteries: Battery[];
  isl_terminals: IslTerminal[]; thrusters: Thruster[]; launchers: Launcher[];
  hosts: Host[]; pmad: Pmad[]; adcs: Adcs[]; avionics: Avionics[]; downlinks: Downlink[];
  models: Model[];
  thermal_loop: {
    kg_per_kw_heat: number; l_per_kw_heat: number; chip_to_radiator_dt_k: number; radiator_panel_efficiency: number;
    pump_w_per_kw_heat: number; usd_per_kw_heat: number;
  } & Sourced;
  power: { safe_mode_reserve_h: number } & Sourced;
  /** Modular station: truss, power bus, fluid lines, docking, launch loads (Assemble page). */
  assembly: {
    trusses: Truss[];
    power_bus: { voltage_v: number; current_density_a_mm2: number; conductor_resistivity_ohm_m: number; conductor_density_kg_m3: number; harness_factor: number } & Sourced;
    fluid_lines: {
      fluid: string; cp_j_kg_k: number; density_kg_m3: number; delta_t_k: number; velocity_m_s: number;
      tube_wall_mm: number; tube_density_kg_m3: number; friction_factor: number; pump_efficiency: number;
    } & Sourced;
    docking: { mechanism_kg: number; closing_velocity_m_s: number; lateral_velocity_m_s: number; berthing_velocity_m_s: number; stroke_m: number } & Sourced;
    launch_loads: { axial_g: number; lateral_g: number } & Sourced;
    module_structure_factor: number;
    module_gap_m: number;
  } & Sourced;
  /** Time-domain test (Test in orbit page). */
  mission: {
    heat_capacity_j_kg_k: number; compute_thermal_share: number; eclipse_absorbed_fraction: number;
    reentry_altitude_km: number; step_s: number;
  } & Sourced;
  adcs_model: { cp_cg_offset_fraction: number; srp_n_m2: number; margin: number; gg_error_deg: number } & Sourced;
  structure: { factor_on_rest: number; l_per_kw_compute: number; stowed_fill_factor: number } & Sourced;
  networking: {
    sync_gbps_per_gpu: number; batch_tokens_m: number; diloco_sync_steps: number; diloco_bits: number; grad_bits: number; dp_comm_window: number;
    inference_gbps_per_gpu: number; diloco_efficiency: number; diloco_replica_penalty?: number;
    /** SparseLoCo outer gradients: bits sent per parameter per sync (top 3 %, 2-bit, with indices). */
    sparseloco_bits_per_param: number;
    /** Model split in pipeline stages across nodes (MODEL.md §31). */
    pipeline: { d_model_coeff: number; act_bits: number; comm_window: number; microbatches: number; compression_keep: number; compressed_efficiency: number };
    /** MFU vs. size of the synchronous group (MODEL.md §29). */
    mfu_scale: { ref_gpus: number; per_doubling: number; min: number; max: number };
  } & Sourced;
  economics: {
    bus_usd_per_kg: number; opex_fraction_per_year: number; availability: number;
    ground_usd_per_mw_20y: number; space_bcg_usd_per_mw_20y: number;
    /** Years after which the GPUs are economically obsolete: a longer life is not amortised. */
    economic_life_years: number;
  } & Sourced;
  /** Wear over the lifetime (engine/reliability.ts). */
  reliability: {
    gpu: { failures_per_year: number; ref_junction_k: number; activation_ev: number; cold_spare_factor: number };
    latchup: { per_gpu_year_unprotected: number; protection_coverage: number; inclination_factor: [number, number][] };
    isl_failures_per_year: number;
    steps_per_life: number;
    maintenance: {
      robots_per_mw: number; min_robots: number; robot_mass_kg: number; robot_usd: number;
      robot_failures_per_year: number; resupply_per_year: number; packaging_mass_fraction: number;
    };
    thermal_cycling: { ref_cycles: number; ref_dt_k: number; exponent: number };
    atomic_oxygen: { o_mass_fraction: number; erosion_yield_cm3_per_atom: number; protected_yield_fraction: number; film_um: number; max_eroded_fraction: number };
    radiator_coating: { alpha_bol: number; alpha_eol: number; sun_view_fraction: Record<string, number> };
  } & Sourced;
  radiation: {
    environment: RadiationEnvironment;
    inherent_shielding_mm_al: number; shield_density_kg_m3: number; design_margin: number;
    solar_cells: {
      cover_mm_al: number; ref_altitude_km: number; ref_inclination_deg: number;
      exponent: number; max_degradation_per_year: number;
    };
    training: { checkpoint_s: number; restart_s: number; step_s: number; uecc_restart_fraction: number };
  } & Sourced;
  /** Rules shared by both engines and the three searches (readiness modes, constraint kinds). */
  uncertainty: Uncertainty;
  rules: Rules;
  limits: {
    min_first_mode_hz: number; max_solar_wings?: number; max_deployed_area_heritage_m2: number; min_cluster_spacing_spans?: number;
    max_propellant_fraction: number; max_expected_debris_hits_lifetime: number;
    /** Share of the GPUs that must still work at end of life. */
    min_eol_capacity: number;
    max_latchup_per_gpu_year: number;
    /** Solder fatigue damage (Miner's sum) allowed over the life. */
    max_cycling_damage: number;
    station: {
      iss_mass_t: number; truss: string; joint_ei_factor: number; min_truss_mode_hz: number;
      max_modules_lost_per_year: number; structure_overhead: number;
    };
  } & Sourced;
}

/** Orbit-averaged trapped-particle tables, generated by engine/tools/radiation_tables.py. */
export interface RadiationEnvironment {
  altitudes_km: number[]; inclinations_deg: number[]; thickness_mm_al: number[];
  /** [inclination][altitude][thickness], rad(Si)/year */
  proton_rad_per_yr: number[][][];
  electron_rad_per_yr: number[][][];
  /** [inclination][altitude] */
  saa_share_proton_50mev: number[][];
  proton_flux_50mev_cm2_s: number[][];
}

export type OrbitKind = "sso_dawn_dusk" | "inclined";

export interface SatelliteDesign {
  gpu: string; gpu_count: number; shielding_kg_per_gpu: number;
  solar: string; solar_wings: number;
  radiator: string; radiator_temp_k: number;
  battery: string; eclipse_load_fraction: number;
  isl: string; isl_count: number;
  thruster: string; thruster_count: number; extra_dv_m_s: number;
  orbit: OrbitKind; altitude_km: number; inclination_deg: number; beta_worst_deg: number;
  lifetime_years: number; launcher: string;
  // ---- Bill of materials, v2. Every field is optional: left out (or null) means
  // "size it for me", the way v1 did. Set it and the engine checks it instead.
  /** Host part (CPUs, switches); default: the accelerator's own. */
  host?: string;
  pmad?: string;
  avionics?: string;
  downlink?: string; downlink_count?: number;
  adcs?: string; adcs_count?: number | null;
  /** Installed solar array at beginning of life, kW. */
  solar_kw?: number | null;
  /** Installed radiator area (planform), m². */
  radiator_m2?: number | null;
  /** Installed battery energy, kWh. */
  battery_kwh?: number | null;
  // ---- Wear (v3). Left out: no spares, latch-up protection on, nobody services it.
  /** Powered-off spare GPUs, as a share of the working ones (0.2 = 20 % more GPUs on board). */
  spare_gpu_fraction?: number;
  /** Current-limit cutoff that stops a heavy-ion latch-up before it burns the chip. */
  latchup_protection?: boolean;
  /** "robotic": robots swap failed GPUs, resupplied a few times a year; "none": disposable. */
  maintenance?: "none" | "robotic";
}

/** How the nodes train together: synchronous data parallel, DiLoCo, SparseLoCo, or a model split in compressed pipeline stages (MODEL.md §31). */
export type Strategy = "diloco" | "sync" | "sparseloco" | "pipeline";
export const STRATEGIES: Strategy[] = ["diloco", "sparseloco", "pipeline", "sync"];

export interface Scenario {
  id?: string; name?: string; description?: string;
  satellite: SatelliteDesign;
  node: { type: "satellite" | "station"; cells: number };
  fleet: { layout: "walker" | "cluster"; planes: number; per_plane: number; phasing: number; cluster_spacing_km: number };
  /** Id of the model to train (catalogue `models`). */
  workload: string;
  strategy: Strategy;
  budget_usd: number;
  deploy_years: number;
  /** Funded renewals of the whole fleet at end of life (default 0): each one buys and launches it again,
   *  and extends the window a training run may use by one lifetime. */
  renewals?: number;
}

export type LimitGroup = "launch" | "structure" | "thermal" | "network" | "orbit" | "economics" | "workload" | "assembly" | "radiation" | "power" | "wear";

export interface Limit {
  id: string;
  label: string;
  group: LimitGroup;
  value: number;
  limit: number;
  unit: string;
  /** value / limit, oriented so that > 1 means the limit is exceeded. */
  ratio: number;
  /** true when the limit gets tighter as the design grows (used by the scaling search). */
  scales: boolean;
  detail: string;
  approx: boolean;
  /** soft = does not block in the default verdict mode (a marker); derived from `blocks`. */
  soft: boolean;
  /** What the limit is: a physical relation, a design threshold, a flight-experience marker or a programme constraint. */
  kind: ConstraintKind;
  /** Verdict modes in which a ratio above 1 blocks the design. */
  blocks: VerdictMode[];
  /** A count allowed up to its value (8 wings): reaching it is not being near a limit. */
  cap: boolean;
}

export type ConstraintKind = "physics" | "design" | "heritage" | "programme";
/** beyond_heritage = physics (the default); heritage = also nothing bigger than what has flown. */
export type VerdictMode = "beyond_heritage" | "heritage";
/** flown = every part works in orbit today; announced = adds qualified and announced flight hardware; prospective = adds ground products and design targets. */
export type ReadinessMode = "flown" | "announced" | "prospective";
export type ReadinessStatus = Evidence["status"];

export interface Rules {
  readiness: {
    default: ReadinessMode;
    order: ReadinessMode[];
    modes: Record<ReadinessMode, { statuses: ReadinessStatus[]; en: string; fr: string; about: string; about_fr: string }>;
    parts: string[];
    systems: string[];
    not_filtered: Record<string, string>;
    exclude_from_search: string[];
    exclude_why: string;
  };
  verdict_modes: Record<VerdictMode, { en: string; fr: string; about: string; about_fr: string }>;
  constraint_kinds: Record<ConstraintKind, { blocks: VerdictMode[]; en: string; fr: string; about: string; about_fr: string }>;
  /** Kind of each limit id; blocks/why only where a limit differs from its kind. */
  limits: Record<string, { kind: ConstraintKind; blocks?: VerdictMode[]; cap?: boolean; why?: string; why_fr?: string }>;
  /** Provenance of each value: the five statuses and the default rule (engine/provenance.ts). */
  provenance: {
    order: ProvenanceStatus[];
    statuses: Record<ProvenanceStatus, { en: string; fr: string; about: string; about_fr: string }>;
    approx: ProvenanceStatus;
    custom: ProvenanceStatus;
    by_evidence: Record<ReadinessStatus, ProvenanceStatus>;
    by_section: Record<string, ProvenanceStatus>;
    fallback: ProvenanceStatus;
    skip: string[];
  };
}

/** A known orbital AI-compute project (data/projects.json). */
export interface Project {
  id: string; name: string; company: string; country: string;
  status: "flying" | "licensed" | "planned" | "concept";
  first_launch: string; planned: string;
  /** What the company or the press published, as free text per field. */
  published: Record<string, string | number>;
  summary: string;
  /** How this project rebuilt the design from catalogue parts (null = not modelled). */
  reconstruction: string | null;
  sources: string[];
  design: Scenario | null;
}

/** One uncertain figure as a multiplier on the catalogue (catalog.uncertainty). */
export interface UncertainKnob {
  id: string;
  en: string;
  fr: string;
  note: string;
  note_fr: string;
  /** Plausible range today (sensitivity chart, Monte-Carlo). */
  low: number;
  high: number;
  /** The Assumptions sheet's slider range. */
  slider: [number, number];
  /** Catalogue values it scales: `list[]` every item, `*_suffix` every key ending so, digits an index. */
  /** `weight`: key of a number on the target's own object; the multiplier is raised to it (per-part spread). */
  targets: { path: string; op: "mul" | "div"; weight?: string }[];
}

export interface Uncertainty {
  distribution: "log_triangular";
  knobs: UncertainKnob[];
  /** Knobs sharing a latent normal factor: z = λ·g + √(1 − λ²)·e. */
  groups: { id: string; en: string; fr: string; about: string; about_fr: string; loadings: Record<string, number> }[];
}

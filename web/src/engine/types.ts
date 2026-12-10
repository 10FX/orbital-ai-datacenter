// Types shared by the engine and the UI. Field names mirror data/catalog.json
// and the Python engine (engine/src/orbitalsim) so results can be cross-checked.

export interface Sourced {
  approx?: string[];
  sources?: string[];
  notes?: string;
}

export interface Gpu extends Sourced {
  id: string; name: string;
  power_kw: number; mass_kg: number; stowed_l: number;
  pflops_fp8: number; pflops_fp4: number; hbm_gb: number;
  price_usd: number; t_junction_max_k: number; gpus_per_rack: number;
}
export interface Solar extends Sourced {
  id: string; name: string;
  efficiency: number; packing: number; w_per_kg: number; kw_per_m3_stowed: number;
  degradation_per_year: number; usd_per_w: number;
  aspect_ratio: number; ref_wing_length_m: number; ref_first_mode_hz: number;
}
export interface Radiator extends Sourced {
  id: string; name: string;
  faces: number; emissivity: number; absorbed_w_m2_per_face: number;
  kg_per_m2: number; thickness_m: number; aspect_ratio: number;
}
export interface Battery extends Sourced {
  id: string; name: string;
  cell_wh_per_kg: number; pack_wh_per_kg: number; wh_per_l: number;
  depth_of_discharge: number; round_trip: number;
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
export interface Workload extends Sourced {
  id: string; name: string; kind: "training" | "inference";
  params_t: number; active_fraction: number; tokens_t: number;
  bytes_per_param: number; mfu: number;
}

export interface Catalog {
  version: string;
  sources: Record<string, { title: string; url: string | null }>;
  physics: {
    solar_constant_w_m2: number; stefan_boltzmann: number;
    earth_radius_km: number; mu_km3_s2: number; j2: number; g0: number;
    seconds_per_year: number;
    atmosphere: { rho_ref_kg_m3: number; h_ref_km: number; scale_height_km: number } & Sourced;
    drag: { cd: number; frontal_area_fraction: number } & Sourced;
    debris_flux_1_10cm_per_km2_yr: { points: [number, number][] } & Sourced;
  };
  gpus: Gpu[]; solar: Solar[]; radiators: Radiator[]; batteries: Battery[];
  isl_terminals: IslTerminal[]; thrusters: Thruster[]; launchers: Launcher[];
  workloads: Workload[];
  thermal_loop: { kg_per_kw_heat: number; l_per_kw_heat: number; chip_to_radiator_dt_k: number } & Sourced;
  power: { pmad_efficiency: number; housekeeping_fraction: number; safe_mode_reserve_h: number } & Sourced;
  structure: { factor_on_rest: number; l_per_kw_compute: number; stowed_fill_factor: number } & Sourced;
  networking: {
    sync_gbps_per_gpu: number; diloco_gbps_per_node: number;
    inference_gbps_per_gpu: number; diloco_efficiency: number; diloco_replica_penalty?: number;
  } & Sourced;
  economics: {
    bus_usd_per_kg: number; opex_fraction_per_year: number; availability: number;
    ground_usd_per_mw_20y: number; space_bcg_usd_per_mw_20y: number;
  } & Sourced;
  limits: {
    min_first_mode_hz: number; max_deployed_area_heritage_m2: number; min_cluster_spacing_spans?: number;
    max_propellant_fraction: number; max_expected_debris_hits_lifetime: number;
    station: {
      iss_mass_t: number; max_rigid_span_m: number;
      max_debris_hits_per_year: number; structure_overhead: number;
    };
  } & Sourced;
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
}

export interface Scenario {
  id?: string; name?: string; description?: string;
  satellite: SatelliteDesign;
  node: { type: "satellite" | "station"; cells: number };
  fleet: { layout: "walker" | "cluster"; planes: number; per_plane: number; phasing: number; cluster_spacing_km: number };
  workload: string;
  strategy: "diloco" | "sync";
  budget_usd: number;
  deploy_years: number;
}

export type LimitGroup = "launch" | "structure" | "thermal" | "network" | "orbit" | "economics" | "workload" | "assembly";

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
  /** soft = "beyond experience / to watch", hard = physics or hardware says no. */
  soft: boolean;
}

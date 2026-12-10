// Radiation environment and its effects: total dose, single-event effects, solar-cell wear, restarts.
// TypeScript twin of engine/src/orbitalsim/radiation.py (see that file and docs/MODEL.md for the method).
import type { Catalog, Gpu, RadiationEnvironment, SatelliteDesign } from "./types";

const FLOOR = 1e-3; // rad/year

function bracket(grid: number[], x: number): [number, number] {
  if (x <= grid[0]) return [0, 0];
  if (x >= grid[grid.length - 1]) return [grid.length - 2, 1];
  let i = 0;
  while (i + 1 < grid.length && grid[i + 1] <= x) i++;
  return [i, (x - grid[i]) / (grid[i + 1] - grid[i])];
}

function foldInc(inc: number): number {
  return Math.min(inc, 180 - inc);
}

function interp3(table: number[][][], env: RadiationEnvironment, alt: number, inc: number, t: number): number {
  const [ii, wi] = bracket(env.inclinations_deg, foldInc(inc));
  const [ia, wa] = bracket(env.altitudes_km, alt);
  const [it, wt] = bracket(env.thickness_mm_al, t);
  let acc = 0;
  for (const [di, fi] of [[0, 1 - wi], [1, wi]]) {
    for (const [da, fa] of [[0, 1 - wa], [1, wa]]) {
      for (const [dt, ft] of [[0, 1 - wt], [1, wt]]) {
        const w = fi * fa * ft;
        if (w > 0) acc += w * Math.log(Math.max(FLOOR, table[ii + di][ia + da][it + dt]));
      }
    }
  }
  return Math.exp(acc);
}

function interp2(table: number[][], env: RadiationEnvironment, alt: number, inc: number): number {
  const [ii, wi] = bracket(env.inclinations_deg, foldInc(inc));
  const [ia, wa] = bracket(env.altitudes_km, alt);
  let acc = 0;
  for (const [di, fi] of [[0, 1 - wi], [1, wi]]) {
    for (const [da, fa] of [[0, 1 - wa], [1, wa]]) acc += fi * fa * table[ii + di][ia + da];
  }
  return acc;
}

/** Trapped-particle dose rates in silicon, rad/year, behind `thicknessMm` of aluminium. */
export function doseRate(altitudeKm: number, inclinationDeg: number, thicknessMm: number, cat: Catalog) {
  const env = cat.radiation.environment;
  let p = interp3(env.proton_rad_per_yr, env, altitudeKm, inclinationDeg, thicknessMm);
  let e = interp3(env.electron_rad_per_yr, env, altitudeKm, inclinationDeg, thicknessMm);
  if (p <= FLOOR * 1.0001) p = 0;
  if (e <= FLOOR * 1.0001) e = 0;
  return { proton: p, electron: e, total: p + e };
}

/** Aluminium-equivalent thickness around the compute, from the shielding mass per GPU. */
export function shieldThicknessMm(d: SatelliteDesign, gpu: Gpu, cat: Catalog) {
  const R = cat.radiation;
  const hostId = d.host ?? gpu.host;
  const hostL = cat.hosts.find((h) => h.id === hostId)?.l_per_gpu ?? 0;
  const n = Math.max(1, Math.min(d.gpu_count, gpu.gpus_per_rack));
  const volumeM3 = (n * (gpu.stowed_l + hostL)) / 1000;
  const areaPerGpu = (6 * volumeM3 ** (2 / 3)) / n;
  const added = (d.shielding_kg_per_gpu / (areaPerGpu * R.shield_density_kg_m3)) * 1000;
  return { area_per_gpu_m2: areaPerGpu, added_mm: added, total_mm: added + R.inherent_shielding_mm_al };
}

/** Yearly array power loss, scaled from the catalogue value by the dose behind the cover glass. */
export function solarDegradation(basePerYear: number, altitudeKm: number, inclinationDeg: number, cat: Catalog): number {
  const S = cat.radiation.solar_cells;
  const here = doseRate(altitudeKm, inclinationDeg, S.cover_mm_al, cat).total;
  const ref = doseRate(S.ref_altitude_km, S.ref_inclination_deg, S.cover_mm_al, cat).total;
  return Math.min(S.max_degradation_per_year, basePerYear * (here / ref) ** S.exponent);
}

export interface RadiationEffects {
  shield_mm: number; shield_added_mm: number;
  dose_rad_per_yr: number; proton_rad_per_yr: number; electron_rad_per_yr: number;
  lifetime_krad: number; design_krad: number; tid_tolerance_krad: number; tid_life_years: number;
  saa_share: number; sdc_per_gpu_yr: number; uecc_per_gpu_yr: number; interrupts_per_gpu_yr: number;
}

export function radiationEffects(d: SatelliteDesign, gpu: Gpu, inclinationDeg: number, cat: Catalog): RadiationEffects {
  const R = cat.radiation;
  const shield = shieldThicknessMm(d, gpu, cat);
  const rate = doseRate(d.altitude_km, inclinationDeg, shield.total_mm, cat);
  const see = gpu.see;
  const p = rate.proton;
  const sdc = p / see.sdc_rad_per_event;
  const uecc = p / see.hbm_uecc_rad_per_event;
  const crash = p / see.chip_crash_rad_per_event;
  const host = (see.hosts_per_gpu * p) / see.host_sefi_rad_per_event;
  const interrupts = uecc * R.training.uecc_restart_fraction + crash + host;
  const lifetimeKrad = (rate.total * d.lifetime_years) / 1000;
  return {
    shield_mm: shield.total_mm,
    shield_added_mm: shield.added_mm,
    dose_rad_per_yr: rate.total,
    proton_rad_per_yr: p,
    electron_rad_per_yr: rate.electron,
    lifetime_krad: lifetimeKrad,
    design_krad: lifetimeKrad * R.design_margin,
    tid_tolerance_krad: gpu.tid_tolerance_krad,
    tid_life_years: rate.total > 0 ? (gpu.tid_tolerance_krad * 1000) / (rate.total * R.design_margin) : Infinity,
    saa_share: interp2(R.environment.saa_share_proton_50mev, R.environment, d.altitude_km, inclinationDeg),
    sdc_per_gpu_yr: sdc,
    uecc_per_gpu_yr: uecc,
    interrupts_per_gpu_yr: interrupts,
  };
}

export interface RestartWaste {
  interrupts_per_day: number; sdc_per_day: number; waste: number; goodput: number; marginal: number;
}

/** Share of time lost to radiation-induced restarts in one failure domain (Young's optimal checkpointing). */
export function restartWaste(domainGpus: number, rad: RadiationEffects, cat: Catalog, kind: "training" | "inference" = "training"): RestartWaste {
  const T = cat.radiation.training;
  const sec = cat.physics.seconds_per_year;
  const lam = (domainGpus * rad.interrupts_per_gpu_yr) / sec;
  const lamSdc = (domainGpus * rad.sdc_per_gpu_yr) / sec;
  let waste: number;
  let marginal: number;
  if (kind === "training") {
    const a = Math.sqrt(2 * T.checkpoint_s * lam);
    const b = lam * T.restart_s + lamSdc * T.step_s;
    waste = a + b;
    marginal = 1.5 * a + 2 * b;
  } else {
    waste = lam * T.restart_s;
    marginal = 2 * waste;
  }
  return {
    interrupts_per_day: lam * 86400,
    sdc_per_day: lamSdc * 86400,
    waste: Math.min(1, waste),
    goodput: Math.max(0, 1 - waste),
    marginal,
  };
}

// Validation bench: the engine recomputes real spacecraft, and each result is set
// against what was measured or published. Nothing here tunes the engine: a gap is
// shown as it is, so the reader knows where the simulator is optimistic.
import { catalog, find, projects } from "../engine/catalog";
import { orbitInfo } from "../engine/orbit";
import { evaluateSatellite } from "../engine/satellite";
import type { SatelliteDesign } from "../engine/types";

export type Basis = "measured" | "announced";
export type Verdict = "match" | "calibrated" | "optimistic" | "pessimistic";

export interface Benchmark {
  id: string;
  basis: Basis;
  craft: string;
  title: [en: string, fr: string];
  unit: string;
  digits: number;
  /** What was measured or published. */
  reality: number;
  realityNote: [en: string, fr: string];
  /** Same quantity, computed by the engine. */
  model: () => number;
  modelNote: [en: string, fr: string];
  /** Relative gap still counted as a match. */
  tolerance: number;
  /** Does a higher model value make the design look better than it is? */
  higherIsOptimistic: boolean;
  /** The catalogue was fitted on this case: agreement here is by construction, not a test. */
  calibrated?: boolean;
  /** What the gap means, or why it is fine. */
  reading: [en: string, fr: string];
  sources: string[];
}

export interface BenchResult extends Benchmark {
  value: number;
  /** model / reality - 1 */
  gap: number;
  verdict: Verdict;
}

const design = (id: string): SatelliteDesign => {
  const d = projects.find((p) => p.id === id)?.design;
  if (!d) throw new Error(`project ${id} has no design`);
  return { ...d.satellite };
};

// ISS radiators (NASA ATCS overview): six ORUs of 23.3 m x 3.4 m, 1,122.64 kg each, 70 kW in all.
const ISS_RAD_AREA = 6 * 23.3 * 3.4;
const ISS_RAD_KW = 70;
const ISS_RAD_MASS = 6 * 1122.64;
// The ammonia leaves the radiators at ~2.8 °C (supply set point); the panels average a little warmer.
const ISS_RAD_T = 280;
// iROSA: >28 kW at beginning of life on a 19 m x 6 m wing.
const IROSA_KW = 28;
const IROSA_M2 = 19 * 6;
// ISS orbit on 9 Dec. 2026 (CelesTrak): semi-major axis and period.
const ISS_A_KM = 6795.4;
const ISS_PERIOD_MIN = 92.915;

/** Engine radiator flux (W per m2 of panel) at a given panel temperature. */
function radiatorFlux(tempK: number): number {
  const d: SatelliteDesign = { ...design("starcloud_1"), radiator: "honeycomb_2s", radiator_temp_k: tempK, radiator_m2: null };
  const r = evaluateSatellite(d, catalog);
  return (r.thermal.heat_kw * 1000) / r.thermal.radiator_area_m2;
}

export const BENCHMARKS: Benchmark[] = [
  {
    id: "iss_period", basis: "measured", craft: "ISS",
    title: ["Orbital period", "Période orbitale"], unit: "min", digits: 2,
    reality: ISS_PERIOD_MIN,
    realityNote: ["Tracked orbit, 9 Dec. 2026", "Orbite suivie, 9 déc. 2026"],
    model: () => orbitInfo(ISS_A_KM - catalog.physics.earth_radius_km, "inclined", 51.63, 0, catalog).period_min,
    modelNote: ["Circular orbit at the same mean altitude", "Orbite circulaire à la même altitude moyenne"],
    tolerance: 0.01, higherIsOptimistic: false,
    reading: ["The orbit geometry (period, speed, eclipse) rests on Kepler's law and matches the tracked station.", "La géométrie de l'orbite (période, vitesse, éclipse) repose sur la loi de Kepler et colle à la station suivie."],
    sources: ["celestrak_iss"],
  },
  {
    id: "iss_radiator_flux", basis: "measured", craft: "ISS",
    title: ["Heat rejected per m² of radiator", "Chaleur rejetée par m² de radiateur"], unit: "W/m²", digits: 0,
    reality: (ISS_RAD_KW * 1000) / ISS_RAD_AREA,
    realityNote: ["70 kW on six 23.3 m x 3.4 m two-sided panels", "70 kW sur six panneaux double face de 23,3 m x 3,4 m"],
    model: () => radiatorFlux(ISS_RAD_T),
    modelNote: ["Two-sided panel at 280 K, sunlight and Earth glow subtracted", "Panneau double face à 280 K, soleil et rayonnement terrestre déduits"],
    tolerance: 0.25, higherIsOptimistic: true,
    reading: [
      "Close. The result is very sensitive to panel temperature near 280 K (about 85 to 175 W/m² between 275 and 285 K), and much less at the 350 K the AI satellites use.",
      "Proche. Vers 280 K le résultat dépend beaucoup de la température des panneaux (environ 85 à 175 W/m² entre 275 et 285 K), bien moins aux 350 K des satellites d'IA.",
    ],
    sources: ["nasa_atcs"],
  },
  {
    id: "iss_radiator_mass", basis: "measured", craft: "ISS",
    title: ["Radiator mass per m²", "Masse de radiateur par m²"], unit: "kg/m²", digits: 1,
    reality: ISS_RAD_MASS / ISS_RAD_AREA,
    realityNote: ["1,123 kg per 79 m² panel, deployment mechanism included", "1 123 kg par panneau de 79 m², mécanisme de déploiement compris"],
    model: () => find(catalog.radiators, "honeycomb_2s").kg_per_m2,
    modelNote: ["Modern honeycomb target used by most designs", "Cible nid d'abeille moderne utilisée par la plupart des designs"],
    tolerance: 0.25, higherIsOptimistic: false,
    reading: [
      "The modern honeycomb panel most designs use is a target almost 3x lighter than the ISS radiators. Nothing that light has flown at this size, so it is now marked TRL 5. The ISS panels (14.2 kg/m², flown) are in the catalogue too, and the optimiser's flight-proven search only uses radiators that have flown.",
      "Le panneau nid d'abeille moderne qu'utilisent la plupart des designs est une cible presque 3 fois plus légère que les radiateurs de l'ISS. Rien d'aussi léger n'a volé à cette taille : il est désormais classé TRL 5. Les panneaux de l'ISS (14,2 kg/m², ont volé) sont aussi au catalogue, et la recherche « éprouvé en vol » de l'optimiseur n'utilise que des radiateurs qui ont volé.",
    ],
    sources: ["nasa_atcs", "turyshev"],
  },
  {
    id: "irosa_power_density", basis: "measured", craft: "iROSA (ISS)",
    title: ["Solar power per m² of wing", "Puissance solaire par m² d'aile"], unit: "W/m²", digits: 0,
    reality: (IROSA_KW * 1000) / IROSA_M2,
    realityNote: [">28 kW at beginning of life on a 19 m x 6 m wing", "Plus de 28 kW en début de vie sur une aile de 19 m x 6 m"],
    model: () => {
      const r = evaluateSatellite({ ...design("starcloud_1"), solar: "iii_v_rollout" }, catalog);
      return (r.power.array_bol_kw * 1000) / r.area_m2.solar;
    },
    modelNote: ["Same III-V cells on a roll-out wing, beginning of life", "Mêmes cellules III-V sur aile déroulable, début de vie"],
    tolerance: 0.25, higherIsOptimistic: true, calibrated: true,
    reading: [
      "Calibrated on iROSA in Dec. 2026. The engine used to count ~1.5x more power per m² of wing, leaving out cell heating, the booms and the gaps between cells. Wings are now ~1.5x larger, and the stiffness limit of one satellite fell from ~210 to ~140 kW.",
      "Calé sur iROSA en déc. 2026. Le moteur comptait environ 1,5 fois plus de puissance par m² d'aile, en oubliant l'échauffement des cellules, les mâts et les espaces entre cellules. Les ailes sont désormais ~1,5 fois plus grandes, et la limite de rigidité d'un satellite est passée de ~210 à ~140 kW.",
    ],
    sources: ["nasa_irosa", "americaspace_irosa"],
  },
  {
    id: "starcloud1_mass", basis: "measured", craft: "Starcloud-1",
    title: ["Satellite mass with one H100", "Masse du satellite avec un H100"], unit: "kg", digits: 0,
    reality: 60,
    realityNote: ["Flying since Nov. 2025, ~1 kW array", "En vol depuis nov. 2025, ~1 kW de panneaux"],
    model: () => evaluateSatellite({ ...design("starcloud_1"), solar_kw: 1 }, catalog).mass_kg.total,
    modelNote: ["Reconstructed design with the published 1 kW array", "Design reconstruit avec le 1 kW de panneaux publié"],
    tolerance: 0.3, higherIsOptimistic: false,
    reading: [
      "The engine is built for 100 kW-class satellites: below a few kW, its fixed parts (downlink, avionics, 25 % structure) weigh too much. It errs on the safe side.",
      "Le moteur est fait pour des satellites de classe 100 kW : sous quelques kW, ses pièces fixes (liaison sol, avionique, 25 % de structure) pèsent trop. Il se trompe du côté prudent.",
    ],
    sources: ["starcloud_1", "starcloud_1_power"],
  },
  {
    id: "suncatcher_tpus", basis: "measured", craft: "Suncatcher M1",
    title: ["TPUs that can run at once on ~1 kW", "TPU qui tournent en même temps sur ~1 kW"], unit: "TPU", digits: 1,
    reality: 1,
    realityNote: ["Google: one TPU at a time, in 15-20 min bursts", "Google : un TPU à la fois, par périodes de 15-20 min"],
    model: () => {
      const d = { ...design("suncatcher_m1"), solar_kw: 1 };
      const r = evaluateSatellite(d, catalog);
      return d.gpu_count * Math.min(1, r.power.supply_ratio);
    },
    modelNote: ["Share of the four TPUs and their host the array can feed", "Part des quatre TPU et de leur hôte que les panneaux peuvent alimenter"],
    tolerance: 0.5, higherIsOptimistic: true,
    reading: [
      "Power alone would allow ~1.4 TPUs. Google runs one, in bursts, because its radiators saturate: heat build-up over time is not modelled yet.",
      "L'énergie seule permettrait ~1,4 TPU. Google en fait tourner un, par à-coups, car ses radiateurs saturent : l'accumulation de chaleur dans le temps n'est pas encore modélisée.",
    ],
    sources: ["suncatcher_m1"],
  },
  {
    id: "ai1_radiator", basis: "announced", craft: "SpaceX AI1",
    title: ["Radiator area for ~140 kW", "Surface de radiateur pour ~140 kW"], unit: "m²", digits: 0,
    reality: 110,
    realityNote: ["Announced design, 120-150 kW", "Design annoncé, 120-150 kW"],
    model: () => evaluateSatellite({ ...design("spacex_ai1"), radiator_m2: null }, catalog).thermal.radiator_area_m2,
    modelNote: ["One GB300 NVL72 rack, two-sided panels at 350 K", "Une baie GB300 NVL72, panneaux double face à 350 K"],
    tolerance: 0.25, higherIsOptimistic: false,
    reading: [
      "The engine needs about a third more radiator than SpaceX announces: SpaceX may run its panels hotter or size them for the 120 kW average. It is an announcement, not a measurement.",
      "Le moteur demande environ un tiers de radiateur en plus que l'annonce de SpaceX : SpaceX fait peut-être tourner ses panneaux plus chauds, ou les dimensionne pour la moyenne de 120 kW. C'est une annonce, pas une mesure.",
    ],
    sources: ["spacex_ai1"],
  },
];

export function runBench(list: Benchmark[] = BENCHMARKS): BenchResult[] {
  return list.map((b) => {
    const value = b.model();
    const gap = value / b.reality - 1;
    const verdict: Verdict = Math.abs(gap) <= b.tolerance ? (b.calibrated ? "calibrated" : "match") : (gap > 0) === b.higherIsOptimistic ? "optimistic" : "pessimistic";
    return { ...b, value, gap, verdict };
  });
}

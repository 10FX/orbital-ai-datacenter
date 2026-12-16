// Validation bench: the engine recomputes real spacecraft, and each result is set
// against what was measured or published. Nothing here tunes the engine: a gap is
// shown as it is, so the reader knows where the simulator is optimistic.
import { catalog, find, projects } from "../engine/catalog";
import { orbitInfo, wingModeHz } from "../engine/orbit";
import { evaluateSatellite } from "../engine/satellite";
import type { SatelliteDesign } from "../engine/types";

export type Basis = "measured" | "announced" | "training";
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
// ROSA flight experiment (ISS, 2017): one 4.67 m x 1.67 m blanket, first bending ~0.40 Hz on orbit.
const ROSA_M2 = 4.67 * 1.67;
const ROSA_HZ = 0.4;
// ISS legacy wings: ~2,500 m2 of blankets over 8 wings; 2A wing measured on orbit at 0.060 Hz (out of plane).
const SAW_M2 = 2500 / 8;
const SAW_HZ = 0.06;
const modeOf = (areaM2: number) => {
  const solar = find(catalog.solar, "si_rollout");
  return wingModeHz(solar, Math.sqrt(areaM2 * solar.aspect_ratio));
};
// ISS orbit on 9 Dec. 2026 (CelesTrak): semi-major axis and period.
const ISS_A_KM = 6795.4;
const ISS_PERIOD_MIN = 92.915;

/** Engine radiator flux (W per m2 of panel) at a given panel temperature. */
function radiatorFlux(tempK: number): number {
  const d: SatelliteDesign = { ...design("starcloud_1"), radiator: "honeycomb_2s", radiator_temp_k: tempK, radiator_m2: null };
  const r = evaluateSatellite(d, catalog);
  return (r.thermal.heat_kw * 1000) / r.thermal.radiator_area_m2;
}

// ---- Training runs and links: the engine's training arithmetic against published runs.
/** Engine bandwidth (Gbit/s) for a model of `params` split over `sites`, with steps of `stepS` seconds. */
function engineSyncGbps(params: number, sites: number, stepS: number, diloco: boolean): number {
  const net = catalog.networking;
  const ring = (2 * (sites - 1)) / sites;
  return diloco
    ? (ring * params * net.diloco_bits) / 1e9 / (net.diloco_sync_steps * stepS)
    : (ring * params * net.grad_bits) / 1e9 / (stepS * net.dp_comm_window);
}
// Solar Open (Upstage, Jan. 2026): 12 B active params, 7,200 tokens/s per B200 after tuning. B200 dense FP8 peak 4.5 PFLOPS.
// No 2026 frontier report (DeepSeek V4, Kimi K3, Qwen4, Nemotron 3.5) publishes its GPU-hours.
const SOLAR_TPS = 7200;
const SOLAR_ACTIVE = 12e9;
const B200_FP8_PF = 4.5;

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
    modelNote: ["Two-sided panel at 280 K, end-of-life coating, sunlight and Earth glow subtracted", "Panneau double face à 280 K, revêtement en fin de vie, soleil et rayonnement terrestre déduits"],
    tolerance: 0.25, higherIsOptimistic: true,
    reading: [
      "Pessimistic since the radiators are sized for end of life: the aged coating absorbs ~16 W/m² more per face, which near 280 K removes a quarter of the net flux (with a fresh coating the model gives ~127 W/m², 14 % under). The ISS has flown its panels for 20 years at 70 kW, so the engine's 250 W/m² of absorbed light and Earth glow is on the safe side. At the 350 K the AI satellites use, the aged coating costs only ~4 % of area.",
      "Pessimiste depuis que les radiateurs sont dimensionnés en fin de vie : le revêtement vieilli absorbe ~16 W/m² de plus par face, ce qui vers 280 K enlève un quart du flux net (avec un revêtement neuf, le modèle donne ~127 W/m², 14 % en dessous). L'ISS fait voler ses panneaux depuis 20 ans à 70 kW : les 250 W/m² de soleil et de rayonnement terrestre absorbés du moteur sont donc prudents. Aux 350 K des satellites d'IA, le revêtement vieilli ne coûte que ~4 % de surface.",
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
    id: "rosa_first_mode", basis: "measured", craft: "ROSA (ISS, 2017)",
    title: ["First bending mode of a roll-out wing", "Premier mode de flexion d'une aile déroulable"], unit: "Hz", digits: 2,
    reality: ROSA_HZ,
    realityNote: ["4.67 m x 1.67 m flight wing, accelerometers and photogrammetry on orbit", "Aile de vol de 4,67 m x 1,67 m, accéléromètres et photogrammétrie en orbite"],
    model: () => modeOf(ROSA_M2),
    modelNote: ["Engine stiffness law for the same blanket area", "Loi de rigidité du moteur pour la même surface"],
    tolerance: 0.1, higherIsOptimistic: true, calibrated: true,
    reading: [
      "The reference point of the stiffness law since Dec. 2026. The law used to be 0.1 Hz at 12.5 m falling as 1/L², set on a design requirement rather than a flown wing.",
      "Le point de référence de la loi de rigidité depuis déc. 2026. La loi était 0,1 Hz à 12,5 m et baissait en 1/L², calée sur une exigence de conception et non sur une aile qui a volé.",
    ],
    sources: ["rosa_modal_2018"],
  },
  {
    id: "iss_wing_first_mode", basis: "measured", craft: "ISS 2A solar wing",
    title: ["First bending mode of an ISS-size wing", "Premier mode de flexion d'une aile de la taille de l'ISS"], unit: "Hz", digits: 3,
    reality: SAW_HZ,
    realityNote: ["On-orbit modal test, Dec. 2009, ~310 m² of blankets", "Essai modal en orbite, déc. 2009, ~310 m² de couvertures"],
    model: () => modeOf(SAW_M2),
    modelNote: ["Same law, extrapolated 6x in length from ROSA", "Même loi, extrapolée 6 fois en longueur depuis ROSA"],
    tolerance: 0.25, higherIsOptimistic: true,
    reading: [
      "Not fitted: the law predicts it from ROSA. The old 1/L² law gave ~0.013 Hz, ~5x too soft, which is why one satellite used to stop at ~140 kW. Real wings grow their booms with their size, so stiffness falls about as 1/L. The single satellite now stops on flight heritage (more wing than has ever flown) and the launcher, and its wings stay above 0.01 Hz up to a few MW.",
      "Non calé : la loi le prédit à partir de ROSA. L'ancienne loi en 1/L² donnait ~0,013 Hz, ~5 fois trop souple, d'où l'ancien mur d'un satellite à ~140 kW. Les vraies ailes grossissent leurs mâts avec leur taille, donc la rigidité baisse à peu près en 1/L. Le satellite seul s'arrête désormais sur l'expérience de vol (plus d'aile que jamais) et sur le lanceur, et ses ailes restent au-dessus de 0,01 Hz jusqu'à quelques MW.",
    ],
    sources: ["iss_saw_modal_2010", "rosa_modal_2018"],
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
  {
    id: "solar_open_throughput", basis: "training", craft: "Solar Open 102B (2026)",
    title: ["Training tokens per second per GPU", "Tokens d'entraînement par seconde et par GPU"], unit: "tok/s", digits: 0,
    reality: SOLAR_TPS,
    realityNote: ["MoE 102 B (12 B active), 19.7 T tokens on 480 B200, FP8 + BF16, measured after tuning (Jan. 2026 report)", "MoE 102 Md (12 Md actifs), 19,7 T tokens sur 480 B200, FP8 + BF16, mesuré après réglage (rapport de janv. 2026)"],
    model: () => (B200_FP8_PF * 1e15 * find(catalog.models, "frontier_closed_2026").mfu) / (6 * SOLAR_ACTIVE),
    modelNote: ["B200 FP8 peak (4.5 PFLOPS) x the engine's MFU 0.3, / (6 x active params)", "Pic FP8 du B200 (4,5 PFLOPS) × MFU 0,3 du moteur, / (6 × paramètres actifs)"],
    tolerance: 0.2, higherIsOptimistic: true,
    reading: [
      "The engine is about 2.6x faster than this run. Solar Open trained mostly in BF16 (half the FP8 peak), recomputed activations (+33 % of compute) and ran on early B200 software: it reached ~12 % of the FP8 peak. A small team's run, so it is the slow end; it is why training times carry a range up to ×1.75.",
      "Le moteur va environ 2,6 fois plus vite que cet entraînement. Solar Open s'est surtout entraîné en BF16 (la moitié du pic FP8), a recalculé ses activations (+33 % de calcul) et tournait sur les premiers logiciels du B200 : il atteint ~12 % du pic FP8. C'est l'entraînement d'une petite équipe, donc le bas de la fourchette ; c'est pourquoi les durées portent une fourchette jusqu'à ×1,75.",
    ],
    sources: ["solar_open"],
  },
  {
    id: "mfu_best_runs", basis: "training", craft: "NVIDIA fleet (2026)",
    title: ["MFU of well-tuned large training runs", "MFU des gros entraînements bien réglés"], unit: "%", digits: 0,
    reality: 35,
    realityNote: ["Best-tuned runs 30-40 %, fleet average 17.2 % (NVIDIA, 54.8 M GPU-hours measured; incl. a 6,144 GB200 MoE run over 30 days)", "Meilleurs entraînements 30-40 %, moyenne du parc 17,2 % (NVIDIA, 54,8 M heures-GPU mesurées ; dont un MoE sur 6 144 GB200 pendant 30 jours)"],
    model: () => find(catalog.models, "frontier_closed_2026").mfu * 100,
    modelNote: ["MFU the engine uses for every training run", "MFU que le moteur prend pour tout entraînement"],
    tolerance: 0.2, higherIsOptimistic: true,
    reading: [
      "The engine's 30 % sits in the band of the best-tuned runs, which is what a frontier lab reaches. The fleet average is half that: a first run on new hardware in orbit could land there.",
      "Les 30 % du moteur sont dans la bande des meilleurs entraînements, ce qu'atteint un labo de pointe. La moyenne du parc est moitié moindre : un premier entraînement sur du matériel neuf en orbite pourrait y tomber.",
    ],
    sources: ["nvidia_tfu"],
  },
  {
    id: "dp_sync_bandwidth", basis: "training", craft: "Decoupled DiLoCo",
    title: ["Bandwidth for data-parallel sync across 8 sites", "Débit pour synchroniser 8 sites en parallélisme de données"], unit: "Gbit/s", digits: 0,
    reality: 198,
    realityNote: ["5 B model, 8 datacenters, 5 s steps, all-reduce every step", "Modèle 5 Md, 8 datacenters, pas de 5 s, all-reduce à chaque pas"],
    model: () => engineSyncGbps(5e9, 8, 5, false),
    modelNote: ["Ring all-reduce of 16-bit gradients within 14 % of each step", "All-reduce en anneau de gradients 16 bits dans 14 % de chaque pas"],
    tolerance: 0.1, higherIsOptimistic: false, calibrated: true,
    reading: ["The 14 % communication window was set on this case, so the match is by construction.", "La fenêtre de communication de 14 % a été calée sur ce cas : l'accord est voulu."],
    sources: ["decoupled_diloco"],
  },
  {
    id: "diloco_bandwidth", basis: "training", craft: "Decoupled DiLoCo",
    title: ["Bandwidth with DiLoCo across 8 sites", "Débit avec DiLoCo sur 8 sites"], unit: "Gbit/s", digits: 2,
    reality: 0.84,
    realityNote: ["Same 5 B model and 8 sites, measured with Decoupled DiLoCo", "Même modèle 5 Md et 8 sites, mesuré avec Decoupled DiLoCo"],
    model: () => engineSyncGbps(5e9, 8, 5, true),
    modelNote: ["4-bit outer gradients exchanged every 10 steps", "Gradients externes en 4 bits échangés tous les 10 pas"],
    tolerance: 0.3, higherIsOptimistic: false,
    reading: [
      "Close, from first principles: DiLoCo divides the bandwidth by ~200 to ~300 against data parallel. It is why assembled satellites a few hundred km apart can train one model over 100 to 200 Gbit/s lasers.",
      "Proche, à partir des principes : DiLoCo divise le débit par ~200 à ~300 face au parallélisme de données. C'est pourquoi des satellites assemblés à quelques centaines de km peuvent entraîner un même modèle avec des lasers de 100 à 200 Gbit/s.",
    ],
    sources: ["decoupled_diloco", "streaming_diloco"],
  },
  {
    id: "laser_rate", basis: "training", craft: "TBIRD / Starlink",
    title: ["Laser link rate", "Débit d'un lien laser"], unit: "Gbit/s", digits: 0,
    reality: 200,
    realityNote: ["NASA TBIRD downlink record (2023); Starlink inter-satellite lasers ~200 Gbit/s", "Record de TBIRD (NASA, 2023) ; lasers inter-satellites Starlink ~200 Gbit/s"],
    model: () => find(catalog.isl_terminals, "lct_100g").gbps,
    modelNote: ["Catalogue terminal used by most designs", "Terminal du catalogue utilisé par la plupart des designs"],
    tolerance: 0.2, higherIsOptimistic: true,
    reading: [
      "The engine is prudent: it keeps the 100 Gbit/s class sold today, half of what has been shown in orbit. Results limited by laser bandwidth could improve up to 2x.",
      "Le moteur est prudent : il garde la classe 100 Gbit/s vendue aujourd'hui, la moitié de ce qui a été montré en orbite. Les résultats limités par le débit laser pourraient s'améliorer jusqu'à 2×.",
    ],
    sources: ["nasa_tbird", "starlink_tech"],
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


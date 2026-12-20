// Translations for text that comes from the engine, the catalogue and the presets.
// The engines (Python and TypeScript) stay in English so they keep matching each other;
// the site translates their output here, by id. Anything without a French entry falls
// back to the English text.
import { catalog } from "../engine/catalog";
import { stationModeHz, stationTruss } from "../engine/station";
import type { ScenarioResult } from "../engine/scenario";
import type { Limit, Scenario } from "../engine/types";
import { fmt } from "../format";
import { getLang } from "./index";

const isFr = () => getLang() === "fr";

const ITEM_FR: Record<string, string> = {
  rubin: "NVIDIA Rubin (Vera Rubin NVL72, version spatiale)",
  b300: "NVIDIA Blackwell Ultra B300 (GB300 NVL72)",
  mi455x: "AMD Instinct MI455X (baie Helios)",
  tpu_v7: "Google TPU v7 Ironwood",
  trainium3: "AWS Trainium3",
  h100: "NVIDIA H100 (a volé sur Starcloud-1)",
  tpu_v6e: "Google TPU v6e Trillium (a volé sur Suncatcher M1)",
  vera_nvl72: "CPU Vera + switchs NVLink 6 + cartes réseau (par GPU Rubin)",
  grace_nvl72: "CPU Grace + switchs NVLink 5 + cartes réseau (par GPU B300)",
  venice_helios: "CPU EPYC Venice + switchs UALink/Ethernet (par MI455X)",
  tpu_host: "CPU hôte TPU + part de switch optique",
  trn_host: "CPU hôte Trainium + part de switch NeuronLink",
  x86_hgx: "Hôte x86 + NVSwitch (part de carte HGX 8 GPU)",
  pmad_hv: "Conditionnement et distribution haute tension (PMAD)",
  cmg_large: "Gyroscope à moment de contrôle (classe ISS)",
  rw_hr16: "Roue de réaction (classe Honeywell HR16)",
  rw_small: "Petite roue de réaction (classe Blue Canyon RWP500)",
  bus_avionics: "Avionique : ordinateur de bord, viseurs d'étoiles, GNSS, radio de télémesure",
  smallsat_avionics: "Avionique de petit satellite",
  ka_band: "Liaison descendante bande Ka (~2 Gbit/s)",
  optical_ground: "Liaison optique vers le sol (~100 Gbit/s, dépend de la météo)",
  kimi_k31_pro: "Kimi K3.1 Pro",
  amazon_ergo: "Amazon Ergo",
  tencent_hy4: "Tencent Hy4",
  ling_32_flash: "Ling 3.2 Flash",
  deepseek_v41_flash: "DeepSeek V4.1 Flash",
  inkling_2_small: "Inkling 2 Small",
  mistral_large_4: "Mistral Large 4",
  qwen4_35b_a3b: "Qwen4 35B-A3B",
  k2_horizon_375b: "K2 Horizon 375B-A23B",
  beam_1: "Beam 1.0",
  nemotron_35_super: "Nemotron 3.5 Super VL",
  frontier_closed_2026: "Classe GPT-6 (OpenAI, estimé)",
  fable_5_class: "Classe Claude Fable 5 (Anthropic, estimé)",
  next_frontier_1e28: "Prochaine frontière (calcul ×10, projection 2028)",
  si_rollout: "Cellules silicium sur ailes déroulables (type ROSA)",
  iii_v_rollout: "Cellules multijonction III-V sur ailes déroulables",
  honeycomb_2s: "Panneaux nid d'abeille double face, boucle liquide pompée (cible moderne)",
  iss_heritage: "Panneaux déployables à boucle d'ammoniac (héritage ISS)",
  lightweight_2s: "Radiateur déployable allégé (objectif)",
  single_sided: "Panneaux simple face (sur la structure)",
  li_ion_space: "Pack Li-ion spatial (cellules EnerSys ABSL 72 Ah)",
  scot80: "Tesat SCOT80 (10 Gbit/s)",
  lct_100g: "Terminal optique classe 100 Gbit/s",
  dwdm_short: "Liaison optique DWDM courte portée (vol en formation)",
  hall_bht6000: "Propulseur à effet Hall 5-6 kW (classe Busek BHT-6000), argon",
  falcon9: "Falcon 9 (réutilisable)",
  starship_v3: "Starship V3 (100 t)",
  starship_v3_150: "Starship V3 (objectif 150 t)",
  future_200: "Scénario milieu des années 2030 (200 USD/kg)",
};

/** Catalogue item name in the page language. */
export function itemName(item: { id: string; name: string }): string {
  return (isFr() && ITEM_FR[item.id]) || item.name;
}
export const items = <T extends { id: string; name: string }>(list: T[]) => list.map((x) => ({ id: x.id, name: itemName(x) }));
const nameOf = (list: { id: string; name: string }[], id: string) => {
  const it = list.find((x) => x.id === id);
  return it ? itemName(it) : id;
};

const PRESET_FR: Record<string, [string, string]> = {
  ref_100kw: [
    "Satellite de référence, 100 kW",
    "Base de la recherche : 35 GPU Rubin (~98 kW avec leurs hôtes Vera), ailes silicium déroulables, radiateurs double face à 350 K, orbite héliosynchrone aube-crépuscule. Environ 41 kg/kW : un Falcon 9 est limité par la masse, pas par le volume.",
  ],
  ai1_150kw: ["Satellite classe AI1, 150 kW", "Proche de l'AI1 de SpaceX : ~150 kW de calcul (53 GPU Rubin) par satellite, lancé par Starship. L'onglet Station reconstruit aussi l'AI1 à partir des chiffres publiés."],
  biggest_starship: [
    "Le plus gros satellite pour un Starship",
    "Remplit un Starship de 100 t avec ~2,3 MW de calcul (836 GPU Rubin). La masse passe, mais il faut ~17 600 m² d'ailes solaires, ~7 fois l'ISS, et même 8 ailes, le plus qu'un engin porte, restent 2,5 fois plus souples que celles de l'ISS (0,06 Hz) : il faut l'assembler en orbite.",
  ],
  constellation_sync: [
    "Constellation de 200 petits satellites, entraînement synchrone",
    "200 satellites de 150 kW qui entraînent un modèle classe GPT-6 en synchrone. Une copie du modèle demande ~334 GPU, donc plusieurs satellites, et chacun aurait besoin de ~28 Tbit/s de liens laser contre 0,4 : les lasers sont le mur.",
  ],
  suncatcher_cluster: [
    "Essaim serré en formation (type Suncatcher)",
    "81 satellites à quelques centaines de mètres les uns des autres, reliés par des liaisons optiques courte portée de 1,6 Tbit/s. L'entraînement synchrone devient possible, au prix du vol en formation.",
  ],
  station_100mw: [
    "Satellite assemblé, 100 MW",
    "1 000 modules autonomes de 100 kW amarrés en une plaque d'environ 760 m. Dix fois la masse de l'ISS ; rigidité, débris et dose de radiation bloquent tous vers ce point.",
  ],
  hybrid_diloco: [
    "Hybride : 6 satellites assemblés de 6 MW + DiLoCo",
    "Architecture recommandée : 6 satellites assemblés de ~6 MW, chacune avec une copie complète du modèle, à 100 km les unes des autres et reliées par des lasers ordinaires, avec un entraînement à faible communication (DiLoCo). Environ 220 jours pour un modèle classe GPT-6.",
  ],
};

// Everything is a satellite: one launch, or assembled in orbit over several. The engines still
// call the assembled kind a "station" internally; the site never does.
const PRESET_EN: Record<string, [string, string]> = {
  station_100mw: ["Assembled satellite, 100 MW", "1,000 self-contained 100 kW modules docked into a flat sheet ~760 m wide. Ten times the ISS mass; rigidity, debris and radiation dose all bind around here."],
  hybrid_diloco: ["Hybrid: 6 assembled satellites of 6 MW + DiLoCo", "Recommended architecture: 6 assembled satellites of ~6 MW, each holding a full model replica, 100 km apart and linked by ordinary lasers with low-communication training (DiLoCo). About 220 days for a GPT-6 class run."],
};
export function presetName(p: { id?: string; name?: string }): string {
  return (p.id && (isFr() ? PRESET_FR : PRESET_EN)[p.id]?.[0]) || p.name || "";
}
export function presetDescription(p: { id?: string; description?: string }): string | undefined {
  return (p.id && (isFr() ? PRESET_FR : PRESET_EN)[p.id]?.[1]) || p.description;
}

export const COMPONENT_LABELS_FR: Record<string, string> = {
  compute: "Calcul (GPU)",
  host: "Hôtes (CPU, switchs)",
  shielding: "Blindage contre les radiations",
  solar: "Ailes solaires",
  radiators: "Radiateurs",
  thermal_loop: "Boucle thermique",
  battery: "Batterie",
  pmad: "Conditionnement électrique (PMAD)",
  isl: "Terminaux laser",
  downlink: "Liaison sol",
  adcs: "Contrôle d'attitude",
  avionics: "Avionique",
  propulsion: "Propulseurs + réservoirs",
  propellant: "Ergol",
  structure: "Structure, câblage",
};

const LIMIT_EN: Record<string, string> = {
  station_span: "Assembled span (truss bending mode)",
  station_debris: "Modules lost to debris per year (assembled)",
};
const LIMIT_FR: Record<string, string> = {
  power_supply: "Puissance des panneaux (fin de vie)",
  battery_energy: "Énergie de la batterie",
  adcs_momentum: "Moment du contrôle d'attitude",
  solar_wing_stiffness: "Rigidité des ailes solaires",
  radiator_stiffness: "Rigidité des ailes de radiateurs",
  solar_wing_count: "Ailes solaires par satellite",
  deployed_area: "Surface déployée vs. existant",
  body_radiator_area: "Surface des radiateurs fixés sur la caisse",
  junction_temp: "Température de jonction des GPU",
  propellant: "Fraction d'ergol",
  debris_sat: "Impacts de débris (≥1 cm) sur la durée de vie",
  station_span: "Taille du satellite assemblé (mode de flexion des poutres)",
  station_mass: "Expérience d'assemblage (masse de l'ISS)",
  station_debris: "Modules perdus par an à cause des débris (satellite assemblé)",
  isl_bandwidth: "Débit laser par nœud",
  isl_terminals: "Liaisons laser simultanées par nœud",
  isl_range: "Portée laser jusqu'au voisin",
  cluster_spacing: "Espacement de la formation vs. taille du nœud",
  tid_lifetime: "Dose ionisante totale sur la durée de vie (marge ×2)",
  radiation_restarts: "Redémarrages dus aux radiations (calcul marginal)",
  training_window: "Entraînement dans la vie de la flotte",
  launch_cadence: "Cadence de lancement",
  budget: "Budget",
  eol_capacity: "GPU encore en service en fin de vie",
  latchup: "Pertes par latch-up (ions lourds)",
  ao_erosion: "Érosion des films solaires par l'oxygène atomique",
  thermal_cycling: "Fatigue des soudures (cycles d'éclipse)",
  obsolescence: "Durée de vie physique vs. économique",
};

/** Limit or growth-wall label in the page language. */
export function limitLabel(l: { id: string; label: string }, sc?: Scenario): string {
  if (!isFr()) return LIMIT_EN[l.id] ?? l.label;
  if (l.id === "launch_mass" && sc) return `Masse au lancement (${nameOf(catalog.launchers, sc.satellite.launcher)})`;
  if (l.id === "launch_volume" && sc) return `Volume de coiffe (${nameOf(catalog.launchers, sc.satellite.launcher)})`;
  if (l.id === "model_fit" && sc) return `Le modèle tient dans un nœud (${nameOf(catalog.models, sc.workload)})`;
  return LIMIT_FR[l.id] ?? l.label;
}

const UNIT_FR: Record<string, string> = { "%/yr": "%/an", hits: "impacts", "hits/yr": "impacts/an", "modules/yr": "modules/an", years: "ans", "B USD": "Md USD", wings: "ailes", days: "jours" };
export const unit = (u: string) => (isFr() && UNIT_FR[u]) || u;

const NOTE_FR: Record<string, string> = {
  "Single node: training stays inside the node.": "Un seul nœud : l'entraînement reste dans le nœud.",
  "The model does not fit in this node and there is no other node to share it with.": "Le modèle ne tient pas dans ce nœud et aucun autre nœud ne peut le partager.",
  "Each node holds a full replica; DiLoCo syncs rarely (0.1–0.5 Tbit/s per node).": "Chaque nœud porte une copie complète ; DiLoCo synchronise rarement (0,1–0,5 Tbit/s par nœud).",
  "Synchronous data-parallel training across nodes: every GPU exchanges gradients every step.":
    "Entraînement data-parallel synchrone entre nœuds : chaque GPU échange ses gradients à chaque pas.",
  "The model does not fit in one node: it must be split across nodes, which needs datacenter-class bandwidth between them.":
    "Le modèle ne tient pas dans un nœud : il faut le répartir entre nœuds, ce qui demande un débit de data center entre eux.",
  "Each node serves complete model replicas.": "Chaque nœud sert des copies complètes du modèle.",
  "The model weights do not fit in one node.": "Les poids du modèle ne tiennent pas dans un nœud.",
};
export const workloadNote = (n: string) => (isFr() && NOTE_FR[n]) || n;

/** The physics behind each limit, in the page language. */
export function limitDetail(l: Limit, r: ScenarioResult, sc: Scenario): string {
  if (!isFr()) return l.detail;
  const s = r.sat;
  const isl = catalog.isl_terminals.find((x) => x.id === sc.satellite.isl);
  const islName = isl ? itemName(isl) : "";
  const launcher = catalog.launchers.find((x) => x.id === sc.satellite.launcher);
  const gpu = catalog.gpus.find((x) => x.id === sc.satellite.gpu);
  const wl = catalog.models.find((x) => x.id === sc.workload);
  switch (l.id) {
    case "launch_mass":
      return "Masse du satellite face à ce que le lanceur met en orbite basse. À ~40 kg/kW, c'est souvent le premier mur.";
    case "launch_volume":
      return "Volume replié (avec ~50 % de remplissage) face au volume utile de la coiffe.";
    case "solar_wing_stiffness":
      return `Premier mode de flexion de chaque aile de ${fmt(s.geometry.wing_length_m, 0)} m (varie à peu près en 1/L, calé sur ROSA et les ailes de l'ISS) face au minimum que le contrôle d'attitude tolère. Ajoutez des ailes pour le repousser.`;
    case "radiator_stiffness":
      return "Même loi pour les radiateurs déployables.";
    case "solar_wing_count":
      return `${sc.satellite.solar_wings} ailes sur ce satellite (sur chaque module quand il est assemblé en orbite). L'ISS, l'engin le plus ailé, en porte ${catalog.limits.max_solar_wings ?? 8} : au-delà, les mâts s'encombrent et les ailes se font de l'ombre. Un satellite assemblé n'a pas de plafond sur son total, chaque module apporte les siennes.`;
    case "deployed_area":
      return "La plus grande surface jamais déployée en orbite est celle de l'ISS (~3 000 m² de panneaux). Au-delà, rien n'a été conçu ni n'a volé.";
    case "power_supply":
      return `Les panneaux installés donnent ${fmt(s.power.supply_ratio * 100, 0)} % de ce que demandent les charges et la recharge de la batterie en fin de vie.`;
    case "battery_energy":
      return "Énergie pour traverser la pire éclipse à la charge choisie, plus une réserve de mode survie, à la profondeur de décharge autorisée.";
    case "adcs_momentum":
      return `La traînée, la pression de la lumière et le gradient de gravité tordent le satellite d'environ ${fmt(s.adcs.torque_mn_m, 1)} mN·m ; les roues doivent l'absorber pendant un quart d'orbite (une unité en secours).`;
    case "body_radiator_area":
      return "Des panneaux simple face collés sur les parois de la plateforme ne peuvent pas être plus grands que ces parois : environ 4 × V^(2/3) pour une caisse de volume V. Au-delà, il faut des radiateurs déployables.";
    case "junction_temp":
      return `Température des radiateurs + écart de la plaque froide et de la boucle, en fin de vie (le revêtement a foncé : ${fmt(s.thermal.absorbed_w_m2, 0)} W/m² absorbés par face). Des radiateurs plus chauds sont plus petits (T⁴), mais les puces cuisent et meurent plus vite (×2 tous les ~10 °C).`;
    case "eol_capacity": {
      const rel = s.reliability;
      const pct = (x: number) => fmt(x * 100, x < 0.1 ? 1 : 0);
      return `Les GPU meurent à ~${pct(rel.gpu_failures_per_yr)} %/an au premier jour et ~${pct(rel.gpu_failures_per_yr_eol)} %/an à la fin (jonction ${fmt(s.thermal.junction_k - 273.15, 0)} °C, dose, latch-up)${rel.repairable ? ", des robots les remplacent à chaque ravitaillement" : ", personne ne les remplace"}${rel.spare_fraction > 0 ? `, ${pct(rel.spare_fraction)} % de GPU de réserve à bord` : ""}. ${pct(rel.capacity_eol)} % des emplacements calculent encore après ${sc.satellite.lifetime_years} ans.`;
    }
    case "latchup":
      return `Les ions lourds galactiques peuvent court-circuiter une puce (latch-up) et la griller si le courant n'est pas coupé en moins d'une milliseconde. ${sc.satellite.latchup_protection === false ? "Aucune coupure sur surintensité" : "Une coupure sur surintensité en sauve la plupart"} ; les orbites polaires voient plus d'ions.`;
    case "ao_erosion":
      return `L'oxygène atomique frappe les films à 7,7 km/s (${s.reliability.ao_fluence_cm2_yr.toExponential(1)} atomes/cm² par an ici). Même protégés, les films perdent ~${fmt(s.reliability.ao_erosion_um, 1)} µm sur la vie.`;
    case "thermal_cycling":
      return `${fmt(s.reliability.cycles_per_yr, 0)} éclipses par an font varier la jonction de ~${fmt(s.reliability.cycle_dt_k, 0)} K ; les soudures tiennent ~${fmt(s.reliability.cycles_allowed, 0)} cycles de ce type (Coffin-Manson).`;
    case "obsolescence":
      return `Les GPU récents font 2 à 3 fois plus par watt tous les quelques ans : au-delà de ~${catalog.economics.economic_life_years} ans le matériel est dépassé, donc le coût n'est pas réparti sur plus d'années.`;
    case "propellant":
      return `Compensation de la traînée sur la durée de vie (${fmt(s.propulsion.dv_total_m_s, 0)} m/s). Les orbites basses consomment vite.`;
    case "debris_sat":
      return "Impacts attendus d'objets trop petits pour être suivis et évités, sur toute la surface déployée.";
    case "station_span":
      return `Modules amarrés sur des poutres ${stationTruss(catalog).id} parallèles, tenues au milieu. À cette envergure, le premier mode de flexion est de ${fmt(stationModeHz(catalog, r.node.span_m) * 1000, 1)} mHz ; sous ${fmt(stationTruss(catalog).floor_hz * 1000, 0)} mHz, le contrôle d'attitude et les chocs d'amarrage font vibrer toute la structure.`;
    case "station_mass":
      return "Masse assemblée en orbite comparée à l'ISS (~420 t en 42 vols sur 13 ans). Au-delà de 1×, c'est un territoire nouveau.";
    case "station_debris":
      return "Débris non suivis assez gros pour détruire une cellule (plus de 40 J par gramme), comparés à environ un vol de remplacement par an. Les impacts plus petits ne coûtent qu'une inspection.";
    case "isl_bandwidth":
      return `${workloadNote(r.workload.note)} Fourni par ${sc.satellite.isl_count * (r.node.cells ?? 1)} × ${islName}.`;
    case "isl_terminals":
      return `Chaque liaison mobilise un terminal à chaque extrémité. Le nœud le plus sollicité a ${l.value} voisins pour ${l.limit} terminaux disponibles.`;
    case "isl_range":
      return `Le nœud le plus proche est à ${fmt(r.fleet.neighbour_km, r.fleet.neighbour_km < 10 ? 2 : 0)} km ; ${islName} porte à ~${isl?.range_km} km.`;
    case "cluster_spacing":
      return `Des nœuds en formation doivent rester à ~${catalog.limits.min_cluster_spacing_spans} envergures les uns des autres (envergure ${fmt(r.node.span_m, 0)} m).`;
    case "model_fit":
      return wl && gpu
        ? `${wl.params_t}T paramètres × ${wl.bytes_per_param} octets demandent ${r.workload.min_gpus_per_replica} GPU de ${gpu.hbm_gb} Go de HBM.`
        : l.detail;
    case "training_window": {
      const renewals = Math.max(0, sc.renewals ?? 0);
      const ly = r.fleet.launch_years;
      return `L'entraînement a besoin de tous les nœuds : il commence quand le dernier est lancé (${fmt(ly, ly < 1 ? 2 : 1)} an${ly >= 2 ? "s" : ""} de lancements) et doit finir avant que le premier soit retiré, ${sc.satellite.lifetime_years} ans après son lancement${renewals > 0 ? `, prolongé par ${renewals} renouvellement${renewals > 1 ? "s" : ""} financé${renewals > 1 ? "s" : ""} de toute la flotte (chacun payé dans le coût total)` : ""} : ${fmt(l.limit, 0)} jours.`;
    }
    case "launch_cadence":
      return `${Number.isFinite(r.fleet.launches) ? fmt(r.fleet.launches, 0) : "∞"} lancements à ${launcher?.launches_per_year}/an pour ${launcher ? itemName(launcher) : ""}.`;
    case "tid_lifetime": {
      const rad = s.radiation;
      return `Dose des ceintures de radiations derrière ${rad ? fmt(rad.shield_mm, 1) : "?"} mm d'aluminium, marge de conception ×2, face à la dose où la HBM commerciale commence à lâcher (~2 krad). Plus de blindage ou une orbite plus basse.`;
    }
    case "radiation_restarts": {
      const rw = r.radiation;
      return rw
        ? `Les protons font planter un GPU ou son hôte ~${fmt(rw.interrupts_per_day, rw.interrupts_per_day < 10 ? 1 : 0)} fois par jour dans ce groupe synchrone de ${fmt(rw.domain_gpus, 0)} GPU ; chaque plantage ramène tout le groupe à son dernier point de reprise (${fmt(rw.waste * 100, 0)} % du temps perdu). Au-dessus de 1, ajouter des GPU au groupe réduit son calcul utile.`
        : l.detail;
    }
    case "budget":
      return "Matériel + lancement + opérations sur la durée de vie du satellite.";
    default:
      return l.detail;
  }
}

const ARCH_FR: Record<string, string> = {
  "Assembled stations + DiLoCo": "Satellites assemblés + DiLoCo",
  "Single assembled station": "Un seul satellite assemblé",
  "Assembled stations, sync": "Satellites assemblés, synchrone",
  "Big satellites + DiLoCo": "Grands satellites + DiLoCo",
  "Single satellite": "Un seul satellite",
  "Constellation, sync": "Constellation, synchrone",
  "Satellite swarm, sync": "Essaim de satellites, synchrone",
  "Assembled stations + SparseLoCo": "Satellites assemblés + SparseLoCo",
  "Assembled stations, model split": "Satellites assemblés, modèle découpé",
  "Big satellites + SparseLoCo": "Grands satellites + SparseLoCo",
  "Constellation, model split": "Constellation, modèle découpé",
  "Satellite swarm, model split": "Essaim de satellites, modèle découpé",
};
const ARCH_EN: Record<string, string> = {
  "Assembled stations + DiLoCo": "Assembled satellites + DiLoCo",
  "Single assembled station": "Single assembled satellite",
  "Assembled stations, sync": "Assembled satellites, sync",
  "Assembled stations + SparseLoCo": "Assembled satellites + SparseLoCo",
  "Assembled stations, model split": "Assembled satellites, model split",
};
export const archetype = (a: string) => (isFr() ? ARCH_FR[a] : ARCH_EN[a]) || a;

const PARETO_LIMIT: Record<string, [string, string]> = {
  station_mass: ["assembled mass vs. ISS", "masse assemblée vs. ISS"],
  station_span: ["assembled span", "taille du satellite assemblé"],
  station_debris: ["modules lost to debris (assembled)", "modules perdus aux débris (satellite assemblé)"],
  solar_wing_stiffness: ["solar wing stiffness", "rigidité des ailes solaires"],
  radiator_stiffness: ["radiator stiffness", "rigidité des radiateurs"],
  solar_wing_count: ["solar wings per satellite", "ailes solaires par satellite"],
  training_window: ["training outlasts the fleet", "entraînement plus long que la flotte"],
  deployed_area: ["deployed area vs. ISS arrays", "surface déployée vs. panneaux de l'ISS"],
  body_radiator_area: ["body-mounted radiator area", "surface des radiateurs sur la caisse"],
  debris_sat: ["debris hits per module", "impacts de débris par module"],
  isl_terminals: ["laser terminals", "terminaux laser"],
  isl_bandwidth: ["laser link bandwidth", "débit des liaisons laser"],
  launch_mass: ["launcher mass", "masse au lancement"],
  launch_volume: ["fairing volume", "volume de coiffe"],
  cluster_spacing: ["formation spacing", "espacement de la formation"],
};
export const paretoLimit = (id: string | null) => (id ? (PARETO_LIMIT[id]?.[isFr() ? 1 : 0] ?? id) : "");

/** Optimiser pick labels such as "Train in ≤ 30 days". */
export function highlightLabel(label: string): string {
  if (!isFr()) return label;
  const m = label.match(/^Train in ≤ (\d+) days$/);
  if (m) return `Entraîner en ≤ ${m[1]} jours`;
  if (label === "Cheapest training run (amortised)") return "Entraînement le moins cher (amorti)";
  return label;
}

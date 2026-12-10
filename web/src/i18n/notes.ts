// French versions of the catalogue notes (data/catalog.json keeps English, the source of truth).
import { getLang } from "./index";

const NOTES_FR: Record<string, string> = {
  rubin: "La puce et sa part du plateau de calcul. Les CPU Vera, les switchs NVLink et les cartes réseau sont une pièce à part (vera_nvl72). Total de la baie ~2,8 kW par GPU, soit ~200 kW par NVL72 (NVIDIA annonce 190-230 kW). Version spatiale annoncée à ~1/3 du volume terrestre. Radiations : aucune donnée publique pour NVIDIA ; reprises des tests aux protons de Google sur un TPU v6e (même classe : logique 4-5 nm + HBM).",
  b300: "1,4 kW de TDP. Format de baie terrestre, aucune version spatiale annoncée. Baie ~1,9 kW par GPU avec les hôtes Grace et les switchs NVLink.",
  mi455x: "Ses 432 Go de HBM4 portent une copie de modèle 1,5 fois plus grosse par GPU que Rubin. Puissance et prix non publiés : supposés comme Rubin. Aucune version spatiale annoncée.",
  tpu_v7: "Non vendu : seul Google peut l'embarquer (Suncatcher). Le prix est une estimation du coût interne. Les chiffres de radiations sont les tests de Google sur ses propres TPU : les mieux connus du catalogue.",
  trainium3: "Seul AWS peut le déployer. Puissance et prix non publiés.",
  h100: "Génération précédente, gardée parce que c'est le seul GPU de data center qui a volé (Starcloud-1, nov. 2025). Pas de FP4.",
  tpu_v6e: "Génération Google précédente, la puce que Google a testée aux protons et fait voler sur le prototype Suncatcher (oct. 2026). 918 TFLOPS BF16, 1,84 POPS INT8 (utilisé ici comme débit FP8).",
  vera_nvl72: "Tout ce qui n'est pas un GPU dans une baie NVL72 : 36 CPU Vera et leur mémoire, 9 plateaux de switchs NVLink, cartes réseau, alimentations. Réparti par GPU.",
  grace_nvl72: "Baie GB300 NVL72 : ~135 kW pour 72 GPU.",
  venice_helios: "Baie Helios : 72 MI455X, surcoût supposé comme NVL72.",
  tpu_host: "Un hôte pour 4 TPU.",
  trn_host: "Supposé comme l'hôte TPU.",
  x86_hgx: "DGX H100 : 10,2 kW pour 8 GPU, donc ~0,55 kW d'hôte par GPU.",
  si_rollout: "Même aile qu'iROSA (0,65 de la surface utile) avec des cellules silicium, qui perdent davantage à chaud (~14 % à 60 °C contre ~8 % en III-V) : remplissage 0,56, ~170 W/m² en début de vie. ~100 W/kg au niveau de l'aile. Un panneau rigide prend ~4 fois plus de volume rangé.",
  iii_v_rollout: "Remplissage = part de l'aile entière qui convertit la lumière au rendement des cellules, mâts, espaces entre cellules et perte des cellules chaudes (~60 °C) compris. Calé sur iROSA : plus de 28 kW sur 19 m x 6 m, soit ~246 W/m² en début de vie. Bien plus cher par watt que le silicium.",
  honeycomb_2s: "~1 000 W/m² nets à 350 K, ~1 m² par kW, à 5 kg/m² : la masse que supposent les études récentes. Rien d'aussi léger n'a volé à cette taille : les panneaux de l'ISS pèsent 14 kg/m². Cohérent avec les 110 m² annoncés pour l'AI1 de SpaceX.",
  iss_heritage: "Six radiateurs de l'ISS : 23,3 m x 3,4 m, 1 123 kg chacun (14,2 kg/m² avec le mécanisme de déploiement), 70 kW au total vers 280 K. Vers 350 K, il faut un fluide et des conduites qui tiennent une pression plus haute que la boucle d'ammoniac de l'ISS.",
  lightweight_2s: "Objectifs de 2 à 5 kg/m² ; moins mûr.",
  single_sided: "Jusqu'à ~12,5 kg/kW : une seule face. Fixés sur les parois de la plateforme, leur surface est plafonnée par sa taille : 4 x V^(2/3), les quatre parois latérales d'un cube de la taille de la plateforme (la face au soleil et le côté des ailes exclus). Assez pour un démonstrateur de ~1 kW, pas pour un satellite de 100 kW.",
  li_ion_space: "Profondeur de décharge limitée à ~20-30 % en orbite basse pour tenir ~30 000 cycles (5 ans).",
  pmad_hv: "Régulateurs des panneaux, bus haute tension, convertisseurs vers les 48-800 V des baies, câblage. ~2 kg/kW pour un bus haute tension de classe MW (Turyshev) ; ~5 kg/kW sur les petits satellites.",
  scot80: "~1,2 kg, ~7 W et ~4 L par Gbit/s.",
  lct_100g: "Terminaux de nouvelle génération ; ordres de grandeur.",
  dwdm_short: "Suncatcher a démontré 1,6 Tbit/s par paire d'émetteurs-récepteurs au banc ; demande des satellites à moins de ~1 km.",
  ka_band: "L'entraînement demande peu de liaison sol : les données montent une fois et les points de reprise redescendent.",
  optical_ground: "Les nuages la coupent : il faut plusieurs stations au sol.",
  cmg_large: "L'ISS tient son attitude avec quatre de ceux-ci. Nécessaires dès que les ailes sont assez longues pour que la traînée et la pression de la lumière fassent tourner le satellite.",
  rw_hr16: "Standard sur les gros satellites. Bon marché et léger, mais stocke 30 fois moins de moment qu'un gyroscope.",
  rw_small: "Pour les démonstrateurs de quelques centaines de kilos.",
  bus_avionics: "Ordinateurs de bord redondants, 3 viseurs d'étoiles, capteurs solaires, récepteurs GNSS et radio de télémesure bande S pour un gros satellite.",
  smallsat_avionics: "Pour les démonstrateurs de quelques kW.",
  hall_bht6000: "Masse avec l'électronique de puissance. Argon, comme sur Starlink.",
  falcon9: "22,8 t annoncées (consommable) ; ~17,5 t avec récupération du premier étage.",
  starship_v3: "Soute ~8 m × 17 m, 650-850 m³. Prix et cadence estimés en 2026.",
  starship_v3_150: "Performance visée en réutilisation complète.",
  future_200: "Seuil où les études trouvent le calcul en orbite compétitif (~180 vols Starship par an).",
  deepseek_v4_pro: "Le plus gros modèle ouvert dont les tokens sont publiés.",
  kimi_k3: "Tokens de pré-entraînement non publiés : 40T supposés. Paramètres actifs : 104 Md selon la configuration, d'autres sources disent ~50 Md.",
  qwen38_2t4: "Tokens non publiés : 40T supposés (Qwen3 en utilisait 36T).",
  glm_53: "Base pré-entraînée sur 30T tokens.",
  mistral_large_4: "Taille tirée du nom de la version (1T-A52B). Tokens non publiés : 30T supposés. Européen.",
  frontier_closed_2026: "Les labos fermés ne publient aucune taille. Cette classe est calée sur l'estimation d'Epoch AI pour GPT-6 Astra (~9,4e26 FLOP, entraîné sur ≥100 000 GB200) : 6 × 0,5T actifs × 310T tokens = 9,3e26 FLOP.",
  next_frontier_1e28: "Un ordre de grandeur au-dessus de la frontière 2026 (~1e28 FLOP), l'échelle pour laquelle on vend les data centers orbitaux.",
};

/** Catalogue note in the page language. */
export function noteOf(item: { id: string; notes?: string }): string {
  return (getLang() === "fr" && NOTES_FR[item.id]) || item.notes || "";
}

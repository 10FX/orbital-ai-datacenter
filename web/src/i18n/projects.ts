import type { Project } from "../engine/types";
import { isFr } from "./tr";

/** French text for the known projects (the JSON stays in English). */
const FR: Record<string, { summary: string; reconstruction?: string; first_launch?: string; planned?: string }> = {
  spacex_ai1: {
    summary: "Une baie de calcul par satellite, produite en série comme Starlink et lancée par Starship. De loin la plus grande constellation annoncée.",
    reconstruction: "72 GPU B300 (une baie GB300 NVL72, ~137 kW avec les hôtes) avec les 110 m² de radiateurs publiés imposés, 4 terminaux laser, Starship.",
    first_launch: "2027 (2 prototypes)",
    planned: "Jusqu'à 1 000 000 (autorisation FCC, 25 nov. 2026)",
  },
  starcloud_2: {
    summary: "Deuxième satellite de Starcloud, ~8 kW chacun, vendu d'abord comme capacité d'inférence en orbite. Starcloud-3 (classe Starship) suivra.",
    reconstruction: "3 GPU Rubin (~8,4 kW avec les hôtes) sur une petite plateforme, en lancement partagé vers l'orbite héliosynchrone.",
    planned: "2 satellites ; 88 000 déclarés à la FCC",
  },
  starcloud_1: {
    summary: "Le premier GPU de datacenter en orbite. Il a entraîné un petit modèle de langage dans l'espace.",
    reconstruction: "Un H100 et son hôte sur une plateforme de petit satellite à 495 km.",
    first_launch: "2 nov. 2025",
    planned: "1 (démonstrateur)",
  },
  suncatcher_m1: {
    summary: "Le premier satellite à TPU de Google. Il calcule par salves d'environ 15 minutes avant que ses radiateurs imposent une pause.",
    reconstruction: "4 TPU v6e avec leur part d'hôte à 513 km.",
    first_launch: "1er oct. 2026",
    planned: "2 de plus en 2027 (liens laser), puis des grappes de 81 satellites",
  },
  suncatcher_cluster: {
    summary: "Des satellites à quelques centaines de mètres les uns des autres, pour que des liens optiques courte portée atteignent le débit d'un datacenter.",
    reconstruction: "81 satellites de 24 TPU v7 (~30 kW) en formation espacée de 0,2 km, avec des liens DWDM courte portée.",
    first_launch: "Après 2027",
    planned: "Grappes de 81 satellites dans un rayon de 1 km",
  },
  galactic_brain: {
    summary: "Un nœud de 1 MW construit autour d'un étage supérieur usagé. Reason-1 d'Aetherflux (oct. 2026) ne teste que la transmission d'énergie.",
    reconstruction: "360 GPU Rubin (~1 MW) avec 8 ailes solaires, lancé par Starship.",
    first_launch: "Objectif T1 2027",
    planned: "Non confirmé",
  },
  three_body: {
    summary: "La plus grande constellation de calcul en vol aujourd'hui, faite pour traiter en orbite des données d'observation de la Terre, pas pour entraîner des modèles frontier.",
    first_launch: "14 mai 2025 (12), 14 oct. 2026 (8)",
  },
  axiom_odc: {
    summary: "Des nœuds de calcul reliés au réseau de relais optiques de Kepler.",
    first_launch: "11 janv. 2026",
    planned: "Au moins 3 nœuds d'ici fin 2027",
  },
  chenguang_1: {
    summary: "Démonstrateur d'un plan pékinois de calcul orbital à l'échelle du gigawatt.",
    first_launch: "23 juil. 2026",
    planned: "Plan : >1 GW d'ici 2035 en orbites aube-crépuscule à 700-800 km",
  },
  jitianxing_a04: { summary: "Un GPU chinois en orbite.", first_launch: "23 juil. 2026", planned: "Non annoncé" },
  blue_origin_sunrise: {
    summary: "Simple déclaration, sans détail technique.",
    first_launch: "Non annoncé",
    planned: "51 600 déclarés (19 mars 2026)",
  },
};

type Text = "summary" | "reconstruction" | "first_launch" | "planned";
export function projectText(p: Project, key: Text): string {
  return (isFr() && FR[p.id]?.[key]) || (p[key] as string) || "";
}

export const STATUS_LABEL: Record<Project["status"], [string, string]> = {
  flying: ["Flying", "En vol"],
  licensed: ["Licensed", "Autorisé"],
  planned: ["Planned", "Prévu"],
  concept: ["Concept", "Concept"],
};

export const PUBLISHED_LABEL: Record<string, [string, string]> = {
  power_kw: ["Power (kW)", "Puissance (kW)"],
  mass_kg: ["Mass (kg)", "Masse (kg)"],
  span_m: ["Span (m)", "Envergure (m)"],
  radiator_m2: ["Radiators (m²)", "Radiateurs (m²)"],
  chips: ["Chips", "Puces"],
  compute: ["Compute", "Calcul"],
  host: ["Host", "Hôte"],
  lasers: ["Lasers", "Lasers"],
  links: ["Links", "Liens"],
  launcher: ["Launcher", "Lanceur"],
  orbit: ["Orbit", "Orbite"],
  bus: ["Bus", "Plateforme"],
  formation: ["Formation", "Formation"],
  lifetime: ["Lifetime", "Durée de vie"],
};

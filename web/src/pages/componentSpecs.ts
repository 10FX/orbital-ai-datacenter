// How each catalogue list is shown on the Components page: which field leads, which
// fields are listed, and which ratios are derived. Values come straight from data/catalog.json.
import { catalog } from "../engine/catalog";
import { trainingFlops } from "../engine/scenario";
import type { Catalog, Evidence, Model, Radiator } from "../engine/types";
import { absorbedPerFace } from "../engine/thermal";
import { fmt, sci, usd as money } from "../format";
import { tr } from "../i18n/tr";
import { itemName } from "../i18n/domain";
import type { CustomList } from "../engine/custom";

export type Item = { id: string; name: string; approx?: string[]; sources?: string[]; notes?: string; evidence?: Evidence } & Record<string, unknown>;

export interface Field {
  key: string;
  label: () => string;
  /** Formatted value (unit included). */
  show: (it: Item) => string;
  /** For editing: unit shown beside the input, and factor from the stored value to the shown one. */
  unit?: string;
  scale?: number;
}

export interface Category {
  id: string;
  group: Group;
  label: () => string;
  items: () => Item[];
  headline: Field;
  /** Two or three short specs shown on the card. */
  card: Field[];
  /** Every field shown in the detail sheet. */
  fields: Field[];
  /** Derived figures, computed here from the catalogue values. */
  derived?: Field[];
  /** Catalogue list the items come from (custom parts are saved there). */
  list: CustomList;
  /** The most advanced part of the list: custom parts start from its figures. */
  best: (items: Item[]) => Item;
}

export type Group = "compute" | "power" | "thermal" | "comms" | "control" | "propulsion" | "models";

export const GROUPS: { id: Group; label: () => string }[] = [
  { id: "compute", label: () => tr("Compute", "Calcul") },
  { id: "power", label: () => tr("Power", "Énergie") },
  { id: "thermal", label: () => tr("Thermal", "Thermique") },
  { id: "comms", label: () => tr("Links", "Liaisons") },
  { id: "control", label: () => tr("Attitude & avionics", "Attitude et avionique") },
  { id: "propulsion", label: () => tr("Propulsion & launch", "Propulsion et lancement") },
  { id: "models", label: () => tr("AI models", "Modèles d'IA") },
];

const n = (k: string) => (it: Item) => it[k] as number;
/** Flux a radiator face absorbs at 500 km on an inclined orbit, new coating (MODEL.md §27). */
const absorbedRef = (it: Item) => absorbedPerFace(it as unknown as Radiator, { orbit: "inclined", altitude_km: 500 }, catalog, catalog.reliability.radiator_coating.alpha_bol);
const f = (key: string, label: () => string, show: (it: Item) => string): Field => ({ key, label, show });
const num = (key: string, label: () => string, unit: string, digits = 1): Field => ({ ...f(key, label, (it) => `${fmt(n(key)(it), digits)}${unit ? ` ${unit}` : ""}`), unit });
const pct = (key: string, label: () => string, digits = 0): Field => ({ ...f(key, label, (it) => `${fmt(n(key)(it) * 100, digits)} %`), unit: "%", scale: 100 });
const usd = (key: string, label: () => string): Field => ({ ...f(key, label, (it) => money(n(key)(it))), unit: "$" });
/** Item with the highest (or lowest) score. */
const top = (score: (it: Item) => number, lowest = false) => (items: Item[]) =>
  items.reduce((a, b) => ((lowest ? score(b) < score(a) : score(b) > score(a)) ? b : a));
const text = (key: string, label: () => string) => f(key, label, (it) => String(it[key] ?? "—"));

const L = {
  power: () => tr("Power", "Puissance"),
  mass: () => tr("Mass", "Masse"),
  volume: () => tr("Stowed volume", "Volume rangé"),
  price: () => tr("Price", "Prix"),
};

const hostOf = (id: string) => catalog.hosts.find((h) => h.id === id);
const list = (k: keyof Catalog) => () => catalog[k] as unknown as Item[];

export const CATEGORIES: Category[] = [
  {
    id: "gpus", group: "compute", list: "gpus", best: top((it) => n("pflops_fp8")(it) / (n("power_kw")(it) + (hostOf(it.host as string)?.kw_per_gpu ?? 0))), label: () => tr("AI accelerators", "Accélérateurs d'IA"), items: list("gpus"),
    headline: num("pflops_fp8", () => "FP8", "PFLOPS", 1),
    card: [num("power_kw", L.power, "kW", 1), num("hbm_gb", () => "HBM", "GB", 0), usd("price_usd", L.price)],
    fields: [
      text("maker", () => tr("Maker", "Fabricant")), text("year", () => tr("Year", "Année")),
      f("availability", () => tr("Who can fly it", "Qui peut l'embarquer"), (it) => (it.availability === "merchant" ? tr("Anyone (sold)", "Tout le monde (vendu)") : tr("Its maker only", "Son fabricant seulement"))),
      num("pflops_fp8", () => "FP8", "PFLOPS", 2), num("pflops_fp4_train", () => tr("FP4 dense (training)", "FP4 dense (entraînement)"), "PFLOPS", 1), num("pflops_fp4", () => tr("FP4 peak", "FP4 crête"), "PFLOPS", 1),
      num("hbm_gb", () => "HBM", "GB", 0), num("power_kw", () => tr("Chip power", "Puissance de la puce"), "kW", 2),
      num("mass_kg", L.mass, "kg", 1), num("stowed_l", L.volume, "L", 1), usd("price_usd", L.price),
      f("t_junction_max_k", () => tr("Max junction", "Jonction max"), (it) => `${fmt(n("t_junction_max_k")(it) - 273.15, 0)} °C`),
      num("tid_tolerance_krad", () => tr("Dose tolerance", "Tolérance à la dose"), "krad", 1), num("gpus_per_rack", () => tr("Per rack", "Par baie"), "", 0),
      f("host", () => tr("Host part", "Partie hôte"), (it) => { const h = hostOf(it.host as string); return h ? itemName(h) : String(it.host); }),
    ],
    derived: [
      f("pf_per_kw", () => tr("FP8 per kW (with host)", "FP8 par kW (avec hôte)"), (it) => {
        const h = hostOf(it.host as string);
        return `${fmt(n("pflops_fp8")(it) / (n("power_kw")(it) + (h?.kw_per_gpu ?? 0)), 2)} PFLOPS/kW`;
      }),
      f("usd_per_pf", () => tr("Price per FP8 PFLOPS", "Prix par PFLOPS FP8"), (it) => money(n("price_usd")(it) / n("pflops_fp8")(it))),
    ],
  },
  {
    id: "hosts", group: "compute", list: "hosts",
    // The host that goes with the most advanced accelerator.
    best: (items) => { const g = CATEGORIES[0].best(CATEGORIES[0].items()); return items.find((h) => h.id === g.host) ?? items[0]; }, label: () => tr("Hosts (CPUs, switches)", "Hôtes (CPU, switchs)"), items: list("hosts"),
    headline: num("kw_per_gpu", () => tr("Power per GPU", "Puissance par GPU"), "kW", 2),
    card: [num("kg_per_gpu", () => tr("Mass per GPU", "Masse par GPU"), "kg", 0), usd("usd_per_gpu", () => tr("Price per GPU", "Prix par GPU"))],
    fields: [
      num("kw_per_gpu", () => tr("Power per GPU", "Puissance par GPU"), "kW", 2), num("kg_per_gpu", () => tr("Mass per GPU", "Masse par GPU"), "kg", 1),
      num("l_per_gpu", () => tr("Volume per GPU", "Volume par GPU"), "L", 1), usd("usd_per_gpu", () => tr("Price per GPU", "Prix par GPU")),
      num("cpus_per_gpu", () => tr("CPUs per GPU", "CPU par GPU"), "", 2),
    ],
  },
  {
    id: "solar", group: "power", list: "solar", best: top(n("w_per_kg")), label: () => tr("Solar cells and wings", "Cellules et ailes solaires"), items: list("solar"),
    headline: num("w_per_kg", () => tr("Specific power", "Puissance massique"), "W/kg", 0),
    card: [pct("efficiency", () => tr("Efficiency", "Rendement")), num("usd_per_w", L.price, "$/W", 0)],
    fields: [
      pct("efficiency", () => tr("Cell efficiency", "Rendement des cellules")), pct("packing", () => tr("Packing", "Taux de remplissage")),
      num("w_per_kg", () => tr("Wing specific power", "Puissance massique de l'aile"), "W/kg", 0), num("kw_per_m3_stowed", () => tr("Stowed density", "Densité rangée"), "kW/m³", 0),
      pct("degradation_per_year", () => tr("Loss per year (600 km SSO)", "Perte par an (SSO 600 km)"), 1), num("usd_per_w", L.price, "$/W", 0),
      num("aspect_ratio", () => tr("Wing aspect ratio", "Allongement de l'aile"), "", 0),
      f("ref", () => tr("Reference wing", "Aile de référence"), (it) => `${fmt(n("ref_wing_length_m")(it), 1)} m · ${fmt(n("ref_first_mode_hz")(it), 2)} Hz`),
    ],
    derived: [f("w_m2", () => tr("Power per m²", "Puissance par m²"), (it) => `${fmt(1361 * n("efficiency")(it) * n("packing")(it), 0)} W/m²`)],
  },
  {
    id: "batteries", group: "power", list: "batteries", best: top(n("pack_wh_per_kg")), label: () => tr("Batteries", "Batteries"), items: list("batteries"),
    headline: num("pack_wh_per_kg", () => tr("Pack energy", "Énergie du pack"), "Wh/kg", 0),
    card: [pct("depth_of_discharge", () => tr("Depth of discharge", "Profondeur de décharge"))],
    fields: [
      num("cell_wh_per_kg", () => tr("Cell energy", "Énergie de la cellule"), "Wh/kg", 0), num("pack_wh_per_kg", () => tr("Pack energy", "Énergie du pack"), "Wh/kg", 0),
      num("wh_per_l", () => tr("Energy density", "Densité d'énergie"), "Wh/L", 0), pct("depth_of_discharge", () => tr("Depth of discharge (LEO cycles)", "Profondeur de décharge (cycles LEO)")),
      pct("round_trip", () => tr("Round trip", "Rendement aller-retour")),
    ],
  },
  {
    id: "pmad", group: "power", list: "pmad", best: top(n("efficiency")), label: () => tr("Power conditioning", "Conditionnement électrique"), items: list("pmad"),
    headline: pct("efficiency", () => tr("Efficiency", "Rendement")),
    card: [num("kg_per_kw", L.mass, "kg/kW", 1), num("usd_per_kw", L.price, "$/kW", 0)],
    fields: [pct("efficiency", () => tr("Efficiency", "Rendement")), num("kg_per_kw", L.mass, "kg/kW", 1), num("l_per_kw", L.volume, "L/kW", 1), num("usd_per_kw", L.price, "$/kW", 0)],
  },
  {
    id: "radiators", group: "thermal", list: "radiators", best: top((it) => n("kg_per_m2")(it) / (n("faces")(it) * Math.max(1, n("emissivity")(it) * catalog.thermal_loop.radiator_panel_efficiency * 5.670374e-8 * 350 ** 4 - absorbedRef(it))), true), label: () => tr("Radiators", "Radiateurs"), items: list("radiators"),
    headline: num("kg_per_m2", () => tr("Areal mass", "Masse surfacique"), "kg/m²", 1),
    card: [num("faces", () => tr("Faces", "Faces"), "", 0), num("emissivity", () => tr("Emissivity", "Émissivité"), "", 2)],
    fields: [
      num("faces", () => tr("Radiating faces", "Faces rayonnantes"), "", 0), num("emissivity", () => tr("Emissivity", "Émissivité"), "", 2),
      num("structure_w_m2_per_face", () => tr("Absorbed from own wings and structure", "Absorbé de ses ailes et de la structure"), "W/m²", 0),
      num("kg_per_m2", () => tr("Areal mass", "Masse surfacique"), "kg/m²", 1), num("thickness_m", () => tr("Thickness", "Épaisseur"), "m", 3),
    ],
    derived: [f("kw_m2", () => tr("Heat rejected at 350 K (500 km)", "Chaleur évacuée à 350 K (500 km)"), (it) => {
      const q = n("faces")(it) * Math.max(1, n("emissivity")(it) * catalog.thermal_loop.radiator_panel_efficiency * 5.670374e-8 * 350 ** 4 - absorbedRef(it));
      return `${fmt(q / 1000, 2)} kW/m² · ${fmt(n("kg_per_m2")(it) / (q / 1000), 1)} kg/kW`;
    })],
  },
  {
    id: "isl", group: "comms", list: "isl_terminals", best: top(n("gbps")), label: () => tr("Laser links between satellites", "Liaisons laser entre satellites"), items: list("isl_terminals"),
    headline: num("gbps", () => tr("Bandwidth", "Débit"), "Gbit/s", 0),
    card: [f("range_km", () => tr("Range", "Portée"), (it) => `${fmt(n("range_km")(it), n("range_km")(it) < 10 ? 0 : 0)} km`), num("trl", () => "TRL", "", 0)],
    fields: [
      num("gbps", () => tr("Bandwidth", "Débit"), "Gbit/s", 0), num("range_km", () => tr("Range", "Portée"), "km", 0), num("trl", () => tr("Maturity (TRL)", "Maturité (TRL)"), "", 0),
      num("mass_kg", L.mass, "kg", 1), num("power_w", L.power, "W", 0), num("volume_l", L.volume, "L", 0),
    ],
    derived: [f("gbps_kg", () => tr("Bandwidth per kg", "Débit par kg"), (it) => `${fmt(n("gbps")(it) / n("mass_kg")(it), 1)} Gbit/s/kg`)],
  },
  {
    id: "downlinks", group: "comms", list: "downlinks", best: top(n("gbps")), label: () => tr("Ground links", "Liaisons sol"), items: list("downlinks"),
    headline: num("gbps", () => tr("Bandwidth", "Débit"), "Gbit/s", 0),
    card: [num("mass_kg", L.mass, "kg", 0), usd("price_usd", L.price)],
    fields: [num("gbps", () => tr("Bandwidth", "Débit"), "Gbit/s", 0), num("mass_kg", L.mass, "kg", 0), num("power_w", L.power, "W", 0), num("volume_l", L.volume, "L", 0), usd("price_usd", L.price)],
  },
  {
    id: "adcs", group: "control", list: "adcs", best: top((it) => n("momentum_nms")(it) / n("mass_kg")(it)), label: () => tr("Attitude control", "Contrôle d'attitude"), items: list("adcs"),
    headline: num("momentum_nms", () => tr("Momentum storage", "Moment stocké"), "N·m·s", 1),
    card: [num("mass_kg", L.mass, "kg", 1), usd("price_usd", L.price)],
    fields: [num("momentum_nms", () => tr("Momentum storage", "Moment stocké"), "N·m·s", 1), num("mass_kg", L.mass, "kg", 2), num("power_w", L.power, "W", 0), num("volume_l", L.volume, "L", 1), usd("price_usd", L.price)],
    derived: [f("nms_kg", () => tr("Momentum per kg", "Moment par kg"), (it) => `${fmt(n("momentum_nms")(it) / n("mass_kg")(it), 2)} N·m·s/kg`)],
  },
  {
    id: "avionics", group: "control", list: "avionics", best: top((it) => -n("mass_kg")(it)), label: () => tr("Avionics", "Avionique"), items: list("avionics"),
    headline: num("mass_kg", L.mass, "kg", 0),
    card: [num("power_w", L.power, "W", 0), usd("price_usd", L.price)],
    fields: [num("mass_kg", L.mass, "kg", 0), num("power_w", L.power, "W", 0), num("volume_l", L.volume, "L", 0), usd("price_usd", L.price)],
  },
  {
    id: "thrusters", group: "propulsion", list: "thrusters", best: top(n("isp_s")), label: () => tr("Thrusters", "Propulseurs"), items: list("thrusters"),
    headline: num("isp_s", () => tr("Specific impulse", "Impulsion spécifique"), "s", 0),
    card: [num("thrust_mn", () => tr("Thrust", "Poussée"), "mN", 0), num("mass_kg", L.mass, "kg", 0)],
    fields: [num("isp_s", () => tr("Specific impulse", "Impulsion spécifique"), "s", 0), num("thrust_mn", () => tr("Thrust", "Poussée"), "mN", 0), num("mass_kg", L.mass, "kg", 0), pct("tank_fraction", () => tr("Tank mass / propellant", "Masse des réservoirs / ergol"))],
  },
  {
    id: "launchers", group: "propulsion", list: "launchers", best: top((it) => -n("usd_per_kg")(it)), label: () => tr("Launchers", "Lanceurs"), items: list("launchers"),
    headline: num("payload_t", () => tr("To low orbit", "En orbite basse"), "t", 1),
    card: [num("usd_per_kg", L.price, "$/kg", 0), num("launches_per_year", () => tr("Per year", "Par an"), "", 0)],
    fields: [
      num("payload_t", () => tr("Payload to LEO", "Charge utile en LEO"), "t", 1), num("usable_volume_m3", () => tr("Usable volume", "Volume utile"), "m³", 0),
      f("fairing", () => tr("Fairing", "Coiffe"), (it) => `${fmt(n("fairing_diameter_m")(it), 1)} × ${fmt(n("fairing_height_m")(it), 0)} m`),
      num("usd_per_kg", L.price, "$/kg", 0), num("launches_per_year", () => tr("Launches per year", "Lancements par an"), "", 0),
    ],
  },
  {
    id: "models", group: "models", list: "models", best: top((it) => trainingFlops(it as unknown as Model)), label: () => tr("Models to train (Dec. 2026)", "Modèles à entraîner (déc. 2026)"), items: list("models"),
    headline: f("params_t", () => tr("Parameters", "Paramètres"), (it) => `${fmt(n("params_t")(it), n("params_t")(it) < 10 ? 2 : 0)} T`),
    card: [
      f("active", () => tr("Active", "Actifs"), (it) => `${fmt(n("params_t")(it) * n("active_fraction")(it) * 1000, 0)} B`),
      f("flops", () => tr("Training", "Entraînement"), (it) => `${sci(trainingFlops(it as unknown as Model))} FLOP`),
    ],
    fields: [
      text("developer", () => tr("Developer", "Développeur")), text("released", () => tr("Released", "Sortie")),
      f("open_weights", () => tr("Weights", "Poids"), (it) => (it.open_weights ? tr("Open", "Ouverts") : tr("Closed", "Fermés"))),
      f("params_t", () => tr("Total parameters", "Paramètres totaux"), (it) => `${fmt(n("params_t")(it), 2)} T`),
      f("active", () => tr("Active per token", "Actifs par token"), (it) => `${fmt(n("params_t")(it) * n("active_fraction")(it) * 1000, 0)} B (${fmt(n("active_fraction")(it) * 100, 1)} %)`),
      num("tokens_t", () => tr("Training tokens", "Tokens d'entraînement"), "T", 0),
      text("architecture", () => tr("Architecture", "Architecture")), text("attention", () => tr("Attention", "Attention")),
      text("precision", () => tr("Precision", "Précision")), text("optimizer", () => tr("Optimiser", "Optimiseur")),
      f("context_k", () => tr("Context", "Contexte"), (it) => (n("context_k")(it) ? `${fmt(n("context_k")(it), 0)} k tokens` : "—")),
      pct("fp4_fraction", () => tr("FLOPs in FP4", "FLOPs en FP4")), num("bytes_per_param", () => tr("Training memory", "Mémoire d'entraînement"), tr("bytes/param", "octets/param."), 0),
      pct("mfu", () => tr("Assumed MFU", "MFU supposée")),
    ],
    derived: [
      f("flops", () => tr("Training compute", "Calcul d'entraînement"), (it) => `${sci(trainingFlops(it as unknown as Model), 2)} FLOP`),
      f("rubin", () => tr("Rubin GPUs to hold one copy", "GPU Rubin pour une copie"), (it) => fmt(Math.ceil((n("params_t")(it) * 1e12 * n("bytes_per_param")(it)) / 288e9), 0)),
    ],
  },
];

/** Bill-of-materials-wide systems that are not a list of parts. */
export const SYSTEMS = () => [
  { id: "thermal_loop", name: tr("Pumped liquid loop and cold plates", "Boucle liquide pompée et plaques froides"), group: "thermal" as Group, data: catalog.thermal_loop as unknown as Item,
    fields: [num("kg_per_kw_heat", L.mass, "kg/kW", 1), num("l_per_kw_heat", L.volume, "L/kW", 1), num("chip_to_radiator_dt_k", () => tr("Chip to radiator", "Puce → radiateur"), "K", 0), num("pump_w_per_kw_heat", () => tr("Pumps", "Pompes"), "W/kW", 0), num("usd_per_kw_heat", L.price, "$/kW", 0)] },
  { id: "structure", name: tr("Structure and harness", "Structure et câblage"), group: "control" as Group, data: catalog.structure as unknown as Item,
    fields: [pct("factor_on_rest", () => tr("Mass on top of the parts", "Masse en plus des pièces")), num("l_per_kw_compute", L.volume, "L/kW", 0), pct("stowed_fill_factor", () => tr("Stowed fill factor", "Remplissage une fois rangé"))] },
];

// Global assumptions: a few multipliers on the catalogue's most uncertain figures. The same knobs
// drive the sensitivity chart (each one moved to the low and high end of its plausible range) and
// the Assumptions sheet, where the visitor sets them for the whole app.
import type { Catalog } from "./types";

export interface Knob {
  id: string;
  label: [string, string];
  /** Plausible range today, as multipliers (used by the sensitivity chart). */
  low: number;
  high: number;
  /** Slider range in the Assumptions sheet. */
  min: number;
  max: number;
  note: [string, string];
  apply: (c: Catalog, m: number, scale: Scale) => void;
}

type Scale = (obj: object, key: string, m: number) => void;

export const KNOBS: Knob[] = [
  {
    id: "launch_price", label: ["Launch price", "Prix du lancement"], low: 0.5, high: 1.5, min: 0.2, max: 2,
    note: ["$ per kg to low orbit, every launcher.", "$ par kg en orbite basse, tous lanceurs."],
    apply: (c, m, s) => c.launchers.forEach((x) => s(x, "usd_per_kg", m)),
  },
  {
    id: "solar_w_per_kg", label: ["Solar wing W/kg", "W/kg des ailes solaires"], low: 0.8, high: 1.3, min: 0.5, max: 2,
    note: ["Power per kg of every solar wing.", "Puissance par kg de chaque aile solaire."],
    apply: (c, m, s) => c.solar.forEach((x) => s(x, "w_per_kg", m)),
  },
  {
    id: "wing_stiffness", label: ["Wing stiffness", "Rigidité des ailes"], low: 0.7, high: 1.4, min: 0.4, max: 2.5,
    note: ["First bending mode of a reference wing (the wall of a single satellite).", "Premier mode de flexion d'une aile de référence (le mur d'un satellite seul)."],
    apply: (c, m, s) => c.solar.forEach((x) => s(x, "ref_first_mode_hz", m)),
  },
  {
    id: "stiffness_floor", label: ["Wing stiffness floor", "Plancher de rigidité des ailes"], low: 0.5, high: 1.67, min: 0.15, max: 2,
    note: ["Lowest first mode the attitude control accepts: 0.06 Hz is the ISS wings in flight; 0.03 Hz needs a control slower than anything flown, 0.1 Hz is the upper end NASA studies ask for.", "Premier mode le plus bas que le contrôle d'attitude accepte : 0,06 Hz pour les ailes de l'ISS en vol ; 0,03 Hz demande un contrôle plus lent que tout ce qui a volé, 0,1 Hz est le haut de ce que demandent les études de la NASA."],
    apply: (c, m, s) => s(c.limits, "min_first_mode_hz", m),
  },
  {
    id: "radiator_mass", label: ["Radiator kg/m²", "kg/m² des radiateurs"], low: 0.7, high: 1.5, min: 0.4, max: 2,
    note: ["Areal mass of every radiator.", "Masse surfacique de chaque radiateur."],
    apply: (c, m, s) => c.radiators.forEach((x) => s(x, "kg_per_m2", m)),
  },
  {
    id: "gpu_price", label: ["Accelerator price", "Prix des accélérateurs"], low: 0.7, high: 1.5, min: 0.3, max: 2,
    note: ["Price of every GPU or TPU.", "Prix de chaque GPU ou TPU."],
    apply: (c, m, s) => c.gpus.forEach((x) => s(x, "price_usd", m)),
  },
  {
    id: "radiation_errors", label: ["Radiation error rate", "Taux d'erreurs dues aux radiations"], low: 0.33, high: 3, min: 0.1, max: 5,
    note: ["Crashes and memory errors per unit of dose (beam tests vary ~3× either way).", "Plantages et erreurs mémoire par unité de dose (les tests en faisceau varient de ~3× dans les deux sens)."],
    apply: (c, m, s) => c.gpus.forEach((x) => {
      const see = (x as unknown as { see?: Record<string, number> }).see;
      if (see) for (const k of Object.keys(see)) if (k.endsWith("_rad_per_event")) s(see, k, 1 / m);
    }),
  },
  {
    id: "laser_rate", label: ["Laser link rate", "Débit des liens laser"], low: 0.5, high: 2, min: 0.25, max: 4,
    note: ["Gbit/s of every laser terminal (200 Gbit/s has been shown in orbit).", "Gbit/s de chaque terminal laser (200 Gbit/s ont été montrés en orbite)."],
    apply: (c, m, s) => c.isl_terminals.forEach((x) => s(x, "gbps", m)),
  },
  {
    id: "mfu", label: ["Training efficiency (MFU)", "Efficacité d'entraînement (MFU)"], low: 0.6, high: 1.2, min: 0.4, max: 1.4,
    note: ["Share of peak FLOPS a training run uses (best 2026 runs 30–40 %).", "Part des FLOPS de pointe qu'un entraînement utilise (meilleurs runs 2026 : 30–40 %)."],
    apply: (c, m, s) => c.models.forEach((x) => s(x, "mfu", m)),
  },
  {
    id: "absorbed_flux", label: ["Sun and Earth glow on radiators", "Soleil et Terre sur les radiateurs"], low: 0.4, high: 1.1, min: 0.2, max: 1.5,
    note: ["250 W/m² per face is a face looking at the Earth; a panel flown edge-on sees ~60-120 W/m².", "250 W/m² par face, c'est une face tournée vers la Terre ; un panneau vu de profil en reçoit ~60-120 W/m²."],
    apply: (c, m, s) => c.radiators.forEach((x) => s(x, "absorbed_w_m2_per_face", m)),
  },
  {
    id: "gpu_failures", label: ["GPU failure rate", "Taux de panne des GPU"], low: 0.75, high: 3, min: 0.25, max: 4,
    note: ["Base failures per GPU-year: 3-12 %/yr scenario, nothing measured in orbit yet.", "Pannes de base par GPU et par an : scénario 3-12 %/an, rien de mesuré en orbite."],
    apply: (c, m, s) => s((c as unknown as { reliability: { gpu: object } }).reliability.gpu, "failures_per_year", m),
  },
  {
    id: "atmosphere", label: ["Air density", "Densité de l'air"], low: 0.1, high: 1.7, min: 0.05, max: 3,
    note: ["Drag atmosphere: solar minimum (×0.1) to an extreme maximum (NRLMSIS 2.1).", "Atmosphère de traînée : minimum solaire (×0,1) à un maximum extrême (NRLMSIS 2.1)."],
    apply: (c, m, s) => c.physics.atmosphere.points.forEach((p) => s(p, "1", m)),
  },
  {
    id: "debris_flux", label: ["Debris flux", "Flux de débris"], low: 0.33, high: 3, min: 0.2, max: 5,
    note: ["Untracked debris per km² per year (models agree to ~3×).", "Débris non suivis par km² et par an (les modèles concordent à ~3×)."],
    apply: (c, m, s) => c.physics.debris_flux_1_10cm_per_km2_yr.points.forEach((p) => s(p, "1", m)),
  },
];

export type Assumptions = Record<string, number>;

/** Applies multipliers in place, always from the figures first seen, so it can be called again and again. */
export function applyAssumptions(c: Catalog, a: Assumptions, bases = new WeakMap<object, Record<string, number>>()): Catalog {
  const scale: Scale = (obj, key, m) => {
    let b = bases.get(obj);
    if (!b) bases.set(obj, (b = {}));
    const o = obj as Record<string, number>;
    if (!(key in b)) b[key] = o[key];
    o[key] = b[key] * m;
  };
  for (const k of KNOBS) k.apply(c, a[k.id] ?? 1, scale);
  return c;
}

/** A copy of the catalogue with one set of assumptions (the live one is left alone). */
export const withAssumptions = (c: Catalog, a: Assumptions): Catalog => applyAssumptions(structuredClone(c), a);

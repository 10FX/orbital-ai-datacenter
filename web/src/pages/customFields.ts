// Fields of the custom-part form: every figure of the part it starts from, labelled like the
// Components page (same units, percentages shown in %), nested figures included.
import { catalog } from "../engine/catalog";
import { itemName } from "../i18n/domain";
import { tr } from "../i18n/tr";
import type { Category, Item } from "./componentSpecs";

export interface EditField {
  path: string;
  label: string;
  unit?: string;
  /** Shown value = stored value x scale. */
  scale: number;
  kind: "num" | "text" | "bool" | "select";
  options?: { id: string; name: string }[];
}

/** Bookkeeping, not technical figures. */
const SKIP = new Set(["id", "name", "approx", "sources", "notes", "evidence", "custom", "kind", "provenance"]);

/** Labels for figures the Components page does not list on their own. [en, fr, unit, scale] */
const EXTRA: Record<string, [string, string, string?, number?]> = {
  t_junction_max_k: ["Max junction temperature", "Température de jonction max", "K"],
  year: ["Year", "Année"],
  "see.sdc_rad_per_event": ["Silent data errors: dose per event", "Erreurs silencieuses : dose par événement", "rad"],
  "see.hbm_uecc_rad_per_event": ["HBM uncorrectable errors: dose per event", "Erreurs HBM non corrigibles : dose par événement", "rad"],
  "see.chip_crash_rad_per_event": ["Chip crash: dose per event", "Plantage de la puce : dose par événement", "rad"],
  "see.host_sefi_rad_per_event": ["Host functional interrupt: dose per event", "Interruption de l'hôte : dose par événement", "rad"],
  "see.hosts_per_gpu": ["Hosts per GPU", "Hôtes par GPU"],
  ref_wing_length_m: ["Reference wing length", "Longueur de l'aile de référence", "m"],
  ref_first_mode_hz: ["Reference wing first mode", "1er mode de l'aile de référence", "Hz"],
  aspect_ratio: ["Aspect ratio", "Allongement"],
  fade_per_1000_cycles: ["Capacity lost per 1,000 cycles", "Capacité perdue pour 1 000 cycles", "%", 100],
  "dims_m.0": ["Width", "Largeur", "m"],
  "dims_m.1": ["Height", "Hauteur", "m"],
  "dims_m.2": ["Depth", "Profondeur", "m"],
  propellant_kg_per_l: ["Stored propellant density", "Densité de l'ergol stocké", "kg/L"],
  fairing_diameter_m: ["Fairing diameter", "Diamètre de coiffe", "m"],
  fairing_height_m: ["Fairing height", "Hauteur de coiffe", "m"],
  params_t: ["Total parameters", "Paramètres totaux", "T"],
  active_fraction: ["Active per token", "Actifs par token", "%", 100],
  context_k: ["Context", "Contexte", "k tokens"],
  released: ["Released", "Sortie"],
};

export const getPath = (o: Record<string, unknown>, path: string): unknown =>
  path.split(".").reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Record<string, unknown>)[k] : undefined), o);

/** Copy of `o` with the value at `path` replaced; arrays stay arrays (e.g. dims_m). */
export function setPath<T extends Record<string, unknown>>(o: T, path: string, v: unknown): T {
  const [k, ...rest] = path.split(".");
  const next = rest.length ? setPath(o[k] as Record<string, unknown>, rest.join("."), v) : v;
  if (Array.isArray(o)) {
    const arr = [...o];
    arr[Number(k)] = next;
    return arr as unknown as T;
  }
  return { ...o, [k]: next } as T;
}

export function editFields(cat: Category, tpl: Item): EditField[] {
  const out: EditField[] = [];
  const byKey = new Map(cat.fields.map((fd) => [fd.key, fd]));
  const label = (path: string, fallback: string) => {
    const x = EXTRA[path];
    if (x) return { label: tr(x[0], x[1]), unit: x[2], scale: x[3] ?? 1 };
    const fd = byKey.get(path);
    if (fd) return { label: fd.label(), unit: fd.unit, scale: fd.scale ?? 1 };
    return { label: fallback.replace(/_/g, " "), unit: undefined, scale: 1 };
  };
  for (const [k, v] of Object.entries(tpl)) {
    if (SKIP.has(k)) continue;
    if (k === "availability") {
      out.push({ path: k, label: tr("Who can fly it", "Qui peut l'embarquer"), scale: 1, kind: "select", options: [
        { id: "merchant", name: tr("Anyone (sold)", "Tout le monde (vendu)") },
        { id: "captive", name: tr("Its maker only", "Son fabricant seulement") },
      ] });
    } else if (k === "host") {
      out.push({ path: k, label: tr("Host part", "Partie hôte"), scale: 1, kind: "select", options: catalog.hosts.map((h) => ({ id: h.id, name: itemName(h) })) });
    } else if (typeof v === "number") {
      out.push({ path: k, ...label(k, k), kind: "num" });
    } else if (typeof v === "string") {
      out.push({ path: k, ...label(k, k), kind: "text" });
    } else if (typeof v === "boolean") {
      out.push({ path: k, label: k === "open_weights" ? tr("Open weights", "Poids ouverts") : label(k, k).label, scale: 1, kind: "bool" });
    } else if (v && typeof v === "object") {
      for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
        if (typeof sv === "number") out.push({ path: `${k}.${sk}`, ...label(`${k}.${sk}`, sk), kind: "num" });
      }
    }
  }
  return out;
}

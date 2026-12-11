// Custom parts: the visitor names a part and sets every figure of its group (GPU, solar wing,
// radiator...). They are saved in the browser and added to the catalogue at start-up, so the
// builder, the engine and the Components page use them like any other part.
import type { Catalog } from "./types";

export const CUSTOM_LISTS = [
  "gpus", "hosts", "solar", "batteries", "pmad", "radiators", "isl_terminals", "downlinks",
  "adcs", "avionics", "thrusters", "launchers", "models",
] as const;
export type CustomList = (typeof CUSTOM_LISTS)[number];

export type Part = { id: string; name: string; custom?: true } & Record<string, unknown>;
interface Saved { list: CustomList; item: Part }

const KEY = "orbital.custom.v1";
let version = 0;
const listeners = new Set<() => void>();

function read(): Saved[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    const v = raw ? (JSON.parse(raw) as Saved[]) : [];
    return Array.isArray(v) ? v.filter((x) => x && (CUSTOM_LISTS as readonly string[]).includes(x.list) && x.item?.id) : [];
  } catch {
    return [];
  }
}

function write(all: Saved[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* private mode: kept for this visit only */
  }
}

const listOf = (cat: Catalog, list: CustomList) => cat[list] as unknown as Part[];

/** Adds the saved parts to the catalogue (called once when the catalogue loads). */
export function applyCustom(cat: Catalog) {
  for (const { list, item } of read()) {
    const arr = listOf(cat, list);
    const i = arr.findIndex((x) => x.id === item.id);
    if (i >= 0) arr[i] = item;
    else arr.push(item);
  }
}

/** Saves (adds or replaces) a custom part and puts it in the catalogue right away. */
export function saveCustom(cat: Catalog, list: CustomList, item: Part) {
  const part: Part = { ...item, custom: true };
  const all = read().filter((x) => x.item.id !== part.id);
  all.push({ list, item: part });
  write(all);
  const arr = listOf(cat, list);
  const i = arr.findIndex((x) => x.id === part.id);
  if (i >= 0) arr[i] = part;
  else arr.push(part);
  bump();
  return part;
}

/** Deletes a custom part. Designs that used it fall back to the first part of its list. */
export function removeCustom(cat: Catalog, list: CustomList, id: string) {
  write(read().filter((x) => x.item.id !== id));
  const arr = listOf(cat, list);
  const i = arr.findIndex((x) => x.id === id && x.custom);
  if (i >= 0) arr.splice(i, 1);
  bump();
}

export const isCustomId = (id: string) => id.startsWith("custom-");

export function newCustomId(name: string) {
  const slug = name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "part";
  return `custom-${slug}-${Math.random().toString(36).slice(2, 7)}`;
}

function bump() {
  version++;
  listeners.forEach((f) => f());
}
export const subscribeCustom = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
export const customVersion = () => version;

import type { Scenario } from "../engine/types";

/** A design the visitor saved in this browser. */
export interface SavedDesign {
  id: string;
  name: string;
  scenario: Scenario;
  updated: number;
}

const KEY = "orbital.designs.v1";

export function listDesigns(): SavedDesign[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as SavedDesign[]).sort((a, b) => b.updated - a.updated) : [];
  } catch {
    return [];
  }
}

function write(list: SavedDesign[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage full or blocked: designs stay in the URL only */
  }
  window.dispatchEvent(new Event("orbital-designs"));
}

/** Saves (or updates when `id` exists) and returns the stored design. */
export function saveDesign(d: { id?: string; name: string; scenario: Scenario }): SavedDesign {
  const list = listDesigns();
  const id = d.id ?? `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const scenario = structuredClone(d.scenario);
  scenario.id = id;
  scenario.name = d.name;
  const item: SavedDesign = { id, name: d.name, scenario, updated: Date.now() };
  write([item, ...list.filter((x) => x.id !== id)]);
  return item;
}

export function removeDesign(id: string) {
  write(listDesigns().filter((x) => x.id !== id));
}

export const isSavedId = (id: string | undefined) => !!id && listDesigns().some((d) => d.id === id);

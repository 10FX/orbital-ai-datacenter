import catalogJson from "../../../data/catalog.json";
import presetsJson from "../../../data/presets.json";
import type { Catalog, Scenario } from "./types";

export const catalog = catalogJson as unknown as Catalog;
export const presets = (presetsJson as unknown as { presets: Scenario[] }).presets;

export function find<T extends { id: string }>(items: T[], id: string): T {
  const item = items.find((x) => x.id === id);
  if (!item) throw new Error(`Unknown catalogue id: ${id}`);
  return item;
}

import catalogJson from "../../../data/catalog.json";
import presetsJson from "../../../data/presets.json";
import projectsJson from "../../../data/projects.json";
import { applyCustom, isCustomId } from "./custom";
import type { Catalog, Project, Scenario } from "./types";

export const catalog = catalogJson as unknown as Catalog;
// Parts the visitor made on the Components page (browser only; tests see the plain catalogue).
applyCustom(catalog);
export const presets = (presetsJson as unknown as { presets: Scenario[] }).presets;
const projectsData = projectsJson as unknown as { as_of: string; sources: Record<string, { title: string; url: string | null }>; projects: Project[] };
/** Known orbital AI-compute projects, with this project's reconstruction of their design. */
export const projects = projectsData.projects;
export const projectSources = projectsData.sources;
export const projectsAsOf = projectsData.as_of;

export function find<T extends { id: string }>(items: T[], id: string): T {
  const item = items.find((x) => x.id === id);
  // A custom part deleted since a design was saved: fall back to the list's first part.
  if (!item && isCustomId(id) && items.length) return items[0];
  if (!item) throw new Error(`Unknown catalogue id: ${id}`);
  return item;
}

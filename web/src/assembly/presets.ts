import { catalog } from "../engine/catalog";
import type { Assembly } from "./model";
import { buildStation, type Recipe } from "./recipe";

export const BASE: Omit<Assembly, "modules"> = {
  name: "Station",
  truss: "cfrp_3m", launcher: "starship_v3", gpu: "rubin", shielding_kg_per_gpu: 2.5,
  solar: "iii_v_rollout", radiator: "iss_heritage", radiator_temp_k: 345, isl: "scot80",
  altitude_km: 500, orbit: "sso_dawn_dusk", attitude: "gravity_gradient", joining: "berth", inclination_deg: 97.4, beta_worst_deg: 65, lifetime_years: 5,
};

export interface AssemblyPreset { id: string; name: [string, string]; blurb: [string, string]; recipe: Recipe; make: () => Assembly }

const preset = (id: string, name: [string, string], blurb: [string, string], recipe: Recipe, label: string): AssemblyPreset => ({
  id, name, blurb, recipe, make: () => ({ ...buildStation({ ...BASE, name: label }, recipe, catalog) }),
});

export const ASSEMBLY_PRESETS: AssemblyPreset[] = [
  preset("distributed", ["Specialised modules, interleaved", "Modules spécialisés, alternés"],
    ["Each compute module berths across from a radiator segment, next to its power segments, so cables and cooling lines stay short.", "Chaque module de calcul s'amarre en face d'un segment de radiateurs, à côté de ses segments d'énergie : câbles et tuyaux restent courts."],
    { layout: "interleaved", count: 4, gpus: 300, cell: "ref_100kw" }, "Interleaved"),
  preset("centralised", ["Specialised modules, grouped by kind", "Modules spécialisés, groupés par type"],
    ["All power at one end, radiators at the other: every megawatt and every kilowatt of heat crosses the station.", "Toute l'énergie à un bout, les radiateurs à l'autre : chaque mégawatt et chaque kilowatt de chaleur traverse la station."],
    { layout: "grouped", count: 4, gpus: 300, cell: "ref_100kw" }, "Grouped"),
  preset("cells", ["Self-contained cells", "Cellules autonomes"],
    ["Today's station model: 34 identical 100 kW cells, each with its own wings and radiators, on one truss, alternating sides so their radiators clear each other.", "Le modèle de station actuel : 34 cellules identiques de 100 kW, chacune avec ses ailes et ses radiateurs, sur une poutre, en alternant les côtés pour que leurs radiateurs ne se touchent pas."],
    { layout: "cells", count: 34, gpus: 400, cell: "ref_100kw" }, "Cells"),
];

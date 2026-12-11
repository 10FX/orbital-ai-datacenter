import type { Assembly, StationModule } from "./model";

let n = 0;
const mod = (m: Omit<StationModule, "uid" | "side"> & { side?: 1 | -1 }): StationModule => ({ side: 1, ...m, uid: `m${++n}` });
const power = (kw = 1650, pairs = 7) => mod({ kind: "power", solar_kw: kw, wing_pairs: pairs });
const compute = (gpus = 400) => mod({ kind: "compute", gpus, side: -1 });
const radiator = (m2 = 1350, pairs = 2) => mod({ kind: "radiator", radiator_m2: m2, wing_pairs: pairs });
const core = () => mod({ kind: "core", thrusters: 4, side: -1 });
const comms = () => mod({ kind: "comms", isl_count: 8 });

const base = {
  truss: "cfrp_3m", launcher: "starship_v3", gpu: "rubin", shielding_kg_per_gpu: 2.5,
  solar: "iii_v_rollout", radiator: "iss_heritage", radiator_temp_k: 345, isl: "scot80",
  altitude_km: 500, orbit: "sso_dawn_dusk" as const, attitude: "gravity_gradient" as const, joining: "berth" as const, inclination_deg: 97.4, beta_worst_deg: 65, lifetime_years: 5,
};

export interface AssemblyPreset { id: string; name: [string, string]; blurb: [string, string]; make: () => Assembly }

export const ASSEMBLY_PRESETS: AssemblyPreset[] = [
  {
    id: "distributed",
    name: ["Specialised modules, interleaved", "Modules spécialisés, alternés"],
    blurb: ["Each compute module berths across from a radiator segment, next to a power segment, so cables and cooling lines stay short.", "Chaque module de calcul s'amarre en face d'un segment de radiateurs, à côté d'un segment d'énergie : câbles et tuyaux restent courts."],
    make: () => ({ ...base, name: "Interleaved", modules: [power(), radiator(), compute(), power(), radiator(), compute(), core(), comms(), radiator(), compute(), power(), radiator(), compute(), power()] }),
  },
  {
    id: "centralised",
    name: ["Specialised modules, grouped by kind", "Modules spécialisés, groupés par type"],
    blurb: ["All power at one end, radiators at the other: every megawatt and every kilowatt of heat crosses the station.", "Toute l'énergie à un bout, les radiateurs à l'autre : chaque mégawatt et chaque kilowatt de chaleur traverse la station."],
    make: () => ({ ...base, name: "Grouped", modules: [power(), power(), power(), power(), compute(), compute(), core(), comms(), compute(), compute(), radiator(), radiator(), radiator(), radiator()] }),
  },
  {
    id: "cells",
    name: ["Self-contained cells", "Cellules autonomes"],
    blurb: ["Today's station model: 46 identical 100 kW cells, each with its own wings and radiators, on one truss, alternating sides so their radiators clear each other.", "Le modèle de station actuel : 46 cellules identiques de 100 kW, chacune avec ses ailes et ses radiateurs, sur une poutre, en alternant les côtés pour que leurs radiateurs ne se touchent pas."],
    // Cells alternate sides: each cell's radiators open along the truss and only need to clear the next cell on the same side.
    make: () => {
      const cell = (i: number) => mod({ kind: "cell", cell: "ref_100kw", side: i % 2 ? -1 : 1 });
      return { ...base, name: "Cells", modules: [...Array.from({ length: 23 }, (_, i) => cell(i)), core(), comms(), ...Array.from({ length: 23 }, (_, i) => cell(i + 1))] };
    },
  },
];

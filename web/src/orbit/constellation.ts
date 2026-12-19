// Several groups of satellites in orbit at once (Orbit tab). Each group is a full
// scenario evaluated by the engine; this module only adds what happens between
// groups: where they are, whether their lasers reach each other, and how much a
// training run gains by linking them. UI layer on top of the twin engines.
import { requiredTerminals, terminalCount } from "../engine/optical";
import { visibleLink } from "../engine/visibility";
import { catalog, find } from "../engine/catalog";
import { fleetSlots, slotPosition, type OrbitalSlot } from "../engine/orbit";
import { dilocoReplicaFactor, evaluateScenario, type ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";

export interface OrbitGroup {
  key: string;
  name: string;
  color: string;
  scenario: Scenario;
  /** Turns the whole group around the polar axis (deg). */
  raanOffsetDeg: number;
  /** Moves the whole group along its orbit (deg). */
  phaseDeg: number;
}

export const PALETTE = ["#8ab4ff", "#f5c451", "#4ade9b", "#ff8fa3", "#c49bff", "#5ee0e6"];

export function groupSlots(g: OrbitGroup): OrbitalSlot[] {
  return fleetSlots(g.scenario, catalog).map((s) => ({ ...s, raanDeg: s.raanDeg + g.raanOffsetDeg, u0Deg: s.u0Deg + g.phaseDeg }));
}

export const groupIsl = (g: OrbitGroup) => find(catalog.isl_terminals, g.scenario.satellite.isl);

/** Laser range between two groups: the shorter of the two terminals, none if either has no terminal. */
export function spareTerminals(g: OrbitGroup) {
  return Math.max(0, terminalCount(g.scenario) - requiredTerminals(g.scenario.fleet));
}

export function pairRangeKm(a: OrbitGroup, b: OrbitGroup): number {
  if (!spareTerminals(a) || !spareTerminals(b)) return 0;
  return Math.min(groupIsl(a).range_km, groupIsl(b).range_km);
}

/** At most `n` slots, evenly picked, to keep pairwise distances cheap. */
export function thin<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  const out: T[] = [];
  for (let k = 0; k < n; k++) out.push(xs[Math.floor((k * xs.length) / n)]);
  return out;
}

export interface Contact {
  a: number;
  b: number;
  rangeKm: number;
  minKm: number;
  maxKm: number;
  /** Share of the time at least one node of A is within laser range of one node of B. */
  inRange: number;
}

const periodS = (r: number) => 2 * Math.PI * Math.sqrt(r ** 3 / catalog.physics.mu_km3_s2);
const SEP_FLOOR_KM = 0.05;

/** Closest approach between two groups over time, sampled across the longer orbital period. */
export function contacts(groups: OrbitGroup[], samples = 96, maxNodes = 160): Contact[] {
  const slots = groups.map((g) => thin(groupSlots(g), maxNodes));
  const out: Contact[] = [];
  for (let a = 0; a < groups.length; a++) {
    for (let b = a + 1; b < groups.length; b++) {
      const rangeKm = pairRangeKm(groups[a], groups[b]);
      const T = Math.max(periodS(slots[a][0].radiusKm), periodS(slots[b][0].radiusKm)) * 2;
      let minKm = Infinity, maxKm = 0, hits = 0;
      for (let k = 0; k < samples; k++) {
        const t = (k / samples) * T;
        const pa = slots[a].map((s) => slotPosition(s, t, catalog));
        const pb = slots[b].map((s) => slotPosition(s, t, catalog));
        let best = Infinity, visible = false;
        for (const p of pa) for (const q of pb) {
          const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
          if (d < best) best = d;
          if (!visible && d <= rangeKm * rangeKm) visible = d === 0 || visibleLink(...p, ...q, catalog.physics.earth_radius_km, rangeKm);
        }
        const d = Math.max(SEP_FLOOR_KM, Math.sqrt(best));
        minKm = Math.min(minKm, d);
        maxKm = Math.max(maxKm, d);
        if (visible && d <= rangeKm) hits++;
      }
      out.push({ a, b, rangeKm, minKm, maxKm, inRange: hits / samples });
    }
  }
  return out;
}

/** A link only counts for training if it is up at least this share of the time (DiLoCo syncs rarely and can wait). */
export const MIN_CONTACT = 0.25;

export interface Combined {
  results: ScenarioResult[];
  /** Index lists of the groups that can train together. */
  clusters: number[][];
  /** Training days per cluster, same order. */
  days: (number | null)[];
  /** Fastest set of linked groups; `cluster` lists only the groups that actually train. */
  best: { cluster: number[]; days: number } | null;
  totals: { nodes: number; gpus: number; power_mw: number; capex: number; mass_t: number; launches: number };
}

export function combine(groups: OrbitGroup[], cs: Contact[]): Combined {
  const results = groups.map((g) => evaluateScenario(g.scenario, catalog));
  // Union-find over links that are up often enough.
  const parent = groups.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (const c of cs) if (c.inRange >= MIN_CONTACT) parent[root(c.a)] = root(c.b);
  const byRoot = new Map<number, number[]>();
  groups.forEach((_, i) => byRoot.set(root(i), [...(byRoot.get(root(i)) ?? []), i]));
  const clusters = [...byRoot.values()];

  const flops = (i: number) => results[i].workload.flops;
  // A group trains on its own only if it has a training time and its nodes can reach each
  // other by laser (an out-of-range group cannot run its internal sync or DiLoCo).
  const canTrain = (i: number) =>
    !!results[i].workload.train_days && !results[i].limits.some((l) => (l.id === "isl_range" || l.id === "isl_terminals") && l.ratio > 1);
  const days = clusters.map((cl) => {
    // Each group keeps its own internal training; linked groups add their rates as DiLoCo
    // replicas, paying the extra replica penalty for the larger total.
    const able = cl.filter(canTrain);
    if (!able.length) return null;
    const replicas = (i: number) => (results[i].workload.fits_in_node ? results[i].fleet.nodes : 1);
    const M = able.reduce((s, i) => s + replicas(i), 0);
    const rate = able.reduce((s, i) => {
      const r = flops(i) / (results[i].workload.train_days! * 86400);
      return s + (able.length > 1 ? (r * dilocoReplicaFactor(M, catalog)) / dilocoReplicaFactor(replicas(i), catalog) : r);
    }, 0);
    return flops(able[0]) / rate / 86400;
  });
  let best: Combined["best"] = null;
  days.forEach((d, k) => {
    if (d !== null && (!best || d < best.days)) best = { cluster: clusters[k].filter(canTrain), days: d };
  });
  const totals = results.reduce(
    (t, r) => ({
      nodes: t.nodes + r.fleet.nodes, gpus: t.gpus + r.fleet.gpus, power_mw: t.power_mw + r.fleet.power_mw,
      capex: t.capex + r.cost_usd.capex, mass_t: t.mass_t + r.fleet.mass_t, launches: t.launches + r.fleet.launches,
    }),
    { nodes: 0, gpus: 0, power_mw: 0, capex: 0, mass_t: 0, launches: 0 },
  );
  return { results, clusters, days, best, totals };
}

let n = 0;
export function newGroup(scenario: Scenario, name: string, index: number): OrbitGroup {
  return { key: `g${Date.now().toString(36)}${n++}`, name, color: PALETTE[index % PALETTE.length], scenario: structuredClone(scenario), raanOffsetDeg: 0, phaseDeg: index * 20 };
}

// Runs the Results search off the main thread and posts each stage as soon as it is ready:
// satellites (cheapest kWh), then fleets (fastest and cheapest runs), then the largest model.
// The satellites do not depend on the model or the budget: they are kept between requests.
import { applyAssumptions, type Assumptions } from "../engine/assumptions";
import { catalog, presets, projects } from "../engine/catalog";
import { searchBiggest, searchFleets, searchSatellites, type ResultsQuery, type SatSearch } from "./results";

export interface ResultsRequest { id: number; q: ResultsQuery; assumptions: Assumptions }
export type ResultsMessage =
  | { id: number; stage: "sats"; sats: SatSearch; ms: number }
  | { id: number; stage: "fleets"; fleets: ReturnType<typeof searchFleets>; ms: number }
  | { id: number; stage: "biggest"; biggest: ReturnType<typeof searchBiggest>; ms: number };

const base = presets.find((p) => p.id === "ref_100kw") ?? presets[0];
const cache = new Map<string, SatSearch>();

self.onmessage = (e: MessageEvent<ResultsRequest>) => {
  const { id, q, assumptions } = e.data;
  const cat = applyAssumptions(structuredClone(catalog), assumptions);
  const t0 = performance.now();
  const key = JSON.stringify([q.readiness, q.heritage, q.merchantOnly, q.futureLaunch, assumptions]);
  let sats = cache.get(key);
  if (!sats) {
    sats = searchSatellites({ ...base, workload: q.model }, cat, q, projects);
    cache.set(key, sats);
  }
  postMessage({ id, stage: "sats", sats, ms: performance.now() - t0 } satisfies ResultsMessage);
  const fleets = searchFleets(sats.ranked, cat, q);
  postMessage({ id, stage: "fleets", fleets, ms: performance.now() - t0 } satisfies ResultsMessage);
  const biggest = searchBiggest(fleets.fastest, sats.ranked, cat, q);
  postMessage({ id, stage: "biggest", biggest, ms: performance.now() - t0 } satisfies ResultsMessage);
};

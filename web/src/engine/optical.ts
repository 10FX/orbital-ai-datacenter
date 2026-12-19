import type { Scenario } from "./types";

/** The busiest node in a chain, or in a ring with links to adjacent planes.
 * Two nodes share just one link. Extra planes do not require a full mesh. */
export function requiredTerminals({ layout, planes, per_plane }: Scenario["fleet"]) {
  const neighbours = (n: number) => Math.min(2, n - 1);
  return layout === "cluster" ? neighbours(planes * per_plane) : neighbours(per_plane) + neighbours(planes);
}

export function terminalCount(sc: Scenario) {
  return Math.round(sc.satellite.isl_count * (sc.node.type === "station" ? Math.max(1, sc.node.cells) : 1));
}

/** Seconds per visual packet, not the physical optical modulation frequency. */
export const pulseInterval = (gbps: number) => gbps > 0 ? Math.max(0.25, 30 / gbps) : Infinity;

/** Reserve one terminal at each end. Prioritise the in-plane ring before
 * assigning inter-plane neighbours. Visibility is checked on the actual orbit. */
export function fleetLinkPairs(sc: Scenario, count: number) {
  const pairs: [number, number][] = [];
  const capacity = terminalCount(sc);
  if (!capacity || count < 2) return pairs;
  const { planes, per_plane: per, layout } = sc.fleet;
  const used = new Uint8Array(count);
  const connect = (a: number, b: number) => {
    if (a >= count || b >= count || used[a] >= capacity || used[b] >= capacity) return;
    pairs.push([a,b]);
    used[a]++;
    used[b]++;
  };
  if (layout === "cluster") {
    for (let i=1; i<count; i++) connect(i-1, i);
  } else {
    for (let p=0; p<planes; p++) {
      const first = p * per;
      for (let j=1; j<per; j++) connect(first+j-1, first+j);
      if (per > 2) connect(first+per-1, first);
    }
    for (let j=0; j<per; j++) {
      for (let p=1; p<planes; p++) connect((p-1)*per+j, p*per+j);
      if (planes > 2) connect((planes-1)*per+j, j);
    }
  }
  return pairs;
}

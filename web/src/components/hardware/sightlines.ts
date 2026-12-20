import { Vector3 } from "three";
import { catalog } from "../../engine/catalog";
import { fleetSlots, slotPosition } from "../../engine/orbit";
import { fleetLinkPairs, terminalCount } from "../../engine/optical";
import { visibleLink } from "../../engine/visibility";
import type { Scenario } from "../../engine/types";

/** Middle of a train, or the ascending node of a central plane. */
export function anchorIndex(sc: Scenario) {
  const { planes, per_plane, layout } = sc.fleet;
  return layout === "cluster" ? Math.floor(planes * per_plane / 2) : Math.floor((planes - 1) / 2) * per_plane;
}

/** Optical sight lines in the local frame at the orbital epoch. */
export function sightlines(sc: Scenario,seconds=0) {
  return bearings(sc)(seconds);
}

// The topology is fixed per design. Reuse it when advancing the local orbit.
export function bearings(sc: Scenario, slots?: ReturnType<typeof fleetSlots>) {
  const { planes, per_plane: per } = sc.fleet;
  const count = planes * per;
  const terminals = terminalCount(sc);
  if (count < 2 || !terminals) return () => [];
  const nodes = slots ?? fleetSlots(sc, catalog);
  const origin = anchorIndex(sc);
  const others: number[] = [];
  for (const [a,b] of fleetLinkPairs(sc, count)) {
    if (a === origin) others.push(b);
    if (b === origin) others.push(a);
  }
  const pos = (i: number, t = 0) => new Vector3(...slotPosition(nodes[i], t, catalog));
  return (time:number)=>{
    const p = pos(origin,time);
    const y = p.clone().normalize();
    const x = y.clone().cross(pos(origin, time+1)).normalize();
    const z = x.clone().cross(y);
    const range = catalog.isl_terminals.find(t => t.id === sc.satellite.isl)?.range_km ?? 0;
    const horizon = Math.acos(catalog.physics.earth_radius_km / p.length());
    return others.map(i => {
      const q = pos(i,time);
      const active = visibleLink(p.x, p.y, p.z, q.x, q.y, q.z, catalog.physics.earth_radius_km, range);
      const delta = q.sub(p);
      const distance = delta.length();
      const dip = Math.asin(Math.min(1, distance / (2 * p.length())));
      const bearing = new Vector3(delta.dot(x), 0, delta.dot(z));
      // Opposite sides of a ring have no unique projected bearing.
      if (bearing.lengthSq() < 1e-8) bearing.set(i < per ? 0 : 1, 0, i < per ? 1 : 0);
      bearing.normalize().y = -Math.tan(Math.min(dip, horizon));
      return { dir: bearing.normalize(), active, distance, index: i };
    }).sort((a, b) => a.distance - b.distance).slice(0, Math.min(4, terminals));
  };
}

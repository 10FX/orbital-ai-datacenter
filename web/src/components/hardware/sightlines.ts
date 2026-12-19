import { Vector3 } from "three";
import { catalog } from "../../engine/catalog";
import { fleetSlots, slotPosition } from "../../engine/orbit";
import type { Scenario } from "../../engine/types";

/** Nearest neighbours at the orbital epoch, expressed in the builder's local
 * frame. Only show bearings for occulted neighbours, never a ray through Earth. */
export function sightlines(sc: Scenario) {
  const { planes, per_plane: per, layout } = sc.fleet;
  const count = planes * per;
  const terminals = sc.satellite.isl_count;
  if (count < 2 || !terminals) return [];
  const slots = fleetSlots(sc, catalog);
  const cluster = layout === "cluster";
  const origin = cluster ? Math.floor(count / 2) : 0;
  const others = new Set<number>();
  if (cluster) {
    if (origin > 0) others.add(origin - 1);
    if (origin + 1 < count) others.add(origin + 1);
  } else {
    if (per > 1) { others.add(1); others.add(per - 1); }
    if (planes > 1) { others.add(per); others.add((planes - 1) * per); }
  }
  const pos = (i: number, t = 0) => new Vector3(...slotPosition(slots[i], t, catalog));
  const p = pos(origin);
  const y = p.clone().normalize();
  const x = y.clone().cross(pos(origin, 1)).normalize();
  const z = x.clone().cross(y);
  const range = catalog.isl_terminals.find(t => t.id === sc.satellite.isl)?.range_km ?? 0;
  const horizon = Math.acos(catalog.physics.earth_radius_km / p.length());
  return [...others].map(i => {
    const delta = pos(i).sub(p);
    const distance = delta.length();
    const dip = Math.asin(Math.min(1, distance / (2 * p.length())));
    const active = dip < horizon && distance <= range && distance > 0;
    const bearing = new Vector3(delta.dot(x), 0, delta.dot(z));
    // Opposite sides of a ring have no unique projected bearing.
    if (bearing.lengthSq() < 1e-8) bearing.set(i < per ? 0 : 1, 0, i < per ? 1 : 0);
    bearing.normalize().y = -Math.tan(Math.min(dip, horizon));
    return { dir: bearing.normalize(), active, distance };
  }).sort((a, b) => a.distance - b.distance).slice(0, Math.min(4, terminals));
}

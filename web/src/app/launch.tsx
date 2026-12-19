// Everything on this site is a satellite. The only distinction shown is how it gets to orbit:
// in one launch, or in several launches and assembled there. The engines still model the
// assembled kind as a "station" of docked modules; the site never uses that word.
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { MAX_WINGS, assemblyReason, stationFromScenario } from "../assembly/fromScenario";
import { catalog } from "../engine/catalog";
import { fmt } from "../format";
import { tr } from "../i18n/tr";
import "./launch.css";

/** A design saved as "N docked modules" becomes one satellite with all their GPUs. */
export function flatten(sc: Scenario): Scenario {
  if (sc.node.type !== "station") return sc;
  const cells = Math.max(1, Math.round(sc.node.cells));
  const s = sc.satellite;
  // Hand-sized parts describe one module: scale them with the GPUs, or the merged satellite
  // would get every module's GPUs and only one module's power, battery and radiators.
  const times = (v: number | null | undefined) => (v == null ? v : v * cells);
  return {
    ...sc,
    node: { type: "satellite", cells: 1 },
    // Every module brings its own laser terminals and thrusters: the merged satellite keeps them all.
    satellite: {
      ...s, gpu_count: s.gpu_count * cells, solar_kw: times(s.solar_kw), radiator_m2: times(s.radiator_m2), battery_kwh: times(s.battery_kwh),
      isl_count: Math.round(s.isl_count * cells), thruster_count: s.thruster_count * cells,
    },
  };
}

/** GPUs in one ~100 kW module of the engines' assembled model (35 Rubin GPUs, like ref_100kw). */
const CELL_KW = 100;

/**
 * The reverse of flatten, for the fleet engines (Orbit): a satellite too big for one launch is
 * evaluated as what it is, ~100 kW self-contained modules docked together, instead of one giant
 * satellite with one launch's lasers and wings. Designs that fit one launch are returned as they are.
 */
export function asAssembled(sc: Scenario): Scenario {
  if (sc.node.type === "station") return sc;
  const r = evaluateScenario(sc, catalog);
  if (!assemblyReason(r, sc.satellite.solar_wings, sc.satellite.solar)) return sc;
  const s = sc.satellite;
  const kwPerGpu = r.node.power_kw / Math.max(1, s.gpu_count);
  const perCell = Math.max(1, Math.floor(CELL_KW / Math.max(1e-6, kwPerGpu)));
  const cells = Math.max(2, Math.round(s.gpu_count / perCell));
  const per = (v: number | null | undefined) => (v == null ? v : v / cells);
  const each = (n: number) => Math.max(1, Math.round(n / cells));
  return {
    ...sc,
    node: { type: "station", cells },
    satellite: {
      ...s, gpu_count: Math.max(1, Math.round(s.gpu_count / cells)), solar_kw: per(s.solar_kw), radiator_m2: per(s.radiator_m2), battery_kwh: per(s.battery_kwh),
      // Exact per-cell average for mass, power and bandwidth. Rounding up
      // here used to give a 200-cell station at least 200 laser terminals.
      isl_count: s.isl_count / cells, thruster_count: s.thruster_count > 0 ? each(s.thruster_count) : 0,
      // A ~100 kW module flies a few wings; the builder's count is per power segment of the whole station.
      solar_wings: Math.min(s.solar_wings, MAX_WINGS),
    },
  };
}

export interface LaunchKind {
  assembled: boolean;
  launches: number;
}

const cache = new Map<string, number>();
// The visitor's assumptions change module masses: launch counts are recomputed after each change.
if (typeof window !== "undefined") window.addEventListener("orbital-assumptions", () => cache.clear());

/** One launch, or assembled in orbit: then as many launches as the builder's modules need. */
export function launchKind(r: ScenarioResult, sc: Scenario): LaunchKind {
  const assembled = r.node.type === "station" || !!assemblyReason(r, sc.satellite.solar_wings, sc.satellite.solar);
  if (!assembled) return { assembled, launches: 1 };
  const flat = flatten(sc);
  const key = JSON.stringify(flat.satellite);
  if (!cache.has(key)) cache.set(key, stationFromScenario(flat, catalog).merged.launch.launches);
  return { assembled, launches: cache.get(key)! };
}

export function LaunchBadge({ k, approx = false }: { k: LaunchKind; approx?: boolean }) {
  return k.assembled ? (
    <span className="lb lb-asm" title={tr("Too big for one launch: built in orbit from modules that each fit one launch.", "Trop gros pour un seul lancement : monté en orbite à partir de modules qui tiennent chacun dans un lancement.")}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M3 12h18M7 8v8M12 8v8M17 8v8" /></svg>
      {tr("Assembled in orbit", "Assemblé en orbite")} · {approx ? "~" : ""}{fmt(k.launches, 0)} {tr("launches", "lancements")}
    </span>
  ) : (
    <span className="lb lb-one" title={tr("Fits one launch, wings and radiators included.", "Tient dans un seul lancement, ailes et radiateurs compris.")}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 3v14M8 13l4 4 4-4M6 21h12" transform="rotate(180 12 12)" /></svg>
      {tr("One launch", "Un seul lancement")}
    </span>
  );
}

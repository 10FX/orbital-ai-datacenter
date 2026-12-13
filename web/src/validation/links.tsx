// Where the validation bench meets the rest of the site: each limit sheet and each component
// card says which real spacecraft or training run its numbers were checked against, and how far off
// the engine is. The bench itself stays on /validation.
import { useMemo } from "react";
import { fmt } from "../format";
import { isFr, tr } from "../i18n/tr";
import { BENCHMARKS, runBench, type BenchResult, type Verdict } from "./benchmarks";
import "./validation.css";

/** Limit (or check) id → the benches that test the physics behind it. */
export const LIMIT_BENCH: Record<string, string[]> = {
  solar_wing_stiffness: ["irosa_power_density"],
  wing_mode: ["irosa_power_density"],
  deployed_area: ["irosa_power_density"],
  power_supply: ["irosa_power_density"],
  power_balance: ["irosa_power_density"],
  heat_balance: ["iss_radiator_flux", "ai1_radiator"],
  junction: ["iss_radiator_flux"],
  junction_temp: ["iss_radiator_flux"],
  radiator_stiffness: ["iss_radiator_mass"],
  body_radiator_area: ["iss_radiator_flux", "ai1_radiator"],
  launch_mass: ["starcloud1_mass", "iss_radiator_mass"],
  module_launch: ["iss_radiator_mass"],
  propellant: ["iss_period"],
  reboost: ["iss_period"],
  isl_bandwidth: ["laser_rate", "diloco_bandwidth", "dp_sync_bandwidth"],
  isl_range: ["laser_rate"],
  training: ["solar_open_throughput", "mfu_best_runs"],
  gradients: ["diloco_bandwidth", "dp_sync_bandwidth", "laser_rate"],
};

/** Catalogue part id → the benches that use it. */
export const COMPONENT_BENCH: Record<string, string[]> = {
  iss_heritage: ["iss_radiator_flux", "iss_radiator_mass"],
  si_rollout: ["irosa_power_density"],
  iii_v_rollout: ["irosa_power_density"],
  h100: ["starcloud1_mass"],
  tpu_v6e: ["suncatcher_tpus"],
  rubin: ["solar_open_throughput", "mfu_best_runs"],
  b300: ["solar_open_throughput"],
  scot80: ["laser_rate"],
  lct_100g: ["laser_rate"],
};

let cache: Map<string, BenchResult> | null = null;
// The engine side of each bench follows the visitor's assumptions: recompute when they change.
if (typeof window !== "undefined") window.addEventListener("orbital-assumptions", () => (cache = null));
function results(): Map<string, BenchResult> {
  if (!cache) cache = new Map(runBench(BENCHMARKS).map((r) => [r.id, r]));
  return cache;
}

export function verdictLabel(v: Verdict): string {
  switch (v) {
    case "match": return tr("Matches", "Concorde");
    case "calibrated": return tr("Calibrated", "Calé");
    case "optimistic": return tr("Engine optimistic", "Moteur optimiste");
    case "pessimistic": return tr("Engine cautious", "Moteur prudent");
  }
}

export function gapText(r: BenchResult): string {
  const ratio = r.value / r.reality;
  if (ratio >= 2 || ratio <= 0.5) return `×${fmt(ratio, ratio < 1 ? 2 : 1)}`;
  const p = Math.round(r.gap * 100);
  return p === 0 ? "0 %" : `${p > 0 ? "+" : "−"}${fmt(Math.abs(p), 0)} %`;
}

export const benchesFor = (ids: string[] | undefined): BenchResult[] => (ids ?? []).map((id) => results().get(id)).filter((x): x is BenchResult => !!x);

/** One line per bench: what was measured, the engine's gap, and the verdict. */
export function BenchLines({ ids, compact = false }: { ids: string[] | undefined; compact?: boolean }) {
  const list = useMemo(() => benchesFor(ids), [ids]);
  if (!list.length) return null;
  return (
    <ul className={`bench-lines ${compact ? "compact" : ""}`}>
      {list.map((r) => (
        <li key={r.id} className={`v-${r.verdict}`}>
          <a href={`/validation#${r.id}`}>
            <span className="bl-what">{r.craft} · {isFr() ? r.title[1] : r.title[0]}</span>
            <span className="bl-gap num">{gapText(r)}</span>
            <span className="vpill">{verdictLabel(r.verdict)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

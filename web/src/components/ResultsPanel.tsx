import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { ScenarioResult, ScalingWall } from "../engine/scenario";
import type { Limit, Scenario } from "../engine/types";
import { COMPONENT_COLORS, COMPONENT_LABELS, fmt, mass, power, ratioColor, si, usd } from "../format";
import Seg from "../ui/Seg";

interface Props {
  scenario: Scenario;
  result: ScenarioResult;
  walls: ScalingWall[];
  highlight: string | null;
  onHighlight: (id: string | null) => void;
}

const BREAKDOWN = ["compute", "shielding", "solar", "radiators", "thermal_loop", "battery", "isl", "propulsion", "propellant", "structure"] as const;
type Tab = "mass" | "limits" | "growth" | "fleet";

function LimitRow({ l }: { l: Limit }) {
  const pct = Math.min(1.25, l.ratio) / 1.25;
  const digits = Math.abs(l.limit) < 1 ? 3 : Math.abs(l.limit) < 100 ? 1 : 0;
  return (
    <div className="limit" title={l.detail}>
      <div className="limit-top">
        <span className="limit-name">
          {l.label}
          {l.soft ? <span className="tag">heritage</span> : null}
          {l.approx ? <span className="tag">approx.</span> : null}
        </span>
        <span className="limit-val num">
          {fmt(l.value, digits)} / {fmt(l.limit, digits)} {l.unit}
        </span>
      </div>
      <div className="bar">
        <motion.div initial={false} animate={{ width: `${pct * 100}%` }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} style={{ background: ratioColor(l.ratio, l.soft) }} />
        <span className="tick" style={{ left: `${(1 / 1.25) * 100}%` }} />
      </div>
    </div>
  );
}

function Stat({ v, l }: { v: string; l: string }) {
  return (
    <div className="stat">
      <div className="stat-v num">{v}</div>
      <div className="stat-l">{l}</div>
    </div>
  );
}

export default function ResultsPanel({ scenario, result: r, walls, highlight, onHighlight }: Props) {
  const [tab, setTab] = useState<Tab>("mass");
  const s = r.sat;
  const station = r.node.type === "station";
  const first = r.first;
  const hardFail = r.limits.find((l) => l.ratio > 1 && !l.soft);
  const softFail = r.limits.find((l) => l.ratio > 1 && l.soft);
  const status = hardFail ? "bad" : softFail || (first && first.ratio > 0.8) ? "warn" : "ok";
  const total = s.mass_kg.total;
  const unit = station ? "cells" : "GPUs";
  const maxWall = Math.max(1, ...walls.map((w) => w.max_power_kw ?? 0));
  const currentKw = station ? r.node.power_kw : s.power.compute_kw;
  const training = r.workload.kind === "training";
  const verdict = hardFail ? "Not feasible" : softFail ? "Beyond anything flown" : status === "warn" ? "Feasible, near a limit" : "Feasible";
  const top = hardFail ?? first;
  const figure = hardFail ? `${fmt(hardFail.ratio, 1)}× the limit` : first ? (first.ratio > 1 ? `${fmt(first.ratio, 1)}× past heritage` : `${Math.round(first.ratio * 100)} % of the limit`) : "";

  return (
    <div className="results">
      <div className={`verdict ${status}`}>
        <div className="verdict-label">
          <span className="dot" />
          {verdict}
        </div>
        <div className="verdict-h">
          {hardFail ? "Blocked by " : first && first.ratio <= 1 ? "Closest: " : ""}
          {top?.label}
        </div>
        {figure ? <div className="verdict-fig num">{figure}</div> : null}
        <p className="verdict-d">{(hardFail ?? first)?.detail}</p>
        {!hardFail && walls[0]?.max_power_kw ? (
          <p className="verdict-d">
            Scaled up, the first wall is <b>{walls[0].label}</b> at {power(walls[0].max_power_kw)}.
          </p>
        ) : null}
      </div>

      <div className="stats">
        <Stat v={power(station ? r.node.power_kw : s.power.compute_kw)} l={station ? "per station" : "of compute"} />
        <Stat v={mass(station ? r.node.mass_kg : total)} l={station ? `${fmt(r.node.span_m, 0)} m across` : "launch mass"} />
        <Stat v={`${fmt(s.kpi.kg_per_kw, 1)}`} l="kg per kW" />
        <Stat v={`${fmt(r.cost_usd.vs_ground, 1)}×`} l="cost per MW vs ground" />
      </div>

      <div className="tabs-wrap">
        <Seg<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { id: "mass", label: "Mass" },
            { id: "limits", label: "Limits" },
            { id: "growth", label: "Growth" },
            { id: "fleet", label: station ? "Station" : "Fleet" },
          ]}
        />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
          {tab === "mass" ? (
            <div className="tab">
              <div className="tab-intro">
                Where the {mass(total)} of each {station ? "cell" : "satellite"} goes. Hover a line to find it in 3D.
              </div>
              <div className="stack">
                {BREAKDOWN.map((k) => (
                  <div
                    key={k}
                    title={`${COMPONENT_LABELS[k]}: ${mass(s.mass_kg[k])}`}
                    style={{ width: `${(s.mass_kg[k] / total) * 100}%`, background: COMPONENT_COLORS[k], opacity: highlight && highlight !== k ? 0.25 : 1 }}
                    onMouseEnter={() => onHighlight(k)}
                    onMouseLeave={() => onHighlight(null)}
                  />
                ))}
              </div>
              <div className="legend">
                {BREAKDOWN.map((k) => (
                  <div key={k} className={`legend-row ${highlight === k ? "hl" : ""}`} onMouseEnter={() => onHighlight(k)} onMouseLeave={() => onHighlight(null)}>
                    <span className="sw" style={{ background: COMPONENT_COLORS[k] }} />
                    <span className="legend-name">{COMPONENT_LABELS[k]}</span>
                    <span className="num">{mass(s.mass_kg[k])}</span>
                    <span className="num dim">{fmt((s.mass_kg[k] / total) * 100, 0)} %</span>
                  </div>
                ))}
              </div>
              <div className="mini-grid">
                <Stat v={`${fmt(s.area_m2.solar, 0)} m²`} l="solar wings" />
                <Stat v={`${fmt(s.area_m2.radiators, 0)} m²`} l="radiators" />
                <Stat v={`${fmt(s.volume_l.packed / 1000, 1)} m³`} l="stowed" />
                <Stat v={`${fmt(s.perf.pflops_fp8, 0)} PF`} l="FP8 dense" />
                <Stat v={`${fmt(s.thermal.heat_kw, 0)} kW`} l="heat rejected" />
                <Stat v={`${fmt(s.perf.isl_gbps, 0)} Gb/s`} l="laser links" />
              </div>
              <p className="tab-note">
                {s.launch.per_launch} per {scenario.satellite.launcher.replace(/_/g, " ")} launch ({s.launch.binding}-limited). Eclipse {fmt(s.orbit.eclipse_min, 1)} of{" "}
                {fmt(s.orbit.period_min, 1)} min, battery {fmt(s.battery.energy_kwh, 0)} kWh, Δv {fmt(s.propulsion.dv_total_m_s, 0)} m/s.
              </p>
            </div>
          ) : tab === "limits" ? (
            <div className="tab">
              <div className="tab-intro">Every physical check, tightest first. The tick marks the limit. Hover a line for the physics.</div>
              {r.limits.map((l) => (
                <LimitRow key={l.id} l={l} />
              ))}
            </div>
          ) : tab === "growth" ? (
            <div className="tab">
              <div className="tab-intro">
                Keep adding {unit}: the power at which each wall stops this design. Log scale.
              </div>
              {walls.map((w) => {
                const passed = w.max_power_kw !== null && w.max_power_kw < currentKw;
                return (
                  <div key={w.id} className="wall" title={w.max_size === null ? "Never binds in the explored range" : `${fmt(w.max_size, 0)} ${unit}`}>
                    <div className="limit-top">
                      <span className="limit-name">{w.label}</span>
                      <span className="limit-val num">{w.max_power_kw === null ? "never" : power(w.max_power_kw)}</span>
                    </div>
                    <div className="bar">
                      <motion.div
                        initial={false}
                        animate={{ width: `${w.max_power_kw === null ? 100 : Math.max(2, (Math.log10(1 + w.max_power_kw) / Math.log10(1 + maxWall)) * 100)}%` }}
                        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                        style={{ background: passed ? "var(--bad)" : "var(--accent)" }}
                      />
                    </div>
                  </div>
                );
              })}
              <p className="tab-note">
                {walls[0] && walls[0].max_power_kw !== null
                  ? `First wall: ${walls[0].label} at ${power(walls[0].max_power_kw)} (${fmt(walls[0].max_size, 0)} ${unit}).`
                  : "No wall in the explored range."}
              </p>
            </div>
          ) : (
            <div className="tab">
              <div className="mini-grid">
                <Stat v={`${fmt(r.fleet.power_mw, 1)} MW`} l={`${r.fleet.nodes} node${r.fleet.nodes > 1 ? "s" : ""}`} />
                <Stat v={si(r.fleet.gpus, 1)} l="GPUs" />
                <Stat v={`${fmt(r.fleet.mass_t, 0)} t`} l="in orbit" />
                <Stat v={Number.isFinite(r.fleet.launches) ? fmt(r.fleet.launches, 0) : "∞"} l="launches" />
                <Stat v={usd(r.cost_usd.total)} l="lifetime cost" />
                <Stat v={`${fmt(r.workload.efficiency * 100, 1)} %`} l="effective MFU" />
              </div>
              <div className="big-answer">
                <div className="stat-l">{training ? "Time to train" : "Tokens served"}</div>
                <div className="big-answer-v num">
                  {training ? (r.workload.train_days === null ? "—" : `${fmt(r.workload.train_days, 0)} days`) : `${si(r.workload.tokens_per_s ?? 0, 1)}/s`}
                </div>
                <div className="stat-l">{r.workload.name}</div>
              </div>
              <p className="tab-note">
                Needs at least {fmt(r.workload.min_gpus_per_replica, 0)} GPUs per model copy, which {r.workload.fits_in_node ? "fits" : "does not fit"} in one node of{" "}
                {fmt(r.node.gpus, 0)}. {r.workload.note}
                {r.workload.required_gbps_per_node > 0
                  ? ` Links: ${fmt(r.workload.required_gbps_per_node / 1000, 2)} Tbit/s needed per node, ${fmt(r.workload.provided_gbps_per_node / 1000, 2)} available.`
                  : ""}
              </p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <p className="panel-foot">
        First-order model, see <a href="https://github.com/10FX/orbital-ai-datacenter/blob/main/docs/MODEL.md" target="_blank" rel="noreferrer">MODEL.md</a>. Cost per MW over 20 years, against
        ~265 M$/MW on the ground (BCG 2026).
      </p>
    </div>
  );
}

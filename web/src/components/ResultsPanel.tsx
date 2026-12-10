import type { ScenarioResult, ScalingWall } from "../engine/scenario";
import type { Limit, Scenario } from "../engine/types";
import { COMPONENT_COLORS, COMPONENT_LABELS, fmt, mass, power, ratioColor, si, usd } from "../format";

interface Props {
  scenario: Scenario;
  result: ScenarioResult;
  walls: ScalingWall[];
  highlight: string | null;
  onHighlight: (id: string | null) => void;
}

const BREAKDOWN = ["compute", "shielding", "solar", "radiators", "thermal_loop", "battery", "isl", "propulsion", "propellant", "structure"] as const;

function LimitRow({ l }: { l: Limit }) {
  const pct = Math.min(1.25, l.ratio) / 1.25;
  const digits = Math.abs(l.limit) < 1 ? 3 : Math.abs(l.limit) < 100 ? 1 : 0;
  return (
    <div className="limit" title={l.detail}>
      <div className="top">
        <span className="name">
          {l.label}
          {l.approx ? <span className="tag">approx.</span> : null}
          {l.soft ? <span className="tag">soft</span> : null}
        </span>
        <span className="val">
          {fmt(l.value, digits)} / {fmt(l.limit, digits)} {l.unit}
        </span>
      </div>
      <div className="bar">
        <div style={{ width: `${pct * 100}%`, background: ratioColor(l.ratio, l.soft) }} />
        <span className="one" style={{ left: `${(1 / 1.25) * 100}%` }} />
      </div>
    </div>
  );
}

export default function ResultsPanel({ scenario, result: r, walls, highlight, onHighlight }: Props) {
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

  return (
    <>
      <div className={`callout ${status}`}>
        <div className="t">
          {hardFail ? "Not feasible" : softFail ? "Possible, beyond anything flown so far" : status === "warn" ? "Feasible, close to a limit" : "Feasible"}
        </div>
        <div className="h">
          {hardFail
            ? `Blocked by: ${hardFail.label}`
            : first
              ? `${first.ratio > 1 ? "Beyond" : "Closest limit"}: ${first.label} (${first.ratio > 1 ? `${fmt(first.ratio, 1)}×` : `${Math.round(first.ratio * 100)} %`})`
              : ""}
        </div>
        <div className="hint">{(hardFail ?? first)?.detail}</div>
        {!hardFail && walls[0]?.max_power_kw ? (
          <div className="hint">
            Growing it, the first wall is <b>{walls[0].label}</b> at {power(walls[0].max_power_kw)}.
          </div>
        ) : null}
      </div>

      <div className="section">
        <h3>
          {station ? "Cell" : "Satellite"} budget <span>{fmt(s.kpi.kg_per_kw, 1)} kg/kW</span>
        </h3>
        <div className="kpis">
          <div className="kpi"><div className="v">{power(s.power.compute_kw)}</div><div className="l">compute</div></div>
          <div className="kpi"><div className="v">{mass(total)}</div><div className="l">launch mass</div></div>
          <div className="kpi"><div className="v">{fmt(s.volume_l.packed / 1000, 1)} m³</div><div className="l">stowed volume</div></div>
          <div className="kpi"><div className="v">{fmt(s.area_m2.solar, 0)} m²</div><div className="l">solar wings</div></div>
          <div className="kpi"><div className="v">{fmt(s.area_m2.radiators, 0)} m²</div><div className="l">radiators</div></div>
          <div className="kpi"><div className="v">{fmt(s.perf.pflops_fp8, 0)} PF</div><div className="l">FP8 dense</div></div>
          <div className="kpi"><div className="v">{fmt(s.power.array_bol_kw, 0)} kW</div><div className="l">array, start of life</div></div>
          <div className="kpi"><div className="v">{fmt(s.thermal.heat_kw, 0)} kW</div><div className="l">heat rejected</div></div>
          <div className="kpi"><div className="v">{fmt(s.perf.isl_gbps, 0)} Gb/s</div><div className="l">laser links</div></div>
        </div>
        <div className="stack">
          {BREAKDOWN.map((k) => (
            <div key={k} title={`${COMPONENT_LABELS[k]}: ${mass(s.mass_kg[k])}`}
              style={{ width: `${(s.mass_kg[k] / total) * 100}%`, background: COMPONENT_COLORS[k], opacity: highlight && highlight !== k ? 0.35 : 1 }}
              onMouseEnter={() => onHighlight(k)} onMouseLeave={() => onHighlight(null)} />
          ))}
        </div>
        <div className="legend">
          <span className="muted">Block</span><span className="num">mass</span><span className="num">volume</span>
          {BREAKDOWN.map((k) => (
            <div key={k} style={{ display: "contents" }} onMouseEnter={() => onHighlight(k)} onMouseLeave={() => onHighlight(null)}>
              <span className={highlight === k ? "hl" : ""}><span className="sw" style={{ background: COMPONENT_COLORS[k] }} />{COMPONENT_LABELS[k]}</span>
              <span className="num">{mass(s.mass_kg[k])}</span>
              <span className="num">{fmt(s.volume_l[k], 0)} L</span>
            </div>
          ))}
        </div>
        <div className="hint">
          {s.launch.per_launch} per {scenario.satellite.launcher.replace(/_/g, " ")} launch ({s.launch.binding}-limited) · eclipse {fmt(s.orbit.eclipse_min, 1)} min of {fmt(s.orbit.period_min, 1)} · battery {fmt(s.battery.energy_kwh, 0)} kWh · Δv {fmt(s.propulsion.dv_total_m_s, 0)} m/s · inclination {fmt(s.orbit.inclination_deg, 1)}°
        </div>
      </div>

      <div className="section">
        <h3>Physical limits <span>most constraining first</span></h3>
        {r.limits.map((l) => <LimitRow key={l.id} l={l} />)}
        <div className="hint">Bar = value / limit; the white tick is the limit. Hover a line for the physics behind it.</div>
      </div>

      <div className="section walls">
        <h3>Growth walls <span>grow {unit} until…</span></h3>
        {walls.map((w) => (
          <div key={w.id} className="w" title={w.max_size === null ? "Never binds in the explored range" : `${fmt(w.max_size, 0)} ${unit}`}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{w.label}</span>
              </div>
              <div className="bar">
                <div className="wb" style={{ width: `${w.max_power_kw === null ? 100 : Math.max(2, (Math.log10(1 + w.max_power_kw) / Math.log10(1 + maxWall)) * 100)}%`, background: w.max_power_kw !== null && w.max_power_kw < currentKw ? "var(--bad)" : "var(--accent)" }} />
              </div>
            </div>
            <span className="val muted" style={{ textAlign: "right" }}>{w.max_power_kw === null ? "never" : power(w.max_power_kw)}</span>
          </div>
        ))}
        <div className="hint">
          {walls[0] && walls[0].max_power_kw !== null
            ? `First wall: ${walls[0].label} at ${power(walls[0].max_power_kw)} (${fmt(walls[0].max_size, 0)} ${unit}). Log scale.`
            : "No wall in the explored range."}
        </div>
      </div>

      <div className="section">
        <h3>{station ? "Station" : "Fleet"} &amp; workload</h3>
        <div className="kpis">
          <div className="kpi"><div className="v">{fmt(r.fleet.power_mw, 1)} MW</div><div className="l">{r.fleet.nodes} node{r.fleet.nodes > 1 ? "s" : ""}</div></div>
          <div className="kpi"><div className="v">{si(r.fleet.gpus, 1)}</div><div className="l">GPUs</div></div>
          <div className="kpi"><div className="v">{fmt(r.fleet.mass_t, 0)} t</div><div className="l">in orbit</div></div>
          <div className="kpi"><div className="v">{Number.isFinite(r.fleet.launches) ? fmt(r.fleet.launches, 0) : "∞"}</div><div className="l">launches</div></div>
          <div className="kpi"><div className="v">{usd(r.cost_usd.total)}</div><div className="l">lifetime cost</div></div>
          <div className="kpi"><div className="v">{fmt(r.cost_usd.vs_ground, 1)}×</div><div className="l">cost per MW vs ground</div></div>
          {station ? (
            <div className="kpi"><div className="v">{fmt(r.node.span_m, 0)} m</div><div className="l">station span</div></div>
          ) : null}
          <div className="kpi"><div className="v">{fmt(r.workload.efficiency * 100, 1)} %</div><div className="l">effective MFU</div></div>
          <div className="kpi">
            <div className="v">{r.workload.kind === "training" ? (r.workload.train_days === null ? "—" : `${fmt(r.workload.train_days, 0)} d`) : `${si(r.workload.tokens_per_s ?? 0, 1)}/s`}</div>
            <div className="l">{r.workload.kind === "training" ? "training time" : "tokens served"}</div>
          </div>
        </div>
        <div className="hint">
          {r.workload.name}: needs ≥ {fmt(r.workload.min_gpus_per_replica, 0)} GPUs per replica ({r.workload.fits_in_node ? "fits" : "does not fit"} in one node of {fmt(r.node.gpus, 0)}). {r.workload.note}
          {r.workload.required_gbps_per_node > 0 ? ` Links: ${fmt(r.workload.required_gbps_per_node / 1000, 2)} Tbit/s needed per node, ${fmt(r.workload.provided_gbps_per_node / 1000, 2)} provided.` : ""}
        </div>
      </div>
      <div className="footer">
        Simplified first-order model (docs/MODEL.md). Cost per MW is scaled to 20 years to compare with ground datacenters (~265 M USD/MW, BCG 2026).
      </div>
    </>
  );
}

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { ScenarioResult, ScalingWall } from "../engine/scenario";
import type { Limit, Scenario } from "../engine/types";
import { COMPONENT_COLORS, COMPONENT_LABELS, fmt, mass, power, ratioColor, si, usd } from "../format";
import Seg from "../ui/Seg";
import { getLang, t } from "../i18n";
import { COMPONENT_LABELS_FR, limitDetail, limitLabel, unit as tunit, workloadNote, itemName } from "../i18n/domain";
import { catalog } from "../engine/catalog";
import { explainLimit } from "../explain/explain";
import LimitSheet, { type SheetData } from "../explain/LimitSheet";

const compLabel = (k: string) => (getLang() === "fr" ? COMPONENT_LABELS_FR[k] : COMPONENT_LABELS[k]);

interface Props {
  scenario: Scenario;
  result: ScenarioResult;
  walls: ScalingWall[];
  highlight: string | null;
  onHighlight: (id: string | null) => void;
}

const BREAKDOWN = ["compute", "host", "shielding", "solar", "radiators", "thermal_loop", "battery", "pmad", "isl", "downlink", "adcs", "avionics", "propulsion", "propellant", "structure"] as const;
type Tab = "mass" | "limits" | "growth" | "fleet";

function LimitRow({ l, r, sc, onOpen }: { l: Limit; r: ScenarioResult; sc: Scenario; onOpen: (d: SheetData) => void }) {
  const pct = Math.min(1.25, l.ratio) / 1.25;
  const digits = Math.abs(l.limit) < 1 ? 3 : Math.abs(l.limit) < 100 ? 1 : 0;
  const ex = explainLimit(l.id, sc, r);
  const open = () =>
    ex && onOpen({ title: limitLabel(l, sc), ex: { ...ex, why: ex.why[0] ? ex.why : [limitDetail(l, r, sc), limitDetail(l, r, sc)] }, head: { value: `${fmt(l.value, digits)}`, limit: `${fmt(l.limit, digits)} ${tunit(l.unit)}`, ratio: l.ratio } });
  return (
    <div
      className={`limit${ex ? " clickable" : ""}`}
      title={ex ? undefined : limitDetail(l, r, sc)}
      role={ex ? "button" : undefined}
      tabIndex={ex ? 0 : undefined}
      onClick={open}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open())}
    >
      <div className="limit-top">
        <span className="limit-name">
          {limitLabel(l, sc)}
          {l.soft ? <span className="tag">{t.results.heritage}</span> : null}
          {l.approx ? <span className="tag">{t.results.approx}</span> : null}
          {ex ? <span className="limit-more">{t.results.details}</span> : null}
        </span>
        <span className="limit-val num">
          {fmt(l.value, digits)} / {fmt(l.limit, digits)} {tunit(l.unit)}
        </span>
      </div>
      <div className="bar">
        <motion.div initial={false} animate={{ width: `${pct * 100}%` }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} style={{ background: ratioColor(l.ratio, l.soft) }} />
        <span className="tick" style={{ left: `${(1 / 1.25) * 100}%` }} />
      </div>
    </div>
  );
}

/** Limits about the training run rather than the satellite itself. */
const MISSION = new Set(["model_fit", "isl_bandwidth", "isl_range", "launch_cadence", "budget"]);
const modelName = (sc: Scenario) => itemName(catalog.models.find((m) => m.id === sc.workload) ?? { id: sc.workload, name: sc.workload });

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
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const s = r.sat;
  const station = r.node.type === "station";
  // The verdict says whether the satellite holds physically. Whether it can train the chosen model is a mission question,
  // answered on its own line (and on the Orbit page, where satellites are flown together).
  const physical = r.limits.filter((l) => !MISSION.has(l.id));
  const first = physical.reduce<Limit | null>((m, l) => (!m || l.ratio > m.ratio ? l : m), null);
  const hardFail = physical.find((l) => l.ratio > 1 && !l.soft);
  const softFail = physical.find((l) => l.ratio > 1 && l.soft);
  const fit = r.limits.find((l) => l.id === "model_fit" && l.ratio > 1);
  const days = r.workload.train_days;
  const status = hardFail ? "bad" : softFail || (first && first.ratio > 0.8) ? "warn" : "ok";
  const total = s.mass_kg.total;
  const unit = station ? t.results.unitCells : t.results.unitGpus;
  const maxWall = Math.max(1, ...walls.map((w) => w.max_power_kw ?? 0));
  const currentKw = station ? r.node.power_kw : s.power.compute_kw;
  const verdict = hardFail ? t.results.notFeasible : softFail ? t.results.beyond : status === "warn" ? t.results.near : t.results.feasible;
  const top = hardFail ?? first;
  const figure = hardFail ? t.results.timesLimit(fmt(hardFail.ratio, 1)) : first ? (first.ratio > 1 ? t.results.pastHeritage(fmt(first.ratio, 1)) : t.results.pctLimit(Math.round(first.ratio * 100))) : "";

  return (
    <div className="results">
      <div className={`verdict ${status}`}>
        <div className="verdict-label">
          <span className="dot" />
          {verdict}
        </div>
        <div className="verdict-h">
          {hardFail ? t.results.blockedBy : first && first.ratio <= 1 ? t.results.closest : ""}
          {top ? limitLabel(top, scenario) : null}
        </div>
        {figure ? <div className="verdict-fig num">{figure}</div> : null}
        <p className="verdict-d">{top ? limitDetail(top, r, scenario) : null}</p>
        {!hardFail ? (
          <p className="verdict-mission">
            {fit
              ? t.results.missionSplit(modelName(scenario), fmt(r.workload.min_gpus_per_replica, 0))
              : days
                ? r.fleet.nodes > 1
                  ? t.results.missionFleetDays(modelName(scenario), fmt(r.fleet.nodes, 0), fmt(days, 0))
                  : t.results.missionDays(modelName(scenario), fmt(days, 0))
                : t.results.missionNo(modelName(scenario))}
          </p>
        ) : null}
        {!hardFail && walls[0]?.max_power_kw ? (
          <p className="verdict-d">
            {t.results.firstWall1}
            <b>{limitLabel(walls[0], scenario)}</b>
            {t.results.firstWall2(power(walls[0].max_power_kw))}
          </p>
        ) : null}
      </div>

      <div className="stats">
        <Stat v={power(station ? r.node.power_kw : s.power.compute_kw)} l={station ? t.results.perStation : t.results.ofCompute} />
        <Stat v={mass(station ? r.node.mass_kg : total)} l={station ? t.results.across(fmt(r.node.span_m, 0)) : t.results.launchMass} />
        <Stat v={`${fmt(s.kpi.kg_per_kw, 1)}`} l={t.results.kgPerKw} />
        <Stat v={`${fmt(r.cost_usd.vs_ground, 1)}×`} l={t.results.vsGround} />
      </div>

      <div className="tabs-wrap">
        <Seg<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { id: "mass", label: t.results.tabMass },
            { id: "limits", label: t.results.tabLimits },
            { id: "growth", label: t.results.tabGrowth },
            { id: "fleet", label: station ? t.results.tabStation : t.results.tabFleet },
          ]}
        />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
          {tab === "mass" ? (
            <div className="tab">
              <div className="tab-intro">
                {t.results.massIntro(mass(total), station)}
              </div>
              <div className="stack">
                {BREAKDOWN.map((k) => (
                  <div
                    key={k}
                    title={`${compLabel(k)}: ${mass(s.mass_kg[k])}`}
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
                    <span className="legend-name">{compLabel(k)}</span>
                    <span className="num">{mass(s.mass_kg[k])}</span>
                    <span className="num dim">{fmt((s.mass_kg[k] / total) * 100, 0)} %</span>
                  </div>
                ))}
              </div>
              <div className="mini-grid">
                <Stat v={`${fmt(s.area_m2.solar, 0)} m²`} l={t.results.solarWings} />
                <Stat v={`${fmt(s.area_m2.radiators, 0)} m²`} l={t.results.radiators} />
                <Stat v={`${fmt(s.volume_l.packed / 1000, 1)} m³`} l={t.results.stowed} />
                <Stat v={`${fmt(s.perf.pflops_fp8, 0)} PF`} l={t.results.fp8} />
                <Stat v={`${fmt(s.thermal.heat_kw, 0)} kW`} l={t.results.heat} />
                <Stat v={`${fmt(s.perf.isl_gbps, 0)} Gb/s`} l={t.results.lasers} />
              </div>
              <p className="tab-note">
                {t.results.massNote(
                  s.launch.per_launch,
                  itemName(catalog.launchers.find((x) => x.id === scenario.satellite.launcher) ?? { id: "", name: scenario.satellite.launcher }),
                  s.launch.binding,
                  fmt(s.orbit.eclipse_min, 1),
                  fmt(s.orbit.period_min, 1),
                  fmt(s.battery.energy_kwh, 0),
                  fmt(s.propulsion.dv_total_m_s, 0),
                )}
              </p>
            </div>
          ) : tab === "limits" ? (
            <div className="tab">
              <div className="tab-intro">{t.results.limitsIntro}</div>
              {r.limits.map((l) => (
                <LimitRow key={l.id} l={l} r={r} sc={scenario} onOpen={setSheet} />
              ))}
            </div>
          ) : tab === "growth" ? (
            <div className="tab">
              <div className="tab-intro">
                {t.results.growthIntro(unit)}
              </div>
              {walls.map((w) => {
                const passed = w.max_power_kw !== null && w.max_power_kw < currentKw;
                return (
                  <div key={w.id} className="wall" title={w.max_size === null ? t.results.neverBinds : `${fmt(w.max_size, 0)} ${unit}`}>
                    <div className="limit-top">
                      <span className="limit-name">{limitLabel(w, scenario)}</span>
                      <span className="limit-val num">{w.max_power_kw === null ? t.results.never : power(w.max_power_kw)}</span>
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
                  ? t.results.firstWallNote(limitLabel(walls[0], scenario), power(walls[0].max_power_kw), fmt(walls[0].max_size, 0), unit)
                  : t.results.noWall}
              </p>
            </div>
          ) : (
            <div className="tab">
              <div className="mini-grid">
                <Stat v={`${fmt(r.fleet.power_mw, 1)} MW`} l={t.results.nodes(r.fleet.nodes)} />
                <Stat v={si(r.fleet.gpus, 1)} l={t.results.gpus} />
                <Stat v={`${fmt(r.fleet.mass_t, 0)} t`} l={t.results.inOrbit} />
                <Stat v={Number.isFinite(r.fleet.launches) ? fmt(r.fleet.launches, 0) : "∞"} l={t.results.launches} />
                <Stat v={usd(r.cost_usd.total)} l={t.results.lifetimeCost} />
                <Stat v={`${fmt(r.workload.efficiency * 100, 1)} %`} l={t.results.mfu} />
              </div>
              <div className="big-answer">
                <div className="stat-l">{t.results.timeToTrain}</div>
                <div className="big-answer-v num">
                  {r.workload.train_days === null ? "—" : `${fmt(r.workload.train_days, 0)} ${t.results.days}`}
                </div>
                <div className="stat-l">{itemName({ id: scenario.workload, name: r.workload.name })}</div>
              </div>
              <p className="tab-note">
                {t.results.fitNote(fmt(r.workload.min_gpus_per_replica, 0), r.workload.fits_in_node, fmt(r.node.gpus, 0))} {workloadNote(r.workload.note)}
                {r.workload.required_gbps_per_node > 0
                  ? t.results.linksNote(fmt(r.workload.required_gbps_per_node / 1000, 2), fmt(r.workload.provided_gbps_per_node / 1000, 2))
                  : ""}
              </p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <p className="panel-foot">
        {t.results.foot1}
        <a href="https://github.com/10FX/orbital-ai-datacenter/blob/main/docs/MODEL.md" target="_blank" rel="noreferrer">
          MODEL.md
        </a>
        {t.results.foot2}
      </p>
      <LimitSheet data={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}

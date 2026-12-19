import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { firstHardWall, type ScenarioResult, type ScalingWall } from "../engine/scenario";
import type { Limit, Scenario } from "../engine/types";
import { COMPONENT_COLORS, COMPONENT_LABELS, fmt, mass, power, ratioColor } from "../format";
import Seg from "../ui/Seg";
import { getLang, t } from "../i18n";
import { COMPONENT_LABELS_FR, limitDetail, limitLabel, unit as tunit, itemName } from "../i18n/domain";
import { catalog } from "../engine/catalog";
import { closeness } from "../engine/rules";
import { tr } from "../i18n/tr";
import { explainLimit } from "../explain/explain";
import LimitSheet, { type SheetData } from "../explain/LimitSheet";
import Sensitivity from "./Sensitivity";
import CompareTab from "./CompareTab";
import Uncertainty, { driverText, fragility, useMonteCarlo } from "./Uncertainty";

const compLabel = (k: string) => (getLang() === "fr" ? COMPONENT_LABELS_FR[k] : COMPONENT_LABELS[k]);

interface Props {
  scenario: Scenario;
  result: ScenarioResult;
  walls: ScalingWall[];
  highlight: string | null;
  onHighlight: (id: string | null) => void;
  /** Opens another design in the builder (Compare tab). */
  onOpenDesign?: (sc: Scenario) => void;
}

const BREAKDOWN = ["compute", "host", "shielding", "solar", "radiators", "thermal_loop", "battery", "pmad", "isl", "downlink", "adcs", "avionics", "propulsion", "propellant", "structure"] as const;
type Tab = "mass" | "limits" | "growth" | "compare";

function LimitRow({ l, r, sc, onOpen }: { l: Limit; r: ScenarioResult; sc: Scenario; onOpen: (d: SheetData) => void }) {
  const pct = Math.min(1.25, l.ratio) / 1.25;
  const digits = Math.abs(l.limit) < 1 ? 3 : Math.abs(l.limit) < 100 ? 1 : 0;
  const ex = explainLimit(l.id, sc, r);
  const open = () =>
    ex && onOpen({ title: limitLabel(l, sc), ex: { ...ex, why: ex.why[0] ? ex.why : [limitDetail(l, r, sc), limitDetail(l, r, sc)] }, head: { value: `${fmt(l.value, digits)}`, limit: `${fmt(l.limit, digits)} ${tunit(l.unit)}`, ratio: l.ratio }, id: l.id });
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
const MISSION = new Set(["model_fit", "isl_bandwidth", "isl_range", "training_window", "launch_cadence", "budget"]);
const modelName = (sc: Scenario) => itemName(catalog.models.find((m) => m.id === sc.workload) ?? { id: sc.workload, name: sc.workload });

function Stat({ v, l }: { v: string; l: string }) {
  return (
    <div className="stat">
      <div className="stat-v num">{v}</div>
      <div className="stat-l">{l}</div>
    </div>
  );
}

/** Whether the satellite holds physically, in one word and a colour: the builder's headline, also shown in the phone summary bar. */
export function satVerdict(r: ScenarioResult): { status: "ok" | "warn" | "bad"; label: string } {
  const physical = r.limits.filter((l) => !MISSION.has(l.id));
  const first = physical.reduce<Limit | null>((m, l) => (!m || closeness(l) > closeness(m) ? l : m), null);
  const hardFail = physical.find((l) => l.ratio > 1 && !l.soft);
  const softFail = physical.find((l) => l.ratio > 1 && l.soft);
  const status = hardFail ? "bad" : softFail || (first && first.ratio > 0.8) ? "warn" : "ok";
  return { status, label: hardFail ? t.results.notFeasible : softFail ? t.results.beyond : status === "warn" ? t.results.near : t.results.feasible };
}

export default function ResultsPanel({ scenario, result: r, walls, highlight, onHighlight, onOpenDesign }: Props) {
  // Heritage markers are listed, but the first wall is the first one physics imposes.
  const firstWall = firstHardWall(walls);
  const [tab, setTab] = useState<Tab>("limits");
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const s = r.sat;
  const station = r.node.type === "station";
  // The verdict says whether the satellite holds physically. Whether it can train the chosen model is a mission question,
  // answered on its own line (and on the Orbit page, where satellites are flown together).
  const physical = r.limits.filter((l) => !MISSION.has(l.id));
  const first = physical.reduce<Limit | null>((m, l) => (!m || closeness(l) > closeness(m) ? l : m), null);
  const hardFail = physical.find((l) => l.ratio > 1 && !l.soft);
  const fit = r.limits.find((l) => l.id === "model_fit" && l.ratio > 1);
  const days = r.workload.train_days;
  const outlasts = r.limits.find((l) => l.id === "training_window" && l.ratio > 1);
  const { status, label: verdict } = satVerdict(r);
  const total = s.mass_kg.total;
  const unit = station ? t.results.unitCells : t.results.unitGpus;
  const maxWall = Math.max(1, ...walls.map((w) => w.max_power_kw ?? 0));
  const currentKw = station ? r.node.power_kw : s.power.compute_kw;
  const top = hardFail ?? first;
  // Monte-Carlo over the uncertain assumptions (after render), tracking the binding limit's ratio.
  const [seed, setSeed] = useState(1);
  const track = useMemo(() => (top ? [top.id] : []), [top?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const mc = useMonteCarlo(scenario, seed, track);
  const fragile = mc && top ? fragility(mc.draws, top.id) : null;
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
        {fragile && top ? (
          <p className="verdict-fragile">
            {hardFail
              ? tr(`Under the documented uncertainties it still fails in ${fmt(fragile.fails * 100, 0)} % of draws. `, `Sous les incertitudes documentées, elle échoue encore dans ${fmt(fragile.fails * 100, 0)} % des tirages. `)
              : tr(`Under the documented uncertainties this limit is exceeded in ${fmt(fragile.fails * 100, 0)} % of draws. `, `Sous les incertitudes documentées, cette limite est dépassée dans ${fmt(fragile.fails * 100, 0)} % des tirages. `)}
            <span className="dim">{tr("What moves it: ", "Ce qui la fait bouger : ")}{driverText(fragile.drivers, 2)}</span>
          </p>
        ) : null}
        {!hardFail ? (
          <p className="verdict-mission">
            {fit
              ? t.results.missionSplit(modelName(scenario), fmt(r.workload.min_gpus_per_replica, 0))
              : days
                ? r.fleet.nodes > 1
                  ? t.results.missionFleetDays(modelName(scenario), fmt(r.fleet.nodes, 0), fmt(days, 0))
                  : t.results.missionDays(modelName(scenario), fmt(days, 0))
                : t.results.missionNo(modelName(scenario))}
            {!fit && days && outlasts ? t.results.missionOutlasts(fmt(outlasts.limit, 0)) : null}
          </p>
        ) : null}
        {!hardFail && firstWall?.max_power_kw ? (
          <p className="verdict-d">
            {t.results.firstWall1}
            <b>{limitLabel(firstWall, scenario)}</b>
            {t.results.firstWall2(power(firstWall.max_power_kw))}
          </p>
        ) : null}
      </div>

      <div className="stats">
        <Stat v={power(station ? r.node.power_kw : s.power.compute_kw)} l={station ? t.results.perStation : t.results.ofCompute} />
        <Stat v={mass(station ? r.node.mass_kg : total)} l={station ? t.results.across(fmt(r.node.span_m, 0)) : t.results.launchMass} />
        <Stat v={`${fmt(s.kpi.kg_per_kw, 1)}`} l={t.results.kgPerKw} />
        <Stat v={`${fmt(r.cost_usd.vs_ground, 1)}×`} l={t.results.vsGround} />
      </div>

      <Uncertainty scenario={scenario} result={r} walls={walls} mc={mc} seed={seed} onSeed={setSeed} />

      <div className="tabs-wrap">
        <Seg<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { id: "limits", label: t.results.tabLimits },
            { id: "mass", label: t.results.tabMass },
            { id: "growth", label: t.results.tabGrowth },
            { id: "compare", label: tr("Compare", "Comparer") },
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
              {physical.map((l) => (
                <LimitRow key={l.id} l={l} r={r} sc={scenario} onOpen={setSheet} />
              ))}
              {r.limits.some((l) => MISSION.has(l.id)) ? (
                <>
                  <div className="tab-sub">{tr(`Training ${modelName(scenario)}`, `Entraîner ${modelName(scenario)}`)}</div>
                  {r.limits.filter((l) => MISSION.has(l.id)).map((l) => (
                    <LimitRow key={l.id} l={l} r={r} sc={scenario} onOpen={setSheet} />
                  ))}
                </>
              ) : null}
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
                      <span className="limit-name">{limitLabel(w, scenario)}{w.soft ? <span className="tag">{t.results.heritage}</span> : null}</span>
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
                {firstWall && firstWall.max_power_kw !== null
                  ? t.results.firstWallNote(limitLabel(firstWall, scenario), power(firstWall.max_power_kw), fmt(firstWall.max_size, 0), unit)
                  : t.results.noWall}
              </p>
              <Sensitivity scenario={scenario} />
            </div>
          ) : tab === "compare" ? (
            <CompareTab scenario={scenario} result={r} onOpen={onOpenDesign} />
          ) : null}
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

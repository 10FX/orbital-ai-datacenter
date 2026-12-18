// Side by side: a design pinned as A against the one being built, figure by figure, with the
// better side in green. The pinned design is kept in this browser.
import { useEffect, useMemo, useState } from "react";
import { catalog } from "../engine/catalog";
import { evaluateScenario, firstHardWall, scalingWalls, type ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { fmt, power, usd } from "../format";
import { limitLabel } from "../i18n/domain";
import { tr } from "../i18n/tr";
import { nameFor } from "../app/autoName";

const KEY = "orbital.pinned.v1";
const MISSION = new Set(["model_fit", "isl_bandwidth", "isl_range", "training_window", "launch_cadence", "budget"]);

function loadPin(): Scenario | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const sc = JSON.parse(raw) as Scenario;
    evaluateScenario(sc, catalog);
    return sc;
  } catch {
    return null;
  }
}
function savePin(sc: Scenario | null) {
  try {
    if (sc) localStorage.setItem(KEY, JSON.stringify(sc));
    else localStorage.removeItem(KEY);
  } catch {
    /* blocked storage */
  }
}

interface Line { label: string; a: number | null; b: number | null; f: (x: number) => string; better: "low" | "high" }

function lines(ra: ScenarioResult, rb: ScenarioResult, wa: number | null, wb: number | null): Line[] {
  const days = (r: ScenarioResult) => r.workload.train_days;
  const tight = (r: ScenarioResult) => r.limits.filter((l) => !MISSION.has(l.id)).reduce((m, l) => Math.max(m, l.ratio), 0);
  return [
    { label: tr("Compute", "Calcul"), a: ra.node.power_kw, b: rb.node.power_kw, f: power, better: "high" },
    { label: tr("Mass", "Masse"), a: ra.node.mass_kg / 1000, b: rb.node.mass_kg / 1000, f: (x) => `${fmt(x, x < 10 ? 2 : 0)} t`, better: "low" },
    { label: tr("kg per kW", "kg par kW"), a: ra.sat.kpi.kg_per_kw, b: rb.sat.kpi.kg_per_kw, f: (x) => fmt(x, 1), better: "low" },
    { label: tr("Span", "Envergure"), a: ra.node.span_m, b: rb.node.span_m, f: (x) => `${fmt(x, 0)} m`, better: "low" },
    { label: tr("Cost, lifetime", "Coût sur la vie"), a: ra.cost_usd.total, b: rb.cost_usd.total, f: usd, better: "low" },
    { label: tr("Cost per working MW vs ground", "Coût par MW utile vs sol"), a: ra.cost_usd.vs_ground, b: rb.cost_usd.vs_ground, f: (x) => `${fmt(x, 1)}×`, better: "low" },
    { label: tr("GPUs working at end of life", "GPU en service en fin de vie"), a: ra.sat.reliability.capacity_eol, b: rb.sat.reliability.capacity_eol, f: (x) => `${fmt(x * 100, 0)} %`, better: "high" },
    { label: tr("Tightest physical limit", "Limite physique la plus serrée"), a: tight(ra), b: tight(rb), f: (x) => `${fmt(x * 100, 0)} %`, better: "low" },
    { label: tr("First wall when scaled up", "Premier mur en grandissant"), a: wa, b: wb, f: power, better: "high" },
    { label: tr("Training time (fleet)", "Durée d'entraînement (flotte)"), a: days(ra), b: days(rb), f: (x) => tr(`${fmt(x, 0)} d`, `${fmt(x, 0)} j`), better: "low" },
  ];
}

export default function CompareTab({ scenario, result, onOpen }: { scenario: Scenario; result: ScenarioResult; onOpen?: (sc: Scenario) => void }) {
  const [pin, setPin] = useState<Scenario | null>(loadPin);
  useEffect(() => savePin(pin), [pin]);
  const ra = useMemo(() => (pin ? evaluateScenario(pin, catalog) : null), [pin]);
  const wa = useMemo(() => (pin ? (firstHardWall(scalingWalls(pin, catalog))?.max_power_kw ?? null) : null), [pin]);
  const wb = useMemo(() => firstHardWall(scalingWalls(scenario, catalog))?.max_power_kw ?? null, [scenario]);

  if (!pin || !ra) {
    return (
      <div className="tab">
        <div className="tab-intro">{tr("Pin this design as A, change it (or open another one), and every figure is set side by side.", "Épinglez ce design comme A, modifiez-le (ou ouvrez-en un autre) : chaque chiffre est mis côte à côte.")}</div>
        <button className="btn btn-primary btn-sm" onClick={() => setPin(structuredClone(scenario))}>{tr("Pin as A", "Épingler comme A")}</button>
      </div>
    );
  }
  const rows = lines(ra, result, wa, wb);
  return (
    <div className="tab cmp">
      <div className="cmp-head">
        <span />
        <span className="cmp-n" title={nameFor(pin, ra).name}>A · {nameFor(pin, ra).name}</span>
        <span className="cmp-n" title={nameFor(scenario, result).name}>B · {tr("this one", "celui-ci")}</span>
      </div>
      {rows.map((l) => {
        const both = l.a !== null && l.b !== null && Number.isFinite(l.a) && Number.isFinite(l.b);
        const same = both && Math.abs(l.a! - l.b!) <= 1e-9 * Math.max(1, Math.abs(l.a!));
        const bWins = both && !same && (l.better === "low" ? l.b! < l.a! : l.b! > l.a!);
        const aWins = both && !same && !bWins;
        const pct = both && l.a !== 0 ? (l.b! / l.a! - 1) * 100 : null;
        return (
          <div key={l.label} className="cmp-row">
            <span className="cmp-l">{l.label}</span>
            <span className={`num ${aWins ? "win" : ""}`}>{l.a === null ? "—" : l.f(l.a)}</span>
            <span className={`num ${bWins ? "win" : ""}`}>
              {l.b === null ? "—" : l.f(l.b)}
              {pct !== null && !same && Math.abs(pct) >= 0.5 ? <em>{pct > 0 ? "+" : "−"}{fmt(Math.abs(pct), 0)} %</em> : null}
            </span>
          </div>
        );
      })}
      <p className="tab-note">{tr(`Limit: ${limitLabel(result.limits.find((l) => !MISSION.has(l.id)) ?? result.limits[0], scenario)} for B.`, `Limite : ${limitLabel(result.limits.find((l) => !MISSION.has(l.id)) ?? result.limits[0], scenario)} pour B.`)}</p>
      <div className="cmp-btns">
        <button className="btn btn-ghost btn-sm" onClick={() => setPin(structuredClone(scenario))}>{tr("Pin this one as A", "Épingler celui-ci comme A")}</button>
        {onOpen ? <button className="btn btn-ghost btn-sm" onClick={() => onOpen(pin)}>{tr("Open A", "Ouvrir A")}</button> : null}
        <button className="btn btn-ghost btn-sm" onClick={() => setPin(null)}>{tr("Unpin", "Désépingler")}</button>
      </div>
    </div>
  );
}

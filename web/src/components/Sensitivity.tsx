// Tornado chart: how far the first wall of this design moves when each uncertain figure goes to
// the low or high end of its plausible range. The widest bars are the figures worth checking first.
import { useEffect, useState } from "react";
import { catalog } from "../engine/catalog";
import { KNOBS, withAssumptions } from "../engine/assumptions";
import { evaluateScenario, firstHardWall, scalingWalls } from "../engine/scenario";
import Seg from "../ui/Seg";
import type { Scenario } from "../engine/types";
import { fmt, power } from "../format";
import { isFr, tr } from "../i18n/tr";

type Metric = "wall" | "cost" | "mass";
type Values = Record<Metric, number | null>;
interface Row { id: string; label: [string, string]; low: number; high: number; lo: Values; hi: Values }

function measure(sc: Scenario, cat = catalog): Values {
  const r = evaluateScenario(sc, cat);
  return { wall: firstHardWall(scalingWalls(sc, cat))?.max_power_kw ?? null, cost: r.cost_usd.vs_ground, mass: r.sat.kpi.kg_per_kw };
}
const SHOW: Record<Metric, { label: [string, string]; f: (x: number) => string; title: [string, string] }> = {
  wall: { label: ["First wall", "Premier mur"], f: power, title: ["What moves the first wall", "Ce qui déplace le premier mur"] },
  cost: { label: ["Cost vs ground", "Coût vs sol"], f: (x) => `${fmt(x, 1)}×`, title: ["What moves the cost per MW", "Ce qui fait bouger le coût par MW"] },
  mass: { label: ["kg per kW", "kg par kW"], f: (x) => `${fmt(x, 1)} kg/kW`, title: ["What moves the mass per kW", "Ce qui fait bouger la masse par kW"] },
};

export default function Sensitivity({ scenario }: { scenario: Scenario }) {
  const [data, setData] = useState<{ base: Values; rows: Row[] } | null>(null);
  const [metric, setMetric] = useState<Metric>("wall");
  useEffect(() => {
    setData(null);
    // A few dozen engine runs: done after paint so the panel stays responsive.
    const id = setTimeout(() => {
      const base = measure(scenario);
      const rows = KNOBS.map((k) => ({
        id: k.id, label: k.label, low: k.low, high: k.high,
        lo: measure(scenario, withAssumptions(catalog, { [k.id]: k.low })),
        hi: measure(scenario, withAssumptions(catalog, { [k.id]: k.high })),
      }));
      setData({ base, rows });
    }, 60);
    return () => clearTimeout(id);
  }, [scenario]);

  if (!data) return <p className="tab-note">{tr("Computing the sensitivity…", "Calcul de la sensibilité…")}</p>;
  const base = data.base[metric];
  if (base === null) return null;
  const F = SHOW[metric].f;
  const rel = (x: number | null) => (x === null ? 0 : Math.log(x / base));
  const rows = data.rows
    .map((r) => ({ ...r, vlo: r.lo[metric], vhi: r.hi[metric], a: rel(r.lo[metric]), b: rel(r.hi[metric]) }))
    .filter((r) => Math.abs(r.a) > 1e-3 || Math.abs(r.b) > 1e-3)
    .sort((x, y) => Math.max(Math.abs(y.a), Math.abs(y.b)) - Math.max(Math.abs(x.a), Math.abs(x.b)));
  const span = Math.max(0.05, ...rows.flatMap((r) => [Math.abs(r.a), Math.abs(r.b)]));
  const x = (v: number) => 50 + (v / span) * 48;
  return (
    <div className="tornado">
      <div className="tab-sub">{isFr() ? SHOW[metric].title[1] : SHOW[metric].title[0]}</div>
      <Seg<Metric> value={metric} onChange={setMetric} options={(Object.keys(SHOW) as Metric[]).map((m) => ({ id: m, label: isFr() ? SHOW[m].label[1] : SHOW[m].label[0] }))} />
      <p className="tab-note">
        {tr(
          `Each uncertain figure at the low and high end of its plausible range. Centre line: ${F(base)} today.`,
          `Chaque chiffre incertain au bas et au haut de sa fourchette plausible. Ligne centrale : ${F(base)} aujourd'hui.`,
        )}
      </p>
      {rows.length === 0 ? <p className="tab-note">{tr("None of them moves it.", "Aucun ne le déplace.")}</p> : null}
      {rows.map((r) => (
        <div key={r.id} className="tn-row" title={`${isFr() ? r.label[1] : r.label[0]} ×${fmt(r.low, 2)} → ${r.vlo === null ? "—" : F(r.vlo)} · ×${fmt(r.high, 2)} → ${r.vhi === null ? "—" : F(r.vhi)}`}>
          <span className="tn-l">{isFr() ? r.label[1] : r.label[0]}</span>
          <div className="tn-track">
            <span className="tn-mid" />
            <span className="tn-bar lo" style={{ left: `${Math.min(x(r.a), 50)}%`, width: `${Math.abs(x(r.a) - 50)}%` }} />
            <span className="tn-bar hi" style={{ left: `${Math.min(x(r.b), 50)}%`, width: `${Math.abs(x(r.b) - 50)}%` }} />
          </div>
          <span className="tn-v num">{r.vlo === null ? "—" : F(r.vlo)} – {r.vhi === null ? "—" : F(r.vhi)}</span>
        </div>
      ))}
      <p className="tab-note muted">{tr("Light bar: low end of the range. Dark bar: high end. Change them for the whole app in Assumptions (top right).", "Barre claire : bas de la fourchette. Barre foncée : haut. Pour toute l'appli, réglez-les dans Hypothèses (en haut à droite).")}</p>
    </div>
  );
}

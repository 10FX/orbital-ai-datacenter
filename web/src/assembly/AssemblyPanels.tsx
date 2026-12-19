// Right panel of the Station builder once a design is assembled in orbit: verdict, checks and
// where the mass goes. The 3D stage is Station3D; the left panel stays the satellite's.
import { catalog } from "../engine/catalog";
import { fmt, mass, power, ratioColor, usd } from "../format";
import { t } from "../i18n";
import { useState } from "react";
import { isFr, tr } from "../i18n/tr";
import Seg from "../ui/Seg";
import { nearness, type Assembly, type AssemblyResult, type ModuleKind } from "./model";
import { explainCheck } from "../explain/explain";
import LimitSheet, { type SheetData } from "../explain/LimitSheet";
import "./assembly.css";

// Categorical slots, dark steps, in a fixed order per module kind.
export const KIND_COLOR: Record<ModuleKind, string> = {
  compute: "#338ced", cell: "#e76624", radiator: "#00a888", power: "#d28e05", core: "#e24d8b", comms: "#9887ef",
};
const KIND_NAME: Record<ModuleKind, [string, string]> = {
  compute: ["Compute", "Calcul"], power: ["Power", "Énergie"], radiator: ["Radiators", "Radiateurs"],
  core: ["Core", "Cœur"], comms: ["Laser links", "Liens laser"], cell: ["Self-contained cell", "Cellule autonome"],
};

type RTab = "limits" | "mass";

/** Whether the assembled satellite holds, in one word and a colour (phone summary bar). */
export function asmVerdict(r: AssemblyResult): { status: "ok" | "warn" | "bad"; label: string } {
  // A cap reached exactly (8 wings) is allowed: it sorts last and never reads as "near a limit".
  const sorted = [...r.checks].sort((p, q) => nearness(q) - nearness(p));
  const fail = sorted.find((c) => c.ratio > 1 && !c.soft);
  const beyond = !fail && sorted.some((c) => c.ratio > 1 && c.soft);
  const top = fail ?? sorted.find((c) => !c.soft && !(r.cmg_auto && (c.id === "attitude" || c.id === "docking_momentum")));
  const status = fail ? "bad" : beyond || (top && nearness(top) > 0.9) ? "warn" : "ok";
  return { status, label: fail ? t.results.notFeasible : beyond ? t.results.beyond : status === "warn" ? t.results.near : t.results.feasible };
}

export function AssemblyResults({ r, a, hover, onHover, note }: { r: AssemblyResult; a?: Assembly; hover?: string | null; onHover?: (uid: string | null) => void; note?: React.ReactNode }) {
  const [tab, setTab] = useState<RTab>("limits");
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const sorted = [...r.checks].sort((p, q) => nearness(q) - nearness(p));
  const fail = sorted.find((c) => c.ratio > 1 && !c.soft);
  // Gyroscopes sized automatically sit at 100 % by design: the headline shows the next limit.
  // Headline: the first hard failure, else the tightest physical check (heritage markers never lead).
  const top = fail ?? sorted.find((c) => !c.soft && !(r.cmg_auto && (c.id === "attitude" || c.id === "docking_momentum")));
  const { status, label: verdict } = asmVerdict(r);
  const L = (x: [string, string]) => (isFr() ? x[1] : x[0]);
  const fig = fail ? t.results.timesLimit(fmt(fail.ratio, 1)) : top ? t.results.pctLimit(Math.round(nearness(top) * 100)) : "";
  const kinds = (Object.keys(KIND_COLOR) as ModuleKind[]).filter((k) => r.modules.some((m) => m.kind === k));
  const rows: { id: string; name: string; kg: number; color: string; kind?: ModuleKind }[] = [
    ...kinds.map((k) => ({ id: k, kind: k, name: `${L(KIND_NAME[k])} × ${r.modules.filter((m) => m.kind === k).length}`, kg: r.modules.filter((m) => m.kind === k).reduce((x, m) => x + m.mass_kg - catalog.assembly.docking.mechanism_kg, 0), color: KIND_COLOR[k] })),
    { id: "truss", name: tr(`Truss (${fmt(r.truss.kg_per_m, 0)} kg/m)`, `Poutre (${fmt(r.truss.kg_per_m, 0)} kg/m)`), kg: r.mass.truss, color: "#8b93a7" },
    { id: "cables", name: tr(`Power cables (${fmt(catalog.assembly.power_bus.voltage_v, 0)} V DC)`, `Câbles (${fmt(catalog.assembly.power_bus.voltage_v, 0)} V continu)`), kg: r.mass.cables, color: "#c8752e" },
    { id: "pipes", name: tr("Cooling lines (ammonia)", "Tuyaux (ammoniac)"), kg: r.mass.pipes, color: "#4aa3c7" },
    { id: "docking", name: tr("Docking ports", "Ports d'amarrage"), kg: r.mass.docking, color: "#5d6577" },
  ];
  // Each module's mass includes its docking port, shown on its own row: count it once.
  const total = Math.max(1, r.mass.total);
  const hoverKind = hover ? r.modules.find((m) => m.uid === hover)?.kind : null;
  return (
    <div className="results">
      {note ? <div className="asm-note">{note}</div> : null}
      <div className={`verdict ${status}`}>
        <div className="verdict-label"><span className="dot" />{verdict}</div>
        <div className="verdict-h">{fail ? t.results.blockedBy : t.results.closest}{top ? L(top.label) : null}</div>
        {fig ? <div className="verdict-fig num">{fig}</div> : null}
        <p className="verdict-d">{top ? L(top.detail) : null}</p>
      </div>

      <div className="stats">
        <div className="stat"><div className="stat-v num">{power(r.power.compute_kw)}</div><div className="stat-l">{tr(`of compute · ${fmt(r.gpus, 0)} GPUs`, `de calcul · ${fmt(r.gpus, 0)} GPU`)}</div></div>
        <div className="stat"><div className="stat-v num">{mass(r.mass.total)}</div><div className="stat-l">{tr(`in orbit · ${fmt(r.launch.launches, 0)} launches`, `en orbite · ${fmt(r.launch.launches, 0)} lancements`)}</div></div>
        <div className="stat"><div className="stat-v num">{fmt(r.length_m, 0)} m</div><div className="stat-l">{tr(`of truss · ${fmt(r.mode_hz * 1000, 1)} mHz`, `de poutre · ${fmt(r.mode_hz * 1000, 1)} mHz`)}</div></div>
        <div className="stat"><div className="stat-v num">{usd(r.cost_usd)}</div><div className="stat-l">{tr("hardware + launch", "matériel + lancement")}</div></div>
      </div>

      <div className="tabs-wrap">
        <Seg<RTab> value={tab} onChange={setTab} options={[{ id: "limits", label: t.results.tabLimits }, { id: "mass", label: t.results.tabMass }]} />
      </div>

      {tab === "limits" ? (
        <div className="tab">
          <div className="tab-intro">{tr("Every check, tightest first. Hover one to read what it means.", "Toutes les vérifications, la plus serrée d'abord. Survolez-en une pour lire ce qu'elle veut dire.")}</div>
          {sorted.map((c) => {
            const digits = Math.abs(c.limit) < 0.1 ? 4 : Math.abs(c.limit) < 10 ? 2 : 0;
            const u = c.unit === "hits/yr" ? tr("hits/yr", "impacts/an") : c.unit === "wings" ? tr("wings", "ailes") : c.unit;
            return (
              <div
                key={c.id}
                className={`limit${a ? " clickable" : ""}`}
                title={a ? undefined : L(c.detail)}
                role={a ? "button" : undefined}
                tabIndex={a ? 0 : undefined}
                onClick={() => a && setSheet({ title: L(c.label), ex: explainCheck(c, a, r), head: { value: fmt(c.value, digits), limit: `${fmt(c.limit, digits)} ${u}`, ratio: c.ratio }, id: c.id })}
                onKeyDown={(e) => a && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSheet({ title: L(c.label), ex: explainCheck(c, a, r), head: { value: fmt(c.value, digits), limit: `${fmt(c.limit, digits)} ${u}`, ratio: c.ratio }, id: c.id }))}
              >
                <div className="limit-top">
                  <span className="limit-name">{L(c.label)}{c.soft ? <span className="tag">{t.results.heritage}</span> : null}{a ? <span className="limit-more">{t.results.details}</span> : null}</span>
                  <span className="limit-val num">{fmt(c.value, digits)} / {fmt(c.limit, digits)} {u}</span>
                </div>
                <div className="bar">
                  <div style={{ width: `${(Math.min(1.25, Number.isFinite(c.ratio) ? c.ratio : 1.25) / 1.25) * 100}%`, background: ratioColor(c.ratio, c.soft) }} />
                  <span className="tick" style={{ left: `${(1 / 1.25) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="tab">
          <div className="tab-intro">{tr(`Where the ${mass(r.mass.total)} go. Hover a module kind to find it in 3D.`, `Où vont les ${mass(r.mass.total)}. Survolez un type de module pour le trouver en 3D.`)}</div>
          <div className="stack">
            {rows.map((x) => <div key={x.id} style={{ width: `${(x.kg / total) * 100}%`, background: x.color, opacity: hoverKind && x.kind !== hoverKind ? 0.25 : 1 }} />)}
          </div>
          <div className="legend">
            {rows.map((x) => (
              <div key={x.id} className={`legend-row ${hoverKind && x.kind === hoverKind ? "hl" : ""}`}
                onMouseEnter={() => x.kind && onHover?.(r.modules.find((m) => m.kind === x.kind)?.uid ?? null)} onMouseLeave={() => onHover?.(null)}>
                <span className="sw" style={{ background: x.color }} />
                <span className="legend-name">{x.name}</span>
                <span className="num">{mass(x.kg)}</span>
                <span className="num dim">{fmt((x.kg / total) * 100, 0)} %</span>
              </div>
            ))}
          </div>
          <p className="tab-note">
            {tr(`Lines lose ${power(r.power.cable_loss_kw)} in cables and ${power(r.power.pump_kw)} in pumps. Centre of mass ${fmt(r.com.offset_m, 1)} m from the core.`, `Les lignes perdent ${power(r.power.cable_loss_kw)} dans les câbles et ${power(r.power.pump_kw)} dans les pompes. Centre de masse à ${fmt(r.com.offset_m, 1)} m du cœur.`)}
          </p>
          <p className="tab-note">
            {tr(
              "Model edges: one straight truss, modules as point masses with their wings, cables at a fixed current density, single-phase ammonia lines, Rayleigh first mode, quasi-static loads. Assembly from the core outward.",
              "Limites du modèle : une poutre droite, modules en masses ponctuelles avec leurs ailes, câbles à densité de courant fixe, ammoniac monophasique, premier mode par Rayleigh, charges quasi statiques. Assemblage du cœur vers l'extérieur.",
            )}
          </p>
        </div>
      )}
      <LimitSheet data={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}

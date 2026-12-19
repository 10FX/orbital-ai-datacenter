import { motion } from "motion/react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useModel } from "../app/model";
import { asAssembled } from "../app/launch";
import { nameFor } from "../app/autoName";
import { catalog } from "../engine/catalog";
import type { Scenario } from "../engine/types";
import ParetoView from "../components/ParetoView";
import LiveSearch from "./LiveSearch";
import Seg from "../ui/Seg";
import { busd, fmt, power, usd } from "../format";
import { itemName, limitLabel } from "../i18n/domain";
import { tr } from "../i18n/tr";
import { CASES, METRICS, better, designCandidate, projectCandidates, readinessOf, runCase, type CaseId, type CaseResult, type Candidate, type GridQuery, type Metric } from "./grid";
import type { ReadinessMode } from "../engine/types";
import { getLang } from "../i18n";
import { projects } from "../engine/catalog";
import "../pages/components.css";
import "./optimiser.css";

const CASE_TEXT: Record<CaseId, [string, string, string, string]> = {
  walker_diloco: ["Constellation + DiLoCo", "Constellation + DiLoCo", "Separate satellites, each holding a full model copy, syncing rarely over ordinary lasers.", "Des satellites séparés, chacun avec une copie complète du modèle, qui se synchronisent rarement par lasers ordinaires."],
  walker_sync: ["Constellation, synchronous", "Constellation synchrone", "Separate satellites splitting one model and exchanging gradients every step over long-range lasers.", "Des satellites séparés qui se partagent un modèle et échangent leurs gradients à chaque pas par lasers longue portée."],
  formation: ["Tight formation", "Formation serrée", "Satellites a few hundred metres apart, linked by short-range optics at datacenter bandwidth.", "Des satellites à quelques centaines de mètres, reliés par des optiques courte portée au débit d'un datacenter."],
  station: ["One assembled satellite", "Un satellite assemblé", "Modules docked into one structure in orbit: the whole fleet power in a single satellite.", "Des modules amarrés en une seule structure en orbite : toute la puissance dans un seul satellite."],
  stations_diloco: ["Assembled satellites + DiLoCo", "Satellites assemblés + DiLoCo", "2 to 16 assembled satellites, each with a model copy, linked by lasers with low-communication training.", "2 à 16 satellites assemblés, chacun avec une copie du modèle, reliés par lasers avec un entraînement à faible communication."],
};

const METRIC_TEXT: Record<Metric, [string, string]> = {
  days: ["Fastest", "Le plus rapide"],
  run_cost: ["Cheapest run", "Run le moins cher"],
  w_per_kusd: ["Most kW per $", "Le plus de kW par $"],
  kg_per_kw: ["Lightest", "Le plus léger"],
};

const FLEET_MW = [3, 10, 30, 100, 300];

const days = (d: number | null) => (d === null ? "—" : d > 3650 ? tr(`${fmt(d / 365, 0)} yr`, `${fmt(d / 365, 0)} ans`) : tr(`${fmt(d, 0)} d`, `${fmt(d, 0)} j`));
const money = (x: number | null) => (x === null ? "—" : x >= 1e9 ? busd(x / 1e9) : usd(x));
const name = (list: { id: string; name: string }[], id: string) => itemName(list.find((x) => x.id === id) ?? { id, name: id });
const short = (s: string) => s.replace(/\s*\(.*?\)\s*/g, " ").trim();

function show(m: Metric, c: Candidate): string {
  const v = c.metrics[m];
  if (m === "days") return days(v);
  if (m === "run_cost") return money(v);
  if (m === "w_per_kusd") return fmt(v ?? 0, 1);
  return fmt(v ?? 0, 0);
}
const UNIT: Record<Metric, [string, string]> = { days: ["to train", "d'entraînement"], run_cost: ["per run", "par run"], w_per_kusd: ["W per k$", "W par k$"], kg_per_kw: ["kg per kW", "kg par kW"] };

function techLine(c: Candidate): string {
  const station = c.scenario.node.type === "station";
  const node = station
    ? tr(`${power(c.node_kw)} assembled satellites × ${fmt(c.nodes, 0)}`, `satellites assemblés de ${power(c.node_kw)} × ${fmt(c.nodes, 0)}`)
    : tr(`${power(c.node_kw)} satellites × ${fmt(c.nodes, 0)}`, `satellites de ${power(c.node_kw)} × ${fmt(c.nodes, 0)}`);
  return [short(name(catalog.gpus, c.tech.gpu)), node, short(name(catalog.launchers, c.tech.launcher)), short(name(catalog.isl_terminals, c.tech.isl))].join(" · ");
}

function Specs({ c, rank }: { c: Candidate; rank: Metric }) {
  return (
    <div className="ccard-specs op-specs">
      {METRICS.filter((m) => m !== rank).map((m) => (
        <div key={m}>
          <span className="num">{show(m, c)}</span>
          <span className="l">{tr(...UNIT[m])}</span>
        </div>
      ))}
    </div>
  );
}

function CaseCard({ r, rank, onLoad, winner }: { r: CaseResult; rank: Metric; onLoad: (sc: Scenario) => void; winner: boolean }) {
  const c = r.best[rank];
  const [t1, t1fr, d1, d1fr] = CASE_TEXT[r.case];
  return (
    <motion.div layout className={`ccard static op-case ${winner ? "win" : ""} ${c ? "" : "none"}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="ccard-top">
        <div className="ccard-name">{tr(t1, t1fr)}</div>
        {winner ? <span className="ccard-tag op-best">{tr("Best", "Meilleur")}</span> : null}
      </div>
      <p className="op-desc">{tr(d1, d1fr)}</p>
      {c ? (
        <>
          <div className="ccard-head num">
            {show(rank, c)}
            <span className="ccard-head-l">{tr(...UNIT[rank])}</span>
          </div>
          <div className="op-tech">{techLine(c)}</div>
          <Specs c={c} rank={rank} />
          <div className="op-foot">
            <span className="op-count">{tr(`${fmt(r.feasible, 0)} of ${fmt(r.evaluated, 0)} designs pass`, `${fmt(r.feasible, 0)} designs sur ${fmt(r.evaluated, 0)} passent`)}</span>
            <button className="op-open" onClick={() => onLoad({ ...c.scenario, name: `${tr(t1, t1fr)}, ${power(c.node_kw)} × ${fmt(c.nodes, 0)}` })}>{tr("Open", "Ouvrir")} →</button>
          </div>
        </>
      ) : (
        <div className="op-none">
          <div className="op-none-h">{tr("Ruled out", "Écarté")}</div>
          {r.closest?.wall ? (
            <p>
              {tr("Closest design is stopped by ", "Le design le plus proche bute sur ")}
              <b>{limitLabel(r.closest.wall, r.closest.scenario)}</b> ({fmt(r.closest.wall.ratio, 1)}×).
            </p>
          ) : (
            <p>
              {r.evaluated === 0
                ? tr("No part allowed in this mode fits this case yet (its short-range lasers are only on the ground).", "Aucune pièce permise dans ce mode ne convient encore à ce cas (ses lasers courte portée n'existent qu'au sol).")
                : tr("No design can train this model this way.", "Aucun design ne peut entraîner ce modèle ainsi.")}
            </p>
          )}
          <span className="op-count">{tr(`${fmt(r.evaluated, 0)} designs tried`, `${fmt(r.evaluated, 0)} designs essayés`)}</span>
        </div>
      )}
    </motion.div>
  );
}

/** A section title that opens and closes its content (closed content is not rendered). */
function Fold({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <>
      <h2 className="comp-sec-title">
        <button className={`op-fold ${open ? "on" : ""}`} onClick={onToggle} aria-expanded={open}>
          {title}
          <span className="op-fold-i" aria-hidden />
        </button>
      </h2>
      {open ? children : null}
    </>
  );
}

export default function OptimiserPage({ onLoad, design }: { onLoad: (sc: Scenario) => void; design?: Scenario }) {
  const [model, setModel] = useModel();
  const [q, setQ] = useState<GridQuery>({ model, fleetMw: 100, heritage: false, merchantOnly: true });
  // The model is chosen in the header, for every page.
  useEffect(() => setQ((x) => (x.model === model ? x : { ...x, model })), [model]);
  const [rank, setRank] = useState<Metric>("days");
  const [res, setRes] = useState<CaseResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [byModel, setByModel] = useState<Record<string, { days: number | null; case: CaseId | null }>>({});
  // Secondary sections stay folded until asked for: the page opens on the answer.
  const [fold, setFold] = useState({ models: false, search: false, study: false });
  const [moreOpts, setMoreOpts] = useState(false);
  const extras = [q.heritage, q.merchantOnly, !!q.futureLaunch].filter(Boolean).length;

  useEffect(() => {
    setBusy(true);
    const id = setTimeout(() => {
      setRes(CASES.map((c) => runCase(c, q)));
      setBusy(false);
    }, 30);
    return () => clearTimeout(id);
  }, [q]);

  // The model axis: best training time per model, computed one model at a time in the background.
  useEffect(() => {
    if (!fold.models) return;
    setByModel({});
    let k = 0;
    let id = 0;
    const step = () => {
      const m = catalog.models[k++];
      if (!m) return;
      const rs = CASES.map((c) => runCase(c, { ...q, model: m.id }));
      let best: { days: number | null; case: CaseId | null } = { days: null, case: null };
      for (const r of rs) {
        const d = r.best.days?.metrics.days ?? null;
        if (d !== null && (best.days === null || d < best.days)) best = { days: d, case: r.case };
      }
      setByModel((b) => ({ ...b, [m.id]: best }));
      id = window.setTimeout(step, 20);
    };
    id = window.setTimeout(step, 400);
    return () => clearTimeout(id);
  }, [q.fleetMw, q.heritage, q.merchantOnly, q.futureLaunch, q.readiness, fold.models]); // eslint-disable-line react-hooks/exhaustive-deps

  const winner = useMemo(() => {
    let w: CaseId | null = null;
    let v: number | null = null;
    for (const r of res ?? []) {
      const c = r.best[rank];
      const x = c?.metrics[rank] ?? null;
      if (x !== null && (v === null || better(rank, x, v))) { v = x; w = r.case; }
    }
    return w;
  }, [res, rank]);
  const projs = useMemo(() => {
    const ps = projectCandidates(q) as (Candidate & { project: string })[];
    return ps.sort((a, b) => {
      const x = a.metrics[rank], y = b.metrics[rank];
      if (x === null) return 1;
      if (y === null) return -1;
      return better(rank, x, y) ? -1 : 1;
    });
  }, [q, rank]);
  const total = res?.reduce((s, r) => s + r.evaluated, 0) ?? 0;
  // The design open in the builder, flown at the same fleet power: where it stands against the best.
  const mine = useMemo(() => (design ? designCandidate(asAssembled(design), q) : null), [design, q]);
  const best = res?.find((r) => r.case === winner)?.best[rank] ?? null;

  return (
    <div className="page op-page">
      <main className="page-in">
        <div className="page-head">
          <h1 className="page-title">{tr("Optimiser", "Optimiseur")}</h1>
          <p className="page-sub">
            {tr(
              `The best way to fly a training cluster of a given power. ${fmt(total, 0)} designs checked against every limit.`,
              `La meilleure façon de faire voler un cluster d'entraînement d'une puissance donnée. ${fmt(total, 0)} designs vérifiés contre chaque limite.`,
            )}
          </p>
        </div>

        <div className="op-controls">
          <div className="op-ctl">
            <span>{tr("Fleet compute", "Calcul de la flotte")}</span>
            <Seg value={String(q.fleetMw)} options={FLEET_MW.map((m) => ({ id: String(m), label: `${m} MW` }))} onChange={(v) => setQ({ ...q, fleetMw: Number(v) })} />
          </div>
          <div className="op-ctl">
            <span>{tr("Rank by", "Classer par")}</span>
            <Seg value={rank} options={METRICS.map((m) => ({ id: m, label: tr(...METRIC_TEXT[m]) }))} onChange={setRank} />
          </div>
          <div className="op-ctl">
            <span>{tr("Parts", "Pièces")}</span>
            <Seg<ReadinessMode>
              value={readinessOf(q)}
              options={catalog.rules.readiness.order.map((m) => ({ id: m, label: getLang() === "fr" ? catalog.rules.readiness.modes[m].fr : catalog.rules.readiness.modes[m].en }))}
              onChange={(m) => setQ({ ...q, readiness: m, provenOnly: undefined })}
            />
          </div>
          <button className={`chip op-more ${moreOpts ? "on" : ""}`} onClick={() => setMoreOpts((o) => !o)} aria-expanded={moreOpts}>
            {tr("Options", "Options")}{extras ? <span className="n">{extras}</span> : null}
          </button>
          {moreOpts ? <div className="op-toggles">
            <button className={`chip ${q.heritage ? "on" : ""}`} onClick={() => setQ({ ...q, heritage: !q.heritage })} aria-pressed={q.heritage}>
              {tr("Within flight heritage", "Dans l'expérience de vol")}
            </button>
            <button className={`chip ${q.merchantOnly ? "on" : ""}`} onClick={() => setQ({ ...q, merchantOnly: !q.merchantOnly })} aria-pressed={q.merchantOnly}>
              {tr("Chips on sale only", "Puces en vente seulement")}
            </button>
            <button className={`chip ${q.futureLaunch ? "on" : ""}`} onClick={() => setQ({ ...q, futureLaunch: !q.futureLaunch })} aria-pressed={!!q.futureLaunch}>
              {tr("2030s launch prices", "Prix de lancement 2030")}
            </button>
          </div> : null}
        </div>

        {design && mine ? (
          <section className="op-mine">
            <div className="op-mine-l">
              <div className="eyebrow">{tr("Your design", "Votre design")}</div>
              <div className="op-mine-n">{nameFor(design).name}</div>
              <div className="op-mine-d">
                {tr(`Flown as ${fmt(mine.nodes, 0)} × ${power(mine.node_kw)} for ${q.fleetMw} MW.`, `En flotte de ${fmt(mine.nodes, 0)} × ${power(mine.node_kw)} pour ${q.fleetMw} MW.`)}{" "}
                {mine.feasible || !mine.wall ? null : <>{tr("Stopped by ", "Bloqué par ")}<b>{limitLabel(mine.wall, mine.scenario)}</b> ({fmt(mine.wall.ratio, 1)}×).</>}
              </div>
            </div>
            <div className="op-mine-v">
              <div>
                <span className="num">{mine.feasible && mine.metrics[rank] !== null ? show(rank, mine) : "—"}</span>
                <em>{tr("yours", "le vôtre")}</em>
              </div>
              <div className="best">
                <span className="num">{best ? show(rank, best) : "—"}</span>
                <em>{tr("best", "le meilleur")}</em>
              </div>
              <span className="op-mine-u">{tr(...UNIT[rank])}</span>
            </div>
            <a className="btn btn-ghost btn-sm" href="/station" onClick={(e) => { e.preventDefault(); onLoad(design); }}>{tr("Back to the builder", "Retour au constructeur")}</a>
          </section>
        ) : null}

        <section className={`comp-sec op-cases ${busy ? "busy" : ""}`}>
          <h2 className="comp-sec-title">{tr("Best design per case", "Meilleur design par cas")}</h2>
          <div className="ccards">
            {[...(res ?? [])].sort((x, y) => Number(y.case === winner) - Number(x.case === winner) || Number(!!y.best[rank]) - Number(!!x.best[rank])).map((r) => (
              <CaseCard key={r.case} r={r} rank={rank} onLoad={onLoad} winner={r.case === winner} />
            ))}
          </div>
        </section>

        <section className="comp-sec">
          <h2 className="comp-sec-title">
            {tr("Known projects at the same scale", "Projets connus à la même échelle")}
          </h2>
          <p className="st-note op-note">
            {tr(`Each rebuilt project flown as a fleet of ${q.fleetMw} MW, with DiLoCo between nodes (synchronous for formations).`, `Chaque projet reconstruit, en flotte de ${q.fleetMw} MW, avec DiLoCo entre les nœuds (synchrone pour les formations).`)}
          </p>
          <div className="op-table-wrap">
            <table className="op-table">
              <thead>
                <tr>
                  <th>{tr("Project", "Projet")}</th>
                  <th>{tr("Fleet", "Flotte")}</th>
                  {METRICS.map((m) => <th key={m} className={m === rank ? "on" : ""}>{tr(...UNIT[m])}</th>)}
                  <th>{tr("Blocked by", "Bloqué par")}</th>
                </tr>
              </thead>
              <tbody>
                {projs.map((c) => {
                  const p = projects.find((x) => x.id === c.project)!;
                  return (
                    <tr key={c.project} onClick={() => onLoad({ ...c.scenario, name: `${p.name} × ${fmt(c.nodes, 0)}` })}>
                      <td><b>{p.name}</b><span>{p.company}</span></td>
                      <td className="num">{power(c.node_kw)} × {fmt(c.nodes, 0)}</td>
                      {METRICS.map((m) => <td key={m} className={`num ${m === rank ? "on" : ""}`}>{c.feasible || m === "w_per_kusd" || m === "kg_per_kw" ? show(m, c) : "—"}</td>)}
                      <td className={c.feasible ? "ok" : "bad"}>{c.feasible ? tr("Passes", "Passe") : c.wall ? limitLabel(c.wall, c.scenario) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="comp-sec">
          <Fold title={tr("Fastest run per model", "Run le plus rapide par modèle")} open={fold.models} onToggle={() => setFold((f) => ({ ...f, models: !f.models }))}>
          <p className="st-note op-note">
            {tr(`Best training time over all cases at ${q.fleetMw} MW, for each of the latest models.`, `Meilleure durée d'entraînement tous cas confondus à ${q.fleetMw} MW, pour chacun des derniers modèles.`)}
          </p>
          <div className="op-models">
            {catalog.models.map((m) => {
              const b = byModel[m.id];
              return (
                <button key={m.id} className={`op-model ${m.id === q.model ? "on" : ""}`} onClick={() => setModel(m.id)}>
                  <span className="op-model-n">{itemName(m)}</span>
                  <span className="op-model-a">
                    {fmt(m.params_t, m.params_t < 10 ? 1 : 0)}T · {fmt(m.active_fraction * 100, m.active_fraction < 0.1 ? 1 : 0)} % {tr("active", "actifs")} · {fmt(m.tokens_t, 0)}T tokens
                  </span>
                  <span className="op-model-d num">{b ? days(b.days) : "…"}</span>
                  <span className="op-model-c">{b?.case ? tr(CASE_TEXT[b.case][0], CASE_TEXT[b.case][1]) : b ? tr("Nothing passes", "Rien ne passe") : ""}</span>
                </button>
              );
            })}
          </div>
          </Fold>
        </section>

        <section className="comp-sec">
          <Fold title={tr("Search it yourself", "Lancer la recherche vous-même")} open={fold.search} onToggle={() => setFold((f) => ({ ...f, search: !f.search }))}>
          <p className="st-note op-note">
            {tr(
              "The same NSGA-II search as the published study, running in your browser with your model, assumptions and parts. It starts from one design per architecture and evolves 100 designs at a time.",
              "La même recherche NSGA-II que l'étude publiée, dans votre navigateur, avec votre modèle, vos hypothèses et vos pièces. Elle part d'un design par architecture et fait évoluer 100 designs à la fois.",
            )}
          </p>
          <LiveSearch model={q.model} strict={q.heritage} readiness={readinessOf(q)} onLoad={onLoad} />
          </Fold>
        </section>

        <section className="comp-sec op-pareto">
          <Fold title={tr("Published study (NSGA-II)", "Étude publiée (NSGA-II)")} open={fold.study} onToggle={() => setFold((f) => ({ ...f, study: !f.study }))}>
            <ParetoView onLoad={onLoad} />
          </Fold>
        </section>
      </main>
    </div>
  );
}

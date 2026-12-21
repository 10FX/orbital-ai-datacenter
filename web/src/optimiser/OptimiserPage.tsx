// Results page (/optimiser): one answer sentence, then four plain rankings, each in one unit:
// cost per kWh of the satellites, training time, cost of a run and the largest model in three
// months, for the model chosen in the header and a budget. The search (results.ts) turns every
// limit into a range of sizes first, then sweeps inside it; it runs in a web worker.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useModel } from "../app/model";
import { asAssembled } from "../app/launch";
import { nameFor } from "../app/autoName";
import { getAssumptions } from "../app/assumptions";
import { EUR_RATE, fromLocal, inEuros, money, price } from "../app/currency";
import { catalog, projects } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { verdictMode } from "../engine/rules";
import type { ReadinessMode, Scenario } from "../engine/types";
import ParetoView from "../components/ParetoView";
import { limitSheet } from "../components/ResultsPanel";
import LimitSheet, { type SheetData } from "../explain/LimitSheet";
import LiveSearch from "./LiveSearch";
import RangeMap from "./RangeMap";
import Handoff from "../ui/Handoff";
import MorphMenu from "../ui/MorphMenu";
import Seg from "../ui/Seg";
import { SwitchRow } from "../ui/Switch";
import { fmt, power, sci } from "../format";
import { itemName, limitLabel } from "../i18n/domain";
import { tr } from "../i18n/tr";
import { getLang } from "../i18n";
import { satOk } from "./ranges";
import { usdPerKwh, type Arch, type FleetPick, type ResultsQuery } from "./results";
import type { ResultsMessage, ResultsRequest } from "./results.worker";
import "../pages/components.css";
import "./optimiser.css";

const ARCH_TEXT: Record<Arch, [string, string]> = {
  assembled_diloco: ["Assembled satellites + DiLoCo", "Satellites assemblés + DiLoCo"],
  assembled_one: ["One assembled satellite", "Un satellite assemblé"],
  constellation_diloco: ["Constellation + DiLoCo", "Constellation + DiLoCo"],
  constellation_sync: ["Constellation, synchronous", "Constellation synchrone"],
  constellation_pipeline: ["Constellation, model split (compressed pipeline)", "Constellation, modèle découpé (pipeline compressé)"],
  formation: ["Tight formation (< 1 km), synchronous", "Formation serrée (< 1 km), synchrone"],
  formation_pipeline: ["Tight formation (< 1 km), model split", "Formation serrée (< 1 km), modèle découpé"],
};
const BUDGETS = [10, 30, 100];
const MAX_DAYS = 180;
const BIG_DAYS = 90;
const SHOWN = 8;

const name = (list: { id: string; name: string }[], id: string) => itemName(list.find((x) => x.id === id) ?? { id, name: id });
const short = (s: string) => s.replace(/\s*\(.*?\)\s*/g, " ").trim();
const days = (d: number) => (!Number.isFinite(d) ? "—" : d > 3650 ? tr(`${fmt(d / 365, 0)} yr`, `${fmt(d / 365, 0)} ans`) : tr(`${fmt(d, 0)} days`, `${fmt(d, 0)} jours`));

/** Short names of the parts, so a design fits on one line. */
const SHORT: Record<string, [string, string]> = {
  si_rollout: ["silicon", "silicium"],
  iii_v_rollout: ["III-V", "III-V"],
  iss_heritage: ["ISS radiators", "radiateurs ISS"],
  honeycomb_2s: ["honeycomb radiators", "radiateurs nid d'abeille"],
  lightweight_2s: ["light radiators", "radiateurs légers"],
  single_sided: ["body radiators", "radiateurs sur la caisse"],
};
const part = (list: { id: string; name: string }[], id: string) =>
  SHORT[id] ? tr(SHORT[id][0], SHORT[id][1]) : short(name(list, id)).replace(/^(NVIDIA|AMD|Google|AWS)\s+/, "");

function satName(sc: Scenario): string {
  const s = sc.satellite;
  return [part(catalog.gpus, s.gpu), part(catalog.solar, s.solar), part(catalog.radiators, s.radiator), part(catalog.launchers, s.launcher)].join(" · ");
}
function fleetLine(f: FleetPick): string {
  const node = f.cells > 1 ? tr(`${fmt(f.nodes, 0)} × ${power(f.node_kw)} (${fmt(f.cells, 0)} modules)`, `${fmt(f.nodes, 0)} × ${power(f.node_kw)} (${fmt(f.cells, 0)} modules)`) : `${fmt(f.nodes, 0)} × ${power(f.node_kw)}`;
  return `${node} · ${fmt(f.fleet_mw, f.fleet_mw < 10 ? 1 : 0)} MW`;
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

/** A ranking: scanned while it is computed, then uncovered by the same light. */
function Ranking<T>({ of, rows, children }: { of: T | null | undefined; rows: number; children: (v: T) => ReactNode }) {
  return <Handoff ready={!!of} rows={rows} label={tr("Computing…", "Calcul…")}>{() => (of ? children(of) : null)}</Handoff>;
}

export default function OptimiserPage({ onLoad, design }: { onLoad: (sc: Scenario) => void; design?: Scenario }) {
  const [model] = useModel();
  const [budget, setBudget] = useState(30);
  const [readiness, setReadiness] = useState<ReadinessMode>(catalog.rules.readiness.default);
  const [opts, setOpts] = useState({ heritage: false, merchantOnly: true, futureLaunch: false });
  const [fold, setFold] = useState({ search: false, study: false });
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const [res, setRes] = useState<{ sats?: Extract<ResultsMessage, { stage: "sats" }>["sats"]; fleets?: Extract<ResultsMessage, { stage: "fleets" }>["fleets"]; biggest?: Extract<ResultsMessage, { stage: "biggest" }>["biggest"]; id: number }>({ id: 0 });
  const extras = [opts.heritage, opts.merchantOnly, opts.futureLaunch].filter(Boolean).length;

  const q: ResultsQuery = useMemo(
    () => ({ model, budgetUsd: fromLocal(budget * 1e9), readiness, ...opts }),
    [model, budget, readiness, opts],
  );

  // One worker kept between requests (it caches the satellites); a request while it is busy replaces it.
  const worker = useRef<Worker | null>(null);
  const busy = useRef(false);
  const seq = useRef(0);
  const satsKey = useRef("");
  useEffect(() => {
    if (busy.current && worker.current) { worker.current.terminate(); worker.current = null; }
    if (!worker.current) {
      const w = new Worker(new URL("./results.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<ResultsMessage>) => {
        const m = e.data;
        if (m.id !== seq.current) return;
        if (m.stage === "biggest") busy.current = false;
        setRes((r) => (r.id !== m.id ? r : m.stage === "sats" ? { ...r, sats: m.sats } : m.stage === "fleets" ? { ...r, fleets: m.fleets } : { ...r, biggest: m.biggest }));
      };
      worker.current = w;
    }
    const id = ++seq.current;
    busy.current = true;
    // The satellites do not depend on the model or the budget: keep them on screen while the fleets are redone.
    const key = JSON.stringify([q.readiness, q.heritage, q.merchantOnly, q.futureLaunch]);
    const keep = key === satsKey.current;
    satsKey.current = key;
    setRes((r) => ({ id, sats: keep ? r.sats : undefined }));
    worker.current.postMessage({ id, q, assumptions: getAssumptions() } satisfies ResultsRequest);
  }, [q]);
  useEffect(() => () => worker.current?.terminate(), []);

  const sats = res.sats?.ranked ?? null;
  const best = sats?.find((s) => s.feasible && !s.project) ?? null;
  const sel = sats?.find((s) => s.key === picked) ?? best;
  const fast = res.fleets?.fastest ?? null;
  const ground = res.sats?.ground_usd_per_kwh ?? usdPerKwh(catalog.economics.ground_usd_per_mw_20y);
  const modelName = itemName(catalog.models.find((m) => m.id === model) ?? { id: model, name: model });
  const projName = (id: string) => projects.find((p) => p.id === id)?.name ?? id;

  // The design open in the builder, as one satellite: its kWh against the best.
  const mine = useMemo(() => {
    if (!design) return null;
    const sc: Scenario = { ...asAssembled(design), workload: model, fleet: { ...design.fleet, planes: 1, per_plane: 1 } };
    const r = evaluateScenario(sc, catalog);
    return { kwh: usdPerKwh(r.cost_usd.per_useful_mw_20y), ok: satOk(r, verdictMode(opts.heritage)) };
  }, [design, model, opts.heritage]);

  const open = (sc: Scenario, label: string) => onLoad({ ...sc, name: label });
  const why = (id: string, sc: Scenario) => {
    const r = evaluateScenario(sc, catalog);
    const l = r.limits.find((x) => x.id === id);
    const d = l ? limitSheet(l, r, sc) : null;
    if (d) setSheet(d);
  };
  const Why = ({ id, sc, label }: { id: string; sc: Scenario; label?: string }) =>
    id === "budget" ? <span className="rs-why plain">{tr("the budget", "le budget")}</span> : (
      <button className="rs-why" onClick={(e) => { e.stopPropagation(); why(id, sc); }}>{label ?? limitLabel({ id, label: id }, sc)} <span aria-hidden>→</span></button>
    );

  const fr = getLang() === "fr";
  const cur = fr ? "Md€" : "B$";

  return (
    <div className="page op-page">
      <main className="page-in">
        <div className="page-head">
          <h1 className="page-title">{tr("Rankings", "Classements")}</h1>
          <p className="page-sub rs-answer">
            {best ? (
              <>
                {tr("The best satellite delivers a kWh of compute for ", "Le meilleur satellite produit le kWh de calcul à ")}
                <b>{price(best.usd_per_kwh)}</b>
                {tr(`, ${fmt(best.usd_per_kwh / ground, 1)}× the ground. `, `, ${fmt(best.usd_per_kwh / ground, 1)} fois le prix au sol. `)}
                {fast?.[0] ? (
                  <>
                    {tr(`With $${budget} B, ${modelName} trains in `, `Avec ${budget} ${cur}, ${modelName} s'entraîne en `)}
                    <b>{days(fast[0].days)}</b>
                    {tr(" for ", " pour ")}
                    <b>{money(fast[0].run_usd)}</b>
                    {tr(" of fleet time.", " de temps de flotte.")}
                  </>
                ) : res.fleets ? tr(`No fleet within ${budget} ${cur} trains ${modelName}.`, `Aucune flotte de ${budget} ${cur} n'entraîne ${modelName}.`) : null}
              </>
            ) : (
              tr("Every limit turned into a range, every range swept.", "Chaque limite transformée en plage, chaque plage balayée.")
            )}
          </p>
        </div>

        <div className="op-controls">
          <div className="op-ctl">
            <span>{tr("Budget (build, launch, 5 years of operations)", "Budget (construction, lancement, 5 ans d'exploitation)")}</span>
            <Seg value={String(budget)} options={BUDGETS.map((b) => ({ id: String(b), label: fr ? `${b} Md€` : `$${b} B` }))} onChange={(v) => setBudget(Number(v))} />
          </div>
          <div className="op-ctl">
            <span>{tr("Parts", "Pièces")}</span>
            <Seg<ReadinessMode>
              value={readiness}
              options={catalog.rules.readiness.order.map((m) => ({ id: m, label: fr ? catalog.rules.readiness.modes[m].fr : catalog.rules.readiness.modes[m].en }))}
              onChange={setReadiness}
            />
          </div>
          <div className="op-more">
            <MorphMenu className="chip" align="left" width={290} role="dialog" label={tr("Options", "Options")} button={<>{tr("Options", "Options")}{extras ? <span className="n">{extras}</span> : null}</>}>
              {() => (
                <div className="op-toggles">
                  <SwitchRow checked={opts.heritage} onChange={(heritage) => setOpts((o) => ({ ...o, heritage }))}>{tr("Within flight heritage", "Dans l'expérience de vol")}</SwitchRow>
                  <SwitchRow checked={opts.merchantOnly} onChange={(merchantOnly) => setOpts((o) => ({ ...o, merchantOnly }))}>{tr("Chips on sale only", "Puces en vente seulement")}</SwitchRow>
                  <SwitchRow checked={opts.futureLaunch} onChange={(futureLaunch) => setOpts((o) => ({ ...o, futureLaunch }))}>{tr("2030s launch prices", "Prix de lancement 2030")}</SwitchRow>
                </div>
              )}
            </MorphMenu>
          </div>
        </div>

        {design && mine ? (
          <section className="op-mine">
            <div className="op-mine-l">
              <div className="eyebrow">{tr("Your design", "Votre design")}</div>
              <div className="op-mine-n">{nameFor(design).name}</div>
              {mine.ok ? null : <div className="op-mine-d">{tr("Does not pass every limit.", "Ne passe pas toutes les limites.")}</div>}
            </div>
            <div className="op-mine-v">
              <div><span className="num">{price(mine.kwh)}</span><em>{tr("yours", "le vôtre")}</em></div>
              <div className="best"><span className="num">{best ? price(best.usd_per_kwh) : "—"}</span><em>{tr("best", "le meilleur")}</em></div>
              <span className="op-mine-u">{tr("per kWh", "par kWh")}</span>
            </div>
            <a className="btn btn-ghost btn-sm" href="/station" onClick={(e) => { e.preventDefault(); onLoad(design); }}>{tr("Back to the builder", "Retour au constructeur")}</a>
          </section>
        ) : null}

        {/* 1. Cost of compute */}
        <section className="comp-sec">
          <h2 className="comp-sec-title">{tr("1. Cost of compute", "1. Coût du calcul")}</h2>
          <p className="st-note op-note">
            {tr(
              "Each satellite at its cheapest size and settings, inside the range its limits allow. Everything counted (GPUs, satellite, launch, 5 years of operations), per kWh of compute from GPUs still alive.",
              "Chaque satellite à sa taille et ses réglages les moins chers, dans la plage que ses limites permettent. Tout compris (GPU, satellite, lancement, 5 ans d'exploitation), par kWh de calcul des GPU encore vivants.",
            )}
          </p>
          <Ranking of={sats} rows={SHOWN}>{(sats) => (
            <>
              <div className="op-table-wrap">
                <table className="op-table rs-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{tr("Satellite", "Satellite")}</th>
                      <th>{tr("Compute", "Calcul")}</th>
                      <th className="on">{tr("per kWh", "par kWh")}</th>
                      <th>{tr("vs ground", "vs sol")}</th>
                      <th>{tr("per GPU-hour", "par heure de GPU")}</th>
                      <th>{tr("Stops growing at", "Plafonné par")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {(all ? sats : sats.slice(0, SHOWN)).map((s) => {
                      const label = s.project ? projName(s.project) : satName(s.scenario);
                      const rank = s.feasible ? sats.filter((x) => x.feasible).indexOf(s) + 1 : null;
                      return (
                        <tr key={s.key} className={`${sel?.key === s.key ? "sel" : ""} ${s.feasible ? "" : "off"}`} onClick={() => s.band && setPicked(s.key)}>
                          <td className="num rs-rank">{rank ?? "–"}</td>
                          <td>
                            <b>{label}</b>
                            <span>{s.project ? tr("Known project, as designed", "Projet connu, tel que conçu") : `${fmt(s.gpus, 0)} GPU · ${fmt(s.scenario.satellite.radiator_temp_k, 0)} K · ${fmt(s.scenario.satellite.altitude_km, 0)} km${s.launches > 1 ? tr(` · ${fmt(s.launches, 0)} launches`, ` · ${fmt(s.launches, 0)} lancements`) : ""}`}</span>
                          </td>
                          <td className="num">{power(s.kw)}</td>
                          <td className="num on">{price(s.usd_per_kwh)}</td>
                          <td className="num">×{fmt(s.usd_per_kwh / ground, 1)}</td>
                          <td className="num">{price(s.usd_per_gpu_hour)}</td>
                          <td className={s.feasible ? "" : "bad"}>
                            {s.wall ? <>{s.feasible ? null : tr("Blocked: ", "Bloqué : ")}<Why id={s.wall} sc={s.scenario} /></> : "—"}
                          </td>
                          <td><button className="op-open" onClick={(e) => { e.stopPropagation(); open(s.scenario, label); }}>{tr("Open", "Ouvrir")}</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {sats.length > SHOWN ? (
                <button className="chip rs-all" onClick={() => setAll((a) => !a)}>{all ? tr("Show fewer", "Afficher moins") : tr(`Show all ${sats.length}`, `Afficher les ${sats.length}`)}</button>
              ) : null}
              <p className="st-note rs-foot">
                {tr(
                  `Ground: ${price(ground)} per kWh (BCG 2026, 230-300 M$ per MW over 20 years). `,
                  `Au sol : ${price(ground)} par kWh (BCG 2026, 230 à 300 M$ par MW sur 20 ans). `,
                )}
                {inEuros() ? <>Euros au taux de référence BCE du 18 déc. 2026 (1 € = {fmt(EUR_RATE.usd_per_eur, 4)} $, <a href={EUR_RATE.url} target="_blank" rel="noreferrer">source</a>).</> : null}
              </p>

              {sel?.band ? (
                <div className="rs-map">
                  <div className="rs-map-h">
                    <div>
                      <div className="eyebrow">{tr("Range of each limit", "Plage de chaque limite")}</div>
                      <div className="rs-map-n">{satName(sel.scenario)}</div>
                    </div>
                    <p>
                      {sel.band.lo_kw !== null && sel.band.hi_kw !== null
                        ? tr(
                            `Every limit allows ${power(sel.band.lo_kw)} to ${power(sel.band.hi_kw)}. The cheapest kWh is at ${power(sel.kw)}.`,
                            `Toutes les limites permettent de ${power(sel.band.lo_kw)} à ${power(sel.band.hi_kw)}. Le kWh le moins cher est à ${power(sel.kw)}.`,
                          )
                        : null}{" "}
                      {tr("Click a limit for its calculation; another row of the table to map it.", "Cliquez une limite pour son calcul, une autre ligne du tableau pour sa carte.")}
                    </p>
                  </div>
                  <RangeMap band={sel.band} kw={sel.kw} sc={sel.scenario} onLimit={(id) => why(id, sel.scenario)} />
                </div>
              ) : null}

              {res.sats && res.sats.ruled_out.length ? <RuledSats ruled={res.sats.ruled_out} /> : null}
            </>
          )}</Ranking>
        </section>

        {/* 2. Training time */}
        <section className="comp-sec">
          <h2 className="comp-sec-title">{tr(`2. Time to train ${modelName}`, `2. Temps pour entraîner ${modelName}`)}</h2>
          <p className="st-note op-note">
            {tr(
              `The best satellites flown as fleets, as large as the budget and the limits allow. The model is chosen at the top of the page.`,
              `Les meilleurs satellites en flotte, aussi grande que le budget et les limites le permettent. Le modèle se choisit en haut de la page.`,
            )}
          </p>
          <Ranking of={res.fleets} rows={5}>{(fleets) => (
            <>
              {fleets.fastest.length ? (
                <FleetTable
                  rows={fleets.fastest.slice(0, SHOWN)}
                  main={(f) => days(f.days)} mainHead={tr("Training", "Entraînement")}
                  cols={[[tr("Cost of the run", "Coût du run"), (f) => money(f.run_usd)], [tr("Fleet cost", "Coût de la flotte"), (f) => money(f.total_usd)]]}
                  stopHead={tr("Stops growing at", "Plafonné par")} Why={Why} onOpen={open}
                />
              ) : <p className="rs-empty">{tr("No fleet within this budget can train this model.", "Aucune flotte dans ce budget ne peut entraîner ce modèle.")}</p>}
              <RuledFleets ruled={fleets.ruled_out} Why={Why} />
            </>
          )}</Ranking>
        </section>

        {/* 3. Cost of a run */}
        <section className="comp-sec">
          <h2 className="comp-sec-title">{tr("3. Cost of one training run", "3. Coût d'un entraînement")}</h2>
          <p className="st-note op-note">
            {tr(
              `The smallest fleet that trains ${modelName} within ${MAX_DAYS / 30} months. The run pays its share of the fleet over its 5-year life; the fleet cost is what it would cost if it served only this run.`,
              `La plus petite flotte qui entraîne ${modelName} en ${MAX_DAYS / 30} mois au plus. Le run paie sa part de la flotte sur ses 5 ans de vie ; le coût de la flotte est ce qu'elle coûterait si elle ne servait qu'à ce run.`,
            )}
          </p>
          <Ranking of={res.fleets} rows={5}>{(fleets) => (
            fleets.cheapest.length ? (
              <FleetTable
                rows={fleets.cheapest.slice(0, SHOWN)}
                main={(f) => money(f.run_usd)} mainHead={tr("Per run", "Par run")}
                cols={[[tr("Training", "Entraînement"), (f) => days(f.days)], [tr("Fleet cost", "Coût de la flotte"), (f) => money(f.total_usd)]]}
                onOpen={open}
              />
            ) : <p className="rs-empty">{tr(`No fleet within this budget trains this model in ${MAX_DAYS} days.`, `Aucune flotte dans ce budget n'entraîne ce modèle en ${MAX_DAYS} jours.`)}</p>
          )}</Ranking>
        </section>

        {/* 4. Largest model in three months */}
        <section className="comp-sec">
          <h2 className="comp-sec-title">{tr("4. Largest model in 3 months", "4. Plus gros modèle en 3 mois")}</h2>
          <p className="st-note op-note">
            {tr(
              `${modelName} grown or shrunk (parameters and tokens in the same proportion) until the fastest fleets above train it in ${BIG_DAYS} days, every limit checked again: a bigger model fills the memory and loads the lasers.`,
              `${modelName} agrandi ou réduit (paramètres et tokens dans la même proportion) jusqu'à ce que les flottes les plus rapides l'entraînent en ${BIG_DAYS} jours, toutes les limites revérifiées : un modèle plus gros remplit la mémoire et charge les lasers.`,
            )}
          </p>
          <Ranking of={res.biggest} rows={3}>{(biggest) => (
            biggest.length ? (
              <FleetTable
                rows={biggest.map((b) => b.pick)}
                main={(f) => { const b = biggest.find((x) => x.pick === f)!; return `×${fmt(b.scale, b.scale < 1 ? 2 : 1)}`; }} mainHead={tr("× the model", "× le modèle")}
                cols={[
                  [tr("Parameters", "Paramètres"), (f) => `${fmt(biggest.find((x) => x.pick === f)!.params_t, 1)} T`],
                  [tr("Training compute", "Calcul d'entraînement"), (f) => `${sci(biggest.find((x) => x.pick === f)!.flops, 1)} FLOP`],
                  [tr("Fleet cost", "Coût de la flotte"), (f) => money(f.total_usd)],
                ]}
                onOpen={open}
              />
            ) : <p className="rs-empty">{tr("No fleet within this budget trains even a small version of this model in 3 months.", "Aucune flotte dans ce budget n'entraîne en 3 mois même une petite version de ce modèle.")}</p>
          )}</Ranking>
        </section>

        <section className="comp-sec">
          <Fold title={tr("Search it yourself (NSGA-II)", "Lancer la recherche vous-même (NSGA-II)")} open={fold.search} onToggle={() => setFold((f) => ({ ...f, search: !f.search }))}>
            <p className="st-note op-note">
              {tr(
                "A genetic search over 23 settings, in your browser: a check on the rankings above, which it should not beat.",
                "Une recherche génétique sur 23 réglages, dans votre navigateur : un contrôle des classements ci-dessus, qu'elle ne devrait pas battre.",
              )}
            </p>
            <LiveSearch model={model} strict={opts.heritage} readiness={readiness} onLoad={onLoad} />
          </Fold>
        </section>

        <section className="comp-sec op-pareto">
          <Fold title={tr("Published study (NSGA-II)", "Étude publiée (NSGA-II)")} open={fold.study} onToggle={() => setFold((f) => ({ ...f, study: !f.study }))}>
            <ParetoView onLoad={onLoad} />
          </Fold>
        </section>
      </main>
      <LimitSheet data={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}

type WhyFn = (p: { id: string; sc: Scenario; label?: string }) => ReactNode;

function FleetTable({ rows, main, mainHead, cols, stopHead, Why, onOpen }: {
  rows: FleetPick[]; main: (f: FleetPick) => string; mainHead: string; cols: [string, (f: FleetPick) => string][];
  stopHead?: string; Why?: WhyFn; onOpen: (sc: Scenario, label: string) => void;
}) {
  return (
    <div className="op-table-wrap">
      <table className="op-table rs-table">
        <thead>
          <tr>
            <th>#</th>
            <th>{tr("Fleet", "Flotte")}</th>
            <th className="on">{mainHead}</th>
            {cols.map(([h]) => <th key={h}>{h}</th>)}
            {stopHead ? <th>{stopHead}</th> : null}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((f, i) => {
            const label = tr(ARCH_TEXT[f.config.arch][0], ARCH_TEXT[f.config.arch][1]);
            return (
              <tr key={`${f.config.arch}|${f.config.module}|${i}`} onClick={() => onOpen(f.scenario, `${label}, ${fleetLine(f)}`)}>
                <td className="num rs-rank">{i + 1}</td>
                <td>
                  <b>{label}</b>
                  <span>{fleetLine(f)} · {satName(f.scenario)}</span>
                </td>
                <td className="num on">{main(f)}</td>
                {cols.map(([h, v]) => <td key={h} className="num">{v(f)}</td>)}
                {stopHead && Why ? <td>{f.stop ? <Why id={f.stop.id} sc={f.scenario} /> : "—"}</td> : null}
                <td><button className="op-open" onClick={(e) => { e.stopPropagation(); onOpen(f.scenario, `${label}, ${fleetLine(f)}`); }}>{tr("Open", "Ouvrir")}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RuledFleets({ ruled, Why }: { ruled: { arch: Arch; limit: { id: string; label: string; ratio: number }; scenario: Scenario; detail?: { min_kw: number; max_kw: number | null } }[]; Why: WhyFn }) {
  if (!ruled.length) return null;
  return (
    <ul className="rs-ruled">
      {ruled.map((x) => (
        <li key={x.arch}>
          <b>{tr(ARCH_TEXT[x.arch][0], ARCH_TEXT[x.arch][1])}</b>
          {" "}
          {x.detail && x.detail.max_kw !== null ? (
            tr(
              `ruled out: each satellite must hold a copy of the model, at least ${power(x.detail.min_kw)} of GPUs, but the best satellite stops at ${power(x.detail.max_kw)}.`,
              `écartée : chaque satellite doit porter une copie du modèle, au moins ${power(x.detail.min_kw)} de GPU, mais le meilleur satellite plafonne à ${power(x.detail.max_kw)}.`,
            )
          ) : (
            <>{tr("ruled out by ", "écartée par ")}<Why id={x.limit.id} sc={x.scenario} label={`${limitLabel(x.limit, x.scenario)} (×${fmt(x.limit.ratio, 1)})`} /></>
          )}
        </li>
      ))}
    </ul>
  );
}

function RuledSats({ ruled }: { ruled: { key: string; scenario: Scenario; band: { floor: string | null; cap: string | null; ranges: { id: string; label: string; never: boolean }[] } }[] }) {
  // Group the combinations by what rules them out.
  const groups = new Map<string, { text: string; n: number }>();
  for (const r of ruled) {
    const never = r.band.ranges.find((x) => x.never);
    const text = never
      ? tr(`“${limitLabel(never, r.scenario)}” is exceeded at every size`, `« ${limitLabel(never, r.scenario)} » est dépassée à toutes les tailles`)
      : tr(
          `the floor set by ${limitLabel({ id: r.band.floor ?? "", label: r.band.floor ?? "" }, r.scenario)} is above the cap set by ${limitLabel({ id: r.band.cap ?? "", label: r.band.cap ?? "" }, r.scenario)}`,
          `le plancher fixé par ${limitLabel({ id: r.band.floor ?? "", label: r.band.floor ?? "" }, r.scenario)} dépasse le plafond fixé par ${limitLabel({ id: r.band.cap ?? "", label: r.band.cap ?? "" }, r.scenario)}`,
        );
    const k = never ? `never:${never.id}:${r.scenario.satellite.radiator}` : `cross:${r.band.floor}:${r.band.cap}`;
    const g = groups.get(k);
    const rad = short(name(catalog.radiators, r.scenario.satellite.radiator));
    if (g) g.n++; else groups.set(k, { text: never ? tr(`${rad}: ${text}`, `${rad} : ${text}`) : text, n: 1 });
  }
  return (
    <ul className="rs-ruled">
      {[...groups.values()].map((g) => (
        <li key={g.text}>{tr(`${g.n} combination${g.n > 1 ? "s" : ""} ruled out: `, `${g.n} combinaison${g.n > 1 ? "s" : ""} écartée${g.n > 1 ? "s" : ""} : `)}{g.text}.</li>
      ))}
    </ul>
  );
}

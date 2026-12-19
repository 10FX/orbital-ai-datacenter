import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { catalog, presets, projects, projectSources, projectsAsOf } from "../engine/catalog";
import { evaluateScenario, type ScenarioResult } from "../engine/scenario";
import { closeness } from "../engine/rules";
import type { Project, Scenario } from "../engine/types";
import { listDesigns, removeDesign, type SavedDesign } from "../app/designs";
import { fmt, mass, power, ratioColor } from "../format";
import { stationFromScenario } from "../assembly/fromScenario";
import { LaunchBadge, launchKind } from "../app/launch";
import { limitLabel, presetDescription, presetName } from "../i18n/domain";
import { PUBLISHED_LABEL, STATUS_LABEL, projectText } from "../i18n/projects";
import { isFr, tr } from "../i18n/tr";
import "./components.css";
import "./station.css";

/** What the builder needs to know about the design it opens. */
export interface OpenDesign {
  scenario: Scenario;
  name: string;
  /** Saved design id, when the design is one of "My designs". */
  savedId?: string;
}

interface Props {
  onOpen: (d: OpenDesign) => void;
}

/** Tightest physical limit: whether the model fits is a fleet question, not a design one. */
const wall = (r: ScenarioResult) => [...r.limits].filter((l) => l.group !== "workload").sort((a, b) => closeness(b) - closeness(a))[0] ?? null;

const usdPerKw = (r: ScenarioResult) => r.sat.cost_usd.capex / Math.max(1e-9, r.sat.power.compute_kw);

function Figures({ sc, r }: { sc: Scenario; r: ScenarioResult }) {
  const nodes = r.fleet.nodes;
  const k = launchKind(r, sc);
  return (
    <>
      <LaunchBadge k={k} />
      <div className="ccard-head num">
        {power(r.node.power_kw)}
        <span className="ccard-head-l">
          {tr("per satellite", "par satellite")}
          {nodes > 1 ? ` · ×${fmt(nodes, 0)}` : ""}
        </span>
      </div>
      <div className="ccard-specs">
        <div>
          <span className="num">{fmt(r.node.gpus, 0)}</span>
          <span className="l">{tr("accelerators", "accélérateurs")}</span>
        </div>
        <div>
          <span className="num">{fmt(r.sat.kpi.kg_per_kw, 0)}</span>
          <span className="l">kg/kW</span>
        </div>
        <div>
          <span className="num">{fmt(usdPerKw(r) / 1000, 0)} k$</span>
          <span className="l">{tr("per kW", "par kW")}</span>
        </div>
      </div>
      {wall(r) ? (
        <div className="st-wall">
          <i style={{ background: ratioColor(wall(r)!.ratio, wall(r)!.soft) }} />
          {limitLabel(wall(r)!, sc)}
        </div>
      ) : null}
    </>
  );
}

function ProjectCard({ p, r, onOpen }: { p: Project; r: ScenarioResult | null; onOpen: () => void }) {
  return (
    <motion.button layout className="ccard st-card" onClick={onOpen} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <div className="ccard-top">
        <div>
          <div className="ccard-cat">{p.company}</div>
          <div className="ccard-name">{p.name}</div>
        </div>
        <span className={`ccard-tag st-${p.status}`}>{tr(...STATUS_LABEL[p.status])}</span>
      </div>
      {r && p.design ? (
        <Figures sc={p.design} r={r} />
      ) : (
        <>
          <p className="st-summary">{projectText(p, "summary")}</p>
          <div className="st-wall muted">{tr("Not modelled: too little published", "Non modélisé : trop peu publié")}</div>
        </>
      )}
    </motion.button>
  );
}

function ProjectSheet({ p, r, onClose, onOpen }: { p: Project; r: ScenarioResult | null; onClose: () => void; onOpen: (p: Project) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <motion.dialog
      ref={ref}
      aria-labelledby="project-title"
      className="st-dialog"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      initial={{ opacity: 0, y: reduce ? 0 : 20, scale: reduce ? 1 : 0.965 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: reduce ? 0 : 10, transition: { duration: 0.16 } }}
      transition={{ duration: reduce ? 0 : 0.4, ease: [0.2, 0.85, 0.28, 1] }}
    >
      <div className="st-content">
        <button className="icon-btn sheet-x" onClick={onClose} aria-label={tr("Close", "Fermer")}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <div className="st-overview">
          <div className="st-identity">
            <div className="st-maker">{p.company} <span>·</span> {tr(...STATUS_LABEL[p.status])}</div>
            <h2 id="project-title">{p.name}</h2>
          </div>
          {p.design && r ? <>
            <div className="st-portrait">
              <motion.img src={`/img/stations/${p.id}.webp`} alt="" initial={{ scale: reduce ? 1 : 1.14 }} animate={{ scale: 1 }} transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }} />
              <span className="st-alt num">{fmt(p.design.satellite.altitude_km, 0)} km</span>
            </div>
            <div className="st-values">
              <div><b className="num">{power(r.node.power_kw)}</b>{tr("Compute", "Calcul")}</div>
              <div><b className="num">{fmt(r.node.gpus, 0)}</b>GPU</div>
              <div><b className="num">{fmt(r.fleet.nodes, 0)}</b>{tr("Satellites", "Satellites")}</div>
            </div>
            <button className="btn btn-primary st-open" onClick={() => onOpen(p)}>
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
                <path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10"/>
              </svg>
              {tr("Open in 3D", "Ouvrir en 3D")}
              <span aria-hidden>→</span>
            </button>
          </> : <p className="st-unavailable">{tr("No 3D model yet. Published specifications are incomplete.", "Modèle 3D indisponible. Les caractéristiques publiées sont incomplètes.")}</p>}
        </div>
        <motion.div className="st-specs" tabIndex={0} role="region" aria-label={tr("Project details", "Détails du projet")}
          initial={{ opacity: 0, y: reduce ? 0 : 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reduce ? 0 : 0.08, duration: reduce ? 0 : 0.32 }}>
            <div className="eyebrow">{tr("Overview", "Présentation")}</div>
            <p className="sheet-note st-lead">{projectText(p, "summary")}</p>

            <div className="eyebrow st-h">{tr("Published", "Publié")}</div>
            <dl className="sheet-list">
              <div>
                <dt>{tr("First launch", "Premier lancement")}</dt>
                <dd>{projectText(p, "first_launch")}</dd>
              </div>
              <div>
                <dt>{tr("Planned", "Prévu")}</dt>
                <dd>{projectText(p, "planned")}</dd>
              </div>
              {Object.entries(p.published).map(([k, v]) => (
                <div key={k}>
                  <dt>{PUBLISHED_LABEL[k] ? tr(...PUBLISHED_LABEL[k]) : k}</dt>
                  <dd className="num">{typeof v === "number" ? fmt(v, 0) : v}</dd>
                </div>
              ))}
            </dl>

            {p.design && r ? (
              <>
                <div className="eyebrow st-h">{tr("Our rebuild", "Notre reconstruction")}</div>
                <p className="sheet-note st-tight">{projectText(p, "reconstruction")}</p>
                <dl className="sheet-list">
                  <div className="derived">
                    <dt>{tr("Compute power", "Puissance de calcul")}</dt>
                    <dd className="num">{power(r.sat.power.compute_kw)}</dd>
                  </div>
                  <div className="derived">
                    <dt>{tr("Mass", "Masse")}</dt>
                    <dd className="num">{fmt(r.sat.mass_kg.total / 1000, 1)} t</dd>
                  </div>
                  <div className="derived">
                    <dt>{tr("Solar / radiators", "Solaire / radiateurs")}</dt>
                    <dd className="num">
                      {fmt(r.sat.area_m2.solar, 0)} / {fmt(r.sat.area_m2.radiators, 0)} m²
                    </dd>
                  </div>
                  <div className="derived">
                    <dt>kg/kW</dt>
                    <dd className="num">{fmt(r.sat.kpi.kg_per_kw, 1)}</dd>
                  </div>
                  <div className="derived">
                    <dt>{tr("Hardware + launch per kW", "Matériel + lancement par kW")}</dt>
                    <dd className="num">{fmt(usdPerKw(r) / 1000, 0)} k$</dd>
                  </div>
                  {wall(r) ? (
                    <div className="derived">
                      <dt>{tr("Tightest limit", "Limite la plus serrée")}</dt>
                      <dd style={{ color: ratioColor(wall(r)!.ratio, wall(r)!.soft) }}>{limitLabel(wall(r)!, p.design)}</dd>
                    </div>
                  ) : null}
                </dl>
              </>
            ) : null}

            {p.sources.length ? (
              <div className="sheet-sources">
                <div className="eyebrow">{tr("Sources", "Sources")}</div>
                <ul>
                  {p.sources.map((s) => {
                    const src = (projectSources as Record<string, { title: string; url?: string }>)[s] ?? catalog.sources[s];
                    if (!src) return null;
                    return <li key={s}>{src.url ? <a href={src.url} target="_blank" rel="noreferrer">{src.title}</a> : src.title}</li>;
                  })}
                </ul>
              </div>
            ) : null}
        </motion.div>
      </div>
    </motion.dialog>
  );
}

/** Past one Starship, the same builder assembles the design in orbit: three sizes to start from. */
const STATION_SIZES = [1600, 4000, 8000];
function stationDesign(gpus: number): Scenario {
  const sc = structuredClone(presets.find((p) => p.id === "ref_100kw") ?? presets[0]);
  sc.satellite.gpu_count = gpus;
  return sc;
}

export default function StationGallery({ onOpen }: Props) {
  const [mine, setMine] = useState<SavedDesign[]>(listDesigns);
  const [sheet, setSheet] = useState<Project | null>(null);
  useEffect(() => {
    const f = () => setMine(listDesigns());
    window.addEventListener("orbital-designs", f);
    window.addEventListener("storage", f);
    return () => {
      window.removeEventListener("orbital-designs", f);
      window.removeEventListener("storage", f);
    };
  }, []);

  const projResults = useMemo(() => new Map(projects.map((p) => [p.id, p.design ? evaluateScenario(p.design, catalog) : null])), []);
  const stations = useMemo(() => STATION_SIZES.map((g) => {
    const sc = stationDesign(g);
    const b = stationFromScenario(sc, catalog);
    return { sc, b, name: tr(`Satellite ${fmt(b.merged.power.compute_kw / 1000, 1)} MW`, `Satellite ${fmt(b.merged.power.compute_kw / 1000, 1)} MW`) };
  }), []);
  const presetResults = useMemo(() => presets.map((p) => evaluateScenario(p, catalog)), []);
  const mineResults = useMemo(() => mine.map((d) => evaluateScenario(d.scenario, catalog)), [mine]);
  const asOf = new Date(projectsAsOf).toLocaleDateString(isFr() ? "fr-FR" : "en-GB", { day: "numeric", month: "long", year: "numeric" });

  const openProject = (p: Project) => p.design && onOpen({ scenario: structuredClone(p.design), name: p.name });

  const mineSection = (
        <section className="comp-sec">
            <h2 className="comp-sec-title">
              {tr("Your designs", "Vos designs")}
              <span className="n">{mine.length}</span>
            </h2>
            <div className="ccards">
              <motion.button
                className="ccard st-new"
                onClick={() => onOpen({ scenario: structuredClone(presets[0]), name: tr("My satellite", "Mon satellite") })}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <span className="st-plus" aria-hidden>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                </span>
                <span className="ccard-name">{tr("New design", "Nouveau design")}</span>
                <span className="st-summary">{tr("Starts from the 100 kW reference satellite.", "Part du satellite de référence de 100 kW.")}</span>
              </motion.button>
              <motion.button className="ccard st-new" onClick={() => onOpen({ scenario: stations[0].sc, name: stations[0].name })} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                <span className="st-plus" aria-hidden>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 12h18M7 7v10M12 7v10M17 7v10" /></svg>
                </span>
                <span className="ccard-name">{tr("Bigger than one launch", "Plus gros qu'un lancement")}</span>
                <span className="st-summary">{tr("Same builder: past one Starship V3, the satellite is split into modules assembled in orbit on one or more trusses.", "Même constructeur : au-delà d'un Starship V3, le satellite est découpé en modules assemblés en orbite sur une ou plusieurs poutres.")}</span>
              </motion.button>
              {mine.map((d, i) => (
                <div key={d.id} className="st-mine">
                  <motion.button layout className="ccard st-card" onClick={() => onOpen({ scenario: structuredClone(d.scenario), name: d.name, savedId: d.id })} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                    <div className="ccard-top">
                      <div>
                        <div className="ccard-cat">{new Date(d.updated).toLocaleDateString(isFr() ? "fr-FR" : "en-GB")}</div>
                        <div className="ccard-name">{d.name}</div>
                      </div>
                    </div>
                    <Figures sc={d.scenario} r={mineResults[i]} />
                  </motion.button>
                  <button className="icon-btn st-del" onClick={() => removeDesign(d.id)} aria-label={tr(`Delete ${d.name}`, `Supprimer ${d.name}`)} title={tr("Delete", "Supprimer")}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                </div>
              ))}
            </div>
          </section>
  );

  return (
    <div className="page st-page">
      <main className="page-in">
        <div className="page-head">
          <h1 className="page-title">{tr("Satellites", "Satellites")}</h1>
          <p className="page-sub">
            {tr(
              "The AI satellites announced so far, rebuilt from catalogue parts, and your own designs. Each one either fits one launch or is assembled in orbit over several. Open any of them to change every part and its quantity.",
              "Les satellites d'IA annoncés à ce jour, reconstruits avec les pièces du catalogue, et vos propres designs. Chacun tient dans un seul lancement ou est assemblé en orbite en plusieurs. Ouvrez-en un pour changer chaque pièce et sa quantité.",
            )}
          </p>
        </div>

        {mine.length ? mineSection : null}

        <section className="comp-sec">
          <h2 className="comp-sec-title">
            {tr("Assembled in orbit", "Assemblés en orbite")}
            <span className="n">{stations.length}</span>
          </h2>
          <div className="ccards">
            {stations.map(({ sc, b, name }) => {
              const r = b.merged;
              const bad = r.checks.filter((c) => c.ratio > 1 && !c.soft).sort((x, y) => y.ratio - x.ratio);
              return (
                <motion.button key={name} layout className="ccard st-card" onClick={() => onOpen({ scenario: structuredClone(sc), name })} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  <div className="ccard-top">
                    <div className="ccard-name">{name}</div>
                  </div>
                  <LaunchBadge k={{ assembled: true, launches: r.launch.launches }} />
                  <p className="st-summary clamp">
                    {tr(
                      `${b.computeModules} compute modules of ${b.gpusPerModule} GPUs on ${b.trusses.length === 1 ? "one truss" : `${b.trusses.length} parallel trusses`}.`,
                      `${b.computeModules} modules de calcul de ${b.gpusPerModule} GPU sur ${b.trusses.length === 1 ? "une poutre" : `${b.trusses.length} poutres parallèles`}.`,
                    )}
                  </p>
                  <div className="ccard-head num">
                    {power(r.power.compute_kw)}
                    <span className="ccard-head-l">{tr(`of compute · ${r.launch.launches} launches`, `de calcul · ${r.launch.launches} lancements`)}</span>
                  </div>
                  <div className="ccard-specs">
                    <div><span className="num">{mass(r.mass.total)}</span><span className="l">{tr("in orbit", "en orbite")}</span></div>
                    <div><span className="num">{fmt(r.length_m, 0)} m</span><span className="l">{tr("per truss", "par poutre")}</span></div>
                    <div><span className="num">{fmt(r.mode_hz * 1000, 1)}</span><span className="l">mHz</span></div>
                  </div>
                  <div className="st-wall">
                    <i style={{ background: ratioColor(bad.length ? 1.2 : 0.6, false) }} />
                    {bad.length ? (isFr() ? bad[0].label[1] : bad[0].label[0]) : tr("Every check passes", "Toutes les vérifications passent")}
                  </div>
                </motion.button>
              );
            })}
          </div>
        </section>

        <section className="comp-sec">
          <h2 className="comp-sec-title">
            {tr("Known projects", "Projets connus")}
            <span className="n">{projects.length}</span>
          </h2>
          <p className="st-note">
            {tr(`As published on ${asOf}. Figures below are our rebuild with catalogue parts, not the maker's.`, `Tel que publié au ${asOf}. Les chiffres sont notre reconstruction avec les pièces du catalogue, pas ceux du fabricant.`)}
          </p>
          <div className="ccards">
            {projects.map((p) => (
              <ProjectCard key={p.id} p={p} r={projResults.get(p.id) ?? null} onOpen={() => setSheet(p)} />
            ))}
          </div>
        </section>

        <section className="comp-sec">
          <h2 className="comp-sec-title">
            {tr("Reference architectures", "Architectures de référence")}
            <span className="n">{presets.length}</span>
          </h2>
          <div className="ccards">
            {presets.map((p, i) => (
              <motion.button key={p.id} layout className="ccard st-card" onClick={() => onOpen({ scenario: structuredClone(p), name: presetName(p) })} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                <div className="ccard-top">
                  <div className="ccard-name">{presetName(p)}</div>
                </div>
                <p className="st-summary clamp">{presetDescription(p)}</p>
                <Figures sc={p} r={presetResults[i]} />
              </motion.button>
            ))}
          </div>
        </section>
        {mine.length ? null : mineSection}
      </main>
      <AnimatePresence>
        {sheet && <ProjectSheet key={sheet.id} p={sheet} r={projResults.get(sheet.id) ?? null} onClose={() => setSheet(null)} onOpen={openProject} />}
      </AnimatePresence>
    </div>
  );
}

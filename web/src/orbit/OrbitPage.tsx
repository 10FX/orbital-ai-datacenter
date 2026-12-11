import { AnimatePresence, motion } from "motion/react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { catalog, presets, projects } from "../engine/catalog";
import type { SatelliteDesign, Scenario } from "../engine/types";
import { Group, Select, Slider } from "../components/ConfigPanel";
import { listDesigns } from "../app/designs";
import { busd, fmt, power, usd } from "../format";
import { t } from "../i18n";
import { items, presetName } from "../i18n/domain";
import { tr } from "../i18n/tr";
import ConstellationGlobe from "./ConstellationGlobe";
import GraphicsHud from "../components/GraphicsHud";
import { LaunchBadge, launchKind, type LaunchKind } from "../app/launch";
import { MIN_CONTACT, combine, contacts, groupIsl, newGroup, type OrbitGroup } from "./constellation";
import { explainGradients, explainTraining } from "../explain/explain";
import LimitSheet, { type SheetData } from "../explain/LimitSheet";
import "./orbit.css";

const KEY = "orbital.orbit.v1";

interface State {
  groups: OrbitGroup[];
  model: string;
}

function load(seed: Scenario): State {
  try {
    const h = window.location.hash.slice(1);
    if (h.startsWith("o=")) return JSON.parse(decodeURIComponent(atob(h.slice(2)))) as State;
  } catch {
    /* fall through */
  }
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as State | null;
    if (s?.groups?.length) return s;
  } catch {
    /* fall through */
  }
  return { groups: [newGroup(seed, presetName(seed) || tr("My design", "Mon design"), 0)], model: seed.workload };
}

const days = (d: number | null) => (d === null ? "—" : d > 3650 ? tr(`${fmt(d / 365, 0)} years`, `${fmt(d / 365, 0)} ans`) : tr(`${fmt(d, 0)} days`, `${fmt(d, 0)} jours`));

/** The catalogue a group can be picked from: your designs, known projects, reference architectures. */
function sources(current: Scenario) {
  return [
    { id: "current", name: presetName(current) || tr("Design open in Satellites", "Design ouvert dans Satellites"), scenario: current, kind: tr("Open now", "Ouvert") },
    ...listDesigns().map((d) => ({ id: `mine:${d.id}`, name: d.name, scenario: d.scenario, kind: tr("Your designs", "Vos designs") })),
    ...projects.filter((p) => p.design).map((p) => ({ id: `proj:${p.id}`, name: p.name, scenario: p.design as Scenario, kind: tr("Known projects", "Projets connus") })),
    ...presets.map((p) => ({ id: `pre:${p.id}`, name: presetName(p), scenario: p, kind: tr("Reference", "Référence") })),
  ];
}

function GroupEditor({ g, onChange, onRemove, open, onToggle, nodes, ok, kind }: {
  g: OrbitGroup; onChange: (g: OrbitGroup) => void; onRemove: () => void; open: boolean; onToggle: () => void; nodes: number; ok: boolean; kind?: LaunchKind;
}) {
  const sc = g.scenario;
  const s = sc.satellite;
  const set = (p: Partial<Scenario>) => onChange({ ...g, scenario: { ...sc, ...p } });
  const sat = <K extends keyof SatelliteDesign>(k: K, v: SatelliteDesign[K]) => set({ satellite: { ...s, [k]: v } });
  return (
    <div className="og">
      <span className="og-dot" style={{ background: g.color }} />
      <Group title={g.name} summary={`${fmt(nodes, 0)} × · ${fmt(s.altitude_km, 0)} km${ok ? "" : " · !"}`} open={open} onToggle={onToggle}>
        <div className="field">
          <label className="field-label">{tr("Name", "Nom")}</label>
          <input className="og-name" value={g.name} onChange={(e) => onChange({ ...g, name: e.target.value })} />
        </div>
        {kind ? <div className="field"><LaunchBadge k={kind} /></div> : null}
        <Select label={t.config.orbit} value={s.orbit} options={[{ id: "sso_dawn_dusk", name: t.config.sso }, { id: "inclined", name: t.config.inclined }]} onChange={(v) => sat("orbit", v as SatelliteDesign["orbit"])} />
        <Slider label={t.config.altitude} unit="km" value={s.altitude_km} min={350} max={1500} step={10} onChange={(v) => sat("altitude_km", v)} />
        {s.orbit === "inclined" ? <Slider label={t.config.inclination} unit="°" value={s.inclination_deg} min={0} max={120} onChange={(v) => sat("inclination_deg", v)} /> : null}
        <Select label={t.config.layout} value={sc.fleet.layout} options={[{ id: "walker", name: t.config.walker }, { id: "cluster", name: t.config.cluster }]} onChange={(v) => set({ fleet: { ...sc.fleet, layout: v as "walker" | "cluster" } })} />
        {sc.fleet.layout === "walker" ? (
          <>
            <Slider label={t.config.planes} value={sc.fleet.planes} min={1} max={40} onChange={(v) => set({ fleet: { ...sc.fleet, planes: Math.max(1, Math.round(v)) } })} />
            <Slider label={t.config.perPlane} value={sc.fleet.per_plane} min={1} max={100} onChange={(v) => set({ fleet: { ...sc.fleet, per_plane: Math.max(1, Math.round(v)) } })} />
          </>
        ) : (
          <>
            <Slider label={t.config.nodesLabel} value={sc.fleet.per_plane} min={1} max={200} onChange={(v) => set({ fleet: { ...sc.fleet, planes: 1, per_plane: Math.max(1, Math.round(v)) } })} />
            <Slider label={t.config.spacing} unit="km" value={sc.fleet.cluster_spacing_km} min={0.1} max={500} step={0.1} onChange={(v) => set({ fleet: { ...sc.fleet, cluster_spacing_km: v } })} />
          </>
        )}
        <Slider label={tr("Along the orbit", "Le long de l'orbite")} unit="°" value={g.phaseDeg} min={0} max={359} onChange={(v) => onChange({ ...g, phaseDeg: v })} />
        <Slider label={tr("Plane rotation", "Rotation du plan")} unit="°" value={g.raanOffsetDeg} min={-180} max={180} onChange={(v) => onChange({ ...g, raanOffsetDeg: v })} />
        <Select label={t.config.laser} value={s.isl} options={items(catalog.isl_terminals)} onChange={(v) => sat("isl", v)} />
        <button className="og-remove" onClick={onRemove}>{tr("Remove this group", "Retirer ce groupe")}</button>
      </Group>
    </div>
  );
}

export default function OrbitPage({ seed, webgl, focus }: { seed: Scenario; webgl: boolean; focus: boolean }) {
  const [st, setSt] = useState<State>(() => load(seed));
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [speed, setSpeed] = useState(60);
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const groups = useMemo(() => st.groups.map((g) => ({ ...g, scenario: { ...g.scenario, workload: st.model } })), [st]);
  const deferred = useDeferredValue(groups);
  const cs = useMemo(() => contacts(deferred), [deferred]);
  const comb = useMemo(() => combine(groups, cs), [groups, cs]);

  // Persist in the URL (shareable) and in this browser.
  const write = useRef(() => {});
  write.current = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(st));
    } catch {
      /* ignore */
    }
    const q = window.location.search;
    history.replaceState(null, "", `/orbit${q}#o=${btoa(encodeURIComponent(JSON.stringify(st)))}`);
  };
  useEffect(() => {
    const id = setTimeout(() => write.current(), 300);
    return () => clearTimeout(id);
  }, [st]);
  useEffect(() => () => write.current(), []);

  const setGroup = (i: number, g: OrbitGroup) => setSt((s) => ({ ...s, groups: s.groups.map((x, k) => (k === i ? g : x)) }));
  const srcs = useMemo(() => (adding ? sources(seed) : []), [adding, seed]);
  const add = (id: string) => {
    const src = srcs.find((x) => x.id === id);
    if (!src) return;
    setSt((s) => ({ ...s, groups: [...s.groups, newGroup(src.scenario, src.name, s.groups.length)] }));
    setAdding(false);
  };

  const ok = (i: number) => {
    const r = comb.results[i];
    return !r.limits.some((l) => (l.id === "isl_bandwidth" || l.id === "isl_range") && l.ratio > 1);
  };
  const T = comb.totals;
  const best = comb.best;

  return (
    <>
      <div className="lab-stage">
        {webgl ? <ConstellationGlobe groups={groups} results={comb.results} speed={speed} /> : <div className="nogl"><div><b>{t.lab.noglTitle}</b>{t.lab.noglBody}</div></div>}
        <div className="overlay tr">
          <div className="row" style={{ gridTemplateColumns: "1fr 150px", margin: 0 }}>
            <label>{t.views.time} ×{speed}</label>
            <input type="range" min={0} max={600} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
          </div>
          <GraphicsHud />
        </div>
      </div>
      <AnimatePresence initial={false}>
        {!focus ? (
          <motion.aside key="ol" className="panel panel-left" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
            <div className="panel-section">
              <div className="eyebrow">{tr("In orbit", "En orbite")}</div>
              <Select label={tr("Model to train", "Modèle à entraîner")} value={st.model} options={items(catalog.models)} onChange={(v) => setSt((s) => ({ ...s, model: v }))} />
            </div>
            <div className="groups og-list">
              {st.groups.map((g, i) => (
                <GroupEditor
                  key={g.key}
                  g={g}
                  nodes={comb.results[i]?.fleet.nodes ?? 0}
                  kind={comb.results[i] ? launchKind(comb.results[i], g.scenario) : undefined}
                  ok={ok(i)}
                  open={open === g.key}
                  onToggle={() => setOpen((o) => (o === g.key ? null : g.key))}
                  onChange={(ng) => setGroup(i, ng)}
                  onRemove={() => setSt((s) => ({ ...s, groups: s.groups.filter((x) => x.key !== g.key) }))}
                />
              ))}
            </div>
            <div className="panel-section og-add">
              {adding ? (
                <div className="og-pick">
                  {[...new Set(srcs.map((x) => x.kind))].map((kind) => (
                    <div key={kind}>
                      <div className="eyebrow">{kind}</div>
                      {srcs.filter((x) => x.kind === kind).map((x) => (
                        <button key={x.id} className="preset" onClick={() => add(x.id)}>{x.name}</button>
                      ))}
                    </div>
                  ))}
                  <button className="og-remove" onClick={() => setAdding(false)}>{tr("Cancel", "Annuler")}</button>
                </div>
              ) : (
                <button className="btn btn-ghost btn-sm full" onClick={() => setAdding(true)}>
                  {tr("Add satellites", "Ajouter des satellites")}
                </button>
              )}
            </div>
          </motion.aside>
        ) : null}
        {!focus ? (
          <motion.aside key="or" className="panel panel-right" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
            <div className="panel-section">
              <div className="eyebrow">{tr("Training time", "Durée d'entraînement")}</div>
              <div
                className={`og-big num${best ? " og-click" : ""}`}
                role={best ? "button" : undefined}
                tabIndex={best ? 0 : undefined}
                title={best ? tr("Click for the full calculation", "Cliquez pour tout le calcul") : undefined}
                onClick={() => {
                  if (!best) return;
                  const k = best.cluster[0];
                  const gpus = best.cluster.reduce((x, i) => x + comb.results[i].fleet.gpus, 0);
                  setSheet({ title: tr("Training time", "Durée d'entraînement"), ex: explainTraining(groups[k].scenario, comb.results[k], best.days, gpus) });
                }}
              >
                {best ? days(best.days) : "—"}
              </div>
              <p className="og-sub">
                {best
                  ? best.cluster.length > 1
                    ? tr(`${best.cluster.length} groups linked by laser train together (DiLoCo).`, `${best.cluster.length} groupes reliés par laser entraînent ensemble (DiLoCo).`)
                    : tr(`Fastest group alone: ${groups[best.cluster[0]].name}.`, `Groupe le plus rapide seul : ${groups[best.cluster[0]].name}.`)
                  : tr("No group can train this model: it does not fit or its links are too slow.", "Aucun groupe ne peut entraîner ce modèle : il ne tient pas ou les liens sont trop lents.")}
              </p>
            </div>
            <div className="kpis og-kpis">
              <div><b className="num">{fmt(T.nodes, 0)}</b><span>{tr("nodes", "nœuds")}</span></div>
              <div><b className="num">{power(T.power_mw * 1000)}</b><span>{tr("of compute", "de calcul")}</span></div>
              <div><b className="num">{T.capex >= 1e9 ? busd(T.capex / 1e9) : usd(T.capex)}</b><span>{tr("hardware + launch", "matériel + lancement")}</span></div>
              <div><b className="num">{fmt((T.power_mw * 1e6) / Math.max(1, T.capex) * 1000, 1)}</b><span>{tr("W per k$", "W par k$")}</span></div>
            </div>

            <div className="panel-section">
              <div className="eyebrow">{tr("Inside each group", "Dans chaque groupe")}</div>
              {groups.map((g, i) => {
                const r = comb.results[i];
                const range = r.limits.find((l) => l.id === "isl_range");
                const bw = r.limits.find((l) => l.id === "isl_bandwidth");
                return (
                  <div
                    key={g.key}
                    className="og-row og-click"
                    role="button"
                    tabIndex={0}
                    title={tr("Click for the full calculation", "Cliquez pour tout le calcul")}
                    onClick={() =>
                      setSheet(
                        r.fleet.nodes > 1
                          ? { title: `${g.name} · ${tr("gradient exchange", "échange des gradients")}`, ex: explainGradients(g.scenario, r), head: bw ? { value: fmt(bw.value, 2), limit: `${fmt(bw.limit, 2)} Tb/s`, ratio: bw.ratio } : undefined }
                          : { title: `${g.name} · ${tr("training time", "durée d'entraînement")}`, ex: explainTraining(g.scenario, r, r.workload.train_days) },
                      )
                    }
                  >
                    <span className="og-dot sm" style={{ background: g.color }} />
                    <span className="og-row-name">{g.name}</span>
                    <span className="og-row-val num">
                      {r.fleet.nodes < 2 ? (
                        <span className="muted">{tr("single node", "nœud unique")}</span>
                      ) : (
                        <>
                          <span style={{ color: range && range.ratio > 1 ? "var(--bad)" : "var(--ok)" }}>{fmt(r.fleet.neighbour_km, r.fleet.neighbour_km < 10 ? 2 : 0)} / {fmt(groupIsl(g).range_km, 0)} km</span>
                          {bw ? <span style={{ color: bw.ratio > 1 ? "var(--bad)" : "var(--ok)" }}> · {fmt(bw.value, 2)} / {fmt(bw.limit, 2)} Tb/s</span> : null}
                        </>
                      )}
                    </span>
                    <span className="og-row-days num">{days(r.workload.train_days)}</span>
                  </div>
                );
              })}
            </div>

            {cs.length ? (
              <div className="panel-section">
                <div className="eyebrow">{tr("Between groups", "Entre les groupes")}</div>
                {cs.map((c) => (
                  <div key={`${c.a}-${c.b}`} className="og-row">
                    <span className="og-pair">
                      <span className="og-dot sm" style={{ background: groups[c.a].color }} />
                      <span className="og-dot sm" style={{ background: groups[c.b].color }} />
                    </span>
                    <span className="og-row-name">
                      {fmt(c.minKm, c.minKm < 10 ? 1 : 0)}–{fmt(c.maxKm, 0)} km
                      <span className="muted"> · {tr("reach", "portée")} {fmt(c.rangeKm, 0)} km</span>
                    </span>
                    <span className="og-row-days num" style={{ color: c.inRange >= MIN_CONTACT ? "var(--ok)" : c.inRange > 0 ? "var(--warn)" : "var(--bad)" }}>
                      {fmt(c.inRange * 100, 0)} %
                    </span>
                  </div>
                ))}
                <p className="og-foot">
                  {tr(
                    `Share of the time the closest nodes are within laser range. Groups linked at least ${MIN_CONTACT * 100} % of the time can share one training run.`,
                    `Part du temps où les nœuds les plus proches sont à portée laser. Les groupes reliés au moins ${MIN_CONTACT * 100} % du temps peuvent partager un même entraînement.`,
                  )}
                </p>
              </div>
            ) : null}
          </motion.aside>
        ) : null}
      </AnimatePresence>
      <LimitSheet data={sheet} onClose={() => setSheet(null)} />
    </>
  );
}

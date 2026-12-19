import { lazy, type MutableRefObject, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario, scalingWalls } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import ConfigPanel from "../components/ConfigPanel";
import ResultsPanel, { satVerdict } from "../components/ResultsPanel";
import GlobeView from "../components/GlobeView";
import SatelliteView from "../components/SatelliteView";
import OptimiserPage from "../optimiser/OptimiserPage";
import AppHeader, { type Tab } from "../app/AppHeader";
import StationGallery from "../pages/StationGallery";
import { FlightStage } from "../components/OrbitFlight";
import { useIdleAssets } from "../components/preload";
import OrbitPage from "../orbit/OrbitPage";
import { isSavedId, loadCurrent, saveCurrent, saveDesign } from "../app/designs";
import { tr } from "../i18n/tr";
import { presetName } from "../i18n/domain";
import "../pages/station.css";
import { t } from "../i18n";
import "../app/app.css";
import "./lab.css";
import { AssemblyResults, asmVerdict } from "../assembly/AssemblyPanels";
import { assemblyReason, MAX_WINGS, stationFromScenario, stiffnessAtMaxWings } from "../assembly/fromScenario";
import { fmt, power } from "../format";
import { flatten, LaunchBadge } from "../app/launch";
import { useModel } from "../app/model";
import { exportCsv, exportJson, readDesignFile } from "../app/exportDesign";
import CatalogDrift from "../app/CatalogDrift";
import { readShareHash, shareHash, sharePayload } from "../app/share";

const Station3D = lazy(() => import("../assembly/Station3D"));

type View = "satellite" | "globe" | "pareto";
/** Phones show one part of a 3D page at a time: the view, the left panel or the right panel. */
type Step = "view" | "left" | "right";
const TAB_OF: Record<View, Tab> = { satellite: "station", globe: "orbit", pareto: "optimiser" };
const VIEW_OF: Record<Exclude<Tab, "components">, View> = { station: "satellite", orbit: "globe", optimiser: "pareto" };

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    // three.js r163+ needs WebGL 2; WebGL 1 alone would fail at renderer creation.
    return !!c.getContext("webgl2");
  } catch {
    return false;
  }
}

/** Parallel trusses drawn in 3D at most (the rest are identical; the caption gives the count). */
const MAX_DRAWN = 12;

/** Old `?mode=assembly` / `#a=` links: open a design big enough to be assembled. */
function bigStation(): Scenario {
  const sc = structuredClone(presets.find((p) => p.id === "ref_100kw") ?? presets[0]);
  sc.satellite.gpu_count = 1600;
  sc.name = tr("Satellite 4.5 MW", "Satellite 4,5 MW");
  return sc;
}

function fromHash(): Scenario | null {
  return readShareHash(window.location.hash)?.scenario ?? null;
}


/** A catalogue preset, named in the page language (the raw names still say "station"). */
function fromPreset(id: string | null): Scenario {
  const sc = structuredClone(presets.find((p) => p.id === id) ?? presets[0]);
  return { ...sc, name: presetName(sc) };
}

function launcherName(sc: Scenario): string {
  return catalog.launchers.find((l) => l.id === sc.satellite.launcher)?.name ?? "Starship";
}

export default function Lab() {
  const params = new URLSearchParams(window.location.search);
  const embed = params.get("embed") === "1";
  // The design being built is shared by Satellites, Orbit and the Optimiser, and kept between visits.
  const [scenario, setScenario] = useState<Scenario>(
    () => flatten(fromHash() ?? (params.get("mode") === "assembly" || window.location.hash.startsWith("#a=") ? bigStation() : params.get("preset") ? fromPreset(params.get("preset")) : (loadCurrent() ?? fromPreset(null)))),
  );
  useEffect(() => {
    const id = setTimeout(() => saveCurrent(scenario), 400);
    return () => clearTimeout(id);
  }, [scenario]);
  // Undo and redo for the builder: one step per edit, slider drags merged into one.
  const past = useRef<Scenario[]>([]);
  const future = useRef<Scenario[]>([]);
  const lastEdit = useRef(0);
  const [, setHist] = useState(0);
  const cur = useRef(scenario);
  cur.current = scenario;
  const edit = (next: Scenario | ((s: Scenario) => Scenario)) => {
    const was = cur.current;
    const n = typeof next === "function" ? next(was) : next;
    if (n === was || JSON.stringify(n) === JSON.stringify(was)) return;
    const now = Date.now();
    if (now - lastEdit.current > 1000) past.current = [...past.current.slice(-79), was];
    lastEdit.current = now;
    future.current = [];
    cur.current = n;
    setScenario(n);
    setHist((h) => h + 1);
    setSaved(false);
  };
  const jump = (from: MutableRefObject<Scenario[]>, to: MutableRefObject<Scenario[]>) => {
    const target = from.current[from.current.length - 1];
    if (!target) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, cur.current];
    cur.current = target;
    lastEdit.current = 0;
    setScenario(target);
    setHist((h) => h + 1);
  };
  const undo = () => jump(past, future);
  const redo = () => jump(future, past);
  const keys = useRef({ undo, redo });
  keys.current = { undo, redo };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" && (el as HTMLInputElement).type === "text" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); keys.current.undo(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); keys.current.redo(); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importErr, setImportErr] = useState(false);
  // The export menu closes on a click anywhere else.
  useEffect(() => {
    const close = (e: PointerEvent) => document.querySelectorAll("details.bld-more[open]").forEach((d) => { if (!d.contains(e.target as Node)) d.removeAttribute("open"); });
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, []);
  // Fingerprint of the catalogue a shared link or an imported file was computed with (one line if it differs).
  const [drift, setDrift] = useState<string | null>(() => readShareHash(window.location.hash)?.fingerprint ?? null);

  // The model to train is one choice for the whole site (header). A shared link brings its own.
  const [model, setModel] = useModel();
  useEffect(() => {
    const h = fromHash();
    if (h?.workload) setModel(h.workload);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setScenario((s) => (s.workload === model ? s : { ...s, workload: model })), [model]);
  const [view, setView] = useState<View>(() => {
    const v = params.get("view");
    if (v === "globe" || v === "pareto") return v;
    const p = window.location.pathname;
    return p.startsWith("/orbit") ? "globe" : p.startsWith("/optimiser") ? "pareto" : "satellite";
  });
  const [webgl] = useState(hasWebGL);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);
  // Station tab: the gallery until a design is opened (a shared link opens the builder directly).
  const [building, setBuilding] = useState(() => !!fromHash() || !!params.get("preset") || params.get("mode") === "assembly" || window.location.hash.startsWith("#a=") || !window.location.pathname.startsWith("/station"));
  const [saved, setSaved] = useState(false);
  const [asmHover, setAsmHover] = useState<string | null>(null);
  const gallery = view === "satellite" && !building && !embed;
  const [step, setStep] = useState<Step>("view");
  const goStep = (x: Step) => { setStep(x); window.scrollTo({ top: 0 }); };

  const [flight, setFlight] = useState(false);
  useIdleAssets(gallery || view === "pareto" || (view === "globe" && !flight), gallery || view === "pareto");
  const arrived = useCallback(() => setFlight(false), []);
  const [visited, setVisited] = useState(view === "satellite");
  const selectedOrbit = useRef<Scenario | null>(null);
  const animate = webgl && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const enterOrbit = () => {
    setVisited(true);
    setFlight(animate);
    setView("globe");
    goStep("view");
  };
  // The explicit send action keeps the design in browser history.
  useEffect(() => {
    const back = () => {
      const returning = location.pathname === "/station" && view === "globe";
      if (!returning && !(location.pathname === "/orbit" && view === "satellite")) return;
      if (returning) {
        const design = fromHash();
        if (design) setScenario(flatten(design));
        setBuilding(true);
      }
      setVisited(true);
      setStep("view");
      setFlight(animate);
      setView(returning ? "satellite" : "globe");
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [view, animate]);

  // Shareable URL: the whole scenario lives in the hash, the view in the query.
  const writeUrl = useRef<() => void>(() => {});
  writeUrl.current = () => {
    // The Orbit tab keeps its own groups in the URL; the Optimiser needs none.
    if ((view === "globe" && !embed) || view === "pareto") {
      if (view === "pareto") history.replaceState(null, "", `/optimiser${window.location.search}`);
      return;
    }
    const q = new URLSearchParams(window.location.search);
    q.delete("preset");
    q.delete("view");
    q.delete("mode");
    const qs = q.toString();
    const path = view === "globe" ? "/orbit" : "/station";
    const hash = view === "satellite" && !building ? "" : shareHash(scenario);
    history.replaceState(null, "", `${path}${qs ? `?${qs}` : ""}${hash}`);
  };
  useEffect(() => {
    const id = setTimeout(() => writeUrl.current(), 300);
    return () => clearTimeout(id);
  }, [scenario, view, building]);
  // Flush on unmount: switching language remounts the page from the URL.
  useEffect(() => () => writeUrl.current(), []);

  useEffect(() => {
    const name = view === "globe" ? tr("Orbit", "Orbite") : view === "pareto" ? tr("Optimiser", "Optimiseur") : "Satellites";
    document.title = `${name} · Orbital`;
  }, [view]);

  const result = useMemo(() => evaluateScenario(scenario, catalog), [scenario]);
  const deferred = useDeferredValue(scenario);
  const walls = useMemo(() => scalingWalls(deferred, catalog), [deferred]);
  // One builder: once a satellite no longer fits one Starship (mass, volume) or one pair of wings
  // and radiators (stiffness), the same design is assembled in orbit from modules on trusses.
  const stationVisible = view === "satellite" || visited;
  const reason = stationVisible ? assemblyReason(result, scenario.satellite.solar_wings, scenario.satellite.solar) : null;
  const deferredResult = useMemo(() => evaluateScenario(deferred, catalog), [deferred]);
  const built = useMemo(() => (assemblyReason(deferredResult, deferred.satellite.solar_wings, deferred.satellite.solar) ? stationFromScenario(deferred, catalog) : null), [deferred, deferredResult]);
  const assembling = stationVisible && !!reason && !!built;
  // Stable between renders, so hovering the station does not rebuild its 3D tree.
  // Dozens of identical trusses would only slow the 3D down: draw the first MAX_DRAWN, the caption says how many.
  const builtMore = useMemo(() => (built ? built.trusses.slice(1, MAX_DRAWN).map((a, i) => ({ a, r: built.results[i + 1] })) : []), [built]);
  const why = reason
    ? reason.id === "launch_mass" || reason.id === "launch_volume"
      ? tr(`Too big for one launch (${fmt(reason.ratio, 1)}× a ${launcherName(scenario)}): it is assembled in orbit.`, `Trop gros pour un seul lancement (${fmt(reason.ratio, 1)}× un ${launcherName(scenario)}) : il est assemblé en orbite.`)
      : tr(`Too big for its wings, even with ${MAX_WINGS} of them (${fmt(stiffnessAtMaxWings(reason.ratio, Math.min(scenario.satellite.solar_wings, MAX_WINGS), scenario.satellite.solar), 1)}× too soft): it is assembled in orbit.`, `Trop grand pour ses ailes, même avec ${MAX_WINGS} ailes (${fmt(stiffnessAtMaxWings(reason.ratio, Math.min(scenario.satellite.solar_wings, MAX_WINGS), scenario.satellite.solar), 1)}× trop souples) : il est assemblé en orbite.`)
    : null;
  const pw = built?.results[0].modules.find((m) => m.kind === "power");
  const wingsNote = pw && built
    ? tr(` Each power segment opens ${built.wings} solar wings of ${fmt(pw.wing_len_m, 0)} m.`, ` Chaque segment énergie déploie ${built.wings} ailes solaires de ${fmt(pw.wing_len_m, 0)} m.`)
    : "";
  const nT = built?.trusses.length ?? 0;
  const drawn = nT > MAX_DRAWN ? tr(` (${MAX_DRAWN} drawn)`, ` (${MAX_DRAWN} dessinées)`) : "";
  const segs = built && built.powerPerModule > 1
    ? tr(`${built.powerPerModule} power segments and a radiator segment`, `${built.powerPerModule} segments énergie et un segment radiateurs`)
    : tr("its power and radiator segments", "ses segments énergie et radiateurs");
  const cooler = built && built.radiatorK < scenario.satellite.radiator_temp_k - 0.5
    ? tr(` Radiators at ${fmt(built.radiatorK, 0)} K instead of ${fmt(scenario.satellite.radiator_temp_k, 0)} K: the fluid line to them warms by ${fmt(catalog.assembly.fluid_lines.delta_t_k, 0)} K.`,
        ` Radiateurs à ${fmt(built.radiatorK, 0)} K au lieu de ${fmt(scenario.satellite.radiator_temp_k, 0)} K : la ligne de fluide qui y mène s'échauffe de ${fmt(catalog.assembly.fluid_lines.delta_t_k, 0)} K.`)
    : "";
  const how = built
    ? tr(
        `${built.computeModules} compute modules of ${built.gpusPerModule} GPUs, each with ${segs}, on ${nT === 1 ? "one truss" : `${nT} parallel trusses${drawn}`}.`,
        `${built.computeModules} modules de calcul de ${built.gpusPerModule} GPU, chacun avec ${segs}, sur ${nT === 1 ? "une poutre" : `${nT} poutres parallèles${drawn}`}.`,
      ) + wingsNote + cooler
    : null;

  const builderTop = (
    <div className="bld-top">
      <div className="bld-row">
        <button className="bld-back" onClick={() => { setBuilding(false); window.scrollTo({ top: 0 }); }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
          {tr("All designs", "Tous les designs")}
        </button>
        <LaunchBadge k={assembling ? { assembled: true, launches: built.merged.launch.launches } : { assembled: false, launches: 1 }} />
      </div>
      <input
          className="bld-name"
          value={scenario.name ?? ""}
          placeholder={tr("Untitled design", "Design sans nom")}
          onChange={(e) => { setScenario({ ...scenario, name: e.target.value }); setSaved(false); }}
          aria-label={tr("Design name", "Nom du design")}
        />
      <div className="bld-tools">
        <button className="icon-btn sm" onClick={undo} disabled={!past.current.length} title={tr("Undo (Ctrl+Z)", "Annuler (Ctrl+Z)")} aria-label={tr("Undo", "Annuler")}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></svg>
        </button>
        <button className="icon-btn sm" onClick={redo} disabled={!future.current.length} title={tr("Redo (Ctrl+Shift+Z)", "Rétablir (Ctrl+Maj+Z)")} aria-label={tr("Redo", "Rétablir")}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 000 12h3" /></svg>
        </button>
        <span className="bld-tools-sep" />
        <details className="bld-more">
          <summary className="icon-btn sm" title={tr("Export or import", "Exporter ou importer")} aria-label={tr("Export or import", "Exporter ou importer")}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
          </summary>
          <div className="bld-menu" onClick={(e) => (e.currentTarget.parentElement as HTMLDetailsElement).removeAttribute("open")}>
            <button onClick={() => exportJson(scenario)}>{tr("Download as JSON", "Télécharger en JSON")}</button>
            <button onClick={() => exportCsv(scenario, result)}>{tr("Download figures as CSV", "Télécharger les chiffres en CSV")}</button>
            <button onClick={() => fileRef.current?.click()}>{tr("Import a JSON design", "Importer un design JSON")}</button>
          </div>
        </details>
        <button
          className="btn btn-ghost btn-sm bld-save"
          onClick={() => {
            const d = saveDesign({ id: isSavedId(scenario.id) ? scenario.id : undefined, name: scenario.name?.trim() || tr("Untitled design", "Design sans nom"), scenario });
            setScenario(d.scenario);
            setSaved(true);
          }}
        >
          {saved ? tr("Saved", "Enregistré") : tr("Save", "Enregistrer")}
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            const file = await readDesignFile(f);
            const sc = file.scenario;
            edit(flatten(sc));
            if (sc.workload) setModel(sc.workload);
            setDrift(file.stamp?.catalog.fingerprint ?? null);
            setImportErr(false);
          } catch {
            setImportErr(true);
          }
        }} />
      </div>
      {importErr ? <p className="bld-err">{tr("That file is not a design exported from this site.", "Ce fichier n'est pas un design exporté depuis ce site.")}</p> : null}
      <CatalogDrift fingerprint={drift} className="muted bld-drift" />
      <a className="btn btn-primary btn-sm bld-test" href={`/orbit#add=${sharePayload(scenario)}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          if (flight) return;
          writeUrl.current();
          history.pushState(null, "", e.currentTarget.href);
          enterOrbit();
        }}>
        {tr("Send to orbit", "Envoyer en orbite")}
        <span className="arrow" aria-hidden>→</span>
      </a>
    </div>
  );

  const stage = !webgl ? (
    <div className="nogl">
      <div>
        <b>{t.lab.noglTitle}</b>
        {t.lab.noglBody}
      </div>
    </div>
  ) : assembling ? (
    <Suspense fallback={null}>
      <Station3D
        scenario={deferred} flight={flight || view === "globe"}
        a={built.trusses[0]}
        r={built.results[0]}
        more={builtMore}
        pitch={built.pitch_m}
        hover={asmHover}
        onHover={setAsmHover}
        fill
        caption={<><b>{tr("Assembled in orbit", "Assemblé en orbite")}</b> · {how}{why ? <div className="muted">{why}</div> : null}</>}
      />
    </Suspense>
  ) : view === "globe" && embed ? (
    <GlobeView scenario={scenario} result={result} variant={embed ? "bare" : "full"} />
  ) : (
    <SatelliteView flight={flight || view === "globe"} scenario={scenario} result={result} highlight={highlight} onHover={setHighlight} bare={embed} />
  );

  const orbitPage = view === "globe" && !embed ? (
    <OrbitPage seed={scenario} webgl={webgl} focus={focus || flight} selected={selectedOrbit} onFocusView={() => goStep("view")} />
  ) : null;
  const scene = webgl && !(embed && view === "globe") ? (
    <FlightStage globe={view === "globe"} switching={flight} onArrive={arrived}
      altitude={scenario.satellite.altitude_km} period={result.sat.orbit.period_min} orbitPage={orbitPage}>
      {stationVisible ? stage : null}
    </FlightStage>
  ) : <><div className="lab-stage">{stage}</div>{orbitPage}</>;
  if (embed) return <div className="lab-embed">{scene}</div>;

  const sum = view === "satellite" ? (assembling ? asmVerdict(built.merged) : satVerdict(result)) : null;
  const steps: [Step, string][] = view === "globe"
    ? [["view", tr("Globe", "Globe")], ["left", tr("Fleet", "Flotte")], ["right", tr("Results", "Résultats")]]
    : [["view", "3D"], ["left", tr("Design", "Réglages")], ["right", tr("Results", "Résultats")]];
  // Phones only (hidden by CSS on wider screens): which part of the page is on screen, and the verdict at a glance.
  const phone = view !== "pareto" && !gallery ? (
    <>
      <div className="m-steps" role="tablist" aria-label={tr("Part of the page", "Partie de la page")}>
        {steps.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={step === k} className={step === k ? "on" : ""} onClick={() => goStep(k)}>{l}</button>
        ))}
      </div>
      {sum && step !== "right" ? (
        <button className={`m-sum ${sum.status}`} onClick={() => goStep("right")}>
          <span className="dot" />
          <span className="m-sum-txt">
            <b>{sum.label}</b>
            <span className="num">{power(assembling ? built.merged.power.compute_kw : result.node.type === "station" ? result.node.power_kw : result.sat.power.compute_kw)} · {assembling ? tr(`${built.merged.launch.launches} launches`, `${built.merged.launch.launches} lancements`) : `${fmt(result.sat.mass_kg.total / 1000, 1)} t`}</span>
          </span>
          <span className="m-sum-go">{tr("Results", "Résultats")}<span aria-hidden> ›</span></span>
        </button>
      ) : null}
    </>
  ) : null;

  return (
    <div className={`lab ${flight ? "in-flight" : ""} ${view === "pareto" || gallery ? "is-pareto" : ""} ${focus ? "is-focus" : ""} ${embed ? "is-embed" : ""} ${sum && step !== "right" ? "has-sum" : ""}`} data-step={step}>
      <AppHeader
        tab={TAB_OF[view]}
        solid={view === "pareto" || gallery}
        onTab={(tab) => {
          if (tab === "components") return false;
          if (flight) return true;
          if (tab === "orbit" && view === "satellite" && building) {
            enterOrbit();
            return true;
          }
          if (tab === "station" && view === "globe") {
            if (!visited && selectedOrbit.current) setScenario(flatten(selectedOrbit.current));
            setBuilding(true);
            setVisited(true);
            setFlight(animate);
          } else if (tab === "station") setBuilding(false);
          setView(VIEW_OF[tab]);
          setStep("view");
          window.scrollTo({ top: 0 });
          return true;
        }}
        right={
          view !== "pareto" && !gallery ? (
            <button className="icon-btn focus-btn" onClick={() => setFocus((f) => !f)} title={focus ? t.lab.showPanels : t.lab.hidePanels} aria-label={focus ? t.lab.showPanels : t.lab.hidePanels}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
                {focus ? <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /> : <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />}
              </svg>
            </button>
          ) : null
        }
      />
      {phone}

      {gallery ? (
        <main className="lab-pareto">
          <StationGallery
            onOpen={(d) => {
              setScenario(flatten({ ...d.scenario, name: d.name, id: d.savedId ?? d.scenario.id }));
              setBuilding(true);
              setSaved(false);
              setStep("view");
              window.scrollTo({ top: 0 });
            }}
          />
        </main>
      ) : view === "pareto" ? (
        <main className="lab-pareto">
          <OptimiserPage
            design={scenario}
            onLoad={(sc) => {
              setScenario(flatten(sc));
              setView("satellite");
              setBuilding(true);
              setStep("view");
              window.scrollTo({ top: 0 });
            }}
          />
        </main>
      ) : (
        <>
          {scene}
          <AnimatePresence initial={false}>
            {view === "satellite" && !focus && !flight ? (
              <motion.aside
                key="left"
                className="panel panel-left"
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              >
                <ConfigPanel
                  scenario={scenario}
                  segmentWings={assembling ? { wings: built.wings, needed: built.wingsNeeded } : undefined}
                  onChange={(s) => edit(s)}
                  result={result}
                  top={view === "satellite" ? builderTop : undefined}
                />
              </motion.aside>
            ) : null}
            {view === "satellite" && !focus && !flight ? (
              <motion.aside
                key="right"
                className="panel panel-right"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              >
                {assembling ? <AssemblyResults r={built.merged} a={built.trusses[0]} hover={asmHover} onHover={setAsmHover} /> : <ResultsPanel scenario={scenario} result={result} walls={walls} highlight={highlight} onHighlight={setHighlight} onOpenDesign={(sc) => edit(() => flatten(sc))} />}
              </motion.aside>
            ) : null}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

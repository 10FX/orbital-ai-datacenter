import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario, scalingWalls } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import ConfigPanel from "../components/ConfigPanel";
import ResultsPanel from "../components/ResultsPanel";
import GlobeView from "../components/GlobeView";
import SatelliteView from "../components/SatelliteView";
import OptimiserPage from "../optimiser/OptimiserPage";
import AppHeader, { type Tab } from "../app/AppHeader";
import StationGallery from "../pages/StationGallery";
import OrbitPage from "../orbit/OrbitPage";
import { isSavedId, loadCurrent, saveCurrent, saveDesign } from "../app/designs";
import { tr } from "../i18n/tr";
import { presetName } from "../i18n/domain";
import "../pages/station.css";
import { t } from "../i18n";
import "../app/app.css";
import "./lab.css";
import { AssemblyResults } from "../assembly/AssemblyPanels";
import { assemblyReason, MAX_WINGS, stationFromScenario } from "../assembly/fromScenario";
import { fmt } from "../format";
import { flatten, LaunchBadge } from "../app/launch";
import { useModel } from "../app/model";

const Station3D = lazy(() => import("../assembly/Station3D"));

type View = "satellite" | "globe" | "pareto";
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

/** Old `?mode=assembly` / `#a=` links: open a design big enough to be assembled. */
function bigStation(): Scenario {
  const sc = structuredClone(presets.find((p) => p.id === "ref_100kw") ?? presets[0]);
  sc.satellite.gpu_count = 1600;
  sc.name = tr("Satellite 4.5 MW", "Satellite 4,5 MW");
  return sc;
}

function fromHash(): Scenario | null {
  try {
    const h = window.location.hash.slice(1);
    if (!h.startsWith("s=")) return null;
    return JSON.parse(decodeURIComponent(atob(h.slice(2)))) as Scenario;
  } catch {
    return null;
  }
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

  // Shareable URL: the whole scenario lives in the hash, the view in the query.
  const writeUrl = useRef<() => void>(() => {});
  writeUrl.current = () => {
    // The Orbit tab keeps its own groups in the URL; the Optimiser needs none.
    if ((view === "globe" && !embed) || view === "pareto") {
      if (view === "pareto") history.replaceState(null, "", `/optimiser${window.location.search}`);
      return;
    }
    const enc = btoa(encodeURIComponent(JSON.stringify(scenario)));
    const q = new URLSearchParams(window.location.search);
    q.delete("preset");
    q.delete("view");
    q.delete("mode");
    const qs = q.toString();
    const path = view === "globe" ? "/orbit" : "/station";
    const hash = view === "satellite" && !building ? "" : `#s=${enc}`;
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
  const reason = view === "satellite" ? assemblyReason(result, scenario.satellite.solar_wings) : null;
  const deferredResult = useMemo(() => evaluateScenario(deferred, catalog), [deferred]);
  const built = useMemo(() => (assemblyReason(deferredResult, deferred.satellite.solar_wings) ? stationFromScenario(deferred, catalog) : null), [deferred, deferredResult]);
  const assembling = view === "satellite" && !!reason && !!built;
  // Stable between renders, so hovering the station does not rebuild its 3D tree.
  const builtMore = useMemo(() => (built ? built.trusses.slice(1).map((a, i) => ({ a, r: built.results[i + 1] })) : []), [built]);
  const why = reason
    ? reason.id === "launch_mass" || reason.id === "launch_volume"
      ? tr(`Too big for one launch (${fmt(reason.ratio, 1)}× a ${launcherName(scenario)}): it is assembled in orbit.`, `Trop gros pour un seul lancement (${fmt(reason.ratio, 1)}× un ${launcherName(scenario)}) : il est assemblé en orbite.`)
      : tr(`Too big for its wings, even with ${MAX_WINGS} of them (${fmt((reason.ratio * scenario.satellite.solar_wings) / Math.max(scenario.satellite.solar_wings, MAX_WINGS), 1)}× too soft): it is assembled in orbit.`, `Trop grand pour ses ailes, même avec ${MAX_WINGS} ailes (${fmt((reason.ratio * scenario.satellite.solar_wings) / Math.max(scenario.satellite.solar_wings, MAX_WINGS), 1)}× trop souples) : il est assemblé en orbite.`)
    : null;
  const pw = built?.results[0].modules.find((m) => m.kind === "power");
  const wingsNote = pw && built
    ? tr(` Each power segment opens ${built.wings} solar wings of ${fmt(pw.wing_len_m, 0)} m.`, ` Chaque segment énergie déploie ${built.wings} ailes solaires de ${fmt(pw.wing_len_m, 0)} m.`)
    : "";
  const how = built
    ? tr(
        `${built.computeModules} compute modules of ${built.gpusPerModule} GPUs, each with its power and radiator segments, on ${built.trusses.length === 1 ? "one truss" : `${built.trusses.length} parallel trusses`}.`,
        `${built.computeModules} modules de calcul de ${built.gpusPerModule} GPU, chacun avec ses segments énergie et radiateurs, sur ${built.trusses.length === 1 ? "une poutre" : `${built.trusses.length} poutres parallèles`}.`,
      ) + wingsNote
    : null;

  const builderTop = (
    <div className="bld-top">
      <button className="bld-back" onClick={() => { setBuilding(false); window.scrollTo({ top: 0 }); }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
        {tr("All designs", "Tous les designs")}
      </button>
      <input
          className="bld-name"
          value={scenario.name ?? ""}
          placeholder={tr("Untitled design", "Design sans nom")}
          onChange={(e) => { setScenario({ ...scenario, name: e.target.value }); setSaved(false); }}
          aria-label={tr("Design name", "Nom du design")}
        />
      <div className="bld-row">
        <LaunchBadge k={assembling ? { assembled: true, launches: built.merged.launch.launches } : { assembled: false, launches: 1 }} />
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
      </div>
      <a className="btn btn-primary btn-sm bld-test" href={`/orbit#add=${btoa(encodeURIComponent(JSON.stringify(scenario)))}`}>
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
        a={built.trusses[0]}
        r={built.results[0]}
        more={builtMore}
        pitch={built.pitch_m}
        hover={asmHover}
        onHover={setAsmHover}
        fill
        caption={<><b>{tr("Assembled in orbit", "Assemblé en orbite")}</b> · {how}</>}
      />
    </Suspense>
  ) : view === "globe" ? (
    <GlobeView scenario={scenario} result={result} variant={embed ? "bare" : "full"} />
  ) : (
    <SatelliteView scenario={scenario} result={result} highlight={highlight} onHover={setHighlight} bare={embed} />
  );

  if (embed) return <div className="lab-embed">{stage}</div>;

  return (
    <div className={`lab ${view === "pareto" || gallery ? "is-pareto" : ""} ${focus ? "is-focus" : ""}`}>
      <AppHeader
        tab={TAB_OF[view]}
        solid={view === "pareto" || gallery}
        onTab={(tab) => {
          if (tab === "components") return false;
          // The Station tab always lands on the gallery.
          if (tab === "station") setBuilding(false);
          setView(VIEW_OF[tab]);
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

      {gallery ? (
        <main className="lab-pareto">
          <StationGallery
            onOpen={(d) => {
              setScenario(flatten({ ...d.scenario, name: d.name, id: d.savedId ?? d.scenario.id }));
              setBuilding(true);
              setSaved(false);
              window.scrollTo({ top: 0 });
            }}
          />
        </main>
      ) : view === "globe" && !embed ? (
        <OrbitPage seed={scenario} webgl={webgl} focus={focus} />
      ) : view === "pareto" ? (
        <main className="lab-pareto">
          <OptimiserPage
            design={scenario}
            onLoad={(sc) => {
              setScenario(flatten(sc));
              setView("satellite");
              setBuilding(true);
              window.scrollTo({ top: 0 });
            }}
          />
        </main>
      ) : (
        <>
          <div className="lab-stage">{stage}</div>
          <AnimatePresence initial={false}>
            {!focus ? (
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
                  onChange={(s) => {
                    setScenario(s);
                    setSaved(false);
                  }}
                  result={result}
                  top={view === "satellite" ? builderTop : undefined}
                />
              </motion.aside>
            ) : null}
            {!focus ? (
              <motion.aside
                key="right"
                className="panel panel-right"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              >
                {assembling ? <AssemblyResults r={built.merged} a={built.trusses[0]} hover={asmHover} onHover={setAsmHover} note={<><b>{why}</b> {how}</>} /> : <ResultsPanel scenario={scenario} result={result} walls={walls} highlight={highlight} onHighlight={setHighlight} />}
              </motion.aside>
            ) : null}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

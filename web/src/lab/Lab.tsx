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
import { isSavedId, saveDesign } from "../app/designs";
import { tr } from "../i18n/tr";
import "../pages/station.css";
import { t } from "../i18n";
import "../app/app.css";
import "./lab.css";
import Seg from "../ui/Seg";
import { evaluateAssembly, type Assembly } from "../assembly/model";
import { ASSEMBLY_PRESETS } from "../assembly/presets";
import { AssemblyConfig, AssemblyResults, assemblyFromHash } from "../assembly/AssemblyPanels";

const Station3D = lazy(() => import("../assembly/Station3D"));
type Mode = "satellite" | "assembly";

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

function fromHash(): Scenario | null {
  try {
    const h = window.location.hash.slice(1);
    if (!h.startsWith("s=")) return null;
    return JSON.parse(decodeURIComponent(atob(h.slice(2)))) as Scenario;
  } catch {
    return null;
  }
}


export default function Lab() {
  const params = new URLSearchParams(window.location.search);
  const embed = params.get("embed") === "1";
  const [scenario, setScenario] = useState<Scenario>(
    () => fromHash() ?? structuredClone(presets.find((p) => p.id === params.get("preset")) ?? presets[0]),
  );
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
  // Station builder: one satellite (or a sheet of identical cells), or a station assembled from modules on a truss.
  const [mode, setMode] = useState<Mode>(() => (params.get("mode") === "assembly" || window.location.hash.startsWith("#a=") ? "assembly" : "satellite"));
  const [asm, setAsm] = useState<Assembly>(() => assemblyFromHash() ?? ASSEMBLY_PRESETS[0].make());
  const [asmPreset, setAsmPreset] = useState(() => (assemblyFromHash() ? "custom" : ASSEMBLY_PRESETS[0].id));
  const [asmHover, setAsmHover] = useState<string | null>(null);
  const asmResult = useMemo(() => evaluateAssembly(asm, catalog), [asm]);
  const assembling = view === "satellite" && mode === "assembly";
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
    if (view === "satellite" && building && mode === "assembly") {
      q.set("mode", "assembly");
      history.replaceState(null, "", `/station?${q.toString()}#a=${btoa(encodeURIComponent(JSON.stringify(asm)))}`);
      return;
    }
    const qs = q.toString();
    const path = view === "globe" ? "/orbit" : "/station";
    const hash = view === "satellite" && !building ? "" : `#s=${enc}`;
    history.replaceState(null, "", `${path}${qs ? `?${qs}` : ""}${hash}`);
  };
  useEffect(() => {
    const id = setTimeout(() => writeUrl.current(), 300);
    return () => clearTimeout(id);
  }, [scenario, view, building, mode, asm]);
  // Flush on unmount: switching language remounts the page from the URL.
  useEffect(() => () => writeUrl.current(), []);

  useEffect(() => {
    const name = view === "globe" ? tr("Orbit", "Orbite") : view === "pareto" ? tr("Optimiser", "Optimiseur") : mode === "assembly" && building ? tr("Assemble a station", "Assembler une station") : "Station";
    document.title = `${name} · Orbital`;
  }, [view, mode, building]);

  const result = useMemo(() => evaluateScenario(scenario, catalog), [scenario]);
  const deferred = useDeferredValue(scenario);
  const walls = useMemo(() => scalingWalls(deferred, catalog), [deferred]);

  const builderTop = (
    <div className="bld-top">
      <button className="bld-back" onClick={() => { setBuilding(false); window.scrollTo({ top: 0 }); }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
        {tr("All designs", "Tous les designs")}
      </button>
      <Seg
        value={mode}
        onChange={(v) => setMode(v)}
        options={[{ id: "satellite", label: tr("Satellite or cells", "Satellite ou cellules") }, { id: "assembly", label: tr("Assembled station", "Station assemblée") }]}
      />
      {mode === "assembly" ? null : <>
      <div className="bld-row">
        <input
          className="bld-name"
          value={scenario.name ?? ""}
          placeholder={tr("Untitled design", "Design sans nom")}
          onChange={(e) => { setScenario({ ...scenario, name: e.target.value }); setSaved(false); }}
          aria-label={tr("Design name", "Nom du design")}
        />
        <button
          className="btn btn-ghost btn-sm bld-save"
          onClick={() => {
            const d = saveDesign({ id: isSavedId(scenario.id) ? scenario.id : undefined, name: scenario.name?.trim() || tr("Untitled design", "Design sans nom"), scenario });
            setScenario(d.scenario);
            setSaved(true);
          }}
        >
          {saved ? tr("Saved", "Enregistré") : isSavedId(scenario.id) ? tr("Save", "Enregistrer") : tr("Save to my designs", "Ajouter à mes designs")}
        </button>
      </div>
      <a className="btn btn-primary btn-sm bld-test" href={`/mission#s=${btoa(encodeURIComponent(JSON.stringify(scenario)))}`}>
        {tr("Test in orbit", "Tester en orbite")}
        <span className="arrow" aria-hidden>→</span>
      </a>
      </>}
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
      <Station3D a={asm} r={asmResult} hover={asmHover} onHover={setAsmHover} fill />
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
            onAssemble={(id) => {
              setAsm(ASSEMBLY_PRESETS.find((p) => p.id === id)!.make());
              setAsmPreset(id);
              setMode("assembly");
              setBuilding(true);
              window.scrollTo({ top: 0 });
            }}
            onOpen={(d) => {
              setScenario({ ...d.scenario, name: d.name, id: d.savedId ?? d.scenario.id });
              setMode("satellite");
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
            onLoad={(sc) => {
              setScenario(sc);
              setMode("satellite");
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
                {assembling ? (
                  <AssemblyConfig
                    a={asm}
                    r={asmResult}
                    presetId={asmPreset}
                    onChange={(x) => { setAsm(x); setAsmPreset("custom"); }}
                    onPreset={(id) => { setAsm(ASSEMBLY_PRESETS.find((p) => p.id === id)!.make()); setAsmPreset(id); }}
                    hover={asmHover}
                    onHover={setAsmHover}
                    top={builderTop}
                  />
                ) : <ConfigPanel
                  scenario={scenario}
                  onChange={(s) => {
                    setScenario(s);
                    setSaved(false);
                  }}
                  result={result}
                  top={view === "satellite" ? builderTop : undefined}
                />}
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
                {assembling ? <AssemblyResults r={asmResult} /> : <ResultsPanel scenario={scenario} result={result} walls={walls} highlight={highlight} onHighlight={setHighlight} />}
              </motion.aside>
            ) : null}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

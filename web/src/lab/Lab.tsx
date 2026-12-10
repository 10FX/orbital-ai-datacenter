import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario, scalingWalls } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import ConfigPanel from "../components/ConfigPanel";
import ResultsPanel from "../components/ResultsPanel";
import GlobeView from "../components/GlobeView";
import SatelliteView from "../components/SatelliteView";
import ParetoView from "../components/ParetoView";
import Logo from "../ui/Logo";
import Seg from "../ui/Seg";
import { LangSwitch, t } from "../i18n";
import "./lab.css";

type View = "satellite" | "globe" | "pareto";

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

const GitHubIcon = () => (
  <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

export default function Lab() {
  const params = new URLSearchParams(window.location.search);
  const embed = params.get("embed") === "1";
  const [scenario, setScenario] = useState<Scenario>(
    () => fromHash() ?? structuredClone(presets.find((p) => p.id === params.get("preset")) ?? presets[0]),
  );
  const [view, setView] = useState<View>(() => {
    const v = params.get("view");
    return v === "globe" || v === "pareto" ? v : "satellite";
  });
  const [webgl] = useState(hasWebGL);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);

  // Shareable URL: the whole scenario lives in the hash, the view in the query.
  const writeUrl = useRef<() => void>(() => {});
  writeUrl.current = () => {
    const enc = btoa(encodeURIComponent(JSON.stringify(scenario)));
    const q = new URLSearchParams(window.location.search);
    q.delete("preset");
    if (view === "satellite") q.delete("view");
    else q.set("view", view);
    const qs = q.toString();
    history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}#s=${enc}`);
  };
  useEffect(() => {
    const id = setTimeout(() => writeUrl.current(), 300);
    return () => clearTimeout(id);
  }, [scenario, view]);
  // Flush on unmount: switching language remounts the page from the URL.
  useEffect(() => () => writeUrl.current(), []);

  useEffect(() => {
    document.title = t.meta.labTitle;
  }, []);

  const result = useMemo(() => evaluateScenario(scenario, catalog), [scenario]);
  const deferred = useDeferredValue(scenario);
  const walls = useMemo(() => scalingWalls(deferred, catalog), [deferred]);
  const station = scenario.node.type === "station";

  const stage = !webgl ? (
    <div className="nogl">
      <div>
        <b>{t.lab.noglTitle}</b>
        {t.lab.noglBody}
      </div>
    </div>
  ) : view === "globe" ? (
    <GlobeView scenario={scenario} result={result} variant={embed ? "bare" : "full"} />
  ) : (
    <SatelliteView scenario={scenario} result={result} highlight={highlight} onHover={setHighlight} bare={embed} />
  );

  if (embed) return <div className="lab-embed">{stage}</div>;

  return (
    <div className={`lab ${view === "pareto" ? "is-pareto" : ""} ${focus ? "is-focus" : ""}`}>
      <header className="lab-top">
        <a href="/" className="lab-home" aria-label={t.lab.back}>
          <Logo />
        </a>
        <Seg<View>
          value={view}
          onChange={setView}
          options={[
            { id: "satellite", label: station ? t.lab.tabStation : t.lab.tabSatellite },
            { id: "globe", label: t.lab.tabOrbit },
            { id: "pareto", label: t.lab.tabOptimiser },
          ]}
        />
        <div className="lab-top-right">
          <LangSwitch />
          {view !== "pareto" ? (
            <button className="icon-btn focus-btn" onClick={() => setFocus((f) => !f)} title={focus ? t.lab.showPanels : t.lab.hidePanels} aria-label={focus ? t.lab.showPanels : t.lab.hidePanels}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
                {focus ? <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /> : <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />}
              </svg>
            </button>
          ) : null}
          <a className="icon-btn" href="https://github.com/10FX/orbital-ai-datacenter" target="_blank" rel="noreferrer" aria-label={t.common.sourceOnGithub}>
            <GitHubIcon />
          </a>
        </div>
      </header>

      {view === "pareto" ? (
        <main className="lab-pareto">
          <ParetoView
            onLoad={(sc) => {
              setScenario(sc);
              setView("satellite");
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
                <ConfigPanel scenario={scenario} onChange={setScenario} />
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
                <ResultsPanel scenario={scenario} result={result} walls={walls} highlight={highlight} onHighlight={setHighlight} />
              </motion.aside>
            ) : null}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

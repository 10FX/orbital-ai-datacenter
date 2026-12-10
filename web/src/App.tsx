import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { catalog, presets } from "./engine/catalog";
import { evaluateScenario, scalingWalls } from "./engine/scenario";
import type { Scenario } from "./engine/types";
import ConfigPanel from "./components/ConfigPanel";
import ResultsPanel from "./components/ResultsPanel";
import GlobeView from "./components/GlobeView";
import SatelliteView from "./components/SatelliteView";
import ParetoView from "./components/ParetoView";

type View = "globe" | "satellite" | "pareto";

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

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const [scenario, setScenario] = useState<Scenario>(
    () => fromHash() ?? structuredClone(presets.find((p) => p.id === params.get("preset")) ?? presets[0]),
  );
  const [view, setView] = useState<View>(() => {
    const v = params.get("view");
    return v === "globe" || v === "pareto" ? v : "satellite";
  });
  const [webgl] = useState(hasWebGL);
  const [highlight, setHighlight] = useState<string | null>(null);

  // Shareable URL: the whole scenario lives in the hash.
  useEffect(() => {
    const t = setTimeout(() => {
      const enc = btoa(encodeURIComponent(JSON.stringify(scenario)));
      history.replaceState(null, "", `#s=${enc}`);
    }, 300);
    return () => clearTimeout(t);
  }, [scenario]);

  const result = useMemo(() => evaluateScenario(scenario, catalog), [scenario]);
  const deferred = useDeferredValue(scenario);
  const walls = useMemo(() => scalingWalls(deferred, catalog), [deferred]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          Orbital <span>AI Datacenter</span> Simulator
        </div>
        <div className="tabs">
          <button className={view === "satellite" ? "on" : ""} onClick={() => setView("satellite")}>
            {scenario.node.type === "station" ? "Station 3D" : "Satellite 3D"}
          </button>
          <button className={view === "globe" ? "on" : ""} onClick={() => setView("globe")}>
            Constellation on globe
          </button>
          <button className={view === "pareto" ? "on" : ""} onClick={() => setView("pareto")}>
            Optimiser
          </button>
        </div>
        <div className="spacer" />
        <span className="muted scenario-name">
          {scenario.name ?? "Custom design"} · catalogue {catalog.version}
        </span>
        <a href="https://github.com/10FX/orbital-ai-datacenter" target="_blank" rel="noreferrer">
          GitHub
        </a>
      </header>

      <aside className="side">
        <ConfigPanel scenario={scenario} onChange={setScenario} />
      </aside>

      <main className={`stage ${view === "pareto" ? "scroll" : ""}`}>
        {view === "pareto" ? (
          <ParetoView
            onLoad={(sc) => {
              setScenario(sc);
              setView("satellite");
            }}
          />
        ) : !webgl ? (
          <div className="nogl">
            <div>
              <b>3D view unavailable</b>
              This browser has WebGL turned off, so the 3D satellite and globe cannot be drawn.
              <br />
              All the numbers on the sides still work. Try a recent Chrome, Edge, Firefox or Safari with hardware acceleration on.
            </div>
          </div>
        ) : view === "globe" ? (
          <GlobeView scenario={scenario} result={result} />
        ) : (
          <SatelliteView scenario={scenario} result={result} highlight={highlight} onHover={setHighlight} />
        )}
      </main>

      <aside className="side right">
        <ResultsPanel scenario={scenario} result={result} walls={walls} highlight={highlight} onHighlight={setHighlight} />
      </aside>
    </div>
  );
}

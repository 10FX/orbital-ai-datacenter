import { motion } from "motion/react";
import Logo from "../ui/Logo";
import { LangSwitch } from "../i18n";
import { tr } from "../i18n/tr";
import { catalog } from "../engine/catalog";
import { itemName } from "../i18n/domain";
import { useModel } from "./model";
import AssumptionsButton from "./AssumptionsSheet";

export type Tab = "components" | "station" | "orbit" | "optimiser";

export const TAB_PATH: Record<Tab, string> = {
  components: "/components",
  station: "/station",
  orbit: "/orbit",
  optimiser: "/optimiser",
};

export function tabLabel(tab: Tab): string {
  switch (tab) {
    case "components": return tr("Components", "Composants");
    case "station": return tr("Satellites", "Satellites");
    case "orbit": return tr("Orbit", "Orbite");
    case "optimiser": return tr("Optimiser", "Optimiseur");
  }
}

const GitHubIcon = () => (
  <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

/** The model every page trains: one choice, kept across tabs and visits. */
function ModelPicker() {
  const [model, setModel] = useModel();
  const name = itemName(catalog.models.find((m) => m.id === model) ?? catalog.models[0]);
  return (
    <label className="model-pick" title={tr("Model to train, on every page", "Modèle à entraîner, sur toutes les pages")}>
      <span className="mp-k">{tr("Train", "Entraîner")}</span>
      <span className="mp-v">{name}</span>
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      <select value={model} onChange={(e) => setModel(e.target.value)} aria-label={tr("Model to train", "Modèle à entraîner")}>
        {catalog.models.map((m) => (
          <option key={m.id} value={m.id}>{itemName(m)}</option>
        ))}
      </select>
    </label>
  );
}

/** The four-tab header shared by every app page. */
export default function AppHeader({ tab, solid = true, right, onTab }: {
  /** Current tab, or null on a page outside the four tabs (Validation). */
  tab: Tab | null; solid?: boolean; right?: React.ReactNode;
  /** Handle a tab change in place (return true) instead of loading the page. */
  onTab?: (tab: Tab) => boolean;
}) {
  const tabs: Tab[] = ["components", "station", "orbit", "optimiser"];
  return (
    <header className={`app-top ${solid ? "solid" : ""}`}>
      <a href="/" className="app-home" aria-label="Orbital">
        <Logo />
      </a>
      <nav className="app-tabs" aria-label={tr("Sections", "Sections")}>
        {tabs.map((x) => (
          <a
            key={x}
            href={TAB_PATH[x]}
            className={x === tab ? "on" : ""}
            aria-current={x === tab ? "page" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              if (onTab?.(x)) e.preventDefault();
            }}
          >
            {x === tab ? <motion.span layoutId="app-tab-pill" className="pill" transition={{ type: "spring", stiffness: 500, damping: 40 }} /> : null}
            <span className="lbl">{tabLabel(x)}</span>
          </a>
        ))}
      </nav>
      <div className="app-top-right">
        {tab ? <ModelPicker /> : null}
        {tab ? <AssumptionsButton /> : null}
        {right}
        <a href="/validation" className={`app-link ${tab === null ? "on" : ""}`} aria-current={tab === null ? "page" : undefined}>
          {tr("Validation", "Validation")}
        </a>
        <LangSwitch />
        <a className="icon-btn app-gh" href="https://github.com/10FX/orbital-ai-datacenter" target="_blank" rel="noreferrer" aria-label="GitHub">
          <GitHubIcon />
        </a>
      </div>
    </header>
  );
}

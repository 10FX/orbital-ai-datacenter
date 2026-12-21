import Logo from "../ui/Logo";
import MorphMenu from "../ui/MorphMenu";
import Slide, { useCarried } from "../ui/Slide";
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
    case "optimiser": return tr("Rankings", "Classements");
  }
}

const GitHubIcon = () => (
  <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

/** Phone tab bar icons: one simple line drawing per tab. */
const TAB_ICON: Record<Tab, React.ReactNode> = {
  components: <><rect x="7" y="7" width="10" height="10" rx="2" /><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" /></>,
  station: <><rect x="9" y="9" width="6" height="6" rx="1" /><rect x="2" y="10" width="5" height="4" rx="0.6" /><rect x="17" y="10" width="5" height="4" rx="0.6" /><path d="M7 12h2M15 12h2M12 9V6" /></>,
  orbit: <><circle cx="12" cy="12" r="5" /><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-25 12 12)" /></>,
  optimiser: <><path d="M4 20V4M4 20h16" /><circle cx="8" cy="15" r="1.3" /><circle cx="11" cy="10" r="1.3" /><circle cx="16" cy="7" r="1.3" /><circle cx="17" cy="14" r="1.3" /></>,
};

/** The model every page trains: one choice, kept across tabs and visits. */
function ModelPicker() {
  const [model, setModel] = useModel();
  const name = itemName(catalog.models.find((m) => m.id === model) ?? catalog.models[0]);
  return (
    <MorphMenu
      className="model-pick" width={310} label={tr(`Model to train, on every page: ${name}`, `Modèle à entraîner, sur toutes les pages : ${name}`)}
      button={
        <>
          <span className="mp-k">{tr("Train", "Entraîner")}</span>
          <span className="mp-v">{name}</span>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
        </>
      }
    >
      {(close) => (
        <div className="model-list">
          {catalog.models.map((m) => (
            <button key={m.id} type="button" role="menuitemradio" aria-checked={m.id === model} className="mm-item" onClick={() => { close(); setModel(m.id); }}>
              {itemName(m)}
              {m.id === model ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}
            </button>
          ))}
        </div>
      )}
    </MorphMenu>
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
  // Components and Validation are separate pages: the pill arrives from the tab just left.
  const shown = useCarried("tab", tab);
  const go = (x: Tab) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (onTab?.(x)) e.preventDefault();
  };
  return (
    <>
    <header className={`app-top ${solid ? "solid" : ""}`}>
      <a href="/" className="app-home" aria-label="Orbital">
        <Logo />
      </a>
      <Slide as="nav" className="app-tabs" aria-label={tr("Sections", "Sections")}>
        {tabs.map((x) => (
          <a
            key={x}
            href={TAB_PATH[x]}
            className={x === shown ? "on" : ""}
            aria-current={x === tab ? "page" : undefined}
            onClick={go(x)}
          >
            {tabLabel(x)}
          </a>
        ))}
      </Slide>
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
    {/* Phones: the four tabs move to a bar at the bottom of the screen, within thumb reach. */}
    <Slide as="nav" className="app-tabbar" aria-label={tr("Sections", "Sections")}>
      {tabs.map((x) => (
        <a key={x} href={TAB_PATH[x]} className={x === shown ? "on" : ""} aria-current={x === tab ? "page" : undefined} onClick={go(x)}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{TAB_ICON[x]}</svg>
          <span>{tabLabel(x)}</span>
        </a>
      ))}
    </Slide>
    </>
  );
}

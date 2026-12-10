import { StrictMode, Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { getLang, onLangChange } from "./i18n";
import "./styles.css";

// Pages: the story ("/"), four app tabs (/components, /station, /orbit, /optimiser), /mission (test in orbit), /assembly (modular station) and /validation.
// Old links keep working: "/" with ?view=/?preset=/#s= and "/lab" open the simulator.
const legacy = /[?&](view|preset)=/.test(location.search) || location.hash.startsWith("#s=");
if (location.pathname === "/" && legacy) {
  history.replaceState(null, "", `/lab${location.search}${location.hash}`);
}
if (location.pathname.startsWith("/lab")) {
  const q = new URLSearchParams(location.search);
  const v = q.get("view");
  q.delete("view");
  const path = v === "globe" ? "/orbit" : v === "pareto" ? "/optimiser" : "/station";
  const qs = q.toString();
  history.replaceState(null, "", `${path}${qs ? `?${qs}` : ""}${location.hash}`);
}
const path = location.pathname.replace(/\/+$/, "") || "/";
const page = path.startsWith("/assembly") ? "assembly" : path.startsWith("/mission") ? "mission" : path.startsWith("/validation") ? "validation" : path.startsWith("/components") ? "components" : ["/station", "/orbit", "/optimiser"].some((p) => path.startsWith(p)) ? "lab" : "landing";

const Landing = lazy(() => import("./site/Landing"));
const Lab = lazy(() => import("./lab/Lab"));
const Components = lazy(() => import("./pages/Components"));
const Validation = lazy(() => import("./validation/Validation"));
const Mission = lazy(() => import("./mission/MissionPage"));
const Assembly = lazy(() => import("./assembly/AssemblyPage"));

function Root() {
  const [lang, setLang] = useState(getLang);
  useEffect(() => onLangChange(setLang), []);
  // Changing language remounts the page; the app pages restore their state from the URL.
  if (page === "components") return <Components key={lang} />;
  if (page === "validation") return <Validation key={lang} />;
  if (page === "mission") return <Mission key={lang} />;
  if (page === "assembly") return <Assembly key={lang} />;
  return page === "lab" ? <Lab key={lang} /> : <Landing key={lang} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<div style={{ height: "100vh", background: "#000" }} />}>
      <Root />
    </Suspense>
  </StrictMode>,
);

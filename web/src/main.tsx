import { StrictMode, Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { getLang, onLangChange } from "./i18n";
import "./styles.css";

// Pages: the story ("/"), four app tabs (/components, /station, /orbit, /optimiser), /validation (/mission, the old test in orbit, opens /orbit). /assembly opens the Station builder on a design big enough to be assembled.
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
// The Assemble page now lives in the Station builder: past one launch, a design is assembled.
if (location.pathname.startsWith("/assembly")) {
  const q = new URLSearchParams(location.search);
  q.set("mode", "assembly");
  history.replaceState(null, "", `/station?${q.toString()}${location.hash}`);
}
// Test in orbit now lives on the Orbit page: the design is sent to orbit there.
if (location.pathname.startsWith("/mission")) {
  const q = new URLSearchParams(location.search);
  const h = location.hash.startsWith("#s=") ? `#add=${location.hash.slice(3)}` : "";
  if (!h && q.get("preset")) q.set("send", "1");
  const qs = q.toString();
  history.replaceState(null, "", `/orbit${qs ? `?${qs}` : ""}${h}`);
}
const path = location.pathname.replace(/\/+$/, "") || "/";
const page = path.startsWith("/validation") ? "validation" : path.startsWith("/components") ? "components" : ["/station", "/orbit", "/optimiser"].some((p) => path.startsWith(p)) ? "lab" : "landing";

const Landing = lazy(() => import("./site/Landing"));
const Lab = lazy(() => import("./lab/Lab"));
const Components = lazy(() => import("./pages/Components"));
const Validation = lazy(() => import("./validation/Validation"));

function Root() {
  const [lang, setLang] = useState(getLang);
  useEffect(() => onLangChange(setLang), []);
  // Changing language remounts the page; the app pages restore their state from the URL.
  if (page === "components") return <Components key={lang} />;
  if (page === "validation") return <Validation key={lang} />;
  return page === "lab" ? <Lab key={lang} /> : <Landing key={lang} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<div className="boot" aria-label="Loading"><span /></div>}>
      <Root />
    </Suspense>
  </StrictMode>,
);

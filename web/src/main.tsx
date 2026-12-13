import { StrictMode, Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { getLang, onLangChange } from "./i18n";
import "./styles.css";

// Pages: the story ("/"), four app tabs (/components, /station, /orbit, /optimiser) and /validation.
// Old links keep working: each rule below rewrites one legacy address to where its page lives now.
type Redirect = { when: (p: string) => boolean; to: (q: URLSearchParams, hash: string) => string };
const REDIRECTS: Redirect[] = [
  // "/" with ?view=, ?preset= or #s= was the simulator before the landing page existed.
  { when: (p) => p === "/" && (/[?&](view|preset)=/.test(location.search) || location.hash.startsWith("#s=")), to: (q, h) => toLab(q, h) },
  // /lab?view=globe|pareto: the simulator's views are now separate tabs.
  { when: (p) => p.startsWith("/lab"), to: (q, h) => toLab(q, h) },
  // /assembly: the Station builder assembles any design past one launch.
  { when: (p) => p.startsWith("/assembly"), to: (q, h) => (q.set("mode", "assembly"), `/station?${q}${h}`) },
  // /mission (test in orbit): the design is sent to the Orbit page.
  {
    when: (p) => p.startsWith("/mission"),
    to: (q, h) => {
      const add = h.startsWith("#s=") ? `#add=${h.slice(3)}` : "";
      if (!add && q.get("preset")) q.set("send", "1");
      return `/orbit${q.size ? `?${q}` : ""}${add}`;
    },
  },
];
function toLab(q: URLSearchParams, hash: string) {
  const v = q.get("view");
  q.delete("view");
  const path = v === "globe" ? "/orbit" : v === "pareto" ? "/optimiser" : "/station";
  return `${path}${q.size ? `?${q}` : ""}${hash}`;
}
const redirect = REDIRECTS.find((r) => r.when(location.pathname));
if (redirect) history.replaceState(null, "", redirect.to(new URLSearchParams(location.search), location.hash));
const path = location.pathname.replace(/\/+$/, "") || "/";
const page = path.startsWith("/validation") ? "validation" : path.startsWith("/components") ? "components" : ["/station", "/orbit", "/optimiser"].some((p) => path.startsWith(p)) ? "lab" : "landing";

const Landing = lazy(() => import("./site/Landing"));
// App pages run on the visitor's global assumptions (header sheet); the landing and Validation keep the published figures.
const withAssumptions = <T,>(load: () => Promise<T>) => () => import("./app/assumptions").then((m) => (m.initAssumptions(), load()));
const Lab = lazy(withAssumptions(() => import("./lab/Lab")));
const Components = lazy(withAssumptions(() => import("./pages/Components")));
const Validation = lazy(() => import("./validation/Validation"));

function Root() {
  const [lang, setLang] = useState(getLang);
  useEffect(() => onLangChange(setLang), []);
  // New assumptions remount the page, which restores its state from the URL and storage.
  const [v, setV] = useState(0);
  useEffect(() => {
    const on = () => setV((x) => x + 1);
    window.addEventListener("orbital-assumptions", on);
    return () => window.removeEventListener("orbital-assumptions", on);
  }, []);
  // Changing language remounts the page; the app pages restore their state from the URL.
  if (page === "components") return <Components key={`${lang}.${v}`} />;
  if (page === "validation") return <Validation key={lang} />;
  return page === "lab" ? <Lab key={`${lang}.${v}`} /> : <Landing key={lang} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<div className="boot" aria-label="Loading"><span /></div>}>
      <Root />
    </Suspense>
  </StrictMode>,
);

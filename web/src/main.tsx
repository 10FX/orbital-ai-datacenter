import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

// Two pages: the story ("/") and the simulator ("/lab"). Old shared links
// (?view=, ?preset=, #s=) used to open the simulator at "/", so keep them working.
const legacy = /[?&](view|preset)=/.test(location.search) || location.hash.startsWith("#s=");
if (!location.pathname.startsWith("/lab") && legacy) {
  history.replaceState(null, "", `/lab${location.search}${location.hash}`);
}
const isLab = location.pathname.startsWith("/lab");

const Landing = lazy(() => import("./site/Landing"));
const Lab = lazy(() => import("./lab/Lab"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<div style={{ height: "100vh", background: "#000" }} />}>{isLab ? <Lab /> : <Landing />}</Suspense>
  </StrictMode>,
);

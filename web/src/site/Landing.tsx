import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion, useInView, useScroll, useTransform } from "motion/react";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario, scalingWalls } from "../engine/scenario";
import { busd, fmt } from "../format";
import { designScenario, loadPareto, type ParetoData } from "../components/pareto";
import Seg from "../ui/Seg";
import Logo from "../ui/Logo";
import { LangSwitch, rich, t } from "../i18n";
import "./landing.css";
import { tr } from "../i18n/tr";

const GlobeView = lazy(() => import("../components/GlobeView"));
const GITHUB = "https://github.com/10FX/orbital-ai-datacenter";
const ease = [0.22, 1, 0.36, 1] as const;
const near = (x: number, step: number) => fmt(Math.round(x / step) * step, 0);
const preset = (id: string) => presets.find((p) => p.id === id)!;
const WALL_IDS = ["station_mass", "radiation_restarts", "station_debris", "station_span"] as const;
const LOW_KM = 420;

function hasWebGL(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/** Every number on this page is computed live by the same engine as the simulator. */
function useFigures() {
  return useMemo(() => {
    const ref = preset("ref_100kw");
    const refR = evaluateScenario(ref, catalog);
    const refWalls = scalingWalls(ref, catalog);
    const st = preset("station_100mw");
    const stR = evaluateScenario(st, catalog);
    const wall = (ws: ReturnType<typeof scalingWalls>, id: string) => (ws.find((w) => w.id === id)?.max_power_kw ?? NaN) / 1000;
    const stationAt = (alt: number) => {
      const sc = structuredClone(st);
      sc.satellite.altitude_km = alt;
      const ws = scalingWalls(sc, catalog);
      return WALL_IDS.map((id) => ({ id, mw: wall(ws, id) }));
    };
    const high = st.satellite.altitude_km;
    const walls = { high: stationAt(high), low: stationAt(LOW_KM) };
    const get = (k: "high" | "low", id: string) => walls[k].find((w) => w.id === id)!.mw;
    const cs = evaluateScenario(preset("constellation_sync"), catalog);
    return {
      kgPerKw: refR.sat.kpi.kg_per_kw,
      wingShare: (refR.sat.mass_kg.solar + refR.sat.mass_kg.radiators) / refR.sat.mass_kg.total,
      satWallKw: refWalls[0]?.max_power_kw ?? NaN,
      highKm: high,
      walls,
      issMw: get("high", "station_mass"),
      radHighMw: get("high", "radiation_restarts"),
      radLowMw: get("low", "radiation_restarts"),
      // Biggest single station: the lowest physical wall (not assembly experience) in a low orbit.
      ceilingMw: Math.min(get("low", "radiation_restarts"), get("low", "station_span"), get("low", "station_debris")),
      stationSpan: stR.limits.find((l) => l.id === "station_span")?.limit ?? stR.node.span_m,
      needTbps: cs.workload.required_gbps_per_node / 1000,
      haveTbps: cs.workload.provided_gbps_per_node / 1000,
      csNodes: cs.fleet.nodes,
      gpus: catalog.gpus.length,
      parts: catalog.gpus.length + catalog.solar.length + catalog.radiators.length + catalog.batteries.length + catalog.isl_terminals.length + catalog.thrusters.length + catalog.launchers.length,
    };
  }, []);
}

/** The optimiser's pick for a 60-day run (heritage mode), re-evaluated live. */
function useAnswer() {
  const [a, setA] = useState<ReturnType<typeof answerFigures> | null>(null);
  useEffect(() => {
    let live = true;
    loadPareto().then((d) => live && setA(answerFigures(d)));
    return () => {
      live = false;
    };
  }, []);
  return a;
}

function answerFigures(d: ParetoData) {
  const m = d.modes.heritage;
  const pick = m.highlights.find((h) => /60 days/.test(h.label)) ?? m.highlights[1] ?? m.highlights[0];
  const sc = designScenario(d, m.designs[pick.index]);
  const r = evaluateScenario(sc, catalog);
  return {
    href: `/station#s=${btoa(encodeURIComponent(JSON.stringify(sc)))}`,
    nodes: r.fleet.nodes,
    nodeMw: r.node.power_kw / 1000,
    fleetMw: r.fleet.power_mw,
    days: r.workload.train_days ?? NaN,
    costB: r.cost_usd.total / 1e9,
    vsGround: r.cost_usd.vs_ground,
    gpus: r.fleet.gpus,
    altKm: sc.satellite.altitude_km,
    spacingKm: r.fleet.neighbour_km,
  };
}

function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-12% 0px" }}
      transition={{ duration: 0.9, ease, delay }}
    >
      {children}
    </motion.div>
  );
}

function Nav() {
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={`nav ${solid ? "solid" : ""}`}>
      <div className="nav-in">
        <a href="/" aria-label={t.nav.home}>
          <Logo />
        </a>
        <nav className="nav-links">
          <a href="#findings">{t.nav.findings}</a>
          <a href="#method">{t.nav.method}</a>
          <a href="/components">{tr("Components", "Composants")}</a>
          <a href="/station">Station</a>
          <a href="/orbit">{tr("Orbit", "Orbite")}</a>
          <a href="/optimiser">{t.nav.optimiser}</a>
          <a href={GITHUB} target="_blank" rel="noreferrer">{t.common.github}</a>
        </nav>
        <LangSwitch />
        <a className="btn btn-primary btn-sm" href="/station">
          {t.common.openSimulator}
        </a>
      </div>
    </header>
  );
}

function HeroGlobe() {
  const sc = useMemo(() => preset("constellation_sync"), []);
  const r = useMemo(() => evaluateScenario(sc, catalog), [sc]);
  const [ok] = useState(hasWebGL);
  if (!ok) return <div className="hero-fallback" />;
  return (
    <Suspense fallback={null}>
      <GlobeView scenario={sc} result={r} variant="hero" speed={40} />
    </Suspense>
  );
}

function Hero({ f, a }: { f: ReturnType<typeof useFigures>; a: Answer }) {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const globeY = useTransform(scrollYProgress, [0, 1], ["0%", "18%"]);
  const fade = useTransform(scrollYProgress, [0, 0.7], [1, 0]);
  return (
    <section className="hero" ref={ref}>
      <motion.div className="hero-globe" style={{ y: globeY, opacity: fade }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 2.2, ease }}>
        <HeroGlobe />
      </motion.div>
      <div className="hero-shade" />
      <div className="wrap hero-in">
        <motion.div className="eyebrow-pill" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease, delay: 0.1 }}>
          <span className="live" /> {t.hero.pill}
        </motion.div>
        <motion.h1 initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease, delay: 0.2 }}>
          {t.hero.title1}
          <br />
          <span className="dim">{t.hero.title2}</span>
        </motion.h1>
        <motion.p className="lede" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease, delay: 0.35 }}>
          {t.hero.lede}
        </motion.p>
        <motion.div className="cta-row" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease, delay: 0.5 }}>
          <a className="btn btn-primary" href="/station">
            {t.common.openTheSimulator} <span className="arrow">→</span>
          </a>
          <a className="btn btn-ghost" href="#findings">
            {t.hero.readFindings}
          </a>
        </motion.div>
      </div>
      <motion.div className="hero-strip wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1.2, delay: 0.8 }}>
        <div>
          <b className="num">{fmt(f.kgPerKw, 0)} kg</b>
          <span>{t.hero.strip[0]}</span>
        </div>
        <div>
          <b className="num">{fmt(f.satWallKw, 0)} kW</b>
          <span>{t.hero.strip[1]}</span>
        </div>
        <div>
          <b className="num">~{near(f.ceilingMw, 10)} MW</b>
          <span>{t.hero.strip[2]}</span>
        </div>
        <div>
          <b className="num">{a ? fmt(a.days, 0) : "–"} {t.hero.days}</b>
          <span>{t.hero.strip[3]}</span>
        </div>
      </motion.div>
    </section>
  );
}

function Problem() {
  return (
    <section className="section">
      <div className="wrap">
        <Reveal>
          <div className="kicker">{t.problem.kicker}</div>
        </Reveal>
        <Reveal delay={0.05}>
          <p className="statement">
            {t.problem.lead1}
            <em>{t.problem.leadEm}</em>
            {t.problem.lead2}
            <span className="dim">{t.problem.leadDim}</span>
          </p>
        </Reveal>
        <div className="cards3">
          {t.problem.cards.map(([title, d], i) => (
            <Reveal key={title} delay={0.08 * i} className="card">
              <div className="card-n num">0{i + 1}</div>
              <h3>{title}</h3>
              <p>{d}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Finding({ n, kicker, title, children, media, flip }: { n: string; kicker: string; title: ReactNode; children: ReactNode; media: ReactNode; flip?: boolean }) {
  return (
    <div className={`finding ${flip ? "flip" : ""}`}>
      <Reveal className="finding-text">
        <div className="kicker">
          <span className="num">{n}</span> · {kicker}
        </div>
        <h3 className="finding-title">{title}</h3>
        <div className="finding-body">{children}</div>
      </Reveal>
      <Reveal className="finding-media" delay={0.1}>
        {media}
      </Reveal>
    </div>
  );
}

function Img({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="shot">
      <img src={src} alt={alt} loading="lazy" decoding="async" />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

function Findings({ f }: { f: ReturnType<typeof useFigures> }) {
  const [orbit, setOrbit] = useState<"high" | "low">("high");
  const maxWall = Math.max(...f.walls.high.map((w) => w.mw), ...f.walls.low.map((w) => w.mw));
  const ws = [...f.walls[orbit]].sort((x, y) => x.mw - y.mw);
  const ladderRef = useRef<HTMLDivElement>(null);
  const ladderIn = useInView(ladderRef, { once: true, margin: "-10% 0px" });
  const ratio = f.needTbps / f.haveTbps;
  return (
    <section className="section" id="findings">
      <div className="wrap">
        <Reveal>
          <div className="kicker">{t.findings.kicker}</div>
          <h2 className="h2">
            {t.findings.title1}
            <br />
            <span className="dim">{t.findings.title2}</span>
          </h2>
        </Reveal>

        <Finding
          n="01"
          kicker={t.findings.f1Kicker}
          title={
            <>
              {t.findings.f1Title}<span className="hl num">{fmt(f.satWallKw, 0)} kW</span>.
            </>
          }
          media={<Img src="/img/satellite.webp" alt={t.findings.f1Alt} caption={t.findings.f1Caption} />}
        >
          <p>{rich(t.findings.f1Body(fmt(f.kgPerKw, 0), fmt(f.wingShare * 100, 0)))}</p>
        </Finding>

        <Finding
          n="02"
          kicker={t.findings.f2Kicker}
          flip
          title={<>{t.findings.f2Title}</>}
          media={
            <div className="viz">
              <div className="viz-title">{t.findings.f2VizTitle}</div>
              <div className="viz-bars">
                <div className="viz-row">
                  <span>{t.findings.needed}</span>
                  <motion.div className="viz-bar need" initial={{ width: 0 }} whileInView={{ width: "100%" }} viewport={{ once: true }} transition={{ duration: 1.4, ease }} />
                  <b className="num">{fmt(f.needTbps, 0)} Tbit/s</b>
                </div>
                <div className="viz-row">
                  <span>{t.findings.available}</span>
                  <motion.div
                    className="viz-bar have"
                    initial={{ width: 0 }}
                    whileInView={{ width: `${Math.max(0.8, 100 / ratio)}%` }}
                    viewport={{ once: true }}
                    transition={{ duration: 1.4, ease, delay: 0.2 }}
                  />
                  <b className="num">{fmt(f.haveTbps, 1)} Tbit/s</b>
                </div>
              </div>
              <div className="viz-big num">{fmt(ratio, 0)}{t.findings.short}</div>
            </div>
          }
        >
          <p>{rich(t.findings.f2Body(String(f.csNodes), fmt(f.needTbps, 0), fmt(f.haveTbps, 1)))}</p>
        </Finding>

        <Finding
          n="03"
          kicker={t.findings.f3Kicker}
          title={
            <>
              {t.findings.f3Title1}
              <span className="hl num">~{near(f.ceilingMw, 10)} MW</span>
              {t.findings.f3Title2}
            </>
          }
          media={
            <div className="viz">
              <div className="viz-head">
                <div className="viz-title">{t.findings.f3VizTitle}</div>
                <Seg
                  value={orbit}
                  onChange={setOrbit}
                  options={[
                    { id: "high", label: `${f.highKm} km` },
                    { id: "low", label: `${LOW_KM} km` },
                  ]}
                />
              </div>
              <div className="ladder" ref={ladderRef}>
                {ws.map((w, i) => (
                  <motion.div layout className="ladder-row" key={w.id} transition={{ duration: 0.6, ease }}>
                    <span>{t.findings.walls[w.id]}</span>
                    <div className="ladder-track">
                      <motion.div
                        className={`ladder-bar${w.id === "radiation_restarts" ? " rad" : ""}`}
                        initial={{ width: 0 }}
                        animate={{ width: ladderIn ? `${(Math.log10(1 + w.mw) / Math.log10(1 + maxWall)) * 100}%` : 0 }}
                        transition={{ duration: 1.2, ease, delay: 0.1 * i }}
                      />
                    </div>
                    <b className="num">{fmt(w.mw, w.mw < 20 ? 1 : 0)} MW</b>
                  </motion.div>
                ))}
              </div>
              <img className="viz-img" src="/img/station.webp" alt={t.findings.f3Alt} loading="lazy" />
            </div>
          }
        >
          <p>{rich(t.findings.f3Body(fmt(f.issMw, 1), String(f.highKm), fmt(f.radHighMw, 0), String(LOW_KM), near(f.radLowMw, 10), near(f.stationSpan, 100)))}</p>
        </Finding>
      </div>
    </section>
  );
}

type Answer = ReturnType<typeof answerFigures> | null;

function Answer({ a }: { a: Answer }) {
  if (!a) return <section className="section answer" id="answer" style={{ minHeight: "80vh" }} />;
  return (
    <section className="section answer" id="answer">
      <div className="wrap">
        <Reveal>
          <div className="kicker">
            <span className="num">04</span> · {t.answer.kicker}
          </div>
          <h2 className="h2">
            {t.answer.title1(a.nodes, fmt(a.nodeMw, 1))}
            <br />
            <span className="dim">{t.answer.title2}</span>
          </h2>
          <p className="lede narrow">{t.answer.lede(String(a.altKm), near(a.spacingKm, 5))}</p>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="answer-card">
            <img src="/img/hybrid.webp" alt={t.answer.alt} loading="lazy" />
            <div className="answer-stats">
              <div>
                <b className="num">{fmt(a.days, 0)} {t.hero.days}</b>
                <span>{t.answer.stats[0]}</span>
              </div>
              <div>
                <b className="num">{fmt(a.fleetMw, 0)} MW</b>
                <span>
                  {fmt(a.gpus / 1000, 0)}k {t.answer.stats[1]}
                </span>
              </div>
              <div>
                <b className="num">{busd(a.costB)}</b>
                <span>{t.answer.stats[2]}</span>
              </div>
              <div>
                <b className="num">{fmt(a.vsGround, 1)}×</b>
                <span>{t.answer.stats[3]}</span>
              </div>
            </div>
          </div>
        </Reveal>
        <Reveal delay={0.15} className="cta-row center">
          <a className="btn btn-primary" href={a.href}>
            {t.answer.explore} <span className="arrow">→</span>
          </a>
          <a className="btn btn-ghost" href="/optimiser">
            {t.answer.allDesigns}
          </a>
        </Reveal>
      </div>
    </section>
  );
}

function Method({ f }: { f: ReturnType<typeof useFigures> }) {
  const items = t.method.items(f.parts);
  return (
    <section className="section" id="method">
      <div className="wrap">
        <Reveal>
          <div className="kicker">{t.method.kicker}</div>
          <h2 className="h2">
            {t.method.title1}
            <br />
            <span className="dim">{t.method.title2}</span>
          </h2>
        </Reveal>
        <div className="grid4">
          {items.map(([title, d], i) => (
            <Reveal key={title} delay={0.06 * i} className="mcell">
              <h3>{title}</h3>
              <p>{d}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="closing">
      <div className="wrap">
        <Reveal>
          <h2 className="h1-like">
            {t.closing.title1}
            <br />
            <span className="dim">{t.closing.title2}</span>
          </h2>
          <div className="cta-row center">
            <a className="btn btn-primary" href="/station">
              {t.common.openTheSimulator} <span className="arrow">→</span>
            </a>
            <a className="btn btn-ghost" href={GITHUB} target="_blank" rel="noreferrer">
              {t.closing.source}
            </a>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export default function Landing() {
  const f = useFigures();
  const a = useAnswer();
  useEffect(() => {
    document.title = t.meta.landingTitle;
  }, []);
  return (
    <div className="site">
      <Nav />
      <Hero f={f} a={a} />
      <Problem />
      <Findings f={f} />
      <Answer a={a} />
      <Method f={f} />
      <Closing />
      <footer className="foot">
        <div className="wrap foot-in">
          <Logo size={18} />
          <span>{t.footer}</span>
          <a href={GITHUB} target="_blank" rel="noreferrer">
            {t.common.github}
          </a>
        </div>
      </footer>
    </div>
  );
}

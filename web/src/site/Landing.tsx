import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion, useScroll, useTransform } from "motion/react";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario, scalingWalls } from "../engine/scenario";
import { busd, fmt } from "../format";
import Logo from "../ui/Logo";
import { LangSwitch, rich, t } from "../i18n";
import "./landing.css";

const GlobeView = lazy(() => import("../components/GlobeView"));
const GITHUB = "https://github.com/10FX/orbital-ai-datacenter";
const ease = [0.22, 1, 0.36, 1] as const;
const near = (x: number, step: number) => fmt(Math.round(x / step) * step, 0);
const preset = (id: string) => presets.find((p) => p.id === id)!;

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
    const stWalls = scalingWalls(st, catalog);
    const stR = evaluateScenario(st, catalog);
    const cs = evaluateScenario(preset("constellation_sync"), catalog);
    const hy = preset("hybrid_diloco");
    const hyR = evaluateScenario(hy, catalog);
    const wall = (ws: typeof refWalls, id: string) => ws.find((w) => w.id === id)?.max_power_kw ?? NaN;
    return {
      kgPerKw: refR.sat.kpi.kg_per_kw,
      wingShare: (refR.sat.mass_kg.solar + refR.sat.mass_kg.radiators) / refR.sat.mass_kg.total,
      satWallKw: refWalls[0]?.max_power_kw ?? NaN,
      satWallLabel: refWalls[0]?.label ?? "",
      stationWalls: [
        { label: "ISS-scale assembly", mw: wall(stWalls, "station_mass") / 1000 },
        { label: "Debris impacts", mw: wall(stWalls, "station_debris") / 1000 },
        { label: "Structural rigidity", mw: wall(stWalls, "station_span") / 1000 },
      ],
      stationSpan: stR.limits.find((l) => l.id === "station_span")?.limit ?? stR.node.span_m,
      needTbps: cs.workload.required_gbps_per_node / 1000,
      haveTbps: cs.workload.provided_gbps_per_node / 1000,
      csNodes: cs.fleet.nodes,
      hy: {
        nodes: hyR.fleet.nodes,
        nodeMw: hyR.node.power_kw / 1000,
        fleetMw: hyR.fleet.power_mw,
        days: hyR.workload.train_days ?? NaN,
        costB: hyR.cost_usd.total / 1e9,
        vsGround: hyR.cost_usd.vs_ground,
        gpus: hyR.fleet.gpus,
        workload: hyR.workload.name,
      },
      gpus: catalog.gpus.length,
      parts: catalog.gpus.length + catalog.solar.length + catalog.radiators.length + catalog.batteries.length + catalog.isl_terminals.length + catalog.thrusters.length + catalog.launchers.length,
    };
  }, []);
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
          <a href="/lab?view=pareto">{t.nav.optimiser}</a>
          <a href={GITHUB} target="_blank" rel="noreferrer">{t.common.github}</a>
        </nav>
        <LangSwitch />
        <a className="btn btn-primary btn-sm" href="/lab">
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

function Hero({ f }: { f: ReturnType<typeof useFigures> }) {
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
          <a className="btn btn-primary" href="/lab">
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
          <b className="num">~{near(f.stationWalls[2].mw, 10)} MW</b>
          <span>{t.hero.strip[2]}</span>
        </div>
        <div>
          <b className="num">{fmt(f.hy.days, 0)} {t.hero.days}</b>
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
  const maxWall = Math.max(...f.stationWalls.map((w) => w.mw));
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
              <span className="hl num">~{near(f.stationWalls[2].mw, 10)} MW</span>
              {t.findings.f3Title2}
            </>
          }
          media={
            <div className="viz">
              <div className="viz-title">{t.findings.f3VizTitle}</div>
              <div className="ladder">
                {f.stationWalls.map((w, i) => (
                  <div className="ladder-row" key={w.label}>
                    <span>{t.findings.walls[i]}</span>
                    <div className="ladder-track">
                      <motion.div
                        className="ladder-bar"
                        initial={{ width: 0 }}
                        whileInView={{ width: `${(Math.log10(1 + w.mw) / Math.log10(1 + maxWall)) * 100}%` }}
                        viewport={{ once: true }}
                        transition={{ duration: 1.2, ease, delay: 0.15 * i }}
                      />
                    </div>
                    <b className="num">{fmt(w.mw, w.mw < 20 ? 1 : 0)} MW</b>
                  </div>
                ))}
              </div>
              <img className="viz-img" src="/img/station.webp" alt={t.findings.f3Alt} loading="lazy" />
            </div>
          }
        >
          <p>{rich(t.findings.f3Body(fmt(f.stationWalls[0].mw, 1), fmt(f.stationWalls[1].mw, 0), near(f.stationSpan, 100)))}</p>
        </Finding>
      </div>
    </section>
  );
}

function Answer({ f }: { f: ReturnType<typeof useFigures> }) {
  return (
    <section className="section answer" id="answer">
      <div className="wrap">
        <Reveal>
          <div className="kicker">
            <span className="num">04</span> · {t.answer.kicker}
          </div>
          <h2 className="h2">
            {t.answer.title1(f.hy.nodes, fmt(f.hy.nodeMw, 0))}
            <br />
            <span className="dim">{t.answer.title2}</span>
          </h2>
          <p className="lede narrow">{t.answer.lede}</p>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="answer-card">
            <img src="/img/hybrid.webp" alt={t.answer.alt} loading="lazy" />
            <div className="answer-stats">
              <div>
                <b className="num">{fmt(f.hy.days, 0)} {t.hero.days}</b>
                <span>{t.answer.stats[0]}</span>
              </div>
              <div>
                <b className="num">{fmt(f.hy.fleetMw, 0)} MW</b>
                <span>
                  {fmt(f.hy.gpus / 1000, 0)}k {t.answer.stats[1]}
                </span>
              </div>
              <div>
                <b className="num">{busd(f.hy.costB)}</b>
                <span>{t.answer.stats[2]}</span>
              </div>
              <div>
                <b className="num">{fmt(f.hy.vsGround, 1)}×</b>
                <span>{t.answer.stats[3]}</span>
              </div>
            </div>
          </div>
        </Reveal>
        <Reveal delay={0.15} className="cta-row center">
          <a className="btn btn-primary" href="/lab?preset=hybrid_diloco">
            {t.answer.explore} <span className="arrow">→</span>
          </a>
          <a className="btn btn-ghost" href="/lab?view=pareto">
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
            <a className="btn btn-primary" href="/lab">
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
  useEffect(() => {
    document.title = t.meta.landingTitle;
  }, []);
  return (
    <div className="site">
      <Nav />
      <Hero f={f} />
      <Problem />
      <Findings f={f} />
      <Answer f={f} />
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

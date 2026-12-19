import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MotionConfig, motion, useInView, useScroll, useSpring, useTransform } from "motion/react";
import { catalog, presets, projects } from "../engine/catalog";
import { evaluateScenario } from "../engine/scenario";
import { scenarioReadiness, type PartReadiness } from "../engine/rules";
import type { Scenario } from "../engine/types";
import { LOW_KM, WALL_IDS, frontPick, keyFigures, rangeOf, robustPick, wallsAt } from "./figures";
import { shareHash } from "../app/share";
import { busd, fmt } from "../format";
import { loadPareto, type ParetoData } from "../components/pareto";
import Logo from "../ui/Logo";
import { LangSwitch, rich, t } from "../i18n";
import { tr } from "../i18n/tr";
import { itemName } from "../i18n/domain";
import { STATUS_LABEL } from "../i18n/projects";
import { flatten, launchKind } from "../app/launch";
import { CATEGORIES } from "../pages/componentSpecs";
import { CountUp, Marquee, Reveal, RevealImg, ScrollText, Words, ease } from "./motion";
import "./landing.css";

const loadGlobe = () => import("../components/GlobeView");
const GlobeView = lazy(loadGlobe);
const GITHUB = "https://github.com/10FX/orbital-ai-datacenter";
const near = (x: number, step: number) => fmt(Math.round(x / step) * step, 0);
const preset = (id: string) => presets.find((p) => p.id === id)!;
const HILITE = new Set(["frontier_closed_2026", "fable_5_class"]);

function hasWebGL(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

/** Every number on this page is computed live by the same engine as the simulator (and written into the README by `npm run figures`). */
function useFigures() {
  return useMemo(() => {
    // The two ways to reach orbit, on two real designs: an AI1-class satellite and one hybrid node.
    const one = preset("ai1_150kw");
    const oneR = evaluateScenario(one, catalog);
    const asm = flatten(structuredClone(preset("hybrid_diloco")));
    const asmR = evaluateScenario(asm, catalog);
    return {
      ...keyFigures(),
      parts: CATEGORIES.reduce((n, c) => n + c.items().length, 0),
      one: { kw: oneR.node.power_kw, kgPerKw: oneR.sat.kpi.kg_per_kw, tonnes: oneR.sat.mass_kg.total / 1000, kind: launchKind(oneR, one) },
      asm: { mw: asmR.node.power_kw / 1000, tonnes: asmR.sat.mass_kg.total / 1000, kind: launchKind(asmR, asm) },
    };
  }, []);
}
type Figures = ReturnType<typeof useFigures>;

/** The optimiser's pick for a 60-day run (heritage size limits not blocking), re-evaluated live. */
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
  const a = frontPick(d, 60);
  if (!a) return null;
  // What the claim about the parts may say: the readiness of every part this pick flies.
  const ready = scenarioReadiness(a.sc, catalog);
  const short = (x: PartReadiness) => itemName({ id: x.id, name: x.name }).replace(/\s*\(.*\)$/, "");
  const notFlown = [...new Set(ready.parts.filter((p) => p.mode !== "flown").map(short))];
  const names = notFlown.length > 3 ? `${notFlown.slice(0, 3).join(", ")}…` : notFlown.join(", ");
  return { ...a, parts: t.answer.parts(ready.mode, names), href: `/station${shareHash(a.sc)}`, robust: robustPick(d, 60) };
}

/** The plausible range of the 60-day pick under the documented uncertainties, computed after first paint. */
function useRange(a: Answer) {
  const [r, setR] = useState<ReturnType<typeof rangeOf> | null>(null);
  useEffect(() => {
    if (!a) return;
    const id = setTimeout(() => setR(rangeOf(a.sc, 60)), 60);
    return () => clearTimeout(id);
  }, [a]);
  return r;
}
type Answer = ReturnType<typeof answerFigures>;

function Nav() {
  const [solid, setSolid] = useState(false);
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 220, damping: 40, restDelta: 0.001 });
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
          <a href="#models">{tr("Models", "Modèles")}</a>
          <a href="#tools">{tr("Tools", "Outils")}</a>
          <a href="#method">{t.nav.method}</a>
          <a href="/validation">Validation</a>
          <a href={GITHUB} target="_blank" rel="noreferrer">{t.common.github}</a>
        </nav>
        <LangSwitch />
        <a className="btn btn-primary btn-sm" href="/station">
          {t.common.openSimulator}
        </a>
      </div>
      <motion.div className="nav-progress" style={{ scaleX: progress }} />
    </header>
  );
}

/** The hero globe's chunk and its light Earth textures, fetched as soon as the landing loads. */
function usePreloadEarth() {
  useState(() => {
    for (const k of ["day", "night", "relief"]) new Image().src = `${import.meta.env.BASE_URL}textures/earth_${k}_2048.webp`;
    void loadGlobe();
    return true;
  });
}

function HeroGlobe({ onReady }: { onReady: () => void }) {
  const sc = useMemo(() => preset("constellation_sync"), []);
  const r = useMemo(() => evaluateScenario(sc, catalog), [sc]);
  const [ok] = useState(hasWebGL);
  useEffect(() => {
    if (!ok) onReady();
  }, [ok, onReady]);
  if (!ok) return <div className="hero-fallback" />;
  return (
    <Suspense fallback={null}>
      <GlobeView scenario={sc} result={r} variant="hero" speed={40} onReady={onReady} />
    </Suspense>
  );
}

/** The globe mounts with the page and fades in as soon as its first frames are drawn (at most 2.5 s). */
function useGlobeStage() {
  const [ready, setReady] = useState(false);
  const done = useCallback(() => setReady(true), []);
  useEffect(() => {
    const id = setTimeout(done, 2500);
    return () => clearTimeout(id);
  }, [done]);
  return { mount: true, ready, done };
}

function Hero({ f, a }: { f: Figures; a: Answer }) {
  const ref = useRef<HTMLElement>(null);
  const globe = useGlobeStage();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const globeY = useTransform(scrollYProgress, [0, 1], ["0%", "18%"]);
  const globeS = useTransform(scrollYProgress, [0, 1], [1, 1.08]);
  const fade = useTransform(scrollYProgress, [0, 0.7], [1, 0]);
  const textY = useTransform(scrollYProgress, [0, 1], ["0%", "-30%"]);
  const rise = (delay: number, blur = 0) => ({
    initial: { opacity: 0, y: 20, filter: `blur(${blur}px)` },
    animate: { opacity: 1, y: 0, filter: "blur(0px)" },
    transition: { duration: 1, ease, delay },
  });
  const strip: [ReactNode, string][] = [
    [<><CountUp value={f.kgPerKw} format={(v) => fmt(v, 0)} delay={0.7} duration={1.1} /> kg</>, t.hero.strip[0]],
    [<>~<CountUp value={f.satWallKw} format={(v) => near(v, 10)} delay={0.8} duration={1.1} /> kW</>, t.hero.strip[1]],
    [<>~<CountUp value={f.ceilingMw} format={(v) => near(v, v >= 100 ? 10 : 1)} delay={0.9} duration={1.1} /> MW</>, t.hero.strip[2]],
    [<>{a ? <CountUp value={a.days} format={(v) => fmt(v, 0)} delay={1} duration={1.1} /> : "–"} {t.hero.days}</>, t.hero.strip[3]],
  ];
  return (
    <section className="hero" ref={ref}>
      <motion.div className="hero-globe" style={{ y: globeY, scale: globeS, opacity: fade }}>
        <motion.div className="hero-globe-in" initial={{ opacity: 0, scale: 0.96 }} animate={globe.ready ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.96 }} transition={{ duration: 1.2, ease }}>
          {globe.mount && <HeroGlobe onReady={globe.done} />}
        </motion.div>
      </motion.div>
      <div className="hero-shade" />
      <motion.div className="wrap hero-in" style={{ y: textY, opacity: fade }}>
        <motion.div className="eyebrow-pill" {...rise(0.05, 6)}>
          <span className="live" /> {t.hero.pill}
        </motion.div>
        <h1>
          <Words text={t.hero.title1} now delay={0.15} stagger={0.07} />
          <br />
          <Words className="dim" text={t.hero.title2} now delay={0.4} stagger={0.07} />
        </h1>
        <motion.p className="lede" {...rise(0.6, 8)}>
          {t.hero.lede}
        </motion.p>
        <motion.div className="cta-row" {...rise(0.75)}>
          <a className="btn btn-primary" href="/station">
            {t.common.openTheSimulator} <span className="arrow">→</span>
          </a>
          <a className="btn btn-ghost" href="#findings">
            {t.hero.readFindings}
          </a>
        </motion.div>
      </motion.div>
      <div className="hero-strip wrap">
        {strip.map(([v, l], i) => (
          <motion.div key={i} {...rise(0.8 + 0.08 * i)}>
            <b className="num">{v}</b>
            <span>{l}</span>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

function Problem() {
  return (
    <section className="section" id="question">
      <div className="wrap">
        <Reveal>
          <div className="kicker">{t.problem.kicker}</div>
        </Reveal>
        <ScrollText className="statement">
          {t.problem.lead1}
          <em>{t.problem.leadEm}</em>
          {t.problem.lead2}
          {t.problem.leadDim}
        </ScrollText>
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

/** The site's one rule: everything is a satellite, launched whole or assembled in orbit. */
function TwoWays({ f }: { f: Figures }) {
  const cards = [
    {
      img: "/img/sat-one.webp",
      tag: tr("One launch", "Un seul lancement"),
      cls: "lb-one",
      title: tr("Small enough to fly whole.", "Assez petit pour partir entier."),
      body: tr(
        `An AI1-class satellite: ${fmt(f.one.kw, 0)} kW of compute, ${fmt(f.one.tonnes, 1)} t, folded into one Starship and unfolded in orbit.`,
        `Un satellite classe AI1 : ${fmt(f.one.kw, 0)} kW de calcul, ${fmt(f.one.tonnes, 1)} t, replié dans un Starship et déplié en orbite.`,
      ),
    },
    {
      img: "/img/sat-assembled.webp",
      tag: tr(`Assembled in orbit · ${fmt(f.asm.kind.launches, 0)} launches`, `Assemblé en orbite · ${fmt(f.asm.kind.launches, 0)} lancements`),
      cls: "lb-asm",
      title: tr("Too big for one rocket.", "Trop gros pour une fusée."),
      body: tr(
        `${fmt(f.asm.mw, 1)} MW and ${fmt(f.asm.tonnes, 0)} t: the same design, split into modules that each fit one launch, docked on parallel trusses.`,
        `${fmt(f.asm.mw, 1)} MW et ${fmt(f.asm.tonnes, 0)} t : le même design, découpé en modules qui tiennent chacun dans un lancement, amarrés sur des poutres parallèles.`,
      ),
    },
  ];
  return (
    <section className="section">
      <div className="wrap">
        <Reveal>
          <div className="kicker">{tr("One word for all of it", "Un seul mot pour tout")}</div>
          <h2 className="h2">
            <Words text={tr("Everything is a satellite.", "Tout est un satellite.")} />
            <br />
            <Words className="dim" text={tr("Only the launch changes.", "Seul le lancement change.")} delay={0.2} />
          </h2>
        </Reveal>
        <div className="ways">
          {cards.map((c, i) => (
            <Reveal key={c.img} delay={0.1 * i} className="way">
              <RevealImg src={c.img} alt={c.title} ratio="16 / 11" />
              <div className="way-text">
                <span className={`lb ${c.cls}`}>{c.tag}</span>
                <h3>{c.title}</h3>
                <p>{c.body}</p>
              </div>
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

function Shot({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="shot">
      <RevealImg src={src} alt={alt} ratio="4 / 3" />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

// Altitudes of the walls chart: the radiation tables cover 400-2000 km, drag closes the bottom.
const ALTS = Array.from({ length: 21 }, (_, i) => 400 + i * 50);
const WALL_COLOR: Record<string, string> = { station_mass: "#8ab4ff", radiation_restarts: "#f5c451", station_debris: "#ff8a7a", station_span: "#9be3b0" };

/** Every wall against altitude (log MW), with the slider's altitude marked: where the ceiling moves, and why. */
function WallsChart({ curves, alt, onAlt }: { curves: Record<number, { id: string; mw: number }[]>; alt: number; onAlt: (a: number) => void }) {
  const W = 520, H = 200, L = 34, R = 24, T = 8, B = 22;
  const lo = 1, hi = 5000;
  const x = (a: number) => L + ((a - ALTS[0]) / (ALTS[ALTS.length - 1] - ALTS[0])) * (W - L - R);
  const y = (mw: number) => T + (1 - (Math.log10(Math.min(hi, Math.max(lo, mw))) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * (H - T - B);
  const ceiling = ALTS.map((a) => Math.min(...curves[a].filter((w) => w.id !== "station_mass").map((w) => w.mw)));
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const a = ALTS[0] + ((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (ALTS[ALTS.length - 1] - ALTS[0]);
    onAlt(Math.min(ALTS[ALTS.length - 1], Math.max(ALTS[0], Math.round(a / 50) * 50)));
  };
  return (
    <svg className="walls-chart" viewBox={`0 0 ${W} ${H}`} onPointerDown={pick} onPointerMove={(e) => e.buttons && pick(e)} role="img" aria-label={t.findings.f3VizTitle}>
      {[1, 10, 100, 1000].map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="wc-grid" />
          <text x={L - 6} y={y(v) + 4} textAnchor="end" className="wc-tick">{v >= 1000 ? "1 GW" : `${v}`}</text>
        </g>
      ))}
      {[400, 600, 800, 1000, 1200, 1400].map((a) => (
        <text key={a} x={x(a)} y={H - 6} textAnchor="middle" className="wc-tick">{a} km</text>
      ))}
      <path className="wc-ceiling" d={`M${x(ALTS[0])},${y(lo)} ${ALTS.map((a, i) => `L${x(a)},${y(ceiling[i])}`).join(" ")} L${x(ALTS[ALTS.length - 1])},${y(lo)} Z`} />
      {WALL_IDS.map((id) => (
        <polyline key={id} fill="none" stroke={WALL_COLOR[id]} strokeWidth={1.8} strokeDasharray={id === "station_mass" ? "4 4" : undefined} points={ALTS.map((a) => `${x(a)},${y(curves[a].find((w) => w.id === id)!.mw)}`).join(" ")} />
      ))}
      <line x1={x(alt)} x2={x(alt)} y1={T} y2={H - B} className="wc-cursor" />
    </svg>
  );
}

function Findings({ f }: { f: Figures }) {
  const [alt, setAlt] = useState(f.highKm);
  const curves = useMemo(() => Object.fromEntries(ALTS.map((a) => [a, wallsAt(a)])) as Record<number, { id: string; mw: number }[]>, []);
  const now = useMemo(() => curves[alt] ?? wallsAt(alt), [curves, alt]);
  const maxWall = Math.max(...ALTS.flatMap((a) => curves[a].map((w) => w.mw)));
  const ws = [...now].sort((x, y) => x.mw - y.mw);
  const ladderRef = useRef<HTMLDivElement>(null);
  const ladderIn = useInView(ladderRef, { once: true, margin: "-10% 0px" });
  const ratio = f.needTbps / f.haveTbps;
  return (
    <section className="section" id="findings">
      <div className="wrap">
        <Reveal>
          <div className="kicker">{t.findings.kicker}</div>
          <h2 className="h2">
            <Words text={t.findings.title1} />
            <br />
            <Words className="dim" text={t.findings.title2} delay={0.15} />
          </h2>
        </Reveal>

        <Finding
          n="01"
          kicker={t.findings.f1Kicker}
          title={
            <>
              {t.findings.f1Title}
              <span className="hl">
                ~<CountUp value={f.satWallKw} format={(v) => near(v, 10)} /> kW
              </span>
              .
            </>
          }
          media={<Shot src="/img/sat-one.webp" alt={t.findings.f1Alt} caption={tr("An AI1-class satellite, drawn at real scale over a dawn-dusk orbit. Rendered live by the simulator.", "Un satellite classe AI1, dessiné à l'échelle sur une orbite aube-crépuscule. Rendu en direct par le simulateur.")} />}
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
                  <motion.div className="viz-bar have" initial={{ width: 0 }} whileInView={{ width: `${Math.max(0.8, 100 / ratio)}%` }} viewport={{ once: true }} transition={{ duration: 1.4, ease, delay: 0.2 }} />
                  <b className="num">{fmt(f.haveTbps, 1)} Tbit/s</b>
                </div>
              </div>
              <div className="viz-big">
                <CountUp value={ratio} format={(v) => fmt(v, 0)} duration={2} />
                {t.findings.short}
              </div>
              <RevealImg className="viz-img" src="/img/swarm.webp" alt={tr("200 satellites in 10 orbital planes; their laser links glow red when they are overloaded", "200 satellites sur 10 plans orbitaux ; leurs liens laser rougissent quand ils sont saturés")} ratio="16 / 9" />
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
              <span className="hl">
                ~<CountUp value={f.ceilingMw} format={(v) => near(v, v >= 100 ? 10 : 1)} /> MW
              </span>
              {t.findings.f3Title2}
            </>
          }
          media={
            <div className="viz">
              <div className="viz-head">
                <div className="viz-title">{t.findings.f3VizTitle}</div>
                <span className="wc-alt num">{alt} km</span>
              </div>
              <WallsChart curves={curves} alt={alt} onAlt={setAlt} />
              <input className="wc-slider" type="range" min={ALTS[0]} max={ALTS[ALTS.length - 1]} step={50} value={alt} onChange={(e) => setAlt(Number(e.target.value))} aria-label={tr("Altitude", "Altitude")} />
              <div className="wc-presets">
                {[LOW_KM, f.highKm, 800, 1200].map((a) => (
                  <button key={a} className={Math.abs(alt - a) < 25 ? "on" : ""} onClick={() => setAlt(a)}>{a} km</button>
                ))}
              </div>
              <div className="ladder" ref={ladderRef}>
                {ws.map((w, i) => (
                  <motion.div layout className="ladder-row" key={w.id} transition={{ duration: 0.6, ease }}>
                    <span><i className="wc-dot" style={{ background: WALL_COLOR[w.id] }} />{t.findings.walls[w.id]}</span>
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
              <RevealImg className="viz-img" src="/img/sat-100mw.webp" alt={t.findings.f3Alt} ratio="16 / 9" />
            </div>
          }
        >
          <p>{rich(t.findings.f3Body(fmt(f.issMw, 1), String(f.highKm), fmt(f.radHighMw, 0), String(LOW_KM), near(f.radLowMw, 10), near(f.stationSpan, 100)))}</p>
        </Finding>
      </div>
    </section>
  );
}

const RANGE_LABEL = () => tr("500 draws, seed 1", "500 tirages, graine 1");

function AnswerSection({ a }: { a: Answer }) {
  const range = useRange(a);
  if (!a) return <section className="section answer" id="answer" style={{ minHeight: "80vh" }} />;
  const stats: [ReactNode, string][] = [
    [<><CountUp value={a.days} format={(v) => fmt(v, 0)} /> {t.hero.days}</>, t.answer.stats[0]],
    [<><CountUp value={a.fleetMw} format={(v) => fmt(v, 0)} /> MW</>, `${fmt(a.gpus / 1000, 0)}k ${t.answer.stats[1]}`],
    [<CountUp value={a.costB} format={(v) => busd(v)} />, t.answer.stats[2]],
    [<><CountUp value={a.vsGround} format={(v) => fmt(v, 1)} />×</>, t.answer.stats[3]],
  ];
  return (
    <section className="section answer" id="answer">
      <div className="wrap">
        <Reveal>
          <div className="kicker">
            <span className="num">04</span> · {t.answer.kicker}
          </div>
          <h2 className="h2">
            <Words text={t.answer.title1(a.nodes, fmt(a.nodeMw, 1))} />
            <br />
            <Words className="dim" text={t.answer.title2} delay={0.2} />
          </h2>
          <p className="lede narrow">{t.answer.lede(String(a.altKm), near(a.spacingKm, 5), a.parts)}</p>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="answer-card">
            <RevealImg src="/img/sat-assembled.webp" alt={t.answer.alt} className="answer-img" parallax={8} />
            <div className="answer-stats">
              {stats.map(([v, l], i) => (
                <div key={i}>
                  <b className="num">{v}</b>
                  <span>{l}</span>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
        <p className="answer-range">
          {range ? (
            <>
              {tr("Under the documented uncertainties", "Sous les incertitudes documentées")} ({RANGE_LABEL()}):{" "}
              <b className="num">
                {fmt(range.days[0] ?? NaN, 0)}–{range.days[2] === null ? "∞" : fmt(range.days[2], 0)} {t.hero.days}
              </b>{" "}
              ({tr("median", "médiane")} {range.days[1] === null ? "∞" : fmt(range.days[1], 0)}),{" "}
              <b className="num">
                {busd(range.costB[0] ?? NaN)}–{busd(range.costB[2] ?? NaN)}
              </b>
              .{" "}
              {tr(
                `It finishes within 60 days in ${fmt(100 * range.success, 0)} % of the draws: the pick is sized on central values, so it sits right on the deadline.`,
                `Il finit en 60 jours dans ${fmt(100 * range.success, 0)} % des tirages : le choix est dimensionné sur les valeurs centrales, il est donc pile sur l’échéance.`,
              )}
              {a.robust?.robust ? (
                <>
                  {" "}
                  {tr(
                    `The robust pick (${a.robust.robust.nodes} × ${fmt(a.robust.robust.nodeMw, 1)} MW) makes it in ${fmt(100 * a.robust.robust.success, 0)} % of the draws for ${busd(a.robust.robust.costB)}.`,
                    `Le choix robuste (${a.robust.robust.nodes} × ${fmt(a.robust.robust.nodeMw, 1)} MW) y arrive dans ${fmt(100 * a.robust.robust.success, 0)} % des tirages pour ${busd(a.robust.robust.costB)}.`,
                  )}
                </>
              ) : a.robust && a.robust.best !== null ? (
                <>
                  {" "}
                  {tr(
                    `No design on the front, even with added margin, reaches ${fmt(100 * a.robust.threshold, 0)} % within 60 days (best ${fmt(100 * a.robust.best, 0)} %): a 60-day run is a bet, not a plan.`,
                    `Aucun design du front, même avec de la marge, n’atteint ${fmt(100 * a.robust.threshold, 0)} % en 60 jours (au mieux ${fmt(100 * a.robust.best, 0)} %) : 60 jours est un pari, pas un plan.`,
                  )}
                </>
              ) : null}
            </>
          ) : (
            "\u00a0"
          )}
        </p>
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

/** Every catalogued model, trained on the recommended fleet: how many days each one takes. */
function Models({ a }: { a: Answer }) {
  const rows = useMemo(() => {
    if (!a) return [];
    return catalog.models
      .map((m) => {
        const sc: Scenario = { ...a.sc, workload: m.id };
        const r = evaluateScenario(sc, catalog);
        return { id: m.id, name: itemName(m), dev: m.developer.replace(/\s*\(.*\)$/, ""), params: m.params_t, active: m.params_t * m.active_fraction, days: r.workload.train_days, open: m.open_weights };
      })
      .sort((x, y) => (x.days ?? Infinity) - (y.days ?? Infinity));
  }, [a]);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-10% 0px" });
  if (!a) return null;
  const finite = rows.map((r) => r.days).filter((d): d is number => d !== null && Number.isFinite(d));
  const lo = Math.log10(Math.max(0.1, Math.min(...finite) / 2));
  const hi = Math.log10(Math.max(...finite));
  const w = (d: number) => `${Math.max(2, ((Math.log10(Math.max(d, 0.1)) - lo) / (hi - lo)) * 100)}%`;
  const days = (d: number) => (d < 1 ? tr(`${fmt(d * 24, 0)} h`, `${fmt(d * 24, 0)} h`) : d >= 730 ? tr(`${fmt(d / 365, 1)} years`, `${fmt(d / 365, 1)} ans`) : `${fmt(d, 0)} ${t.hero.days}`);
  return (
    <section className="section" id="models">
      <div className="wrap">
        <Reveal>
          <div className="kicker">
            <span className="num">05</span> · {tr("Models of December 2026", "Modèles de décembre 2026")}
          </div>
          <h2 className="h2">
            <Words text={tr(`${rows.length} models, one fleet.`, `${rows.length} modèles, une flotte.`)} />
            <br />
            <Words className="dim" text={tr("From hours to years.", "De quelques heures à des années.")} delay={0.15} />
          </h2>
          <p className="lede narrow">
            {tr(
              `How long the same ${a.nodes} × ${fmt(a.nodeMw, 1)} MW fleet takes to train each model in the catalogue, from open-weight releases to estimated frontier classes. Computed now, in your browser.`,
              `Le temps que met la même flotte de ${a.nodes} × ${fmt(a.nodeMw, 1)} MW pour entraîner chaque modèle du catalogue, des modèles ouverts aux classes de pointe estimées. Calculé maintenant, dans votre navigateur.`,
            )}
          </p>
        </Reveal>
        <div className="models" ref={ref}>
          {rows.map((r, i) => (
            <motion.div
              key={r.id}
              className={`model-row${HILITE.has(r.id) ? " hi" : ""}`}
              initial={{ opacity: 0, x: -12 }}
              animate={seen ? { opacity: 1, x: 0 } : undefined}
              transition={{ duration: 0.6, ease, delay: 0.035 * i }}
            >
              <div className="model-name">
                <b>{r.name}</b>
                <span>
                  {r.dev} · {fmt(r.params < 1 ? r.params * 1000 : r.params, r.params < 1 ? 0 : 1)}
                  {r.params < 1 ? "B" : "T"} · {r.open ? tr("open weights", "poids ouverts") : tr("closed, estimated", "fermé, estimé")}
                </span>
              </div>
              <div className="model-track">
                {r.days !== null ? (
                  <motion.div className="model-bar" initial={{ width: 0 }} animate={{ width: seen ? w(r.days) : 0 }} transition={{ duration: 1.2, ease, delay: 0.2 + 0.035 * i }} />
                ) : null}
              </div>
              <b className="model-days num">{r.days !== null ? days(r.days) : tr("does not fit", "ne tient pas")}</b>
            </motion.div>
          ))}
        </div>
        <Reveal className="cta-row">
          <a className="btn btn-ghost" href="/optimiser">
            {tr("Find the fastest fleet for each model", "Trouver la flotte la plus rapide pour chaque modèle")} <span className="arrow">→</span>
          </a>
        </Reveal>
      </div>
    </section>
  );
}

const TOOLS = [
  { href: "/components", img: "/img/app-components.webp", en: ["Components", "Every part, with its numbers and its source: chips, wings, radiators, lasers, launchers and the models to train."], fr: ["Composants", "Chaque pièce, avec ses chiffres et sa source : puces, ailes, radiateurs, lasers, lanceurs et modèles à entraîner."] },
  { href: "/station", img: "/img/app-builder.webp", en: ["Satellites", "Build a satellite part by part in 3D. Past one launch it is assembled in orbit, and every limit says why."], fr: ["Satellites", "Construisez un satellite pièce par pièce en 3D. Au-delà d'un lancement il est assemblé en orbite, et chaque limite dit pourquoi."] },
  { href: "/orbit", img: "/img/app-orbit.webp", en: ["Orbit", "Send designs to orbit and run time forward: radiation, debris, propellant and training, day after day."], fr: ["Orbite", "Envoyez vos designs en orbite et faites avancer le temps : radiations, débris, ergols et entraînement, jour après jour."] },
  { href: "/optimiser", img: "/img/app-optimiser.webp", en: ["Optimiser", "Thousands of designs checked against every wall, and the ones no other design beats on cost, time and margin."], fr: ["Optimiseur", "Des milliers de designs confrontés à chaque mur, et ceux qu'aucun autre ne bat en coût, en temps et en marge."] },
] as const;

function Tools() {
  const fr = tr("en", "fr") === "fr";
  return (
    <section className="section" id="tools">
      <div className="wrap">
        <Reveal>
          <div className="kicker">{tr("The simulator", "Le simulateur")}</div>
          <h2 className="h2">
            <Words text={tr("Four tools.", "Quatre outils.")} />
            <br />
            <Words className="dim" text={tr("One engine underneath.", "Un seul moteur dessous.")} delay={0.15} />
          </h2>
        </Reveal>
      </div>
      <Reveal className="projects-band">
        <div className="wrap projects-head">
          <span>{tr(`${projects.length} announced projects, rebuilt from catalogue parts`, `${projects.length} projets annoncés, reconstruits avec les pièces du catalogue`)}</span>
          <a href="/station">{tr("See them all", "Tous les voir")} →</a>
        </div>
        <Marquee seconds={55}>
          {projects.map((p) => (
            <a className="proj" key={p.id} href="/station">
              <span className="proj-co">{p.company}</span>
              <b>{p.name}</b>
              <i className={`proj-st st-${p.status}`}>{tr(...STATUS_LABEL[p.status])}</i>
            </a>
          ))}
        </Marquee>
      </Reveal>
      <div className="wrap tools">
        {TOOLS.map((x, i) => {
          const [name, body] = fr ? x.fr : x.en;
          return (
            <Reveal key={x.href} delay={0.06 * (i % 2)} className={`tool tool-${i}`}>
              <a href={x.href}>
                <div className="tool-text">
                  <h3>
                    {name} <span className="arrow">→</span>
                  </h3>
                  <p>{body}</p>
                </div>
                <div className="tool-frame">
                  <img src={x.img} alt={name} loading="lazy" decoding="async" />
                </div>
              </a>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}

function Method({ f }: { f: Figures }) {
  const items = t.method.items(f.parts);
  return (
    <section className="section" id="method">
      <div className="wrap">
        <Reveal>
          <div className="kicker">{t.method.kicker}</div>
          <h2 className="h2">
            <Words text={t.method.title1} />
            <br />
            <Words className="dim" text={t.method.title2} delay={0.15} />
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
        <Reveal className="method-link">
          <a href="/validation">
            {tr("See how the engine compares with spacecraft that fly and training runs that happened", "Voir comment le moteur se compare aux engins qui volent et aux entraînements réels")} <span className="arrow">→</span>
          </a>
        </Reveal>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="closing">
      <div className="closing-glow" aria-hidden />
      <div className="wrap">
        <Reveal>
          <h2 className="h1-like">
            <Words text={t.closing.title1} />
            <br />
            <Words className="dim" text={t.closing.title2} delay={0.15} />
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
  usePreloadEarth();
  const f = useFigures();
  const a = useAnswer();
  useEffect(() => {
    document.title = t.meta.landingTitle;
  }, []);
  return (
    <MotionConfig reducedMotion="user">
      <div className="site">
        <Nav />
        <Hero f={f} a={a} />
        <Problem />
        <TwoWays f={f} />
        <Findings f={f} />
        <AnswerSection a={a} />
        <Models a={a} />
        <Tools />
        <Method f={f} />
        <Closing />
        <footer className="foot">
          <div className="wrap foot-in">
            <Logo size={18} />
            <span>{t.footer}</span>
            <nav>
              <a href="/components">{tr("Components", "Composants")}</a>
              <a href="/station">Satellites</a>
              <a href="/orbit">{tr("Orbit", "Orbite")}</a>
              <a href="/optimiser">{t.nav.optimiser}</a>
              <a href="/validation">Validation</a>
              <a href={GITHUB} target="_blank" rel="noreferrer">
                {t.common.github}
              </a>
            </nav>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}

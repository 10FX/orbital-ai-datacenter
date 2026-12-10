import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion, useScroll, useTransform } from "motion/react";
import { catalog, presets } from "../engine/catalog";
import { evaluateScenario, scalingWalls } from "../engine/scenario";
import { fmt } from "../format";
import Logo from "../ui/Logo";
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
        <a href="/" aria-label="Orbital, home">
          <Logo />
        </a>
        <nav className="nav-links">
          <a href="#findings">Findings</a>
          <a href="#method">Method</a>
          <a href="/lab?view=pareto">Optimiser</a>
          <a href={GITHUB} target="_blank" rel="noreferrer">GitHub</a>
        </nav>
        <a className="btn btn-primary btn-sm" href="/lab">
          Open simulator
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
          <span className="live" /> Open-source simulator · today's hardware
        </motion.div>
        <motion.h1 initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease, delay: 0.2 }}>
          The AI data center,
          <br />
          <span className="dim">in orbit.</span>
        </motion.h1>
        <motion.p className="lede" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease, delay: 0.35 }}>
          On the ground, AI is running out of power. In orbit, the sun never sets. This simulator works out how to build the most efficient AI compute in space,
          from real hardware and first-order physics, and where physics says stop.
        </motion.p>
        <motion.div className="cta-row" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1, ease, delay: 0.5 }}>
          <a className="btn btn-primary" href="/lab">
            Open the simulator <span className="arrow">→</span>
          </a>
          <a className="btn btn-ghost" href="#findings">
            Read the findings
          </a>
        </motion.div>
      </div>
      <motion.div className="hero-strip wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1.2, delay: 0.8 }}>
        <div>
          <b className="num">{fmt(f.kgPerKw, 0)} kg</b>
          <span>launched per kW of compute</span>
        </div>
        <div>
          <b className="num">{fmt(f.satWallKw, 0)} kW</b>
          <span>the biggest practical satellite</span>
        </div>
        <div>
          <b className="num">~{near(f.stationWalls[2].mw, 10)} MW</b>
          <span>the biggest station physics allows</span>
        </div>
        <div>
          <b className="num">{fmt(f.hy.days, 0)} days</b>
          <span>to train a 10T model in orbit</span>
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
          <div className="kicker">The question</div>
        </Reveal>
        <Reveal delay={0.05}>
          <p className="statement">
            Frontier AI now needs <em>gigawatts</em>. On Earth that means new power plants, new grids and years of permits.{" "}
            <span className="dim">
              In a dawn-dusk orbit, a solar panel sees the sun almost all the time, and the cold of space takes the heat away. So why not put the data center up there?
            </span>
          </p>
        </Reveal>
        <div className="cards3">
          {[
            ["Every kilogram flies on a rocket.", "Mass per kilowatt decides the launch bill, so every block is weighed: chips, wings, radiators, batteries, structure."],
            ["Heat can only leave as light.", "With no air, radiators must glow it away. Their area grows with power, and so does their mass."],
            ["Big things get floppy.", "Huge wings and radiators vibrate, get hit by debris and must be assembled in orbit. That is where the walls are."],
          ].map(([t, d], i) => (
            <Reveal key={t} delay={0.08 * i} className="card">
              <div className="card-n num">0{i + 1}</div>
              <h3>{t}</h3>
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
          <div className="kicker">What the model finds</div>
          <h2 className="h2">
            Four answers,
            <br />
            <span className="dim">computed, not guessed.</span>
          </h2>
        </Reveal>

        <Finding
          n="01"
          kicker="One satellite"
          title={
            <>
              A satellite tops out near <span className="hl num">{fmt(f.satWallKw, 0)} kW</span>.
            </>
          }
          media={<Img src="/img/satellite.webp" alt="3D model of a 100 kW AI satellite with two solar wings" caption="Reference satellite, 100 kW, drawn at real scale." />}
        >
          <p>
            The rocket is not the limit. The solar wings are: past that size they get so long and flexible that the satellite cannot point them. A good design
            launches about <b>{fmt(f.kgPerKw, 0)} kg per kilowatt</b> of compute, and {fmt(f.wingShare * 100, 0)} % of that is wings and radiators.
          </p>
        </Finding>

        <Finding
          n="02"
          kicker="A swarm of small satellites"
          flip
          title={<>Small satellites can’t train a frontier model together.</>}
          media={
            <div className="viz">
              <div className="viz-title">Laser bandwidth per satellite, synchronous training of a 10T model</div>
              <div className="viz-bars">
                <div className="viz-row">
                  <span>Needed</span>
                  <motion.div className="viz-bar need" initial={{ width: 0 }} whileInView={{ width: "100%" }} viewport={{ once: true }} transition={{ duration: 1.4, ease }} />
                  <b className="num">{fmt(f.needTbps, 0)} Tbit/s</b>
                </div>
                <div className="viz-row">
                  <span>Available</span>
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
              <div className="viz-big num">{fmt(ratio, 0)}× short</div>
            </div>
          }
        >
          <p>
            A 10-trillion-parameter model does not fit in one satellite, so {f.csNodes} satellites must swap gradients at every step. That needs{" "}
            <b>{fmt(f.needTbps, 0)} Tbit/s</b> per satellite. Today’s laser terminals carry {fmt(f.haveTbps, 1)}.
          </p>
        </Finding>

        <Finding
          n="03"
          kicker="An assembled station"
          title={
            <>
              Stations scale to <span className="hl num">~{near(f.stationWalls[2].mw, 10)} MW</span>, then physics says stop.
            </>
          }
          media={
            <div className="viz">
              <div className="viz-title">Where a station assembled from 100 kW cells hits each wall</div>
              <div className="ladder">
                {f.stationWalls.map((w, i) => (
                  <div className="ladder-row" key={w.label}>
                    <span>{w.label}</span>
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
              <img className="viz-img" src="/img/station.webp" alt="3D model of a 100 MW station made of docked cells" loading="lazy" />
            </div>
          }
        >
          <p>
            Docking autonomous cells into a flat sheet goes much further. Past <b>{fmt(f.stationWalls[0].mw, 1)} MW</b> it outweighs the ISS, the most we have ever
            assembled. Debris strikes grow too frequent near {fmt(f.stationWalls[1].mw, 0)} MW, and a sheet {near(f.stationSpan, 100)} m wide can no longer hold its shape.
          </p>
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
            <span className="num">04</span> · The answer
          </div>
          <h2 className="h2">
            {f.hy.nodes} stations of {fmt(f.hy.nodeMw, 0)} MW,
            <br />
            <span className="dim">trained with DiLoCo.</span>
          </h2>
          <p className="lede narrow">
            Each station holds a full copy of the model and flies about 100 km from the next. They only sync now and then, so ordinary lasers are enough. Every one
            stays close to what the ISS has already proven.
          </p>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="answer-card">
            <img src="/img/hybrid.webp" alt="Six AI stations in orbit around the Earth" loading="lazy" />
            <div className="answer-stats">
              <div>
                <b className="num">{fmt(f.hy.days, 0)} days</b>
                <span>to train a 10T-parameter model</span>
              </div>
              <div>
                <b className="num">{fmt(f.hy.fleetMw, 0)} MW</b>
                <span>{fmt(f.hy.gpus / 1000, 0)}k GPUs in orbit</span>
              </div>
              <div>
                <b className="num">${fmt(f.hy.costB, 1)} B</b>
                <span>over the fleet’s life</span>
              </div>
              <div>
                <b className="num">{fmt(f.hy.vsGround, 1)}×</b>
                <span>the cost per MW of a ground data center</span>
              </div>
            </div>
          </div>
        </Reveal>
        <Reveal delay={0.15} className="cta-row center">
          <a className="btn btn-primary" href="/lab?preset=hybrid_diloco">
            Explore this design <span className="arrow">→</span>
          </a>
          <a className="btn btn-ghost" href="/lab?view=pareto">
            See all optimal designs
          </a>
        </Reveal>
      </div>
    </section>
  );
}

function Method({ f }: { f: ReturnType<typeof useFigures> }) {
  const items = [
    ["Real hardware", `${f.parts} catalogued components, from GPUs and solar cells to laser terminals and launchers. Every figure carries its source.`],
    ["First-order physics", "Power, heat, structure, orbit, debris, links and launch, each checked against a hard limit or against what has flown."],
    ["Twin engines", "A Python engine and a TypeScript one run the same model and must agree to one part in a million, checked on every commit."],
    ["Multi-objective search", "An NSGA-II optimiser explores thousands of architectures and keeps only those no other design beats on cost, time and margin."],
  ];
  return (
    <section className="section" id="method">
      <div className="wrap">
        <Reveal>
          <div className="kicker">Method</div>
          <h2 className="h2">
            Built to be checked.
            <br />
            <span className="dim">Every number, open.</span>
          </h2>
        </Reveal>
        <div className="grid4">
          {items.map(([t, d], i) => (
            <Reveal key={t} delay={0.06 * i} className="mcell">
              <h3>{t}</h3>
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
            Design your own
            <br />
            <span className="dim">orbital data center.</span>
          </h2>
          <div className="cta-row center">
            <a className="btn btn-primary" href="/lab">
              Open the simulator <span className="arrow">→</span>
            </a>
            <a className="btn btn-ghost" href={GITHUB} target="_blank" rel="noreferrer">
              View the source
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
    document.title = "Orbital · AI data centers in space";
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
          <span>Open source, MIT licence. A first-order model: estimates, not engineering sign-off.</span>
          <a href={GITHUB} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}

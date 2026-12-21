// Orbit: one page, one globe. Send satellites or constellations to orbit (from the builder or
// from the catalogue), see each group's limits, and run the mission through time at the
// chosen speed: the fleet ages on the globe (amber once a limit is passed, gone at re-entry)
// while the panels follow its compute, battery, dose and propellant.
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { catalog, presets, projects } from "../engine/catalog";
import { requiredTerminals, terminalCount } from "../engine/optical";
import { evaluateSatellite } from "../engine/satellite";
import type { ScenarioResult } from "../engine/scenario";
import type { SatelliteDesign, Scenario } from "../engine/types";
import { Select, Slider, TerminalBudget } from "../components/ConfigPanel";
import { listDesigns } from "../app/designs";
import { autoDetail, autoName, nameFor } from "../app/autoName";
import { busd, fmt, power, usd } from "../format";
import { t } from "../i18n";
import { items, presetName } from "../i18n/domain";
import { tr } from "../i18n/tr";
import HoldButton from "../ui/HoldButton";
import MorphMenu from "../ui/MorphMenu";
import Slide from "../ui/Slide";
import Switch from "../ui/Switch";
import { OrbitLayer } from "../components/OrbitFlight";
import { type FleetLook, type MissionClock } from "./ConstellationGlobe";
import GraphicsHud from "../components/GraphicsHud";
import { LaunchBadge, asAssembled, launchKind } from "../app/launch";
import { MIN_CONTACT, combine, contacts, groupIsl, newGroup, type OrbitGroup } from "./constellation";
import { EVENT, YEAR_S, lifeOf, spanYears, stateAt } from "./missionState";
import { simulateOrbit } from "../mission/simulate";
import TimeChart from "../mission/TimeChart";
import { explainGradients, explainTraining } from "../explain/explain";
import LimitSheet, { type SheetData } from "../explain/LimitSheet";
import "../mission/mission.css";
import "./orbit.css";
import { useModel } from "../app/model";
import { loadPareto } from "../components/pareto";
import { frontPick } from "../site/figures";
import { readSharePayload, shareHash } from "../app/share";

/** "Too many GPUs dead" -> "too many GPUs dead" (acronyms kept). */
const lowerFirst = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);

const KEY = "orbital.orbit.v1";

type Group = OrbitGroup & { auto?: boolean; disabled?: boolean };

function launch(groups: Group[], next: Group): Group[] {
  return [next, ...groups.map(g => ({ ...g, disabled: true }))];
}
interface State {
  groups: Group[];
  model: string;
}

const enc = (x: unknown) => btoa(encodeURIComponent(JSON.stringify(x)));
const dec = <T,>(s: string) => JSON.parse(decodeURIComponent(atob(s))) as T;

/** Opening state: a shared link (#o=), else this browser's last state, else the design open in the builder. A design sent from the builder (#add=) joins it. */
function load(seed: Scenario): { st: State; added: string | null; fresh?: boolean } {
  const h = window.location.hash.slice(1);
  let st: State | null = null;
  try {
    if (h.startsWith("o=")) st = dec<State>(h.slice(2));
  } catch {
    /* fall through */
  }
  // A link that names a preset (?preset=…) opens that preset, not this browser's last fleet.
  const sp = new URLSearchParams(window.location.search);
  const named = sp.has("preset") && sp.get("send") !== "1" && !h;
  if (!st && !named) {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as State | null;
      if (s?.groups?.length) st = s;
    } catch {
      /* fall through */
    }
  }
  const q = new URLSearchParams(window.location.search);
  const send = q.get("send") === "1";
  if (send) {
    // A preset sent from an old /mission link: add it once, then drop the flag.
    q.delete("send");
    const qs = q.toString();
    history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  }
  if (h.startsWith("add=") || (send && st)) {
    try {
      const sc = h.startsWith("add=") ? (readSharePayload(h.slice(4))?.scenario ?? dec<Scenario>(h.slice(4))) : seed;
      const base = st ?? { groups: [], model: sc.workload };
      const { name, auto } = nameFor(sc);
      const g: Group = { ...newGroup(sc, name, base.groups.length), auto };
      return { st: { ...base, groups: launch(base.groups, g) }, added: g.key };
    } catch {
      /* fall through */
    }
  }
  if (st) return { st, added: null };
  const { name, auto } = nameFor(seed);
  // First visit with a single satellite: the page swaps in a constellation that can train (see below).
  const fresh = !named && seed.fleet.planes * seed.fleet.per_plane === 1;
  return { st: { groups: [{ ...newGroup(seed, name || presetName(seed), 0), auto }], model: seed.workload }, added: null, fresh };
}

const days = (d: number | null) => (d === null ? "—" : d > 3650 ? tr(`${fmt(d / 365, 0)} years`, `${fmt(d / 365, 0)} ans`) : tr(`${fmt(d, 0)} days`, `${fmt(d, 0)} jours`));
const years = (y: number) => tr(`${fmt(y, 1)} yr`, `${fmt(y, 1)} an${y >= 2 ? "s" : ""}`);
const duration = (d: number) =>
  !Number.isFinite(d) ? "∞" : d < 60 ? tr(`${fmt(d, 0)} days`, `${fmt(d, 0)} jours`) : d < 730 ? tr(`${fmt(d / 30.4, 0)} months`, `${fmt(d / 30.4, 0)} mois`) : years(d / 365.25);

/** Mission clock for people: minutes, hours, days, then years. */
function clockLabel(s: number) {
  if (s < 3600) return `${fmt(s / 60, 0)} min`;
  if (s < 2 * 86400) return `${fmt(Math.floor(s / 3600), 0)} h ${fmt(Math.floor((s % 3600) / 60), 0).padStart(2, "0")}`;
  if (s < 120 * 86400) return tr(`day ${fmt(Math.floor(s / 86400), 0)}`, `jour ${fmt(Math.floor(s / 86400), 0)}`);
  return years(s / YEAR_S);
}

const SPEEDS: { v: number; l: () => string }[] = [
  { v: 60, l: () => "×60" },
  { v: 3600, l: () => tr("1 h/s", "1 h/s") },
  { v: 86400, l: () => tr("1 day/s", "1 j/s") },
  { v: 30.44 * 86400, l: () => tr("1 mo/s", "1 mois/s") },
  { v: YEAR_S, l: () => tr("1 yr/s", "1 an/s") },
];

/** Where a group can come from: the design open in Satellites, your designs, known projects, reference architectures. */
function sources(current: Scenario) {
  return [
    { id: "current", name: nameFor(current).name, scenario: current, kind: tr("Open in Satellites", "Ouvert dans Satellites") },
    ...listDesigns().map((d) => ({ id: `mine:${d.id}`, name: d.name, scenario: d.scenario, kind: tr("Your designs", "Vos designs") })),
    ...projects.filter((p) => p.design).map((p) => ({ id: `proj:${p.id}`, name: p.name, scenario: p.design as Scenario, kind: tr("Known projects", "Projets connus") })),
    ...presets.map((p) => ({ id: `pre:${p.id}`, name: presetName(p), scenario: p, kind: tr("Reference", "Référence") })),
  ];
}

/** How many satellites, and how they share the sky: the one choice most people come to make. */
function FleetPicker({ sc, r, rangeKm, onChange }: { sc: Scenario; r?: ScenarioResult; rangeKm: number; onChange: (f: Scenario["fleet"]) => void }) {
  const f = sc.fleet;
  const spread = f.layout === "walker";
  const total = f.planes * f.per_plane;
  const int = (v: number) => Math.max(1, Math.round(v));
  const nodes = r?.fleet.nodes ?? total;
  const gap = r?.fleet.neighbour_km ?? 0;
  const enough = terminalCount(sc) >= requiredTerminals(sc.fleet);
  const linked = nodes <= 1 || (rangeKm > 0 && gap <= rangeKm);
  const PICKS: { l: string; f: Partial<Scenario["fleet"]> }[] = [
    { l: tr("One", "Un seul"), f: { layout: "walker", planes: 1, per_plane: 1 } },
    { l: tr("Ring of 12", "Anneau de 12"), f: { layout: "walker", planes: 1, per_plane: 12 } },
    { l: "6 × 10", f: { layout: "walker", planes: 6, per_plane: 10 } },
    { l: "10 × 20", f: { layout: "walker", planes: 10, per_plane: 20 } },
    { l: tr("Formation of 6", "Formation de 6"), f: { layout: "cluster", planes: 1, per_plane: 6, cluster_spacing_km: 100 } },
  ];
  return (
    <div className="og-fleet">
      <div className="field">
        <label className="field-label">{tr("How many satellites", "Combien de satellites")}</label>
        <div className="og-picks">
          {PICKS.map((p) => {
            const on = p.f.layout === f.layout && p.f.planes === f.planes && p.f.per_plane === f.per_plane;
            return (
              <button key={p.l} className={`chip sm ${on ? "on" : ""}`} onClick={() => onChange({ ...f, phasing: 1, ...p.f })}>
                {p.l}
              </button>
            );
          })}
        </div>
      </div>
      <div className="field">
        <Slide className="og-mode">
          <button className={spread ? "on" : ""} onClick={() => onChange({ ...f, layout: "walker" })}>
            {tr("Spread around the Earth", "Répartis autour de la Terre")}
          </button>
          <button className={!spread ? "on" : ""} onClick={() => onChange({ ...f, layout: "cluster", planes: 1, per_plane: total })}>
            {tr("Flying together", "En formation")}
          </button>
        </Slide>
      </div>
      {spread ? (
        <>
          <Slider
            label={tr("Orbital planes", "Plans orbitaux")}
            value={f.planes}
            min={1}
            max={40}
            onChange={(v) => {
              const planes = int(v);
              onChange({ ...f, planes, phasing: Math.min(f.phasing, planes - 1) });
            }}
            hint={tr("Rings at different angles around the Earth.", "Des anneaux inclinés différemment autour de la Terre.")}
          />
          <Slider label={tr("Satellites per plane", "Satellites par plan")} value={f.per_plane} min={1} max={200} log onChange={(v) => onChange({ ...f, per_plane: int(v) })} />
        </>
      ) : (
        <>
          <Slider label={tr("Satellites", "Satellites")} value={f.per_plane} min={1} max={200} log onChange={(v) => onChange({ ...f, planes: 1, per_plane: int(v) })} />
          <Slider label={t.config.spacing} unit="km" value={f.cluster_spacing_km} min={0.1} max={500} step={0.1} onChange={(v) => onChange({ ...f, cluster_spacing_km: v })} hint={tr("Distance between neighbours in the formation.", "Distance entre voisins dans la formation.")} />
        </>
      )}
      <div className={`og-fleet-sum ${linked ? "ok" : "bad"}`}>
        <b className="num">
          {fmt(nodes, 0)} {nodes > 1 ? tr("satellites", "satellites") : tr("satellite", "satellite")}
        </b>
        <span>
          {spread && f.planes > 1 ? tr(`${f.planes} planes of ${f.per_plane}`, `${f.planes} plans de ${f.per_plane}`) : spread ? tr("one ring", "un anneau") : tr("in formation", "en formation")}
          {nodes > 1 ? tr(`, nearest neighbour ${fmt(gap, gap < 10 ? 1 : 0)} km`, `, voisin le plus proche à ${fmt(gap, gap < 10 ? 1 : 0)} km`) : ""}
        </span>
        {nodes > 1 ? (
          <span className="og-fleet-link">
            {rangeKm <= 0
              ? tr("No laser terminal: they cannot talk to each other.", "Pas de terminal laser : ils ne peuvent pas se parler.")
              : !enough ? tr("Not enough terminals for all neighbours.", "Trop peu de terminaux pour relier tous les voisins.")
              : linked
                ? tr(`Lasers reach ${fmt(rangeKm, 0)} km: neighbours are linked.`, `Les lasers portent à ${fmt(rangeKm, 0)} km : les voisins sont reliés.`)
                : tr(`Lasers reach only ${fmt(rangeKm, 0)} km: neighbours are out of range. Add satellites per plane.`, `Les lasers ne portent qu'à ${fmt(rangeKm, 0)} km : les voisins sont hors de portée. Ajoutez des satellites par plan.`)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Everything that can be sent to orbit, by kind. Listed when the menu opens: saved designs may have changed. */
function SendList({ seed, onPick }: { seed: Scenario; onPick: (src: ReturnType<typeof sources>[number]) => void }) {
  const [srcs] = useState(() => sources(seed));
  return (
    <div className="og-pick">
      {[...new Set(srcs.map((x) => x.kind))].map((kind) => (
        <div key={kind}>
          <div className="eyebrow">{kind}</div>
          {srcs.filter((x) => x.kind === kind).map((x) => (
            <button key={x.id} type="button" role="menuitem" className="mm-item" onClick={() => onPick(x)}>{x.name}</button>
          ))}
        </div>
      ))}
    </div>
  );
}

function Settings({ g, r, onChange }: { g: Group; r?: ScenarioResult; onChange: (g: Group) => void }) {
  const sc = g.scenario;
  const s = sc.satellite;
  const set = (p: Partial<Scenario>) => onChange({ ...g, scenario: { ...sc, ...p } });
  const sat = <K extends keyof SatelliteDesign>(k: K, v: SatelliteDesign[K]) => set({ satellite: { ...s, [k]: v } });
  const rangeKm = s.isl_count > 0 ? (catalog.isl_terminals.find((x) => x.id === s.isl)?.range_km ?? 0) : 0;
  return (
    <div className="og-set">
      <div className="field">
        <label className="field-label">{tr("Name", "Nom")}</label>
        <input className="og-name" value={g.name} onChange={(e) => onChange({ ...g, name: e.target.value, auto: false })} />
      </div>
      <FleetPicker sc={sc} r={r} rangeKm={rangeKm} onChange={(fleet) => set({ fleet })} />
      <div className="og-set-h">{tr("Orbit", "Orbite")}</div>
      <Select label={t.config.orbit} value={s.orbit} options={[{ id: "sso_dawn_dusk", name: t.config.sso }, { id: "inclined", name: t.config.inclined }]} onChange={(v) => sat("orbit", v as SatelliteDesign["orbit"])} />
      <Slider label={t.config.altitude} unit="km" value={s.altitude_km} min={350} max={1500} step={10} onChange={(v) => sat("altitude_km", v)} />
      {s.orbit === "inclined" ? <Slider label={t.config.inclination} unit="°" value={s.inclination_deg} min={0} max={120} onChange={(v) => sat("inclination_deg", v)} /> : null}
      <TerminalBudget sc={sc} />
      <Slider label={t.config.terminals} value={s.isl_count} min={0} max={32} onChange={(v) => sat("isl_count", Math.round(v))} />
      <Select label={t.config.laser} value={s.isl} options={items(catalog.isl_terminals)} onChange={(v) => sat("isl", v)} />
      <div className="og-set-h">{tr("Position against the other groups", "Position face aux autres groupes")}</div>
      <Slider label={tr("Along the orbit", "Le long de l'orbite")} unit="°" value={g.phaseDeg} min={0} max={359} onChange={(v) => onChange({ ...g, phaseDeg: v })} />
      <Slider label={tr("Plane rotation", "Rotation du plan")} unit="°" value={g.raanOffsetDeg} min={-180} max={180} onChange={(v) => onChange({ ...g, raanOffsetDeg: v })} />
      <a className="og-open" href={`/station${shareHash(sc)}`}>{tr("Open in Satellites", "Ouvrir dans Satellites")} →</a>
    </div>
  );
}

function Tile({ v, l, sub, tone }: { v: string; l: string; sub?: string; tone?: "ok" | "warn" | "bad" }) {
  return (
    <div className={`mt-tile ${tone ? `t-${tone}` : ""}`}>
      <div className="mt-v num">{v}</div>
      <div className="mt-l">{l}</div>
      {sub ? <div className="mt-s">{sub}</div> : null}
    </div>
  );
}

export default function OrbitPage({ seed, webgl, focus, selected, onFocusView }: { onFocusView: () => void; seed: Scenario; webgl: boolean; focus: boolean; selected: React.MutableRefObject<Scenario | null> }) {
  const [boot] = useState(() => load(seed));
  const [st, setSt] = useState<State>(boot.st);
  // The model to train is chosen in the header, for the whole site.
  const [model] = useModel();
  useEffect(() => {
    setSt((s) => (s.model === model ? s : { ...s, model, groups: s.groups.map((g) => (g.auto ? { ...g, name: autoName({ ...g.scenario, workload: model }) } : g)) }));
  }, [model]);
  const [sel, setSel] = useState<string | null>(boot.added ?? boot.st.groups.find(g => !g.disabled)?.key ?? null);
  // First visit: open on a fleet that trains the model (the 60-day design of the published front),
  // rather than one satellite that cannot. The visitor's own design is one click away (Send to orbit).
  useEffect(() => {
    if (!boot.fresh) return;
    let live = true;
    loadPareto().then((d) => {
      const pick = frontPick(d, 60);
      if (!live || !pick) return;
      const sc = { ...pick.sc, workload: model, id: undefined };
      const g = { ...newGroup(sc, autoName(sc), 0), auto: true };
      setSt((s) => (s.groups.length === 1 && s.groups[0].key === boot.st.groups[0].key ? { ...s, groups: [g] } : s));
      setSel((k) => (k === boot.st.groups[0].key ? g.key : k));
    });
    return () => {
      live = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [editing, setEditing] = useState<string | null>(null);
  const [tab, setTab] = useState<"life" | "train">(boot.added ? "life" : "train");
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  /** Group the camera rides along with (close-up), by key. */
  const [near, setNear] = useState<string | null>(null);

  // Designs past one launch fly as what they are: modules assembled in orbit, each with its own lasers.
  const active = useMemo(() => st.groups.filter(g => !g.disabled), [st]);
  const groups = useMemo(() => active.map(g => {
    const original = {...g.scenario, workload: st.model};
    const scenario = asAssembled(original);
    // The per-cell budget is lossy. Keep the actual design for the 3D magnifier.
    return {...g, scenario, assembly: scenario !== original ? original : undefined};
  }), [active, st.model]);
  const nearIdx = near ? groups.findIndex((g) => g.key === near) : -1;
  const cs = useMemo(() => contacts(groups), [groups]);
  const comb = useMemo(() => combine(groups, cs), [groups, cs]);
  const lives = useMemo(() => groups.map((g) => lifeOf(g.scenario)), [groups]);
  const maxYears = Math.max(0.5, ...lives.map(spanYears));

  // ---------- mission clock ----------
  const clock = useRef<MissionClock>({ vis: 0, age: 0, speed: 86400, playing: true, maxAge: maxYears * YEAR_S });
  const [speed, setSpeedState] = useState(clock.current.speed);
  const [playing, setPlaying] = useState(true);
  const [age, setAge] = useState(0);
  clock.current.maxAge = maxYears * YEAR_S;
  clock.current.onEnd = () => setPlaying(false);
  useEffect(() => {
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const c = clock.current;
      // Without WebGL there is no globe to run the clock: advance the mission age here.
      if (!webgl && c.playing) {
        c.age = Math.min(c.maxAge, c.age + Math.min((now - last) / 1000, 0.5) * c.speed);
        if (c.age >= c.maxAge) { c.playing = false; c.onEnd?.(); }
      }
      last = now;
      setAge(c.age);
    }, 200);
    return () => clearInterval(id);
  }, [webgl]);
  const setSpeed = (v: number) => { clock.current.speed = v; setSpeedState(v); };
  const play = (on: boolean) => {
    if (on && clock.current.age >= clock.current.maxAge) clock.current.age = 0;
    clock.current.playing = on;
    setPlaying(on);
  };
  const seek = (s: number) => { clock.current.age = s; setAge(s); };
  const ageY = age / YEAR_S;
  const states = useMemo(() => lives.map((l) => stateAt(l, ageY)), [lives, ageY]);
  const appearance = states.map(s => !s.alive ? "x" : s.passed.some(e => e.id !== "reentry") || s.compute < 0.98 ? "!" : ".").join("");
  const looks = useMemo<FleetLook[]>(() => Array.from(appearance, c => ({ alive: c !== "x", tone: c === "!" ? "warn" : "ok" })), [appearance]);

  // ---------- persistence: shareable URL and this browser ----------
  const write = useRef<(updateUrl?: boolean) => void>(() => {});
  write.current = (updateUrl = true) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(st));
    } catch {
      /* ignore */
    }
    if (updateUrl) history.replaceState(null, "", `/orbit${window.location.search}#o=${enc(st)}`);
  };
  useEffect(() => {
    const id = setTimeout(() => write.current(), 300);
    return () => clearTimeout(id);
  }, [st]);
  useEffect(() => () => write.current(location.pathname === "/orbit"), []);

  const setGroup = (key: string, g: Group) =>
    setSt((s) => ({ ...s, groups: s.groups.map((x) => (x.key === key ? (g.auto ? { ...g, name: autoName({ ...g.scenario, workload: s.model }) } : g) : x)) }));
  const remove = (key: string) => {
    setSt((s) => ({ ...s, groups: s.groups.filter((x) => x.key !== key) }));
    if (sel === key) setSel(active.find((x) => x.key !== key)?.key ?? null);
    if (near === key) setNear(null);
  };
  const toggle = (group: Group) => {
    setSt(s => ({ ...s, groups: s.groups.map(g => g.key === group.key ? { ...g, disabled: !g.disabled } : g) }));
    if (near === group.key) setNear(null);
    if (editing === group.key) setEditing(null);
    if (group.disabled) setSel(group.key);
    else if (sel === group.key) setSel(active.find(g => g.key !== group.key)?.key ?? null);
  };
  const add = (src: ReturnType<typeof sources>[number]) => {
    const { name, auto } = nameFor(src.scenario);
    const g: Group = { ...newGroup(src.scenario, src.id === "current" || auto ? name : src.name, st.groups.length), auto: src.id === "current" ? auto : false };
    setSt((s) => ({ ...s, groups: launch(s.groups, g) }));
    setNear(null);
    setEditing(null);
    setSel(g.key);
    setTab("life");
    seek(0);
    play(true);
  };

  const T = comb.totals;
  const best = comb.best;
  const si = Math.max(0, groups.findIndex((g) => g.key === sel));
  const sg = groups[si];
  useEffect(() => { selected.current = active[si]?.scenario ?? null; }, [selected, active, si]);
  const life = lives[si] ?? (sg ? lifeOf(sg.scenario) : null);
  const now = states[si];
  const satRes = useMemo(() => (sg ? evaluateSatellite(sg.scenario.satellite, catalog) : null), [sg]);
  const orbit = useMemo(() => (sg && satRes ? simulateOrbit(sg.scenario.satellite, catalog, undefined, satRes) : null), [sg, satRes]);

  const timebar = (
    <div className="tbar">
      <button className="tbar-play" onClick={() => play(!playing)} aria-label={playing ? tr("Pause", "Pause") : tr("Play", "Lecture")}>
        {playing ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="5" y="4" width="5" height="16" rx="1.5" /><rect x="14" y="4" width="5" height="16" rx="1.5" /></svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" /></svg>
        )}
      </button>
      <div className="tbar-time">
        <b className="num">{clockLabel(age)}</b>
        <span>{tr("in orbit", "en orbite")}</span>
      </div>
      <input
        className="tbar-scrub"
        type="range"
        min={0}
        max={1000}
        value={Math.round((age / (maxYears * YEAR_S)) * 1000)}
        onChange={(e) => seek((Number(e.target.value) / 1000) * maxYears * YEAR_S)}
        aria-label={tr("Mission time", "Temps de mission")}
        style={{ ["--p" as string]: `${(age / (maxYears * YEAR_S)) * 100}%` }}
      />
      <Slide className="lang tbar-speed" role="group" aria-label={tr("Speed", "Vitesse")}>
        {SPEEDS.map((x) => (
          <button key={x.v} className={speed === x.v ? "on" : ""} onClick={() => setSpeed(x.v)}>{x.l()}</button>
        ))}
      </Slide>
    </div>
  );

  return (
    <>
      {webgl && <OrbitLayer groups={groups} results={comb.results} clock={clock} looks={looks}
        focus={nearIdx >= 0 && looks[nearIdx]?.alive ? nearIdx : null}>
        <div className="overlay tr">
          <GraphicsHud />
        </div>
        {nearIdx >= 0 ? (
          <button className="og-back btn btn-sm" onClick={() => setNear(null)}>
            <span aria-hidden>←</span> {tr("Back to the globe", "Retour au globe")}
            <span className="og-back-name">{groups[nearIdx].name}</span>
          </button>
        ) : null}
        {timebar}
      </OrbitLayer>}
      <AnimatePresence initial={false}>
        {!focus ? (
          <motion.aside key="ol" className="panel panel-left" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
            <div className="panel-section">
              <div className="eyebrow">{tr("In orbit", "En orbite")}</div>
              <MorphMenu block light className="btn btn-primary btn-sm full" label={tr("Send to orbit", "Envoyer en orbite")} button={tr("+ Send to orbit", "+ Envoyer en orbite")}>
                {(close) => <SendList seed={seed} onPick={(src) => { close(); add(src); }} />}
              </MorphMenu>
            </div>
            <div className="og-list">
              {groups.map((g, i) => {
                const r = comb.results[i];
                const k = r ? launchKind(r, g.scenario) : null;
                const s = states[i];
                const on = sel === g.key;
                return (
                  <div key={g.key} className={`og-item ${on ? "sel" : ""}`}>
                    <div className="og-item-head" role="button" tabIndex={0} onClick={() => setSel(g.key)} onKeyDown={(e) => e.target === e.currentTarget && e.key === "Enter" && setSel(g.key)}>
                      <span className="og-dot sm" style={{ background: g.color, color: g.color }} />
                      <div className="og-item-txt">
                        <div className="og-item-name">{g.name}</div>
                        <div className="og-item-sub num">
                          {r ? `${autoDetail(g.scenario, r)} · ` : ""}{fmt(g.scenario.satellite.altitude_km, 0)} km
                          {s && !s.alive ? <span className="og-st bad"> · {tr("re-entered", "rentré")}</span> : s && s.compute < 0.98 ? <span className="og-st warn"> · {fmt(s.compute * 100, 0)} %</span> : null}
                        </div>
                      </div>
                      <Switch checked settle={300} onChange={() => toggle(g)} aria-label={g.name} title={tr("Deactivate", "Désactiver")} />
                      <button disabled={s && !s.alive} className={`og-ico ${near === g.key ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); onFocusView(); setNear((x) => (x === g.key ? null : g.key)); setSel(g.key); }} aria-label={tr("Close-up on a satellite", "Voir un satellite de près")}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5M11 8v6M8 11h6" /></svg>
                      </button>
                      <button className={`og-ico ${editing === g.key ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); setEditing((x) => (x === g.key ? null : g.key)); setSel(g.key); }} aria-label={tr("Settings", "Réglages")}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
                      </button>
                      <HoldButton className="og-ico del" onConfirm={() => remove(g.key)} label={tr("Remove from orbit", "Retirer de l'orbite")}
                        icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>} />
                    </div>
                    {on && editing !== g.key ? (
                      <button className="og-edit" onClick={() => setEditing(g.key)}>
                        {tr("Number of satellites, orbit, lasers", "Nombre de satellites, orbite, lasers")}
                        <span aria-hidden>›</span>
                      </button>
                    ) : null}
                    {editing === g.key ? (
                      <div className="og-item-body">
                        {k ? <div className="field" style={{ marginBottom: 10 }}><LaunchBadge k={k} /></div> : null}
                        <Settings g={active[i]} r={r} onChange={(ng) => setGroup(g.key, ng)} />
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {st.groups.some(g => g.disabled) && <div className="og-saved">
                <div className="eyebrow">{tr("Inactive", "Désactivés")}</div>
                {st.groups.filter(g => g.disabled).map(g => (
                  <div className="og-item-head" key={g.key}>
                    <span className="og-dot sm" />
                    <div className="og-item-txt">
                      <div className="og-item-name">{g.name}</div>
                      <div className="og-item-sub">{fmt(g.scenario.satellite.altitude_km, 0)} km</div>
                    </div>
                    <Switch checked={false} settle={300} onChange={() => toggle(g)} aria-label={g.name} title={tr("Activate", "Activer")} />
                    <HoldButton className="og-ico del" onConfirm={() => remove(g.key)} label={tr("Remove from orbit", "Retirer de l'orbite")}
                      icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>} />
                  </div>
                ))}
              </div>}
              {!st.groups.length ? <p className="og-empty">{tr("Nothing in orbit yet. Send a satellite or a constellation.", "Rien en orbite pour l'instant. Envoyez un satellite ou une constellation.")}</p> : null}
            </div>
          </motion.aside>
        ) : null}
        {!focus ? (
          <motion.aside key="or" className="panel panel-right" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
            <div className="panel-section og-tabs">
              <Slide className="lang">
                <button className={tab === "life" ? "on" : ""} onClick={() => setTab("life")}>{tr("Life in orbit", "Vie en orbite")}</button>
                <button className={tab === "train" ? "on" : ""} onClick={() => setTab("train")}>{tr("Training", "Entraînement")}</button>
              </Slide>
            </div>

            {tab === "life" && sg && life && now ? (
              <>
                <div className="panel-section">
                  <div className="og-life-head">
                    <span className="og-dot sm" style={{ background: sg.color }} />
                    <span className="og-life-name">{sg.name}</span>
                  </div>
                  <div className={`og-big num ${!now.alive ? "t-bad" : now.compute < 0.98 ? "t-warn" : ""}`}>{now.alive ? `${fmt(now.compute * 100, 0)} %` : tr("Re-entered", "Rentré")}</div>
                  <p className="og-sub">
                    {now.alive
                      ? tr(`of full compute at ${clockLabel(age)}.`, `du calcul complet à ${clockLabel(age)}.`)
                      : tr("Drag brought it down: it burned up in the atmosphere.", "La traînée l'a fait redescendre : il a brûlé dans l'atmosphère.")}
                    {now.next && now.alive ? tr(` Next: ${lowerFirst(EVENT[now.next.id][0])} at ${years(now.next.years)}.`, ` Prochain : ${lowerFirst(EVENT[now.next.id][1])} à ${years(now.next.years)}.`) : ""}
                  </p>
                </div>
                <div className="og-tiles">
                  <Tile v={life.events[0] ? years(life.events[0].years) : "—"} l={tr("First limit", "Première limite")} sub={life.events[0] ? tr(EVENT[life.events[0].id][0], EVENT[life.events[0].id][1]) : tr("none within 1.5× its life", "aucune avant 1,5× sa vie")} tone={life.events[0] && life.events[0].years < life.lifetime_years - 0.05 ? "bad" : undefined} />
                  <Tile v={`${fmt(life.dose_krad_lifetime * Math.min(1, ageY / life.lifetime_years), 2)} krad`} l={tr("Dose so far", "Dose reçue")} sub={tr(`HBM tolerates ~${fmt(satRes?.radiation.tid_tolerance_krad ?? 0, 0)} krad`, `la HBM tolère ~${fmt(satRes?.radiation.tid_tolerance_krad ?? 0, 0)} krad`)} />
                  <Tile v={fmt(life.crashes_lifetime * Math.min(1.5, ageY / life.lifetime_years), 0)} l={tr("GPU or host crashes", "Plantages GPU ou hôte")} sub={tr("from protons, so far", "dus aux protons, jusqu'ici")} />
                  <Tile v={duration(life.reentry_days)} l={tr("Re-entry without thrust", "Rentrée sans poussée")} sub={tr(`sinks ${fmt(life.decay_km_per_day * 1000, 0)} m a day`, `descend de ${fmt(life.decay_km_per_day * 1000, 0)} m par jour`)} tone={Number.isFinite(life.thruster_duty) ? undefined : "warn"} />
                </div>
                <div className="panel-section og-chart">
                  <TimeChart
                    title={tr("Share of each limit used (%)", "Part de chaque limite consommée (%)")}
                    x={life.samples.map((x) => x.years)}
                    series={([
                      ["power", tr("Power", "Puissance"), "#338ced"],
                      ["battery", tr("Battery", "Batterie"), "#e76624"],
                      ["dose", tr("Dose", "Dose"), "#00a888"],
                      ["propellant", tr("Propellant", "Ergol"), "#d28e05"],
                      ["debris", tr("Debris", "Débris"), "#e24d8b"],
                      ["gpus", tr("GPUs lost", "GPU perdus"), "#8b6cf0"],
                    ] as const).filter(([k]) => life.samples.some((x) => x.use[k] > 0.001)).map(([k, label, color]) => ({ id: k, label, color, values: life.samples.map((x) => Math.min(200, x.use[k] * 100)) }))}
                    yMin={0}
                    yMax={150}
                    yTicks={[0, 50, 100, 150]}
                    refs={[{ y: 100, label: tr("limit", "limite") }]}
                    vlines={[{ x: Math.min(ageY, spanYears(life)), label: tr("now", "maintenant") }, { x: life.lifetime_years, label: tr("design life", "durée de vie") }]}
                    fmtY={(v) => fmt(v, 0)}
                    fmtX={(v) => years(v)}
                    xTicks={[0, life.lifetime_years / 2, life.lifetime_years, spanYears(life)].map((v) => Number(v.toFixed(1)))}
                    hover={hover}
                    onHover={setHover}
                    height={170}
                  />
                </div>
                <div className="panel-section">
                  <div className="eyebrow">{tr("What happens, and when", "Ce qui arrive, et quand")}</div>
                  <ol className="og-events">
                    {life.events.length ? life.events.map((e) => (
                      <li key={e.id} className={e.years <= ageY ? "done" : ""} onClick={() => seek(e.years * YEAR_S)}>
                        <span className="num">{years(e.years)}</span>
                        <b>{tr(EVENT[e.id][0], EVENT[e.id][1])}</b>
                      </li>
                    )) : <li><b>{tr("Nothing fails within 1.5× its design life.", "Rien ne lâche avant 1,5× sa durée de vie.")}</b></li>}
                  </ol>
                </div>
                {orbit ? (
                  <div className="panel-section">
                    <div className="eyebrow">{tr("One orbit", "Une orbite")}</div>
                    <div className="og-orbit">
                      <div><b className="num">{orbit.eclipse_min > 0.05 ? `${fmt(orbit.eclipse_min, 0)} min` : tr("none", "aucune")}</b><span>{tr("eclipse", "éclipse")} / {fmt(orbit.period_min, 0)} min</span></div>
                      <div><b className={`num ${orbit.brownout ? "t-bad" : ""}`}>{fmt(orbit.soc_min * 100, 0)} %</b><span>{tr("battery, lowest", "batterie au plus bas")}</span></div>
                      <div><b className={`num ${orbit.junction_max_k > orbit.junction_limit_k ? "t-bad" : ""}`}>{fmt(orbit.junction_max_k, 0)} K</b><span>{tr(`GPU peak / ${fmt(orbit.junction_limit_k, 0)} K`, `pic GPU / ${fmt(orbit.junction_limit_k, 0)} K`)}</span></div>
                      <div><b className="num">{fmt(orbit.compute_delivered * 100, 0)} %</b><span>{tr("compute delivered", "calcul fourni")}</span></div>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {tab === "life" && !sg ? <div className="panel-section"><p className="og-sub">{tr("Send something to orbit to watch it live.", "Envoyez quelque chose en orbite pour le voir vivre.")}</p></div> : null}

            {tab === "train" ? (
              <>
                <div className="panel-section">
                  <div className="eyebrow">{tr("Training time", "Durée d'entraînement")}</div>
                  <div
                    className={`og-big num${best ? " og-click" : ""}`}
                    role={best ? "button" : undefined}
                    tabIndex={best ? 0 : undefined}
                    onClick={() => {
                      if (!best) return;
                      const k = best.cluster[0];
                      const gpus = best.cluster.reduce((x, i) => x + comb.results[i].fleet.gpus, 0);
                      setSheet({ title: tr("Training time", "Durée d'entraînement"), ex: explainTraining(groups[k].scenario, comb.results[k], best.days, gpus), id: "training" });
                    }}
                  >
                    {best ? days(best.days) : "—"}
                  </div>
                  <p className="og-sub">
                    {best
                      ? best.cluster.length > 1
                        ? tr(`${best.cluster.length} groups linked by laser train together (DiLoCo).`, `${best.cluster.length} groupes reliés par laser entraînent ensemble (DiLoCo).`)
                        : tr(`Fastest group alone: ${groups[best.cluster[0]].name}.`, `Groupe le plus rapide seul : ${groups[best.cluster[0]].name}.`)
                      : tr("No group can train this model: it does not fit or its links are too slow.", "Aucun groupe ne peut entraîner ce modèle : il ne tient pas ou les liens sont trop lents.")}
                  </p>
                </div>
                <div className="kpis og-kpis">
                  <div><b className="num">{fmt(T.nodes, 0)}</b><span>{tr("nodes", "nœuds")}</span></div>
                  <div><b className="num">{power(T.power_mw * 1000)}</b><span>{tr("of compute", "de calcul")}</span></div>
                  <div><b className="num">{T.capex >= 1e9 ? busd(T.capex / 1e9) : usd(T.capex)}</b><span>{tr("hardware + launch", "matériel + lancement")}</span></div>
                  <div><b className="num">{fmt(((T.power_mw * 1e6) / Math.max(1, T.capex)) * 1000, 1)}</b><span>{tr("W per k$", "W par k$")}</span></div>
                </div>
                <div className="panel-section">
                  <div className="eyebrow">{tr("Inside each group", "Dans chaque groupe")}</div>
                  {groups.map((g, i) => {
                    const r = comb.results[i];
                    const range = r.limits.find((l) => l.id === "isl_range");
                    const ports = r.limits.find(l => l.id === "isl_terminals");
                    const bw = r.limits.find((l) => l.id === "isl_bandwidth");
                    return (
                      <div
                        key={g.key}
                        className="og-row og-click"
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          setSheet(
                            r.fleet.nodes > 1
                              ? { title: `${g.name} · ${tr("gradient exchange", "échange des gradients")}`, ex: explainGradients(g.scenario, r), id: "gradients", head: bw ? { value: fmt(bw.value, 2), limit: `${fmt(bw.limit, 2)} Tb/s`, ratio: bw.ratio } : undefined }
                              : { title: `${g.name} · ${tr("training time", "durée d'entraînement")}`, ex: explainTraining(g.scenario, r, r.workload.train_days), id: "training" },
                          )
                        }
                      >
                        <span className="og-dot sm" style={{ background: g.color }} />
                        <span className="og-row-name">{g.name}</span>
                        <span className="og-row-val num">
                          {r.fleet.nodes < 2 ? (
                            <span className="muted">{tr("single node", "nœud unique")}</span>
                          ) : (
                            <>
                              {ports && ports.ratio > 1 && <span style={{color:"var(--bad)"}}>{ports.limit}/{ports.value} {tr("terminals", "terminaux")} · </span>}
                              <span style={{ color: range && range.ratio > 1 ? "var(--bad)" : "var(--ok)" }}>{fmt(r.fleet.neighbour_km, r.fleet.neighbour_km < 10 ? 2 : 0)} / {fmt(groupIsl(g).range_km, 0)} km</span>
                              {bw ? <span style={{ color: bw.ratio > 1 ? "var(--bad)" : "var(--ok)" }}> · {fmt(bw.value, 2)} / {fmt(bw.limit, 2)} Tb/s</span> : null}
                            </>
                          )}
                        </span>
                        <span className="og-row-days num">{days(r.workload.train_days)}</span>
                      </div>
                    );
                  })}
                </div>
                {cs.length ? (
                  <div className="panel-section">
                    <div className="eyebrow">{tr("Between groups", "Entre les groupes")}</div>
                    {cs.map((c) => (
                      <div key={`${c.a}-${c.b}`} className="og-row">
                        <span className="og-pair">
                          <span className="og-dot sm" style={{ background: groups[c.a].color }} />
                          <span className="og-dot sm" style={{ background: groups[c.b].color }} />
                        </span>
                        <span className="og-row-name">
                          {fmt(c.minKm, c.minKm < 10 ? 1 : 0)}–{fmt(c.maxKm, 0)} km
                          <span className="muted"> · {tr("reach", "portée")} {fmt(c.rangeKm, 0)} km</span>
                        </span>
                        <span className="og-row-days num" style={{ color: c.inRange >= MIN_CONTACT ? "var(--ok)" : c.inRange > 0 ? "var(--warn)" : "var(--bad)" }}>
                          {fmt(c.inRange * 100, 0)} %
                        </span>
                      </div>
                    ))}
                    <p className="og-foot">
                      {tr(
                        `Share of the time the closest nodes are within laser range. Groups linked at least ${MIN_CONTACT * 100} % of the time can share one training run.`,
                        `Part du temps où les nœuds les plus proches sont à portée laser. Les groupes reliés au moins ${MIN_CONTACT * 100} % du temps peuvent partager un même entraînement.`,
                      )}
                    </p>
                  </div>
                ) : null}
              </>
            ) : null}
          </motion.aside>
        ) : null}
      </AnimatePresence>
      <LimitSheet data={sheet} onClose={() => setSheet(null)} />
    </>
  );
}

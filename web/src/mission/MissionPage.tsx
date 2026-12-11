import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import AppHeader from "../app/AppHeader";
import { listDesigns } from "../app/designs";
import { catalog, presets, projects } from "../engine/catalog";
import { evaluateSatellite } from "../engine/satellite";
import type { Scenario } from "../engine/types";
import { fmt } from "../format";
import { presetName } from "../i18n/domain";
import { tr } from "../i18n/tr";
import Seg from "../ui/Seg";
import { simulateLife, simulateOrbit, type LifeEventId } from "./simulate";
import TimeChart from "./TimeChart";
import "../app/app.css";
import "../pages/components.css";
import "./mission.css";

// Categorical slots, dark steps (validated on the page surface).
const C = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"];

function fromHash(): Scenario | null {
  try {
    const h = window.location.hash.slice(1);
    return h.startsWith("s=") ? (JSON.parse(decodeURIComponent(atob(h.slice(2)))) as Scenario) : null;
  } catch {
    return null;
  }
}

interface Choice { id: string; name: string; scenario: Scenario; kind: string }

function choices(current: Scenario | null): Choice[] {
  return [
    ...(current ? [{ id: "current", name: current.name || presetName(current) || tr("Design from the builder", "Design du constructeur"), scenario: current, kind: tr("Open now", "Ouvert") }] : []),
    ...listDesigns().map((d) => ({ id: `mine:${d.id}`, name: d.name, scenario: d.scenario, kind: tr("Your designs", "Vos designs") })),
    ...projects.filter((p) => p.design).map((p) => ({ id: `proj:${p.id}`, name: p.name, scenario: p.design as Scenario, kind: tr("Known projects", "Projets connus") })),
    ...presets.map((p) => ({ id: `pre:${p.id}`, name: presetName(p), scenario: p, kind: tr("Reference", "Référence") })),
  ];
}

const EVENT: Record<LifeEventId, [string, string, string, string]> = {
  compute: ["Compute starts to drop", "Le calcul commence à baisser", "The arrays or the battery no longer carry full compute through every orbit.", "Les panneaux ou la batterie ne tiennent plus le calcul complet sur toute l'orbite."],
  power: ["Arrays fall short", "Panneaux insuffisants", "Radiation-aged cells no longer feed the load and recharge the battery.", "Les cellules usées par les radiations ne couvrent plus les charges et la recharge."],
  battery: ["Battery too small for the eclipse", "Batterie trop petite pour l'éclipse", "Cycling has worn the pack below what one eclipse and the safe-mode reserve need.", "Les cycles ont usé la batterie sous le besoin d'une éclipse et de la réserve de survie."],
  dose: ["Dose limit reached", "Limite de dose atteinte", "Total dose, with the ×2 design margin, reaches what commercial HBM tolerates.", "La dose cumulée, avec la marge ×2, atteint ce que tolère la HBM commerciale."],
  propellant: ["Propellant runs out", "Plus d'ergol", "From here drag pulls the satellite down.", "À partir d'ici, la traînée fait redescendre le satellite."],
  debris: ["Debris budget used", "Budget débris épuisé", "Expected impacts of 1–10 cm debris pass what the design rule allows over the lifetime.", "Les impacts attendus de débris de 1 à 10 cm dépassent ce que la règle de conception permet sur la vie."],
  reentry: ["Re-entry", "Rentrée atmosphérique", "No thrusters: drag brings it down to ~200 km, then it burns up within days.", "Sans propulseur, la traînée le fait descendre vers 200 km, puis il brûle en quelques jours."],
};

const years = (y: number) => tr(`${fmt(y, 1)} yr`, `${fmt(y, 1)} an${y >= 2 ? "s" : ""}`);
const duration = (days: number) =>
  !Number.isFinite(days) ? "∞" : days < 60 ? tr(`${fmt(days, 0)} days`, `${fmt(days, 0)} jours`) : days < 730 ? tr(`${fmt(days / 30.4, 0)} months`, `${fmt(days / 30.4, 0)} mois`) : years(days / 365.25);

function Tile({ v, l, sub, tone }: { v: string; l: string; sub?: string; tone?: "ok" | "warn" | "bad" }) {
  return (
    <div className={`mt-tile ${tone ? `t-${tone}` : ""}`}>
      <div className="mt-v num">{v}</div>
      <div className="mt-l">{l}</div>
      {sub ? <div className="mt-s">{sub}</div> : null}
    </div>
  );
}

export default function MissionPage() {
  const [current] = useState(fromHash);
  const list = useMemo(() => choices(current), [current]);
  const [pick, setPick] = useState(() => {
    const p = new URLSearchParams(location.search).get("preset");
    return current ? "current" : p && list.some((c) => c.id === `pre:${p}`) ? `pre:${p}` : list.find((c) => c.kind === tr("Reference", "Référence"))?.id ?? list[0].id;
  });
  const [age, setAge] = useState<"bol" | "eol">("bol");
  const [hOrbit, setHOrbit] = useState<number | null>(null);
  const [hLife, setHLife] = useState<number | null>(null);
  const choice = list.find((c) => c.id === pick) ?? list[0];
  const sc = choice.scenario;
  const d = sc.satellite;

  useEffect(() => {
    document.title = tr("Test in orbit · Orbital", "Test en orbite · Orbital");
  }, []);

  const sat = useMemo(() => evaluateSatellite(d, catalog), [d]);
  const life = useMemo(() => simulateLife(d, catalog, sat), [d, sat]);
  const orbit = useMemo(() => {
    if (age === "bol") return simulateOrbit(d, catalog, undefined, sat);
    const end = life.samples.reduce((a, s) => (Math.abs(s.years - life.lifetime_years) < Math.abs(a.years - life.lifetime_years) ? s : a));
    return simulateOrbit(d, catalog, { years: end.years, array_share: end.array_share, battery_share: end.battery_share }, sat);
  }, [d, sat, age, life]);

  const S = orbit.samples;
  const tx = S.map((s) => s.t_min);
  const ecl: [number, number][] = [];
  S.forEach((s, i) => {
    if (!s.sun && (i === 0 || S[i - 1].sun)) ecl.push([s.t_min, s.t_min]);
    if (!s.sun && ecl.length) ecl[ecl.length - 1][1] = s.t_min;
  });
  const P = orbit.period_min;
  const minTicks = [0, 15, 30, 45, 60, 75, 90].filter((m) => m <= P);
  const kwMax = Math.max(...S.map((s) => Math.max(s.array_kw, s.load_kw))) * 1.1 || 1;
  const kwScale = kwMax >= 2000 ? 1000 : 1;
  const kwUnit = kwScale === 1000 ? "MW" : "kW";
  const niceTicks = (max: number, n = 4) => {
    const step = 10 ** Math.floor(Math.log10(max / n));
    const m = [1, 2, 2.5, 5, 10].find((k) => max / (k * step) <= n) ?? 10;
    return Array.from({ length: Math.floor(max / (m * step)) + 1 }, (_, i) => i * m * step);
  };
  const tMin = Math.floor((Math.min(orbit.radiator_min_k, 300) - 10) / 20) * 20;
  const tMax = Math.ceil((Math.max(orbit.junction_max_k, orbit.junction_limit_k) + 8) / 20) * 20;

  const L = life.samples;
  const ly = L.map((s) => s.years);
  const lifeTicks = niceTicks(ly[ly.length - 1], 6);
  const useMax = Math.min(2, Math.max(1.2, ...L.map((s) => Math.max(...Object.values(s.use).filter(Number.isFinite)))));
  const useSeries = ([
    ["power", tr("Power", "Puissance")],
    ["battery", tr("Battery", "Batterie")],
    ["dose", tr("Dose", "Dose")],
    ["propellant", tr("Propellant", "Ergol")],
    ["debris", tr("Debris", "Débris")],
  ] as const).filter(([k]) => L.some((s) => s.use[k] > 0.001)).map(([k, label], i) => ({ id: k, label, color: C[i], values: L.map((s) => s.use[k]) }));

  const first = life.events[0];
  const cells = sc.node.type === "station" ? sc.node.cells : 1;
  const juncTone = orbit.junction_max_k > orbit.junction_limit_k ? "bad" : orbit.junction_max_k > orbit.junction_limit_k - 5 ? "warn" : undefined;
  const builder = `/station#s=${btoa(encodeURIComponent(JSON.stringify(sc)))}`;
  const groups = Array.from(new Set(list.map((c) => c.kind)));

  return (
    <div className="page mission-page">
      <AppHeader tab="station" />
      <main className="page-in">
        <div className="page-head">
          <div className="eyebrow">{tr("Satellites · test in orbit", "Satellites · test en orbite")}</div>
          <h1 className="page-title">{tr("Test in orbit", "Test en orbite")}</h1>
          <p className="page-sub">
            {tr(
              "The engine sizes every part for the worst orbit. Here the design flies: one orbit replayed every 30 seconds, then its whole life month by month.",
              "Le moteur dimensionne chaque pièce pour la pire orbite. Ici le design vole : une orbite rejouée toutes les 30 secondes, puis toute sa vie, mois par mois.",
            )}
          </p>
          <div className="mt-bar">
            <label className="mt-pick">
              <span>{tr("Design", "Design")}</span>
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {list.filter((c) => c.kind === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <a className="btn btn-ghost btn-sm" href={builder}>{tr("Open in the builder", "Ouvrir dans le constructeur")}</a>
          </div>
          <p className="mt-meta">
            {fmt(d.altitude_km, 0)} km · {d.orbit === "sso_dawn_dusk" ? tr("dawn-dusk sun-synchronous", "héliosynchrone aube-crépuscule") : `${fmt(d.inclination_deg, 0)}°`} · {fmt(sat.power.compute_kw, 0)} kW {tr("of compute", "de calcul")} · {fmt(d.lifetime_years, 0)} {tr("year design life", "ans de durée de vie")}
            {cells > 1 ? tr(` · one cell of ${fmt(cells, 0)} (all identical)`, ` · une cellule sur ${fmt(cells, 0)} (toutes identiques)`) : ""}
          </p>
        </div>

        <section className="comp-sec">
          <div className="mt-sec-head">
            <h2 className="comp-sec-title">{tr("One orbit, minute by minute", "Une orbite, minute par minute")}</h2>
            <Seg value={age} onChange={setAge} options={[{ id: "bol", label: tr("Day one", "Premier jour") }, { id: "eol", label: tr("End of life", "Fin de vie") }]} />
          </div>
          <div className="mt-tiles">
            <Tile v={orbit.eclipse_min > 0.05 ? `${fmt(orbit.eclipse_min, 1)} min` : tr("None", "Aucune")} l={tr("Eclipse per orbit", "Éclipse par orbite")} sub={tr(`orbit of ${fmt(P, 0)} min`, `orbite de ${fmt(P, 0)} min`)} />
            <Tile v={`${fmt(orbit.compute_delivered * 100, 0)} %`} l={tr("Compute delivered", "Calcul fourni")} sub={tr(`eclipse load set to ${fmt(d.eclipse_load_fraction * 100, 0)} %`, `charge en éclipse réglée à ${fmt(d.eclipse_load_fraction * 100, 0)} %`)} />
            <Tile v={`${fmt(orbit.soc_min * 100, 0)} %`} l={tr("Battery, lowest", "Batterie, au plus bas")} sub={tr(`compute stops at ${fmt(orbit.soc_floor * 100, 0)} %`, `le calcul s'arrête à ${fmt(orbit.soc_floor * 100, 0)} %`)} tone={orbit.brownout ? "bad" : undefined} />
            <Tile v={`${fmt(orbit.radiator_min_k, 0)}–${fmt(orbit.radiator_max_k, 0)} K`} l={tr("Radiator swing", "Écart du radiateur")} sub={tr(`${fmt(orbit.radiator_min_k - 273.15, 0)} to ${fmt(orbit.radiator_max_k - 273.15, 0)} °C`, `${fmt(orbit.radiator_min_k - 273.15, 0)} à ${fmt(orbit.radiator_max_k - 273.15, 0)} °C`)} />
            <Tile v={`${fmt(orbit.junction_max_k, 0)} K`} l={tr("GPU junction, peak", "Jonction GPU, pic")} sub={tr(`limit ${fmt(orbit.junction_limit_k, 0)} K`, `limite ${fmt(orbit.junction_limit_k, 0)} K`)} tone={juncTone} />
          </div>
          <div className="mt-charts">
            <TimeChart
              title={tr(`Power (${kwUnit})`, `Puissance (${kwUnit})`)}
              x={tx}
              series={[
                { id: "arr", label: tr("Arrays", "Panneaux"), color: C[0], values: S.map((s) => s.array_kw / kwScale) },
                { id: "load", label: tr("Load", "Charges"), color: C[1], values: S.map((s) => s.load_kw / kwScale) },
              ]}
              yMin={0} yMax={kwMax / kwScale} yTicks={niceTicks(kwMax / kwScale)}
              fmtY={(v) => fmt(v, v < 10 ? 1 : 0)} fmtX={(v) => `${fmt(v, 0)} min`} xTicks={minTicks}
              bands={ecl} hover={hOrbit} onHover={setHOrbit}
            />
            <TimeChart
              title={tr("Battery charge (%)", "Charge de la batterie (%)")}
              x={tx}
              series={[{ id: "soc", label: tr("Charge", "Charge"), color: C[2], values: S.map((s) => s.soc * 100) }]}
              yMin={0} yMax={100} yTicks={[0, 25, 50, 75, 100]}
              refs={[{ y: orbit.soc_floor * 100, label: tr("compute stops", "arrêt du calcul") }]}
              fmtY={(v) => fmt(v, 0)} fmtX={(v) => `${fmt(v, 0)} min`} xTicks={minTicks}
              bands={ecl} hover={hOrbit} onHover={setHOrbit}
            />
            <TimeChart
              title={tr("Temperature (K)", "Température (K)")}
              x={tx}
              series={[
                { id: "rad", label: tr("Radiator", "Radiateur"), color: C[0], values: S.map((s) => s.radiator_k) },
                { id: "jn", label: tr("GPU junction", "Jonction GPU"), color: C[1], values: S.map((s) => s.junction_k) },
              ]}
              yMin={tMin} yMax={tMax} yTicks={niceTicks(tMax).filter((t) => t >= tMin)}
              refs={[{ y: orbit.junction_limit_k, label: tr("junction limit", "limite de jonction") }]}
              fmtY={(v) => fmt(v, 0)} fmtX={(v) => `${fmt(v, 0)} min`} xTicks={minTicks}
              bands={ecl} hover={hOrbit} onHover={setHOrbit}
            />
          </div>
          {ecl.length ? <p className="mt-note"><i className="mt-sw" />{tr("Shaded: Earth's shadow. Compute drops to the eclipse load, the battery carries the bus, the radiator cools.", "En grisé : l'ombre de la Terre. Le calcul descend à la charge d'éclipse, la batterie porte la plateforme, le radiateur refroidit.")}</p> : <p className="mt-note">{tr("This orbit stays in sunlight at its worst season: no eclipse, so the battery only covers safe mode.", "Cette orbite reste au soleil même à la pire saison : pas d'éclipse, la batterie ne sert qu'au mode survie.")}</p>}
        </section>

        <section className="comp-sec">
          <h2 className="comp-sec-title">{tr("Its whole life, fast-forwarded", "Toute sa vie, en accéléré")}</h2>
          <div className="mt-tiles">
            <Tile v={first ? years(first.years) : "—"} l={tr("First limit reached", "Première limite atteinte")} sub={first ? tr(EVENT[first.id][0], EVENT[first.id][1]) : tr("none within 1.5× its life", "aucune avant 1,5× sa durée de vie")} tone={first && first.years < life.lifetime_years - 0.05 ? "bad" : undefined} />
            <Tile v={`${fmt((L.find((s) => s.years >= life.lifetime_years - 1e-6)?.compute ?? L[L.length - 1].compute) * 100, 0)} %`} l={tr("Compute at end of life", "Calcul en fin de vie")} sub={tr(`${fmt(L[0].compute * 100, 0)} % on day one`, `${fmt(L[0].compute * 100, 0)} % le premier jour`)} />
            <Tile v={`${fmt(life.dose_krad_lifetime, 2)} krad`} l={tr("Dose over its life", "Dose sur sa vie")} sub={tr(`HBM tolerates ~${fmt(sat.radiation.tid_tolerance_krad, 0)} krad`, `la HBM tolère ~${fmt(sat.radiation.tid_tolerance_krad, 0)} krad`)} />
            <Tile v={fmt(life.crashes_lifetime, 0)} l={tr("GPU or host crashes", "Plantages GPU ou hôte")} sub={tr("from protons, over its life", "dus aux protons, sur sa vie")} />
            <Tile v={duration(life.reentry_days)} l={tr("Re-entry without thrust", "Rentrée sans poussée")} sub={tr(`sinks ${fmt(life.decay_km_per_day * 1000, 0)} m a day`, `descend de ${fmt(life.decay_km_per_day * 1000, 0)} m par jour`)} tone={Number.isFinite(life.thruster_duty) ? undefined : "warn"} />
          </div>
          <div className="mt-charts">
            <TimeChart
              title={tr("Compute delivered over an orbit (%)", "Calcul fourni sur une orbite (%)")}
              x={ly}
              series={[{ id: "c", label: tr("Compute", "Calcul"), color: C[0], values: L.map((s) => s.compute * 100) }]}
              yMin={0} yMax={100} yTicks={[0, 25, 50, 75, 100]}
              vlines={[{ x: life.lifetime_years, label: tr("design life", "durée de vie") }]}
              fmtY={(v) => fmt(v, 0)} fmtX={(v) => years(v)} xTicks={lifeTicks}
              hover={hLife} onHover={setHLife}
            />
            <TimeChart
              title={tr("Share of each limit used (%)", "Part de chaque limite consommée (%)")}
              x={ly}
              series={useSeries.map((s) => ({ ...s, values: s.values.map((v) => v * 100) }))}
              yMin={0} yMax={useMax * 100} yTicks={niceTicks(useMax * 100)}
              refs={[{ y: 100, label: tr("limit", "limite") }]}
              vlines={[{ x: life.lifetime_years, label: tr("design life", "durée de vie") }]}
              fmtY={(v) => fmt(v, 0)} fmtX={(v) => years(v)} xTicks={lifeTicks}
              hover={hLife} onHover={setHLife} height={230}
            />
          </div>
          <ol className="mt-events">
            {life.events.length ? life.events.map((e) => (
              <motion.li key={e.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={e.years < life.lifetime_years - 0.05 ? "early" : ""}>
                <span className="num">{years(e.years)}</span>
                <div>
                  <b>{tr(EVENT[e.id][0], EVENT[e.id][1])}</b>
                  <p>{tr(EVENT[e.id][2], EVENT[e.id][3])}</p>
                </div>
              </motion.li>
            )) : <li><div><b>{tr("Nothing fails within 1.5× its design life.", "Rien ne lâche avant 1,5× sa durée de vie.")}</b></div></li>}
          </ol>
          <p className="mt-note">
            {tr(
              "Model edges: circular orbit at its worst season, arrays always facing the sun, one thermal mass for the radiators and loop, exponential atmosphere near solar maximum, battery wear from one charge cycle per eclipse. Thruster firing and attitude control stay at their orbit-average values.",
              "Limites du modèle : orbite circulaire à sa pire saison, panneaux toujours face au soleil, une seule masse thermique pour radiateurs et boucle, atmosphère exponentielle proche du maximum solaire, usure de batterie d'un cycle par éclipse. Poussée et contrôle d'attitude restent à leur valeur moyenne sur l'orbite.",
            )}
          </p>
        </section>
      </main>
    </div>
  );
}

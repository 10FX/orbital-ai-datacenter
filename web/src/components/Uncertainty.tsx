// Range of the key results under the documented uncertainties (Monte-Carlo, MODEL.md §24): today's
// figure, P5–P95 and the knobs that drive it. Computed after the main result has rendered: 500 draws
// of the scenario (~50-80 ms), and the first scaling wall of a single satellite on the first 100 draws,
// a few at a time (it grows the design, ~6 ms a draw). "Under these assumptions" only: the ranges
// and the success share say how the model moves, not how likely a real satellite is to work.
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { applyAssumptions, KNOBS } from "../engine/assumptions";
import { catalog } from "../engine/catalog";
import { drawKnobs, MC_PROBS, monteCarlo, spearman, summariseWalls, wallDraw, type McDraw, type McSummary, type WallDraw, type WallSummary } from "../engine/montecarlo";
import type { ScenarioResult, ScalingWall } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { fmt, getNumberLocale, power, usd } from "../format";
import { limitLabel } from "../i18n/domain";
import { tr } from "../i18n/tr";
import ProgressButton from "../ui/ProgressButton";

export const MC_N = 500;
export const WALL_N = 100;
const P5 = MC_PROBS.indexOf(0.05), P50 = MC_PROBS.indexOf(0.5), P95 = MC_PROBS.indexOf(0.95);

export const knobLabel = (id: string) => {
  const k = KNOBS.find((x) => x.id === id);
  return k ? k.label[getNumberLocale() === "fr" ? 1 : 0] : id;
};

/** "MFU −0.91" for the strongest knobs, sign kept (above |ρ| 0.15, at most `n`). */
export function driverText(ds: { id: string; rho: number }[], n = 3): string {
  const strong = ds.filter((d) => Math.abs(d.rho) >= 0.15).slice(0, n);
  return strong.length ? strong.map((d) => `${knobLabel(d.id)} ${d.rho >= 0 ? "+" : "−"}${fmt(Math.abs(d.rho), 2)}`).join(" · ") : tr("none stands out", "aucun ne domine");
}

interface Mc {
  key: string;
  draws: McDraw[];
  summary: McSummary;
}

/** The Monte-Carlo of a scenario, run after render; `track` adds the ratio of those limits to each draw. */
export function useMonteCarlo(sc: Scenario, seed: number, track: string[]): Mc | null {
  const key = useMemo(() => JSON.stringify([sc, seed, track]), [sc, seed, track]);
  const [mc, setMc] = useState<Mc | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      const { draws, summary } = monteCarlo(sc, catalog, { n: MC_N, seed, track });
      setMc({ key, draws, summary });
    }, 30);
    return () => clearTimeout(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return mc && mc.key === key ? mc : null;
}

/** First wall of a single satellite under the first WALL_N draws, a few draws per tick. */
function useWallMonteCarlo(sc: Scenario, seed: number, on: boolean): { summary: WallSummary; done: number } | null {
  const key = useMemo(() => JSON.stringify([sc, seed]), [sc, seed]);
  const [st, setSt] = useState<{ key: string; summary: WallSummary; done: number } | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const knobs = drawKnobs(catalog, WALL_N, seed);
    const work = structuredClone(catalog);
    const bases = new WeakMap<object, Record<string, number>>();
    const draws: WallDraw[] = [];
    const step = () => {
      if (!live) return;
      const end = Math.min(WALL_N, draws.length + 5);
      while (draws.length < end) {
        const k = knobs[draws.length];
        applyAssumptions(work, k, bases);
        draws.push(wallDraw(sc, work, k));
      }
      if (draws.length >= 20 || draws.length === WALL_N) setSt({ key, summary: summariseWalls(draws, draws.length, seed), done: draws.length });
      if (draws.length < WALL_N) setTimeout(step, 0);
    };
    const id = setTimeout(step, 120);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return on && st && st.key === key ? st : null;
}

/** Share of draws where a tracked limit is exceeded, and the knobs that push its ratio. */
export function fragility(draws: McDraw[], id: string) {
  const v = draws.map((d) => d.ratios?.[id] ?? 0);
  const fails = v.filter((x) => x > 1).length / Math.max(1, v.length);
  const drivers = KNOBS.map((k) => ({ id: k.id, rho: spearman(draws.map((d) => d.knobs[k.id]), v) })).sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho));
  return { fails, drivers };
}

function Row({ name, today, q, fmtv, drivers }: { name: string; today: string; q: (number | null)[] | null; fmtv: (x: number | null) => string; drivers: string }) {
  return (
    <div className="unc-row">
      <div className="unc-name">{name}</div>
      <div className="unc-today num">{today}</div>
      <div className="unc-range num">{q ? `${fmtv(q[P5])} – ${fmtv(q[P95])}` : "…"}</div>
      <div className="unc-mid dim num">{q ? `${tr("median", "médiane")} ${fmtv(q[P50])}` : ""}</div>
      <div className="unc-drv dim">{q ? drivers : ""}</div>
    </div>
  );
}

export default function Uncertainty({ scenario, result: r, walls, mc, seed, onSeed, lead }: { scenario: Scenario; result: ScenarioResult; walls: ScalingWall[]; mc: Mc | null; seed: number; onSeed: (s: number) => void; lead?: ReactNode }) {
  const single = r.node.type !== "station";
  const wall = useWallMonteCarlo(scenario, seed, single);
  // "New draw" becomes the progress bar of the draws it started.
  const [asked, setAsked] = useState(0);
  const drawing = single && asked === seed && (wall?.done ?? 0) < WALL_N;
  const firstWall = walls.find((w) => !w.soft) ?? null;
  const s = mc?.summary;
  const days = (x: number | null) => (x === null ? tr("never", "jamais") : `${fmt(x, 0)} ${tr("d", "j")}`);
  const cost = (x: number | null) => (x === null ? "—" : usd(x));
  const kw = (x: number | null) => (x === null ? tr("no wall", "pas de mur") : power(x));
  const pct = (x: number | null) => (x === null ? "—" : `${fmt(x * 100, 0)} %`);
  return (
    <details className="unc" aria-label={tr("Range under the documented uncertainties", "Plage sous les incertitudes documentées")}>
      <summary className="unc-sum">
        <span className="unc-sum-h">{tr("Uncertainties", "Incertitudes")}</span>
        <span className="unc-sum-t">{lead ?? (s ? tr(`Feasible in ${fmt(s.success * 100, 0)} % of draws`, `Faisable dans ${fmt(s.success * 100, 0)} % des tirages`) : tr("Drawing…", "Tirage en cours…"))}</span>
      </summary>
      <div className="unc-head">
        <span />
        <ProgressButton
          className="bld-tool" running={drawing} value={(wall?.done ?? 0) / WALL_N} bar={150} stopIcon={false}
          label={tr("New draw", "Nouveau tirage")} runningLabel={`${wall?.done ?? 0} / ${WALL_N}`}
          onClick={() => { if (drawing) return; const next = 1 + Math.floor(Math.random() * 99999); setAsked(next); onSeed(next); }}
        />
      </div>
      <p className="unc-sub dim">
        {tr(
          `${MC_N} draws of the ${KNOBS.length} uncertain assumptions at once, each within its documented range (seed ${seed}). Today's figure, then 5th–95th percentile and the knobs that move it most (rank correlation). This is how the model moves under these assumptions, not a probability that a real satellite works.`,
          `${MC_N} tirages des ${KNOBS.length} hypothèses incertaines à la fois, chacune dans sa plage documentée (graine ${seed}). Le chiffre actuel, puis 5e–95e centile et les hypothèses qui le font le plus bouger (corrélation de rang). C'est ainsi que le modèle bouge sous ces hypothèses, pas une probabilité qu'un vrai satellite fonctionne.`,
        )}
      </p>
      <div className="unc-rows">
        {single ? (
          <Row
            name={tr("Most power of one satellite", "Puissance maximale d'un satellite")}
            today={firstWall?.max_power_kw ? power(firstWall.max_power_kw) : "—"}
            q={wall ? wall.summary.quantiles : null}
            fmtv={kw}
            drivers={wall ? `${driverText(wall.summary.drivers)}${wall.done < WALL_N ? ` (${wall.done}/${WALL_N})` : ` (${tr(`first ${WALL_N} draws`, `${WALL_N} premiers tirages`)})`}` : ""}
          />
        ) : null}
        <Row name={tr("Training time", "Durée d'entraînement")} today={r.workload.train_days ? days(r.workload.train_days) : tr("never", "jamais")} q={s ? s.quantiles.train_days : null} fmtv={days} drivers={s ? driverText(s.drivers.train_days) : ""} />
        <Row name={tr("Total cost", "Coût total")} today={cost(r.cost_usd.total)} q={s ? s.quantiles.cost_usd : null} fmtv={cost} drivers={s ? driverText(s.drivers.cost_usd) : ""} />
        <Row name={tr("Time lost to radiation", "Temps perdu aux radiations")} today={pct(r.radiation.waste)} q={s ? s.quantiles.radiation_waste : null} fmtv={pct} drivers={s ? driverText(s.drivers.radiation_waste) : ""} />
      </div>
      {s ? (
        <p className="unc-success">
          {tr(`Feasible in ${fmt(s.success * 100, 0)} % of the draws`, `Faisable dans ${fmt(s.success * 100, 0)} % des tirages`)}
          {s.blockedBy.length ? (
            <span className="dim">
              {" · "}
              {tr("blocked most by ", "bloqué surtout par ")}
              {s.blockedBy.slice(0, 3).map((b) => `${limitLabel({ id: b.id, label: b.id }, scenario)} ${fmt(b.share * 100, 0)} %`).join(", ")}
            </span>
          ) : null}
        </p>
      ) : null}
      {s ? null : <p className="unc-sub dim">{tr("Drawing…", "Tirage en cours…")}</p>}
    </details>
  );
}

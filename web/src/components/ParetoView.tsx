import { useEffect, useMemo, useState } from "react";
import { catalog } from "../engine/catalog";
import type { ReadinessMode, Scenario, VerdictMode } from "../engine/types";
import { busd, fmt } from "../format";
import Seg from "../ui/Seg";
import { designScenario, loadPareto, noteFacts, paretoMode, paretoReadiness, robustDesign, type ParetoData } from "./pareto";
import { noteFigures } from "../site/figures";
import CatalogDrift from "../app/CatalogDrift";
import { getLang, rich, t } from "../i18n";
import { archetype, highlightLabel, itemName, paretoLimit } from "../i18n/domain";

const ARCH_COLORS: Record<string, string> = {
  "Assembled stations + DiLoCo": "#8ab4ff",
  "Single assembled station": "#c4a7ff",
  "Assembled stations, sync": "#7a7a85",
  "Big satellites + DiLoCo": "#4ade9b",
  "Single satellite": "#f5c451",
  "Constellation, sync": "#ff7eb6",
  "Satellite swarm, sync": "#ff9f5a",
  "Assembled stations + SparseLoCo": "#5fd4e8",
  "Assembled stations, model split": "#a0a0d0",
  "Big satellites + SparseLoCo": "#9be37a",
  "Constellation, model split": "#e86fd0",
  "Satellite swarm, model split": "#ffc07a",
};


// Log-scale plot geometry.
const W = 760, H = 440, M = { l: 62, r: 18, t: 16, b: 44 };
const log = Math.log10;
function ticks(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(log(lo)); e <= Math.ceil(log(hi)); e++)
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** e;
      if (v >= lo && v <= hi) out.push(v);
    }
  return out;
}

export default function ParetoView({ onLoad }: { onLoad: (sc: Scenario) => void }) {
  const [data, setData] = useState<ParetoData | null>(null);
  const [mode, setMode] = useState<VerdictMode>("beyond_heritage");
  const [readiness, setReadiness] = useState<ReadinessMode | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [sel, setSel] = useState<number | null>(null);

  useEffect(() => {
    loadPareto().then(setData);
  }, []);

  const ready = data ? (readiness && data.readiness[readiness] ? readiness : data.default_readiness) : null;
  const m = data && ready ? paretoMode(data, mode, ready) : undefined;
  const pts = useMemo(() => (m ? m.designs.filter((d) => d.train_days <= 1000) : []), [m]);
  useEffect(() => setSel((m?.highlights[1] ?? m?.highlights[0])?.index ?? null), [m]);
  const engineNotes = useMemo(() => noteFigures(), []);
  const facts = useMemo(() => (data && ready ? noteFacts(data, mode, ready, engineNotes) : null), [data, ready, mode, engineNotes]);

  if (!data || !m || !ready || !facts) return <div className="pareto-loading muted">{t.pareto.loading}</div>;
  const fr = getLang() === "fr";
  const readyLabel = (r: ReadinessMode) => (fr ? catalog.rules.readiness.modes[r].fr : catalog.rules.readiness.modes[r].en);
  const notes = (ready === "flown" ? t.pareto.flownNotes : mode === "heritage" ? t.pareto.heritageNotes : t.pareto.beyondNotes)(facts);

  const xs = [10, 1000];
  const costs = pts.map((d) => d.cost_busd);
  const ys = [Math.max(0.1, Math.min(...costs) * 0.8), Math.max(...costs) * 1.2];
  const X = (v: number) => M.l + ((log(v) - log(xs[0])) / (log(xs[1]) - log(xs[0]))) * (W - M.l - M.r);
  const Y = (v: number) => H - M.b - ((log(v) - log(ys[0])) / (log(ys[1]) - log(ys[0]))) * (H - M.t - M.b);
  const front = pts.filter((d) => d.on_2d_front).sort((a, b) => a.train_days - b.train_days);
  const hiIdx = new Map(m.highlights.map((h) => [h.index, h.label]));
  const archetypes = [...new Set(pts.map((d) => d.archetype))];
  const shown = hover ?? sel;
  const d = shown !== null ? m.designs[shown] : null;
  const hv = m.history;
  const hvMax = Math.max(...hv.map((h) => h.hypervolume), 1e-9);

  return (
    <div className="pareto">
      <div className="pareto-head">
        <div>
          <div className="kicker-sm">
            {t.pareto.kicker} · {itemName(data.workload)}
          </div>
          <h2>{t.pareto.title}</h2>
          <p className="muted">{t.pareto.intro(data.algorithm.name, fmt(m.evaluations, 0), busd(data.budget_busd, 0), data.deploy_years, readyLabel(ready).toLowerCase())}</p>
          <p className="muted">{fr ? catalog.rules.readiness.modes[ready].about_fr : catalog.rules.readiness.modes[ready].about}</p>
          <CatalogDrift fingerprint={data.catalog_fingerprint} version={data.catalog_version} />
        </div>
        <div className="pareto-segs">
          <Seg<ReadinessMode>
            value={ready}
            onChange={setReadiness}
            options={paretoReadiness(data, catalog.rules.readiness.order).map((r) => ({ id: r, label: readyLabel(r) }))}
          />
          <Seg<VerdictMode>
            value={mode}
            onChange={setMode}
            options={[
              { id: "heritage", label: t.pareto.heritage },
              { id: "beyond_heritage", label: t.pareto.beyond },
            ]}
          />
        </div>
      </div>

      <div className="pareto-body">
        <div className="pareto-main">
        <svg viewBox={`0 0 ${W} ${H}`} className="pareto-plot" onMouseLeave={() => setHover(null)}>
          {ticks(xs[0], xs[1]).map((t) => (
            <g key={`x${t}`}>
              <line x1={X(t)} x2={X(t)} y1={M.t} y2={H - M.b} className="grid" />
              <text x={X(t)} y={H - M.b + 16} textAnchor="middle">{t}</text>
            </g>
          ))}
          {ticks(ys[0], ys[1]).map((t) => (
            <g key={`y${t}`}>
              <line x1={M.l} x2={W - M.r} y1={Y(t)} y2={Y(t)} className="grid" />
              <text x={M.l - 8} y={Y(t) + 4} textAnchor="end">
                {busd(t, 1)}
              </text>
            </g>
          ))}
          <text x={(M.l + W - M.r) / 2} y={H - 6} textAnchor="middle" className="axis">
            {t.pareto.xAxis}
          </text>
          <text transform={`translate(14 ${(M.t + H - M.b) / 2}) rotate(-90)`} textAnchor="middle" className="axis">
            {t.pareto.yAxis}
          </text>
          <polyline className="front" points={front.map((p) => `${X(p.train_days)},${Y(p.cost_busd)}`).join(" ")} />
          {m.designs.map((p, i) =>
            p.train_days > 1000 ? null : (
              <circle
                key={i}
                cx={X(p.train_days)}
                cy={Y(p.cost_busd)}
                r={hiIdx.has(i) ? 6.5 : p.on_2d_front ? 4 : 2.6}
                fill={ARCH_COLORS[p.archetype] ?? "#ccc"}
                opacity={p.on_2d_front || hiIdx.has(i) ? 0.95 : 0.35}
                stroke={i === sel ? "#fff" : hiIdx.has(i) ? "#fff8" : "#000"}
                strokeWidth={i === sel ? 2 : 1}
                onMouseEnter={() => setHover(i)}
                onClick={() => setSel(i)}
                style={{ cursor: "pointer" }}
              />
            ),
          )}
          {m.highlights.map((h, k) => {
            const p = m.designs[h.index];
            const crowded = m.highlights.slice(0, k).some((o) => {
              const q = m.designs[o.index];
              return Math.hypot(X(q.train_days) - X(p.train_days), Y(q.cost_busd) - Y(p.cost_busd)) < 22;
            });
            if (p.train_days > 1000 || crowded) return null;
            return (
              <text key={h.label} x={X(p.train_days) + 9} y={Y(p.cost_busd) - 8} className="hl-label">
                {p.nodes} × {fmt(p.node_mw, 1)} MW
              </text>
            );
          })}
        </svg>

        <div className="pareto-notes">
          <h3>{t.pareto.frontTitle}</h3>
          <ul>
            {notes.map((n) => (
              <li key={n}>{rich(n)}</li>
            ))}
          </ul>
          <p className="muted">{t.pareto.edges}</p>
        </div>
        </div>

        <div className="pareto-side">
          <div className="legend pareto-legend">
            {archetypes.map((a) => (
              <div key={a}>
                <span className="sw" style={{ background: ARCH_COLORS[a] ?? "#ccc" }} />
                {archetype(a)}
              </div>
            ))}
          </div>
          {d ? (
            <div className="pcard">
              <h3>
                <span>{highlightLabel(hiIdx.get(shown!) ?? "") || t.pareto.selected}</span>
              </h3>
              <div className="pd-title">
                {t.pareto.designTitle(d.nodes, fmt(d.node_mw, 1), d.node_type === "station")}
              </div>
              <div className="kpis">
                <div className="kpi"><div className="v">{fmt(d.train_days, 0)} {t.pareto.dayShort}</div><div className="l">{t.pareto.toTrain}</div></div>
                <div className="kpi"><div className="v">{busd(d.cost_busd)}</div><div className="l">{t.pareto.total5}</div></div>
                <div className="kpi"><div className="v">{fmt(d.fleet_mw, 0)} MW</div><div className="l">{fmt(d.gpus, 0)} GPU</div></div>
                <div className="kpi"><div className="v">{fmt(d.node_mass_t, 0)} t</div><div className="l">{t.pareto.perNode(fmt(d.node_span_m, 0))}</div></div>
                <div className="kpi"><div className="v">{fmt(d.efficiency * 100, 0)} %</div><div className="l">{t.pareto.efficiency}</div></div>
                <div className="kpi"><div className="v">{d.launches}</div><div className="l">{t.pareto.launches(fmt(d.launch_years, 1))}</div></div>
              </div>
              <div className="hint">
                {t.pareto.closestWall(paretoLimit(d.closest_limit), fmt(d.margin * 100, 0))}
                {d.soft_over.length ? t.pareto.beyondOn(d.soft_over.map((x) => paretoLimit(x)).join(", ")) : t.pareto.within}
                {d.run_cost_busd ? t.pareto.runCost(busd(d.run_cost_busd, 2)) : ""}
              </div>
              <button className="btn btn-primary full" onClick={() => onLoad(designScenario(data, d))}>
                {t.pareto.open}
              </button>
            </div>
          ) : null}

          <div className="pcard">
            <h3>
              <span>{t.pareto.picks}</span>
            </h3>
            {m.highlights.map((h) => {
              const p = m.designs[h.index];
              return (
                <button key={h.label} className={`preset ${sel === h.index ? "on" : ""}`} onClick={() => setSel(h.index)}>
                  <b>{highlightLabel(h.label)}</b>
                  {t.pareto.pickLine(p.nodes, fmt(p.node_mw, 1), p.node_type === "station" ? t.pareto.stationWord : t.pareto.satelliteWord, fmt(p.train_days, 0), busd(p.cost_busd))}
                </button>
              );
            })}
          </div>

          {m.robust ? (
            <div className="pcard">
              <h3>
                <span>{t.pareto.robustTitle}</span>
              </h3>
              <div className="hint">{t.pareto.robustDraws(m.robust.n, fmt(100 * m.robust.threshold, 0))}</div>
              {m.robust.picks.map((p) => {
                const r = p.robust && robustDesign(m, p.robust.index);
                return (
                  <div key={p.days} className="robust-row">
                    <div className="muted">{t.pareto.robustCentral(p.days, fmt(100 * p.central.success, 0))}</div>
                    {r && p.robust ? (
                      <button className="preset" onClick={() => onLoad(designScenario(data, r))}>
                        {t.pareto.robustLine(r.nodes, fmt(r.node_mw, 1), fmt(100 * p.robust.success, 0), busd(r.cost_busd))}
                      </button>
                    ) : (
                      <div>{t.pareto.robustNone(fmt(100 * (p.why_none?.best_success ?? 0), 0))}</div>
                    )}
                  </div>
                );
              })}
              <div className="hint">{t.pareto.robustNote}</div>
            </div>
          ) : null}

          <div className="pcard">
            <h3>
              <span>{t.pareto.convergence}</span>
              <span>{hv.length ? t.pareto.gen(hv[hv.length - 1].generation) : ""}</span>
            </h3>
            <svg viewBox="0 0 300 60" className="hv">
              <polyline
                points={hv.map((h, i) => `${(i / Math.max(1, hv.length - 1)) * 296 + 2},${58 - (h.hypervolume / hvMax) * 54}`).join(" ")}
              />
            </svg>
            <div className="hint">
              {t.pareto.algoNote(data.algorithm.pop_size, data.algorithm.generations, data.algorithm.seeds.length)}
              <code>orbitalsim optimise</code>.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

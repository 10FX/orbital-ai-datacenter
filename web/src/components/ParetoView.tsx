import { useEffect, useMemo, useState } from "react";
import { presets } from "../engine/catalog";
import type { Scenario } from "../engine/types";
import { fmt } from "../format";
import Seg from "../ui/Seg";

// Output of `orbitalsim optimise` (engine/src/orbitalsim/constellation.py).
export interface Design {
  archetype: string;
  cost_busd: number;
  train_days: number;
  margin: number;
  closest_limit: string | null;
  soft_over: string[];
  nodes: number;
  node_type: "satellite" | "station";
  node_mw: number;
  node_mass_t: number;
  node_span_m: number;
  fleet_mw: number;
  gpus: number;
  pflops_fp8: number;
  efficiency: number;
  launches: number;
  launch_years: number;
  kg_per_kw: number;
  run_cost_busd: number | null;
  on_2d_front: boolean;
  patch: Record<string, unknown>;
}
interface Mode {
  strict: boolean;
  evaluations: number;
  designs: Design[];
  highlights: { label: string; index: number }[];
  history: { generation: number; hypervolume: number }[];
}
export interface ParetoData {
  base_preset: string;
  workload: { id: string; name: string };
  budget_busd: number;
  deploy_years: number;
  algorithm: { name: string; pop_size: number; generations: number; seeds: number[]; tech: string };
  modes: Record<"heritage" | "beyond_heritage", Mode>;
}

const ARCH_COLORS: Record<string, string> = {
  "Assembled stations + DiLoCo": "#8ab4ff",
  "Single assembled station": "#c4a7ff",
  "Assembled stations, sync": "#7a7a85",
  "Big satellites + DiLoCo": "#4ade9b",
  "Single satellite": "#f5c451",
  "Constellation, sync": "#ff7eb6",
  "Satellite swarm, sync": "#ff9f5a",
};

const LIMIT_LABELS: Record<string, string> = {
  station_mass: "station mass vs. ISS",
  station_span: "station span",
  station_debris: "station debris hits",
  solar_wing_stiffness: "solar wing stiffness",
  radiator_stiffness: "radiator stiffness",
  deployed_area: "deployed area vs. ISS arrays",
  debris_sat: "debris hits per cell",
  isl_bandwidth: "laser link bandwidth",
  launch_mass: "launcher mass",
  launch_volume: "fairing volume",
  cluster_spacing: "formation spacing",
};

function mergeDeep<T>(base: T, patch: Record<string, unknown>): T {
  const out = structuredClone(base) as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...(out[k] as object), ...(v as object) } : v;
  }
  return out as T;
}

export function designScenario(data: ParetoData, d: Design): Scenario {
  const base = presets.find((p) => p.id === data.base_preset) ?? presets[0];
  const sc = mergeDeep(base, d.patch);
  sc.id = undefined;
  sc.name = `Optimised: ${d.nodes} × ${fmt(d.node_mw, 1)} MW ${d.node_type}${d.nodes > 1 ? "s" : ""}`;
  sc.description = `${d.archetype}. Found by the NSGA-II optimiser: ${fmt(d.train_days, 0)} days to train, $${fmt(d.cost_busd, 1)} B.`;
  return sc;
}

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
  const [mode, setMode] = useState<"heritage" | "beyond_heritage">("heritage");
  const [hover, setHover] = useState<number | null>(null);
  const [sel, setSel] = useState<number | null>(null);

  useEffect(() => {
    import("../../../data/pareto_frontier_10t_moe.json").then((m) => setData(m.default as unknown as ParetoData));
  }, []);

  const m = data?.modes[mode];
  const pts = useMemo(() => (m ? m.designs.filter((d) => d.train_days <= 1000) : []), [m]);
  useEffect(() => setSel(m?.highlights[1]?.index ?? null), [m]);

  if (!data || !m) return <div className="pareto-loading muted">Loading the optimiser results…</div>;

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
          <div className="kicker-sm">Optimiser · {data.workload.name}</div>
          <h2>The best designs, found by search.</h2>
          <p className="muted">
            {data.algorithm.name} explored {m.evaluations.toLocaleString("en-US")} architectures (satellite or assembled station, GPU, cell size,
            wings, radiators, lasers, launcher, altitude, radiation shielding, orbit, node count, layout, DiLoCo or synchronous). Each dot is a design no other design
            beats on cost, training time and margin to the physical walls at once. Budget ≤ ${fmt(data.budget_busd, 0)} B, deployment ≤{" "}
            {data.deploy_years} years, current technology.
          </p>
        </div>
        <Seg<"heritage" | "beyond_heritage">
          value={mode}
          onChange={setMode}
          options={[
            { id: "heritage", label: "Within heritage" },
            { id: "beyond_heritage", label: "Beyond heritage" },
          ]}
        />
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
              <text x={M.l - 8} y={Y(t) + 4} textAnchor="end">${t}B</text>
            </g>
          ))}
          <text x={(M.l + W - M.r) / 2} y={H - 6} textAnchor="middle" className="axis">Days to train (log)</text>
          <text transform={`translate(14 ${(M.t + H - M.b) / 2}) rotate(-90)`} textAnchor="middle" className="axis">Total cost over 5 years (log)</text>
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
          <h3>What the front says</h3>
          {mode === "heritage" ? (
            <ul>
              <li>
                Every winning design is a handful of <b>assembled stations close to the ISS mass limit</b> (5–8 MW each), each holding a full copy
                of the model and synced with DiLoCo. The deadline only sets how many: about 3 for six months, 6 for two months, 12 for one month.
              </li>
              <li>
                <b>No satellite design makes the front.</b> The 10T model needs ~556 GPUs (~1 MW) per copy; a satellite that big needs more wing
                area than the ISS, and splitting the model across small satellites needs ~100× the laser bandwidth available.
              </li>
              <li>
                <b>Radiation pulls every design down to 400–450 km</b>: trapped protons crash a GPU or its host every few days and each crash rolls
                the whole synchronous group back to its last checkpoint (half the time lost at 800 km for a 6 MW station, under 10 % at 420 km).
              </li>
              <li>
                Cost per MW hardly changes along the front (~$0.7 B per MW over 20 years, ~2.5× a ground datacenter). The architecture decides
                what is feasible and how fast, not the unit cost.
              </li>
            </ul>
          ) : (
            <ul>
              <li>
                If stations may grow past the ISS, <b>one single station wins</b> up to ~40 MW: one copy of the model means no DiLoCo loss. Above
                that, radiation restarts in one huge synchronous group cost more than DiLoCo: a one-month run uses 4 stations of 22 MW.
              </li>
              <li>
                A swarm of ~1 MW satellites, each holding a copy, costs more because DiLoCo degrades with dozens of replicas. Whether an
                uncorrectable HBM error crashes the job is the other deciding assumption: if not, one station wins up to ~80 MW at ~500 km.
              </li>
            </ul>
          )}
          <p className="muted">
            Model edges: radiation uses static AP8/AE8 belts and error rates measured on a Google TPU, without cosmic rays or solar flares;
            radiators stop at 363 K where the GPU junction reaches 105 °C; in-orbit assembly has no cost beyond 12 % of extra structure.
          </p>
        </div>
        </div>

        <div className="pareto-side">
          <div className="legend pareto-legend">
            {archetypes.map((a) => (
              <div key={a}>
                <span className="sw" style={{ background: ARCH_COLORS[a] ?? "#ccc" }} />
                {a}
              </div>
            ))}
          </div>
          {d ? (
            <div className="pcard">
              <h3>
                <span>{hiIdx.get(shown!) ?? "Selected design"}</span>
              </h3>
              <div className="pd-title">
                {d.nodes} × {fmt(d.node_mw, 1)} MW {d.node_type === "station" ? "assembled station" : "satellite"}
                {d.nodes > 1 ? "s" : ""}
              </div>
              <div className="kpis">
                <div className="kpi"><div className="v">{fmt(d.train_days, 0)} d</div><div className="l">to train</div></div>
                <div className="kpi"><div className="v">${fmt(d.cost_busd, 1)} B</div><div className="l">total, 5 years</div></div>
                <div className="kpi"><div className="v">{fmt(d.fleet_mw, 0)} MW</div><div className="l">{d.gpus.toLocaleString("en-US")} GPUs</div></div>
                <div className="kpi"><div className="v">{fmt(d.node_mass_t, 0)} t</div><div className="l">per node, {fmt(d.node_span_m, 0)} m</div></div>
                <div className="kpi"><div className="v">{fmt(d.efficiency * 100, 0)} %</div><div className="l">compute efficiency</div></div>
                <div className="kpi"><div className="v">{d.launches}</div><div className="l">launches, {fmt(d.launch_years, 1)} yr</div></div>
              </div>
              <div className="hint">
                Closest wall: {LIMIT_LABELS[d.closest_limit ?? ""] ?? d.closest_limit} at {fmt(d.margin * 100, 0)} %.
                {d.soft_over.length ? ` Beyond heritage on: ${d.soft_over.map((s) => LIMIT_LABELS[s] ?? s).join(", ")}.` : " Within everything flown so far."}
                {d.run_cost_busd ? ` One training run uses $${fmt(d.run_cost_busd, 2)} B of the fleet's 5-year cost.` : ""}
              </div>
              <button className="btn btn-primary full" onClick={() => onLoad(designScenario(data, d))}>
                Open this design in the simulator
              </button>
            </div>
          ) : null}

          <div className="pcard">
            <h3><span>Recommended picks</span></h3>
            {m.highlights.map((h) => {
              const p = m.designs[h.index];
              return (
                <button key={h.label} className={`preset ${sel === h.index ? "on" : ""}`} onClick={() => setSel(h.index)}>
                  <b>{h.label}</b>
                  {p.nodes} × {fmt(p.node_mw, 1)} MW {p.node_type}
                  {p.nodes > 1 ? "s" : ""} · {fmt(p.train_days, 0)} days · ${fmt(p.cost_busd, 1)} B
                </button>
              );
            })}
          </div>

          <div className="pcard">
            <h3><span>Convergence (hypervolume)</span><span>{hv.length ? `gen ${hv[hv.length - 1].generation}` : ""}</span></h3>
            <svg viewBox="0 0 300 60" className="hv">
              <polyline
                points={hv.map((h, i) => `${(i / Math.max(1, hv.length - 1)) * 296 + 2},${58 - (h.hypervolume / hvMax) * 54}`).join(" ")}
              />
            </svg>
            <div className="hint">
              Population {data.algorithm.pop_size}, {data.algorithm.generations} generations, {data.algorithm.seeds.length} seeds, then each pick
              polished by a single-objective GA. Regenerate with <code>orbitalsim optimise</code>.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

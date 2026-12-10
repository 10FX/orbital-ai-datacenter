import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import AppHeader from "../app/AppHeader";
import { catalog, presets } from "../engine/catalog";
import { fmt, mass, power, usd } from "../format";
import { itemName, presetName } from "../i18n/domain";
import { isFr, tr } from "../i18n/tr";
import Seg from "../ui/Seg";
import { evaluateAssembly, type Assembly, type AssemblyResult, type ModuleKind, type ModuleResult, type StationModule } from "./model";
import { ASSEMBLY_PRESETS } from "./presets";
import "../app/app.css";
import "../pages/components.css";
import "./assembly.css";

const Station3D = lazy(() => import("./Station3D"));

function hasWebGL2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

const L2 = (x: [string, string]) => (isFr() ? x[1] : x[0]);

// Categorical slots, dark steps, in a fixed order per module kind.
export const KIND_COLOR: Record<ModuleKind, string> = {
  compute: "#338ced", cell: "#e76624", radiator: "#00a888", power: "#d28e05", core: "#e24d8b", comms: "#9887ef",
};
const KIND_NAME: Record<ModuleKind, [string, string]> = {
  compute: ["Compute", "Calcul"], power: ["Power", "Énergie"], radiator: ["Radiators", "Radiateurs"],
  core: ["Core", "Cœur"], comms: ["Laser links", "Liens laser"], cell: ["Self-contained cell", "Cellule autonome"],
};

function fromHash(): Assembly | null {
  try {
    const h = location.hash.slice(1);
    return h.startsWith("a=") ? (JSON.parse(decodeURIComponent(atob(h.slice(2)))) as Assembly) : null;
  } catch {
    return null;
  }
}

let uidN = 1000;
const newModule = (kind: ModuleKind): StationModule => {
  const uid = `u${++uidN}`;
  switch (kind) {
    case "compute": return { uid, kind, side: -1, gpus: 400 };
    case "power": return { uid, kind, side: 1, solar_kw: 1650, wing_pairs: 7 };
    case "radiator": return { uid, kind, side: 1, radiator_m2: 1350, wing_pairs: 2 };
    case "core": return { uid, kind, side: -1, thrusters: 4 };
    case "comms": return { uid, kind, side: 1, isl_count: 8 };
    case "cell": return { uid, kind, side: 1, cell: "ref_100kw" };
  }
};

/** Side view of the station: truss along x, wings up and down, centre of mass, flows below. */
function Schematic({ a, r, hover, onHover }: { a: Assembly; r: AssemblyResult; hover: string | null; onHover: (uid: string | null) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1100);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pad = 18;
  const reach = Math.max(10, ...r.modules.map((m) => m.wing_len_m + m.body_radius_m));
  const sx = (w - 2 * pad) / Math.max(r.length_m, 1);
  const sz = Math.min(sx, 110 / reach);
  const H = 2 * reach * sz + 40;
  const mid = H / 2;
  const X = (x: number) => pad + x * sx;
  const flowH = 46;
  const pMax = Math.max(1, ...r.segments.map((s) => s.power_kw));
  const hMax = Math.max(1, ...r.segments.map((s) => s.heat_kw));
  const truss = catalog.assembly.trusses.find((t) => t.id === a.truss)!;
  const flow = (key: "power_kw" | "heat_kw", max: number, y0: number, color: string, label: string) => (
    <g>
      <text className="as-flow-l" x={pad} y={y0 - 6}>{label}</text>
      <line className="as-axis" x1={X(0)} x2={X(r.length_m)} y1={y0 + flowH} y2={y0 + flowH} />
      {r.segments.map((s, i) => {
        const h = (s[key] / max) * flowH;
        return <rect key={i} x={X(s.x0)} y={y0 + flowH - h} width={Math.max(0.5, X(s.x1) - X(s.x0) - 1)} height={h} rx={2} fill={color} opacity={0.85}><title>{`${power(s[key])}`}</title></rect>;
      })}
      <text className="as-flow-v num" x={w - pad} y={y0 - 6} textAnchor="end">{tr("peak", "pic")} {power(max)}</text>
    </g>
  );
  return (
    <div className="as-schem" ref={wrap}>
      <svg width={w} height={H + 2 * (flowH + 30)} role="img" aria-label={tr("Side view of the station", "Vue de côté de la station")}>
        <rect x={X(0)} y={mid - Math.max(2, (truss.width_m * sz) / 2)} width={r.length_m * sx} height={Math.max(4, truss.width_m * sz)} className="as-truss" rx={2} />
        {r.modules.map((m) => {
          const c = KIND_COLOR[m.kind];
          const on = hover === m.uid;
          const bodyW = Math.max(3, m.body_len_m * sx);
          const bodyH = Math.max(6, 2 * m.body_radius_m * sz);
          const pairs = Math.max(1, m.wing_pairs);
          const ww = (m.wing_width_m * sx);
          const wl = m.wing_len_m * sz;
          const x0 = X(m.x_m - m.footprint_m / 2 + 1);
          return (
            <g key={m.uid} onPointerEnter={() => onHover(m.uid)} onPointerLeave={() => onHover(null)} className={`as-mod ${on ? "on" : ""}`}>
              {m.wing_len_m > 0
                ? Array.from({ length: pairs }, (_, i) => {
                    const x = m.kind === "cell" ? X(m.x_m) - ww / 2 : x0 + i * (ww + sx);
                    return (
                      <g key={i}>
                        <rect x={x} y={mid - bodyH / 2 - wl} width={Math.max(1, ww)} height={wl} fill={c} opacity={on ? 0.75 : 0.42} rx={1} />
                        <rect x={x} y={mid + bodyH / 2} width={Math.max(1, ww)} height={wl} fill={c} opacity={on ? 0.75 : 0.42} rx={1} />
                      </g>
                    );
                  })
                : null}
              <rect x={X(m.x_m) - bodyW / 2} y={mid - bodyH / 2 + (m.side * bodyH) / 4} width={bodyW} height={bodyH} fill={c} rx={2} stroke="var(--bg-1)" strokeWidth={1.5} />
              <rect x={X(m.x_m - m.footprint_m / 2)} y={4} width={m.footprint_m * sx} height={H - 8} fill="transparent" />
            </g>
          );
        })}
        <g className="as-com" transform={`translate(${X(r.com.x)},${mid})`}>
          <circle r={7} />
          <path d="M-7 0H7M0 -7V7" />
        </g>
        <text className="as-com-l" x={X(r.com.x) + 10} y={mid - 10}>{tr("centre of mass", "centre de masse")}</text>
        <line className="as-scale" x1={X(0)} x2={X(Math.min(r.length_m, 100))} y1={H - 6} y2={H - 6} />
        <text className="as-flow-l" x={X(0)} y={H - 10}>{r.length_m >= 100 ? "100 m" : `${fmt(r.length_m, 0)} m`}</text>
        <g transform={`translate(0, ${H + 22})`}>{flow("power_kw", pMax, 0, KIND_COLOR.power, tr("Power carried along the truss", "Puissance transportée le long de la poutre"))}</g>
        <g transform={`translate(0, ${H + flowH + 52})`}>{flow("heat_kw", hMax, 0, KIND_COLOR.radiator, tr("Heat carried to the radiators", "Chaleur transportée vers les radiateurs"))}</g>
      </svg>
    </div>
  );
}

function sizeOf(m: StationModule): { key: keyof StationModule; unit: string; step: number; max: number } | null {
  switch (m.kind) {
    case "compute": return { key: "gpus", unit: "GPU", step: 10, max: 5000 };
    case "power": return { key: "solar_kw", unit: "kW", step: 50, max: 20000 };
    case "radiator": return { key: "radiator_m2", unit: "m²", step: 50, max: 20000 };
    case "core": return { key: "thrusters", unit: tr("thrusters", "propulseurs"), step: 1, max: 40 };
    case "comms": return { key: "isl_count", unit: tr("terminals", "terminaux"), step: 1, max: 64 };
    default: return null;
  }
}

function summary(m: ModuleResult): string {
  switch (m.kind) {
    case "compute": return `${power(m.compute_kw)} · ${mass(m.mass_kg)}`;
    case "power": return `${tr("gives", "fournit")} ${power(m.gen_kw)} · ${mass(m.mass_kg)}`;
    case "radiator": return `${tr("rejects", "évacue")} ${power(m.reject_kw)} · ${mass(m.mass_kg)}`;
    case "core": return `${fmt(m.cmg_nms / catalog.adcs.find((x) => x.id === "cmg_large")!.momentum_nms, 0)} CMG · ${mass(m.mass_kg)}`;
    case "comms": return `${fmt(m.isl_gbps, 0)} Gbit/s · ${mass(m.mass_kg)}`;
    case "cell": return `${power(m.compute_kw)} · ${mass(m.mass_kg)}`;
  }
}

function ModuleRow({ m, r, hover, onHover, onChange, onMove, onRemove, first, last }: {
  m: StationModule; r: ModuleResult; hover: boolean; onHover: (on: boolean) => void;
  onChange: (m: StationModule) => void; onMove: (d: -1 | 1) => void; onRemove: () => void; first: boolean; last: boolean;
}) {
  const s = sizeOf(m);
  const val = s ? Number(m[s.key] ?? 0) : 0;
  return (
    <div className={`as-row ${hover ? "on" : ""}`} onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}>
      <i className="as-dot" style={{ background: KIND_COLOR[m.kind] }} />
      <div className="as-row-main">
        <div className="as-row-name">{L2(KIND_NAME[m.kind])}{m.kind === "cell" ? <span> · {presetName(presets.find((p) => p.id === m.cell) ?? presets[0])}</span> : null}</div>
        <div className="as-row-sum num">{summary(r)}</div>
      </div>
      {s ? (
        <label className="as-num">
          <input type="number" min={0} max={s.max} step={s.step} value={val} onChange={(e) => onChange({ ...m, [s.key]: Math.max(0, Math.min(s.max, Number(e.target.value) || 0)) })} />
          <span>{s.unit}</span>
        </label>
      ) : null}
      {m.kind === "power" || m.kind === "radiator" ? (
        <label className="as-num sm" title={tr("Wing pairs", "Paires d'ailes")}>
          <input type="number" min={1} max={20} step={1} value={m.wing_pairs ?? 1} onChange={(e) => onChange({ ...m, wing_pairs: Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1))) })} />
          <span>{tr("pairs", "paires")}</span>
        </label>
      ) : null}
      <div className="as-row-btns">
        <button className="icon-btn sm" onClick={() => onMove(-1)} disabled={first} aria-label={tr("Move left", "Déplacer à gauche")}>←</button>
        <button className="icon-btn sm" onClick={() => onMove(1)} disabled={last} aria-label={tr("Move right", "Déplacer à droite")}>→</button>
        <button className="icon-btn sm" onClick={onRemove} aria-label={tr("Remove", "Retirer")}>×</button>
      </div>
    </div>
  );
}

function CheckRow({ c }: { c: AssemblyResult["checks"][number] }) {
  const ok = c.ratio <= 1;
  const pct = Math.min(1, Number.isFinite(c.ratio) ? c.ratio : 1);
  const u = c.unit === "hits/yr" ? tr("hits/yr", "impacts/an") : c.unit;
  const d = (v: number) => fmt(v, Math.abs(v) < 0.1 ? 4 : Math.abs(v) < 10 ? 2 : 0);
  return (
    <div className={`as-check ${ok ? "" : "bad"} ${c.ratio > 0.85 && ok ? "near" : ""}`} title={L2(c.detail)}>
      <div className="as-check-top">
        <span>{L2(c.label)}</span>
        <span className="num">{d(c.value)} / {d(c.limit)} {u}</span>
      </div>
      <div className="as-bar"><i style={{ width: `${pct * 100}%` }} /></div>
      <p>{L2(c.detail)}</p>
    </div>
  );
}

export default function AssemblyPage() {
  const [presetId, setPresetId] = useState(() => (fromHash() ? "custom" : "distributed"));
  const [a, setA] = useState<Assembly>(() => fromHash() ?? ASSEMBLY_PRESETS[0].make());
  const [hover, setHover] = useState<string | null>(null);
  const [gl] = useState(hasWebGL2);
  const [view, setView] = useState<"3d" | "side">(() => (hasWebGL2() && new URLSearchParams(location.search).get("view") !== "side" ? "3d" : "side"));
  const r = useMemo(() => evaluateAssembly(a, catalog), [a]);

  useEffect(() => {
    document.title = tr("Assemble a station · Orbital", "Assembler une station · Orbital");
  }, []);
  useEffect(() => {
    const id = setTimeout(() => history.replaceState(null, "", `/assembly${location.search}#a=${btoa(encodeURIComponent(JSON.stringify(a)))}`), 300);
    return () => clearTimeout(id);
  }, [a]);

  const set = (p: Partial<Assembly>) => { setA({ ...a, ...p }); setPresetId("custom"); };
  const setMods = (mods: StationModule[]) => set({ modules: mods });
  const failing = r.checks.filter((c) => c.ratio > 1);
  const preset = ASSEMBLY_PRESETS.find((p) => p.id === presetId);
  const resById = new Map(r.modules.map((m) => [m.uid, m]));

  return (
    <div className="page as-page">
      <AppHeader tab="station" />
      <main className="page-in">
        <div className="page-head">
          <div className="eyebrow">{tr("Station · assemble", "Station · assembler")}</div>
          <h1 className="page-title">{tr("Assemble a station", "Assembler une station")}</h1>
          <p className="page-sub">
            {tr(
              "Dock different modules along a truss. Power runs on cables, heat on fluid lines, both sized for what crosses each segment. Then the station is checked as a structure: centre of mass, stiffness, docking and launch loads, attitude.",
              "Amarrez des modules différents le long d'une poutre. L'énergie passe par des câbles, la chaleur par des tuyaux, dimensionnés pour ce qui traverse chaque tronçon. Puis la station est vérifiée comme une structure : centre de masse, rigidité, efforts d'amarrage et de lancement, attitude.",
            )}
          </p>
          <div className="as-presets">
            {ASSEMBLY_PRESETS.map((p) => (
              <button key={p.id} className={`as-preset ${presetId === p.id ? "on" : ""}`} onClick={() => { setA(p.make()); setPresetId(p.id); }}>
                <b>{L2(p.name)}</b>
                <span>{L2(p.blurb)}</span>
              </button>
            ))}
          </div>
        </div>

        <section className="as-stage">
          <div className="as-verdict">
            <span className={`as-pill ${failing.length ? "bad" : "ok"}`}>
              {failing.length ? tr(`${failing.length} limit${failing.length > 1 ? "s" : ""} exceeded`, `${failing.length} limite${failing.length > 1 ? "s" : ""} dépassée${failing.length > 1 ? "s" : ""}`) : tr("Physically consistent", "Physiquement cohérente")}
            </span>
            <div className="as-figs">
              <div><b className="num">{power(r.power.compute_kw)}</b><span>{tr(`of compute · ${fmt(r.gpus, 0)} GPUs`, `de calcul · ${fmt(r.gpus, 0)} GPU`)}</span></div>
              <div><b className="num">{mass(r.mass.total)}</b><span>{tr(`cells would weigh ${mass(r.cells_equivalent_kg)}`, `en cellules : ${mass(r.cells_equivalent_kg)}`)}</span></div>
              <div><b className="num">{fmt(r.length_m, 0)} m</b><span>{tr("of truss", "de poutre")}</span></div>
              <div><b className="num">{fmt(r.mode_hz * 1000, 1)} mHz</b><span>{tr("first bending mode", "premier mode de flexion")}</span></div>
              <div><b className="num">{fmt(r.launch.launches, 0)}</b><span>{tr("launches", "lancements")}</span></div>
              <div><b className="num">{usd(r.cost_usd)}</b><span>{tr("hardware + launch", "matériel + lancement")}</span></div>
            </div>
          </div>
          {gl ? (
            <div className="as-viewbar">
              <Seg value={view} onChange={setView} options={[{ id: "3d", label: tr("3D, real size", "3D, taille réelle") }, { id: "side", label: tr("Side view", "Vue de côté") }]} />
            </div>
          ) : null}
          {view === "3d" && gl ? (
            <Suspense fallback={<div className="as-3d" style={{ height: 560 }} />}>
              <Station3D a={a} r={r} hover={hover} onHover={setHover} />
            </Suspense>
          ) : (
            <Schematic a={a} r={r} hover={hover} onHover={setHover} />
          )}
          <div className="as-legend">
            {(Object.keys(KIND_COLOR) as ModuleKind[]).filter((k) => r.modules.some((m) => m.kind === k)).map((k) => (
              <span key={k}><i style={{ background: KIND_COLOR[k] }} />{L2(KIND_NAME[k])}</span>
            ))}
            {preset ? <span className="as-legend-note">{L2(preset.blurb)}</span> : null}
          </div>
        </section>

        <div className="as-cols">
          <section>
            <h2 className="comp-sec-title">{tr("Modules, left to right", "Modules, de gauche à droite")} <span className="n">{a.modules.length}</span></h2>
            <div className="as-rows">
              {a.modules.map((m, i) => (
                <ModuleRow
                  key={m.uid}
                  m={m}
                  r={resById.get(m.uid)!}
                  hover={hover === m.uid}
                  onHover={(on) => setHover(on ? m.uid : null)}
                  first={i === 0}
                  last={i === a.modules.length - 1}
                  onChange={(x) => setMods(a.modules.map((y) => (y.uid === m.uid ? x : y)))}
                  onMove={(d) => {
                    const mods = [...a.modules];
                    [mods[i], mods[i + d]] = [mods[i + d], mods[i]];
                    setMods(mods);
                  }}
                  onRemove={() => setMods(a.modules.filter((y) => y.uid !== m.uid))}
                />
              ))}
            </div>
            <div className="as-add">
              {(["compute", "cell", "radiator", "power", "core", "comms"] as ModuleKind[]).map((k) => (
                <button key={k} className="btn btn-ghost btn-sm" onClick={() => setMods([...a.modules, newModule(k)])}>
                  <i className="as-dot" style={{ background: KIND_COLOR[k] }} />+ {L2(KIND_NAME[k])}
                </button>
              ))}
            </div>

            <h2 className="comp-sec-title as-sub">{tr("Station settings", "Réglages de la station")}</h2>
            <div className="as-settings">
              <label><span>{tr("Truss", "Poutre")}</span>
                <select value={a.truss} onChange={(e) => set({ truss: e.target.value })}>
                  {catalog.assembly.trusses.map((t) => <option key={t.id} value={t.id}>{itemName(t)}</option>)}
                </select>
              </label>
              <label><span>{tr("Launcher", "Lanceur")}</span>
                <select value={a.launcher} onChange={(e) => set({ launcher: e.target.value })}>
                  {catalog.launchers.map((t) => <option key={t.id} value={t.id}>{itemName(t)}</option>)}
                </select>
              </label>
              <label><span>{tr("Altitude", "Altitude")}</span>
                <span className="as-inline"><input type="range" min={350} max={900} step={5} value={a.altitude_km} onChange={(e) => set({ altitude_km: Number(e.target.value) })} /><b className="num">{fmt(a.altitude_km, 0)} km</b></span>
              </label>
              <label><span>{tr("Radiator temperature", "Température des radiateurs")}</span>
                <span className="as-inline"><input type="range" min={280} max={370} step={1} value={a.radiator_temp_k} onChange={(e) => set({ radiator_temp_k: Number(e.target.value) })} /><b className="num">{fmt(a.radiator_temp_k, 0)} K</b></span>
              </label>
              <div><span>{tr("Attitude", "Attitude")}</span>
                <Seg value={a.attitude ?? "tea"} onChange={(v) => set({ attitude: v })} options={[{ id: "gravity_gradient", label: tr("Truss to Earth", "Poutre vers la Terre") }, { id: "tea", label: tr("Inertial", "Inertielle") }]} />
              </div>
              <div><span>{tr("Joining modules", "Arrivée des modules")}</span>
                <Seg value={a.joining ?? "dock"} onChange={(v) => set({ joining: v })} options={[{ id: "berth", label: tr("Robotic arm", "Bras robotique") }, { id: "dock", label: tr("Docking", "Amarrage") }]} />
              </div>
            </div>
          </section>

          <section>
            <h2 className="comp-sec-title">{tr("Checks", "Vérifications")} <span className="n">{r.checks.length}</span></h2>
            <div className="as-checks">
              {[...r.checks].sort((p, q) => (q.ratio > 1 ? 1 : 0) - (p.ratio > 1 ? 1 : 0)).map((c) => <CheckRow key={c.id} c={c} />)}
            </div>

            <h2 className="comp-sec-title as-sub">{tr("Where the mass goes", "Où va la masse")}</h2>
            <dl className="sys-list">
              <div><dt>{tr("Modules (parts and frames)", "Modules (pièces et cadres)")}</dt><dd className="num">{mass(r.mass.modules)}</dd></div>
              <div><dt>{tr("Docking ports", "Ports d'amarrage")}</dt><dd className="num">{mass(r.mass.docking)}</dd></div>
              <div><dt>{tr(`Truss (${fmt(r.truss.kg_per_m, 0)} kg/m)`, `Poutre (${fmt(r.truss.kg_per_m, 0)} kg/m)`)}</dt><dd className="num">{mass(r.mass.truss)}</dd></div>
              <div><dt>{tr(`Power cables (${fmt(catalog.assembly.power_bus.voltage_v, 0)} V DC)`, `Câbles d'énergie (${fmt(catalog.assembly.power_bus.voltage_v, 0)} V continu)`)}</dt><dd className="num">{mass(r.mass.cables)}</dd></div>
              <div><dt>{tr("Cooling lines (ammonia, full)", "Lignes de refroidissement (ammoniac, pleines)")}</dt><dd className="num">{mass(r.mass.pipes)}</dd></div>
              <div><dt>{tr("Lost in cables / line pumps", "Perdu dans les câbles / pompes des lignes")}</dt><dd className="num">{power(r.power.cable_loss_kw)} / {power(r.power.pump_kw)}</dd></div>
              <div><dt>{tr("Widest cooling line (bore)", "Plus gros tuyau (diamètre)")}</dt><dd className="num">{fmt(Math.max(0, ...r.segments.map((s) => s.bore_mm)), 0)} mm</dd></div>
              <div><dt>{tr("Centre of mass vs core", "Centre de masse vs cœur")}</dt><dd className="num">{fmt(r.com.offset_m, 1)} m</dd></div>
              <div><dt>{tr("Heaviest module on the launcher (6 g)", "Module le plus lourd au lancement (6 g)")}</dt><dd className="num">{fmt(r.launch.axial_kn, 0)} kN</dd></div>
            </dl>
          </section>
        </div>

        <p className="as-note">
          {tr(
            "Model edges: one straight truss, modules as point masses with their wings, cables sized at a fixed current density, single-phase ammonia lines, Rayleigh estimate of the first mode, quasi-static loads. Assembly sequence: the core first, then outward. Sources and numbers are in the catalogue (assembly block).",
            "Limites du modèle : une poutre droite, modules en masses ponctuelles avec leurs ailes, câbles à densité de courant fixe, lignes d'ammoniac monophasique, premier mode estimé par Rayleigh, charges quasi statiques. Séquence d'assemblage : le cœur d'abord, puis vers l'extérieur. Sources et chiffres dans le catalogue (bloc assembly).",
          )}
        </p>
      </main>
    </div>
  );
}

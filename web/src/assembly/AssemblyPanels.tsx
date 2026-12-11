// Assembly mode of the Station builder: the left panel (presets, modules, settings) and the
// right panel (verdict, checks, where the mass goes). The 3D stage is Station3D.
import { catalog, presets } from "../engine/catalog";
import { fmt, mass, power, usd } from "../format";
import { itemName, presetName } from "../i18n/domain";
import { isFr, tr } from "../i18n/tr";
import Seg from "../ui/Seg";
import type { Assembly, AssemblyResult, ModuleKind, ModuleResult, StationModule } from "./model";
import { ASSEMBLY_PRESETS } from "./presets";
import "./assembly.css";

const L2 = (x: [string, string]) => (isFr() ? x[1] : x[0]);

// Categorical slots, dark steps, in a fixed order per module kind.
export const KIND_COLOR: Record<ModuleKind, string> = {
  compute: "#338ced", cell: "#e76624", radiator: "#00a888", power: "#d28e05", core: "#e24d8b", comms: "#9887ef",
};
const KIND_NAME: Record<ModuleKind, [string, string]> = {
  compute: ["Compute", "Calcul"], power: ["Power", "Énergie"], radiator: ["Radiators", "Radiateurs"],
  core: ["Core", "Cœur"], comms: ["Laser links", "Liens laser"], cell: ["Self-contained cell", "Cellule autonome"],
};

export function assemblyFromHash(): Assembly | null {
  try {
    const h = location.hash.slice(1);
    return h.startsWith("a=") ? (JSON.parse(decodeURIComponent(atob(h.slice(2)))) as Assembly) : null;
  } catch {
    return null;
  }
}

let uidN = 1000;
export const newModule = (kind: ModuleKind): StationModule => {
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

export function AssemblyConfig({ a, r, presetId, onChange, onPreset, hover, onHover, top }: {
  a: Assembly; r: AssemblyResult; presetId: string; onChange: (a: Assembly) => void; onPreset: (id: string) => void;
  hover: string | null; onHover: (uid: string | null) => void; top?: React.ReactNode;
}) {
  const set = (p: Partial<Assembly>) => onChange({ ...a, ...p });
  const setMods = (mods: StationModule[]) => set({ modules: mods });
  const resById = new Map(r.modules.map((m) => [m.uid, m]));
  return (
    <div className="config as-panel">
      {top ? <div className="panel-section">{top}</div> : null}
      <div className="panel-section">
        <div className="eyebrow">{tr("Start from", "Partir de")}</div>
        <div className="presets">
          {ASSEMBLY_PRESETS.map((p) => (
            <button key={p.id} className={`preset ${presetId === p.id ? "on" : ""}`} onClick={() => onPreset(p.id)}>{L2(p.name)}</button>
          ))}
        </div>
        {ASSEMBLY_PRESETS.find((p) => p.id === presetId) ? <p className="preset-desc">{L2(ASSEMBLY_PRESETS.find((p) => p.id === presetId)!.blurb)}</p> : null}
      </div>
      <div className="panel-section">
        <div className="eyebrow">{tr("Modules along the truss", "Modules le long de la poutre")} · {a.modules.length}</div>
        <div className="as-rows">
          {a.modules.map((m, i) => (
            <ModuleRow
              key={m.uid}
              m={m}
              r={resById.get(m.uid)!}
              hover={hover === m.uid}
              onHover={(on) => onHover(on ? m.uid : null)}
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
          {(["compute", "power", "radiator", "cell", "core", "comms"] as ModuleKind[]).map((k) => (
            <button key={k} className="btn btn-ghost btn-sm" onClick={() => setMods([...a.modules, newModule(k)])}>
              <i className="as-dot" style={{ background: KIND_COLOR[k] }} />+ {L2(KIND_NAME[k])}
            </button>
          ))}
        </div>
      </div>
      <div className="panel-section">
        <div className="eyebrow">{tr("Station settings", "Réglages de la station")}</div>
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
      </div>
    </div>
  );
}

export function AssemblyResults({ r }: { r: AssemblyResult }) {
  const failing = r.checks.filter((c) => c.ratio > 1);
  return (
    <div className="as-panel as-results">
      <div className="panel-section">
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
      <div className="panel-section">
        <div className="eyebrow">{tr("Checks", "Vérifications")} · {r.checks.length}</div>
        <div className="as-checks">
          {[...r.checks].sort((p, q) => (q.ratio > 1 ? 1 : 0) - (p.ratio > 1 ? 1 : 0)).map((c) => <CheckRow key={c.id} c={c} />)}
        </div>
      </div>
      <div className="panel-section">
        <div className="eyebrow">{tr("Where the mass goes", "Où va la masse")}</div>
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
      </div>
      <p className="panel-foot">
          {tr(
            "Model edges: one straight truss, modules as point masses with their wings, cables sized at a fixed current density, single-phase ammonia lines, Rayleigh estimate of the first mode, quasi-static loads. Assembly sequence: the core first, then outward. Sources and numbers are in the catalogue (assembly block).",
            "Limites du modèle : une poutre droite, modules en masses ponctuelles avec leurs ailes, câbles à densité de courant fixe, lignes d'ammoniac monophasique, premier mode estimé par Rayleigh, charges quasi statiques. Séquence d'assemblage : le cœur d'abord, puis vers l'extérieur. Sources et chiffres dans le catalogue (bloc assembly).",
          )}
      </p>
    </div>
  );
}

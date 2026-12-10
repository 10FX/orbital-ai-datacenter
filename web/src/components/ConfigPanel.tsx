import { catalog, presets } from "../engine/catalog";
import type { SatelliteDesign, Scenario } from "../engine/types";
import { fmt } from "../format";

interface Props {
  scenario: Scenario;
  onChange: (s: Scenario) => void;
}

function Slider(p: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; hint?: string }) {
  return (
    <div>
      <div className="row">
        <label>
          {p.label}
          {p.unit ? <span className="muted"> ({p.unit})</span> : null}
        </label>
        <div className="slider">
          <input type="range" min={p.min} max={p.max} step={p.step ?? 1} value={Math.min(p.max, Math.max(p.min, p.value))} onChange={(e) => p.onChange(Number(e.target.value))} />
          <input type="number" value={p.value} step={p.step ?? 1} min={0} onChange={(e) => p.onChange(Number(e.target.value))} />
        </div>
      </div>
      {p.hint ? <div className="hint">{p.hint}</div> : null}
    </div>
  );
}

function Pick<T extends { id: string; name: string }>(p: { label: string; value: string; items: T[]; onChange: (v: string) => void }) {
  return (
    <div className="row">
      <label>{p.label}</label>
      <select value={p.value} onChange={(e) => p.onChange(e.target.value)}>
        {p.items.map((it) => (
          <option key={it.id} value={it.id}>
            {it.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function ConfigPanel({ scenario: sc, onChange }: Props) {
  const s = sc.satellite;
  const set = (patch: Partial<Scenario>) => onChange({ ...sc, ...patch, id: undefined, name: sc.name?.endsWith("(modified)") || !sc.id ? sc.name : `${sc.name} (modified)` });
  const sat = <K extends keyof SatelliteDesign>(k: K, v: SatelliteDesign[K]) => set({ satellite: { ...s, [k]: v } });
  const gpu = catalog.gpus.find((g) => g.id === s.gpu)!;
  const isl = catalog.isl_terminals.find((g) => g.id === s.isl)!;
  const station = sc.node.type === "station";
  const nodes = sc.fleet.planes * sc.fleet.per_plane;

  return (
    <>
      <div className="section">
        <h3>Scenarios</h3>
        {presets.map((p) => (
          <button key={p.id} className={`preset ${sc.id === p.id ? "on" : ""}`} onClick={() => onChange(structuredClone(p))} title={p.description}>
            <b>{p.name}</b>
          </button>
        ))}
        {sc.description ? <div className="hint">{sc.description}</div> : null}
      </div>

      <div className="section">
        <h3>Compute</h3>
        <Pick label="GPU" value={s.gpu} items={catalog.gpus} onChange={(v) => sat("gpu", v)} />
        <Slider label="GPUs per satellite" value={s.gpu_count} min={1} max={2000} onChange={(v) => sat("gpu_count", Math.max(1, Math.round(v)))}
          hint={`${fmt(s.gpu_count * gpu.power_kw, 0)} kW of compute, ${gpu.power_kw} kW and ~${gpu.mass_kg} kg per GPU at rack level.`} />
        <Slider label="Shielding per GPU" unit="kg" value={s.shielding_kg_per_gpu} min={0} max={10} step={0.5} onChange={(v) => sat("shielding_kg_per_gpu", v)} />
      </div>

      <div className="section">
        <h3>Power</h3>
        <Pick label="Solar cells" value={s.solar} items={catalog.solar} onChange={(v) => sat("solar", v)} />
        <Slider label="Solar wings" value={s.solar_wings} min={1} max={16} onChange={(v) => sat("solar_wings", Math.max(1, Math.round(v)))}
          hint="More, shorter wings are stiffer (first mode ∝ 1/L²)." />
        <Pick label="Battery" value={s.battery} items={catalog.batteries} onChange={(v) => sat("battery", v)} />
        <Slider label="Load kept in eclipse" unit="%" value={Math.round(s.eclipse_load_fraction * 100)} min={0} max={100} onChange={(v) => sat("eclipse_load_fraction", v / 100)} />
      </div>

      <div className="section">
        <h3>Thermal</h3>
        <Pick label="Radiators" value={s.radiator} items={catalog.radiators} onChange={(v) => sat("radiator", v)} />
        <Slider label="Radiator temperature" unit="K" value={s.radiator_temp_k} min={280} max={400} onChange={(v) => sat("radiator_temp_k", v)}
          hint={`Emitted flux ∝ T⁴. GPU junction ≈ T + ${catalog.thermal_loop.chip_to_radiator_dt_k} K, max ${gpu.t_junction_max_k} K.`} />
      </div>

      <div className="section">
        <h3>Links &amp; propulsion</h3>
        <Pick label="Laser terminal" value={s.isl} items={catalog.isl_terminals} onChange={(v) => sat("isl", v)} />
        <Slider label="Terminals" value={s.isl_count} min={0} max={32} onChange={(v) => sat("isl_count", Math.round(v))}
          hint={`${fmt(s.isl_count * isl.gbps, 0)} Gbit/s per satellite, range ~${isl.range_km} km, TRL ${isl.trl}.`} />
        <Pick label="Thruster" value={s.thruster} items={catalog.thrusters} onChange={(v) => sat("thruster", v)} />
        <Slider label="Thrusters" value={s.thruster_count} min={0} max={16} onChange={(v) => sat("thruster_count", Math.round(v))} />
        <Slider label="Extra Δv (deorbit, avoidance)" unit="m/s" value={s.extra_dv_m_s} min={0} max={1000} step={10} onChange={(v) => sat("extra_dv_m_s", v)} />
      </div>

      <div className="section">
        <h3>Orbit &amp; launch</h3>
        <div className="row">
          <label>Orbit</label>
          <select value={s.orbit} onChange={(e) => sat("orbit", e.target.value as SatelliteDesign["orbit"])}>
            <option value="sso_dawn_dusk">Sun-synchronous dawn-dusk</option>
            <option value="inclined">Inclined (eclipses every orbit)</option>
          </select>
        </div>
        <Slider label="Altitude" unit="km" value={s.altitude_km} min={350} max={1500} step={10} onChange={(v) => sat("altitude_km", v)} />
        {s.orbit === "sso_dawn_dusk" ? (
          <Slider label="Worst-case β angle" unit="°" value={s.beta_worst_deg} min={0} max={90} onChange={(v) => sat("beta_worst_deg", v)}
            hint="Dawn-dusk orbits keep the sun at 60–90° from the orbit plane; below ~67° short seasonal eclipses appear." />
        ) : (
          <Slider label="Inclination" unit="°" value={s.inclination_deg} min={0} max={120} onChange={(v) => sat("inclination_deg", v)} />
        )}
        <Slider label="Lifetime" unit="years" value={s.lifetime_years} min={1} max={15} onChange={(v) => sat("lifetime_years", v)} />
        <Pick label="Launcher" value={s.launcher} items={catalog.launchers} onChange={(v) => sat("launcher", v)} />
      </div>

      <div className="section">
        <h3>Node: satellite or station</h3>
        <div className="row">
          <label>Node type</label>
          <select value={sc.node.type} onChange={(e) => set({ node: { ...sc.node, type: e.target.value as "satellite" | "station" } })}>
            <option value="satellite">Single satellite</option>
            <option value="station">Station of docked cells</option>
          </select>
        </div>
        {station ? (
          <Slider label="Cells per station" value={sc.node.cells} min={1} max={3000} onChange={(v) => set({ node: { ...sc.node, cells: Math.max(1, Math.round(v)) } })}
            hint="Each cell is the satellite above, docked into a flat sheet with its own power and radiators." />
        ) : null}
      </div>

      <div className="section">
        <h3>Fleet <span>{nodes} node{nodes > 1 ? "s" : ""}</span></h3>
        <div className="row">
          <label>Layout</label>
          <select value={sc.fleet.layout} onChange={(e) => set({ fleet: { ...sc.fleet, layout: e.target.value as "walker" | "cluster" } })}>
            <option value="walker">Walker constellation</option>
            <option value="cluster">Formation cluster</option>
          </select>
        </div>
        {sc.fleet.layout === "walker" ? (
          <>
            <Slider label="Planes" value={sc.fleet.planes} min={1} max={40} onChange={(v) => set({ fleet: { ...sc.fleet, planes: Math.max(1, Math.round(v)) } })} />
            <Slider label="Nodes per plane" value={sc.fleet.per_plane} min={1} max={100} onChange={(v) => set({ fleet: { ...sc.fleet, per_plane: Math.max(1, Math.round(v)) } })} />
            <Slider label="Phasing F" value={sc.fleet.phasing} min={0} max={Math.max(0, sc.fleet.planes - 1)} onChange={(v) => set({ fleet: { ...sc.fleet, phasing: Math.round(v) } })} />
          </>
        ) : (
          <>
            <Slider label="Nodes" value={sc.fleet.per_plane} min={1} max={200} onChange={(v) => set({ fleet: { ...sc.fleet, planes: 1, per_plane: Math.max(1, Math.round(v)) } })} />
            <Slider label="Spacing" unit="km" value={sc.fleet.cluster_spacing_km} min={0.1} max={500} step={0.1} onChange={(v) => set({ fleet: { ...sc.fleet, cluster_spacing_km: v } })} />
          </>
        )}
      </div>

      <div className="section">
        <h3>Workload &amp; economics</h3>
        <Pick label="Workload" value={sc.workload} items={catalog.workloads} onChange={(v) => set({ workload: v })} />
        <div className="row">
          <label>Training sync</label>
          <select value={sc.strategy} onChange={(e) => set({ strategy: e.target.value as "diloco" | "sync" })}>
            <option value="diloco">DiLoCo (low communication)</option>
            <option value="sync">Synchronous data-parallel</option>
          </select>
        </div>
        <Slider label="Budget" unit="B USD" value={sc.budget_usd / 1e9} min={1} max={1000} onChange={(v) => set({ budget_usd: v * 1e9 })} />
        <Slider label="Deployment window" unit="years" value={sc.deploy_years} min={1} max={15} onChange={(v) => set({ deploy_years: v })} />
      </div>
      <div className="footer">
        All component figures come from <code>data/catalog.json</code> with their sources; values marked “approx.” are estimates to refine.
      </div>
    </>
  );
}

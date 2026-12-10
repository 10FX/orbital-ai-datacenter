import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { catalog, presets } from "../engine/catalog";
import type { SatelliteDesign, Scenario } from "../engine/types";
import { fmt, power } from "../format";

interface Props {
  scenario: Scenario;
  onChange: (s: Scenario) => void;
}

function Slider(p: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; hint?: string }) {
  const v = Math.min(p.max, Math.max(p.min, p.value));
  const pct = ((v - p.min) / (p.max - p.min)) * 100;
  return (
    <div className="field">
      <div className="field-top">
        <label>{p.label}</label>
        <span className="field-val">
          <input
            type="number"
            value={p.value}
            step={p.step ?? 1}
            min={0}
            onChange={(e) => p.onChange(Number(e.target.value))}
            style={{ width: `${Math.max(2, String(p.value).length) + 1}ch` }}
            aria-label={p.label}
          />
          {p.unit ? <span className="unit">{p.unit}</span> : null}
        </span>
      </div>
      <input
        className="range"
        type="range"
        min={p.min}
        max={p.max}
        step={p.step ?? 1}
        value={v}
        style={{ ["--p" as string]: `${pct}%` }}
        onChange={(e) => p.onChange(Number(e.target.value))}
        aria-label={`${p.label} slider`}
      />
      {p.hint ? <div className="field-hint">{p.hint}</div> : null}
    </div>
  );
}

function Select(p: { label: string; value: string; options: { id: string; name: string }[]; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label className="field-label">{p.label}</label>
      <div className="select">
        <select value={p.value} onChange={(e) => p.onChange(e.target.value)} aria-label={p.label}>
          {p.options.map((it) => (
            <option key={it.id} value={it.id}>
              {it.name}
            </option>
          ))}
        </select>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
}

function Group({ title, summary, open, onToggle, children }: { title: string; summary: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className={`group ${open ? "open" : ""}`}>
      <button className="group-head" onClick={onToggle} aria-expanded={open}>
        <span className="group-title">{title}</span>
        <span className="group-sum">{summary}</span>
        <svg className="chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            className="group-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="group-inner">{children}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

const short = (name: string) => name.replace(/\s*\(.*\)\s*/g, " ").trim();

export default function ConfigPanel({ scenario: sc, onChange }: Props) {
  const [open, setOpen] = useState<string | null>("compute");
  const toggle = (k: string) => setOpen((o) => (o === k ? null : k));
  const s = sc.satellite;
  const set = (patch: Partial<Scenario>) => onChange({ ...sc, ...patch, id: undefined, name: sc.name?.endsWith("(modified)") || !sc.id ? sc.name : `${sc.name} (modified)` });
  const sat = <K extends keyof SatelliteDesign>(k: K, v: SatelliteDesign[K]) => set({ satellite: { ...s, [k]: v } });
  const gpu = catalog.gpus.find((g) => g.id === s.gpu)!;
  const isl = catalog.isl_terminals.find((g) => g.id === s.isl)!;
  const station = sc.node.type === "station";
  const nodes = sc.fleet.planes * sc.fleet.per_plane;
  const solar = catalog.solar.find((x) => x.id === s.solar)!;
  const rad = catalog.radiators.find((x) => x.id === s.radiator)!;
  const workload = catalog.workloads.find((w) => w.id === sc.workload)!;

  return (
    <div className="config">
      <div className="panel-section">
        <div className="eyebrow">Start from</div>
        <div className="presets">
          {presets.map((p) => (
            <button key={p.id} className={`preset ${sc.id === p.id ? "on" : ""}`} onClick={() => onChange(structuredClone(p))}>
              {p.name}
            </button>
          ))}
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={sc.id ?? sc.name} className="preset-desc" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            {sc.description ?? "Your own design. Change anything below; the link in the address bar keeps it."}
          </motion.p>
        </AnimatePresence>
      </div>

      <div className="eyebrow pad">Design</div>
      <div className="groups">
        <Group title="Compute" summary={`${s.gpu_count} × ${short(gpu.name).split(" ").slice(-1)[0]}`} open={open === "compute"} onToggle={() => toggle("compute")}>
          <Select label="GPU" value={s.gpu} options={catalog.gpus} onChange={(v) => sat("gpu", v)} />
          <Slider label="GPUs per satellite" value={s.gpu_count} min={1} max={2000} onChange={(v) => sat("gpu_count", Math.max(1, Math.round(v)))}
            hint={`${power(s.gpu_count * gpu.power_kw)} of compute. ${gpu.power_kw} kW and ~${gpu.mass_kg} kg per GPU at rack level.`} />
          <Slider label="Shielding per GPU" unit="kg" value={s.shielding_kg_per_gpu} min={0} max={10} step={0.5} onChange={(v) => sat("shielding_kg_per_gpu", v)} />
        </Group>

        <Group title="Power" summary={`${s.solar_wings} wings`} open={open === "power"} onToggle={() => toggle("power")}>
          <Select label="Solar cells" value={s.solar} options={catalog.solar} onChange={(v) => sat("solar", v)} />
          <Slider label="Solar wings" value={s.solar_wings} min={1} max={16} onChange={(v) => sat("solar_wings", Math.max(1, Math.round(v)))}
            hint="More, shorter wings are stiffer: the first vibration mode goes as 1/L²." />
          <Select label="Battery" value={s.battery} options={catalog.batteries} onChange={(v) => sat("battery", v)} />
          <Slider label="Load kept in eclipse" unit="%" value={Math.round(s.eclipse_load_fraction * 100)} min={0} max={100} onChange={(v) => sat("eclipse_load_fraction", v / 100)} />
          <div className="field-hint">{short(solar.name)}.</div>
        </Group>

        <Group title="Thermal" summary={`${fmt(s.radiator_temp_k, 0)} K`} open={open === "thermal"} onToggle={() => toggle("thermal")}>
          <Select label="Radiators" value={s.radiator} options={catalog.radiators} onChange={(v) => sat("radiator", v)} />
          <Slider label="Radiator temperature" unit="K" value={s.radiator_temp_k} min={280} max={400} onChange={(v) => sat("radiator_temp_k", v)}
            hint={`Emitted flux goes as T⁴. Chips run about ${catalog.thermal_loop.chip_to_radiator_dt_k} K hotter, ${gpu.t_junction_max_k} K at most.`} />
          <div className="field-hint">{short(rad.name)}.</div>
        </Group>

        <Group title="Links & propulsion" summary={`${fmt(s.isl_count * isl.gbps, 0)} Gb/s`} open={open === "links"} onToggle={() => toggle("links")}>
          <Select label="Laser terminal" value={s.isl} options={catalog.isl_terminals} onChange={(v) => sat("isl", v)} />
          <Slider label="Terminals" value={s.isl_count} min={0} max={32} onChange={(v) => sat("isl_count", Math.round(v))}
            hint={`${fmt(s.isl_count * isl.gbps, 0)} Gbit/s per node, range ~${isl.range_km} km, TRL ${isl.trl}.`} />
          <Select label="Thruster" value={s.thruster} options={catalog.thrusters} onChange={(v) => sat("thruster", v)} />
          <Slider label="Thrusters" value={s.thruster_count} min={0} max={16} onChange={(v) => sat("thruster_count", Math.round(v))} />
          <Slider label="Extra Δv" unit="m/s" value={s.extra_dv_m_s} min={0} max={1000} step={10} onChange={(v) => sat("extra_dv_m_s", v)}
            hint="Deorbit and collision avoidance." />
        </Group>

        <Group title="Orbit & launch" summary={`${fmt(s.altitude_km, 0)} km`} open={open === "orbit"} onToggle={() => toggle("orbit")}>
          <Select
            label="Orbit"
            value={s.orbit}
            options={[
              { id: "sso_dawn_dusk", name: "Sun-synchronous, dawn-dusk" },
              { id: "inclined", name: "Inclined (eclipse every orbit)" },
            ]}
            onChange={(v) => sat("orbit", v as SatelliteDesign["orbit"])}
          />
          <Slider label="Altitude" unit="km" value={s.altitude_km} min={350} max={1500} step={10} onChange={(v) => sat("altitude_km", v)} />
          {s.orbit === "sso_dawn_dusk" ? (
            <Slider label="Worst-case β angle" unit="°" value={s.beta_worst_deg} min={0} max={90} onChange={(v) => sat("beta_worst_deg", v)}
              hint="Dawn-dusk orbits keep the sun 60–90° from the orbit plane. Below ~67°, short seasonal eclipses appear." />
          ) : (
            <Slider label="Inclination" unit="°" value={s.inclination_deg} min={0} max={120} onChange={(v) => sat("inclination_deg", v)} />
          )}
          <Slider label="Lifetime" unit="yr" value={s.lifetime_years} min={1} max={15} onChange={(v) => sat("lifetime_years", v)} />
          <Select label="Launcher" value={s.launcher} options={catalog.launchers} onChange={(v) => sat("launcher", v)} />
        </Group>

        <Group title="Node" summary={station ? `Station · ${fmt(sc.node.cells, 0)} cells` : "Satellite"} open={open === "node"} onToggle={() => toggle("node")}>
          <Select
            label="Node type"
            value={sc.node.type}
            options={[
              { id: "satellite", name: "Single satellite" },
              { id: "station", name: "Station of docked cells" },
            ]}
            onChange={(v) => set({ node: { ...sc.node, type: v as "satellite" | "station" } })}
          />
          {station ? (
            <Slider label="Cells per station" value={sc.node.cells} min={1} max={3000} onChange={(v) => set({ node: { ...sc.node, cells: Math.max(1, Math.round(v)) } })}
              hint="Each cell is the satellite above, docked into a flat sheet with its own power and radiators." />
          ) : null}
        </Group>

        <Group title="Fleet" summary={`${nodes} node${nodes > 1 ? "s" : ""}`} open={open === "fleet"} onToggle={() => toggle("fleet")}>
          <Select
            label="Layout"
            value={sc.fleet.layout}
            options={[
              { id: "walker", name: "Walker constellation" },
              { id: "cluster", name: "Formation cluster" },
            ]}
            onChange={(v) => set({ fleet: { ...sc.fleet, layout: v as "walker" | "cluster" } })}
          />
          {sc.fleet.layout === "walker" ? (
            <>
              <Slider label="Planes" value={sc.fleet.planes} min={1} max={40} onChange={(v) => set({ fleet: { ...sc.fleet, planes: Math.max(1, Math.round(v)) } })} />
              <Slider label="Nodes per plane" value={sc.fleet.per_plane} min={1} max={100} onChange={(v) => set({ fleet: { ...sc.fleet, per_plane: Math.max(1, Math.round(v)) } })} />
              <Slider label="Phasing F" value={sc.fleet.phasing} min={0} max={Math.max(1, sc.fleet.planes - 1)} onChange={(v) => set({ fleet: { ...sc.fleet, phasing: Math.round(v) } })} />
            </>
          ) : (
            <>
              <Slider label="Nodes" value={sc.fleet.per_plane} min={1} max={200} onChange={(v) => set({ fleet: { ...sc.fleet, planes: 1, per_plane: Math.max(1, Math.round(v)) } })} />
              <Slider label="Spacing" unit="km" value={sc.fleet.cluster_spacing_km} min={0.1} max={500} step={0.1} onChange={(v) => set({ fleet: { ...sc.fleet, cluster_spacing_km: v } })} />
            </>
          )}
        </Group>

        <Group title="Workload & budget" summary={short(workload.name).split(",")[0]} open={open === "work"} onToggle={() => toggle("work")}>
          <Select label="Workload" value={sc.workload} options={catalog.workloads} onChange={(v) => set({ workload: v })} />
          <Select
            label="Training sync"
            value={sc.strategy}
            options={[
              { id: "diloco", name: "DiLoCo (low communication)" },
              { id: "sync", name: "Synchronous data-parallel" },
            ]}
            onChange={(v) => set({ strategy: v as "diloco" | "sync" })}
          />
          <Slider label="Budget" unit="B$" value={sc.budget_usd / 1e9} min={1} max={1000} onChange={(v) => set({ budget_usd: v * 1e9 })} />
          <Slider label="Deployment window" unit="yr" value={sc.deploy_years} min={1} max={15} onChange={(v) => set({ deploy_years: v })} />
        </Group>
      </div>

      <p className="panel-foot">
        Every component figure comes from <code>data/catalog.json</code>, with its source. Values marked “approx.” are estimates.
      </p>
    </div>
  );
}

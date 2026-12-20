import { useState, type ReactNode } from "react";
import { isSavedId } from "../app/designs";
import { AnimatePresence, motion } from "motion/react";
import { requiredTerminals, terminalCount } from "../engine/optical";
import { catalog, presets } from "../engine/catalog";
import type { SatelliteDesign, Scenario, Strategy } from "../engine/types";
import type { ScenarioResult } from "../engine/scenario";
import { tr } from "../i18n/tr";
import { fmt, power } from "../format";
import { t } from "../i18n";
import { itemName, items, presetDescription, presetName } from "../i18n/domain";

interface Props {
  scenario: Scenario;
  onChange: (s: Scenario) => void;
  /** Current result, to show what the automatic sizes come to. */
  result?: ScenarioResult;
  /** Replaces the "start from" list (the Station tab puts the design's name and actions here). */
  top?: ReactNode;
  /** When the design is assembled in orbit: solar wings on each power segment, and the fewest that stay stiff. */
  segmentWings?: { wings: number; needed: number };
}

export function TerminalBudget({ sc }: { sc: Scenario }) {
  const need = requiredTerminals(sc.fleet), have = terminalCount(sc);
  if (!need) return null;
  return (
    <p className="fleet-key" role="status" style={have < need ? {color: "var(--bad)"} : undefined}>
      {tr(`${have} terminals available per node, ${need} needed for simultaneous links.`,
        `${have} terminaux disponibles par nœud, ${need} nécessaires pour les liaisons simultanées.`)}
      {have < need && tr(" Add terminals or reduce the number of neighbours.", " Ajoute des terminaux ou réduis le nombre de voisins.")}
    </p>
  );
}

/** A quantity sized by the engine ("Auto") or set by hand. */
function AutoNum(p: { label: string; value: number | null | undefined; auto: number; unit: string; digits?: number; step?: number; onChange: (v: number | null) => void; hint?: string }) {
  const isAuto = p.value === null || p.value === undefined;
  const shown = isAuto ? p.auto : (p.value as number);
  return (
    <div className="field">
      <div className="field-top">
        <label>{p.label}</label>
        <span className="field-val">
          {isAuto ? (
            <span className="auto-val num">{fmt(shown, p.digits ?? 0)}</span>
          ) : (
            <input
              type="number"
              value={Number(shown.toFixed(p.digits ?? 0))}
              step={p.step ?? 1}
              min={0}
              onChange={(e) => p.onChange(Math.max(0, Number(e.target.value)))}
              style={{ width: `${Math.max(3, String(Math.round(shown)).length) + 2}ch` }}
              aria-label={p.label}
            />
          )}
          <span className="unit">{p.unit}</span>
          <button
            className={`auto-btn ${isAuto ? "on" : ""}`}
            onClick={() => p.onChange(isAuto ? Number(shown.toFixed(p.digits ?? 0)) : null)}
            aria-pressed={isAuto}
            title={isAuto ? tr("Set by hand", "Fixer à la main") : tr("Size automatically", "Dimensionner automatiquement")}
          >
            Auto
          </button>
        </span>
      </div>
      {p.hint ? <div className="field-hint">{p.hint}</div> : null}
    </div>
  );
}

export function Slider(p: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; hint?: string; log?: boolean }) {
  const v = Math.min(p.max, Math.max(p.min, p.value));
  // Log scale: the track runs 0–1000 and maps to min–max geometrically (1 GPU to 50,000 on one slider).
  const toPos = (x: number) => (p.log ? (1000 * Math.log(x / p.min)) / Math.log(p.max / p.min) : x);
  const fromPos = (x: number) => (p.log ? Math.round(p.min * Math.pow(p.max / p.min, x / 1000)) : x);
  const pct = p.log ? toPos(v) / 10 : ((v - p.min) / (p.max - p.min)) * 100;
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
        min={p.log ? 0 : p.min}
        max={p.log ? 1000 : p.max}
        step={p.log ? 1 : p.step ?? 1}
        value={toPos(v)}
        style={{ ["--p" as string]: `${pct}%` }}
        onChange={(e) => p.onChange(fromPos(Number(e.target.value)))}
        aria-label={`${p.label} slider`}
      />
      {p.hint ? <div className="field-hint">{p.hint}</div> : null}
    </div>
  );
}

export function Select(p: { label: string; value: string; options: { id: string; name: string }[]; onChange: (v: string) => void }) {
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

export function Group({ title, summary, open, onToggle, children }: { title: string; summary: string; open: boolean; onToggle: () => void; children: ReactNode }) {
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

export default function ConfigPanel({ scenario: sc, onChange, result, top, segmentWings: sw }: Props) {
  const [open, setOpen] = useState<string | null>("compute");
  const toggle = (k: string) => setOpen((o) => (o === k ? null : k));
  const s = sc.satellite;
  const maxWings = catalog.limits.max_solar_wings ?? 8;
  // A saved design keeps its id and name while edited (so saving updates it); a preset
  // becomes an unnamed variant ("… (modified)").
  const set = (patch: Partial<Scenario>) =>
    onChange(
      isSavedId(sc.id)
        ? { ...sc, ...patch }
        : { ...sc, ...patch, id: undefined, name: sc.name?.endsWith(t.config.modified) || !sc.id ? sc.name : `${presetName(sc)} ${t.config.modified}` },
    );
  const sat = <K extends keyof SatelliteDesign>(k: K, v: SatelliteDesign[K]) => set({ satellite: { ...s, [k]: v } });
  const z = result?.sat.sizing;
  const autoOpt = (label: string) => ({ id: "", name: label });
  const gpu = catalog.gpus.find((g) => g.id === s.gpu)!;
  const isl = catalog.isl_terminals.find((g) => g.id === s.isl)!;
  const nodes = sc.fleet.planes * sc.fleet.per_plane;
  const workload = catalog.models.find((w) => w.id === sc.workload)!;

  return (
    <div className="config">
      {top ? <div className="panel-section">{top}</div> : (
      <div className="panel-section">
        <div className="eyebrow">{t.config.startFrom}</div>
        <div className="presets">
          {presets.map((p) => (
            <button key={p.id} className={`preset ${sc.id === p.id ? "on" : ""}`} onClick={() => onChange(structuredClone(p))}>
              {presetName(p)}
            </button>
          ))}
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={sc.id ?? sc.name} className="preset-desc" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            {presetDescription(sc) ?? t.config.custom}
          </motion.p>
        </AnimatePresence>
      </div>
      )}

      <div className="groups">
        <Group title={t.config.compute} summary={`${s.gpu_count} × ${short(gpu.name).split(" ").slice(-1)[0]}`} open={open === "compute"} onToggle={() => toggle("compute")}>
          <Select label={t.config.gpu} value={s.gpu} options={items(catalog.gpus)} onChange={(v) => sat("gpu", v)} />
          <Slider label={t.config.gpusPerSat} value={s.gpu_count} min={1} max={50000} log onChange={(v) => sat("gpu_count", Math.max(1, Math.round(v)))}
            hint={t.config.gpuHint(power(s.gpu_count * gpu.power_kw), fmt(gpu.power_kw, 1), fmt(gpu.mass_kg, 0))} />
          <Select
            label={tr("Host (CPUs, switches)", "Hôte (CPU, switchs)")}
            value={s.host ?? ""}
            options={[autoOpt(tr("Matching the accelerator", "Celui de l'accélérateur")), ...items(catalog.hosts)]}
            onChange={(v) => sat("host", v || undefined)}
          />
          <Slider label={t.config.shielding} unit="kg" value={s.shielding_kg_per_gpu} min={0} max={10} step={0.5} onChange={(v) => sat("shielding_kg_per_gpu", v)} />
        </Group>

        <Group title={t.config.power} summary={t.config.wings(sw ? sw.wings : s.solar_wings)} open={open === "power"} onToggle={() => toggle("power")}>
          <Select label={t.config.solarCells} value={s.solar} options={items(catalog.solar)} onChange={(v) => sat("solar", v)} />
          {sw ? (
            <Slider
              label={tr("Solar wings per power segment", "Ailes solaires par segment énergie")}
              value={sw.wings}
              min={Math.min(sw.needed, maxWings)}
              max={Math.max(maxWings, sw.wings)}
              step={2}
              onChange={(v) => sat("solar_wings", Math.max(Math.min(sw.needed, maxWings), Math.round(v)))}
              hint={tr(
                `Assembled in orbit: each power segment carries ${sw.needed >= maxWings ? "" : `${sw.needed} to `}${maxWings} wings, the most one module may carry (the ISS count). More solar area means more power segments, not more wings.`,
                `Assemblé en orbite : chaque segment énergie porte ${sw.needed >= maxWings ? "" : `de ${sw.needed} à `}${maxWings} ailes, le plus qu'un module puisse porter (autant que l'ISS). Plus de surface solaire, ce sont plus de segments énergie, pas plus d'ailes.`,
              )}
            />
          ) : (
            <Slider label={t.config.solarWings} value={s.solar_wings} min={1} max={Math.max(catalog.limits.max_solar_wings ?? 8, s.solar_wings)} onChange={(v) => sat("solar_wings", Math.max(1, Math.round(v)))}
              hint={t.config.wingsHint} />
          )}
          <AutoNum label={tr("Solar array (start of life)", "Panneaux (début de vie)")} unit="kW" value={s.solar_kw} auto={z?.solar_kw.required ?? 0} onChange={(v) => sat("solar_kw", v)}
            hint={z && !z.solar_kw.auto ? tr(`Needs ${fmt(z.solar_kw.required, 0)} kW.`, `Il en faut ${fmt(z.solar_kw.required, 0)} kW.`) : undefined} />
          <Select label={t.config.battery} value={s.battery} options={items(catalog.batteries)} onChange={(v) => sat("battery", v)} />
          <AutoNum label={tr("Battery energy", "Énergie de la batterie")} unit="kWh" value={s.battery_kwh} auto={z?.battery_kwh.required ?? 0} digits={1} step={0.5} onChange={(v) => sat("battery_kwh", v)}
            hint={z && !z.battery_kwh.auto ? tr(`Needs ${fmt(z.battery_kwh.required, 1)} kWh.`, `Il en faut ${fmt(z.battery_kwh.required, 1)} kWh.`) : undefined} />
          <Slider label={t.config.eclipseLoad} unit="%" value={Math.round(s.eclipse_load_fraction * 100)} min={0} max={100} onChange={(v) => sat("eclipse_load_fraction", v / 100)} />
          <Select label={tr("Power conditioning", "Conditionnement électrique")} value={s.pmad ?? catalog.pmad[0].id} options={items(catalog.pmad)} onChange={(v) => sat("pmad", v)} />
        </Group>

        <Group title={t.config.thermal} summary={`${fmt(s.radiator_temp_k, 0)} K`} open={open === "thermal"} onToggle={() => toggle("thermal")}>
          <Select label={t.config.radiators} value={s.radiator} options={items(catalog.radiators)} onChange={(v) => sat("radiator", v)} />
          <Slider label={t.config.radTemp} unit="K" value={s.radiator_temp_k} min={280} max={400} onChange={(v) => sat("radiator_temp_k", v)}
            hint={t.config.radHint(catalog.thermal_loop.chip_to_radiator_dt_k, gpu.t_junction_max_k)} />
          <AutoNum label={tr("Radiator area", "Surface de radiateurs")} unit="m²" value={s.radiator_m2} auto={z?.radiator_m2.required ?? 0} onChange={(v) => sat("radiator_m2", v)}
            hint={z && !z.radiator_m2.auto && result ? tr(`Runs at ${fmt(result.sat.thermal.radiator_temp_k, 0)} K to reject the heat.`, `Tourne à ${fmt(result.sat.thermal.radiator_temp_k, 0)} K pour évacuer la chaleur.`) : undefined} />
        </Group>

        <Group
          title={tr("Wear & servicing", "Usure et entretien")}
          summary={result ? tr(`${fmt(result.sat.reliability.capacity_eol * 100, 0)} % of GPUs at end of life`, `${fmt(result.sat.reliability.capacity_eol * 100, 0)} % des GPU en fin de vie`) : ""}
          open={open === "wear"}
          onToggle={() => toggle("wear")}
        >
          <Slider
            label={tr("Spare GPUs on board", "GPU de réserve à bord")}
            unit="%"
            value={Math.round((s.spare_gpu_fraction ?? 0) * 100)}
            min={0}
            max={100}
            onChange={(v) => sat("spare_gpu_fraction", Math.max(0, v) / 100)}
            hint={result ? tr(
              `Powered off until a GPU dies. GPUs die at ~${fmt(result.sat.reliability.gpu_failures_per_yr * 100, 1)} %/yr here (heat, dose, latch-up).`,
              `Éteints jusqu'à ce qu'un GPU meure. Ici, les GPU meurent à ~${fmt(result.sat.reliability.gpu_failures_per_yr * 100, 1)} %/an (chaleur, dose, latch-up).`,
            ) : undefined}
          />
          <Select
            label={tr("Servicing", "Entretien")}
            value={s.maintenance ?? "none"}
            options={[
              { id: "none", name: tr("None: dead GPUs stay dead", "Aucun : un GPU mort reste mort") },
              { id: "robotic", name: tr("Robots swap GPUs at each resupply", "Des robots changent les GPU à chaque ravitaillement") },
            ]}
            onChange={(v) => sat("maintenance", v as SatelliteDesign["maintenance"])}
          />
          <Select
            label={tr("Latch-up protection", "Protection contre le latch-up")}
            value={s.latchup_protection === false ? "off" : "on"}
            options={[
              { id: "on", name: tr("Current-limit cutoff (<1 ms)", "Coupure sur surintensité (<1 ms)") },
              { id: "off", name: tr("None", "Aucune") },
            ]}
            onChange={(v) => sat("latchup_protection", v === "on")}
          />
        </Group>

        <Group title={tr("Attitude & avionics", "Attitude et avionique")} summary={result ? `${result.sat.adcs.units} × ${short(itemName(catalog.adcs.find((a) => a.id === result.sat.parts.adcs)!)).split(" ").slice(0, 2).join(" ")}` : ""} open={open === "adcs"} onToggle={() => toggle("adcs")}>
          <Select
            label={tr("Attitude control", "Contrôle d'attitude")}
            value={s.adcs ?? ""}
            options={[autoOpt(tr("Lightest that holds the momentum", "Le plus léger qui tient le moment")), ...items(catalog.adcs)]}
            onChange={(v) => sat("adcs", v || undefined)}
          />
          <AutoNum label={tr("Units", "Unités")} unit="" value={s.adcs_count} auto={z?.adcs_units.required ?? 4} onChange={(v) => sat("adcs_count", v === null ? null : Math.round(v))}
            hint={result ? tr(`Must store ${fmt(result.sat.adcs.momentum_nms, 0)} N·m·s, one unit spare.`, `Doit stocker ${fmt(result.sat.adcs.momentum_nms, 0)} N·m·s, une unité en secours.`) : undefined} />
          <Select label={tr("Avionics", "Avionique")} value={s.avionics ?? catalog.avionics[0].id} options={items(catalog.avionics)} onChange={(v) => sat("avionics", v)} />
          <Select label={tr("Ground link", "Liaison sol")} value={s.downlink ?? catalog.downlinks[0].id} options={items(catalog.downlinks)} onChange={(v) => sat("downlink", v)} />
          <Slider label={tr("Ground terminals", "Terminaux sol")} value={s.downlink_count ?? 1} min={0} max={8} onChange={(v) => sat("downlink_count", Math.round(v))} />
        </Group>

        <Group title={t.config.links} summary={`${fmt(s.isl_count * isl.gbps, 0)} Gb/s`} open={open === "links"} onToggle={() => toggle("links")}>
          <Select label={t.config.laser} value={s.isl} options={items(catalog.isl_terminals)} onChange={(v) => sat("isl", v)} />
          <Slider label={t.config.terminals} value={s.isl_count} min={0} max={32} onChange={(v) => sat("isl_count", Math.round(v))}
            hint={t.config.islHint(fmt(s.isl_count * isl.gbps, 0), isl.range_km, isl.trl)} />
          <Select label={t.config.thruster} value={s.thruster} options={items(catalog.thrusters)} onChange={(v) => sat("thruster", v)} />
          <Slider label={t.config.thrusters} value={s.thruster_count} min={0} max={16} onChange={(v) => sat("thruster_count", Math.round(v))} />
          <Slider label={t.config.extraDv} unit="m/s" value={s.extra_dv_m_s} min={0} max={1000} step={10} onChange={(v) => sat("extra_dv_m_s", v)}
            hint={t.config.dvHint} />
        </Group>

        <Group title={t.config.orbitLaunch} summary={`${fmt(s.altitude_km, 0)} km`} open={open === "orbit"} onToggle={() => toggle("orbit")}>
          <Select
            label={t.config.orbit}
            value={s.orbit}
            options={[
              { id: "sso_dawn_dusk", name: t.config.sso },
              { id: "inclined", name: t.config.inclined },
            ]}
            onChange={(v) => sat("orbit", v as SatelliteDesign["orbit"])}
          />
          <Slider label={t.config.altitude} unit="km" value={s.altitude_km} min={350} max={1500} step={10} onChange={(v) => sat("altitude_km", v)} />
          {s.orbit === "sso_dawn_dusk" ? (
            <Slider label={t.config.beta} unit="°" value={s.beta_worst_deg} min={0} max={90} onChange={(v) => sat("beta_worst_deg", v)}
              hint={t.config.betaHint} />
          ) : (
            <Slider label={t.config.inclination} unit="°" value={s.inclination_deg} min={0} max={120} onChange={(v) => sat("inclination_deg", v)} />
          )}
          <Slider label={t.config.lifetime} unit={t.config.yr} value={s.lifetime_years} min={1} max={15} onChange={(v) => sat("lifetime_years", v)} />
          <Select label={t.config.launcher} value={s.launcher} options={items(catalog.launchers)} onChange={(v) => sat("launcher", v)} />
        </Group>

        <Group title={t.config.fleet} summary={t.config.nodes(nodes)} open={open === "fleet"} onToggle={() => toggle("fleet")}>
          <TerminalBudget sc={sc} />
          {nodes > 1 && s.isl_count > 0 && <p className="fleet-key">
            {tr("Pulses indicate link speed, only within range and above the horizon.", "Les impulsions indiquent le débit des liaisons à portée et au-dessus de l’horizon.")}
          </p>}
          <Select
            label={t.config.layout}
            value={sc.fleet.layout}
            options={[
              { id: "walker", name: t.config.walker },
              { id: "cluster", name: t.config.cluster },
            ]}
            onChange={(v) => set({ fleet: { ...sc.fleet, layout: v as "walker" | "cluster" } })}
          />
          {sc.fleet.layout === "walker" ? (
            <>
              <Slider label={t.config.planes} value={sc.fleet.planes} min={1} max={40} onChange={(v) => set({ fleet: { ...sc.fleet, planes: Math.max(1, Math.round(v)) } })} />
              <Slider label={t.config.perPlane} value={sc.fleet.per_plane} min={1} max={100} onChange={(v) => set({ fleet: { ...sc.fleet, per_plane: Math.max(1, Math.round(v)) } })} />
              <Slider label={t.config.phasing} value={sc.fleet.phasing} min={0} max={Math.max(1, sc.fleet.planes - 1)} onChange={(v) => set({ fleet: { ...sc.fleet, phasing: Math.round(v) } })} />
            </>
          ) : (
            <>
              <Slider label={t.config.nodesLabel} value={sc.fleet.per_plane} min={1} max={200} onChange={(v) => set({ fleet: { ...sc.fleet, planes: 1, per_plane: Math.max(1, Math.round(v)) } })} />
              <Slider label={t.config.spacing} unit="km" value={sc.fleet.cluster_spacing_km} min={0.1} max={500} step={0.1} onChange={(v) => set({ fleet: { ...sc.fleet, cluster_spacing_km: v } })} />
            </>
          )}
        </Group>

        <Group title={t.config.work} summary={short(itemName(workload)).split(",")[0]} open={open === "work"} onToggle={() => toggle("work")}>
          <Select
            label={t.config.sync}
            value={sc.strategy}
            options={[
              { id: "diloco", name: t.config.diloco },
              { id: "sparseloco", name: t.config.sparseloco },
              { id: "pipeline", name: t.config.pipeline },
              { id: "sync", name: t.config.syncDp },
            ]}
            onChange={(v) => set({ strategy: v as Strategy })}
          />
          <Slider label={t.config.budget} unit={t.config.budgetUnit} value={sc.budget_usd / 1e9} min={1} max={1000} onChange={(v) => set({ budget_usd: v * 1e9 })} />
          <Slider label={t.config.deploy} unit={t.config.yr} value={sc.deploy_years} min={1} max={15} onChange={(v) => set({ deploy_years: v })} />
        </Group>
      </div>

      <p className="panel-foot">
        {t.config.foot1}
        <code>data/catalog.json</code>
        {t.config.foot2}
      </p>
    </div>
  );
}

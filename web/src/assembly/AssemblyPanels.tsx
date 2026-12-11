// Assembly mode of the Station builder: the left panel (presets, modules, settings) and the
// right panel (verdict, checks, where the mass goes). The 3D stage is Station3D.
import { catalog, presets } from "../engine/catalog";
import { fmt, mass, power, ratioColor, usd } from "../format";
import { t } from "../i18n";
import { itemName, items, presetName } from "../i18n/domain";
import { useState } from "react";
import { Group, Select, Slider } from "../components/ConfigPanel";
import { buildStation, DEFAULT_RECIPE, recipeSummary, type Recipe } from "./recipe";
import { isFr, tr } from "../i18n/tr";
import Seg from "../ui/Seg";
import type { Assembly, AssemblyResult, ModuleKind, ModuleResult, StationModule } from "./model";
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


/** A labelled segmented control in the satellite panel's field style. */
function SegField<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="field">
      <label className="field-label">{label}</label>
      <Seg value={value} options={options} onChange={onChange} />
    </div>
  );
}

export function AssemblyConfig({ a, r, onChange, hover, onHover, top }: {
  a: Assembly; r: AssemblyResult; onChange: (a: Assembly) => void;
  hover: string | null; onHover: (uid: string | null) => void; top?: React.ReactNode;
}) {
  const [open, setOpen] = useState<string | null>("size");
  const toggle = (k: string) => setOpen((o) => (o === k ? null : k));
  const recipe: Recipe = a.recipe ?? { ...DEFAULT_RECIPE, ...lastRecipe(a) };
  const { modules: _m, recipe: _r, ...base } = a;
  // With a recipe, every change rebuilds and resizes the station; edited by hand, only the field changes.
  const setRecipe = (p: Partial<Recipe>) => onChange(buildStation(base, { ...recipe, ...p }, catalog));
  const set = (p: Partial<Assembly>) => onChange(a.recipe ? buildStation({ ...base, ...p }, a.recipe, catalog) : { ...a, ...p });
  const setMods = (mods: StationModule[]) => onChange({ ...a, modules: mods, recipe: undefined });
  const resById = new Map(r.modules.map((m) => [m.uid, m]));
  const gpu = catalog.gpus.find((g) => g.id === a.gpu)!;
  const n = recipeSummary(r);
  const cells = recipe.layout === "cells";
  const cellPresets = presets.filter((p) => p.node.type !== "station" || p.node.cells <= 1);
  const racks = Math.ceil(recipe.gpus / gpu.gpus_per_rack);
  const truss = catalog.assembly.trusses.find((t) => t.id === a.truss)!;
  const L = (x: [string, string]) => (isFr() ? x[1] : x[0]);
  return (
    <div className="config as-panel">
      {top ? <div className="panel-section">{top}</div> : null}
      <div className="eyebrow pad">{tr("Station", "Station")}</div>
      <div className="groups">
        <Group
          title={tr("Size", "Taille")}
          summary={a.recipe ? (cells ? tr(`${recipe.count} cells`, `${recipe.count} cellules`) : `${recipe.count} × ${fmt(recipe.gpus, 0)} GPU`) : tr("edited by hand", "modifiée à la main")}
          open={open === "size"}
          onToggle={() => toggle("size")}
        >
          <SegField label={tr("Layout", "Disposition")} value={recipe.layout} onChange={(v) => setRecipe({ layout: v, count: v === "cells" ? 46 : recipe.layout === "cells" ? 4 : recipe.count })}
            options={[{ id: "interleaved", label: tr("Interleaved", "Alternée") }, { id: "grouped", label: tr("Grouped", "Groupée") }, { id: "cells", label: tr("Cells", "Cellules") }]} />
          {cells ? (
            <>
              <Slider label={tr("Cells", "Cellules")} value={recipe.count} min={2} max={80} onChange={(v) => setRecipe({ count: Math.max(1, Math.round(v)) })} />
              <Select label={tr("Each cell is", "Chaque cellule est")} value={recipe.cell} options={cellPresets.map((p) => ({ id: p.id!, name: presetName(p) }))} onChange={(v) => setRecipe({ cell: v })} />
            </>
          ) : (
            <>
              <Slider label={tr("Compute modules", "Modules de calcul")} value={recipe.count} min={1} max={16} onChange={(v) => setRecipe({ count: Math.max(1, Math.round(v)) })} />
              <Slider label={tr("GPUs per module", "GPU par module")} value={recipe.gpus} min={72} max={2016} step={8} onChange={(v) => setRecipe({ gpus: Math.max(1, Math.round(v)) })}
                hint={tr(`${racks} NVL72 rack${racks > 1 ? "s" : ""} · ${power(r.modules.find((m) => m.kind === "compute")?.compute_kw ?? 0)} per module`, `${racks} baie${racks > 1 ? "s" : ""} NVL72 · ${power(r.modules.find((m) => m.kind === "compute")?.compute_kw ?? 0)} par module`)} />
              <div className="field-hint">
                {a.recipe
                  ? tr(`Sized automatically: ${n.power} power and ${n.radiator} radiator segments, wings split until they are stiff enough, gyroscopes for the attitude.`, `Dimensionné tout seul : ${n.power} segments d'énergie et ${n.radiator} de radiateurs, ailes divisées jusqu'à être assez rigides, gyroscopes pour l'attitude.`)
                  : tr("Edited module by module. Moving a slider rebuilds the station.", "Modifiée module par module. Bouger un curseur reconstruit la station.")}
              </div>
            </>
          )}
        </Group>

        <Group title={tr("Parts", "Pièces")} summary={short(itemName(gpu))} open={open === "parts"} onToggle={() => toggle("parts")}>
          <Select label={tr("Accelerator", "Accélérateur")} value={a.gpu} options={items(catalog.gpus)} onChange={(v) => set({ gpu: v })} />
          <Select label={tr("Solar cells", "Cellules solaires")} value={a.solar} options={items(catalog.solar)} onChange={(v) => set({ solar: v })} />
          <Select label={tr("Radiators", "Radiateurs")} value={a.radiator} options={items(catalog.radiators)} onChange={(v) => set({ radiator: v })} />
          <Slider label={tr("Radiator temperature", "Température des radiateurs")} unit="K" value={a.radiator_temp_k} min={280} max={370} onChange={(v) => set({ radiator_temp_k: v })} />
          <Select label={tr("Laser terminal", "Terminal laser")} value={a.isl} options={items(catalog.isl_terminals)} onChange={(v) => set({ isl: v })} />
        </Group>

        <Group title={tr("Structure", "Structure")} summary={`${fmt(r.length_m, 0)} m · ${fmt(truss.width_m, 1)} m`} open={open === "structure"} onToggle={() => toggle("structure")}>
          <Select label={tr("Truss", "Poutre")} value={a.truss} options={items(catalog.assembly.trusses)} onChange={(v) => set({ truss: v })} />
          <SegField label={tr("Modules arrive by", "Arrivée des modules")} value={a.joining ?? "dock"} onChange={(v) => set({ joining: v })}
            options={[{ id: "berth", label: tr("Robotic arm", "Bras robotique") }, { id: "dock", label: tr("Docking", "Amarrage") }]} />
          <Select label={tr("Launcher", "Lanceur")} value={a.launcher} options={items(catalog.launchers)} onChange={(v) => set({ launcher: v })} />
        </Group>

        <Group title={tr("Orbit", "Orbite")} summary={`${fmt(a.altitude_km, 0)} km`} open={open === "orbit"} onToggle={() => toggle("orbit")}>
          <Slider label={tr("Altitude", "Altitude")} unit="km" value={a.altitude_km} min={350} max={900} step={5} onChange={(v) => set({ altitude_km: v })} />
          <SegField label={tr("Attitude", "Attitude")} value={a.attitude ?? "tea"} onChange={(v) => set({ attitude: v })}
            options={[{ id: "gravity_gradient", label: tr("Truss to Earth", "Poutre vers la Terre") }, { id: "tea", label: tr("Inertial", "Inertielle") }]} />
        </Group>

        <Group title={tr("Modules one by one", "Modules un par un")} summary={`${a.modules.length}`} open={open === "modules"} onToggle={() => toggle("modules")}>
          <div className="field-hint">{tr("Left to right along the truss. Editing here detaches the station from the sliders.", "De gauche à droite le long de la poutre. Modifier ici détache la station des curseurs.")}</div>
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
                <i className="as-dot" style={{ background: KIND_COLOR[k] }} />+ {L(KIND_NAME[k])}
              </button>
            ))}
          </div>
        </Group>
      </div>
    </div>
  );
}

const short = (name: string) => name.replace(/\s*\(.*\)\s*/g, " ").trim();

/** Best guess at the recipe behind modules edited by hand (so the sliders start near them). */
function lastRecipe(a: Assembly): Partial<Recipe> {
  const comp = a.modules.filter((m) => m.kind === "compute");
  const cells = a.modules.filter((m) => m.kind === "cell");
  if (cells.length && !comp.length) return { layout: "cells", count: cells.length, cell: cells[0].cell ?? "ref_100kw" };
  return comp.length ? { count: comp.length, gpus: comp[0].gpus ?? 400 } : {};
}

type RTab = "limits" | "mass";

/** Right panel, laid out like the satellite's: verdict, four figures, then limits or mass. */
export function AssemblyResults({ r, hover, onHover }: { r: AssemblyResult; hover?: string | null; onHover?: (uid: string | null) => void }) {
  const [tab, setTab] = useState<RTab>("limits");
  const sorted = [...r.checks].sort((p, q) => q.ratio - p.ratio);
  const fail = sorted.find((c) => c.ratio > 1);
  // Gyroscopes sized automatically sit at 100 % by design: the headline shows the next limit.
  const top = fail ?? sorted.find((c) => !(r.cmg_auto && (c.id === "attitude" || c.id === "docking_momentum")));
  const status = fail ? "bad" : top && top.ratio > 0.9 ? "warn" : "ok";
  const verdict = fail ? t.results.notFeasible : status === "warn" ? t.results.near : t.results.feasible;
  const L = (x: [string, string]) => (isFr() ? x[1] : x[0]);
  const fig = fail ? t.results.timesLimit(fmt(fail.ratio, 1)) : top ? t.results.pctLimit(Math.round(top.ratio * 100)) : "";
  const kinds = (Object.keys(KIND_COLOR) as ModuleKind[]).filter((k) => r.modules.some((m) => m.kind === k));
  const rows: { id: string; name: string; kg: number; color: string; kind?: ModuleKind }[] = [
    ...kinds.map((k) => ({ id: k, kind: k, name: `${L(KIND_NAME[k])} × ${r.modules.filter((m) => m.kind === k).length}`, kg: r.modules.filter((m) => m.kind === k).reduce((x, m) => x + m.mass_kg - catalog.assembly.docking.mechanism_kg, 0), color: KIND_COLOR[k] })),
    { id: "truss", name: tr(`Truss (${fmt(r.truss.kg_per_m, 0)} kg/m)`, `Poutre (${fmt(r.truss.kg_per_m, 0)} kg/m)`), kg: r.mass.truss, color: "#8b93a7" },
    { id: "cables", name: tr(`Power cables (${fmt(catalog.assembly.power_bus.voltage_v, 0)} V DC)`, `Câbles (${fmt(catalog.assembly.power_bus.voltage_v, 0)} V continu)`), kg: r.mass.cables, color: "#c8752e" },
    { id: "pipes", name: tr("Cooling lines (ammonia)", "Tuyaux (ammoniac)"), kg: r.mass.pipes, color: "#4aa3c7" },
    { id: "docking", name: tr("Docking ports", "Ports d'amarrage"), kg: r.mass.docking, color: "#5d6577" },
  ];
  // Each module's mass includes its docking port, shown on its own row: count it once.
  const total = Math.max(1, r.mass.total);
  const hoverKind = hover ? r.modules.find((m) => m.uid === hover)?.kind : null;
  return (
    <div className="results">
      <div className={`verdict ${status}`}>
        <div className="verdict-label"><span className="dot" />{verdict}</div>
        <div className="verdict-h">{fail ? t.results.blockedBy : t.results.closest}{top ? L(top.label) : null}</div>
        {fig ? <div className="verdict-fig num">{fig}</div> : null}
        <p className="verdict-d">{top ? L(top.detail) : null}</p>
      </div>

      <div className="stats">
        <div className="stat"><div className="stat-v num">{power(r.power.compute_kw)}</div><div className="stat-l">{tr(`of compute · ${fmt(r.gpus, 0)} GPUs`, `de calcul · ${fmt(r.gpus, 0)} GPU`)}</div></div>
        <div className="stat"><div className="stat-v num">{mass(r.mass.total)}</div><div className="stat-l">{tr(`in orbit · ${fmt(r.launch.launches, 0)} launches`, `en orbite · ${fmt(r.launch.launches, 0)} lancements`)}</div></div>
        <div className="stat"><div className="stat-v num">{fmt(r.length_m, 0)} m</div><div className="stat-l">{tr(`of truss · ${fmt(r.mode_hz * 1000, 1)} mHz`, `de poutre · ${fmt(r.mode_hz * 1000, 1)} mHz`)}</div></div>
        <div className="stat"><div className="stat-v num">{usd(r.cost_usd)}</div><div className="stat-l">{tr("hardware + launch", "matériel + lancement")}</div></div>
      </div>

      <div className="tabs-wrap">
        <Seg<RTab> value={tab} onChange={setTab} options={[{ id: "limits", label: t.results.tabLimits }, { id: "mass", label: t.results.tabMass }]} />
      </div>

      {tab === "limits" ? (
        <div className="tab">
          <div className="tab-intro">{tr("Every check, tightest first. Hover one to read what it means.", "Toutes les vérifications, la plus serrée d'abord. Survolez-en une pour lire ce qu'elle veut dire.")}</div>
          {sorted.map((c) => {
            const digits = Math.abs(c.limit) < 0.1 ? 4 : Math.abs(c.limit) < 10 ? 2 : 0;
            const u = c.unit === "hits/yr" ? tr("hits/yr", "impacts/an") : c.unit;
            return (
              <div key={c.id} className="limit" title={L(c.detail)}>
                <div className="limit-top">
                  <span className="limit-name">{L(c.label)}</span>
                  <span className="limit-val num">{fmt(c.value, digits)} / {fmt(c.limit, digits)} {u}</span>
                </div>
                <div className="bar">
                  <div style={{ width: `${(Math.min(1.25, Number.isFinite(c.ratio) ? c.ratio : 1.25) / 1.25) * 100}%`, background: ratioColor(c.ratio) }} />
                  <span className="tick" style={{ left: `${(1 / 1.25) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="tab">
          <div className="tab-intro">{tr(`Where the ${mass(r.mass.total)} go. Hover a module kind to find it in 3D.`, `Où vont les ${mass(r.mass.total)}. Survolez un type de module pour le trouver en 3D.`)}</div>
          <div className="stack">
            {rows.map((x) => <div key={x.id} style={{ width: `${(x.kg / total) * 100}%`, background: x.color, opacity: hoverKind && x.kind !== hoverKind ? 0.25 : 1 }} />)}
          </div>
          <div className="legend">
            {rows.map((x) => (
              <div key={x.id} className={`legend-row ${hoverKind && x.kind === hoverKind ? "hl" : ""}`}
                onMouseEnter={() => x.kind && onHover?.(r.modules.find((m) => m.kind === x.kind)?.uid ?? null)} onMouseLeave={() => onHover?.(null)}>
                <span className="sw" style={{ background: x.color }} />
                <span className="legend-name">{x.name}</span>
                <span className="num">{mass(x.kg)}</span>
                <span className="num dim">{fmt((x.kg / total) * 100, 0)} %</span>
              </div>
            ))}
          </div>
          <p className="tab-note">
            {tr(`Lines lose ${power(r.power.cable_loss_kw)} in cables and ${power(r.power.pump_kw)} in pumps. Centre of mass ${fmt(r.com.offset_m, 1)} m from the core.`, `Les lignes perdent ${power(r.power.cable_loss_kw)} dans les câbles et ${power(r.power.pump_kw)} dans les pompes. Centre de masse à ${fmt(r.com.offset_m, 1)} m du cœur.`)}
          </p>
          <p className="tab-note">
            {tr(
              "Model edges: one straight truss, modules as point masses with their wings, cables at a fixed current density, single-phase ammonia lines, Rayleigh first mode, quasi-static loads. Assembly from the core outward.",
              "Limites du modèle : une poutre droite, modules en masses ponctuelles avec leurs ailes, câbles à densité de courant fixe, ammoniac monophasique, premier mode par Rayleigh, charges quasi statiques. Assemblage du cœur vers l'extérieur.",
            )}
          </p>
        </div>
      )}
    </div>
  );
}

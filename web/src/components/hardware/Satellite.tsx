// One satellite (or one cell of a station) assembled from real-size hardware.
// Frame: sun along +X, ground track along Z, Earth along -Y. The bus is an aluminium box with
// gold MLI on its far walls (-X, -Z, floor); the near walls are cut away to show the racks.
import { useMemo } from "react";
import { catalog } from "../../engine/catalog";
import type { SatelliteResult } from "../../engine/satellite";
import type { SatelliteDesign } from "../../engine/types";
import { fmt, mass } from "../../format";
import { t } from "../../i18n";
import { itemName } from "../../i18n/domain";
import { BATTERY_ORU, DISH, RACK, boxesFor, packWall, rackHeight, tankSet, type WallItem } from "./dims";
import { Avionics, BatteryOru, Box, Copv, Dish, Gyro, HallThruster, Hov, LaserTerminal, Pipe, PowerBox, PumpPackage, RackField, RadiatorWing, Rack, Rod, RodField, Sada, SolarWing } from "./parts";

type V3 = [number, number, number];

export interface SatLayout { hx: number; hy: number; hz: number; radius: number }

/** Bus size around the racks (metres, half-extents) and the radius of the whole satellite. */
export function satLayout(s: SatelliteResult, d: SatelliteDesign): SatLayout & { cols: number; rows: number; perRack: number; maxH: number; stack: number } {
  const gpu = catalog.gpus.find((g) => g.id === d.gpu)!;
  const perRack = gpu.gpus_per_rack;
  const racks = Math.max(1, Math.ceil(s.perf.gpus / perRack));
  const cols = Math.ceil(Math.sqrt(racks));
  const rows = Math.ceil(racks / cols);
  const maxH = rackHeight(Math.min(s.perf.gpus, perRack), perRack);
  const hx = (cols * (RACK.w + 0.12) + 1.0) / 2;
  const hz = (rows * (RACK.d + 0.75) + 0.8) / 2;
  const hy = (maxH + 0.9) / 2;
  const g = s.geometry;
  const pairs = Math.ceil(g.rad_panels / 2);
  const stack = pairs * (g.wing_width_m + 1.2);
  const radius = Math.max(hz + 0.5 + g.wing_length_m, hy + 0.6 + g.rad_length_m, stack / 2, hx + 2);
  return { hx, hy, hz, radius, cols, rows, perRack, maxH, stack };
}

export type SatelliteSection = "bus" | "compute" | "coolant" | "wings" | "harness" | "radiators" | "wall" | "propulsion" | "links";

export function SatelliteHardware({ s, design, section }: { section?: SatelliteSection; s: SatelliteResult; design: SatelliteDesign }) {
  const L = useMemo(() => satLayout(s, design), [s, design]);
  const { hx, hy, hz, cols, rows, perRack } = L;
  const g = s.geometry;
  const gpus = s.perf.gpus;
  const racks = Math.max(1, Math.ceil(gpus / perRack));
  const floor = -hy + 0.08;

  // ---- racks, front row (largest z) first so rack 1 is the one with its tray pulled out
  const pitchX = RACK.w + 0.12, pitchZ = RACK.d + 0.75;
  const rackPos: V3[] = [];
  for (let i = 0; i < racks; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    rackPos.push([(c - (cols - 1) / 2) * pitchX, floor, ((rows - 1) / 2 - r) * pitchZ - 0.25]);
  }
  const rackGpus = (i: number) => (i < racks - 1 ? perRack : gpus - perRack * (racks - 1));
  const shieldKg = s.mass_kg.shielding;
  const rackExtra = (i: number) => `${t.views.rack(i + 1, racks)} · ${rackGpus(i)} GPU${shieldKg > 0 ? ` · ${mass(shieldKg / racks)} Al` : ""}`;

  // ---- bus frame
  const corners: V3[] = [];
  for (const x of [-hx, hx]) for (const y of [-hy, hy]) for (const z of [-hz, hz]) corners.push([x, y, z]);
  const edges: [number, number][] = [];
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
    if ([0, 1, 2].filter((a) => corners[i][a] !== corners[j][a]).length === 1) edges.push([i, j]);
  }
  const busDims = `${fmt(hx * 2, 1)} × ${fmt(hy * 2, 1)} × ${fmt(hz * 2, 1)}`;

  // ---- solar wings along ±Z, stacked along Y
  const wings = g.rad_panels;
  const pairs = Math.ceil(wings / 2);
  const wingY = (idx: number) => (idx - (pairs - 1) / 2) * (g.wing_width_m + 1.2);
  const stackTop = wingY(pairs - 1);

  // ---- radiators along ±Y, side by side along X
  const radX = (idx: number) => (idx - (pairs - 1) / 2) * (g.rad_width_m + 0.6);
  const radSpan = Math.max(0, radX(pairs - 1) - radX(0));

  // ---- equipment on the -X wall (shaded side)
  const bat = boxesFor(s.volume_l.battery, [BATTERY_ORU.w, BATTERY_ORU.h], BATTERY_ORU.d);
  const pm = boxesFor(s.volume_l.pmad, [0.6, 0.5], 0.45);
  const adcsKind = s.parts.adcs === "cmg_large" ? "cmg" : s.parts.adcs === "rw_hr16" ? "wheel" : "small";
  const adcsN = Math.min(s.adcs.units, 12);
  const avio = boxesFor(s.volume_l.avionics, [0.5, 0.4], 0.5);
  type Item = WallItem & { kind: "bat" | "pmad" | "adcs" | "avio"; i: number };
  const items: Item[] = [
    ...Array.from({ length: Math.min(bat.n, 24) }, (_, i) => ({ kind: "bat" as const, i, w: BATTERY_ORU.w, h: BATTERY_ORU.h, d: bat.depth })),
    ...Array.from({ length: Math.min(pm.n, 24) }, (_, i) => ({ kind: "pmad" as const, i, w: 0.6, h: 0.5, d: pm.depth })),
    ...Array.from({ length: adcsN }, (_, i) => (adcsKind === "cmg" ? { kind: "adcs" as const, i, w: 1.3, h: 1.3, d: 1.4 } : { kind: "adcs" as const, i, w: 0.5, h: 0.5, d: 0.2 })),
    ...Array.from({ length: Math.min(avio.n, 4) }, (_, i) => ({ kind: "avio" as const, i, w: 0.5, h: 0.4, d: avio.depth })),
  ];
  const placed = packWall(items, hz * 2 - 0.3, hy * 2 - 0.3);
  const firstPmad = items.findIndex((x) => x.kind === "pmad");
  const pmadAt: V3 = firstPmad >= 0 ? [-hx - placed[firstPmad].out, placed[firstPmad].v, placed[firstPmad].u] : [-hx, 0, 0];

  // ---- propulsion: argon tanks under the floor, thrusters on the -Z face firing -Z
  const tanks = tankSet(s.volume_l.propellant);
  const tankN = Math.min(tanks.n, 16);
  const thrN = Math.min(design.thruster_count, 16);
  const thrPos = Array.from({ length: thrN }, (_, i) => {
    const top = i % 2 === 0 ? -1 : 1;
    const k = Math.floor(i / 2), per = Math.ceil(thrN / 2);
    return [((k + 0.5) / per - 0.5) * (hx * 2 - 0.6), top * (hy - 0.3), -hz] as V3;
  });

  // ---- links
  const islTerm = catalog.isl_terminals.find((x) => x.id === design.isl)!;
  const islN = Math.min(design.isl_count, 24);
  const islDims = (islTerm.dims_m ?? [0.31, 0.29, 0.47]) as [number, number, number];
  const islPos = Array.from({ length: islN }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    const k = Math.floor(i / 2), per = Math.ceil(islN / 2);
    return { p: [((k + 0.5) / per - 0.5) * (hx * 2 - 0.4), hy, side * (hz - 0.35)] as V3, side };
  });
  const optical = s.parts.downlink === "optical_ground";

  // ---- coolant: per row, supply and return headers over the racks, then trunks to the radiator roots
  const headerY = floor + L.maxH + 0.18;
  const rowZs = Array.from({ length: rows }, (_, r) => ((rows - 1) / 2 - r) * pitchZ - 0.25 - RACK.d / 2 + 0.06);
  const xL = -hx + 0.25;
  const xR = (cols - 1) / 2 * pitchX + RACK.w / 2 - 0.07;

  const { fieldRacks, fieldIdx } = useMemo(() => {
    const idx = rackPos.map((_, i) => i).filter((i) => i !== 0 && rackGpus(i) === perRack);
    return { fieldIdx: idx, fieldRacks: idx.map((i) => ({ p: rackPos[i] })) };
  }, [rackPos.length, perRack, gpus]); // eslint-disable-line react-hooks/exhaustive-deps
  const risers = useMemo(() => {
    const cold: [V3, V3][] = [], hot: [V3, V3][] = [];
    rowZs.forEach((z, row) => {
      for (let c = 0; c < cols && row*cols+c<racks; c++) {
        const x = (c - (cols - 1) / 2) * pitchX;
        cold.push([[x - RACK.w / 2 + 0.07, floor + rackHeight(rackGpus(row*cols+c),perRack) - 0.08, z - 0.02], [x - RACK.w / 2 + 0.07, headerY, z - 0.12]]);
        hot.push([[x + RACK.w / 2 - 0.07, floor + rackHeight(rackGpus(row*cols+c),perRack) - 0.08, z - 0.02], [x + RACK.w / 2 - 0.07, headerY + 0.12, z - 0.2]]);
      }
    });
    return { cold, hot };
  }, [rows, cols, floor, L.maxH, headerY, gpus, perRack, racks]); // eslint-disable-line react-hooks/exhaustive-deps

  const extraWing = (k: number) => t.views.wing(k + 1, wings, `${fmt(g.wing_length_m, 1)} × ${fmt(g.wing_width_m, 1)}`, fmt(g.wing_mode_hz, 3));
  const extraRad = (k: number) => t.views.panel(k + 1, wings, `${fmt(g.rad_length_m, 1)} × ${fmt(g.rad_width_m, 1)}`, fmt(s.thermal.junction_k - catalog.thermal_loop.chip_to_radiator_dt_k, 0));

  return (
    <group>
      {(!section || section === "bus") && <>
      {/* ---------- bus ---------- */}
      <Hov k="structure" extra={t.views.bus(busDims)}>
        {corners.map((corner,i) => <Box key={`node${i}`} k="structure" look="anodised" size={[0.17,0.17,0.17]} position={corner}/>)}
        {[-1,1].map(side => <group key={side}>
          <Rod k="structure" look="carbon" a={[side*hx,-hy,-hz]} b={[side*hx,hy,hz]} r={0.032}/>
          <Rod k="structure" look="aluminium" a={[-hx,hy,side*(hz-0.35)]} b={[hx,hy,side*(hz-0.35)]} r={0.048}/>
          <Box k="structure" look="aluminium" size={[hx*2,0.1,0.14]} position={[0,-hy-0.032,side*Math.max(tanks.d/2+0.3,hz*0.55)]}/>
        </group>)}
        {edges.map(([i, j], n) => <Rod key={n} k="structure" look="aluminium" a={corners[i]} b={corners[j]} r={0.06} />)}
        <Box k="structure" look="mli" size={[0.04, hy * 2, hz * 2]} position={[-hx, 0, 0]} repeat={[hz * 2, hy * 2]} />
        <Box k="structure" look="mli" size={[hx * 2, hy * 2, 0.04]} position={[0, 0, -hz]} repeat={[hx * 2, hy * 2]} />
        <Box k="structure" look="mli" size={[hx * 2, 0.04, hz * 2]} position={[0, -hy, 0]} repeat={[hx * 2, hz * 2]} />
        {/* top deck: an open grid of beams carrying the terminals and radiator roots */}
        {[-0.5, 0, 0.5].map((f) => <Rod key={f} k="structure" look="aluminium" a={[-hx, hy, f * hz * 2 * 0.9]} b={[hx, hy, f * hz * 2 * 0.9]} r={0.04} />)}
      </Hov>

      </>}
      {(!section || section === "compute") && <>
      {/* ---------- compute ---------- */}
      {/* Rack 1 (tray pulled out) and a partly filled last rack are drawn one by one; every
          other rack is a full one, drawn instanced (a few draw calls for hundreds of racks). */}
      {rackPos.map((p, i) => (i === 0 || rackGpus(i) !== perRack ? (
        <group key={i} position={p}>
          <Rack gpus={rackGpus(i)} perRack={perRack} pull={i === 0} extra={rackExtra(i)} />
        </group>
      ) : null))}
      <RackField racks={fieldRacks} gpus={perRack} perRack={perRack} extra={(n) => rackExtra(fieldIdx[n])} />

      </>}
      {(!section || section === "coolant") && <>
      {/* ---------- coolant loop ---------- */}
      <Hov k="thermal_loop" extra={t.views.manifold}>
        {rowZs.map((z, r) => (
          <group key={r}>
            <Pipe k="thermal_loop" look="coldBlue" r={0.035} points={[[xR + 0.1, headerY, z - 0.12], [xL, headerY, z - 0.12], [xL, hy - 0.15, z - 0.12], [xL, hy - 0.15, -0.15]]} />
            <Pipe k="thermal_loop" look="hotRed" r={0.035} points={[[xR + 0.1, headerY + 0.12, z - 0.2], [xL + 0.14, headerY + 0.12, z - 0.2], [xL + 0.14, hy - 0.28, z - 0.2], [xL + 0.14, hy - 0.28, 0.15]]} />
          </group>
        ))}
        {/* risers from every rack to its row's headers, instanced */}
        <RodField k="thermal_loop" look="coldBlue" r={0.02} extra={t.views.manifold} rods={risers.cold} />
        <RodField k="thermal_loop" look="hotRed" r={0.02} extra={t.views.manifold} rods={risers.hot} />
        {/* trunks to the radiators below the floor */}
        <Pipe k="thermal_loop" look="coldBlue" r={0.035} points={[[xL,hy+0.12,-0.15],[xL,-hy-0.12,-0.15]]} />
        <Pipe k="thermal_loop" look="hotRed" r={0.035} points={[[xL+0.14,hy+0.12,0.15],[xL+0.14,-hy-0.12,0.15]]} />
        {/* supply/return lines along the radiator root beams, top and bottom */}
        {[1, -1].map((sd) => (
          <group key={sd}>
            <Rod k="thermal_loop" look="hoseGrey" a={[Math.min(xL, radX(0)), sd * (hy + 0.12), -0.15]} b={[Math.max(-xL, radX(pairs - 1)), sd * (hy + 0.12), -0.15]} r={0.035} />
            <Rod k="thermal_loop" look="hoseGrey" a={[Math.min(xL, radX(0)), sd * (hy + 0.12), 0.15]} b={[Math.max(-xL, radX(pairs - 1)), sd * (hy + 0.12), 0.15]} r={0.035} />
          </group>
        ))}
      </Hov>
      {/* The pump outlets are offset relative to its cold plate. */}
      <Pipe k="thermal_loop" look="coldBlue" r={0.03} points={[[hx*0.45-0.75,hy+0.22,-hz*0.6],[hx*0.45-0.85,hy+0.22,-hz*0.6],[xL,hy+0.22,-0.15],[xL,hy+0.12,-0.15]]}/>
      <Pipe k="thermal_loop" look="hotRed" r={0.03} points={[[hx*0.45+0.75,hy+0.22,-hz*0.6-0.3],[hx*0.45+0.9,hy+0.22,-hz*0.6-0.3],[hx*0.45+0.9,hy+0.22,0.15],[-xL,hy+0.12,0.15]]}/>
      <group position={[hx * 0.45, hy + 0.06, -hz * 0.6]}>
        <PumpPackage extra={t.views.manifold} />
      </group>

      </>}
      {(!section || section === "wings") && <>
      {/* ---------- solar wings and their drives ---------- */}
      {Array.from({ length: wings }, (_, k) => {
        const side = k % 2 === 0 ? 1 : -1;
        const y = wingY(Math.floor(k / 2));
        const wallY = Math.max(-hy + 0.2, Math.min(hy - 0.2, y));
        return (
          <group key={k}>
            <Box k="structure" look="steel" size={[0.35,0.32,0.13]} position={[0,wallY,side*(hz+0.03)]}/>
            {[-1,1].map(sign => <Rod key={sign} k="structure" look="aluminium" a={[sign*hx,wallY,side*hz]} b={[0,wallY,side*(hz+0.16)]} r={0.051}/>)}
            <Rod k="solar" look="harnessOrange" a={[0.13,wallY,side*(hz-0.08)]} b={[0.13,y,side*(hz+0.14)]} r={0.024}/>
            {/* mast from the bus to the wing when the stack is taller than the bus */}
            {Math.abs(y - wallY) > 0.05 ? <Rod k="solar" look="aluminium" a={[0, wallY, side * (hz + 0.25)]} b={[0, y, side * (hz + 0.25)]} r={0.08} /> : null}
            <group position={[0, y, side * (hz + 0.25)]} rotation={side > 0 ? [0, 0, 0] : [Math.PI, 0, 0]}>
              <Sada />
              <group position={[0, 0, 0.24]}>
                <SolarWing length={g.wing_length_m} width={g.wing_width_m} extra={extraWing(k)} />
              </group>
            </group>
          </group>
        );
      })}
      {pairs > 1 && stackTop > hy ? [1, -1].map((side) => (
        <Rod key={side} k="solar" look="aluminium" a={[0, wingY(0), side * (hz + 0.25)]} b={[0, stackTop, side * (hz + 0.25)]} r={0.1} />
      )) : null}

      </>}
      {(!section || section === "harness") && <>
      {/* ---------- power harness: wing roots → PMAD → racks ---------- */}
      <Hov k="pmad" extra={t.views.harness}>
        {[1, -1].map((side) => (
          <Pipe key={side} k="pmad" look="harnessOrange" r={0.03} points={[[0, Math.max(-hy + 0.3, Math.min(hy - 0.3, wingY(0))), side * (hz - 0.08)], [-hx + 0.1, Math.max(-hy + 0.3, Math.min(hy - 0.3, wingY(0))), side * (hz - 0.08)], [-hx + 0.1, pmadAt[1], pmadAt[2]]]} />
        ))}
        {rowZs.map((z, r) => (
          <Pipe key={r} k="pmad" look="harness" r={0.03} points={[[-hx + 0.1, pmadAt[1], pmadAt[2]], [-hx + 0.1, floor + 0.05, z - 0.25], [xR, floor + 0.05, z - 0.25]]} />
        ))}
      </Hov>

      </>}
      {(!section || section === "radiators") && <>
      {/* ---------- radiators and their root beams ---------- */}
      {[1, -1].map((sd) => (
        <Rod key={sd} k="radiators" look="aluminium" a={[radX(0) - 0.3, sd * (hy + 0.05), 0]} b={[radX(0) + radSpan + 0.3, sd * (hy + 0.05), 0]} r={0.07} />
      ))}
      {Array.from({ length: wings }, (_, k) => {
        const side = k % 2 === 0 ? 1 : -1;
        return (
          <group key={k} position={[radX(Math.floor(k / 2)), side * (hy + 0.05), 0]} rotation={side > 0 ? [0, 0, 0] : [Math.PI, 0, 0]}>
            {[-1,1].map(sign => <Rod key={sign} k="thermal_loop" look={sign>0?"hotRed":"coldBlue"}
              a={[0,0.07,side*sign*0.15]} b={[0,0.22,side*sign*0.1]} r={0.03}/>)}
            <RadiatorWing length={g.rad_length_m} width={g.rad_width_m} extra={extraRad(k)} />
          </group>
        );
      })}

      </>}
      {(!section || section === "wall") && <>
      {/* ---------- equipment wall (-X) ---------- */}
      {items.map((it, n) => {
        const p = placed[n];
        const pos: V3 = [-hx - 0.02 - p.out, p.v, p.u];
        if (it.kind === "bat") {
          return (
            <group key={n} position={pos} rotation={[0, -Math.PI / 2, 0]}>
              <BatteryOru size={[it.w, it.h, it.d]} extra={`${fmt(s.battery.energy_kwh, 0)} kWh · ${bat.n} ORU`} />
            </group>
          );
        }
        if (it.kind === "pmad") {
          return (
            <group key={n} position={pos} rotation={[0, -Math.PI / 2, 0]}>
              <PowerBox size={[it.w, it.h, it.d]} extra={`${fmt(s.power.array_eol_kw, 0)} kW`} />
            </group>
          );
        }
        if (it.kind === "adcs") {
          return (
            <group key={n} position={[-hx - 0.02 - p.out + it.d / 2, p.v, p.u]} rotation={[0, 0, Math.PI / 2]}>
              <Gyro kind={adcsKind} extra={`${s.adcs.units} × ${itemName(catalog.adcs.find((a) => a.id === s.parts.adcs)!)}`} />
            </group>
          );
        }
        return (
          <group key={n} position={pos} rotation={[0, 0, Math.PI / 2]}>
            <Avionics size={[it.h, it.d, it.w]} extra={itemName(catalog.avionics.find((a) => a.id === s.parts.avionics)!)} />
          </group>
        );
      })}

      </>}
      {(!section || section === "propulsion") && <>
      {/* ---------- propulsion ---------- */}
      {Array.from({ length: tankN }, (_, i) => {
        const side = i % 2 === 0 ? 1 : -1;
        const k = Math.floor(i / 2), per = Math.ceil(tankN / 2);
        const x = per > 1 ? ((k + 0.5) / per - 0.5) * Math.max(hx * 2 - 0.4, per * (tanks.l + 0.1)) : 0;
        return (
          <group key={i} position={[x, -hy - tanks.d / 2 - 0.08, side * Math.max(tanks.d / 2 + 0.3, hz * 0.55)]}>
            <Rod k="structure" look="steel" a={[-x,tanks.d/2+0.08,0]} b={[0,tanks.d/2+0.08,0]} r={0.048}/>
            <Copv d={tanks.d} l={tanks.l} extra={`${tanks.n} × ${fmt(tanks.d, 2)} × ${fmt(tanks.l, 2)} m · ${mass(s.mass_kg.propellant)} ${t.views.argon}`} />
          </group>
        );
      })}
      {thrPos.map((p, i) => (
        <group key={i} position={p}>
          <Box k="structure" look="anodised" size={[0.36,0.36,0.16]} position={[0,0,-0.075]}/>
          <group position={[0,0,-0.34]} rotation={[-Math.PI/2,0,Math.sign(p[0])* -0.16]}>
            <HallThruster extra={t.views.hall(thrN)} />
          </group>
        </group>
      ))}

      </>}
      {(!section || section === "links") && <>
      {/* ---------- links ---------- */}
      {islPos.map(({ p, side }, i) => (
        <group key={i} position={p} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
          <Box k="structure" look="aluminium" size={[islDims[0]+0.05,0.04,islDims[1]+0.05]}/>
          <group name="isl-aperture" position={[0, islDims[2] * 0.72, Math.min(islDims[0], islDims[1]) * 0.88]} />
          <LaserTerminal dims={islDims} extra={t.views.islTotal(islN, itemName(islTerm), fmt(s.perf.isl_gbps, 0))} />
        </group>
      ))}
      <group position={[hx + 0.35, -hy + 0.1, hz - 0.6]}>
        <Box k="structure" look="aluminium" size={[0.47,0.08,0.23]} position={[-0.17,0.05,0]}/>
        <Rod k="structure" look="steel" a={[-0.35,-0.1,0.6]} b={[0,0.05,0]} r={0.04}/>
        {optical ? (
          <group rotation={[Math.PI, 0, 0]}>
            <LaserTerminal dims={[0.35, 0.35, 0.5]} extra={itemName(catalog.downlinks.find((x) => x.id === s.parts.downlink)!)} />
          </group>
        ) : (
          <Dish d={DISH.d} extra={itemName(catalog.downlinks.find((x) => x.id === s.parts.downlink)!)} />
        )}
      </group>
      </>}
    </group>
  );
}

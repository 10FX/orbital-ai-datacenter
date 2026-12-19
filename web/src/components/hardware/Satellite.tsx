// One satellite (or one cell of a station) assembled from real-size hardware.
// +X faces the Sun, -Y faces Earth. Opening the service covers exposes the racks.
import { BLANKET_START, RADIATOR_START, SOLAR_ROOT, engineRails, tankCradle, terminalRails } from "./mounting";
import { useMemo } from "react";
import { catalog } from "../../engine/catalog";
import type { SatelliteResult } from "../../engine/satellite";
import type { SatelliteDesign } from "../../engine/types";
import { fmt, mass } from "../../format";
import { t } from "../../i18n";
import { itemName } from "../../i18n/domain";
import { BATTERY_ORU, DISH, RACK, boxesFor, packWall, rackHeight, tankSet, type WallItem } from "./dims";
import { Avionics, BatteryOru, Box, Copv, Cyl, Dish, Gyro, HallThruster, Hov, LaserTerminal, Pipe, PowerBox, PumpPackage, RackField, RadiatorWing, Rack, Rod, RodField, Sada, SolarWing } from "./parts";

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
  const hy = Math.max(0.98, (maxH + 0.9) / 2);
  const g = s.geometry;
  const pairs = Math.ceil(g.rad_panels / 2);
  const stack = pairs * (g.wing_width_m + 1.2);
  const radius = Math.max(hz + BLANKET_START + g.wing_length_m, hy + RADIATOR_START + g.rad_length_m, stack / 2, pairs * (g.rad_width_m + 0.6) / 2, hx + 2);
  return { hx, hy, hz, radius, cols, rows, perRack, maxH, stack };
}

export type SatelliteSection = "bus" | "compute" | "coolant" | "wings" | "harness" | "radiators" | "wall" | "propulsion" | "links";

export function SatelliteHardware({ s, design, section, cutaway = false, reversed = false }: { cutaway?: boolean; reversed?: boolean; section?: SatelliteSection; s: SatelliteResult; design: SatelliteDesign }) {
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
  const mastHalf = Math.max(hy, wingY(pairs - 1));

  // ---- radiators along ±Y, side by side along X
  const radX = (idx: number) => (idx - (pairs - 1) / 2) * (g.rad_width_m + 0.6);
  const radSpan = Math.max(0, radX(pairs - 1) - radX(0));

  // ---- equipment on the -X wall (shaded side)
  const bat = boxesFor(s.volume_l.battery, [BATTERY_ORU.w, BATTERY_ORU.h], BATTERY_ORU.d);
  const pm = boxesFor(s.volume_l.pmad, [0.6, 0.5], 0.45);
  const adcsKind = s.parts.adcs === "cmg_large" ? "cmg" : s.parts.adcs === "rw_hr16" ? "wheel" : "small";
  const adcsN = Math.min(s.adcs.units, 12);
  const avio = boxesFor(s.volume_l.avionics, [0.5, 0.4], 0.5);
  type Item = WallItem & { kind: "pump" | "bat" | "pmad" | "adcs" | "avio"; i: number };
  const items: Item[] = [
    { kind: "pump", i: 0, w: 0.8, h: 1.6, d: 0.67 },
    ...Array.from({ length: Math.min(pm.n, 24) }, (_, i) => ({ kind: "pmad" as const, i, w: 0.6, h: 0.5, d: pm.depth })),
    ...Array.from({ length: Math.min(bat.n, 24) }, (_, i) => ({ kind: "bat" as const, i, w: BATTERY_ORU.w, h: 0.64, d: bat.depth })),

    ...Array.from({ length: adcsN }, (_, i) => (adcsKind === "cmg" ? { kind: "adcs" as const, i, w: 1.3, h: 1.3, d: 1.46 } : { kind: "adcs" as const, i, w: 0.57, h: 0.57, d: 0.24 })),

  ];
  // Star-tracker baffles need a clear view outboard of the service shelves.
  for (let i=0; i<Math.min(avio.n,4); i++) items.push({kind:"avio",i,w:0.5,h:0.4,d:avio.depth});
  const placed = packWall(items, hz * 2 - 0.3, hy * 2 - 0.3, 0.16);
  // A shelf and two perimeter ties support each additional equipment layer.
  const layerAt = (i: number) => +(placed[i].out - items[i].d / 2).toFixed(5);
  const layers = [...new Set(items.map((_, i) => layerAt(i)))];
  const pump = placed[0];
  const firstPmad = Math.max(0, items.findIndex(it => it.kind === "pmad"));
  const pmad = placed[firstPmad];
  const feedX = -hx + 0.1;
  const trayY = -hy + 0.14;

  const tanks = tankSet(s.volume_l.propellant);
  const cradle = tankCradle(s.volume_l.propellant > 0 ? Math.min(tanks.n, 16) : 0, tanks.l, tanks.d, hx, hz);
  const thrN = Math.min(design.thruster_count, 16);
  const engines = engineRails(thrN, hx, hy);
  const railHalf = Math.max(hx, ...engines.map(e => Math.abs(e.x) + 0.22));

  // ---- links
  const islTerm = catalog.isl_terminals.find((x) => x.id === design.isl)!;
  const islN = Math.min(Math.round(design.isl_count), 24);
  const islDims = (islTerm.dims_m ?? [0.31, 0.29, 0.47]) as [number, number, number];
  const islPos = terminalRails(islN, islDims[0], hz);
  const roofHalf = Math.max(hx, ...islPos.map(p => Math.abs(p.x) + islDims[0] / 2 + 0.05));
  const groundN = Math.max(0, Math.min(24, design.downlink_count ?? 1));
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
          {side<0 && <Rod k="structure" look="carbon" a={[side*hx,-hy,-hz]} b={[side*hx,hy,hz]} r={0.032}/>}
          <Rod k="structure" look="aluminium" a={[-roofHalf,hy,side*(hz-0.35)]} b={[roofHalf,hy,side*(hz-0.35)]} r={0.048}/>

          {roofHalf > hx && [-1,1].map(end => <Rod key={end} k="structure" look="carbon" r={0.04}
            a={[end*hx,0,side*hz]} b={[end*roofHalf,hy,side*(hz-0.35)]}/>)}
        </group>)}
        {edges.map(([i, j], n) => <Rod key={n} k="structure" look="aluminium" a={corners[i]} b={corners[j]} r={0.06} />)}
        <Box k="structure" look="mli" size={[0.04, hy * 2, hz * 2]} position={[-hx, 0, 0]} repeat={[hz * 2, hy * 2]} />
        <Box k="structure" look="mli" size={[hx * 2, hy * 2, 0.04]} position={[0, 0, -hz]} repeat={[hx * 2, hy * 2]} />
        <Box k="structure" look="mli" size={[hx * 2, 0.04, hz * 2]} position={[0, -hy, 0]} repeat={[hx * 2, hz * 2]} />
        {!cutaway && <>
          <Box k="structure" look="mliSilver" size={[0.04, 2*hy, 2*hz]} position={[hx,0,0]} repeat={[hz*2,hy*2]}/>
          <Box k="structure" look="mli" size={[2*hx,2*hy,0.04]} position={[0,0,hz]} repeat={[hx*2,hy*2]}/>
          <Box k="structure" look="shield" size={[2*hx,0.04,2*hz]} position={[0,hy,0]} repeat={[hx,hz]}/>
          {Array.from({ length: rows }, (_, i) => (
            <group key={i} position={[hx+0.045,0,((i+0.5)/rows-0.5)*2*hz]}>
              <Box k="structure" look="anodised" size={[0.035,hy*1.52,1.08]}/>
              <Box k="structure" look="shield" repeat={[1,hy]} size={[0.038,hy*1.4,0.98]}/>
              {[-1,1].map(edge => <group key={"catch"+edge}>
                <Box k="structure" look="aluminium" size={[0.045,hy*1.3,0.028]} position={[0,0,edge*0.40]}/>
                {[-1,1].map(sign => <Box key={sign} k="structure" look="steel" size={[0.062,0.14,0.07]} position={[0.012,sign*hy*0.43,edge*0.53]}/>)}
              </group>)}
              <Box k="structure" look="anodised" size={[0.034,0.175,0.29]} position={[0.02,hy*0.28,-0.17]}/>
              {[0,1,2].map(j=><Box key={j} k="structure" look="aluminium" size={[0.01,0.014,0.21-j*0.035]} position={[0.04,hy*0.28+(j-1)*0.038,-0.17]}/>) }
              {[-1,1].map(edge => <group key={edge}>
                <Box k="structure" look="steel" size={[0.05,0.08,0.23]} position={[0,edge*hy*0.58,0]}/>
                {[-1,0,1].map(j => <Cyl key={j} k="structure" look="steel" r={0.023} h={0.03} seg={6}
                  rotation={[0,0,Math.PI/2]} position={[0.022,j*hy*0.68,edge*0.47]}/>)}
              </group>)}
            </group>
          ))}
        </>}
        {/* top deck: an open grid of beams carrying the terminals and radiator roots */}
        {[-0.5, 0, 0.5].map((f) => <Rod key={f} k="structure" look="aluminium" a={[-hx, hy, f * hz * 2 * 0.9]} b={[hx, hy, f * hz * 2 * 0.9]} r={0.04} />)}
      </Hov>

      </>}
      {((!section && cutaway) || section === "compute") && <>
      {Array.from({length:cols}, (_, c) => [-1,1].map(side => (
        <Box key={c+"-"+side} k="structure" look="steel" size={[0.085,0.06,hz*2]}
          position={[(c-(cols-1)/2)*pitchX+side*(RACK.w/2-0.052),floor-0.03,0]}/>
      )))}
      {rackPos.map(([x,y,z],i) => <group key={"foot"+i} position={[x,y,z]}>
        {[-1,1].map(s => <Box key={s} k="structure" look="aluminium" size={[RACK.w+0.04,0.055,0.075]} position={[0,0.012,s*(RACK.d/2-0.04)]}/>)}
      </group>)}
      {/* ---------- compute ---------- */}
      {/* Rack 1 (tray pulled out) and a partly filled last rack are drawn one by one; every
          other rack is a full one, drawn instanced (a few draw calls for hundreds of racks). */}
      {rackPos.map((p, i) => (i === 0 || rackGpus(i) !== perRack ? (
        <group key={i} position={p}>
          <Rack gpus={rackGpus(i)} perRack={perRack} pull={i === 0 && (cutaway || !!section)} extra={rackExtra(i)} />
        </group>
      ) : null))}
      <RackField racks={fieldRacks} gpus={perRack} perRack={perRack} extra={(n) => rackExtra(fieldIdx[n])} />

      </>}
      {(!section || section === "coolant") && <>
      {/* ---------- coolant loop ---------- */}
      <Hov k="thermal_loop" extra={t.views.manifold}>
        {(cutaway || section) && rowZs.map((z, r) => (
          <group key={r}>
            <Pipe k="thermal_loop" look="coldBlue" r={0.035} points={[[xR + 0.1, headerY, z - 0.12], [xL, headerY, z - 0.12], [xL, hy - 0.15, z - 0.12], [xL, hy - 0.15, -0.15]]} />
            <Pipe k="thermal_loop" look="hotRed" r={0.035} points={[[xR + 0.1, headerY + 0.12, z - 0.2], [xL + 0.14, headerY + 0.12, z - 0.2], [xL + 0.14, hy - 0.28, z - 0.2], [xL + 0.14, hy - 0.28, 0.15]]} />
          </group>
        ))}
        {/* risers from every rack to its row's headers, instanced */}
        {(cutaway || section) && <>
        <RodField k="thermal_loop" look="coldBlue" r={0.02} extra={t.views.manifold} rods={risers.cold} />
        <RodField k="thermal_loop" look="hotRed" r={0.02} extra={t.views.manifold} rods={risers.hot} />
        </>}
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
      {/* The pump is on the first cold plate, directly against the service wall. */}
      <group position={[-hx-0.08,pump.v,pump.u]} rotation={[0,0,Math.PI/2]}>
        <PumpPackage extra={t.views.manifold} />
      </group>
      {[-1,1].map(side => {
        const x = side < 0 ? xL : xL+0.14;
        const y = pump.v + side*0.75;
        const z = pump.u + (side < 0 ? 0 : -0.3);
        return <Pipe key={side} k="thermal_loop" look={side<0?"coldBlue":"hotRed"} r={0.027} bend={0.055}
          points={[[-hx-0.24,y,z],[-hx-0.24,y+side*0.11,z],[x,y+side*0.11,z],[x,y+side*0.11,side*0.15]]}/>;
      })}

      </>}
      {(!section || section === "wings") && <>
      {/* The entire stack shares one braced mast per end face. */}
      {[1,-1].map(side => <group key={side} position={[0,0,side*(hz+0.12)]}>
        {[-1,1].map(sign => <group key={sign}>
          <Box k="structure" look="aluminium" size={[0.074,2*mastHalf+0.16,0.09]} position={[sign*0.23,0,0]}/>

          {[-1,1].map(end => <Rod key={end} k="structure" look="carbon" r={0.04}
            a={[end*hx,sign*hy,-side*0.12]} b={[end*0.23,sign*mastHalf,0]}/>)}
        </group>)}
        {Array.from({ length: Math.ceil(mastHalf*2/1.5) }, (_, i) => {
          const step = mastHalf*2/Math.ceil(mastHalf*2/1.5);
          const x = i%2 ? 0.23 : -0.23;
          return <Rod key={"web"+i} k="structure" look="aluminium" r={0.025}
            a={[x,i*step-mastHalf,0]} b={[-x,(i+1)*step-mastHalf,0]}/>;
        })}
      </group>)}
      {Array.from({ length: wings }, (_, k) => {
        const side = k % 2 === 0 ? 1 : -1;
        const y = wingY(Math.floor(k / 2));
        return (
          <group key={k}>
            <Box k="structure" look="steel" size={[0.55,0.34,0.12]} position={[0,y,side*(hz+0.14)]}/>
            <group position={[0,y,side*(hz+SOLAR_ROOT)]} rotation={side > 0 ? [0,0,0] : [Math.PI,0,0]}>
              <Sada />
              <group position={[0, 0, 0.24]} rotation={[0,0,reversed ? Math.PI : 0]}>
                <SolarWing length={g.wing_length_m} width={g.wing_width_m} extra={extraWing(k)} />
              </group>
            </group>
          </group>
        );
      })}
      </>}
      {(!section || section === "harness") && <>
      <Hov k="pmad" extra={t.views.harness}>
        {/* Paired feeder and return on the mast, then a protected wall tray. */}
        {[1,-1].map(side => <group key={side}>
          {[-1,1].map(sign => <group key={sign}>
            <Rod k="pmad" look={sign<0?"harnessOrange":"harness"} r={0.023}
              a={[sign*0.18,-mastHalf,side*(hz+0.19)]} b={[sign*0.18,mastHalf,side*(hz+0.19)]}/>
            <Pipe k="pmad" look={sign<0?"harnessOrange":"harness"} r={0.023} bend={0.055}
              points={[[sign*0.18,sign*0.08,side*(hz+0.19)],[sign*0.18,sign*0.08,side*(hz-0.09)],
                [feedX,sign*0.08,side*(hz-0.09)],[feedX,sign*0.08,pmad.u],[feedX,pmad.v,pmad.u]]}/>
          </group>)}
        </group>)}
        {Array.from({length:wings}, (_, k) => [-1,1].map(sign =>
          <Rod key={k+"-"+sign} k="pmad" look={sign<0?"harnessOrange":"harness"} r={0.023}
            a={[sign*0.18,wingY(Math.floor(k/2)),(k%2?-1:1)*(hz+0.19)]}
            b={[sign*0.15,wingY(Math.floor(k/2)),(k%2?-1:1)*(hz+0.29)]}/>))}
        <Rod k="pmad" look="harnessOrange" r={0.037} a={[feedX,pmad.v,pmad.u]} b={[-hx-0.03-layerAt(firstPmad),pmad.v,pmad.u]}/>
        <Rod k="pmad" look="harness" r={0.027} a={[-hx,pmad.v,pmad.u]} b={[-hx,hy-0.075,pmad.u]}/>
        <Rod k="pmad" look="harnessOrange" r={0.024} a={[-hx,hy-0.075,pmad.u]} b={[-hx-layers.at(-1)!,hy-0.075,pmad.u]}/>
        {layers.map(layer => <Rod key={layer} k="pmad" look="harness" r={0.024}
          a={[-hx-layer,hy-0.075,-hz+0.09]} b={[-hx-layer,hy-0.075,hz-0.09]}/>)}
        {placed.map(({v,u},i) => <Rod key={"lead"+i} k="pmad" look="harness" r={0.017}
          a={[-hx-layerAt(i),hy-0.075,u]} b={[-hx-0.025-layerAt(i),v,u]}/>)}
        {(cutaway || section) && <>
          <Rod k="pmad" look="harness" r={0.03} a={[feedX,trayY,-hz]} b={[feedX,trayY,hz]}/>
          <Rod k="pmad" look="harness" r={0.03} a={[feedX,trayY,pmad.u]} b={[feedX,pmad.v,pmad.u]}/>
          {rowZs.map((z,r) => <Rod key={r} k="pmad" look="harness" r={0.027} a={[feedX,trayY,z-0.24]} b={[xR,trayY,z-0.24]}/>)}
          {rackPos.map(([x,,z],i) => <Rod key={"tap"+i} k="pmad" look="harnessOrange" r={0.018}
            a={[x,trayY,z-RACK.d/2-0.18]} b={[x,trayY,z-RACK.d/2+0.04]}/>)}
        </>}
      </Hov>

      </>}
      {(!section || section === "radiators") && <>
      {/* ---------- radiators and their root beams ---------- */}
      {[1, -1].map((sd) => (
        <group key={sd} position={[0,sd*(hy+0.05),0]}>
          <Box k="structure" look="aluminium" size={[Math.max(hx*2,radSpan+0.6),0.12,0.15]}/>
          {[-1,1].map(end => <group key={end}>
            <Box k="structure" look="steel" size={[0.16,0.16,0.21]} position={[end*hx,0,0]}/>
            {radSpan/2 > hx && <Rod k="structure" look="carbon" r={0.052}
              a={[end*hx,-sd*0.45,0]} b={[end*radSpan/2,0,0]}/>}
          </group>)}
        </group>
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
      {layers.map((layer,i) => <group key={i} position={[-hx-layer,0,0]}>
        {i>0 && <Box k="structure" look="anodised" size={[0.04,2*hy-0.1,2*hz-0.1]}/>}
        {[-1,1].map(side => <group key={side}>
          <Box k="structure" look="aluminium" size={[0.075,0.075,2*hz]} position={[0,side*(hy-0.075),0]}/>
          {i>0 && [-1,1].map(end => <Rod key={end} k="structure" look="steel" r={0.044}
            a={[0,side*(hy-0.075),end*(hz-0.075)]} b={[layer-layers[i-1],side*(hy-0.075),end*(hz-0.075)]}/>)}
        </group>)}
      </group>)}
      {items.map((it, n) => {
        if (it.kind === "pump") return null;
        const p = placed[n];
        const pos: V3 = [-hx - 0.02 - p.out, p.v, p.u];
        if (it.kind === "bat") {
          return (
            <group key={n} position={pos} rotation={[0, -Math.PI / 2, 0]}>
              <BatteryOru size={[it.w, BATTERY_ORU.h, it.d]} extra={`${fmt(s.battery.energy_kwh, 0)} kWh · ${bat.n} ORU`} />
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
      {cradle.seats.length > 0 && <>
        {[-1,1].map(side => <group key={side} position={[0,-hy-0.032,side*cradle.z]}>
          <Box k="structure" look="aluminium" size={[2*cradle.half,0.10,0.14]}/>
          <Rod k="propellant" look="steel" a={[-cradle.half,-0.09,0.11]} b={[cradle.half,-0.09,0.11]} r={0.018}/>
          {cradle.half>hx && [-1,1].map(end => <Rod key={end} k="structure" look="carbon" r={0.04}
            a={[end*hx,0.4,side*(hz-cradle.z)]} b={[end*cradle.half,0,0]}/>)}
        </group>)}
        <Rod k="propellant" look="steel" r={0.021} a={[hx-0.1,-hy-0.122,cradle.z+0.11]} b={[hx-0.1,-hy-0.122,-hz-0.045]}/>
        <Box k="propellant" look="anodised" size={[0.22,0.19,0.14]} position={[hx-0.1,-hy-0.09,-hz]}/>
      </>}
      {cradle.seats.map(({x,z},i) => (
        <group key={i} position={[x,-hy-tanks.d/2-0.08,z]}>
          <Copv d={tanks.d} l={tanks.l} extra={`${tanks.n} × ${fmt(tanks.d, 2)} × ${fmt(tanks.l, 2)} m · ${mass(s.mass_kg.propellant)} ${t.views.argon}`} />
          <Rod k="propellant" look="steel" r={0.015} a={[tanks.l/2+0.075,0,0]} b={[tanks.l/2+0.075,tanks.d/2-0.042,0.11]}/>
        </group>
      ))}
      {engines.length>0 && <>
        {[-1,1].map(side => <Box key={side} k="structure" look="aluminium" size={[2*railHalf,0.10,0.09]} position={[0,side*(hy-0.06),-hz-0.04]}/>)}
        <Rod k="propellant" look="steel" r={0.018} a={[-railHalf,-hy,-hz-0.045]} b={[railHalf,-hy,-hz-0.045]}/>
        {[...new Set(engines.map(e=>e.x))].map(x => <group key={x} position={[x,0,-hz]}>
          <Box k="structure" look="steel" size={[0.11,2*hy,0.09]} position={[0,0,-0.05]}/>
          <Rod k="propellant" look="steel" r={0.016} a={[0.085,-hy,-0.045]} b={[0.085,hy-0.08,-0.045]}/>
        </group>)}
      </>}
      {engines.map(({x,y},i) => (
        <group key={i} position={[x,y,-hz]}>
          <Box k="structure" look="anodised" size={[0.40,0.40,0.084]} position={[0,0,-0.13]}/>
          <group position={[0,0,-0.377]} rotation={[-Math.PI/2,0,0]}>
            <HallThruster firing={false} extra={t.views.hall(thrN)} />
          </group>
        </group>
      ))}

      </>}
      {(!section || section === "links") && <>
      {/* ---------- links ---------- */}
      {islPos.map(({ x, z, side }, i) => (
        <group key={i} position={[x,hy+0.066,z]} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
          <Box k="structure" look="aluminium" size={[islDims[0]+0.05,0.04,islDims[1]+0.05]} position={[0,-0.02,0]}/>
          <Rod k="isl" look="harness" r={0.015} a={[0,0.03,-islDims[1]/2]} b={[0,-0.055,0]}/>
          <group name="isl-aperture" position={[0, islDims[2] * 0.72, Math.min(islDims[0], islDims[1]) * 0.88]} />
          <LaserTerminal dims={islDims} extra={t.views.islTotal(islN, itemName(islTerm), fmt(s.perf.isl_gbps, 0))} />
        </group>
      ))}
      {groundN>0 && <group position={[hx,-hy,hz-0.42]}>
        <Box k="structure" look="aluminium" size={[groundN*1.1,0.11,0.17]} position={[groundN*0.55,0,0]}/>
        <Rod k="structure" look="steel" a={[0,0.55,0.42]} b={[groundN*1.1,0,0]} r={0.045}/>
        <Rod k="downlink" look="harness" a={[0,0,0.10]} b={[groundN*1.1,0,0.10]} r={0.023}/>
        {Array.from({length:groundN}, (_,i) => <group key={i} position={[i*1.1+0.58,-0.06,0]}>
          <Cyl k="structure" look="anodised" r={0.2} h={0.1}/>
          {optical ? (
            <group rotation={[Math.PI,0,0]}>
              <LaserTerminal dims={[0.35,0.35,0.5]} extra={itemName(catalog.downlinks.find(x=>x.id===s.parts.downlink)!)} />
            </group>
          ) : <Dish d={DISH.d} extra={itemName(catalog.downlinks.find(x=>x.id===s.parts.downlink)!)} />}
        </group>)}
      </group>}
      </>}
    </group>
  );
}

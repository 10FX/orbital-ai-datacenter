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
import { Avionics, BatteryOru, Box, Copv, Cyl, Dish, Gyro, HallThruster, Hov, LaserTerminal, PowerBox, PumpPackage, RackField, RadiatorWing, Rack, Rod, Sada, SolarWing } from "./parts";

import { Install } from "./AssemblyMotion";
import { Harness } from "./Harness";
import { ServiceLamps } from "./ServiceLamps";
import { Astronaut } from "./scene";
import type { Run } from "./cableGeometry";
import { arrayFeeds, coolantRuns, groundDrop, groundOptic, linkRuns, rackFeeds, wallLeads } from "./satelliteRuns";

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

export function SatelliteHardware({ s, design, section, cutaway = false, reversed = false, showEva = false }: { showEva?: boolean; cutaway?: boolean; reversed?: boolean; section?: SatelliteSection; s: SatelliteResult; design: SatelliteDesign }) {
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
  const roots:V3[]=Array.from({length:wings},(_,i)=>[radX(Math.floor(i/2)),(i%2?-1:1)*(hy+0.12),0]);
  const feedRuns = () => [
    ...arrayFeeds(hz,wings,wingY,feedX,pmad),
    ...wallLeads(hx,hy,hz,items,placed,layers,layerAt,adcsKind==="small"?0.055/0.21:1),
    ...((cutaway || section) ? rackFeeds(feedX,trayY,pmad,rackPos,cols) : []),
    {service:"power",radius:0.022,start:"plug",end:"tap",points:[
      [feedX,pmad.v+0.104,pmad.u],[feedX,hy-0.073,pmad.u],[feedX,hy-0.073,-hz+0.073],
    ]} satisfies Run,
  ];
  const propulsion:Run[]=[];
  if(engines.length){
    const panel=-hz-0.07;
    const cols=[...new Set(engines.map(e=>e.x))];
    propulsion.push({service:"power",radius:0.016,start:"tap",end:"tap",
      points:[[Math.min(-hx,...cols)-0.083,hy-0.134,panel],[Math.max(...cols)-0.083,hy-0.134,panel]]});
    for(const x of cols){
      const ys=engines.filter(e=>e.x===x).map(e=>e.y);
      propulsion.push({service:"power",radius:0.014,start:"tap",end:"tap",
        points:[[x-0.083,hy-0.134,panel],[x-0.083,Math.min(...ys),panel]]});
      for(const y of ys){
        propulsion.push({service:"power",radius:0.012,start:"tap",end:"plug",
          points:[[x-0.083,y,panel],[x-0.25,y,panel],[x-0.25,y,-hz-0.13],[x-0.2,y,-hz-0.13]]},
          {service:"gas",radius:0.012,start:"tap",end:"plug",
          points:[[x+0.085,y,-hz-0.045],[x+0.25,y,-hz-0.045],[x+0.25,y,-hz-0.13],[x+0.2,y,-hz-0.13]]});
      }
    }
  }

  const { fieldRacks, fieldIdx } = useMemo(() => {
    const idx = rackPos.map((_, i) => i).filter((i) => i !== 0 && rackGpus(i) === perRack);
    return { fieldIdx: idx, fieldRacks: idx.map((i) => ({ p: rackPos[i] })) };
  }, [rackPos.length, perRack, gpus]); // eslint-disable-line react-hooks/exhaustive-deps
  const extraWing = (k: number) => t.views.wing(k + 1, wings, `${fmt(g.wing_length_m, 1)} × ${fmt(g.wing_width_m, 1)}`, fmt(g.wing_mode_hz, 3));
  const extraRad = (k: number) => t.views.panel(k + 1, wings, `${fmt(g.rad_length_m, 1)} × ${fmt(g.rad_width_m, 1)}`, fmt(s.thermal.junction_k - catalog.thermal_loop.chip_to_radiator_dt_k, 0));

  return (
    <group>
      {!section && <ServiceLamps x={hx+.084} y={hy+.084} z={hz+.093} />}
      {cutaway && showEva && <Astronaut position={[hx,Math.max(0,1.22-hy),hz]}/>}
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
        {/* Insulated edge tapes protect the blanket seams on the service bay. */}
        {[-1,1].map(s=><group key={"foil"+s}>
          <Box k="structure" look="gold" size={[.025,2*hy,.065]} position={[-hx-.023,0,s*(hz-.092)]}/>
          <Box k="structure" look="satin" size={[2*hx,.046,.026]} position={[0,s*(hy-.109),-hz-.021]}/>
          {!cutaway && <>
            <Box k="structure" look="gold" size={[.066,2*hy,.022]} position={[s*(hx-.102),0,hz+.027]}/>
            <Box k="structure" look="satin" size={[2*hx,.038,.029]} position={[0,s*(hy-.112),hz+.028]}/>
            {[-.65,0,.65].map(t=><Box key={t} k="structure" look="graphite"
              size={[.102,.14,.037]} position={[s*(hx-.102),t*hy,hz+.043]}/>)}
          </>}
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
      <Install offset={[0,0,0]} start={0.62} end={0.66}>
      <Hov k="thermal_loop" extra={t.views.manifold}>
        <Harness k="thermal_loop" runs={coolantRuns(hx,hy,pump,headerY,rackPos,cols,
          i=>floor+rackHeight(rackGpus(i),perRack),roots,cutaway||!!section)}/>
      </Hov>
      </Install>
      {/* The pump is on the first cold plate, directly against the service wall. */}
      <Install offset={[-1.85,0,0]} start={0} end={0.23}>
      <group position={[-hx-0.08,pump.v,pump.u]} rotation={[0,0,Math.PI/2]}>
        <PumpPackage extra={t.views.manifold} />
      </group>
      </Install>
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
          <Install key={k} start={0.44+0.12*k/wings} end={0.72+0.12*k/wings} offset={[0,0,side*Math.min(10,g.wing_length_m*0.35)]}>
            <Box k="structure" look="steel" size={[0.55,0.34,0.12]} position={[0,y,side*(hz+0.14)]}/>
            <group position={[0,y,side*(hz+SOLAR_ROOT)]} rotation={side > 0 ? [0,0,0] : [Math.PI,0,0]}>
              <Sada />
              <group position={[0, 0, 0.24]} rotation={[0,0,reversed ? Math.PI : 0]}>
                <SolarWing length={g.wing_length_m} width={g.wing_width_m} extra={extraWing(k)} />
              </group>
            </group>
          </Install>
        );
      })}
      </>}
      {(!section || section === "harness") && <Install offset={[0,0,0]} start={0.85} end={0.87}>
      <Hov k="pmad" extra={t.views.harness}>
        <Box k="pmad" look="anodised" size={[0.18,0.208,0.236]} position={[feedX,pmad.v,pmad.u]}/>
        <Harness k="pmad" runs={feedRuns()}/>
        {[1,-1].map(side=>{
          const count=side>0?Math.ceil(wings/2):Math.floor(wings/2);
          if(!count) return null;
          const from=Math.min(0,wingY(0)), to=Math.max(0,wingY(count-1));
          const steps=Math.ceil((to-from)/1.5);
          return [-1,1].map(sign=><group key={side+"_"+sign}>
            <Cyl k="pmad" look="darkMetal" r={0.044} h={0.069} rotation={[Math.PI/2,0,0]}
              position={[sign*0.296,sign*0.074,side*hz]}/>
            {Array.from({length:steps},(_,i)=>
              <Box key={i} k="pmad" look="steel" size={[0.096,0.041,0.06]}
                position={[sign*0.278,from+(i+0.5)*(to-from)/steps,side*(hz+0.123)]}/>)}
          </group>);
        })}
      </Hov>

      </Install>}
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
          <Install key={k} start={0.24+0.1*k/wings} end={0.51+0.10*k/wings} offset={[0,side*Math.min(9,g.rad_length_m*0.32),0]}>
          <group position={[radX(Math.floor(k / 2)), side * (hy + 0.05), 0]} rotation={side > 0 ? [0, 0, 0] : [Math.PI, 0, 0]}>
            <RadiatorWing length={g.rad_length_m} width={g.rad_width_m} extra={extraRad(k)} />
          </group>
          </Install>
        );
      })}

      </>}
      {(!section || section === "wall") && <Install offset={[-1.85,0,0]} start={0} end={0.23}>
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
              <group rotation={[0,Math.PI,0]}><Gyro kind={adcsKind} extra={`${s.adcs.units} × ${itemName(catalog.adcs.find((a) => a.id === s.parts.adcs)!)}`} /></group>
            </group>
          );
        }
        return (
          <group key={n} position={pos} rotation={[0, 0, Math.PI / 2]}>
            <Avionics size={[it.h, it.d, it.w]} extra={itemName(catalog.avionics.find((a) => a.id === s.parts.avionics)!)} />
          </group>
        );
      })}

      </Install>}
      {(!section || section === "propulsion") && <Install offset={[0,0,0]} start={0.18} end={0.2}>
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
        <Hov k="propulsion" extra={t.views.hall(thrN)}><Harness k="propulsion" runs={propulsion}/></Hov>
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

      </Install>}
      {(!section || section === "links") && <Install offset={[0,0,0]} start={0.77} end={0.8}>
      {/* ---------- links ---------- */}
      <Hov k="isl" extra={t.views.harness}><Harness k="isl" runs={linkRuns(hx,hy,hz,islPos,islDims[1],islDims[2])}/></Hov>
      {islPos.map(({ x, z, side }, i) => (
        <group key={i} position={[x,hy+0.066,z]} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
          <Box k="structure" look="aluminium" size={[islDims[0]+0.05,0.04,islDims[1]+0.05]} position={[0,-0.02,0]}/>
          <LaserTerminal dims={islDims} extra={t.views.islTotal(islN, itemName(islTerm), fmt(s.perf.isl_gbps, 0))} />
        </group>
      ))}
      {groundN>0 && <group position={[hx,-hy,hz-0.42]}>
        <Box k="structure" look="aluminium" size={[groundN*1.1,0.11,0.17]} position={[groundN*0.55,0,0]}/>
        <Rod k="structure" look="steel" a={[0,0.55,0.42]} b={[groundN*1.1,0,0]} r={0.045}/>
        <Hov k="downlink" extra={t.views.harness}><Harness k="downlink" runs={[
          {service:"data",radius:0.02,start:"plug",end:"tap",
            points:[[-0.09,0,0],[-0.09,0,0.129],[(groundN-1)*1.1+0.58,0,0.129]]},
          ...Array.from({length:groundN},(_,i)=>groundDrop(i*1.1+0.58,optical)),
        ]}/></Hov>
        {Array.from({length:groundN}, (_,i) => <group key={i} position={[i*1.1+0.58,0,0]}>
          {optical ? <>
            <Box k="structure" look="aluminium" size={[0.32,0.38,0.026]} position={[0,-0.19,groundOptic.z-0.013]}/>
            {[-1,1].map(s=><Rod key={s} k="structure" look="steel" r={0.014}
              a={[s*0.15,-0.24,groundOptic.z]} b={[s*0.15,-0.04,0.055]}/>)}
            <group position={[0,groundOptic.y,groundOptic.z]} rotation={[Math.PI/2,0,0]}>
              <LaserTerminal ground dims={groundOptic.dims} extra={itemName(catalog.downlinks.find(x=>x.id===s.parts.downlink)!)} />
            </group>
          </> : <group position={[0,-0.06,0]}>
            <Cyl k="structure" look="anodised" r={0.2} h={0.1}/>
            <Dish d={DISH.d} extra={itemName(catalog.downlinks.find(x=>x.id===s.parts.downlink)!)} />
          </group>}
        </group>)}
      </group>}
      </Install>}
    </group>
  );
}

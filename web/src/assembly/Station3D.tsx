// The assembled station in 3D, at real size and rebuilt live from the model.
// Frame (as on the satellite view): sun along +X, along-track Z, Earth along -Y. The truss
// points at the Earth (gravity-gradient attitude), modules hang on either side of it (±X),
// solar wings open along the track facing the sun, radiator wings open edge-on to it.
import { axialBay, BLANKET_START, RADIATOR_START } from "../components/hardware/mounting";
import { useFrame } from "@react-three/fiber";
import { memo, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import { ServiceLamps } from "../components/hardware/ServiceLamps";
import { FleetBeams } from "../components/hardware/FleetBeams";
import { ShipLayer } from "../components/OrbitFlight";
import type { Scenario } from "../engine/types";
import { evaluateSatellite } from "../engine/satellite";
import { fmt, mass, power } from "../format";
import { isFr, tr } from "../i18n/tr";
import GraphicsHud from "../components/GraphicsHud";
import KeyFly from "../components/KeyFly";
import { BATTERY_ORU, RACK, rackBay, rackHeight } from "../components/hardware/dims";
import { KitProvider, KitScope, useKit, useMat } from "../components/hardware/kit";
import { Astronaut } from "../components/hardware/scene";
import { Harness } from "../components/hardware/Harness";
import type { Run } from "../components/hardware/cableGeometry";
import { terminalPort } from "../components/hardware/satelliteRuns";
import { palletRuns, wingRuns } from "./stationRuns";
import { Install, PlaybackRoot, useAssemblyPlayback } from "../components/hardware/AssemblyMotion";
import { docking } from "../components/hardware/motion";
import { Batch } from "../components/hardware/batch";
import { Avionics, BatteryOru, Box, Copv, Cyl, Plane, Unit, Gyro, HallThruster, Hov, HoverProvider, LaserTerminal, PowerBox, PumpPackage, RackField, RadiatorWing, Rack, Rod, Sada, SolarWing, type HoverApi } from "../components/hardware/parts";
import { SatelliteHardware, satLayout } from "../components/hardware/Satellite";
import { ADAPTER, crossBays, gyroLayout, installationOrder, DRIVE_OFFSET, PALLET_GAP, palletLayout, serviceLayout, wingStation } from "./interfaces";
import { BerthingPort, PalletRails, WingMount } from "./Mounts";
import { cellDesign, WING_MAST, type Assembly, type AssemblyResult, type ModuleResult, type StationModule } from "./model";

type V3 = [number, number, number];


/** Truss members as one instanced mesh: four longerons, a square batten every bay, one diagonal per face per bay. */
export function Truss({ length, width, bay, odMm, look }: { length: number; width: number; bay: number; odMm: number; look: "carbon" | "aluminium" }) {
  const m = useMat("truss", look);
  const fit = useMat("truss", "aluminium");
  const geo = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 8), []);
  const nodeGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const socketMat=useMat("truss",look==="carbon"?"satin":"steel");
  const { mats, nodes, sleeves, sockets } = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    const sockets:THREE.Matrix4[]=[];
    const nodes: THREE.Matrix4[] = [];
    const h = width / 2;
    const n = Math.max(1, Math.round(length / bay));
    const step = length / n;
    const corner: [number, number][] = [[-h, -h], [h, -h], [h, h], [-h, h]];
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = b.clone().sub(a);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
      out.push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(r, d.length(), r)));
      // Each diagonal and batten plugs into an end fitting on the node.
      if(r===rB){
        const span=Math.min(6*r,d.length()*.13);
        const dir=d.normalize();
        for(const [end,sign] of [[a,1],[b,-1]] as const) {
          sockets.push(new THREE.Matrix4().compose(end.clone().addScaledVector(dir,sign*span*.82),q,
            new THREE.Vector3(r*1.41,span,r*1.41)));
        }
      }
    };
    const rL = odMm / 2000, rB = rL * 0.6;
    const y = (i: number) => length / 2 - i * step;
    for (const [x, z] of corner) rod(new THREE.Vector3(x, length / 2, z), new THREE.Vector3(x, -length / 2, z), rL);
    // Node fittings where longerons, battens and diagonals meet (machined aluminium blocks).
    const k = rL * 3.2;
    for (let i = 0; i <= n; i++) for (const [x, z] of corner) nodes.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y(i), z), new THREE.Quaternion(), new THREE.Vector3(k, k, k)));
    for (let i = 0; i <= n; i++)
      for (let c = 0; c < 4; c++) {
        const [x0, z0] = corner[c], [x1, z1] = corner[(c + 1) % 4];
        rod(new THREE.Vector3(x0, y(i), z0), new THREE.Vector3(x1, y(i), z1), rB);
        if (i < n) {
          const flip = (i + c) % 2 === 0;
          rod(new THREE.Vector3(flip ? x0 : x1, y(i), flip ? z0 : z1), new THREE.Vector3(flip ? x1 : x0, y(i + 1), flip ? z1 : z0), rB);
        }
      }
    const sleeves: THREE.Matrix4[] = [];
    // Ferrules transfer the tube ends into the corner fittings.
    for (let i=0; i<=n; i++) for (const [x,z] of corner) {
      sleeves.push(new THREE.Matrix4().compose(
        new THREE.Vector3(x,y(i),z),new THREE.Quaternion(),
        new THREE.Vector3(1.34*rL, Math.min(step*0.4,8*rL),1.34*rL)));
    }
    return { mats: out, nodes, sleeves, sockets };
  }, [length, width, bay, odMm]);
  const fill = (list: THREE.Matrix4[]) => (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    list.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  return (
    <>
      <instancedMesh name="Douille de liaison" key={"end"+sockets.length} ref={fill(sockets)} args={[geo,socketMat,sockets.length]}/>
      <instancedMesh name="Manchon" key={`s${sleeves.length}`} ref={fill(sleeves)} args={[geo, fit, sleeves.length]}/>
      <instancedMesh key={mats.length} ref={fill(mats)} args={[geo, m, mats.length]} />
      <instancedMesh key={`n${nodes.length}`} ref={fill(nodes)} args={[nodeGeo, fit, nodes.length]} />
    </>
  );
}

// Keep the full lattice for approaching the truss, including the cross truss.
// At overview scale each tube is a fraction of a pixel across.
const AdaptiveTruss = memo(function AdaptiveTruss(props: Parameters<typeof Truss>[0]) {
  const ref = useRef<THREE.Group>(null);
  const local = useMemo(() => new THREE.Vector3(), []);
  const [close, setClose] = useState(false);
  const { width, length, look } = props;
  useFrame(({camera}) => {
    if (!ref.current) return;
    for (let parent: THREE.Object3D | null = ref.current; parent; parent = parent.parent) if (!parent.visible) return;
    ref.current.worldToLocal(local.copy(camera.position));
    const dy = Math.max(0, Math.abs(local.y)-length/2);
    const next = local.x**2 + dy**2 + local.z**2 < (close ? 300 : 240)**2;
    if (close !== next) setClose(next);
  });
  return (
    <group ref={ref}>
      {close ? <Truss {...props}/> : [-1,1].flatMap(x => [-1,1].map(z => (
        <Box key={x+"_"+z} k="truss" look={look} size={[0.16,length,0.16]} position={[x*width/2,0,z*width/2]}/>
      )))}
    </group>
  );
});

/** Module body: a cylinder along the truss with a quarter cut away (towards +Z) to show what is inside. */
export function Shell({ r, len, cutaway=true }: { r: number; len: number; cutaway?:boolean }) {
  const arc = cutaway ? 1.5*Math.PI : 2*Math.PI;
  const liner = useMat("shell","mliSilver",[r*arc,len]);
  const skin = useMat("shell", "shield", [r * arc / 1.5, len/1.5]);
  return (
    <group>
      <mesh material={skin}>
        <cylinderGeometry args={[r, r, len, 64, 1, true, Math.PI * 0.25, arc]} />
      </mesh>
      {Array.from({length:cutaway ? 10 : 12},(_,i) =>
        <group key={i} rotation={[0,Math.PI/4+i*Math.PI/6,0]}>
          <Box k="shell" look="aluminium" size={[0.044,len,0.06]} position={[0,0,r]}/>
          {i % 3 === 1 && <group position={[0,0,r]}>
            <Rod k="shell" look="gold" a={[0,-len*0.32,0.14]} b={[0,len*0.32,0.14]} r={0.024}/>
            {[-1,0,1].map(s => <Box key={s} k="shell" look="steel" size={[0.08,0.06,0.15]} position={[0,s*len*0.31,0.07]}/>)}
          </group>}
        </group>)}
      <mesh material={liner}>
        <cylinderGeometry args={[r-0.045,r-0.045,len,64,1,true,Math.PI/4,arc]}/>
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s} position={[0, (s * len) / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <Ring r={r} />
        </group>
      ))}
      {/* The belts are open on the same arc as the inspection cut. */}
      {[-1,1].map(s=><group key={"belt"+s} position={[0,s*len*.303,0]}>
        <Unit k="shell" look="steel" geoKey={"belt"+arc}
          make={()=>new THREE.CylinderGeometry(1,1,1,64,1,true,Math.PI/4,arc)}
          scale={[r+.034,Math.min(.18,len*.06),r+.034]}/>
        <Unit k="shell" look="blueAnodised" geoKey={"belt"+arc}
          make={()=>new THREE.CylinderGeometry(1,1,1,64,1,true,Math.PI/4,arc)}
          scale={[r+.037,Math.min(.052,len*.02),r+.037]}/>
      </group>)}
      {/* Recessed circular service port in the uninterrupted side panel. */}
      {len>r*.96 && <group position={[r-.015,0,0]} rotation={[0,0,-Math.PI/2]}>
        <Cyl k="shell" look="steel" r={r*.39} h={r*.12} seg={40}/>
        <Cyl k="shell" look="graphite" r={r*.34} h={r*.06} position={[0,r*.045,0]} seg={40}/>
        <Cyl k="shell" look="satin" r={r*.29} h={r*.03} position={[0,r*.074,0]} seg={40}/>
        <Cyl k="shell" look="anodised" r={r*.17} h={r*.018} position={[0,r*.094,0]} seg={24}/>
        {Array.from({length:12},(_,i)=><group key={i} rotation={[0,i*Math.PI/6,0]}>
          <Box k="shell" look={i%3===0?"blueAnodised":"aluminium"} size={[.057*r,.03*r,.048*r]} position={[0,r*.068,r*.36]}/>
          <Box k="shell" look="steel" size={[.023*r,.014*r,.107*r]} position={[0,r*.095,r*.23]}/>
        </group>)}
      </group>}
      {/* Dished end bulkheads, as on pressurised modules. */}
      {[-1, 1].map((s) => (
        <group key={`b${s}`} position={[0, (s * len) / 2, 0]} rotation={[s < 0 ? Math.PI : 0, 0, 0]} scale={[1, s < 0 ? 0.012 : 0.16, 1]}>
          <Bulkhead r={r} />
        </group>
      ))}
    </group>
  );
}
export function Bulkhead({ r }: { r: number }) {
  // The parent applies the polar flattening. Stiffeners follow the dome.
  const m=useMat("shell","satin");
  return <group>
    <mesh material={m}><sphereGeometry args={[r,48,16,0,2*Math.PI,0,Math.PI/2]}/></mesh>
    <Cyl k="shell" look="steel" r={r*.28} h={r*.055} position={[0,r*.978,0]} seg={40}/>
    <Cyl k="shell" look="anodised" r={r*.224} h={r*.041} position={[0,r*1.004,0]} seg={40}/>
    <Cyl k="shell" look="aluminium" r={r*.19} h={r*.037} position={[0,r*1.021,0]} seg={40}/>
    {Array.from({length:12},(_,i)=><group key={i} rotation={[0,i*Math.PI/6,0]}>
      <Unit k="shell" look="aluminium" geoKey="domeRib" make={()=>
        new THREE.TorusGeometry(1,.012,5,12,Math.PI/2-.252)} scale={[r,r,r]}/>
      <Cyl k="shell" look="steel" r={.014*r} h={.04*r} position={[0,1.017*r,.25*r]} seg={6}/>
    </group>)}
  </group>;
}

export function Ring({ r }: { r: number }) {
  // Two machined lips on a web, with a circle of captive fasteners.
  const wall=Math.min(.09,.065*r);
  const lip=Math.min(.036,.024*r);
  return <group>
    <Unit k="shell" look="satin" geoKey={"frame"+r} make={()=>{
      const profile=[[r-wall,-.079],[r+wall,-.079],[r+wall,-.053],[r+lip,-.053],
        [r+lip,.053],[r+wall,.053],[r+wall,.079],[r-wall,.079],[r-wall,-.079]];
      return new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x,y)),64).rotateX(Math.PI/2);
    }} scale={[1,1,1]}/>
    {Array.from({length:24},(_,i)=><group key={i} rotation={[0,0,i*Math.PI/12]}>
      <Cyl k="shell" look="steel" r={wall*.31} h={.177} position={[r,0,0]} rotation={[Math.PI/2,0,0]} seg={6}/>
      {i%3===0 && <Box k="shell" look="blueAnodised" size={[wall*.81,wall*1.2,.106]} position={[r+wall*.61,0,0]}/>}
    </group>)}
  </group>;
}

/**
 * Real NVL72 racks inside the shell, lying radially like spokes: depth along the module axis,
 * height towards the shell, two layers back to back, slice after slice (nobody walks in there).
 */
type ComputeProps = { r:number; len:number; gpus:number; perRack:number };
export function ComputeInside(props: ComputeProps) {
  const { r,len,gpus,perRack } = props;
  const racks = Math.max(1,Math.ceil(gpus/perRack));
  const height = rackHeight(Math.min(gpus,perRack),perRack);
  const bay = axialBay(r,racks,RACK.w,RACK.d,height);
  if (rackBay(r,racks,height).chord >= RACK.w+0.05) return <RadialRacks {...props}/>;
  if (!bay || bay.length>len) return null;
  const label = tr(`${racks} axial racks`,`${racks} baies longitudinales`);
  const deckY = (i:number) => (i-(bay.decks-1)/2)*bay.step-height/2;
  const positions = bay.slots.map(({x,z,side,deck}) => ({
    p:[x,deckY(deck),z] as V3, r:[0,side>0?0:Math.PI,0] as V3,
  }));
  const partial = gpus%perRack;
  const last = positions[racks-1];
  return <group>
    <RackField racks={partial ? positions.slice(0,-1) : positions} gpus={perRack} perRack={perRack} extra={()=>label}/>
    {partial>0 && <group position={last.p} rotation={last.r}><Rack gpus={partial} perRack={perRack} extra={label}/></group>}
    {Array.from({length:bay.decks},(_,d) => <group key={d} position={[0,deckY(d),0]}>
      <Cyl k="structure" look="aluminium" r={r-0.045} h={0.075} position={[0,-0.0375,0]}/>
      {[-1,1].map(side => <group key={side} position={[0,0,side*(RACK.d+0.12)]}>
        <Box k="structure" look="aluminium" size={[2.8,0.07,0.07]} position={[0,height+0.02,0]}/>
        <Box k="structure" look="steel" size={[2.8,0.08,0.09]} position={[0,0.035,0]}/>
        {[-1,1].map(end => <group key={end}>
          <Box k="structure" look="steel" size={[0.07,height,0.08]} position={[end*1.35,height/2,0]}/>
          <Rod k="structure" look="aluminium" r={0.036}
            a={[end*1.35,height+0.02,0]} b={[end*Math.sqrt(r*r-(RACK.d+0.12)**2),height+0.02,0]}/>
        </group>)}
      </group>)}
      {[-1,1].map(side => <group key={side}>
        <Rod k="thermal_loop" look={side<0?"coldBlue":"hotRed"} r={0.033}
          a={[-r+0.1,0.12,side*0.05]} b={[r-0.1,0.12,side*0.05]}/>
        <Rod k="pmad" look="harnessOrange" r={0.032}
          a={[-r+0.2,height-0.11,side*0.045]} b={[r-0.2,height-0.11,side*0.045]}/>
      </group>)}
    </group>)}
    <Hov k="thermal_loop" extra={label}><Harness k="thermal_loop" runs={bay.slots.flatMap(({x,side:f,deck})=>
      [-1,1].map((s):Run=>{
        const tx=x+s*f*(RACK.w/2-0.07), y=deckY(deck);
        return {service:s<0?"supply":"hot",radius:0.014,start:"tap",end:"plug",
          points:[[tx,y+0.12,s*0.05],[tx,y+0.19,s*0.05],[tx,y+0.19,f*0.14]]};
      }))}/></Hov>
    <Hov k="pmad" extra={label}><Harness k="pmad" runs={bay.slots.map(({x,side,deck},i)=>{
      const h=i===racks-1 && partial?rackHeight(partial,perRack):height;
      const y=deckY(deck);
      return {service:"power",radius:0.014,start:"tap",end:"plug",bend:0.038,
        points:[[x,y+height-0.11,side*0.045],[x,y+h-0.18,side*0.045],[x,y+h-0.18,side*0.11]]};
    })}/></Hov>
  </group>;
}

function RadialRacks({ r, len, gpus, perRack }: ComputeProps) {
  const racks = Math.max(1, Math.ceil(gpus / perRack));
  const H = rackHeight(Math.min(gpus, perRack), perRack);
  const { chord, perSlice } = rackBay(r, racks, H);
  const slices = Math.max(1, Math.floor((len - 0.15) / (RACK.d + 0.1)));
  const fit = Math.min(racks, perSlice * slices);
  const pos: { p: V3; up: 1 | -1 }[] = [];
  for (let k = 0; k < fit; k++) {
    const sl = Math.floor(k / perSlice), j = k % perSlice;
    const up = j % 2 === 0 ? 1 : -1;
    const col = Math.floor(j / 2);
    const used = Math.ceil(Math.min(perSlice,fit-sl*perSlice)/2);
    const x = (col - (used - 1) / 2) * (RACK.w + 0.05);
    const y = (sl - (Math.ceil(fit / perSlice) - 1) / 2) * (RACK.d + 0.1);
    pos.push({ p: [x, y, up * 0.08], up });
  }
  const extra = fit < racks
    ? tr(`${fit} of ${racks} racks fit: ground-size NVL72 racks need ${fmt(racks / fit, 1)}× the volume the model budgets`, `${fit} baies sur ${racks} tiennent : au format NVL72 du sol, il faudrait ${fmt(racks / fit, 1)} fois le volume prévu par le modèle`)
    : tr(`${racks} racks`, `${racks} baies`);
  const fullKey = `${pos.length}|${racks}|${gpus}|${perRack}|${r}|${len}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const full = useMemo(() => pos.filter((_, i) => i < racks - 1 || gpus - perRack * (racks - 1) === perRack).map(({ p, up }) => ({ p, r: [up * Math.PI / 2, 0, 0] as V3 })), [fullKey]);
  return (
    <group>
      {pos.map(({ p, up }, i) => (i < racks - 1 || gpus - perRack * (racks - 1) === perRack ? null : (
        <group key={i} position={p} rotation={[up * Math.PI / 2, 0, 0]}>
          <Rack gpus={gpus - perRack * (racks - 1)} perRack={perRack} extra={extra} />
        </group>
      )))}
      <RackField racks={full} gpus={perRack} perRack={perRack} extra={() => extra} />
      <Box k="structure" look="aluminium" size={[chord, len, 0.16]} />
      {/* The rear of each radial rack faces +Y or -Y depending on its deck.
          Both lines drop through the service gap to their own side header. */}
      <Hov k="thermal_loop" extra={extra}><Harness k="thermal_loop" runs={pos.flatMap(({p:[x,y],up})=>
        [-1,1].map((s):Run=>{
          const tx=x+s*(RACK.w/2-0.07), branch=s*(chord/2+0.105);
          const back=y+up*(RACK.d/2+0.035);
          return {service:s<0?"supply":"hot",radius:0.015,start:"plug",end:"tap",bend:0.042,
            points:[[tx,back-up*0.055,up*0.18],[tx,back,up*0.18],[branch,back,up*0.18],[branch,back,0]]};
        }))}/></Hov>
      <Hov k="pmad" extra={extra}><Harness k="pmad" runs={pos.map(({p:[x,y],up})=>{
        const back=y+up*(RACK.d/2+0.01);
        return {service:"power",radius:0.013,start:"plug",end:"tap",bend:0.032,
          points:[[x,back,up*0.236],[x,back+up*0.05,up*0.236],[x,back+up*0.05,up*0.118]]};
      })}/></Hov>
      {Array.from({length:Math.ceil(fit/perSlice)},(_,i) => [-1,1].map(edge => {
        const y=(i-(Math.ceil(fit/perSlice)-1)/2)*(RACK.d+0.1);
        return <group key={i+"_"+edge} position={[0,y,0]}>
          <Box k="structure" look="steel" size={[chord,0.07,0.20]} position={[0,edge*(RACK.d/2-0.04),0]}/>
          <Rod k="pmad" look="harnessOrange" r={0.016} a={[-chord/2,edge*(RACK.d/2+0.06),edge*0.118]}
            b={[chord/2,edge*(RACK.d/2+0.06),edge*0.118]}/>
        </group>;
      }))}
      {[-1,1].map(s => <group key={s}>
        <Box k="structure" look="steel" size={[0.1,len,0.2]} position={[s*chord/2,0,0]}/>
        <Rod k="thermal_loop" look={s<0?"coldBlue":"hotRed"} r={0.053}
          a={[s*(chord/2+0.105),-len/2,0]} b={[s*(chord/2+0.105),len/2,0]}/>
        {[-1,0,1].map(t => <group key={t} position={[0,t*len*0.4,0]}>
          <Rod k="structure" look="aluminium" r={0.065} a={[s*chord/2,0,0]} b={[s*(r-0.035),0,0]}/>
          <Box k="structure" look="anodised" size={[0.15,0.22,0.27]} position={[s*(r-0.11),0,0]}/>
        </group>)}
      </group>)}
    </group>
  );
}

/** Same racks drawn as plain boxes (far away). */
function ComputeFar({ r, len }: { r: number; len: number }) {
  return <Box k="compute" look="darkMetal" size={[r * 1.3, len * 0.92, r * 1.3]} />;
}

export function ModuleModel({ def, m, a, yC, width, cutaway=true }: { cutaway?:boolean; def: StationModule; m: ModuleResult; a: Assembly; yC: number; width: number }) {
  const r = m.body_radius_m;
  const len = m.body_len_m;
  const gpu = catalog.gpus.find((g) => g.id === a.gpu)!;
  const isl = catalog.isl_terminals.find((t) => t.id === a.isl)!;
  const cell = useMemo(() => (def.kind === "cell" ? evaluateSatellite(cellDesign(def, a), catalog) : null), [def, a]);
  const kName = kindName(def.kind);
  const pairs = m.wing_pairs;
  const pairY = (j: number) => wingStation(j,pairs,m.wing_width_m);
  const jets = Math.min(24, Math.max(0, Math.round(def.thrusters ?? 2)));
  const cmgN = Math.round(m.cmg_nms / catalog.adcs.find((c) => c.id === "cmg_large")!.momentum_nms);
  const islN = Math.min(24, def.isl_count ?? 4);
  const decks = gyroLayout(r,len,cmgN);
  const shownGyros = decks.reduce((total,d)=>total+d.seats.length,0);

  // Self-contained cell: the whole satellite, beside the truss.
  if (cell) {
    const L = satLayout(cell, cellDesign(def, a));
    const cx = m.side * (width / 2 + L.hx + ADAPTER);
    return (
      <KitScope value={def.uid}>
        <group position={[cx,yC,0]} rotation={[0,m.side>0?Math.PI:0,0]}>
          <SatelliteHardware s={cell} design={cellDesign(def,a)} cutaway={cutaway} reversed={m.side>0}/>
        </group>
        <Hov k="structure" extra={`${kName} · ${tr("docking adapter", "adaptateur d'amarrage")}`}>
          <group position={[m.side*width/2,yC,0]} rotation={[0,m.side<0?Math.PI:0,0]}>
            <BerthingPort width={width} cell/>
          </group>
        </Hov>
      </KitScope>
    );
  }

  // Power and radiator segments: an ORU pallet bolted on the truss face, wings on masts off the
  // truss's ±Z faces (as on the ISS), so nothing floats.
  if (m.mount === "truss") {
    const depth = 2 * r;
    const px = m.side * (width / 2 + depth / 2 + PALLET_GAP);
    const root = width / 2 + WING_MAST;
    const bays = palletLayout(len,width,m.packed_m3);
    const oruN = def.kind === "power" ? bays.count : 0;
    const perRow = bays.cols;
    return (
      <KitScope value={def.uid}>
        <group position={[px, yC, 0]}>
          <Hov k="structure" extra={`${kName} · ${tr("pallet", "palette")} ${fmt(len, 1)} × ${fmt(width, 1)} × ${fmt(depth, 1)} m · ${mass(m.mass_kg)}`}>
            <group position={[-m.side*depth/2,0,0]} rotation={[0,m.side<0?Math.PI:0,0]}>
              <PalletRails length={len} width={width} depth={depth}/>
            </group>
            <Box k="structure" look={def.kind === "power" ? "shield" : "mliSilver"} repeat={[width/1.5,len/1.5]} size={[depth, len, width * 0.96]} />
          </Hov>
          {Array.from({ length: oruN }, (_, i) => {
            const col = i % perRow;
            return (
              <group key={i} position={[m.side * (depth / 2 + BATTERY_ORU.d / 2), bays.y(i), (col - (perRow - 1) / 2) * (BATTERY_ORU.w + 0.1)]} rotation={[0, m.side*Math.PI / 2, 0]}>
                <BatteryOru size={[BATTERY_ORU.w, BATTERY_ORU.h, BATTERY_ORU.d]} extra={tr(`${oruN} battery ORUs`, `${oruN} batteries (ORU)`)} />
              </group>
            );
          })}
          {def.kind==="power" && <Hov k="pmad" extra={kName}>
            <Harness k="pmad" runs={palletRuns(m.side,depth,len,width,bays)}/>
          </Hov>}
          {def.kind === "power" ? (
            <group position={[m.side * (depth / 2 + 0.30), len / 2 - 0.54, 0]} rotation={[0,m.side*Math.PI/2,0]}>
              <PowerBox size={[1.2, 0.8, 0.6]} extra={`${tr("power distribution", "distribution d'énergie")} · ${power(m.gen_kw)}`} />
            </group>
          ) : (
            <group position={[m.side * (depth / 2 + 0.06), 0, 0]} rotation={[0, 0, -m.side * Math.PI / 2]}>
              <PumpPackage extra={tr("pump package", "groupe de pompage")} />
              <Hov k="thermal_loop" extra={kName}>
                <Harness k="thermal_loop" runs={[-1,1].map(s=>{
                  const z=s<0?0:-0.3;
                  return {service:s<0?"supply":"hot",radius:0.03,start:"plug",end:"plug",
                    points:[[s*0.75,0.16,z],[s*0.91,0.16,z],[s*0.91,-0.06,z]]};
                })}/>
              </Hov>
            </group>
          )}
        </group>
        {/* Distribution runs follow the inner faces of the two longitudinal
            beams. Both ends of every mast connect back to the pallet. */}
        <Hov k={def.kind==="power"?"pmad":"thermal_loop"} extra={kName} position={[0,yC,0]}>
          <Harness k="lines" runs={wingRuns(def.kind==="power",m.side,width,pairs,pairY)}/>
        </Hov>
        {Array.from({ length: pairs }, (_, j) =>
          [1, -1].map((s) => (
            <group key={`${j}${s}`}>
              <Hov k="structure" extra={tr("wing mast", "mât d'aile")}>
                <group position={[0,yC+pairY(j),s*width/2]} rotation={[0,s<0?Math.PI:0,0]}>
                  <WingMount width={width} solar={def.kind==="power"}/>
                </group>
              </Hov>
              <group position={[0, yC + pairY(j), s * root]} rotation={s > 0 ? [0, 0, 0] : [Math.PI, 0, 0]}>
                {def.kind === "power" ? (
                  <>
                    <Sada r={0.35} />
                    <group position={[0,0,DRIVE_OFFSET]}>
                    <SolarWing length={m.wing_len_m} width={m.wing_width_m} extra={`${fmt(m.wing_len_m, 1)} × ${fmt(m.wing_width_m, 1)} m · ${tr("first mode", "1er mode")} ${fmt(m.wing_mode_hz ?? 0, 3)} Hz`} />
                    </group>
                  </>
                ) : (
                  <group rotation={[Math.PI / 2, 0, 0]}>
                    <RadiatorWing length={m.wing_len_m} width={m.wing_width_m} extra={`${fmt(m.wing_len_m, 1)} × ${fmt(m.wing_width_m, 1)} m · ${power(m.reject_kw / (2 * pairs))}`} />
                  </group>
                )}
              </group>
            </group>
          )),
        )}
      </KitScope>
    );
  }

  // Docked modules berth end-on to a port on the truss face: the cylinder's axis points away from it.
  const xe = m.side * (width / 2 + ADAPTER + len / 2);
  return (
    <KitScope value={def.uid}>
      {/* berthing adapter between the truss face and the end of the module */}
      <Hov k="structure" extra={tr("berthing adapter and capture latches", "adaptateur d'amarrage et verrous de capture")}>
        <group position={[m.side*width/2,yC,0]} rotation={[0,m.side<0?Math.PI:0,0]}>
          <BerthingPort width={width}/>
        </group>
      </Hov>
      <group position={[xe, yC, 0]} rotation={[0, 0, -m.side * Math.PI / 2]}>
        <Hov k="structure" extra={`${kName} · ${fmt(len, 1)} m × ⌀ ${fmt(2 * r, 1)} m · ${mass(m.mass_kg)}`}>
          <Shell r={r} len={len} cutaway={cutaway} />
        </Hov>
        {cutaway && def.kind === "compute" ? (
          <ComputeInside r={r} len={len} gpus={m.gpus} perRack={gpu.gpus_per_rack} />
        ) : null}
        {def.kind === "core" ? (
          <>
            {cutaway && <>
              {decks.map(({y,half,seats},d) => (
                <group key={d} position={[0,y,0]}>
                  <Box k="structure" look="aluminium" size={[2*half,0.06,2*half]} position={[0,-0.03,0]}/>
                  {[-1,1].map(sign => [-1,1].map(side => (
                    <Rod key={sign+"_"+side} k="structure" look="steel" r={0.035}
                      a={[sign*half,-0.03,side*half]} b={[sign*r/Math.SQRT2,-0.03,side*r/Math.SQRT2]}/>
                  )))}
                  {seats.map(([x,z],i) =>
                    <group key={i} position={[x,0,z]} rotation={[0,i%2*Math.PI/2,0]}>
                      <Gyro kind="cmg" extra={tr(`${shownGyros} of ${cmgN} gyros shown`,`${shownGyros} gyroscopes représentés sur ${cmgN}`)} />
                    </group>)}
                </group>
              ))}
              {/* The saddles tie the axial tank to the inside of the barrel. */}
              <group position={[-r+0.37,len/2-1.1,0]} rotation={[0,0,Math.PI/2]}>
                <Copv d={0.55} l={1.8} extra={tr("argon storage", "stockage d’argon")} />
                {[-1,1].map(sign => <Box key={sign} k="structure" look="steel" size={[0.11,0.06,0.54]} position={[sign*0.4375,0.34,0]}/>)}
                <Rod k="propellant" look="steel" r={0.02} a={[0.975,0,0]} b={[1.1,0,0]}/>
              </group>
              <group position={[r-0.3,len/2-0.25,0]}>
                <Box k="structure" look="aluminium" size={[0.12,0.45,0.65]} position={[0.245,0,0]}/>
                <Avionics size={[0.4,0.32,0.5]} extra={tr("Flight computer","Ordinateur de bord")}/>
              </group>
            </>}
            {jets>0 && <group position={[0,len/2,0]}>
              {/* Outboard reboost deck clears the domed cap and adjacent beams. */}
              <Rod k="propellant" look="steel" r={0.028} a={[-r+0.37,0,0]} b={[0,r*0.16,0]}/>
              <Cyl k="structure" look="anodised" r={0.24} h={0.23} position={[0,r*0.16+0.08,0]}/>
              {Array.from({length:jets},(_,i) => {
                const angle = i*2*Math.PI/jets;
                const reach = Math.min(r-0.3, Math.max(r*0.58,jets*0.09));
                const level = r*0.16+0.16;
                return <group key={i} rotation={[0,angle,0]}>
                  <Rod k="structure" look="aluminium" r={0.07} a={[0,level,0]} b={[0,level,reach]}/>
                  <Rod k="structure" look="steel" r={0.055} a={[0,0,r]} b={[0,level,reach]}/>
                  <Rod k="propellant" look="steel" r={0.018} a={[0.09,level,0]} b={[0.09,level,reach]}/>
                  <Box k="structure" look="anodised" size={[0.42,0.12,0.42]} position={[0,level,reach]}/>
                  <group position={[0,level+0.265,reach]}>
                    <HallThruster firing={false} extra={tr("Hall thrusters for reboost", "Propulseurs Hall de rehaussement")} />
                  </group>
                </group>;
              })}
            </group>}
          </>
        ) : null}
        {def.kind === "comms" && <group rotation={[Math.PI/2,0,0]}><Ring r={r}/></group>}
        {def.kind === "comms" ? (
          Array.from({ length: islN }, (_, i) => {
            const ang = (i / islN) * Math.PI * 2;
            const port=terminalPort(isl.dims_m?.[1]??0.29,isl.dims_m?.[2]??0.47);
            return (
              <group key={i} position={[Math.sin(ang) * r, 0, Math.cos(ang) * r]} rotation={[0, ang, 0]}>
                <group rotation={[Math.PI / 2, 0, 0]}>
                  <Cyl k="structure" look="anodised" r={0.2} h={0.12} position={[0,0.04,0]}/>
                  {[-1,1].map(sign=><Cyl key={sign} k="structure" look="steel" seg={6} r={0.022} h={0.065} position={[sign*0.17,0.10,0]}/>)}
                  <Harness k="isl" runs={[{service:"data",radius:0.013,start:"plug",end:"plug",
                    points:[[0,0.1+port.y,port.z],[0,0.1+port.y,port.z+0.11],[0,0,port.z+0.11]]}]}/>
                  <group position={[0,0.1,0]}>
                  <LaserTerminal dims={(isl.dims_m ?? [0.31, 0.29, 0.47]) as [number, number, number]} extra={`${islN} × ${isl.name}`} />
                  </group>
                </group>
              </group>
            );
          })
        ) : null}
      </group>
    </KitScope>
  );
}

const CellOverview = memo(function CellOverview({a,def,m,width,yC}: {
  a: Assembly; def: StationModule; m: ModuleResult; width: number; yC: number;
}) {
  const d = cellDesign(def,a);
  const s = evaluateSatellite(d,catalog);
  const { hx,hy,hz } = satLayout(s,d);
  const g = s.geometry;
  const pairs = Math.ceil(g.rad_panels/2);
  return <KitScope value={def.uid}>
    <group position={[m.side*(width/2+ADAPTER+hx),yC,0]}>
      <Box k="structure" look="aluminium" size={[ADAPTER,0.9,0.9]} position={[-m.side*(hx+ADAPTER/2),0,0]}/>
      <Box k="structure" look="mli" size={[hx*2,hy*2,hz*2]}/>
      {Array.from({length:g.rad_panels},(_,i) => {
        const side = i%2 ? -1 : 1, index = Math.floor(i/2)-(pairs-1)/2;
        const y = index*(g.wing_width_m+1.2), x = index*(g.rad_width_m+0.6);
        return <group key={i}>
          <Box k="structure" look="aluminium" size={[0.22,Math.abs(y)+0.2,BLANKET_START]} position={[0,y/2,side*(hz+BLANKET_START/2)]}/>
          <Box k="structure" look="aluminium" size={[Math.abs(x)+0.2,RADIATOR_START,0.22]} position={[x/2,side*(hy+RADIATOR_START/2),0]}/>
          <Box k="solar" look="solarOverview" size={[0.04,g.wing_width_m,g.wing_length_m]} position={[0,y,side*(hz+BLANKET_START+g.wing_length_m/2)]}/>
          <Box k="radiators" look="whitePaint" size={[g.rad_width_m,g.rad_length_m,0.05]} position={[x,side*(hy+RADIATOR_START+g.rad_length_m/2),0]}/>
        </group>;
      })}
    </group>
  </KitScope>;
});

const KIND_FR: Record<string, string> = { compute: "Module de calcul", power: "Module d'énergie", radiator: "Module radiateurs", core: "Module cœur", comms: "Module liens laser", cell: "Cellule autonome" };
const KIND_EN: Record<string, string> = { compute: "Compute module", power: "Power module", radiator: "Radiator module", core: "Core module", comms: "Laser-link module", cell: "Self-contained cell" };
const kindName = (k: string) => (isFr() ? KIND_FR : KIND_EN)[k];

/** Power cables and ammonia lines along the truss, sized segment by segment by the model. */
export function Lines({ r, comX, width, installed=r.modules.length }: { r: AssemblyResult; comX: number; width: number; installed?:number }) {
  const {h,pitch,segments} = serviceLayout(r,width);
  const wirePitch = Math.max(0.115,...segments.map(s=>s.cable*Math.SQRT2+0.05));
  const mounted = new Set(installationOrder(r).slice(0,installed));
  const live = (i: number) => mounted.has(i) && mounted.has(i+1);
  return (
    <group>
      {segments.map((s, i) => {
        if (!live(i)) return null;
        const y0 = comX - s.x0, y1 = comX - s.x1;
        const { mm2, cable:rc, pipe:rp } = s;
        const lbl = `${power(s.power_kw)} · ${fmt(mm2, 0)} mm² · ${power(s.heat_kw)} ${tr("of heat", "de chaleur")} · ⌀ ${fmt(s.bore_mm, 0)} mm`;
        return (
          <Hov key={i} k="lines" extra={lbl}>
            {s.power_kw > 0.5 && <>
              <Rod k="lines" look="harnessOrange" a={[-h, y0, -h]} b={[-h, y1, -h]} r={rc/Math.SQRT2}/>
              <Rod k="lines" look="harness" a={[-h, y0, -h+wirePitch]} b={[-h, y1, -h+wirePitch]} r={rc/Math.SQRT2}/>
            </>}
            {s.heat_kw > 0.5 ? (
              <>
                <Rod k="lines" look="coldBlue" a={[h, y0, -h]} b={[h, y1, -h]} r={rp} />
                <Rod k="lines" look="hotRed" a={[h, y0, -h + pitch]} b={[h, y1, -h + pitch]} r={rp} />
              </>
            ) : null}
            {Math.abs(y1-y0)>0.25 && Array.from({length:Math.ceil(Math.abs(y1-y0)/4)},(_,j) =>
              <group key={j} position={[0,y0+(y1-y0)*(j+0.5)/Math.ceil(Math.abs(y1-y0)/4),0]}>
                {s.heat_kw>0.5 && <>
                  <Box k="lines" look="aluminium" size={[0.34,0.06,0.36+pitch]} position={[h+0.11,0,-h+pitch/2-0.1]}/>
                  {[0,pitch].map(z => <group key={z} position={[h,0,-h+z]}>
                    <Cyl k="lines" look="steel" r={rp+.014} h={.14}/>
                    <Cyl k="lines" look="satin" r={rp+.021} h={.084} seg={8}/>
                  </group>)}
                </>}
                {s.power_kw>0.5 && <>
                  <Rod k="lines" look="steel" a={[-width/2,0,-width/2]} b={[-h,0,-h]} r={0.045}/>
                  <Box k="lines" look="anodised" size={[rc*1.6+0.04,0.062,wirePitch+rc*1.6+0.04]}
                    position={[-h,0,-h+wirePitch/2]}/>
                </>}
              </group>)}
          </Hov>
        );
      })}
      {r.modules.map((m,i) => {
        if (!mounted.has(i)) return null;
        const adjacent = [i-1,i].filter(live).map(j=>segments[j]);
        const power=m.gen_kw+m.use_kw>0 && adjacent.some(s=>s.power_kw>0.5);
        const heat=m.heat_kw+m.reject_kw>0 && adjacent.some(s=>s.heat_kw>0.5);
        const services = [
          {service:"power", x:-h, z:-h, port:-0.42, active:power},
          {service:"return", x:-h, z:-h+wirePitch, port:-0.23, active:power},
          {service:"supply", x:h, z:-h, port:0.19, active:heat},
          {service:"hot", x:h, z:-h+pitch, port:0.42, active:heat},
        ] as const;
        const pallet = m.mount==="truss";
        const face = m.side*(width/2+(pallet?PALLET_GAP:ADAPTER));
        const neck = m.side*(width/2-0.085);
        const panel = m.kind==="cell" ? 0.79 : 1.07;
        const runs:Run[]=[];
        services.forEach(({service,x,z,port,active},k)=>{
          if(!active) return;
          const y = (k-1.5)*0.158;
          const portZ = pallet?port:panel;
          runs.push({service,radius:k<2?0.027:0.032,start:"tap",end:"plug",bend:0.105,spacing:0.9,
            points:[[x,0,z],[x+(neck-x)*0.42,y,z],[neck,y,z],[neck,y,portZ],[face,y,portZ]]});
        });
        if(!runs.length) return null;
        return <Hov key={m.uid} k="lines" extra={kindName(m.kind)} position={[0,comX-m.x_m,0]}>
          {!pallet && <Box k="lines" look="anodised" size={[0.14,0.68,0.27]} position={[face+m.side*0.07,0,panel]}/>}
          <Harness k="lines" runs={runs}/>
        </Hov>;
      })}
    </group>
  );
}

interface Hover { extra: string; scope: string | null; x: number; y: number }

// Distant view uses the very same module centres, deployed dimensions, mast
// offsets and face orientations. It never mounts the internals or hinge meshes.
const DetailModule = memo(ModuleModel);
const DetailLines = memo(Lines);
const openHull = () => new THREE.CylinderGeometry(1,1,1,12,1,true,Math.PI/4,Math.PI*1.5);
const OverviewModule = memo(function OverviewModule({ cutaway, m, width, yC }: { cutaway: boolean; m: ModuleResult; width: number; yC: number }) {
  const r = m.body_radius_m, len = m.body_len_m;
  const root = width / 2 + WING_MAST;
  const solar = m.kind === "power";
  const l = m.wing_len_m, w = m.wing_width_m;
  const isPallet = m.mount === "truss";
  const x = m.side * (width / 2 + (isPallet ? PALLET_GAP + r : ADAPTER + len / 2));
  return (
    <KitScope value={m.uid}>
      <Hov k="structure" extra={kindName(m.kind)} position={[0, yC, 0]}>
        {isPallet ? (
          <Box k="structure" look={solar ? "whitePaint" : "aluminium"} position={[x-m.side*PALLET_GAP/2,0,0]} size={[2*r+PALLET_GAP,len,width*0.96]} />
        ) : (
          <>
            <group position={[x,0,0]} rotation={[0,0,-m.side*Math.PI/2]}>
              {cutaway && m.kind==="compute" ? (
                <>
                  <Unit k="structure" look="whitePaint" geoKey="station-open" make={openHull} scale={[r,len,r]}/>
                  <ComputeFar r={r} len={len}/>
                </>
              ) : <Cyl k="structure" look="whitePaint" r={r} h={len} seg={12}/>}
            </group>
            <Box k="structure" look="aluminium" size={[ADAPTER,r,r]} position={[m.side*(width+ADAPTER)/2,0,0]} />
          </>
        )}
        {Array.from({ length: m.wing_pairs }, (_, j) => (
          <group key={j} position={[0,wingStation(j,m.wing_pairs,w),0]}>
            <Box k="structure" look="aluminium" size={[0.38,0.38,2*(root+0.6)]} />
            {[-1,1].map(side => {
              const z = side * (root + (solar ? DRIVE_OFFSET+0.35 : 0.6) + l/2);
              return solar ? (
                <group key={side} position={[0,0,z]}>
                  <Plane k="solar" look="solarOverview" size={[l,w]} rotation={[0,Math.PI/2,0]} repeat={[l,w]} />
                  <Plane k="solar" look="solarBack" size={[l,w]} rotation={[0,-Math.PI/2,0]} repeat={[l,w]} />
                </group>
              ) : (
                <Box key={side} k="radiators" look="whitePaint" size={[w,0.035,l]} position={[0,0,z]} />
              );
            })}
          </group>
        ))}
      </Hov>
    </KitScope>
  );
});

// Camera distances in truss space include both wing tips. Hysteresis avoids
// repeatedly mounting equipment at the boundary. Admit one module per tick.
function useTrussDetail(r: AssemblyResult, enabled: boolean) {
  const root = useRef<THREE.Group>(null);
  const local = useMemo(() => new THREE.Vector3(), []);
  const elapsed = useRef(0);
  const [detail, setDetail] = useState<number[]>([]);
  useFrame(({camera}, dt) => {
    const group = root.current;
    if (!enabled || !group || (elapsed.current += dt) < 0.15) return;
    elapsed.current = 0;
    for (let parent: THREE.Object3D | null = group; parent; parent = parent.parent) if (!parent.visible) return;
    group.worldToLocal(local.copy(camera.position));
    const near: {i: number; d: number}[] = [];
    r.modules.forEach((m, i) => {
      const dx = Math.max(0, Math.abs(local.x) - Math.max(m.body_len_m, m.wing_width_m));
      const dy = Math.max(0, Math.abs(local.y - (r.com.x - m.x_m)) - Math.max(m.body_len_m/2, m.wing_pairs*(m.wing_width_m+1)/2));
      const dz = Math.max(0, Math.abs(local.z) - m.wing_len_m - WING_MAST - 2);
      const d = dx*dx + dy*dy + dz*dz;
      if (d < (detail.includes(i) ? 135 : 105) ** 2) near.push({i,d});
    });
    const wanted = near.sort((a,b) => a.d-b.d).slice(0,6).map(x=>x.i);
    const next = detail.filter(i => wanted.includes(i));
    const add = wanted.find(i => !detail.includes(i));
    if (add !== undefined) next.push(add);
    if (add !== undefined || next.length !== detail.length) setDetail(next);
  });
  return {root, detail};
}

/** One truss with its lines and modules, in the truss frame (core at the origin). */
export function TrussBody({ a, r, cutaway=false, installed=r.modules.length, adaptive=false, showEva=false }: { showEva?:boolean; adaptive?:boolean; a: Assembly; r: AssemblyResult; cutaway?:boolean; installed?:number }) {
  const truss = catalog.assembly.trusses.find((t) => t.id === a.truss) ?? catalog.assembly.trusses[0];
  const comX = r.com.x;
  const { root, detail } = useTrussDetail(r, adaptive);
  const Spine = adaptive ? AdaptiveTruss : Truss;
  const mounted=useMemo(()=>new Map(installationOrder(r).slice(0,installed).map((id,i)=>[id,i])),[r,installed]);
  return (
    <group ref={root}>
      {cutaway && showEva && <Astronaut position={[truss.width_m/2,coreYOf(r),truss.width_m/2]}/>}
      <ServiceLamps x={truss.width_m/2+.065} y={r.length_m/2} z={truss.width_m/2+.065}
        offset={comX-r.length_m/2} rows={Math.min(32, Math.max(2, 1 + Math.round(r.length_m/truss.bay_m)))} />
      {/* truss coordinate s maps to y = comX - s, so its middle sits at comX - L/2 */}
      <Hov k="truss" extra={`${truss.name} · ${fmt(r.length_m, 0)} m · ${mass(r.mass.truss)}`} position={[0, comX - r.length_m / 2, 0]}>
        <Spine length={r.length_m} width={truss.width_m} bay={truss.bay_m} odMm={truss.longeron_od_mm} look={truss.id === "iss_its" ? "aluminium" : "carbon"} />
      </Hov>
      {(!adaptive || detail.length > 0) && <Install start={0.92} end={0.95} offset={[0,0,0]}><DetailLines r={r} comX={comX} width={truss.width_m} installed={installed}/></Install>}
      {r.modules.map((m, i) => !mounted.has(i) ? null :
        <Install key={m.uid} {...docking(mounted.get(i)!,mounted.size,m.side,m.body_len_m)}>
        {adaptive && !detail.includes(i) && m.kind === "cell" ? (
          <CellOverview key={m.uid} a={a} def={a.modules[i]} m={m} width={truss.width_m} yC={comX-m.x_m}/>
        ) : adaptive && !detail.includes(i) && m.kind !== "comms" ? (
          <OverviewModule cutaway={cutaway} key={m.uid} m={m} width={truss.width_m} yC={comX - m.x_m} />
        ) : (
          <DetailModule cutaway={cutaway} key={m.uid} def={a.modules[i]} m={m} a={a} yC={comX - m.x_m} width={truss.width_m} />
        )}</Install>)}
    </group>
  );
}

const coreYOf = (r: AssemblyResult) => {
  const core = r.modules.find((m) => m.kind === "core");
  return core ? r.com.x - core.x_m : 0;
};

const NO_MORE: { a: Assembly; r: AssemblyResult }[] = [];

export function StationHardware({items,pitch,cutaway=false}: {
  items: typeof NO_MORE; pitch:number; cutaway?:boolean;
}) {
  const { a } = items[0];
  const truss = catalog.assembly.trusses.find(t => t.id===a.truss) ?? catalog.assembly.trusses[0];
  const inertial = (a.attitude ?? "tea") === "tea";
  const h = truss.width_m/2;
  const n = items.length;
  return <group name="StationHardware" rotation={inertial ? [Math.PI/2,0,0] : [0,0,0]}>
    {items.map((it,i) => (
      <group key={i} position={[0,-coreYOf(it.r),(i-(n-1)/2)*pitch]}>
        <TrussBody adaptive showEva={i===n-1} cutaway={cutaway} a={it.a} r={it.r}/>
      </group>
    ))}
    {crossBays(n,pitch,2*h).map(({z,length,shoe},i) =>
      <Hov key={i} k="truss" extra={tr("Cross truss and four-point joints","Traverse et jonctions à quatre points")} position={[0,0,z]}>
        <group rotation={[Math.PI/2,0,0]}>
          <AdaptiveTruss length={length} width={2*h} bay={truss.bay_m} odMm={truss.longeron_od_mm}
            look={truss.id==="iss_its" ? "aluminium" : "carbon"}/>
        </group>
        {[-1,1].map(end => <group key={end} position={[0,0,end*(length/2+shoe)]}>
          {[-1,1].map(x => [-1,1].map(y =>
            <group key={x+"_"+y} position={[x*h,y*h,0]}>
              <Box k="truss" look="anodised" size={[0.32,0.44,shoe*2]}/>
              <Cyl k="truss" look="aluminium" r={0.19} h={0.11} rotation={[Math.PI/2,0,0]} position={[0,0,-end*shoe]}/>
              <Rod k="truss" look="steel" r={0.048} a={[0,y*0.52,0]} b={[0,0,-end*0.62]}/>
            </group>))}
        </group>)}
      </Hov>)}
  </group>;
}

export default function Station3D({ a, r, more = NO_MORE, pitch = 0, hover, onHover, height = 560, fill = false, caption, scenario, flight }: {
  scenario?: Scenario; flight?: boolean;
  a: Assembly; r: AssemblyResult; hover: string | null; onHover: (uid: string | null) => void; height?: number; fill?: boolean;
  /** Further parallel trusses (same frame, side by side along the wings' axis) and their spacing. */
  more?: { a: Assembly; r: AssemblyResult }[]; pitch?: number;
  /** Replaces the default caption (fill mode). */
  caption?: React.ReactNode;
}) {
  const kit = useKit(hover);
  const [tip, setTip] = useState<Hover | null>(null);
  const [reset, setReset] = useState(0);
  const assembly=useAssemblyPlayback();
  const [cutaway,setCutaway] = useState(false);
  const [spin, setSpin] = useState(true);
  const truss = catalog.assembly.trusses.find((t) => t.id === a.truss) ?? catalog.assembly.trusses[0];
  const items = useMemo(() => [{ a, r }, ...more], [a, r, more]);
  const n = items.length;

  const reach = Math.max(10, ...r.modules.map((m) => m.wing_len_m + 2 * m.body_radius_m + truss.width_m)) + ((n - 1) * pitch) / 2;
  const size = Math.max(r.length_m / 2, reach);

  // Gravity gradient: the truss hangs towards the Earth (-Y). Inertial: it lies along the track (Z).
  const inertial = (a.attitude ?? "tea") === "tea";
  // Every truss is placed with its core at the origin, so the cores line up on the cross truss;
  // the camera aims at the middle of the trusses.
  const midY = items.reduce((s, it) => s + (it.r.modules.find((m) => m.kind === "core")?.x_m ?? it.r.com.x) - it.r.length_m / 2, 0) / n;
  const target: V3 = inertial ? [0, 0, midY] : [0, midY, 0];
  const api = useMemo<HoverApi>(() => ({
    enter: (_k, extra, e, scope) => { setTip({ extra, scope, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY }); onHover(scope); },
    leave: () => { setTip(null); onHover(null); },
  }), [onHover]);
  // The hardware tree is built once per design: hovering (tooltip, highlight) must not re-render
  // tens of thousands of pieces.
  const body = useMemo(() => <StationHardware items={items} pitch={pitch} cutaway={cutaway}/>, [items,pitch,cutaway]);
  const cutButton = <button className="btn btn-ghost btn-sm" aria-pressed={cutaway} onClick={() => setCutaway(v=>!v)}>
    {cutaway ? tr("Exterior","Extérieur") : tr("Cutaway","Vue en coupe")}
  </button>;
  const tipModule = tip?.scope ? items.flatMap((x) => x.r.modules).find((m) => m.uid === tip.scope) : null;
  return (
    <div className={`as-3d ${fill ? "fill" : ""}`} style={{ height: fill ? "100%" : height }}>
      <ShipLayer size={size} reset={reset} dir={inertial ? [0.8, 0.45, 0.4] : [0.7, 0.39, 0.67]} distance={Math.max(60, reach * 3.2, Math.max(...items.map((it) => it.r.length_m)) * 2)} target={target} spin={spin} onStart={() => setSpin(false)}>
        <KitProvider value={kit}>
          <HoverProvider value={api}>
            <Batch enter={api.enter} leave={api.leave}>
            <PlaybackRoot timeline={assembly.timeline}>{body}</PlaybackRoot>
            </Batch>
          </HoverProvider>
        </KitProvider>
        <FleetBeams scenario={scenario} size={size} />
        {!flight && <KeyFly scale={size} />}
      </ShipLayer>
      {tip ? (
        <div className="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
          {tipModule ? <><b>{kindName(tipModule.kind)}</b> · {mass(tipModule.mass_kg)}<div className="muted">{tip.extra}</div></> : <b>{tip.extra}</b>}
        </div>
      ) : null}
      {fill ? (
        <>
          <div className="overlay tr">
            {cutButton} {assembly.button} <button className="btn btn-ghost btn-sm" onClick={() => setReset((n) => n + 1)}>{tr("Recenter", "Recentrer")}</button>
            <GraphicsHud fly />
          </div>
          <div className="overlay">
            {caption ?? <>
            <b>{tr("Real size.", "Taille réelle.")}</b>{" "}
            {inertial
              ? tr("The truss lies along the track, Earth below.", "La poutre suit la trajectoire, la Terre est en dessous.")
              : tr("The truss hangs towards the Earth (gravity gradient).", "La poutre pointe vers la Terre par gradient de gravité.")}
            <div className="muted">{tr("Power and radiator segments are bolted on the truss, their wings on masts; compute, core and laser modules dock beside it. Editing keeps your view.", "Les segments d'énergie et de radiateurs sont boulonnés sur la poutre, leurs ailes sur des mâts ; les modules de calcul, cœur et laser s'amarrent à côté. Modifier garde votre vue.")}</div>
            </>}
          </div>
        </>
      ) : (
        <div className="as-3d-bar">
          {cutButton} {assembly.button} <button className="btn btn-ghost btn-sm" onClick={() => setReset((n) => n + 1)}>{tr("Recenter", "Recentrer")}</button>
          <div className="as-3d-hud"><GraphicsHud fly /></div>
          <span>{tr("Real size. Sun from the right, Earth below. Drag to turn, scroll to zoom: editing the satellite keeps your view.", "Taille réelle. Soleil à droite, Terre en dessous. Glissez pour tourner, molette pour zoomer : modifier la station garde votre vue.")}</span>
        </div>
      )}
    </div>
  );
}

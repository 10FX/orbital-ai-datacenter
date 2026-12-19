// The assembled station in 3D, at real size and rebuilt live from the model.
// Frame (as on the satellite view): sun along +X, along-track Z, Earth along -Y. The truss
// points at the Earth (gravity-gradient attitude), modules hang on either side of it (±X),
// solar wings open along the track facing the sun, radiator wings open edge-on to it.
import { Detailed } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { memo, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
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
import { Batch } from "../components/hardware/batch";
import { BatteryOru, Box, Copv, Cyl, Plane, Unit, Gyro, HallThruster, Hov, HoverProvider, LaserTerminal, PowerBox, PumpPackage, RackField, RadiatorWing, Rack, Rod, Sada, SolarWing, type HoverApi } from "../components/hardware/parts";
import { SatelliteHardware, satLayout } from "../components/hardware/Satellite";
import { ADAPTER, DRIVE_OFFSET, PALLET_GAP, palletLayout, serviceLayout, wingStation } from "./interfaces";
import { BerthingPort, PalletRails, WingMount } from "./Mounts";
import { cellDesign, WING_MAST, type Assembly, type AssemblyResult, type ModuleResult, type StationModule } from "./model";

type V3 = [number, number, number];


/** Truss members as one instanced mesh: four longerons, a square batten every bay, one diagonal per face per bay. */
export function Truss({ length, width, bay, odMm, look }: { length: number; width: number; bay: number; odMm: number; look: "carbon" | "aluminium" }) {
  const m = useMat("truss", look);
  const fit = useMat("truss", "aluminium");
  const geo = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 8), []);
  const nodeGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const { mats, nodes, sleeves } = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    const nodes: THREE.Matrix4[] = [];
    const h = width / 2;
    const n = Math.max(1, Math.round(length / bay));
    const step = length / n;
    const corner: [number, number][] = [[-h, -h], [h, -h], [h, h], [-h, h]];
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = b.clone().sub(a);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
      out.push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(r, d.length(), r)));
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
    return { mats: out, nodes, sleeves };
  }, [length, width, bay, odMm]);
  const fill = (list: THREE.Matrix4[]) => (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    list.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  return (
    <>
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
      {/* Dished end bulkheads, as on pressurised modules. */}
      {[-1, 1].map((s) => (
        <group key={`b${s}`} position={[0, (s * len) / 2, 0]} scale={[1, s < 0 ? 0.012 : 0.16, 1]}>
          <Bulkhead r={r} />
        </group>
      ))}
    </group>
  );
}
export function Bulkhead({ r }: { r: number }) {
  const m = useMat("shell", "mliSilver", [6, 2]);
  return (
    <mesh material={m}>
      <sphereGeometry args={[r, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
    </mesh>
  );
}
export function Ring({ r }: { r: number }) {
  const m = useMat("shell", "aluminium");
  return (
    <mesh material={m}>
      <torusGeometry args={[r, 0.08, 8, 48]} />
    </mesh>
  );
}

/**
 * Real NVL72 racks inside the shell, lying radially like spokes: depth along the module axis,
 * height towards the shell, two layers back to back, slice after slice (nobody walks in there).
 */
export function ComputeInside({ r, len, gpus, perRack }: { r: number; len: number; gpus: number; perRack: number }) {
  const racks = Math.max(1, Math.ceil(gpus / perRack));
  const H = rackHeight(Math.min(gpus, perRack), perRack);
  const { chord, across, perSlice } = rackBay(r, racks, H);
  const slices = Math.max(1, Math.floor((len - 0.15) / (RACK.d + 0.1)));
  const fit = Math.min(racks, perSlice * slices);
  const pos: { p: V3; up: 1 | -1 }[] = [];
  for (let k = 0; k < fit; k++) {
    const sl = Math.floor(k / perSlice), j = k % perSlice;
    const up = j % 2 === 0 ? 1 : -1;
    const col = Math.floor(j / 2);
    const x = (col - (across - 1) / 2) * (RACK.w + 0.05);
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
  const far = Math.max(60, len * 6, m.wing_len_m * 2);
  const cmgN = Math.min(24, Math.round(m.cmg_nms / catalog.adcs.find((c) => c.id === "cmg_large")!.momentum_nms));
  const islN = Math.min(24, def.isl_count ?? 4);

  // Self-contained cell: the whole satellite, beside the truss.
  if (cell) {
    const L = satLayout(cell, cellDesign(def, a));
    const cx = m.side * (width / 2 + L.hx + ADAPTER);
    return (
      <KitScope value={def.uid}>
        <group position={[cx, yC, 0]}>
          <Detailed distances={[0, Math.max(150, L.radius * 4)]}>
            <SatelliteHardware s={cell} design={cellDesign(def, a)} />
            <CellFar s={cell} />
          </Detailed>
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
          {def.kind === "power" ? (
            <group position={[m.side * (depth / 2 + 0.30), len / 2 - 0.54, 0]} rotation={[0,m.side*Math.PI/2,0]}>
              <PowerBox size={[1.2, 0.8, 0.6]} extra={`${tr("power distribution", "distribution d'énergie")} · ${power(m.gen_kw)}`} />
            </group>
          ) : (
            <group position={[m.side * (depth / 2 + 0.06), 0, 0]} rotation={[0, 0, -m.side * Math.PI / 2]}>
              <PumpPackage extra={tr("pump package", "groupe de pompage")} />
            </group>
          )}
        </group>
        {/* Distribution runs follow the inner faces of the two longitudinal
            beams. Both ends of every mast connect back to the pallet. */}
        {[-1,1].map(s => <Hov key={s} k={def.kind==="power"?"pmad":"thermal_loop"} extra={kName}>
          {[-1,1].map(t => {
            const look = def.kind==="power" ? (t>0?"harnessOrange":"harness") : (t>0?"hotRed":"coldBlue");
            const z = s*(width/2-0.18), x = t*0.19;
            return <group key={t}>
              <Rod k="lines" look={look} a={[x,yC+pairY(0)-0.25,z]} b={[x,yC+pairY(pairs-1)+0.25,z]} r={0.042}/>
              <Rod k="lines" look={look} a={[x,yC+t*0.12,z]} b={[m.side*(width/2+PALLET_GAP),yC+t*0.12,z]} r={0.042}/>
              {Array.from({length:pairs},(_,j)=>
                <Rod key={j} k="lines" look={look} a={[x,yC+pairY(j)+t*0.2,z]} b={[0,yC+pairY(j)+t*0.2,s*width/2]} r={0.038}/>)}
            </group>;
          })}
        </Hov>)}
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
          <Detailed distances={[0, far]}>
            <ComputeInside r={r} len={len} gpus={m.gpus} perRack={gpu.gpus_per_rack} />
            <ComputeFar r={r} len={len} />
          </Detailed>
        ) : null}
        {def.kind === "core" ? (
          <>
            {cutaway && <Cyl k="structure" look="aluminium" r={r-0.06} h={0.08} position={[0,-len/2+0.26,0]}/>}
            {cutaway && Array.from({ length: cmgN }, (_, i) => {
              const perDeck = Math.max(1, Math.floor((2 * Math.PI * (r - 1)) / 1.5));
              const d = Math.floor(i / perDeck), k = i % perDeck;
              const ang = (k / Math.min(perDeck, cmgN)) * Math.PI * 2;
              return (
                <group key={i} position={[Math.sin(ang) * (r - 1.1), -len / 2 + 0.3 + d * 1.6, Math.cos(ang) * (r - 1.1)]} rotation={[0, ang, 0]}>
                  <Gyro kind="cmg" extra={tr(`${cmgN} control moment gyroscopes`, `${cmgN} gyroscopes`)} />
                </group>
              );
            })}
            <group position={[0, 0, 0]}>
              <Copv d={0.7} l={1.8} extra={tr("argon tanks", "réservoirs d'argon")} />
            </group>
            {Array.from({ length: Math.min(8, def.thrusters ?? 2) }, (_, i) => (
              <group key={i} position={[((i % 2) - 0.5) * r, len / 2 - 0.4 - Math.floor(i / 2) * 0.6, -r - 0.32]} rotation={[-Math.PI / 2, 0, 0]}>
                <Box k="structure" look="anodised" size={[0.4,0.14,0.4]} position={[0,-0.275,0]}/>
                {[-1,1].map(s => <Cyl key={s} k="structure" look="steel" r={0.06} h={0.68} position={[s*0.12,-0.66,0]}/>)}
                <HallThruster extra={tr("Hall thrusters for reboost", "propulseurs Hall pour la remontée")} />
              </group>
            ))}
          </>
        ) : null}
        {def.kind === "comms" && <Ring r={r}/>}
        {def.kind === "comms" ? (
          Array.from({ length: islN }, (_, i) => {
            const ang = (i / islN) * Math.PI * 2;
            return (
              <group key={i} position={[Math.sin(ang) * r, 0, Math.cos(ang) * r]} rotation={[0, ang, 0]}>
                <group rotation={[Math.PI / 2, 0, 0]}>
                  <Cyl k="structure" look="anodised" r={0.2} h={0.12} position={[0,0.04,0]}/>
                  <group position={[0,0.1,0]}>
                  <group name="isl-aperture" position={[0, (isl.dims_m?.[2] ?? 0.47) * 0.72, Math.min(isl.dims_m?.[0] ?? 0.31, isl.dims_m?.[1] ?? 0.29) * 0.88]} />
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

/** A cell far away: bus, wings and radiators as plain boards. */
function CellFar({ s }: { s: NonNullable<ReturnType<typeof evaluateSatellite>> }) {
  const g = s.geometry;
  return (
    <group>
      <Box k="compute" look="mli" size={[2, 3, 3]} />
      <Box k="solar" look="solarCells" size={[0.05, g.wing_width_m, g.wing_length_m * 2 + 4]} repeat={[g.wing_length_m, g.wing_width_m]} />
      <Box k="radiators" look="radiatorPanel" size={[g.rad_width_m, g.rad_length_m * 2 + 3, 0.05]} />
    </group>
  );
}

const KIND_FR: Record<string, string> = { compute: "Module de calcul", power: "Module d'énergie", radiator: "Module radiateurs", core: "Module cœur", comms: "Module liens laser", cell: "Cellule autonome" };
const KIND_EN: Record<string, string> = { compute: "Compute module", power: "Power module", radiator: "Radiator module", core: "Core module", comms: "Laser-link module", cell: "Self-contained cell" };
const kindName = (k: string) => (isFr() ? KIND_FR : KIND_EN)[k];

/** Power cables and ammonia lines along the truss, sized segment by segment by the model. */
export function Lines({ r, comX, width, installed=r.modules.length }: { r: AssemblyResult; comX: number; width: number; installed?:number }) {
  const {h,pitch,segments} = serviceLayout(r,width);
  return (
    <group>
      {segments.map((s, i) => {
        const y0 = comX - s.x0, y1 = comX - s.x1;
        const { mm2, cable:rc, pipe:rp } = s;
        const lbl = `${power(s.power_kw)} · ${fmt(mm2, 0)} mm² · ${power(s.heat_kw)} ${tr("of heat", "de chaleur")} · ⌀ ${fmt(s.bore_mm, 0)} mm`;
        return (
          <Hov key={i} k="lines" extra={lbl}>
            {s.power_kw > 0.5 ? <Rod k="lines" look="harnessOrange" a={[-h, y0, -h]} b={[-h, y1, -h]} r={rc} /> : null}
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
                  {[0,pitch].map(z => <Cyl key={z} k="lines" look="steel" r={rp+0.014} h={0.1} position={[h,0,-h+z]}/>)}
                </>}
                {s.power_kw>0.5 && <Rod k="lines" look="steel" a={[-width/2,0,-width/2]} b={[-h,0,-h]} r={0.045}/>}
              </group>)}
          </Hov>
        );
      })}
      {r.modules.slice(0,installed).map((m,i) => {
        const adjacent = [segments[i-1],segments[i]].filter(Boolean);
        const services = [
          {look:"harnessOrange", x:-h, z:-h, port:-0.32, active: m.gen_kw+m.use_kw>0 && adjacent.some(s=>s.power_kw>0.5)},
          {look:"coldBlue", x:h, z:-h, port:0.19, active: m.heat_kw+m.reject_kw>0 && adjacent.some(s=>s.heat_kw>0.5)},
          {look:"hotRed", x:h, z:-h+pitch, port:0.42, active: m.heat_kw+m.reject_kw>0 && adjacent.some(s=>s.heat_kw>0.5)},
        ] as const;
        const face = m.side * (width/2 + (m.mount==="truss"?PALLET_GAP:0));
        return <Hov key={m.uid} k="lines" extra={kindName(m.kind)} position={[0,comX-m.x_m,0]}>
          {services.map(({look,x,z,port,active},k) => {
            if (!active) return null;
            const y = (k-1)*0.13;
            const neck = m.side*(width/2-0.22);
            return <group key={look}>
              <Rod k="lines" look={look} a={[x,0,z]} b={[neck,y,port]} r={0.038}/>
              <Rod k="lines" look={look} a={[neck,y,port]} b={[face+m.side*0.04,y,port]} r={0.038}/>
              <Rod k="lines" look="steel" a={[neck,y,port]} b={[neck+m.side*0.105,y,port]} r={0.062}/>
              <Cyl k="lines" look="anodised" r={0.073} h={0.078} position={[face,y,port]} rotation={[0,0,Math.PI/2]} seg={8}/>
            </group>;
          })}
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
          <Box k="structure" look={solar ? "whitePaint" : "aluminium"} position={[x,0,0]} size={[2*r,len,width*0.96]} />
        ) : (
          <>
            <group position={[x,0,0]} rotation={[0,0,-m.side*Math.PI/2]}>
              {cutaway ? (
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
export function TrussBody({ a, r, cutaway=false, installed=r.modules.length, adaptive=false }: { adaptive?:boolean; a: Assembly; r: AssemblyResult; cutaway?:boolean; installed?:number }) {
  const truss = catalog.assembly.trusses.find((t) => t.id === a.truss) ?? catalog.assembly.trusses[0];
  const comX = r.com.x;
  const { root, detail } = useTrussDetail(r, adaptive);
  const Spine = adaptive ? AdaptiveTruss : Truss;
  return (
    <group ref={root}>
      {/* truss coordinate s maps to y = comX - s, so its middle sits at comX - L/2 */}
      <Hov k="truss" extra={`${truss.name} · ${fmt(r.length_m, 0)} m · ${mass(r.mass.truss)}`} position={[0, comX - r.length_m / 2, 0]}>
        <Spine length={r.length_m} width={truss.width_m} bay={truss.bay_m} odMm={truss.longeron_od_mm} look={truss.id === "iss_its" ? "aluminium" : "carbon"} />
      </Hov>
      {(!adaptive || detail.length > 0) && <DetailLines r={r} comX={comX} width={truss.width_m} installed={installed}/>}
      {r.modules.slice(0,installed).map((m, i) =>
        adaptive && !detail.includes(i) && m.kind !== "comms" && m.kind !== "cell" ? (
          <OverviewModule cutaway={cutaway} key={m.uid} m={m} width={truss.width_m} yC={comX - m.x_m} />
        ) : (
          <DetailModule cutaway={cutaway} key={m.uid} def={a.modules[i]} m={m} a={a} yC={comX - m.x_m} width={truss.width_m} />
      ))}
    </group>
  );
}

const coreYOf = (r: AssemblyResult) => {
  const core = r.modules.find((m) => m.kind === "core");
  return core ? r.com.x - core.x_m : 0;
};

const NO_MORE: { a: Assembly; r: AssemblyResult }[] = [];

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
  const [cutaway,setCutaway] = useState(false);
  const [spin, setSpin] = useState(true);
  const truss = catalog.assembly.trusses.find((t) => t.id === a.truss) ?? catalog.assembly.trusses[0];
  const comX = r.com.x;
  const items = useMemo(() => [{ a, r }, ...more], [a, r, more]);
  const n = items.length;
  const zOf = (i: number) => (i - (n - 1) / 2) * pitch;
  const reach = Math.max(10, ...r.modules.map((m) => m.wing_len_m + 2 * m.body_radius_m + truss.width_m)) + ((n - 1) * pitch) / 2;
  const size = Math.max(r.length_m / 2, reach);
  void comX;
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
  const body = useMemo(() => (
            <group rotation={inertial ? [Math.PI / 2, 0, 0] : [0, 0, 0]}>
            {items.map((it, i) => (
              <group key={i} position={[0, -coreYOf(it.r), zOf(i)]}>
                <TrussBody adaptive cutaway={cutaway} a={it.a} r={it.r} />
              </group>
            ))}
            {n > 1 ? (
              <Hov k="truss" extra={tr(`Cross truss joining ${n} parallel trusses at their cores · ${fmt((n - 1) * pitch, 0)} m`, `Poutre transversale reliant ${n} poutres parallèles à leurs cœurs · ${fmt((n - 1) * pitch, 0)} m`)} position={[0, 0, 0]}>
                <group rotation={[Math.PI / 2, 0, 0]}>
                  <AdaptiveTruss length={(n - 1) * pitch} width={truss.width_m} bay={truss.bay_m} odMm={truss.longeron_od_mm} look={truss.id === "iss_its" ? "aluminium" : "carbon"} />
                </group>
              </Hov>
            ) : null}
            </group>
  ), [items, n, pitch, truss, inertial, cutaway]);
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
            {body}
            </Batch>
          </HoverProvider>
        </KitProvider>
        {scenario && <FleetBeams scenario={scenario} size={size} />}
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
            {cutButton} <button className="btn btn-ghost btn-sm" onClick={() => setReset((n) => n + 1)}>{tr("Recenter", "Recentrer")}</button>
            <GraphicsHud fly />
          </div>
          <div className="overlay">
            {caption ?? <>
            <b>{tr("Real size.", "Taille réelle.")}</b>{" "}
            {inertial
              ? tr("The truss lies along the track; sun from the right, Earth below.", "La poutre est dans le sens de la marche ; soleil à droite, Terre en dessous.")
              : tr("The truss hangs towards the Earth (gravity gradient); sun from the right.", "La poutre pend vers la Terre (gradient de gravité) ; soleil à droite.")}
            <div className="muted">{tr("Power and radiator segments are bolted on the truss, their wings on masts; compute, core and laser modules dock beside it. Editing keeps your view.", "Les segments d'énergie et de radiateurs sont boulonnés sur la poutre, leurs ailes sur des mâts ; les modules de calcul, cœur et laser s'amarrent à côté. Modifier garde votre vue.")}</div>
            </>}
          </div>
        </>
      ) : (
        <div className="as-3d-bar">
          {cutButton} <button className="btn btn-ghost btn-sm" onClick={() => setReset((n) => n + 1)}>{tr("Recenter", "Recentrer")}</button>
          <div className="as-3d-hud"><GraphicsHud fly /></div>
          <span>{tr("Real size. Sun from the right, Earth below. Drag to turn, scroll to zoom: editing the satellite keeps your view.", "Taille réelle. Soleil à droite, Terre en dessous. Glissez pour tourner, molette pour zoomer : modifier la station garde votre vue.")}</span>
        </div>
      )}
    </div>
  );
}

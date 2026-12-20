// Flight and datacenter hardware at real size, built from primitives so that every
// dimension follows the engine live (no downloaded meshes to rescale).
// Local frames are documented per part; all sizes in metres.
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CMG, CPU_PLATE, GPU_PLATE, GPUS_PER_TRAY, HALL, OPTICAL, RACK, RAD_SEGMENT, TRAY, U, rackRows, type Slot } from "./dims";
import { useMat, useScope, type LOOKS } from "./kit";
import { BatchedPiece, HovInfoContext, unitGeometry, useBatch, type HovInfo } from "./batch";
import { Model, KitPiece, usePart } from "./models";
import { Install } from "./AssemblyMotion";
import { mounts } from "./pointing";

type V3 = [number, number, number];

// ---------- hover ----------

export interface HoverApi { enter: (k: string, extra: string, e: ThreeEvent<PointerEvent>, scope: string | null) => void; leave: () => void }
const HoverContext = createContext<HoverApi | null>(null);
export const HoverProvider = HoverContext.Provider;

/**
 * Everything inside answers to the pointer as budget line `k`. `extra` may depend on the
 * instance under the pointer (instanced meshes: one text per rack, per cell...).
 */
export function Hov({ k, extra = "", children, ...g }: { k: string; extra?: string | ((instanceId?: number) => string); children: ReactNode; position?: V3; rotation?: V3; quaternion?: THREE.Quaternion }) {
  const api = useContext(HoverContext);
  const scope = useScope();
  const info = useMemo<HovInfo>(() => ({ k, extra, scope }), [k, extra, scope]);
  return (
    <group
      {...g}
      onPointerMove={(e) => { e.stopPropagation(); api?.enter(k, typeof extra === "function" ? extra(e.instanceId) : extra, e, scope); }}
      onPointerOut={() => api?.leave()}
    >
      <HovInfoContext.Provider value={info}>{children}</HovInfoContext.Provider>
    </group>
  );
}

// ---------- primitives ----------

type Look = keyof typeof LOOKS;

export function Box({ k, look, size, position, rotation, repeat }: { k: string; look: Look; size: V3; position?: V3; rotation?: V3; repeat?: [number, number] }) {
  const m = useMat(k, look, repeat);
  const batch = useBatch();
  if (batch) return <BatchedPiece store={batch} geo={unitGeometry("box", () => new THREE.BoxGeometry(1, 1, 1))} mat={m} position={position} rotation={rotation} scale={size} />;
  return (
    <mesh position={position} rotation={rotation} material={m}>
      <boxGeometry args={size} />
    </mesh>
  );
}

/** Flat rectangle (front face only), facing +Z before rotation. */
export function Plane({ k, look, size, position, rotation, repeat }: { k: string; look: Look; size: [number, number]; position?: V3; rotation?: V3; repeat?: [number, number] }) {
  const m = useMat(k, look, repeat);
  const batch = useBatch();
  if (batch) return <BatchedPiece store={batch} geo={unitGeometry("plane", () => new THREE.PlaneGeometry(1, 1))} mat={m} position={position} rotation={rotation} scale={[size[0], size[1], 1]} />;
  return (
    <mesh position={position} rotation={rotation} scale={[size[0], size[1], 1]} material={m}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}

/**
 * A shared unit geometry (made once by `make`, cached under `geoKey`), placed and scaled.
 * Batched like the other primitives.
 */
export function Unit({ k, look, geoKey, make, makeLo, position, rotation, scale, repeat }: { k: string; look: Look; geoKey: string; make: () => THREE.BufferGeometry; makeLo?: () => THREE.BufferGeometry; position?: V3; rotation?: V3; scale: V3; repeat?: [number, number] }) {
  const m = useMat(k, look, repeat);
  const batch = useBatch();
  const geo = unitGeometry(geoKey, make);
  const lo = makeLo ? unitGeometry(`${geoKey}|lo`, makeLo) : null;
  if (batch) return <BatchedPiece store={batch} geo={geo} lo={lo} mat={m} position={position} rotation={rotation} scale={scale} />;
  return <mesh geometry={geo} position={position} rotation={rotation} scale={scale} material={m} />;
}

/**
 * Unit solar blanket (1 x 1, facing +Z): a tensioned film is never perfectly flat. It bows
 * a few centimetres between its booms and ripples slightly, which breaks up the sun's glint
 * the way it does on real wings. `sign` flips the bow for the back face.
 */
function blanketGeometry(sign: number) {
  const g = new THREE.PlaneGeometry(1, 1, 18, 8);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const bow = 0.03 * (1 - 4 * y * y);
    const u = -sign*x; // back fabric is rotated 180 degrees relative to the cells
    const ripple = 0.0025 * Math.sin(y * Math.PI * 7 + 1.3) * Math.sin(u * Math.PI * 9) + 0.0015 * Math.sin(u * Math.PI * 13 + y * 4);
    p.setZ(i, sign * (bow + ripple));
  }
  g.computeVertexNormals();
  return g;
}

// Reinforced joins in a flexible blanket. Interpolate the actual bowed
// surface at panel boundaries so the strips do not float over the cells.
function blanketSeams(flat=false) {
  const film = blanketGeometry(1);
  const p = film.getAttribute("position");
  const vertices: number[] = [];
  const faces: number[] = [];
  function strip(start:number, step:number, count:number, across:number) {
    const base=vertices.length/3;
    for (let i=0;i<=count;i++) {
      const centre = start+i*step;
      for (const sign of [-1,1]) {
        const a = new THREE.Vector3().fromBufferAttribute(p,centre);
        const b = new THREE.Vector3().fromBufferAttribute(p,centre+sign*across);
        a.lerp(b,across===1 ? 0.016 : 0.018);
        vertices.push(a.x,a.y,(flat ? 0 : a.z)+0.001);
      }
      const j=base+2*i;
      if (i) faces.push(j-2,j-1,j,j,j-1,j+1);
    }
  }
  for (let col=3;col<18;col+=3) strip(col,19,8,1);
  for (let row=2;row<8;row+=2) strip(row*19,1,18,19);
  film.dispose();
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

const flatPlane = () => new THREE.PlaneGeometry(1, 1);
const hoseLoopLo = () => new THREE.TorusGeometry(1, 0.22, 3, 5, Math.PI).rotateZ(-Math.PI / 2);

/** Half loop of flex hose (unit radius, in the XY plane, bulging toward +X). */
function hoseLoopGeometry() {
  return new THREE.TorusGeometry(1, 0.22, 5, 10, Math.PI).rotateZ(-Math.PI / 2);
}

export function Cyl({ k, look, r, r2, h, position, rotation, seg = 20, open = false }: { k: string; look: Look; r: number; r2?: number; h: number; position?: V3; rotation?: V3; seg?: number; open?: boolean }) {
  const m = useMat(k, look);
  const batch = useBatch();
  if (batch && r > 0) {
    const ratio = Math.round(((r2 ?? r) / r) * 1000) / 1000;
    const geo = unitGeometry(`cyl|${seg}|${ratio}|${open}`, () => new THREE.CylinderGeometry(1, ratio, 1, seg, 1, open));
    return <BatchedPiece store={batch} geo={geo} mat={m} position={position} rotation={rotation} scale={[r, h, r]} />;
  }
  return (
    <mesh position={position} rotation={rotation} material={m}>
      <cylinderGeometry args={[r, r2 ?? r, h, seg, 1, open]} />
    </mesh>
  );
}

/** Any geometry with a kit material. */
export function Shape({ k, look, children, ...g }: { k: string; look: Look; children: ReactNode; position?: V3; rotation?: V3; scale?: V3 }) {
  const m = useMat(k, look);
  return <mesh {...g} material={m}>{children}</mesh>;
}

/** Rod between two points (booms, struts, hoses). */
export function Rod({ k, look, a, b, r }: { k: string; look: Look; a: V3; b: V3; r: number }) {
  const m = useMat(k, look);
  const { pos, quat, len } = useMemo(() => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    return { pos: va.add(vb).multiplyScalar(0.5), quat: q, len: d.length() };
  }, [a[0], a[1], a[2], b[0], b[1], b[2]]); // eslint-disable-line react-hooks/exhaustive-deps
  const batch = useBatch();
  if (len < 1e-4) return null;
  if (batch) return <BatchedPiece store={batch} geo={unitGeometry("rod", () => new THREE.CylinderGeometry(1, 1, 1, 10))} mat={m} position={pos} quaternion={quat} scale={[r, len, r]} />;
  return (
    <mesh position={pos} quaternion={quat} material={m}>
      <cylinderGeometry args={[r, r, len, 10]} />
    </mesh>
  );
}

/** Tube following a polyline with rounded corners (coolant lines, harnesses). */
export function Pipe({ k, look, points, r, bend = 0.25 }: { k: string; look: Look; points: V3[]; r: number; bend?: number }) {
  const m = useMat(k, look);
  const geo = useMemo(() => {
    const pts = points.map((p) => new THREE.Vector3(...p));
    const path = new THREE.CurvePath<THREE.Vector3>();
    let start = pts[0];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (i < pts.length - 1) {
        const inDir = p.clone().sub(pts[i - 1]);
        const outDir = pts[i + 1].clone().sub(p);
        const c = Math.min(bend, inDir.length() / 2, outDir.length() / 2);
        const a = p.clone().sub(inDir.normalize().multiplyScalar(c));
        const b = p.clone().add(outDir.normalize().multiplyScalar(c));
        if (a.distanceTo(start) > 1e-4) path.add(new THREE.LineCurve3(start, a));
        path.add(new THREE.QuadraticBezierCurve3(a, p, b));
        start = b;
      } else if (p.distanceTo(start) > 1e-4) path.add(new THREE.LineCurve3(start, p));
    }
    const len = path.getLength();
    return new THREE.TubeGeometry(path, Math.max(8, Math.min(400, Math.round(len * 6) + pts.length * 8)), r, 8, false);
  }, [JSON.stringify(points), r, bend]); // eslint-disable-line react-hooks/exhaustive-deps
  return <mesh geometry={geo} material={m} />;
}

// ---------- compute ----------

const SLOT_LOOK: Record<Exclude<Slot, "gap">, Look> = { compute: "trayCompute", switch: "traySwitch", power: "trayPower" };
const SLOT_KEY: Record<Exclude<Slot, "gap">, string> = { compute: "compute", switch: "host", power: "pmad" };

/** The same instance list drives a single rack and whole banks of racks. */
const SINGLE=[{p:[0,0,0] as V3}];
export function Rack({gpus,perRack,pull=false,extra}:{gpus:number;perRack:number;pull?:boolean;extra:string}){
  const drawer=rackRows(gpus,perRack).rows.find(s=>s.drawer);
  return <group name="GPU rack">
    <RackField racks={SINGLE} gpus={gpus} perRack={perRack} pull={pull} extra={()=>extra}/>
    {pull && drawer && <PulledTray y={drawer.y}/>}
  </group>;
}

type RackPiece={k:string;look:Look;kind:"box"|"cyl"|"face"|"steelwork"|"couplings";size:V3;pos:V3};
function rackPieces(gpus:number,perRack:number,pull:boolean):RackPiece[]{
  const {H,rows,pitch,pad}=rackRows(gpus,perRack);
  const hw=RACK.w/2,hd=RACK.d/2,face=0.04+TRAY.d/2,back=-hd+0.06;
  const out:RackPiece[]=[];
  const box=(k:string,look:Look,size:V3,pos:V3)=>out.push({k,look,kind:"box",size,pos});
  for(const s of [-1,1]){
    for(const z of [-1,1]){
      box("structure","anodised",[0.035,H,0.035],[s*(hw-0.018),H/2,z*(hd-0.018)]);
      for(const b of [0.034,H-0.034]){
        box("structure","steel",[0.058,0.065,0.08],[s*(hw-0.029),b,z*(hd-0.03)]);
      }
    }
    const panels=Math.max(1,Math.round(H/0.75));
    const dy=(H-0.1)/panels;
    for(let i=0;i<panels;i++)box("structure","rackSide",[0.013,dy-0.003,RACK.d-0.065],[s*(hw-0.0065),0.05+dy*(i+0.5),0]);
    box("structure","aluminium",[0.014,H-0.1,0.032],[s*(hw-0.021),H/2,hd-0.001]);
    box("structure","steel",[0.008,H-0.1,0.03],[s*(hw-0.007),H/2,hd-0.015]);
    box("structure","darkMetal",[RACK.w,0.05,RACK.d],[0,s<0?0.025:H-0.025,0]);
    if(pad>0.065){
      const cover=pad-0.054;
      box("structure","anodised",[0.532,cover,0.024],[0,s<0?0.052+cover/2:H-0.052-cover/2,face-0.012]);
      for(let j=1;j<Math.floor(cover/0.02);j++){
        box("structure","darkMetal",[0.476,0.009,0.009],[0,s<0?0.05+j*0.02:H-0.05-j*0.02,face+0.003]);
      }
    }
    out.push({k:"thermal_loop",look:s<0?"coldBlue":"hotRed",kind:"cyl",
      size:[0.022,H-0.08,0.022],pos:[s*(hw-0.07),H/2,back-0.02]});
    for(const y of [0.09,H-0.09]){
      out.push({k:"thermal_loop",look:"aluminium",kind:"cyl",size:[0.028,0.047,0.028],pos:[s*0.23,y,back-0.02]});
    }
  }
  const compute=rows.filter(s=>s.kind==="compute" || s.kind==="switch");
  const bottom=compute[0].y, top=compute.at(-1)!.y;
  if(rows.some(r=>r.kind==="switch")){
    for(const x of [-0.156,-0.064,0.064,0.156]){
      box("host","harness",[0.075,top-bottom+pitch,0.058],[x,(top+bottom)/2,back+0.009]);
      for(const sign of [-1,1]){
        box("host","steel",[0.004,top-bottom+pitch,0.006],[x+sign*0.033,(top+bottom)/2,back-0.022]);
      }
    }
  }
  box("pmad","copper",[0.025,H-0.2,0.08],[0,H/2,back-0.03]);
  rows.forEach(({kind,y,drawer})=>{
    if(kind==="gap"){
      box("structure","anodised",[TRAY.w,pitch*0.93,0.035],[0,y,face-0.02]);
      return;
    }
    if(kind!=="power") out.push({k:"thermal_loop",look:"steel",kind:"couplings",size:[1,1,1],pos:[0,y,0]});
    if(pull && drawer) return;
    const k=SLOT_KEY[kind],depth=TRAY.d;
    out.push({k,look:SLOT_LOOK[kind],kind:"face",size:[TRAY.w,pitch*0.94,depth],pos:[0,y,face-depth/2]});
    out.push({k,look:"aluminium",kind:"steelwork",size:[1,1,1],pos:[0,y,face]});
    if(kind==="power")box("pmad","copper",[0.034,0.014,0.045],[0,y,back+0.02]);
  });
  return out;
}

// Front-only UVs keep the LEDs and port labels off the lid and sidewalls.
const FACE=new THREE.BoxGeometry(1,1,1);
for(let i=0;i<FACE.attributes.uv.count;i++){
  if(FACE.attributes.normal.getZ(i)<0.99) FACE.attributes.uv.setXY(i,0.002,0.54);
}
function rowHardware(){
  const handles:THREE.BufferGeometry[]=[],couplers:THREE.BufferGeometry[]=[];
  for(const s of [-1,1]){
    handles.push(new THREE.BoxGeometry(0.009,0.028,0.006).translate(s*0.254,0,0.02));
    for(const t of [-1,1])handles.push(new THREE.BoxGeometry(0.009,0.005,0.021).translate(s*0.254,t*0.012,0.009));
    const barrel=new THREE.CylinderGeometry(0.008,0.008,0.06,8).rotateX(Math.PI/2);
    couplers.push(barrel.translate(s*0.23,0,-0.462));
    couplers.push(new THREE.CylinderGeometry(0.013,0.013,0.012,6).rotateX(Math.PI/2).translate(s*0.23,0,-0.456));
    couplers.push(new THREE.BoxGeometry(0.076,0.012,0.013).translate(s*0.058,0,-0.507));
  }
  return {steelwork:mergeGeometries(handles),couplings:mergeGeometries(couplers)};
}
const fittings=rowHardware();

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 16);

function PieceInstances({ k, look, geo, matrices, extra }: { k: string; look: Look; geo: THREE.BufferGeometry; matrices: THREE.Matrix4[]; extra: (id?: number) => string }) {
  const m = useMat(k, look);
  const detail=useRef<THREE.InstancedMesh|null>(null);
  const sphere=useMemo(()=>new THREE.Sphere(),[]);
  useFrame(({camera})=>{
    const mesh=detail.current;
    if(!mesh?.boundingSphere) return;
    sphere.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld);
    mesh.visible=sphere.distanceToPoint(camera.position)<(mesh.visible?13:10);
  });
  const ref = (mesh: THREE.InstancedMesh | null) => {
    if(geo===fittings.steelwork || geo===fittings.couplings)detail.current=mesh;
    if (!mesh) return;
    matrices.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  return (
    <Hov k={k} extra={extra}>
      <instancedMesh key={matrices.length} ref={ref} args={[geo, m, matrices.length]} />
    </Hov>
  );
}

/**
 * Many identical racks drawn as instanced meshes: one draw call per kind of piece (~15),
 * whatever the number of racks. Hover text per rack.
 */
export function RackField({ racks, gpus, perRack, extra, pull=false }: { pull?:boolean; racks: { p: V3; r?: V3 }[]; gpus: number; perRack: number; extra: (i: number) => string }) {
  const groups = useMemo(() => {
    const pieces = rackPieces(gpus, perRack, pull);
    const map = new Map<string, { k: string; look: Look; kind: RackPiece["kind"]; locals: THREE.Matrix4[] }>();
    for (const pc of pieces) {
      const key = `${pc.k}|${pc.look}|${pc.kind}`;
      if (!map.has(key)) map.set(key, { k: pc.k, look: pc.look, kind: pc.kind, locals: [] });
      map.get(key)!.locals.push(new THREE.Matrix4().compose(new THREE.Vector3(...pc.pos), new THREE.Quaternion(), new THREE.Vector3(...pc.size)));
    }
    const rackM = racks.map(({ p, r }) => new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(r ?? [0, 0, 0]))), new THREE.Vector3(1, 1, 1)));
    return [...map.values()].map((g) => ({
      ...g,
      per: g.locals.length,
      matrices: rackM.flatMap((R) => g.locals.map((l) => R.clone().multiply(l))),
    }));
  }, [racks, gpus, perRack,pull]);
  if (!racks.length) return null;
  return (
    <group>
      {groups.map((g) => (
        <PieceInstances key={`${g.k}|${g.look}|${g.kind}`} k={g.k} look={g.look} geo={g.kind==="box"?UNIT_BOX:g.kind==="cyl"?UNIT_CYL:g.kind==="face"?FACE:fittings[g.kind]} matrices={g.matrices} extra={(id) => extra(Math.floor((id ?? 0) / g.per))} />
      ))}
    </group>
  );
}

/** Many rods of one look as a single instanced mesh (coolant risers, truss members...). */
export function RodField({ k, look, rods, r, extra = "" }: { k: string; look: Look; rods: [V3, V3][]; r: number; extra?: string }) {
  const matrices = useMemo(() => rods.flatMap(([a, b]) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const len = d.length();
    if (len < 1e-4) return [];
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return [new THREE.Matrix4().compose(va.add(vb).multiplyScalar(0.5), q, new THREE.Vector3(r, len, r))];
  }), [rods, r]);
  if (!matrices.length) return null;
  return <PieceInstances k={k} look={look} geo={UNIT_CYL} matrices={matrices} extra={() => extra} />;
}

/** One compute tray slid 60 cm out, lid off: 4 GPU cold plates, 2 CPUs, coolant lines. */
function PulledTray({ y }: { y: number }) {
  const z0 = 0.6 + 0.04;
  return (
    <Install offset={[0,0,-0.6]} start={0.85} end={1} attached>
    <group position={[0, y, z0]}>
      {[-1,1].map(s=><Box key={s} k="structure" look="steel" size={[0.008,0.017,0.86]} position={[s*0.273,-0.009,-0.23]}/>)}
      <Model
        name="gputray"
        extra={{ compute: "1U compute tray, 4 GPUs at real size", host: "Host CPUs", thermal_loop: "Cold-plate loop", pmad: "Busbar clip" }}
        fallback={<PulledTrayPrim />}
      />
    </group>
    </Install>
  );
}

function PulledTrayPrim() {
  const gpuXs = [-0.17, -0.05, 0.07, 0.19].slice(0, GPUS_PER_TRAY);
  return (
    <group>
      <Hov k="compute" extra="1U compute tray, 4 GPUs at real size">
        <Box k="compute" look="aluminium" size={[TRAY.w, 0.004, TRAY.d]} position={[0, -U * 0.45, 0]} />
        <Box k="compute" look="trayCompute" size={[TRAY.w, U * 0.94, 0.012]} position={[0, 0, TRAY.d / 2]} />
        <Box k="compute" look="pcb" size={[TRAY.w - 0.04, 0.003, 0.62]} position={[0, -U * 0.4, 0.05]} />
        {gpuXs.map((x, i) => (
          <group key={i} position={[x, -U * 0.4 + GPU_PLATE.h / 2, 0.18]}>
            <Box k="compute" look="copper" size={[GPU_PLATE.w * 0.92, GPU_PLATE.h, GPU_PLATE.d]} />
            <Box k="compute" look="aluminium" size={[GPU_PLATE.w * 0.92, 0.004, GPU_PLATE.d * 0.6]} position={[0, GPU_PLATE.h / 2 + 0.002, 0]} />
          </group>
        ))}
      </Hov>
      <Hov k="host" extra="Host CPUs">
        {[-0.11, 0.13].map((x) => (
          <Box key={x} k="host" look="copper" size={[CPU_PLATE.w, CPU_PLATE.h, CPU_PLATE.d]} position={[x, -U * 0.4 + CPU_PLATE.h / 2, -0.06]} />
        ))}
      </Hov>
      <Hov k="thermal_loop" extra="Cold-plate loop">
        {gpuXs.map((x, i) => (
          <group key={i}>
            <Pipe k="thermal_loop" look="coldBlue" r={0.005} bend={0.03} points={[[x - 0.03, -0.005, 0.13], [x - 0.03, -0.005, -0.3], [-0.2, -0.005, -0.42]]} />
            <Pipe k="thermal_loop" look="hotRed" r={0.005} bend={0.03} points={[[x + 0.03, -0.005, 0.13], [x + 0.03, -0.005, -0.3], [0.2, -0.005, -0.42]]} />
          </group>
        ))}
      </Hov>
    </group>
  );
}

// ---------- power ----------

/**
 * Roll-out solar wing (ROSA/iROSA): a flexible blanket between two composite booms.
 * Root at the origin, unrolls along +Z; cells face +X (the sun).
 */
export function SolarWing({ length, width, extra }: { length: number; width: number; extra: string }) {
  const hw = width / 2;
  const boomR = Math.min(0.09, Math.max(0.035, length / 380));
  const z = 0.35 + length / 2;
  const by = hw + boomR + 0.02;
  // Tension cords from the blanket edge to the booms, every ~4 m (catenary edge support).
  const cords = Math.max(2, Math.round(length / 4));
  return (
    <Hov k="solar" extra={extra}>
      {/* blanket: cells toward the sun (+X), bare Kapton back; it bows slightly between the booms */}
      <Unit k="solar" look="solarCells" geoKey="blanket+" make={() => blanketGeometry(1)} makeLo={flatPlane} scale={[length, width, 1]} repeat={[length, width]} position={[0.004, 0, z]} rotation={[0, Math.PI / 2, 0]} />
      <Unit k="solar" look="solarBack" geoKey="blanket-" make={() => blanketGeometry(-1)} makeLo={flatPlane} scale={[length, width, 1]} repeat={[length, width]} position={[-0.004, 0, z]} rotation={[0, -Math.PI / 2, 0]} />
      {length>=5 && width>=2 && <Unit k="solar" look="blanketTape" geoKey="blanketSeams" make={blanketSeams} makeLo={() => blanketSeams(true)}
        scale={[length,width,1]} position={[0.004,0,z]} rotation={[0,Math.PI/2,0]}/>}
      {/* Root torque box, roller bearings, boom end fittings and tip clamps. */}
      <Cyl k="solar" look="anodised" r={0.145} h={0.14} rotation={[Math.PI/2,0,0]} position={[0,0,0.04]}/>
      {[-1,1].map(s => <group key={s}>
        <Box k="solar" look="anodised" size={[0.29,0.09,0.30]} position={[-0.06,s*hw,0.21]}/>
        <Cyl k="solar" look="steel" r={0.09} h={0.12} position={[-0.05,s*(hw+0.065),0.22]}/>
        <Box k="solar" look="whitePaint" size={[0.21,0.19,0.16]} position={[-0.01,s*by,length+0.42]}/>
        <Rod k="solar" look="aluminium" a={[-0.02,s*by,0.31]} b={[-0.02,s*by,0.52]} r={boomR+0.015}/>
        <Box k="solar" look="gold" size={[0.04,0.1,0.1]} position={[0.014,s*(hw-0.045),0.36]}/>
      </group>)}
      {/* The tip beam clamps the deployment harness and closes the gap to the film. */}
      <Box k="solar" look="blanketTape" size={[0.018,width,0.12]} position={[0,0,length+.376]}/>
      <Box k="solar" look="harnessOrange" size={[0.018,width,Math.min(.13,length*.04)]} position={[.007,0,.393]}/>
      {[-1,1].map(s=><group key={"pivot"+s}>
        <Cyl k="solar" look="anodised" r={.112} h={.04} position={[-.04,s*(by+.14),.12]}/>
        <Cyl k="solar" look="satin" r={.064} h={.047} position={[-.04,s*(by+.151),.12]}/>
        <Box k="solar" look="graphite" size={[.035,.13,.12]} position={[.095,s*by,.12]}/>
        <Rod k="solar" look="steel" a={[-.2,0,.12]} b={[-.036,s*by,.18]} r={.035}/>
        <Cyl k="solar" look="gold" r={.06} h={.032} position={[0,s*(by+.11),length+.44]}/>
      </group>)}
      {/* flat copper harness along both edges, carrying each string's current to the root */}
      {[-1, 1].map((s) => (
        <Box key={`h${s}`} k="solar" look="solarBusbar" size={[0.012, 0.07, length]} position={[0.01, s * (hw - 0.035), z]} />
      ))}
      {/* slit-tube composite booms, each with its deployment canister at the root */}
      {[-1, 1].map((s) => (
        <group key={`b${s}`}>
          <Rod k="solar" look="carbon" a={[-0.02, s * by, 0.1]} b={[-0.02, s * by, length + 0.45]} r={boomR} />
          <Box k="solar" look="aluminium" size={[0.26, 0.26, 0.42]} position={[-0.04, s * by, 0.12]} />
        </group>
      ))}
      {/* thin edge cords from the blanket to the booms */}
      {Array.from({ length: cords }, (_, i) => {
        const zz = 0.4 + ((i + 0.5) / cords) * length;
        return [-1, 1].map((s) => <Rod key={`c${i}${s}`} k="solar" look="steel" a={[0, s * (hw - 0.01), zz]} b={[-0.02, s * (by - boomR), zz]} r={0.004} />);
      })}
      {/* tip spreader bar, root canister (the rolled-up blanket's drum) and its mount */}
      <Rod k="solar" look="aluminium" a={[0, -by - 0.1, length + 0.44]} b={[0, by + 0.1, length + 0.44]} r={0.05} />
      <Rod k="solar" look="mliSilver" a={[-0.05, -hw - 0.05, 0.22]} b={[-0.05, hw + 0.05, 0.22]} r={0.13} />
      <Box k="solar" look="aluminium" size={[0.12, width + 0.3, 0.12]} position={[-0.2, 0, 0.12]} />
      <Box k="solar" look="harness" size={[0.04, width * 0.9, 0.03]} position={[-0.2, 0, 0.2]} />
    </Hov>
  );
}

/** Sada modelled in Blender (see models.tsx); primitives on Low and while loading. */
export function Sada({ r = 0.22 }: { r?: number }) {
  return <Model name="sada" extra={{ solar: "Solar array drive" }} scale={[r / 0.22, r / 0.22, 1]} fallback={<SadaPrim r={r} />} />;
}

/** Solar array drive (SADA): turns a wing about its root axis to track the sun. Along +Z. */
function SadaPrim({ r = 0.22 }: { r?: number }) {
  return (
    <Hov k="solar" extra="Solar array drive">
      <Cyl k="solar" look="aluminium" r={r} h={0.3} rotation={[Math.PI / 2, 0, 0]} />
      {[-1,1].map(side => <Cyl key={side} k="solar" look="steel" r={r*1.08} h={0.035}
        rotation={[Math.PI/2,0,0]} position={[0,0,side*0.15]}/>)}
      <Cyl k="solar" look="darkMetal" r={r * 0.6} h={0.42} rotation={[Math.PI / 2, 0, 0]} />
    </Hov>
  );
}

// Shared geometry for card frames on the avionics wall and the power pallet.
function CardFrame({size,power=false}:{size:V3;power?:boolean}){
  const [w,h,d]=size, k=power?"pmad":"avionics";
  const count=Math.max(3,Math.min(10,Math.round(w/.094)));
  const step=w*.92/count;
  return <>
    <Box k={k} look="graphite" size={[w*.976,h*.94,d*.95]}/>
    {Array.from({length:count},(_,i)=>
      <group key={i} position={[(i-(count-1)/2)*step,0,0]}>
        <Box k={k} look={i%2?"satin":"aluminium"} size={[step*.97,h*.97,d*.985]}/>
        <Plane k={k} look={power?"distCard":"obcCard"} size={[step*.91,h*.875]} position={[0,0,d*.494]}/>
        <Box k={k} look="steel" size={[step*.7,h*.024,d*.73]} position={[0,h*.49,0]}/>
      </group>)}
    {[-1,1].map(s=><group key={s}>
      <Box k={k} look="satin" size={[w*.043,h,d]} position={[s*w*.48,0,0]}/>
      <Box k={k} look="aluminium" size={[w+.018,.021,d]} position={[0,s*(h/2-.01),0]}/>
      {[-1,1].map(t=><Cyl key={t} k={k} look="steel" r={.009} h={d+.012}
        rotation={[Math.PI/2,0,0]} position={[s*w*.477,t*h*.438,0]} seg={6}/>)}
    </group>)}
  </>;
}

/** PMAD electronics with power terminals on the original cable axes. */
export function PowerBox({ size, extra }: { size: V3; extra: string }) {
  return (
    <Hov k="pmad" extra={extra}>
      <CardFrame size={size} power/>
      {[-1,1].map(s => <group key={s}>
        <Box k="pmad" look={s>0?"hotRed":"coldBlue"} size={[.096,.012,.09]} position={[s*size[0]*.3,size[1]/2+.005,0]}/>
        <Cyl k="pmad" look="steel" r={0.041} h={0.055} position={[s*size[0]*0.3,size[1]/2+0.02,0]} seg={8}/>
        <Cyl k="pmad" look="darkMetal" r={0.03} h={0.012} position={[s*size[0]*0.3,size[1]/2+0.05,0]}/>
      </group>)}
      <Box k="pmad" look="gold" size={[size[0] * 0.3, 0.04, 0.05]} position={[0, size[1] / 2 + 0.02, 0]} />
    </Hov>
  );
}

/** BatteryOru modelled in Blender (see models.tsx); primitives on Low and while loading. */
export function BatteryOru({ size, extra }: { size: V3; extra: string }) {
  return <Model name="battery" extra={{ battery: extra }} scale={[size[0] / 0.94, size[1] / 0.53, size[2] / 1.04]} fallback={<BatteryOruPrim size={size} extra={extra} />} />;
}

/** Battery ORU (ISS Li-ion format): case, two handles, gold connectors. Face +Z. */
function BatteryOruPrim({ size, extra }: { size: V3; extra: string }) {
  const [w, h, d] = size;
  return (
    <Hov k="battery" extra={extra}>
      <Box k="battery" look="batteryCase" size={size} />
      <Box k="battery" look="mliSilver" size={[w * 0.96, h * 0.9, 0.01]} position={[0, 0, d / 2 + 0.005]} repeat={[w, h]} />
      {[-1, 1].map((s) => (
        <Rod key={s} k="battery" look="steel" a={[s * w * 0.3, h * 0.25, d / 2 + 0.06]} b={[s * w * 0.3, -h * 0.25, d / 2 + 0.06]} r={0.012} />
      ))}
      {[-1,1].map(s=><Cyl key={"port"+s} k="battery" look="steel" r={0.034} h={d*0.053/1.04}
        position={[s*0.084,-0.105,d*0.5465/1.04]} rotation={[Math.PI/2,0,0]}/>)}
      <Box k="battery" look="gold" size={[0.12, 0.05, 0.05]} position={[0, h / 2 + 0.025, 0]} />
    </Hov>
  );
}

// ---------- heat ----------

/**
 * ISS-style radiator wing: hinged white panels (~2.9 m each) with embedded coolant tubes,
 * a scissor deployment arm on the back and flex hoses along the edges.
 * Root at the origin, deploys along +Y; panel normal ±Z (edge-on to the sun).
 */
export function RadiatorWing({ length, width, extra }: { length: number; width: number; extra: string }) {
  const n = Math.max(1, Math.round(length / RAD_SEGMENT));
  const seg = length / n;
  const gap = Math.min(0.1, seg * 0.04);
  const panel = useMat("radiators", "radiatorPanel", [width, seg - gap]);
  const rail = useMat("radiators", "aluminium");
  const fit = useMat("radiators", "darkMetal");
  const hw = width / 2;
  const y0 = 0.6;
  const ph = seg - gap;
  // One instance per panel carries its face sheet, edge rails, hinges and scissor pivots
  // (three materials, one draw each for the whole wing): a long wing has hundreds of panels.
  const panelGeo = useMemo(() => {
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const face = box(width, ph, 0.035, 0, 0, 0);
    const rails = mergeGeometries([-1,1].flatMap(s=>[
      box(.035,ph,.05,s*(hw+.0175),0,0),
      box(width,.044,.055,0,s*(ph/2-.022),0),
      box(.047,ph,.066,s*hw*.45,0,-.048),
      ...[-.32,0,.32].map(f=>box(.16,.058,.072,s*(hw+.018),ph*f,.024)),
    ]));
    const fittings = mergeGeometries([
      ...[-1,1].flatMap(s => [
        new THREE.CylinderGeometry(0.054,0.054,0.23,12).rotateZ(Math.PI/2).translate(s*(hw-0.25),-seg/2,-0.01),
        new THREE.CylinderGeometry(0.053,0.053,0.085,12).rotateX(Math.PI/2).translate(s*hw*0.45,-seg/2,-0.135),
        box(0.14,0.08,0.04,s*(hw+0.012),ph*0.35,0.026),
        box(0.14,0.08,0.04,s*(hw+0.012),-ph*0.35,0.026),
      ]),
      new THREE.CylinderGeometry(0.05,0.05,0.09,12).rotateX(Math.PI/2).translate(0,0,-0.13),
      ...[-1, 1].map((s) => box(0.16, 0.1, 0.07, s * (hw - 0.25), -ph / 2, -0.01)),
      ...[-1, 1].map((s) => box(0.08, 0.08, 0.08, s * hw * 0.45, -ph / 2 - gap / 2, -0.13)),
    ]);
    return mergeGeometries([face, rails!, fittings!], true)!;
  }, [width, ph, hw, gap]);
  useEffect(() => () => panelGeo.dispose(), [panelGeo]);
  const panelMats = useMemo(() => [panel, rail, fit], [panel, rail, fit]);
  const panelsRef = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, m.makeTranslation(0, y0 + i * seg + seg / 2, 0));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  // Scissor (pantograph) arm behind the panels: it pushes the folded stack open.
  const scissor = useMemo(() => Array.from({ length: n }, (_, i) => {
    const a = y0 + i * seg, b = a + seg;
    return [[[-hw * 0.45, a, -0.13], [hw * 0.45, b, -0.13]], [[hw * 0.45, a, -0.13], [-hw * 0.45, b, -0.13]]] as [V3, V3][];
  }).flat(), [n, seg, hw]);
  // Flex hoses: straight along each panel's edge, a loop across every hinge so the stack can fold.
  const hoses = useMemo(() => Array.from({ length: n }, (_, i) => {
    const a = y0 + i * seg + 0.1, b = y0 + (i + 1) * seg - 0.1;
    return [-1, 1].map((s) => [[s * (hw + 0.06), a, 0.03], [s * (hw + 0.06), b, 0.03]] as [V3, V3]);
  }).flat(), [n, seg, hw]);
  return (
    <group>
      <Hov k="radiators" extra={extra}>
        {/* panels: instanced, a long wing can have hundreds */}
        <instancedMesh key={`${n}|${width}|${seg}`} ref={panelsRef} args={[panelGeo, panelMats, n]} />
        <RodField k="radiators" look="steel" r={0.02} rods={scissor} extra={extra} />
        <Box k="radiators" look="aluminium" size={[width + 0.1, 0.12, 0.12]} position={[0, y0 - 0.06, 0]} />
      </Hov>
      <Hov k="thermal_loop" extra={extra}>
        {/* ammonia flex hoses (supply and return) up both edges, looping over each hinge */}
        <RodField k="thermal_loop" look="hoseGrey" r={0.022} rods={hoses} extra={extra} />
        {Array.from({ length: n - 1 }, (_, i) => [-1, 1].map((s) => (
          <Unit key={`${i}${s}`} k="thermal_loop" look="hoseGrey" geoKey="hoseLoop" make={hoseLoopGeometry} makeLo={hoseLoopLo} scale={[0.1, 0.1, 0.1]}
            position={[s * (hw + 0.06), y0 + (i + 1) * seg, 0.03]} rotation={[0, s > 0 ? 0 : Math.PI, 0]} />
        )))}
        {[-1,1].map(s => <group key={s}>
          <Rod k="thermal_loop" look="steel" a={[s*(hw+0.06), y0-0.06,0.1]} b={[s*(hw+0.06),y0+0.105,0.03]} r={0.031}/>
          <Cyl k="thermal_loop" look={s>0?"hotRed":"coldBlue"} r={0.042} h={0.09} position={[s*(hw+0.06),y0+0.145,0.03]}/>
          <Cyl k="thermal_loop" look="steel" r={0.035} h={0.12} position={[s*(hw+0.06),y0+length-0.09,0.03]}/>
          <Rod k="thermal_loop" look="steel" a={[s*0.12,0.23,0]} b={[s*Math.min(hw,0.33),y0-0.06,0]} r={0.042}/>
          <Rod k="thermal_loop" look="hoseGrey" a={[s*0.11,0.27,0.14]} b={[s*0.18,y0-0.06,0.1]} r={0.028}/>
          <Rod k="thermal_loop" look="steel" a={[s*0.18,y0-0.06,0.1]} b={[s*(hw+0.06),y0-0.06,0.1]} r={0.028}/>
        </group>)}
        {/* Return bend between the two edge hoses at the tip. */}
        <Rod k="thermal_loop" look="steel" a={[-hw-0.06,y0+length-0.06,0.03]} b={[hw+0.06,y0+length-0.06,0.03]} r={0.022} />
        <Cyl k="thermal_loop" look="aluminium" r={0.22} h={0.35} position={[0, 0.2, 0]} />
        <Cyl k="thermal_loop" look="darkMetal" r={0.14} h={0.5} position={[0, 0.3, 0]} />
      </Hov>
    </group>
  );
}

/** PumpPackage modelled in Blender (see models.tsx); primitives on Low and while loading. */
export function PumpPackage({ extra }: { extra: string }) {
  return <Model name="pump" extra={{ thermal_loop: extra }} fallback={<PumpPackagePrim extra={extra} />} />;
}

/** Pump package: two pumps, an accumulator and valves on a cold plate. */
function PumpPackagePrim({ extra }: { extra: string }) {
  return (
    <Hov k="thermal_loop" extra={extra}>
      <Box k="thermal_loop" look="whitePaint" size={[1.1, 0.12, 0.8]} />
      <Cyl k="thermal_loop" look="aluminium" r={0.13} h={0.45} position={[-0.3, 0.12, 0]} rotation={[0, 0, Math.PI / 2]} />
      <Cyl k="thermal_loop" look="aluminium" r={0.13} h={0.45} position={[0.3, 0.12, 0.18]} rotation={[0, 0, Math.PI / 2]} />
      <Rod k="thermal_loop" look="coldBlue" r={0.03} a={[-0.52,0.16,0]} b={[-0.75,0.16,0]}/>
      <Rod k="thermal_loop" look="hotRed" r={0.03} a={[0.52,0.16,0.18]} b={[0.62,0.16,0.18]}/>
      <Rod k="thermal_loop" look="hotRed" r={0.03} a={[0.62,0.16,0.18]} b={[0.62,0.16,-0.3]}/>
      <Rod k="thermal_loop" look="hotRed" r={0.03} a={[0.62,0.16,-0.3]} b={[0.75,0.16,-0.3]}/>
      <Cyl k="thermal_loop" look="steel" r={0.16} h={0.4} position={[0.25, 0.26, -0.2]} />
    </Hov>
  );
}

// ---------- propulsion ----------

/** Hall thruster: magnetic circuit, boron-nitride channel, centre pole, cathode. Fires along +Y. */
export function HallThruster({ extra, firing = true }: { extra: string; firing?: boolean }) {
  const plume = useMat("propulsion", "plume");
  const discharge = useMat("propulsion", "discharge");
  return (
    <>
      <Model name="hall" extra={{ propulsion: extra }} fallback={<HallPrim extra={extra} />} />
      {firing ? (
        <Hov k="propulsion" extra={extra}>
          <mesh material={discharge} position={[0,.0055,0]} rotation={[-Math.PI/2,0,0]}>
            <ringGeometry args={[.076,.124,48]}/>
          </mesh>
          {/* Ion beam: widens from the channel and fades out (alpha falloff along the beam). */}
          <mesh position={[0, 0.6, 0]} material={plume}>
            <cylinderGeometry args={[0.42, 0.125, 1.2, 32, 1, true]} />
          </mesh>
          <mesh position={[0, 0.35, 0]} material={plume}>
            <cylinderGeometry args={[0.2, 0.075, 0.7, 32, 1, true]} />
          </mesh>
        </Hov>
      ) : null}
    </>
  );
}

function HallPrim({ extra }: { extra: string }) {
  const ring = useMat("propulsion", "ceramic");
  return (
    <Hov k="propulsion" extra={extra}>
      <Cyl k="propulsion" look="steel" r={HALL.r} h={HALL.l} position={[0, -HALL.l / 2, 0]} seg={28} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} material={ring}>
        <ringGeometry args={[HALL.channelIn, HALL.channelOut, 40]} />
      </mesh>
      <Cyl k="propulsion" look="darkMetal" r={HALL.channelIn - 0.005} h={0.02} position={[0, 0.005, 0]} />
      {[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return <Cyl key={i} k="propulsion" look="copper" r={0.025} h={HALL.l * 0.9} position={[Math.cos(a) * (HALL.r - 0.02), -HALL.l / 2, Math.sin(a) * (HALL.r - 0.02)]} />;
      })}
      <Cyl k="propulsion" look="steel" r={0.018} h={0.2} position={[HALL.r + 0.04, -0.02, 0]} rotation={[0, 0, 0.35]} />
      <Box k="propulsion" look="anodised" size={[0.3, 0.04, 0.3]} position={[0, -HALL.l - 0.025, 0]} />
    </Hov>
  );
}

/** Carbon-overwrapped argon tank lying along X. */
export function Copv({ d, l, extra }: { d: number; l: number; extra: string }) {
  const m = useMat("propellant", "winding",[2,Math.max(1,Math.round(l/d))]);
  const r = d / 2;
  return (
    <Hov k="propellant" extra={extra}>
      <mesh rotation={[0, 0, Math.PI / 2]} material={m}>
        <capsuleGeometry args={[r, Math.max(0, l - d), 8, 24]} />
      </mesh>
      {[-1, 1].map((s) => (
        <Shape key={s} k="propellant" look="steel" position={[s * Math.max(0.05, (l - d) * 0.35), 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[r + 0.01, 0.015, 6, 28]} />
        </Shape>
      ))}
      {[-1,1].map(sign => <group key={sign}>
        <Cyl k="propellant" look="anodised" r={d*.167} h={d*.084} position={[sign*(l/2-.033*d),0,0]} rotation={[0,0,Math.PI/2]}/>
        <Cyl k="propellant" look="gold" r={d*.111} h={.014} position={[sign*(l/2+.011),0,0]} rotation={[0,0,Math.PI/2]}/>
        {[-1,1].map(edge=><Cyl key={edge} k="propellant" look="satin" r={d*.047} h={d*.070} seg={8}
          position={[sign*Math.max(.05,(l-d)*.35),0,edge*(r+.012)]} rotation={[Math.PI/2,0,0]}/>)}
        <Cyl k="propellant" look="aluminium" r={Math.min(0.085,d*0.19)} h={0.075} position={[sign*(l/2-0.014),0,0]} rotation={[0,0,Math.PI/2]}/>
        <Box k="propellant" look="anodised" size={[0.09,0.085,d*0.62]} position={[sign*Math.max(0.05,(l-d)*0.35),r+0.038,0]}/>
      </group>)}
      <Cyl k="propellant" look="gold" r={0.041} h={0.04} seg={6} position={[l/2+0.075,0,0]} rotation={[0,0,Math.PI/2]}/>
      <Cyl k="propellant" look="steel" r={0.03} h={0.12} position={[l / 2 + 0.04, 0, 0]} rotation={[0, 0, Math.PI / 2]} />
    </Hov>
  );
}

// ---------- links, attitude, avionics ----------

/** Physical pivots are in metres. Scale each mesh inside its joint, so
 * catalogue aspect ratios never shear the barrel as the yoke turns. */
export function LaserTerminal({ dims, extra, ground=false }: { dims: V3; extra: string; ground?:boolean }) {
  const [w,d,h]=dims;
  const scale:V3=[w/OPTICAL.w,h/OPTICAL.h,d/OPTICAL.d];
  const y=OPTICAL.pivot*scale[1];
  const pieces=usePart("laser");
  const detailed=pieces?.some(p=>p.joint==="elevation");
  const stage=(joint?:string)=><group scale={scale}>
    {pieces?.filter(p=>p.joint===joint).map((p,i)=><KitPiece key={i} p={p}/>)}
  </group>;
  const base=useRef<THREE.Group>(null!), yaw=useRef<THREE.Group>(null!);
  const tilt=useRef<THREE.Group>(null!), aperture=useRef<THREE.Group>(null!);
  const scene=useThree(s=>s.scene);
  useLayoutEffect(()=>{
    // Ground stations require a separate target and never consume an ISL.
    if(ground) return;
    let list=mounts.get(scene);
    if(!list) mounts.set(scene,list=new Set());
    const terminal={base:base.current,yaw:yaw.current,tilt:tilt.current,aperture:aperture.current,azRate:0,elRate:0};
    list.add(terminal);
    return ()=>{list.delete(terminal);};
  },[scene,ground]);
  return <group name={ground?"ground-optical":"isl-mount"} ref={base}>
    <Hov k="isl" extra={extra}>
      {detailed?stage():<group scale={scale}>
        <Cyl k="isl" look="aluminium" r={0.104} h={0.049} position={[0,0.0245,0]}/>
        <Cyl k="isl" look="darkMetal" r={0.088} h={0.008} position={[0,0.053,0]}/>
        <Box k="isl" look="steel" size={[0.064,0.032,0.016]} position={[0,OPTICAL.socketY,0.104]}/>
      </group>}
      <group ref={yaw} name="isl-azimuth">
        {detailed?stage("azimuth"):<group scale={scale}>
          <Cyl k="isl" look="satin" r={0.09} h={0.024} position={[0,0.068,0]}/>
          <Box k="isl" look="aluminium" size={[0.242,0.023,0.12]} position={[-0.008,0.091,0]}/>
          {[-0.1445,0.1165].map(x=><group key={x}>
            <Box k="isl" look="satin" size={[0.037,0.164,0.102]} position={[x,0.155,0]}/>
            <Cyl k="isl" look="satin" r={0.051} h={0.037} position={[x,OPTICAL.pivot,0]} rotation={[0,0,Math.PI/2]}/>
            <Cyl k="isl" look="aluminium" r={0.018} h={0.102} position={[x,OPTICAL.pivot,0]} rotation={[0,0,Math.PI/2]}/>
          </group>)}
        </group>}
        <group ref={tilt} name="isl-elevation" position={[0,y,0]}>
          {detailed?<group position={[0,-y,0]}>{stage("elevation")}</group>:<group scale={scale}>
            <Box k="isl" look="satin" size={[0.187,0.112,0.224]} position={[-0.0165,0,0.007]}/>
            <Box k="isl" look="satin" size={[0.108,0.145,0.224]} position={[0,0,0.007]}/>
            <Cyl k="isl" look="darkMetal" r={0.064} h={0.008} position={[0,0,0.12]} rotation={[Math.PI/2,0,0]}/>
            <Cyl k="isl" look="opticalWindow" r={0.056} h={0.003} position={[0,0,0.1235]} rotation={[Math.PI/2,0,0]}/>
          </group>}
          <group name={ground?"ground-aperture":"isl-aperture"} ref={aperture} position={[0,0,OPTICAL.aperture*scale[2]]}/>
        </group>
      </group>
    </Hov>
  </group>;
}

/** Control moment gyroscope (ISS class) or reaction wheel, on a base plate, axis +Y. */
export function Gyro({ kind, extra }: { kind: "cmg" | "wheel" | "small"; extra: string }) {
  const k = kind === "wheel" ? 1 : 0.055 / 0.21;
  return kind === "cmg"
    ? <Model name="cmg" extra={{ adcs: extra }} fallback={<GyroPrim kind={kind} extra={extra} />} />
    : <Model name="wheel" extra={{ adcs: extra }} scale={[k, k, k]} fallback={<GyroPrim kind={kind} extra={extra} />} />;
}

function GyroPrim({ kind, extra }: { kind: "cmg" | "wheel" | "small"; extra: string }) {
  if (kind === "cmg") {
    return (
      <Hov k="adcs" extra={extra}>
        <Box k="adcs" look="whitePaint" size={[CMG.base, 0.1, CMG.base]} position={[0, 0.05, 0]} />
        <Cyl k="adcs" look="aluminium" r={0.12} h={0.35} position={[0, 0.27, 0]} />
        <Shape k="adcs" look="aluminium" position={[0, 0.45 + CMG.r * 0.7, 0]} rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[CMG.r * 0.85, 0.045, 10, 40]} />
        </Shape>
        <Shape k="adcs" look="whitePaint" position={[0, 0.45 + CMG.r * 0.7, 0]} scale={[1, 0.72, 1]}>
          <sphereGeometry args={[CMG.r * 0.66, 32, 20]} />
        </Shape>
      </Hov>
    );
  }
  const r = kind === "wheel" ? 0.21 : 0.055;
  return (
    <Hov k="adcs" extra={extra}>
      <Box k="adcs" look="gold" size={[0.085*r/0.21,0.05*r/0.21,0.05*r/0.21]} position={[0.24*r/0.21,0.05*r/0.21,0]}/>
      <Cyl k="adcs" look="anodised" r={r} h={r * 0.85} position={[0, r * 0.43, 0]} seg={28} />
      <Cyl k="adcs" look="aluminium" r={r * 0.4} h={r * 0.9} position={[0, r * 0.45, 0]} />
    </Hov>
  );
}

/** Flight computer box with three star trackers (baffled cameras). */
export function Avionics({ size, extra }: { size: V3; extra: string }) {
  return (
    <Hov k="avionics" extra={extra}>
      <CardFrame size={size} />
      <Box k="avionics" look="graphite" size={[size[0]*.89,.025,size[2]*.74]} position={[0,size[1]/2+.013,0]}/>
      {[-1,1].map(s=><Box key={s} k="avionics" look="gold" size={[.026,.018,size[2]*.93]} position={[s*size[0]*.42,size[1]/2+.012,0]}/>)}
      {[-1, 0, 1].map((i) => (
        <group key={i} position={[i * size[0] * 0.3, size[1] / 2, 0]} rotation={[0.4 * i, 0, 0.35]}>
          <Cyl k="avionics" look="darkMetal" r={0.05} h={0.12} position={[0, 0.06, 0]} />
          <Cyl k="avionics" look="glass" r={0.05} h={0.01} position={[0,0.126,0]}/>
          <Cyl k="avionics" look="steel" r={0.065} h={0.02} position={[0,0.03,0]}/>
          <Cyl k="avionics" look="darkMetal" r={0.087} r2={0.055} h={0.18} position={[0, 0.21, 0]} open />
        </group>
      ))}
    </Hov>
  );
}

/** Parabolic dish on a short mast, pointing -Y (nadir). */
export function Dish({ d, extra }: { d: number; extra: string }) {
  const k = d / 0.9;
  return <Model name="dish" extra={{ downlink: extra }} scale={[k,k,k]} fallback={<DishPrim d={d} extra={extra}/>} />;
}

function DishPrim({ d, extra }: { d: number; extra: string }) {
  const m = useMat("downlink", "graphite");
  const geo = useMemo(() => {
    const R = d / 2, f = d * 0.4;
    const pts = Array.from({ length: 16 }, (_, i) => {
      const r = (i / 15) * R;
      return new THREE.Vector2(r, (r * r) / (4 * f));
    });
    return new THREE.LatheGeometry(pts, 40);
  }, [d]);
  return (
    <Hov k="downlink" extra={extra}>
      <Cyl k="downlink" look="aluminium" r={0.04} h={0.5} position={[0, -0.25, 0]} />
      <Cyl k="downlink" look="steel" r={0.061} h={d*0.18} position={[0,-0.5-d*0.09,0]}/>
      <mesh geometry={geo} position={[0, -0.5 - d * 0.18, 0]} rotation={[Math.PI, 0, 0]} material={m} />
      {Array.from({length:6},(_,i)=>{
        const a=i*Math.PI/3;
        return <Rod key={i} k="downlink" look="graphite" r={.011}
          a={[Math.cos(a)*d*.48,-.5-d*.324,Math.sin(a)*d*.48]} b={[0,-.5-d*.58,0]}/>;
      })}
      <Cyl k="downlink" look="gold" r={0.04} h={0.08} position={[0, -0.5 - d * 0.18 - d * 0.4, 0]} />
    </Hov>
  );
}

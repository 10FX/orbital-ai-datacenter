// Flight and datacenter hardware at real size, built from primitives so that every
// dimension follows the engine live (no downloaded meshes to rescale).
// Local frames are documented per part; all sizes in metres.
import type { ThreeEvent } from "@react-three/fiber";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CMG, CPU_PLATE, GPU_PLATE, GPUS_PER_TRAY, HALL, RACK, RAD_SEGMENT, TRAY, U, rackHeight, rackSlots, type Slot } from "./dims";
import { useMat, useScope, type LOOKS } from "./kit";
import { BatchedPiece, HovInfoContext, unitGeometry, useBatch, type HovInfo } from "./batch";
import { Model } from "./models";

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

function TrayStack({ slot, ys, depth }: { slot: Exclude<Slot, "gap">; ys: number[]; depth: number }) {
  const m = useMat(SLOT_KEY[slot], SLOT_LOOK[slot]);
  const geo = useMemo(() => new THREE.BoxGeometry(TRAY.w, U * 0.94, depth), [depth]);
  const ref = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    const mat = new THREE.Matrix4();
    ys.forEach((y, i) => mesh.setMatrixAt(i, mat.makeTranslation(0, y, 0)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  if (!ys.length) return null;
  return <instancedMesh key={ys.length} ref={ref} args={[geo, m, ys.length]} />;
}

/**
 * NVL72-style rack. Origin at the centre of its footprint on the floor; front faces +Z.
 * Trays at 1U pitch, coolant manifolds and the copper busbar at the rear, NVLink spine
 * cartridges behind the switch trays. `pull` slides the top compute tray out to show the
 * GPUs at their real size.
 */
export function Rack({ gpus, perRack, pull = false, extra }: { gpus: number; perRack: number; pull?: boolean; extra: string }) {
  const slots = useMemo(() => rackSlots(gpus, perRack), [gpus, perRack]);
  const H = rackHeight(gpus, perRack);
  const pitch = (H - 0.12) / slots.length;
  const y0 = 0.06 + pitch / 2;
  const ys: Record<Exclude<Slot, "gap">, number[]> = { compute: [], switch: [], power: [] };
  slots.forEach((s, i) => { if (s !== "gap") ys[s].push(y0 + i * pitch); });
  const pulled = pull ? ys.compute.pop() : undefined;
  const sw = ys.switch;
  const swMid = sw.length ? (sw[0] + sw[sw.length - 1]) / 2 : 0;
  const swH = sw.length ? sw[sw.length - 1] - sw[0] + pitch : 0;
  const hw = RACK.w / 2, hd = RACK.d / 2;
  const back = -hd + 0.06;
  return (
    <group>
      <Hov k="structure" extra={extra}>
        {/* posts, top and bottom frames, side covers */}
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => (
          <Box key={`${sx}${sz}`} k="structure" look="anodised" size={[0.035, H, 0.035]} position={[sx * (hw - 0.018), H / 2, sz * (hd - 0.018)]} />
        ))}
        <Box k="structure" look="darkMetal" size={[RACK.w, 0.05, RACK.d]} position={[0, 0.025, 0]} />
        <Box k="structure" look="darkMetal" size={[RACK.w, 0.05, RACK.d]} position={[0, H - 0.025, 0]} />
        <Box k="structure" look="darkMetal" size={[0.012, H - 0.1, RACK.d - 0.04]} position={[-hw + 0.006, H / 2, 0]} />
        <Box k="structure" look="darkMetal" size={[0.012, H - 0.1, RACK.d - 0.04]} position={[hw - 0.006, H / 2, 0]} />
      </Hov>
      <Hov k="structure" extra={extra}>
        {[-1,1].map(s => <group key={s}>
          <Box k="structure" look="aluminium" size={[0.023,H-0.1,0.035]} position={[s*(hw-0.025),H/2,hd]}/>
          {[-1,1].map(t => <Box key={t} k="structure" look="steel" size={[0.065,0.07,0.08]} position={[s*(hw-0.035),H/2+t*(H/2-0.04),hd-0.03]}/>)}
        </group>)}
      </Hov>
      <Hov k="compute" extra={extra}>
        <group position={[0, 0, 0.04]}>
          <TrayStack slot="compute" ys={ys.compute} depth={TRAY.d} />
        </group>
      </Hov>
      <Hov k="host" extra={extra}>
        <group position={[0, 0, 0.04]}>
          <TrayStack slot="switch" ys={ys.switch} depth={TRAY.d} />
        </group>
        {sw.length ? (
          // NVLink spine: ~5,000 copper cables in four cartridges at the back of the rack.
          [-0.2, -0.07, 0.07, 0.2].map((x) => <Box key={x} k="host" look="harness" size={[0.1, swH + 0.5, 0.06]} position={[x, swMid, back + 0.02]} />)
        ) : null}
      </Hov>
      <Hov k="pmad" extra={extra}>
        <group position={[0, 0, 0.04]}>
          <TrayStack slot="power" ys={ys.power} depth={TRAY.d * 0.8} />
        </group>
        {/* 50 V copper busbar down the back */}
        <Box k="pmad" look="copper" size={[0.025, H - 0.2, 0.08]} position={[0, H / 2, back - 0.03]} />
      </Hov>
      <Hov k="thermal_loop" extra={extra}>
        {/* Supply (cold) and return (hot) manifolds with a quick-disconnect per tray. */}
        <Cyl k="thermal_loop" look="coldBlue" r={0.022} h={H - 0.16} position={[-hw + 0.07, H / 2, back - 0.02]} />
        <Cyl k="thermal_loop" look="hotRed" r={0.022} h={H - 0.16} position={[hw - 0.07, H / 2, back - 0.02]} />
      </Hov>
      {pulled !== undefined ? <PulledTray y={pulled} /> : null}
    </group>
  );
}

// ---------- many racks at once ----------

type RackPiece = { k: string; look: Look; kind: "box" | "cyl"; size: V3; pos: V3 };

/** The pieces of one rack, in its own frame (same layout as <Rack>, without the pulled tray). */
function rackPieces(gpus: number, perRack: number): RackPiece[] {
  const slots = rackSlots(gpus, perRack);
  const H = rackHeight(gpus, perRack);
  const pitch = (H - 0.12) / slots.length;
  const y0 = 0.06 + pitch / 2;
  const hw = RACK.w / 2, hd = RACK.d / 2;
  const back = -hd + 0.06;
  const out: RackPiece[] = [];
  const box = (k: string, look: Look, size: V3, pos: V3) => out.push({ k, look, kind: "box", size, pos });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box("structure", "anodised", [0.035, H, 0.035], [sx * (hw - 0.018), H / 2, sz * (hd - 0.018)]);
  box("structure", "darkMetal", [RACK.w, 0.05, RACK.d], [0, 0.025, 0]);
  box("structure", "darkMetal", [RACK.w, 0.05, RACK.d], [0, H - 0.025, 0]);
  box("structure", "darkMetal", [0.012, H - 0.1, RACK.d - 0.04], [-hw + 0.006, H / 2, 0]);
  box("structure", "darkMetal", [0.012, H - 0.1, RACK.d - 0.04], [hw - 0.006, H / 2, 0]);
  for (const s of [-1,1]) {
    box("structure","aluminium",[0.023,H-0.1,0.035],[s*(hw-0.025),H/2,hd]);
    for (const t of [-1,1]) box("structure","steel",[0.065,0.07,0.08],[s*(hw-0.035),H/2+t*(H/2-0.04),hd-0.03]);
  }
  const sw: number[] = [];
  slots.forEach((sl, i) => {
    if (sl === "gap") return;
    const y = y0 + i * pitch;
    if (sl === "switch") sw.push(y);
    box(SLOT_KEY[sl], SLOT_LOOK[sl], [TRAY.w, U * 0.94, sl === "power" ? TRAY.d * 0.8 : TRAY.d], [0, y, 0.04]);
  });
  if (sw.length) {
    const swMid = (sw[0] + sw[sw.length - 1]) / 2, swH = sw[sw.length - 1] - sw[0] + pitch;
    for (const x of [-0.2, -0.07, 0.07, 0.2]) box("host", "harness", [0.1, swH + 0.5, 0.06], [x, swMid, back + 0.02]);
  }
  box("pmad", "copper", [0.025, H - 0.2, 0.08], [0, H / 2, back - 0.03]);
  out.push({ k: "thermal_loop", look: "coldBlue", kind: "cyl", size: [0.022, H - 0.16, 0.022], pos: [-hw + 0.07, H / 2, back - 0.02] });
  out.push({ k: "thermal_loop", look: "hotRed", kind: "cyl", size: [0.022, H - 0.16, 0.022], pos: [hw - 0.07, H / 2, back - 0.02] });
  return out;
}

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 16);

function PieceInstances({ k, look, geo, matrices, extra }: { k: string; look: Look; geo: THREE.BufferGeometry; matrices: THREE.Matrix4[]; extra: (id?: number) => string }) {
  const m = useMat(k, look);
  const ref = (mesh: THREE.InstancedMesh | null) => {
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
 * whatever the number of racks. Looks exactly like <Rack>; hover text per rack.
 */
export function RackField({ racks, gpus, perRack, extra }: { racks: { p: V3; r?: V3 }[]; gpus: number; perRack: number; extra: (i: number) => string }) {
  const groups = useMemo(() => {
    const pieces = rackPieces(gpus, perRack);
    const map = new Map<string, { k: string; look: Look; kind: "box" | "cyl"; locals: THREE.Matrix4[] }>();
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
  }, [racks, gpus, perRack]);
  if (!racks.length) return null;
  return (
    <group>
      {groups.map((g) => (
        <PieceInstances key={`${g.k}|${g.look}|${g.kind}`} k={g.k} look={g.look} geo={g.kind === "box" ? UNIT_BOX : UNIT_CYL} matrices={g.matrices} extra={(id) => extra(Math.floor((id ?? 0) / g.per))} />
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
    <group position={[0, y, z0]}>
      <Model
        name="gputray"
        extra={{ compute: "1U compute tray, 4 GPUs at real size", host: "Host CPUs", thermal_loop: "Cold-plate loop", pmad: "Busbar clip" }}
        fallback={<PulledTrayPrim />}
      />
    </group>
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
      <Rod k="solar" look="aluminium" a={[0, -by - 0.1, length + 0.45]} b={[0, by + 0.1, length + 0.45]} r={0.05} />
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

/** PMAD units: finned boxes of power converters. */
export function PowerBox({ size, extra }: { size: V3; extra: string }) {
  const fins = Math.max(3, Math.round(size[0] / 0.06));
  return (
    <Hov k="pmad" extra={extra}>
      <Box k="pmad" look="anodised" size={size} />
      {Array.from({ length: fins }, (_, i) => (
        <Box key={i} k="pmad" look="darkMetal" size={[0.006, size[1] * 0.9, 0.04]} position={[(i / (fins - 1) - 0.5) * size[0] * 0.9, 0, size[2] / 2 + 0.02]} />
      ))}
      {[-1,1].map(s => <group key={s}>
        <Box k="pmad" look="aluminium" size={[size[0]+0.02,0.028,size[2]]} position={[0,s*size[1]*0.47,0]}/>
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
    const rails = mergeGeometries([-1, 1].map((s) => box(0.035, ph, 0.05, s * (hw + 0.0175), 0, 0)));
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
  return (
    <>
      <Model name="hall" extra={{ propulsion: extra }} fallback={<HallPrim extra={extra} />} />
      {firing ? (
        <Hov k="propulsion" extra={extra}>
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
  const m = useMat("propellant", "carbon");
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
        <Cyl k="propellant" look="aluminium" r={Math.min(0.085,d*0.19)} h={0.075} position={[sign*(l/2-0.014),0,0]} rotation={[0,0,Math.PI/2]}/>
        <Box k="propellant" look="anodised" size={[0.09,0.085,d*0.62]} position={[sign*Math.max(0.05,(l-d)*0.35),r+0.038,0]}/>
      </group>)}
      <Cyl k="propellant" look="gold" r={0.041} h={0.04} seg={6} position={[l/2+0.075,0,0]} rotation={[0,0,Math.PI/2]}/>
      <Cyl k="propellant" look="steel" r={0.03} h={0.12} position={[l / 2 + 0.04, 0, 0]} rotation={[0, 0, Math.PI / 2]} />
    </Hov>
  );
}

// ---------- links, attitude, avionics ----------

/** LaserTerminal modelled in Blender (see models.tsx); primitives on Low and while loading. */
export function LaserTerminal({ dims, extra }: { dims: [number, number, number]; extra: string }) {
  return <Model name="laser" extra={{ isl: extra }} scale={[dims[0] / 0.31, dims[2] / 0.47, dims[1] / 0.29]} fallback={<LaserTerminalPrim dims={dims} extra={extra} />} />;
}

/**
 * Optical terminal (Tesat SCOT80 class): base, two-axis gimbal, telescope with sunshade.
 * dims = [w, d, h] from the catalogue; telescope points along +Z.
 */
function LaserTerminalPrim({ dims, extra }: { dims: [number, number, number]; extra: string }) {
  const [w, d, h] = dims;
  const baseH = h * 0.35;
  const tr = Math.min(w, d) * 0.27;
  const glow = useMat("isl", "laser");
  return (
    <Hov k="isl" extra={extra}>
      <Box k="isl" look="whitePaint" size={[w, baseH, d]} position={[0, baseH / 2, 0]} />
      <Cyl k="isl" look="aluminium" r={Math.min(w, d) * 0.3} h={h * 0.12} position={[0, baseH + h * 0.06, 0]} />
      {[-1, 1].map((s) => (
        <Box key={s} k="isl" look="aluminium" size={[0.02, h * 0.35, tr * 1.4]} position={[s * (tr + 0.02), baseH + h * 0.12 + h * 0.17, 0]} />
      ))}
      <group position={[0, baseH + h * 0.12 + h * 0.25, 0]}>
        <Cyl k="isl" look="mli" r={tr} h={Math.min(w, d) * 1.1} rotation={[Math.PI / 2, 0, 0]} />
        <Cyl k="isl" look="darkMetal" r={tr * 1.06} r2={tr * 1.15} h={tr * 1.2} position={[0, 0, Math.min(w, d) * 0.55 + tr * 0.6]} rotation={[Math.PI / 2, 0, 0]} open />
        <mesh position={[0, 0, Math.min(w, d) * 0.55 + 0.002]} material={glow}>
          <circleGeometry args={[tr * 0.7, 24]} />
        </mesh>
      </group>
    </Hov>
  );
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
      <Cyl k="adcs" look="anodised" r={r} h={r * 0.85} position={[0, r * 0.43, 0]} seg={28} />
      <Cyl k="adcs" look="aluminium" r={r * 0.4} h={r * 0.9} position={[0, r * 0.45, 0]} />
    </Hov>
  );
}

/** Flight computer box with three star trackers (baffled cameras). */
export function Avionics({ size, extra }: { size: V3; extra: string }) {
  return (
    <Hov k="avionics" extra={extra}>
      <Box k="avionics" look="mli" size={size} />
      {[-1,1].map(s => <Box key={s} k="avionics" look="aluminium" size={[size[0]+0.02,0.025,size[2]+0.02]} position={[0,s*size[1]/2,0]}/>)}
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
  const m = useMat("downlink", "whitePaint");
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
      <Rod k="downlink" look="aluminium" a={[0, -0.5 - d * 0.18, 0]} b={[0, -0.5 - d * 0.18 - d * 0.4, 0]} r={0.015} />
      <Cyl k="downlink" look="gold" r={0.04} h={0.08} position={[0, -0.5 - d * 0.18 - d * 0.4, 0]} />
    </Hov>
  );
}

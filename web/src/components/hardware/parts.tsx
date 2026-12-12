// Flight and datacenter hardware at real size, built from primitives so that every
// dimension follows the engine live (no downloaded meshes to rescale).
// Local frames are documented per part; all sizes in metres.
import type { ThreeEvent } from "@react-three/fiber";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import * as THREE from "three";
import { CMG, CPU_PLATE, GPU_PLATE, GPUS_PER_TRAY, HALL, RACK, RAD_SEGMENT, TRAY, U, rackHeight, rackSlots, type Slot } from "./dims";
import { useMat, useScope, type LOOKS } from "./kit";
import { Model } from "./models";

type V3 = [number, number, number];

// ---------- hover ----------

export interface HoverApi { enter: (k: string, extra: string, e: ThreeEvent<PointerEvent>, scope: string | null) => void; leave: () => void }
const HoverContext = createContext<HoverApi | null>(null);
export const HoverProvider = HoverContext.Provider;

/** Everything inside answers to the pointer as budget line `k`. */
export function Hov({ k, extra = "", children, ...g }: { k: string; extra?: string; children: ReactNode; position?: V3; rotation?: V3; quaternion?: THREE.Quaternion }) {
  const api = useContext(HoverContext);
  const scope = useScope();
  return (
    <group
      {...g}
      onPointerMove={(e) => { e.stopPropagation(); api?.enter(k, extra, e, scope); }}
      onPointerOut={() => api?.leave()}
    >
      {children}
    </group>
  );
}

// ---------- primitives ----------

type Look = keyof typeof LOOKS;

export function Box({ k, look, size, position, rotation, repeat }: { k: string; look: Look; size: V3; position?: V3; rotation?: V3; repeat?: [number, number] }) {
  const m = useMat(k, look, repeat);
  return (
    <mesh position={position} rotation={rotation} material={m}>
      <boxGeometry args={size} />
    </mesh>
  );
}

export function Cyl({ k, look, r, r2, h, position, rotation, seg = 20, open = false }: { k: string; look: Look; r: number; r2?: number; h: number; position?: V3; rotation?: V3; seg?: number; open?: boolean }) {
  const m = useMat(k, look);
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
  if (len < 1e-4) return null;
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
  const front = useMat("solar", "solarCells", [length, width]);
  const backM = useMat("solar", "solarBack");
  const mats = useMemo(() => [front, backM, backM, backM, backM, backM], [front, backM]);
  const hw = width / 2;
  const boomR = Math.min(0.09, Math.max(0.03, length / 400));
  return (
    <Hov k="solar" extra={extra}>
      <mesh position={[0, 0, 0.35 + length / 2]} material={mats}>
        <boxGeometry args={[0.012, width, length]} />
      </mesh>
      {[-1, 1].map((s) => (
        <Rod key={s} k="solar" look="carbon" a={[-0.02, s * (hw + boomR + 0.02), 0.1]} b={[-0.02, s * (hw + boomR + 0.02), length + 0.45]} r={boomR} />
      ))}
      {/* tip mandrel and spreader bar, root drum box */}
      <Rod k="solar" look="aluminium" a={[0, -hw - 0.12, length + 0.45]} b={[0, hw + 0.12, length + 0.45]} r={0.05} />
      <Box k="solar" look="aluminium" size={[0.12, width + 0.3, 0.16]} position={[-0.04, 0, 0.2]} />
      {/* power harness down the root */}
      <Box k="solar" look="harness" size={[0.04, width * 0.9, 0.03]} position={[-0.12, 0, 0.2]} />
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
  const gap = Math.min(0.08, seg * 0.05);
  const panel = useMat("radiators", "radiatorPanel", [width, seg - gap]);
  const hw = width / 2;
  const y0 = 0.6;
  return (
    <group>
      <Hov k="radiators" extra={extra}>
        {Array.from({ length: n }, (_, i) => (
          <mesh key={i} position={[0, y0 + i * seg + seg / 2, 0]} material={panel}>
            <boxGeometry args={[width, seg - gap, 0.035]} />
          </mesh>
        ))}
        {/* scissor arm behind the panels */}
        {Array.from({ length: n }, (_, i) => {
          const a = y0 + i * seg, b = a + seg;
          return (
            <group key={i}>
              <Rod k="radiators" look="steel" a={[-hw * 0.5, a, -0.12]} b={[hw * 0.5, b, -0.12]} r={0.025} />
              <Rod k="radiators" look="steel" a={[hw * 0.5, a, -0.12]} b={[-hw * 0.5, b, -0.12]} r={0.025} />
            </group>
          );
        })}
        <Box k="radiators" look="aluminium" size={[width + 0.1, 0.12, 0.12]} position={[0, y0 - 0.06, 0]} />
      </Hov>
      <Hov k="thermal_loop" extra={extra}>
        {/* ammonia flex hoses (supply and return) running up both edges */}
        {[-1, 1].map((s) => (
          <Rod key={s} k="thermal_loop" look="hoseGrey" a={[s * (hw + 0.05), y0, 0.02]} b={[s * (hw + 0.05), y0 + length - 0.1, 0.02]} r={0.022} />
        ))}
        {/* header across the root and rotary joint */}
        <Rod k="thermal_loop" look="steel" a={[-hw - 0.05, y0 - 0.06, 0.1]} b={[hw + 0.05, y0 - 0.06, 0.1]} r={0.05} />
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
      <Box k="propulsion" look="anodised" size={[0.3, 0.05, 0.3]} position={[0, -HALL.l - 0.03, 0]} />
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
      <Box k="avionics" look="gold" size={size} />
      {[-1, 0, 1].map((i) => (
        <group key={i} position={[i * size[0] * 0.3, size[1] / 2, 0]} rotation={[0.4 * i, 0, 0.35]}>
          <Cyl k="avionics" look="darkMetal" r={0.05} h={0.12} position={[0, 0.06, 0]} />
          <Cyl k="avionics" look="darkMetal" r={0.06} r2={0.1} h={0.18} position={[0, 0.21, 0]} open />
        </group>
      ))}
    </Hov>
  );
}

/** Parabolic dish on a short mast, pointing -Y (nadir). */
export function Dish({ d, extra }: { d: number; extra: string }) {
  const k = d / 0.9;
  return <Model name="dish" extra={{ downlink: extra }} scale={[k, k, k]} fallback={<DishPrim d={d} extra={extra} />} />;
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
      <mesh geometry={geo} position={[0, -0.5 - d * 0.18, 0]} rotation={[Math.PI, 0, 0]} material={m} />
      <Rod k="downlink" look="aluminium" a={[0, -0.5 - d * 0.18, 0]} b={[0, -0.5 - d * 0.18 - d * 0.4, 0]} r={0.015} />
      <Cyl k="downlink" look="gold" r={0.04} h={0.08} position={[0, -0.5 - d * 0.18 - d * 0.4, 0]} />
    </Hov>
  );
}

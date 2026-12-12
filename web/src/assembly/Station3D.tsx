// The assembled station in 3D, at real size and rebuilt live from the model.
// Frame (as on the satellite view): sun along +X, along-track Z, Earth along -Y. The truss
// points at the Earth (gravity-gradient attitude), modules hang on either side of it (±X),
// solar wings open along the track facing the sun, radiator wings open edge-on to it.
import { Detailed, OrbitControls, Stars } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Suspense, useMemo, useState } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import { orbitInfo } from "../engine/orbit";
import { evaluateSatellite } from "../engine/satellite";
import { fmt, mass, power } from "../format";
import { isFr, tr } from "../i18n/tr";
import Effects from "../components/Effects";
import GraphicsHud from "../components/GraphicsHud";
import KeyFly, { NAV_BUTTONS } from "../components/KeyFly";
import { useGraphics } from "../components/graphics";
import { isMobile } from "../components/earth";
import { BATTERY_ORU, RACK, rackBay, rackHeight } from "../components/hardware/dims";
import { KitProvider, KitScope, useKit, useMat } from "../components/hardware/kit";
import { Batch } from "../components/hardware/batch";
import { BatteryOru, Box, Copv, Gyro, HallThruster, Hov, HoverProvider, LaserTerminal, PowerBox, PumpPackage, RackField, RadiatorWing, Rack, Rod, Sada, SolarWing, type HoverApi } from "../components/hardware/parts";
import { SatelliteHardware, satLayout } from "../components/hardware/Satellite";
import { CameraKeeper, EarthBelow, Lights, SunDisc, earthDistance } from "../components/hardware/scene";
import { cellDesign, WING_MAST, type Assembly, type AssemblyResult, type ModuleResult, type StationModule } from "./model";

type V3 = [number, number, number];
/** Berthing adapter length between the truss face and a docked module (m). */
const ADAPTER = 0.8;

/** Truss members as one instanced mesh: four longerons, a square batten every bay, one diagonal per face per bay. */
function Truss({ length, width, bay, odMm, look }: { length: number; width: number; bay: number; odMm: number; look: "carbon" | "aluminium" }) {
  const m = useMat("truss", look);
  const fit = useMat("truss", "aluminium");
  const geo = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 8), []);
  const nodeGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const { mats, nodes } = useMemo(() => {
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
    return { mats: out, nodes };
  }, [length, width, bay, odMm]);
  const fill = (list: THREE.Matrix4[]) => (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    list.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  return (
    <>
      <instancedMesh key={mats.length} ref={fill(mats)} args={[geo, m, mats.length]} />
      <instancedMesh key={`n${nodes.length}`} ref={fill(nodes)} args={[nodeGeo, fit, nodes.length]} />
    </>
  );
}

/** Module body: a cylinder along the truss with a quarter cut away (towards +Z) to show what is inside. */
function Shell({ r, len }: { r: number; len: number }) {
  const mli = useMat("shell", "mli", [2 * Math.PI * r * 0.75, len]);
  return (
    <group>
      <mesh material={mli}>
        <cylinderGeometry args={[r, r, len, 48, 1, false, Math.PI * 0.25, Math.PI * 1.5]} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s} position={[0, (s * len) / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <Ring r={r} />
        </group>
      ))}
      {/* Dished end bulkheads, as on pressurised modules. */}
      {[-1, 1].map((s) => (
        <group key={`b${s}`} position={[0, (s * len) / 2, 0]} scale={[1, s * 0.28, 1]}>
          <Bulkhead r={r} />
        </group>
      ))}
    </group>
  );
}
function Bulkhead({ r }: { r: number }) {
  const m = useMat("shell", "aluminium");
  return (
    <mesh material={m}>
      <sphereGeometry args={[r, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
    </mesh>
  );
}
function Ring({ r }: { r: number }) {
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
function ComputeInside({ r, len, gpus, perRack }: { r: number; len: number; gpus: number; perRack: number }) {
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
      <Box k="structure" look="aluminium" size={[chord, len * 0.95, 0.12]} />
    </group>
  );
}

/** Same racks drawn as plain boxes (far away). */
function ComputeFar({ r, len }: { r: number; len: number }) {
  return <Box k="compute" look="darkMetal" size={[r * 1.3, len * 0.92, r * 1.3]} />;
}

function ModuleModel({ def, m, a, yC, width }: { def: StationModule; m: ModuleResult; a: Assembly; yC: number; width: number }) {
  const r = m.body_radius_m;
  const len = m.body_len_m;
  const gpu = catalog.gpus.find((g) => g.id === a.gpu)!;
  const isl = catalog.isl_terminals.find((t) => t.id === a.isl)!;
  const cell = useMemo(() => (def.kind === "cell" ? evaluateSatellite(cellDesign(def, a), catalog) : null), [def, a]);
  const kName = kindName(def.kind);
  const pairs = m.wing_pairs;
  const pairY = (j: number) => (j - (pairs - 1) / 2) * (m.wing_width_m + 1);
  const far = Math.max(60, len * 6, m.wing_len_m * 2);
  const cmgN = Math.min(24, Math.round(m.cmg_nms / catalog.adcs.find((c) => c.id === "cmg_large")!.momentum_nms));
  const islN = Math.min(24, def.isl_count ?? 4);

  // Self-contained cell: the whole satellite, beside the truss.
  if (cell) {
    const L = satLayout(cell, cellDesign(def, a));
    const cx = m.side * (width / 2 + L.hx + 0.8);
    return (
      <KitScope value={def.uid}>
        <group position={[cx, yC, 0]}>
          <Detailed distances={[0, Math.max(150, L.radius * 4)]}>
            <SatelliteHardware s={cell} design={cellDesign(def, a)} />
            <CellFar s={cell} />
          </Detailed>
        </group>
        <Hov k="structure" extra={`${kName} · ${tr("docking adapter", "adaptateur d'amarrage")}`}>
          <Rod k="structure" look="aluminium" a={[m.side * width / 2, yC, 0]} b={[cx - m.side * L.hx, yC, 0]} r={0.6} />
        </Hov>
      </KitScope>
    );
  }

  // Power and radiator segments: an ORU pallet bolted on the truss face, wings on masts off the
  // truss's ±Z faces (as on the ISS), so nothing floats.
  if (m.mount === "truss") {
    const depth = 2 * r;
    const px = m.side * (width / 2 + depth / 2 + 0.05);
    const root = width / 2 + WING_MAST;
    const oruN = def.kind === "power" ? Math.min(24, Math.max(2, Math.ceil(m.packed_m3 / 6))) : 0;
    const perRow = Math.max(1, Math.floor((width - 0.2) / (BATTERY_ORU.w + 0.1)));
    return (
      <KitScope value={def.uid}>
        <group position={[px, yC, 0]}>
          <Hov k="structure" extra={`${kName} · ${tr("pallet", "palette")} ${fmt(len, 1)} × ${fmt(width, 1)} × ${fmt(depth, 1)} m · ${mass(m.mass_kg)}`}>
            <Box k="structure" look={def.kind === "power" ? "whitePaint" : "mliSilver"} size={[depth, len, width * 0.96]} />
          </Hov>
          {Array.from({ length: oruN }, (_, i) => {
            const row = Math.floor(i / perRow), col = i % perRow;
            const rows = Math.ceil(oruN / perRow);
            return (
              <group key={i} position={[m.side * (depth / 2 + BATTERY_ORU.d / 2), (row - (rows - 1) / 2) * (BATTERY_ORU.h + 0.15), (col - (perRow - 1) / 2) * (BATTERY_ORU.w + 0.1)]} rotation={[0, Math.PI / 2, 0]}>
                <BatteryOru size={[BATTERY_ORU.w, BATTERY_ORU.h, BATTERY_ORU.d]} extra={tr(`${oruN} battery ORUs`, `${oruN} batteries (ORU)`)} />
              </group>
            );
          })}
          {def.kind === "power" ? (
            <group position={[m.side * (depth / 2 + 0.35), len / 2 - 0.7, 0]}>
              <PowerBox size={[0.6, 0.8, 1.2]} extra={`${tr("power distribution", "distribution d'énergie")} · ${power(m.gen_kw)}`} />
            </group>
          ) : (
            <group position={[m.side * (depth / 2 + 0.07), 0, 0]} rotation={[0, 0, -m.side * Math.PI / 2]}>
              <PumpPackage extra={tr("pump package", "groupe de pompage")} />
            </group>
          )}
        </group>
        {Array.from({ length: pairs }, (_, j) =>
          [1, -1].map((s) => (
            <group key={`${j}${s}`}>
              <Hov k="structure" extra={tr("wing mast", "mât d'aile")}>
                <Rod k="structure" look="aluminium" a={[0, yC + pairY(j), s * (width / 2)]} b={[0, yC + pairY(j), s * (root - 0.1)]} r={0.22} />
              </Hov>
              <group position={[0, yC + pairY(j), s * root]} rotation={s > 0 ? [0, 0, 0] : [Math.PI, 0, 0]}>
                {def.kind === "power" ? (
                  <>
                    <Sada r={0.35} />
                    <SolarWing length={m.wing_len_m} width={m.wing_width_m} extra={`${fmt(m.wing_len_m, 1)} × ${fmt(m.wing_width_m, 1)} m · ${tr("first mode", "1er mode")} ${fmt(m.wing_mode_hz ?? 0, 3)} Hz`} />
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
      <Hov k="structure" extra={tr("berthing adapter (IDSS class, 1.2 m hatch ring)", "adaptateur d'amarrage (classe IDSS, anneau de 1,2 m)")}>
        <Rod k="structure" look="aluminium" a={[m.side * width / 2, yC, 0]} b={[m.side * (width / 2 + ADAPTER + 0.05), yC, 0]} r={0.8} />
      </Hov>
      <group position={[xe, yC, 0]} rotation={[0, 0, -m.side * Math.PI / 2]}>
        <Hov k="structure" extra={`${kName} · ${fmt(len, 1)} m × ⌀ ${fmt(2 * r, 1)} m · ${mass(m.mass_kg)}`}>
          <Shell r={r} len={len} />
        </Hov>
        {def.kind === "compute" ? (
          <Detailed distances={[0, far]}>
            <ComputeInside r={r} len={len} gpus={m.gpus} perRack={gpu.gpus_per_rack} />
            <ComputeFar r={r} len={len} />
          </Detailed>
        ) : null}
        {def.kind === "core" ? (
          <>
            {Array.from({ length: cmgN }, (_, i) => {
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
              <group key={i} position={[((i % 2) - 0.5) * r, len / 2 - 0.4 - Math.floor(i / 2) * 0.6, -r - 0.05]} rotation={[-Math.PI / 2, 0, 0]}>
                <HallThruster extra={tr("Hall thrusters for reboost", "propulseurs Hall pour la remontée")} />
              </group>
            ))}
          </>
        ) : null}
        {def.kind === "comms" ? (
          Array.from({ length: islN }, (_, i) => {
            const ang = (i / islN) * Math.PI * 2;
            return (
              <group key={i} position={[Math.sin(ang) * r, 0, Math.cos(ang) * r]} rotation={[0, ang, 0]}>
                <group rotation={[Math.PI / 2, 0, 0]}>
                  <LaserTerminal dims={(isl.dims_m ?? [0.31, 0.29, 0.47]) as [number, number, number]} extra={`${islN} × ${isl.name}`} />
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
function Lines({ r, comX, width }: { r: AssemblyResult; comX: number; width: number }) {
  const A = catalog.assembly;
  const h = width / 2 - 0.25;
  return (
    <group>
      {r.segments.map((s, i) => {
        const y0 = comX - s.x0, y1 = comX - s.x1;
        const amps = (s.power_kw * 1000) / A.power_bus.voltage_v;
        const mm2 = amps / A.power_bus.current_density_a_mm2;
        const rc = Math.sqrt((2 * mm2 * A.power_bus.harness_factor) / Math.PI) / 1000 + 0.01;
        const rp = s.bore_mm / 2000 + A.fluid_lines.tube_wall_mm / 1000 + 0.012;
        const lbl = `${power(s.power_kw)} · ${fmt(mm2, 0)} mm² · ${power(s.heat_kw)} ${tr("of heat", "de chaleur")} · ⌀ ${fmt(s.bore_mm, 0)} mm`;
        return (
          <Hov key={i} k="lines" extra={lbl}>
            {s.power_kw > 0.5 ? <Rod k="lines" look="harnessOrange" a={[-h, y0, -h]} b={[-h, y1, -h]} r={rc} /> : null}
            {s.heat_kw > 0.5 ? (
              <>
                <Rod k="lines" look="coldBlue" a={[h, y0, -h]} b={[h, y1, -h]} r={rp} />
                <Rod k="lines" look="hotRed" a={[h, y0, -h + 2.2 * rp + 0.05]} b={[h, y1, -h + 2.2 * rp + 0.05]} r={rp} />
              </>
            ) : null}
          </Hov>
        );
      })}
    </group>
  );
}

interface Hover { extra: string; scope: string | null; x: number; y: number }

/** One truss with its lines and modules, in the truss frame (core at the origin). */
function TrussBody({ a, r }: { a: Assembly; r: AssemblyResult }) {
  const truss = catalog.assembly.trusses.find((t) => t.id === a.truss) ?? catalog.assembly.trusses[0];
  const comX = r.com.x;
  return (
    <>
      {/* truss coordinate s maps to y = comX - s, so its middle sits at comX - L/2 */}
      <Hov k="truss" extra={`${truss.name} · ${fmt(r.length_m, 0)} m · ${mass(r.mass.truss)}`} position={[0, comX - r.length_m / 2, 0]}>
        <Truss length={r.length_m} width={truss.width_m} bay={truss.bay_m} odMm={truss.longeron_od_mm} look={truss.id === "iss_its" ? "aluminium" : "carbon"} />
      </Hov>
      <Lines r={r} comX={comX} width={truss.width_m} />
      {r.modules.map((m, i) => (
        <ModuleModel key={m.uid} def={a.modules[i]} m={m} a={a} yC={comX - m.x_m} width={truss.width_m} />
      ))}
    </>
  );
}

const coreYOf = (r: AssemblyResult) => {
  const core = r.modules.find((m) => m.kind === "core");
  return core ? r.com.x - core.x_m : 0;
};

const NO_MORE: { a: Assembly; r: AssemblyResult }[] = [];

export default function Station3D({ a, r, more = NO_MORE, pitch = 0, hover, onHover, height = 560, fill = false, caption }: {
  a: Assembly; r: AssemblyResult; hover: string | null; onHover: (uid: string | null) => void; height?: number; fill?: boolean;
  /** Further parallel trusses (same frame, side by side along the wings' axis) and their spacing. */
  more?: { a: Assembly; r: AssemblyResult }[]; pitch?: number;
  /** Replaces the default caption (fill mode). */
  caption?: React.ReactNode;
}) {
  const kit = useKit(hover);
  const [tip, setTip] = useState<Hover | null>(null);
  const [reset, setReset] = useState(0);
  const [spin, setSpin] = useState(true);
  const mobile = useMemo(isMobile, []);
  const { gfx } = useGraphics();
  const truss = catalog.assembly.trusses.find((t) => t.id === a.truss) ?? catalog.assembly.trusses[0];
  const comX = r.com.x;
  const items = useMemo(() => [{ a, r }, ...more], [a, r, more]);
  const n = items.length;
  const zOf = (i: number) => (i - (n - 1) / 2) * pitch;
  const reach = Math.max(10, ...r.modules.map((m) => m.wing_len_m + 2 * m.body_radius_m + truss.width_m)) + ((n - 1) * pitch) / 2;
  const size = Math.max(r.length_m / 2, reach);
  const D = earthDistance(size);
  void comX;
  // Gravity gradient: the truss hangs towards the Earth (-Y). Inertial: it lies along the track (Z).
  const inertial = (a.attitude ?? "tea") === "tea";
  // Every truss is placed with its core at the origin, so the cores line up on the cross truss;
  // the camera aims at the middle of the trusses.
  const midY = items.reduce((s, it) => s + (it.r.modules.find((m) => m.kind === "core")?.x_m ?? it.r.com.x) - it.r.length_m / 2, 0) / n;
  const target: V3 = inertial ? [0, 0, midY] : [0, midY, 0];
  const period = useMemo(() => orbitInfo(a.altitude_km, a.orbit, a.inclination_deg, a.beta_worst_deg, catalog).period_min, [a.altitude_km, a.orbit, a.inclination_deg, a.beta_worst_deg]);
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
                <TrussBody a={it.a} r={it.r} />
              </group>
            ))}
            {n > 1 ? (
              <Hov k="truss" extra={tr(`Cross truss joining ${n} parallel trusses at their cores · ${fmt((n - 1) * pitch, 0)} m`, `Poutre transversale reliant ${n} poutres parallèles à leurs cœurs · ${fmt((n - 1) * pitch, 0)} m`)} position={[0, 0, 0]}>
                <group rotation={[Math.PI / 2, 0, 0]}>
                  <Truss length={(n - 1) * pitch} width={truss.width_m} bay={truss.bay_m} odMm={truss.longeron_od_mm} look={truss.id === "iss_its" ? "aluminium" : "carbon"} />
                </group>
              </Hov>
            ) : null}
            </group>
  ), [items, n, pitch, truss, inertial]);
  const tipModule = tip?.scope ? items.flatMap((x) => x.r.modules).find((m) => m.uid === tip.scope) : null;
  return (
    <div className={`as-3d ${fill ? "fill" : ""}`} style={{ height: fill ? "100%" : height }}>
      <Canvas camera={{ fov: 40, position: [200, 80, 300] }} shadows gl={{ antialias: false, powerPreference: "high-performance", logarithmicDepthBuffer: true }} style={{ background: "#000" }}>
        <Lights size={size} target={target} />
        <Stars key={gfx.stars} radius={D * 2.5} depth={D * 0.5} count={Math.round((mobile ? 2000 : 4000) * gfx.stars)} factor={D * 0.09} saturation={0.2} fade />
        <SunDisc size={size} />
        <Suspense fallback={null}>
          <EarthBelow size={size} altitudeKm={a.altitude_km} periodMin={period} />
        </Suspense>
        <KitProvider value={kit}>
          <HoverProvider value={api}>
            <Batch enter={api.enter} leave={api.leave}>
            {body}
            </Batch>
          </HoverProvider>
        </KitProvider>
        <OrbitControls makeDefault enableDamping zoomToCursor mouseButtons={NAV_BUTTONS} autoRotate={spin} autoRotateSpeed={0.3} onStart={() => setSpin(false)} minDistance={0.5} maxDistance={D * 0.3} />
        <CameraKeeper size={size} reset={reset} dir={inertial ? [0.8, 0.45, 0.4] : [0.7, 0.25, 0.67]} distance={Math.max(60, reach * 3.2, Math.max(...items.map((it) => it.r.length_m)) * 2)} target={target} />
        <KeyFly scale={size} />
        <Effects bloom={0.8} threshold={0.9} />
      </Canvas>
      {tip ? (
        <div className="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
          {tipModule ? <><b>{kindName(tipModule.kind)}</b> · {mass(tipModule.mass_kg)}<div className="muted">{tip.extra}</div></> : <b>{tip.extra}</b>}
        </div>
      ) : null}
      {fill ? (
        <>
          <div className="overlay tr">
            <button className="btn btn-ghost btn-sm" onClick={() => setReset((n) => n + 1)}>{tr("Recenter", "Recentrer")}</button>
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
          <button className="btn btn-ghost btn-sm" onClick={() => setReset((n) => n + 1)}>{tr("Recenter", "Recentrer")}</button>
          <div className="as-3d-hud"><GraphicsHud fly /></div>
          <span>{tr("Real size. Sun from the right, Earth below. Drag to turn, scroll to zoom: editing the satellite keeps your view.", "Taille réelle. Soleil à droite, Terre en dessous. Glissez pour tourner, molette pour zoomer : modifier la station garde votre vue.")}</span>
        </div>
      )}
    </div>
  );
}

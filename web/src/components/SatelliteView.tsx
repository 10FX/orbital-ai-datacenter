// 3D model of one satellite (or a station of docked cells) built from the budgets, at real scale (metres).
// Boxes and panels only: the goal is to respect dimensions, not to look like a render.
import { Canvas, useThree } from "@react-three/fiber";
import { Grid, Html, Line, OrbitControls, Stars } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { COMPONENT_COLORS, COMPONENT_LABELS, fmt, mass } from "../format";

interface Props {
  scenario: Scenario;
  result: ScenarioResult;
  highlight: string | null;
  onHover: (k: string | null) => void;
}

interface Hover { key: string; extra: string; x: number; y: number }

function Part(p: {
  k: string; position: [number, number, number]; size: [number, number, number];
  rotation?: [number, number, number]; color?: string; highlight: string | null;
  setHover: (h: Hover | null) => void; onHover: (k: string | null) => void; extra?: string; geometry?: ReactNode; opacity?: number;
}) {
  const on = p.highlight === p.k;
  const dim = p.highlight !== null && !on;
  return (
    <mesh
      position={p.position}
      rotation={p.rotation}
      onPointerMove={(e) => {
        e.stopPropagation();
        p.setHover({ key: p.k, extra: p.extra ?? "", x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY });
        p.onHover(p.k);
      }}
      onPointerOut={() => {
        p.setHover(null);
        p.onHover(null);
      }}
    >
      {p.geometry ?? <boxGeometry args={p.size} />}
      <meshStandardMaterial
        color={p.color ?? COMPONENT_COLORS[p.k]}
        emissive={on ? "#39c6ff" : "#000000"}
        emissiveIntensity={on ? 0.6 : 0}
        metalness={p.k === "solar" ? 0.3 : 0.2}
        roughness={0.6}
        transparent={dim || p.opacity !== undefined}
        opacity={dim ? 0.25 : p.opacity ?? 1}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function Frame({ size }: { size: number }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update: () => void } | null };
  const last = useRef(0);
  useEffect(() => {
    if (Math.abs(size - last.current) / Math.max(1, last.current) < 0.15) return;
    last.current = size;
    const d = size * 1.6 + 5;
    camera.position.set(d * 0.75, d * 0.45, d * 0.8);
    camera.near = Math.max(0.05, d / 2000);
    camera.far = d * 50;
    camera.updateProjectionMatrix();
    controls?.target.set(0, 0, 0);
    controls?.update();
  }, [size, camera, controls]);
  return null;
}

/** ISS footprint (~109 m truss x ~73 m) and a football pitch, drawn flat for scale. */
function ScaleRefs({ y, x = 0 }: { y: number; x?: number }) {
  const rect = (w: number, d: number): [number, number, number][] => [
    [x - w / 2, y, -d / 2], [x + w / 2, y, -d / 2], [x + w / 2, y, d / 2], [x - w / 2, y, d / 2], [x - w / 2, y, -d / 2],
  ];
  return (
    <group>
      <Line points={rect(73, 109)} color="#ffb547" lineWidth={1} dashed dashSize={2} gapSize={1} />
      <Html position={[x, y + 0.5, -58]} center style={{ color: "#ffb547", fontSize: 11, whiteSpace: "nowrap", pointerEvents: "none" }}>
        ISS footprint (109 m × 73 m)
      </Html>
    </group>
  );
}

function SatelliteModel({ scenario, result, highlight, setHover, onHover }: { scenario: Scenario; result: ScenarioResult; highlight: string | null; setHover: (h: Hover | null) => void; onHover: (k: string | null) => void }) {
  const s = result.sat;
  const g = s.geometry;
  const common = { highlight, setHover, onHover };

  // Racks in a grid along X/Z; bus = envelope.
  const [rw, rh, rd] = g.rack_dims_m;
  const cols = Math.ceil(Math.sqrt(g.racks));
  const rows = Math.ceil(g.racks / cols);
  const gap = 0.15;
  const busX = cols * (rw + gap) + 0.6;
  const busZ = rows * (rd + gap) + 0.6;
  const busY = rh + 0.8;

  const racks = [] as ReactNode[];
  for (let i = 0; i < g.racks; i++) {
    const cx = (i % cols) - (cols - 1) / 2;
    const cz = Math.floor(i / cols) - (rows - 1) / 2;
    racks.push(<Part key={`r${i}`} k="compute" position={[cx * (rw + gap), 0, cz * (rd + gap)]} size={[rw, rh, rd]} {...common} extra={`rack ${i + 1}/${g.racks}`} />);
  }

  // Solar wings: planes facing the sun (+X), extending along ±Z, stacked along Y.
  const wings = g.rad_panels;
  const pairs = Math.ceil(wings / 2);
  const wingW = g.wing_width_m;
  const wingL = g.wing_length_m;
  const solarParts = [] as ReactNode[];
  for (let k = 0; k < wings; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const idx = Math.floor(k / 2);
    const y = (idx - (pairs - 1) / 2) * (wingW + 1.0);
    const z0 = side * (busZ / 2 + 1.5 + wingL / 2);
    solarParts.push(
      <Part key={`w${k}`} k="solar" position={[0, y, z0]} size={[0.05, wingW, wingL]} {...common} extra={`wing ${k + 1}/${wings}: ${fmt(wingL, 1)} × ${fmt(wingW, 1)} m, first mode ${fmt(g.wing_mode_hz, 3)} Hz`} />,
      <mesh key={`m${k}`} position={[0, y, side * (busZ / 2 + 0.75)]}>
        <boxGeometry args={[0.12, 0.12, 1.5]} />
        <meshStandardMaterial color="#555c6b" />
      </mesh>,
    );
  }

  // Radiators: edge-on to the sun (plane XY), extending along ±Y, side by side along X.
  const radL = g.rad_length_m;
  const radW = g.rad_width_m;
  const perSide = Math.ceil(wings / 2);
  const radParts = [] as ReactNode[];
  for (let k = 0; k < wings; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const idx = Math.floor(k / 2);
    const x = (idx - (perSide - 1) / 2) * (radW + 0.6);
    radParts.push(
      <Part key={`rad${k}`} k="radiators" position={[x, side * (busY / 2 + 0.5 + radL / 2), 0]} size={[radW, radL, 0.05]} {...common} extra={`panel ${k + 1}/${wings}: ${fmt(radL, 1)} × ${fmt(radW, 1)} m at ${s.thermal.junction_k - catalog.thermal_loop.chip_to_radiator_dt_k} K`} />,
    );
  }

  // Battery, laser terminals, thrusters, tanks.
  const batSide = Math.cbrt(s.volume_l.battery / 1000);
  const islTerm = catalog.isl_terminals.find((t) => t.id === scenario.satellite.isl)!;
  const islDims = islTerm.dims_m;
  const tankR = Math.cbrt((3 * s.volume_l.propellant) / 1000 / (4 * Math.PI));

  return (
    <group>
      <Part k="structure" position={[0, 0, 0]} size={[busX, busY, busZ]} {...common} opacity={0.18} color="#8892a6" extra={`bus envelope ${fmt(busX, 1)} × ${fmt(busY, 1)} × ${fmt(busZ, 1)} m`} />
      {racks}
      {solarParts}
      {radParts}
      <Part k="battery" position={[-busX / 2 - batSide / 2 - 0.1, -busY / 4, 0]} size={[batSide, batSide, batSide]} {...common} extra={`${fmt(s.battery.energy_kwh, 0)} kWh`} />
      <Part k="propellant" position={[-busX / 2 - tankR - 0.1, busY / 4, 0]} size={[1, 1, 1]} geometry={<sphereGeometry args={[Math.max(0.1, tankR), 24, 16]} />} {...common} extra={`${mass(s.mass_kg.propellant)} argon`} />
      {Array.from({ length: Math.min(scenario.satellite.isl_count, 32) }, (_, i) => {
        const n = Math.min(scenario.satellite.isl_count, 32);
        const a = (i / n) * Math.PI * 2;
        return (
          <Part key={`isl${i}`} k="isl" position={[Math.cos(a) * (busX / 2 + 0.25), busY / 2 + 0.3, Math.sin(a) * (busZ / 2 + 0.25)]} size={islDims} {...common}
            extra={`${n} × ${islTerm.name}, ${fmt(s.perf.isl_gbps, 0)} Gbit/s total`} />
        );
      })}
      {Array.from({ length: Math.min(scenario.satellite.thruster_count, 16) }, (_, i) => {
        const n = Math.min(scenario.satellite.thruster_count, 16);
        return (
          <Part key={`thr${i}`} k="propulsion" position={[busX / 2 + 0.25, -busY / 2 + 0.3, ((i + 0.5) / n - 0.5) * busZ * 0.8]} rotation={[0, 0, -Math.PI / 2]} size={[1, 1, 1]}
            geometry={<coneGeometry args={[0.22, 0.5, 20]} />} {...common} extra={`${n} Hall thrusters`} />
        );
      })}
      {/* 1.8 m astronaut for scale */}
      <mesh position={[busX / 2 + 1.5, -busY / 2 + 0.9, busZ / 2 + 1.5]}>
        <capsuleGeometry args={[0.25, 1.3, 4, 12]} />
        <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.15} />
      </mesh>
    </group>
  );
}

function StationModel({ result, highlight }: { result: ScenarioResult; highlight: string | null }) {
  const cells = result.node.cells;
  const side = Math.sqrt(result.sat.area_m2.total);
  const cols = Math.ceil(Math.sqrt(cells));
  const ref = useRef<THREE.InstancedMesh>(null);
  const pitch = side * 1.02;
  useEffect(() => {
    const m = new THREE.Matrix4();
    for (let i = 0; i < cells; i++) {
      const x = (i % cols) - (cols - 1) / 2;
      const z = Math.floor(i / cols) - (Math.ceil(cells / cols) - 1) / 2;
      m.makeTranslation(x * pitch, 0, z * pitch);
      ref.current?.setMatrixAt(i, m);
    }
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, [cells, cols, pitch]);
  return (
    <group>
      <instancedMesh ref={ref} args={[undefined, undefined, cells]} key={cells}>
        <boxGeometry args={[side, 0.5, side]} />
        <meshStandardMaterial color={COMPONENT_COLORS.solar} emissive={highlight === "solar" ? "#39c6ff" : "#0a1840"} emissiveIntensity={0.4} metalness={0.3} roughness={0.5} />
      </instancedMesh>
    </group>
  );
}

export default function SatelliteView({ scenario, result, highlight, onHover }: Props) {
  const [hover, setHover] = useState<Hover | null>(null);
  const station = scenario.node.type === "station";
  const s = result.sat;
  const size = useMemo(() => {
    if (station) return result.node.span_m * 0.85;
    const g = s.geometry;
    const stack = (Math.ceil(g.rad_panels / 2) * (g.wing_width_m + 1)) / 2;
    return Math.max(g.wing_length_m + 4, g.rad_length_m + 3, stack + 2);
  }, [station, result.node.span_m, s.geometry]);

  return (
    <>
      <Canvas camera={{ fov: 45, position: [40, 25, 40] }} style={{ background: "radial-gradient(ellipse at 60% 40%, #121a33 0%, #05070d 70%)" }}>
        <ambientLight intensity={0.35} />
        <directionalLight position={[100, 30, 20]} intensity={2.2} />
        <directionalLight position={[-50, -20, -30]} intensity={0.3} color="#5f7cff" />
        <Stars radius={size * 20 + 200} depth={50} count={3000} factor={4} fade />
        {station ? <StationModel result={result} highlight={highlight} /> : <SatelliteModel scenario={scenario} result={result} highlight={highlight} setHover={setHover} onHover={onHover} />}
        <ScaleRefs y={station ? 0 : -size * 0.9} x={station ? result.node.span_m / 2 + 60 : 0} />
        <Grid position={[0, station ? -2.5 : -size * 0.9 - 0.5, 0]} args={[10, 10]} cellSize={station ? 10 : 1} sectionSize={station ? 100 : 10} infiniteGrid fadeDistance={size * 6} cellColor="#1b2540" sectionColor="#2b3a66" />
        <OrbitControls makeDefault enableDamping />
        <Frame size={size} />
      </Canvas>
      {hover && !station ? (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <b>{COMPONENT_LABELS[hover.key]}</b> · {mass(s.mass_kg[hover.key as keyof typeof s.mass_kg] as number)} · {fmt(s.volume_l[hover.key as keyof typeof s.volume_l] as number, 0)} L stowed
          {hover.extra ? <div className="muted">{hover.extra}</div> : null}
        </div>
      ) : null}
      <div className="overlay">
        {station ? (
          <>
            <b>{fmt(result.node.cells, 0)} cells</b> docked in a sheet of {fmt(result.node.span_m, 0)} m × {fmt(result.node.span_m, 0)} m ({fmt(result.node.area_m2 / 1e6, 3)} km²), {fmt(result.node.mass_kg / 1000, 0)} t.
            <div className="muted">Dashed outline: ISS footprint. Grid squares: 10 m and 100 m.</div>
          </>
        ) : (
          <>
            <b>Real scale.</b> Wings {fmt(s.geometry.wing_length_m, 1)} m × {fmt(s.geometry.wing_width_m, 1)} m ({s.geometry.rad_panels}), radiators {fmt(s.geometry.rad_length_m, 1)} m × {fmt(s.geometry.rad_width_m, 1)} m, {s.geometry.racks} rack{s.geometry.racks > 1 ? "s" : ""}.
            <div className="muted">White capsule = 1.8 m astronaut. Sun from +X. Hover a block for its mass and volume. Dashed outline: ISS.</div>
          </>
        )}
      </div>
    </>
  );
}

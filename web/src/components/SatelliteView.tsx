// 3D model of one satellite (or a station of docked cells) built from the budgets, at real scale (metres).
// Every block keeps the dimensions the engine computes; materials, textures and lighting are
// only there to make it read like flight hardware. The Earth below is drawn at the angular
// size it has from the orbit's altitude, with the sun along +X (dawn-dusk orbit).
import { Canvas } from "@react-three/fiber";
import { Grid, OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { COMPONENT_LABELS, fmt, mass } from "../format";
import { getLang, t } from "../i18n";
import { COMPONENT_LABELS_FR } from "../i18n/domain";
import Effects from "./Effects";
import { isMobile } from "./earth";
import { radiatorTexture, solarRoughness, solarTexture } from "./textures";
import { KitProvider, useKit } from "./hardware/kit";
import { HoverProvider, type HoverApi } from "./hardware/parts";
import { SatelliteHardware, satLayout } from "./hardware/Satellite";
import { RACK } from "./hardware/dims";
import { Astronaut, CameraKeeper, EarthBelow, Lights, ScaleRefs, SUN_DIR, SunDisc, earthDistance } from "./hardware/scene";

interface Props {
  scenario: Scenario;
  result: ScenarioResult;
  highlight: string | null;
  onHover: (k: string | null) => void;
}

interface Hover { key: string; extra: string; x: number; y: number }
const HIGHLIGHT = new THREE.Color("#39c6ff");

function StationModel({ result, highlight }: { result: ScenarioResult; highlight: string | null }) {
  const cells = result.node.cells;
  const side = Math.sqrt(result.sat.area_m2.total);
  // Each square cell is split as in the budget: solar blanket, then a strip of radiator.
  const fs = result.sat.area_m2.solar / result.sat.area_m2.total;
  const cols = Math.ceil(Math.sqrt(cells));
  const rowsN = Math.ceil(cells / cols);
  const solarRef = useRef<THREE.InstancedMesh>(null);
  const radRef = useRef<THREE.InstancedMesh>(null);
  const pitch = side * 1.02;
  const solarMat = useMemo(() => {
    // Coarser than the real 12.5 cm cells: at station scale the real pitch only makes moire.
    const map = solarTexture().clone();
    map.repeat.set(side / 6, (side * fs) / 6);
    map.needsUpdate = true;
    const rough = solarRoughness().clone();
    rough.repeat.copy(map.repeat);
    rough.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ map, roughnessMap: rough, color: "#b8c4dc", metalness: 0.35, roughness: 1, envMapIntensity: 0.9 });
  }, [side, fs]);
  const radMat = useMemo(() => {
    const map = radiatorTexture().clone();
    map.repeat.set(side / 2, (side * (1 - fs)) / 2);
    map.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ map, metalness: 0.05, roughness: 0.55 });
  }, [side, fs]);
  useEffect(() => {
    solarMat.emissive.set(highlight === "solar" ? HIGHLIGHT : "#000000");
    solarMat.emissiveIntensity = highlight === "solar" ? 0.4 : 0;
    radMat.emissive.set(highlight === "radiators" ? HIGHLIGHT : "#000000");
    radMat.emissiveIntensity = highlight === "radiators" ? 0.4 : 0;
  }, [highlight, solarMat, radMat]);
  useEffect(() => {
    const m = new THREE.Matrix4();
    for (let i = 0; i < cells; i++) {
      const x = ((i % cols) - (cols - 1) / 2) * pitch;
      const z = (Math.floor(i / cols) - (rowsN - 1) / 2) * pitch;
      m.makeTranslation(x, 0, z - (side * (1 - fs)) / 2);
      solarRef.current?.setMatrixAt(i, m);
      m.makeTranslation(x, 0, z + (side * fs) / 2);
      radRef.current?.setMatrixAt(i, m);
    }
    if (solarRef.current) solarRef.current.instanceMatrix.needsUpdate = true;
    if (radRef.current) radRef.current.instanceMatrix.needsUpdate = true;
  }, [cells, cols, rowsN, pitch, side, fs]);
  // Docking truss along the seams between cells, on the shaded side.
  const truss = useMemo(() => {
    const pts: number[] = [];
    const w = cols * pitch, d = rowsN * pitch;
    for (let i = 0; i <= cols; i++) {
      const x = (i - cols / 2) * pitch;
      pts.push(x, -0.4, -d / 2, x, -0.4, d / 2);
    }
    for (let j = 0; j <= rowsN; j++) {
      const z = (j - rowsN / 2) * pitch;
      pts.push(-w / 2, -0.4, z, w / 2, -0.4, z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [cols, rowsN, pitch]);
  // The sheet faces the sun, like any solar array.
  const quat = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), SUN_DIR), []);
  return (
    <group quaternion={quat}>
      <instancedMesh ref={solarRef} args={[undefined, solarMat, cells]} key={`s${cells}`}>
        <boxGeometry args={[side, 0.3, side * fs]} />
      </instancedMesh>
      <instancedMesh ref={radRef} args={[undefined, radMat, cells]} key={`r${cells}`}>
        <boxGeometry args={[side, 0.3, side * (1 - fs)]} />
      </instancedMesh>
      <lineSegments geometry={truss}>
        <lineBasicMaterial color="#9aa3b2" transparent opacity={0.5} />
      </lineSegments>
    </group>
  );
}

export default function SatelliteView({ scenario, result, highlight, onHover, bare = false }: Props & { bare?: boolean }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const [grid, setGrid] = useState(false);
  const [spin, setSpin] = useState(true);
  const [reset, setReset] = useState(0);
  const kit = useKit(highlight);
  const hoverApi = useMemo<HoverApi>(() => ({
    enter: (k, extra, e) => { setHover({ key: k, extra, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY }); onHover(k); },
    leave: () => { setHover(null); onHover(null); },
  }), [onHover]);
  const mobile = useMemo(isMobile, []);
  const station = scenario.node.type === "station";
  const s = result.sat;
  const lay = useMemo(() => satLayout(s, scenario.satellite), [s, scenario.satellite]);
  const size = station ? result.node.span_m * 0.85 : lay.radius;
  const gpu = catalog.gpus.find((g) => g.id === scenario.satellite.gpu);
  const host = catalog.hosts.find((h) => h.id === s.parts.host);
  const packedL = gpu && host ? (gpu.stowed_l + host.l_per_gpu) * gpu.gpus_per_rack : 0;
  const rackRatio = packedL > 0 ? (RACK.w * RACK.h * RACK.d * 1000) / packedL : 1;
  const D = earthDistance(size);

  return (
    <>
      <Canvas
        camera={{ fov: 45, position: [40, 25, 40] }}
        dpr={mobile ? [1, 1.5] : [1, 2]}
        gl={{ antialias: false, powerPreference: "high-performance" }}
        style={{ background: "#000" }}
      >
        <Lights />
        <Stars radius={D * 2.5} depth={D * 0.5} count={mobile ? 2500 : 5000} factor={D * 0.09} saturation={0.2} fade />
        <SunDisc size={size} />
        <Suspense fallback={null}>
          <EarthBelow size={size} altitudeKm={scenario.satellite.altitude_km} periodMin={s.orbit.period_min} />
        </Suspense>
        <KitProvider value={kit}>
          <HoverProvider value={hoverApi}>
            {station ? <StationModel result={result} highlight={highlight} /> : (
              <>
                <SatelliteHardware s={s} design={scenario.satellite} />
                <Astronaut position={[lay.hx + 1.1, 0, -lay.hz * 0.4]} />
              </>
            )}
          </HoverProvider>
        </KitProvider>
        {bare ? null : <ScaleRefs y={station ? 0 : -size * 0.9} x={station ? result.node.span_m / 2 + 60 : 0} />}
        {grid ? (
          <Grid position={[0, station ? -2.5 : -size * 0.9 - 0.5, 0]} args={[10, 10]} cellSize={station ? 10 : 1} sectionSize={station ? 100 : 10} infiniteGrid fadeDistance={size * 6} cellColor="#1b2540" sectionColor="#2b3a66" />
        ) : null}
        <OrbitControls makeDefault enableDamping autoRotate={spin} autoRotateSpeed={0.4} onStart={() => setSpin(false)} minDistance={0.3} maxDistance={D * 0.3} />
        <CameraKeeper size={size} reset={reset} />
        <Effects bloom={0.9} threshold={0.9} />
      </Canvas>
      {hover && !station ? (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <b>{(getLang() === "fr" ? COMPONENT_LABELS_FR : COMPONENT_LABELS)[hover.key]}</b> · {mass(s.mass_kg[hover.key as keyof typeof s.mass_kg] as number)} ·{" "}
          {fmt(s.volume_l[hover.key as keyof typeof s.volume_l] as number, 0)} {t.views.stowedL}
          {hover.extra ? <div className="muted">{hover.extra}</div> : null}
        </div>
      ) : null}
      {!bare ? (
        <>
      <div className="overlay tr">
        <button className="btn btn-ghost btn-sm" onClick={() => setReset((n) => n + 1)}>{t.views.recenter}</button>
        <label className="check">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> {t.views.scaleGrid(station ? "10 m / 100 m" : "1 m / 10 m")}
        </label>
      </div>
      <div className="overlay">
        {station ? (
          <>
            {t.views.stationCaption(fmt(result.node.cells, 0), fmt(result.node.span_m, 0), fmt(result.node.area_m2 / 1e6, 3), fmt(result.node.mass_kg / 1000, 0))}
            <div className="muted">{t.views.stationNote(fmt(scenario.satellite.altitude_km, 0))}</div>
          </>
        ) : (
          <>
            <b>{t.views.realScale}</b>
            {t.views.satCaption(fmt(s.geometry.wing_length_m, 1), fmt(s.geometry.wing_width_m, 1), s.geometry.rad_panels, fmt(s.geometry.rad_length_m, 1), fmt(s.geometry.rad_width_m, 1), s.geometry.racks)}
            <div className="muted">{t.views.satNote(fmt(scenario.satellite.altitude_km, 0))}</div>
            {rackRatio > 1.15 ? <div className="muted">{t.views.rackNote(fmt(rackRatio, 1))}</div> : null}
          </>
        )}
      </div>
        </>
      ) : null}
    </>
  );
}

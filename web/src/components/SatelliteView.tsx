// 3D model of one satellite (or a station of docked cells) built from the budgets, at real scale (metres).
// Every block keeps the dimensions the engine computes; materials, textures and lighting are
// only there to make it read like flight hardware. The Earth below is drawn at the angular
// size it has from the orbit's altitude, with the sun along +X (dawn-dusk orbit).
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Grid, Lightformer, Line, OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { COMPONENT_LABELS, fmt, mass } from "../format";
import { getLang, t } from "../i18n";
import { COMPONENT_LABELS_FR } from "../i18n/domain";
import Effects from "./Effects";
import { isMobile, makeAtmosphereMaterial, makeEarthMaterial, useEarthTextures, useGlowTexture } from "./earth";
import { radiatorTexture, solarRoughness, solarTexture } from "./textures";
import { KitProvider, useKit } from "./hardware/kit";
import { HoverProvider, type HoverApi } from "./hardware/parts";
import { SatelliteHardware, satLayout } from "./hardware/Satellite";
import { RACK } from "./hardware/dims";

interface Props {
  scenario: Scenario;
  result: ScenarioResult;
  highlight: string | null;
  onHover: (k: string | null) => void;
}

interface Hover { key: string; extra: string; x: number; y: number }

// Beta angle ~65 deg: the sun sits ~25 deg above the local horizon, inside the dawn-dusk range the model uses.
const SUN_DIR = new THREE.Vector3(1, 0.45, 0.08).normalize();
const HIGHLIGHT = new THREE.Color("#39c6ff");

/**
 * Frames the model once, when the view opens (or on "Recenter"). Editing the design never
 * moves the camera: only the clipping planes follow the zoom so close-ups stay sharp.
 */
function CameraKeeper({ size, reset }: { size: number; reset: number }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update: () => void } | null };
  const sizeRef = useRef(size);
  sizeRef.current = size;
  useEffect(() => {
    if (!controls) return;
    const d = sizeRef.current * 2.3 + 5;
    // ?cam=x,y,z[,tx,ty,tz] opens on a given viewpoint (used by the showcase captures).
    const cam = new URLSearchParams(window.location.search).get("cam")?.split(",").map(Number);
    if (reset === 0 && cam && cam.length >= 3 && cam.every(Number.isFinite)) {
      camera.position.set(cam[0], cam[1], cam[2]);
      controls.target.set(cam[3] ?? 0, cam[4] ?? 0, cam[5] ?? 0);
    } else {
      camera.position.set(d * 0.55, d * 0.32, d * 0.95);
      controls.target.set(0, 0, 0);
    }
    controls.update();
  }, [reset, camera, controls]);
  useFrame(() => {
    const dist = controls ? camera.position.distanceTo(controls.target) : 50;
    const near = Math.min(5, Math.max(0.01, dist / 2500));
    const far = earthDistance(sizeRef.current) * 4;
    if (Math.abs(camera.near - near) / near > 0.2 || camera.far !== far) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

/** Distance at which the backdrop Earth is drawn (scene units = metres of the model). */
const earthDistance = (size: number) => Math.max(30000, size * 400);

/** The Earth below, at the angular size it has from the orbit's altitude, turning at orbital rate. */
function EarthBelow({ size, altitudeKm, periodMin }: { size: number; altitudeKm: number; periodMin: number }) {
  const tex = useEarthTextures();
  const D = earthDistance(size);
  const Re = catalog.physics.earth_radius_km;
  const radius = (D * Re) / (Re + altitudeKm);
  const center = useMemo(() => new THREE.Vector3(0, -D, 0), [D]);
  const earthMat = useMemo(() => {
    const m = makeEarthMaterial(tex, SUN_DIR);
    m.uniforms.nightGain.value = 3;
    m.uniforms.hazeGain.value = 0.3;
    return m;
  }, [tex]);
  const atmoMat = useMemo(() => makeAtmosphereMaterial(SUN_DIR, center, radius, 0.012, 1.8), [center, radius]);
  const spin = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    // Ground track runs along Z: rotate about the orbit normal (X) at the orbital rate.
    if (spin.current) spin.current.rotation.x -= (dt * 2 * Math.PI) / (periodMin * 60);
  });
  return (
    <group position={center}>
      <group ref={spin} rotation={[0.35, 0, Math.PI / 2]}>
        <mesh material={earthMat} scale={radius}>
          <sphereGeometry args={[1, 160, 120]} />
        </mesh>
      </group>
      <mesh material={atmoMat} scale={radius * 1.07}>
        <sphereGeometry args={[1, 96, 64]} />
      </mesh>
    </group>
  );
}

function SunDisc({ size }: { size: number }) {
  const glow = useGlowTexture();
  const D = earthDistance(size) * 1.8;
  return (
    <group position={SUN_DIR.clone().multiplyScalar(D)}>
      <sprite scale={[D * 0.45, D * 0.45, 1]}>
        <spriteMaterial map={glow} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} color={[2.5, 2.3, 2]} fog={false} />
      </sprite>
    </group>
  );
}

/**
 * Text drawn into a canvas texture on a sprite. Used instead of drei's <Html>, whose separate
 * React root throws "removeChild ... not a child of this node" when the Canvas unmounts
 * (e.g. switching to the Optimiser tab).
 */
function TextLabel({ text, position, height = 0.022, color }: { text: string; position: [number, number, number]; height?: number; color: string }) {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d")!;
    const font = "600 44px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.font = font;
    c.width = Math.ceil(ctx.measureText(text).width) + 16;
    c.height = 60;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, 8, 31);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [text, color]);
  useEffect(() => () => tex.dispose(), [tex]);
  const aspect = tex.image.width / tex.image.height;
  // Constant size on screen, like an HTML label (height as a fraction of the viewport).
  return (
    <sprite position={position} scale={[height * aspect, height, 1]}>
      <spriteMaterial map={tex} transparent depthWrite={false} toneMapped={false} sizeAttenuation={false} />
    </sprite>
  );
}

/** ISS footprint (~109 m truss x ~73 m), drawn flat for scale. */
function ScaleRefs({ y, x = 0 }: { y: number; x?: number }) {
  const rect = (w: number, d: number): [number, number, number][] => [
    [x - w / 2, y, -d / 2], [x + w / 2, y, -d / 2], [x + w / 2, y, d / 2], [x - w / 2, y, d / 2], [x - w / 2, y, -d / 2],
  ];
  return (
    <group>
      <Line points={rect(73, 109)} color="#ffb547" lineWidth={1.2} dashed dashSize={2} gapSize={1} transparent opacity={0.8} />
      <TextLabel text={t.views.issFootprint} position={[x, y + 0.5, -58]} color="#ffb547" />
    </group>
  );
}

/** 1.8 m astronaut for scale: suit, backpack, gold visor. */
function Astronaut({ position }: { position: [number, number, number] }) {
  return (
    <group position={position} rotation={[0, -0.6, 0.15]}>
      <mesh position={[0, 0.05, 0]}>
        <capsuleGeometry args={[0.2, 0.75, 4, 12]} />
        <meshStandardMaterial color="#f2f2f0" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.1, -0.22]}>
        <boxGeometry args={[0.38, 0.55, 0.18]} />
        <meshStandardMaterial color="#e6e6e2" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.72, 0]}>
        <sphereGeometry args={[0.16, 20, 14]} />
        <meshStandardMaterial color="#f2f2f0" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.72, 0.07]}>
        <sphereGeometry args={[0.12, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2.2]} />
        <meshStandardMaterial color="#d9a441" metalness={1} roughness={0.12} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.12, -0.62, 0]}>
          <capsuleGeometry args={[0.08, 0.5, 4, 8]} />
          <meshStandardMaterial color="#f2f2f0" roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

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

function Lights() {
  return (
    <>
      <directionalLight position={SUN_DIR.clone().multiplyScalar(100)} intensity={3.2} color="#fff6e8" />
      {/* Earthshine from below (blue) and a faint fill so shadowed faces are not pure black. */}
      <hemisphereLight args={["#0b0e18", "#3d6fb0", 0.55]} />
      <ambientLight intensity={0.08} />
      <Environment resolution={64} frames={1}>
        <Lightformer form="rect" intensity={4} color="#fff3e0" position={[10, 1, 0]} scale={[4, 4, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.4} color="#4f86d9" position={[0, -10, 0]} scale={[30, 30, 1]} target={[0, 0, 0]} />
        <Lightformer form="ring" intensity={0.4} color="#ffffff" position={[-6, 6, 6]} scale={3} target={[0, 0, 0]} />
      </Environment>
    </>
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

// 3D model of one satellite (or a station of docked cells) built from the budgets, at real scale (metres).
// Every block keeps the dimensions the engine computes; materials, textures and lighting are
// only there to make it read like flight hardware. The Earth below is drawn at the angular
// size it has from the orbit's altitude, with the sun along +X (dawn-dusk orbit).
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Grid, Lightformer, Line, OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { COMPONENT_LABELS, fmt, mass } from "../format";
import Effects from "./Effects";
import { isMobile, makeAtmosphereMaterial, makeEarthMaterial, useEarthTextures, useGlowTexture } from "./earth";
import { mliTexture, rackTexture, radiatorTexture, solarRoughness, solarTexture } from "./textures";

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

interface Look {
  color?: string;
  map?: () => THREE.Texture;
  roughnessMap?: () => THREE.Texture;
  emissiveMap?: () => THREE.Texture;
  emissive?: string;
  emissiveIntensity?: number;
  metalness?: number;
  roughness?: number;
  /** texture repeats (metres along the face's u and v) */
  repeat?: [number, number];
  opacity?: number;
}

const LOOKS: Record<string, Look> = {
  solar: { map: solarTexture, roughnessMap: solarRoughness, metalness: 0.35, roughness: 1, color: "#8da3d6" },
  radiators: { map: radiatorTexture, metalness: 0.05, roughness: 0.55, color: "#ffffff" },
  compute: { map: () => rackTexture(false), emissiveMap: () => rackTexture(true), emissive: "#ffffff", emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.45, color: "#ffffff" },
  structure: { map: mliTexture, metalness: 0.9, roughness: 0.35, color: "#ffffff" },
  battery: { color: "#4a5160", metalness: 0.5, roughness: 0.5 },
  propellant: { color: "#c9ccd2", metalness: 1, roughness: 0.22 },
  isl: { color: "#d8dbe2", metalness: 0.7, roughness: 0.3 },
  propulsion: { color: "#9a7a3a", metalness: 0.9, roughness: 0.35 },
  thermal_loop: { color: "#c0c6cf", metalness: 0.8, roughness: 0.3 },
};

function useLookMaterial(k: string, look: Look | undefined, repeat?: [number, number]) {
  return useMemo(() => {
    const l = look ?? LOOKS[k] ?? {};
    const tex = (f?: () => THREE.Texture) => {
      if (!f) return null;
      const t = f().clone();
      const r = repeat ?? l.repeat ?? [1, 1];
      t.repeat.set(Math.max(0.05, r[0]), Math.max(0.05, r[1]));
      t.needsUpdate = true;
      return t;
    };
    return new THREE.MeshStandardMaterial({
      color: l.color ?? "#cccccc",
      map: tex(l.map),
      roughnessMap: tex(l.roughnessMap),
      emissiveMap: tex(l.emissiveMap),
      emissive: new THREE.Color(l.emissive ?? "#000000"),
      emissiveIntensity: l.emissiveIntensity ?? 0,
      metalness: l.metalness ?? 0.3,
      roughness: l.roughness ?? 0.6,
      side: THREE.DoubleSide,
      envMapIntensity: 0.9,
      transparent: l.opacity !== undefined,
      opacity: l.opacity ?? 1,
    });
  }, [k, look, repeat?.[0], repeat?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Part(p: {
  k: string; position: [number, number, number]; size: [number, number, number];
  rotation?: [number, number, number]; highlight: string | null; look?: Look; repeat?: [number, number];
  setHover: (h: Hover | null) => void; onHover: (k: string | null) => void; extra?: string; geometry?: ReactNode;
}) {
  const material = useLookMaterial(p.k, p.look, p.repeat);
  const on = p.highlight === p.k;
  const dim = p.highlight !== null && !on;
  const base = useMemo(() => ({ e: material.emissive.clone(), ei: material.emissiveIntensity, em: material.emissiveMap, o: material.opacity, t: material.transparent }), [material]);
  useEffect(() => {
    material.emissive.copy(on ? HIGHLIGHT : base.e);
    material.emissiveIntensity = on ? 0.9 : base.ei;
    material.emissiveMap = on ? null : base.em;
    material.transparent = dim || base.t;
    material.opacity = dim ? 0.18 : base.o;
    material.depthWrite = !dim;
    material.needsUpdate = true;
  }, [on, dim, material, base]);
  useEffect(() => () => {
    material.map?.dispose();
    material.roughnessMap?.dispose();
    material.emissiveMap?.dispose();
    material.dispose();
  }, [material]);
  return (
    <mesh
      position={p.position}
      rotation={p.rotation}
      material={material}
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
    </mesh>
  );
}

/** Thin aluminium member between two points (booms, struts, yokes). */
function Strut({ a, b, r = 0.06, color = "#aab1bd" }: { a: [number, number, number]; b: [number, number, number]; r?: number; color?: string }) {
  const { pos, quat, len } = useMemo(() => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    return { pos: va.add(vb).multiplyScalar(0.5), quat: q, len: d.length() };
  }, [a, b]);
  return (
    <mesh position={pos} quaternion={quat}>
      <cylinderGeometry args={[r, r, len, 10]} />
      <meshStandardMaterial color={color} metalness={0.85} roughness={0.3} />
    </mesh>
  );
}

function Frame({ size }: { size: number }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update: () => void } | null };
  const last = useRef(0);
  useEffect(() => {
    if (Math.abs(size - last.current) / Math.max(1, last.current) < 0.15) return;
    last.current = size;
    const d = size * 2.3 + 5;
    camera.position.set(d * 0.55, d * 0.32, d * 0.95);
    camera.near = Math.max(0.05, d / 1500);
    camera.far = earthDistance(size) * 4;
    camera.updateProjectionMatrix();
    controls?.target.set(0, 0, 0);
    controls?.update();
  }, [size, camera, controls]);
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
      <TextLabel text="ISS footprint (109 m × 73 m)" position={[x, y + 0.5, -58]} color="#ffb547" />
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
    racks.push(<Part key={`r${i}`} k="compute" position={[cx * (rw + gap), -0.2, cz * (rd + gap)]} size={[rw, rh, rd]} repeat={[1, 1]} {...common} extra={`rack ${i + 1}/${g.racks}`} />);
  }

  // Bus: aluminium frame with gold MLI on the three far walls; the near walls are cut away to show the racks.
  const hx = busX / 2, hy = busY / 2, hz = busZ / 2;
  const corners: [number, number, number][] = [];
  for (const x of [-hx, hx]) for (const y of [-hy, hy]) for (const z of [-hz, hz]) corners.push([x, y, z]);
  const edges: [number, number][] = [];
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
    const diff = [0, 1, 2].filter((a) => corners[i][a] !== corners[j][a]).length;
    if (diff === 1) edges.push([i, j]);
  }
  const wall = 0.04;
  const bus = (
    <group>
      {edges.map(([i, j], n) => <Strut key={`e${n}`} a={corners[i]} b={corners[j]} r={0.07} />)}
      <Part k="structure" position={[-hx, 0, 0]} size={[wall, busY, busZ]} repeat={[busZ, busY]} {...common} extra={`bus ${fmt(busX, 1)} × ${fmt(busY, 1)} × ${fmt(busZ, 1)} m, MLI blanket`} />
      <Part k="structure" position={[0, 0, -hz]} size={[busX, busY, wall]} repeat={[busX, busY]} {...common} extra={`bus ${fmt(busX, 1)} × ${fmt(busY, 1)} × ${fmt(busZ, 1)} m, MLI blanket`} />
      <Part k="structure" position={[0, -hy, 0]} size={[busX, wall, busZ]} repeat={[busX, busZ]} {...common} extra={`bus ${fmt(busX, 1)} × ${fmt(busY, 1)} × ${fmt(busZ, 1)} m, MLI blanket`} />
    </group>
  );

  // Solar wings: roll-out blankets facing the sun (+X) between two edge booms, extending along ±Z, stacked along Y.
  const wings = g.rad_panels;
  const pairs = Math.ceil(wings / 2);
  const wingW = g.wing_width_m;
  const wingL = g.wing_length_m;
  const solarParts = [] as ReactNode[];
  for (let k = 0; k < wings; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const idx = Math.floor(k / 2);
    const y = (idx - (pairs - 1) / 2) * (wingW + 1.0);
    const zRoot = side * (hz + 1.5);
    const zTip = side * (hz + 1.5 + wingL);
    const z0 = (zRoot + zTip) / 2;
    solarParts.push(
      <Part key={`w${k}`} k="solar" position={[0, y, z0]} size={[0.03, wingW, wingL]} repeat={[wingL, wingW]} {...common} extra={`wing ${k + 1}/${wings}: ${fmt(wingL, 1)} × ${fmt(wingW, 1)} m, first mode ${fmt(g.wing_mode_hz, 3)} Hz`} />,
      <Strut key={`bl${k}`} a={[0.08, y - wingW / 2 - 0.08, zRoot]} b={[0.08, y - wingW / 2 - 0.08, zTip]} r={0.09} />,
      <Strut key={`bu${k}`} a={[0.08, y + wingW / 2 + 0.08, zRoot]} b={[0.08, y + wingW / 2 + 0.08, zTip]} r={0.09} />,
      <Strut key={`tip${k}`} a={[0.08, y - wingW / 2 - 0.1, zTip]} b={[0.08, y + wingW / 2 + 0.1, zTip]} r={0.1} color="#8b929e" />,
      <Strut key={`root${k}`} a={[0.08, y - wingW / 2 - 0.1, zRoot]} b={[0.08, y + wingW / 2 + 0.1, zRoot]} r={0.14} color="#5a606b" />,
      <Strut key={`yoke${k}`} a={[0, Math.max(-hy, Math.min(hy, y)), side * hz]} b={[0.08, y, zRoot]} r={0.12} color="#8b929e" />,
    );
  }

  // Radiators: edge-on to the sun (plane XY), extending along ±Y, side by side along X, on a hinge arm.
  const radL = g.rad_length_m;
  const radW = g.rad_width_m;
  const perSide = Math.ceil(wings / 2);
  const radParts = [] as ReactNode[];
  for (let k = 0; k < wings; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const idx = Math.floor(k / 2);
    const x = (idx - (perSide - 1) / 2) * (radW + 0.6);
    const y0 = side * (hy + 0.5);
    radParts.push(
      <Part key={`rad${k}`} k="radiators" position={[x, side * (hy + 0.5 + radL / 2), 0]} size={[radW, radL, 0.05]} repeat={[radW, radL]} {...common} extra={`panel ${k + 1}/${wings}: ${fmt(radL, 1)} × ${fmt(radW, 1)} m at ${s.thermal.junction_k - catalog.thermal_loop.chip_to_radiator_dt_k} K`} />,
      <Strut key={`radarm${k}`} a={[x, side * hy, 0]} b={[x, y0, 0]} r={0.1} color="#8b929e" />,
      <Part key={`loop${k}`} k="thermal_loop" position={[x, y0, 0]} size={[1, 1, 1]} rotation={[0, 0, Math.PI / 2]} geometry={<cylinderGeometry args={[0.09, 0.09, radW, 12]} />} {...common} extra="pumped coolant manifold" />,
    );
  }

  // Battery, laser terminals, thrusters, tanks.
  const batSide = Math.cbrt(s.volume_l.battery / 1000);
  const islTerm = catalog.isl_terminals.find((t) => t.id === scenario.satellite.isl)!;
  const islDims = islTerm.dims_m;
  const tankR = Math.max(0.1, Math.cbrt((3 * s.volume_l.propellant) / 1000 / (4 * Math.PI)));
  const islN = Math.min(scenario.satellite.isl_count, 32);
  const thrN = Math.min(scenario.satellite.thruster_count, 16);
  const islR = Math.min(islDims[0], islDims[2]) / 2;

  return (
    <group>
      {bus}
      {racks}
      {solarParts}
      {radParts}
      <Part k="battery" position={[-hx - batSide / 2 - 0.05, -busY / 4, 0]} size={[batSide, batSide, batSide]} {...common} extra={`${fmt(s.battery.energy_kwh, 0)} kWh`} />
      <Part k="propellant" position={[-hx - tankR - 0.05, busY / 4, 0]} size={[1, 1, 1]} geometry={<sphereGeometry args={[tankR, 32, 20]} />} {...common} extra={`${mass(s.mass_kg.propellant)} argon`} />
      {Array.from({ length: islN }, (_, i) => {
        const a = (i / islN) * Math.PI * 2;
        const px = Math.cos(a) * (hx - islR), pz = Math.sin(a) * (hz - islR);
        return (
          <group key={`isl${i}`} position={[px, hy + islDims[1] / 2, pz]}>
            <Part k="isl" position={[0, 0, 0]} size={islDims} geometry={<cylinderGeometry args={[islR, islR * 1.1, islDims[1], 20]} />} {...common}
              extra={`${islN} × ${islTerm.name}, ${fmt(s.perf.isl_gbps, 0)} Gbit/s total`} />
            <mesh position={[0, islDims[1] / 2 + 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[islR * 0.6, 20]} />
              <meshBasicMaterial color={[3, 0.6, 1.4]} toneMapped={false} />
            </mesh>
          </group>
        );
      })}
      {Array.from({ length: thrN }, (_, i) => {
        const z = ((i + 0.5) / thrN - 0.5) * busZ * 0.8;
        return (
          <group key={`thr${i}`} position={[hx + 0.25, -hy + 0.35, z]} rotation={[0, 0, -Math.PI / 2]}>
            <Part k="propulsion" position={[0, 0, 0]} size={[1, 1, 1]} geometry={<cylinderGeometry args={[0.14, 0.24, 0.45, 24, 1, true]} />} {...common} extra={`${thrN} Hall thrusters`} />
            <mesh position={[0, 0.5, 0]}>
              <coneGeometry args={[0.2, 0.6, 20, 1, true]} />
              <meshBasicMaterial color={[0.6, 0.5, 2.2]} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
            </mesh>
          </group>
        );
      })}
      <Astronaut position={[hx + 1.5, -hy + 0.9, hz + 1.5]} />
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
  const mobile = useMemo(isMobile, []);
  const station = scenario.node.type === "station";
  const s = result.sat;
  const size = useMemo(() => {
    if (station) return result.node.span_m * 0.85;
    const g = s.geometry;
    const stack = (Math.ceil(g.rad_panels / 2) * (g.wing_width_m + 1)) / 2;
    return Math.max(g.wing_length_m + 4, g.rad_length_m + 3, stack + 2);
  }, [station, result.node.span_m, s.geometry]);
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
        {station ? <StationModel result={result} highlight={highlight} /> : <SatelliteModel scenario={scenario} result={result} highlight={highlight} setHover={setHover} onHover={onHover} />}
        {bare ? null : <ScaleRefs y={station ? 0 : -size * 0.9} x={station ? result.node.span_m / 2 + 60 : 0} />}
        {grid ? (
          <Grid position={[0, station ? -2.5 : -size * 0.9 - 0.5, 0]} args={[10, 10]} cellSize={station ? 10 : 1} sectionSize={station ? 100 : 10} infiniteGrid fadeDistance={size * 6} cellColor="#1b2540" sectionColor="#2b3a66" />
        ) : null}
        <OrbitControls makeDefault enableDamping autoRotate={spin} autoRotateSpeed={0.4} onStart={() => setSpin(false)} maxDistance={size * 8 + 40} />
        <Frame size={size} />
        <Effects bloom={0.9} threshold={0.9} />
      </Canvas>
      {hover && !station ? (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <b>{COMPONENT_LABELS[hover.key]}</b> · {mass(s.mass_kg[hover.key as keyof typeof s.mass_kg] as number)} · {fmt(s.volume_l[hover.key as keyof typeof s.volume_l] as number, 0)} L stowed
          {hover.extra ? <div className="muted">{hover.extra}</div> : null}
        </div>
      ) : null}
      {!bare ? (
        <>
      <div className="overlay tr">
        <label className="check">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Scale grid ({station ? "10 m / 100 m" : "1 m / 10 m"})
        </label>
      </div>
      <div className="overlay">
        {station ? (
          <>
            <b>{fmt(result.node.cells, 0)} cells</b> docked in a sheet of {fmt(result.node.span_m, 0)} m × {fmt(result.node.span_m, 0)} m ({fmt(result.node.area_m2 / 1e6, 3)} km²), {fmt(result.node.mass_kg / 1000, 0)} t.
            <div className="muted">Dashed outline: ISS footprint. Earth drawn at its true size from {fmt(scenario.satellite.altitude_km, 0)} km.</div>
          </>
        ) : (
          <>
            <b>Real scale.</b> Wings {fmt(s.geometry.wing_length_m, 1)} m × {fmt(s.geometry.wing_width_m, 1)} m ({s.geometry.rad_panels}), radiators {fmt(s.geometry.rad_length_m, 1)} m × {fmt(s.geometry.rad_width_m, 1)} m, {s.geometry.racks} rack{s.geometry.racks > 1 ? "s" : ""}.
            <div className="muted">Astronaut = 1.8 m. Bus walls cut away to show the racks. Sun from +X, Earth below at its true size from {fmt(scenario.satellite.altitude_km, 0)} km. Hover a block for its mass and volume.</div>
          </>
        )}
      </div>
        </>
      ) : null}
    </>
  );
}

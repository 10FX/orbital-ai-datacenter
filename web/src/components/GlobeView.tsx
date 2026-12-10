// Fleet on the globe: real orbits (circular, Keplerian), nodes moving in real time
// (accelerated), laser links coloured by whether they carry the workload.
// Earth: day/night textures, clouds, ocean glint and an atmosphere lit by the sun.
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import { fleetSlots, slotPosition, type OrbitalSlot } from "../engine/orbit";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { fmt } from "../format";
import Effects from "./Effects";
import { isMobile, makeAtmosphereMaterial, makeEarthMaterial, useEarthTextures, useGlowTexture } from "./earth";

const R = catalog.physics.earth_radius_km;
const SUN = new THREE.Vector3(1, 0.15, 0.25).normalize();
const MAX_DRAWN = 6000;

function Earth({ timeRef }: { timeRef: React.MutableRefObject<number> }) {
  const tex = useEarthTextures();
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(() => makeEarthMaterial(tex, SUN), [tex]);
  useFrame(() => {
    // Earth turns under the inertial orbits: 360 deg per sidereal day. Clouds drift slowly.
    if (mesh.current) mesh.current.rotation.y = (timeRef.current / 86164) * Math.PI * 2;
    material.uniforms.cloudShift.value = (timeRef.current / 86164) * 0.02;
  });
  return (
    <mesh ref={mesh} material={material}>
      <sphereGeometry args={[1, 128, 96]} />
    </mesh>
  );
}

function Atmosphere() {
  const material = useMemo(() => makeAtmosphereMaterial(SUN, new THREE.Vector3(), 1, 0.016, 1.5), []);
  return (
    <mesh material={material} scale={1.1}>
      <sphereGeometry args={[1, 96, 64]} />
    </mesh>
  );
}

function Sun() {
  const glow = useGlowTexture();
  const p = useMemo(() => SUN.clone().multiplyScalar(60), []);
  return (
    <group position={p}>
      <sprite scale={[26, 26, 1]}>
        <spriteMaterial map={glow} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} color={[2.2, 2.0, 1.7]} />
      </sprite>
      <mesh>
        <sphereGeometry args={[0.9, 24, 16]} />
        <meshBasicMaterial color={[8, 7, 5.5]} toneMapped={false} />
      </mesh>
    </group>
  );
}

const orbitMaterial = new THREE.LineBasicMaterial({ color: "#4f8fff", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });

function OrbitLines({ slots }: { slots: OrbitalSlot[] }) {
  const lines = useMemo(() => {
    const seen = new Set<number>();
    const out: THREE.Line[] = [];
    for (const s of slots) {
      if (seen.has(s.plane)) continue;
      seen.add(s.plane);
      const pts: THREE.Vector3[] = [];
      const period = 2 * Math.PI * Math.sqrt(s.radiusKm ** 3 / catalog.physics.mu_km3_s2);
      for (let k = 0; k <= 240; k++) {
        const [x, y, z] = slotPosition({ ...s, u0Deg: 0 }, (k / 240) * period, catalog);
        pts.push(new THREE.Vector3(x / R, y / R, z / R));
      }
      out.push(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), orbitMaterial));
    }
    return out;
  }, [slots]);
  useEffect(() => () => lines.forEach((l) => l.geometry.dispose()), [lines]);
  return (
    <group>
      {lines.map((l, i) => (
        <primitive key={i} object={l} />
      ))}
    </group>
  );
}

// Nodes: soft glowing points, white in sunlight, dim red in Earth's shadow.
const nodeVertex = /* glsl */ `
  attribute vec3 color;
  uniform float size;
  uniform float pixelRatio;
  varying vec3 vColor;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = max(2.5 * pixelRatio, size * pixelRatio * 900.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const nodeFragment = /* glsl */ `
  varying vec3 vColor;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float core = smoothstep(0.45, 0.0, r);
    float halo = pow(1.0 - r, 2.0);
    gl_FragColor = vec4(vColor * (core * 2.4 + halo * 0.7), 1.0);
  }`;

// Laser links: a dim beam with bright pulses running from node to node.
const linkVertex = /* glsl */ `
  attribute float along;
  varying float vAlong;
  void main() {
    vAlong = along;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const linkFragment = /* glsl */ `
  uniform vec3 color;
  uniform float time;
  varying float vAlong;
  void main() {
    float p = fract(vAlong * 3.0 - time * 0.9);
    float pulse = smoothstep(0.78, 0.97, p) * smoothstep(1.0, 0.97, p);
    gl_FragColor = vec4(color * (0.55 + pulse * 3.0), 1.0);
  }`;

function Fleet({ slots, timeRef, speed, linkOk, station, linkPairs, linkColor }: {
  slots: OrbitalSlot[]; timeRef: React.MutableRefObject<number>; speed: number; linkOk: boolean; station: boolean; linkPairs: [number, number][]; linkColor?: string;
}) {
  const dpr = useThree((s) => s.viewport.dpr);
  const nodes = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(slots.length * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(slots.length * 3), 3));
    return g;
  }, [slots]);
  const links = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(linkPairs.length * 6), 3));
    const along = new Float32Array(linkPairs.length * 2);
    for (let k = 0; k < linkPairs.length; k++) along[k * 2 + 1] = 1;
    g.setAttribute("along", new THREE.BufferAttribute(along, 1));
    return g;
  }, [linkPairs]);
  useEffect(() => () => {
    nodes.dispose();
    links.dispose();
  }, [nodes, links]);

  const size = station ? 0.07 : slots.length > 500 ? 0.016 : 0.03;
  const nodeMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { size: { value: size }, pixelRatio: { value: dpr } },
        vertexShader: nodeVertex,
        fragmentShader: nodeFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [size, dpr],
  );
  const linkMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { color: { value: new THREE.Color(linkColor ?? (linkOk ? "#2cff9a" : "#ff3b55")) }, time: { value: 0 } },
        vertexShader: linkVertex,
        fragmentShader: linkFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [linkOk, linkColor],
  );
  const lit = station ? [1.6, 1.25, 0.6] : [1.1, 1.15, 1.3];
  const dark = [0.5, 0.12, 0.1];

  useFrame((state, dt) => {
    timeRef.current += dt * speed;
    const t = timeRef.current;
    const pos = nodes.attributes.position.array as Float32Array;
    const col = nodes.attributes.color.array as Float32Array;
    for (let i = 0; i < slots.length; i++) {
      const [x, y, z] = slotPosition(slots[i], t, catalog);
      const px = x / R, py = y / R, pz = z / R;
      pos[i * 3] = px;
      pos[i * 3 + 1] = py;
      pos[i * 3 + 2] = pz;
      // Cylindrical Earth shadow.
      const s = px * SUN.x + py * SUN.y + pz * SUN.z;
      const qx = px - s * SUN.x, qy = py - s * SUN.y, qz = pz - s * SUN.z;
      const c = s < 0 && qx * qx + qy * qy + qz * qz < 1 ? dark : lit;
      col[i * 3] = c[0];
      col[i * 3 + 1] = c[1];
      col[i * 3 + 2] = c[2];
    }
    nodes.attributes.position.needsUpdate = true;
    nodes.attributes.color.needsUpdate = true;
    const lp = links.attributes.position.array as Float32Array;
    for (let k = 0; k < linkPairs.length; k++) {
      const [a, b] = linkPairs[k];
      lp[k * 6] = pos[a * 3];
      lp[k * 6 + 1] = pos[a * 3 + 1];
      lp[k * 6 + 2] = pos[a * 3 + 2];
      lp[k * 6 + 3] = pos[b * 3];
      lp[k * 6 + 4] = pos[b * 3 + 1];
      lp[k * 6 + 5] = pos[b * 3 + 2];
    }
    links.attributes.position.needsUpdate = true;
    linkMat.uniforms.time.value = state.clock.elapsedTime;
  });

  return (
    <group>
      <lineSegments geometry={links} material={linkMat} frustumCulled={false} />
      <points geometry={nodes} material={nodeMat} frustumCulled={false} />
    </group>
  );
}

/** Opening move: the camera glides in from afar. */
function Intro({ from, to }: { from: THREE.Vector3; to: THREE.Vector3 }) {
  const camera = useThree((s) => s.camera);
  const start = useRef<number | null>(null);
  useFrame((state) => {
    if (start.current === null) start.current = state.clock.elapsedTime;
    const k = Math.min(1, (state.clock.elapsedTime - start.current) / 2.8);
    if (k >= 1) return;
    const e = 1 - Math.pow(1 - k, 3);
    camera.position.lerpVectors(from, to, e);
    camera.lookAt(0, 0, 0);
  });
  return null;
}

const CAM_FROM = new THREE.Vector3(5.5, 3.2, 8);
const CAM_TO = new THREE.Vector3(0.4, 1.25, 3.9);
const CAM_HERO = new THREE.Vector3(1.6, 1.25, 3.9);

export default function GlobeView({ scenario, result, variant = "full", speed: speedProp }: {
  scenario: Scenario;
  result: ScenarioResult;
  /** "hero": decorative, no overlays or controls, neutral link colour. "bare": no overlays (embeds, renders). */
  variant?: "full" | "hero" | "bare";
  speed?: number;
}) {
  const [speedState, setSpeed] = useState(60);
  const speed = speedProp ?? speedState;
  const hero = variant === "hero";
  const [spin, setSpin] = useState(true);
  const mobile = useMemo(isMobile, []);
  const timeRef = useRef(0);
  const allSlots = useMemo(() => fleetSlots(scenario, catalog), [scenario]);
  const slots = useMemo(() => allSlots.slice(0, MAX_DRAWN), [allSlots]);
  const bw = result.limits.find((l) => l.id === "isl_bandwidth");
  const range = result.limits.find((l) => l.id === "isl_range");
  const linkOk = (!bw || bw.ratio <= 1) && (!range || range.ratio <= 1);
  const station = scenario.node.type === "station";

  // In-plane ring links + links to the same index in the next plane (if within range).
  const linkPairs = useMemo(() => {
    const pairs: [number, number][] = [];
    const isl = catalog.isl_terminals.find((t) => t.id === scenario.satellite.isl)!;
    if (scenario.satellite.isl_count === 0 || slots.length < 2) return pairs;
    const { planes, per_plane, layout } = scenario.fleet;
    const idx = (p: number, j: number) => p * per_plane + j;
    if (layout === "cluster") {
      for (let i = 0; i + 1 < slots.length; i++) pairs.push([i, i + 1]);
      return pairs;
    }
    for (let p = 0; p < planes; p++) {
      for (let j = 0; j < per_plane; j++) {
        if (per_plane > 1 && (per_plane > 2 || j === 0)) pairs.push([idx(p, j), idx(p, (j + 1) % per_plane)]);
        if (planes > 1 && scenario.satellite.isl_count >= 4 && result.fleet.neighbour_km < isl.range_km) {
          const q = (p + 1) % planes;
          if (q !== 0 || planes > 2) pairs.push([idx(p, j), idx(q, j)]);
        }
      }
    }
    return pairs.filter(([a, b]) => a < slots.length && b < slots.length);
  }, [scenario, slots.length, result.fleet.neighbour_km]);

  const o = result.sat.orbit;
  return (
    <>
      <Canvas
        camera={{ fov: 40, position: CAM_FROM.toArray(), near: 0.01, far: 300 }}
        dpr={mobile ? [1, 1.5] : [1, 2]}
        gl={{ antialias: false, powerPreference: "high-performance" }}
        style={{ background: "#000" }}
      >
        <Stars radius={90} depth={40} count={mobile ? 3000 : 7000} factor={3.2} saturation={0.2} fade speed={0.3} />
        <Sun />
        <Suspense fallback={null}>
          <Earth timeRef={timeRef} />
        </Suspense>
        <Atmosphere />
        <OrbitLines slots={slots} />
        <Fleet slots={slots} timeRef={timeRef} speed={speed} linkOk={linkOk} station={station} linkPairs={linkPairs} linkColor={hero ? "#9cc3ff" : undefined} />
        <Intro from={CAM_FROM} to={hero ? CAM_HERO : CAM_TO} />
        <OrbitControls makeDefault enablePan={false} enableZoom={!hero} enableDamping minDistance={1.25} maxDistance={12} autoRotate={spin} autoRotateSpeed={hero ? 0.25 : 0.35} onStart={() => setSpin(false)} />
        <Effects bloom={1.1} threshold={0.75} />
      </Canvas>
      {variant === "full" ? (
        <>
      <div className="overlay tr">
        <div className="row" style={{ gridTemplateColumns: "1fr 150px", margin: 0 }}>
          <label>Time ×{speed}</label>
          <input type="range" min={0} max={600} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
        </div>
      </div>
      <div className="overlay">
        <b>{fmt(result.fleet.nodes, 0)} {station ? "station" : "satellite"}{result.fleet.nodes === 1 ? "" : "s"}</b> at {fmt(scenario.satellite.altitude_km, 0)} km,{" "}
        {scenario.satellite.orbit === "sso_dawn_dusk" ? "dawn-dusk sun-synchronous" : "inclined"} ({fmt(o.inclination_deg, 1)}°), period {fmt(o.period_min, 1)} min.
        <div className="muted">
          {scenario.fleet.layout === "cluster"
            ? `Formation of ${result.fleet.nodes} nodes ${fmt(scenario.fleet.cluster_spacing_km, 2)} km apart (looks like one dot at this scale).`
            : result.fleet.nodes === 1
              ? "A single node, so no inter-satellite links are needed."
              : `${scenario.fleet.planes} plane${scenario.fleet.planes === 1 ? "" : "s"} × ${scenario.fleet.per_plane}, nearest neighbour ${fmt(result.fleet.neighbour_km, 0)} km.`}{" "}
          {result.fleet.nodes > 1 && (
            <>
              Links are <span style={{ color: linkOk ? "var(--ok)" : "var(--bad)" }}>{linkOk ? "sufficient" : "the bottleneck"}</span> for the workload.
            </>
          )}
          {allSlots.length > MAX_DRAWN ? ` Showing ${MAX_DRAWN} of ${allSlots.length}.` : ""} Sun at +X. Red dots are in Earth's shadow.
        </div>
      </div>
        </>
      ) : null}
    </>
  );
}

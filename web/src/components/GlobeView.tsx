// Fleet on the globe: real orbits (circular, Keplerian), nodes moving in real time
// (accelerated), laser links coloured by whether they carry the workload.
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import { fleetSlots, slotPosition, type OrbitalSlot } from "../engine/orbit";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { fmt } from "../format";

const R = catalog.physics.earth_radius_km;
const SUN = new THREE.Vector3(1, 0.15, 0.25).normalize();
const MAX_DRAWN = 6000;

function Earth({ timeRef }: { timeRef: React.MutableRefObject<number> }) {
  const base = import.meta.env.BASE_URL;
  const [day, night] = useLoader(THREE.TextureLoader, [`${base}textures/earth_atmos_2048.jpg`, `${base}textures/earth_lights_2048.png`]);
  day.colorSpace = THREE.SRGBColorSpace;
  night.colorSpace = THREE.SRGBColorSpace;
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { dayMap: { value: day }, nightMap: { value: night }, sunDir: { value: SUN } },
        vertexShader: `
          varying vec2 vUv; varying vec3 vN;
          void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform sampler2D dayMap; uniform sampler2D nightMap; uniform vec3 sunDir;
          varying vec2 vUv; varying vec3 vN;
          void main() {
            float d = dot(normalize(vN), sunDir);
            vec3 dayC = texture2D(dayMap, vUv).rgb * (0.15 + 1.1 * max(d, 0.0));
            vec3 nightC = texture2D(nightMap, vUv).rgb * vec3(1.0, 0.85, 0.6) * 1.4;
            float k = smoothstep(-0.12, 0.18, d);
            gl_FragColor = vec4(mix(nightC + dayC * 0.05, dayC, k), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [day, night],
  );
  useFrame(() => {
    // Earth turns under the inertial orbits: 360 deg per sidereal day.
    if (mesh.current) mesh.current.rotation.y = (timeRef.current / 86164) * Math.PI * 2;
  });
  return (
    <mesh ref={mesh} material={material}>
      <sphereGeometry args={[1, 96, 64]} />
    </mesh>
  );
}

function Atmosphere() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `varying vec3 vN; varying vec3 vV;
          void main() { vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying vec3 vN; varying vec3 vV;
          void main() { float f = pow(1.0 - abs(dot(vN, vV)), 3.0); gl_FragColor = vec4(0.35, 0.6, 1.0, 1.0) * f * 1.4; }`,
      }),
    [],
  );
  return (
    <mesh material={material} scale={1.06}>
      <sphereGeometry args={[1, 64, 48]} />
    </mesh>
  );
}

function OrbitLines({ slots }: { slots: OrbitalSlot[] }) {
  const lines = useMemo(() => {
    const seen = new Set<number>();
    const out: THREE.BufferGeometry[] = [];
    for (const s of slots) {
      if (seen.has(s.plane)) continue;
      seen.add(s.plane);
      const pts: THREE.Vector3[] = [];
      const period = 2 * Math.PI * Math.sqrt(s.radiusKm ** 3 / catalog.physics.mu_km3_s2);
      for (let k = 0; k <= 180; k++) {
        const [x, y, z] = slotPosition({ ...s, u0Deg: 0 }, (k / 180) * period, catalog);
        pts.push(new THREE.Vector3(x / R, y / R, z / R));
      }
      out.push(new THREE.BufferGeometry().setFromPoints(pts));
    }
    return out;
  }, [slots]);
  return (
    <group>
      {lines.map((g, i) => (
        <primitive key={i} object={new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#5aa9ff", transparent: true, opacity: 0.28 }))} />
      ))}
    </group>
  );
}

function Fleet({ slots, timeRef, speed, linkOk, station, linkPairs }: {
  slots: OrbitalSlot[]; timeRef: React.MutableRefObject<number>; speed: number; linkOk: boolean; station: boolean; linkPairs: [number, number][];
}) {
  const inst = useRef<THREE.InstancedMesh>(null);
  const linkGeo = useMemo(() => new THREE.BufferGeometry(), []);
  const linkPos = useMemo(() => new Float32Array(linkPairs.length * 6), [linkPairs]);
  useMemo(() => linkGeo.setAttribute("position", new THREE.BufferAttribute(linkPos, 3)), [linkGeo, linkPos]);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const pos = useMemo(() => new Float32Array(slots.length * 3), [slots]);
  const size = station ? 0.03 : slots.length > 500 ? 0.008 : 0.014;

  useFrame((_, dt) => {
    timeRef.current += dt * speed;
    const t = timeRef.current;
    for (let i = 0; i < slots.length; i++) {
      const [x, y, z] = slotPosition(slots[i], t, catalog);
      pos[i * 3] = x / R; pos[i * 3 + 1] = y / R; pos[i * 3 + 2] = z / R;
      m.makeTranslation(x / R, y / R, z / R);
      inst.current?.setMatrixAt(i, m);
    }
    if (inst.current) inst.current.instanceMatrix.needsUpdate = true;
    for (let k = 0; k < linkPairs.length; k++) {
      const [a, b] = linkPairs[k];
      linkPos.set([pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2], pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]], k * 6);
    }
    (linkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={inst} args={[undefined, undefined, slots.length]} key={slots.length}>
        <boxGeometry args={[size, size, size]} />
        <meshBasicMaterial color={station ? "#ffd27a" : "#ffffff"} />
      </instancedMesh>
      <lineSegments geometry={linkGeo}>
        <lineBasicMaterial color={linkOk ? "#3ecf8e" : "#ff5d6c"} transparent opacity={0.75} />
      </lineSegments>
    </group>
  );
}

export default function GlobeView({ scenario, result }: { scenario: Scenario; result: ScenarioResult }) {
  const [speed, setSpeed] = useState(60);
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
      <Canvas camera={{ fov: 40, position: [2.2, 1.6, 3.2], near: 0.01, far: 200 }} style={{ background: "#03050b" }}>
        <Stars radius={60} depth={30} count={6000} factor={3} fade />
        <Suspense fallback={null}>
          <Earth timeRef={timeRef} />
        </Suspense>
        <Atmosphere />
        <mesh position={SUN.clone().multiplyScalar(40)}>
          <sphereGeometry args={[0.8, 24, 16]} />
          <meshBasicMaterial color="#fff3c4" />
        </mesh>
        <OrbitLines slots={slots} />
        <Fleet slots={slots} timeRef={timeRef} speed={speed} linkOk={linkOk} station={station} linkPairs={linkPairs} />
        <OrbitControls makeDefault enablePan={false} minDistance={1.3} maxDistance={12} />
      </Canvas>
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
          {allSlots.length > MAX_DRAWN ? ` Showing ${MAX_DRAWN} of ${allSlots.length}.` : ""} Sun is the yellow dot (+X).
        </div>
      </div>
    </>
  );
}

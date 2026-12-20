// Fleet on the globe: real orbits (circular, Keplerian), nodes moving in real time
// (accelerated), laser links coloured by whether they carry the workload.
// Earth: day/night textures, clouds, ocean glint and an atmosphere lit by the sun.
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import { fleetLinkPairs, pulseInterval } from "../engine/optical";
import { visibleLink } from "../engine/visibility";
import { fleetSlots, slotPosition, type OrbitalSlot } from "../engine/orbit";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { fmt } from "../format";
import { t } from "../i18n";
import Effects from "./Effects";
import GraphicsHud from "./GraphicsHud";
import { useGraphics } from "./graphics";
import { isMobile, makeAtmosphereMaterial, makeEarthMaterial, useCompiled, useEarthTextures, useGlowTexture } from "./earth";

const R = catalog.physics.earth_radius_km;
export const SUN = new THREE.Vector3(1, 0.15, 0.25).normalize();
const MAX_DRAWN = 6000;

export function Earth({ timeRef, light = false, onReady }: { timeRef: React.MutableRefObject<number>; light?: boolean; onReady?: () => void }) {
  const { gfx } = useGraphics();
  // light: the 2048 px NASA set, so the landing globe shows up at once (the 4K/8K sets stall the page for about a second).
  const tex = useEarthTextures(light ? 2048 : gfx.earthRes, light);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(() => makeEarthMaterial(tex, SUN), [tex]);
  const shown = useCompiled(material);
  const frames = useRef(0);
  useFrame(() => {
    if (shown && frames.current++ === 2) onReady?.();
    // Earth turns under the inertial orbits: 360 deg per sidereal day. Clouds drift slowly.
    if (mesh.current) mesh.current.rotation.y = (timeRef.current / 86164) * Math.PI * 2;
    material.uniforms.cloudShift.value = (timeRef.current / 86164) * 0.02;
  });
  return (
    <mesh ref={mesh} material={material} visible={shown}>
      <sphereGeometry args={[1, gfx.earthSeg[0], gfx.earthSeg[1]]} />
    </mesh>
  );
}

export function Atmosphere() {
  const material = useMemo(() => makeAtmosphereMaterial(SUN, new THREE.Vector3(), 1, 0.016, 1.5), []);
  return (
    <mesh material={material} scale={1.1}>
      <sphereGeometry args={[1, 96, 64]} />
    </mesh>
  );
}

export function Sun() {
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

export function OrbitLines({ slots, color }: { slots: OrbitalSlot[]; color?: string }) {
  const material = useMemo(() => (color ? new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }) : orbitMaterial), [color]);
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
      out.push(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), material));
    }
    return out;
  }, [slots, material]);
  useEffect(() => () => { if (material !== orbitMaterial) material.dispose(); }, [material]);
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
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 color;
  uniform float size;
  uniform float pixelRatio;
  varying vec3 vColor;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float depth = -mv.z / length(modelMatrix[0].xyz);
    gl_PointSize = clamp(size * 900.0 / depth, 2.5, 16.0) * pixelRatio;
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }`;
const nodeFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColor;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float core = smoothstep(0.45, 0.0, r);
    float halo = pow(1.0 - r, 2.0);
    #include <logdepthbuf_fragment>
    gl_FragColor = vec4(vColor * (core * 2.4 + halo * 0.7), 1.0);
  }`;

// Two vertices per segment. The per-link offset keeps large fleets from
// flashing in unison, and no part of the link is lit between transmissions.
export function packetMaterial(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: color }, time: { value: 0 }, reduced: { value: matchMedia("(prefers-reduced-motion: reduce)").matches } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float interval;
      uniform float time;
      uniform bool reduced;
      varying float delta;
      void main() {
        float age = mod(time + interval * fract(float(gl_VertexID / 2) * 0.618034), interval);
        float head = reduced ? 0.42 : age / min(0.42, interval * 0.62);
        delta = head - float(gl_VertexID % 2);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      uniform vec3 color;
      varying float delta;
      void main() {
        if (delta < -0.02 || delta > 0.14) discard;
        float pulse = smoothstep(-0.02,0.,delta)*(1.-smoothstep(0.,0.14,delta));
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(color * 2.8 * pulse, 1.);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

export function Fleet({ gbps, slots, timeRef, speed, linkOk, station, linkPairs, linkColor, tint, advance = true, posOut, rangeKm = Infinity, hideFirst = false, sunlight = SUN }: {
  rangeKm?: number; hideFirst?: boolean; gbps: number; sunlight?: THREE.Vector3;
  slots: OrbitalSlot[]; timeRef: React.MutableRefObject<number>; speed: number; linkOk: boolean; station: boolean; linkPairs: [number, number][]; linkColor?: string;
  /** Sunlit node colour (RGB, may exceed 1 for glow). */
  tint?: number[];
  /** Whether this fleet moves the shared clock (only one fleet should). */
  advance?: boolean;
  /** Receives the node positions (Earth radii) every frame, for the close-up models. */
  posOut?: React.MutableRefObject<Float32Array | null>;
}) {
  // Circular slots in one shell share angular speed. Rotate two precomputed
  // basis vectors per node instead of doing trigonometry per slot per frame.
  const path = useMemo(() => {
    const rate = slots.length ? Math.sqrt(catalog.physics.mu_km3_s2 / slots[0].radiusKm ** 3) : 1;
    const rows = new Float64Array(slots.length * 6);
    slots.forEach((s, i) => {
      rows.set(slotPosition(s, 0, catalog), i * 6);
      rows.set(slotPosition(s, Math.PI / (2 * rate), catalog), i * 6 + 3);
    });
    return { rate, rows };
  }, [slots]);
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
    const intervals = new Float32Array(linkPairs.length * 2).fill(pulseInterval(gbps));
    g.setAttribute("interval", new THREE.BufferAttribute(intervals, 1));
    return g;
  }, [linkPairs, gbps]);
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
  const linkMat = useMemo(() => packetMaterial(new THREE.Color(linkColor ?? (linkOk ? "#2cff9a" : "#ff3b55"))), [linkOk, linkColor]);
  const lit = tint ?? (station ? [1.6, 1.25, 0.6] : [1.1, 1.15, 1.3]);
  const dark = [0.5, 0.12, 0.1];
  // A paused or transitioning fleet only animates the shader pulses.
  const lastTime = useRef(Number.NaN);
  useEffect(() => { lastTime.current = Number.NaN; }, [nodes, links, hideFirst, rangeKm, sunlight, lit[0], lit[1], lit[2]]);
  useEffect(() => () => nodeMat.dispose(), [nodeMat]);
  useEffect(() => () => linkMat.dispose(), [linkMat]);

  useFrame((state, dt) => {
    if (advance) timeRef.current += dt * speed;
    const t = timeRef.current;
    linkMat.uniforms.time.value = state.clock.elapsedTime;
    if (lastTime.current === t) return;
    lastTime.current = t;
    const pos = nodes.attributes.position.array as Float32Array;
    const col = nodes.attributes.color.array as Float32Array;
    const u = Math.cos(t * path.rate) / R, v = Math.sin(t * path.rate) / R;
    const a = path.rows;
    for (let i = 0; i < slots.length; i++) {
      const row = i * 6;
      const px = a[row]*u + a[row+3]*v, py = a[row+1]*u + a[row+4]*v, pz = a[row+2]*u + a[row+5]*v;
      pos[i * 3] = px;
      pos[i * 3 + 1] = py;
      pos[i * 3 + 2] = pz;
      // Cylindrical Earth shadow.
      const s = px * sunlight.x + py * sunlight.y + pz * sunlight.z;
      const qx = px - s * sunlight.x, qy = py - s * sunlight.y, qz = pz - s * sunlight.z;
      const c = s < 0 && qx * qx + qy * qy + qz * qz < 1 ? dark : lit;
      col[i * 3] = c[0];
      col[i * 3 + 1] = c[1];
      col[i * 3 + 2] = c[2];
    }
    nodes.setDrawRange(hideFirst ? 1 : 0, Math.max(0, slots.length - (hideFirst ? 1 : 0)));
    nodes.attributes.position.needsUpdate = true;
    nodes.attributes.color.needsUpdate = true;
    if (posOut) posOut.current = pos;
    const lp = links.attributes.position.array as Float32Array;
    let n = 0;
    for (let k = 0; k < linkPairs.length; k++) {
      const pair = linkPairs[k], i = pair[0] * 3, j = pair[1] * 3;
      if (!visibleLink(pos[i], pos[i+1], pos[i+2], pos[j], pos[j+1], pos[j+2], 1, rangeKm / R)) continue;
      lp[n++] = pos[i]; lp[n++] = pos[i+1]; lp[n++] = pos[i+2];
      lp[n++] = pos[j]; lp[n++] = pos[j+1]; lp[n++] = pos[j+2];
    }
    links.setDrawRange(0, n / 3);
    links.attributes.position.needsUpdate = true;
  });

  return (
    <group>
      <lineSegments geometry={links} material={linkMat} frustumCulled={false} />
      <points geometry={nodes} material={nodeMat} frustumCulled={false} />
    </group>
  );
}

/** Opening move: the camera glides in from afar. */
export function Intro({ from, to }: { from: THREE.Vector3; to: THREE.Vector3 }) {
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

/** Calls back once the Earth's textures are on the GPU and a few frames have been drawn. */
export default function GlobeView({ scenario, result, variant = "full", speed: speedProp, onReady }: {
  scenario: Scenario;
  result: ScenarioResult;
  /** "hero": decorative, no overlays or controls, neutral link colour. "bare": no overlays (embeds, renders). */
  variant?: "full" | "hero" | "bare";
  speed?: number;
  /** Fired when the globe is fully drawn (the landing page waits for it before animating its text). */
  onReady?: () => void;
}) {
  const [speedState, setSpeed] = useState(60);
  const speed = speedProp ?? speedState;
  const hero = variant === "hero";
  const [spin, setSpin] = useState(true);
  const mobile = useMemo(isMobile, []);
  const { gfx } = useGraphics();
  const timeRef = useRef(0);
  const allSlots = useMemo(() => fleetSlots(scenario, catalog), [scenario]);
  const slots = useMemo(() => allSlots.slice(0, MAX_DRAWN), [allSlots]);
  const bw = result.limits.find((l) => l.id === "isl_bandwidth");
  const range = result.limits.find((l) => l.id === "isl_range");
  const laser = catalog.isl_terminals.find(t => t.id === scenario.satellite.isl);
  const linkOk = !result.limits.some(l => l.id === "isl_terminals" && l.ratio > 1) && (!bw || bw.ratio <= 1) && (!range || range.ratio <= 1);
  const station = scenario.node.type === "station";

  const linkPairs = useMemo(() => fleetLinkPairs(scenario, slots.length), [scenario, slots.length]);

  const o = result.sat.orbit;
  return (
    <>
      <Canvas
        camera={{ fov: 40, position: CAM_FROM.toArray(), near: 0.01, far: 300 }}
        gl={{ antialias: false, powerPreference: "high-performance" }}
        style={{ background: "#000" }}
      >
        <Stars key={gfx.stars} radius={90} depth={40} count={Math.round((mobile ? 3000 : 7000) * gfx.stars)} factor={3.2} saturation={0.2} fade speed={0.3} />
        <Sun />
        <Suspense fallback={null}>
          <Earth timeRef={timeRef} light={hero} onReady={onReady} />
        </Suspense>
        <Atmosphere />
        <OrbitLines slots={slots} />
        <Fleet gbps={laser?.gbps ?? 0} slots={slots} timeRef={timeRef} speed={speed} linkOk={linkOk} station={station} rangeKm={laser?.range_km ?? 0} linkPairs={linkPairs} linkColor={hero ? "#9cc3ff" : undefined} />
        <Intro from={CAM_FROM} to={hero ? CAM_HERO : CAM_TO} />
        <OrbitControls makeDefault enablePan={false} enableZoom={!hero} enableDamping minDistance={1.25} maxDistance={12} autoRotate={spin} autoRotateSpeed={hero ? 0.25 : 0.35} onStart={() => setSpin(false)} />
        <Effects bloom={1.1} threshold={0.75} />
      </Canvas>
      {variant === "full" ? (
        <>
      <div className="overlay tr">
        <div className="row" style={{ gridTemplateColumns: "1fr 150px", margin: 0 }}>
          <label>
            {t.views.time} ×{speed}
          </label>
          <input type="range" min={0} max={600} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
        </div>
        <GraphicsHud />
      </div>
      <div className="overlay">
        <b>{t.views.globeHead(fmt(result.fleet.nodes, 0), station, result.fleet.nodes !== 1)}</b>
        {t.views.globeAt(fmt(scenario.satellite.altitude_km, 0), scenario.satellite.orbit === "sso_dawn_dusk", fmt(o.inclination_deg, 1), fmt(o.period_min, 1))}
        <div className="muted">
          {scenario.fleet.layout === "cluster"
            ? t.views.formation(fmt(result.fleet.nodes, 0), fmt(scenario.fleet.cluster_spacing_km, 2))
            : result.fleet.nodes === 1
              ? t.views.single
              : t.views.planes(scenario.fleet.planes, scenario.fleet.per_plane, fmt(result.fleet.neighbour_km, 0))}{" "}
          {result.fleet.nodes > 1 && (
            <>
              {t.views.links1}
              <span style={{ color: linkOk ? "var(--ok)" : "var(--bad)" }}>{linkOk ? t.views.linksOk : t.views.linksBad}</span>
              {t.views.links2}
            </>
          )}
          {allSlots.length > MAX_DRAWN ? t.views.showing(MAX_DRAWN, allSlots.length) : ""}
          {t.views.sunNote}
        </div>
      </div>
        </>
      ) : null}
    </>
  );
}

// Several groups on one globe: each group in its colour with its own laser mesh,
// plus live links between groups whenever their closest nodes are within range.
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import { slotPosition, type OrbitalSlot } from "../engine/orbit";
import { Atmosphere, Earth, Fleet, Intro, OrbitLines, SUN, Sun, fleetLinkPairs } from "../components/GlobeView";
import { RevealGlobe, type OrbitFlight } from "../components/OrbitFlight";
import Effects from "../components/Effects";
import { useGraphics } from "../components/graphics";
import { isMobile } from "../components/earth";
import type { ScenarioResult } from "../engine/scenario";
import { groupSlots, pairRangeKm, thin, type OrbitGroup } from "./constellation";
import { SatelliteHardware } from "../components/hardware/Satellite";
import { StationCells } from "../components/hardware/Station";
import { SUN_DIR } from "../components/hardware/scene";
import { KitProvider, useKit } from "../components/hardware/kit";
import { HoverProvider, type HoverApi } from "../components/hardware/parts";
import { Batch } from "../components/hardware/batch";

const NO_HOVER: HoverApi = { enter: () => undefined, leave: () => undefined };
const noop = () => undefined;

const R = catalog.physics.earth_radius_km;
const MAX_PER_GROUP = 3000;
const CAM_FROM = new THREE.Vector3(5.5, 3.2, 8);
const CAM_TO = new THREE.Vector3(1.9, 1.15, 3.5); // on the day side, the terminator still in view

const tintOf = (hex: string) => {
  const c = new THREE.Color(hex);
  return [c.r * 1.5, c.g * 1.5, c.b * 1.5];
};

/** Between each pair of groups, the closest two nodes get a link while they are in range. */
function CrossLinks({ groups, slots, timeRef }: { groups: OrbitGroup[]; slots: OrbitalSlot[][]; timeRef: React.MutableRefObject<number> }) {
  const pairs = useMemo(() => {
    const out: { a: number; b: number; range: number }[] = [];
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
      const range = pairRangeKm(groups[a], groups[b]);
      if (range > 0) out.push({ a, b, range });
    }
    return out;
  }, [groups]);
  const few = useMemo(() => slots.map((s) => thin(s, 120)), [slots]);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(Math.max(1, pairs.length) * 6), 3));
    return g;
  }, [pairs]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => new THREE.LineBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), []);
  useFrame(() => {
    const t = timeRef.current;
    const pos = few.map((s) => s.map((x) => slotPosition(x, t, catalog)));
    const arr = geo.attributes.position.array as Float32Array;
    pairs.forEach(({ a, b, range }, k) => {
      let best = Infinity, pa = pos[a][0], pb = pos[b][0];
      for (const p of pos[a]) for (const q of pos[b]) {
        const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
        if (d < best) { best = d; pa = p; pb = q; }
      }
      const on = Math.sqrt(best) <= range;
      const v = on ? [pa[0], pa[1], pa[2], pb[0], pb[1], pb[2]] : [0, 0, 0, 0, 0, 0];
      for (let i = 0; i < 6; i++) arr[k * 6 + i] = v[i] / R;
    });
    geo.attributes.position.needsUpdate = true;
  });
  return <lineSegments geometry={geo} material={mat} frustumCulled={false} />;
}

/** Shared clocks: `vis` moves the orbits on screen, `age` is the mission time (both in seconds). */
export interface MissionClock {
  vis: number;
  age: number;
  speed: number;
  playing: boolean;
  maxAge: number;
  onEnd?: () => void;
}

/** On screen the orbits never run faster than x600 (beyond, they would strobe); the mission age runs at the chosen speed. */
const VIS_MAX = 600;
function Clock({ clock, timeRef, cap = VIS_MAX }: { clock: React.MutableRefObject<MissionClock>; timeRef: React.MutableRefObject<number>; cap?: number }) {
  useFrame((_, dt) => {
    const c = clock.current;
    if (!c.playing) return;
    const d = Math.min(dt, 0.1);
    c.vis += d * Math.min(c.speed, cap);
    c.age += d * c.speed;
    if (c.age >= c.maxAge) {
      c.age = c.maxAge;
      c.playing = false;
      c.onEnd?.();
    }
    timeRef.current = c.vis;
  });
  return null;
}

// Close-up satellites: a small bus with two wings facing the sun, drawn at real size, or a few
// pixels wide when real size would vanish. Only shown once the camera is close to the fleet.
function makeSatGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return g.toNonIndexed();
  };
  const bus = new THREE.BoxGeometry(0.12, 0.12, 0.12);
  parts.push(paint(bus, new THREE.Color("#c9a24a")));
  for (const sx of [-1, 1]) {
    const w = new THREE.BoxGeometry(0.42, 0.16, 0.006);
    w.translate(sx * 0.29, 0, 0);
    parts.push(paint(w, new THREE.Color("#1b2c5c")));
  }
  const rad = new THREE.BoxGeometry(0.1, 0.006, 0.22);
  rad.translate(0, -0.09, 0);
  parts.push(paint(rad, new THREE.Color("#e8ecf2")));
  const merged = mergeGeometries(parts.map((g) => { g.deleteAttribute("uv"); return g; }))!;
  merged.computeVertexNormals();
  return merged;
}

function FleetModels({ count, posRef, spanR, skipFirst = false }: { count: number; posRef: React.MutableRefObject<Float32Array | null>; spanR: number; skipFirst?: boolean }) {
  const geo = useMemo(makeSatGeometry, []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.4, roughness: 0.45 }), []);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const camera = useThree((st) => st.camera);
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), SUN), []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  const sc = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  useFrame(() => {
    const im = mesh.current, pos = posRef.current;
    if (!im || !pos) return;
    let n = 0;
    for (let i = skipFirst ? 1 : 0; i < count && i * 3 + 2 < pos.length; i++) {
      p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      const d = p.distanceTo(camera.position);
      if (d > 0.45) continue;
      // Real wingspan, or ~0.4 % of the distance so a ship stays readable from a few hundred km.
      const s = Math.max(spanR, d * 0.004);
      im.setMatrixAt(n++, m.compose(p, q, sc.set(s, s, s)));
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[geo, mat, Math.max(1, count)]} frustumCulled={false} />;
}

/**
 * The followed satellite drawn with the builder's hardware (racks, wings, radiators, thrusters…)
 * at real size, riding its orbit: its belly toward the Earth and its wings toward the sun, as in
 * the Satellites view. Model units are metres; one scene unit is the Earth's radius.
 */
function FollowedHardware({ posRef, scenario, result }: { posRef: { current: Float32Array | null }; scenario: OrbitGroup["scenario"]; result: ScenarioResult }) {
  const g = useRef<THREE.Group>(null);
  const kit = useKit(null);
  const station = scenario.node.type === "station";
  // Model frame: +Y away from the Earth, the sun along SUN_DIR.
  const local = useMemo(() => {
    const y = new THREE.Vector3(0, 1, 0);
    const z = new THREE.Vector3().crossVectors(SUN_DIR, y).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    return new THREE.Matrix4().makeBasis(x, y, z);
  }, []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const ax = useMemo(() => new THREE.Vector3(), []);
  const az = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const pos = posRef.current, o = g.current;
    if (!pos || pos.length < 3 || !o) return;
    o.position.set(pos[0], pos[1], pos[2]);
    up.copy(o.position).normalize();
    az.crossVectors(SUN, up);
    if (az.lengthSq() < 1e-8) az.set(0, 0, 1);
    az.normalize();
    ax.crossVectors(up, az);
    m.makeBasis(ax, up, az).multiply(local.clone().invert());
    o.quaternion.setFromRotationMatrix(m);
  });
  const body = useMemo(
    () => (station ? <StationCells s={result.sat} design={scenario.satellite} cells={result.node.cells} /> : <SatelliteHardware s={result.sat} design={scenario.satellite} />),
    [station, result.sat, result.node.cells, scenario.satellite],
  );
  return (
    <group ref={g} scale={1 / (R * 1000)}>
      <Suspense fallback={null}>
        <KitProvider value={kit}>
          <HoverProvider value={NO_HOVER}>
            <Batch enter={null} leave={noop}>{body}</Batch>
          </HoverProvider>
        </KitProvider>
      </Suspense>
    </group>
  );
}

/** Keeps the near plane close when the camera skims the fleet, without losing depth far out. */
/**
 * Close-up on one satellite of a group: the camera flies next to it, then rides along
 * (target and camera move with it), so it can still be orbited and zoomed. Mounted after
 * the fleets so it reads this frame's positions.
 */
function Follow({ focus, posRefs, spanR }: {
  focus: number | null; posRefs: { current: Float32Array | null }[]; spanR: number[];
}) {
  const controls = useThree((st) => st.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const camera = useThree((st) => st.camera);
  const last = useRef<THREE.Vector3 | null>(null);
  const p = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    last.current = null;
    if (focus === null && controls) {
      // Back to the globe: look at the Earth again from a little above the fleet.
      const d = Math.max(camera.position.length(), 2.8);
      camera.position.setLength(d);
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }, [focus, controls, camera]);
  useFrame(() => {
    if (focus === null || !controls) return;
    const pos = posRefs[focus]?.current;
    if (!pos || pos.length < 3) return;
    p.set(pos[0], pos[1], pos[2]);
    if (!last.current) {
      // Fly in: a few spans away on the sun's side, a little above, so the lit face of the
      // wings shows and the Earth's limb runs behind.
      const s = spanR[focus] ?? 1e-5;
      const up = p.clone().normalize();
      const dir = SUN.clone().multiplyScalar(0.8).addScaledVector(up, 0.5).add(new THREE.Vector3(0, 1, 0).cross(up).normalize().multiplyScalar(0.35)).normalize();
      camera.position.copy(p).addScaledVector(dir, s * 3.2);
      controls.target.copy(p);
      controls.update();
      last.current = p.clone();
      return;
    }
    camera.position.add(p.clone().sub(last.current));
    controls.target.copy(p);
    last.current.copy(p);
  });
  return null;
}

function NearPlane() {
  const camera = useThree((st) => st.camera) as THREE.PerspectiveCamera;
  useFrame((st) => {
    const controls = st.controls as unknown as { target: THREE.Vector3 } | null;
    const toTarget = controls ? camera.position.distanceTo(controls.target) : Infinity;
    const alt = Math.min(camera.position.length() - 1, toTarget);
    const near = Math.min(0.01, Math.max(1e-8, alt * 0.05));
    if (Math.abs(camera.near - near) / near > 0.2) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

const NONE: OrbitalSlot[] = [];

export interface FleetLook { alive: boolean; tone: "ok" | "warn" }

export default function ConstellationGlobe({ groups, results, clock, looks, focus = null, flight, onReady }: {
  flight?: OrbitFlight | null; onReady?: () => void;
  groups: OrbitGroup[]; results: ScenarioResult[]; clock: React.MutableRefObject<MissionClock>;
  /** Group whose first satellite the camera rides along with, or null for the whole globe. */
  focus?: number | null;
  /** Per group: still in orbit, and whether a limit has been passed (drawn amber). */
  looks?: FleetLook[];
}) {
  const skipIntro = useRef(!!flight || window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const mobile = useMemo(isMobile, []);
  const { gfx } = useGraphics();
  const timeRef = useRef(clock.current.vis);
  const slots = useMemo(() => groups.map((g) => groupSlots(g).slice(0, MAX_PER_GROUP)), [groups]);
  const linkPairs = useMemo(() => groups.map((g, i) => fleetLinkPairs(g.scenario, slots[i].length, results[i]?.fleet.neighbour_km ?? 0)), [groups, slots, results]);
  const posRefs = useMemo(() => groups.map(() => ({ current: null as Float32Array | null })), [groups]);
  // Closest zoom: a little above the lowest orbit, so the satellites stay in front of the camera.
  const lowest = groups.length ? Math.min(...groups.map((g) => g.scenario.satellite.altitude_km)) : 600;
  const minDist = 1 + Math.max(60, lowest + 120) / catalog.physics.earth_radius_km;
  const spanR = results.map((r) => (r?.node.span_m ?? 50) / 1000 / R);
  const following = focus !== null && focus < groups.length;
  const shown = slots.map((s, i) => (looks?.[i]?.alive === false ? NONE : s));
  return (
    <Canvas camera={{ fov: 40, position: (skipIntro.current ? CAM_TO : CAM_FROM).toArray(), near: 0.01, far: 300 }} gl={{ antialias: false, powerPreference: "high-performance", logarithmicDepthBuffer: true }} style={{ background: "#000" }}>
      <Clock clock={clock} timeRef={timeRef} cap={following ? 20 : VIS_MAX} />
      <NearPlane />
      <directionalLight position={SUN.clone().multiplyScalar(10)} intensity={2.6} />
      <ambientLight intensity={0.15} />
      <Stars key={gfx.stars} radius={90} depth={40} count={Math.round((mobile ? 3000 : 7000) * gfx.stars)} factor={3.2} saturation={0.2} fade speed={0.3} />
      <Sun />
      <Suspense fallback={null}>
        <Earth timeRef={timeRef} onReady={onReady} />
      </Suspense>
      <Atmosphere />
      {groups.map((g, i) => {
        const r = results[i];
        const bw = r?.limits.find((l) => l.id === "isl_bandwidth");
        const range = r?.limits.find((l) => l.id === "isl_range");
        const ok = (!bw || bw.ratio <= 1) && (!range || range.ratio <= 1);
        const warn = looks?.[i]?.tone === "warn";
        return (
          <group key={g.key}>
            <OrbitLines slots={slots[i]} color={g.color} />
            <Fleet
              key={shown[i].length ? "on" : "off"}
              slots={shown[i]}
              timeRef={timeRef}
              speed={0}
              advance={false}
              linkOk={ok}
              linkColor={ok ? g.color : "#ff3b55"}
              station={g.scenario.node.type === "station"}
              linkPairs={shown[i].length ? linkPairs[i] : []}
              tint={warn ? [1.9, 1.05, 0.25] : tintOf(g.color)}
              posOut={posRefs[i]}
            />
            {shown[i].length ? <FleetModels count={shown[i].length} posRef={posRefs[i]} spanR={spanR[i]} skipFirst={following && focus === i} /> : null}
            {following && focus === i && shown[i].length && r ? <FollowedHardware posRef={posRefs[i]} scenario={g.scenario} result={r} /> : null}
          </group>
        );
      })}
      <CrossLinks groups={groups} slots={shown} timeRef={timeRef} />
      {flight ? <RevealGlobe flight={flight} to={CAM_TO} altitude={lowest / R} /> : !skipIntro.current && <Intro from={CAM_FROM} to={CAM_TO} />}
      <OrbitControls
        makeDefault
        enabled={!flight}
        enablePan={false}
        enableDamping={!following}
        minDistance={flight ? 0.01 : following ? spanR[focus!] * 0.8 : minDist}
        maxDistance={following ? 0.3 : 12}
        zoomSpeed={1.2}
      />
      <Follow focus={following ? focus : null} posRefs={posRefs} spanR={spanR} />
      <Effects bloom={1.1} threshold={0.75} />
    </Canvas>
  );
}

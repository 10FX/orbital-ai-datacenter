// Several groups on one globe: each group in its colour with its own laser mesh,
// plus live links between groups whenever their closest nodes are within range.
import { useFrame, useThree } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { fleetLinkPairs, pulseInterval } from "../engine/optical";
import { visibleLink } from "../engine/visibility";
import { anchorIndex } from "../components/hardware/sightlines";
import { catalog } from "../engine/catalog";
import { slotPosition, type OrbitalSlot } from "../engine/orbit";
import { Fleet, OrbitLines, SUN, packetMaterial } from "../components/GlobeView";
import type { ScenarioResult } from "../engine/scenario";
import { groupIsl, groupSlots, pairRangeKm, spareTerminals, thin, type OrbitGroup } from "./constellation";
import { SatelliteHardware } from "../components/hardware/Satellite";
import { StationCells } from "../components/hardware/Station";
import { SUN_DIR } from "../components/hardware/scene";
import { KitProvider, useKit } from "../components/hardware/kit";
import { HoverProvider, type HoverApi } from "../components/hardware/parts";
import { canPreload, smallDevice } from "../components/preload";
import { Batch } from "../components/hardware/batch";

const NO_HOVER: HoverApi = { enter: () => undefined, leave: () => undefined };
const noop = () => undefined;

const R = catalog.physics.earth_radius_km;
const MAX_PER_GROUP = 3000;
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
  const last = useRef(-Infinity);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(Math.max(1, pairs.length) * 6), 3));
    const periods = pairs.flatMap(({a,b}) => {
      const dt = pulseInterval(Math.min(groupIsl(groups[a]).gbps, groupIsl(groups[b]).gbps));
      return [dt, dt];
    });
    g.setAttribute("interval", new THREE.Float32BufferAttribute(periods, 1));
    return g;
  }, [pairs, groups]);
  useEffect(() => { last.current = -Infinity; return () => geo.dispose(); }, [geo, few]);
  const mat = useMemo(() => packetMaterial(new THREE.Color(1.0,0.24,0.12)), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const free = useMemo(() => few.map(s => new Uint32Array(s.length)), [few]);
  useFrame(({clock}) => {
    mat.uniforms.time.value = clock.elapsedTime;
    const t = timeRef.current;
    if (!pairs.length || t === last.current) return;
    last.current = t;
    const pos = few.map((s) => s.map((x) => slotPosition(x, t, catalog)));
    const arr = geo.attributes.position.array as Float32Array;
    free.forEach((ports,i) => ports.fill(spareTerminals(groups[i])));
    arr.fill(0);
    pairs.forEach(({ a, b, range }, k) => {
      let best = Infinity, ia = -1, ib = -1;
      for (let i=0; i<pos[a].length; i++) {
        if (!free[a][i]) continue;
        const p = pos[a][i];
        for (let j=0; j<pos[b].length; j++) {
          if (!free[b][j]) continue;
          const q = pos[b][j];
          const d = (p[0]-q[0])**2 + (p[1]-q[1])**2 + (p[2]-q[2])**2;
          if (d < best && visibleLink(...p, ...q, R, range)) { best = d; ia = i; ib = j; }
        }
      }
      if (ia < 0) return;
      free[a][ia]--;
      free[b][ib]--;
      for (let i=0; i<3; i++) {
        arr[k*6+i] = pos[a][ia][i]/R;
        arr[k*6+i+3] = pos[b][ib][i]/R;
      }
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
    if (!c.playing || cap === 0) return;
    const d = Math.min(dt, 0.1);
    c.vis += d * Math.min(c.speed, cap);
    c.age += d * c.speed;
    if (c.age >= c.maxAge) {
      c.age = c.maxAge;
      c.playing = false;
      c.onEnd?.();
    }
    timeRef.current = c.vis;
  }, -3);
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

function FleetModels({ count, posRef, spanR, orbitRadius, skipFirst = false }: { count: number; orbitRadius: number; posRef: React.MutableRefObject<Float32Array | null>; spanR: number; skipFirst?: boolean }) {
  const geo = useMemo(makeSatGeometry, []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.4, roughness: 0.45 }), []);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const camera = useThree((st) => st.camera);
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), SUN), []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  const sc = useMemo(() => new THREE.Vector3(), []);
  const eye = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  useFrame(() => {
    const im = mesh.current, pos = posRef.current;
    if (!im || !pos) return;
    const localEye = im.worldToLocal(eye.copy(camera.position));
    if (localEye.length() > 0.46 + (orbitRadius || 1.3)) { im.count = 0; return; }
    let n = 0;
    for (let i = skipFirst ? 1 : 0; i < count && i * 3 + 2 < pos.length; i++) {
      p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      const d = p.distanceTo(localEye);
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
const FollowedStation = lazy(() => import("./FollowedStation"));

function FollowedHardware({ visible, position, scenario, assembly, result }: { assembly?: OrbitGroup["scenario"]; visible: boolean; position: THREE.Vector3; scenario: OrbitGroup["scenario"]; result: ScenarioResult }) {
  const g = useRef<THREE.Group>(null);
  const kit = useKit(null);
  const station = scenario.node.type === "station";
  // Model frame: +Y away from the Earth, the sun along SUN_DIR.
  const local = useMemo(() => {
    const y = new THREE.Vector3(0, 1, 0);
    const z = new THREE.Vector3().crossVectors(SUN_DIR, y).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    return new THREE.Matrix4().makeBasis(x, y, z).invert();
  }, []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const ax = useMemo(() => new THREE.Vector3(), []);
  const az = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const o = g.current;
    if (!o || !visible) return;
    // Keep the camera and model on the same double precision track.
    o.position.copy(position);
    up.copy(o.position).normalize();
    az.crossVectors(SUN, up);
    if (az.lengthSq() < 1e-8) az.set(0, 0, 1);
    az.normalize();
    ax.crossVectors(up, az);
    m.makeBasis(ax, up, az).multiply(local);
    o.quaternion.setFromRotationMatrix(m);
  });
  const body = useMemo(
    () => (assembly ? <FollowedStation scenario={assembly}/> : station ? <StationCells s={result.sat} design={scenario.satellite} cells={result.node.cells} /> : <SatelliteHardware s={result.sat} design={scenario.satellite} />),
    [assembly, station, result.sat, result.node.cells, scenario.satellite],
  );
  return (
    <group ref={g} visible={visible} matrixWorldAutoUpdate={visible} scale={1 / (R * 1000)}>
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

const NONE: OrbitalSlot[] = [];
export interface FleetLook { alive: boolean; tone: "ok" | "warn" }
export interface OrbitScene {
  groups: (OrbitGroup & {assembly?: OrbitGroup["scenario"]})[];
  results: ScenarioResult[];
  clock: React.MutableRefObject<MissionClock>;
  focus: number | null;
  looks: FleetLook[];
}

// Map the first node to the builder origin, velocity along +Z and zenith along +Y.
function localFrame(slot?: OrbitalSlot) {
  if (!slot) return new THREE.Quaternion();
  const y = new THREE.Vector3(...slotPosition(slot, 0, catalog)).normalize();
  const x = y.clone().cross(new THREE.Vector3(...slotPosition(slot, 1, catalog))).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y))).invert();
}

export default function ConstellationGlobe({ groups, results, clock, looks, focus, centre, radius, tracked, switching }: OrbitScene & {
  centre: THREE.Vector3; radius: number; tracked: React.MutableRefObject<THREE.Vector3>; switching: boolean;
}) {
  const timeRef = useRef(clock.current.vis);
  const slots = useMemo(() => groups.map((g) => groupSlots(g).slice(0, MAX_PER_GROUP)), [groups]);
  const linkPairs = useMemo(() => groups.map((g, i) => fleetLinkPairs(g.scenario, slots[i].length)), [groups, slots]);
  const posRefs = useMemo(() => groups.map(() => ({ current: null as Float32Array | null })), [groups]);
  const [frame] = useState(() => localFrame(slots[0]?.[anchorIndex(groups[0].scenario)]));
  const position = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const slot = focus != null ? slots[focus]?.[0] : null;
    if (slot) {
      position.set(...slotPosition(slot, timeRef.current, catalog)).multiplyScalar(1 / R);
      tracked.current.copy(position).multiplyScalar(radius).applyQuaternion(frame).add(centre);
    }
  }, -2);
  const spanR = results.map((r) => (r?.node.span_m ?? 50) / 1000 / R);
  const following = focus !== null && focus < groups.length;
  // Keep just the last detailed model ready for repeated magnifier visits.
  const [cached, setCached] = useState<string | null>(null);
  const selected = focus == null ? null : groups[focus]?.key;
  useEffect(() => {
    if (selected) { setCached(selected); return; }
    // Prepare one simple satellite while reading the orbit results. Avoid
    // building a speculative multi-cell station or delaying the camera move.
    if (switching || cached || smallDevice || !canPreload() || !window.requestIdleCallback) return;
    const first = groups[0];
    if (first?.scenario.node.type !== "satellite") return;
    let idle = 0;
    const timer = window.setTimeout(() => {
      idle = window.requestIdleCallback(() => { if (!document.hidden) setCached(first.key); });
    }, 1200);
    return () => { window.clearTimeout(timer); if (idle) window.cancelIdleCallback(idle); };
  }, [selected, cached, switching, groups]);
  const shown = useMemo(() => slots.map((s, i) => (looks[i]?.alive === false ? NONE : s)), [slots, looks]);
  return (
    <group quaternion={frame}>
      <Clock clock={clock} timeRef={timeRef} cap={switching ? 0 : following ? 12 : VIS_MAX} />
      {groups.map((g, i) => {
        const r = results[i];
        const bw = r?.limits.find((l) => l.id === "isl_bandwidth");
        const range = r?.limits.find((l) => l.id === "isl_range");
        const ok = !r?.limits.some(l => l.id === "isl_terminals" && l.ratio > 1) && (!bw || bw.ratio <= 1) && (!range || range.ratio <= 1);
        const warn = looks?.[i]?.tone === "warn";
        return (
          <group key={g.key}>
            <OrbitLines slots={slots[i]} color={g.color} />
            <Fleet
              key={shown[i].length ? "on" : "off"}
              slots={shown[i]}
              gbps={groupIsl(g).gbps}
              rangeKm={groupIsl(g).range_km}
              hideFirst={following && focus === i}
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
            {shown[i].length ? <FleetModels orbitRadius={shown[i][0].radiusKm / R} count={shown[i].length} posRef={posRefs[i]} spanR={spanR[i]} skipFirst={following && focus === i} /> : null}
            {(selected ?? cached) === g.key && shown[i].length && r ? <FollowedHardware visible={focus === i} position={position} assembly={g.assembly} scenario={g.scenario} result={r} /> : null}
          </group>
        );
      })}
      {groups.length > 1 && <CrossLinks groups={groups} slots={shown} timeRef={timeRef} />}
    </group>
  );
}

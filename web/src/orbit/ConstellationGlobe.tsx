// Several groups on one globe: each group in its colour with its own laser mesh,
// plus live links between groups whenever their closest nodes are within range.
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import { slotPosition, type OrbitalSlot } from "../engine/orbit";
import { Atmosphere, Earth, Fleet, Intro, OrbitLines, Sun, fleetLinkPairs } from "../components/GlobeView";
import Effects from "../components/Effects";
import { useGraphics } from "../components/graphics";
import { isMobile } from "../components/earth";
import type { ScenarioResult } from "../engine/scenario";
import { groupSlots, pairRangeKm, thin, type OrbitGroup } from "./constellation";

const R = catalog.physics.earth_radius_km;
const MAX_PER_GROUP = 3000;
const CAM_FROM = new THREE.Vector3(5.5, 3.2, 8);
const CAM_TO = new THREE.Vector3(0.4, 1.25, 3.9);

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

export default function ConstellationGlobe({ groups, results, speed }: { groups: OrbitGroup[]; results: ScenarioResult[]; speed: number }) {
  const mobile = useMemo(isMobile, []);
  const { gfx } = useGraphics();
  const timeRef = useRef(0);
  const slots = useMemo(() => groups.map((g) => groupSlots(g).slice(0, MAX_PER_GROUP)), [groups]);
  const linkPairs = useMemo(() => groups.map((g, i) => fleetLinkPairs(g.scenario, slots[i].length, results[i]?.fleet.neighbour_km ?? 0)), [groups, slots, results]);
  return (
    <Canvas camera={{ fov: 40, position: CAM_FROM.toArray(), near: 0.01, far: 300 }} gl={{ antialias: false, powerPreference: "high-performance" }} style={{ background: "#000" }}>
      <Stars key={gfx.stars} radius={90} depth={40} count={Math.round((mobile ? 3000 : 7000) * gfx.stars)} factor={3.2} saturation={0.2} fade speed={0.3} />
      <Sun />
      <Suspense fallback={null}>
        <Earth timeRef={timeRef} />
      </Suspense>
      <Atmosphere />
      {groups.map((g, i) => {
        const r = results[i];
        const bw = r?.limits.find((l) => l.id === "isl_bandwidth");
        const range = r?.limits.find((l) => l.id === "isl_range");
        const ok = (!bw || bw.ratio <= 1) && (!range || range.ratio <= 1);
        return (
          <group key={g.key}>
            <OrbitLines slots={slots[i]} color={g.color} />
            <Fleet
              slots={slots[i]}
              timeRef={timeRef}
              speed={speed}
              advance={i === 0}
              linkOk={ok}
              linkColor={ok ? g.color : "#ff3b55"}
              station={g.scenario.node.type === "station"}
              linkPairs={linkPairs[i]}
              tint={tintOf(g.color)}
            />
          </group>
        );
      })}
      <CrossLinks groups={groups} slots={slots} timeRef={timeRef} />
      <Intro from={CAM_FROM} to={CAM_TO} />
      <OrbitControls makeDefault enablePan={false} enableDamping minDistance={1.25} maxDistance={12} />
      <Effects bloom={1.1} threshold={0.75} />
    </Canvas>
  );
}

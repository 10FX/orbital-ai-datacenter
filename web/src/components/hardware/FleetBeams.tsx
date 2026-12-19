import { Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AdditiveBlending, Sprite, Vector3 } from "three";
import type { Scenario } from "../../engine/types";
import { useGlowTexture } from "../earth";
import { sightlines } from "./sightlines";

function Beam({ start, dir, active, size, index }: {
  start: Vector3; dir: Vector3; active: boolean; size: number; index: number;
}) {
  const tip = useRef<Sprite>(null);
  const glow = useGlowTexture("#fff4e8", "#ff231d");
  useEffect(() => () => glow.dispose(), [glow]);
  const reduced = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const end = useMemo(() => start.clone().addScaledVector(dir, size * (active ? 3 : 1.65)), [start, dir, size, active]);
  useFrame(({ clock, camera }) => {
    if (!tip.current) return;
    const t = active && !reduced ? (clock.elapsedTime * 0.26 + index * 0.43) % 1 : 0.42;
    tip.current.position.lerpVectors(start, end, t);
    tip.current.scale.setScalar(tip.current.position.distanceTo(camera.position) * 0.016);
    tip.current.material.opacity = active ? Math.min(1, 7 * t, 7 * (1 - t)) : 0.62;
  });
  return (
    <group name={active ? "isl-signal" : "isl-bearing"}>
      <Line points={[start, end]} color="#ff493e" lineWidth={1.3} transparent opacity={active ? 0.74 : 0.54}
        depthWrite={false} toneMapped={false} dashed={!active} dashSize={size * 0.032} gapSize={size * 0.022} />
      <sprite ref={tip}><spriteMaterial map={glow} blending={AdditiveBlending} depthWrite={false} toneMapped={false} /></sprite>
    </group>
  );
}

export function FleetBeams({ scenario, size }: { scenario: Scenario; size: number }) {
  const scene = useThree(s => s.scene);
  const lines = useMemo(() => sightlines(scenario), [scenario]);
  const [anchors, setAnchors] = useState<Vector3[]>([]);
  useLayoutEffect(() => {
    if (!lines.length) return;
    // Query mount transforms once after the hardware batch has been placed.
    const sockets = scene.getObjectsByProperty("name", "isl-aperture").map(o => o.getWorldPosition(new Vector3()));
    const origins: Vector3[] = [];
    for (const { dir } of lines) {
      if (!sockets.length) break;
      sockets.sort((a, b) => b.dot(dir) - a.dot(dir));
      origins.push(sockets.shift()!);
    }
    setAnchors(origins);
  }, [scene, lines, size]);
  return <>{lines.map((l, i) => anchors[i] && <Beam key={i} {...l} index={i} start={anchors[i]} size={size} />)}</>;
}

// Shared pieces of the 3D scenes: sun, Earth below at its true angular size, lights,
// a camera that frames once and then stays put, labels and an astronaut for scale.
import { Environment, Lightformer, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { memo, Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { catalog } from "../../engine/catalog";
import { t } from "../../i18n";
import { orbitalEarth } from "../orbitalEarth";
import { useCompiled, useEarthTextures, useGlowTexture } from "../earth";
import { useGraphics } from "../graphics";
import { Model } from "./models";


// Beta angle ~65 deg: the sun sits ~25 deg above the local horizon, inside the dawn-dusk range the model uses.
export const SUN_DIR = new THREE.Vector3(1, 0.45, 0.08).normalize();

// Upload the high-resolution maps over separate frames, leaving the 2K
// surface on screen until all three maps are resident. Keep the same shader.
function FineMaps({ material, resolution }: { material: THREE.ShaderMaterial; resolution: 4096 | 8192 }) {
  const maps = useEarthTextures(resolution, true);
  const loaded = useRef(0);
  useEffect(() => {
    loaded.current = 0;
    return () => maps.forEach(t => t.dispose());
  }, [material, maps]);
  useFrame(({gl}) => {
    if (loaded.current >= maps.length) return;
    gl.initTexture(maps[loaded.current++]);
    if (loaded.current === maps.length) {
      const u = material.uniforms;
      [u.dayMap.value, u.nightMap.value, u.terrainMap.value] = maps;
      u.resolution.value = maps[0].userData.res;
    }
  });
  return null;
}

/** The Earth below, at the angular size it has from the orbit's altitude, turning at orbital rate. */
export function EarthBelow({ altitudeKm, periodMin, orbitClock }: { altitudeKm: number; periodMin: number; orbitClock?: { current: { vis: number } } }) {
  const { gfx } = useGraphics();
  const tex = useEarthTextures(2048, true);
  useEffect(() => () => tex.forEach(t => t.dispose()), [tex]);
  const D = (catalog.physics.earth_radius_km + altitudeKm) * 1000;
  const Re = catalog.physics.earth_radius_km;
  const radius = (D * Re) / (Re + altitudeKm);
  const earthMat = useMemo(() => orbitalEarth(tex, SUN_DIR, Re, gfx.earthRes > 2048), [tex, Re, gfx.earthRes]);
  earthMat.uniforms.earthRadius.value = radius;
  useEffect(() => () => earthMat.dispose(), [earthMat]);
  const shown = useCompiled(earthMat);
  const spin = useRef<THREE.Group>(null);
  const previous = useRef<number | null>(null);
  useFrame((_, dt) => {
    if (!spin.current) return;
    // Ground track in the builder, sidereal spin in orbit. Accumulating
    // deltas keeps the same terrain in view when changing reference frames.
    const now = orbitClock?.current.vis ?? null;
    if (now == null) spin.current.rotation.x -= (Math.min(dt, 0.1) * 2 * Math.PI) / (periodMin * 60);
    else if (previous.current != null) spin.current.rotateY((now - previous.current) * 2 * Math.PI / 86164);
    previous.current = now;
  });
  return (
    <group ref={spin} position={[0, -D, 0]} rotation={[Math.PI / 2, 0, Math.PI / 2]}>
      {shown && gfx.earthRes > 2048 && (
        <Suspense fallback={null}><FineMaps key={gfx.earthRes} material={earthMat} resolution={gfx.earthRes === 8192 ? 8192 : 4096}/></Suspense>
      )}
      <mesh material={earthMat} scale={radius * 1.035} visible={shown}>
        <sphereGeometry args={[1, 64, 40]} />
      </mesh>
    </group>
  );
}

export function SunDisc() {
  const glow = useGlowTexture();
  const D = catalog.physics.earth_radius_km * 60000;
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
export function TextLabel({ text, position, height = 0.022, color }: { text: string; position: [number, number, number]; height?: number; color: string }) {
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

/** ISS footprint (~109 m truss x ~73 m), drawn flat for scale (or upright, facing the sun, beside a station). */
export function ScaleRefs({ y, x = 0, z = 0, upright = false }: { y: number; x?: number; z?: number; upright?: boolean }) {
  const rect = (w: number, d: number): [number, number, number][] =>
    upright
      ? [[0, y - w / 2, z - d / 2], [0, y + w / 2, z - d / 2], [0, y + w / 2, z + d / 2], [0, y - w / 2, z + d / 2], [0, y - w / 2, z - d / 2]]
      : [[x - w / 2, y, -d / 2], [x + w / 2, y, -d / 2], [x + w / 2, y, d / 2], [x - w / 2, y, d / 2], [x - w / 2, y, -d / 2]];
  return (
    <group>
      <Line points={rect(73, 109)} color="#ffb547" lineWidth={1.2} dashed dashSize={2} gapSize={1} transparent opacity={0.8} />
      <TextLabel text={t.views.issFootprint} position={upright ? [0, y + 40, z] : [x, y + 0.5, -58]} color="#ffb547" />
    </group>
  );
}

/** 1.8 m astronaut for scale: suit, backpack, gold visor. */
export function Astronaut({ position }: { position: [number, number, number] }) {
  return (
    <group position={position} rotation={[0, -0.6, 0.15]}>
      {/* The suited mesh spans 2.07 m from boot to helmet before scaling. */}
      <Model name="astronaut" scale={[1.8/2.07,1.8/2.07,1.8/2.07]} fallback={<AstronautPrim />} />
    </group>
  );
}

function AstronautPrim() {
  return (
    <group>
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

/**
 * Sun, earthshine and reflections. On high and ultra the sun casts shadows: its shadow camera
 * is fitted to the model (`size` = half its largest extent, `target` = its centre).
 */
export function Lights({ size = 20, target = [0, 0, 0] }: { size?: number; target?: [number, number, number] }) {
  const { gfx } = useGraphics();
  const sun = useRef<THREE.DirectionalLight>(null);
  const gl = useThree(s => s.gl);
  const [tx, ty, tz] = target;
  const r = Math.max(2, size * 1.25);
  useEffect(() => {
    const l = sun.current;
    if (!l) return;
    l.target.position.set(tx, ty, tz);
    l.target.updateMatrixWorld();
    const c = l.shadow.camera;
    c.left = -r; c.right = r; c.top = r; c.bottom = -r;
    c.near = 0.1; c.far = r * 6;
    c.updateProjectionMatrix();
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = Math.max(0.01, (2 * r) / Math.max(1, gfx.shadows) * 1.5);
    l.shadow.mapSize.set(gfx.shadows || 512, gfx.shadows || 512);
    // A new map size needs a new render target.
    l.shadow.map?.dispose();
    l.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    l.shadow.needsUpdate = true;
    gl.shadowMap.needsUpdate = true;
  }, [tx, ty, tz, r, gfx.shadows, gl]);
  return (
    <>
      <directionalLight
        ref={sun}
        position={[tx + SUN_DIR.x * r * 3, ty + SUN_DIR.y * r * 3, tz + SUN_DIR.z * r * 3]}
        intensity={3.2}
        color="#fff6e8"
        castShadow={gfx.shadows > 0}
      />
      {/* Earthshine from below (blue) and a faint fill so shadowed faces are not pure black. */}
      <hemisphereLight args={["#0b0e18", "#3d6fb0", 0.55]} />
      <ambientLight intensity={0.08} />
      <Reflections resolution={gfx.env} />
    </>
  );
}


// Drei captures every face of the reflection cube whenever its children change.
// Keep that expensive pass independent of hover, the mission clock and panels.
const Reflections = memo(function Reflections({ resolution }: { resolution: number }) {
  return (
      <Environment key={resolution} resolution={resolution} frames={1}>
        {/* the sun as glossy parts see it: a small, very bright disc, so cover glass shows a round glint */}
        <Lightformer form="circle" intensity={14} color="#fff3e0" position={[10, 1, 0]} scale={[1.6, 1.6, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.4} color="#4f86d9" position={[0, -10, 0]} scale={[30, 30, 1]} target={[0, 0, 0]} />
        <Lightformer form="ring" intensity={0.4} color="#ffffff" position={[-6, 6, 6]} scale={3} target={[0, 0, 0]} />
      </Environment>
  );
});

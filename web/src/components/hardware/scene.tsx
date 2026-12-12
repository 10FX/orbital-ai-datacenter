// Shared pieces of the 3D scenes: sun, Earth below at its true angular size, lights,
// a camera that frames once and then stays put, labels and an astronaut for scale.
import { Environment, Lightformer, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { catalog } from "../../engine/catalog";
import { t } from "../../i18n";
import { makeAtmosphereMaterial, makeEarthMaterial, useCompiled, useEarthTextures, useGlowTexture } from "../earth";
import { useGraphics } from "../graphics";
import { Model } from "./models";


// Beta angle ~65 deg: the sun sits ~25 deg above the local horizon, inside the dawn-dusk range the model uses.
export const SUN_DIR = new THREE.Vector3(1, 0.45, 0.08).normalize();

/**
 * Frames the model once, when the view opens (or on "Recenter"). Editing the design never
 * moves the camera: only the clipping planes follow the zoom so close-ups stay sharp.
 */
export function CameraKeeper({ size, reset, dir = [0.55, 0.32, 0.95], distance, target = [0, 0, 0] }: { size: number; reset: number; dir?: [number, number, number]; distance?: number; target?: [number, number, number] }) {
  const frameRef = useRef({ dir, distance, target });
  frameRef.current = { dir, distance, target };
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update: () => void } | null };
  const sizeRef = useRef(size);
  sizeRef.current = size;
  useEffect(() => {
    if (!controls) return;
    const f = frameRef.current;
    const d = f.distance ?? sizeRef.current * 2.3 + 5;
    const [dx, dy, dz] = f.dir;
    const [tx, ty, tz] = f.target;
    // ?cam=x,y,z[,tx,ty,tz] opens on a given viewpoint (used by the showcase captures).
    const cam = new URLSearchParams(window.location.search).get("cam")?.split(",").map(Number);
    if (reset === 0 && cam && cam.length >= 3 && cam.every(Number.isFinite)) {
      camera.position.set(cam[0], cam[1], cam[2]);
      controls.target.set(cam[3] ?? 0, cam[4] ?? 0, cam[5] ?? 0);
    } else {
      camera.position.set(tx + d * dx, ty + d * dy, tz + d * dz);
      controls.target.set(tx, ty, tz);
    }
    controls.update();
  }, [reset, camera, controls]);
  useFrame(() => {
    const dist = controls ? camera.position.distanceTo(controls.target) : 50;
    // Near plane as far out as the zoom allows: thin parts (blankets, panels) need the depth precision.
    const near = Math.min(50, Math.max(0.005, dist / 400));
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
export const earthDistance = (size: number) => Math.max(30000, size * 400);

/** The Earth below, at the angular size it has from the orbit's altitude, turning at orbital rate. */
export function EarthBelow({ size, altitudeKm, periodMin }: { size: number; altitudeKm: number; periodMin: number }) {
  const { gfx } = useGraphics();
  const tex = useEarthTextures(gfx.earthRes);
  const D = earthDistance(size);
  const Re = catalog.physics.earth_radius_km;
  const radius = (D * Re) / (Re + altitudeKm);
  const center = useMemo(() => new THREE.Vector3(0, -D, 0), [D]);
  const earthMat = useMemo(() => {
    const m = makeEarthMaterial(tex, SUN_DIR);
    m.uniforms.nightGain.value = 3;
    m.uniforms.hazeGain.value = 0.3;
    m.uniforms.orbitView.value = 1;
    return m;
  }, [tex]);
  const shown = useCompiled(earthMat);
  const atmoMat = useMemo(() => makeAtmosphereMaterial(SUN_DIR, center, radius, 0.006, 2.2), [center, radius]);
  const spin = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    // Ground track runs along Z: rotate about the orbit normal (X) at the orbital rate.
    if (spin.current) spin.current.rotation.x -= (dt * 2 * Math.PI) / (periodMin * 60);
  });
  return (
    <group position={center}>
      <group ref={spin} rotation={[0.35, 0, Math.PI / 2]}>
        <mesh material={earthMat} scale={radius} visible={shown}>
          <sphereGeometry args={[1, gfx.earthSeg[0], gfx.earthSeg[1]]} />
        </mesh>
      </group>
      <mesh material={atmoMat} scale={radius * 1.07}>
        <sphereGeometry args={[1, 96, 64]} />
      </mesh>
    </group>
  );
}

export function SunDisc({ size }: { size: number }) {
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
      <Model name="astronaut" fallback={<AstronautPrim />} />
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
  }, [tx, ty, tz, r, gfx.shadows]);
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
      <Environment key={gfx.env} resolution={gfx.env} frames={1}>
        {/* the sun as glossy parts see it: a small, very bright disc, so cover glass shows a round glint */}
        <Lightformer form="circle" intensity={14} color="#fff3e0" position={[10, 1, 0]} scale={[1.6, 1.6, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.4} color="#4f86d9" position={[0, -10, 0]} scale={[30, 30, 1]} target={[0, 0, 0]} />
        <Lightformer form="ring" intensity={0.4} color="#ffffff" position={[-6, 6, 6]} scale={3} target={[0, 0, 0]} />
      </Environment>
    </>
  );
}


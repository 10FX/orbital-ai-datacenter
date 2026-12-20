// Post-processing and quality plumbing shared by every 3D view: bloom (sun, laser links, lit
// nodes), filmic tone mapping, vignette and anti-aliasing, scaled by the graphics level.
// Also measures the frame rate for the HUD, and steps the automatic level down when it sags.
import { PerformanceMonitor } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { publishFps, stepDown, useGraphics } from "./graphics";

/** Counts frames over half a second and publishes the rate. */
function FpsProbe() {
  const acc = useRef({ n: 0, t: performance.now() });
  useFrame(() => {
    const a = acc.current;
    a.n++;
    const now = performance.now();
    if (now - a.t >= 500) {
      publishFps((a.n * 1000) / (now - a.t));
      a.n = 0;
      a.t = now;
    }
  });
  return null;
}

/**
 * Every lit mesh casts and receives the sun's shadow when the level has shadows. Walks the
 * scene twice a second, so parts added by an edit pick it up without rebuilding anything.
 */
function ShadowFlags({ on }: { on: boolean }) {
  const scene = useThree((s) => s.scene);
  const tick = useRef(0);
  useFrame(({gl}) => {
    if (tick.current++ % 30 !== 0) return;
    scene.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.Material | THREE.Material[];
      const first = Array.isArray(mat) ? mat[0] : mat;
      const lit = !!first && (first as THREE.MeshStandardMaterial).isMeshStandardMaterial && !first.transparent;
      const want = on && lit;
      if (m.castShadow !== want) { m.castShadow = want; gl.shadowMap.needsUpdate = true; }
      if (m.receiveShadow !== want) m.receiveShadow = want;
    });
  });
  return null;
}

export default function Effects({ bloom = 1, threshold = 0.85 }: { bloom?: number; threshold?: number }) {
  const { gfx, auto } = useGraphics();
  const setDpr = useThree((s) => s.setDpr);
  const dpr = useThree((s) => s.viewport.dpr);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const get = useThree((s) => s.get);
  // Dev builds only: expose the scene for profiling from the console (window.__r3f).
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __r3f: unknown }).__r3f = { scene, gl, get };
  }, [scene, gl, get]);
  useEffect(() => {
    const want = (window.devicePixelRatio || 1) * gfx.ss;
    // Canvas can reset its pixel ratio on a resize, including fullscreen.
    const next = Math.min(gfx.dpr[1], Math.max(gfx.dpr[0], want));
    if (dpr !== next) setDpr(next);
  }, [gfx, dpr, setDpr]);
  useEffect(() => {
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
  }, [gl]);
  return (
    <>
      <FpsProbe />
      <ShadowFlags on={gfx.shadows > 0} />
      {auto ? <PerformanceMonitor flipflops={2} onDecline={stepDown} /> : null}
      {gfx.post === "none" ? null : gfx.post === "lite" ? (
        <EffectComposer multisampling={0} enableNormalPass={false}>
          <Bloom mipmapBlur intensity={bloom} luminanceThreshold={threshold} luminanceSmoothing={0.25} radius={0.75} levels={gfx.bloomLevels} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      ) : gfx.msaa > 0 ? (
        <EffectComposer multisampling={gfx.msaa} enableNormalPass={false}>
          <Bloom mipmapBlur intensity={bloom} luminanceThreshold={threshold} luminanceSmoothing={0.25} radius={0.8} levels={gfx.bloomLevels} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Vignette offset={0.25} darkness={0.55} />
        </EffectComposer>
      ) : (
        <EffectComposer multisampling={0} enableNormalPass={false}>
          <Bloom mipmapBlur intensity={bloom} luminanceThreshold={threshold} luminanceSmoothing={0.25} radius={0.75} levels={gfx.bloomLevels} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Vignette offset={0.25} darkness={0.55} />
          <SMAA />
        </EffectComposer>
      )}
    </>
  );
}

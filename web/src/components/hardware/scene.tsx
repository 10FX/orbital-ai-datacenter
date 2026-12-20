// Shared pieces of the 3D scenes: sun, Earth below at its true angular size, lights,
// a camera that frames once and then stays put, labels and an astronaut for scale.
import { Environment, Lightformer, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { memo, Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { catalog } from "../../engine/catalog";
import { t } from "../../i18n";
import { orbitalEarth } from "../orbitalEarth";
import { useCompiled, useEarthTextures, useRegionalMaps } from "../earth";
import type { OrbitalMotion } from "../orbitalMotion";
import { useGraphics } from "../graphics";
import { Model } from "./models";
import { Box, Cyl, Rod, Unit } from "./parts";
import { Harness } from "./Harness";
import type { Run } from "./cableGeometry";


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

// Only bind the regional colour and relief together. The global texture
// remains visible underneath while the two images decode and fade in.
function RegionalMaps({ material, width }: { material: THREE.ShaderMaterial; width: number }) {
  const maps = useRegionalMaps(width);
  const loaded = useRef(0);
  useEffect(() => {
    loaded.current = 0;
    return () => {
      const u = material.uniforms;
      u.regionalMix.value = 0;
      u.regionalDay.value = u.regionalTerrain.value = null;
      maps.forEach(t => t.dispose());
    };
  }, [material, maps]);
  useFrame(({ gl }, delta) => {
    const u = material.uniforms;
    if (loaded.current < maps.length) {
      gl.initTexture(maps[loaded.current++]);
      if (loaded.current < maps.length) return;
      [u.regionalDay.value, u.regionalTerrain.value] = maps;
      u.regionalWidth.value = width;
    }
    u.regionalMix.value = Math.min(1, u.regionalMix.value + THREE.MathUtils.clamp(delta, 0, .1) * 2);
  });
  return null;
}

/** The Earth below, at the angular size it has from the orbit's altitude, turning at orbital rate. */
export function EarthBelow({ motion, centre }: { motion: OrbitalMotion; centre: THREE.Vector3 }) {
  const { gfx } = useGraphics();
  const tex = useEarthTextures(2048, true);
  const maxWidth = useThree(s => s.gl.capabilities.maxTextureSize);
  const width = gfx.earthRes === 8192 && maxWidth >= 4096 ? 4096 : gfx.earthRes >= 4096 ? 2048 : 1024;
  useEffect(() => () => tex.forEach(t => t.dispose()), [tex]);
  const Re = catalog.physics.earth_radius_km;
  const radius = Re * 1000;
  const earthMat = useMemo(() => orbitalEarth(tex, motion.sun, Re, gfx.earthRes > 2048), [tex, Re, gfx.earthRes, motion]);
  earthMat.uniforms.earthRadius.value = radius;
  useEffect(() => () => earthMat.dispose(), [earthMat]);
  const shown = useCompiled(earthMat);
  const spin = useRef<THREE.Group>(null);
  useEffect(() => {
    motion.ready = shown;
    return () => { motion.ready = false; };
  }, [motion, shown]);
  useFrame(() => {
    if (spin.current) spin.current.quaternion.copy(motion.earth);
    earthMat.uniforms.sunDir.value.copy(motion.sun);
  });
  return (
    <group ref={spin} name="Orbital Earth" position={centre}>
      {shown && gfx.earthRes > 2048 && (
        <Suspense fallback={null}><FineMaps key={gfx.earthRes} material={earthMat} resolution={gfx.earthRes === 8192 ? 8192 : 4096}/></Suspense>
      )}
      {shown && <Suspense fallback={null}><RegionalMaps key={width} material={earthMat} width={width} /></Suspense>}
      <mesh renderOrder={-90} material={earthMat} scale={radius * 1.035} visible={shown}>
        <sphereGeometry args={[1, 64, 40]} />
      </mesh>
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

// Position is the centre of the +X/+Z corner post. The rail meets the left
// palm. A separate snap hook runs from the waist eye to the lower hardpoint.
const lifeline: Run[] = [{
  service:"tether",start:"sleeve",end:"sleeve",radius:0.009,bend:0.135,spacing:0,
  points:[[0.49,-0.165,-0.166],[0.44,-0.239,-0.135],[0.411,-0.344,-0.048],
    [0.431,-0.49,0.11],[0.4,-0.626,0.229],[0.279,-0.668,0.261],
    [0.156,-0.625,0.212],[0.111,-0.507,0.12]],
}];

export function Astronaut({ position }: { position: [number, number, number] }) {
  return (
    <group position={position} name="EVA">
      <group position={[0.76,0,-0.235]} rotation={[0,-0.28,0]}>
        <Model name="astronaut" fallback={<AstronautPrim />} />
      </group>
      <Rod k="structure" look="gold" a={[0.19,0.078,0.114]} b={[0.19,0.411,0.114]} r={0.018}/>
      {[0.086,0.403,-0.46].map(y=><group key={y} position={[0,y,0]}>
        <Box k="structure" look="anodised" size={[0.148,0.072,0.148]}/>
        {y>0 && <>
          <Rod k="structure" look="steel" a={[0.04,0,0.024]} b={[0.19,0,0.114]} r={0.025}/>
          <Cyl k="structure" look="aluminium" r={0.025} h={0.036} position={[0.19,0,0.114]}/>
        </>}
      </group>)}
      <Rod k="structure" look="aluminium" r={0.011} a={[0.043,-0.452,0.038]} b={[0.078,-0.452,0.081]}/>
      <Harness k="structure" runs={lifeline}/>
      {([[0.51,-0.147,-0.175],[0.088,-0.478,0.092]] as [number,number,number][]).map((p,i)=>
        <group key={i} position={p} rotation={[i?-0.85:0,0,i?-0.55:-0.74]}>
          <Unit k="structure" look="steel" geoKey="snapHook" make={()=>new THREE.TorusGeometry(1,0.22,6,16)}
            scale={[0.019,0.044,0.021]}/>
          <Cyl k="structure" look="gold" r={0.007} h={0.038} position={[0.018,0,0]}/>
        </group>)}
    </group>
  );
}

// The download-free version uses the same joints and reaches the same rail.
function AstronautPrim() {
  type V = [number,number,number];
  const between = (a:V,b:V,t:number):V=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])];
  const ball = (p:V, scale:V, look:"whitePaint"|"gold"|"ceramic"="whitePaint") =>
    <Unit k="structure" look={look} geoKey="evaSphere" make={()=>new THREE.SphereGeometry(1,12,8)} position={p} scale={scale}/>;
  return <group>
    <Box k="structure" look="whitePaint" size={[0.44,0.57,0.23]} position={[0,0.16,-0.26]}/>
    {ball([0,0.078,0],[0.236,0.37,0.18])}
    <Cyl k="structure" look="steel" h={0.04} r={0.15} position={[0,0.405,0]}/>
    {ball([0,0.58,0],[0.19,0.195,0.19])}
    {ball([0,0.58,0.13],[0.166,0.139,0.114],"gold")}
    <Box k="structure" look="whitePaint" size={[0.27,0.16,0.1]} position={[0,0.19,0.185]}/>
    <Box k="structure" look="anodised" size={[0.2,0.08,0.022]} position={[0,0.19,0.239]}/>
    <Box k="structure" look="aluminium" size={[0.088,0.026,0.018]} position={[-0.037,0.19,0.251]}/>
    <Box k="structure" look="steel" size={[0.425,0.05,0.231]} position={[0,-0.115,0]}/>
    {[-1,1].map(s=>{
      const shoulder:V=[s*0.215,0.303,0];
      const hip:V=[s*0.092,-0.156,0];
      const elbow:V=s<0?[-0.418,0.132,0.144]:[0.339,0.048,0.041];
      const palm:V=s<0?[-0.485,0.25,0.45]:[0.268,-0.1,0.346];
      const knee:V=[s*0.146,s<0?-0.507:-0.553,s<0?0.184:0.07];
      const ankle:V=[s*0.179,s<0?-0.855:-0.925,s<0?0.012:-0.032];
      return <group key={s}>
        {ball(shoulder,[0.113,0.115,0.114])}
        <Box k="structure" look="ceramic" size={[0.067,0.113,0.101]} position={[s*0.172,0.602,0.034]}/>
        <Cyl k="structure" look={s>0?"hotRed":"coldBlue"} h={0.077} r={0.036}
          position={[s*0.109,0.031,0.157]} rotation={[Math.PI/2,0,0]}/>
        <Rod k="structure" look="whitePaint" a={shoulder} b={elbow} r={0.101}/>
        <Rod k="structure" look="hotRed" a={between(shoulder,elbow,0.37)} b={between(shoulder,elbow,0.52)} r={0.105}/>
        {ball(elbow,[0.095,0.094,0.093])}
        <Rod k="structure" look="ceramic" a={elbow} b={palm} r={0.078}/>
        <Rod k="structure" look="anodised" a={between(elbow,palm,0.66)} b={between(elbow,palm,0.79)} r={0.081}/>
        {ball(palm,[0.071,0.069,0.096],"ceramic")}
        {ball([palm[0]-s*0.054,palm[1],palm[2]+0.035],[0.036,0.032,0.054],"ceramic")}
        <Rod k="structure" look="whitePaint" a={hip} b={knee} r={0.11}/>
        <Rod k="structure" look="hotRed" a={between(hip,knee,0.39)} b={between(hip,knee,0.49)} r={0.114}/>
        {ball(knee,[0.111,0.108,0.109],"ceramic")}
        <Rod k="structure" look="ceramic" a={knee} b={ankle} r={0.093}/>
        {ball([ankle[0],ankle[1]-0.016,ankle[2]+0.052],[0.101,0.093,0.168])}
        <Box k="structure" look="anodised" size={[0.17,0.029,0.278]} position={[ankle[0],ankle[1]-0.087,ankle[2]+0.047]}/>
      </group>;
    })}
  </group>;
}

/**
 * Sun, earthshine and reflections. On high and ultra the sun casts shadows: its shadow camera
 * is fitted to the model (`size` = half its largest extent, `target` = its centre).
 */
export function Lights({ size = 20, target = [0, 0, 0], motion, globe }: { size?: number; target?: [number, number, number]; motion: OrbitalMotion; globe: boolean }) {
  const { gfx } = useGraphics();
  const sun = useRef<THREE.DirectionalLight>(null);
  const fill = useRef<THREE.HemisphereLight>(null);
  const rim = useRef<THREE.DirectionalLight>(null);
  const work = useRef<THREE.PointLight>(null);
  const state = useMemo(() => ({
    last: new THREE.Vector3(), since: 0,
    day: new THREE.Color("#fff6e8"), low: new THREE.Color("#ff9563"),
  }), []);
  const gl = useThree(s => s.gl);
  const [tx, ty, tz] = target;
  const r = Math.max(2, size * 1.25);
  useFrame(({ scene }, dt) => {
    const key = sun.current!;
    key.position.copy(key.target.position).addScaledVector(motion.sun, 3 * r);
    const daylight = THREE.MathUtils.smoothstep(motion.elevation, -.26, .36);
    const sunset = 1 - THREE.MathUtils.smoothstep(motion.clearance, 0, .07);
    key.color.copy(state.day).lerp(state.low, sunset);
    key.intensity = 3.2 * motion.light * (1 - .52 * sunset);
    fill.current!.intensity = .18 + daylight * .37;
    rim.current!.intensity = (1 - motion.light) * 1.05;
    // Soft maintenance light close to the bus, with inverse-square falloff.
    work.current!.intensity = globe ? 0 : (1 - motion.light) * 7.5;
    scene.environmentIntensity = .24 + .575 * motion.light + .185 * daylight;
    // Shadow rendering is the expensive part. Reuse the last map for small
    // changes in incidence and skip refreshes while the Sun is occulted.
    state.since += dt;
    if (!globe && gfx.shadows && motion.light > 0 && state.since > .075 &&
        state.last.dot(motion.sun) < .999975) {
      state.last.copy(motion.sun);
      state.since = 0;
      gl.shadowMap.needsUpdate = true;
    }
  });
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
        name="Sunlight"
        intensity={3.2}
        color="#fff6e8"
        castShadow={gfx.shadows > 0}
      />
      {/* Earthshine from below (blue) and a faint fill so shadowed faces are not pure black. */}
      <hemisphereLight ref={fill} args={["#0b0e18", "#619cea", 0.55]} />
      <directionalLight ref={rim} position={[5, 3, -2]} color="#a6c8ff" intensity={0} />
      <pointLight ref={work} position={[tx + 2.4, ty + .4, tz + 2.1]} color="#ffce96" intensity={0} distance={10} />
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

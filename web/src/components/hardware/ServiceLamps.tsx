import { useFrame } from "@react-three/fiber";
import { useContext, useMemo, useRef } from "react";
import * as THREE from "three";
import { MotionContext, type OrbitalMotion } from "../orbitalMotion";

// Small navigation and work lights attached to the structure, not the camera.
// One depth-tested draw for all lamps on a bus or an entire truss.
const vertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 tint;
  uniform float power, pixelRatio, extent;
  varying vec3 radiance;
  void main() {
    vec4 view = modelViewMatrix * vec4(position,1.);
    gl_Position = projectionMatrix * view;
    float apparent = extent / max(.05,-view.z);
    gl_PointSize = clamp(apparent*520.,10.,56.) * pixelRatio;
    radiance = tint * power * smoothstep(.001,.017,apparent);
    #include <logdepthbuf_vertex>
  }`;
const fragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  varying vec3 radiance;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 p = gl_PointCoord-.5;
    float d = dot(p,p);
    float falloff = 6.*exp(-340.*d)+.57*exp(-60.*d)+.08*exp(-21.*d);
    gl_FragColor = vec4(radiance*falloff,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

type Mount = { x: number; y: number; z: number; rows?: number; offset?: number };

export function ServiceLamps(mount: Mount) {
  const motion = useContext(MotionContext);
  return motion ? <Lamps {...mount} motion={motion} /> : null;
}

function Lamps({ x, y, z, offset=0, rows=2, motion }: Mount & { motion: OrbitalMotion }) {
  const ref = useRef<THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const [positions, colours] = useMemo(() => {
    const pos: number[] = [], rgb: number[] = [];
    for (let i=0; i<rows; i++) {
      const end = i === 0 || i === rows-1;
      for (const face of [-1,1]) for (const side of [-1,1]) {
        if (!end && side !== face) continue;
        pos.push(side*x, offset+y*(2*i/(rows-1)-1), face*z);
        if (end && side < 0) rgb.push(...(i === 0 ? [1,.045,.009] : [.022,.81,.54]));
        else rgb.push(...(i%2 ? [.59,.81,1.] : [1,.57,.23]));
      }
    }
    return [new Float32Array(pos), new Float32Array(rgb)];
  }, [x,y,z,offset,rows]);
  const uniforms = useMemo(() => ({
    power: { value: 0 }, pixelRatio: { value: 1 }, extent: { value: Math.min(7, Math.max(x,y,z)) },
  }), [x,y,z]);
  useFrame(({ viewport }) => {
    const lamps = ref.current!;
    const strength = 1 - THREE.MathUtils.smoothstep(motion.clearance, -.004, .21);
    lamps.visible = strength > .001;
    lamps.material.uniforms.power.value = strength;
    lamps.material.uniforms.pixelRatio.value = viewport.dpr;
  });
  return (
    <points ref={ref} name="Service lights" raycast={() => {}}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions,3]}/>
        <bufferAttribute attach="attributes-tint" args={[colours,3]}/>
      </bufferGeometry>
      <shaderMaterial vertexShader={vertex} fragmentShader={fragment} uniforms={uniforms}
        transparent depthWrite={false} blending={THREE.AdditiveBlending}/>
    </points>
  );
}

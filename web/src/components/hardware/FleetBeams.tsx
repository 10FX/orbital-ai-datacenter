import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { AdditiveBlending, DoubleSide, Vector2, Vector3 } from "three";
import type { Scenario } from "../../engine/types";
import { useGlowTexture } from "../earth";
import { sightlines } from "./sightlines";

// A constant-pixel ribbon from the actual aperture to the neighbouring node.
// Clip at the eye before projecting, so links never flip across the screen.
const vertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform vec3 start, finish;
  uniform vec2 screen;
  varying vec3 coord;
  varying float span;
  void main() {
    vec4 a = modelViewMatrix * vec4(start, 1.);
    vec4 b = modelViewMatrix * vec4(finish, 1.);
    float nearZ = -0.5;
    if (max(-a.z, -b.z) <= -nearZ) {
      gl_Position = vec4(2.,2.,2.,1.);
      return;
    }
    if (a.z > nearZ) a = mix(a,b,(nearZ-a.z)/(b.z-a.z));
    if (b.z > nearZ) b = a + (b-a)*((nearZ-a.z)/(b.z-a.z));
    // Keep interpolation stable across the scale from metres to thousands of km.
    b = mix(a,b,min(1.,500.*abs(a.z)/max(.001,abs(b.z))));
    vec4 origin = projectionMatrix * a;
    vec4 target = projectionMatrix * b;
    vec2 d = (target.xy/target.w - origin.xy/origin.w) * screen * .5;
    span = max(.001,length(d));
    vec2 normal = vec2(-d.y,d.x) / span;
    gl_Position = mix(origin,target,uv.x);
    gl_Position.xy += normal * (uv.y-.5) * 22. * gl_Position.w / screen;
    coord = vec3(uv,1.) * gl_Position.w;
    #include <logdepthbuf_vertex>
  }`;
const fragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform float phase, opacity;
  varying vec3 coord;
  varying float span;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 p = clamp(coord.xy/max(coord.z, 1.e-6), 0., 1.);
    float x = 11. * abs(p.y-.5);
    float pixels = p.x * span;
    float run = min(span, 1700.);
    float delta = pixels - (fract(phase)*1.25-.10) * run;
    float pulse = exp(-abs(delta) * (delta < 0. ? .036 : .25));
    float glint = exp(-abs(delta)*.36) + .75 * exp(-pixels*.10);
    float core = exp(-x*x*1.95);
    float halo = exp(-x*x*.19);
    float a = core*(.52+.42*pulse) + halo*(.068+.26*pulse) + .45*glint*exp(-x*x*.52);
    vec3 ruby = mix(vec3(1.,.045,.027),vec3(2.7,.48,.20),pulse);
    vec3 light = ruby + vec3(1.7,1.3,1.) * (core*glint);
    gl_FragColor = vec4(light, opacity * min(1.,a) * smoothstep(0.,18.,span));
    #include <colorspace_fragment>
  }`;

interface Link { start: Vector3; finish: Vector3 }

function Beam({ link, index, size }: { link: Link; index: number; size: number }) {
  const uniforms = useMemo(() => ({
    start: { value: link.start }, finish: { value: link.finish },
    screen: { value: new Vector2() }, phase: { value: index * 0.367 }, opacity: { value: 1 },
  }), [link, index]);
  const reduced = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const glow = useGlowTexture("#fff7ec", "#ff715b");
  useEffect(() => () => glow.dispose(), [glow]);
  useFrame(({ clock, camera, size: viewport }) => {
    uniforms.screen.value.set(viewport.width, viewport.height);
    if (!reduced) uniforms.phase.value = clock.elapsedTime * 0.32 + index * 0.367;
    uniforms.opacity.value = Math.min(1, size * 100 / Math.max(1, camera.position.length()));
  });
  return (
    <group name="isl-signal">
      <mesh frustumCulled={false} renderOrder={2}>
        <planeGeometry />
        <shaderMaterial uniforms={uniforms} vertexShader={vertex} fragmentShader={fragment}
          side={DoubleSide} forceSinglePass transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <sprite position={link.finish} scale={[0.019, 0.019, 1]}>
        <spriteMaterial sizeAttenuation={false} map={glow} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>
    </group>
  );
}

export function FleetBeams({ scenario, size }: { scenario: Scenario; size: number }) {
  const scene = useThree(s => s.scene);
  const lines = useMemo(() => sightlines(scenario).filter(l => l.active), [scenario]);
  const [links, setLinks] = useState<Link[]>([]);
  useLayoutEffect(() => {
    if (!lines.length) { setLinks([]); return; }
    const root = scene.getObjectByName("builder");
    const sockets = (root?.getObjectsByProperty("name", "isl-aperture") ?? []).map(o => o.getWorldPosition(new Vector3()));
    const next: Link[] = [];
    for (const { dir, distance } of lines) {
      if (!sockets.length) break;
      sockets.sort((a, b) => b.dot(dir) - a.dot(dir));
      next.push({ start: sockets.shift()!, finish: dir.clone().multiplyScalar(distance * 1000) });
    }
    setLinks(next);
  }, [scene, lines, size]);
  return <>{links.map((link, i) => <Beam key={i} link={link} index={i} size={size} />)}</>;
}

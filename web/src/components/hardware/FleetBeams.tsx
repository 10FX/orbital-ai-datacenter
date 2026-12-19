import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { DoubleSide, Vector2, Vector3, type Mesh, type ShaderMaterial } from "three";
import type { Scenario } from "../../engine/types";
import { catalog } from "../../engine/catalog";
import { pulseInterval } from "../../engine/optical";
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
    // Just the moving packet: no background stroke or permanent marker.
    float head = phase * (min(span, 960.) + 28.);
    float d = pixels - head;
    if (d < -28. || d > 5.) discard;
    float trail = smoothstep(-28., 0., d) * (1.-smoothstep(0., 3., d));
    float core = exp(-x*x*1.65) * trail;
    float flash = exp(-d*d*.16-x*x*.48);
    float glow = exp(-x*x*.17) * trail;
    float intensity = min(1., core + flash + .26*glow);
    vec3 ruby = vec3(2.4,.035,.012) + vec3(1.8,.74,.36)*flash;
    gl_FragColor = vec4(ruby, opacity * intensity * smoothstep(0.,12.,span));
    #include <colorspace_fragment>
  }`;

interface Link { start: Vector3; finish: Vector3 }

function Beam({ link, index, size, interval }: { link: Link; index: number; size: number; interval: number }) {
  const packet = useRef<Mesh>(null);
  const material = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(() => ({
    start: { value: link.start }, finish: { value: link.finish },
    screen: { value: new Vector2() }, phase: { value: 0 }, opacity: { value: 1 },
  }), [link]);
  const reduced = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  useFrame(({ clock, camera, size: viewport }) => {
    if (!packet.current || !material.current) return;
    const age = (clock.elapsedTime + index * interval / 4) % interval;
    const duration = Math.min(0.42, interval * 0.62);
    packet.current.visible = Number.isFinite(interval) && (reduced || age < duration);
    if (!packet.current.visible) return;
    // Fiber owns the live uniforms and may copy scalar values on mount.
    const live = material.current.uniforms;
    live.screen.value.set(viewport.width, viewport.height);
    live.phase.value = reduced ? 0.14 : age / duration;
    live.opacity.value = Math.min(reduced ? 0.5 : 1, size * 100 / Math.max(1, camera.position.length()));
  });
  return (
    <mesh name="isl-signal" ref={packet} frustumCulled={false} renderOrder={2}>
      <planeGeometry />
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertex} fragmentShader={fragment}
        side={DoubleSide} forceSinglePass transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

export function FleetBeams({ scenario, size }: { scenario: Scenario; size: number }) {
  const interval = pulseInterval(catalog.isl_terminals.find(t => t.id === scenario.satellite.isl)?.gbps ?? 0);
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
  return <>{links.map((link, i) => <Beam key={i} link={link} index={i} size={size} interval={interval} />)}</>;
}

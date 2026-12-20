import { useFrame } from "@react-three/fiber";
import { useContext, useMemo, useRef } from "react";
import { DoubleSide, Vector2, Vector3, type Mesh, type Object3D, type ShaderMaterial } from "three";
import type { Scenario } from "../../engine/types";
import { catalog } from "../../engine/catalog";
import { pulseInterval } from "../../engine/optical";
import { bearings, anchorIndex } from "./sightlines";
import { MotionContext } from "../orbitalMotion";
import { fleetSlots } from "../../engine/orbit";
import { aimAngles, checkout, mounts, point, type Terminal } from "./pointing";
import { refreshMotion } from "./batch";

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

interface Link { start: Vector3; finish: Vector3; locked:boolean }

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
    if(!link.locked){ packet.current.visible=false; return; }
    const age = (clock.elapsedTime + index * interval / 4) % interval;
    const duration = Math.min(0.42, interval * 0.62);
    packet.current.visible = Number.isFinite(interval) && (reduced || age < duration);
    if (!packet.current.visible) return;
    // Fiber owns the live uniforms and may copy scalar values on mount.
    const live = material.current.uniforms;
    live.start.value.copy(link.start);
    live.finish.value.copy(link.finish);
    live.screen.value.set(viewport.width, viewport.height);
    live.phase.value = reduced ? 0.14 : age / duration;
    live.opacity.value = Math.min(reduced ? 0.5 : 1, size * 100 / Math.max(1, camera.position.length()));
  });
  return (
    <mesh name="isl-signal" ref={packet} visible={false} frustumCulled={false} renderOrder={2}>
      <planeGeometry />
      <shaderMaterial ref={material} uniforms={uniforms} vertexShader={vertex} fragmentShader={fragment}
        side={DoubleSide} forceSinglePass transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function visible(node:Object3D) {
  for(let p:Object3D|null=node;p;p=p.parent){
    if(!p.visible || (p.name==="assembly-step" && p.position.lengthSq()>1e-10)) return false;
  }
  return true;
}

export function FleetBeams({ scenario, size }: { scenario?: Scenario; size: number }) {
  const motion = useContext(MotionContext);
  const interval=pulseInterval(catalog.isl_terminals.find(t=>t.id===scenario?.satellite.isl)?.gbps??0);
  const state=useMemo(()=>{
    const slots = scenario && scenario.fleet.per_plane * scenario.fleet.planes > 1 ?
      fleetSlots(scenario, catalog) : undefined;
    return {
      sample:scenario?bearings(scenario,slots):()=>[],
      anchor:scenario && slots ? slots[anchorIndex(scenario)] : undefined,
      lastSample:NaN,
      lines:[] as ReturnType<ReturnType<typeof bearings>>,
      time:0,next:0,links:Array.from({length:4},()=>({start:new Vector3(),finish:new Vector3(),locked:false})),
      target:new Vector3(),local:new Vector3(),used:new Set<Terminal>(),
      reduced:matchMedia("(prefers-reduced-motion: reduce)").matches,
    };
  },[scenario]);

  useFrame(({scene},delta)=>{
    const devices=mounts.get(scene);
    for(const l of state.links) l.locked=false;
    const first=devices?.values().next().value;
    if(!devices || !first || !visibleScene(first.base)) return;
    const dt=Math.min(0.1,delta);
    state.time+=dt;
    if(state.time>=state.next){
      const epoch=motion && state.anchor ? motion.epoch(state.anchor) : state.reduced ? 0 : state.time;
      if(epoch!==state.lastSample) {
        state.lines=state.sample(epoch);
        state.lastSample=epoch;
      }
      state.next=state.time+0.12;
    }
    const {used,local,target}=state;
    used.clear();
    let n=0;
    for(const line of state.lines) {
      if(!line.active) continue;
      target.copy(line.dir).multiplyScalar(line.distance*1000);
      let mount:Terminal|undefined;
      let best=-Infinity,az=0,el=0;
      for(const t of devices){
        if(used.has(t)||!visible(t.base)) continue;
        t.base.updateWorldMatrix(true,false);
        local.setFromMatrixPosition(t.base.matrixWorld);
        const outward=local.dot(line.dir);
        local.copy(target);
        t.base.worldToLocal(local);
        local.sub(t.tilt.position).normalize();
        const a=aimAngles(local);
        if(!a.reachable) continue;
        // Hold the current peer through range reordering. Prefer an outboard
        // mount facing the peer when acquiring a new sight line.
        const score=(t.neighbour===line.index?1e6:0)+local.z*8+outward;
        if(score>best) {best=score; mount=t; az=a.yaw; el=a.pitch;}
      }
      if(!mount) continue;
      mount.neighbour=line.index;
      used.add(mount);
      const motion=point(mount,az,el,dt,state.reduced);
      if(motion.moved) refreshMotion(mount.yaw);
      const l=state.links[n++];
      if(motion.locked){
        mount.aperture.getWorldPosition(l.start);
        l.finish.copy(target);
        l.locked=true;
      }
    }
    let idle=0;
    for(const t of devices){
      if(used.has(t)) continue;
      const lost=t.neighbour!==undefined;
      t.neighbour=undefined;
      if(!visible(t.base) || (idle>=4 && !lost)) continue;
      const check=state.reduced?{yaw:0,pitch:0}:checkout(state.time,idle++);
      if(point(t,check.yaw,check.pitch,dt,state.reduced).moved) refreshMotion(t.yaw);
    }
  },-1);
  return <>{state.links.map((link,i)=><Beam key={i} link={link} index={i} size={size} interval={interval}/>)}</>;
}

// During a flight the entire ship layer is invisible at globe scale.
function visibleScene(node:Object3D) {
  for(let p:Object3D|null=node;p;p=p.parent) if(p.name==="builder") return p.visible;
  return true;
}

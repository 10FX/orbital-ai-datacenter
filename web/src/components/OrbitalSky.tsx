import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useGraphics } from "./graphics";
import { starGeometry } from "./skyGeometry";
import type { OrbitalMotion } from "./orbitalMotion";

// Both passes use directions at infinity. Translation during the flight to
// orbit must not shift the Sun relative to its light or move the constellations.
const starsVertex = /* glsl */ `
  attribute vec2 photometry;
  uniform float pixelRatio, exposure;
  uniform vec3 sunlight;
  varying vec3 radiance;
  varying float spread;
  void main() {
    float magnitude = photometry.x, bv = photometry.y;
    vec3 blue = vec3(.55,.74,1.);
    vec3 white = vec3(1.,.96,.89);
    vec3 tint = mix(blue, white, smoothstep(-.32,.56,bv));
    tint = mix(tint, vec3(1.,.48,.21), smoothstep(.56,1.83,bv));
    float bright = 1. - smoothstep(-1.,5.6,magnitude);
    // Compress the magnitude range to keep the brighter stars legible in daylight.
    float flux = .027 * exp2((6. - magnitude)*.91);
    vec3 dir = mat3(modelMatrix) * position;
    float glare = 1. - smoothstep(.90, .999, dot(dir, sunlight));
    radiance = tint * flux * glare * exposure;
    float size = (3.4 + 7. * bright) * pixelRatio;
    gl_PointSize = max(3.,size);
    spread = gl_PointSize / max(1.,pixelRatio) / (1. + bright*.84);
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*dir,1.);
    gl_Position.z = 0.;
  }`;

const starsFragment = /* glsl */ `
  varying vec3 radiance;
  varying float spread;
  void main() {
    vec2 p = (gl_PointCoord - .5) * spread;
    float r2 = dot(p,p);
    float glow = exp(-2.08*r2) + .061*exp(-.51*r2);
    gl_FragColor = vec4(radiance*glow,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function StarField({ motion }: { motion: OrbitalMotion }) {
  const sun = motion.sun;
  const points = useRef<THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  useFrame(() => {
    const field = points.current!;
    field.quaternion.copy(motion.sky);
    field.material.uniforms.sunlight.value.copy(sun);
    field.material.uniforms.exposure.value = 1 + .85 * (1 - motion.light);
  });
  const { gfx } = useGraphics();
  const dpr = useThree(s => s.viewport.dpr);
  const buffer = useLoader(THREE.FileLoader, import.meta.env.BASE_URL + "textures/hyg41.bin",
    loader => loader.setResponseType("arraybuffer")) as ArrayBuffer;
  const geometry = useMemo(() => starGeometry(buffer), [buffer]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const uniforms = useMemo(() => ({ pixelRatio: { value: dpr }, exposure: { value: 1 }, sunlight: { value: sun } }), [dpr, sun]);
  const limit = Math.min(geometry.attributes.position.count, Math.round(10000 * gfx.stars));
  return (
    <points ref={points} name="HYG" renderOrder={-100} frustumCulled={false} geometry={geometry} geometry-drawRange-count={limit}>
      <shaderMaterial vertexShader={starsVertex} fragmentShader={starsFragment} uniforms={uniforms}
        depthWrite={false} depthTest={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

const sunVertex = /* glsl */ `
  uniform vec3 sunlight, centre;
  uniform float radius;
  varying vec2 offset;
  varying float visibility;
  void main() {
    vec3 axis = abs(sunlight.x) < .5 ? vec3(1.,0.,0.) : vec3(0.,1.,0.);
    vec3 right = normalize(cross(sunlight,axis));
    vec3 up = cross(right, sunlight);
    offset = position.xy * .31;
    vec3 dir = sunlight + right * offset.x + up * offset.y;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*dir,1.);
    gl_Position.z = 0.;
    // Fade optical scatter as the disc slips behind the limb in Orbit.
    vec3 toEarth = centre - cameraPosition;
    float clearance = length(cross(toEarth,sunlight)) - radius;
    float penumbra = max(1., length(toEarth)*.005);
    visibility = dot(toEarth,sunlight) < 0. ? 1. : smoothstep(-penumbra,penumbra,clearance);
  }`;

const sunFragment = /* glsl */ `
  varying vec2 offset;
  varying float visibility;
  void main() {
    // Radial profile in solar radii. The photosphere is much smaller than
    // the glare. A pixel-sized transition keeps the edge stable during pans.
    vec2 p = offset / .00465;
    float r = length(p);
    float edge = max(.01,.53*fwidth(r));
    float disc = 1. - smoothstep(1.-edge,1.+edge,r);
    float mu = sqrt(max(0., 1.-r*r));
    vec3 light = vec3(16.,14.7,12.8) * disc * (.51+.49*mu);
    float a = atan(p.y,p.x+.00001);
    float streamers = 1. + .085*cos(11.*a+sin(7.*a)) + .065*sin(27.*a+cos(13.*a));
    float halo = 1.65*exp(-.74*r) + .37*exp(-.198*r) + .036*exp(-.057*r);
    float spike = abs(sin(a*3.+.18))*r;
    float rays = exp(-spike*1.35)*(.85*exp(-r*.145)+.10*exp(-r*.046));
    float skirt = .065*exp(-abs(p.y)*2.)*exp(-abs(p.x)*.048);
    vec3 glare = vec3(1.,.83,.58)*halo*streamers + vec3(1.,.93,.79)*rays + vec3(.64,.82,1.)*skirt;
    light += glare*visibility*(1.-smoothstep(41.,65.,r));
    gl_FragColor = vec4(light,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export default function OrbitalSky({ motion, centre, radius }: { motion: OrbitalMotion; centre: THREE.Vector3; radius: number }) {
  const sun = motion.sun;
  const disc = useRef<THREE.ShaderMaterial>(null);
  useFrame(() => disc.current!.uniforms.sunlight.value.copy(sun));
  const uniforms = useMemo(() => ({
    sunlight: { value: sun }, centre: { value: centre }, radius: { value: radius },
  }), [sun, centre, radius]);
  return (
    <>
      <Suspense fallback={null}><StarField motion={motion} /></Suspense>
      <mesh name="Photosphere" renderOrder={-99} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
        <shaderMaterial ref={disc} vertexShader={sunVertex} fragmentShader={sunFragment} uniforms={uniforms}
          side={THREE.DoubleSide} depthWrite={false} depthTest={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </>
  );
}

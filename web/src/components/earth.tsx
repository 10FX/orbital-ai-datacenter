// Shared Earth rendering: day/night surface with relief, clouds, ocean glint,
// city lights, and an atmosphere shell lit by the sun. Used by the globe view
// (Earth of radius 1 at the origin) and as the backdrop of the satellite view
// (Earth far below, at the angular size it has from the satellite's altitude).
import { useLoader } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";

const BASE = import.meta.env.BASE_URL;

export function useEarthTextures() {
  const tex = useLoader(THREE.TextureLoader, [
    `${BASE}textures/earth_atmos_2048.jpg`,
    `${BASE}textures/earth_lights_2048.png`,
    `${BASE}textures/earth_clouds_1024.jpg`,
    `${BASE}textures/earth_specular_2048.jpg`,
    `${BASE}textures/earth_normal_2048.jpg`,
  ]);
  const [day, night] = tex;
  day.colorSpace = THREE.SRGBColorSpace;
  night.colorSpace = THREE.SRGBColorSpace;
  for (const t of tex) t.anisotropy = 4;
  return tex;
}

const surfaceVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN, vT, vB;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec3 n = normalize(position);
    // Tangent frame of a UV sphere: east and north.
    vec3 t = normalize(vec3(n.z, 0.0, -n.x) + 1e-5);
    mat3 m = mat3(modelMatrix);
    vN = normalize(m * n);
    vT = normalize(m * t);
    vB = normalize(m * cross(n, t));
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const surfaceFragment = /* glsl */ `
  uniform sampler2D dayMap, nightMap, cloudMap, specMap, normalMap;
  uniform vec3 sunDir;
  uniform float cloudShift;
  uniform float nightGain;
  uniform float hazeGain;
  varying vec2 vUv;
  varying vec3 vN, vT, vB;
  varying vec3 vWorldPos;

  void main() {
    vec3 mapN = texture2D(normalMap, vUv).xyz * 2.0 - 1.0;
    vec3 Ng = normalize(vN);
    vec3 N = normalize(Ng + 0.55 * (mapN.x * normalize(vT) + mapN.y * normalize(vB)));
    vec3 V = normalize(cameraPosition - vWorldPos);

    float dg = dot(Ng, sunDir);
    float dn = dot(N, sunDir);
    float clouds = texture2D(cloudMap, vUv + vec2(cloudShift, 0.0)).r;
    clouds = smoothstep(0.08, 0.9, clouds);

    vec3 albedo = texture2D(dayMap, vUv).rgb;
    float light = clamp(dn, 0.0, 1.0);
    vec3 day = albedo * (0.02 + 1.15 * light);
    // Clouds: bright on the day side, with a soft shadow under them.
    day *= 1.0 - 0.35 * texture2D(cloudMap, vUv + vec2(cloudShift + 0.002, 0.001)).r * light;
    day = mix(day, vec3(1.0) * (0.03 + 1.05 * clamp(dg, 0.0, 1.0)), clouds * 0.9);

    // Sun glint on the oceans.
    float ocean = texture2D(specMap, vUv).r;
    vec3 H = normalize(sunDir + V);
    float spec = pow(max(dot(Ng, H), 0.0), 220.0) * ocean * (1.0 - clouds) * step(0.0, dg);
    day += vec3(1.0, 0.9, 0.72) * spec * 0.28 + vec3(0.6, 0.75, 1.0) * pow(max(dot(Ng, H), 0.0), 12.0) * ocean * 0.05 * (1.0 - clouds);

    // City lights on the night side, dimmed by clouds.
    float nightMask = smoothstep(0.08, -0.18, dg);
    vec3 lights = texture2D(nightMap, vUv).rgb;
    lights = pow(lights, vec3(1.4)) * vec3(1.0, 0.78, 0.5) * nightGain * (1.0 - 0.75 * clouds);

    // Warm band along the terminator.
    float twilight = exp(-dg * dg * 150.0);
    vec3 col = day + lights * nightMask;
    col += vec3(1.0, 0.45, 0.18) * twilight * 0.04 * (0.3 + clouds) * hazeGain;

    // Atmospheric haze toward the limb, blue on the day side, orange at sunset.
    float fres = pow(1.0 - max(dot(Ng, V), 0.0), 3.0);
    vec3 sky = mix(vec3(1.0, 0.45, 0.2), vec3(0.35, 0.62, 1.0), smoothstep(-0.05, 0.35, dg));
    col += sky * fres * smoothstep(-0.12, 0.3, dg) * hazeGain;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function makeEarthMaterial(tex: THREE.Texture[], sunDir: THREE.Vector3) {
  const [day, night, clouds, spec, normal] = tex;
  return new THREE.ShaderMaterial({
    uniforms: {
      dayMap: { value: day },
      nightMap: { value: night },
      cloudMap: { value: clouds },
      specMap: { value: spec },
      normalMap: { value: normal },
      sunDir: { value: sunDir.clone().normalize() },
      cloudShift: { value: 0 },
      nightGain: { value: 2.2 },
      hazeGain: { value: 0.9 },
    },
    vertexShader: surfaceVertex,
    fragmentShader: surfaceFragment,
  });
}

// Atmosphere shell: for each pixel, the view ray's closest approach to the
// Earth's centre gives the altitude it grazes; density falls off exponentially
// with that altitude and the colour depends on how sunlit that point is.
const atmoVertex = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const atmoFragment = /* glsl */ `
  uniform vec3 sunDir;
  uniform vec3 center;
  uniform float radius;
  uniform float scaleHeight;
  uniform float strength;
  varying vec3 vWorldPos;
  void main() {
    vec3 D = normalize(vWorldPos - cameraPosition);
    vec3 oc = center - cameraPosition;
    float tc = dot(oc, D);
    vec3 closest = cameraPosition + D * tc - center;
    float b = length(closest) / radius;
    // Rays that hit the planet are hidden behind it; keep a thin rim over the disk edge.
    float alt = max(b - 1.0, 0.0);
    float density = exp(-alt / scaleHeight) * smoothstep(0.985, 1.0, b);
    float mu = dot(normalize(closest), sunDir);
    float lit = smoothstep(-0.18, 0.22, mu);
    vec3 col = mix(vec3(1.0, 0.38, 0.12), vec3(0.3, 0.58, 1.0), smoothstep(-0.05, 0.4, mu));
    float forward = pow(max(dot(D, sunDir), 0.0), 12.0);
    col += vec3(1.0, 0.75, 0.45) * forward * 1.5;
    gl_FragColor = vec4(col * density * lit * strength, 1.0);
  }`;

export function makeAtmosphereMaterial(sunDir: THREE.Vector3, center: THREE.Vector3, radius: number, scaleHeight = 0.018, strength = 1.6) {
  return new THREE.ShaderMaterial({
    uniforms: {
      sunDir: { value: sunDir.clone().normalize() },
      center: { value: center.clone() },
      radius: { value: radius },
      scaleHeight: { value: scaleHeight },
      strength: { value: strength },
    },
    vertexShader: atmoVertex,
    fragmentShader: atmoFragment,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Radial-gradient sprite texture (sun glare, glows). */
export function useGlowTexture(inner = "rgba(255,250,235,1)", mid = "rgba(255,210,140,0.35)") {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grd.addColorStop(0, inner);
    grd.addColorStop(0.08, inner);
    grd.addColorStop(0.2, mid);
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [inner, mid]);
}

/** True on phones and small tablets: fewer pixels and lighter post-processing. */
export const isMobile = () =>
  typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches || window.innerWidth < 760);

// Shared Earth rendering: day/night surface with relief, clouds, ocean glint,
// city lights, and an atmosphere shell lit by the sun. Used by the globe view
// (Earth of radius 1 at the origin) and as the backdrop of the satellite view
// (Earth far below, at the angular size it has from the satellite's altitude).
import { useLoader, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";

const BASE = import.meta.env.BASE_URL;

const SD = [
  `${BASE}textures/earth_atmos_2048.jpg`,
  `${BASE}textures/earth_lights_2048.png`,
  `${BASE}textures/earth_clouds_1024.jpg`,
  `${BASE}textures/earth_specular_2048.jpg`,
  `${BASE}textures/earth_normal_2048.jpg`,
];
// NASA sets (2048 px for the landing hero, 4096 px on high, 8192 px on ultra), WebP: Blue Marble Next Generation day colour,
// Black Marble 2016 city lights, and one map packing GEBCO relief (R), roughness (G, low on the
// oceans) and clouds (B). Built by web/scripts/make_earth_textures.py.
const HD = (n: number) => [`${BASE}textures/earth_day_${n}.webp`, `${BASE}textures/earth_night_${n}.webp`, `${BASE}textures/earth_relief_${n}.webp`];

const bitmapOptions = (loader: THREE.ImageBitmapLoader) =>
  loader.setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });

/** Regional close-up maps use the same colour space and dimensions as the
 * packed Earth maps, with a much smaller geographic footprint per texel. */
export function useRegionalMaps(width: number) {
  const bitmaps = useLoader(THREE.ImageBitmapLoader, [
    `${BASE}textures/med_day_${width}.webp`,
    `${BASE}textures/med_relief_${width}.webp`,
  ], bitmapOptions) as ImageBitmap[];
  return useMemo(() => bitmaps.map((bitmap, i) => {
    const texture = new THREE.Texture(bitmap);
    texture.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.flipY = false;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  }), [bitmaps]);
}

export function preloadEarth(n: 2048 | 4096 | 8192) {
  // Same cache key as useEarthTextures. Decoding runs off the main thread.
  useLoader.preload(THREE.ImageBitmapLoader, HD(n), bitmapOptions);
  return Promise.resolve();
}

/** Earth textures: the light 2048 px set, or the NASA set at 4096 or 8192 px (8192 only where the GPU takes it). */
export function useEarthTextures(res: 2048 | 4096 | 8192 = 2048, nasa2048 = false) {
  const max = useThree((s) => s.gl.capabilities.maxTextureSize);
  const n = res === 8192 && max < 8192 ? 4096 : res;
  // The NASA set also exists at 2048 px: light enough to reach the GPU at once (the landing hero uses it).
  const nasa = n > 2048 || nasa2048;
  // The NASA sets are big WebP files: decoding them as <img> blocks the page for about a second when
  // they reach the GPU. ImageBitmapLoader decodes them off the main thread instead.
  const bitmaps = useLoader(
    THREE.ImageBitmapLoader,
    nasa ? HD(n) : [],
    bitmapOptions,
  ) as ImageBitmap[];
  const sd = useLoader(THREE.TextureLoader, nasa ? [] : SD);
  const tex = useMemo(() => {
    if (!nasa) return sd;
    return bitmaps.map((b) => {
      const t = new THREE.Texture(b);
      t.flipY = false;
      t.needsUpdate = true;
      return t;
    });
  }, [nasa, sd, bitmaps]);
  const [day, night] = tex;
  day.colorSpace = THREE.SRGBColorSpace;
  night.colorSpace = THREE.SRGBColorSpace;
  for (const t of tex) {
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = n > 2048 ? 16 : 4;
    t.userData.res = n;
  }
  return tex;
}

/** The Earth shader takes close to a second to compile, and WebGL would block the page while it does.
 *  This compiles it in the background (KHR_parallel_shader_compile, via compileAsync) and says when it
 *  can be drawn without a stall. */
export function useCompiled(material: THREE.Material) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const [ok, setOk] = useState<THREE.Material | null>(null);
  useEffect(() => {
    let live = true;
    const probe = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), material);
    gl.compileAsync(probe, camera, scene)
      .catch(() => undefined)
      .then(() => live && setOk(material))
      .finally(() => probe.geometry.dispose());
    return () => {
      live = false;
    };
  }, [gl, camera, scene, material]);
  return ok === material;
}

const surfaceVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vUv;
  varying vec3 vN, vT, vB;
  varying vec3 vWorldPos;
  varying vec3 vObj;
  void main() {
    vUv = uv;
    vec3 n = normalize(position);
    vObj = n;
    // Tangent frame of a UV sphere: east and north.
    vec3 t = normalize(vec3(n.z, 0.0, -n.x) + 1e-5);
    mat3 m = mat3(modelMatrix);
    vN = normalize(m * n);
    vT = normalize(m * t);
    vB = normalize(m * cross(n, t));
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
    #include <logdepthbuf_vertex>
  }`;

const surfaceFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D dayMap, nightMap, cloudMap, specMap, normalMap;
  uniform vec3 sunDir;
  uniform float cloudShift;
  uniform float nightGain;
  uniform float hazeGain;
  uniform float texRes;
  // 1 in the orbital views (Earth seen from a few hundred km): cloud cells, aerial perspective.
  uniform float orbitView;
  varying vec2 vUv;
  varying vec3 vN, vT, vB;
  varying vec3 vWorldPos;
  varying vec3 vObj;

  #ifdef HD
  // Fine detail below the texture's ~10 km pixels, faded out where it would alias (far views).
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  // The octave count is a uniform so the shader compiler keeps a loop instead of unrolling six
  // inlined copies of it (that unrolling made the shader take close to a second to compile).
  uniform int octaves;
  float fbm(vec3 p) { float a = 0.5, t = 0.0; for (int i = 0; i < 8; i++) { if (i >= octaves) break; t += a * vnoise(p); p *= 2.03; a *= 0.5; } return t; }
  // Packed map: relief in R, roughness in G (smooth = ocean), clouds in B.
  float cloudAt(vec2 uv) { return texture2D(cloudMap, uv).b; }
  float detailFade() { return 1.0 - smoothstep(0.25, 1.0, length(fwidth(vObj)) * 900.0); }
  // A finer layer that only shows up very close, when zooming down to the satellites.
  float fineFade() { return 1.0 - smoothstep(0.25, 1.0, length(fwidth(vObj)) * 4200.0); }
  float oceanAt(vec2 uv) { return smoothstep(0.35, 0.12, texture2D(specMap, uv).g); }
  vec2 slope(vec2 uv) {
    vec2 px = vec2(1.0 / texRes, 2.0 / texRes);
    float hx = texture2D(normalMap, uv + vec2(px.x, 0.0)).r - texture2D(normalMap, uv - vec2(px.x, 0.0)).r;
    float hy = texture2D(normalMap, uv + vec2(0.0, px.y)).r - texture2D(normalMap, uv - vec2(0.0, px.y)).r;
    // Same slope whatever the resolution: finer pixels see smaller height steps.
    return vec2(hx, hy) * 2.2 * (texRes / 4096.0);
  }
  #else
  float cloudAt(vec2 uv) { return texture2D(cloudMap, uv).r; }
  float oceanAt(vec2 uv) { return texture2D(specMap, uv).r; }
  vec2 slope(vec2 uv) { return texture2D(normalMap, uv).xy * 2.0 - 1.0; }
  #endif

  void main() {
    #include <logdepthbuf_fragment>
    vec2 mapN = slope(vUv);
    vec3 Ng = normalize(vN);
    #ifdef HD
    vec3 N = normalize(Ng - (mapN.x * normalize(vT) + mapN.y * normalize(vB)));
    #else
    vec3 N = normalize(Ng + 0.55 * (mapN.x * normalize(vT) + mapN.y * normalize(vB)));
    #endif
    vec3 V = normalize(cameraPosition - vWorldPos);

    float dg = dot(Ng, sunDir);
    float dn = dot(N, sunDir);
    float clouds = cloudAt(vUv + vec2(cloudShift, 0.0));
    vec3 albedo = texture2D(dayMap, vUv).rgb;
    // Coverage from the map (≈10 km pixels); thickness drives how white a cloud looks.
    float cover = clouds;
    // Relief inside a cloud (cauliflower tops catch more light than the hollows between them).
    float puff = 0.5;
    #ifdef DETAIL
    float fade = detailFade();
    if (fade > 0.0) {
      float d1 = fbm(vObj * 900.0);
      albedo *= mix(1.0, 0.82 + 0.36 * d1, fade);
      // Cloud cells: the map's coverage sets a threshold on warped noise, so a half-covered
      // pixel becomes separate cells with clear gaps instead of a grey veil.
      vec3 p = vObj * 650.0;
      vec3 w = vec3(fbm(vObj * 160.0), fbm(vObj * 160.0 + 5.2), fbm(vObj * 160.0 + 9.7)) * 2.2;
      float n = fbm(p + w);
      puff = n;
      float cells = smoothstep(0.36, 0.7, n + cover - 0.5);
      float ff = fineFade();
      if (ff > 0.0) {
        float d3 = fbm(vObj * 4200.0 + w * 3.0);
        albedo *= mix(1.0, 0.88 + 0.24 * d3, ff);
        cells = mix(cells, smoothstep(0.38, 0.64, n * 0.65 + d3 * 0.35 + cover - 0.5), ff);
        puff = d3;
      }
      clouds = mix(clouds, cells, fade * mix(0.6, 1.0, orbitView));
    }
    #endif
    clouds = smoothstep(0.08, 0.9, clouds);
    if (orbitView > 0.5) {
      // Blue Marble is a dark, flat mosaic: lift it toward what astronauts' photos show.
      albedo = pow(albedo, vec3(0.88)) * 1.12;
      float l = dot(albedo, vec3(0.299, 0.587, 0.114));
      albedo = mix(vec3(l), albedo, 1.15);
      // Open ocean reads deep navy from orbit, not teal.
      albedo = mix(albedo, albedo * vec3(0.7, 0.9, 1.35), oceanAt(vUv));
    }

    float light = clamp(dn, 0.0, 1.0);
    vec3 day = albedo * (0.02 + 1.15 * light);
    // Clouds: bright on the day side, with a soft shadow under them.
    day *= 1.0 - 0.35 * cloudAt(vUv + vec2(cloudShift + 0.002, 0.001)) * light;
    // Thick clouds are bright white, thin edges greyer and see-through.
    vec3 cloudCol = mix(vec3(0.66, 0.7, 0.76), vec3(1.0), smoothstep(0.25, 0.95, cover));
    cloudCol *= mix(1.0, 0.72 + 0.5 * puff, orbitView);
    day = mix(day, cloudCol * (0.03 + 1.05 * clamp(dg, 0.0, 1.0)), clouds * 0.92);

    // Sun glint on the oceans.
    float ocean = oceanAt(vUv);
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
    if (orbitView > 0.5) {
      // Aerial perspective: light crosses more air toward the limb (air mass ~ 1/cos), which
      // dims and blues the ground; straight down the view stays sharp and contrasted.
      float mu = max(dot(Ng, V), 0.03);
      float air = min(0.09 / mu, 4.0);
      float T = exp(-air);
      vec3 inscatter = vec3(0.3, 0.52, 1.0) * (1.0 - T) * smoothstep(-0.1, 0.3, dg) * 0.85
                     + vec3(1.0, 0.5, 0.25) * (1.0 - T) * twilight * 0.4;
      col = col * T + inscatter * hazeGain * 2.4;
    } else {
      col += sky * fres * smoothstep(-0.12, 0.3, dg) * hazeGain;
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function makeEarthMaterial(tex: THREE.Texture[], sunDir: THREE.Vector3) {
  const hd = tex.length === 3;
  // The HD set packs relief, roughness and clouds in one map, bound to all three slots.
  const [day, night, clouds, spec, normal] = hd ? [tex[0], tex[1], tex[2], tex[2], tex[2]] : tex;
  return new THREE.ShaderMaterial({
    // DETAIL: noise below the texture's pixels, for close views; the light 2048 set (landing globe, seen whole) skips it.
    defines: hd ? (day.userData.res > 2048 ? { HD: "", DETAIL: "" } : { HD: "" }) : {},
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
      texRes: { value: (day.userData.res as number) || 4096 },
      octaves: { value: 4 },
      orbitView: { value: 0 },
    },
    vertexShader: surfaceVertex,
    fragmentShader: surfaceFragment,
  });
}

// Atmosphere shell: for each pixel, the view ray's closest approach to the
// Earth's centre gives the altitude it grazes; density falls off exponentially
// with that altitude and the colour depends on how sunlit that point is.
const atmoVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
    #include <logdepthbuf_vertex>
  }`;

const atmoFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 sunDir;
  uniform vec3 center;
  uniform float radius;
  uniform float scaleHeight;
  uniform float strength;
  varying vec3 vWorldPos;
  void main() {
    #include <logdepthbuf_fragment>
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

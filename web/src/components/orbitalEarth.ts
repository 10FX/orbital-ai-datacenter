import * as THREE from "three";

// The mesh only bounds the work on screen. Intersect the planet and the
// cloud deck analytically, in Earth radii, even at the lowest mesh quality.
const vertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float earthRadius;
  uniform vec3 sunDir;
  varying vec3 eye, ray, sun, vWorldRay;
  void main() {
    mat3 axes = mat3(normalize(modelMatrix[0].xyz), normalize(modelMatrix[1].xyz), normalize(modelMatrix[2].xyz));
    vec4 world = modelMatrix * vec4(position,1.0);
    eye = ((cameraPosition - modelMatrix[3].xyz) * axes) / earthRadius;
    vWorldRay = world.xyz - cameraPosition;
    ray = vWorldRay * axes / earthRadius;
    sun = sunDir * axes;
    gl_Position = projectionMatrix * viewMatrix * world;
    #include <logdepthbuf_vertex>
  }`;

const fragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D dayMap, nightMap, terrainMap, noiseMap;
  uniform float resolution, kmRadius, earthRadius;
  varying vec3 eye, ray, sun, vWorldRay;
  const float TAU = 6.28318530718;
  vec2 coords(vec3 n) {
    return vec2(atan(n.z,-n.x)/TAU+0.5, asin(clamp(n.y,-1.0,1.0))*2.0/TAU+0.5);
  }
  // The derivatives must follow the short route across the date line.
  vec2 wrapDelta(vec2 d) { return vec2(d.x-floor(d.x+0.5),d.y); }
  float noise2(vec2 p) { return texture2D(noiseMap,p).r-0.5; }
  vec2 cloudPlane(vec3 n) { return n.xy+n.z*vec2(0.62,-0.42); }
  // Distances are measured along the actual line of sight. A high cloud
  // is displaced more than a low one near the limb.
  vec3 hit(vec3 closest,vec3 dir,float impact2,float height) {
    float r=1.0+height/kmRadius;
    return normalize(closest-dir*sqrt(max(0.0,r*r-impact2)));
  }
  void main() {

    vec3 d=normalize(ray);
    float t=-dot(eye,d);
    vec3 closest=eye+d*t;
    float b2=dot(closest,closest);
    float altitude=(sqrt(b2)-1.0)*kmRadius;
    if(t<=0.0 || altitude>132.0) discard;
    // Write the front intersection, not the back of the bounding sphere.
    // The orbital paths and satellites now share this depth buffer.
    #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
      float depth=(t-sqrt(max(0.0,1.0-b2)))*earthRadius*(-(viewMatrix * vec4(normalize(vWorldRay),0.0)).z);
      gl_FragDepth=log2(1.0+max(0.0,depth))*logDepthBufFC*0.5;
    #endif
    vec3 ground=hit(closest,d,b2,0.0);
    vec3 skyPoint=hit(closest,d,b2,9.0);
    float light=dot(ground,sun);
    float grazing=clamp(dot(ground,-d),0.0,1.0);
    float solar=dot(skyPoint,sun);
    float forward=pow(max(0.0,dot(d,sun)),8.0);
    // Upper atmosphere remains in sunlight past local sunset. Thin amber
    // aerosol layer below blue molecular scattering, then faint green airglow.
    float h=max(altitude,0.0);
    float daylight=smoothstep(-0.085,0.17,solar+0.0009*h);
    float dusk=exp(-pow(abs(solar+0.018)*13.0,2.0));
    vec3 blue=mix(vec3(0.25,0.74,1.55),vec3(0.008,0.18,0.86),smoothstep(0.0,26.0,h));
    vec3 horizon=blue*daylight*(0.78+0.28*forward)*exp(-h/15.0);
    horizon+=vec3(1.0,0.4,0.10)*dusk*(0.43+forward)*exp(-h/6.5);
    horizon+=vec3(0.009,0.037,0.029)*(1.0-daylight)*exp(-pow(abs(h-88.0)/8.0,2.0));
    vec3 col=horizon;
    if(altitude<1.0) {
      vec2 uv=coords(ground);
      vec2 dx=wrapDelta(dFdx(uv)),dy=wrapDelta(dFdy(uv));
      vec3 land=textureGrad(dayMap,uv,dx,dy).rgb;
      vec3 terrain=textureGrad(terrainMap,uv,dx,dy).rgb;
      float sea=1.0-smoothstep(0.12,0.43,terrain.g);
      vec3 east=normalize(vec3(ground.z,0.0,-ground.x)+vec3(0.000001,0.0,0.0));
      vec3 north=cross(ground,east);
      vec2 stepUV=vec2(1.0,2.0)/resolution;
      vec2 slopes=vec2(textureGrad(terrainMap,uv+vec2(stepUV.x,0.0),dx,dy).r-terrain.r,
                       textureGrad(terrainMap,uv+vec2(0.0,stepUV.y),dx,dy).r-terrain.r);
      vec3 relief=normalize(ground-(east*slopes.x+north*slopes.y)*(resolution/1050.0)*(1.0-sea));
      // Domain-warped, mip-filtered noise in a local patch of the sphere.
      // Shared texture coordinates keep the detail fixed to the geography.
      vec3 cloudN=hit(closest,d,b2,5.5);
      vec2 cuv=coords(cloudN);
      vec2 cx=wrapDelta(dFdx(cuv)),cy=wrapDelta(dFdy(cuv));
      float coverage=textureGrad(terrainMap,cuv,cx,cy).b;
      vec2 p=cloudPlane(cloudN);
      mat2 rotateOctave=mat2(0.8,0.6,-0.6,0.8);
      vec2 w=vec2(noise2(p*0.46),noise2(p*0.53+0.47));
      vec2 q=p*2.7+w*0.013;
      float billow=0.61*noise2(q)+0.48*noise2(rotateOctave*q*2.54)
                  +0.34*noise2(q*6.43)+0.22*noise2(rotateOctave*q*15.3);
      #ifdef FINE_CLOUDS
        billow+=0.14*noise2(q*28.31)+0.08*noise2(q*56.1);
      #endif
      float density=coverage+billow*1.63*sqrt(max(0.0,coverage*(1.0-coverage)));
      float clouds=smoothstep(0.15,0.72,density);
      float cirrus=textureGrad(terrainMap,coords(hit(closest,d,b2,11.0)),cx,cy).b;
      clouds=mix(clouds,1.0,0.15*smoothstep(0.16,0.85,cirrus));
      // Project the shadow from the ground towards the Sun at cloud height.
      float path=5.5/(kmRadius*max(0.085,light));
      vec3 shadowN=normalize(ground+sun*path);
      float shade=textureGrad(terrainMap,coords(shadowN),dx,dy).b;
      vec2 shadowQ=cloudPlane(shadowN)*2.7+w*0.013;
      float shadowDetail=0.61*noise2(shadowQ)+0.48*noise2(rotateOctave*shadowQ*2.54);
      shade+=shadowDetail*1.63*sqrt(max(0.0,shade*(1.0-shade)));
      float sunlit=smoothstep(-0.045,0.13,light);
      vec3 midday=mix(vec3(1.0,0.43,0.18),vec3(1.0,0.98,0.96),smoothstep(0.0,0.25,light));
      vec3 ocean=vec3(0.001,0.009,0.032)+land*vec3(0.35,0.88,1.0);
      vec3 base=mix(pow(land,vec3(0.86))*1.16,ocean,sea);
      float incidence=max(dot(relief,sun),0.0);
      vec3 surface=base*(vec3(0.11,0.17,0.28)*sunlit+1.6*midday*incidence);
      vec3 halfV=normalize(sun-d);
      float alignment=clamp(dot(ground,halfV),0.0,1.0);
      float fresnel=0.026+0.974*pow(1.0-grazing,5.0);
      float glitter=pow(alignment,190.0)+0.13*pow(alignment,28.0);
      surface+=sea*midday*glitter*fresnel*3.1*sunlit;
      surface*=1.0-0.68*smoothstep(0.15,0.88,shade);
      float localSun=max(0.0,dot(cloudN,sun));
      // Shade the lee side of each billow using its density towards the Sun.
      vec2 upSun=q+cloudPlane(sun-cloudN*dot(cloudN,sun))*(2.7*4.0/kmRadius);
      float slope=noise2(q)-noise2(upSun);
      float edge=clamp(0.68+0.31*coverage+0.50*billow+0.47*slope,0.26,1.19);
      vec3 tops=vec3(0.105,0.16,0.26)*sunlit+midday*sqrt(localSun)*1.32*edge;
      tops+=dusk*vec3(0.32,0.085,0.024)*smoothstep(-0.06,0.02,light);
      vec3 cities=textureGrad(nightMap,uv,dx,dy).rgb;
      vec3 night=vec3(0.001,0.003,0.009)+clouds*vec3(0.004,0.009,0.019);
      night+=cities*vec3(3.2,2.0,1.05)*(1.0-clouds*0.85);
      vec3 terrainColor=mix(surface,tops,clouds)+night*(1.0-smoothstep(-0.13,0.04,light));
      // Curvature limits the slant column even for a tangent ray.
      float column=inversesqrt(grazing*grazing+0.0012);
      vec3 transmission=exp(-vec3(0.054,0.086,0.155)*column);
      float airLight=smoothstep(-0.095,0.27,solar);
      vec3 scatter=mix(vec3(0.18,0.42,0.79),vec3(0.10,0.28,0.56),smoothstep(0.05,0.65,grazing))
                   *(1.0-transmission)*airLight;
      scatter+=vec3(0.76,0.27,0.064)*dusk*(1.0-exp(-0.055*column));
      col=terrainColor*transmission+scatter;
      col=mix(col,horizon,1.0-smoothstep(0.0,0.089,grazing));
    }
    gl_FragColor=vec4(col,1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Small repeatable random field. Mipmaps filter out subpixel cloud cells at
// the horizon and avoid the cost of a long procedural noise loop per pixel.
function cloudNoise() {
  const size = 256;
  const data = new Uint8Array(size * size);
  let seed = 127;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const map = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function orbitalEarth(tex: THREE.Texture[], sun: THREE.Vector3, radiusKm: number, fine = tex[0].userData.res > 2048) {
  const [day, night, terrain] = tex;
  const noise = cloudNoise();
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.BackSide,
    defines: fine ? { FINE_CLOUDS: 1 } : {},
    uniforms: {
      dayMap: { value: day },
      nightMap: { value: night },
      terrainMap: { value: terrain },
      noiseMap: { value: noise },
      resolution: { value: day.userData.res },
      sunDir: { value: sun.clone().normalize() },
      kmRadius: { value: radiusKm },
      earthRadius: { value: 1 },
    },
  });
  material.addEventListener("dispose", () => noise.dispose());
  return material;
}

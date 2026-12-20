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
  uniform sampler2D dayMap, nightMap, terrainMap;
  uniform highp sampler3D noiseMap;
  uniform sampler2D regionalDay, regionalTerrain;
  uniform float regionalWidth, regionalMix;
  uniform float resolution, kmRadius, earthRadius;
  const vec2 scaleUV=vec2(360.,180.)/28.;
  vec2 regionalUV(vec2 uv) { return (uv-vec2(.5,112./180.))*scaleUV; }
  // Fade before the edge of the source imagery. Clouds, sea and shadow
  // evaluate their own intersections, so all three cross the seam smoothly.
  float regionWeight(vec2 local) {
    vec2 inset=min(local,1.-local);
    return regionalMix*smoothstep(.002,.095,min(inset.x,inset.y));
  }
  float cloudField(vec2 uv,vec2 dx,vec2 dy) {
    vec2 local=regionalUV(uv);
    float weight=regionWeight(local);
    if(weight>=1.) return textureGrad(regionalTerrain,local,dx*scaleUV,dy*scaleUV).b;
    float coverage=textureGrad(terrainMap,uv,dx,dy).b;
    if(weight>0.) {
      float measured=textureGrad(regionalTerrain,local,dx*scaleUV,dy*scaleUV).b;
      coverage=mix(coverage,measured,weight);
    }
    return coverage;
  }
  varying vec3 eye, ray, sun, vWorldRay;
  const float TAU = 6.28318530718;
  vec2 coords(vec3 n) {
    return vec2(atan(n.z,-n.x)/TAU+0.5, asin(clamp(n.y,-1.0,1.0))*2.0/TAU+0.5);
  }
  // The derivatives must follow the short route across the date line.
  vec2 wrapDelta(vec2 d) { return vec2(d.x-floor(d.x+0.5),d.y); }
  // Sample a volume in Earth-fixed coordinates. Projecting the noise on
  // a plane would stretch every cloud as the orbit crosses its edge.
  float noise3(vec3 p) { return texture(noiseMap,p).r-.5; }
  vec3 volume(vec3 n) { return n*4.; }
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
    float phase=clamp(dot(d,sun),-1.0,1.0);
    float forward=pow(max(0.0,phase),12.0);
    // Air along a grazing ray is much denser than overhead. Separate the
    // molecular column from the compact aerosol layer and thin night glow.
    float h=max(altitude,0.0);
    float densityAir=exp(-h/8.4);
    float aerosol=exp(-h/3.2);
    float daylight=smoothstep(-0.115,0.135,solar+0.00115*h);
    float dusk=exp(-pow(abs(solar+0.018)*13.0,2.0));
    vec3 extinction=1.0-exp(-vec3(3.1,6.6,14.4)*densityAir);
    vec3 blue=mix(vec3(.17,.48,.94),vec3(.006,.098,.53),smoothstep(0.0,22.0,h));
    vec3 horizon=blue*extinction*daylight*(.74+.26*phase*phase);
    horizon+=vec3(.35,.48,.56)*aerosol*daylight*(.62+1.6*forward);
    horizon+=vec3(1.,.32,.065)*dusk*(.52+1.8*forward)*exp(-h/9.0);
    float veil=noise3(volume(skyPoint)*.063);
    float airglow=exp(-pow(abs(h-87.-6.*veil)/10.,2.))*(.64+.57*veil);
    horizon+=vec3(.012,.061,.041)*(1.0-daylight)*airglow;
    horizon+=vec3(.009,.015,.022)*(1.-daylight)*exp(-h/54.);
    horizon+=vec3(.006,.019,.058)*(1.-daylight)*exp(-h/17.);
    // The sky was drawn first. Let starlight through the thinning outer limb.
    float opacity=altitude<1.0 ? 1.0 : 1.0-exp(-6.8*densityAir);
    vec3 col=horizon;
    if(altitude<1.0) {
      vec2 uv=coords(ground);
      vec2 dx=wrapDelta(dFdx(uv)),dy=wrapDelta(dFdy(uv));
      vec3 land=textureGrad(dayMap,uv,dx,dy).rgb;
      vec3 terrain=textureGrad(terrainMap,uv,dx,dy).rgb;
      vec2 stepUV=vec2(1.,2.)/resolution;
      vec2 slopes=vec2(textureGrad(terrainMap,uv+vec2(stepUV.x,0.),dx,dy).r-terrain.r,
                       textureGrad(terrainMap,uv+vec2(0.,stepUV.y),dx,dy).r-terrain.r);
      slopes*=resolution/1250.;
      vec2 local=regionalUV(uv);
      float region=regionWeight(local);
      if(region>0.) {
        vec2 lx=dx*scaleUV, ly=dy*scaleUV;
        vec3 packedData=textureGrad(regionalTerrain,local,lx,ly).rgb;
        land=mix(land,textureGrad(regionalDay,local,lx,ly).rgb,region);
        terrain=mix(terrain,packedData,region);
        vec2 pixel=vec2(1./regionalWidth,0.);
        vec2 gradient=vec2(textureGrad(regionalTerrain,local+pixel,lx,ly).r-packedData.r,
                           textureGrad(regionalTerrain,local+pixel.yx,lx,ly).r-packedData.r);
        slopes=mix(slopes,gradient*regionalWidth/340.,region);
      }
      // Shallow continental shelves also have low elevation. Use the blue
      // reflectance of the water to avoid colouring submerged banks as land.
      float water=smoothstep(.001,.006,land.b-land.r)*(1.-smoothstep(.004,.012,land.r));
      float sea=max(water,1.-smoothstep(.33,.56,terrain.g));
      float shallows=region*smoothstep(.09,.24,terrain.g)*sea;
      vec3 east=normalize(vec3(ground.z,0.,-ground.x)+vec3(.000001,0.,0.));
      vec3 north=cross(ground,east);
      vec3 relief=normalize(ground-(east*slopes.x+north*slopes.y)*(1.-sea));
      // Domain-warped, mip-filtered noise in a local patch of the sphere.
      // Shared texture coordinates keep the detail fixed to the geography.
      vec3 cloudN=hit(closest,d,b2,5.5);
      vec2 cuv=coords(cloudN);
      vec2 cx=wrapDelta(dFdx(cuv)),cy=wrapDelta(dFdy(cuv));
      float coverage=cloudField(cuv,cx,cy);
      vec3 p=volume(cloudN);
      mat3 rotateOctave=mat3(0.,.8,.6,-1.,0.,0.,0.,-.6,.8);
      vec3 w=vec3(noise3(p*0.46),noise3(p*0.53+0.47),noise3(p*.51-.23));
      vec3 q=p*2.7+w*0.052;
      float billow=0.61*noise3(q)+0.48*noise3(rotateOctave*q*2.54)
                  +0.34*noise3(q*6.43)+0.22*noise3(rotateOctave*q*15.3);
      #ifdef FINE_CLOUDS
        billow+=0.14*noise3(q*28.31)+0.08*noise3(q*56.1);
      #endif
      // Broken low clouds also form over gaps in the coarse weather map.
      // Keep oceans and land under the same weather, with translucent edges.
      float weather=noise3(p*.175+vec3(.31,.22,.07));
      float vapor=clamp(.065+.78*coverage+.19*weather,0.,1.);
      float density=vapor+billow*1.35*sqrt(max(.06,vapor*(1.-vapor)));
      float clouds=.95*smoothstep(.145,.83,density);
      // The lower deck is displaced towards the ground, giving cloud
      // banks a shaded underside at oblique angles without a ray march.
      float lowDeck=cloudField(coords(hit(closest,d,b2,2.1)),cx,cy);
      float lowCloud=.65*smoothstep(.19,.8,lowDeck+billow*.19);
      vec3 highN=hit(closest,d,b2,11.);
      float cirrus=cloudField(coords(highN),cx,cy);
      vec3 streaks=rotateOctave*volume(highN)*vec3(.59,3.83,1.4)+w*.1;
      float wisps=noise3(streaks)+.48*noise3(streaks*2.7);
      clouds=mix(clouds,1.,.195*smoothstep(.14,.79,cirrus+.49*wisps));
      // Project the shadow from the ground towards the Sun at cloud height.
      float path=5.5/(kmRadius*max(0.085,light));
      vec3 shadowN=normalize(ground+sun*path);
      float shade=cloudField(coords(shadowN),dx,dy);
      vec3 shadowQ=volume(shadowN)*2.7+w*0.052;
      float shadowDetail=0.61*noise3(shadowQ)+0.48*noise3(rotateOctave*shadowQ*2.54);
      shade=clamp(.065+.78*shade+.19*weather,0.,1.);
      shade+=shadowDetail*1.35*sqrt(max(.06,shade*(1.-shade)));
      float sunlit=smoothstep(-0.045,0.13,light);
      vec3 midday=mix(vec3(1.0,0.43,0.18),vec3(1.0,0.98,0.96),smoothstep(0.0,0.25,light));
      // The diffuse sea stays deep blue with lighter shelf water. Preserve
      // the original biome colours, then modulate the fine terrain contrast.
      vec3 ocean=vec3(.002,.011,.029)+land*vec3(.26,.58,.64);
      ocean+=vec3(.0005,.013,.012)*shallows;
      vec3 rock=volume(ground)*3.94;
      float detail=.48*noise3(rock)+.34*noise3(rock*3.1)+.18*noise3(rock*8.6);
      float slopeLight=clamp(dot(relief,sun)-light,-.32,.32);
      float hills=smoothstep(.005,.15,terrain.r);
      vec3 soil=pow(land,vec3(.85,.82,.86))*vec3(1.25,1.29,1.03);
      soil*=1.+detail*(.33+.65*hills);
      float incidence=max(light+1.32*slopeLight,0.);
      vec3 base=mix(soil,ocean,sea);
      vec3 surface=base*(vec3(.16,.19,.24)*sunlit+1.63*midday*incidence);
      vec3 halfV=normalize(sun-d);
      float alignment=clamp(dot(ground,halfV),0.0,1.0);
      float fresnel=0.026+0.974*pow(1.0-grazing,5.0);
      float glitter=pow(alignment,190.0)+0.13*pow(alignment,28.0);
      surface+=sea*midday*glitter*fresnel*3.1*sunlit;
      surface*=1.0-.71*smoothstep(.14,.74,shade);
      float localSun=max(0.0,dot(cloudN,sun));
      // Shade the lee side of each billow using its density towards the Sun.
      vec3 upSun=q+volume(sun-cloudN*dot(cloudN,sun))*(2.7*4.0/kmRadius);
      float slope=noise3(q)-noise3(upSun);
      #ifdef FINE_CLOUDS
        vec3 litN=normalize(cloudN+sun*(3.8/kmRadius));
        float bank=cloudField(coords(litN),cx,cy);
        slope+=.91*(coverage-bank);
      #endif
      float edge=clamp(.60+.25*coverage+.58*billow+.74*slope,.065,1.26);
      vec3 tops=vec3(.077,.127,.212)*sunlit+midday*sqrt(localSun)*1.44*edge;
      tops+=dusk*vec3(0.32,0.085,0.024)*smoothstep(-0.06,0.02,light);
      // Lift the dark-adapted exposure just enough to see the oceans and
      // distinguish the tops of the clouds from their shadowed sides.
      vec3 night=vec3(.003,.009,.023)+soil*vec3(.018,.04,.063)*(1.-sea);
      float bankLight=max(.68*lowCloud,clouds)*clamp(.84+.74*billow+.48*slope,.22,1.3);
      night+=vec3(.022,.036,.056)*bankLight;
      night+=vec3(.002,.009,.021)*(1.-grazing);
      if(light<.07) {
        // Black Marble supplies the settlement pattern. Different mip levels
        // spread a warm, dim glow under the cloud banks without flattening
        // isolated points of light into a single yellow sheet.
        vec3 cities=textureGrad(nightMap,uv,dx,dy).rgb;
        // Suppress the low radiance floor in the sea and unlit regions.
        float brightness=max(0.,dot(cities,vec3(.6,.32,.08))-.0045);
        brightness*=smoothstep(0.,.009,brightness);
        vec2 footprint=max(abs(dx)+abs(dy),stepUV);
        float skyglow=textureGrad(nightMap,uv,footprint*vec2(4.,0.),footprint*vec2(0.,4.)).r;
        // Preserve the measured city footprints, with sub-texel structure
        // close up. Fade it out at distance to prevent shimmering in Orbit.
        float pixels=max(length(dx*vec2(1.,.5)),length(dy*vec2(1.,.5)));
        float fine=1.-smoothstep(.000025,.00018,pixels);
        float blocks=noise3(volume(ground)*18.);
        float streets=mix(1.,.35+3.9*smoothstep(.04,.31,blocks),fine);
        float hot=smoothstep(.22,.96,brightness);
        vec3 sodium=mix(vec3(1.,.43,.11),vec3(1.,.82,.57),hot);
        float clear=1.-.91*max(clouds,lowCloud);
        night+=sodium*(brightness*streets*3.35*clear);
        night+=vec3(.68,.24,.055)*max(0.,skyglow-.004)*(.36+.56*clouds);
      }
      vec3 under=mix(surface,tops*vec3(.47,.52,.65),lowCloud);
      vec3 terrainColor=mix(under,tops,clouds)+night*(1.0-smoothstep(-.14,.065,light));
      // Curvature limits the slant column even for a tangent ray.
      float column=inversesqrt(grazing*grazing+0.0012);
      vec3 transmission=exp(-vec3(.062,.098,.156)*column);
      float airLight=smoothstep(-.095,.27,solar);
      vec3 scatter=mix(vec3(.24,.42,.70),vec3(.105,.212,.375),smoothstep(.03,.61,grazing))
                   *(1.-transmission)*airLight*(.86+.14*phase*phase);
      scatter+=vec3(.85,.31,.075)*dusk*(1.-exp(-.066*column));
      scatter+=vec3(.25,.21,.17)*forward*airLight*(1.-exp(-.037*column));
      // Twilight lasts longer at cloud height, with a warm fringe beneath
      // the cool upper atmosphere on the day/night boundary.
      scatter+=vec3(.092,.025,.004)*dusk*(.25+.75*clouds);
      col=terrainColor*transmission+scatter;
      col=mix(col,horizon,1.-smoothstep(0.,.115,grazing));
    }
    gl_FragColor=vec4(col,opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Small repeatable random field. Mipmaps filter out subpixel cloud cells at
// the horizon and avoid the cost of a long procedural noise loop per pixel.
function cloudNoise() {
  const size = 64;
  const data = new Uint8Array(size ** 3);
  let seed = 127;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const map = new THREE.Data3DTexture(data, size, size, size);
  map.format = THREE.RedFormat;
  map.wrapS = map.wrapT = map.wrapR = THREE.RepeatWrapping;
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
    // Preserve opaque depth ordering for satellites, but blend the light
    // scattered above the surface over the already rendered Sun and stars.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    defines: fine ? { FINE_CLOUDS: 1 } : {},
    uniforms: {
      dayMap: { value: day },
      nightMap: { value: night },
      terrainMap: { value: terrain },
      noiseMap: { value: noise },
      regionalDay: { value: null },
      regionalTerrain: { value: null },
      regionalMix: { value: 0 },
      regionalWidth: { value: 1024 },
      resolution: { value: day.userData.res },
      sunDir: { value: sun.clone().normalize() },
      kmRadius: { value: radiusKm },
      earthRadius: { value: 1 },
    },
  });
  material.addEventListener("dispose", () => noise.dispose());
  return material;
}

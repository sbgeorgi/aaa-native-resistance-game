import * as T from "three";
import { WORLD_SIZE } from "./data";
import { clamp, lerp } from "./terrain";

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform sampler2D uSky;
  uniform sampler2D uClouds;
  uniform vec3 uSunDir;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform float uTime;
  uniform float uNight;
  varying vec3 vDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  void main() {
    vec3 d = normalize(vDir);
    float up = clamp(d.y, -0.1, 1.0);
    float h = smoothstep(-0.04, 0.42, up);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.72));

    // Blend painted cloud & sky texture for painterly photorealism
    float ang = atan(d.x, -d.z) / 6.2831853 + 0.5;
    float elev = clamp(asin(max(d.y, 0.001)) * 1.18, 0.002, 0.995);
    vec3 skyTex = texture2D(uSky, vec2(ang + uTime * 0.0012, elev)).rgb;
    vec3 cloudTex = texture2D(uClouds, vec2(ang * 1.6 - uTime * 0.0022, elev * 0.85)).rgb;
    float cloudMask = smoothstep(0.02, 0.28, d.y) * (1.0 - smoothstep(0.68, 0.96, d.y));
    col = mix(col, mix(col, skyTex, 0.42), (1.0 - uNight * 0.75) * smoothstep(-0.02, 0.16, d.y));

    // Soft sunlit volumetric-looking cloud highlights
    float cLum = dot(cloudTex, vec3(0.33, 0.34, 0.33));
    float cAlpha = smoothstep(0.46, 0.82, cLum) * cloudMask * 0.55;
    float sunDot = max(0.0, dot(d, normalize(uSunDir)));
    vec3 cLit = mix(uHorizon * 0.92 + vec3(0.08), uSunColor * 1.15, 0.35 + pow(sunDot, 3.0) * 0.65);
    cLit = mix(cLit, vec3(0.10, 0.14, 0.24), uNight * 0.82);
    col = mix(col, cLit, cAlpha);

    // Mie scattering golden glow & crisp solar disc
    col += uSunColor * pow(sunDot, 6.0) * 0.22 * (1.0 - uNight * 0.85);
    col += uSunColor * pow(sunDot, 42.0) * 0.58 * (1.0 - uNight * 0.9);
    col += vec3(1.0, 0.96, 0.86) * smoothstep(0.9991, 0.99965, sunDot) * 2.2 * (1.0 - uNight);

    // Moon & twinkling stars at night
    if (uNight > 0.02 && d.y > 0.02) {
      vec3 moonDir = normalize(-uSunDir + vec3(0.0, 0.18, 0.0));
      float mDot = max(0.0, dot(d, moonDir));
      col += vec3(0.68, 0.82, 1.0) * pow(mDot, 120.0) * 0.45 * uNight;
      col += vec3(0.92, 0.96, 1.0) * smoothstep(0.9993, 0.9997, mDot) * 1.4 * uNight;

      vec2 sUv = floor(vec2(ang * 420.0, elev * 210.0));
      float st = hash(sUv);
      if (st > 0.992) {
        float tw = 0.55 + 0.45 * sin(uTime * 3.2 + st * 400.0);
        col += vec3(0.85, 0.92, 1.0) * tw * uNight * smoothstep(0.05, 0.3, d.y) * 1.2;
      }
    }

    // Warm horizon haze
    col = mix(uHorizon, col, smoothstep(-0.08, 0.06, d.y));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying float vWave;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // Multi-directional Gerstner-inspired swell
    float w1 = sin(wp.x * 0.055 + wp.z * 0.032 + uTime * 1.15) * 0.24;
    float w2 = cos(wp.z * 0.082 - wp.x * 0.041 + uTime * 0.92) * 0.16;
    float w3 = sin((wp.x - wp.z) * 0.13 + uTime * 1.65) * 0.07;
    float dist = length(wp.xz - cameraPosition.xz);
    float fade = 1.0 - smoothstep(180.0, 720.0, dist);
    float wy = (w1 + w2 + w3) * fade;
    wp.y += wy;
    vWave = wy;
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  uniform sampler2D uSwell;
  uniform sampler2D uSea;
  uniform sampler2D uDepth;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyReflect;
  uniform vec3 uFogColor;
  uniform float uTime;
  uniform float uNight;
  uniform float uWorldSize;
  uniform vec4 uKeels[8]; // x, z, yaw, speed
  uniform float uKeelScale[8];
  varying vec3 vWorld;
  varying float vWave;

  void main() {
    vec2 p = vWorld.xz;
    vec3 eyeVec = cameraPosition - vWorld;
    float dist = length(eyeVec);
    vec3 view = eyeVec / max(dist, 0.0001);

    // 3-octave scrolling wave normals combining Araya swell + Tideborn sea
    float t = uTime;
    vec3 nA = texture2D(uSwell, p * 0.068 + vec2(-0.019, 0.023) * t).rgb;
    vec3 nB = texture2D(uSea, p.yx * 0.032 + vec2(0.014, -0.016) * t).rgb;
    vec3 nC = texture2D(uSwell, p * 0.011 + vec2(0.004, 0.006) * t).rgb;
    vec2 slope = (nA.rg * 0.52 + nB.gr * 0.68 + nC.rg * 0.80 - 1.0) * 0.42;
    vec3 N = normalize(vec3(slope.x, 1.0, slope.y));

    // Bathymetry depth lookup (0..1 mapped from height -14..+4)
    vec2 dUv = (p + slope * 1.6) / uWorldSize + 0.5;
    float raw = texture2D(uDepth, clamp(dUv, 0.001, 0.999)).r;
    float terrainH = raw * 18.0 - 14.0;
    float depth = max(0.0, vWorld.y - terrainH);

    // Rich Caribbean depth absorption: luminous sand-aqua -> turquoise -> emerald -> deep indigo
    float wobble = nA.b + nB.b - 1.0;
    vec3 cShallow = vec3(0.46, 0.86, 0.72);
    vec3 cLagoon  = vec3(0.02, 0.58, 0.56);
    vec3 cReef    = vec3(0.008, 0.25, 0.34);
    vec3 cAbyss   = vec3(0.004, 0.072, 0.145);

    vec3 col = mix(cShallow, cLagoon, smoothstep(0.0, 1.9, depth + wobble * 0.45));
    col = mix(col, cReef, smoothstep(1.4, 5.8, depth + nC.b * 0.9));
    col = mix(col, cAbyss, smoothstep(4.5, 11.5, depth));

    // Animated underwater caustics in sunlit shallows
    float caust1 = abs(sin(p.x * 0.95 + nA.r * 5.0 + t * 1.8));
    float caust2 = abs(cos(p.y * 0.91 - nB.g * 5.0 + t * 1.4));
    float caustics = pow(1.0 - min(caust1, caust2), 5.0) * (1.0 - smoothstep(0.2, 4.8, depth));
    col += vec3(0.32, 0.88, 0.78) * caustics * 0.28 * (1.0 - uNight * 0.85);

    // Subsurface turquoise glow on backlit wave crests
    vec3 sunDir = normalize(uSunDir);
    float sss = pow(max(0.0, dot(view, -sunDir)), 3.0) * clamp(vWave + 0.25, 0.0, 1.0);
    col += vec3(0.04, 0.42, 0.38) * sss * 0.55 * (1.0 - uNight * 0.8);

    // Night darkening
    col *= mix(1.0, 0.22, uNight);

    // Fresnel sky reflection
    float fresnel = pow(1.0 - max(0.0, dot(N, view)), 4.2);
    col = mix(col, uSkyReflect, 0.09 + 0.62 * fresnel);

    // Dual-lobe crisp golden sun sparkle (or silver moon sparkle)
    vec3 R = reflect(-view, N);
    float sDot = max(0.0, dot(R, sunDir));
    float spec = pow(sDot, 28.0) * 0.22 + pow(sDot, 240.0) * 1.35 + pow(sDot, 880.0) * 3.8;
    col += uSunColor * spec * (1.0 - uNight * 0.85);

    if (uNight > 0.1) {
      vec3 moonDir = normalize(-sunDir + vec3(0.0, 0.18, 0.0));
      float mDot = max(0.0, dot(R, moonDir));
      col += vec3(0.68, 0.82, 1.0) * (pow(mDot, 80.0) * 0.45 + pow(mDot, 520.0) * 1.6) * uNight;
    }

    // Layered animated shoreline surf foam
    float surf = depth + wobble * 0.26 + nC.b * 0.2;
    float waveBand = sin(surf * 7.2 + t * 2.15 + sin(p.x * 0.42 + p.y * 0.37) * 0.8);
    float foam = (1.0 - smoothstep(-0.04, 0.42, surf + waveBand * 0.08)) * 0.92;
    foam += (1.0 - smoothstep(0.0, 2.2, surf)) * smoothstep(0.55, 1.05, waveBand + wobble * 1.8) * 0.58;
    // Open-water whitecaps on high swells
    foam += smoothstep(0.28, 0.46, vWave + wobble * 0.18) * 0.22;

    // Vessel hull shadows & aerated V-wakes
    for (int i = 0; i < 8; i++) {
      vec4 b = uKeels[i];
      if (uKeelScale[i] <= 0.01) continue;
      vec2 rel = p - b.xy;
      if (dot(rel, rel) > 3600.0) continue;
      float sc = uKeelScale[i];
      float cs = cos(b.z), sn = sin(b.z);
      vec2 loc = vec2(dot(rel, vec2(cs, sn)), dot(rel, vec2(-sn, cs))) / sc;
      float hull = length(loc / vec2(3.4, 10.5));
      col *= mix(0.48, 1.0, smoothstep(0.55, 1.65, hull + wobble * 0.3));
      float churn = 1.0 - smoothstep(0.04, 0.38, abs(hull - 0.92 + wobble * 0.2));
      float spd = clamp(b.w * 0.09, 0.0, 1.0);
      float spread = abs(loc.x) - max(0.0, loc.y + 6.5) * 0.28 - 1.5;
      float wake = (1.0 - smoothstep(0.06, 1.5 + max(0.0, loc.y) * 0.05, abs(spread + wobble * 2.6)));
      float tail = smoothstep(-7.0, 2.0, loc.y) * (1.0 - smoothstep(6.0, 34.0, loc.y));
      foam += (churn * (0.28 + 0.65 * spd) + wake * spd * tail * 0.9) * clamp(nA.b + 0.25, 0.0, 1.0);
    }

    vec3 foamCol = mix(vec3(0.94, 0.98, 0.97), vec3(0.28, 0.36, 0.48), uNight * 0.72);
    col = mix(col, foamCol, clamp(foam, 0.0, 1.0));

    // Exponential atmospheric sea haze blending smoothly into sky horizon
    float fogF = 1.0 - exp(-dist * dist * 0.00000165);
    col = mix(col, uFogColor, clamp(fogF * 0.88, 0.0, 0.92));

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface AtmosphereSystem {
  sky: T.Mesh;
  ocean: T.Mesh;
  sunLight: T.DirectionalLight;
  hemiLight: T.HemisphereLight;
  rimLight: T.DirectionalLight;
  fog: T.FogExp2;
  keels: T.Vector4[];
  keelScales: number[];
  update: (time: number, timeOfDay: number, focusX: number, focusZ: number) => void;
  getSunDir: () => T.Vector3;
  isNight: () => number;
}

export function createAtmosphere(
  scene: T.Scene,
  renderer: T.WebGLRenderer,
  textures: { sky: T.Texture; clouds: T.Texture; swell: T.Texture; sea: T.Texture },
  depthTex: T.DataTexture
): AtmosphereSystem {
  const keels = Array.from({ length: 8 }, () => new T.Vector4(99999, 99999, 0, 0));
  const keelScales = Array.from({ length: 8 }, () => 0);

  const sunDir = new T.Vector3(0.56, 0.34, -0.75).normalize();
  const zenith = new T.Color(0x134e8e);
  const horizon = new T.Color(0xf2b578);
  const sunColor = new T.Color(0xffc97d);
  const skyReflect = new T.Color(0x6da6be);
  const fogColor = new T.Color(0xd9b38c);

  const skyMat = new T.ShaderMaterial({
    uniforms: {
      uSky: { value: textures.sky },
      uClouds: { value: textures.clouds },
      uSunDir: { value: sunDir },
      uZenith: { value: zenith },
      uHorizon: { value: horizon },
      uSunColor: { value: sunColor },
      uTime: { value: 0 },
      uNight: { value: 0 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: T.BackSide,
    depthWrite: false,
  });
  const sky = new T.Mesh(new T.SphereGeometry(1800, 40, 24), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  const oceanMat = new T.ShaderMaterial({
    uniforms: {
      uSwell: { value: textures.swell },
      uSea: { value: textures.sea },
      uDepth: { value: depthTex },
      uSunDir: { value: sunDir },
      uSunColor: { value: sunColor },
      uSkyReflect: { value: skyReflect },
      uFogColor: { value: fogColor },
      uTime: { value: 0 },
      uNight: { value: 0 },
      uWorldSize: { value: WORLD_SIZE },
      uKeels: { value: keels },
      uKeelScale: { value: keelScales },
    },
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
  });
  const oceanGeo = new T.PlaneGeometry(WORLD_SIZE * 1.45, WORLD_SIZE * 1.45, 128, 128).rotateX(-Math.PI / 2);
  const ocean = new T.Mesh(oceanGeo, oceanMat);
  ocean.renderOrder = 2;
  scene.add(ocean);

  // Lights
  const sunLight = new T.DirectionalLight(0xffdfa8, 2.8);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 280;
  const d = 72;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.035;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new T.HemisphereLight(0x8fd3f4, 0x4a3b26, 0.92);
  scene.add(hemiLight);

  const rimLight = new T.DirectionalLight(0x4fd1c5, 0.45);
  rimLight.position.set(-80, 35, 100);
  scene.add(rimLight);

  const fog = new T.FogExp2(0xd9b38c, 0.00095);
  scene.fog = fog;

  // Build crisp PMREM environment for PBR metallic/wet reflections
  const pmrem = new T.PMREMGenerator(renderer);
  const envScene = new T.Scene();
  const envSky = new T.Mesh(
    new T.SphereGeometry(20, 16, 12),
    new T.MeshBasicMaterial({ map: textures.sky, side: T.BackSide })
  );
  envScene.add(envSky);
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  // Palette keyframes for 24h cycle
  const cDawnZ = new T.Color(0x284e88);
  const cDawnH = new T.Color(0xf7a97e);
  const cNoonZ = new T.Color(0x0b58a8);
  const cNoonH = new T.Color(0x9bd7ea);
  const cGoldZ = new T.Color(0x164a85);
  const cGoldH = new T.Color(0xf3b270);
  const cDuskZ = new T.Color(0x1b234f);
  const cDuskH = new T.Color(0xd96b52);
  const cNightZ = new T.Color(0x040918);
  const cNightH = new T.Color(0x13223b);
  const cSunDawn = new T.Color(0xffbe82);
  const cSunNoon = new T.Color(0xfff4dc);
  const cSunGold = new T.Color(0xffbe6b);
  const cSunDusk = new T.Color(0xff724c);
  const cMoon = new T.Color(0x9ec0f5);
  const cHemiDay = new T.Color(0xa6def7);
  const cHemiNight = new T.Color(0x283e66);
  const cGroundDay = new T.Color(0x5a462b);
  const cGroundNight = new T.Color(0x101820);
  const lightDirScratch = new T.Vector3();

  let nightFactor = 0;

  const update = (time: number, tod: number, focusX: number, focusZ: number) => {
    const h = ((tod % 1) + 1) % 1;
    // Sun arc: 0.25 = sunrise, 0.5 = noon, 0.75 = sunset, 0.0 = midnight
    const ang = (h - 0.25) * Math.PI * 2;
    const elev = Math.sin(ang);
    sunDir.set(Math.cos(ang) * 0.78, Math.max(-0.35, elev * 0.88), -0.62).normalize();

    if (h < 0.22) {
      zenith.copy(cNightZ);
      horizon.copy(cNightH);
      sunColor.setHex(0x6d8cc4);
      nightFactor = 1;
    } else if (h < 0.32) {
      const k = (h - 0.22) / 0.1;
      zenith.lerpColors(cNightZ, cDawnZ, k);
      horizon.lerpColors(cNightH, cDawnH, k);
      sunColor.setHex(0xffb878);
      nightFactor = 1 - k;
    } else if (h < 0.5) {
      const k = (h - 0.32) / 0.18;
      zenith.lerpColors(cDawnZ, cNoonZ, k);
      horizon.lerpColors(cDawnH, cNoonH, k);
      sunColor.lerpColors(cSunDawn, cSunNoon, k);
      nightFactor = 0;
    } else if (h < 0.74) {
      const k = (h - 0.5) / 0.24;
      zenith.lerpColors(cNoonZ, cGoldZ, k);
      horizon.lerpColors(cNoonH, cGoldH, k);
      sunColor.lerpColors(cSunNoon, cSunGold, k);
      nightFactor = 0;
    } else if (h < 0.86) {
      const k = (h - 0.74) / 0.12;
      zenith.lerpColors(cGoldZ, cDuskZ, k);
      horizon.lerpColors(cGoldH, cDuskH, k);
      sunColor.lerpColors(cSunGold, cSunDusk, k);
      nightFactor = k * 0.55;
    } else {
      const k = (h - 0.86) / 0.14;
      zenith.lerpColors(cDuskZ, cNightZ, k);
      horizon.lerpColors(cDuskH, cNightH, k);
      sunColor.setHex(0x6d8cc4);
      nightFactor = 0.55 + k * 0.45;
    }

    nightFactor = clamp(nightFactor, 0, 1);
    skyReflect.lerpColors(horizon, zenith, 0.38);
    fogColor.copy(horizon).lerp(zenith, 0.16);
    fog.color.copy(fogColor);
    fog.density = lerp(0.00088, 0.00125, nightFactor);

    skyMat.uniforms.uTime.value = time;
    skyMat.uniforms.uNight.value = nightFactor;
    oceanMat.uniforms.uTime.value = time;
    oceanMat.uniforms.uNight.value = nightFactor;

    // Anchor shadow camera smoothly around the player with texel snapping to prevent shimmer
    const snap = 2.0;
    const sx = Math.round(focusX / snap) * snap;
    const sz = Math.round(focusZ / snap) * snap;
    if (nightFactor > 0.75) {
      lightDirScratch.copy(sunDir).negate().setY(0.55).normalize();
    } else {
      lightDirScratch.copy(sunDir);
    }
    sunLight.position.set(sx + lightDirScratch.x * 115, Math.max(28, lightDirScratch.y * 115), sz + lightDirScratch.z * 115);
    sunLight.target.position.set(sx, 0, sz);
    sunLight.color.copy(nightFactor > 0.75 ? cMoon : sunColor);
    sunLight.intensity = lerp(2.85, 0.65, nightFactor);

    hemiLight.color.lerpColors(cHemiDay, cHemiNight, nightFactor);
    hemiLight.groundColor.lerpColors(cGroundDay, cGroundNight, nightFactor);
    hemiLight.intensity = lerp(0.95, 0.42, nightFactor);
    rimLight.intensity = lerp(0.48, 0.28, nightFactor);
  };

  return {
    sky,
    ocean,
    sunLight,
    hemiLight,
    rimLight,
    fog,
    keels,
    keelScales,
    update,
    getSunDir: () => sunDir,
    isNight: () => nightFactor,
  };
}

import * as T from "three";
import { Water } from "three/examples/jsm/objects/Water.js";
import type { GameAssets } from "./assets";
import type { WeatherMode } from "./types";
import { WORLD_SIZE, clamp, getHeight, lerp } from "./world";

function buildBathymetry(): T.DataTexture {
  const n = 512;
  const data = new Uint8Array(n * n);
  for (let iz = 0; iz < n; iz++) {
    const wz = ((iz + 0.5) / n - 0.5) * WORLD_SIZE;
    for (let ix = 0; ix < n; ix++) {
      const wx = ((ix + 0.5) / n - 0.5) * WORLD_SIZE;
      const h = getHeight(wx, wz);
      // Encode (2.5 - h) / 14 into 0..255 (0 = high land, 255 = deep abyss)
      data[iz * n + ix] = Math.round(clamp((2.5 - h) / 14, 0, 1) * 255);
    }
  }
  const tex = new T.DataTexture(data, n, n, T.RedFormat);
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 wp = vec4(cameraPosition + position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const SKY_FRAG = `
varying vec3 vDir;
uniform sampler2D uClouds;
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform float uTime;
uniform float uNight;
uniform float uStorm;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  // Rayleigh-like vertical sky gradient
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.52));

  // Mie forward scatter around sun
  float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * pow(sunAmt, 7.0) * 0.34 * (1.0 - uStorm * 0.7);
  col += uSunColor * pow(sunAmt, 96.0) * 0.85 * (1.0 - uStorm * 0.85);
  // Crisp solar disc
  float disc = smoothstep(0.9991, 0.99965, sunAmt) * (1.0 - uNight) * (1.0 - uStorm * 0.9);
  col += vec3(1.8, 1.55, 1.1) * disc;

  // Drifting tropical cumulus layer blended from high-res cloud photo
  if (d.y > -0.02) {
    vec2 uv = vec2(0.5 + atan(d.x, -d.z) / 6.283185 + uTime * 0.0022, 0.355 + asin(max(d.y, 0.0)) * 0.34);
    vec3 cloudTex = texture2D(uClouds, uv).rgb;
    float cLum = dot(cloudTex, vec3(0.3, 0.59, 0.11));
    float cMask = smoothstep(0.38 - uStorm * 0.18, 0.82, cLum) * smoothstep(-0.01, 0.12, d.y) * (1.0 - smoothstep(0.58, 0.96, d.y));
    vec3 cTint = mix(mix(uHorizon * 1.15, vec3(1.0, 0.97, 0.92), 0.55), vec3(0.28, 0.32, 0.38), uStorm);
    cTint = mix(cTint, vec3(0.12, 0.16, 0.28), uNight * 0.85);
    // Warm sunlit cloud rim
    cTint += uSunColor * pow(sunAmt, 4.0) * 0.45 * (1.0 - uNight);
    col = mix(col, cTint, cMask * (0.68 + uStorm * 0.25));
  }

  // Twinkling stars at night
  if (uNight > 0.15 && d.y > 0.06) {
    vec2 suv = floor(vec2(atan(d.x, d.z) * 180.0, asin(d.y) * 180.0));
    float s = hash(suv);
    if (s > 0.9965) {
      float tw = 0.55 + 0.45 * sin(uTime * 3.1 + s * 900.0);
      col += vec3(0.95, 0.97, 1.0) * tw * uNight * smoothstep(0.06, 0.28, d.y) * (1.0 - uStorm);
    }
  }

  // Soft horizon atmospheric haze band
  col = mix(uHorizon, col, smoothstep(-0.06, 0.05, d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SEA_VERT = `
uniform mat4 textureMatrix;
uniform float time;
uniform float uWaveAmp;
uniform sampler2D shallows;
uniform float uWorldSize;
varying vec4 mirrorCoord;
varying vec3 vSea;
varying float vCrest;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vec2 buv = p.xz / uWorldSize + 0.5;
  float depth = clamp(texture2D(shallows, buv).r * 14.0 - 2.5, 0.0, 12.0);
  float deepFactor = smoothstep(0.2, 6.0, depth);
  float w1 = sin(p.x * 0.14 + p.z * 0.09 + time * 1.35);
  float w2 = cos(p.z * 0.21 - p.x * 0.11 + time * 1.05);
  float w3 = sin((p.x - p.z) * 0.36 + time * 1.9);
  float disp = (w1 * 0.38 + w2 * 0.26 + w3 * 0.11) * uWaveAmp * (0.18 + 0.82 * deepFactor);
  p.y += disp;
  vCrest = clamp(disp / max(0.2, uWaveAmp), -1.0, 1.0);
  vSea = p.xyz;
  mirrorCoord = textureMatrix * p;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const SEA_FRAG = `
uniform float time;
uniform float useMirror;
uniform float uWorldSize;
uniform float uNight;
uniform float uStorm;
uniform sampler2D mirrorSampler, normalSampler, shallows, skyMap;
uniform vec3 sunDirection;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform vec4 uWake; // x, z, cosYaw, sinYaw
uniform vec2 uWakeTrail; // width, intensity
varying vec4 mirrorCoord;
varying vec3 vSea;
varying float vCrest;

void main() {
  vec2 p = vSea.xz;
  float t = time * 0.022;
  vec3 fine = texture2D(normalSampler, p / 9.0 + vec2(-t, 1.25 * t)).rgb;
  vec3 med  = texture2D(normalSampler, p / 24.0 - vec2(t * 1.3, t * 0.9)).rgb;
  vec3 broad = texture2D(normalSampler, p / 78.0 + vec2(0.32 * t, t * 0.22)).rgb;

  vec2 buv = p / uWorldSize + 0.5;
  float inBounds = step(0.0, buv.x) * step(buv.x, 1.0) * step(0.0, buv.y) * step(buv.y, 1.0);
  float rawDepth = mix(11.0, texture2D(shallows, clamp(buv, 0.002, 0.998)).r * 14.0 - 2.5, inBounds);
  float foamLine = rawDepth + vSea.y;
  float depth = max(foamLine + 0.35 * (broad.b - 0.5), 0.0);

  vec2 slope = (fine.rg * 0.48 + med.rg * 0.68 + broad.rg * 0.85 - 1.005) * (0.36 + uStorm * 0.22);
  vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
  vec3 eye = normalize(cameraPosition - vSea);
  float dist = distance(vSea, cameraPosition);
  float ndv = max(0.0, dot(n, eye));
  float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 4.2);

  // Beer-Lambert Caribbean turquoise -> emerald reef -> deep sapphire abyss
  vec3 shallowCol = vec3(0.18, 0.82, 0.72);
  vec3 midCol     = vec3(0.02, 0.44, 0.48);
  vec3 deepCol    = vec3(0.008, 0.11, 0.21);
  vec3 waterCol = mix(shallowCol, midCol, smoothstep(0.0, 2.2, depth));
  waterCol = mix(waterCol, deepCol, smoothstep(1.8, 9.5, depth));

  // Animated underwater caustics in shallow lagoons
  float caust = pow(max(0.0, sin(p.x * 1.6 + time * 2.2 + fine.r * 5.0) * cos(p.y * 1.5 - time * 1.8 + med.g * 5.0)), 3.0);
  waterCol += vec3(0.28, 0.65, 0.55) * caust * (1.0 - smoothstep(0.2, 3.2, depth)) * (1.0 - uNight * 0.8);

  // Subsurface scattering glow through backlit wave crests
  float backLit = pow(max(0.0, dot(-eye, normalize(sunDirection + vec3(0.0, 0.25, 0.0)))), 3.0);
  waterCol += vec3(0.06, 0.55, 0.48) * max(0.0, vCrest) * (0.35 + backLit * 1.2) * (1.0 - uNight * 0.7);

  // Modulate for night/storm
  waterCol *= mix(1.0, 0.22, uNight);
  waterCol = mix(waterCol, vec3(0.05, 0.12, 0.16), uStorm * 0.5);

  vec3 r = reflect(-eye, n);
  vec3 refl;
  if (useMirror > 0.5) {
    refl = texture2D(mirrorSampler, mirrorCoord.xy / max(0.001, mirrorCoord.w) + slope * (0.16 + 1.4 / max(5.0, dist))).rgb;
  } else {
    vec2 suv = vec2(0.5 + atan(r.x, -r.z) / 6.283185, 0.36 + asin(max(r.y, 0.0)) * 0.32);
    refl = mix(uFogColor, texture2D(skyMap, suv).rgb, 0.55) * mix(1.0, 0.25, uNight);
  }

  vec3 col = mix(waterCol, refl, clamp(0.12 + 0.66 * fresnel, 0.0, 0.86));

  // Crisp golden sun specular sparkle
  float sunDot = max(0.0, dot(r, normalize(sunDirection)));
  col += uSunColor * (0.14 * pow(sunDot, 12.0) + 0.45 * pow(sunDot, 90.0) + 3.2 * pow(sunDot, 720.0)) * (1.0 - uStorm * 0.75);

  // Shoreline surf & rolling whitecap foam
  float edge = foamLine + (fine.b + med.b - 1.0) * 0.42 + 0.1 * sin(p.x * 1.1 + time * 1.5);
  float foam = 1.0 - smoothstep(0.02, 0.45, edge);
  float surf = smoothstep(0.68, 0.96, cos(4.6 * edge + 1.65 * time + broad.b * 2.1));
  foam += surf * (1.0 - smoothstep(0.25, 1.9, edge)) * 0.72;
  foam += smoothstep(0.62, 0.98, vCrest + fine.b * 0.35) * (0.15 + uStorm * 0.45);

  // Active boat V-wake
  if (uWakeTrail.y > 0.01) {
    vec2 rel = p - uWake.xy;
    vec2 loc = vec2(dot(rel, uWake.zw), dot(rel, vec2(-uWake.w, uWake.z)));
    float along = loc.y / max(0.4, uWakeTrail.x);
    float wk = 1.0 - smoothstep(0.12, 0.95, abs(abs(loc.x) / max(0.4, uWakeTrail.x) - 1.05 - 0.24 * along + fine.b * 0.25));
    foam += wk * smoothstep(-2.0, 0.4, along) * (1.0 - smoothstep(0.0, 14.0, along)) * uWakeTrail.y;
  }

  vec3 foamCol = mix(vec3(0.94, 0.99, 0.96), vec3(0.32, 0.4, 0.48), uNight * 0.75);
  col = mix(col, foamCol, clamp(foam * (fine.b * 0.8 + 0.45), 0.0, 0.95));

  // Atmospheric distance fog
  col = mix(col, uFogColor, smoothstep(140.0, 920.0, dist));
  float alpha = clamp(0.48 + 0.52 * smoothstep(0.02, 0.75, depth) + foam * 0.6, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SkySeaSystem {
  readonly sky: T.Mesh<T.SphereGeometry, T.ShaderMaterial>;
  readonly water: Water;
  readonly sunLight: T.DirectionalLight;
  readonly hemiLight: T.HemisphereLight;
  readonly fog: T.FogExp2;
  readonly sunDir = new T.Vector3(-0.62, 0.44, -0.65).normalize();
  private readonly bed: T.DataTexture;
  private readonly origReflect: Water["onBeforeRender"];
  private readonly wakeVec = new T.Vector4();
  private readonly wakeTrail = new T.Vector2();
  private readonly cZenith = new T.Color();
  private readonly cHorizon = new T.Color();
  private readonly cSun = new T.Color();
  private readonly cGoldenZ = new T.Color(0x284e82);
  private readonly cNightZ = new T.Color(0x060b1c);
  private readonly cStormZ = new T.Color(0x29323d);
  private readonly cGoldenH = new T.Color(0xf6bd78);
  private readonly cNightH = new T.Color(0x101a33);
  private readonly cStormH = new T.Color(0x52606d);
  private readonly cGoldenS = new T.Color(0xffb454);
  private readonly cNightS = new T.Color(0x7aa2f7);
  private readonly cStormS = new T.Color(0x9aa5b1);
  private readonly cSpiritZ = new T.Color(0x083344);
  private readonly cSpiritH = new T.Color(0x14b8a6);
  private readonly cWhite = new T.Color(0xffffff);
  private readonly scratchDir = new T.Vector3();

  constructor(scene: T.Scene, assets: GameAssets, lightweight: boolean) {
    this.bed = buildBathymetry();

    // Sky dome
    this.sky = new T.Mesh(
      new T.SphereGeometry(1200, 32, 20),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        uniforms: {
          uClouds: { value: assets.textures.clouds },
          uSunDir: { value: this.sunDir },
          uZenith: { value: new T.Color(0x1f6fb2) },
          uHorizon: { value: new T.Color(0xf4c58d) },
          uSunColor: { value: new T.Color(0xffcf87) },
          uTime: { value: 0 },
          uNight: { value: 0 },
          uStorm: { value: 0 },
        },
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
      })
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    scene.add(this.sky);

    // Fog
    this.fog = new T.FogExp2(0xe6be8a, 0.00095);
    scene.fog = this.fog;

    // Hemisphere + directional key sun with crisp soft shadows
    this.hemiLight = new T.HemisphereLight(0x9bd6ff, 0x6b4e2e, 0.95);
    scene.add(this.hemiLight);

    this.sunLight = new T.DirectionalLight(0xffe0b0, 2.75);
    this.sunLight.castShadow = !lightweight;
    this.sunLight.shadow.mapSize.set(lightweight ? 1024 : 2048, lightweight ? 1024 : 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    const d = 78;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Ocean plane spanning entire archipelago + horizon
    const segs = lightweight ? 48 : 140;
    const geo = new T.PlaneGeometry(2400, 2400, segs, segs);
    this.water = new Water(geo, {
      textureWidth: 512,
      textureHeight: 384,
      waterNormals: assets.textures.swell,
      sunDirection: this.sunDir.clone(),
    });
    const mat = this.water.material;
    mat.uniforms.shallows = { value: this.bed };
    mat.uniforms.skyMap = { value: assets.textures.clouds };
    mat.uniforms.useMirror = { value: lightweight ? 0 : 1 };
    mat.uniforms.uWorldSize = { value: WORLD_SIZE };
    mat.uniforms.uWaveAmp = { value: 0.42 };
    mat.uniforms.uNight = { value: 0 };
    mat.uniforms.uStorm = { value: 0 };
    mat.uniforms.uSunColor = { value: new T.Color(0xffc97a) };
    mat.uniforms.uFogColor = { value: new T.Color(0xe6be8a) };
    mat.uniforms.uWake = { value: this.wakeVec };
    mat.uniforms.uWakeTrail = { value: this.wakeTrail };
    mat.transparent = true;
    mat.lights = false;
    mat.vertexShader = SEA_VERT;
    mat.fragmentShader = SEA_FRAG;
    this.water.rotation.x = -Math.PI / 2;
    this.water.renderOrder = -5;
    this.origReflect = this.water.onBeforeRender;
    if (lightweight) this.water.onBeforeRender = () => {};
    scene.add(this.water);
  }

  setReflection(enabled: boolean) {
    this.water.onBeforeRender = enabled ? this.origReflect : () => {};
    this.water.material.uniforms.useMirror.value = enabled ? 1 : 0;
  }

  setShadowResolution(size: number) {
    if (size <= 0) {
      this.sunLight.castShadow = false;
      return;
    }
    this.sunLight.castShadow = true;
    if (this.sunLight.shadow.mapSize.x !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  update(
    time: number,
    timeOfDay: number,
    weather: WeatherMode,
    focusX: number,
    focusZ: number,
    spiritVision: boolean,
    wake: { x: number; z: number; yaw: number; width: number; speed: number } | null
  ) {
    // Sun arc: 6 = sunrise, 12 = zenith, 18 = sunset
    const phase = ((timeOfDay - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(phase);
    const az = Math.cos(phase);
    this.sunDir.set(-az * 0.85, Math.max(-0.25, elev * 0.92), -0.45).normalize();

    const night = clamp((-elev + 0.08) / 0.35, 0, 1);
    const golden = weather === "golden" ? Math.max(0.55, 1 - Math.abs(elev - 0.28) * 2.2) : clamp(1 - Math.abs(elev - 0.22) * 3.0, 0, 1) * (1 - night);
    const storm = weather === "storm" ? 1 : weather === "mist" ? 0.35 : 0;

    // Sky palette interpolation (zero-allocation hot path)
    this.cZenith.setHex(0x1663a8).lerp(this.cGoldenZ, golden * 0.65).lerp(this.cNightZ, night).lerp(this.cStormZ, storm * 0.78);
    this.cHorizon.setHex(0x9ed4f0).lerp(this.cGoldenH, golden * 0.92).lerp(this.cNightH, night).lerp(this.cStormH, storm * 0.8);
    this.cSun.setHex(0xfff4dc).lerp(this.cGoldenS, golden * 0.9).lerp(this.cNightS, night).lerp(this.cStormS, storm * 0.7);

    if (spiritVision) {
      this.cZenith.lerp(this.cSpiritZ, 0.55);
      this.cHorizon.lerp(this.cSpiritH, 0.35);
    }

    const su = this.sky.material.uniforms;
    su.uTime.value = time;
    su.uNight.value = night;
    su.uStorm.value = storm;
    su.uZenith.value.copy(this.cZenith);
    su.uHorizon.value.copy(this.cHorizon);
    su.uSunColor.value.copy(this.cSun);

    // Fog matches horizon for seamless atmospheric perspective
    this.fog.color.copy(this.cHorizon);
    this.fog.density = weather === "mist" ? 0.0021 : weather === "storm" ? 0.0017 : lerp(0.00085, 0.00115, golden);

    // Sun light follows player so shadow texels stay razor-sharp everywhere in the 1,600m world
    const lightDir = night > 0.7 ? this.scratchDir.copy(this.sunDir).negate().setY(0.65).normalize() : this.sunDir;
    this.sunLight.position.set(focusX + lightDir.x * 115, Math.max(24, lightDir.y * 115), focusZ + lightDir.z * 115);
    this.sunLight.target.position.set(focusX, 0, focusZ);
    this.sunLight.color.copy(this.cSun);
    this.sunLight.intensity = lerp(lerp(2.9, 2.5, golden), 0.55, night) * (1 - storm * 0.58);

    this.hemiLight.color.copy(this.cZenith).lerp(this.cWhite, 0.35);
    this.hemiLight.groundColor.setHex(night > 0.5 ? 0x162032 : 0x6f5130);
    this.hemiLight.intensity = lerp(1.05, 0.42, night) * (1 - storm * 0.3);

    // Ocean uniforms
    const wu = this.water.material.uniforms;
    wu.time.value = time;
    wu.sunDirection.value.copy(this.sunDir);
    wu.uSunColor.value.copy(this.cSun);
    wu.uFogColor.value.copy(this.cHorizon);
    wu.uNight.value = night;
    wu.uStorm.value = storm;
    wu.uWaveAmp.value = weather === "storm" ? 0.95 : weather === "breeze" ? 0.58 : 0.38;

    if (wake && wake.speed > 0.4) {
      this.wakeVec.set(wake.x, wake.z, Math.cos(wake.yaw), Math.sin(wake.yaw));
      this.wakeTrail.set(wake.width, clamp(wake.speed * 0.14, 0, 1));
    } else {
      this.wakeTrail.y = 0;
    }
  }

  dispose() {
    this.bed.dispose();
    const mirror = this.water.material.uniforms.mirrorSampler?.value as T.Texture | undefined;
    mirror?.dispose();
  }
}

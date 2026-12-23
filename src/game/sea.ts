import * as T from 'three'
import { Water } from 'three/addons/objects/Water.js'
import type { Textures } from './assets'
import type { Pulse } from './simulation'
import { moving } from './look'
import { ground, rand, tau } from './world'
import { DOLPHIN_SPRAY } from './dolphin-pod'

const skyFragment = `
  uniform sampler2D uSky;
  uniform sampler2D morning;
  uniform sampler2D uCloud;
  uniform float clock;
  uniform vec4 skyLight;
  uniform vec3 tint;
  uniform float wind;
  varying vec3 dir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 d = normalize(dir);
    vec3 sun = normalize(skyLight.xyz);
    float angle = atan(d.x, -d.z);
    float u = angle / 6.283185 + 0.185 + sin(clock * 0.01) * 0.004;
    float v = 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.141593;
    float luminance = skyLight.w;
    float sunset = clamp(1.0 - skyLight.y * 1.65, 0.0, 1.0);
    float storm = clamp((wind - 1.0) * 0.42, 0.0, 1.0);
    float facing = max(0.0, dot(d, sun));

    // Base panoramic sky + physically-inspired Rayleigh zenith gradient
    vec3 skyTex = texture2D(uSky, vec2(u, v)).rgb;
    vec3 rayleighZenith = vec3(0.11, 0.34, 0.72);
    vec3 rayleighHorizon = vec3(0.58, 0.79, 0.92);
    vec3 rayleigh = mix(rayleighHorizon, rayleighZenith, pow(max(0.0, d.y), 0.55));
    vec3 noon = mix(skyTex * vec3(0.68, 0.96, 1.22), rayleigh, 0.36);

    float offset = atan(skyLight.x, -skyLight.z) / 6.283185;
    vec3 dawnTex = texture2D(morning, vec2(angle / 6.283185 + 0.5 - offset, 0.50 + 0.266 * asin(max(0.0, d.y)))).rgb;
    vec3 golden = mix(vec3(0.98, 0.54, 0.24), vec3(0.24, 0.34, 0.58), pow(max(0.0, d.y), 0.52));
    vec3 dawn = mix(dawnTex, golden, 0.28);
    vec3 sky = mix(noon, dawn, clamp(sunset * 1.48, 0.0, 1.0));

    // Volumetric multi-layer procedural cumulus & cirrus clouds
    if (d.y > 0.015) {
      float invY = 1.0 / (d.y + 0.16);
      vec2 windDrift = vec2(clock * 0.0042, clock * 0.0019) * (0.85 + wind * 0.35);
      vec2 cUV = d.xz * invY * 0.28 + windDrift;
      vec3 cn1 = texture2D(uCloud, cUV).rgb;
      vec3 cn2 = texture2D(uCloud, cUV * 2.35 - windDrift * 0.7).rgb;
      // Offset sample toward sun for cheap volumetric self-shadowing
      vec2 sunStep = sun.xz * 0.032;
      float cnSun = texture2D(uCloud, cUV + sunStep).r * 0.65 + texture2D(uCloud, cUV * 2.35 + sunStep * 1.4).g * 0.35;

      float cover = mix(0.46, 0.24, storm);
      float density = cn1.r * 0.62 + cn1.g * 0.28 + cn2.g * 0.22 - (1.0 - cn2.r) * 0.14;
      float cloudMask = smoothstep(cover, cover + 0.30, density);
      float horizonFade = smoothstep(0.018, 0.22, d.y);
      cloudMask *= horizonFade;

      float selfLight = clamp(1.0 - (cnSun - density + 0.12) * 2.6, 0.18, 1.0);
      float silverLining = pow(facing, 9.0) * (1.0 - cloudMask * 0.55) * 0.85;
      vec3 cloudLit = mix(vec3(1.05, 1.02, 0.97), vec3(1.18, 0.68, 0.40), sunset);
      vec3 cloudDark = mix(vec3(0.44, 0.56, 0.69), vec3(0.32, 0.26, 0.36), sunset);
      cloudDark = mix(cloudDark, vec3(0.18, 0.22, 0.27), storm);
      cloudLit = mix(cloudLit, vec3(0.42, 0.46, 0.52), storm * 0.82);
      vec3 cloudCol = mix(cloudDark, cloudLit, selfLight) + cloudLit * silverLining * (1.0 - storm * 0.7);

      // High wispy cirrus layer
      vec2 cirUV = d.xz * invY * 0.52 + vec2(clock * 0.0018, -clock * 0.0011);
      float cirrus = smoothstep(0.58, 0.86, texture2D(uCloud, cirUV).b * texture2D(uCloud, cirUV * vec2(2.6, 0.7)).r);
      sky = mix(sky, cloudLit * 0.95, cirrus * 0.26 * horizonFade * (1.0 - storm * 0.5));
      sky = mix(sky, cloudCol, cloudMask * mix(0.84, 0.94, storm));
    }

    // Storm darkening
    sky *= 1.0 - storm * 0.62;

    // Mie forward scattering atmospheric glow & HDR sun disc (triggers crisp subtle bloom)
    vec3 sunTint = mix(vec3(1.0, 0.92, 0.76), vec3(1.0, 0.58, 0.24), sunset);
    float mie = 0.09 * pow(facing, 6.0) + 0.14 * pow(facing, 28.0) + 0.28 * pow(facing, 110.0);
    float disc = 1.6 * pow(facing, 900.0) + 12.0 * pow(facing, 7200.0);
    sky += sunTint * (mie + disc * (1.0 - storm * 0.85)) * (1.0 - storm * 0.55);

    // Horizon aerial perspective haze
    float mist = pow(clamp(1.0 - d.y * 4.4, 0.0, 1.0), 2.35);
    vec3 horizonCol = mix(tint, tint * vec3(1.12, 0.92, 0.74), sunset * 0.65);
    sky = mix(sky, horizonCol, mist * 0.68);

    // Night sky: deep sapphire, subtle Milky Way band, twinkling stars, glowing moon
    vec3 night = mix(vec3(0.012, 0.032, 0.062), vec3(0.004, 0.011, 0.026), pow(max(0.0, d.y), 0.5));
    float mw = exp(-pow((d.x * 0.6 + d.y * 0.7 - 0.35) * 3.8, 2.0));
    night += vec3(0.04, 0.06, 0.11) * mw * texture2D(uCloud, vec2(u * 2.0, v * 2.0)).r;
    vec2 st = floor(vec2(u * 1800.0, v * 1050.0));
    float star = hash21(st);
    float twinkle = 0.68 + 0.32 * sin(clock * (2.2 + star * 5.0) + star * 100.0);
    float starVis = smoothstep(0.9968, 0.9999, star) * smoothstep(0.04, 0.42, d.y) * twinkle * (1.0 - storm);
    vec3 starCol = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.88, 0.72), fract(star * 17.3));
    night += starCol * starVis * 1.45;
    // Moon + lunar halo
    float moonHalo = 0.16 * pow(facing, 24.0) + 0.32 * pow(facing, 180.0);
    float moonDisc = smoothstep(0.99945, 0.99972, facing) * 2.8;
    night += vec3(0.62, 0.79, 1.0) * (moonHalo + moonDisc) * (1.0 - storm * 0.8);

    sky = mix(night, sky, luminance);
    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

// Persistent foam and impact rings (0.16 R6). Fixed-size uniform arrays: a slot is (x, z, birth time, strength), strength 0 = empty.
// The shader loop cost is the slot count and does not grow with what happens on the water.
export const SEA_MAP = 2240 // texels of 2 m a side: covers LIMIT. Lives here, not in terrain.ts: the shader below reads it while the module loads
export const RIPPLES = 8
export function makeWake(compact: boolean) {
  const n = compact ? 8 : 32, every = compact ? 0.5 : 0.25, fins = compact ? 4 : 16
  // the dolphins' foam has slots of its own after the hulls', so it never shortens her wake
  const trail = Array.from({ length: n + fins }, () => new T.Vector4(0, 0, -99, 0)), ripples = Array.from({ length: RIPPLES }, () => new T.Vector4(0, 0, -99, 0))
  let head = 0, ring = 0, fin = 0, last = -9
  const last3 = new Map<object, { x: number; z: number }>()
  return {
    trail, ripples, n: n + fins,
    // One ring slot per keel every `every` s (foes every other tick and never on phones), written oldest first
    // foes is a callback so the per-frame call allocates nothing between samples
    sample(t: number, x: number, z: number, speed: number, foes: () => { x: number; z: number }[], paddlers: { x: number; z: number; speed: number; type: number }[] = []) {
      if (t >= last && t - last < every) return
      const tick = Math.round(t / every)
      if (t < last) trail.forEach((v) => v.set(0, 0, -99, 0)) // time went back: a restart, not a trail
      last = t
      const put = (px: number, pz: number, w: number) => trail[head++ % n].set(px, pz, t, w)
      if (speed > 0.8) put(x, z, Math.min(1.2, speed * 0.12 + 0.2))
      if (compact || tick % 2) return
      const list = foes()
      if (!list.length) last3.clear() // no fight on: forget old hulls
      // three other hulls at most, so your own trail keeps its length: rival boats first, then paddled canoes
      let room = 3
      for (const f of list.slice(0, 3)) {
        room--
        const was = last3.get(f), moved = was ? Math.hypot(f.x - was.x, f.z - was.z) / (every * 2) : 0
        last3.set(f, { x: f.x, z: f.z })
        if (moved > 0.8) put(f.x, f.z, Math.min(0.9, moved * 0.1 + 0.2))
      }
      // a canoe on its lane leaves a thin line of paddle swirls (its lane gives its speed); a ship at anchor leaves none
      for (const c of paddlers)
        if (room > 0 && c.type === 0 && c.speed > 2) {
          room--
          put(c.x, c.z, 0.45)
        }
    },
    // A ring on the surface where a pulse meets the sea: cannon splash, tidecall surge, a hull going down, a swimmer's
    // stroke (which rings even over a shallow floor). The hull's own spray (0xcbebec) is the trail's job.
    // One rule for the game and the test host
    onPulse(e: Pulse, t: number, swimming: boolean) {
      // a dolphin leaves a small patch of foam (thinner behind a fin), never a ring
      if (e.color === DOLPHIN_SPRAY) {
        // one round patch reads as a white oval afloat: three small half-faded ones run along the way it went in. A great ship's: none
        if (!e.far) for (let i = e.radius ? -1 : 1; i <= 1; i++) trail[n + (fin++ % fins)].set(e.p.x + Math.sin(e.angle) * i * (e.radius ? .7 : 0), e.p.z - Math.cos(e.angle) * i * (e.radius ? .7 : 0), t - 2, e.radius ? .18 : .2)
        return
      }
      if ((e.kind === 'wave' || e.kind === 'spray' || e.kind === 'splash') && e.color !== 0xcbebec && (ground(e.p) < -0.4 || swimming))
        ripples[ring++ % RIPPLES].set(e.p.x, e.p.z, t, e.kind === 'splash' ? 1 : Math.min(1.5, 0.35 + e.radius * 0.04))
    },
  }
}
export type Wake = ReturnType<typeof makeWake>
const wakeGlsl = (n: number, life: number) => `
    // Foam left behind by hulls: each slot is a blob that spreads and fades with its own age
    for (int i = 0; i < ${n}; i++) {
      vec4 s = uTrail[i];
      float age = (t - s.z) / ${life.toFixed(1)};
      if (s.w <= 0.0 || age < 0.0 || age >= 1.0) continue;
      vec2 rel = uv - s.xy;
      float r = s.w * (2.0 + 3.2 * age);
      if (dot(rel, rel) > r * r) continue;
      float n = texture2D(uFoam, rel * 0.16 + s.xy * 0.07 + vec2(0.0, t * 0.05)).r;
      float body = 1.0 - smoothstep(0.15, 1.0, length(rel) / r);
      color = mix(color, foamCol, clamp(body * (1.0 - age) * (1.0 - age) * (n * 1.6 + 0.2) * 0.9, 0.0, 0.85));
    }
    // Impact rings: a bright front that travels out and thins
    for (int i = 0; i < ${RIPPLES}; i++) {
      vec4 s = uRipple[i];
      float age = t - s.z;
      if (s.w <= 0.0 || age < 0.0 || age > 3.2) continue;
      float d = length(uv - s.xy), front = age * 5.5;
      if (abs(d - front) > 3.0) continue;
      float ring = exp(-pow((d - front) / (0.55 + age * 0.35), 2.0)) + 0.55 * exp(-pow((d - front * 0.62) / (0.5 + age * 0.3), 2.0));
      color = mix(color, foamCol, clamp(ring * s.w * (1.0 - age / 3.2) * 0.55, 0.0, 0.7));
    }
`

const oceanFragment = `
  uniform sampler2D uSky;
  uniform sampler2D morning;
  uniform sampler2D uSea;
  uniform sampler2D uFoam;
  uniform sampler2D uCaustics;
  uniform sampler2D uCloud;
  uniform sampler2D uDepth;
  uniform sampler2D uMirror;
  uniform sampler2D uFlow;
  uniform mat4 uMirrorMatrix;
  uniform float uMirrorOn;
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform vec4 uKeels[4];
  uniform vec4 uTrail[TRAIL];
  uniform vec4 uRipple[${RIPPLES}];
  uniform float clock;
  uniform vec4 skyLight;
  uniform vec3 tint;
  uniform float wind;
  varying vec3 vSurface;
  varying float vCrest;

  void main() {
    float t = clock;
    vec2 uv = vSurface.xz;
    vec3 eye = cameraPosition - vSurface;
    float distEye = length(eye);
    vec3 view = eye / max(0.0001, distEye);
    vec3 sun = normalize(skyLight.xyz);
    float sunset = clamp(1.0 - skyLight.y * 1.65, 0.0, 1.0);
    float storm = clamp((wind - 1.0) * 0.42, 0.0, 1.0);

    // Multi-octave animated wave normal sampling with distance fade (eliminates far shimmer)
    float detailFade = 1.0 - smoothstep(45.0, 340.0, distEye);
    float microFade = 1.0 - smoothstep(12.0, 95.0, distEye);
    vec3 a = texture2D(uSea, uv * vec2(0.024, 0.051) + vec2(-0.014, 0.013) * t, -0.8).rgb;
    vec3 b = texture2D(uSea, uv.yx * vec2(0.074, 0.122) - vec2(0.026, 0.024) * t, -0.5).rgb;
    vec3 c = texture2D(uSea, uv * vec2(0.0061, 0.0118) + vec2(0.003, 0.006) * t, -0.7).rgb;
    vec3 m = texture2D(uSea, uv * vec2(0.24, 0.29) + vec2(0.06, -0.05) * t).rgb;

    // Analytical swell gradient (matches vertex shader & Simulation.surface())
    float long1 = cos(uv.x * 0.071 + uv.y * 0.021 + t * 0.92);
    float long2 = -sin(uv.y * 0.097 - uv.x * 0.016 + t * 1.17);
    float long3 = cos(uv.x * 0.032 - uv.y * 0.042 + t * 0.71);
    float chop1 = cos(uv.x * 0.21 - uv.y * 0.16 + t * 1.85);
    float chop2 = -sin(uv.x * 0.15 + uv.y * 0.24 - t * 2.12);
    vec2 swell = wind * (
      vec2(0.071, 0.021) * 0.168 * long1 +
      vec2(-0.016, 0.097) * 0.106 * long2 +
      vec2(0.032, -0.042) * 0.105 * long3 +
      (vec2(0.21, -0.16) * 0.028 * chop1 + vec2(0.15, 0.24) * 0.022 * chop2) * detailFade
    );
    vec2 ripple = (a.rg + b.gr * detailFade + c.rg - (1.0 + 0.5 * detailFade)) * vec2(0.34, 0.54);
    ripple += (m.rg - 0.5) * 0.18 * microFade * (0.7 + 0.4 * wind);
    vec2 slope = ripple - 3.6 * swell;
    vec3 normal = normalize(vec3(slope.x, 1.0, slope.y));

    // Underwater view looking up: Snell's window + shimmering caustic web
    if (!gl_FrontFacing) {
      float ang = clamp(dot(normal, -view), 0.0, 1.0);
      float window = smoothstep(0.55, 0.86, ang + (c.g - 0.5) * 0.16);
      vec3 caust = texture2D(uCaustics, uv * 0.12 + vec2(t * 0.04, -t * 0.03) + slope * 0.08).rgb;
      float gleam = pow(max(0.0, dot(normal, sun)), 14.0);
      vec3 interior = mix(vec3(0.014, 0.19, 0.24), vec3(0.38, 0.78, 0.76), window) * (0.65 + 0.35 * c.b);
      interior += vec3(0.45, 0.86, 0.80) * (0.14 + 0.28 * window) * caust.r;
      interior += vec3(0.65, 0.92, 0.88) * gleam * 0.45;
      // it thins into the same water as the seabed, so no line shows where they meet
      float veil = distEye * fogDensity;
      gl_FragColor = vec4(mix(interior * (0.30 + 0.70 * skyLight.w), fogColor, 1.0 - exp(-veil * veil)), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    // Refracted water depth lookup
    float d = (texture2D(uDepth, (uv + vec2(${SEA_MAP}.5) + slope * 0.48) / ${SEA_MAP * 2}.0).r - 0.8) * -10.0;
    float wobble = a.b + b.b - 1.0;

    // Beer-Lambert optical absorption (crystal coral shallows -> turquoise -> deep sapphire)
    vec3 absorb = exp(-max(0.0, d) * vec3(0.46, 0.14, 0.09));
    vec3 sandBed = vec3(0.68, 0.64, 0.49);
    vec3 shallow = vec3(0.035, 0.56, 0.52);
    vec3 midSea  = vec3(0.006, 0.21, 0.30);
    vec3 abyss   = vec3(0.003, 0.062, 0.125);
    vec3 waterBody = mix(shallow, midSea, smoothstep(0.9, 4.8, d + c.b * 0.9));
    waterBody = mix(waterBody, abyss, smoothstep(3.8, 9.2, d));
    // Blend visible refracted sandy seabed in crystal shallows
    vec3 color = mix(waterBody, sandBed * absorb * 1.15, clamp(exp(-max(0.0, d) * 0.62), 0.0, 0.78));

    // Dual-layer animated Voronoi caustics projected onto shallow seabed
    float caustVis = clamp(1.0 - d * 0.24, 0.0, 1.0) * (1.0 - smoothstep(30.0, 120.0, distEye));
    if (caustVis > 0.005) {
      vec2 cUV1 = uv * 0.16 + vec2(t * 0.038, -t * 0.029) + slope * 0.11;
      vec2 cUV2 = uv * 0.23 - vec2(t * 0.031, t * 0.044) - slope * 0.09;
      float ca1 = texture2D(uCaustics, cUV1).r;
      float ca2 = texture2D(uCaustics, cUV2).g;
      // Subtle chromatic dispersion
      vec3 caRGB = vec3(
        texture2D(uCaustics, cUV1 + vec2(0.004, 0.0)).r,
        ca1,
        texture2D(uCaustics, cUV1 - vec2(0.004, 0.0)).r
      ) * 0.65 + ca2 * 0.55;
      color += caRGB * vec3(0.36, 0.78, 0.72) * caustVis * 0.42 * (0.4 + 0.6 * skyLight.w);
    }

    // Subsurface scattering (SSS): luminous emerald-jade glow through backlit wave crests!
    float backLit = pow(clamp(dot(view, -sun + normal * 0.38), 0.0, 1.0), 3.2);
    float crestHeight = clamp(vCrest * 1.45 + 0.22, 0.0, 1.0);
    float sss = (backLit * 0.75 + 0.18 * pow(max(0.0, 1.0 - normal.y), 1.5)) * crestHeight;
    vec3 sssCol = mix(vec3(0.04, 0.72, 0.58), vec3(0.18, 0.62, 0.42), sunset * 0.5);
    color += sssCol * sss * (0.55 + 0.45 * clamp(1.0 - d * 0.06, 0.0, 1.0)) * (1.0 - storm * 0.55);

    // Drifting cloud shadows across the ocean surface
    vec2 csUV = uv * 0.0018 + vec2(t * 0.0042, t * 0.0019);
    float cloudShadow = smoothstep(0.46, 0.76, texture2D(uCloud, csUV).r);
    color *= 1.0 - cloudShadow * 0.22 * skyLight.w;

    // Schlick Fresnel (F0 = 0.02 for water)
    float ndv = max(0.0, dot(normal, view));
    float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 4.6);

    // Sky & horizon reflection
    vec3 refl = reflect(-view, normal);
    refl.y = max(0.015, refl.y);
    vec2 rSkyUV = vec2(atan(refl.x, -refl.z) / 6.283185 + 0.185, 0.5 + asin(clamp(refl.y, 0.0, 1.0)) / 3.141593);
    vec3 reflected = texture2D(uSky, rSkyUV).rgb * vec3(0.76, 0.96, 1.15);
    vec2 sunRefUV = vec2(atan(refl.x, -refl.z) / 6.283185 + 0.5 - atan(sun.x, -sun.z) / 6.283185, rSkyUV.y);
    reflected = mix(reflected, texture2D(morning, sunRefUV).rgb, clamp(sunset * 1.45, 0.0, 1.0));
    // Add reflected clouds softly
    float rCloud = smoothstep(0.48, 0.78, texture2D(uCloud, refl.xz / (refl.y + 0.2) * 0.28 + vec2(t * 0.0042, t * 0.0019)).r);
    reflected = mix(reflected, mix(vec3(0.95, 0.96, 0.98), vec3(1.0, 0.68, 0.42), sunset), rCloud * 0.42 * (1.0 - storm * 0.5));
    float gloss = 0.0;
    if (uMirrorOn > 0.0) {
      // The mirrored world (hulls, islands, the same sky), bent into silky bands by long flowing ripples: four drifting layers
      // of one normal map, laid the way three's Water lays them. Open water takes more of it than the clear shallows.
      vec2 fuv = vSurface.xz;
      vec2 flow = (texture2D(uFlow, fuv / 103.0 + vec2(clock / 17.0, clock / 29.0)).rg + texture2D(uFlow, fuv / 107.0 - vec2(clock / -19.0, clock / 31.0)).rg
        + texture2D(uFlow, fuv / vec2(8907.0, 9803.0) + vec2(clock / 101.0, clock / 97.0)).rg + texture2D(uFlow, fuv / vec2(1091.0, 1027.0) - vec2(clock / 109.0, clock / -113.0)).rg) * 0.5 - 1.0;
      vec4 mc = uMirrorMatrix * vec4(vSurface.x, 0.0, vSurface.z, 1.0);
      // The mirror already holds the night and the storm as drawn; the sea's own night and storm grade at the end would
      // darken it twice, so it is lifted here by exactly that grade. A touch of the water's blue keeps noon from going milky.
      reflected = texture2D(uMirror, mc.xy / mc.w + (flow * 3.0 + slope * 0.8) * (0.001 + 1.0 / distEye)).rgb * vec3(0.86, 0.97, 1.06)
        / (mix(vec3(0.045, 0.14, 0.22), vec3(1.0), skyLight.w) * (1.0 - storm * 0.26));
      // the same ripples tilt how much sky each patch of water returns, so the sheen runs in bands
      fresnel = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(normalize(normal + vec3(flow.x, 0.0, flow.y) * 1.2), view)), 4.6);
      gloss = 0.26 * smoothstep(0.6, 4.5, d);
    }
    color = mix(color, reflected, clamp(0.06 + gloss + 0.72 * fresnel, 0.0, 0.9));

    // GGX-inspired sun specular + sparkling micro-glint path (HDR for bloom)
    vec3 halfV = normalize(sun + view);
    float ndh = max(0.0, dot(normal, halfV));
    float rough = mix(0.045, 0.14, clamp(distEye / 320.0, 0.0, 1.0));
    float a2 = rough * rough;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    float ggx = a2 / max(0.0001, 3.14159 * denom * denom);
    float rSun = max(0.0, dot(refl, sun));
    float glint = pow(rSun, 360.0) * 1.8 + pow(rSun, 1400.0) * 5.2 + ggx * 0.055;
    vec3 specCol = mix(vec3(1.0, 0.92, 0.76), vec3(1.0, 0.64, 0.30), sunset);
    color += specCol * (glint + 0.16 * pow(rSun, 18.0)) * (1.0 - storm * 0.75) * (1.0 - cloudShadow * 0.55);

    // Lacy cellular shoreline surf & rolling breaking foam (using foam.jpg)
    vec3 foamTex1 = texture2D(uFoam, uv * 0.19 + vec2(t * 0.03, -t * 0.02) + slope * 0.06).rgb;
    vec3 foamTex2 = texture2D(uFoam, uv * 0.43 - vec2(t * 0.04, t * 0.03)).rgb;
    float lace = foamTex1.r * 0.62 + foamTex2.r * 0.38;
    float surf = d + wobble * 0.19 + (c.b - 0.5) * 0.24;
    float swash = sin(surf * 8.6 + t * 2.15 + 0.72 * sin(uv.x * 0.48 + uv.y * 0.37));
    float shoreLine = (1.0 - smoothstep(-0.08, 0.38, surf + 0.10 * swash)) * (0.65 + 0.45 * lace);
    float surfBand = (1.0 - smoothstep(0.0, 2.15, surf)) * smoothstep(0.42, 1.05, swash + lace * 1.15 - 0.35);
    // Secondary retreating lacy sheet
    float sheet = (1.0 - smoothstep(0.0, 1.35, surf)) * smoothstep(0.56, 0.88, lace) * 0.55;
    // Open-ocean whitecaps on steep wave crests driven by wind
    float whitecap = smoothstep(0.28, 0.82, vCrest + (c.b - 0.45) * 0.45) * smoothstep(0.38, 0.82, lace) * clamp((wind - 0.85) * 0.55, 0.0, 1.0);
    float foam = clamp(shoreLine + surfBand * 0.82 + sheet + whitecap, 0.0, 1.0);
    vec3 foamCol = mix(vec3(0.92, 0.98, 0.97), vec3(1.0, 0.86, 0.72), sunset * 0.42);
    color = mix(color, foamCol, foam * 0.92);

    // Hull shadow occlusion + aerated Kelvin V-wake behind vessels
    for (int i = 0; i < 4; i++) {
      vec4 boat = uKeels[i];
      if (boat.w == 0.0 && boat.x > 3000.0) continue;
      vec2 rel = uv - boat.xy;
      if (dot(rel, rel) > 3900.0) continue;
      float cs = cos(boat.z), sn = sin(boat.z);
      vec2 along = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs);
      float hull = length(along / vec2(4.4, 10.6));
      float wakeNoise = texture2D(uFoam, along * vec2(0.14, 0.09) + vec2(0.0, t * 0.36)).r;
      float shadow = length((along + vec2(cs * 3.0, sn * -3.0)) / vec2(6.4, 13.0));
      color = mix(color, vec3(0.004, 0.042, 0.062), 0.78 * (1.0 - smoothstep(0.45, 1.55, shadow + wobble * 0.4)));
      float churn = 1.0 - smoothstep(0.04, 0.42, abs(hull - 0.94 + wobble * 0.18));
      float sail = clamp(abs(boat.w) * 0.13, 0.0, 1.0);
      // Kelvin V-arms (~19.5 deg half-angle)
      float spread = abs(along.x) - max(0.0, along.y + 7.5) * 0.31 - 1.75;
      float vArm = 1.0 - smoothstep(0.04, 1.55 + max(0.0, along.y) * 0.055, abs(spread + (wakeNoise - 0.5) * 2.2));
      float sternWash = (1.0 - smoothstep(0.0, 2.2, abs(along.x))) * smoothstep(-4.0, 2.0, along.y) * (1.0 - smoothstep(2.0, 22.0, along.y));
      float froth = smoothstep(-9.0, 2.0, along.y) * (1.0 - smoothstep(8.0, 42.0, along.y));
      float bubbles = churn * (0.10 + 0.90 * sail) + (vArm * 0.85 + sternWash * 0.65) * sail * froth;
      color = mix(color, foamCol, clamp(bubbles * (wakeNoise * 1.85 + 0.15), 0.0, 0.92));
    }

    WAKE_SLOT
    // Distance atmospheric haze & night grading
    float haze = 1.0 - exp(-distEye * distEye * 0.0000046);
    vec3 hazeCol = mix(tint, tint * vec3(1.10, 0.92, 0.76), sunset * 0.55);
    color = mix(color, hazeCol, haze * 0.80);
    vec3 nightWater = color * vec3(0.045, 0.14, 0.22) + vec3(0.35, 0.58, 0.88) * glint * 0.08;
    color = mix(nightWater, color, skyLight.w);
    color *= 1.0 - storm * 0.26;

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function makeOcean(
  textures: Textures,
  depth: T.Texture,
  clock: T.IUniform<number>,
  keels: T.Vector4[],
  skyLight: T.IUniform<T.Vector4>,
  tint: T.IUniform<T.Color>,
  wind: T.IUniform<number>,
  wake: Wake,
  compact = false,
) {
  const sky = new T.Mesh(
    new T.SphereGeometry(1130, 56, 32),
    new T.ShaderMaterial({
      uniforms: {
        uSky: { value: textures.sky },
        morning: { value: textures.dawn },
        uCloud: { value: textures['cloud-noise'] },
        skyLight,
        tint,
        wind,
        clock,
      },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `
      varying vec3 dir;
      void main() {
        dir = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
      }`,
      fragmentShader: skyFragment,
    }),
  )
  sky.renderOrder = 10
  sky.frustumCulled = false

  const steps = compact ? 84 : 220
  const geo = new T.PlaneGeometry(2500, 2500, steps, steps).rotateX(-Math.PI / 2)
  const surface = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      uniforms: {
        uDepth: { value: depth },
        uSea: { value: textures.sea },
        uFoam: { value: textures.foam },
        uCaustics: { value: textures.caustics },
        uCloud: { value: textures['cloud-noise'] },
        uSky: { value: textures.sky },
        morning: { value: textures.dawn },
        uMirror: { value: null as T.Texture | null },
        uFlow: { value: textures.flow },
        uMirrorMatrix: { value: new T.Matrix4() },
        uMirrorOn: { value: 0 },
        fogColor: { value: new T.Color() }, // three fills both from scene.fog
        fogDensity: { value: 0 },
        skyLight,
        tint,
        wind,
        uKeels: { value: keels },
        uTrail: { value: wake.trail },
        uRipple: { value: wake.ripples },
        clock,
      },
      vertexShader: `
      uniform float clock;
      uniform vec4 skyLight;
      uniform vec3 tint;
      uniform float wind;
      varying vec3 vSurface;
      varying float vCrest;
      void main() {
        vec3 pos = position;
        // Concentrate radial resolution near the camera for crisp close-up Gerstner waves
        float edge = max(abs(pos.x), abs(pos.z)) / 1250.0;
        pos.xz *= pow(edge, 1.24);
        pos.xz += cameraPosition.xz;

        float distCam = length(pos.xz - cameraPosition.xz);
        float nearW = 1.0 - smoothstep(45.0, 260.0, distCam);

        // Primary swell (kept strictly synced with Simulation.surface()!)
        float w1 = sin(pos.x * 0.071 + pos.z * 0.021 + clock * 0.92);
        float w2 = cos(pos.z * 0.097 - pos.x * 0.016 + clock * 1.17);
        float w3 = sin(pos.x * 0.032 - pos.z * 0.042 + clock * 0.71);
        float h = wind * (w1 * 0.168 + w2 * 0.106 + w3 * 0.105);
        h += (wind - 1.0) * 0.095 * sin(pos.x * 0.044 + pos.z * 0.029 + clock * 0.61);

        // Subtle Gerstner horizontal trochoidal sharpening (peaks stay sharp, troughs broad)
        float c1 = cos(pos.x * 0.071 + pos.z * 0.021 + clock * 0.92);
        float c3 = cos(pos.x * 0.032 - pos.z * 0.042 + clock * 0.71);
        pos.x += wind * (c1 * 0.09 + c3 * 0.06) * nearW;
        pos.z += wind * (c1 * 0.03 - c3 * 0.07) * nearW;

        // Secondary crisp chop near camera (small amplitude so buoyancy remains accurate)
        float chop = (sin(pos.x * 0.21 - pos.z * 0.16 + clock * 1.85) * 0.032
                    + cos(pos.x * 0.15 + pos.z * 0.24 - clock * 2.12) * 0.024) * wind * nearW;
        pos.y += h + chop;

        vCrest = clamp((h + chop) / max(0.25, wind * 0.36), -1.0, 1.0);
        vSurface = pos;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }`,
      side: T.DoubleSide,
      fog: true,
      fragmentShader: oceanFragment.replaceAll('TRAIL', String(wake.n)).replace('WAKE_SLOT', wakeGlsl(wake.n, compact ? 4 : 5)),
    }),
  )
  surface.frustumCulled = false
  surface.renderOrder = 5
  // The world above the water, drawn upside down into a texture before each frame so it lies mirrored on the sea.
  // three's Water does the mirror-camera maths; its own surface is never drawn. Phones skip the extra pass.
  const mirror = compact ? null : new Water(new T.PlaneGeometry(1, 1), { textureWidth: 512, textureHeight: 512 })
  const u = surface.material.uniforms
  if (mirror) {
    mirror.rotation.x = -Math.PI / 2
    mirror.updateMatrixWorld()
    u.uMirror.value = mirror.material.uniforms.mirrorSampler.value
    u.uMirror.value!.type = T.HalfFloatType // the scene is drawn in linear light: 8 bits would band at dusk
    u.uMirrorMatrix.value = mirror.material.uniforms.textureMatrix.value
  }
  let last: T.Camera | null = null,
    skip = false
  const reflect = (gl: T.WebGLRenderer, scene: T.Scene, eye: T.Camera, on: boolean) => {
    u.uMirrorOn.value = mirror && on ? 1 : 0
    if (!mirror || !on) return
    // a rippled mirror holds for a frame: one camera redraws it every second frame, a new camera (another test slot) at once
    if (last === eye && (skip = !skip)) return
    last = eye
    const due = gl.shadowMap.needsUpdate
    gl.shadowMap.needsUpdate = false // the main pass draws due shadows; here they would be drawn twice
    surface.visible = false // it would sample the texture it is being drawn into
    mirror.onBeforeRender(gl, scene, eye, mirror.geometry, mirror.material, undefined as never)
    surface.visible = true
    gl.shadowMap.needsUpdate = due
  }
  return [surface, sky, reflect] as const
}

export function seabirds(scene: T.Scene) {
  // Sculpted soaring frigatebird/gull silhouette with swept cambered wings, body & forked tail
  const rng = rand(118)
  const wings = new T.BufferGeometry()
  const pos: number[] = []
  const col: number[] = []
  const tri = (a: number[], b: number[], c: number[], rgb: [number, number, number]) => {
    pos.push(...a, ...b, ...c)
    col.push(...rgb, ...rgb, ...rgb)
  }
  const white: [number, number, number] = [0.94, 0.93, 0.90]
  const slate: [number, number, number] = [0.22, 0.26, 0.30]
  const body: [number, number, number] = [0.85, 0.84, 0.80]
  for (const s of [-1, 1]) {
    // Inner wing (cambered)
    tri([0, 0.03, -0.18], [0.46 * s, 0.18, -0.02], [0.44 * s, 0.16, 0.18], white)
    tri([0, 0.03, -0.18], [0.44 * s, 0.16, 0.18], [0, 0.02, 0.16], white)
    // Outer swept wingtip (dark primary feathers)
    tri([0.46 * s, 0.18, -0.02], [0.98 * s, 0.08, 0.16], [0.44 * s, 0.16, 0.18], slate)
    tri([0.46 * s, 0.18, -0.02], [0.92 * s, 0.10, 0.05], [0.98 * s, 0.08, 0.16], slate)
    // Streamlined body & forked tail
    tri([0, 0.05, -0.34], [0.07 * s, 0.0, 0.0], [0, 0.0, 0.26], body)
    tri([0, 0.01, 0.22], [0.16 * s, 0.02, 0.48], [0.04 * s, 0.01, 0.42], slate)
  }
  wings.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  wings.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  wings.computeVertexNormals()
  const material = moving(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: T.DoubleSide }))
  const count = 28
  // stroke of each bird's wings (inner slope, extra slope beyond the elbow), bent in the vertex shader: still one draw
  const stroke = new T.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(T.DynamicDrawUsage)
  wings.setAttribute('stroke', stroke)
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec2 stroke;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n transformed.y += stroke.x * min(abs(position.x), .46) + stroke.y * max(abs(position.x) - .46, 0.);')
  }
  material.customProgramCacheKey = () => 'seabird-wing'
  const mesh = new T.InstancedMesh(wings, material, count)
  mesh.frustumCulled = false
  scene.add(mesh)
  const transform = new T.Object3D()
  const list = Array.from({ length: count }, () => {
    const angle = rng() * tau
    return {
      angle,
      d: rng() * 44 + 18,
      speed: rng() * 0.13 + 0.085,
      y: rng() * 34 + 12,
      flapPhase: rng() * tau,
      scale: 0.78 + rng() * 0.52,
    }
  })
  return (t: number, x: number, z: number) => {
    for (let i = 0; i < count; i++) {
      const bird = list[i]
      const a = bird.angle + bird.speed * t
      // flap on the climbing half of the thermal and in short bursts, otherwise hold the wings and glide
      const burst = Math.max(0, Math.sin(t * 0.55 + bird.flapPhase) - 0.35) / 0.65
      const work = Math.min(1, Math.max(burst, Math.cos(2 * a) * 1.6 - 0.6))
      const beat = t * 7.2 + bird.flapPhase, flap = Math.sin(beat) * work
      stroke.setXY(i, flap * 0.55, Math.sin(beat - 1.1) * 0.5 * work)
      transform.position.set(
        x + bird.d * Math.cos(a),
        bird.y + Math.sin(2 * a) * 2.4 - flap * 0.12,
        z + bird.d * Math.sin(a),
      )
      // head first along the circle, banked into the turn, nose with the climb
      transform.rotation.set(Math.cos(2 * a) * 0.12, Math.PI - a, -0.24 - 0.1 * Math.sin(a * 1.5), 'YXZ')
      transform.scale.setScalar(bird.scale)
      transform.updateMatrix()
      mesh.setMatrixAt(i, transform.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    stroke.needsUpdate = true
  }
}

import * as T from 'three'
import { Water } from 'three/addons/objects/Water.js'
import type { Textures } from './assets'
import type { Pulse } from './simulation'
import { moving } from './look'
import { uSmoke, uSprite } from './upscale'
import { ground, rand, tau } from './world'
import { DOLPHIN_SPRAY } from './dolphin-pod'
import { SKY_GLSL } from './sky-photo'
import { GUST_GLSL } from './marine'
import { PADDLE_SWIRL } from './water/waters'

const skyFragment = `
  ${SKY_GLSL}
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
    float u = angle / 6.283185 + 0.185;
    float v = 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.141593;
    float luminance = skyLight.w;
    float sunset = clamp(1.0 - skyLight.y * 1.65, 0.0, 1.0);
    float storm = clamp((wind - 1.0) * 0.42, 0.0, 1.0);
    float facing = max(0.0, dot(d, sun));

    // The photographed sky (0.30), with a thin high veil that drifts over it: the picture's own clouds stand nearly still
    vec3 sky = skyPhoto(d, sun, sunset, storm, clock);
    if (d.y > 0.02) {
      vec2 cirUV = d.xz / (d.y + 0.16) * 0.42 + vec2(clock * 0.0021, -clock * 0.0013);
      float cirrus = smoothstep(0.5, 0.9, texture2D(uCloud, cirUV).b * texture2D(uCloud, cirUV * vec2(2.6, 0.7)).r) * smoothstep(0.03, 0.3, d.y);
      sky = mix(sky, sky * 0.8 + mix(vec3(0.30), vec3(0.42, 0.25, 0.16), sunset), cirrus * 0.24 * (1.0 - storm));
    }

    // Light scattered forward round the sun, and the disc itself (bright enough for the bloom to catch)
    vec3 sunTint = mix(vec3(1.0, 0.93, 0.80), vec3(1.0, 0.60, 0.27), sunset);
    float mie = 0.10 * pow(facing, 7.0) + 0.20 * pow(facing, 36.0) + 0.55 * pow(facing, 220.0);
    float disc = 2.2 * pow(facing, 1400.0) + 24.0 * smoothstep(0.99988, 0.99996, facing);
    sky += sunTint * (mie + disc * (1.0 - storm * 0.9)) * (1.0 - storm * 0.6);

    // Horizon: the sky sinks into the same air the far islands stand in
    float mist = pow(clamp(1.0 - d.y * 5.6, 0.0, 1.0), 2.6);
    vec3 horizonCol = mix(tint, tint * vec3(1.12, 0.92, 0.74), sunset * 0.65) * (1.0 - storm * 0.45);
    sky = mix(sky, horizonCol, mist * 0.6);

    // Night sky: deep sapphire that stays blue at the horizon, a Milky Way band, stars with a few bright ones, the moon and its halo
    vec3 night = mix(vec3(0.020, 0.056, 0.118), vec3(0.004, 0.012, 0.040), pow(max(0.0, d.y), 0.45));
    float mw = exp(-pow((d.x * 0.6 + d.y * 0.7 - 0.35) * 3.8, 2.0));
    night += vec3(0.05, 0.07, 0.14) * mw * texture2D(uCloud, vec2(u * 2.0, v * 2.0)).r;
    vec2 st = floor(vec2(u * 1800.0, v * 1050.0));
    float star = hash21(st);
    float twinkle = 0.68 + 0.32 * sin(clock * (2.2 + star * 5.0) + star * 100.0);
    float starVis = smoothstep(0.996, 0.9999, star) * smoothstep(0.04, 0.3, d.y) * twinkle * (1.0 - storm);
    vec3 starCol = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.88, 0.72), fract(star * 17.3));
    night += starCol * starVis * 1.45;
    vec2 big = vec2(u * 260.0, v * 150.0);
    float lone = hash21(floor(big) + 71.0);
    night += starCol * smoothstep(0.3, 0.05, length(fract(big) - 0.3 - 0.4 * vec2(fract(lone * 37.0), fract(lone * 91.0)))) * step(0.975, lone) * smoothstep(0.05, 0.3, d.y) * (0.7 + 1.6 * twinkle) * (1.0 - storm);
    // Moon: a disc with its seas, a tight glow and a wide soft halo
    vec3 east = normalize(cross(sun, vec3(0.0, 1.0, 0.0)));
    vec2 face = vec2(dot(d, east), dot(d, cross(east, sun))) / 0.03;
    float round = length(face), away = max(0.0, 1.0 - facing);
    float moon = (1.0 - smoothstep(0.93, 1.0, round)) * step(0.0, dot(d, sun));
    float seas = 1.0 - 0.45 * smoothstep(0.3, 0.75, texture2D(uCloud, face * 0.23 + 0.37).r);
    night += vec3(0.62, 0.79, 1.0) * (0.34 * exp(-away * 420.0) + 0.11 * exp(-away * 34.0)) * (1.0 - storm * 0.8);
    night = mix(night, vec3(1.75, 1.95, 2.25) * seas * (1.0 - 0.3 * round * round), moon * (1.0 - storm * 0.85));

    sky = mix(night, sky, luminance);
    // Lightning: the same beat as the light in engine.ts; the clouds light round the bolt
    float beat = clock * 0.8292;
    if (storm > 0.9 && fract(floor(beat) * 0.618034) < 0.32) {
      float flash = clamp((sin(fract(beat) * 6.2831853) - 0.965) * 40.0, 0.0, 1.0);
      if (flash > 0.0) {
        float at = atan(-viewMatrix[0][2], viewMatrix[2][2]) + (fract(floor(beat) * 0.7548) - 0.5) * 1.3;
        float path = at + 0.05 * sin(d.y * 23.0 + floor(beat)) + 0.022 * sin(d.y * 71.0 + floor(beat) * 3.0) + 0.008 * sin(d.y * 193.0);
        float off = atan(sin(angle - path), cos(angle - path));
        float cloud = dot(sky, vec3(0.333));
        sky += vec3(0.55, 0.66, 0.95) * flash * cloud * (1.1 + 6.0 * exp(-off * off * 5.0) * smoothstep(0.7, 0.05, d.y));
        sky += vec3(2.6, 3.0, 4.2) * flash * (1.0 - smoothstep(0.0012, 0.0042, abs(off))) * smoothstep(0.36, 0.24, d.y) * step(-0.01, d.y);
      }
    }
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
      // past a cruise the trail narrows again: at race speed it was two white roads
      if (speed > 0.8) put(x, z, speed > 8 ? Math.max(0.65, 1.16 - (speed - 8) * 0.14) : Math.min(1.2, speed * 0.12 + 0.2))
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
        if (room > 0 && c.type <= 1 && c.speed > 2) {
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
      // a paddle's swirl takes a ring slot; below zero marks it for the shader
      if (e.color === PADDLE_SWIRL && e.kind === 'spark') {
        ripples[ring++ % RIPPLES].set(e.p.x, e.p.z, t, -1)
        return
      }
      // a swimmer's own strokes ring the water many times a second: together they lay a white haze over it
      if (swimming && e.kind === 'spray' && e.radius <= 1) return
      if ((e.kind === 'wave' || e.kind === 'spray' || e.kind === 'splash') && e.color !== 0xcbebec && (ground(e.p) < -0.4 || swimming))
        ripples[ring++ % RIPPLES].set(e.p.x, e.p.z, t, e.kind === 'splash' ? 1 : e.kind === 'spray' && e.radius <= 1 ? 0.14 : Math.min(1.5, 0.35 + e.radius * 0.04))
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
      // in her canoe the trails on the water are canoe-thin, and only bright close astern
      float thin = uKeels[3].w > 0.0 ? 1.0 : 0.0;
      float r = s.w * (2.0 + 3.2 * age) * (1.0 - 0.55 * thin);
      if (dot(rel, rel) > r * r) continue;
      float n = texture2D(uFoam, rel * 0.16 + s.xy * 0.07 + vec2(0.0, t * 0.05)).r;
      float body = 1.0 - smoothstep(0.15, 1.0, length(rel) / r);
      // a great ship's road is lace from the start: two arms and a solid middle read as painted bands
      float lace = uKeels[3].w < 0.0 ? 0.32 + 0.3 * age : 0.0;
      float left = clamp(body * (1.0 - age) * (1.15 - (0.3 + 0.4 * age) * thin - lace), 0.0, 1.0);
      LAY(foamCol, smoothstep(1.0 - left, 1.35 - left, n + 0.2) * 0.9)
    }
    // Impact rings: a bright front that travels out and thins
    for (int i = 0; i < ${RIPPLES}; i++) {
      vec4 s = uRipple[i];
      float age = t - s.z;
      if (s.w == 0.0 || age < 0.0 || age > 3.2) continue;
      float d = length(uv - s.xy), front = age * 5.5;
      if (s.w < 0.0) { // a paddle's puddle: a small dark dimple in a thin broken rim, gone in a second
        if (age >= 1.0 || d > 1.5) continue;
        LAY(vec3(0.004, 0.05, 0.072), (1.0 - smoothstep(0.1, 0.42 + age * 0.3, d)) * (1.0 - age) * 0.65)
        float rim = exp(-pow((d - 0.42 - age * 0.6) / 0.075, 2.0)) * smoothstep(0.2, 0.55, texture2D(uFoam, (uv - s.xy) * 0.7 + s.xy * 0.13).r);
        LAY(foamCol, rim * (1.0 - age) * 0.75)
        continue;
      }
      if (abs(d - front) > 3.0) continue;
      float ring = exp(-pow((d - front) / (0.55 + age * 0.35), 2.0)) + 0.55 * exp(-pow((d - front * 0.62) / (0.5 + age * 0.3), 2.0));
      ring *= 0.3 + 0.9 * smoothstep(0.25, 0.6, texture2D(uFoam, uv * 0.31).r); // torn, not a drawn circle
      LAY(foamCol, clamp(ring * s.w * (1.0 - age / 3.2) * 0.55, 0.0, 0.7))
    }
`

// Open water in a storm carries three steep seas of its own, running down the wind: height and slope at one spot (x, dx, dz).
// They start some way off and lie down round every hull, so the water a boat floats on stays the one Simulation.surface() knows.
// Past the gates and the fight they stand up to their full height, against the sky
const STORM_GLSL = `vec3 stormSea(vec2 p, float t, float away, float storm) {
  float s1 = 0.165 * dot(p, vec2(-0.771, 0.637)) - 1.27 * t, s2 = 0.233 * dot(p, vec2(-0.978, 0.208)) - 1.51 * t, s3 = 0.121 * dot(p, vec2(-0.429, 0.903)) - 1.09 * t;
  float tall = 1.0 + 0.9 * smoothstep(42.0, 130.0, away);
  vec3 f = vec3(1.25 * tall, 0.6, 0.95 * tall) * exp(1.7 * (sin(vec3(s1, s2, s3)) - 1.0)), g = 1.7 * f * cos(vec3(s1, s2, s3)) * vec3(0.165, 0.233, 0.121);
  return vec3(f.x + f.y + f.z - 0.65 * tall - 0.17, g.x * vec2(-0.771, 0.637) + g.y * vec2(-0.978, 0.208) + g.z * vec2(-0.429, 0.903))
    * storm * storm * smoothstep(14.0, 50.0, away) * (1.0 - smoothstep(300.0, 520.0, away));
}`

const oceanFragment = `
  ${SKY_GLSL}
  uniform sampler2D uSea;
  uniform sampler2D uFoam;
  uniform sampler2D uCaustics;
  uniform sampler2D uCloud;
  uniform sampler2D uDepth;
  uniform sampler2D uMirror;
  uniform sampler2D uFlow;
  uniform sampler2D uWaves;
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

  ${GUST_GLSL}
  ${STORM_GLSL}
  // The wind sea: slope (xy) and height (z) of our own wave tile, laid down the wind and running with it
  vec3 windSea(vec2 p, vec2 dir, float size, float run) {
    vec3 s = texture2D(uWaves, vec2(dot(p, dir) - run * clock, dot(p, vec2(-dir.y, dir.x))) / size).rgb - 0.5;
    return vec3(s.x * dir - s.y * vec2(-dir.y, dir.x), s.z);
  }

  void main() {
    float t = clock;
    vec2 uv = vSurface.xz;
    float through = 0.0; // how much of what lies under the water shows
    #define LAY(what, much) { float q_ = clamp(much, 0.0, 1.0); color = mix(color, what, q_); through *= 1.0 - q_; }
    vec3 eye = cameraPosition - vSurface;
    float distEye = length(eye);
    vec3 view = eye / max(0.0001, distEye);
    vec3 sun = normalize(skyLight.xyz);
    float sunset = clamp(1.0 - skyLight.y * 1.65, 0.0, 1.0);
    float storm = clamp((wind - 1.0) * 0.42, 0.0, 1.0);

    // Multi-octave animated wave normal sampling with distance fade (eliminates far shimmer)
    float detailFade = 1.0 - smoothstep(45.0, 340.0, distEye);
    float microFade = 1.0 - smoothstep(12.0, 95.0, distEye);
    vec3 a = texture2D(uSea, uv * vec2(0.024, 0.051) + vec2(-0.014, 0.013) * t, -0.2).rgb;
    vec3 b = texture2D(uSea, uv.yx * vec2(0.074, 0.122) - vec2(0.026, 0.024) * t).rgb;
    vec3 c = texture2D(uSea, uv * vec2(0.0061, 0.0118) + vec2(0.003, 0.006) * t, -0.2).rgb;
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
    #ifdef FLOW
      // small ripples from a wave normal map, hand-wide to arm-long: crisp close by, quiet far out
      vec2 w0 = texture2D(uFlow, uv / 1.45 + vec2(t * 0.105, -t * 0.074)).rg - 0.5;
      vec2 w1 = texture2D(uFlow, uv / 5.6 + vec2(t * 0.042, t * 0.029)).rg + texture2D(uFlow, uv.yx / 3.7 - vec2(t * 0.047, -t * 0.036)).rg - 1.0;
      ripple = ripple * 0.34 + (w0 * 0.20 * microFade + w1 * 0.19 * detailFade) * (0.72 + 0.34 * wind);
    #endif
    // gusts roughen the water in patches and leave slicks between them
    ripple *= 0.7 + 0.6 * smoothstep(0.3, 0.7, texture2D(uCloud, uv * 0.0047 + t * 0.0021).g);
    // cat's paws: where marine.ts blows harder, ragged streaks of fine ruffle drawn out down the wind, feathered at every edge
    vec2 skin = vec2(0.0);
    #ifdef FLOW
      skin = texture2D(uSea, uv * vec2(0.29, 0.33) + vec2(0.11, -0.09) * t).rg + texture2D(uSea, uv.yx * vec2(0.53, 0.47) - vec2(0.13, -0.1) * t).gr - 1.0;
    #endif
    vec2 downwind = vec2(dot(uv, vec2(-0.771, 0.637)) - 5.0 * t, dot(uv, vec2(0.637, 0.771)));
    float torn = texture2D(uCloud, downwind * vec2(0.0065, 0.019)).g;
    float streak = smoothstep(0.34, 0.68, texture2D(uCloud, downwind * vec2(0.014, 0.096) + 0.31).g * 0.62 + texture2D(uCloud, downwind * vec2(0.045, 0.23) + 0.73).g * 0.38);
    float paw = smoothstep(-0.25, 0.7, gustField(uv, t) + (torn - 0.5) * 1.5) * (0.3 + 0.7 * streak) * (1.0 - smoothstep(220.0, 520.0, distEye));
    ripple += skin * paw * (0.07 + 0.15 * microFade);
    float crest = 0.0;
    #ifdef FLOW
      // wind waves in three lengths, 18 m to 2 m, sharp at the crest: they stand up in the gusts and lie down in the slicks
      float gust = 0.62 + 0.5 * texture2D(uCloud, uv * 0.0041 - vec2(0.006, 0.003) * t).r + 0.9 * paw;
      vec3 k1 = windSea(uv, vec2(-0.886, 0.463), 47.0, 3.2), k2 = windSea(uv, vec2(-0.491, 0.871), 17.0, 2.2), k3 = windSea(uv, vec2(-0.923, 0.384), 6.1, 1.4);
      ripple -= (k1.xy * 0.52 + k2.xy * 0.50 * mix(0.5, 1.0, detailFade) + k3.xy * 0.42 * detailFade) * (0.78 + 0.22 * wind) * gust;
      crest = (k1.z * 0.7 + k2.z * 0.5) * gust;
      vec3 heavy = stormSea(uv, t, max(34.0, distEye), storm); // close by it is only shaded: the water there keeps to the hull
      ripple -= heavy.yz * 3.2;
      // from high above, waves some way off are a texture of small dabs: they lie down to the eye there
      ripple *= 1.0 - 0.35 * smoothstep(0.2, 0.5, view.y) * smoothstep(16.0, 60.0, distEye);
      crest += heavy.x * 0.35;
    #endif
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

    // The seabed itself is seen through the water (0.30): light is lost along the bent path down to it, and the water's own
    // scattered blue-green takes its place. What the bed looks like, caustics and all, is the terrain's business.
    float sunk = max(0.0, d), bent = sqrt(1.0 - (1.0 - view.y * view.y) / 1.777);
    float path = sunk / max(0.35, bent);
    vec3 shallow = vec3(0.050, 0.47, 0.455), midSea = vec3(0.008, 0.185, 0.268), abyss = vec3(0.0025, 0.047, 0.096);
    vec3 waterBody = mix(shallow, midSea, smoothstep(0.8, 5.2, sunk + c.b * 0.9));
    waterBody = mix(waterBody, abyss, smoothstep(3.8, 10.5, sunk));
    waterBody = mix(waterBody, vec3(0.022, 0.085, 0.11), storm * 0.6); // under an overcast the sea turns slate
    waterBody *= mix(1.0, 0.72, sunset) * (0.9 + 0.2 * wobble);
    through = exp(-path * 0.31) * smoothstep(7.4, 3.6, sunk) * (1.0 - smoothstep(160.0, 380.0, distEye)) * (1.0 - 0.65 * storm); // the bed is modelled down to 13 m: gone well before. A storm stirs the sand up
    vec3 color = waterBody * (1.0 - through);

    // light let through thin, backlit crests
    float backLit = pow(clamp(dot(view, -sun + normal * 0.38), 0.0, 1.0), 3.2);
    float crestHeight = clamp(vCrest * 1.45 + 0.22, 0.0, 1.0);
    float sss = (backLit * 0.75 + 0.18 * pow(max(0.0, 1.0 - normal.y), 1.5)) * crestHeight;
    vec3 sssCol = mix(vec3(0.04, 0.62, 0.50), vec3(0.22, 0.52, 0.36), sunset * 0.5);
    color += sssCol * sss * (0.55 + 0.45 * clamp(1.0 - d * 0.06, 0.0, 1.0)) * (1.0 - storm * 0.55);

    // Drifting cloud shadows across the ocean surface
    vec2 csUV = uv * 0.0018 + vec2(t * 0.0042, t * 0.0019);
    float cloudShadow = smoothstep(0.46, 0.76, texture2D(uCloud, csUV).r);
    color *= 1.0 - cloudShadow * 0.22 * skyLight.w;

    // What the water mirrors is taken off a calmer surface, calmer still far out: smooth bands of colour, not confetti. A storm stays rough
    vec2 calmed = slope * mix(mix(0.72, 0.36, smoothstep(10.0, 150.0, distEye)), 1.0, storm);
    vec3 calm = normalize(vec3(calmed.x, 1.0, calmed.y));

    // Schlick Fresnel (F0 = 0.02 for water)
    float ndv = max(0.0, dot(calm, view));
    float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 4.6);

    // Sky & horizon reflection
    vec3 refl = reflect(-view, calm);
    refl.y = max(0.015, refl.y);
    vec3 reflected = skyPhoto(refl, sun, sunset, storm, t) * vec3(0.88, 0.97, 1.04);
    // white clouds mirrored at full strength lie on the sea as hard blotches
    reflected /= 1.0 + 1.1 * max(0.0, dot(reflected, vec3(0.333)) - 0.45) * (1.0 - sunset);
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
      // Only things are in the mirror (its sky is left out, alpha 0): the sky comes from the photograph along each ripple's own ray.
      // A rough sea draws every reflection out towards the eye: five looks down one line instead of one hard-edged one.
      vec2 muv = mc.xy / mc.w + (flow * 2.4 + slope * 4.2) * (0.0035 + 1.2 / (distEye + 2.0));
      float smear = mix(0.012, 0.050, clamp(distEye / 60.0, 0.0, 1.0)) * (0.7 + 0.5 * wind);
      vec4 thing = texture2D(uMirror, muv) * 0.30 + texture2D(uMirror, muv + vec2(0.10, 0.55) * smear) * 0.24 + texture2D(uMirror, muv - vec2(0.08, 0.50) * smear) * 0.22
        + texture2D(uMirror, muv + vec2(-0.12, 1.25) * smear) * 0.14 + texture2D(uMirror, muv - vec2(-0.14, 1.10) * smear) * 0.10;
      reflected = mix(reflected, thing.rgb / max(thing.a, 0.001) * vec3(0.86, 0.97, 1.06) / (mix(vec3(0.045, 0.14, 0.22), vec3(1.0), skyLight.w) * (1.0 - storm * 0.26)), clamp(thing.a, 0.0, 1.0));
      // the same ripples tilt how much sky each patch of water returns, so the sheen runs in bands
      fresnel = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(normalize(calm + vec3(flow.x, 0.0, flow.y) * 0.65), view)), 4.2);
      // far out many small faces share a pixel: they tilt towards the eye and return less than flat water would
      fresnel *= mix(1.0, 0.72, smoothstep(40.0, 260.0, distEye));
      gloss = 0.06 * smoothstep(0.6, 4.5, d);
    }
    // a face tilted to the eye shows the deep water, one tilted away shows the sky: this is what makes waves stand up
    float tilt = dot(normal.xz, view.xz) * (0.5 + 0.5 * detailFade);
    LAY(reflected, min(0.92, 0.02 + gloss + 0.86 * fresnel) * clamp(1.0 - (1.5 + 1.2 * storm - 0.6 * sunset) * tilt, 0.3, 1.45))
    color *= 1.0 + storm * clamp(crest * 0.9, -0.4, 0.5);
    #ifdef FLOW
      // a storm sea stands up as a dark face under a thin lip that the light comes through
      color = color * (1.0 + clamp(heavy.x * 0.4, -0.42, 0.1)) + vec3(0.004, 0.085, 0.085) * smoothstep(0.5, 1.9, heavy.x);
    #endif

    // GGX-inspired sun specular + sparkling micro-glint path (HDR for bloom)
    vec3 halfV = normalize(sun + view);
    float ndh = max(0.0, dot(normal, halfV));
    float rough = mix(0.045, 0.14, clamp(distEye / 320.0, 0.0, 1.0));
    float a2 = rough * rough;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    float ggx = a2 / max(0.0001, 3.14159 * denom * denom);
    vec3 spark = reflect(-view, normal);
    spark.y = max(0.015, spark.y);
    float rSun = max(0.0, dot(spark, sun));
    // glitter keeps to the road under the sun and dies out with distance
    float road = smoothstep(0.72, 0.98, dot(normalize(-view.xz + 1e-5), normalize(sun.xz + 1e-5)));
    float glint = (pow(rSun, 360.0) * 1.8 + pow(rSun, 1400.0) * 5.2 + ggx * 0.034) * (0.05 + 0.95 * road) * (1.0 - 0.7 * smoothstep(40.0, 240.0, distEye) * skyLight.w);
    vec3 specCol = mix(vec3(1.0, 0.92, 0.76), vec3(1.0, 0.64, 0.30), sunset);
    color += specCol * mix(0.7, 1.0, sunset) * (glint + 0.07 * pow(rSun, 18.0) * (0.3 + 0.7 * road)) * (1.0 - storm * 0.75) * (1.0 - cloudShadow * 0.55);
    LAY(color * vec3(0.40, 0.55, 0.71), paw * (0.95 + 0.6 * skin.y))

    // Surf: swells steepen over the shallows, break in a white line, and leave a sheet of foam that thins into lace as it drains.
    // foam.jpg R is a foam sheet with bubbles of every size: lowering its cover opens the holes one by one.
    vec2 fDrift = vec2(t * 0.021, -t * 0.014) + slope * 0.05;
    float sheetA = texture2D(uFoam, uv * 0.115 + fDrift).r, sheetB = texture2D(uFoam, uv.yx * 0.31 - fDrift * 1.7).r;
    float froth = sheetA * 0.62 + sheetB * 0.38 + 0.16;
    float surf = d + wobble * 0.22 + (c.b - 0.5) * 0.35;
    float setIn = surf * 4.3 + t * 1.25 + 1.5 * sin(uv.x * 0.083 + uv.y * 0.061) + 0.7 * sin(uv.x * 0.31 - uv.y * 0.27 + 1.3);
    float roll = fract(setIn / 6.283185);
    float breaker = smoothstep(0.80, 0.97, roll) * (1.0 - smoothstep(0.97, 1.0, roll)) * smoothstep(3.1, 0.7, surf) * smoothstep(-0.1, 0.35, surf);
    float drain = pow(roll, 1.6) * smoothstep(2.6, 0.1, surf) * 0.62;
    float waterline = 1.0 - smoothstep(-0.02, 0.20 + 0.1 * sin(setIn), surf);
    float whitecap = smoothstep(0.55, 1.15, vCrest + (c.b - 0.45) * 0.7) * clamp((wind - 0.8) * 0.5, 0.0, 0.62) * detailFade;
    // white horses: a few in the gusts of a fair day, everywhere in a storm
    #ifdef FLOW
    whitecap = max(whitecap, smoothstep(0.34 - 0.2 * storm, 0.68 - 0.2 * storm, crest + (k3.z + k2.z) * 0.3) * (0.55 + 0.12 * storm) * smoothstep(1.5, 4.0, d));
    whitecap = max(whitecap, 0.62 * smoothstep(1.0, 1.9, heavy.x + (streak - 0.5) * 1.1)); // the lip breaks in lengths
    whitecap = max(whitecap, 0.42 * storm * smoothstep(0.35, 0.9, streak) * smoothstep(-0.15, 0.25, crest)); // spindrift, drawn out down the wind
    #endif
    float cover = clamp(max(max(breaker, waterline * 0.78), max(drain, whitecap)), 0.0, 1.0);
    float foam = smoothstep(1.0 - cover, 1.32 - cover, froth) * smoothstep(0.0, 0.12, cover);
    vec3 foamCol = mix(vec3(0.88, 0.94, 0.94), vec3(1.0, 0.86, 0.72), sunset * 0.42) * (0.72 + 0.34 * froth) * (1.0 - cloudShadow * 0.3);
    // foam under the surface: a milky bloom round every breaker
    LAY(waterBody * 1.5 + vec3(0.10, 0.16, 0.15), max(breaker, drain * 0.5) * 0.35)
    LAY(foamCol, foam * 0.94)

    // Hull shadow occlusion + aerated Kelvin V-wake behind vessels
    for (int i = 0; i < 4; i++) {
      vec4 boat = uKeels[i];
      if (boat.w == 0.0 && boat.x > 3000.0) continue;
      vec2 rel = uv - boat.xy;
      if (dot(rel, rel) > 3900.0) continue;
      float cs = cos(boat.z), sn = sin(boat.z);
      vec2 along = vec2(rel.x * cs + rel.y * sn, rel.y * cs - rel.x * sn); // x to starboard, y astern
      // slots 0..2 are great ships, or rival canoes in a race (heading + 20 pi); her own slot is below zero aboard a ship, above zero in a canoe
      float big = ((i < 3 && boat.z < 50.0) || boat.w < 0.0) ? 1.0 : 0.0;
      float hull = length(along / mix(vec2(1.35, 3.7), vec2(4.4, 10.6), big));
      float wakeNoise = texture2D(uFoam, along * vec2(0.14, 0.09) + vec2(0.0, t * 0.36)).r;
      float shadow = length((along + vec2(cs * 3.0, sn * -3.0) * mix(0.35, 1.0, big)) / mix(vec2(2.0, 4.6), vec2(6.4, 13.0), big));
      LAY(vec3(0.004, 0.042, 0.062), 0.62 * (1.0 - smoothstep(0.45, 1.55, shadow + wobble * 0.4)))
      float churn = 1.0 - smoothstep(0.04, 0.42, abs(hull - 0.94 + wobble * 0.18));
      float sail = clamp(abs(boat.w) * 0.13, 0.0, 1.0);
      if (big < 0.5) {
        // a canoe: a half-size Kelvin wake with a boil astern
        float aft = max(0.0, along.y);
        float spread = abs(along.x) - max(0.0, along.y + 3.5) * 0.31 - 0.6;
        float tear = texture2D(uFoam, along * vec2(0.47, 0.25) - vec2(0.0, t * 0.8)).r;
        float arm = (1.0 - smoothstep(0.04, 0.75 + aft * 0.06, abs(spread + (wakeNoise - 0.5) * 1.4))) * exp(-aft / 13.0);
        float stern = (1.0 - smoothstep(0.0, 1.3, abs(along.x))) * smoothstep(-1.0, 2.5, along.y) * (1.0 - smoothstep(2.0, 15.0, along.y));
        float churned = smoothstep(-4.0, 1.0, along.y) * (1.0 - smoothstep(6.0, 30.0, along.y));
        float bubbles = clamp(churn * (0.1 + 0.8 * sail) + (arm + stern * 0.62 + 0.34 * smoothstep(0.5, -1.2, spread) * exp(-aft / 16.0)) * sail * churned, 0.0, mix(0.95, 0.74, smoothstep(2.5, 6.0, along.y)));
        // milky water under it, torn foam on top: at half strength white would lie there as grey smoke
        LAY(waterBody * 1.6 + vec3(0.05, 0.13, 0.13), bubbles * 0.55)
        LAY(foamCol, smoothstep(1.0 - bubbles, 1.42 - bubbles, tear * 0.5 + wakeNoise * 0.42 + 0.12) * 0.9)
        continue;
      }
      // a great ship: Kelvin V-arms (~19.5 deg half-angle) that come in broken lengths and thin out astern
      float aft = max(0.0, along.y);
      float spread = abs(along.x) - max(0.0, along.y + 7.5) * 0.31 - 1.75;
      float tear = texture2D(uFoam, along * vec2(0.33, 0.19) - vec2(0.0, t * 0.55)).r;
      float gaps = smoothstep(0.36, 0.62, texture2D(uCloud, along * vec2(0.021, 0.034) - vec2(0.0, t * 0.05)).g);
      float arm = (1.0 - smoothstep(0.04, 1.3 + aft * 0.075, abs(spread + (wakeNoise - 0.5) * 2.8))) * (0.5 + 0.5 * gaps) * exp(-aft / 32.0);
      float sternWash = (1.0 - smoothstep(0.0, 2.6, abs(along.x))) * smoothstep(-4.0, 2.0, along.y) * exp(-aft / 11.0);
      float churned = smoothstep(-9.0, 2.0, along.y) * (1.0 - smoothstep(30.0, 60.0, along.y));
      float wet = clamp(churn * (0.10 + 0.72 * sail) + (arm + sternWash * 0.78) * sail * churned, 0.0, mix(0.86, 0.64, smoothstep(6.0, 26.0, along.y)));
      LAY(waterBody * 1.6 + vec3(0.05, 0.13, 0.13), wet * 0.5)
      LAY(foamCol, smoothstep(1.0 - wet, 1.42 - wet, tear * 0.5 + wakeNoise * 0.42 + 0.12) * 0.9)
    }

    WAKE_SLOT
    // Distance atmospheric haze & night grading
    float haze = 1.0 - exp(-distEye * distEye * 0.0000046);
    vec3 hazeCol = mix(tint, tint * vec3(1.10, 0.92, 0.76), sunset * 0.55);
    hazeCol += specCol * 0.30 * pow(max(0.0, dot(-view, normalize(vec3(sun.x, 0.0, sun.z)))), 5.0) * (1.0 - storm);
    LAY(hazeCol, haze * 0.80)
    vec3 nightWater = color * vec3(0.045, 0.14, 0.22) + vec3(0.35, 0.58, 0.88) * (glint * 0.4 + 0.2 * pow(rSun, 34.0) * road) * (1.0 - storm * 0.8); // the moon's road
    color = mix(nightWater, color, skyLight.w);
    color *= 1.0 - storm * 0.26;

    // premultiplied: the seabed drawn before it shows through what is left
    gl_FragColor = vec4(color, 1.0 - through);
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
        skyDay: { value: textures['sky-day'] },
        skyGold: { value: textures['sky-gold'] },
        skyStorm: { value: textures['sky-storm'] },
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
        skyDay: { value: textures['sky-day'] },
        skyGold: { value: textures['sky-gold'] },
        skyStorm: { value: textures['sky-storm'] },
        uMirror: { value: null as T.Texture | null },
        uFlow: { value: textures.flow },
        uWaves: { value: textures.waves },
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
      uniform sampler2D uDepth;
      uniform vec4 uKeels[4];
      varying vec3 vSurface;
      varying float vCrest;
      ${STORM_GLSL}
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
        #ifdef FLOW
          float storm = clamp((wind - 1.0) * 0.42, 0.0, 1.0);
          float lull = 1.0; // round a hull
          if (storm > 0.1) for (int i = 0; i < 4; i++) lull *= smoothstep(9.0, 36.0, distance(pos.xz, uKeels[i].xy));
          if (storm > 0.1) pos.y += lull * stormSea(pos.xz, clock, distCam, storm).x * smoothstep(1.0, 6.0, (textureLod(uDepth, (pos.xz + vec2(${SEA_MAP}.5)) / ${SEA_MAP * 2}.0, 0.0).r - 0.8) * -10.0);
        #endif

        vCrest = clamp((h + chop) / max(0.25, wind * 0.36), -1.0, 1.0);
        vSurface = pos;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }`,
      side: T.DoubleSide,
      fog: true,
      defines: textures.flow ? { FLOW: '' } : {},
      transparent: true,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      depthWrite: true,
      fragmentShader: oceanFragment.replaceAll('TRAIL', String(wake.n)).replace('WAKE_SLOT', wakeGlsl(wake.n, compact ? 4 : 5)),
    }),
  )
  surface.frustumCulled = false
  surface.renderOrder = -5 // first of everything see-through: over the seabed, under spray and smoke
  // The world above the water, drawn upside down into a texture before each frame so it lies mirrored on the sea.
  // three's Water does the mirror-camera maths; its own surface is never drawn. Phones skip the extra pass.
  const mirror = compact ? null : new Water(new T.PlaneGeometry(1, 1), { textureWidth: 1024, textureHeight: 1024 })
  const u = surface.material.uniforms
  if (mirror) {
    mirror.rotation.x = -Math.PI / 2
    mirror.updateMatrixWorld()
    u.uMirror.value = mirror.material.uniforms.mirrorSampler.value
    u.uMirror.value!.type = T.HalfFloatType // the scene is drawn in linear light: 8 bits would band at dusk
    u.uMirrorMatrix.value = mirror.material.uniforms.textureMatrix.value
  }
  const clear = new T.Color()
  let last: T.Camera | null = null,
    skip = false
  // Does any of the sea reach the screen? The card says so (a few frames late). Behind trees and hills its mirror is only kept warm.
  let query: WebGLQuery | null = null, open = false, asked = false, seen = true, idle = 0
  // where the eye was for the question still open, and for the answer held
  const askedAt = new T.Vector3(), askedTurn = new T.Quaternion(), heldAt = new T.Vector3(), heldTurn = new T.Quaternion()
  surface.onBeforeRender = (gl, _, camera) => {
    if (asked || compact) return
    const c = gl.getContext() as WebGL2RenderingContext
    query ??= c.createQuery()
    if (query) { c.beginQuery(c.ANY_SAMPLES_PASSED_CONSERVATIVE, query); open = true; askedAt.copy(camera.position); askedTurn.copy(camera.quaternion) }
  }
  surface.onAfterRender = (gl) => {
    if (!open) return
    ;(gl.getContext() as WebGL2RenderingContext).endQuery(WebGL2RenderingContext.ANY_SAMPLES_PASSED_CONSERVATIVE)
    open = false
    asked = true
  }
  const reflect = (gl: T.WebGLRenderer, scene: T.Scene, eye: T.Camera, on: boolean, fresh = false) => {
    u.uMirrorOn.value = mirror && on ? 1 : 0
    if (!mirror || !on) { seen = true; return false } // under water or indoors: no old answer outlives it
    if (asked) {
      const c = gl.getContext() as WebGL2RenderingContext
      if (c.getQueryParameter(query!, c.QUERY_RESULT_AVAILABLE)) { seen = !!c.getQueryParameter(query!, c.QUERY_RESULT); asked = false; heldAt.copy(askedAt); heldTurn.copy(askedTurn) }
    }
    // "not seen" holds only near the view it was asked from: after a cut or a turn the sea is back before the card says so
    if (!fresh && !seen && last === eye && eye.position.distanceToSquared(heldAt) < 4 && eye.quaternion.angleTo(heldTurn) < 0.15 && ++idle % 8) return false
    // a rippled mirror holds for a frame: one camera redraws it every second frame, a new camera (another test slot) at once
    if (!fresh && last === eye && (skip = !skip)) return false
    last = eye
    const due = gl.shadowMap.needsUpdate
    gl.shadowMap.needsUpdate = false // the main pass draws due shadows; here they would be drawn twice
    surface.visible = false // it would sample the texture it is being drawn into
    const dome = sky.visible, back = scene.background, alpha = gl.getClearAlpha()
    gl.getClearColor(clear)
    sky.visible = false; scene.background = null; gl.setClearColor(0x000000, 0)
    const sprite = uSprite.value, smoke = uSmoke.value
    uSprite.value = 1024 / gl.domElement.height; uSmoke.value = 1024 / 1080 // the mirror has its own lines, whatever size the world is drawn at
    mirror.onBeforeRender(gl, scene, eye, mirror.geometry, mirror.material, undefined as never)
    uSprite.value = sprite; uSmoke.value = smoke
    sky.visible = dome; scene.background = back; gl.setClearColor(clear, alpha)
    surface.visible = true
    gl.shadowMap.needsUpdate = due
    return true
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

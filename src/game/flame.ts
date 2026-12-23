import * as T from 'three'

/**
 * Every fire in the game: a card that turns to the camera, three tongues torn by rising noise, a blue-white root, loose licks and sparks.
 * Premultiplied, so it keeps its body against pale sand at noon and still blooms at night.
 */
export const flameClock = { value: 0 }
let card: T.PlaneGeometry | undefined
// phones get one octave of noise: the engine's compact rule, which no caller passes down
const lite = typeof matchMedia === 'function' && matchMedia('(max-width:720px), (pointer:coarse)').matches

/** `tint` recolours the fire (a temple's accent); `heat` is its brightness. */
export function flame(base: T.Vector3, wide: number, high: number, heat = 1, tint?: number) {
  const geometry = (card ??= new T.PlaneGeometry(1, 1).translate(0, 0.5, 0)).clone()
  geometry.boundingSphere = new T.Sphere(base.clone().setY(base.y + high * 0.75), Math.max(wide * 1.6, high))
  const own = tint === undefined ? undefined : new T.Color(tint), warm = own !== undefined && own.r > own.b
  // a pale accent burns out white-pink once bloomed: warm ones lose their blue, and every core leans to gold or ice, never white
  if (own && warm) own.setRGB(own.r, own.g * 0.7, own.b * 0.2)
  const pure = warm ? new T.Color(1, 0.56, 0.07) : new T.Color(0.42, 0.95, 1)
  const step = (plain: [number, number, number], pale: number, k: number) => (own ? own.clone().lerp(pure, pale).multiplyScalar(k) : new T.Color(...plain))
  const material = new T.ShaderMaterial({
    name: 'Flame', defines: lite ? { LITE: '' } : {}, transparent: true, depthWrite: false, side: T.DoubleSide,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
    uniforms: {
      time: flameClock, base: { value: base }, size: { value: new T.Vector2(wide, high) }, heat: { value: heat },
      deep: { value: step([0.78, 0.05, 0.002], 0, 0.4) }, body: { value: step([1.5, 0.17, 0.006], 0, 1.2) },
      hot: { value: step([3.0, 0.82, 0.035], 0.35, 1.8) }, core: { value: step([4.4, 2.6, 0.75], 0.85, 2.6) },
      coreAt: { value: own ? 0.72 : 0.62 }, // a temple's bright heart is small
      rootSkin: { value: own ? step([0, 0, 0], 0, 0.9) : new T.Color(0.02, 0.62, 1.5) }, rootHeart: { value: own ? step([0, 0, 0], 0.8, 2) : new T.Color(2.6, 2.3, 1.7) }, redOff: { value: own ? 0 : 0.65 },
    },
    vertexShader: /* glsl */ `
      uniform vec3 base; uniform vec2 size; varying vec2 vP; varying float seed;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vec3 o = (m * vec4(base, 1.0)).xyz, to = cameraPosition - o;
        float s = length(m[1].xyz);
        seed = fract(dot(o.xz, vec2(0.137, 0.311))) * 37.0;
        // a card that moves with a foe must not churn: instances are told apart by number, not by place
        #ifdef USE_INSTANCING
          seed = float(gl_InstanceID) * 7.31;
        #endif
        to = normalize(vec3(to.x, 0.0, to.z) + vec3(1e-4, 0.0, 0.0));
        // the card is wider and taller than the flame: loose licks and sparks live around it
        vP = vec2(position.x * 3.0, position.y * 1.75 - 0.1);
        vec3 p = o + vec3(to.z, 0.0, -to.x) * vP.x * 0.5 * size.x * s + vec3(0.0, vP.y * size.y * s, 0.0) + to * 0.2 * size.x * s;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float time, heat, coreAt, redOff; uniform vec3 deep, body, hot, core, rootSkin, rootHeart; varying vec2 vP; varying float seed;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
      #ifdef LITE
      float fbm(vec2 p) { return noise(p) * 0.7 + 0.15; }
      #else
      float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.03 + 7.1) * 0.29 + noise(p * 4.1 + 3.7) * 0.16; }
      #endif
      // 1 on the tongue's spine, 0 at its skin
      float tongue(vec2 p, float cx, float w, float h) {
        float u = max(p.y, 0.0) / h, side = w * pow(max(0.0, 1.0 - u), 0.7) * (0.62 + 0.38 * smoothstep(0.0, 0.25, u)) + 0.025;
        return 1.0 - abs(p.x - cx * (0.4 + u)) / side - smoothstep(0.7, 1.05, u) - max(0.0, u - 1.0) * 5.0;
      }
      void main() {
        float t = time * 1.1 + seed, x = vP.x, y = vP.y, up = max(y, 0.0);
        x += (sin(t * 1.9 + y * 2.4) * 0.09 + sin(t * 3.9 + y * 5.3) * 0.045) * up;
        float slow = fbm(vec2(x * 1.7 + seed, y * 2.1 - t * 2.1)), fast = fbm(vec2(x * 4.0 - seed, y * 3.6 - t * 3.9));
        vec2 p = vec2(x + (slow - 0.5) * 1.1 * up + (fast - 0.5) * 0.45 * up, y + (fast - 0.5) * 0.14 * up);
        float f = tongue(p, 0.0, 0.80, 1.02 + 0.10 * sin(t * 5.1));
        f = max(f, tongue(p, -0.36 + 0.09 * sin(t * 2.3), 0.40, 0.64 + 0.17 * sin(t * 3.3 + 1.0)));
        f = max(f, tongue(p, 0.34 + 0.09 * sin(t * 2.9 + 2.0), 0.38, 0.72 + 0.19 * sin(t * 4.1)));
        f += (fast - 0.5) * 1.35 * smoothstep(0.08, 0.75, y) + (slow - 0.5) * 0.45 * up;
        // noise must not light the thin spine above the tip: only the loose licks live up there
        f -= smoothstep(1.0, 1.3, y) * 2.0;
        float foot = smoothstep(-0.07, 0.11, y), a = smoothstep(0.0, 0.22, f) * foot;
        float lick = smoothstep(0.71, 0.77, noise(vec2(x * 5.2 + seed * 2.0, y * 3.8 - t * 3.8))) * smoothstep(0.6, 0.85, y) * (1.0 - smoothstep(0.95, 1.25, y)) * (1.0 - smoothstep(0.2, 0.75, abs(x)));
        a = max(a, lick * 0.85);
        float warm = clamp(max(f * 0.92 - y * 0.40 + (fast - 0.5) * 0.6 + (noise(vec2(x * 8.0 + slow * 3.0, y * 4.5 - t * 6.0)) - 0.5) * 0.34, lick * 0.45), 0.0, 1.2);
        vec3 c = mix(deep, body, smoothstep(0.02, 0.24, warm));
        c = mix(c, hot, smoothstep(0.26, 0.58, warm));
        c = mix(c, core, smoothstep(coreAt, coreAt + 0.33, warm));
        // the root burns clean: blue at the skin, pale within
        float root = smoothstep(0.18, 0.02, y + (fast - 0.5) * 0.12), inner = smoothstep(0.6, 0.95, f);
        c = mix(c, mix(rootSkin, rootHeart, inner), root * 0.8);
        // half-blended orange and blue turns magenta, so the red leaves first
        c.r *= 1.0 - redOff * smoothstep(0.0, 0.5, root) * (1.0 - inner);
        vec2 g = vec2(x * 4.2 + sin(y * 3.1 + t) * 0.55, y * 5.0 - t * 4.4), cell = floor(g);
        vec2 d = fract(g) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6;
        float px = length(fwidth(g));
        float spark = step(0.88, hash(cell + floor(seed))) * (1.0 - smoothstep(0.035, 0.085 + px * 0.7, length(d * vec2(1.0, 0.5)))) * min(1.0, 0.25 / max(px, 1e-3));
        spark *= smoothstep(0.55, 0.9, y) * (1.0 - smoothstep(1.2, 1.6, y)) * (1.0 - smoothstep(0.4, 1.1, abs(x)));
        float halo = exp(-(vP.x * vP.x * 2.2 + (y - 0.35) * (y - 0.35) * 6.0)) * 0.11 * foot;
        float flick = 0.86 + 0.28 * noise(vec2(t * 6.0, seed));
        vec3 light = c * a + body * halo + hot * spark * 1.7;
        gl_FragColor = vec4(light * heat * flick, a * mix(0.93, 0.62, smoothstep(0.55, 1.0, warm)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'CourtFlame' // the name the courts, rifts and temples look for
  mesh.renderOrder = 6
  return mesh
}

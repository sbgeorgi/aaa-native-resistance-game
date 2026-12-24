// The air itself (after the g6 run): contact shade, rolling ground mist and halos round the nearest flames in one pass.
//
// Wiring (engine.ts, desktop Balanced and Cinematic only, never compact or Performance):
//   composer target: new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples, depthTexture: new T.DepthTexture(w, h) })
//   the depth texture goes on the composer's one target (samples 0 or 2), so it exists before and after the switch
//   below ground MistPass takes Sanitize's place (it cleans NaN too): sanitize.enabled = !mist.enabled
//   const mist = new MistPass(camera, cinematic); composer.insertPass(mist, 1); mist.enabled = false
//   on temple entry: mist.theme(DEPTH_THEMES[site]); each frame below: mist.feed(field.lamps, hero, time)
//   mist.dispose() with the composer. composer.setSize resizes the depth texture by itself.
import * as T from 'three'
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js'
import type { Lamp } from './light'
import type { DepthTheme } from './themes'

const LAMPS = 8

/** Tileable value noise: no asset needed for the drifting mist. */
function noise() {
  const size = 64, data = new Uint8Array(size * size)
  const hash = (x: number, y: number, p: number) => {
    const s = Math.sin((x % p) * 127.1 + (y % p) * 311.7) * 43758.5453
    return s - Math.floor(s)
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0
    for (let p = 8, amp = 0.55; p <= 32; p *= 2, amp *= 0.5) {
      const fx = (x / size) * p, fy = (y / size) * p, i = Math.floor(fx), j = Math.floor(fy), a = (fx - i) ** 2 * (3 - 2 * (fx - i)), b = (fy - j) ** 2 * (3 - 2 * (fy - j))
      v += amp * T.MathUtils.lerp(T.MathUtils.lerp(hash(i, j, p), hash(i + 1, j, p), a), T.MathUtils.lerp(hash(i, j + 1, p), hash(i + 1, j + 1, p), a), b)
    }
    data[y * size + x] = Math.min(255, v * 265)
  }
  const map = new T.DataTexture(data, size, size, T.RedFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

export class MistPass extends Pass {
  readonly u = {
    tColor: { value: null as T.Texture | null },
    tDepth: { value: null as T.Texture | null },
    tNoise: { value: noise() },
    unproject: { value: new T.Matrix4() },
    world: { value: new T.Matrix4() },
    eye: { value: new T.Vector3() },
    texel: { value: new T.Vector2() },
    focal: { value: 1 },
    time: { value: 0 },
    shade: { value: 0.95 },
    fogColor: { value: new T.Color(0) },
    density: { value: 0.02 },
    base: { value: 0 },
    lamp: { value: Array.from({ length: LAMPS }, () => new T.Vector4()) },
    lampColor: { value: Array.from({ length: LAMPS }, () => new T.Color(0)) },
    halo: { value: 0.007 },
  }
  private quad: FullScreenQuad
  private material: T.ShaderMaterial
  private near: { lamp: Lamp; d: number }[] = []
  constructor(private camera: T.PerspectiveCamera, rich = true) {
    super()
    const taps = rich ? 16 : 9, steps = rich ? 12 : 6
    this.material = new T.ShaderMaterial({
      uniforms: this.u, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor, tDepth, tNoise; uniform mat4 unproject, world; uniform vec3 eye, fogColor; uniform vec2 texel;
        uniform float focal, time, shade, density, base, halo; uniform vec4 lamp[${LAMPS}]; uniform vec3 lampColor[${LAMPS}];
        varying vec2 vUv;
        float clean(float x) { if ((floatBitsToInt(x) & 0x7fffffff) > 0x7f800000) return 0.; return clamp(x, 0., 512.); }
        vec3 view(vec2 uv) { vec4 p = unproject * vec4(uv * 2. - 1., texture2D(tDepth, uv).x * 2. - 1., 1.); return p.xyz / p.w; }
        void main() {
          vec4 src = texture2D(tColor, vUv); vec3 col = vec3(clean(src.r), clean(src.g), clean(src.b));
          bool sky = texture2D(tDepth, vUv).x > .99999;
          vec3 v = view(vUv); float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          if (!sky && shade > 0. && -v.z < 45.) {
            // nearest-side derivatives keep silhouettes clean
            vec3 l = view(vUv - vec2(texel.x, 0.)), r = view(vUv + vec2(texel.x, 0.)), b = view(vUv - vec2(0., texel.y)), t = view(vUv + vec2(0., texel.y));
            vec3 dx = abs(l.z - v.z) < abs(r.z - v.z) ? v - l : r - v, dy = abs(b.z - v.z) < abs(t.z - v.z) ? v - b : t - v;
            vec3 n = normalize(cross(dx, dy));
            const float R = .9;
            float spread = min(R * focal / max(-v.z, .1), .14), occ = 0., aspect = texel.x / texel.y;
            for (int i = 0; i < ${taps}; i++) {
              float a = (float(i) + ign) * 2.3999632, k = sqrt((float(i) + .5) / ${taps}.);
              vec3 d = view(vUv + vec2(cos(a) * aspect, sin(a)) * k * spread) - v; float len = length(d);
              occ += max(0., dot(n, d / max(len, 1e-4)) - .12) * max(0., 1. - len / R);
            }
            float ao = clamp(1. - occ * 2.4 / ${taps}., 0., 1.);
            float lum = dot(col, vec3(.3, .59, .11));
            col *= mix(1., mix(ao, 1., clamp(lum * .4, 0., .6)), shade);
          }
          vec3 p = (world * vec4(v, 1.)).xyz, ray = p - eye; float len = length(ray); ray /= max(len, 1e-4);
          float seen = min(len, 60.), mass = 0., stride = seen / ${steps}.;
          for (int i = 0; i < ${steps}; i++) {
            vec3 s = eye + ray * (float(i) + ign) * stride; float h = max(0., s.y - base);
            float w = texture2D(tNoise, s.xz * .045 + vec2(time * .006, s.y * .07 - time * .004)).r * .65 + texture2D(tNoise, s.zx * .13 - vec2(time * .011, s.y * .11)).r * .35;
            mass += exp(-h * 1.1) * smoothstep(.3, .8, w) * 2.2;
          }
          col = mix(col, fogColor, (1. - exp(-mass * stride * density * 2.)) * .8);
          // light held in the air: in-scatter of each flame along the ray, cut off by what stands in front
          for (int i = 0; i < ${LAMPS}; i++) {
            if (lamp[i].w <= 0.) continue;
            vec3 o = lamp[i].xyz - eye; float k = dot(o, ray), h = sqrt(max(dot(o, o) - k * k, .06));
            col += lampColor[i] * (atan((min(len, 24.) - k) / h) - atan(-k / h)) / h * halo * lamp[i].w / (1. + k * k * .004);
          }
          gl_FragColor = vec4(col, 1.);
        }`,
    })
    this.quad = new FullScreenQuad(this.material)
  }
  theme(t: DepthTheme, thick = 1, flame = 1) {
    this.u.halo.value = 0.0031 * flame // more than this and every fire fogs the whole room orange
    this.u.fogColor.value.setHex(t.mist)
    this.u.density.value = t.haze * thick * 0.6
  }
  /** Picks the flames nearest the hero; the ground mist lies at the hero's feet. */
  feed(lamps: readonly Lamp[], hero: { x: number; y: number; z: number }, time: number) {
    this.u.time.value = time
    this.u.base.value = hero.y
    const near = this.near
    near.length = 0
    for (const lamp of lamps) {
      const d = (lamp.x - hero.x) ** 2 + (lamp.z - hero.z) ** 2
      if (near.length === LAMPS && d >= near[LAMPS - 1].d) continue
      let i = near.length
      while (i && near[i - 1].d > d) i--
      near.splice(i, 0, { lamp, d })
      if (near.length > LAMPS) near.pop()
    }
    this.u.lamp.value.forEach((v, i) => {
      const n = near[i]
      if (!n) return v.set(0, 0, 0, 0)
      v.set(n.lamp.x, n.lamp.y, n.lamp.z, n.lamp.power)
      this.u.lampColor.value[i].copy(n.lamp.color)
    })
  }
  override render(gl: T.WebGLRenderer, write: T.WebGLRenderTarget, read: T.WebGLRenderTarget) {
    this.u.tColor.value = read.texture
    this.u.tDepth.value = read.depthTexture
    this.camera.updateMatrixWorld()
    this.u.unproject.value.copy(this.camera.projectionMatrixInverse)
    this.u.world.value.copy(this.camera.matrixWorld)
    this.camera.getWorldPosition(this.u.eye.value)
    this.u.focal.value = this.camera.projectionMatrix.elements[5] * 0.5
    this.u.texel.value.set(1 / read.viewport.z, 1 / read.viewport.w)
    gl.setRenderTarget(this.renderToScreen ? null : write)
    this.quad.render(gl)
  }
  override dispose() {
    this.u.tNoise.value.dispose()
    this.material.dispose()
    this.quad.dispose()
  }
}

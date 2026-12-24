// The open air in two passes over the frame's depth (0.29, desktop Balanced and Cinematic, above ground and under water):
//   1  half resolution: ambient occlusion, a short march toward the sun for contact shadows, and the sun's shafts, marched through its own
//      shadow map, so light falls between palm fronds and canopy
//   2  full resolution: all are joined back along the depth edges, then the air is laid in: distance, ground mist, shafts, firelight,
//      rain, and under water the light that plays on her
// Below ground MistPass does this work, so the two are never on together.
import * as T from 'three'
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js'

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'

export class AirPass extends Pass {
  readonly u = {
    tColor: { value: null as T.Texture | null },
    tDepth: { value: null as T.Texture | null },
    tShade: { value: null as T.Texture | null },
    tSunMap: { value: null as T.Texture | null },
    sunMatrix: { value: new T.Matrix4() },
    unproject: { value: new T.Matrix4() },
    project: { value: new T.Matrix4() },
    world: { value: new T.Matrix3() },
    eye: { value: new T.Vector3() },
    texel: { value: new T.Vector2() }, // of the half-size target
    focal: { value: 1 },
    turn: { value: 0 },
    sunView: { value: new T.Vector3() },
    sunWorld: { value: new T.Vector3(0, 1, 0) },
    sunColor: { value: new T.Color() },
    air: { value: new T.Color() },
    strength: { value: 1 },
    contact: { value: 1 },
    haze: { value: 1 },
    time: { value: 0 },
    shaft: { value: new T.Color(0, 0, 0) }, // colour times strength of the light the air scatters; black = no shafts
    mist: { value: new T.Vector3(0, 0, 4) }, // density at its floor, the floor's height, how fast it thins (m)
    mistColor: { value: new T.Color() },
    fireAt: { value: new T.Vector3() },
    fireGlow: { value: new T.Color(0, 0, 0) },
    rain: { value: 0 },
    flash: { value: 0 },
    hero: { value: new T.Vector4() }, // her middle, and how far under water (0..1)
  }
  private shade: T.WebGLRenderTarget
  private a: T.ShaderMaterial
  private b: T.ShaderMaterial
  private quad = new FullScreenQuad()

  constructor(private camera: T.PerspectiveCamera, private lamp: T.DirectionalLight, rich: boolean) {
    super()
    this.shade = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter })
    const taps = rich ? 18 : 11, march = rich ? 12 : 8, steps = rich ? 30 : 18
    const common = /* glsl */ `
      precision highp float;
      uniform sampler2D tColor, tDepth, tShade, tSunMap; uniform mat4 unproject, project, sunMatrix; uniform mat3 world; uniform vec2 texel; uniform float focal, turn, strength, contact, haze;
      uniform vec3 eye, sunView, sunWorld, sunColor, air, shaft, mist; varying vec2 vUv;
      vec3 at(vec2 uv) { vec4 p = unproject * vec4(uv * 2. - 1., texture2D(tDepth, uv).x * 2. - 1., 1.); return p.xyz / p.w; }`
    this.a = new T.ShaderMaterial({
      uniforms: this.u, depthTest: false, depthWrite: false, blending: T.NoBlending, vertexShader: VERT,
      fragmentShader: /* glsl */ `
        #include <packing>
        ${common}
        // metres of lit air along the view ray, more of it counted near the ground
        float beam(vec3 p) {
          float len = min(length(p), 48.), stride = len / ${steps}.;
          vec3 ray = world * normalize(p);
          float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.00583715, .06711056))) + turn * .5), lit = 0., all_ = 0.;
          for (int i = 0; i < ${steps}; i++) {
            vec3 s = eye + ray * (float(i) + start) * stride;
            vec4 q = sunMatrix * vec4(s, 1.); q.xyz /= q.w;
            float seen = (q.x < .002 || q.x > .998 || q.y < .002 || q.y > .998 || q.z > 1.) ? 1. : step(q.z - .0008, unpackRGBAToDepth(textureLod(tSunMap, q.xy, 0.)));
            float near = exp(-max(0., s.y - mist.y - 2.) * .06);
            lit += seen * near; all_ += near;
          }
          float through = lit / max(all_, .001);
          return lit * stride * through * through * through; // a line of sight broken by shade falls away, so the whole ones stand apart as shafts
        }
        void main() {
          float raw = texture2D(tDepth, vUv).x;
          vec3 p = at(vUv);
          float shafts = dot(shaft, shaft) > 0. ? beam(p) : 0.;
          if (raw > .99999) { gl_FragColor = vec4(1., 1., -4000., shafts); return; }
          // the flatter of the two neighbours on each side, so an edge does not tilt the surface beside it
          vec3 r = at(vUv + vec2(texel.x, 0.)) - p, l = p - at(vUv - vec2(texel.x, 0.)), u = at(vUv + vec2(0., texel.y)) - p, d = p - at(vUv - vec2(0., texel.y));
          vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
          float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + turn);
          float far = -p.z, reach = mix(.55, 2.6, clamp(far / 60., 0., 1.));
          float px = min(reach * focal / far, .22), occ = 0.;
          for (int i = 0; i < ${taps}; i++) {
            float k = (float(i) + noise) / ${taps.toFixed(1)}, a = 2.39996 * float(i) + noise * 6.2831853;
            vec2 o = vec2(cos(a), sin(a)) * k * px; o.x *= texel.x / texel.y;
            vec3 v = at(vUv + o) - p;
            float vv = dot(v, v), vn = dot(v, n) - .012 * far * .16;
            float fall = max(0., 1. - vv / (reach * reach));
            occ += fall * fall * max(0., vn) / (sqrt(vv) + .02) ;
          }
          float ao = clamp(1. - occ * 2.15 / ${taps.toFixed(1)}, 0., 1.);
          // contact shadow: does anything stand between this point and the sun in the last half metre?
          float sh = 1.;
          if (contact > .01 && far < 34. && dot(n, sunView) > .02) {
            float len = .10 + far * .022;
            vec3 q = p + n * (.006 + far * .0012), s = sunView * len / ${march.toFixed(1)};
            q += s * noise;
            for (int i = 0; i < ${march}; i++) {
              q += s;
              vec4 c = project * vec4(q, 1.); vec2 uv = c.xy / c.w * .5 + .5;
              if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) break;
              float gap = at(uv).z - q.z;
              if (gap > .004 + far * .0008 && gap < len * .9) { sh = 1. - (1. - float(i) / ${march.toFixed(1)}) * smoothstep(34., 20., far); break; }
            }
          }
          gl_FragColor = vec4(ao, sh, p.z, shafts);
        }`,
    })
    this.b = new T.ShaderMaterial({
      uniforms: this.u, depthTest: false, depthWrite: false, blending: T.NoBlending, vertexShader: VERT,
      fragmentShader: /* glsl */ `${common}
        uniform float time, rain, flash; uniform vec3 mistColor, fireAt, fireGlow; uniform vec4 hero;
        float clean(float x) { if ((floatBitsToInt(x) & 0x7fffffff) > 0x7f800000) return 0.; return clamp(x, 0., 512.); }
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
        void main() {
          vec4 src = texture2D(tColor, vUv); vec3 col = vec3(clean(src.r), clean(src.g), clean(src.b));
          float raw = texture2D(tDepth, vUv).x; bool isSky = raw > .99999;
          vec3 p = at(vUv); float z = isSky ? -4000. : p.z;
          vec3 sum = vec3(0.); float w = 0.;
          for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
            vec4 s = texture2D(tShade, vUv + (vec2(float(x), float(y)) - .5) * texel);
            float k = max(.0005, 1. - abs(s.z - z) / (.05 + .02 * abs(z)));
            sum += s.xyw * k; w += k;
          }
          sum /= w;
          float far = isSky ? 900. : length(p);
          vec3 ray = world * normalize(p);
          float facing = max(0., dot(ray, sunWorld));
          if (!isSky) {
            float near = 1. - smoothstep(90., 240., far), ao = mix(1., sum.x, strength * near);
            // light bounces inside a lit crease: bright and coloured ground closes less than dark stone
            vec3 lift = clamp(col * .55, 0., .55);
            col *= mix(vec3(ao), vec3(1.), lift * (1. - ao));
            col *= mix(1., mix(.56, 1., sum.y), contact);
            // the air between: thin blue over distance, and a warm glow where one looks into the sun
            float depth = 1. - exp(-far * .0011 * haze);
            col = mix(col, air, depth * .34);
            col += sunColor * (pow(facing, 8.) * .13 + pow(facing, 40.) * .2) * (1. - exp(-far * .0036 * haze));
          }
          // under water, near the camera: the red the sea took is given back, and she is lit softly from above
          if (hero.w > 0. && !isSky) {
            col *= mix(vec3(1.), vec3(1.3, 1., .9), (1. - smoothstep(5., 8., far)) * hero.w);
            vec3 spot = eye + ray * far;
            float her = (1. - smoothstep(.75, 1.7, length(spot - hero.xyz))) * hero.w;
            if (her > 0.) {
              vec2 q = spot.xz * 4.2 + spot.y * vec2(2.3, -1.9);
              q += vec2(sin(q.y * .9 + time * 1.3), sin(q.x * .8 - time * 1.1));
              float net = pow(clamp(1. - abs(sin(q.x + time * .6) + sin(q.y - time * .5)) * .62, 0., 1.), 3.);
              float top = smoothstep(-.9, .9, spot.y - hero.y);
              col *= 1. + her * (vec3(.75, .5, .36) * (.3 + .7 * top) + net * vec3(.22, .34, .36));
            }
          }
          // low mist that lies on the land and water, in drifting banks; the sea's horizon drowns in it first
          if (mist.x > 0.) {
            float L = min(far, 240.), k = ray.y / mist.z, h = clamp((eye.y - mist.y) / mist.z, -.5, 6.);
            float integ = mist.x * exp(-h) * (abs(k) > 1e-4 ? (1. - exp(min(-L * k, 1.4))) / k : L);
            vec2 q = (eye.xz + ray.xz * min(L, 26.)) * .06 + time * vec2(.045, .028);
            float bank = noise(q) * .66 + noise(q * 2.9 - time * .07) * .34;
            integ *= .2 + 2.6 * bank * bank * bank + .5 * bank;
            float f = (1. - exp(-integ)) * (isSky ? 1. - smoothstep(.02, .3, ray.y) : 1.);
            col = mix(col, mistColor + sunColor * (pow(facing, 5.) * .34), f * .9);
          }
          // the shafts: light scattered by the lit air, strongest looking toward the sun
          if (sum.z > 0.) {
            float g = .55, hg = (1. - g * g) / pow(1. + g * g - 2. * g * dot(ray, sunWorld), 1.5);
            float lit = 1. - exp(-max(0., sum.z - 2.) * .045);
            col += shaft * lit * lit * (.18 + .16 * hg) * (isSky ? .4 : 1.);
          }
          // fire and lantern light caught in the air around them (the integral of an inverse square along the view ray)
          if (fireGlow.r + fireGlow.g + fireGlow.b > 0.) {
            vec3 oc = fireAt - eye; float t0 = dot(oc, ray), h = sqrt(max(0., dot(oc, oc) - t0 * t0) + .12);
            col += fireGlow * ((atan((min(far, 80.) - t0) / h) - atan(-t0 / h)) / h) * exp(-h * .5);
          }
          // lightning: the whole air lights for a blink
          col += flash * vec3(.055, .07, .1) * (isSky ? .4 : smoothstep(6., 140., far));
          // rain in three sheets, each hidden by what stands nearer than it
          if (rain > 0.) {
            float az = atan(ray.x, -ray.z), el = ray.y / max(.25, length(ray.xz)), drops = 0.;
            for (int i = 0; i < 3; i++) {
              float fi = float(i);
              if (far < 2.5 + fi * fi * 5.) break;
              vec2 g = vec2((az + el * .14 + time * .004) * (34. + fi * 40.), el * (3.4 + fi * 3.6) + time * (8.5 - fi * 1.6));
              float lane = floor(g.x), h = hash(vec2(lane, fi * 17.));
              g.y += h * 9.3;
              float x = abs(fract(g.x) - .2 - .6 * h), y = fract(g.y);
              drops += (1. - smoothstep(.015, .075, x)) * smoothstep(0., .5, y) * (1. - smoothstep(.55, .75, y)) * step(.5, hash(vec2(lane, floor(g.y)))) * (.62 - fi * .14);
            }
            col = mix(col, vec3(.27, .34, .42) + flash * .5, clamp(drops * rain, 0., .7));
          }
          gl_FragColor = vec4(col, 1.);
        }`,
    })
  }

  override setSize(w: number, h: number) {
    const x = Math.max(1, Math.ceil(w / 2)), y = Math.max(1, Math.ceil(h / 2))
    this.shade.setSize(x, y)
    this.u.texel.value.set(1 / x, 1 / y)
  }

  /** Every frame, once the light is set. sun: toward the disc in the sky, lamp: toward the light that casts the shadows (unit) */
  feed(sun: T.Vector3 | T.Vector4, lamp: T.Vector3, color: T.Color, light: number, air: T.Color, haze: number, contact: number, frame: number) {
    const u = this.u
    u.sunWorld.value.set(sun.x, sun.y, sun.z).normalize()
    u.sunView.value.copy(lamp).transformDirection(this.camera.matrixWorldInverse)
    u.sunColor.value.copy(color).multiplyScalar(light)
    u.air.value.copy(air)
    u.haze.value = haze
    u.contact.value = contact
    u.turn.value = (frame % 8) * 0.125
  }

  override render(gl: T.WebGLRenderer, write: T.WebGLRenderTarget, read: T.WebGLRenderTarget) {
    const u = this.u, map = this.lamp.shadow.map, shaft = u.shaft.value, r = shaft.r, g = shaft.g, b = shaft.b
    u.tColor.value = read.texture
    u.tDepth.value = read.depthTexture
    u.tShade.value = this.shade.texture
    u.tSunMap.value = map?.texture ?? null
    u.sunMatrix.value.copy(this.lamp.shadow.matrix)
    if (!map) shaft.setRGB(0, 0, 0) // no shadow map drawn yet: nothing to march through
    u.unproject.value.copy(this.camera.projectionMatrixInverse)
    u.project.value.copy(this.camera.projectionMatrix)
    u.world.value.setFromMatrix4(this.camera.matrixWorld)
    u.eye.value.setFromMatrixPosition(this.camera.matrixWorld)
    u.focal.value = this.camera.projectionMatrix.elements[5] * 0.5
    this.quad.material = this.a
    const v = read.viewport
    this.shade.viewport.set(0, 0, v.z / 2, v.w / 2)
    this.shade.scissor.copy(this.shade.viewport)
    this.shade.scissorTest = read.scissorTest
    u.texel.value.set(2 / v.z, 2 / v.w)
    gl.setRenderTarget(this.shade)
    this.quad.render(gl)
    this.quad.material = this.b
    gl.setRenderTarget(this.renderToScreen ? null : write)
    this.quad.render(gl)
    shaft.setRGB(r, g, b)
  }

  override dispose() {
    this.shade.dispose()
    this.a.dispose()
    this.b.dispose()
    this.quad.dispose()
  }
}

// The film (0.30): one tone curve in place of ACES, which burns saturated colour to orange and pink. After Uchimura (Gran Turismo): a true
// straight section, so albedo reads as measured, a short toe and a soft shoulder. Half of the curve runs on the brightest channel, which
// keeps the hue of a sunset or a flame. Then a light print grade, and the sRGB curve.
export const FilmShader = {
  uniforms: {
    tDiffuse: { value: null as T.Texture | null },
    exposure: { value: 1 },
    warm: { value: 0 }, // -1 storm blue .. 1 golden hour
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float exposure, warm; varying vec2 vUv;
    vec3 curve(vec3 x) {
      const float P = 1.0, a = 1.08, m = 0.215, l = 0.38, c = 1.36;
      const float l0 = (P - m) * l / a, S0 = m + l0, S1 = m + a * l0, C2 = a * P / (P - S1);
      vec3 w0 = 1.0 - smoothstep(vec3(0.0), vec3(m), x), w2 = step(vec3(m + l0), x), w1 = 1.0 - w0 - w2;
      return m * pow(x / m, vec3(c)) * w0 + (m + a * (x - m)) * w1 + (P - (P - S1) * exp(-C2 * (x - S0) / P)) * w2;
    }
    void main() {
      vec3 c = max(texture2D(tDiffuse, vUv).rgb, 0.0) * exposure;
      float top = max(max(c.r, c.g), max(c.b, 1e-4));
      vec3 held = c / top * curve(vec3(top)).x;
      c = mix(curve(c), held, 0.45);
      // print: shadows a breath cool, highlights a breath warm, more so when the sun stands low
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c *= mix(vec3(0.965, 0.995, 1.045) + vec3(-0.01, 0.0, 0.015) * warm, vec3(1.022, 1.004, 0.972) + vec3(0.018, 0.002, -0.022) * warm, smoothstep(0.03, 0.7, l));
      c = mix(vec3(l), c, 1.09 + 0.24 * min(0.0, warm));
      c = clamp(c, 0.0, 1.0);
      gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
    }`,
}

// Last: a contrast-adaptive sharpen (after AMD's CAS), which gives back what anti-aliasing took from bark, grit and cloth, and film grain.
export const CrispShader = {
  uniforms: { tDiffuse: { value: null as T.Texture | null }, texel: { value: new T.Vector2() }, time: { value: 0 }, cell: { value: 1 }, amount: { value: 0.55 } },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 texel; uniform float time, amount, cell; varying vec2 vUv;
    void main() {
      vec3 e = texture2D(tDiffuse, vUv).rgb, b = texture2D(tDiffuse, vUv - vec2(0., texel.y)).rgb, d = texture2D(tDiffuse, vUv - vec2(texel.x, 0.)).rgb,
        f = texture2D(tDiffuse, vUv + vec2(texel.x, 0.)).rgb, h = texture2D(tDiffuse, vUv + vec2(0., texel.y)).rgb;
      vec3 lo = min(min(min(d, e), min(f, b)), h), hi = max(max(max(d, e), max(f, b)), h);
      vec3 w = sqrt(clamp(min(lo, 1. - hi) / max(hi, 1e-3), 0., 1.)) * -mix(.05, .2, amount);
      vec3 c = clamp((b * w + d * w + f * w + h * w + e) / (1. + 4. * w), 0., 1.);
      float g = fract(sin(dot((cell > 1. ? floor(gl_FragCoord.xy / cell) : gl_FragCoord.xy) + fract(time) * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - .5;
      gl_FragColor = vec4(c + g * mix(.011, .005, dot(c, vec3(.333))), 1.);
    }`,
}

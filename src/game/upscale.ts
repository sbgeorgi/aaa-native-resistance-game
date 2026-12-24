// Drawn size -> screen size: the world is drawn into the lower left part of targets that have the screen's size,
// and brought to the screen by EASU then RCAS. The method is AMD FidelityFX Super Resolution 1
// (Copyright (c) 2021 Advanced Micro Devices, Inc., MIT licence); the GLSL is written by us from the published method.
import * as T from 'three'
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js'
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

/** Shared by every screen pass: xy = drawn over target size, zw = the middle of the last drawn pixel. */
export const uFit = { value: new T.Vector4(1, 1, 1, 1) }
/** Point sprites are sized from the canvas height: drawn height over canvas height. */
export const uSprite = { value: 1 }
/** Smoke and embers are sized for 1080 lines. */
export const uSmoke = { value: 1 }
/** For the settings panel. */
export const drawnNow = { text: '' }

T.PointsMaterial.prototype.onBeforeCompile = function (shader) {
  shader.uniforms.uSprite = uSprite
  shader.vertexShader = 'uniform float uSprite;\n' + shader.vertexShader.replace('#include <fog_vertex>', 'gl_PointSize *= uSprite;\n#include <fog_vertex>')
}

const SCREEN = /\b(?:texture2D|textureLod|texture)\(\s*(?:tDiffuse|tDepth|tColor|tShade|tScene|tShape|tex2D)\s*,/g

/** Makes a full-screen shader read its screen pictures through the viewport: its vUv stays 0..1 over the picture. */
export function fitted(material: unknown) {
  const m = material as T.ShaderMaterial, s = m.fragmentShader.replace('1.0 / vec2(textureSize(tDepth, 0))', '1.0 / (vec2(textureSize(tDepth, 0)) * uFit.xy)')
  let out = '', done = 0
  for (const hit of s.matchAll(SCREEN)) {
    const from = hit.index + hit[0].length
    let end = from, depth = 0
    for (; end < s.length; end++) {
      const c = s[end]
      if (c === '(') depth++
      else if (c === ')') { if (!depth--) break } else if (c === ',' && !depth) break
    }
    out += s.slice(done, from) + ' fit(' + s.slice(from, end) + ')'
    done = end
  }
  m.fragmentShader = 'uniform vec4 uFit;\nvec2 fit(vec2 u) { return min(max(u, 0.0) * uFit.xy, uFit.zw); }\n' + out + s.slice(done)
  m.uniforms.uFit = uFit
  m.needsUpdate = true
}

const VERT = `in vec3 position; void main() { gl_Position = vec4(position.xy, 0., 1.); }`
const EASU = `// Upscaling after AMD FidelityFX Super Resolution 1, (c) 2021 Advanced Micro Devices, Inc., MIT licence
precision highp float; precision highp int;
uniform sampler2D tDiffuse; uniform vec2 drawn, out_; out vec4 color;
ivec2 top;
vec3 at(ivec2 p) { return texelFetch(tDiffuse, clamp(p, ivec2(0), top), 0).rgb; }   // never the stale pixels beside the drawn part
float lum(vec3 c) { return .5 * (c.r + c.b) + c.g; }
// how the brightness runs round one of the four middle pixels: b above, a left, m itself, c right, d below
void lean(inout vec2 dir, inout float len, float w, float b, float a, float m, float c, float d) {
  vec2 go = vec2(c - a, d - b), most = max(vec2(abs(c - m), abs(d - m)), vec2(abs(m - a), abs(m - b)));
  dir += go * w;
  vec2 one = clamp(abs(go) / max(most, vec2(1e-5)), 0., 1.);
  len += dot(one * one, vec2(w));
}
void tap(inout vec3 sum, inout float all_, vec2 off, vec2 dir, vec2 len, float lobe, float rim, vec3 c) {
  vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * len;
  float d2 = min(dot(v, v), rim), b = .4 * d2 - 1., a = lobe * d2 - 1.;
  float w = (1.5625 * b * b - .5625) * a * a;
  sum += c * w; all_ += w;
}
void main() {
  top = ivec2(drawn) - 1;
  vec2 pp = gl_FragCoord.xy * (drawn / out_) - .5; ivec2 f0 = ivec2(floor(pp)); pp -= vec2(f0);
  vec3 b = at(f0 + ivec2(0, -1)), c = at(f0 + ivec2(1, -1)), e = at(f0 + ivec2(-1, 0)), f = at(f0), g = at(f0 + ivec2(1, 0)), h = at(f0 + ivec2(2, 0)),
    i = at(f0 + ivec2(-1, 1)), j = at(f0 + ivec2(0, 1)), k = at(f0 + ivec2(1, 1)), l = at(f0 + ivec2(2, 1)), n = at(f0 + ivec2(0, 2)), o = at(f0 + ivec2(1, 2));
  float bL = lum(b), cL = lum(c), eL = lum(e), fL = lum(f), gL = lum(g), hL = lum(h), iL = lum(i), jL = lum(j), kL = lum(k), lL = lum(l), nL = lum(n), oL = lum(o);
  vec2 dir = vec2(0.); float len = 0.;
  lean(dir, len, (1. - pp.x) * (1. - pp.y), bL, eL, fL, gL, jL);
  lean(dir, len, pp.x * (1. - pp.y), cL, fL, gL, hL, kL);
  lean(dir, len, (1. - pp.x) * pp.y, fL, iL, jL, kL, nL);
  lean(dir, len, pp.x * pp.y, gL, jL, kL, lL, oL);
  float d2 = dot(dir, dir); dir = d2 < 1. / 32768. ? vec2(1., 0.) : dir * inversesqrt(d2);
  len = .5 * len; len *= len;
  float stretch = 1. / max(abs(dir.x), abs(dir.y)), lobe = .5 - .29 * len, rim = 1. / lobe;
  vec2 len2 = vec2(1. + (stretch - 1.) * len, 1. - .5 * len);
  vec3 sum = vec3(0.); float all_ = 0.;
  tap(sum, all_, vec2(0., -1.) - pp, dir, len2, lobe, rim, b); tap(sum, all_, vec2(1., -1.) - pp, dir, len2, lobe, rim, c);
  tap(sum, all_, vec2(-1., 0.) - pp, dir, len2, lobe, rim, e); tap(sum, all_, -pp, dir, len2, lobe, rim, f);
  tap(sum, all_, vec2(1., 0.) - pp, dir, len2, lobe, rim, g); tap(sum, all_, vec2(2., 0.) - pp, dir, len2, lobe, rim, h);
  tap(sum, all_, vec2(-1., 1.) - pp, dir, len2, lobe, rim, i); tap(sum, all_, vec2(0., 1.) - pp, dir, len2, lobe, rim, j);
  tap(sum, all_, vec2(1., 1.) - pp, dir, len2, lobe, rim, k); tap(sum, all_, vec2(2., 1.) - pp, dir, len2, lobe, rim, l);
  tap(sum, all_, vec2(0., 2.) - pp, dir, len2, lobe, rim, n); tap(sum, all_, vec2(1., 2.) - pp, dir, len2, lobe, rim, o);
  color = vec4(clamp(sum / all_, min(min(f, g), min(j, k)), max(max(f, g), max(j, k))), 1.);   // no halo beyond the four nearest
}`
const RCAS = `// Upscaling after AMD FidelityFX Super Resolution 1, (c) 2021 Advanced Micro Devices, Inc., MIT licence
precision highp float; precision highp int;
uniform sampler2D tDiffuse; uniform float con, time, grain, amount; out vec4 color;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(tDiffuse, 0) - 1;
  vec3 e = texelFetch(tDiffuse, p, 0).rgb, b = texelFetch(tDiffuse, max(p - ivec2(0, 1), ivec2(0)), 0).rgb, d = texelFetch(tDiffuse, max(p - ivec2(1, 0), ivec2(0)), 0).rgb,
    f = texelFetch(tDiffuse, min(p + ivec2(1, 0), top), 0).rgb, h = texelFetch(tDiffuse, min(p + ivec2(0, 1), top), 0).rgb;
  vec3 lo = min(min(b, d), min(f, h)), hi = max(max(b, d), max(f, h));
  vec3 under = min(lo, e) / (4. * hi + 1e-5), over = (1. - max(hi, e)) / (4. * lo - 4. - 1e-5), most = max(-under, over);
  float lobe = max(-.1875, min(max(most.r, max(most.g, most.b)), 0.)) * con;
  vec3 c = clamp((lobe * (b + d + f + h) + e) / (4. * lobe + 1.), 0., 1.);
  float g = fract(sin(dot(floor(gl_FragCoord.xy / grain) + fract(time) * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  color = vec4(c + amount * g * mix(.011, .005, dot(c, vec3(.333))), 1.);
}`

/** Last in the chain. At full size it is the usual sharpen; below it, EASU to a screen-size picture, then RCAS and grain. */
export class UpscalePass extends Pass {
  private half = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  private easu = new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VERT, fragmentShader: EASU, depthTest: false, depthWrite: false, uniforms: { tDiffuse: { value: null }, drawn: { value: new T.Vector2() }, out_: { value: new T.Vector2() } } })
  private rcas = new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VERT, fragmentShader: RCAS, depthTest: false, depthWrite: false, uniforms: { tDiffuse: { value: null }, con: { value: 1 }, time: { value: 0 }, grain: { value: 1 }, amount: { value: 1 } } })
  private quad = new FullScreenQuad()

  constructor(private sharp: ShaderPass) { super() }

  override setSize(w: number, h: number) {
    this.half.setSize(w, h)
    this.sharp.uniforms.cell.value = this.rcas.uniforms.grain.value = Math.max(1, h / 1080)
  }

  override render(gl: T.WebGLRenderer, write: T.WebGLRenderTarget, read: T.WebGLRenderTarget, dt: number, mask: boolean) {
    const f = uFit.value
    if (f.x >= 1 && f.y >= 1) {
      this.sharp.renderToScreen = this.renderToScreen
      this.sharp.render(gl, write, read, dt, mask)
      return
    }
    const w = this.half.width, h = this.half.height
    this.easu.uniforms.tDiffuse.value = read.texture
    this.easu.uniforms.drawn.value.set(Math.round(f.x * w), Math.round(f.y * h))
    this.easu.uniforms.out_.value.set(w, h)
    this.quad.material = this.easu
    gl.setRenderTarget(this.half)
    this.quad.render(gl)
    this.rcas.uniforms.tDiffuse.value = this.half.texture
    this.rcas.uniforms.con.value = 2 ** -(0.2 + Math.max(0, f.y - 0.6))
    this.rcas.uniforms.time.value = this.sharp.uniforms.time.value
    this.quad.material = this.rcas
    gl.setRenderTarget(this.renderToScreen ? null : write)
    this.quad.render(gl)
  }

  override dispose() {
    this.half.dispose()
    this.easu.dispose()
    this.rcas.dispose()
    this.quad.dispose()
  }
}

/** GPU time of a frame from four reused timer queries; read() gives the newest finished one in ms, or -1. */
export function gpuTimer(gl: WebGL2RenderingContext) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const queries = ext ? [0, 1, 2, 3].map(() => gl.createQuery()!) : [], busy = [false, false, false, false]
  let head = 0, open = -1
  return {
    begin() {
      // only one elapsed query may run: a measuring script may hold it
      if (!ext || busy[head] || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return
      open = head
      gl.beginQuery(ext.TIME_ELAPSED_EXT, queries[open])
    },
    end() {
      if (!ext || open < 0) return
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      busy[open] = true
      head = (open + 1) % 4
      open = -1
    },
    read() {
      let ms = -1
      if (!ext) return ms
      const broken = gl.getParameter(ext.GPU_DISJOINT_EXT)
      for (let n = 0; n < 4; n++) {
        const i = (head + n) % 4
        if (!busy[i] || !gl.getQueryParameter(queries[i], gl.QUERY_RESULT_AVAILABLE)) continue
        busy[i] = false
        if (!broken) ms = gl.getQueryParameter(queries[i], gl.QUERY_RESULT) / 1e6
      }
      return ms
    },
  }
}

import * as T from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import type { Pass } from 'three/addons/postprocessing/Pass.js'

// The art direction, painted over the finished picture: gold light, indigo shade and a contour that sits on the near side of every silhouette.
// The first four parts of the story each bring their own; the last act comes home to the first.
export const LOOKS = ['Painted', 'Oil brush', 'Storm print', 'Gilded ink', 'Natural'] as const
export type Look = (typeof LOOKS)[number]
const CHAPTERS = LOOKS.slice(0, 4)
export const storyLook = (act = 5): Look => CHAPTERS[act] ?? 'Painted'
/** What Settings offers in this act. A style chosen on an earlier journey (`now`) stays on the list. */
export const openLooks = (act = 5, now = ''): string[] => ['Story', ...LOOKS.filter((l, i) => i <= act || l === 'Natural' || l === now)]
export const lookOf = (s: { look?: string }, act?: number): Look => ((LOOKS as readonly string[]).includes(s.look ?? '') ? (s.look as Look) : storyLook(act))
type Rgb = [number, number, number]
// `dye` pulls the picture towards three inks (dark, middle, light); reds, skin and anything that glows keep their own colour
export const LOOK_PARAMS: Record<Look, { ink: number; brush: number; band: number; grade: number; dye: number; inks: [Rgb, Rgb, Rgb] } | null> = {
  Painted: { ink: 0.85, brush: 1.3, band: 0.4, grade: 1, dye: 0, inks: [[0, 0, 0], [0.5, 0.5, 0.5], [1, 1, 1]] },
  'Oil brush': { ink: 0.2, brush: 3, band: 0.45, grade: 1, dye: 0.42, inks: [[0.02, 0.14, 0.2], [0.24, 0.6, 0.54], [1, 0.94, 0.8]] }, // lagoon and cream
  'Storm print': { ink: 0.95, brush: 1.7, band: 0.75, grade: 0.6, dye: 0.8, inks: [[0.035, 0.06, 0.15], [0.3, 0.45, 0.56], [0.96, 0.93, 0.85]] }, // indigo, slate and paper
  'Gilded ink': { ink: 1, brush: 1.8, band: 0.95, grade: 1.3, dye: 0.72, inks: [[0.13, 0.03, 0.17], [0.62, 0.3, 0.26], [1, 0.85, 0.48]] }, // plum, copper and gold
  Natural: null,
}

/** How wet she is: up to where (metres above her feet) and how much (0..1). In the water at once, in a storm slowly, dry again after 25 s. */
export type Wet = { level: number; line: number }
export function wetStep(w: Wet, dt: number, depth: number, swimming: boolean, storm: boolean) {
  const line = swimming || storm ? 2.4 : depth > 0.04 ? depth + 0.12 : 0
  // wading while the upper body is still drying does not soak it again
  if (line && (line > w.line - 0.3 || w.level < 0.2)) {
    w.line = line > w.line ? line : w.level < 0.2 ? line : w.line
    w.level = Math.min(swimming || depth > 0.04 ? 1 : 0.7, Math.max(w.level, 0) + dt / (swimming || depth > 0.04 ? 0.4 : 8))
  } else w.level = Math.max(0, w.level - dt / 25)
  if (!w.level) w.line = 0
}

const vertexShader = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
// Later passes draw into the scene's own target and wipe its depth, so the distance is copied out right after the scene
const Grab = {
  uniforms: { tDepth: { value: null as T.Texture | null }, uClip: { value: new T.Vector2() } },
  vertexShader,
  fragmentShader: `uniform sampler2D tDepth; uniform vec2 uClip; varying vec2 vUv;
void main(){ float d = texture2D(tDepth, vUv).r; gl_FragColor = vec4(uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x)), 0.0, 0.0, 1.0); }`,
}
const Paint = {
  uniforms: {
    tDiffuse: { value: null as T.Texture | null }, tShape: { value: null as T.Texture | null }, uPixel: { value: new T.Vector2(1, 1) },
    uInk: { value: 0 }, uBrush: { value: 0 }, uBand: { value: 0 }, uGrade: { value: 0 }, uDye: { value: 0 }, uInks: { value: [new T.Vector3(), new T.Vector3(), new T.Vector3()] }, uScale: { value: 1 }, uHit: { value: 0 },
  },
  vertexShader,
  fragmentShader: `uniform sampler2D tDiffuse, tShape; uniform vec2 uPixel; uniform float uInk, uBrush, uBand, uGrade, uDye, uScale, uHit; uniform vec3 uInks[3]; varying vec2 vUv;
const vec3 L = vec3(0.2126, 0.7152, 0.0722);
float zAt(vec2 uv){ return texture2D(tShape, uv).r; }
float hash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+1.0), f.x), f.y); }
// the calmest of the four corners round a pixel: flat dabs of colour with firm edges
vec3 brush(vec2 uv, float r){
  vec3 best = texture2D(tDiffuse, uv).rgb; float low = 1e9;
  for (int q = 0; q < 4; q++){
    vec2 s = vec2(q == 0 || q == 2 ? -1.0 : 1.0, q < 2 ? -1.0 : 1.0); vec3 m = vec3(0), v = vec3(0);
    for (int i = 0; i < 3; i++) for (int k = 0; k < 3; k++){ vec3 c = texture2D(tDiffuse, uv + s * vec2(float(i), float(k)) * uPixel * r).rgb; m += c; v += c*c; }
    m /= 9.0; v = abs(v/9.0 - m*m); float e = v.r + v.g + v.b;
    if (e < low){ low = e; best = m; }
  }
  return best;
}
// second difference of depth over distance: silhouettes and creases ink, slopes do not
float line(vec2 uv, float z, float w){
  vec2 o = uPixel * w;
  float l = zAt(uv - vec2(o.x,0)), r = zAt(uv + vec2(o.x,0)), u = zAt(uv + vec2(0,o.y)), d = zAt(uv - vec2(0,o.y));
  float k = max(l + r - 2.0*z, u + d - 2.0*z);   // positive only: the line sits on the near side of the edge
  return smoothstep(0.020, 0.075, k / (z * 0.55 + 0.5));
}
void main(){
  vec2 px = vUv / uPixel;
  float z = zAt(vUv);
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  if (uBrush > 0.0) c = mix(c, brush(vUv, uBrush * uScale), 0.85 * smoothstep(5.0, 12.0, z));   // the hero and whoever fights them stay sharp
  float l = max(dot(c, L), 0.002);
  if (uBand > 0.0){
    float t = l * 4.0;
    float b = (floor(t) + smoothstep(0.3, 0.7, fract(t))) / 4.0;
    c *= mix(1.0, (b * 0.92 + 0.07) / l, uBand * smoothstep(0.06, 0.2, l) * (1.0 - smoothstep(80.0, 260.0, z)));   // not the sky: steps in a smooth gradient look like a broken video
  }
  l = dot(c, L);
  c = mix(c, c * vec3(0.86, 0.96, 1.18) + vec3(0.010, 0.008, 0.034), uGrade * (1.0 - smoothstep(0.04, 0.34, l)));
  // only light that is already warm turns gold; sky and sea keep their blue and gain a little turquoise
  float warm = smoothstep(-0.03, 0.10, c.r - c.b);
  c = mix(c, c * mix(vec3(0.95, 1.01, 1.03), vec3(1.10, 1.01, 0.86), warm), uGrade * smoothstep(0.45, 0.95, l));
  c = mix(vec3(dot(c, L)), c, 1.0 + 0.24 * uGrade);
  if (uDye > 0.0){
    float g = dot(c, L), top = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b));
    vec3 p = mix(mix(uInks[0], uInks[1], smoothstep(0.0, 0.45, g)), uInks[2], smoothstep(0.42, 1.0, g));
    p *= mix(1.0, clamp(g / max(dot(p, L), 0.02), 0.0, 1.6), 0.7);   // new colour, same light: night stays night
    float keep = max(smoothstep(0.05, 0.22, c.r - max(c.g, c.b)), smoothstep(0.45, 0.68, top - low) * smoothstep(0.75, 0.95, top));   // glow is bright: open water is only blue
    c = mix(c, p, uDye * (1.0 - keep));
  }
  if (uInk > 0.0){
    float w = (0.9 + 1.0 * noise(px * 0.012 / uScale)) * uScale * mix(1.0, 1.8, 1.0 - smoothstep(2.0, 14.0, z));
    float near = (1.0 - smoothstep(9.0, 30.0, z)) * smoothstep(0.5, 1.6, z);   // far foliage is all edges: ink there only makes it black
    // both widths must agree: leaves that fade out in dots would otherwise be ringed one dot at a time
    float e = min(line(vUv, z, w), line(vUv, z, 2.0 * w)) * near;
    c = mix(c, vec3(0.055, 0.030, 0.050) + c * 0.12, e * uInk);
  }
  if (uHit > 0.0) c = mix(c, mix(vec3(0.06, 0.07, 0.12), vec3(1.0, 0.86, 0.60), smoothstep(0.40, 0.46, dot(c, L))), uHit * 0.5);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,
}

/** Two passes: grab goes in right after the RenderPass (whose target must carry a depth texture), paint after the OutputPass, before FXAA so its lines are smoothed too. */
export function createLook(eye: T.PerspectiveCamera) {
  const shape = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter })
  const grab = new ShaderPass(Grab, 'none'), paint = new ShaderPass(Paint)
  const draw = grab.render.bind(grab)
  grab.needsSwap = false
  grab.setSize = (w, h) => shape.setSize(w, h)
  grab.render = (gl, _write, read, dt, mask) => {
    grab.uniforms.tDepth.value = read.depthTexture
    grab.uniforms.uClip.value.set(eye.near, eye.far)
    draw(gl, shape, read, dt, mask)
  }
  paint.uniforms.tShape.value = shape.texture
  paint.setSize = (w, h) => paint.uniforms.uPixel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h))
  const ink = new T.Vector3()
  let shown = 0, was = false, cool = 0, mixed: NonNullable<(typeof LOOK_PARAMS)[Look]> | null = null
  return {
    grab: grab as Pass,
    paint: paint as Pass,
    /** Every frame. Under water the picture wobbles and the lines would not, so they fade. `hit`: a heavy blow is landing. `slow`: the story turned a page, so the new style comes in over two seconds. */
    set(look: Look, pixelRatio: number, underwater: number, hit = false, at?: T.PerspectiveCamera, slow = false) {
      if (at) eye = at
      const p = LOOK_PARAMS[look], u = paint.uniforms
      grab.enabled = paint.enabled = !!p
      if (!p) {
        mixed = null
        return
      }
      const k = mixed && slow ? 0.03 : 1
      mixed ??= { ...p }
      for (const n of ['ink', 'brush', 'band', 'grade', 'dye'] as const) mixed[n] += (p[n] - mixed[n]) * k
      p.inks.forEach((c, i) => (u.uInks.value[i] as T.Vector3).lerp(ink.set(...c), k))
      u.uInk.value = mixed.ink * (1 - underwater)
      u.uBrush.value = mixed.brush
      u.uBand.value = mixed.band * (1 - underwater)
      u.uGrade.value = mixed.grade
      u.uDye.value = mixed.dye < 0.01 ? 0 : mixed.dye * (1 - 0.5 * underwater)
      u.uScale.value = Math.max(1, pixelRatio)
      // one short two-tone frame, falling: never held, and not again within half a second
      cool--
      if (hit && !was && cool < 0 && look === 'Gilded ink') { shown = 1; cool = 30 } else shown *= 0.8
      was = hit
      u.uHit.value = shown < 0.05 ? 0 : shown
    },
    dispose() {
      shape.dispose()
      grab.dispose()
      paint.dispose()
    },
  }
}

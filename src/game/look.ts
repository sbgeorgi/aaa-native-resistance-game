import * as T from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { dist, type Point } from './world'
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
// `dye` pulls the picture towards three inks (dark, middle, light); reds, skin and anything that glows keep their own colour.
// `dab`, `cut` and `leaf` are the hand of each style: strokes of paint, a carver's lines, gold leaf. They lie on the surfaces of the world, so they hold still when the camera moves.
type Style = { ink: number; brush: number; band: number; grade: number; dye: number; dab: number; cut: number; leaf: number; line: Rgb; inks: [Rgb, Rgb, Rgb] }
export const LOOK_PARAMS: Record<Look, Style | null> = {
  Painted: { ink: 0.85, brush: 1.3, band: 0.4, grade: 1, dye: 0, dab: 0, cut: 0, leaf: 0, line: [0.055, 0.03, 0.05], inks: [[0, 0, 0], [0.5, 0.5, 0.5], [1, 1, 1]] },
  'Oil brush': { ink: 0, brush: 2, band: 0.2, grade: 1.25, dye: 0.4, dab: 1, cut: 0, leaf: 0, line: [0.1, 0.05, 0.2], inks: [[0.2, 0.04, 0.5], [0.2, 0.36, 0.56], [1, 0.86, 0.48]] }, // violet shade, cobalt and yellow sun
  'Storm print': { ink: 1, brush: 1.7, band: 0.9, grade: 0.5, dye: 0.9, dab: 0, cut: 1, leaf: 0, line: [0.03, 0.05, 0.14], inks: [[0.035, 0.07, 0.19], [0.27, 0.42, 0.55], [0.97, 0.94, 0.86]] }, // indigo, slate and paper
  'Gilded ink': { ink: 1, brush: 1.8, band: 0.85, grade: 1, dye: 0.82, dab: 0, cut: 0, leaf: 1, line: [1, 0.74, 0.32], inks: [[0.03, 0.015, 0.075], [0.25, 0.1, 0.27], [1, 0.74, 0.34]] }, // black lacquer, plum and gold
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

// Strokes, carved lines and gold leaf lie on the world. Whatever moves through it says so in the picture's own alpha (0.99, which nobody can see):
// every skinned body does by itself, ships, fish and flocks by `moving`
const chunk = T.ShaderChunk
if (!chunk.common.includes('vMoves')) {
  chunk.common += '\nvarying float vMoves;\n'
  chunk.project_vertex += '\n#if defined(USE_SKINNING) || defined(MOVES)\nvMoves = 1.0;\n#else\nvMoves = 0.0;\n#endif\n'
  chunk.opaque_fragment = chunk.opaque_fragment.replace('diffuseColor.a = 1.0;', 'diffuseColor.a = 1.0 - 0.01 * vMoves;')
}
const twins = new WeakMap<T.Material, T.Material>()   // a model's material may also be on scenery that stands still, so models get a tagged copy
const twin = (m: T.Material) => {
  let copy = twins.get(m)
  if (!copy) {
    copy = moving(m.clone())
    copy.onBeforeCompile = m.onBeforeCompile
    copy.customProgramCacheKey = m.customProgramCacheKey
    twins.set(m, copy).set(copy, copy)
  }
  return copy
}
export function moving<M extends T.Object3D | T.Material>(it: M) {
  if (it instanceof T.Material) ((it as T.Material & { defines?: Record<string, unknown> }).defines ??= {}).MOVES = ''
  else it.traverse((o) => { if (o instanceof T.Mesh) o.material = Array.isArray(o.material) ? o.material.map(twin) : twin(o.material) })
  return it
}

const vertexShader = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
// Later passes draw into the scene's own target and wipe its depth, so the distance is copied out right after the scene
const Grab = {
  uniforms: { tDepth: { value: null as T.Texture | null }, tScene: { value: null as T.Texture | null }, uClip: { value: new T.Vector2() }, uTime: { value: 0 }, uUnderwater: { value: 0 } },
  vertexShader,
  fragmentShader: `uniform sampler2D tDepth, tScene; uniform vec2 uClip; uniform float uTime, uUnderwater; varying vec2 vUv;
void main(){
  // bent like the picture under water (the shimmer in the atmosphere pass), so the lines stay on their edges
  vec2 uv = vUv; uv.x += sin(uv.y * 22.0 + uTime * 2.4) * 0.0028 * uUnderwater; uv.y += cos(uv.x * 19.0 + uTime * 2.0) * 0.0022 * uUnderwater;
  float own = texture2D(tDepth, uv).r, d = own; vec2 o = 1.0 / vec2(textureSize(tDepth, 0));
  for (int i = -1; i < 2; i++) for (int k = -1; k < 2; k++) d = min(d, texture2D(tDepth, uv + vec2(float(i), float(k)) * o).r);
  float z = uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x));
  // a tree that is dotted away right before the camera counts as whole, or every dot would get its own contour
  if (z > 4.5) z = uClip.x * uClip.y / (uClip.y - own * (uClip.y - uClip.x));
  float a = texture2D(tScene, uv).a;
  gl_FragColor = vec4(floor(z), a < 0.9 ? 0.0 : clamp((1.0 - a) * 100.0, 0.0, 1.0), fract(z), 1.0);   // metres and the rest apart: half a float rounds to 3 cm at sea
}`,
}
const BODIES = 8
const Paint = {
  uniforms: {
    tDiffuse: { value: null as T.Texture | null }, tShape: { value: null as T.Texture | null }, uPixel: { value: new T.Vector2(1, 1) },
    uInk: { value: 0 }, uBrush: { value: 0 }, uBand: { value: 0 }, uGrade: { value: 0 }, uDye: { value: 0 }, uDab: { value: 0 }, uCut: { value: 0 }, uLeaf: { value: 0 }, uLine: { value: new T.Vector3() },
    uRay: { value: new T.Matrix4() }, uEye: { value: new T.Matrix4() }, uBody: { value: Array.from({ length: BODIES }, () => new T.Vector4()) }, uFloat: { value: 0 }, uDeep: { value: 0 },
    uInks: { value: [new T.Vector3(), new T.Vector3(), new T.Vector3()] }, uScale: { value: 1 }, uHit: { value: 0 },
  },
  vertexShader,
  fragmentShader: `uniform sampler2D tDiffuse, tShape; uniform vec2 uPixel; uniform float uInk, uBrush, uBand, uGrade, uDye, uDab, uCut, uLeaf, uScale, uHit; uniform vec3 uInks[3], uLine; uniform mat4 uRay, uEye; uniform vec4 uBody[${BODIES}]; uniform float uFloat, uDeep; varying vec2 vUv;
const vec3 L = vec3(0.2126, 0.7152, 0.0722);
float zAt(vec2 uv){ vec3 s = textureLod(tShape, uv, 0.0).rgb; return s.r + s.b; }   // Lod: a branch with plain reads in it would run for every style
float hash(vec2 p){ p = fract(mod(p, 289.0) * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+1.0), f.x), f.y); }
// the calmest of the four corners round a pixel: flat dabs of colour with firm edges
// the corners share their middle row and column, so 25 reads do the work of 36
void calmest(vec3 m, vec3 v, inout vec3 best, inout float low){ m /= 9.0; v = abs(v/9.0 - m*m); float e = v.r + v.g + v.b; if (e < low){ low = e; best = m; } }
vec3 brush(vec2 uv, float r){
  vec3 m0 = vec3(0), m1 = vec3(0), m2 = vec3(0), m3 = vec3(0), v0 = vec3(0), v1 = vec3(0), v2 = vec3(0), v3 = vec3(0);
  for (int i = -2; i < 3; i++) for (int k = -2; k < 3; k++){
    vec3 c = textureLod(tDiffuse, uv + vec2(float(i), float(k)) * uPixel * r, 0.0).rgb, cc = c*c;
    if (i <= 0 && k <= 0){ m0 += c; v0 += cc; }
    if (i >= 0 && k <= 0){ m1 += c; v1 += cc; }
    if (i <= 0 && k >= 0){ m2 += c; v2 += cc; }
    if (i >= 0 && k >= 0){ m3 += c; v3 += cc; }
  }
  vec3 best = m0; float low = 1e9;
  calmest(m0, v0, best, low); calmest(m1, v1, best, low); calmest(m2, v2, best, low); calmest(m3, v3, best, low);
  return best;
}
// second difference of depth over distance: silhouettes and creases ink, slopes do not
float line(vec2 uv, float z, float w){
  vec2 o = uPixel * w;
  float l = zAt(uv - vec2(o.x,0)), r = zAt(uv + vec2(o.x,0)), u = zAt(uv + vec2(0,o.y)), d = zAt(uv - vec2(0,o.y));
  float k = max(l + r - 2.0*z, u + d - 2.0*z);   // positive only: the line sits on the near side of the edge
  return smoothstep(0.020, 0.075, k / (z * 0.55 + 0.5));
}
// one layer of overlapping dabs, one to a square: xy = way from the middle of the topmost one (long axis x), z = its own number, w = 0 in the middle to 1 at the rim
vec2 mid;   // from here to the middle of that dab
vec4 dabs(vec2 p, float len){
  vec2 cell = floor(p); vec4 top = vec4(0.0, 0.0, 0.5, 1.0); float over = -1.0;
  for (int i = -1; i < 2; i++) for (int k = -1; k < 2; k++){
    vec2 g = cell + vec2(float(i), float(k)); float h = hash(g + 0.5), n = hash(g + 31.5);
    vec2 d = p - g - 0.5 - 0.7 * (vec2(h, n) - 0.5), to = -d;
    float a = 5.0 * noise(g * 0.13) + 0.5 * (n - 0.5); d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
    float e = length(d * vec2(1.0 / len, 1.0)) / 0.56;
    if (e < 1.0 && n > over){ over = n; top = vec4(d, h, e); mid = to; }
  }
  return top;
}
vec3 rayAt(vec2 uv){ vec3 r = (uRay * vec4(uv * 2.0 - 1.0, 1.0, 1.0)).xyz; return mat3(uEye) * (r / -r.z); }
// how far the surface goes per pixel this way, measured over a few pixels on the flatter side: depth is too coarse to compare two neighbours
vec3 slope(vec3 here, float z, vec2 o){
  o *= 8.0 * uScale; vec2 p = vUv + o * uPixel, m = vUv - o * uPixel; float a = zAt(p), b = zAt(m);
  bool on = m != clamp(m, 0.0, 1.0) || (p == clamp(p, 0.0, 1.0) && abs(a - z) < abs(b - z));   // never past the edge of the screen
  return (on ? rayAt(p) * a - here : here - rayAt(m) * b) / (8.0 * uScale);
}
void main(){
  vec2 px = vUv / uPixel;
  float z = zAt(vUv), still = 1.0 - textureLod(tShape, vUv, 0.0).g;
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float soft = uBrush > 0.0 ? 0.85 * smoothstep(5.0, 12.0, z) * mix(1.0, still, uDab) : 0.0;   // the hero and whoever fights them stay sharp
  if (soft > 0.0) c = mix(c, brush(vUv, uBrush * uScale), soft);
  // where this pixel lies in the world, laid flat on the wall, the floor or the sky it belongs to
  vec3 ray = rayAt(vUv);
  bool sky = z > 160.0;   // or so far off that it is painted with the sky
  vec3 at = uEye[3].xyz + ray * z, ax = slope(ray * z, z, vec2(1, 0)), ay = slope(ray * z, z, vec2(0, 1)), n = abs(cross(ax, ay));
  bool level = n.y > max(n.x, n.z), side = n.x > n.z;
  vec2 q = sky ? ray.xz / (abs(ray.y) + 0.4 * length(ray)) * 24.0 : level ? at.xz : side ? at.zy : at.xy;
  float far = log2(clamp(sky ? 9.0 : z * length(ray), 3.0, 160.0) / 9.0), size = exp2(floor(far)), blend = smoothstep(0.7, 1.0, fract(far));   // twice as far, twice as large: marks keep their size on the page
  float hand = uDab + uCut + uLeaf > 0.0 ? 1.0 - uDeep * smoothstep(8.0, 34.0, z) : 0.0; hand *= still;   // lost in the haze under water; nothing slides over a body that moves through the marks
  if (hand > 0.0) for (int i = 0; i < ${BODIES}; i++) if (at.y > uBody[i].y + 0.07 + (i == 0 && uFloat > 0.5 ? 0.12 : 0.8) * distance(at.xz, uBody[i].xz) && at.y < uBody[i].y + 3.0 * uBody[i].w + 0.4) hand *= smoothstep(uBody[i].w * 0.85, uBody[i].w, distance(at.xz, uBody[i].xz));
  vec2 qx = sky ? dFdx(q) : level ? ax.xz : side ? ax.zy : ax.xy, qy = sky ? dFdy(q) : level ? ay.xz : side ? ay.zy : ay.xy;
  float flat_ = level && !sky ? 0.45 + 0.55 * smoothstep(10.0, 40.0, z) : 1.0;   // on near ground and shallows full dabs read as pebbles
  if (uDab > 0.0){
    if (level && !sky && abs(at.y) < 2.5) hand *= 1.0 - 0.7 * smoothstep(14.0, 55.0, z) * smoothstep(0.02, 0.12, c.b - c.r);   // open water some way off: strokes all over it read as fish scales
    // dabs of paint, long and overlapping; the sky takes broad level ones
    float s = size * (sky ? 3.0 : 0.3);
    if (blend > hash(floor(q / s / 2.0) + 3.0)) s *= 2.0;
    vec4 d = dabs(q / s, 2.1);
    float off = sky ? 1.0 : smoothstep(60.0, 155.0, z), k = uDab * hand * mix(1.0, 0.3, off),   // the far sea meets the sky without a seam
       bristle = noise(vec2(d.x * 2.5, d.y * 17.0) + d.z * 90.0) - 0.5, up = smoothstep(0.6, 0.95, d.w) * sign(d.y);
    // one load of paint to a dab: the colour at its middle, unless something else stands there
    float area = qx.x * qy.y - qx.y * qy.x; vec2 to = mid * s;
    to = abs(area) < 1e-9 ? vec2(0.0) : vec2(qy.y * to.x - qy.x * to.y, qx.x * to.y - qx.y * to.x) / area;
    vec2 there = vUv + to * uPixel;
    float calm = 1.0 - smoothstep(0.1, 0.22, c.r - max(c.g, c.b));   // danger is drawn in red on the ground: never painted over
    for (int i = 1; i < ${BODIES}; i++) calm *= mix(0.35, 1.0, smoothstep(1.5, 4.5, distance(at.xz, uBody[i].xz)));
    if (length(to) < 90.0 * uScale && d.w < 1.0){
      vec3 load = brush(there, uBrush * uScale);
      calm *= (1.0 - smoothstep(0.1, 0.24, length(load - c))) * (1.0 - smoothstep(0.85, 1.0, c.r) * smoothstep(0.2, 0.4, c.r - c.b));   // nor across a hard edge, nor over fire
      c = mix(c, load, 0.85 * flat_ * (sky ? 1.0 : 1.0 - 0.65 * off) * uDab * hand * calm * step(abs(zAt(there) - z), 0.12 * z + 0.2));
    }
    // each is a little bluer, rosier or lighter than its neighbour, and its ridge catches the light
    float warm = smoothstep(-0.08, 0.08, c.r - c.b), pale = smoothstep(0.45, 0.8, dot(c, L)), hue = smoothstep(0.2, 0.8, fract(d.z * 13.0));   // pale sand stays rosy and pale water blue, or the shore is lost
    k *= (1.0 - 0.5 * pale) * flat_;
    c *= 1.0 + k * (0.36 * (d.z - 0.5) + 0.26 * bristle + 0.16 * up);
    c += k * dot(c, L) * mix(vec3(-0.06, 0.0, 0.15), vec3(0.18, 0.02, -0.06), mix(hue, mix(0.25 * hue, 0.75 + 0.25 * hue, warm), pale));
  }
  float l = max(dot(c, L), 0.002);
  if (uBand > 0.0){
    float t = l * 4.0;
    float b = (floor(t) + smoothstep(0.3, 0.7, fract(t))) / 4.0;
    c *= mix(1.0, (b * 0.92 + 0.07) / l, uBand * smoothstep(0.06, 0.2, l) * (1.0 - smoothstep(80.0, 260.0, z)));   // not the sky: steps in a smooth gradient look like a broken video
  }
  l = dot(c, L);
  bool shallow = level && uLeaf > 0.0 && abs(at.y) < 0.2;
  float cool = sky ? 0.0 : smoothstep(shallow ? -0.16 : 0.02, shallow ? 0.06 : 0.2, c.b - c.r) * (1.0 - smoothstep(60.0, 160.0, z));   // open water, before the light is graded
  c = mix(c, c * vec3(0.86, 0.96, 1.18) + vec3(0.010, 0.008, 0.034), uGrade * (1.0 - smoothstep(0.04, 0.34, l)));
  // only light that is already warm turns gold; sky and sea keep their blue and gain a little turquoise
  float warm = smoothstep(-0.03, 0.10, c.r - c.b);
  c = mix(c, c * mix(vec3(0.95, 1.01, 1.03), vec3(1.10, 1.01, 0.86), warm), uGrade * smoothstep(0.45, 0.95, l));
  c = mix(vec3(dot(c, L)), c, 1.0 + 0.24 * uGrade);
  if (uDye > 0.0){
    float g = dot(c, L), top = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b));
    vec3 p = mix(mix(uInks[0], uInks[1], smoothstep(0.0, 0.45, g)), uInks[2], smoothstep(0.42, 1.0, g));
    p *= (1.0 - 0.18 * uLeaf) * mix(1.0, clamp(g / max(dot(p, L), 0.02), 0.0, 1.6), 0.7 + 0.25 * uLeaf * (1.0 - smoothstep(0.05, 0.25, g)));   // new colour, same light: night stays night
    float keep = max(smoothstep(0.12, 0.28, c.r - max(c.g, c.b)), smoothstep(0.45, 0.68, top - low) * smoothstep(0.75, 0.95, top));   // glow is bright: open water is only blue
    keep *= 1.0 - min(1.0, uLeaf + uCut) * cool * step(8.0, z);
    p = mix(p, dot(p, L) * vec3(0.85, 0.8, 1.35), 0.7 * cool * uLeaf);   // silver sea beside golden sand
    c = mix(c, p, uDye * (1.0 - keep) * mix(mix(0.68, 0.45, uLeaf), 1.0, still) * (1.0 - 0.7 * cool * uDab * (1.0 - uDeep)) * mix(1.0, mix(0.7, 1.0, smoothstep(0.03, 0.2, g)), uLeaf));
    hand *= 1.0 - keep;
  }
  l = dot(c, L);
  if (uCut > 0.0){
    // the block is carved: the darker the shade, the wider the line of ink left standing
    float u = dot(q, vec2(0.55, 0.83)) * 13.0, du = 13.0 * (abs(dot(qx, vec2(0.55, 0.83))) + abs(dot(qy, vec2(0.55, 0.83)))), shade = 0.85 * (1.0 - smoothstep(0.12, 0.5, l)), on = 0.0, ink = 0.0;
    for (int o = 1; o < 3; o++){   // two sizes of line, one fading into the other with distance
      float s = size * float(o), w = du / s, t = abs(fract(u / s + 1.6 * noise(q / s * 1.3)) - 0.5) * 2.0, much = (o == 1 ? 1.0 - blend : blend) * (1.0 - smoothstep(0.2, 0.45, w));
      much *= smoothstep(0.42, 0.62, noise(vec2(dot(q, vec2(0.83, -0.55)) / s * 3.0, u / s * 0.9))) * smoothstep(0.3, 0.65, noise(q / s * 0.5));   // short gouges: endless stripes read as corrugated iron
      on += much; ink += much * smoothstep(1.0 - shade - w, 1.0 - shade + w, t);
    }
    c += (level ? 0.34 : 0.8) * uCut * hand * (sky ? 0.0 : 1.0) * (ink * uInks[0] + (on - ink) * c * 1.25 - on * c);
    c *= 1.0 - uCut * 0.06 * noise(px / uScale * vec2(0.7, 0.16)) - uCut * 0.06 * hash(floor(px / uScale));   // paper
  }
  if (uLeaf > 0.0){
    // gold leaf where the light falls, laid in square sheets like a folding screen, each tilted its own way so they flash in turn as you walk
    float s = size * (sky ? 7.0 : 0.6), e = size;
    if (blend > hash(floor(q / s / 2.0) + 3.0)) s *= 2.0;
    if (blend > hash(floor(q / e / 2.0) + 5.0)) e *= 2.0;
    vec2 p = q / s + 0.45 * noise(q / s * 2.0), f = abs(fract(p) - 0.5); float h = hash(floor(p) + 7.5);
    float tilt = fract(h * 17.0 + dot(normalize(ray), vec3(2.0, 3.0, 2.5))), flash = pow(1.0 - abs(tilt * 2.0 - 1.0), 6.0), seam = smoothstep(0.44, 0.5, max(f.x, f.y));
    float sheet = smoothstep(0.42, 0.7, l + 0.14 * (h - 0.5)) * (sky ? 0.6 : 1.0) * (1.0 - 0.8 * cool);
    c = mix(c, vec3(1.0, 0.74, 0.34) * (0.36 + 0.66 * l) * (0.96 + 0.08 * h - (sky ? 0.02 : 0.03) * seam) + 0.2 * flash * (sky ? 0.2 : 1.0), 0.66 * uLeaf * hand * sheet);
    vec2 g = q / e * 7.0; float dust = hash(floor(g));   // and dust of it in the dark
    if (!sky) c += uLeaf * hand * vec3(1.0, 0.72, 0.3) * step(0.988, dust) * (1.0 - smoothstep(0.1, 0.32, length(fract(g) - 0.5))) * 0.6;
  }
  if (uInk > 0.0){
    float w = (0.9 + 1.0 * noise(px * 0.012 / uScale)) * uScale * mix(1.0, 1.8, 1.0 - smoothstep(2.0, 14.0, z));
    float near = (1.0 - smoothstep(mix(9.0, 6.0, still), mix(30.0, 22.0, still), z)) * smoothstep(0.5, 1.6, z);   // far foliage is all edges: ink there only makes it black
    // both widths must agree: leaves that fade out in dots would otherwise be ringed one dot at a time
    float e = min(line(vUv, z, w), line(vUv, z, 2.0 * w)) * near;
    // leaves and blades have open air on several sides, and a ring round each is noise. Bodies keep their line
    if (e > 0.0 && still > 0.5) {
      vec2 o = uPixel * 8.0 * uScale; float behind = z * 1.01 + 0.08;
      float open = step(behind, zAt(vUv - vec2(o.x, 0))) + step(behind, zAt(vUv + vec2(o.x, 0))) + step(behind, zAt(vUv - vec2(0, o.y))) + step(behind, zAt(vUv + vec2(0, o.y)));
      e *= (1.0 - 0.85 * smoothstep(0.0, 2.0, open)) * (1.0 - 0.45 * uLeaf);
    }
    c = mix(c, uLine + c * 0.12, e * uInk);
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
    grab.uniforms.tScene.value = read.texture
    grab.uniforms.uClip.value.set(eye.near, eye.far)
    shape.viewport.copy(read.viewport)
    shape.scissor.copy(read.scissor)
    shape.scissorTest = read.scissorTest
    draw(gl, shape, read, dt, mask)
  }
  paint.uniforms.tShape.value = shape.texture
  paint.setSize = (w, h) => paint.uniforms.uPixel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h))
  const ink = new T.Vector3(), marks = ['ink', 'brush', 'band', 'grade', 'dye', 'dab', 'cut', 'leaf'] as const
  let shown = 0, was = false, cool = 0, mixed: Style | null = null
  return {
    grab: grab as Pass,
    paint: paint as Pass,
    /** Every frame. Under water every style is a little softer. `hit`: a heavy blow is landing. `slow`: the story turned a page, so the new style comes in over two seconds. */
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
      for (const n of marks) mixed[n] += (p[n] - mixed[n]) * k
      p.inks.forEach((c, i) => (u.uInks.value[i] as T.Vector3).lerp(ink.set(...c), k))
      ;(u.uLine.value as T.Vector3).lerp(ink.set(...p.line), k)
      for (const [name, n] of [['uDab', mixed.dab], ['uCut', mixed.cut], ['uLeaf', mixed.leaf]] as const) u[name].value = n < 0.01 ? 0 : n * (1 - 0.3 * underwater)
      eye.updateMatrixWorld()   // or the marks trail one frame behind the picture
      u.uRay.value.copy(eye.projectionMatrixInverse)
      u.uEye.value.copy(eye.matrixWorld)
      u.uInk.value = mixed.ink * (1 - 0.3 * underwater)
      u.uDeep.value = underwater
      u.uBrush.value = mixed.brush
      u.uBand.value = mixed.band * (1 - underwater)
      u.uGrade.value = mixed.grade
      u.uDye.value = mixed.dye < 0.01 ? 0 : mixed.dye * (1 - 0.25 * underwater)
      u.uScale.value = pixelRatio // size of the marks, from the engine: drawn lines over 1080
      // one short two-tone frame, falling: never held, and not again within half a second
      cool--
      if (hit && !was && cool < 0 && look === 'Gilded ink') { shown = 1; cool = 30 } else shown *= 0.8
      was = hit
      u.uHit.value = shown < 0.05 ? 0 : shown
    },
    /** The clock and strength of the shimmer under water, shared with the pass that draws it. */
    wave(u: { uTime: T.IUniform; uUnderwater: T.IUniform }) {
      grab.uniforms.uTime = u.uTime
      grab.uniforms.uUnderwater = u.uUnderwater
    },
    /** Room round her and the nearest foes: what they hold is not skinned, and the ground under a fight stays calm. */
    around(hero: Point & { y: number; swimming: boolean }, foes: readonly (Point & { boss: boolean; hp: number; y?: number })[], floor: (p: Point) => number) {
      const b = paint.uniforms.uBody.value as T.Vector4[]
      b[0].set(hero.x, hero.swimming ? (hero.y < -1.2 ? hero.y - 0.8 : 0) : hero.y, hero.z, hero.swimming ? 1.3 : 0.75)
      paint.uniforms.uFloat.value = +hero.swimming
      const near = foes.filter((m) => m.hp > 0).sort((a, b) => dist(a, hero) - dist(b, hero))
      for (let i = 1; i < BODIES; i++) {
        const m = near[i - 1]
        if (m) b[i].set(m.x, m.y ?? floor(m), m.z, m.boss ? 2.2 : 0.8)
        else b[i].set(1e6, -1e4, 1e6, 1)
      }
    },
    dispose() {
      shape.dispose()
      grab.dispose()
      paint.dispose()
    },
  }
}

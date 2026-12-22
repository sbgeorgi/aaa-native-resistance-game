// The light field (after the loop run). Every torch of a temple is baked once into a half-float map of the floor, walls
// blocking it. Materials read colour and gradient, which gives a dominant light direction per pixel: dozens of flames light
// normal maps, wet stone, props and people for five texture reads, with a constant light count (no recompiles).
//
// Wiring: assets.ts patches loaded materials once (fieldLit); patch any other temple material the same way. Below ground call
// useField(field), then every frame set glow.uNow and glow.uHero; glow.uCut = 1 lets `cut` materials dissolve between camera
// and hero. useField(null) above ground.
import * as T from 'three'
import { D, OX, OZ, PIT, SOLID, W, type Plan } from '../dungeon-plan'
import type { DepthTheme } from './themes'

const empty = new T.DataTexture(new Uint16Array(4), 1, 1, T.RGBAFormat, T.HalfFloatType)
empty.needsUpdate = true
export const glow = {
  uField: { value: empty as T.Texture },
  uBox: { value: new T.Vector4(0, 0, 1, 1) }, // x0, z0, 1/width, 1/depth in metres
  uFieldOn: { value: 0 },
  uGain: { value: 1.45 },
  uNow: { value: 0 },
  uHero: { value: new T.Vector3() },
  uCut: { value: 0 },
  uRim: { value: new T.Color(0) },
}

const PARS = /* glsl */ `
uniform sampler2D uField; uniform vec4 uBox; uniform float uFieldOn; uniform float uGain; uniform float uNow; uniform vec3 uHero; uniform float uCut; uniform vec3 uRim;
#ifndef FIELD_RISE
#define FIELD_RISE 1.
#endif
`
const LIT = /* glsl */ `#include <lights_fragment_maps>
#if defined( RE_Direct ) && defined( RE_IndirectDiffuse )
if (uFieldOn > .5) {
  vec3 fw = cameraPosition + (-vViewPosition) * mat3(viewMatrix);
  vec3 fn = inverseTransformDirection(normal, viewMatrix);
  vec2 fp = (fw.xz + fn.xz * .5 - uBox.xy) * uBox.zw, fe = .85 * uBox.zw;
  vec3 fc = texture2D(uField, fp).rgb;
  const vec3 LW = vec3(.2126, .7152, .0722);
  float l0 = dot(fc, LW);
  float gx = dot(texture2D(uField, fp + vec2(fe.x, 0.)).rgb - texture2D(uField, fp - vec2(fe.x, 0.)).rgb, LW);
  float gz = dot(texture2D(uField, fp + vec2(0., fe.y)).rgb - texture2D(uField, fp - vec2(0., fe.y)).rgb, LW);
  vec3 fl = normalize(vec3(gx, 0., gz) / (l0 + .02) * 1.7 + vec3(0., .6, 0.));
  float flick = .93 + .07 * sin(uNow * 11. + fw.x * .7) * sin(uNow * 7.3 + fw.z * .9);
  vec3 lit = fc * uGain * flick * (FIELD_RISE);
  directLight.direction = normalize((viewMatrix * vec4(fl, 0.)).xyz);
  directLight.color = lit * 1.9;
  directLight.visible = true;
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  irradiance += lit * .7;
  // people, beasts and loot keep a bright edge against the dark stone behind them
  #ifndef FIELD_STONE
    irradiance += lit * 1.15 + uRim * .4;
    reflectedLight.directSpecular += (uRim * .16 + lit * .14) * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 2.5);
  #endif
  #if defined( RE_IndirectSpecular )
    radiance *= clamp(.08 + l0 * uGain * .55 * (FIELD_RISE), 0., 1.25);
    iblIrradiance *= clamp(.2 + l0 * uGain, 0., 1.4);
  #endif
}
#endif`
// Stone between the camera and the hero dissolves in a soft circle (third-person radius)
const CUT = /* glsl */ `#include <clipping_planes_fragment>
if (uCut > .5) {
  vec3 hv = (viewMatrix * vec4(uHero, 1.)).xyz, cf = -vViewPosition;
  float hl = length(hv), al = dot(cf, hv / hl), lat = length(cf - hv / hl * al);
  if (al < hl - .8 && smoothstep(1.6, .7, lat) > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))) discard;
}`

type Shader = Parameters<T.Material['onBeforeCompile']>[0]
export function lit(shader: Shader, cut = false) {
  Object.assign(shader.uniforms, glow)
  if (shader.fragmentShader.includes('uniform sampler2D uField')) return // fieldLit on a stone material: already lit
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS).replace('#include <lights_fragment_maps>', LIT)
  if (cut) shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', CUT)
}
const done = new WeakSet<T.Material>() // not userData: clone() copies that but drops the hook
/** Gives a standard material and its later clones the temple's light, once; nothing visible while the field is off. */
export function fieldLit<M extends T.Material>(mat: M, cut = false): M {
  if (done.has(mat)) return mat
  done.add(mat)
  const prior = mat.onBeforeCompile, key = mat.customProgramCacheKey(), clone = mat.clone
  const own: T.Material['onBeforeCompile'] = (shader, gl) => { prior.call(mat, shader, gl); lit(shader, cut) }
  mat.onBeforeCompile = own
  // a hook set over ours must not share the plain field program
  mat.customProgramCacheKey = () => key + (mat.onBeforeCompile === own ? '' : String(mat.onBeforeCompile)) + (cut ? '|fieldC' : '|field')
  // Material.clone() drops shader hooks: actors clone theirs for the hurt flash
  mat.clone = function (this: T.Material) { return fieldLit(clone.call(this), cut) } as typeof mat.clone
  mat.needsUpdate = true
  return mat
}

export type Lamp = { x: number; y: number; z: number; color: T.Color; power: number }
export type Field = { map: T.DataTexture; box: T.Vector4; rim: T.Color; lamps: Lamp[]; dispose(): void }
export type FieldPlan = Pick<Plan, 'grid' | 'high' | 'torches' | 'pillars'> & Partial<Pick<Plan, 'boss' | 'font' | 'altar'>>

const TORCH = { wall: [1.1, 10.5], brazier: [1.6, 14], candles: [0.45, 5] } as const // [power, range]
const RES = 0.5 // metres per texel

/** Bakes the temple's flames; call once per temple entry. Only lit torches count. */
export function bakeField(plan: FieldPlan, theme: DepthTheme): Field {
  const { grid } = plan
  let i0 = W, i1 = 0, k0 = D, k1 = 0
  for (let k = 0; k < D; k++) for (let i = 0; i < W; i++) if (grid[k * W + i] !== SOLID) {
    if (i < i0) i0 = i
    if (i > i1) i1 = i
    if (k < k0) k0 = k
    if (k > k1) k1 = k
  }
  if (i1 < i0) i0 = i1 = k0 = k1 = 0
  i0 -= 2; k0 -= 2; i1 += 3; k1 += 3
  const x0 = OX + i0, z0 = OZ + k0, w = (i1 - i0) / RES, h = (k1 - k0) / RES,
    acc = new Float32Array(w * h * 4),
    solid = (x: number, z: number) => {
      const i = Math.floor(x - OX), k = Math.floor(z - OZ)
      return i < 0 || k < 0 || i >= W || k >= D || grid[k * W + i] === SOLID
    },
    floorAt = (x: number, z: number) => plan.high[Math.floor(z - OZ) * W + Math.floor(x - OX)] || 0
  type Source = { x: number; y: number; z: number; color: number; power: number; range: number; soft: number; warm: number }
  const sources: Source[] = plan.torches.filter((t) => t.lit).map((t) => ({ x: t.x, y: t.y, z: t.z, color: theme.fire, power: TORCH[t.kind][0] * theme.power, range: TORCH[t.kind][1], soft: 0.13, warm: 0.3 }))
  const shaft = (p: { x: number; z: number } | undefined, color: number, power: number, range: number) => {
    if (p) sources.push({ x: p.x, y: floorAt(p.x, p.z) + 4, z: p.z, color, power, range, soft: 0.05, warm: 0.08 })
  }
  shaft(plan.boss, theme.moon, 1.3, 13)
  shaft(plan.font, theme.moon, 0.9, 8)
  shaft(plan.altar, theme.accent, 0.8, 9)
  // the drop under a lava temple glows: one source per 4 x 4 patch of pit
  if (theme.lava) for (let k = k0 + 2; k < k1; k += 4) for (let i = i0 + 2; i < i1; i += 4)
    if (grid[k * W + i] === PIT) sources.push({ x: OX + i + 0.5, y: plan.high[k * W + i] - 2, z: OZ + k + 0.5, color: 0xff4a10, power: 0.7 * theme.lava, range: 8, soft: 0.13, warm: 0 })

  const c = new T.Color(), white = new T.Color(1, 0.8, 0.58)
  for (const t of sources) {
    c.setHex(t.color).lerp(white, t.warm)
    const R = t.range, peak = t.power * 2.5
    for (let v = Math.max(0, Math.floor((t.z - R - z0) / RES)); v < Math.min(h, (t.z + R - z0) / RES); v++)
      for (let u = Math.max(0, Math.floor((t.x - R - x0) / RES)); u < Math.min(w, (t.x + R - x0) / RES); u++) {
        const x = x0 + (u + 0.5) * RES, z = z0 + (v + 0.5) * RES, dx = x - t.x, dz = z - t.z, d2 = dx * dx + dz * dz
        if (d2 >= R * R) continue
        const n = Math.ceil(Math.sqrt(d2) / 0.7)
        let blocked = 0
        for (let s = 1; s < n && blocked < 2; s++) if (solid(t.x + (dx * s) / n, t.z + (dz * s) / n)) blocked++
        if (blocked > 1) continue
        const edge = 1 - d2 / (R * R), f = ((peak * edge * edge) / (1 + d2 * t.soft)) * (blocked ? 0.6 : 1), q = (v * w + u) * 4
        acc[q] += c.r * f
        acc[q + 1] += c.g * f
        acc[q + 2] += c.b * f
      }
  }
  // alpha: contact shade, 0 against a wall or a column, 1 in the open
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const x = x0 + (u + 0.5) * RES, z = z0 + (v + 0.5) * RES, q = (v * w + u) * 4
    if (solid(x, z)) continue
    let d = 9
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if ((!a && !b) || !solid(x + a, z + b)) continue
      const cx = Math.floor(x - OX) + OX + a, cz = Math.floor(z - OZ) + OZ + b
      d = Math.min(d, Math.hypot(Math.max(cx - x, 0, x - cx - 1), Math.max(cz - z, 0, z - cz - 1)))
    }
    for (const p of plan.pillars) d = Math.min(d, Math.hypot(p.x - x, p.z - z) - 0.7 * p.s)
    acc[q + 3] = Math.max(0, Math.min(1, d / 1.1))
  }
  const half = new Uint16Array(acc.length)
  for (let q = 0; q < acc.length; q++) half[q] = T.DataUtils.toHalfFloat(Math.min(60, acc[q]))
  const map = new T.DataTexture(half, w, h, T.RGBAFormat, T.HalfFloatType)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  const lamps = sources.map((t) => ({ x: t.x, y: t.y, z: t.z, color: new T.Color(t.color), power: t.power }))
  return { map, box: new T.Vector4(x0, z0, 1 / (w * RES), 1 / (h * RES)), rim: new T.Color(theme.moon), lamps, dispose: () => map.dispose() }
}

/** Points every patched material at this field; null switches it off (above ground). */
export function useField(field: Field | null) {
  glow.uField.value = field?.map ?? empty
  if (field) {
    glow.uBox.value.copy(field.box)
    glow.uRim.value.copy(field.rim)
  }
  glow.uFieldOn.value = field ? 1 : 0
  if (!field) glow.uCut.value = 0
}

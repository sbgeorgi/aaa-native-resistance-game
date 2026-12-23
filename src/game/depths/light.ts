// The light field (after the loop run). Every torch of a temple is baked once into a half-float map of the floor, walls
// blocking it. Materials read colour and gradient, which gives a dominant light direction per pixel: dozens of flames light
// normal maps, wet stone, props and people for five texture reads, with a constant light count (no recompiles).
//
// Wiring: assets.ts patches loaded materials once (fieldLit); patch any other temple material the same way. Below ground call
// bindField(field), then every frame set glow.uNow and glow.uHero; glow.uCut = 1 lets `cut` materials dissolve between camera
// and hero. bindField(null) above ground.
import * as T from 'three'
import { D, OX, OZ, PIT, SOLID, W, type Plan } from '../dungeon-plan'
import type { DepthTheme } from './themes'

const empty = new T.DataTexture(new Uint16Array(4), 1, 1, T.RGBAFormat, T.HalfFloatType)
empty.needsUpdate = true
export const glow = {
  uField: { value: empty as T.Texture },
  uBox: { value: new T.Vector4(0, 0, 1, 1) }, // x0, z0, 1/width, 1/depth in metres
  uFieldOn: { value: 0 },
  uGain: { value: 1.7 },
  uNow: { value: 0 },
  uHero: { value: new T.Vector3() },
  uCut: { value: 0 },
  uWall: { value: 99 }, // metres toward the lens from her past which the cut takes every wall, not only the strip before her: set while the lens is in stone
  uFieldRim: { value: new T.Color(0) },
  uNight: { value: 0 }, // open air after dusk: a soft moon edge on skinned bodies
  // fill and rim strength on people, beasts and props; without a composer (Performance, software GL: brighter exposure) they take less fill, more rim
  uBody: { value: new T.Vector3(1, 1, 1) }, // z: how much of the scene light reaches bodies; the brighter exposure there washed her out
  // contact shade under the hero, foes and props: x, floor y, z, radius (0 ends the list); only stone floors read it
  uFeet: { value: Array.from({ length: 20 }, () => new T.Vector4()) },
  // the flames nearest the hero, mirrored in wet floors: x, y, z, power (0 = unused)
  uLamp: { value: Array.from({ length: 8 }, () => new T.Vector4()) },
  uLampC: { value: Array.from({ length: 8 }, () => new T.Color(0)) },
}

export function setLamps(lamps: readonly Lamp[], x: number, z: number) {
  const near = lamps.filter((l) => l.flame).sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2))
  glow.uLamp.value.forEach((v, i) => {
    const l = near[i]
    if (!l) return v.set(0, 0, 0, 0)
    v.set(l.x, l.y, l.z, l.power)
    glow.uLampC.value[i].copy(l.color)
  })
}

export type Foot = { x: number; y: number; z: number; r: number }
/** The feet nearest the hero go into the shader; call each frame below ground. */
export function setFeet(feet: Foot[], x: number, z: number) {
  feet.sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2))
  glow.uFeet.value.forEach((v, i) => {
    const f = feet[i]
    if (f) v.set(f.x, f.y, f.z, f.r)
    else v.set(0, 0, 0, 0)
  })
}

const PARS = /* glsl */ `
uniform sampler2D uField; uniform vec4 uBox; uniform float uFieldOn; uniform float uGain; uniform float uNow; uniform vec3 uHero; uniform float uCut; uniform float uWall; uniform vec3 uFieldRim; uniform vec3 uBody; uniform vec4 uLamp[8]; uniform vec3 uLampC[8]; uniform float uNight;
#ifndef FIELD_RISE
#define FIELD_RISE 1.
#endif
`
const LIT = /* glsl */ `#include <lights_fragment_maps>
#ifdef FIELD_BODY
if (uNight > 0.) reflectedLight.directSpecular += vec3(.16, .27, .46) * uNight * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 2.5);
#endif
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
  lit /= 1. + dot(lit, LW) * .22; // a wall right under its torch keeps its stone
  #ifdef FIELD_STONE
  lit *= mix(.46, 1.04, smoothstep(.04, .55, l0)); // the bays between flames fall dark, so each pool reads as a pool
  #endif
  float hd = distance(fw.xz, uHero.xz);
  directLight.direction = normalize((viewMatrix * vec4(fl, 0.)).xyz);
  directLight.color = lit * 1.9;
  directLight.visible = true;
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  irradiance += lit * .7;
  // a soft lantern round the hero: she and the floor she fights on read in any bay
  irradiance += vec3(.3, .27, .24) * exp(-hd * hd * .09) * step(abs(fw.y - uHero.y), 2.5);
  // people, beasts and loot: a soft edge on the side the light comes from, never an outline all round; none on flat water
  #ifndef FIELD_STONE
    float close = 1. - smoothstep(1., 2.4, hd); // the hero and whoever is on her: a warm key and a cool edge
    float edge = pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 3.)
      * smoothstep(.1, .9, dot(geometryNormal, directLight.direction)) * (1. - smoothstep(.75, .97, fn.y));
    irradiance += (lit * 1.15 / (1. + dot(lit, LW) * .5) + uFieldRim * .3 + vec3(.42, .36, .3) * close) * uBody.x;
    reflectedLight.directSpecular += (uFieldRim * .14 + lit * .13 + vec3(.14, .17, .23) * close) * edge * uBody.y;
    irradiance *= uBody.z; reflectedLight.directDiffuse *= uBody.z; reflectedLight.directSpecular *= uBody.z;
  #else
    // wet stone glints: a soft knee, never a white patch
    reflectedLight.directSpecular /= 1. + reflectedLight.directSpecular * 9.;
    // and mirrors each flame as a streak running toward the eye; puddles sharp, damp flags a soft sheen
    float flat_ = smoothstep(.6, .85, fn.y) * clamp(l0 * 2.5, 0., 1.);
    if (flat_ > 0.) {
      float gloss = smoothstep(.8, .2, material.roughness);
      vec3 ev = normalize(cameraPosition - fw), mr = reflect(-ev, normalize(mix(fn, vec3(0., 1., 0.), .55))), shine = vec3(0.);
      float sharp = mix(50., 420., gloss);
      for (int i = 0; i < 8; i++) {
        if (uLamp[i].w <= 0.) continue;
        vec3 to = uLamp[i].xyz - fw; float d2 = dot(to, to);
        vec3 off = mr - to * inversesqrt(d2); off.y *= .3;
        shine += uLampC[i] * uLamp[i].w * exp(-dot(off, off) * sharp) / (1. + d2 * .045);
      }
      shine *= flat_ * flick * mix(.14, .5, gloss);
      reflectedLight.directSpecular += shine / (1. + dot(shine, LW) * 2.2);
    }
    #ifdef FIELD_PUDDLE
    // standing water also holds the pale openings overhead, strongest toward the far end of the room
    float graze = pow(1. - saturate(dot(normalize(cameraPosition - fw), fn)), 3.);
    reflectedLight.directSpecular += uFieldRim * smoothstep(.85, .97, fn.y) * smoothstep(.65, .2, material.roughness) * (.004 + .07 * graze);
    #endif
  #endif
  #if defined( RE_IndirectSpecular )
    // the env map is a studio room: mirrored in puddles its lamps read as grey blobs and an outline round limbs
    radiance = mix(radiance, iblIrradiance * RECIPROCAL_PI * .6, .85);
    radiance *= clamp(.06 + l0 * uGain * .45 * (FIELD_RISE), 0., .85);
    iblIrradiance *= clamp(.2 + l0 * uGain, 0., 1.4);
    #ifndef FIELD_STONE
      iblIrradiance *= uBody.z; // the env map also fills the diffuse: scaled with the rest
    #endif
  #endif
}
#endif`
// Stone between the camera and the hero is cut down to a low wall: a level cut at her hips, straight sides, the cut
// face darkened. No circles (they read as holes punched in the masonry) and no dither (netting over the warden).
// Away from her nothing is cut: a wall close to the lens falls into shadow instead of being bitten out
const CUT = /* glsl */ `#include <clipping_planes_fragment>
float tbCut = 1.;
if (uCut > .5) {
  vec3 fw = (vec4(-vViewPosition, 0.) * viewMatrix).xyz + cameraPosition;
  vec2 to = uHero.xz - cameraPosition.xz, dir = to / max(length(to), .001), rel = fw.xz - uHero.xz;
  float near = -dot(rel, dir), side = abs(rel.x * dir.y - rel.y * dir.x), over = fw.y - (uHero.y - .2), lens = length(vViewPosition);
  if ((near > .35 && side < 1.1) || near > uWall) {
    if (over > 0.) discard;
    tbCut = mix(1., .25, smoothstep(-.3, -.05, over));
  }
  if (lens < 1.2) discard;
  tbCut *= mix(.35, 1., smoothstep(1.2, 3.6, lens));
}`
// Everything else (the roof over solid rock, what hangs high) keeps its place, except from the long boom: it looks in over
// the wall tops, so whatever is near the lens and well above her head goes. Floors are lower than that and stay
const ROOF = /* glsl */ `#include <clipping_planes_fragment>
if (uCut > .5) {
  float hl = length((viewMatrix * vec4(uHero, 1.)).xyz);
  if (hl > 7. && length(vViewPosition) < hl * .55 && (vec4(-vViewPosition, 0.) * viewMatrix).y + cameraPosition.y > uHero.y + 1.5) discard;
#ifdef FIELD_STONE
  // the lens is in stone: the rock dressing on the walls (basalt columns, bark, salt) goes with them; treads and tops stay
  if (uWall < 99.) {
    vec3 fw = (vec4(-vViewPosition, 0.) * viewMatrix).xyz + cameraPosition;
    vec2 to = uHero.xz - cameraPosition.xz;
    float near = -dot(fw.xz - uHero.xz, to / max(length(to), .001));
    vec3 face = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    if (near > uWall && fw.y > uHero.y - .2 && abs((vec4(face, 0.) * viewMatrix).y) < .7) discard;
  }
#endif
}`

// Without a composer (Performance, software GL) the materials tone map for themselves, so the darks curve of engine.ts's
// uDeep pass runs here; TONE_MAPPING is defined only on that path, never twice
const LIFT = /* glsl */ `#ifdef TONE_MAPPING
if (uFieldOn > .5) {
  float dl = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
  if (dl < .16) gl_FragColor.rgb *= min(1.5, pow(max(dl, 1e-4) / .16, -.17));
}
#endif
#include <tonemapping_fragment>`

type Shader = Parameters<T.Material['onBeforeCompile']>[0]
export function lit(shader: Shader, cut = false) {
  Object.assign(shader.uniforms, glow)
  if ((shader as { skinning?: boolean }).skinning && !shader.fragmentShader.includes('#define FIELD_BODY')) shader.fragmentShader = '#define FIELD_BODY\n' + shader.fragmentShader
  if (shader.fragmentShader.includes('uniform sampler2D uField')) return // fieldLit on a stone material: already lit
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS).replace('#include <lights_fragment_maps>', LIT).replace('#include <tonemapping_fragment>', LIFT)
  shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', cut ? CUT : ROOF)
  if (cut) shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= tbCut;')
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

export type Lamp = { x: number; y: number; z: number; color: T.Color; power: number; flame: boolean }
export type Field = { map: T.DataTexture; box: T.Vector4; rim: T.Color; lamps: Lamp[]; dispose(): void }
export type FieldPlan = Pick<Plan, 'grid' | 'high' | 'torches' | 'pillars'> & Partial<Pick<Plan, 'boss' | 'font' | 'altar' | 'rooms'>>

const TORCH = { wall: [1.9, 9], brazier: [2.7, 10.5], candles: [0.55, 4.5] } as const // [power, range]: tight pools, dark bays between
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
  type Source = { x: number; y: number; z: number; color: number; flame?: number; power: number; range: number; soft: number; warm: number }
  const sources: Source[] = plan.torches.filter((t) => t.lit).map((t) => ({ x: t.x, y: t.y, z: t.z, color: theme.cast ?? theme.fire, flame: theme.fire, power: TORCH[t.kind][0] * theme.power, range: TORCH[t.kind][1], soft: 0.34, warm: 0.06 }))
  const shaft = (p: { x: number; z: number } | undefined, color: number, power: number, range: number) => {
    if (p) sources.push({ x: p.x, y: floorAt(p.x, p.z) + 4, z: p.z, color, power, range, soft: 0.05, warm: 0.08 })
  }
  shaft(plan.boss, theme.moon, 1.3, 13)
  shaft(plan.font, theme.moon, 0.9, 8)
  shaft(plan.altar, theme.accent, 0.8, 9)
  // a pool over the middle of every room, so the floor and who stands on it read
  if (theme.key) for (const r of plan.rooms ?? []) if (r.kind !== 'entry' && r.kind !== 'boss') shaft(r, theme.key, 1.25, Math.min(14, Math.max(r.w, r.d) * 0.8))
  shaft(plan.rooms?.[0], theme.moon, 0.9, 9) // the light from the way in, cool between the first fires
  // the drop under a lava temple glows: one source per 4 x 4 patch of pit
  if (theme.lava) for (let k = k0 + 2; k < k1; k += 4) for (let i = i0 + 2; i < i1; i += 4)
    if (grid[k * W + i] === PIT) sources.push({ x: OX + i + 0.5, y: plan.high[k * W + i] - 2, z: OZ + k + 0.5, color: 0xff4a10, power: 0.4 * theme.lava, range: 6, soft: 0.13, warm: 0 })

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
    acc[q + 3] = Math.max(0, Math.min(1, d / 1.6))
  }
  const half = new Uint16Array(acc.length)
  for (let q = 0; q < acc.length; q++) half[q] = T.DataUtils.toHalfFloat(Math.min(60, acc[q]))
  const map = new T.DataTexture(half, w, h, T.RGBAFormat, T.HalfFloatType)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  const lamps = sources.map((t) => ({ x: t.x, y: t.y, z: t.z, color: new T.Color(t.flame ?? t.color), power: t.power, flame: t.flame !== undefined }))
  return { map, box: new T.Vector4(x0, z0, 1 / (w * RES), 1 / (h * RES)), rim: new T.Color(theme.moon).lerp(white, 0.45), lamps, dispose: () => map.dispose() }
}

/** Points every patched material at this field; null switches it off (above ground). */
export function bindField(field: Field | null) {
  glow.uField.value = field?.map ?? empty
  if (field) {
    glow.uBox.value.copy(field.box)
    glow.uFieldRim.value.copy(field.rim)
  }
  glow.uFieldOn.value = field ? 1 : 0
  if (!field) glow.uCut.value = 0
}

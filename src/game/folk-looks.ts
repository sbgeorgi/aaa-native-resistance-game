import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Actor } from './actor'
import { Drape, clothClock } from './drape'
import { JOINTS } from './rig'

// One villager body, many people. dressFolk() tints and reshapes that body in its own shader (in bind space, so the skeleton and the
// foot IK are untouched) and hangs a few small pieces on its bones. Positions below are metres in the villager model's bind pose.

export type Hair = 'bun' | 'cropped' | 'braids' | 'loose'
export type Look = {
  k: number
  height: number
  head: number
  // shoulders, hips (metres added at the side), belly (0..1), limbs (metres of flesh, negative is lean)
  build: [number, number, number, number]
  skin: number
  hair: Hair
  hairColour: number
  // cloth: the wrap over the chest (null = bare chest), shoulders, belt, skirt or breechcloth, apron flap, and the second colour
  top: number | null
  yoke: number | null
  belt: number
  skirt: number
  apron: number
  pattern: number
  trim: number
  // bija red and jagua black: designs on face, arms, chest, legs (0 = none)
  paint: [number, number, number, number]
  necklace: number
  band: number | null
  wraps: number
  feathers: number
  shawl: number | null
  earrings: boolean
  disc: boolean
}

const RED = 0x9e2b14, BLACK = 0x17100f, OCHRE = 0xd99a2b, COTTON = 0xe4d2a8, TEAL = 0x2c7f74, INDIGO = 0x27496b, CLAY = 0xb0552e, LEAF = 0x5f7a34, PLUM = 0x6a2d45, SAND = 0xc4a46a, BARK = 0x6b4226
const INK = 0x1a100c, BROWN = 0x3a1f12, GREY = 0x8d877d, WHITE = 0xd8d2c4

const base: Omit<Look, 'k'> = {
  height: 1, head: 1, build: [0, 0, 0, 0], skin: 1, hair: 'bun', hairColour: INK, top: TEAL, yoke: SAND, belt: PLUM, skirt: OCHRE, apron: OCHRE, pattern: 0, trim: RED,
  paint: [0, 0, 0, 0], necklace: 0, band: null, wraps: BARK, feathers: 0, shawl: null, earrings: false, disc: false,
}
// a bare chest is a man's or a boy's; the rest wear the wrap
const man = { top: null, yoke: null }

// Sixteen grown people
const ADULTS: Partial<Look>[] = [
  { band: OCHRE, earrings: true, pattern: 1, trim: CLAY, necklace: 1 },
  { ...man, height: 1.07, build: [0.035, -0.008, 0, 0.004], skin: 0.78, hair: 'cropped', skirt: INDIGO, apron: CLAY, pattern: 2, trim: COTTON, paint: [1, 1, 1, 0], necklace: 3, band: RED, feathers: 2 },
  { height: 0.93, build: [-0.014, 0.022, 0.25, 0.005], skin: 1.14, hair: 'braids', hairColour: BROWN, top: CLAY, yoke: COTTON, skirt: LEAF, pattern: 3, trim: COTTON, necklace: 2 },
  { ...man, height: 0.99, build: [0.028, 0.012, 1, 0.01], skin: 0.9, hair: 'bun', skirt: CLAY, apron: SAND, belt: BARK, paint: [0, 2, 0, 2], band: INDIGO, disc: true, necklace: 2 },
  { height: 1.03, build: [-0.01, 0, 0, -0.006], skin: 0.84, hair: 'loose', top: COTTON, yoke: COTTON, skirt: PLUM, apron: INDIGO, pattern: 4, trim: TEAL, paint: [3, 0, 0, 0], earrings: true, necklace: 1 },
  { ...man, height: 1.02, build: [0.01, -0.012, 0, -0.008], skin: 1.08, hair: 'loose', hairColour: BROWN, skirt: SAND, apron: TEAL, pattern: 1, trim: BARK, paint: [2, 0, 0, 1], band: COTTON, feathers: 1 },
  { height: 0.97, build: [0.012, 0.03, 0.55, 0.012], skin: 0.74, hair: 'cropped', top: OCHRE, yoke: CLAY, belt: COTTON, skirt: INDIGO, pattern: 2, trim: OCHRE, band: TEAL, earrings: true, necklace: 3 },
  { ...man, height: 1.11, build: [0.05, 0, 0, 0.011], skin: 0.86, hair: 'bun', skirt: BARK, apron: OCHRE, pattern: 3, trim: RED, paint: [4, 1, 2, 0], necklace: 3, band: OCHRE, feathers: 3, wraps: RED },
  { height: 0.96, build: [-0.02, 0.01, 0, -0.007], skin: 1.2, hair: 'braids', top: INDIGO, yoke: TEAL, skirt: COTTON, apron: CLAY, pattern: 1, trim: INDIGO, paint: [1, 0, 0, 0], band: CLAY, feathers: 1, earrings: true },
  { ...man, height: 0.95, build: [0.016, 0, 0.2, 0], skin: 0.72, hair: 'braids', skirt: LEAF, apron: CLAY, belt: CLAY, pattern: 4, trim: BARK, paint: [0, 1, 1, 0], necklace: 1 },
  { height: 1.06, build: [0.008, 0.006, 0, -0.002], skin: 0.95, hair: 'bun', top: PLUM, yoke: OCHRE, skirt: TEAL, apron: PLUM, pattern: 3, trim: OCHRE, necklace: 2, disc: true, band: COTTON, shawl: COTTON },
  { ...man, height: 1.0, build: [0.02, -0.006, 0, 0.002], skin: 1.16, hair: 'cropped', hairColour: BROWN, skirt: TEAL, apron: BARK, paint: [3, 0, 0, 0], necklace: 2 },
  { height: 0.9, build: [-0.008, 0.028, 0.4, 0.008], skin: 0.88, hair: 'loose', top: LEAF, yoke: SAND, skirt: CLAY, apron: RED, pattern: 2, trim: COTTON, band: PLUM, shawl: OCHRE },
  { ...man, height: 1.04, build: [0.03, 0.008, 0.35, 0.006], skin: 0.8, hair: 'bun', skirt: PLUM, apron: SAND, pattern: 1, trim: OCHRE, paint: [2, 2, 3, 0], band: RED, feathers: 2, disc: true },
  { height: 1.0, build: [0, 0.012, 0.1, 0], skin: 1.04, hair: 'cropped', top: SAND, yoke: BARK, skirt: RED, apron: BARK, pattern: 4, trim: COTTON, paint: [4, 0, 0, 2], necklace: 3, earrings: true },
  { ...man, height: 0.97, build: [-0.006, -0.008, 0, -0.01], skin: 0.94, hair: 'loose', skirt: OCHRE, apron: INDIGO, pattern: 2, trim: CLAY, paint: [1, 0, 3, 1], wraps: TEAL, feathers: 1 },
]
const CHILDREN: Partial<Look>[] = [
  { height: 0.66, head: 0.94, build: [-0.028, -0.01, 0.3, -0.008], skin: 1.1, hair: 'cropped', ...man, skirt: OCHRE, apron: INDIGO, paint: [1, 0, 0, 0] },
  { height: 0.72, head: 0.91, build: [-0.03, -0.006, 0.15, -0.009], skin: 0.86, hair: 'braids', top: CLAY, yoke: SAND, skirt: TEAL, pattern: 1, trim: COTTON, necklace: 1, band: RED },
  { height: 0.61, head: 0.97, build: [-0.026, -0.01, 0.45, -0.006], skin: 0.95, hair: 'loose', hairColour: BROWN, top: OCHRE, yoke: CLAY, skirt: LEAF, band: COTTON, feathers: 1 },
  { height: 0.77, head: 0.88, build: [-0.03, -0.014, 0, -0.01], skin: 0.76, hair: 'bun', ...man, skirt: CLAY, apron: TEAL, pattern: 2, trim: OCHRE, necklace: 2, paint: [0, 2, 0, 0] },
]
const ELDERS: Partial<Look>[] = [
  { height: 0.93, build: [-0.012, 0.016, 0.3, -0.004], skin: 0.9, hair: 'bun', hairColour: WHITE, top: INDIGO, yoke: COTTON, skirt: BARK, pattern: 3, trim: OCHRE, shawl: CLAY, necklace: 2, band: OCHRE, earrings: true },
  { ...man, height: 0.95, build: [-0.016, -0.01, 0.15, -0.009], skin: 0.82, hair: 'loose', hairColour: GREY, skirt: PLUM, apron: PLUM, shawl: INDIGO, necklace: 3, disc: true, band: COTTON, feathers: 2 },
  { height: 0.89, build: [-0.02, 0.02, 0.55, 0], skin: 1.06, hair: 'braids', hairColour: GREY, top: COTTON, yoke: SAND, skirt: PLUM, apron: OCHRE, pattern: 1, trim: TEAL, shawl: LEAF, necklace: 1 },
  { ...man, height: 0.9, build: [0.004, 0, 0.8, 0.002], skin: 0.98, hair: 'cropped', hairColour: WHITE, skirt: INDIGO, apron: SAND, paint: [0, 1, 2, 0], necklace: 3, shawl: SAND },
]
export const FOLK = ADULTS.length + CHILDREN.length + ELDERS.length

// The same person every time for the same number and role; neighbours in the list are different people
export function lookOf(k: number, role?: string): Look {
  const list = role === 'child' ? CHILDREN : role === 'elder' ? ELDERS : ADULTS
  const n = Math.abs(Math.trunc(k)), row = list[n % list.length]
  // past the end of the list the same rows come round a shade taller or shorter and browner
  const round = Math.floor(n / list.length)
  return { ...base, ...row, k: n, height: (row.height ?? 1) * (1 + 0.035 * ((round % 3) - (round % 3 > 1 ? 3 : 0))), skin: (row.skin ?? 1) * (round % 2 ? 0.92 : 1) }
}

// ---------------------------------------------------------------- the body shader
// Zones: 0 keep, 1 skin, 2 hair, 3 shoulders, 4 chest wrap, 5 belt, 6 skirt, 7 apron, 8 boots, 9 headband, 10 earring, 11 arm wraps
const step01 = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const bump = (a: number, b: number, c: number, d: number, x: number) => step01(a, b, x) * (1 - step01(c, d, x))

function prepare(g: T.BufferGeometry) {
  if (g.attributes.aZone) return true
  const bind = g.attributes.aBind, uv = g.attributes.uv, col = g.attributes.color, skin = g.attributes.skinIndex, weight = g.attributes.skinWeight
  if (!bind || !uv || !col || !skin) return false
  const n = bind.count, zone = new Float32Array(n), shape = new Float32Array(n * 4), hand = new Float32Array(n)
  for (let v = 0; v < n; v++) {
    const x = bind.getX(v), y = bind.getY(v), z = bind.getZ(v), r = col.getX(v), gr = col.getY(v), teal = gr > r * 1.3
    const tile = Math.min(3, Math.floor(uv.getY(v) * 4)) * 4 + Math.min(3, Math.floor(uv.getX(v) * 4))
    let top = 0
    for (let i = 1; i < 4; i++) if (weight.getComponent(v, i) > weight.getComponent(v, top)) top = i
    const joint = JOINTS[skin.getComponent(v, top)] ?? 'Hips'
    const arm = /Clav|Arm|Palm/.test(joint) && Math.abs(x) > 0.14, head = /Neck|Skull/.test(joint)
    let q = 1
    if (tile === 2) q = teal ? 4 : y > 1.2 ? 3 : 6
    else if (tile === 8) q = 0
    else if (arm) q = teal || tile === 9 || tile === 11 || (r > 0.15 && gr > r * 0.45 && y > 0.86 && y < 1.3) ? 11 : 1
    else if (tile === 11) q = 7
    else if (head && y > 1.47) {
      if (teal) q = 10
      else if (r > 0.42 && y > 1.615) q = 9
      else if (r < 0.055 && !(z < -0.072 && y < 1.645)) q = 2
      else if (r > 0.11 && r > gr * 1.6) q = 1
      else q = 0
    } else if (y < 0.49) q = y > 0.445 ? 11 : 8
    else if (tile === 0 && y > 0.93 && y < 1.05 && col.getZ(v) >= gr * 0.9 && r < 0.1) q = 5
    zone[v] = q
    hand[v] = arm && /Palm/.test(joint) ? 1 : 0
    const trunk = arm || head ? 0 : 1
    shape[v * 4] = arm ? Math.sign(x) : trunk * Math.max(-1, Math.min(1, x / 0.18)) * bump(1.1, 1.3, 1.42, 1.48, y)
    shape[v * 4 + 1] = trunk * Math.max(-1, Math.min(1, x / 0.15)) * bump(0.66, 0.9, 0.98, 1.14, y)
    shape[v * 4 + 2] = trunk * bump(0.9, 1.04, 1.08, 1.24, y)
    shape[v * 4 + 3] = head ? step01(1.44, 1.5, y) : 0
  }
  g.setAttribute('aZone', new T.BufferAttribute(zone, 1))
  g.setAttribute('aShape', new T.BufferAttribute(shape, 4))
  g.setAttribute('aHand', new T.BufferAttribute(hand, 1))
  return true
}

const hungs = new WeakMap<T.BufferGeometry, T.BufferGeometry>()
/** A villager's body: the same buffers, the apron flap left mostly to the hips. Borne by the thighs it juts out like a board on anyone crouched */
export function hung(full: T.BufferGeometry) {
  let g = hungs.get(full)
  if (g) return g
  if (!prepare(full)) return full
  g = new T.BufferGeometry()
  for (const [name, attribute] of Object.entries(full.attributes)) g.setAttribute(name, attribute)
  g.setIndex(full.index)
  const { skinIndex, aZone } = full.attributes, weight = full.attributes.skinWeight.clone(), hips = JOINTS.indexOf('Hips')
  for (let v = 0; v < weight.count; v++) {
    if (aZone.getX(v) !== 7) continue
    let at = -1, moved = 0
    for (let i = 0; i < 4; i++) if (skinIndex.getComponent(v, i) === hips && weight.getComponent(v, i) > 0) at = i
    if (at < 0) continue
    for (let i = 0; i < 4; i++) {
      if (!/Thigh/.test(JOINTS[skinIndex.getComponent(v, i)] ?? '')) continue
      const a = weight.getComponent(v, i)
      weight.setComponent(v, i, a * 0.35)
      moved += a * 0.65
    }
    weight.setComponent(v, at, weight.getComponent(v, at) + moved)
  }
  g.setAttribute('skinWeight', weight)
  hungs.set(full, g)
  return g
}

const VERTEX = `
attribute float aZone, aHand; varying float vHand; attribute vec4 aShape; attribute vec3 aBind;
uniform vec4 fkBody; uniform float fkHead, fkCrop, fkEar, fkFolk;
varying float vZone; varying vec3 vBind;`
const SHAPE = `
vZone = aZone; vBind = aBind; vHand = aHand;
if (fkFolk > 0.5) {
  if (fkCrop > 0.5 && (aZone == 2.0 || aZone == 9.0)) {
    vec3 radius = vec3(0.096, aZone == 9.0 ? 0.13 : 0.119, 0.108), c = vec3(0.0, 1.62, 0.008), d = (transformed - c) / radius;
    if (length(d) > 1.0) transformed = c + normalize(d) * radius;
  }
  if (aZone == 10.0 && fkEar < 0.5) transformed = vec3(0.0, 1.56, 0.0);
  transformed += normalize(normal) * fkBody.w * (1.0 - aShape.w);
  transformed.x += aShape.x * fkBody.x + aShape.y * fkBody.y;
  transformed.x *= 1.0 + aShape.z * fkBody.z * 0.22;
  if (transformed.z < 0.0) transformed.z *= 1.0 + aShape.z * fkBody.z * 0.55;
  vec3 neck = vec3(0.0, 1.47, 0.008);
  transformed = mix(transformed, neck + (transformed - neck) * fkHead, aShape.w);
}`
const FRAGMENT = `
uniform float fkSkin, fkPattern, fkBare, fkFolk; uniform vec4 fkPaint;
uniform vec3 fkHair, fkYoke, fkTop, fkBelt, fkSkirt, fkApron, fkTrim, fkBand, fkWraps;
varying float vHand; varying float vZone; varying vec3 vBind;
float folkTri(float x) { return abs(fract(x) - 0.5) * 2.0; }
float folkLine(float d, float w) { float a = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - a, w + a, abs(d)); }`
const PAINT = `
#include <color_fragment>
float folkBare = 0.0;
if (fkFolk > 0.5) {
  int zone = int(vZone + 0.5);
  vec3 p = vBind, lumW = vec3(0.3, 0.6, 0.1), skinBase = vec3(0.27, 0.085, 0.026);
  float grain = clamp(dot(diffuseColor.rgb, lumW) / max(dot(vColor.rgb, lumW), 0.004), 0.55, 1.5);
  if (fkBare > 0.5 && (zone == 3 || zone == 4)) folkBare = 1.0;
  // hands bare and smooth: the base body's gauntlet leather reads as cracked mud
  if (zone == 8 || vHand > 0.5) folkBare = 1.0;
  float around = atan(p.x, -p.z) * 0.16;
  if (zone == 1) diffuseColor.rgb *= fkSkin;
  if (folkBare > 0.5) diffuseColor.rgb = skinBase * fkSkin * clamp(grain, 0.9, 1.08);
  if (zone == 2) diffuseColor.rgb = fkHair * grain * (1.0 + 0.22 * sin(around * 260.0 + p.y * 40.0));
  if (zone == 9) diffuseColor.rgb = (fkBand.r < 0.0 ? fkHair : fkBand) * grain;
  if (zone == 11 && folkBare < 0.5) diffuseColor.rgb = fkWraps * clamp(grain, 0.85, 1.12);
  if (folkBare < 0.5 && zone >= 3 && zone <= 7) {
    vec3 cloth = zone == 3 ? fkYoke : zone == 4 ? fkTop : zone == 5 ? fkBelt : zone == 6 ? fkSkirt : fkApron;
    float m = 0.0;
    if (fkPattern > 0.5 && zone != 5) {
      if (fkPattern < 1.5) m = step(0.62, fract(p.y / 0.055));
      else if (fkPattern < 2.5) { float y0 = zone == 4 ? 1.1 : zone == 3 ? 1.32 : 0.84; m = folkLine((p.y - y0) / 0.07 - folkTri(around / 0.07), 0.24) + folkLine(p.y - y0 + 0.022, 0.006) + folkLine(p.y - y0 - 0.092, 0.006); }
      else if (fkPattern < 3.5) { float d = folkTri(around / 0.09) + folkTri(p.y / 0.09); m = step(0.5, fract(d * 1.5)) * step(0.45, d); }
      else m = step(0.6, fract((p.y + folkTri(around / 0.11) * 0.045) / 0.06));
    }
    // the apron is its own woven panel: a dark border and two rows of teeth, so it never reads as a blank board
    if (zone == 7) { float e = folkTri(around / 0.05); m = step(0.094, abs(p.x)) + folkLine((p.y - 0.63) / 0.05 - e, 0.28) + folkLine((p.y - 0.73) / 0.05 + e - 1.0, 0.22) + folkLine(p.y - 0.585, 0.007); }
    diffuseColor.rgb = mix(cloth, zone == 7 ? fkApron * 0.3 : fkTrim, clamp(m, 0.0, 1.0)) * (zone == 7 ? clamp(grain, 0.45, 1.6) : grain);
  }
  if (zone == 1 || folkBare > 0.5) {
    float red = 0.0, black = 0.0, ax = abs(p.x);
    int face = int(fkPaint.x + 0.5), arms = int(fkPaint.y + 0.5), chest = int(fkPaint.z + 0.5), legs = int(fkPaint.w + 0.5);
    if (p.y > 1.48 && p.y < 1.7 && ax < 0.1 && p.z < -0.02 && zone == 1) {
      if (face == 1) { red = folkLine(p.y - 1.568, 0.0055) + folkLine(p.y - 1.551, 0.0035); red *= step(0.012, ax); black = folkLine(p.y - 1.5595, 0.002) * step(0.012, ax); }
      if (face == 2) { black = folkLine(p.y - 1.601, 0.014); red = folkLine(p.y - 1.58, 0.003); }
      if (face == 3) { black = step(p.y, 1.522) * (folkLine(p.x, 0.0028) + folkLine(ax - 0.014, 0.0028)); red = folkLine(length(vec2(p.x, p.y - 1.642)), 0.008) + folkLine(length(vec2(ax - 0.02, p.y - 1.637)), 0.005); }
      if (face == 4) { red = 0.75 * smoothstep(1.578, 1.592, p.y); black = folkLine(length(vec2(ax - 0.048, p.y - 1.56)), 0.0055) + folkLine(length(vec2(ax - 0.062, p.y - 1.578)), 0.0045); }
    }
    if (ax > 0.14 && zone == 1) {
      float u = atan(p.x - sign(p.x) * 0.23, p.z) * 0.9549;
      if (arms == 1) { black = folkLine((p.y - 1.245) / 0.045 - folkTri(u * 2.0), 0.3) + folkLine(p.y - 1.232, 0.005) + folkLine(p.y - 1.305, 0.005); red = folkLine(p.y - 1.215, 0.006); }
      if (arms == 2) { red = folkLine(p.y - 1.29, 0.012) + folkLine(p.y - 1.02, 0.01); black = folkLine(p.y - 1.262, 0.006) + folkLine(p.y - 1.242, 0.006) + folkLine((p.y - 0.96) / 0.04 - folkTri(u * 2.0), 0.3); }
    }
    if (folkBare > 0.5 && zone != 8 && ax < 0.17 && p.z < -0.01) {
      vec2 q = vec2(p.x / 0.075, (p.y - 1.27) / 0.062); float d = abs(q.x) + abs(q.y);
      if (chest == 1) { black = folkLine(d - 1.0, 0.13) + folkLine(d - 1.55, 0.09); red = step(d, 0.55); }
      if (chest == 2) { float c = fract((p.y - ax * 0.7) / 0.045); red = step(c, 0.3) * step(1.16, p.y) * step(p.y, 1.32); black = step(0.42, c) * step(c, 0.55) * step(1.16, p.y) * step(p.y, 1.32); }
      if (chest == 3) { float s = length(vec2(p.x, p.y - 1.27)), a = atan(p.x, p.y - 1.27); black = step(s, 0.07) * step(0.55, fract(s / 0.022 + a * 0.159)); red = folkLine(s - 0.082, 0.007); }
    }
    if (ax < 0.2 && p.y > 0.55 && p.y < 0.82 && zone == 1) {
      if (legs == 1) { black = folkLine(p.y - 0.69, 0.008) + folkLine(p.y - 0.66, 0.008); red = folkLine(p.y - 0.72, 0.01); }
      if (legs == 2) black = folkLine((p.y - 0.66) / 0.055 - folkTri(atan(ax - 0.1, p.z) * 1.91), 0.26);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33, 0.022, 0.006), clamp(red, 0.0, 1.0) * 0.88);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008, 0.005, 0.005), clamp(black, 0.0, 1.0) * 0.9);
  }
}`

function uniforms() {
  const colour = () => ({ value: new T.Color() })
  return {
    fkFolk: { value: 0 }, fkBody: { value: new T.Vector4() }, fkHead: { value: 1 }, fkCrop: { value: 0 }, fkEar: { value: 0 }, fkSkin: { value: 1 }, fkPattern: { value: 0 }, fkBare: { value: 0 }, fkPaint: { value: new T.Vector4() },
    fkHair: colour(), fkYoke: colour(), fkTop: colour(), fkBelt: colour(), fkSkirt: colour(), fkApron: colour(), fkTrim: colour(), fkBand: colour(), fkWraps: colour(),
  }
}

// An islander right at the lens thins out pixel by pixel, as near leaves do; their shadow stays
const NEAR = `if (smoothstep(1.2, 1.34, 1.0 / gl_FragCoord.w) <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))) discard;`

function patch(material: T.MeshStandardMaterial, u: ReturnType<typeof uniforms>) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material), name = key()
  material.onBeforeCompile = (s, gl) => {
    before.call(material, s, gl)
    Object.assign(s.uniforms, u)
    s.vertexShader = VERTEX + '\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + SHAPE)
    s.fragmentShader = FRAGMENT + '\n' + s.fragmentShader
      .replace('#include <color_fragment>', PAINT)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>\nif (fkFolk > 0.5) { ${NEAR} }`)
      // skin where the model had cloth or leather loses that weave
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (folkBare > 0.5 || (fkFolk > 0.5 && int(vZone + 0.5) == 11)) { normal = nonPerturbedNormal; metalnessFactor = 0.0; roughnessFactor = 0.7; }')
  }
  material.customProgramCacheKey = () => name + '|folk'
  material.needsUpdate = true
}

// ---------------------------------------------------------------- the pieces: hair, headwear, necklaces, shawls
const paintMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: T.DoubleSide })
paintMaterial.userData.sharedAsset = true
paintMaterial.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <alphatest_fragment>', `#include <alphatest_fragment>\n${NEAR}`) }
const C = new T.Color()
function tint(g: T.BufferGeometry, colour: number | ((i: number, y: number) => number)) {
  const flat = g.index ? g.toNonIndexed() : g, p = flat.attributes.position, c = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) C.setHex(typeof colour === 'number' ? colour : colour(i, p.getY(i))).toArray(c, i * 3)
  flat.setAttribute('color', new T.BufferAttribute(c, 3))
  flat.deleteAttribute('uv')
  return flat
}
const at = (g: T.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1)))

// A surface swept from a list of rings: ring(v) gives the centre height, the two radii and the back offset at v (0 top .. 1 hem)
function sheet(rows: number, cols: number, span: number, ring: (v: number) => [number, number, number, number]) {
  const pos: number[] = [], index: number[] = []
  for (let r = 0; r <= rows; r++) {
    const [y, rx, rz, z] = ring(r / rows)
    for (let c = 0; c <= cols; c++) { const a = (c / cols - 0.5) * span; pos.push(Math.sin(a) * rx, y, z + Math.cos(a) * rz) } // a = 0 is straight back (+Z)
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = r * (cols + 1) + c, j = i + cols + 1; index.push(i, j, i + 1, i + 1, j, j + 1) }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function braid(side: number, colour: number) {
  const curve = new T.CatmullRomCurve3([[0.078, 1.6, 0.03], [0.108, 1.52, -0.005], [0.108, 1.42, -0.09], [0.092, 1.32, -0.158], [0.09, 1.22, -0.163]].map(([x, y, z]) => new T.Vector3(side * x, y, z)))
  const parts: T.BufferGeometry[] = []
  for (let i = 0; i < 11; i++) {
    const p = curve.getPoint(i / 10), r = 0.027 - i * 0.0009
    parts.push(at(tint(new T.SphereGeometry(r, 6, 4).scale(1, 1.25, 0.85), colour), p.x, p.y, p.z, 0, 0, (i % 2 ? 0.45 : -0.45)))
  }
  const end = curve.getPoint(1)
  parts.push(at(tint(new T.CylinderGeometry(0.014, 0.017, 0.024, 6), RED), end.x, end.y - 0.028, end.z))
  parts.push(at(tint(new T.ConeGeometry(0.016, 0.05, 6).rotateX(Math.PI), colour), end.x, end.y - 0.064, end.z))
  return parts
}

function feather(x: number, y: number, z: number, lean: number, roll: number, colour: number, length: number) {
  const s = new T.Shape()
  s.moveTo(0, 0); s.quadraticCurveTo(0.03, length * 0.55, 0.004, length); s.quadraticCurveTo(-0.034, length * 0.6, -0.004, 0.03)
  const g = tint(new T.ShapeGeometry(s, 5), (_, h) => (h > length * 0.76 ? BLACK : h < length * 0.22 ? WHITE : colour))
  return at(g, x, y, z, lean, 0, roll)
}

// Everything for one look, as meshes keyed by the joint they ride. Built once per person and actor.
function pieces(l: Look) {
  const head: T.BufferGeometry[] = [], chest: T.BufferGeometry[] = []
  if (l.hair === 'braids') head.push(...braid(-1, l.hairColour), ...braid(1, l.hairColour))
  if (l.band !== null && l.hair !== 'bun') head.push(at(tint(new T.TorusGeometry(0.092, 0.009, 4, 20).scale(1, 1.14, 1), l.band), 0, 1.662, 0.006, Math.PI / 2 - 0.12, 0, 0))
  if (l.feathers) {
    const colours = [0xc0361c, 0x1f8f7e, 0xe3ab28]
    for (let i = 0; i < l.feathers; i++) {
      const s = l.feathers === 1 ? 0.6 : i / (l.feathers - 1) * 2 - 1
      head.push(feather(0.05 * s + 0.035, 1.665, 0.1, 0.45, -s * 0.55 - 0.12, colours[(l.k + i) % 3], 0.2 - Math.abs(s) * 0.035))
    }
  }
  if (l.disc) head.push(at(tint(new T.CylinderGeometry(0.022, 0.022, 0.006, 10).rotateX(Math.PI / 2), 0xe0a93a), 0, 1.668, -0.108))
  if (l.necklace) {
    const n = 22
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, f = Math.max(0, Math.cos(a)), big = l.necklace === 1 ? 0.011 : 0.0125
      chest.push(at(tint(new T.OctahedronGeometry(big), l.necklace === 1 ? WHITE : l.necklace === 2 ? (i % 2 ? BLACK : 0xc23a1e) : i % 3 ? TEAL : COTTON), Math.sin(a) * 0.094, 1.432 - 0.085 * f ** 3, -Math.cos(a) * 0.09 - 0.078 * f ** 2))
    }
    if (l.necklace > 1) chest.push(at(tint(new T.CylinderGeometry(0.028, 0.028, 0.008, 10).rotateX(Math.PI / 2), l.necklace === 3 ? 0xe0a93a : WHITE), 0, 1.318, -0.176, 0.2))
  }
  const hang: T.BufferGeometry[] = []
  if (l.hair === 'loose') {
    const g = sheet(9, 12, Math.PI * 1.25, (v) => [1.665 - v * 0.42, 0.108 + 0.028 * v - 0.03 * v * v * v, 0.108 - 0.045 * v, 0.014 + 0.105 * Math.min(1, v * 2.2)])
    // tapered and cut into three locks, or it hangs as one flat slab
    const at3 = g.attributes.position
    for (let i = 0; i < at3.count; i++) {
      const x = at3.getX(i), y = at3.getY(i), z = at3.getZ(i), v = Math.min(1, Math.max(0, (1.665 - y) / 0.42)), lock = Math.abs(Math.cos(Math.atan2(x, z) * 2.4))
      at3.setXYZ(i, x * (1 - 0.4 * v * v), y + v * v * (1 - lock) * 0.14, z)
    }
    g.computeVertexNormals()
    hang.push(tint(g, (i) => ((i >> 1) % 5 ? l.hairColour : new T.Color(l.hairColour).multiplyScalar(1.7).getHex())))
    head.push(at(tint(new T.SphereGeometry(0.104, 12, 6, 0, Math.PI * 2, 0, 1.1).scale(1, 1.2, 1.1), l.hairColour), 0, 1.624, 0.01, 0.55))
  }
  // a mantle hanging from the shoulders down the back, striped at the hem
  const cape: T.BufferGeometry[] = []
  if (l.shawl !== null) {
    const main = l.shawl, g = sheet(8, 14, Math.PI * 1.04, (v) => [1.425 - v * 0.46, 0.2 + 0.045 * Math.sin(v * 2.4), 0.105 - 0.02 * v, 0.022 + 0.1 * Math.min(1, v * 3)])
    cape.push(tint(g, (_, y) => (y < 1.0 ? BLACK : y < 1.04 ? OCHRE : y < 1.08 ? main : y < 1.11 ? (main === RED ? COTTON : RED) : main)))
    chest.push(tint(new T.TorusGeometry(0.125, 0.014, 5, 24).scale(1.05, 0.95, 1).rotateX(Math.PI / 2 - 0.32), main).translate(0, 1.415, -0.004))
  }
  return { head, chest, hang, cape }
}

type Part = { joint: 'Skull' | 'Ribs'; mesh: T.Mesh }
function build(actor: Actor, l: Look) {
  const out: Part[] = [], bones = actor.mesh.skeleton.bones, inverse = actor.mesh.skeleton.boneInverses
  const made = pieces(l)
  const add = (list: T.BufferGeometry[], joint: Part['joint']) => {
    if (!list.length) return
    const g = mergeGeometries(list)!
    list.forEach((x) => x.dispose())
    // a smaller head (see SHAPE, same pivot) wears its band, braids and feathers smaller too, or they float
    if (joint === 'Skull') g.translate(0, -1.47, -0.008).scale(l.head, l.head, l.head).translate(0, 1.47, 0.008)
    // from the model's bind pose into the bone's own space
    const i = bones.findIndex((b) => b.name === joint)
    g.applyMatrix4(inverse[i])
    g.userData.sharedAsset = true
    const mesh = new T.Mesh(g, paintMaterial)
    mesh.receiveShadow = true
    bones[i].add(mesh)
    out.push({ joint, mesh })
    return mesh
  }
  add(made.head, 'Skull')
  add(made.chest, 'Ribs')
  for (const [list, joint, drag] of [[made.hang, 'Skull', 0.45], [made.cape, 'Ribs', 0.7]] as const) {
    const cloth = add(list, joint)
    if (!cloth) continue
    cloth.castShadow = false
    cloth.geometry.computeBoundingBox()
    const box = cloth.geometry.boundingBox!, drape = new Drape(cloth, box.max.y, box.max.y - box.min.y, drag), air = new T.Vector3()
    let last = clothClock.value
    // it swings by itself: stepped as it is drawn, once per tick of the cloth clock
    cloth.onBeforeRender = () => {
      const dt = clothClock.value - last
      if (dt <= 0) return
      last = clothClock.value
      drape.step(Math.min(dt, 0.05), air.copy(actor.velocity), 0.35)
    }
  }
  return out
}

type Worn = { u: ReturnType<typeof uniforms>; look: string; src: Look | null; height: number; parts: Map<string, Part[]> }
const worn = new WeakMap<Actor, Worn>()

// Safe to call every frame: it only works when this actor's person changes (figures are pooled). `null` gives the plain villager back.
export function dressFolk(actor: Actor, look: Look | null) {
  let w = worn.get(actor)
  // called every frame: the same object is the same person, and nothing is built or allocated
  if (w && w.src === look) return
  const id = look ? `${look.k}:${look.height.toFixed(3)}:${look.hair}:${look.skirt}:${look.hairColour}` : ''
  if (!w) {
    if (!look || !prepare(actor.mesh.geometry)) return
    // Actor keeps its own height private; its foot IK reads it, so this is the one place a person can be made shorter or taller
    w = { u: uniforms(), look: '', src: null, height: (actor as unknown as { height: number }).height, parts: new Map() }
    worn.set(actor, w)
    patch(actor.mesh.material as T.MeshStandardMaterial, w.u)
  }
  w.src = look
  if (w.look === id) return
  w.parts.get(w.look)?.forEach((p) => (p.mesh.visible = false))
  w.look = id
  actor.root.userData.folk = look?.k
  ;(actor as unknown as { height: number }).height = w.height * (look?.height ?? 1)
  const u = w.u
  u.fkFolk.value = look ? 1 : 0
  if (!look) return
  u.fkBody.value.set(...look.build)
  u.fkHead.value = look.head
  u.fkCrop.value = look.hair === 'bun' ? 0 : 1
  u.fkEar.value = look.earrings ? 1 : 0
  u.fkSkin.value = look.skin
  u.fkPattern.value = look.pattern
  u.fkBare.value = look.top === null ? 1 : 0
  u.fkPaint.value.set(...look.paint)
  u.fkHair.value.setHex(look.hairColour)
  u.fkYoke.value.setHex(look.yoke ?? 0)
  u.fkTop.value.setHex(look.top ?? 0)
  u.fkBelt.value.setHex(look.belt)
  u.fkSkirt.value.setHex(look.skirt)
  u.fkApron.value.setHex(look.apron)
  u.fkTrim.value.setHex(look.trim)
  u.fkWraps.value.setHex(look.wraps)
  if (look.band === null) u.fkBand.value.setRGB(-1, -1, -1)
  else u.fkBand.value.setHex(look.band)
  let parts = w.parts.get(id)
  if (!parts) w.parts.set(id, (parts = build(actor, look)))
  parts.forEach((p) => (p.mesh.visible = true))
}

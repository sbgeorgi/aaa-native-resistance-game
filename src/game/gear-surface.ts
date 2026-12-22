// Worn-gear surfaces (0.27): one small procedural texture array laid on the flat-coloured item models from three sides, chosen by material
// name, so every GLB and procedural piece gets hammered metal, woven cotton, hide, wood, chipped obsidian, shell, coral or stone at once.
// Each layer: RG = surface slope (0.5 flat), B = roughness change (0.5 none), A = light and dark (0.5 none; the vein layer: its mask).
import * as T from 'three'
import type { ArmorWeight } from './items'

export const SIZE = 256
const METAL = 0, CLOTH = 1, HIDE = 2, WOOD = 3, OBSIDIAN = 4, SHELL = 5, CORAL = 6, STONE = 7, VEIN = 8
export const LAYERS = 9

// ---------- periodic noise (every frequency and cell count is a whole number, so each layer tiles) ----------
const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 1, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const wrap = (i: number, n: number) => ((i % n) + n) % n
const ease = (t: number) => t * t * (3 - 2 * t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const sat = (v: number) => Math.max(0, Math.min(1, v))
function noise(u: number, v: number, fx: number, fy: number, seed: number): number {
  const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y), s = ease(x - i), t = ease(y - j)
  const a = wrap(i, fx), b = wrap(j, fy), c = a + 1 === fx ? 0 : a + 1, d = b + 1 === fy ? 0 : b + 1
  return mix(mix(hash(a, b, seed), hash(c, b, seed), s), mix(hash(a, d, seed), hash(c, d, seed), s), t)
}
const fbm = (u: number, v: number, f: number, seed: number) =>
  noise(u, v, f, f, seed) * 0.55 + noise(u, v, f * 2, f * 2, seed + 1) * 0.3 + noise(u, v, f * 4, f * 4, seed + 2) * 0.15
// Nearest and second nearest feature point of an n x n jittered grid; distances in cells
const grids = new Map<number, Float64Array>() // the jitter of a grid, hashed once
function cells(u: number, v: number, n: number, seed: number) {
  let p = grids.get(seed * 64 + n)
  if (!p) grids.set(seed * 64 + n, (p = Float64Array.from({ length: n * n * 2 }, (_, k) => hash((k >> 1) % n, ((k >> 1) / n) | 0, seed + (k & 1)))))
  const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y)
  let f1 = 9, f2 = 9, id = 0, dx = 0, dy = 0
  for (let b = j - 1; b <= j + 1; b++)
    for (let a = i - 1; a <= i + 1; a++) {
      const wa = wrap(a, n), wb = wrap(b, n), k = (wb * n + wa) * 2,
        px = x - a - p[k], py = y - b - p[k + 1],
        d = Math.sqrt(px * px + py * py)
      if (d < f1) (f2 = f1), (f1 = d), (id = wb * n + wa), (dx = px), (dy = py)
      else if (d < f2) f2 = d
    }
  return { f1, f2, id, dx, dy }
}

// [height, tone, roughness] at (u, v) per layer; relief = slope strength of its height field
type Sample = (u: number, v: number) => [number, number, number]
const THREADS = 20
const RECIPE: readonly { relief: number; at: Sample }[] = [
  { // metal: shallow hammer dimples and a few slanted scratches (straight across and down read as brickwork)
    relief: 4.5,
    at: (u, v) => {
      const c = cells(u, v, 9, 11),
        scratch = Math.max(sat((noise(u + v * 2, v, 90, 5, 12) - 0.8) * 7), sat((noise(u * 2 - v, u, 70, 4, 13) - 0.84) * 7)),
        blot = fbm(u, v, 5, 14)
      return [Math.min(1, c.f1 * c.f1 * 1.5) * 0.7 - scratch * 0.05 + fbm(u, v, 32, 15) * 0.12,
        0.5 + (blot - 0.5) * 0.55 - sat(0.35 - c.f1) * 0.08 + scratch * 0.15, 0.5 + (fbm(u, v, 6, 16) - 0.5) * 1.5 - scratch * 0.3]
    },
  },
  { // cloth: over-and-under cotton threads, uneven in thickness and colour
    relief: 6,
    at: (u, v) => {
      const x = u * THREADS + (noise(u, v, 24, 24, 21) - 0.5) * 0.35, y = v * THREADS + (noise(u, v, 24, 24, 22) - 0.5) * 0.35,
        i = Math.floor(x), j = Math.floor(y), warp = Math.sin(Math.PI * (x - i)), weft = Math.sin(Math.PI * (y - j)),
        over = wrap(i + j, 2) === 0, h = over ? warp * (0.65 + 0.35 * weft) : weft * (0.65 + 0.35 * warp),
        thread = hash(over ? wrap(i, THREADS) : wrap(j, THREADS), over ? 1 : 2, 23)
      return [h, 0.5 + (h - 0.6) * 0.34 + (thread - 0.5) * 0.2 + (fbm(u, v, 4, 24) - 0.5) * 0.2, 0.55]
    },
  },
  { // hide: short fur and suede lying downward, with soft patches and a few creases
    relief: 3,
    at: (u, v) => {
      const x = u + (noise(u, v, 8, 8, 34) - 0.5) * 0.06, hair = noise(x, v, 110, 22, 31) * 0.65 + noise(x, v, 190, 40, 35) * 0.35,
        crease = sat(1 - Math.abs(fbm(u, v, 5, 33) - 0.5) * 22), blot = fbm(u, v, 4, 32)
      return [hair - crease * 0.5, 0.5 + (hair - 0.5) * 0.45 + (blot - 0.5) * 0.6 - crease * 0.1, 0.55 + (0.5 - hair) * 0.3 + (blot - 0.5) * 0.4]
    },
  },
  { // wood: growth rings running along v, with open pores
    relief: 6,
    at: (u, v) => {
      const w = u * 11 + fbm(u, v, 3, 41) * 2.4, ring = Math.sqrt(Math.abs(Math.sin(Math.PI * w))),
        pore = sat((noise(u, v, 90, 14, 42) - 0.7) * 4)
      return [ring * 0.55 - pore * 0.35, 0.5 + (ring - 0.72) * 0.55 - pore * 0.2 + (noise(u, v, 22, 2, 43) - 0.5) * 0.3, 0.5 - (ring - 0.7) * 0.3 + pore * 0.3]
    },
  },
  { // obsidian: knapped flakes, each a tilted face with conchoidal ripples and a bright broken edge
    relief: 14,
    at: (u, v) => {
      const c = cells(u + (noise(u, v, 6, 6, 51) - 0.5) * 0.06, v, 5, 52), turn = hash(c.id, 3, 53) * Math.PI * 2,
        // ripples ring the point of the blow, off the flake, so they read as arcs and not as carved spirals
        ring = Math.hypot(c.dx - Math.cos(turn) * 1.1, c.dy - Math.sin(turn) * 1.1),
        tilt = c.dx * (hash(c.id, 0, 53) - 0.5) + c.dy * (hash(c.id, 1, 53) - 0.5),
        edge = sat(1 - (c.f2 - c.f1) * 9)
      return [tilt * 1.1 + Math.sin(ring * 20) * 0.018, 0.48 + edge * 0.35 + (hash(c.id, 2, 53) - 0.5) * 0.25, 0.3 + edge * 0.5]
    },
  },
  { // shell and pearl: growth ridges
    relief: 5,
    at: (u, v) => {
      const w = v * 9 + fbm(u, v, 4, 61) * 1.6, h = Math.pow(Math.abs(Math.sin(Math.PI * w)), 0.4)
      return [h * 0.7 + Math.sin(u * Math.PI * 2 * 14) * 0.1, 0.5 + (h - 0.75) * 0.3 + (fbm(u, v, 7, 62) - 0.5) * 0.25, 0.45 + (0.75 - h) * 0.5]
    },
  },
  { // coral: round polyps, each with a dimple
    relief: 9,
    at: (u, v) => {
      const c = cells(u, v, 11, 71), dome = Math.sqrt(Math.max(0, 1 - (c.f1 * 1.55) ** 2)), h = dome - sat(1 - c.f1 * 7) * 0.45
      return [h + fbm(u, v, 32, 72) * 0.15, 0.5 + (h - 0.55) * 0.45, 0.55 + (0.5 - h) * 0.3]
    },
  },
  { // stone, bone, jade: mottled and pitted
    relief: 8,
    at: (u, v) => {
      const pit = sat(1 - cells(u, v, 19, 81).f1 * 4.5)
      return [fbm(u, v, 7, 82) * 0.6 - pit * 0.2, 0.5 + (fbm(u, v, 4, 83) - 0.5) * 0.7 - pit * 0.07, 0.5 + (fbm(u, v, 9, 84) - 0.5) * 0.9]
    },
  },
  { // veins: broken, branching hairline cracks a rare piece glows through (mask in A); closed loops of noise read as doodles
    relief: 0,
    at: (u, v) => {
      const c = cells(u + (fbm(u, v, 6, 91) - 0.5) * 0.16, v + (fbm(u, v, 6, 94) - 0.5) * 0.16, 4, 93)
      return [0, sat(1 - (c.f2 - c.f1) * 26) * sat((noise(u, v, 3, 3, 92) - 0.56) * 5), 0.5]
    },
  },
]

export function surfaceData(size = SIZE) {
  const out = new Uint8Array(size * size * 4 * LAYERS), h = new Float32Array(size * size)
  RECIPE.forEach(({ relief, at }, layer) => {
    const base = layer * size * size * 4
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const [height, tone, rough] = at(x / size, y / size), i = y * size + x
        h[i] = height
        out[base + i * 4 + 2] = sat(rough) * 255
        out[base + i * 4 + 3] = sat(tone) * 255
      }
    const k = relief * (size / SIZE) * 0.5
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = y * size + x, o = base + i * 4
        const du = (h[y * size + wrap(x + 1, size)] - h[y * size + wrap(x - 1, size)]) * k,
          dv = (h[wrap(y + 1, size) * size + x] - h[wrap(y - 1, size) * size + x]) * k
        out[o] = sat(0.5 - du * 0.5) * 255
        out[o + 1] = sat(0.5 - dv * 0.5) * 255
      }
  })
  return out
}

let map: T.DataArrayTexture | undefined
function surfaceMap(): T.DataArrayTexture {
  if (map) return map
  map = new T.DataArrayTexture(surfaceData(), SIZE, SIZE, LAYERS)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

// ---------- which surface a material is ----------
export type Surface = 'metal' | 'obsidian' | 'wood' | 'hide' | 'cloth' | 'coral' | 'shell' | 'stone' | 'gloss' | 'soft-cloth' | 'soft-hide' | 'soft-mixed'
const BY_NAME: Record<string, Surface> = {
  metal: 'metal', acc: 'metal', guanin_gold: 'metal', aged_brass: 'metal', steel_toledo: 'metal', dark_iron: 'metal',
  obsidian: 'obsidian', obsidian_edge: 'obsidian', guayacan: 'wood', driftwood: 'wood', ebony: 'wood', leather: 'hide', tortoiseshell: 'hide',
  cord: 'cloth', cloth_teal: 'cloth', cloth_crimson: 'cloth', feather_red: 'hide', feather_teal: 'hide', feather_gold: 'hide', // the fur strokes pass for barbs
  pearl: 'shell', coral: 'coral', bone: 'stone', jade: 'stone', basalt: 'stone', slate: 'stone', gloss: 'gloss',
}
// `soft` is the catalogue's one matte class (cloth, hide, wood, bone, feather): the piece's weight and each pixel's colour tell them apart.
// Gems and the glow materials stay clean.
export function surfaceOf(material: string, weight?: ArmorWeight): Surface | undefined {
  if (material === 'soft') return weight === 'cloth' ? 'soft-cloth' : weight ? 'soft-hide' : 'soft-mixed'
  return Object.hasOwn(BY_NAME, material) ? BY_NAME[material] : undefined
}

const soft = (pale: number, brown: number, rest: number) =>
  `gPale ? ${pale}.0 : (diffuseColor.r > diffuseColor.g && diffuseColor.g > diffuseColor.b && diffuseColor.r > 1.7 * diffuseColor.b && gLum < 0.2) ? ${brown}.0 : ${rest}.0`
const PICK: Record<Surface, string> = {
  metal: `${METAL}.0`, obsidian: `${OBSIDIAN}.0`, wood: `${WOOD}.0`, hide: `${HIDE}.0`, cloth: `${CLOTH}.0`, coral: `${CORAL}.0`,
  shell: `${SHELL}.0`, stone: `${STONE}.0`,
  gloss: `gLum < 0.06 ? ${OBSIDIAN}.0 : diffuseColor.r > 2.0 * diffuseColor.g ? ${CORAL}.0 : gPale ? ${SHELL}.0 : ${STONE}.0`,
  'soft-cloth': soft(CLOTH, HIDE, CLOTH),
  'soft-hide': soft(STONE, HIDE, HIDE),
  'soft-mixed': soft(STONE, WOOD, CLOTH), // off armour a pale matte thing is bone or shell more often than cotton
}

// Lays the surface on a material. glow = the light a rare piece carries in its veins and grazing edges (static: nothing pulses).
export function dress(material: T.MeshStandardMaterial, surface: Surface, glow?: T.Color) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.gearMap = { value: surfaceMap() }
    if (glow) shader.uniforms.gearGlow = { value: glow }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 gearP;\nvarying vec3 gearN;\nvarying vec3 gearX;\nvarying vec3 gearY;\nvarying vec3 gearZ;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      gearP = position; gearN = normal;
      gearX = normalize(normalMatrix[0]); gearY = normalize(normalMatrix[1]); gearZ = normalize(normalMatrix[2]);`)
    const at = (scale: string, layer: string, plane: string) => `texture(gearMap, vec3(gearP.${plane} * ${scale}, ${layer}))`
    shader.fragmentShader = `uniform highp sampler2DArray gearMap;
      varying vec3 gearP;\nvarying vec3 gearN;\nvarying vec3 gearX;\nvarying vec3 gearY;\nvarying vec3 gearZ;
      ${glow ? 'uniform vec3 gearGlow;' : ''}
      ${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 gN = normalize(gearN);
      vec3 gW = pow(abs(gN), vec3(4.0)); gW /= max(0.0001, gW.x + gW.y + gW.z);
      float gLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      float gHi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
      bool gPale = gLum > 0.33 && gHi - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)) < 0.5 * gHi;
      float gL = ${PICK[surface]};
      // per layer: tiles per metre, relief, roughness change, light-and-dark, edge wear
      const vec4 gKs[8] = vec4[8](vec4(6.0, 0.24, 0.3, 0.4), vec4(11.0, 0.5, 0.2, 0.55), vec4(5.0, 0.55, 0.3, 0.7), vec4(4.0, 0.6, 0.35, 0.85),
        vec4(6.0, 0.8, 0.4, 0.7), vec4(7.0, 0.5, 0.35, 0.55), vec4(9.0, 0.9, 0.25, 0.7), vec4(5.0, 0.65, 0.4, 0.75));
      const float gEs[8] = float[8](1.0, 0.0, 0.25, 0.25, 0.8, 0.3, 0.0, 0.45);
      vec4 gK = gKs[int(gL)];
      vec4 gA = ${at('gK.x', 'gL', 'zy')}, gB = ${at('gK.x', 'gL', 'xz')}, gC = ${at('gK.x', 'gL', 'xy')};
      vec4 gS = gA * gW.x + gB * gW.y + gC * gW.z;
      vec2 ga = gA.rg * 2.0 - 1.0, gb = gB.rg * 2.0 - 1.0, gc = gC.rg * 2.0 - 1.0;
      vec3 gBump = vec3(0.0, ga.y, ga.x) * gW.x + vec3(gb.x, 0.0, gb.y) * gW.y + vec3(gc.x, gc.y, 0.0) * gW.z;
      // worn bright where the surface turns sharply (bevels, rims), broken up by the grain
      float gEdge = smoothstep(55.0, 190.0, length(fwidth(gN)) / max(length(fwidth(gearP)), 0.00001)) * gEs[int(gL)] * clamp(gS.a * 2.6 - 0.8, 0.0, 1.0);
      diffuseColor.rgb *= mix(1.0, gS.a * 2.0, gK.w) * (1.0 + gEdge * 0.7);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + (gS.b - 0.5) * gK.z - gEdge * 0.18, 0.07, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(normal + (gearX * gBump.x + gearY * gBump.y + gearZ * gBump.z) * gK.y);
      float gSide = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      if (int(gL) == ${SHELL}) diffuseColor.rgb *= 1.0 + 0.24 * cos(6.283 * (gSide * 1.4 + gS.a + vec3(0.0, 0.33, 0.67))); // nacre`)
    if (glow)
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float gVein = ${at('3.5', `${VEIN}.0`, 'zy')}.a * gW.x + ${at('3.5', `${VEIN}.0`, 'xz')}.a * gW.y + ${at('3.5', `${VEIN}.0`, 'xy')}.a * gW.z;
      totalEmissiveRadiance += gearGlow * (gVein * gVein * 0.8 + gSide * gSide * gSide * 0.16);`)
  }
  material.customProgramCacheKey = () => `gear-${surface}-${glow ? 'glow' : ''}`
}

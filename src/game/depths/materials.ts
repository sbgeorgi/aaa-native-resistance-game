// Temple stone (after the loop run's scan shader, with the g4 run's anti-tiling, pools and drip rings).
// Geometry contract: uv in METRES; float attribute `rise` = height above the floor (not needed when `instanced`).
// Textures: a Surface of ./assets (arm = R occlusion, G roughness, B height). Without `over` the overlay is painted in overTint.
import * as T from 'three'
import type { Surface } from './assets'
import { glow, lit } from './light'

export type StoneSet = Pick<Surface, 'map' | 'normalMap' | 'arm' | 'emissiveMap'> & { metalness?: number }
export type StoneOptions = {
  scale?: number // metres per tile
  tint?: number
  over?: Pick<StoneSet, 'map' | 'normalMap'> // moss, silt, salt
  overTint?: number // the overlay's colour when there is no `over` map
  overlay?: number
  glow?: number // strength of the set's emissive map
  wet?: number
  lava?: number // heat in the floor joints
  relief?: number // parallax depth in tiles; desktop only
  bump?: number
  metal?: number
  instanced?: boolean
  cut?: boolean // dissolve between camera and hero: walls and columns, never floors
  low: boolean
}

const pixel = (r: number, g: number, b: number) => {
  const t = new T.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1)
  t.needsUpdate = true
  return t
}
const black = pixel(0, 0, 0), white = pixel(255, 255, 255), flat = pixel(128, 128, 255)

const HEAD = /* glsl */ `
varying float vRise; varying vec3 vWP; varying vec3 vWN;
uniform sampler2D uArh, uOverC, uOverN, uEmisMap; uniform vec3 uTint, uOverTint; uniform float uOverFlat; uniform vec4 uMix; uniform float uBump, uTile, uRelief, uEmis;
uniform vec4 uFeet[20];
float dHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float dNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(dHash(i), dHash(i + vec2(1., 0.)), f.x), mix(dHash(i + vec2(0., 1.)), dHash(i + vec2(1., 1.)), f.x), f.y); }
`
const MAP = /* glsl */ `
vec2 sUv = vMapUv * uTile, dgx = dFdx(sUv), dgy = dFdy(sUv);
vec3 sN = normalize(vNormal);
#ifdef STONE_POM
float pom = uRelief * (1. - smoothstep(10., 22., length(vViewPosition)));
if (pom > .002) {
  vec3 e0 = dFdx(-vViewPosition), e1 = dFdy(-vViewPosition), p1 = cross(e1, sN), p0 = cross(sN, e0);
  vec3 tt = p1 * dgx.x + p0 * dgy.x, bb = p1 * dgx.y + p0 * dgy.y;
  float inv = inversesqrt(max(max(dot(tt, tt), dot(bb, bb)), 1e-12));
  vec3 vd = normalize(vViewPosition), vt = vec3(dot(vd, tt * inv), dot(vd, bb * inv), dot(vd, sN));
  float layer = 1. / mix(24., 10., clamp(vt.z, 0., 1.)), cur = 0.;
  vec2 go = -vt.xy / max(vt.z, .36) * pom * layer;
  float h = 1. - textureGrad(uArh, sUv, dgx, dgy).b, hp = h;
  for (int k = 0; k < 24; k++) { if (cur >= h) break; sUv += go; cur += layer; hp = h; h = 1. - textureGrad(uArh, sUv, dgx, dgy).b; }
  float af = h - cur, bf = hp - cur + layer;
  sUv -= go * clamp(af / min(af - bf, -1e-4), 0., 1.);
}
#endif
vec3 arh = textureGrad(uArh, sUv, dgx, dgy).rgb;
float up = smoothstep(.55, .86, vWN.y);
vec2 np = vWP.xz + vWP.y * vec2(.63, .41);
float nz = dNoise(np * .33) * .58 + dNoise(np * 1.21) * .42;
float corner = uFieldOn > .5 ? 1. - clamp(texture2D(uField, (vWP.xz + vWN.xz * .35 - uBox.xy) * uBox.zw).a, 0., 1.) : 0.;
float over = uMix.x <= 0. ? 0. : smoothstep(.56, .78, nz + uMix.x * .5 + corner * .18 * up + (1. - up) * exp(-max(vRise, 0.) * 1.4) * .2 - arh.b * .34 - .14);
// a second, four times larger reading of the same stone breaks the tile grid
const vec3 SW = vec3(.3, .6, .1);
float mean = dot(textureLod(map, vec2(.5), 16.).rgb, SW), big = dot(texture2D(map, sUv * .23 + .37).rgb, SW) / max(mean, .02);
vec3 stoneC = textureGrad(map, sUv, dgx, dgy).rgb * uTint * mix(1., clamp(big, .5, 1.6), .55);
stoneC *= mix(.45, 1.08, smoothstep(0., .7, arh.r)) * (.78 + .44 * dNoise(vWP.xz * .13 + 7.));
vec2 oUv = sUv * 1.37;
vec3 overC = texture2D(uOverC, oUv).rgb * uOverTint * mix(.7 + .45 * nz, (.45 + .9 * dNoise(vWP.xz * 5.3 + vWP.y * 3.1)) * (.4 + 2.6 * dot(stoneC, SW)), uOverFlat);
// near-black stones (star slate, basalt) are lifted so torchlight still finds their shape
stoneC = mix(stoneC * clamp(.065 / max(mean, .01), 1., 2.4), overC, over);
stoneC *= mix(.42, 1., smoothstep(-.1, 1.6, vRise + up * 2.)) * mix(1., .52, corner * corner);
float touch = 1.;
if (up > .5) for (int i = 0; i < 20; i++) {
  vec4 ft = uFeet[i];
  if (ft.w <= 0.) break;
  if (abs(vWP.y - ft.y) < .5) touch *= 1. - .72 * (1. - smoothstep(ft.w * .25, ft.w, distance(vWP.xz, ft.xz)));
}
stoneC *= touch;
float pud = up * smoothstep(.45, .72, dNoise(vWP.xz * .21 + 3.7) * .66 + dNoise(vWP.xz * .71) * .34 + uMix.y * .4 - .16);
float fill = clamp((pud * 1.35 - arh.b * .9) * 5., 0., 1.) * smoothstep(.02, .14, uMix.y);
// on walls the damp runs down in streaks
float damp = uMix.y * max(.3 + .7 * nz, (1. - up) * smoothstep(.5, .8, dNoise(vec2((vWP.x + vWP.z) * 2.1, vWP.y * .22))) * 1.3);
stoneC *= mix(1., .7, damp) * mix(1., .5, fill);
float sRough = mix(mix(arh.g, .93, over), .15, fill) * mix(1., .6, damp);
float heat = uMix.z * up * smoothstep(.5, .1, arh.b) * smoothstep(.42, .7, dNoise(vWP.xz * .17 + vec2(uNow * .018, 3.)) + .1 * sin(uNow * .7 + vWP.x * .3));
diffuseColor.rgb *= stoneC;
`
const NORMAL = /* glsl */ `
vec3 mN = textureGrad(normalMap, sUv, dgx, dgy).xyz * 2. - 1.;
vec3 oN = texture2D(uOverN, oUv).xyz * 2. - 1.;
mN = mix(vec3(mN.xy * uBump, mN.z), vec3(oN.xy * 1.2, oN.z), over);
mN.xy *= 1. - fill * .95;
// drips ring the pools
vec2 pq = vWP.xz * 1.1, pf = fract(pq) - .5;
float pr = dHash(floor(pq)), pt = fract(uNow * .42 + pr), pd = length(pf);
float ring = sin((pd - pt * .5) * 52.) * smoothstep(.09, 0., abs(pd - pt * .5)) * (1. - pt) * step(.55, pr);
mN.xy += fill * (pf / max(pd, .02) * ring * .5 + .012 * vec2(sin(vWP.x * 9. + uNow * 2.1), cos(vWP.z * 8. - uNow * 1.7)));
normal = normalize(tbn * normalize(mN));
`

export function stone(set: StoneSet, o: StoneOptions) {
  for (const t of [set.map, set.normalMap, set.arm, set.emissiveMap, o.over?.map, o.over?.normalMap]) if (t) t.wrapS = t.wrapT = T.RepeatWrapping
  for (const t of [set.map, set.emissiveMap, o.over?.map]) if (t) t.colorSpace = T.SRGBColorSpace
  const mat = new T.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap, roughness: 1, metalness: o.metal ?? set.metalness ?? 0 })
  const own = {
    uArh: { value: set.arm }, uOverC: { value: o.over?.map ?? white }, uOverN: { value: o.over?.normalMap ?? flat },
    uOverTint: { value: new T.Color(o.over ? 0xffffff : (o.overTint ?? 0x4a5a26)) }, uOverFlat: { value: o.over ? 0 : 1 },
    uEmisMap: { value: set.emissiveMap ?? black }, uEmis: { value: set.emissiveMap ? (o.glow ?? 1) : 0 },
    uTint: { value: new T.Color(o.tint ?? 0xffffff) }, uBump: { value: o.bump ?? 1.35 },
    uTile: { value: 1 / (o.scale ?? 3.5) }, uRelief: { value: o.relief ?? 0.035 },
    uMix: { value: new T.Vector4(o.overlay ?? 0, o.wet ?? 0, o.lava ?? 0, 0) },
  }
  // above the torches the walls fade into the dark instead of glowing to the top
  const defined = mat as unknown as { defines: Record<string, string> }
  defined.defines = { ...defined.defines, FIELD_STONE: '', FIELD_PUDDLE: '', FIELD_RISE: '(1. / (1. + pow(max(0., vRise - 1.9) * .5, 2.)))', ...(o.low ? {} : { STONE_POM: '' }) }
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own, glow)
    shader.vertexShader = 'attribute float rise; varying float vRise; varying vec3 vWP; varying vec3 vWN;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 swp = vec4(position, 1.); vec3 swn = objectNormal;
      #ifdef USE_INSTANCING
        swp = instanceMatrix * swp; swn = mat3(instanceMatrix) * swn;
      #endif
      vWP = (modelMatrix * swp).xyz; vWN = normalize(mat3(modelMatrix) * swn);
      vRise = ${o.instanced ? 'swp.y - instanceMatrix[3].y' : 'rise'};`)
    lit(shader, o.cut)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(sRough, .04, 1.);')
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(3.2, .55, .05) * heat * (.75 + .25 * sin(uNow * 1.3 + vWP.z));
        totalEmissiveRadiance += vec3(.06, .006, .001) * uMix.z * (1. - up) * exp(-max(vRise, 0.) * 2.6) * (.5 + arh.r);
        totalEmissiveRadiance += textureGrad(uEmisMap, sUv, dgx, dgy).rgb * uEmis * (1.5 + .6 * sin(uNow * 1.1 + vWP.x * .4 + vWP.z * .3));`)
      .replace('#include <aomap_fragment>', 'float ambientOcclusion = arh.r * mix(1., .4, corner) * mix(1., .58, smoothstep(1.8, 5., vRise)) * mix(1., touch, .6); reflectedLight.indirectDiffuse *= ambientOcclusion; reflectedLight.indirectSpecular *= mix(ambientOcclusion, 1., fill);')
      // after lit(): these sit between <common> and the field's uniforms, which MAP reads
      .replace('#include <common>', '#include <common>\n' + HEAD)
  }
  mat.customProgramCacheKey = () => `tb-stone-${o.instanced ? 1 : 0}${o.cut ? 1 : 0}${o.low ? 1 : 0}`
  return mat
}

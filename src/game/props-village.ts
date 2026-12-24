import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Assets } from './assets'

// The village's own dressing (0.30): woven banners, weathered huts and painted jars in place of the flat-coloured kit pieces
const shared = <V extends { userData: Record<string, unknown> }>(v: V) => ((v.userData.sharedAsset = true), v)

// ---------------------------------------------------------------- the banner's cloth, painted once
const W = 512, H = 1024
export type Dye = { ground: string; dark: string; light: string; accent: string }
const DYES: Dye[] = [
  { ground: '#8e2a1c', dark: '#2a130f', light: '#e9d8b0', accent: '#c98a2b' }, // madder red
  { ground: '#1f3a5c', dark: '#0f1a2a', light: '#e6dcc0', accent: '#b4582c' }, // indigo
  { ground: '#1d5a4b', dark: '#0d231e', light: '#e8dab2', accent: '#c4892e' }, // jade
]

/** A woven cotton cloth, 1:2, fringe cut out in alpha; `worn` rots holes and rips into it (the temples'). */
export function clothMap(d: Dye, seed: number, worn = false) {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const fill = (color: string, x: number, y: number, w: number, h: number) => { c.fillStyle = color; c.fillRect(x, y, w, h) }
  const poly = (color: string, pts: number[]) => {
    c.fillStyle = color
    c.beginPath()
    for (let i = 0; i < pts.length; i += 2) c[i ? 'lineTo' : 'moveTo'](pts[i], pts[i + 1])
    c.closePath()
    c.fill()
  }
  const end = 910 // the woven body ends here; below it the warp hangs loose
  fill(d.ground, 0, 0, W, end)
  for (const x of [0, W - 34]) { // selvage stripes
    fill(d.dark, x, 0, 34, end)
    fill(d.accent, x + 12, 0, 10, end)
  }
  const teeth = (y: number, h: number, n: number, color: string, down = false) => {
    const w = (W - 68) / n
    for (let i = 0; i < n; i++) poly(color, down ? [34 + i * w, y, 34 + (i + 1) * w, y, 34 + (i + 0.5) * w, y + h] : [34 + i * w, y + h, 34 + (i + 1) * w, y + h, 34 + (i + 0.5) * w, y])
  }
  const band = (y: number) => {
    fill(d.dark, 34, y, W - 68, 86)
    c.strokeStyle = d.light
    c.lineWidth = 11
    c.lineJoin = 'miter'
    const w = (W - 68) / 4
    for (let i = 0; i < 4; i++) { // the stepped fret: stairs that turn back on themselves
      const x = 34 + i * w
      c.beginPath()
      for (const [i2, [px, py]] of [[6, 70], [6, 52], [30, 52], [30, 34], [54, 34], [54, 16], [w - 12, 16], [w - 12, 52], [w - 36, 52], [w - 36, 36]].entries()) c[i2 ? 'lineTo' : 'moveTo'](x + px, y + py)
      c.stroke()
    }
    fill(d.accent, 34, y - 14, W - 68, 10)
    fill(d.accent, 34, y + 90, W - 68, 10)
  }
  fill(d.dark, 0, 0, W, 46)
  teeth(46, 40, 10, d.light, true)
  band(118)
  // the sun face in the middle: rays, rings, two ringed eyes and a square-toothed mouth
  const cx = W / 2, cy = 500
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2, r = i % 2 ? 214 : 190
    poly(i % 2 ? d.accent : d.light, [cx + Math.cos(a - 0.13) * 160, cy + Math.sin(a - 0.13) * 160, cx + Math.cos(a) * r, cy + Math.sin(a) * r, cx + Math.cos(a + 0.13) * 160, cy + Math.sin(a + 0.13) * 160])
  }
  const disc = (color: string, x: number, y: number, r: number) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill() }
  disc(d.light, cx, cy, 160)
  disc(d.dark, cx, cy, 138)
  disc(d.accent, cx, cy, 118)
  disc(d.dark, cx, cy, 102)
  for (const x of [cx - 45, cx + 45]) {
    disc(d.light, x, cy - 28, 34)
    disc(d.dark, x, cy - 28, 21)
    disc(d.accent, x, cy - 28, 9)
  }
  fill(d.light, cx - 58, cy + 28, 116, 42)
  fill(d.dark, cx - 58, cy + 45, 116, 8)
  for (let x = cx - 34; x < cx + 50; x += 23) fill(d.dark, x, cy + 28, 7, 42)
  band(742)
  teeth(848, 40, 10, d.light)
  fill(d.dark, 0, 888, W, end - 888)
  // wear: sun-bleached patches, water stains, mud toward the hem
  for (let i = 0; i < 90; i++) {
    const x = rnd() * W, y = rnd() * end, r = 30 + rnd() * 110, g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, rnd() < 0.5 ? 'rgba(255,236,196,0.09)' : 'rgba(30,18,8,0.11)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    fill(g as unknown as string, x - r, y - r, r * 2, r * 2)
  }
  const mud = c.createLinearGradient(0, 640, 0, end)
  mud.addColorStop(0, 'rgba(92,64,38,0)')
  mud.addColorStop(1, 'rgba(92,64,38,0.34)')
  fill(mud as unknown as string, 0, 640, W, end - 640)
  // fringe: knotted tassel strands of the warp, each its own length
  for (let x = 4; x < W - 6; x += 14) {
    const len = 70 + rnd() * 42, lean = (rnd() - 0.5) * 14
    for (let k = 0; k < 3; k++) {
      c.strokeStyle = k === 1 ? d.light : d.ground
      c.lineWidth = 3.6
      c.beginPath()
      c.moveTo(x + 2 + k * 3, end - 4)
      c.quadraticCurveTo(x + 5 + lean, end + len * 0.5, x + 5 + lean + (k - 1) * 4, end + len)
      c.stroke()
    }
    fill(d.accent, x + 1, end + 6, 10, 9)
  }
  if (worn) { // generations underground: grime down from the rod, moth holes, rips up from the hem
    const grime = c.createLinearGradient(0, 0, 0, end)
    grime.addColorStop(0, 'rgba(12,8,6,0.55)')
    grime.addColorStop(0.3, 'rgba(12,8,6,0.05)')
    grime.addColorStop(1, 'rgba(12,8,6,0.35)')
    fill(grime as unknown as string, 0, 0, W, end)
    c.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 4; i++) {
      const x = 50 + rnd() * (W - 100), tall = 90 + rnd() * 230, wide = 16 + rnd() * 30
      poly('#000', [x - wide, H, x - wide * 0.3, H - tall * 0.6, x + rnd() * 20 - 10, H - tall, x + wide * 0.4, H - tall * 0.5, x + wide, H])
    }
    for (let i = 0; i < 9; i++) {
      const x = 40 + rnd() * (W - 80), y = 200 + rnd() * 660, r = 4 + rnd() * 12
      poly('#000', [x - r, y, x - r * 0.3, y - r * 0.8, x + r * 0.7, y - r * 0.4, x + r, y + r * 0.3, x, y + r])
    }
    c.globalCompositeOperation = 'source-over'
  }
  // the weave itself: warp and weft threads, slubs of hand-spun cotton
  const img = c.getImageData(0, 0, W, H), px = img.data
  const warp = Array.from({ length: W }, () => rnd()), weft = Array.from({ length: H }, () => rnd())
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = (y * W + x) * 4
    if (!px[q + 3]) continue
    const over = ((x >> 2) + (y >> 2)) & 1
    const m = (over ? 0.9 + warp[x >> 2] * 0.26 : 0.82 + weft[y >> 2] * 0.3) * ((x & 3) === 0 || (y & 3) === 0 ? 0.82 : 1.04)
    px[q] = Math.min(255, px[q] * m)
    px[q + 1] = Math.min(255, px[q + 1] * m)
    px[q + 2] = Math.min(255, px[q + 2] * m)
  }
  c.putImageData(img, 0, 0)
  const t = new T.CanvasTexture(canvas)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 8
  return shared(t)
}

// Wind in the cloth: `sway` is 0 at the yard and 1 at the fringe
function windCloth(map: T.Texture, time: T.IUniform<number>) {
  const m = new T.MeshStandardMaterial({ map, alphaTest: 0.45, roughness: 0.93, side: T.DoubleSide, envMapIntensity: 0.7, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.07 })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.bannerTime = time
    if (!shader.vertexShader.includes('#include <begin_vertex>')) throw new Error('banner: no begin_vertex')
    shader.vertexShader = 'attribute float sway; uniform float bannerTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * .37 + instanceMatrix[3].z * .71;
        #else
          float ph = modelMatrix[3].x * .37 + modelMatrix[3].z * .71;
        #endif
        float gust = .65 + .35 * sin(bannerTime * .55 + ph);
        transformed.z += (sin(bannerTime * 2.2 + ph - position.y * 3.4 + position.x * 2.3) * .1 + sin(bannerTime * 4.3 + ph * 2. - position.y * 6.5 - position.x * 5.) * .03 + .07) * sway * gust;
        transformed.x += sin(bannerTime * 1.6 + ph - position.y * 2.) * .035 * sway * sway;
      }`)
  }
  m.customProgramCacheKey = () => 'tb-banner-030'
  return shared(m)
}

const made = new WeakMap<T.IUniform<number>, T.Group[]>()

/** The village standards, one per dye; null outside a browser (node checks), where the kit banner stays. */
export function banners(tx: Assets['textures'], time: T.IUniform<number>) {
  if (typeof document === 'undefined') return null
  let kit = made.get(time)
  if (kit) return kit
  const at = (g: T.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1)))
    return g
  }
  // pole, yard, carved top and feathers' quills
  const wood = mergeGeometries([
    at(new T.CylinderGeometry(0.042, 0.064, 2.86, 9), 0, 1.33, 0),
    at(new T.CylinderGeometry(0.03, 0.03, 1.12, 8), 0, 2.56, 0.062, 0, 0, Math.PI / 2),
    at(new T.ConeGeometry(0.06, 0.22, 6), 0, 2.93, 0),
    at(new T.TorusGeometry(0.085, 0.02, 5, 14), 0, 3.08, 0),
    at(new T.SphereGeometry(0.036, 8, 6), 0, 3.08, 0),
  ])
  const wraps: T.BufferGeometry[] = []
  for (const k of [-1, 1]) for (let i = 0; i < 4; i++) wraps.push(at(new T.TorusGeometry(0.062, 0.009, 4, 12), 0, 2.555 + k * (i - 1.5) * 0.014, 0.03, Math.PI / 2 + k * 0.5, 0, 0))
  for (let i = 0; i < 5; i++) wraps.push(at(new T.TorusGeometry(0.04, 0.011, 4, 10), -0.43 + i * 0.215, 2.545, 0.064, 0, Math.PI / 2, 0)) // loops that carry the cloth
  for (const x of [-0.52, 0.52]) {
    for (let i = 0; i < 3; i++) wraps.push(at(new T.TorusGeometry(0.034, 0.009, 4, 10), x + i * 0.018 - 0.018, 2.56, 0.062, 0, Math.PI / 2, 0))
    wraps.push(at(new T.CylinderGeometry(0.006, 0.006, 0.34, 4), x, 2.39, 0.062))
    wraps.push(at(new T.ConeGeometry(0.035, 0.13, 7), x, 2.17, 0.062))
  }
  for (let i = 0; i < 5; i++) wraps.push(at(new T.TorusGeometry(0.062, 0.011, 4, 12), 0, 0.42 + i * 0.024, 0, Math.PI / 2, 0, 0))
  const rope = mergeGeometries(wraps)
  const cloth = new T.PlaneGeometry(0.9, 1.72, 14, 30).translate(0, 1.66, 0)
  const p = cloth.attributes.position, sway = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), down = (2.52 - p.getY(i)) / 1.72
    sway[i] = Math.min(1, down * 1.15)
    p.setZ(i, 0.096 + Math.sin(x * 13) * 0.024 * down + Math.cos(x * 3.4) * 0.02)
  }
  cloth.setAttribute('sway', new T.BufferAttribute(sway, 1))
  cloth.computeVertexNormals()
  for (const g of [wood, rope, cloth]) shared(g)
  const timber = shared(new T.MeshStandardMaterial({ map: tx.bark, normalMap: tx.barkNormal, color: 0xb98a62, roughness: 0.88 }))
  const cord = shared(new T.MeshStandardMaterial({ color: 0xc7ab78, roughness: 0.97 }))
  kit = DYES.map((dye, i) => {
    const group = new T.Group()
    for (const [g, m] of [[wood, timber], [rope, cord], [i ? cloth.clone() : cloth, windCloth(clothMap(dye, 77 + i * 131), time)]] as const) {
      const mesh = new T.Mesh(shared(g), m)
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
    }
    return group
  })
  made.set(time, kit)
  return kit
}

// ---------------------------------------------------------------- huts: grounded, shaded under the eaves, each aged its own way
type Weather = { roof?: boolean; eave?: boolean; warm?: number; strands?: boolean }
function weathered(mat: T.MeshStandardMaterial, o: Weather) {
  const prior = mat.onBeforeCompile, key = mat.customProgramCacheKey()
  mat.onBeforeCompile = (shader, gl) => {
    prior.call(mat, shader, gl)
    if (!shader.fragmentShader.includes('#include <color_fragment>')) throw new Error('hut: no color_fragment')
    shader.vertexShader = 'varying vec3 vHut; varying float vHutSeed;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vHut = position;
      vec4 hutAt = vec4(0., 0., 0., 1.);
      #ifdef USE_INSTANCING
        hutAt = instanceMatrix * hutAt;
      #endif
      hutAt = modelMatrix * hutAt;
      vHutSeed = fract(sin(dot(hutAt.xz, vec2(12.9898, 78.233))) * 43758.5453);`)
    shader.fragmentShader = `varying vec3 vHut; varying float vHutSeed;
      float hutHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
      float hutNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hutHash(i), hutHash(i + vec2(1., 0.)), f.x), mix(hutHash(i + vec2(0., 1.)), hutHash(i + vec2(1., 1.)), f.x), f.y); }
      ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        float round_ = atan(vHut.x, vHut.z);
        float blot = hutNoise(vec2(round_ * 4., vHut.y * 1.7) + vHutSeed * 37.);
        float streak = hutNoise(vec2(round_ * 26. + vHutSeed * 9., vHut.y * .8));
        float lum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
        // weathering: some huts silvered by sun, some still golden
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(1.04, .98, .88), vHutSeed * ${o.roof ? '.34' : '.25'});
        diffuseColor.rgb *= (.84 + .28 * fract(vHutSeed * 7.31)) * (.78 + .44 * blot) * ${o.roof ? '(.74 + .46 * streak)' : '(.92 + .14 * streak)'};
        // splashed earth and damp at the foot
        float foot = 1. - smoothstep(.05, 1., vHut.y - blot * .45);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.56, .43, .3), foot);
        ${o.eave ? 'diffuseColor.rgb *= 1. - .42 * smoothstep(1.35, 2.15, vHut.y) * (1. - smoothstep(2.45, 2.7, vHut.y));' : ''}
      }${o.strands ? `
      #ifdef USE_MAP
      {
        // close up the thatch picture is stretched: the same strands again, finer, only while it is magnified
        float near = 1. - smoothstep(.35, 1., length(fwidth(vMapUv)) * float(textureSize(map, 0).x));
        vec3 fine = texture2D(map, vMapUv * 3.7).rgb, mean = textureLod(map, vMapUv, 12.).rgb;
        diffuseColor.rgb *= mix(vec3(1.), fine / max(mean, vec3(.02)), .45 * near);
      }
      #endif` : ''}`)
  }
  mat.customProgramCacheKey = () => `${key}|tb-hut-031-${o.roof ? 1 : 0}${o.eave ? 1 : 0}${o.strands ? 1 : 0}`
  if (o.warm !== undefined) mat.color.multiply(new T.Color(o.warm))
  mat.needsUpdate = true
}

const done = new WeakSet<object>()
/** Once per loaded set of assets: the palm house and the small bohio get a finer weave, grounding and age. */
export function weatherHuts(assets: Assets) {
  if (done.has(assets)) return
  done.add(assets)
  assets.house.traverse((o) => {
    if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshStandardMaterial)) return
    const m = o.material, kind = m.name
    // a glTF picture loads with anisotropy 1, which smears a roof or wall seen at a slant
    for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap]) if (t) { if (kind === 'cane') t.repeat.set(2, 2); t.anisotropy = assets.compact ? 2 : 8; t.needsUpdate = true }
    weathered(m, kind === 'thatch' ? { roof: true, strands: !assets.compact, warm: 0xf0e2c4 } : kind === 'cane' ? { eave: true, warm: 0xf2ddb8 } : { eave: true, warm: 0xc49a72 })
  })
  // the bohio shares its cloth-atlas material with the pier and the stall: it takes a copy of its own
  const own = new Map<T.Material, T.MeshStandardMaterial>()
  assets.models.bohio?.traverse((o) => {
    if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshStandardMaterial)) return
    let m = own.get(o.material)
    if (!m) {
      own.set(o.material, (m = shared(o.material.clone())))
      weathered(m, { roof: true, warm: 0xe8d6b8 })
    }
    o.material = m
  })
}

// ---------------------------------------------------------------- heliconia for the kit's flat red spikes
/** The leaf's picture, multiplied over its colour, and its relief: a pale mid vein, slanting ribs, patches, a dry rim and a few tears.
 *  The strip left of u = 0.1 stays white for the stalks and flowers. */
function heliconiaSkin() {
  const w = 128, h = 256, map = new Uint8Array(w * h * 4), bump = new Uint8Array(w * h * 4)
  const tears = [[-1, 0.3, 0.17], [1, 0.46, 0.2], [-1, 0.6, 0.09], [1, 0.71, 0.25], [1, 0.19, 0.3]] // side, height, how deep
  const hash = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n) }
  const soft = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy)
    return T.MathUtils.lerp(T.MathUtils.lerp(hash(i, j), hash(i + 1, j), sx), T.MathUtils.lerp(hash(i, j + 1), hash(i + 1, j + 1), sx), sy)
  }
  const across = (u: number) => (u - 0.55) / 0.9 // -0.5..0.5 over the blade
  const rib = (x: number, v: number) => v - Math.abs(x) * 0.34 // ribs climb from the mid vein to the edge
  const height = (u: number, v: number) => {
    const x = across(u), mid = Math.exp(-((x / 0.035) ** 2))
    return mid * 2.2 + (1 - mid) * (Math.sin(rib(x, v) * 150) * 0.5 + Math.sin(rib(x, v) * 47) * 0.45)
  }
  for (let j = 0, n = 0; j < h; j++) for (let i = 0; i < w; i++, n += 4) {
    const u = (i + 0.5) / w, v = (j + 0.5) / h, x = across(u), d = Math.abs(x), r = rib(x, v)
    let c = [1, 1, 1], alpha = 1
    if (u > 0.1) {
      const patch = soft(u * 5, v * 9), fine = soft(u * 34, v * 60), rr = r + (soft(u * 7, v * 17) - 0.5) * 0.035, vein = Math.max(0, Math.sin(rr * 150)) ** 6
      const k = 0.5 + patch * 0.95 + fine * 0.2, groove = Math.max(0, -Math.sin(rr * 150)) ** 3
      c = [0.15 * k + vein * 0.09 + patch * patch * 0.16, 0.3 * k + vein * 0.13, 0.52 * k].map((q) => q * (1 - groove * 0.16))
      const mid = 1 - T.MathUtils.smoothstep(d, 0.008, 0.036)
      c = c.map((q, i) => q + ([0.9, 0.95, 0.8][i] - q) * mid)
      // the rim and the tip dry out to brown, further in where the noise bites
      const dry = T.MathUtils.smoothstep(Math.max(d * 1.84, v) + (soft(u * 11, v * 21) - 0.5) * 0.3, 0.92, 1.04)
      c = [T.MathUtils.lerp(c[0], 0.46, dry), T.MathUtils.lerp(c[1], 0.24, dry), T.MathUtils.lerp(c[2], 0.3, dry)]
      for (const [side, at, depth] of tears) if (x * side > 0 && d > depth && Math.abs(r + (soft(u * 30, at * 9) - 0.5) * 0.02 - at) < (d - depth) * 0.3) alpha = 0
    }
    map.set([...c.map((q) => Math.round(255 * Math.min(1, q) ** (1 / 2.2))), alpha * 255], n)
    const e = 1 / 256
    const nx = u > 0.1 ? -(height(u + e, v) - height(u - e, v)) * 0.22 : 0, ny = u > 0.1 ? -(height(u, v + e) - height(u, v - e)) * 0.22 : 0, l = Math.hypot(nx, ny, 1)
    bump.set([nx / l, ny / l, 1 / l].map((q) => Math.round(127.5 + 127.5 * q)).concat(255), n)
  }
  const texture = (data: Uint8Array) => {
    const t = new T.DataTexture(data, w, h)
    t.magFilter = T.LinearFilter
    t.minFilter = T.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = 8
    t.needsUpdate = true
    t.userData.sharedAsset = true
    return t
  }
  const colour = texture(map)
  colour.colorSpace = T.SRGBColorSpace
  return { map: colour, normalMap: texture(bump) }
}

let clump: T.Mesh | null = null
/** A heliconia clump: broad ribbed, torn leaves round three hanging flower stems, one mesh of about a thousand triangles. */
export function heliconia() {
  if (clump) return clump.clone()
  let s = 4177
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const pos: number[] = [], col: number[] = [], uvs: number[] = [], idx: number[] = []
  const tone = new T.Color(), p = new T.Vector3()
  const vert = (v: T.Vector3, c: T.Color, u = 0.04, w = 0.5) => { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); uvs.push(u, w); return pos.length / 3 - 1 }
  /** a ribbon along `at(t)`, `wide(t)` to each side and creased along its middle; `leaf` lays the leaf picture on it */
  const blade = (n: number, at: (t: number) => T.Vector3, side: T.Vector3, wide: (t: number) => number, crease: number, paint: (t: number, edge: number) => number, leaf?: { flip: number; wave: number }) => {
    let last: number[] = []
    const cols = leaf ? [-1, -0.5, 0, 0.5, 1] : [-1, 0, 1]
    for (let i = 0; i <= n; i++) {
      const t = i / n, c = at(t), w = wide(t)
      const row = cols.map((e) => {
        const ripple = leaf ? Math.abs(e) * w * 0.22 * Math.sin(t * 17 + leaf.wave + e * 2) : 0
        p.copy(c).addScaledVector(side, e * w).setY(c.y + Math.abs(e) * w * crease + ripple)
        // the picture runs the blade's length; the stalk below it is all mid vein
        const along = leaf ? Math.max(0, (t - 0.25) / 0.75) : 0.5
        return vert(p, tone.set(paint(t, Math.abs(e))), leaf ? (t < 0.3 ? 0.55 : 0.55 + e * leaf.flip * 0.45) : 0.04, along)
      })
      if (i) for (let k = 0; k < cols.length - 1; k++) idx.push(last[k], row[k], row[k + 1], last[k], row[k + 1], last[k + 1])
      last = row
    }
  }
  const mix = (a: number, b: number, t: number) => new T.Color(a).lerp(new T.Color(b), t).getHex()
  for (let i = 0; i < 9; i++) { // leaves: a stalk, then a paddle that arches out and droops at the tip
    const a = i * 2.4 + rnd() * 0.5, reach = 0.24 + rnd() * 0.3, tall = 0.42 + rnd() * 0.5, out = new T.Vector3(Math.cos(a), 0, Math.sin(a)), side = new T.Vector3(-out.z, 0, out.x)
    const green = rnd(), lay = (t: number) => new T.Vector3(out.x * reach * t * 1.5, tall * Math.sin(t * 2.2) * (0.4 + 0.6 * Math.min(1, t * 2.4)), out.z * reach * t * 1.5)
    // old leaves low and deep, young ones yellow-green
    const young = green > 0.72, hue = young ? 0xa6b83a : mix(0x567a34, 0x839c2e, green)
    blade(10, lay, side, (t) => (t < 0.28 ? 0.009 : 0.115 * Math.sin(((t - 0.28) / 0.72) * Math.PI) ** 0.65 + 0.004), 0.35, () => hue, { flip: i % 2 ? 1 : -1, wave: a * 3 })
  }
  for (let k = 0; k < 3; k++) { // flower stems: boat bracts stepping left and right down a red spine
    const a = k * 2.2 + 0.7, x = Math.cos(a) * 0.09, z = Math.sin(a) * 0.09, tall = 0.62 + k * 0.13, side = new T.Vector3(-Math.sin(a), 0, Math.cos(a))
    blade(3, (t) => new T.Vector3(x * (0.4 + t), t * tall, z * (0.4 + t)), side, () => 0.012, 0, () => 0x3c5418)
    for (let i = 0; i < 5; i++) {
      const lr = i % 2 ? 1 : -1, y = tall - i * 0.062, size = 0.13 - i * 0.004
      const from = new T.Vector3(x * 1.4, y, z * 1.4), to = side.clone().multiplyScalar(lr * size).add(from).setY(y + 0.07)
      const across = new T.Vector3(Math.cos(a), 0, Math.sin(a))
      blade(4, (t) => from.clone().lerp(to, t).setY(y + (to.y - y) * t * t - 0.018 * Math.sin(t * Math.PI)), across, (t) => 0.034 * (1 - t) ** 0.8, 0.9, (t, e) =>
        t > 0.7 ? 0xe8b21e : e ? mix(0xa81c14, 0xd2551a, t) : 0x8a120e)
    }
  }
  const g = shared(new T.BufferGeometry())
  g.userData.bloom = true
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  const skin = heliconiaSkin()
  const material = shared(new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.42, envMapIntensity: 0.6, alphaTest: 0.5, ...skin, normalScale: new T.Vector2(0.8, 0.8) }))
  material.onBeforeCompile = (shader) => {
    if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) throw new Error('heliconia: no lights_fragment_end')
    // light through a thin leaf: its shaded side stays green, not black
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.3, 0.36, 0.1) * clamp(directionalLights[0].color.g / 2.6, 0.1, 1.0);
      #endif`)
  }
  material.customProgramCacheKey = () => 'heliconia30'
  clump = new T.Mesh(g, material)
  clump.castShadow = clump.receiveShadow = true
  return clump.clone()
}

// ---------------------------------------------------------------- jars and baskets for the flat clay pots
/** Three painted jars and a basket of fruit (village_props.py); null when the villagers' things did not load. */
export function potCluster(assets: Assets) {
  const jar = assets.village?.getObjectByName('Jar'), basket = assets.village?.getObjectByName('Basket')
  if (!jar || !basket) return null
  const group = new T.Group()
  for (const [src, x, z, size, yaw, tip] of [[jar, -0.08, -0.06, 2.5, 0.4, 0], [jar, 0.34, 0.12, 1.75, 2.1, 0], [jar, -0.36, 0.3, 1.3, 4, 1], [basket, 0.14, 0.42, 1.25, 1.2, 0]] as const) {
    const o = src.clone()
    o.position.set(x, tip ? 0.17 : -0.02, z)
    o.rotation.set(0, yaw, tip ? 1.45 : 0, 'YXZ')
    o.scale.setScalar(size)
    o.traverse((m) => { if (m instanceof T.Mesh) m.castShadow = m.receiveShadow = true })
    group.add(o)
  }
  return group
}

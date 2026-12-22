import * as T from 'three'
import { gearArt } from '@/ui/armory/art'
import { RARITIES_ORDER, RARITY_COLORS, type ItemInstance, type Rarity } from './items'
import { GROUND_TTL_S, type Mote } from './simulation'
import { ground } from './world'

// A dropped item on the ground: T3's groundItems entity (simulation.ts, C4). Read-only here.
interface GroundItemLike {
  item: ItemInstance
  x: number
  z: number
  age: number // seconds since the drop
  born?: number
  from?: { x: number; z: number }
}
// What the picture needs from the simulation
interface LootWorld {
  time: number
  j: { x: number; z: number }
  y: number
  motes: readonly Mote[]
  settings: { motion: boolean }
}

// Beam height runs from 6 m (normal) to 14 m (ancestral) (spec 9.1, DESIGN). Rarities between them are spaced evenly by RARITIES_ORDER.
const BEAM_MIN_H = 6
const BEAM_MAX_H = 14
// Spec 9.1: the beam fades after 60 s unpicked (GROUND_TTL_S, the item expires then). shortcut: no spec fade length, 8 s by eye
const FADE_S = 8
// By RARITIES_ORDER: normal, magic, rare, legendary, unique, set, ancestral. Visual only, tuned by eye
const WIDTH = [0.3, 0.4, 0.55, 0.9, 0.95, 0.95, 1.1]
const ALPHA = [0.45, 0.65, 0.8, 1, 1, 1, 1]
const GLOW = [0.5, 0.6, 0.75, 1.05, 1.1, 1.1, 1.25] // radius, m
const MAX = 48 // above simulation GROUND_MAX
const FLY_S = 0.55, BOUNCE_S = 0.25, TAKE_S = 0.3, MOTE_S = 1.5, MOTE_MAX = 40

const beamHeight = (rarity: Rarity) =>
  BEAM_MIN_H + ((BEAM_MAX_H - BEAM_MIN_H) * RARITIES_ORDER.indexOf(rarity)) / (RARITIES_ORDER.length - 1)

// Every pillar and every ground glow in one draw: two quads (z 0 the pillar, turned to the camera; z 1 the disc on the ground) per drop
function pillarGeometry() {
  const g = new T.InstancedBufferGeometry()
  const quad = (z: number) => [-0.5, 0, z, 0.5, 0, z, 0.5, 1, z, -0.5, 1, z]
  g.setAttribute('position', new T.Float32BufferAttribute([...quad(0), ...quad(1)], 3))
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  for (const [name, size] of [['aOrigin', 3], ['aShape', 3], ['aColor', 4]] as const)
    g.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(MAX * size), size).setUsage(T.DynamicDrawUsage))
  g.instanceCount = 0
  return g
}
function pillarMaterial() {
  return new T.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute vec3 aOrigin; attribute vec3 aShape; attribute vec4 aColor;
      varying vec2 vUv; varying vec4 vColor; varying float vFlat;
      void main() {
        vUv = vec2(position.x + .5, position.y); vColor = aColor; vFlat = position.z;
        vec4 o = modelMatrix * vec4(aOrigin, 1.);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        o.xyz += position.z > .5
          ? vec3(position.x, 0., position.y - .5) * aShape.z * 2. + vec3(0., .07, 0.)
          : right * position.x * aShape.x + vec3(0., position.y * aShape.y, 0.);
        gl_Position = projectionMatrix * viewMatrix * o;
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv; varying vec4 vColor; varying float vFlat;
      void main() {
        float a, white = 0.;
        if (vFlat > .5) {
          float d = length(vUv * 2. - 1.);
          a = smoothstep(1., 0., d) * .8 + smoothstep(.11, 0., abs(d - .72)) * .65;
        } else {
          float u = vUv.x * 2. - 1., core = exp(-u * u * 28.);
          a = (core * 1.25 + exp(-u * u * 4.5) * .4) * pow(1. - vUv.y, 1.2) * smoothstep(0., .03, vUv.y) * (.86 + .14 * sin(vUv.y * 26. - uTime * 4.));
          white = core * .2;
        }
        a = clamp(a * vColor.a, 0., 1.);
        // premultiplied, mostly covering and with the colour deepened: tone mapping washes a bright add to white over sand and sky
        gl_FragColor = vec4(mix(pow(vColor.rgb, vec3(1.7)), vec3(1.), white) * a, a * .88);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
  })
}

const pictures = new Map<string, T.SpriteMaterial>()
// Its painted picture, or a small cut stone in the rarity colour for gear with none
function pictureFor(item: ItemInstance): T.SpriteMaterial {
  const url = gearArt(item)?.src, key = url ?? item.rarity
  let m = pictures.get(key)
  if (m) return m
  let map: T.Texture
  if (url) map = new T.TextureLoader().load(url)
  else {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    const facet = (shade: string, ...at: number[]) => {
      g.beginPath()
      g.moveTo(at[0], at[1])
      for (let i = 2; i < at.length; i += 2) g.lineTo(at[i], at[i + 1])
      g.closePath()
      g.fillStyle = RARITY_COLORS[item.rarity].hex
      g.fill()
      g.fillStyle = shade
      g.fill()
    }
    g.strokeStyle = '#1a120b'
    g.lineWidth = 7
    g.lineJoin = 'round'
    g.beginPath()
    for (const [x, y] of [[22, 14], [42, 14], [54, 28], [32, 55], [10, 28]]) g.lineTo(x, y)
    g.closePath()
    g.stroke()
    facet('rgba(255,255,255,.45)', 22, 14, 42, 14, 40, 28, 24, 28)
    facet('rgba(255,255,255,.18)', 22, 14, 24, 28, 10, 28)
    facet('rgba(0,0,0,.22)', 42, 14, 54, 28, 40, 28)
    facet('rgba(0,0,0,.08)', 10, 28, 24, 28, 32, 55)
    facet('rgba(0,0,0,.24)', 24, 28, 40, 28, 32, 55)
    facet('rgba(0,0,0,.45)', 40, 28, 54, 28, 32, 55)
    map = new T.CanvasTexture(c)
  }
  map.colorSpace = T.SRGBColorSpace
  m = new T.SpriteMaterial({ map, transparent: true, depthWrite: false })
  pictures.set(key, m)
  return m
}

// At sea a thing floats where the ship went down; a diver's finds stay on the bed
const level = (p: { x: number; z: number }, heroY: number) => (heroY > -1.5 ? Math.max(0, ground(p)) : ground(p))

type Drop = { sprite: T.Sprite; rank: number; color: T.Color; born: number; base: number }

// One shade per face, so an unlit mote still reads as a cut stone
function moteGeometry() {
  const g = new T.OctahedronGeometry(0.15), n = g.getAttribute('position').count
  const shade = [1, 0.55, 0.3, 0.75, 0.6, 0.25, 0.18, 0.4]
  g.setAttribute('color', new T.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => shade[Math.floor(i / 9) % 8]), 3))
  return g
}

// sync() runs every frame: one instanced draw for every pillar and glow, one for the motes, a sprite per drop, keyed by item uid
export function createLootBeams(parent: T.Object3D) {
  const drops = new Map<string, Drop>()
  const live = new Set<string>()
  const taken: { sprite: T.Sprite; from: T.Vector3; t: number }[] = []
  const geometry = pillarGeometry(), material = pillarMaterial()
  const pillars = new T.Mesh(geometry, material)
  pillars.frustumCulled = false
  pillars.renderOrder = 2
  const attr = (name: string) => geometry.getAttribute(name) as T.InstancedBufferAttribute
  const motes = new T.InstancedMesh(moteGeometry(), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), MOTE_MAX)
  motes.frustumCulled = false
  motes.count = 0
  const m4 = new T.Matrix4(), tint = new T.Color()
  parent.add(pillars, motes)

  return {
    sync(list: readonly GroundItemLike[], world?: LootWorld) {
      if (!list.length && !drops.size && !taken.length && !world?.motes.length && !motes.count) return
      const now = world?.time ?? 0, still = world ? !world.settings.motion : false
      material.uniforms.uTime.value = still ? 0 : now
      const origin = attr('aOrigin'), shape = attr('aShape'), color = attr('aColor')
      live.clear()
      let n = 0
      for (const d of list) {
        const uid = d.item.uid
        live.add(uid)
        let drop = drops.get(uid)
        if (!drop) {
          const sprite = new T.Sprite(pictureFor(d.item))
          sprite.renderOrder = 3
          parent.add(sprite)
          drop = { sprite, rank: RARITIES_ORDER.indexOf(d.item.rarity), color: new T.Color(RARITY_COLORS[d.item.rarity].beam), born: d.born ?? now, base: level(d, world?.y ?? 0) }
          drops.set(uid, drop)
        }
        const r = drop.rank
        // The toss: out of the foe, an arc, one small bounce, then it bobs
        const t = still || !world ? 99 : now - drop.born, a = Math.min(1, t / FLY_S), from = d.from ?? d
        const x = from.x + (d.x - from.x) * a, z = from.z + (d.z - from.z) * a
        const hop = a < 1 ? 0.45 * (1 - a) + Math.sin(a * Math.PI) * 1.4 : t - FLY_S < BOUNCE_S ? Math.sin(((t - FLY_S) / BOUNCE_S) * Math.PI) * 0.22 : 0
        const size = r >= 3 ? 1.05 : 0.85
        drop.sprite.position.set(x, drop.base + size * 0.55 + hop + (still ? 0 : Math.sin(now * 1.9 + drop.born) * 0.04), z)
        drop.sprite.scale.setScalar(size)
        if (n >= MAX) continue
        // the pillar rises once the item has landed, with a flash of the glow
        const up = Math.max(0, Math.min(1, (t - FLY_S) / 0.3)), flash = t > FLY_S && t < FLY_S + 0.45 ? 1 - (t - FLY_S) / 0.45 : 0
        const fade = Math.max(0, Math.min(1, (GROUND_TTL_S - d.age) / FADE_S))
        origin.setXYZ(n, d.x, drop.base, d.z)
        shape.setXYZ(n, WIDTH[r], beamHeight(d.item.rarity) * up, GLOW[r] * (1 + flash * 1.3))
        color.setXYZW(n, drop.color.r, drop.color.g, drop.color.b, ALPHA[r] * fade * Math.min(1, a * 2))
        n++
      }
      geometry.instanceCount = n
      origin.needsUpdate = shape.needsUpdate = color.needsUpdate = true

      // A drop that left the list near the hero flies to them; anywhere else it is simply gone
      for (const [uid, drop] of drops) {
        if (live.has(uid)) continue
        drops.delete(uid)
        const p = drop.sprite.position
        if (world && !still && Math.hypot(p.x - world.j.x, p.z - world.j.z) < 18) taken.push({ sprite: drop.sprite, from: p.clone(), t: now })
        else drop.sprite.removeFromParent()
      }
      for (let i = taken.length - 1; i >= 0; i--) {
        const f = taken[i], k = world ? (now - f.t) / TAKE_S : 1
        if (k >= 1) {
          f.sprite.removeFromParent()
          taken.splice(i, 1)
          continue
        }
        f.sprite.position.set(f.from.x + (world!.j.x - f.from.x) * k * k, f.from.y + (world!.y + 1.1 - f.from.y) * k * k, f.from.z + (world!.j.z - f.from.z) * k * k)
        f.sprite.scale.setScalar(0.85 * (1 - k * 0.6))
      }

      let k = 0
      for (const mote of world?.motes ?? []) {
        const age = now - mote.born
        if (age > MOTE_S || age < 0 || k >= MOTE_MAX) continue
        // out on an arc, a short rest, then pulled into the hero
        const out = Math.min(1, age / 0.45), pull = Math.max(0, (age - 0.8) / (MOTE_S - 0.8)) ** 2
        let x = mote.from.x + (mote.x - mote.from.x) * out, z = mote.from.z + (mote.z - mote.from.z) * out
        let y = level(mote, world!.y) + 0.25 + Math.sin(out * Math.PI) * 0.9
        x += (world!.j.x - x) * pull
        z += (world!.j.z - z) * pull
        y += (world!.y + 1.1 - y) * pull
        m4.makeRotationY(age * 5).setPosition(x, y, z)
        motes.setMatrixAt(k, m4)
        motes.setColorAt(k, tint.set(mote.color))
        k++
      }
      motes.count = k
      motes.instanceMatrix.needsUpdate = true
      if (motes.instanceColor) motes.instanceColor.needsUpdate = true
    },
    dispose() {
      for (const d of drops.values()) d.sprite.removeFromParent()
      for (const f of taken) f.sprite.removeFromParent()
      drops.clear()
      taken.length = 0
      pillars.removeFromParent()
      motes.removeFromParent()
      geometry.dispose()
      material.dispose()
      motes.geometry.dispose()
      ;(motes.material as T.Material).dispose()
      motes.dispose()
    },
  }
}

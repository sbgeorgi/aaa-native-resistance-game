import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const models = [
  'sovereign',
  'amana',
  'villager',
  'expedition',
  'caravel',
  'caravel-lod',
  'launch',
  'canoe',
  'bohio',
  'temple',
  'stall',
  'column',
  'fire',
  'pier',
] as const
const cutouts = ['banana', 'tree', 'fern', 'frond', 'grassTuft'] as const
const surfaces = [
  'woven',
  'sand',
  'rock',
  'grass',
  'sky',
  'sea',
  'bark',
  'barkNormal',
  'limestone',
  'limestone-normal',
  'rock-normal',
  'sand-normal',
  'canopy',
  'dawn',
] as const
type ModelName = (typeof models)[number]
type ImageName = (typeof cutouts)[number] | (typeof surfaces)[number]
export type Textures = Record<ImageName, T.Texture>
export type Assets = {
  models: Record<ModelName, T.Group>
  textures: Textures
  craft: T.Group
  legacy: T.Group
  house: T.Group
  compact: boolean
}
let assets: Assets | undefined
let reduced = false

export async function loadAssets(
  progress: (n: number) => void,
  compact = navigator.hardwareConcurrency <= 2,
): Promise<Assets> {
  if (assets && reduced === compact) return assets
  const gltf = new GLTFLoader()
  const images = new T.TextureLoader()
  const meshes = {} as Assets['models'],
    textures = {} as Textures
  let count = 0
  const done = () => progress(++count / (models.length + surfaces.length + cutouts.length + 4))
  let craft!: T.Group, legacy!: T.Group, legacyTexture!: T.Texture, house!: T.Group
  await Promise.all([
    gltf.loadAsync(`/models/palm-house${compact ? '-lod' : ''}.glb`).then((f) => {
      house = f.scene
      done()
    }),
    gltf.loadAsync(`/models/island-craft${compact ? '-lod' : ''}.glb`).then((f) => {
      craft = f.scene
      done()
    }),
    gltf.loadAsync('/models/araya.glb').then((f) => {
      legacy = f.scene
      done()
    }),
    images.loadAsync('/textures/araya-craft.webp').then((t) => {
      legacyTexture = t
      t.flipY = false
      t.colorSpace = T.SRGBColorSpace
      done()
    }),
    ...models.map(async (name) => {
      const detail =
        compact && ['sovereign', 'amana', 'villager', 'expedition', 'bohio', 'stall', 'fire'].includes(name)
          ? '-lod'
          : ''
      meshes[name] = (await gltf.loadAsync(`/models/${name}${detail}.glb`)).scene
      done()
    }),
    ...[...surfaces, ...cutouts].map(async (name) => {
      const ext = (cutouts as readonly string[]).includes(name) ? '.webp' : '.jpg'
      const file =
        name === 'sky'
          ? 'caribbean-sky'
          : name === 'bark'
            ? 'palm-bark'
            : name === 'barkNormal'
              ? 'palm-bark-normal'
              : name
      const tex = await images.loadAsync(`/textures/${file}${ext}`)
      if (name !== 'sea' && name !== 'barkNormal' && !name.includes('-normal'))
        tex.colorSpace = T.SRGBColorSpace
      if (name === 'woven') tex.flipY = false
      if (
        [
          'rock',
          'sand',
          'grass',
          'sea',
          'sky',
          'bark',
          'barkNormal',
          'limestone',
          'limestone-normal',
          'rock-normal',
          'sand-normal',
          'canopy',
          'dawn',
        ].includes(name)
      )
        tex.wrapS = tex.wrapT = T.RepeatWrapping
      tex.anisotropy = name === 'sea' ? 1 : 4
      textures[name] = tex
      done()
    }),
  ])
  const shared = new T.MeshLambertMaterial({ map: textures.woven, vertexColors: true, side: T.DoubleSide })
  const people = new T.MeshStandardMaterial({
    map: textures.woven,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.74,
  })
  models.forEach((name) =>
    meshes[name].traverse((m) => {
      if (m instanceof T.Mesh) {
        if (name === 'sovereign') {
          const stone = /Watch|Lintel/.test(m.name)
          const magic = /Ray|Heron|Sunbird|Storm/.test(m.name)
          m.material = new T.MeshStandardMaterial({
            vertexColors: true,
            side: T.DoubleSide,
            roughness: stone ? 0.92 : 0.65,
            metalness: stone ? 0.04 : 0.11,
            emissive: magic ? 0x166c6b : 0x000000,
            emissiveIntensity: 0.64,
          })
          if (stone) {
            const pos = m.geometry.getAttribute('position'),
              norm = m.geometry.getAttribute('normal')
            const uvs = []
            for (let i = 0; i < pos.count; i++) {
              const side = Math.abs(norm.getX(i)) > 0.64,
                top = Math.abs(norm.getY(i)) > 0.64
              uvs.push((side ? pos.getZ(i) : pos.getX(i)) * 0.36, (top ? pos.getZ(i) : pos.getY(i)) * 0.33)
            }
            m.geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
            m.material.map = textures.rock
            m.material.normalMap = textures['rock-normal']
            m.material.normalScale.set(0.64, 0.64)
            m.material.color.setRGB(2.65, 2.81, 2.63)
          }
        } else m.material = ['amana', 'villager', 'expedition'].includes(name) ? people : shared
        m.castShadow = m.receiveShadow = true
      }
    }),
  )
  reduced = compact
  const inherited = new T.MeshStandardMaterial({
    map: legacyTexture,
    vertexColors: true,
    roughness: 0.87,
    side: T.DoubleSide,
  })
  legacy.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.material = inherited
      o.castShadow = o.receiveShadow = true
    }
  })
  if (compact) {
    const cheaper = new Map<T.Material, T.MeshLambertMaterial>()
    house.traverse((o) => {
      if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshStandardMaterial)) return
      const m = o.material
      if (!cheaper.has(m))
        cheaper.set(m, new T.MeshLambertMaterial({ map: m.map, color: m.color, side: m.side }))
      o.material = cheaper.get(m)!
    })
  }
  return (assets = { models: meshes, textures, craft, legacy, house, compact })
}

export function canvasTexture(size: number, paint: (ctx: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  paint(canvas.getContext('2d')!, size)
  return new T.CanvasTexture(canvas)
}
export function glowTexture(sharp = false) {
  return canvasTexture(128, (ctx, size) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'white')
    g.addColorStop(0.22, sharp ? '#ffffff5a' : '#ffffffdf')
    g.addColorStop(0.6, sharp ? '#ffffff15' : '#ffffff5f')
    g.addColorStop(1, '#ffffff00')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  })
}

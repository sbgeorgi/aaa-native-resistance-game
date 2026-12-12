import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const models = [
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
const surfaces = ['woven', 'sand', 'rock', 'grass', 'sky', 'sea'] as const
type ModelName = (typeof models)[number]
type ImageName = (typeof cutouts)[number] | (typeof surfaces)[number]
export type Textures = Record<ImageName, T.Texture>
export type Assets = {
  models: Record<ModelName, T.Group>
  textures: Textures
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
  const done = () => progress(++count / (models.length + surfaces.length + cutouts.length))
  await Promise.all([
    ...models.map(async (name) => {
      const detail =
        compact && ['amana', 'villager', 'expedition', 'bohio', 'stall', 'fire'].includes(name) ? '-lod' : ''
      meshes[name] = (await gltf.loadAsync(`/models/${name}${detail}.glb`)).scene
      done()
    }),
    ...[...surfaces, ...cutouts].map(async (name) => {
      const ext = (cutouts as readonly string[]).includes(name) ? '.webp' : '.jpg'
      const tex = await images.loadAsync(`/textures/${name}${ext}`)
      if (name !== 'sea') tex.colorSpace = T.SRGBColorSpace
      if (name === 'woven') tex.flipY = false
      if (['rock', 'sand', 'grass', 'sea', 'sky'].includes(name)) tex.wrapS = tex.wrapT = T.RepeatWrapping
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
        m.material = ['amana', 'villager', 'expedition'].includes(name) ? people : shared
        m.castShadow = m.receiveShadow = true
      }
    }),
  )
  reduced = compact
  return (assets = { models: meshes, textures })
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

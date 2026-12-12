import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const textureNames = ['sky', 'craft', 'sand', 'grass', 'rock', 'timber', 'leaves', 'swell'] as const
type Textures = Record<(typeof textureNames)[number], T.Texture>
export type Assets = { models: T.Group; textures: Textures }

export async function loadAssets(progress: (amount: number) => void): Promise<Assets> {
  const loader = new T.TextureLoader()
  const textures = {} as Textures
  let count = 0
  const ready = () => progress(++count / (textureNames.length + 2))
  const [file] = await Promise.all([
    new GLTFLoader().loadAsync('/models/araya.glb').then((file) => {
      ready()
      return file
    }),
    ...textureNames.map(async (name) => {
      const image = await loader.loadAsync(name === 'sky' ? '/art/clouds.jpg' : `/world/${name}.webp`)
      image.name = name
      image.wrapS = image.wrapT = T.RepeatWrapping
      image.anisotropy = name === 'leaves' ? 2 : 4
      if (name !== 'swell') image.colorSpace = T.SRGBColorSpace
      if (name === 'craft') image.flipY = false
      textures[name] = image
      ready()
    }),
  ])
  const material = new T.MeshPhongMaterial({
    map: textures.craft,
    vertexColors: true,
    side: T.DoubleSide,
    shininess: 13,
    specular: 0x171311,
  })
  file.scene.traverse((mesh) => {
    if (mesh instanceof T.Mesh) {
      mesh.castShadow = mesh.receiveShadow = true
      mesh.material = material
    }
  })
  return { textures, models: file.scene }
}

export function model(assets: Assets, name: string) {
  return assets.models.getObjectByName(name)!.clone() as T.Mesh<T.BufferGeometry, T.MeshPhongMaterial>
}

export function radial(colors: string[]) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  colors.forEach((c, i) => gradient.addColorStop(i / (colors.length - 1), c))
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  return new T.CanvasTexture(canvas)
}

export function release(...groups: T.Object3D[]) {
  const materials = new Set<T.Material>(),
    geometries = new Set<T.BufferGeometry>(),
    textures = new Set<T.Texture>()
  for (const group of groups)
    group.traverse((obj) => {
      if (
        obj instanceof T.Mesh ||
        obj instanceof T.Points ||
        obj instanceof T.Sprite ||
        obj instanceof T.Line
      ) {
        geometries.add(obj.geometry)
        for (const m of [obj.material].flat()) materials.add(m)
      }
    })
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof T.Texture) textures.add(v)
    m.dispose()
  }
  geometries.forEach((g) => g.dispose())
  textures.forEach((t) => t.dispose())
}

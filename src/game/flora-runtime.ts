import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { grove, touchDecl, touchGlsl, touchUniforms, type Scatter } from './foliage'
import { rand, smooth, type Site } from './world'
import { clearLens } from './materials'

type Habit = 'coast' | 'rainforest' | 'cloud' | 'dry'
type Primitive = { geometry: T.BufferGeometry; bark: boolean }
type Plant = { meshes: Primitive[]; height: number; trunk: number }
type Twin = { x: number; z: number; crown: boolean; hide: () => void }
const packs = new Map<Habit, Promise<Plant[]>>()
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
function asFloat(attr: T.BufferAttribute | T.InterleavedBufferAttribute) {
  const points = new Float32Array(attr.count * 3)
  for (let i = 0; i < attr.count; i++) { points[i*3] = attr.getX(i); points[i*3+1] = attr.getY(i); points[i*3+2] = attr.getZ(i) }
  return new T.BufferAttribute(points, 3)
}
function pack(habitat: Habit) {
  if (!packs.has(habitat)) packs.set(habitat, loader.loadAsync(`/flora/pack-${habitat}.glb`).then(({ scene }) => {
    scene.updateMatrixWorld(true)
    return scene.children.map((node) => {
      let height = 0, trunk = 0
      const meshes: Primitive[] = []
      node.traverse((m) => {
        if (!(m instanceof T.Mesh)) return
        const geometry = m.geometry.clone()
        geometry.setAttribute('position', asFloat(geometry.attributes.position))
        if (geometry.attributes.normal) geometry.setAttribute('normal', asFloat(geometry.attributes.normal))
        geometry.applyMatrix4(m.matrixWorld)
        geometry.computeBoundingBox(); geometry.computeBoundingSphere()
        height = Math.max(height, geometry.boundingBox?.max.y ?? 0)
        const bark = !Array.isArray(m.material) && m.material.name.includes('Bark')
        // the trunk's footprint (bark within a metre of the ground), so the collision circle can match the model
        if (bark) for (let v = 0, p = geometry.attributes.position; v < p.count; v++) if (p.getY(v) < 1) trunk = Math.max(trunk, Math.hypot(p.getX(v), p.getZ(v)))
        meshes.push({ geometry, bark })
      })
      return { meshes, height, trunk: Math.min(1.6, trunk * 0.8) }
    }).filter((p) => p.meshes.length)
  }).catch((error) => { packs.delete(habitat); throw error }))
  return packs.get(habitat)!
}
export function nativeGrove(parent: T.Group, island: Site, trees: Scatter[], understory: Scatter[], clock: T.IUniform<number>, wind: T.IUniform<number>, compact: boolean) {
  let alive = true, loaded = false
  const root = new T.Group(), draw: { far: number; show: ReturnType<typeof grove> }[] = []
  // Every drawn instance with its position, so a felled or cut original can take its twin with it (also before the pack has loaded)
  const twins: Twin[] = [], gone: ((t: Twin) => boolean)[] = []
  parent.add(root)
  const index = island.id
  const habitat: Habit = index === 6 || index === 3 || index === 7 ? 'dry' : index === 5 || (index > 7 && island.peak > 100) ? 'cloud' : index === 2 || index === 1 || (index > 7 && island.peak >= 68) ? 'rainforest' : 'coast'
  const rng = rand(7177 + island.id * 1777)
  function start() {
    loaded = true
    pack(habitat).then((models) => {
      if (!alive || !models.length) return
      const leaf = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: .52, metalness: 0.0, envMapIntensity: 0.72, color: 0xe8f2c6 })
      const bark = new T.MeshStandardMaterial({ vertexColors: true, roughness: .88, metalness: 0.0, envMapIntensity: 0.62, color: 0xf4e5cc, side: T.FrontSide })
      const flutter = (material: T.MeshStandardMaterial, gain: number, bend = false) => {
        material.onBeforeCompile = (shader) => {
          shader.uniforms.floraclock = clock; shader.uniforms.florawind = wind
          if (bend) Object.assign(shader.uniforms, touchUniforms)
          shader.vertexShader = `uniform float floraclock; uniform float florawind;\n${bend ? touchDecl : ''}${shader.vertexShader}`.replace('#include <begin_vertex>', `
            #include <begin_vertex>
            float height=max(0.,position.y);
            vec3 offset=instanceMatrix[3].xyz;
            float gust=sin(floraclock*1.4+offset.x*.103+offset.z*.079)+.37*sin(floraclock*2.2+offset.z*.18);
            float flex=height*(.21+.31*tanh(height*.32))*${gain.toFixed(3)};
            transformed.x+=flex*gust*(.8+florawind*.30)+.016*sin(floraclock*5.8+position.z*5.1)*smoothstep(.18,1.1,height)*${gain.toFixed(3)};
            transformed.z+=flex*.42*cos(floraclock*1.24+offset.z*.093);
          ${bend ? touchGlsl('smoothstep(.1,1.2,height)', 'floraclock', false) : ''}`)
          if (gain > 0.18) {
            shader.fragmentShader = clearLens(shader.fragmentShader, 1.62).replace('#include <lights_fragment_end>', `
              #include <lights_fragment_end>
              float sss = pow(1.0 - max(0.0, abs(dot(normalize(normal), normalize(vViewPosition)))), 2.1);
              reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.15, 1.30, 0.46) * (0.10 + 0.26 * sss);
            `)
          }
        }
        material.customProgramCacheKey = () => `flora-${gain}-${bend}`
      }
      flutter(leaf, .195, !compact); flutter(bark, .16) // understory leaves part for the hero (desktop)
      const types = compact ? 9 : 17
      const offset = Math.floor(rng() * models.length)
      const list = Array.from({ length: types }, (_, k) => ({ model: models[(offset + 13 * k) % models.length], points: [] as Scatter[] }))
      for (const [points, wantTree] of [[trees, true], [understory, false]] as const) {
        const choices = list.filter((entry) => (entry.model.height > 2.82) === wantTree)
        if (!choices.length) continue
        const count = Math.min(points.length, (compact ? 52 : 138) * (wantTree ? .68 : 1.4)), stride = Math.max(1, Math.floor(points.length / Math.max(1, count)))
        for (let i = 0; i < points.length && i < count * stride; i += stride) {
          const p = points[i], height = p.y
          const coastalRoot = habitat === 'coast' ? -0.16 : 1.0
          if (height < coastalRoot || (habitat === 'dry' && height > 73)) continue
          const entry = choices[Math.floor(rng() * choices.length)]
          const age = .57 + rng() * .58
          // a tree stands on its collision circle (the rng draws stay, so the picks after it do not move)
          const jx = (rng() - .5) * 1.1, jz = (rng() - .5) * 1.1, scale = age * (wantTree ? .82 : .96)
          entry.points.push({ x: p.x + (wantTree ? 0 : jx), z: p.z + (wantTree ? 0 : jz), y: p.y - .055, yaw: p.yaw + rng() * 4, scale, light: .79 + rng() * .27 + smooth(0, 90, height) * .1 })
          if (wantTree && p.bar && !p.bar.s) p.bar.r = Math.max(p.bar.r, entry.model.trunk * scale)
        }
      }
      for (const { model, points } of list) if (points.length) for (const part of model.meshes) {
        const show = grove(root, part.geometry, part.bark ? bark : leaf, points, !compact && model.height > 3.3)
        draw.push({ show, far: model.height > 3 ? (compact ? 98 : 155) : (compact ? 45 : 72) })
        points.forEach((pt, i) => twins.push({ x: pt.x, z: pt.z, crown: !part.bark && model.height > 2.82, hide: () => show.hide(i) }))
      }
      for (const t of twins) if (gone.some((f) => f(t))) t.hide()
      if (!draw.length) { leaf.dispose(); bark.dispose() }
      root.updateMatrixWorld(true)
    }).catch(() => { /* Keep the original grove available on interrupted/failed loads. */ })
  }
  return {
    update(frustum: T.Frustum, eye: T.Camera, quality: number) {
      if (!loaded) start()
      for (const batch of draw) batch.show(frustum, eye, batch.far * quality)
    },
    hideWhere(match: (t: Twin) => boolean) {
      gone.push(match)
      for (const t of twins) if (match(t)) t.hide()
    },
    dispose() { alive = false },
  }
}

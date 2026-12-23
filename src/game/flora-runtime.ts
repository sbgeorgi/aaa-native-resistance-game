import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { grove, touchDecl, touchGlsl, touchUniforms, type Scatter } from './foliage'
import { rand, smooth, type Site } from './world'
import { clearLens } from './materials'

type Habit = 'coast' | 'rainforest' | 'cloud' | 'dry'
type Primitive = { geometry: T.BufferGeometry; bark: boolean }
type Plant = { meshes: Primitive[]; height: number; trunk: number; crown: number } // crown: where the leaves start above the ground
type Twin = { x: number; z: number; crown: boolean; hide: () => void }
// Forest sight lines (0.20): leaves start this high on an inland tree, and tree plates closer than PLATE_NEAR (view depth) fade over their last 10 m
export const CROWN_BASE = 4.4, PLATE_NEAR = 30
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
      let height = 0, trunk = 0, crown = 99
      const meshes: Primitive[] = []
      node.traverse((m) => {
        if (!(m instanceof T.Mesh)) return
        const geometry = m.geometry.clone()
        geometry.setAttribute('position', asFloat(geometry.attributes.position))
        if (geometry.attributes.normal) geometry.setAttribute('normal', asFloat(geometry.attributes.normal))
        geometry.applyMatrix4(m.matrixWorld)
        geometry.computeBoundingBox(); geometry.computeBoundingSphere()
        geometry.userData.sharedAsset = true
        height = Math.max(height, geometry.boundingBox?.max.y ?? 0)
        const bark = !Array.isArray(m.material) && m.material.name.includes('Bark')
        // kiln writes the leaf atlas coordinates as _LEAF (0.29): they become the uv of the leaf cards
        const cell = geometry.getAttribute('_leaf')
        if (cell) {
          const uv = new Float32Array(cell.count * 2)
          for (let i = 0; i < cell.count; i++) { uv[i * 2] = cell.getX(i); uv[i * 2 + 1] = cell.getY(i) }
          geometry.deleteAttribute('_leaf')
          geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
        }
        // the trunk's footprint (bark within a metre of the ground), so the collision circle can match the model
        if (bark) { for (let v = 0, p = geometry.attributes.position; v < p.count; v++) if (p.getY(v) < 1) trunk = Math.max(trunk, Math.hypot(p.getX(v), p.getZ(v))) }
        else crown = Math.min(crown, geometry.boundingBox?.min.y ?? 0)
        meshes.push({ geometry, bark })
      })
      return { meshes, height, trunk: Math.min(1.6, trunk * 0.8), crown }
    }).filter((p) => p.meshes.length)
  }).catch((error) => { packs.delete(habitat); throw error }))
  return packs.get(habitat)!
}
// The leaf atlas: scanned leaves composed into twigs (tools/scans/pack-leaves.py), shared by every island
let atlas: { map: T.Texture; normal: T.Texture } | undefined
function leafAtlas() {
  if (atlas) return atlas
  const load = new T.TextureLoader(), map = load.load('/flora/leaves.webp'), normal = load.load('/flora/leaves-n.webp')
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  for (const t of [map, normal]) t.userData.sharedAsset = true
  return (atlas = { map, normal })
}
let trunk: T.Texture | undefined
function trunkBark() {
  if (trunk) return trunk
  trunk = new T.TextureLoader().load('/textures/trunk.jpg')
  trunk.colorSpace = T.SRGBColorSpace
  trunk.wrapS = trunk.wrapT = T.RepeatWrapping
  trunk.anisotropy = 6
  trunk.userData.sharedAsset = true
  return trunk
}
// wood: the forest you walk under. spots: where its trees stand; plateNear: raised once they do, so the tree plates around the camera give way; bark: their trunk texture
export function nativeGrove(parent: T.Group, island: Site, trees: Scatter[], understory: Scatter[], clock: T.IUniform<number>, wind: T.IUniform<number>, compact: boolean,
  wood?: { spots: Scatter[]; plateNear: T.IUniform<number>; bark: T.Texture }) {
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
      const art = leafAtlas()
      const leaf = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: .6, metalness: 0.0, envMapIntensity: 0.55, map: art.map, alphaTest: .42,
        ...(compact ? {} : { normalMap: art.normal, normalScale: new T.Vector2(.8, .8) }) })
      const bark = new T.MeshStandardMaterial({ vertexColors: true, roughness: .88, metalness: 0.0, envMapIntensity: 0.62, color: 0xf4e5cc, side: T.FrontSide })
      const flutter = (material: T.MeshStandardMaterial, gain: number, bend = false, grain?: T.Texture) => {
        material.onBeforeCompile = (shader) => {
          shader.uniforms.floraclock = clock; shader.uniforms.florawind = wind
          if (bend) Object.assign(shader.uniforms, touchUniforms)
          const vary = grain ? 'varying vec3 barkPoint; varying vec3 barkAxis;\n' : ''
          shader.vertexShader = `uniform float floraclock; uniform float florawind;\n${vary}${bend ? touchDecl : ''}${shader.vertexShader}`.replace('#include <begin_vertex>', `
            #include <begin_vertex>
            ${grain ? 'barkPoint = (instanceMatrix * vec4(position, 1.0)).xyz; barkAxis = mat3(instanceMatrix) * normal;' : ''}
            float height=max(0.,position.y);
            vec3 offset=instanceMatrix[3].xyz;
            float gust=sin(floraclock*1.4+offset.x*.103+offset.z*.079)+.37*sin(floraclock*2.2+offset.z*.18);
            float flex=height*(.21+.31*tanh(height*.32))*${gain.toFixed(3)};
            transformed.x+=flex*gust*(.8+florawind*.30)+.016*sin(floraclock*5.8+position.z*5.1)*smoothstep(.18,1.1,height)*${gain.toFixed(3)};
            transformed.z+=flex*.42*cos(floraclock*1.24+offset.z*.093);
          ${bend ? touchGlsl('smoothstep(.1,1.2,height)', 'floraclock', false) : ''}`)
          if (gain > 0.18) {
            // Scanned leaves (0.29): the atlas gives the picture, the plant's own colour only leans it towards its species. Cards thin out
            // in the small mips, so their cut-out grows with distance; the light that comes through a leaf is warmer than the light off it.
            shader.fragmentShader = clearLens(shader.fragmentShader, 5.5)
              .replace('#include <map_fragment>', `
                vec4 leafTex = texture2D(map, vMapUv);
                float mipLeaf = max(0., .5 * log2(max(dot(dFdx(vMapUv), dFdx(vMapUv)), dot(dFdy(vMapUv), dFdy(vMapUv))) * 4194304.));
                diffuseColor.a = leafTex.a * (1. + mipLeaf * .22);
              `)
              .replace('#include <color_fragment>', `
                float leafLum = dot(vColor.rgb, vec3(.2126, .7152, .0722));
                vec3 leafHue = vColor.rgb / max(leafLum, .02);
                bool petal = vMapUv.x > .9 && vMapUv.y < .5;
                diffuseColor.rgb = petal ? vColor.rgb : leafTex.rgb * mix(vec3(1.), leafHue, .42) * clamp(leafLum * 5.2, .38, 1.7);
              `)
              .replace('#include <normal_fragment_begin>', `
                float faceDirection = gl_FrontFacing ? 1.0 : -1.0; // the crown's own soft normal holds for both faces of a card
                vec3 normal = normalize(vNormal);
                #ifdef USE_NORMALMAP_TANGENTSPACE
                  mat3 tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv);
                #endif
                vec3 nonPerturbedNormal = normal;
              `)
              .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularF90 = .14; // a card seen edge-on is all Fresnel: uncapped it mirrors the sky')
              .replace('#include <lights_fragment_end>', `
                #include <lights_fragment_end>
                #if NUM_DIR_LIGHTS > 0
                  float through = pow(clamp(dot(normalize(vViewPosition), -directionalLights[0].direction) * .5 + .5, 0., 1.), 3.) + .22;
                  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.35, 1.2, .42) * directionalLights[0].color * through * .30 * leafShade;
                #endif
              `)
              .replace('void main() {', 'float leafShade = 1.;\nvoid main() {')
              .replace('#include <lights_fragment_begin>', T.ShaderChunk.lights_fragment_begin.replace(
                'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
                'float leafSh = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0; directLight.color *= leafSh; leafShade = min(leafShade, leafSh);'))
          } else if (grain) {
            // The models carry no UVs: the bark texture is laid on from three sides, in the tree's own space so the wind does not slide it.
            // A trunk between the lens and the hero thins out (the camera boom passes forest trunks).
            shader.uniforms.barkMap = { value: grain }
            // The models' own bark colour is near black (0.10, 0.06, 0.04): part of its hue stays, the brightness comes from the texture.
            // Sides read the texture turned a quarter, so its ridges run up the trunk.
            shader.fragmentShader = clearLens(`${vary}uniform sampler2D barkMap;\n${shader.fragmentShader}`, 4.2).replace('#include <color_fragment>', `
              #include <color_fragment>
              vec3 bw = pow(abs(normalize(barkAxis)), vec3(4.0)); bw /= max(.0001, bw.x + bw.y + bw.z);
              vec3 bp = barkPoint * .8;
              vec3 ridges = texture2D(barkMap, bp.yz).rgb * bw.x + texture2D(barkMap, bp.xz).rgb * bw.y + texture2D(barkMap, bp.yx).rgb * bw.z;
              diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.333))), diffuseColor.rgb, .55) * ridges * 9.;
            `)
          }
        }
        material.customProgramCacheKey = () => `flora29-${gain}-${bend}-${grain ? 1 : 0}`
      }
      flutter(leaf, .195, !compact); flutter(bark, .16, false, wood ? trunkBark() : undefined) // understory leaves part for the hero (desktop)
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
      // The forest (0.20): a trunk to walk around and a crown lifted clear of the camera boom. Picked last, so the picks above do not move
      // trunk < .8 leaves out the buttressed giants and the mangroves: their roots reach 2-5 m out at head height, across the view and past the collision circle
      const tall = list.filter((entry) => entry.model.height > 2.82 && entry.model.crown > 1.7 && entry.model.crown < 99 && entry.model.trunk < .8), rooted = new Set<Scatter>()
      if (tall.length && wood) for (const p of wood.spots) {
        const entry = tall[Math.floor(rng() * tall.length)]
        const scale = Math.min(9, Math.max(.55, CROWN_BASE / entry.model.crown)) * (.95 + rng() * .3)
        const tree: Scatter = { x: p.x, z: p.z, y: p.y - .055, yaw: p.yaw, scale, light: .79 + rng() * .27, reach: compact ? 60 : 90 }
        entry.points.push(tree); rooted.add(tree)
        if (p.bar) p.bar.r = Math.max(.34, entry.model.trunk * scale)
      }
      if (rooted.size && wood) wood.plateNear.value = PLATE_NEAR
      for (const { model, points } of list) if (points.length) for (const part of model.meshes) {
        const show = grove(root, part.geometry, part.bark ? bark : leaf, points, !compact && model.height > 3.3)
        draw.push({ show, far: model.height > 3 ? (compact ? 98 : 155) : (compact ? 45 : 72) })
        // a forest tree is no twin: a cut or a felled palm never takes it
        points.forEach((pt, i) => { if (!rooted.has(pt)) twins.push({ x: pt.x, z: pt.z, crown: !part.bark && model.height > 2.82, hide: () => show.hide(i) }) })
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

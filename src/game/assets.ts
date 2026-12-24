import { bakeScan, SCANS, type Scan, type ScanName } from './scan-kit'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { grain, soften } from './materials'
import { flame } from './flame'
import { fieldLit } from './depths/light'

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
  'bohio-ruin',
  'temple',
  'stall',
  'column',
  'fire',
  'pier',
] as const
const cutouts = ['banana', 'tree', 'fern', 'frond', 'grassTuft'] as const
const surfaces = [
  'woven',
  'woven-normal',
  'woven-rough',
  'woven-metal',
  'linen',
  'linen-normal',
  'sand',
  'sand-normal',
  'sand-rough',
  'rock',
  'rock-normal',
  'rock-rough',
  'grass',
  'grass-normal',
  'sky-day',
  'sky-gold',
  'sky-storm',
  'sea',
  'flow',
  'waves',
  'foam',
  'caustics',
  'cloud-noise',
  'detail-normal',
  'bark',
  'barkNormal',
  'palm-bark-rough',
  'limestone',
  'limestone-normal',
  'limestone-rough',
  'canopy',
  'court-albedo',
  'court-normal',
  'court-rough',
  'court-ao',
] as const
type ModelName = (typeof models)[number]
// The refit rig your own fleet wears: linen sails and standing rigging, and on the caravel twelve guns on a hull narrowed below the gunwale
const rigs = ['canoe', 'launch', 'caravel', 'caravel-lod'] as const
type ImageName = (typeof cutouts)[number] | (typeof surfaces)[number]
export type Textures = Record<ImageName, T.Texture>
// frontier-kit material -> texture, tiles per metre, depth of the grain (0..1), and a darker colour for cloth that burns out white in the sun
const DRESS: Record<string, readonly [ImageName, number, number, number?]> = {
  CampWood: ['bark', 1.7, 1], CampBark: ['bark', 1.3, 1], Stave: ['bark', 2.2, 1], Walnut: ['bark', 2.6, 0.8], ChestWood: ['bark', 2.4, 1],
  Thatch: ['bark', 1.5, 0.9], ThatchDark: ['bark', 1.5, 0.9], YucaStem: ['bark', 3, 0.7],
  DenRock: ['rock', 0.33, 1], Limestone: ['rock', 0.7, 1], LimestoneDark: ['rock', 0.7, 1], Soil: ['rock', 0.9, 0.8], Clay: ['rock', 1.6, 0.5],
  Canvas: ['woven', 3, 0.9, 0x9a8c6e], TentShade: ['woven', 3, 0.9, 0x6f654f], FlagWhite: ['woven', 3.4, 0.7, 0xb5ad98], Crimson: ['woven', 3.4, 0.7], Rope: ['woven', 5, 0.6],
}
export type Assets = {
  models: Record<ModelName, T.Group>
  refit: Partial<Record<(typeof rigs)[number], T.Group>> // empty on phones, which keep the plain hulls
  textures: Textures
  court: { brazier: T.Group; stele: T.Group }
  /** 0.28 outdoor scans, desktop only */
  scans?: Record<ScanName, Scan>
  craft: T.Group
  arms: T.Group // FoeBlade, FoeSpear, FoeAxe: weapons for the expedition foes, each origin at the grip
  // 0.18 troop kit (Crossbow, Arquebus, Rodela, Montante, Drum, Quiver, Flask, Leash, Pavise; grip at the origin, tip along -Z).
  // Undefined when the file failed: troops then carry their foe-arm
  kit?: T.Group
  // 0.20 site props (Palisade, Gate, Tent, Watchtower, Strongbox, Cairn, Den, ...; each stands on its origin).
  // Undefined when the file failed: the free-roam sites then keep only their huts and fires
  frontier?: T.Group
  // 0.29 the villagers' things (village-props.ts); undefined when the file failed: people then work empty-handed
  village?: T.Group
  legacy: T.Group
  house: T.Group
  compact: boolean
}
// Forged item models in public/items/models/, keyed by base, unique or orb id (data.ts): every base and unique has one. gear-visual.ts loads
// one on first equip, outside the eager loader above, so a missing file cannot fail loadAssets; until it is there the procedural piece shows.
// CATALOG_MODELS (tools/forge_catalog, Blender) are named after their item and built in the space of the bone they ride; the others
// (tools/forge-items.py) are listed below with their file. tools/item-models-check.cjs checks files, names and catalogue against each other.
export const CATALOG_MODELS: ReadonlySet<string> = new Set(
  `
  o_buckler o_tideshield o_coralguard h_cap h_hood c_jerkin c_coat g_hand_wrap g_grip g_lodestone b_hide b_sea_leather b_surf a_shell
  a_tooth r_brass r_coral r_ember w_tidecall_2 w_tidecall_3 w_tidecall_4 w_tidecall_5 w_macana_2 w_macana_3 w_macana_4 w_macana_5
  w_azagaya_2 w_azagaya_3 w_azagaya_4 w_azagaya_5 w_guayacan_2 w_guayacan_3 w_guayacan_4 w_guayacan_5 w_pedernal_2 w_pedernal_3 w_pedernal_4
  w_pedernal_5 w_atlatl_2 w_atlatl_3 w_atlatl_4 w_atlatl_5 w_toledo_2 w_toledo_3 w_toledo_4 w_toledo_5 off_shield_3 off_shield_4
  off_shield_5 off_buckler_2 off_buckler_3 off_buckler_4 off_buckler_5 off_totem_1 off_totem_3 off_totem_4 off_totem_5 helm_cloth_2
  helm_cloth_4 helm_cloth_5 helm_hide_2 helm_hide_3 helm_hide_4 helm_hide_5 helm_plate_1 helm_plate_3 helm_plate_4 helm_plate_5
  chest_cloth_1 chest_cloth_2 chest_cloth_3 chest_cloth_4 chest_cloth_5 chest_hide_3 chest_hide_4 chest_hide_5 chest_plate_2 chest_plate_4
  chest_plate_5 gloves_cloth_2 gloves_cloth_4 gloves_cloth_5 gloves_hide_2 gloves_hide_3 gloves_hide_4 gloves_hide_5 gloves_plate_1
  gloves_plate_3 gloves_plate_4 gloves_plate_5 legs_cloth_1 legs_cloth_2 legs_cloth_3 legs_cloth_4 legs_cloth_5 legs_hide_1 legs_hide_2
  legs_hide_3 legs_hide_4 legs_hide_5 legs_plate_1 legs_plate_2 legs_plate_3 legs_plate_4 legs_plate_5 boots_cloth_2 boots_cloth_3
  boots_cloth_4 boots_cloth_5 boots_hide_4 boots_hide_5 boots_plate_1 boots_plate_2 boots_plate_3 boots_plate_4 boots_plate_5 a_feather
  a_guanin_disc a_jaguar_fang a_cemi a_sunstone a_storm_eye a_ancestor r_shell r_bone r_obsidian r_pearl r_guanin r_serpent r_sun r_ancestor
  tidewarden_gauntlets undertow_blade sunfire_crown stormwake_cloak ironclad_bulwark pedernal_stealth_gloves tide_pilot_compass
  ledger_of_the_drowned gavel_solar_shockwave salt_baron_oar fray_toribio_mask feintmaster_sabre tidepath_shell reefcaller_staff
  hurakan_spindle jawbreaker_macana ceiba_heartmaul hutia_fang_azagaya wavepiercer_azagaya windstring_bow obsidian_veilblade areito_sting
  sunthrower_atlatl noonday_serpent hidalgos_bane last_word_sabre thornback_aegis bulwark_cemi waspsting_buckler whispering_zemi
  jaguar_skull_mask rite_keepers_crown conquistador_morion last_breath_cuirass ceiba_shade_coat behique_mending_robe snakehandler_grips
  tidebreaker_fists tide_scribe_gloves reed_dancer_leggings immovable_greaves rising_tide_wraps last_stand_chausses wavewalker_boots
  ironfoot_stompers chain_runner_sandals stalker_quietstep eye_of_hurakan jaguar_fang_talisman far_sky_feather guanin_sun_disc
  cemi_of_whispers slipknot_ring unbroken_ring tidepool_pearl_ring ancestor_bones_ring u2_heartwood u2_longshadow u2_stormguaya u2_sevencuts
  u2_noonmaker u2_drownedchoir u2_tidecutter u2_firstbatey u2_eldermantle u2_longcrossing u2_stormhands u2_gildedvisor m_conchheart
  m_sunbreaker m_stormcrown m_unbroken m_tidemaker m_firstcanoe
  halfmoon_guanin squall_glass reefhunters_bib little_canoa banked_ember red_reef_crown deepwater_claw war_fotuto
  cowrie_band cowrie_vest cowrie_bracers cowrie_skirt farreef_shawl noonray_diadem blackglass_cuirass redsurf_warskirt guanin_breakers
  moonwake_crescent squallglass_macana canoebreaker_macana boneshoal_club redreef_fork emberglass_tooth redplume_warbow dawnfire_atlatl
`
    .trim()
    .split(/\s+/),
)
export const ITEM_MODEL_NAMES: Readonly<Record<string, string>> = {
  ...Object.fromEntries([...CATALOG_MODELS].map((id) => [id, id])),
  w_tidecall: 'tidecall-staff',
  w_macana: 'macana-obsidian',
  w_azagaya: 'azagaya-harpoon',
  w_guayacan: 'guayacan-bow',
  w_pedernal: 'pedernal-dagger',
  w_atlatl: 'sunfire-atlatl',
  w_toledo: 'toledo-sabre',
  rearhook_azagaya: 'sovereign-glaive', // the one polearm unique (on the Azagaya)
  o_targe: 'shield-chimalli',
  h_helm: 'helm-ironclad-morion',
  h_crown: 'helm-sun-crown',
  c_mail: 'chest-jaguar-cuirass',
  c_breaker: 'chest-reef-mantle',
  g_gauntlet: 'gloves-coral-bracers',
  b_sandal: 'boots-wind-sandals',
  a_pearl: 'amulet-zemi-heart',
  r_jade: 'ring-serpent-jade',
  orb_transmute: 'orb-tide-transmute',
  orb_chaos: 'orb-obsidian-chaos',
  orb_exalt: 'orb-solar-exalt',
  orb_ancestral: 'orb-ceniza-vaal', // the corrupting endgame orb: closest to B's Vaal ember (Vaal itself is cut, SPEC2 §13)
  // the supplies (tools/forge_catalog/stack.py): loaded only when asked for
  reef_fish: 'reef_fish', guava: 'guava', bread: 'bread', leaf: 'leaf', salve: 'salve', yuca: 'yuca', cord: 'cord', wood: 'wood', shard: 'shard',
  jade: 'jade', conch: 'conch', shell: 'shell', pearl: 'pearl', part: 'part', sail: 'sail', charm: 'charm', knot: 'knot', sunbird: 'sunbird',
  tonic: 'tonic', bone_key: 'bone_key',
}
export const itemModelUrl = (id: string): string | undefined =>
  Object.hasOwn(ITEM_MODEL_NAMES, id) ? `/items/models/${ITEM_MODEL_NAMES[id]}.glb` : undefined
let assets: Assets | undefined
let reduced = false

const isDataMap = (name: string) =>
  name === 'sea' ||
  name === 'flow' ||
  name === 'waves' ||
  name === 'barkNormal' ||
  name === 'foam' ||
  name === 'caustics' ||
  name === 'cloud-noise' ||
  name.includes('-normal') ||
  name.includes('-rough') ||
  name.includes('-ao') ||
  name.includes('-metal')

const isAtlasMap = (name: string) => name.startsWith('woven')
// Timber within about 1.3 m of the sea (it lies at 0) stays wet and glossy, and dark along the waterline
export const wetTimber = (shader: { vertexShader: string; fragmentShader: string }) => {
  shader.vertexShader = 'varying float wetY;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nwetY = (modelMatrix * vec4(transformed, 1.0)).y;')
  shader.fragmentShader = 'varying float wetY;\n' + shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.28, roughnessFactor, smoothstep(.08, 1.35, wetY));\ndiffuseColor.rgb *= 1.0 - .3 * (1.0 - smoothstep(.05, .6, wetY));')
}

// Cloth without uvs (the shawl): threads from the weave scan along the cloth's own height and turn, with their relief and a soft edge of fibres
function wovenCloth(mat: T.MeshPhysicalMaterial, weave: T.Texture) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.weaveScan = { value: weave }
    s.vertexShader = 'varying vec3 clothP;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nclothP = position;')
    s.fragmentShader = 'varying vec3 clothP; uniform sampler2D weaveScan;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 clUv = vec2(atan(clothP.x, clothP.z) * .95, clothP.y * 2.9) * 1.55;
        float clT = texture2D(weaveScan, clUv).g / .4, clF = texture2D(weaveScan, clUv * 2.9 + .3).g / .4;
        diffuseColor.rgb *= clamp(clT * .72 + clF * .28, .45, 1.6) * mix(vec3(1.), vec3(.94, 1., 1.05), clF - .5);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(normal - vec3(dFdx(clT), dFdy(clT), 0.) * .34 * smoothstep(7., 1.5, length(vViewPosition)));`)
  }
  mat.customProgramCacheKey = () => 'woven-cloth-1'
}
// Hair: black and glossy. Two highlights along the strand (after Kajiya and Kay), the second tinted and shifted towards the tip,
// and a cool one from the open sky so shaded braids still shine; beads keep their colour and gloss
function strandHair(mat: T.MeshPhysicalMaterial) {
  mat.onBeforeCompile = (s) => {
    for (const chunk of ['roughnessmap_fragment', 'lights_physical_fragment', 'lights_fragment_end']) if (!s.fragmentShader.includes(`#include <${chunk}>`)) throw new Error('strandHair: no ' + chunk)
    s.vertexShader = 'varying vec3 hairT; varying vec3 hairP;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nhairT = normalMatrix * vec3(.10, -.97, .20); hairP = position;')
    s.fragmentShader = 'varying vec3 hairT; varying vec3 hairP; float bead = 0.;\n' + s.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        bead = smoothstep(.16, .3, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
        roughnessFactor = mix(.6, .26, bead);
        diffuseColor.rgb *= mix(vec3(.36, .34, .39), vec3(1.), bead);`)
      // the wide grazing shine of a plain surface is what turned the locks grey at noon
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.specularColor *= mix(.1, 1., bead); material.specularF90 *= mix(.03, 1., bead);
        #ifdef USE_SHEEN
          material.sheenColor *= bead;
        #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec3 hV = normalize(vViewPosition);
        vec3 hT = normalize(normalize(hairT) + normal * .12), hT2 = normalize(normalize(hairT) - normal * .16);
        float aSky = dot(hT, normalize(hV + normalize(mat3(viewMatrix) * vec3(0., 1., .0))));
        // one band in the body's own space (metres from the skull), so it rides the braids instead of sparkling on every twist
        float bandY = (hairP.y + .13 - .022 * sin(hairP.x * 31. + hairP.z * 17.)) / .055, band = exp(-bandY * bandY) * (.35 + .65 * saturate(dot(normal, hV)));
        reflectedLight.indirectSpecular += (band * vec3(.022, .024, .034) + pow(max(0., 1. - aSky * aSky), 40.) * vec3(.002, .003, .006)) * (1. - bead);
        #if NUM_DIR_LIGHTS > 0
          vec3 hH = normalize(hV + directionalLights[0].direction);
          float a1 = dot(hT, hH), a2 = dot(hT2, hH), nl = saturate(dot(normal, directionalLights[0].direction)), wrapL = clamp(dot(normal, directionalLights[0].direction) * .6 + .4, 0., 1.);
          // how much of the sun reaches here, read back from the diffuse term: no highlight inside a cast shadow
          float open = clamp(dot(reflectedLight.directDiffuse, vec3(1.)) / max(1e-6, nl * dot(directionalLights[0].color * material.diffuseColor, vec3(1.)) * RECIPROCAL_PI), 0., 1.);
          open = mix(1., open, smoothstep(0., .25, nl));
          reflectedLight.directSpecular += (pow(max(0., 1. - a1 * a1), 140.) * vec3(.009, .009, .011) + pow(max(0., 1. - a2 * a2), 50.) * vec3(.004, .002, .001)) * directionalLights[0].color * wrapL * open * (1. - bead);
        #endif`)
  }
  mat.customProgramCacheKey = () => 'strand-hair-30b'
}

export function markShared(root: T.Object3D | T.BufferGeometry | T.Material | T.Texture) {
  if ('userData' in root && root.userData) {
    root.userData.sharedAsset = true
  }
  if (root instanceof T.Object3D) {
    root.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Line || o instanceof T.Sprite) {
        if (o.geometry) o.geometry.userData.sharedAsset = true
        if (Array.isArray(o.material)) o.material.forEach((m) => (m.userData.sharedAsset = true))
        else if (o.material) o.material.userData.sharedAsset = true
      }
    })
  }
}

// The loaded texture table, for code that dresses materials outside the engine (gear-visual.ts); undefined before the first load.
export const loadedTextures = () => assets?.textures

// One load at a time: the title screen starts it, the click joins it and takes over its progress
let pending: { compact: boolean; load: Promise<Assets>; at: number; heard: ((n: number) => void)[] } | undefined
export function loadAssets(progress: (n: number) => void, compact = navigator.hardwareConcurrency <= 2) {
  if (assets && reduced === compact) return Promise.resolve(assets)
  if (pending?.compact !== compact) {
    const next = { compact, at: 0, heard: [] as ((n: number) => void)[] } as NonNullable<typeof pending>
    next.load = loadAll((n) => { next.at = n; for (const f of next.heard) f(n) }, compact)
    const over = () => { if (pending === next) pending = undefined }
    void next.load.then(over, over)
    pending = next
  }
  pending.heard.push(progress)
  if (pending.at) progress(pending.at)
  return pending.load
}
async function loadAll(
  progress: (n: number) => void,
  compact: boolean,
): Promise<Assets> {
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder) // troop-kit is Meshopt-packed
  const images = new T.TextureLoader()
  const meshes = {} as Assets['models'],
    textures = {} as Textures,
    refit: Assets['refit'] = {}
  let count = 0
  const total = models.length + surfaces.length + cutouts.length + 10 + (compact ? 0 : rigs.length)
  const done = () => progress(++count / total)
  let kit: T.Group | undefined, frontier: T.Group | undefined, village: T.Group | undefined
  let craft!: T.Group, arms!: T.Group, legacy!: T.Group, legacyTexture!: T.Texture, house!: T.Group
  let courtBrazier!: T.Group, courtStele!: T.Group
  let scans: Record<ScanName, Scan> | undefined
  await Promise.all([
    gltf.loadAsync(`/models/palm-house${compact ? '-lod' : ''}.glb`).then((f) => {
      house = f.scene
      done()
    }),
    gltf.loadAsync(`/models/island-craft${compact ? '-lod' : ''}.glb`).then((f) => {
      craft = f.scene
      done()
    }),
    gltf.loadAsync(`/models/foe-arms${compact ? '-lod' : ''}.glb`).then((f) => {
      arms = f.scene
      arms.traverse((m) => {
        if (m instanceof T.Mesh) m.castShadow = m.receiveShadow = true
      })
      done()
    }),
    // Caught: a missing or broken kit file must never reject this Promise.all (the boot)
    gltf
      .loadAsync(`/models/troop-kit${compact ? '-lod' : ''}.glb`)
      .then((f) => {
        kit = f.scene
        kit.traverse((m) => {
          if (m instanceof T.Mesh) m.castShadow = m.receiveShadow = true
        })
      })
      .catch((e) => console.warn('troop-kit not loaded; troops keep their foe-arms', e))
      .finally(done),
    gltf
      .loadAsync('/models/frontier-kit.glb')
      .then((f) => {
        frontier = f.scene
        frontier.traverse((m) => {
          if (m instanceof T.Mesh) m.castShadow = m.receiveShadow = true
        })
      })
      .catch((e) => console.warn('frontier-kit not loaded; the free-roam sites keep only their huts and fires', e))
      .finally(done),
    gltf
      .loadAsync('/models/village-props.glb')
      .then((f) => {
        village = f.scene
      })
      .catch((e) => console.warn('village-props not loaded; villagers work empty-handed', e))
      .finally(done),
    gltf.loadAsync('/models/araya.glb').then((f) => {
      legacy = f.scene
      done()
    }),
    images.loadAsync('/textures/araya-craft.webp').then((t) => {
      legacyTexture = t
      t.flipY = false
      t.colorSpace = T.SRGBColorSpace
      t.anisotropy = compact ? 2 : 8
      done()
    }),
    gltf.loadAsync('/models/court-brazier.glb').then((f) => {
      courtBrazier = f.scene
      done()
    }),
    gltf.loadAsync('/models/court-stele.glb').then((f) => {
      courtStele = f.scene
      done()
    }),
    // 0.28 outdoor scans: phones keep the blob boulders, and so does a desktop where one fails to load
    ...(compact ? [] : [Promise.all(SCANS.map(async (n) => [n, bakeScan((await gltf.loadAsync(`/props/scan/${n}.glb`)).scene, n)] as const))
      .then((all) => { scans = Object.fromEntries(all) as Record<ScanName, Scan> })
      .catch((e) => console.warn('scans not loaded; boulders stay procedural', e))]),
    ...models.map(async (name) => {
      const detail =
        compact && ['sovereign', 'amana', 'villager', 'expedition', 'bohio', 'bohio-ruin', 'stall', 'fire', 'caravel'].includes(name)
          ? '-lod'
          : ''
      meshes[name] = (await gltf.loadAsync(`/models/${name}${detail}.glb`)).scene
      done()
    }),
    ...rigs.filter(() => !compact).map(async (name) => {
      refit[name] = (await gltf.loadAsync(`/models/${name}-refit.glb`)).scene
      done()
    }),
    ...[...surfaces, ...cutouts].map(async (name) => {
      if (compact && (name === 'flow' || name === 'waves' || name.startsWith('linen'))) return done() // phones draw no mirror and no wind sea and no refit sails, so they skip those maps
      const sky = name.startsWith('sky-'), ext = sky || (cutouts as readonly string[]).includes(name) ? '.webp' : '.jpg'
      const file =
        sky
          ? name.replace('-', '/')
          : name === 'bark'
            ? 'palm-bark'
            : name === 'barkNormal'
              ? 'palm-bark-normal'
              : name
      const tex = await images.loadAsync(`/textures/${file}${ext}`)
      if (!isDataMap(name)) tex.colorSpace = T.SRGBColorSpace
      if (isAtlasMap(name) || name.startsWith('linen')) tex.flipY = false // the refit sails carry glTF uvs
      if (!isAtlasMap(name) && !(cutouts as readonly string[]).includes(name)) {
        tex.wrapS = tex.wrapT = T.RepeatWrapping
      }
      tex.anisotropy = name === 'sea' ? 2 : compact ? 2 : 8
      if (sky) {
        // half a panorama: round about it repeats, up it ends. No mips, or a seam shows where the turn starts over
        tex.wrapT = T.ClampToEdgeWrapping
        tex.generateMipmaps = false
        tex.minFilter = T.LinearFilter
        tex.anisotropy = 1
      }
      textures[name] = tex
      done()
    }),
  ])

  // Rich atlas-matched PBR materials (normal + roughness + metalness per 4x4 tile of woven.jpg)
  const makeAtlasPBR = (opts: {
    normalScale?: number
    roughness?: number
    metalness?: number
    env?: number
    sheen?: number
    sheenRough?: number
    sheenColor?: number
    clearcoat?: number
    emissiveEmbers?: boolean
  } = {}) => {
    const mat = compact
      ? new T.MeshStandardMaterial({
          map: textures.woven,
          normalMap: textures['woven-normal'],
          normalScale: new T.Vector2(opts.normalScale ?? 0.82, opts.normalScale ?? 0.82),
          roughnessMap: textures['woven-rough'],
          metalnessMap: textures['woven-metal'],
          roughness: opts.roughness ?? 1.0,
          metalness: opts.metalness ?? 1.0,
          vertexColors: true,
          side: T.DoubleSide,
          envMapIntensity: opts.env ?? 0.85,
        })
      : new T.MeshPhysicalMaterial({
          map: textures.woven,
          normalMap: textures['woven-normal'],
          normalScale: new T.Vector2(opts.normalScale ?? 0.95, opts.normalScale ?? 0.95),
          roughnessMap: textures['woven-rough'],
          metalnessMap: textures['woven-metal'],
          roughness: opts.roughness ?? 1.0,
          metalness: opts.metalness ?? 1.0,
          vertexColors: true,
          side: T.DoubleSide,
          envMapIntensity: opts.env ?? 0.95,
          sheen: opts.sheen ?? 0,
          sheenRoughness: opts.sheenRough ?? 0.65,
          sheenColor: new T.Color(opts.sheenColor ?? 0xffe4c4),
          clearcoat: opts.clearcoat ?? 0,
          clearcoatRoughness: 0.38,
        })
    if (opts.emissiveEmbers) {
      // Make vivid orange-gold ember vertex colors glow softly for HDR bloom
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          #ifdef USE_COLOR
            float ember = smoothstep(0.32, 0.72, vColor.r - vColor.b * 2.2) * smoothstep(0.08, 0.38, vColor.r - vColor.g * 0.65);
            totalEmissiveRadiance += vColor.rgb * ember * 2.35;
          #endif`,
        )
      }
      mat.customProgramCacheKey = () => 'atlas-ember-pbr'
    }
    return mat
  }

  // Dedicated physically tuned materials per asset family
  const archMat = makeAtlasPBR({ normalScale: 1.08, env: 0.88, emissiveEmbers: true }) // temple, column (glowing braziers!)
  const woodMat = makeAtlasPBR({ normalScale: 0.96, env: 0.82 }) // pier, bohio, stall
  const boatMat = makeAtlasPBR({ normalScale: 0.92, env: 0.95, clearcoat: 0.12 }) // damp cedar sheen on canoe/launch/caravel
  const fireMat = makeAtlasPBR({ normalScale: 1.05, env: 0.7, emissiveEmbers: true }) // glowing hearth embers
  const weave = compact ? null : await images.loadAsync('/textures/weave.jpg').then((t) => { t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return t })
  const peopleMat = makeAtlasPBR({
    normalScale: 0.62,
    env: 0.92,
    sheen: 0.38,
    sheenRough: 0.62,
    sheenColor: 0xffd7b0,
  })
  // Skin, cropped hair and cloth told apart in one shader. The atlas's first tile is its plain one: warm there is skin, near-black is hair
  if (!compact) {
    peopleMat.onBeforeCompile = (shader) => {
      for (const chunk of ['color_fragment', 'normal_fragment_maps', 'lights_physical_fragment', 'lights_fragment_end', 'emissivemap_fragment']) if (!shader.fragmentShader.includes(`#include <${chunk}>`)) throw new Error('peopleMat: no ' + chunk)
      // threads (0.30): the weave photo laid eight and thirty times finer over the atlas, as light, dark and relief
      shader.uniforms.threadScan = { value: weave }
      shader.uniforms.poreScan = { value: textures['detail-normal'] }
      shader.vertexShader = 'varying vec3 bodyP; varying vec3 bodyN;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nbodyP = position; bodyN = normal;')
      shader.fragmentShader = ('uniform sampler2D threadScan, poreScan;\nvarying vec3 bodyP; varying vec3 bodyN;\nfloat bareSkin = 0., cropHair = 0., thread = 1., pore = 0., warm = 0.;\n' + shader.fragmentShader)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 thUv = vMapUv * 46., tile = floor(vMapUv * 4.);
          float plain = step(tile.x + tile.y * 4., .5), near = smoothstep(6., 1.5, length(vViewPosition));
          thread = texture2D(threadScan, thUv).g / .4 * .7 + texture2D(threadScan, thUv * 3.7).g / .4 * .3;
          thread = 1. + (thread - 1.) * (1. + .5 * near);
          warm = smoothstep(.05, .22, diffuseColor.r - diffuseColor.b);
          bareSkin = plain * warm * smoothstep(.62, .34, diffuseColor.r);
          cropHair = plain * (1. - smoothstep(.022, .06, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))));
          diffuseColor.rgb *= mix(clamp(thread, .5, 1.55), 1., max(bareSkin, cropHair));
          // the atlas paints skin a flat orange: living brown skin is less saturated, with the red kept
          float orange = smoothstep(.10, .34, diffuseColor.r - diffuseColor.b) * smoothstep(1.15, 1.6, diffuseColor.r / max(diffuseColor.g, .01));
          float skL = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(skL), diffuseColor.rgb, .74) * vec3(.80, .71, .66), orange);
          // pores and uneven blood under the skin, laid from three sides in the body's rest pose
          vec3 bw = pow(abs(normalize(bodyN)), vec3(4.)); bw /= max(.0001, bw.x + bw.y + bw.z);
          vec3 bp = bodyP * 5.5;
          vec2 pd = texture2D(poreScan, bp.zy).rg * bw.x + texture2D(poreScan, bp.xz).rg * bw.y + texture2D(poreScan, bp.xy).rg * bw.z;
          pore = (pd.x + pd.y - 1.) * bareSkin * smoothstep(8., 2., length(vViewPosition));
          float blood = texture2D(poreScan, bodyP.xy * .45 + bodyP.z * .31).r - .5;
          diffuseColor.rgb *= (1. + pore * .2) * mix(vec3(1.), vec3(1.14, .9, .86), clamp(blood * 1.6, -.5, .7) * bareSkin);
          diffuseColor.rgb *= mix(1., .55, cropHair);`)
        // a hurt flush or a glow lights skin and cloth, not black hair: red on black read as dyed
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1. - .9 * cropHair;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec2 thD = vec2(dFdx(thread), dFdy(thread)) * smoothstep(6., 1.2, length(vViewPosition)) * .26 * (1. - max(bareSkin, cropHair));
          thD += vec2(dFdx(pore), dFdy(pore)) * .16;
          normal = normalize(normal - vec3(thD, 0.));`)
        // oil on what faces the sky (shoulders, cheeks, brow); no velvet on skin or hair
        .replace('#include <lights_physical_fragment>', `
          float oil = smoothstep(.05, .8, normalize(bodyN).y);
          roughnessFactor = mix(roughnessFactor, mix(.54, .37, oil) - pore * .3, bareSkin * .92);
          roughnessFactor = mix(roughnessFactor, .42, cropHair);
          #include <lights_physical_fragment>
          material.specularColor *= 1. - .5 * cropHair; material.specularF90 *= 1. - .82 * cropHair;
          #ifdef USE_SHEEN
            material.sheenColor *= (1. - bareSkin) * (1. - cropHair);
          #endif`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          float facing = saturate(dot(normal, normalize(vViewPosition)));
          float rimN = pow(1. - facing, 2.8);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.15, .62, .38) * warm * (1. - metalnessFactor) * (.10 + .24 * rimN) * (1. - .6 * bareSkin);
          // loose fibres catch the light round the edge of cloth
          float fibre = (1. - bareSkin) * (1. - cropHair) * (1. - metalnessFactor) * clamp(thread, .5, 1.6) * pow(1. - facing, 3.2);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * fibre * .5;
          #if NUM_DIR_LIGHTS > 0
            float toSun = dot(normal, directionalLights[0].direction);
            vec3 sunC = directionalLights[0].color;
            // light that enters skin leaves it red, just past the shadow line
            float past = clamp((toSun + .45) / 1.45, 0., 1.) - saturate(toSun);
            reflectedLight.directDiffuse += diffuseColor.rgb * sunC * RECIPROCAL_PI * past * vec3(.95, .26, .1) * bareSkin * .8;
            reflectedLight.directDiffuse += diffuseColor.rgb * sunC * fibre * saturate(toSun + .6) * .3;
            reflectedLight.indirectDiffuse *= mix(vec3(1.), mix(vec3(.82, .86, 1.04), vec3(1.05, 1., .96), saturate(toSun * 1.6 + .2)), bareSkin);
            reflectedLight.directDiffuse += sunC * pow(1. - facing, 4.) * saturate(toSun + .35) * vec3(.05, .032, .022) * bareSkin;
            // a ring of shine round cropped black hair
            float ha = dot(normalize(mat3(viewMatrix) * vec3(0., 1., 0.) + normal * .15), normalize(normalize(vViewPosition) + directionalLights[0].direction));
            reflectedLight.directSpecular += sunC * pow(max(0., 1. - ha * ha), 36.) * vec3(.03, .028, .03) * cropHair * saturate(toSun * .6 + .4);
          #endif`)
    }
    peopleMat.customProgramCacheKey = () => 'people-skin-30c'
  }

  // Helper to ensure triplanar-ish box UVs on un-UV'd sovereign stone pieces
  const boxUV = (geom: T.BufferGeometry, sx = 0.36, sy = 0.33) => {
    const pos = geom.getAttribute('position')
    const norm = geom.getAttribute('normal')
    if (!pos || !norm) return
    const uvs = new Float32Array(pos.count * 2)
    for (let i = 0; i < pos.count; i++) {
      const side = Math.abs(norm.getX(i)) > 0.64
      const top = Math.abs(norm.getY(i)) > 0.64
      uvs[i * 2] = (side ? pos.getZ(i) : pos.getX(i)) * sx
      uvs[i * 2 + 1] = (top ? pos.getZ(i) : pos.getY(i)) * sy
    }
    geom.setAttribute('uv', new T.BufferAttribute(uvs, 2))
  }

  models.forEach((name) =>
    meshes[name].traverse((m) => {
      if (!(m instanceof T.Mesh)) return
      // glTF pictures come in at anisotropy 1 and smear at a slant
      for (const t of Object.values(m.material)) if (t instanceof T.Texture) t.anisotropy = compact ? 2 : 8
      if (!compact && (name === 'amana' || name === 'villager' || name === 'expedition' || (name === 'sovereign' && !/Watch|Lintel/.test(m.name)))) soften(m.geometry)
      if (name === 'sovereign') {
        const stone = /Watch|Lintel/.test(m.name)
        const relief = /SunRelief/.test(m.name)
        const cloth = /Shawl|Mantle/.test(m.name)
        const hair = /Hairfall|Crest/.test(m.name)
        const magic = /Ray|Heron|Sunbird|Storm/.test(m.name)
        if (stone) {
          boxUV(m.geometry, 0.36, 0.33)
          m.material = new T.MeshStandardMaterial({
            vertexColors: true,
            side: T.DoubleSide,
            map: textures.rock,
            normalMap: textures['rock-normal'],
            roughnessMap: textures['rock-rough'],
            normalScale: new T.Vector2(0.92, 0.92),
            roughness: 0.94,
            metalness: 0.04,
            envMapIntensity: 0.85,
            color: new T.Color(2.45, 2.58, 2.40),
          })
        } else if (relief) {
          boxUV(m.geometry, 0.8, 0.8)
          m.material = new T.MeshPhysicalMaterial({
            vertexColors: true,
            side: T.DoubleSide,
            normalMap: textures['detail-normal'],
            normalScale: new T.Vector2(0.42, 0.42),
            roughness: 0.44,
            metalness: 0.52,
            envMapIntensity: 1.25,
            clearcoat: 0.14,
          })
        } else if (cloth) {
          m.material = compact
            ? new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.82 })
            : new T.MeshPhysicalMaterial({
                vertexColors: true,
                side: T.DoubleSide,
                roughness: 0.84,
                metalness: 0.03,
                sheen: 0.72,
                sheenRoughness: 0.58,
                sheenColor: new T.Color(0xffcfa0),
                envMapIntensity: 0.75,
              })
          if (weave) wovenCloth(m.material as T.MeshPhysicalMaterial, weave)
        } else if (hair) {
          m.material = compact
            ? new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.48 })
            : new T.MeshPhysicalMaterial({
                vertexColors: true,
                side: T.DoubleSide,
                roughness: 0.42,
                metalness: 0.06,
                sheen: 0.14, // more turns black locks grey under the noon sun
                sheenRoughness: 0.35,
                sheenColor: new T.Color(0x6a4632),
                envMapIntensity: 0.7,
              })
          if (!compact) strandHair(m.material as T.MeshPhysicalMaterial)
        } else {
          m.material = new T.MeshStandardMaterial({
            vertexColors: true,
            side: T.DoubleSide,
            roughness: magic ? 0.36 : 0.62,
            metalness: magic ? 0.18 : 0.12,
            emissive: magic ? 0x1e8f8b : 0x000000,
            emissiveIntensity: magic ? 0.92 : 0,
            envMapIntensity: 1.0,
          })
        }
      } else if (['amana', 'villager', 'expedition'].includes(name)) {
        m.material = peopleMat
      } else if (name === 'fire') {
        m.material = fireMat
      } else if (name === 'temple' || name === 'column') {
        m.material = archMat
      } else if (name === 'canoe' || name === 'launch' || name === 'caravel' || name === 'caravel-lod') {
        m.material = boatMat
      } else {
        m.material = woodMat
      }
      m.castShadow = m.receiveShadow = true
    }),
  )

  // the hearth ships as stones and logs: real fire stands in it
  meshes.fire.add(flame(new T.Vector3(0, 0.16, 0), 1.15, 1.45, 0.9))

  if (!compact) {
    boatMat.onBeforeCompile = wetTimber
    boatMat.customProgramCacheKey = () => 'boat-wet-1'
    // The refit hull flies your colours: its red paint aloft (flag stripes, pennants, yards) turns teal; that paint is a dark vertex red, so it is told by hue, not by r - g
    const ownMat = boatMat.clone()
    ownMat.onBeforeCompile = (shader) => {
      wetTimber(shader)
      shader.vertexShader = 'varying float ownY;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nownY = position.y;')
      shader.fragmentShader = 'varying float ownY;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float ownRed = smoothstep(.5, .8, (diffuseColor.r - diffuseColor.g) / max(diffuseColor.r, .02)) * step(.03, diffuseColor.r) * smoothstep(10., 11.5, ownY);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.05, .2, .18), ownRed);`)
    }
    ownMat.customProgramCacheKey = () => 'boat-own-2'
    textures['linen-normal'].repeat.set(16, 16) // a 64 px weave tile: 256 threads across a sail
    const linen = new T.MeshPhysicalMaterial({ name: 'linen', map: textures.linen, normalMap: textures['linen-normal'], roughness: 0.78, metalness: 0, side: T.DoubleSide, sheen: 1, sheenRoughness: 0.85, sheenColor: new T.Color(0xffffff), envMapIntensity: 0.9 })
    for (const name of rigs) {
      const rig = refit[name]!
      rig.traverse((m) => {
        if (!(m instanceof T.Mesh)) return
        const made = (m.material as T.Material).name
        if (made.startsWith('Weathered cedar')) m.material = name.startsWith('caravel') ? ownMat : boatMat
        else if (made.startsWith('Hand-stitched')) m.material = linen
        m.castShadow = m.receiveShadow = true
      })
      // the canoe and the launch keep our own hull, so their files hold only the rig
      // The run's masts are a fifth of the beam across: slimmed to a spar a small boat could carry
      if (name === 'canoe' || name === 'launch') { rig.getObjectByName('Mast')!.scale.set(.6, 1, .6); rig.add(...meshes[name].clone().children) }
    }
  }

  reduced = compact
  const inherited = new T.MeshStandardMaterial({
    map: legacyTexture,
    normalMap: textures['detail-normal'],
    normalScale: new T.Vector2(0.35, 0.35),
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.06,
    side: T.DoubleSide,
    envMapIntensity: 0.85,
  })
  legacy.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.material = inherited
      o.castShadow = o.receiveShadow = true
    }
  })
  craft.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = o.receiveShadow = true
      if (o.material instanceof T.MeshStandardMaterial) {
        o.material.envMapIntensity = 1.05
      }
    }
  })
  house.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = o.receiveShadow = true
      if (o.material instanceof T.MeshStandardMaterial) {
        o.material.envMapIntensity = 0.82
        if (compact) {
          o.material = new T.MeshStandardMaterial({
            map: o.material.map,
            color: o.material.color,
            roughness: 0.88,
            side: o.material.side,
          })
        }
      }
    }
  })
  // The site props come flat-coloured and without UVs: the game's own bark, rock and woven textures give them a surface
  const dressed = new Set<T.Material>()
  frontier?.traverse((o) => {
    const mat = o instanceof T.Mesh ? (o.material as T.MeshStandardMaterial) : undefined, d = mat && DRESS[mat.name]
    if (!mat || !d || dressed.has(mat)) return
    dressed.add(mat)
    grain(mat, textures[d[0]], d[1], d[2])
    if (d[3]) mat.color.setHex(d[3])
  })
  // Mark all cached geometries, materials, and textures as shared so Engine.dispose() never corrupts them.
  for (const m of Object.values(meshes)) markShared(m)
  for (const tx of Object.values(textures)) markShared(tx)
  markShared(courtBrazier)
  markShared(courtStele)
  markShared(craft)
  markShared(arms)
  if (kit) markShared(kit)
  if (frontier) markShared(frontier)
  if (village) markShared(village)
  markShared(legacy)
  markShared(house)
  markShared(legacyTexture)
  // the temple light field: patched once, before the first compile; invisible above ground
  for (const root of [...Object.values(meshes), ...Object.values(refit), craft, arms, kit, frontier, village, legacy, house, courtBrazier, courtStele])
    root?.traverse((o) => {
      if (o instanceof T.Mesh) for (const m of [o.material].flat()) if (m instanceof T.MeshStandardMaterial) fieldLit(m)
    })
  return (assets = { models: meshes, refit, textures, court: { brazier: courtBrazier, stele: courtStele }, scans, craft, arms, kit, frontier, village, legacy, house, compact })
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
    g.addColorStop(0.22, sharp ? '#ffffff68' : '#ffffffe5')
    g.addColorStop(0.58, sharp ? '#ffffff1a' : '#ffffff55')
    g.addColorStop(1, '#ffffff00')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  })
}
export function smokeTexture() {
  return canvasTexture(128, (ctx, size) => {
    ctx.clearRect(0, 0, size, size)
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2
      const r = 14 + (i % 3) * 8
      const cx = 64 + Math.cos(a) * r * 0.65
      const cy = 64 + Math.sin(a) * r * 0.65
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 38)
      g.addColorStop(0, 'rgba(255,255,255,0.28)')
      g.addColorStop(0.55, 'rgba(255,255,255,0.09)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, size, size)
    }
  })
}

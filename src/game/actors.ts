import { banners } from './props-village'
import * as T from 'three'
import { Actor, type Floor } from './actor'
import { deckAt, part, STEP, type Part } from './solids'
import { Drape, clothClock } from './drape'
import { poseDue, poseHold } from './pose-rate'
import { type Assets, glowTexture, wetTimber } from './assets'
import type { Simulation, Collected } from './simulation'
import { angle, clamp, delta, dist, ground, mix, nearSite, place, rand, step, type Point } from './world'
import { has, maxStamina, target } from './journey'
import { vessels } from './catalog'
import { moving, wetStep, type Wet } from './look'
import { campaign } from './missions'
import { attachGear } from './gear-visual'
import type { ItemInstance, Slot } from './items'

import { berth, type POI } from './places'
import { rival } from './fleet'
import { DROP_TIME, gunKick } from './marine'
import { bodyHold, bodySink, fallOf, type Body, type Hazard, type Mob } from './combat'
import { dressFolk, lookOf, type Look, hung } from './folk-looks'
import { dressActivity } from './village-props'
import { createVillagers } from './villagers'
import { lighten } from './scan-kit'
import type { Gait } from './moves'
import { telegraphs, type Telegraphs } from './depths/fx-telegraph'
import type { Shape } from './delve/hazards'
import { SPECIES, dash01, ringRadius, type KitPiece, type Species } from './bestiary'
import type { Rank } from './packs'
import { CreatureActor, requestCreature, type CreaturePose, dressBoa, foeSkin, regalia, shadeParts, shieldParts, type FoeSkin, type Regalia } from './creatures'
import { CUES, isCritter, flash } from './creature-anim'
import { RIGS } from './creature-rig'
import { perchedMacaw, posePerched } from './flock'
import { CritterActor } from './critters'
import { bindFigure } from './rig'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { sound } from './sound'
import { fauna } from './ecology'
import { makeAnimal, thinkAnimal, type Animal } from './wildlife'
import type { Zone } from './zones'

function gear(a: Assets, id: number) {
  const g = new T.Group(),
    metal = new T.MeshStandardMaterial({ color: 0xffda85, metalness: 0.45, roughness: 0.36 }),
    wood = new T.MeshStandardMaterial({ color: 0x864429, roughness: 0.78 })
  const add = (m: T.Material, z: number, r: number, length: number) => {
    const obj = new T.Mesh(new T.CylinderGeometry(r * 0.8, r, length, 8), m)
    obj.position.set(0.026, -0.26, z)
    obj.rotation.x = Math.PI / 2
    g.add(obj)
    return obj
  }
  if (id === 1 || id === 3) {
    const o = a.craft.getObjectByName(id === 1 ? 'CarvedClub' : 'IslandBow')!.clone()
    // both were modelled standing up; in the fist a club points where the knuckles do and a bow crosses the arm
    o.rotation.x = -Math.PI / 2
    o.position.set(id === 1 ? 0 : -0.02, -0.275, id === 1 ? -0.265 : 0)
    g.add(o)
  } else if (id === 0) {
    add(wood, 0.05, 0.026, 1.84)
    for (let l = 0; l < 5; l++) add(metal, -0.661 - l * 0.037, 0.039, 0.024)
    const c = a.models.sovereign.getObjectByName('SunRelief')!.clone()
    c.scale.setScalar(0.198)
    c.rotation.y = Math.PI / 2
    c.position.set(0, -0.26, -0.991)
    g.add(c)
    const stone = new T.Mesh(new T.OctahedronGeometry(0.072, 2), new T.MeshBasicMaterial({ color: 0x6effef }))
    stone.position.copy(c.position)
    g.add(stone)
  } else {
    const n = id === 4 ? 0.25 : id === 6 ? 0.69 : id === 2 ? 1.62 : 1.09
    add(wood, 0, 0.023, n)
    const top = add(metal, -n / 2, 0.05, 0.23)
    top.scale.x = 0.51
  }
  return g
}
// Foe weapons (foe-arms.glb: FoeBlade, FoeSpear, FoeAxe, origin at the grip, -Z to the tip) sit on HandR. In the fighting stance they hang
// at one grip for all three; relaxed, each has its own carry (blended by the actor's fight blend)
const FOE_ARMS = ['FoeBlade', 'FoeSpear', 'FoeAxe'] as const
const GRIP = new T.Vector3(0.01, -0.36, -0.07)
const at = new T.Vector3(), along = new T.Vector3(), aim0 = new T.Vector3(), size = new T.Vector3(), tq = new T.Quaternion(), pq = new T.Quaternion(), dq = new T.Quaternion(), hipAt = new T.Vector3(), headAt = new T.Vector3()
// Tilts a fallen body's weapon (-Z to the tip) just enough that neither end is under the floor; `drop` follows a sinking corpse.
// 0.11 m clear: the sparring court's paving is drawn 0.1 m above the floor the game stands on.
// A dead one (`dead` 0..1) also slides out to lie along the body, where the corpse does not hide it
function layWeapon(w: T.Object3D, floor: (x: number, z: number) => number, drop: number, body: T.Object3D, dead: number) {
  const [tip, butt] = (w.userData.ends ??= (() => {
    const box = new T.Box3(), part = new T.Box3(), inv = new T.Matrix4(), rel = new T.Matrix4()
    w.updateWorldMatrix(true, true)
    inv.copy(w.matrixWorld).invert()
    w.traverse((o) => {
      const g = (o as T.Mesh).geometry
      if (!g) return
      g.computeBoundingBox()
      box.union(part.copy(g.boundingBox!).applyMatrix4(rel.multiplyMatrices(inv, o.matrixWorld)))
    })
    return [Math.max(0.05, -box.min.z), Math.max(0.05, box.max.z)]
  })()) as [number, number]
  w.updateWorldMatrix(true, false)
  w.matrixWorld.decompose(at, tq, size)
  aim0.set(0, 0, -1).applyQuaternion(tq)
  along.copy(aim0)
  const hips = dead > 0 && body.getObjectByName('Hips'), skull = dead > 0 && body.getObjectByName('Skull')
  if (hips && skull) {
    hips.getWorldPosition(hipAt); skull.getWorldPosition(headAt)
    const ax = headAt.x - hipAt.x, az = headAt.z - hipAt.z, l = Math.hypot(ax, az)
    if (l > 0.15) { // still upright: leave it in the hand
      const px = -az / l, pz = ax / l, gap = (at.x - hipAt.x) * px + (at.z - hipAt.z) * pz, side = gap < 0 ? -1 : 1, push = Math.max(0, 0.48 * dead - gap * side) * side
      at.x += px * push; at.z += pz * push
      const to = along.x * ax + along.z * az < 0 ? -1 / l : 1 / l
      along.set(along.x + (ax * to - along.x) * dead, along.y * (1 - dead), along.z + (az * to - along.z) * dead).normalize()
    }
  }
  const low = floor(at.x, at.z) + 0.11 - drop
  at.y = Math.max(at.y, low)
  const far = tip * size.z, back = butt * size.z
  const y = Math.max((floor(at.x + along.x * far, at.z + along.z * far) + 0.11 - drop - at.y) / far, Math.min(along.y, (at.y - (floor(at.x - along.x * back, at.z - along.z * back) + 0.11 - drop)) / back))
  const flat = Math.hypot(along.x, along.z), k = flat > 1e-3 ? Math.sqrt(Math.max(0, 1 - Math.min(1, y * y))) / flat : 0
  along.set(along.x * k, Math.max(-1, Math.min(1, y)), along.z * k).normalize()
  dq.setFromUnitVectors(aim0, along).multiply(tq)
  w.parent!.getWorldQuaternion(pq)
  w.quaternion.copy(pq.invert().multiply(dq))
  w.position.copy(w.parent!.worldToLocal(at))
}
// Where each weapon is gripped when nobody is fighting, and how the wrist lets it hang (sword down, spear upright, axe on the shoulder)
const CARRY = [new T.Vector3(0.01, -0.36, -0.07), new T.Vector3(-0.005, -0.4, -0.05), new T.Vector3(0.01, -0.36, -0.07)]
const HANG = [-0.75, 1.42, -0.95]
const PALM = new T.Vector3(0, -0.085, -0.035) // the hero's own weapons were modelled at the wrist; the fist is a little further on
// -1 carries nothing (the Cage Shade)
export const armOf = (name: string, index: number, boss: boolean, shade: boolean) =>
  shade ? -1 : name === 'Ironclad' ? 2 : name === 'Marksman' ? 1 : boss || name === 'Officer' ? 0 : index % 2
// 0.18 kit.aim weapons (Crossbow, Arquebus): stock to the shoulder, the tiller level along the facing at the thrust wind-up (the grip
// stays in the hand), blended from CARRY over the wind-up. Solved on the pose-check rig: the hand's wind-up rotation, inverted
const AIM = { p: new T.Vector3(0.01, -0.36, -0.07), q: new T.Quaternion().setFromEuler(new T.Euler(2.875, 1.022, 0.12)) }
// Troop kit mounts (T1's sheet mounts, assets/creature-source/troop-kit.meta.json): bone, position, Euler. Render only
const KIT_MOUNT: Record<KitPiece, [string, [number, number, number], [number, number, number]]> = {
  Crossbow: ['HandR', [0.01, -0.36, -0.07], [-0.557, -0.051, 0.397]],
  Arquebus: ['HandR', [0.01, -0.36, -0.07], [-0.557, -0.051, 0.397]],
  Montante: ['HandR', [0.01, -0.36, -0.07], [2.0, 0.08, 0]],
  Rodela: ['HandL', [-0.051, -0.19, -0.155], [-0.66, 0.55, 0.26]],
  Drum: ['Torso', [-0.42, 0.04, -0.04], [-1.5708, 0, 0]],
  Quiver: ['Torso', [0.23, 0.03, 0.06], [-1.75, -0.15, 0]],
  Flask: ['Torso', [-0.2, 0, -0.11], [-1.62, 0.1, 0]],
  Leash: ['Torso', [0.25, 0, -0.07], [-1.5708, -0.12, 0]],
  Pavise: ['Torso', [0, 0.5, 0.27], [-1.62, 0, 0]],
}
const KIT_Q = Object.fromEntries(Object.entries(KIT_MOUNT).map(([k, [, , e]]) => [k, new T.Quaternion().setFromEuler(new T.Euler(...e))])) as Record<KitPiece, T.Quaternion>
const KIT_P = Object.fromEntries(Object.entries(KIT_MOUNT).map(([k, [, p]]) => [k, new T.Vector3(...p)])) as Record<KitPiece, T.Vector3>
// Two-handed kit hides the procedural shield; the actor brings the left hand over (`both`, `drum`)
const TWO_HANDED: readonly KitPiece[] = ['Crossbow', 'Arquebus', 'Montante', 'Drum']
const BACK = new T.Matrix4(),
  SLOT = new T.Vector3(),
  SLOTQ = new T.Quaternion(),
  SLOTS = new T.Vector3()

const RIM = new T.Color(),
  TINT = new T.Color()
/** Up a step as she goes up it, from last frame's height `was` over the bare ground `under`. Only the height above the bare ground is eased,
 *  so a slope is followed at any speed. A top that itself did not move (a level deck over a slope) is no step */
export function stepped(top: number, bed: number, was: number, under: number, dt: number) {
  const over = was - under, rise = top - bed - over
  return Math.abs(rise) > 0.15 && Math.abs(top - was) > 0.15 && Math.abs(rise) <= STEP + 0.02 ? bed + over + clamp(rise, -5 * dt, 5 * dt) : top
}

// Outside the cast: the loaded ship materials outlive a game, and patching one twice breaks its shader
const rigThin = { value: 0 }, thinned = new WeakSet<T.Material>()
export function createCast(scene: T.Scene, a: Assets, fast: boolean) {
  const kit = (key: string) => a.models.sovereign.getObjectByName(key)!.clone(),
    shortcut = (s: string) => a.craft.getObjectByName(s)!.clone(),
    blob = glowTexture()
  const hero = new Actor(a.models.amana, scene, blob, 1),
    mantle = kit('Shawl'),
    hair = kit('Hairfall')
  hero.figure.getObjectByName('Torso')!.add(mantle)
  hero.figure.getObjectByName('Head')!.add(hair)
  mantle.scale.set(0.856, 0.86, 0.96)
  mantle.position.y = 0.061
  hair.scale.set(0.97, 1, 1.04)
  hero.root.scale.setScalar(0.97)
  hair.traverse((o) => {
    if (o instanceof T.Mesh) o.material.roughness = 0.73
  })
  const shawl = new Drape(mantle, 0.42, 0.6, 0.8),
    locks = new Drape(hair, 0.05, 0.7)
  hero.figure.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = !fast
      o.receiveShadow = true
    }
  })
  // Where something stands between the camera and her, a faint cool outline of her shows through (underground only): the edges of
  // her shape, hardly any fill, so it never reads as a missing texture. Drawn after the world and the foes but before her own meshes
  // (render order 2), so her hair, mantle and weapon never set it off; only what is 10% nearer than she is counts, not a post or
  // the floor she touches (custom blending keeps it in the opaque pass, before her, and still lets what covers her read through it)
  const veil = new T.MeshBasicMaterial({ color: 0x8fe0f0, depthFunc: T.GreaterDepth, depthWrite: false, fog: false, opacity: 0.5, blending: T.CustomBlending, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor })
  veil.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying float vEdge;\n' +
      shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvEdge = 1.0 - abs(dot(normalize(transformedNormal), normalize(mvPosition.xyz)));\n\tgl_Position = projectionMatrix * vec4(mvPosition.xyz * 0.9, 1.0);')
    shader.fragmentShader = 'varying float vEdge;\n' + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.a *= 0.06 + 0.94 * smoothstep(0.5, 0.92, vEdge);')
  }
  const veils: T.SkinnedMesh[] = [],
    skins: T.SkinnedMesh[] = []
  hero.figure.traverse((o) => o instanceof T.SkinnedMesh && skins.push(o))
  for (const o of skins) {
    const v = new T.SkinnedMesh(o.geometry, veil)
    v.bind(o.skeleton, o.bindMatrix)
    v.position.copy(o.position)
    v.quaternion.copy(o.quaternion)
    v.scale.copy(o.scale)
    v.renderOrder = 1
    v.frustumCulled = false
    v.userData.of = o
    o.parent!.add(v)
    veils.push(v)
  }
  // In a warden's fight a warm edge lights her outline, or she is lost against its body and its rings
  const herRim = { value: 0 }
  const wet: Wet = { level: 0, line: 0 }, wetAt = { value: new T.Vector2() } // how much, and the world height it reaches
  for (const m of new Set(skins.map((o) => o.material as T.Material))) {
    const prior = m.onBeforeCompile,
      key = m.customProgramCacheKey()
    m.onBeforeCompile = (s, gl) => {
      prior.call(m, s, gl)
      s.uniforms.uHerRim = herRim
      s.uniforms.uWet = wetAt
      s.vertexShader = 'varying float vHerY;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvHerY = (modelMatrix * vec4(transformed, 1.0)).y;')
      s.fragmentShader = 'uniform vec2 uWet;\nvarying float vHerY;\n' + s.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n\tfloat soak = uWet.x * (1.0 - smoothstep(uWet.y - 0.1, uWet.y + 0.06, vHerY));\n\tdiffuseColor.rgb *= mix(vec3(1.0), vec3(0.44, 0.50, 0.58), soak);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = mix(roughnessFactor, 0.34, soak * 0.9);')
      s.fragmentShader = 'uniform float uHerRim;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += vec3(1.0, 0.72, 0.36) * uHerRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.2);\n#include <opaque_fragment>')
    }
    m.customProgramCacheKey = () => key + '|herRim|wet'
    m.needsUpdate = true
  }
  const elderHair = kit('Hairfall')
  elderHair.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.material = new T.MeshStandardMaterial({ color: 0x988672, roughness: 0.9 })
    }
  })
  elderHair.scale.set(0.84, 0.76, 0.71)
  const matron = new Actor(a.models.amana, scene, blob, 0.96)
  matron.tint(0xffe1b3, 0)
  const wrap = kit('Shawl')
  wrap.scale.set(0.9, 0.92, 0.92)
  wrap.position.y = 0.037
  matron.figure.getObjectByName('Torso')!.add(wrap)
  matron.figure.getObjectByName('Head')!.add(elderHair)
  matron.figure.getObjectByName('Braid')!.scale.setScalar(0.0001)
  const loadout = Array.from({ length: 7 }, (_, i) => {
    const o = gear(a, i)
    o.name = 'Weapon' + i // gear-visual.ts mounts a forged weapon model inside it, so it draws and stows with the loadout
    hero.figure.getObjectByName(i === 3 ? 'HandL' : 'HandR')!.add(o)
    return o
  })
  // The sheath: the weapon rides diagonally across the back (a new child of the torso; the hand grips stay as they are)
  const back = new T.Object3D()
  back.name = 'Back'
  back.position.set(0.2, 0.5, 0.1)
  back.rotation.set(-1.5, 0.6, 0)
  hero.figure.getObjectByName('Torso')!.add(back)
  // swimming and climbing it lies flat along the spine, head at the shoulders: the diagonal carry stood up like a mast, its crystal over the hips
  const ashore = { p: back.position.clone(), q: back.quaternion.clone() },
    afloat = { p: new T.Vector3(0.06, -0.2, -0.1), q: new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0.12, 0)) }
  let draw = 1 // 1 in the hand, 0 on the back; moves over 0.25 s
  let capeK = 1 // the cape scales out over 0.2 s in water
  let clock = 0 // runs while the sim is paused, for a speaker's gestures
  let me: Point = { x: 0, z: 0 }
  // one dark twin per gear material, shared by every corpse (same program, so no recompile)
  const DEAD = 0.2,
    twins = new Map<T.MeshStandardMaterial, T.MeshStandardMaterial>(),
    gloom = (lit: T.MeshStandardMaterial) => {
      let m = twins.get(lit)
      if (!m) {
        twins.set(lit, (m = lit.clone()))
        m.color.multiplyScalar(DEAD)
        m.emissive.multiplyScalar(DEAD)
        m.userData.gloom = true
        m.onBeforeCompile = lit.onBeforeCompile // clone() drops a dressing hook
        m.customProgramCacheKey = lit.customProgramCacheKey
      }
      return m
    }
  // A figure belongs to one person for as long as they are on screen, so its feet, momentum and ragdoll stay theirs
  const cast = new Map<string, { act: Actor; used: number }>(),
    bench: Record<'ally' | 'foe', Actor[]> = { ally: [], foe: [] },
    capes = new WeakMap<Actor, Drape>(),
    // One pool per hull design (the player's caravel and the far, simpler caravels apart), so a slot never changes design
    ships = new Map<string, T.Object3D[]>(),
    shipUse = new Map<string, number>(),
    models = new Map<string, T.Object3D[]>(),
    used = new Map<string, number>(),
    attachments = new WeakMap<
      Actor,
      { own: T.MeshStandardMaterial; ghost: T.MeshStandardMaterial; worn?: Regalia; rags?: ReturnType<ReturnType<typeof shadeParts>['dress']>; crest: T.Object3D; cape: T.Object3D; guard: T.Object3D; arms: T.Object3D[]; kit: Map<KitPiece, T.Object3D>; skin: T.SkinnedMesh; full: T.BufferGeometry; lag: number; posed: boolean; hold: number; seat: number; still?: boolean }
    >(),
    feel = new WeakMap<object, { x: number; z: number; sx: number; sz: number; until: number; fall: number; hp: number; loss: number; lossAt: number; force: number; lift: number }>(),
    drawAt: Point = { x: 0, z: 0 }
  let heroHp = 0, heroLoss = 0, heroLossAt = -9
  // What the figures stand on: `sim` is the game being drawn, `level` the height of the one being posed, `centre` where it stands
  let sim: Simulation | undefined, level = 0, centre: Point = drawAt
  const spot = { x: 0, z: 0 }
  // The shapes round the figure being posed, looked up once: a pose asks for the floor up to ninety times
  const under: Part[] = []
  const stand = (p: Point) => { under.length = 0; if (sim && !sim.below) for (const o of sim.near(p)) under.push(o) }
  // `sim.footing` over that list
  const carried = (x: number, z: number, y: number) => { spot.x = x; spot.z = z; return sim ? Math.max(sim.floor(spot), deckAt(under, x, z, y)) : ground(spot) }
  // What carries a foot here: the ground, or a top within a step of the body's own height, a step more the further out the foot reaches
  const floorAt: Floor = (x, z) => carried(x, z, level + Math.min(STEP, Math.hypot(x - centre.x, z - centre.z) * 0.8))
  // A limp body falls to the bare ground: rocks, steps and walls meet it as shapes, a temple's stone and furniture too
  const bedAt: Floor = (x, z) => { spot.x = x; spot.z = z; return sim ? sim.floor(spot) : ground(spot) }
  const limpParts = (p: Point) => (sim!.below ? sim!.temple.near(p) : sim!.near(p)).slice()
  // Two samples tilt the shadow to the slope; a step up or down beside them is an edge, not a slope
  const tiltUnder = (act: Actor, p: Point, y: number) => {
    const h = carried(p.x, p.z, y)
    if (Math.abs(h - y) >= 0.25) return act.slope(0, 0)
    const a = carried(p.x + 0.18, p.z, y) - h, b = carried(p.x, p.z + 0.18, y) - h
    act.slope(Math.abs(a) > 0.25 ? 0 : a / 0.18, Math.abs(b) > 0.25 ? 0 : b / 0.18)
  }
  let boats = 0,
    frame = 0
  // 0.26 LOD: only bosses and the nearest few soldiers wear the full build (82k triangles), the rest the 1.8k one on the same bones,
  // their pivots match
  const troops: (Dressed & { skin: T.SkinnedMesh; full: T.BufferGeometry })[] = []
  let lite: T.BufferGeometry | undefined,
    liteAsked = a.compact // phones already load the light build as the only one
  const askLite = () => {
    liteAsked = true
    new GLTFLoader().loadAsync('/models/expedition-lod.glb').then(
      (g) => {
        const { figure, material } = bindFigure(g.scene)
        lite = (figure.getObjectByName('GuardianSurface') as T.SkinnedMesh).geometry
        material.dispose()
      },
      () => (liteAsked = false),
    )
  }
  // 0.28: a foe's look beyond its texture. Underground a standing rim keeps it off a dark wall; a wind-up heats that edge
  let below = false,
    stamp = 0
  const foeLook = (u: FoeSkin, hot: number, floor: number, rim = 0xf0c690, strength = 1.25) => {
    const c = RIM.setHex(rim)
    u.uHot.value = hot
    u.uRim.value.set(c.r, c.g, c.b, below ? strength : 0)
    u.uKey.value = below && strength !== 0 ? 0.55 : 0 // strength 0 is a corpse
    u.uFloor.value = floor
    u.uTime.value = shades.time.value = stamp
  }
  // One regalia per temple, built the first time its warden is drawn; it moves to whichever pooled actor is that warden
  const wardens: (Regalia | undefined)[] = []
  const guardian = (site: number) =>
    (wardens[site] ??= regalia(site, (name) => a.models.sovereign.getObjectByName(name) ?? a.craft.getObjectByName(name), blob, fast))
  const shades = shadeParts(blob),
    shield = shieldParts()
  const hides = new WeakMap<object, { mesh: T.MeshStandardMaterial }>()
  // Who the camera sees, for how often a person is posed (pose-rate.ts). Without a camera everybody is posed every frame
  const sight = new T.Frustum(), lens = new T.Matrix4(), around = new T.Sphere(new T.Vector3(), 2.2)
  let camera: T.PerspectiveCamera | undefined, zoom = 1, seats = 0
  const npc = (
    p: Point,
    y: number,
    yaw: number,
    move: number,
    strike: number,
    hostile: boolean,
    index: number,
    dt: number,
    t: number,
    options: {
      boss?: boolean
      elite?: boolean
      hurt?: number
      wind?: number
      death?: number
      fall?: number
      shade?: boolean
      small?: boolean
      rowing?: boolean
      rowPhase?: number
      /** A swimmer in the regatta */
      swim?: boolean
      stun?: number
      heavy?: boolean
      zone?: Zone
      guardZone?: Zone
      guarding?: boolean
      hitZone?: Zone
      blockFx?: number
      weapon?: number
      // Seconds of knockdown left, and the resident's fade (0..1)
      down?: number
      // How a fall throws it, how hard a wound shakes it (actor.ts PoseOptions)
      force?: number
      lift?: number
      flinch?: number
      fade?: number
      talking?: boolean
      // a foe's hop out of reach (combat.ts footwork)
      move?: import('./actor').Move
      // 0.18 troops: the species kit, how far a kit.aim weapon is raised (0..1), and the crest of a bestiary elite
      kit?: Species['kit']
      aim?: number
      crest?: boolean
      // Roaming packs: colour and size of a ranked foe, and the easy stance of an idle one
      tint?: number
      size?: number
      calm?: boolean
      // Whose body this is, frame after frame; what they are doing; where they look; and how far a corpse has sunk
      key?: string
      act?: string
      look?: number
      vy?: number
      sink?: number
      // 0.28: the temple whose warden this is
      warden?: number
      // An islander of their own (build, clothes, hair, paint), their walk, the bend of age and their own way of standing
      person?: Look
      gait?: Gait | number
      stoop?: number
      own?: number
      // one more thing a ragdoll may not lie in
      keep?: Part
    } = {},
  ) => {
    const kind = hostile ? 'foe' : 'ally',
      id = kind + (options.key ?? 'n' + index)
    let slot = cast.get(id)
    if (!slot) {
      const old = bench[kind].pop()
      if (old) {
        old.reset()
        cast.set(id, (slot = { act: old, used: frame }))
      }
    }
    if (!slot) {
      const act = new Actor(hostile ? a.models.expedition : a.models.villager, scene, blob)
      cast.set(id, (slot = { act, used: frame }))
      act.figure.traverse((o) => {
        if (o instanceof T.SkinnedMesh) o.castShadow = !fast
      })
      const cap = kit('Crest'),
        cape = kit('Mantle')
      act.figure.getObjectByName('Head')?.add(cap)
      act.figure.getObjectByName('Torso')?.add(cape)
      if (hostile) cap.position.set(0, 0.165, 0)
      const guard = new T.Group()
      if (hostile) {
        const cover = new T.Mesh(shield.disc, shield.face)
        const rim = new T.Mesh(shield.rim, shield.brass)
        const ornament = new T.Mesh(shield.boss, shield.brass)
        guard.add(cover, rim, ornament)
        guard.position.set(-0.051, -0.19, -0.155)
        guard.rotation.set(-0.66, 0.55, 0.26)
        act.figure.getObjectByName('HandL')?.add(guard)
      }
      const arms = hostile ? FOE_ARMS.map((n) => a.arms.getObjectByName(n)!.clone()) : []
      for (const w of arms) act.figure.getObjectByName('HandR')?.add(w)
      capes.set(act, new Drape(cape, 0.42, 0.62, 0.9))
      const skin = act.figure.getObjectByName('GuardianSurface') as T.SkinnedMesh
      // the shade's own material, so a pooled actor turns ghost and back without a recompile (cloned before the dressing hooks in)
      const own = skin.material as T.MeshStandardMaterial,
        ghost = own.clone()
      ghost.onBeforeCompile = own.onBeforeCompile
      ghost.customProgramCacheKey = own.customProgramCacheKey
      ghost.transparent = true
      ghost.forceSinglePass = true // the body is DoubleSide: two passes would draw its 80k triangles twice
      attachments.set(act, { own, ghost, crest: cap, cape, guard, arms, kit: new Map(), skin, full: skin.geometry, lag: 0, posed: false, hold: 0, seat: seats++ })
      if (hostile && !liteAsked) askLite()
    }
    slot.used = frame
    const act = slot.act,
      extra = attachments.get(act)!,
      fresh = !act.root.visible || !extra.posed,
      away = hostile || options.person ? dist(p, me) : 0
    // which build is settled once every soldier of the frame is in (below)
    if (hostile && lite) troops.push({ skin: extra.skin, full: extra.full, away, boss: !!options.boss, dead: !!options.death, on: extra.skin.geometry === extra.full })
    // Their own height: what the caller says, or the top they have stepped onto from where they were last frame (a deck, a stair, a rock)
    stand(p)
    if (sim && !options.rowing && !options.swim) {
      const was = !fresh && Math.hypot(act.root.position.x - p.x, act.root.position.z - p.z) < 1
      let top = carried(p.x, p.z, Math.max(y, was ? act.root.position.y : y))
      if (was) top = stepped(top, sim.floor(p), act.root.position.y, sim.floor(act.root.position), dt)
      y = Math.max(y, top)
    }
    act.root.visible = true
    act.root.position.set(p.x, y, p.z)
    act.root.rotation.y = -yaw
    act.root.scale.setScalar(
      // (an islander's height is part of their look)
      (options.boss ? 1.15 : options.person && !hostile ? 1 : options.small ? 0.77 : 0.95 + 0.1 * Math.abs(Math.sin(index))) * (options.fade ?? 1) * (options.size ?? 1),
    )
    // Is its pose due? A rider, a speaker and a body that has been struck or is off its feet never wait. Far foes keep their own rule
    // (every other frame past 27 m); for the rest it goes by what the camera sees. The body still moves every frame either way
    extra.lag += dt
    let due = fresh || !(hostile && away > 27 && (frame + index) & 1)
    if (!hostile) {
      const full = !camera || !!options.boss || !!options.rowing || !!options.swim || !!options.talking || !!options.down || !!options.stun || !!options.hurt || options.death !== undefined || !act.steady
      around.center.set(p.x, y + 0.9, p.z)
      const hold = full ? 0 : poseHold(sight.intersectsSphere(around), around.center.distanceTo(camera!.position) * zoom)
      due = fresh || poseDue(hold, extra.hold, extra.lag, dt, frame + extra.seat)
      extra.hold = hold
    }
    // Weapon: the chosen one only, hung at the grip when fighting and at its own carry when relaxed
    const worn = options.warden === undefined ? undefined : guardian(options.warden)
    const troop: { right?: KitPiece; left?: KitPiece; worn?: KitPiece[]; aim?: boolean } | undefined = a.kit ? (worn ? worn.kit : options.kit) : undefined,
      // a kit soldier without a kit weapon (Rodelero, Perrero, Atambor) carries the FoeBlade (SPEC 2), whatever armOf's index says
      pick = troop?.right ? -1 : worn ? (worn.weapon ?? 0) : options.kit ? 0 : (options.weapon ?? (hostile ? 0 : -1))
    extra.arms.forEach((w, i) => {
      w.visible = i === pick
      if (i !== pick) return
      w.position.lerpVectors(CARRY[i], GRIP, act.fight)
      // the long spear is choked up against a close hero, or it runs through them; eased out as the foe dies
      if (i === 1) w.position.z += clamp(2.5 - away, 0, 0.9) * act.fight * (1 - clamp((options.death ?? 0) * 2))
    })
    // The ground under it: two samples (and its own height) tilt a body standing on a slope; near ones only
    if (due && sim && !options.death && !options.rowing && !options.down && dist(p, me) < (fast ? 12 : 25)) tiltUnder(act, p, y)
    else if (due) act.slope(0, 0)
    // 0.18 kit: pieces cloned on first use per pooled actor and shown by this call's kit, as the pool is handed out by order every frame
    extra.kit.forEach((o) => (o.visible = false))
    let twoHands: KitPiece | undefined
    if (troop && a.kit)
      for (const name of [troop.right, troop.left, ...(troop.worn ?? [])]) {
        if (!name) continue
        let o: T.Object3D | undefined = extra.kit.get(name)
        if (!o) {
          const src: T.Object3D | undefined = a.kit.getObjectByName(name)
          if (!src) continue
          o = src.clone()
          act.figure.getObjectByName(KIT_MOUNT[name][0])?.add(o)
          extra.kit.set(name, o)
        }
        o.visible = true
        if (TWO_HANDED.includes(name)) twoHands = name
        if (name !== troop.right) o.position.copy(KIT_P[name]), o.quaternion.copy(KIT_Q[name])
        else if (troop.aim) o.position.lerpVectors(KIT_P[name], AIM.p, options.aim ?? 0), o.quaternion.slerpQuaternions(KIT_Q[name], AIM.q, options.aim ?? 0)
        else {
          // a blade (the Montante): carried on its mount, at the foe-arm grip in the fight, along the slash ribbon in a swing
          o.position.lerpVectors(KIT_P[name], GRIP, act.fight)
          o.quaternion.slerpQuaternions(KIT_Q[name], SLOTQ.identity(), act.fight)
        }
      }
    extra.crest.visible = !worn && !!options.boss || (!!options.elite && (index % 3 === 0 || !!options.crest))
    extra.cape.visible = worn ? worn.cape !== undefined : !options.shade && (!!options.elite || !!options.boss)
    extra.guard.visible = !!hostile && !worn && !options.shade && (!!options.boss || index % 2 === 0) && !twoHands && !troop?.left
    extra.guard.scale.setScalar(options.boss ? 1.24 : 1)
    extra.cape.scale.set(0.84, 0.93, 0.94)
    extra.cape.position.y = 0.04
    // a warden's colour only leans toward its temple's accent: the texture stays
    const color = worn
      ? TINT.setHex(0xffffff).lerp(RIM.setHex(worn.accent), 0.12).getHex()
      : options.shade
        ? 0x3c3c58
        : hostile
          ? options.boss
            ? 0xff936a
            : (options.tint ?? 0xffffff)
          : options.person
            ? 0xffffff
            : [0xffddba, 0xffcfbe, 0xd6ffef, 0xd8ddff, 0xffeed4, 0xeebaa0][Math.abs(index) % 6]
    act.tint(color, 0)
    // figures are pooled: whoever it played last is taken off again
    if (!hostile) dressFolk(act, options.person ?? null)
    // the dead go dim, so they never read as bright as the living
    if (hostile && options.death !== undefined) extra.own.color.multiplyScalar(1 - (1 - DEAD) * options.death)
    // Regalia: put on the actor that is the warden now, taken off one that no longer is
    if (extra.worn !== worn) {
      if (extra.worn && extra.worn.chest.parent === act.figure.getObjectByName('Torso'))
        for (const o of [extra.worn.chest, extra.worn.head, extra.worn.ground]) o.removeFromParent()
      extra.worn = worn
    }
    if (worn && worn.ground.parent !== act.root) {
      act.figure.getObjectByName('Torso')!.add(worn.chest)
      act.figure.getObjectByName('Head')!.add(worn.head)
      act.root.add(worn.ground)
    }
    worn?.tick(stamp, options.death)
    if (worn?.cape !== undefined || extra.cape.userData.dyed) {
      extra.cape.traverse((o) => {
        if (!(o instanceof T.Mesh)) return
        o.userData.cloth ??= o.material
        o.material = worn?.cape !== undefined ? (o.userData.dye ??= o.userData.cloth.clone()) : o.userData.cloth
        if (worn?.cape !== undefined) (o.material as T.MeshStandardMaterial).color.setHex(worn.cape)
      })
      extra.cape.userData.dyed = worn?.cape !== undefined
    }
    const ghosted = !!options.shade || !!worn?.ghost
    // A shade's eyes and smoke, put on the pooled actor the first time it plays one; gone as it falls
    if (options.shade) extra.rags ??= shades.dress(act.figure)
    if (extra.rags) extra.rags.eyes.visible = extra.rags.smoke.visible = !!options.shade && !((options.death ?? 0) > 0.3)
    extra.skin.material = ghosted ? extra.ghost : extra.own
    // far islanders wear a lighter cut of their own body (and a pooled figure gets the full one back)
    if (!hostile) {
      const own = options.person ? hung(extra.full) : extra.full
      extra.skin.geometry = options.person && away > (extra.skin.geometry === own ? FAR_BODY : FAR_BODY - 2) ? farCut(own) : own
    }
    if (worn) extra.cape.scale.set(1.15, 1.2, 1.1)
    // the time of the skipped frames is handed to the next pose
    if (!due) return act
    const elapsed = extra.lag
    extra.lag = 0
    extra.posed = true
    // each foe on its own clock and at its own speed, or four Officers raise their arms as one
    const own = hostile && !options.rowing ? (index * 0.618) % 1 : 0.5
    level = y; centre = p
    // only a body that may go limp this frame is handed the shapes round it
    const limp = !!options.death || (options.down ?? 0) > 0.6, parts = limp && sim ? limpParts(p) : undefined
    if (parts && options.keep) parts.push(options.keep)
    act.pose(elapsed, t + (hostile ? own * 7 : 0), move, strike, {
      floor: options.rowing ? undefined : floorAt,
      bed: options.rowing ? undefined : bedAt,
      parts,
      act: options.act,
      move: options.move,
      vy: options.vy,
      jump: options.vy ? 0.5 : 0,
      lookYaw: options.look,
      near: away < (fast ? 12 : 30),
      armed: hostile && (pick >= 0 || !!troop?.right),
      carry: pick >= 0 ? HANG[pick] : -0.1,
      sink: options.sink,
      aim: troop?.aim ? options.aim : 0,
      both: !!twoHands && twoHands !== 'Drum',
      drum: twoHands === 'Drum',
      own: options.own ?? (hostile && !options.boss ? own - 0.5 : 0),
      boat: options.rowing,
      swim: options.swim,
      rowing: Math.sin(options.rowPhase ?? t * 3.2 + 0.4) * clamp(move / 4),
      flash: options.hurt,
      dead: options.death,
      fall: options.fall,
      force: options.force,
      lift: options.lift,
      flinch: options.flinch,
      id: index,
      brace: (options.wind || 0) > 0 || !!options.guarding,
      attack: hostile && !options.calm,
      inBattle: hostile && !options.calm,
      stun: options.stun,
      heavy: options.heavy,
      zone: options.zone,
      guardZone: options.guardZone,
      guarding: options.guarding,
      hitZone: options.hitZone,
      blockFx: options.blockFx,
      down: options.down,
      talking: options.talking,
      gait: options.gait,
      stoop: options.stoop,
    })
    if (!hostile) dressActivity(act, options.act, t, a.village)
    const held = pick >= 0 ? extra.arms[pick] : troop?.right ? extra.kit.get(troop.right) : undefined
    if (held) {
      if (pick >= 0 && held.userData.lain) held.quaternion.identity() // kit mounts are reset above, foe arms are not
      held.userData.lain = !!((options.death ?? 0) > 0 || (options.down ?? 0) > 0)
      if (held.userData.lain) layWeapon(held, floorAt, Math.max(0, (options.sink ?? 0) - 0.03), act.root, options.death ?? 0)
    }
    if (hostile) {
      // actor.ts writes the hit flash, the parry glow and (as a flat glow, taken back here) the wind-up onto the plain material
      const e = extra.own.emissive,
        winding = (options.wind || 0) > 0 && !options.calm && !options.guarding && options.death === undefined,
        warn = (options.wind || 0) > 0 && !options.calm && !options.guarding ? (options.heavy ? 0.3 : 0.09) : 0 // the very amounts actor.ts adds: taking back more left red below nothing, and the body indigo
      e.r = Math.max(0, e.r - warn)
      e.g = Math.max(0, e.g - (warn && options.heavy ? 0.06 : warn * 0.6))
      const m = ghosted ? extra.ghost : extra.own,
        u = foeSkin(m)
      foeLook(u, winding ? (options.heavy ? 1.35 : 1) : 0, y, worn?.rim?.[0] ?? worn?.accent ?? (options.shade ? 0x8aa0d8 : undefined), options.death !== undefined ? 0 : (worn?.rim?.[1] ?? (worn ? 0.6 : options.shade ? 0.35 : undefined)))
      u.uGhost.value = worn?.ghost ?? (options.shade ? 1 : 0)
      u.uShade.value = !worn && options.shade ? 1 : 0
      u.uStone.value.set(0, 0, 0, 0)
      u.uEmber.value.set(0, 0, 0, 0)
      if (worn) {
        const c = RIM.setHex(worn.stone[0])
        u.uStone.value.set(c.r, c.g, c.b, worn.stone[1] * (worn.ghost ? 1 : 0.55)) // the skin, cloth and metal of the texture stay the body
        if (worn.ember) c.setHex(worn.accent), u.uEmber.value.set(c.r, c.g, c.b, worn.ember)
      }
      // the body's own finish is kept, to give back to the next foe this actor plays
      const finish = (m.userData.finish ??= [m.metalness, m.roughness]) as [number, number]
      m.metalness = worn?.metal ?? finish[0]
      m.roughness = worn?.rough ?? finish[1]
      if (ghosted) {
        m.color.copy(extra.own.color)
        m.emissive.copy(extra.own.emissive)
      }
      extra.skin.castShadow = !fast && !options.shade && options.death === undefined && !(options.person && away > 30) // the flat dead cast none
    }
    // a corpse lies flat and dark: weapons, shield, cape and helmet go dim with the body and cast nothing (a draw call each),
    // restored when the pooled actor lives again
    const still = !!hostile && options.death !== undefined
    if (still || extra.still)
      for (const piece of [...extra.arms, ...extra.kit.values(), extra.crest, extra.cape, extra.guard])
        piece.traverse((o) => {
          if (!(o instanceof T.Mesh)) return
          o.castShadow = (o.userData.cast ??= o.castShadow) && !still
          const m = o.material as T.MeshStandardMaterial
          if (still) o.material = gloom((o.userData.lit = m.userData.gloom ? o.userData.lit : m))
          else if (m.userData.gloom) o.material = o.userData.lit
        })
    extra.still = still
    // Capes and crests swing with the body's inertia, as the hero's shawl does
    if (extra.cape.visible) capes.get(act)?.step(elapsed, act.velocity) // a cape nobody wears needs no cloth
    extra.crest.rotation.set(act.inertiaPitch * 0.3, 0, act.inertiaRoll * 0.3)
    return act
  }
  const reuse = (tag: string, make: () => T.Object3D, pos: Point, y: number = 0, yaw = 0, scale = 1) => {
    const pool = models.get(tag) || [],
      idx = used.get(tag) || 0
    if (!pool[idx]) {
      pool[idx] = make()
      scene.add(pool[idx])
      models.set(tag, pool)
    }
    used.set(tag, idx + 1)
    const o = pool[idx]
    o.position.set(pos.x, y, pos.z)
    o.visible = true
    o.scale.setScalar(scale)
    o.rotation.set(0, -yaw, 0)
    return o
  }
  // Turns a flat mark to lie along the slope under it, or half of a warning sinks into a hillside
  const up = new T.Vector3(), out = new T.Vector3(0, 0, 1)
  function lay(o: T.Object3D, s: Simulation, p: Point, r: number) {
    const h = (x: number, z: number) => Math.max(s.floor({ x: p.x + x, z: p.z + z }), -0.72)
    up.set(h(-r, 0) - h(r, 0), 2 * r, h(0, -r) - h(0, r)).normalize()
    o.quaternion.setFromUnitVectors(out, up)
  }
  // A ring on the ground, one pool a tag
  function ring(tag: string, color: number, s: Simulation, p: Point, y: number, r: number) {
    lay(reuse(tag, () => new T.Mesh(new T.RingGeometry(0.93, 1, 44), new T.MeshBasicMaterial({ color, side: T.DoubleSide, transparent: true, opacity: 0.75, depthWrite: false })), p, y, 0, r), s, p, r)
  }
  function light(p: Point, y: number, size: number, col: number, fade = 0.8) {
    const l = reuse(
      'glow' + col,
      () =>
        new T.Sprite(
          new T.SpriteMaterial({
            map: blob,
            color: col,
            depthWrite: false,
            opacity: fade,
            transparent: true,
            blending: T.AdditiveBlending,
          }),
        ),
      p,
      y,
      0,
      size,
    )
    return l
  }
  // 0.18 creatures (SPEC 5): one CreatureActor per live mob or body, bound by identity so its mixer keeps its phase, pooled per model
  // file (at most 4 live plus the body cap); a dying mob hands its actor to its body so the death clip crossfades from the last pose
  const beasts = new Map<Mob | Body, CreatureActor | CritterActor>(),
    spare = new Map<string, (CreatureActor | CritterActor)[]>(),
    made = new Map<string, number>(),
    beastSeen = new Set<Mob | Body>(),
    voice = new WeakMap<object, { wind: number; dash: number; action: number }>()
  let beastIdle = 0,
    drumNear = Infinity
  const beast = (owner: Mob | Body, sp: Species | undefined, p: Point, y: number, yaw: number, dt: number, pose: CreaturePose, cap: number) => {
    // a critter is built in code, so it has nothing to wait for
    const name = owner.name,
      model = isCritter(name) ? undefined : requestCreature(sp!.model!, a.compact)
    if (typeof model === 'string') return false // not loaded: not drawn, and never drawn as a soldier
    const file = model ? model.meta.file : name
    let c = beasts.get(owner)
    if (!c && !('hp' in owner))
      for (const [o, x] of beasts)
        if ('hp' in o && o.hp <= 0 && o.name === owner.name && o.index === owner.index && !beastSeen.has(o)) {
          beasts.delete(o)
          c = x
          break
        }
    if (!c) {
      c = spare.get(file)?.pop()
      if (c) c.reset()
      else if ((made.get(file) ?? 0) >= 4 + cap) return false
      else {
        c = isCritter(name) ? new CritterActor(name) : new CreatureActor(model!)
        scene.add(c.root)
        made.set(file, (made.get(file) ?? 0) + 1)
      }
    }
    beasts.set(owner, c)
    beastSeen.add(owner)
    c.root.visible = true
    c.root.position.set(p.x, y, p.z)
    c.root.rotation.y = -yaw
    // a critter's colours are its own, not a dark texture: lifting them turned a ranked crab porcelain white
    const hog = sp?.model === 'hog' // its near-black coat drew as a cut-out: warmed to a dark brown
    c.look((sp?.scale ?? 1) * (owner.size ?? 1), sp?.tint ?? 1, owner.tint ?? (hog ? 0xffbe8c : undefined), hog ? (owner.tint === undefined ? (sp.tint ?? 1) * 1.6 : 4.2) : isCritter(name) ? 1 : 1.5)
    c.pose(dt, pose, !fast && pose.dist < 25 && pose.dead01 < 0)
    let hide = hides.get(c)
    if (!hide) {
      let found: T.MeshStandardMaterial | undefined
      c.root.traverse((o) => {
        if (o instanceof T.SkinnedMesh && o.name !== 'bell') found = o.material as T.MeshStandardMaterial
      })
      if (found) hides.set(c, (hide = { mesh: found }))
      if (name === 'Boa') c.root.traverse((o) => o instanceof T.SkinnedMesh && dressBoa(o.geometry))
    }
    if (hide) {
      const dead = pose.dead01 >= 0
      hide.mesh.emissive.setRGB(...flash(pose.hurt * 0.3, -1, pose.heavy, dead))
      const gone = dead ? clamp(pose.deadAge / 1.2) : 0
      hide.mesh.color.multiplyScalar((name === 'Giant crab' ? 0.7 : 1) * (1 - 0.4 * gone)) // its pale reef shell outshone the hero
      if (name === 'Boa') c.root.scale.y *= 1 - 0.55 * gone // lies flat, not a ring of rubber
      foeLook(foeSkin(hide.mesh), pose.wind01 >= 0 && !dead ? (pose.heavy ? 1.35 : 1) : 0, y, undefined, dead ? 0 : name === 'Boa' ? 0.08 : isCritter(name) ? 0.45 : undefined) // (a flat boa is all grazing edge: a rim washes it cream)
      // a blow is a brief pale edge, not a red-brown fill over the whole coat
      if (!dead && pose.hurt > 0.05) foeSkin(hide.mesh).uRim.value.set(1, 0.82, 0.62, pose.hurt * pose.hurt * 0.9)
    }
    return true
  }
  // Ground slope along the heading and across it, near ones only (the npc() rule)
  // reach: half the body's length, so an animal lies along the ground under all its feet, not the pebble under its middle
  const lean = (p: Point, y: number, yaw: number, reach = 0.18): [number, number] => {
    if (dist(p, me) >= (fast ? 12 : 25)) return [0, 0]
    const hc = ground(p)
    if (Math.abs(hc - y) > 0.25) return [0, 0]
    // a drop of more than its own reach is an edge, not a slope
    const slope = (x: number, z: number) => {
      const a = ground({ x: p.x + x, z: p.z + z }) - hc,
        b = reach > 0.2 ? hc - ground({ x: p.x - x, z: p.z - z }) : a
      return (Math.abs(a) > reach * 1.2 ? 0 : (a + (Math.abs(b) > reach * 1.2 ? 0 : b)) / 2) / reach
    }
    const sx = slope(reach, 0),
      sz = slope(0, reach)
    return [Math.atan(sx * Math.sin(yaw) - sz * Math.cos(yaw)), Math.atan(sx * Math.cos(yaw) + sz * Math.sin(yaw))]
  }
  const cloth = new WeakMap<T.Object3D, { time: T.IUniform<number>; load: T.IUniform<number>; sheet: T.IUniform<number>; own: T.IUniform<number>; tear: T.IUniform<number>; furl: T.IUniform<number>; down?: T.IUniform<number> }>()
  const ropeGeo = new T.BufferGeometry()
  const ropePositions = new T.Float32BufferAttribute(new Float32Array(72), 3)
  ropePositions.setUsage(T.DynamicDrawUsage)
  ropeGeo.setAttribute('position', ropePositions)
  const rope = new T.Line(ropeGeo, new T.LineBasicMaterial({ color: 0xe2d6b7, transparent: true, opacity: .72 }))
  rope.visible = false; rope.frustumCulled = false
  const bobber = new T.Mesh(new T.SphereGeometry(.17, 12, 8), new T.MeshStandardMaterial({ color: 0xf57b3c, roughness: .5 }))
  bobber.visible = false
  // the catch: the school's fish shape (ecology.ts) at 1.5x, arcing from the water to the deck
  const catchFish = new T.Group(), fishSkin = new T.MeshStandardMaterial({ color: 0xd8b963, roughness: .32, metalness: .18 })
  const catchBody = new T.Mesh(new T.SphereGeometry(1, 12, 7), fishSkin); catchBody.scale.set(.12, .165, .39); catchFish.add(catchBody)
  const catchTail = new T.Mesh(new T.ConeGeometry(.1, .28, 4).rotateX(-Math.PI / 2), fishSkin); catchTail.position.z = .33; catchFish.add(catchTail)
  catchFish.visible = false
  scene.add(rope, bobber, catchFish)
  // Your own hull as a fraction of its full strength (the saved j.hull), for the torn sail and the list
  const hullOf = (s: Simulation, type: number) => clamp(s.j.hull / (vessels[type].hull + 100 * s.j.ship.tiers[0]))
  // The refit rig. Linen is bent to its yards (uv v = 0 is the head) and fills by the same wind numbers as the old canvas; a battered hull tears it;
  // with nobody aboard it is gathered under the yards (_furl, baked per vertex, is the point on the yard above it). The guns are kept so each can kick.
  const gunsOf = new WeakMap<T.Object3D, { node: T.Object3D; x: number; i: number }[]>()
  // your own canvas thins while a gun side is laid, so the target shows through it
  const sailsOf = new WeakMap<T.Object3D, T.Material[]>()
  // shrouds and yards go to a screen-door ghost with the sails; the hull, the rails, the guns and the masts stay
  const spars = new WeakMap<T.Object3D, T.Object3D[]>()
  const thinRig = (mat: T.Material) => {
    if (thinned.has(mat)) return
    thinned.add(mat)
    const was = mat.onBeforeCompile.bind(mat), key = mat.customProgramCacheKey()
    mat.onBeforeCompile = (shader, renderer) => {
      was(shader, renderer)
      shader.uniforms.rigThin = rigThin
      shader.vertexShader = 'varying vec3 rigAt;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nrigAt=position;')
      shader.fragmentShader = 'uniform float rigThin; varying vec3 rigAt;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(rigThin>0.&&rigAt.y>4.7&&abs(rigAt.x)>.55&&rigAt.z<7.5&&fract(dot(floor(gl_FragCoord.xy),vec2(.5,.25)))<rigThin*.75) discard;')
    }
    mat.customProgramCacheKey = () => key + 'thin'
    mat.needsUpdate = true
  }
  const dress = (obj: T.Object3D) => {
    const rig = { time: { value: 0 }, load: { value: .48 }, sheet: { value: 0 }, own: { value: 0 }, tear: { value: 0 }, furl: { value: 0 } },
      guns: { node: T.Object3D; x: number; i: number }[] = []
    cloth.set(obj, rig); gunsOf.set(obj, guns)
    obj.traverse((node) => {
      const gun = /^Cannon_(Port|Starboard)_(\d)/.exec(node.name)
      if (gun) guns.push({ node, x: node.position.x, i: (gun[1] === 'Port' ? 0 : 6) + +gun[2] })
      if (!(node instanceof T.Mesh) || !node.name.startsWith('Sail_')) return
      const square = node.userData.sailAxis !== 'x', mat = (node.material as T.Material).clone() // square sails fill fore and aft, a lateen to either side
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.sailTime = rig.time; shader.uniforms.sailLoad = rig.load; shader.uniforms.sailSheet = rig.sheet; shader.uniforms.sailTear = rig.tear; shader.uniforms.sailFurl = rig.furl
        shader.vertexShader = 'uniform float sailTime; uniform float sailLoad; uniform float sailSheet; uniform float sailFurl; attribute vec3 _furl;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          float hang=smoothstep(0.,.17,uv.y);
          float belly=sin(uv.x*3.1415926)*sin(uv.y*3.1415926);
          float gust=sin(sailTime*1.65+position.y*.54+position.x*.37);
          float flutter=sin(sailTime*7.1-position.y*2.7+position.x*4.1);
          float loose=gust*.085+flutter*.035*(1.-sailLoad*.6);
          ${square
            ? 'transformed.z+=hang*(sailSheet*position.x*.12-belly*(sailLoad-.4)*.55+loose);'
            : 'float side=clamp(sailSheet*4.,-1.,1.); transformed.x=position.x*side+hang*(side*belly*(sailLoad-.4)*.4+loose);'}
          transformed=mix(transformed,_furl+(position-_furl)*.08-vec3(0.,.1+.07*abs(sin(uv.x*15.7)),0.),sailFurl);
        `)
        shader.fragmentShader = 'uniform float sailTear;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
          #include <map_fragment>
          float slit=abs(sin(vMapUv.x*24.+sin(vMapUv.y*19.)*.35));
          float zone=sin(vMapUv.y*13.+vMapUv.x*5.)*cos(vMapUv.x*17.);
          if(sailTear>.02&&zone>.62-.5*sailTear&&slit<.03+.2*sailTear) discard;
        `)
      }
      mat.customProgramCacheKey = () => 'tideborn-linen-2' + square
      mat.transparent = true
      mat.forceSinglePass = true // both faces in one pass, or a thinned sail counts twice
      node.material = mat
    })
  }
  const sail = (s: Simulation, p: Point, yaw: number, type: number, main = false, strength = 1, furled = false, own = main, down = 0) => {
    const n = boats++,
      idx = (p as { index?: number }).index ?? n,
      t = s.time,
      design = type < 3 ? 'canoe' : type === 3 ? 'launch' : 'caravel',
      plain = design === 'caravel' && (!main || fast) ? 'caravel-lod' : design,
      refit = own ? a.refit[plain] : undefined, // your own fleet wears the refit rig; rivals, traders and phones keep the plain hull
      kind = refit ? plain + '-refit' : plain,
      pool = ships.get(kind) ?? ships.set(kind, []).get(kind)!,
      slot = shipUse.get(kind) ?? 0
    shipUse.set(kind, slot + 1)
    let obj = pool[slot]
    if (!obj) {
      obj = (refit ?? a.models[plain]).clone()
      obj.name = design
      pool[slot] = obj
      scene.add(obj)
      if (refit) dress(obj)
      else if (design === 'caravel') {
        const rig = { time: { value: 0 }, load: { value: .48 }, sheet: { value: 0 }, own: { value: 0 }, tear: { value: 0 }, furl: { value: 0 }, down: { value: 0 } }
        cloth.set(obj, rig)
        obj.traverse((node) => {
          if (!(node instanceof T.Mesh) || Array.isArray(node.material)) return
          const inherited = node.material as T.MeshStandardMaterial
          const mat = new T.MeshStandardMaterial({
            map: inherited.map,
            normalMap: inherited.normalMap,
            normalScale: new T.Vector2(0.88, 0.88),
            roughnessMap: inherited.roughnessMap,
            metalnessMap: inherited.metalnessMap,
            vertexColors: true,
            roughness: 1.0,
            metalness: 1.0,
            envMapIntensity: 0.95,
            side: T.DoubleSide,
          })
          mat.onBeforeCompile = (shader) => {
            if (!fast) wetTimber(shader)
            shader.uniforms.sailTime = rig.time; shader.uniforms.sailLoad = rig.load; shader.uniforms.sailSheet = rig.sheet; shader.uniforms.ownShip = rig.own; shader.uniforms.sailTear = rig.tear; shader.uniforms.sailFurl = rig.furl; shader.uniforms.sailDown = rig.down
            shader.vertexShader = 'uniform float sailTime; uniform float sailLoad; uniform float sailSheet; uniform float sailFurl; uniform float sailDown; varying vec3 sailPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
              #include <begin_vertex>
              sailPoint = position;
              float high=smoothstep(4.75,8.5,position.y);
              float edge=smoothstep(.40,2.0,abs(position.x));
              float fold=sin(position.x*2.8+position.y*.56-sailTime*3.1);
              float gust=sin(sailTime*1.7-position.y*.25+position.x*.65);
              transformed.z+=high*edge*(sailSheet*position.x*.24+sailLoad*.60+.17*gust+.09*fold*(1.-sailLoad));
              transformed.x+=high*edge*.061*sin(sailTime*4.+position.y*.58);
              // an unmanned ship lies with the canvas brailed up against the masts
              transformed.x=mix(transformed.x,sign(position.x)*(.4+(abs(position.x)-.4)*.16),high*edge*sailFurl*step(.4,abs(position.x)));
              // masts shot away lie over the side: the foremast at a half, every one at a whole
              if(sailDown>0.){
                float gone=step(5.2,position.y)*max(step(.75,sailDown),step(position.z,-1.2));
                float up=max(0.,position.y-5.2)*gone;
                transformed.x+=(position.z<-1.2?1.:-1.)*up*.93; transformed.y-=up*.72; transformed.z+=up*.12;
              }
            `)
            shader.fragmentShader = 'varying vec3 sailPoint; uniform float ownShip; uniform float sailTear;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
              #include <color_fragment>
              float upper=smoothstep(4.25,6.15,sailPoint.y);
              // below 65% hull the canvas splits: jagged diagonal slits that gape wider as the hull goes, in patches across every sail (not the masts)
              float jag=sin(sailPoint.y*7.3+sailPoint.x*2.1)*.09+sin(sailPoint.y*17.+sailPoint.x*5.)*.04+sin(sailPoint.y*41.+sailPoint.x*13.)*.02;
              float slit=abs(sin((sailPoint.x+jag)*2.4+sailPoint.y*.5+1.3));
              float zone=sin(sailPoint.y*1.3+sailPoint.x*.8+2.)*sin(sailPoint.y*.7-sailPoint.x*1.1+.6);
              if(upper>.5&&abs(sailPoint.x)>.45&&sailTear>.02&&zone>.2-.55*sailTear&&slit<.03+.34*sailTear) discard;
              float grain=.87+.15*sin(sailPoint.z*2.1+sin(sailPoint.x*8.)*3.0+sailPoint.y*45.0);
              float seam=1.-.13*pow(abs(sin(sailPoint.y*10.7+sailPoint.x*.15)),18.);
              float weave=.96+.055*sin(sailPoint.x*83.)*sin(sailPoint.y*123.);
              float red=smoothstep(.10,.36,diffuseColor.r-diffuseColor.g);
              vec3 oldCanvas=diffuseColor.rgb * vec3(.70,.71,.61)*weave;
              vec3 linen=mix(oldCanvas,vec3(.074,.126,.115)*max(.6,diffuseColor.r*2.2),red*.84*ownShip);
              diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.72,.61,.52)*grain,linen,upper)*seam;
            `)
          }
          mat.customProgramCacheKey = () => 'tideborn-cloth-7'
          node.material = mat
        })
      }
      moving(obj)
      if (refit) { // after moving(): it swaps every material for its twin
        const sails: T.Material[] = []
        obj.traverse((q) => { if (q instanceof T.Mesh && q.name.startsWith('Sail_')) sails.push(q.material as T.Material) })
        sailsOf.set(obj, sails)
        const hull = obj.getObjectByName('Brisa')
        if (hull instanceof T.Mesh) thinRig(hull.material as T.Material)
      }
    }
    obj.visible = true
    const wave = s.hull(p, yaw, type >= 4), rig = cloth.get(obj)
    const list = strength < .65 ? (.65 - strength) * .25 : 0 // a battered hull rides low on one side (about 5 degrees at 25%)
    const heel = (main ? -Math.sin(s.marine.wind.relative) * s.marine.canvas * .087 + s.marine.rudder * .032 + s.marine.recoil : .026 * Math.sin(t * 1.22 + idx)) + list + s.water.guns.shudder(p) * .05 * Math.sin(t * 14) // a hull that has just been hit shakes
    if (rig) { rig.tear.value = clamp((.65 - strength) / .65); rig.furl.value = furled ? 1 : 0; rig.time.value = t + idx * .4; rig.load.value = main ? s.marine.canvas : .7; rig.sheet.value = main ? Math.sign(s.marine.wind.relative) * s.marine.trim : .43; rig.own.value = main ? 1 : 0 }
    const guns = gunsOf.get(obj) // each gun runs inboard as it fires, then out again
    if (guns) for (const g of guns) g.node.position.x = g.x - Math.sign(g.x) * (main ? gunKick(t - s.marine.fired[g.i]) : 0)
    if (rig?.down) rig.down.value = down
    if (design === 'canoe') { // her mast comes out of its step while a line is over the side: it stood across the angler's view
      let up = spars.get(obj)
      if (!up) {
        spars.set(obj, (up = obj.children.filter((q) => /^(Sail_|Mast|Lateen|Standing|Forestay)/.test(q.name))))
        for (const q of up) q.position.z -= 1.5 // stepped ahead of the seat: amidships the mast hid the paddler from the camera astern
      }
      for (const q of up) q.visible = !main || s.water.angling.shot.k < 0.35
    }
    const thin = main ? s.water.guns.cam.k : 0
    for (const m of (sailsOf.get(obj) ?? []) as T.MeshStandardMaterial[]) {
      m.opacity = 1 - 0.68 * thin
      m.depthWrite = thin < 0.5
      m.color.copy((m.userData.tone ??= m.color.clone()) as T.Color).multiplyScalar(1 - 0.45 * thin) // or sunlit canvas lies over the target like milk
    }
    if (main) rigThin.value = thin
    obj.position.set(p.x, wave.level, p.z)
    obj.scale.setScalar(type === 5 ? 1.26 : type === 2 ? 1.35 : type === 1 ? 1.09 : 1)
    obj.rotation.set(-wave.pitch, -yaw, wave.roll + heel, 'YXZ')
    return obj
  }
  // Paddle (canoe), OarL/OarR (launch) and Tiller (caravel) are named nodes with their pivots at the rowlock or post: stroke and steer are driven here
  const gearOf = new WeakMap<T.Object3D, Record<string, T.Object3D | undefined>>()
  const drive = (obj: T.Object3D, ph: number, amount: number, steer = 0) => {
    let r = gearOf.get(obj)
    if (!r) gearOf.set(obj, (r = { paddle: obj.getObjectByName('Paddle'), oarL: obj.getObjectByName('OarL'), oarR: obj.getObjectByName('OarR'), tiller: obj.getObjectByName('Tiller') }))
    const a = Math.sin(ph) * clamp(amount),
      lift = 1 - 0.7 * Math.max(0, Math.cos(ph)) * clamp(amount) // blades lift on the recovery
    if (r.paddle) r.paddle.rotation.set(a * 0.55, 0, -0.31 * lift)
    if (r.oarR) r.oarR.rotation.set(0, a * 0.45, -0.37 * lift)
    if (r.oarL) r.oarL.rotation.set(0, -a * 0.45, 0.37 * lift)
    if (r.tiller) r.tiller.rotation.y = clamp(steer * 0.3, -0.3, 0.3)
  }
  let turtle: Point | null = null, heading = 0
  const animal = (key: string, p: Point, y: number, t: number, d: number, spirit = false, from?: Point) => {
    if (key === 'ReefGuardian') key = 'ReefTurtle'
    const perched = key === 'Macaw'
    const flying = key === 'Sunbird' || key === 'MistHeron'
    const ocean = key === 'LaughingRay' || key === 'Dreamray' || key === 'ReefTurtle'
    const herald = key === 'StormHerald'
    const obj = reuse(
      key,
      () => {
        if (perched) return perchedMacaw()
        const root = new T.Group(),
          body = key === 'ReefTurtle' ? shortcut('ReefTurtle') : kit(key)
        root.add(body)
        if (flying) {
          for (const h of [-1, 1]) {
            const wing = kit(key + 'Wing')
            wing.position.y = 0.28
            wing.scale.x = h
            root.add(wing)
          }
        }
        if (herald)
          for (let i = 0; i < 34; i++) {
            const o = new T.Mesh(
              new T.SphereGeometry(0.55 * (1 - i / 39), 14, 8),
              new T.MeshStandardMaterial({ color: i % 3 ? 0x0ba8af : 0xb5edeb, emissive: 0x126878 }),
            )
            root.add(o)
          }
        return moving(root)
      },
      p,
      y + (ocean ? 0.04 : flying ? 1.17 : herald ? 3.7 : 0),
      perched ? 0 : Math.sin(t * 0.17 + p.z) * 0.71, // the macaw's post does not swing
      spirit ? (herald ? 2.54 : 2) : 1,
    )
    if (flying) {
      obj.position.y += 0.28 * Math.sin(t * 2)
      for (const wing of obj.children.slice(1)) wing.rotation.z = Math.sin(t * 6.6) * wing.scale.x * 0.52
    }
    if (ocean) {
      obj.rotation.z = 0.13 * Math.sin(t * 1.8)
      obj.position.y += Math.sin(t * 1.3) * 0.107
    }
    if (herald) {
      obj.children
        .slice(1)
        .forEach((part, k) =>
          part.position.set(
            Math.sin(k * 0.42) * (0.17 * k),
            -0.16 * k + Math.sin(t * 2 + k * 0.31) * 0.13,
            Math.cos(k * 0.42) * (0.19 * k),
          ),
        )
      obj.rotation.y += Math.PI
    }
    // A catalogued animal on the ground notices you: turns within 10 m, leans away and hops under 4 m (render only, it never moves)
    if (perched) posePerched(obj, t, Math.abs(p.x + p.z), from ? d : 99, from ? -angle(p, from) - obj.rotation.y : 0) // it never leaves its post
    if (from && !perched && !flying && !ocean && !herald && !spirit && d < 10) {
      const to = angle(p, from),
        look = clamp((10 - d) / 3),
        shy = clamp((4 - d) / 2)
      obj.rotation.y = -(Math.sin(t * 0.17 + p.z) * 0.71 + delta(Math.sin(t * 0.17 + p.z) * 0.71, to) * look)
      obj.rotation.x = -0.14 * shy
      obj.position.y += 0.1 * shy * Math.abs(Math.sin(t * 9))
    }
    if (spirit) light(p, obj.position.y + 1.05, 5.9 + Math.sin(t), 0x4dfde8, 0.6)
    return obj
  }
  // What a named person on their feet makes of the moment: a foe near is watched, then ducked; a fight won is cheered
  const bystand = (p: Point, s: Simulation) => {
    let foe: Point | null = null, gap = 14
    for (const o of s.combat.mobs) if (o.hp > 0 && !o.boat && dist(o, p) < gap) { gap = dist(o, p); foe = o }
    if (foe) return { yaw: angle(p, foe), act: gap < 6 ? 'cower' : 'shade' }
    if (s.time - s.combat.last.kill < 6 && dist(s.j, p) < 28) return { yaw: angle(p, s.j), act: 'cheer' }
  }
  // The catalogued iguana is a live lizard: it basks, bobs and dashes about its spot, which stays where the field guide has it
  const lizards = new Map<string, { view: ReturnType<typeof fauna>; a: Animal; herd: Animal[]; t: number }>()
  const lizard = (o: POI, s: Simulation, d: number) => {
    let v = lizards.get(o.id)
    if (!v) {
      const seed = Math.abs(Math.round(o.x * 7 + o.z * 13)), a = makeAnimal('iguana', o, seed)
      lizards.set(o.id, (v = { view: fauna('iguana', seed), a, herd: [a], t: s.time }))
    }
    const dt = clamp(s.time - v.t, 0, 0.05), a = v.a, view = v.view
    v.t = s.time
    thinkAnimal(a, s, v.herd, s.time, dt)
    reuse('lizard' + o.id, () => view.root, a.p, ground(a.p), a.yaw)
    view.pose(dt, s.time, a.g, d, !fast)
  }
  const loose = (o: POI, s: Simulation, d: number, dt: number) => {
    const t = s.time,
      j = s.j,
      h = o.y,
      view = angle(o, j)
    if (d > 76) return
    switch (o.kind) {
      case 'guide':
      case 'chief':
        if (s.task?.speaker !== o.name || !s.goal || dist(s.goal, o) > 5) {
          const b = bystand(o, s)
          npc(o, h, b?.yaw ?? view, 0, 0, false, o.n, dt, t, { key: 'poi' + o.id, act: b?.act ?? (d < 5 ? 'greet' : o.kind === 'chief' ? 'hip' : 'shade'), elite: o.kind === 'chief', person: someone(o.name) })
        }
        break
      case 'fire':
        light(o, h + 0.46, 2.2 + 0.58 * Math.sin(t * 7), 0xff6323)
        light(o, h + 0.51, 0.68 + 0.15 * Math.cos(t * 16), 0xffaf24)
        break
      case 'cache':
      case 'flotilla':
        reuse('cache', () => shortcut('CampCache'), o, h, 0.64)
        break
      case 'vessel':
      case 'pier':
        // your own ship ties up beside the deck (unless it waits at sea, or went down and has not been replaced yet)
        if (!s.sailing && !j.moored && j.hull > 0) sail(s, place(o.site, berth(j.ship.type), -11), 0, j.ship.type, false, hullOf(s, j.ship.type), false, true)
        break
      case 'loot':
        {
          if (d > (fast ? 14 : 26)) return
          if (['guava', 'leaf', 'yuca'].includes(o.name))
            reuse('flowers', () => kit('Flowers'), o, h, -o.z, 0.81)
          else reuse('vase', () => kit('Vessel'), o, h, -o.z, 0.54)
          if (d < 8 || s.combat.vision > 0) light(o, h + 0.73, 0.58 + Math.cos(t * 4 + o.x) * 0.19, 0xffdc7e)
        }
        break
      case 'animal':
        if (s.task?.statue === o.name || d >= (fast ? 29 : 74)) break
        if (o.name === 'Iguana') lizard(o, s, d)
        else animal(o.name, o, Math.max(-0.22, h), t, d, false, me)
        break
      case 'song':
      case 'relic':
      case 'inscription':
      case 'echo':
        reuse('glyph', () => moving(kit('SunRelief')), o, h + 1, t * 0.46, 0.38)
        light(o, h + 1, 1.6, 0xffd363)
        break
      case 'outpost':
        reuse('watchFlag', () => banners(a.textures, clothClock)?.[2].clone() ?? kit('Banner'), o, h, 0.31, 1.6)
        if (!s.inBattle && d < 60) npc(step(o, view, 2.18), h, view, 0, 0, true, 1, dt, t, { key: 'watch' + o.id })
        break
      case 'bounty':
        if (!s.inBattle) sail(s, o, 1.8, 4)
        break
    }
  }
  // A picked-up item shrinks and lifts for 0.35 s instead of vanishing between frames
  const pop = (e: Collected, t: number) => {
    const k = clamp((t - e.t0) / 0.35),
      o = e.o,
      h = (o.y ?? ground(o)) + 0.4 * k,
      sc = 1 - k * k
    if (k >= 1) return
    if (o.kind === 'task') {
      reuse('basket', () => kit('Vessel'), o, h, 0, 0.69 * sc)
      for (let n = 0; n < 7; n++)
        reuse('fruit', () => trail.clone(), step(o, n * 1.31, 0.135 * (1 - k)), h + 0.593 + k * 0.5, n, 0.88 * sc)
    } else if (o.kind === 'loot') {
      if (['guava', 'leaf', 'yuca'].includes(o.name ?? '')) reuse('flowers', () => kit('Flowers'), o, h, -o.z, 0.81 * sc)
      else reuse('vase', () => kit('Vessel'), o, h, -o.z, 0.54 * sc)
    } else if (o.kind === 'flotilla') reuse('cache', () => shortcut('CampCache'), o, h, 0.64, 1 * sc)
    else reuse('glyph', () => moving(kit('SunRelief')), o, h + 1, t * 0.46, 0.38 * sc)
  }
  // Rest on the highest ground under a lying body so the torso lies on the terrain, not in it
  const lieHeight = (s: Simulation, b: Point & { yaw: number; on?: number }, fall: number) => {
    const wx = Math.sin(fall) * Math.cos(-b.yaw) + Math.cos(fall) * Math.sin(-b.yaw),
      wz = -Math.sin(fall) * Math.sin(-b.yaw) + Math.cos(fall) * Math.cos(-b.yaw),
      bed = b.on ?? s.floor(b),
      mid = s.footing(b, bed),
      top = Math.max(mid, s.footing({ x: b.x + wx * 0.9, z: b.z + wz * 0.9 }, bed), s.footing({ x: b.x - wx * 0.9, z: b.z - wz * 0.9 }, bed))
    return Math.max((mid + top) / 2, -0.72)
  }
  // Defeated foes stay on the ground, boats go down and stay as wrecks (session only; Combat owns the list and the timers)
  const lie = (s: Simulation, c: Simulation['combat'], dt: number, t: number) => {
    // bodies then wrecks, indexed so the frame loop allocates nothing
    for (let i = 0, n = c.bodies.length + s.wrecks.length; i < n; i++) {
      const b = i < c.bodies.length ? c.bodies[i] : s.wrecks[i - c.bodies.length]
      if (b.keep && dist(b, s.j) > 350) continue
      const age = t - b.t0,
        // underground the floor is the arena: the dead go under after a few seconds (drawing only; combat keeps its list)
        out = clamp((age - (s.delve && !b.keep && !b.boat ? Math.min(8, bodyHold(b)) : bodyHold(b))) / bodySink(b)),
        settle = 0.12 * clamp((age - 1.2) / 2)
      if (b.boat) {
        const ship = sail(s, b, b.yaw, b.type ?? (b.max > 235 ? 5 : 3)),
          go = clamp(age / (b.keep ? 3 : 4)),
          k = go * go * (3 - 2 * go),
          // it rolls and goes down steadily to a half-sunk listing wreck (hull still readable), never dipping deeper and bobbing back up
          big = b.max > 235,
          drop = -(big ? 1.2 : 0.95) * k - 4 * out
        // a settled wreck rides the swell at 35% (it is waterlogged), so it reads as sunk, not bobbing
        ship.position.y += drop - ship.position.y * 0.65 * (b.keep ? k : 0)
        ship.rotation.z += 1.1 * clamp(age / 2.2)
        ship.rotation.x += 0.16 * k
        if (age < 4 && Math.floor(age / 0.6) !== b.spray) {
          b.spray = Math.floor(age / 0.6)
          s.pulse('spray', 3.2, step(b, b.yaw + b.spray * 2.1, 2.4), 0xdff6ff)
        }
        const spread = 1 - Math.exp(-age / 3)
        for (let n = 0; n < 8; n++) {
          const left = b.keep ? 1 : clamp((20 - age) / 2)
          if (left <= 0) break
          const a = n * 2.4 + b.index,
            r = 2 + spread * (3 + (n % 4) * 1.4),
            plank = reuse('plank', () => new T.Mesh(new T.BoxGeometry(0.95, 0.07, 0.2), new T.MeshStandardMaterial({ color: 0x6d4a2c, roughness: 0.9 })), step(b, a, r), s.surface(step(b, a, r)) + 0.02 * Math.sin(t * 1.7 + n), a * 1.7, left)
          plank.rotation.z = 0.12 * Math.sin(t * 1.3 + n)
        }
        continue
      }
      const sp = SPECIES[b.name]
      if (sp?.creature || isCritter(b.name)) {
        // a sea beast killed in open water sinks from where it was to the bed
        const y = sp?.swim ? Math.max(s.floor(b), (b.y ?? -Infinity) - age * 0.6) : Math.max(s.floor(b), -0.72),
          [pitch, roll] = lean(b, y, b.yaw, RIGS[sp?.model ?? '']?.reach || undefined),
          d = dist(b, s.j)
        if (out >= 1 && s.delve) continue
        if (beast(b, sp, b, y - 0.8 * out - settle, b.yaw, dt, { speed: 0, wind01: -1, dash01: -1, heavy: false, hurt: Math.max(0, 0.26 - age) / 0.26, hitDir: delta(b.yaw, b.knockDir + Math.PI), stun: 0, dead01: clamp(age / 0.6), deadAge: age, pitch, roll, dist: d, leap: 0 }, c.bodyCap) && !voice.has(b)) {
          voice.set(b, { wind: 0, dash: -1, action: 0 })
          if (age < 0.5 && d < 45) sound.play(CUES[isCritter(b.name) ? b.name : sp!.model!].death)
        }
        continue
      }
      const fall = fallOf(b),
        h = lieHeight(s, b, fall)
      if (out >= 1 && s.delve) continue
      // a warden goes down in a burst of its temple's light as its regalia draws in
      if (b.boss && s.delve && age < 0.9) light(b, h + 1.3, 4.5 * (1 - age / 0.9), wardens[s.j.cave]?.accent ?? 0xffc060, 0.7)
      npc(b, h, b.yaw, 0, 0, true, b.index, dt, t, {
        key: 'm' + b.index,
        sink: 0.8 * out + settle * 0.2, // any deeper and it lies inside the paving
        elite: !!sp?.elite,
        crest: !!sp?.elite,
        kit: sp?.kit,
        boss: b.boss,
        shade: b.name === 'Cage Shade' && !(b.boss && s.delve),
        warden: b.boss && s.delve ? s.j.cave : undefined,
        weapon: armOf(b.name, b.index, b.boss, b.name === 'Cage Shade'),
        tint: b.tint,
        size: b.size,
        death: clamp(age / 0.66),
        fall,
        force: b.force,
        hurt: Math.max(0, 0.26 - age),
        hitZone: b.hitZone,
      })
    }
  }
  const villagers = createVillagers(),
    hit = new WeakSet<object>() // whom Amana has just run into, so she reels once for each
  // One look object per person, made once: dressFolk knows a person by it
  const looks = new Map<number, Look>(),
    named = new Map<string, Look>()
  const person = (k: number, role?: string) => {
    const id = k * 4 + (role === 'child' ? 1 : role === 'elder' ? 2 : 0)
    let l = looks.get(id)
    if (!l) looks.set(id, (l = lookOf(k, role)))
    return l
  }
  const someone = (name: string, child?: boolean) => {
    let l = named.get(name)
    if (!l) {
      let h = 7
      for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 997
      named.set(name, (l = lookOf(h, child || name === 'Liani' ? 'child' : /Elder/.test(name) ? 'elder' : undefined)))
    }
    return l
  }
  const trail = new T.Mesh(new T.SphereGeometry(0.116, 12, 8), new T.MeshBasicMaterial({ color: 0xf75926 }))
  let heroYaw = 0
  let cling = 0
  let wornMap: object | undefined, wornVersion: number | undefined, wornWeapon = -1
  return (s: Simulation, dt: number, keels: T.Vector4[], eye?: T.PerspectiveCamera) => {
    const j = s.j,
      t = s.time,
      c = s.combat,
      water = s.swimming,
      aboard = s.sailing
    boats = troops.length = 0
    if ((camera = eye)) {
      eye.updateMatrixWorld()
      sight.setFromProjectionMatrix(lens.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse))
      zoom = 1.921 / eye.projectionMatrix.elements[5] // 1 at 55 degrees; a narrowed lens brings the far near
    }
    clothClock.value = t
    sim = s
    below = !!s.delve
    stamp += dt
    frame++
    me = j
    // Re-mount the body gear only when the gear changed (gear-visual.ts attachGear is idempotent per slot). Gear mutators replace
    // the equipped map and bump gearVersion (a craft keeps the uid but changes the rarity), so identity checks suffice, with no
    // per-frame allocation. j.weapon is checked too: the offhand moves to the back while the bow (HandL) is drawn
    const g = j as { equipped?: Partial<Record<Slot, ItemInstance>>; gearVersion?: number }
    if (g.equipped !== wornMap || g.gearVersion !== wornVersion || j.weapon !== wornWeapon) {
      wornMap = g.equipped
      wornVersion = g.gearVersion
      wornWeapon = j.weapon
      attachGear(hero, g.equipped ?? {}, j.weapon)
    }
    if (s.paused) clock += dt // only while paused, so t + clock never jumps
    shipUse.clear()
    used.clear()
    matron.root.visible = false
    const goal = s.goal,
      task = s.task
    hero.root.visible = !s.first
    for (const v of veils) {
      const of = v.userData.of as T.SkinnedMesh
      v.visible = !!s.delve && of.visible
      v.geometry = of.geometry // worn gear swaps her geometry
    }
    if (s.delve) hero.root.traverse((o) => o.renderOrder || (o.renderOrder = 2)) // each frame: forged gear arrives late
    // her own ring in a fight underground, so the eye finds her feet in a crowd
    if (s.delve && s.inBattle && !s.first) ring('hero', 0x6fe0ff, s, j, s.y + 0.06, 0.66)
    // The body glides to the logic position (a lunge, boarding); the logic and the camera are already there
    const gk = clamp((t - s.slideT0) / s.slideDur),
      gl = s.slideFrom && gk < 1 ? 1 - (1 - gk) * (1 - gk) : 1
    hero.root.position.set(s.slideFrom ? mix(s.slideFrom.x, j.x, gl) : j.x, s.y + (gl < 1 ? s.slideArc * Math.sin(gk * Math.PI) + s.slideDrop * (1 - gk * gk) : 0), s.slideFrom ? mix(s.slideFrom.z, j.z, gl) : j.z)
    // Climbing, she hangs a little out from the face: the root sits on the slope, so bent knees went into the rock
    cling = mix(cling, s.climb ? 0.15 : 0, 1 - Math.exp(-dt * 12))
    hero.root.position.x -= Math.sin(s.facing) * cling
    hero.root.position.z += Math.cos(s.facing) * cling
    // Eased toward the sim facing, which snaps on lunges and strikes
    heroYaw = s.first ? -s.facing : heroYaw + delta(heroYaw, -s.facing) * clamp(dt * 18)
    hero.root.rotation.y = heroYaw
    // Each foot samples its own ground (before the pose, so it is applied the same frame)
    stand(j)
    if (!water && !aboard && !s.glide) tiltUnder(hero, j, s.y)
    // The hero stands amidships, about 10 m from the caravel Tiller (sterncastle): no steering pose, just a planted deck stance
    const deck = aboard && j.aboard >= 4,
      hook = s.marine.hook,
      gather = clamp((t - s.reachT0) / 0.45)
    herRim.value = s.delve && c.mobs.some((m) => m.boss && m.script) ? 1.1 : 0
    wetStep(wet, dt, water || aboard || s.below || s.air > 0.1 ? 0 : Math.max(0, -ground(j)), water, s.storm && !s.below && !aboard)
    wetAt.value.set(wet.level, s.y + wet.line)
    const stowed = (water && !(s.diving && s.inBattle)) || aboard || s.climb || (j.weapon === 1 && !s.inBattle && s.act?.id !== 'plunge' && c.charge <= 0 && c.strike <= 0)
    if (s.j.hp < heroHp) { heroLoss = heroHp - s.j.hp; heroLossAt = t }
    heroHp = s.j.hp
    level = s.y; centre = hero.root.position
    hero.pose(dt, t, deck ? 0 : s.speed, c.strike, {
      vy: s.vy,
      dead: s.dying > 0 ? clamp((0.9 - s.dying) / 0.66) : 0,
      fall: s.dyingFall,
      force: s.dying > 0 ? 3.6 : undefined,
      lift: 0.9,
      flinch: c.blockFx > 0 ? 0.6 : 0.9 + clamp((t - heroLossAt < 0.3 ? heroLoss : 0) / 45) * 1.3,
      climbRate: s.climb && j.stamina > 0.16 ? 3.8 : 0,
      hang: s.climb && j.stamina <= 0.16,
      reach: gather < 1 && !aboard ? gather : 0,
      reachYaw: s.reachAt ? -clamp(delta(s.facing, angle(j, s.reachAt)), -1, 1) : 0,
      steer: s.marine.rudder,
      cast: hook ? (hook.phase === 'waiting' ? clamp(hook.age / 0.6) : 1) : 0,
      bite: !!hook && hook.phase === 'hooked' && hook.age < 0.5,
      reel: hook && hook.phase === 'hooked' ? hook.tension : 0,
      swim: water,
      submerged: s.diving,
      diveVelocity: s.vy,
      glideBank: s.glideBank,
      jump: Math.min(1, s.air * 3),
      boat: aboard && j.aboard < 4,
      rowing: Math.sin(t * 3.22) * clamp(s.speed / 4),
      flash: c.flash * c.flash * 1.6, // her own blow: a short, low flush (the raw value turned black hair red-brown)
      brace: c.guard,
      shield: false, // the ward is a ring at her feet (below): a lit-up body read as a missing texture
      move: s.act ? { id: s.act.id, k: s.act.id === 'plunge' ? Math.min(1, (t - s.act.t0) / 0.42) : clamp((t - s.act.t0) / Math.min(s.act.dur, s.act.id === 'slide' ? 0.7 : 9)), side: s.act.side, at: s.act.hand } : undefined,
      flow: t < s.flow.until ? clamp(s.flow.n / 6) : 0,
      wet: s.wet,
      high: s.air > 0.05 ? s.y - s.footing(j, s.y) : 0, // how far down the ground is: knees come up before it
      floor: aboard || water || s.air > 0.05 || (s.slideFrom && gk < 1) ? undefined : floorAt,
      bed: aboard || water ? undefined : bedAt,
      parts: s.dying > 0 ? limpParts(j) : undefined,
      armed: !stowed && j.weapon !== 3,
      bow: !stowed && j.weapon === 3,
      landed: true, // her damage falls as the strike starts
      both: j.weapon === 2 && (!!c.pending || c.strike > 0.005), // both hands drive the Azagaya home
      carry: j.weapon === 0 || j.weapon === 2 ? 1.36 : -0.7,
      climb: s.climb,
      sneak: s.crouch && s.act?.id !== 'slide',
      charge: c.pending ? .45 : c.charge,
      combo: c.combo,
      zone: c.shownZone,
      guardZone: c.guardZone,
      hitZone: c.hitZone ?? undefined,
      // head leads toward the closest foe within reach; the model's yaw runs opposite to s.facing
      ...(() => {
        const foe = c.focus ?? c.nearest
        const near = foe && dist(j, foe) < 14 ? foe : undefined
        const off = near ? delta(s.facing, angle(j, near)) : 0
        // fade out past ~100 degrees so a foe crossing behind never snaps the head from one shoulder to the other
        return { lookYaw: -clamp(off, -0.95, 0.95) * clamp((2.6 - Math.abs(off)) / 0.9), lookPitch: near && dist(j, near) < 8 ? 0.05 : 0 }
      })(),
      // below 40% stamina the body shows it (breath, posture, guard); not on Story, not in the water or on deck
      fatigue: j.settings.difficulty === 'Story' || s.swimming || s.sailing ? 0 : clamp((0.4 - j.stamina / maxStamina(j)) / 0.4),
      blockFx: c.blockFx,
      glide: s.glide,
      inBattle: s.inBattle,
      parry: c.parryFlash,
      wind: s.swell,
    })
    capeK = clamp(capeK + (water ? -dt : dt) / 0.2)
    mantle.visible = capeK > 0.01
    const lay = Math.max(1 - capeK, clamp(cling / 0.15))
    back.position.lerpVectors(ashore.p, afloat.p, lay)
    back.quaternion.slerpQuaternions(ashore.q, afloat.q, lay)
    mantle.scale.set(0.856 * capeK, 0.86 * capeK, 0.96 * capeK)
    shawl.step(dt, hero.velocity, s.swell)
    locks.step(dt, hero.velocity, s.swell, water ? 0.12 : 1) // hair floats
    // Draw and stow: the weapon travels between the hand grip and the back sheath over 0.25 s (it is never hidden); it rides the back while swimming, climbing, sailing and out of a club's battle
    draw = clamp(draw + (stowed ? -dt : dt) / 0.25)
    if (draw < 1) hero.root.updateMatrixWorld(true)
    for (let i = 0; i < 7; i++) {
      const w = loadout[i]
      w.visible = i === j.weapon
      if (!w.visible) continue
      if (draw >= 1) {
        w.position.copy(PALM)
        w.quaternion.identity()
        w.scale.set(1, 1, 1)
      } else {
        const k = 1 - draw * draw * (3 - 2 * draw)
        BACK.copy(w.parent!.matrixWorld).invert().multiply(back.matrixWorld).decompose(SLOT, SLOTQ, SLOTS)
        w.position.copy(PALM).lerp(SLOT, k)
        w.quaternion.identity().slerp(SLOTQ, k)
        w.scale.set(1, 1, 1).lerp(SLOTS, k)
      }
    }
    if (aboard) {
      const vessel = sail(s, j, s.boatYaw, j.aboard, true, hullOf(s, j.aboard), s.water.angling.active)
      drive(vessel, t * 3.22, s.speed / 4, s.marine.rudder)
      hero.root.rotation.z = vessel.rotation.z
      keels[3].set(j.x, j.z, s.boatYaw, j.aboard >= 4 ? -(s.speed + .1) : s.speed)
    } else {
      hero.root.rotation.z = 0
      keels[3].set(3000, 3000, 0, 0)
    }
    for (let n = 0; n < 3; n++) keels[n].set(3000, 3000, 0, 0)
    let hulls = 0 // slots in use: the ships she fights, then race rivals, then the traffic. A hull in a slot has its wake, and storm waves lie down under it
    if (!s.below) for (const m of s.combat.mobs) if (m.boat && m.hp > 0 && hulls < 3) keels[hulls++].set(m.x, m.z, m.yaw + (s.water.guns.ship(m).big ? 0 : 20 * Math.PI), s.water.guns.ship(m).v)
    const moored = j.moored
    if (moored && !aboard && !s.below && dist(j, moored) < 400) sail(s, moored, moored.yaw, moored.type, false, hullOf(s, moored.type), true, true)
    if (s.drowning) hero.root.rotation.x = -.46
    else hero.root.rotation.x = aboard ? -s.hull(j, s.boatYaw, j.aboard >= 4).pitch : 0
    // A finished line stays on screen for a moment: a landed fish arcs to the rod tip, a lost line goes slack and fades
    const line = hook ?? s.marine.drop, done = !hook && s.marine.drop, landed = done && done.kind === 'landed'
    rope.visible = false && !!line // water/view.ts draws the line, the float and the fish
    bobber.visible = rope.visible && !landed
    catchFish.visible = rope.visible && !!landed
    if (line && aboard) {
      const tip = step(j, s.boatYaw + Math.PI*.5, j.aboard >= 4 ? 3.65 : .7), f = line.progress * .79
      const end = { x: T.MathUtils.lerp(line.float.x, tip.x, f), z: T.MathUtils.lerp(line.float.z, tip.z, f) }
      const hooked = hook?.phase === 'hooked'
      let endY = s.surface(end) + .105 + (hooked ? .12 * Math.sin(t * 7) : 0), tension = hook ? hook.tension : 0, fade = 1
      if (done) {
        const u = clamp(done.age / DROP_TIME[done.kind])
        if (landed) {
          // water -> deck in a throw: eased path, a hump of 1.5 m, the fish nose-first and flipping
          const a = u * u * (3 - 2 * u), y0 = endY, y1 = s.y + .62
          end.x = T.MathUtils.lerp(end.x, tip.x, a); end.z = T.MathUtils.lerp(end.z, tip.z, a)
          endY = T.MathUtils.lerp(y0, y1, a) + Math.sin(Math.PI * u) * 1.5
          catchFish.position.set(end.x, endY, end.z)
          catchFish.rotation.set(Math.sin(u * 17) * .5 * (1 - u), Math.atan2(tip.x - line.float.x, tip.z - line.float.z) + Math.PI, Math.cos(u * 14) * .7 * (1 - u), 'YXZ')
          tension = .9 // the rope comes in taut with the fish
        } else { endY -= .08 * u; fade = 1 - u } // the float sinks a little as the line lets go
      }
      ;(rope.material as T.LineBasicMaterial).opacity = .72 * fade
      bobber.position.set(end.x, endY, end.z)
      for (let n = 0; n < ropePositions.count; n++) {
        const u = n / (ropePositions.count - 1), sag = Math.sin(Math.PI*u) * (.8 - .7*tension)
        ropePositions.setXYZ(n, T.MathUtils.lerp(tip.x,end.x,u), T.MathUtils.lerp(s.y+.41,endY,u)-sag, T.MathUtils.lerp(tip.z,end.z,u))
      }
      ropePositions.needsUpdate = true
    }
    const race = s.water.regatta.run
    // rival canoes take the great ships' keel slots, marked by a heading 20 pi up: the sea draws them a canoe's wake
    if (race && !s.below)
      for (const o of race.racers) {
        const great = o.type >= 4 // the cup's caravels: seen further, no paddler to draw, a great ship's wake
        if (dist(j, o) > (great ? (fast ? 220 : 400) : fast ? 110 : 240)) continue
        const swims = race.trial.kind === 'swim', ph = t * 3.6 + o.seed
        if (!swims) drive(sail(s, o, o.yaw, o.type), ph, o.v / 4)
        if (!swims && hulls < 3) keels[hulls++].set(o.x, o.z, o.yaw + (great ? 0 : 20 * Math.PI), o.v)
        // a rival swimming just behind her would pass through the lens
        if (swims && (o.x - j.x) * Math.sin(j.yaw) - (o.z - j.z) * Math.cos(j.yaw) < -0.7 && dist(j, o) < 8) continue
        if (!great && dist(j, o) < (fast ? 45 : 90)) npc(o, s.surface(o) + (swims ? -0.72 : 0.29), o.yaw, o.v, 0, false, o.index, dt, t, swims ? { swim: true } : { rowing: true, rowPhase: ph })
      }
    const current = nearSite(j)
    if (!s.below && !s.drowning) {
      if (current.id < 8) {
        const anchor = place(current.id, 0, 22),
          distance = dist(j, anchor)
        if (distance < 223) {
          s.traffic.update(j, current.id, t)
          for (const ship of s.traffic.vessels) {
            if (fast && dist(j, ship) > 78 && ship.type < 3) continue
            const hull = sail(s, ship, ship.yaw, ship.type),
              ph = t * 3.2 + 0.4 + ship.index * 1.7 // every boat strokes on its own beat
            drive(hull, ph, ship.speed / 4)
            if (ship.type >= 4 && hulls < 3) keels[hulls++].set(ship.x, ship.z, ship.yaw, ship.speed)
            if (ship.type <= 2 && dist(j, ship) < (fast ? 42 : 72))
              npc(ship, s.surface(ship) + 0.29, ship.yaw, ship.speed, 0, false, ship.index, dt, t, {
                key: 'crew' + ship.index,
                rowing: true,
                rowPhase: ph,
              })
          }
          for (const boat of s.traffic.vessels) if (boat.type < 4 && hulls < 3 && dist(j, boat) < 90) keels[hulls++].set(boat.x, boat.z, boat.yaw + 20 * Math.PI, boat.speed)
          const captive = current.id === 7 && !has(j, 'liani_free')
          const few = fast || s.settings.quality === 'Performance' // a slow device, or the player asked for speed
          for (const v of villagers.update(s, current.id, current.id === 0 ? (few ? 12 : 27) : current.id === 6 ? 0 : 9, few ? 26 : 61)) {
            if (v.down <= 0 && v.stun <= 0) hit.delete(v)
            else if (!hit.has(v)) {
              hit.add(v)
              const d = dist(j, v) || 1
              hero.shove((j.x - v.x) / d, (j.z - v.z) / d, v.down > 0 ? 2.2 : 1.1)
            }
            if (v.fade <= 0) continue
            const role = v.role === 'child' || v.role === 'elder' ? v.role : undefined
            // the occupied village: every fourth figure is a soldier on watch, the rest are its people, heads down
            const guard = captive && v.k % 4 === 0
            npc(v, v.down ? lieHeight(s, v, v.fall) : v.on ?? s.footing(v, ground(v)), v.yaw, v.speed, 0, guard, v.k, dt, t, {
              key: 'res' + v.k,
              calm: true,
              fade: v.fade,
              person: guard ? undefined : person(v.k + current.id * 5, role),
              gait: captive && !guard ? 'tired' : (role ?? v.k),
              stoop: captive && !guard ? Math.max(v.stoop ?? 0, 0.6) : v.stoop,
              own: ((v.k * 0.618) % 1) - 0.5,
              act: v.act,
              talking: v.talking,
              look: v.look,
              down: v.down,
              fall: v.fall,
              stun: v.stun,
              // a body on the ground does not lie through her legs (widening, so nothing jumps)
              keep: v.down > 0 ? part(j.x, j.z, 0, 0, 0.55 * clamp((1.8 - v.down) / 0.6), 0, -99, s.y + 1.7) : undefined,
            })
          }
        }
      }
      if (
        !water &&
        !aboard &&
        ((has(j, 'council_called') && !has(j, 'sairo_gone')) ||
          (has(j, 'sairo_ally') && !has(j, 'sairo_dead')))
      ) {
        const p = step(j, s.facing + 2.45, 2.9)
        npc(p, Math.max(ground(p), -0.71), s.facing, s.speed, 0, false, 4, dt, t, { key: 'escort', elite: true })
      }
      if (aboard && task?.kind === 'race') {
        const ahead = rival(t - s.raceTime)
        if (ground(ahead) < 0.2) {
          sail(s, ahead, ahead.yaw, 0)
          npc(ahead, s.surface(ahead) + 0.29, ahead.yaw, ahead.speed, 0, false, 2, dt, t, { key: 'guide', rowing: true })
        }
      }
    }
    for (const o of s.points) loose(o, s, dist(o, j), dt)
    for (const p of s.events.captives) if (dist(p, j) < 73) npc(p, s.floor(p), p.yaw, p.speed, 0, false, p.index, dt, t + clock, { key: 'cap' + p.index, fade: p.fade, person: person(40 + p.index), gait: p.speed > 0.3 ? 'tired' : p.index })
    // Side quests: the people, the sign over whoever has one or waits for you, and what is there to pick up or touch
    for (const p of s.errands.people) {
      const h = s.floor(p), d = dist(p, j), top = h + (p.small ? 2.15 : 2.65)
      if (d > 73) continue
      // they call out to someone passing with a matter in hand, greet them up close and then listen
      const walking = p.speed > 0.3, by = walking ? undefined : bystand(p, s)
      const busy = walking ? undefined : by?.act ?? (d < 2.6 ? 'listen' : d < 6 ? 'greet' : p.sign && d < 30 ? 'hail' : 'wait')
      const yaw = by?.yaw ?? (d < 9 ? angle(p, j) : p.yaw), off = !walking && !by && d < 18 ? delta(yaw, angle(p, j)) : 0
      npc(p, h, yaw, p.speed, 0, false, p.index, dt, t + clock, { key: 'who' + p.name, person: someone(p.name, p.small), gait: p.small ? 'child' : p.index, act: busy, look: -clamp(off, -1, 1) * clamp((2.4 - Math.abs(off)) / 0.8), talking: s.paused && s.talking && d < 4.4 })
      if (!p.sign) continue
      reuse('glyph', () => moving(kit('SunRelief')), p, top, t * 0.9, p.sign === 'offer' ? 0.26 : 0.17)
      light(p, top, p.sign === 'offer' ? 1.3 + Math.sin(t * 3) * 0.12 : 0.8, 0xffd363)
    }
    // The turtle of the Turtle's Road keeps ahead of you, from one point of its road to the next, and waits there
    const lead = s.errands.turtle
    if (!lead) turtle = null
    else {
      const next = dist(j, lead) > 14 ? step(j, angle(j, lead) + 0.3, 9) : lead // a little to the right, or your own back hides it
      if (!turtle || dist(turtle, next) > 40) turtle = { ...next }
      const gap = dist(turtle, next), way = gap > 1 ? angle(turtle, next) : angle(turtle, lead)
      if (gap > 1) Object.assign(turtle, step(turtle, way, dt * Math.min(9, gap)))
      heading += delta(heading, dist(turtle, lead) > 1.5 ? way : heading + 0.3) * clamp(dt * 3) // at the place itself it circles slowly
      const bed = s.floor(turtle)
      if (bed < -1.6) { // it does not cross land: it waits on the far side
        const o = animal('ReefTurtle', turtle, clamp(s.y + 0.2, bed + 0.8, -0.9), t, dist(turtle, j))
        o.rotation.y = -heading
        o.scale.setScalar(1.8)
      }
    }
    for (const m of s.errands.marks) {
      const h = s.floor(m)
      if (m.prop === 'pot') reuse('vase', () => kit('Vessel'), m, h, m.x, 0.66)
      else if (m.prop === 'bundle') reuse('cache', () => shortcut('CampCache'), m, h, m.x, 0.6)
      else if (m.prop === 'flag') reuse('watchFlag', () => banners(a.textures, clothClock)?.[2].clone() ?? kit('Banner'), m, h, m.x, 1.1)
      else if (m.prop === 'plant') reuse('flowers', () => kit('Flowers'), m, h, m.x, 0.95)
      else if (m.prop === 'stone') reuse('glyph', () => kit('SunRelief'), m, h + 0.35, m.x, 0.3)
      if (m.live) light(m, h + 0.8, 0.95 + Math.sin(t * 4 + m.x) * 0.2, 0xffd363)
      else if (m.prop === 'glow') light(m, h + 0.4, 1.1 + 0.2 * Math.sin(t * 7), 0xffaf24)
    }
    for (const e of s.collected) pop(e, t)
    if (task && goal && s.questPresent && dist(j, goal) < (task.kind === 'race' ? 109 : 73)) {
      const y = s.drowning ? -3.66 : task.kind === 'dive' ? -2.8 : Math.max(-0.11, s.floor(goal)),
        toward = angle(goal, j)
      if (task.speaker === 'Elder Iri' || task.speaker === 'Araya') {
        matron.root.visible = true
        matron.root.position.set(goal.x, y, goal.z)
        matron.root.rotation.y = -toward
        matron.pose(dt, t + clock, 0, 0, { talking: s.paused && s.talking })
      } else if (task.speaker) {
        const bad = /Ibarra|Vela|Valderrama/.test(task.speaker), by = bad ? undefined : bystand(goal, s)
        npc(goal, y, by?.yaw ?? toward, 0, 0, bad, campaign[j.mission]?.site ?? 0, dt, t + clock, {
          key: 'goal' + j.mission,
          elite: true,
          boss: bad,
          person: bad ? undefined : someone(task.speaker),
          act: bad ? undefined : by?.act ?? (dist(j, goal) < 8 ? 'listen' : 'hail'),
          talking: s.paused && s.talking,
          weapon: bad ? 0 : -1,
        })
      }
      if (task.kind === 'collect')
        for (let i = j.done; i < task.points.length; i++) {
          const p = task.points[i],
            h = ground(p)
          reuse('basket', () => kit('Vessel'), p, h, 0, 0.69)
          for (let k = 0; k < 7; k++)
            reuse(
              'fruit',
              () => trail.clone(),
              step(p, k * 1.31, 0.135),
              h + 0.593 + (k === 5 ? 0.155 : 0),
              k,
              0.88,
            )
          light(p, h + 0.84, 0.68 + Math.sin(t * 4) * 0.12, 0xffbc52)
        }
      if (task.statue) animal(task.statue, goal, y, t, 1, true)
      if (s.drowning) {
        light(goal, y + 1.35, 4.65, 0x49fff3, 0.49)
        light(goal, y + 0.68, 0.73, 0xf9ffd2, 0.82)
      }
      if (task.kind === 'race' || task.kind === 'trail') {
        const sea = task.kind === 'race'
        const ring = reuse(
          'race',
          () =>
            new T.Mesh(
              new T.TorusGeometry(1, 0.027, 6, 50),
              new T.MeshBasicMaterial({ color: 0x7ffff3, transparent: true, opacity: 0.95 }),
            ),
          goal,
          y + (sea ? 0.33 : 0.75),
          toward,
          sea ? 5.34 : 1.7,
        )
        const dest = task.points[j.done - 1] ?? j
        ring.rotation.y = -angle(goal, dest)
        ring.rotation.z = t * 0.6
        light(goal, y + 1, sea ? 9 : 2.2, 0x46edfa, 0.21)
      }
      if (
        task.kind === 'touch' ||
        task.kind === 'dive' ||
        task.kind === 'seal' ||
        task.kind === 'puzzle' ||
        task.kind === 'night'
      ) {
        reuse('seal', () => kit('SunRelief'), goal, y + 1.23, toward + Math.PI, 0.72)
        light(goal, y + 1.31, 2.58, seaColor(task.kind === 'dive'))
      }
      if (task.kind === 'board') sail(s, goal, 0.81, 4)
    }
    drumNear = Infinity
    for (const mob of s.packs.idle.length ? [...c.mobs, ...s.packs.idle] : c.mobs) {
      if (!mob.hp) continue // a kill moves to c.bodies, which draws it from the same frame
      if (mob.boat) {
        const ship = s.water.guns.ship(mob)
        sail(s, mob, mob.yaw, ship.big ? 5 : 3, false, Math.min(mob.hp / mob.max, 0.35 + ship.sails * 0.65), ship.struck || ship.mast === 0, false, (2 - ship.mast) / 2)
        continue
      }
      const h = mob.y ?? Math.max(s.floor(mob), -0.72)
      // Render-only slide: a knockback moves the logic position at once, the body slides there over about 0.18 s
      let f = feel.get(mob)
      if (!f) feel.set(mob, (f = { x: mob.x, z: mob.z, sx: 0, sz: 0, until: 0, fall: 0, hp: mob.hp, loss: 0, lossAt: -9, force: 3, lift: 1.1 }))
      // what the last blow took, kept until the next one: a far body is not posed every frame
      if (mob.hp < f.hp) { f.loss = f.hp - mob.hp; f.lossAt = t }
      f.hp = mob.hp
      if (Math.hypot(mob.x - f.x, mob.z - f.z) > 0.3 + 2 * mob.speed * dt) {
        f.sx += f.x - mob.x
        f.sz += f.z - mob.z
      }
      f.x = mob.x
      f.z = mob.z
      const decay = Math.exp(-dt * 22)
      f.sx *= decay
      f.sz *= decay
      drawAt.x = mob.x + f.sx
      drawAt.z = mob.z + f.sz
      const sp = SPECIES[mob.name],
        near = dist(mob, j) < 45
      let heard = voice.get(mob)
      if (!heard) voice.set(mob, (heard = { wind: 0, dash: -1, action: 0 }))
      if (sp?.kit?.worn?.includes('Drum')) drumNear = Math.min(drumNear, dist(mob, j))
      let tellY = 1.24
      if (sp?.creature || isCritter(mob.name)) {
        // 0.18 creature: drawn by its own skinned model, or not at all while that loads
        const d01 = dash01(mob),
          wind01 = mob.wind > 0 ? clamp(1 - mob.wind / (mob.windMax || 1)) : -1,
          [pitch, roll] = mob.y === undefined ? lean(drawAt, h, mob.yaw, RIGS[sp?.model ?? '']?.reach || undefined) : [0, 0]
        const drawn = beast(mob, sp, drawAt, h, mob.yaw, dt, {
          speed: mob.speed,
          wind01,
          dash01: d01,
          heavy: mob.heavy,
          hurt: mob.hurt / 0.26,
          hitDir: delta(mob.yaw, angle(mob, j)),
          stun: Math.max(0, mob.stun, mob.staggered),
          dead01: -1,
          deadAge: -1,
          pitch,
          roll,
          dist: dist(mob, j),
          leap: sp?.leap ?? 0,
          loose: s.deep.boss?.mob === mob && s.deep.boss.act === 'sweep',
        }, Infinity) // a live foe always has a body: the pack budget bounds them, the cap is for corpses
        // Voice: a tell as the wind-up starts, a cry as the lunge lands
        const cue = CUES[isCritter(mob.name) ? mob.name : sp!.model!]
        if (drawn && near && mob.wind > 0 && heard.wind <= 0) sound.play(cue.tell)
        if (drawn && near && d01 < 0 && heard.dash >= 0) sound.play(cue.impact)
        heard.wind = mob.wind
        heard.dash = d01
        if (!drawn) continue
        tellY = sp?.tellY ?? 0.7
      } else {
        // Knockdown (a kd hit or a poise break): it topples, lies for the stun and gets up as the stun ends
        const rem = s.time < (mob.slam ?? 0) && Math.max(mob.staggered, mob.stun) <= 0.9 ? 0 : Math.max(mob.staggered, mob.stun > 0.9 ? mob.stun : 0)
        if (rem > 0.05) {
          if (f.until <= t) {
            f.fall = fallOf({ yaw: mob.yaw, knockDir: angle(j, mob), hitZone: mob.hitZone } as Body)
            const hurt = t - f.lossAt < 0.25 // felled by a wound, not by a parry or a broken stance
            f.force = (hurt ? 3 : 2.2) * (mob.boss ? 0.7 : 1)
            f.lift = hurt ? 1.1 : 0.8
          }
          f.until = Math.max(f.until, t + rem)
        }
        const down = Math.max(0, f.until - t)
        const body = npc(drawAt, down > 0 ? lieHeight(s, mob, f.fall) : h, mob.yaw, mob.speed, mob.action, true, mob.index, dt, t, {
          key: 'm' + mob.index,
          weapon: armOf(mob.name, mob.index, mob.boss, mob.name === 'Cage Shade'),
          elite: !!sp?.elite,
          crest: !!sp?.elite,
          kit: sp?.kit,
          aim: sp?.kit?.aim ? (mob.wind > 0 ? clamp(1 - mob.wind / (mob.windMax || 1)) : clamp(mob.action)) : 0,
          down,
          fall: f.fall,
          force: f.force,
          lift: f.lift,
          flinch: 0.9 + clamp((t - f.lossAt < 0.3 ? f.loss : 0) / 45) * 1.3,
          boss: mob.boss,
          tint: mob.tint,
          size: mob.size,
          calm: s.packs.idle.includes(mob),
          hurt: mob.hurt,
          wind: mob.wind,
          shade: mob.name === 'Cage Shade' && !(mob.boss && mob.script),
          warden: mob.boss && mob.script ? s.j.cave : undefined,
          stun: mob.staggered,
          heavy: mob.heavy,
          zone: sp?.kit?.aim ? 'thrust' : mob.zone, // a missile weapon comes up level on the thrust arc (render only)
          // Close foes show the side they cover, so the HUD's guard arc has a body to match
          guardZone: mob.guard ?? undefined,
          guarding: !!mob.guard && mob.hp > 0 && mob.wind <= 0 && mob.stun <= 0 && mob.staggered <= 0 && dist(mob, s.j) < 4.5,
          hitZone: mob.hitZone,
          blockFx: mob.blockFx,
          move: mob.hop ? { id: mob.hop.id, k: clamp((s.time - mob.hop.t0) / mob.hop.dur), side: mob.hop.side }
            : s.time < (mob.slam ?? 0) && down <= 0 ? { id: 'pinned', k: clamp(1 - (mob.slam! - s.time) / 0.9) } : undefined, // the wall slam
        })
        body.root.rotation.z = 0
        // A missile weapon loosing: the crossbow's thunk or the matchlock's report
        if (sp?.kit?.aim && near && mob.action > heard.action + 0.5) sound.play(sp.kit.muzzle ? 'report' : 'thunk')
        heard.action = mob.action
      }
      if (mob.rank)
        ring('rank-' + mob.rank, RANK_COLOR[mob.rank], s, mob, h + 0.06, 0.85 * (mob.size ?? 1) * (sp?.creature || isCritter(mob.name) ? 1.25 : 1))
      if (mob.wind > 0) {
        light(mob, h + tellY, mob.heavy ? 2.1 : 1.25, mob.heavy ? 0xff2218 : 0xffbe42, 0.45)
        const danger = reuse(
          'warning',
          () =>
            new T.Mesh(
              new T.RingGeometry(0.91, 1, 38, 1, 0, Math.PI * 2),
              new T.MeshBasicMaterial({
                color: 0xff3a14, // laid over the ground, not added to it: added light is lost on sand
                side: T.DoubleSide,
                transparent: true,
                opacity: 0.9,
                depthWrite: false,
              }),
            ),
          mob,
          h + 0.059,
          0,
          ringRadius(mob.name, mob.heavy),
        )
        danger.rotation.x = -Math.PI / 2
      }
    }
    // Announced blasts, above ground and below: one pooled pass, a fill that grows to the deadline (depths/fx-telegraph.ts)
    const warn = reuse('telegraph', () => {
      const pass = telegraphs()
      pass.mesh.userData.pass = pass
      return pass.mesh
    }, { x: 0, z: 0 }).userData.pass as Telegraphs
    const under = s.delve?.dungeon,
      ground0 = (p: Point) => (s.diving ? s.y - 0.5 : under ? under.floor(p) : Math.max(s.floor(p), -0.72) + 0.06) // open ground ripples above its own height
    warn.begin()
    for (const z of c.hazards as (Hazard & { shape?: Shape })[])
      warn.add(z.shape ?? { kind: 'circle', x: z.x, z: z.z, r: z.r, arm: z.total, share: 0 }, z.total - z.left, ground0)
    warn.end()
    c.bodyCap = fast ? 4 : 8
    lie(s, c, dt, t)
    // The Old Tooth once its chain breaks: the death clip is the breaking, then it swims off
    const free = s.deep.boss
    if (free?.act === 'freed') {
      const breaking = free.t < 3.1
      beast(free.mob, SPECIES[free.mob.name], free, free.y, free.yaw, dt, { speed: 6, wind01: -1, dash01: -1, heavy: false, hurt: 0, hitDir: 0, stun: 0, dead01: breaking ? clamp(free.t / 0.6) : -1, deadAge: breaking ? free.t : -1, pitch: 0, roll: 0, dist: dist(free, j), leap: 0, loose: !breaking }, Infinity)
    }
    sound.drum(s.paused ? 0 : clamp((32 - drumNear) / 20))
    // Creature actors nobody claimed this frame go back to their pool; with none drawn for 10 s the pools are disposed
    for (const [o, x] of beasts)
      if (!beastSeen.has(o)) {
        x.root.visible = false
        beasts.delete(o)
        const list = spare.get(x.meta.file)
        if (list) list.push(x)
        else spare.set(x.meta.file, [x])
      }
    beastSeen.clear()
    beastIdle = beasts.size ? 0 : beastIdle + dt
    if (beastIdle > 10 && made.size) {
      spare.forEach((list) => list.forEach((x) => x.dispose()))
      spare.clear()
      made.clear()
    }
    if (c.shield > 0) {
      light(j, s.y + 1.2, 4, 0xffb537, 0.27)
      ring('ward', 0x8fe6ff, s, j, s.y + 0.07, 0.8 + 0.05 * Math.sin(t * 5))
    }
    if (c.vision > 0) {
      const dest = target(j)
      if (dest) {
        const length = Math.min(60, dist(j, dest))
        for (let d = 1; d < length; d += 1.41) {
          const point = step(j, angle(j, dest), d)
          light(point, Math.max(0.41, s.floor(point) + 0.24), 0.46 + Math.sin(t * 2 - d) * 0.14, 0x6bfffb)
        }
      }
    }
    models.forEach((pool, key) => {
      for (let i = used.get(key) ?? 0; i < pool.length; i++) pool[i].visible = false
    })
    ships.forEach((pool, kind) => {
      for (let k = shipUse.get(kind) ?? 0; k < pool.length; k++) pool[k].visible = false
    })
    for (const [id, slot] of cast)
      if (slot.used !== frame) {
        slot.act.root.visible = false
        if (id.startsWith('allyres')) continue
        bench[id.startsWith('foe') ? 'foe' : 'ally'].push(slot.act)
        cast.delete(id)
      }
    if (lite) {
      fullBuilds(troops, below ? 2 : FULL_SOLDIERS) // a sealed hall's wave must stay inside the triangle budget
      for (const o of troops) o.skin.geometry = o.on ? o.full : lite
    }
  }
}
const FAR_BODY = 16
const farCuts = new WeakMap<T.BufferGeometry, T.BufferGeometry>()
/** The same vertex buffers (skin, paint zones and all) under fewer triangles. Borders stay put, or the body shows holes */
function farCut(full: T.BufferGeometry) {
  let g = farCuts.get(full)
  if (!g) {
    g = new T.BufferGeometry()
    for (const [name, attribute] of Object.entries(full.attributes)) g.setAttribute(name, attribute)
    g.setIndex(full.index)
    // asks for a tenth; the locked borders hold it at about half (53k to 29k measured), good enough without a second mesh
    lighten(g, 0.1, ['LockBorder'])
    farCuts.set(full, g)
  }
  return g
}
type Dressed = { away: number; boss: boolean; dead: boolean; on: boolean }
export const FULL_SOLDIERS = 4
/** Sets `on` for who wears the full build: bosses and the nearest FULL_SOLDIERS, within 27 m (25 to come back). The living come first,
 *  and one already in it counts a metre nearer, or two near equals would swap builds every frame */
export function fullBuilds(list: Dressed[], most = FULL_SOLDIERS) {
  const score = (o: Dressed) => o.away - (o.on ? 1 : 0) + (o.dead ? 100 : 0)
  let worn = 0
  for (const o of [...list].sort((a, b) => score(a) - score(b))) o.on = o.away <= (o.on ? 27 : 25) && (o.boss || worn++ < most)
}
const RANK_COLOR: Record<Rank, number> = { champion: 0x5a9bff, leader: 0xffc94a, unique: 0xd873ff }
const seaColor = (isSea: boolean) => (isSea ? 0x39eee3 : 0xfac862)

import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { fieldLit, glow } from './depths/light'
import { peltGrain, soften } from './materials'
import { animRate, flash, gaitScale, jawOpen, leapLift, locoClip, Motion, runAt, scrubTime, topple, type AttackTiming, type Loco, type MotionIn } from './creature-anim'
import { legsOf, mirrored, plantLegs, RIGS, sampleLegs, turnBone, type Leg, type RigSpec } from './creature-rig'

// 0.18 creature runtime (SPEC 5): one skinned GLB per model (public/creatures, written by T1's forge), loaded lazily on first request on
// the gear-visual.ts requestForged pattern, never in the boot loader. The sidecar /creatures/creatures.json holds stride, attack timing
// and the bones the overlays move.
export type CreatureMeta = {
  file: string
  lod: string
  height: number
  stride: { walk: number; run: number }
  attack: (NonNullable<AttackTiming> & { travel?: number; peak?: number }) | null
  bones: { root: string; head: string; neck: string; spine: string[]; jaw: string | null }
}
export type CreatureModel = { scene: T.Group; clips: T.AnimationClip[]; meta: CreatureMeta }
export type CreaturePose = {
  speed: number // m/s, from mob.speed (combat sets it in a dash and a circle)
  wind01: number // 0 -> 1 through the wind-up, -1 when not winding
  dash01: number // 0 -> 1 through the lunge, -1 when not dashing (bestiary dash01)
  heavy: boolean
  hurt: number // hit flash 0..1
  hitDir: number // where the last hit came from, in the creature's frame (0 ahead, +PI/2 its right)
  stun: number
  dead01: number // -1 alive, else 0 -> 1 over the 0.6 s fall
  deadAge: number // seconds since death (death clip time), -1 alive
  pitch: number // ground slope along its heading and across it (rad)
  roll: number
  dist: number // to the player, for the update rate and shadows
  leap: number // m at the top of a dash
  loose?: boolean // what it drags is off it (the Old Tooth's bell, on a sweep and once free)
}

// shortcut: a failed model is retried only after this long (the requestForged rule); add backoff if files ever go missing in production
const RETRY_MS = 30_000
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
type Entry = CreatureModel | 'loading' | { failedAt: number }
// Coat and hide up close: the skins are painted at a hand's width per texel, so a combed-fur or leather scan rides on them
const FURRED = /alano|hog|jaguar|oldtooth/, SCALED = /crocodile/
const pelts = new Map<string, T.Texture>()
function pelt(name: string) {
  let t = pelts.get(name)
  if (!t) {
    t = new T.TextureLoader().load(`/textures/${name}.jpg`)
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 8
    if (!name.endsWith('-normal')) t.colorSpace = T.SRGBColorSpace
    t.userData.sharedAsset = true
    pelts.set(name, t)
  }
  return t
}
const cache = new Map<string, Entry>()
let sidecar: Record<string, CreatureMeta> | 'loading' | undefined,
  sidecarFailedAt = -Infinity

function meta(): Record<string, CreatureMeta> | 'loading' | 'failed' {
  if (sidecar) return sidecar
  if (performance.now() - sidecarFailedAt < RETRY_MS) return 'failed'
  sidecar = 'loading'
  fetch('/creatures/creatures.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`creatures.json ${r.status}`))))
    .then(
      (j: Record<string, CreatureMeta>) => (sidecar = j),
      () => {
        sidecar = undefined
        sidecarFailedAt = performance.now()
      },
    )
  return 'loading'
}

// The cached model of a creature id (a key in creatures.json), requesting it when absent; lod = the compact build's -lod file
export function requestCreature(id: string, lod: boolean): CreatureModel | 'loading' | 'failed' {
  const key = id + (lod ? '-lod' : ''),
    c = cache.get(key)
  if (c === 'loading' || (c && 'scene' in c)) return c
  if (c && performance.now() - c.failedAt < RETRY_MS) return 'failed'
  const all = meta()
  if (all === 'loading' || all === 'failed') return all
  const m = all[id]
  if (!m) return 'failed'
  cache.set(key, 'loading')
  loader.loadAsync(`/creatures/${lod ? m.lod : m.file}`).then(
    (g) => {
      // Bounds once on the source (clones copy them): the bind pose with a 1.3x margin, so frustum culling stays on while it moves
      g.scene.updateMatrixWorld(true)
      g.scene.traverse((o) => {
        if (o instanceof T.SkinnedMesh) {
          o.skeleton.update()
          o.computeBoundingSphere()
          o.boundingSphere!.radius *= 1.3
          o.receiveShadow = true
          if (!lod) soften(o.geometry)
        }
      })
      cache.set(key, { scene: g.scene, clips: g.animations, meta: m })
    },
    () => cache.set(key, { failedAt: performance.now() }),
  )
  return 'loading'
}

const QA = new T.Quaternion(),
  AX = new T.Vector3()
// The hit clip laid over whatever is playing, once per model
const flinches = new WeakMap<T.AnimationClip, T.AnimationClip>()
let born = 0
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export class CreatureActor {
  readonly root = new T.Group()
  private tilt = new T.Group()
  private flex = new T.Group() // the body's own lean, crouch and knocks, over feet that stay put
  private body: T.Object3D
  private mesh: T.SkinnedMesh | undefined
  private bell: T.SkinnedMesh | undefined // the Old Tooth's, with its chain
  private material: T.MeshStandardMaterial | undefined
  private mixer: T.AnimationMixer
  private actions = new Map<string, T.AnimationAction>()
  private current: T.AnimationAction | undefined
  private loco: Loco = 'idle'
  private bones: { head?: T.Object3D; neck?: T.Object3D; jaw?: T.Object3D; spine: T.Object3D[] }
  private hips: T.Object3D | undefined
  private tail: T.Object3D[] = []
  private legs: Leg[] = []
  private moved: T.Object3D[] = [] // every bone the overlay turns, and its clip pose
  private keep: T.Quaternion[] = []
  private saved = false
  private flinch: T.AnimationAction | undefined
  private motion!: Motion
  private input = {} as CreaturePose & MotionIn
  private motionTime = 0
  readonly spec: RigSpec | undefined
  private seen = true // drawn last frame (onBeforeRender), for animRate's off-screen rule
  private tick = 0
  private acc = 0
  private lastDash = -1
  private recover = false
  private frozen = false
  private baseColor = new T.Color()
  readonly meta: CreatureMeta

  constructor(model: CreatureModel) {
    this.meta = model.meta
    this.body = cloneSkinned(model.scene)
    this.body.rotation.y = Math.PI // the forge exports face +Z; the game's figures face -Z
    this.flex.add(this.body)
    this.tilt.add(this.flex)
    this.root.add(this.tilt)
    this.body.traverse((o) => {
      if (o instanceof T.SkinnedMesh && o.name === 'bell') this.bell = o
      else if (o instanceof T.SkinnedMesh) {
        this.mesh = o
        // One material per actor for the hurt flash; textures stay shared
        o.material = this.material = fieldLit((o.material as T.MeshStandardMaterial).clone())
        const file = model.meta.file, furred = FURRED.test(file)
        if (o.geometry.userData.softened && (furred || SCALED.test(file))) { // softened = the full build; phones load the lod and keep it plain
          // the file's own units: quantized meshes are not in metres, so the tile is a share of the body's length
          o.geometry.boundingBox ?? o.geometry.computeBoundingBox()
          const size = o.geometry.boundingBox!.getSize(new T.Vector3()), long = Math.max(size.x, size.y, size.z)
          if (this.material.map) this.material.map.anisotropy = 8
          peltGrain(this.material, pelt(furred ? 'fur' : 'hide'), pelt(furred ? 'fur-normal' : 'hide-normal'), { scale: +((furred ? 6 : 1.6) / long).toPrecision(3), depth: furred ? 0.8 : 2, relief: furred ? 0.6 : 2.4, coat: furred })
        }
        this.baseColor.copy(this.material.color)
        o.onBeforeRender = () => {
          this.seen = true
        }
      }
    })
    const b = model.meta.bones,
      find = (n: string | null | undefined) => (n ? this.body.getObjectByName(n) : undefined)
    this.hips = find(b.root)
    this.spec = RIGS[model.meta.file.replace('.glb', '')]
    this.bones = { head: find(b.head), neck: find(b.neck), jaw: find(b.jaw), spine: b.spine.map(find).filter((o): o is T.Object3D => !!o && o !== this.hips) }
    this.tail = (this.spec?.tail ?? []).map((n) => this.body.getObjectByName(n)).filter((o): o is T.Object3D => !!o)
    this.legs = legsOf(this.body, this.spec, this.tilt)
    const { head, neck, jaw, spine } = this.bones
    this.moved = [...new Set([...spine, ...this.tail, ...this.legs.flatMap((l) => [l.a, l.b, l.c]), head, neck, jaw].filter((o): o is T.Object3D => !!o))]
    this.keep = this.moved.map((o) => o.quaternion.clone())
    this.mixer = new T.AnimationMixer(this.body)
    for (const clip of model.clips) this.actions.set(clip.name, this.mixer.clipAction(clip))
    const falls = this.actions.get('death')
    if (falls && this.spec && !this.spec.swim) this.actions.set('death-other', this.mixer.clipAction(mirrored(model.scene, falls.getClip())))
    const hit = model.clips.find((c) => c.name === 'hit')
    if (hit) {
      let add = flinches.get(hit)
      if (!add) flinches.set(hit, (add = T.AnimationUtils.makeClipAdditive(hit.clone())))
      this.flinch = this.mixer.clipAction(add).setLoop(T.LoopOnce, 1)
    }
    this.newMotion()
    this.fade('idle')
  }

  // Old Tusker reuses the hog: a scale and a darker tint per call, as the pool hands the same actor to either
  private readonly hue = new T.Color()
  // hue: a ranked roaming foe's colour. The hog's coat is near black, so a colour needs lifting to show on it
  look(scale: number, tint: number, hue?: number, lift = 1) {
    this.root.scale.setScalar(scale)
    this.material?.color.copy(this.baseColor).multiplyScalar(hue === undefined ? tint : lift)
    if (hue !== undefined) this.material?.color.multiply(this.hue.setHex(hue))
  }

  // Handed to a new mob or body from the pool: alive, standing, idle
  reset() {
    this.frozen = this.recover = false
    this.lastDash = -1
    this.loco = 'idle'
    this.tilt.rotation.set(0, 0, 0)
    this.flex.position.set(0, 0, 0)
    this.flex.rotation.set(0, 0, 0)
    this.mixer.stopAllAction()
    this.saved = false
    this.current = undefined
    this.newMotion()
    this.fade('idle')
  }

  private newMotion() {
    for (const l of this.legs) (l.held = false), (l.w = 0)
    this.motion = new Motion({ height: this.meta.height, swim: !!this.spec?.swim, knockable: this.actions.has('death') && !this.actions.has('stun'), seed: (born++ * 1.618) % 7, crouch: this.actions.has('attack') ? 0.6 : 1 })
  }

  private fade(name: string, time = -1) {
    const next = this.actions.get(name)
    if (!next) return undefined
    if (next !== this.current) {
      next.reset().play()
      if (time >= 0) next.time = time
      if (this.current) this.current.crossFadeTo(next, 0.2, false)
      this.current = next
    }
    return next
  }

  pose(dt: number, p: CreaturePose, castShadow: boolean) {
    if (this.mesh) this.mesh.castShadow = castShadow
    if (this.bell) this.bell.visible = !p.loose
    this.material?.emissive.setRGB(...flash(p.hurt, p.wind01, p.heavy, p.dead01 >= 0))
    if (this.root.position.y < -1.5) this.material?.emissive.multiplyScalar(0.18) // the dim water would let it bleach the whole animal
    this.tilt.rotation.x += (p.pitch - this.tilt.rotation.x) * clamp01(dt * 8)
    this.tilt.rotation.z = p.dead01 >= 0 && !this.actions.has('death') ? topple(p.dead01) : this.tilt.rotation.z + (p.roll - this.tilt.rotation.z) * clamp01(dt * 8)
    this.root.position.y += leapLift(p.dash01, p.leap, (this.meta.attack?.peak ?? 0) * this.root.scale.y)
    if (this.frozen) return
    const rate = animRate(p.dist, this.seen)
    this.seen = false
    this.acc += dt
    this.tick++
    const dead = p.dead01 >= 0
    if (!dead && (rate === 0 || (rate < 1 && this.tick % 2))) return
    const step = Math.min(this.acc, 0.1)
    this.acc = 0
    // The mixer only writes a bone whose value changed, so what was laid over the last pose comes off first
    if (this.saved) for (let i = 0; i < this.moved.length; i++) this.moved[i].quaternion.copy(this.keep[i])
    const at = this.root.position,
      // One object, refilled: a pose allocates nothing
      m = this.motion.step(Object.assign(this.input, p, { dt: step, x: at.x, y: at.y, z: at.z, yaw: -this.root.rotation.y }))
    if (m.hit) this.flinch?.reset().setEffectiveWeight(m.hit > 1 ? 1 : 0.7).play()
    this.clips(p, m, dead)
    this.mixer.update(step)
    for (let i = 0; i < this.moved.length; i++) this.keep[i].copy(this.moved[i].quaternion)
    this.saved = true
    this.overlay(step, p, m, dead)
    const death = this.actions.get('death')
    if (dead && (death ? p.deadAge >= death.getClip().duration + 0.2 : p.dead01 >= 1)) this.frozen = true
  }

  // Which clip plays, and how fast
  private clips(p: CreaturePose, m: Motion, dead: boolean) {
    // The death clip rolls to one side: its mirror image drops the beast away from a blow from the other
    const other = !!this.spec && m.side !== this.spec.falls && this.actions.has('death-other'),
      death = dead ? this.fade(other ? 'death-other' : 'death') : undefined
    if (death) {
      // Once, clamped on its last frame
      death.setLoop(T.LoopOnce, 1)
      death.clampWhenFinished = true
      death.timeScale = 1
      this.recover = false
      return
    }
    if (dead) return // no death clip: the topple above
    const attack = this.actions.get('attack'),
      timing = this.meta.attack,
      striking = p.dash01 >= 0 || p.wind01 >= 0
    if (this.lastDash >= 0 && p.dash01 < 0) this.recover = !!attack && this.current === attack
    this.lastDash = p.dash01
    // Clips only the Old Tooth has: the long charge and lying stunned
    const long = p.stun > 0.65 ? this.fade('stun') : p.dash01 >= 0 ? this.fade('charge') : undefined
    if (long) {
      this.recover = false
      long.timeScale = 1
    } else if (attack && timing && striking) {
      // Scrubbed, never time-compressed: the bite frame lands on the frame combat deals the damage
      this.fade('attack')
      attack.timeScale = 0
      attack.time = scrubTime(timing, attack.getClip().duration, p.wind01, p.dash01)
      this.recover = false
    } else if (this.recover && attack && attack.time < attack.getClip().duration - 0.01 && p.stun <= 0) {
      attack.timeScale = 1 // the recovery after the bite plays out at clip speed
      attack.setLoop(T.LoopOnce, 1)
      attack.clampWhenFinished = true
    } else {
      this.recover = false
      // Timed to the ground it really covers; a turn on the spot still steps
      const scale = this.root.scale.x,
        round = Math.abs(m.turn) > 1.2 ? Math.abs(m.turn) * (this.spec?.reach ?? 0) * 0.6 * scale : 0,
        speed = Math.max(Math.abs(m.vf), round),
        up = runAt(this.meta.stride, scale)
      this.loco = locoClip(this.loco, speed, up, up * 0.86)
      const a = this.fade(this.loco)
      if (a) {
        a.setLoop(T.LoopRepeat, Infinity)
        a.timeScale = this.loco === 'idle' ? 1 : gaitScale(speed, this.meta.stride[this.loco] * scale) * (m.vf < -0.15 ? -1 : 1)
      }
    }
  }

  // Lean, bend, flinch, look and planted feet, over what the clip posed
  private overlay(dt: number, p: CreaturePose, m: Motion, dead: boolean) {
    const { head, neck, jaw, spine } = this.bones,
      h = this.meta.height,
      f = this.flex,
      plant = this.legs.length > 0 && !dead && p.dash01 < 0 && p.dist < 25
    this.motionTime += dt
    f.position.set(0, 0, 0)
    f.rotation.set(0, 0, 0)
    f.scale.set(1, 1, 1)
    if (plant) {
      this.tilt.updateWorldMatrix(true, true)
      sampleLegs(this.legs)
    } else for (const l of this.legs) (l.held = false), (l.w = 0)
    f.position.set(m.x * h, m.y * h, m.z * h)
    // The hog has no waiting clip either: it paws the sand, then throws its head with a snort, its flanks heaving
    const wait = !this.actions.has('attack') && !dead ? m.waiting : 0,
      beat = (this.motionTime + m.kind.seed) % 3.4,
      scrape = wait * clamp01((1.5 - beat) * 4) * clamp01(beat * 4),
      fling = beat > 1.8 && beat < 2.6 ? wait * Math.sin(((beat - 1.8) / 0.8) * Math.PI) : 0,
      heave = wait * Math.sin(this.motionTime * 5.5)
    f.rotation.set(m.pitch + 0.1 * fling, -m.yaw, -m.roll, 'YXZ')
    f.scale.set(1 + 0.05 * heave, 1 + 0.03 * heave, 1)
    f.updateWorldMatrix(true, true)
    const front = neck && neck !== head ? [...spine, neck] : spine
    for (const b of front) turnBone(b, f, 0, 1, 0, -m.bend / front.length)
    // The hog has no attack clip: the head drops in the tell and tosses up as the tusks land
    const noClip = !this.actions.has('attack'),
      toss = noClip && p.dash01 >= 0 ? -0.7 * Math.sin(Math.PI * clamp01((p.dash01 - 0.55) / 0.45)) : 0,
      dip = m.dip + toss + 0.45 * scrape - 0.9 * fling + (noClip && p.wind01 >= 0 ? 0.25 * p.wind01 : 0) + (dead && !this.spec?.onBack ? 0.25 * clamp01(p.deadAge) : 0) // belly up, a drooped head would dig in
    const shake = 0.35 * fling * Math.sin(this.motionTime * 24)
    if (head && head !== this.hips) {
      if (neck !== head) {
        turnBone(neck, f, 0, 1, 0, -m.head * 0.45)
        turnBone(neck, f, 1, 0, 0, -dip * 0.55)
      }
      turnBone(head, f, 0, 1, 0, -m.head * 0.6 + shake)
      turnBone(head, f, 1, 0, 0, -dip * 0.5)
    }
    turnBone(jaw, f, 1, 0, 0, -(dead ? 0.22 : jawOpen(p.wind01, p.dash01)))
    // The tail lags behind a turn; a swimmer's body beats as fast as it goes
    const n = this.tail.length,
      wave = this.spec?.swim && !dead ? (0.05 + 0.025 * Math.min(5, Math.abs(m.vf))) * (n > 8 ? 0.7 : 1) : 0
    for (let i = 0; i < n; i++) turnBone(this.tail[i], f, 0, 1, 0, (-m.tail * 1.4) / n + wave * Math.sin(m.phase - i * (n > 8 ? 0.6 : 0.85)) * ((i + 1) / n))
    if (plant) {
      f.updateWorldMatrix(true, true)
      const dig = Math.max(noClip ? m.crouch : 0, scrape),
        paw = dig > 0.05 ? { k: dig, t: this.motionTime, back: AX.set(0, 0, 1).applyQuaternion(f.getWorldQuaternion(QA)) } : undefined
      plantLegs(this.legs, this.tilt, h, dt, true, paw)
    }
  }

  dispose() {
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.body)
    this.material?.dispose()
    this.bell?.skeleton.dispose()
    this.mesh?.skeleton.dispose() // each SkeletonUtils clone owns a skeleton and its bone texture
    this.root.removeFromParent()
  }
}

// 0.28 foe dressing: one shader hook for the wind-up rim, the ghost of a shade and a warden's carved stone. All of it is uniforms,
// so a pooled actor changes its look without a recompile, and at zero a material draws as it did before
export type FoeSkin = {
  uHot: { value: number } // wind-up: 1, a heavy blow 1.35
  uRim: { value: T.Vector4 } // colour and strength of the standing rim
  uStone: { value: T.Vector4 } // colour and share of the stone or bronze laid over the texture
  uEmber: { value: T.Vector4 } // glowing cracks
  uGhost: { value: number }
  uShade: { value: number } // 1: a Cage Shade, a dark rag of a ghost torn off below the waist
  uFloor: { value: number } // world height of the feet (a ghost fades there)
  uKey: { value: number } // underground: a warm fill from the camera's side, so a foe reads as a solid body and not an outline
  uTime: { value: number }
}
const skins = new WeakMap<T.Material, FoeSkin>()
export function foeSkin(m: T.MeshStandardMaterial): FoeSkin {
  let u = skins.get(m)
  if (u) return u
  skins.set(m, (u = { uHot: { value: 0 }, uRim: { value: new T.Vector4(0, 0, 0, 0) }, uStone: { value: new T.Vector4(0, 0, 0, 0) }, uEmber: { value: new T.Vector4(0, 0, 0, 0) }, uGhost: { value: 0 }, uShade: { value: 0 }, uFloor: { value: 0 }, uKey: { value: 0 }, uTime: { value: 0 } }))
  const before = m.onBeforeCompile,
    key = m.customProgramCacheKey.call(m) // read first: the default key is the hook's own source
  m.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer)
    Object.assign(shader.uniforms, u)
    shader.vertexShader =
      'varying vec3 vFoe;\nvarying float vFoeY;\n' +
      shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvFoe = position;\n\tvFoeY = (modelMatrix * vec4(transformed, 1.0)).y;')
    shader.fragmentShader =
      FOE_PARS +
      shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + FOE_STONE)
        .replace('#include <opaque_fragment>', NEAR_FADE + FOE_LIGHT + '\n#include <opaque_fragment>')
  }
  m.customProgramCacheKey = () => key + '|foe2'
  m.needsUpdate = true
  return u
}
const FOE_NOISE = `float foeHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float foeNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 o = vec2(1.0, 0.0);
  return mix(mix(mix(foeHash(i), foeHash(i + o.xyy), f.x), mix(foeHash(i + o.yxy), foeHash(i + o.xxy), f.x), f.y),
    mix(mix(foeHash(i + o.yyx), foeHash(i + o.xyx), f.x), mix(foeHash(i + o.yxx), foeHash(i + o.xxx), f.x), f.y), f.z);
}
`
const FOE_PARS = `uniform float uHot, uGhost, uShade, uFloor, uKey, uTime;
uniform vec4 uRim, uStone, uEmber;
varying vec3 vFoe;
varying float vFoeY;
` + FOE_NOISE
// The stone keeps the texture's own light and dark, so armour, straps and faces still read under it
const FOE_STONE = `if (uStone.a > 0.0) {
  float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  float grain = foeNoise(vFoe * 9.0) * 0.6 + foeNoise(vFoe * 27.0) * 0.4;
  diffuseColor.rgb = mix(diffuseColor.rgb, uStone.rgb * (0.55 + l * 4.0) * (0.62 + 0.76 * grain), uStone.a);
}`
const FOE_LIGHT = `{
  float fr = 1.0 - saturate(abs(dot(normal, normalize(vViewPosition))));
  if (uGhost > 0.0) {
    float wisp = foeNoise(vFoe * 5.0 + vec3(0.0, -uTime * 0.9, 0.0));
    float inner = foeNoise(vFoe * 11.0 + vec3(uTime * 0.3, -uTime * 1.4, 0.0));
    vec3 body = outgoingLight * 0.3 + diffuseColor.rgb * 0.14 + vec3(0.018, 0.008, 0.055) + vec3(0.2, 0.08, 0.55) * smoothstep(0.52, 0.86, inner) * 0.6;
    outgoingLight = body + vec3(0.46, 0.22, 1.0) * (pow(fr, 1.8) * 1.5);
    float a = clamp(0.5 + pow(fr, 1.5) * 0.55 + smoothstep(0.55, 0.85, inner) * 0.18, 0.0, 1.0) * smoothstep(0.05, 0.9, vFoeY - uFloor + (wisp - 0.5) * 0.75);
    if (uShade > 0.5) {
      // darker and thinner than the warden's half-ghost, and in rags from the waist down (shadeParts' smoke takes over)
      float far = smoothstep(6.0, 13.0, length(vViewPosition)); // the gloom would swallow a dark ghost: its edge brightens with distance
      outgoingLight = diffuseColor.rgb * 0.04 + vec3(0.004, 0.005, 0.012) + vec3(0.04, 0.045, 0.1) * smoothstep(0.55, 0.85, inner) + vec3(0.26, 0.34, 0.6) * pow(fr, 2.1 - far * 0.7) * (1.0 + far * 1.4);
      float rag = foeNoise(vec3(vFoe.x * 17.0, vFoe.y * 3.5 - uTime * 0.8, vFoe.z * 17.0));
      a = mix(0.34 + far * 0.2 + pow(fr, 1.6) * 0.3 + smoothstep(0.55, 0.85, inner) * 0.12, 0.85, min(uHot, 1.0)) * smoothstep(-0.05, 0.05, vFoeY - uFloor - 0.62 - rag * 0.6);
    }
    diffuseColor.a *= mix(1.0, a, uGhost);
    if (diffuseColor.a < 0.02) discard; // or the unseen legs would still hide the smoke behind them
  }
  // the texture itself lit from the front; the rim only where the body turns away (a lower power washes low-poly faces into glass)
  outgoingLight += diffuseColor.rgb * vec3(1.0, 0.84, 0.66) * (uKey * (1.0 - uGhost) * pow(1.0 - fr, 1.5));
  outgoingLight += uRim.rgb * (uRim.a * pow(1.0 - saturate(abs(dot(nonPerturbedNormal, normalize(vViewPosition)))), 4.0));
  if (uEmber.a > 0.0) {
    float n = foeNoise(vFoe * 8.0) * 0.7 + foeNoise(vFoe * 19.0) * 0.3;
    float crack = 1.0 - smoothstep(0.0, 0.045, abs(n - 0.5));
    outgoingLight += uEmber.rgb * (crack * uEmber.a * (0.75 + 0.25 * sin(uTime * 2.3 + vFoe.y * 7.0)));
  }
  // the wind-up: a hot edge and a warm lift of the texture itself, never a flat fill
  float smoothFr = 1.0 - saturate(abs(dot(nonPerturbedNormal, normalize(vViewPosition)))); // a bumped coat would break the edge into dots
  outgoingLight += (diffuseColor.rgb * vec3(0.22, 0.11, 0.04) + vec3(0.006, 0.002, 0.0) + vec3(1.0, 0.42, 0.04) * (pow(smoothFr, 3.0) * 1.5)) * uHot;
}`

// The boa's hide, repainted once over critters.ts's vertex colours: banded green-brown, a darker head, a dull belly
export function dressBoa(g: T.BufferGeometry) {
  if (g.userData.dressed) return
  g.userData.dressed = true
  g.computeBoundingBox()
  const at = g.getAttribute('position'),
    c = g.getAttribute('color'),
    front = g.boundingBox!.min.z
  for (let i = 0; i < at.count; i++) {
    const u = at.getZ(i) - front,
      band = Math.sin((u + Math.abs(at.getX(i)) * 0.7) * ((Math.PI * 2) / 0.3)) > 0.25,
      f = at.getY(i) < 0.025 ? [0.42, 0.38, 0.2] : u < 0.27 ? [0.22, 0.36, 0.12] : band ? [0.06, 0.045, 0.03] : [0.27, 0.44, 0.15]
    c.setXYZ(i, c.getX(i) * f[0], c.getY(i) * f[1], c.getZ(i) * f[2])
  }
  c.needsUpdate = true
}
// The dream ray as a mantle: tips swept down and curled forward, narrowed, the membrane dark toward the tips and its leading edge lit
const rays = new WeakMap<T.BufferGeometry, T.BufferGeometry>()
function rayWings(src: T.BufferGeometry) {
  let g = rays.get(src)
  if (g) return g
  rays.set(src, (g = src.clone()))
  const at = g.getAttribute('position'),
    c = g.getAttribute('color'),
    lead: number[] = [],
    bin = (x: number) => Math.round(Math.abs(x) * 8)
  for (let i = 0; i < at.count; i++) lead[bin(at.getX(i))] = Math.min(lead[bin(at.getX(i))] ?? 9, at.getZ(i))
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i),
      z = at.getZ(i),
      u = Math.min(1, Math.abs(x) / 2),
      edge = u > 0.2 && z - lead[bin(x)] < 0.09,
      d = 0.5 - 0.36 * u
    at.setXYZ(i, x * (1 - 0.14 * u * u), at.getY(i) - 0.55 * u * u, z * (1 - 0.3 * u) + 0.4 * u * u)
    if (edge) c.setXYZ(i, 0.12, 0.34, 0.42)
    else c.setXYZ(i, c.getX(i) * d * 0.7, c.getY(i) * d, c.getZ(i) * d)
  }
  g.computeVertexNormals()
  return g
}
// 0.28: what makes a Cage Shade more than a tinted soldier: pale eyes, and the smoke its torn legs trail into.
// One geometry and material for every shade, one draw call each
export function shadeParts(blob: T.Texture) {
  const time = { value: 0 }
  const eyeGeo = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([-0.045, 1.6, -0.21, 0.045, 1.6, -0.21], 3))
  const eyeMat = new T.PointsMaterial({ color: 0xd8f4ff, map: blob, size: 0.15, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, fog: false }) // the eyes are what reads across a hall
  // never smaller than 6 px, or they are lost past a few metres
  eyeMat.onBeforeCompile = (s, gl) => {
    T.PointsMaterial.prototype.onBeforeCompile.call(eyeMat, s, gl)
    s.vertexShader = s.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n\tgl_PointSize = max(gl_PointSize, 6.0);')
  }
  const smokeGeo = new T.CylinderGeometry(0.19, 0.34, 1.12, 20, 10, true).translate(0, 0.56, 0)
  const smokeMat = new T.ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: `uniform float uTime;
varying vec3 vP;
varying float vH, vFace;
void main() {
  vH = uv.y;
  float phase = modelMatrix[3].x + modelMatrix[3].z, low = 1.0 - uv.y;
  vec3 p = position;
  p.xz *= 1.0 + low * 0.3 * sin(atan(p.z, p.x) * 3.0 + uTime * 1.3 + phase);
  p.x += sin(uTime * 1.7 + p.y * 4.0 + phase) * low * 0.12;
  p.z += low * low * 0.22 + cos(uTime * 1.4 + p.y * 5.0 + phase) * low * 0.08; // trails behind (the face is toward -Z)
  vP = position;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vFace = abs(dot(normalize(normalMatrix * normal), normalize(mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `uniform float uTime;
varying vec3 vP;
varying float vH, vFace;
${FOE_NOISE}
void main() {
  float n = foeNoise(vec3(vP.x * 11.0, vP.y * 3.2 - uTime * 1.1, vP.z * 11.0)) * 0.7 + foeNoise(vP * 23.0 - vec3(0.0, uTime * 2.0, 0.0)) * 0.3;
  float a = smoothstep(0.34, 0.66, n + vH * 0.42 - 0.2) * smoothstep(0.02, 0.45, vH) * (1.0 - smoothstep(0.72, 1.0, vH)) * smoothstep(0.0, 0.6, vFace);
  gl_FragColor = vec4(mix(vec3(0.008, 0.008, 0.022), vec3(0.1, 0.12, 0.23), n * n), a * 0.92);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  })
  return {
    time,
    // eyes hang on the Head bone (in the figure's own coordinates, as the wardens' masks do), smoke on the figure
    dress(figure: T.Object3D) {
      const eyes = new T.Points(eyeGeo, eyeMat),
        smoke = new T.Mesh(smokeGeo, smokeMat)
      eyes.position.set(0, -HEAD_Y, -HEAD_Z)
      smoke.renderOrder = 1
      figure.getObjectByName('Head')!.add(eyes)
      figure.add(smoke)
      return { eyes, smoke }
    },
  }
}

// Foes that come right up to the lens are screen-door dithered away instead of filling a third of the picture
const NEAR_FADE = `{ float nd = length(vViewPosition); if (nd < 2.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > smoothstep(1.75, 2.0, nd)) discard; }
`
// The round shield every other foe carries: painted planks under an iron band, a brass rim with studs and a domed boss
export function shieldParts() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const ring = (r: number, width: number, style: string) => {
    g.strokeStyle = style
    g.lineWidth = width
    g.beginPath()
    g.arc(128, 128, r, 0, Math.PI * 2)
    g.stroke()
  }
  for (let i = 0; i < 7; i++) {
    g.fillStyle = ['#7d3522', '#8a3d27', '#6f2e1f'][i % 3]
    g.fillRect(i * 37, 0, 37, 256)
    g.fillStyle = '#2a140c'
    g.fillRect(i * 37, 0, 3, 256)
  }
  // grain, then scuffs down to the bare wood
  for (let i = 0; i < 420; i++) {
    g.fillStyle = i % 9 === 0 ? 'rgba(196,150,100,0.55)' : i % 2 ? 'rgba(30,10,5,0.28)' : 'rgba(255,190,140,0.12)'
    g.fillRect((i * 97.31) % 256, (i * 57.77) % 256, i % 9 === 0 ? 3 : 1.5, 8 + (i % 7) * 5)
  }
  g.fillStyle = 'rgba(226,184,106,0.85)'
  for (let i = 0; i < 8; i++) {
    g.save()
    g.translate(128, 128)
    g.rotate((i * Math.PI) / 4)
    g.beginPath()
    g.moveTo(-11, -46)
    g.lineTo(0, i % 2 ? -76 : -92)
    g.lineTo(11, -46)
    g.fill()
    g.restore()
  }
  ring(46, 8, '#d3a656')
  ring(100, 4, '#2a140c')
  ring(116, 24, '#4a4642')
  ring(105, 3, '#8d8579')
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    g.fillStyle = '#c9bfa8'
    g.beginPath()
    g.arc(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116, 5, 0, Math.PI * 2)
    g.fill()
  }
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  const faded = (m: T.MeshStandardMaterial) => {
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', NEAR_FADE + '#include <opaque_fragment>')
    }
    m.customProgramCacheKey = () => 'nearfade'
    return m
  }
  const studs = [new T.TorusGeometry(0.292, 0.026, 6, 24).toNonIndexed()]
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    studs.push(new T.OctahedronGeometry(0.036).translate(Math.cos(a) * 0.292, Math.sin(a) * 0.292, 0))
  }
  return {
    disc: new T.CylinderGeometry(0.275, 0.306, 0.054, 24).rotateX(Math.PI / 2),
    rim: mergeGeometries(studs)!,
    boss: new T.SphereGeometry(0.085, 14, 8).scale(1, 1, 0.8),
    face: faded(new T.MeshStandardMaterial({ map, roughness: 0.7, metalness: 0.15 })),
    brass: faded(new T.MeshStandardMaterial({ color: 0xc99a54, roughness: 0.42, metalness: 0.7 })),
  }
}
// The wardens' own pieces are painted, not flat: brush grain drawn along the height, carved ridges, glowing veins where the temple
// burns, and a light that climbs toward the tips of horns, antlers and crests (figure coordinates, so it starts above the shoulders)
function paintRegalia(m: T.MeshStandardMaterial, accent: number, vein: number) {
  const u = { uTip: { value: new T.Color(accent) }, uVein: { value: vein } }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = 'varying vec3 vR;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvR = position;')
    s.fragmentShader =
      'uniform vec3 uTip;\nuniform float uVein;\nvarying vec3 vR;\n' +
      FOE_NOISE +
      s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
  float paint = foeNoise(vR * vec3(26.0, 7.0, 26.0)) * 0.6 + foeNoise(vR * 47.0) * 0.4;
  float ridge = smoothstep(0.6, 0.98, sin(vR.y * 62.0 + foeNoise(vR * 9.0) * 6.0));
  diffuseColor.rgb *= (0.4 + 1.2 * paint) * (1.0 - 0.4 * ridge);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.5, 1.25, 0.8), smoothstep(0.45, 0.8, foeNoise(vR * 5.0)));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  float tip = smoothstep(1.72, 2.55, vR.y + abs(vR.x) * 0.2);
  totalEmissiveRadiance *= 0.5 + paint;
  totalEmissiveRadiance += uTip * (tip * tip * 0.75 * (0.5 + paint) + uVein * smoothstep(0.075, 0.0, abs(foeNoise(vR * 8.0) - 0.5)));`)
  }
  m.customProgramCacheKey = () => 'regalia'
  return m
}
// A wing is feathers, not a plank: barbs fan from the shoulder (SunbirdWing spans x 0..1), the tips part and thin, and whatever
// of it is nearer the lens than she is goes sheer
function featherWing(m: T.MeshStandardMaterial) {
  const prior = m.onBeforeCompile
  m.onBeforeCompile = (s, gl) => {
    prior.call(m, s, gl)
    s.uniforms.uHero = glow.uHero
    s.fragmentShader = 'uniform vec3 uHero;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
  float span = clamp(vR.x, 0.0, 1.0), reach = length(vec2(vR.x, max(vR.z, 0.0) * 1.2));
  float barb = abs(fract(atan(vR.z + 0.32, vR.x + 0.04) * 8.0 + foeNoise(vR * 6.0) * 0.35) - 0.5) * 2.0;
  outgoingLight *= mix(vec3(0.75, 0.36, 0.3), vec3(1.05, 0.9, 0.68), smoothstep(0.1, 0.95, reach)) * (1.15 - 0.65 * barb * barb);
  float herAt = length((viewMatrix * vec4(uHero, 1.0)).xyz);
  diffuseColor.a = (1.0 - 0.45 * smoothstep(0.55, 1.1, reach)) * (1.0 - smoothstep(0.55, 0.9, reach) * smoothstep(0.5, 0.85, barb))
    * mix(0.2, 1.0, smoothstep(herAt - 1.0, herAt + 1.0, length(vViewPosition)));
  if (diffuseColor.a < 0.04) discard;
#include <opaque_fragment>`)
  }
  m.transparent = true
  m.customProgramCacheKey = () => 'regalia-wing'
  return m
}
// A tongue of flame: white-gold at the root, red and gone at the tip, soft at its sides and always moving
function flameMaterial() {
  return new T.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `uniform float uTime;
varying vec2 vU;
varying vec3 vN, vV;
void main() {
  vU = uv;
  vec3 p = position;
  float w = uv.y * uv.y;
  p.x += sin(uTime * 6.0 + p.y * 11.0 + p.z * 40.0) * 0.07 * w;
  p.y += sin(uTime * 9.0 + p.x * 37.0) * 0.08 * w;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalMatrix * normal;
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `varying vec2 vU;
varying vec3 vN, vV;
void main() {
  float core = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
  vec3 c = mix(vec3(1.0, 0.72, 0.22), vec3(0.95, 0.2, 0.01), smoothstep(0.0, 0.4, vU.y));
  c = mix(c, vec3(0.45, 0.02, 0.0), smoothstep(0.4, 0.9, vU.y));
  gl_FragColor = vec4(c * core * (1.0 - smoothstep(0.55, 1.0, vU.y)) * 1.25, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  })
}
// 0.28: the eight temple wardens are guardians, not scaled soldiers: each wears its own silhouette over the same rig and hit size,
// built from the kit's pieces and a few carved shapes. All coordinates are the figure's own (feet at 0, 1.74 tall, face toward -Z)
export type Regalia = {
  chest: T.Group // hangs on the Torso bone
  head: T.Group // on the Head bone
  ground: T.Group // on the actor's root: aura and the heavy shadow
  accent: number
  stone: [number, number] // colour and share over the body
  metal: number
  rough: number
  ember: number // glowing cracks, 0 none
  ghost: number
  kit?: { right?: 'Montante'; left?: 'Pavise' }
  weapon?: number // which foe arm, if no kit weapon
  cape?: number // the mantle's colour; none hides it
  rim?: [number, number] // edge light and its strength, where the accent would sink into the room
  tick: (t: number, death?: number) => void
}
const TORSO_Y = 0.94,
  HEAD_Y = 1.47,
  HEAD_Z = -0.1
export function regalia(site: number, find: (name: string) => T.Object3D | undefined, blob: T.Texture, fast: boolean): Regalia {
  const accent = [0xffb347, 0x4fe0c8, 0x9ae84a, 0x5fc8ff, 0xffe6bf, 0xa08cff, 0xff6a1a, 0xff4630][site]
  const mat = (color: number, metalness: number, roughness: number, glow = 0.1, flat = false) =>
    paintRegalia(new T.MeshStandardMaterial({ color, metalness, roughness, flatShading: flat, emissive: new T.Color(color).multiplyScalar(glow) }), new T.Color(accent).multiplyScalar(site === 2 ? 0.2 : site === 1 ? 0.6 : 1).getHex(), site !== 6 ? 0 : flat ? 0.8 : 0.5)
  const bronze = mat([0xd39a3e, 0x4c9a88, 0x74522c, 0x3f7fa6, 0x2f5a50, 0x584a8c, 0x6e4a3e, 0x8f6a28][site], site === 2 ? 0.1 : 0.65, site === 2 ? 0.85 : 0.38, site === 2 ? 0.2 : site === 5 ? 0.45 : site === 6 ? 0.22 : 0.1),
    stone = mat([0x9a7a4e, 0x35605a, 0x56713a, 0x2d5470, 0x1b302d, 0x2c2450, 0x3a2c28, 0x7c2a20][site], 0.12, site === 4 ? 0.34 : 0.78, 0.08, true),
    glow = new T.MeshBasicMaterial({ color: accent })
  const chest = new T.Group(),
    head = new T.Group(),
    ground = new T.Group(),
    spin = new T.Group()
  const bags = new Map<T.Group, Map<T.Material, T.BufferGeometry[]>>()
  const put = (to: T.Group, m: T.Material, g: T.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => {
    const flat = g.index ? g.toNonIndexed() : g
    flat.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz)))
    let bag = bags.get(to)
    if (!bag) bags.set(to, (bag = new Map()))
    bag.set(m, [...(bag.get(m) ?? []), flat])
  }
  // A tapering limb through the points: horns, antlers, roots
  const limb = (to: T.Group, m: T.Material, pts: number[][], r0: number, r1: number) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = new T.Vector3(...(pts[i] as [number, number, number])),
        b = new T.Vector3(...(pts[i + 1] as [number, number, number])),
        d = b.clone().sub(a),
        k = (n: number) => r0 + ((r1 - r0) * n) / (pts.length - 1)
      const g = new T.CylinderGeometry(k(i + 1), k(i), d.length() * 1.06, 7)
      g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()))
      put(to, m, g, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
    }
  }
  const piece = (to: T.Group, name: string, scale: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, m?: T.Material, sx = scale) => {
    const src = find(name)
    if (!src) return
    const o = src.clone()
    o.position.set(x, y, z)
    o.rotation.set(rx, ry, rz)
    o.scale.set(sx, scale, scale)
    o.traverse((c) => {
      if (!(c instanceof T.Mesh)) return
      c.castShadow = !fast
      if (m) c.material = m
    })
    to.add(o)
  }
  const gem = (r: number) => new T.OctahedronGeometry(r, 0)
  // Every warden: a carved mask with lit eyes, and a collar with the temple's stone at the breast
  put(head, bronze, new T.CylinderGeometry(0.105, 0.07, 0.035, 8), 0, 1.575, -0.215, Math.PI / 2, 0, 0, 1, 1, 1.3)
  put(head, bronze, new T.BoxGeometry(0.2, 0.035, 0.06), 0, 1.642, -0.228)
  for (const x of [-0.042, 0.042]) put(head, glow, gem(0.025), x, 1.6, -0.243, 0, 0, 0, 1.3, 0.8, 0.6)
  put(chest, bronze, new T.TorusGeometry(0.17, 0.032, 6, 18), 0, 1.37, -0.06, Math.PI / 2 - 0.5)
  put(chest, glow, gem(0.05), 0, 1.25, -0.235, 0, 0, 0, 1, 1.3, 0.6)
  const out: Omit<Regalia, 'chest' | 'head' | 'ground' | 'tick' | 'accent'> = { stone: [0x8a7a66, 0.45], metal: 0.3, rough: 0.6, ember: 0, ghost: 0 }
  const mirror = [-1, 1]
  let flame: T.ShaderMaterial | undefined
  switch (site) {
    case 0: // Dawn: a gilded sun behind it
      Object.assign(out, { stone: [0xc08a3c, 0.34], metal: 0.55, rough: 0.42, cape: 0x8c3a1c, rim: [0xcfeaff, 0.75] })
      put(chest, bronze, new T.TorusGeometry(0.72, 0.065, 6, 36), 0, 1.72, 0.3)
      put(chest, glow, new T.TorusGeometry(0.5, 0.022, 6, 36), 0, 1.72, 0.3)
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2,
          far = i % 2 ? 0.93 : 1.05
        put(chest, bronze, new T.ConeGeometry(0.095, i % 2 ? 0.34 : 0.62, 4), Math.cos(a) * far, 1.72 + Math.sin(a) * far, 0.3, 0, 0, a - Math.PI / 2, 1, 1, 0.4)
      }
      piece(chest, 'SunRelief', 0.56, 0, 1.72, 0.34, 0, Math.PI, 0, bronze)
      for (const k of mirror) put(chest, bronze, new T.SphereGeometry(0.14, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), k * 0.27, 1.37, -0.03, 0, 0, -k * 0.5)
      break
    case 1: // Rain: a turtle's shell on its back and a rain stone for a hat
      Object.assign(out, { stone: [0x3f8074, 0.26], metal: 0.45, rough: 0.34, kit: { left: 'Pavise' } })
      piece(chest, 'ReefTurtle', 1.08, 0, 1.22, 0.36, Math.PI / 2, Math.PI, 0, stone)
      // narrow and high: a wide brim hid the face and chest from the fight camera, which looks down
      put(head, stone, new T.ConeGeometry(0.34, 0.2, 10), 0, 1.92, -0.02)
      put(head, bronze, new T.TorusGeometry(0.33, 0.028, 6, 30), 0, 1.82, -0.02, Math.PI / 2)
      put(head, bronze, new T.ConeGeometry(0.06, 0.22, 8), 0, 2.1, -0.02)
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2
        put(head, glow, gem(0.024), Math.cos(a) * 0.33, 1.74 - (i % 3) * 0.02, -0.02 + Math.sin(a) * 0.33, 0, 0, 0, 1, 2.2, 1)
      }
      // the hurricane's two arms (Guabancex), one coiling up over a shoulder and its twin down by the other hip
      for (const k of mirror) {
        const coil = [[k * 0.16, 1.4 + k * 0.04, 0.24]]
        for (let i = 0; i <= 10; i++) {
          const a = Math.PI + i * 0.5,
            r = 0.46 * (1 - i / 15)
          coil.push([k * (0.8 + Math.cos(a) * r), 1.5 + k * (0.42 + Math.sin(a) * r), 0.24])
        }
        limb(chest, bronze, coil, 0.12, 0.018)
        for (let i = 2; i < 12; i += 3) put(chest, glow, gem(0.04), coil[i][0], coil[i][1], 0.14)
      }
      break
    case 2: // Root: antlers of living wood and roots trailing to the floor
      Object.assign(out, { stone: [0x5b6b30, 0.38], metal: 0.05, rough: 0.9, cape: 0x34491f, weapon: 1 })
      for (const k of mirror) {
        limb(head, bronze, [[k * 0.07, 1.68, 0], [k * 0.34, 1.98, 0.06], [k * 0.64, 2.12, 0.02], [k * 0.78, 2.46, -0.03], [k * 0.7, 2.68, -0.06]], 0.105, 0.016)
        limb(head, bronze, [[k * 0.34, 1.98, 0.06], [k * 0.22, 2.26, 0.04], [k * 0.3, 2.52, 0]], 0.06, 0.012)
        limb(head, bronze, [[k * 0.64, 2.12, 0.02], [k * 0.9, 2.18, -0.02], [k * 1.02, 2.4, -0.04]], 0.055, 0.012)
        limb(chest, bronze, [[k * 0.14, 1.38, 0.14], [k * 0.46, 1.4, 0.2], [k * 0.58, 1.02, 0.26], [k * 0.52, 0.5, 0.3], [k * 0.66, 0.06, 0.34]], 0.11, 0.022)
        limb(chest, bronze, [[k * 0.46, 1.4, 0.2], [k * 0.66, 1.62, 0.22], [k * 0.64, 1.86, 0.2]], 0.045, 0.006)
        piece(chest, 'Flowers', 0.36, k * 0.27, 1.34, 0.03, 0, k, -k * 0.35)
        for (let i = 0; i < 3; i++) put(head, glow, gem(0.022), k * [0.7, 0.3, 1.02][i], [2.68, 2.52, 2.4][i], [-0.06, 0, -0.04][i])
      }
      break
    case 3: // Choir: the dream ray's wings and a fan of shell pipes
      Object.assign(out, { stone: [0x2f6287, 0.34], metal: 0.4, rough: 0.4 })
      piece(chest, 'Dreamray', 0.6, 0, 1.36, 0.34, Math.PI / 2 - 0.12, 0, 0)
      chest.children.at(-1)?.traverse((c) => {
        if (c instanceof T.Mesh) c.geometry = rayWings(c.geometry)
      })
      for (let i = -3; i <= 3; i++) {
        const tall = 0.5 - Math.abs(i) * 0.075
        put(head, bronze, new T.ConeGeometry(0.038, tall, 6), i * 0.085, 1.74 + tall / 2 - Math.abs(i) * 0.03, 0.02, Math.PI, 0, -i * 0.17)
        put(head, glow, gem(0.022), i * (0.085 + tall * 0.17), 1.75 + tall - Math.abs(i) * 0.03, 0.02)
      }
      for (const r of [0.66, 0.84]) put(spin, glow, new T.TorusGeometry(r, 0.008, 4, 48, Math.PI * 1.5), 0, r - 0.2, 0, Math.PI / 2, 0, r * 5)
      break
    case 4: // Salt: crystal growths and two floating tablets of the archive
      Object.assign(out, { stone: [0x142e2a, 0.86], metal: 0.25, rough: 0.4, weapon: 1, rim: [0x7fe6c8, 0.8] })
      for (const k of mirror) {
        ;[[0.3, 1.52, 0.03, 0.36, -0.35], [0.45, 1.46, 0.08, 0.3, -0.85], [0.22, 1.55, 0.18, 0.46, -0.1], [0.36, 1.3, 0.22, 0.34, -1.25], [0.13, 1.42, 0.26, 0.52, -0.3]].forEach(([x, y, z, h, lean], i) =>
          put(chest, stone, gem(0.085), k * x, y + h * 0.3, z, 0.25 * (i % 2), i, k * lean, 1, h * 5.6, 1),
        )
        // a bevelled tablet, round-headed, cut with small glyphs on both faces
        const at = new T.Matrix4().compose(new T.Vector3(k * 0.86, 1.3, 0), new T.Quaternion().setFromEuler(new T.Euler(0, k * 0.5, k * 0.07)), new T.Vector3(1, 1, 1))
        const slab = new T.Shape().moveTo(-0.14, -0.3).lineTo(0.14, -0.3).lineTo(0.15, 0.2).quadraticCurveTo(0, 0.4, -0.15, 0.2).closePath()
        put(spin, stone, new T.ExtrudeGeometry(slab, { depth: 0.04, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 1, curveSegments: 5 }).translate(0, 0, -0.02).applyMatrix4(at))
        for (const face of [-0.05, 0.05]) {
          for (let i = 0; i < 12; i++) {
            const x = ((i % 3) - 1) * 0.072,
              y = 0.13 - Math.floor(i / 3) * 0.105,
              g = i % 4 === 0 ? new T.RingGeometry(0.012, 0.022, 6) : i % 4 === 2 ? new T.CircleGeometry(0.02, 3) : new T.PlaneGeometry(i % 2 ? 0.042 : 0.012, i % 2 ? 0.012 : 0.046)
            if (face < 0) g.rotateY(Math.PI)
            put(spin, glow, g.translate(x, y, face).applyMatrix4(at))
          }
        }
      }
      // a fan of salt spires standing out of its back, taller than its head
      const salt = mat(0xcfe4de, 0.05, 0.3, 0.14, true)
      for (let i = -3; i <= 3; i++) {
        const lean = i * 0.3,
          tall = 1.25 - Math.abs(i) * 0.14 + (i % 2) * 0.1
        const spire = new T.ConeGeometry(0.1, tall, 5).translate(0, tall / 2, 0)
        put(chest, salt, spire, i * 0.09, 1.38, 0.32 + (i % 2) * 0.05, 0, i, -lean)
      }
      for (let i = -2; i <= 2; i++) put(head, stone, gem(0.05), i * 0.075, 1.82 + (2 - Math.abs(i)) * 0.05, 0, 0, 0, -i * 0.28, 1, 3.4 - Math.abs(i) * 0.7, 1)
      break
    case 5: // Star: a shade crowned by a crescent, stars about it
      Object.assign(out, { stone: [0x3c2c78, 0.25], metal: 0.2, rough: 0.5, ghost: 0.7 })
      put(chest, bronze, new T.TorusGeometry(0.62, 0.055, 6, 44, Math.PI * 1.36), 0, 1.92, 0.24, 0, 0, -Math.PI * 1.18)
      for (const k of mirror) put(chest, glow, new T.ConeGeometry(0.06, 0.32, 5), k * 0.53, 2.38, 0.24, 0, 0, k * 0.55)
      put(head, glow, gem(0.08), 0, 2.02, 0, 0, 0, 0, 0.6, 1.8, 0.6)
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2
        put(spin, i % 2 ? glow : bronze, gem(0.07), Math.cos(a) * 0.92, 1.25 + Math.sin(a * 3) * 0.35, Math.sin(a) * 0.92, 0, a, 0, 1, 1.7, 0.5)
      }
      break
    case 6: // Ash: bull horns of obsidian, rock shoulders, a fire bowl on its back
      Object.assign(out, { stone: [0x23212e, 0.8], metal: 0.3, rough: 0.34, ember: 1, kit: { right: 'Montante' }, rim: [0x9fd0ff, 0.6] })
      for (const k of mirror) {
        limb(head, bronze, [[k * 0.09, 1.66, 0], [k * 0.38, 1.68, -0.01], [k * 0.62, 1.86, -0.08], [k * 0.66, 2.12, -0.2], [k * 0.52, 2.34, -0.34]], 0.11, 0.008)
        put(chest, stone, new T.DodecahedronGeometry(0.23, 0), k * 0.36, 1.45, 0.03, k, k * 0.6, 0, 1.15, 0.85, 1)
        for (let i = 0; i < 3; i++) put(chest, bronze, new T.ConeGeometry(0.06, 0.3 - i * 0.04, 5), k * (0.34 + i * 0.12), 1.68 - i * 0.07, 0.02 + i * 0.05, 0.2 * i, 0, -k * (0.3 + i * 0.35))
      }
      put(chest, bronze, new T.CylinderGeometry(0.32, 0.16, 0.18, 9), 0, 1.5, 0.42)
      put(chest, stone, new T.CylinderGeometry(0.05, 0.08, 0.34, 6), 0, 1.28, 0.34, 0.5)
      {
        // real tongues of flame, not a row of orange spikes
        flame = flameMaterial()
        const tongue = [[0, 0], [0.075, 0.07], [0.085, 0.17], [0.055, 0.34], [0.026, 0.52], [0, 0.66]].map(([x, y]) => new T.Vector2(x, y))
        for (let i = 0; i < 7; i++) {
          const tall = 1 + ((i * 5) % 3) * 0.3
          put(chest, flame, new T.LatheGeometry(tongue, 9), (i - 3) * 0.11, 1.56 + (i % 2) * 0.05, 0.4 + (i % 3) * 0.05, 0, 0, (3 - i) * 0.14, 1.1, tall, 1.1)
        }
      }
      break
    default: // Vault: gold wings and a tower of zemí faces
      Object.assign(out, { stone: [0x8f2c1c, 0.18], metal: 0.45, rough: 0.4, cape: 0x611410, kit: { right: 'Montante' } })
      const upper = featherWing(mat(0x9a6c26, 0.55, 0.42)),
        under = featherWing(mat(0x7c2a20, 0.2, 0.7))
      for (const k of mirror) {
        piece(chest, 'SunbirdWing', 1.2, k * 0.12, 1.42, 0.26, Math.PI / 2, 0, k * 0.42, upper, k * 1.2)
        piece(chest, 'SunbirdWing', 0.85, k * 0.14, 1.2, 0.29, Math.PI / 2, 0, -k * 0.2, under, k * 0.85)
      }
      ;[[1.9, 0.34], [2.24, 0.28], [2.52, 0.22]].forEach(([y, w], i) => {
        put(chest, i % 2 ? bronze : stone, new T.BoxGeometry(w, w * 0.85, 0.16), 0, y, 0.3)
        put(chest, bronze, new T.BoxGeometry(w * 1.5, 0.05, 0.2), 0, y + w * 0.47, 0.3)
        for (const k of mirror) put(chest, glow, gem(w * 0.13), k * w * 0.22, y + w * 0.1, 0.21, 0, 0, 0, 1.3, 0.8, 0.5)
        put(chest, glow, new T.BoxGeometry(w * 0.45, 0.025, 0.02), 0, y - w * 0.22, 0.21)
      })
      put(chest, bronze, new T.ConeGeometry(0.1, 0.24, 4), 0, 2.78, 0.3)
  }
  chest.add(spin)
  for (const [to, bag] of bags)
    for (const [m, list] of bag) {
      const mesh = new T.Mesh(mergeGeometries(list)!, m)
      list.forEach((g) => g.dispose())
      mesh.castShadow = !fast && m !== glow && !m.transparent
      to.add(mesh)
    }
  chest.position.y = -TORSO_Y
  head.position.set(0, -HEAD_Y, -HEAD_Z)
  // The ground: a heavy shadow, the accent pooled and ringed about its feet, and motes rising slowly through the aura
  const flat = (size: number, color: number, opacity: number, y: number, add: boolean) => {
    const m = new T.Mesh(
      new T.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ map: blob, color, opacity, transparent: true, depthWrite: false, blending: add ? T.AdditiveBlending : T.NormalBlending }),
    )
    m.position.y = y
    ground.add(m)
    return m
  }
  // the two wardens of red rooms: a cool edge, a wide dark floor about them and little accent light on it
  const hot = site >= 6
  if (site === 7) Object.assign(out, { stone: [0x2a2430, 0.55], rim: [0x9fd0ff, 0.6] })
  flat(hot ? 4.6 : 2.3, 0x000000, hot ? 0.93 : 0.85, 0.022, false)
  const pool = flat(3.4, accent, 0.42, 0.03, true)
  const ring = new T.Mesh(new T.RingGeometry(1.02, 1.07, 48, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending }))
  ring.position.y = 0.035
  ground.add(ring)
  const n = fast ? 16 : 40,
    at = new Float32Array(n * 3)
  const motes = new T.Points(new T.BufferGeometry(), new T.PointsMaterial({ color: accent, map: blob, size: 0.13, transparent: true, opacity: 0.85, depthWrite: false, blending: T.AdditiveBlending }))
  motes.geometry.setAttribute('position', new T.BufferAttribute(at, 3))
  motes.frustumCulled = false
  ground.add(motes)
  const tick = (t: number, death?: number) => {
    const fallen = death !== undefined,
      k = fallen ? Math.max(0, 1 - death) : 1
    if (flame) flame.uniforms.uTime.value = t
    pool.visible = ring.visible = motes.visible = !fallen // the aura dies with it; the shadow stays
    // the regalia draws into the body as it falls, or wings and antlers would bury the hero and the loot
    chest.visible = head.visible = k > 0.02
    chest.scale.setScalar(k)
    chest.position.y = -TORSO_Y * k
    head.scale.setScalar(k)
    head.position.set(0, -HEAD_Y * k, -HEAD_Z * k)
    for (let i = 0; i < n; i++) {
      const u = (t * (0.09 + (i % 5) * 0.012) + i * 0.618) % 1,
        a = i * 2.4 + t * 0.25,
        r = 0.95 - u * 0.35 + (i % 3) * 0.08
      at[i * 3] = Math.cos(a) * r
      at[i * 3 + 1] = u * 2.3
      at[i * 3 + 2] = Math.sin(a) * r
    }
    motes.geometry.attributes.position.needsUpdate = true
    pool.material.opacity = (hot ? 0.1 : 0.36) + 0.1 * Math.sin(t * 1.4)
    if (site === 4) spin.position.y = Math.sin(t * 1.1) * 0.08
    else spin.rotation.y = t * 0.35
  }
  return { ...out, chest, head, ground, accent, tick }
}

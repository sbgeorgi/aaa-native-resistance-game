import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { animRate, flash, jawOpen, leapLift, locoClip, scrubTime, timeScaleFor, topple, type AttackTiming, type Loco } from './creature-anim'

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
        }
      })
      cache.set(key, { scene: g.scene, clips: g.animations, meta: m })
    },
    () => cache.set(key, { failedAt: performance.now() }),
  )
  return 'loading'
}

const X = new T.Vector3(1, 0, 0),
  Y = new T.Vector3(0, 1, 0),
  QA = new T.Quaternion(),
  QB = new T.Quaternion(),
  AX = new T.Vector3()
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export class CreatureActor {
  readonly root = new T.Group()
  private tilt = new T.Group()
  private body: T.Object3D
  private mesh: T.SkinnedMesh | undefined
  private bell: T.SkinnedMesh | undefined // the Old Tooth's, with its chain
  private material: T.MeshStandardMaterial | undefined
  private mixer: T.AnimationMixer
  private actions = new Map<string, T.AnimationAction>()
  private current: T.AnimationAction | undefined
  private loco: Loco = 'idle'
  private bones: { head?: T.Object3D; neck?: T.Object3D; jaw?: T.Object3D; spine?: T.Object3D }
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
    this.tilt.add(this.body)
    this.root.add(this.tilt)
    this.body.traverse((o) => {
      if (o instanceof T.SkinnedMesh && o.name === 'bell') this.bell = o
      else if (o instanceof T.SkinnedMesh) {
        this.mesh = o
        // One material per actor for the hurt flash; textures stay shared
        o.material = this.material = (o.material as T.MeshStandardMaterial).clone()
        this.baseColor.copy(this.material.color)
        o.onBeforeRender = () => {
          this.seen = true
        }
      }
    })
    const b = model.meta.bones,
      find = (n: string | null | undefined) => (n ? this.body.getObjectByName(n) : undefined)
    this.bones = { head: find(b.head), neck: find(b.neck), jaw: find(b.jaw), spine: find(b.spine[b.spine.length - 1]) }
    this.mixer = new T.AnimationMixer(this.body)
    for (const clip of model.clips) this.actions.set(clip.name, this.mixer.clipAction(clip))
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
    this.mixer.stopAllAction()
    this.current = undefined
    this.fade('idle')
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
    if (p.dead01 >= 0) {
      // Death clip once, clamped on its last frame, else the topple above; settled, the mixer stops for good
      const death = this.fade('death')
      if (death) {
        death.setLoop(T.LoopOnce, 1)
        death.clampWhenFinished = true
        death.timeScale = 1
      }
      this.mixer.update(this.acc)
      this.acc = 0
      if (death ? p.deadAge >= death.getClip().duration + 0.2 : p.dead01 >= 1) this.frozen = true
      return
    }
    if (rate === 0 || (rate < 1 && this.tick % 2)) return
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
      this.loco = locoClip(this.loco, p.speed)
      const a = this.fade(this.loco)
      if (a) {
        a.setLoop(T.LoopRepeat, Infinity)
        a.timeScale = this.loco === 'idle' ? 1 : timeScaleFor(p.speed, this.meta.stride[this.loco])
      }
    }
    this.mixer.update(this.acc)
    this.acc = 0
    // Overlays on the sidecar bones, after the mixer wrote this frame's pose (every bone is keyed, so nothing accumulates)
    const { head, neck, jaw, spine } = this.bones
    const noClip = !attack
    if (jaw) this.bend(jaw, X, jawOpen(p.wind01, p.dash01))
    if (head && noClip) {
      // The hog has no attack clip: the head drops in the tell and tosses up as the tusks land
      const dip = p.wind01 >= 0 ? 0.35 * p.wind01 : 0,
        toss = p.dash01 >= 0 ? -0.6 * Math.sin(Math.PI * clamp01((p.dash01 - 0.55) / 0.45)) : 0
      this.bend(head, X, dip + toss)
    }
    if (neck && p.stun > 0) this.bend(neck, X, 0.4 * clamp01(p.stun / 0.3))
    if (spine && p.hurt > 0) this.bend(spine, Y, -0.22 * clamp01(p.hurt) * Math.sign(Math.sin(p.hitDir) || 1))
  }

  // Rotate a bone about an axis of the creature's own frame, through the bone's pivot
  private bend(bone: T.Object3D, axis: T.Vector3, angle: number) {
    if (!angle || !bone.parent) return
    this.body.getWorldQuaternion(QA)
    bone.parent.getWorldQuaternion(QB)
    AX.copy(axis).applyQuaternion(QA).applyQuaternion(QB.invert())
    bone.quaternion.premultiply(QA.setFromAxisAngle(AX, angle))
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

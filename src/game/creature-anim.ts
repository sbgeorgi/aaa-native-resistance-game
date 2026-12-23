// 0.18 creature animation rules (SPEC 5): pure and three-free, so tools/creature-pose-check.cjs runs them in node. creatures.ts applies them.

export type Loco = 'idle' | 'walk' | 'run'
export type AttackTiming = { crouch: number; land: number } | null
export type Cue = 'growl' | 'snort' | 'hiss' | 'bark' | 'squeal' | 'snap' | 'snarl' | 'yelp'

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

// Idle below 0.15 m/s; run enters at 2.8 m/s and leaves at 2.4 (no flicker at the threshold); else walk
export const locoClip = (prev: Loco, speed: number, up = 2.8, down = up - 0.4): Loco =>
  speed < 0.15 ? 'idle' : (prev === 'run' ? speed > down : speed >= up) ? 'run' : 'walk'

// Clip speed for a ground speed: stride is metres per second at clip speed 1 (creatures.json)
export const timeScaleFor = (speed: number, stride: number) => (stride > 0 ? Math.min(1.6, Math.max(0.6, speed / stride)) : 1.6)

// Attack clip time: the wind-up (wind01 rising 0 -> 1 as the strike nears) plays [0, crouch], the committed dash plays [crouch, land],
// so the bite frame is the frame combat.ts lands the damage (dash end). dash01 < 0 = not dashing.
export const scrubTime = (attack: AttackTiming, duration: number, wind01: number, dash01: number) => {
  if (!attack) return 0
  const f = dash01 >= 0 ? attack.crouch + (attack.land - attack.crouch) * clamp01(dash01) : attack.crouch * clamp01(wind01)
  return f * duration
}

// Mixer rate by distance: full within 25 m, half to 60 m, frozen beyond or off screen
export const animRate = (dist: number, onScreen: boolean) => (!onScreen || dist > 60 ? 0 : dist > 25 ? 0.5 : 1)

// No death clip: the body rolls onto its side, 1.42 rad over the 0.6 s fall (dead01 = age / 0.6), eased
export const topple = (dead01: number) => {
  const k = clamp01(dead01)
  return 1.42 * k * k * (3 - 2 * k)
}

// Root lift through the lunge (m): tops up the attack clip's own root rise (`clipPeak`, sidecar attack.peak at the creature's scale; it
// peaks mid-dash) so the apex is `leap`, not leap + peak
export const leapLift = (dash01: number, leap: number, clipPeak: number) =>
  dash01 >= 0 ? Math.sin(clamp01(dash01) * Math.PI) * Math.max(0, leap - clipPeak) : 0

// Jaw overlay (rad): opens with the wind-up, wide through the lunge, snaps shut on the bite (dash 0.75 -> 0.9)
export const jawOpen = (wind01: number, dash01: number) =>
  dash01 >= 0 ? 0.42 * (1 - clamp01((dash01 - 0.75) / 0.15)) : wind01 >= 0 ? 0.3 * clamp01(wind01) : 0

// 0.26 the beasts built in code (critters.ts), told apart by foe name
export type Critter = 'Land crab' | 'Cave bat' | 'Boa' | 'Giant crab'
export const isCritter = (name: string): name is Critter => name === 'Land crab' || name === 'Cave bat' || name === 'Boa' || name === 'Giant crab'

// Emissive glow of a foe: the hit flash, and the warning while it winds up
export const flash = (hurt: number, wind01: number, heavy: boolean, dead: boolean): [number, number, number] => {
  const k = clamp01(hurt) * 0.26, // the soldiers' flash strength (actor.ts flash = mob.hurt, at most 0.26)
    warn = wind01 >= 0 && !dead ? (heavy ? 0.58 : 0.3) : 0
  return [k * 0.92 + warn, k * 0.24 + warn * 0.68, k * 0.06]
}

// Voice per model (SPEC-AMEND 25): a tell while it winds up, a cry as the lunge lands, one on death
export const CUES: Record<'hog' | 'alano' | 'crocodile' | 'jaguar' | 'barracuda' | 'moray' | 'shark' | 'octopus' | 'oldtooth' | Critter, { tell: Cue; impact: Cue; death: Cue }> = {
  hog: { tell: 'snort', impact: 'squeal', death: 'squeal' },
  alano: { tell: 'growl', impact: 'bark', death: 'yelp' },
  crocodile: { tell: 'hiss', impact: 'snap', death: 'hiss' },
  jaguar: { tell: 'growl', impact: 'snarl', death: 'yelp' },
  barracuda: { tell: 'snap', impact: 'snap', death: 'hiss' },
  moray: { tell: 'hiss', impact: 'snap', death: 'hiss' },
  shark: { tell: 'snort', impact: 'snap', death: 'hiss' },
  octopus: { tell: 'hiss', impact: 'snap', death: 'hiss' },
  oldtooth: { tell: 'snort', impact: 'snap', death: 'hiss' },
  'Land crab': { tell: 'snap', impact: 'snap', death: 'snap' },
  'Cave bat': { tell: 'squeal', impact: 'snap', death: 'squeal' },
  Boa: { tell: 'hiss', impact: 'snap', death: 'hiss' },
  'Giant crab': { tell: 'snort', impact: 'snap', death: 'hiss' },
}

// --- How a beast moves beyond its clips. Pure numbers: the simulation decides where it is and when it strikes, this decides how that
// looks. Signs are the creature's own: x right, y up, z backwards; pitch > 0 nose up; roll > 0 top to the right; yaw and bend > 0 to
// its right. Offsets are in body heights.
const smooth = (v: number) => {
  const t = clamp01(v)
  return t * t * (3 - 2 * t)
}
const near = (v: number, to: number, rate: number, dt: number) => v + (to - v) * Math.min(1, dt * rate)
const limit = (v: number, m: number) => Math.max(-m, Math.min(m, v))

// A mass on a spring that only ever goes home: a blow kicks its speed
class Jolt {
  x = 0
  v = 0
  step(hz: number, damping: number, dt: number) {
    const w = hz * Math.PI * 2
    for (let n = Math.ceil(dt * 120) || 1, h = dt / n; n > 0; n--) {
      this.v -= (this.x * w * w + 2 * damping * w * this.v) * h
      this.x += this.v * h
    }
    return this.x
  }
}

export type MotionIn = {
  dt: number
  x: number
  y: number
  z: number
  yaw: number // heading, rad (0 = -Z, +PI/2 = +X)
  speed: number // the simulation's own speed, for a mover whose position is not stepped (a film rig, a fresh actor)
  wind01: number
  dash01: number
  hurt: number
  hitDir: number // alive: bearing of the hero; a body: bearing the blow came from
  stun: number // seconds of stun left
  dead01: number
  deadAge: number
  dist: number
}
// crouch: how much of the wind-up crouch to add (less where the attack clip already crouches)
export type MotionKind = { height: number; swim: boolean; knockable: boolean; seed: number; crouch: number }

// A stun this long (a poise break) puts an animal on its side; shorter ones only make it reel
export const DOWN_STUN = 0.9
const RISE = 0.75 // s of the stun left when it starts to get up

export class Motion {
  vf = 0 // m/s along its nose, measured from the ground it covered
  turn = 0 // rad/s, + to its right
  x = 0
  y = 0
  z = 0
  pitch = 0
  roll = 0
  yaw = 0
  bend = 0 // the spine's curve
  head = 0 // head yaw
  dip = 0 // head down
  tail = 0
  reel = 0
  crouch = 0 // 0..1 of the wind-up crouch
  down = 0 // s into the fall while knocked over, 0 standing
  side = 1 // the side the last blow threw it to
  hit = 0 // 1 on the frame a blow lands, 2 a heavy one
  phase = 0 // swimming undulation
  climb = 0 // swimmers: nose up with the way it rises
  private t: number
  private last = { x: 0, y: 0, z: 0, yaw: 0 }
  private placed = false // last holds a real position
  private lastHurt = 0
  private lastDash = -1
  private accel = 0
  private lean = 0
  private look = 0
  private fell = false // lying after a poise break, until it stands
  private ease = 0 // 0..1 of standing idle
  get waiting() {
    return this.ease
  }
  private lay = 0 // s knocked over
  private dying: { v: number; side: number; front: number } | undefined
  private readonly j = { x: new Jolt(), y: new Jolt(), z: new Jolt(), pitch: new Jolt(), roll: new Jolt(), yaw: new Jolt(), bend: new Jolt(), head: new Jolt(), dip: new Jolt(), tail: new Jolt() }
  constructor(readonly kind: MotionKind) {
    this.t = kind.seed
  }

  step(i: MotionIn) {
    const { dt } = i,
      k = this.kind,
      dead = i.dead01 >= 0
    this.hit = 0
    if (dt <= 0) return this
    this.t += dt
    // A new blow: the flash only ever falls, so a rise is another hit
    const struck = i.hurt > this.lastHurt + 0.02 || (dead && !this.dying)
    // What the ground it covered says: speed along the nose, turning, climbing. A jump of metres is a new owner, not a sprint
    const last = this.last
    let vf = i.speed,
      turn = 0,
      vy = 0
    if (this.placed) {
      const dx = i.x - last.x,
        dz = i.z - last.z,
        moved = Math.hypot(dx, dz),
        along = dx * Math.sin(i.yaw) - dz * Math.cos(i.yaw)
      // The simulation shoves a struck foe in one step: drawn, it is carried there on its springs
      if (struck && moved > 0.02 && moved < 1.5) {
        this.j.z.x += along / k.height
        this.j.x.x -= (dx * Math.cos(i.yaw) + dz * Math.sin(i.yaw)) / k.height
        vf = this.vf
      } else if (moved < 2.5) {
        vf = moved > 1e-5 ? along / dt : 0
        vy = (i.y - last.y) / dt
      }
      turn = limit(Math.atan2(Math.sin(i.yaw - last.yaw), Math.cos(i.yaw - last.yaw)) / dt, 6)
    }
    last.x = i.x
    last.y = i.y
    last.z = i.z
    last.yaw = i.yaw
    this.placed = true
    const was = this.vf
    if (!dead) {
      this.vf = near(this.vf, limit(vf, 14), 14, dt)
      this.turn = near(this.turn, turn, 10, dt)
      this.accel = near(this.accel, limit((this.vf - was) / dt, 12), 8, dt)
    }

    const j = this.j,
      right = Math.sin(i.hitDir),
      ahead = Math.cos(i.hitDir)
    if (struck) {
      const heavy = dead || i.stun > 0.4,
        p = heavy ? 2 : 1,
        px = -right, // the push, away from where it came from
        pf = -ahead
      this.hit = heavy ? 2 : 1
      if (Math.abs(px) > 0.25) this.side = Math.sign(px)
      else this.side = Math.sin(k.seed * 7.3 + this.t * 13) < 0 ? -1 : 1
      // a swimmer's body is thin and floats free: it whips round, even from a blow head on
      const whip = !k.swim || k.height > 2 ? px : Math.abs(px) > 0.25 ? 2 * px : 1.4 * this.side // the Old Tooth is too heavy to flip
      j.x.v += px * 3.2 * p
      j.z.v -= pf * (dead ? 3 : 2.3) * p
      j.y.v += dead ? 1 : -1.1 * p
      j.roll.v += whip * 4.5 * p
      j.pitch.v -= pf * 2.2 * p
      j.yaw.v += whip * 2.5 * p
      j.bend.v -= whip * 5 * p
      j.head.v += px * 7 * p
      j.dip.v += (3 + pf * 4) * p // any blow ducks the head, so it reads from every side
      j.tail.v += whip * 9 * p
    }
    this.lastHurt = i.hurt

    if (dead && !this.dying) this.dying = { v: limit(this.vf, 7), side: this.side, front: -ahead }
    else if (!dead) this.dying = undefined

    // Knocked over, then back up: a time along the fall, so getting up is the fall run back with a struggle first
    if (!dead && k.knockable && !k.swim && i.stun > DOWN_STUN) this.fell = true
    if (dead || i.stun <= 0.02) this.fell = false
    let to = 0
    if (this.fell) {
      this.lay += dt
      const full = 0.85
      to = i.stun > RISE ? full - (this.lay > 0.7 ? 0.12 * Math.max(0, Math.sin(this.lay * 10)) : 0) : full * smooth(i.stun / RISE)
    } else this.lay = 0
    this.down = dead ? 0 : this.down + Math.max(-2.2 * dt, Math.min(1.7 * dt, to - this.down))
    const standing = this.down < 0.01 && !dead

    // Reeling on its feet from a heavy blow
    this.reel = near(this.reel, standing ? clamp01((i.stun - 0.12) / 0.4) : 0, 14, dt)
    const reel = this.reel

    // The wind-up: down and back, rump up, then out through the lunge
    const winding = standing && i.wind01 >= 0 && i.dash01 < 0
    this.crouch = near(this.crouch, winding ? smooth(i.wind01 * 1.5) : 0, winding ? 16 : 22, dt)
    const c = this.crouch * k.crouch,
      shake = winding ? smooth((i.wind01 - 0.6) / 0.4) * Math.sin(this.t * 52) : 0,
      d = standing ? i.dash01 : -1,
      drive = d >= 0 ? Math.sin(d * Math.PI * 2) : 0
    if (this.lastDash > 0.5 && i.dash01 < 0 && !dead) {
      j.y.v -= 2.6 // landing
      j.pitch.v -= 1.2
    }
    this.lastDash = i.dash01

    const moving = !dead && standing
    this.lean = near(this.lean, moving ? limit(this.turn * Math.max(0.7, Math.abs(this.vf)) * (k.swim ? 0.16 : 0.055), k.swim ? 0.75 : 0.32) : 0, 8, dt)
    const curve = moving ? limit(this.turn * 0.22, 0.6) : 0
    // Eyes on the hero while it is free to look
    const bearing = Math.atan2(right, ahead),
      watch = moving && i.stun <= 0.2 && i.dist < 18 && Math.abs(bearing) < 2.4 ? limit(bearing, 0.95) * (d >= 0 ? 0.3 : 1) : 0
    this.look = near(this.look, watch, 6, dt)

    const hop = j.y.step(2.6, 0.42, dt),
      a = this.dying,
      age = dead ? Math.max(0, i.deadAge) : 0
    this.x = j.x.step(2.3, 0.42, dt) + 0.012 * shake + 0.09 * reel * Math.sin(this.t * 7.5)
    // knocked down it stays right way up: the knees buckle over planted paws and the body slews toward the blow's far side
    const floored = this.down / 0.85
    // standing about it still breathes, glances round and swings its tail
    this.ease = near(this.ease, standing && !winding && !k.swim && Math.abs(this.vf) < 0.2 ? 1 : 0, 4, dt)
    const calm = this.ease, breath = calm * Math.sin(this.t * 2.4), glance = (watch ? 0 : calm) * clamp01(Math.sin(this.t * 0.7 + k.seed) * 2 + 0.5) * Math.sin(this.t * 0.31 + k.seed * 3)
    this.y = hop - 0.14 * c - 0.11 * reel - 0.2 * floored + 0.014 * breath
    this.z = j.z.step(2.3, 0.45, dt) + 0.16 * c - (d >= 0 ? 0.1 * Math.sin(d * Math.PI) : 0)
    this.pitch = j.pitch.step(2.5, 0.4, dt) - 0.15 * c + 0.2 * drive + (moving ? limit(this.accel * 0.012, 0.13) : 0) - 0.12 * floored + 0.012 * breath
    this.roll = j.roll.step(2.2, 0.38, dt) + this.lean + 0.15 * reel * Math.sin(this.t * 11) + this.side * 0.42 * floored
    this.yaw = j.yaw.step(2.2, 0.45, dt)
    this.bend = j.bend.step(2.8, 0.4, dt) + curve
    this.head = j.head.step(2.8, 0.38, dt) + this.look + curve * 0.4 + 0.45 * glance
    this.dip = j.dip.step(2.8, 0.4, dt) + 0.4 * c + 0.45 * reel + 0.6 * floored + 0.06 * breath
    this.tail = j.tail.step(1.8, 0.3, dt) + curve * 1.2 + calm * 0.45 * Math.sin(this.t * 1.3 + k.seed)
    // not a swimmer: the Old Tooth plays its death as the chain breaks and swims on, and a carried offset would snap back
    if (a && !k.swim) {
      // Carried on by its own speed, and twisted to land across the blow
      const fall = smooth(age / 0.6)
      this.z -= (a.v * (1 - Math.exp(-age * 5))) / 5 / k.height
      this.yaw += 0.55 * a.side * Math.abs(a.front) * fall
    }
    if (k.swim) {
      this.climb = near(this.climb, moving ? limit(Math.atan2(vy, Math.abs(this.vf) + 1.2), 0.5) : 0, 6, dt)
      this.pitch += this.climb
      if (!dead) this.phase += dt * (3 + Math.min(8, Math.abs(this.vf) * 2.2))
    }
    return this
  }
}

// Gait by the model's own strides: run takes over between them, and the clip is timed to the ground covered
export const runAt = (stride: { walk: number; run: number }, scale: number) => Math.max(1.5, Math.min(4.2, Math.sqrt(stride.walk * stride.run) * scale))
export const gaitScale = (speed: number, stride: number) => (stride > 0 ? Math.min(1.9, Math.max(0.55, speed / stride)) : 1.6)

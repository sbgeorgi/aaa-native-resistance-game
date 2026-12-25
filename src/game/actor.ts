import * as T from 'three'
import { BRAID, bindFigure, type Joint } from './rig'
import type { Zone } from './zones'
import { ACTS, ARM_L, ARM_R, BLADE, CHANNELS, CHEST, CLIPS, CUTS, GRIP, GUARDS, HAND, HEAD, HIP, IDLES, LEG_L, LEG_R, MIRROR_SIDE, PLANT, READY, ROT, SPINE, TWO, hold, swimPose, swing, GAITS, GROWN, MOVING, STEP, type Gait, type Way } from './moves'
import { G, Inertia, Ragdoll, Spring, Strand, clamp, damp, ease, fallVelocity, frame, mix, noise, reach, span, wrap } from './physics'
import type { Part } from './solids'

export type Floor = (x: number, z: number) => number
// A manoeuvre the simulation is running: its clip, how far in it is (0..1) and the side it goes to
export type Move = { id: string; k: number; side?: number; at?: { x: number; y: number; z: number } }
export type PoseOptions = {
  flash?: number; toSea?: number; swim?: boolean; submerged?: boolean; diveVelocity?: number; glideBank?: number; jump?: number; boat?: boolean; rowing?: number
  // Falling: 0..1, and the direction in the figure's frame (0 onto the back, PI/2 toward its right, PI onto the face)
  dead?: number; fall?: number
  // How the felling blow throws it (m/s along the fall, and up), how hard a blow on the feet shakes it (0.6 a block, 0.9..2.2 a wound),
  // and whose body this is, so that no two falls look alike
  force?: number; lift?: number; flinch?: number; id?: number
  brace?: boolean; shield?: boolean; attack?: boolean; combo?: number; sneak?: boolean; glide?: boolean; climb?: boolean
  // Holding a strike back (0..1 of the wind-up), and a long charge
  coil?: number; charge?: number
  inBattle?: boolean; stun?: number; heavy?: boolean; parry?: number; wind?: number; lookYaw?: number; lookPitch?: number; fatigue?: number
  zone?: Zone; guardZone?: Zone; guarding?: boolean; hitZone?: Zone; blockFx?: number; vy?: number
  down?: number; reach?: number; reachYaw?: number; climbRate?: number; hang?: boolean; helm?: boolean; steer?: number; cast?: number; bite?: boolean; reel?: number; talking?: boolean
  move?: Move; act?: string; floor?: Floor; armed?: boolean; bow?: boolean; carry?: number; wet?: number; near?: boolean; flow?: number; high?: number; landed?: boolean
  // Raising a crossbow or a gun to the shoulder (0..1), a piece held in both hands, a drum at the hip, how far a corpse has sunk,
  // and this person's own way of standing (-0.5..0.5)
  aim?: number; both?: boolean; drum?: boolean; sink?: number; own?: number
  // Villagers: how this one walks and stands (a number picks one of the five grown ways by it), and how bent with age (0..0.3)
  gait?: Gait | number; stoop?: number
  // A limp body: the bare ground under it (else `floor`), the shapes it lies on and against, and the temple's walls
  bed?: Floor; parts?: Part[]; wall?: (p: { x: number; z: number }, from?: { x: number; z: number }) => void
}
type Foot = { at: T.Vector3; from: T.Vector3; to: T.Vector3; yaw: number; fromYaw: number; toYaw: number; s: number; pitch: number; tilt: T.Vector3; side: number }

// A stock at the shoulder, muzzle level, the off hand under the barrel
const AIM = { fist: [0.1, 0.16, -0.3], blade: [-0.02, 0.02, -1], body: [-0.06, -0.3, -0.02, -0.2, -0.06, 0.02], two: 1 }
const V = () => new T.Vector3(), Q = () => new T.Quaternion()
const va = V(), vb = V(), vc = V(), vd = V(), ve = V(), vf = V(), vg = V(), qa = Q(), qb = Q(), qc = Q(), qd = Q(), eu = new T.Euler(), I = Q(), UP = new T.Vector3(0, 1, 0), AHEAD = new T.Vector3(0, 0, -1), basis = new T.Matrix4()
const L1 = 0.409, L2 = 0.389 // thigh and shin
// Where along its own length a foot may be moved to keep off an edge, and where along its path it looks for one
const SEAT = [0, -0.04, 0.04, -0.08, 0.08, -0.12, 0.12, -0.16, 0.16, -0.2, 0.2, -0.24, 0.24], PATH = [-0.1, 0.1, 0.2, 0.3, 0.4]
// The recoil springs: pitch, twist, tip, head, arms. Each rings at its own rate, so a blow runs through the body as a wave
const RECOIL: [number, number][] = [[2.6, 0.45], [2.3, 0.42], [2.3, 0.42], [1.8, 0.32], [1.6, 0.38]]
const turn = (x: number, y: number, z: number, out: T.Quaternion, order: T.EulerOrder = 'XYZ') => out.setFromEuler(eu.set(x, y, z, order))

export class Actor {
  readonly root = new T.Group()
  readonly figure: T.Group
  readonly mesh: T.SkinnedMesh
  // Springy lag of whatever hangs off the body (hair, shawl, capes)
  inertiaPitch = -0.13
  inertiaRoll = 0
  private readonly material: T.MeshStandardMaterial
  private readonly shadow: T.Mesh
  private readonly b: Record<Joint, T.Bone>
  private readonly rest: Map<string, T.Vector3>
  private readonly restInv: Record<string, T.Quaternion> = {}
  private readonly braid: T.Bone[] = []
  private readonly strand?: Strand
  private readonly guide: T.Vector3[] = []
  private readonly braidRest: T.Vector3[]
  private readonly pose_ = new Float32Array(CHANNELS)
  private readonly clip_ = new Float32Array(CHANNELS)
  private readonly inertia = new Inertia(CHANNELS)
  private readonly feet: Foot[]
  readonly seed = Math.random() * 100
  private phase = Math.random()
  private moving = false
  private fresh = true
  private readonly last = V()
  private readonly vel = V()
  private readonly acc = V()
  private lastYaw = 0
  private yawRate = 0
  private crouch = 0
  private battle = 0
  private guard = 0
  private sprint = 0
  private slashBlend = 0
  private water = 0
  private deep = 0
  private tired = 0
  private breath = 0
  private brace = 0 // seconds left of the deep crouch after a fall that hurts
  private tumble = false
  private talk = 0
  private air = 0
  private helm = 0
  private lookX = 0
  private lookY = 0
  private stroke = 0
  private climbPhase = 0
  private drop = 0
  private pins = [0, 1].map(() => ({ at: new T.Vector3(), w: 0, want: 0 })) // a palm put on something in the world: left, right
  private land = new Spring()
  private hit = RECOIL.map(() => new Spring())
  private blows = 0
  private thrown = 0 // seconds left of the hop a hard blow knocks a body into
  private spin = 0 // how far the figure is turned from its marker while it gets up where it lay
  private lag = [new Spring(-0.13), new Spring()]
  private fall = 0
  private key = ''
  private strikeWas = 0
  private flashWas = 0
  private wasClimb = false
  private settle = 0
  private seated = 0
  private mantle = 0
  private readonly rag = new Ragdoll()
  private limp = false
  private wasDead = false
  private rise = -1
  private riseFront = false
  private blend = 0
  private readonly held: { q: T.Quaternion[]; hips: T.Vector3 } = { q: [], hips: V() }
  private readonly drift = V()
  private readonly points = Array.from({ length: 15 }, V)
  private readonly height: number
  private stature = 1
  private way: Way = GAITS.plain
  private shade = 0
  private readonly goalL = V()
  private readonly goalR = V()
  private readonly wq: Record<string, T.Quaternion> = {}
  private readonly wp: Record<string, T.Vector3> = {}

  constructor(model: T.Group, scene: T.Scene, shadowMap: T.Texture, height = 1) {
    this.height = height
    const rig = bindFigure(model)
    this.figure = rig.figure
    this.mesh = rig.mesh
    this.material = rig.material
    this.rest = rig.rest
    this.b = Object.fromEntries(rig.bones) as Record<Joint, T.Bone>
    for (const n of rig.bones.keys()) { this.wq[n] = Q(); this.wp[n] = V() }
    for (const [n, c] of [['ThighL', 'ShinL'], ['ThighR', 'ShinR'], ['ShinL', 'AnkleL'], ['ShinR', 'AnkleR'], ['UpperArmL', 'ForearmL'], ['UpperArmR', 'ForearmR'], ['ForearmL', 'PalmL'], ['ForearmR', 'PalmR']] as [Joint, Joint][]) this.restInv[n] = frame(this.b[c].position, AHEAD, Q()).invert()
    this.braidRest = rig.braid
    if (rig.braid.length) {
      for (let i = 0; i < BRAID; i++) this.braid.push(rig.bones.get(i ? `Braid${i}` : 'Braid')!)
      this.strand = new Strand(rig.braid.slice(1).map((p, i) => p.distanceTo(rig.braid[i])), { stiff: 0.035, drag: 2.4 })
      this.guide = rig.braid.map(V)
    }
    this.feet = [-1, 1].map((side) => ({ at: V(), from: V(), to: V(), yaw: 0, fromYaw: 0, toYaw: 0, s: 1, pitch: 0, tilt: V().set(0, 1, 0), side }))
    this.figure.scale.setScalar(height)
    this.root.add(this.figure)
    this.shadow = new T.Mesh(new T.PlaneGeometry(1.1, 1.1), new T.MeshBasicMaterial({ map: shadowMap, transparent: true, color: 0x18100e, opacity: 0.5, depthWrite: false }))
    this.shadow.rotation.x = -Math.PI / 2
    this.shadow.position.y = 0.05
    this.root.add(this.shadow)
    Object.defineProperty(this.root, 'actor', { value: this }) // for filming and debugging from the page; hidden from clone()
    scene.add(this.root)
  }
  tint(color: number, shade: number) { this.material.color.setHex(color); this.shade = shade }
  uniform(captain: boolean, site: number) {
    this.stature = captain ? 1.11 : 1
    this.material.color.setHex(captain ? [0xe3ccb6, 0xebaa98, 0xb6c7c1, 0xd6c494, 0xa3afb5, 0xe3cb8c][site] : 0xffffff)
  }
  // Forget the last body this figure played (figures are pooled)
  reset() {
    this.fresh = true; this.limp = false; this.rise = -1; this.blend = 0; this.spin = 0; this.thrown = 0; this.drift.set(0, 0, 0); this.key = ''; this.hit.forEach((s) => s.set(0)); this.land.set(0); this.strikeWas = this.flashWas = 0
    this.battle = this.guard = this.water = this.crouch = this.air = 0
  }
  get slash() { return this.slashBlend }
  get fight() { return this.battle }
  get ragdoll() { return this.limp }
  // False while pose() itself moves the root (lying, getting up, walking back to its marker): no frame of that may be skipped
  get steady() { return !this.limp && this.rise < 0 && this.drift.lengthSq() <= 1e-6 }
  get velocity() { return this.vel }
  // Where the body is, which is not where its marker is while it tumbles
  center(out: T.Vector3) { return this.limp ? out.copy(this.rag.p[0]) : out.copy(this.root.position) }
  slope(dx: number, dz: number) {
    const a = this.root.rotation.y, u = dx * Math.cos(a) - dz * Math.sin(a), v = dx * Math.sin(a) + dz * Math.cos(a)
    this.shadow.rotation.set(-Math.PI / 2 - clamp(Math.atan(v), -0.48, 0.48), 0, clamp(Math.atan(u), -0.42, 0.42), 'ZXY')
  }
  // Knock the body from outside: springs on the trunk, or the ragdoll itself when it is already limp
  shove(x: number, z: number, power: number) {
    const a = this.root.rotation.y, u = x * Math.cos(a) - z * Math.sin(a), v = x * Math.sin(a) + z * Math.cos(a)
    if (this.limp) this.rag.punch(this.rag.p[1], va.set(x, 0.35, z).multiplyScalar(power * 60))
    else { this.hit[0].kick(v * power * 5); this.hit[2].kick(-u * power * 5) }
  }

  pose(dt: number, t: number, speed: number, strike: number, o: PoseOptions = {}) {
    const h = clamp(dt, 0.001, 0.08), root = this.root, size = this.height * this.stature, S = root.scale.x * size
    const flat: Floor = () => root.position.y, floor = o.floor ?? flat
    // no one gets up from death: the first living frame after it is a respawn, so nothing of the lying body carries over
    const gone = (o.dead ?? 0) > 0
    if (this.wasDead && !gone) this.reset()
    this.wasDead = gone
    // ---- what the body is really doing, measured from its own path: velocity, acceleration, turn rate
    if (this.fresh || this.last.distanceToSquared(root.position) > 9) {
      this.last.copy(root.position); this.vel.set(0, 0, 0); this.acc.set(0, 0, 0); this.lastYaw = root.rotation.y; this.moving = false
      for (const f of this.feet) { this.home(f, 0, f.at, S); f.at.y = floor(f.at.x, f.at.z); f.s = 1; f.yaw = root.rotation.y; f.pitch = 0 }
    }
    va.copy(root.position).sub(this.last).divideScalar(h); va.y = 0
    if (va.lengthSq() > 260) va.setLength(16)
    this.last.copy(root.position)
    vb.copy(this.vel)
    this.vel.lerp(va, 1 - Math.pow(0.5, h / 0.032))
    vb.sub(this.vel).divideScalar(-h)
    this.acc.lerp(vb.clampLength(0, 34), 1 - Math.pow(0.5, h / 0.07))
    this.yawRate = damp(this.yawRate, clamp(wrap(root.rotation.y - this.lastYaw) / h, -12, 12), 0.05, h)
    this.lastYaw = root.rotation.y
    const yaw = root.rotation.y, cy = Math.cos(yaw), sy = Math.sin(yaw), local = (x: number, z: number): [number, number] => [x * cy - z * sy, x * sy + z * cy]
    const [vx, vz] = local(this.vel.x, this.vel.z), sp = Math.hypot(vx, vz), [ax, az] = local(this.acc.x, this.acc.z), ahead = sp > 0.2 ? -vz / sp : 1

    // ---- smooth state weights
    const airNow = clamp(o.jump ?? 0), swim = !!o.swim, boat = !!o.boat, dead = clamp(o.dead ?? 0), hurt = clamp(o.flash ?? 0)
    this.air = damp(this.air, airNow > 0.02 ? 1 : 0, airNow > 0.02 ? 0.035 : 0.05, h)
    this.crouch = damp(this.crouch, o.sneak ? 1 : 0, 0.07, h)
    this.battle = damp(this.battle, o.inBattle ? 1 : 0, 0.1, h)
    this.guard = damp(this.guard, o.brace && (o.guarding || !o.attack) ? 1 : 0, 0.045, h)
    this.sprint = damp(this.sprint, span(5.6, 8.4, sp), 0.12, h)
    this.slashBlend = damp(this.slashBlend, (o.attack && o.brace && !o.guarding) || strike > 0.005 ? 1 : 0, 0.05, h)
    this.water = damp(this.water, swim ? 1 : 0, 0.1, h)
    this.deep = damp(this.deep, o.submerged ? 1 : 0, 0.14, h)
    this.tired = damp(this.tired, clamp(o.fatigue ?? 0), 0.35, h)
    this.breath += h * mix(1.7, 3.6, Math.max(this.battle * 0.5, this.tired)) // its own clock, so a change of rate never jumps
    this.talk = damp(this.talk, o.talking ? 1 : 0, 0.14, h)
    this.helm = damp(this.helm, o.helm ? 1 : 0, 0.12, h)
    if (airNow > 0.05 && o.vy !== undefined) this.fall = o.vy
    if (airNow < 0.02 && this.fall < -1) { this.land.kick(clamp(-this.fall * 0.45, 0, 7)); if (this.fall < -14) this.brace = 0.45; this.fall = 0 }
    const squash = clamp(this.land.step((this.brace = Math.max(0, this.brace - h)) > 0 ? 0.34 : 0, 2.6, 0.62, h), -0.05, 0.42)
    if (this.wasClimb && !o.climb) this.mantle = 0.5
    this.wasClimb = !!o.climb
    this.mantle = Math.max(0, this.mantle - h)
    if (hurt > this.flashWas + 0.06) this.struck(o.hitZone, o.fall, o.flinch, o.id)
    this.flashWas = hurt

    // ---- a killing or felling blow hands the body to physics; standing up takes it back
    const downNow = o.down ?? 0, limp = dead > 0 || downNow > 0.62
    if (limp && !this.limp) this.collapse(o, S)
    if (!limp && this.limp) this.recover(S)
    this.limp = limp
    if (limp) {
      root.position.add(this.drift)
      this.rag.step(h, o.bed ?? floor, o.parts ?? [], o.wall)
      this.rag.tether(root.position.x, root.position.z, 0.9)
      this.wear(S)
      this.finish(h, t, o, S, hurt, 1)
      return
    }
    // getting up, the body stays where it lay until its feet are under it, then walks itself back to its marker
    // at a walking pace at most: quicker and the feet read it as a run, and the leading leg kicks out straight
    if (this.drift.lengthSq() > 1e-6) { const d = this.drift.length(); if (this.rise < 0 || this.rise > 0.5) this.drift.multiplyScalar(1 - Math.min(d * (1 - Math.pow(0.5, h / (this.rise < 0 ? 0.3 : 0.2))), h * 1.2) / d); root.position.add(this.drift) }

    // ---- the pose, layer by layer
    const p = this.pose_, idle = 1 - span(0.15, 1.1, sp), run = span(2.1, 3.7, sp), spr = this.sprint, bt = this.battle, breathe = Math.sin(this.breath + this.seed) * (1 + this.tired * 1.8)
    p.fill(0)
    p[PLANT] = 1
    const armed = o.armed !== false
    const way = (this.way = typeof o.gait === 'number' ? GAITS[GROWN[Math.abs(Math.floor(o.gait)) % GROWN.length]] : GAITS[o.gait ?? 'plain'])
    const shift = Math.sin(t * 0.47 + this.seed) * idle * (1 - bt)
    // weight and momentum: a body leans by atan(a / g), into the push, against the brake, and into the curve
    const lean = clamp(Math.atan2(-az, G) * 0.5, -0.36, 0.42), bank = clamp(Math.atan2(ax, G) * 0.52, -0.42, 0.42)
    p[HIP] = shift * 0.032; p[HIP + 1] = -0.014 - this.crouch * 0.27 - bt * 0.025 * (1 - run) - squash * 0.75 + breathe * 0.002
    p[ROT] = -lean * 0.62 - ahead * (run * 0.05 + spr * 0.1); p[ROT + 2] = -bank * 0.75 + shift * 0.05
    p[SPINE] = -0.03 - lean * 0.45 - ahead * (run * 0.09 + spr * 0.12) - this.crouch * 0.42 - squash * 0.9 - this.tired * 0.16 + breathe * 0.008; p[SPINE + 2] = -bank * 0.4 - shift * 0.06
    p[CHEST] = -run * 0.05 - this.crouch * 0.14 + breathe * 0.02 - this.tired * 0.08 * (1 + Math.max(0, breathe) * 0.4)
    p[HEAD] = 0.02 + lean * 0.8 + ahead * (run * 0.13 + spr * 0.2) + this.crouch * 0.5 + squash * 0.7 - this.tired * 0.04; p[HEAD + 2] = bank * 0.75
    p[HEAD + 1] = Math.sin(t * 0.6 + this.seed * 2) * Math.max(0, Math.sin(t * 0.23 + this.seed)) * 0.5 * idle * (1 - bt)

    // the stride: feet are planted in the world and the rest of the body follows them
    this.gait(h, S, floor, vx, vz, sp, bt, o, strike > 0.005)
    const [fl, fr] = this.feet.map((f) => { const [x, z] = local(f.at.x - root.position.x, f.at.z - root.position.z); return [x / S, -z / S] }), go = 1 - idle, split = clamp((fr[1] - fl[1]) / 0.9, -1, 1)
    const cyc = this.phase * Math.PI * 4
    p[HIP + 1] += go * mix(Math.cos(cyc - 1.9) * 0.019, -0.03 - Math.cos(cyc - mix(0.36, 0.23, spr) * Math.PI * 2) * 0.042, run)
    p[HIP] += -Math.cos(this.phase * Math.PI * 2 - 1.9) * mix(0.03, 0.012, run) * go
    p[ROT + 1] += split * mix(0.16, 0.3, run) * go; p[ROT + 2] += Math.sin(this.phase * Math.PI * 2 + 0.6) * 0.045 * go
    p[SPINE + 1] -= split * mix(0.2, 0.42, run) * go; p[CHEST + 1] -= split * mix(0.16, 0.34, run) * go; p[HEAD + 1] += split * mix(0.19, 0.44, run) * go
    // arms swing against the legs, bent and driving in a run
    for (const right of [0, 1]) {
      const a = right ? ARM_R : ARM_L, s = (right ? -split : split) * go * ahead * way.swing, drive = Math.max(0, s)
      p[a] = mix(0.02 + breathe * 0.01, -0.06, run) + s * mix(0.62, 1.12, run) + this.crouch * 0.35
      p[a + 1] = 0.09 + breathe * 0.012 + run * 0.12 + Math.abs(bank) * 0.45 + this.crouch * 0.14 + this.tired * Math.max(0, breathe) * 0.05
      p[a + 2] = -run * 0.3 * drive
      p[a + 3] = mix(0.24 + drive * 0.4, 1.4 + drive * 0.45 - Math.max(0, -s) * 0.35, run) + this.crouch * 0.4
    }
    if (armed) p[ARM_R] = mix(p[ARM_R], p[ARM_R] * 0.55, 0.6) // the blade's weight quiets that arm

    // this person's own carriage and tread
    if (way !== GAITS.plain) {
      const step = Math.abs(Math.sin(this.phase * Math.PI * 2)), sway = Math.sin(this.phase * Math.PI * 2 + 0.6), more = way.sway - 1
      p[HIP + 1] += 0.028 // the body stands with soft knees, which on a villager reads as a creeping crouch
      p[SPINE] += way.lean; p[CHEST] += way.chest; p[HEAD] += way.head - way.lean * 0.5
      p[ARM_L + 1] += way.out; p[ARM_R + 1] += way.out; p[ARM_L + 3] += way.bend; p[ARM_R + 3] += way.bend
      p[HIP + 1] += go * way.bounce * (step - 0.6)
      p[HIP] += go * sway * 0.024 * more; p[ROT + 2] += go * sway * 0.05 * more; p[SPINE + 2] -= go * sway * 0.035 * more
      p[HIP] += shift * 0.03 * more // and standing, the weight goes further over
    }

    let key = 'move'
    const c = this.clip_, layer = (w: number) => { for (let i = 0; i < CHANNELS; i++) p[i] = mix(p[i], c[i], w) }
    // everyday life: small idles for the people who are only standing, and whatever their day has them doing
    const act = this.talk > 0.4 ? 'talk' : o.act, calm = idle * (1 - bt) * (1 - this.air) * (1 - this.water)
    // work that plants the feet or sits down waits until they have stopped walking
    // the two-handed talk would be held out in front on the march
    if (act && ACTS[act] && !(act === 'talk' && sp > 0.3) && (MOVING.has(act) || sp < 0.3) && !swim && !boat && !o.climb && this.air < 0.5) { ACTS[act](t, this.seed, p); key = 'act' + act }
    else if (calm > 0.9 && !boat && !o.climb && !o.move && !o.glide && !this.crouch) {
      const slot = t * 0.075 + this.seed, n = Math.floor(slot), k = slot - n
      if (k < 0.42 && n % 2 === 0) { ACTS[IDLES[(n >> 1) % IDLES.length]](t, this.seed, p); key = 'idle' + n }
    }

    // airborne: tuck on the way up, reach for the ground on the way down
    if (this.air > 0.01 && !swim && !o.glide && !o.climb) {
      const vy = o.vy ?? 0, up = clamp(vy / 6), dn = clamp(-vy / 9), hang = 1 - Math.max(up, dn), w = this.air, far = span(3, 8, sp)
      c.set(p); c[PLANT] = 0
      c[ROT] = -0.12 * up + 0.1 * dn - far * 0.1; c[SPINE] = -0.12 - 0.22 * hang - 0.08 * up; c[HEAD] = 0.1 - 0.25 * dn
      c.set([mix(0.55, 1.45, up) + far * 0.35 - dn * 0.4, 0.06, 0.5 + 1.0 * up + 0.35 * hang - dn * 0.3, -0.35 + dn * 0.5], LEG_L)
      c.set([mix(0.15, -0.35, up) - far * 0.45 + dn * 0.25, 0.06, 0.55 + 0.35 * up + hang * 0.75 - dn * 0.3, -0.6 + dn * 0.7], LEG_R)
      const flap = Math.sin(t * 13) * dn * clamp((-vy - 9) / 8) * 0.35
      c.set([mix(0.35, 1.7, up) + dn * 0.7 + flap, 0.35 + 0.95 * dn + 0.3 * hang, 0, 0.7 - 0.3 * dn], ARM_L)
      c.set([mix(0.1, -0.35, up) + dn * 1.1 - flap, 0.4 + 0.95 * dn + 0.3 * hang, 0, 0.8 - 0.35 * dn], ARM_R)
      const fly = span(2.5, 8, -vy), ready = fly * (1 - span(0.1, 0.26, (o.high ?? 9) / Math.max(1, -vy))), live = fly * (1 - ready)
      c[ROT] -= span(7, 17, -vy) * 0.4 * (1 - ready)
      for (const i of [0, 1]) {
        const arm = i ? ARM_R : ARM_L, leg = i ? LEG_R : LEG_L, a = t * 7.5 + this.seed + i * Math.PI, b = t * 6 + this.seed + i * Math.PI
        c[arm] += Math.sin(a) * 0.9 * live; c[arm + 1] += Math.cos(a) * 0.45 * live
        c[leg] = mix(c[leg] + ((i ? -0.45 : 0.45) + Math.sin(b) * 0.7) * live, 1.15, ready); c[leg + 2] = mix(c[leg + 2] + (0.3 + Math.cos(b) * 0.65) * live, 1.4, ready)
      }
      layer(w); key = 'air'
    }
    if (o.glide) { // laid out on the air, arms swept back; the wind never lets her hang still
      const bf = Math.sin(t * 6.4) * 0.03 + Math.cos(t * 9.7) * 0.02, bk = o.glideBank ?? 0, sw = Math.sin(t * 1.3 + this.seed), drift = Math.sin(t * 2.4), trim = Math.sin(t * 3.7) * 0.08 + Math.sin(t * 5.9) * 0.05
      c.fill(0); c[ROT] = -1.38 + bf + sw * 0.05; c[ROT + 1] = sw * 0.08; c[ROT + 2] = -bk * 1.5 + drift * 0.06; c[HIP + 1] = -0.1; c[SPINE] = 0.14; c[HEAD] = 0.8; c[HEAD + 2] = bk * 0.7
      c.set([-0.95 - bk + trim, 0.42 + bf + sw * 0.14, -0.2, 0.18], ARM_L); c.set([-0.95 + bk - trim, 0.42 - bf - sw * 0.14, -0.2, 0.18], ARM_R)
      c.set([-0.05 + drift * 0.25, 0.16, 0.3 + Math.max(0, sw) * 0.6, -0.8], LEG_L); c.set([-0.12 - drift * 0.25, 0.16, 0.3 + Math.max(0, -sw) * 0.6, -0.8], LEG_R)
      layer(1); key = 'glide'
    }
    if (o.climb) {
      const rate = o.climbRate ?? 0
      this.climbPhase += h * Math.min(3.8, Math.abs(rate)) * 2.2
      const s = Math.sin(this.climbPhase), hang = o.hang ? 1 : 0, sway = Math.sin(t * 2.1) * 0.08 * hang
      // she lies to the slope of the face: how much farther off it is at the shoulders than at the shins
      const lie = clamp(Math.atan2(this.face(floor, S, 0, root.position.y + 1.4 * S) - this.face(floor, S, 0, root.position.y + 0.4 * S), 1), 0, 0.8)
      c.fill(0); c[ROT] = -0.12 - lie * 0.85; c[ROT + 1] = s * 0.16; c[ROT + 2] = s * 0.12 + sway; c[SPINE + 2] = -s * 0.2; c[HEAD] = 0.5 + lie * 0.6; c[HIP] = s * 0.07 * (1 - hang); c[HIP + 1] = -0.05 - hang * 0.06 + Math.abs(s) * 0.05
      c.set([mix(2.25 - s * 0.7, 2.95, hang), 0.22, 0, mix(1.0 + s * 0.65, 0.12, hang)], ARM_L); c.set([mix(2.25 + s * 0.7, 2.95, hang), 0.22, 0, mix(1.0 - s * 0.65, 0.12, hang)], ARM_R)
      c.set([mix(0.95 + s * 0.85, 0.1, hang), mix(0.45, 0.32, hang), mix(1.45 + s * 0.85, 0.25, hang), -0.25], LEG_L); c.set([mix(0.95 - s * 0.85, 0.05, hang), mix(0.45, 0.32, hang), mix(1.45 - s * 0.85, 0.3, hang), -0.25], LEG_R)
      layer(1); key = 'climb'
    } else if (this.mantle > 0 && !swim && airNow < 0.1) { CLIPS.mantle(1 - this.mantle / 0.5, c); layer(1); key = 'mantle' }
    if (this.water > 0.004) {
      this.stroke = (this.stroke + h * (0.42 + clamp(speed, 0, 5) * 0.13)) % 1
      swimPose(this.stroke, speed, this.deep, o.diveVelocity ?? 0, c); layer(this.water)
    }
    if (boat) {
      const r = o.rowing ?? 0
      c.fill(0); c[HIP + 1] = -0.52; c[SPINE] = -0.12 - r * 0.34; c[SPINE + 1] = r * 0.12; c[HEAD] = 0.12 + r * 0.2
      c.set([0.95 + r * 0.55, 0.1, 0, 0.75 - r * 0.45], ARM_L); c.set([1.05 + r * 0.55, 0.05, 0, 0.8 - r * 0.45], ARM_R); c.set([1.42, 0.2, 1.05, 0], LEG_L); c.set([1.42, 0.2, 1.05, 0], LEG_R)
      layer(1); key = 'boat'
    }
    if (this.helm > 0.01) { const a = clamp(o.steer ?? 0, -1, 1); p.set([mix(p[ARM_R], 0.8, this.helm), mix(p[ARM_R + 1], 0.2 + a * 0.35, this.helm), 0, mix(p[ARM_R + 3], 0.9, this.helm)], ARM_R); p[SPINE + 1] -= a * 0.28 * this.helm }
    const cast = o.cast ?? 0, reel = o.reel ?? 0
    if (!swim && (cast > 0 || o.bite || reel > 0)) {
      const whip = cast > 0 && cast < 1 ? mix(2.6, 0.75, ease(cast * 1.6)) : 0.85, wind = Math.sin(t * 8) * reel
      p.set([whip + (o.bite ? Math.max(0, Math.sin(t * 18)) * 0.4 : 0) + reel * 0.35, 0.05, 0, 0.85], ARM_R); p.set([0.95 + wind * 0.22, -0.05, 0, 1.2 + Math.cos(t * 8) * 0.25 * reel], ARM_L); p[SPINE] += reel * 0.26
    }
    if (o.reach) { const r = Math.sin(clamp(o.reach) * Math.PI); p[HIP + 1] -= 0.36 * r; p[SPINE] -= 0.62 * r; p[SPINE + 1] += (o.reachYaw ?? 0) * 0.5 * r; p[ARM_R] = mix(p[ARM_R], 1.05, r); p[ARM_R + 3] = mix(p[ARM_R + 3], 0.18, r); p[ARM_L] = mix(p[ARM_L], 0.2, r) }

    // a named manoeuvre owns the whole body while it runs
    const m = o.move
    if (m && CLIPS[m.id] && !swim && !boat) { CLIPS[m.id](m.k, c); if ((m.side ?? 1) < 0) MIRROR_SIDE(c); layer(1); key = m.id + (m.side ?? '') }
    this.tumble = !!m && !!CLIPS[m.id] && !swim && !boat && m.id !== 'slide'

    // ---- fighting: ready stance, guards, wind-ups and cuts, all as paths of the blade
    const zone = o.zone ?? 'top', free = (1 - this.water) * (boat || o.climb || o.glide ? 0 : 1) * (m && m.id !== 'slide' ? 0.15 : 1), power = o.heavy ? 1.22 : 1
    if (free > 0.01 && armed) {
      const jog = 1 - run * 0.85, bob = Math.sin(t * 3.4 + this.seed) * 0.012
      if (bt > 0.01) { hold(READY, p, bt * free * jog); p[HAND + 1] += bob; p[HIP + 1] += bob * 0.6 * idle * bt; p[ARM_L] = mix(p[ARM_L], 0.75, bt * jog * free); p[ARM_L + 1] = mix(p[ARM_L + 1], 0.3, bt * jog * free); p[ARM_L + 3] = mix(p[ARM_L + 3], 1.35, bt * jog * free) }
      if (this.guard > 0.01) {
        hold(GUARDS[o.guardZone ?? 'top'], p, this.guard * free)
        const jolt = Math.sin(clamp((o.blockFx ?? 0) / 0.35) * Math.PI)
        p[HAND + 2] += jolt * 0.14; p[HAND + 1] -= jolt * 0.06; p[SPINE] += jolt * 0.2; p[HIP + 2] += jolt * 0.07
        p[ARM_L] = mix(p[ARM_L], 1.0, this.guard * free); p[ARM_L + 3] = mix(p[ARM_L + 3], 1.5, this.guard * free)
        key += 'g' + (o.guardZone ?? 'top')
      }
      const wind = o.attack && o.brace && !o.guarding ? 1 : clamp(Math.max((o.coil ?? 0) * 1.6, (o.charge ?? 0) * 2.2))
      if (wind > 0.01) { hold(CUTS[zone][0], p, wind * free, power * (1 + 0.12 * clamp(o.charge ?? 0))); key += 'w' + zone }
      if (strike > 0.005) {
        const k = 1 - clamp(strike), combo = (o.combo ?? 0) % 4
        swing(zone, o.landed ? 0.16 + 0.84 * k : k, p, free * (1 - span(0.72, 1, k)), power) // a blow already landed starts at contact
        key += 's' + zone
        // third light: the cut carries on into a full turn; fourth: the arc rides a leap
        if (combo === 2 && !o.attack && (zone === 'left' || zone === 'right')) { p[ROT + 1] += (zone === 'right' ? 1 : -1) * Math.PI * 2 * ease(k / 0.62); p[PLANT] *= 1 - Math.sin(clamp(k / 0.62) * Math.PI); p.set([0.35, 0.1, 0.7, 0], LEG_L); p.set([0.1, 0.1, 0.8, -0.2], LEG_R) }
        if (combo === 3 && !o.attack) { const u = Math.sin(clamp(k / 0.42) * Math.PI); p[HIP + 1] += u * 0.42; p[PLANT] *= 1 - clamp(u * 2.2); p.set([1.1, 0.1, 1.3, -0.3], LEG_L); p.set([-0.35, 0.05, 1.1, -0.5], LEG_R) }
      }
      const pf = Math.sin(clamp(o.parry ?? 0) * Math.PI)
      if (pf > 0.01) { p[CHEST + 1] += 0.5 * pf; p[HAND] += 0.22 * pf; p[HAND + 1] += 0.14 * pf; p[BLADE] += 0.8 * pf }
    }
    const worn = this.tired * Math.max(bt, this.guard) * free // a tired fighter folds, the guard sags, the breath shows in the stance too
    p[SPINE] -= worn * (0.16 + breathe * 0.012); p[HAND + 1] -= worn * 0.1; p[HIP + 1] -= worn * 0.03
    if (o.bow && free > 0.01 && (bt > 0.3 || strike > 0.005 || o.coil || o.charge)) { // side on to the target, string hand to the jaw, loosed on the strike
      const w = free * Math.max(bt * 0.75, strike, clamp((o.coil ?? 0) + (o.charge ?? 0) * 2)), pull = strike > 0.005 ? 0.25 : clamp(0.35 + (o.coil ?? 0) + (o.charge ?? 0) * 1.4)
      p[SPINE + 1] = mix(p[SPINE + 1], -0.55, w); p[CHEST + 1] = mix(p[CHEST + 1], -0.45, w); p[HEAD + 1] = mix(p[HEAD + 1], 0.95, w)
      for (const [i, v] of [[ARM_L, 1.5], [ARM_L + 1, 0.95], [ARM_L + 2, 0], [ARM_L + 3, 0.06], [ARM_R, 1.42], [ARM_R + 1, mix(-0.5, 0.75, pull)], [ARM_R + 2, 0], [ARM_R + 3, mix(0.5, 2.35, pull)]] as const) p[i] = mix(p[i], v, w)
      key += 'bow'
    }
    if (o.aim && free > 0.01) { hold(AIM, p, clamp(o.aim) * free); key += 'aim' }
    if (o.both) p[TWO] = Math.max(p[TWO], p[GRIP])
    if (o.drum) { const beat = Math.max(0, Math.sin(t * 9 + this.seed)) * 0.35; p.set([0.55 + beat, 0.12, 0, 1.25 - beat], ARM_L); p.set([0.75 - beat, 0.1, 0, 1.15 + beat], ARM_R); p[GRIP] = p[TWO] = 0 }
    if (o.own) { p[ARM_L] += o.own * 0.5; p[ARM_L + 1] += o.own * 0.25; p[ARM_L + 3] += Math.abs(o.own) * 0.4; p[ROT + 1] += o.own * 0.4; p[HEAD + 1] -= o.own * 0.4 }
    if ((o.stun ?? 0) > 0.02 && this.rise < 0 && m?.id !== 'pinned') { // staggered: knees go, arms hang, the head rolls
      // the slump waits for the recoil, or the two cancel and a heavy blow shows nothing
      const w = clamp((o.stun ?? 0) * 3) * (1 - clamp(Math.max(Math.abs(this.hit[0].x), Math.abs(this.hit[2].x)) * 2.5)), r = Math.sin(t * 7 + this.seed)
      p[HIP + 1] -= 0.15 * w; p[HIP] += r * 0.05 * w; p[SPINE] = mix(p[SPINE], -0.42 + r * 0.06, w); p[ROT + 2] += r * 0.09 * w; p[HEAD] = mix(p[HEAD], -0.35, w); p[HEAD + 2] += Math.cos(t * 5) * 0.18 * w
      p[GRIP] *= 1 - w; for (const a of [ARM_L, ARM_R]) { p[a] = mix(p[a], 0.35 + r * 0.12, w); p[a + 1] = mix(p[a + 1], 0.4, w); p[a + 3] = mix(p[a + 3], 0.5, w) }
      key += 'stun'
    }
    const old = o.stoop ?? 0 // a back bent by years: the head comes up to see ahead and the hands hang forward
    if (old) {
      const up = 1 - span(0.1, 0.45, -p[HIP + 1]) // seated or crouched hips stay where they are, and so do the hands by the ground
      p[SPINE] -= old * 1.5 * mix(0.35, 1, up); p[CHEST] -= old * 0.9 * up; p[HEAD] += old * 1.7 * mix(0.35, 1, up); p[HIP + 1] -= old * 0.2 * up; p[HIP + 2] += old * 0.3 * up
      for (const a of [ARM_L, ARM_R]) { p[a] += old * 0.9 * up; p[a + 3] += old * 0.6 * up }
    }
    // recoil from blows
    const [hx, hy, hz, hh, ha] = this.hit.map((s, i) => clamp(s.step(0, RECOIL[i][0], RECOIL[i][1], h), -1, 1))
    p[ROT] += hx * 0.25; p[SPINE] += hx * 0.65; p[CHEST] += hx * 0.6; p[HEAD] -= hh * 0.3; p[HIP + 2] += hx * 0.16; p[HIP + 1] -= Math.abs(hx) * 0.07; p[SPINE + 1] += hy * 0.6; p[CHEST + 1] += hy * 0.5; p[ROT + 2] += hz * 0.35; p[SPINE + 2] += hz * 0.5; p[HEAD + 2] -= hz * 0.6
    if (Math.abs(ha) > 0.01) { // thrown arms: a hard blow even opens the grip, never in the middle of one's own cut
      const loose = strike > 0.005 ? 0 : clamp(Math.abs(ha) * 1.5)
      p[TWO] *= 1 - loose
      p[ARM_L] += ha * 1.1; p[ARM_L + 1] += Math.abs(ha) * 0.8; p[ARM_L + 3] += Math.abs(ha) * 0.3
      if (strike <= 0.005) { p[ARM_R] += ha * 0.9; p[ARM_R + 1] += Math.abs(ha) * 0.7; p[ARM_R + 3] += Math.abs(ha) * 0.3 }
    }
    if (this.rise >= 0) {
      this.rise += h / 0.62
      if (this.rise >= 1) this.rise = -1
      else { (this.riseFront ? CLIPS.riseFront : CLIPS.riseBack)(this.rise, c); layer(1 - span(0.85, 1, this.rise)); key = 'rise' }
    }
    // gaze leads the body
    this.lookX = damp(this.lookX, clamp(o.lookYaw ?? 0, -1.15, 1.15), 0.09, h); this.lookY = damp(this.lookY, clamp(o.lookPitch ?? 0, -0.5, 0.45), 0.09, h)
    const live = m || this.water > 0.3 || this.rise >= 0 ? 0 : 1
    if (act) p[HEAD] = mix(p[HEAD], 0.08, span(0.05, 0.4, Math.abs(this.lookX)) * 0.75 * live) // looking at someone lifts the eyes from the work
    p[HEAD + 1] += this.lookX * 0.75 * live; p[CHEST + 1] += this.lookX * 0.2 * live; p[HEAD] += this.lookY * live

    const cutNow = key !== this.key || strike > this.strikeWas + 0.4, quick = /s(top|left|right|low|thrust)$/.test(key)
    // taking up or leaving a piece of work is slower than a fighting change: a body sits down, it does not snap there
    if (cutNow) this.settle = !this.fresh && (key.startsWith('act') || this.key.startsWith('act')) ? 0.6 : 0
    this.settle = Math.max(0, this.settle - h)
    if (cutNow) for (const i of [ROT, ROT + 1, ROT + 2]) { const lap = Math.round((this.inertia.out[i] - p[i]) / (Math.PI * 2)) * Math.PI * 2; if (lap) this.inertia.shift(i, lap) }
    this.key = key; this.strikeWas = strike
    // a figure with no past (new, or taken from the pool) is simply in its pose: nothing of the last body carries over
    const out = this.inertia.solve(p, cutNow || this.fresh, this.fresh ? 0.001 : quick ? 0.035 : this.settle > 0 ? 0.2 : 0.085, this.fresh ? 1 : h)
    this.fresh = false
    // palms that belong on something: the top of a vault, the ground in a slide or skid, the rock face in a climb
    for (const pin of this.pins) pin.want = 0
    const [left] = this.pins, face = root.rotation.y, down = (x: number, z: number, w: number) => { left.at.set(root.position.x + (x * Math.cos(face) + z * Math.sin(face)) * S, 0, root.position.z + (-x * Math.sin(face) + z * Math.cos(face)) * S); left.at.y = floor(left.at.x, left.at.z) + 0.05; left.want = w }
    if (m && !swim && !boat) {
      if (m.id === 'vault' && m.at) { left.at.set(m.at.x, m.at.y + 0.04, m.at.z); left.want = span(0.05, 0.22, m.k) * (1 - span(0.6, 0.8, m.k)) }
      else if (m.id === 'slide') down(-0.55, 0.42, span(0.08, 0.3, m.k))
      else if (m.id === 'skid') down(-0.42, 0.34, span(0.08, 0.3, m.k) * (1 - span(0.65, 0.9, m.k)))
    }
    if (o.climb) this.pins.forEach((pin, i) => {
      const side = i ? 1 : -1, y = root.position.y + (1.45 - side * Math.sin(this.climbPhase) * (o.hang ? 0 : 0.27)) * S, d = this.face(floor, S, side * 0.22, y)
      if (d < 1.1) { pin.at.set(root.position.x + (side * 0.22 * Math.cos(face) - (d - 0.02) * Math.sin(face)) * S, y, root.position.z + (-side * 0.22 * Math.sin(face) - (d - 0.02) * Math.cos(face)) * S); pin.want = 1 }
    })
    for (const pin of this.pins) pin.w = damp(pin.w, pin.want, 0.04, h)
    this.apply(out, S, floor, h, o.carry ?? -0.55)
    if (this.blend > 0) { // out of the ragdoll: from where the body lay into the first frames of getting up
      this.blend = Math.max(0, this.blend - h / 0.34)
      const w = ease(this.blend)
      this.each((bone, i) => bone.quaternion.slerp(this.held.q[i], w))
      this.b.Hips.position.lerp(this.held.hips, w)
    }
    this.finish(h, t, o, S, hurt, 0)
  }

  // How far ahead the rock face is at this height, in body units; 1.2 where there is none within reach
  private face(floor: Floor, S: number, side: number, y: number) {
    const a = this.root.rotation.y, p = this.root.position, c = Math.cos(a), s = Math.sin(a)
    let d = -0.2
    while (d < 1.2 && floor(p.x + (side * c - d * s) * S, p.z + (-side * s - d * c) * S) < y) d += 0.05
    return d
  }
  // Where a foot wants to be: under its hip, wider and staggered in a fighting stance
  private home(f: Foot, bt: number, out: T.Vector3, S: number, yaw = this.root.rotation.y) {
    const x = f.side * (0.098 + 0.095 * bt + this.way.wide), z = (f.side < 0 ? -0.19 : 0.2) * bt, c = Math.cos(yaw), s = Math.sin(yaw)
    return out.set(this.root.position.x + (x * c + z * s) * S, 0, this.root.position.z + (-x * s + z * c) * S)
  }
  // A spot astride the edge of a tread is slid along the foot until the whole sole is on one side of it
  private seat(at: T.Vector3, yaw: number, floor: Floor, S: number) {
    const fx = -Math.sin(yaw) * S, fz = -Math.cos(yaw) * S
    for (const k of SEAT) {
      const x = at.x + fx * k, z = at.z + fz * k, toe = floor(x + fx * 0.22, z + fz * 0.22), heel = floor(x - fx * 0.1, z - fz * 0.1)
      // a slope runs evenly from heel to toe, a step does not
      if (Math.abs(toe - heel) > 0.08 && Math.abs(floor(x + fx * 0.06, z + fz * 0.06) - (toe + heel) / 2) > 0.035) continue
      at.x = x; at.z = z
      break
    }
    return at
  }
  // The height a swinging foot keeps at (x, z): over the ground there, and over the edge of a step just behind or ahead on its way
  private over(floor: Floor, f: Foot, x: number, z: number, S: number) {
    const here = floor(x, z), dx = f.to.x - f.from.x, dz = f.to.z - f.from.z, len = Math.hypot(dx, dz)
    let edge = -Infinity
    if (len > 0.05) for (const k of PATH) {
      const h = floor(x + (dx / len) * k * S, z + (dz / len) * k * S)
      if (h - here > Math.abs(k) * S + 0.03) edge = Math.max(edge, h - Math.max(0, Math.abs(k) - 0.19) * 1.5 * S) // no slope is that steep: a step
    }
    return Math.max(here - 0.02, edge > f.from.y ? mix(f.from.y, edge, clamp(f.s * 8)) : edge) // it lifts to an edge, not in one frame
  }
  // Footfalls. Moving: each foot is locked to the ground for its share of the stride and then swings to where the body will be. Standing:
  // it stays put until the body has shifted or turned too far, then takes a corrective step. Any direction works: ahead, back, sideways.
  private gait(h: number, S: number, floor: Floor, vx: number, vz: number, sp: number, bt: number, o: PoseOptions, striking: boolean) {
    const run = span(2.1, 3.7, sp), spr = span(5.6, 8.8, sp), pace = sp / Math.max(0.6, S)
    // villagers walk in shorter, quicker steps, or the long reach sinks their hips into a creeping crouch
    const short = this.way === GAITS.plain ? 1 : mix(1.45, 1, run)
    const freq = Math.min(2.35, pace < 1 ? 0.66 + 0.33 * pace : 0.85 + 0.142 * pace) * (1 + this.crouch * 0.18) * this.way.step * short, duty = mix(mix(0.64, 0.57, span(0.6, 2, sp)), mix(0.35, 0.22, spr), run)
    const off = this.air > 0.5 || this.water > 0.5 || !!o.boat || !!o.climb, heel = 1 - 0.8 * bt * (1 - run) // on guard the foot lands nearly flat
    if (!this.moving && sp > 0.34) { // lead with the foot that is furthest behind
      this.moving = true
      const d = this.feet.map((f) => (f.at.x - this.root.position.x) * this.vel.x + (f.at.z - this.root.position.z) * this.vel.z)
      this.phase = d[0] < d[1] ? duty : duty + 0.5
    } else if (this.moving && sp < 0.16) { this.moving = false; for (const f of this.feet) if (f.s < 1) { f.from.copy(f.at); f.fromYaw = f.yaw; f.s = 0.3; this.home(f, bt, f.to, S); f.toYaw = this.root.rotation.y } }
    if (this.moving) this.phase = (this.phase + freq * h) % 1
    const hop = Math.sin(Math.PI * clamp((this.thrown = Math.max(0, this.thrown - h)) / 0.26)) // knocked off its feet: they come along and land again
    this.feet.forEach((f, i) => {
      const yaw = this.root.rotation.y + (bt > 0.5 && !this.moving ? -f.side * 0.42 * bt : 0) - f.side * 0.08
      if (off) { this.home(f, bt, f.at, S); f.at.y = this.root.position.y; f.s = 1; f.yaw = yaw; f.pitch = 0; return }
      if (this.thrown > 0) { this.home(f, bt, f.at, S); f.at.y = floor(f.at.x, f.at.z) + hop * (i ? 0.16 : 0.07) * S; f.s = 1; f.yaw = yaw; f.pitch = -hop * 0.4; return }
      const ahead = sp > 0.2 ? clamp(-vz / sp, -1, 1) : 1
      if (this.moving) {
        const ph = (this.phase + i * 0.5) % 1
        if (ph < duty) {
          if (f.s < 1) { f.s = 1; f.at.y = floor(f.at.x, f.at.z) }
          const u = ph / duty
          // heel strike, flat, then the heel peels off and the toe pushes
          f.pitch = ahead > 0 ? (mix(0.32, 0.12, run) * heel * (1 - span(0, 0.18, u)) - span(mix(0.62, 0.42, run), 1, u) * mix(0.62, 1.0, run)) * ahead : -span(0.7, 1, u) * 0.25 - (1 - span(0, 0.25, u)) * 0.3
        } else {
          if (f.s >= 1) { f.from.copy(f.at); f.fromYaw = f.yaw; f.s = 0 }
          f.s = clamp((ph - duty) / (1 - duty), 0, 0.999)
          const left = ((1 - f.s) * (1 - duty)) / freq, lead = left + (duty / freq) * 0.46
          this.home(f, bt * (1 - run) * 0.6, f.to, S, this.root.rotation.y + clamp(this.yawRate * left, -0.6, 0.6))
          // a fencer's step stays short, or the lead leg kicks out: most of all in the 80 ms glide of a strike, which reads as a sprint
          const cap = Math.min(1, ((striking ? 0.3 : bt > 0.5 && run < 0.5 ? 0.42 : Infinity) * S) / (sp * lead + 1e-6))
          f.to.x += this.vel.x * lead * cap; f.to.z += this.vel.z * lead * cap
          this.seat(f.to, yaw, floor, S)
          const e = ease(clamp(f.s * 1.06 - 0.03)), y0 = f.from.y, y1 = floor(f.to.x, f.to.z), rise = mix(0.075, 0.2 + spr * 0.13, striking ? 0 : run) * S * (1 + this.crouch * 0.4) * this.way.lift
          const x = mix(f.from.x, f.to.x, e), z = mix(f.from.z, f.to.z, e)
          f.at.set(x, Math.max(mix(y0, y1, e), this.over(floor, f, x, z, S)) + Math.sin(Math.PI * Math.pow(f.s, mix(0.8, 0.62, run))) * rise, z)
          f.yaw = f.fromYaw + wrap(yaw - f.fromYaw) * e
          f.pitch = ahead > 0 ? mix(-mix(0.62, 1.25, run), mix(0.32, 0.14, run) * heel, span(0.12, 0.92, f.s)) * ahead : -0.25
          return
        }
        f.yaw += wrap(yaw - f.yaw) * (1 - Math.exp(-h * 2))
      } else {
        const other = this.feet[1 - i]
        if (f.s < 1) {
          f.s = Math.min(1, f.s + h / 0.24)
          this.seat(this.home(f, bt, f.to, S), yaw, floor, S)
          const e = ease(f.s)
          f.at.set(mix(f.from.x, f.to.x, e), mix(f.from.y, floor(f.to.x, f.to.z), e) + Math.sin(f.s * Math.PI) * 0.06 * S, mix(f.from.z, f.to.z, e)); f.yaw = f.fromYaw + wrap(yaw - f.fromYaw) * e; f.pitch = -Math.sin(f.s * Math.PI) * 0.35
          if (f.s >= 1) f.pitch = 0
        } else {
          f.pitch = damp(f.pitch, 0, 0.05, h)
          this.seat(this.home(f, bt, va, S), yaw, floor, S)
          const d = Math.hypot(va.x - f.at.x, va.z - f.at.z), a = Math.abs(wrap(yaw - f.yaw))
          if ((d > 0.1 * S || a > 0.42) && other.s >= 1 && (d > 0.2 * S || Math.hypot(other.at.x - this.seat(this.home(other, bt, vb, S), other.yaw, floor, S).x, other.at.z - vb.z) <= d + 0.02)) { f.from.copy(f.at); f.fromYaw = f.yaw; f.s = 0 }
          f.at.y = damp(f.at.y, floor(f.at.x, f.at.z), 0.03, h)
        }
      }
      // a planted foot never trails further than the leg can reach; standing or slowing, a far one is drawn up, or a lunge ends on one knee
      // A strike drags the rear foot up sooner: the glide would otherwise leave it far back and sit her on that knee
      this.home(f, 0, va, S)
      const dx = f.at.x - va.x, dz = f.at.z - va.z, d = Math.hypot(dx, dz), reach = this.moving ? mix(0.42, mix(0.66, 0.5, bt), span(0.8, 1.6, sp)) : 0.42, far = f.s < 1 ? 0.66 * S : Math.max(reach * S, Math.min((striking ? 0.42 : 0.66) * S, d - 2.4 * S * h))
      if (d > far) { f.at.x = va.x + (dx * far) / d; f.at.z = va.z + (dz * far) / d; if (f.s >= 1) this.seat(f.at, f.yaw, floor, S); f.at.y = floor(f.at.x, f.at.z) }
    })
    for (const f of this.feet) if (o.near !== false) { const y = floor(f.at.x, f.at.z); f.tilt.lerp(va.set(this.grade(floor, f.at, y, 0.12, 0), 1, this.grade(floor, f.at, y, 0, 0.12)).normalize(), 1 - Math.exp(-h * 18)) }
  }
  // How the ground falls from the sole towards one side; by an edge it is taken from the other, and a sole on a tread stays level
  private grade(floor: Floor, at: T.Vector3, y: number, dx: number, dz: number) {
    let a = (y - floor(at.x + dx, at.z + dz)) / (dx + dz)
    if (Math.abs(a) > 0.3) { const b = (floor(at.x - dx, at.z - dz) - y) / (dx + dz); if (Math.abs(a - b) > 0.5 && Math.abs(b) < Math.abs(a)) a = b }
    return clamp(a, -0.8, 0.8)
  }

  // Channels to bones: trunk first, then legs reach for the planted feet and the sword arm for its path
  private apply(p: Float32Array, S: number, floor: Floor, h: number, carry: number) {
    const { b, wq, wp, root } = this, yaw = root.rotation.y, cy = Math.cos(yaw), sy = Math.sin(yaw), base = this.rest.get('Hips')!, plant = clamp(p[PLANT])
    const goals = this.feet.map((f, i) => {
      const x = (f.at.x - root.position.x) / S, z = (f.at.z - root.position.z) / S, y = (f.at.y - root.position.y) / S, a = wrap(f.yaw - yaw)
      const g = i ? this.goalR : this.goalL, tilt = i ? vd : vc
      tilt.set(f.tilt.x * cy - f.tilt.z * sy, f.tilt.y, f.tilt.x * sy + f.tilt.z * cy)
      const q = i ? qb : qa
      q.setFromUnitVectors(UP, tilt).multiply(turn(f.pitch, a, 0, qc, 'YXZ'))
      // the ankle over the sole, turned about the ball when the heel is up and about the heel when the toe is
      const pivot = f.pitch < 0 ? -0.13 : 0.06
      ve.set(0, 0.088, -pivot).applyQuaternion(q)
      const ca = Math.cos(a), sa = Math.sin(a)
      g.set(x * cy - z * sy + pivot * sa + ve.x, y + ve.y + (f.pitch < 0 ? 0 : 0.004), x * sy + z * cy + pivot * ca + ve.z)
      const put = (i ? ARM_R : ARM_L) + STEP
      g.x += f.side * p[put]; g.z -= p[put + 1]
      return { g, q, a }
    })
    // the hips sink until both legs can reach the ground under them
    let need = 0
    const most = this.way === GAITS.plain ? 0.785 : 0.798
    if (plant > 0.05) goals.forEach(({ g }, i) => { if (this.feet[i].s < 1 && this.moving) return; const hx = (i ? 0.095 : -0.095) + p[HIP], flat = Math.hypot(g.x - hx, g.z - p[HIP + 2]), top = g.y + Math.sqrt(Math.max(0.05, most * most - flat * flat)); need = Math.max(need, base.y - 0.047 + p[HIP + 1] - top) })
    need = Math.min(need, 0.64) // a foot far below (a ledge, a tall step) hangs instead of pulling her to her knees
    this.drop = need > this.drop ? damp(this.drop, need, 0.018, h) : damp(this.drop, need, 0.06, h)
    b.Hips.position.set(base.x + p[HIP], base.y + p[HIP + 1] - this.drop * plant, base.z + p[HIP + 2])
    turn(p[ROT], p[ROT + 1], p[ROT + 2], b.Hips.quaternion, 'YXZ')
    turn(p[SPINE], p[SPINE + 1], p[SPINE + 2], b.Spine.quaternion, 'YXZ')
    turn(p[CHEST], p[CHEST + 1], p[CHEST + 2], b.Chest.quaternion, 'YXZ')
    turn(p[HEAD] * 0.42, p[HEAD + 1] * 0.42, p[HEAD + 2] * 0.42, b.Neck.quaternion, 'YXZ')
    turn(p[HEAD] * 0.58, p[HEAD + 1] * 0.58, p[HEAD + 2] * 0.58, b.Skull.quaternion, 'YXZ')
    this.world('Hips'); this.world('Spine', 'Hips'); this.world('Chest', 'Spine')
    const ground = (floor(root.position.x, root.position.z) - root.position.y) / S
    if (this.tumble) { // head, shoulders and back roll over the ground, never through it
      let low = wp.Hips.y - 0.13
      this.world('Neck', 'Chest'); this.world('Skull', 'Neck')
      low = Math.min(low, wp.Skull.y + va.set(0, 0.1, 0).applyQuaternion(wq.Skull).y - 0.12, wp.Skull.y - 0.12, wp.Chest.y - 0.14)
      for (const n of ['L', 'R'] as const) { this.world(`Clav${n}`, 'Chest'); this.world(`UpperArm${n}`, `Clav${n}`); low = Math.min(low, wp[`UpperArm${n}`].y - 0.07) }
      const up = Math.max(0, ground - low)
      b.Hips.position.y += up; for (const n of ['Hips', 'Spine', 'Chest'] as const) wp[n].y += up
    }
    for (const s of [-1, 1]) {
      const n = s < 0 ? 'L' : 'R', a = s < 0 ? ARM_L : ARM_R, clav = b[`Clav${n}`], up = b[`UpperArm${n}`], fore = b[`Forearm${n}`], palm = b[`Palm${n}`], lift = span(1.2, 2.9, p[a]) * 0.4 + clamp(p[a + 1] - 0.6, 0, 1) * 0.25
      turn(0, s * clamp(p[a] - 0.6, 0, 1.2) * 0.16, s * lift, clav.quaternion)
      turn(p[a], p[a + 2] * s, p[a + 1] * s, up.quaternion, 'XYZ')
      turn(p[a + 3], 0, 0, fore.quaternion)
      turn(s > 0 ? carry * (1 - p[GRIP]) : -0.08, 0, 0, palm.quaternion)
      const grip = s > 0 ? clamp(p[GRIP]) : clamp(p[GRIP] * p[TWO])
      if (grip > 0.004) {
        this.world(`Clav${n}`, 'Chest'); this.world(`UpperArm${n}`, `Clav${n}`)
        const chest = wq.Chest
        ve.set(p[HAND], p[HAND + 1], p[HAND + 2]); vf.set(p[BLADE], p[BLADE + 1], p[BLADE + 2]).normalize()
        if (s < 0) ve.addScaledVector(vf, 0.17).x -= 0.02 // the off hand joins the hilt
        ve.applyQuaternion(chest).add(wp.Chest)
        vf.applyQuaternion(chest)
        // elbows hang down and back for a low hand, and point out and forward when the hands are overhead
        const shoulder = wp[`UpperArm${n}`], high = span(-0.05, 0.4, va.copy(ve).sub(shoulder).applyQuaternion(qb.copy(chest).invert()).y)
        vg.set(s * mix(0.55, 1, high), mix(-0.72, -0.12, high), mix(0.42, -0.75, high)).applyQuaternion(chest)
        // blend where the hand goes and where the elbow points, then solve once: blending rotations could take the arm the long way round
        const mid = wp[`Forearm${n}`], end = wp[`Palm${n}`], fkU = wq[`UpperArm${n}`], full = clamp(grip * 6)
        mid.copy(fore.position).applyQuaternion(fkU).add(shoulder)
        end.copy(palm.position).applyQuaternion(qb.copy(fkU).multiply(fore.quaternion)).add(mid)
        ve.lerpVectors(end, ve, grip)
        va.copy(shoulder).add(end).multiplyScalar(0.5); va.subVectors(mid, va)
        if (va.lengthSq() < 0.0009) va.set(0, 0, 1).applyQuaternion(fkU)
        vg.normalize().multiplyScalar(grip).addScaledVector(va.normalize(), 1 - grip)
        reach(shoulder, ve, vg, fore.position.length(), palm.position.length(), mid, end)
        vg.negate()
        const upQ = frame(vc.copy(mid).sub(shoulder), vg, qc).multiply(this.restInv[`UpperArm${n}`]), foQ = frame(vd.copy(end).sub(mid).normalize(), vg, qd).multiply(this.restInv[`Forearm${n}`])
        up.quaternion.slerp(qb.copy(wq[`Clav${n}`]).invert().multiply(upQ), full)
        fore.quaternion.slerp(qb.copy(upQ).invert().multiply(foQ), full)
        // the wrist turns the blade where it should point, within what a wrist can do
        const d = clamp(vf.dot(vd), -0.55, 0.86)
        vf.addScaledVector(vd, -vf.dot(vd)).normalize().multiplyScalar(Math.sqrt(1 - d * d)).addScaledVector(vd, d)
        ve.copy(vd).addScaledVector(vf, -vd.dot(vf)).normalize().negate()
        vf.negate(); vg.crossVectors(ve, vf)
        palm.quaternion.slerp(foQ.invert().multiply(qb.setFromRotationMatrix(basis.makeBasis(vg, ve, vf))), grip)
      }
      const pin = this.pins[s < 0 ? 0 : 1]
      if (pin.w > 0.01) {
        this.world(`Clav${n}`, 'Chest'); this.world(`UpperArm${n}`, `Clav${n}`); this.world(`Forearm${n}`, `UpperArm${n}`); this.world(`Palm${n}`, `Forearm${n}`)
        const shoulder = wp[`UpperArm${n}`], mid = wp[`Forearm${n}`], end = wp[`Palm${n}`], x = (pin.at.x - root.position.x) / S, z = (pin.at.z - root.position.z) / S
        ve.set(x * cy - z * sy, (pin.at.y - root.position.y) / S, x * sy + z * cy)
        vg.set(s * 0.8, -0.2, 0.6)
        reach(shoulder, ve, vg, fore.position.length(), palm.position.length(), mid, end)
        vg.negate()
        const upQ = frame(vc.copy(mid).sub(shoulder), vg, qc).multiply(this.restInv[`UpperArm${n}`]), foQ = frame(vd.copy(end).sub(mid).normalize(), vg, qd).multiply(this.restInv[`Forearm${n}`])
        up.quaternion.slerp(qb.copy(wq[`Clav${n}`]).invert().multiply(upQ), pin.w)
        fore.quaternion.slerp(qb.copy(upQ).invert().multiply(foQ), pin.w)
      }
      if (this.tumble) { // a hand that would pass through the ground presses on it instead
        this.world(`Clav${n}`, 'Chest'); this.world(`UpperArm${n}`, `Clav${n}`); this.world(`Forearm${n}`, `UpperArm${n}`); this.world(`Palm${n}`, `Forearm${n}`)
        const shoulder = wp[`UpperArm${n}`], mid = wp[`Forearm${n}`], end = wp[`Palm${n}`]
        if (end.y < ground + 0.05 || mid.y < ground + 0.06) {
          ve.copy(end).y = Math.max(end.y, ground + 0.05)
          vg.set(s * 0.6, 1, 0.3)
          reach(shoulder, ve, vg, fore.position.length(), palm.position.length(), mid, end)
          vg.negate()
          const upQ = frame(vc.copy(mid).sub(shoulder), vg, qc).multiply(this.restInv[`UpperArm${n}`]), foQ = frame(vd.copy(end).sub(mid), vg, qd).multiply(this.restInv[`Forearm${n}`])
          up.quaternion.copy(qb.copy(wq[`Clav${n}`]).invert().multiply(upQ))
          fore.quaternion.copy(qb.copy(upQ).invert().multiply(foQ))
        }
      }
    }
    goals.forEach(({ g, a }, i) => {
      const n = i ? 'R' : 'L', s = i ? 1 : -1, l = i ? LEG_R : LEG_L, thigh = b[`Thigh${n}`], shin = b[`Shin${n}`], ankle = b[`Ankle${n}`], toe = b[`Toe${n}`], f = this.feet[i]
      const goal = i ? vf.set(0, 0, 0).copy(g) : ve.set(0, 0, 0).copy(g), foot = i ? qd : qc
      if (i) { va.set(f.tilt.x * cy - f.tilt.z * sy, f.tilt.y, f.tilt.x * sy + f.tilt.z * cy) } else va.set(f.tilt.x * cy - f.tilt.z * sy, f.tilt.y, f.tilt.x * sy + f.tilt.z * cy)
      foot.setFromUnitVectors(UP, va).multiply(turn(f.pitch, a, 0, qb, 'YXZ'))
      turn(p[l], 0, p[l + 1] * s, thigh.quaternion, 'XYZ'); turn(-p[l + 2], 0, 0, shin.quaternion); turn(p[l + 3], 0, 0, ankle.quaternion)
      let bend = -Math.min(0, p[l + 3]) * 0.3
      if (plant > 0.004) {
        const hip = wp[`Thigh${n}`].copy(thigh.position).applyQuaternion(wq.Hips).add(b.Hips.position), knee = wp[`Shin${n}`], end = wp[`Ankle${n}`]
        // only a work or sitting loop splays and raises the knees: slides, rolls and falls keep their own
        vg.set(-Math.sin(a) * 0.8 + s * (0.12 + p[l + 1] * plant * this.seated), 0, -Math.cos(a)).addScaledVector(vc.set(0, 0, -1).applyQuaternion(wq.Hips), 0.5)
        vg.y += 2.2 * span(0.3, 0.6, -p[HIP + 1]) * this.seated
        reach(hip, goal, vg, L1, L2, knee, end)
        const thQ = frame(vc.copy(knee).sub(hip), vg, Q()).multiply(this.restInv[`Thigh${n}`]), shQ = frame(vd.copy(end).sub(knee), vg, Q()).multiply(this.restInv[`Shin${n}`])
        thigh.quaternion.slerp(qb.copy(wq.Hips).invert().multiply(thQ), plant)
        shin.quaternion.slerp(qb.copy(thQ).invert().multiply(shQ), plant)
        ankle.quaternion.slerp(shQ.invert().multiply(foot), plant)
        bend = mix(bend, Math.max(0, -f.pitch) * 0.9, plant)
      }
      turn(bend, 0, 0, toe.quaternion)
    })
  }
  private world(n: Joint, parent?: Joint) {
    const bone = this.b[n]
    if (!parent) { this.wq[n].copy(bone.quaternion); this.wp[n].copy(bone.position); return }
    this.wp[n].copy(bone.position).applyQuaternion(this.wq[parent]).add(this.wp[parent])
    this.wq[n].copy(this.wq[parent]).multiply(bone.quaternion)
  }
  private each(fn: (bone: T.Bone, i: number) => void) { let i = 0; for (const n of Object.keys(this.b)) if (!n.startsWith('Braid')) fn(this.b[n as Joint], i++) }

  // A blow on a standing body: which way it is thrown depends on where it landed, how far on how much it hurt. A light one only
  // turns a shoulder; a heavy one folds or arches the whole trunk, throws the arms and buckles the knees
  private struck(zone?: Zone, fall?: number, force = 0.9, id = 0) {
    const [pitch, twist, tip, head, arms] = this.hit, n = id * 17.3 + ++this.blows, heavy = clamp((force - 0.9) / 1.3), vary = (k: number) => 0.8 + noise(n + k * 31.7) * 0.4
    let p = 0, y = 0, z = 0
    if (zone === 'right') { y = 8.5; z = 5 } else if (zone === 'left') { y = -8.5; z = -5 } else if (zone === 'top') { p = -7; this.land.kick(1.5) } else if (zone === 'low') { p = -5; z = 2.5; this.land.kick(2.2) } else { p = 7.5; y = noise(n) < 0.5 ? -3.5 : 3.5 }
    if (fall !== undefined && !zone) { p += Math.cos(fall) * 3; z -= Math.sin(fall) * 3 }
    if (!p) p = 6 * heavy // a heavy cut from the side still knocks the trunk back
    const bend = p * force * (0.45 + 0.75 * heavy) * vary(1)
    if (zone === 'left' || zone === 'right') { y *= mix(1.5, 1, heavy); z *= mix(1.5, 1, heavy) }
    pitch.kick(bend); twist.kick(y * force * vary(2)); tip.kick(z * force * (0.6 + 0.4 * heavy) * vary(3)); head.kick(bend * 1.2 * vary(4)); arms.kick(Math.max(Math.abs(p), 6) * 1.5 * force * heavy * vary(5))
    this.land.kick(2.4 * heavy)
    if (heavy > 0.45) this.thrown = 0.26
  }
  private joints(out: T.Vector3[]) {
    this.root.updateMatrixWorld(true)
    const b = this.b, at = (n: Joint, i: number) => b[n].getWorldPosition(out[i])
    at('Hips', 0); at('Neck', 1); at('Skull', 2); out[2].add(va.set(0, 0.1, 0).applyQuaternion(b.Skull.getWorldQuaternion(qa)))
    at('UpperArmL', 3); at('ForearmL', 4); at('PalmL', 5); at('UpperArmR', 6); at('ForearmR', 7); at('PalmR', 8); at('ThighL', 9); at('ShinL', 10); at('AnkleL', 11); at('ThighR', 12); at('ShinR', 13); at('AnkleR', 14)
  }
  private collapse(o: PoseOptions, S: number) {
    this.joints(this.points)
    // a cut from one side sends the body away from the blade, so the fall's sideways part is mirrored for those
    const a = this.root.rotation.y, f = o.fall ?? 0, x = Math.sin(f) * (o.hitZone === 'left' || o.hitZone === 'right' ? -1 : 1), z = Math.cos(f), wx = x * Math.cos(a) + z * Math.sin(a), wz = -x * Math.sin(a) + z * Math.cos(a)
    const seed = (o.id ?? 0) * 17.3 + ++this.blows
    this.rag.begin(this.points, fallVelocity(wx, wz, o.hitZone, o.force ?? (o.heavy ? 3.8 : 3), o.lift ?? 1.1, this.vel, seed), S, seed, o.hitZone === 'low' || o.hitZone === 'top')
    this.drift.set(0, 0, 0); this.rise = -1; this.spin = 0
  }
  // Bones laid along the ragdoll's limbs
  private wear(S: number) {
    const { b, rag, root } = this, inv = 1 / S, yaw = root.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw)
    const P = this.points, turnIn = (v: T.Vector3, o: T.Vector3) => o.set((v.x - root.position.x) * c - (v.z - root.position.z) * s, v.y - root.position.y, (v.x - root.position.x) * s + (v.z - root.position.z) * c).multiplyScalar(inv)
    for (let i = 0; i < 15; i++) turnIn(rag.p[i], P[i])
    const trunk = (up: T.Vector3, right: T.Vector3, q: T.Quaternion) => { va.copy(up).normalize(); vb.copy(right).addScaledVector(va, -right.dot(va)).normalize(); vc.crossVectors(vb, va); return q.setFromRotationMatrix(basis.makeBasis(vb, va, vc)) }
    const hips = trunk(vd.copy(P[1]).sub(P[0]), ve.copy(P[12]).sub(P[9]), Q()), chest = trunk(vd.copy(P[1]).sub(P[0]), ve.copy(P[6]).sub(P[3]), Q()), skull = trunk(vd.copy(P[2]).sub(P[1]), ve.copy(P[6]).sub(P[3]), Q())
    b.Hips.position.copy(P[0]); b.Hips.quaternion.copy(hips)
    const spine = Q().copy(hips).slerp(chest, 0.5), neck = Q().copy(chest).slerp(skull, 0.5)
    b.Spine.quaternion.copy(hips).invert().multiply(spine); b.Chest.quaternion.copy(spine).invert().multiply(chest); b.Neck.quaternion.copy(chest).invert().multiply(neck); b.Skull.quaternion.copy(neck).invert().multiply(skull)
    const limb = (n: [Joint, Joint], i: number, parent: T.Quaternion, sign: number) => {
      va.copy(P[i]).add(P[i + 2]).multiplyScalar(0.5); ve.copy(P[i + 1]).sub(va) // the way the joint bulges
      vf.set(0, 0, -1).applyQuaternion(parent)
      if (sign < 0) { ve.negate(); }
      ve.normalize().multiplyScalar(clamp(P[i + 1].distanceTo(va) * 14, 0, 1)).addScaledVector(vf, 0.35)
      const hi = frame(vg.copy(P[i + 1]).sub(P[i]), ve, Q()).multiply(this.restInv[n[0]]), lo = frame(vg.copy(P[i + 2]).sub(P[i + 1]), ve, Q()).multiply(this.restInv[n[1]])
      b[n[0]].quaternion.copy(parent).invert().multiply(hi); b[n[1]].quaternion.copy(hi).invert().multiply(lo)
    }
    b.ClavL.quaternion.identity(); b.ClavR.quaternion.identity()
    limb(['UpperArmL', 'ForearmL'], 3, chest, -1); limb(['UpperArmR', 'ForearmR'], 6, chest, -1); limb(['ThighL', 'ShinL'], 9, hips, 1); limb(['ThighR', 'ShinR'], 12, hips, 1)
    for (const n of ['L', 'R'] as const) { b[`Ankle${n}`].quaternion.slerp(turn(-0.55, 0, 0, qa), 0.12); b[`Toe${n}`].quaternion.slerp(I, 0.1); b[`Palm${n}`].quaternion.slerp(turn(0.25, 0, 0, qa), 0.1) }
    // what a hand holds points along its palm's -Z: lay that flat along the forearm, so it rests on the ground and does not stand up out of the body
    const flat = clamp(rag.age / 0.35)
    for (const [n, i] of [['L', 3], ['R', 6]] as const) {
      vf.copy(P[i + 2]).sub(P[i + 1]).setY(0)
      if (vf.lengthSq() < 1e-4) vf.set(0, 0, -1)
      vf.normalize().negate(); vg.crossVectors(UP, vf)
      const fore = qc.copy(b.Hips.quaternion).multiply(b.Spine.quaternion).multiply(b.Chest.quaternion).multiply(b[`Clav${n}`].quaternion).multiply(b[`UpperArm${n}`].quaternion).multiply(b[`Forearm${n}`].quaternion)
      b[`Palm${n}`].quaternion.slerp(fore.invert().multiply(qb.setFromRotationMatrix(basis.makeBasis(vg, UP, vf))), flat)
    }
  }
  private recover(S: number) {
    // the root goes to where the body came to rest and eases back to its marker while it stands up
    const p = this.rag.p[0], root = this.root
    this.rag.facing(va)
    this.riseFront = va.y < 0
    // turn the figure to the way it lies (head behind for a body on its back, ahead for one on its face), and back as it stands
    const head = this.rag.p[2], dx = head.x - p.x, dz = head.z - p.z, c = Math.cos(root.rotation.y), s = Math.sin(root.rotation.y)
    this.spin = wrap(Math.atan2(dx * c - dz * s, dx * s + dz * c) - (this.riseFront ? Math.PI : 0))
    this.held.q = []
    vb.set(p.x - root.position.x, 0, p.z - root.position.z).clampLength(0, 2.4)
    this.drift.copy(vb)
    const yaw = root.rotation.y
    this.held.hips.copy(this.b.Hips.position).sub(vc.set((vb.x * c - vb.z * s) / S, 0, (vb.x * s + vb.z * c) / S)).applyAxisAngle(UP, -this.spin)
    this.each((bone) => this.held.q.push(bone.quaternion.clone()))
    this.held.q[0].premultiply(qa.setFromAxisAngle(UP, -this.spin)) // the hips come first in the list
    this.last.copy(root.position).add(vb); this.vel.set(0, 0, 0); this.acc.set(0, 0, 0); this.moving = false
    for (const f of this.feet) { this.home(f, 0, f.at, S); f.at.add(vb); f.at.y = p.y - 0.12 * S; f.s = 1; f.yaw = yaw; f.pitch = 0 }
    this.rise = 0; this.blend = 1; this.key = 'rise'; this.hit.forEach((x) => x.set(0))
  }

  private finish(h: number, t: number, o: PoseOptions, S: number, hurt: number, lying: number) {
    const size = this.height * this.stature, wind = o.wind ?? 1
    this.figure.scale.setScalar(size); this.b.Skull.scale.setScalar(this.way === GAITS.child ? 1.3 : 1); this.figure.position.set(0, -(o.sink ?? 0) / Math.max(0.01, this.root.scale.y), 0)
    this.figure.rotation.set(0, this.rise >= 0 ? this.spin * (1 - span(0.2, 0.9, this.rise)) : 0, 0)
    const [, az] = [0, this.acc.x * Math.sin(this.root.rotation.y) + this.acc.z * Math.cos(this.root.rotation.y)], sp = Math.hypot(this.vel.x, this.vel.z), ax = this.acc.x * Math.cos(this.root.rotation.y) - this.acc.z * Math.sin(this.root.rotation.y)
    this.inertiaPitch = clamp(this.lag[0].step(-0.1 - sp * 0.075 + az * 0.018 - (o.vy ?? 0) * 0.03 * this.air + Math.sin(t * 2.7 + this.seed) * 0.035 * wind, 1.5, 0.42, h), -1.35, 0.35)
    this.inertiaRoll = clamp(this.lag[1].step(-ax * 0.022 - this.yawRate * 0.05 + Math.sin(t * 2.1 + this.seed) * 0.03 * wind, 1.5, 0.4, h), -0.7, 0.7)
    if (this.strand) { // the braid hangs, swings and lands on the back by itself
      this.root.updateMatrixWorld(true)
      const skull = this.b.Skull, anchor = this.rest.get('Skull')!
      this.braidRest.forEach((r, i) => skull.localToWorld(this.guide[i].copy(r).sub(anchor)))
      const chest = this.b.Chest.localToWorld(va.set(0, 0.08, 0.0)).clone(), neck = this.b.Neck.localToWorld(vb.set(0, 0.03, 0)).clone(), hips = this.b.Hips.localToWorld(vc.set(0, 0.04, 0)).clone()
      this.strand.step(h, this.guide, vd.set(Math.sin(t * 0.7) * wind - this.vel.x * 0.35, 0, Math.cos(t * 0.5) * wind * 0.6 - this.vel.z * 0.35), [{ c: chest, r: 0.17 * S }, { c: neck, r: 0.075 * S }, { c: hips, r: 0.155 * S }], this.root.position.y)
      let parent = skull.getWorldQuaternion(Q())
      for (let i = 0; i < BRAID; i++) {
        va.copy(this.guide[i + 1]).sub(this.guide[i]).normalize(); vb.copy(this.strand.p[i + 1]).sub(this.strand.p[i]).normalize()
        const world = Q().setFromUnitVectors(va, vb).multiply(skull.getWorldQuaternion(qa))
        this.braid[i].quaternion.copy(parent.invert().multiply(world))
        parent = world
      }
    }
    const wet = this.material.userData.wet as { value: number } | undefined
    if (wet) wet.value = damp(wet.value, o.swim ? 1 : clamp(o.wet ?? 0), o.swim ? 0.15 : 5, h)
    const parry = clamp(o.parry ?? 0), warn = o.brace && o.attack && !o.guarding ? (o.heavy ? 0.3 : 0.09) : 0, flow = clamp(o.flow ?? 0) * 0.05
    this.material.emissive.setRGB(hurt * 0.7 + warn + parry * .34 + flow, hurt * 0.16 + (o.heavy && warn ? 0.06 : warn * 0.6) + (o.shield ? 0.2 : 0) + parry * .22 + flow * 1.3, hurt * 0.05 + (o.shield ? 0.32 : 0) + parry * .09 + flow * 1.1)
    if (this.shade && !hurt) this.material.emissive.setHex(this.shade)
    // lying, the blob goes under the hips: phones have no sun shadow to tie the body to the ground
    this.shadow.visible = !o.boat && !o.swim && (o.jump ?? 0) < 0.32 && (o.toSea ?? 1) > 0 && !(lying && (o.sink ?? 0) > 0.15)
    if (lying) {
      const q = this.rag.p[0], r = this.root, c = Math.cos(r.rotation.y), s = Math.sin(r.rotation.y), dx = q.x - r.position.x, dz = q.z - r.position.z
      this.shadow.position.set((dx * c - dz * s) / r.scale.x, ((o.floor?.(q.x, q.z) ?? r.position.y) - r.position.y) / r.scale.y + 0.05, (dx * s + dz * c) / r.scale.x)
    } else this.shadow.position.set(0, 0.05, 0)
    this.shadow.scale.setScalar(lying ? 1.2 : 1)
    ;(this.shadow.material as T.MeshBasicMaterial).opacity = lying ? 0.3 : 0.5
  }
}

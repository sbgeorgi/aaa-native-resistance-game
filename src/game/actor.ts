import * as T from 'three'
import { clamp, mix } from './world'
import { bindFigure } from './rig'
import type { Zone } from './zones'
// Each zone is its own body motion, in the swinger's own frame (left = from its own left).
// Arc: coil pose (also the foe's readable wind-up) -> release pose, as
// [torsoY, chestY, torsoX, swordArmX, swordArmZ, swordElbow, figY, figZ]
type Arc = [number, number, number, number, number, number, number, number]
const ZONE_ARC: Record<Zone, { from: Arc; to: Arc }> = {
  // Overhead cleave: blade high behind the head, chops straight down with a forward fold
  top: { from: [-0.08, -0.04, 0.24, 2.85, 0.12, 1.0, 0.04, 0.04], to: [0.08, 0.04, -0.44, 0.45, -0.14, 0.2, -0.1, -0.3] },
  // Forehand: drawn back on the own right at shoulder height, cuts flat across to the left
  right: { from: [-0.78, -0.52, -0.06, 1.6, 1.12, 0.9, -0.02, 0.02], to: [0.74, 0.55, -0.12, 1.32, -0.9, 0.15, -0.04, -0.24] },
  // Backhand: cocked across the chest to the own left, whips out to the right
  left: { from: [0.72, 0.5, -0.06, 1.38, -0.98, 1.35, -0.02, 0.02], to: [-0.8, -0.6, -0.12, 1.62, 1.08, 0.2, -0.04, -0.24] },
  // Low sweep: deep crouch, blade low behind the hip, scythes along the shins
  low: { from: [-0.52, -0.32, -0.3, 0.35, 0.95, 0.5, -0.2, 0.02], to: [0.62, 0.42, -0.4, 0.15, -0.62, 0.1, -0.22, -0.26] },
  // Thrust: point chambered at the waist with the elbow bent, drives straight out in a long lunge
  thrust: { from: [-0.42, -0.3, 0.06, 1.25, 0.25, 1.75, -0.04, 0.12], to: [0.12, 0.1, -0.22, 1.6, 0.02, 0.0, -0.08, -0.58] },
}
// Guard stance per covered zone: [torsoY, torsoX, swordArmX, swordArmZ, swordElbow, offArmX, figY]
const ZONE_GUARD: Record<Zone, [number, number, number, number, number, number, number]> = {
  top: [-0.12, -0.12, 2.3, -0.55, 1.2, 1.9, -0.03], // blade flat over the head, off hand braced under it
  right: [-0.42, -0.16, 1.12, 0.58, 1.45, 0.9, -0.06], // blade upright beside the own right shoulder
  left: [0.42, -0.16, 1.25, -0.98, 1.62, 0.8, -0.06], // blade carried across to the own left
  low: [-0.1, -0.34, 0.55, -0.28, 0.55, 0.7, -0.15], // knees bent, point down to cover the legs
  thrust: [-0.16, -0.1, 1.38, -0.32, 1.78, 1.0, -0.05], // blade upright on the centre line
}

// Smooth cubic ease helpers for mocap-like anticipation, snap & follow-through curves
const smooth01 = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
// Pelvis height standing and lying (model units), and scratch values for the fall
const HIP = 0.943,
  REST = 0.17,
  FALL = new T.Quaternion(),
  AXIS = new T.Vector3(),
  PIVOT = new T.Vector3()
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp(x), 3)
const easeInOutQuint = (x: number) => {
  const t = clamp(x)
  return t < 0.5 ? 16 * t ** 5 : 1 - Math.pow(-2 * t + 2, 5) / 2
}

// Critically-damped exponential lerp (frame-rate independent)
const damp = (cur: number, target: number, lambda: number, dt: number) =>
  mix(cur, target, 1 - Math.exp(-lambda * dt))

// Leg angles for a gait cycle position (0..1). The swing opens at the stance's toe-off knee and ankle
// pose and fades the knee bend out, so the stance->swing hand-off has no one-frame pop.
export function legGait(cyc: number, spr: number) {
  const stanceFrac = mix(0.60, 0.38, spr)
  const reach = mix(0.46, 0.78, spr)
  const trail = mix(-0.44, -0.82, spr)
  if (cyc < stanceFrac) {
    const u = cyc / stanceFrac // 0=heel strike, 0.5=mid-stance, 1=toe-off
    // Subtle shock-absorption knee bend at loading response, then extend to push off
    const loadBend = Math.sin(clamp(u / 0.45) * Math.PI) * mix(0.22, 0.42, spr)
    const pushBend = smooth01((u - 0.78) / 0.22) * mix(0.28, 0.55, spr)
    // Ankle: dorsiflex at heel strike -> flat -> plantarflex push-off
    const ankleX = u < 0.2
      ? mix(0.24, -0.04, u / 0.2)
      : u < 0.72
        ? mix(-0.04, 0.08, (u - 0.2) / 0.52)
        : mix(0.08, -0.46 * (1 + spr * 0.4), (u - 0.72) / 0.28)
    return { hipX: mix(reach, trail, u), kneeX: -(loadBend + pushBend), ankleX }
  }
  const u = (cyc - stanceFrac) / (1 - stanceFrac) // 0=toe-off, 0.5=mid-swing, 1=heel-strike
  // High knee fold for ground clearance (much higher in sprint); the toe-off knee bend carries in and fades
  const fold = Math.sin(Math.pow(u, 0.78) * Math.PI)
  const carry = mix(0.28, 0.55, spr) * (1 - smooth01(u / 0.3))
  return {
    hipX: mix(trail, reach, easeInOutQuint(u)),
    kneeX: -fold * mix(0.82, 1.48, spr) - carry,
    // Foot leaves at the toe-off ankle angle and tilts heel-first for contact
    ankleX: mix(-0.46 * (1 + spr * 0.4), 0.24, smooth01(u)),
  }
}

export class Actor {
  readonly root: T.Group
  readonly figure: T.Group
  private readonly torso: T.Object3D
  private readonly chest: T.Object3D
  private readonly head: T.Object3D
  private readonly braid?: T.Object3D
  private readonly sides: {
    arm: T.Object3D
    hand: T.Object3D
    elbow: T.Object3D
    knee: T.Object3D
    leg: T.Object3D
    foot: T.Object3D
    sign: number
  }[]
  private readonly material: T.MeshStandardMaterial
  private readonly shadow: T.Mesh

  // Continuous biomechanical & spring-damper state
  private phase = Math.random() * Math.PI * 2
  private idleSeed = Math.random() * 100
  private stride = 0
  private sprintBlend = 0
  private combatBlend = 0
  private sneakBlend = 0
  private guardBlend = 0
  private lookYaw = 0
  private lookPitch = 0
  private fatigueBlend = 0
  private pant = 0
  private swimBlend = 0
  private diveBlend = 0
  private glideBlend = 0
  private climbBlend = 0
  private stunBlend = 0
  private stroke = 0
  private prevSpeed = 0
  private accelLean = 0
  private prevYaw = 0
  private turnBank = 0
  private prevAir = 0
  private landSquash = 0
  private lastVy: number | undefined
  private slashBlend = 0
  private hardLand = 0
  private downBlend = 0
  private climbPhase = 0
  private mantle = 0
  private prevClimb = false
  private turnPhase = 0
  private turnBlend = 0
  private plunge = 0
  private prevSwim = false
  private helmBlend = 0
  private talkBlend = 0
  // Ground rise under the left and right foot in metres (set by slope() before pose())
  private legLift: [number, number] = [0, 0]
  private slopePitch = 0
  private slopeRoll = 0
  // Secondary spring-damper physics for braid/hair inertia
  private braidX = -0.13
  private braidVX = 0
  private braidZ = 0
  private braidVZ = 0
  private readonly height: number
  private stature = 1
  private shade = 0
  // Exposed inertia values for external attachments (Hairfall, Shawl)
  inertiaPitch = 0
  inertiaRoll = 0

  tint(color: number, shade: number) {
    this.material.color.setHex(color)
    this.shade = shade
  }
  uniform(captain: boolean, site: number) {
    this.stature = captain ? 1.11 : 1
    this.material.color.setHex(
      captain ? [0xe3ccb6, 0xebaa98, 0xb6c7c1, 0xd6c494, 0xa3afb5, 0xe3cb8c][site] : 0xffffff,
    )
  }

  constructor(model: T.Group, scene: T.Scene, shadowMap: T.Texture, height = 1) {
    this.height = height
    this.root = new T.Group()
    const rig = bindFigure(model)
    this.figure = rig.figure
    const part = (name: string) => this.figure.getObjectByName(name) as T.Object3D
    this.torso = part('Torso')
    this.chest = part('Chest') ?? this.torso
    this.head = part('Head')
    this.braid = part('Braid')
    this.material = rig.material
    this.sides = ['L', 'R'].map((label, i) => {
      const arm = part('Arm' + label),
        hand = part('Hand' + label),
        leg = part('Leg' + label),
        foot = part('Foot' + label),
        elbow = part('Elbow' + label),
        knee = part('Knee' + label)
      ;(elbow ?? arm).attach(hand)
      ;(knee ?? leg).attach(foot)
      this.chest.attach(arm)
      return { arm, hand, elbow, knee, leg, foot, sign: i === 0 ? -1 : 1 }
    })
    this.chest.attach(this.head)
    if (this.braid) this.head.attach(this.braid)
    this.figure.scale.setScalar(height)
    this.root.add(this.figure)
    this.shadow = new T.Mesh(
      new T.PlaneGeometry(1.18, 1.29),
      new T.MeshBasicMaterial({
        map: shadowMap,
        transparent: true,
        color: 0x18100e,
        opacity: 0.56,
        depthWrite: false,
      }),
    )
    this.shadow.rotation.x = -Math.PI / 2
    this.shadow.position.set(-0.04, 0.055, 0.02)
    this.root.add(this.shadow)
    scene.add(this.root)
  }

  // 0..1 how far into a wind-up or swing it is (a foe's blade then lines up with the slash ribbon)
  get slash() {
    return this.slashBlend
  }
  // 0..1 how far into the fighting stance it is (foe weapons blend their carry with it)
  get fight() {
    return this.combatBlend
  }

  slope(dx: number, dz: number, left = 0, right = 0) {
    this.legLift[0] = left
    this.legLift[1] = right
    const a = this.root.rotation.y,
      u = dx * Math.cos(a) - dz * Math.sin(a),
      v = dx * Math.sin(a) + dz * Math.cos(a)
    this.slopePitch = clamp(Math.atan(v), -0.48, 0.48)
    this.slopeRoll = clamp(Math.atan(u), -0.42, 0.42)
    this.shadow.rotation.set(-Math.PI / 2 - this.slopePitch, 0, this.slopeRoll, 'ZXY')
  }

  pose(
    dt: number,
    t: number,
    speed: number,
    strike: number,
    options: {
      flash?: number
      toSea?: number
      swim?: boolean
      submerged?: boolean
      diveVelocity?: number
      glideBank?: number
      jump?: number
      boat?: boolean
      rowing?: number
      dead?: number
      // Fall direction in the figure's frame: 0 onto the back, PI/2 toward its right, PI onto the face
      fall?: number
      brace?: boolean
      shield?: boolean
      attack?: boolean
      combo?: number
      roll?: number
      sneak?: boolean
      glide?: boolean
      climb?: boolean
      charge?: number
      inBattle?: boolean
      stun?: number
      heavy?: boolean
      parry?: number
      wind?: number
      lookYaw?: number
      lookPitch?: number
      fatigue?: number
      zone?: Zone
      guardZone?: Zone
      guarding?: boolean
      hitZone?: Zone
      blockFx?: number
      // Vertical speed (m/s): tuck when rising, reach when falling, landing squash by impact
      vy?: number
      // Seconds of knockdown left (lies, then pushes up over the last 0.4 s); `fall` gives the direction
      down?: number
      // Gather progress 0..1 and the bearing of the object in the figure's frame
      reach?: number
      reachYaw?: number
      // Real vertical speed on a wall (m/s) and a hang at zero stamina
      climbRate?: number
      hang?: boolean
      // Standing at the tiller, and the rudder (-1..1)
      helm?: boolean
      steer?: number
      // Fishing from the boat: cast progress 0..1, a bite jerk, line tension while reeling
      cast?: number
      bite?: boolean
      reel?: number
      talking?: boolean
    } = {},
  ) {
    const safeDt = Math.min(0.08, Math.max(0.001, dt))
    const { swim, boat, brace } = options
    const air = options.jump || 0,
      dead = clamp(options.dead || 0),
      hurt = clamp(options.flash || 0),
      parry = clamp(options.parry || 0),
      wind = options.wind ?? 1

    // 1. Track acceleration & angular yaw rate for inertial lean & centrifugal banking
    const rawAccel = clamp((speed - this.prevSpeed) / safeDt, -14, 14)
    this.prevSpeed = speed
    this.accelLean = damp(this.accelLean, rawAccel * 0.016, 8.5, safeDt)

    let dYaw = this.root.rotation.y - this.prevYaw
    if (dYaw > Math.PI) dYaw -= Math.PI * 2
    if (dYaw < -Math.PI) dYaw += Math.PI * 2
    this.prevYaw = this.root.rotation.y
    const yawRate = clamp(dYaw / safeDt, -6, 6)
    this.turnBank = damp(this.turnBank, yawRate * clamp(speed / 5.5) * 0.045, 7.5, safeDt)

    // Landing compression spring: scaled by impact speed (-vy/17) when the caller reports it; past the damage threshold a 0.5 s crouch
    const vy = options.vy
    if (air > 0.05 && vy !== undefined) this.lastVy = vy
    if (this.prevAir > 0.18 && air < 0.05) {
      this.landSquash = this.lastVy === undefined ? Math.min(1, this.prevAir * 0.95) : clamp(-this.lastVy / 17)
      if ((this.lastVy ?? 0) < -17) this.hardLand = 0.5
    }
    this.prevAir = air
    this.landSquash = damp(this.landSquash, 0, 10.5, safeDt)
    this.hardLand = Math.max(0, this.hardLand - safeDt)
    const hl = smooth01(this.hardLand / 0.5)
    // Knockdown: topples fast, lies for the stun, rises linearly over its last 0.4 s
    const downNow = options.down ?? 0
    this.downBlend = downNow > 0 ? Math.min(damp(this.downBlend, 1, 10, safeDt), clamp(downNow / 0.4)) : damp(this.downBlend, 0, 10, safeDt)
    const lying = Math.max(dead, this.downBlend)
    const rise = downNow > 0 && downNow < 0.4 ? Math.sin((1 - downNow / 0.4) * Math.PI) : 0
    if (swim && !this.prevSwim) this.plunge = 0.4
    this.prevSwim = !!swim
    this.plunge = Math.max(0, this.plunge - safeDt)
    const rc = options.reach ? Math.sin(clamp(options.reach) * Math.PI) : 0

    // 2. Smooth state blend weights
    const moveTarget = clamp(speed / 3.1)
    const sprintTarget = clamp((speed - 4.2) / 3.4)
    this.stride = damp(this.stride, moveTarget, 11.5, safeDt)
    this.sprintBlend = damp(this.sprintBlend, sprintTarget, 8.0, safeDt)
    this.combatBlend = damp(this.combatBlend, options.inBattle || options.attack ? 1 : 0, 6.5, safeDt)
    this.slashBlend = damp(this.slashBlend, options.attack || strike > 0.005 ? 1 : 0, 12, safeDt)
    this.sneakBlend = damp(this.sneakBlend, options.sneak ? 1 : 0, 9.0, safeDt)
    this.guardBlend = damp(this.guardBlend, brace ? 1 : 0, 14.0, safeDt)
    this.swimBlend = damp(this.swimBlend, swim ? 1 : 0, 6.6, safeDt)
    this.diveBlend = damp(this.diveBlend, options.submerged ? 1 : 0, 4.8, safeDt)
    this.glideBlend = damp(this.glideBlend, options.glide ? 1 : 0, 4.5, safeDt)
    this.climbBlend = damp(this.climbBlend, options.climb ? 1 : 0, 8.0, safeDt)
    this.stunBlend = damp(this.stunBlend, (options.stun ?? 0) > 0.02 ? 1 : 0, 11.0, safeDt)
    // Top-out mantle after a climb ends
    if (this.prevClimb && !options.climb && this.climbBlend > 0.4) this.mantle = 0.55
    this.prevClimb = !!options.climb
    this.mantle = Math.max(0, this.mantle - safeDt)
    this.helmBlend = damp(this.helmBlend, options.helm ? 1 : 0, 6, safeDt)
    this.talkBlend = damp(this.talkBlend, options.talking ? 1 : 0, 5, safeDt)

    // Cadence scales naturally from leisurely walk -> brisk jog -> explosive sprint
    const cadence = mix(2.8 + speed * 1.48, 3.6 + speed * 1.72, this.sprintBlend)
    this.phase += safeDt * Math.min(16.2, cadence) * (0.15 + 0.85 * this.stride)
    this.fatigueBlend = damp(this.fatigueBlend, clamp(options.fatigue ?? 0), 2.2, safeDt)
    const tired = this.fatigueBlend
    this.pant = (this.pant + safeDt * 1.9 * tired) % (Math.PI * 2) // accumulated, so the breath quickens without a phase jump
    this.stroke = (this.stroke + safeDt * (0.54 + Math.min(5, speed) * 0.115)) % 1

    const loc = this.stride
    const spr = this.sprintBlend
    const idle = 1 - loc
    const aquatic = this.swimBlend
    const deep = Math.max(this.diveBlend, smooth01(this.plunge / 0.4) * 0.9)
    const airborne = this.glideBlend
    const propulsion = clamp(speed / 1.8)
    const swimCycle = this.stroke * Math.PI * 2
    const bodyRoll = Math.cos(swimCycle) * 0.28 * propulsion * (1 - 0.55 * deep)
    // Turn-in-place: alternating small steps when it pivots while standing (never in the 0.13 stance)
    this.turnBlend = damp(this.turnBlend, !boat && !swim && air < 0.08 && lying < 0.01 ? clamp(Math.abs(yawRate) / 2.4) * idle * (1 - clamp(this.combatBlend / 0.3)) : 0, 9, safeDt)
    this.turnPhase += safeDt * 6.5 * this.turnBlend

    // 3. Living idle: diaphragmatic breathing, contrapposto hip shift & periodic glances
    const breathRate = mix(2.1, 3.8, this.combatBlend * 0.6 + spr * 0.4)
    const breathe = Math.sin(t * breathRate + this.idleSeed + this.pant) * (1 + tired * 1.6)
    const weightShift = Math.sin(t * 0.52 + this.idleSeed) * idle * (1 - this.combatBlend * 0.6)
    const glance = Math.sin(t * 0.78 + this.idleSeed * 2.1) * Math.max(0, Math.sin(t * 0.29 + this.idleSeed)) * idle * (1 - this.combatBlend)

    // 4. Biomechanical bipedal gait (walk 60/40 stance/swing -> sprint flight phase)
    const p = this.phase
    const strideSin = Math.sin(p)
    const strideCos = Math.cos(p)
    // Double-frequency vertical CoM bob: dip on mid-stance contact, rise at push-off
    const walkBob = -Math.cos(p * 2) * 0.036 + 0.018
    const runBob = Math.max(0, Math.sin(p * 2 - 0.4)) * 0.095 - 0.024
    const comBob = mix(walkBob, runBob, spr) * loc
    // Subtle lateral pelvis sway over the stance foot
    // Live footwork in the fighting stance (0.13 Sanctum): a slow weight shuttle and an occasional ball-of-foot tap
    const planted = !boat && !swim && air < 0.08 ? this.combatBlend * idle : 0
    const shuttle = Math.sin(t * 1.42 + this.idleSeed) * planted
    const toeTap = Math.pow(Math.max(0, Math.sin(t * 5.7 + this.idleSeed * 2.3)), 10) * planted
    const hipSway = strideCos * mix(0.032, 0.018, spr) * loc + weightShift * 0.028 + shuttle * 0.045
    // Pelvic drop (Trendelenburg) & axial yaw opposing the ribcage
    const pelvisDrop = strideCos * mix(0.055, 0.085, spr) * loc + weightShift * 0.042
    const pelvisYaw = strideCos * mix(0.11, 0.19, spr) * loc

    // Combat stance lowers CoM with athletic bounce
    const combatBounce = Math.sin(t * 4.8 + this.idleSeed) * 0.014 * this.combatBlend * idle
    const combatDrop = 0.09 * this.combatBlend * (1 - spr * 0.7)

    // Slope-adaptive pelvis drop (analytic ground-IK offset prevents floating uphill foot)
    const slopeAmt = (!boat && !swim && air < 0.08) ? 1 : 0
    const slopeDrop = (Math.abs(this.slopePitch) + Math.abs(this.slopeRoll)) * 0.14 * slopeAmt

    // Base root/figure placement
    let figY = comBob + 0.008 * breathe * idle - combatDrop + combatBounce - slopeDrop - this.landSquash * 0.18 - hl * 0.28 - rc * 0.2 - toeTap * 0.012 - (boat ? 0.34 : 0)
    let figZ = 0
    let figRotX = -this.accelLean * (1 - aquatic) - this.slopePitch * 0.22 * slopeAmt
    let figRotY = pelvisYaw
    let figRotZ = this.turnBank * (1 - aquatic) + pelvisDrop * 0.55

    // Torso (lower spine/waist) & Chest (upper ribcage) counter-rotation
    let torsoX = -0.04 - mix(0.11, 0.28, spr) * loc - this.accelLean * 0.8 + breathe * 0.014 + hurt * 0.26 - this.landSquash * 0.22 - hl * 0.38 - rc * 0.4 - this.slopePitch * 0.35 * slopeAmt
    let torsoY = -pelvisYaw * 0.55 + this.combatBlend * idle * -0.22 - Math.sign(yawRate) * 0.1 * this.turnBlend + (options.reachYaw ?? 0) * 0.5 * rc
    let torsoZ = -pelvisDrop * 0.75 + this.turnBank * 0.45

    let chestX = -0.02 - mix(0.05, 0.12, spr) * loc + breathe * 0.022 - this.combatBlend * 0.08 + hurt * 0.16
    let chestY = -pelvisYaw * 1.15 + this.combatBlend * idle * -0.18
    let chestZ = -pelvisDrop * 0.35 + weightShift * -0.03

    let headX = 0.04 + mix(0.06, 0.18, spr) * loc - breathe * 0.012 + hurt * -0.22 + this.slopePitch * 0.28 * slopeAmt
    let headY = pelvisYaw * 0.55 + glance * 0.34 + this.combatBlend * idle * 0.34
    let headZ = -this.turnBank * 0.5 + weightShift * -0.025

    // 5. Per-limb mocap-style kinematics (heel-strike -> flat -> toe-off -> swing knee clearance)
    for (const { arm, hand, elbow, knee, leg, foot, sign: s } of this.sides) {
      const lp = p + (s > 0 ? 0 : Math.PI)
      const cyc = ((lp / (Math.PI * 2)) % 1 + 1) % 1 // 0..1 gait cycle
      const { hipX, kneeX, ankleX } = legGait(cyc, spr)
      const hipZ = s * 0.048

      // Blend idle contrapposto & athletic combat staggered stance
      const idleHipX = (s > 0 ? 0.06 : -0.05) * weightShift + this.combatBlend * (s > 0 ? -0.26 : 0.28)
      const idleKneeX = -Math.max(0, s * weightShift) * 0.16 - this.combatBlend * 0.28 - this.landSquash * 0.58
      const idleHipZ = s * (0.048 + 0.095 * this.combatBlend) + weightShift * 0.03

      leg.rotation.x = mix(idleHipX, hipX, loc) + this.landSquash * 0.34
      leg.rotation.z = mix(idleHipZ, hipZ, loc) - pelvisDrop * 0.35
      if (knee) knee.rotation.x = mix(idleKneeX, kneeX, loc)
      foot.rotation.x = mix(-idleHipX * 0.65 - this.slopePitch * 0.65 * slopeAmt, ankleX - this.slopePitch * 0.45 * slopeAmt, loc)
      foot.rotation.z = -this.slopeRoll * 0.5 * slopeAmt

      // Airborne jump/fall pose (dynamic split-stride, arms spread for balance)
      if (air > 0.01) {
        const aAmt = clamp(air * 1.4)
        leg.rotation.x = mix(leg.rotation.x, s === 1 ? 0.52 : 1.08, aAmt)
        if (knee) knee.rotation.x = mix(knee.rotation.x, s === 1 ? -0.65 : -1.22, aAmt)
        foot.rotation.x = mix(foot.rotation.x, -0.58, aAmt)
        if (vy !== undefined) {
          const up = clamp(vy / 6) * aAmt, dn = clamp(-vy / 9) * aAmt
          leg.rotation.x = mix(mix(leg.rotation.x, 1.2, up), 0.3 + (s > 0 ? 0.1 : 0), dn)
          if (knee) knee.rotation.x = mix(mix(knee.rotation.x, -1.5, up), -0.2, dn)
          foot.rotation.x = mix(mix(foot.rotation.x, -0.3, up), 0.3, dn)
        }
      }
      const lift = clamp(this.legLift[s > 0 ? 1 : 0] * slopeAmt, -0.3, 0.45) // the ground rises under this foot: lift the knee, or reach down
      if (lift) {
        leg.rotation.x += lift > 0 ? lift * 1.1 : lift * 0.4
        if (knee) knee.rotation.x -= Math.max(0, lift) * 1.9
        foot.rotation.x -= lift * 0.3
      }
      if (this.turnBlend > 0.01) {
        const sw = Math.max(0, Math.sin(this.turnPhase + (s > 0 ? 0 : Math.PI))) * this.turnBlend
        leg.rotation.x += 0.34 * sw
        if (knee) knee.rotation.x -= 0.5 * sw
        foot.rotation.x += 0.12 * sw
      }
      if (hl > 0.01 || rc > 0.01) {
        leg.rotation.x += 0.7 * hl + 0.45 * rc
        if (knee) knee.rotation.x -= 1.1 * hl + 0.75 * rc
        foot.rotation.x -= 0.25 * hl
      }
      if (planted > 0.01 && s < 0) {
        leg.rotation.x += 0.05 * shuttle + 0.035 * toeTap
        if (knee) knee.rotation.x -= 0.06 * toeTap
        foot.rotation.x += 0.1 * toeTap
      }

      // Arms: natural counter-swing with bent elbows (tighter high-drive pump in sprint!)
      const armSwing = -Math.cos(lp) * mix(0.46, 0.92, spr) * loc
      const idleArmX = -0.10 + breathe * 0.025 + this.combatBlend * (s > 0 ? 0.52 : 0.38)
      const idleArmZ = s * (0.095 + breathe * 0.02 + this.combatBlend * (s > 0 ? 0.24 : 0.32))
      const idleElbow = 0.22 + this.combatBlend * (s > 0 ? 0.72 : 0.58)
      arm.rotation.x = mix(idleArmX, -0.14 + armSwing, loc * (1 - this.combatBlend * 0.45))
      arm.rotation.z = mix(idleArmZ, s * (0.10 + spr * 0.14 + air * 0.68), loc) + s * air * 0.55
      arm.rotation.y = s * (this.combatBlend * -0.18 + spr * 0.12 * loc)
      if (elbow) {
        const runElbow = mix(0.28 + 0.34 * Math.max(0, -armSwing), 1.05 + 0.35 * Math.max(0, -armSwing), spr)
        elbow.rotation.x = mix(idleElbow, runElbow, loc * (1 - this.combatBlend * 0.35)) + air * 0.24
      }
      hand.rotation.x = 0.14 + loc * 0.18 + breathe * 0.03 + this.combatBlend * 0.22
      hand.rotation.z = s * -0.05
      if (vy !== undefined && air > 0.01) {
        const aA = clamp(air * 1.4), up = clamp(vy / 6) * aA, dn = clamp(-vy / 9) * aA
        arm.rotation.x = mix(mix(arm.rotation.x, 1.0, up), 1.9, dn)
        arm.rotation.z += s * 0.35 * dn
        if (elbow) elbow.rotation.x = mix(elbow.rotation.x, 0.3, dn)
      }
      if (hl > 0.01) {
        arm.rotation.x = mix(arm.rotation.x, 0.55, hl)
        arm.rotation.z = mix(arm.rotation.z, s * 0.5, hl)
        if (elbow) elbow.rotation.x = mix(elbow.rotation.x, 0.3, hl)
      }

      // Aquatic freestyle / dive / treading water
      if (aquatic > 0.01) {
        const ph = (this.stroke + (s < 0 ? 0.5 : 0)) % 1
        const pull = smooth01((ph - 0.14) / 0.44)
        const recover = smooth01((ph - 0.62) / 0.38)
        const freestyle = mix(mix(-2.78, 0.72, pull), -2.78, recover)
        const lift = Math.sin(Math.PI * recover)
        const sweep = Math.sin(swimCycle * 2 - s * 0.4)
        arm.rotation.x = mix(arm.rotation.x, mix(-0.62 + Math.sin(swimCycle + s) * 0.14, mix(freestyle, -1.68 + 0.62 * sweep, deep), propulsion), aquatic)
        arm.rotation.z = mix(arm.rotation.z, s * (0.48 + (1 - propulsion) * (0.32 + 0.3 * Math.sin(swimCycle * 2)) + propulsion * (0.16 + lift * 0.64)) * (1 - deep * 0.12), aquatic)
        hand.rotation.x = mix(hand.rotation.x, 0.12 + pull * 0.34, aquatic)
        leg.rotation.x = mix(leg.rotation.x, s * Math.sin(swimCycle * 3 + 0.49) * (0.24 * propulsion + 0.34 * (1 - propulsion)) + deep * 0.09, aquatic) // still, it treads water
        foot.rotation.x = mix(foot.rotation.x, 0.42 + s * Math.sin(swimCycle * 3) * 0.22 * propulsion, aquatic)
        if (elbow) elbow.rotation.x = mix(elbow.rotation.x, 0.28 + 0.78 * Math.sin(pull * Math.PI) + 0.68 * lift, aquatic)
        if (knee) knee.rotation.x = mix(knee.rotation.x, -0.16 - 0.44 * Math.max(0, s * Math.sin(swimCycle * 3 - 0.72)) * (1 + 0.5 * (1 - propulsion)), aquatic)
      }

      // Seated rowing / sailing
      if (boat) {
        const row = options.rowing ?? 0
        leg.rotation.x = 1.44; leg.rotation.z = s * 0.30; foot.rotation.x = -1.22
        if (knee) knee.rotation.x = -0.82
        arm.rotation.x = 0.68 + s * 0.22 + row * 0.58
        arm.rotation.z = -0.34 * s
        hand.rotation.x = 0.78
        if (elbow) elbow.rotation.x = 0.54 + Math.max(0, -row) * 0.42
      }
      // Fishing (seated in the boat or standing on the caravel deck): a sweeping cast, a jerk on the bite, hand-over-hand reeling by line tension
      const cast = options.cast ?? 0, reel = options.reel ?? 0
      if (!swim && (cast > 0 || options.bite || reel > 0)) {
        const sweep = cast > 0 && cast < 1 ? mix(2.3, 0.45, easeOutCubic(cast)) : 0.55
        const cycle = Math.sin(t * 7 + (s > 0 ? 0 : Math.PI)) * 0.4 * reel
        arm.rotation.x = s > 0 ? sweep + cycle + (options.bite ? Math.max(0, Math.sin(t * 18)) * 0.4 : 0) : 0.85 - cycle
        arm.rotation.z = -0.25 * s
        if (elbow) elbow.rotation.x = 0.9 + (s > 0 ? 0 : 0.2) + reel * 0.3
      }
    }

    // 6. Active guard & enemy wind-up telegraph
    if (this.guardBlend > 0.01) {
      const g = this.guardBlend
      const R = this.sides[1], L = this.sides[0]
      if (options.attack && !options.guarding) {
        // Enemy wind-up telegraph: coils into the start of its zone's arc, so the side it will strike from reads on the body
        const hv = options.heavy ? 1.3 : 1.0
        const [tY, cY, tX, aX, aZ, el, fY, fZ] = ZONE_ARC[options.zone ?? 'top'].from
        torsoY = mix(torsoY, tY * hv, g)
        chestY = mix(chestY, cY * hv, g)
        torsoX = mix(torsoX, tX + (options.heavy ? 0.12 : 0), g)
        R.arm.rotation.x = mix(R.arm.rotation.x, Math.min(3.0, aX * (options.heavy ? 1.1 : 1)), g)
        R.arm.rotation.z = mix(R.arm.rotation.z, aZ * hv, g)
        if (R.elbow) R.elbow.rotation.x = mix(R.elbow.rotation.x, el, g)
        L.arm.rotation.x = mix(L.arm.rotation.x, options.zone === 'top' ? 2.4 : 0.55, g)
        figY += (fY - 0.06) * g
        figZ += fZ * g
      } else {
        // Raised-blade guard shaped by the covered zone
        const [tY, tX, aX, aZ, el, oX, fY] = ZONE_GUARD[options.guardZone ?? 'top']
        torsoX = mix(torsoX, tX, g)
        torsoY = mix(torsoY, tY, g)
        chestY = mix(chestY, tY * 0.6, g)
        figY += fY * g
        R.arm.rotation.x = mix(R.arm.rotation.x, aX, g)
        R.arm.rotation.z = mix(R.arm.rotation.z, aZ, g)
        if (R.elbow) R.elbow.rotation.x = mix(R.elbow.rotation.x, el, g)
        L.arm.rotation.x = mix(L.arm.rotation.x, oX, g)
        L.arm.rotation.z = mix(L.arm.rotation.z, -0.42, g)
        if (L.elbow) L.elbow.rotation.x = mix(L.elbow.rotation.x, 1.15, g)
        if (options.guardZone === 'low')
          for (const s of this.sides) {
            s.leg.rotation.x += 0.32 * g
            if (s.knee) s.knee.rotation.x -= 0.5 * g
          }
        // Blocked blow: the guard is knocked back and the body gives a step
        const bf = Math.sin(clamp((options.blockFx ?? 0) / 0.35) * Math.PI)
        if (bf > 0) {
          torsoX += 0.22 * bf
          figZ += 0.16 * bf
          R.arm.rotation.x -= 0.32 * bf
          headX -= 0.12 * bf
        }
      }
    }

    // 7. Charged heavy attack anticipation coil
    const chg = clamp((options.charge ?? 0) * 2.1)
    if (chg > 0.01) {
      const c = easeOutCubic(chg)
      torsoY -= 0.58 * c
      chestY -= 0.42 * c
      torsoX += 0.14 * c
      figY -= 0.09 * c
      this.sides[1].arm.rotation.x = mix(this.sides[1].arm.rotation.x, 2.48, c)
      this.sides[1].arm.rotation.z = mix(this.sides[1].arm.rotation.z, 0.78, c)
      if (this.sides[1].elbow) this.sides[1].elbow.rotation.x = mix(this.sides[1].elbow.rotation.x, 0.85, c)
      this.sides[0].arm.rotation.x = mix(this.sides[0].arm.rotation.x, 0.95, c)
      this.sides[0].arm.rotation.z = mix(this.sides[0].arm.rotation.z, -0.48, c)
    }

    // 8. 4-hit mocap-inspired melee combo choreography (anticipation -> snap -> follow-through)
    if (strike > 0.005) {
      const prog = 1 - clamp(strike) // 0 -> 1 over swing lifetime
      // Fast whip snap around 0.22..0.48, smooth damped recovery 0.48..1.0
      const snap = prog < 0.36 ? easeOutCubic(prog / 0.36) : 1 - smooth01((prog - 0.36) / 0.64) * 0.68
      const follow = Math.sin(clamp(strike) * Math.PI)
      const combo = (options.combo ?? 0) % 4
      const R = this.sides[1], L = this.sides[0]

      const zone = options.zone ?? 'top'
      const { from: A, to: B } = ZONE_ARC[zone]
      const at = (k: number) => mix(A[k], B[k], snap)
      torsoY += at(0) * follow
      chestY += at(1) * follow
      torsoX += at(2) * follow
      figY += at(6) * follow
      figZ += at(7) * follow
      R.arm.rotation.x = mix(R.arm.rotation.x, at(3), follow)
      R.arm.rotation.z = mix(R.arm.rotation.z, at(4), follow)
      if (R.elbow) R.elbow.rotation.x = mix(R.elbow.rotation.x, at(5), follow)
      // Off hand: joins the hilt on a cleave, counter-swings on flat cuts, reaches forward on a thrust
      if (zone === 'top') {
        L.arm.rotation.x = mix(L.arm.rotation.x, mix(2.5, 0.6, snap), follow)
        if (L.elbow) L.elbow.rotation.x = mix(L.elbow.rotation.x, 0.3, follow)
      } else if (zone === 'thrust') {
        L.arm.rotation.x = mix(L.arm.rotation.x, 0.9, follow)
        L.arm.rotation.z -= 0.3 * follow
      } else {
        L.arm.rotation.z -= 0.55 * follow
        L.arm.rotation.x -= 0.3 * follow
      }
      if (zone === 'low')
        for (const s of this.sides) {
          s.leg.rotation.x += 0.42 * follow
          if (s.knee) s.knee.rotation.x -= 0.62 * follow
        }
      // Third light: a flat cut becomes the spinning crescent
      if (combo === 2 && (zone === 'left' || zone === 'right')) figRotY += (1 - clamp(strike)) * Math.PI * 2 * (options.attack ? 0 : 1)
      // Fourth light (finisher): the whole arc rides a leap
      if (combo === 3) {
        const leap = Math.sin(clamp(prog / 0.62) * Math.PI)
        figY += leap * 0.36 - smooth01((prog - 0.55) / 0.45) * 0.14
        figZ -= 0.16 * follow
      }
      headY -= torsoY * 0.45 // eyes stay locked on target during torso whip!
    }

    // Perfect parry sweeping deflection snap
    if (parry > 0.01) {
      const pf = Math.sin(parry * Math.PI)
      chestY += 0.62 * pf
      this.sides[1].arm.rotation.x += 0.85 * pf
      this.sides[1].arm.rotation.z += 0.92 * pf
    }

    // 9. Sneak / crouch
    if (this.sneakBlend > 0.01) {
      const sn = this.sneakBlend
      figY -= 0.26 * sn
      torsoX -= 0.38 * sn
      chestX -= 0.16 * sn
      headX += 0.32 * sn
      for (const s of this.sides) {
        s.leg.rotation.x += 0.68 * sn
        if (s.knee) s.knee.rotation.x -= 0.92 * sn
        s.foot.rotation.x += 0.24 * sn
      }
    }

    // 10. Glide with wind-buffet micro-oscillation & dynamic wing bank
    if (airborne > 0.01) {
      const buffet = Math.sin(t * 6.4) * 0.035 + Math.cos(t * 9.7) * 0.02
      torsoX = mix(torsoX, -0.52 + buffet, airborne)
      figRotX = mix(figRotX, -0.40, airborne)
      figRotZ = mix(figRotZ, (options.glideBank ?? 0) * 1.15, airborne)
      for (const limb of this.sides) {
        limb.arm.rotation.z = mix(limb.arm.rotation.z, limb.sign * (1.44 + buffet), airborne)
        limb.arm.rotation.x = mix(limb.arm.rotation.x, -0.30 + limb.sign * (options.glideBank ?? 0), airborne)
        if (limb.elbow) limb.elbow.rotation.x = mix(limb.elbow.rotation.x, 0.22, airborne)
        limb.leg.rotation.x = mix(limb.leg.rotation.x, -0.22 + limb.sign * 0.08 * Math.sin(t * 2.5), airborne)
        if (limb.knee) limb.knee.rotation.x = mix(limb.knee.rotation.x, -0.28, airborne)
      }
    }

    // 11. Climb (alternating 3-point reach & pull, head angled up)
    if (this.climbBlend > 0.01) {
      const cb = this.climbBlend,
        rate = options.climbRate
      // Real vertical rate drives the reach cycle (stops at zero); a hang at zero stamina dangles and sways
      if (rate !== undefined) this.climbPhase += safeDt * Math.min(3.5, Math.abs(rate)) * 2.4
      const hang = options.hang ? 1 : 0,
        cs = rate === undefined ? strideSin * loc : Math.sin(this.climbPhase) * clamp(Math.abs(rate) / 1.2)
      headX = mix(headX, 0.42, cb)
      torsoX = mix(torsoX, -0.18, cb)
      figRotX -= this.slopePitch * 0.45 * cb
      figRotZ += hang * Math.sin(t * 2.1) * 0.05 * cb
      figY -= hang * 0.05 * (0.5 + 0.5 * Math.sin(t * 3.4)) * cb
      for (const s of this.sides) {
        s.arm.rotation.x = mix(s.arm.rotation.x, 2.52 + s.sign * cs * 0.72, cb)
        if (s.elbow) s.elbow.rotation.x = mix(s.elbow.rotation.x, 0.65 - s.sign * cs * 0.45, cb)
        s.hand.rotation.x = mix(s.hand.rotation.x, 0.42, cb)
        s.leg.rotation.x = mix(s.leg.rotation.x, 0.48 - s.sign * cs * 0.85, cb)
        if (s.knee) s.knee.rotation.x = mix(s.knee.rotation.x, -0.95 + s.sign * cs * 0.42, cb)
        s.foot.rotation.x = mix(s.foot.rotation.x, -0.52, cb)
        if (hang) {
          s.arm.rotation.x = mix(s.arm.rotation.x, 2.9, cb * hang)
          if (s.elbow) s.elbow.rotation.x = mix(s.elbow.rotation.x, 0.1, cb * hang)
          s.leg.rotation.x = mix(s.leg.rotation.x, 0.12 + s.sign * Math.sin(t * 1.7) * 0.1, cb * hang)
          if (s.knee) s.knee.rotation.x = mix(s.knee.rotation.x, -0.2, cb * hang)
        }
      }
    }
    // Mantle at the top: hands press down on the ledge while one knee comes up and the body folds over it
    if (this.mantle > 0) {
      const mp = Math.sin((1 - this.mantle / 0.55) * Math.PI)
      torsoX -= 0.45 * mp
      figY += 0.06 * mp
      for (const s of this.sides) {
        s.arm.rotation.x = mix(s.arm.rotation.x, 0.5, mp)
        if (s.elbow) s.elbow.rotation.x = mix(s.elbow.rotation.x, 0.9, mp)
      }
      this.sides[1].leg.rotation.x += 0.9 * mp
      if (this.sides[1].knee) this.sides[1].knee.rotation.x -= 1.1 * mp
    }

    // Hit reaction from the struck side: flat cuts twist and tip the body away, a cleave buckles it,
    // a sweep takes the legs, a thrust drives it back
    const hz = options.hitZone
    const hr = hz ? Math.sin(clamp(hurt / 0.31) * Math.PI * 0.5) : 0
    if (hr > 0.01) {
      if (hz === 'left' || hz === 'right') {
        const side = hz === 'right' ? 1 : -1
        torsoY += 0.34 * side * hr
        chestY += 0.22 * side * hr
        torsoZ -= 0.2 * side * hr
        headZ += 0.16 * side * hr
      } else if (hz === 'top') {
        figY -= 0.12 * hr
        headX += 0.3 * hr
        torsoX -= 0.18 * hr
        for (const s of this.sides) if (s.knee) s.knee.rotation.x -= 0.4 * hr
      } else if (hz === 'low') {
        figY -= 0.1 * hr
        torsoX -= 0.22 * hr
        this.sides[0].leg.rotation.x -= 0.4 * hr
        if (this.sides[1].knee) this.sides[1].knee.rotation.x -= 0.7 * hr
      } else {
        figZ += 0.22 * hr
        chestX += 0.22 * hr
        torsoX += 0.12 * hr
      }
    }

    // 12. Poise-break stagger (buckled knees, hunched swaying torso)
    if (this.stunBlend > 0.01) {
      const st = this.stunBlend
      const wobble = Math.sin(t * 11.0 + this.idleSeed)
      figY -= 0.18 * st
      torsoX = mix(torsoX, -0.42 + wobble * 0.08, st)
      chestZ = mix(chestZ, wobble * 0.18, st)
      headX = mix(headX, -0.35, st)
      for (const s of this.sides) {
        s.leg.rotation.x = mix(s.leg.rotation.x, 0.42, st)
        if (s.knee) s.knee.rotation.x = mix(s.knee.rotation.x, -0.78, st)
        s.arm.rotation.z = mix(s.arm.rotation.z, s.sign * 0.52, st)
      }
    }

    // 13. Tactical tucked shoulder-roll dodge
    const roll = clamp((options.roll ?? 0) / 0.36)
    if (roll > 0.005) {
      const bend = Math.sin(Math.PI * roll)
      figRotX = roll * Math.PI * 2
      figRotZ += 0.24 * bend // slight diagonal shoulder-roll realism
      figY += 0.075 * (1 - Math.cos(roll * Math.PI * 2)) - 0.4 * bend // a 0.15 m hop; the roll turns about the pelvis (see the commit)
      torsoX -= 0.56 * bend
      chestX -= 0.32 * bend
      headX -= 0.42 * bend
      for (const s of this.sides) {
        s.leg.rotation.x += 1.48 * bend
        if (s.knee) s.knee.rotation.x -= 1.32 * bend
        s.foot.rotation.x -= 0.65 * bend
        s.arm.rotation.x += 1.05 * bend
        if (s.elbow) s.elbow.rotation.x += 0.92 * bend
      }
    }

    // 14. Aquatic body pitch & roll blend
    if (aquatic > 0.005) {
      figY = mix(figY, (0.30 - 0.8 * (1 - propulsion) * (1 - deep) + Math.sin(swimCycle * 2) * 0.036 * propulsion) * (1 - deep * 0.28), aquatic)
      figRotX = mix(figRotX, mix(-0.36, -1.26, propulsion) + clamp((options.diveVelocity ?? 0) * 0.25, -0.7, 0.7) - smooth01(this.plunge / 0.4) * 0.5, aquatic)
      figRotY = mix(figRotY, bodyRoll * 0.27, aquatic)
      figRotZ = mix(figRotZ, bodyRoll, aquatic)
      torsoZ = mix(torsoZ, bodyRoll * 0.8, aquatic)
      headX = mix(headX, 0.26 + 0.16 * propulsion - deep * 0.18, aquatic)
      headY += aquatic * (1 - deep) * propulsion * Math.pow(Math.max(0, Math.cos(swimCycle)), 4) * 0.72
    }

    // 15. Defeat: the knees buckle, then the body topples about the pelvis away from the blow and comes to rest on the ground
    const buckle = smooth01(lying / 0.45),
      topple = Math.pow(clamp((lying - 0.3) / 0.7), 2)
    if (lying > 0.001) {
      const df = easeOutCubic(lying)
      torsoX = mix(torsoX, 0.28 * (1 - topple), df)
      for (const s of this.sides) {
        // the arm on the side it lies on folds in so it does not end under the body; the upper one rests along the flank, not raised
        const fs = s.sign * Math.sin(options.fall ?? 0)
        s.arm.rotation.z = mix(s.arm.rotation.z, s.sign * 1.15 * (1 - 0.85 * topple * Math.max(0, fs) - 1.0 * topple * Math.max(0, -fs)), df)
        // the stance arm (raised blade) goes slack on the ground
        s.arm.rotation.x = mix(s.arm.rotation.x, 0.12, topple)
        if (s.elbow) s.elbow.rotation.x = mix(s.elbow.rotation.x, 0.35, topple)
        if (s.knee) s.knee.rotation.x = mix(s.knee.rotation.x, -0.95 + 0.6 * topple, buckle)
        // pushing up: the hands plant on the ground
        if (rise > 0) {
          s.arm.rotation.x = mix(s.arm.rotation.x, 1.15, rise)
          if (s.elbow) s.elbow.rotation.x = mix(s.elbow.rotation.x, 0.3, rise)
        }
      }
    }

    // Reach: the near arm goes out toward what it gathers
    if (rc > 0.01) {
      const R = this.sides[1]
      R.arm.rotation.x = mix(R.arm.rotation.x, 1.25, rc)
      R.arm.rotation.z = mix(R.arm.rotation.z, 0.25, rc)
      if (R.elbow) R.elbow.rotation.x = mix(R.elbow.rotation.x, 0.35, rc)
      headX -= 0.2 * rc
    }
    // Helm: stands planted with the right hand on the tiller and the body leaning with the rudder
    if (this.helmBlend > 0.01) {
      const hb = this.helmBlend, R = this.sides[1], L = this.sides[0]
      torsoY += (options.steer ?? 0) * 0.28 * hb
      R.arm.rotation.x = mix(R.arm.rotation.x, 0.95, hb)
      R.arm.rotation.z = mix(R.arm.rotation.z, 0.12, hb)
      if (R.elbow) R.elbow.rotation.x = mix(R.elbow.rotation.x, 0.75, hb)
      L.arm.rotation.x = mix(L.arm.rotation.x, 0.15, hb)
      L.arm.rotation.z = mix(L.arm.rotation.z, -0.42, hb)
      if (L.elbow) L.elbow.rotation.x = mix(L.elbow.rotation.x, 1.2, hb)
      for (const side of this.sides) {
        side.leg.rotation.x = mix(side.leg.rotation.x, 0.08 * side.sign, hb)
        side.leg.rotation.z = mix(side.leg.rotation.z, side.sign * 0.14, hb)
        if (side.knee) side.knee.rotation.x = mix(side.knee.rotation.x, -0.12, hb)
      }
    }
    // Idle layers (a hand on the hip, folded arms, rubbing the neck, a look at the horizon, a shifted foot), one at a time on slow timers, and speaking gestures
    const calm = idle * (1 - clamp(this.combatBlend / 0.2)) * (boat || swim || air > 0.05 || lying > 0.01 ? 0 : 1) * (1 - this.climbBlend) * (1 - this.helmBlend)
    if (calm > 0.01) {
      const cyc = t * 0.09 + this.idleSeed * 0.37,
        kind = Math.floor(cyc) % 5,
        fr = cyc - Math.floor(cyc),
        w = (fr < 0.4 ? smooth01(Math.sin((Math.PI * fr) / 0.4)) : 0) * calm * (1 - this.talkBlend),
        R = this.sides[1],
        L = this.sides[0]
      if (w > 0.005) {
        if (kind === 0) {
          R.arm.rotation.z = mix(R.arm.rotation.z, 0.62, w)
          R.arm.rotation.x = mix(R.arm.rotation.x, -0.12, w)
          if (R.elbow) R.elbow.rotation.x = mix(R.elbow.rotation.x, 1.7, w)
        } else if (kind === 1) {
          for (const side of this.sides) {
            side.arm.rotation.x = mix(side.arm.rotation.x, 0.95, w)
            side.arm.rotation.z = mix(side.arm.rotation.z, -side.sign * 0.2, w)
            if (side.elbow) side.elbow.rotation.x = mix(side.elbow.rotation.x, 2.1, w)
          }
        } else if (kind === 2) {
          R.arm.rotation.x = mix(R.arm.rotation.x, 2.35, w)
          R.arm.rotation.z = mix(R.arm.rotation.z, 0.1, w)
          if (R.elbow) R.elbow.rotation.x = mix(R.elbow.rotation.x, 2.0, w)
          headZ += 0.1 * w
        } else if (kind === 3) {
          headX -= 0.12 * w
          headY += Math.sin(t * 0.7 + this.idleSeed) * 0.4 * w
        } else {
          R.leg.rotation.x += 0.12 * w
          if (R.knee) R.knee.rotation.x -= 0.14 * w
          figY -= 0.012 * w
        }
      }
      const tk = this.talkBlend * calm
      if (tk > 0.01) {
        headX += Math.sin(t * 3.3 + this.idleSeed) * 0.05 * tk
        headY += Math.sin(t * 1.3 + this.idleSeed) * 0.1 * tk
        R.arm.rotation.x = mix(R.arm.rotation.x, 1.0 + Math.sin(t * 2.6 + this.idleSeed) * 0.4, tk * 0.8)
        if (R.elbow) R.elbow.rotation.x = mix(R.elbow.rotation.x, 1.1 + Math.sin(t * 2.6 + 1) * 0.35, tk * 0.8)
        L.arm.rotation.x = mix(L.arm.rotation.x, 0.5 + Math.sin(t * 2.1 + 2) * 0.25, tk * 0.5)
      }
    }

    // Fatigue (0.14): spine rounds, head hangs, a raised guard sags and the shoulders heave with each laboured breath
    if (tired > 0.01) {
      torsoX -= 0.13 * tired
      chestX -= 0.06 * tired + Math.max(0, breathe) * 0.03 * tired
      headX -= 0.08 * tired
      figY -= 0.025 * tired
      for (const side of this.sides) {
        side.arm.rotation.x -= 0.22 * tired * this.guardBlend
        side.arm.rotation.z += side.sign * Math.max(0, breathe) * 0.035 * tired
        if (side.elbow) side.elbow.rotation.x -= 0.18 * tired * this.guardBlend
      }
    }

    // Gaze lead (0.13 Sanctum): the head finds the threat before the torso finishes turning
    this.lookYaw = damp(this.lookYaw, clamp(options.lookYaw ?? 0, -1.15, 1.15), 8.0, safeDt)
    this.lookPitch = damp(this.lookPitch, clamp(options.lookPitch ?? 0, -0.5, 0.45), 8.0, safeDt)
    const gazeLive = (1 - lying) * (1 - this.stunBlend * 0.75) * (1 - airborne) * (1 - clamp(aquatic)) * (1 - clamp((options.roll ?? 0) * 2))
    headY += this.lookYaw * gazeLive
    headX += this.lookPitch * gazeLive

    // Commit transforms
    const size = this.height * this.stature
    this.figure.position.set(hipSway * (1 - aquatic), figY, figZ)
    this.figure.rotation.set(figRotX, figRotY, figRotZ)
    if (lying > 0.001) {
      // Rotate about a horizontal axis perpendicular to the fall, then re-seat the pelvis so the torso ends on the terrain, not under it
      const fx = Math.sin(options.fall ?? 0),
        fz = Math.cos(options.fall ?? 0),
        settle = Math.sin(clamp((dead - 0.82) / 0.18) * Math.PI) * 0.03
      this.figure.quaternion.premultiply(FALL.setFromAxisAngle(AXIS.set(fz, 0, -fx), topple * Math.PI * 0.5))
      const pelvis = mix(mix(HIP, HIP * 0.66, buckle), REST + 0.2 * Math.abs(fx), topple) + settle
      this.figure.position.set(fx * 0.3 * topple * size, pelvis * size, fz * 0.3 * topple * size).sub(PIVOT.set(0, HIP * size, 0).applyQuaternion(this.figure.quaternion))
    }
    // Swim and roll turn about the pelvis, not the feet: the swimmer stays under the root, the roller stays low
    if (aquatic > 0.005 && lying < 0.001) this.figure.position.z -= aquatic * PIVOT.set(0, HIP * size, 0).applyEuler(this.figure.rotation).z
    if (roll > 0.005 && lying < 0.001) {
      PIVOT.set(0, HIP * size, 0)
      this.figure.position.y += HIP * size
      this.figure.position.sub(PIVOT.applyEuler(this.figure.rotation))
    }
    this.figure.scale.setScalar(size)
    this.torso.rotation.set(torsoX, torsoY, torsoZ)
    this.chest.rotation.set(chestX, chestY, chestZ)
    this.head.rotation.set(headX, headY, headZ)

    // 16. Secondary spring-damper physics on braid (reacts to speed, accel, turns, wind, jumps)
    const targetBX = -0.14 - speed * 0.055 - this.accelLean * 1.6 - air * 0.45 + Math.sin(t * 3.1 + this.idleSeed) * 0.04 * wind
    const targetBZ = -this.turnBank * 2.4 + strideCos * 0.18 * loc + Math.sin(t * 2.2 + this.idleSeed) * 0.06 * wind
    const stiff = 62, dampK = 9.5
    this.braidVX += ((targetBX - this.braidX) * stiff - this.braidVX * dampK) * safeDt
    this.braidVZ += ((targetBZ - this.braidZ) * stiff - this.braidVZ * dampK) * safeDt
    this.braidX += this.braidVX * safeDt
    this.braidZ += this.braidVZ * safeDt
    this.inertiaPitch = this.braidX
    this.inertiaRoll = this.braidZ
    if (this.braid) {
      this.braid.rotation.x = this.braidX
      this.braid.rotation.z = this.braidZ
    }

    // Emissive telegraph / hit flash / spirit shield / parry glow
    const warn = brace && options.attack && !options.guarding ? (options.heavy ? 0.58 : 0.30) : 0
    this.material.emissive.setRGB(
      hurt * 0.92 + warn + parry * 0.85,
      hurt * 0.24 + (options.heavy && brace && !options.guarding ? 0.08 : warn * 0.68) + (options.shield ? 0.24 : 0) + parry * 0.65,
      hurt * 0.06 + (options.shield ? 0.38 : 0) + parry * 0.22,
    )
    if (this.shade && !hurt) this.material.emissive.setHex(this.shade)
    this.shadow.visible = !boat && !swim && air < 0.32 && (options.toSea ?? 1) > 0
    ;(this.shadow.material as T.MeshBasicMaterial).opacity = 0.56 * (1 - 0.8 * topple)
  }
}

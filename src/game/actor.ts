import * as T from 'three'
import { clamp, mix } from './world'
import { bindFigure } from './rig'

export class Actor {
  readonly root: T.Group
  readonly figure: T.Group
  private readonly torso: T.Object3D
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
  private phase = Math.random() * Math.PI * 2
  private stride = 0
  private swimBlend = 0
  private diveBlend = 0
  private glideBlend = 0
  private stroke = 0
  private readonly height: number
  private stature = 1
  private shade = 0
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
    const part = (name: string) => this.figure.getObjectByName(name) as T.Mesh
    this.torso = part('Torso')
    this.head = part('Head')
    this.braid = part('Braid')
    this.material = rig.material
    this.sides = ['L', 'R'].map((label, i) => {
      const arm = part('Arm' + label),
        hand = part('Hand' + label),
        leg = part('Leg' + label),
        foot = part('Foot' + label),
        elbow = part('Elbow' + label), knee = part('Knee' + label)
      ;(elbow ?? arm).attach(hand)
      ;(knee ?? leg).attach(foot)
      this.torso.attach(arm)
      return { arm, hand, elbow, knee, leg, foot, sign: i === 0 ? -1 : 1 }
    })
    this.torso.attach(this.head)
    if (this.braid) this.torso.attach(this.braid)
    this.figure.scale.setScalar(height)
    this.root.add(this.figure)
    this.shadow = new T.Mesh(
      new T.PlaneGeometry(1.18, 1.29),
      new T.MeshBasicMaterial({
        map: shadowMap,
        transparent: true,
        color: 0x1b1110,
        opacity: 0.74,
        depthWrite: false,
      }),
    )
    this.shadow.rotation.x = -Math.PI / 2
    this.shadow.position.set(-0.063, 0.074, 0.032)
    this.root.add(this.shadow)
    scene.add(this.root)
  }
  slope(dx: number, dz: number) {
    const a = this.root.rotation.y,
      u = dx * Math.cos(a) - dz * Math.sin(a),
      v = dx * Math.sin(a) + dz * Math.cos(a)
    this.shadow.rotation.set(-Math.PI / 2 - Math.atan(v), 0, Math.atan(u), 'ZXY')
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
      brace?: boolean
      shield?: boolean
      attack?: boolean
      combo?: number
      roll?: number
      sneak?: boolean
      glide?: boolean
      climb?: boolean
      charge?: number
    } = {},
  ) {
    const { swim, boat, brace } = options
    const air = options.jump || 0,
      dive = options.dead || 0,
      hurt = options.flash || 0
    this.stride = mix(this.stride, clamp(speed / 3.25), clamp(dt * 11))
    this.phase += dt * Math.min(15.2, 3.4 + speed * 1.57)
    this.swimBlend = mix(this.swimBlend, Number(!!swim), 1 - Math.exp(-dt * 6.6))
    this.diveBlend = mix(this.diveBlend, Number(!!options.submerged), 1 - Math.exp(-dt * 4.8))
    this.glideBlend = mix(this.glideBlend, Number(!!options.glide), 1 - Math.exp(-dt * 4.2))
    this.stroke = (this.stroke + dt * (.54 + Math.min(5, speed) * .111)) % 1
    const aquatic = this.swimBlend, deep = this.diveBlend, airborne = this.glideBlend
    const propulsion = clamp(speed / 1.8), cycle = this.stroke * Math.PI * 2
    const bodyRoll = Math.cos(cycle) * .26 * propulsion * (1 - .55 * deep)

    const lean = this.stride,
      breathe = Math.sin(t * 2.63 + this.phase * 0.019)
    const stride = Math.cos(this.phase) * lean
    const action = Math.sin(clamp(strike) * Math.PI)
    const swing = stride * (0.58 + clamp(speed / 8) * 0.24)
    this.figure.position.y = Math.abs(stride) * 0.062 + 0.007 * breathe - (boat ? 0.34 : 0) - dive * 0.82
    this.figure.position.y = mix(this.figure.position.y, (.30 + Math.sin(cycle * 2) * .034 * propulsion) * (1 - deep * .28), aquatic)
    this.figure.position.z = 0
    this.figure.rotation.x = mix(dive * .51, mix(-.36, -1.25, propulsion) + (options.diveVelocity ?? 0) * .08, aquatic)
    this.figure.rotation.y = aquatic * bodyRoll * .27
    this.figure.rotation.z = bodyRoll * aquatic + airborne * (options.glideBank ?? 0)
    this.figure.scale.setScalar(this.height * this.stature * (1 - dive * 0.65))
    this.torso.rotation.x = -0.042 - 0.128 * lean + breathe * 0.021 + hurt * 0.232 + (brace ? -0.19 : 0)
    this.torso.rotation.z = 0.041 * stride
    this.torso.rotation.y = -0.184 * stride + action * 0.43
    this.head.rotation.x = 0.048 + 0.041 * lean
    this.head.rotation.y = 0.12 * stride - 0.25 * action + Math.sin(t * 1.1) * 0.042
    if (this.braid) {
      this.braid.rotation.x = -0.133 - 0.11 * lean + Math.sin(this.phase * 2) * 0.066 * lean
      this.braid.rotation.z = 0.166 * stride + 0.044 * breathe
    }
    this.torso.rotation.z = mix(this.torso.rotation.z, bodyRoll, aquatic)
    this.head.rotation.x = mix(this.head.rotation.x, .25 + .15 * propulsion - deep * .19, aquatic)
    this.head.rotation.y += aquatic * (1 - deep) * propulsion * Math.pow(Math.max(0, Math.cos(cycle)), 4) * .68
    for (const { arm, hand, elbow, knee, leg, foot, sign: s } of this.sides) {
      const kick = (1 + Math.sin(this.phase) * s) * 0.4 * lean
      leg.rotation.x = boat ? 1.44 : s * swing + kick * 0.36 + Math.min(air, 0.55) * (s === 1 ? 0.6 : 1.32)
      leg.rotation.z = boat ? s * 0.32 : s * 0.052
      foot.rotation.x = boat ? -1.26 : -0.054 - kick - 0.7 * clamp(air)
      arm.rotation.x = -.147 - s * swing * .8
      arm.rotation.z = s * (0.073 + air * 0.73 + 0.024 * breathe)
      hand.rotation.x = .19 + lean * .22 + .043 * breathe
      if (elbow) elbow.rotation.x = .14 + .32 * clamp(s * stride) + air * .19
      if (knee) knee.rotation.x = -clamp(s * stride + air * .42) * .92
      if (aquatic > .01) {
        const phase = (this.stroke + (s < 0 ? .5 : 0)) % 1
        const ease = (f: number) => clamp(f) ** 2 * (3 - 2 * clamp(f))
        const pull = ease((phase - .16) / .45), recover = ease((phase - .65) / .35)
        const freestyle = mix(mix(-2.72, .67, pull), -2.72, recover)
        const lift = Math.sin(Math.PI * recover)
        const sweep = Math.sin(cycle * 2 - s * .4)
        arm.rotation.x = mix(arm.rotation.x, mix(-.63 + Math.sin(cycle + s) * .12, mix(freestyle, -1.64 + .61 * sweep, deep), propulsion), aquatic)
        arm.rotation.z = mix(arm.rotation.z, s * (.46 + propulsion * (.16 + lift * .61)) * (1 - deep * .12), aquatic)
        hand.rotation.x = mix(hand.rotation.x, .10 + pull * .30, aquatic)
        leg.rotation.x = mix(leg.rotation.x, (s * Math.sin(cycle * 2 + .49) * .22 * propulsion) + deep * .085, aquatic)
        foot.rotation.x = mix(foot.rotation.x, .38 + s * Math.sin(cycle * 2) * .19 * propulsion, aquatic)
        if (elbow) elbow.rotation.x = mix(elbow.rotation.x, .26 + .73 * Math.sin(pull * Math.PI) + .64 * lift, aquatic)
        if (knee) knee.rotation.x = mix(knee.rotation.x, -.15 - .40 * Math.max(0, s * Math.sin(cycle * 2 - .72)) * propulsion, aquatic)
      }
      if (boat) {
        arm.rotation.x = 0.672 + s * 0.26 + (options.rowing ?? 0) * 0.56
        hand.rotation.x = 0.83
        arm.rotation.z = -0.396
        if (knee) knee.rotation.x = -.80
        if (elbow) elbow.rotation.x = .56
      }
      if (brace) {
        arm.rotation.x = -0.52
        hand.rotation.x = .71
        if (elbow) elbow.rotation.x = 1.14
      }
      if (s > 0 || options.shield) {
        arm.rotation.x = mix(arm.rotation.x, options.attack ? 1.31 : 1.56, action)
        hand.rotation.x = mix(hand.rotation.x, 0.13, action)
        arm.rotation.z += s * (options.shield ? 0.92 : 0.26) * action
      } else arm.rotation.z += s * action * 0.39
    }
    const roll = clamp((options.roll ?? 0) / 0.36),
      wind = clamp((options.charge ?? 0) * 2)
    if (wind > 0) {
      this.torso.rotation.y -= 0.62 * wind
      this.sides[1].arm.rotation.x += 1.92 * wind
      this.sides[1].arm.rotation.z += 0.7 * wind
    }
    if (options.attack) {
      this.torso.rotation.y += 0.43 * action
      this.figure.position.z = -action * 0.29
      this.sides[0].arm.rotation.x += 0.63 * (1 - action)
    }
    if (options.brace && options.attack) {
      this.torso.rotation.y = -0.61
      this.sides[1].arm.rotation.x = 1.34
      this.sides[1].arm.rotation.z = 0.96
      this.sides[1].hand.rotation.x = 1.1
    }
    if (options.combo === 1) {
      this.torso.rotation.y -= 1.36 * action
      this.sides[1].arm.rotation.z += 0.81 * action
    }
    if (options.combo === 2) this.sides[1].arm.rotation.x += 0.74 * action
    if (options.sneak) {
      this.figure.position.y -= 0.24
      this.torso.rotation.x -= 0.44
      for (const s of this.sides) {
        s.leg.rotation.x += 0.68
        s.foot.rotation.x -= 1.35
      }
    }
    if (airborne > .01) {
      this.torso.rotation.x = mix(this.torso.rotation.x, -.55, airborne)
      this.figure.rotation.x = mix(this.figure.rotation.x, -.38, airborne)
      for (const limb of this.sides) {
        limb.arm.rotation.z = mix(limb.arm.rotation.z, limb.sign * 1.43, airborne)
        limb.arm.rotation.x = mix(limb.arm.rotation.x, -.32 + limb.sign * (options.glideBank ?? 0), airborne)
        if (limb.elbow) limb.elbow.rotation.x = mix(limb.elbow.rotation.x, .24, airborne)
        if (limb.knee) limb.knee.rotation.x = mix(limb.knee.rotation.x, -.23, airborne)
      }
    }
    if (options.climb) {
      for (const s of this.sides) {
        s.arm.rotation.x = 2.56 + s.sign * stride * 0.73
        s.hand.rotation.x = 0.41
        s.leg.rotation.x = 0.43 + s.sign * stride
        s.foot.rotation.x = -0.63
      }
    }
    if (roll > 0) {
      const bend = Math.sin(Math.PI * roll)
      this.figure.rotation.x = roll * Math.PI * 2
      this.figure.position.y += 0.89 * (1 - Math.cos(roll * Math.PI * 2)) - 0.28 * bend
      this.torso.rotation.x -= 0.51 * bend
      for (const s of this.sides) {
        s.leg.rotation.x += 1.51 * bend
        s.foot.rotation.x -= 1.47 * bend
        s.arm.rotation.x += 1.09 * bend
      }
    }
    this.material.emissive.setRGB(
      hurt * 0.84 + (brace ? 0.33 : 0),
      hurt * 0.25 + (options.shield ? 0.21 : 0),
      hurt * 0.067 + (options.shield ? 0.33 : 0),
    )
    if (this.shade && !hurt) this.material.emissive.setHex(this.shade)
    this.shadow.visible = !boat && !swim && air < 0.26 && (options.toSea ?? 1) > 0
  }
}

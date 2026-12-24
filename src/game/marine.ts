import { angle, clamp, delta, mix, step, type Point } from './world'

export function tradeWind(p: Point, time: number, storm: boolean) {
  const from = .88 + .17 * Math.sin(time * .053 + p.x * .003) + .13 * Math.cos(p.z * .006 - time * .16)
  const strength = (storm ? 13.2 : 8.3) + 1.1 * Math.sin(time * .27 + p.z * .019) + .51 * Math.cos(time * .82 + p.x * .022)
  return { from, strength }
}

/** The same field in the sea shader, so a gust is felt where its cat's paw is seen: -1..1 */
export const GUST_GLSL = `float gustField(vec2 p, float t) {
  float u = dot(p, vec2(-0.771, 0.637)) - 5.0 * t, v = dot(p, vec2(0.637, 0.771));
  return clamp(1.5 * sin(u * 0.055 + 1.3 * sin(v * 0.031)) * sin(v * 0.07 + 1.1 * sin(u * 0.023 + 2.0)), -1.0, 1.0);
}`

/** Gusts that drift down the wind as dark patches: about -0.3..0.6 of the trade wind at this spot and moment */
export function gustAt(p: Point, time: number) {
  const u = -.771 * p.x + .637 * p.z - 5 * time, v = .637 * p.x + .771 * p.z
  const g = clamp(1.5 * Math.sin(u * .055 + 1.3 * Math.sin(v * .031)) * Math.sin(v * .07 + 1.1 * Math.sin(u * .023 + 2)), -1, 1)
  return g * (g > 0 ? .6 : .3)
}

export function windAt(p: Point, time: number, storm: boolean, heading: number, velocity: number) {
  const trueWind = tradeWind(p, time, storm)
  trueWind.strength *= 1 + gustAt(p, time)
  const dx = -Math.sin(trueWind.from) * trueWind.strength - Math.sin(heading) * velocity
  const dz = Math.cos(trueWind.from) * trueWind.strength + Math.cos(heading) * velocity
  const from = Math.atan2(-dx, dz)
  const relative = delta(heading, from), attack = Math.abs(relative)
  const desired = clamp(.10 + Math.pow(attack / Math.PI, .83) * .86)
  const drive = attack < .63 ? .05 + (attack / .63) ** 4 * .20 : .27 + .73 * Math.pow(Math.sin((attack - .63) * .84), .64)
  return { ...trueWind, apparent: from, relative, desired, drive, apparentStrength: Math.hypot(dx, dz) }
}

export function buoyancy(p: Point, yaw: number, length: number, beam: number, surface: (p: Point) => number) {
  const fore = surface(step(p, yaw, length)), aft = surface(step(p, yaw + Math.PI, length))
  const port = surface(step(p, yaw - Math.PI / 2, beam)), starboard = surface(step(p, yaw + Math.PI / 2, beam))
  return { level: (fore + aft + port + starboard) * .25, pitch: Math.atan2(aft - fore, length * 2), roll: Math.atan2(starboard - port, beam * 2) }
}

export const sideOf = (from: Point, heading: number, target: Point) => delta(heading, angle(from, target))

export type Hook = { phase: 'waiting' | 'hooked'; float: Point; age: number; tension: number; progress: number }
// What the line just did, for the deck to draw: a fish arcing aboard, or a cut line going slack (age counts up to DROP_TIME)
export type Drop = { kind: 'landed' | 'lost'; age: number; float: Point; progress: number }
export const DROP_TIME = { landed: 1.2, lost: .4 }
// How far a gun has run inboard (m) this long after it fired: a sharp kick, then hauled out again within about a second and a half
export const gunKick = (age: number) => age < 0 ? 0 : .45 * Math.min(1, age * 40) * Math.exp(-age * 2.4)
export class Marine {
  trim = .46
  canvas = .48
  leeway = 0
  manual = false
  rudder = 0
  recoil = 0
  fired: number[] = Array(12).fill(-9) // when each gun last fired: port 0-5 from the stern, then starboard 6-11
  wind = windAt({ x: 0, z: 0 }, 0, false, 2, 0)
  hook: Hook | null = null
  drop: Drop | null = null
  catchCount = 0

  reset() {
    this.hook = this.drop = null; this.trim = .46; this.canvas = .48; this.manual = false; this.groove = this.idle = 0; this.recoil = 0; this.leeway = 0; this.rudder = 0; this.fired.fill(-9)
  }
  /** 0..1: how settled a great ship trimmed by hand is in the groove; simulation.ts gives her up to an eighth more speed for it */
  groove = 0
  /** Seconds since the sheets were last touched: after twenty the crew take them back */
  private idle = 0
  update(p: Point, dt: number, time: number, storm: boolean, heading: number, speed: number, large: boolean, fwd: number, rudder: number, sheet: number, full: boolean, assisted: boolean, cap: number) {
    this.wind = windAt(p, time, storm, heading, Math.max(0, speed))
    this.rudder = mix(this.rudder, rudder, 1 - Math.exp(-dt * 4.6))
    this.recoil = mix(this.recoil, 0, 1 - Math.exp(-dt * 3.8))
    // only a great ship is trimmed by hand
    if (sheet && large) { this.manual = true; this.idle = 0; this.trim = clamp(this.trim + sheet * dt * .65, .045, 1) }
    else if ((this.idle += dt) > 20) this.manual = false
    if ((assisted && !this.manual) || !large) this.trim = mix(this.trim, this.wind.desired, 1 - Math.exp(-dt * 1.7))
    const load = fwd > 0 ? (full ? 1 : .84) : fwd < 0 ? .07 : 0
    this.canvas = mix(this.canvas, load, 1 - Math.exp(-dt * 1.65))
    const eff = Math.exp(-8.5 * (this.trim - this.wind.desired) ** 2), trimEfficiency = .35 + .65 * eff
    const want = large && this.manual && fwd > 0 ? clamp((eff - .84) / .14) : 0
    this.groove = want > this.groove ? Math.min(want, this.groove + .42 * dt) : Math.max(want, this.groove - .7 * dt)
    const drive = this.wind.drive * trimEfficiency * clamp(this.wind.strength / 8.3, .74, 1.36)
    this.leeway = large ? -Math.sin(this.wind.relative) * Math.max(0, speed) * (.035 + .13 * (1 - drive)) : 0
    return cap * (fwd < 0 ? -.25 : fwd > 0 ? (.13 + drive) * this.canvas : 0)
  }
  tick(dt: number) {
    if (this.drop && (this.drop.age += dt) >= DROP_TIME[this.drop.kind]) this.drop = null
  }
  fish(p: Point, yaw: number, dt: number, input: { cast: boolean; reel: boolean; speed: number }): 'cast' | 'bite' | 'lost' | 'landed' | undefined {
    if (!this.hook) {
      if (!input.cast || Math.abs(input.speed) > 1.75) return
      this.hook = { phase: 'waiting', float: step(p, yaw + .57, 12), age: 0, tension: .24, progress: 0 }
      return 'cast'
    }
    const line = this.hook, end = (kind: Drop['kind']) => { this.drop = { kind, age: 0, float: line.float, progress: line.progress }; this.hook = null }
    line.age += dt
    if (Math.abs(input.speed) > 4.2) { end('lost'); return 'lost' }
    if (line.phase === 'waiting') {
      if (line.age < 2.7) return
      line.age = 0; line.phase = 'hooked'; return 'bite'
    }
    const pull = .36 + .52 * Math.pow(.5 + .5 * Math.sin(line.age * 2.7 + Math.sin(line.age * .78)), 2)
    line.tension = clamp(line.tension + dt * (input.reel ? pull * .48 + .05 : -.25 + pull * .075))
    line.progress = clamp(line.progress + dt * (input.reel && line.tension < .93 ? .26 - pull * .073 : -.033))
    if (line.tension >= .985 || line.age > 37) { end('lost'); return 'lost' }
    if (line.progress >= .995) { this.catchCount++; end('landed'); return 'landed' }
  }
}

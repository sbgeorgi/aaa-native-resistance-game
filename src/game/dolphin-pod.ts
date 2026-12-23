// The movement of a dolphin pod that keeps company with a fast boat or a swimmer in deep water. Pure (no three.js), seeded, and still
// when time stands still. dolphins.ts draws it; tools/dolphin-check.cjs sails it.
import { clamp, delta, rand, smooth, step, type Point } from './world'

// ama: how much further an outrigger reaches than the beam, on the starboard side only
export type Hull = Point & { yaw: number; half: number; beam: number; draft: number; ama?: number }
// the colour of a dolphin's own spray: the sea and the particles draw it as white water, not as a cannon splash
export const DOLPHIN_SPRAY = 0xdff5ff
export type PodEnv = {
  hero: Point
  yaw: number // the way she is going: the bow or the swimmer's facing, never the camera
  mode: 'sail' | 'swim' | null
  quiet: boolean // a fight: they dive away
  gone: boolean // another scene (below ground, the harbour under attack): nothing shows
  size: number // how many come
  floor(p: Point): number
  surface(p: Point): number
  hulls: Hull[] // hers first when she sails
  splash(p: Point, y: number, size: number, yaw: number): void // size 0: only the foam behind a fin
}
export type Dolphin = {
  x: number; y: number; z: number
  yaw: number; pitch: number; roll: number
  v: number; vy: number // along its heading, and up
  turn: number // rad/s, for the bank
  phase: number; beat: number // the tail: where in its stroke, and how much of the stroke shows
  air: boolean; shown: boolean
  bye: boolean // had its last leap
  act: 'ride' | 'load' | 'rise' | 'leave'
  t: number; wait: number; twist: number; lean: number; flight: number; rise: number; foam: number; random: () => number
}

const G = 9.81, DEEP = -3, FAST = 3.5
const AHEAD = [3, 0, 6, -3], ABEAM = [2.4, 3.2, 4.8, 5.6], SIDE = [1, -1, 1, -1] // about a swimmer
// her own camera sits behind her: close alongside a canoe (from her side; ahead, as each leap drops them back), on the
// quarters of a great ship (from her keel)
const CANOE_AHEAD = [3, 1, 5, 0], CANOE_ABEAM = [1.6, 2.2, 2.8, 3.4]
const SHIP_AHEAD = [-13, -14, -15, -16], SHIP_ABEAM = [6.5, 7, 7.5, 8]
// it leaves the water at the speed it swam (braked in the air it pops, and drops back out of the picture); straight up beside a swimmer it looks like a rod
const airSpeed = (mode: PodEnv['mode'], v: number) => mode === 'swim' ? Math.max(v, 5) : v
const wide = (h: Hull, across: number) => h.beam + (across > 0 ? h.ama ?? 0 : 0)

export function createPod(seed: number) {
  const random = rand(seed)
  const dolphins: Dolphin[] = [0, 1, 2, 3].map((i) => ({
    x: 0, y: -9, z: 0, yaw: 0, pitch: 0, roll: 0, v: 0, vy: 0, turn: 0, phase: i * 1.7, beat: .5, air: false, shown: false, bye: false,
    act: 'ride', t: 0, wait: 0, twist: 0, lean: 0, flight: 1, rise: 5, foam: 0, random: rand(seed * 31 + i * 977 + 5),
  }))
  const last = { x: 0, z: 0 }, vel = { x: 0, z: 0 }
  let swing = 0, heading = 0 // how fast she is turning
  let here = false, clock = 0, cool = 3, eager = 0, lost = 0, stay = 0, launched = -9, started = false

  const hide = () => { for (const d of dolphins) d.shown = false; here = false }
  // where a point lies in a hull's own frame: along its keel and across it
  const along = (h: Hull, x: number, z: number) => (x - h.x) * Math.sin(h.yaw) - (z - h.z) * Math.cos(h.yaw)
  const across = (h: Hull, x: number, z: number) => (x - h.x) * Math.cos(h.yaw) + (z - h.z) * Math.sin(h.yaw)
  const inHull = (env: PodEnv, x: number, z: number, margin: number) =>
    env.hulls.some((h) => Math.abs(along(h, x, z)) < h.half + margin && Math.abs(across(h, x, z)) < wide(h, across(h, x, z)) + margin)
  const clear = (env: PodEnv, x: number, z: number) => env.floor({ x, z }) < DEEP && !inHull(env, x, z, .9)

  function arrive(env: PodEnv) {
    let n = 0
    for (let i = 0; i < env.size; i++) {
      const d = dolphins[i]
      // from astern and deep, where the sea hides them; a second bearing if land lies that way
      for (const off of [2.6, -2.6, 3.14, 2, -2]) {
        const p = step(env.hero, env.yaw + off + SIDE[i] * .12, 34 + i * 2.5)
        if (!clear(env, p.x, p.z)) continue
        d.x = p.x; d.z = p.z
        d.y = Math.max(env.floor(p) + .8, env.surface(p) - 4.5)
        d.yaw = Math.atan2(env.hero.x - p.x, p.z - env.hero.z)
        d.v = Math.hypot(vel.x, vel.z) + 2; d.vy = d.turn = d.roll = d.pitch = 0
        d.act = 'ride'; d.air = d.bye = false; d.shown = true; d.wait = 2 + i * .9 + d.random() * 2.5
        n++
        break
      }
    }
    here = n > 0
    stay = 45 + random() * 30
    lost = 0
  }

  // the landing must be open water too, as far as the flight carries it, and clear of her as she runs and turns meanwhile
  function safe(env: PodEnv, d: Dolphin, yaw: number, rise: number) {
    const v = airSpeed(env.mode, d.v + 1.5), span = v * (2 * rise / G + .5) // it still gathers speed before it breaks out
    for (let s = .125; s <= 1; s += .125) {
      const lx = d.x + Math.sin(yaw) * span * s, lz = d.z - Math.cos(yaw) * span * s, t = span * s / Math.max(1, v)
      if (env.floor({ x: lx, z: lz }) >= DEEP) return false
      const hit = env.hulls.some((h, n) => {
        const mine = n === 0 // hers: her boat, or herself
        // in a turn she runs an arc (and her smoothed velocity lags a quarter second behind her bow)
        const bend = swing * (t * .5 + .25), cos = Math.cos(bend), sin = Math.sin(bend)
        const at = mine ? { ...h, x: h.x + (vel.x * cos - vel.z * sin) * t, z: h.z + (vel.x * sin + vel.z * cos) * t, yaw: h.yaw + swing * t } : h
        const pad = !mine || env.mode !== 'sail' ? 1.5 : h.half > 8 ? 2.2 : .8, c = across(at, lx, lz)
        return Math.abs(along(at, lx, lz)) < h.half + 1.5 && Math.abs(c) < wide(h, c) + pad
      })
      if (hit) return false
    }
    return true
  }

  function move(env: PodEnv, d: Dolphin, i: number, dt: number) {
    const own = env.mode === 'sail' ? env.hulls[0] : undefined, big = !!own && own.half > 8
    const hx = env.hero.x, hz = env.hero.z, hv = Math.hypot(vel.x, vel.z)
    const sea = env.surface(d), bed = env.floor(d)
    const fx = Math.sin(env.yaw), fz = -Math.cos(env.yaw)
    d.t += dt
    if (d.air) {
      // only gravity: no turning, no thrust, the tail held still
      d.vy -= G * dt
      d.x += Math.sin(d.yaw) * d.v * dt; d.z -= Math.cos(d.yaw) * d.v * dt
      d.y += d.vy * dt
      d.turn = 0
      d.beat += (.08 - d.beat) * Math.min(1, dt * 7)
      d.pitch = Math.atan2(d.vy, d.v)
      d.roll += (d.twist * Math.sin(Math.PI * clamp(d.t / d.flight)) - d.roll) * Math.min(1, dt * 6)
      if (d.y < env.surface(d) - .1 && d.vy < 0) {
        d.air = false
        d.t = 0
        d.wait = big ? .5 + d.random() * 1.5 : clamp(4 - hv * .25, 1, 3) + d.random() * 2.8 // from a great ship's stern a leap is small: leap often
        env.splash(d, env.surface(d), .9, d.yaw)
      }
      return
    }

    // where it would like to be
    let gx: number, gz: number, mx = 0, mz = 0, showy = false
    if (d.act === 'leave') {
      const away = env.yaw + SIDE[i] * (1 + i * .22)
      gx = d.x + Math.sin(away) * 12; gz = d.z - Math.cos(away) * 12
    } else {
      // under way: stations ahead and abeam. A slow or idle swimmer is circled instead: a dolphin does not hang still
      // the circle sits ahead of her, where she and the camera look, and they come up often on that side
      const travel = smooth(1, 2.6, hv), a = clock * .42 + i * (Math.PI * 2 / env.size), r = 4.5 + i * .6
      const cx = hx + fx * 6, cz = hz + fz * 6
      showy = travel < .5 && (d.x - hx) * fx + (d.z - hz) * fz > 0
      const sway = Math.sin(clock * .17 + i * 2.3), surge = Math.sin(clock * .23 + i * 1.9)
      let ahead = !own ? AHEAD[i] + surge * 2.5 : big ? SHIP_AHEAD[i] + surge : CANOE_AHEAD[i] + surge * 1.2
      let side = SIDE[i] * (!own ? ABEAM[i] + sway * .8 : big ? SHIP_ABEAM[i] + sway * .5 : wide(own, SIDE[i]) + CANOE_ABEAM[i] + sway * .3)
      // with the helm over she looks ahead and into the turn: the canoe's company goes there, or it swings out of the picture
      if (own && !big && Math.abs(swing) > .25) { side = Math.sign(swing) * (4 + i); ahead = 7 + i * 1.5 }
      if (env.floor({ x: hx + fx * ahead - fz * side, z: hz + fz * ahead + fx * side }) > DEEP) side = -side
      if (env.floor({ x: hx + fx * ahead - fz * side, z: hz + fz * ahead + fx * side }) > DEEP) ahead = side = 0
      gx = (hx + fx * ahead - fz * side) * travel + (cx + Math.sin(a) * r) * (1 - travel)
      gz = (hz + fz * ahead + fx * side) * travel + (cz + Math.cos(a) * r) * (1 - travel)
      mx = vel.x * travel + Math.cos(a) * r * .42 * (1 - travel)
      mz = vel.z * travel - Math.sin(a) * r * .42 * (1 - travel)
    }
    const k = d.act === 'leave' ? .6 : .75
    let wx = mx + (gx - d.x) * k, wz = mz + (gz - d.z) * k
    // a berth for each hull: the nearer its side, the harder they edge out
    for (const h of env.hulls) {
      const a = along(h, d.x, d.z), c = across(h, d.x, d.z), near = wide(h, c) + (h === env.hulls[0] ? 1.5 : 3) - Math.abs(c)
      if (near <= 0 || Math.abs(a) > h.half + 4) continue
      const out = (c < 0 ? -1 : 1) * near * 2.5
      wx += Math.cos(h.yaw) * out; wz += Math.sin(h.yaw) * out
    }
    const top = Math.max(12.5, hv * 1.25 + 3)
    let want = clamp(Math.hypot(wx, wz), 2.6, d.act === 'leave' ? 8 : top)
    let heading = Math.atan2(wx, -wz)
    // the leap goes at an angle to her course: seen from astern, a dolphin running straight is only a tail
    if (own && (d.act === 'load' || d.act === 'rise')) heading = env.yaw + d.lean
    if (d.bye && (d.act === 'load' || d.act === 'rise')) heading = env.yaw + SIDE[i] * .9 // the last one goes away from her
    const off = delta(d.yaw, heading)
    want = Math.max(2.6, want * Math.max(.45, Math.cos(off))) // slows to come round

    // look ahead: land, shoals and hulls turn it before it gets there
    const reach = Math.max(3.5, d.v * .9)
    const open = (yaw: number) => {
      const sx = Math.sin(yaw), sz = -Math.cos(yaw)
      // the hulls move on while it gets there
      return [1, .5].every((s) => {
        const x = d.x + sx * reach * s, z = d.z + sz * reach * s, t = reach * s / Math.max(3, d.v)
        return env.floor({ x, z }) < DEEP && !inHull(env, x - vel.x * t, z - vel.z * t, .9)
      })
    }
    let dodge = false
    if (!open(d.yaw + clamp(off, -.5, .5))) {
      const first = off >= 0 ? 1 : -1
      for (const turn of [.5, .9, 1.4, 2, 2.7]) {
        if (open(d.yaw + turn * first)) { heading = d.yaw + turn * first; dodge = true; break }
        if (open(d.yaw - turn * first)) { heading = d.yaw - turn * first; dodge = true; break }
      }
      if (!dodge) heading = d.yaw + 2.7 * first
      want = Math.min(want, Math.max(2.6, d.v - 3))
    }

    const rate = dodge ? 4.2 : 2.4
    d.turn = clamp(delta(d.yaw, heading) * 3, -rate, rate)
    d.yaw += d.turn * dt
    // thrust is stronger than drag: it gains speed faster than it loses it
    const push = d.act === 'load' || d.act === 'rise' ? Math.max(airSpeed(env.mode, want), d.bye ? 7 : 0) + 1.5 : want
    const accel = clamp((push - d.v) * 1.8, -5, 8)
    d.v = Math.max(0, d.v + accel * dt)
    const nx = d.x + Math.sin(d.yaw) * d.v * dt, nz = d.z - Math.cos(d.yaw) * d.v * dt
    const next = env.floor({ x: nx, z: nz })
    if (next < DEEP + .5 || next < bed) { d.x = nx; d.z = nz } else d.v = Math.min(d.v, 2.6) // never up onto the shoals

    // a hull that has come over it (a hard turn) shoulders it aside and under
    let under = 0
    for (const h of env.hulls) {
      const a = along(h, d.x, d.z), c = across(h, d.x, d.z)
      if (Math.abs(a) >= h.half + .7 || Math.abs(c) >= wide(h, c) + .7 || d.y < sea - h.draft - .8) continue
      const out = (c < 0 ? -1 : 1) * (hv + 4) * dt
      const px = d.x + Math.cos(h.yaw) * out, pz = d.z + Math.sin(h.yaw) * out
      if (env.floor({ x: px, z: pz }) < DEEP + .5) { d.x = px; d.z = pz }
      under = Math.max(under, h.draft + 1.3)
    }

    // depth: a spring toward where it wants to swim, against the drag of the water
    // they roll up to breathe: back and fin break the surface (the only way they are seen on this sea)
    let depth = showy ? .4 + .45 * Math.sin(clock * 2.1 + i * 2.1) : .62 + .5 * Math.sin(clock * 1.6 + i * 2.1)
    if (d.act === 'load') depth = 2
    if (d.act === 'leave') depth = 1.5 + d.t * 1.6
    depth = Math.max(depth, under)
    const low = bed + .7
    if (d.act === 'rise') d.vy = Math.min(d.rise, d.vy + 17 * dt)
    else d.vy += clamp((Math.max(low, sea - depth) - d.y) * 7 - d.vy * 4.2, -14, 14) * dt
    d.y += d.vy * dt
    if (d.y < low) { d.y = low; d.vy = Math.max(0, d.vy) }

    // breaking out it already points along its path: no snap when it leaves the water
    d.pitch += (Math.atan2(d.vy, Math.max(1.5, d.v)) - d.pitch) * Math.min(1, dt * (d.act === 'rise' ? 60 : 12))
    d.roll += (clamp(-d.turn * d.v / G * .5, -.6, .6) - d.roll) * Math.min(1, dt * 4)
    const effort = d.act === 'load' || d.act === 'rise' ? 1 : clamp(.42 + accel * .09 + Math.abs(d.vy) * .08, .3, .85)
    d.beat += (effort - d.beat) * Math.min(1, dt * 5)
    d.phase += dt * Math.PI * 2 * (.55 + d.v * .17 + (d.act === 'load' || d.act === 'rise' ? .7 : 0))

    // back and fin cut the surface and leave a short white streak
    d.foam -= dt
    if (d.foam <= 0 && d.y > sea - .3 && d.act !== 'leave') {
      d.foam = .12
      env.splash(d, sea, 0, d.yaw)
    }

    if (d.act === 'ride') {
      d.wait -= dt
      // under way they leap with her, not across her course
      if (d.wait <= 0 && d.y < sea - .5 && d.v > 2.4 && clock - launched > .55 && !dodge && !(big && along(own!, d.x, d.z) < SHIP_AHEAD[i] - 4) /* a long leap loses ground: make it up first */ && (env.mode !== 'sail' || Math.abs(delta(d.yaw, env.yaw)) < .5 + Math.abs(swing) * .6)) { // in a turn it lags her bow
        // about 3 m beside a great ship, to be seen from her stern
        const rise = big ? 7 + d.random() * .6 : clamp(4 + d.v * .08 + d.random() * 1.5, 4.2, 6.2)
        let lean = 0
        if (own && big) {
          // across her line of sight, or she sees it end-on: out from near her side, back in toward her wake from further off
          const c = across(own, d.x, d.z)
          lean = (c < 0 ? -1 : 1) * (Math.abs(c) > SHIP_ABEAM[i] ? -1 : 1) * clamp(9 / d.v, .5, .7) * (.8 + d.random() * .4)
        } else if (own) {
          // beside a canoe a leap drifts 1.5 m at most, in as often as out: she stays in its company and it in the picture
          lean = (d.random() < .5 ? -1 : 1) * Math.asin(Math.min(.5, 1.5 / (airSpeed(env.mode, d.v) * 2 * rise / G))) * (.4 + d.random() * .6)
        }
        if (safe(env, d, own ? env.yaw + lean : d.yaw, rise)) {
          d.lean = lean
          launched = clock
          d.act = 'load'; d.t = 0; d.rise = rise; d.flight = 2 * rise / G
          const roll = d.random()
          // end-on from a great ship a rolling one is a star or a post: most fly upright there
          d.twist = roll < (big ? .7 : .55) ? 0 : (roll < (big ? .85 : .78) ? -1 : 1) * (.5 + d.random() * .8)
        } else d.wait = .7
      }
    } else if (d.act === 'load' && d.t > .45) {
      // asked again on the heading it really has now, while calling it off still looks like nothing
      if (safe(env, d, d.yaw, d.rise) && (!own || safe(env, d, env.yaw + d.lean, d.rise))) d.act = 'rise'
      else { d.act = 'ride'; d.wait = .7 }
    }
    else if (d.act === 'rise' && d.y >= sea - .1) {
      d.act = d.bye ? 'leave' : 'ride'; d.air = true; d.t = 0; d.vy = d.rise; d.v = airSpeed(env.mode, d.v)
      env.splash(d, sea, .6, d.yaw)
    }
  }

  function update(env: PodEnv, dt: number) {
    if (dt <= 0) return
    const hx = env.hero.x, hz = env.hero.z
    // a journey, a new game, a boat claimed far off: the sea she was in is gone, and so is the pod
    // stepping off or onto a boat moves her up to 14 m in one frame: that is no journey, and no speed either
    const moved = Math.hypot(hx - last.x, hz - last.z), jumped = !started || moved > 16 + dt * 40
    if (jumped) { vel.x = vel.z = 0; hide(); cool = Math.max(cool, 3) }
    else if (moved <= 4 + dt * 40) {
      const k = Math.min(1, dt * 4)
      vel.x += ((hx - last.x) / dt - vel.x) * k
      vel.z += ((hz - last.z) / dt - vel.z) * k
    }
    last.x = hx; last.z = hz
    swing = jumped ? 0 : swing + (delta(heading, env.yaw) / dt - swing) * Math.min(1, dt * 4)
    heading = env.yaw
    started = true
    if (env.gone) { if (here) cool = 8; hide(); eager = 0; return }

    const hv = Math.hypot(vel.x, vel.z)
    const forward = vel.x * Math.sin(env.yaw) - vel.z * Math.cos(env.yaw)
    const want = !env.quiet && !!env.mode && (env.mode === 'swim' || forward > FAST) && env.floor(env.hero) < (env.mode === 'swim' ? -4.5 : DEEP)
    if (!here) {
      // away: nothing but this, so they cost nothing
      cool -= dt
      eager = want ? eager + dt : 0
      if (cool <= 0 && eager > 2) arrive(env)
      return
    }
    for (let left = Math.min(dt, .2); left > 1e-6;) {
      const h = Math.min(left, 1 / 60)
      left -= h
      clock += h
      stay -= h
      // interest holds while she still moves over deep water
      lost = want || (env.mode === 'sail' && hv > 2 && env.floor(env.hero) < DEEP) ? 0 : lost + h
      let shown = 0
      for (let i = 0; i < dolphins.length; i++) {
        const d = dolphins[i]
        if (!d.shown) continue
        // they peel away one by one, never in the middle of a leap
        const leaving = env.quiet || lost > 2.5 + i * .5 || stay < -i * .9
        const parting = d.bye && !env.quiet && (d.act === 'load' || d.act === 'rise')
        if (leaving && d.act !== 'leave' && !d.air && !parting) {
          // goodbye is a last leap away from her, to be seen; from a fight or over bad water it just dives
          if (env.quiet || d.bye || !safe(env, d, env.yaw + SIDE[i] * .9, 4.5)) { d.act = 'leave'; d.t = 0 }
          else if (clock - launched > .55) { // in turn, like any leap
            launched = clock
            d.bye = true; d.act = 'load'; d.t = 0; d.rise = 4.5; d.flight = 9 / G; d.twist = SIDE[i]
          }
        }
        move(env, d, i, h)
        const far = Math.hypot(d.x - hx, d.z - hz), depth = env.surface(d) - d.y
        // gone once the water has them: deep and well off, far off, or long gone
        if (d.act === 'leave' && ((far > 30 && depth > 2) || far > 60 || (d.t > 9 && depth > 3.5))) d.shown = false
        else if (far > 90) d.shown = false
        else shown++
      }
      if (!shown) {
        here = false
        eager = 0
        cool = stay <= 0 ? 20 + random() * 25 : 7
        return
      }
    }
  }

  return { dolphins, update }
}

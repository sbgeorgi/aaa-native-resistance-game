import type { Act, Gesture, Species } from './quadruped'
import type { Simulation } from './simulation'
import { deepest, type Girth } from './solids'
import { angle, delta, dist, ground, rand, step, tau, type Point } from './world'

// What the wild animals decide: graze, look about, take fright together, bolt round walls and water, drift home. Pure and repeatable.
export const KIN: Record<Species, { hip: number; walk: number; top: number; accel: number; see: number; hear: number; turn: number; body: number; tall: number; leash: number }> = {
  coati: { hip: 0.3, walk: 0.75, top: 4.4, accel: 7, see: 13, hear: 9, turn: 7, body: 0.24, tall: 0.45, leash: 30 },
  tapir: { hip: 0.68, walk: 0.8, top: 5.6, accel: 9, see: 14, hear: 11, turn: 4.2, body: 0.5, tall: 1, leash: 30 },
  // it dashes, but never far from the place the field guide sends you to
  iguana: { hip: 0.1, walk: 0.35, top: 3.2, accel: 14, see: 7, hear: 4.5, turn: 9, body: 0.2, tall: 0.2, leash: 3.2 },
}
export type State = 'stand' | 'graze' | 'walk' | 'rest' | 'alert' | 'hop' | 'flee' | 'skid' | 'sniff' | 'look' | 'shake' | 'scratch' | 'rear' | 'bob'
const ACTS: State[] = ['sniff', 'look', 'shake', 'scratch', 'rear', 'bob']

export type Animal = ReturnType<typeof makeAnimal>
export function makeAnimal(species: Species, at: Point, seed: number, troop = 0) {
  const rng = rand(Math.floor(seed * 7919) + 17)
  return {
    species, troop, seed, rng, y: ground(at), p: { x: at.x, z: at.z }, home: { x: at.x, z: at.z }, goal: { x: at.x, z: at.z },
    yaw: rng() * tau, speed: 0, fear: 0, state: 'stand' as State, t0: 0, until: rng() * 3, side: rng() < 0.5 ? -1 : 1,
    g: { speed: 0, turn: 0, graze: false, alert: false, lie: false, flee: false, skid: false, act: '' as Act, k: 0, look: 0, hop: -1 } as Gesture,
  }
}

// Dry, not a cliff, and nothing solid in the way, from p out to d along yaw; `up` is what the feet stand above the ground
function clear(p: Point, yaw: number, d: number, body: Girth, up: number, s: Simulation) {
  const h0 = ground(p)
  // from the body's own length on: the far samples alone step over what it is touching
  for (let k = 0; k <= 3; k++) {
    const r = Math.max(body.r, (d * k) / 3), q = step(p, yaw, r), h = ground(q)
    if (h < 0.12 || Math.abs(h - h0) > r * 0.9 + 0.08) return false
    if (deepest(s.near(q), q.x, q.z, h + up, body) > 0) return false
  }
  return true
}
const GIRTH: Girth = { r: 0, tall: 0 }, FROM = { x: 0, z: 0 }

const go = (a: Animal, state: State, t: number, span: number) => { a.state = state; a.t0 = t; a.until = t + span }

// The calm life of each kind: what comes next when the last thing is done
function idle(a: Animal, herd: Animal[], t: number) {
  const r = a.rng(), span = (lo: number, hi: number) => lo + a.rng() * (hi - lo)
  if (a.species === 'iguana') {
    if (r < 0.45) return go(a, 'rest', t, span(6, 14)) // bask
    if (r < 0.7) return go(a, 'bob', t, span(1.8, 2.8))
    if (r < 0.82) return go(a, 'look', t, span(1.5, 3))
    a.goal = step(a.home, a.rng() * tau, a.rng() * 2.4)
    return go(a, 'walk', t, 6)
  }
  if (r < 0.38) return go(a, 'graze', t, span(4, 11))
  if (r < 0.48) return go(a, 'stand', t, span(2, 5))
  if (r < 0.55) return go(a, 'look', t, span(1.6, 3))
  if (r < 0.61) return go(a, 'sniff', t, span(1.5, 3))
  if (r < 0.66) return go(a, 'shake', t, span(1, 1.4))
  if (r < 0.71) return go(a, 'scratch', t, span(1.8, 2.8))
  if (r < 0.77 && a.species === 'coati') return go(a, 'rear', t, span(2.5, 4.5))
  if (r < 0.8) return go(a, 'rest', t, span(6, 12))
  // a walk to somewhere between home and a mate
  const mates = herd.filter((o) => o !== a && o.species === a.species && o.troop === a.troop), pull = mates.length ? mates[Math.floor(a.rng() * mates.length)].p : a.home
  a.goal = step({ x: a.home.x + (pull.x - a.home.x) * 0.6, z: a.home.z + (pull.z - a.home.z) * 0.6 }, a.rng() * tau, 2 + a.rng() * 7)
  go(a, 'walk', t, 8)
}

export function thinkAnimal(a: Animal, s: Simulation, herd: Animal[], t: number, dt: number): Gesture {
  const g = a.g
  if (dt <= 0) return g
  const k = KIN[a.species], j = s.j, d = dist(a.p, j), toHero = angle(a.p, j), away = angle(j, a.p)
  const hidden = s.sailing || s.diving // a hull or deep water is not a hunter
  const loud = s.crouch ? 0.28 : s.speed > 6 ? 1.7 : s.speed > 0.6 ? 0.85 : 0.35
  const heard = !hidden && d < k.hear * loud, saw = !hidden && d < k.see * (s.crouch ? 0.45 : 1) && Math.abs(delta(a.yaw, toHero)) < 1.95
  const struck = s.combat.strike > 0.8 && d < 11
  const rush = s.speed > 6 && !s.crouch ? 2.4 : 1 // something coming at a sprint: no time to stand and wonder
  const close = !s.crouch && d < k.see * 0.5 ? 2.6 : 1 // this near there is nothing to think about: up and away in a third of a second
  a.fear = Math.max(0, Math.min(1.6, a.fear + dt * (heard || saw ? (1.5 - d / (k.see * 1.15)) * rush * close : -0.42) + (struck ? 1.2 : 0)))
  if (!hidden && !s.crouch && d < 1.6 + k.hip * 2) a.fear = Math.max(a.fear, 1.25)

  const running = a.state === 'flee' || a.state === 'skid' || a.state === 'hop'
  if (a.fear > 1 && !running) {
    // alarm runs through the troop
    for (const o of herd) if (o !== a && o.species === a.species && o.troop === a.troop && dist(o.p, a.p) < 15) o.fear = Math.max(o.fear, 1.1 + a.rng() * 0.3)
    if (a.species !== 'iguana' && d < k.see * 0.8 && (a.state !== 'alert' || struck)) go(a, 'hop', t, 0.34) // startled off its feet
    else go(a, 'flee', t, 1.6)
  } else if (running) {
    if (a.state === 'hop' && t >= a.until) go(a, 'flee', t, 1.6)
    else if (a.state === 'skid' && (t >= a.until || a.speed < 0.6)) go(a, 'flee', t, 1.2)
    else if (a.state === 'flee' && t >= a.until && a.fear < 0.3) { a.goal = { x: a.home.x, z: a.home.z }; go(a, 'walk', t, 12) }
  } else if (a.fear > 0.34) {
    if (a.state !== 'alert') go(a, 'alert', t, 0.7)
    else a.until = t + 0.7
  } else if (t >= a.until) {
    if (dist(a.p, a.home) > (a.species === 'iguana' ? 2.6 : 9)) { a.goal = { x: a.home.x, z: a.home.z }; go(a, 'walk', t, 14) }
    else idle(a, herd, t)
  }

  // ---- decision to heading and pace
  let want = a.yaw, pace = 0
  if (a.state === 'walk') {
    if (dist(a.p, a.goal) < 0.45) go(a, 'stand', t, 0.8 + a.rng() * 2)
    else { want = angle(a.p, a.goal); pace = k.walk }
  } else if (a.state === 'graze' && (t + a.seed * 7) % 3.3 < 0.7) pace = k.walk * 0.5 // a step on to the next mouthful
  else if (a.state === 'alert') {
    if (Math.abs(delta(a.yaw, toHero)) > 1.1) want = toHero // turns its body only when the neck will not reach
  } else if (a.state === 'flee' || a.state === 'skid') {
    want = away + Math.sin(t * 2.3 + a.seed) * (a.species === 'tapir' ? 0.4 : 0.95)
    pace = d < k.see * 0.6 || t - a.t0 < 1.1 ? k.top : k.top * 0.55 // a real burst first, then it eases if you are far
    // at the end of the leash it runs round home, not on
    if (dist(a.p, a.home) > k.leash) {
      const home = angle(a.p, a.home), off = delta(home, want)
      if (Math.abs(off) > Math.PI / 2) want = home + (off < 0 ? -1 : 1) * Math.PI / 2
    }
    // the lizard runs a short way and freezes, unless you are on top of it
    if (a.species === 'iguana' && (t - a.t0 > 0.7 || dist(a.p, a.home) > k.leash) && d > 1.8) pace = 0
  }
  // a gallop cannot turn on the spot: it sits back, slides, and comes round
  if (a.state === 'flee' && a.species !== 'iguana' && a.speed > 2.6 && Math.abs(delta(a.yaw, want)) > 2.2) go(a, 'skid', t, 0.45)
  const skid = a.state === 'skid'
  if (skid) pace = 0

  // ---- whiskers: look ahead and go round
  GIRTH.r = k.body; GIRTH.tall = k.tall
  FROM.x = a.p.x; FROM.z = a.p.z
  if (pace > 0) {
    const up = Math.max(0, a.y - ground(a.p))
    // whoever already stands in something is led out below, whichever way it goes
    const caught = deepest(s.near(a.p), a.p.x, a.p.z, a.y, GIRTH) > 0.01
    const probe = 1.2 + 0.55 * a.speed
    let found = false
    for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.7]) {
      const yaw = want + off * a.side
      if (!caught && !clear(a.p, yaw, probe, GIRTH, up, s)) continue
      want = yaw; found = true
      if (Math.abs(off) > 0.5) a.side = Math.sign(off * a.side) // keeps to the side it chose
      break
    }
    if (!found) pace = 0
  }

  const off = delta(a.yaw, want), cap = Math.min(k.turn, 7.8 / Math.max(0.6, a.speed)) * dt
  const turned = pace > 0 || skid || a.state === 'alert' ? Math.max(-cap, Math.min(cap, off * Math.min(1, dt * 12))) : 0
  a.yaw += turned
  if (a.state === 'walk') pace *= Math.max(0.15, 1 - Math.abs(off) / 2.2)
  const rate = (skid ? 2.6 : pace < a.speed ? 1.6 : 1) * k.accel * dt
  a.speed += Math.max(-rate, Math.min(rate, pace - a.speed))

  if (a.speed > 0.01) {
    const next = step(a.p, a.yaw, a.speed * dt), h = ground(next), h0 = ground(a.p)
    if (h < 0.08 || Math.abs(h - h0) > a.speed * dt * 1.3 + 0.03) a.speed = 0
    else { a.p.x = next.x; a.p.z = next.z }
  }
  // the lizard's place is where the field guide sends you: it never gets out of reach of it
  const out = a.species === 'iguana' ? dist(a.p, a.home) : 0
  if (out > k.leash) { a.p.x = a.home.x + ((a.p.x - a.home.x) * k.leash) / out; a.p.z = a.home.z + ((a.p.z - a.home.z) * k.leash) / out }
  // bodies do not share a spot
  for (const o of herd) {
    if (o === a) continue
    const r = k.body + KIN[o.species].body, gap = dist(a.p, o.p)
    if (gap >= r || gap < 1e-4) continue
    const next = { x: a.p.x + ((a.p.x - o.p.x) / gap) * (r - gap) * 0.5, z: a.p.z + ((a.p.z - o.p.z) / gap) * (r - gap) * 0.5 }
    if (ground(next) > 0.08) { a.p.x = next.x; a.p.z = next.z }
  }
  // the whole way of this tick against the solids, then onto whatever carries it there
  if (!s.below) s.confine(a.p, FROM, a.y, GIRTH)
  // held by what it ran into: the legs go no faster than the body, and it tries the other way round
  const made = dist(FROM, a.p) / dt
  if (made < a.speed * 0.3) {
    if (a.speed > 1) a.side = -a.side
    a.speed = made
  }
  a.y = s.footing(a.p, a.y)

  const span = Math.max(0.01, a.until - a.t0), kk = Math.max(0, Math.min(1, (t - a.t0) / span))
  g.speed = a.speed
  g.turn = turned / dt
  g.graze = a.state === 'graze'
  g.alert = a.state === 'alert' || a.state === 'hop' || (a.species === 'iguana' && running && a.speed < 0.2)
  g.lie = a.state === 'rest'
  g.flee = (a.state === 'flee' || skid) && a.speed > k.walk
  g.skid = skid
  g.act = ACTS.includes(a.state) ? (a.state as Act) : ''
  g.k = kk
  g.look = a.state === 'alert' || a.state === 'rear' ? Math.max(-1.3, Math.min(1.3, delta(a.yaw, toHero))) : 0
  g.hop = a.state === 'hop' ? kk : -1
  return g
}

// A shared world updates once for every slot: each island keeps its own state and clock, and one slot at a time drives it.
// A clock that runs backwards (a new game) starts the island again.
// `seen` holds every slot now on the island, so that the animals are shy of all of them.
export function perIsland<V, S extends { time: number } = Simulation>(make: (site: number) => V) {
  const map = new Map<number, { v: V; by: S; last: number; missed: number; dt: number; seen: Map<S, number> }>()
  return (site: number, s: S) => {
    let e = map.get(site)
    if (e && e.by !== s && ++e.missed > 32) e.by = s // the driver has left
    if (!e || (e.by === s && s.time < e.last)) map.set(site, (e = { v: make(site), by: s, last: s.time, missed: 0, dt: 0, seen: new Map() }))
    e.dt = e.by === s ? Math.max(0, Math.min(0.05, s.time - e.last)) : 0
    const { seen } = e
    if (e.by === s) {
      e.last = s.time; e.missed = 0
      seen.forEach((age, o) => { if (age > 8) seen.delete(o); else seen.set(o, age + 1) })
    }
    seen.set(s, 0)
    return e
  }
}

// Shore crabs scuttle sideways in bursts, then sit. Come close and one squares up with its claws raised; closer still and it runs.
export type Crab = { p: Point; home: Point; yaw: number; dir: number; speed: number; threat: number; until: number; moving: boolean; rng: () => number; y: number }
const CRAB: Girth = { r: 0.3, tall: 0.15 }
export function makeCrab(at: Point, seed: number): Crab {
  const rng = rand(Math.floor(seed * 6151) + 5)
  return { p: { x: at.x, z: at.z }, home: { x: at.x, z: at.z }, yaw: rng() * tau, dir: rng() < 0.5 ? -1 : 1, speed: 0, threat: 0, until: rng() * 2, moving: false, rng, y: ground(at) }
}
export function thinkCrab(c: Crab, s: Simulation, t: number, dt: number, scared = false) {
  if (dt <= 0) return
  const d = dist(c.p, s.j), flee = !s.sailing && (d < 3 || scared), threat = !flee && !s.sailing && !s.diving && d < 4.5
  if (t >= c.until) {
    c.moving = !c.moving
    c.until = t + (c.moving ? 0.6 + c.rng() * 1.2 : 0.5 + c.rng() * 2)
    if (c.moving) {
      c.dir = c.rng() < 0.5 ? -1 : 1
      c.yaw += (c.rng() - 0.5) * 2.4
      if (dist(c.p, c.home) > 3) c.yaw = angle(c.p, c.home) - (c.dir * Math.PI) / 2 // the next burst runs back
    }
  }
  // it faces the hero to threaten, and goes sideways: the way it moves is a quarter turn from the way it looks
  if (threat) c.yaw += delta(c.yaw, angle(c.p, s.j)) * Math.min(1, dt * 9)
  c.threat += ((threat ? 1 : 0) - c.threat) * Math.min(1, dt * 8)
  // away from a foot it goes in bursts with a short stop between, and does not stop with the hero on top of it
  c.speed = flee ? (d < 2 || t % 0.8 < 0.62 ? 1.9 : 0) : threat || !c.moving ? 0 : 0.55
  c.y = s.footing(c.p, c.y)
  if (!c.speed) return
  const from = angle(s.j, c.p)
  // one that already stands in something may go any way: confine leads it out
  const caught = deepest(s.near(c.p), c.p.x, c.p.z, c.y, CRAB) > 0
  // fleeing with water or a wall in the way, it slides off to one side of it
  for (const off of flee ? AWAY : AHEAD) {
    const heading = flee ? from + off * c.dir : c.yaw + (c.dir * Math.PI) / 2, next = step(c.p, heading, c.speed * dt), h = ground(next)
    if (h < -0.22 || dist(next, c.home) > 20 || (!caught && deepest(s.near(next), next.x, next.z, Math.max(h, c.y), CRAB) > 0)) continue
    if (flee) {
      const left = delta(c.yaw, heading - Math.PI / 2), right = delta(c.yaw, heading + Math.PI / 2)
      c.yaw += (Math.abs(left) < Math.abs(right) ? left : right) * Math.min(1, dt * 12)
    }
    if (!s.below) s.confine(next, c.p, c.y, CRAB)
    c.p = next
    c.y = s.footing(next, c.y)
    return
  }
  c.dir = -c.dir; c.speed = 0
}
const AWAY = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1], AHEAD = [0]

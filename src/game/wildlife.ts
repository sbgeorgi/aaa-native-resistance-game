import type { Act, Gesture, Species } from './quadruped'
import type { Simulation } from './simulation'
import { deckAt, deepest, slide, type Girth, type Part } from './solids'
import { LIMIT, angle, delta, dist, ground, rand, step, tau, type Point } from './world'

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
    species, troop, seed, rng, placed: false, loose: 0, stuck: 0, tries: 0, veer: 0, veerT: 0, y: ground(at), p: { x: at.x, z: at.z }, home: { x: at.x, z: at.z }, goal: { x: at.x, z: at.z },
    yaw: rng() * tau, speed: 0, fear: 0, state: 'stand' as State, t0: 0, until: rng() * 3, side: rng() < 0.5 ? -1 : 1,
    g: { speed: 0, turn: 0, graze: false, alert: false, lie: false, flee: false, skid: false, act: '' as Act, k: 0, look: 0, hop: -1 } as Gesture,
  }
}

// The shapes within HEM.r of one place: a step looks at its surroundings a dozen times, and most of what is near is out of reach of all of them
const CLOSE: Part[] = [], HEM = { x: 0, z: 0, r: 0 }
const HEM_MOST = 4 // further out sim.near() of the middle does not list everything
/** Can o touch a circle of radius r round p? Quick, and rather yes than no */
export const reaches = (o: Part, p: Point, r: number) => Math.abs(o.x - p.x) < o.w + o.d + o.round + r && Math.abs(o.z - p.z) < o.w + o.d + o.round + r
function gather(s: Simulation, p: Point, r: number) {
  HEM.x = p.x; HEM.z = p.z; HEM.r = Math.min(HEM_MOST, r)
  CLOSE.length = 0
  for (const o of s.near(p)) if (reaches(o, p, HEM.r)) CLOSE.push(o)
}
/** All shapes that can touch a body of radius r at q (after gather) */
const by = (s: Simulation, q: Point, r: number) => (dist(q, HEM) + r < HEM.r ? CLOSE : s.near(q))
const inside = (s: Simulation, q: Point, y: number, body: Girth) => deepest(by(s, q, body.r), q.x, q.z, y, body)
const deck = (s: Simulation, q: Point, y: number) => deckAt(by(s, q, 0), q.x, q.z, y)
function touched(s: Simulation, q: Point, r: number) {
  for (const o of by(s, q, r)) if (reaches(o, q, r)) return true
  return false
}
/** sim.confine; with nothing in reach of the whole way only its slices are left to do */
function lead(s: Simulation, from: Point, to: Point, y: number, body: Girth) {
  if (!CLOSE.length && 2.1 * dist(from, to) + 0.4 + dist(from, HEM) + body.r < HEM.r && Math.abs(to.x) < LIMIT && Math.abs(to.z) < LIMIT) slide(CLOSE, from, to, y, body)
  else s.confine(to, from, y, body)
}

// Dry, not a cliff, and nothing solid in the way, from p out to d along yaw, with the feet at y now (after gather at p)
function clear(p: Point, yaw: number, d: number, body: Girth, y: number, s: Simulation) {
  const h0 = ground(p), low = Math.min(0.12, h0) // low: from the water's edge it still gets up the beach
  // not head-on into what it is touching, nor onto a low stone under an overhang
  for (let k = 0; k < 2; k++) {
    const q = step(p, yaw, k ? 0.15 : 0.02)
    if (touched(s, q, body.r) && inside(s, q, Math.max(y, s.footing(q, y)), body) > 0.05) return false
  }
  // from the body's own length on: the far samples alone step over what it is touching
  for (let k = 0; k <= 3; k++) {
    const r = Math.max(body.r, (d * k) / 3), q = step(p, yaw, r), h = ground(q)
    if (h < low || Math.abs(h - h0) > r * 0.9 + 0.08) return false
    if (touched(s, q, body.r) && inside(s, q, s.footing(q, y + h - h0), body) > 0) return false
  }
  return true
}
const GIRTH: Girth = { r: 0, tall: 0 }, FROM = { x: 0, z: 0 }, GOAL = { x: 0, z: 0 }, ASIDE = { x: 0, z: 0 }
const TOUCH = 0.03 // no deeper than this in a side a body stands beside it
const into = (s: Simulation, p: Point, y: number, body: Girth) => deepest(s.near(p), p.x, p.z, y, body)

/** One step of a body that walks, whatever its size: from `p` towards `to`, stopped and led along at the height of its feet `y` as a foe is. Neither the way up nor
 *  the way down may bring it into a stone: ground that climbs under an overhang leads it along that, and what stands on a narrow top slides off before it comes down.
 *  Moves p (`to` is used up) and gives the new height of its feet. dt 0: a push in between, the feet do not come down */
export function tread(s: Simulation, p: Point, to: Point, y: number, body: Girth, dt: number) {
  gather(s, p, 2.1 * dist(p, to) + 0.8 + body.r)
  return stride(s, p, to, y, body, dt)
}
/** tread() after gather() round p */
function stride(s: Simulation, p: Point, to: Point, y: number, body: Girth, dt: number) {
  const bed = s.floor(p, y), under = dt > 0 ? Math.max(bed, deck(s, p, y)) : y
  // no room lower down: it slides off what it stands on
  if (under < y && !sinks(s, p, y, Math.max(under, y - 8 * dt), body)) {
    ASIDE.x = p.x; ASIDE.z = p.z
    lead(s, p, ASIDE, Math.max(under, y - 8 * dt), body)
    const by = Math.min(1, (3 * dt) / Math.max(dist(p, ASIDE), 1e-6))
    to.x += (ASIDE.x - p.x) * by
    to.z += (ASIDE.z - p.z) * by
  }
  const most = dist(p, to) + 3 * dt
  lead(s, p, to, y, body)
  let low = s.floor(to, y), foot = Math.max(low, deck(s, to, y)), left = foot > y ? inside(s, to, foot, body) : 0
  for (let n = 0; n < 3 && left > TOUCH; n++) {
    lead(s, p, to, foot, body)
    low = s.floor(to, y)
    foot = Math.max(low, deck(s, to, y))
    left = inside(s, to, Math.max(foot, y), body)
  }
  const far = dist(p, to)
  if (left > TOUCH || far > most) {
    const held = inside(s, p, y, body)
    if (held <= TOUCH && left <= TOUCH) { // led aside, never flung
      to.x = p.x + ((to.x - p.x) * most) / far
      to.z = p.z + ((to.z - p.z) * most) / far
      left = inside(s, to, Math.max(s.floor(to, y), deck(s, to, y), y), body)
    }
    // no room there: it stays, but whoever is caught already only has to get freer
    if (left > Math.max(TOUCH, held)) { to.x = p.x; to.z = p.z }
    low = s.floor(to, y)
    foot = Math.max(low, deck(s, to, y))
  }
  p.x = to.x
  p.z = to.z
  if (foot >= y || dt <= 0) return Math.max(foot, y)
  // over an edge it falls at 8 m/s like a foe, and as much faster as the ground falls away under it: nothing runs through the air down a mountainside
  const down = Math.max(foot, y - 8 * dt - Math.max(0, bed - low))
  return sinks(s, p, y, down, body) ? down : y
}
/** Can feet at y come down to `low` here? */
function sinks(s: Simulation, p: Point, y: number, low: number, body: Girth) {
  const deep = inside(s, p, low, body)
  return deep <= TOUCH || deep <= inside(s, p, y, body)
}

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
  const k = KIN[a.species], j = s.j
  GIRTH.r = k.body; GIRTH.tall = k.tall
  if (!a.placed) { // it was put near its herd, not on the ground there and perhaps in a stone
    a.placed = true
    if (!s.below) s.confine(a.p, undefined, ground(a.p), GIRTH)
    a.y = s.footing(a.p, ground(a.p))
    // wedged between stones: the nearest place with room, or it would run on the spot there for good
    const at = { x: a.p.x, z: a.p.z }
    for (let n = 1; n < 60 && !s.below && into(s, a.p, a.y, GIRTH) > TOUCH; n++) {
      const q = step(at, n * 2.4, 0.45 * Math.sqrt(n)), h = ground(q)
      if (h < 0.12) continue
      a.p.x = q.x
      a.p.z = q.z
      a.y = s.footing(q, h)
    }
  }
  const d = dist(a.p, j), toHero = angle(a.p, j), away = angle(j, a.p)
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
  FROM.x = a.p.x; FROM.z = a.p.z
  const hurry = a.state === 'flee' && pace > 0
  let felt = false
  if (hurry && t < a.veerT) want = a.veer
  else if (pace > 0) {
    // whoever already stands in something is led out below, whichever way it goes
    gather(s, a.p, HEM_MOST)
    felt = true
    const caught = inside(s, a.p, a.y, GIRTH) > 0.01
    const probe = 1.2 + 0.55 * a.speed
    let found = false
    // nothing open that far ahead: in a nook between stones a short way out has to do
    for (const far of [probe, 2.5 * k.body]) for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.7]) {
      if (found) break
      const yaw = want + off * a.side
      if (!caught && !clear(a.p, yaw, far, GIRTH, a.y, s)) continue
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
    if (h < Math.min(0.08, h0) || Math.abs(h - h0) > a.speed * dt * 1.3 + 0.03) a.speed = 0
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
  if (s.below) a.y = s.footing(a.p, a.y)
  else if (a.p.x !== FROM.x || a.p.z !== FROM.z || t >= a.loose) {
    const y = a.y
    GOAL.x = a.p.x; GOAL.z = a.p.z
    a.p.x = FROM.x; a.p.z = FROM.z
    a.y = felt ? stride(s, a.p, GOAL, y, GIRTH, dt) : tread(s, a.p, GOAL, y, GIRTH, dt)
    // standing free: looked at again now and then, a solid may have been built round it
    a.loose = a.p.x === FROM.x && a.p.z === FROM.z && a.y === y ? t + 0.5 : 0
  }
  // held by what it ran into: the legs go no faster than the body, and it tries the other way round
  const made = dist(FROM, a.p) / dt
  if (made < a.speed * 0.3) {
    if (a.speed > 1) a.side = -a.side
    a.speed = t < a.veerT ? Math.max(made, Math.min(a.speed, 1)) : made // it struggles free: from a dead stop every tick it would never get past a stone's edge
  }
  // the whiskers see no way, or one it cannot get through: it tries the headings one after another, and runs on along the first that lets it go
  if (!hurry || made > 0.3) a.stuck = 0
  else if (t > a.veerT || Math.abs(delta(a.yaw, want)) < 0.4) a.stuck += dt // once it has turned that way
  if (a.stuck > 0.3) {
    a.stuck = 0
    a.tries++
    a.veer = away + (a.tries % 8) * 2.4
    a.veerT = t + 0.8
  }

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
export type Crab = { p: Point; home: Point; yaw: number; dir: number; speed: number; threat: number; until: number; moving: boolean; rng: () => number; y: number; loose: number }
const CRAB: Girth = { r: 0.3, tall: 0.15 }
export function makeCrab(at: Point, seed: number): Crab {
  const rng = rand(Math.floor(seed * 6151) + 5)
  return { p: { x: at.x, z: at.z }, home: { x: at.x, z: at.z }, yaw: rng() * tau, dir: rng() < 0.5 ? -1 : 1, speed: 0, threat: 0, until: rng() * 2, moving: false, rng, y: ground(at), loose: 0 }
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
  if (!c.speed) { // sitting: its place is looked at again now and then
    if (t < c.loose) return
    const y = c.y
    c.y = s.footing(c.p, y)
    if (c.y === y) c.loose = t + 0.5
    return
  }
  c.loose = 0
  gather(s, c.p, 2.1 * c.speed * dt + 0.8 + CRAB.r)
  c.y = s.below ? s.footing(c.p, c.y) : Math.max(s.floor(c.p, c.y), deck(s, c.p, c.y))
  const from = angle(s.j, c.p)
  // one that already stands in something may go any way: confine leads it out
  const caught = inside(s, c.p, c.y, CRAB) > 0
  // fleeing with water or a wall in the way, it slides off to one side of it
  for (const off of flee ? AWAY : AHEAD) {
    const heading = flee ? from + off * c.dir : c.yaw + (c.dir * Math.PI) / 2, next = step(c.p, heading, c.speed * dt), h = ground(next)
    if (h < -0.22 || dist(next, c.home) > 20 || (!caught && inside(s, next, Math.max(h, c.y), CRAB) > 0)) continue
    if (flee) {
      const left = delta(c.yaw, heading - Math.PI / 2), right = delta(c.yaw, heading + Math.PI / 2)
      c.yaw += (Math.abs(left) < Math.abs(right) ? left : right) * Math.min(1, dt * 12)
    }
    if (s.below) { c.p = next; c.y = s.footing(next, c.y) }
    else c.y = stride(s, c.p, next, c.y, CRAB, dt)
    return
  }
  c.dir = -c.dir; c.speed = 0
}
const AWAY = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1], AHEAD = [0]

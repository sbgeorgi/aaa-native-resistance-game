// The life of a village (no three.js): every islander has a trade, a place to do it and a small mind. They pound by the pots, weave at
// the loom, fish off the canoes, carry goods to one another, walk and talk in pairs, dance round the fire at dusk, shelter from storms,
// point out sails, cheer a fight won nearby, get out of the way of a runner, fall when barged and run when blades come out.
import { fallOf, type Body } from './combat'
import { has } from './journey'
import { campfire, dockPoint, market } from './places'
import type { Barrier, Simulation } from './simulation'
import { HERO, changes, deckAt, deepest, reach, type Girth, type Part } from './solids'
import { reaches, tread } from './wildlife'
import { angle, clamp, delta, dist, ground, place, rand, step, type Point } from './world'

export type Act = 'pound' | 'gather' | 'carry' | 'sweep' | 'weave' | 'sit' | 'squat' | 'wave' | 'dance' | 'cower' | 'fish' | 'sharpen' | 'drum' | 'stretch' | 'lean' | 'cheer' | 'listen' | 'laugh' | 'greet' | 'point' | 'jar' | 'dust' | 'scold'
type Role = 'pound' | 'chat' | 'child' | 'weave' | 'carry' | 'gather' | 'stroll' | 'sweep' | 'elder' | 'dance' | 'sharpen' | 'sit' | 'fish' | 'drum'
export type Villager = Point & {
  k: number
  role: Role
  home: Point
  goal: Point
  yaw: number
  vx: number
  vz: number
  speed: number
  state: 'idle' | 'walk' | 'work' | 'greet' | 'watch' | 'flee' | 'cower' | 'dance' | 'play'
  timer: number
  partner: number
  greeted: number
  act?: Act
  talking: boolean
  look: number
  scale: number
  stoop: number
  fade: number
  down: number
  fall: number
  stun: number
  push: { x: number; z: number }
  /** The height their feet are at: the ground, or the step or stone they stand on */
  on?: number
  /** Arm out at a sail or the weather */
  point?: boolean
}

// By index; the first twelve are the Performance set
const ROLES: Role[] = ['pound', 'chat', 'child', 'weave', 'carry', 'gather', 'stroll', 'chat', 'sweep', 'child', 'elder', 'dance', 'sharpen', 'chat', 'dance', 'sit', 'dance', 'chat', 'fish', 'child', 'dance', 'carry', 'gather', 'pound', 'drum', 'elder', 'stroll']
// [leader, follower]: these two go about side by side
const WALKERS = [[6, 10], [25, 26]]
const CHILDREN = [2, 9, 19]
const PASTIME: (Act | undefined)[] = ['lean', undefined, 'stretch']
const WORK: Partial<Record<Role, Act>> = { pound: 'pound', weave: 'weave', gather: 'gather', sweep: 'sweep', sit: 'sit', sharpen: 'sharpen', fish: 'fish', drum: 'sit' }
// Where a trade is done, as village (u, v), by index: beside the pots, the loom, the stalls and the canoes of village.ts
const AT: Record<number, [number, number]> = { 0: [-6.8, 29.3], 1: [6, 22], 3: [-9, 25.8], 5: [-1.2, 28.6], 8: [-3.2, 27], 12: [0.6, 30.8], 13: [-15, 21.8], 15: [-1.2, 34.2], 18: [-10.5, 1], 23: [-6.6, 31] }
// What each trade faces while at it
const TOWARD: Record<number, [number, number]> = { 0: [-5.43, 28], 3: [-9, 24], 5: [-3.34, 32.7], 8: [-9.75, 30], 12: [-3.34, 32.7], 15: [-3.34, 32.7], 18: [-10, -30], 23: [-5.43, 28] }

type Mind = {
  i: number // place among its own kind: dancer on the ring, child in the line
  pair: number // who they walk beside, or -1
  leads: boolean
  face: number // heading to hold when standing; NaN keeps the last
  doing?: Act
  focus: Point | null
  stuck: number
  side: number // which way round the hut in front, kept until clear of it
  past: number // an exact obstacle counts as passed once the goal is nearer than this
  aim: Point // the goal that `best` was measured against
  best: number // the nearest this one has come to it
  since: number // when that last got better
  boxed: number // cornered until this time: stop running into the wall
  follow: number // a child trails Amana until this time
  cool: number
  job: number // porter: 0 fetch, 1 deliver, 2 hand over
  wait: number
  to: number
  holds: boolean
  meet: number // who is handing them something, until `meetEnd`
  meetEnd: number
  pointFrom: number
  wary: number // knocked over not long ago: until this time they dust off and watch her
  cover: (Point & { face: number; low: boolean }) | null
  covered: boolean
  refuge: Point | null // where this one makes for while there is a foe about
  lie: number // which way a knocked-down body stretches out from where it stood
  detour: number // held up on the way: until this time a few steps elsewhere, then another try
  loose: number // standing free of every solid: looked at again at this time
  way: Point[] // the corners still to walk to `wayTo`, when the straight way did not do
  wayTo: Point
  asked: boolean // a way to this goal has been looked for
  stand: Point | null // porter: where he can stand at the stall
}

/** A way on foot, looked for a few places a tick from where someone stands: looking 1.6 m ahead leads nobody out of a hollow between stones */
type Search = { k: number; near: number; goal: Point; from: Point; at: Map<number, number>; x: number[]; z: number[]; y: number[]; far: number[]; back: number[]; done: boolean[]; open: number[]; best: number; left: number }
const CELL = 0.45, SPAN = 4096
// wider than the body, so that the way found is walked without scraping along it
const WALKER: Girth = { r: 0.38, tall: HERO.tall }

// A hut's thatch reaches this far past its wall barrier (measured on the drawn houses); a hut with exact parts needs no such guess
const EAVE = 1.32
const ROOM: Girth = { r: 0, tall: HERO.tall }, ASIDE = [0.5, 1, -0.5, -1, 1.5, -1.5, 2.1, -2.1]
// once a side is chosen, all of it is tried before the other: otherwise the heading flips at a corner for ever
const COMMITTED = [0.5, 1, 1.5, 2.1, -0.5, -1, -1.5, -2.1]
/** A grown body at p stays `gap` clear of what is exact in w */
function outside(w: Barrier, p: Point, gap: number) {
  if (Math.abs(w.x - p.x) >= w.r + gap || Math.abs(w.z - p.z) >= w.r + gap) return true
  ROOM.r = gap
  return deepest(w.parts!, p.x, p.z, ground(p), ROOM) <= 0
}
export function createVillagers() {
  let guarded = false
  let site = -1, last = 0, swept = -99
  let folk: Villager[] = [], all: Villager[] = [], minds: Mind[] = [], dancers = 0, children = 0, roofed = false
  let rng = rand(17)
  const near: Barrier[] = [], works: Point[] = [], exact: Part[] = []
  // an island has thousands of trunks: each 8 m square keeps those that matter to someone in it. Looked up again when the list itself changes
  const cells = new Map<number, Barrier[]>()
  let listed: Barrier[] | null = null, counted = 0, turned = 0
  const centre = { x: 0, z: 0 }, fire = { x: 0, z: 0 }, shop = { x: 0, z: 0 }, sea = { x: 0, z: 0 }, dock = { x: 0, z: 0 }, sight = { x: 0, z: 0 }, next = { x: 0, z: 0 }, body = { x: 0, z: 0 }
  const party = { x: 0, z: 0, yaw: 0, from: 0, until: 0 }
  let seek: Search | null = null
  let fought = false, wasBoat = false, wasStorm = false, told = -99

  const set = (p: Point, x: number, z: number) => { p.x = x; p.z = z; return p }
  /** What of `near` can matter to someone at p: up to a hut's eaves and 2 m round it */
  const close = (p: Point) => {
    const x = Math.round(p.x / 8), z = Math.round(p.z / 8), key = x * 65536 + z
    let list = cells.get(key)
    if (!list) cells.set(key, (list = near.filter((w) => Math.abs(w.x - x * 8) < w.r * EAVE + 6.1 && Math.abs(w.z - z * 8) < w.r * EAVE + 6.1)))
    return list
  }
  const clear = (p: Point, gap: number) => {
    for (const w of close(p)) {
      if (w.parts) { if (!outside(w, p, gap)) return false; continue }
      const r = w.k === 'hut' ? Math.max(w.r + gap, w.r * EAVE) : w.r + gap
      if (Math.abs(w.x - p.x) < r && Math.abs(w.z - p.z) < r && dist(w, p) < r) return false
    }
    return true
  }
  /** Between Amana and the game's camera, which stands behind `j.yaw` */
  const inShot = (p: Point, j: Simulation['j']) => dist(j, p) < 9 && Math.abs(delta(j.yaw + Math.PI, angle(j, p))) < 0.65
  const huts = (s: Simulation) => s.barriers.some((w) => w.k === 'hut' && dist(w, centre) < 60)
  const dry = (p: Point, low = 0.15, high = 14, gap = 0.6) => {
    const h = ground(p)
    return h > low && h < high && clear(p, gap)
  }
  const sweep = (s: Simulation, anew = false) => {
    if (!anew && s.barriers === listed && listed.length === counted && changes.n === turned) return
    listed = s.barriers
    counted = listed.length
    turned = changes.n
    cells.clear()
    const n = near.length
    near.length = 0
    for (const w of s.barriers) if (Math.abs(w.x - centre.x) < 80 && Math.abs(w.z - centre.z) < 80) near.push(w)
    // the old weaver's bench (village.ts) had no barrier, so nobody would walk round it
    const bench = place(site, -9, 24)
    if (!near.some((w) => w.parts && dist(w, bench) < 1.5)) near.push({ ...bench, r: 1, h: 1 })
    if (near.length !== n) for (const m of minds) m.stand = null // something was built or taken away
  }
  /** Somebody else's work place: idlers keep out of it, so each trade reads by itself */
  const taken = (p: Point, own: Point) => works.some((w) => dist(w, own) > 0.5 && dist(w, p) < 2)
  /** A free spot: the trade's own place if it is open, else somewhere in the village (the first six round the plaza) */
  function spot(k: number, role: Role): Point {
    const at = AT[k]
    if (at) {
      const p = place(site, at[0], at[1])
      if (dry(p, 0.1)) return p
    }
    if (role === 'drum' || role === 'sit')
      for (let n = 0; n < 24; n++) {
        const p = step(fire, rng() * 6.28, role === 'drum' ? 3.4 : 2.6)
        if (dry(p)) return p
      }
    const fish = role === 'fish'
    let p = place(site, 0, 20)
    for (let n = 0; n < 24; n++) {
      p = place(site, (rng() < 0.5 ? -1 : 1) * (3.2 + rng() * (k < 6 ? 9 : 26.8)), fish ? -8 + rng() * 16 : 10 + rng() * (k < 6 ? 28 : 45))
      if (dry(p, fish ? 0.1 : 0.15, fish ? 0.7 : 14) && !taken(p, p)) return p
    }
    for (let n = 0; n < 40 && !dry(p, 0.1); n++) p = step(p, n * 2.4, 0.5 + n * 0.3)
    return p
  }

  function settle(s: Simulation, id: number, count: number) {
    site = id
    last = s.time
    swept = s.time
    rng = rand(id * 9901 + 17)
    set(centre, place(id, 0, 30).x, place(id, 0, 30).z)
    set(fire, campfire(id).x, campfire(id).z)
    set(shop, market(id).x, market(id).z)
    set(sea, place(id, 0, -60).x, place(id, 0, -60).z)
    set(dock, dockPoint(id).x, dockPoint(id).z)
    sweep(s, true)
    roofed = huts(s)
    works.length = 0
    for (const [u, v] of Object.values(AT)) works.push(place(id, u, v))
    party.until = 0
    fought = wasBoat = wasStorm = false
    dancers = children = 0
    folk = all = []
    minds = []
    seek = null
    for (let k = 0; k < count; k++) {
      const role = ROLES[k % ROLES.length]
      const home = spot(k, role)
      folk.push({
        k, role, home, goal: { x: home.x, z: home.z }, x: home.x, z: home.z, yaw: rng() * 6.28, vx: 0, vz: 0, speed: 0,
        state: 'idle', timer: rng() * 3, partner: -1, greeted: -99, talking: false, look: 0,
        scale: role === 'child' ? 0.62 + rng() * 0.06 : role === 'elder' ? 0.93 : 0.95 + rng() * 0.1,
        stoop: role === 'elder' ? 0.2 : 0, fade: 0, down: 0, fall: 0, stun: 0, push: { x: 0, z: 0 },
      })
      minds.push({
        i: role === 'dance' ? dancers++ : role === 'child' ? children++ : 0, pair: -1, leads: false,
        face: NaN, focus: TOWARD[k] ? place(id, TOWARD[k][0], TOWARD[k][1]) : null, stuck: 0, side: 0, past: 1e9, aim: { x: 0, z: 0 }, best: 1e9, since: 0, boxed: 0, follow: 0, cool: 0,
        job: 0, wait: 0, to: -1, holds: false, meet: -1, meetEnd: 0, pointFrom: -1, wary: 0, cover: null, covered: false, refuge: null, lie: 0, detour: 0, loose: 0, way: [], wayTo: { x: 0, z: 0 }, asked: false, stand: null,
      })
    }
    // talkers stand face to face, in order of appearance
    let first: Villager | null = null
    for (const v of folk) {
      if (v.role !== 'chat') continue
      if (!first) { first = v; continue }
      let mate = step(first.home, 0, 1.15)
      for (let n = 0; n < 12; n++) {
        const p = step(first.home, rng() * 6.28, 1.15)
        if (dry(p, 0.1)) { mate = p; break }
      }
      set(v.home, mate.x, mate.z)
      set(v, mate.x, mate.z)
      set(v.goal, mate.x, mate.z)
      v.partner = first.k
      first.partner = v.k
      v.yaw = angle(v, first)
      first.yaw = angle(first, v)
      first = null
    }
    for (const [a, b] of WALKERS)
      if (folk[b]) {
        folk[a].partner = minds[a].pair = b
        folk[b].partner = minds[b].pair = a
        minds[a].leads = true
        const beside = step(folk[a], folk[a].yaw + 1.57, 0.8)
        if (dry(beside, 0.1)) { set(folk[b], beside.x, beside.z); set(folk[b].goal, beside.x, beside.z) }
      }
  }

  /** Make for a spot, and once there do `doing`, turned to `face` */
  function goTo(v: Villager, m: Mind, x: number, z: number, doing?: Act, face = NaN, slack = 0.6) {
    set(v.goal, x, z)
    m.doing = doing
    m.face = face
    const d = dist(v, v.goal)
    if (d > (v.state === 'walk' ? 0.3 : slack)) v.state = 'walk'
    else v.state = doing ? 'work' : 'idle'
    return v.state !== 'walk'
  }
  /** A new spot `reach` m or so from `from`, on open dry ground */
  function wander(v: Villager, from: Point, reach: number) {
    for (let n = 0; n < 8; n++) {
      const a = rng() * 6.28, r = 1.5 + rng() * reach
      set(v.goal, from.x + Math.sin(a) * r, from.z - Math.cos(a) * r)
      if (dry(v.goal, 0.15, 14, 0.5) && !taken(v.goal, v.home)) return
    }
    set(v.goal, v.home.x, v.home.z)
  }
  /** Stroll, stop, look about, move on */
  function amble(v: Villager, m: Mind, s: Simulation, reach: number) {
    m.face = NaN
    if (v.state === 'walk') {
      if (dist(v, v.goal) < 0.4) { v.state = 'idle'; v.timer = 2 + rng() * 5 }
    } else if (v.timer <= 0) {
      wander(v, v.home, reach)
      v.state = 'walk'
    } else v.state = 'idle'
    m.doing = PASTIME[(v.k + Math.floor(s.time / 9)) % 3]
  }
  const talk = (v: Villager, other: Villager, t: number) => {
    v.talking = Math.sin(t * 0.55 + Math.min(v.k, other.k)) * (v.k < other.k ? 1 : -1) > 0.1
  }

  /** Porters fetch from the market stall, take it to someone at work and put it in their hands */
  function porter(v: Villager, m: Mind, s: Simulation, dt: number) {
    const t = s.time
    if (m.job === 0) {
      v.partner = -1
      m.holds = false
      if (!m.stand) {
        const x = shop.x + (v.k % 2 ? 0.2 : -2), z = shop.z - (v.k % 2 ? 2 : 0.4)
        // the counter or rocks may cover that spot: take the first open place round it, never one that two stones push back and forth
        set(next, x, z)
        for (let n = 1; n < 32 && !dry(next, -0.1, 14, HERO.r); n++) set(next, x + Math.sin(n * 2.4) * (0.3 + n * 0.1), z - Math.cos(n * 2.4) * (0.3 + n * 0.1))
        m.stand = { x: next.x, z: next.z }
      }
      if (!goTo(v, m, m.stand.x, m.stand.z, 'gather', angle(v, shop))) { m.wait = 2; return }
      if ((m.wait -= dt) > 0) return
      const n = folk.length, from = Math.floor(rng() * n)
      for (let i = 0; i < n; i++) {
        const o = folk[(from + i) % n]
        if (o.state === 'work' && WORK[o.role] && o.fade > 0 && dist(o, shop) > 3 && minds[o.k].meetEnd < t) {
          m.to = o.k
          m.job = 1
          m.wait = 30
          return
        }
      }
      m.wait = 3
      return
    }
    const o = folk[m.to]
    if (!o || o.down > 0 || o.state === 'flee' || o.state === 'cower') { m.job = 0; m.wait = 2; return }
    if (m.job === 1) {
      m.holds = true
      // stand before them; from whichever side is open
      set(next, o.x + Math.sin(o.yaw) * 0.85, o.z - Math.cos(o.yaw) * 0.85)
      if (!dry(next, 0.05, 14, 0.35)) { const a = angle(o, shop); set(next, o.x + Math.sin(a) * 0.85, o.z - Math.cos(a) * 0.85) }
      if (goTo(v, m, next.x, next.z, undefined, angle(v, o)) || dist(v, o) < 1) {
        m.job = 2
        m.wait = 2.2
        v.partner = o.k
        minds[o.k].meet = v.k
        minds[o.k].meetEnd = t + 4.2
      } else if ((m.wait -= dt) <= 0) { m.job = 0; m.wait = 1 }
      return
    }
    v.state = 'idle'
    m.doing = undefined
    m.face = angle(v, o)
    m.holds = m.wait > 0.9 // both have hands on it for a moment before the porter lets go
    if ((m.wait -= dt) <= 0) { m.job = 0; m.wait = 0; v.partner = -1 }
  }

  /** The day's work, when nothing is happening */
  function routine(v: Villager, m: Mind, s: Simulation, dt: number, areito: boolean) {
    const t = s.time, night = s.night
    if (m.meetEnd > t && folk[m.meet]) {
      // take what is brought: turn to them, hold it, then carry on
      const left = m.meetEnd - t
      v.state = 'idle'
      m.face = angle(v, folk[m.meet])
      m.doing = left < 3.2 && left > 0.4 ? 'carry' : undefined
      return
    }
    if (v.role === 'dance' && areito) {
      const a = (m.i / Math.max(1, dancers)) * 6.283 + t * 0.22
      set(v.goal, fire.x + Math.cos(a) * 3.2, fire.z + Math.sin(a) * 3.2)
      v.state = 'dance'
      m.face = angle(v, fire)
      return
    }
    if (v.role === 'drum' && (night || areito)) { goTo(v, m, v.home.x, v.home.z, 'drum', angle(v, fire)); return }
    if (night && (v.role === 'sit' || v.role === 'weave' || v.role === 'elder')) {
      // the fire ring, well apart from one another
      const a = v.k * 2.4
      v.partner = -1
      // inside the dancers' ring when there is a dance, so nobody trips over them
      const r = areito ? 2 : 2.6
      goTo(v, m, fire.x + Math.sin(a) * r, fire.z - Math.cos(a) * r, 'sit', angle(v, fire))
      return
    }
    if (v.role === 'child') {
      v.state = 'play'
      // tag: the first child leads the way, the others chase and circle it, so they are seen playing together
      const lead = folk[CHILDREN[0]]
      if (v !== lead) set(v.goal, lead.x + Math.sin(t * 0.9 + v.k) * 1.4, lead.z + Math.cos(t * 0.9 + v.k) * 1.4)
      else if (v.timer <= 0) {
        wander(v, v.home, 8)
        v.timer = 2.5 + rng() * 3
      }
      m.face = NaN
      m.doing = Math.sin(t * 1.7 + v.k) > 0.6 ? 'cheer' : undefined
      return
    }
    if (v.role === 'chat') {
      const mate = folk[v.partner]
      if (!goTo(v, m, v.home.x, v.home.z, undefined, mate ? angle(v, mate) : NaN, 0.3)) return
      v.state = 'work'
      if (mate && dist(v, mate) < 2) talk(v, mate, t)
      return
    }
    if (v.role === 'carry') { porter(v, m, s, dt); return }
    const other = folk[m.pair]
    if (other) {
      v.partner = other.k
      const together = dist(v, other) < 1.6 && other.down <= 0
      if (together) talk(v, other, t)
      // the second keeps at the first one's side; the first waits if left behind
      if (!m.leads && (other.state === 'walk' || other.state === 'idle')) {
        const x = other.x + Math.cos(other.yaw) * 0.8, z = other.z + Math.sin(other.yaw) * 0.8
        goTo(v, m, x, z, undefined, together ? angle(v, other) : NaN)
        if (other.speed > 0.15) v.state = 'walk'
        return
      }
    }
    if (WORK[v.role]) {
      const act = WORK[v.role]
      m.face = angle(v, m.focus ?? (v.role === 'drum' || v.role === 'sit' ? fire : shop))
      m.doing = act
      if (v.state === 'walk') {
        if (dist(v, v.goal) < 0.35) {
          const home = dist(v.goal, v.home) < 0.1
          v.state = 'work'
          v.timer = home ? 14 + rng() * 22 : 2 + rng() * 2
          if (!home) m.face = NaN
        }
        return
      }
      if (v.state !== 'work') {
        // back from whatever it was
        if (dist(v, v.home) > 0.6) { set(v.goal, v.home.x, v.home.z); v.state = 'walk' } else { v.state = 'work'; v.timer = 14 + rng() * 22 }
      } else if (v.timer <= 0) {
        // a short errand, or home from one; the fisher stays by the water
        if (dist(v, v.home) > 0.9 || v.role === 'fish') set(v.goal, v.home.x, v.home.z)
        else wander(v, v.home, 4)
        v.state = 'walk'
      }
      return
    }
    amble(v, m, s, v.role === 'elder' ? 4 : v.role === 'dance' ? 5 : 9)
  }

  /** What they mind, most urgent first */
  function think(v: Villager, m: Mind, s: Simulation, dt: number, areito: boolean, captive: boolean) {
    const j = s.j, t = s.time, d = dist(v, j)
    v.timer -= dt
    v.talking = false
    v.point = false
    if (v.down > 0) {
      v.down -= dt
      v.vx = v.vz = 0
      // up again: no greeting for whoever floored them
      if (v.down <= 0) { v.down = 0; v.state = 'watch'; v.timer = 0; m.wary = t + 3.6; v.greeted = t; m.face = angle(v, j) }
      return
    }
    if (v.stun > 0) { v.stun = Math.max(0, v.stun - dt); return }
    // a soldier on watch keeps his post: he turns to trouble, and neither runs nor is bowled over
    if (captive && !(v.k % 4)) {
      let at = NaN, gap = 17
      for (const o of s.combat.mobs) if (o.hp > 0 && !o.boat && dist(v, o) < gap) { gap = dist(v, o); at = angle(v, o) }
      goTo(v, m, v.home.x, v.home.z, undefined, at)
      return
    }
    // once scared they keep going a while longer, or they would creep back to the edge and bolt again
    let foe: Point | null = null, gap = v.state === 'flee' || v.state === 'cower' ? 24 : 17
    for (const o of s.combat.mobs)
      if (o.hp > 0 && !o.boat && dist(v, o) < gap) { gap = dist(v, o); foe = o }
    if (!foe) m.refuge = null
    else {
      m.follow = m.pointFrom = 0
      m.job = 0
      m.holds = false
      m.meetEnd = 0
      v.timer = 2.5
      if (m.refuge && dist(foe, m.refuge) < 5 && dist(v, m.refuge) > 0.5) m.refuge = null
      if (gap >= 3.2 && v.role !== 'elder' && m.boxed <= t) m.refuge ??= refuge(v, foe, j)
      if (gap < 3.2 || v.role === 'elder' || m.boxed > t || !m.refuge || dist(v, m.refuge) < 0.5) { v.state = 'cower'; m.face = angle(v, foe) }
      else {
        v.state = 'flee'
        set(v.goal, m.refuge.x, m.refuge.z)
      }
      return
    }
    if (v.state === 'flee' || v.state === 'cower') {
      // a fight won: no need to wait and see
      if (v.timer > (t < party.until ? 2 : 0)) return
      v.state = 'walk'
      set(v.goal, v.home.x, v.home.z)
    }
    // a blade swung close by
    if (s.combat.strike > 0.3 && d < 4.5) {
      const a = angle(j, v)
      v.state = 'flee'
      v.timer = 1.2
      set(v.goal, v.x + Math.sin(a) * 3, v.z - Math.cos(a) * 3)
      return
    }
    // barged: at a sprint or a roll they go down, at a run they stagger
    if (d < 0.65 && !s.sailing && (s.speed > 3.4 || s.combat.dodge > 0.06) && Math.abs((v.on ?? ground(v)) - s.y) < 1) {
      const a = angle(j, v), hard = s.speed > 6.4 || s.combat.dodge > 0.06, force = s.speed * (hard ? 0.45 : 0.55)
      v.push.x = Math.sin(a) * force
      v.push.z = -Math.cos(a) * force
      m.holds = false
      m.job = 0
      if (!hard) { v.stun = 0.55; return }
      v.down = 2.1
      m.lie = a
      v.fall = fallOf({ yaw: v.yaw, knockDir: a } as Body)
      v.vx = v.vz = 0
      s.vx *= 0.6
      s.vz *= 0.6
      s.pulse('step', 0.7, v)
      if (t - told > 8) { told = t; s.brief('Easy! You knocked someone down', 1.6) }
      return
    }
    if (m.wary > t) {
      v.state = 'watch'
      m.face = angle(v, j)
      m.doing = m.wary - t > 2 ? 'dust' : 'scold'
      return
    }
    const cheering = t < party.until, storm = s.storm
    if (v.state === 'greet') {
      m.face = angle(v, j)
      if (v.timer > 0) return
      // still with her a moment, nodding, before going back to work
      v.state = 'watch'
      v.timer = 2.5
    }
    if (captive) {
      goTo(v, m, v.home.x, v.home.z, v.k % 4 ? (v.k % 2 ? 'sit' : 'lean') : undefined) // every fourth is a guard, on his feet
      return
    }
    // a child takes to Amana: trails them, stops when they stop and does as they do
    if (v.role === 'child') {
      if (m.follow > t && (d > 16 || s.sailing || s.swimming || storm)) m.follow = 0
      else if (m.follow <= t && t > m.cool && d < 9 && s.speed < 6 && !s.sailing && !s.swimming && !storm && !s.night && Math.abs(ground(v) - s.y) < 1.5) {
        m.follow = t + 12 + rng() * 10
        m.cool = m.follow + 20 + rng() * 20
      }
      if (m.follow > t && !cheering) {
        const back = 1.7 + m.i * 0.9
        set(v.goal, j.x - Math.sin(s.facing) * back, j.z + Math.cos(s.facing) * back)
        v.state = 'play'
        const still = s.speed < 0.5 && dist(v, v.goal) < 0.5
        m.face = still ? s.facing : NaN
        m.doing = !still ? undefined : s.air > 0.2 ? 'cheer' : s.crouch ? 'squat' : Math.sin(t * 0.8 + v.k) > 0.5 ? 'stretch' : undefined
        return
      }
    }
    if (!storm && !cheering && v.role !== 'dance' && d < 5.5 && d > 1.6 && s.speed < 1.2 && t - v.greeted > 30 && !s.sailing && m.meetEnd < t && m.job !== 2 &&
      Math.abs(delta(s.facing, angle(j, v))) < 1.2) {
      v.greeted = t
      v.state = 'greet'
      v.timer = 2.6
      m.face = angle(v, j)
      return
    }
    if (d < 7 && s.speed > 6 && v.state !== 'walk' && v.role !== 'dance') { v.state = 'watch'; v.timer = 1.2 }
    if (v.state === 'watch' && v.timer > 0 && m.pointFrom <= 0) { m.face = angle(v, j); m.doing = d < 4 ? 'listen' : undefined; return }
    // a sail, or weather coming in: arms out to sea
    if (m.pointFrom > 0) {
      if (t > m.pointFrom + 3.5) m.pointFrom = 0
      else if (t >= m.pointFrom) {
        v.state = 'watch'
        v.point = true
        m.face = angle(v, sight.x || sight.z ? sight : sea)
        return
      }
    }
    if (cheering && d < 75 && dist(v, party) < 28 && t > party.from + (v.k % 5) * 0.25) {
      // in an arc before and beside her, never between her and the camera
      for (let n = 0; n < 8; n++) {
        const a = party.yaw + (((v.k * 0.618 + n * 0.29) % 1) - 0.5) * 3.8, r = 3 + (v.k % 3) * 0.9 + (n > 3 ? 1.2 : 0)
        set(next, party.x + Math.sin(a) * r, party.z - Math.cos(a) * r)
        if (dry(next, 0.05, 14, 0.4)) break
        if (n === 7) set(next, v.x, v.z)
      }
      m.holds = false
      m.job = 0
      goTo(v, m, next.x, next.z, v.k % 4 === 3 ? 'wave' : 'cheer', angle(v, party))
      return
    }
    if (m.detour > t && v.state === 'walk') {
      m.doing = undefined
      if (dist(v, v.goal) > 0.4) return
      m.detour = 0
    }
    if (storm) {
      if (!m.covered) {
        m.covered = true
        m.cover = shelter(v, j)
      }
      const p = m.cover ?? v.home
      m.holds = false
      m.job = 0
      // thatch hangs low: only under the market's awnings is there room to stand
      goTo(v, m, p.x, p.z, v.role === 'elder' || (m.cover?.low && v.k % 2) ? 'sit' : m.cover?.low || !(v.k % 3) ? 'squat' : 'lean', m.cover ? m.cover.face : NaN)
      return
    }
    m.covered = false
    routine(v, m, s, dt, areito)
  }

  /** A spot of this one's own to run to: further from the foe, clear of walls, the others and the camera */
  function refuge(v: Villager, foe: Point, j: Simulation['j']) {
    const from = angle(foe, v) + Math.sin(v.k * 3.1) * 0.5, safe = dist(v, foe) + 1
    for (let n = 0; n < 18; n++) {
      const p = step(v, from + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 0.33, 4 + (n % 3) * 1.8)
      if (dist(p, foe) > safe && dry(p, 0.15, 14, 1) && !inShot(p, j) && !minds.some((o) => o.refuge && dist(o.refuge, p) < 1.5)) return p
    }
    return null
  }

  /** How near w's middle a body comes along heading a, walking in from outside: up to the wall or the counter of an exact one */
  const front = (w: Barrier, a: number) => {
    let d = w.r + 0.4
    while (d > 0.55 && outside(w, step(w, a, d - 0.15), 0.38)) d -= 0.15
    return d
  }
  /** The nearest free place under anyone's eaves, facing out */
  function shelter(v: Villager, j: Simulation['j']) {
    let best: (Point & { face: number; low: boolean }) | null = null, reach = 30
    for (const w of near) {
      if ((w.k !== 'hut' && w.k !== 'stall') || dist(v, w) - w.r > reach) continue
      for (let n = 0; n < 9; n++) {
        const a = angle(w, v) + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * (0.85 / (w.r + 0.4))
        const low = w.k === 'hut', p = step(w, a, w.parts ? front(w, a) : low ? w.r * EAVE + 0.05 : w.r + 0.38), far = dist(v, p)
        if (far < reach && dry(p, 0.1, 14, 0.34) && !inShot(p, j) && !minds.some((o) => o.covered && o.cover && dist(o.cover, p) < 1)) {
          reach = far
          best = { ...p, face: a, low }
        }
      }
    }
    return best
  }

  /** Things the whole village notices */
  function watch(s: Simulation) {
    const j = s.j, t = s.time
    if (t - swept > 2) { swept = t; sweep(s) }
    let fighting = false, ship: Point | null = null
    for (const o of s.combat.mobs) {
      if (o.hp <= 0) continue
      if (o.boat) { if (dist(o, centre) < 120) ship = o }
      else if (dist(o, j) < 30) fighting = true
    }
    if (s.sailing && dist(j, dock) < 90) ship = j
    // a fight won (not fled) near the village
    if (fought && !fighting && j.hp > 0 && t - s.combat.last.kill < 4 && dist(j, centre) < 55) {
      set(party, j.x, j.z)
      party.yaw = j.yaw
      party.from = t + 0.4
      party.until = t + 14
    }
    fought = fighting
    const boat = !!ship, storm = s.storm
    if ((boat && !wasBoat) || (storm && !wasStorm)) {
      set(sight, ship && !wasBoat ? ship.x : sea.x, ship && !wasBoat ? ship.z : sea.z)
      for (const v of folk)
        if (v.k % 2 === 0 && v.role !== 'child' && v.role !== 'dance') minds[v.k].pointFrom = t + (v.k % 7) * 0.15
    }
    wasBoat = boat
    wasStorm = storm
  }

  /** One step of theirs (see tread). False: it stays */
  function walk(s: Simulation, v: Villager, to: Point, dt: number) {
    if (s.below) { if (!s.shove(v, to)) return false; set(v, to.x, to.z); return true }
    const x = v.x, z = v.z, y = v.on ?? s.footing(v, ground(v))
    v.on = tread(s, v, to, y, HERO, dt)
    if (ground(v) <= -0.1) { set(v, x, z); v.on = y }
    return v.x !== x || v.z !== z
  }

  // a search looks at the same places over and over in one tick: each 2 m square keeps the shapes in reach of a walker in it for that long
  const squares = new Map<number, Part[]>()
  let squared = -1
  function round(s: Simulation, p: Point) {
    if (squared !== s.time) { squares.clear(); squared = s.time }
    const x = Math.round(p.x / 2), z = Math.round(p.z / 2), key = x * 65536 + z
    let list = squares.get(key)
    if (!list) {
      const mid = { x: x * 2, z: z * 2 }
      squares.set(key, (list = s.near(mid).filter((o) => reaches(o, mid, WALKER.r + 1.1))))
    }
    return list
  }
  /** The height of the feet after walking straight from (x, z) by (dx, dz), or NaN when a stone, a drop or the sea is in the way */
  function leg(s: Simulation, x: number, z: number, y: number, dx: number, dz: number) {
    const n = Math.ceil(Math.hypot(dx, dz) / 0.25)
    for (let k = 1; k <= n; k++) {
      set(body, x + (dx * k) / n, z + (dz * k) / n)
      const list = round(s, body), h = ground(body), foot = Math.max(h, deckAt(list, body.x, body.z, y))
      if (h < 0 || foot < y - 1.2 || deepest(list, body.x, body.z, foot, WALKER) > 0 || (foot > y && deepest(list, body.x, body.z, y, WALKER) > 0)) return NaN
      y = foot
    }
    return y
  }
  /** Look for a way to where v is going, unless that has been done or someone else's is being looked for */
  function ask(s: Simulation, v: Villager, m: Mind, to: Point = v.goal, near = CELL * 0.75) {
    if (seek || s.below || m.asked || dist(v, to) > 45) return false
    m.asked = true
    m.way.length = 0
    set(m.wayTo, to.x, to.z)
    seek = { k: v.k, near, goal: { x: to.x, z: to.z }, from: { x: v.x, z: v.z }, at: new Map([[0, 0]]), x: [v.x], z: [v.z], y: [v.on ?? ground(v)], far: [0], back: [-1], done: [false], open: [0], best: 0, left: 2500 }
    return true
  }
  /** Some more of it, the most hopeful place first (A*). shortcut: a place is judged as it was first reached, so a way that needs a certain side of a stone can be missed; judge it from every side when that matters */
  function search(s: Simulation, q: Search) {
    const off = (i: number) => Math.hypot(q.x[i] - q.goal.x, q.z[i] - q.goal.z)
    for (let n = 0; n < 6; n++) {
      let pick = -1, least = 1e9
      for (let i = 0; i < q.open.length; i++) {
        const f = q.far[q.open[i]] + off(q.open[i])
        if (f < least) { least = f; pick = i }
      }
      if (pick < 0 || off(q.best) < q.near || --q.left < 0) { found(s, q, off(q.best)); return }
      const c = q.open[pick]
      q.open[pick] = q.open[q.open.length - 1]
      q.open.pop()
      q.done[c] = true
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        if (!a && !b) continue
        const x = q.x[c] + a * CELL, z = q.z[c] + b * CELL, key = Math.round((x - q.from.x) / CELL) * SPAN + Math.round((z - q.from.z) / CELL)
        const was = q.at.get(key), far = q.far[c] + Math.hypot(a, b) * CELL
        if (was !== undefined) {
          if (was >= 0 && !q.done[was] && far < q.far[was]) { q.far[was] = far; q.back[was] = c }
          continue
        }
        const y = leg(s, q.x[c], q.z[c], q.y[c], a * CELL, b * CELL)
        if (y !== y) { q.at.set(key, -1); continue }
        const i = q.x.length
        q.at.set(key, i)
        q.x.push(x)
        q.z.push(z)
        q.y.push(y)
        q.far.push(far)
        q.back.push(c)
        q.done.push(false)
        q.open.push(i)
        if (off(i) < off(q.best)) q.best = i
      }
    }
  }
  /** The way back from the best place, only its corners */
  function found(s: Simulation, q: Search, near: number) {
    seek = null
    const m = minds[q.k], v = folk[q.k]
    const stall = dist(q.goal, shop) < 0.01
    if (!m || !v || (stall ? m.job !== 0 : dist(v.goal, q.goal) > 0.5)) return // meanwhile he has something else to do
    let c = q.best
    const end = { x: q.x[c], z: q.z[c] }, way: Point[] = [end]
    while (c > 0) {
      let to = q.back[c]
      // as far back as can be walked in one line
      while (to > 0) {
        const up = q.back[to], y = leg(s, q.x[up], q.z[up], q.y[up], q.x[c] - q.x[up], q.z[c] - q.z[up])
        if (y !== y) break
        to = up
      }
      c = to
      if (c > 0) way.push({ x: q.x[c], z: q.z[c] })
    }
    way.reverse()
    m.way = way
    m.since = s.time
    m.best = 1e9
    // nobody gets there: the porter fetches from as near as he can come, or takes it to somebody else
    if (stall && near < 4) { m.stand = end; return }
    if (stall || v.role !== 'carry' || near <= q.near) return
    if (m.job === 1) { if (near > 0.9) m.wait = 0 }
    else if (near < 0.9) m.stand = end
    else { m.asked = false; ask(s, v, m, shop, 2.2) }
  }

  /** Bodies are solid: whoever still overlaps another is moved out of them, not merely urged */
  function part(v: Villager, m: Mind, s: Simulation) {
    if (v.role === 'drum' && v.state === 'work') return
    const t = s.time, j = s.j
    set(next, v.x, v.z)
    for (const o of folk) {
      if (o === v || o.fade <= 0 || (m.meetEnd > t && o.k === m.meet)) continue
      // the one lying, staggering or sat drumming cannot give way, so this one gives all of it
      const fixed = o.down > 0 || o.stun > 0 || (o.role === 'drum' && o.state === 'work')
      let at: Point = o, room = 0.72
      if (o.down > 0) {
        // a body on the ground is long: keep off the nearest part of it, not just off where it stood
        const a = minds[o.k].lie, x = Math.sin(a), z = -Math.cos(a), along = clamp((next.x - o.x) * x + (next.z - o.z) * z, 0, 1.3)
        at = set(body, o.x + x * along, o.z + z * along)
        room = 0.8
      }
      if (Math.abs(at.x - next.x) >= room || Math.abs(at.z - next.z) >= room) continue
      const g = dist(next, at), by = (room - g) * (fixed ? 1 : 0.5), a = g > 0.01 ? angle(at, next) : v.k * 2.4
      if (by > 0) set(next, next.x + Math.sin(a) * by, next.z - Math.cos(a) * by)
    }
    // at a sprint she bowls them over instead (think); otherwise she never passes through anyone
    const d = dist(next, j)
    if (d < 0.75 && d > 0.01 && !s.sailing && !s.swimming && s.speed <= 3.4) set(next, next.x + ((next.x - j.x) / d) * (0.75 - d), next.z + ((next.z - j.z) / d) * (0.75 - d))
    if (next.x !== v.x || next.z !== v.z) walk(s, v, next, 0)
  }

  function move(v: Villager, m: Mind, s: Simulation, dt: number) {
    const j = s.j, t = s.time, run = v.state === 'flee' || v.state === 'play'
    const held = v.down > 0 || v.stun > 0
    let dx = 0, dz = 0, far = 0, pace = 0
    if (!held && (run || v.state === 'walk' || v.state === 'dance')) {
      far = dist(v, v.goal)
      if (v.state === 'flee') pace = v.role === 'child' ? 3.8 : 4.3
      else if (v.state === 'play') pace = m.follow > t ? (far > 3 ? 3.6 : Math.max(1.3, Math.min(3.6, s.speed))) : far > 1.5 ? 3.6 : 1.2
      // the ring itself turns at 0.7 m/s, so whoever is on it goes a shade faster
      else if (v.state === 'dance') pace = far > 0.6 ? 2 : 0.75
      else {
        pace = v.role === 'elder' ? 0.75 : v.role === 'carry' ? 1.05 : 1.35
        if (t < party.until && dist(v.goal, party) < 5) pace = v.role === 'elder' ? 1.5 : 2.9
        if (s.storm) pace = v.role === 'elder' ? 1.2 : 2.3
        const mate = folk[m.pair]
        if (mate && mate.partner === v.k && !s.storm && t >= party.until) {
          if (m.leads) pace = Math.min(pace, mate.role === 'elder' ? 0.75 : 1.35) * (dist(v, mate) > 1.6 ? 0.4 : 1)
          else pace = dist(v, mate) > 1.6 ? 1.6 : 1.2
        }
      }
      if (far > 0.15) {
        // along the way that was found, corner by corner
        if (m.way.length && (v.state !== 'walk' || dist(m.wayTo, v.goal) > 0.5)) m.way.length = 0
        while (m.way.length) {
          const off = dist(v, m.way[0]), next = m.way.length > 1 ? m.way[1] : null
          if (off > 0.35) break
          // round the corner early only where the next stretch can be walked from here too
          const y = next && off > 0.08 ? leg(s, v.x, v.z, v.on ?? ground(v), next.x - v.x, next.z - v.z) : 0
          if (y !== y) break
          m.way.shift()
          m.since = t
        }
        const aim = m.way.length ? m.way[0] : v.goal, off = dist(v, aim), k = Math.min(pace, far * 2.2) / Math.max(off, 0.01)
        dx = (aim.x - v.x) * k
        dz = (aim.z - v.z) * k
        // exact things in the straight way: the first heading beside it that is open, the same side until it is clear
        const look = Math.min(off - (m.way.length ? 0 : 0.3), 1.6)
        let turned = false
        if (look > 0.1) {
          // only what has exact parts: circles are steered round below, and both at once push to and fro for ever
          exact.length = 0
          for (const w of close(v)) if (w.parts && Math.abs(w.x - v.x) < w.r + 2 && Math.abs(w.z - v.z) < w.r + 2) for (const o of w.parts) if (dist(o, v) < reach(o) + 2) exact.push(o)
          const straight = Math.atan2(dx, -dz), size = Math.hypot(dx, dz), looks = Math.ceil(look / 0.3)
          // walked in thought with the same body: what the ground lifts them into is in the way too
          const open = (a: number) => {
            let y = v.on ?? ground(v)
            for (let n = 1; n <= looks; n++) {
              set(next, v.x + (Math.sin(a) * look * n) / looks, v.z - (Math.cos(a) * look * n) / looks)
              const foot = Math.max(ground(next), deckAt(exact, next.x, next.z, y))
              // nobody strolls off a high stone; and an edge is reached with the feet still below it, as in tread()
              if (foot < y - 1.2 || deepest(exact, next.x, next.z, foot, HERO) > 0.01 || (foot > y && deepest(exact, next.x, next.z, y, HERO) > 0.01)) return false
              y = foot
            }
            return true
          }
          if (exact.length && !open(straight)) {
            const side = m.side || (v.k % 2 ? 1 : -1)
            for (const off of m.side ? COMMITTED : ASIDE) {
              const a = straight + off * side
              if (!open(a)) continue
              dx = Math.sin(a) * size
              dz = -Math.cos(a) * size
              if (!m.side) m.past = far - 0.5
              m.side = off < 0 ? -side : side
              turned = true
              break
            }
          }
        }
        // round the huts rather than into them; let go near the end so a spot by a wall can be reached
        const give = m.way.length ? 0 : clamp((far - 0.4) / 1.2)
        if (give > 0) {
          const heading = Math.atan2(dx, -dz)
          let walls = 0
          for (const w of close(v)) {
            if (w.parts) continue // those are walked round above, by looking
            const reach = (w.k === 'hut' ? w.r * 1.2 : w.r) + 1.5
            if (Math.abs(w.x - v.x) > reach || Math.abs(w.z - v.z) > reach) continue
            const g = dist(v, w)
            if (g >= reach || g < 0.01) continue
            const a = angle(w, v), off = delta(heading, a)
            // only what stands in the way turns them aside
            if (Math.abs(off) > 1.6) m.side ||= Math.abs(off) > 2.9 ? (v.k % 2 ? 1 : -1) : off > 0 ? 1 : -1
            const f = ((reach - g) / 1.5) * give, round = Math.abs(off) > 1.6 ? m.side : 0
            walls++
            dx += (Math.sin(a) * 1.4 + (round ? Math.sin(a + round * 1.4) * 1.1 : 0)) * f
            dz -= (Math.cos(a) * 1.4 + (round ? Math.cos(a + round * 1.4) * 1.1 : 0)) * f
          }
          if (!walls && !turned && far < m.past) { m.side = 0; m.past = 1e9 }
        }
      }
    }
    // room for Amana and for each other (never for the one being talked to or handed something)
    let d = dist(v, j)
    // whoever is down gets up clear of her legs, not inside them
    if (v.down > 0 && d < 1.2 && !s.sailing) {
      const a = d > 0.01 ? angle(j, v) : m.lie
      set(next, v.x + Math.sin(a) * 2.5 * dt, v.z - Math.cos(a) * 2.5 * dt)
      walk(s, v, next, 0)
      d = dist(v, j)
    }
    if (!held) {
      if (d < 1.5 && d > 0.01 && !s.sailing) {
        const f = ((1.5 - d) / 1.5) * 3.2
        dx += ((v.x - j.x) / d) * f
        dz += ((v.z - j.z) / d) * f
      }
      const sat = v.role === 'drum' && v.state === 'work'
      for (const o of folk) {
        const room = o.down > 0 ? 1.2 : 0.95
        if (sat || o === v || o.fade <= 0 || (m.meetEnd > t && o.k === m.meet) || Math.abs(o.x - v.x) > room || Math.abs(o.z - v.z) > room) continue
        const g = dist(v, o)
        if (g < room && g > 0.01) {
          const f = ((room - g) / room) * 1.4
          dx += ((v.x - o.x) / g) * f
          dz += ((v.z - o.z) / g) * f
        }
      }
      // read where the runner is going and get out of the line
      if (d < 3.4 && s.speed > 2.4 && !s.sailing && !s.swimming) {
        const hx = Math.sin(s.facing), hz = -Math.cos(s.facing), rx = v.x - j.x, rz = v.z - j.z
        if (rx * hx + rz * hz > 0) {
          const cross = hx * rz - hz * rx, f = clamp((1.15 - Math.abs(cross)) / 1.15) * (2.4 + s.speed * 0.5) * (cross >= 0 ? 1 : -1)
          dx -= hz * f
          dz += hx * f
        }
      }
    }
    const want = Math.hypot(dx, dz)
    if (want > 4.5) { dx *= 4.5 / want; dz *= 4.5 / want }
    // momentum: people get going and pull up, they do not snap
    const ax = dx - v.vx, az = dz - v.vz, a = Math.hypot(ax, az), most = (run || held ? 9 : 4) * dt
    const ease = a > most ? most / a : 1
    v.vx += ax * ease
    v.vz += az * ease
    if (!want && Math.abs(v.vx) + Math.abs(v.vz) < 0.03) v.vx = v.vz = 0
    const grip = Math.exp(-4.5 * dt)
    v.push.x *= grip
    v.push.z *= grip
    const x = v.x, z = v.z, mx = (v.vx + v.push.x) * dt, mz = (v.vz + v.push.z) * dt, moved = Math.abs(mx) + Math.abs(mz) > 1e-5
    // now and then also while standing still: a solid may have been built round them
    const on = v.on
    if ((moved || t >= m.loose) && !walk(s, v, set(next, x + mx, z + mz), dt) && moved) {
      v.vx = v.vz = v.push.x = v.push.z = 0
      if (v.state === 'flee') { v.state = 'cower'; m.boxed = t + 2 }
    }
    const gone = Math.hypot(v.x - x, v.z - z)
    if (moved || gone > 0.001 || v.on !== on) m.loose = 0
    else if (t >= m.loose) m.loose = t + 0.5
    if (!held) part(v, m, s)
    v.speed = Math.hypot(v.vx, v.vz)
    // getting nowhere (a wall, the sea, a crowd): give it up
    if (far > 0.6 && gone < pace * dt * 0.25) m.stuck += dt
    else m.stuck = Math.max(0, m.stuck - dt * 2)
    // walking but getting no nearer for a long while (to and fro at a corner) is stuck too, however busy the legs are
    if (held || v.state !== 'walk') { m.since = t; m.best = 1e9 }
    else if (far < m.best - 0.25 || dist(m.aim, v.goal) > 0.5) {
      if (dist(m.aim, v.goal) > 0.5) { m.asked = false; if (v.role === 'carry' && far > 2) ask(s, v, m) } // who goes there and back all day knows the way
      m.since = t
      m.best = far
      set(m.aim, v.goal.x, v.goal.z)
    }
    if (m.stuck > (v.state === 'flee' ? 0.5 : 2.5) || t - m.since > 8) {
      m.stuck = 0
      m.since = t
      m.side = -m.side
      if (v.state === 'flee') { v.state = 'cower'; m.boxed = t + 2 }
      else if (v.state === 'walk' && far > 1 && ask(s, v, m)) m.side = 0 // first a proper look for a way; only when that does not do, a few steps elsewhere
      else if (dist(v.goal, v.home) > 0.3 || v.role === 'carry') { wander(v, v, 3); if (v.state === 'walk') m.detour = t + 2.5 }
      else set(v.home, v.x, v.z)
      v.timer = 0
    }
    // facing
    let face = NaN
    if (!held) {
      // (stepping back from whoever knocked them over, they keep their eyes on her)
      if (v.speed > 0.25 && v.state !== 'dance' && m.wary <= t) face = Math.atan2(v.vx, -v.vz)
      else if (v.state !== 'walk') face = m.face
      if (v.state === 'dance' && far < 1.2) face = angle(v, fire)
    }
    if (face === face) v.yaw += delta(v.yaw, face) * clamp(dt * (v.speed > 2 ? 9 : 5))
    // the head finds Amana
    const off = d < 7 && v.state !== 'flee' && !held ? delta(v.yaw, angle(v, j)) : 0
    const look = -clamp(off, -1, 1) * clamp((2.4 - Math.abs(off)) / 0.8)
    v.look += (look - v.look) * (1 - Math.exp(-dt / 0.18))
    // what the body is doing
    v.act =
      held ? undefined
      : v.state === 'cower' ? 'cower'
      : v.state === 'greet' ? (v.k % 2 ? 'greet' : 'wave')
      : v.point ? 'point'
      : v.state === 'flee' ? undefined
      : m.holds ? 'carry'
      : v.k === 6 && v.state !== 'dance' && !guarded ? 'jar' // the water carrier walks with it on the head, through talk and all
      : v.state === 'dance' ? (far < 1.2 ? 'dance' : undefined)
      : v.state === 'walk' || (v.state === 'play' && v.speed > 0.6) ? undefined
      : !m.doing && v.state === 'work' && v.role === 'chat' && !v.talking ? (Math.sin(s.time * 0.21 + v.k) > 0.8 ? 'laugh' : 'listen')
      : m.doing
    if (v.state === 'greet' || v.state === 'watch' || v.state === 'cower') v.talking = false
  }

  return {
    /** The people of island `id`, advanced by the sim clock (so a pause holds them). Those beyond `range` fade out */
    update(s: Simulation, id: number, count: number, range: number): Villager[] {
      // a new island, or one whose huts were not built yet when it was settled: homes are only good once the walls are there
      if (id !== site || (!roofed && huts(s))) { settle(s, id, id === 0 ? Math.max(count, 27) : count); folk = all }
      // fewer or more for the quality setting: the same people, the rest wait unseen
      if (folk.length !== count) {
        for (const v of all.slice(folk.length, count)) v.fade = 0
        folk = all.slice(0, count)
      }
      const dt = clamp(s.time - last, 0, 0.05)
      last = s.time
      if (dt <= 0) return folk
      watch(s)
      if (seek) search(s, seek)
      const hour = s.j.hour, areito = id === 0 && (hour >= 17 || hour < 5), captive = id === 7 && !has(s.j, 'liani_free')
      guarded = captive
      for (const v of folk) {
        const d = dist(v, s.j), m = minds[v.k]
        v.fade = clamp(v.fade + (d < range ? dt : -dt) / 0.3)
        if (d > 75) continue
        think(v, m, s, dt, areito, captive)
        move(v, m, s, dt)
      }
      return folk
    },
  }
}

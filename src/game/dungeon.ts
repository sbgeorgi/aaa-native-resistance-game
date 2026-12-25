import { clamp, dist, type Point } from './world'
import { campaign } from './missions'
import type { POI } from './places'
import { D, FLOOR, GATE, Plan, SOLID, W, OX, OZ } from './dungeon-plan'
import type { Part } from './solids'

export type Dungeon = {
  site: number
  seed: number
  story: boolean
  plan: Plan
  spawn: Point
  spawnYaw: number
  exit: Point
  objective: Point
  floor(p: Point): number
  confine(p: Point, from?: Point): void // walls, pillars, shut gates, furniture; with `from` the whole way is walked
  sight(a: Point, b: Point): boolean // true = stone between
  solid(p: Point, y: number): boolean // camera boom: stone, floor, furniture
  near(p: Point): Part[] // the parts round p; the list is reused by the next look
  toward(from: Point, to: Point): Point // next point to walk to on the way
  pois(): POI[]
  anchor(missionId: string, beat: number): Point[] | undefined // story points, same count and order as missions.ts
}

const centre = (n: number): Point => ({ x: OX + (n % W) + 0.5, z: OZ + Math.floor(n / W) + 0.5 })

function build(site: number, seed: number, story: boolean): Dungeon {
  const plan = new Plan(site, seed, story)
  const fields = new Map<number, Int32Array>()
  let rev = plan.rev
  const cell = (p: Point) => {
    const q = plan.reach(p) ?? plan.nearest(p)
    return plan.at(q.x, q.z)
  }
  // steps to `target` from every cell a body fits, breadth first
  const field = (target: number) => {
    if (rev !== plan.rev) {
      fields.clear()
      doors.clear()
      rev = plan.rev
    }
    let d = fields.get(target)
    if (d) return d
    d = new Int32Array(W * D).fill(-1)
    const queue = [target]
    d[target] = 0
    for (let a = 0; a < queue.length; a++) {
      if (a && plan.own.has(queue[a])) continue
      for (const m of [queue[a] - 1, queue[a] + 1, queue[a] - W, queue[a] + W])
        if (d[m] < 0 && plan.walk[m]) {
          d[m] = d[queue[a]] + 1
          queue.push(m)
        }
    }
    if (fields.size >= 24) fields.delete(fields.keys().next().value!)
    fields.set(target, d)
    return d
  }
  // does a walk that always heads for `to` come as near as `near`, in sight of it? Long stretches in the open, a foe's own small steps
  // along what it touches (a long one jumps through a gap that is a hair too narrow, and the foe would stand before it for good)
  const comes = (from: Point, to: Point, near: number) => {
    let at = { x: from.x, z: from.z }, stride = 0.6
    for (let n = 0; n < 120; n++) {
      const left = dist(at, to)
      if (left < near && plan.sees(at, to)) return true
      const share = Math.min(1, stride / left), x = at.x + (to.x - at.x) * share, z = at.z + (to.z - at.z) * share, q = { x, z }
      plan.confine(q, at)
      const free = Math.abs(q.x - x) + Math.abs(q.z - z) < 1e-6
      if (!free && stride > 0.06) {
        stride = 0.06
        continue
      }
      if (dist(q, at) < 0.004) return false
      if (free) stride = 0.6
      at = q
    }
    return false
  }
  const lands = (from: Point, to: Point) => comes(from, to, 1.5) // where a blow reaches her
  const doors = new Map<number, number>()
  // her corner is shut off on the walk grid though a body may stand there: the cell on this side nearest to her from which a blow lands
  const door = (to: Point, goal: number, start: number) => {
    const key = goal * W * D + start
    let m = doors.get(key)
    if (m !== undefined) return m
    const own = field(start), her = field(goal), near: number[] = []
    for (let k = -5; k <= 5; k++) for (let i = -5; i <= 5; i++) if (own[goal + k * W + i] >= 0 && plan.sees(to, centre(goal + k * W + i))) near.push(goal + k * W + i)
    near.sort((a, b) => dist(centre(a), to) - dist(centre(b), to))
    m = near.slice(0, 40).find((n) => lands(centre(n), to)) ?? -1
    if (m < 0) {
      // or furniture parts the whole room on the grid: the shortest way over a gap from a cell of the foe's side to one of hers, kept as -2 - both
      const gaps: { over: number; far: number }[] = []
      for (let k = -16; k <= 16; k++)
        for (let i = -16; i <= 16; i++) {
          const a = start + k * W + i
          if (!(own[a] >= 0)) continue
          for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) if (her[a + v * W + u] >= 0 && plan.sees(centre(a), centre(a + v * W + u))) gaps.push({ over: a * W * D + a + v * W + u, far: own[a] + her[a + v * W + u] })
        }
      gaps.sort((a, b) => a.far - b.far)
      const gap = gaps.slice(0, 40).find((g) => comes(centre(Math.floor(g.over / (W * D))), centre(g.over % (W * D)), 0.3))
      if (gap) m = -2 - gap.over
    }
    if (doors.size >= 200) doors.clear()
    doors.set(key, m)
    return m
  }
  // can a body walk the straight line?
  const clear = (a: Point, b: Point) => {
    const len = dist(a, b),
      n = Math.ceil(len / 0.4),
      px = len ? (-(b.z - a.z) / len) * 0.3 : 0,
      pz = len ? ((b.x - a.x) / len) * 0.3 : 0
    for (let i = 1; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n,
        z = a.z + ((b.z - a.z) * i) / n
      if (!plan.walk[plan.at(x, z)] || !plan.open(x + px, z + pz) || !plan.open(x - px, z - pz)) return false
      // the grid is too coarse for a post: a line that touches one is not a way, a body may stick on it, or between two
      for (const t of [i - 0.5, i])
        if (plan.crowded({ x: a.x + ((b.x - a.x) * t) / n, z: a.z + ((b.z - a.z) * t) / n }) > 0.02) return false
    }
    return true
  }
  const toward = (from: Point, to: Point): Point => {
    if (clear(from, to)) return to
    // beside furniture the grid is blind: where a straight walk gets there, take it
    if (dist(from, to) < 4 && lands(from, to)) return to
    const goal = cell(to),
      start = cell(from)
    let d = field(goal)
    const cut = d[start] < 0
    if (cut) {
      // as at the door below, or a step past it would send the foe back for good
      if (dist(from, to) < 8 && lands(from, to)) return to
      let m = door(to, goal, start)
      if (m === -1) return to // shut away: press on the door
      if (m < 0) {
        const over = -2 - m
        m = Math.floor(over / (W * D))
        if (m === start) return centre(over % (W * D))
      }
      d = field(m)
    }
    let at = start,
      best: Point | null = null,
      first: Point | null = null
    for (let i = 0; i < 16 && d[at] > 0; i++) {
      // never through the cell of a rite fixture: the way may only end there
      at = [at - 1, at + 1, at - W, at + W].find((m) => d[m] === d[at] - 1 && (!d[m] || !plan.own.has(m)))!
      const p = centre(at)
      first ??= p
      if (clear(from, p)) best = p
      else if (best) break
    }
    if (best) return best
    // the step to the next cell may brush a post: pinch() knows that it can be walked, so on the way there it does not turn round
    if (first && comes(from, first, 0.1)) return first
    const here = centre(start)
    // out of a fixture's cell it goes to the next one; at the door of a cut-off corner it presses on to her
    return dist(from, here) > 0.3 && !plan.own.has(start) ? here : (first ?? to)
  }

  const { riteRoom, altar, steles } = plan
  const ruin = site === 5 ? altar : { x: riteRoom.x, z: riteRoom.z }
  const poi = (n: number, kind: POI['kind'], name: string, p: Point, i: number, flag = ''): POI => ({ id: `tomb_${site}_${n}`, kind, name, x: p.x, z: p.z, n: i, flag, site, y: plan.floor(p) }) as POI

  return {
    site,
    seed,
    story,
    plan,
    spawn: { x: 0, z: 2.5 },
    spawnYaw: 0,
    exit: plan.exit,
    objective: ruin,
    floor: (p) => clamp(plan.walked(p), -0.3, 18),
    confine: (p, from) => void plan.confine(p, from),
    sight: (a, b) => !plan.sees(a, b),
    solid: (p, y) => {
      const t = plan.tile(p.x, p.z)
      if (t === SOLID || t === GATE) return true
      if (t === FLOOR && y < plan.walked(p) + 0.15) return true
      return plan.furnished(p, y)
    },
    near: (p) => plan.near(p),
    toward,
    pois: () => [
      poi(0, 'exit', 'Return to the surface', plan.exit, 0),
      poi(1, 'inscription', 'Read the carved panel', steles[0], 0),
      poi(2, 'inscription', 'Study the footprints', steles[1], 1),
      poi(3, 'ruin', site === 5 ? 'Align the sun disc' : 'Attempt the rite', ruin, site, `ruin_${site}`),
    ],
    anchor: (missionId, beat) => plan.beats[`${missionId}:${beat}`]?.map((p) => ({ x: p.x, z: p.z })),
  }
}

const recent = new Map<string, Dungeon>()
/** Deterministic and memoised: the last four stay alive, gate state and all, so a new run must set its own gates. */
export const dungeon = (site: number, seed = 0, story = true): Dungeon => {
  const key = `${site}:${seed}:${story}`
  const d = recent.get(key) ?? build(site, seed, story)
  recent.delete(key)
  recent.set(key, d)
  if (recent.size > 4) recent.delete(recent.keys().next().value!)
  return d
}
const STARS = campaign.findIndex((m) => m.id === '3-2'), COURT = campaign.findIndex((m) => m.id === '4-4')
/** The floor the journey stands on: the run's own temple, else the story's (seed 0, every gate open; its cages as far open as the journey is). */
export const dungeonFor = (j: { cave: number; delve?: { run?: { site: number; seed: number } }; mission?: number; beat?: number; done?: number }): Dungeon => {
  const run = j.delve?.run
  if (run && run.site === j.cave) return dungeon(j.cave, run.seed, false)
  const d = dungeon(Math.max(0, j.cave)), all = d.plan.cages.length
  if (all && j.mission !== undefined) {
    const stars = d.site === 5, past = j.mission - (stars ? STARS : COURT) || (j.beat ?? 0) - (stars ? 2 : 1)
    d.plan.uncage(past < 0 ? 0 : past > 0 ? all : Math.min(all, j.done ?? 0))
  }
  return d
}

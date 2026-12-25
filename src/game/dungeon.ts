import { clamp, dist, type Point } from './world'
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
    const q = plan.nearest(p)
    return plan.at(q.x, q.z)
  }
  // steps to `target` from every cell a body fits, breadth first
  const field = (target: number) => {
    if (rev !== plan.rev) {
      fields.clear()
      rev = plan.rev
    }
    let d = fields.get(target)
    if (d) return d
    d = new Int32Array(W * D).fill(-1)
    const queue = [target]
    d[target] = 0
    for (let a = 0; a < queue.length; a++)
      for (const m of [queue[a] - 1, queue[a] + 1, queue[a] - W, queue[a] + W])
        if (d[m] < 0 && plan.walk[m]) {
          d[m] = d[queue[a]] + 1
          queue.push(m)
        }
    if (fields.size >= 24) fields.delete(fields.keys().next().value!)
    fields.set(target, d)
    return d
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
    }
    return true
  }
  const toward = (from: Point, to: Point): Point => {
    if (clear(from, to)) return to
    const d = field(cell(to)),
      start = cell(from)
    if (d[start] < 0) return to // shut away: press on the door
    let at = start,
      best: Point | null = null,
      first: Point | null = null
    for (let i = 0; i < 16 && d[at] > 0; i++) {
      at = [at - 1, at + 1, at - W, at + W].find((m) => d[m] === d[at] - 1)!
      const p = centre(at)
      first ??= p
      if (clear(from, p)) best = p
      else if (best) break
    }
    if (best) return best
    const here = centre(start)
    return dist(from, here) > 0.3 ? here : (first ?? to)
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
/** The floor the journey stands on: the run's own temple, else the story's (seed 0, every gate open). */
export const dungeonFor = (j: { cave: number; delve?: { run?: { site: number; seed: number } } }): Dungeon => {
  const run = j.delve?.run
  return run && run.site === j.cave ? dungeon(j.cave, run.seed, false) : dungeon(Math.max(0, j.cave))
}

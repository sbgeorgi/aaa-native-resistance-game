// 0.26 Where the sea floor's places and finds lie: a pure function of the island, shared by the rules (deep.ts) and the view. No three.js here
import { bare, clamp, dist, ground, islands, nearSite, place, rand, step, tau, type Point, type Site } from './world'

export type DeepKind = 'reef' | 'maze' | 'clam' | 'grotto' | 'wreck' | 'ruin' | 'hole' | 'whalefall'
/** `n` counts its kind on the island: wreck 0 is the nao, 1 the canoa; ruin 0 the ball court, 1 the plaza; reef 5 the landing reef.
 *  `y` is the sea bed at the middle, `r` its reach, `yaw` runs along the contour with the open sea on its right hand */
export type DeepSite = Point & { id: string; site: number; kind: DeepKind; n: number; y: number; r: number; yaw: number; squad?: Squad }
export type ThingKind = 'oyster' | 'clam' | 'vent' | 'airbell' | 'chest' | 'carved' | 'sungold' | 'strongbox' | 'conch' | 'ray'
/** `open` 0 shut to 1 open (a lid, a shell; a conch's glow; a ray's burst). `place` is '' for a find between places */
export type Thing = Point & { id: string; place: string; kind: ThingKind; y: number; yaw: number; open: number; state: 'ready' | 'busy' | 'spent' }
export type Squad = 'pair' | 'run' | 'den' | 'watch' | 'hoard'

/** The old sea floor of the open water: every island's shelf ends on it */
export const PLAIN = -14
/** The blue hole's shaft: 12 m wide, its floor 12 m under the plain */
export const HOLE = { r: 6, y: -26 }
/** The sea bed at a point beside an island's places: the ground, but for a blue hole's shaft */
export function holeFloor(p: Point, hole: Point, y: number) {
  return y > DROP ? y : y + (HOLE.y - PLAIN) * clamp((HOLE.r - dist(p, hole)) / .8)
}
/** The six slabs of a ball court, where ballcourt.glb has them [right, along]; the Old Tooth can be led into one */
const SLABS = [[-6, -7], [-6, -3.3], [-6, 5.4], [6, -5.3], [6, 3.5], [6, 7.3]]
export const courtStones = (s: DeepSite): Point[] =>
  SLABS.map(([right, along]) => step(step(s, s.yaw + tau / 4, right), s.yaw, along))
/** What a journey remembers of the sea floor: Great Pearls held, things that open once (when), places and firsts already paid */
export type DeepSave = { lungs: number; open: Record<string, number>; found: string[]; back?: Record<string, number> } // back: seconds until an emptied thing fills again
export const LUNGS = 8
const KEPT = 256
export function validDeep(v: unknown): v is DeepSave | undefined {
  if (v === undefined) return true
  if (!v || typeof v !== 'object') return false
  const { lungs, open, found, back } = v as DeepSave, id = (k: unknown) => typeof k === 'string' && k.length > 0 && k.length < 32
  const clocks = (o: unknown, max: number) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length <= max && Object.entries(o).every(([k, t]) => id(k) && Number.isFinite(t) && t >= 0)
  return Number.isInteger(lungs) && lungs >= 0 && lungs <= LUNGS &&
    clocks(open, KEPT) && (back === undefined || clocks(back, 4 * KEPT)) &&
    Array.isArray(found) && found.length <= KEPT && found.every(id) && new Set(found).size === found.length
}
export const LANDING_REEF = 5
const SPOKES = 96, SPACE = 46, DROP = -13.9
// kind, how many, depth ('plain' rows: metres past the drop), reach
type Row = [kind: DeepKind, count: number, depth: number, r: number, plain?: true]
const MAIN: Row[] = [
  ['wreck', 2, -11, 12],
  ['ruin', 2, 16, 13, true],
  ['whalefall', 1, 40, 12, true], // the odd mains have a blue hole here
  ['grotto', 2, -7.5, 8],
  ['maze', 2, -5, 11],
  ['clam', 2, -6, 7],
  ['reef', 5, -3.5, 9],
]
const ISLET: DeepKind[] = ['grotto', 'wreck', 'clam']
const rowsOf = (a: Site): Row[] =>
  a.id < 8
    ? MAIN.map((row) => (row[0] === 'whalefall' && a.id % 2 ? ['hole', ...row.slice(1)] as Row : row))
    : Math.max(a.rx, a.rz) < 40 // a skerry
      ? [['wreck', 1, 13, 10, true]]
      : [['reef', 1, -3.5, 9], [ISLET[a.id % 3], 1, -8, 8]]

// What a place holds, in its own frame: metres to the right (seaward), metres along the contour, turn
type Part = [kind: ThingKind, right: number, along: number, turn?: number]
const NAO: Part[] = [['carved', 5.5, 1.5, .5], ['strongbox', -1.5, -5.5, -.4], ['oyster', -5, 4], ['oyster', 2, 8], ['vent', -6.5, -1.5]]
const CANOA: Part[] = [['chest', 1.6, 2.6, .3], ['oyster', -3, -2], ['oyster', 3.5, -4.5], ['vent', -4, 3.5]]
const PLACES: Record<DeepKind, Part[]> = {
  reef: [['oyster', -3.5, -4], ['oyster', 3, -5.5], ['oyster', 4.5, 2.5], ['oyster', -2, 5.5], ['vent', 0, 0]],
  maze: [['chest', 0, 0, .8], ['oyster', -5, 5], ['oyster', 5.5, -4], ['ray', 4.5, 4.5], ['vent', -5.5, -4.5]],
  clam: [['clam', -2.6, -1.6], ['clam', 2.8, -.8, 2.2], ['clam', .2, 3, 4.1], ['vent', -4, 3.5]],
  grotto: [['airbell', 0, 0], ['carved', 2.8, 2.6, -.6], ['oyster', -3.6, 3], ['oyster', -2.6, -4.2]],
  wreck: NAO,
  ruin: [['conch', -9, -5], ['conch', 9.2, 0], ['conch', -9, 6], ['sungold', 0, 0], ['vent', 8.5, 8.5]],
  hole: [['carved', 2.6, 1, -1.2], ['vent', -2.8, -1], ['vent', -8.5, 0], ['ray', 0, 9.2], ['oyster', 3, -8.6], ['oyster', -4.5, -7.6]], // the first two at the bottom
  whalefall: [['carved', 1.8, 0, 1.4], ['vent', -5.5, 2], ['ray', 5.5, -4.5], ['oyster', -3, 7], ['oyster', 4, 6.5], ['oyster', -2.5, -7.5]],
}
const squadOf = (kind: DeepKind, n: number, site: number): Squad | undefined =>
  kind === 'wreck' ? (site === 0 && !n ? 'pair' : site >= 8 || n ? 'run' : 'watch')
    : kind === 'hole' || kind === 'whalefall' ? 'hoard'
      : kind === 'grotto' ? (n || site >= 8 ? 'den' : undefined)
        : kind === 'ruin' && n ? 'watch'
          : kind === 'reef' && (n === 1 || n === 3) ? 'run'
            : undefined

const spoke = (a: Site, th: number, d: number) => step(a, th, d)
/** Metres from the middle to the outermost land on a spoke, -1 for none */
function shore(a: Site, th: number) {
  const land = (d: number) => bare(spoke(a, th, d), a) >= 0
  let d = Math.max(a.rx, a.rz) * 1.4
  while (d > 0 && !land(d)) d -= 4
  if (d <= 0) return -1
  for (let e = d + 4; e > d; e -= .5) if (land(e)) return e
  return d
}
/** The first point seaward along a spoke at a depth, or `past` metres beyond the drop; null when it is no room for a ring of `r` */
function spot(a: Site, th: number, depth: number, r: number, past: number | null = null): (Point & { y: number }) | null {
  const from = shore(a, th), want = past === null ? depth : DROP
  if (from < 0) return null
  let d = from
  while (d < from + 120 && bare(spoke(a, th, d), a) > want) d += .5
  if (d >= from + 120) return null
  const p = spoke(a, th, d + (past ?? 0)), y = bare(p, a)
  if (Math.abs(ground(p, a) - y) > .01 || nearSite(p) !== a) return null // the pier or the temple stands here, or the ground is a neighbour's
  for (let k = 0; k < 8; k++) {
    const q = step(p, k / 8 * tau, r)
    if (ground(q, a) > (past === null ? -1.2 : DROP) || nearSite(q) !== a) return null
  }
  return { ...p, y }
}
function site(a: Site, kind: DeepKind, n: number, p: Point & { y: number }, r: number, out: number): DeepSite {
  const gx = bare({ x: p.x + 4, z: p.z }, a) - bare({ x: p.x - 4, z: p.z }, a),
    gz = bare({ x: p.x, z: p.z + 4 }, a) - bare({ x: p.x, z: p.z - 4 }, a),
    sea = Math.hypot(gx, gz) > .05 ? Math.atan2(-gx, gz) : out
  return { x: p.x, z: p.z, y: p.y, id: `${a.id}:${kind}:${n}`, site: a.id, kind, n, r, yaw: sea - tau / 4, squad: squadOf(kind, n, a.id) }
}
function furnish(a: Site, s: DeepSite): Thing[] {
  const canoa = s.kind === 'wreck' && (s.n === 1 || a.id >= 8), out: Thing[] = []
  for (const [k, [kind, right, along, turn = 0]] of (canoa ? CANOA : PLACES[s.kind]).entries()) {
    const p = step(step(s, s.yaw + tau / 4, right), s.yaw, along), bed = ground(p, a), y = s.kind === 'hole' ? holeFloor(p, s, bed) : bed
    if (y < -1.9) out.push({ x: p.x, z: p.z, id: `${s.id}/${k}`, place: s.id, kind, y, yaw: s.yaw + turn, open: 0, state: 'ready' })
  }
  return out
}

type Plan = { sites: DeepSite[]; things: Thing[]; rest: Generator<void> | null }
const plans = new Map<number, Plan>()
function* search(a: Site, plan: Plan): Generator<void> {
  const { sites, things } = plan
  if (a.id < 8)
    // The first thing a new diver meets: beside the landing, before the harbour shelf falls away
    for (let v = 0; v > -80; v -= .5) {
      const p = place(a.id, 14, v), y = ground(p, a)
      if (y > -3.5) continue
      sites.push(site(a, 'reef', LANDING_REEF, { ...p, y }, 9, 0))
      break
    }
  const rng = rand(7100 + a.id)
  for (const [kind, count, depth, r, plain] of rowsOf(a)) {
    const first = Math.floor(rng() * SPOKES), span = Math.floor(SPOKES / count)
    for (let n = 0; n < count; n++)
      for (let t = 0; t < span; t++) {
        const th = (((first + n * span + t) % SPOKES) + .5) / SPOKES * tau, p = spot(a, th, depth, r, plain ? depth : null)
        if (!p || sites.some((o) => dist(o, p) < SPACE)) continue
        sites.push(site(a, kind, n, p, r, th))
        break
      }
    yield
  }
  for (const s of sites) things.push(...furnish(a, s))
  yield
  const pick = rand(7300 + a.id)
  for (let k = 0; k < SPOKES; k += a.id < 8 ? 2 : 12) {
    const th = (k + pick()) / SPOKES * tau, depth = -2.5 - 9.5 * pick(), what = pick(), yaw = pick() * tau, p = spot(a, th, depth, 1.5)
    if (p && !sites.some((o) => dist(o, p) < 14) && !things.some((o) => dist(o, p) < 3))
      things.push({ x: p.x, z: p.z, id: `${a.id}/${k}`, place: '', kind: what < .58 ? 'oyster' : what < .74 ? 'chest' : what < .9 ? 'vent' : 'ray', y: p.y, yaw, open: 0, state: 'ready' })
    if (k % 24 === 22) yield
  }
}
/** One slice of the search for an island (a few ms); true once its places and finds are known. The rules call it once a tick */
export function deepStep(id: number) {
  let plan = plans.get(id)
  if (!plan) {
    plan = { sites: [], things: [], rest: null }
    plan.rest = search(islands[id], plan)
    plans.set(id, plan)
  }
  if (plan.rest?.next().done) plan.rest = null
  return !plan.rest
}
/** Every place under an island's water. Finishes the search in one go if the ticks have not got there yet */
export function deepSites(id: number): readonly DeepSite[] {
  while (!deepStep(id));
  return plans.get(id)!.sites
}
/** Every find as laid out, at places and between them; Deep.things holds the live ones */
export function deepThings(id: number): readonly Thing[] {
  while (!deepStep(id));
  return plans.get(id)!.things
}

// 0.18 free-roam patrols (SPEC section 8, SPEC-AMEND 6, 12, 29): pure spot rules, no three. simulation.ts fires them.
import { SPECIES, SQUADS } from './bestiary'
import { court } from './field'
import { campaign } from './missions'
import { markers, populateMap, type POI } from './places'
import { AL_CAP, expeditionAl } from './progression'
import { bare, clamp, dist, ground, islands, outpost, place, step, village, type Point } from './world'

export type Patrol = Point & { key: string; kind: 'inland' | 'shore'; squad: string; n: number }

// 0.25 level bands (free roam): an island starts at its expedition level by the landing and climbs LAND_SPAN levels to its far end,
// so the way inland is the way up and the next island starts where the middle of this one is
export const LAND_SPAN = 5
// floor: the story's level less one (journey.ts landFloor); the land rises to it and its far end stays at least three above
export function landBand(tier: 0 | 1 | 2 | 3, site: number, depth = 0, floor = 0): [lo: number, hi: number] {
  const base = Math.min(AL_CAP - 1, expeditionAl(tier, site, depth)), lo = Math.min(AL_CAP - 1, Math.max(base, floor))
  return [lo, Math.min(AL_CAP - 1, Math.max(base + LAND_SPAN, lo + 3))]
}
export function levelAt(tier: 0 | 1 | 2 | 3, site: number, depth: number, p: Point, floor = 0) {
  const [lo, hi] = landBand(tier, site, depth, floor), a = islands[site]
  // the power: ground grows faster than distance, and each level should get a fair share of it
  return Math.round(lo + (hi - lo) * clamp((dist(p, place(site, 0, 40)) - 25) / (a.rz * 1.7)) ** 1.7)
}

let camps: Point[] | undefined
// A site's own markers, kept apart: placement asks clear() thousands of times and the map holds thousands of pickups
const own: { at: number; list: POI[] }[] = []
function ownMarkers(site: number) {
  if (own[site]?.at !== markers.length) own[site] = { at: markers.length, list: markers.filter((m) => m.site === site) }
  return own[site].list
}
// A patrol keeps off the story: on land, 40 m from the landing, 25 m from every POI, watch, camp and village point of its site
// (a loot pickup is no story point and keeps `loot` metres: hundreds lie on an island, thick along the paths and the shore)
export function clear(site: number, p: Point, loot = 4) {
  populateMap()
  camps ??= campaign.flatMap((m) =>
    m.steps.filter((b) => b.kind === 'touch' && /logging camps|salt pans|terraces/.test(b.label)).flatMap((b) => b.points),
  )
  const far = (q: Point, r: number) => dist(p, q) >= r
  return (
    ground(p) > 0.2 &&
    far(place(site, 0, 40), 40) &&
    far(village(site), 25) &&
    camps.every((q) => far(q, 25)) &&
    ownMarkers(site).every((m) => far(m, m.kind === 'loot' ? loot : 25)) &&
    (site >= 6 || far(outpost(site, 0), 25) && far(outpost(site, 1), 25)) &&
    (site !== 7 || far(place(7, 0, 24), 25)) // found_77's Sentinels
  )
}
const wet = (p: Point) =>
  [1, 2.5, 5].some((r) => Array.from({ length: 16 }, (_, k) => step(p, (k / 16) * Math.PI * 2, r)).some((q) => bare(q) < -0.3))

const inland = new Map<number, Point | null>(),
  shore = new Map<number, Point | null>()
// The flattest court-like ground of the site that keeps clear of the story (court() with the clearance filter)
export function inlandSpot(site: number) {
  if (!inland.has(site)) {
    const p = court(site, (q) => clear(site, q))
    inland.set(site, clear(site, p) ? p : null)
  }
  return inland.get(site)!
}
// The first low bank beside water on rings 30-160 m around the landing (3 m by 48 bearings: 6 m by 16 left Guaní none clear)
export function shoreSpot(site: number) {
  if (!shore.has(site)) {
    let found: Point | null = null
    const c = place(site, 0, 40)
    for (let r = 30; r <= 160 && !found; r += 3)
      for (let k = 0; k < 48 && !found; k++) {
        const p = step(c, (k / 48) * Math.PI * 2, r),
          h = ground(p)
        if (h >= 0.4 && h <= 2.2 && wet(p) && clear(site, p)) found = p
      }
    shore.set(site, found)
  }
  return shore.get(site)!
}
const lists = new Map<string, Patrol[]>()
export function patrolsOf(site: number, tier: number): Patrol[] {
  const id = `${site}:${tier >= 1 ? 1 : 0}`
  if (!lists.has(id)) {
    const list: Patrol[] = [],
      a = inlandSpot(site),
      b = shoreSpot(site)
    // A squad row removed by a SPEC section 4 cut (alano, hog) falls back to the Escuadra
    const name = ['Dog pack', 'Sounder', tier >= 1 ? 'Escuadra mayor' : 'Escuadra'][site % 3],
      squad = SQUADS[name] ? name : 'Escuadra'
    if (a) list.push({ x: a.x, z: a.z, key: `patrol_${site}_inland`, kind: 'inland', squad, n: SQUADS[squad].length })
    if (b && SPECIES['American crocodile'])
      list.push({ x: b.x, z: b.z, key: `patrol_${site}_shore`, kind: 'shore', squad: 'American crocodile', n: 1 })
    lists.set(id, list)
  }
  return lists.get(id)!
}

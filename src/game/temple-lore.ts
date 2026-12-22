// 0.28 What the way to each temple says, the blessing at its mouth, and the landmarks that become named discoveries.
// No new save fields: discoveries are ids in found[], the blessing is the grove boon.
import { landmarks, type Landmark } from './flora-trails'
import { FOUND_MAX, xp } from './journey'
import { header, type POI } from './places'
import type { Simulation } from './simulation'
import { BOONS, BOON_SECONDS } from './wilds'
import { dist, islands, nearSite } from './world'

export const STELAE: readonly (readonly [string, string])[] = [
  ['Iri’s grandmothers cut this: walk in as a guest. The water below remembers who was polite.', 'A tally of the carried-off, one notch a name. The last notches are still sharp.'],
  ['The cliff was a woman who would not leave her canoe. Climb her gently.', 'Three fires were promised to the court below. Someone has been keeping two.'],
  ['When the rain stops here, it has gone underground to wait.', 'Leave the first guava on the stone. The second one you may keep.'],
  ['Singers go down in pairs, so that one can finish the song.', 'The flats were a road once. At low water, look for its edges.'],
  ['Count the bends of the river going in. It counts them going out.', 'We hid the seed baskets below the roots. The soldiers found only baskets.'],
  ['The sun is painted on the floor, so no one can carry it off.', 'What faces the doorway at noon is older than the doorway.'],
  ['The mountain sleeps on its side. Do not walk on its ear.', 'Black stone was red once, and ran. Step where the old ones stepped.'],
  ['Strangers built walls above our court. Our court did not notice.', 'Here the last watch stood, and the tide stood with them.'],
]
export function readStele(s: Simulation, o: POI) {
  s.talk([`${header(o.site)}|${STELAE[o.site][o.n]}`])
}
export function touchShrine(s: Simulation) {
  const boon = s.combat.boon
  if (boon && boon.until > s.time) return s.brief(`${boon.name} is still with you`)
  const [name, text, mods] = BOONS[Math.floor(Math.random() * BOONS.length)]
  s.combat.boon = { name, mods, until: s.time + BOON_SECONDS }
  s.brief(`Shrine blessing · ${name}: ${text} for ${BOON_SECONDS} s`)
}

const KIND = { stones: ['Standing Stones', 'Old Ring', 'Sleeping Stones'], tree: ['Bone Tree', 'Grandfather Snag', 'Lightning Tree'], flowers: ['Flower Ring', 'Bride’s Garden', 'Hummingbird Bed'], ridge: ['Turtle’s Back', 'Stone Spine', 'Long Ridge'] }
const WHO = ['Iri’s', 'the Heron’s', 'the Drummer’s', 'the Widow’s', 'the Twin', 'the Quiet', 'the Salt', 'the Moon’s']
export const markId = (m: Landmark, site: number) => `mark_${site}_${Math.round(m.x)}_${Math.round(m.z)}`
export function markName(m: Landmark) {
  const h = Math.abs(Math.round(m.x * 3 + m.z * 7)), who = WHO[h % WHO.length], what = KIND[m.kind][Math.floor(h / 8) % 3]
  return `${who[0].toUpperCase()}${who.slice(1)} ${what}`
}
// Wild sites share found[] (at most FOUND_MAX in a save): landmarks stop short of it
export const MARKS_KEPT = 240

/** Call once a tick above ground: a landmark walked up to is named, once */
export function discoverLandmarks(s: Simulation) {
  const j = s.j
  if (s.below || s.inBattle) return
  const a = nearSite(j)
  if (dist(j, a) > Math.max(a.rx, a.rz) * 1.2) return
  for (const m of landmarks(islands[a.id])) {
    if (dist(j, m) > 9) continue
    const id = markId(m, a.id)
    if (j.found.includes(id) || j.found.length >= FOUND_MAX || j.found.filter((f) => f.startsWith('mark_')).length >= MARKS_KEPT) return
    j.found.push(id)
    xp(j, 15)
    s.brief(`Discovered · ${markName(m)}`)
    s.persist()
    return
  }
}

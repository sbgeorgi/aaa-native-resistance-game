import { elders, eldersAt, foesOfTheFleet } from './catalog'
import { iri, toaro, sairo } from './missions'
import {
  caveFloor,
  digSite,
  dist,
  ground,
  islands,
  mains,
  outpost,
  place,
  rand,
  road,
  temple,
  type Point,
  type Site,
} from './world'
export type PoiType =
  | 'market'
  | 'fire'
  | 'cache'
  | 'guide'
  | 'chief'
  | 'courts'
  | 'pier'
  | 'door'
  | 'loot'
  | 'relic'
  | 'flotilla'
  | 'animal'
  | 'ruin'
  | 'outpost'
  | 'echo'
  | 'song'
  | 'bounty'
  | 'vessel'
  | 'inscription'
  | 'exit'
  | 'sideReturn'
export type POI = Point & {
  id: string
  site: number
  kind: PoiType
  name: string
  n: number
  y: number
  flag: string
}
export const markers: POI[] = []
const ids = new Set<string>()
// A ship ties up beside the deck: pier half-width + hull half-beam + 0.4 (canoe 2.5, launch 3.4, caravel 8.5, galleon at 1.26x scale 10.2)
export const berth = (type: number) => (type >= 5 ? 10.2 : type === 4 ? 8.5 : type === 3 ? 3.4 : 2.5)
export const dockPoint = (i: number) => place(i, 4.5, -11)
export const wildCache = (i: number) => place(i, 0, islands[i].rz * 0.57)
export const chiefPoints = [
  toaro,
  place(1, -7, 24),
  place(2, -8, 27),
  place(3, -8, 26),
  place(4, -8, 27),
  place(5, -8, 27),
  place(3, 8, 31),
  place(0, 13, 27),
]
export const campfire = (id: number) => place(id, -3.34, 32.7)
export const market = (id: number) => place(id, 8, 25)
export const header = (id: number) =>
  [
    'Chamber of Dawn',
    'Hall of Rain',
    'Root Sanctuary',
    'Sunken Choir',
    'Salt Archive',
    'Star Temple',
    'Heart of Ash',
    'Captive Zemí Vault',
  ][id]
export const catches = ['guava', 'leaf', 'cord', 'wood', 'yuca', 'shell', 'jade', 'conch', 'pearl']
export function addPOI(p: Point, site: number, kind: PoiType, name: string, n = 0, flag = '') {
  let id = `${kind}_${site}_${Math.round(p.x)}_${Math.round(p.z)}` // coordinates, so adding a POI never shifts saved ids
  while (ids.has(id)) id += 'b' // two pickups on one rounded spot
  ids.add(id)
  markers.push({
    ...p,
    id,
    site,
    kind,
    name,
    n,
    y: ground(p, islands[site]),
    flag,
  })
}
// 0.26 Pickups grow with the land: scattered over it, thicker by the paths (main islands) and along the shore
function pickups(a: Site, rng: () => number) {
  const i = a.id, main = i < 8, n = Math.round((Math.PI * a.rx * a.rz) / (main ? 1300 : 2000)), t = temple(i), inland = t.z - a.z + a.rz
  const one = <T>(list: T[]) => list[Math.floor(rng() * list.length)]
  let j = 0
  const sow = (want: number, at: () => [x: number, v: number], fits: (x: number, v: number, y: number) => boolean, what: () => string) => {
    for (let tries = 0, got = 0; got < want && tries < want * 40; tries++) {
      const [x, v] = at(), p = place(i, x, v), y = ground(p, a)
      if (y < 0.2 || (main && (Math.abs(x) < 7 || dist(p, t) < 12)) || !fits(x, v, y)) continue
      addPOI(p, i, 'loot', what(), j++)
      got++
    }
  }
  const paths = main ? Math.round(n / 6) : 0, shore = Math.round(n / (main ? 6 : 3))
  sow(n - paths - shore, () => [(rng() - 0.5) * a.rx * 1.61, (rng() * 0.97 + 0.019) * a.rz * 1.61], () => true, () => {
    const item = one(catches), third = j % 3 === 0
    return third && i === 6 ? 'shard' : third && i === 4 ? 'pearl' : third && i === 3 ? 'jade' : item
  })
  sow(paths, () => [(rng() - 0.5) * 180, 30 + rng() * (inland - 30)], (x, v) => {
    const d = road(a, x, v - a.rz)
    return d > 2 && d < 14
  }, () => one(['guava', 'leaf', 'yuca', 'wood']))
  sow(shore, () => [(rng() - 0.5) * a.rx * 2, rng() * a.rz * 2], (_x, _v, y) => y < 2.6, () => one(['shell', 'shell', 'conch', 'wood', 'cord']))
}
export const ECHOES = 12, SONGS = 10 // how many echoes and fisher songs the map holds
let ready = false
export function populateMap() {
  if (ready) return
  ready = true
  const rng = rand(3123)
  addPOI(iri, 0, 'guide', 'Elder Iri')
  addPOI(sairo, 0, 'guide', 'Sairo', 1)
  addPOI(place(0, 2.8, 3), 0, 'guide', 'Liani', 2)
  elders.forEach(([name], i) => addPOI(chiefPoints[i], eldersAt[i], 'chief', name, i))
  for (const a of mains) {
    const i = a.id
    addPOI(campfire(i), i, 'fire', 'Rest by the fire')
    addPOI(place(i, -6, 32), i, 'cache', 'Village vault')
    addPOI(market(i), i, 'market', 'Harbor market')
    addPOI(dockPoint(i), i, 'pier', 'Board a vessel')
    addPOI(digSite(i), i, 'door', header(i))
    if (i === 1 || i === 2)
      addPOI(
        temple(i),
        i,
        'courts',
        i === 1 ? 'Cliff Court' : 'Rain Court',
        i,
        i === 1 ? 'court_cayama' : 'court_maruva',
      )
    for (const b of [0, 1]) {
      const n = 2 * i + b
      if (i < 6) addPOI(outpost(i, b), i, 'outpost', (b ? 'East' : 'West') + ' watch', n, `outpost_${n}_free`)
      addPOI(
        place(i, (b ? -0.41 : 0.4) * a.rx, a.rz * 1.58),
        i,
        'relic',
        'Return a stolen zemí',
        n,
        `zemi_returned_${n}`,
      )
      if (n < ECHOES) addPOI(place(i, b ? -55 : 18, b ? 57 : 97), i, 'echo', 'Listen to the echo', n, `echo_${n}`)
      if (n < SONGS)
        addPOI(place(i, b ? -11 : 47, b ? 16 : 39), i, 'song', 'Recover a fisher song', n, `song_${n}`)
    }
    if (i < 6) addPOI(place(i, a.rx * 0.6, -104), i, 'bounty', foesOfTheFleet[i], i, `bounty_${i}`)
    pickups(a, rng)
    for (let k = 0; k < 7; k++)
      addPOI(
        place(i, (k % 2 ? 1 : -1) * (6 + Math.floor(k / 2) * 3), 18 + k * 3.61),
        i,
        'loot',
        i === 6 ? 'shard' : catches[k % 5],
        k + 100,
      )
    addPOI(place(i, -8, 18), i, 'animal', 'Iguana', 1)
    addPOI(place(i, 9, 14), i, 'animal', 'Macaw', 0)
    addPOI(place(i, -16, -10), i, 'animal', 'ReefTurtle', 2)
  }
  for (let i = 8; i < 26; i++) {
    addPOI(wildCache(i), i, 'flotilla', 'Lost flotilla cargo', i - 8, `cargo_${i - 8}`)
    pickups(islands[i], rng)
    if (i === 11 || i === 25)
      addPOI(place(i, 8, 48), i, 'animal', i === 11 ? 'Sunbird' : 'Dreamray', i === 11 ? 6 : 5)
  }
  addPOI(place(2, -32, 71), 2, 'animal', 'MistHeron', 3)
  addPOI(place(4, 31, -17), 4, 'animal', 'LaughingRay', 4)
}
export const traps = [
  { x: 0, z: -8, r: 2.85, offset: 0 },
  { x: -3, z: -16, r: 3.7, offset: 1.1 },
  { x: 3, z: -23, r: 3.7, offset: 2.3 },
  { x: -1, z: -33, r: 3.25, offset: 0.4 },
  { x: 2, z: -41, r: 2.95, offset: 1.5 },
]
export const trapAt = (n: number, t: number, site: number) => {
  const v = traps[n]
  if (site < 1) return v
  return {
    ...v,
    x: v.x * (site % 2 === 0 ? -1 : 0.88) + Math.sin(0.91 * t + v.offset + site) * ((site % 3) + 1) * 0.96,
    r: v.r * (site === 5 ? 0.89 : 0.98),
  }
}
export const trapCycle = (n: number, t: number, site: number) =>
  (t * (0.93 + site * 0.038) + traps[n].offset) % 3.5
export function cavePoints(site: number): POI[] {
  return [
    { kind: 'exit', name: 'Return to the surface', x: 0, z: 5, n: 0, flag: '' },
    { kind: 'inscription', name: 'Read the carved panel', x: -5, z: -6, n: 0, flag: '' },
    { kind: 'inscription', name: 'Study the footprints', x: 5, z: -27, n: 1, flag: '' },
    { kind: 'ruin', name: 'Align the sun disc', x: 0, z: -51, n: site, flag: `ruin_${site}` },
  ].map((p, n) => ({ ...p, id: `tomb_${site}_${n}`, site, y: caveFloor(p) }) as POI)
}
export const inscriptions = [
  [
    'The ceiling is stained with hearth smoke. Where the stone is polished smooth, hundreds of fingers have traced a spiral beginning at the center.',
    'Pairs of footmarks climb toward the altar. One set grows steadily larger. A child came back here, year after year.',
  ],
  [
    'Shallow lines trace the grain of timber. Beneath them, three canoes share a single curved horizon.',
    'The marks describe a shoreline before the waterfall changed course. Each gap is wide enough to admit a canoe.',
  ],
  [
    'A piece of cotton is caught in a notch, still red at its heart. The notch fits the end of a loom.',
    'These are impressions of leaves, not feet. The makers laid them on the wet plaster and waited for it to set.',
  ],
  [
    'Five terraces in miniature. A limestone channel carries drops of water into each basin in turn.',
    'Different sizes of hollow in the stone sound different notes under your palm. A choir, built into the ground.',
  ],
  [
    'Salt has crystallized in the letters of a much later inscription. Someone has been counting the days.',
    'The rows look like tracks until you stand back. They follow the seven brightest stars above the lagoon.',
  ],
  [
    'Three arcs of punched dots. Oyaní was right. The ceiling is a second sky.',
    'The lines run from the highland springs to the sea. They were here before the chains.',
  ],
  [
    'A dark layer of ash cuts through the painted wall. On top, the same scene has been painted again.',
    'Mother and daughter. Their hands overlap at the edge of the chamber.',
  ],
  [
    'Under the iron mounts, chisel marks run in both directions. The stone-carvers worked in pairs.',
    'A new mark, cut with a broken link. The same sun as the one on your wrist.',
  ],
]
export const echoes = [
  'Row when the swell lifts you. Let the sea do half the work.',
  'We painted every door before the rain. In the morning, only the blue remained.',
  'The wind taught my son to whistle before I did.',
  'Never call a boat unsinkable. Give her a name worth swimming for.',
  'My grandmother could hear the sun set. I think she was listening for the frogs.',
  'That year every pot in our house held a cutting. The forest came back.',
  'She never knew what the words meant, but she knew every note.',
  'Six brothers made these steps. The seventh brought lunch.',
  'When I came home, even the salt smelled sweet.',
  'Clouds at the edge of the moon. A good night for a bad story.',
  'I have known every spring in these hills. That one was my first.',
  'When she looked at the sky, the sky looked back.',
]

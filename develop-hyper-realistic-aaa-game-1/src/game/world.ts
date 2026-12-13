import relief from './relief.json'
export type Point = { x: number; z: number }
export type Vessel = Point & {
  kind: 'canoe' | 'caravel' | 'launch'
  yaw: number
  taken: boolean
  landing?: number
  site?: number
}
export type Quality = 'Auto' | 'Performance' | 'High'
export type Gear = 'bow' | 'charm' | 'club'
export type ItemId = Gear | 'guava' | 'cord' | 'sunstone'
export type Pack = Record<ItemId, number>
export interface Settings {
  sound: boolean
  volume: number
  sensitivity: number
  quality: Quality
  invert: boolean
  hints: boolean
  monitor: boolean
  targetFps: number
}
export const defaults: Settings = {
  sound: false,
  volume: 65,
  sensitivity: 50,
  quality: 'Auto',
  invert: false,
  hints: true,
  monitor: false,
  targetFps: 60,
}
export type Pin = { site: number; kind: 'town' | 'shrine' | 'pier' }
export interface Journey extends Point {
  yaw: number
  hp: number
  aboard: number
  boats: Vessel[]
  defeated: number[]
  shrines: boolean[]
  wildPin: number | null
  pin: Pin | null
  finished: boolean
  home: number
  gear: Gear
  pack: Pack
  cache: Pack
  visited: number[]
  elders: number[]
  spirit: boolean
  tracked: string
  claimed: string[]
  playtime: number
  flags: string[]
  templeStage: number
  templeGlyphs: number
  gathered: number
  savedAt: number
}

export const tau = Math.PI * 2
export const clamp = (t: number, a = 0, b = 1) => Math.min(Math.max(t, a), b)
export const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.z - a.z)
export const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z)
export const offset = (p: Point, d: number, yaw: number) => ({
  x: p.x + Math.sin(yaw) * d,
  z: p.z - Math.cos(yaw) * d,
})
export const rand = (seed: number) => () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed / 4294967296
}

export const towns = [
  {
    name: 'Aroa',
    title: 'The Amber Harbor',
    x: -52,
    z: 88,
    angle: 0,
    waves: [3, 3],
    temple: [28, -24],
    dock: 8,
    elder: 'Iri',
    story:
      'Amana grew up among these palms. Now her neighbors hold the beach to keep the expedition from taking their families captive.',
    advice:
      'They have come to take us in chains. Stay close to the shore, Amana. We will hold the path with you.',
    after: 'The tide is ours again. Take a canoe from the pier, or swim to their ship and take the helm.',
    homes: [
      [45, 12, 1.97, 0.96],
      [33, 17, 2.45, 1.17],
      [29, 5, 1.46, 0.94],
      [33, -5, 1, 0.91],
      [46, -12, -0.54, 1.05],
      [43, 27, 2.4, 0.95],
    ],
    stall: [43, 0.4, 1.3],
    fire: [39, 6],
  },
  {
    name: 'Cayama',
    title: 'The Eastern Cliffs',
    x: 191,
    z: -85,
    angle: 2.66,
    waves: [3, 4],
    temple: [28, 20],
    dock: -13,
    elder: 'Arani',
    story:
      'Home of the island boatbuilders. Their swift outriggers carry word of the invasion from coast to coast.',
    advice:
      'We sheltered the children in the hills. I can see more red sails beyond the point. Be ready for another landing.',
    after: 'You gave our boats a safe harbor. A sun stone waits in the old court above the village.',
    homes: [
      [45, 21, 1.9, 1.2],
      [43, 7, 2.1, 0.88],
      [31, -3, 1.53, 1.16],
      [44, -14, -0.46, 0.93],
      [29, -19, 0.55, 0.87],
      [38, -29, 0.43, 0.86],
    ],
    stall: [40, -6, 1.91],
    fire: [51, -3],
  },
  {
    name: 'Itabo',
    title: 'Valley of the Sun',
    x: -106,
    z: -178,
    angle: 0.78,
    waves: [4, 5],
    temple: [36, -19],
    dock: 16,
    elder: 'Tona',
    story:
      'The old stone terraces overlook Itabo. The keepers of the sun stones have gathered here to resist the largest landing.',
    advice:
      'Listen to the surf. The closer they come, the stronger your sunburst. We can turn them back together.',
    after: 'Our people will remember this day. The court above the beach still shines for you, Amana.',
    homes: [
      [28, 3, 0.98, 1.19],
      [42, 4, 1.3, 0.9],
      [32, 19, 2.11, 1.04],
      [44, 22, 2.8, 0.95],
      [50, -18, 0.06, 0.84],
      [25, 30, 2.65, 0.78],
    ],
    stall: [46, 12, 1.82],
    fire: [36, 11],
  },
]

// Araya's three ports form a second island chain beyond Tideborn's original waters.
towns.push(
  {
    ...towns[0],
    name: 'Aroa',
    title: 'The Amber Harbor',
    x: -326,
    z: 188,
    angle: -0.84,
    elder: 'Iri',
    temple: [24, -19],
    dock: -12,
    waves: [3, 4],
    fire: [38, 8],
    story:
      'Aroa is the western crossing: a harbor of sailmakers, fishers, and families who shelter travelers from the open sea.',
    advice: 'Every canoe in this harbor carries a family. Keep the western crossing open.',
    after: 'The harbor lights are burning again. Our doors are open to every island.',
    homes: [...towns[0].homes, [18, 30, 1.3, 1], [24, -32, 2.3, 1.2], [12, 17, 0.8, 1.1], [36, 38, 2.7, 1]],
  },
  {
    ...towns[1],
    name: 'Maruva',
    title: 'The Rainwood Reach',
    x: -340,
    z: -95,
    angle: 0.63,
    elder: 'Nima',
    temple: [21, 23],
    dock: 12,
    waves: [4, 4],
    fire: [41, 3],
    story:
      'Between rain-dark hills and sheltered shallows, weavers keep the western villages supplied with cordage and nets.',
    advice: 'The paths are narrow, but our welcome is wide. Help us send the expedition back to sea.',
    after: 'The Rainwood routes are safe. Listen for the birds returning to the canopy.',
    homes: [...towns[1].homes, [11, 37, 1.7, 1.15], [17, -21, 0.4, 0.95], [32, -38, 0.7, 1.2]],
  },
  {
    ...towns[2],
    name: 'Itana',
    title: 'The Last Sun Court',
    x: 170,
    z: 207,
    angle: -2.12,
    elder: 'Oyaní',
    temple: [26, -22],
    dock: 9,
    waves: [4, 5],
    fire: [40, 9],
    story:
      'Beyond the southern reefs, the smallest sun court watches the widest horizon. Its keepers have waited a long time for an ally.',
    advice: 'Eight islands share one tide. Bring our people together, and no fleet will divide us.',
    after: 'From Aroa to Itana, the water carries good news again.',
    homes: [...towns[2].homes, [19, 25, 2.6, 1], [23, -33, 1.2, 1.1], [42, -28, 0.5, 0.92]],
  },
)

// A compressed 2.4 km sailing chart, with authored shores and sampled mainland relief.
Object.assign(towns[0], { name: 'Aroa', title: 'The Amber Harbor', elder: 'Iri', x: -15, z: 62,
  advice: 'The tide remembers what people forget. Come closer, Amana. There is something you should know.' })
Object.assign(towns[1], { x: 585, z: 345 })
Object.assign(towns[2], { x: 62, z: 760, elder: 'Tona' })
Object.assign(towns[3], { name: 'Guaní', title: 'The Pearl Atoll', elder: 'Keru', x: -560, z: 422,
  story: 'Shallow pearl beds and salt flats shelter the navigators of Guaní. The Salt Baron has taken their water routes.',
  advice: "Stars don't lie. Charts do. Help us light the harbor again.", after: 'The pearl boats are coming home.' })
Object.assign(towns[4], { x: -708, z: -256 })
Object.assign(towns[5], { x: -235, z: -750, elder: 'Oyaní', title: 'The Star Court',
  advice: 'Read the stone. It was written for you.', after: 'The stone remembers the names of everyone you brought home.' })
towns.push(
  { ...towns[4], name: 'Ceniza', title: 'The Isle of Ash', elder: 'Oramí', x: 590, z: -786, angle: 1.27,
    waves: [4, 5], story: 'Dark volcanic ridges encircle a silent caldera. Here, the caged storm has left an echo.',
    advice: 'Something is holding the sea’s breath. The answers lie beyond this ash.', after: 'At last, the rain returns.' },
  { ...towns[1], name: 'Sola', title: 'Fuerte Hierro', elder: 'Toaro', x: 960, z: -170, angle: -1.64, waves: [4, 5],
    story: 'The governor’s fortress rises above the old stone-carvers’ court. Eight islands have carried you here.',
    advice: 'One fire is a camp. Eight fires is a people.', after: 'No fleet will divide these shores again.' },
)
export const captains = ['Captain Vela', 'The Red Corsair', 'Capitán Herrera', 'The Salt Baron', 'The Ash Warden', 'Fray Toribio', 'Captain Mateo Ibarra', 'Governor Valderrama']
const harbor = towns[0]
for (const u of [-35, -23, -11, 1, 13, 25])
  for (const v of [-31, -19, -7, 7, 19, 31]) {
    if (
      Math.hypot(u - harbor.temple[0], v - harbor.temple[1]) < 14 ||
      harbor.homes.some((h) => Math.hypot(u - h[0], v - h[1]) < 8)
    )
      continue
    harbor.homes.push([
      u,
      v,
      v > 0 ? Math.PI + Math.sin(u) * 0.13 : Math.sin(u) * 0.16,
      0.82 + 0.12 * Math.cos(u * v),
    ])
  }

// Town plans use a local coast with the sea to the east. These two transforms
// also place the landmarks and the player's heading on the live chart.
export function world(site: number, u: number, v: number): Point {
  const { x, z, angle } = towns[site],
    ca = Math.cos(angle),
    sa = Math.sin(angle)
  return { x: x + u * ca - v * sa, z: z + u * sa + v * ca }
}
export function local(site: number, p: Point): Point {
  const { x, z, angle } = towns[site],
    ca = Math.cos(angle),
    sa = Math.sin(angle)
  return { x: (p.x - x) * ca + (p.z - z) * sa, z: (p.z - z) * ca - (p.x - x) * sa }
}
export function nearest(p: Point) {
  let closest = 0
  for (let i = 1; i < towns.length; i++) if (distance(p, towns[i]) < distance(p, towns[closest])) closest = i
  return closest
}
export const total = (i: number) => towns[i].waves[0] + towns[i].waves[1]
export const isFree = (save: Journey, i: number) => save.defeated[i] >= total(i)
export const freed = (save: Journey) => towns.filter((_, i) => isFree(save, i)).length
export const maxHp = (save: Journey) => 100 + 20 * save.shrines.filter(Boolean).length + (save.flags?.includes('path-endurance') ? 20 : 0)
export function pinPosition({ kind, site }: Pin) {
  const { temple, dock } = towns[site]
  return kind === 'shrine'
    ? world(site, temple[0], temple[1] + 1)
    : kind === 'pier'
      ? world(site, 69, dock)
      : world(site, 58, 0)
}
export const raceGates = [[110,-4],[152,48],[98,76],[78,13]].map(([u,v])=>world(0,u,v))
export const raceIndex=(s:Journey)=>raceGates.filter((_,i)=>s.flags.includes(`reef-gate:${i}`)).length
export function newJourney(): Journey {
  return {
    ...world(0, 54, 24),
    yaw: 0.112,
    hp: 100,
    home: 0,
    aboard: -1,
    defeated: towns.map(() => 0),
    shrines: towns.map(() => false),
    wildPin: null,
    pin: null,
    finished: false,
    gear: 'charm',
    pack: { bow: 1, charm: 1, club: 1, guava: 3, cord: 5, sunstone: 0 },
    cache: { bow: 0, charm: 0, club: 0, guava: 2, cord: 0, sunstone: 0 },
    visited: [0],
    elders: [],
    spirit: false,
    tracked: 'rising-tide',
    claimed: [],
    playtime: 0,
    flags: [],
    templeStage: 0,
    templeGlyphs: 0,
    gathered: 0,
    savedAt: 0,
    boats: towns.flatMap(({ dock, angle }, i): Vessel[] => [
      { ...world(i, 74, dock + 4.61), kind: 'canoe', yaw: angle + 1.506, taken: false },
      { ...world(i, 71.5, dock - 4.55), kind: 'canoe', yaw: angle + 0.53, taken: false },
      { ...world(i, 90, -25), kind: 'caravel', yaw: angle - 2.25, taken: false },
    ]),
  }
}

export const progressKey = 'tideborn:sovereign:journey:3'
export const settingsKey = 'tideborn:sovereign:settings:3'
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}
export function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    if (key === progressKey && typeof window !== 'undefined') window.dispatchEvent(new Event('tideborn:checkpoint'))
  } catch {
    /* Private browsing can disable storage. */
  }
}

export function radius(site: number, a: number) {
  const reach = [12, 14, 11, 10, 15, 12, 16, 13][site]
  const wild =
    60 +
    (site === 3 ? 10 : 0) +
    reach * Math.sin(a * 2 + site * 1.84) +
    8.1 * Math.sin(3 * a + site * 2.7) +
    3.7 * Math.sin(a * 7 + 2 * site) +
    1.9 * Math.cos(a * 13 + 1.64)
  return mix(67.2 + Math.sin(9 * a) * 0.82, wild, smooth((1 - Math.cos(a) - 0.08) * 4.6))
}
export const beach = (site: number, x: number, z: number) =>
  radius(site, Math.atan2(z, x)) - Math.sqrt(x * x + z * z)

const hash = (x: number, z: number) => {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return n - Math.floor(n)
}
export function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = smooth(x - i),
    v = smooth(z - j)
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v)
}

const ranges = relief.map(r => [Math.min(...r.heights), Math.max(...r.heights)])
function sampledRelief(site: number, u: number, v: number) {
  const h = relief[site].heights, x=clamp((u+80)/160)*31.999, z=clamp((v+80)/160)*31.999
  const i=Math.floor(x), j=Math.floor(z), k=j*33+i
  const e=mix(mix(h[k],h[k+1],x-i),mix(h[k+33],h[k+34],x-i),z-j)
  return (e-ranges[site][0]) / Math.max(1,ranges[site][1]-ranges[site][0])
}
export function elevation(site: number, u: number, v: number) {
  const d = beach(site, u, v)
  const x = u + site * 51,
    z = v - site * 87
  const swell = noise(x * 0.097, z * 0.097) - 0.5,
    grain = noise(x * 0.39, z * 0.39) - 0.5
  const sand =
    Math.min(2.37, d * 0.155 + smooth(d / 12) * 0.58) + (0.24 * swell + 0.095 * grain) * clamp(d * 0.27)
  if (d < 0) return d * 0.294
  const [tu, tv] = towns[site].temple
  const terrace = smooth(Math.max(Math.abs(u - tu) - 8, Math.abs(v - tv - 2) - 11) / 5)
  const cliff = smooth((27 - u) / 33 + Math.max(0, Math.abs(v) - 31) * 0.021)
  const hills =
    (6 + 52 * sampledRelief(site,u,v) + 9 * noise(x * 0.033, z * 0.035) + 5 * swell + 2 * grain) * smooth((d - 1.5) / 34)
  const overlook = site === 0 ? 2.6 * smooth(1 - Math.hypot((u - 52) / 11, (v - 26) / 13)) : 0
  let surface = sand + hills * cliff + overlook
  if (site === 0) {
    const quarter = smooth((d - 4) / 12) * (1 - smooth((Math.abs(v) - 33) / 13))
    surface = mix(surface, 2.38 + smooth((33 - u) / 72) * 5.2 + grain * 0.14, quarter)
  }
  return mix(2.4, surface, terrace)
}

export type Action = 'cast' | 'interact' | 'jump' | 'sun' | 'dodge'
export type EventKind = 'pause' | 'map' | 'lost' | 'victory' | 'cache' | 'dialogue' | 'temple' | 'race' | 'parley'
export interface Cue {
  name: string
  text: string
  type: 'talk' | 'notice' | 'chapter'
}
export interface Hud {
  fps: number
  site: number
  ocean: boolean
  health: number
  max: number
  ready: number
  wave: number
  remaining: number
  secured: number
  prompt: string
  cue: Cue | null
  yaw: number
  boat?: Vessel['kind']
  target: string
  range: number
  angle: number
  danger: number
  swim: boolean
  inRange: boolean
  threats: { x: number; y: number; hp: number; warn: boolean }[]
}

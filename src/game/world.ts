import relief from './relief.json'

export type Point = { x: number; z: number }
export type Site = Point & {
  id: number
  name: string
  epithet: string
  rx: number
  rz: number
  peak: number
  profile: Uint8Array | null
  source: string
  description: string
  image: string
}
export const tau = Math.PI * 2
// 0.26: the tables below keep the first map's metres; these factors make the world. Every main island is twice as wide and as long, so it
// has four times the ground; centres move apart by SPREAD, which leaves the water between two islands about as wide as it was.
// Harbour, village and story points are metres from the landing (place()), so they stay where they were on their shore.
const MAIN = 2, PEAK = 1.2, WILD = 1.6, SPREAD = 1.65
export const LIMIT = 2200
export const EXTENT = 4500 // metres across the chart (Atlas, minimap, cartography.cjs)
export const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.z - a.z)
export const angle = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z)
export const delta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
export function step(p: Point, yaw: number, d: number): Point {
  return { x: p.x + Math.sin(yaw) * d, z: p.z - Math.cos(yaw) * d }
}
export function rand(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
function hash(x: number, z: number) {
  let h = Math.imul(x, 19349663) ^ Math.imul(z, 73856093)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
export function noise(x: number, z: number) {
  const a = Math.floor(x),
    b = Math.floor(z),
    u = smooth(0, 1, x - a),
    v = smooth(0, 1, z - b)
  return mix(mix(hash(a, b), hash(a + 1, b), u), mix(hash(a, b + 1), hash(a + 1, b + 1), u), v)
}

const locations: [string, number, number, number, number, number, string, string, string][] = [
  [
    'Aroa',
    0,
    48,
    209,
    190,
    86,
    'The Amber Harbor',
    'Three generations of harbor pilots have kept the reef passage open. On the first morning of the catch, every family sends a boat.',
    '/scenes/aroa.jpg',
  ],
  [
    'Cayama',
    584,
    400,
    186,
    173,
    117,
    'The Eastern Cliffs',
    'Builders split guayacán above a cove hidden by falling water. Their boats carry no two identical marks.',
    '/art/eastern-cliffs.jpg',
  ],
  [
    'Maruva',
    -687,
    -376,
    213,
    177,
    96,
    'The Rainwood Reach',
    'Dye from these wet forests colors sails across the crossing. Look for the tracks of a bird walking backwards.',
    '/art/aroa-harbor.jpg',
  ],
  [
    'Itabo',
    -45,
    798,
    211,
    163,
    83,
    'Valley of the Sun',
    'The terraces lead down to a drowned court. Reef singers know the passage by the sound of the current.',
    '/scenes/itabo.jpg',
  ],
  [
    'Guaní',
    -696,
    341,
    162,
    145,
    29,
    'The Turquoise Atoll',
    'A winter home for rays and navigators. Salt pools become mirrors on the stillest nights.',
    '/art/eastern-cliffs.jpg',
  ],
  [
    'Itana',
    -245,
    -753,
    199,
    173,
    149,
    'The Miststone Highlands',
    'Water has hollowed out the heart of the mountains. Three star-stones mark the entrance to a temple beneath the ridge.',
    '/scenes/itana.jpg',
  ],
  [
    'Ceniza',
    526,
    -846,
    204,
    180,
    161,
    'The Isle of Ash',
    'No fleet sails here. Warm water rises in the caldera and sometimes it speaks in a familiar voice.',
    '/scenes/ceniza.jpg',
  ],
  [
    'Sola',
    917,
    -195,
    176,
    173,
    69,
    'The Iron Bastion',
    'The stone-carvers called it Sola. On the Crown’s charts a coral fortress has swallowed its name.',
    '/art/sun-court.jpg',
  ],
]
const wild: [string, number, number, number, number, number][] = [
  ['Twin Sisters', -119, -304, 77, 55, 78],
  ['Crescent Rock', 184, -313, 70, 53, 76],
  ['Emerald Key', 412, -128, 56, 65, 49],
  ['Birdsong', 108, -591, 93, 87, 88],
  ['Brine', 636, -352, 66, 95, 64],
  ['The Needle', -405, -121, 49, 62, 93],
  ['Northwind', -747, -954, 118, 114, 144],
  ['Cloudbreak', 961, -784, 146, 139, 126],
  ['The Sentinel', 1036, 418, 110, 151, 152],
  ['Wreck Shoal', -235, 477, 70, 72, 33],
  ['West Lantern', -594, 838, 99, 108, 98],
  ['South Lantern', 174, 1110, 74, 79, 63],
  ['Mangrove Cay', 229, 424, 72, 62, 30],
  ['Iron Crag', -1114, -229, 104, 117, 96],
  ['Jade Atoll', -969, 967, 135, 129, 64],
  ['Mist', -350, 152, 74, 70, 35],
  ['Far Cliff', 742, 960, 124, 159, 150],
  ['Lost Orchard', -336, -405, 53, 59, 54],
]
export const islands: Site[] = locations.map(
  ([name, x, z, rx, rz, peak, epithet, description, image], id) => ({
    name,
    id,
    x: x * SPREAD,
    z: z * SPREAD,
    rx: rx * MAIN,
    rz: rz * MAIN,
    peak: peak * PEAK,
    epithet,
    description,
    image,
    source: relief[id].source,
    profile: Uint8Array.from(atob(relief[id].dem), (v) => v.charCodeAt(0)),
  }),
)
for (const [name, x, z, rx, rz, peak] of wild)
  islands.push({
    name,
    id: islands.length,
    x: x * SPREAD,
    z: z * SPREAD,
    rx: rx * WILD,
    rz: rz * WILD,
    peak: peak * PEAK,
    epithet: 'Wild island',
    description: 'A cache from the lost flotilla lies somewhere above the tide line.',
    image: '/art/aroa-harbor.jpg',
    source: 'Outer isles',
    profile: null,
  })
for (const [x, z] of [
  [-1015, 215],
  [-474, 556],
  [-54, -447],
  [376, -454],
  [-1154, -707],
  [856, 77],
  [810, 635],
  [370, 775],
  [76, -993],
  [-214, 1105],
  [-924, 648],
  [276, 160],
])
  islands.push({
    name: 'Skerry',
    id: islands.length,
    x: x * SPREAD,
    z: z * SPREAD,
    rx: 18 + hash(x, z) * 20,
    rz: 17 + hash(z, x) * 20,
    peak: 11 + hash(x, x) * 16,
    epithet: 'Sea rock',
    image: '',
    description: '',
    source: '',
    profile: null,
  })
export const mains = islands.slice(0, 8)
export const zone = (p: Point) =>
  p.z > 415 * SPREAD
    ? 'Southern Reefs'
    : p.z < -441 * SPREAD
      ? 'Outer Trench'
      : p.x < -217 * SPREAD
        ? 'Western Crossing'
        : 'Windward Passage'
export const place = (id: number, u = 0, v = 0): Point => ({
  x: islands[id].x + u,
  z: islands[id].z - islands[id].rz + v,
})
export const temple = (id: number) =>
  place(id, id === 6 ? 0 : id % 2 ? 31 : -26, islands[id].rz * (id === 6 ? 0.73 : 0.84))
export const nearSite = (p: Point) => {
  let d = Infinity,
    site = islands[0]
  for (const a of islands) {
    const n = ((p.x - a.x) / a.rx) ** 2 + ((p.z - a.z) / a.rz) ** 2
    if (n < d) {
      d = n
      site = a
    }
  }
  return site
}
export const village = (id: number) => place(id, 0, 29)
export const spawn = place(0, 0, 40)
export const mouth = (id: number) => ({ ...temple(id), z: temple(id).z - 13 })
export const digSite = (id: number) => (id === 0 ? place(0, -36, 42) : mouth(id))
export const outpost = (id: number, b: number) =>
  place(id, (b ? 0.61 : -0.58) * islands[id].rx, islands[id].rz * (b ? 1.16 : 0.7))

function dem(a: Site, u: number, v: number) {
  const m = a.profile
  if (!m) return noise(u * 3 + a.id, v * 2.5)
  const x = clamp(47.5 + u * 47.5, 0, 94.99),
    z = clamp(47.5 + v * 47.5, 0, 94.99),
    i = Math.floor(x),
    j = Math.floor(z),
    k = j * 96 + i
  return mix(mix(m[k], m[k + 1], x - i), mix(m[k + 96], m[k + 97], x - i), z - j) / 255
}
// Preserve the SRTM ridgelines while cutting original coastlines and a shelf for each harbor.
function reliefAt(a: Site, x: number, z: number) {
  const u = x / a.rx,
    v = z / a.rz,
    s = a.id * 17.91 + 38,
    r = Math.sqrt(u * u + v * v),
    inland = z + a.rz
  if (r > 1.32) return -14
  const rough = noise(x * 0.057 + s, z * 0.061)
  const harbor = a.id < 8 ? (1 - smooth(32, 92, Math.abs(x))) * (1 - smooth(50, 109, inland)) : 0
  const inlet =
    (noise(3 * u + s, v * 3) - 0.5) * 0.31 +
    (noise(u * 8.6, v * 9.1 + s) - 0.5) * 0.14 +
    (rough - 0.5) * 0.066 +
    Math.cos(Math.atan2(u, v) * 5 + s) * 0.044
  const coast = mix(1 - r + inlet, inland / a.rz, harbor) * Math.min(a.rx, a.rz)
  if (coast < 0) return Math.max(-14, coast * 0.283)
  const shoal = Math.min(1, coast / 11)
  const path = noise(u * 4, v * 4 + s)
  const hills = dem(a, u, v)
  const rugged = smooth(4, Math.min(a.rx, a.rz) * 0.58, coast)
  let y =
    0.042 * coast +
    shoal * 0.81 +
    rough * 0.27 * shoal +
    a.peak *
      (((a.id === 6 ? 0.88 : 0.63) * hills + 0.22 * path + 0.13 * noise(u * 1.9 + s, v * 1.7)) *
        (0.58 + 0.42 * (1 - r)) +
        (rough - 0.5) * 0.062) *
      rugged
  if (a.id === 6) y -= smooth(0.175, 0.03, r) * 29
  if (a.id === 8) y *= 0.4 + 0.6 * smooth(0.01, 0.32, Math.abs(u))
  const shelf =
    0.092 * coast +
    0.048 * Math.max(0, coast - 10) +
    (0.33 * rough + 0.72 * noise(x * 0.054, z * 0.029)) * shoal
  return mix(y, shelf, harbor)
}
// Meter tessellation at walking range. CPU collision samples the same diagonal as the GPU.
const grids = new Map<number, { heights: Float32Array; rx: number; rz: number; w: number }>()
/** A grid worked out elsewhere (grid.worker.ts) */
export function primeGrid(id: number, { heights, rx, rz, w }: { heights: Float32Array; rx: number; rz: number; w: number }) {
  if (!grids.has(id)) grids.set(id, { heights, rx, rz, w })
}
export function groundGrid(a: Site) {
  const old = grids.get(a.id)
  if (old) return old
  const rx = Math.ceil((a.rx * 1.34) / 4) * 4,
    rz = Math.ceil((a.rz * 1.34) / 4) * 4,
    w = rx * 2 + 1,
    heights = new Float32Array(w * (2 * rz + 1))
  const t = temple(a.id),
    tx = t.x - a.x,
    tz = t.z - a.z,
    platform = reliefAt(a, tx, tz)
  for (let z = -rz; z <= rz; z++)
    for (let x = -rx; x <= rx; x++) {
      let y = reliefAt(a, x, z)
      if (a.id < 8) {
        const d = Math.max(Math.abs(x - tx), Math.abs(z - tz))
        y = mix(platform, y, smooth(13, 32, d))
      }
      // 0.28 Temples on a ridge get a graded way up from the harbor side, or the mouth is a cliff the camera buries in
      if ((a.id === 1 || a.id === 2 || a.id === 5 || a.id === 6) && z < tz) y = mix(y, mix(platform, y, smooth(13, 110, tz - z)), 1 - smooth(9, a.id === 6 ? 24 : 46, Math.abs(x - tx)))
      heights[(z + rz) * w + x + rx] = y
    }
  const grid = { heights, rx, rz, w }
  grids.set(a.id, grid)
  return grid
}
export function bare(p: Point, a = nearSite(p)) {
  if (Math.abs(p.x - a.x) > a.rx * 1.31 || Math.abs(p.z - a.z) > a.rz * 1.31) return -14
  const { heights: h, w, rx, rz } = groundGrid(a),
    u = p.x - a.x + rx,
    v = p.z - a.z + rz,
    x = Math.floor(u),
    z = Math.floor(v),
    dx = u - x,
    dz = v - z,
    k = z * w + x
  return dx + dz <= 1
    ? h[k] + dx * (h[k + 1] - h[k]) + dz * (h[k + w] - h[k])
    : h[k + w + 1] + (1 - dx) * (h[k + w] - h[k + w + 1]) + (1 - dz) * (h[k + 1] - h[k + w + 1])
}
export function ground(p: Point, a = nearSite(p), feet = 9) {
  let y = bare(p, a)
  if (a.id >= 8) return y
  const x = p.x - a.x,
    z = p.z - a.z + a.rz
  // the pier's planks carry only feet within a step of them (0.79 - STEP): lower down is the beach or the sea under the pier
  if (feet >= 0.37 && Math.abs(x) < 1.67 && z >= -13.9 && z <= 3) y = Math.max(0.79, y)
  const t = temple(a.id),
    u = Math.abs(p.x - t.x),
    v = t.z - p.z
  if (u < 2.54 && v >= 3.96 && v < 12.05) y += clamp((12 - v) / 7.98) * 4.3
  else if (Math.max(u, Math.abs(v)) < 7.82)
    y += Math.min(5, 1 + Math.floor((7.82 - Math.max(u, Math.abs(v))) / 0.86)) * 0.86
  return y
}
// The pier deck in an island's frame (ground() raises the same footprint); boats bounce off it
export function onPier(p: Point, a = nearSite(p)) {
  const z = p.z - a.z + a.rz
  return a.id < 8 && Math.abs(p.x - a.x) < 1.9 && z >= -14.4 && z <= 3
}
/** The main road's centre line: metres east of the island's, v metres up from its south end. Wild sites, pickups (their
 * ids are coordinates kept in saves) and the village are all dealt around it, so it stays as in 0.27: what has to meet
 * it (the temple paving) bends to it. */
export const roadX = (a: Site, v: number) => {
  const t = temple(a.id)
  return smooth(42, t.z - a.z + a.rz - 16, v) * (t.x - a.x) - (v > 48 ? Math.sin((v - 48) * 0.09) * 3 : 0)
}
export function road(a: Site, x: number, z: number) {
  if (a.id >= 8) return 100
  const v = z + a.rz,
    t = temple(a.id),
    d = t.z - a.z + a.rz
  const side = Math.abs(v - (25 + Math.sin(x * 0.095) * 2)) + Math.max(0, Math.abs(x) - 66)
  const main = Math.abs(x - roadX(a, v)) + Math.max(0, v - d + 9)
  return Math.min(side, main, Math.hypot(x, v - 33) - 3.4)
}
export const daylight = (hour: number) => smooth(4, 7.9, hour) * (1 - smooth(17.8, 20.2, hour))
export const tide = (x: number, z: number, t: number, power = 1) =>
  power * (Math.sin(x * .071 + z * .021 + t * .92) * .168 +
    Math.cos(z * .097 - x * .016 + t * 1.17) * .106 + Math.sin(x * .032 - z * .042 + t * .71) * .105) +
    (power - 1) * .095 * Math.sin(x * .044 + z * .029 + t * .61)

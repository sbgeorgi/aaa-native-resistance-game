export type Point = { x: number; z: number }
export type Heading = Point & { yaw: number }
export type Town = Heading & {
  name: string
  ruin: string
  lore: string
  elder: string
  advice: string
  radius: number
  seed: number
  court: Point
  homes: [number, number][]
  raiders: [number, number][]
}

export const TAU = 2 * Math.PI
export const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(x, high))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
export const dist = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.z - q.z)
export const angle = (p: Point, q: Point) => Math.atan2(q.x - p.x, p.z - q.z)
export const delta = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export const angleLerp = (a: number, b: number, t: number) => a + delta(b - a) * t
export function rng(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export const towns: Town[] = [
  {
    name: 'Aroa',
    ruin: 'Sun Gate',
    x: -76,
    z: 61,
    yaw: 0,
    radius: 58,
    seed: 1,
    court: { x: 5, z: 5 },
    elder: 'Iri',
    lore: 'Your home on the western shore. The first sails appeared here at dawn, long before the watch fires were lit.',
    advice:
      'We hid the families in the hills. Follow the inland path to the Sun Gate. The tide remembers those who tend the shrines.',
    homes: [
      [-11, -32],
      [13, -30],
      [-17, -23],
      [-9, -14],
      [15, -17],
      [24, -23],
    ],
    raiders: [
      [-9.2, -43],
      [-0.8, -42.5],
      [3.5, -46],
      [12, -39],
      [20, -33],
    ],
  },
  {
    name: 'Maruva',
    ruin: 'Rain Court',
    x: 90,
    z: 38,
    yaw: -1.2,
    radius: 55,
    seed: 11,
    court: { x: -10, z: 7 },
    elder: 'Nima',
    lore: 'The boatbuilders of the eastern channel carved the fleet from fallen trees. Their harbor lies beneath the Rain Court.',
    advice:
      'Take any ship you can reach, even one of theirs. Our sailors know every current between these islands.',
    homes: [
      [-12, -27],
      [12, -36],
      [-19, -18],
      [10, -22],
      [18, -11],
      [-5, -16],
      [24, -27],
    ],
    raiders: [
      [-4, -44],
      [1, -38],
      [-17, -39],
      [12, -43],
      [19, -36],
      [4, -23],
    ],
  },
  {
    name: 'Itana',
    ruin: 'Star Temple',
    x: 0,
    z: -106,
    yaw: Math.PI * 0.93,
    radius: 62,
    seed: 22,
    court: { x: 8, z: 1 },
    elder: 'Amai',
    lore: 'The northernmost haven of Araya. From its high temple, the star keepers once charted the open sea.',
    advice:
      'The shrine on the ridge will lend you strength. When this is over, we will keep watch together, as one people.',
    homes: [
      [-24, -28],
      [-13, -32],
      [10, -27],
      [-17, -18],
      [-6, -9],
      [23, -28],
      [21, -15],
    ],
    raiders: [
      [-3, -47],
      [11, -42],
      [-15, -42],
      [23, -36],
      [-1, -31],
      [-9, -24],
      [15, -20],
    ],
  },
]

export const skerries = [
  [-135, -50, 21, 29],
  [-32, -39, 15, 22],
  [157, -56, 34, 48],
  [32, 121, 19, 28],
  [-175, 36, 19, 29],
  [93, -111, 17, 26],
  [-98, -136, 23, 46],
  [155, 90, 14, 16],
]

// All of a village's buildings, paths, dock and surf use the same shore-facing frame.
export function world(t: Heading, x = 0, z = 0): Point {
  const c = Math.cos(t.yaw),
    s = Math.sin(t.yaw)
  return { x: t.x + x * c - z * s, z: t.z + z * c + x * s }
}
export function local(t: Heading, p: Point): Point {
  const c = Math.cos(t.yaw),
    s = Math.sin(t.yaw)
  return { x: (p.x - t.x) * c + (p.z - t.z) * s, z: (p.z - t.z) * c - (p.x - t.x) * s }
}

export function nearestTown(p: Point) {
  let k = 0
  for (let i = 1; i < towns.length; i++) if (dist(p, towns[i]) < dist(p, towns[k])) k = i
  return k
}

export function coast(t: Town, a: number) {
  return (
    50 +
    smooth(0.14, 0.86, Math.abs(delta(a))) *
      (3.6 * Math.sin(3 * a + t.seed) +
        3 * Math.cos(a * 6 - t.seed) +
        1.6 * Math.sin(11 * a + 0.4 * t.seed) +
        0.7 * Math.sin(23 * a))
  )
}
export function outline(t: Town, a: number) {
  const r = coast(t, a)
  return world(t, ((t.radius * r) / 50) * Math.sin(a), -Math.cos(a) * r)
}

const peak = (x: number, z: number, w: number) => Math.exp(-(x * x + z * z) / (w * w))
export function elevation(t: Town, x: number, z: number) {
  const a = Math.atan2((x * 50) / t.radius, -z)
  const inland = coast(t, a) - Math.hypot((x * 50) / t.radius, z)
  const crinkle = Math.sin(1.35 * x + z) * 0.057 + Math.cos(z * 1.306 - x * 0.265) * 0.048
  if (inland < 0) return inland * 0.29 + crinkle
  const hills =
    18 * peak(x + 18, z - 28, 13) +
    14 * peak(x - 19, z - 29, 18) +
    12 * peak(x + 39, z - 1, 12) +
    13 * peak(x - 41, z + 2, 10)
  const wild = smooth(22, 38, Math.abs(x)) + smooth(13, 29, z)
  const rough = Math.sin(x * 0.29 + t.seed) * Math.cos(z * 0.328) + Math.sin(z * 0.74 + x * 0.56) * 0.384
  const ridge = hills * (1 + rough * 0.132) + wild * (1.2 + rough * 1.5)
  const dune = Math.min(3.1, inland * 0.163) + 0.128 * rough + crinkle + smooth(-24, 6, z) * 1.24
  const y = dune + ridge * smooth(1, 13, inland)
  const pad = Math.max(Math.abs(x - t.court.x) - 7.2, Math.abs(z - t.court.z) - 8.9)
  return lerp(4.44, y, smooth(0, 5, pad))
}

export function outcrop(i: number, x: number, z: number) {
  const [cx, cz, r, h] = skerries[i]
  x -= cx
  z -= cz
  const a = Math.atan2(x, z)
  const b = Math.hypot(x, z) / r + 0.061 * Math.sin(a * 6) + 0.044 * Math.cos(a * 11)
  return (
    (0.97 - Math.max(0.246, b)) *
    h *
    (0.97 + 0.114 * Math.sin(x * 0.3 + z * 0.19) + 0.098 * Math.sin(z * 0.57))
  )
}

export function earth(p: Point) {
  const t = towns[nearestTown(p)]
  let y = -8
  if (dist(t, p) < 86) {
    const q = local(t, p)
    y = elevation(t, q.x, q.z)
  }
  for (let i = 0; i < skerries.length; i++) {
    const [x, z, r] = skerries[i]
    if (Math.abs(x - p.x) <= r + 10 && Math.abs(z - p.z) <= r + 10) y = Math.max(y, outcrop(i, p.x, p.z))
  }
  return y
}

export const pierX = 7.7
export const pierZ = -46.4
export const pierY = 0.87

export function ground(p: Point) {
  const t = towns[nearestTown(p)],
    q = local(t, p)
  const dx = Math.abs(q.x - t.court.x),
    dz = q.z - t.court.z
  if (Math.abs(q.x - pierX) < 1.53 && q.z < pierZ && q.z > pierZ - 11.6) return pierY
  if (dx < 1.995 && dz >= -9.1 && dz < -3.94)
    return 4.44 + 0.215 * clamp(1 + Math.floor((dz + 9.01) / 0.326), 1, 16)
  for (let i = 4; i >= 0; i--)
    if (dx <= 6.97 - i * 0.427 && Math.abs(dz) <= 5.97 - i * 0.427) return 4.44 + i * 0.69 + 0.68
  for (const [x, z] of t.homes) if ((x - q.x) ** 2 + (z - q.z) ** 2 < 8.36) return elevation(t, x, z) + 0.2
  return earth(p)
}

export function pathWidth(t: Town, x: number, z: number) {
  const path = (a: number, b: number, c: number, d: number) => {
    const s = clamp(((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2), 0, 1)
    return Math.hypot(x - lerp(a, c, s), z - lerp(b, d, s))
  }
  let width = Math.min(
    path(-2, -45, 0, -20),
    path(0, -20, t.court.x, t.court.z - 9),
    path(0, -25, pierX, -46),
  )
  for (const [a, b] of t.homes) width = Math.min(width, path(0, -24, a, b))
  return width
}

export const spawn = (i: number) => world(towns[i], -2.4, -31.6)
export const altar = (i: number) => world(towns[i], towns[i].court.x, towns[i].court.z + 0.64)
export const elder = (i: number) => world(towns[i], -4.6, -20.4)

export type Vessel = Heading & { kind: 'canoe' | 'galleon' }
export function launchFleet(): Vessel[] {
  return towns.flatMap((t, i) => [
    { ...world(t, pierX - 2.42, -55.7), yaw: t.yaw, kind: 'canoe' as const },
    { ...world(t, -12.1, -65), yaw: t.yaw + Math.PI - 0.374, kind: 'canoe' as const },
    { ...world(t, i === 2 ? 26 : 5.8, -76 - 3 * i), yaw: t.yaw + 1.15, kind: 'galleon' as const },
  ])
}

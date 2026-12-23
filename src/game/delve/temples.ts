import { angle, rand, step, type Point } from '../world'
import type { AffixId } from '../packs'
import { lasts, type Shape } from './hazards'
import type { RiteKind, TrapKind } from './view'

// The eight temples as data, and the guardians' moves as pure shapes. Index = j.cave. Names live in lore.ts.

export type Move = 'slam' | 'charge' | 'ring' | 'rain' | 'spokes' | 'fan' | 'pools' | 'beam' | 'summon'
export type Wave = { foes: string[]; champion?: { foe: string; affix: AffixId } }
export type Temple = {
  rite: RiteKind
  traps: TrapKind[]
  roster: string[]
  waves: Wave[] // the sealed hall: next wave when <= NEXT_WAVE_AT stand
  last: Wave // a duel after the hall is empty, from the third temple on and on every floor below depth 1
  guardian: { foe: string; hp: number; scale: number; tint: number } // hp before level scaling
  moves: Move[] // the cycle
  late?: Move[] // the cycle from 66% health down
  summon?: string
  ward?: { every: number; hold: number } // immune for `hold` of every `every` seconds
  kegs?: number // at the arena's rim: a blast or a charge into one staggers the guardian
}

export const MAX_ALIVE = 9
export const NEXT_WAVE_AT = 1
export const PHASES = [0.66, 0.33] // health shares where phases 2 and 3 begin
export const phaseOf = (health: number) => (health > PHASES[0] ? 1 : health > PHASES[1] ? 2 : 3)
export const INTERVAL = [4.6, 3.7, 2.9] // seconds between moves, by phase

type Row = Omit<Temple, 'waves' | 'last'> & { champion: [string, AffixId] }
const rows: Row[] = [
  { // Chamber of Dawn
    rite: 'mirrors', traps: ['spikes'], roster: ['Raider', 'Corsair', 'Land crab'], champion: ['Corsair', 'swift'],
    guardian: { foe: 'Officer', hp: 620, scale: 1.75, tint: 0xffb347 },
    moves: ['slam', 'charge', 'ring'], late: ['slam', 'spokes', 'charge', 'ring'],
  },
  { // Hall of Rain
    rite: 'sluice', traps: ['jet', 'pendulum'], roster: ['Sailor', 'Land crab', 'Giant crab'], champion: ['Giant crab', 'ironhide'],
    guardian: { foe: 'Ironclad', hp: 680, scale: 1.85, tint: 0x6fe6d2 },
    moves: ['rain', 'slam', 'charge'], late: ['pools', 'rain', 'slam', 'charge'],
  },
  { // Root Sanctuary
    rite: 'loom', traps: ['spikes', 'boulder'], roster: ['Boa', 'Jaguar', 'Halberdier'], champion: ['Jaguar', 'leech'],
    guardian: { foe: 'Halberdier', hp: 720, scale: 1.95, tint: 0xa2ff5e },
    moves: ['pools', 'fan', 'slam', 'summon'], summon: 'Boa',
  },
  { // Sunken Choir
    rite: 'echo', traps: ['pendulum', 'jet'], roster: ['Cage Shade', 'Cave bat', 'Marksman'], champion: ['Marksman', 'stormcaller'],
    guardian: { foe: 'Alchemist', hp: 760, scale: 1.8, tint: 0x6fd8ff },
    moves: ['ring', 'ring', 'fan', 'summon'], summon: 'Cage Shade',
  },
  { // Salt Archive
    rite: 'stars', traps: ['spikes', 'boulder'], roster: ['Sentinel', 'Cage Shade', 'Marksman'], champion: ['Sentinel', 'thorns'],
    guardian: { foe: 'Sentinel', hp: 800, scale: 1.85, tint: 0xffe2b8 },
    moves: ['fan', 'rain', 'beam', 'slam'], ward: { every: 8, hold: 2.4 },
  },
  { // Star Temple
    rite: 'arcs', traps: ['pendulum'], roster: ['Cage Shade', 'Officer', 'Cave bat'], champion: ['Officer', 'swift'],
    guardian: { foe: 'Cage Shade', hp: 840, scale: 1.85, tint: 0xa696ff },
    moves: ['rain', 'beam', 'charge', 'ring'],
  },
  { // Heart of Ash
    rite: 'hearths', traps: ['flame', 'boulder'], roster: ['Raider', 'Alchemist', 'Jaguar'], champion: ['Alchemist', 'firebrand'],
    guardian: { foe: 'Ironclad', hp: 900, scale: 2.05, tint: 0xff6a24 },
    moves: ['pools', 'slam', 'rain', 'charge', 'ring'],
  },
  { // Captive Zemí Vault: every earlier trap, one per bay
    rite: 'link', traps: ['spikes', 'jet', 'pendulum', 'flame', 'boulder'], roster: ['Ironclad', 'Officer', 'Corsair', 'Alano'], champion: ['Corsair', 'volatile'], // the last duel is already an Ironclad
    guardian: { foe: 'Officer', hp: 1000, scale: 2.1, tint: 0xff5238 },
    moves: ['charge', 'slam', 'fan', 'beam', 'summon'], summon: 'Alano', kegs: 4,
  },
]

// who leads the last wave: a second named affix, so its counter differs from the champion before it
const LAST: AffixId[] = ['ironhide', 'swift', 'thorns', 'volatile', 'ironhide', 'firebrand', 'draining', 'leech']
export const TEMPLES: Temple[] = rows.map(({ champion: [foe, affix], ...row }, site) => {
  const foes = Array.from({ length: 4 + Math.floor(site / 3) }, (_, i) => row.roster[i % row.roster.length])
  return { ...row, waves: [{ foes }, { foes: [...foes], champion: { foe, affix } }], last: { foes: [], champion: { foe: row.roster[0], affix: LAST[site] } } }
})

export const warded = (site: number, t: number) => {
  const w = TEMPLES[site].ward
  return !!w && t % w.every < w.hold
}
/** Star Temple galleries: a beam of starlight turning for ever around `p` (t = sim.time) */
export const starBeam = (p: Point, reach: number): Shape => ({ kind: 'beam', x: p.x, z: p.z, r: reach, w: 1, yaw: 0, spin: 0.5, arm: 0, hold: Infinity, share: 0.1 })

export type MoveStep = {
  move: Move
  shapes: Shape[] // marked now, each with its own arm time
  recover: number // the guardian stands open this long after the last strike (charge: the punish window)
  next: number // seconds until the next move
  summon?: { name: string; n: number }
}

/** The k-th move of the guardian of `site` in `phase` (1..3), aimed from where it and the hero stand now. Pure */
export function steps(site: number, phase: number, k: number, boss: Point, hero: Point): MoveStep {
  const temple = TEMPLES[site],
    cycle = phase >= 2 ? (temple.late ?? temple.moves) : temple.moves,
    move = cycle[k % cycle.length],
    aim = angle(boss, hero),
    { x, z } = boss
  const beam = (): Shape => {
    const way = k % 2 ? -1 : 1
    return { kind: 'beam', x, z, r: 19, w: 1.8, yaw: aim - 0.6 * way, spin: 0.5 * way, arm: 1.2, hold: 3, share: 0.2 }
  }
  const lines = (n: number, gap: number, from: number, w: number, arm: number, share: number): Shape[] =>
    Array.from({ length: n }, (_, i) => ({ kind: 'line', x, z, r: 19, w, yaw: from + i * gap, arm, share }))
  const pool = (p: Point): Shape => ({ kind: 'pool', x: p.x, z: p.z, r: 2.6, arm: 0.9, hold: 6, share: 0.035, ...(site === 6 ? { foe: true as const } : {}) })
  const shapes: Shape[] = []
  if (move === 'slam') shapes.push({ kind: 'circle', x, z, r: 5.2, arm: 1.1, share: 0.26, ...(site === 7 ? { foe: true as const } : {}) })
  else if (move === 'charge') shapes.push({ kind: 'line', x, z, r: 19, w: 3.4, yaw: aim, arm: 0.95, share: 0.28 })
  else if (move === 'ring') for (let i = 0; i < (phase >= 3 ? 3 : 2); i++) shapes.push({ kind: 'ring', x, z, r: 17, w: 1.6, arm: 0.9 + 0.85 * i, share: 0.2 })
  else if (move === 'rain') {
    const rng = rand((site * 7919 + k * 31 + 5) >>> 0)
    for (let i = 0; i < 3; i++) rng()
    for (let i = 0; i < (phase >= 2 ? 11 : 7); i++) {
      const spread = i % 3 ? 17 : 2
      shapes.push({ kind: 'circle', x: hero.x + (rng() - 0.5) * spread, z: hero.z + (rng() - 0.5) * spread, r: 2.2, arm: 0.9 + 0.13 * i, share: 0.16 })
    }
  } else if (move === 'spokes') {
    const n = phase >= 3 ? 8 : 6,
      gap = (Math.PI * 2) / n
    // the second set falls between the first: step into a spent lane
    shapes.push(...lines(n, gap, aim + gap / 2, 2.3, 1.15, 0.22), ...lines(n, gap, aim, 2.3, 2.1, 0.22))
  } else if (move === 'fan') shapes.push(...lines(5, 0.36, aim - 0.72, 1.2, 1, 0.2))
  else if (move === 'pools') {
    // Hall of Rain floods the floor and leaves the dais dry; elsewhere one pool seeks the hero
    const flood = site === 1,
      n = flood ? 8 : 3 + phase
    if (!flood) shapes.push(pool(hero))
    for (let i = 0; i < n; i++) shapes.push(pool(step(boss, aim + ((i + 0.5) / n) * Math.PI * 2, flood ? 6.5 : 5.5)))
  } else if (move === 'beam') shapes.push(beam())
  // Star Temple, last phase: the turning beam stays on over the starfall (with rings or a charge as well it left no way out)
  if (site === 5 && phase >= 3 && move === 'rain') shapes.push(beam())
  const recover = move === 'charge' || move === 'summon' ? 1.6 : 0.6,
    // pools are left behind, not waited out
    busy = Math.max(0, ...shapes.map((s) => s.arm + (s.kind === 'pool' ? 0 : lasts(s))))
  return {
    move,
    shapes,
    recover,
    next: Math.max(INTERVAL[phase - 1], busy + recover),
    ...(move === 'summon' && temple.summon ? { summon: { name: temple.summon, n: 2 } } : {}),
  }
}

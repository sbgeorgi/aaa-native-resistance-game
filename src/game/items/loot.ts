// Stackable drops on a kill (0.19 Armory): gems, glyphs, temper manuals and crafting materials. Pure: the caller adds the result
// to the inventory next to the item and currency rolls. Inventory ids are the data ids themselves. Data may be empty: a kind
// whose data is empty drops nothing and draws nothing from rng.
import { GEMS, INVOCATIONS, RITES, TEMPER_MANUALS } from './data'

export type StackKind = 'foot' | 'elite' | 'boss'
type Rates = Readonly<Record<StackKind, number>>
const none = 0
export const GEM_RATE: Rates = { foot: 0.04, elite: 0.18, boss: 0.6 }
export const GLYPH_RATE: Rates = { foot: 0.015, elite: 0.09, boss: 0.35 }
export const MANUAL_RATE: Rates = { foot: 0.004, elite: 0.04, boss: 0.2 }
export const PRISM_RATE: Rates = { foot: none, elite: 0.06, boss: 0.3 }
export const WHETSTONE_RATE: Rates = { foot: none, elite: 0.12, boss: 0.5 } // 1-3 a drop
export const ESSENCE_RATE: Rates = { foot: none, elite: 0.05, boss: 0.25 }
export const MASTERWORK_RATE: Rates = { foot: none, elite: 0.1, boss: 0.6 } // 1-2 a drop
// 0.24: ember shards (the Mythic-craft stock, spec 4.5) drop only at level 26+ and rarely; a boss kill averages one every 12
export const EMBER_RATE: Rates = { foot: none, elite: 0.008, boss: 0.08 }
export const EMBER_MIN_LEVEL = 26
// Gem grade: the highest grade the level allows, one below it, or any lower one
export const GEM_GRADE_TOP = 0.6
export const GEM_GRADE_BELOW = 0.3
// Glyph tier gates: tier 1 from level 1, tier 2 from 20, tier 3 from 40
export const GLYPH_TIER_LEVEL: Readonly<Record<number, number>> = { 1: 1, 2: 20, 3: 40 }
// Masterwork materials by the level that unlocks them; the highest unlocked drops MASTERWORK_TOP of the time, else one below
export const MASTERWORK_MATERIALS: readonly { id: string; level: number }[] = [
  { id: 'mw_coral', level: 30 }, { id: 'mw_guanin', level: 42 }, { id: 'mw_sunstone', level: 54 },
]
export const MASTERWORK_TOP = 0.7

const pick = <T>(list: readonly T[], rng: () => number): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))]

export function gemDrop(level: number, rng: () => number): string | null {
  const ok = GEMS.filter((g) => g.reqLevel <= level)
  if (!ok.length) return null
  const grades = [...new Set(ok.map((g) => g.grade))].sort((a, b) => a - b)
  const top = grades.length - 1
  const r = rng()
  const at = r < GEM_GRADE_TOP || !top ? top : r < GEM_GRADE_TOP + GEM_GRADE_BELOW || top === 1 ? top - 1 : Math.floor(rng() * (top - 1))
  return pick(ok.filter((g) => g.grade === grades[at]), rng).id
}

function glyphDrop(level: number, rng: () => number): string | null {
  const fits = (g: { tier: number }) => (GLYPH_TIER_LEVEL[g.tier] ?? Infinity) <= level
  const rites = RITES.filter(fits), invs = INVOCATIONS.filter(fits)
  if (!rites.length && !invs.length) return null
  // half rites, half invocations, so a word can be completed; one side empty: the other
  const side: readonly { id: string }[] = rites.length && invs.length ? (rng() < 0.5 ? rites : invs) : rites.length ? rites : invs
  return pick(side, rng).id
}

function masterworkDrop(level: number, rng: () => number): string | null {
  const open = MASTERWORK_MATERIALS.filter((m) => m.level <= level)
  if (!open.length) return null
  return open[rng() < MASTERWORK_TOP ? open.length - 1 : Math.max(0, open.length - 2)].id
}

export function rollStackDrops(kind: StackKind, level: number, rng: () => number): Record<string, number> {
  const out: Record<string, number> = {}
  const give = (id: string | null, n = 1) => { if (id) out[id] = (out[id] ?? 0) + n }
  const roll = (rates: Rates) => rates[kind] > 0 && rng() < rates[kind] // a zero rate draws nothing
  if (GEMS.length && roll(GEM_RATE)) give(gemDrop(level, rng))
  if ((RITES.length || INVOCATIONS.length) && roll(GLYPH_RATE)) give(glyphDrop(level, rng))
  if (TEMPER_MANUALS.length && roll(MANUAL_RATE)) give(pick(TEMPER_MANUALS, rng).id)
  if (roll(PRISM_RATE)) give('prism')
  if (roll(WHETSTONE_RATE)) give('whetstone', 1 + Math.floor(rng() * 3))
  if (roll(ESSENCE_RATE)) give('essence')
  if (level >= MASTERWORK_MATERIALS[0].level && roll(MASTERWORK_RATE)) give(masterworkDrop(level, rng), 1 + Math.floor(rng() * 2))
  if (level >= EMBER_MIN_LEVEL && roll(EMBER_RATE)) give('ember_shard')
  return out
}

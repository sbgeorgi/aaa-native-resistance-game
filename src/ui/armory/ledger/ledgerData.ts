// Shared by the stat ledger (character screen) and the Stats & Materials sheet: stat groups, labels, number format, worn sets.
import { useState } from 'react'
import { FLAT_STATS, SETS, SLOTS, STAT_KEYS, STAT_LABEL, ATTR_KEYS, allocateAttr, attrPointsLeft, type AttrKey, type ForgeJourney, type ItemInstance, type Slot, type StatKey } from '@/game/items'
import { cap } from '../ItemTooltipCard'

// Attribute points are pending until confirmed (spec 6.4): pending ones come back freely, confirmed ones need a paid respec.
export function usePending(j: ForgeJourney) {
  const [pend, setPend] = useState<Partial<Record<AttrKey, number>>>({})
  const total = ATTR_KEYS.reduce((s, k) => s + (pend[k] ?? 0), 0)
  return {
    pend,
    total,
    free: attrPointsLeft(j),
    left: Math.max(0, attrPointsLeft(j) - total),
    add: (k: AttrKey, n: 1 | -1) => setPend((p) => ({ ...p, [k]: Math.max(0, (p[k] ?? 0) + n) })),
    confirm: () => {
      let r: ReturnType<typeof allocateAttr> = { ok: true }
      for (const k of ATTR_KEYS) if (r.ok && pend[k]) r = allocateAttr(j, k, pend[k])
      setPend({})
      return r
    },
  }
}

export const round2 = (x: number) => Math.round(x * 100) / 100
export const GROUPS: readonly { name: string; glyph: 'offence' | 'defence' | 'resist' | 'utility'; keys: readonly StatKey[] }[] = [
  { name: 'Offence', glyph: 'offence', keys: ['dmgInc', 'dmgMore', 'critChance', 'critDamage', 'skillCrit', 'attackSpeed', 'skillDmg', 'areaInc', 'poiseDmg', 'riposteDmg', 'riposteCrit', 'execute', 'cooldownRed'] },
  { name: 'Defence', glyph: 'defence', keys: ['armor', 'armorInc', 'dmgRed', 'blockMit', 'parryWindow', 'dodgeWindow', 'life', 'lifeInc', 'healInc', 'thorns', 'shieldDur'] },
  {
    name: 'Resources',
    glyph: 'resist',
    keys: ['spirit', 'spiritRegen', 'stamina', 'staminaRegen', 'lifeRegen', 'staminaCostRed', 'spiritCostRed', 'lifeOnHit', 'lifeOnKill', 'spiritOnKill', 'staminaOnKill', 'offeringGain', 'stormGain'],
  },
  { name: 'Utility', glyph: 'utility', keys: ['moveSpeed', 'goldFind', 'magicFind', 'xpGain'] },
]
export const ALWAYS: readonly StatKey[] = ['dmgInc', 'armor', 'lifeInc'] // shown even at zero
const LABEL: Partial<Record<StatKey, string>> = { armorInc: 'Armor bonus', lifeInc: 'Maximum life' }
export const label = (k: StatKey) => LABEL[k] ?? cap(STAT_LABEL[k])
export const fmt = (k: StatKey, v: number) => `${round2(v)}${FLAT_STATS.has(k) ? '' : '%'}`

// Stats outside the four named groups (and not attributes) read under Utility.
const grouped = new Set(GROUPS.flatMap((g) => g.keys))
export const groupKeys = (g: (typeof GROUPS)[number]): readonly StatKey[] =>
  g.name === 'Utility' ? [...g.keys, ...(Object.keys(STAT_KEYS) as StatKey[]).filter((k) => !grouped.has(k) && !(ATTR_KEYS as readonly string[]).includes(k))] : g.keys

// The sets the hero wears, with how many distinct pieces.
export function wornSets(equipped: Partial<Record<Slot, ItemInstance>>) {
  return SETS.flatMap((set) => {
    const worn = new Set(SLOTS.flatMap((s) => (equipped[s]?.setId === set.id ? [equipped[s]!.baseId] : [])))
    return worn.size ? [{ set, n: worn.size }] : []
  })
}

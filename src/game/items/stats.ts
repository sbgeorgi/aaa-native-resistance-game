// Gear stat aggregation (SPEC2 §4.2, §15.4). Pure. Combat and simulation read stats only through this file.
// Flat stats add. Percent stats add and are used as x(1 + total/100) at the consumer. Caps apply after the sum.
import { MAGIC_FIND_CAP } from '../progression'
import { AFFIX_FAMILY_BY_ID, BASE_BY_ID, SETS, UNIQUE_BY_ID } from './data'
import { STAT_KEYS, type HookId, type ItemInstance, type JourneyLike, type Slot, type StatKey } from './types'

export type Stats = Readonly<Record<StatKey, number>>
export interface Aggregate { stats: Stats; hooks: ReadonlySet<HookId> }
type Equipped = Partial<Record<Slot, ItemInstance>>
type Mod = { stat: StatKey; value: number }

// §4.2 rule 2 caps, plus the M3 magic-find cap.
const CAPS: Partial<Record<StatKey, number>> = {
  critChance: 75, dmgRed: 60, blockMit: 60, parryWindow: 100, attackSpeed: 50,
  moveSpeed: 40, staminaCostRed: 40, spiritCostRed: 40, magicFind: MAGIC_FIND_CAP,
}

// Pure, uncached. Used directly by compareItemWithEquipped so it never sees a stale memo.
function computeStats(equipped: Equipped): Aggregate {
  const sum = Object.fromEntries(Object.keys(STAT_KEYS).map((k) => [k, 0])) as Record<StatKey, number>
  const hooks = new Set<HookId>()
  const worn: Record<string, number> = {}
  const add = (mods: readonly Mod[]) => { for (const m of mods) sum[m.stat] += m.value }
  for (const item of Object.values(equipped)) {
    if (!item) continue
    const base = BASE_BY_ID[item.baseId]
    if (!base) continue // unknown base: sanitize quarantines it; never throw in combat
    const imp = base.implicit
    if (imp && imp.kind === 'stat') add([{ stat: imp.stat, value: imp.value }]) // weaponPower is read from the catalog, not here
    for (const a of item.affixes) {
      const fam = AFFIX_FAMILY_BY_ID[a.family]
      if (fam) sum[fam.stat] += a.value
    }
    const uniq = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined
    if (uniq) { add(uniq.mods); hooks.add(uniq.hook) }
    if (item.setId) worn[item.setId] = (worn[item.setId] ?? 0) + 1
  }
  for (const set of SETS) {
    const n = worn[set.id] ?? 0
    if (n >= 2) add(set.twoPiece)
    if (n >= 3) add(set.threePiece) // cumulative with twoPiece (data.ts)
  }
  for (const k of Object.keys(CAPS) as StatKey[]) sum[k] = Math.min(sum[k], CAPS[k] as number)
  return { stats: Object.freeze(sum), hooks }
}

// Memo keyed on the journey object. A hit needs the same equipped-map object AND the same gearVersion.
// Mutators here replace the equipped map (never edit an item in place), so identity alone catches every gear change.
const memo = new WeakMap<object, { equipped: Equipped; gearVersion: number; result: Aggregate }>()

export function aggregateStats(j: { equipped: Equipped; level: number; gearVersion: number }): Aggregate {
  const hit = memo.get(j)
  if (hit && hit.equipped === j.equipped && hit.gearVersion === j.gearVersion) return hit.result
  const result = computeStats(j.equipped)
  memo.set(j, { equipped: j.equipped, gearVersion: j.gearVersion, result })
  return result
}

// Ring bases fit ring1 or ring2: take the first empty ring, else ring1.
export function targetSlot(equipped: Equipped, item: ItemInstance): Slot {
  const base = BASE_BY_ID[item.baseId]
  if (base.slot !== 'ring1') return base.slot
  return !equipped.ring1 ? 'ring1' : !equipped.ring2 ? 'ring2' : 'ring1'
}

// Port of B stats.ts:215 compareItemWithEquipped: stat deltas if `item` replaced what `slot` holds (default: the slot it would take,
// pass ring2 to compare against the second ring). Never reads .affixes in combat.
export function compareItemWithEquipped(
  j: Pick<JourneyLike, 'equipped'>,
  item: ItemInstance,
  slot: Slot = targetSlot(j.equipped, item),
): Array<{ stat: StatKey; delta: number }> {
  const before = computeStats(j.equipped).stats
  const after = computeStats({ ...j.equipped, [slot]: item }).stats
  return (Object.keys(STAT_KEYS) as StatKey[])
    .map((stat) => ({ stat, delta: after[stat] - before[stat] }))
    .filter((d) => d.delta !== 0)
}

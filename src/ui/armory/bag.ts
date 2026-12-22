// 0.26 The bag's rules with no React in them, so tools/bag-check.cjs can read them
import { BASE_BY_ID, itemPower, targetSlot, type ItemInstance, type JourneyLike } from '../../game/items'
import { AFFIX_FAMILY_BY_ID, valueRange } from '../../game/items/data'
import { CHARM_IDS, SUPPLIES } from '../../game/satchel'

/** Wearable now and stronger than what its slot holds */
export function isUpgrade(item: ItemInstance, j: Pick<JourneyLike, 'equipped' | 'level'>) {
  const base = BASE_BY_ID[item.baseId]
  if (!base || j.level < base.reqLevel) return false
  const cur = j.equipped[targetSlot(j.equipped, item)]
  return !cur || itemPower(item) > itemPower(cur)
}

/** What 'Junk below rare' marks: stashed normal and magic pieces that are not locked and not an upgrade */
export const belowRare = (j: Pick<JourneyLike, 'equipped' | 'level' | 'stash'>) =>
  j.stash.filter((i) => !i.junk && !i.locked && (i.rarity === 'normal' || i.rarity === 'magic') && !isUpgrade(i, j))

/** Keys 1-4 take charms and supplies */
export const barable = (id: string) => (CHARM_IDS as readonly string[]).includes(id) || (SUPPLIES as readonly string[]).includes(id)

/** The span an affix line can roll, in the units its text shows. `mult` is the masterwork factor on the shown value */
export function rollRange(family: string, tier: number, mult = 1) {
  const f = AFFIX_FAMILY_BY_ID[family], r = f && valueRange(f, tier)
  if (!r || r[0] === r[1]) return ''
  const n = (v: number) => Math.round(((v * mult) / (f.kind === 'tenths' ? 10 : 1)) * 10) / 10
  return `[${n(r[0])}–${n(r[1])}]`
}

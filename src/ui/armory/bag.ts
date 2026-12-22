// 0.26 The bag's rules with no React in them, so tools/bag-check.cjs can read them
import {
  BASE_BY_ID, SLOTS, aggregateStats, armorReduction, headline, itemPower, targetSlot, weaponPower, type ItemInstance, type JourneyLike, type Slot,
} from '../../game/items'
import { maxHp, type Journey } from '../../game/journey'
import { AFFIX_FAMILY_BY_ID, valueRange } from '../../game/items/data'
import { CHARM_IDS, SUPPLIES } from '../../game/satchel'

/** Wearable now and stronger than what its slot holds */
export function isUpgrade(item: ItemInstance, j: Pick<JourneyLike, 'equipped' | 'level'>) {
  const base = BASE_BY_ID[item.baseId]
  if (!base || j.level < base.reqLevel) return false
  const cur = j.equipped[targetSlot(j.equipped, item)]
  return !cur || itemPower(item) > itemPower(cur)
}

/** Damage is the sheet's attack number; toughness is life over the share of a blow that armour and damage reduction let through (combat.ts) */
export function rate(j: Journey) {
  const s = aggregateStats(j).stats, life = maxHp(j)
  return {
    damage: headline(s, weaponPower(j.equipped.weapon, j.weapon), life).attack,
    armor: Math.round(s.armor),
    life: Math.round(life),
    toughness: life / Math.max(0.4, (1 - s.dmgRed / 100) * (1 - armorReduction(s.armor, j.level))),
  }
}

/** The build with `item` in `slot`: a weapon of another school brings its school */
export const withItem = (j: Journey, item: ItemInstance, slot: Slot): Journey => ({
  ...j,
  weapon: BASE_BY_ID[item.baseId]?.weaponSchool ?? j.weapon,
  equipped: { ...j.equipped, [slot]: item },
})

/** Percent change of Damage and Toughness if `item` replaced what `slot` holds, to one decimal */
export function verdict(j: Journey, item: ItemInstance, slot: Slot = targetSlot(j.equipped, item)) {
  const a = rate(j), b = rate(withItem(j, item, slot)),
    pct = (x: number, y: number) => (x ? Math.round((y / x - 1) * 1000) / 10 : 0)
  return { damage: pct(a.damage, b.damage), toughness: pct(a.toughness, b.toughness) }
}

/** 'Best gear': the strongest wearable piece for every slot it beats, unless Damage and Toughness together would fall.
 *  Rings replace the weaker one; the weapon keeps the school in hand */
export function bestGear(j: Journey) {
  const worn: Partial<Record<Slot, ItemInstance>> = { ...j.equipped },
    picks = new Map<Slot, ItemInstance>()
  for (const item of [...j.stash].sort((a, b) => itemPower(b) - itemPower(a))) {
    const base = BASE_BY_ID[item.baseId]
    if (!base || item.junk || j.level < base.reqLevel || (base.weaponSchool !== undefined && base.weaponSchool !== j.weapon)) continue
    const power = (s: Slot) => (worn[s] ? itemPower(worn[s]!) : -1),
      slot = base.slot === 'ring1' ? (power('ring2') < power('ring1') ? 'ring2' : 'ring1') : base.slot
    if (picks.has(slot) || itemPower(item) <= power(slot)) continue
    const v = verdict({ ...j, equipped: worn }, item, slot)
    if (v.damage + v.toughness < 0) continue
    worn[slot] = item
    picks.set(slot, item)
  }
  return SLOTS.filter((s) => picks.has(s)).map((slot) => ({ slot, item: picks.get(slot)! }))
}

/** What 'Junk below rare' marks: stashed normal and magic pieces that are not locked and not an upgrade */
export const belowRare = (j: Pick<JourneyLike, 'equipped' | 'level' | 'stash'>) =>
  j.stash.filter((i) => !i.junk && !i.locked && !i.fav && (i.rarity === 'normal' || i.rarity === 'magic') && !isUpgrade(i, j))

/** Keys 1-4 take charms and supplies */
export const barable = (id: string) => (CHARM_IDS as readonly string[]).includes(id) || (SUPPLIES as readonly string[]).includes(id)

/** The span an affix line can roll, in the units its text shows. `mult` is the masterwork factor on the shown value */
export function rollRange(family: string, tier: number, mult = 1) {
  const f = AFFIX_FAMILY_BY_ID[family], r = f && valueRange(f, tier)
  if (!r || r[0] === r[1]) return ''
  const n = (v: number) => Math.round(((v * mult) / (f.kind === 'tenths' ? 10 : 1)) * 10) / 10
  return `[${n(r[0])}–${n(r[1])}]`
}

// Crafting, salvage, equip and pity (SPEC2 §6.5, §7.1-7.3). Pure apart from the journey it is given.
// Every change replaces the equipped map (or stash slot) instead of editing an item; gearVersion is bumped when the journey has one.
import { ANCESTRAL_MIN_ILVL, PITY, pityGroup, type Band } from '../progression'
import { AFFIX_FAMILY_BY_ID, BASE_BY_ID, SALVAGE_TIDESTONES, UNIQUES, UNIQUE_BY_ID, baseFitsSlot } from './data'
import { ANCESTRAL_SLOTS, affixBounds, fillAffixes, rollValue, validateItem } from './generate'
import { STASH_MAX } from './migrate'
import { targetSlot } from './stats'
import {
  SLOTS, type AffixFamilyId, type AffixRoll, type ItemInstance, type JourneyLike, type OrbId, type PityState, type Rarity, type Slot,
} from './types'

type Kind = 'foot' | 'elite' | 'boss'
type Loc = { where: 'equipped'; slot: Slot } | { where: 'stash'; index: number }
type Ok = { ok: true } | { ok: false; reason: string }
type Mutable = JourneyLike & { gearVersion?: number }

const fail = (reason: string): Ok => ({ ok: false, reason })

function bump(j: JourneyLike) {
  const g = j as Mutable
  if (typeof g.gearVersion === 'number') g.gearVersion += 1
}

function locate(j: JourneyLike, uid: string): { loc: Loc; item: ItemInstance } | null {
  for (const slot of SLOTS) {
    const it = j.equipped[slot]
    if (it && it.uid === uid) return { loc: { where: 'equipped', slot }, item: it }
  }
  const index = j.stash.findIndex((i) => i.uid === uid)
  return index >= 0 ? { loc: { where: 'stash', index }, item: j.stash[index] } : null
}

function commit(j: JourneyLike, loc: Loc, next: ItemInstance) {
  if (loc.where === 'equipped') j.equipped = { ...j.equipped, [loc.slot]: next }
  else j.stash[loc.index] = next
}

function take(j: JourneyLike, id: string, n = 1): boolean {
  if ((j.inventory[id] ?? 0) < n) return false
  j.inventory[id] -= n
  return true
}

// Pure orb transform. Returns the crafted item, or the reason it cannot be applied.
// school: the weapon school in hand, the only one whose dmgInc_schoolN line may roll (generate.ts legalFamilies)
function craftOrb(item: ItemInstance, orb: OrbId, rng: () => number, school?: number): { item: ItemInstance } | { reason: string } {
  const slot = BASE_BY_ID[item.baseId].slot
  const extra = { school }
  const cur = item.affixes
  const [rareLo, rareHi] = affixBounds('rare', slot)
  const result = (rarity: Rarity, affixes: AffixRoll[]) => {
    // Scour/annul can leave a magic with 0 affixes: a 0-affix item is normal (§6.1).
    const r = affixes.length === 0 ? 'normal' : rarity
    const next: ItemInstance = { ...item, rarity: r, affixes }
    const v = validateItem(next)
    return v.ok ? { item: next } : { reason: `result invalid: ${v.reason}` }
  }
  switch (orb) {
    case 'orb_transmute':
      if (item.rarity !== 'normal') return { reason: 'transmute needs a normal item' }
      return result('magic', fillAffixes([], slot, item.ilvl, 1, rng, false, false, extra))
    case 'orb_augment':
      if (item.rarity !== 'magic' || cur.length !== 1) return { reason: 'augment needs a magic item with 1 affix' }
      return result('magic', fillAffixes(cur, slot, item.ilvl, 2, rng, false, false, extra))
    case 'orb_alchemy':
      if (item.rarity !== 'normal') return { reason: 'alchemy needs a normal item' }
      return result('rare', fillAffixes([], slot, item.ilvl, rareLo, rng, false, false, extra))
    case 'orb_regal':
      if (item.rarity !== 'magic') return { reason: 'regal needs a magic item' }
      // Magic -> rare: adds exactly one affix (§7.1). The row's "now 3-4" text does not match magic items of 1-2 affixes: flagged in the report.
      return result('rare', fillAffixes(cur, slot, item.ilvl, cur.length + 1, rng, false, false, extra))
    case 'orb_exalt':
      if (item.rarity !== 'rare') return { reason: 'exalt needs a rare item' }
      if (cur.length >= rareHi) return { reason: 'rare is full' }
      return result('rare', fillAffixes(cur, slot, item.ilvl, cur.length + 1, rng, false, false, extra))
    case 'orb_chaos': {
      if (item.rarity !== 'rare' || cur.length === 0) return { reason: 'chaos needs a rare item' }
      // Never-worse (§7.2): reroll one value inside its current tier and keep the better of old and new.
      const i = Math.floor(rng() * cur.length)
      const a = cur[i]
      const keep = Math.max(a.value, rollValue(AFFIX_FAMILY_BY_ID[a.family], a.tier, rng))
      return result('rare', cur.map((x, k) => (k === i ? { ...x, value: keep } : x)))
    }
    case 'orb_annul': {
      if (item.rarity !== 'rare' && item.rarity !== 'magic') return { reason: 'annul needs a rare or magic item' }
      if (cur.length === 0) return { reason: 'nothing to annul' }
      const i = Math.floor(rng() * cur.length)
      return result(item.rarity, cur.filter((_, k) => k !== i))
    }
    case 'orb_scour':
      if (item.rarity !== 'magic' && item.rarity !== 'rare') return { reason: 'scour needs a magic or rare item' }
      return result('normal', [])
    case 'orb_ancestral': {
      if (item.rarity !== 'rare') return { reason: 'ancestral orb needs a rare item' }
      if (item.ilvl < ANCESTRAL_MIN_ILVL) return { reason: `ancestral orb needs ilvl ${ANCESTRAL_MIN_ILVL}` }
      if (!ANCESTRAL_SLOTS.includes(slot)) return { reason: 'this slot cannot hold an ancestral' }
      // Rebuilt: an ancestral carries a guaranteed tier-8 dmgInc (§6.8), so it cannot keep the old rolls.
      return result('ancestral', fillAffixes([], slot, item.ilvl, affixBounds('ancestral', slot)[0], rng, true, false, extra))
    }
    default:
      return { reason: `unknown orb ${orb as string}` }
  }
}

// §15.4. Locked items refuse annul (brief); other orbs are not blocked by the lock, which is open (see the T1 report).
export function applyOrb(j: JourneyLike, uid: string, orb: OrbId, rng: () => number): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  if (orb === 'orb_annul' && hit.item.locked) return fail('locked items cannot be annulled')
  if ((j.inventory[orb] ?? 0) < 1) return fail(`no ${orb} in inventory`)
  const crafted = craftOrb(hit.item, orb, rng, j.weapon)
  if (!('item' in crafted)) return fail(crafted.reason)
  take(j, orb)
  commit(j, hit.loc, crafted.item)
  bump(j)
  return { ok: true }
}

// §7.2 sigil: reroll one affix value at its own tier. The new value is kept only if it is >= the old one. Cost: 1 sigil_shard + 1 tidestone.
export function applySigil(j: JourneyLike, uid: string, family: AffixFamilyId, rng: () => number): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  if (item.rarity !== 'rare') return fail('sigil needs a rare item')
  const idx = item.affixes.findIndex((a) => a.family === family)
  if (idx < 0) return fail(`no ${family} affix on this item`)
  if ((j.inventory.sigil_shard ?? 0) < 1 || (j.inventory.tidestone ?? 0) < 1) return fail('sigil needs 1 sigil_shard and 1 tidestone')
  const a = item.affixes[idx]
  const reroll = rollValue(AFFIX_FAMILY_BY_ID[family], a.tier, rng)
  const next: ItemInstance = { ...item, affixes: item.affixes.map((x, k) => (k === idx && reroll >= x.value ? { ...x, value: reroll } : x)) }
  take(j, 'sigil_shard')
  take(j, 'tidestone')
  commit(j, hit.loc, next)
  bump(j)
  return { ok: true }
}

// 0.24 pity (PITY in progression.ts; thresholds step up with the band group). On an elite or boss kill, what the pity counters force
// the drop to be, most valuable first. The legendary counter acts inside rollItem (it makes the next rolled rare legendary).
export function pityForce(pity: PityState, kind: Kind, band: Band, ilvl: number): Rarity | 'mythic' | undefined {
  if (kind === 'foot') return undefined
  const g = pityGroup(band)
  const boss60 = kind === 'boss' && ilvl >= ANCESTRAL_MIN_ILVL
  // no Mythic def yet (wave 3): forcing one would roll a plain unique every boss kill, since only a Mythic drop resets the counter
  if (boss60 && band === 'E3' && (pity.mythic ?? 0) >= PITY.mythic && UNIQUES.some((u) => u.mythic)) return 'mythic'
  if (boss60 && (pity.ancestral ?? 0) >= PITY.ancestral) return 'ancestral'
  if (pity.elite >= PITY.unique[g]) return 'unique'
  if ((pity.set ?? 0) >= PITY.set[g]) return 'set'
  return undefined
}

// Call once per kill with what dropped (null = nothing). Counters: legendary counts every rare-or-better drop and resets on a legendary;
// elite (unique), set count elite and boss kills and reset on their own hit; ancestral counts boss kills at ilvl 60+ and resets on an
// ancestral; mythic counts Abyssal boss kills and resets on a Mythic. A reset happens on that drop from any kind of kill. Every unique id that drops is remembered in foundUniques.
export function recordDrop(j: Pick<JourneyLike, 'pity' | 'foundUniques'>, kind: Kind, dropped: ItemInstance | null, band: Band, ilvl: number): void {
  const p = j.pity
  const rar = dropped?.rarity
  if (rar && rar !== 'normal' && rar !== 'magic') p.legendary = rar === 'legendary' ? 0 : (p.legendary ?? 0) + 1
  if (dropped?.uniqueId) {
    j.foundUniques ??= []
    if (!j.foundUniques.includes(dropped.uniqueId)) j.foundUniques.push(dropped.uniqueId)
  }
  const mythic = !!dropped?.uniqueId && !!UNIQUE_BY_ID[dropped.uniqueId]?.mythic
  if (rar === 'unique') p.elite = 0
  if (rar === 'set') p.set = 0
  if (rar === 'ancestral') p.ancestral = 0
  if (mythic) p.mythic = 0
  if (kind === 'foot') return
  if (rar !== 'unique') p.elite += 1
  if (rar !== 'set') p.set = (p.set ?? 0) + 1
  if (kind === 'boss' && ilvl >= ANCESTRAL_MIN_ILVL && rar !== 'ancestral') p.ancestral = (p.ancestral ?? 0) + 1
  if (kind === 'boss' && band === 'E3' && !mythic) p.mythic = (p.mythic ?? 0) + 1
}

// §6.5 equip gate: journey level >= base.reqLevel. The item must be in the stash. Items/* never sets journey.weapon: the caller syncs the school (H8).
// `slot` picks the ring (ring1/ring2) the player chose; the default is targetSlot's first empty ring, else ring1.
export function equipItem(j: JourneyLike, item: ItemInstance, slot?: Slot): Ok {
  const stashIdx = j.stash.findIndex((i) => i.uid === item.uid)
  if (stashIdx < 0) return fail('item is not in the stash')
  const it = j.stash[stashIdx]
  const v = validateItem(it)
  if (!v.ok) return fail(v.reason)
  const base = BASE_BY_ID[it.baseId]
  if (j.level < base.reqLevel) return fail(`needs level ${base.reqLevel}`)
  if (slot && !baseFitsSlot(base, slot)) return fail(`${base.name} does not fit ${slot}`)
  const to = slot ?? targetSlot(j.equipped, it)
  const prev = j.equipped[to]
  j.stash.splice(stashIdx, 1)
  if (prev) j.stash.push(prev)
  j.equipped = { ...j.equipped, [to]: it }
  bump(j)
  return { ok: true }
}

// §9.1 Pack lock: a locked item refuses salvage and annul. Worn or stashed; the item is replaced, not edited (stats memo).
export function toggleLock(j: JourneyLike, uid: string): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  commit(j, hit.loc, { ...hit.item, locked: !hit.item.locked })
  bump(j)
  return { ok: true }
}

// 0.19 character screen: a worn item goes back to the stash while it has room. The weapon slot is never empty (swap it instead).
export function unequipItem(j: JourneyLike, slot: Slot): Ok {
  const it = j.equipped[slot]
  if (!it) return fail('nothing is worn there')
  if (slot === 'weapon') return fail('the weapon slot cannot be empty')
  if (j.stash.length >= STASH_MAX) return fail('the stash is full')
  const next = { ...j.equipped }
  delete next[slot]
  j.equipped = next
  j.stash.push(it)
  bump(j)
  return { ok: true }
}

// §7.3: stash items only (equipped items are unequipped first). Locked items refuse salvage.
export function salvageItem(j: JourneyLike, uid: string): { tidestones: number } | null {
  const idx = j.stash.findIndex((i) => i.uid === uid)
  if (idx < 0) return null
  const item = j.stash[idx]
  if (item.locked) return null
  j.stash.splice(idx, 1)
  const tidestones = SALVAGE_TIDESTONES[item.rarity]
  j.inventory.tidestone = Math.min(9999, (j.inventory.tidestone ?? 0) + tidestones) // stock cap: validJourney quarantines a count above 9999
  return { tidestones }
}

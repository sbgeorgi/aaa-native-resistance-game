// 0.24 wave 3: how items reach the player. The per-kill drop with its once-per-save scripts, War Caches, the trader's rack and the loot
// filter. Pure apart from the journey it is given; every random draw comes from the injected rng (the rack: from its own seed).
import { bandOf, type Band } from '../progression'
import { fee, hash32, isMythic, mulberry32, pityForce, recordDrop } from './craft'
import { BASE_BY_ID, BOSS_CHASE, SALVAGE_TIDESTONES } from './data'
import type { ForgeJourney, Ok } from './forge'
import { rollItem, validateItem, type Kind, type RollOpts } from './generate'
import { STASH_MAX } from './migrate'
import { itemPower, targetSlot } from './stats'
import { LOOT_FILTERS, SLOTS, type FirstRun, type ItemInstance, type JourneyLike, type LootFilter, type Rarity, type VendorState } from './types'

const fail = (reason: string): Ok => ({ ok: false, reason })
const OK: Ok = { ok: true }
const RARE_UP: readonly Rarity[] = ['rare', 'legendary', 'set', 'unique', 'ancestral']
const STOCK_MAX = 9999 // validJourney quarantines an inventory count above this
const give = (j: JourneyLike, id: string, n: number) => { j.inventory[id] = Math.min(STOCK_MAX, (j.inventory[id] ?? 0) + n) }
const slotOf = (it: ItemInstance) => BASE_BY_ID[it.baseId].slot
const remember = (j: JourneyLike, it: ItemInstance) => {
  if (it.uniqueId && !j.foundUniques?.includes(it.uniqueId)) j.foundUniques = [...(j.foundUniques ?? []), it.uniqueId]
}
// Roll until one passes. Falls back to a plain rare: a slot always holds one.
function until(opts: RollOpts, ok: (it: ItemInstance) => boolean): ItemInstance {
  for (let i = 0; i < 400; i++) {
    const it = rollItem(opts)
    if (it && ok(it)) return it
  }
  return rollItem({ ...opts, kind: 'boss', al: undefined, forceRarity: 'rare' })!
}

// ---------- the kill drop ----------
const KIND_ILVL: Readonly<Record<Kind, number>> = { foot: 0, elite: 2, boss: 3 }
export const FIRST_DROPS = 3 // the first drops of a save are never plain
export const newFirstRun = (played: boolean): FirstRun => (played ? { drops: FIRST_DROPS, elite: true, owed: true } : { drops: 0, elite: false, owed: false })

export function rollDrop(j: JourneyLike, kind: Kind, o: { al: number; magicFind: number; rng: () => number; bossId?: string }): ItemInstance | null {
  const { al, rng } = o, ilvl = al + KIND_ILVL[kind], band = bandOf(al), first = j.firstRun
  const opts: RollOpts = {
    ilvl, slot: SLOTS[Math.floor(rng() * SLOTS.length)], kind, magicFind: o.magicFind, rng, forceRarity: pityForce(j.pity, kind, band, ilvl),
    band, school: j.weapon, pity: j.pity, seen: j.foundUniques, al, level: j.level, bossId: o.bossId,
  }
  let item: ItemInstance | null
  const elite = first && kind === 'elite' && !first.elite
  if (first && (elite || (kind === 'boss' && first.owed && !opts.forceRarity))) {
    // the first elite, and the first boss of a save from before 0.24, leave a rare weapon for the school in hand.
    // A pity drop due on that elite waits for the next one
    item = until({ ...opts, slot: 'weapon', kind: 'boss', al: undefined, forceRarity: 'rare' }, (it) => BASE_BY_ID[it.baseId].weaponSchool === j.weapon)
    j.firstRun = { ...first, elite: first.elite || !!elite, owed: elite ? first.owed : false }
    if (elite) give(j, 'orb_transmute', 1)
  } else item = rollItem(opts)
  if (item && j.firstRun && j.firstRun.drops < FIRST_DROPS) {
    if (item.rarity === 'normal') item = until({ ...opts, slot: slotOf(item), kind: 'boss', al: undefined, forceRarity: 'magic' }, () => true)
    j.firstRun = { ...j.firstRun, drops: j.firstRun.drops + 1 }
  }
  recordDrop(j, kind, item, band, ilvl)
  const ember = BOSS_CHASE[o.bossId ?? '']?.ember
  if (ember && kind === 'boss' && rng() < ember) give(j, 'ember_shard', 1)
  return item
}

// ---------- War Caches (spec 4.4): three cards in three different slots; the player keeps one and the others become tidestones ----------
export const CACHE_CARDS = 3
export const CACHES_MAX = 50
const CACHE_SLOTS = SLOTS.filter((s) => s !== 'ring2')
export function rollCache(
  source: 'boss' | 'vendor', o: { ilvl: number; band: Band; magicFind: number; school?: number; seen?: readonly string[]; bossId?: string; legendary?: number; rng: () => number },
): ItemInstance[] {
  const pool = [...CACHE_SLOTS]
  return Array.from({ length: CACHE_CARDS }, (_, i) => {
    const slot = pool.splice(Math.floor(o.rng() * pool.length), 1)[0]
    const opts: RollOpts = { ilvl: o.ilvl, slot, kind: source === 'boss' ? 'boss' : 'elite', magicFind: o.magicFind, rng: o.rng, band: o.band, school: o.school, seen: o.seen, bossId: o.bossId }
    // a boss cache holds at least one legendary and nothing below rare; a Mythic falls only from the boss itself
    if (source === 'boss' && i < (o.legendary ?? 1)) return until({ ...opts, forceRarity: 'legendary' }, () => true)
    return until(opts, (it) => slotOf(it) === slot && !isMythic(it) && (source === 'vendor' || RARE_UP.includes(it.rarity)))
  })
}
// al: the area level of the boss that fell. first: the cache at the end of the Prologue, three legendaries at item level 6.
export function grantCache(j: JourneyLike, o: { al: number; magicFind: number; rng: () => number; bossId?: string; first?: boolean }): boolean {
  if ((j.caches?.length ?? 0) >= CACHES_MAX) return false
  const cards = rollCache('boss', {
    ilvl: o.first ? 6 : Math.max(6, o.al + 3), band: bandOf(o.al), magicFind: o.magicFind, school: j.weapon, seen: j.foundUniques, bossId: o.bossId, legendary: o.first ? CACHE_CARDS : 1, rng: o.rng,
  })
  j.caches = [...(j.caches ?? []), cards]
  return true
}
// Keep one card of the oldest cache
export function takeCard(j: JourneyLike, card: number): Ok & { item?: ItemInstance; tidestones?: number } {
  const [cards, ...rest] = j.caches ?? []
  const item = cards?.[card]
  if (!item) return fail('no such card')
  if (j.stash.length >= STASH_MAX) return fail('the stash is full')
  const tidestones = cards.reduce((s, it) => s + (it === item ? 0 : SALVAGE_TIDESTONES[it.rarity]), 0)
  j.caches = rest
  j.stash.push(item)
  remember(j, item)
  give(j, 'tidestone', tidestones)
  return { ok: true, item, tidestones }
}

// ---------- the trader (spec 4.4) ----------
export const RACK_SIZE = 6
const PRICE_STEP = 1.5 // each restock or cache costs this much more until the next finished mission
const rareFee = (level: number) => fee({ ilvl: level, rarity: 'rare' } as ItemInstance)
const BOUGHT = { pol: 0, foc: 0, enc: 0, n: 1 } // a bought item counts as crafted: salvaging it pays no bonus
export function vendorOf(j: JourneyLike): VendorState {
  return (j.vendor ??= { seed: Math.floor(Math.random() * 2 ** 32), gen: 0, restocks: 0, level: j.level, caches: 0, sold: [] })
}
// Fresh stock and first prices: a mission or an expedition ended
export function newStock(j: JourneyLike): void {
  const v = vendorOf(j)
  j.vendor = { seed: v.seed, gen: v.gen + 1, restocks: 0, level: j.level, caches: 0, sold: [] }
}
// Six items of the band's foot row, rare at best. The same save, stock and restock count always lay out the same rack.
export function vendorRack(j: JourneyLike): ItemInstance[] {
  const v = vendorOf(j), key = `${v.seed}:${v.gen}:${v.restocks}`, rng = mulberry32(hash32(key))
  return Array.from({ length: RACK_SIZE }, (_, i) => {
    const ilvl = Math.min(73, v.level + Math.floor(rng() * 4)), slot = SLOTS[Math.floor(rng() * SLOTS.length)]
    const it = until({ ilvl, slot, kind: 'foot', magicFind: 0, rng, band: bandOf(v.level), school: j.weapon }, (x) => ['normal', 'magic', 'rare'].includes(x.rarity))
    return { ...it, uid: `v${hash32(key).toString(36)}-${i}`, cx: { ...BOUGHT } }
  })
}
export const rackPrice = (item: ItemInstance) => 6 * fee(item)
export const restockPrice = (j: JourneyLike) => Math.ceil(2 * rareFee(j.level) * PRICE_STEP ** vendorOf(j).restocks)
export const cachePrice = (j: JourneyLike) => Math.ceil(20 * rareFee(j.level) * PRICE_STEP ** vendorOf(j).caches)
export function buyRack(j: ForgeJourney, i: number): Ok {
  const v = vendorOf(j), item = vendorRack(j)[i]
  if (!item || v.sold.includes(i)) return fail('that is sold')
  const cost = rackPrice(item)
  if (j.gold < cost) return fail(`it costs ${cost} guanín`)
  if (j.stash.length >= STASH_MAX) return fail('the stash is full')
  j.gold -= cost
  j.vendor = { ...v, sold: [...v.sold, i] }
  j.stash.push(item)
  return OK
}
export function restockRack(j: ForgeJourney): Ok {
  const v = vendorOf(j), cost = restockPrice(j)
  if (j.gold < cost) return fail(`new stock costs ${cost} guanín`)
  j.gold -= cost
  j.vendor = { ...v, restocks: v.restocks + 1, sold: [] }
  return OK
}
export function buyCache(j: ForgeJourney, magicFind: number, rng: () => number): Ok {
  const v = vendorOf(j), cost = cachePrice(j)
  if ((j.caches?.length ?? 0) >= CACHES_MAX) return fail('open the caches you hold first')
  if (j.gold < cost) return fail(`a cache costs ${cost} guanín`)
  j.gold -= cost
  j.vendor = { ...v, caches: v.caches + 1 }
  const cards = rollCache('vendor', { ilvl: Math.min(73, j.level + Math.floor(rng() * 4)), band: bandOf(j.level), magicFind, school: j.weapon, seen: j.foundUniques, rng })
  j.caches = [...(j.caches ?? []), cards.map((it) => ({ ...it, cx: { ...BOUGHT } }))]
  return OK
}

// ---------- the loot filter (spec 4.5): what it hides stays on the ground; it never destroys anything ----------
export const FILTER_LABEL = { all: 'All', smart: 'Smart', chase: 'Chase' } as const
export const FILTER_HELP = {
  all: 'Everything is shown and picked up.',
  smart: 'Rare and better always. Magic only when it beats what you wear. Plain items stay hidden from area level 6.',
  chase: 'Only legendaries, set pieces, uniques and ancestrals.',
} as const
export const FILTER_OFFER_LEVEL = 8
export function nextLootFilter(j: JourneyLike): LootFilter {
  return (j.lootFilter = LOOT_FILTERS[(LOOT_FILTERS.indexOf(j.lootFilter ?? 'all') + 1) % LOOT_FILTERS.length])
}
export function filterHides(j: Pick<JourneyLike, 'equipped' | 'lootFilter'>, item: ItemInstance, al: number): boolean {
  const f = j.lootFilter ?? 'all'
  if (f === 'all') return false
  if (item.rarity === 'normal') return f === 'chase' || al >= 6
  if (item.rarity === 'rare') return f === 'chase'
  if (item.rarity !== 'magic') return false
  if (f === 'chase') return true
  const worn = j.equipped[targetSlot(j.equipped, item)]
  return !!worn && itemPower(item) <= itemPower(worn)
}

// ---------- load ----------
const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0
const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const itemFine = (v: unknown): boolean => {
  try { return rec(v) && typeof v.uid === 'string' && Array.isArray(v.affixes) && validateItem(v as unknown as ItemInstance).ok } catch { return false }
}
// Fills and checks the wave 3 fields of a parsed save. A bad field goes back to its default and the save still loads.
export function cleanRewards(j: Record<string, unknown>): void {
  j.caches = (Array.isArray(j.caches) ? j.caches : []).filter((c) => Array.isArray(c) && c.length === CACHE_CARDS && c.every(itemFine)).slice(0, CACHES_MAX)
  const v = j.vendor
  if (!rec(v) || !['seed', 'gen', 'restocks', 'level', 'caches'].every((k) => count(v[k])) || (v.level as number) < 1 || !Array.isArray(v.sold) || !v.sold.every((i) => count(i) && i < RACK_SIZE)) j.vendor = null
  if (!(LOOT_FILTERS as readonly unknown[]).includes(j.lootFilter)) j.lootFilter = 'all'
  const f = j.firstRun
  if (!rec(f) || !count(f.drops) || typeof f.elite !== 'boolean' || typeof f.owed !== 'boolean')
    j.firstRun = newFirstRun((typeof j.level === 'number' && j.level > 1) || (typeof j.mission === 'number' && j.mission > 0))
}

// The Armory bench (0.19): attributes, sockets, gems, aspects, tempering, masterwork, junk and the gear vault.
// Same rules as craft.ts: a mutator never edits an item in place. It replaces the item object (and the equipped map or the
// stash array that holds it), bumps gearVersion, and returns Ok. A locked item refuses every change except toggleJunk.
// Every mutator checks everything first and changes nothing when it refuses.
import { fee, hash32, mulberry32, salvageItem } from './craft'
import { rollItem, rollRarity } from './generate'
import { bandOf, type Band } from '../progression'
import {
  ASPECT_BY_ID, aspectSlots, BASE_BY_ID, GEM_BY_ID, INVOCATION_BY_ID, MANUAL_BY_ID, MW_COST, RITE_BY_ID, SALVAGE_TIDESTONES, SOCKET_MAX, TEMPER_CHARGES,
  TEMPER_MAX,
} from './data'
import { STASH_MAX } from './migrate'
import { logFind } from './collection'
import { MW_MAX_RANK, attrPointsLeft } from './stats'
import { ATTR_KEYS, SLOTS, type AttrKey, type ItemInstance, type JourneyLike, type Rarity, type Slot } from './types'

export type Ok = { ok: true } | { ok: false; reason: string }
export type ForgeJourney = JourneyLike & { gearVersion?: number; gold: number }

export const GEAR_VAULT_MAX = 200
export const respecCost = (level: number) => (level < 20 ? 0 : 20 * level) // free while the build is being learned (spec 6.4)
export const GEM_COMBINE_COUNT = 3
export const GEM_MAX_GRADE = 5
export const EXTRACT_ESSENCE = 3                                                       // essence an extracted aspect gives
export const unsocketCost = (level: number) => 10 * level                              // gold to take a gem or glyph out
export const imprintCost = (item: ItemInstance) => ({ essence: 4, gold: 300 + 30 * item.ilvl })
export const temperCost = (item: ItemInstance) => 50 + 10 * item.ilvl                  // gold, besides a charge and a whetstone
export const mwResetCost = (item: ItemInstance) => 100 * (item.mw?.rank ?? 0)          // gold
export const TEMPER_RARITIES: readonly Rarity[] = ['rare', 'legendary', 'unique', 'set', 'ancestral']
const STOCK_MAX = 9999 // validJourney quarantines an inventory count above this

type Loc = { where: 'equipped'; slot: Slot } | { where: 'stash'; index: number } | { where: 'vault'; index: number }
const fail = (reason: string): Ok => ({ ok: false, reason })
const OK: Ok = { ok: true }

function bump(j: ForgeJourney) {
  if (typeof j.gearVersion === 'number') j.gearVersion += 1
}

function locate(j: ForgeJourney, uid: string, where: readonly Loc['where'][] = ['equipped', 'stash']): { loc: Loc; item: ItemInstance } | null {
  if (where.includes('equipped')) {
    for (const slot of SLOTS) {
      const it = j.equipped[slot]
      if (it && it.uid === uid) return { loc: { where: 'equipped', slot }, item: it }
    }
  }
  if (where.includes('stash')) {
    const index = j.stash.findIndex((i) => i.uid === uid)
    if (index >= 0) return { loc: { where: 'stash', index }, item: j.stash[index] }
  }
  if (where.includes('vault')) {
    const index = (j.gearVault ?? []).findIndex((i) => i.uid === uid)
    if (index >= 0) return { loc: { where: 'vault', index }, item: (j.gearVault as ItemInstance[])[index] }
  }
  return null
}

// Replace the item where it sits. Bumps gearVersion only when it is worn (nothing else reads a stashed item's stats).
function commit(j: ForgeJourney, loc: Loc, next: ItemInstance) {
  if (loc.where === 'equipped') { j.equipped = { ...j.equipped, [loc.slot]: next }; bump(j) }
  else if (loc.where === 'stash') j.stash[loc.index] = next
  else (j.gearVault as ItemInstance[])[loc.index] = next
}

const have = (j: ForgeJourney, id: string, n = 1) => (j.inventory[id] ?? 0) >= n
const take = (j: ForgeJourney, id: string, n = 1) => { j.inventory[id] = (j.inventory[id] ?? 0) - n }
const give = (j: ForgeJourney, id: string, n = 1) => { j.inventory[id] = Math.min(STOCK_MAX, (j.inventory[id] ?? 0) + n) }
const slotOf = (hit: { loc: Loc; item: ItemInstance }): Slot => (hit.loc.where === 'equipped' ? hit.loc.slot : BASE_BY_ID[hit.item.baseId].slot)
const zeroAttrs = (): Record<AttrKey, number> => ({ might: 0, grace: 0, lore: 0, resolve: 0 })
const round2 = (x: number) => Math.round(x * 100) / 100

// ---- attributes ----
export function allocateAttr(j: ForgeJourney, attr: AttrKey, n = 1): Ok {
  if (!ATTR_KEYS.includes(attr)) return fail('unknown attribute')
  if (!Number.isInteger(n) || n < 1) return fail('spend at least 1 point')
  if (attrPointsLeft(j) < n) return fail('not enough unspent attribute points')
  j.attrs = { ...zeroAttrs(), ...j.attrs, [attr]: (j.attrs?.[attr] ?? 0) + n }
  bump(j)
  return OK
}
export function respecAttrs(j: ForgeJourney): Ok {
  if (!ATTR_KEYS.some((k) => (j.attrs?.[k] ?? 0) > 0)) return fail('no attribute points to refund')
  const cost = respecCost(j.level)
  if (j.gold < cost) return fail(`a respec costs ${cost} guanín`)
  j.gold -= cost
  j.attrs = zeroAttrs()
  bump(j)
  return OK
}

// ---- sockets, gems and glyphs ----
export const socketCap = (item: ItemInstance): number => {
  const base = BASE_BY_ID[item.baseId]
  return base ? base.maxSockets ?? SOCKET_MAX[base.slot] : 0
}
export function addSocket(j: ForgeJourney, uid: string): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  if (hit.item.locked) return fail('the item is locked')
  if (hit.item.brand) return fail('a branded item takes no craft')
  const sockets = hit.item.sockets ?? []
  if (sockets.length >= socketCap(hit.item)) return fail('the item has all the sockets it can hold')
  if (!have(j, 'prism')) return fail('a socket needs a tide prism')
  take(j, 'prism')
  commit(j, hit.loc, { ...hit.item, sockets: [...sockets, null] })
  return OK
}
export function socketInto(j: ForgeJourney, uid: string, index: number, id: string): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  if (hit.item.locked) return fail('the item is locked')
  const gem = GEM_BY_ID[id]
  const glyph = RITE_BY_ID[id] ? 'rite' : INVOCATION_BY_ID[id] ? 'invocation' : null
  if (!gem && !glyph) return fail('that cannot be socketed')
  if (!have(j, id)) return fail('you do not hold that')
  if (gem && j.level < gem.reqLevel) return fail(`${gem.name} needs level ${gem.reqLevel}`)
  const sockets = hit.item.sockets ?? []
  if (!Number.isInteger(index) || index < 0 || index >= sockets.length) return fail('no such socket')
  if (sockets[index]) return fail('the socket is taken')
  if (glyph === 'rite' && sockets.some((s) => s && RITE_BY_ID[s])) return fail('the item already holds a rite')
  if (glyph === 'invocation' && sockets.some((s) => s && INVOCATION_BY_ID[s])) return fail('the item already holds an invocation')
  take(j, id)
  commit(j, hit.loc, { ...hit.item, sockets: sockets.map((s, i) => (i === index ? id : s)) })
  return OK
}
export function unsocket(j: ForgeJourney, uid: string, index: number): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  if (hit.item.locked) return fail('the item is locked')
  const sockets = hit.item.sockets ?? []
  const id = Number.isInteger(index) ? sockets[index] : null
  if (!id) return fail('that socket is empty')
  const cost = unsocketCost(j.level)
  if (j.gold < cost) return fail(`taking it out costs ${cost} guanín`)
  j.gold -= cost
  give(j, id)
  commit(j, hit.loc, { ...hit.item, sockets: sockets.map((s, i) => (i === index ? null : s)) })
  return OK
}
export function combineGems(j: ForgeJourney, id: string): Ok {
  const gem = GEM_BY_ID[id]
  if (!gem) return fail('that is not a gem')
  if (gem.grade >= GEM_MAX_GRADE) return fail('a top-grade gem cannot be combined')
  if (!have(j, id, GEM_COMBINE_COUNT)) return fail(`combining needs ${GEM_COMBINE_COUNT} gems of the same kind and grade`)
  take(j, id, GEM_COMBINE_COUNT)
  give(j, `gem_${gem.kind}_${gem.grade + 1}`)
  return OK
}

// ---- aspects ----
export function extractAspect(j: ForgeJourney, uid: string): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  if (hit.loc.where === 'equipped') return fail('take the item off first')
  if (hit.item.rarity !== 'legendary' || !hit.item.aspect) return fail('only a legendary item holds an aspect')
  if (hit.item.locked || hit.item.fav) return fail(hit.item.locked ? 'the item is locked' : 'a favourite is never destroyed')
  const { id, roll } = hit.item.aspect
  for (const s of hit.item.sockets ?? []) if (s) give(j, s, 1)
  j.stash.splice((hit.loc as { index: number }).index, 1)
  j.codex = { ...j.codex, [id]: Math.max(j.codex?.[id] ?? 0, roll) }
  give(j, 'essence', EXTRACT_ESSENCE)
  return OK
}
export function imprintAspect(j: ForgeJourney, uid: string, aspectId: string): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  if (hit.item.locked) return fail('the item is locked')
  if (hit.item.brand) return fail('a branded item takes no craft')
  const def = ASPECT_BY_ID[aspectId]
  const roll = j.codex?.[aspectId]
  if (!def || roll === undefined) return fail('that aspect is not in your codex')
  if (hit.item.rarity !== 'rare' && hit.item.rarity !== 'legendary') return fail('only a rare or legendary item takes an aspect')
  if (!aspectSlots(def).includes(slotOf(hit))) return fail(`${def.name} does not fit this slot`)
  const cost = imprintCost(hit.item)
  if (!have(j, 'essence', cost.essence)) return fail(`an imprint needs ${cost.essence} essence`)
  if (j.gold < cost.gold) return fail(`an imprint costs ${cost.gold} guanín`)
  take(j, 'essence', cost.essence)
  j.gold -= cost.gold
  commit(j, hit.loc, { ...hit.item, rarity: 'legendary', aspect: { id: aspectId, roll } })
  return OK
}

// ---- tempering ----
export function learnManual(j: ForgeJourney, manualId: string): Ok {
  if (!MANUAL_BY_ID[manualId]) return fail('that is not a manual')
  if (j.manuals?.includes(manualId)) return fail('you already know that manual')
  if (!have(j, manualId)) return fail('you do not hold that manual')
  take(j, manualId)
  j.manuals = [...(j.manuals ?? []), manualId]
  return OK
}
export function temperItem(j: ForgeJourney, uid: string, manualId: string, rng: () => number): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  if (item.locked) return fail('the item is locked')
  if (hit.item.brand) return fail('a branded item takes no craft')
  if (!TEMPER_RARITIES.includes(item.rarity)) return fail('only a rare or better item can be tempered')
  const manual = MANUAL_BY_ID[manualId]
  if (!manual || !j.manuals?.includes(manualId)) return fail('you have not learned that manual')
  if (!manual.slots.includes(slotOf(hit))) return fail(`${manual.name} cannot temper this slot`)
  const left = item.temperLeft ?? TEMPER_CHARGES
  if (left < 1) return fail('the item has no temper charges left')
  const tempers = item.tempers ?? []
  const same = tempers.findIndex((t) => MANUAL_BY_ID[t.manual]?.category === manual.category)
  if (same < 0 && tempers.length >= TEMPER_MAX) return fail('the item holds two tempers: use a manual of a category it already has')
  const gold = temperCost(item)
  if (!have(j, 'whetstone')) return fail('tempering needs a whetstone')
  if (j.gold < gold) return fail(`tempering costs ${gold} guanín`)
  const index = Math.min(manual.pool.length - 1, Math.floor(rng() * manual.pool.length))
  const { lo, hi } = manual.pool[index]
  const roll = { manual: manualId, index, value: round2(lo + rng() * (hi - lo)) }
  take(j, 'whetstone')
  j.gold -= gold
  commit(j, hit.loc, { ...item, temperLeft: left - 1, tempers: same < 0 ? [...tempers, roll] : tempers.map((t, i) => (i === same ? roll : t)) })
  return OK
}

// ---- masterwork ----
export function masterwork(j: ForgeJourney, uid: string, rng: () => number): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  if (item.locked) return fail('the item is locked')
  if (hit.item.brand) return fail('a branded item takes no craft')
  const rank = item.mw?.rank ?? 0
  if (rank >= MW_MAX_RANK) return fail('the item is at the top masterwork rank')
  const slots = item.affixes.length + (item.tempers?.length ?? 0)
  if (!slots) return fail('the item has no rolled affix to improve')
  const cost = MW_COST[rank]
  if (j.gold < cost.gold) return fail(`masterwork rank ${rank + 1} costs ${cost.gold} guanín`)
  for (const [id, n] of Object.entries(cost.mats)) if (!have(j, id, n)) return fail(`masterwork rank ${rank + 1} needs ${n} ${id}`)
  j.gold -= cost.gold
  for (const [id, n] of Object.entries(cost.mats)) take(j, id, n)
  const crits = item.mw?.crits ?? []
  const next = rank + 1
  commit(j, hit.loc, { ...item, mw: { rank: next, crits: next % 4 === 0 ? [...crits, Math.min(slots - 1, Math.floor(rng() * slots))] : [...crits] } })
  return OK
}
export function resetMasterwork(j: ForgeJourney, uid: string): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  if (hit.item.locked) return fail('the item is locked')
  if (hit.item.brand) return fail('a branded item takes no craft')
  if (!hit.item.mw) return fail('the item has no masterwork')
  const cost = mwResetCost(hit.item)
  if (j.gold < cost) return fail(`clearing the masterwork costs ${cost} guanín`)
  j.gold -= cost
  const next = { ...hit.item }
  delete next.mw
  commit(j, hit.loc, next)
  return OK
}

// ---- junk and vault ----
export function toggleJunk(j: ForgeJourney, uid: string): Ok {
  const hit = locate(j, uid, ['stash'])
  if (!hit) return fail('only a stashed item can be marked as junk')
  if (!hit.item.junk && hit.item.locked) return fail('a locked item cannot be junk')
  if (!hit.item.junk && hit.item.fav) return fail('a favourite cannot be junk')
  commit(j, hit.loc, { ...hit.item, junk: !hit.item.junk })
  return OK
}
export function salvageJunk(j: ForgeJourney): { count: number; tidestones: number } {
  let count = 0
  let tidestones = 0
  for (const uid of j.stash.filter((i) => i.junk).map((i) => i.uid)) {
    const r = salvageItem(j, uid)
    if (r) { count += 1; tidestones += r.tidestones }
  }
  return { count, tidestones }
}
export function moveToVault(j: ForgeJourney, uid: string): Ok {
  const hit = locate(j, uid, ['stash'])
  if (!hit) return fail('item is not in the stash')
  if ((j.gearVault?.length ?? 0) >= GEAR_VAULT_MAX) return fail('the vault is full')
  j.stash.splice((hit.loc as { index: number }).index, 1)
  j.gearVault = [...(j.gearVault ?? []), hit.item]
  return OK
}
export function moveFromVault(j: ForgeJourney, uid: string): Ok {
  const hit = locate(j, uid, ['vault'])
  if (!hit) return fail('item is not in the vault')
  if (j.stash.length >= STASH_MAX) return fail('the stash is full')
  j.gearVault = (j.gearVault as ItemInstance[]).filter((i) => i.uid !== uid)
  j.stash.push(hit.item)
  return OK
}

// ---- War Cache and vendor (spec 4.4) ----
export const CACHE_CARDS = 3
export const RACK_SIZE = 6
const VENDOR_ILVL_CAP = 73
// Anything bought counts as crafted: it gets no salvage bonus
const bought = (item: ItemInstance): ItemInstance => ({ ...item, cx: { pol: 0, foc: 0, enc: 0, n: 1 } })
const vendorIlvl = (level: number, rng: () => number) => Math.min(VENDOR_ILVL_CAP, level + Math.floor(rng() * 4))

// Three cards on three different slots. A boss cache is rare or better with `legendary` cards forced legendary; a vendor cache rolls
// the elite row, which holds no Mythic and no guaranteed legendary. The caller passes the item level.
export function openCache(
  source: 'boss' | 'vendor', ilvl: number, band: Band, magicFind: number, school: number, rng: () => number, legendary = source === 'boss' ? 1 : 0,
): ItemInstance[] {
  const open: Slot[] = SLOTS.filter((s) => s !== 'ring2'), // a ring base rolls as ring1
    used = new Set<Slot>(),
    cards: ItemInstance[] = []
  while (cards.length < CACHE_CARDS && open.length) {
    const slot = open.splice(Math.floor(rng() * open.length), 1)[0]
    const card = rollItem({
      ilvl, slot, kind: source === 'boss' ? 'boss' : 'elite', magicFind, rng, band, school, sure: true,
      forceRarity: cards.length < legendary ? 'legendary' : undefined,
    })!
    const at = BASE_BY_ID[card.baseId].slot // a rarity with no base in the slot moves the roll, so check where it landed
    if (used.has(at)) continue
    used.add(at)
    cards.push(card)
  }
  return cards
}

const vendorOf = (j: ForgeJourney) => (j.vendor ??= { restocks: 0, caches: 0, taken: [] })
const rareFee = (level: number) => Math.ceil((20 + 6 * level) * 1.5)
export const rackPrice = (item: ItemInstance) => 6 * fee(item)
export const restockCost = (j: ForgeJourney) => Math.round(2 * rareFee(j.level) * 1.5 ** vendorOf(j).restocks)
export const cachePrice = (j: ForgeJourney) => Math.round(20 * rareFee(j.level) * 1.5 ** vendorOf(j).caches)
// Six items, rare at most, the same for the same save and restock count: the seed is kept on the journey
export function vendorRack(j: ForgeJourney, restocks: number, band: Band = bandOf(j.level)): ItemInstance[] {
  const seed = (vendorOf(j).seed ??= Math.floor(Math.random() * 0x100000000))
  const rng = mulberry32(hash32(`rack:${seed}:${restocks}`))
  return Array.from({ length: RACK_SIZE }, () => {
    const slot = SLOTS[Math.floor(rng() * SLOTS.length)],
      ilvl = vendorIlvl(j.level, rng),
      r = rollRarity('foot', 0, ilvl, slot, rng, undefined, band)
    return bought(rollItem({
      ilvl, slot, kind: 'foot', magicFind: 0, rng, band, school: j.weapon, sure: true, forceRarity: r === 'normal' || r === 'magic' ? r : 'rare',
    })!)
  })
}
export function buyRack(j: ForgeJourney, index: number, band?: Band): Ok {
  const v = vendorOf(j), item = vendorRack(j, v.restocks, band)[index]
  if (!item || v.taken.includes(index)) return fail('sold')
  const price = rackPrice(item)
  if (j.gold < price) return fail(`this costs ${price} guanín`)
  if (j.stash.length >= STASH_MAX) return fail('the bag is full')
  j.gold -= price
  j.stash.push(item)
  v.taken.push(index)
  return OK
}
export function restockVendor(j: ForgeJourney): Ok {
  const cost = restockCost(j)
  if (j.gold < cost) return fail(`a restock costs ${cost} guanín`)
  const v = vendorOf(j)
  j.gold -= cost
  v.restocks++
  v.taken = []
  return OK
}
export function buyCache(j: ForgeJourney, rng: () => number, band: Band = bandOf(j.level)): Ok {
  if (j.cache?.length) return fail('open the waiting War Cache first')
  const price = cachePrice(j)
  if (j.gold < price) return fail(`a War Cache costs ${price} guanín`)
  j.gold -= price
  j.cache = openCache('vendor', vendorIlvl(j.level, rng), band, 0, j.weapon ?? 1, rng).map(bought)
  vendorOf(j).caches++
  return OK
}
// Pick one card of the first waiting cache; the other two become tidestones
export function claimCache(j: ForgeJourney, index: number): Ok {
  const cards = (j.cache ?? []).slice(0, CACHE_CARDS), pick = cards[index]
  if (!pick) return fail('no such card')
  if (j.stash.length >= STASH_MAX) return fail('the bag is full')
  j.stash.push(pick)
  logFind(j, pick)
  for (const card of cards) if (card !== pick) give(j, 'tidestone', SALVAGE_TIDESTONES[card.rarity])
  j.cache = (j.cache ?? []).slice(CACHE_CARDS)
  return OK
}

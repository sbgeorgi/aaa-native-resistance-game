// Crafting, salvage, equip and pity (SPEC2 §6.5, §7.1-7.3). Pure apart from the journey it is given.
// Every change replaces the equipped map (or stash slot) instead of editing an item; gearVersion is bumped when the journey has one.
import { ANCESTRAL_MIN_ILVL, LEGENDARY_CHANCE, LEGENDARY_MIN_ILVL, PITY, bandOf, pickCurrency, pityGroup, type Band } from '../progression'
import { AFFIX_FAMILY_BY_ID, ASPECT_BY_ID, BASE_BY_ID, EMBER_LINES, RARITY_COLORS, SALVAGE_TIDESTONES, SET_BY_ID, SOCKET_MAX, UNIQUES, UNIQUE_BY_ID, baseFitsSlot } from './data'
import {
  ANCESTRAL_SLOTS, CRAFT_LIMIT, OVERFLOW_MULT, affixBounds, affixCapacity, fillAffixes, legalFamilies, pickFamily, pickTier, rollItem, rollRarity, rollValue,
  validateItem,
} from './generate'
import { STASH_MAX } from './migrate'
import { targetSlot } from './stats'
import {
  SLOTS, type AffixFamilyDef, type AffixFamilyId, type AffixRoll, type AffixTag, type BrandOutcome, type CraftHeat, type ItemInstance, type JourneyLike,
  type OrbId, type PityState, type Rarity, type Slot,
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

// ---------- 0.24 shared craft rules (spec 5.1) ----------
// fee: gold, from the item level and the item's rarity. A Mythic pays the 4x row.
export const RARITY_FEE: Readonly<Record<Rarity, number>> = { normal: 0.5, magic: 1, rare: 1.5, legendary: 2, set: 2.5, unique: 3, ancestral: 3 }
const MYTHIC_FEE = 4
// "Aspect of the Counterstrike" on a Macana reads "Macana of the Counterstrike"; "Cacique's Aspect" reads "Cacique's Macana".
export function itemName(it: ItemInstance) {
  const base = BASE_BY_ID[it.baseId]?.name ?? it.baseId
  if (it.uniqueId && UNIQUE_BY_ID[it.uniqueId]) return UNIQUE_BY_ID[it.uniqueId].name
  if (it.setId && SET_BY_ID[it.setId]) return `${SET_BY_ID[it.setId].name} ${base}`
  const asp = it.aspect ? ASPECT_BY_ID[it.aspect.id] : undefined
  if (asp && it.rarity === 'legendary') {
    const of = /^Aspect of (.+)$/.exec(asp.name)
    if (of) return `${base} of ${of[1]}`
    const poss = /^(.+) Aspect$/.exec(asp.name)
    if (poss) return `${poss[1]} ${base}`
  }
  return base
}
export const isMythic = (item: ItemInstance): boolean => !!item.uniqueId && !!UNIQUE_BY_ID[item.uniqueId]?.mythic
// What the player reads for an item's rarity: a Mythic is a unique by rarity id but never says Unique.
export const rarityLabel = (item: ItemInstance): string => (isMythic(item) ? 'Mythic' : RARITY_COLORS[item.rarity].label)
export function fee(item: ItemInstance): number {
  return Math.ceil((20 + 6 * item.ilvl) * (isMythic(item) ? MYTHIC_FEE : RARITY_FEE[item.rarity]))
}
export function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
// A craft is a pure function of the item and its craft count (cx.n), so a reload gives the same result and a failed look cannot be rerolled for free.
export const craftRng = (item: ItemInstance): (() => number) => mulberry32(hash32(`${item.uid}:${item.cx?.n ?? 0}`))
const heat = (item: ItemInstance): CraftHeat => item.cx ?? { pol: 0, foc: 0, enc: 0, n: 0 }
const RICH = new Set<Rarity>(['rare', 'legendary', 'set', 'unique', 'ancestral']) // "rare and better" for Focus, Enchant, Seal
const branded = (item: ItemInstance) => !!item.brand
const REFUSED = 'a branded item cannot be crafted'
const OPEN_OFFER = 'resolve the open enchant offer first' // a craft bumps cx.n, which re-rolls the offer, so every craft but the pick waits
const sealedOf = (item: ItemInstance) => item.affixes.findIndex((a) => a.family === item.sealed)
// Most affixes this item can hold: its rarity's maximum (validateItem), clamped to what its slot can carry
const maxAffixes = (item: ItemInstance) =>
  Math.min({ normal: 0, magic: 2, rare: 6, legendary: 6, unique: 2, set: 2, ancestral: 6 }[item.rarity], affixCapacity(BASE_BY_ID[item.baseId].slot))
const round2 = (x: number) => Math.round(x * 100) / 100
const rangedMods = (item: ItemInstance) => (item.uniqueId ? UNIQUE_BY_ID[item.uniqueId]?.mods ?? [] : []).filter((m) => m.lo !== undefined && m.hi !== undefined).length

function pay(j: JourneyLike, gold: number): boolean {
  const g = j as JourneyLike & { gold?: number }
  if ((g.gold ?? 0) < gold) return false
  g.gold = (g.gold ?? 0) - gold
  return true
}
const gold = (j: JourneyLike) => (j as JourneyLike & { gold?: number }).gold ?? 0

// A new affix: a family chosen by weight from `pool`, rolled at a tier from its first tier up
function rollAffix(pool: readonly AffixFamilyDef[], ilvl: number, rng: () => number): AffixRoll {
  const fam = pickFamily(pool, rng)
  const tier = pickTier(ilvl, rng, fam.firstTier)
  return { family: fam.id, side: fam.side, tier, value: rollValue(fam, tier, rng) }
}

// Pure orb transform. Returns the crafted item, or the reason it cannot be applied.
// school: the weapon school in hand, the only one whose dmgInc_schoolN line may roll (generate.ts legalFamilies)
function craftOrb(item: ItemInstance, orb: OrbId, rng: () => number, school?: number): { item: ItemInstance } | { reason: string } {
  const slot = BASE_BY_ID[item.baseId].slot
  const extra = { school }
  const cur = item.affixes
  const [rareLo, rareHi] = affixBounds('rare', slot)
  const sealedIdx = sealedOf(item)
  const result = (rarity: Rarity, affixes: AffixRoll[], more: Partial<ItemInstance> = {}) => {
    // Scour/annul can leave a magic with 0 affixes: a 0-affix item is normal (§6.1).
    const r = affixes.length === 0 ? 'normal' : rarity
    const next: ItemInstance = { ...item, ...more, rarity: r, affixes }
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
      // 0.24 (spec 5.2): one random unsealed affix is replaced by a new family at a new tier. It can come out worse.
      if (item.rarity !== 'rare' || cur.length === 0) return { reason: 'chaos needs a rare item' }
      const open = cur.map((_, k) => k).filter((k) => k !== sealedIdx)
      if (!open.length) return { reason: 'every affix is sealed' }
      const i = open[Math.floor(rng() * open.length)]
      const rest = cur.filter((_, k) => k !== i)
      const pool = legalFamilies(rest, slot, item.ilvl, school).filter((f) => f.id !== cur[i].family)
      if (!pool.length) return { reason: 'no other affix can roll here' }
      return result('rare', cur.map((x, k) => (k === i ? rollAffix(pool, item.ilvl, rng) : x)))
    }
    case 'orb_annul': {
      if (item.rarity !== 'rare' && item.rarity !== 'magic') return { reason: 'annul needs a rare or magic item' }
      if (cur.length === 0) return { reason: 'nothing to annul' }
      const open = cur.map((_, k) => k).filter((k) => k !== sealedIdx)
      if (!open.length) return { reason: 'the only affix is sealed' }
      const i = open[Math.floor(rng() * open.length)]
      return result(item.rarity, cur.filter((_, k) => k !== i))
    }
    case 'orb_scour':
      if (item.rarity !== 'magic' && item.rarity !== 'rare') return { reason: 'scour needs a magic or rare item' }
      if (item.sealed) return { reason: 'unseal the affix before scouring' }
      return result('normal', [])
    case 'orb_ancestral': {
      if (item.rarity !== 'rare') return { reason: 'ancestral orb needs a rare item' }
      if (item.ilvl < ANCESTRAL_MIN_ILVL) return { reason: `ancestral orb needs ilvl ${ANCESTRAL_MIN_ILVL}` }
      if (!ANCESTRAL_SLOTS.includes(slot)) return { reason: 'this slot cannot hold an ancestral' }
      // Rebuilt: an ancestral carries a guaranteed tier-8 dmgInc (§6.8), so it cannot keep the old rolls. A sealed affix is kept.
      const keep = sealedIdx >= 0 ? [cur[sealedIdx]] : []
      return result('ancestral', fillAffixes(keep, slot, item.ilvl, affixBounds('ancestral', slot)[0], rng, true, false, extra))
    }
    case 'orb_divine': {
      // every unsealed affix value inside its own tier, the base quality and the unique rolls: any of them can go down
      if (item.rarity === 'normal') return { reason: 'divine needs a magic or better item' }
      const affixes = cur.map((a, k) => {
        const fam = AFFIX_FAMILY_BY_ID[a.family]
        return k === sealedIdx || !fam ? a : { ...a, value: rollValue(fam, a.tier, rng) }
      })
      const n = rangedMods(item)
      return result(item.rarity, affixes, { bq: round2(rng()), ...(n ? { uRolls: Array.from({ length: n }, () => round2(rng())) } : {}) })
    }
    default:
      return { reason: `unknown orb ${orb as string}` }
  }
}

// What each orb costs in gold on top of the orb itself (spec 5.2): none for the four cheap ones, half the fee for Alchemy and Regal, the fee for
// Exalt, Chaos and Divine, twice the fee for the Ancestral rebuild.
function orbFee(orb: OrbId, item: ItemInstance): number {
  const f = fee(item)
  switch (orb) {
    case 'orb_alchemy': case 'orb_regal': return Math.ceil(f / 2)
    case 'orb_exalt': case 'orb_chaos': case 'orb_divine': return f
    case 'orb_ancestral': return 2 * f
    default: return 0
  }
}

// §15.4. Locked items refuse annul (brief); other orbs are not blocked by the lock, which is open (see the T1 report).
// 0.24: the roll comes from craftRng(item), not from a caller's generator; `_rng` stays so the 0.23 call shape still compiles.
export function applyOrb(j: JourneyLike, uid: string, orb: OrbId, _rng?: () => number): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  if (branded(hit.item)) return fail(REFUSED)
  if (hit.item.cx?.pend) return fail(OPEN_OFFER)
  if (orb === 'orb_annul' && hit.item.locked) return fail('locked items cannot be annulled')
  if ((j.inventory[orb] ?? 0) < 1) return fail(`no ${orb} in inventory`)
  const crafted = craftOrb(hit.item, orb, craftRng(hit.item), j.weapon)
  if (!('item' in crafted)) return fail(crafted.reason)
  const cost = orbFee(orb, hit.item)
  if (gold(j) < cost) return fail(`${orb.replace('orb_', '')} costs ${cost} guanín`)
  pay(j, cost)
  take(j, orb)
  commit(j, hit.loc, { ...crafted.item, cx: { ...heat(hit.item), n: heat(hit.item).n + 1 } })
  bump(j)
  return { ok: true }
}

// ---- Polish (was Sigil), Focus, Enchant, Seal, Ember Brand (spec 5.2) ----
const goldNote = (cost: number) => `costs ${cost} guanín`

// Reroll one affix value inside its own tier; the new value is kept only if it is >= the old one. 1 sigil_shard + 1 tidestone + fee x 1.35^pol, 8 a item.
export function polishAffix(j: JourneyLike, uid: string, family: AffixFamilyId): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  if (branded(item)) return fail(REFUSED)
  if (item.cx?.pend) return fail(OPEN_OFFER)
  const idx = item.affixes.findIndex((a) => a.family === family)
  if (idx < 0) return fail(`no ${family} affix on this item`)
  const c = heat(item)
  if (c.pol >= CRAFT_LIMIT.pol) return fail(`an item takes at most ${CRAFT_LIMIT.pol} polishes`)
  const cost = Math.ceil(fee(item) * 1.35 ** c.pol)
  if ((j.inventory.sigil_shard ?? 0) < 1 || (j.inventory.tidestone ?? 0) < 1) return fail('polish needs 1 sigil_shard and 1 tidestone')
  if (gold(j) < cost) return fail(`polish ${goldNote(cost)}`)
  const a = item.affixes[idx]
  const reroll = rollValue(AFFIX_FAMILY_BY_ID[family], a.tier, craftRng(item))
  pay(j, cost)
  take(j, 'sigil_shard')
  take(j, 'tidestone')
  commit(j, hit.loc, { ...item, affixes: item.affixes.map((x, k) => (k === idx && reroll >= x.value ? { ...x, value: reroll } : x)), cx: { ...c, pol: c.pol + 1, n: c.n + 1 } })
  bump(j)
  return { ok: true }
}
// The 0.23 name; the fourth argument was its generator and is ignored now.
export const applySigil = (j: JourneyLike, uid: string, family: AffixFamilyId, _rng?: () => number): Ok => polishAffix(j, uid, family)

// Add one affix of a chosen tag; with no free slot, replace one random unsealed affix of another tag. 1 essence + fee x 1.35^foc, 3 a item.
export function focusAffix(j: JourneyLike, uid: string, tag: AffixTag): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  if (branded(item)) return fail(REFUSED)
  if (item.cx?.pend) return fail(OPEN_OFFER)
  if (!RICH.has(item.rarity)) return fail('focus needs a rare or better item')
  const c = heat(item)
  if (c.foc >= CRAFT_LIMIT.foc) return fail(`an item takes at most ${CRAFT_LIMIT.foc} focuses`)
  const cost = Math.ceil(fee(item) * 1.35 ** c.foc)
  if ((j.inventory.essence ?? 0) < 1) return fail('focus needs 1 essence')
  if (gold(j) < cost) return fail(`focus ${goldNote(cost)}`)
  const slot = BASE_BY_ID[item.baseId].slot
  const rng = craftRng(item)
  const cur = item.affixes
  const wants = (f?: AffixFamilyDef) => !!f?.tags?.includes(tag)
  let affixes: AffixRoll[]
  if (cur.length < maxAffixes(item)) {
    const pool = legalFamilies(cur, slot, item.ilvl, j.weapon).filter(wants)
    if (!pool.length) return fail('no affix of that kind can roll here')
    affixes = [...cur, rollAffix(pool, item.ilvl, rng)]
  } else {
    const sealedIdx = sealedOf(item)
    const open = cur.map((_, k) => k).filter((k) => k !== sealedIdx && !wants(AFFIX_FAMILY_BY_ID[cur[k].family]))
    if (!open.length) return fail('no affix can be replaced')
    const i = open[Math.floor(rng() * open.length)]
    const pool = legalFamilies(cur.filter((_, k) => k !== i), slot, item.ilvl, j.weapon).filter((f) => wants(f) && f.id !== cur[i].family)
    if (!pool.length) return fail('no affix of that kind can roll here')
    affixes = cur.map((x, k) => (k === i ? rollAffix(pool, item.ilvl, rng) : x))
  }
  const next: ItemInstance = { ...item, affixes, cx: { ...c, foc: c.foc + 1, n: c.n + 1 } }
  const v = validateItem(next)
  if (!v.ok) return fail(`result invalid: ${v.reason}`)
  pay(j, cost)
  take(j, 'essence')
  commit(j, hit.loc, next)
  bump(j)
  return { ok: true }
}

// Enchant. The three candidates are a pure function of the item and its craft count, so reveal and pick agree and a reload shows the same three.
export function enchantCandidates(item: ItemInstance, replace: AffixFamilyId, school?: number): AffixRoll[] {
  const a = item.affixes.find((x) => x.family === replace)
  if (!a) return []
  const slot = BASE_BY_ID[item.baseId].slot
  const rng = craftRng(item)
  const pool = legalFamilies(item.affixes.filter((x) => x !== a), slot, item.ilvl, school).filter((f) => f.side === a.side && f.id !== a.family)
  const out: AffixRoll[] = []
  while (out.length < 3 && pool.length) {
    const roll = rollAffix(pool, item.ilvl, rng)
    out.push(roll)
    pool.splice(pool.findIndex((f) => f.id === roll.family), 1)
  }
  return out
}
// Pay (1 essence + (150 + 20 ilvl) x 1.6^enc gold, before the reveal), mark the affix to replace in cx.pend and show the three candidates.
export function enchantReveal(j: JourneyLike, uid: string, replace: AffixFamilyId): Ok & { candidates?: AffixRoll[] } {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  if (branded(item)) return fail(REFUSED)
  if (!RICH.has(item.rarity)) return fail('enchant needs a rare or better item')
  if (item.cx?.pend) return fail('an enchant offer is already open')
  const c = heat(item)
  if (c.enc >= CRAFT_LIMIT.enc) return fail(`an item takes at most ${CRAFT_LIMIT.enc} enchants`)
  if (item.affixes.findIndex((a) => a.family === replace) < 0) return fail(`no ${replace} affix on this item`)
  if (item.sealed === replace) return fail('that affix is sealed')
  const candidates = enchantCandidates(item, replace, j.weapon)
  if (candidates.length < 3) return fail('too few affixes can roll here to make an offer')
  const cost = Math.ceil((150 + 20 * item.ilvl) * 1.6 ** c.enc)
  if ((j.inventory.essence ?? 0) < 1) return fail('enchant needs 1 essence')
  if (gold(j) < cost) return fail(`enchant ${goldNote(cost)}`)
  pay(j, cost)
  take(j, 'essence')
  commit(j, hit.loc, { ...item, cx: { ...c, enc: c.enc + 1, pend: replace } })
  bump(j)
  return { ok: true, candidates }
}
// Take candidate 0, 1 or 2 in place of the marked affix, or keep the old one. Either way the offer closes and the craft count moves on.
export function enchantPick(j: JourneyLike, uid: string, choice: 0 | 1 | 2 | 'keep'): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  const pend = item.cx?.pend
  if (!pend) return fail('no enchant offer is open')
  const c = heat(item)
  const { pend: _closed, ...closed } = c
  if (choice === 'keep') {
    commit(j, hit.loc, { ...item, cx: { ...closed, n: c.n + 1 } })
    bump(j)
    return { ok: true }
  }
  const pick = enchantCandidates(item, pend, j.weapon)[choice]
  if (!pick) return fail('no such candidate')
  const next: ItemInstance = { ...item, affixes: item.affixes.map((a) => (a.family === pend ? pick : a)), cx: { ...closed, n: c.n + 1 } }
  const v = validateItem(next)
  if (!v.ok) return fail(`result invalid: ${v.reason}`)
  commit(j, hit.loc, next)
  bump(j)
  return { ok: true }
}

// Seal one affix against Chaos, Annul, Focus, Divine and the Ancestral rebuild (2 essence + fee); family null unseals for free.
export function sealAffix(j: JourneyLike, uid: string, family: AffixFamilyId | null): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  if (branded(item)) return fail(REFUSED)
  if (item.cx?.pend) return fail(OPEN_OFFER)
  if (family === null) {
    if (!item.sealed) return fail('nothing is sealed')
    const { sealed: _gone, ...rest } = item
    commit(j, hit.loc, rest)
    bump(j)
    return { ok: true }
  }
  if (!RICH.has(item.rarity)) return fail('seal needs a rare or better item')
  if (item.sealed) return fail('one affix is sealed already; unseal it first')
  if (item.affixes.findIndex((a) => a.family === family) < 0) return fail(`no ${family} affix on this item`)
  const cost = fee(item)
  if ((j.inventory.essence ?? 0) < 2) return fail('seal needs 2 essence')
  if (gold(j) < cost) return fail(`seal ${goldNote(cost)}`)
  pay(j, cost)
  take(j, 'essence', 2)
  commit(j, hit.loc, { ...item, sealed: family })
  bump(j)
  return { ok: true }
}

// Ember Brand: one roll, once. 30% a line, 20% one socket beyond the maximum, 20% Overflow, 20% Scarred, 10% ash. 1 ember_shard + 2 fee.
export const BRAND_ODDS: readonly (readonly [BrandOutcome, number])[] = [['line', 0.3], ['socket', 0.2], ['overflow', 0.2], ['scar', 0.2], ['ash', 0.1]]
export function brandOutcome(rng: () => number): BrandOutcome {
  let x = rng()
  for (const [o, p] of BRAND_ODDS) { x -= p; if (x < 0) return o }
  return 'ash'
}
export function brandItem(j: JourneyLike, uid: string): Ok & { outcome?: BrandOutcome } {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const item = hit.item
  if (branded(item)) return fail('the item is branded already')
  if (item.cx?.pend) return fail(OPEN_OFFER)
  if (!(['rare', 'legendary', 'set', 'unique'] as Rarity[]).includes(item.rarity)) return fail('only a rare, legendary, set or unique item takes a brand')
  if (isMythic(item)) return fail('a Mythic cannot be branded')
  const cost = 2 * fee(item)
  if ((j.inventory.ember_shard ?? 0) < 1) return fail('a brand needs 1 ember shard')
  if (gold(j) < cost) return fail(`a brand ${goldNote(cost)}`)
  const rng = craftRng(item)
  const o = brandOutcome(rng)
  const c = heat(item)
  const base: ItemInstance = { ...item, cx: { ...c, n: c.n + 1 } }
  let next: ItemInstance
  if (o === 'line') next = { ...base, brand: { o, line: EMBER_LINES[Math.floor(rng() * EMBER_LINES.length)].id } }
  else if (o === 'socket') {
    const cap = (BASE_BY_ID[item.baseId].maxSockets ?? SOCKET_MAX[BASE_BY_ID[item.baseId].slot]) + 1
    next = { ...base, brand: { o }, sockets: [...(item.sockets ?? []), ...Array<null>(Math.max(0, cap - (item.sockets ?? []).length)).fill(null)] }
  } else if (o === 'overflow') next = { ...base, brand: { o }, affixes: item.affixes.map((a) => ({ ...a, value: round2(a.value * OVERFLOW_MULT) })) }
  else if (o === 'scar') {
    const sealedIdx = sealedOf(item)
    const open = item.affixes.map((_, k) => k).filter((k) => k !== sealedIdx)
    const i = open.length ? open[Math.floor(rng() * open.length)] : -1
    next = { ...base, brand: { o }, affixes: item.affixes.filter((_, k) => k !== i) }
  } else next = { ...base, brand: { o } }
  const v = validateItem(next)
  if (!v.ok) return fail(`result invalid: ${v.reason}`)
  pay(j, cost)
  take(j, 'ember_shard')
  commit(j, hit.loc, next)
  bump(j)
  return { ok: true, outcome: o }
}

// 0.24 pity (PITY in progression.ts; thresholds step up with the band group). On an elite or boss kill, what the pity counters force
// the drop to be, most valuable first. The legendary counter acts inside rollItem (it makes the next rolled rare legendary).
export function pityForce(pity: PityState, kind: Kind, band: Band, ilvl: number): Rarity | 'mythic' | undefined {
  if (kind === 'foot') return undefined
  const g = pityGroup(band)
  const boss60 = kind === 'boss' && ilvl >= ANCESTRAL_MIN_ILVL
  // without a Mythic def forcing one would roll a plain unique every boss kill, since only a Mythic drop resets the counter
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
// `slot` picks the ring (ring1/ring2) the player chose; the default is targetSlot's first empty ring, else the weaker one.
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

// A favourite is kept from salvage and junk. The item is replaced, not edited (stats memo).
export function toggleFav(j: JourneyLike, uid: string): Ok {
  const hit = locate(j, uid)
  if (!hit) return fail('item not found')
  const { fav, ...rest } = hit.item
  commit(j, hit.loc, fav ? rest : { ...rest, fav: true, junk: false })
  bump(j)
  return { ok: true }
}

// The trader's sealed bundle: one unseen piece for a chosen slot. It must never beat drops of the same level, so it rolls at the
// player's own level on the elite drop row without magic find, and whatever that row puts above legendary is clamped to legendary.
// Magic is the floor.
export const BUNDLE_SLOTS = SLOTS.filter((s) => s !== 'ring2') // a ring base rolls as ring1
const BUNDLE_MULT: Partial<Record<Slot, number>> = { amulet: 1.6, weapon: 1.35, ring1: 1.35 }
// the base is the rack's price for a magic piece of this level
export const bundlePrice = (level: number, slot: Slot): number => Math.round(6 * (20 + 6 * level) * (BUNDLE_MULT[slot] ?? 1))
export function rollBundle(level: number, slot: Slot, school: number | undefined, rng: () => number): ItemInstance {
  const ilvl = Math.max(1, Math.min(73, level))
  const r = rollRarity('elite', 0, ilvl, slot, rng, undefined, bandOf(level))
  const rarity: Rarity = r === 'normal' || r === 'magic' ? 'magic'
    : ilvl >= LEGENDARY_MIN_ILVL && (r !== 'rare' || rng() < LEGENDARY_CHANCE.elite) ? 'legendary' : 'rare'
  const item = rollItem({ ilvl, slot, kind: 'elite', magicFind: 0, rng, band: bandOf(level), school, sure: true, forceRarity: rarity })!
  return { ...item, cx: { pol: 0, foc: 0, enc: 0, n: 1 } } // bought counts as crafted: no salvage bonus
}
export function buyBundle(j: JourneyLike, slot: Slot, rng: () => number): { ok: true; item: ItemInstance } | { ok: false; reason: string } {
  if (j.stash.length >= STASH_MAX) return { ok: false, reason: 'your bag is full' }
  const price = bundlePrice(j.level, slot)
  if (gold(j) < price) return { ok: false, reason: `this bundle ${goldNote(price)}` }
  const item = rollBundle(j.level, slot, j.weapon, rng)
  pay(j, price)
  j.stash.push(item)
  bump(j)
  return { ok: true, item }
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
// 0.24 (spec 4.4): an item that was found (cx.n absent or 0) also pays a bonus: a rare 20% one orb from the currency table, a legendary 1 essence and
// 35% a whetstone, a set or unique 2 sigil shards, an ancestral 1 Pearl of Returning. A crafted or bought item (cx.n > 0) pays none, so crafting
// then salvaging never turns a profit. The default roll is seeded by the item, so reloading does not reroll it.
// What was set into it (gems, glyphs) comes back whole. A favourite is never taken.
export function salvageItem(j: JourneyLike, uid: string, rng?: () => number): { tidestones: number; bonus: Record<string, number>; gems: Record<string, number> } | null {
  const idx = j.stash.findIndex((i) => i.uid === uid)
  if (idx < 0) return null
  const item = j.stash[idx]
  if (item.locked || item.fav) return null
  j.stash.splice(idx, 1)
  const gems: Record<string, number> = {}
  for (const id of item.sockets ?? []) if (id) gems[id] = (gems[id] ?? 0) + 1
  const tidestones = SALVAGE_TIDESTONES[item.rarity]
  const bonus: Record<string, number> = {}
  if (!item.cx?.n) {
    const r = rng ?? mulberry32(hash32(`${uid}:salvage`))
    if (item.rarity === 'rare' && r() < 0.2) bonus[pickCurrency(item.ilvl, item.ilvl, r)] = 1
    else if (item.rarity === 'legendary') { bonus.essence = 1; if (r() < 0.35) bonus.whetstone = 1 }
    else if (item.rarity === 'set' || item.rarity === 'unique') bonus.sigil_shard = 2
    else if (item.rarity === 'ancestral') bonus.orb_divine = 1
  }
  // stock cap: validJourney quarantines a count above 9999
  for (const [id, n] of Object.entries({ tidestone: tidestones, ...bonus, ...gems })) j.inventory[id] = Math.min(9999, (j.inventory[id] ?? 0) + n)
  return { tidestones, bonus, gems }
}

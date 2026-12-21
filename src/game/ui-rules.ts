// Pure UI rules (0.16 R7): key hints, rebinding checks, one-shot tips and labels. No React, so tools/ui-depth-check.cjs runs them.
import { foesOfTheFleet, keyLabel, wildlife, type Action, type Settings } from './catalog'
import { ASPECT_BY_ID, BASE_BY_ID, SET_BY_ID, UNIQUE_BY_ID } from './items/data'
import { itemPerfection, itemPower, rollQuality, targetSlot } from './items/stats'
import { RARITIES_ORDER, type ItemInstance, type Slot } from './items/types'
import { courtFlags, freeFlags } from './journey'
import { ECHOES, SONGS } from './places'
import { islands, mains } from './world'
import { ZONE_KEYS } from './zones'

type Binds = Settings['binds']
export const moveHint = (b: Binds) => [b.forward, b.left, b.back, b.right].map(keyLabel).join(' ')
export const zoneHint = () => Object.values(ZONE_KEYS).map((k) => k.toUpperCase()).join(' ')
export const isAdvance = (b: Binds, key: string) => key === ' ' || key === 'Enter' || key.toLowerCase() === b.interact
export const zoomHint = (coarse: boolean) => (coarse ? 'Drag to pan · Pinch to zoom' : 'Drag to pan · Scroll to zoom')

// Why a key cannot be bound to `held`, or null. Digits 1-7 pick equipment, the zone keys are fixed.
const OK = /^[a-z0-9 ,./;'[\]\\\-=`]$|^shift$|^tab$/
export function bindProblem(binds: Binds, held: Action, key: string): string | null {
  if (!OK.test(key)) return 'Choose a letter, digit, punctuation, Tab, Space, or Shift.'
  if (/^[1-7]$/.test(key)) return 'Keys 1–7 choose equipment.'
  if (Object.values(ZONE_KEYS).includes(key)) return 'This key aims a combat zone.'
  if (Object.entries(binds).some(([id, n]) => n === key && id !== held)) return 'This key is already assigned.'
  return null
}

// Discovery totals come from the data (Skerries are unnamed sea rocks and are not counted)
export const NAMED_ISLES = islands.filter((s) => s.name !== 'Skerry').length
export const totals = {
  islands: NAMED_ISLES,
  wildlife: wildlife.length,
  courts: courtFlags.length,
  watches: freeFlags.length * 2,
  cargo: NAMED_ISLES - mains.length,
  echoes: ECHOES,
  songs: SONGS,
  bounties: foesOfTheFleet.length,
  chambers: mains.length,
  zemi: mains.length * 2,
}
export const UNITY_GOAL = 70
// The Playtest Lab link and the build name are for the dev build only
export const devChrome = (env: string | undefined) => env !== 'production'
export const loadStage = (p: number) =>
  p < 0.055 ? 'Starting the renderer' : p < 0.74 ? 'Loading models and textures' : p < 0.9 ? 'Building the islands' : 'Final touches'
export const scaleLabel = (zoom: number) => `${Math.round(250 / zoom)} m`
export const unityLabel = (n: number) => `${Math.floor(n)} / ${UNITY_GOAL}`
// Seeds the Camera motion default on a first run only (no saved settings yet)
export const firstRunMotion = (reduce: boolean) => !reduce

export function travelReason(roam: boolean, freed: boolean, court: boolean) {
  return roam || freed || court ? '' : 'Free this island or awaken its court first.'
}

// Shipwright button text: tier now/3 -> next, with held/needed counts
export function hullLabel(name: string, tier: number, wood: number, cord: number) {
  if (tier >= 3) return [`${name} · tier 3 of 3`, 'Fully upgraded']
  return [`${name} · tier ${tier} → ${tier + 1}`, wood >= 2 && cord >= 1 ? 'Costs 2 hardwood · 1 cotton cord' : `Need 2 hardwood (have ${wood}) · 1 cotton cord (have ${cord})`]
}
export const vesselLock = ['', 'Free Cayama to unlock', 'Complete Arani’s story to unlock', 'Capture one at sea', 'Free Guaní to unlock']

// Loot filter (ITEMIZATION_SPEC 4.4): which ground drops show a label, a prompt and go with pickup. Hidden items stay where they lie.
// The item name: card, plates, prompts and the Journal. "Aspect of the Counterstrike" on a Macana reads "Macana of the Counterstrike"; "Cacique's Aspect" reads "Cacique's Macana".
export function itemName(it: ItemInstance) {
  const base = BASE_BY_ID[it.baseId]?.name ?? it.baseId
  if (it.uniqueId && UNIQUE_BY_ID[it.uniqueId]) return UNIQUE_BY_ID[it.uniqueId].name
  if (it.setId && SET_BY_ID[it.setId]) return `${SET_BY_ID[it.setId].name} ${base}`
  const asp = it.aspect && it.rarity === 'legendary' ? ASPECT_BY_ID[it.aspect.id]?.name : undefined
  const of = asp && /^Aspect of (.+)$/.exec(asp),
    poss = asp && /^(.+) Aspect$/.exec(asp)
  return of ? `${base} of ${of[1]}` : poss ? `${poss[1]} ${base}` : base
}
export const LOOT_FILTERS = ['All', 'Smart', 'Chase'] as const
export type LootFilter = (typeof LOOT_FILTERS)[number]
export const SMART_OFFER_LEVEL = 8
type Equipped = Partial<Record<Slot, ItemInstance>>
export function lootShows(filter: LootFilter | undefined, item: ItemInstance, j: { equipped: Equipped; level: number }) {
  if (!filter || filter === 'All') return true
  if (filter === 'Chase') return RARITIES_ORDER.indexOf(item.rarity) >= RARITIES_ORDER.indexOf('legendary')
  if (item.rarity === 'normal') return item.ilvl < 6 // the drop's item level is the fight's area level
  return item.rarity !== 'magic' || isUpgrade(item, j)
}
// The upgrade arrow (same rule as the grid tiles): wearable now and stronger than what its slot holds
export function isUpgrade(item: ItemInstance, j: { equipped: Equipped; level: number }) {
  const base = BASE_BY_ID[item.baseId]
  if (!base || base.reqLevel > j.level) return false
  const cur = j.equipped[targetSlot(j.equipped, item)]
  return !cur || itemPower(item) > itemPower(cur)
}

// What overflow salvage never takes (spec 4.4): favourites, locked pieces, aspects, 95%+ rolls, and named or ancestral pieces
export const keepsFromSalvage = (item: ItemInstance) =>
  !!(item.fav || item.locked || item.aspect || item.uniqueId) ||
  RARITIES_ORDER.indexOf(item.rarity) >= RARITIES_ORDER.indexOf('unique') ||
  item.affixes.some((a) => rollQuality(a) >= 0.95) || itemPerfection(item) >= 95

// Why a sunstone node of the Tide Path (0-16) cannot be bought yet, price aside; '' when it can
export function stoneBlock(j: { tidePath: number[]; flags: string[] }, n: number) {
  const k = n < 5 ? 0 : n < 10 ? 1 : n < 14 ? 2 : 3
  return k === 2 && !j.flags.includes('spirit_ray')
    ? 'Find the Laughing Ray'
    : k === 3 && !j.flags.includes('ship_caravel')
      ? 'Claim the Free Tide'
      : n !== [0, 5, 10, 14][k] && !j.tidePath.includes(n - 1) ? 'Previous skill required' : ''
}

export type TipView = { hp: number; maxHp: number; food: boolean; shore: boolean; falling: boolean; glideKnown: boolean; busy: boolean; etching?: boolean; spares?: number }
export function pickTip(v: TipView, seen: readonly string[], key: (a: Action) => string) {
  if (v.busy) return null
  const tips: [string, boolean, string][] = [
    ['eat', v.food && v.hp < v.maxHp * 0.5, `${key('eat')} to eat`],
    ['dive', v.shore, `Hold ${key('dive')} in the water to dive`],
    ['glide', v.glideKnown && v.falling, `Hold ${key('jump')} while falling to glide`],
    ['bench', !!v.etching, `${key('inventory')} · Forge an item to use your Tideglass Etching`],
    ['salvage', (v.spares ?? 0) >= 8, `${key('inventory')} · Salvage spare gear into tidestones`],
  ]
  const t = tips.find(([id, on]) => on && !seen.includes(id))
  return t ? { id: t[0], text: t[2] } : null
}

import {
  freed,
  isFree,
  newJourney,
  progressKey,
  load,
  total,
  towns,
  type ItemId,
  type Journey,
  type Pin,
} from './game/world'
import { importLegacy } from './game/migration'

export const scenes = [
  {
    name: 'The Palm Coast',
    island: 'Yara Island',
    area: 'Eastern Archipelago',
    image: '/art/aroa-harbor.jpg',
    kind: 'Coastal settlement',
    alt: 'An island guardian looks over a sunlit Caribbean harbor and a square-rigged sailing ship.',
  },
  {
    name: 'The Eastern Cliffs',
    island: 'Cayama Island',
    area: 'Windward Passage',
    image: '/art/eastern-cliffs.jpg',
    kind: 'Sheltered cove',
    alt: 'A waterfall descends into a turquoise cove beside a thatched boatbuilding village.',
  },
  {
    name: 'Valley of the Sun',
    island: 'Itabo Island',
    area: 'Northern Highlands',
    image: '/art/sun-court.jpg',
    kind: 'Ancient sun court',
    alt: 'Golden light falls through a tropical canopy onto a weathered stone court.',
  },
]

export function restoreJourney(): Journey {
  const fresh = newJourney()
  const saved = load<Journey | null>(progressKey, null)
  if (!saved) return importLegacy(fresh)
  if (
    !saved ||
    !Number.isFinite(saved.x) ||
    !Number.isFinite(saved.z) ||
    !saved.pack ||
    !saved.cache ||
    !Array.isArray(saved.boats) ||
    saved.boats.length < 18 ||
    saved.defeated?.length !== towns.length ||
    saved.shrines?.length !== towns.length ||
    !Array.isArray(saved.visited) ||
    !Array.isArray(saved.elders) ||
    !Array.isArray(saved.claimed) ||
    saved.home < 0 ||
    saved.home >= towns.length
  )
    return fresh
  return {
    ...fresh,
    ...saved,
    pack: { ...fresh.pack, ...saved.pack },
    cache: { ...fresh.cache, ...saved.cache },
  }
}

export const items: Record<
  ItemId,
  { name: string; type: string; note: string; detail: string; value: string; art: number }
> = {
  bow: {
    name: 'Island bow',
    type: 'Ranged weapon',
    note: 'A polished hardwood bow, carried along the coast by island scouts.',
    detail: 'A long-reaching shot with a deliberate rhythm. Equip it to change your primary action.',
    value: '42 m reach',
    art: 0,
  },
  charm: {
    name: 'Tidecaller charm',
    type: 'Spirit focus',
    note: 'A sea-worn conch bound in cotton. A little of the tide seems to live inside it.',
    detail: 'Channels a quick pulse of water. Awaken sun courts to strengthen its reach.',
    value: '26 m reach',
    art: 1,
  },
  club: {
    name: 'Carved war club',
    type: 'Melee weapon',
    note: 'Dense island hardwood with a woven grip and the marks of its maker.',
    detail: 'A heavy close-range strike. Trade the reach of a bow for a stronger impact.',
    value: 'Heavy impact',
    art: 2,
  },
  guava: {
    name: 'Fresh guava',
    type: 'Provision',
    note: 'Sweet fruit from the village grove, gathered before the afternoon heat.',
    detail: 'Eat one guava to restore 30 vitality. Collect more at a village fruit stall.',
    value: '+30 vitality',
    art: 3,
  },
  cord: {
    name: 'Cotton cord',
    type: 'Material',
    note: 'Hand-spun strands, coiled neatly for the next journey between islands.',
    detail: 'The harbor needs supplies. Deposit three cords in your camp cache to finish Harbor stores.',
    value: 'Supply material',
    art: 4,
  },
  sunstone: {
    name: 'Sunstone',
    type: 'Relic',
    note: 'A warm amber keepsake gifted by the people of the archipelago.',
    detail: 'Received for completed quests and awakened sun courts. Keep it in your pack or camp cache.',
    value: 'Quest reward',
    art: 5,
  },
}

export interface Quest {
  id: string
  name: string
  category: string
  site: number
  intro: string
  objectives: (s: Journey) => { text: string; done: boolean }[]
  pin: Pin
  reward: number
}
export const quests: Quest[] = [
  {
    id: 'rising-tide',
    name: 'A rising tide',
    category: 'Main story',
    site: 0,
    intro:
      'Unfamiliar sails have appeared off Yara. Find Ina at the village fire and stand beside the people who call this coast home.',
    objectives: (s) => [
      { text: 'Speak with Ina at the village fire', done: s.elders.includes(0) },
      { text: `Defend the Palm Coast (${s.defeated[0]} / ${total(0)})`, done: isFree(s, 0) },
    ],
    pin: { site: 0, kind: 'town' },
    reward: 2,
  },
  {
    id: 'blue-water',
    name: 'Beyond the blue',
    category: 'Exploration',
    site: 1,
    intro:
      'The archipelago is larger than the view from home. Take a canoe from the pier and make landfall on every island.',
    objectives: (s) => towns.map((t, i) => ({ text: `Reach ${t.name}`, done: s.visited.includes(i) })),
    pin: { site: 1, kind: 'pier' },
    reward: 3,
  },
  {
    id: 'sun-keepers',
    name: 'Keepers of the sun',
    category: 'Island lore',
    site: 2,
    intro:
      'Six quiet stone courts sit above the tide. Visit their standing stones and restore the light to each island.',
    objectives: (s) => towns.map((t, i) => ({ text: `Awaken the ${t.name} sun court`, done: s.shrines[i] })),
    pin: { site: 2, kind: 'shrine' },
    reward: 4,
  },
  {
    id: 'harbor-stores',
    name: 'Harbor stores',
    category: 'Side quest',
    site: 0,
    intro:
      'The next crossing will need fresh supplies. Move three coils of cotton cord from your pack into the shared camp cache.',
    objectives: (s) => [
      { text: `Store cotton cord (${Math.min(3, s.cache.cord)} / 3)`, done: s.cache.cord >= 3 },
    ],
    pin: { site: 0, kind: 'town' },
    reward: 1,
  },
  {
    id: 'reef-keeper',
    name: 'The reef guardian',
    category: 'Island lore',
    site: 2,
    intro:
      'A luminous turtle returns to the shallows off Itabo. Approach the eastern pier and listen to the water.',
    objectives: (s) => [
      { text: 'Reach Itabo Island', done: s.visited.includes(2) },
      { text: 'Commune with the reef guardian at the pier', done: s.spirit },
    ],
    pin: { site: 2, kind: 'pier' },
    reward: 2,
  },
  {
    id: 'free-isles',
    name: 'Six shores, one tide',
    category: 'Main story',
    site: 5,
    intro:
      'The expedition has divided its fleet among six harbors. Defend every village and reunite the free islands.',
    objectives: (s) => [{ text: `Liberate the archipelago (${freed(s)} / 6 islands)`, done: freed(s) === 6 }],
    pin: { site: 5, kind: 'town' },
    reward: 6,
  },
]

export const controls = [
  ['W A S D', 'Move or steer your vessel'],
  ['Drag / arrows', 'Look around'],
  ['Shift', 'Sprint or full sail'],
  ['Space', 'Jump'],
  ['F / click', 'Use equipped weapon'],
  ['Q', 'Channel Sunburst'],
  ['E', 'Talk, gather, board, or interact'],
  ['1 / 2 / 3', 'Equip bow, charm, or club'],
  ['V', 'Change perspective'],
  ['M', 'World map'],
  ['J / I', 'Journal or inventory'],
  ['Esc', 'Pause or return'],
]

import { SPECIES } from './bestiary'
import { GEMS, INVOCATIONS, MATERIALS, RITES, TEMPER_MANUALS } from './items/data'
export const weapons = [
  {
    name: 'Tidecall Staff',
    school: 'Spirit',
    power: 24,
    reach: 46,
    hint: 'Carried on the returning tide',
    requires: 'p_drowned',
  },
  { name: 'Macana', school: 'Melee', power: 42, reach: 2.8, hint: 'Guardian of Aroa', requires: '' },
  { name: 'Azagaya', school: 'Reach', power: 34, reach: 3.7, hint: 'Harbor pilot', requires: '' },
  {
    name: 'Guayacán Bow',
    school: 'Ranged',
    power: 38,
    reach: 72,
    hint: 'Find Arani at the falls',
    requires: 'met_arani',
  },
  {
    name: 'Pedernal',
    school: 'Stealth',
    power: 22,
    reach: 2.2,
    hint: 'Liberate Sand Point',
    requires: 'aroa_free',
  },
  {
    name: 'Sunfire Atlatl',
    school: 'Sun',
    power: 52,
    reach: 84,
    hint: 'Complete Armory of Obsidian',
    requires: 'quest_7_done',
  },
  {
    name: 'Toledo Sabre',
    school: 'Guard',
    power: 48,
    reach: 2.95,
    hint: 'Cross the captain’s bridge',
    requires: 'itana_free',
  },
]
// Weapon-slot base id per live school index above (SPEC2 §8.3); items/data.ts defines these bases
export const WEAPON_BASE_BY_INDEX = ['w_tidecall', 'w_macana', 'w_azagaya', 'w_guayacan', 'w_pedernal', 'w_atlatl', 'w_toledo'] as const
export const powers = [
  ['F', 'Tidecall', 'p_drowned', 'Hold to send out a surge of sea light.'],
  ['Q', 'Sunburst', 'court_aroa', 'Drive back nearby enemies and shield yourself.'],
  ['T', 'Spirit Vision', 'p_tideborn', 'Trace echoes and points of interest.'],
  ['R', 'Conch Call', 'council_three', 'Restore health, energy and spirit.'],
  ['C', 'Tide Step', 'vision_chests', 'Cross a wave in one breath.'],
  ['X', 'Unbound Storm', 'herald_pact', 'Release a full storm meter.'],
]
export type Stock = Record<string, number>
// Pack groups rows by kind (an unmapped kind falls back to the Gem icon). Gem, Glyph and Manual are the 0.19 Armory kinds.
export type ItemKind =
  | 'Food' | 'Herb' | 'Medicine' | 'Spirit' | 'Root' | 'Fiber' | 'Timber' | 'Stone' | 'Trade' | 'Relic' | 'Material'
  | 'Gem' | 'Glyph' | 'Manual' | 'Charm'
export const items: Record<
  string,
  { name: string; sell: number; buy: number; kind: ItemKind; heal?: number; icon?: string }
> = {
  reef_fish: { name: 'Reef fish', sell: 5, buy: 9, kind: 'Food', heal: 18 },
  guava: { name: 'Wild guava', sell: 2, buy: 5, kind: 'Food', heal: 24, icon: 'guava' },
  bread: { name: 'Casabe bread', sell: 6, buy: 14, kind: 'Food', heal: 55 },
  leaf: { name: 'Healing leaf', sell: 3, buy: 7, kind: 'Herb', heal: 16 },
  salve: { name: 'Bija salve', sell: 12, buy: 28, kind: 'Medicine', heal: 40 },
  tonic: { name: 'Pearl tonic', sell: 15, buy: 35, kind: 'Spirit', heal: -1 },
  yuca: { name: 'Yuca root', sell: 2, buy: 5, kind: 'Root' },
  cord: { name: 'Cotton cord', sell: 3, buy: 7, kind: 'Fiber', icon: 'cord' },
  wood: { name: 'Hardwood', sell: 4, buy: 10, kind: 'Timber' },
  shard: { name: 'Obsidian shard', sell: 8, buy: 0, kind: 'Stone' },
  jade: { name: 'Greenstone', sell: 10, buy: 24, kind: 'Stone' },
  conch: { name: 'Queen conch', sell: 6, buy: 14, kind: 'Trade' },
  shell: { name: 'Spiral shell', sell: 4, buy: 10, kind: 'Trade' },
  pearl: { name: 'Spirit pearl', sell: 20, buy: 48, kind: 'Spirit', heal: -1 },
  part: { name: 'Ship parts', sell: 10, buy: 0, kind: 'Timber' },
  sail: { name: 'Sail parts', sell: 6, buy: 0, kind: 'Fiber' },
  charm: { name: 'Heron plume', sell: 0, buy: 0, kind: 'Relic', icon: 'charm' },
  knot: { name: 'Sun knot', sell: 0, buy: 0, kind: 'Relic', icon: 'sunstone' },
  sunbird: { name: 'Sunbird charm', sell: 0, buy: 0, kind: 'Relic', icon: 'charm' },
  bone_key: { name: 'Bone key', sell: 0, buy: 0, kind: 'Relic' }, // 0.26: opens a locked chest
  // Crafting materials and orbs (SPEC2 §7.4, H1): known ids so validJourney accepts them. Not traded (sell/buy 0).
  tidestone: { name: 'Tidestone', sell: 0, buy: 0, kind: 'Material' },
  sigil_shard: { name: 'Sigil shard', sell: 0, buy: 0, kind: 'Material' },
  ember_shard: { name: 'Ember shard', sell: 0, buy: 0, kind: 'Material' },
  orb_transmute: { name: 'Tideglass Etching', sell: 0, buy: 0, kind: 'Material' },
  orb_augment: { name: 'Tideglass Mending', sell: 0, buy: 0, kind: 'Material' },
  orb_alchemy: { name: 'Sunstone Seal', sell: 0, buy: 0, kind: 'Material' },
  orb_regal: { name: 'Guanin Inlay', sell: 0, buy: 0, kind: 'Material' },
  orb_exalt: { name: 'Master’s Etch', sell: 0, buy: 0, kind: 'Material' },
  orb_chaos: { name: 'Riptide', sell: 0, buy: 0, kind: 'Material' },
  orb_annul: { name: 'Obsidian Shard', sell: 0, buy: 0, kind: 'Material' },
  orb_scour: { name: 'Salt Scour', sell: 0, buy: 0, kind: 'Material' },
  orb_ancestral: { name: 'Forebears’ Pearl', sell: 0, buy: 0, kind: 'Material' },
}
// 0.19 Armory rows come from the item data, so a new gem, glyph, manual or material needs no edit here. None is sold by traders.
// 0.26 Charms for keys 1-4 (satchel.ts says what each does)
const charm = (name: string, buy: number) => ({ name, sell: Math.round(buy / 3), buy, kind: 'Charm' as const })
Object.assign(items, {
  fire_gourd: charm('Fire gourd', 26),
  thunder_conch: charm('Thunder conch', 38),
  storm_glass: charm('Storm glass', 60),
  glass_ward: charm('Sea-glass ward', 34),
  smoke_bundle: charm('Smoke bundle', 30),
  snare_vine: charm('Snare vine', 34),
  caiman_whistle: charm('Caiman whistle', 70),
  breath_pearl: charm('Breath pearl', 24),
})
for (const m of MATERIALS) items[m.id] ??= { name: m.name, sell: 0, buy: 0, kind: 'Material' }
for (const g of GEMS) items[g.id] = { name: g.name, sell: 6 * g.grade ** 2, buy: 0, kind: 'Gem' }
for (const g of [...RITES, ...INVOCATIONS]) items[g.id] = { name: g.name, sell: 20 * g.tier, buy: 0, kind: 'Glyph' }
for (const m of TEMPER_MANUALS) items[m.id] = { name: m.name, sell: 60, buy: 0, kind: 'Manual' }
export const recipes: { result: string; cost: Stock }[] = [
  { result: 'bread', cost: { yuca: 2 } },
  { result: 'salve', cost: { leaf: 2, cord: 1 } },
  { result: 'tonic', cost: { pearl: 1, leaf: 2 } },
  // 0.26 charms from gathered goods; none sells for more than its makings cost at a trader (tools/loot-check.cjs)
  { result: 'fire_gourd', cost: { cord: 1, leaf: 2 } },
  { result: 'glass_ward', cost: { shell: 2 } },
  { result: 'snare_vine', cost: { cord: 2, yuca: 1 } },
  { result: 'smoke_bundle', cost: { leaf: 3, wood: 1 } },
  { result: 'thunder_conch', cost: { conch: 1, shell: 1 } },
  { result: 'breath_pearl', cost: { pearl: 1 } },
]
export const tidePath = [
  ['Wider surge', 'Surge travels 5 m farther.', 1],
  ['Undertow', 'Draw foes into the surge.', 2],
  ['Riptide', '30% more power at sea.', 2],
  ['Lasting shore', 'A surge protects for 2 s.', 2],
  ['Breaker', 'Double push on impact.', 3],
  ['Runner', '25 more stamina.', 1],
  ['High noon', 'Sunburst returns 2 s sooner.', 2],
  ['Crag walker', 'Climb with 30% less effort.', 2],
  ['Solar shield', '2 s of extra solar guard.', 2],
  ['Second sun', 'Call two bursts in succession.', 3],
  ['Forked sky', 'Stormsong reaches a fourth foe.', 2],
  ['Deep current', '25% faster storm gain.', 2],
  ['Lightning parry', 'Parry releases a shock wave.', 3],
  ['Eye of calm', 'Slow enemies after a dodge.', 3],
  ['Swift keel', 'Reduced sea cooldown.', 1],
  ['Safe passage', 'Board vessels from farther away.', 2],
  ['Full crew', 'Restore vitality on boarding.', 2],
] as const
export const skillGroups = ['Wave', 'Sun', 'Storm', 'Sea']
export const vessels = [
  { name: 'Sea canoe', speed: 11, hull: 60 },
  { name: 'Tide-Runner', speed: 14, hull: 120 },
  { name: 'War canoe', speed: 12, hull: 200 },
  { name: 'Launch', speed: 10, hull: 150 },
  { name: 'Free Tide', speed: 11, hull: 600 },
  { name: 'Galleon', speed: 8, hull: 1100 },
]
export const wildlife = [
  [
    'Macaw',
    'Scarlet macaw',
    'Flocks trade calls above the forest. Their brilliant feathers travel farther than any single bird.',
  ],
  [
    'Iguana',
    'Green iguana',
    'Wait by a sun-warmed rock. The first movement might be the slow blink of an eye.',
  ],
  [
    'ReefTurtle',
    'Reef Guardian',
    'A keeper of the shallows. Those who lose their way at sea speak of a pale light below them.',
  ],
  [
    'MistHeron',
    'Mist Heron',
    'The weavers of Maruva say its backward tracks lead to a place only the lost can find.',
  ],
  ['LaughingRay', 'Laughing Ray', 'A keeper of little storms, said to play at dusk in the Guaní channel.'],
  [
    'Dreamray',
    'Dreamray',
    'When the sea and the sky are the same shade of blue, this ray glides over the hills.',
  ],
  [
    'Sunbird',
    'Sunbird',
    'Rare golden plumage catches the first light even in the deep rainwood of Birdsong.',
  ],
]
export const elders = [
  [
    'Cacique Toaro',
    'A Meal for the Watch',
    'The watch missed the feast. Have you three guavas to share?',
    'guava',
    3,
    'A little salt on the fruit. That’s how your mother liked it.',
  ],
  [
    'Elder Arani',
    'Crossing the Channel',
    'My sister built this canoe with me. Bring four cotton cords and we’ll see her sail again.',
    'cord',
    4,
    'Bring our design to any harbor. Ask for a war canoe.',
  ],
  [
    'Elder Nima',
    'Bitter Leaves',
    'Our healers are tending the loggers as well as our people. Bring four healing leaves.',
    'leaf',
    4,
    'I will remember who helped us when the smoke was thickest.',
  ],
  [
    'Elder Tona',
    'Signs in the Stone',
    'I mean to carve a name for every harbor. Could you bring three greenstones?',
    'jade',
    3,
    'This one is for your harbor, where I learned to swim.',
  ],
  [
    'Navigator Keru',
    'Stars in the Shallows',
    'Five spirit pearls. Even a tired pilot will see the light they cast.',
    'pearl',
    5,
    'Lanterns in the sky and lanterns in the sea. Now we can sail by night.',
  ],
  [
    'Keeper Oyaní',
    'A New Pattern',
    'Every shell grows in a spiral. Bring five for the children to study.',
    'shell',
    5,
    'We’ll lay them out like the stars in the temple.',
  ],
  [
    'Yanel',
    'The Missing Notes',
    'Three queen conches would give me a whole singing school.',
    'conch',
    3,
    'The children will sing us home. Listen for them at the fire.',
  ],
  [
    'Tibán',
    'Armory of Obsidian',
    'There is black glass on the slopes of Ceniza. Will you look for four pieces?',
    'shard',
    4,
    'The island gave this gift to us all. Carry it in the sun.',
  ],
] as const
export const eldersAt = [0, 1, 2, 3, 4, 5, 3, 0]
export const keeperChoices: Record<
  number,
  { prompt: string; options: readonly [string, string]; replies: readonly [string, string] }
> = {
  0: {
    prompt: 'Who is the first bite for?',
    options: ['Salt on the fruit, for Mama', 'The watch eats first'],
    replies: [
      'Toaro|She did like it salty. Eat, little tide. Remember her laughing.',
      'Toaro|Spoken like a pilot. A watch that is fed does not sleep on the headland.',
    ],
  },
  1: {
    prompt: 'Under whose name do we launch her?',
    options: ['Sail her under your sister’s name', 'Sail her for every yard'],
    replies: [
      'Arani|Then the water will know her name. She would have hated the fuss, and loved it.',
      'Arani|A canoe belongs to the whole shore. Good. The yards will sing of it.',
    ],
  },
  2: {
    prompt: 'Where should the leaves go first?',
    options: ['The loggers first', 'The healers first'],
    replies: [
      'Nima|A burned hand has no side. You heard me say it, and you did it.',
      'Nima|Those who tend others need tending too. The leaves go where the hands are.',
    ],
  },
  3: {
    prompt: 'Which harbor gets the next stone?',
    options: ['Yours, Tona', 'The harbors still in chains'],
    replies: [
      'Tona|Mine, then. An old woman’s harbor, carved on a young woman’s errand.',
      'Tona|The chained ones first. A name carved there is a promise to come back.',
    ],
  },
  4: {
    prompt: 'Where shall the lanterns hang?',
    options: ['Hang the lanterns on the ships', 'Set them in the shallows'],
    replies: [
      'Keru|On the masts. Pilots read a sky that answers back.',
      'Keru|In the shallows. A little light lets a lost canoe find the reef gap.',
    ],
  },
  5: {
    prompt: 'Or should the children choose the pattern?',
    options: ['Lay them out like the stars', 'Let the children choose'],
    replies: [
      'Oyaní|The temple pattern, then. They will walk the sky before they learn its name.',
      'Oyaní|Children rarely get a pattern wrong. They only teach us another one.',
    ],
  },
  6: {
    prompt: 'Who learns the first song?',
    options: ['Teach me the first song', 'Teach the children first'],
    replies: [
      'Yanel|Badly, then. The first lesson is that the sea forgives a bad singer.',
      'Yanel|The children will have it by dawn. You may hum along from the back.',
    ],
  },
  7: {
    prompt: 'Who keeps the black glass?',
    options: ['Keep it for the guard', 'Share it with every harbor'],
    replies: [
      'Tibán|A watch is only as sharp as its edge. The glass will earn its keep.',
      'Tibán|Black glass for every shore. The island meant it that way, I think.',
    ],
  },
}
export const enemies: Record<string, [number, number, number, number]> = {
  Raider: [70, 11, 2.25, 1.9],
  Corsair: [80, 9, 2.2, 1.17],
  Marksman: [60, 17, 17, 3.8],
  Halberdier: [115, 18, 3.4, 2.3],
  Ironclad: [145, 22, 2.6, 2.7],
  Officer: [120, 16, 2.65, 1.9],
  Alchemist: [140, 20, 10, 3.1],
  'Cage Shade': [90, 15, 2.8, 1.9],
  Sailor: [50, 9, 2.3, 1.75],
  Sentinel: [130, 18, 4.1, 2.4],
  ...Object.fromEntries(Object.entries(SPECIES).map(([name, sp]) => [name, sp.stats])), // 0.18 bestiary rows
}
export const bosses: Record<string, number> = {
  'Captain Vela': 220,
  'The Red Corsair': 520,
  'The Ash Warden': 560,
  'Capitán Herrera': 640,
  'The Salt Baron': 650,
  'Fray Toribio': 660,
  'Captain Ibarra': 740,
  'Governor Valderrama': 990,
  'The Old Tooth': 900,
}
export const foesOfTheFleet = [
  'The Iron Vicar',
  'Captain Bruma',
  'Commodore Vega',
  'Inés of the Veil',
  'The Pale Envoy',
  'Admiral Ortes',
]
export const binds = {
  forward: 'w',
  back: 's',
  left: 'a',
  right: 'd',
  sprint: 'shift',
  jump: ' ',
  interact: 'e',
  dive: 'g',
  dodge: 'c',
  crouch: 'z',
  tidecall: 'f',
  sunburst: 'q',
  call: 'r',
  vision: 't',
  storm: 'x',
  lock: 'l',
  target: '\\',
  kick: 'o',
  camera: 'v',
  eat: 'h',
  atlas: 'tab', // m also opens it (input.ts controlFor)
  journal: 'y',
  inventory: 'i',
  pause: 'p',
  slot1: '1', // 0.26: the action bar (satchel.ts)
  slot2: '2',
  slot3: '3',
  slot4: '4',
  swap: '5', // next weapon; the wheel does the same
}
export const FOODS = ['guava', 'reef_fish', 'bread', 'salve', 'leaf'] // the Eat key takes the first one in the pack
export type Action = keyof typeof binds
export const keyLabel = (key: string) =>
  key === ' ' ? 'Space' : key.length > 1 ? key.slice(0, 1).toUpperCase() + key.slice(1) : key.toUpperCase()
export const defaults = {
  quality: 'Balanced',
  resolution: 'Auto' as string, // 'Auto' or a share of the screen per side (governor.ts)
  look: 'Story' as string, // art style (look.ts): 'Story' follows the act, a name pins one
  difficulty: 'Normal',
  sensitivity: 50,
  sound: true,
  volume: 45,
  motion: true,
  labels: true,
  numbers: true, // floating combat numbers
  largeText: false,
  toggle: false,
  coached: false, // the one-time touch coach-mark has been dismissed
  tips: [] as string[], // contextual one-shot tips already shown (src/game/ui-rules.ts)
  binds: { ...binds },
  keys: 1, // 0.26: these binds have the map on Tab (journey.ts upgradeSettings)
}
export type Settings = typeof defaults & { calmSea?: boolean; screen?: 'turned' | 'upright' } // calm sea: no breath meter (accessibility). screen: how a phone is held, absent = never asked, plays turned

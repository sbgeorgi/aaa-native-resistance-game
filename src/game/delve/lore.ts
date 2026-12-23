// The words of the eight temples. One idea runs under all of them: the Iron Fleet took the zemís and caged the storm,
// the water stopped moving, and the drowned, who should have drifted to rest, stood up and obey the last order they heard.

import type { RoomKind } from '../dungeon-plan'

/** Every RoomKind of the floor plan, in the order the name lists below follow */
export const ROOM_KINDS = [
  'entry', 'hall', 'gauntlet', 'arena', 'crossing', 'font', 'boss', 'vault', 'shrine', 'sigil', 'secret', 'flood', 'rite', 'sluice', 'cells',
] as const satisfies readonly RoomKind[]

export type Lore = {
  line: string // on the threshold card
  warden: { name: string; title: string; intro: string; fall: string }
  tablets: [string, string, string]
  rooms: Record<RoomKind, string>
}

const rooms = (...names: string[]) => Object.fromEntries(ROOM_KINDS.map((k, i) => [k, names[i]])) as Lore['rooms']

export const LORE: readonly Lore[] = [
  {
    // Chamber of Dawn
    line: 'Aroa carried the sun down here to keep it safe. Its guard is still waiting for morning.',
    warden: {
      name: 'Oriol the Unsetting', title: 'Captain of the Dawn Watch',
      intro: 'My watch ends at sunrise. There has not been a sunrise.',
      fall: 'Ah. There it is.',
    },
    tablets: [
      'We saw the iron sails at dusk and carried the sun disc down that same night. Forty of us, one rope, and no light but the thing we carried.',
      'The captain barred the door from inside and told his watch to hold until dawn. Nobody told them that dawn was on the other side of it.',
      'When the storm was caged the water stopped moving. The drowned should have drifted to rest. Instead they stood up and went back to their posts.',
    ],
    rooms: rooms(
      'Morning Stair', 'Hall of the Forty', 'The Long Rope', 'Court of the Watch', 'The Dark Span', 'Basin of First Light', 'Where Dawn Waits',
      'The Captain’s Stores', 'Niche of Embers', 'Sun Seal', 'The Unswept Corner', 'Low-Water Court', 'Mirror Court', 'The Dawn Cistern', 'Watchmen’s Bunks',
    ),
  },
  {
    // Hall of Rain
    line: 'It has rained in this hall for twelve years. There is no sky above it.',
    warden: {
      name: 'The Weeping Bailiff', title: 'Keeper of the Cistern Gaol',
      intro: 'Every drop is a name. I have them all. I have yours.',
      fall: 'Let it… let it stop raining.',
    },
    tablets: [
      'This hall was cut like the belly of a drum. When the rains came, the whole mountain kept time with us.',
      'The fleet’s soldiers opened the channels and made it a prison. A cell with no walls: only water, as far as your arms can reach.',
      'Their bailiff counted the prisoners each night. They drowned the year the storm was caged, and he is still counting. The number never comes out right.',
    ],
    rooms: rooms(
      'The Dripping Stair', 'Drum Hall', 'Spout Walk', 'The Counting Yard', 'Gutter Span', 'Still Pool', 'The Cistern Gaol',
      'Confiscation Room', 'Cup of Offerings', 'Rain Seal', 'The Dry Cell', 'The Drowned Yard', 'Drummers’ Round', 'The Three Wheels', 'Wet Cells',
    ),
  },
  {
    // Root Sanctuary
    line: 'Maruva’s forest does not forgive a debt. It grows over it.',
    warden: {
      name: 'The Grafted Surveyor', title: 'Who Measured the Forest',
      intro: 'Four hundred paces of good timber. Three hundred ninety. It keeps… moving.',
      fall: 'It measured me.',
    },
    tablets: [
      'Do not cut what holds the hill together. The root is older than the stone, and the stone is older than our word for it.',
      'A man from the ships came with chains and pegs to count the trees for masts. He drove his last peg into the heartroot, and the root drove something back.',
      'Listen at the wall. That is not water. That is something breathing very, very slowly.',
    ],
    rooms: rooms(
      'The Root Stair', 'Hall of Trunks', 'The Thorn Run', 'The Felled Court', 'The Living Bridge', 'Sap Spring', 'The Heartroot',
      'The Timber Count', 'Weavers’ Nook', 'Seed Seal', 'The Hollow Trunk', 'Mangrove Pool', 'The Great Loom', 'The Sunken Grove', 'The Peg Pens',
    ),
  },
  {
    // Sunken Choir
    line: 'Itabo built its choir into the ground. It is still holding the last note.',
    warden: {
      name: 'Precentor Amaro', title: 'Voice of the Undertow',
      intro: 'Hush. You are flat, and the sea is listening.',
      fall: 'Rest. It is written as a rest.',
    },
    tablets: [
      'Each hollow stone sounds one note. Our masons cut them by ear, in the dark, over ninety years.',
      'A friar came to teach the choir his own hymns, so they would forget which song holds the storm. The drowned learned them well. They have not stopped singing.',
      'If you hear your own name in the harmony, do not answer. It is only the room trying to finish a chord.',
    ],
    rooms: rooms(
      'The Hushed Stair', 'Nave of Echoes', 'The Long Breath', 'The Choir Floor', 'The Held Note', 'Font of Silence', 'The Undertow Loft',
      'The Hymnal Store', 'Listeners’ Niche', 'Song Seal', 'The Rest', 'The Flooded Stalls', 'The Singing Stones', 'The Low Register', 'Practice Cells',
    ),
  },
  {
    // Salt Archive
    line: 'Salt remembers every word left on it. Someone down here means to keep them all.',
    warden: {
      name: 'The Crystalline Archivist', title: 'Keeper of Every Last Word',
      intro: 'You are not catalogued. Hold still. This will only take forever.',
      fall: 'Entry closed.',
    },
    tablets: [
      'Before the strangers brought paper there was salt. Speak over the brine, leave it to dry, and hold the crystal to your ear.',
      'A clerk of the fleet wrote down every order the captains gave. When they told him to burn the shameful ones, he carried his ledgers down here instead.',
      'They walled him in with his books. The salt grew over the door from the inside, and he has not missed an entry since.',
    ],
    rooms: rooms(
      'The White Stair', 'Ledger Hall', 'The Brine Gallery', 'Court of Orders', 'The Crust Bridge', 'Sweetwater Basin', 'The Last Page',
      'The Sealed Orders', 'The Speaking Crystal', 'Salt Seal', 'The Burned Index', 'The Brine Flats', 'Hall of Seven Stars', 'The Evaporation Pans', 'The Clerks’ Stalls',
    ),
  },
  {
    // Star Temple
    line: 'The ceiling is a second sky. Since the storm was chained, it has been falling.',
    warden: {
      name: 'The Starless Navigator', title: 'Last Pilot of the Second Sky',
      intro: 'I steered by a light that had already died. So did you. So does everyone.',
      fall: 'There. North.',
    },
    tablets: [
      'Three arcs of stars for three crossings. The outer arc has a gap, and every pilot is told: do not steer by the gap.',
      'She took the iron captains aboard and steered them by the gap, so they would never find our islands. She never found them again herself.',
      'When the storm was caged, the stars down here came loose. We sweep them up each morning. They are still warm.',
    ],
    rooms: rooms(
      'The Night Stair', 'Hall of Constellations', 'The Falling Walk', 'The Pilots’ Court', 'Span of the Gap', 'Well of Reflections', 'The Second Sky',
      'The Chart Room', 'The Lodestar Niche', 'Star Seal', 'The Gap', 'The Tide Table', 'The Three Arcs', 'The Water Clock', 'The Novices’ Cells',
    ),
  },
  {
    // Heart of Ash
    line: 'The mountain under Ceniza is not asleep. It is holding its breath.',
    warden: {
      name: 'The Ashen Regent', title: 'Who Taxed the Mountain',
      intro: 'I asked the mountain for iron. It gave me all of it. At once.',
      fall: 'Paid. In full.',
    },
    tablets: [
      'Leave the first fish. Leave the first fruit. Leave the first word of the morning. The mountain is owed, and it counts.',
      'The regent sent three hundred of our people down to dig iron for the fleet’s chains. The mountain sealed the shaft behind them. They are still digging.',
      'The regent’s tax book, half burned: fish, fruit and morning words, each struck through. The last line says iron, and no price is written beside it.',
    ],
    rooms: rooms(
      'The Cinder Stair', 'The Tribute Hall', 'The Vent Run', 'The Diggers’ Yard', 'The Ember Bridge', 'The Cool Spring', 'The Throat of the Mountain',
      'The Tax Store', 'The First-Fruit Niche', 'Fire Seal', 'The Painted Wall', 'The Ash Wash', 'The Two Hearths', 'The Quenching Troughs', 'The Diggers’ Pens',
    ),
  },
  {
    // Captive Zemí Vault
    line: 'The fleet could not break the old voices. So it built them a cage, and called it a cathedral.',
    warden: {
      name: 'The Ironwright', title: 'Who Forged the Storm’s Chain',
      intro: 'Link nine hundred. Link nine hundred and one. Give me your wrists, girl. I am nearly done.',
      fall: 'It was only ever as strong as… me.',
    },
    tablets: [
      'The stolen zemís came here in iron chests, one from every island. No single voice sleeps the storm, so they caged them all together.',
      'Nine hundred links, each quenched in seawater, each hammered on the name of someone who refused.',
      'Scratched low on the anvil, by the smith himself: four anchors hold every cage, and I cannot forge an iron that powder will not crack.',
    ],
    rooms: rooms(
      'The Iron Stair', 'Hall of Empty Plinths', 'The Chain Walk', 'The Forge Court', 'The Link Bridge', 'The Quenching Font', 'The Cathedral Cage',
      'The Plunder Hold', 'The Hidden Zemí', 'Iron Seal', 'The Broken Link', 'The Flooded Hold', 'The Anchor Hall', 'The Forge Sluice', 'The Zemí Cages',
    ),
  },
]

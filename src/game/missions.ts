import { place, temple, mouth, type Point } from './world'

export const chapters = [
  'Red Sails at Dawn',
  'Six Shores, One Tide',
  'The Quiet Storm',
  'Breaking the Cage',
  'Sovereign Isles',
  'Open Waters',
]
export const acts = ['Prologue', 'Act I', 'Act II', 'Act III', 'Act IV', 'Epilogue']
export type Kind =
  | 'talk'
  | 'collect'
  | 'race'
  | 'reach'
  | 'touch'
  | 'spirit'
  | 'fight'
  | 'fleet'
  | 'cast'
  | 'dive'
  | 'puzzle'
  | 'door'
  | 'exit'
  | 'see'
  | 'board'
  | 'night'
  | 'trail'
  | 'seal'
  | 'name'
  | 'ending'
export type Choice = readonly string[]
export const options = (c: Choice) => {
  const n = c.length / 2
  return c.slice(0, n).map((label, i) => ({ label, flag: c[n + i] }))
}
export type Beat = {
  kind: Kind
  label: string
  points: Point[]
  speaker?: string
  lines: string[]
  count: number
  enemy?: string
  choice?: Choice
  key?: string
  inside?: boolean
  statue?: string
}
export type Mission = {
  id: string
  name: string
  site: number
  act: number
  xp: number
  stones: number
  flags: string[]
  steps: Beat[]
}
export const campaign: Mission[] = []
const M = (
  id: string,
  name: string,
  site: number,
  xp: number,
  stones: number,
  flags: string,
  ...steps: Beat[]
) =>
  campaign.push({
    id,
    name,
    site,
    act: id.startsWith('P') ? 0 : Number(id[0]),
    xp,
    stones,
    flags: flags.split(' ').filter(Boolean),
    steps,
  })
const b = (
  kind: Kind,
  label: string,
  p: Point | Point[],
  lines: string[] = [],
  extra: Partial<Beat> = {},
): Beat => ({
  kind,
  label,
  points: Array.isArray(p) ? p : [p],
  lines,
  count: Array.isArray(p) ? p.length : 1,
  ...extra,
})
const talk = (n: string, label: string, p: Point, lines: string[], choice?: Choice) =>
  b('talk', label, p, lines, { speaker: n, choice })
const fight = (enemy: string, count: number, p: Point, lines: string[] = [], label?: string) =>
  b('fight', label ?? `Defeat ${enemy}`, p, lines, { enemy, count })
const fleet = (count: number, label: string, p: Point, lines: string[] = []) =>
  b('fleet', label, p, lines, { count })
const touch = (label: string, p: Point, lines: string[] = []) => b('touch', label, p, lines)
const seal = (label: string, i: number, lines: string[] = []) => b('seal', label, temple(i), lines)
const spirit = (n: string, p: Point, lines: string[]) =>
  b('spirit', 'Commune with the ' + n, p, lines, { statue: n.replaceAll(' ', '') })
const enter = (label: string, id: number) => b('door', label, mouth(id))
const inside = (step: Beat) => ({ ...step, inside: true })
const exit = () => inside(b('exit', 'Return to the surface', { x: 0, z: 5 }))
const cast = (key: string, label: string, p: Point, lines: string[] = []) =>
  b('cast', label, p, lines, { key })
const p = place
export const iri = p(0, -1.55, 33.1),
  sairo = p(0, 1.35, 2.3),
  toaro = p(0, -12, 28),
  sandPoint = p(0, 65, 36)
export const ringPath = [p(0, 0, -32), p(0, 4, -53), p(0, 18, -72), p(0, 35, -81)]
export const gate = p(0, 52, -91)
M(
  'P-1',
  'First Catch',
  0,
  0,
  0,
  'p_festival_done',
  talk('Elder Iri', 'Speak with Elder Iri at the fire', iri, [
    'Iri|There you are. Hold out your hand, Amana. Let me see your wrist in the light.',
    'Amana|It’s just a mark, Iri. The sun hasn’t moved since yesterday.',
    'Iri|Your mother’s mark. Keep it out of sight when strangers come.',
    'Amana|You said no strangers would find this reef.',
    'Iri|I said a lot of things when you were five. Now bring three guavas for the feast. Try the baskets by the path down to the pier.',
    'Iri|Eat first. Then go and lose to Sairo, as tradition demands.',
  ]),
  b(
    'collect',
    'Collect three guavas for the feast',
    [p(0, 3.1, 29), p(0, 4.6, 24.5), p(0, 2.5, 19)],
    ['Amana|Three for the feast. And not one with a bite missing.'],
  ),
  talk('Sairo', 'Meet Sairo at the pier', sairo, [
    'Liani|I tied the cords myself this year. Give my brother a head start, will you?',
    'Sairo|She’s the only one here who thinks you’re faster than me.',
    'Amana|That makes two of us.',
    'Sairo|Through the four blue gates and out to the reef. Last one there cleans the fish. Again.',
  ]),
  b('race', 'Sail through the First Catch gates', ringPath, [
    'Sairo|Where are you going? The last gate’s by the point!',
  ]),
)
M(
  'P-2',
  'Red Sails at Dawn',
  0,
  0,
  0,
  'p_drowned',
  b('race', 'Reach the reef gate', gate, ['Amana|Sairo… those sails.', 'Sairo|Turn back! Amana! AMANA!']),
  b(
    'dive',
    'Swim toward the light below',
    p(0, 61, -105),
    [
      'The Reef Guardian|A white conch, warm as a hand. A voice inside it crosses twelve years of water.',
      'A whisper|Float first, child.',
    ],
    { statue: 'ReefTurtle' },
  ),
)
M(
  'P-3',
  'The Tide Answers',
  0,
  60,
  1,
  'p_tideborn aroa_harbor_free',
  cast('tidecall', 'Call the tide at the water’s edge', p(0, -5, 11), [
    'Amana|The sea is moving with my breath.',
    'Sairo|Then breathe. I’ll get the little ones inside.',
  ]),
  fight(
    'Raider',
    3,
    p(0, -6, 10),
    [
      'Sairo|Up you get, pilot. There’s a second boat!',
      'Captain Vela|One girl and a seashell? Take her alive. The Friar pays for curiosities.',
    ],
    'Defend the harbor',
  ),
  fight('Captain Vela', 1, p(0, 7, 9), [
    'Sairo|Liani! They have Liani! LIANI!',
    'Iri|Where did you get that?',
    'Amana|The sea.',
    'Iri|…That was your mother’s. Come. There’s a place on the hill I should have shown you long ago.',
  ]),
)
M(
  '1-1',
  'Dawn Court',
  0,
  60,
  1,
  'court_aroa',
  b('reach', 'Climb the trail to the Dawn Court', mouth(0), [
    'Iri|Every Tideborn hears the courts. Your mother heard them in her sleep.',
  ]),
  seal('Awaken the standing stones', 0, [
    'Twelve years earlier|Araya stands on this same stone. One red sail cuts into a wall of rain.',
    'Araya|Not my island. Not my child.',
  ]),
  cast('sunburst', 'As Araya, call down the sun', temple(0), [
    'Araya|The mast is coming down. I can’t feel the bottom.',
    'A memory|For a heartbeat, a longboat appears through the rain. Then the court falls silent.',
  ]),
)
M(
  '1-2',
  'The Council That Will Not Sit',
  0,
  25,
  0,
  'council_called',
  talk(
    'Cacique Toaro',
    'Attend the council at the batey',
    toaro,
    [
      'Toaro|Six places set, and not a single chief. Only messengers.',
      'Amana|Call them again.',
      'Toaro|Twelve years of silence, and now they want my conch to sound like a plea. Whose voice should the council hear first?',
    ],
    ['The fishers’ voice', 'The elders’ voice', 'voice_fishers', 'voice_elders'],
  ),
  talk('Cayama runner', 'Hear the Cayama runner', p(0, -7, 27), [
    'Runner|Our boats are burning. Your friends in Maruva have gone silent.',
    'Sairo|So we go to them. Easier to argue face to face.',
  ]),
  talk('Sairo', 'Prepare a canoe at the pier', sairo, [
    'Sairo|Toaro gave us his old sail. First we clear Sand Point. I need to know if they left my sister there.',
  ]),
)
M(
  '1-3',
  'Garrison at Sand Point',
  0,
  80,
  0,
  'aroa_free',
  cast('vision', 'Scout Sand Point with Spirit Vision', p(0, 53, 29)),
  touch('Quiet the bell at Sand Point', p(0, 60, 32)),
  b(
    'touch',
    'Free the captives',
    [p(0, 66, 40), p(0, 73, 36)],
    ['Harbor pilot|Liani was taken east. We heard someone promise the girl a ship of her own.'],
  ),
  fight('Officer', 1, sandPoint, [
    'Sairo|They’ll have to go through us to reach the canoes now. I’m coming with you.',
  ]),
)
M(
  '1-4',
  'Smoke over the Cliffs',
  1,
  100,
  0,
  'met_arani',
  b('reach', 'Cross the Windward Passage to Cayama', p(1, -46, -98), [
    'Sairo|Two launches. They’ve seen our sail.',
  ]),
  fleet(2, 'Break through the patrol launches', p(1, -37, -85)),
  b('reach', 'Climb to the waterfall cove', p(1, 56, 74)),
  talk('Elder Arani', 'Find Elder Arani', p(1, 63, 83), [
    'Arani|Took you long enough, Aroa. Your mother could sail that channel blind.',
    'Amana|She never told me.',
    'Arani|She didn’t have time. Here. Take the Guayacán. They’re coming back for the yard.',
  ]),
)
M(
  '1-5',
  'The Boatbuilders’ Gamble',
  1,
  140,
  2,
  'cayama_free ibarra_met',
  fight(
    'Corsair',
    4,
    p(1, 29, 31),
    ['Arani|The chief signed their treaty and the Corsair burned our boats anyway.'],
    'Defend the shipyard',
  ),
  fight(
    'Sailor',
    3,
    p(1, 17, 15),
    ['The Red Corsair|Which of you wants to see the color of a burning sea?'],
    'Repel the second landing',
  ),
  fight('The Red Corsair', 1, p(1, 6, 7), [
    'Ibarra|Valderrama wants this island whole, Corsair, not ash.',
    'Ibarra|You fight like the sea is on your side. Perhaps it is. We’ll find out.',
    'Arani|A treaty is a rope. Ours was around our own necks. Take my Tide-Runner to Maruva.',
  ]),
)
M(
  '1-6',
  'Rainwood Silence',
  2,
  120,
  0,
  'met_nima spirit_heron',
  b('reach', 'Find the ash grove on Maruva', p(2, -19, 55)),
  fight(
    'Cage Shade',
    3,
    p(2, -23, 59),
    ['Sairo|Those prints. The bird went that way.', 'Amana|Then she went the other.'],
    'Disperse the shades',
  ),
  b('trail', 'Follow the Mist Heron against its tracks', [p(2, -38, 71), p(2, -53, 86), p(2, -46, 105)]),
  spirit('Mist Heron', p(2, -52, 110), [
    'Amana|Your feet are pointed toward the shore. What are you looking for in the trees?',
  ]),
  talk('Elder Nima', 'Reach the hidden weavers', p(2, -62, 108), [
    'Nima|It hasn’t shown itself in twelve years. Not since your mother.',
    'Sairo|Do you know where they take the captives?',
    'Nima|Start with the sawmill. Free the camps first, or their families will pay for it.',
  ]),
)
M(
  '1-7',
  'The Ash Warden',
  2,
  160,
  2,
  'maruva_free',
  b(
    'touch',
    'Free the logging camps',
    [p(2, -81, 118), p(2, 49, 114), p(2, 91, 74)],
    ['The Ash Warden|Every tree here is a mast for the Crown. Even the one you’ll hang from.'],
  ),
  fight('The Ash Warden', 1, p(2, 77, 56), [
    'Nima|The fires are going out. My loom is yours. Find Oramí, he’s been waiting for you.',
  ]),
)
M(
  '1-8',
  'The Empty Hurricane',
  2,
  40,
  0,
  'quiet_noticed',
  talk('Behique Oramí', 'Speak with Behique Oramí', p(2, -3, 43), [
    'Oramí|Something is holding the sea’s breath. Even the birds have gone.',
    'Nima|Twelve years we called it luck. Luck does not leave with the birds.',
    'Oramí|Look at the empty shrine with your other eyes.',
  ]),
  cast('vision', 'Read the empty shrine in Spirit Vision', mouth(2), [
    'Amana|There was a zemí here. Someone lifted it from the stone.',
    'Oramí|Ask the keepers of Itabo what happens when the voices of the islands go quiet.',
  ]),
)
M(
  '1-9',
  'Council Fire',
  0,
  100,
  0,
  'council_three sairo_gone',
  talk(
    'Cacique Toaro',
    'Return to the council fire',
    toaro,
    [
      'Toaro|One fire is a camp. Eight fires is a people. Today we light three.',
      'Sairo|Valderrama has offered to return our captives. We should meet him.',
      'Amana|Ask the boatbuilders what his word is worth.',
      'Sairo|You’d trade my sister for a speech. Do you really expect me to stay?',
    ],
    ['Stay with us', 'Then go', 'sairo_stayed', 'sairo_stung'],
  ),
  touch('Look for Sairo at the pier', p(0, 0, -7), [
    'Amana|His canoe is gone.',
    'Council fire|Three fires lit. Five shores still dark.',
  ]),
)
M(
  '2-1',
  'Terraces of the Sun',
  3,
  120,
  0,
  'met_tona',
  b('reach', 'Reach Itabo in the Southern Reefs', p(3, 12, -24)),
  talk('Elder Tona', 'Find Tona in the valley', p(3, 48, 106), [
    'Tona|They put iron on the steps our grandparents carved. The sun will remember.',
    'Amana|If I give you back the terraces, will you teach me the song?',
    'Tona|If we still have a voice by evening.',
  ]),
)
M(
  '2-2',
  'Silence the Guns',
  3,
  180,
  2,
  'itabo_free court_itabo',
  b('touch', 'Reclaim the three terraces', [p(3, 72, 116), p(3, 56, 150), p(3, 11, 174)]),
  fight('Capitán Herrera', 1, p(3, 15, 153), [
    'Herrera|There are a hundred more ships behind me. Do you think that light will stop them?',
  ]),
  seal('Awaken the Sun Court of the Terraces', 3, [
    'Tona|There, in the shallows. I think someone remembers you.',
  ]),
)
M(
  '2-3',
  'The Reef Guardian',
  3,
  120,
  0,
  'spirit_reef vision_chests',
  spirit('Reef Guardian', p(3, 17, -12), [
    'Amana|You were there. When I drowned.',
    'The Reef Guardian|One slow blink. Air fills your lungs like a second tide.',
  ]),
  b('dive', 'Dive to the sunken shrine', p(3, 23, -36), [
    'A vision|The zemís are being taken away in iron chests. Beyond the sails, a fortress of pale coral stone.',
  ]),
)
M(
  '2-4',
  'Songs Before Storms',
  3,
  45,
  0,
  'knows_cage yanel_joined',
  talk(
    'Elder Tona',
    'Listen to the sun song',
    p(3, 4, 31),
    [
      'Tona|No zemí sings alone. That is the whole secret, and now they know it too.',
      'Tona|Cage enough of them and the storm sleeps. Cage the Tideborn among them and it never wakes.',
      'Amana|Who would know to do such a thing?',
      'Tona|A man called Toribio. Ask the navigators of Guaní where his ships go. And tell me, child, which song do we carry first?',
    ],
    ['The harbor songs', 'Araya’s song', 'tona_harbors', 'tona_araya'],
  ),
  talk('Yanel', 'Learn the route to Guaní', p(3, -5, 34), [
    'Yanel|Let me sail with you. My first lesson is simple.',
    'Amana|I can’t sing.',
    'Yanel|Sing it badly. The sea forgives.',
  ]),
)
M(
  '2-5',
  'Salt and Chains',
  4,
  200,
  0,
  'met_keru',
  b('touch', 'Free the workers at the salt pans', [p(4, -36, 58), p(4, 65, 93), p(4, 24, 169)]),
  talk('Navigator Keru', 'Find Navigator Keru', p(4, 34, 167), [
    'Keru|I can read every star over this sea, and they still had me raking salt.',
    'Amana|Eighteen people. We’ll need a bigger boat.',
    'Keru|I have one in mind. The owners might object.',
  ]),
)
M(
  '2-6',
  'Seize the Wind',
  4,
  240,
  2,
  'guani_free ship_caravel',
  b('board', 'Board the caravel off Guaní', p(4, -18, -31), [
    'Keru|A Crown ship with a free crew. The stars will laugh.',
  ]),
  fleet(1, 'Overcome the Salt Baron’s galleon', p(4, -39, -68)),
  fight('The Salt Baron', 1, p(4, -10, 9), [
    'A letter, signed V.|Bring the girl alive. A cage needs a lock, and a second Tideborn is a second lock.',
  ]),
  b('name', 'Name your ship at the pier', p(4, 0, -3)),
)
M(
  '2-7',
  'The Laughing Ray',
  4,
  160,
  1,
  'spirit_ray court_guani',
  spirit('Laughing Ray', p(4, 41, -11), [
    'Laughing Ray|Catch me, little pilot. I have something you might like.',
  ]),
  b('trail', 'Pass through the tide gates', [p(4, 55, -21), p(4, 82, -33), p(4, 110, -20), p(4, 117, 6)]),
  touch('Accept the spark', p(4, 119, 10), [
    'Laughing Ray|They caged the big song. They forgot the little ones. Little ones hide well.',
    'Amana|A storm in the palm of my hand.',
  ]),
)
M(
  '2-8',
  'A Friend’s Wake',
  4,
  90,
  0,
  'sairo_betrayal',
  b('night', 'Wait until dark at Guaní harbor', p(4, 1, 19), [
    'Keru|Canoes on fire! How did they get through the reef?',
    'Amana|I know that sail. Sairo.',
  ]),
  fleet(2, 'Defend the navigators’ canoes', p(4, -16, -42)),
  b('trail', 'Follow Sairo’s wake', [p(4, -47, -39), p(4, -95, -40), p(4, -143, -11)]),
  talk('Sairo', 'Confront Sairo on the sandbar', p(4, -114, 60), [
    'Sairo|He offered me Liani for the reef routes. You’d have done the same. Tell me you wouldn’t.',
    'Amana|I’d have told you.',
    'Ibarra|Your sister is on the Crown’s rock. You’ll see her when the reef routes are paid for.',
  ]),
)
M(
  '2-9',
  'The Living Tide',
  4,
  260,
  3,
  'knows_araya_alive iri_gone',
  talk('Ibarra', 'Surrender to save the beach camp', p(4, -37, 12), [
    'Ibarra|Come aboard, or my orders are to open on that beach.',
    'Amana|If I call the sea now, eighteen of them drown with your ship. I’ll come.',
    'Below deck|A key slips through the bars. Ibarra waits in the dark.',
    'Ibarra|Twelve years without a hurricane. Even God doesn’t keep a sea that calm. They call her la Marea Viva. She’s chained under Fuerte Hierro. Same mark as yours.',
    'Amana|My mother?',
    'Ibarra|Toribio pays for curiosities. I don’t sell children to friars.',
  ]),
  fight('Sailor', 4, p(4, -34, 6), [], 'Escape the Crown crew'),
  b('dive', 'Dive under the reef', p(4, -32, -22)),
  talk('Elder Iri', 'Return to Aroa and confront Elder Iri', iri, [
    'Iri|I saw the boat. I told myself she’d be dead by morning. Then the sky went quiet, and every year I told myself again.',
    'Amana|You let me bury her.',
    'The Living Tide|The storm is not gone. It is caged.',
  ]),
)
M(
  '3-1',
  'Miststone',
  5,
  180,
  0,
  'met_oyani',
  b('reach', 'Climb the Miststone ridges', p(5, -26, 118)),
  talk(
    'Keeper Oyaní',
    'Find Keeper Oyaní',
    p(5, -37, 132),
    [
      'Oyaní|Your elder came ahead of you. She’s helping move the children.',
      'Amana|I don’t want to see her.',
      'Oyaní|Then read the stone. It was written for you. Stars or roots first? But stop that cart.',
    ],
    ['In the stars', 'In the roots', 'oyani_stars', 'oyani_roots'],
  ),
  touch('Free the zemí from the cart', p(5, 13, 128), [
    'Oyaní|I’ll carry this one home. The others are inside.',
  ]),
)
M(
  '3-2',
  'Stars Over Itana',
  5,
  220,
  1,
  'court_itana',
  b('puzzle', 'Align the three star-stones', temple(5)),
  enter('Descend into the Star Temple', 5),
  inside(
    b(
      'touch',
      'Open the three cages',
      [
        { x: -5, z: -10 },
        { x: 5, z: -21 },
        { x: -4, z: -29 },
      ],
      ['Oyaní|Three voices coming back into tune. There’s one missing.'],
    ),
  ),
  inside(
    b(
      'trail',
      'Cross the whispering floor',
      [
        { x: 4, z: -32 },
        { x: -4, z: -35 },
        { x: 3, z: -39 },
      ],
      [
        'Oyaní|Hollow stones drink the water and hum. Walk the broad dry ones, the quiet ones.',
        'Amana|The ones that hum are the ones that give way.',
      ],
    ),
  ),
  inside(
    b(
      'touch',
      'Press the Wave, Shell and Sun seals',
      [
        { x: -5, z: -41 },
        { x: 0, z: -43 },
        { x: 5, z: -41 },
      ],
      [
        'Oyaní|“The sea carries the shell to meet the rising sun.” Wave first, then shell, then sun.',
        'Amana|Three marks, one memory.',
      ],
    ),
  ),
  inside(
    talk(
      'Araya',
      'Hear the voice in the stone',
      { x: 0, z: -38 },
      [
        'Araya|Float first, child. The sea cannot hold what does not fight it.',
        'Amana|The chains are quiet. How do I carry her?',
      ],
      ['Return her memory to the tide', 'Keep her memory in the stone', 'memory_tide', 'memory_stone'],
    ),
  ),
)
M(
  '3-3',
  'The Bound Zemí',
  5,
  320,
  2,
  'zemi_unbound toribio_escaped',
  inside(
    b(
      'touch',
      'Release the chain anchors',
      [
        { x: -5, z: -43 },
        { x: -5, z: -51 },
        { x: 5, z: -51 },
        { x: 5, z: -43 },
      ],
      [
        'Toribio|I am not your enemy, child. I am the reason your islands still have roofs. The storms would have taken them!',
        'Amana|The storms were ours to survive.',
      ],
    ),
  ),
  inside(
    fight('Fray Toribio', 1, { x: 0, z: -49 }, [
      'Amana|He’s taken the lift. The stone… it’s still. It’s resting.',
    ]),
  ),
  exit(),
)
M(
  '3-4',
  'The Captain’s Bridge',
  5,
  260,
  0,
  'itana_free',
  talk('Ibarra', 'Meet Ibarra at the crossing', p(5, 44, 76), [
    'Ibarra|I have my orders. The village is to burn tonight.',
    'Amana|And you stand here alone?',
    'Ibarra|Make it a good duel. My orders are a bad one.',
  ]),
  fight('Captain Ibarra', 1, p(5, 44, 76)),
  talk(
    'Ibarra',
    'Decide Ibarra’s fate',
    p(5, 44, 76),
    ['Ibarra|I know the way into the fortress. If you let me sail, watch for the water gate.'],
    ['Spare him, take his plans', 'Strike', 'Let him go, ask nothing', 'ibarra_ally', 'ibarra_dead', 'ibarra_gone'],
  ),
)
M(
  '3-5',
  'Sairo',
  0,
  120,
  0,
  'iri_returned',
  talk(
    'Sairo',
    'Hear Sairo’s last appeal',
    sairo,
    [
      'Sairo|They put me over the side when they had their routes. Liani is in the Signal tower. I can still help.',
      'Toaro|You are the one he wronged, Amana. The council will hear you.',
    ],
    ['Forgive him', 'Exile him', 'sairo_ally', 'sairo_exiled'],
  ),
  talk('Elder Iri', 'Meet Iri at the Dawn Court', mouth(0), [
    'Iri|The last thing your mother said to me was “Keep the girl off the water.”',
    'Amana|You failed.',
    'Iri|Every single day. I have no right to ask. But let me row beside you.',
    'Amana|When I went under I heard her. All that way, she was still teaching me to float.',
  ]),
)
M(
  '3-6',
  'The Isle of Ash',
  6,
  220,
  1,
  'echoes_heard court_ceniza',
  b('night', 'Climb Ceniza and wait for night', mouth(6), [
    'Oramí|You must ask the storm to help us. And it must agree.',
  ]),
  touch('Listen to the first echo', p(6, -22, 139), [
    'Young Iri|I won! I won!',
    'Araya|You cut the gate, you cheat. Tomorrow we race again.',
  ]),
  touch('Listen to the second echo', p(6, 21, 143), [
    'Araya|Who will remember me if the sea takes me?',
    'Young Iri|I will. And the girl will, too.',
  ]),
  seal('Listen to the last echo', 6, ['Araya|Float first, child. The sea can’t hold what doesn’t fight it.']),
)
M(
  '3-7',
  'The Herald of the Storm',
  6,
  400,
  3,
  'herald_pact',
  b('trail', 'Follow the wind across the caldera', [p(6, 28, 172), p(6, 17, 205), p(6, -25, 188)]),
  cast('tidecall', 'Answer the lightning with the tide', p(6, -25, 188)),
  spirit('Storm Herald', p(6, -28, 182), [
    'The Herald|Twelve years I have pressed against the iron. Call me, little tide, and I will come. But your hand must open the cage.',
  ]),
)
M(
  '3-8',
  'One Tide',
  0,
  50,
  0,
  'council_full',
  talk('Cacique Toaro', 'Convene the Council of Caciques', toaro, [
    'Tona|I can hear the voices from Itana. Already the sea is changing.',
    'Keru|Every harbor has sent boats. Every one.',
    'Toaro|Twelve years of silence. Let’s make some noise.',
    'One Tide|Seven shores. One tide. Nine nights to the dark moon.',
  ]),
)
M(
  '4-1',
  'Call the Storm',
  7,
  300,
  0,
  'storm_loose',
  cast('storm', 'Call the storm before Sola', p(7, 26, -122), [
    'Valderrama|Tideborn. Your mother cost me twelve years of patience. I will take the rest of yours.',
    'Keru|Stars don’t lie. Charts do. Keep her bow to the calm.',
  ]),
  fleet(3, 'Break the line of galleons', p(7, 5, -92)),
  b('touch', 'Break the harbor chain', [p(7, -19, -41), p(7, 20, -42)]),
)
M(
  '4-2',
  'Breach',
  7,
  100,
  0,
  'breach',
  touch('Find the water gate', p(7, 2, 5)),
  b('reach', 'Reach the Customs district', p(7, -24, 42)),
)
M(
  '4-3',
  'Iron Streets',
  7,
  300,
  0,
  'liani_free',
  fight('Ironclad', 3, p(7, -28, 48), [], 'Take the Customs district'),
  fight('Halberdier', 4, p(7, 28, 69), [], 'Take the Rampart'),
  talk('Liani', 'Free the Signal tower captives', p(7, 57, 85), [
    'Liani|Amana! I’ve counted all the stairs. I know every door.',
    'Amana|Can you get these people out?',
    'Liani|I can take them all the way home. Your mother’s down below. Tell her I remembered the song.',
  ]),
)
M(
  '4-4',
  'The Captive Zemí Vault',
  7,
  0,
  0,
  'araya_free toribio_dead',
  enter('Enter the vault beneath the old court', 7),
  inside(
    b(
      'touch',
      'Open the twelve cages',
      Array.from({ length: 12 }, (_, i) => ({ x: i % 2 ? 5 : -5, z: -7 - Math.floor(i / 2) * 7.6 })),
      ['Toribio|The zemís hold the song. Only her breath holds it asleep.'],
    ),
  ),
  inside(fight('Fray Toribio', 1, { x: 0, z: -48 })),
  inside(talk('Araya', 'Free Araya', { x: 0, z: -53 }, ['Araya|…You floated.', 'Amana|You told me to.'])),
  exit(),
)
M(
  '4-5',
  'Valderrama',
  7,
  600,
  0,
  'valderrama_dead',
  fight(
    'Sentinel',
    3,
    p(7, -17, 74),
    [
      'Valderrama|You think a storm frees you? Storms pass. Crowns don’t.',
      'Araya|Then we’ll be the storm that doesn’t pass.',
    ],
    'Reclaim the ramparts',
  ),
  fight('Governor Valderrama', 1, p(7, 7, 31)),
  cast('tidecall', 'Call the last tide beside Araya', p(7, 0, 9)),
)
M('4-6', 'Sovereign', 0, 0, 0, 'sovereign', b('ending', 'Return to Aroa for the last council', iri))

export const dialogueNames: Record<string, number> = {
  Iri: 0,
  'Elder Iri': 0,
  Sairo: 1,
  Toaro: 2,
  'Cacique Toaro': 2,
  Amana: 3,
  Araya: 4,
  Nima: 5,
  'Elder Nima': 5,
  Ibarra: 6,
  'Captain Ibarra': 6,
  Toribio: 7,
  'Fray Toribio': 7,
  Valderrama: 8,
  'Governor Valderrama': 8,
  'Elder Arani': 9,
  Arani: 9,
  Oyaní: 10,
  'Keeper Oyaní': 10,
  Tona: 5,
  'Elder Tona': 5,
  Keru: 11,
  'Navigator Keru': 11,
}

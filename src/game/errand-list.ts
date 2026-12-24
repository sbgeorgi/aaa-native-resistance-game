// 0.26 Side quests, data only (errands.ts plays them). journey.ts reads the save's shape from here, so this file imports neither it nor the wilds
import { deepQuests } from './deep-quests'
import type { Beat } from './missions'
import { boardAt, jobsOf } from './water/jobs'
import { place, type Point } from './world'

/** `go` takes its points in order, `clear` is a sea-floor place whose own squad must be beaten, `tooth` is the shark deep.ts runs */
export type StepKind = 'talk' | 'go' | 'fight' | 'gather' | 'touch' | 'see' | 'night' | 'escort' | 'dive' | 'clear' | 'tooth' | 'sea'
export type ErrandProp = 'pot' | 'bundle' | 'stone' | 'flag' | 'plant' | 'glow'
/**
 * Where: `h2` in hamlet 2, `g1` at grove 1, `v` in the village, `b-40` on the beach 40 m west of the pier, `home` with the giver.
 * `h2+45` is a spot on the paths 45 m out of it, `@1` another one. A function gives the points themselves
 */
export type Where = string | (() => Point[])
export type Step = {
  kind: StepKind
  label: string
  at: Where
  n?: number
  who?: string // the person of a talk or an escort; without one a talk is with the giver
  lines?: string[]
  b?: string[] // the lines instead, once the second answer was given
  pick?: [string, string]
  foes?: string[]
  title?: string // the first foe's name
  prop?: ErrandProp
  to?: string // where an escort ends
  job?: string // the harbour's side job (water/jobs.ts) a `sea` step waits for
}
export type Errand = {
  id: string
  name: string
  site: number
  giver: string
  at: Where
  ask: string[]
  steps: Step[]
  after: string // what the giver says ever after
  afterB?: string
  leaves?: string // who or what stands by the giver afterwards: a name, or a prop
  needs?: string
  end?: true // the last of a chain: a legendary, and double pay
  xp?: number
  stones?: number
  pearl?: string
  unique?: true
}
export type ErrandSave = { on: Record<string, number>; done: string[]; track?: string[] }
const KEPT = 96
/** The optional `errands` of a save (journey.ts) */
export function validErrands(v: unknown): v is ErrandSave | undefined {
  if (v === undefined) return true
  if (!v || typeof v !== 'object') return false
  const { on, done, track } = v as ErrandSave, id = (k: unknown) => typeof k === 'string' && k.length > 0 && k.length < 24
  const ids = (l: unknown) => Array.isArray(l) && l.length <= KEPT && l.every(id) && new Set(l).size === l.length
  return !!on && typeof on === 'object' && !Array.isArray(on) && Object.keys(on).length <= KEPT &&
    Object.entries(on).every(([k, n]) => id(k) && Number.isInteger(n) && n >= 0 && n < 32) && ids(done) && (track === undefined || ids(track))
}

const talk = (who: string, label: string, at: Where, lines: string[], more: Partial<Step> = {}): Step => ({ kind: 'talk', label, at, who, lines, ...more })
const home = (label: string, lines: string[], b?: string[]): Step => ({ kind: 'talk', label, at: 'home', lines, b })
const go = (label: string, at: Where, lines?: string[]): Step => ({ kind: 'go', label, at, lines })
const fight = (label: string, at: Where, foes: string[], title?: string, lines?: string[]): Step => ({ kind: 'fight', label, at, foes, title, lines })
const gather = (label: string, at: Where, n: number, prop: ErrandProp, lines?: string[]): Step => ({ kind: 'gather', label, at, n, prop, lines })
const touch = (label: string, at: Where, n: number, prop: ErrandProp, lines?: string[]): Step => ({ kind: 'touch', label, at, n, prop, lines })
const escort = (who: string, label: string, at: Where, to: string, lines: string[], foes?: string[]): Step => ({ kind: 'escort', who, label, at, to, lines, foes })

// Three chains: the canoe (paddles, hull, seats), the deserter (boots, debt), the map (pages, margin, blank)
const LAND: Errand[] = [
  // ---- Aroa ----
  { id: 'net', name: 'The Borrowed Net', site: 0, giver: 'Naní', at: 'v+36', leaves: 'Teyo',
    ask: ['Naní|Someone borrows my net every night. It comes back wet. And mended.', 'Amana|A thief who mends?', 'Naní|Badly. I want to know who ties knots like that.'],
    steps: [
      touch('Follow the wet footprints', 'v+50', 3, 'glow'),
      talk('Teyo', 'Speak with the boy on the beach', 'b-44', ['Teyo|Don’t tell her. My father has the fever. I fish for both of us.', 'Teyo|She taught me that knot. I never got it right.'], { pick: ['Keep his secret', 'Tell Naní the truth'] }),
      home('Go back to Naní', ['Amana|The sea borrowed it.', 'Naní|Did it. Then tell the sea I leave stew by the door, too.'], ['Amana|It’s Teyo. His father is sick.', 'Naní|He could have asked. Nets come with supper in this house.']),
    ],
    after: 'Naní|The sea ate two bowls last night. It’s growing.', afterB: 'Naní|Teyo’s knots hold now. His father walked to the shore today.' },
  { id: 'pots', name: 'Drums at Guava Rest', site: 0, giver: 'Bayo', at: 'h2', leaves: 'pot',
    ask: ['Bayo|Raiders. Three nights now. They drum in the dark so we can’t sleep.', 'Amana|Raiders don’t drum, Bayo.', 'Bayo|These ones do. Go and see. I’ll guard the soup.'],
    steps: [
      go('Find where the drumming comes from', 'h2+42', ['Amana|Hoofprints. And somebody’s best cooking pots.']),
      fight('Send the drummers off', 'h2+42', ['Old Tusker', 'Feral hog', 'Feral hog'], 'The Drummer'),
      gather('Pick up Bayo’s pots', 'h2+42@1', 3, 'pot'),
      home('Take the pots back to Bayo', ['Amana|Your raiders have tusks. They were after what was in these.', 'Bayo|Ah. I may have left them out to soak.', 'Bayo|We don’t need to tell the others about the drums.']),
    ],
    after: 'Bayo|Quiet nights. I hang the pots up now. High up.' },
  { id: 'paddles', name: 'Eight Paddles', site: 0, giver: 'Maroa', at: 'b-26', leaves: 'Isao',
    ask: ['Maroa|Eight of us rowed out to trade. A caravel ran us down in the dark.', 'Maroa|I swam. The paddles are washing in. I’d know each one by its carving.', 'Amana|I’ll walk the shore.'],
    steps: [
      gather('Gather the paddles from the beach', 'b46', 3, 'bundle', ['Amana|This one’s dry. And the sand beside it is warm.']),
      escort('Isao', 'Bring the rower home', 'b60', 'home', ['Isao|I kept my paddle, Maroa. I hid under the pier and kept my paddle.', 'Maroa|Two of eight. Then the others can be alive as well.'], ['Raider', 'Corsair']),
      home('Speak with Maroa', ['Maroa|We’ll need a hull. My cousin Kaia works a tree in Maruva.', 'Maroa|Tell her eight seats. Tell her I counted.']),
    ],
    after: 'Maroa|Isao sands the paddles every morning. All eight.' },
  { id: 'sails', name: 'The Girl Who Counts Sails', site: 0, giver: 'Siyo', at: 'h3', leaves: 'flag',
    ask: ['Siyo|Forty-one sails since the rains. Nobody believes me about the last two.', 'Amana|What about them?', 'Siyo|They had no lamps. Ships with no lamps are coming to land.'],
    steps: [
      go('Look from the path above Reefwatch', 'h3+48', ['Amana|Boats on the sand. She counted right.']),
      fight('Stop the landing party', 'h3+48', ['Corsair', 'Raider', 'Marksman'], 'Boatswain'),
      touch('Light the warning smoke', 'h3+30', 1, 'flag'),
      home('Tell Siyo she was right', ['Siyo|I wasn’t keeping watch. My mother left on a ship with a patched sail.', 'Siyo|I count them so I won’t miss her.', 'Amana|Then teach the others. Ten pairs of eyes miss less.']),
    ],
    after: 'Siyo|Six of us count now. No patched sail yet. Forty-four.' },
  // ---- Cayama ----
  { id: 'boots', name: 'The Deserter’s Boots', site: 1, giver: 'Sabo', at: 'h1', leaves: 'bundle',
    ask: ['Sabo|A soldier’s boots stand by the path every dawn. Clean. Empty.', 'Sabo|My wife says ghost. I say a ghost wouldn’t polish them.'],
    steps: [
      touch('Look at the boots', 'h1+34', 1, 'bundle', ['Amana|Bare feet go on from here. He takes them off so he won’t be heard.']),
      talk('Martín', 'Find the man they belong to', 'h1+58', ['Martín|I guarded the salt pans. I stopped guarding. That’s all I’ll say.', 'Martín|They put the dogs on my trail this morning.'], { pick: ['Hide here. I’ll meet the dogs', 'Run for the coast. I’ll hold them'] }),
      fight('Meet the dogs on the path', 'h1+86', ['Perrero', 'Alano', 'Alano'], 'Dog master'),
      home('Tell Sabo about the ghost', ['Amana|He’s real, and he eats. Leave something by the boots.', 'Sabo|Bread, then. My wife will say the ghost likes bread.'], ['Amana|He’s gone to the coast. He left you the boots.', 'Sabo|My size, too. That’s a decent ghost.']),
    ],
    after: 'Sabo|A boat took him to Guaní. He said he had something to pay back.' },
  { id: 'falls', name: 'Water Above the Falls', site: 1, giver: 'Isara', at: 'h0', leaves: 'plant',
    ask: ['Isara|The stream tastes of chalk. The shrimp are gone from the pools.', 'Isara|Something sits upstream. My knees don’t go upstream.'],
    steps: [
      touch('Look for what fouls the water', 'h0+44', 3, 'pot', ['Amana|Lime, by the barrel. And that’s Fallsfoot’s own mark on the lids.']),
      fight('Drive off the men with the barrels', 'h0+60', ['Halberdier', 'Raider', 'Raider'], 'Lime boss'),
      home('Ask Isara about the mark', ['Isara|My brother’s mark. He sold them the barrels. He never asked what for.', 'Amana|He should carry them down again, then.', 'Isara|Oh, he will. I’ll walk behind him the whole way. Knees or no knees.']),
    ],
    after: 'Isara|The shrimp are back. My brother says good morning to each one.' },
  { id: 'climb', name: 'Dako’s Last Climb', site: 1, giver: 'Dako', at: 'h3', leaves: 'Ruya',
    ask: ['Dako|I met my wife on the high path. I’d like to go up once more.', 'Amana|To say goodbye?', 'Dako|Walk with me and don’t ask so much.'],
    steps: [
      escort('Dako', 'Walk with Dako to the high path', 'home', 'h3+52', ['Dako|Goodbye? No. She buried her bride-gift here, so I couldn’t trade it away.', 'Dako|Dig there. My granddaughter marries tomorrow.'], ['Boa']),
      touch('Dig where Dako points', 'h3+52', 1, 'glow', ['Amana|A shell necklace. And a note of scratches: “Not for a boat, Dako.”']),
      talk('Ruya', 'Take the necklace to his granddaughter', 'h3@2', ['Ruya|He told me it was lost. He told everyone it was lost.', 'Amana|He knew where it was. He only needed the hill.']),
    ],
    after: 'Dako|She wore it. I danced. My wife would have laughed at both.' },
  // ---- Maruva ----
  { id: 'hull', name: 'A Hull Asleep in the Tree', site: 2, giver: 'Kaia', at: 'h0', needs: 'paddles', leaves: 'stone',
    ask: ['Kaia|Eight seats? Maroa always did count before she asked.', 'Kaia|The ceiba is down and half hollow. The fire-setters ran when raiders came.', 'Amana|Then I’ll see to the raiders, and you see to the fire.'],
    steps: [
      fight('Clear the path to the fallen ceiba', 'h0+40', ['Ironclad', 'Raider', 'Marksman'], 'Timber captain'),
      gather('Gather resin for the seams', 'h0+40@1', 3, 'plant'),
      touch('Knock on the hull', 'h0+30', 1, 'stone', ['Amana|It rings all the way down. No rot.']),
      home('Tell Kaia how it sounded', ['Kaia|Rings, does it? Then it wants to go.', 'Kaia|I’ll float it to Sola. Maroa has heard two of ours are held there.']),
    ],
    after: 'Kaia|I kept the first chip we cut. It still smells of the tree.' },
  { id: 'red', name: 'Red That Does Not Wash', site: 2, giver: 'Omara', at: 'h2', leaves: 'flag',
    ask: ['Omara|The raiders ordered sailcloth. White. “Quickly, woman.”', 'Omara|I need bija seed. A great deal of bija seed.', 'Amana|For white cloth?', ],
    steps: [
      gather('Gather bija pods', 'h2+36', 3, 'plant'),
      home('Bring the pods to Omara', ['Omara|It goes on clear. Salt and sun turn it red. In about three days.', 'Amana|When they’re well out at sea.', 'Omara|Peg this last one out by the path, where their man collects.']),
      touch('Peg out the last sail', 'h2+46', 1, 'flag'),
      fight('Meet the man who collects', 'h2+46', ['Officer', 'Raider', 'Raider'], 'The Collector'),
      home('Tell Omara it’s done', ['Omara|You’ll see them ten leagues off now. So will everyone.', 'Omara|Best work I ever did, and I can’t put my name on it.']),
    ],
    after: 'Omara|Three red sails went by. The whole beach waved.' },
  { id: 'canopy', name: 'The Boy Who Won’t Come Down', site: 2, giver: 'Luma', at: 'h1', leaves: 'Pío',
    ask: ['Luma|My son went up a tree two days ago. He won’t come down for food.', 'Luma|He won’t come down for me. Perhaps for a stranger.'],
    steps: [
      talk('Pío', 'Speak with the boy at the tree', 'h1+40', ['Pío|There’s a parrot nest. The trappers wait for me to get hungry.', 'Pío|I’m quite hungry.'], { pick: ['Eat. I’ll keep watch', 'Stay up. I’ll find them'] }),
      fight('Turn the trappers back', 'h1+40', ['Raider', 'Marksman', 'Raider'], 'Bird trapper'),
      escort('Pío', 'Walk Pío home', 'h1+40', 'h1', ['Luma|Two days! For a bird!', 'Pío|For three birds. One hatched.']),
    ],
    after: 'Luma|Three parrots follow him to the river. I cook for all of them.' },
  // ---- Itabo ----
  { id: 'scarecrow', name: 'The Scarecrow’s Hat', site: 3, giver: 'Ruelo', at: 'h1', leaves: 'Benito',
    ask: ['Ruelo|My scarecrow moved. Not much. A step a day, toward the kitchen.', 'Amana|Wind?', 'Ruelo|The wind doesn’t take off its hat to my wife.'],
    steps: [
      touch('Look over the scarecrow’s post', 'h1+28', 1, 'flag', ['Amana|An empty post, and crumbs.']),
      talk('Benito', 'Speak with the scarecrow', 'h1+38', ['Benito|Ship’s cook. They sailed without me. I stood still and hoped.', 'Benito|No crow has touched that field, if anyone asks.'], { pick: ['Come in and be fed', 'I’ll find you a boat'] }),
      home('Tell Ruelo about his scarecrow', ['Amana|He cooks. And he’s good with crows.', 'Ruelo|He can keep the hat. My wife has already set a bowl out.'], ['Amana|He wants a boat home. He’d work for it until one comes.', 'Ruelo|Then he starts with supper. We’ll see about boats.']),
    ],
    after: 'Ruelo|Fish pie. In my house. I may never build another scarecrow.', afterB: 'Ruelo|Two boats have called. He says the next one, maybe.' },
  { id: 'seed', name: 'Seed for a Hard Year', site: 3, giver: 'Yareli', at: 'h0', leaves: 'plant',
    ask: ['Yareli|They burned the store. I threw the seed baskets in the ditch first.', 'Yareli|If the hogs find them there’s no planting. Will you look?'],
    steps: [
      fight('Get to the ditch before the hogs', 'h0+42', ['Feral hog', 'Feral hog', 'Feral hog'], 'Ditch hog'),
      gather('Lift out the seed baskets', 'h0+42@1', 3, 'pot'),
      { ...home('Take the seed to Yareli', ['Yareli|Three baskets. Enough for us. Terrace Rest lost everything.', 'Yareli|They didn’t help us, the year of the worm. You choose. I’m too angry.']), pick: ['Share it with Terrace Rest', 'Plant it all here'] },
      touch('Set the seed in the ground', 'h0+22', 3, 'plant', ['Amana|Rain by evening. Good.']),
      home('Speak with Yareli', ['Yareli|I sent one basket over. They sent back two hoes and an apology.'], ['Yareli|It’s all in. I’ll have to look at them across the valley, though.']),
    ],
    after: 'Yareli|Green over there, green over here. I’m still a little angry.', afterB: 'Yareli|A good field. I took them some of it. Don’t say anything.' },
  { id: 'pages', name: 'The Mapmaker’s Pages', site: 3, giver: 'Beatriz', at: 'h2', leaves: 'bundle',
    ask: ['Beatriz|I drew this coast for the governor. Then I saw what it was for.', 'Beatriz|I tore the map up. The wind has it. So will his riders, soon.'],
    steps: [
      gather('Find the torn pages', 'h2+44', 3, 'bundle', ['Amana|Every spring and well on Itabo. In very neat ink.']),
      fight('Stop the riders’ scouts', 'h2+58', ['Marksman', 'Raider', 'Officer'], 'Map scout'),
      home('Bring Beatriz the pages', ['Beatriz|A thirsty army reads that page first. I should have drawn it wrong.', 'Beatriz|My brother Gaspar has the second copy, on Itana. He’s proud of it.']),
    ],
    after: 'Beatriz|I draw birds now. Nobody marches on a bird.' },
  // ---- Guaní ----
  { id: 'debt', name: 'Martín’s Debt', site: 4, giver: 'Martín', at: 'h1', needs: 'boots', end: true, leaves: 'Oria',
    ask: ['Martín|You. The dogs. I never thanked you.', 'Martín|I held the keys here, once. Eleven people rake that salt in irons.', 'Amana|And you came back for them. Show me.'],
    steps: [
      fight('Take the overseers off the path', 'h1+46', ['Ironclad', 'Marksman', 'Halberdier'], 'Salt overseer'),
      touch('Open the irons', 'h1+46@1', 3, 'stone', ['Amana|Martín’s key still fits. He turns his face away each time.']),
      escort('Oria', 'Walk Oria out of the pans', 'h1+46', 'h1', ['Oria|That one locked my door every night for a year.', 'Martín|Yes. I did.'], ['Raider', 'Corsair']),
      home('Speak with Martín', ['Martín|She didn’t forgive me. She said I could carry water.', 'Amana|Then carry water.', 'Martín|I will. Take this. I bought it with their pay.']),
    ],
    after: 'Martín|Forty buckets a day. Yesterday she said good morning.' },
  { id: 'scale', name: 'The Fair Scale', site: 4, giver: 'Pilar', at: 'h3', leaves: 'stone',
    ask: ['Pilar|Every trader at Conch Market weighs with stones. One set is light.', 'Pilar|I won’t say whose. I want you to find it without me saying.'],
    steps: [
      touch('Weigh the traders’ stones', 'h3+24', 3, 'stone', ['Amana|These two are honest. This one is hollow.']),
      talk('Osorio', 'Speak with the third trader', 'h3+34', ['Osorio|It was my father’s stone. I found out when I was thirty.', 'Osorio|By then I owed everyone. Where would I start?'], { pick: ['Start here, in front of them', 'Bury it. Use a true one'] }),
      home('Tell Pilar', ['Pilar|He stood on a crate and said it. I’ve known him all my life.', 'Pilar|He’s my husband. Thank you for not asking.'], ['Pilar|Quietly, then. He’ll be paying it back in fish for years.', 'Pilar|He’s my husband. Thank you for not asking.']),
    ],
    after: 'Pilar|He weighs a little heavy now. I pretend not to notice.' },
  { id: 'crab', name: 'A Crab Named Governor', site: 4, giver: 'Nilo', at: 'h2', leaves: 'pot',
    ask: ['Nilo|Have you seen the Governor? He’s this big. He walks sideways.', 'Amana|I’ve met one like that.', 'Nilo|He’s a crab. He lives in my pot. He ran away.'],
    steps: [
      touch('Follow the sideways tracks', 'h2+38', 3, 'glow', ['Amana|The tracks get bigger. That’s not right.']),
      fight('Meet the Governor’s family', 'h2+52', ['Giant crab', 'Land crab', 'Land crab'], 'The Governor’s Mother'),
      gather('Pick up the small one', 'h2+52', 1, 'pot'),
      home('Bring the Governor to Nilo', ['Nilo|He had a mother?', 'Amana|A big one. She was looking for him, too.', 'Nilo|Then I’ll only borrow him. Mornings.']),
    ],
    after: 'Nilo|The Governor goes home at noon. He knows the way. Sideways.' },
  // ---- Itana ----
  { id: 'margin', name: 'What the Margin Says', site: 5, giver: 'Gaspar', at: 'h3', needs: 'pages', leaves: 'bundle',
    ask: ['Gaspar|My sister sent you? She tore up two years of my life.', 'Gaspar|The second copy is safe. I hid it in three cairns. Nobody could find it.', 'Amana|How many people did you tell?'],
    steps: [
      touch('Search the cairns', 'h3+46', 3, 'stone', ['Amana|Empty. Empty. And here’s a man’s boot print.']),
      fight('Take the copy back', 'h3+62', ['Officer', 'Halberdier', 'Marksman'], 'Survey captain'),
      home('Show Gaspar the margin', ['Amana|There’s a note here. “Wells first. Villages after.” Not your writing.', 'Gaspar|No. That’s the governor’s.', 'Gaspar|Take it to Beatriz. She’s gone to Ceniza. Tell her she was right.']),
    ],
    after: 'Gaspar|I still make maps. I leave things out. It’s harder than it looks.' },
  { id: 'cairns', name: 'Three Stones in the Mist', site: 5, giver: 'Ruan', at: 'h0', leaves: 'stone',
    ask: ['Ruan|The cairns mark the safe path. Someone moves them in the night.', 'Ruan|Two carriers walked off the edge of the fog. They were lucky. Set them right?'],
    steps: [
      touch('Set the cairns right', 'h0+42', 3, 'stone', ['Amana|Still warm from someone’s hands.']),
      talk('Hana', 'Speak with the woman in the mist', 'h0+54', ['Hana|I move them when soldiers come. They walk in circles until morning.', 'Hana|I forgot the carriers. I think about it every night.'], { pick: ['Leave them true from now on', 'Agree on a sign with Ruan'] }),
      home('Tell Ruan who it was', ['Ruan|Hana? She buried two sons. I’d have moved the mountain.', 'Ruan|True stones, then. And I’ll walk up and sit with her.'], ['Amana|A white pebble on top means false. Hana’s idea.', 'Ruan|Then the fog is on our side. Nobody ever told me that.']),
    ],
    after: 'Ruan|No one lost since. Hana comes down for soup now.', afterB: 'Ruan|A whole patrol went round twice. We could hear them arguing.' },
  { id: 'loom', name: 'The Quiet Loom', site: 5, giver: 'Sela', at: 'h2', leaves: 'Mina',
    ask: ['Sela|You hear that? Nothing. My loom hasn’t made a sound in nine days.', 'Sela|My daughter works the other end of it. She went for cotton.'],
    steps: [
      gather('Follow the dropped cotton', 'h2+40', 3, 'plant', ['Amana|Dropped on purpose. One tuft every twenty steps. Clever girl.']),
      fight('Reach the men who hold her', 'h2+56', ['Raider', 'Raider', 'Corsair'], 'Slaver’s man'),
      escort('Mina', 'Walk Mina home', 'h2+56', 'h2', ['Mina|I ran out of cotton. I was going to start on my sleeves.', 'Sela|I’d have followed the sleeves.']),
    ],
    after: 'Sela|Listen. Clack, clack. She’s faster than me now.' },
  { id: 'wager', name: 'The Cold Spring Wager', site: 5, giver: 'Taro', at: 'h1', leaves: 'Tiso',
    ask: ['Taro|My brother says nobody can walk the spring round before the pot boils.', 'Taro|I bet him a hammock on you. Don’t look at me like that.'],
    steps: [
      { ...go('Walk the spring round', 'h1+40', ['Amana|That’s round. Someone has tied a rope across the last bend.']), n: 3 },
      touch('Untie the rope', 'h1+30', 1, 'bundle'),
      talk('Tiso', 'Speak with the other brother', 'h1@3', ['Tiso|I bet on you, too. With our mother. I tied the rope to keep it close.', 'Amana|So who bet against me?', 'Tiso|Nobody. Taro never listens to the end of a sentence.']),
      home('Tell Taro who won', ['Taro|Then who owes me a hammock?', 'Amana|I’d ask your mother.']),
    ],
    after: 'Taro|Mother kept the hammock. She says she won it from both of us.' },
  // ---- Ceniza ----
  { id: 'blank', name: 'The Blank Page', site: 6, giver: 'Beatriz', at: 'h3', needs: 'margin', end: true, leaves: 'glow',
    ask: ['Beatriz|So he read the margin. Poor Gaspar.', 'Beatriz|The last copy is with the governor’s surveyor. He camps on this ash.', 'Amana|Then this is where it ends.'],
    steps: [
      fight('Take the surveyor’s guard', 'h3+50', ['Montantero', 'Ballestero', 'Rodelero'], 'The Surveyor’s Shield'),
      gather('Take the last map', 'h3+50', 1, 'bundle'),
      { ...home('Bring it to Beatriz', ['Beatriz|All of it in one place again. It’s the best thing I ever made.', 'Beatriz|It could guide an army. It could guide our own boats. I can’t choose.']), pick: ['Burn it', 'Keep it for the boats'] },
      touch('Finish it at the fire', 'h3', 1, 'glow'),
      home('Speak with Beatriz', ['Beatriz|It burned blue. That was the good ink.', 'Beatriz|I feel lighter. I’d like to draw something nobody needs.'], ['Beatriz|I cut out the wells and left the reefs. Our pilots are copying it now.', 'Beatriz|He paid for that map. I hope he hears who’s using it.']),
    ],
    after: 'Beatriz|I drew you. It’s not very accurate. You wouldn’t stand still.', afterB: 'Beatriz|Nine boats came through the reef last night. Not a scratch.' },
  { id: 'bread', name: 'Bread From Hot Ground', site: 6, giver: 'Tamia', at: 'h2', leaves: 'pot',
    ask: ['Tamia|The ground bakes for me here. I only need yuca.', 'Tamia|Then a loaf goes up the path. Don’t ask who for until you’ve met him.'],
    steps: [
      gather('Dig yuca from the warm soil', 'h2+34', 3, 'plant'),
      touch('Lay the bread on the hot ground', 'h2+24', 1, 'glow', ['Amana|It smells better than anything on this island has a right to.']),
      talk('Aurelio', 'Take the loaf up the path', 'h2+50', ['Aurelio|I burned her house. I had orders and a torch. She sends me bread.', 'Aurelio|I can’t eat it. I can’t not eat it.', 'Amana|She said it’s bread. Not a message.']),
      home('Tell Tamia he ate', ['Tamia|Good. An old man shouldn’t starve because he was a young fool.', 'Amana|Do you forgive him?', 'Tamia|No. I bake.']),
    ],
    after: 'Tamia|He brought firewood today. He put it down and ran.' },
  { id: 'lamp', name: 'The Watch That Never Slept', site: 6, giver: 'Goro', at: 'h1', leaves: 'Lio',
    ask: ['Goro|The soldiers left that post a year ago. The lamp still burns there.', 'Goro|Every night. I’ve buried friends on this coast. I won’t go up.'],
    steps: [
      { kind: 'night', label: 'Wait for night', at: 'h1+44' },
      go('Climb to the lit post', 'h1+44', ['Amana|Fresh oil. And a very small pair of sandals.']),
      talk('Lio', 'Speak with whoever keeps the lamp', 'h1+52', ['Lio|There are rocks out there. When it was dark, boats hit them.', 'Lio|Nobody told me to. Nobody told me to stop.'], { pick: ['I’ll keep your secret', 'Come down. We’ll take turns'] }),
      gather('Fetch oil for the lamp', 'h1+34', 2, 'pot'),
      home('Tell Goro about the lamp', ['Amana|The lamp is kept by someone who cares about boats.', 'Goro|Then I’ll leave oil at the bottom of the path. For the ghost.'], ['Amana|His name is Lio. He’s nine. He’s tired.', 'Goro|Nine! I’ll take tonight. Tell him to sleep.']),
    ],
    after: 'Goro|The ghost left me a drawing of a boat.', afterB: 'Goro|I do the odd nights. The boy checks my work.' },
  // ---- Sola ----
  { id: 'seats', name: 'Eight Seats', site: 7, giver: 'Maroa', at: 'h2', needs: 'hull', end: true, leaves: 'Yuma',
    ask: ['Maroa|Kaia’s hull is in the reeds. Seven seats are full. I counted twice.', 'Maroa|Yuma is held on the old road. She sings, so we know which hut.', 'Amana|Save her the place in front.'],
    steps: [
      fight('Break the guard on the old road', 'h2+54', ['Officer', 'Ironclad', 'Marksman', 'Raider'], 'Road captain'),
      escort('Yuma', 'Bring Yuma to the canoe', 'h2+54', 'h2', ['Yuma|You’re late.', 'Maroa|You’re singing flat.'], ['Corsair', 'Corsair', 'Raider']),
      touch('Put a hand to the hull', 'h2@2', 1, 'bundle', ['Amana|Eight paddles go in. Not one of them is new.']),
      home('See them off', ['Maroa|We’re not going home. Not yet. There are other boats run down in the dark.', 'Maroa|This was my mother’s. She rowed the ninth seat. It’s yours.']),
    ],
    after: 'Maroa|Fourteen people pulled out of the water so far. We need a bigger tree.' },
  { id: 'statue', name: 'A Statue for the Governor', site: 7, giver: 'Ilario', at: 'h1', leaves: 'stone',
    ask: ['Ilario|They ordered a statue of the governor. Twice life size.', 'Ilario|I’m a good mason. I’ve made it badly. That takes great skill.', 'Amana|What do you need?'],
    steps: [
      gather('Gather soft stone for the ankles', 'h1+36', 3, 'stone'),
      touch('Set the wedges', 'h1+26', 3, 'stone'),
      fight('Keep the inspectors away', 'h1+46', ['Officer', 'Halberdier', 'Raider'], 'Inspector of Works'),
      home('Tell Ilario the wedges are in', ['Ilario|Now we wait for rain.', 'Amana|How long will he stand?', 'Ilario|Until someone important makes a speech in front of him.']),
    ],
    after: 'Ilario|He lost his head in the first rain. Nobody could tell.' },
  { id: 'lantern', name: 'The Last Lantern', site: 7, giver: 'Veda', at: 'h3', leaves: 'glow',
    ask: ['Veda|People leave the fort at night and look for a light. This is the last one.', 'Veda|Tonight there are children with them. One lantern isn’t enough.'],
    steps: [
      touch('Light the lanterns on the path', 'h3+40', 3, 'glow', ['Amana|Lights bring everyone. Not only the ones we want.']),
      fight('Hold the lit path', 'h3+40', ['Corsair', 'Raider', 'Marksman', 'Raider'], 'Night patrol'),
      escort('Toma', 'Lead the first of them in', 'h3+58', 'h3', ['Toma|There are nine behind me. They’re coming one light at a time.', 'Veda|Sit. Eat. Then you hold the lantern for the next.']),
      home('Speak with Veda', ['Veda|It won’t be the last lantern, then. I’ll have to change the name.', 'Amana|Leave it. They know it by now.']),
    ],
    after: 'Veda|Thirty-one, and a goat. I didn’t ask about the goat.' },
]

// The five of deep-quests.ts: who gives them, and what is said before and after
type SeaTalk = Pick<Errand, 'giver' | 'at' | 'after'> & Partial<Errand>
const pier = (id: number) => () => [place(id, 0, 9)]
const SEA: Record<string, SeaTalk> = {
  'S-1': { giver: 'Marisol', at: pier(4), pearl: 'q:divers', after: 'Marisol|The boys dive for fun now. They come up when they like.' },
  'S-2': { giver: 'Nuna', at: 'b24', after: 'Nuna|My aunt sleeps well again. She won’t say why.', leaves: 'plant',
    ask: ['Nuna|Iri is my aunt. When the nao went down, something of ours was in its hold.', 'Nuna|A zemí does not belong in an iron box. Will you bring it up?'] },
  'S-3': { giver: 'Marisol', at: pier(4), needs: 'S-1', unique: true, after: 'Marisol|No bell last night. Only the sea. I slept.' },
  'S-4': { giver: 'Tumé', at: 'b-30', pearl: 'q:turtle', after: 'Tumé|She came up the beach last night. Eighty eggs.',
    ask: ['Tumé|One turtle won’t nest with the others. She swims out past the reefs.', 'Tumé|I’m too old to follow her. She doesn’t wait.'] },
  'S-5': { giver: 'Kemo', at: 'b30', after: 'Kemo|Two voices now. You heard it as well? Good. I’m not that old.',
    ask: ['Kemo|A whale lies off this shore. She sang when I was a boy.', 'Kemo|Some nights I still hear her. Go down and tell me I’m not mad.'] },
}
const KINDS: Partial<Record<Beat['kind'], StepKind>> = { reach: 'go', trail: 'go', fight: 'clear', touch: 'touch', collect: 'gather', dive: 'dive', spirit: 'see', see: 'see', night: 'night', talk: 'talk' }
function sea(): Errand[] {
  return deepQuests().map((m) => {
    const t = SEA[m.id], beats = [...m.steps], ask = t.ask ?? beats.shift()!.lines
    return {
      ...t, id: m.id, name: m.name, site: m.site, ask, xp: m.xp, stones: m.stones,
      // the conches and the shark are one step: after a load the shark must be called again
      steps: beats.filter((b) => b.kind !== 'puzzle').map((b): Step => ({
        kind: b.enemy === 'The Old Tooth' ? 'tooth' : KINDS[b.kind]!, label: b.enemy === 'The Old Tooth' ? 'Sound the three conches and break the chain' : b.label,
        at: () => b.points, n: b.points.length, prop: 'glow',
        lines: b.lines.length ? b.lines.map((l) => (m.id === 'S-2' ? l.replace(/^Iri\|/, 'Nuna|') : l)) : undefined,
      })),
    }
  })
}
// Aroa's people send you to the water: each waits for a side job of the harbour board, which pays its own guanín and craft XP
const SEA_ERRANDS: [id: string, at: string, giver: string | undefined, label: string, hint: string][] = [
  ['sea_angling', 'b22', undefined, 'Three yellowtail, at night, on shrimp', 'They bite at night over the reef. Shrimp, and a soft hand.'],
  ['sea_helm', 'b-20', undefined, 'Medal in the Harbour Dash', 'Paddle to the two tall posts off the pier, or ask at the board.'],
  ['sea_dive', 'b-58', undefined, 'Dive to the line’s last plate', 'The line buoy is on your compass. Clear your ears going down.'],
  ['sea_gunnery', 'b56', 'Watchman Otu', 'Sink or take corsair ships', 'The harbour board lends a ship with guns for a corsair hunt.'],
]
const harbour = (): Errand[] =>
  SEA_ERRANDS.map(([id, at, name, label, hint], k) => {
    const job = jobsOf(0)[k], giver = name ?? job.giver
    return {
      id, name: job.name, site: 0, giver, at, xp: 40,
      ask: [`${giver}|${job.text}`, `${giver}|${hint}`],
      steps: [{ kind: 'sea', job: job.id, label, at: () => [boardAt(0)] }, home(`Tell ${giver}`, [`${giver}|${job.thanks}`])],
      after: `${giver}|${job.thanks}`,
    }
  })
let all: Errand[] | undefined
/** Every side quest. The sea floor is laid out on the first call */
export const errands = (): readonly Errand[] => (all ??= [...LAND, ...harbour(), ...sea()])

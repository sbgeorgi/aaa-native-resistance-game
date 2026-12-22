export const trials = [
  {
    id: 'sailing', number: '01', name: 'Sailing & Naval', title: 'Command the wind',
    subtitle: 'Trim the sails, ride the swells, and line up the perfect broadside.',
    image: '/images/sea-trial.jpg', tag: 'WIND & WATER',
    scenarios: [
      { id: 'sail', name: 'Windward Passage', detail: 'Sail between the channel marks. Match sail trim to the apparent wind and tack when the bow stalls.' },
      { id: 'broadside', name: 'Broadside Drill', detail: 'Circle a rival ship and fire from the port or starboard arc. Reloads and positioning matter more than speed.' },
      { id: 'fishing', name: 'Reef Fishing', detail: 'Slow the vessel near the shoals, cast a line, and give the fish slack when it pulls hard.' },
    ],
  },
  {
    id: 'combat', number: '02', name: 'Tactical Combat', title: 'Every strike counts',
    subtitle: 'Read the tell, time a parry, and turn an opening into a counter.',
    image: '/images/combat-trial.jpg', tag: 'TIMING & TACTICS',
    scenarios: [
      { id: 'duel', name: 'The Sparring Court', detail: 'A deliberate duel: bait a strike, parry just before impact, and punish the opening.' },
      { id: 'gauntlet', name: 'The Gauntlet', detail: 'Manage range and stamina against three opponents with different attack timing.' },
    ],
  },
  {
    id: 'traversal', number: '03', name: 'Movement & Magic', title: 'Move with the tides',
    subtitle: 'Dive below the surf, glide from jungle cliffs, and channel the tide.',
    image: '/images/traversal-trial.jpg', tag: 'FLOW & MOTION',
    scenarios: [
      { id: 'swim', name: 'Below the Reef', detail: 'Press dive to go under, watch your breath, and press it again to surface. Strokes change as you move between depths.' },
      { id: 'glide', name: 'The Clifftop Glide', detail: 'Step off the ledge and hold jump as you descend. Pitch and steer into the glide.' },
      { id: 'magic', name: 'Tide Arts', detail: 'Shape tide, light, and wind against targets. Each gift uses spirit and has its own reach.' },
    ],
  },
  {
    id: 'world', number: '04', name: 'The Living World', title: 'Wild, by design',
    subtitle: 'Find volcanic ridges, hidden falls, and wildlife in its natural rhythm.',
    image: '/images/living-world.jpg', tag: 'FLORA & FAUNA',
    scenarios: [
      { id: 'wilds', name: 'Maruva Rainwood', detail: 'Roam a rainwood of regionally inspired ceibas, palms, understory plants, and animal life.' },
      { id: 'falls', name: 'Cayama Falls', detail: 'Follow the cliffside watercourses down through waterfall spray and coastal vegetation.' },
      { id: 'volcano', name: 'Ceniza Caldera', detail: 'Explore the exposed volcanic shelf, lava flows, and drifting ash above the isles.' },
    ],
  },
  {
    id: 'bestiary', number: '05', name: 'Bestiary', title: 'Know what hunts you',
    subtitle: 'Face the dogs, hogs, beasts, and soldiers the invaders brought ashore.',
    image: '/images/combat-trial.jpg', tag: 'BEASTS & SOLDIERS',
    scenarios: [
      { id: 'pack', name: 'The Dog Pack', detail: 'Alanos, the Spanish war mastiffs, were set on the people of Hispaniola from 1495, each pack led by its perrero. While the handler lives his dogs strike faster; they circle and bite low. Guard low, step aside from the lunge, and cut down the handler first.' },
      { id: 'muster', name: 'The Escuadra', detail: 'A Castilian squad of the 1490s: montante two-hander, rodela sword-and-buckler, crossbowman, espingarda gunner, and a drummer whose beat quickens every attack within 20 m. Reloads are compressed for play; a real crossbow span or matchlock load took far longer. Silence the drum, rush the shooters while they reload, and wait out the buckler.' },
      { id: 'sounder', name: 'The Sounder', detail: 'Feral hogs, gone wild from the swine landed in 1493, led by an old tusker. A hog lowers its head and charges in a straight line: sidestep late and a miss leaves it skidding and stunned. Every second charge of the tusker is heavy and cannot be parried; dodge it.' },
      { id: 'tierra', name: 'Tierra Firme Jaguar', detail: 'The jaguar is a mainland animal of Tierra Firme, not of the islands: this trial imagines one met across the water. It circles, feints, then pounces from 5 m with a leap that a jump will not clear. Watch the body, not the feint, and parry or dodge as it lands.' },
      { id: 'shore', name: 'The Shore Crocodile', detail: 'The American crocodile, Crocodylus acutus, is native to the coasts and river mouths of the Greater Antilles. It lies still on the bank until you come within 6 m, strike it, or linger. Its snapping lunge turns poorly: step aside, then strike its flank.' },
    ],
  },
] as const

export type Trial = typeof trials[number]
export type TrialId = Trial['id']
export type Scenario = Trial['scenarios'][number]
export type ScenarioId = Scenario['id']
export const scenarios = trials.flatMap((trial) => [...trial.scenarios] as Scenario[])
export const isScenario = (value: unknown): value is ScenarioId => scenarios.some((s) => s.id === value)
export const getScenario = (id: ScenarioId) => scenarios.find((s) => s.id === id) ?? scenarios[0]
export const getTrial = (id: ScenarioId) => trials.find((t) => t.scenarios.some((s) => s.id === id)) ?? trials[0]
export const qualities = ['Performance', 'Balanced', 'Cinematic'] as const
export type LabQuality = typeof qualities[number]
export const isQuality = (value: unknown): value is LabQuality => qualities.some((s) => s === value)

export const locations = [
  { name: 'Aroa', biome: 'Coastal Forest', key: 'coast', image: '/art/aroa-harbor.jpg', x: 52, y: 54, index: '01', mode: 'sail', description: 'Sheltered beaches and mangrove channels give way to a passage carved by the trade winds.' },
  { name: 'Cayama', biome: 'Cliffs & Falls', key: 'coast', image: '/art/eastern-cliffs.jpg', x: 74, y: 61, index: '02', mode: 'falls', description: 'Freshwater pours over the headland into the reef. Follow the mist to find the old cliff paths.' },
  { name: 'Maruva', biome: 'Tropical Rainforest', key: 'rainforest', image: '/images/living-world.jpg', x: 26, y: 39, index: '03', mode: 'wilds', description: 'Ceiba crowns shelter a layered understory of palms, aroids, ferns, and bright heliconias.' },
  { name: 'Guaní', biome: 'Coral Atoll', key: 'coast', image: '/images/traversal-trial.jpg', x: 34, y: 67, index: '04', mode: 'swim', description: 'Shallows, tide channels, and deeper reef passages make this the natural place to test a dive.' },
  { name: 'Itana', biome: 'Cloud Forest', key: 'cloud', image: '/scenes/itana.jpg', x: 49, y: 24, index: '05', mode: 'glide', description: 'The highland canopy hides epiphytes and tree ferns; above it are long, open glides.' },
  { name: 'Ceniza', biome: 'Volcanic Slopes', key: 'dry', image: '/scenes/ceniza.jpg', x: 78, y: 27, index: '06', mode: 'volcano', description: 'Watch ash drift across a caldera where lava flows meet hardy dry-forest plants.' },
] as const

export const bindings: Record<TrialId, { key: string; label: string; text: string }[]> = {
  sailing: [
    {key: 'W/S', label: 'Canvas / brake', text: 'Ease on more sail with W; S slows or rows astern.'},
    {key: 'A/D', label: 'Steer', text: 'Helm through a tack instead of driving directly into the wind.'},
    {key: 'Z / X', label: 'Trim sheet', text: 'Z sheets in; X eases out. Watch the trim target.'},
    {key: 'Q / R', label: 'Port / starboard', text: 'Fire from either side when the rival enters the arc.'},
    {key: 'F', label: 'Cast / reel', text: 'Hold to reel, release to relieve line tension.'},
  ],
  combat: [
    {key: 'WASD', label: 'Move', text: 'Control spacing to keep the opposition in front of you.'},
    {key: 'LMB', label: 'Strike', text: 'Tap for a light strike; hold then release for a committed heavy.'},
    {key: 'RMB', label: 'Guard / parry', text: 'Raise guard just before impact to parry; a long hold only blocks.'},
    {key: 'Flick / UJKNB', label: 'Attack zone', text: 'Move the mouse toward a side (a quick flick), or press U/J/K/N/B, to pick top, left, right, low or thrust; guard the mirrored side to block.'},
    {key: 'C', label: 'Dodge', text: 'Spend stamina to move out of dangerous arcs.'},
    {key: 'F / Q', label: 'Tide arts', text: 'Use available gifts to create space or break an opening.'},
  ],
  traversal: [
    {key: 'WASD', label: 'Move', text: 'Travel on land or use directional strokes in the water.'},
    {key: 'G', label: 'Dive', text: 'Press to dive, again to surface before your breath runs out.'},
    {key: 'Space', label: 'Jump / glide', text: 'Hold as you descend to catch the wind; steer with movement.'},
    {key: 'F / Q / T', label: 'Tide arts', text: 'Use Tidecall, Sunburst, and Spirit Vision to control space.'},
  ],
  world: [
    {key: 'WASD', label: 'Move', text: 'Walk through the biome or follow its natural watercourses.'},
    {key: 'Drag', label: 'Look around', text: 'Drag the scene, or use the arrow keys.'},
    {key: 'Shift', label: 'Sprint', text: 'Sprint for short bursts; stamina returns when you ease off.'},
    {key: 'E', label: 'Interact', text: 'Use the contextual prompt when a point of interest is near.'},
  ],
  bestiary: [
    {key: 'WASD', label: 'Move', text: 'Keep the pack or squad in front of you and step aside from a committed lunge.'},
    {key: 'LMB', label: 'Strike', text: 'Tap for a light strike; hold then release for a committed heavy.'},
    {key: 'RMB', label: 'Guard / parry', text: 'Parry as the bite or charge lands; a heavy charge cannot be parried.'},
    {key: 'C', label: 'Dodge', text: 'Spend stamina to slip a charge or a pounce.'},
    {key: 'Space', label: 'Jump', text: 'A jump clears a hog or crocodile lunge, but not the jaguar.'},
  ],
}

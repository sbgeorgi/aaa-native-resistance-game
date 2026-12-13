import {
  angle,
  beach,
  cache,
  clamp,
  dist,
  dock,
  elder,
  fleet,
  ground,
  keeper,
  LIMIT,
  local,
  nearest,
  ports,
  random,
  shrine,
  spawn,
  step,
  type Point,
  type Vessel,
} from './archipelago';

export const stories = [
  {
    chief: 'Naira',
    role: 'Keeper of the bluff',
    boss: 'Captain Valdés',
    title: 'A sail at dawn',
    lead: 'Three sails came through the reef before the sun cleared the ridge. I sent the children inland. Take the lower path and meet the landing at the waterline.',
    item: 'guava',
    count: 3,
    side: 'A meal for the watch',
    ask: 'Our lookouts have missed two meals. Will you gather three guavas from the paths above Yara?',
  },
  {
    chief: 'Mara',
    role: 'Canoe builder',
    boss: 'The Salt Baron',
    title: 'A stolen harbor',
    lead: 'The Baron is taking every canoe he can find. The families across the bay depend on us. Drive him from our shore.',
    item: 'fiber',
    count: 4,
    side: 'Crossing the channel',
    ask: 'I need four bundles of cotton to mend our trading nets. Look along the village paths.',
  },
  {
    chief: 'Yanel',
    role: 'Reef singer',
    boss: 'The Red Corsair',
    title: 'The torn pennant',
    lead: 'She left a red pennant tied to our meeting stone. She thinks that makes the whole shore hers. Help us prove her wrong.',
    item: 'shell',
    count: 3,
    side: 'The missing notes',
    ask: 'My sister and I used to play music on the beach. Bring three conch shells and we will teach our songs to the children.',
  },
  {
    chief: 'Caro',
    role: 'Gardener',
    boss: 'Diego de Lira',
    title: 'Earth and ember',
    lead: 'Lira wants the gardens for his storehouse. He has never seen how many people a single plot of yuca can feed.',
    item: 'cassava',
    count: 3,
    side: 'The bread circle',
    ask: 'Three roots of yuca will fill our baskets with enough casabe for the returning families.',
  },
  {
    chief: 'Amana',
    role: 'Harbor pilot',
    boss: 'Commodore Vega',
    title: 'The city of sails',
    lead: 'The market once spoke with a dozen island voices. The Commodore has silenced them. Let us open Kairí to our neighbors again.',
    item: 'pearl',
    count: 3,
    side: 'Memories of light',
    ask: 'There is light inside every spirit pearl. Bring three from the gates and we will mark the channel for travelers.',
  },
  {
    chief: 'Tani',
    role: 'Shell artisan',
    boss: 'The Pale Envoy',
    title: 'The broken pact',
    lead: 'The Envoy arrived with gifts, then broke our pact at the next tide. I can still hear the seabirds scattering.',
    item: 'shell',
    count: 5,
    side: 'A new pattern',
    ask: 'I am making a necklace for the next gathering. Will you find five spiral shells among the dunes?',
  },
  {
    chief: 'Ibaya',
    role: 'Story keeper',
    boss: 'Inés of the Veil',
    title: 'Through the veil',
    lead: 'A mist rolled across the market with her fleet. I remember a sky full of wings and voices calling out for us to run.',
    item: 'herb',
    count: 4,
    side: 'Bitter leaves',
    ask: 'The healers of Guayra have almost nothing left. Four bundles of herbs will help us care for the travelers.',
  },
  {
    chief: 'Nicoa',
    role: 'Stone carver',
    boss: 'The Iron Vicar',
    title: 'A voice of stone',
    lead: 'They tried to silence the stones. Put your hand to the ground. Even here the island is singing.',
    item: 'jade',
    count: 3,
    side: 'Signs in the stone',
    ask: 'Bring three pieces of greenstone from the hills. I will carve the names of every port we have saved.',
  },
  {
    chief: 'Amai',
    role: 'Keeper of the narrows',
    boss: 'Admiral Solís',
    title: 'The last tide',
    lead: 'Solís is here in person. Look across the bay, Araya. Every one of those distant fires is a village standing with you.',
    item: 'pearl',
    count: 5,
    side: 'Stars in the shallows',
    ask: 'Offer five spirit pearls for the lost boats of this passage. We will not forget their crews.',
  },
] as const;
export const items = {
  guava: {
    name: 'Wild guava',
    kind: 'Food',
    desc: 'A fragrant fruit from the forest edge. Restores 24 health.',
    color: '#f29465',
  },
  cassava: {
    name: 'Yuca root',
    kind: 'Provisions',
    desc: 'Cassava grown in raised garden mounds. Trade it at a market for prepared casabe.',
    color: '#efc797',
  },
  bread: {
    name: 'Casabe',
    kind: 'Food',
    desc: 'A crisp round of cassava bread. Restores 55 health.',
    color: '#f4cc79',
  },
  herb: {
    name: 'Healing leaf',
    kind: 'Herb',
    desc: 'A cooling leaf gathered in the forest. Restores 16 health.',
    color: '#a0d584',
  },
  fiber: {
    name: 'Cotton',
    kind: 'Material',
    desc: 'Handpicked fibers for hammocks, woven bags, and village commissions.',
    color: '#fff5da',
  },
  shell: {
    name: 'Queen conch',
    kind: 'Trade good',
    desc: 'A pink-lipped shell found along the tide line. Prized by island artisans.',
    color: '#ffa092',
  },
  jade: {
    name: 'Greenstone',
    kind: 'Trade good',
    desc: 'A rich green stone carried between islands by canoe. Trade at a village market.',
    color: '#65cfaa',
  },
  pearl: {
    name: 'Spirit pearl',
    kind: 'Relic',
    desc: 'A drop of moonlight from a spirit gate. Restores all spirit energy.',
    color: '#7deae8',
  },
  charm: {
    name: 'Sun knot',
    kind: 'Relic',
    desc: 'A woven token of gratitude. Use it to permanently gain 5 maximum health.',
    color: '#ffcd64',
  },
} as const;
export type Item = keyof typeof items;
export const kinds = Object.keys(items) as Item[];
export type Pack = Partial<Record<Item, number>>;
export const capacity = 42;
export const total = (pack: Pack) => kinds.reduce((n, k) => n + (pack[k] || 0), 0);
export const gifts = [
  {
    name: 'Tidecall',
    tag: 'Wave',
    color: '#6eece3',
    description: 'Send a quick arc of water toward a rival. Hold to repeat.',
  },
  {
    name: 'Sun disc',
    tag: 'Radiance',
    color: '#ffc65b',
    description: 'Release a bright ring of sunlight around you. Slower, with a wide reach.',
  },
  {
    name: 'Stormsong',
    tag: 'Lightning',
    color: '#c6afff',
    description: 'Lightning jumps between three rivals. Awaken a spirit gate to attune.',
  },
];
export const fauna = [
  [
    'Parrot',
    'Island parrot',
    'Flocks feed along the wooded ridge and return to the canopy together before dark.',
  ],
  [
    'Frigate',
    'Seabird',
    'Follow the circling seabirds to find shallow reefs and the sheltered side of an island.',
  ],
  [
    'Turtle',
    'Green turtle',
    'Sea turtles graze the warm coastal waters. They come ashore on quiet beaches to nest.',
  ],
  ['Crab', 'Shore crab', 'Quick sideways steps leave tiny trails where the sand is still damp.'],
  [
    'Iguana',
    'Rock iguana',
    'A sun-loving neighbor of the forest and the rocky shore. Its favorite perch is a warm stone.',
  ],
  [
    'Dreamray',
    'The sky ray',
    'In this island legend a ray carries the dreams of sleeping sailors over the hills. Find it above the gates.',
  ],
  [
    'Sunbird',
    'The firewing',
    'A mythical scarlet bird with a plume of sunlight. Its arrival is said to mark an awakened gate.',
  ],
] as const;
export const lore = [
  [
    'Life around the plaza',
    'Across parts of the Greater Antilles, people built round, thatched bohíos around open gathering spaces. Larger rectangular houses are often called caneyes. The layouts of these islands are invented.',
  ],
  [
    'The conuco',
    'Growers tended yuca, maize and sweet potatoes in garden plots, often on mounds called conucos. Flatbread made from cassava could be carried on long journeys.',
  ],
  [
    'Across the passages',
    'Island communities traveled and exchanged goods over long distances in dugout canoes. Cotton, shell ornaments and polished stone link villages across this chart.',
  ],
  [
    'History and legend',
    'Set in an imagined Caribbean circa 1510, this adventure draws on early colonial contact and Indigenous resistance. Its people, spirit gates, magic and encounters are fictional, not a portrayal of a specific community, religion or historical battle.',
  ],
] as const;
export const layouts = ['Balanced', 'Performance', 'Cinematic'] as const;
export type Settings = {
  sound: boolean;
  volume: number;
  look: number;
  invert: boolean;
  first: boolean;
  quality: (typeof layouts)[number];
  fps: boolean;
  hints: boolean;
  motion: boolean;
};
export const defaults: Settings = {
  sound: false,
  volume: 0.58,
  look: 1,
  invert: false,
  first: false,
  quality: 'Balanced',
  fps: false,
  hints: true,
  motion: true,
};
export type Panel =
  | 'pause'
  | 'map'
  | 'journal'
  | 'pack'
  | 'dialog'
  | 'cache'
  | 'market'
  | 'victory'
  | 'rest'
  | 'settings'
  | 'controls'
  | 'credits'
  | 'confirm';
export type Journey = Point & {
  version: 1;
  savedAt: number;
  seconds: number;
  yaw: number;
  pitch: number;
  face: number;
  hp: number;
  spirit: number;
  sun: number;
  knots: number;
  visited: number[];
  free: number[];
  gates: number[];
  accepted: number[];
  done: number[];
  seen: number[];
  met: boolean;
  celebrated: boolean;
  bag: Pack;
  store: Pack;
  gift: number;
  boat: number;
  ships: Vessel[];
  taken: Record<string, number>;
  waypoint: (Point & { label: string }) | null;
  rounds: number[];
  foes: number[];
  losses: number;
};
export function begin(): Journey {
  return {
    ...spawn,
    version: 1,
    savedAt: Date.now(),
    seconds: 0,
    yaw: 0,
    pitch: 0.179,
    face: -0.365,
    hp: 100,
    spirit: 100,
    sun: 7.66,
    knots: 0,
    visited: [0],
    free: [],
    gates: [],
    accepted: [],
    done: [],
    seen: [],
    met: false,
    celebrated: false,
    bag: { guava: 3, bread: 1, fiber: 2, shell: 1 },
    store: { herb: 2 },
    gift: 0,
    boat: -1,
    ships: fleet(),
    taken: {},
    waypoint: null,
    rounds: ports.map(() => 0),
    foes: ports.map(() => 0),
    losses: 0,
  };
}
export function maxHp(s: Journey) {
  return 100 + s.gates.length * 8 + s.knots * 5;
}
export function validate(data: unknown): data is Journey {
  if (!data || typeof data !== 'object') return false;
  const s = data as Journey;
  const numeric = [
    s.savedAt,
    s.seconds,
    s.yaw,
    s.pitch,
    s.face,
    s.hp,
    s.spirit,
    s.sun,
    s.knots,
    s.gift,
    s.boat,
    s.losses,
  ];
  const point = (p: Point) =>
    p && Number.isFinite(p.x) && Math.abs(p.x) <= LIMIT && Number.isFinite(p.z) && Math.abs(p.z) <= LIMIT;
  const index = (n: number) => Number.isInteger(n) && n >= 0 && n < ports.length;
  if (
    s.version !== 1 ||
    !numeric.every((n) => Number.isFinite(n) && Math.abs(n) < 1e13) ||
    !point(s) ||
    Math.abs(s.pitch) > 1.6 ||
    s.hp < 0 ||
    s.hp > 500 ||
    s.sun < 0 ||
    s.sun > 24 ||
    !Number.isInteger(s.gift) ||
    !gifts[s.gift] ||
    typeof s.met !== 'boolean' ||
    typeof s.celebrated !== 'boolean'
  )
    return false;
  if (
    ![s.visited, s.free, s.gates, s.accepted, s.done, s.seen].every(
      (a) => Array.isArray(a) && a.length <= ports.length && a.every(index),
    ) ||
    !s.visited.length
  )
    return false;
  if (
    ![s.foes, s.rounds].every(
      (a) =>
        Array.isArray(a) &&
        a.length === ports.length &&
        a.every((n) => Number.isInteger(n) && n >= 0 && n < 64),
    )
  )
    return false;
  if (
    !Array.isArray(s.ships) ||
    s.ships.length !== fleet().length ||
    !s.ships.every((b) => point(b) && Number.isFinite(b.yaw) && typeof b.big === 'boolean') ||
    s.boat < -1 ||
    !Number.isInteger(s.boat) ||
    s.boat >= s.ships.length
  )
    return false;
  if (
    s.waypoint !== null &&
    (!point(s.waypoint) || typeof s.waypoint.label !== 'string' || s.waypoint.label.length > 70)
  )
    return false;
  if (
    ![s.bag, s.store].every(
      (a) =>
        a &&
        typeof a === 'object' &&
        !Array.isArray(a) &&
        Object.entries(a).every(
          ([k, n]) => kinds.includes(k as Item) && Number.isInteger(n) && n >= 0 && n < 100000,
        ),
    )
  )
    return false;
  return !!s.taken && typeof s.taken === 'object' && Object.values(s.taken).every(Number.isFinite);
}
export const elapsed = (seconds: number) =>
  `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;
export const clock = (hours: number) =>
  `${String(Math.floor(hours)).padStart(2, '0')}:${String(Math.floor(hours * 60) % 60).padStart(2, '0')}`;
export function targetPort(s: Journey) {
  const current = nearest(s);
  if (!s.free.includes(current) && dist(s, ports[current].harbor) < 165) return current;
  let best = -1,
    range = Infinity;
  for (let i = 0; i < ports.length; i++)
    if (!s.free.includes(i)) {
      const d = dist(s, ports[i].harbor);
      if (d < range) {
        range = d;
        best = i;
      }
    }
  return best;
}
export function goal(s: Journey) {
  const i = targetPort(s);
  if (!s.met) return { ...elder, title: 'A sail at dawn', task: 'Speak with Naira on the bluff' };
  if (i < 0) {
    const g = ports.find((p) => !s.gates.includes(ports.indexOf(p)));
    return {
      ...(g ? shrine(g) : ports[0].harbor),
      title: 'Isles of resistance',
      task: g ? 'Awaken the remaining spirit gates' : 'Explore the free archipelago',
    };
  }
  const a = ports[i];
  const t = stories[i];
  const next = beach(a);
  if (dist(s, next) > 160 && s.boat < 0) {
    const from = ports[nearest(s)];
    if (dist(s, from.harbor) < 120 && dist(s, dock(from)) > 7)
      return { ...dock(from), title: t.title, task: `Board a vessel for ${a.name}` };
  }
  return {
    ...next,
    title: t.title,
    task:
      dist(s, next) > 62
        ? `Reach the shore of ${a.name}`
        : s.rounds[i] === 0
          ? `Repel the landing at ${a.name}`
          : `Confront ${t.boss}`,
  };
}
export type Pickup = Point & { id: string; item: Item; port: number };
export const supplies: Pickup[] = ports.flatMap((a, i) => {
  const roll = random(i + 421);
  const points: Pickup[] = [];
  const put = (u: number, v: number, item: Item) => {
    const p = local(a, u, v);
    if (ground(p.x, p.z) > -0.4) points.push({ ...p, id: `${i}:${points.length}`, item, port: i });
  };
  put(2, -50, 'guava');
  put(-3, -37, 'herb');
  put(2.6, -26, 'guava');
  put(-5, -10, 'guava');
  put(4, -12, 'cassava');
  put(3.7, -17, 'fiber');
  put(8, 10, 'herb');
  for (let n = 0; n < 8; n++) put((n % 2 ? 1 : -1) * (4 + n * 3.7), a.depth - roll() * 5, 'shell');
  for (let n = 0; n < 14; n++) {
    const p = step(a.grove, n * 2.331, 7 + roll() * 21);
    points.push({
      ...p,
      item: n % 3 === 0 ? 'jade' : n % 2 ? 'herb' : 'fiber',
      id: `${i}:${points.length}`,
      port: i,
    });
  }
  for (let n = 0; n < 16; n++)
    put((roll() - 0.5) * 72, roll() * 41 - 32, (['guava', 'fiber', 'herb', 'cassava'] as const)[n % 4]);
  return points;
});
export function trade(s: Journey, k: Item, store: boolean, quantity = 1) {
  const from = store ? s.bag : s.store,
    to = store ? s.store : s.bag;
  const amount = Math.min(quantity, from[k] || 0, store ? Infinity : capacity - total(s.bag));
  if (amount <= 0) return false;
  from[k] = (from[k] || 0) - amount;
  to[k] = (to[k] || 0) + amount;
  return true;
}
export function receive(s: Journey, k: Item, n = 1) {
  const room = clamp(capacity - total(s.bag), 0, n);
  if (room > 0) s.bag[k] = (s.bag[k] || 0) + room;
  if (n > room) s.store[k] = (s.store[k] || 0) + n - room;
  return n > room;
}
export function consume(s: Journey, k: Item) {
  if (!s.bag[k]) return false;
  if (k === 'charm') {
    s.knots++;
    s.hp += 5;
  } else if (k === 'pearl') {
    if (s.spirit >= 100) return false;
    s.spirit = 100;
  } else if (k === 'guava' || k === 'bread' || k === 'herb') {
    if (s.hp >= maxHp(s)) return false;
    s.hp = Math.min(maxHp(s), s.hp + (k === 'guava' ? 24 : k === 'herb' ? 16 : 55));
  } else return false;
  s.bag[k]!--;
  return true;
}
export const deals: { cost: Item; qty: number; reward: Item; amount: number }[] = [
  { cost: 'cassava', qty: 1, reward: 'bread', amount: 2 },
  { cost: 'shell', qty: 2, reward: 'herb', amount: 3 },
  { cost: 'fiber', qty: 3, reward: 'cassava', amount: 2 },
  { cost: 'jade', qty: 2, reward: 'pearl', amount: 1 },
  { cost: 'pearl', qty: 2, reward: 'shell', amount: 5 },
];
export const waypoints = (i: number) => {
  const a = ports[i];
  return [
    { ...keeper(a), label: `${stories[i].chief} · ${a.name}` },
    { ...shrine(a), label: `${a.name} spirit gate` },
    { ...dock(a), label: `${a.name} pier` },
    { ...cache(a), label: `${a.name} storehouse` },
  ];
};
export function relocate(s: Journey, i: number) {
  const p = local(ports[i], 1, -7);
  Object.assign(s, p, {
    yaw: angle(p, ports[i].shore),
    face: ports[i].yaw,
    boat: -1,
    pitch: 0.18,
    waypoint: null,
  });
}

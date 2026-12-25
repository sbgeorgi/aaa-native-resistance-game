// 0.25 roaming packs: the monsters of the open islands. Deterministic, terrain-validated spots on every main island and islet, the
// ranks, affixes and named uniques that fill them, and the director (Simulation.packs) that keeps the near ones awake, lets them
// notice you and hands them to Combat. No three. Idle packs live outside combat.mobs, so nothing about a story fight changes.
import { creatureGate, SPECIES } from './bestiary'
import { enemies } from './catalog'
import type { Mob } from './combat'
import { landFloor } from './journey'
import { clear, inlandSpot, landBand, levelAt, shoreSpot } from './patrols'
import type { Simulation } from './simulation'
import { sound } from './sound'
import { unbuilt, wildSites } from './wilds'
import { angle, clamp, delta, dist, ground, islands, place, rand, step, tau, village, type Point, type Site } from './world'

export type Rank = 'champion' | 'leader' | 'unique'
export type AffixId = 'swift' | 'ironhide' | 'firebrand' | 'leech' | 'thorns' | 'stormcaller' | 'warlord' | 'volatile' | 'draining'
/** What each one does is in combat.ts; text is the counter the player reads. min: the lowest foe level that carries it */
export const AFFIXES: Record<AffixId, { name: string; text: string; min: number }> = {
  swift: { name: 'Swift', text: 'Moves and strikes faster. Parry rather than chase.', min: 1 },
  ironhide: { name: 'Ironhide', text: 'Light strikes do half damage. Use heavies, skills and ripostes.', min: 1 },
  volatile: { name: 'Volatile', text: 'Bursts a moment after it dies. Step away from the body.', min: 1 },
  warlord: { name: 'Warlord', text: 'Its followers hit faster and take less damage while it lives. Kill it first.', min: 3 },
  firebrand: { name: 'Firebrand', text: 'Throws fire at your feet. Leave the ring before it fills.', min: 4 },
  thorns: { name: 'Thorned', text: 'Strikes from the front cut you back. Hit its side or back.', min: 6 },
  leech: { name: 'Bloodfed', text: 'Heals when it hurts you. Guard or dodge.', min: 8 },
  draining: { name: 'Draining', text: 'Its hits take stamina and spirit.', min: 10 },
  stormcaller: { name: 'Stormcaller', text: 'Calls lightning around itself. Back out of the ring.', min: 12 },
}
export const affixCount = (level: number) => (level < 8 ? 1 : level < 26 ? 2 : 3)

/** Signature moves (combat.ts signature()): each one shows a ring or a pause before it hurts */
export type Move = 'slam' | 'barrage' | 'charge' | 'call' | 'vanish'
export type Unique = {
  id: string; name: string; site: number; base: string; hp: number; moves: Move[]; affix?: AffixId
  adds?: string; tint: number; scale: number; lair: boolean; lore: string
}
const u = (site: number, lair: boolean, id: string, name: string, base: string, hp: number, tint: number, scale: number, moves: Move[], lore: string, more: Partial<Unique> = {}): Unique =>
  ({ id, name, site, base, hp, moves, tint, scale, lair, lore, ...more })
/** Two an island: one keeps a lair, one turns up now and then in place of a common pack. hp is a base like the catalog's boss table */
export const UNIQUES: readonly Unique[] = [
  u(0, true, 'splittusk', 'Splittusk', 'Old Tusker', 260, 0xc98b62, 1.45, ['charge', 'slam'], 'The boar that broke the first palisade at Aroa.'),
  u(0, false, 'unpaid_diego', 'Diego the Unpaid', 'Raider', 230, 0xd9b84a, 1.14, ['call', 'vanish'], 'Three years without wages, and a crew that believes him.', { adds: 'Raider' }),
  u(1, true, 'widow_of_the_falls', 'The Widow of the Falls', 'Espingardero', 280, 0x8f9fd8, 1.12, ['barrage', 'vanish'], 'She counts her shots out loud.'),
  u(1, false, 'gray_sabela', 'Gray Sabela', 'Alano', 250, 0xaab4c4, 1.4, ['charge', 'call'], 'The war hound no handler ever leashed twice.', { adds: 'Alano', affix: 'swift' }),
  u(2, true, 'mangrove_mother', 'Mangrove Mother', 'American crocodile', 340, 0x6f9b58, 1.35, ['slam', 'charge'], 'Older than the village. She remembers every boat.'),
  u(2, false, 'kennelmaster_ruy', 'Kennelmaster Ruy', 'Perrero', 290, 0xb7764c, 1.14, ['call', 'barrage'], 'He sells the dogs by the ear.', { adds: 'Alano' }),
  u(3, true, 'reaper_of_itabo', 'The Reaper of Itabo', 'Montantero', 340, 0xe0c060, 1.16, ['slam', 'charge'], 'He mows men the way others mow the terraces.'),
  u(3, false, 'red_drum', 'The Red Drum', 'Atambor', 300, 0xe05a4a, 1.14, ['call', 'slam'], 'When it beats twice, somebody is already behind you.', { adds: 'Rodelero', affix: 'warlord' }),
  u(4, true, 'saltjaw', 'Saltjaw', 'American crocodile', 360, 0xbfd8d8, 1.45, ['charge', 'slam'], 'White from the salt pans, and never seen to blink.', { affix: 'ironhide' }),
  u(4, false, 'ines_two_tides', 'Inés Two-Tides', 'Corsair', 320, 0x59c4c0, 1.12, ['vanish', 'barrage'], 'She robs you on the flood and again on the ebb.', { affix: 'swift' }),
  u(5, true, 'cloudtusk', 'Cloudtusk', 'Old Tusker', 380, 0xe8eef6, 1.55, ['charge', 'slam'], 'Hunters in Itana leave it the first of every harvest.', { affix: 'thorns' }),
  u(5, false, 'quiet_bolt', 'The Quiet Bolt', 'Ballestero', 330, 0x7d8f79, 1.12, ['vanish', 'barrage'], 'Nobody has heard the string.', { affix: 'draining' }),
  u(6, true, 'fray_carbon', 'Fray Carbón', 'Alchemist', 400, 0x6b5a58, 1.16, ['barrage', 'slam'], 'He preaches to the crater, and it answers.', { affix: 'firebrand' }),
  u(6, false, 'ashmaw', 'Ashmaw', 'Alano', 340, 0x5a4642, 1.5, ['charge', 'call'], 'It sleeps on warm rock and wakes hungry.', { adds: 'Alano', affix: 'volatile' }),
  u(7, true, 'iron_mariscal', 'The Iron Mariscal', 'Ironclad', 430, 0x9aa6b8, 1.2, ['slam', 'call'], 'Sola’s gate has never opened without his word.', { adds: 'Rodelero', affix: 'warlord' }),
  u(7, false, 'last_halberd', 'The Last Halberd', 'Halberdier', 380, 0xc05a6a, 1.16, ['charge', 'barrage'], 'Eleven men held the bridge. This is the eleventh.', { affix: 'leech' }),
]

// Who walks where: taken from the front, so a pack of two is the first two names
const SQUAD = {
  boars: ['Feral hog', 'Feral hog', 'Feral hog'],
  hounds: ['Alano', 'Alano', 'Alano', 'Alano'],
  kennel: ['Perrero', 'Alano', 'Alano', 'Alano'],
  raiders: ['Raider', 'Raider', 'Marksman', 'Raider'],
  corsairs: ['Corsair', 'Corsair', 'Marksman', 'Corsair'],
  pickets: ['Rodelero', 'Ballestero', 'Rodelero', 'Espingardero'],
  drill: ['Rodelero', 'Atambor', 'Rodelero', 'Ballestero'],
  guard: ['Halberdier', 'Raider', 'Marksman', 'Raider'],
  foundry: ['Alchemist', 'Rodelero', 'Raider', 'Espingardero'],
  iron: ['Ironclad', 'Halberdier', 'Marksman'],
  crocs: ['American crocodile', 'American crocodile', 'American crocodile'],
  boas: ['Boa', 'Boa'],
  reef: ['Giant crab', 'Land crab', 'Land crab', 'Land crab'],
  // The two swarms: fodder, five to eight at a time
  crabs: Array<string>(8).fill('Land crab'),
  bats: Array<string>(8).fill('Cave bat'),
} as const
type Squad = keyof typeof SQUAD
const FROM: Partial<Record<Squad, number>> = { boas: 3, reef: 5 } // the lowest level that meets them; under it the row's first squad stands in
// Per island: the shore, the low ground, the heights
const LAND: readonly [Squad[], Squad[], Squad[]][] = [
  [['raiders', 'corsairs', 'reef'], ['boars', 'raiders', 'hounds', 'boas'], ['boars', 'raiders']], // Aroa beaches
  [['corsairs', 'raiders', 'reef'], ['boars', 'kennel', 'raiders', 'boas'], ['pickets', 'hounds']], // Cayama cliffs
  [['crocs', 'corsairs', 'reef'], ['boars', 'kennel', 'hounds', 'boas', 'boas'], ['boars', 'pickets']], // Maruva rainforest
  [['crocs', 'raiders', 'reef'], ['drill', 'pickets', 'boars', 'boas'], ['drill', 'kennel']], // Itabo valley
  [['crocs', 'corsairs', 'reef'], ['corsairs', 'raiders', 'pickets', 'reef'], ['corsairs', 'pickets']], // Guaní atoll
  [['corsairs', 'pickets', 'reef'], ['boars', 'drill', 'kennel', 'boas'], ['guard', 'pickets', 'boars']], // Itana highlands
  [['corsairs', 'foundry', 'reef'], ['foundry', 'kennel', 'guard'], ['foundry', 'hounds']], // Ceniza volcano
  [['corsairs', 'guard', 'reef'], ['guard', 'drill', 'iron'], ['iron', 'guard']], // Sola fortress
]

type Tier = 0 | 1 | 2 | 3
/** high: 0 the shore, 1 the low ground, 2 the heights */
export type PackSpot = Point & { id: string; site: number; n: number; level: number; squad: Squad; high: 0 | 1 | 2; unique?: Unique }
const COUNT = 90, // packs a main island aims for, the lair included; an islet holds 10 to 16 by its size
  GAPS = [42, 34, 26], // metres between two packs: wide first so they cover the whole island, then the gaps are filled
  WILD_GAP = 26, // and between a pack and a wild site, so one fight does not wake the next
  SKERRY = 26 // the ids from here on are bare rocks: no packs
/** The main island whose people, beasts and levels an islet shares: the nearest one */
export const hostOf = (site: number) =>
  site < 8 ? site : islands.slice(0, 8).reduce((near, a) => (dist(a, islands[site]) < dist(near, islands[site]) ? a : near)).id
const even = (p: Point, a: Site, h: number, off: number, rise: number) => [0, 1, 2, 3].every((k) => Math.abs(ground(step(p, (k * tau) / 4, off), a) - h) <= rise)
const spots = new Map<string, readonly PackSpot[]>(), sites: (readonly Omit<PackSpot, 'level'>[])[] = []
// Where the packs of one island stand, the lair last. Slow (it samples the ground), so once an island whatever the tier
function lay(site: number) {
  if (sites[site]) return sites[site]
  const a = islands[site], main = site < 8, rng = rand(7300 + site * 97), out: Omit<PackSpot, 'level'>[] = [], wild = wildSites(site),
    keep = main ? [inlandSpot(site), shoreSpot(site)].filter((q): q is Point => !!q) : [],
    count = main ? COUNT : site < SKERRY ? clamp(Math.round((a.rx * a.rz) / 1200), 10, 16) : 0
  for (const gap of GAPS)
    for (let t = 0; t < 3000 && out.length < count; t++) {
      const p = place(site, (rng() - 0.5) * a.rx * 1.9, (rng() * 2 - 0.05) * a.rz), pick = rng()
      if (wild.some((q) => dist(p, q) < (q.kind === 'hamlet' ? 28 : WILD_GAP)) || keep.some((q) => dist(p, q) < 30) || out.some((q) => dist(p, q) < gap)) continue
      const h = ground(p, a)
      if (h < 0.9 || h > a.peak * 0.84 || !even(p, a, h, 4, 3)) continue
      if (main ? !unbuilt(a, p, 3) : !clear(site, p, 4)) continue
      const high = h < 3 ? 0 : h < a.peak * 0.42 ? 1 : 2, rows = LAND[hostOf(site)][high]
      out.push({ ...p, id: `pack_${site}_${out.length}`, site, n: out.length, high, squad: rows[Math.floor(pick * rows.length)] })
    }
  if (main) {
    // The lair is the spot farthest from the landing: the island's strongest ground
    const landing = place(site, 0, 40), lair = out.reduce((far, q) => (dist(q, landing) > dist(far, landing) ? q : far))
    out.splice(out.indexOf(lair), 1)
    out.push({ ...lair, id: `lair_${site}`, unique: UNIQUES.find((q) => q.site === site && q.lair) })
  }
  return (sites[site] = out)
}
/** Deterministic and memoized: the packs of one island at a Tide tier and depth, a main island's lair last */
export function packSpots(site: number, tier: Tier = 0, depth = 0, floor = 0): readonly PackSpot[] {
  const key = `${site}:${tier}:${depth}:${floor}`, held = spots.get(key)
  if (held) return held
  const [lo, hi] = landBand(tier, hostOf(site), depth, floor)
  const out = lay(site).map((p) => ({ ...p, level: p.unique ? hi + 1 : site < 8 ? levelAt(tier, site, depth, p, floor) : lo + (p.n % (hi - lo + 1)) }))
  spots.set(key, out)
  return out
}

/** A foe's level against yours, as the genre colours it: grey pays a tenth, red is trouble */
export function threat(level: number, mine: number): 'grey' | 'green' | 'even' | 'orange' | 'red' {
  const d = level - mine
  return d < -6 ? 'grey' : d < -3 ? 'green' : d < 3 ? 'even' : d < 5 ? 'orange' : 'red'
}

// gen: how often the spot was cleared. drawn: the gen whose rare-spawn roll was made, so one spawn rolls once
export type Pack = {
  spot: PackSpot; rank?: Rank; unique?: Unique; foes: Mob[]; state: 'asleep' | 'idle' | 'alert' | 'fight'
  alert: number; until: number; gen: number; drawn: number; told: boolean
  size: number // foes at the spawn: with fewer than that it does not just sleep, it is spent
  home: Point // the ground it keeps to: its spot, a stop on its round, or you while it hunts you
  round?: Point[] // the two or three stops it walks between
  leg: number // sim time of the next leg
  pace: 'rest' | 'walk' | 'hunt'
  group?: number // called in by summon(): no spot of its own
  goal?: Point // where a called group walks to and what it guards
  off?: number // sim time a dismissed group is gone at the latest
}
const ALERT = 0.55 // seconds they square up before the fight, so a pack never hits first from nowhere
const RESPAWN = 240, LAIR_RESPAWN = 600 // seconds a cleared spot stays empty
const HIDDEN = 34, REFILL = 60 // nothing appears or goes nearer than this; a cleared spot fills again only this far off
const LEFT = 90 // a called group with no goal, this far off and not fighting, is gone: it would hold its room for good
const GROUND = 60 // a pack minds you only this near its own ground, well inside the 75 m leash, or it would start and leash over and over
const SAFE = 22 // metres round the village where no pack starts on you
const HEAR = 18 // a pack this near a pack fight joins it
const RESTLESS = 14, QUIET = 45 // after so many seconds with no foe within so many metres, one comes to you
export const RARE_CHANCE = 0.03 // (0.12 with a quarter of the packs) that a third of the common spots hold the island's roaming unique, rolled once a spawn

/** The pack director (Simulation.packs). State lives in memory for the run; only the slain record is saved. */
export class Packs {
  /** Awake foes that are not fighting: the renderer and the labels read this */
  idle: Mob[] = []
  /** The packs of the island you are on */
  list: Pack[] = []
  rng: () => number = Math.random
  private groups: Pack[] = [] // called in by summon()
  private serial = 0
  private stray = 0 // the group the restless rule called last
  private quiet = 0 // seconds without a foe near you
  private key = ''
  private site = 0
  private readonly runs = new Map<string, Pack[]>()
  private clock = 0
  private open = false
  constructor(private readonly sim: Simulation) {}
  /** Phones and Performance quality: the renderer sets it */
  light = false
  /** Awake foes at once, and how far a pack wakes */
  get budget() {
    return this.light ? { foes: 12, wake: 75 } : { foes: 24, wake: 95 }
  }
  private get all() {
    return this.groups.length ? [...this.list, ...this.groups] : this.list
  }
  get nearby() {
    return this.all.filter((p) => p.state !== 'asleep')
  }
  // The village, and a little less of a hamlet, is safe ground. A called group (a cursed chest's, an event's) heeds only the village
  private safe(q: Point, r = SAFE, hamlets = true) {
    const site = this.site
    return (site < 8 && dist(q, village(site)) < r) || (hamlets && wildSites(site).some((w) => w.kind === 'hamlet' && dist(q, w) < Math.max(18, r - 4)))
  }
  // here: the open world is awake. free: on foot on a main island and able to fight
  update(here: boolean, free: boolean, dt: number) {
    const s = this.sim, j = s.j, c = s.combat
    if (!here) return this.leave(true)
    const floor = landFloor(j), key = `${s.location}:${j.tide.tier}:${j.tide.depth}:${floor}`
    // An islet against the shore is its own location, and the story lifts the land's levels: neither may blink away the foes round you
    if (key !== this.key && !(this.key && ((c.pack && c.mobs.length) || this.list.some((p) => p.state !== 'asleep' && this.near(p) < 45)))) {
      this.leave()
      this.key = key
      this.site = s.location
      if (!this.runs.has(key))
        this.runs.set(key, packSpots(this.site, j.tide.tier, j.tide.depth, floor).map((spot) => ({ spot, foes: [], state: 'asleep', alert: 0, until: 0, gen: 0, drawn: -1, told: false, size: 0, home: spot, leg: 0, pace: 'rest' })))
      this.list = this.runs.get(key)!
    }
    const site = this.site
    if (s.location >= 8) free = !s.sailing && !s.swimming // the caller counts main islands only
    for (const p of this.all) if (p.state === 'fight' && !(c.pack && c.mobs.length)) this.settle(p)
    this.clock -= dt
    if (this.clock <= 0) {
      this.clock = 0.25
      // by distance, not on a change of site: stepping onto an islet must not count an event's guards as beaten
      for (const p of this.groups) if (!p.goal && p.state !== 'fight' && this.near(p) > LEFT) this.sleep(p)
      this.wake()
    }
    // Run back into the village and they turn round at its edge
    if (c.pack && c.mobs.length && site < 8 && dist(j, village(site)) < SAFE - 4) {
      const hut = village(site)
      c.mobs = []
      c.lock = false
      for (const p of this.all) if (p.state === 'fight') p.home = p.group ? step(hut, angle(hut, p.foes[0]), SAFE + 12) : p.spot
      this.released()
      s.brief('Safe ground · they turn back', 2)
    }
    // More may join a pack fight, never a story, site or patrol fight
    const brawl = c.pack && c.mobs.length > 0
    const able = free && !s.paused && s.dying <= 0 && (brawl || (!c.mobs.length && !s.wilds.busy)), open = able && !this.safe(j)
    this.open = able && !this.safe(j, SAFE, false)
    for (const p of this.all) {
      if (p.state !== 'idle' && p.state !== 'alert') continue
      if (p.off !== undefined) {
        this.exit(p, dt)
        continue
      }
      const near = this.near(p), sight = this.sight(p), minds = p.group ? this.open : open && !s.events.busy && dist(p.home, j) < GROUND,
        heed = !brawl ? sight : s.crouch ? sight * 0.7 : HEAR
      if (minds && p.state === 'idle' && near < heed) {
        p.state = 'alert'
        p.alert = ALERT
        sound.play('select')
      }
      if (p.state === 'alert') {
        if (!minds || near > heed + 8) p.state = 'idle'
        else if ((p.alert -= dt) <= 0 && this.engage(p)) continue
      }
      if (p.state === 'idle') this.roam(p, p.group ? this.open : open)
      for (const m of p.foes) this.stroll(p, m, dt)
    }
    this.gather()
    this.restless(dt, open && !brawl && !s.events.busy && !s.fishingMode)
    if (able && !open) this.quiet = RESTLESS - 6 // step off safe ground and the land answers soon
  }
  private near(p: Pack) {
    return Math.min(...p.foes.map((m) => dist(m, this.sim.j)))
  }
  /** Your blow, shot or gift reaches this far: the nearest idle pack in it joins the fight first. Unseen or crouched, you catch them reeling */
  rouse(reach: number, cone = Math.PI) {
    const s = this.sim, j = s.j
    if (!this.open || s.combat.live.length) return
    const hit = this.idle
      .filter((m) => dist(m, j) < Math.min(reach, 40) && Math.abs(delta(s.facing, angle(j, m))) <= cone && !s.combat.barred(j, m, false))
      .sort((a, b) => dist(a, j) - dist(b, j))[0]
    const p = hit && this.all.find((q) => q.foes.includes(hit))
    if (!p || p.off !== undefined || (!p.group && (this.safe(j) || dist(p.home, j) > GROUND))) return
    const unseen = p.state === 'idle' || s.crouch
    if (!this.engage(p)) return
    if (unseen) for (const m of p.foes) m.stun = 0.9
    this.gather()
  }
  /** A pack in the fight stands on its own ground: the fight goes on though the first pack's is far behind. A runner has none: he counts while he is near you */
  holds(leash: number) {
    const { j } = this.sim
    return this.all.some((p) => p.state === 'fight' && p.foes.some((m) => m.hp > 0 && (dist(p.home, j) <= leash || ((m as { run?: number }).run !== undefined && dist(m, j) <= 30))))
  }
  private gather() {
    this.idle = this.all.flatMap((p) => (p.state === 'idle' || p.state === 'alert' ? p.foes : []))
  }
  /** Combat dropped its fight at the leash: the pack is back on its feet in the same tick, or it would blink for a frame */
  released() {
    for (const p of this.all) if (p.state === 'fight') this.settle(p)
    this.gather()
  }
  /** How far a pack notices you: less when it is beneath you, half when you crouch. A lurker lets you come close, a called group looks for you */
  sight(p: Pack) {
    const s = this.sim
    if (p.group && !p.goal) return 20
    return (this.lurks(p) ? 6.5 : clamp(12 + 0.8 * (p.spot.level - s.j.level), 6, 17)) * (s.crouch ? 0.5 : 1)
  }
  private lurks(p: Pack) {
    return !!SPECIES[p.foes[0]?.name]?.lurks
  }
  private leave(all = false) {
    if (all) {
      this.groups = []
      this.idle = []
      this.quiet = 0
    }
    if (!this.key) return
    const c = this.sim.combat
    if (c.pack && c.mobs.length) {
      c.mobs = []
      c.lock = false
    }
    for (const p of this.list) {
      if (p.state === 'fight') this.settle(p)
      if (p.state !== 'asleep') this.sleep(p)
    }
    this.list = []
    this.key = ''
    this.gather()
  }
  // A pack that lost anyone is gone for its time, so a leader cannot be had again by walking off
  private sleep(p: Pack) {
    if (p.group) {
      this.groups = this.groups.filter((q) => q !== p)
      return
    }
    if (p.foes.length < p.size) {
      p.gen++
      p.until = this.sim.time + (p.spot.unique ? LAIR_RESPAWN : RESPAWN + (p.spot.n % 5) * 12)
      p.unique = undefined
      p.told = false
    }
    p.state = 'asleep'
    p.size = 0
    p.foes = []
    p.home = p.spot
    p.pace = 'rest'
  }
  // Nearest packs first, up to the live budget; the far ones sleep and cost nothing
  private wake() {
    const s = this.sim, j = s.j, { foes, wake } = this.budget
    let live = s.combat.live.length,
      full = false // a nearer pack found no room: the farther ones give theirs up, and it wakes on the next pass
    for (const p of this.groups) {
      if (p.state === 'asleep' && creatureGate.check(p.foes.map((m) => m.name)) === 'ready') p.state = 'idle'
      if (p.state !== 'fight') live += p.foes.length
    }
    // by its foes, not its spot: a pack that came after you must not vanish in plain view
    const far = new Map(this.list.map((p) => [p, p.state === 'asleep' ? dist(p.spot, j) : this.near(p)]))
    for (const p of [...this.list].sort((a, b) => far.get(a)! - far.get(b)!)) {
      if (p.state === 'fight') continue
      const d = far.get(p)!
      if (p.state !== 'asleep') {
        if (d > HIDDEN && (d > wake + 12 || full || live + p.foes.length > foes)) this.sleep(p)
        else live += p.foes.length
        continue
      }
      if (full || d > wake || d < (p.until ? REFILL : HIDDEN) || p.until > s.time) continue
      const squad = this.muster(p)
      if (live + squad.length > foes) { full = true; continue }
      const gate = creatureGate.check(p.unique?.adds ? [...squad, p.unique.adds] : squad)
      if (gate === 'failed') p.until = Infinity
      if (gate !== 'ready') continue
      this.spawn(p, squad)
      live += p.foes.length
    }
  }
  // Who fills the spot this time. Of every 18 six are swarms, eight ordinary, two champions and two led; it turns with each respawn, so
  // every island always has some of each
  private muster(p: Pack): string[] {
    const { spot } = p, turn = (spot.n * 7 + p.gen * 5) % 18
    if (p.drawn !== p.gen) {
      p.drawn = p.gen
      const loose = spot.n % 3 === 0 && !this.list.some((q) => q.unique && !q.spot.unique) && this.rng() < RARE_CHANCE
      p.unique = spot.unique ?? (loose ? UNIQUES.find((q) => q.site === spot.site && !q.lair) : undefined)
      p.rank = p.unique ? 'unique' : spot.level < 2 || turn > 3 ? undefined : turn < 2 ? 'leader' : 'champion'
    }
    if (p.unique) return [p.unique.base]
    const swarm = SQUAD[spot.high === 0 || (spot.high === 1 && spot.n % 2) ? 'crabs' : 'bats']
    if (turn > 11) return swarm.slice(0, this.light || spot.level < 3 ? 5 : 5 + ((spot.n + p.gen) % 4))
    const row = SQUAD[spot.level < (FROM[spot.squad] ?? 0) ? LAND[hostOf(spot.site)][spot.high][0] : spot.squad], size = spot.level < 8 ? 3 : 4,
      n = p.rank === 'champion' ? Math.min(3, size) : p.rank === 'leader' ? Math.max(3, size) : size + (size > 2 ? 1 : 0) - ((spot.n + p.gen) % 2)
    // an ordinary pack may outnumber its row: the last of the row is its rank and file, so no second giant or ironclad
    return p.rank === 'leader' ? [...row, ...swarm].slice(0, n) : Array.from({ length: n }, (_, k) => row[Math.min(k, row.length - 1)])
  }
  private draw(n: number, level: number, leads: boolean, rng: () => number) {
    const left = (Object.keys(AFFIXES) as AffixId[]).filter((id) => AFFIXES[id].min <= level && (id !== 'warlord' || leads))
    return Array.from({ length: Math.min(n, left.length) }, () => left.splice(Math.floor(rng() * left.length), 1)[0])
  }
  // Gives the foes of one pack their level and rank: champions share an affix, a leader stands first
  private raise(foes: Mob[], level: number, rng: () => number, rank?: Rank, unique?: Unique) {
    const c = this.sim.combat, shared = rank === 'champion' ? this.draw(1, level, false, rng) : []
    foes.forEach((m, k) => {
      if (unique) c.promote(m, level, 'unique', unique.affix ? [unique.affix] : [], unique)
      else if (rank === 'champion') c.promote(m, level, 'champion', shared)
      else if (rank && !k) c.promote(m, level, rank, this.draw(affixCount(level), level, true, rng))
      else c.promote(m, level)
    })
  }
  private spawn(p: Pack, squad: string[]) {
    const { spot, unique } = p, c = this.sim.combat, rng = rand(spot.n * 131 + p.gen * 17 + spot.site)
    p.foes = squad.map((name, k) => {
      const at = squad.length > 1 ? step(spot, (k / squad.length) * tau, 2.2 + rng() * 1.6) : spot,
        m = c.foe(name, k, ground(at) > 0.2 ? at : spot, spot.level, unique?.hp)
      c.seat(m, spot)
      m.yaw = rng() * tau
      return m
    })
    this.raise(p.foes, spot.level, rng, p.rank, unique)
    p.state = 'idle'
    p.size = p.foes.length
    p.until = 0
    p.home = spot
    p.pace = 'rest'
    p.leg = this.sim.time + 6 + rng() * 12
    if (unique && !p.told) this.sim.brief(`${unique.name} hunts near here`, 3)
    p.told = true
  }
  private engage(p: Pack) {
    const { x, z } = this.sim.j, hunt = p.pace === 'hunt' && !p.goal
    if (!this.sim.combat.engage(p.foes, hunt ? { x, z } : p.home, p.unique?.name ?? p.foes[0].title ?? p.foes[0].name)) return false
    if (hunt) p.home = { x, z } // the leash is measured from where it caught you
    p.pace = 'rest'
    p.state = 'fight'
    return true
  }
  // The fight is over for this pack: beaten, or left behind (the survivors walk home and heal)
  private settle(p: Pack) {
    p.foes = p.foes.filter((m) => m.hp > 0)
    if (!p.foes.length) return this.sleep(p)
    p.state = 'idle'
    p.leg = this.sim.time + 12
    for (const m of p.foes) {
      m.hp = m.max
      m.wind = m.stun = m.staggered = m.poise = m.root = m.calls = 0
      m.guard = m.seen = null
      m.dash = m.loot = m.goal = m.way = undefined
    }
  }

  // Groups an event, a chest or the sea calls in. They walk or swim in from `at`, count toward the awake budget and are never saved
  /** Returns a group id (0 when nothing could be placed) */
  summon(at: Point, names: string[], o: { level?: number; rank?: Rank; title?: string; goal?: Point; r?: number } = {}): number {
    const s = this.sim, j = s.j, c = s.combat, clearOf = o.r ?? 12
    names = names.filter((n) => n in enemies)
    if (!names.length || !s.living) return 0
    // The called ones and the packs too near to be sent away hold their room; at least three always come
    const held = c.live.length + this.idle.filter((m) => dist(m, j) <= HIDDEN || this.groups.some((p) => p.foes.includes(m))).length
    names = names.slice(0, Math.max(3, this.budget.foes - held))
    // The nearest ground to the point that is dry (or shallow, for those who come out of the sea) and not on top of you
    let from: Point | undefined, shallow: Point | undefined
    for (let r = 0; r <= 60 && !from; r += 3)
      for (let k = 0; k < (r ? 16 : 1) && !from; k++) {
        const q = step(at, (k / 16) * tau, r), h = dist(q, j) < clearOf ? -9 : ground(q)
        if (h > 0.2) from = q
        else if (h > -0.6) shallow ??= q
      }
    if (shallow && (!from || dist(at, shallow) + 6 < dist(at, from))) from = shallow
    if (!from) return 0
    const start = from, level = Math.max(1, Math.round(o.level ?? s.life.al(at))), gate = creatureGate.check(names), id = ++this.serial
    if (gate === 'failed') names = names.map((n) => (SPECIES[n]?.model ? 'Raider' : n))
    const foes = names.map((name, k) => {
      const q = names.length > 1 ? step(start, (k / names.length) * tau, 1.2 + names.length * 0.2) : start
      const m = c.foe(name, k, ground(q) > -0.6 && dist(q, j) >= clearOf ? q : { x: start.x + k * 0.1, z: start.z }, level)
      c.seat(m, start)
      return m
    })
    this.raise(foes, level, this.rng, o.rank)
    if (o.title) foes[0].title = o.title
    this.groups.push({
      spot: { x: start.x, z: start.z, id: `group_${id}`, site: this.site, n: id, level, squad: 'raiders', high: 1 }, rank: o.rank, foes, state: gate === 'loading' ? 'asleep' : 'idle',
      alert: 0, until: 0, gen: 0, drawn: 0, told: true, size: foes.length, home: o.goal ? { x: o.goal.x, z: o.goal.z } : { x: j.x, z: j.z }, leg: 0, pace: 'hunt', group: id, goal: o.goal,
    })
    this.wake() // the far packs make room now
    this.gather()
    return id
  }
  private called(group: number) {
    return this.groups.find((p) => p.group === group && p.off === undefined)
  }
  /** How many of a group still live */
  alive(group: number): number {
    return this.called(group)?.foes.filter((m) => m.hp > 0).length ?? 0
  }
  /** The nearest living member, for a marker */
  whereabouts(group: number): Point | null {
    const { j } = this.sim
    return this.called(group)?.foes.filter((m) => m.hp > 0).sort((a, b) => dist(a, j) - dist(b, j))[0] ?? null
  }
  /** The group leaves (an event ended without them) */
  dismiss(group: number) {
    const p = this.called(group), c = this.sim.combat
    if (!p) return
    if (p.state === 'fight') {
      c.mobs = c.mobs.filter((m) => !p.foes.includes(m))
      if (!c.mobs.length) c.lock = false
      this.settle(p)
    }
    if (p.state === 'asleep') this.sleep(p)
    if (!p.foes.length) return
    p.state = 'idle'
    p.pace = 'hunt'
    p.off = this.sim.time + 10
    this.gather()
  }
  // A dismissed group walks off and is gone once it is out of the way, or in a puff when it cannot get there
  private exit(p: Pack, dt: number) {
    const s = this.sim, near = this.near(p)
    if (near > HIDDEN || s.time > p.off!) {
      if (near <= HIDDEN) for (const m of p.foes) s.pulse('burst', 1.2, m, 0xb9b2a6)
      return this.sleep(p)
    }
    p.home = step(s.j, angle(s.j, p.foes[0]), 60)
    for (const m of p.foes) this.stroll(p, m, dt)
  }
  /** A named unique fell (combat calls it, and saves right after) */
  record(q: Unique) {
    const s = this.sim, slain = s.j.slain, first = !slain[q.id]
    slain[q.id] = Math.min(9999, (slain[q.id] ?? 0) + 1)
    s.brief(first ? `${q.name} slain · written in your Journal` : `${q.name} slain again`, 4, true)
  }

  // Open land never stays quiet: with nothing near you for a while the nearest pack comes over, or a few step out of cover. With foes in
  // sight that you pass by it takes twice as long, and only they come. Crouch and they leave you be
  private restless(dt: number, open: boolean) {
    const { j, crouch } = this.sim, about = this.idle.some((m) => dist(m, j) < QUIET && !SPECIES[m.name]?.lurks)
    if (!open || (about && crouch)) this.quiet = 0
    else if ((this.quiet += about ? dt / 2 : dt) >= RESTLESS) {
      this.quiet = 0
      this.stir(about)
    }
  }
  private stir(about: boolean) {
    const s = this.sim, j = s.j, last = this.called(this.stray)
    if (last && this.near(last) > QUIET) this.sleep(last) // it never got here
    const p = this.list
      .filter((q) => q.state === 'idle' && !q.spot.unique && !this.lurks(q) && this.near(q) < 70 && Math.abs(delta(s.facing, angle(j, q.foes[0]))) < 2 && this.dry(q.foes[0], j))
      .sort((a, b) => this.near(a) - this.near(b))[0]
    if (p) {
      p.pace = 'hunt'
      return
    }
    if (about) return
    // From cover, else from the side: never out of thin air in front of you
    let best: Point | undefined, low = Infinity
    for (let k = 0; k < 48; k++) {
      const yaw = s.facing + ((k % 16) / 16) * tau, q = step(j, yaw, 28 + 4 * Math.floor(k / 16)), h = ground(q)
      if (h < 0.5 || Math.abs(h - ground(j)) > 9 || this.safe(q, SAFE + 8) || !this.dry(q, j)) continue
      const off = Math.abs(delta(s.facing, yaw)), score = off + (s.combat.barred(j, q, false) ? 0 : off < 0.9 ? 4 : 1)
      if (score < low) {
        low = score
        best = q
      }
    }
    if (!best) return
    const level = Math.max(1, s.life.al(j)), h = ground(best), row = LAND[hostOf(this.site)][h < 3 ? 0 : h < islands[this.site].peak * 0.42 ? 1 : 2][0]
    const names = this.rng() < 0.6 ? SQUAD[h < 3 ? 'crabs' : 'bats'].slice(0, level < 3 ? 3 : 5) : SQUAD[row].slice(0, level < 8 ? 2 : 3)
    this.stray = this.summon(best, [...names], { level })
  }
  // A foe can walk the straight line between the two
  private dry(a: Point, b: Point) {
    const d = dist(a, b), yaw = angle(a, b)
    for (let r = 4; r < d; r += 4) if (ground(step(a, yaw, r)) < -0.4) return false
    return true
  }
  // Its round: up to two more stops on open ground 16 to 28 m from the spot, the same ones every time
  private stops(p: Pack) {
    if (p.round) return p.round
    const { spot } = p, a = islands[spot.site], rng = rand(spot.n * 57 + spot.site * 11 + 3), out: Point[] = [spot]
    for (let k = 0; k < 14 && out.length < 3; k++) {
      const q = step(spot, rng() * tau, 16 + rng() * 12), h = ground(q, a)
      if (h < 0.9 || !even(q, a, h, 3, 2.5) || out.some((o) => dist(o, q) < 14) || this.safe(q, SAFE + 18) || !this.dry(spot, q)) continue
      out.push(q)
    }
    return (p.round = out)
  }
  // Where the pack as a whole is headed: after you, back to its ground, or on to the next stop of its round (toward you when you are about)
  private roam(p: Pack, open: boolean) {
    const s = this.sim, j = s.j
    if (p.group) {
      if (p.goal) p.home = p.goal
      else if (open) p.home = { x: j.x, z: j.z }
      return
    }
    if (p.pace === 'hunt') {
      if (open && dist(p.spot, j) < 100) p.home = { x: j.x, z: j.z }
      else {
        p.home = p.spot
        p.pace = 'rest'
      }
      return
    }
    if (p.spot.unique || s.time < p.leg || this.lurks(p)) return
    const next = this.stops(p).filter((q) => q !== p.home)
    p.leg = s.time + 16 + this.rng() * 12
    if (!next.length) return
    p.home = open && dist(p.spot, j) < 80 ? next.reduce((a, b) => (dist(b, j) < dist(a, j) ? b : a)) : next[Math.floor(this.rng() * next.length)]
    p.pace = 'walk'
  }
  // Idle life: a few slow steps round the home ground, the walk to it, or a turn toward you once they have noticed
  private stroll(p: Pack, m: Mob, dt: number) {
    const s = this.sim
    m.speed = m.hurt = m.action = 0
    // a shot parried after the fight can still stun it
    m.stun = Math.max(0, m.stun - dt)
    m.staggered = Math.max(0, m.staggered - dt)
    if (p.state === 'alert') {
      m.yaw += delta(m.yaw, angle(m, s.j)) * clamp(dt * 9)
      return
    }
    const home = dist(m, p.home), moving = p.pace !== 'rest'
    if (moving && home > 5) m.goal = p.home
    const go = m.goal
    if (!go) {
      if (home > 7) m.goal = p.home
      else if (!this.lurks(p) && this.rng() < dt * 0.22) {
        const to = step(p.home, this.rng() * tau, 1.5 + this.rng() * 4)
        if (ground(to) > 0.3 && Math.abs(ground(to) - ground(m)) < 2.5) m.goal = to
      }
      return
    }
    const v = p.pace === 'hunt' ? 5.2 /* a little over your walk */ : p.pace === 'walk' ? 1.6 : home > 9 ? 3.4 : 0.95, left = dist(m, go)
    if (s.time >= (m.wayAt ?? 0)) {
      m.wayAt = s.time + 0.25 + 0.02 * (m.index % 5)
      m.way = s.combat.round(m, go)
    }
    const next = m.way ?? go, to = step(m, angle(m, next), Math.min(left, dist(m, next), v * dt))
    m.yaw += delta(m.yaw, angle(m, next)) * clamp(dt * 5)
    // A pack on the move keeps shoulder to shoulder; one at rest just stops
    let crowded = false
    for (const o of p.foes) {
      const gap = dist(o, to)
      if (o === m || gap >= 1.1 || gap >= dist(o, m)) continue
      if (!moving || gap < 0.01) crowded = true
      else {
        to.x += ((to.x - o.x) / gap) * (1.1 - gap) * 0.5
        to.z += ((to.z - o.z) / gap) * (1.1 - gap) * 0.5
      }
    }
    if (left < 0.4 || (moving && home <= 3) || crowded || !s.combat.walk(m, to)) {
      m.goal = undefined
      if (p.pace === 'walk' && home <= 5) p.pace = 'rest'
    } else {
      Object.assign(m, to)
      m.speed = v
    }
  }
}

export type Plate = { name: string; level?: number; threat?: ReturnType<typeof threat>; rank?: Rank; tags?: string }
/** The nameplate of a foe in the world: its level coloured against yours, its rank and affixes */
export function plate(s: Simulation, m: Mob): Plate {
  const level = m.level ?? (!s.field && !m.boat ? s.combat.al : undefined)
  return {
    name: m.title ?? m.name,
    level,
    rank: m.rank,
    threat: level === undefined ? undefined : threat(level, s.j.level),
    tags: m.traits?.map((id) => AFFIXES[id].name).join(' · ') || undefined,
  }
}
/** Height of a foe's nameplate over its feet */
export function plateY(m: Mob) {
  const sp = SPECIES[m.name]
  return m.boat ? 7 : m.boss ? 2.62 : sp?.creature ? (sp.tellY ?? 0.7) * (m.size ?? 1) + 0.55 : 2.02 * (m.size ?? 1)
}
/** One plate for each idle pack near you, over its first foe */
export const idlePlates = (s: Simulation) =>
  s.packs.nearby.flatMap((p) => {
    const m = p.foes[0]
    if (p.state === 'fight' || !m || dist(m, s.j) > 32 || (p.state === 'idle' && SPECIES[m.name]?.lurks)) return []
    const q = plate(s, m)
    return [{ m, plate: { ...q, name: (p.state === 'alert' ? '! ' : '') + q.name + (p.foes.length > 1 ? ` +${p.foes.length - 1}` : '') } }]
  })

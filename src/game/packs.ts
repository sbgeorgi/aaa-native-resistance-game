// 0.25 roaming packs (free roam): the monsters of the open islands. Deterministic, terrain-validated spots on every main island, the
// ranks, affixes and named uniques that fill them, and the director (Simulation.packs) that keeps the near ones awake, lets them
// notice you and hands them to Combat. No three. Idle packs live outside combat.mobs, so nothing about a story fight changes.
import { creatureGate, SPECIES } from './bestiary'
import type { Mob } from './combat'
import { landFloor } from './journey'
import { inlandSpot, landBand, levelAt, shoreSpot } from './patrols'
import type { Simulation } from './simulation'
import { sound } from './sound'
import { unbuilt, wildSites } from './wilds'
import { angle, clamp, delta, dist, ground, islands, place, rand, step, tau, type Point } from './world'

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
} as const
type Squad = keyof typeof SQUAD
// Per island: the shore, the low ground, the heights
const LAND: readonly [Squad[], Squad[], Squad[]][] = [
  [['raiders', 'corsairs'], ['boars', 'raiders', 'hounds'], ['boars', 'raiders']], // Aroa beaches
  [['corsairs', 'raiders'], ['boars', 'kennel', 'raiders'], ['pickets', 'hounds']], // Cayama cliffs
  [['crocs', 'corsairs'], ['boars', 'kennel', 'hounds'], ['boars', 'pickets']], // Maruva rainforest
  [['crocs', 'raiders'], ['drill', 'pickets', 'boars'], ['drill', 'kennel']], // Itabo valley
  [['crocs', 'corsairs'], ['corsairs', 'raiders', 'pickets'], ['corsairs', 'pickets']], // Guaní atoll
  [['corsairs', 'pickets'], ['boars', 'drill', 'kennel'], ['guard', 'pickets', 'boars']], // Itana highlands
  [['corsairs', 'foundry'], ['foundry', 'kennel', 'guard'], ['foundry', 'hounds']], // Ceniza volcano
  [['corsairs', 'guard'], ['guard', 'drill', 'iron'], ['iron', 'guard']], // Sola fortress
]

type Tier = 0 | 1 | 2 | 3
export type PackSpot = Point & { id: string; site: number; n: number; level: number; squad: Squad; unique?: Unique }
const COUNT = 90, // packs an island aims for, the lair included
  GAP = 30 // metres between two packs, and between a pack and a wild site, so one fight does not wake the next
const spots = new Map<string, readonly PackSpot[]>(), sites: (readonly Omit<PackSpot, 'level'>[])[] = []
// Where the packs of one island stand, the lair last. Slow (it samples the ground), so once an island whatever the tier
function lay(site: number) {
  if (sites[site]) return sites[site]
  const a = islands[site], rng = rand(7300 + site * 97), out: Omit<PackSpot, 'level'>[] = [], wild = wildSites(site),
    keep = [inlandSpot(site), shoreSpot(site)].filter((q): q is Point => !!q)
  for (let t = 0; t < 9000 && out.length < COUNT; t++) {
    const p = place(site, (rng() - 0.5) * a.rx * 1.9, (rng() * 2 - 0.05) * a.rz), pick = rng()
    if (wild.some((q) => dist(p, q) < (q.kind === 'hamlet' ? 36 : GAP)) || [...keep, ...out].some((q) => dist(p, q) < GAP)) continue
    const h = ground(p, a)
    if (h < 0.9 || h > a.peak * 0.84) continue
    if ([0, 1, 2, 3].some((k) => Math.abs(ground(step(p, (k * tau) / 4, 4), a) - h) > 3)) continue
    if (!unbuilt(a, p, 3)) continue
    const rows = LAND[site][h < 3 ? 0 : h < a.peak * 0.42 ? 1 : 2]
    out.push({ ...p, id: `pack_${site}_${out.length}`, site, n: out.length, squad: rows[Math.floor(pick * rows.length)] })
  }
  // The lair is the spot farthest from the landing: the island's strongest ground
  const landing = place(site, 0, 40), lair = out.reduce((far, q) => (dist(q, landing) > dist(far, landing) ? q : far))
  out.splice(out.indexOf(lair), 1)
  out.push({ ...lair, id: `lair_${site}`, unique: UNIQUES.find((q) => q.site === site && q.lair) })
  return (sites[site] = out)
}
/** Deterministic and memoized: the packs of one island at a Tide tier and depth, the lair last */
export function packSpots(site: number, tier: Tier = 0, depth = 0, floor = 0): readonly PackSpot[] {
  const key = `${site}:${tier}:${depth}:${floor}`, held = spots.get(key)
  if (held) return held
  const out = lay(site).map((p) => ({ ...p, level: p.unique ? landBand(tier, site, depth, floor)[1] + 1 : levelAt(tier, site, depth, p, floor) }))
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
}
const ALERT = 0.55 // seconds they square up before the fight, so a pack never hits first from nowhere
const RESPAWN = 100, LAIR_RESPAWN = 600 // seconds; a pack also waits until you are HIDDEN metres away
const HIDDEN = 34 // nothing appears or goes nearer than this
const GROUND = 60 // a pack minds you only this near its own ground, well inside the 75 m leash, or it would start and leash over and over
export const RARE_CHANCE = 0.12 // that a third of the common spots hold the island's roaming unique, rolled once a spawn

/** The free-roam pack director (Simulation.packs). State lives in memory for the run; only the slain record is saved. */
export class Packs {
  /** Awake foes that are not fighting: the renderer and the labels read this */
  idle: Mob[] = []
  /** The packs of the island you are on */
  list: Pack[] = []
  rng: () => number = Math.random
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
    return this.light ? { foes: 8, wake: 60 } : { foes: 14, wake: 95 }
  }
  get nearby() {
    return this.list.filter((p) => p.state !== 'asleep')
  }
  // here: on free-roam land or the water round it. free: on foot and able to fight
  update(here: boolean, free: boolean, dt: number) {
    const s = this.sim, j = s.j, c = s.combat
    // An islet against the shore is its own location, but the packs beside it stay the main island's
    const site = s.location < 8 ? s.location : this.list.some((p) => dist(p.spot, j) < 60) ? this.site : -1
    if (!here || site < 0) return this.leave()
    this.site = site
    const floor = landFloor(j), key = `${site}:${j.tide.tier}:${j.tide.depth}:${floor}`
    if (key !== this.key) {
      this.leave()
      this.key = key
      if (!this.runs.has(key))
        this.runs.set(key, packSpots(site, j.tide.tier, j.tide.depth, floor).map((spot) => ({ spot, foes: [], state: 'asleep', alert: 0, until: 0, gen: 0, drawn: -1, told: false, size: 0 })))
      this.list = this.runs.get(key)!
    }
    for (const p of this.list) if (p.state === 'fight' && !(c.pack && c.mobs.length)) this.settle(p)
    this.clock -= dt
    if (this.clock <= 0) {
      this.clock = 0.25
      this.wake()
    }
    // More may join a pack fight, never a story, site or patrol fight; a hamlet is safe ground
    const brawl = c.pack && c.mobs.length > 0
    const open = this.open = free && !s.paused && s.dying <= 0 && (brawl || (!c.mobs.length && !s.wilds.busy)) && !wildSites(site).some((w) => w.kind === 'hamlet' && dist(j, w) < 18)
    for (const p of this.list) {
      if (p.state !== 'idle' && p.state !== 'alert') continue
      const near = this.near(p), sight = this.sight(p) * (brawl ? 0.7 : 1), minds = open && dist(p.spot, j) < GROUND
      if (minds && p.state === 'idle' && near < sight) {
        p.state = 'alert'
        p.alert = ALERT
        sound.play('select')
      }
      if (p.state === 'alert') {
        if (!minds || near > sight + 8) p.state = 'idle'
        else if ((p.alert -= dt) <= 0 && this.engage(p)) continue
      }
      for (const m of p.foes) this.stroll(p, m, dt)
    }
    this.gather()
  }
  private near(p: Pack) {
    return Math.min(...p.foes.map((m) => dist(m, this.sim.j)))
  }
  /** Your blow, shot or gift reaches this far: the nearest idle pack in it joins the fight first. Unseen or crouched, you catch them reeling */
  rouse(reach: number, cone = Math.PI) {
    const s = this.sim, j = s.j
    if (!this.open || s.combat.live.length) return
    const hit = this.idle
      .filter((m) => dist(m, j) < Math.min(reach, 40) && Math.abs(delta(s.facing, angle(j, m))) <= cone && !s.blocked(j, m, false))
      .sort((a, b) => dist(a, j) - dist(b, j))[0]
    const p = hit && this.list.find((q) => q.foes.includes(hit))
    if (!p || dist(p.spot, j) > GROUND) return
    const unseen = p.state === 'idle' || s.crouch
    if (!this.engage(p)) return
    if (unseen) for (const m of p.foes) m.stun = 0.9
    this.gather()
  }
  /** A pack in the fight stands on its own ground: the fight goes on though the first pack's is far behind */
  holds(leash: number) {
    return this.list.some((p) => p.state === 'fight' && dist(p.spot, this.sim.j) <= leash && p.foes.some((m) => m.hp > 0))
  }
  private gather() {
    this.idle = this.list.flatMap((p) => (p.state === 'idle' || p.state === 'alert' ? p.foes : []))
  }
  /** Combat dropped its fight at the leash: the pack is back on its feet in the same tick, or it would blink for a frame */
  released() {
    for (const p of this.list) if (p.state === 'fight') this.settle(p)
    this.gather()
  }
  /** How far a pack notices you: less when it is beneath you, half when you crouch */
  sight(p: Pack) {
    const s = this.sim
    return clamp(12 + 0.8 * (p.spot.level - s.j.level), 6, 17) * (s.crouch ? 0.5 : 1)
  }
  private leave() {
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
    this.idle = []
    this.key = ''
  }
  // A pack that lost anyone is gone for its time, so a leader cannot be had again by walking off
  private sleep(p: Pack) {
    if (p.foes.length < p.size) {
      p.gen++
      p.until = this.sim.time + (p.spot.unique ? LAIR_RESPAWN : RESPAWN + (p.spot.n % 5) * 12)
      p.unique = undefined
      p.told = false
    }
    p.state = 'asleep'
    p.size = 0
    p.foes = []
  }
  // Nearest packs first, up to the live budget; the far ones sleep and cost nothing
  private wake() {
    const s = this.sim, j = s.j, { foes, wake } = this.budget
    let live = s.combat.live.length,
      full = false // a nearer pack found no room: the farther ones give theirs up, and it wakes on the next pass
    for (const p of [...this.list].sort((a, b) => dist(a.spot, j) - dist(b.spot, j))) {
      if (p.state === 'fight') continue
      const d = dist(p.spot, j)
      if (p.state !== 'asleep') {
        // by its foes too: a pack that chased you here must not vanish in plain view
        if (Math.min(d, this.near(p)) > HIDDEN && (d > wake + 12 || full || live + p.foes.length > foes)) this.sleep(p)
        else live += p.foes.length
        continue
      }
      if (full || d > wake || d < HIDDEN || p.until > s.time) continue
      const squad = this.muster(p)
      if (live + squad.length > foes) { full = true; continue }
      const gate = creatureGate.check(p.unique?.adds ? [...squad, p.unique.adds] : squad)
      if (gate === 'failed') p.until = Infinity
      if (gate !== 'ready') continue
      this.spawn(p, squad)
      live += p.foes.length
    }
  }
  // Who fills the spot this time. Ranks rotate over the spots and their respawns, so every island always has some of each
  private muster(p: Pack): string[] {
    const { spot } = p, turn = (spot.n * 7 + p.gen * 3) % 10
    if (p.drawn !== p.gen) {
      p.drawn = p.gen
      const loose = spot.n % 3 === 0 && !this.list.some((q) => q.unique && !q.spot.unique) && this.rng() < RARE_CHANCE
      p.unique = spot.unique ?? (loose ? UNIQUES.find((q) => q.site === spot.site && !q.lair) : undefined)
      p.rank = p.unique ? 'unique' : spot.level < 2 ? undefined : turn < 2 ? 'leader' : turn < 4 ? 'champion' : undefined
    }
    if (p.unique) return [p.unique.base]
    const row = SQUAD[spot.squad], size = spot.level < 3 ? 2 : spot.level < 8 ? 3 : 4,
      n = p.rank === 'champion' ? Math.min(3, size) : p.rank === 'leader' ? Math.max(3, size) : size - ((spot.n + p.gen) % 2)
    return row.slice(0, n)
  }
  private spawn(p: Pack, squad: string[]) {
    const { spot, unique } = p, c = this.sim.combat, rng = rand(spot.n * 131 + p.gen * 17 + spot.site)
    const draw = (n: number) => {
      const left = (Object.keys(AFFIXES) as AffixId[]).filter((id) => AFFIXES[id].min <= spot.level && (id !== 'warlord' || p.rank === 'leader'))
      return Array.from({ length: Math.min(n, left.length) }, () => left.splice(Math.floor(rng() * left.length), 1)[0])
    }
    const shared = p.rank === 'champion' ? draw(1) : []
    p.foes = squad.map((name, k) => {
      const at = squad.length > 1 ? step(spot, (k / squad.length) * tau, 2.2 + rng() * 1.6) : spot,
        m = c.foe(name, k, ground(at) > 0.2 ? at : spot, spot.level, unique?.hp)
      m.yaw = rng() * tau
      if (unique) c.promote(m, spot.level, 'unique', unique.affix ? [unique.affix] : [], unique)
      else if (p.rank === 'champion') c.promote(m, spot.level, 'champion', shared)
      else if (p.rank === 'leader' && !k) c.promote(m, spot.level, 'leader', draw(affixCount(spot.level)))
      else c.promote(m, spot.level)
      return m
    })
    p.state = 'idle'
    p.size = p.foes.length
    if (unique && !p.told) this.sim.brief(`${unique.name} hunts near here`, 3)
    p.told = true
  }
  private engage(p: Pack) {
    if (!this.sim.combat.engage(p.foes, p.spot, p.unique?.name ?? p.foes[0].title ?? p.foes[0].name)) return false
    p.state = 'fight'
    return true
  }
  // The fight is over for this pack: beaten, or left behind (the survivors walk home and heal)
  private settle(p: Pack) {
    p.foes = p.foes.filter((m) => m.hp > 0)
    if (!p.foes.length) return this.sleep(p)
    p.state = 'idle'
    for (const m of p.foes) {
      m.hp = m.max
      m.wind = m.stun = m.staggered = m.poise = m.root = m.calls = 0
      m.guard = m.seen = null
      m.dash = m.loot = m.goal = undefined
    }
  }
  /** A named unique fell (combat calls it, and saves right after) */
  // Groups an event, a chest or the sea calls in. They walk or swim in from `at`, count toward the awake budget and are never saved
  /** Returns a group id (0 when nothing could be placed) */
  summon(_at: Point, _names: string[], _o: { level?: number; rank?: Rank; title?: string; goal?: Point; r?: number } = {}): number {
    return 0
  }
  /** How many of a group still live */
  alive(_group: number): number {
    return 0
  }
  /** The nearest living member, for a marker */
  whereabouts(_group: number): Point | null {
    return null
  }
  /** The group leaves (an event ended without them) */
  dismiss(_group: number) {}
  record(q: Unique) {
    const s = this.sim, slain = s.j.slain, first = !slain[q.id]
    slain[q.id] = Math.min(9999, (slain[q.id] ?? 0) + 1)
    s.brief(first ? `${q.name} slain · written in your Journal` : `${q.name} slain again`, 4, true)
  }
  // Idle life: a few slow steps round the spot, a walk home after a fight, or a turn toward you once they have noticed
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
    const home = dist(m, p.spot), go = m.goal
    if (!go) {
      if (home > 7) m.goal = p.spot
      else if (this.rng() < dt * 0.22) {
        const to = step(p.spot, this.rng() * tau, 1.5 + this.rng() * 4)
        if (ground(to) > 0.3 && Math.abs(ground(to) - ground(m)) < 2.5) m.goal = to
      }
      return
    }
    const v = home > 9 ? 3.4 : 0.95, left = dist(m, go), to = step(m, angle(m, go), Math.min(left, v * dt))
    m.yaw += delta(m.yaw, angle(m, go)) * clamp(dt * 5)
    const crowded = p.foes.some((o) => o !== m && dist(o, to) < 1.1 && dist(o, to) < dist(o, m))
    if (left < 0.4 || crowded || !s.shove(m, to)) m.goal = undefined
    else {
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
    if (p.state === 'fight' || !m || dist(m, s.j) > 32) return []
    const q = plate(s, m)
    return [{ m, plate: { ...q, name: (p.state === 'alert' ? '! ' : '') + q.name + (p.foes.length > 1 ? ` +${p.foes.length - 1}` : '') } }]
  })

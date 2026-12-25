import { angle, clamp, delta, dist, step, tau, type Point } from './world'
import { deckAt, deepest, HERO, ray, reach, STEP, type Girth, type Part } from './solids'
import { add, earn, flag, has, maxHp, maxSpirit, maxStamina, storyLevel, unity, xp } from './journey'
import { bosses, enemies, items, type Action, vessels, weapons } from './catalog'
import { campaign } from './missions'
import { type ItemInstance,
  activeBuffs, addBuff, aggregateStats, applyHook, armorReduction, fireEvent, hookActive, moreMult, newProcState, pityForce, recordDrop, resolveStats, weaponPower, wearsUnique, openCache, BOSS_LEDGER,
  rollItem, SLOTS, CACHE_MAX, RARITY_COLORS, type CondId, type EventId, type Fired, type HookCtx, type Kind, type ProcState, type Rarity, type StatMod, type Stats,
} from './items'
import { EMBER_MIN_LEVEL, gemDrop, rollStackDrops } from './items/loot'
import { ownsNode, resolveSeat, SKILL_GATE } from './skills'
import { bandOf, CURRENCY_CHANCE, foeHp, foePower, killXp, pickCurrency, STORY_AL, storyFoeScale } from './progression'
import { sound } from './sound'
import type { Simulation } from './simulation'
import { inHazard, lasts, spent, TICK, type Shape } from './delve/hazards'
import { delveAl, delveMods, delveProcs, mfBonus, omenFx } from './delve/rules'
import { phaseOf } from './delve/temples'
import { ZONE_CONTROL } from './input'
import { FLOW, strikeRange, strikeWidth, tellZone, type CombatTell } from './combat-flow'
import { BESTIARY_ELITES, isCreature, SPECIES, SQUADS, type Dash } from './bestiary'
import { isCritter } from './creature-anim'
import { AFFIXES, type AffixId, type Rank, type Unique } from './packs'
import { CHARM_IDS } from './satchel'
import {
  brainOf,
  CHAIN_WINDOW,
  coverage,
  FEINT_STAMINA,
  FLICK_DECAY,
  FLICK_PX,
  HALF_MULT,
  HALF_STAMINA,
  LIGHT_DMG,
  MIRROR,
  matchCombo,
  pickZone,
  TAKEDOWN_MULT,
  TAKEDOWN_RANGE,
  WHIFF_PUNISH,
  WHIFF_WINDOW,
  ZONES,
  type Zone,
} from './zones'
const AFTER = 4 // seconds an "after" condition (afterParry, afterKill, ...) holds
const NO_BUFFS: readonly StatMod[] = []

const fire = 0xffac57,
  sea = 0x36fff4,
  sun = 0xffde77
// Ranged mobs and phase-2 bosses (they swing from 12 m) keep the pre-0.12 rules: no zones, no guard
export const isRanged = (m: Mob) => (m.range > 5 && !isCreature(m.name)) || (m.phase === 2 && m.boss)
export const REAR_ARC = 2.25, REAR_MULT = 1.3
// SPEC2 §5.2 elite kind; story ALs keep kind x1 (§5.4: AL1 foes, Ironclad 145 included, are the live stats)
const ELITES = ['Halberdier', 'Ironclad', 'Alchemist', 'Sentinel', ...BESTIARY_ELITES]
export { earn }
export const foeKind = (name: string, boss: boolean): Kind => (boss || SPECIES[name]?.boss ? 'boss' : ELITES.includes(name) ? 'elite' : 'foot')
// 0.25: what a foe counts as for loot, XP and gear conditions; a ranked roaming foe counts for its rank
export type FloatKind = 'hit' | 'crit' | 'tide' | 'burn' | 'proc' | 'hurt' | 'heal' | 'block'
/** One floating combat number or word, drawn by ui/hud/CombatText. t: when it last grew (sim.time), born: when it appeared */
export type Float = { id: number; x: number; z: number; y: number; kind: FloatKind; n: number; word?: string; t: number; born: number; key: object }
const FLOAT_MAX = 28 // on screen at once; the oldest goes first
const FLOAT_MERGE_S = 0.25, FLOAT_MERGE_MAX_S = 0.7 // ticks this close add up in one number, which still ends
const PLUNDER_GEAR = 0.8, PLUNDER_FIND = 80, PLUNDER_GEM = 0.2, PLUNDER_ORB = 0.18
const GEM_COLOR = 0x6fe0c4, ORB_COLOR = 0xc58bff, STACK_COLOR = 0xffc978
const kindOf = (m: Mob): Kind => (m.boss || m.rank === 'unique' ? 'boss' : m.rank ? 'elite' : foeKind(m.name, m.boss))
// A roaming foe over a story foe of its level (a unique's hp starts from its own row), and its guanín. tools/leveling-sim.cjs holds these.
// charm: the chance that it carried one for keys 1-4 (satchel.ts). 0.26 pays less XP a head: there are four times the packs
const RANK: Record<Rank | 'common' | 'fodder', { hp: number; power: number; xp: number; gold: number; charm: number }> = {
  fodder: { hp: 0.42, power: 1, xp: 0.17, gold: 2, charm: 0.07 },
  common: { hp: 4.5, power: 1.3, xp: 0.65, gold: 5, charm: 0.2 },
  champion: { hp: 6, power: 1.75, xp: 1.7, gold: 9, charm: 0.6 },
  leader: { hp: 9, power: 2, xp: 4, gold: 18, charm: 1 },
  unique: { hp: 4.5, power: 2.1, xp: 12, gold: 60, charm: 1 },
}
const isFodder = (m: Mob) => !m.rank && !!SPECIES[m.name]?.swarm
const rowOf = (m: Mob) => RANK[m.rank ?? (isFodder(m) ? 'fodder' : 'common')]
const FOOD_CHANCE = 0.14, FOOD = ['guava', 'bread', 'reef_fish', 'salve'] as const
// The packs never run out, so one pays a share of the story's kill XP that shrinks as levels take longer
const packXp = (al: number) => 1 / (3 + 0.35 * al)
const PACK_MAX = 14 // foes in one pack fight; no other pack joins and no adds come past it
const CROWD = 6 // with this many on you two of them may strike at once, never three
const LEASH = 46, LEASH_HOME = 75 // metres: from the nearest foe, and from where the fight began
// A blow gives momentum that dies away: the whole travel is v0 / KNOCK_DRAG, whatever the frame rate
const KNOCK_DRAG = 9
const WALL_SLAM = true // a heavy knock into a wall staggers (no damage, but a staggered foe takes more): false turns it off
// Bodies: how wide each one is on the ground where it is not a person's width
const BULK: Record<string, number> = {
  Alano: 0.36, 'Feral hog': 0.42, 'Old Tusker': 0.46, 'American crocodile': 0.5, Jaguar: 0.42, 'Land crab': 0.3, 'Cave bat': 0.26, Boa: 0.3, 'Giant crab': 0.75,
  Picúa: 0.3, Morena: 0.3, Tiburón: 0.6, Pulpo: 0.6, 'The Old Tooth': 1.1,
}
const DROP: Girth = { r: 0.25, tall: 0.4 } // a thing on the ground
const APART = 1.6 // feet this far apart in height are out of a blade's reach, both ways
const AHEAD = 3.2 // metres a foe looks along its way
const CELL = 0.45 // metres between the places the search for a way round looks at
const LOOKS = 120 // places it looks at in one tick; a longer search goes on in the next
const MOST = 2500 // and in all: there is no way, or none worth walking
const KEEN = 1.4 // over 1 it looks towards the goal first: fewer places, a way at most that much longer
const STRIDES = [7, 4, 2, 1]
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
const WAYS_DOWN = [3, 6, 9] // metres it looks for the edge of what it stands on, right over your head
const PATIENCE = 5 // seconds it tries to get at someone up on a stone before it backs off
type Walker = Point & { name: string; size?: number; y?: number; on?: number; loose?: number }
const KICK_DUR = 0.5, KICK_AT = 0.42, KICK_STAMINA = 12
// How each kind carries itself. circle: m/s round you while it waits; retreat: how long it gives ground after its own swing; accel: m/s2, its weight
type Style = { circle: number; retreat: number; accel: number }
const ARCHER: Style = { circle: 0.9, retreat: 0.9, accel: 17 }, PIKE: Style = { circle: 0.6, retreat: 0.35, accel: 12 }
const STYLE: Record<string, Style> = {
  Raider: { circle: 0.75, retreat: 0.25, accel: 15 }, Corsair: { circle: 1.38, retreat: 0.55, accel: 22 }, Officer: { circle: 0.96, retreat: 0.45, accel: 18 },
  Ironclad: { circle: 0.45, retreat: 0, accel: 9 }, Rodelero: { circle: 0.48, retreat: 0, accel: 11 }, // behind the shield it holds its ground
  Marksman: ARCHER, Ballestero: ARCHER, Espingardero: ARCHER, Halberdier: PIKE, Montantero: PIKE, Sentinel: PIKE,
}
const PLAIN: Style = { circle: 0.84, retreat: 0.4, accel: 16 }, CAPTAIN: Style = { circle: 0.6, retreat: 0, accel: 14 }
// A blast that is announced on the ground first: it hurts whoever still stands in the ring when it fills
// shape: a delve shape (delve/hazards) bites by its outline at total - left seconds instead of as a ring that fills; next: when it may bite each body again
export type Hazard = Point & { r: number; left: number; total: number; power: number; color: number; by: string; shape?: Shape; from?: object; next?: Map<Point, number>; burst?: boolean }
type Cell = { gx: number; gz: number; y: number; gone: number; left: number; deep: number; back: number }
type Hunt = { who?: Mob; at: number; goal: Point; from: Point; cells: Cell[]; open: number[]; seen: Map<number, number>; best: number }
export type Windup = { left: number; total: number; heavy: boolean; wave: boolean; zone: Zone }
// The story bosses that drop a War Cache: the Prologue's and each act's last one (spec 4.4); every Tide trial boss does too
const WAR_CACHE_BOSSES = ['Captain Vela', 'The Ash Warden', 'The Salt Baron', 'Captain Ibarra', 'Governor Valderrama']
export type Mob = Point & {
  index: number
  name: string
  // temple guardians (startBoss): `script` moves it, `stage` is its third of life; `ward` takes no damage. way: the step round stone, re-aimed at wayAt
  script?: (m: Mob, stage: number, dt: number) => boolean | void
  stage?: number
  ward?: boolean
  way?: Point
  wayAt?: number
  hp: number
  max: number
  range: number
  power: number
  timer: number
  interval: number
  boss: boolean
  boat: boolean
  yaw: number
  hurt: number
  wind: number
  action: number
  speed: number
  stun: number
  dead: number
  phase: number
  intent: number
  heavy: boolean
  poise: number
  // Real stagger (poise break or parry) for the STAGGERED label and buckle pose; flinch is stun only
  staggered: number
  slam?: number
  kickImmune?: number
  // Attacks started, so every third swing of Officer/Ironclad is heavy
  swings: number
  // Sim time until which Spirit Vision marks this foe (the vsMarked condition)
  markedUntil?: number
  // Attack zone of the current swing
  zone: Zone
  // Your guard zone when the mob last looked (null when you were not guarding)
  seen: Zone | null
  // The zone this mob guards (null for boats, ranged and Cage Shade)
  guard: Zone | null
  // Wind-up length of the current swing, for the HUD's incoming fill
  windMax?: number
  recoverAt?: number
  recoverUntil?: number
  readUntil?: number
  readTotal?: number
  cuePlayed?: boolean
  // Footwork velocity and knockback momentum (m/s). A walking foe never gets a y: that is the depth of a swimmer
  vx?: number
  vz?: number
  kx?: number
  kz?: number
  giveUntil?: number
  hopReady?: number
  // A hop out of reach: the clip it plays, the way it goes (world) and which side the clip faces
  hop?: { id: 'back' | 'side'; t0: number; dur: number; dir: number; side: number }
  // Side of this mob's body the last melee hit landed on (its own frame), and a block recoil timer
  hitZone?: Zone
  blockFx?: number
  reactT: number
  brain: ReturnType<typeof brainOf>
  feinted: boolean
  // Depth of a foe that swims (deep.ts moves it); none for anything that walks or floats
  y?: number
  // A grapple takes the hull whole, so no wreck or corpse is left behind
  claimed?: boolean
  // Height of a walker's feet: the ground, or the step, rock or deck it has walked onto (walk). loose: when it is next looked at for being caught in a solid
  on?: number
  loose?: number
  // The way round to `goal`: its places, the one it walks to, how far that one was when it last came nearer (gapAt), when the way was last used and searched, and the goal it was searched for. lost: it ends short of it
  route?: Point[]
  leg?: number
  gap?: number
  routeTo?: Point
  routeAt?: number
  sought?: number
  soughtFor?: Point
  lost?: boolean
  gapAt?: number
  stood?: Point // where it was when it last got on (stoodAt), walking straight
  stoodAt?: number
  shun?: Point[] // places of its last ways that it could not get to
  // seconds you have stood where it cannot get at you
  grazed?: number // until then it does not trust its line of fire: its last shot ended in stone
  kept?: number
  // Which of this fight's foes it is, so a fight left behind can be remembered per foe
  slot?: number
  // 0.24: magicFind, goldFind and xpGain sampled when the foe was first damaged; the kill pays out on these, not on what is worn at death
  loot?: { mf: number; gf: number; xg: number }
  // A creature's committed lunge (0.18): it moves along dir and lands its bite through damage() when it ends
  dash?: Dash
  // Seconds an ambusher still lies still (0 = awake)
  lurk: number
  // Temple sentries (delve/director.ts): the ground they hold. Off it you are let go, unless your blow found them from out there
  post?: Point & { r: number }
  // 0.25 roaming packs: the foe's own level, rank, affixes and shown name, a unique's row, its look, where it strolls to while idle,
  // and in a fight the seconds it stands still for a move, until its next move, until its next affix cast, and the call stages used
  level?: number
  rank?: Rank
  traits?: AffixId[] // its pack affixes
  title?: string
  unique?: Unique
  tint?: number
  size?: number
  goal?: Point
  root?: number
  moveT?: number
  moveN?: number // signature moves made: they come in turn
  castT?: number
  calls?: number
}
// A defeated foe left in the world (session only, never saved). Outside `mobs`, so the fight ends on the same frame as before.
export type Body = Point & { yaw: number; name: string; index: number; boss: boolean; boat: boolean; max: number; hitZone?: Zone; knockDir: number; t0: number; spray?: number; type?: number; keep?: boolean; tint?: number; size?: number; fling?: number; y?: number; on?: number; loose?: number; force?: number }
// A wreck of your own ship (keep) lies on the surface for the whole session
export const bodyHold = (b: Body) => (b.keep ? Infinity : b.boat ? 60 : 25)
// Fall direction in the figure's frame (0 onto the back, PI/2 toward its right, PI onto the face): a cleave drops it on its knees and face,
// a flat cut twists it to that side, a sweep takes the legs so it lands on its back, a thrust throws it back along the blow
export function fallOf(b: Body) {
  const rel = delta(b.yaw, b.knockDir),
    side = b.hitZone === 'right' ? 1 : b.hitZone === 'left' ? -1 : 0
  if (b.hitZone === 'top') return Math.PI
  if (b.hitZone === 'low') return 0
  return Math.atan2(side * 0.8 + Math.sin(rel) * (side ? 0.4 : 1), -Math.cos(rel) * (side ? 0.4 : 1))
}
export const bodySink = (b: Body) => (b.boat ? 3 : 2)
export type Encounter = 'naval' | 'quest' | 'optional' | 'camp' | 'watch' | 'bounty'
export class Combat {
  sim: Simulation
  mobs: Mob[] = []
  bodies: Body[] = []
  bodyCap = 8
  serial = 0
  mode: Encounter = 'quest'
  reward = ''
  at: Point = { x: 0, z: 0 } // where the encounter was started
  stepId = ''
  savedForce = 0
  combo = 0
  stamp = 0
  lock = false
  private lockedOn?: Mob
  private picked = false // the player cycled to this foe; hold it
  private cycles = 0 // presses since the automatic pick
  private turnReadyAt = 0
  private guardRearmAt = 0
  private guardTapUntil = 0
  private lastSlip = -99
  private evadeFrom: Point | null = null
  charge = 0
  private strikeCharge = 0
  private tideCharge = 0
  guard = false
  guardAt = 0
  guardBreakUntil = 0
  // the strike in the air is heavy or a named combo; a front kick is on its way
  bigStrike = false
  kicking = false
  guarded = 0
  flash = 0
  safe = 1
  lastHitBy = '' // name of the foe behind the latest hit, '' for the world; read by the defeat card
  dodge = 0
  slow = 0
  strike = 0
  strikeDelay = 0
  pending: Windup | null = null
  buffered: Windup | null = null
  parryFlash = 0
  floats: Float[] = []
  private floatId = 0
  hazards: Hazard[] = []
  pack = false // the current fight is a roaming pack's: it leaves no record in j.fights, has a leash, and more packs may join
  // Ranged shots in flight: they hurt when they arrive (distance / 22 m/s), and a dodge during the flight still avoids them
  // at: where it is now; a solid on its way ends it
  volleys: { delay: number; total: number; power: number; from: Mob; at?: Point & { y: number } }[] = []
  impact = 0
  chain = false
  vision = 0
  shield = 0
  counter = 0
  private counterFoe?: Mob
  bolt = 0
  second = false
  outOfDanger = 8
  coil: (Point & { by: Mob; left: number }) | null = null // a boa's coils pin you here until they tire, it dies or you dodge
  private afloat = 0 // seconds you have swum in a pack fight that cannot reach you
  crewTime = 0
  cool = { tidecall: 0, sunburst: 0, call: 0, vision: 0, storm: 0 }
  // Directional state: aim is the zone you will strike, guardZone the zone your guard covers
  aim: Zone = 'top'
  guardZone: Zone = 'top'
  strikeZone: Zone = 'top'
  private aimAt = -9
  private look(zone: Zone, combo: number): Zone {
    const w = this.sim.j.weapon
    if (!w || weapons[w].reach > 5 || this.aimAt > -9) return zone // a chosen aim is kept
    return w === 2 ? 'thrust' : (['right', 'left', 'top'] as const)[combo % 3]
  }
  private get nextCombo() { return this.sim.time - this.stamp < 1.32 ? (this.combo + 1) % 4 : 0 }
  get shownZone(): Zone { return this.pending ? this.look(this.pending.zone, this.nextCombo) : this.strikeZone }
  get litZone(): Zone { return this.look(this.aim, this.nextCombo) } // the HUD wedge
  zoneHist: Zone[] = []
  chainT = 0
  whiffUntil = 0
  blockT = 0
  // Side of the hero's body the last melee hit landed on (own frame), and a block recoil timer
  hitZone: Zone | null = null
  blockFx = 0
  // Mob rolls use this so tests can stub it
  rng: () => number = Math.random
  // Area level of the current fight (kill XP, drop ilvl)
  al = 1
  // Skill state of one fight: delayed blows and heals (echo, pulses), Gathering Dark overflow, the Silent Storm window
  delayed: { left: number; run: () => void }[] = []
  stormOver = 0
  stormBuff = 0
  sunHits = 0
  mendAt = 0
  unbrokenAt = -99 // The Unbroken Shore holds once a minute; kept across fights
  // A feint with feint_refund_crit makes the next strike crit
  feintCrit = false
  // 0.19 Armory: one proc state per combat; `last` holds when each "after" condition's event last happened (seconds, sim clock)
  procState: ProcState = newProcState()
  last = { parry: -99, dodge: -99, kill: -99, skill: -99, hurt: -99 }
  inProc = 0 // above 0 while a proc deals damage: its hits fire no events, so procs never chain
  blowCrit = false // true while hit() lands a blow that already crit, so riposteCrit never rolls a second crit on it
  tickT = 0
  procBrief = -99
  // A cairn's blessing (wilds.ts), free roam only. Kept apart from procState, which every reset() empties
  boon: { name: string; mods: readonly StatMod[]; until: number } | null = null
  // Gear stats right now (conditional modifiers and proc buffs resolved) and unique hooks, read only through here so tests can stub them.
  // m: the foe a strike or skill resolves against; it adds the target conditions. Nothing conditional: the aggregate's own object.
  gear = (m?: Mob): HookCtx => {
    const a = aggregateStats(this.sim.j),
      procs = this.procState.buffs.length ? activeBuffs(this.procState, this.sim.time) : NO_BUFFS,
      run = this.run,
      own = this.boon && this.boon.until > this.sim.time ? [...procs, ...this.boon.mods] : procs,
      buffs = run ? [...own, ...delveMods(run, delveAl(this.sim.j, run.depth))] : own
    // Hawk Sense (Vision variation 1): a marked foe takes 15% more of the additive bucket
    const hawk = m && (m.markedUntil ?? 0) > this.sim.time && !this.sim.j.seats?.vision?.v
    const all = hawk ? [...buffs, { stat: 'dmgInc' as const, value: 15 }] : buffs
    if (!a.cond.length && !all.length) return { stats: a.stats, activeHooks: a.hooks }
    return { stats: resolveStats(a, this.flags(m), all), activeHooks: a.hooks }
  }
  // Self conditions as labels.ts COND_LABEL words them, plus the target conditions when a foe is given
  flags(m?: Mob): Set<CondId> {
    const s = this.sim,
      j = s.j,
      t = s.time,
      f = new Set<CondId>(),
      max = maxHp(j)
    if (j.hp > max * 0.8) f.add('healthy')
    if (j.hp < max * 0.35) f.add('wounded')
    if (this.guard) f.add('guarding')
    if (j.stamina >= maxStamina(j) - 0.01) f.add('fullStamina')
    if (j.storm >= 100) f.add('stormReady')
    if (this.shield > 0) f.add('shielded')
    if (s.sailing) f.add('sailing')
    if (t - this.last.parry < AFTER) f.add('afterParry')
    if (t - this.last.dodge < AFTER) f.add('afterDodge')
    if (t - this.last.kill < AFTER) f.add('afterKill')
    if (t - this.last.skill < AFTER) f.add('afterSkill')
    if (t - this.last.hurt < AFTER) f.add('afterHurt')
    f.add(`school${j.weapon}` as CondId)
    if (m) {
      const d = dist(m, j)
      if ((m.markedUntil ?? 0) > t) f.add('vsMarked')
      if (m.staggered > 0) f.add('vsStaggered')
      if (kindOf(m) === 'elite') f.add('vsElite')
      if (kindOf(m) === 'boss') f.add('vsBoss')
      f.add(isCreature(m.name) ? 'vsBeast' : 'vsInvader')
      if (m.hp > m.max * 0.8) f.add('vsHealthy')
      if (m.hp < m.max * 0.35) f.add('vsWounded')
      if (Math.abs(delta(m.yaw, angle(m, j))) > REAR_ARC) f.add('rear')
      if (d < 3) f.add('near')
      if (d > 8) f.add('far')
    }
    return f
  }
  wears(id: string) {
    return wearsUnique(this.sim.j.equipped, id)
  }
  later(left: number, run: () => void) {
    this.delayed.push({ left, run })
  }
  // Gathering Dark (node 50): what the full meter cannot take gathers as overflow, up to 100
  addStorm(n: number) {
    const j = this.sim.j,
      over = j.storm + n - 100
    j.storm = Math.min(100, j.storm + n)
    if (over > 0 && ownsNode(j, 50)) this.stormOver = Math.min(100, this.stormOver + over)
  }
  float(key: object, at: Point, y: number, kind: FloatKind, n = 0, word?: string) {
    const t = this.sim.time
    // a bare word (Immune, Warded) said by foes standing together is said once
    const last = this.floats.find((f) => f.kind === kind && f.word === word && (f.key === key || (!!word && !n && Math.hypot(f.x - at.x, f.z - at.z) < 3)) && t - f.t < FLOAT_MERGE_S && t - f.born < FLOAT_MERGE_MAX_S)
    if (last) {
      last.n += n
      last.t = t
      return
    }
    if (this.floats.length >= FLOAT_MAX) this.floats.shift()
    this.floats.push({ id: ++this.floatId, x: at.x, z: at.z, y, kind, n, word, t, born: t, key })
  }
  heroFloat(kind: FloatKind, n: number, word?: string) {
    const s = this.sim
    // under one point is regeneration ticking, not news
    if (n >= 1 || word) this.float(s.j, s.j, s.y + (s.sailing ? 4 : 1.9), kind, n, word)
  }
  private foeFloat(m: Mob, kind: FloatKind, n: number, word?: string) {
    this.float(m, m, (m.y ?? Math.max(0, this.feet(m))) + (m.boat ? 6 : m.boss ? 2.7 : 1.8), kind, n, word)
  }
  // Every healing goes through here, so healInc makes all of it larger (food is scaled in simulation.ts)
  heal(n: number, S: Stats = this.gear().stats) {
    const j = this.sim.j, hp = j.hp
    j.hp = Math.min(maxHp(j), j.hp + n * (1 + S.healInc / 100))
    this.heroFloat('heal', j.hp - hp)
  }
  // Report one event to the proc engine and apply what it returns. strike: the triggering strike's damage; at: the foe it was against.
  // A proc's own damage fires no event (inProc).
  event(ev: EventId, strike = 0, at?: Mob) {
    if (this.inProc) return
    const s = this.sim,
      a = aggregateStats(s.j),
      run = this.run,
      all = run ? { ...a, procs: [...a.procs, ...delveProcs(run)] } : a
    if (!all.procs.length && !all.words.length) return
    for (const f of fireEvent(all, this.procState, ev, s.time, this.rng)) this.applyFired(f, strike, at)
  }
  // The effects exactly as the EFFECT_IDS comments in items/types.ts define them
  applyFired(f: Fired, strike: number, at?: Mob) {
    const s = this.sim,
      j = s.j,
      v = f.value,
      origin: Point = at ?? j,
      base = strike || weaponPower(j.equipped.weapon, j.weapon) * (1 + 0.075 * (j.level - 1)) * (1 + this.gear().stats.dmgInc / 100) * (1 + this.gear().stats.dmgMore / 100)
    const burst = (o: Mob, pct: number) => {
      this.inProc++
      try { this.hit(o, (base * pct) / 100, 0, 0, true) } finally { this.inProc-- }
    }
    switch (f.effect) {
      case 'heal': this.heal((maxHp(j) * v) / 100); break
      case 'spirit': j.spirit = Math.min(maxSpirit(j), j.spirit + v); break
      case 'stamina': j.stamina = Math.min(maxStamina(j), j.stamina + v); break
      case 'storm': this.addStorm(v); break
      case 'shield': this.shield = Math.max(this.shield, v * (1 + this.gear().stats.shieldDur / 100)); break
      case 'nova':
        s.pulse('wave', 5, origin, sea)
        for (const o of this.live) if (o !== at && dist(o, origin) < 5) burst(o, v)
        break
      case 'chain': {
        const next = this.live.filter((o) => o !== at && dist(o, origin) < 8).sort((u, w) => dist(u, origin) - dist(w, origin))[0]
        if (next) { s.pulse('shot', 1, origin, sea, next); burst(next, v) }
        break
      }
      case 'stun':
        for (const o of this.live)
          if (!o.boat && dist(o, j) < 4) { o.stun = Math.max(o.stun, v); o.staggered = Math.max(o.staggered, v); o.wind = 0 }
        break
      case 'haste': case 'fury': case 'focus': case 'ward': addBuff(this.procState, f.effect, v, s.time); break
      case 'gold': earn(j, Math.round(v)); break
      default: break
    }
    // One short line, throttled so a busy build cannot flood the toast
    if (s.time - this.procBrief >= 1.2) { this.procBrief = s.time; s.brief(f.source, 1) }
  }
  // A dodge began (simulation.ts move)
  onDodge() {
    this.last.dodge = this.sim.time
    this.evadeFrom = { x: this.sim.j.x, z: this.sim.j.z }
    this.buffered = null
    this.guard = false
    this.guardTapUntil = 0
    this.event('dodge')
  }
  constructor(s: Simulation) {
    this.sim = s
  }
  get live() {
    return this.mobs.filter((m) => m.hp > 0)
  }
  /** The delve run on the floor underfoot: its boons and omens are in force */
  get run() {
    const j = this.sim.j, r = j.delve?.run
    return r && r.site === j.cave ? r : undefined
  }
  // below, a body stands on floor it could have walked to: never past stone from where it was placed. In the open it gets the nearest free place
  seat(m: Point, from: Point) {
    const s = this.sim
    if (s.below) {
      if (s.blocked(from, m, false)) Object.assign(m, { x: from.x, z: from.z })
      s.confine(m)
      return
    }
    const mob = (m as Mob).hp === undefined ? undefined : (m as Mob), want = { x: m.x, z: m.z }, yaw = angle(from, m)
    // on a low shore there may be nothing that is well above the water: then any dry place, or it would stand on you
    for (const dry of mob ? [0.1, 0.005] : [0]) for (let r = 0; r < 9; r += 0.6)
      for (let k = 0; k < (r ? 12 : 1); k++) {
        const q = step(want, yaw + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * tau) / 12, r)
        if (!this.fits(q, from, mob, dry)) continue
        m.x = q.x
        m.z = q.z
        if (mob) mob.on = undefined
        return
      }
    m.x = from.x
    m.z = from.z
    s.confine(m, undefined, this.feet(from), mob ? this.girth(mob) : DROP)
  }
  // Can a foe (or a dropped thing) be put here: dry, not on a cliff, in no solid and on nobody. A thing also has to be able to fly there
  private fits(q: Point, from: Point, m?: Mob, dry = 0.1) {
    const s = this.sim, bed = s.floor(from), h = s.floor(q)
    if (h < Math.max(m && bed > 0 ? dry : -99, Math.min(m ? 0.2 : -0.3, bed - (bed < -0.6 ? 1.5 : 0.1))) || Math.abs(h - bed) > 0.6 + 1.2 * dist(from, q)) return false
    for (let k = 0; k < 4; k++) if (Math.abs(s.floor(step(q, (k * tau) / 4, 0.5)) - h) > 0.7) return false
    const y = m ? h : s.footing(q, this.feet(from))
    if (deepest(s.near(q), q.x, q.z, y, m ? this.girth(m) : DROP) > 0) return false
    if (!m) return this.open(from.x, this.feet(from) + 0.6, from.z, q.x, y + 0.6, q.z) === 1
    if (dist(q, s.j) < 1.2) return false
    for (const o of this.mobs) if (o !== m && o.hp > 0 && !o.boat && dist(o, q) < this.width(o) + this.width(m)) return false
    return true
  }
  // A ship is laid on water deep enough for it, clear of hers and of those laid before it
  private berth(m: Mob) {
    const s = this.sim
    let tight: Point | undefined // deep enough, but close to another: better than aground
    for (let r = 0; r <= 60; r += 6)
      for (let k = 0; k < (r ? 12 : 1); k++) {
        const q = step(m, (k * tau) / 12, r)
        if (s.floor(q) > -2.5 || deepest(s.near(q), q.x, q.z, -1, { r: 3, tall: 2 }) > 0) continue
        if (dist(q, s.j) < 10 || this.mobs.some((o) => dist(o, q) < 10)) {
          tight ??= q
          continue
        }
        m.x = q.x
        m.z = q.z
        return
      }
    if (tight) {
      m.x = tight.x
      m.z = tight.z
    }
  }
  /** A body's radius on the ground */
  width(m: { name: string; size?: number }) {
    return (BULK[m.name] ?? HERO.r) * (m.size ?? 1)
  }
  private readonly body: Girth = { r: 0, tall: 0 }
  // What the world has to let through: the widest still get past a hut
  private girth(m: { name: string; size?: number }) {
    this.body.r = Math.min(0.6, this.width(m))
    this.body.tall = (SPECIES[m.name]?.creature ? 0.9 : HERO.tall) * (m.size ?? 1)
    return this.body
  }
  /** The height a body's feet are at. In a jump yours count as on what is under you: a leap takes nobody out of reach */
  feet(p: Point) {
    const s = this.sim, m = p as Mob
    if (p === s.j) return s.below || s.swimming ? s.floor(p) : s.footing(p, s.y)
    return m.y ?? (s.below || m.on === undefined ? s.floor(p) : m.on)
  }
  /** Every step, slide and throw of a foe: stopped or led along by what stands in its way at the height of its feet. False: it stays (deep water, or stone below) */
  walk(m: Walker, to: Point) {
    const s = this.sim
    if (s.below || m.y !== undefined) return s.shove(m, to)
    // a throw or a lunge covers metres in one tick: in short pieces its feet follow the slope, else it ends with its head in an overhang
    const n = Math.max(1, Math.ceil(dist(m, to) / 0.6)), dx = (to.x - m.x) / n, dz = (to.z - m.z) / n, b = this.girth(m)
    let from: Point = m, y = this.feet(m)
    for (let k = 1; k <= n; k++) {
      const next = n === 1 ? to : { x: from.x + dx, z: from.z + dz }
      s.confine(next, from, y, b)
      const foot = s.footing(next, y)
      if (foot < -0.6 && foot < y) return false
      // over an edge, or down the side of a stone it is not clear of yet: settle() brings it down
      if (foot >= y - 0.04 || (foot >= y - STEP && deepest(s.near(next), next.x, next.z, foot, b) <= 0.03)) y = foot
      from = next
    }
    to.x = from.x
    to.z = from.z
    m.on = y
    return true
  }
  // Feet over an edge come down, and a body that a solid was built round is led out of it
  private settle(m: Walker, dt: number) {
    const s = this.sim
    if (s.below || m.y !== undefined) return
    const y = m.on ?? s.floor(m), bed = s.floor(m, y)
    m.on = y <= bed + 0.01 ? (m.on === undefined ? s.footing(m, bed) : bed) : Math.max(s.footing(m, y), y - 8 * dt)
    if (s.time < (m.loose ?? 0) && m.on > y - 0.03) return // lower down a stone may be wider
    const to = { x: m.x, z: m.z }
    s.confine(to, m, m.on, this.girth(m))
    if (dist(to, m) < 0.001) m.loose = s.time + 0.5
    else { m.x = to.x; m.z = to.z }
  }
  // How much of a line in the open (0 to 1) is free of solids. In pieces of 4 m: ray() gives up after 128 looks
  private open(ax: number, ay: number, az: number, bx: number, by: number, bz: number, wide = 0): number {
    const s = this.sim, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4)), dx = (bx - ax) / n, dy = (by - ay) / n, dz = (bz - az) / n
    for (let k = 0; k < n; k++) {
      const x = ax + dx * k, y = ay + dy * k, z = az + dz * k, list = s.near({ x: x + dx / 2, z: z + dz / 2 }), t = ray(list, x, y, z, x + dx, y + dy, z + dz, wide)
      if (t < 1) return (k + t) / n
    }
    return wide ? this.open(ax, ay, az, bx, by, bz) : 1 // a solid within `wide` of the start was passed over: the bare line has to miss it
  }
  /** Is a blow or a shot from a to b stopped: by a solid between them at chest height, or for a blade by feet too far apart in height */
  barred(a: Point, b: Point, melee: boolean): boolean {
    const s = this.sim
    if (s.below || (a as Mob).y !== undefined || (b as Mob).y !== undefined) return s.blocked(a, b, melee)
    const ya = this.feet(a), yb = this.feet(b)
    return (melee && Math.abs(ya - yb) >= APART) || this.open(a.x, (a === s.j ? s.y : ya) + 0.9, a.z, b.x, yb + 0.9, b.z, melee || a === s.j ? 0 : 0.05) < 1 // a foe wants room round its shot: one that grazes stone would be stopped in flight
  }
  // Where a shot at nobody ends: its reach, or the first solid
  private shotEnd(p: Point, yaw: number, d: number) {
    const s = this.sim, end = step(p, yaw, d)
    if (s.below) {
      for (let r = 0.5; r < d; r += 0.5) if (s.blocked(p, step(p, yaw, r), false)) return step(p, yaw, r - 0.5)
      return end
    }
    const y = (p === s.j ? s.y : this.feet(p)) + 0.9
    return step(p, yaw, d * this.open(p.x, y, p.z, end.x, y, end.z))
  }
  private readonly bars: Part[] = [] // the solids near the place it looks from
  private readonly eye = { x: 0, z: 0 }
  private around(p: Point) {
    this.bars.length = 0
    for (const o of this.sim.near(p)) if (Math.hypot(o.x - p.x, o.z - p.z) < reach(o) + AHEAD + 1) this.bars.push(o)
  }
  private foot = 0
  // How far (up to `far`) a body could walk this way: up steps, not into a solid and not into deep water. `foot` is the height its feet end at
  private clearWay(p: Point, y: number, b: Girth, yaw: number, far: number, wade: boolean) {
    const s = this.sim, sx = Math.sin(yaw), sz = -Math.cos(yaw), q = this.eye
    this.foot = y
    for (let d = 0.35; d < far; d += 0.35) {
      q.x = p.x + sx * d
      q.z = p.z + sz * d
      if (deepest(this.bars, q.x, q.z, y, b) > 0.05) return d - 0.35
      const foot = Math.max(s.floor(q), deckAt(this.bars, q.x, q.z, y))
      if (!wade && foot < -0.6 && foot < y) return d - 0.35
      if (foot < y - 0.1) { // down beside a stone that is wider below, here or half a look back
        if (deepest(this.bars, q.x, q.z, foot, b) > 0.12) return d - 0.35
        q.x -= sx * 0.175
        q.z -= sz * 0.175
        if (deepest(this.bars, q.x, q.z, Math.max(s.floor(q), deckAt(this.bars, q.x, q.z, y)), b) > 0.12) return d - 0.35
      }
      this.foot = y = foot
    }
    return far
  }
  private up = -99 // on a stone: the height your feet are at
  // Is it open straight to the goal, as far as it looks? Below your stone that is no way: it has to end where its blow reaches you
  private straight(p: Point, y: number, b: Girth, goal: Point, wade: boolean) {
    const left = dist(p, goal) - 0.7, far = Math.min(AHEAD, left)
    return this.clearWay(p, y, b, angle(p, goal), far, wade) >= far && (far < left || this.foot > this.up - APART)
  }
  // Can it walk the whole line to within `short` of a place? `foot` is the height its feet end at
  private walkable(from: Point, y: number, b: Girth, to: Point, short: number, wade: boolean) {
    const yaw = angle(from, to)
    this.foot = y
    let p = from
    for (let left = dist(from, to) - short; left > 0.05; left -= AHEAD) {
      const go = Math.min(AHEAD, left)
      this.around(p)
      if (this.clearWay(p, this.foot, b, yaw, go, wade) < go) return false
      p = step(p, yaw, go)
    }
    return true
  }
  // One search at a time, spread over ticks
  private readonly ample: Girth = { r: 0, tall: 0 }
  private hunt: Hunt = { who: undefined, at: 0, goal: { x: 0, z: 0 }, from: { x: 0, z: 0 }, cells: [], open: [], seen: new Map(), best: 0 }
  // The shortest way on a grid round where it stands (A*). True: the search is over and its route is set; false: not yet
  private seek(m: Mob, goal: Point, b: Girth, wade: boolean): boolean {
    const s = this.sim, h = this.hunt
    if (h.who !== m || s.time - h.at > 0.3 || dist(h.goal, goal) > 2) {
      if (h.who && h.who !== m && h.who.hp > 0 && s.time - h.at < 0.3) return false
      h.who = m
      h.goal = { x: goal.x, z: goal.z }
      h.from = { x: m.x, z: m.z }
      h.cells = [{ gx: 0, gz: 0, y: this.feet(m), gone: 0, left: dist(m, goal), deep: 0, back: -1 }]
      this.around(m)
      h.cells[0].deep = deepest(this.bars, m.x, m.z, h.cells[0].y, b)
      h.open = [0]
      h.seen.clear()
      h.seen.set(0, 0)
      h.best = 0
    }
    h.at = s.time
    const { cells, open, seen } = h, p = { x: 0, z: 0 }, q = { x: 0, z: 0 }, half = { x: 0, z: 0 }, mid = { x: 1e9, z: 0 }
    const sight = goal === s.j && isRanged(m) ? Math.min(12, m.range * 0.75) : 0 // a shooter only has to come where it sees you
    let end = -1, lost = false
    for (let looks = 0; looks < LOOKS; ) {
      if (!open.length || cells.length > MOST) { lost = true; end = h.best; break }
      let k = 0
      for (let i = 1; i < open.length; i++) if (cells[open[i]].gone + cells[open[i]].left * KEEN < cells[open[k]].gone + cells[open[k]].left * KEEN) k = i
      const at = open[k], c = cells[at]
      open[k] = open[open.length - 1]
      open.pop()
      p.x = h.from.x + c.gx * CELL
      p.z = h.from.z + c.gz * CELL
      if (c.y > this.up - APART && (c.left < 0.75 || (c.left < 1.6 && this.open(p.x, c.y + 0.9, p.z, goal.x, s.floor(goal) + 0.9, goal.z) === 1))) { end = at; break }
      if (at && c.left < sight && at % 2 === 0 && this.open(p.x, c.y + 0.9, p.z, goal.x, s.y + 0.9, goal.z, 0.6) === 1) { end = at; break }
      if (dist(p, mid) > 1.5) { this.around(p); mid.x = p.x; mid.z = p.z }
      for (const [dx, dz] of SIDES) {
        const gx = c.gx + dx, gz = c.gz + dz
        q.x = h.from.x + gx * CELL
        q.z = h.from.z + gz * CELL
        const bed = s.floor(q), key = ((gx + 500) * 1000 + gz + 500) * 2
        // on the ground and on a deck over it are two places; one that is shut from below may be open from a step (kept as the height it was tried from)
        const level = c.y > bed + 0.6 ? 1 : 0, was = seen.get(key + level)
        if (was !== undefined && (was >= 0 || c.y < -was - 1 + 0.2)) continue
        looks++
        // with a margin first: a corner between two places can only be in the way where a solid is that near
        this.ample.r = b.r + 0.13
        this.ample.tall = b.tall
        let toll = 0, deep = deepest(this.bars, q.x, q.z, c.y, this.ample) - 0.13
        const near = deep > -0.13
        half.x = (p.x + q.x) / 2
        half.z = (p.z + q.z) / 2
        if (near && deep <= 0.05) { looks++; deep = Math.max(deep, deepest(this.bars, half.x, half.z, c.y, b)) }
        // out of a stone it was pushed into it may go, and where it got stuck it does not go again
        const shut = (deep > 0.05 && deep >= c.deep) || !!m.shun?.some((o) => dist(o, q) < 0.35)
        const y = shut ? 0 : Math.max(bed, deckAt(this.bars, q.x, q.z, c.y))
        if (near && !shut) { // down from an edge: not so close that it stands in the side of it, and past a narrow place only if there is no other way
          const dip = Math.max(s.floor(half), deckAt(this.bars, half.x, half.z, c.y))
          if (y < c.y - 0.1) { looks++; deep = Math.max(deep, deepest(this.bars, q.x, q.z, y, b)) }
          if (dip < c.y - 0.1) { looks++; if (deepest(this.bars, half.x, half.z, dip, b) > 0.08) toll = 3 }
        }
        if (shut || (deep > 0.12 && deep >= c.deep) || (!wade && y < -0.6 && y < c.y)) { seen.set(key + level, -1 - Math.max(0, c.y)); continue }
        seen.set(key + level, cells.length)
        const left = dist(q, goal)
        if (left < cells[h.best].left) h.best = cells.length
        open.push(cells.length)
        cells.push({ gx, gz, y, gone: c.gone + (dx && dz ? 1.414 : 1) * CELL + toll, left, deep, back: at })
      }
    }
    if (end < 0) return false
    const route: Point[] = []
    m.lost = lost
    for (let k = end; k > 0; k = cells[k].back) route.push({ x: h.from.x + cells[k].gx * CELL, z: h.from.z + cells[k].gz * CELL })
    route.reverse()
    m.route = route
    m.leg = -1
    m.gap = 0
    m.gapAt = s.time
    m.sought = s.time
    m.soughtFor = { x: h.goal.x, z: h.goal.z }
    m.routeTo = m.soughtFor
    h.who = undefined
    return true
  }
  /** In the open: the next point to walk to when something stands on the straight line to the goal. It searches the way once and walks it to its end; where the goal walks on, it follows */
  round(m: Mob, goal: Point): Point | undefined {
    const s = this.sim, wade = s.floor(goal) < -0.6, b = this.girth(m), y = this.feet(m)
    const idle = s.time - (m.routeAt ?? 0) > 0.6
    if (idle) m.route = undefined
    m.routeAt = s.time
    if (!m.route) {
      this.around(m)
      if (!m.stood || dist(m, m.stood) > 0.3 || m.wind > 0 || idle) { m.stood = { x: m.x, z: m.z }; m.stoodAt = s.time }
      if (s.time - m.stoodAt! < 0.7 && this.straight(m, y, b, goal, wade)) return // it looks open, and it gets on
      if (!this.seek(m, goal, b, wade)) { m.wayAt = s.time; return m.way }
    } else {
      const went = dist(goal, m.routeTo!), since = s.time - m.sought!
      if (went > 1) {
        if (this.walkable(m, y, b, goal, 0.7, wade) && this.foot > this.up - APART) { m.route = undefined; return }
        if (went < 2.5 && !m.lost) m.route.push({ x: goal.x, z: goal.z })
        m.routeTo = { x: goal.x, z: goal.z }
      }
      if ((since > 1 && dist(goal, m.soughtFor!) > 1.5) || (m.lost && since > 8)) this.seek(m, goal, b, wade) || (m.wayAt = s.time)
    }
    return this.follow(m, y, b, wade)
  }
  // The next place on its route: as far along as it can walk straight to
  private follow(m: Mob, y: number, b: Girth, wade: boolean): Point | undefined {
    const s = this.sim, route = m.route!, last = route.length - 1, leg = m.leg!, left = leg < 0 ? 0 : dist(m, route[leg])
    if (left < m.gap! - 0.1 || m.wind > 0) { m.gap = left; m.gapAt = s.time }
    if (leg >= last && left < 0.3) { // there
      if (!m.lost) m.route = m.shun = undefined
      return
    }
    if (leg >= 0 && s.time - m.gapAt! > 0.7) { // it comes no nearer: another way, not by this place
      m.shun = [...(m.shun ?? []).slice(-5), route[leg]]
      m.route = undefined
      return m.way
    }
    if (leg < last && left < 0.6) {
      this.around(m)
      for (const on of STRIDES) {
        const k = Math.min(leg + on, last), far = dist(m, route[k])
        if (on === 1 ? left > 0.2 : far > AHEAD || this.clearWay(m, y, b, angle(m, route[k]), far, wade) < far) continue // the very next one was found open from this one
        m.leg = k
        m.gap = far
        m.gapAt = s.time
        break
      }
    }
    m.wayAt = Math.min(m.wayAt ?? 0, s.time + Math.max(0.03, (m.gap! - 0.3) / 3.2)) // aim again before it gets there and stops
    return route[m.leg!]
  }
  // Where it walks to get at you; undefined: straight on, as its kind does. Stopped by a wall or by the height alone it keeps coming, though it is near enough,
  // and a shooter too close under your stone goes back to where it sees you
  private toward(m: Mob, high: boolean, ranged: boolean): Point | undefined {
    const s = this.sim, j = s.j, d = dist(m, j), far = m.range * (ranged ? 0.81 : 1), shut = this.barred(m, j, !ranged) || s.time < (m.grazed ?? 0)
    if (m.way && this.falling(m)) return m.way // first down, or it would step back onto the rim
    // a shooter's way ends where it sees you with room to spare: at the first glimpse of you it does not stop yet
    if (!shut && d <= far && !(ranged && d > 4 && m.route && s.time - m.routeAt! < 0.6 && m.leg! < m.route.length - 1)) return
    if (!shut) return this.round(m, j)
    if (high && ranged && d < far) {
      const back = step(j, angle(j, m), far)
      if (!this.barred(back, j, false)) return this.round(m, back) ?? back
    }
    const y = this.feet(m), low = this.feet(j)
    if (d < 0.6 && y - low >= APART) { // right above you, on stone that juts out over you: the nearest way down, kept until it is there
      const b = this.girth(m)
      this.bars.length = 0
      for (const o of s.near(m)) this.bars.push(o)
      for (const far of WAYS_DOWN) for (let k = 0; k < 8; k++) {
        const yaw = angle(m, j) + (k * tau) / 8
        if (this.clearWay(m, y, b, yaw, far, false) < far || Math.abs(this.foot - low) >= APART) continue
        m.wayAt = s.time + far * 0.3
        return step(m, yaw, far)
      }
    }
    if (high) this.up = low
    const to = this.round(m, j)
    this.up = -99
    return to ?? { x: j.x, z: j.z }
  }
  // Moves a body aside as far as the world lets it, and says how much was left over
  private nudge(m: Mob, yaw: number, by: number) {
    if (by < 0.001) return 0
    const to = step(m, yaw, by)
    if (!this.walk(m, to)) return by
    const went = dist(m, to)
    m.x = to.x
    m.z = to.z
    return Math.max(0, by - went)
  }
  // Stepped off an edge and not down yet
  private falling(m: Mob) {
    const y = this.feet(m)
    return m.y === undefined && this.sim.footing(m, y) < y - 0.01
  }
  private heavy(m: Mob) {
    return m.boss || !!m.unique || m.name === 'Ironclad' || this.width(m) > 0.45
  }
  private readonly herd: Mob[] = []
  // Bodies make room for each other: the lighter one goes further, a leaping one not at all. You push the light ones aside as you walk and stop at the heavy ones;
  // standing still you are not moved. A roll or a slide passes the light ones, as the fight is built on
  private crowd(dt: number) {
    const s = this.sim, j = s.j, all = this.herd, most = 10 * dt
    all.length = 0
    for (const m of this.mobs) if (m.hp > 0 && !m.boat) all.push(m)
    for (const m of s.packs.idle) if (m.hp > 0) all.push(m)
    for (const m of all) this.settle(m, dt)
    for (let i = 0; i < all.length; i++)
      for (let k = i + 1; k < all.length; k++) {
        const a = all[i], b = all[k], ra = this.width(a), rb = this.width(b), d = dist(a, b), into = ra + rb - d
        if (into < 0.01 || Math.abs(this.feet(a) - this.feet(b)) >= APART) continue
        const yaw = d > 0.01 ? angle(a, b) : (a.index - b.index) * 2.4, go = Math.min(into, most), share = a.dash ? 0 : b.dash ? 1 : (rb * rb) / (ra * ra + rb * rb)
        const left = this.nudge(a, yaw + Math.PI, go * share)
        this.nudge(a, yaw + Math.PI, this.nudge(b, yaw, go * (1 - share) + left))
      }
    const act = s.act?.id
    if (s.sailing || s.dying > 0 || s.glide || s.climb || act === 'vault') return
    for (const m of all) {
      const into = HERO.r + this.width(m) - dist(m, j), big = this.heavy(m), y = this.feet(m)
      if (into < 0.01 || (!big && (this.dodge > 0.045 || act === 'slide')) || s.y > y + (SPECIES[m.name]?.creature ? 0.9 : 1.6) || s.y <= y - APART) continue
      if (s.y < y - STEP && this.falling(m)) continue // it comes down beside you: pushed back it would stay on the rim for good
      const yaw = dist(m, j) > 0.01 ? angle(m, j) : s.facing + Math.PI, go = Math.min(into, most), mine = this.coil || s.speed < 0.2 ? 0 : big ? 1 : 0.4
      const left = this.nudge(m, yaw + Math.PI, go * (1 - mine) + this.budge(yaw, go * mine))
      if (!this.coil) this.budge(yaw, left)
    }
  }
  // The same for you
  private budge(yaw: number, by: number) {
    const s = this.sim, j = s.j
    if (by < 0.001) return 0
    const to = step(j, yaw, by)
    s.confine(to, j)
    const went = dist(j, to)
    j.x = to.x
    j.z = to.z
    return Math.max(0, by - went)
  }
  // Up on a stone it cannot climb: is there ground from which its blow would reach you, or a straight way there from where it stands (you share a deck)?
  private strikeable(m: Mob) {
    const s = this.sim, j = s.j, q = step(j, angle(j, m), Math.min(dist(j, m), (SPECIES[m.name]?.creature && !SPECIES[m.name].slam ? 1.8 : m.range) * 0.95)), h = s.floor(q), b = this.girth(m)
    if (this.feet(j) - h < APART && deepest(s.near(q), q.x, q.z, h, b) < 0.05) return true
    return this.walkable(m, this.feet(m), b, q, 0, false) && Math.abs(this.feet(j) - this.foot) < APART
  }
  /** A temple guardian: a foe with its own hp row, size and name, whose `script` adds moves to its melee (stages at 66% and 33%) */
  startBoss(name: string, p: Point, o: { hp: number; scale: number; tint: number; title: string; level: number; reward: string; script: NonNullable<Mob['script']> }) {
    if (this.mobs.length && !this.pack) return
    this.start(name, 1, p, 'optional', o.reward, o.level)
    const stand = this.mobs[0]
    if (!stand || this.reward !== o.reward) return
    const m = this.foe(name, 0, p, o.level, o.hp, true)
    Object.assign(m, { title: o.title, tint: o.tint, size: o.scale, script: o.script, stage: 1 })
    if (stand.hp < stand.max) m.hp = Math.round(m.max * (stand.hp / stand.max)) // a fight left half-won
    this.seat(m, p)
    this.mobs = [m]
    this.sim.brief(o.title, 3, true)
    return m
  }
  get nearest() {
    const s = this.sim
    return this.live.sort((a, b) => dist(s.j, a) - dist(s.j, b))[0] as Mob | undefined
  }
  get focus(): Mob | undefined {
    return this.lock && this.lockedOn && this.lockedOn.hp > 0 && this.mobs.includes(this.lockedOn) ? this.lockedOn : undefined
  }
  private aimFocus(cycle: boolean) {
    const s = this.sim, j = s.j, current = this.focus
    if (s.sailing || !this.lock) { this.lockedOn = undefined; this.picked = false; return }
    const seen = (m: Mob) => !s.below || !s.blocked(j, m, false)
    if (!current) this.picked = false
    if (!cycle && current && this.picked && dist(j, current) < 25 && seen(current)) return
    const pool = this.foes()
    if (cycle) {
      // a ring that does not reorder as they move, or two foes can swap places for ever
      const ring = [...pool].sort((a, b) => this.mobs.indexOf(a) - this.mobs.indexOf(b)), at = ring.indexOf(current!)
      this.cycles = this.picked ? this.cycles + 1 : 1
      this.lockedOn = at < 0 ? pool[0] : ring[(at + 1) % ring.length]
      this.picked = !!this.lockedOn
      if (this.lockedOn) s.lastLook = s.time - 2
      return
    }
    this.picked = false
    const near = pool[0]
    if (!current || !seen(current) || !near || dist(j, near) < dist(j, current) - 1 || dist(j, current) > FLOW.focusRange + 4) this.lockedOn = near
  }
  // Foes a focus can take, nearest first
  private foes() {
    const s = this.sim, j = s.j
    return this.live.filter((m) => !m.boat && dist(j, m) <= FLOW.focusRange && (!s.below || !s.blocked(j, m, false)))
      .sort((a, b) => dist(j, a) - dist(j, b) || a.index - b.index)
  }
  // Would this mark bite her where she stands when it strikes?
  private covers(h: Hazard) {
    const j = this.sim.j, sh = h.shape
    return !sh ? dist(h, j) <= h.r : sh.kind === 'ring' ? dist(sh, j) <= sh.r : inHazard(sh, j, sh.arm)
  }
  parryWindow(g = this.gear()) {
    return applyHook('parry_window_plus', g, (this.sim.j.weapon === 6 ? .32 : .26) * (1 + g.stats.parryWindow / 100))
  }
  tell(m: Mob): CombatTell | undefined {
    const t = this.sim.time
    if (m.boat) return
    // a shot in the air is cued until it lands, whatever has happened to the shooter since
    const shot = this.volleys.find((v) => v.from === m)
    if (shot) return { kind: 'projectile', left: shot.delay, total: shot.total }
    if (m.hp <= 0) return
    if (m.staggered > 0) return { kind: 'staggered', left: m.staggered, total: 2.1 }
    // a guardian's stagger is an opening, not a Takedown: it gets the word but no `staggered`
    if (m.script && m.stun > 1) return { kind: 'staggered', left: m.stun, total: 2.6 }
    if (m.script || m.rank) {
      const next = this.hazards.filter((h) => h.from === m && h.left > 0 && this.covers(h)).sort((a, b) => a.left - b.left)[0]
      if (next) return { kind: 'dodge', left: next.left, total: next.total }
    }
    if (m.stun <= 0 && m.readUntil && m.readUntil > t) return { kind: 'dodge', left: m.readUntil - t, total: m.readTotal ?? 1 }
    if (m.stun <= 0 && m.dash) {
      const d = m.dash, left = Math.min(d.left, Math.max(.02, (dist(this.sim.j, m) - 1.15) / d.v))
      return m.heavy ? { kind: 'dodge', left, total: d.total, zone: tellZone(m.zone), release: true } : { kind: 'guard', left, total: d.total, zone: tellZone(m.zone), release: true }
    }
    if (m.stun <= 0 && m.wind > 0) {
      const kind = m.heavy ? 'dodge' : isRanged(m) ? 'projectile' : 'guard'
      return { kind, left: m.wind, total: m.windMax ?? m.wind, zone: kind === 'projectile' ? undefined : tellZone(m.zone) }
    }
    if (!m.ward && (m.recoverAt ?? 0) <= t && (m.recoverUntil ?? 0) > t)
      return { kind: 'exposed', left: m.recoverUntil! - t, total: m.recoverAt ? m.recoverUntil! - m.recoverAt : .78 }
  }
  get incoming() {
    const s = this.sim
    let best: { foe: Mob; tell: CombatTell } | undefined, weight = Infinity
    for (const foe of this.mobs) {
      const d = dist(foe, s.j), tell = this.tell(foe)
      if (!tell || tell.kind === 'exposed' || tell.kind === 'staggered' || d > (tell.kind === 'projectile' ? 27 : foe.script ? 20 : 9)) continue
      const value = tell.left + .026 * d - (foe === this.focus ? .13 : 0)
      if (value < weight) { best = { foe, tell }; weight = value }
    }
    return best
  }
  reset() {
    this.tripped.clear()
    this.mobs = []
    this.bodies = []
    this.pending = null
    this.buffered = null
    this.lockedOn = this.counterFoe = undefined
    this.counter = this.strikeDelay = this.dodge = 0
    this.guard = false
    this.guardBreakUntil = this.guardRearmAt = this.guardTapUntil = this.turnReadyAt = 0
    this.strikeCharge = this.tideCharge = 0
    this.lastSlip = -99
    this.evadeFrom = null
    this.zoneHist = []
    this.chainT = 0
    this.whiffUntil = 0
    this.blockT = 0
    this.hitZone = null
    this.blockFx = 0
    this.volleys = []
    this.hazards = []
    this.pack = false
    this.impact = 0
    this.safe = 2.2
    this.charge = 0
    this.strike = 0
    this.kicking = this.bigStrike = false
    this.aimAt = -9
    this.flash = 0
    this.lock = false
    this.slow = 0
    this.shield = 0
    this.procState = newProcState()
    this.last = { parry: -99, dodge: -99, kill: -99, skill: -99, hurt: -99 }
    this.inProc = 0
    this.tickT = 0
    this.delayed = []
    this.stormOver = 0
    this.stormBuff = 0
    this.sunHits = 0
    this.mendAt = 0
    this.coil = null
  }
  // al: area level of the fight (SPEC2 C3); a caller that passes none fights at the journey's current area level
  start(name: string, n: number, p: Point, mode: Encounter, reward = '', al = storyLevel(this.sim.j)) {
    const s = this.sim,
      j = s.j
    // The story takes over from a roaming pack, which walks home; nothing else does
    if (this.mobs.length) {
      if (!this.pack || mode === 'optional') return
      this.mobs = []
      s.packs.released()
    }
    this.al = al
    this.pack = false
    this.mode = mode
    this.reward = reward
    this.at = { x: p.x, z: p.z }
    this.mobs = []
    this.stepId = `${j.mission}:${j.beat}`
    const naval = mode === 'naval' || mode === 'bounty',
      boss = !!bosses[name]
    for (let k = 0; k < n; k++) {
      const id = SQUADS[name]?.[k % SQUADS[name].length] ?? (name === 'Officer' && k > 0 ? (k === 1 ? 'Marksman' : 'Raider') : name)
      const pos = step(
        p,
        (k / Math.max(1, n)) * Math.PI * 2 + (s.below ? 0.5 : 1.1),
        naval ? 14 : n > 1 ? 3.6 : dist(j, p) < 3 ? 3 : 0,
      )
      const m = this.foe(id, k, pos, al, undefined, boss)
      if (!naval) this.seat(m, p)
      if (naval) {
        m.max = m.hp = this.reward.startsWith('hunt_') ? 170 : mode === 'bounty' ? 340 : (campaign[j.mission]?.act || 1) === 4 ? 290 : 145
        Object.assign(m, { boat: true, range: 48, power: 15, interval: 4.7 }) // naval foes keep their live numbers
        this.berth(m)
      }
      this.mobs.push(m)
    }
    // A fight left half-won comes back with the survivors at the hp they had; the dead stay dead
    const rec = j.fights?.[this.fightKey]
    if (rec?.length === n)
      rec.forEach((f, k) => {
        this.mobs[k].hp = f > 0 ? Math.max(1, Math.round(this.mobs[k].max * f)) : 0
      })
    j.pin = null
    this.safe = 0.85
    this.outOfDanger = 0
    this.lock = !naval
    s.brief(
      naval
        ? 'Sea encounter · ' + (j.aboard >= 4 ? 'hold ' + s.key('sunburst') + ' port  /  ' + s.key('call') + ' starboard to lay the guns' : s.key('tidecall') + '  Wave strike')
        : typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
          ? name // the touch buttons speak for themselves
          : `${name} · Click to strike · ${s.key('dodge')}  Dodge`,
      3.8,
    )
    sound.play('hurt')
  }
  // One foe at a level, not yet in the fight. base: a unique's own hp row, scaled as a boss's
  foe(id: string, k: number, p: Point, al: number, base?: number, boss = false): Mob {
    const j = this.sim.j,
      [hp, power, range, interval] = enemies[id] ?? [bosses[id] || 210, 19, 3.15, 2.38]
    // Lead C3/H6: story ALs scale by the mission's player-level ratio (storyFoeScale, AL1 = the live stats), endgame ALs by §5.2.
    const kind = foeKind(id, boss),
      lord = boss || !!base,
      story = al <= STORY_AL ? storyFoeScale(al) : null,
      max = story ? Math.round((base ?? hp) * (lord ? story.bossHp : story.hp)) : foeHp(base ?? hp, lord ? 'boss' : kind, al),
      brain = brainOf(id, boss, j.settings.difficulty === 'Story'),
      run = this.run,
      omen = run ? omenFx(run) : { hp: 1, power: 1 },
      life = Math.round(max * omen.hp)
    return {
      x: p.x, z: p.z,
      index: ++this.serial,
      name: id,
      hp: life,
      max: life,
      range,
      power: Math.round((story ? Math.round(power * story.power) : foePower(power, al, kind)) * omen.power),
      timer: 1.22 + k * 0.39,
      interval,
      boss,
      boat: false,
      yaw: angle(p, j),
      hurt: 0,
      wind: 0,
      action: 0,
      speed: 0,
      stun: 0,
      dead: 0,
      phase: 1,
      intent: 0,
      heavy: false,
      poise: 0,
      staggered: 0,
      swings: 0,
      zone: 'top',
      seen: null,
      guard: null,
      reactT: brain.react,
      brain,
      feinted: false,
      slot: k,
      lurk: SPECIES[id]?.ambush ? 6 : 0,
    }
  }
  /** 0.25: makes a foe a roaming one of a level and, for a rank, gives it its affixes and, for a unique, its name and look */
  promote(m: Mob, level: number, rank?: Rank, affixes: AffixId[] = [], unique?: Unique) {
    m.level = level
    m.rank = rank
    const r = rowOf(m)
    m.max = m.hp = Math.round(m.max * r.hp)
    m.power = Math.round(m.power * r.power)
    if (!rank) return
    m.traits = affixes
    m.unique = unique
    m.title = unique?.name ?? (affixes.length ? `${AFFIXES[affixes[0]].name} ${m.name}` : m.name)
    m.tint = unique?.tint ?? (rank === 'champion' ? 0xa9c8ff : 0xffd98a)
    m.size = unique?.scale ?? (rank === 'leader' ? 1.14 : 1.05)
    m.moveT = 3.5
    m.castT = 3
  }
  /** 0.25: a roaming pack steps into the fight as it stands, or joins a pack fight that has room for it */
  // --- 0.26 charms, traps and the sea hit through here (satchel.ts, props.ts, deep.ts); the SPELLS track owns this block ---
  /** Foes that vines or a trap hold where they were caught, and foes on fire (`next`: seconds to the next tick) */
  held: { m: Mob; x: number; z: number; left: number }[] = []
  burning: { m: Mob; left: number; next: number }[] = []
  /** Every foe within r of a point takes `power` x the hero's weapon hit; returns how many were touched. Seconds: stun (elites half, bosses a
   * stagger), root (cannot move, can still strike), burn (0.3 of a hit a second). knock 0 marks a tick: no poise, procs or riposte. max: nearest first */
  blast(at: Point, r: number, power: number, o: { stun?: number; root?: number; burn?: number; knock?: number; max?: number } = {}): number {
    const s = this.sim, d = dist(s.j, at)
    if (s.packs.idle.some((m) => dist(m, at) < r)) s.packs.rouse(d + r, d > r ? Math.abs(delta(s.facing, angle(s.j, at))) + Math.asin(r / d) : Math.PI)
    const foes = this.live.filter((m) => dist(m, at) < r + (m.boat ? 3 : 0.5)).sort((a, b) => dist(a, at) - dist(b, at)).slice(0, o.max)
    for (const m of foes) this.smite(m, power, at, o)
    return foes.length
  }
  /** One foe takes `power` x a good hit: weapon, level, gear and crit as a strike has them. A hull takes it by the ship's guns, or a high level would sink it at a touch */
  smite(m: Mob, power: number, from: Point, o: { stun?: number; root?: number; burn?: number; knock?: number } = {}) {
    if (m.hp <= 0 || this.under(m)) return
    const { j } = this.sim, S = this.gear(m).stats, tick = o.knock === 0,
      chance = Math.min(60, S.skillCrit + 0.5 * S.critChance),
      crit = chance > 0 && this.rng() * 100 < chance,
      n = (m.boat ? 50 + 14 * j.ship.tiers[2] : weaponPower(j.equipped.weapon, j.weapon) * (1 + 0.075 * (j.level - 1))) * power *
        (1 + S.dmgInc / 100) * (1 + S.dmgMore / 100) * (1 + S.skillDmg / 100) * (crit ? 1.5 + S.critDamage / 100 : 1)
    if (tick) this.inProc++
    this.blowCrit = crit
    try {
      if (power > 0) this.hit(m, n, o.knock ?? 2, angle(from, m), true, tick ? -11 : 0) // -11 takes back the poise every hit adds
      if (crit) this.event('crit', n, m)
    } finally {
      this.blowCrit = false
      if (tick) this.inProc--
    }
    if (m.hp <= 0) return
    if (o.stun) {
      const kind = kindOf(m), hold = kind === 'boss' ? Math.min(0.9, o.stun) : kind === 'elite' || m.boat ? o.stun / 2 : o.stun
      m.stun = Math.max(m.stun, hold)
      if (!m.boat) m.staggered = Math.max(m.staggered, hold)
      m.wind = 0
    }
    if (o.root && !m.boat) {
      const h = this.held.find((q) => q.m === m)
      if (h) h.left = Math.max(h.left, o.root)
      else this.held.push({ m, x: m.x, z: m.z, left: o.root })
    }
    if (o.burn) {
      const b = this.burning.find((q) => q.m === m)
      if (b) b.left = Math.max(b.left, o.burn)
      else this.burning.push({ m, left: o.burn, next: 0.5 })
    }
  }
  /** What outlasts a blast (satchel.update calls it each tick): the held stay put, the burning take their ticks */
  linger(dt: number) {
    const on = (m: Mob) => m.hp > 0 && this.mobs.includes(m)
    if (this.held.length)
      this.held = this.held.filter((h) => {
        if ((h.left -= dt) <= 0 || !on(h.m)) return false
        Object.assign(h.m, { x: h.x, z: h.z, dash: undefined, vx: 0, vz: 0, kx: 0, kz: 0, hop: undefined }) // it strains a few centimetres a tick and is pulled back
        return true
      })
    if (this.burning.length)
      this.burning = this.burning.filter((b) => {
        if (!on(b.m)) return false
        if ((b.next -= dt) <= 0) {
          b.next += 0.5
          this.smite(b.m, 0.15, b.m, { knock: 0 })
        }
        return (b.left -= dt) > 0
      })
  }
  // --- end of the charms block ---
  engage(foes: Mob[], p: Point, name: string) {
    const s = this.sim, live = this.live.length
    if (!foes.length || (this.mobs.length && (!this.pack || live + foes.length > PACK_MAX))) return false
    if (!this.mobs.length) {
      this.pack = true
      this.al = Math.max(...foes.map((m) => m.level ?? 1))
      this.mode = 'optional'
      this.reward = ''
      this.at = { x: p.x, z: p.z }
      this.stepId = 'pack'
      this.safe = Math.max(this.safe, 0.3)
      this.lock = true
    }
    foes.forEach((m, k) => {
      m.timer = 0.7 + k * 0.45
      m.goal = undefined
      if (m.lurk > 0) m.lurk = 0
    })
    this.mobs.push(...foes)
    this.outOfDanger = 0
    const lead = foes[0], tags = (lead.traits ?? []).map((id) => AFFIXES[id].name).join(' · ')
    s.brief(`${name} · Level ${lead.level}${tags ? ` · ${tags}` : ''}`, 2.6)
    sound.play('hurt')
    return true
  }
  /** A blast announced on the floor. extra.kind makes it a delve shape: it bites by that outline for `share` of your max health,
   *  stays for extra.hold, and with extra.foe catches foes too. m: who is blamed (a trap or a rite passes a name and power 0) */
  mark(p: Point, r: number, left: number, m: Pick<Mob, 'name' | 'title' | 'power'>, color: number, share = 1.3, extra?: Partial<Shape>) {
    const shape: Shape | undefined = extra?.kind ? { ...extra, kind: extra.kind, x: p.x, z: p.z, r, arm: left, share } : undefined
    this.hazards.push({ x: p.x, z: p.z, r, left, total: left, power: shape ? maxHp(this.sim.j) * share : m.power * share, color, by: m.title ?? m.name, shape, from: m })
  }
  private blasts(dt: number) {
    const s = this.sim, all = this.hazards
    for (const h of all) h.left -= dt
    // a ring is gone once it fills, a shape once it has had its say
    this.hazards = all.filter((h) => (h.shape ? !spent(h.shape, h.total - h.left) : h.left > 0))
    for (const h of all) {
      const shape = h.shape
      if (h.left > 0) continue
      if (!h.burst) {
        h.burst = true
        s.pulse('burst', !shape || shape.kind === 'circle' || shape.kind === 'pool' ? h.r : 2, h, h.color)
        sound.play('burst')
      }
      // a long frame must not step over an instant strike
      const t = h.total - h.left, at = shape ? Math.min(t, shape.arm + lasts(shape)) : t,
        next = (h.next ??= new Map()), again = shape?.kind === 'pool' ? TICK : shape?.kind === 'beam' ? 1 : Infinity,
        caught = (b: Point, lift: number) => {
          if (t < (next.get(b) ?? 0) || !(shape ? inHazard(shape, b, at, lift) : dist(b, h) <= h.r)) return false
          next.set(b, t + again)
          return true
        }
      if (shape?.foe)
        for (const f of this.live)
          if ((f !== h.from || dist(f, h) > 0.1) && caught(f, 0)) this.hit(f, f.boss ? 30 : 46, 0, angle(h, f), true, 0, false)
      if (s.air > 0.35 || s.sailing || !caught(s.j, s.air)) continue
      if (this.dodge > 0.045) { this.slip(); continue }
      this.damage(h.power)
      this.lastHitBy = h.by
      if (s.paused || s.dying > 0) return
    }
  }
  private has(m: Mob, id: AffixId) {
    return !!m.traits?.includes(id)
  }
  // The warlord of a pack still stands: its followers fight harder
  private led(m: Mob) {
    return !!m.level && this.mobs.some((o) => o !== m && o.hp > 0 && this.has(o, 'warlord'))
  }
  // Affix casts and signature moves of a ranked foe. True while it stands still for one
  private signature(m: Mob, d: number, dt: number) {
    if (m.script) {
      const stage = phaseOf(m.hp / m.max)
      if (stage > m.stage!) {
        m.stage = stage
        m.stun = 0.6
        this.sim.pulse('burst', 5, m, fire)
        this.sim.brief(`${m.title} · ${stage === 2 ? 'Second wind' : 'Last stand'}`)
      }
      return !!m.script(m, stage, dt)
    }
    if (!m.rank) return false
    const s = this.sim, j = s.j
    if ((m.castT = (m.castT ?? 3) - dt) <= 0 && d < 20) {
      m.castT = 5.5
      if (this.has(m, 'firebrand')) this.mark(j, 2.6, 1.15, m, fire, 1)
      if (this.has(m, 'stormcaller')) this.mark(m, 4.4, 1.35, m, 0x8fb8ff, 1.2)
    }
    if ((m.root ?? 0) > 0) {
      m.root! -= dt
      m.yaw += delta(m.yaw, angle(m, j)) * clamp(dt * 4)
      return true
    }
    const q = m.unique
    if (!q || m.wind > 0 || m.dash) return false
    // Calls its crew at two thirds and at one third of its life
    if (q.adds && m.hp < (m.max * (2 - (m.calls ?? 0))) / 3) {
      m.calls = (m.calls ?? 0) + 1
      for (let k = 0; k < 2 && this.live.length < PACK_MAX; k++) {
        const at = step(m, m.yaw + (k ? 2 : -2), 3), level = Math.max(1, m.level! - 1), add = this.foe(q.adds, k, s.below || s.floor(at) > 0.2 ? at : m, level)
        this.seat(add, m)
        this.promote(add, level)
        this.mobs.push(add)
        s.pulse('burst', 1.6, add, m.tint)
      }
      s.brief(`${q.name} calls for help`, 1.6)
      return false
    }
    if ((m.moveT = (m.moveT ?? 3.5) - dt) > 0 || d > 18) return false
    const moves = q.moves.filter((v) => v !== 'call'), move = moves[(m.moveN = (m.moveN ?? -1) + 1) % moves.length]
    m.moveT = 6.5
    if (move === 'slam') {
      m.root = 1.2
      this.mark(m, 5.2, 1.2, m, fire, 1.6)
      this.later(1.2, () => { m.action = 1 })
    } else if (move === 'barrage') {
      m.root = 0.9
      for (let k = 0; k < 3; k++) this.mark(k ? step(j, s.facing + (k - 1.5) * 2.6, 3.4) : j, 2.5, 1.05 + k * 0.4, m, fire, 1.1)
    } else if (move === 'charge') {
      m.root = 0.85
      m.readTotal = m.root
      m.readUntil = s.time + m.root
      sound.play('tell')
      s.pulse('burst', 1.8, m, m.tint)
      this.later(0.85, () => {
        if (m.hp <= 0 || m.stun > 0 || !this.mobs.includes(m)) return
        const run = Math.min(14, dist(m, j) + 2), v = 17
        m.heavy = true
        m.dash = { dir: angle(m, j), left: run / v, total: run / v, v }
      })
    } else {
      s.pulse('burst', 2.2, m, 0xb9b2a6)
      const to = step(j, s.facing + Math.PI, 2.4)
      if (s.below ? s.shove(m, to) : s.floor(to) > 0.2 && this.fits(to, j, m) && !this.barred(j, to, true)) Object.assign(m, { x: to.x, z: to.z, yaw: angle(to, j), on: undefined })
      m.timer = 0.55 // the wind-up that follows is the warning
    }
    return !!m.root
  }
  // Attack-timer rate from the strongest living aura that reaches m (a drummer's '*', a handler's dogs), never its own
  aura(m: Mob) {
    let r = 1
    for (const o of this.mobs) {
      const a = SPECIES[o.name]?.aura
      if (a && o !== m && o.hp > 0 && (a.to === '*' || a.to === m.name) && dist(o, m) < a.radius) r = Math.max(r, a.rate)
    }
    if (this.has(m, 'swift')) r *= 1.25
    if (this.led(m)) r = Math.max(r, 1.25)
    return r
  }
  // the three camps of one beat share a stepId, so the foe name keeps their records apart
  get fightKey() {
    return this.reward || `${this.stepId}:${this.mobs[0]?.name ?? ''}`
  }
  // Keeps each foe's hp fraction (0 = dead) in the journey, so leaving, dying or reloading does not heal or respawn them
  note() {
    const j = this.sim.j
    if (!this.mobs.length || this.pack) return
    ;(j.fights ??= {})[this.fightKey] = this.mobs.map((m) => (m.hp <= 0 ? 0 : Math.max(0.01, m.hp / m.max)))
  }
  // A perfect dodge: the swing found nothing and the tide hands you the opening
  slip(source?: Mob) {
    const s = this.sim,
      j = s.j
    if (s.time - this.lastSlip < .34) return
    this.lastSlip = s.time
    this.stormGain(8)
    this.slow = Math.max(this.slow, .45)
    if (this.counter < 1.6) { this.counter = 1.6; this.counterFoe = source && dist(j, source) < 6 ? source : undefined }
    if (source && !source.boat) source.recoverUntil = Math.max(source.recoverUntil ?? 0, s.time + .78)
    j.stamina = Math.min(maxStamina(j), j.stamina + applyHook('slip_stamina', this.gear(), 14))
    s.pulse('spark', 1.4, j, sea)
    if (s.field) s.field.dodges++
    sound.play('evade')
    s.brief('Tide Slip · Perfect dodge', 1.2)
  }
  canGrapple() {
    // you board a ship that cannot stop you: a thinned crew, a sinking hull or struck colours
    return !!this.sim.water.guns.alongside()
  }
  grapple() {
    const s = this.sim,
      j = s.j,
      m = s.water.guns.alongside()
    if (!m) return
    const type = has(j, 'ship_caravel') ? 4 : 3
    m.claimed = true
    // from a bigger deck she is a prize for the crew to bring in: you keep the ship you stand on
    if (!s.sailing || vessels[type].hull > vessels[j.aboard].hull) {
      if (vessels[type].hull > vessels[j.ship.type].hull) j.ship.type = type
      s.board(type, m, m.yaw)
    }
    if (j.tidePath.includes(16)) {
      j.hp = maxHp(j)
      // tide_grapple_pulse (lead H15): the heal also pulses the tide pulse's hit (18, the tidePath 12 parry pulse) at the other foes
      const g = this.gear()
      if (hookActive('tide_grapple_pulse', g)) for (const o of this.live) if (o !== m) this.hit(o, applyHook('tide_grapple_pulse', g, 18) * (1 + this.gear(o).stats.skillDmg / 100), 0, 0, true)
    }
    this.hit(m, m.max, 0, 0, true)
    s.brief('Vessel claimed · Crew joined you')
    s.water.guns.prize(m)
    s.water.gain('gunnery', 30)
    j.ship.crew = Math.min(30, j.ship.crew + 4)
  }
  // A slide goes through the legs of whoever is in the way
  readonly tripped = new Set<Mob>() // one slide takes a body's legs once
  trip() {
    const s = this.sim
    for (const m of [...this.live]) if (!m.boat && !m.boss && m.name !== 'Ironclad' && m.staggered <= 0 && !this.tripped.has(m) && dist(m, s.j) < 1.15 && !this.barred(s.j, m, true)) {
      this.tripped.add(m)
      m.hitZone = 'low'
      this.smite(m, 0.3, s.j, { knock: 3 })
      if (m.hp > 0) { // the elite stumble, they do not go down
        m.stun = Math.max(m.stun, m.rank ? 0.6 : 1.25); m.wind = 0
        if (!m.rank) m.staggered = Math.max(m.staggered, 1.25)
      }
      s.link('Sweep')
    }
  }
  stormGain(n: number) {
    const j = this.sim.j,
      g = this.gear()
    this.addStorm(applyHook('storm_double', g, n * (j.tidePath.includes(11) ? 1.25 : 1) * (1 + g.stats.stormGain / 100)))
  }
  damage(n: number, source?: Mob) {
    const s = this.sim,
      j = s.j
    if (this.safe > 0 || s.paused || s.dying > 0) return
    this.lastHitBy = source?.name ?? ''
    const g = this.gear(),
      S = g.stats
    const frontal = !source || Math.abs(delta(s.facing, angle(j, source))) < 1.44
    // Foot melee from a melee mob is directional; environment, naval and ranged keep the old rules
    const melee = !!source && !source.boat && !s.sailing && !isRanged(source)
    const cov = melee ? coverage(source!.zone, this.guardZone) : 1
    if (source && !source.boat && !source.heavy && frontal && this.guard && s.time - this.guardAt < this.parryWindow(g) && (!melee || cov === 1)) {
      if (s.field) s.field.parries++
      source.stun = 2.1
      source.staggered = 2.1
      source.wind = 0
      source.dash = undefined
      source.guard = null
      source.timer = Math.max(source.timer, .45)
      source.poise = Math.min(source.boss || source.unique ? 100 : 60, source.poise + 35 * (1 + S.poiseDmg / 100))
      this.counter = 2.4
      this.counterFoe = source && dist(j, source) < 6 ? source : undefined
      if (!s.input.holding('guard')) { this.guardTapUntil = s.time; this.guard = false }
      this.parryFlash = 1
      this.impact = 0.095
      this.slow = 0.32
      s.shake = Math.max(s.shake, 0.24)
      j.stamina = Math.min(maxStamina(j), j.stamina + 18)
      this.stormGain(10)
      this.safe = 0.42
      s.pulse('spark', 2.2, j, sun)
      this.heroFloat('block', 0, 'Parried')
      sound.play('parry')
      s.brief('Perfect Parry · Riposte ready', 1.5)
      if (j.tidePath.includes(12)) {
        const head = ownsNode(j, 44) // Thunderhead
        for (const m of this.live) {
          this.hit(m, 18 * (head ? 1.4 : 1) * (1 + this.gear(m).stats.skillDmg / 100), 0, 0, true)
          if (head) m.stun = Math.max(m.stun, 0.6)
        }
      }
      this.last.parry = s.time
      this.event('parry', 0, source)
      return
    }
    const modifier = s.settings.difficulty === 'Story' ? 0.5 : s.settings.difficulty === 'Hard' ? 1.5 : 1
    // Half block: a partial cover, or a mismatched guard on Story. A mismatched guard otherwise takes full damage
    const block = this.guard && frontal && !source?.boat && (!melee || cov > 0 || s.settings.difficulty === 'Story')
    const half = melee && cov < 1
    // Gear (SPEC2 §4, H13, M4): blockMit on a block, dmgRed and (on land) armour always, block_full included, then one floor of 0.4 after all
    // of them. S.armor is the total with armorInc already in it (stats.ts)
    const armour = s.sailing ? 0 : armorReduction(S.armor, source?.level ?? this.al)
    const mit = Math.max(0.4, (block ? applyHook('block_full', g, (1 - S.blockMit / 100) * (1 - S.dmgRed / 100)) : 1 - S.dmgRed / 100) * (1 - armour))
    const amount = n * modifier * (this.shield > 0 ? .25 : block ? half ? HALF_MULT : source?.heavy ? .72 : .34 : 1) * mit
    if (block && !s.sailing) {
      j.stamina = Math.max(0, j.stamina - (half ? HALF_STAMINA : source?.heavy ? 25 : 13)); s.staminaTime = s.time
      if (!j.stamina) {
        this.guardAt = -5; this.guardTapUntil = 0; this.guard = false; this.guardBreakUntil = s.time + FLOW.guardBreak
        s.brief('Guard broken · recover stamina', 1.45)
      }
    }
    if (block && half) s.brief('Half block', 1)
    if (s.field && !block) s.field.taken++
    // A swing from the attacker's left lands on the defender's right
    this.hitZone = melee ? MIRROR[source!.zone] : null // a ranged or world hit must not replay the last blade's side
    if (block) this.blockFx = 0.35
    if (!block) { this.pending = this.buffered = null; this.zoneHist = [] }
    const hp0 = j.hp
    if (s.sailing) {
      // the last hunt's guns go through a braced deck: cover helps there, but it does not halve them
      j.hull -= Math.max(1, amount * (s.input.holding('jump') ? (s.water.huntTier > 2 ? 0.75 : 0.45) : 1))
      if (j.hull <= 0) {
        j.hull = 0
        // The hull goes down where it floated and stays as a wreck; nothing is left moored
        s.wrecks.push({ x: j.x, z: j.z, yaw: s.boatYaw, name: 'Vessel', index: 900 + s.wrecks.length, boss: false, boat: true, max: vessels[j.aboard].hull, knockDir: 0, t0: s.time, type: j.aboard, keep: true })
        if (s.wrecks.length > 4) s.wrecks.shift()
        s.leave()
        j.moored = null
        s.brief('Vessel lost · Call another from the water')
        if (s.field?.mode === 'broadside') s.field.fail('Your hull gave way. Try bracing through the rival’s next volley.')
        s.water.guns.beaten()
      }
    } else j.hp = Math.max(0, j.hp - amount)
    if (block && !s.sailing) this.heroFloat('block', amount, 'Blocked')
    else this.heroFloat('hurt', amount)
    this.safe = 0.41
    this.outOfDanger = 0
    this.flash = block ? .075 : .31
    s.shake = Math.max(s.shake, block ? .11 : .22)
    if (block) {
      this.impact = Math.max(this.impact, .028)
      s.pulse('spark', 1.1, j, 0xffd59d)
      sound.play('clash')
    } else { s.pulse('hurt', 0.9, j, fire); sound.play('hurt') }
    if (!j.hp && s.time - this.unbrokenAt >= 60 && this.wears('m_unbroken')) {
      this.unbrokenAt = s.time
      j.hp = 1
      this.heal(maxHp(j) * 0.2, S)
      s.brief('The Unbroken Shore holds', 1.5)
    }
    if (!j.hp) { s.die(); return }
    if (s.sailing || amount <= 0) return
    this.last.hurt = s.time
    if (source?.traits) {
      if (source.hp > 0 && this.has(source, 'leech')) {
        source.hp = Math.min(source.max, source.hp + source.max * (block ? 0.02 : 0.06))
        s.pulse('spark', 1.2, source, 0xd8405a)
      }
      if (this.has(source, 'draining') && !block) {
        j.stamina = Math.max(0, j.stamina - 22)
        j.spirit = Math.max(0, j.spirit - 12)
        s.staminaTime = s.time
      }
    }
    if (block) this.event('block', 0, source)
    this.event('hurt', 0, source)
    // Thorns: flat damage back to a foe that hits you in melee; it fires no events and no life on hit
    if (melee && S.thorns > 0) {
      this.inProc++
      try { this.hit(source!, S.thorns, 0, 0, true) } finally { this.inProc-- }
    }
    const max = maxHp(j)
    if (hp0 >= max * 0.35 && j.hp < max * 0.35) this.event('lowLife')
  }
  // Knockback slides out as momentum. A wall stops it (a hard enough knock staggers), water just holds, and a body in the way takes some
  private coast(m: Mob, dt: number) {
    const s = this.sim, kx = m.kx ?? 0, kz = m.kz ?? 0, v = Math.hypot(kx, kz), k = Math.exp(-KNOCK_DRAG * dt), go = (1 - k) / KNOCK_DRAG,
      to = { x: m.x + kx * go, z: m.z + kz * go }, want = { x: to.x, z: to.z }, ok = this.walk(m, to)
    // a temple's wall refuses the step; a trunk or a house pushes it back out
    const wall = ok ? dist(want, to) > 0.5 * v * go : s.below
    if (ok) Object.assign(m, to)
    m.kx = ok ? kx * k : 0
    m.kz = ok ? kz * k : 0
    if (wall && WALL_SLAM && v > 5.5 && !m.boss && !m.unique && m.stun < 0.9) {
      m.stun = m.staggered = 0.9
      m.slam = s.time + 0.9 // drawn standing, not knocked down
      m.hurt = 0.26
      m.wind = 0
      m.kx = -kx * 0.2
      m.kz = -kz * 0.2
      s.pulse('burst', 1.2, m, 0xb9a98c)
      s.shake = Math.max(s.shake, 0.14)
      s.brief('Wall slam', 0.9)
    } else if (v > 4) {
      for (const o of this.mobs) {
        if (o === m || o.hp <= 0 || o.boat || o.kx || o.kz || dist(o, m) >= 0.9 || (o.x - m.x) * kx + (o.z - m.z) * kz <= 0) continue
        o.kx = kx * 0.55
        o.kz = kz * 0.55
        if (!o.boss && !o.unique && o.name !== 'Ironclad') { o.stun = Math.max(o.stun, 0.4); o.hurt = 0.2 }
        m.kx *= 0.4
        m.kz *= 0.4
        break
      }
    }
    if (Math.hypot(m.kx ?? 0, m.kz ?? 0) < 0.05) m.kx = m.kz = 0
  }
  // A person on foot moves with weight: closes in, circles while it waits its turn, gives ground after its own swing and keeps out of its friends' way.
  // No dice: the sides change on a clock of each foe's own
  private footwork(m: Mob, d: number, range: number, speed: number, rate: number, winding: number, dt: number) {
    const s = this.sim, j = s.j, st = STYLE[m.name] ?? (m.boss ? CAPTAIN : PLAIN),
      ux = (j.x - m.x) / Math.max(0.01, d), uz = (j.z - m.z) / Math.max(0.01, d), side = (Math.floor((s.time + m.index * 1.7) / 2.9) + m.index) & 1 ? 1 : -1
    let along = 0, across = 0
    if (m.action > 0.45 && st.retreat > 0.3) m.giveUntil = s.time + 0.42 * st.retreat + 0.1
    if (d > range) {
      along = speed
      if (winding > 0) across = speed * 0.55 * (m.index % 2 ? -1 : 1)
    } else {
      if (s.time < (m.giveUntil ?? 0)) along = -1.6 * rate
      else if (d < 1.05) along = -1.5 * rate
      if (winding > 0 || m.timer > 0.6) across = st.circle * side * rate
    }
    // the tangent (-uz, ux) is the foe's own right hand
    let gx = ux * along - uz * across, gz = uz * along + ux * across
    for (const o of this.mobs) {
      if (o === m || o.hp <= 0 || o.boat) continue
      const g = dist(o, m)
      if (g >= 1.6 || g < 0.001) continue
      gx += ((m.x - o.x) / g) * (1.6 - g) * 1.5
      gz += ((m.z - o.z) / g) * (1.6 - g) * 1.5
    }
    const fast = Math.hypot(gx, gz), cap = fast > speed ? speed / fast : 1,
      dx = gx * cap - (m.vx ?? 0), dz = gz * cap - (m.vz ?? 0), need = Math.hypot(dx, dz), push = need > st.accel * dt ? (st.accel * dt) / need : 1
    let vx = (m.vx ?? 0) + dx * push, vz = (m.vz ?? 0) + dz * push
    if (fast < 0.05 && Math.hypot(vx, vz) < 0.05) vx = vz = 0 // it wants to stand: a first small step at 240 Hz is no less than that
    const to = { x: m.x + vx * dt, z: m.z + vz * dt }, near = dist(to, j)
    if (near < 0.8 && near > 0.001) {
      to.x = j.x + ((to.x - j.x) * 0.8) / near
      to.z = j.z + ((to.z - j.z) * 0.8) / near
    }
    for (const a of this.mobs)
      if (m !== a && a.hp > 0) {
        const sep = dist(a, to)
        if (sep > 0 && sep < 1.07) {
          to.x += (to.x - a.x) * (1.07 - sep) * 0.5
          to.z += (to.z - a.z) * (1.07 - sep) * 0.5
        }
      }
    if (this.walk(m, to)) Object.assign(m, to)
    else {
      vx *= -0.2
      vz *= -0.2
    }
    m.vx = vx
    m.vz = vz
    m.speed = Math.hypot(vx, vz)
  }
  // Front kick: little damage, but it opens a guard and throws a guarding foe, or one met at a run, off its feet
  private kick() {
    const s = this.sim, j = s.j, story = j.settings.difficulty === 'Story'
    if (s.sailing || s.swimming || s.glide || s.climb || s.air > 0.3 || this.strike > 0 || this.pending || this.dodge > 0.03) return
    if (s.act?.id === 'boot' || s.act?.id === 'vault' || s.act?.id === 'plunge') return // those carry the body: a kick would strand it
    if (!story && j.stamina < KICK_STAMINA) return
    if (!story) j.stamina -= KICK_STAMINA
    s.staminaTime = s.time
    const near = this.live.filter((m) => !m.boat && dist(m, j) < 2.8 && Math.abs(delta(s.facing, angle(j, m))) < (this.lock ? 1.75 : 1.1)).sort((u, v) => (dist(u, j) - (u === this.focus ? .5 : 0)) - (dist(v, j) - (v === this.focus ? .5 : 0)))[0]
    if (near) {
      s.facing = angle(j, near)
      // the boot reaches under a metre: step in through the chamber
      const lunge = Math.min(1.2, dist(j, near) - 0.95), spot = lunge > 0 && s.lungeSpot(step(j, s.facing, lunge))
      if (spot) { s.slideTo(j, KICK_DUR * KICK_AT); j.x = spot.x; j.z = spot.z }
    }
    this.strikeDelay = Math.max(this.strikeDelay, KICK_DUR * 0.8)
    this.buffered = null
    this.kicking = true
    s.begin('boot', KICK_DUR, 1, 'Kick')
  }
  private kickLands() {
    const s = this.sim, j = s.j
    for (const m of [...this.live]) {
      if (m.boat || dist(m, j) > 1.5 || Math.abs(delta(s.facing, angle(j, m))) > 1 || this.barred(j, m, true)) continue
      const guarding = !!m.guard && m.wind <= 0 && m.stun <= 0 && m.staggered <= 0
      m.guard = null
      m.hitZone = 'thrust'
      // just kicked, or too big to fell: the kick only rocks it, and builds no stagger (-12 takes back the poise; -11 means burning)
      const big = m.boss || m.unique || m.name === 'Ironclad', rocked = big || s.time < (m.kickImmune ?? 0)
      this.hit(m, 8, rocked ? 4 : 9, angle(j, m), false, rocked ? -12 : 0) // a knock of 9 would stun on its own
      m.kickImmune = s.time + 5.45
      if (!rocked && m.hp > 0 && (guarding || s.speed > 5.2)) {
        m.stun = m.staggered = Math.max(m.stun, 1.45)
        m.wind = 0
      }
    }
  }
  // Leave the killing blow's body on the ground; the oldest held one sinks out when the cap is reached
  bury(m: Mob, knockDir: number, knock = 0) {
    const t = this.sim.time,
      held = this.bodies.filter((b) => t - b.t0 < bodyHold(b))
    if (held.length >= this.bodyCap) this.sinkOut(held[0])
    // Bodies lie about 1.8 m long: a new one is shoved clear of a lying neighbour so two never overlap
    let x = m.x,
      z = m.z
    if (!m.boat)
      for (const o of held) {
        const dx = x - o.x,
          dz = z - o.z,
          d = Math.hypot(dx, dz)
        if (!o.boat && d < 1.5) {
          const a = d > 0.01 ? Math.atan2(dz, dx) : m.index
          x = o.x + Math.cos(a) * 1.5
          z = o.z + Math.sin(a) * 1.5
        }
      }
    // A foe of the open world is thrown by the blow that kills it, fodder the farthest. An animal keeps the momentum of a heavy blow anywhere
    // The blow's own travel is slid out from where it stood, so the body never jumps on the frame it dies
    const beast = !!SPECIES[m.name]?.creature || isCritter(m.name)
    const knocked = m.boat ? 0 : Math.hypot(m.kx ?? 0, m.kz ?? 0) / KNOCK_DRAG
    const thrown = m.boat || (!this.sim.living && !beast) ? 0 : (!this.sim.living ? 0.5 : isFodder(m) ? 3 : m.rank ? 0.6 : 1) * (beast && knock > 4 ? 1.8 : 1)
    const fling = thrown + knocked || undefined
    this.bodies.push({ x, z, yaw: m.yaw, name: m.name, index: m.index, boss: m.boss, boat: m.boat, max: m.max, hitZone: m.hitZone, knockDir, t0: t, tint: m.tint, size: m.size, fling, y: m.y, on: m.on, force: (knock > 4 ? 3.8 : 3) * (m.boss ? 0.7 : 1) }) // m/s: how hard it drops
  }
  // What a foe on foot carried besides gear: food and, for keys 1-4, charms. A leader always has one
  private spoils(m: Mob) {
    const { j, life } = this.sim, give = (id: keyof typeof items) => {
      add(j.inventory, id)
      life.say(items[id].name, 1, undefined, id)
    }
    if (this.rng() < FOOD_CHANCE) give(FOOD[Math.floor(this.rng() * FOOD.length)])
    if (this.rng() < rowOf(m).charm) give(CHARM_IDS[Math.floor(this.rng() * CHARM_IDS.length)])
  }
  // A sunk hull spills its hold where it went down (r01): a piece of gear 80% of the time with +80% magic find, a gem 20%, a forge orb 18%.
  // Sailing within 16 m takes it
  private plunder(m: Mob, magicFind: number) {
    const { j } = this.sim, level = m.level ?? this.al
    if (this.rng() < PLUNDER_GEAR) this.drop({ x: m.x, z: m.z, level, sure: true }, kindOf(m), magicFind + PLUNDER_FIND)
    const gem = this.rng() < PLUNDER_GEM ? gemDrop(j.level, this.rng) : null
    if (gem) this.stack(m, gem, 1, GEM_COLOR)
    if (this.rng() < PLUNDER_ORB) this.stack(m, pickCurrency(level, level, this.rng), 1, ORB_COLOR)
  }
  /** A gem, orb or material: in the pack at once (nothing to lose), shown as a mote flying over and a feed line */
  private stack(at: Point, id: string, n: number, color: number) {
    add(this.sim.j.inventory, id, n)
    this.sim.mote(at, color)
    this.sim.life.say(items[id as keyof typeof items]?.name ?? id, n, undefined, id)
  }
  /** The fight is off: its foes go, and the dead sink */
  disband() {
    this.mobs = []
    this.lock = false
    this.lockedOn = this.counterFoe = undefined
    this.sim.packs.released()
    for (const b of this.bodies) this.sinkOut(b)
    this.sim.brief('You left the encounter')
  }
  sinkOut(b: Body) {
    b.t0 = Math.min(b.t0, this.sim.time - bodyHold(b))
  }
  /** A swimmer below while your head is up: nothing reaches it from the surface */
  private under(m: Mob) {
    const s = this.sim
    return m.y !== undefined && s.y > s.surface(s.j) - 1.2
  }
  // byPlayer false: a blow the player did not land (the crew's shot); lifeOnHit (§4) skips it
  hit(m: Mob, n: number, knock: number, dir: number, energy = false, guardPoise = 0, byPlayer = true) {
    if (m.hp <= 0) return
    if (this.under(m)) {
      if (byPlayer && knock > 0) this.foeFloat(m, 'block', 0, 'Immune')
      return
    }
    if (m.ward) {
      if (byPlayer && knock > 0) this.foeFloat(m, 'block', 0, 'Warded')
      return
    }
    const s = this.sim,
      j = s.j,
      g = this.gear(m),
      S = g.stats
    let amount = n
    m.loot ??= { mf: S.magicFind, gf: S.goldFind, xg: S.xpGain }
    if (m.name === 'Cage Shade' && !energy && s.night && !s.below) amount = 1 // the night is the sky's: a temple keeps none of it
    if (m.name === 'Ironclad' && !energy && n < 48) amount *= 0.58
    if (this.has(m, 'ironhide') && !energy && knock <= 4 && this.counter <= 0 && m.stun <= 0.65) amount *= 0.5
    // A shell takes a plain strike from the front; its side, a riposte, a gift and a reeling moment go through
    const shell = SPECIES[m.name]?.armour
    if (shell && !energy && this.counter <= 0 && m.stun <= 0.65 && Math.abs(delta(m.yaw, angle(m, j))) < 1.1) {
      amount *= shell
      if (byPlayer && knock > 0 && this.blockT <= 0) { s.brief('Shell · strike its side', 1); this.blockT = 1.5 }
    }
    if (this.led(m)) amount *= 0.7
    if (s.atSea && j.tidePath.includes(2)) amount *= 1.3
    const master = this.counter > 0 && !this.inProc && byPlayer && (!this.counterFoe || this.counterFoe === m || this.counterFoe.hp <= 0),
      riposte = master || m.stun > 0.65
    let broke = false, crit = this.blowCrit
    if (master) {
      amount *= applyHook('riposte_x3', g, 2.1) * (1 + S.riposteDmg / 100) // H12: the unique replaces 2.1, never adds
      // 0.24 riposteCrit: extra crit chance on this blow alone (a roll of its own; a swing that already crit is not rolled again)
      if (S.riposteCrit > 0 && byPlayer && !this.blowCrit && this.rng() < S.riposteCrit / 100) {
        amount *= 1.5 + S.critDamage / 100
        crit = true
      }
      this.counter = 0
      this.counterFoe = undefined
    } else if (m.stun > 0.65) {
      amount *= 1.35
    } else if (m.script && (m.recoverAt ?? Infinity) <= s.time && (m.recoverUntil ?? 0) > s.time) {
      amount *= 1.18
    }
    if (s.field) s.field.hits++
    if (m.boat) amount = s.water.guns.spare(m, amount)
    m.hp = Math.max(0, m.hp - amount)
    // 0.24 execute: a foot foe at or under this share of its life dies to the blow, an elite at half of it, a boss never; a boat is not a foe on foot
    if (S.execute > 0 && byPlayer && m.hp > 0 && kindOf(m) !== 'boss' && !m.boat) {
      const share = kindOf(m) === 'foot' ? S.execute : S.execute / 2
      if (m.hp <= (m.max * share) / 100) m.hp = 0
    }
    // Thorned: a strike it can see coming cuts back, never to death; a reeling foe or one hit from the side does not
    if (this.has(m, 'thorns') && byPlayer && knock > 0 && !energy && !this.inProc && m.stun <= 0.65 && Math.abs(delta(m.yaw, angle(m, j))) < 1.1) {
      j.hp = Math.max(1, j.hp - m.power * 0.3)
      this.heroFloat('hurt', m.power * 0.3)
      this.flash = 0.2
      s.pulse('hurt', 0.7, j, 0xc8e06a)
    }
    if (S.lifeOnHit && byPlayer && !this.inProc) this.heal(S.lifeOnHit, S)
    // -11 guardPoise marks a tick (smite): burning, not a blow
    if (amount >= 0.5) this.foeFloat(m, crit ? 'crit' : guardPoise === -11 ? 'burn' : this.inProc ? 'proc' : energy ? 'tide' : 'hit', amount)
    this.note()
    m.hurt = 0.26
    // Posture / poise stagger accumulation (non-boat enemies)
    if (!m.boat && m.hp > 0) {
      const cap = m.boss || m.unique ? 100 : 60
      m.poise += ((knock > 4 ? 26 : 11) + guardPoise) * (m.staggered > 0 ? .5 : 1) * (1 + S.poiseDmg / 100)
      if (m.poise >= cap) {
        broke = true
        m.poise = 0
        m.stun = Math.max(m.stun, m.boss || m.unique ? 1.55 : 2.0)
        m.root = 0
        m.staggered = Math.max(m.staggered, m.stun)
        m.wind = 0 // a staggered mob loses its wind-up and releases the attack token
        s.pulse('spark', 2.0, m, sun)
        s.brief(`${m.title ?? m.name} staggered · strike!`, 1.4)
        this.impact = Math.max(this.impact, 0.085)
      }
    }
    const braced = m.heavy && m.wind > 0 && m.wind <= (m.windMax ?? 1) * .58 && !broke && !riposte && m.hp > 0 && knock <= 4
    if (!braced) {
      m.stun = Math.max(m.stun, knock > 4 ? .62 : .14)
      if (m.wind > 0 && knock > 4 && guardPoise === 0 && !m.boat && !m.boss) {
        m.wind = 0
        m.timer = Math.max(m.timer, .52)
        if (s.field) s.field.interrupts++
      }
    }
    if (riposte && knock > 0) s.pulse('spark', 1.85, m, sun)
    if (!m.boat) { // momentum, not a jump; a killing blow leaves it for bury() to hand to the body
      const v = Math.min(knock * (braced ? .045 : .12), 2.2) * KNOCK_DRAG
      m.kx = (m.kx ?? 0) + Math.sin(dir) * v
      m.kz = (m.kz ?? 0) - Math.cos(dir) * v
    }
    if (guardPoise <= 0) {
      s.pulse('spark', knock > 4 ? 1.82 : 1.24, m, energy ? sea : riposte ? sun : fire)
      sound.play(knock > 4 ? 'heavy-contact' : 'hit')
    }
    this.stormGain(2)
    if (knock > 0) {
      this.impact = Math.max(this.impact, knock > 4 ? 0.092 : 0.044) // never cut a running heavy hitstop short
      s.shake = Math.max(s.shake, knock > 4 ? 0.192 : 0.084)
      // shockwave_on_knock (H14, B's gavel numbers 0.35 within 4.5 m): a heavy blow splashes onto near foes through hit(), never around it
      if (knock > 4 && hookActive('shockwave_on_knock', g))
        for (const o of this.live) if (o !== m && dist(m, o) < 4.5) this.hit(o, applyHook('shockwave_on_knock', g, amount * 0.35), 0, 0, true)
    }
    if (!m.hp) {
      this.stormGain(4)
      if (this.stormBuff > 0) this.addStorm(6)
      const al = m.level ?? this.al
      // raw: xp() applies xpGain and the overlevel factor. A roaming foe above you pays 5% more a level, up to 25%
      xp(j, killXp(al, m.boss ? 'boss' : m.boat ? 'boat' : 'foot') * (m.level ? rowOf(m).xp * packXp(al) * (1 + clamp((al - j.level) * 0.05, 0, 0.25)) : 1) * s.contracts.zeal, m.loot?.xg, al)
      if (this.has(m, 'volatile')) this.mark(m, 3.6, 1.4, m, fire, 1.4)
      const purse = Math.round((m.rank || !m.boss ? rowOf(m).gold : 24) * applyHook('xp_gold_split', g, 1 + (m.loot?.gf ?? S.goldFind) / 100))
      earn(j, purse)
      if (s.living) s.life.say('Guanín', purse, '#ffd45e')
      // The blow that kills lands heavier than the rest
      if (byPlayer && !m.boat) {
        this.impact = Math.max(this.impact, isFodder(m) ? 0.06 : m.rank || m.boss ? 0.15 : 0.11)
        s.shake = Math.max(s.shake, isFodder(m) ? 0.12 : 0.26)
      }
      add(j.inventory, m.boat ? 'part' : m.index % 3 === 0 ? 'leaf' : 'wood')
      const pulse = applyHook('kill_pulse', g, 0),
        kh = applyHook('life_on_kill', g, 0)
      if (pulse) this.stormGain(pulse)
      if (kh) this.heal(kh, S)
      if (byPlayer) {
        this.last.kill = s.time
        if (S.lifeOnKill) this.heal(S.lifeOnKill, S)
        if (S.spiritOnKill) j.spirit = Math.min(maxSpirit(j), j.spirit + S.spiritOnKill)
        if (S.staminaOnKill) j.stamina = Math.min(maxStamina(j), j.stamina + S.staminaOnKill)
      }
      // a swarm would bury you in gear: only some of it carries any
      if (!m.boat && (!isFodder(m) || this.rng() < 0.4)) this.drop(m, kindOf(m), m.loot?.mf ?? S.magicFind)
      if (s.living && !m.boat) this.spoils(m)
      if (m.boat) s.water.note({ kind: 'sunk' }), this.plunder(m, m.loot?.mf ?? S.magicFind)
      if (purse) s.mote(m, 0xffd45e)
      s.life.did('kill', m, { name: m.name, rank: m.rank ?? 'common', boss: m.boss, undersea: m.y !== undefined })
      if (m.unique) {
        this.drop(m, 'elite', m.loot?.mf ?? S.magicFind) // a second piece
        s.packs.record(m.unique) // with the kill: its crew may still stand when you save
      }
      m.dead = 0.66
      if (!m.claimed) this.bury(m, knock > 0 ? dir : angle(j, m), knock)
      if (!m.boat && m.y === undefined) s.pulse('stain', 1, step(m, knock > 0 ? dir : angle(j, m), 0.7)) // under where the body lands, not where it stood
      s.persist() // a kill and its reward are saved at once
      s.pulse(m.boat ? 'spray' : 'burst', m.boat ? 7 : 2, m, fire)
      if (byPlayer) {
        if (master) this.event('riposte', amount, m)
        this.event('kill', amount, m)
        if (!m.boat && kindOf(m) !== 'foot') this.event('eliteKill', amount, m)
      }
    } else if (m.boss && !m.script && m.phase === 1 && m.hp < m.max * 0.56) {
      m.phase = 2
      m.guard = null // phase 2 attacks from 12 m, so it stops guarding
      m.interval *= 0.78
      m.power *= 1.3
      m.timer = 1.55
      s.pulse('burst', 5, m, fire)
      s.brief(`${m.name} · Second wind`)
      m.stun = 0.38
    } else if (m.boss && m.phase === 2 && m.hp < m.max * 0.22 && m.max > 610) {
      m.phase = 3
      m.timer = 1.36
      m.interval *= 0.79
      m.range += 0.47
      s.brief(`${m.name} · Last stand`)
      s.pulse('storm', 6, m, fire)
    }
    if (byPlayer && m.hp > 0) {
      if (master) this.event('riposte', amount, m)
      if (broke) this.event('stagger', amount, m)
    }
  }
  // SPEC2 C4, §6.2, §6.5: one item roll per kill on foot (a boat's would sink) at ilvl = AL (+2 elite, +3 boss), pity on elite
  // and up, and a currency roll. The item lies where the foe fell until it is picked up (simulation groundItems, session only)
  drop(m: Point & { level?: number; boss?: boolean; name?: string; sure?: boolean; rarity?: Rarity }, kind: Kind, magicFind: number) {
    const s = this.sim,
      j = s.j
    const slot = SLOTS[Math.floor(this.rng() * SLOTS.length)]
    const al = m.level ?? this.al,
      ilvl = al + (kind === 'elite' ? 2 : kind === 'boss' ? 3 : 0),
      band = bandOf(al)
    const forceRarity = m.rarity ?? pityForce(j.pity, kind, band, ilvl)
    const trial = this.reward.startsWith('tide_trial_') && m.boss
    const opts = {
      ilvl, slot, kind, magicFind: magicFind + (this.run ? mfBonus(this.run) : 0), rng: this.rng, forceRarity, band, school: j.weapon, pity: j.pity, seen: j.foundUniques, al, level: j.level,
      boss: trial ? m.name : undefined, sure: m.sure,
    }
    let item = rollItem(opts)
    // The first 30 minutes (spec 8), once per save: a rare weapon and an Etching from the first elite, then nothing below magic in the first three drops
    const done = (j.firstRun ??= []),
      open = (id: string) => !done.includes(id)
    if (kind === 'elite' && !m.rarity && open('fr_elite')) {
      item = rollItem({ ...opts, slot: 'weapon', forceRarity: 'rare', sure: true })
      add(j.inventory, 'orb_transmute')
      done.push('fr_elite', 'fr_orb')
    }
    const step = ['fr_drop1', 'fr_drop2', 'fr_drops3'].find(open)
    if (item && step) {
      if (item.rarity === 'normal') item = rollItem({ ...opts, forceRarity: 'magic', sure: true })
      done.push(step)
    }
    recordDrop(j, kind, item, band, ilvl)
    if (item) this.land(item, m)
    if (item) s.life?.dropped(item)
    if (m.boss && (trial || (this.mode === 'quest' && WAR_CACHE_BOSSES.includes(m.name ?? '')))) {
      // the Prologue's cache is three legendary cards at item level 6
      const cards = openCache('boss', Math.max(6, this.al + 3), band, magicFind, j.weapon, this.rng, m.name === 'Captain Vela' ? 3 : 1)
      j.cache = [...(j.cache ?? []), ...cards].slice(0, CACHE_MAX) // validJourney refuses a longer queue
      s.brief('War Cache · choose one card', 2.4)
    }
    // A migrated save's one-time weapon at its own level (spec 10.2)
    if (kind === 'boss' && !open('mig_weapon')) {
      const owed = rollItem({ ...opts, ilvl: al + 3, slot: 'weapon', forceRarity: undefined, sure: true })
      if (owed) this.land(owed, m)
      j.firstRun = done.filter((id) => id !== 'mig_weapon')
    }
    const shard = trial ? (BOSS_LEDGER[m.name ?? '']?.emberShard ?? 0) : 0
    if (shard && j.level >= EMBER_MIN_LEVEL && this.rng() < shard) add(j.inventory, 'ember_shard')
    // the currency roll also yields sigil shards: the sigil reroll (§7.2) costs one and nothing else drops them
    if (this.rng() < CURRENCY_CHANCE[kind]) this.stack(m, pickCurrency(al, ilvl, this.rng), 1, ORB_COLOR)
    // 0.19: stackable drops (gems, glyphs, manuals, materials) at the player's level
    for (const [id, n] of Object.entries(rollStackDrops(kind, j.level, this.rng))) this.stack(m, id, n, id.startsWith('gem_') ? GEM_COLOR : STACK_COLOR)
  }
  // A drop flies from where the foe stood to a spot beside it, never off the land into the water
  private land(item: ItemInstance, at: Point) {
    const s = this.sim, a = Math.random() * Math.PI * 2, r = 0.8 + Math.random() * 1.1
    const to: Point = { x: at.x + Math.sin(a) * r, z: at.z + Math.cos(a) * r }
    this.seat(to, at)
    s.groundItems.push({ item, x: to.x, z: to.z, age: 0, from: { x: at.x, z: at.z } })
  }
  broadside(side: -1 | 1) {
    this.sim.water.guns.fire(side)
  }
  action(heavy: boolean, wave = false, committed = false, zone: Zone = this.aim) {
    const s = this.sim,
      j = s.j
    if (this.strikeDelay > 0 || s.drowning) return
    const naval = s.sailing,
      idx = wave ? 0 : j.weapon,
      w = weapons[idx],
      energy = idx === 0 || naval,
      g = this.gear(),
      S = g.stats,
      inc = (1 + S.dmgInc / 100) * (1 + S.dmgMore / 100), // dmgMore: the 0.24 more layer, a product of its own
      spiritCost = (this.chain ? 8 : 4) * (1 - S.spiritCostRed / 100)
    if (energy && !naval && (!has(j, 'p_drowned') || j.spirit < spiritCost)) {
      s.brief(!has(j, 'p_drowned') ? 'The sea is quiet.' : 'Spirit depleted · Use a different ability')
      return
    }
    if (!naval && committed) {
      const cost = (heavy ? 19 : energy ? 3 : 8) * (1 - S.staminaCostRed / 100)
      if (j.stamina < cost && j.settings.difficulty !== 'Story') { s.brief('Catch your breath · stamina is low', 1.35); return }
      if (j.settings.difficulty !== 'Story') { j.stamina = Math.max(0, j.stamina - cost); s.staminaTime = s.time }
    }
    if (energy && !naval) j.spirit -= spiritCost
    if (s.field && wave && !naval) { s.field.casts++; s.field.usedGifts.add('tidecall') }
    // Foot melee with a melee weapon is directional (bow and atlatl keep the old rules); a light strike chains zones
    const melee = !naval && !energy && w.reach <= 5,
      light = melee && !heavy
    this.combo = this.nextCombo
    // Riposte is spent by the first hit, so latch it here
    const master = light && this.counter > 0,
      named = light ? matchCombo(this.zoneHist, zone) : null,
      fz = named ? named.zone : this.look(zone, this.combo) // one zone drawn, resolved and lit
    const finisher = this.combo === 3 && !naval && !energy
    const sprintLunge = !naval && !energy && s.speed > 5.2 && this.combo === 0
    this.stamp = s.time
    this.strike = 1
    this.bigStrike = heavy || !!named
    this.strikeZone = fz
    this.strikeDelay = (naval ? .72 : heavy ? FLOW.heavyRecovery : finisher ? .48 : idx === 4 ? .23 : FLOW.lightRecovery) / (1 + S.attackSpeed / 100)
    const surge = heavy && energy && !naval,
      d = naval ? 76 : surge ? (10.5 + (j.tidePath.includes(0) ? 5 : 0)) * (1 + S.areaInc / 100) : w.reach + (heavy || finisher ? 1.1 : sprintLunge ? 0.75 : 0) + (named?.reach ?? 0) + (melee && fz === 'thrust' ? 0.5 : 0)
    // A named combo replaces the 0-3 counter multipliers so they never stack
    const comboMult = named ? named.dmg / LIGHT_DMG[fz] : finisher ? 1.48 : this.combo === 2 ? 1.24 : sprintLunge ? 1.22 : 1
    // SPEC2 §4.3 power equation. Naval and the Stormsong chain take dmgInc but never crit; no critChance means no crit roll.
    // One roll a swing: a foe's own critChance (vsElite ...) is tested against the same roll
    const critable = !naval && !(energy && this.chain),
      fc = this.feintCrit,
      roll = critable && !fc && (S.critChance > 0 || this.condCrit()) ? this.rng() : -1,
      critOf = (X: Stats) => (critable && (fc || (roll >= 0 && roll < X.critChance / 100)) ? 1.5 + X.critDamage / 100 : 1)
    const n = naval
      ? (74 + j.ship.tiers[2] * 21) * inc
      : energy && this.chain
        ? 18 * inc
        : weaponPower(j.equipped.weapon, idx) *
          (heavy ? 1.85 : 1) *
          (1 + 0.075 * (j.level - 1)) *
          comboMult *
          inc *
          critOf(S) *
          (idx === 4 && this.rng() < 0.34 ? 2 : 1)
    if (critable) this.feintCrit = false
    if (named) s.brief(named.name, 1.4)
    if (!naval) s.packs.rouse(d + (melee ? 1.45 : 0), surge ? Math.PI : 1.1)
    // Soft-lock forward step-in magnetism so melee combos flow cleanly into close targets
    if (melee && (!s.swimming || s.diving)) {
      const cand = this.live
        .filter((m) => !m.boat && dist(m, j) < d + 1.1 && Math.abs(delta(s.facing, angle(j, m))) < (this.lock ? 1.62 : 1.05) && !this.barred(j, m, true))
        .sort((u, v) => (dist(u, j) - (u === this.focus ? .8 : 0)) - (dist(v, j) - (v === this.focus ? .8 : 0)))[0]
      if (cand) {
        const toAng = angle(j, cand)
        s.facing = toAng
        const gap = dist(j, cand)
        if (gap > 1.35) {
          const lunge = Math.min(gap - 1.2, finisher || sprintLunge ? 1.15 : heavy ? .85 : master ? .93 : .65)
          const spot = s.lungeSpot(step(j, toAng, lunge))
          if (spot) { s.slideTo(j, 0.08); j.x = spot.x; j.z = spot.z } // the body glides there for 80 ms; the logic lands at once
        }
      }
    }
    const cone = (this.lock ? 1.46 : 1.06) * (named?.arc ?? 1)
    const list = this.live.filter((m) => dist(m, j) < d + (naval || energy || surge ? 1.1 : .52) &&
      (!committed || naval || surge || Math.abs(delta(s.facing, angle(j, m))) < cone) &&
      (naval || m.boat || !this.barred(j, m, melee)))
      .sort((u, v) => (dist(u, j) - (u === this.counterFoe && master ? 1.3 : u === this.focus ? .5 : 0)) - (dist(v, j) - (v === this.counterFoe && master ? 1.3 : v === this.focus ? .5 : 0)))
    const focus = list[0]
    if (focus && !naval) s.facing = angle(j, focus)
    if (surge) {
      s.pulse('wave', d)
      this.shield = Math.max(this.shield, (j.tidePath.includes(3) ? 3 : 1.25) * (1 + S.shieldDur / 100))
    } else if (d > 5) {
      s.pulse('shot', 1, j, energy ? sea : sun, focus ?? (naval ? step(j, s.facing, d) : this.shotEnd(j, s.facing, d)))
    } else s.pulse('slash', d * (finisher ? 0.98 : 0.84), j, heavy || finisher ? sun : this.counter > 0 ? sea : 0xffedd9, undefined, s.facing, energy ? undefined : this.strikeZone)
    if (melee) s.props.strike(step(j, s.facing, 1.6), 2.2)
    if (melee) { s.cut(step(j, s.facing, 1.5)); s.cut(step(j, s.facing, 2.7)) }
    if (energy && !naval && s.crouch) s.douse(j, 5) // a crouched Tidecall puts a near court brazier out
    sound.play(energy ? 'cast' : 'slash')
    if (heavy) s.shake = 0.12
    let index = 0
    for (const m of list) {
      if (m.hp <= 0) continue // felled by a nova or chain from an earlier target of this swing
      if (index > 0 && !surge) {
        if (energy && this.chain && index < (j.tidePath.includes(10) ? 4 : 3) + (ownsNode(j, 45) ? 1 : 0))
          s.pulse('shot', 1, list[index - 1], sea, m)
        else if (d > 5 || Math.abs(delta(s.facing, angle(j, m))) > 1.54) continue
      }
      const countering = master && (!this.counterFoe || this.counterFoe === m || this.counterFoe.hp <= 0)
      // Takedown: a light strike on a staggered mob in close range; ignores guard
      const td = light && !named && m.staggered > 0 && dist(m, j) < TAKEDOWN_RANGE
      // Mob guard: full cover takes x0.25 and adds poise; partial takes x0.6. Unblockable, Riposte and Takedown ignore it
      const guardCov = melee && !td && !countering && !named?.un && m.wind <= 0 && m.stun <= 0 && m.staggered <= 0 && !((m.recoverAt ?? 0) <= s.time && (m.recoverUntil ?? 0) > s.time) && m.guard
        ? coverage(fz, m.guard) : 0
      if (countering && index === 0) s.brief('Riposte', 1.2)
      // This foe's own conditions (vsElite, rear, near ...) change damage, crit and skill damage for this blow only
      const T = this.gear(m).stats
      let amount = T.dmgInc !== S.dmgInc || T.dmgMore !== S.dmgMore || T.critChance !== S.critChance || T.critDamage !== S.critDamage
        ? (n / (inc * critOf(S))) * (1 + T.dmgInc / 100) * (1 + T.dmgMore / 100) * critOf(T)
        : n
      if (wave && !naval) amount *= 1 + T.skillDmg / 100
      let poise = 0
      const knock = (j.tidePath.includes(4) ? 2 : 1) * (named ? named.knock * 1.4 : heavy ? 7 : 2) * (melee && fz === 'low' ? 1.5 : 1)
      // A cut into a foe's back lands harder; reachable in practice only while it is winding up, stunned or staggered (a free foe turns to face you)
      if (melee && !m.boat && !isRanged(m) && Math.abs(delta(m.yaw, angle(m, j))) > REAR_ARC) {
        amount *= applyHook('rear_bonus_1_5', g, REAR_MULT)
        if (!named && !master && !td) s.brief('Rear strike', 0.9)
      }
      if (td) amount *= TAKEDOWN_MULT
      if (guardCov === 1) {
        amount *= 0.25
        poise = named?.gb ? 40 : 16
        this.foeFloat(m, 'block', 0, 'Blocked')
        s.pulse('spark', 1.45, m, 0xffdf9f)
        sound.play('clash')
        if (this.blockT <= 0) { s.brief('Guarded · change angle or kick', 1.1); this.blockT = 1.2 }
      } else if (guardCov > 0) amount *= HALF_MULT
      if (surge && ownsNode(j, 22) && dist(m, j) < 3) poise += 25 // Reef Break
      m.hitZone = melee ? MIRROR[fz] : undefined
      if (guardCov > 0) m.blockFx = 0.35
      this.blowCrit = critOf(T) > 1
      try {
        this.hit(
          m,
          amount,
          guardCov === 1 ? knock * 0.5 : knock,
          angle(j, m) + (surge && j.tidePath.includes(1) ? Math.PI : 0),
          energy,
          poise,
        )
      } finally { this.blowCrit = false }
      if (named) {
        this.impact = Math.max(this.impact, 0.09)
        if (named.kd && m.hp > 0) { m.stun = Math.max(m.stun, named.kd); m.wind = 0 }
      }
      if (td) {
        this.impact = 0.09
        s.brief('Takedown', 1.2)
        if (!m.hp && !this.live.length) this.slow = Math.max(this.slow, 0.35)
      }
      if (!naval) {
        this.event('hit', amount, m)
        if (this.wears('m_sunbreaker') && ++this.sunHits % 5 === 0) this.applyFired({ effect: 'nova', value: 150, source: 'Sunbreaker Macana' }, amount, m)
        if (critOf(T) > 1) this.event('crit', amount, m)
        if (td) this.event('takedown', amount, m)
      }
      index++
    }
    // The world answers a swing that found no foe: visual state only, nothing here feeds the combat numbers
    if (!naval && !energy && !list.length) s.world.hitTest(j, s.facing, d, fz, n, idx)
    // A melee swing that hits nothing opens a window for nearby mobs to punish
    if (melee) {
      if (!list.length) {
        this.whiffUntil = s.time + WHIFF_WINDOW
        if (s.field) s.field.misses++
        const near = this.nearest
        if (near && dist(j, near) <= d + 3 && s.notice.time <= 0) s.brief('Out of reach', .65)
      }
      if (light) this.zoneHist = !list.length || named ? [] : [...this.zoneHist, zone].slice(-3)
      else if (heavy) this.zoneHist = []
      if (light) this.chainT = CHAIN_WINDOW
    }
    if (energy) s.castProgress('tidecall')
    if (heavy && !wave && !naval && index > 0) this.event('heavy', n, focus)
    if (wave && !naval) {
      this.last.skill = s.time
      this.event('skill', n, focus)
    }
  }
  // Any crit-chance modifier that depends on the foe (so the roll is drawn even at 0% base chance)
  condCrit() {
    return aggregateStats(this.sim.j).cond.some((m) => m.stat === 'critChance')
  }
  power(key: Action, forced = false) {
    const s = this.sim,
      j = s.j
    if (key === 'tidecall') {
      this.action(true, true)
      return
    }
    if (key !== 'sunburst' && key !== 'call' && key !== 'storm' && key !== 'vision') return
    const need = SKILL_GATE[key]!
    const quest = s.task?.key === key && !!s.goal && dist(s.goal, j) < 15
    if (!has(j, need) && !quest && !forced) {
      s.brief('This gift is still asleep')
      return
    }
    if (this.cool[key] > 0 && !quest) {
      s.brief('Ready in ' + Math.ceil(this.cool[key]) + ' s', 1)
      return
    }
    // The seat: the active variation (index v), the supports and the node changes of this skill (skills.ts)
    const S = this.gear().stats,
      seat = resolveSeat(j, key),
      v = j.seats?.[key]?.v ?? 0,
      cd = (t: number) => Math.max(t * 0.35, t * (1 - Math.min(40, S.cooldownRed) / 100) * (seat.cdMult ?? 1))
    const storm = key === 'storm',
      cost = ownsNode(j, 49) ? 60 : 100 // Eye of the Hurricane
    if (storm && j.storm < cost && !quest) {
      s.brief('The storm is still gathering')
      return
    }
    // Echo support and the Conch-Heart: what comes after the cast, as [seconds, share of its power]
    const echoes: [number, number][] = []
    if (seat.echo) echoes.push([0.6, seat.echo])
    if (key !== 'vision' && this.wears('m_conchheart') && this.rng() < 0.5) echoes.push([0.3, 0.5])
    const shieldFor = (base: number) => (base + (seat.shield ?? 0)) * (1 + S.shieldDur / 100) // Bulwark adds its seconds
    if (key === 'vision') {
      this.vision = 5
      this.cool.vision = cd(6)
      for (const m of this.live) if (dist(j, m) < 40 * (seat.radius ?? 1)) m.markedUntil = s.time + 6
      if (v === 1) addBuff(this.procState, 'focus', 8, s.time, 5) // Clear Sight
      if (seat.shield) this.shield = Math.max(this.shield, shieldFor(0))
      // Far Seeing: the ground loot within reach answers in its rarity colour
      if (v === 2) for (const g of s.groundItems) if (dist(j, g) < 40 * (seat.radius ?? 1)) s.pulse('spark', 2.4, g, RARITY_COLORS[g.item.rarity].beam)
      s.pulse('vision', 40)
      sound.play('bell')
    } else if (key === 'call') {
      const share = seat.heal ?? 0.25,
        mend = (part: number) => this.heal(part * share * maxHp(j), S)
      if (v === 2) for (let i = 1; i <= 6; i++) this.later(i, () => mend(1 / 6)) // Spring Tide
      else mend(1)
      for (const [wait, part] of echoes) this.later(wait, () => mend(part))
      if (v === 0) addBuff(this.procState, 'ward', 15, s.time) // Deep Breath
      if (v === 1) addBuff(this.procState, 'haste', 15, s.time) // Rallying Conch
      j.stamina = maxStamina(j)
      j.spirit = Math.min(maxSpirit(j), j.spirit + 45)
      if (seat.shield) this.shield = Math.max(this.shield, shieldFor(0))
      this.cool.call = cd(14)
      s.pulse('wave', 28, j, sun)
      sound.play('clear')
    } else {
      let over = 0
      if (storm) {
        over = this.stormOver // Gathering Dark: +1% a point, additive
        this.stormOver = 0
        j.storm = Math.max(0, j.storm - cost)
        if (v === 2) { j.storm = Math.min(100, j.storm + 25); addBuff(this.procState, 'ward', 10, s.time) } // Calm Within
        this.cool.storm = cd(1.3)
      } else {
        this.cool.sunburst = cd(j.tidePath.includes(9) && !this.second ? 1 : j.tidePath.includes(6) ? 7 : 9)
        this.second = !this.second
      }
      const pillar = !storm && v === 1,
        forked = storm && v === 1
      // areaInc and the seat's radius: the burst and the storm reach further
      const r = (storm ? 42 : pillar ? 20 : 12.5) * (1 + S.areaInc / 100) * (seat.radius ?? 1)
      s.packs.rouse(r)
      this.shield = shieldFor(4.5 + (j.tidePath.includes(8) ? 2 : 0))
      if (storm && this.wears('m_stormcrown')) this.stormBuff = this.shield *= 2
      s.pulse(storm ? 'storm' : 'burst', r, j, storm ? sea : sun)
      sound.play('burst')
      s.shake = 0.48
      const g = this.gear(),
        agg = aggregateStats(j),
        more = seat.dmgMore ? [...agg.more, { cls: 'skill' as const, source: 'Gilded', value: seat.dmgMore }] : agg.more
      const blow = (m: Mob, share: number) => {
        if (m.hp <= 0) return
        const T = this.gear(m).stats // this foe's own conditions: dmgInc and skillDmg
        // skillCrit plus half the strike crit chance (Keen adds on top), rolled once a foe; crit damage as for a strike
        const chance = Math.min(60, T.skillCrit + 0.5 * T.critChance) + (seat.crit ?? 0)
        const crit = chance > 0 && this.rng() * 100 < chance
        this.blowCrit = crit
        try {
          this.hit(
            m,
            (storm ? 225 : applyHook('sunburst_power_plus', g, m.name === 'Cage Shade' ? 174 : 58)) * share * (seat.power ?? 1) *
              (1 + (T.dmgInc + over) / 100) * moreMult(more, this.flags(m), key) * (1 + T.skillDmg / 100) * (crit ? 1.5 + T.critDamage / 100 : 1),
            14,
            angle(j, m),
            true,
          )
        } finally { this.blowCrit = false }
        if (seat.heal && s.time >= this.mendAt) { this.mendAt = s.time + 1; this.heal(seat.heal * maxHp(j), S) } // Mending
      }
      const cast = (share: number, strikes = forked ? 3 : 1) => {
        let foes = this.live.filter((m) => dist(j, m) < r && (!pillar || Math.abs(delta(s.facing, angle(j, m))) < 0.61)) // a 70 degree cone
        if (forked) foes = foes.sort((x, y) => dist(j, x) - dist(j, y)).slice(0, 5)
        for (const m of foes) for (let i = 0; i < strikes; i++) blow(m, share)
      }
      cast(1)
      if (!storm && ownsNode(j, 38)) this.later(0.4, () => cast(1)) // Even Light: its 60% is in seat.power
      if (!storm && v === 2) for (let i = 1; i <= 3; i++) this.later(i, () => cast(0.25 / 0.8)) // Afterglow: 25% of the base hit a pulse
      for (const [wait, part] of echoes) this.later(wait, () => cast(part, 1))
    }
    this.last.skill = s.time
    this.event('skill')
    if (key === 'storm') this.event('storm')
    this.strike = 1
    if (s.field && !s.sailing) { s.field.casts++; s.field.usedGifts.add(key) }
    s.castProgress(key)
  }
  update(dt: number) {
    const s = this.sim,
      j = s.j,
      i = s.input
    this.crowd(dt)
    if (this.bodies.length) {
      this.bodies = this.bodies.filter((b) => s.time - b.t0 < bodyHold(b) + bodySink(b))
      for (const b of this.bodies) {
        if (dist(b, j) > (b.boat ? 150 : 90)) this.sinkOut(b)
        if (!b.boat && s.time - b.t0 < 4) this.settle(b, dt)
        if (!b.fling) continue
        const go = Math.min(b.fling, Math.max(0.6, b.fling * 9) * dt), to = step(b, b.knockDir, go)
        const ok = this.walk(b, to)
        b.fling = ok && b.fling > go ? b.fling - go : 0
        if (ok && s.floor(to) > -0.6) Object.assign(b, to)
      }
    }
    const grip = this.coil
    if (grip) {
      if ((grip.left -= dt) <= 0 || this.dodge > 0 || grip.by.hp <= 0 || grip.by.stun > 0 || !this.mobs.includes(grip.by)) this.coil = null
      else {
        const to = { x: grip.x, z: grip.z }
        s.confine(to, j)
        Object.assign(j, to)
      }
    }
    this.flash = Math.max(0, this.flash - dt)
    this.dodge = Math.max(0, this.dodge - dt)
    this.safe -= dt
    this.strike = Math.max(0, this.strike - dt * 2.45)
    this.parryFlash = Math.max(0, this.parryFlash - dt * 3.8)
    this.strikeDelay -= dt
    this.slow = Math.max(0, this.slow - dt)
    this.vision = Math.max(0, this.vision - dt)
    this.shield -= dt
    this.stormBuff -= dt
    this.counter -= dt
    if (this.counter <= 0) this.counterFoe = undefined
    this.bolt -= dt
    this.crewTime -= dt
    this.blockT -= dt
    this.blockFx = Math.max(0, this.blockFx - dt)
    if (this.chainT > 0 && (this.chainT -= dt) <= 0) this.zoneHist = []
    for (const k of Object.keys(this.cool) as (keyof typeof this.cool)[])
      this.cool[k] = Math.max(0, this.cool[k] - dt)
    this.delayed = this.delayed.filter((d) => {
      if ((d.left -= dt) > 0) return true
      if (!s.dying) d.run()
      return false
    })
    if (this.hazards.length) this.blasts(dt)
    // the thumb's Focus button cycles while locked and releases after the last foe
    const thumb = i.hit('touchFocus'), held = this.focus, row = thumb && held ? this.foes() : []
    const onward = !!held && row.includes(held) && (this.picked ? this.cycles : 0) < row.length - 1
    if ((i.hit('lock') || thumb && !onward) && !s.sailing) {
      this.lock = !this.lock
      s.brief(this.lock ? 'Focus locked' : 'Focus released', .9)
    }
    const cycleTarget = (i.hit('target') || onward) && !s.sailing && this.live.some((m) => !m.boat)
    if (cycleTarget) this.lock = true
    this.aimFocus(cycleTarget)
    // Aim: zone keys set it; a quick mouse flick (hover or RMB drag) sets it by the dominant axis
    for (const z of ZONES) if (i.hit(ZONE_CONTROL[z])) { this.aim = z; this.aimAt = s.time }
    const f = i.flick
    if (f) {
      const k = Math.exp(-FLICK_DECAY * dt)
      f.x *= k
      f.z *= k
      if (Math.hypot(f.x, f.z) >= FLICK_PX) {
        this.aim = Math.abs(f.x) > Math.abs(f.z) ? (f.x < 0 ? 'left' : 'right') : f.z < 0 ? 'top' : 'low'
        this.aimAt = s.time
        f.x = f.z = 0
      }
    }
    // Feint: a guard press in the first 60% of a non-heavy windup cancels it for 5 stamina
    const press = i.hit('guard')
    if (press && this.pending && !this.pending.heavy && this.pending.left > this.pending.total * 0.4) {
      this.pending = null
      // feint_refund_crit (lead H15): the feint costs nothing and the next strike crits
      if (hookActive('feint_refund_crit', this.gear())) this.feintCrit = true
      else {
        j.stamina = Math.max(0, j.stamina - FEINT_STAMINA)
        s.staminaTime = s.time
      }
      s.brief('Feint', 1)
    }
    const wasGuard = this.guard, canGuard = !s.sailing && j.stamina > 0 && !this.pending && this.dodge <= .045 && s.time >= this.guardBreakUntil
    if (press && canGuard && s.time >= this.guardRearmAt) this.guardTapUntil = s.time + FLOW.guardTap
    this.guard = canGuard && (i.holding('guard') || s.time < this.guardTapUntil) && (wasGuard || s.time >= this.guardRearmAt)
    if (wasGuard && !this.guard) this.guardRearmAt = s.time + FLOW.guardReset
    if (this.guard) {
      const manual = s.time - this.aimAt <= .85 || s.settings.difficulty !== 'Story'
      if (!wasGuard) {
        this.guardAt = s.time
        // guardRearmAt is the last release plus guardReset
        const incoming = manual || s.time < this.guardRearmAt - FLOW.guardReset + FLOW.guardFresh ? undefined : this.incoming
        this.guardZone = incoming && incoming.tell.kind === 'guard' && Math.abs(delta(s.facing, angle(j, incoming.foe))) < 1.44
          ? incoming.tell.zone ?? this.aim : this.aim
      } else if (manual) this.guardZone = this.aim
    }
    this.volleys = this.volleys.filter((v) => {
      if (v.at) {
        const at = v.at, k = clamp(dt / Math.max(dt, v.delay)), to = { x: at.x + (j.x - at.x) * k, z: at.z + (j.z - at.z) * k, y: at.y + (s.y + 0.9 - at.y) * k }
        if (s.below ? s.blocked(at, to, false) : this.open(at.x, at.y, at.z, to.x, to.y, to.z) < 1) { // you got behind something
          s.pulse('spark', 0.5, at, fire)
          if (!this.barred(v.from, j, false)) v.from.grazed = s.time + 1.5 // it still thinks the line is open (a corner the look along it stepped over): it comes nearer first
          return false
        }
        v.at = to
      }
      if ((v.delay -= dt) > 0) return true
      if (this.dodge <= .045) this.damage(v.power, v.from)
      else this.slip(v.from)
      return false
    })
    if (this.pending) {
      this.pending.left -= dt
      if (this.pending.left <= 0) {
        const { heavy, wave, zone } = this.pending; this.pending = null
        this.action(heavy, wave, true, zone)
      }
    }
    if (i.hit('kick')) this.kick()
    if (this.kicking && (s.act?.id !== 'boot' || s.time - s.act.t0 >= KICK_DUR * KICK_AT)) {
      if (s.act?.id === 'boot') this.kickLands()
      this.kicking = false
    }
    const large = s.sailing && j.aboard >= 4, fishing = s.fishingMode
    if (i.holding('attack')) this.strikeCharge = Math.min(1.25, this.strikeCharge + dt)
    if (!fishing && i.holding('tidecall')) this.tideCharge = Math.min(1.25, this.tideCharge + dt)
    const cast = i.lifted('tidecall') && !fishing, strike = i.lifted('attack')
    if (strike && !i.holding('guard')) { this.guardTapUntil = 0; this.guard = false }
    const heavy = (cast ? this.tideCharge : this.strikeCharge) >= FLOW.charge
    if (!i.holding('attack')) this.strikeCharge = 0
    if (!i.holding('tidecall')) this.tideCharge = 0
    this.charge = Math.max(this.strikeCharge, this.tideCharge)
    if (strike && !cast && !s.sailing && weapons[j.weapon].reach <= 5 && this.dodge <= .03 && s.plunge()) { this.charge = 0; this.pending = this.buffered = null }
    else if (cast || strike) {
      if (s.sailing && (cast || !large)) this.action(heavy, cast)
      else if (large && strike) s.brief('Hold ' + this.sim.key('sunburst') + ' port  /  ' + this.sim.key('call') + ' starboard to lay the guns · let go to fire', 1.8)
      else if (!this.guard) {
        const left = !heavy && this.counter > 0 ? FLOW.counterStart : heavy ? FLOW.heavyStart : FLOW.lightStart
        if (!this.pending && this.strikeDelay <= 0 && this.dodge <= .04) this.pending = { left, total: left, heavy, wave: cast, zone: this.aim }
        else if (this.strikeDelay < FLOW.inputBuffer && this.dodge < FLOW.inputBuffer && !this.pending?.heavy)
          this.buffered = { left: this.pending ? this.pending.left + FLOW.lightRecovery + .04 : FLOW.inputBuffer, total: left, heavy, wave: cast, zone: this.aim }
      }
    }
    if (this.buffered) {
      this.buffered.left -= dt
      if (this.buffered.left <= 0) this.buffered = null
      else if (!this.pending && this.strikeDelay <= 0 && this.dodge <= .04 && !this.guard) {
        const b = this.buffered
        this.pending = { ...b, left: b.total }
        this.buffered = null
      }
    }
    const questGift = s.questPresent && s.task?.kind === 'cast' ? s.task.key : undefined
    if (large) s.water.guns.control(i, questGift)
    if (i.hit('sunburst')) {
      if (questGift === 'sunburst') this.power('sunburst')
      else if (s.sailing) {
        if (this.bolt <= 0) {
          this.bolt = j.tidePath.includes(14) ? 3 : 4
          s.pulse('wave', 48)
          for (const m of this.live) if (m.boat && dist(j, m) < 48) this.hit(m, 125, 0, 0, true)
          sound.play('burst')
        }
      } else this.power('sunburst')
    }
    if (i.hit('call')) this.power('call')
    if ((!large || questGift === 'storm') && i.hit('storm')) this.power('storm')
    if (i.hit('vision')) this.power('vision')
    if (s.paused) return
    if (
      (this.mode === 'naval' || this.mode === 'bounty') &&
      s.sailing &&
      i.holding('dive') &&
      this.canGrapple()
    )
      this.grapple()
    if (!this.live.length) {
      this.tickT = 0
      this.outOfDanger += dt
      if (this.outOfDanger > 4) {
        j.spirit = Math.min(maxSpirit(j), j.spirit + dt * 4 * (1 + this.gear().stats.spiritRegen / 100))
        if (this.outOfDanger > 8) { const S = this.gear().stats; this.heal(dt * 3.6 * (1 + S.lifeRegen / 100), S) } // lead M1
      }
      if (this.mobs.length) {
        const mode = this.mode
        delete j.fights?.[this.fightKey]
        this.mobs = []
        this.lock = false
        s.persist()
        sound.play('clear')
        if (!s.field && (mode === 'quest' || mode === 'naval') && this.stepId === `${j.mission}:${j.beat}`) {
          s.finish()
          return
        }
        if (mode === 'camp') {
          const t = s.task
          if (t) s.increment(t)
          return
        }
        // A Tide trial won (SPEC2 §3.4): its flag opens the next tier, and each win goes one depth deeper (AL +1, max 9)
        if (this.reward.startsWith('tide_trial_')) {
          flag(j, this.reward)
          j.tide.depth = Math.min(9, j.tide.depth + 1)
          s.brief('Tide trial won')
        }
        if (this.reward.startsWith('hunt_')) s.water.huntWon(this.reward)
        else if (mode === 'watch' || mode === 'bounty') {
          flag(j, this.reward)
          if (mode === 'watch') s.world.fall(s.islandId, this.at)
          xp(j, 100)
          s.brief(mode === 'watch' ? 'Watch liberated · +1 unity' : 'Fleet bounty · +1 sunstone')
          if (mode === 'bounty') j.stones++
        }
      }
      return
    }
    this.outOfDanger = 0
    this.tickT += dt
    if (this.tickT >= 1) {
      this.tickT -= 1
      this.event('tick')
    }
    const nearest = this.nearest!
    const high = !s.below && !s.swimming && !s.sailing && this.feet(j) - s.floor(j) > STEP // you stand on something
    // Deep water or a high stone is no free shooting stand: a pack with no one near enough to bite or shoot gives up and heals
    this.afloat = this.pack && (high ? this.live.every((m) => (m.kept ?? 0) > PATIENCE) : s.swimming && !this.live.some((m) => dist(m, j) < (isRanged(m) ? Math.max(12, m.range) + 1 : 4))) ? this.afloat + dt : 0
    // ships that have all struck are beaten: sailing off does not end that fight, they founder and it pays (gunnery.wear)
    if ((this.afloat > 5 || dist(nearest, j) > (nearest.boat ? 150 : this.pack ? LEASH : 83) || (this.pack && dist(j, this.at) > LEASH_HOME && !s.packs.holds(LEASH_HOME))) && !this.live.every((m) => m.boat && s.water.guns.ship(m).struck)) {
      return this.disband()
    }
    const focus = this.focus
    if (!s.sailing && focus && s.time - s.lastLook > .5 && this.dodge <= .045) {
      j.yaw += delta(j.yaw, angle(j, focus)) * clamp(dt * 4.4)
      if (s.speed < .2) s.facing += delta(s.facing, angle(j, focus)) * clamp(dt * 10)
    }
    const rate = this.slow > 0 ? 0.7 : 1
    if (
      this.crewTime <= 0 &&
      s.questPresent &&
      ((has(j, 'council_called') && !has(j, 'sairo_gone')) ||
        (has(j, 'sairo_ally') && !has(j, 'sairo_dead')) ||
        has(j, 'council_full'))
    ) {
      this.crewTime = 3.8
      this.hit(nearest, 8 + unity(j) * 0.18, 0, 0, true, 0, false)
      s.pulse('shot', 0.7, step(j, j.yaw + 1.8, 3), sun, nearest)
    }
    // Attack tokens held by mobs winding up now, counted once per frame; a stunned mob holds none
    let winding = 0
    for (const o of this.mobs) if (o.hp > 0 && !o.boat && (o.wind > 0 || o.dash) && o.stun <= 0) winding++
    const tokens = this.pack && this.live.filter((m) => dist(m, j) < 10).length >= CROWD ? 2 : 1
    for (const m of this.mobs) {
      m.hurt = Math.max(0, m.hurt - dt)
      if (m.blockFx) m.blockFx = Math.max(0, m.blockFx - dt)
      m.stun -= dt
      m.staggered = Math.max(0, m.staggered - dt)
      m.action = Math.max(0, m.action - dt * 2.8)
      m.dead = Math.max(0, m.dead - dt)
      m.speed = (m as { run?: number }).run ?? 0 // an event walks it (a fleeing runner)
      if (m.boat) {
        if (m.hp > 0) s.water.guns.captain(m, dt)
        if (s.paused) return
        continue
      }
      if (m.hp > 0 && (m.kx || m.kz)) this.coast(m, dt) // before the stun skip: a reeling foe still slides
      if (m.hp <= 0 || m.stun > 0) {
        m.dash = m.hop = undefined
        m.vx = m.vz = 0
        continue
      }
      const sp = SPECIES[m.name]
      // Reaction delay: re-sample what you guard, then guard the mirror of your aim (skill may miss)
      m.reactT -= dt
      if (m.reactT <= 0) {
        m.reactT = m.brain.react
        m.seen = this.guard ? this.guardZone : null
        m.guard = m.boat || isRanged(m) || m.name === 'Cage Shade' || sp?.creature || (m.recoverAt ?? 0) <= s.time && s.time < (m.recoverUntil ?? 0) ? null
          : this.rng() < m.brain.guard ? MIRROR[this.aim] : ZONES[Math.floor(this.rng() * ZONES.length)]
      }
      // a foe that cannot walk straight at you takes the way round, the temple's or the one it finds, re-aimed a few times a second
      if (s.time >= (m.wayAt ?? 0)) {
        if (s.below) {
          m.wayAt = s.time + 0.33
          const w = s.temple.toward(m, j)
          m.way = w === j ? undefined : w
        } else if (m.y === undefined) {
          m.wayAt = s.time + 0.18 + 0.01 * (m.index % 5)
          const ranged = isRanged(m)
          if (m.kept === undefined || !high || ranged || (m.kept < PATIENCE && this.feet(j) - this.feet(m) <= STEP) || this.strikeable(m)) m.kept = 0
          m.way = high && (m.kept ?? 0) > PATIENCE ? undefined : this.toward(m, high, ranged) // it backs off, by a way of its own
        }
      }
      const d = dist(m, j),
        turn = m.way ? angle(m, m.way) : angle(m, j),
        approach = m.boat && j.aboard >= 4 ? turn + (d < 34 ? 1.34 : d < 58 ? .63 : .17) : turn,
        speed = (this.has(m, 'swift') ? 1.35 : 1) * (sp?.speed ?? (m.boat ? 6.1 : m.boss ? 3.92 : m.name === 'Corsair' ? 4.6 : 3.15))
      // An ambusher lies still until you come inside its ambush range, hurt it, or its patience runs out
      if (m.lurk > 0) {
        m.lurk = d < sp!.ambush! || m.hp < m.max ? 0 : m.lurk - dt
        if (m.lurk > 0) continue
      }
      if (this.signature(m, d, dt)) continue
      // You stand on a stone it can neither climb nor strike at: it backs off out of your reach and waits there
      if (high && m.kept !== undefined && m.y === undefined && !m.dash && m.wind <= 0 && (m.kept += d < 6 || m.kept > PATIENCE ? dt : 0) > PATIENCE) {
        const room = weapons[j.weapon].reach + 2.5 - d
        m.yaw += delta(m.yaw, angle(m, j)) * clamp(dt * 7)
        m.vx = m.vz = 0
        if (room > 0) {
          const back = step(m, angle(m, this.round(m, step(j, angle(j, m), d + 5)) ?? step(j, angle(j, m), d + 5)), Math.min(room, dt * speed * rate))
          m.speed = speed * rate
          if (this.walk(m, back)) Object.assign(m, back)
        }
        continue
      }
      if (m.wind <= 0) m.yaw += delta(m.yaw, approach) * clamp(dt * (m.boat ? 1.12 : 7))
      m.timer -= dt * rate * this.aura(m)
      if (m.dash) {
        // The lunge lands at its end: a stun cancels it, a dodge avoids it, cover stops it; a skidding miss leaves it open
        const D = m.dash
        m.yaw = m.intent = D.dir
        m.speed = D.v
        const to = step(m, D.dir, D.v * dt)
        const advanced = this.walk(m, to) && (to.x - m.x) * Math.sin(D.dir) - (to.z - m.z) * Math.cos(D.dir) > 0.7 * D.v * dt // a wall ends it, a glance does not
        if (advanced) Object.assign(m, to)
        else D.left = 0
        D.left -= dt
        const near = dist(m, j)
        if (!m.heavy && !m.cuePlayed && near <= 2.6) { m.cuePlayed = true; sound.play('parry-ready') }
        if (D.left <= 0 || near < 1.15) {
          m.dash = undefined
          this.turnReadyAt = Math.max(this.turnReadyAt, s.time + .13)
          const hits = near < 1.9 && !this.barred(m, j, true) && (s.air < 0.35 || !!sp?.leap)
          if (hits && this.dodge < .045) {
            m.kept = 0
            this.damage(m.power * (m.heavy ? 1.37 : 1), m)
            if (sp?.holds && m.stun <= 0 && !this.guard && s.dying <= 0) {
              this.coil = { x: j.x, z: j.z, by: m, left: sp.holds }
              const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
              s.brief(`Held · ${touch ? 'Dodge' : s.key('dodge')} to break free`, 1.2)
            }
          } else {
            if (hits || this.dodge > .045 && this.evadeFrom && dist(m, this.evadeFrom) < 2.4) this.slip(m)
            if (sp?.skid) m.stun = .95
            m.recoverUntil = s.time + (sp?.skid ? .96 : .58)
          }
          if (s.paused) return
        }
        continue
      }
      if (m.wind > 0 || m.dash) m.vx = m.vz = 0
      if (m.wind > 0) {
        // Feint: once per swing, a non-heavy melee windup pulls back when you cover its zone
        if (!m.feinted) {
          m.feinted = true
          if (!m.heavy && !isRanged(m) && m.seen && coverage(m.zone, m.seen) === 1 && this.rng() < m.brain.feint) {
            m.wind = 0
            m.timer = m.interval * 0.5
            continue
          }
        }
        m.wind -= dt * rate
        if (!m.heavy && !m.cuePlayed && !sp?.creature && m.wind > 0 && m.wind <= this.parryWindow() && d < 5) {
          m.cuePlayed = true; sound.play('parry-ready')
        }
        if (m.wind <= 0) {
          m.action = 1
          m.timer = m.interval * (s.crouch ? 1.26 : 1)
          if (sp?.creature && !sp.slam) {
            // No pulse and no damage yet: the bite lands at the end of the dash
            const reach = Math.max(0.6, d - 0.9) + (sp.skid ? 2.2 : 0),
              total = clamp(reach / sp.lunge!, 0.16, 0.7)
            m.dash = { dir: m.intent + delta(m.intent, turn) * (sp.track ?? 1), left: total, total, v: reach / total }
            continue
          }
          this.turnReadyAt = Math.max(this.turnReadyAt, s.time + (m.heavy ? .24 : .14))
          const ranged = isRanged(m)
          if (m.heavy) {
            s.pulse('burst', 4.6, m, fire)
            sound.play('burst')
          } else if (ranged) {
            s.pulse('shot', 0.55, m, fire, m.boat ? step(m, m.intent, d) : this.shotEnd(m, m.intent, d), s.facing, undefined, d / 22)
            if (m.boat) { // a swivel gun: you see and hear which hull fired
              s.emit({ kind: 'gun', p: m, y: s.surface(m), angle: m.intent, color: fire, radius: .6 })
              sound.play('report')
            }
            if (sp?.kit?.muzzle) {
              s.pulse('burst', 1.4, m, 0xb9b2a6) // matchlock smoke
              sound.play('burst')
            }
          } else s.pulse('slash', 1.6, m, fire, undefined, m.intent, m.zone)
          const reach = strikeRange(m.range, m.heavy, ranged), halfArc = strikeWidth(m.heavy, ranged, d)
          const connects = (m.boat || !this.barred(m, j, !ranged)) && d <= reach &&
            (m.heavy ? s.air < .22 : Math.abs(delta(m.intent, turn)) <= halfArc)
          if (connects && ranged && !m.heavy) this.volleys.push({ delay: d / 22, total: d / 22, power: m.power, from: m, at: m.boat ? undefined : { x: m.x, z: m.z, y: this.feet(m) + 0.9 } })
          else if (connects && this.dodge <= .045) this.damage(m.power * (m.heavy ? 1.37 : 1), m)
          else {
            const from = this.evadeFrom, escaped = from && dist(m, from) <= reach && Math.abs(delta(m.intent, angle(m, from))) <= halfArc
            if (this.dodge > .045 && (connects || escaped)) this.slip(m)
            if (!ranged) m.recoverUntil = s.time + (m.heavy ? .78 : .45)
          }
          if (m.heavy) m.recoverUntil = Math.max(m.recoverUntil ?? 0, s.time + .62)
          if (s.paused) return
        }
        continue
      }
      // Slowly decay enemy poise when unpressured
      if (!m.boat && m.hurt <= 0 && m.poise > 0) m.poise = Math.max(0, m.poise - dt * 2.4)
      if (m.post && dist(j, m.post) > m.post.r) {
        if (m.hurt > 0) m.post = undefined // struck from off its ground: it comes for you
        else {
          if (dist(m, m.post) > 0.6) {
            m.speed = speed * rate * 0.7
            const to = step(m, angle(m, m.post), dt * m.speed)
            if (this.walk(m, to)) Object.assign(m, to)
          }
          continue
        }
      }
      // A big beast stands off by its own length: walked into, it gives ground, so the two bodies do not cross
      if (sp?.stand && d < sp.stand) {
        const back = step(m, angle(j, m), Math.min(sp.stand - d, dt * 5))
        if (this.walk(m, back)) Object.assign(m, back)
      }
      const human = !m.boat && m.y === undefined && !sp?.creature
      if (m.hop) {
        const H = m.hop, k = (s.time - H.t0) / H.dur
        if (k < 1) {
          m.speed = 6.4 * (1 - 0.8 * k)
          const to = step(m, H.dir, m.speed * dt)
          if (this.walk(m, to)) Object.assign(m, to)
          continue
        }
        m.hop = undefined
      }
      // The nimble ones get out from under a big swing, every other time and not often
      if (human && (m.name === 'Corsair' || m.name === 'Officer') && this.strike > 0.7 && this.bigStrike && d < 3 && m.timer > 0.15 && (m.swings + m.index) % 2 === 0 && s.time >= (m.hopReady ?? 0)) {
        const back = (m.swings * 7 + m.index * 3) % 20 < 11, side = (m.index + (m.swings >> 1)) % 2 ? 1 : -1
        m.hop = { id: back ? 'back' : 'side', t0: s.time, dur: 0.36, dir: angle(j, m) + (back ? 0 : -side * Math.PI / 2), side }
        m.hopReady = s.time + 5
        continue
      }
      // Tactical group AI: flanking strafe when another ally is already winding up
      const desiredRange = m.boat ? 9 : winding > 0 && !m.boss ? m.range * 1.45 : m.range * 0.81
      // A circling creature strafes around you while its timer runs
      const circling = !m.way && !!sp?.circle && d <= desiredRange && m.timer > 0.25
      // A shooter at a distance plants its feet and aims; it only starts to move about when you close on it
      const nimble = human && !m.way && !(isRanged(m) && d > 4.5)
      if (!nimble) m.vx = m.vz = 0
      if (nimble) this.footwork(m, d, desiredRange, speed * rate, rate, winding, dt)
      else if (d > desiredRange || circling || m.way) {
        m.speed = speed * rate * (circling ? 0.4 : 1)
        const flank = m.way ? 0 : circling ? (m.index % 2 === 0 ? 1.5 : -1.5) : sp?.sidle ? Math.sin(s.time * 1.7 + m.index * 2.1) * 1.05 : !m.boat && winding > 0 ? (m.index % 2 === 0 ? 0.55 : -0.55) : 0
        const to = step(m, (m.boat ? m.yaw : turn) + flank, circling ? dt * m.speed : Math.min(m.way ? dist(m, m.way) : d - 0.75, dt * m.speed))
        for (const a of this.mobs)
          if (m !== a && a.hp > 0) {
            const sep = dist(a, to)
            if (sep > 0 && sep < 1.07) {
              to.x += (to.x - a.x) * (1.07 - sep) * 0.5
              to.z += (to.z - a.z) * (1.07 - sep) * 0.5
            }
          }
        if (m.boat ? s.floor(to) < -0.13 : this.walk(m, to)) Object.assign(m, to)
      }
      // Whiff punish: a swing that hit nothing lets nearby mobs swing soon
      if (s.time < this.whiffUntil && !isRanged(m) && m.timer > WHIFF_PUNISH && d < 4) m.timer = WHIFF_PUNISH
      // Attack-token coordination: avoid unfair simultaneous 3-enemy frame-1 swings
      const canSwing = m.boat || m.boss || winding < tokens && (this.mobs.length <= 1 || winding > 0 || s.time >= this.turnReadyAt)
      const afoot = !s.below && m.y === undefined
      if (canSwing && m.timer <= 0 && d <= (m.phase > 1 ? 12 : m.range) + 0.12 && !((m.way || afoot) && this.barred(m, j, afoot && !isRanged(m)))) {
        m.swings++
        m.heavy = sp?.creature
          ? !!sp.slam || !!sp.heavyEvery && m.swings % sp.heavyEvery === 0
          : d < 4.7 && (m.boss && m.phase >= 2 || !m.boat && (m.name === 'Officer' || m.name === 'Ironclad' || !!sp?.heavyEvery) && m.swings % (sp?.heavyEvery ?? 3) === 0)
        m.wind = m.windMax = m.heavy ? Math.max(1.05, sp?.wind ?? 0) : sp?.wind ?? (m.boat ? .89 : m.boss ? .67 : m.name === 'Officer' ? .62 : .52)
        m.intent = turn
        m.feinted = false
        m.cuePlayed = false
        if (m.heavy) sound.play('tell')
        // A light swing is stepped into: momentum, so the feet carry the weight forward
        if (!m.boat && !sp?.creature && !isRanged(m) && !m.heavy && d > 1.35) {
          const v = clamp(d - 1.15, 0, 0.25) * KNOCK_DRAG
          m.kx = (m.kx ?? 0) + Math.sin(turn) * v
          m.kz = (m.kz ?? 0) - Math.cos(turn) * v
        }
        // Heavies are always high; others reroll once away from your covered zone half the time
        m.zone = m.heavy ? 'top' : pickZone(m.name, this.rng())
        if (!m.heavy && this.guard && coverage(m.zone, this.guardZone) === 1 && this.rng() < 0.5) m.zone = pickZone(m.name, this.rng())
        if (!m.boat) winding++
      }
      if (m.boat && s.sailing && d < 8 && Math.abs(s.sailSpeed) > 7) {
        this.hit(m, 68, 0, 0, true)
        s.sailSpeed *= -0.3
        this.damage(7)
      }
    }
  }
}

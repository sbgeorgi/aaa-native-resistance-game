// 0.26 The open world's shared board (Simulation.life). Chests, events, contracts, the sea floor and the HUD talk through it and never
// import each other: a system reports what was done (`did`), the HUD reads the feed, the banner and the pins.
import { earn } from './journey'
import { add, xp } from './journey'
import type { Kind } from './items'
import { itemName, RARITY_COLORS, rarityLabel, type ItemInstance, type Rarity } from './items'
import { items } from './catalog'
import type { Rank } from './packs'
import type { Simulation } from './simulation'
import type { Point } from './world'

/** What a player did that others may care about. `secret`: a hidden stash, hoard or keepsake. `dive`: a place on the sea floor found */
export type Deed = 'kill' | 'break' | 'chest' | 'gather' | 'secret' | 'event' | 'camp' | 'stronghold' | 'cache' | 'grove' | 'hamlet' | 'hunt' | 'patrol' | 'rift' | 'dive' | 'pearl' | 'contract'
export type DeedInfo = { name?: string; rank?: Rank | 'common'; boss?: boolean; undersea?: boolean; tier?: number }

/** One marker on the minimap, the compass and the Atlas. `ready` can be done now, `live` is happening now, `spent` waits or is done */
export type PinKind =
  | 'camp' | 'stronghold' | 'cache' | 'grove' | 'hunt' | 'patrol' | 'hamlet' | 'rift' // wild places
  | 'chest' | 'hoard' | 'spring' | 'event' | 'hunter' | 'lair' | 'loot'
  | 'reef' | 'wreck' | 'ruin' | 'seacave' | 'pearl' // under the sea
  | 'trial' // the start of a race, swim or descent
  | 'quest' // a side quest: its giver (ready) or where it wants you (live)
export type Pin = Point & { id: string; kind: PinKind; label: string; state: 'ready' | 'live' | 'spent'; color?: string; site?: number }

export type FeedLine = { id: number; text: string; n: number; color?: string; t: number; art?: FeedArt }
/** What the line is about: a stack's id or the piece of gear, for its picture */
export type FeedArt = string | ItemInstance
/** `t` is sim.time at the start; the HUD shows it for `hold` seconds */
export type Banner = { id: number; title: string; sub: string; tone: 'event' | 'level' | 'streak' | 'contract' | 'secret' | 'danger'; t: number; hold: number }

const FEED = 6
export class Life {
  /** Newest last. The HUD draws the last four younger than 6 s */
  feed: FeedLine[] = []
  banner: Banner | null = null
  /** The last legendary, unique or set piece to fall, for the drop banner */
  drop: { item: ItemInstance; t: number } | null = null
  private id = 0
  private waiting: Banner[] = []
  private level: number
  /** What was done this session, by deed */
  readonly tally: Partial<Record<Deed, number>> = {}
  constructor(private readonly sim: Simulation) {
    this.level = sim.j.level
  }
  /** One line in the loot feed; the same text within 3 s counts up instead of repeating */
  say(text: string, n = 1, color?: string, art?: FeedArt) {
    const t = this.sim.time, last = this.feed.find((l) => l.text === text && t - l.t < 3)
    if (last) {
      last.n += n
      last.t = t
      return
    }
    this.feed.push({ id: ++this.id, text, n, color, t, art })
    if (this.feed.length > FEED) this.feed.shift()
  }
  /** The big line at the top: an event begins, a level, a streak, a contract paid. They wait for each other */
  herald(title: string, sub = '', tone: Banner['tone'] = 'event', hold = 3.2) {
    if (this.waiting.length < 4) this.waiting.push({ id: ++this.id, title, sub, tone, t: 0, hold })
  }
  did(deed: Deed, at: Point, info: DeedInfo = {}) {
    if (this.sim.diving && (deed === 'pearl' || deed === 'dive' || deed === 'chest' || deed === 'secret')) this.sim.water.gain('dive', deed === 'pearl' ? 16 : 24)
    this.tally[deed] = (this.tally[deed] ?? 0) + 1
    this.sim.contracts.did(deed, at, info)
  }
  /** Loot on the ground at a point: `rolls` item rolls of a kind at an area level, guanín, XP and materials (which go straight to the pack) */
  spill(at: Point, o: { al?: number; rolls?: Kind[]; gold?: number; xp?: number; give?: Record<string, number>; magicFind?: number; rarity?: Rarity }) {
    const { sim } = this, j = sim.j, al = o.al ?? this.al(at)
    for (const [k, kind] of (o.rolls ?? []).entries()) {
      const turn = k * 2.4
      sim.combat.drop({ x: at.x + Math.sin(turn) * (0.7 + k * 0.12), z: at.z + Math.cos(turn) * (0.7 + k * 0.12), level: al, sure: true, rarity: o.rarity }, kind, o.magicFind ?? 0)
    }
    if (o.gold) {
      earn(j, Math.round(o.gold))
      this.say('Guanín', Math.round(o.gold), '#ffd45e')
    }
    if (o.xp) xp(j, o.xp, undefined, al)
    for (const [id, n] of Object.entries(o.give ?? {})) {
      add(j.inventory, id, n)
      this.say(items[id as keyof typeof items]?.name ?? id, n, undefined, id)
    }
    sim.persist()
  }
  /** The land's level at a point, the one its packs have */
  al(at: Point) {
    return this.sim.landLevel(at)
  }
  picked(item: ItemInstance) {
    this.say(itemName(item) + (item.rarity === 'normal' || item.rarity === 'magic' ? '' : ` (${rarityLabel(item).toLowerCase()})`), 1, RARITY_COLORS[item.rarity].hex, item)
  }
  dropped(item: ItemInstance) {
    if (item.rarity !== 'normal' && item.rarity !== 'magic' && item.rarity !== 'rare') this.drop = { item, t: this.sim.time }
  }
  /** Everything worth a marker near the hero (`r` metres), or on a whole island for the Atlas (`site`) */
  pins(r = 120, site?: number): Pin[] {
    const s = this.sim
    return [...s.props.pins(r, site), ...s.events.pins(r, site), ...s.deep.pins(r, site), ...s.errands.pins(r, site), ...s.water.pins(r, site)]
  }
  update() {
    const s = this.sim, t = s.time
    if (s.j.level > this.level) {
      this.herald(`Level ${s.j.level}`, 'Vitality restored · a point to spend', 'level')
      s.pulse('storm', 5, s.j, 0xffcf62)
    }
    this.level = s.j.level
    if (this.banner && t - this.banner.t > this.banner.hold) this.banner = null
    if (!this.banner && this.waiting.length) this.banner = { ...this.waiting.shift()!, t }
  }
}

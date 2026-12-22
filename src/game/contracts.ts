// 0.26 Three rolling contracts and the kill streak (Simulation.contracts). Life.did() reports every deed here
import { isCreature } from './bestiary'
import { items } from './catalog'
import { CACHE_MAX, openCache } from './items'
import type { Deed, DeedInfo } from './living'
import { bandOf, killXp } from './progression'
import type { Simulation } from './simulation'
import { rand, type Point } from './world'

export type ContractView = { id: string; title: string; n: number; of: number; reward: string }

/** 'charm' is read off satchel.used, not reported as a deed */
type Template = { id: string; title: string; deed: Deed | 'charm'; of: number; ok?: (info: DeedInfo) => boolean; when?: (s: Simulation) => boolean }
type Live = { id: string; t: Template; n: number; idle: number }

const CHARMS = Object.entries(items as Record<string, { kind?: string }>).filter(([, v]) => v.kind === 'Charm').map(([id]) => id)
const site = (kind: string) => (s: Simulation) => s.wilds.nearby.some((w) => w.kind === kind && s.wilds.state(w.id) === 'ready')
const sea = (s: Simulation) => s.swimming || s.shoreAhead || s.deep.pins(80).length > 0
const charmed = (s: Simulation) => CHARMS.some((id) => s.j.inventory[id])
const beast = (i: DeedInfo) => isCreature(i.name ?? '')

export const TEMPLATES: readonly Template[] = [
  { id: 'foes', title: 'Cut down 40 foes', deed: 'kill', of: 40 },
  { id: 'horde', title: 'Cut down 70 foes', deed: 'kill', of: 70 },
  { id: 'leaders', title: 'Fell 3 champions or leaders', deed: 'kill', of: 3, ok: (i) => !!i.rank && i.rank !== 'common' },
  { id: 'beasts', title: 'Put down 20 beasts', deed: 'kill', of: 20, ok: beast, when: (s) => s.packs.nearby.some((p) => p.foes.some((m) => isCreature(m.name))) },
  { id: 'steel', title: 'Beat 30 soldiers and raiders', deed: 'kill', of: 30, ok: (i) => !beast(i) },
  { id: 'smash', title: 'Smash 30 pots and crates', deed: 'break', of: 30 },
  { id: 'wreck', title: 'Smash 50 pots and crates', deed: 'break', of: 50 },
  { id: 'chests', title: 'Open 4 chests', deed: 'chest', of: 4 },
  { id: 'loot', title: 'Open 6 chests', deed: 'chest', of: 6 },
  { id: 'forage', title: 'Gather 20 finds', deed: 'gather', of: 20 },
  { id: 'stores', title: 'Gather 35 finds', deed: 'gather', of: 35 },
  { id: 'secret', title: 'Find something hidden', deed: 'secret', of: 1 },
  { id: 'event', title: 'Win the trouble nearby', deed: 'event', of: 1, when: (s) => !!s.events.view && !s.events.view.id.startsWith('event_shower') },
  { id: 'camp', title: 'Clear the camp nearby', deed: 'camp', of: 1, when: site('camp') },
  { id: 'stronghold', title: 'Take the stronghold nearby', deed: 'stronghold', of: 1, when: site('stronghold') },
  { id: 'cache', title: 'Claim the guarded cache nearby', deed: 'cache', of: 1, when: site('cache') },
  { id: 'grove', title: 'Win the grove’s blessing', deed: 'grove', of: 1, when: site('grove') },
  { id: 'hamlet', title: 'Help the hamlet nearby', deed: 'hamlet', of: 1, when: site('hamlet') },
  { id: 'hunt', title: 'Finish the hunt nearby', deed: 'hunt', of: 1, when: site('hunt') },
  { id: 'patrol', title: 'Break the patrol nearby', deed: 'patrol', of: 1, when: site('patrol') },
  { id: 'dive', title: 'Find a place under the sea', deed: 'dive', of: 1, when: sea },
  { id: 'pearl', title: 'Bring up 3 pearls', deed: 'pearl', of: 3, when: sea },
  { id: 'pearls', title: 'Bring up 6 pearls', deed: 'pearl', of: 6, when: sea },
  { id: 'sunken', title: 'Open 3 chests under the sea', deed: 'chest', of: 3, ok: (i) => !!i.undersea, when: sea },
  { id: 'depths', title: 'Find 4 places under the sea', deed: 'dive', of: 4, when: sea },
  { id: 'seabeasts', title: 'Beat 5 sea beasts', deed: 'kill', of: 5, ok: (i) => !!i.undersea, when: sea },
  { id: 'charms', title: 'Use 3 charms', deed: 'charm', of: 3, when: charmed },
  { id: 'volley', title: 'Use 5 charms', deed: 'charm', of: 5, when: (s) => CHARMS.reduce((n, id) => n + (s.j.inventory[id] ?? 0), 0) >= 5 },
]

// kills in a row: shout, move speed, XP
const STREAK = [
  [50, 'Legend of the isles', 1.15, 1.5],
  [35, 'Reef fury', 1.15, 1.4],
  [20, 'Storm-footed', 1.12, 1.3],
  [10, 'The tide is with you', 1.08, 1.2],
  [5, 'Warm blood', 1.04, 1.1],
] as const
const STALE = 240 // seconds without progress before a contract gives up its place

export class Contracts {
  get completed() {
    return this.sim.j.contracts ?? 0
  }
  set completed(n: number) {
    this.sim.j.contracts = n
  }
  /** Kills in a row and the seconds left to add one (of `window`) */
  streak = { n: 0, left: 0, window: 7, best: 0 }
  rng = rand(2602)
  private live: Live[] = []
  private recent: string[] = []
  private serial = 0
  private used = 0
  private fell: Simulation['defeat'] = null
  constructor(protected readonly sim: Simulation) {}
  get view(): ContractView[] {
    if (!this.sim.living) return []
    const prize = (this.completed + 1) % 5 ? 'a charm' : 'a war cache'
    return this.live.map((c) => ({
      id: c.id, title: c.t.title, n: c.n, of: c.t.of,
      reward: `${this.gold} guanín · ${prize}`,
    }))
  }
  /** Move speed and XP factors the streak gives now */
  get haste() { return STREAK.find((r) => this.streak.n >= r[0])?.[2] ?? 1 }
  get zeal() { return STREAK.find((r) => this.streak.n >= r[0])?.[3] ?? 1 }
  did(deed: Deed, _at: Point, info: DeedInfo) {
    if (deed === 'kill') this.kill()
    this.count(deed, info)
  }
  update(dt: number) {
    const s = this.sim, k = this.streak
    // update stops while the hero falls, so a death is read off the new defeat card
    if (s.defeat !== this.fell) (this.fell = s.defeat), (k.n = k.left = 0)
    if (k.n && (k.left -= dt) <= 0) k.n = k.left = 0
    const used = s.satchel.used
    for (; this.used < used; this.used++) this.count('charm', {})
    if (!s.living) return
    while (this.live.length < 3) this.live.push(this.draw())
    this.live.forEach((c, i) => {
      if ((c.idle += dt) > STALE) this.live[i] = this.draw(c)
    })
  }

  private get gold() {
    return 20 + 6 * this.sim.j.level
  }
  private kill() {
    const k = this.streak
    k.n++
    k.left = k.window
    k.best = Math.max(k.best, k.n)
    const at = STREAK.find((r) => r[0] === k.n)
    if (at) this.sim.life.herald(at[1], `${k.n} in a row · +${Math.round((at[3] - 1) * 100)}% XP`, 'streak', 2.2)
  }
  private count(deed: Deed | 'charm', info: DeedInfo) {
    // collected first: paying reports a deed of its own
    const done = this.live.filter((c) => {
      if (c.t.deed !== deed || (c.t.ok && !c.t.ok(info))) return false
      c.idle = 0
      return ++c.n >= c.t.of
    })
    for (const c of done) {
      this.live[this.live.indexOf(c)] = this.draw(c)
      this.pay(c)
    }
  }
  // old: the one leaving its place. No two of a deed at once, and not one of the last few again
  private draw(old?: Live): Live {
    const s = this.sim
    const open = TEMPLATES.filter((t) => !this.live.some((c) => c !== old && c.t.deed === t.deed) && t.id !== old?.t.id && (!t.when || t.when(s)))
    const fresh = open.filter((t) => !this.recent.includes(t.id))
    const pool = fresh.length ? fresh : open
    const t = pool[Math.floor(this.rng() * pool.length)]
    this.recent = [t.id, ...this.recent].slice(0, 6)
    return { id: `contract_${this.serial++}`, t, n: 0, idle: 0 }
  }
  private pay(c: Live) {
    const s = this.sim, j = s.j, al = s.landLevel(j), gold = this.gold
    const give: Record<string, number> = CHARMS.length ? { [CHARMS[Math.floor(this.rng() * CHARMS.length)]]: 1 } : {}
    const cache = ++this.completed % 5 === 0
    if (cache) {
      j.cache = [...(j.cache ?? []), ...openCache('boss', al + 1, bandOf(al), 0, j.weapon, this.rng)].slice(0, CACHE_MAX) // validJourney refuses a longer queue
      s.brief('War Cache · choose one card', 2.4)
    }
    s.life.spill(j, { al, gold, xp: killXp(al, 'foot'), give })
    s.life.herald(cache ? 'War cache earned' : 'Contract done', `${c.t.title} · +${gold} guanín`, 'contract')
    s.life.did('contract', j)
  }
}

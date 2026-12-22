// 0.26 Things that happen near you (Simulation.events): landings, runners, captives, cursed cairns, hunters
import { SPECIES } from './bestiary'
import { items } from './catalog'
import type { Kind } from './items'
import type { Pin } from './living'
import { killXp } from './progression'
import type { Prompt, Simulation } from './simulation'
import { angle, dist, ground, rand, step, tau, village, type Point } from './world'

/** One line under the quest while it runs. left: seconds, absent when it has no clock */
export type EventView = { id: string; name: string; goal: string; n: number; of: number; left?: number }

const VILLAGE = 22 // living.ts's safe ground
const AWAY = 90 // walk this far from it and it is over
const FIRST = 45 // seconds of free play outside the village before the first one
const SWIM = 4 // seconds in the water before you are "at sea": wading into the surf after a raider is not
const TYPES = ['raid', 'runner', 'captives', 'cargo', 'cairn', 'hunter'] as const
type Type = (typeof TYPES)[number] | 'shower'
type Run = {
  id: string; type: Type; name: string; goal: string; at: Point; sea: Point; site: number; al: number
  groups: number[]; step: number; n: number; of: number; t: number; until: number; beat: number
}

const LOST: Record<Type, string> = {
  raid: 'The raiders put back to sea', runner: 'The runner got away', captives: 'The guards march them off',
  cargo: 'The tide takes the cargo', cairn: 'The cairn falls quiet', hunter: 'Your hunter lost the trail', shower: 'The sun shower passes',
}
const WAVES = [['Raider', 'Raider', 'Corsair'], ['Raider', 'Corsair', 'Marksman', 'Halberdier'], ['Halberdier', 'Raider', 'Ironclad', 'Officer']]
const HUNTERS = [
  ['Mateo the Patient', 'Halberdier'], ['Lope Nine-Fingers', 'Officer'], ['Brígida Longshadow', 'Corsair'],
  ['Salt-Eyed Ruiz', 'Ironclad'], ['Old Marrow', 'Montantero'],
]
const CHARMS = Object.entries(items as Record<string, { kind?: string }>).filter(([, v]) => v.kind === 'Charm').map(([id]) => id)
const RUN = 4 // seconds the freed run before they are gone

export class Events {
  completed = 0
  rng = rand(2601)
  private run: Run | null = null
  private wait = FIRST
  private serial = 0
  private last: Type | null = null
  private swum = 0
  private freed: { at: Point; t: number } | null = null
  private readonly doubled = new WeakSet<object>() // ground items the sun shower has already seen
  constructor(protected readonly sim: Simulation) {}
  /** The running event, for the HUD */
  get view(): EventView | null {
    const r = this.run
    if (!r) return null
    const clock = r.type === 'runner' || r.type === 'shower' || (r.type === 'cairn' && r.step === 1)
    return { id: r.id, name: r.name, goal: r.goal, n: r.n, of: r.of, left: clock ? Math.max(0, r.until - r.t) : undefined }
  }
  /** Who stands bound round the stake, then runs for home when you cut them loose */
  get captives(): (Point & { yaw: number; speed: number; index: number; fade: number })[] {
    const r = this.run, f = this.freed, at = r?.type === 'captives' ? r.at : f?.at
    if (!at) return []
    const t = r?.type === 'captives' ? 0 : f!.t
    return [0, 1, 2].map((k) => {
      const yaw = (k / 3) * tau + 0.4
      return { ...step(at, yaw, 0.6 + t * 4.4), yaw, speed: t ? 4.4 : 0, index: k + 1, fade: Math.min(1, (RUN - t) / 0.8) }
    })
  }
  /** An event owns the current fight: packs and wild places start nothing */
  get busy() {
    const r = this.run
    return !!r && r.type !== 'runner' && r.groups.length > 0 && dist(this.sim.j, r.at) < 30
  }
  update(free: boolean, dt: number) {
    if (this.freed && (this.freed.t += dt) > RUN) this.freed = null
    const s = this.sim, j = s.j
    // the caller counts main islands only: the islets have events too
    if (s.location >= 8 && s.location < 26) free = s.living && !s.sailing && !s.swimming
    const safe = s.location < 8 && dist(j, village(s.location)) < VILLAGE
    // a wild place's or a patrol's fight holds the event still; only the story's ends it
    const side = s.combat.mobs.length > 0 && !s.combat.pack && s.combat.mode === 'optional'
    const story = s.combat.mobs.length > 0 && !s.combat.pack && !side
    this.swum = s.swimming ? this.swum + dt : 0
    if (free && !safe && !story) this.wait -= dt
    const r = this.run
    if (r) {
      if (!s.living || s.dying > 0 || s.sailing || story || safe || this.swum > SWIM) return this.end()
      if (side) return
      const near = this.where(r)
      if (r.type !== 'shower' && Math.min(dist(j, r.at), near ? dist(j, near) : Infinity) > AWAY) return this.end(LOST[r.type])
      r.t += dt
      return this.tick(r, dt)
    }
    // due: a pack fight may run on for a while, then the event barges in
    if (!free || safe || story || side || this.wait > 0 || s.wilds.busy || (s.inBattle && this.wait > -20)) return
    this.begin()
  }
  prompt(): Pick<Prompt, 'label' | 'use'> | null {
    const r = this.run
    if (!r || r.step !== 1 || (r.type !== 'captives' && r.type !== 'cargo') || dist(this.sim.j, r.at) > 3.5) return null
    return r.type === 'captives'
      ? { label: 'Cut the captives loose', use: () => { if (this.run === r) (this.freed = { at: r.at, t: 0 }), this.win(r, 'Captives freed', 2, ['elite']) } }
      : { label: 'Crack a crate', use: () => this.crack(r) }
  }
  pins(range: number, site?: number): Pin[] {
    const r = this.run
    if (!r || r.type === 'shower' || (site === undefined ? dist(this.sim.j, r.at) > range : r.site !== site)) return []
    return [{ x: r.at.x, z: r.at.z, id: r.id, kind: r.type === 'hunter' ? 'hunter' : 'event', label: r.name, state: 'live', color: r.type === 'hunter' ? '#ff6b5e' : '#ffd45e', site: r.site }]
  }

  private begin() {
    const deck = TYPES.filter((t) => t !== this.last) as Type[]
    for (let k = deck.length - 1; k > 0; k--) {
      const i = Math.floor(this.rng() * (k + 1))
      ;[deck[k], deck[i]] = [deck[i], deck[k]]
    }
    if (this.serial > 2 && this.last !== 'shower' && this.rng() < 0.08) deck.unshift('shower')
    for (const type of deck)
      if ((this.run = this.make(type))) {
        this.serial++
        this.last = type
        this.wait = 90 + this.rng() * 60
        return
      }
    this.wait = 10 // nowhere to put one, or no room for its foes: try again shortly
  }
  private make(type: Type): Run | null {
    const s = this.sim, j = s.j
    const beach = type === 'raid' || type === 'cargo' ? this.shore() : null
    const at = type === 'shower' ? { x: j.x, z: j.z }
      : type === 'raid' || type === 'cargo' ? beach?.at
      : type === 'hunter' ? this.land(42, 56) : this.land(22, 34)
    if (!at) return null
    const r: Run = {
      id: `event_${type}_${this.serial}`, type, name: '', goal: '', at, sea: beach?.sea ?? at, site: s.location, al: s.landLevel(at),
      groups: [], step: 0, n: 0, of: 1, t: 0, until: 180, beat: 0,
    }
    let sub = '', tone: 'event' | 'danger' = 'event'
    if (type === 'raid') {
      Object.assign(r, { name: 'Raiders on the shore', goal: 'Throw back the raiders', of: 3 })
      sub = 'Three waves from the sea'
      if (!this.wave(r)) return null
    } else if (type === 'runner') {
      Object.assign(r, { name: 'Gold Runner', goal: 'Run him down', until: 45 })
      sub = 'Catch him before he gets away'
      if (!this.call(r, at, ['Sailor'], { rank: 'champion', title: 'Gold Runner', goal: step(at, angle(j, at), 40) })) return null
    } else if (type === 'captives') {
      Object.assign(r, { name: 'Captives under guard', goal: 'Beat the guards' })
      sub = 'Free them'
      if (!this.call(r, at, ['Raider', 'Corsair', r.al < 6 ? 'Raider' : 'Halberdier', 'Officer'].slice(0, r.al < 3 ? 3 : 4), { goal: at })) return null
    } else if (type === 'cargo') {
      Object.assign(r, { name: 'Wrecked cargo', goal: 'Clear off the crabs', of: 3 })
      sub = 'The crabs found it first'
      const crab = ['Land crab', 'Reef crab'].find((n) => SPECIES[n])
      if (!this.call(r, at, Array<string>(crab ? 6 : 3).fill(crab ?? 'Alano'), { r: 4, goal: at })) return null
    } else if (type === 'cairn') {
      Object.assign(r, { name: 'Cursed cairn', goal: 'Step up to the cairn' })
      sub = 'Come close, then hold your ground'
    } else if (type === 'hunter') {
      const [name] = HUNTERS[this.serial % HUNTERS.length]
      Object.assign(r, { name, goal: 'Stand your ground', step: this.serial % HUNTERS.length })
      sub = 'Turn and face your hunter'
      tone = 'danger'
    } else {
      Object.assign(r, { name: 'Sun shower', goal: 'Dropped gear comes in pairs', until: 90 })
      sub = 'Dropped gear comes in pairs'
      for (const g of s.groundItems) this.doubled.add(g)
    }
    s.life.herald(type === 'hunter' ? `${r.name} hunts you` : r.name, sub, tone)
    return r
  }
  private tick(r: Run, dt: number) {
    const s = this.sim, j = s.j
    if (r.type === 'shower') {
      for (const g of [...s.groundItems]) {
        if (this.doubled.has(g)) continue
        this.doubled.add(g)
        const k = s.groundItems.length
        s.combat.drop({ x: g.x + 0.7, z: g.z, level: r.al, sure: true }, 'foot', 0)
        for (const twin of s.groundItems.slice(k)) this.doubled.add(twin)
      }
      if (r.t >= r.until) this.end(LOST.shower)
      return
    }
    // the cairn's clock is the one you want to run out
    if (r.t >= r.until) return r.type === 'cairn' && r.step ? this.win(r, 'The cairn sleeps', 3, ['elite', 'foot'], 1) : this.end(LOST[r.type])
    r.beat -= dt
    const alive = this.alive(r)
    if (r.type === 'raid') {
      if (alive) return
      if (r.step > r.n) {
        r.n++
        r.beat = 3
        if (r.n === r.of) return this.win(r, 'Landing broken', 4, ['foot', 'foot', 'elite'])
      } else if (r.beat <= 0 && !this.wave(r)) r.beat = 3
    } else if (r.type === 'runner') {
      if (!alive) return this.win(r, 'Runner caught', 2, ['elite'], 2)
      this.flee(r, dt)
    } else if (r.type === 'captives' || r.type === 'cargo') {
      if (r.step || alive) return
      r.groups = []
      r.step = 1
      r.until = r.t + 60
      r.goal = r.type === 'captives' ? 'Cut the captives loose' : 'Crack the crates'
    } else if (r.type === 'cairn') {
      if (r.beat <= 0) {
        r.beat = 0.8
        s.pulse('vision', 2.5, r.at, 0xb27bff)
      }
      if (!r.step) {
        if (dist(j, r.at) > 7) return
        Object.assign(r, { step: 1, t: 0, until: 40, goal: 'Stand your ground', of: 4 })
      } else if (dist(j, r.at) > 25) return this.end(LOST.cairn)
      // a wave every 10 s; n counts them
      if (r.t >= r.n * 10 && r.n < 4) {
        const names = Array<string>(r.al < 6 ? 2 : 3).fill('Cage Shade')
        if (this.call(r, step(r.at, this.rng() * tau, 8), names, { goal: r.at, r: 3 })) r.n++
        else if (!r.n) return this.end()
      }
    } else if (!r.groups.length) {
      // the hunter walks you down unseen, and shows itself at arm's length of the screen
      const d = dist(r.at, j)
      if (d > 24) {
        r.at = step(r.at, angle(r.at, j), 3 * dt)
        return
      }
      const [title, base] = HUNTERS[r.step]
      if (!this.call(r, r.at, [base], { rank: 'unique', title, level: r.al + 1, goal: j })) this.end() // you yourself, not where you stood: it stalks
    } else {
      if (!alive) return this.win(r, `${r.name} falls`, 4, ['elite', 'elite'], 2)
      const p = this.where(r)
      if (p) r.at = { x: p.x, z: p.z }
    }
  }
  // Away from you, round whatever is in the way, shedding as he goes. The stun keeps his mind off fighting; a real one stops him
  private flee(r: Run, dt: number) {
    const s = this.sim, j = s.j, p = this.where(r)
    if (!p) return
    r.at = { x: p.x, z: p.z }
    const m = [...s.combat.mobs, ...s.packs.idle].find((o) => o.hp > 0 && dist(o, p) < 0.05)
    if (r.beat <= 0) {
      r.beat = 0.6
      s.pulse('storm', 0.6, r.at, 0xffcf62) // the gold column over him
      if (dist(j, r.at) < 30 && ++r.step % 4 === 0) this.spill(r, [], 3 + r.al, 0, r.step % 12 === 0 ? 1 : 0)
    }
    if (!m) return
    const stunned = m.stun > 0.11, away = angle(j, m)
    let run = 0
    if (!stunned && dist(j, m) < 30)
      for (const turn of [0, 0.8, -0.8, 1.6, -1.6]) {
        const to = step(m, away + turn, 4.4 * dt)
        if (ground(to) < 0.3 || !s.shove(m, to)) continue
        Object.assign(m, to, { yaw: away + turn })
        run = 4.4
        break
      }
    if (!stunned) m.stun = 0.1
    Object.assign(m, { run }) // combat shows it as his walk
  }
  private crack(r: Run) {
    if (this.run !== r) return
    this.sim.pulse('spark', 1.2, r.at, 0xd9b27c)
    if (++r.n >= r.of) return this.win(r, 'Cargo saved', 2, ['foot', 'foot'], 1)
    this.spill(r, ['foot'], 6 + 2 * r.al, 0, 0)
  }
  private spill(r: Run, rolls: Kind[], gold: number, xp: number, charms: number) {
    const give: Record<string, number> = {}
    for (let k = 0; k < charms && CHARMS.length; k++) {
      const id = CHARMS[Math.floor(this.rng() * CHARMS.length)]
      give[id] = (give[id] ?? 0) + 1
    }
    this.sim.life.spill(r.at, { al: r.al, rolls, gold, xp, give })
  }
  // size: how hard it was, 2-4
  private win(r: Run, title: string, size: number, rolls: Kind[], charms = 0) {
    const gold = size * (10 + 4 * r.al)
    this.end()
    this.completed++
    this.spill(r, rolls, gold, size * 2 * killXp(r.al, 'foot'), charms)
    this.sim.life.herald(title, `+${gold} guanín`)
    this.sim.life.did('event', r.at)
  }
  private end(lost?: string) {
    for (const g of this.run?.groups ?? []) this.sim.packs.dismiss(g)
    this.run = null
    this.wait = Math.max(this.wait, 15) // a breather between two
    if (lost) this.sim.life.herald(lost)
  }
  private call(r: Run, at: Point, names: string[], o: Parameters<Simulation['packs']['summon']>[2] = {}) {
    const g = this.sim.packs.summon(at, names, { level: r.al, ...o })
    if (g) r.groups.push(g)
    return g > 0
  }
  private wave(r: Run) {
    const names = WAVES[r.n].slice(0, r.al < 4 ? 3 : 4)
    if (!this.call(r, r.sea, names, { goal: r.at, rank: r.n === 2 ? 'leader' : undefined })) return false
    r.step = r.n + 1
    return true
  }
  private alive(r: Run) {
    return r.groups.reduce((n, g) => n + this.sim.packs.alive(g), 0)
  }
  private where(r: Run) {
    for (const g of r.groups) {
      const p = this.sim.packs.whereabouts(g)
      if (p) return p
    }
    return null
  }
  private clear(p: Point) {
    return dist(p, village(this.sim.location)) > VILLAGE + 14
  }
  private land(min: number, max: number): Point | null {
    const j = this.sim.j
    for (let i = 0; i < 40; i++) {
      const p = step(j, j.yaw + (this.rng() - 0.5) * (i < 20 ? 2.4 : tau), min + this.rng() * (max - min))
      if (ground(p) > 0.35 && Math.abs(ground(p) - ground(j)) < 6 && this.clear(p)) return p
    }
    return null
  }
  private shore(): { at: Point; sea: Point } | null {
    const j = this.sim.j, turn = this.rng() * tau
    for (let k = 0; k < 16; k++) {
      const yaw = turn + (k / 16) * tau
      for (let d = 22; d <= 64; d += 3) {
        const sea = step(j, yaw, d)
        if (ground(sea) >= -0.3) continue
        const at = step(j, yaw, d - 4)
        if (ground(at) > 0.15 && this.clear(at)) return { at, sea }
        break
      }
    }
    return null
  }
}

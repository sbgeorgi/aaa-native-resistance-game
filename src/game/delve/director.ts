import { angle, dist, step, type Point } from '../world'
import type { Coffer, Simulation } from '../simulation'
import type { Mob } from '../combat'
import { AFFIXES, type AffixId } from '../packs'
import { STORY_AL } from '../progression'
import type { Room } from '../dungeon-plan'
import { dungeonFor, type Dungeon } from '../dungeon'
import { creatureGate } from '../bestiary'
import { has, maxHp, maxSpirit, storyLevel, xp } from '../journey'
import { bandOf, killXp, pickCurrency } from '../progression'
import { CACHE_MAX, openCache } from '../items'
import { gemDrop } from '../items/loot'
import { hash32, mulberry32 } from '../items/craft'
import { header } from '../places'
import { sound } from '../sound'
import { LORE } from './lore'
import { Rite, type RiteEvent } from './rites'
import { TEMPLES, MAX_ALIVE, NEXT_WAVE_AT, starBeam, steps, warded, type Wave } from './temples'
import { KEG, TRAP, TRAP_HIT, TRAP_NAME, trapBites, trapState } from './traps'
import { chestGold, delveAl, hoardCaches, hoardFall, hoardReliquary, hoardWarden, newDelve, offer, omenFx } from './rules'
import type { DelveView, Keg, RitePart, RoomState, Run, Tally } from './view'

// The one writer of a temple floor in play. Everything it must remember is in run.done (or j.spent without a run),
// so a reload or a death simply builds it again.

const DANGER = 0xff5a2a // one danger colour in every temple
const STAR = { name: 'Starlight', power: 0 }
const LIMIT = MAX_ALIVE - 1 // j.fights records hold 8 foes (validJourney)
// Temple foes are tougher than the land's: a floor is meant to last 6-9 minutes and a warden 45-90 s (tools/delve-run-check.cjs)
const FOE_HP = 1.5
const WARDEN_HP = [3.5, 4, 5.2, 4.2, 4, 4.6, 4.8, 6]
const WARDEN_POWER = 0.62 // wardens hit softer than their guardian's numbers: a longer fight must not be a deadlier one
const PACK_ROOMS = ['hall', 'crossing', 'flood', 'vault']
// A new hero's two temples go easy at depth 1; below it foes hit harder by the floor rather than by their life
const EASE = [0.65, 0.6]
const DEPTH_POWER = 0.06
const OVER_STORY = 0.07 // per level past the story's last: the endgame tables would triple a warden between one floor and the next
const NAMED = new WeakMap<Simulation, Map<string, number>>() // when each room was last named
const VERB: Partial<Record<RitePart['kind'], string>> = {
  mirror: 'Turn the mirror', wheel: 'Turn the wheel', lever: 'Pull the lever', stone: 'Touch the stone', brazier: 'Light the hearth', anchor: 'Study the anchor',
}
const TEMPLE_SUBS = () => new Set(Array.from({ length: 8 }, (_, i) => header(i)))
type Fight = { kind: 'pack' | 'seal' | 'curse'; room: Room; foes: Mob[]; wave: number; chest?: number }
export type DelvePrompt = { label: string; use: () => void; fight?: boolean } // fight: stays usable with foes standing

const inside = (p: Point, r: Room, margin = 0) => Math.abs(p.x - r.x) < r.w / 2 - margin && Math.abs(p.z - r.z) < r.d / 2 - margin

/** Pays the hoard of the run in play and ends the run; the card to show for it */
export function bank(s: Simulation): Tally | null {
  const j = s.j,
    run = j.delve?.run
  if (!run) return null
  const al = delveAl(j, run.depth),
    caches = hoardCaches(run)
  if (run.gold) s.life.spill(j, { al, gold: run.gold })
  for (let i = 0; i < caches; i++) j.cache = [...(j.cache ?? []), ...openCache('boss', al + 1, bandOf(al), 0, j.weapon, s.combat.rng)].slice(0, CACHE_MAX)
  delete j.delve!.run
  s.persist()
  // the card counts what the floor paid as it went (chests, pots, coin from foes) together with the hoard
  return { site: run.site, depth: run.depth, secs: run.secs, slain: run.slain, gold: run.gold + (run.paid ?? 0), caches, fell: false }
}

export class Director implements DelveView {
  readonly dungeon: Dungeon
  readonly story: boolean
  readonly site: number
  rooms: RoomState[]
  gates: number[]
  rite: Rite
  kegs: (Keg & { home: Point; back: number })[] = []
  chests: number[]
  tablets: boolean[]
  warden: DelveView['warden'] = null
  objective: DelveView['objective'] = { text: '', at: null }
  summary: Tally | null = null
  private mine: boolean // this floor is a run's own
  private fight: Fight | null = null
  private boss: Mob | null = null
  private spawned = new Set<Mob>()
  private met = new Set<number>() // rooms whose pack has come
  private slept = new Map<number, { names: string[]; champion: boolean }>() // who is left of a pack you walked away from
  private carried: Keg | null = null
  private bitten = new WeakMap<object, number>()
  private warned: boolean[] = []
  private tellAt = 0
  private boonAt = 0
  private ask = 0 // when to put the deeper-or-surface choice up
  private pending = false // the tally waits for the panel that asked for it to close
  // the warden's conductor
  private k = 0
  private next = 2.5
  private act = 0
  private rush: { in: number; yaw: number; left: number } | null = null

  private purse = 0 // guanín in hand at the last tick, to count what the run pays

  constructor(private sim: Simulation) {
    const j = sim.j
    this.purse = j.gold
    this.site = j.cave
    this.dungeon = dungeonFor(j)
    this.mine = j.delve?.run?.site === j.cave
    const plan = this.dungeon.plan,
      run = this.run
    this.story = plan.story
    this.rooms = plan.rooms.map((r) => (this.done('r' + r.id) ? 'clear' : 'unseen'))
    this.chests = plan.chests.map((c) => (this.done('c' + c.id) ? 1 : 0))
    this.tablets = plan.steles.map((_, n) => !!j.delve?.lore.includes(this.site * 3 + n))
    this.rite = new Rite(TEMPLES[this.site].rite, plan.riteRoom, plan, run?.seed ?? 0)
    if (run ? this.done('rite') : has(j, `ruin_${this.site}`)) this.rite.solve()
    for (const g of plan.gates) if (this.wants(g.id)) plan.openGate(g)
    else plan.shutGate(g)
    this.gates = plan.gates.map((g) => (g.open ? 1 : 0))
    const spots = [...this.rite.kegSpots]
    const b = plan.boss,
      rim = Math.min(b.w, b.d) / 2 - 2.4
    for (let i = 0; i < (run ? (TEMPLES[this.site].kegs ?? 0) : 0); i++) spots.push(plan.nearest(step(b, Math.PI / 4 + (i * Math.PI) / 2, rim)))
    this.kegs = spots.map((p, id) => ({ id, x: p.x, z: p.z, y: plan.floor(p), fuse: 0, gone: false, home: { x: p.x, z: p.z }, back: 0 }))
    for (const k of this.kegs) this.stand(k)
    this.warden = run ? { name: LORE[this.site].warden.name, title: LORE[this.site].warden.title, phase: 1, alive: !this.done('warden') } : null
    this.objective = this.guide()
    // a banner still waiting from another temple is dropped
    const life = sim.life
    life['waiting'] = life['waiting'].filter((b) => !TEMPLE_SUBS().has(b.sub))
    if (TEMPLE_SUBS().has(life.banner?.sub ?? '')) life.banner = null
  }

  get run(): Run | null {
    return (this.mine && this.sim.j.delve?.run) || null
  }
  private get al() {
    return this.run ? delveAl(this.sim.j, this.run.depth) : storyLevel(this.sim.j)
  }
  private get fx() {
    return this.run ? omenFx(this.run) : null
  }
  private get haste() {
    return 1 / (this.fx?.trapPeriod ?? 1)
  }
  trap(n: number, t: number) {
    return trapState(this.dungeon.plan.traps[n], t, this.haste)
  }
  private done(key: string) {
    const run = this.run
    return run ? run.done.includes(key) : this.sim.j.spent.includes(`tomb_${this.site}_${key}`)
  }
  private mark(key: string) {
    const run = this.run
    if (this.done(key)) return
    if (run) run.done.push(key)
    else this.sim.j.spent.push(`tomb_${this.site}_${key}`)
    this.sim.persist()
  }
  private wants(id: number) {
    const g = this.dungeon.plan.gates[id],
      run = this.run
    if (!run) return true
    if (g.kind === 'sealed') return run.seals >= 2
    if (g.kind === 'cracked') return this.done('g' + id)
    return !(this.fight?.kind === 'seal' && g.room === this.fight.room.id)
  }

  // ---------------------------------------------------------------- the tick
  tick(dt: number) {
    const s = this.sim,
      j = s.j,
      c = s.combat
    if (j.cave < 0) {
      // only the tally outlives the climb
      if (this.pending) {
        this.pending = false
        s.menu({ type: 'tally' })
      } else s.delve = null
      return
    }
    const plan = this.dungeon.plan,
      run = this.run
    if (run) {
      run.secs += dt
      if (j.gold > this.purse) run.paid = (run.paid ?? 0) + j.gold - this.purse
    }
    this.purse = j.gold
    for (const m of this.spawned)
      if (m.hp <= 0) {
        this.spawned.delete(m)
        if (run) run.slain++
      }
    for (const r of plan.rooms) {
      if (!inside(j, r)) continue
      if (this.rooms[r.id] === 'unseen') {
        this.rooms[r.id] = 'seen'
        this.name(r.kind)
      }
    }
    this.fights()
    if (run) {
      this.seal()
      this.guardian()
    } else this.patrol()
    if (dist(j, plan.riteRoom) < 30) this.apply(this.rite.step(dt, j, c.live))
    this.traps()
    this.starlight()
    this.powder(dt)
    this.charge(dt)
    for (const g of plan.gates) {
      const open = this.wants(g.id)
      if (open !== g.open) {
        if (open) plan.openGate(g)
        else plan.shutGate(g)
        sound.play('gate')
        if (open && g.kind === 'sealed') s.brief('The warden’s door grinds open', 3, true)
      }
      const to = g.open ? 1 : 0
      this.gates[g.id] += Math.max(-dt * 1.4, Math.min(dt * 1.4, to - this.gates[g.id]))
    }
    for (const chest of plan.chests) if (this.done('c' + chest.id)) this.chests[chest.id] = Math.min(1, this.chests[chest.id] + dt * 1.6)
    this.objective = this.guide()
    this.boon()
    if (run?.offer?.length && !c.mobs.length && s.time >= this.boonAt && !s.paused) s.menu({ type: 'boon' })
    else if (this.ask && s.time >= this.ask && !s.paused) {
      this.ask = 0
      this.choose()
    }
  }

  // names the room just entered, not one still waiting its turn, and not the same name twice in a minute
  private name(kind: Room['kind']) {
    const s = this.sim,
      life = s.life,
      sub = header(this.site),
      title = LORE[this.site].rooms[kind],
      named = NAMED.get(s) ?? new Map<string, number>()
    NAMED.set(s, named)
    if (s.time - (named.get(sub + title) ?? -99) < 60) return
    named.set(sub + title, s.time)
    life['waiting'] = life['waiting'].filter((b) => !TEMPLE_SUBS().has(b.sub))
    if (TEMPLE_SUBS().has(life.banner?.sub ?? '')) life.banner = null
    life.herald(title, sub, 'contract')
  }

  // ---------------------------------------------------------------- foes
  private get ease() {
    const d = this.run?.depth ?? 1
    // the Salt Archive's sentinels and its ranged pair hit hardest at any depth
    return (this.site === 4 ? 0.82 : 1) * (d === 1 ? (EASE[this.site] ?? 1) : 1 + DEPTH_POWER * (d - 1))
  }
  /** The level foes are built at, and what the levels past it multiply */
  private get grade() {
    const al = this.al,
      level = storyLevel(this.sim.j) <= STORY_AL ? Math.min(al, STORY_AL) : al
    return { level, over: 1 + OVER_STORY * (al - level) }
  }
  /** Foes of this floor take the field, or join the fight standing on it */
  private field(names: string[], at: Point, key: string, champion?: Wave['champion']): Mob[] {
    const s = this.sim,
      c = s.combat,
      { level: al, over } = this.grade,
      fx = this.fx
    delete s.j.fights?.[key]
    if (!c.mobs.length) {
      c.start(champion?.foe ?? names[0], 1, at, 'optional', key, al)
      if (!c.mobs.length) return []
      c.mobs = []
    } else c.mobs = c.mobs.filter((m) => m.hp > 0)
    const list = champion ? [champion.foe, ...names] : names,
      out: Mob[] = []
    for (const [i, name] of list.entries()) {
      if (c.mobs.length >= LIMIT) break
      const m = c.foe(name, i, step(at, (i / list.length) * Math.PI * 2, i ? 2.8 : 0), al)
      c.seat(m, at)
      m.max = m.hp = Math.round(m.max * FOE_HP * over)
      m.power = Math.round(m.power * this.ease * over)
      const affix: AffixId | undefined = i ? undefined : (champion?.affix ?? (fx?.champions ? 'swift' : undefined))
      if (affix) c.promote(m, al, 'champion', [affix])
      if (fx?.volatile) m.traits = [...(m.traits ?? []), 'volatile']
      c.mobs.push(m)
      this.spawned.add(m)
      out.push(m)
    }
    return out
  }
  private ready(names: string[]) {
    return creatureGate.check(names) !== 'loading'
  }
  private pack(n: number) {
    const roster = TEMPLES[this.site].roster
    return Array.from({ length: Math.min(8, Math.round(n * (this.fx?.pack ?? 1))) }, (_, i) => roster[i % roster.length])
  }
  // Rooms wake their packs on sight, one fight at a time; a fight ends when all it brought is down
  private fights() {
    const s = this.sim,
      j = s.j,
      f = this.fight,
      run = this.run
    if (f) {
      const alive = f.foes.filter((m) => m.hp > 0)
      const all = this.waves,
        waves = f.kind === 'pack' ? 1 : all.length
      // sentries left well behind go back to sleep, so the next room is free to wake
      const left = alive.length > 0 && alive.every((m) => m.post && dist(j, m.post) > m.post.r + 8)
      if (left || (alive.length && !alive.some((m) => s.combat.mobs.includes(m)))) {
        this.sleep() // left behind, or it gave up the chase: the room waits again
      } else if (f.wave + 1 < waves && alive.length <= (f.wave ? 0 : NEXT_WAVE_AT)) {
        const w = all[++f.wave],
          foes = this.field(this.pack(w.foes.length), f.room, `tomb_${this.site}_${f.room.id}`, w.champion)
        f.foes.push(...foes)
        if (w.champion && foes[0]) s.brief(`${foes[0].title ?? foes[0].name} · ${AFFIXES[w.champion.affix].text}`, 4, true)
        sound.play('gate')
      } else if (!alive.length) {
        this.fight = null
        this.won(f)
      }
      return
    }
    if (!run || s.combat.mobs.length) return
    const plan = this.dungeon.plan
    for (const r of plan.rooms) {
      // guards stand at the rite until it is solved and a patrol walks the trap gallery: both are met only from inside
      const guard = r === plan.riteRoom,
        inner = guard || r.kind === 'gauntlet'
      if (!(inner || PACK_ROOMS.includes(r.kind)) || (guard && this.rite.solved) || r === plan.curseRoom || this.met.has(r.id) || this.done('r' + r.id)) continue
      if (!(inside(j, r, 0.5) || (!inner && dist(j, r) < Math.max(r.w, r.d) / 2 + 4 && !s.blocked(j, r, false)))) continue
      const was = this.slept.get(r.id),
        names = was?.names ?? this.pack(inner ? 2 : r.kind === 'vault' ? 2 + Math.floor(this.site / 4) : 3 + Math.floor(this.site / 3))
      const champion = r.kind === 'vault' && was?.champion !== false ? TEMPLES[this.site].waves[1].champion : undefined // a vault is worth a champion
      if (!this.ready(champion ? [...names, champion.foe] : names)) return
      const foes = this.field(names, r, `tomb_${this.site}_${r.id}`, champion)
      if (!foes.length) return
      this.met.add(r.id)
      this.rooms[r.id] = 'live'
      this.fight = { kind: 'pack', room: r, foes, wave: 0 }
      // the gallery patrol and a vault's keepers hold their ground: you may step out and breathe
      if (!guard && (inner || r.kind === 'vault')) {
        for (const m of foes) m.post = { x: r.x, z: r.z, r: Math.max(r.w, r.d) / 2 + 1 }
        s.brief('They will not leave this room · step out to breathe', 3.5)
      }
      return
    }
  }
  /** The live fight ends unwon: its foes go and the room waits again, for the survivors only */
  private sleep() {
    const s = this.sim,
      f = this.fight
    if (!f) return
    if (f.kind === 'pack') {
      // a half-cleared vault must not hand out its champion twice
      const champion = f.room.kind === 'vault' && f.foes[0].hp > 0
      this.slept.set(f.room.id, { names: f.foes.filter((m, i) => m.hp > 0 && !(champion && !i)).map((m) => m.name), champion })
    }
    s.combat.mobs = s.combat.mobs.filter((m) => !f.foes.includes(m))
    delete s.j.fights?.[`tomb_${this.site}_${f.kind === 'curse' ? 'curse' : f.room.id}`]
    this.met.delete(f.room.id)
    if (this.rooms[f.room.id] === 'live') this.rooms[f.room.id] = 'seen'
    this.fight = null
  }
  private get waves() {
    const t = TEMPLES[this.site]
    return this.site < 2 && (this.run?.depth ?? 1) === 1 ? t.waves : [...t.waves, t.last]
  }
  private seal() {
    const s = this.sim,
      r = this.dungeon.plan.sealRoom
    if (this.done('r' + r.id) || this.fight?.kind === 'seal' || !inside(s.j, r, 2.2)) return
    const t = TEMPLES[this.site]
    if (!this.ready([...t.roster, ...this.waves.flatMap((w) => (w.champion ? [w.champion.foe] : []))])) return
    this.sleep()
    s.combat.mobs = [] // nothing is left outside the gates: the hall could never be cleared
    const foes = this.field(this.pack(t.waves[0].foes.length), r, `tomb_${this.site}_${r.id}`)
    if (!foes.length) return
    this.rooms[r.id] = 'live'
    this.fight = { kind: 'seal', room: r, foes, wave: 0 }
    s.brief('The gates fall', 2.6, true)
  }
  // what was walled in with the hoard comes out when the wall goes
  private ambush(room: Room) {
    const names = this.pack(3)
    if (this.fight || !this.ready(names)) return
    const foes = this.field(names, room, `tomb_${this.site}_${room.id}`)
    if (!foes.length) return
    this.met.add(room.id)
    this.fight = { kind: 'pack', room, foes, wave: 0 }
    this.sim.brief('Something stirs behind the stone', 2.6, true)
  }
  private won(f: Fight) {
    const s = this.sim,
      run = this.run
    if (f.kind === 'curse') return this.open(f.chest!)
    this.rooms[f.room.id] = 'clear'
    this.mark('r' + f.room.id)
    if (f.kind !== 'seal' || !run) return
    run.seals = Math.min(2, run.seals + 1)
    s.life.spill(f.room, { al: this.al, rolls: ['elite'], give: { [pickCurrency(this.al, this.al, s.combat.rng)]: 1 } })
    this.sealWon()
  }
  private sealWon() {
    sound.play('seal')
    this.sim.brief(`Tide Seal won · ${this.run!.seals}/2`, 3, true)
    this.boon()
  }
  private boon() {
    const run = this.run
    if (!run || run.offer?.length) return // tick asks again once the pending card is taken
    const given = run.done.filter((k) => /^boon\d$/.test(k)).length
    // one per seal, and one more for the shrine (marked before it asks)
    if (given >= run.seals + (run.done.includes('sh') ? 1 : 0)) return
    run.done.push(`boon${given}`)
    const pick = offer(run, mulberry32(hash32(`${run.seed}:${run.done.length}`)))
    if (pick.length) run.offer = pick
    this.boonAt = Math.max(this.boonAt, this.sim.time + 1.4)
    this.sim.persist()
  }
  // Without a run (story visit, old save) light patrols walk the halls no story beat stands in
  private patrol() {
    const s = this.sim,
      j = s.j,
      goal = s.goal
    if (s.task?.kind === 'fight' && s.questPresent && goal && dist(j, goal) < 16) {
      // the story takes over: the patrol melts away
      if (this.fight) s.combat.mobs = s.combat.mobs.filter((m) => !this.fight!.foes.includes(m))
      this.fight = null
      return
    }
    if (this.fight || s.combat.mobs.length) return
    const plan = this.dungeon.plan,
      beats = Object.values(plan.beats).flat()
    for (const r of plan.rooms) {
      if (!['hall', 'crossing'].includes(r.kind) || r === plan.riteRoom || this.met.has(r.id) || this.done('r' + r.id)) continue
      if (!inside(j, r, 0.5) || beats.some((p) => dist(p, r) < Math.max(r.w, r.d) / 2 + 6)) continue
      const names = this.pack(2)
      if (!this.ready(names)) return
      const foes = this.field(names, r, `tomb_${this.site}_${r.id}`)
      if (!foes.length) return
      this.met.add(r.id)
      this.fight = { kind: 'pack', room: r, foes, wave: 0 }
      return
    }
  }

  // ---------------------------------------------------------------- the rite
  private apply(events: RiteEvent[]) {
    const s = this.sim,
      j = s.j
    for (const e of events) {
      if (e === 'solved') {
        sound.play('seal')
        if (!has(j, `ruin_${this.site}`)) s.solveRuin(this.site)
        const run = this.run
        if (run && !this.done('rite')) {
          this.mark('rite')
          run.seals = Math.min(2, run.seals + 1)
          this.sealWon()
        }
      } else if (e === 'tick') {
        const singing = this.rite.kind === 'echo' && this.rite.parts.find((p) => p.glow > 0.9)
        sound.play(singing ? (`note${singing.mark as 0 | 1 | 2 | 3}` as const) : 'clink')
      } else if (e === 'fail') sound.play('crash')
      else if ('spawn' in e) {
        if (this.fight?.kind === 'seal' || this.boss) continue // nothing gets in behind shut gates
        const names = Array<string>(e.n).fill(e.spawn)
        if (this.ready(names)) {
          const foes = this.field(names, this.dungeon.plan.riteRoom, `tomb_${this.site}_rite`)
          this.fight?.foes.push(...foes)
        }
      } else if ('hurt' in e) s.combat.mark(e.hurt, e.hurt.r, e.hurt.arm, { name: 'The rite', power: 0 }, DANGER, e.hurt.share, e.hurt)
      else s.brief(e.brief, 2.6, true)
    }
  }

  // ---------------------------------------------------------------- traps and powder
  private traps() {
    const s = this.sim,
      j = s.j,
      c = s.combat,
      t = s.time,
      haste = this.haste
    for (const [n, trap] of this.dungeon.plan.traps.entries()) {
      if (dist(trap, j) > 40) continue
      if (trap.type !== 'pendulum') {
        const warn = trapState(trap, t, haste).tell > 0.05
        if (warn && !this.warned[n] && t >= this.tellAt && dist(trap, j) < 9) {
          this.tellAt = t + 0.5
          sound.play('tell')
        }
        this.warned[n] = warn
      }
      if (t >= (this.bitten.get(j) ?? 0) && !s.dying && trapBites(trap, j, s.air, t, haste)) {
        this.bitten.set(j, t + TRAP.lockout)
        if (c.dodge > 0.045) c.slip()
        else {
          c.damage((TRAP_HIT[trap.type] / 100) * maxHp(j) * (this.fx?.power ?? 1))
          c.lastHitBy = TRAP_NAME[trap.type]
          if (s.paused || s.dying > 0) return
        }
      }
      for (const m of c.live) {
        if (t < (this.bitten.get(m) ?? 0) || !trapBites(trap, m, 0, t, haste)) continue
        this.bitten.set(m, t + TRAP.foeLockout)
        c.hit(m, m.boss ? Math.max(TRAP.boss, m.max * 0.02) : Math.max(TRAP.foe, m.max * 0.2), 0, angle(trap, m), true, 0, false)
        if (!m.boss) m.stun = Math.max(m.stun, TRAP.stun)
      }
    }
  }
  // Star Temple: a beam turns for ever in the middle of the gallery while the hero is near it
  private starlight() {
    if (this.site !== 5) return
    const s = this.sim,
      c = s.combat,
      room = this.dungeon.plan.rooms.find((r) => r.kind === 'gauntlet')
    if (!room) return
    const near = dist(s.j, room) < 20,
      lit = c.hazards.some((h) => h.from === STAR)
    if (near && !lit) {
      const b = starBeam(room, Math.min(room.w, room.d) / 2 - 0.3)
      c.mark(b, b.r, b.arm, STAR, DANGER, b.share, b)
    } else if (!near && lit) c.hazards = c.hazards.filter((h) => h.from !== STAR)
  }
  /** A swing near a pot or crate breaks it; on a run one in five holds coin */
  strike(p: Point, r: number) {
    const s = this.sim,
      plan = this.dungeon.plan,
      run = this.run
    for (const u of plan.urns) {
      if (dist(u, p) > r || !plan.solids.some((v) => Math.abs(v.x - u.x) < 0.02 && Math.abs(v.z - u.z) < 0.02)) continue
      plan.dropSolid(u)
      sound.play('crash')
      s.pulse('burst', 0.8, u, 0xcbb894)
      // the floor is rebuilt on a reload, so a paying pot is remembered
      if (run && hash32(`${run.seed}:u${u.id}`) % 5 === 0 && !this.done(`u${u.id}`)) {
        this.mark(`u${u.id}`)
        s.life.spill(u, { al: this.al, gold: 4 * (1 + this.al / 12) })
      }
    }
  }
  private powder(dt: number) {
    const s = this.sim,
      j = s.j,
      plan = this.dungeon.plan
    if (this.carried) Object.assign(this.carried, { x: j.x, z: j.z, y: plan.floor(j) + 0.9 })
    for (const keg of this.kegs) {
      if (keg.gone) {
        if ((keg.back -= dt) <= 0) {
          Object.assign(keg, keg.home, { y: plan.floor(keg.home), gone: false, fuse: 0 })
          this.stand(keg)
        }
      } else if (keg.fuse > 0 && (keg.fuse -= dt) <= 0) this.burst(keg)
    }
  }
  /** A keg at rest holds bodies off; in her arms or burst it does not */
  private stand(k: Point) {
    this.dungeon.plan.addSolid({ x: k.x, z: k.z, r: 0.36, h: 0.85 })
  }
  private burst(keg: Director['kegs'][number]) {
    const s = this.sim,
      c = s.combat,
      plan = this.dungeon.plan
    if (this.carried !== keg) plan.dropSolid(keg)
    Object.assign(keg, { gone: true, fuse: 0, back: 7 })
    if (this.carried === keg) this.carried = null // a charge can burst it in your arms
    s.pulse('burst', KEG.foeR, keg, 0xffab62)
    sound.play('burst')
    for (const m of [...c.live]) {
      if (dist(m, keg) > KEG.foeR) continue
      c.hit(m, m.boss ? m.max * 0.04 : Math.max(KEG.foeDmg, m.max * 0.3), 1, angle(keg, m), true, 0, false)
      if (m === this.boss) this.stagger(m)
    }
    if (dist(s.j, keg) < KEG.heroR && c.dodge <= 0.045) {
      c.damage((KEG.heroDmg / 100) * maxHp(s.j))
      c.lastHitBy = 'Powder'
    }
    for (const other of this.kegs) if (!other.gone && !other.fuse && other !== this.carried && dist(other, keg) <= KEG.chain) other.fuse = KEG.fuse
    for (const g of plan.gates) if (g.kind === 'cracked' && !g.open && dist(g, keg) < KEG.foeR) this.mark('g' + g.id)
    this.apply(this.rite.blast(keg))
  }

  // ---------------------------------------------------------------- the warden
  private guardian() {
    const s = this.sim,
      c = s.combat,
      run = this.run!,
      plan = this.dungeon.plan,
      lore = LORE[this.site].warden
    const m = this.boss
    if (m) {
      if (m.hp > 0 && c.mobs.includes(m)) return
      this.boss = null
      c.hazards = c.hazards.filter((h) => h.from !== m)
      this.rush = null
      if (m.hp > 0) return
      this.mark('warden')
      this.boonAt = s.time + 3.5 // a card still owed does not cover the death
      this.rooms[plan.boss.id] = 'clear'
      this.warden = { name: lore.name, title: lore.title, phase: 3, alive: false }
      hoardWarden(run, this.al)
      const best = (s.j.delve ??= newDelve()).best
      best[this.site] = Math.max(best[this.site], run.depth)
      s.brief(`“${lore.fall}”`, 4, true)
      sound.play('seal')
      return
    }
    if (this.done('warden') || run.seals < 2 || !inside(s.j, plan.boss, 1.5)) return
    const g = TEMPLES[this.site].guardian,
      names = [g.foe, TEMPLES[this.site].summon ?? g.foe]
    if (!this.ready(names)) return
    this.sleep()
    c.mobs = [] // stragglers do not follow into the warden's hall
    delete s.j.fights?.[`warden_${this.site}`]
    const { level, over } = this.grade
    const boss = c.startBoss(g.foe, plan.boss, {
      hp: g.hp * WARDEN_HP[this.site] * (TEMPLES[this.site].ward ? 0.65 : 1), scale: g.scale, tint: g.tint, title: lore.name, level, reward: `warden_${this.site}`, script: this.script,
    })
    if (!boss) return
    boss.power *= WARDEN_POWER * this.ease * over
    boss.max = Math.round(boss.max * over)
    boss.hp = Math.round(boss.hp * over)
    this.boss = boss
    this.spawned.add(boss)
    this.k = this.act = 0
    this.next = 2.5
    this.rooms[plan.boss.id] = 'live'
    s.brief(`“${lore.intro}”`, 4, true)
    sound.play('warden')
  }
  private script = (m: Mob, stage: number, dt: number) => {
    const s = this.sim,
      c = s.combat
    const recovering = (m.recoverAt ?? Infinity) <= s.time && (m.recoverUntil ?? 0) > s.time
    m.ward = warded(this.site, s.time) && !recovering
    if (this.warden && this.warden.phase !== stage) this.warden = { ...this.warden, phase: stage }
    if (m.stun > 0) {
      this.act = 0
      this.rush = null
      return false
    }
    this.next -= dt
    if (this.act > 0) {
      this.act -= dt
      return true
    }
    if (this.next > 0 || dist(m, s.j) > 24) return false
    const move = steps(this.site, stage, this.k++, m, s.j)
    for (const shape of move.shapes) c.mark(shape, shape.r, shape.arm, m, DANGER, shape.share * WARDEN_POWER * this.ease * (this.fx?.power ?? 1), shape)
    const cast = Math.max(.6, ...move.shapes.map((h) => h.arm)) + (move.move === 'charge' ? .52 : 0)
    const recovery = Math.max(1.15, move.recover)
    m.recoverAt = s.time + cast
    m.recoverUntil = m.recoverAt + recovery
    this.act = cast + recovery
    this.next = Math.max(move.next + cast * .85, this.act + .42)
    m.yaw = angle(m, s.j)
    if (move.shapes.length) sound.play('tell')
    if (move.move === 'charge') {
      this.rush = { in: move.shapes[0].arm, yaw: move.shapes[0].yaw!, left: Math.min(19, dist(m, s.j) + 5) }
    }
    if (move.summon && this.ready([move.summon.name]))
      this.field(Array<string>(move.summon.n).fill(move.summon.name), this.dungeon.plan.boss, `tomb_${this.site}_adds`)
    return true
  }
  // the charge lands after its telegraph: a fast step along the line, stopped by stone or a keg
  private charge(dt: number) {
    const r = this.rush,
      m = this.boss
    if (!r || !m || (r.in -= dt) > 0) return
    const go = Math.min(r.left, dt * 34),
      to = step(m, r.yaw, go),
      before = { x: m.x, z: m.z }
    const { j, combat } = this.sim
    this.dungeon.confine(to, before)
    if (combat.dodge <= 0.045 && dist(to, j) < 0.34 + combat.width(m) && dist(to, j) < dist(m, j)) { // it runs into her
      Object.assign(to, before)
      r.left = 0
    }
    Object.assign(m, to)
    r.left -= go
    const keg = this.kegs.find((k) => !k.gone && dist(k, m) < 1.8)
    if (keg) this.burst(keg)
    if (r.left <= 0 || dist(before, m) < go * 0.5) this.rush = null
  }
  private stagger(m: Mob) {
    m.stun = 2.6
    m.ward = false
    m.recoverAt = this.sim.time
    m.recoverUntil = this.sim.time + 2.6
    this.act = 0
    this.rush = null
    this.next = 3.4
    this.sim.combat.hazards = this.sim.combat.hazards.filter((h) => h.from !== m)
    this.sim.brief('Staggered', 1.6)
  }

  // ---------------------------------------------------------------- hands
  /** The shut chests of this floor, for a click */
  coffers(): Coffer[] {
    const { j } = this.sim
    if (!this.run || j.cave < 0 || this.carried) return []
    return this.dungeon.plan.chests
      .filter((o) => !this.done('c' + o.id) && (o.tier < 3 || this.done('warden')))
      .map((o) => ({ x: o.x, z: o.z, y: o.y, near: () => dist(j, o) < 2, open: () => (o.cursed ? this.curse(o.id) : this.open(o.id)) }))
  }
  /** What the hero can put a hand to here */
  prompt(): DelvePrompt | null {
    const s = this.sim,
      j = s.j,
      run = this.run,
      plan = this.dungeon.plan
    if (j.cave < 0) return null
    // a story visit: the current beat's own prompt wins where the two overlap
    if (!run && s.questPresent && s.goal && dist(j, s.goal) < 5) return null
    if (this.carried) return { label: 'Set down and light the keg', use: () => this.drop(), fight: true }
    const near = <T extends Point>(list: T[], reach: number, ok: (o: T) => unknown = () => true) =>
      list.filter((o) => dist(j, o) < reach && ok(o)).sort((a, b) => dist(j, a) - dist(j, b))[0] as T | undefined
    const keg = near(this.kegs, 2.2, (k) => !k.gone && !k.fuse)
    if (keg)
      return {
        label: 'Lift the powder keg',
        use: () => {
          this.dungeon.plan.dropSolid(keg)
          this.carried = keg
        },
        fight: true,
      }
    const part = this.rite.solved ? undefined : near(this.rite.parts, 2.4, (p) => VERB[p.kind] && !(p.kind === 'brazier' && p.on) && !(p.kind === 'wheel' && p.on))
    if (part) return { label: VERB[part.kind]!, use: () => this.apply(this.rite.act(part)), fight: true }
    if (this.rite.canReplay(j)) return { label: 'Hear the song again', use: () => this.apply(this.rite.replay()), fight: true }
    if (s.combat.mobs.length) return null
    const chest = run ? near(plan.chests, 2.4, (o) => o.tier < 3 || this.done('warden')) : undefined
    if (chest && !this.done('c' + chest.id))
      return { label: chest.cursed ? 'Open the cursed reliquary' : chest.tier === 3 ? 'Open the warden’s chest' : 'Open the chest', use: () => (chest.cursed ? this.curse(chest.id) : this.open(chest.id)) }
    if (chest?.tier === 3) return { label: 'Go deeper, or surface', use: () => this.choose() }
    const wall = near(plan.gates, 2.8, (g) => g.kind === 'cracked' && !g.open)
    if (wall)
      return {
        label: 'Break the cracked wall',
        use: () => {
          this.mark('g' + wall.id)
          s.pulse('burst', 3, wall, 0xcbb894)
          sound.play('crash')
          if (run) this.ambush(plan.rooms[wall.room])
        },
      }
    if (plan.steles[2] && dist(j, plan.steles[2]) < 2.4 && !this.tablets[2])
      return { label: 'Read the hidden tablet', use: () => s.talk([`${header(this.site)}|${this.read(2)}`]) }
    if (!this.done('f') && dist(j, plan.font) < 3) return { label: 'Drink at the basin', use: () => this.restore('f') }
    const shrine = plan.shrineRoom
    if (shrine && !this.done('sh') && dist(j, shrine) < 3)
      return {
        label: 'Kneel at the shrine',
        use: () => {
          if (!run) return this.restore('sh')
          this.mark('sh')
          this.boon()
          this.boonAt = s.time
        },
      }
    return null
  }
  private restore(key: string) {
    const j = this.sim.j
    this.mark(key)
    j.hp = maxHp(j)
    j.spirit = maxSpirit(j)
    this.sim.brief('The water restores you')
    sound.play('water')
  }
  private drop() {
    const keg = this.carried!,
      j = this.sim.j,
      p = step(j, this.sim.facing, 1.1)
    this.sim.confine(p, j)
    Object.assign(keg, p, { y: this.dungeon.plan.floor(p), fuse: 1.6 })
    this.stand(keg)
    this.carried = null
    sound.play('tell')
  }
  /** Records a tablet as read and returns its words */
  read(n: number) {
    const s = this.sim,
      d = (s.j.delve ??= newDelve()),
      id = this.site * 3 + n
    this.tablets[n] = true
    if (!d.lore.includes(id)) {
      d.lore.push(id)
      xp(s.j, 30)
      s.persist()
    }
    return LORE[this.site].tablets[n]
  }
  private curse(id: number) {
    const room = this.dungeon.plan.curseRoom ?? this.dungeon.plan.rooms.find((r) => inside(this.sim.j, r))!
    const t = TEMPLES[this.site],
      foes = this.ready(t.roster) ? this.field(this.pack(t.waves[0].foes.length), room, `tomb_${this.site}_curse`) : []
    if (!foes.length) return
    this.fight = { kind: 'curse', room, foes, wave: 0, chest: id }
    this.sim.brief('The reliquary wakes its keepers', 2.6, true)
    sound.play('gate')
  }
  private open(id: number) {
    const s = this.sim,
      run = this.run!,
      chest = this.dungeon.plan.chests[id],
      al = this.al,
      rng = s.combat.rng
    if (this.done('c' + id)) return
    this.mark('c' + id)
    const gem = gemDrop(s.j.level, rng),
      give: Record<string, number> = gem && (chest.cursed || chest.tier === 3) ? { [gem]: 1 } : {}
    if (chest.cursed) {
      hoardReliquary(run)
      s.life.spill(chest, { al, rolls: ['elite', 'elite', 'boss'], give })
    } else if (chest.tier === 3) {
      const forced = run.depth >= 4 && run.omens.length > 0
      if (forced) s.life.spill(chest, { al, rolls: ['boss'], rarity: 'legendary' })
      if (run.depth >= 3) give.tidestone = 1
      s.life.spill(chest, { al, rolls: [...(forced ? [] : ['boss' as const]), 'elite', ...(run.depth >= 3 ? ['elite' as const] : [])], gold: chestGold(run, al), xp: killXp(al, 'boss'), give })
      this.ask = s.time + 2.5
    } else {
      s.life.spill(chest, { al, rolls: chest.tier ? ['elite'] : ['foot', 'foot'], gold: 8 + al * 2 })
      // a side room also swells the hoard: paid on surfacing, halved by a fall
      if (chest.tier) {
        run.gold += 10 + al * run.depth
        s.brief(`+${10 + al * run.depth} guanín to the hoard`, 2.4)
      }
    }
    sound.play('pickup')
  }
  private choose() {
    if (this.run && this.done('warden')) this.sim.menu({ type: 'delve', value: this.site, title: 'deeper' })
  }
  private guide(): DelveView['objective'] {
    const run = this.run,
      plan = this.dungeon.plan,
      rite = this.rite,
      here = inside(this.sim.j, plan.riteRoom),
      read = has(this.sim.j, `inscription_${this.site * 2}`) && has(this.sim.j, `inscription_${this.site * 2 + 1}`),
      riteLine = rite.cue || (read ? `${rite.prompt} ${rite.hint}` : rite.prompt)
    if (!run) return { text: here && !rite.solved ? riteLine : '', at: null }
    const name = LORE[this.site].warden.name
    if (this.done('warden')) {
      const chest = plan.chests.find((o) => o.tier === 3) ?? null
      return { text: chest && !this.done('c' + chest.id) ? 'Open the warden’s chest' : 'Go deeper, or surface with your hoard', at: chest ?? plan.boss }
    }
    if (this.boss) return { text: `Defeat ${name}`, at: this.boss }
    if (this.fight?.kind === 'seal') return { text: `Hold the sealed hall · wave ${this.fight.wave + 1}/${this.waves.length}`, at: null }
    if (this.fight?.kind === 'curse') return { text: 'Survive the reliquary’s curse', at: null }
    const left = [
      { r: plan.sealRoom, open: !this.done('r' + plan.sealRoom.id), text: 'Break the sealed hall' },
      { r: plan.riteRoom, open: !rite.solved, text: here ? riteLine : 'Find the rite chamber' },
    ].filter((o) => o.open).sort((a, b) => (here ? +(b.r === plan.riteRoom) - +(a.r === plan.riteRoom) : a.r.path - b.r.path))
    if (run.seals < 2 && left[0]) return { text: `Tide Seals ${run.seals}/2 · ${left[0].text}`, at: left[0].r }
    return { text: `Face ${name}`, at: plan.boss }
  }

  // ---------------------------------------------------------------- the way out
  /** The climb to the surface after the tally is banked: the card opens once the asking panel has closed */
  tally(t: Tally) {
    this.summary = t
    this.pending = true
  }
  /** The hero fell: half the hoard is gone, and the floor is built again at the door */
  fall() {
    const j = this.sim.j
    if (this.run) hoardFall(this.run)
    for (const key of Object.keys(j.fights ?? {})) if (key.startsWith(`tomb_${this.site}_`) || key === `warden_${this.site}`) delete j.fights[key]
    this.sim.combat.reset()
  }
}

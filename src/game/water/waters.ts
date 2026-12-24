// Everything played on and under the water (Simulation.water): the five crafts and what they change, paddling and swimming by the stroke,
// breath, and the harbour board that deals out races, dives, fisher's asks and corsair hunts. No three.js here.
import { ownsPin } from './board'
import type { Pin } from '../living'
import { sound } from '../sound'
import { add } from '../journey'
import type { Simulation } from '../simulation'
import { angle, clamp, dist, ground, islands, mix, place, step, tau, tide, type Point } from '../world'
import { Angling } from './angling'
import { Gunnery } from './gunnery'
import { boardAt, jobsOf, type Deed, type Job } from './jobs'
import { DeepLine } from './line'
import { laidOf, layNext, Regatta, trialsOf, type Trial } from './regatta'
import { CRAFT_INFO, CRAFTS, freshSea, levelOf, perkById, Stroke, type Craft, type SeaSave } from './skills'
import { FISHES, LEGENDS, type Fish } from './species'

const NONE = freshSea()
export type Ask = { fish: Fish; kg: number; gold: number; n: number }
export const HUNTS = ['Two corsair launches', 'A corsair nao', 'A nao and her escort'] as const
export const MASTER_GOLD = 120

/** A spark of this colour is a paddle's puddle on the water (sea.ts) */
export const PADDLE_SWIRL = 0xd6efee

export class Waters {
  readonly angling = new Angling(this)
  readonly regatta = new Regatta(this)
  readonly guns = new Gunnery(this)
  readonly stroke = new Stroke()
  private hand = 1
  readonly line = new DeepLine(this)
  /** 0..1: how rested the lungs are at the surface; seconds of extra air held and how many there were at the start of the dive */
  calm = 0
  air = 0
  airMax = 0
  /** Push of the swell on the hull, m/s² (+ down its face) */
  surf = 0
  /** Body surfing: how hard the face of a wave under a swimmer lifts him his way (0..1), and how much of the ride he has (0..1) */
  face = 0
  ride = 0
  riding = false
  private rode = 0
  private grace = 0
  private foam = 0
  /** Porpoising: seconds the rhythm is held after breaking the surface at speed */
  leap = 0
  private held = 0
  private dipped = false
  private pearls = -1
  /** Height of the sea the moment asks for; the swell eases to it so no wave jumps */
  sea = 1
  /** The last gain of craft XP, for the HUD */
  gained: { craft: Craft; n: number; t: number; up: boolean } | null = null
  huntTier = 1
  /** The hull under you is the harbour's, not yours */
  lent = false
  private hunting: { site: number; tier: number; t: number } | null = null
  private moved: Record<'helm' | 'swim', number> = { helm: 0, swim: 0 }
  private from: Point = { x: 0, z: 0 }
  private dive = { deep: 0, time: 0, shift: false }
  private was = false
  private spent = false
  /** The board has been pointed out once this session */
  private told = false
  /** The shut post last explained */
  private shut = ''
  constructor(readonly sim: Simulation) {}

  /** A trial, a line dive, a fish on or a hunt has your whole attention: the HUD puts the quest tracker and the land hints away */
  get busy() {
    return !!this.regatta.run || !!this.line.dive || this.angling.active || !!this.hunting
  }
  /** Tell the side quests what just happened */
  note(d: Deed) {
    const s = this.sim, save = this.saveNow, done = (save.jobs ??= {})
    for (let site = 0; site < 8; site++) for (const job of jobsOf(site)) {
      const had = done[job.id]
      // a side quest counts once its board has been read there, so nothing is finished before it was asked
      if (had === undefined || had < 0) continue
      const n = job.count(d)
      if (!n) continue
      if (had + n < job.goal) {
        done[job.id] = had + n
        s.brief(`${job.name} · ${had + n} of ${job.goal}`, 2, true)
        continue
      }
      done[job.id] = -1
      s.life.herald(job.name, `${job.giver}: “${job.thanks}”`, 'contract', 5)
      s.life.spill(s.j, { gold: job.gold, xp: 60 + job.gold, rolls: ['elite'] })
      this.gain(job.craft, 45 + site * 8)
      sound.play('seal')
      s.persist()
    }
  }
  /** Reading a harbour board takes on what its people ask; an errand or a start post takes on only its own */
  readBoard(site: number, asked: (job: Job) => unknown = () => true) {
    const done = (this.saveNow.jobs ??= {})
    for (const job of jobsOf(site)) if (asked(job)) done[job.id] ??= 0
  }

  // ---- Crafts ----
  get save(): SeaSave {
    return this.sim.j.sea ?? NONE
  }
  /** The same, to write to */
  get saveNow(): SeaSave {
    return (this.sim.j.sea ??= freshSea())
  }
  level(c: Craft) {
    return levelOf(this.save.xp[c])
  }
  perk(id: string) {
    const p = perkById(id)
    return !!p && this.level(p.craft) >= p.level
  }
  gain(c: Craft, n: number, quiet = false) {
    const s = this.sim, save = this.saveNow, was = levelOf(save.xp[c])
    save.xp[c] = Math.min(1e6, save.xp[c] + n)
    const now = levelOf(save.xp[c]), up = now > was, g = this.gained
    if (up || !quiet || !g || g.craft === c || s.time - g.t > 3)
      this.gained = { craft: c, n: (g?.craft === c && s.time - g.t < 2.5 ? g.n : 0) + n, t: s.time, up: up || (!!g?.up && g.craft === c && s.time - g.t < 3) }
    if (!up) return
    const perk = CRAFT_INFO[c].perks.find((p) => p.level > was && p.level <= now)
    s.life.herald(`${CRAFT_INFO[c].name} ${now}`, perk ? `${perk.name}: ${perk.text}` : CRAFT_INFO[c].per, 'level', perk ? 4.6 : 2.6)
    if (now % 5 === 0) {
      s.j.stones++
      s.life.say('Sunstone', 1, '#ffcf62')
    }
    s.life.spill(s.j, { xp: 30 + now * 12 })
    s.pulse('storm', 4, s.j, parseInt(CRAFT_INFO[c].color.slice(1), 16))
    sound.play('seal')
  }
  /** Half the width of the stroke window, in strokes */
  get window() {
    const wide = this.sim.sailing ? 0.012 * this.level('helm') : (this.perk('long_stroke') ? 0.045 : 0) + 0.004 * this.level('swim')
    return Math.min(0.3, 0.15 + (this.sim.sailing ? wide * 0.35 : wide))
  }

  /** Fine droplets thrown up at a spot: no mist ball, no ring. `sink` starts them under the sea, so only the quick ones show */
  drops(p: Point, sink = 0.6, color = 0xeafcff) {
    const s = this.sim
    s.emit({ kind: 'spark', span: 0, radius: 0.22, p, y: s.surface(p) - 0.96 - sink, color, angle: 0 })
  }
  // ---- Paddle, wave and arm ----
  /** The next speed of a paddled hull: power comes in strokes, water takes it back, and the swell pushes or drags */
  paddle(dt: number, v: number, cap: number, fwd: number, sprint: boolean, turn: number) {
    const s = this.sim, j = s.j, yaw = s.boatYaw, going = fwd > 0.1, k = this.stroke
    k.update(dt, 1.0 - 0.17 * k.rhythm, going && this.perk('groove') ? 1 / 3 : 0)
    if (!going) k.rhythm = Math.max(0, k.rhythm - dt * 0.25)
    if (s.input.hit('sprint') && going) {
      const q = k.tap(this.window)
      if (q >= 0) {
        if (q > 0.8) this.regatta.fill(0.03)
        j.stamina = Math.max(0, j.stamina - 1.1)
        sound.play('oar')
        for (const side of [-1, 1]) {
          const at = step(step(j, yaw, 1.2), yaw + (side * Math.PI) / 2, 1.15)
          this.drops(at, 0.75 - q * 0.25)
          s.emit({ kind: 'spark', span: 0, radius: 0, p: at, y: s.surface(at) - 3, color: PADDLE_SWIRL, angle: yaw })
        }
      } else {
        v *= 0.9
        sound.play('water')
      }
    }
    const wave = (s.surface(step(j, yaw, 3.6)) - s.surface(step(j, yaw, -3.6))) / 7.2
    this.surf = mix(this.surf, clamp(-wave * 58 * (this.perk('surf') ? 1.45 : 1), -1.5, 2.6) * clamp(Math.abs(v) / 4), clamp(dt * 5))
    if (sprint) (j.stamina = Math.max(0, j.stamina - 5.5 * dt)), (s.staminaTime = s.time)
    // the little sail helps down the wind and drags against it
    const breeze = 1 - 0.07 * Math.cos(s.marine.wind.relative), r = this.regatta
    // a surge is earned: clean strokes, a ridden swell and her wash fill the meter, the dodge key spends half of it
    if (r.run) {
      if (s.input.hit('dodge')) r.surge()
      r.fill(dt * ((this.surf > 0.55 ? 0.07 : 0) + (r.run.draft > 0.3 ? 0.12 : 0)))
    }
    const drive = fwd < 0 ? 0.5 : 0.93 + 0.25 * k.rhythm + 0.07 * k.drive + (sprint ? 0.14 * (1 - k.rhythm) : 0)
    const top = fwd * cap * drive * breeze * (1 + 0.01 * this.level('helm')) * (r.boost > 0 ? 1.2 : 1) * (1 + (r.run?.draft ?? 0) * (this.perk('draft') ? 0.15 : 0.1)) * r.air
    v = mix(v, top, 1 - Math.exp(-dt * (going ? 1.5 : fwd < 0 ? 1.4 : 0.62)))
    if (!this.perk('carve')) v -= Math.abs(turn) * Math.abs(v) * 0.075 * dt * Math.sign(v)
    return v + this.surf * dt
  }
  /** What a swimmer's stroke makes of his speed this tick */
  stride(dt: number, going: boolean, under: boolean) {
    const s = this.sim, k = this.stroke
    this.porpoise(dt, under)
    k.update(dt, (under ? 1.2 : 1.04) - 0.14 * k.rhythm, this.leap > 0 || this.riding ? this.held : 0)
    if (!going) k.rhythm = Math.max(0, k.rhythm - dt * 0.3)
    let caught = -1
    if (s.input.hit('sprint') && going) {
      caught = k.tap(this.window)
      if (caught >= 0) {
        if (!this.perk('seal')) s.j.stamina = Math.max(0, s.j.stamina - 1.3)
        sound.play('oar')
        this.hand = -this.hand
        if (!under) this.drops(step(step(s.j, s.facing, 0.8), s.facing + (this.hand * Math.PI) / 2, 0.45), 0.7)
      }
    }
    this.surfing(dt, going && !under, caught >= 0)
    const pull = 0.5 + 0.5 * Math.cos(k.phase * tau) // the catch drives, the glide coasts
    const near = !under && this.perk('body_surf') ? 1 + clamp((s.surface(step(s.j, s.facing, -2)) - s.surface(step(s.j, s.facing, 2))) * 1.8, -0.05, 0.2) : 1
    return (0.85 + 0.16 * pull + 0.14 * k.drive) * (1 + 0.012 * this.level('swim')) * (1 + (under && this.perk('monofin') ? 0.36 : 0.23) * k.rhythm) * near *
      (1 + this.ride * (this.perk('body_surf') ? 0.9 : 0.7)) * (this.leap > 1.4 ? 1.3 : 1) * (this.regatta.boost > 0 ? 1.15 : 1)
  }
  /** A wave is caught on a stroke while its face lifts you the way you head, and held only as long as you stay on it */
  private surfing(dt: number, can: boolean, stroke: boolean) {
    const s = this.sim, j = s.j, easy = this.perk('body_surf'), yaw = s.facing
    // higher water behind and rising under you: a face, coming your way
    const slope = (s.surface(step(j, yaw, -5)) - s.surface(step(j, yaw, 5))) / 10
    const rising = tide(j.x, j.z, s.time + 0.4, s.swell) > tide(j.x, j.z, s.time, s.swell)
    this.face = can && rising && ground(j) < -2 ? clamp((slope - (easy ? 0.005 : 0.0075)) / 0.008) : 0
    if (!this.riding && this.face > 0 && stroke && s.speed > 2.4) {
      this.riding = true
      this.rode = 0
      this.held = Math.max(0.55, this.stroke.rhythm)
      s.brief('Riding the wave · hold your line', 1.6)
      this.drops(j, 0.45)
      sound.play('water')
    }
    if (this.riding) {
      this.rode += dt
      this.grace = this.face > 0 ? (easy ? 1.3 : 0.6) : this.grace - dt
      if ((this.foam -= dt) <= 0) {
        this.foam = 0.3
        for (const side of [-1, 1]) this.drops(step(step(j, yaw, 0.5), yaw + (side * Math.PI) / 2, 0.55), 0.95 - this.ride * 0.3)
      }
      if (!can || this.grace <= 0) {
        this.riding = false
        if (this.rode > 1.5) {
          this.gain('swim', Math.round(2 + this.rode * 1.5), true)
          s.brief(`The wave runs on · ${this.rode.toFixed(1)} s ride`, 1.8)
        }
      }
    }
    this.ride = clamp(this.ride + (this.riding ? dt * 1.8 : -dt * 1.6))
  }
  /** Porpoising: going in or out through the surface at speed keeps the rhythm, with a kick of spray and pace */
  private porpoise(dt: number, under: boolean) {
    const s = this.sim
    this.leap = Math.max(0, this.leap - dt)
    if (under !== this.dipped && s.swimming && s.speed > 2.5 && this.perk('porpoise') && this.stroke.rhythm > 0.15) {
      this.held = this.stroke.rhythm
      this.leap = 2
      this.drops(s.j, 0.3)
      this.drops(step(s.j, s.facing, -0.7), 0.6)
      if (!under) s.brief('Porpoising', 1)
      sound.play('water')
    }
    this.dipped = under
  }
  /** What effort costs a swimmer */
  get effort() {
    return (1 - 0.015 * this.level('swim')) * (this.perk('seal') && this.stroke.rhythm > 0.4 ? 0.2 : 1)
  }
  /** Seconds of breath this tick takes: work spends it, a slow heart saves it, squeezed lungs waste it */
  breathe(dt: number, sprint: boolean, effort?: number) {
    const s = this.sim, deep = -s.y, work = effort ?? clamp(s.speed / 5.5, 0, 1.4)
    let rate = 0.68 + 0.34 * work * work + (sprint ? 0.42 : 0)
    if (deep > 10 && !this.perk('equalise')) rate *= 1.28
    if (deep > 6 && this.perk('reflex')) rate *= 0.75
    this.dive.deep = Math.max(this.dive.deep, deep)
    this.dive.time += dt
    if (this.air > 0) {
      this.air = Math.max(0, this.air - dt * rate)
      return 0
    }
    if (!this.dive.shift && s.breath < 0.5 && this.perk('blood_shift')) {
      this.dive.shift = true
      this.air = this.airMax = 8
      s.brief('Blood shift · eight seconds more', 1.8, true)
      return 0
    }
    return dt * rate
  }
  /** Lungs full of air float; below ten metres they are squeezed and you sink. + rises */
  buoyancy() {
    return clamp(0.9 - -this.sim.y / 10, -0.9, 0.9)
  }

  // ---- The harbour board ----
  board(site: number): Point {
    return boardAt(site)
  }
  /** A story beat that sails or swims: the start posts keep out of its way */
  get storyAfloat() {
    const s = this.sim, k = s.task?.kind, g = k && s.goal
    return k === 'race' || (!!g && ground(g) < -1)
  }
  /** The start of a trial within reach, in the craft it is raced in (arms for the swim and the descent) */
  private starting(): { label: string; d: number; use: () => void } | null {
    const s = this.sim
    // a fresh result keeps E for "again"
    if (this.regatta.run || this.regatta.result || s.inBattle || s.diving || !(s.swimming || s.sailing) || this.storyAfloat) return null
    let near: { label: string; d: number; use: () => void } | null = null
    for (const t of laidOf(s.location)) {
      const d = dist(s.j, t.start)
      // (from a great ship's deck only the cup is offered)
      // a swimmer touches the post: a wider reach put a race on E over the wrecks and chests round it
      if (d >= (near?.d ?? (s.swimming ? 3.5 : 10)) || (t.craft !== 'helm') !== s.swimming || (!s.swimming && s.j.aboard >= 4 && t.kind !== 'fleet')) continue
      const shut = this.regatta.locked(t)
      if (shut) {
        // a shut post is explained once and leaves E to the boat: Disembark stays
        if (this.shut !== t.id) (this.shut = t.id), s.brief(`${t.name} · ${shut}`, 3.6)
        continue
      }
      near = {
        d, label: `${t.name} · gold ${t.par[0]} s`,
        use: () => {
          // only the job this race counts for: no fishing or gunnery asks nobody took
          this.readBoard(t.site, (job) => job.count({ kind: 'trial', trial: t.kind, site: t.site, medal: 3 }))
          this.regatta.begin(t.id)
        },
      }
    }
    return near
  }
  /** What a fisher of this island wants next: one fish of a size, never one the player cannot hold yet */
  ask(site: number): Ask {
    const n = this.save.asks[site] ?? 0, lvl = this.level('angling'), pool = FISHES.filter((f) => f.rarity <= 1 + Math.floor(lvl / 6) && f.kg[1] < 7 + lvl * 2.4), f = pool[(site * 5 + n * 3) % pool.length]
    const kg = Math.round(mix(f.kg[1] * 0.75, f.kg[1] * 1.7, ((site * 7 + n * 5) % 10) / 10) * 2) / 2 || 0.5
    return { fish: f, kg, n, gold: Math.round((24 + kg * 3 + f.rarity * 22) * (1 + site * 0.16)) }
  }
  caught(fish: Fish, kg: number) {
    const s = this.sim, site = s.location
    this.note({ kind: 'fish', id: fish.id, kg })
    if (site >= 8) return
    const a = this.ask(site)
    if (a.fish.id !== fish.id || kg < a.kg) return
    const save = this.saveNow
    save.asks[site] = a.n + 1
    s.life.herald('The fisher’s ask', `${fish.name} for ${islands[site].name} · ${a.gold} guanín`, 'contract', 3.6)
    s.life.spill(s.j, { gold: a.gold, xp: 45 + a.gold * 0.5, ...((a.n + 1) % 3 === 0 ? { rolls: ['elite' as const] } : {}) })
    this.gain('angling', 40 + a.fish.rarity * 20)
    this.mastery(site)
  }
  /** Five things a harbour asks of a pilot; the board and the journal list them */
  duties(site: number) {
    const v = this.save, medal = (k: string) => v.trials[`${k}:${site}`]?.medal ?? 0
    return [
      { id: 'sail', name: 'Silver in the dash', done: medal('sail') >= 2 },
      { id: 'swim', name: 'A medal in the swim', done: medal('swim') >= 1 },
      { id: 'dive', name: 'A medal in the descent', done: medal('dive') >= 1 },
      { id: 'ask', name: 'One fisher’s ask', done: (v.asks[site] ?? 0) >= 1 },
      { id: 'hunt', name: 'One corsair hunt', done: medal('hunt') >= 1 },
    ]
  }
  mastery(site: number) {
    const s = this.sim, v = this.saveNow
    if (site >= 8 || v.master.includes(site) || !this.duties(site).every((d) => d.done)) return
    v.master.push(site)
    s.j.stones += 2
    s.life.spill(s.j, { gold: MASTER_GOLD * (1 + site * 0.3), xp: 260 + site * 90, rolls: ['boss', 'elite'], magicFind: 80 })
    s.life.herald(`Sea Master of ${islands[site].name}`, v.master.length < 8 ? `${v.master.length} of 8 harbours call you so` : 'Every harbour in the isles calls you Tide Master', 'secret', 6)
    s.pulse('burst', 14, s.j, 0xffcf62)
    sound.play('warden')
  }
  /** How much bolder the corsairs here have grown: a step for each win after the second, one back for each loss, 2 at most, none on Story.
   *  Kept in the mark's `heat`, so a save from before starts at the bottom */
  bolder(site: number) {
    return this.sim.j.settings.difficulty === 'Story' ? 0 : clamp(this.save.trials[`hunt:${site}`]?.heat ?? 0, 0, 2)
  }
  /** What clearing this harbour pays now */
  bounty(site: number) {
    const medal = this.save.trials[`hunt:${site}`]?.medal ?? 0, tier = Math.min(3, medal + 1)
    return Math.round((medal < tier ? 70 : 25) * tier * (1 + site * 0.25) * (1 + 0.1 * this.bolder(site)))
  }
  /** Raises corsairs off this harbour and puts you on a deck with guns */
  hunt(site: number) {
    const s = this.sim, j = s.j, tier = Math.min(3, (this.save.trials[`hunt:${site}`]?.medal ?? 0) + 1), mine = j.ship.type >= 4
    if (s.inBattle || s.below || site >= 8) return false
    this.angling.stop()
    this.regatta.quit()
    let at = place(site, 40, -170)
    for (const [u, v] of [[60, -150], [-70, -170], [20, -210], [-140, -190], [150, -220], [0, -260]] as const) {
      const p = place(site, u, v)
      if (s.floor(p) < -6 && [0, 1, 2, 3, 4, 5].every((k) => s.floor(step(p, (k * tau) / 6, 30)) < -4)) { at = p; break }
    }
    const me = step(at, 0.4, 62), ship = mine ? j.ship.type : 4
    s.combat.reset()
    s.board(ship, me, angle(me, at) + 0.9)
    j.yaw = s.boatYaw
    this.lent = !mine
    if (this.lent) this.saveNow.lent = true
    s.refresh()
    const plan = tier === 1 ? [250, 250] : tier === 2 ? [640] : [820, 320], hard = 1 + site * 0.16, bold = this.bolder(site)
    this.huntTier = tier
    s.combat.start('Corsair', plan.length, at, 'bounty', `hunt_${site}_${tier}`)
    s.combat.mobs.forEach((m, k) => {
      Object.assign(m, step(at, k * 2.4 + 0.6, plan.length > 1 ? 26 : 0), { name: plan[k] > 400 ? 'Corsair nao' : 'Corsair launch', max: Math.round(plan[k] * hard * (1 + 0.05 * bold)), power: Math.round(11 * (1 + site * 0.1) * (1 + 0.025 * bold)) })
      m.hp = m.max
      m.size = 1
      this.guns.ship(m).big = plan[k] > 400
    })
    this.hunting = { site, tier, t: s.time }
    s.life.herald(HUNTS[tier - 1], this.lent ? 'The harbour lends you her guns' : 'Your ship, your guns', 'danger', 3.4)
    s.pitch = 0.27
    return true
  }
  huntWon(reward: string) {
    const [, a, b] = reward.split('_'), site = +a, tier = +b, s = this.sim, v = this.saveNow, id = `hunt:${site}`, had = v.trials[id], first = (had?.medal ?? 0) < tier, time = this.hunting ? s.time - this.hunting.t : 0
    const gold = this.bounty(site) // before this win is counted: what was offered is what is paid
    const runs = (had?.runs ?? 0) + 1, heat = runs > 2 && s.j.settings.difficulty !== 'Story' ? Math.min(2, (had?.heat ?? 0) + 1) : had?.heat
    v.trials[id] = { best: had?.best ? Math.min(had.best, time) : time, medal: Math.max(had?.medal ?? 0, tier), runs, ...(heat && { heat }) }
    v.rank++
    s.life.spill(s.j, { gold, xp: (60 + 60 * tier) * (1 + site * 0.3), rolls: first ? ['elite', 'foot'] : ['foot'], give: { part: 1 + tier } })
    if (first) s.j.stones++
    this.gain('gunnery', 60 + 50 * tier)
    s.life.herald('The water is clear', `${HUNTS[tier - 1]} · ${islands[site].name}`, 'contract', 3.4)
    this.hunting = null
    this.note({ kind: 'hunt', site, tier })
    this.mastery(site)
  }

  // ---- The tick ----
  update(dt: number) {
    const s = this.sim, j = s.j, want = s.storm ? 1 : this.regatta.run && !s.swimming ? 1.8 : s.inBattle && s.sailing && j.aboard >= 4 ? 1.9 : s.sailing && ground(j) < -9 ? 1.45
      : s.swimming && !s.diving && !this.line.dive && !this.regatta.run && ground(j) < -6 ? 1.7 : 1.12 // open water under a swimmer: a swell worth riding
    this.sea += clamp(want - this.sea, -dt * 0.22, dt * 0.22)
    if (!s.sailing) this.lent = false
    if (!s.swimming) (this.riding = false), (this.ride = this.face = this.leap = 0)
    // a practised diver's eye: now and then a shell gives up a second pearl
    let pearls = j.inventory.pearl ?? 0
    if (this.pearls >= 0 && pearls > this.pearls && s.diving && Math.random() < 0.04 * (this.level('dive') - 1)) {
      add(j.inventory, 'pearl', 1)
      pearls++
      s.brief('A second pearl · your eye for the deep', 2.2, true)
    }
    this.pearls = pearls
    if (this.save.lent && !this.lent) {
      // left the lent ship, or loaded a save made aboard her: she goes home and your own hull is under you
      delete this.saveNow.lent
      if (s.sailing && j.aboard !== j.ship.type) s.board(j.ship.type, j, s.boatYaw)
    }
    if (this.hunting && !s.combat.mobs.length && !s.inBattle && s.time - this.hunting.t > 3) this.hunting = null
    if (this.angling.phase === 'idle') {
      if (s.sailing && s.input.holding('tidecall') && this.angling.ready().ok && !s.input.release.size && s.input.press.has('tidecall')) this.angling.start()
    }
    this.angling.update(dt)
    this.regatta.update(dt)
    this.guns.update(dt)
    this.line.update(dt)
    // this harbour's courses, one a tick on the way in
    layNext(s.location)
    // the harbour says once what its water offers, until a board there is read (only reading one takes on jobs)
    if (!this.told && s.living && !s.inBattle && !this.regatta.run && s.location < 8 && j.mission > 0 && s.task?.kind !== 'race' &&
      !Object.keys(this.save.jobs ?? {}).length && (s.sailing || s.swimming || (!s.below && dist(j, this.board(s.location)) < 60))) {
      this.told = true
      s.brief('Races, fishing, dives and hunts: the harbour board on any pier (on your compass)', 5, true)
    }
    // practice: a little for every stretch of water covered
    const d = dist(j, this.from)
    this.from = { x: j.x, z: j.z }
    if (d < 6 && (s.sailing || s.swimming)) {
      const c = s.sailing ? 'helm' : 'swim', per = s.sailing ? 70 : 13
      if ((this.moved[c] += d) > per * 3) {
        this.moved[c] -= per * 3
        this.gain(c, 3, true)
      }
    }
    // rest at the surface before a dive: slow breaths fill the lungs past full
    const under = s.diving && !s.drowning
    if (s.swimming && s.breath <= 0) this.spent = true
    if (s.swimming && !under) {
      this.calm = clamp(this.calm + (s.speed < 1.4 ? dt / 3.4 : -dt / 5))
      this.air = 0
      // a dive counts once, when you are up again, and only if you brought your breath back
      if (s.y >= -1.72 && this.dive.deep > 0) {
        if (this.dive.deep > 2.5 && !this.spent) this.gain('dive', this.dive.deep * 1.3 + this.dive.time * 0.32)
        this.spent = false
        this.dive = { deep: 0, time: 0, shift: false }
      }
    } else if (!s.swimming) this.calm = this.air = 0
    if (under && !this.was) {
      this.air = this.airMax = s.maxBreath * this.calm * (this.perk('breathe_up') ? 0.4 : 0.2)
      if (this.calm > 0.6) s.brief(`Full lungs · +${Math.round(this.air)} s`, 1.4)
      this.calm = 0
      this.dive = { deep: 0, time: 0, shift: false }
    }
    this.was = under
  }
  /** E at the harbour board, or a race again */
  /** The race just finished, offered once more: only where nothing else wants the key */
  again() {
    const s = this.sim, r = this.regatta.result
    return r && s.time - r.t > 0.8 && !s.inBattle ? { label: `${r.trial.name} · again`, use: () => this.regatta.begin(r.trial.id) } : null
  }
  prompt(): { label: string; d: number; use: () => void } | null {
    const s = this.sim
    const line = this.line.prompt(), start = s.below ? null : this.starting()
    if (line && !(start && start.d < line.d)) return line // Bastion's dash starts beside the buoy: the nearer one asks
    if (s.below || s.location >= 8) return null
    if (s.swimming) return start
    const at = this.board(s.location), d = dist(s.j, at)
    return d < 3.4 ? { label: 'Harbour board', d, use: () => { this.readBoard(s.location); s.menu({ type: 'harbour', value: s.location }) } } : start
  }
  /** A line from the shore: only where the sea is right in front of you */
  shore() {
    const s = this.sim
    return !s.sailing && !s.swimming && !s.below && this.angling.ready().ok
  }
  pins(r = 120, site?: number): Pin[] {
    const s = this.sim, out: Pin[] = [], id = site ?? s.location
    const line = id < 8 && !s.below ? this.line.spot(id) : null
    if (line && (site !== undefined || dist(s.j, line.at) < r)) out.push({ x: line.at.x, z: line.at.z, id: `line:${id}`, kind: 'reef', label: 'The deep line · freedive', state: 'ready', color: '#6db4ff', site: id })
    if (id < 8 && !s.below) {
      const b = this.board(id)
      if (site !== undefined || dist(s.j, b) < r) out.push({ ...b, id: `harbour:${id}`, kind: ownsPin, label: 'Harbour board · races, fishing, dives, hunts', state: 'ready', color: '#7fe0d6', site: id })
    }
    // start posts: on the compass once you are on or in the water, on an island's chart always
    if (id < 8 && !s.below && !this.regatta.run && (site !== undefined || s.sailing || s.swimming))
      for (const t of site !== undefined ? trialsOf(id) : laidOf(id)) if (site !== undefined || dist(s.j, t.start) < r)
        out.push({ x: t.start.x, z: t.start.z, id: `start:${t.id}`, kind: 'trial', label: `${t.name} · ${this.regatta.locked(t) || 'start'}`, state: this.regatta.locked(t) ? 'spent' : 'ready', color: '#ffb0a0', site: id })
    const g = this.regatta.goal
    if (g && site === undefined) out.push({ x: g.x, z: g.z, id: 'gate', kind: 'event', label: g.label, state: 'live', color: '#ffd45e' })
    if (site === undefined && s.sailing && !this.regatta.run) for (const [k, o] of this.angling.shoals().entries()) if (dist(s.j, o) < r) out.push({ x: o.x, z: o.z, id: `shoal:${k}`, kind: 'reef', label: 'Shoal', state: 'ready', color: '#bfe9ff' })
    return out
  }
  /** Legends still swimming here that this angler may meet */
  legend(site: number) {
    return LEGENDS.find((l) => l.site === site)
  }
  get trials() {
    return trialsOf(this.sim.location)
  }
  total() {
    return CRAFTS.reduce((n, c) => n + this.level(c), 0)
  }
}

import { angle, clamp, delta, dist, step, type Point } from './world'
import { add, flag, has, maxHp, maxSpirit, maxStamina, unity, xp } from './journey'
import { bosses, enemies, type Action, weapons } from './catalog'
import { campaign } from './missions'
import { sound } from './sound'
import type { Simulation } from './simulation'
import { sideOf } from './marine'

const fire = 0xffac57,
  sea = 0x36fff4,
  sun = 0xffde77
export type Mob = Point & {
  index: number
  name: string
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
}
export type Encounter = 'naval' | 'quest' | 'optional' | 'camp' | 'watch' | 'bounty'
export class Combat {
  sim: Simulation
  mobs: Mob[] = []
  serial = 0
  mode: Encounter = 'quest'
  reward = ''
  stepId = ''
  savedForce = 0
  combo = 0
  stamp = 0
  lock = false
  charge = 0
  guard = false
  guardAt = 0
  guarded = 0
  flash = 0
  safe = 1
  dodge = 0
  slow = 0
  strike = 0
  strikeDelay = 0
  pending: { left: number; heavy: boolean; wave: boolean } | null = null
  reload = [0, 0]
  rounds: { delay: number; target: Mob; aim: Point; damage: number }[] = []
  impact = 0
  chain = false
  vision = 0
  shield = 0
  counter = 0
  bolt = 0
  second = false
  outOfDanger = 8
  crewTime = 0
  cool = { tidecall: 0, sunburst: 0, call: 0, vision: 0, storm: 0 }
  constructor(s: Simulation) {
    this.sim = s
  }
  get live() {
    return this.mobs.filter((m) => m.hp > 0)
  }
  get nearest() {
    const s = this.sim
    return this.live.sort((a, b) => dist(s.j, a) - dist(s.j, b))[0] as Mob | undefined
  }
  reset() {
    this.mobs = []
    this.pending = null
    this.rounds = []
    this.reload = [0, 0]
    this.impact = 0
    this.safe = 2.2
    this.charge = 0
    this.strike = 0
    this.flash = 0
    this.lock = false
    this.slow = 0
    this.shield = 0
  }
  start(name: string, n: number, p: Point, mode: Encounter, reward = '') {
    if (this.mobs.length) return
    const s = this.sim,
      j = s.j
    this.mode = mode
    this.reward = reward
    this.mobs = []
    this.stepId = `${j.mission}:${j.beat}`
    const naval = mode === 'naval' || mode === 'bounty',
      boss = !!bosses[name]
    for (let k = 0; k < n; k++) {
      const id = name === 'Officer' && k > 0 ? (k === 1 ? 'Marksman' : 'Raider') : name
      const pos = step(
        p,
        (k / Math.max(1, n)) * Math.PI * 2 + (s.below ? 0.5 : 1.1),
        naval ? 14 : n > 1 ? 3.6 : dist(j, p) < 3 ? 3 : 0,
      )
      const [hp, power, reach, interval] = enemies[id] ?? [bosses[id] || 210, 19, 3.15, 2.38]
      const act = campaign[j.mission]?.act || 1,
        level = 1 + Math.max(0, act - 1) * 0.25
      const max = naval
        ? mode === 'bounty'
          ? 340
          : act === 4
            ? 290
            : 145
        : Math.round(hp * (boss ? 1 : level))
      this.mobs.push({
        ...pos,
        index: ++this.serial,
        name: id,
        hp: max,
        max,
        range: naval ? 48 : reach,
        power: naval ? 15 : Math.round(power * level),
        timer: 1.22 + k * 0.39,
        interval: naval ? 4.7 : interval,
        boss,
        boat: naval,
        yaw: angle(pos, j),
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
      })
    }
    j.pin = null
    this.safe = 0.85
    this.outOfDanger = 0
    this.lock = !naval
    s.brief(
      naval
        ? 'Sea encounter · ' + (j.aboard >= 4 ? s.key('sunburst') + ' Port  /  ' + s.key('call') + ' Starboard' : s.key('tidecall') + '  Wave strike')
        : `${name} · Click to strike · ${s.key('dodge')}  Dodge`,
      3.8,
    )
    sound.play('hurt')
  }
  canGrapple() {
    const m = this.nearest
    return !!m && m.boat && dist(this.sim.j, m) < (this.sim.j.tidePath.includes(15) ? 12 : 7)
  }
  grapple() {
    const s = this.sim,
      j = s.j,
      m = this.nearest
    if (!m) return
    const type = has(j, 'ship_caravel') ? 4 : 3
    j.ship.type = type
    s.board(type, m, m.yaw)
    if (j.tidePath.includes(16)) j.hp = maxHp(j)
    this.hit(m, m.max, 0, 0, true)
    s.brief('Vessel claimed · Crew joined you')
    j.ship.crew = Math.min(30, j.ship.crew + 4)
  }
  stormGain(n: number) {
    const j = this.sim.j
    j.storm = Math.min(100, j.storm + n * (j.tidePath.includes(11) ? 1.25 : 1))
  }
  damage(n: number, source?: Mob) {
    const s = this.sim,
      j = s.j
    if (this.safe > 0 || s.paused) return
    const frontal = !source || Math.abs(delta(s.facing, angle(j, source))) < 1.44
    if (source && !source.boat && !source.heavy && frontal && this.guard && s.time - this.guardAt < (j.weapon === 6 ? .32 : .24)) {
      if (s.field) s.field.parries++
      source.stun = 1.8
      this.counter = 2.2
      this.stormGain(8)
      this.safe = 0.35
      s.pulse('spark', 1.9, j, sun)
      sound.play('bell')
      s.brief('Parry · double impact', 1.4)
      if (j.tidePath.includes(12)) for (const m of this.live) this.hit(m, 18, 0, 0, true)
      return
    }
    const modifier = s.settings.difficulty === 'Story' ? 0.5 : s.settings.difficulty === 'Hard' ? 1.5 : 1
    const block = this.guard && frontal && !source?.boat
    const amount = n * modifier * (this.shield > 0 ? .25 : block ? source?.heavy ? .72 : .34 : 1)
    if (block && !s.sailing) {
      j.stamina = Math.max(0, j.stamina - (source?.heavy ? 25 : 13)); s.staminaTime = s.time
      if (!j.stamina) { this.guardAt = -5; s.brief('Guard broken · recover stamina', 1.5) }
    }
    if (!block) this.pending = null
    if (s.sailing) {
      j.hull -= Math.max(1, amount * (s.input.holding('jump') ? 0.45 : 1))
      if (j.hull <= 0) {
        j.hull = 0
        s.leave()
        s.brief('Vessel lost · Call another from the water')
      }
    } else j.hp = Math.max(0, j.hp - amount)
    this.safe = 0.41
    this.outOfDanger = 0
    this.flash = 0.31
    s.shake = 0.22
    s.pulse('hurt', 0.9, j, fire)
    sound.play('hurt')
    if (!j.hp) s.die()
  }
  hit(m: Mob, n: number, knock: number, dir: number, energy = false) {
    if (m.hp <= 0) return
    const s = this.sim,
      j = s.j
    let amount = n
    if (m.name === 'Cage Shade' && !energy && s.night) amount = 1
    if (m.name === 'Ironclad' && !energy && n < 48) amount *= 0.58
    if (s.atSea && j.tidePath.includes(2)) amount *= 1.3
    if (this.counter > 0) {
      amount *= 2
      this.counter = 0
    }
    if (s.field) s.field.hits++
    m.hp = Math.max(0, m.hp - amount)
    m.hurt = 0.22
    m.stun = Math.max(m.stun, knock > 4 ? 0.59 : 0.13)
    if (!m.boat) {
      const to = step(m, dir, Math.min(knock * 0.12, 2.2))
      if (!s.below || (Math.abs(to.x) < 6 && to.z < 4 && to.z > -53)) Object.assign(m, to)
    }
    s.pulse('spark', 1.4, m, energy ? sea : fire)
    sound.play('hit')
    this.stormGain(2)
    if (knock > 0) {
      this.impact = knock > 4 ? 0.092 : 0.044
      s.shake = Math.max(s.shake, knock > 4 ? 0.192 : 0.084)
    }
    if (!m.hp) {
      this.stormGain(4)
      xp(j, m.boss ? 70 : m.boat ? 55 : 30)
      j.gold += m.boss ? 24 : 5
      add(j.inventory, m.boat ? 'part' : m.index % 3 === 0 ? 'leaf' : 'wood')
      m.dead = 0.66
      s.pulse(m.boat ? 'spray' : 'burst', m.boat ? 7 : 2, m, fire)
    } else if (m.boss && m.phase === 1 && m.hp < m.max * 0.56) {
      m.phase = 2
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
  }
  broadside(side: -1 | 1) {
    const s = this.sim, j = s.j, bank = side === -1 ? 0 : 1, label = bank === 0 ? 'Port' : 'Starboard'
    if (!s.sailing || j.aboard < 4) return
    if (this.reload[bank] > 0) { s.brief(`${label} reloading · ${this.reload[bank].toFixed(1)} s`, 1.1); return }
    const heading = s.boatYaw + side * Math.PI / 2, muzzle = step(j, heading, 4.3)
    const target = this.live.filter((m) => m.boat && dist(j, m) < 94 && Math.abs(sideOf(j, heading, m)) < .64)
      .sort((a, b) => dist(j, a) - dist(j, b))[0]
    const flight = target ? .19 + dist(j, target) * .0061 : .45
    const aim = target ? step(target, target.yaw, target.speed * flight * .86) : step(muzzle, heading, 63)
    this.reload[bank] = Math.max(2.9, 5.2 - j.ship.tiers[2] * .4)
    s.marine.recoil += side * .074
    s.shake = .30
    if (s.field) s.field.shots++
    s.emit({ kind: 'burst', p: muzzle, y: s.y - .5, angle: heading, color: 0xffb563, radius: 2.6 })
    s.emit({ kind: 'shot', p: muzzle, y: s.y - .46, angle: heading, color: 0xffd19b, radius: 2, dest: aim })
    sound.play('burst')
    if (target) {
      this.rounds.push({ delay: flight, target, aim, damage: 82 + 17 * j.ship.tiers[2] })
      s.brief(`${label} broadside`, 1.1)
    } else s.brief(`${label} volley · no target in arc`, 1.5)
  }
  action(heavy: boolean, wave = false, committed = false) {
    const s = this.sim,
      j = s.j
    if (this.strikeDelay > 0 || s.drowning) return
    const naval = s.sailing,
      idx = wave ? 0 : j.weapon,
      w = weapons[idx],
      energy = idx === 0 || naval
    if (energy && !naval && (!has(j, 'p_drowned') || j.spirit < (this.chain ? 8 : 4))) {
      s.brief(!has(j, 'p_drowned') ? 'The sea is quiet.' : 'Spirit depleted · Use a different ability')
      return
    }
    if (!naval && committed) {
      const cost = heavy ? 19 : energy ? 3 : 8
      if (j.stamina < cost && j.settings.difficulty !== 'Story') { s.brief('Catch your breath · stamina is low', 1.35); return }
      if (j.settings.difficulty !== 'Story') { j.stamina = Math.max(0, j.stamina - cost); s.staminaTime = s.time }
    }
    if (energy && !naval) j.spirit -= this.chain ? 8 : 4
    if (s.field && wave && !naval) { s.field.casts++; s.field.usedGifts.add('tidecall') }
    this.combo = s.time - this.stamp < 1.25 ? (this.combo + 1) % 3 : 0
    this.stamp = s.time
    this.strike = 1
    this.strikeDelay = naval ? 0.72 : heavy ? 0.72 : idx === 4 ? 0.24 : 0.41
    const surge = heavy && energy && !naval,
      d = naval ? 76 : surge ? 10.5 + (j.tidePath.includes(0) ? 5 : 0) : w.reach + (heavy ? 1 : 0)
    const n = naval
      ? 74 + j.ship.tiers[2] * 21
      : energy && this.chain
        ? 18
        : w.power *
          (heavy ? 1.85 : 1) *
          (1 + 0.075 * (j.level - 1)) *
          (this.combo === 2 ? 1.27 : 1) *
          (idx === 4 && Math.random() < 0.34 ? 2 : 1)
    const list = this.live.filter((m) => dist(m, j) < d + (naval || energy || surge ? 1.1 : .46) &&
      (!committed || naval || surge || Math.abs(delta(s.facing, angle(j, m))) < (this.lock ? 1.64 : 1.03)))
      .sort((u, v) => dist(u, j) - dist(v, j))
    const focus = list[0]
    if (focus && !naval) s.facing = angle(j, focus)
    if (surge) {
      s.pulse('wave', d)
      this.shield = Math.max(this.shield, j.tidePath.includes(3) ? 3 : 1.25)
    } else if (d > 5) {
      s.pulse('shot', 1, j, energy ? sea : sun, focus ?? step(j, s.facing, d))
    } else s.pulse('slash', d * 0.84, j, heavy ? sun : 0xffedd9)
    sound.play(energy ? 'cast' : 'step')
    if (heavy) s.shake = 0.12
    let index = 0
    for (const m of list) {
      if (index > 0 && !surge) {
        if (energy && this.chain && index < (j.tidePath.includes(10) ? 4 : 3))
          s.pulse('shot', 1, list[index - 1], sea, m)
        else if (d > 5 || Math.abs(delta(s.facing, angle(j, m))) > 1.54) continue
      }
      this.hit(
        m,
        n,
        (j.tidePath.includes(4) ? 2 : 1) * (heavy ? 7 : 2),
        angle(j, m) + (surge && j.tidePath.includes(1) ? Math.PI : 0),
        energy,
      )
      index++
    }
    if (energy) s.castProgress('tidecall')
  }
  power(key: Action, forced = false) {
    const s = this.sim,
      j = s.j
    if (key === 'tidecall') {
      this.action(true, true)
      return
    }
    if (key !== 'sunburst' && key !== 'call' && key !== 'storm' && key !== 'vision') return
    const need = {
      sunburst: 'court_aroa',
      call: 'council_three',
      storm: 'herald_pact',
      vision: 'p_tideborn',
    }[key]
    const quest = s.task?.key === key && !!s.goal && dist(s.goal, j) < 15
    if (!has(j, need) && !quest && !forced) {
      s.brief('This gift is still asleep')
      return
    }
    if (this.cool[key] > 0 && !quest) {
      s.brief('Ready in ' + Math.ceil(this.cool[key]) + ' s', 1)
      return
    }
    if (key === 'vision') {
      this.vision = 5
      this.cool.vision = 6
      s.pulse('vision', 40)
      sound.play('bell')
    } else if (key === 'call') {
      j.hp = Math.min(maxHp(j), j.hp + 0.35 * maxHp(j))
      j.stamina = maxStamina(j)
      j.spirit = Math.min(maxSpirit(j), j.spirit + 45)
      this.cool.call = 14
      s.pulse('wave', 28, j, sun)
      sound.play('clear')
    } else {
      const storm = key === 'storm'
      if (storm && j.storm < 100 && !quest) {
        s.brief('The storm is still gathering')
        return
      }
      if (storm) {
        j.storm = 0
        this.cool.storm = 1.3
      } else {
        this.cool.sunburst = j.tidePath.includes(9) && !this.second ? 1 : j.tidePath.includes(6) ? 7 : 9
        this.second = !this.second
      }
      const r = storm ? 42 : 12.5
      this.shield = 4.5 + (j.tidePath.includes(8) ? 2 : 0)
      s.pulse(storm ? 'storm' : 'burst', r, j, storm ? sea : sun)
      sound.play('burst')
      s.shake = 0.48
      for (const m of this.live)
        if (dist(j, m) < r)
          this.hit(m, storm ? 225 : m.name === 'Cage Shade' ? 174 : 58, 14, angle(j, m), true)
    }
    this.strike = 1
    if (s.field && !s.sailing) { s.field.casts++; s.field.usedGifts.add(key) }
    s.castProgress(key)
  }
  update(dt: number) {
    const s = this.sim,
      j = s.j,
      i = s.input
    this.flash = Math.max(0, this.flash - dt)
    this.dodge = Math.max(0, this.dodge - dt)
    this.safe -= dt
    this.strike = Math.max(0, this.strike - dt * 2.54)
    this.strikeDelay -= dt
    this.slow -= dt
    this.vision = Math.max(0, this.vision - dt)
    this.shield -= dt
    this.counter -= dt
    this.bolt -= dt
    this.crewTime -= dt
    for (const k of Object.keys(this.cool) as (keyof typeof this.cool)[])
      this.cool[k] = Math.max(0, this.cool[k] - dt)
    this.reload = this.reload.map((left) => Math.max(0, left - dt))
    this.rounds = this.rounds.filter((round) => {
      round.delay -= dt
      if (round.delay > 0) return true
      if (round.target.hp > 0 && dist(round.target, round.aim) < 8.5) {
        this.hit(round.target, round.damage, 0, 0, true)
        s.pulse('burst', 3.4, round.target, 0xffab62)
      } else s.pulse('spray', 2, round.aim)
      return false
    })
    this.guard = i.holding('guard') && j.stamina > 0 && !this.pending
    if (i.hit('guard')) this.guardAt = s.time
    if (this.pending) {
      this.pending.left -= dt
      if (this.pending.left <= 0) {
        const { heavy, wave } = this.pending; this.pending = null
        this.action(heavy, wave, true)
      }
    }
    if (i.hit('lock')) {
      this.lock = !this.lock
      s.brief(this.lock ? 'Focus on' : 'Focus off', 1.1)
    }
    const large = s.sailing && j.aboard >= 4, fishing = s.fishingMode
    if (i.holding('attack') || (!fishing && i.holding('tidecall'))) this.charge = Math.min(1.25, this.charge + dt)
    const cast = i.lifted('tidecall') && !fishing, strike = i.lifted('attack')
    if (cast || strike) {
      const heavy = this.charge > .43
      if (s.sailing && (cast || !large)) this.action(heavy, cast)
      else if (large && strike) s.brief(this.sim.key('sunburst') + ' Port  /  ' + this.sim.key('call') + ' Starboard', 1.45)
      else if (!this.pending && this.strikeDelay <= 0 && this.dodge <= .03 && !this.guard) this.pending = { left: heavy ? .26 : .125, heavy, wave: cast }
      this.charge = 0
    }
    const questGift = s.questPresent && s.task?.kind === 'cast' ? s.task.key : undefined
    if (i.hit('sunburst')) {
      if (questGift === 'sunburst') this.power('sunburst')
      else if (large) this.broadside(-1)
      else if (s.sailing) {
        if (this.bolt <= 0) {
          this.bolt = j.tidePath.includes(14) ? 3 : 4
          s.pulse('wave', 48)
          for (const m of this.live) if (m.boat && dist(j, m) < 48) this.hit(m, 125, 0, 0, true)
          sound.play('burst')
        }
      } else this.power('sunburst')
    }
    if (i.hit('call')) { if (large && questGift !== 'call') this.broadside(1); else this.power('call') }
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
      this.outOfDanger += dt
      if (this.outOfDanger > 4) {
        j.spirit = Math.min(maxSpirit(j), j.spirit + dt * 4)
        if (this.outOfDanger > 8) j.hp = Math.min(maxHp(j), j.hp + dt * 3.6)
      }
      if (this.mobs.length) {
        const mode = this.mode
        this.mobs = []
        this.lock = false
        s.persist()
        sound.play('clear')
        if ((mode === 'quest' || mode === 'naval') && this.stepId === `${j.mission}:${j.beat}`) {
          s.finish()
          return
        }
        if (mode === 'camp') {
          const t = s.task
          if (t) s.increment(t)
          return
        }
        if (mode === 'watch' || mode === 'bounty') {
          flag(j, this.reward)
          xp(j, 100)
          s.brief(mode === 'watch' ? 'Watch liberated · +1 unity' : 'Fleet bounty · +1 sunstone')
          if (mode === 'bounty') j.stones++
        }
      }
      return
    }
    this.outOfDanger = 0
    const nearest = this.nearest!
    if (dist(nearest, j) > (nearest.boat ? 150 : 83)) {
      this.mobs = []
      this.lock = false
      s.brief('You left the encounter')
      return
    }
    if (!s.sailing && this.lock && s.time - s.lastLook > 0.65) {
      j.yaw += delta(j.yaw, angle(j, nearest)) * clamp(dt * 4.2)
      if (s.speed < 0.2) s.facing = j.yaw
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
      this.hit(nearest, 8 + unity(j) * 0.18, 0, 0, true)
      s.pulse('shot', 0.7, step(j, j.yaw + 1.8, 3), sun, nearest)
    }
    for (const m of this.mobs) {
      m.hurt = Math.max(0, m.hurt - dt)
      m.stun -= dt
      m.action = Math.max(0, m.action - dt * 2.8)
      m.dead = Math.max(0, m.dead - dt)
      m.speed = 0
      if (m.hp <= 0 || m.stun > 0) continue
      const d = dist(m, j),
        turn = angle(m, j),
        approach = m.boat && j.aboard >= 4 ? turn + (d < 34 ? 1.34 : d < 58 ? .63 : .17) : turn,
        speed = m.boat ? 6.1 : m.boss ? 3.92 : m.name === 'Corsair' ? 4.6 : 3.15
      if (m.wind <= 0) m.yaw += delta(m.yaw, approach) * clamp(dt * (m.boat ? 1.12 : 7))
      m.timer -= dt * rate
      if (m.wind > 0) {
        m.wind -= dt * rate
        if (m.wind <= 0) {
          m.action = 1
          m.timer = m.interval * (s.crouch ? 1.26 : 1)
          const ranged = m.range > 5 || (m.phase === 2 && m.boss)
          if (m.heavy) {
            s.pulse('burst', 4.6, m, fire)
            sound.play('burst')
          } else if (ranged) s.pulse('shot', 0.55, m, fire, step(m, m.intent, d))
          else s.pulse('slash', 1.6, m, fire, undefined, m.intent)
          const sidestep = Math.abs(delta(m.intent, turn))
          const connects = m.heavy
            ? d < 4.6 && s.air < 0.22
            : d < (ranged ? Math.max(12, m.range) + 1 : m.range + 0.45) &&
              sidestep < (ranged ? Math.max(0.108, 2.4 / Math.max(1, d)) : 1.51)
          if (connects && this.dodge < .045) this.damage(m.power * (m.heavy ? 1.37 : 1), m)
          else if (this.dodge > 0.01) {
            this.stormGain(6)
            if (s.field) s.field.dodges++
            s.brief('Perfect dodge', 1)
          }
          if (s.paused) return
        }
        continue
      }
      if (d > (m.boat ? 9 : m.range * 0.81)) {
        m.speed = speed * rate
        const to = step(m, m.boat ? m.yaw : turn, Math.min(d - 0.75, dt * m.speed))
        for (const a of this.mobs)
          if (m !== a && a.hp > 0) {
            const sep = dist(a, to)
            if (sep > 0 && sep < 1.07) {
              to.x += (to.x - a.x) * (1.07 - sep) * 0.5
              to.z += (to.z - a.z) * (1.07 - sep) * 0.5
            }
          }
        if (!m.boat && !s.below) {
          for (const wall of s.barriers)
            if (Math.abs(wall.x - to.x) < wall.r + 0.46 && Math.abs(wall.z - to.z) < wall.r + 0.46)
              s.resolve(to, wall)
        }
        if (!m.boat || s.floor(to) < -0.13) Object.assign(m, to)
      }
      if (m.timer <= 0 && d <= (m.phase > 1 ? 12 : m.range) + 0.12) {
        m.heavy = d < 4.7 && (m.boss && m.phase >= 2 || !m.boat && (m.name === 'Officer' || m.name === 'Ironclad') && ++m.poise % 3 === 0)
        m.wind = m.heavy ? 1.09 : m.boat ? .89 : m.boss ? .67 : m.name === 'Officer' ? .62 : .51
        m.intent = turn
      }
      if (m.boat && s.sailing && d < 8 && Math.abs(s.sailSpeed) > 7) {
        this.hit(m, 68, 0, 0, true)
        s.sailSpeed *= -0.3
        this.damage(7)
      }
    }
  }
}

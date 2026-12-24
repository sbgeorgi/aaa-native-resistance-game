import type { LabQuality, ScenarioId } from '@/lib/trials'
import type { TrialRun } from '@/lib/trial-results'
import { defaults, vessels, type Settings } from './catalog'
import { expedition, maxHp, maxSpirit, maxStamina, type Journey } from './journey'
import { angle, bare, clamp, dist, ground, islands, place, rand, step, type Point } from './world'
import type { Simulation } from './simulation'
import type { Mob } from './combat'
import { creatureGate, SQUADS } from './bestiary'
import { inlandSpot, shoreSpot } from './patrols'
import { sound } from './sound'

const sites: Record<ScenarioId, number> = { sail: 0, broadside: 1, fishing: 4, duel: 0, gauntlet: 0, swim: 4, glide: 5, magic: 5, wilds: 2, falls: 1, volcano: 6, pack: 0, muster: 0, sounder: 2, tierra: 2, shore: 4 }
const isBoat = (mode: ScenarioId) => mode === 'sail' || mode === 'broadside' || mode === 'fishing'
function water(reference: Point, min: number, max: number) {
  for (let radius = 0; radius <= 105; radius += 7) for (let a = 0; a < (radius ? 12 : 1); a++) {
    const p = step(reference, a / 12 * Math.PI * 2, radius), depth = -bare(p)
    if (depth >= min && depth <= max) return p
  }
  return reference
}
function cliff() {
  const a = islands[5]
  let found = step(a, 1.95, 56), toward = 1.95, score = -1000
  for (let r = 44; r <= 151; r += 10) for (let i = 0; i < 22; i++) {
    const yaw = i / 22 * Math.PI * 2, p = step(a, yaw, r), h = ground(p)
    const drop = h - ground(step(p, yaw, 25))
    if (h > 20 && drop * 2 + h > score) { found = p; toward = yaw; score = drop * 2 + h }
  }
  return { p: found, toward }
}

// fits (0.18 patrols): only ground that passes it; with none, the default spot is returned for the caller to reject
export function court(site: number, fits?: (p: Point) => boolean) {
  let result = place(site,-38,97), best = Infinity
  for (let x = -73; x <= 79; x += 8) for (let z = 90; z <= 142; z += 6) {
    const p = place(site,x,z), h = ground(p)
    if (h < 4 || h > 32 || (fits && !fits(p))) continue
    const range = Math.max(...[0,1.57,3.14,4.71].map(q => Math.abs(ground(step(p,q,9)) - h)))
    const score = range * 5 + Math.abs(Math.abs(x)-47)*.065 + (z-90)*.036
    if (score < best) { result = p; best = score }
  }
  return result
}

const GOLDEN_HOUR = 17.66
// 05 Bestiary (0.18): the foe or squad each trial meets
const BESTIARY: Partial<Record<ScenarioId, string>> = { pack: 'Dog pack', muster: 'Escuadra mayor', sounder: 'Sounder', tierra: 'Jaguar', shore: 'American crocodile' }
const courtly = (mode: ScenarioId) => mode === 'duel' || mode === 'gauntlet' || mode === 'magic' || mode === 'pack' || mode === 'muster'
const battle = (mode: ScenarioId) => courtly(mode) || mode === 'broadside' || !!BESTIARY[mode]

export function fieldJourney(mode: ScenarioId, quality: LabQuality, difficulty: Settings['difficulty'] = 'Normal'): Journey {
  const site = sites[mode], motion = typeof matchMedia !== 'function' || !matchMedia('(prefers-reduced-motion: reduce)').matches,
    j = expedition({ ...defaults, quality, motion, difficulty, binds: { ...defaults.binds } }, site, false)
  let p: Point = place(site, 12, 69), yaw = 0
  if (mode === 'sail' || mode === 'broadside') { p = water({ x: 481, z: mode === 'sail' ? 49 : 115 }, 6, 35); yaw = 1.98 }
  if (mode === 'fishing') { p = water(place(4, -14, -10), 2.2, 12); yaw = angle(p, islands[4]) }
  if (mode === 'swim') { p = water(place(4, 44, -10), 5, 14); yaw = angle(islands[4], p) + .12 }
  if (mode === 'duel' || mode === 'gauntlet' || mode === 'pack' || mode === 'muster') { p = court(0); yaw = 0 }
  if (mode === 'sounder' || mode === 'tierra') { p = inlandSpot(2) ?? place(2, 34, 75); yaw = angle(p, islands[2]) }
  if (mode === 'shore') { const bank = shoreSpot(4) ?? place(4, -36, 58); p = step(bank, angle(bank, islands[4]), 9); yaw = angle(p, bank) }
  if (mode === 'duel' || mode === 'gauntlet' || BESTIARY[mode]) { j.weapon = 1; j.level = 2 }
  if (mode === 'magic') { p = court(5); yaw = 0; j.weapon = 0 }
  if (mode === 'glide') { const view = cliff(); p = view.p; yaw = view.toward }
  if (mode === 'wilds') { p = inlandSpot(2) ?? place(2, 34, 75); yaw = angle(p, islands[2]) + Math.PI / 2 } // open ground: the old start had a rock pressing the camera into her back
  if (mode === 'falls') { p = step(step(islands[1], .28, 91), 1.78, 18); yaw = -1.25 }
  if (mode === 'volcano') { p = step(islands[6], 3.02, 99); yaw = angle(p, islands[6]) }
  // Sanctum Gold (0.13): the duelling courts are lit at golden hour instead of flat noon
  const golden = courtly(mode)
  Object.assign(j, p, { yaw, hour: golden ? GOLDEN_HOUR : mode === 'volcano' ? 17.3 : mode === 'broadside' ? 16.8 : mode === 'sail' ? 15.26 : 10.5 })
  if (isBoat(mode)) { j.aboard = 4; j.hull = vessels[4].hull + j.ship.tiers[0] * 100; if (mode === 'broadside') j.inventory.part = 2 }
  if (battle(mode)) { j.hp = maxHp(j); j.stamina = maxStamina(j); j.spirit = maxSpirit(j) }
  return j
}

type Gate = Point & { label: string; radius: number; depth?: number }
export type FieldMetrics = { seconds: number; meters: number; actions: number; parries: number; dodges: number; shots: number; fish: number; gates: number; complete: boolean; interrupts: number; misses: number }

export class FieldTrial {
  gates: Gate[] = []
  last: Point
  done = false
  traveled = 0
  elapsed = 0
  glide = 0
  reached = 0
  hits = 0
  casts = 0
  shots = 0
  volleysLanded = 0
  fish = 0
  parries = 0
  dodges = 0
  interrupts = 0
  misses = 0
  taken = 0 // hits that got past the guard
  private cardAt = 0
  wave = 1
  nextWaveAt = 0
  private fell = ''
  private roster: Mob[] = []
  startX: number
  startZ: number
  usedGifts = new Set<string>()
  foes = '' // a bestiary fight waiting on creatureGate
  foesAt?: Point
  glade?: Point // wild bestiary trials: plants cleared around the fight, no court
  constructor(readonly mode: ScenarioId, s: Simulation) {
    const j = s.j
    this.last = { x: j.x, z: j.z }
    this.startX = j.x; this.startZ = j.z
    if (battle(mode)) s.combat.rng = rand(20903 + Array.from(mode).reduce((n, char) => n + char.charCodeAt(0) * 41, 0))
    if (s.sailing) { s.y = s.surface(j) + 2.8; s.pitch = .27 }
    if (mode === 'sail') {
      const origin = { ...this.last }
      this.gates = [50,105,165].map((d, i) => ({ ...water(step(origin, j.yaw + .11 * i, d), 4, 30), label: `Channel mark ${i+1} / 3`, radius: 14 }))
    } else if (mode === 'swim') {
      s.y = s.surface(j) - .66
      this.gates = [13,28,48].map((d, i) => ({ ...water(step(j, j.yaw + i * .2, d), 4, 16), label: i === 2 ? 'Surface past the reef' : `Dive marker ${i+1} / 2`, radius: i === 2 ? 7 : 8, depth: i === 2 ? 0 : -1.85 - i * 1.23 }))
    } else if (mode === 'broadside') {
      s.combat.start('Rival caravel', 1, step(j, j.yaw + 1.57, 50), 'naval')
      const opponent = s.combat.mobs[0]
      if (opponent) { Object.assign(opponent, water(step(j, j.yaw + 1.42, 47), 4, 30)); opponent.hp = opponent.max = 235; opponent.timer = 3.8; opponent.yaw = j.yaw + .7 }
    } else if (mode === 'duel' || mode === 'gauntlet' || mode === 'magic') {
      s.combat.start(mode === 'magic' ? 'Cage Shade' : 'Officer', mode === 'duel' ? 1 : 3, step(j, j.yaw, mode === 'magic' ? 7 : 5.2), 'optional', '', 1)
      for (const enemy of s.combat.mobs) {
        enemy.timer += .82 + .24 * enemy.index
        if (mode === 'duel') { enemy.hp = enemy.max = 208; enemy.guard = 'top'; enemy.timer = 1.56 }
        if (mode === 'magic') enemy.power *= .83
      }
    } else if (BESTIARY[mode]) {
      this.foes = BESTIARY[mode]!
      this.foesAt = mode === 'shore' ? shoreSpot(4) ?? step(j, j.yaw, 9) : step(j, j.yaw, 8.5)
      if (!courtly(mode)) this.glade = { x: (j.x + this.foesAt.x) / 2, z: (j.z + this.foesAt.z) / 2 }
    } else if (mode === 'glide') {
      s.y += 4.1; s.vy = -.26; s.air = .44; s.pitch = .21
    } else if (mode === 'wilds') {
      this.gates = [ { ...step(j, j.yaw, 33), label: 'Rainwood understory', radius: 10 }, { ...place(2, 54, 144), label: 'Canopy overlook', radius: 14 } ]
    } else if (mode === 'falls') {
      this.gates = [ { ...step(islands[1], .28, 100), label: 'Lower watercourse', radius: 11 }, { ...step(islands[1], .28, 53), label: 'Falls overlook', radius: 13 } ]
    } else if (mode === 'volcano') {
      this.gates = [ { ...step(islands[6], 3.02, 67), label: 'Basalt shelf', radius: 13 }, { ...step(islands[6], 3.02, 36), label: 'Caldera rim', radius: 14 } ]
    }
    this.roster = [...s.combat.mobs]
    this.pin(s)
  }
  get goal() { return this.gates[this.reached] }
  get combat() { return battle(this.mode) }
  get remaining() { return this.roster.filter((m) => m.hp > 0).length }
  get clearing() {
    return courtly(this.mode) ? { x: this.startX, z: this.startZ - 3.5 } : undefined
  }
  pin(s: Simulation) { const gate = this.goal; s.j.pin = gate ? { x: gate.x, z: gate.z, label: gate.label } : null }
  fail(message: string) { if (!this.done) this.fell = message }
  private reinforcements(s: Simulation) {
    const c = s.combat, center = this.clearing!, j = s.j, yaw = dist(j, center) < 1 ? s.facing : angle(j, center)
    const at = dist(j, center) < 15 ? j : center
    c.start('Rodelero', 1, step(at, yaw - .48, 5.3), 'optional', '', 1)
    const iron = c.foe('Ironclad', 1, step(at, yaw + .68, 6.45), 1)
    c.seat(iron, center)
    c.mobs.push(iron)
    for (const m of c.mobs) m.timer += .66 + m.index * .38
    this.roster = [...c.mobs]
    s.brief('Wave 2 / 2 · The shield line', 1.9, true)
    sound.play('tell')
  }
  update(s: Simulation, dt: number) {
    const j = s.j
    // The sim clock runs an hour a minute: hold the sparring courts at golden hour (and never into Cage Shade's night rule)
    if (this.clearing) j.hour = GOLDEN_HOUR
    if (this.done) {
      // the last blow and the seal are seen first
      if (this.cardAt && s.time >= this.cardAt) { this.cardAt = 0; s.menu({ type: 'result' }) }
      return
    }
    if (this.fell) { s.menu({ type: 'defeat', title: 'Trial ended', lines: [this.fell] }); return }
    if (this.foes && this.foesAt) {
      // Creature models load lazily: the fight starts once the renderer has them, and never as a stand-in
      const gate = creatureGate.check([this.foes])
      if (gate === 'failed') { this.fail('The creature models could not load. Retry or switch to the 2D chart.'); this.foes = '' }
      else if (gate === 'ready') {
        s.combat.start(this.foes, SQUADS[this.foes]?.length ?? 1, this.foesAt, 'optional', '', 1)
        for (const enemy of s.combat.mobs) enemy.timer += 1.1
        this.roster = [...s.combat.mobs]
        this.foes = ''
      }
    }
    this.elapsed += dt
    const moved = dist(j, this.last)
    if (moved < 10) this.traveled += moved
    this.last = { x: j.x, z: j.z }
    if (s.glide) this.glide += dt
    this.fish = s.marine.catchCount
    if (this.mode === 'magic' && j.spirit < maxSpirit(j) * .65 && s.combat.charge <= 0) j.spirit = Math.min(maxSpirit(j), j.spirit + dt * 5.6)
    if (this.combat && this.remaining && !s.combat.mobs.length) { this.fail('You left the encounter. Retry to begin a new run.'); return }
    const cleared = this.roster.length > 0 && !this.remaining
    if (this.mode === 'gauntlet' && cleared && this.wave === 1) {
      if (!this.nextWaveAt) {
        this.nextWaveAt = s.time + 2.7
        j.hp = Math.min(maxHp(j), j.hp + 21)
        j.stamina = Math.min(maxStamina(j), j.stamina + 40)
        s.brief('First wave clear · catch your breath', 2.3, true)
        sound.play('seal')
      } else if (s.time >= this.nextWaveAt) { this.wave++; this.nextWaveAt = 0; this.reinforcements(s) }
      return
    }
    const gate = this.goal
    if (gate && dist(gate, j) < gate.radius && (gate.depth == null || (gate.depth === 0 ? !s.diving && s.y >= -1.16 : s.y <= gate.depth))) {
      this.reached++; this.pin(s)
      s.brief(`${gate.label} · reached`, 1.85)
      s.pulse('spark', 1.2, j, 0xeac27a)
    } else if (gate && !j.pin) this.pin(s)
    const complete = this.gates.length ? this.reached >= this.gates.length
      : this.mode === 'glide' ? this.glide >= 2.7 && this.traveled > 16
      : this.mode === 'fishing' ? this.fish >= 1
      : this.mode === 'magic' ? this.usedGifts.size >= 3 && cleared
      : cleared && this.hits > 0 && dist({ x: this.startX, z: this.startZ }, j) < (this.mode === 'broadside' ? 190 : 82)
    if (complete) {
      this.done = true
      s.brief(this.combat ? 'Encounter cleared' : 'Playtest objective complete', 3)
      s.pulse('spark', 2, j, 0xeac27a)
      if (this.combat) { sound.play('seal'); this.cardAt = s.time + 1.1 }
    }
  }
  /** A fight that was really joined: a load failure or a sail has no result card */
  get joined() { return this.combat && this.roster.length > 0 }
  result(s: Simulation, won: boolean): TrialRun {
    const j = s.j
    // a fall refills her before the card opens, and only a named failure leaves her as she was
    const left = this.mode === 'broadside' ? j.hull / (vessels[4].hull + 100 * j.ship.tiers[0]) : won || this.fell ? j.hp / maxHp(j) : 0
    const par = this.mode === 'gauntlet' ? 55 : this.mode === 'broadside' ? 44 : this.mode === 'duel' ? 24 : 36
    const play = this.mode === 'broadside' ? this.volleysLanded * 46 : this.parries * 32 + this.dodges * 26 + this.interrupts * 13 + (this.mode === 'magic' ? this.usedGifts.size * 20 : 0)
    const score = Math.round(390 + 280 * clamp(left) + 220 * clamp(1 - this.elapsed / (par * 2.6)) + Math.min(110, play) - Math.min(65, this.misses * 5))
    return { won, seconds: Math.max(1, Math.round(this.elapsed)), vitality: Math.round(clamp(left) * 100), parries: this.parries, dodges: this.dodges, taken: this.taken, score, reason: won ? '' : this.fell }
  }
  metrics(): FieldMetrics {
    return { seconds: Math.max(1, Math.round(this.elapsed)), meters: Math.round(this.traveled), actions: this.hits + this.casts, parries: this.parries, dodges: this.dodges, shots: this.shots, fish: this.fish, gates: this.reached, complete: this.done, interrupts: this.interrupts, misses: this.misses }
  }
}

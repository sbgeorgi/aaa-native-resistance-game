// Mini-quests on the clock: canoa regattas, tours round an island, channel swims and pearl descents. Courses are laid from each island's own
// coast and sea floor, rivals sail the same water, and a medal is a time you can beat again. No three.js here.
import { deepSites } from '../deep-sites'
import { sound } from '../sound'
import { angle, clamp, delta, dist, ground, islands, place, step, tau, type Point } from '../world'
import type { Craft } from './skills'
import type { Waters } from './waters'

export type TrialKind = 'sail' | 'tour' | 'swim' | 'dive'
export type Mark = Point & { yaw: number; w: number; y?: number }
export type Trial = {
  id: string; site: number; kind: TrialKind; name: string; blurb: string; craft: Craft
  start: Point & { yaw: number }; marks: Mark[]; length: number
  /** Seconds for gold, silver, bronze */
  par: [number, number, number]
  rivals: number
}
export type Racer = Point & {
  name: string; yaw: number; v: number; next: number; pace: number; lane: number; color: number; seed: number; index: number
  done: number; y: number; type: number; speed: number; friendly: true
}
export type Run = {
  trial: Trial; phase: 'count' | 'go'; t: number; next: number; penalty: number; racers: Racer[]
  place: number; draft: number; splits: number[]; best: number; last: Point; start: number
  /** 0..1: how much of your wind a rival to windward takes */
  shadow: number
  /** How you left the line, once the horn has gone */
  launch?: 'early' | 'good' | 'perfect'
}
export type Result = { trial: Trial; time: number; medal: number; place: number; of: number; best: boolean; was: number; gold: number; t: number; penalty: number }

export const MEDALS = ['No medal', 'Bronze', 'Silver', 'Gold'] as const
const NAMES = ['Yaro', 'Anaca', 'Guarex', 'Mayrení', 'Baní', 'Coaxi', 'Tuira', 'Inriri']
const COLORS = [0xd8573a, 0xe8b44a, 0x4fb6a8, 0x7f6bd1]
const LOOPS: [number, number][][] = [
  [[30, -44], [-58, -104], [18, -186], [126, -168], [150, -84], [62, -58]],
  [[-30, -44], [64, -96], [0, -150], [-96, -196], [-150, -110], [-70, -62]],
  [[24, -44], [108, -92], [40, -142], [-36, -212], [-128, -150], [-82, -66]],
  [[-24, -44], [-112, -90], [-40, -160], [52, -220], [136, -132], [70, -64]],
]
const SAIL_NAMES = ['Harbour Dash', 'Cliffwater Dash', 'Dyewood Dash', 'Terrace Dash', 'Salt Mirror Dash', 'Mistwater Dash', 'Cinder Dash', 'Bastion Dash']
const SWIM_NAMES = ['Pier Swim', 'Cove Swim', 'Mangrove Swim', 'Reef-singer’s Swim', 'Ray’s Mile', 'Cold Spring Swim', 'Warm Vent Swim', 'Under the Guns']
const DIVE_NAMES = ['First Pearls', 'Falling Water', 'Root Garden', 'Drowned Court', 'Turquoise Stair', 'Star-stone Descent', 'Ember Garden', 'Iron Shadow']

const wet = (p: Point, d: number) => ground(p) < -d && [0, 1, 2, 3].every((k) => ground(step(p, (k * tau) / 4, 6)) < -d)
const open = (a: Point, b: Point, d: number) => {
  const n = Math.ceil(dist(a, b) / 8)
  for (let i = 1; i < n; i++) if (ground({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n }) > -d) return false
  return true
}
/** Moves points seaward until they and the legs between them have water, then turns them into gates across the course */
function lay(site: number, raw: Point[], depth: number, w: number, loop: boolean): Mark[] {
  const c = islands[site], out = (p: Point) => step(p, angle(c, p), 9)
  let pts = raw.map((p) => {
    for (let k = 0; k < 22 && !wet(p, depth); k++) p = out(p)
    return p
  })
  for (let pass = 0; pass < 3; pass++) {
    const next: Point[] = [pts[0]]
    for (let k = 1; k < pts.length; k++) {
      const a = next.at(-1)!, b = pts[k]
      if (!open(a, b, depth * 0.6) && dist(a, b) > 34) {
        let m: Point = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
        for (let n = 0; n < 26 && !wet(m, depth); n++) m = out(m)
        next.push(m)
      }
      next.push(b)
    }
    if (next.length === pts.length) break
    pts = next
  }
  return gates(pts, w, loop)
}
/** Points along a course, turned into gates that face the way it runs */
function gates(pts: Point[], w: number, loop: boolean): Mark[] {
  return pts.map((p, k) => {
    const a = pts[k - 1] ?? p, b = pts[k + 1] ?? (loop ? pts[1] : p), i = k ? angle(a, p) : angle(p, b)
    return { x: p.x, z: p.z, yaw: b === p ? i : i + delta(i, angle(p, b)) / 2, w }
  })
}
const span = (a: Mark[]) => a.slice(1).reduce((n, p, k) => n + Math.hypot(dist(a[k], p), (p.y ?? 0) - (a[k].y ?? 0)), 0)

const laid = new Map<number, Trial[]>()
export function trialsOf(site: number): Trial[] {
  const held = laid.get(site)
  if (held || site >= 8) return held ?? []
  const out: Trial[] = [], hard = 1 + site * 0.018
  const make = (kind: TrialKind, name: string, blurb: string, craft: Craft, marks: Mark[], pace: [number, number, number], rivals: number) => {
    const length = span(marks), s = marks[0]
    out.push({
      id: `${kind}:${site}`, site, kind, name, blurb, craft, marks: marks.slice(1), start: { x: s.x, z: s.z, yaw: angle(s, marks[1]) }, length, rivals,
      par: pace.map((v) => Math.round((length / (v * hard)) * 10) / 10) as Trial['par'],
    })
  }
  const loop = LOOPS[site % 4].map(([u, v]) => place(site, u, v))
  make('sail', SAIL_NAMES[site], 'Round every gate in a sea canoe. Paddle on the beat, ride the swell, sit in a rival’s wash.', 'helm', lay(site, [...loop, loop[0]], 2, 17, true), [11.9, 10.7, 9.3], 3)
  // a lap of the island: the shortest round of twenty points whose legs all lie in open water, between the coast and whatever cay stands off it
  const a = islands[site], n = 20, at = (k: number, f: number): Point => ({ x: a.x + Math.cos(-Math.PI / 2 + (k / n) * tau) * a.rx * f, z: a.z + Math.sin(-Math.PI / 2 + (k / n) * tau) * a.rz * f })
  const free = (k: number, from: number) => Array.from({ length: 24 }, (_, i) => from + i * 0.03).filter((f) => wet(at(k, f), 3))
  const home = free(0, 1.13)[0] ?? 1.35
  let front = [{ f: home, cost: 0, path: [home] }], blocked = false // Ceniza shares a shelf with the isle beside it: no lap there
  for (let k = 1; k < n; k++) {
    const next: typeof front = []
    for (const f of free(k, 1.03)) {
      let best: (typeof front)[number] | null = null, least = Infinity
      for (const p of front) {
        const cost = p.cost + (f - 1) + Math.abs(f - p.f) * 2.2
        if (cost < least && open(at(k - 1, p.f), at(k, f), 2.4) && (k < n - 1 || open(at(k, f), at(0, home), 2.4))) (best = p), (least = cost)
      }
      if (best) next.push({ f, cost: least, path: [...best.path, f] })
    }
    if (!next.length) {
      blocked = true
      break
    }
    front = next
  }
  const lap = front.reduce((p, q) => (q.cost < p.cost ? q : p)).path, ring = [...lap.map((f, k) => at(k, f)), at(0, home)]
  if (!blocked) make('tour', `Round ${a.name}`, 'The whole coast in one breath of wind. Win silver in the dash to enter.', 'helm', gates(ring, 24, true), [12.3, 11.1, 9.6], 3)
  const flip = site % 2 ? 1 : -1, swim = [[12, -20], [38, -40], [74, -34], [92, -66], [46, -82], [12, -44]].map(([u, v]) => place(site, u * flip, v))
  make('swim', SWIM_NAMES[site], 'Open water, pier to pier. Stroke on the beat and your arms last the distance.', 'swim', lay(site, swim, 1.7, 9, false), [4.35, 3.9, 3.3], 2)
  // the descent winds over the nearest reef or ruin with room above it
  const spot = deepSites(site).filter((q) => q.y < -5.5 && q.y > -14.5 && q.kind !== 'hole').sort((p, q) => dist(p, place(site, 0, -10)) - dist(q, place(site, 0, -10)))[0]
  const o = spot ?? place(site, 40 * flip, -120), dive: Mark[] = []
  for (let k = 0; k < 10; k++) {
    let p = step(o, k * 0.92 + site, 8 + k * 2.5)
    for (let n = 0; n < 12 && ground(p) > -4.2; n++) p = step(p, angle(a, p), 5)
    dive.push({ ...p, yaw: 0, w: 4.6, y: k ? Math.max(ground(p) + 1.4 + (k % 3) * 1.1, -13) : 0 })
  }
  dive.push({ ...step(o, site + 6.2, 6), yaw: 0, w: 7, y: 0 })
  for (let k = 0; k < dive.length; k++) dive[k].yaw = angle(dive[k], dive[Math.min(k + 1, dive.length - 1)])
  dive[dive.length - 1].yaw = dive[dive.length - 2].yaw
  make('dive', DIVE_NAMES[site], 'Nine hoops along the sea floor and back to the light, on the air you bring.', 'dive', dive, [6, 5.15, 4], 0)
  laid.set(site, out)
  return out
}
export const trialById = (id: string) => trialsOf(+id.split(':')[1] || 0).find((t) => t.id === id)
/** Metres past a gate's line (+ beyond) and to its right */
export const across = (m: Mark, p: Point) => {
  const dx = p.x - m.x, dz = p.z - m.z, s = Math.sin(m.yaw), c = Math.cos(m.yaw)
  return { along: dx * s - dz * c, side: dx * c + dz * s }
}

export class Regatta {
  run: Run | null = null
  result: Result | null = null
  /** Seconds of the push from a clean start or a gate threaded in rhythm */
  boost = 0
  private stuck = 0
  private bumpT = -9
  constructor(private readonly w: Waters) {}
  private get s() {
    return this.w.sim
  }
  /** Nobody moves before the shell sounds */
  get held() {
    return !!this.run && (this.run.phase === 'count' || this.stuck > 0)
  }
  get goal(): (Mark & { label: string }) | undefined {
    const r = this.run
    return r ? { ...r.trial.marks[r.next], label: r.trial.name } : undefined
  }
  locked(t: Trial) {
    return t.kind === 'tour' && (this.w.save.trials[`sail:${t.site}`]?.medal ?? 0) < 2 ? 'Silver in the dash opens it' : ''
  }
  begin(id: string) {
    const s = this.s, t = trialById(id)
    if (!t || this.locked(t) || s.inBattle || s.below) return false
    this.w.angling.stop()
    this.result = null
    const water = t.kind === 'swim' || t.kind === 'dive', moored = s.sailing && !water ? null : s.sailing ? { x: s.j.x, z: s.j.z, yaw: s.boatYaw, type: s.j.aboard } : s.j.moored
    if (water) {
      s.warp(t.start, t.start.yaw)
      s.y = s.surface(t.start) - 0.74
      s.swimming = true
    } else {
      s.combat.reset()
      s.board(0, t.start, t.start.yaw)
      s.j.yaw = t.start.yaw
      s.refresh()
    }
    s.j.moored = moored
    s.j.stamina = 999
    s.j.pin = null
    const side = { x: Math.cos(t.start.yaw), z: Math.sin(t.start.yaw) }
    this.run = {
      trial: t, phase: 'count', t: -3.6, next: 0, penalty: 0, place: 1, draft: 0, splits: [], best: this.w.save.trials[id]?.best ?? 0, last: { x: s.j.x, z: s.j.z }, start: s.time, shadow: 0,
      racers: Array.from({ length: t.rivals }, (_, k) => {
        const lane = [-1, 1, -2, 2][k] * (water ? 2.6 : 5.2)
        return {
          x: t.start.x + side.x * lane, z: t.start.z + side.z * lane, y: 0, yaw: t.start.yaw, v: 0, speed: 0, next: 0, done: 0, friendly: true as const, index: 700 + t.site * 4 + k,
          name: NAMES[(t.site * 3 + k) % NAMES.length], lane: lane * 0.45, color: COLORS[k], seed: t.site * 7 + k * 3.7, type: k === 0 ? 1 : 0,
          pace: t.length / (t.par[k] * (k ? 1.01 : 1.015)),
        }
      }),
    }
    this.w.stroke.reset()
    this.boost = this.stuck = 0
    s.brief(t.name, 2.4)
    sound.play('bell')
    return true
  }
  quit(say = 'You leave the course') {
    if (!this.run) return
    this.run = null
    this.boost = this.stuck = 0
    this.s.brief(say, 1.8)
  }
  update(dt: number) {
    const s = this.s, r = this.run
    this.boost = Math.max(0, this.boost - dt)
    this.stuck = Math.max(0, this.stuck - dt)
    if (this.result && s.time - this.result.t > 11) this.result = null
    if (!r) return
    const t = r.trial, water = t.kind === 'swim' || t.kind === 'dive', was = r.t
    if (s.dying > 0 || s.below || s.inBattle || (!water && !s.sailing) || (water && !s.swimming && r.t > 1)) return this.quit(water ? 'You left the water' : undefined)
    r.t += dt
    if (r.phase === 'count') {
      if (Math.ceil(was) !== Math.ceil(r.t) && r.t < 0) sound.play('bell')
      s.sailSpeed = s.vx = s.vz = 0
      if (r.t >= 0) {
        r.phase = 'go'
        sound.play('burst')
        // leaning on the paddle before the shell is a false start; the first stroke right after it is a clean one
        if (s.input.z > 0.3 && s.time - this.armed > 0.45) {
          this.stuck = 0.8
          s.brief('False start', 1.2)
        } else if (s.input.z > 0.3) this.clean()
      }
    } else if (r.t < (this.w.perk('clean_start') ? 0.6 : 0.32) && s.input.z > 0.3 && !this.stuck && !this.boost) this.clean()
    if (s.input.z <= 0.3) this.armed = s.time
    for (const o of r.racers) this.sail(r, o, dt)
    const m = t.marks[r.next], a = across(m, r.last), b = across(m, s.j)
    let hit = false
    if (t.kind === 'dive') hit = Math.hypot(dist(m, s.j), (m.y ?? 0) - (s.y + 0.5)) < m.w / 2 + 0.4 || (m.y === 0 && dist(m, s.j) < m.w / 2 && !s.diving)
    else if (a.along < 0 && b.along >= 0) {
      if (Math.abs(b.side) < m.w / 2 + 1) hit = true
      else if (Math.abs(b.side) < m.w * 1.8) {
        hit = true
        r.penalty += 3
        s.brief('Wide of the gate · +3 s', 1.6)
        sound.play('hurt')
      }
    } else if (dist(m, s.j) < m.w * 0.42) hit = true
    r.last = { x: s.j.x, z: s.j.z }
    if (hit) {
      r.splits.push(r.t)
      r.next++
      s.pulse(t.kind === 'dive' ? 'spark' : 'wave', 2.4, m, 0xffd98a)
      sound.play(r.next >= t.marks.length ? 'clear' : 'bell')
      if (this.w.stroke.rhythm > 0.65 && t.kind !== 'dive') this.boost = Math.max(this.boost, 0.9)
      if (r.next >= t.marks.length) return this.finish(r)
    }
    // where you lie: gates first, then metres to the next one
    const far = (n: number, p: Point) => n * 1e4 - dist(p, t.marks[Math.min(n, t.marks.length - 1)])
    r.place = 1 + r.racers.filter((o) => o.done || far(o.next, o) > far(r.next, s.j)).length
    r.draft = water ? 0 : clamp(r.draft + dt * (this.wash(r) ? 1.3 : -1.6))
    if (r.t > t.par[2] * 3 + 40) this.quit('Out of time')
  }
  private armed = 0
  private clean() {
    this.boost = this.w.perk('clean_start') ? 2.2 : 1.4
    this.s.brief('Clean start', 1.1)
    this.s.pulse('spray', 1.6)
  }
  /** Close astern of a rival, in the smooth of her wake */
  private wash(r: Run) {
    const s = this.s
    return r.racers.some((o) => {
      const d = dist(s.j, o)
      return d > 2.6 && d < 15 && o.v > 5 && Math.abs(delta(angle(s.j, o), o.yaw)) < 0.42 && Math.abs(delta(s.boatYaw, o.yaw)) < 0.7
    })
  }
  private sail(r: Run, o: Racer, dt: number) {
    const t = r.trial, s = this.s
    o.y = s.surface(o)
    if (r.phase === 'count') return
    if (o.done) o.v = Math.max(1.2, o.v - dt * 2.4)
    const m = t.marks[Math.min(o.next, t.marks.length - 1)], swim = t.kind === 'swim'
    const goal = step(m, m.yaw + Math.PI / 2, clamp(o.lane, -m.w * 0.3, m.w * 0.3)), want = o.done ? o.yaw : angle(o, goal), turn = clamp(delta(o.yaw, want), -1, 1)
    o.yaw += clamp(turn * 2.4, swim ? -2 : -1.25, swim ? 2 : 1.25) * dt
    // the swell lifts them as it lifts you; a rival far ahead eases, one far behind digs in
    const ahead = (o.next - r.next) * 70 + (dist(s.j, t.marks[Math.min(r.next, t.marks.length - 1)]) - dist(o, m)), rub = 1 + clamp(-ahead / 900, -0.05, 0.07)
    const slope = s.surface(step(o, o.yaw, 3)) - s.surface(step(o, o.yaw, -3)), gait = 1 + 0.035 * Math.sin(r.t * 0.6 + o.seed) + 0.02 * Math.sin(r.t * 2.3 + o.seed * 2)
    const top = o.done ? o.v : o.pace * rub * gait * (1.03 - Math.abs(turn) * 0.22) - slope * (swim ? 0.4 : 2.6)
    o.v += (top - o.v) * (1 - Math.exp(-dt * 1.3))
    o.speed = o.v
    let p = step(o, o.yaw, o.v * dt)
    for (const q of r.racers) if (q !== o && dist(p, q) < (swim ? 1.5 : 3)) p = step(p, angle(q, p), dt * 2.4)
    // hulls that touch shove each other aside
    const gap = dist(p, s.j), least = swim ? 1.1 : 2.4
    if (gap < least && gap > 0.01 && r.phase === 'go') {
      const push = (least - gap) / 2, away = angle(s.j, p)
      p = step(p, away, push)
      const me = step(s.j, away + Math.PI, push)
      if (ground(me) < -0.8) Object.assign(s.j, me)
      if (!swim && s.time - this.bumpT > 0.7) {
        this.bumpT = s.time
        s.sailSpeed *= 0.86
        o.v *= 0.86
        s.shake = Math.max(s.shake, 0.16)
        s.pulse('spray', 1.6, p, 0xeafcff)
        sound.play('hit')
      }
    }
    if (ground(p) < -0.6) (o.x = p.x), (o.z = p.z)
    else o.yaw += dt * 1.4
    if (!o.done && (across(m, o).along > 0 && dist(o, m) < m.w * 1.5 || dist(o, m) < m.w * 0.4)) {
      o.next++
      if (o.next >= t.marks.length) o.done = r.t
    }
  }
  private finish(r: Run) {
    const s = this.s, t = r.trial, save = this.w.saveNow, time = Math.round((r.t + r.penalty) * 100) / 100
    const medal = time <= t.par[0] ? 3 : time <= t.par[1] ? 2 : time <= t.par[2] ? 1 : 0, had = save.trials[t.id], was = had?.medal ?? 0
    const place = 1 + r.racers.filter((o) => o.done && o.done < r.t).length, best = !had || !had.best || time < had.best
    save.trials[t.id] = { best: best ? time : had!.best, medal: Math.max(medal, was), runs: (had?.runs ?? 0) + 1 }
    const scale = (1 + t.site * 0.22) * (t.kind === 'tour' ? 1.8 : 1)
    // each medal is paid once in full; racing again still pays a little, so practice is never idle
    let gold = Math.round((6 + medal * 5) * scale)
    for (let m = was + 1; m <= medal; m++) gold += Math.round([0, 26, 48, 90][m] * scale)
    s.life.spill(s.j, { gold, xp: (20 + medal * 28) * scale, ...(medal === 3 && was < 3 ? { rolls: ['elite' as const], magicFind: 40 } : {}) })
    if (medal === 3 && was < 3) s.j.stones++
    this.w.gain(t.craft, (34 + medal * 26 + (4 - place) * 8 * (t.rivals ? 1 : 0)) * (t.kind === 'tour' ? 1.7 : 1) + (best && had ? 15 : 0))
    this.result = { trial: t, time, medal, place, of: t.rivals + 1, best: best && !!had, was, gold, t: s.time, penalty: r.penalty }
    this.run = null
    this.boost = 0
    s.pulse('burst', 7, s.j, [0x9fd8ff, 0xc98a55, 0xdfe6ea, 0xffcf62][medal])
    this.w.note({ kind: 'trial', trial: t.kind, site: t.site, medal })
    this.w.mastery(t.site)
    s.persist()
  }
}

// 0.26 Side quests (Simulation.errands): who gives them, where everything stands, and one step at a time beside the campaign.
// The save keeps only the step; what is half done within a step (two of three pots, a fight, a walk) starts again after a load
import { errands, type Errand, type ErrandProp, type ErrandSave, type Step } from './errand-list'
import { deepSites } from './deep-sites'
import { landmarks, trailAt } from './flora-trails'
import type { Pin } from './living'
import { campaign } from './missions'
import { markers, populateMap } from './places'
import { killXp } from './progression'
import { CHARM_IDS } from './satchel'
import { propSites } from './props'
import type { Prompt, Simulation } from './simulation'
import { sound } from './sound'
import { jobsOf } from './water/jobs'
import { wildSites } from './wilds'
import { angle, dist, ground, islands, place, rand, road, step, tau, village, type Point, type Site } from './world'

// ---- Placement: a pure function of the quest ----
type Spots = { home: Point; steps: Point[][]; ends: (Point | undefined)[]; loose: number }
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7)
const keeps = new Map<number, [Point, number][]>()
// What a quest keeps off, with the room each needs: story spots (a story prompt always wins), map points, camps and landmarks
function keepOf(a: Site) {
  let keep = keeps.get(a.id)
  if (!keep) {
    populateMap()
    keep = [
      ...markers.filter((m) => m.site === a.id).map((m): [Point, number] => [m, m.kind === 'loot' ? 3.4 : m.kind === 'pier' ? 12 : 8]),
      ...campaign.flatMap((m) => m.steps.flatMap((b) => b.points ?? [])).filter((p) => dist(p, a) < a.rx + a.rz).map((p): [Point, number] => [p, 9]),
      ...wildSites(a.id).map((w): [Point, number] => [w, w.kind === 'hamlet' ? 2 : w.kind === 'grove' ? 3 : w.kind === 'patrol' ? 0 : 16]),
      ...landmarks(a).map((l): [Point, number] => [l, l.r + 1]),
      ...propSites(a.id).map((o): [Point, number] => [o, 1.3]),
    ]
    keeps.set(a.id, keep)
  }
  return keep
}
function level(a: Site, p: Point, low: number) {
  const h = ground(p, a)
  if (h < low || h > a.peak * 0.86) return false
  for (let k = 0; k < 6; k++) if (Math.abs(ground(step(p, (k / 6) * tau, 1.6), a) - h) > 0.9) return false
  return true
}
/** `h2+45@1` → a point: near its anchor, level, dry, clear of the story, and on a path (no tree grows there) when it is away from a hamlet */
function spot(a: Site, q: Errand, where: string, taken: Point[], apart: number, spread = 0): { p: Point; loose: number } {
  const [, kind, n, off] = /^([hgvb])(\d?)([+-]?\d+)?/.exec(where)!, away = Number(off ?? 0)
  const wild = () => wildSites(a.id).find((w) => w.id === `wild_${a.id}_${kind === 'h' ? 'hamlet' : 'grove'}_${n}`)!
  const beach = kind === 'b', at = beach ? place(a.id, Number(n + (off ?? '')), 8) : kind === 'v' ? village(a.id) : wild(), path = !beach && away > 0
  const rng = rand(hash(q.id + where + taken.length)), keep = keepOf(a)
  for (let loose = 0; loose < 5; loose++)
    for (let k = 0; k < 500; k++) {
      const wide = spread + loose * 7, r = beach ? rng() * (10 + wide) : path ? away + (rng() - 0.5) * (8 + wide * 2) : 3.2 + rng() * (1.4 + wide * 0.4)
      const p = step(at, rng() * tau, r)
      if (!level(a, p, beach ? 0.35 : 0.6) || (beach && loose < 3 && ground(p, a) > 2.6)) continue
      if (path && loose < 3 && Math.min(trailAt(a, p.x, p.z), road(a, p.x - a.x, p.z - a.z)) > 2.2) continue
      if (taken.some((t) => dist(t, p) < apart) || keep.some(([o, room]) => dist(o, p) < (loose > 3 ? room / 2 : room))) continue
      return { p, loose }
    }
  return { p: { x: at.x + 3, z: at.z }, loose: 9 }
}
const laid = new Map<string, Spots>()
export function spotsOf(q: Errand): Spots {
  let out = laid.get(q.id)
  if (out) return out
  const a = islands[q.site], taken: Point[] = [], named = new Map<string, Point>()
  let loose = 0
  const find = (where: string, apart = 2.6, spread = 0) => {
    if (where === 'home') return out!.home
    let p = named.get(where)
    if (!p) {
      const got = spot(a, q, where, taken, apart, spread)
      loose = Math.max(loose, got.loose)
      taken.push((p = got.p))
      named.set(where, p)
    }
    return p
  }
  out = { home: { x: 0, z: 0 }, steps: [], ends: [], loose: 0 }
  out.home = typeof q.at === 'string' ? find(q.at) : q.at()[0]
  if (typeof q.at !== 'string') taken.push(out.home)
  for (const s of q.steps) {
    // several points of one step stand further and further out along the same paths
    out.steps.push(typeof s.at === 'function' ? s.at() : Array.from({ length: s.n ?? 1 }, (_, k) => find(k ? `${s.at}@${s.n}.${k}` : s.at as string, k ? (s.kind === 'go' ? 14 : 5) : 2.6, k * 3)))
    out.ends.push(s.to ? find(s.to) : undefined)
  }
  out.loose = loose
  laid.set(q.id, out)
  return out
}

// ---- Playing them ----
/** Someone a quest puts on the ground. `sign`: has a quest, waits for you, or neither */
export type Person = Point & { name: string; yaw: number; speed: number; small: boolean; index: number; sign: 'offer' | 'turn' | ''; use?: () => void }
export type Mark = Point & { id: string; prop: ErrandProp; label: string; live: boolean; use?: () => void }
type Run = { n: number; hit: Set<number>; group: number; won: boolean; walk: (Person & { on: boolean }) | null; wait: number }
const SMALL = ['Teyo', 'Siyo', 'Pío', 'Nilo', 'Lio', 'Toma']
const REACH = 4.3, HAND = 3.2, SEEN = 80, CALL = 46, FAR = 170, TRACKED = 3
const NONE: ErrandSave = { on: {}, done: [] }

export class Errands {
  /** Everyone and everything of the side quests round the hero: the renderer reads these */
  people: Person[] = []
  marks: Mark[] = []
  private readonly runs = new Map<string, Run>()
  private readonly stay: Person[] = [] // someone you walked in stays there until you leave
  private clock = 0
  constructor(private readonly sim: Simulation) {}

  private get kept(): ErrandSave {
    return this.sim.j.errands ?? NONE
  }
  private get save(): ErrandSave {
    return (this.sim.j.errands ??= { on: {}, done: [] })
  }
  /** Where the great turtle leads or rests, while someone follows it (S-4) */
  get turtle(): Point | undefined {
    const q = errands().find((e) => e.id === 'S-4')
    return q && this.open(q) ? this.goal(q) : undefined
  }
  private open(q: Errand) {
    return this.kept.on[q.id] !== undefined
  }
  isDone(id: string) {
    return this.kept.done.includes(id)
  }
  /** The second answer was given: kept beside the finished ones as `id:b` */
  private other(q: Errand) {
    return this.kept.done.includes(q.id + ':b')
  }
  private offered(q: Errand) {
    return !this.open(q) && !this.isDone(q.id) && (!q.needs || this.isDone(q.needs))
  }
  private at(q: Errand) {
    return Math.min(this.kept.on[q.id], q.steps.length - 1)
  }
  private run(q: Errand): Run {
    const n = this.at(q)
    let r = this.runs.get(q.id)
    if (!r || r.n !== n) this.runs.set(q.id, (r = { n, hit: new Set(), group: 0, won: false, walk: null, wait: 0 }))
    return r
  }

  accept(q: Errand) {
    if (!this.offered(q)) return
    const e = this.save
    e.on[q.id] = 0
    e.track = (e.track ?? []).filter((id) => id in e.on)
    if (e.track.length < TRACKED) e.track.push(q.id)
    const job = q.steps[0].job
    if (job) this.sim.water.readBoard(q.site, (v) => v.id === job) // that job counts from now, no other
    this.clock = 0
    sound.play('bell')
    this.sim.brief(`${q.name} · ${q.steps[0].label}`)
    this.sim.persist()
  }
  /** The journal's switch. A fourth takes the place of the oldest */
  track(id: string) {
    const e = this.save, on = (e.track ?? []).filter((k) => k in e.on)
    e.track = on.includes(id) ? on.filter((k) => k !== id) : [...on, id].slice(-TRACKED)
    this.sim.persist()
  }
  private advance(q: Errand, n: number, answer?: string) {
    const e = this.save, s = this.sim
    if (e.on[q.id] === undefined || this.at(q) !== n) return
    this.clock = 0
    if (answer === 'b' && !this.other(q)) e.done.push(q.id + ':b')
    const r = this.runs.get(q.id)
    if (r?.walk) this.stay.push({ ...r.walk, speed: 0, use: undefined })
    this.runs.delete(q.id)
    if (n + 1 < q.steps.length) {
      e.on[q.id] = n + 1
      sound.play('bell')
      s.brief(`${q.name} · ${q.steps[n + 1].label}`)
      return s.persist()
    }
    // Off the list before a coin falls, so nothing can pay twice
    delete e.on[q.id]
    e.track = (e.track ?? []).filter((id) => id !== q.id)
    e.done.push(q.id)
    const { j } = s, al = s.life.al(j), much = q.end || q.unique ? 2 : 1, sea = q.steps[0].kind === 'sea' // its job has paid the guanín and the craft
    if (q.stones) j.stones = Math.min(999, j.stones + q.stones)
    if (q.pearl) s.deep.greatPearl(q.pearl)
    s.life.herald(q.name, 'Side quest finished', 'contract', 4)
    s.pulse('storm', 5, j, 0xffcf62)
    sound.play('clear')
    s.life.spill(j, {
      al, rolls: ['elite'], rarity: q.unique ? 'unique' : q.end ? 'legendary' : 'rare', gold: sea ? 0 : (60 + 12 * al) * much,
      xp: sea ? q.xp : Math.max(q.xp ?? 0, killXp(al, 'boss') * 1.5 * much), give: { [CHARM_IDS[hash(q.id) % CHARM_IDS.length]]: 2 * much },
    })
  }
  /** What is said when a step is over, then the next one */
  private close(q: Errand, n: number) {
    const st = q.steps[n], lines = (this.other(q) && st.b) || st.lines
    if (lines?.length) this.sim.talk(lines, (a) => this.advance(q, n, a), st.pick && [...st.pick, 'a', 'b'], q.name)
    else this.advance(q, n)
  }

  update(dt: number) {
    const s = this.sim, { j } = s
    // The packs forget their called groups here too: a fight that vanished is not won, it is called again
    if (!s.living) {
      this.people = []
      this.marks = []
      this.stay.length = 0
      for (const r of this.runs.values()) r.group = 0
      return
    }
    if (s.dying > 0) return
    for (const q of errands()) if (this.open(q) && this.near(q)) {
      this.play(q, dt)
      if (s.paused) return
    }
    if ((this.clock -= dt) > 0) return
    this.clock = 0.25
    for (let k = this.stay.length; k--; ) if (dist(this.stay[k], j) > 60) this.stay.splice(k, 1)
    this.stand()
  }
  private near(q: Errand, r = 120) {
    const a = islands[q.site]
    return Math.abs(this.sim.j.x - a.x) < a.rx * 1.31 + r && Math.abs(this.sim.j.z - a.z) < a.rz * 1.31 + r
  }
  private place(q: Errand, n: number) {
    return deepSites(q.site).find((d) => dist(d, spotsOf(q).steps[n][0]) < 1)
  }

  // One step of an accepted quest. Whatever needs a hand on it is a prompt (stand); the rest finishes by itself here
  private play(q: Errand, dt: number) {
    const s = this.sim, { j } = s, r = this.run(q), n = r.n, st = q.steps[n], pts = spotsOf(q).steps[n], p = pts[Math.min(r.hit.size, pts.length - 1)], d = dist(j, p)
    switch (st.kind) {
      case 'go':
        if (d > 9 || s.inBattle) return
        r.hit.add(r.hit.size)
        s.pulse('wave', 3, p)
        if (r.hit.size >= pts.length) this.close(q, n)
        return
      case 'dive':
        if (d < 9 && s.diving && s.y < -1.2 && !s.inBattle) this.close(q, n)
        return
      case 'sea':
        // -1: the job is paid, perhaps before anyone asked
        if (s.water.save.jobs?.[st.job!] === -1 && !s.inBattle) this.close(q, n)
        return
      case 'night':
        if (s.night) this.close(q, n)
        return
      case 'tooth':
        // or the court's own chest, had the shark failed to load
        if ((j.deep?.found.includes('oldtooth') || j.deep?.open['4:ruin:0/3'] !== undefined) && !s.inBattle) this.close(q, n)
        return
      case 'clear': {
        const bed = this.place(q, n)
        if (bed && !bed.squad) s.deep.haunt(bed.id, 'watch')
        if (!bed || (!s.deep.guarded(bed) && d < 60 && !s.inBattle)) this.close(q, n)
        return
      }
      case 'fight':
        if (this.beaten(r, st, p, dt)) this.close(q, n)
        return
      case 'escort':
        return this.walk(q, r, st, dt)
    }
  }
  private beaten(r: Run, st: Step, p: Point, dt: number) {
    const s = this.sim, d = dist(s.j, p)
    if (r.group) {
      if (d > FAR) {
        s.packs.dismiss(r.group)
        r.group = 0
      } else if (!s.packs.alive(r.group)) r.won = true
    } else if (!r.won && d < CALL && (r.wait -= dt) <= 0 && !s.sailing) {
      r.wait = 2
      r.group = s.packs.summon(p, st.foes!, { rank: st.title ? 'champion' : undefined, title: st.title, goal: p, r: 20 })
    }
    return r.won && !s.inBattle
  }
  private walk(q: Errand, r: Run, st: Step, dt: number) {
    const s = this.sim, { j } = s, from = spotsOf(q).steps[r.n][0], to = spotsOf(q).ends[r.n]!
    const w = (r.walk ??= { ...this.person(st.who!, from), on: false }), d = dist(w, j)
    w.speed = 0
    if (!w.on) {
      if (d > 5 || s.sailing || s.inBattle) return
      w.on = true
      s.brief(`${w.name} walks with you`)
    } else if (d > 100) {
      r.walk = null
      return s.brief(`${st.who} went back to wait for you`)
    }
    if (st.foes && !r.won) {
      // halfway, someone minds; a hamlet is safe ground, so there they wait 30 m short of it
      const door = /^h.$/.test(st.to!)
      if (r.group || dist(w, to) < (door ? 45 : dist(from, to) * 0.55)) this.beaten(r, st, r.group ? w : door ? step(to, angle(to, w), 30) : step(w, angle(w, to), 22), dt)
    }
    if (d > 3 && !s.inBattle) {
      w.speed = Math.min(8.5, 2.2 + (d - 3) * 1.4)
      const next = step(w, angle(w, j), Math.min(d - 2.6, w.speed * dt))
      if (ground(next) > 0.05) Object.assign(w, next)
      else w.speed = 0
    }
    w.yaw = angle(w, j)
    if (dist(w, to) < 8 && dist(j, to) < 12 && !s.inBattle && (!st.foes || r.won)) this.close(q, r.n)
  }

  private person(name: string, p: Point): Person {
    return { x: p.x, z: p.z, name, yaw: angle(p, this.sim.j), speed: 0, small: SMALL.includes(name), index: hash(name) % 97, sign: '' }
  }
  // Who and what is out, four times a second. One body a name: whoever has something to say now stands in front
  private stand() {
    const s = this.sim, { j } = s, folk = new Map<string, Person>(), marks: Mark[] = []
    const add = (name: string, p: Point, sign: Person['sign'], lines?: string[], use?: () => void) => {
      const old = folk.get(name)
      if (dist(p, j) > SEEN || (old && (old.sign || !(sign || lines)))) return
      folk.set(name, { ...this.person(name, p), sign, use: use ?? (lines && (() => s.talk(lines))) })
    }
    for (const q of errands()) {
      if (!this.near(q, 0)) continue
      const home = spotsOf(q).home
      if (this.offered(q)) {
        add(q.giver, home, 'offer', undefined, () => s.talk(q.ask, (a) => { if (a === 'a') this.accept(q) }, ['I’ll do it', 'Not now', 'a', 'b'], q.name))
        continue
      }
      if (this.isDone(q.id)) {
        // the giver has moved on to another island, with the next part of the story
        if (errands().some((o) => o.needs && o.giver === q.giver && o.site !== q.site && (this.offered(o) || this.open(o) || this.isDone(o.id)))) continue
        add(q.giver, home, '', [(this.other(q) && q.afterB) || q.after])
        if (!q.leaves) continue
        const beside = step(home, hash(q.id) % 6, 1.7)
        if (/^[a-z]/.test(q.leaves)) marks.push({ ...beside, id: q.id + ':left', prop: q.leaves as ErrandProp, label: '', live: false })
        else add(q.leaves, beside, '')
        continue
      }
      if (!this.open(q)) continue
      const r = this.run(q), n = r.n, st = q.steps[n], pts = spotsOf(q).steps[n]
      if (st.kind === 'talk') add(st.who ?? q.giver, st.at === 'home' ? home : pts[0], 'turn', undefined, () => this.close(q, n))
      else if (st.kind === 'see') marks.push({ ...pts[0], id: `${q.id}:${n}`, prop: 'glow', label: st.label, live: true, use: () => this.close(q, n) })
      else if (st.kind === 'gather' || st.kind === 'touch')
        pts.forEach((p, k) => {
          if (!r.hit.has(k)) marks.push({ x: p.x, z: p.z, id: `${q.id}:${n}:${k}`, prop: st.prop!, label: st.label, live: true, use: () => this.take(q, r, st, k) })
        })
      add(q.giver, home, '', [q.ask.filter((l) => !l.startsWith('Amana|')).at(-1)!])
    }
    for (const p of this.stay) if (!folk.get(p.name)?.sign) folk.set(p.name, { ...p, use: folk.get(p.name)?.use })
    for (const { walk } of this.runs.values()) if (walk) folk.set(walk.name, walk)
    this.people = [...folk.values()]
    this.marks = marks.filter((m) => dist(m, j) < SEEN)
  }
  private take(q: Errand, r: Run, st: Step, k: number) {
    const s = this.sim, p = spotsOf(q).steps[r.n][k]
    if (this.runs.get(q.id) !== r || r.hit.has(k)) return
    r.hit.add(k)
    this.clock = 0
    this.marks = this.marks.filter((m) => m.id !== `${q.id}:${r.n}:${k}`)
    s.pulse('spark', 1.4, p, 0xffcf62)
    sound.play('bell')
    if (r.hit.size >= spotsOf(q).steps[r.n].length) this.close(q, r.n)
    else s.brief(`${st.label} · ${r.hit.size}/${spotsOf(q).steps[r.n].length}`, 1.6)
  }

  /** The nearest thing of a side quest within reach. The story asks first (Simulation.seek) */
  prompt(): (Pick<Prompt, 'label' | 'use'> & { d: number }) | null {
    const s = this.sim, { j } = s
    let best: { label: string; use: () => void; d: number } | null = null, first = Infinity
    if (!s.living) return null
    // small talk waits for whatever a quest needs here
    const offer = (label: string, use: (() => void) | undefined, d: number, reach: number, idle = 0) => {
      if (use && d < reach && d + idle < first) (best = { label, use, d }), (first = d + idle)
    }
    if (!s.swimming) for (const p of this.people) offer('Speak with ' + p.name, p.use, dist(p, j), REACH, p.sign ? 0 : REACH)
    for (const m of this.marks) {
      const bed = s.floor(m)
      if (bed > -1.2 ? !s.diving : s.diving && s.y - bed < 3.2) offer(m.label, m.use, dist(m, j), HAND)
    }
    return best
  }

  // ---- For the HUD, the maps and the journal ----
  /** Where an open quest wants you now */
  goal(q: Errand): Point {
    const r = this.run(q), st = q.steps[r.n], s = spotsOf(q), pts = s.steps[r.n]
    if (st.kind === 'escort') return r.walk?.on ? s.ends[r.n]! : (r.walk ?? pts[0])
    if (st.kind === 'fight' && r.group) return this.sim.packs.whereabouts(r.group) ?? pts[0]
    if (st.kind === 'go') return pts[Math.min(r.hit.size, pts.length - 1)]
    const left = pts.filter((_, k) => !r.hit.has(k)), { j } = this.sim
    return left.sort((a, b) => dist(a, j) - dist(b, j))[0] ?? pts[0]
  }
  private row(q: Errand) {
    const r = this.run(q), st = q.steps[r.n], at = this.goal(q)
    // a sea step counts what its job counts
    const job = st.job ? jobsOf(q.site).find((v) => v.id === st.job) : undefined, had = job ? (this.sim.water.save.jobs?.[job.id] ?? 0) : 0
    return { id: q.id, name: q.name, job: job?.id, step: st.label, site: q.site, n: job ? (had < 0 ? job.goal : had) : r.hit.size, of: job?.goal ?? spotsOf(q).steps[r.n].length, d: Math.round(dist(this.sim.j, at)), at, tracked: this.kept.track?.includes(q.id) ?? false }
  }
  /** The tracked ones, three at most */
  get view() {
    const { track } = this.kept
    return track?.length ? errands().filter((q) => track.includes(q.id) && this.open(q)).map((q) => this.row(q)) : []
  }
  /** The journal's lists */
  get log() {
    return {
      open: errands().filter((q) => this.open(q)).map((q) => this.row(q)),
      done: errands().filter((q) => this.isDone(q.id)).map((q) => ({ id: q.id, name: q.name, site: q.site, after: ((this.other(q) && q.afterB) || q.after) })),
    }
  }
  pins(r = 120, site?: number): Pin[] {
    const out: Pin[] = [], { j } = this.sim
    const pin = (q: Errand, p: Point, label: string, state: Pin['state']) => {
      if (site === undefined ? dist(p, j) < r : q.site === site) out.push({ x: p.x, z: p.z, id: 'quest:' + q.id, kind: 'quest', label, state, site: q.site })
    }
    for (const q of errands()) {
      if (site === undefined ? !this.near(q, r) : q.site !== site) continue
      if (this.offered(q)) pin(q, spotsOf(q).home, `${q.giver} · ${q.name}`, 'ready')
      else if (this.open(q)) pin(q, this.goal(q), `${q.name} · ${q.steps[this.at(q)].label}`, 'live')
    }
    return out
  }
}

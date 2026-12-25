import { clamp, dist, rand, type Point } from '../world'
import type { Plan, Room } from '../dungeon-plan'
import type { Shape } from './hazards'
import { part, type Part } from '../solids'
import type { RiteKind, RitePart, RiteView } from './view'

// The eight temple rites. Each is a few parts inside its room, deterministic from the seed and always solvable.
// A mistake costs a foe, a storm or a reset, never the rite itself. The Director carries out the events.

export type RiteEvent = 'solved' | 'fail' | 'tick' | { spawn: string; n: number } | { hurt: Shape } | { brief: string }

const TEXT: Record<RiteKind, [prompt: string, hint: string]> = {
  mirrors: ['Turn the mirrors until the light reaches the sun disc.', 'Each floor notch shows which way its mirror should face.'],
  sluice: ['Turn all three wheels before the water takes the room.', 'Stay at a wheel until it stops, and each one you finish slows the flood.'],
  loom: ['Raise every thread of the loom.', 'A lever moves its neighbours too, so pull each knotted lever once.'],
  echo: ['Answer the stones in the order they sing.', 'Watch which stone glows with each note, then touch them in that order.'],
  stars: ['Walk the seven stars in the order of their marks.', 'Each star is studded from one to seven, and the floor forgives nothing after the first.'],
  arcs: ['Hold each star circle in turn until it burns.', 'A circle will not fill while something else stands in it.'],
  hearths: ['Light both hearths of a pair before the first one dies.', 'Matching marks are mother and daughter, and lit pairs do not burn forever.'],
  link: ['Break the four chain anchors with powder.', 'Only a keg that bursts right beside an anchor will crack it.'],
}
const WHEEL = 2.5 // seconds of turning
const PLATE = 0.8
const CIRCLE = 2.2
const HOLD = 6
export const ANCHOR_REACH = 2.6 // how near a keg must burst
const Q = Math.PI / 2
const mirrorYaw = (k: number) => Math.PI / 4 + k * Q
const NORMALS = [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const // by quarter turn, matching mirrorYaw
const storm = (p: Point): RiteEvent => ({ hurt: { kind: 'circle', x: p.x, z: p.z, r: 2.6, arm: 0.7, share: 0.12 } })

/** What of a rite stands on the floor (depths/fx-rites.ts draws it); plates, circles and the sun seal are walked over */
function bodies(p: RitePart, centre: Point, into: Part[]) {
  const home = Math.atan2(centre.x - p.x, centre.z - p.z), face = Math.PI - p.yaw // the drawing's turn
  const box = (x: number, z: number, w: number, d: number, round: number, turn: number, h: number) => into.push(part(x, z, w, d, round, turn, p.y - 1, p.y + h))
  if (p.kind === 'source') box(p.x, p.z, 0, 0, 0.4, 0, 1.5)
  else if (p.kind === 'mirror') box(p.x, p.z, 0, 0, 0.55, 0, 1.7)
  else if (p.kind === 'brazier') box(p.x, p.z, 0, 0, 0.55, 0, 1)
  else if (p.kind === 'stone') box(p.x, p.z, 0.35, 0.09, 0.1, home, 2)
  else if (p.kind === 'anchor') box(p.x, p.z, 0.31, 0.31, 0.1, home, 1.5)
  else if (p.kind === 'wheel') box(p.x - Math.sin(face) * 0.18, p.z - Math.cos(face) * 0.18, 0.65, 0.35, 0.05, face, 1.9)
  else if (p.kind === 'lever') {
    box(p.x, p.z, 0.13, 0.29, 0.2, 0, 1.1)
    box(p.x, p.z - 0.75, 0.5, 0.12, 0.05, 0, 2.9) // its thread on the loom behind
  }
}

export class Rite implements RiteView {
  readonly room: number
  parts: RitePart[] = []
  solved = false
  progress = 0
  goal = 1
  prompt: string
  hint: string
  beam: Point[] = []
  water = 0
  /** link: where the Director keeps a keg, reseated after each burst */
  kegSpots: Point[] = []

  private rng: () => number
  private hero: Point = { x: 0, z: 0 }
  private centre: Point
  private size: number
  private n = 0 // mirrors: turns; loom: pulls; echo: notes answered
  private clock = 0 // echo: song time; sluice, arcs: until the next wave
  private on = false // sluice: water rising; arcs: fight started
  private turning = -1 // sluice wheel being turned; stars: plate under foot
  private hold = 0 // sluice: seconds on the wheel; arcs: seconds in the circle
  private peak = 0
  private song: number[] = []
  private len = 3
  private voice: 'quiet' | 'singing' | 'listening' = 'quiet'
  private note = -1
  private timers: number[] = [] // hearths: seconds each lit brazier has left
  private knots = 0 // loom: levers still to pull, one bit each
  private start: [state: number, knots: number] = [0, 0]

  constructor(
    readonly kind: RiteKind,
    room: Room,
    private plan: Plan,
    seed: number,
  ) {
    this.room = room.id
    plan.fix?.([]) // the last rite's fixtures must not move where this one's parts land (rites-check's bare room has none)
    this.rng = rand((seed * 9973 + room.id * 131 + 7) >>> 0)
    for (let i = 0; i < 4; i++) this.rng()
    this.centre = { x: room.x, z: room.z }
    this.size = Math.min(room.w, room.d)
    ;[this.prompt, this.hint] = TEXT[kind]
    const put = (kind: RitePart['kind'], u: number, v: number, extra: Partial<RitePart> = {}) => {
      const p = plan.nearest({ x: room.x + u, z: room.z + v })
      const part: RitePart = { id: this.parts.length, kind, x: p.x, z: p.z, y: plan.floor(p), yaw: 0, on: false, glow: 0, ...extra }
      this.parts.push(part)
      return part
    }
    // the rooms keep their statues and braziers on the diagonals, further out than this
    const hx = room.w * 0.24,
      hz = room.d * 0.24,
      radius = clamp(this.size * 0.3, 2.7, 6)
    const ring = (kind: RitePart['kind'], count: number, marks: number[]) => {
      const off = this.rng() * Math.PI * 2
      for (let i = 0; i < count; i++) {
        const a = off + (i / count) * Math.PI * 2
        put(kind, Math.sin(a) * radius, Math.cos(a) * radius, { mark: marks[i] })
      }
    }
    const shuffle = (list: number[]) => {
      for (let i = list.length - 1; i > 0; i--) {
        const k = Math.floor(this.rng() * (i + 1))
        ;[list[i], list[k]] = [list[k], list[i]]
      }
      return list
    }
    if (kind === 'mirrors') {
      // source on the east wall, three turns, the disc in the middle
      const s = this.rng() < 0.5 ? 1 : -1
      put('source', hx, s * hz, { yaw: -Q, on: true })
      const path: [number, number, number][] = [
        [-hx, s * hz, s > 0 ? 0 : 1], // west-going light leaves toward -s
        [-hx, -s * hz, s > 0 ? 1 : 0], // then east
        [0, -s * hz, s > 0 ? 2 : 3], // then back toward the middle
      ]
      for (const [u, v, sol] of path) {
        const k = (sol + 1 + Math.floor(this.rng() * 3)) % 4
        put('mirror', u, v, { yaw: mirrorYaw(k), mark: sol })
      }
      put('target', 0, 0)
      this.goal = 3
      this.trace()
    } else if (kind === 'sluice') {
      put('wheel', -hx, 0, { yaw: Q })
      put('wheel', hx, 0, { yaw: -Q })
      put('wheel', 0, -hz)
      this.goal = 3
    } else if (kind === 'loom') {
      const gap = clamp(room.w * 0.16, 1.6, 2.4)
      for (let i = 0; i < 5; i++) put('lever', (i - 2) * gap, -room.d * 0.25)
      let state = 31
      while (state === 31) {
        this.knots = 1 + Math.floor(this.rng() * 31)
        state = 31
        for (let i = 0; i < 5; i++) if (this.knots & (1 << i)) state ^= this.flips(i)
      }
      this.start = [state, this.knots]
      this.weave(state)
      this.goal = 5
    } else if (kind === 'echo') {
      const marks = shuffle([0, 1, 2, 3])
      // an arc beyond the middle, seen from the way in: all four fit on screen for whoever listens there
      const [fx, fz] = [[0, -1], [1, 0], [-1, 0]][room.dir] ?? [0, -1],
        far = clamp(this.size * 0.27, 3.6, 4.8)
      ;[-66, -22, 22, 66].forEach((deg, i) => {
        const a = (deg * Math.PI) / 180,
          ahead = Math.cos(a) * far,
          side = Math.sin(a) * far
        put('stone', fx * ahead - fz * side, fz * ahead + fx * side, { mark: marks[i] })
      })
      // never the same stone twice running, so every note reads as its own flash
      for (let i = 0; i < 4; i++) this.song.push(i ? (this.song[i - 1] + 1 + Math.floor(this.rng() * 3)) % 4 : Math.floor(this.rng() * 4))
      this.goal = 7
    } else if (kind === 'stars') {
      ring('plate', 7, shuffle([0, 1, 2, 3, 4, 5, 6]))
      this.goal = 7
    } else if (kind === 'arcs') {
      ring('circle', 3, shuffle([0, 1, 2]))
      this.goal = 3
    } else if (kind === 'hearths') {
      ring('brazier', 6, shuffle([0, 0, 1, 1, 2, 2]))
      this.timers = [0, 0, 0, 0, 0, 0]
      this.goal = 3
    } else {
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) put('anchor', u * room.w * 0.3, v * room.d * 0.3)
      this.kegSpots = [[-1.2, 0], [1.2, 0], [0, -1.2], [0, 1.2]].map(([u, v]) => plan.nearest({ x: room.x + u, z: room.z + v }))
      this.goal = 4
    }
    const stand: Part[] = []
    for (const p of this.parts) bodies(p, this.centre, stand)
    plan.fix?.(stand)
    this.glow()
  }

  /** echo: what the stones ask of the player now; '' when nothing */
  get cue() {
    if (this.kind !== 'echo' || this.solved || this.voice === 'quiet') return ''
    return this.voice === 'singing' ? 'Listen to the stones' : `Your turn · note ${this.n + 1} of ${this.len}`
  }

  canReplay(hero: Point) {
    // offered after a few seconds, clear of the 'Your turn' line
    return !this.solved && this.voice === 'listening' && this.clock > 3 && dist(hero, this.centre) < 3.5
  }

  /** echo: the song again for whoever waits at the middle; no penalty, the answer starts over */
  replay(): RiteEvent[] {
    if (this.solved || this.voice !== 'listening') return []
    this.sing(-0.4)
    return [{ brief: 'Listen.' }]
  }

  /** A save that already solved it */
  solve() {
    this.solved = true
    this.progress = this.goal
    for (const p of this.parts) {
      p.on = true
      p.glow = 0
      if (p.kind === 'mirror') p.yaw = mirrorYaw(p.mark!)
      if (p.kind === 'lever') p.mark = 0
    }
    if (this.kind === 'mirrors') this.trace()
  }

  act(part: number | RitePart): RiteEvent[] {
    const p = this.parts[typeof part === 'number' ? part : part.id]
    if (this.solved || !p) return []
    switch (p.kind) {
      case 'mirror': {
        p.yaw = mirrorYaw((this.quarter(p) + 1) % 4)
        this.trace()
        if (this.progress === this.goal) return this.win()
        if (++this.n <= 12) return ['tick']
        this.n = 0
        return ['fail', { spawn: 'Raider', n: 1 }, { brief: 'The sun lens flares, and something answers.' }]
      }
      case 'wheel':
        if (p.on) return [{ brief: 'That wheel is already open.' }]
        if (this.turning === p.id) return [{ brief: 'The wheel is still turning, so stay close.' }]
        for (const o of this.parts) o.glow = 0
        this.turning = p.id
        this.hold = 0
        if (!this.on) this.clock = 6
        this.on = true
        return ['tick']
      case 'lever': {
        this.knots ^= 1 << p.id
        this.weave(this.threads() ^ this.flips(p.id))
        if (this.progress === 5) return this.win()
        if (++this.n < 10) return ['tick']
        this.n = 0
        this.knots = this.start[1]
        this.weave(this.start[0])
        return ['fail', { spawn: 'Boa', n: 1 }, { brief: 'The loom snaps back to how you found it.' }]
      }
      case 'stone': {
        if (this.voice === 'singing') return [{ brief: 'Let the stones finish.' }]
        if (this.voice === 'quiet') {
          this.sing(0)
          return []
        }
        p.glow = 1
        if (p.mark !== this.song[this.n]) {
          this.sing(-1.2)
          return ['fail', storm(this.hero), { spawn: 'Cave bat', n: 1 }, { brief: 'A false note.' }]
        }
        this.progress = (this.len === 4 ? 3 : 0) + ++this.n
        if (this.n < this.len) return ['tick']
        if (this.len === 4) return this.win()
        this.len = 4
        this.sing(-1)
        return ['tick', { brief: 'The stones add a note.' }]
      }
      case 'brazier': {
        if (p.on) return [{ brief: 'This hearth already burns.' }]
        p.on = true
        this.timers[p.id] = 6
        const twin = this.parts.find((o) => o !== p && o.mark === p.mark)!
        if (twin.on) {
          this.timers[p.id] = this.timers[twin.id] = 24
          this.progress++
          if (this.progress === this.goal) return this.win()
        }
        this.glow()
        return ['tick']
      }
      case 'anchor':
        return [{ brief: 'Only powder will break this chain.' }]
      default:
        return []
    }
  }

  /** link: a keg burst at `p` */
  blast(p: Point): RiteEvent[] {
    if (this.solved || this.kind !== 'link') return []
    const hit = this.parts.filter((a) => !a.on && dist(a, p) <= ANCHOR_REACH)
    if (!hit.length) return ['fail', { spawn: 'Alano', n: 1 }, { brief: 'The blast finds no chain, only ears.' }]
    for (const a of hit) a.on = true
    this.progress += hit.length
    return this.progress >= this.goal ? this.win() : ['tick']
  }

  step(dt: number, hero: Point, foes: Point[]): RiteEvent[] {
    this.hero = { x: hero.x, z: hero.z }
    if (this.solved) {
      this.water = Math.max(0, this.water - dt / 3)
      return []
    }
    const out: RiteEvent[] = []
    switch (this.kind) {
      case 'sluice': {
        if (!this.on) break
        const wheel = this.parts[this.turning]
        if (wheel) {
          this.hold += dist(hero, wheel) <= 2.4 ? dt : -dt
          wheel.glow = clamp(this.hold / WHEEL)
          if (this.hold >= WHEEL) {
            wheel.on = true
            wheel.glow = 0
            this.turning = -1
            out.push('tick')
            if (++this.progress === this.goal) return [...out, ...this.win()]
          } else if (this.hold < 0) this.turning = -1
        }
        const was = this.water
        this.water = Math.min(1, this.water + (dt / 42) * (1 - 0.16 * this.progress))
        if ((this.clock -= dt) <= 0) {
          this.clock = 11
          out.push({ spawn: 'Sailor', n: 2 })
        }
        if (this.water > 0.62 && Math.floor(this.water * 30) > Math.floor(was * 30))
          out.push({ hurt: { kind: 'circle', ...this.hero, r: 0.8, arm: 0, share: 0.04 } })
        if (this.water >= 1) {
          this.on = false
          this.turning = -1
          this.water = this.progress = 0
          for (const p of this.parts) {
            p.on = false
            p.glow = 0
          }
          out.push('fail', { brief: 'The flood throws the wheels back, then drains away.' })
        }
        break
      }
      case 'echo': {
        for (const p of this.parts) p.glow = Math.max(0, p.glow - dt * 2.5)
        // sung to whoever reaches the middle, after a breath so the first note is not missed
        if (this.voice === 'quiet' && dist(hero, this.centre) < 3.5) {
          this.sing(-0.8)
          out.push({ brief: 'Listen.' })
        }
        if (this.voice === 'listening') this.clock += dt
        if (this.voice !== 'singing') break
        this.clock += dt
        if (this.clock < 0) break
        const i = Math.floor(this.clock / 0.62)
        if (i >= this.len) {
          this.voice = 'listening'
          this.clock = 0
          out.push({ brief: `Your turn · ${this.len} notes` })
          break
        }
        const stone = this.parts.find((p) => p.mark === this.song[i])!
        if (this.clock - i * 0.62 < 0.45) stone.glow = 1
        if (i !== this.note) {
          this.note = i
          out.push('tick')
        }
        break
      }
      case 'stars': {
        const under = this.parts.find((p) => dist(p, hero) < PLATE)
        const fresh = under && under.id !== this.turning
        this.turning = under?.id ?? -1
        for (const p of this.parts) p.glow = p === under ? 1 : 0
        if (!fresh || under.on) break
        if (under.mark === this.progress) {
          under.on = true
          if (++this.progress === this.goal) return this.win()
          out.push('tick')
        } else if (this.progress) {
          // the first star costs nothing to look for
          this.progress = 0
          for (const p of this.parts) p.on = false
          out.push('fail', storm(this.hero), { spawn: 'Cage Shade', n: 1 }, { brief: 'The wrong star, and the salt storm wakes.' })
        }
        break
      }
      case 'arcs': {
        const c = this.parts.find((p) => p.mark === this.progress)!
        const inside = dist(c, hero) < CIRCLE
        if (inside && !this.on) {
          this.on = true
          this.clock = 1.5
        }
        if (!inside) this.hold = Math.max(0, this.hold - dt / 2)
        else if (!foes.some((f) => dist(c, f) < CIRCLE)) this.hold += dt
        this.peak = Math.max(this.peak, this.hold)
        if (this.on && (this.clock -= dt) <= 0) {
          this.clock = 8
          out.push({ spawn: this.progress % 2 ? 'Cave bat' : 'Cage Shade', n: 2 })
        }
        if (this.hold >= HOLD) {
          c.on = true
          this.hold = this.peak = 0
          if (++this.progress === this.goal) {
            this.glow()
            return [...out, ...this.win()]
          }
          out.push('tick')
        } else if (this.on && !inside && this.hold === 0) {
          // walked away: no more waves until someone stands in the circle again
          this.on = false
          if (this.peak > 1.5) out.push('fail', { spawn: 'Cave bat', n: 1 }, { brief: 'The circle goes dark.' })
          this.peak = 0
        }
        this.glow()
        break
      }
      case 'hearths': {
        for (const p of this.parts) {
          if (!p.on || (this.timers[p.id] -= dt) > 0) continue
          const twin = this.parts.find((o) => o !== p && o.mark === p.mark)!
          p.on = false
          if (twin.on) {
            twin.on = false
            this.progress--
            out.push('fail', { brief: 'A lit pair gutters out.' })
          } else out.push('fail', { spawn: 'Raider', n: 1 }, { brief: 'The lone hearth dies, and the smoke takes a shape.' })
        }
        this.glow()
        break
      }
    }
    return out
  }

  private win(): RiteEvent[] {
    this.solved = true
    this.progress = this.goal
    return ['solved']
  }
  private quarter(p: RitePart) {
    return ((Math.round((p.yaw - Math.PI / 4) / Q) % 4) + 4) % 4
  }
  // mirrors: walk the light from the source, off each mirror it meets, to the disc or the wall
  private trace() {
    const src = this.parts[0],
      stops = this.parts.filter((p) => p.kind === 'mirror' || p.kind === 'target')
    let at: Point = src,
      dx = -1,
      dz = 0,
      last: RitePart | undefined
    this.beam = [{ x: src.x, z: src.z }]
    this.progress = 0
    for (const p of stops) p.on = false
    for (let k = 0; k < 8; k++) {
      let hit: RitePart | undefined,
        best = 1e9
      for (const p of stops) {
        const along = (p.x - at.x) * dx + (p.z - at.z) * dz
        if (p !== last && along > 0.5 && along < best && Math.abs((p.x - at.x) * dz - (p.z - at.z) * dx) < 0.6) {
          hit = p
          best = along
        }
      }
      if (!hit) {
        let q = { x: at.x, z: at.z }
        for (let n = 0; n < 80 && this.plan.open(q.x + dx * 0.5, q.z + dz * 0.5); n++) q = { x: q.x + dx * 0.5, z: q.z + dz * 0.5 }
        this.beam.push(q)
        return
      }
      this.beam.push({ x: hit.x, z: hit.z })
      if (hit.kind === 'target') {
        hit.on = true
        return
      }
      const [nx, nz] = NORMALS[this.quarter(hit)],
        dot = dx * nx + dz * nz
      if (dot >= 0) return // the back of the bronze
      dx -= dot * nx
      dz -= dot * nz
      if (this.quarter(hit) === hit.mark) {
        hit.on = true
        this.progress++
      }
      at = last = hit
    }
  }
  private flips(i: number) {
    return (0b111 << i >> 1) & 31
  }
  private threads() {
    return this.parts.reduce((s, p) => s | (p.on ? 1 << p.id : 0), 0)
  }
  private weave(state: number) {
    for (const p of this.parts) {
      p.on = !!(state & (1 << p.id))
      p.mark = (this.knots >> p.id) & 1
    }
    this.progress = this.parts.filter((p) => p.on).length
  }
  private sing(delay: number) {
    this.voice = 'singing'
    this.clock = delay
    this.note = -1
    this.n = 0
    this.progress = this.len === 4 ? 3 : 0
  }
  private glow() {
    if (this.kind === 'arcs') for (const p of this.parts) p.glow = p.mark === this.progress && !p.on ? 0.2 + (0.8 * this.hold) / HOLD : 0
    if (this.kind === 'hearths') for (const p of this.parts) p.glow = p.on ? clamp(this.timers[p.id] / 6) : 0
  }
}

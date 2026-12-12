import * as T from 'three'
import { type Assets } from './assets'
import { Figure } from './figures'
import { Effects, tideColor, fireColor } from './effects'
import { Input } from './input'
import { sound } from './sound'
import { Vista } from './vista'
import {
  type Point,
  type Heading,
  type Vessel,
  angle,
  angleLerp,
  clamp,
  delta,
  dist,
  earth,
  elder,
  altar,
  ground,
  lerp,
  local,
  nearestTown,
  pierX,
  pierZ,
  spawn,
  towns,
  world,
} from './geography'
import {
  type GameEvent,
  type Hud,
  type Marker,
  type Notice,
  type Save,
  type Settings,
  freed,
  maxLife,
  profile,
  write,
} from './state'

type Raider = Heading & {
  town: number
  index: number
  home: Point
  fig: Figure
  hp: number
  max: number
  cooldown: number
  warning: number
  stun: number
  speed: number
  engaged: boolean
  fade: number
  embarked: boolean
}
type Defender = Heading & { fig: Figure; home: Point; town: number; cooldown: number; speed: number }
type Contact = { prompt: string; use: () => void }
type Bridge = { hud: (data: Hud) => void; event: (e: GameEvent) => void }
const view = new T.Vector3(),
  direction = new T.Vector3(),
  eye = new T.Vector3()

export class Game {
  save: Save
  input: Input
  private bridge: Bridge
  private settings: Settings
  private world: Vista
  private hero: Figure
  private effects: Effects
  private enemies: Raider[] = []
  private elders: Figure[] = []
  private defenders: Defender[] = []
  private active = false
  private engaged = false
  private frame = 0
  private then = 0
  private time = 0
  private lastHud = -1
  private lastSave = 0
  private yaw = 0
  private pitch = -0.119
  private y = 0
  private vy = 0
  private facing = 0
  private jump = false
  private wet = false
  private speed = 0
  private wake = 0
  private turnTime = 0
  private step = 0
  private energy = 36
  private hit = 0
  private damageAt = -10
  private cooldown = 0
  private notice: Notice | null = null
  private noticeUntil = 0
  private enemy?: Raider
  private current = 0
  private victoryAt = 0

  constructor(canvas: HTMLCanvasElement, assets: Assets, state: Save, settings: Settings, bridge: Bridge) {
    this.bridge = bridge
    this.settings = settings
    const s = (this.save = state)
    s.landed ??= towns.map(() => true)
    if (!s.won && towns.every((_, i) => freed(s, i))) this.victoryAt = 1.45
    const v = (this.world = new Vista(canvas, assets, s.fleet, settings.quality))
    this.hero = new Figure(assets, v.scene, 'hero')
    this.effects = new Effects(v.scene, v.glow)
    this.input = new Input(canvas, this.signal)
    this.current = nearestTown(s.hero)
    this.yaw = this.facing = s.hero.yaw
    this.y = Math.max(-1.19, ground(s.hero))
    if (s.boat !== -1) {
      const b = s.fleet[s.boat]
      this.yaw = this.facing = b.yaw
      this.y = b.kind === 'galleon' ? 3.99 : -0.467
      this.pitch = b.kind === 'galleon' ? -0.349 : -0.232
    }
    towns.forEach((t, town) => {
      this.elders.push(new Figure(assets, v.scene, 'islander'))
      for (const j of [-1, 1]) {
        const home = world(t, 5.74 * j, -27.22)
        const fig = new Figure(assets, v.scene, 'islander', j)
        fig.body.scale.setScalar(j === 1 ? 1.05 : 0.942)
        this.defenders.push({ ...home, home, fig, yaw: t.yaw, town, speed: 0, cooldown: 2.12 + j * 0.55 })
      }
      t.raiders.forEach(([x, z], index) => {
        if (s.defeated[town].includes(index)) return
        const arriving = index >= t.raiders.length - (town === 0 ? 1 : 2)
        const home = arriving ? world(t, index % 2 ? -10.52 : -6.8, -45.2) : world(t, x, z)
        const hp = arriving ? 4 + town : 3 + Math.floor((town + (index % 2)) / 2)
        const fig = new Figure(assets, v.scene, 'invader', index)
        if (arriving) {
          fig.body.scale.setScalar(1.082)
          fig.mat.color.setHex(0xffc78c)
        }
        this.enemies.push({
          ...home,
          yaw: t.yaw + Math.PI,
          home,
          town,
          index,
          fig,
          hp,
          max: hp,
          cooldown: 0.78 + index * 0.135,
          warning: 0,
          stun: 0,
          speed: 0,
          engaged: false,
          fade: 0,
          embarked: arriving && !s.landed[town],
        })
      })
    })
    this.landings(0)
    if (s.elapsed < 0.1)
      this.news(
        'Aroa Beach',
        'Conquistadors have come to enslave our people. Drive them back to sea.',
        6,
        'story',
      )
    window.addEventListener('resize', this.resize)
    this.show(0)
  }

  private resize = () => {
    this.world.resize()
    if (!this.active) this.show(0)
  }
  private signal = (e: GameEvent) => {
    if (e !== 'camera') this.pause()
    this.bridge.event(e)
  }

  configure(settings: Settings) {
    const resize = settings.quality !== this.settings.quality
    this.settings = settings
    if (resize) {
      this.world.setQuality(settings.quality)
      if (!this.active) this.show(0)
    }
  }

  resume() {
    if (this.active) return
    this.active = true
    this.then = performance.now()
    this.input.toggle(true)
    this.frame = requestAnimationFrame(this.loop)
  }

  pause() {
    this.active = false
    cancelAnimationFrame(this.frame)
    this.input.toggle(false)
    sound.combat(false)
    this.persist()
  }

  dispose() {
    this.pause()
    this.input.dispose()
    window.removeEventListener('resize', this.resize)
    this.world.dispose()
  }

  private persist() {
    this.save.hero.yaw = this.yaw
    this.lastSave = this.time
    if (this.save.life > 0) write(profile, this.save)
  }

  private loop = (now: number) => {
    if (!this.active) return
    const dt = clamp((now - this.then) / 1000, 0.001, 0.265)
    this.then = now
    this.readInput(dt)
    // Small movement steps keep the player, surf and boat hulls stable on slower devices.
    const n = Math.ceil(dt / 0.038)
    for (let i = 0; i < n; i++) this.update(dt / n)
    this.show(dt)
    if (this.save.life <= 0) return this.signal('fallen')
    if (this.victoryAt > 0 && this.victoryAt <= this.time) {
      this.victoryAt = 0
      this.save.won = true
      this.signal('victory')
      return
    }
    if (this.time - this.lastSave > 6.5) this.persist()
    this.frame = requestAnimationFrame(this.loop)
  }

  private readInput(dt: number) {
    const input = this.input,
      s = this.save
    const sensitivity = 0.00131 + this.settings.sensitivity * 0.000038
    const dx = input.dx * sensitivity + dt * 1.96 * (+input.has('ArrowRight') - +input.has('ArrowLeft'))
    const dy = input.dy * sensitivity + dt * 1.29 * (+input.has('ArrowDown') - +input.has('ArrowUp'))
    this.yaw = delta(this.yaw + dx)
    this.pitch = clamp(this.pitch + (this.settings.invert ? 1 : -1) * dy, -1.16, 1.042)
    input.dx = input.dy = 0
    if (dx || dy) this.turnTime = this.time
    const actions = input.actions
    if (
      input.has('KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyF') ||
      actions.has('cast') ||
      actions.has('surge') ||
      actions.has('jump') ||
      input.stickX ||
      input.stickY
    )
      this.engaged = true
    if (actions.has('camera')) this.signal('camera')
    if (actions.has('use')) this.contact()?.use()
    if (actions.has('jump') && !this.jump && !this.wet && s.boat === -1) {
      this.jump = true
      this.vy = 6.66
      sound.play('jump')
    }
    this.chooseEnemy()
    if (actions.has('surge')) this.surge()
    else if (this.cooldown <= 0 && (actions.has('cast') || input.hold || input.has('KeyF'))) this.cast()
    actions.clear()
  }

  private news(title: string, detail?: string, duration = 3.2, type: Notice['type'] = 'news') {
    this.notice = { title, detail, type }
    this.noticeUntil = this.time + duration
  }

  track(index: number) {
    this.save.waypoint = index
    this.news(towns[index].name, 'Route marked on your compass')
    this.persist()
  }

  returnTo(i: number) {
    const s = this.save
    s.hero = { ...spawn(i), yaw: towns[i].yaw }
    s.life = maxLife(s)
    s.boat = -1
    s.waypoint = undefined
    if (!freed(s, i) || s.won) s.goal = i
    this.current = i
    this.y = ground(s.hero)
    this.yaw = this.facing = s.hero.yaw
    this.vy = this.speed = this.hit = 0
    this.wet = this.jump = this.engaged = false
    this.pitch = -0.119
    this.energy = 60
    for (const e of this.enemies) {
      Object.assign(e, e.home, { engaged: false, warning: 0, speed: 0 })
      e.yaw = towns[e.town].yaw + Math.PI
    }
    this.news(towns[i].name, freed(s, i) ? 'The village is safe.' : 'Rally the defense.')
    this.persist()
  }

  private chooseEnemy() {
    const hero = this.save.hero,
      aboard = this.save.boat >= 0
    let score = Infinity
    this.enemy = undefined
    for (const e of this.enemies) {
      const range = dist(e, hero)
      if (e.hp <= 0 || range > (aboard ? 32 : 24)) continue
      const a = Math.abs(delta(angle(hero, e) - this.yaw))
      if (a > (range < 3.15 ? Math.PI : 0.936)) continue
      const weight = a * 8 + range * 0.271
      if (weight < score) {
        this.enemy = e
        score = weight
      }
    }
  }

  private cast() {
    const p = this.save.hero
    const start = world({ ...p, yaw: this.yaw }, 0.345, -0.68)
    const y = this.y + 1.29
    const e = this.enemy,
      end = e || world({ ...p, yaw: this.yaw }, 0, -18)
    const h = e ? (e.embarked ? 0.69 : ground(e) + 1) : y + Math.tan(this.pitch) * 16
    this.effects.beam(new T.Vector3(start.x, y, start.z), new T.Vector3(end.x, h, end.z))
    this.cooldown = 0.48
    this.hero.casting = 1
    sound.play('cast')
    if (e) {
      this.facing = angle(p, e)
      this.strike(e, 1, 0.84)
      this.energy = clamp(this.energy + 9, 0, 100)
    } else if (!this.enemies.some((e) => e.hp > 0 && dist(e, p) < 25)) {
      this.effects.wave(end, Math.max(0.24, ground(end) + 0.198), 2)
    }
  }

  private surge() {
    if (this.energy < 100) {
      this.news('Gathering tide', 'Tidecall hits replenish your surge.', 2.2)
      return
    }
    const p = this.save.hero
    this.energy = 0
    this.hero.casting = 1
    const radius = 14 + this.save.restored.filter(Boolean).length * 2
    this.effects.stars(p, this.y + 1.06, tideColor, 2.6, 45)
    this.effects.wave(p, this.y + 0.46, radius)
    this.effects.wave(p, this.y + 0.98, radius * 0.79, fireColor, 0.91)
    sound.play('wave')
    for (const e of this.enemies) if (e.hp > 0 && dist(p, e) <= radius) this.strike(e, 2, 2.3)
  }

  private strike(e: Raider, power: number, push: number) {
    const s = this.save,
      i = e.town
    e.engaged = true
    e.hp -= power
    e.warning = 0
    e.stun = 0.42
    e.cooldown = 1.3
    e.fig.recoil = 1
    const a = angle(s.hero, e)
    const x = e.x + Math.sin(a) * push,
      z = e.z - Math.cos(a) * push
    if (!e.embarked && ground({ x, z }) > -0.55) {
      e.x = x
      e.z = z
    }
    if (e.hp > 0) {
      sound.play('hit')
      return
    }
    e.fade = 0.68
    const y = e.embarked ? 0 : ground(e)
    this.effects.stars(e, y + 1.19, fireColor, 1.41, 24)
    this.effects.wave(e, y + 0.29, 1.86, fireColor)
    s.defeated[i].push(e.index)
    sound.play('break')
    if (freed(s, i)) {
      s.life = maxLife(s)
      if (s.waypoint === i) s.waypoint = undefined
      sound.play('won')
      const next = towns.findIndex((_, j) => !freed(s, j))
      if (next < 0) {
        this.victoryAt = this.time + 1.46
        this.news('Araya stands free')
      } else {
        s.goal = next
        this.news(
          `${towns[i].name} is free`,
          `Take a canoe or board a galleon. ${towns[next].name} still needs you.`,
          5.2,
        )
      }
    }
    this.persist()
  }

  private board(i: number) {
    const boat = this.save.fleet[i]
    this.save.boat = i
    this.save.hero.x = boat.x
    this.save.hero.z = boat.z
    this.wet = this.jump = false
    this.speed = this.vy = 0
    this.facing = this.yaw = boat.yaw
    this.pitch = boat.kind === 'galleon' ? -0.349 : -0.232
    this.y = boat.kind === 'galleon' ? 3.99 : -0.467
    this.news(
      boat.kind === 'galleon' ? 'Galleon seized' : 'Under way',
      'Steer toward the gold compass marker.',
      3,
    )
    this.effects.wave(boat, 0.144, 3.68)
    sound.play('boat')
    this.persist()
  }

  private leave() {
    const s = this.save,
      boat = s.fleet[s.boat],
      large = boat.kind === 'galleon'
    let landing = world(boat, large ? 3.52 : 1.32, 0),
      best = -Infinity
    for (const side of [-1, 1])
      for (const direction of [0, 0.61, -0.61, 1, -1]) {
        const p = world(boat, side * (large ? 3.43 : 1.345), direction * (large ? 9.42 : 3.76))
        const clear = s.fleet.every((other) => {
          if (other === boat) return true
          const q = local(other, p),
            big = other.kind === 'galleon'
          return Math.hypot(q.x, Math.max(0, Math.abs(q.z) - (big ? 6.8 : 2.3))) > (big ? 3.34 : 1.13)
        })
        if (!clear) continue
        const score = clamp(ground(p), -1, 1.22) * 2 - 0.102 * dist(boat, p)
        if (score > best) {
          best = score
          landing = p
        }
      }
    s.boat = -1
    Object.assign(s.hero, landing)
    this.speed = 0
    this.y = Math.max(-1.196, ground(s.hero))
    this.yaw = angle(boat, landing)
    this.pitch = -0.124
    sound.play('splash')
    this.persist()
  }

  private contact(): Contact | null {
    const s = this.save,
      p = s.hero
    const ship = s.fleet.findIndex((b) => {
      if (b.kind !== 'galleon') return false
      const q = local(b, p)
      return Math.hypot(q.x, Math.max(0, Math.abs(q.z) - 7.37)) < 5.26
    })
    if (s.boat >= 0) {
      if (ship >= 0 && s.fleet[s.boat].kind === 'canoe')
        return { prompt: 'Take the helm', use: () => this.board(ship) }
      return { prompt: 'Disembark', use: () => this.leave() }
    }
    const i = this.current,
      t = towns[i]
    if (dist(p, altar(i)) < 3.36 && this.y > 6.57)
      return {
        prompt: s.restored[i] ? 'Rest at the shrine' : 'Awaken the shrine',
        use: () => {
          const fresh = !s.restored[i]
          s.restored[i] = true
          s.life = maxLife(s)
          this.energy = 100
          this.effects.stars(altar(i), 9.6, fireColor, 1.64, 49)
          this.effects.wave(altar(i), 8.37, 6.46)
          this.news(
            t.ruin,
            fresh ? 'Vitality +15. Your surge reaches farther.' : 'Vitality and surge restored.',
          )
          sound.play('heal')
          this.persist()
        },
      }
    if (dist(p, elder(i)) < 3.4)
      return {
        prompt: `Talk to ${t.elder}`,
        use: () => {
          this.news(
            t.elder,
            freed(s, i) ? `Our village is free because you stood with us. ${t.advice}` : t.advice,
            7.5,
            'dialog',
          )
          s.life = maxLife(s)
          sound.play('heal')
          this.effects.wave(p, this.y + 0.11, 1.79)
        },
      }
    if (ship >= 0) return { prompt: 'Take the helm', use: () => this.board(ship) }
    for (const [id, b] of s.fleet.entries()) {
      const rel = local(b, p)
      if (Math.hypot(rel.x, Math.max(0, Math.abs(rel.z) - 2.43)) < 3.62)
        return {
          prompt: 'Board canoe',
          use: () => this.board(id),
        }
    }
    if (this.wet && earth(p) < -1.86)
      return {
        prompt: 'Call a canoe',
        use: () => {
          const boat: Vessel = { x: p.x, z: p.z, kind: 'canoe', yaw: this.yaw }
          const id = towns.length * 3
          if (s.fleet.length <= id) {
            s.fleet.push(boat)
            this.world.addBoat(boat)
            this.board(id)
          } else {
            s.fleet[id] = boat
            this.board(id)
          }
        },
      }
    return null
  }

  private voyage(dt: number, forward: number, right: number) {
    const s = this.save,
      p = s.hero,
      b = s.fleet[s.boat],
      large = b.kind === 'galleon'
    const turn = right * dt * (large ? 1.067 : 1.58)
    b.yaw = delta(b.yaw + turn)
    this.yaw += turn
    if ((right || forward) && this.time - this.turnTime > 1) this.yaw = angleLerp(this.yaw, b.yaw, dt * 2.451)
    this.speed = lerp(
      this.speed,
      forward * (forward < 0 ? 5.21 : large ? 17.17 : 13.24),
      dt * (large ? 1.26 : 2.14),
    )
    const next = world(b, 0, -this.speed * dt)
    const bow = world({ ...b, ...next }, 0, -Math.sign(this.speed) * (large ? 7.33 : 2.01))
    const depth = large ? -0.906 : -0.114
    let blocked = earth(bow) > depth || earth(next) > depth
    for (const other of s.fleet) {
      if (other === b) continue
      const q = local(other, bow)
      const clearance = other.kind === 'canoe' ? 1 : 3.7
      if (Math.hypot(q.x, Math.max(0, Math.abs(q.z) - (other.kind === 'canoe' ? 1.86 : 6))) < clearance) {
        // Slide past moored vessels rather than wedging the two hulls together.
        const side = delta(angle(b, other) - b.yaw) > 0 ? -1 : 1
        const aside = world(b, side * Math.min(0.18, Math.abs(this.speed) * dt), 0)
        if (earth(aside) < depth) Object.assign(b, aside)
        blocked = true
      }
    }
    if (Math.hypot(next.x, next.z) > 239) {
      blocked = true
      this.news('Strong currents', 'Turn back toward the islands.', 2.2)
    }
    if (!blocked) Object.assign(b, next)
    else this.speed = 0
    const q = local(towns[this.current], p)
    if (Math.abs(q.x - pierX) < 1.98 && q.z > pierZ - 12.29 && q.z < pierZ) {
      const out = world(towns[this.current], pierX + (q.x > pierX ? 2.051 : -2.051), q.z)
      Object.assign(b, out)
    }
    p.x = b.x
    p.z = b.z
    this.y = large ? 3.99 : -0.467
    this.facing = b.yaw
    this.wake -= dt
    if (Math.abs(this.speed) > 1.5 && this.wake < 0) {
      this.wake = 0.27
      this.effects.wave(world(b, 0, large ? 6.4 : 2.16), 0.117, large ? 5.13 : 1.86, 0xdffaff, 1.43)
    }
  }

  private collide(p: Point, player: boolean) {
    for (const o of this.world.blocks) {
      const dx = p.x - o.x,
        dz = p.z - o.z,
        r = o.r + 0.238
      if (Math.abs(dx) > r || Math.abs(dz) > r) continue
      const d = Math.hypot(dx, dz) || 0.001
      if (d >= r) continue
      if (player && o.door !== undefined) {
        if (Math.abs(delta(angle(o, p) - o.door)) < 0.264) continue
        if (d < o.r) {
          if (d > o.r - 0.473) {
            p.x = o.x + (dx / d) * (o.r - 0.473)
            p.z = o.z + (dz / d) * (o.r - 0.473)
          }
          continue
        }
      }
      p.x = o.x + (dx / d) * r
      p.z = o.z + (dz / d) * r
    }
    if (player) {
      for (const b of this.save.fleet) {
        if (dist(p, b) > 13) continue
        const q = local(b, p),
          size = b.kind === 'galleon' ? 2.766 : 0.731
        const width = size * (1 - 0.78 * (Math.abs(q.z) / (size * 3.98)) ** 4)
        if (Math.abs(q.x) < width) Object.assign(p, world(b, Math.sign(q.x || 1) * width, q.z))
      }
    }
  }

  private hike(dt: number, forward: number, right: number) {
    const input = this.input,
      p = this.save.hero
    const length = Math.hypot(right, forward)
    const sprint = input.has('ShiftLeft', 'ShiftRight') || Math.hypot(input.stickX, input.stickY) > 0.82
    const pace = this.wet ? 3.81 : sprint ? 8.54 : 5.13
    this.speed = lerp(this.speed, pace * Math.min(length, 1), dt * 13)
    if (length > 0.05) {
      const yaw = this.yaw + Math.atan2(right, forward)
      if (this.hero.casting < 0.45) this.facing = angleLerp(this.facing, yaw, dt * 14)
      const to = world({ ...p, yaw }, 0, -this.speed * dt)
      this.collide(to, true)
      if (Math.hypot(to.x, to.z) < 239 && ground(to) - this.y < 0.712) Object.assign(p, to)
      else if (Math.hypot(to.x, to.z) >= 239) this.news('Strong currents', 'Turn back toward the islands.', 2)
      this.step += dt * this.speed
      if (this.step > (this.wet ? 2.2 : 1.79) && !this.jump) {
        this.step = 0
        sound.play(this.wet ? 'splash' : 'walk')
        if (ground(p) < 0.16) this.effects.wave(p, 0.136, 1.26, 0xdbfff7, 0.83)
      }
    }
    const surface = ground(p),
      floor = Math.max(-1.182, surface)
    if (this.jump || this.y - floor > 0.46) {
      this.vy -= dt * 17.31
      this.y += dt * this.vy
      if (this.y <= floor) {
        this.y = floor
        this.jump = false
        this.vy = 0
      }
    } else {
      this.y = lerp(this.y, floor, Math.min(1, dt * 19))
      this.vy = 0
    }
    this.wet = surface < -0.91 && this.y < -0.73
  }

  // Each landing craft approaches once. Its passengers become land units at the waterline.
  private landings(dt: number) {
    const s = this.save
    for (const [i, t] of towns.entries()) {
      if (s.landed[i]) continue
      const id = i * 3 + 1,
        boat = s.fleet[id],
        riders = this.enemies.filter((e) => e.town === i && e.embarked && e.hp > 0)
      if (!riders.length) {
        s.landed[i] = true
        continue
      }
      const active = this.engaged && dist(spawn(i), s.hero) < 55
      if (active && s.boat !== id) Object.assign(boat, world(boat, 0, -dt * 2.27))
      const ashore = local(t, boat).z >= -52.4 || s.boat === id
      for (const e of riders) {
        if (ashore) {
          e.embarked = false
          e.engaged = true
          Object.assign(e, world(t, e.index % 2 ? -9.58 : -6.139, -48.814))
          this.effects.wave(e, 0.161, 1.7, 0xdafaff)
        } else {
          Object.assign(e, world(boat, 0, e.index % 2 ? 1.29 : -0.96))
          e.yaw = boat.yaw
        }
      }
      if (ashore) {
        s.landed[i] = true
        this.news('Reinforcements ashore', `The last boat has reached ${t.name}.`, 2.8)
        sound.play('splash')
      }
    }
  }

  private support(guard: Defender, dt: number) {
    guard.cooldown -= dt
    const g = guard,
      t = towns[g.town],
      home = g.home
    let target: Raider | undefined
    if (this.engaged)
      for (const e of this.enemies) {
        if (e.town !== g.town || e.hp < 1 || e.embarked || dist(e, home) > 25) continue
        if (!target || dist(g, e) < dist(g, target)) target = e
      }
    const peaceful = freed(this.save, g.town)
    const k = this.time * 0.264 + home.x
    const aim =
        target ??
        (peaceful ? world({ ...home, yaw: t.yaw }, Math.sin(k) * 2.85, 3.789 + Math.cos(k) * 4.91) : home),
      d = dist(g, aim)
    const a = d > 0.6 ? angle(g, aim) : t.yaw
    g.yaw = angleLerp(g.yaw, a, dt * 4)
    g.speed = d > (target ? 6 : 0.6) ? (peaceful ? 1.33 : 2.36) : 0
    if (g.speed > 0) {
      Object.assign(g, world(g, 0, -dt * g.speed))
      this.collide(g, false)
    } else if (target && guard.cooldown <= 0) {
      guard.cooldown = 4.267
      guard.fig.casting = 1
      this.effects.beam(
        new T.Vector3(g.x, ground(g) + 1.367, g.z),
        new T.Vector3(target.x, ground(target) + 1.1, target.z),
      )
      target.hp = Math.max(1, target.hp - 1)
      target.stun = 0.36
      target.fig.recoil = 1
    }
  }

  private defend(e: Raider, dt: number) {
    const s = this.save,
      p = s.hero,
      d = dist(e, p)
    if (e.hp <= 0) {
      e.fade = Math.max(0, e.fade - dt)
      return
    }
    if (e.embarked || d > 46) {
      e.engaged = false
      e.warning = 0
      return
    }
    e.stun = Math.max(0, e.stun - dt)
    e.cooldown -= dt
    if (this.engaged && this.time > 1.27 && d < 14.36 && s.boat === -1) e.engaged = true
    const chase = e.engaged && e.stun <= 0 && !this.wet && s.boat === -1 && d < 29
    const goal = chase ? p : e.home
    const range = dist(e, goal)
    const old = { x: e.x, z: e.z }
    if (range > (chase ? 1.571 : 0.42) && !e.warning && e.stun <= 0) {
      const a = angle(e, goal)
      e.yaw = angleLerp(e.yaw, a, dt * 7)
      const speed = chase ? 1.93 + e.town * 0.241 + 0.099 * e.index : 1.46
      e.x += Math.sin(a) * dt * speed
      e.z -= Math.cos(a) * dt * speed
      for (const ally of this.enemies) {
        if (ally === e || ally.town !== e.town || ally.hp <= 0) continue
        const gap = dist(e, ally)
        if (gap > 0 && gap < 1.13) {
          e.x += ((e.x - ally.x) / gap) * dt
          e.z += ((e.z - ally.z) / gap) * dt
        }
      }
      this.collide(e, false)
      if (ground(e) < -0.66 || dist(e, e.home) > 26) Object.assign(e, old)
    } else if (e.engaged) e.yaw = angleLerp(e.yaw, angle(e, p), dt * 11)
    e.speed = dist(e, old) / dt
    if (e.warning > 0) {
      e.warning = Math.max(0, e.warning - dt)
      if (!e.warning) {
        e.cooldown = 1.452 + e.index * 0.124
        if (chase && d < 2.548 && Math.abs(this.y - ground(e)) < 1.11 && this.time - this.damageAt > 0.419) {
          this.hit = 1
          this.damageAt = this.time
          s.life = Math.max(0, s.life - (10 + e.town * 2))
          this.hero.recoil = 1
          this.effects.stars(p, this.y + 1.3, 0xff521e, 0.57, 9)
          sound.play('hurt')
        }
      }
    } else if (chase && d < 2.144 && e.cooldown <= 0) {
      e.warning = 0.596
      e.fig.casting = 1
      this.effects.wave(e, ground(e) + 0.163, 2.15, 0xff4211, 0.59)
    }
  }

  private update(dt: number) {
    const input = this.input,
      s = this.save
    this.time += dt
    s.elapsed += dt
    this.cooldown -= dt
    this.hit = Math.max(0, this.hit - dt * 2.619)
    if (this.noticeUntil < this.time) this.notice = null
    const forward = +input.has('KeyW') - +input.has('KeyS') - input.stickY
    const right = +input.has('KeyD') - +input.has('KeyA') + input.stickX
    if (s.boat < 0) this.hike(dt, forward, right)
    else this.voyage(dt, forward, right)
    this.current = nearestTown(s.hero)
    this.landings(dt)
    for (const g of this.defenders) if (dist(g.home, s.hero) < 48) this.support(g, dt)
    for (const e of this.enemies) this.defend(e, dt)
    if (s.life > 0 && this.time - this.damageAt > 6.89) s.life = Math.min(maxLife(s), s.life + dt * 3.792)
    this.energy = Math.min(100, this.energy + dt * 2.19)
  }

  private pose(dt: number) {
    const s = this.save,
      p = s.hero,
      boat = s.fleet[s.boat]
    let position: Point = p,
      y = this.y
    if (boat) {
      position = world(boat, boat.kind === 'galleon' ? 0.8 : 0, boat.kind === 'galleon' ? 6.43 : 0)
      y += 0.067 * Math.sin(this.time * 1.221 + s.boat)
    }
    this.hero.sitting = boat?.kind === 'canoe'
    this.hero.swimming = this.wet
    this.hero.jumping = this.jump
    this.hero.update(position, ground(p), y, this.facing, boat ? 0 : this.speed, this.time, dt)
    const cam = this.world.camera,
      first = this.settings.camera === 'First person'
    if (first && boat?.kind === 'galleon') {
      position = world(boat, 0.66, -6.499)
      y = 2.46
    }
    const distance = first ? 0 : boat ? (boat.kind === 'galleon' ? 29.6 : 7.16) : this.wet ? 3.2 : 2.618
    const dx = Math.sin(this.yaw),
      dz = Math.cos(this.yaw)
    const side = first || boat ? 0 : Math.min(0.656, cam.aspect * 0.485)
    const sway = boat ? 0 : Math.sin(this.step * 1.7) * Math.min(1, this.speed / 5) * (first ? 0.04 : 0.024)
    const offset = first ? 1.689 : boat ? (boat.kind === 'galleon' ? 6.544 : 2.419) : this.wet ? 1.838 : 1.889
    eye.set(
      (first ? position : p).x + side * dz,
      Math.max(0.347, y + offset + sway),
      (first ? position : p).z + side * dx,
    )
    const pitch =
      !first && boat ? clamp(this.pitch, -1.135, -0.032) : first && boat ? this.pitch + 0.21 : this.pitch
    direction.set(-dx * Math.cos(pitch), -Math.sin(pitch), dz * Math.cos(pitch))
    const range = boat || first ? distance : this.world.cameraRange(eye, direction, distance)
    cam.position.copy(eye).addScaledVector(direction, range)
    cam.position.y = Math.max(0.252, cam.position.y)
    cam.rotation.set(pitch + this.hit * 0.022 * Math.sin(this.time * 81), -this.yaw, 0, 'YXZ')
    cam.updateMatrixWorld()
    if (first || range < 0.684) this.hero.body.visible = false
    for (const e of this.enemies) {
      if ((e.hp <= 0 && e.fade <= 0) || dist(e, p) > 48) {
        e.fig.hide()
        continue
      }
      e.fig.sitting = e.embarked
      const h = e.embarked ? -0.467 : ground(e)
      e.fig.update(e, h, h - (e.fade > 0 ? 1 - e.fade / 0.68 : 0), e.yaw, e.speed, this.time, dt)
      if (e.fade > 0) e.fig.body.scale.setScalar(e.fade / 0.68)
    }
    this.elders.forEach((c, i) => {
      const pos = elder(i)
      if (dist(p, pos) > 37.46) {
        c.hide()
        return
      }
      const y = ground(pos)
      c.update(pos, y, y, dist(p, pos) < 6 ? angle(pos, p) : towns[i].yaw, 0, this.time, dt)
    })
    for (const g of this.defenders) {
      if (dist(p, g) > 38) {
        g.fig.hide()
        continue
      }
      const y = ground(g)
      g.fig.update(g, y, y, g.yaw, g.speed, this.time, dt)
    }
  }

  private hud() {
    const s = this.save,
      p = s.hero,
      i = this.current,
      boat = s.fleet[s.boat]
    const enemies = this.enemies
      .filter((e) => e.hp > 0 && e.town === i)
      .sort((a, b) => dist(a, p) - dist(b, p))
    const combat = enemies.length > 0 && dist(enemies[0], p) < 34
    sound.combat(this.active && combat && this.engaged)
    const markers: Marker[] = []
    const mark = (pos: Point, y: number, m: Omit<Marker, 'x' | 'y'>) => {
      view.set(pos.x, y, pos.z).project(this.world.camera)
      if (view.z > 1 || view.z < 0 || Math.abs(view.x) > 0.98 || Math.abs(view.y) > 0.94) return
      markers.push({ ...m, x: view.x * 50 + 50, y: 50 - view.y * 50 })
    }
    for (const e of enemies) {
      const d = dist(p, e)
      if (d < 32)
        mark(e, e.embarked ? 1.878 : ground(e) + 2.289, {
          id: `e${e.index}`,
          kind: 'foe',
          target: this.enemy === e,
          health: e.hp / e.max,
        })
    }
    if (dist(p, elder(i)) < 17.67)
      mark(elder(i), ground(elder(i)) + 2.31, { id: 'elder', kind: 'friend', text: towns[i].elder })
    if (dist(p, altar(i)) < 51.3 && !s.restored[i])
      mark(altar(i), 11.46, { id: 'shrine', kind: 'sun', text: towns[i].ruin })
    const goal = s.won && !s.restored[i] ? i : s.goal
    let aim: Point | undefined
    let objective = `Defend ${towns[i].name}`,
      detail = `Repel the landing party   ${s.defeated[i].length} / ${towns[i].raiders.length}`
    if (s.waypoint !== undefined) {
      const at = s.waypoint
      const shrine = freed(s, at) && !s.restored[at]
      aim = shrine ? altar(at) : elder(at)
      objective = `Reach ${shrine ? towns[at].ruin : towns[at].name}`
      detail = `Waypoint   ${Math.round(dist(aim, p))} m`
      if (dist(aim, p) < (shrine ? 3 : 13)) s.waypoint = undefined
    } else if (combat && !boat) aim = enemies[0]
    else if (s.won && s.restored.every(Boolean)) {
      objective = 'Araya is free'
      detail = 'All three shrines awakened'
    } else if (freed(s, goal) && !s.restored[goal]) {
      aim = altar(goal)
      objective = `Visit ${towns[goal].ruin}`
      detail = `Awaken the shrine in ${towns[goal].name}`
    } else if (boat || this.wet || (i !== goal && dist(p, towns[i]) > 66)) {
      aim = spawn(goal)
      objective = `Reach ${towns[goal].name}`
      detail = freed(s, goal) ? 'Return to the village' : 'Reinforce the village'
    } else if (!freed(s, i)) {
      aim = enemies[0]
    } else if (s.won) {
      const j = s.restored.findIndex((r) => !r)
      aim = altar(j)
      objective = 'Araya is free'
      detail = `Awaken the shrine in ${towns[j].name}`
    } else if (freed(s, goal)) {
      aim = spawn(goal)
      objective = `Visit ${towns[goal].name}`
      detail = 'Village secured'
    } else {
      aim = s.fleet.reduce((a, b) => (dist(a, p) < dist(b, p) ? a : b))
      objective = `Sail to ${towns[goal].name}`
      detail = 'Board a canoe or seize a galleon'
    }
    if (aim && !('fig' in aim) && dist(p, aim) > 4 && !('kind' in aim)) {
      const isAltar = dist(aim, altar(i)) < 1
      if (!isAltar || dist(p, aim) > 51.3)
        mark(aim, Math.max(ground(aim) + 2.11, 5.22), {
          id: 'route',
          kind: 'path',
          text: `${Math.round(dist(p, aim))} m`,
        })
    }
    if (!boat && !combat) {
      const closest = s.fleet.reduce((a, b) => (dist(p, a) < dist(p, b) ? a : b))
      const d = dist(p, closest)
      if (d < 55 && d > 3.62)
        mark(closest, closest.kind === 'galleon' ? 5.67 : 1.34, {
          id: 'boat',
          kind: 'vessel',
          text: `${Math.round(d)} m`,
        })
    }
    this.bridge.hud({
      life: Math.ceil(s.life),
      max: maxLife(s),
      energy: this.energy,
      hit: this.hit,
      yaw: this.yaw,
      compassTarget: aim ? angle(p, aim) : null,
      prompt: this.contact()?.prompt || '',
      aboard: boat?.kind ?? null,
      swimming: this.wet,
      note: this.notice,
      objective,
      detail,
      markers,
      first: this.settings.camera === 'First person',
      elapsed: s.elapsed,
      near: i,
      focus: !!this.enemy,
      position: { x: p.x, z: p.z },
    })
  }

  private show(dt: number) {
    this.pose(dt)
    this.effects.update(dt)
    this.chooseEnemy()
    const s = this.save
    this.world.render(s.hero, s.fleet, s.restored, this.time, dt, s.boat, this.speed)
    if (this.time - this.lastHud > 0.049 || dt === 0) {
      this.lastHud = this.time
      this.hud()
    }
  }
}

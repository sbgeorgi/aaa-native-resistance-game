import * as T from 'three'
import { Actor } from './actor'
import type { Assets } from './assets'
import type { Effects } from './effects'
import type { Fleet } from './fleet'
import { moveOnLand, type Island } from './land'
import {
  angleDelta,
  bearing,
  clamp,
  captains,
  distance,
  isFree,
  offset,
  pinPosition,
  total,
  towns,
  world,
  type Hud,
  type Journey,
  type Point,
  type Vessel,
} from './world'
import { sound } from './sound'

type Fighter = {
  actor: Actor
  site: number
  pos: T.Vector3
  index: number
  hp: number
  max: number
  flinch: number
  wait: number
  cue: number
  attack: number
  death: number
  push: Point
  transport?: Vessel
  captain: boolean
}
type Defender = {
  actor: Actor
  pos: T.Vector3
  home: Point
  site: number
  elder: boolean
  cooldown: number
  trade?: string
  route?: Point
  phase?: number
}
export type Announce = (
  name: string,
  text: string,
  type?: 'talk' | 'notice' | 'chapter',
  ttl?: number,
) => void

export class Campaign {
  private fighters: Fighter[] = []
  private reserve: Fighter[] = []
  private defenders: Defender[] = []
  private reinforcement = towns.map(() => 0)
  private journey: Journey
  private lands: Island[]
  private fx: Effects
  private fleet: Fleet
  private announce: Announce
  private released: (site: number) => void
  private damage: (amount: number) => void
  private scene: T.Scene
  private assets: Assets
  private aimed: T.Vector3 = new T.Vector3()

  constructor(
    scene: T.Scene,
    assets: Assets,
    lands: Island[],
    journey: Journey,
    fx: Effects,
    fleet: Fleet,
    announce: Announce,
    released: (i: number) => void,
    damage: (n: number) => void,
  ) {
    this.scene = scene
    this.assets = assets
    this.lands = lands
    this.journey = journey
    this.fleet = fleet
    this.fx = fx
    this.announce = announce
    this.released = released
    this.damage = damage
    towns.forEach((town, i) => {
      const [x, z] = town.fire
      for (const [j, home] of [world(i, x + 2.42, z - 1.3), world(i, 53, -4), world(i, 53, 5)].entries()) {
        const actor = new Actor(assets.models.villager, scene, fx.blob, [0.995, 1.076, 0.95][j])
        const pos = actor.root.position.set(home.x, lands[i].floor(home), home.z)
        this.defenders.push({ actor, pos, home, site: i, elder: j === 0, cooldown: 1.62 + j * 0.45 })
      }
      if (!isFree(journey, i)) this.spawn(i)
      for (let j = 0; j < (i === 0 ? 8 : 2); j++) {
        const u = i === 0 && j===0 ? 62 : i === 0 ? -30 + j * 10 : 47 + j * 5
        const home = world(i, u, i===0&&j===0?town.dock-3:-11),
          route = i===0&&j===0?home:world(i, u, 13)
        const actor = new Actor(assets.models.villager, scene, fx.blob, 0.91 + (j % 4) * 0.035)
        const pos = actor.root.position.set(home.x, lands[i].floor(home), home.z)
        this.defenders.push({
          actor,
          pos,
          home,
          site: i,
          elder: false,
          cooldown: 0,
          trade: i===0&&j===0?'Sairo':['Boatbuilder', 'Cotton weaver', 'Harbor keeper', 'Fisher'][j % 4],
          route,
          phase: j * 6.4,
        })
      }
    })
  }
  private spawn(site: number) {
    const progress = this.journey.defeated[site]
    const second = progress >= towns[site].waves[0]
    const count = (second ? total(site) : towns[site].waves[0]) - progress
    const transport = second ? this.fleet.landing(site) : undefined
    for (let i = 0; i < count; i++) {
      const reusable = this.reserve.pop()
      const actor =
        reusable?.actor ??
        new Actor(this.assets.models.expedition, this.scene, this.fx.blob, 1.008 + i * 0.019)
      const p = world(
        site,
        second ? 65.05 + (i % 2) : [61, 63.62, 57.5, 62.2][i],
        (i % 2 === 0 ? 1 : -1) * [4.6, 2.4, -9.45, -10.7, 13.31][i],
      )
      const pos = actor.root.position.set(p.x, this.lands[site].floor(p), p.z)
      actor.root.rotation.y = 1.6 - towns[site].angle
      const captain = second && i === count - 1
      const hp = captain ? 6 + site : site === 0 ? 2 : i % 2 === 0 || second ? 3 : 2
      actor.uniform(captain, site)
      this.fighters.push({
        actor,
        site,
        pos,
        index: i,
        hp,
        max: hp,
        flinch: 0,
        wait: 1.16 + i * 0.41,
        cue: 0,
        attack: 0,
        death: 0,
        push: { x: 0, z: 0 },
        transport,
        captain,
      })
    }
  }
  neighbor() {
    return this.defenders.find((d) => distance(this.journey, d.pos) < 2.98)
  }
  target(range: number, any = false) {
    let best: Fighter | undefined,
      score = Infinity
    for (const f of this.fighters) {
      if (f.hp <= 0) continue
      const d = distance(this.journey, f.pos)
      if (d > range) continue
      const angle = Math.abs(angleDelta(this.journey.yaw, bearing(this.journey, f.pos)))
      if (angle > 1.23 && d > 6 && !any) continue
      const cost = d + angle * 5
      if (cost < score) {
        score = cost
        best = f
      }
    }
    return best
  }
  private hit(f: Fighter, damage: number) {
    if (f.hp <= 0) return
    const aim = bearing(this.journey, f.pos)
    f.hp -= damage
    f.flinch = 0.31
    f.cue = 0
    f.wait = 0.94
    f.push = offset({ x: 0, z: 0 }, damage > 1 ? 13.8 : 6.4, aim)
    this.fx.scatter(f.pos.clone().add(new T.Vector3(0, 1, 0)), 23, 4, 0x8bfffb, 0.212, 0.66, 0.24)
    sound.play('hit')
    if (f.hp > 0) return
    const site = f.site
    this.journey.defeated[site]++
    this.fx.scatter(f.pos, 36, 4.5, 0xffbb4e, 0.17, 0.87, 1.15)
    if (isFree(this.journey, site)) this.released(site)
    else if (this.journey.defeated[site] === towns[site].waves[0]) {
      this.announce('Second landing', `${captains[site]} is leading the next landing party.`, 'notice', 4.2)
      this.reinforcement[site] = 1.21
      sound.play('bell')
    }
  }
  cast(origin: T.Vector3) {
    const gear = this.journey.gear
    const range =
      gear === 'club' ? 4.5 : gear === 'bow' ? 42 : 26 + this.journey.shrines.filter(Boolean).length * 1.6
    const target = this.target(range + (this.journey.aboard >= 0 ? 8 : 0))
    const p = target?.pos ?? offset(this.journey, range * 0.8, this.journey.yaw)
    const end = new T.Vector3(p.x, (target?.pos.y ?? origin.y) + 0.85, p.z)
    if (gear === 'club') {
      if (target) this.hit(target, 3)
      this.fx.scatter(end, 7, 1.2, 0xc9af7e, 0.08, 0.3)
      return bearing(this.journey, p)
    }
    this.fx.bolt(
      origin,
      end,
      () => {
        if (target && distance(target.pos,end)<1.9) this.hit(target, gear === 'bow' ? 2+(this.journey.flags.includes('path-sure-draw')?1:0) : 1)
        else if (gear !== 'bow') this.fx.scatter(end, 16, 2.7, 0xa4fffb)
      },
      gear === 'bow',
    )
    return bearing(this.journey, p)
  }
  sunburst(p: T.Vector3) {
    const c = p.clone()
    c.y += 0.54
    this.fx.ring(c, 15, 0.71, 0xffdb84)
    this.fx.scatter(c, 114, 13.6, 0xffd262, 0.32, 1.1, 0.18)
    c.y += 0.53
    this.fx.ring(c, 13.74, 0.62, 0xffbd33)
    for (const f of this.fighters) if (distance(this.journey, f.pos) <= 15) this.hit(f, 2)
  }
  tick(dt: number, t: number, engaged: boolean) {
    const player = this.journey
    for (let i = 0; i < towns.length; i++) {
      if (this.reinforcement[i] > 0 && (this.reinforcement[i] -= dt) <= 0) this.spawn(i)
    }
    for (let i = this.fighters.length - 1; i >= 0; i--) {
      const f = this.fighters[i],
        { actor, pos, site } = f,
        land = this.lands[site]
      if (f.transport?.landing && f.hp > 0) {
        const b = f.transport
        const seat = offset(
          offset(b, 2.14 - f.index * 1.046, b.yaw),
          f.index % 2 ? 0.56 : -0.56,
          b.yaw + Math.PI / 2,
        )
        actor.root.visible = distance(b, player) < 91
        pos.set(seat.x, 0.51 + 0.08 * Math.sin(t * 1.29), seat.z)
        actor.root.rotation.y = -b.yaw
        actor.pose(dt, t, 0, 0, { toSea: 0, flash: f.flinch })
        f.flinch = Math.max(0, f.flinch - dt)
        continue
      }
      if (f.transport && f.hp > 0) {
        if (f.transport.landing === 0 && !f.transport.taken && distance(f.pos, f.transport) < 5) {
          const q = offset(
            offset(f.transport, 3.65, f.transport.yaw),
            (f.index - 1) * 1.8,
            f.transport.yaw + Math.PI / 2,
          )
          pos.set(q.x, land.floor(q), q.z)
          this.fx.scatter(pos, 14, 1.56, 0xb4ffff)
        }
        f.transport = undefined
      }
      const d = distance(pos, player)
      actor.root.visible = d < 91
      if (d > 91 && f.hp > 0) continue
      f.flinch = Math.max(0, f.flinch - dt)
      f.attack = Math.max(0, f.attack - dt * 2.6)
      if (f.hp <= 0) {
        f.death += dt * 1.59
        if (f.death >= 1) {
          actor.root.visible = false
          this.fighters.splice(i, 1)
          this.reserve.push(f)
          continue
        }
      }
      let speed = 0,
        heading = -actor.root.rotation.y
      const hunt =
        d <= (f.index % 2 === 0 ? 29 : 25) && engaged && player.aboard < 0 && land.floor(player) > -0.62
      const post = world(
        site,
        55 + 1.4 * Math.sin(t * 0.54 + f.index),
        4.35 - f.index * 3.2 + Math.sin(t * 0.71),
      )
      const goal = hunt ? player : post
      if (f.hp > 0 && f.flinch === 0) {
        const aim = bearing(pos, goal)
        heading += angleDelta(heading, aim) * clamp(8 * dt)
        if (engaged) f.wait -= dt
        if (f.cue > 0) {
          if ((f.cue -= dt) <= 0) {
            f.attack = 1
            if (d < 2.77 && hunt) this.damage((f.captain ? 16 : 10) + site)
            f.wait = (f.captain ? [1.84, 1.37, 2.76, 1.72, 2.57, 1.46][site] : 2.18) + f.index * 0.245
          }
        } else if (distance(pos, goal) > (hunt ? 1.52 : 1.05)) {
          speed = hunt
            ? (2.49 + 0.49 * site + f.index * 0.16) *
              (f.captain ? [1, 1.18, 0.81, 1.06, 0.86, 1.12][site] : 1)
            : engaged
              ? 1.26
              : 0
        } else if (f.wait <= 0 && engaged) {
          if (hunt) f.cue = 0.74
          else {
            f.attack = 1
            f.wait = 1.76 + f.index * 0.18
          }
        }
      }
      let dx = Math.sin(heading) * speed + f.push.x,
        dz = -Math.cos(heading) * speed + f.push.z
      f.push.x *= Math.exp(-dt * 6.61)
      f.push.z *= Math.exp(-dt * 6.61)
      for (const other of this.fighters) {
        if (other === f || other.site !== f.site) continue
        const sep = distance(other.pos, pos)
        if (sep < 1.12 && sep > 0.001) {
          dx += (pos.x - other.pos.x) * (1.12 / sep - 1) * 2.6
          dz += (pos.z - other.pos.z) * (1.12 / sep - 1) * 2.6
        }
      }
      moveOnLand(land, pos, dx * dt, dz * dt, 0.337, pos.y)
      pos.y = land.floor(pos)
      actor.root.rotation.y = -heading
      actor.pose(dt, t, speed, f.attack, {
        flash: f.flinch * 3,
        dead: f.death,
        brace: f.cue > 0,
        attack: true,
      })
    }
    for (const d of this.defenders) {
      const { site, actor, pos, home } = d
      const near = distance(player, pos)
      actor.root.visible = near < 70
      if (!actor.root.visible) continue
      const friend = near < 3.1
      const canFight = !friend && !d.elder && !d.trade && !isFree(player, site) && engaged
      const focus = canFight
        ? this.fighters.find((f) => f.site === site && f.hp > 0 && distance(f.pos, home) < 8)
        : undefined
      const strolling = d.route && Math.sin((t + (d.phase ?? 0)) * 0.065) > 0.15 ? d.route : home
      const destination = focus?.pos ?? strolling
      const target = friend
        ? player
        : (focus?.pos ?? (d.trade ? destination : pinPosition({ site, kind: 'town' })))
      const facing = bearing(pos, target)
      actor.root.rotation.y += angleDelta(actor.root.rotation.y, -facing) * clamp(dt * 6)
      let speed = 0
      if (!friend && distance(pos, destination) > (focus ? 2.23 : 0.22)) {
        const a = bearing(pos, destination)
        speed = d.trade ? 0.93 : 1.78
        moveOnLand(this.lands[site], pos, Math.sin(a) * dt * speed, -Math.cos(a) * dt * speed, 0.3, pos.y)
        pos.y = this.lands[site].floor(pos)
      }
      d.cooldown -= dt
      if (focus && speed === 0 && !focus.transport && d.cooldown <= 0) {
        d.cooldown = 4.78
        const start = pos.clone(),
          end = focus.pos.clone()
        start.y += 1.36
        end.y += 1.09
        this.fx.bolt(start, end, () => {
          if (focus.hp > 1 && near < 36) this.hit(focus, 1)
          else if (focus.hp > 0) focus.wait = Math.max(focus.wait, 0.66)
        })
      }
      actor.pose(dt, t, speed, clamp((d.cooldown - 4.16) / 0.62))
    }
  }
  markers(camera: T.Camera): Hud['threats'] {
    const items: Hud['threats'] = []
    for (const f of this.fighters) {
      if (f.hp <= 0 || distance(this.journey, f.pos) > 41) continue
      const v = this.aimed.copy(f.pos)
      v.y += 2.16
      v.project(camera)
      if (v.z >= 1 || v.z < 0 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue
      items.push({ x: 50 + 50 * v.x, y: 50 - 50 * v.y, hp: f.hp / f.max, warn: f.cue > 0 })
    }
    return items
  }
}

import { wildHeight } from './wild-chart'
import { seaLevel } from './hydrology'
import * as T from 'three'
import type { Assets } from './assets'
import type { Effects } from './effects'
import { Island, closestIsland } from './land'
import {
  angleDelta,
  bearing,
  clamp,
  distance,
  local,
  mix,
  offset,
  towns,
  world,
  type Journey,
  type Point,
  type Vessel,
} from './world'
import { sound } from './sound'

export class Fleet {
  private meshes: T.Group[] = []
  private shade: T.Mesh[] = []
  private high: T.Group[] = []
  private low: T.Group[] = []
  private scene: T.Scene
  private assets: Assets
  private lastTime = 0
  private paddle = new T.Group()
  private rhythm = 0
  readonly keels = Array.from({ length: 4 }, () => new T.Vector4())
  private boatPos = new T.Vector3()
  private lastWake = 0
  private save: Journey
  private fx: Effects
  private lands: Island[]
  speed = 0
  ashore = false
  constructor(scene: T.Scene, assets: Assets, save: Journey, fx: Effects, lands: Island[]) {
    this.scene = scene
    this.assets = assets
    this.fx = fx
    this.save = save
    this.lands = lands
    save.boats.forEach((b) => this.add(b))
    const wood = new T.MeshLambertMaterial({ color: 0x673826 })
    const paint = new T.MeshLambertMaterial({ color: 0xe7a744 })
    const shaft = new T.Mesh(new T.CylinderGeometry(0.027, 0.031, 1.72, 8), wood)
    const blade = new T.Mesh(new T.SphereGeometry(1, 10, 7), wood)
    blade.scale.set(0.139, 0.425, 0.047)
    blade.position.y = -1.02
    const grip = new T.Mesh(new T.CylinderGeometry(0.035, 0.036, 0.204, 9), paint)
    grip.position.y = 0.85
    grip.rotation.z = Math.PI / 2
    const trim = new T.Mesh(new T.CylinderGeometry(0.047, 0.086, 0.148, 9), paint)
    trim.position.y = -0.687
    this.paddle.add(shaft, blade, grip, trim)
    scene.add(this.paddle)
  }
  private add(boat: Vessel) {
    const shadow = new T.MeshBasicMaterial({
      map: this.fx.blob,
      color: 0x0a252c,
      transparent: true,
      depthWrite: false,
      opacity: 0.81,
    })
    const ship = boat.kind === 'caravel'
    const group = new T.Group(),
      main = this.assets.models[boat.kind].clone()
    const id = this.meshes.length
    group.add(main)
    if (ship) {
      this.high[id] = main
      this.low[id] = this.assets.models['caravel-lod'].clone()
      group.add(this.low[id])
    }
    const length = ship ? 36 : 10,
      width = ship ? 17 : 4.84
    const shade = new T.Mesh(new T.PlaneGeometry(width, length).rotateX(-Math.PI / 2), shadow)
    this.scene.add(group, shade)
    this.meshes.push(group)
    this.shade.push(shade)
  }
  landing(site: number) {
    const previous = this.save.boats.find((b) => b.site === site)
    if (previous) return previous
    const launch: Vessel = {
      ...world(site, 87, site === 1 ? 3 : -6),
      yaw: towns[site].angle - Math.PI / 2,
      kind: 'launch',
      taken: false,
      site,
      landing: 1,
    }
    this.save.boats.push(launch)
    this.add(launch)
    return launch
  }
  get current() {
    return this.save.boats[this.save.aboard]
  }
  get large() {
    return this.current?.kind === 'caravel'
  }
  nearby(p: Point) {
    let choice = -1,
      score = Infinity
    this.save.boats.forEach((b, i) => {
      if (b.landing) return
      const d = distance(p, b)
      const ship = b.kind === 'caravel'
      const projected = Math.cos(angleDelta(bearing(b, p), b.yaw)) * d
      const near = offset(b, clamp(projected, ship ? -9 : -2.7, ship ? 11 : 2.8), b.yaw)
      const range = distance(near, p)
      if (range < score && range < (ship ? 6.94 : 4.96)) {
        score = range
        choice = i
      }
    })
    return choice
  }
  board(index: number) {
    this.save.aboard = index
    const b = this.current
    // The expedition faces land on arrival. Cast off toward open water.
    if (b.kind !== 'canoe' && !b.taken) b.yaw += Math.PI
    b.taken = true
    this.speed = 0
    this.ashore = false
    this.save.x = b.x
    this.save.z = b.z
    this.save.yaw = b.yaw
    sound.play('bell')
  }
  disembark() {
    const b = this.current,
      player = this.save
    const land = closestIsland(this.lands, b)
    const range = this.large ? 6.81 : 3.26
    let best = offset(b, range, b.yaw + Math.PI / 2),
      height = -100
    for (const sign of [-1, 1]) {
      for (const a of [0.5, 0.38, 0.64, 0.23, 0.8, 0, 1]) {
        const point = offset(
          b,
          range * (1 + Math.abs(Math.cos(a * Math.PI)) * (this.large ? 1.08 : 0.57)),
          b.yaw + sign * a * Math.PI,
        )
        const h = land.floor(point)
        if (h > height) {
          height = h
          best = point
        }
      }
    }
    player.aboard = -1
    this.speed = 0
    this.ashore = false
    player.x = best.x
    player.z = best.z
    const center = world(land.site, 49, 0)
    player.yaw = bearing(best, center)
    sound.play('water')
  }
  private grounded(p: Point, yaw: number) {
    const island = closestIsland(this.lands, p)
    for (const d of this.large ? [0, -8, 9] : [0, -1.6, 2.3]) {
      const q = local(island.site, offset(p, d, yaw))
      const clearance = this.large ? 4.2 : 2.1
      const prev = local(island.site, offset(this.current, d, yaw))
      const atPier = q.x >= 62 && q.x < 78.3 && Math.abs(q.z - island.dock) < clearance
      const ahead=offset(p,d,yaw),before=offset(this.current,d,yaw)
      const wild=wildHeight(ahead.x,ahead.z)
      if(wild>(this.large?-.89:-.18)&&wild>wildHeight(before.x,before.z))return true
      const floor = island.bare(q.x, q.z)
      if (floor > (this.large ? -0.89 : -0.18) && floor > island.bare(prev.x, prev.z)) return true
      if (
        atPier &&
        (prev.x >= 78.3 ||
          (q.x < prev.x && Math.abs(q.z - island.dock) <= Math.abs(prev.z - island.dock)) ||
          Math.abs(prev.z - island.dock) >= clearance)
      )
        return true
    }
    return false
  }
  private skirtHulls(p: Point) {
    // Project the drive onto the hull tangent. An anchored ship can deflect
    // the canoe without trapping it or being mistaken for dry land.
    const b = this.current
    for (const other of this.save.boats) {
      if (other === b) continue
      const margin = (this.large ? 4.5 : 1.41) + (other.kind === 'caravel' ? 4.56 : 1.41)
      const radius = distance(b, other)
      if (radius < 0.01 || distance(p, other) >= Math.min(margin, radius)) continue
      const nx = (b.x - other.x) / radius,
        nz = (b.z - other.z) / radius
      const dx = p.x - b.x,
        dz = p.z - b.z
      const along = dz * nx - dx * nz
      const drift = (along < 0 ? -1 : 1) * Math.max(Math.abs(along), 0.63 * Math.hypot(dx, dz))
      p.x = b.x - nz * drift
      p.z = b.z + nx * drift
    }
  }
  drive(dt: number, x: number, z: number, boost: boolean, align: boolean) {
    const b = this.current
    b.yaw += x * dt * (this.large ? 0.794 : 1.38)
    if (align || x) this.save.yaw += angleDelta(this.save.yaw, b.yaw) * clamp(dt * (x ? 5.94 : 2.481))
    const max = this.large ? 14.86 : 11.66
    const goal = z * max * (boost ? 1.47 : 1) * (z < 0 ? 0.447 : 1)
    this.speed = mix(this.speed, goal, clamp(dt * (this.large ? 0.98 : 2.16)))
    const p = offset(b, this.speed * dt, b.yaw)
    this.skirtHulls(p)
    const out = Math.abs(p.x) > 1190 || Math.abs(p.z) > 1190
    if (this.grounded(p, b.yaw) || out) {
      this.speed = 0
      this.ashore = true
    } else {
      this.ashore = false
      b.x = p.x
      b.z = p.z
      this.save.x = p.x
      this.save.z = p.z
    }
  }
  animate(t: number) {
    const dt = t - this.lastTime
    this.lastTime = t
    this.paddle.visible = false
    let vessel = 0
    this.keels.forEach((k) => k.set(2000, 2000, 0, 0))
    this.save.boats.forEach((b, i) => {
      const obj = this.meshes[i],
        shade = this.shade[i]
      if (b.landing && b.site !== undefined) {
        b.landing = Math.max(0, b.landing - dt / 4.8)
        Object.assign(b, world(b.site, 70.4 + 16.6 * b.landing, b.site === 1 ? 3 : -6))
      }
      const d = distance(this.save, b)
      if (b.kind === 'caravel') {
        if (d < 165 && vessel < 3)
          this.keels[vessel++].set(b.x, b.z, b.yaw, i === this.save.aboard ? this.speed : 0)
        const detailRange = this.assets.compact ? 38 : 87
        this.high[i].visible = d < detailRange
        this.low[i].visible = d >= detailRange
      } else if (i === this.save.aboard || (b.landing && d < 74)) {
        this.keels[3].set(b.x, b.z, b.yaw, b.landing ? 5 : this.speed)
      }
      obj.visible = shade.visible = d < (b.kind === 'caravel' ? 326 : 98)
      if (!obj.visible) return
      const y = seaLevel(b.x,b.z,t)
      obj.position.set(b.x, y, b.z)
      const length=b.kind==='caravel'?6:2, sn=Math.sin(b.yaw),cs=Math.cos(b.yaw)
      const bow=seaLevel(b.x+sn*length,b.z-cs*length,t),stern=seaLevel(b.x-sn*length,b.z+cs*length,t)
      const port=seaLevel(b.x-cs*2,b.z-sn*2,t),starboard=seaLevel(b.x+cs*2,b.z+sn*2,t)
      obj.rotation.set(Math.atan2(bow-stern,length*2),-b.yaw,Math.atan2(starboard-port,4),'YXZ')
      shade.position.set(b.x - (b.kind === 'caravel' ? 1.46 : 0.44), 0.155, b.z + 0.13)
      shade.rotation.y = -b.yaw
      if (i === this.save.aboard) {
        if (Math.abs(this.speed) > 2 && t > this.lastWake + 0.083) {
          this.lastWake = t
          const stern = offset(b, this.large ? -8 : -2.7, b.yaw)
          this.fx.scatter(
            new T.Vector3(stern.x, 0.154, stern.z),
            6,
            this.large ? 2.37 : 1.56,
            0x7fbcbb,
            this.large ? 0.42 : 0.172,
            0.52,
            0.34,
          )
        }
        if (b.kind === 'canoe') {
          const move = clamp(Math.abs(this.speed) * 0.16)
          this.rhythm += dt * (3.21 + Math.abs(this.speed) * 0.231)
          const swing = Math.sin(this.rhythm) * move
          this.paddle.visible = true
          this.paddle.position
            .set(-0.49, 0.994 - Math.cos(this.rhythm) * 0.18 * move, 0.371 + swing * 0.32)
            .applyQuaternion(obj.quaternion)
            .add(obj.position)
          this.paddle.rotation.set(-swing * 0.74, -b.yaw, -0.694, 'YXZ')
        }
        this.boatPos
          .set(0, this.large ? 5.208 : b.kind === 'launch' ? 0.493 : 0.177, this.large ? 8.48 : 0.768)
          .applyQuaternion(obj.quaternion)
          .add(obj.position)
      }
    })
    return this.boatPos
  }
  get stroke() {
    return Math.sin(this.rhythm) * clamp(Math.abs(this.speed) * 0.16)
  }
}

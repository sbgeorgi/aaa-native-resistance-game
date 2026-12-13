import * as T from 'three'
import { type Pulse, type Simulation } from './simulation'
import { clamp, rand, tau } from './world'
import { glowTexture } from './assets'

type Trail = {
  mesh: T.Mesh
  age: number
  span: number
  radius: number
  end?: T.Vector3
  start: T.Vector3
  style: string
  angle: number
}
export function makeFX(scene: T.Scene, low: boolean) {
  const size = low ? 700 : 2600,
    pos = new Float32Array(3 * size),
    colors = new Float32Array(3 * size),
    vel = new Float32Array(3 * size),
    age = new Float32Array(size),
    time = new Float32Array(size),
    mass = new Float32Array(size)
  pos.fill(-1000)
  let k = 0
  const geo = new T.BufferGeometry(),
    map = glowTexture(true)
  geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  geo.setAttribute('color', new T.BufferAttribute(colors, 3))
  const cloud = new T.Points(
    geo,
    new T.PointsMaterial({
      vertexColors: true,
      size: 0.108,
      map,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  )
  cloud.frustumCulled = false
  scene.add(cloud)
  const trails: Trail[] = [],
    circle = new T.TorusGeometry(1, 0.012, 6, 56),
    slash = new T.TorusGeometry(1, 0.014, 8, 29, 2.45),
    shot = new T.SphereGeometry(0.16, 11, 9)
  const random = rand(1931)
  const spark = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    duration: number,
    col: T.Color,
    gravity: number,
  ) => {
    pos.set([x, y, z], k * 3)
    vel.set([vx, vy, vz], k * 3)
    colors.set([col.r, col.g, col.b], k * 3)
    age[k] = time[k] = duration
    mass[k] = gravity
    k = (k + 1) % size
  }
  const pulse = (e: Pulse) => {
    const { p, y, kind, color, angle, radius } = e,
      origin = new T.Vector3(p.x, y + 0.96, p.z),
      ranged = kind === 'shot',
      arc = kind === 'slash',
      rain = kind === 'storm',
      tint = new T.Color(color)
    if (kind !== 'step' && kind !== 'spark' && kind !== 'hurt') {
      const obj = new T.Mesh(
        arc ? slash : ranged ? shot : circle,
        new T.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.92,
          blending: T.AdditiveBlending,
          depthWrite: false,
        }),
      )
      obj.position.copy(origin)
      if (!ranged && !arc) obj.position.y = y + 0.28
      const dest = e.dest ? new T.Vector3(e.dest.x, y + 0.89, e.dest.z) : undefined
      if (!ranged) obj.rotation.set(-Math.PI / 2, 0, 0)
      scene.add(obj)
      trails.push({
        mesh: obj,
        age: 0,
        span: ranged ? 0.25 : arc ? 0.286 : rain ? 1.8 : 0.72,
        start: origin,
        end: dest,
        radius,
        style: kind,
        angle,
      })
    }
    const n = kind === 'step' ? 6 : arc || ranged ? 23 : rain ? 420 : kind === 'burst' ? 186 : 52
    for (let i = 0; i < n; i++) {
      const a = random() * tau,
        rainY = rain ? random() * 15 : 0,
        r = rain ? radius * random() : 0.14,
        speed = Math.min(radius, 12) * random() * 3,
        splash = kind === 'wave' || kind === 'step' || kind === 'spray',
        dy = splash ? 0.13 : 0.94
      spark(
        p.x + Math.sin(a) * r,
        y + dy + rainY,
        p.z + Math.cos(a) * r,
        Math.sin(a) * speed,
        random() * (kind === 'step' ? 0.81 : 5.93),
        Math.cos(a) * speed,
        0.24 + random() * (rain ? 2 : 0.66),
        tint,
        7,
      )
    }
  }
  const dust = new T.Color(0xffdc86),
    aqua = new T.Color(0x98efec)
  return {
    pulse,
    tick(s: Simulation, dt: number) {
      const j = s.j
      for (let l = 0; l < 2; l++)
        spark(
          j.x + (random() - 0.5) * 21,
          s.y + random() * 4.7,
          j.z + (random() - 0.5) * 21,
          0.09,
          0.13,
          0,
          random() * 3 + 0.21,
          s.below || s.diving ? aqua : dust,
          0,
        )
      if (s.storm && !s.below)
        for (let n = 0; n < 33; n++)
          spark(
            j.x + (random() - 0.5) * 25,
            s.y + 10 + random() * 11,
            j.z + (random() - 0.5) * 25,
            3,
            -29,
            -2,
            0.74,
            aqua,
            1,
          )
      if (s.sailing && s.speed > 1)
        for (let i = 0; i < 5; i++)
          spark(
            j.x - Math.sin(j.yaw) * 2 + random() * 0.66,
            0.04,
            j.z + Math.cos(j.yaw) * 2,
            random() * 2 - 1,
            random() * 1.35,
            random() * 2 - 1,
            0.62,
            aqua,
            4,
          )
      for (let i = 0; i < size; i++)
        if (age[i] > 0) {
          age[i] -= dt
          vel[i * 3 + 1] -= mass[i] * dt
          for (let a = 0; a < 3; a++) {
            pos[i * 3 + a] += vel[i * 3 + a] * dt
            if (age[i] <= 0) pos[i * 3 + a] = -1000
            else if (age[i] < 0.18) colors[i * 3 + a] *= Math.max(0, 1 - dt * 13)
          }
        }
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true
      for (let i = trails.length - 1; i >= 0; i--) {
        const q = trails[i],
          o = q.mesh,
          mat = o.material as T.MeshBasicMaterial
        const f = clamp((q.age += dt) / q.span)
        mat.opacity = Math.sin(Math.PI * f) * 0.94
        if (q.end) {
          o.position.lerpVectors(q.start, q.end, f)
          o.position.y += Math.sin(Math.PI * f) * 0.72
          o.scale.setScalar(1.4 - f * 0.5)
          const p = o.position
          spark(p.x, p.y, p.z, 0, 0.3, 0, 0.22, mat.color, 0)
        } else {
          o.scale.setScalar(q.radius * (1 - (1 - f) ** 2))
          if (q.style === 'slash') {
            o.rotation.set(-Math.PI / 2, -q.angle + f * 2, 0.52, 'YXZ')
            o.position.y += dt
          }
        }
        if (f >= 1) {
          scene.remove(o)
          mat.dispose()
          trails.splice(i, 1)
        }
      }
    },
  }
}

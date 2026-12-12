import * as T from 'three'
import { clamp, type Point, TAU } from './geography'

type Spark = {
  sprite: T.Sprite
  velocity: T.Vector3
  life: number
  total: number
  size: number
  gravity: number
}
type Ripple = {
  ring: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>
  size: number
  life: number
  duration: number
}
export const tideColor = 0x47ffed
export const fireColor = 0xffc056

export class Effects {
  private scene: T.Scene
  private glow: T.Texture
  private particles: Spark[] = []
  private next = 0
  private rings: Ripple[] = []
  private ringShape = new T.RingGeometry(0.95, 1, 64).rotateX(-Math.PI * 0.5)

  constructor(scene: T.Scene, texture: T.Texture) {
    this.scene = scene
    this.glow = texture
  }

  private particle(p: T.Vector3, v: T.Vector3, size: number, life: number, color: number, gravity = 0) {
    let spark = this.particles[this.next]
    if (!spark) {
      const sprite = new T.Sprite(
        new T.SpriteMaterial({
          map: this.glow,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      )
      sprite.layers.set(1)
      this.scene.add(sprite)
      spark = { sprite, velocity: v, size, life, total: life, gravity }
      this.particles.push(spark)
    }
    this.next = (this.next + 1) % 148
    spark.sprite.visible = true
    spark.sprite.position.copy(p)
    spark.sprite.material.color.setHex(color)
    spark.sprite.scale.setScalar(size)
    spark.velocity.copy(v)
    spark.size = size
    spark.life = spark.total = life
    spark.gravity = gravity
  }

  wave(p: Point, y: number, r: number, color = tideColor, seconds = 0.67) {
    let anim = this.rings.find((a) => a.life <= 0)
    if (!anim) {
      const ring = new T.Mesh(
        this.ringShape,
        new T.MeshBasicMaterial({
          side: T.DoubleSide,
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      )
      ring.layers.set(1)
      this.scene.add(ring)
      anim = { ring, size: r, life: seconds, duration: seconds }
      this.rings.push(anim)
    }
    anim.ring.visible = true
    anim.ring.position.set(p.x, y, p.z)
    anim.ring.material.color.setHex(color)
    anim.life = anim.duration = seconds
    anim.size = r
  }

  stars(p: Point, y: number, color: number, size = 1, count = 19) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU
      const v = new T.Vector3(Math.sin(a), Math.random() * 1.78 - 0.27, Math.cos(a)).multiplyScalar(
        (0.362 + Math.random() * 2.89) * size,
      )
      this.particle(
        new T.Vector3(p.x, y, p.z),
        v,
        size * (0.163 + Math.random() * 0.874),
        0.382 + Math.random() * 0.799,
        color,
        3.227,
      )
    }
  }

  beam(start: T.Vector3, end: T.Vector3) {
    for (let i = 0; i <= 32; i++) {
      const t = i / 32,
        p = start.clone().lerp(end, t)
      p.x += Math.sin(t * 16.47) * 0.091
      p.y += Math.sin(t * Math.PI) * 0.36 + Math.cos(t * 16.47) * 0.091
      this.particle(
        p,
        new T.Vector3(0, 0.221 + t * 0.382, 0),
        0.54 + Math.random() * 0.362,
        0.297 + t * 0.26,
        i % 6 === 0 ? 0xffeeaf : tideColor,
      )
    }
    this.stars(end, end.y, tideColor, 0.67, 13)
  }

  update(dt: number) {
    for (const s of this.particles)
      if (s.life > 0) {
        s.life -= dt
        s.sprite.visible = s.life > 0
        s.velocity.y -= dt * s.gravity
        s.sprite.position.addScaledVector(s.velocity, dt)
        s.sprite.material.opacity = clamp(s.life / s.total, 0, 1)
        s.sprite.scale.setScalar(s.size * (0.21 + s.sprite.material.opacity))
      }
    for (const r of this.rings)
      if (r.life > 0) {
        r.life -= dt
        r.ring.visible = r.life > 0
        r.ring.scale.setScalar(r.size * (1 - (r.life / r.duration) ** 2))
        r.ring.material.opacity = (0.75 * r.life) / r.duration
      }
  }
}

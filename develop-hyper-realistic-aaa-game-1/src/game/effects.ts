import * as T from 'three'
import { canvasTexture, glowTexture } from './assets'
import { clamp, mix, rand, tau, towns, world } from './world'
import type { Island } from './land'

type Spark = { speed: T.Vector3; pos: T.Vector3; ttl: number; life: number; size: number; tint: T.Color }
type Wave = {
  ring: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>
  timer: number
  span: number
  width: number
  y: number
}
type Surge = {
  point: T.Vector3
  end: T.Vector3
  age: number
  span: number
  main: T.Object3D
  arrow: boolean
  onHit: () => void
}
export class Effects {
  readonly blob = glowTexture()
  private glow = glowTexture(true)
  private sparks: Spark[] = []
  private rng = rand(1818)
  private waves: Wave[] = []
  private surges: Surge[] = []
  private scene: T.Scene
  private buffer = new T.BufferGeometry()
  private cloud: T.Points
  private fire: { point: T.Vector3; sun: T.Sprite; flame: T.Sprite; smoke: T.Sprite[] }[] = []
  private shrines: T.Sprite[] = []
  private capacity = 460
  private index = 0
  private ringGeo = new T.RingGeometry(0.937, 1, 76)
  private surgeMat = new T.SpriteMaterial({
    map: this.glow,
    color: 0x7ffffa,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  private arrow = new T.Mesh(
    new T.CylinderGeometry(0.018, 0.024, 0.86, 5).rotateX(Math.PI / 2),
    new T.MeshStandardMaterial({ color: 0x997346, roughness: 0.72 }),
  )

  constructor(scene: T.Scene, lands: Island[]) {
    this.scene = scene
    const smoke = canvasTexture(128, (ctx) => {
      for (let i = 0; i < 42; i++) {
        const x = 36 + this.rng() * 56,
          y = 37 + this.rng() * 54
        const g = ctx.createRadialGradient(x, y, 0, x, y, 12 + this.rng() * 26)
        g.addColorStop(0, '#ffffff44')
        g.addColorStop(1, '#ffffff00')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, 128, 128)
      }
    })
    const sprite = (map: T.Texture, color: number, size: number, add = true) => {
      const obj = new T.Sprite(
        new T.SpriteMaterial({
          color,
          map,
          transparent: true,
          depthWrite: false,
          blending: add ? T.AdditiveBlending : T.NormalBlending,
        }),
      )
      obj.scale.set(size, size, 1)
      scene.add(obj)
      return obj
    }
    lands.forEach((land, i) => {
      const [x, z] = towns[i].fire,
        f = world(i, x, z)
      const point = new T.Vector3(f.x, land.bare(x, z) + 0.73, f.z)
      const flame = sprite(this.blob, 0xff8719, 1)
      const sun = sprite(this.glow, 0xff9342, 4)
      sun.position.copy(point)
      flame.position.copy(point)
      this.fire.push({
        point,
        sun,
        flame,
        smoke: Array.from({ length: 10 }, () => sprite(smoke, 0x594b46, 6, false)),
      })
      const shrine = sprite(this.glow, 0xffdb53, 5)
      const p = world(i, towns[i].temple[0], towns[i].temple[1] - 0.83)
      shrine.position.set(p.x, 8.58, p.z)
      this.shrines.push(shrine)
    })
    const position = new T.BufferAttribute(new Float32Array(this.capacity * 3), 3).setUsage(
      T.DynamicDrawUsage,
    )
    const color = new T.BufferAttribute(new Float32Array(this.capacity * 3), 3).setUsage(T.DynamicDrawUsage)
    const radius = new T.BufferAttribute(new Float32Array(this.capacity), 1).setUsage(T.DynamicDrawUsage)
    this.buffer.setAttribute('position', position).setAttribute('color', color).setAttribute('radius', radius)
    this.cloud = new T.Points(
      this.buffer,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        vertexColors: true,
        uniforms: { sprite: { value: this.blob } },
        vertexShader: `attribute float radius; varying vec3 tint; void main(){
        tint=color; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(radius*598./max(0.5,-p.z),0.,65.);
      }`,
        fragmentShader: `varying vec3 tint; uniform sampler2D sprite; void main(){gl_FragColor=vec4(tint,texture2D(sprite,gl_PointCoord).a);}`,
      }),
    )
    this.cloud.frustumCulled = false
    scene.add(this.cloud)
  }

  scatter(
    point: T.Vector3,
    n: number,
    width: number,
    tint = 0x75fffe,
    scale = 0.284,
    lifetime = 0.64,
    rise = 0.74,
  ) {
    const c = new T.Color(tint)
    for (let i = 0; i < n; i++) {
      const a = this.rng() * tau,
        r = this.rng() * width
      const speed = new T.Vector3(Math.cos(a) * r, width * (this.rng() - 0.5 + rise), Math.sin(a) * r)
      const ttl = lifetime * (0.4 + this.rng() * 0.67)
      this.sparks[this.index] = {
        speed,
        pos: point.clone(),
        ttl,
        life: ttl,
        size: scale * (0.78 + this.rng()),
        tint: c,
      }
      this.index = (this.index + 1) % this.capacity
    }
  }
  ring(point: T.Vector3, width: number, span: number, tint = 0x61ffff) {
    const ring = new T.Mesh(
      this.ringGeo,
      new T.MeshBasicMaterial({
        color: tint,
        transparent: true,
        opacity: 0.74,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.copy(point)
    this.scene.add(ring)
    this.waves.push({ ring, timer: 0, span, width, y: point.y })
  }
  bolt(point: T.Vector3, end: T.Vector3, onHit: () => void, arrow = false) {
    const main = arrow ? this.arrow.clone() : new T.Sprite(this.surgeMat)
    main.scale.setScalar(arrow ? 1 : 2.68)
    main.position.copy(point)
    if (arrow) main.lookAt(end)
    this.scene.add(main)
    this.surges.push({
      point,
      end,
      age: 0,
      main,
      arrow,
      span: clamp(point.distanceTo(end) / (arrow ? 58 : 46), 0.14, 0.65),
      onHit,
    })
  }
  tick(dt: number, t: number, p: T.Vector3, active: boolean[]) {
    this.shrines.forEach((s, i) => {
      s.material.opacity = 0.75 + Math.sin(3 * t) * 0.23
      s.material.color.setHex(active[i] ? 0x65bffd : 0xffc047)
      if (s.position.distanceToSquared(p) < 310 && this.rng() < 0.48)
        this.scatter(s.position, 2, 1.47, active[i] ? 0xaaffff : 0xffdb71, 0.069, 1.6, 1.73)
    })
    this.fire.forEach(({ point, flame, sun, smoke }) => {
      const near = point.distanceToSquared(p) < 6000
      flame.visible = sun.visible = near
      if (near) {
        sun.material.opacity = 0.76 + this.rng() * 0.24
        flame.scale.set(0.89, 1.48 + this.rng() * 0.46, 1)
        this.scatter(point, 2, 1.19, 0xff6e10, 0.31, 0.52, 0.94)
      }
      smoke.forEach((s, i) => {
        s.visible = near
        if (!near) return
        const a = (i * 0.1 + t * 0.105) % 1
        s.position.set(
          point.x - a * 4 + Math.sin(i * 44 + a * 6) * a,
          point.y + 1 + 13 * a,
          point.z + Math.cos(a * 12 + i) * a,
        )
        s.scale.setScalar(1.7 + 8.4 * a)
        s.material.opacity = 0.51 * (1 - a)
        s.material.rotation = i + a
      })
    })
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i]
      const a = clamp((w.timer += dt) / w.span)
      w.ring.position.y = w.y + 0.214 * Math.sin(Math.PI * a)
      w.ring.scale.setScalar(Math.max(0.002, a * (2 - a) * w.width))
      w.ring.material.opacity = 0.94 * (1 - a)
      if (a >= 1) {
        this.scene.remove(w.ring)
        w.ring.material.dispose()
        this.waves.splice(i, 1)
      }
    }
    for (let i = this.surges.length - 1; i >= 0; i--) {
      const b = this.surges[i]
      const a = clamp((b.age += dt) / b.span)
      b.main.position.lerpVectors(b.point, b.end, a)
      b.main.position.y += b.arrow ? .5*9.81*b.span*b.span*a*(1-a) : Math.sin(a * Math.PI) * 0.38
      if(b.arrow){const tangent=b.end.clone().sub(b.point);tangent.y+=.5*9.81*b.span*b.span*(1-2*a);b.main.lookAt(tangent.add(b.main.position))}
      if (!b.arrow) this.scatter(b.main.position, 5, 1.63, 0x63ffff, 0.22, 0.36, 0.083)
      if (a >= 1) {
        this.scene.remove(b.main)
        this.surges.splice(i, 1)
        b.onHit()
      }
    }
    const { position, color, radius } = this.buffer.attributes
    let count = 0
    for (const s of this.sparks) {
      if (s.life <= 0) continue
      s.life -= dt
      s.pos.addScaledVector(s.speed, dt)
      s.speed.y -= dt * 4.89
      const a = clamp(s.life / s.ttl)
      position.setXYZ(count, s.pos.x, s.pos.y, s.pos.z)
      color.setXYZ(count, s.tint.r * a, s.tint.g * a, s.tint.b * a)
      radius.setX(count, s.size * mix(0.05, 1, a))
      count++
    }
    this.buffer.setDrawRange(0, count)
    position.needsUpdate = color.needsUpdate = radius.needsUpdate = true
  }
}

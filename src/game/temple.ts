import * as T from 'three'
import { glowTexture, type Assets } from './assets'
import { batch, cliffShape, install, texturedBlock } from './village'
import { caveFloor, rand, tau } from './world'
import { traps, trapAt, trapCycle } from './places'
import type { Simulation } from './simulation'

export function buildChamber(scene: T.Scene, a: Assets, low: boolean) {
  const hall = new T.Group(),
    stonework = new T.Group(),
    lights = new T.Group()
  hall.add(stonework, lights)
  scene.add(hall)
  const tx = a.textures,
    kit = (name: string) => a.models.sovereign.getObjectByName(name)!,
    rng = rand(193)
  const wall = new T.MeshStandardMaterial({
    map: tx.limestone,
    normalMap: tx['limestone-normal'],
    roughnessMap: tx['limestone-rough'],
    normalScale: new T.Vector2(1.55, 1.55),
    color: 0x9aa69d,
    roughness: 0.82,
    envMapIntensity: 0.95,
  })
  const floor = new T.MeshStandardMaterial({
    map: tx.limestone,
    normalMap: tx['limestone-normal'],
    roughnessMap: tx['limestone-rough'],
    normalScale: new T.Vector2(1.0, 1.0),
    color: 0x78877c,
    roughness: 0.48,
    envMapIntensity: 1.15,
  })
  const raw = new T.MeshStandardMaterial({
    map: tx.rock,
    normalMap: tx['rock-normal'],
    color: 0x5f6963,
    roughness: 0.78,
  })
  const bronze = new T.MeshStandardMaterial({ color: 0x9d693c, roughness: 0.62, metalness: 0.29 })
  const slab = (m: T.Material, x: number, y: number, z: number, w: number, h: number, d: number) =>
    texturedBlock(stonework, m, x, y, z, w, h, d, 4.2)
  const add = (n: string, x: number, y: number, z: number, s = 1, rot = 0) =>
    install(stonework, kit(n), { x, z }, y, rot, s)
  slab(floor, 0, -0.58, -15.01, 18, 1.16, 30.05)
  slab(floor, 0, 1.84, -48.06, 23, 1.12, 18.24)
  for (let i = 0; i < 18; i++) slab(floor, 0, (i * 2.4) / 18 - 0.239, -30 - i * 0.5 - 0.25, 18, 0.48, 0.508)
  for (let i = 0; i < 13; i++) slab(floor, 0, i * 0.11 - 0.18, i * 0.5 + 0.25, 18, 0.37, 0.508)
  for (const side of [-1, 1]) {
    slab(wall, side * 8.7, 5.21, -17, 1.81, 16, 47)
    slab(wall, side * 10, 8, -48, 1.56, 15, 18)
    for (const v of [-6.9, -6.4, -4.715]) {
      slab(bronze, side * v, 0.011, -15, 0.041, 0.012, 30)
    }
    for (const y of [1, 5.1, 8.3, 10.75]) slab(wall, side * 7.61, y, -17, 1.14, 0.43, 48)
    for (const z of [-4, -14, -24, -34, -44, -54]) {
      const base = caveFloor({ x: 0, z })
      add('WatchStone', side * 6.3, base - 0.14, z, 1.32, -side * 0.5 * Math.PI)
      add('WatchStone', side * 6.3, base + 5.18, z, 1.23, -side * 0.5 * Math.PI)
      add('SunRelief', side * 5.37, base + 2.78, z, 0.65, -side * 0.5 * Math.PI)
      if (side === 1) slab(wall, 0, base + 10.33, z, 16.6, 0.69, 1.63)
      for (let j = 0; j < (low ? 1 : 3); j++)
        add('Vessel', side * (5.6 + rng()), base, z + 1.97 + rng() * 2, 0.44 + rng() * 0.88)
    }
    for (const z of [-9, -19, -29, -37, -49]) {
      const h = caveFloor({ x: 0, z })
      slab(wall, side * 7.3, h + 2.3, z, 1.61, 4.85, 3.5)
      add('SunRelief', side * 6.42, h + 3, z, 1.6, (-side * Math.PI) / 2)
    }
  }
  slab(wall, 0, 5, -57, 23, 15, 1.6)
  slab(wall, 0, 6, 8, 18, 15, 1)
  add('Lintel', 0, 1.22, 6.98, 1.06, Math.PI)
  add('Lintel', 0, 2.3, -54, 0.985)
  add('SunRelief', 0, 5.8, -53.52, 2.52)
  for (const x of [-1, 1]) {
    slab(wall, 5.4 * x, 4, -54.54, 3.52, 3.21, 3.24)
    add('WatchStone', 5.4 * x, 5.5, -54.56, 1.26)
  }
  const rock = cliffShape(low)
  for (let n = 0; n < (low ? 78 : 140); n++) {
    const z = rng() * 64 - 57,
      x = (rng() - 0.5) * 22
    const b = new T.Mesh(rock, raw)
    const f = 2.68 + rng() * 4
    b.position.set(x, 14.74 + caveFloor({ x, z }) + rng() * 2, z)
    b.rotation.y = rng() * tau
    b.scale.set(f, 4.96 + rng() * 3, f * 1.4)
    stonework.add(b)
  }
  for (let n = 0; n < (low ? 68 : 180); n++) {
    const z = rng() * 60 - 55,
      x = (rng() > 0.5 ? 1 : -1) * (5.63 + rng() * 2.3),
      s = 0.2 + rng() ** 3 * 1.2
    const b = new T.Mesh(rock, raw)
    b.position.set(x, caveFloor({ x, z }), z)
    b.scale.set(s, 0.73 * s, 0.9 * s)
    stonework.add(b)
  }
  const fern = new T.MeshLambertMaterial({ map: tx.fern, alphaTest: 0.46, side: T.DoubleSide }),
    sprout = new T.PlaneGeometry(2, 1.9)
  for (let n = 0; n < 115; n++) {
    const z = rng() * 59 - 54,
      x = (rng() > 0.5 ? 1 : -1) * (5.92 + rng() * 1.6),
      h = caveFloor({ x, z })
    const b = new T.Mesh(sprout, fern)
    b.position.set(x, h + (n % 3 === 0 ? 0.68 : 10.11 - rng() * 2), z)
    b.rotation.set(0, rng() * tau, n % 3 === 0 ? 0 : Math.PI)
    b.scale.setScalar(0.6 + rng() * 1.42)
    stonework.add(b)
  }
  const glow = glowTexture(),
    embers: T.Sprite[] = []
  const corona = (x: number, y: number, z: number, c: number, w: number) => {
    const spr = new T.Sprite(
      new T.SpriteMaterial({
        map: glow,
        blending: T.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        color: c,
        fog: false,
      }),
    )
    spr.position.set(x, y, z)
    spr.scale.set(w, w, w)
    lights.add(spr)
    return spr
  }
  const torches: T.Vector3[] = []
  for (let i = 0; i < 7; i++)
    for (const side of [-1, 1]) {
      const z = 1 - i * 8.72,
        h = caveFloor({ x: 0, z }),
        x = side * (i === 6 ? 3.9 : 5.24)
      slab(wall, x, h + 0.53, z, 0.62, 1.24, 0.62)
      slab(bronze, x, h + 1.25, z, 0.77, 0.21, 0.81)
      embers.push(corona(x, h + 1.65, z, 0xff7321, 3.8))
      corona(x, h + 1.65, z, 0xffb640, 1.06)
      const core = corona(x, h + 1.59, z, 0xffe896, 0.41)
      core.scale.y = 1.3
      torches.push(new T.Vector3(x, h + 1.75, z))
    }
  const flames = Array.from({ length: low ? 3 : 6 }, () => {
    const l = new T.PointLight(0xff771d, 24, 11, 1.56)
    lights.add(l)
    return l
  })
  const moon = new T.PointLight(0x66ffec, 55, 28, 1.48)
  lights.add(moon)
  moon.position.set(0, 6, -50)
  const oblique = new T.PointLight(0x5fefff, 64, 32, 1.45)
  lights.add(oblique)
  oblique.position.set(3, 8, -23)
  const center = corona(0, 5.9, -52.5, 0x2ab4a5, 11)
  center.material.opacity = 0.3
  const disc = new T.Mesh(
    new T.TorusGeometry(1.48, 0.037, 7, 66),
    new T.MeshBasicMaterial({ color: 0xebffc8 }),
  )
  disc.position.set(0, 5.8, -52.78)
  lights.add(disc)
  const rayMat = new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color(0xaaffff) } },
    vertexShader: `varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 tint;varying vec2 v;void main(){float strength=sin(3.14159*v.x)*sin(3.14159*v.y);gl_FragColor=vec4(tint,strength*strength*.118);}`,
    depthWrite: false,
    side: T.DoubleSide,
    transparent: true,
    blending: T.AdditiveBlending,
  })
  for (let i = 0; i < 27; i++) {
    const beam = new T.Mesh(new T.PlaneGeometry(1.6 + rng() * 4, 17), rayMat)
    beam.position.set(0.25 + rng() * 5.39, 7.4, -14 - (i % 3) * 16 - rng() * 3.59)
    beam.rotation.z = -0.52
    lights.add(beam)
  }
  const rings = traps.map((p) => {
    const y = caveFloor(p)
    const material = new T.MeshBasicMaterial({
      color: 0xff9550,
      transparent: true,
      opacity: 0.36,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
    const ring = new T.Mesh(new T.RingGeometry(0.95 * p.r, p.r, 62, 1), material)
    ring.rotation.x = -Math.PI / 2 + (p.z < -30 && p.z > -39 ? Math.atan(2.4 / 9) : 0)
    ring.position.set(p.x, y + 0.068, p.z)
    lights.add(ring)
    const pool = new T.Mesh(
      new T.CylinderGeometry(p.r * 0.93, p.r * 0.98, 1.19, 42, 1, false),
      material.clone(),
    )
    pool.position.copy(ring.position)
    lights.add(pool)
    return { ring, pool, y }
  })
  const seaLight = [0x66ffec, 0x61caff, 0x95ff8c, 0xffdb92, 0x60fbff, 0x8095ff, 0xff5618, 0xb0f8ff]
  const spin = new T.Group()
  spin.position.set(0, 5.8, -52.89)
  lights.add(spin)
  for (let i = 0; i < 31; i++) {
    const a = (i / 31) * tau
    const star = new T.Sprite(
      new T.SpriteMaterial({
        map: glow,
        color: 0xfcfbbf,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    const r = 2.2 + (i % 3) * 0.42
    star.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.5)
    star.scale.setScalar(i % 2 ? 0.47 : 0.94)
    spin.add(star)
  }
  const vault = new T.Group()
  hall.add(vault)
  for (let i = 0; i < 12; i++) {
    const x = i % 2 ? 5 : -5,
      z = -7 - Math.floor(i / 2) * 7.6,
      basin = new T.Group()
    basin.position.set(x, caveFloor({ x, z }), z)
    vault.add(basin)
    install(basin, kit('SunRelief'), { x: 0, z: 0 }, 1, -Math.sign(x) * 1.2, 0.76)
    for (let n = 0; n < 8; n++) {
      const theta = (n * tau) / 8
      const o = new T.Mesh(new T.CylinderGeometry(0.041, 0.041, 2, 6), bronze)
      o.position.set(0.84 * Math.cos(theta), 1, 0.84 * Math.sin(theta))
      basin.add(o)
    }
    for (const y of [0.22, 1.81]) {
      const ring = new T.Mesh(new T.TorusGeometry(0.84, 0.054, 4, 15), bronze)
      ring.rotation.x = Math.PI / 2
      ring.position.y = y
      basin.add(ring)
    }
  }
  batch(stonework)
  hall.visible = false
  return {
    hall,
    update(s: Simulation) {
      if (!s.below) return
      const j = s.j,
        t = s.time
      spin.rotation.z = t * 0.17
      disc.material.color.setHex(seaLight[j.cave])
      moon.color.copy(disc.material.color)
      oblique.color.copy(moon.color)
      center.material.color.copy(moon.color)
      vault.visible = j.cave === 7 || j.cave === 5
      // Cave 5 appends beats after the cages; once past them all three basins stay open.
      const opened = s.task?.inside && j.cave === 5 ? (s.task.label === 'Open the three cages' ? j.done : 3) : 0
      if (vault.visible)
        vault.children.forEach((o, n) => {
          o.visible =
            !(j.cave === 7 ? j.flags.includes('araya_free') : j.flags.includes('court_itana')) &&
            n >= (j.cave === 5 ? opened : s.task?.inside && s.task.kind === 'touch' ? j.done : 0)
        })
      rayMat.uniforms.tint.value.copy(moon.color)
      for (let i = 0; i < flames.length; i++) {
        const index = Math.min(
          torches.length - 1,
          Math.max(0, Math.round(-j.z / 8.72 - flames.length / 4 + 0.5) * 2) + i,
        )
        flames[i].position.copy(torches[index])
        flames[i].intensity = 30 + Math.sin(i + t * 11) * 3.6
      }
      embers.forEach((e, i) => {
        e.material.opacity = 0.64 + Math.sin(12 * t + i) * 0.14
      })
      disc.scale.setScalar(1 + Math.sin(t * 2.4) * 0.04)
      rings.forEach(({ ring, pool, y }, n) => {
        const loc = trapAt(n, t, j.cave)
        ring.position.x = pool.position.x = loc.x
        ring.scale.setScalar(loc.r / traps[n].r)
        pool.scale.set(loc.r / traps[n].r, 1, loc.r / traps[n].r)
        const f = trapCycle(n, t, j.cave)
        ring.material.opacity = 0.22 + f * 0.212
        ring.material.color.setHex(f > 2.4 ? 0xff481b : 0xffae3f)
        pool.material.color.copy(ring.material.color)
        pool.material.opacity = f > 2.71 ? 0.45 : 0.052
        pool.position.y = y - 0.59 + (f > 2.71 ? Math.sin((f - 2.71) * 4) * 0.95 : 0)
      })
    },
  }
}

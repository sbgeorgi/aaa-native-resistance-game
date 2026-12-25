import * as T from 'three'
import { type Barrier, type Pulse, type Simulation } from './simulation'
import { clamp, dist, ground, rand, step, tau } from './world'
import { campfire } from './places'
import { glowTexture, smokeTexture } from './assets'
import { DOLPHIN_SPRAY } from './dolphin-pod'
import type { Zone } from './zones'
import { flight, rubble, type ScarEvent, type Shard } from './scars'
import { changes, deckAt, deepest, type Part } from './solids'

type Trail = {
  mesh: T.Mesh | T.Sprite
  age: number
  span: number
  radius: number
  end?: T.Vector3
  start: T.Vector3
  style: string
  angle: number
  tilt: number
  // An arrow that ends on the ground: where it lands (floor height) it stays, stuck
  arrow?: number
  loose?: boolean // a shot not yet traced through the solids
  struck?: boolean // it ends in one
  // Slash shape: across-arc scale (negative mirrors the sweep), roll and yaw sweep
  sy?: number
  roll?: number
  sweep?: number
  yaw?: number
}

// Slash ribbon per zone, read from the chase camera behind the swinger (tools/slash-shape-check.cjs projects them):
// [tilt from flat, across-arc scale (sign flips the sweep), roll, yaw sweep, height offset, yaw from facing]
const SLASH_SHAPE: Record<Zone, [number, number, number, number, number, number]> = {
  top: [Math.PI / 2, -1, 0, 0, 0.18, 0.97], // tall vertical arc right of centre, falling
  right: [-0.3, 1, 0, 0.6, 0.15, Math.PI / 2], // high right down to low left
  left: [0.3, -1, 0, -0.6, 0.15, Math.PI / 2], // high left down to low right
  low: [0.06, 1, 0, 0.5, -0.62, Math.PI / 2], // flat across the shins
  thrust: [0.5, 0.18, 0, 0, 0.08, Math.PI / 2], // short spike straight ahead
}

// Tapered crescent weapon-slash smear ribbon for crisp AAA melee readability
function makeSlashRibbon() {
  const segs = 22
  const arc = 2.65
  const pos: number[] = []
  const uvs: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= segs; i++) {
    const t = i / segs
    const a = -arc * 0.5 + t * arc
    const width = Math.sin(t * Math.PI) * 0.42
    const rOut = 1.02 + Math.sin(t * Math.PI) * 0.08
    const rIn = rOut - width
    pos.push(Math.cos(a) * rIn, Math.sin(a) * rIn, 0)
    pos.push(Math.cos(a) * rOut, Math.sin(a) * rOut, 0)
    uvs.push(t, 0, t, 1)
    if (i > 0) {
      const b = i * 2
      idx.push(b - 2, b - 1, b, b, b - 1, b + 1)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  return g
}

function makeSlashMaterial(color: number) {
  return new T.ShaderMaterial({
    uniforms: { uColor: { value: new T.Color(color) }, uProgress: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uProgress; varying vec2 vUv;
      void main() {
        float head = smoothstep(uProgress - 0.55, uProgress, vUv.x) * (1.0 - smoothstep(uProgress, uProgress + 0.12, vUv.x));
        float edge = pow(max(vUv.y, 0.0), 1.55); // interpolated uv.y can dip below 0 at ribbon edges: pow(<0) = NaN
        float core = smoothstep(0.72, 0.98, vUv.y);
        float fade = sin(clamp(uProgress, 0.0, 1.0) * 3.14159);
        vec3 col = mix(uColor, vec3(1.4, 1.35, 1.25), core * 0.72);
        float alpha = (edge * 0.85 + core * 0.55) * head * fade;
        gl_FragColor = vec4(col * 1.45, alpha);
      }`,
  })
}

export function makeFX(scene: T.Scene, low: boolean) {
  // Layer 1: Additive HDR sparks, embers, sun-motes, fireflies, spray glints
  const size = low ? 900 : 3400,
    pos = new Float32Array(3 * size),
    colors = new Float32Array(3 * size),
    vel = new Float32Array(3 * size),
    age = new Float32Array(size),
    time = new Float32Array(size),
    mass = new Float32Array(size),
    floor = new Float32Array(size).fill(-1000) // height of the ground a spark was thrown from; it lands there instead of falling through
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
      size: 0.135,
      map,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  )
  cloud.frustumCulled = false
  scene.add(cloud)

  // Layer 2: Soft alpha-blended dust puffs, footstep sand, hearth smoke, cannon smoke, sea mist
  const sSize = low ? 220 : 720,
    sPos = new Float32Array(3 * sSize),
    sCol = new Float32Array(3 * sSize),
    sVel = new Float32Array(3 * sSize),
    sAge = new Float32Array(sSize),
    sSpan = new Float32Array(sSize)
  sPos.fill(-1000)
  let sk = 0
  const sGeo = new T.BufferGeometry(),
    sMap = smokeTexture()
  sGeo.setAttribute('position', new T.BufferAttribute(sPos, 3))
  sGeo.setAttribute('color', new T.BufferAttribute(sCol, 3))
  const puffs = new T.Points(
    sGeo,
    new T.PointsMaterial({
      vertexColors: true,
      size: 0.85,
      map: sMap,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  )
  puffs.frustumCulled = false
  scene.add(puffs)

  // Layer 3: Big slow puffs, each with its own size and fade, for what must read from a ship's camera 25 m back:
  // powder smoke that hangs and drifts downwind, the column a ball throws up from the sea
  const bSize = low ? 80 : 280,
    bPos = new Float32Array(3 * bSize),
    bCol = new Float32Array(4 * bSize),
    bVel = new Float32Array(3 * bSize),
    bDim = new Float32Array(bSize), // metres across
    bAge = new Float32Array(bSize),
    bSpan = new Float32Array(bSize),
    bFloor = new Float32Array(bSize), // falling water ends here: just under the sea where it rose, which a swell lifts or drops by metres
    bLaw = new Float32Array(4 * bSize) // growth m/s, gravity (0: smoke, it eases onto the wind), drag, opacity
  bPos.fill(-1000)
  let bk = 0,
    shade = 1 // night: smoke and spray are lit by the sky, not by themselves
  const bGeo = new T.BufferGeometry(),
    bMat = new T.PointsMaterial({ vertexColors: true, size: 1, map: sMap, transparent: true, depthWrite: false, sizeAttenuation: true })
  bGeo.setAttribute('position', new T.BufferAttribute(bPos, 3))
  bGeo.setAttribute('color', new T.BufferAttribute(bCol, 4)) // four numbers: three.js reads the fourth as opacity
  bGeo.setAttribute('psize', new T.BufferAttribute(bDim, 1))
  bMat.onBeforeCompile = (shader, gl) => {
    T.PointsMaterial.prototype.onBeforeCompile.call(bMat, shader, gl) // the drawn-size factor, upscale.ts
    shader.vertexShader = 'attribute float psize;\n' + shader.vertexShader.replace('gl_PointSize = size;', 'gl_PointSize = size * psize;')
  }
  const big = new T.Points(bGeo, bMat)
  big.frustumCulled = false
  scene.add(big)

  const trails: Trail[] = [],
    circle = new T.TorusGeometry(1, 0.018, 8, 64),
    slash = makeSlashRibbon(),
    shot = new T.SphereGeometry(0.16, 12, 10)
  const random = rand(1931)
  let slashFlip = 1,
    thrownFrom = -1000,
    clock = 0,
    fadeAt = 0

  const at = { x: 0, z: 0 }, was = { x: 0, z: 0 }, SPARK = { r: 0.03, tall: 0.03 }
  // The parts round one square metre, kept for all the sparks over it; looked up again after half a second or when the list changes
  const spots = new Map<number, Part[]>(), mid = { x: 0, z: 0 }
  let spotsOf: Barrier[] | null = null, spotsCount = 0, spotsTurn = 0, spotsAt = 0
  const spot = (s: Simulation, x: number, z: number) => {
    if (s.barriers !== spotsOf || s.barriers.length !== spotsCount || changes.n !== spotsTurn || clock - spotsAt > 0.5 || clock < spotsAt) {
      spots.clear()
      spotsOf = s.barriers
      spotsCount = s.barriers.length
      spotsTurn = changes.n
      spotsAt = clock
    }
    mid.x = Math.round(x)
    mid.z = Math.round(z)
    const key = mid.x * 65536 + mid.z
    let list = spots.get(key)
    if (!list) {
      spots.set(key, (list = []))
      for (const o of s.near(mid)) if (Math.hypot(o.x - mid.x, o.z - mid.z) < Math.hypot(o.w, o.d) + o.round + 0.75) list.push(o) // 0.75: half the square's diagonal and the spark
    }
    return list
  }
  // What a hit spark lands on is what carries things where it is now; it comes back off a wall instead of passing into it
  const footed = (s: Simulation, i: number, dt: number) => {
    at.x = pos[i * 3]
    at.z = pos[i * 3 + 2]
    const bed = s.floor(at)
    if (bed < -0.3) return // over water: the height it was thrown from
    const y = pos[i * 3 + 1]
    let list = spot(s, at.x, at.z), ground = bed
    if (deepest(list, at.x, at.z, y, SPARK) > 0) {
      was.x = at.x - vel[i * 3] * dt
      was.z = at.z - vel[i * 3 + 2] * dt
      if (deepest(spot(s, was.x, was.z), was.x, was.z, y, SPARK) <= 0) {
        pos[i * 3] = at.x = was.x
        pos[i * 3 + 2] = at.z = was.z
        vel[i * 3] *= -0.4
        vel[i * 3 + 2] *= -0.4
        list = spot(s, was.x, was.z)
        ground = s.floor(at)
      }
    }
    floor[i] = Math.max(ground, deckAt(list, at.x, at.z, y)) // what footing() says, with the parts already in hand
  }
  // A shot is aimed at the ground its target stands on, and ends on the first thing in its way
  const halt = (s: Simulation, q: Trail) => {
    const a = q.start, b = q.end!
    at.x = b.x
    at.z = b.z
    if (s.floor(at) > -0.3) {
      const foot = s.footing(at, b.y)
      b.y = foot + 0.89
      if (q.arrow !== undefined) q.arrow = foot
    }
    const t = flight(s, a.x, a.y, a.z, b.x, b.y, b.z, 0.72)
    if (t >= 1) return
    b.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + Math.sin(Math.PI * t) * 0.72, a.z + (b.z - a.z) * t)
    q.span = Math.max(0.03, q.span * t)
    q.struck = true
  }

  const spark = (
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    duration: number, col: T.Color, gravity: number,
  ) => {
    pos.set([x, y, z], k * 3)
    vel.set([vx, vy, vz], k * 3)
    colors.set([col.r, col.g, col.b], k * 3)
    age[k] = time[k] = duration
    mass[k] = gravity
    floor[k] = gravity > 6 ? thrownFrom : -1000 // only hit sparks (gravity 7+) settle; embers, rain and spray are not stopped
    k = (k + 1) % size
  }

  const puff = (
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    duration: number, col: T.Color,
  ) => {
    sPos.set([x, y, z], sk * 3)
    sVel.set([vx, vy, vz], sk * 3)
    sCol.set([col.r, col.g, col.b], sk * 3)
    sAge[sk] = sSpan[sk] = duration
    sk = (sk + 1) % sSize
  }

  const bigPuff = (
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    duration: number, col: T.Color, opacity: number,
    dim: number, grow: number, gravity: number, drag: number,
  ) => {
    bPos.set([x, y, z], bk * 3)
    bVel.set([vx, vy, vz], bk * 3)
    bCol.set([col.r * shade, col.g * shade, col.b * shade, opacity], bk * 4)
    bLaw.set([grow, gravity, drag, opacity], bk * 4)
    bDim[bk] = dim
    bAge[bk] = bSpan[bk] = duration
    bFloor[bk] = y - 0.8
    bk = (bk + 1) % bSize
  }

  const sandPuff = new T.Color(0xd2bfa0),
    smokeCol = new T.Color(0x8a857e),
    powder = new T.Color(0xd6d1c7),
    mistCol = new T.Color(0xdff4f6),
    emberCol = new T.Color(0xff8a2b),
    fireflyCol = new T.Color(0xd8ff6e)

  // Marks that stay: a ring buffer of ground decals (prints, stains, scorch) and arrows stuck in the ground
  const DECALS = low ? 32 : 128,
    ARROWS = low ? 8 : 24
  const dGeo = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    dFade = new T.InstancedBufferAttribute(new Float32Array(DECALS), 1),
    dKind = new T.InstancedBufferAttribute(new Float32Array(DECALS), 1),
    dBorn = new Float32Array(DECALS),
    dLife = new Float32Array(DECALS)
  dGeo.setAttribute('aFade', dFade)
  dGeo.setAttribute('aKind', dKind)
  const dMat = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  dMat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float aFade; attribute float aKind; varying float vFade; varying float vKind; varying vec2 vQ;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade; vKind = aKind; vQ = uv;')
    shader.fragmentShader = 'varying float vFade; varying float vKind; varying vec2 vQ;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 e = (vQ - .5) * 2.;
      float r = length(e);
      // a bare footprint: round heel, narrow arch, wide ball, toe pad; the toe points along the travel direction (uv v)
      float heel = length(vec2(e.x / .5, (e.y + .62) / .36)), ball = length(vec2(e.x / .78, (e.y - .12) / .5)), toe = length(vec2((e.x - .16) / .34, (e.y - .86) / .2));
      float foot = max(max(smoothstep(1., .72, heel), smoothstep(1., .72, ball)), smoothstep(1., .72, toe)) * (.8 + .2 * smoothstep(.2, 1., r));
      float m = vKind < .5 ? foot : vKind < 1.5 ? smoothstep(1., .25, r) * (.72 + .28 * sin(vQ.x * 23. + vQ.y * 17.)) : smoothstep(1., .3, r + .09 * sin(atan(e.y, e.x) * 5. + 1.3) + .05 * sin(atan(e.y, e.x) * 11.)) * .62;
      diffuseColor.a *= m * vFade;`)
  }
  dMat.customProgramCacheKey = () => 'tideborn-marks-2'
  const decals = new T.InstancedMesh(dGeo, dMat, DECALS),
    mark = new T.Object3D(),
    markColor = new T.Color()
  decals.count = 1 // slot 0 is drawn invisible (fade 0) from the start so the decal shader compiles before the first kill
  decals.frustumCulled = false
  scene.add(decals)
  let dNext = 0
  const stamp = (x: number, y: number, z: number, yaw: number, sx: number, sz: number, kind: number, color: number, life: number) => {
    const i = dNext
    dNext = (dNext + 1) % DECALS
    decals.count = Math.max(decals.count, i + 1)
    mark.position.set(x, y + 0.13, z) // above the court slabs (+0.087 over the ground), still flat to the eye on sand
    mark.rotation.set(0, -yaw, 0)
    mark.scale.set(sx, 1, sz)
    mark.updateMatrix()
    decals.setMatrixAt(i, mark.matrix)
    decals.setColorAt(i, markColor.set(color))
    dKind.array[i] = kind
    dBorn[i] = clock
    dLife[i] = life
    dFade.array[i] = 1
    decals.instanceMatrix.needsUpdate = true
    if (decals.instanceColor) decals.instanceColor.needsUpdate = true
    dKind.needsUpdate = dFade.needsUpdate = true
  }
  const arrowMesh = new T.InstancedMesh(new T.BoxGeometry(0.025, 0.025, 0.9), new T.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.9 }), ARROWS),
    stuck: { at: T.Vector3; quat: T.Quaternion; born: number }[] = []
  arrowMesh.count = 0
  arrowMesh.frustumCulled = false
  scene.add(arrowMesh)
  const stick = (from: T.Vector3, to: T.Vector3, floorY?: number) => {
    const aim = new T.Object3D()
    if (floorY === undefined) { // in a wall: the point went in and the shaft stands out the way it came
      aim.position.copy(to).sub(from).normalize().multiplyScalar(-0.3).add(to)
      aim.lookAt(to)
    } else {
      aim.position.set(to.x, floorY + 0.12, to.z)
      aim.lookAt(to.x + (to.x - from.x), floorY - 0.5, to.z + (to.z - from.z)) // in at a downward slant
    }
    if (stuck.length >= ARROWS) stuck.shift()
    stuck.push({ at: aim.position.clone(), quat: aim.quaternion.clone(), born: clock })
  }
  const unit = new T.Vector3(1, 1, 1)
  let footLeft = false

  // Rubble that stays: sherds, splinters and fronds (256, 64 on phones, oldest replaced) and dark ground stains (desktop only)
  const SHARDS = low ? 64 : 256, SOOT = low ? 0 : 64
  const shardMesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.MeshStandardMaterial({ roughness: 0.85, flatShading: true }), SHARDS),
    sootMesh = SOOT ? new T.InstancedMesh(new T.CircleGeometry(1, 12).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x1c1712, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), SOOT) : null
  shardMesh.count = 0
  shardMesh.frustumCulled = false
  scene.add(shardMesh)
  if (sootMesh) { sootMesh.count = 0; sootMesh.frustumCulled = false; scene.add(sootMesh) }
  let shardAt = 0, sootAt = 0
  const piece = new T.Object3D(), unlaid: { ev: ScarEvent; from: number; shards: Shard[] }[] = []
  const rest = (i: number, q: Shard, x: number, y: number, z: number) => {
    piece.position.set(x, y + q.sy * 0.5, z)
    piece.rotation.set(0, q.yaw, 0)
    piece.scale.set(q.sx, q.sy, q.sz)
    piece.updateMatrix()
    shardMesh.setMatrixAt(i, piece.matrix)
  }
  // Rubble comes to rest on what carries it and outside what stands, once the solids of its island are the ones in hand
  const settle = (s: Simulation) => {
    for (let n = unlaid.length - 1; n >= 0; n--) {
      const { ev, from, shards } = unlaid[n]
      if (ev.island !== s.islandId || !s.barriers.length) continue
      unlaid.splice(n, 1)
      shards.forEach((q, k) => {
        if (shardAt - from - k > SHARDS) return // its place holds newer rubble
        const p = { x: ev.x + q.dx, z: ev.z + q.dz }
        s.confine(p, undefined, s.floor(p), { r: Math.max(q.sx, q.sz) / 2, tall: 0.1 })
        rest((from + k) % SHARDS, q, p.x, s.footing(p, s.floor(p)), p.z)
      })
      shardMesh.instanceMatrix.needsUpdate = true
    }
  }
  const debris = (ev: ScarEvent) => {
    const { shards, soot } = rubble(ev), o = new T.Object3D(), tint = new T.Color()
    unlaid.push({ ev, from: shardAt, shards })
    if (unlaid.length > 64) unlaid.shift()
    for (const s of shards) {
      const x = ev.x + s.dx, z = ev.z + s.dz, i = shardAt++ % SHARDS
      rest(i, s, x, ground({ x, z }), z)
      shardMesh.setColorAt(i, tint.set(s.color))
    }
    shardMesh.count = Math.min(SHARDS, shardAt)
    shardMesh.instanceMatrix.needsUpdate = true
    if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true
    if (soot && sootMesh) {
      o.position.set(ev.x, ev.y + 0.05, ev.z)
      o.rotation.set(0, ev.id, 0)
      o.scale.set(soot, 1, soot)
      o.updateMatrix()
      sootMesh.setMatrixAt(sootAt++ % SOOT, o.matrix)
      sootMesh.count = Math.min(SOOT, sootAt)
      sootMesh.instanceMatrix.needsUpdate = true
    }
  }

  const pulse = (e: Pulse) => {
    const { p, y, kind, color, angle, radius, zone } = e,
      origin = new T.Vector3(p.x, y + 0.98, p.z),
      ranged = kind === 'shot',
      arc = kind === 'slash',
      rain = kind === 'storm',
      tint = new T.Color(color)
    // a dolphin leaving or entering the water: drops drawn out along their flight, a faint low mist going in; radius 0 is a fin,
    // whose foam the sea draws
    if (color === DOLPHIN_SPRAY) {
      if (!radius) return
      const size = Math.sqrt(radius), fx = Math.sin(angle) * 6, fz = -Math.cos(angle) * 6 // the water goes on with the animal
      for (let i = 0; i < (low ? 12 : 26) * radius; i++) {
        const a = random() * tau, out = random() * 1.8, on = 0.2 + random() * 0.8, life = 0.3 + random() * 0.5
        const x = p.x + (random() - 0.5) * 0.6, z = p.z + (random() - 0.5) * 0.6
        const vx = fx * on + Math.cos(a) * out, vy = (1.8 + random() * 4) * size, vz = fz * on + Math.sin(a) * out
        for (let t = 0; t < 0.05; t += 0.018) spark(x - vx * t, y + 0.2 - vy * t, z - vz * t, vx, vy, vz, life, tint, 9)
        if (i % 4 === 0) bigPuff(x, y + 0.1, z, vx, vy * 0.85, vz, life, mistCol, 0.85, 0.14 + random() * 0.16 * size, 0.1, 9, 0.3)
      }
      if (e.entry) for (let i = 0; i < 2; i++)
        bigPuff(p.x + fx * i * 0.08, y, p.z + fz * i * 0.08, fx * 0.2, 0.5, fz * 0.2, 0.35 + random() * 0.2, mistCol, 0.35, 0.9 * size, 1.4, 3, 1)
      return
    }

    if (kind === 'scuff') { // no ring, no glow: earth and only earth
      for (let i = 0; i < 2 + radius * 4; i++) {
        const a = e.angle + (random() - 0.5) * 1.3, v = radius * (0.8 + random() * 2.2)
        bigPuff(p.x + (random() - 0.5) * 0.4, y + 0.12, p.z + (random() - 0.5) * 0.4, Math.sin(a) * v, 0.3 + random() * 0.7 * radius, -Math.cos(a) * v, 0.5 + random() * 0.5, sandPuff, 0.75, 0.8 + random() * 0.6 * radius, 1.2, 0.5, 2.6)
      }
      return
    }
    if (kind === 'print') {
      // alternate left and right foot, set a little to either side of the line of travel
      const side = (footLeft = !footLeft) ? -1 : 1
      stamp(p.x + Math.cos(angle) * 0.13 * side, y, p.z + Math.sin(angle) * 0.13 * side, angle, 0.14, 0.3, 0, 0x4a3f33, 25)
      return
    }
    if (kind === 'stain') {
      if (y > -0.2) stamp(p.x, y, p.z, random() * tau, 1.4 + random() * 0.5, 1.15 + random() * 0.5, 1, 0x230b08, 60)
      return
    }
    if (kind === 'strike') {
      for (let i = 0; i < (low ? 2 : 2 + radius * 4); i++)
        bigPuff(p.x, y + 0.95, p.z, (random() - 0.5) * 3, 0.8 + random() * 1.6, (random() - 0.5) * 3, 1.3 + random() * 0.8, smokeCol, 0.5, 1.6 + radius * 1.6, 0.9, 0, 2)
      for (let i = 0; i < 24; i++) spark(p.x, y + 0.95, p.z, (random() - 0.5) * 10, random() * 7, (random() - 0.5) * 10, 0.3 + random() * 0.5, tint, 7)
      return
    }
    if (kind === 'gun') {
      const fx = Math.sin(angle), fz = -Math.cos(angle), my = y + 0.95
      const flash = new T.Sprite(new T.SpriteMaterial({ map, color, blending: T.AdditiveBlending, transparent: true, depthWrite: false }))
      flash.material.color.multiplyScalar(1.2) // just past white for the bloom; a broadside's six must not add up to a white wall
      flash.position.set(p.x + fx * 1.4, my, p.z + fz * 1.4)
      scene.add(flash)
      trails.push({ mesh: flash, age: 0, span: 0.18, start: flash.position.clone(), radius: Math.min(5, 10 * radius), style: 'ring', angle, tilt: 0 })
      // the smoke jets out along the barrel, stops within a few metres, then hangs, swells and drifts
      for (let i = 0; i < (low ? 2 : 5) * Math.min(1, radius); i++) {
        const v = (5 + random() * 15) * radius, along = (random() - 0.5) * 1.4
        bigPuff(p.x + fx * 0.4 - fz * along, my + (random() - 0.3) * 1.2, p.z + fz * 0.4 + fx * along, fx * v + (random() - 0.5) * 2.4, 0.3 + random() * 1.3, fz * v + (random() - 0.5) * 2.4, 3.2 + random() * 2.4, powder, 0.45, (3 + random() * 1.8) * radius, 1.3, 0, 2.4)
      }
      for (let i = 0; i < 14; i++) {
        const v = 6 + random() * 16
        spark(p.x, my, p.z, fx * v + (random() - 0.5) * 4, (random() - 0.3) * 4, fz * v + (random() - 0.5) * 4, 0.15 + random() * 0.3, tint, 3)
      }
      return
    }
    if (kind === 'splash') {
      // a column thrown up that falls back, a low skirt of mist that spreads, and droplets
      const sy = y + 0.35
      for (let i = 0; i < (low ? 4 : 11); i++) {
        const a = random() * tau, out = random() * 1.4
        bigPuff(p.x + Math.cos(a) * 0.3, sy + random() * 0.5, p.z + Math.sin(a) * 0.3, Math.cos(a) * out, 7 + random() * 7, Math.sin(a) * out, 2, mistCol, 0.8, 1.8 + random() * 1.6, 0.9, 13, 0.4)
      }
      for (let i = 0; i < (low ? 2 : 5); i++) {
        const a = random() * tau
        bigPuff(p.x, sy + 0.2, p.z, Math.cos(a) * 3, 0.3, Math.sin(a) * 3, 2 + random(), mistCol, 0.45, 2.6, 1, 0, 1.6)
      }
      for (let i = 0; i < 30; i++) {
        const a = random() * tau, out = random() * 3
        spark(p.x, sy, p.z, Math.cos(a) * out, 4 + random() * 8, Math.sin(a) * out, 0.5 + random() * 0.7, tint, 9)
      }
      return
    }
    thrownFrom = y > -0.2 ? y : -1000 // set after the early returns, reset at the end, so only this pulse's sparks use it
    if (kind === 'burst' && radius >= 2 && y > -0.2) stamp(p.x, y, p.z, 0, radius * 0.7, radius * 0.7, 2, 0x1c1814, 20)

    if (kind !== 'step' && kind !== 'spark' && kind !== 'hurt') {
      const mat = arc
        ? makeSlashMaterial(color)
        : new T.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.92,
            blending: T.AdditiveBlending,
            depthWrite: false,
          })
      const obj = new T.Mesh(arc ? slash : ranged ? shot : circle, mat)
      obj.position.copy(origin)
      if (!ranged && !arc) obj.position.y = y + 0.24
      const dest = e.dest ? new T.Vector3(e.dest.x, y + 0.89, e.dest.z) : undefined
      if (!ranged) obj.rotation.set(-Math.PI / 2, 0, 0)
      scene.add(obj)
      // A zoned slash draws its own arc: a vertical chop, flat cuts that sweep opposite ways, a ground-level sweep, a thrust streak
      const shape = arc && zone ? SLASH_SHAPE[zone] : null
      const tilt = shape ? shape[0] : arc ? (slashFlip *= -1) * (0.28 + random() * 0.24) : 0
      if (shape) obj.position.y += shape[4]
      trails.push({
        mesh: obj,
        age: 0,
        span: e.span ?? (ranged ? 0.28 : arc ? 0.26 : rain ? 1.8 : 0.68),
        start: origin,
        end: dest,
        radius: arc ? radius * 1.15 : radius,
        style: kind,
        angle,
        tilt,
        arrow: ranged && dest && radius <= 1 && color === 0xffac57 && y > -0.2 ? y : undefined, // a foe's arrow, not a gift or a cannon
        loose: ranged && !!dest,
        ...(shape && { sy: shape[1], roll: shape[2], sweep: shape[3], yaw: shape[5] }),
      })
    }

    // Soft smoke/dust puffs for physical grounded feel
    if (kind === 'step') {
      const wet = y < 0.22
      for (let i = 0; i < 2; i++) {
        puff(
          p.x + (random() - 0.5) * 0.25,
          y + 0.14,
          p.z + (random() - 0.5) * 0.25,
          (random() - 0.5) * 0.6,
          0.35 + random() * 0.45,
          (random() - 0.5) * 0.6,
          0.55 + random() * 0.35,
          wet ? mistCol : sandPuff,
        )
      }
    } else if (kind === 'shot' || kind === 'burst') {
      const cn = kind === 'burst' ? 10 : 5
      for (let i = 0; i < cn; i++) {
        const a = random() * tau
        puff(p.x, y + 0.9, p.z, Math.cos(a) * 1.8, 0.8 + random() * 1.6, Math.sin(a) * 1.8, 1.1 + random() * 0.8, smokeCol)
      }
    } else if (kind === 'wave' || kind === 'spray') {
      for (let i = 0; i < 6; i++) {
        const a = random() * tau
        puff(p.x + Math.cos(a) * 0.5, y + 0.35, p.z + Math.sin(a) * 0.5, Math.cos(a) * 1.6, 1.1 + random() * 1.4, Math.sin(a) * 1.6, 0.9, mistCol)
      }
      // a hull's bow wave (sent at speed, in the hull's own colour): spray thrown clear to both sides
      if (kind === 'spray' && color === 0xcbebec && !low)
        for (const side of [-1, 1])
          for (let i = 0; i < 2; i++) {
            // thrown wide enough to clear the hull as it sails through (half-beam 3.4 m) and high enough to show against it
            const out = side * (3.5 + random() * 3), fwd = 2 + random() * 3
            bigPuff(p.x + Math.cos(angle) * side * 1.4, y + 0.3, p.z + Math.sin(angle) * side * 1.4, Math.cos(angle) * out + Math.sin(angle) * fwd, 4.5 + random() * 3.5, Math.sin(angle) * out - Math.cos(angle) * fwd, 1.3, mistCol, 0.55, 0.7 * radius + random() * 0.6, 0.9, 13, 0.4)
          }
    } else if (kind === 'spark' && e.span !== 0) { // span 0: specks only (a struck rock, no hoop in the air)
      // one short soft flash at the point of the hit; the specks do the rest (a hoop round each foe read as a gizmo)
      const flash = new T.Sprite(new T.SpriteMaterial({ map, color, opacity: 0, blending: T.AdditiveBlending, transparent: true, depthWrite: false }))
      flash.material.color.multiplyScalar(0.6) // several land on one pack: they must not add up to white
      flash.position.set(p.x, y + 1.05, p.z)
      scene.add(flash)
      trails.push({ mesh: flash, age: 0, span: 0.16, start: flash.position.clone(), radius: Math.min(1.3, radius * 0.7), style: 'spark', angle, tilt: 0 })
    }

    const n = kind === 'step' ? 5 : arc ? 26 : ranged ? 20 : rain ? 420 : kind === 'burst' ? 110 : kind === 'spark' ? 22 : 48
    for (let i = 0; i < n; i++) {
      const a = random() * tau,
        rainY = rain ? random() * 15 : 0,
        r = rain ? radius * random() : 0.14,
        speed = Math.min(radius, 12) * random() * (kind === 'spark' ? 4.4 : 3.0),
        splash = kind === 'wave' || kind === 'step' || kind === 'spray',
        dy = splash ? 0.13 : 0.96
      spark(
        p.x + Math.sin(a) * r,
        y + dy + rainY,
        p.z + Math.cos(a) * r,
        Math.sin(a) * speed,
        random() * (kind === 'step' ? 0.85 : kind === 'spark' ? 4.6 : 5.8) + (kind === 'spark' ? 1.2 : 0),
        Math.cos(a) * speed,
        0.22 + random() * (rain ? 2 : 0.62),
        tint,
        kind === 'spark' ? 9.5 : 7,
      )
    }
    thrownFrom = -1000
  }

  const dust = new T.Color(0xffe39a),
    aqua = new T.Color(0x9cf4f0)

  return {
    pulse,
    debris,
    // What stays in the world (for the checks)
    marks: () => ({ decals: Array.from(dLife).filter((life, i) => i < decals.count && clock - dBorn[i] < life).length, arrows: stuck.length, shards: shardMesh.count }),
    tick(s: Simulation, dt: number) {
      settle(s)
      const j = s.j
      clock += dt
      shade = s.night ? 0.32 : 1
      // Ambient drifting golden sun-motes (day) or glowing fireflies (night) or plankton (underwater)
      const moteCount = low ? 1 : 3
      for (let l = 0; l < moteCount; l++) {
        const isFirefly = s.night && !s.below && !s.diving
        spark(
          j.x + (random() - 0.5) * 24,
          s.y + 0.3 + random() * 5.2,
          j.z + (random() - 0.5) * 24,
          (random() - 0.5) * (isFirefly ? 0.6 : 0.18),
          isFirefly ? (random() - 0.3) * 0.45 : 0.11,
          (random() - 0.5) * (isFirefly ? 0.6 : 0.18),
          random() * 3.2 + 0.6,
          s.below || s.diving ? aqua : isFirefly ? fireflyCol : dust,
          0,
        )
      }
      // Rising diving bubbles around player when submerged
      if (s.diving && random() < 0.55) {
        spark(j.x + (random() - 0.5) * 0.45, s.y + 0.5, j.z + (random() - 0.5) * 0.45, (random() - 0.5) * 0.2, 1.4 + random() * 0.9, (random() - 0.5) * 0.2, 1.6, aqua, -0.5)
      }
      // Rising campfire embers & wispy smoke near village hearth
      if (!s.below && s.location < 8) {
        const fp = campfire(s.location)
        if (dist(fp, j) < 38) {
          const fy = ground(fp)
          if (random() < 0.72) {
            spark(
              fp.x + (random() - 0.5) * 0.42,
              fy + 0.45,
              fp.z + (random() - 0.5) * 0.42,
              (random() - 0.5) * 0.7 + 0.25,
              1.6 + random() * 2.2,
              (random() - 0.5) * 0.7,
              1.1 + random() * 1.4,
              emberCol,
              -0.35,
            )
          }
          if (random() < 0.28) {
            puff(fp.x + (random() - 0.5) * 0.28, fy + 0.85, fp.z + (random() - 0.5) * 0.28, 0.25 + (random() - 0.5) * 0.3, 1.1 + random() * 0.6, (random() - 0.5) * 0.3, 2.4, smokeCol)
          }
        }
      }
      // Storm rain streaks
      if (s.storm && !s.below)
        for (let n = 0; n < (low ? 22 : 42); n++)
          spark(
            j.x + (random() - 0.5) * 28,
            s.y + 10 + random() * 11,
            j.z + (random() - 0.5) * 28,
            3.4,
            -31,
            -2.2,
            0.72,
            aqua,
            1,
          )
      // Sailing bow-spray & misty wake
      if (s.sailing && s.speed > 1) {
        // at the hull's own bow and stern, on the swell: under sail the camera turns freely, so j.yaw is not the heading
        const spd = clamp(s.speed / 10, 0.2, 1.5), big = j.aboard >= 4,
          bow = step(j, s.boatYaw, big ? 10.4 : 2.4), stern = step(j, s.boatYaw, big ? -9.5 : -3)
        for (let i = 0; i < (low ? 3 : 7); i++)
          spark(
            bow.x + (random() - 0.5) * 1.1,
            s.surface(bow) + 0.12,
            bow.z + (random() - 0.5) * 1.1,
            (random() * 2 - 1) * spd * 1.6,
            random() * 2.1 * spd,
            (random() * 2 - 1) * spd * 1.6,
            0.55 + random() * 0.3,
            aqua,
            4.8,
          )
        if (j.aboard >= 4 && random() < 0.45) {
          puff(stern.x, s.surface(stern) + 0.22, stern.z, (random() - 0.5) * 0.8, 0.45, (random() - 0.5) * 0.8, 0.9, mistCol)
        }
      }

      // Integrate sparks
      for (let i = 0; i < size; i++)
        if (age[i] > 0) {
          age[i] -= dt
          vel[i * 3 + 1] -= mass[i] * dt
          for (let a = 0; a < 3; a++) {
            pos[i * 3 + a] += vel[i * 3 + a] * dt
            if (age[i] <= 0) pos[i * 3 + a] = -1000
            else if (age[i] < 0.20) colors[i * 3 + a] *= Math.max(0, 1 - dt * 11)
          }
          // a hit spark lands on whatever is under it and skids to a stop there
          if (age[i] > 0 && floor[i] > -1000 && !s.below) footed(s, i, dt)
          if (age[i] > 0 && pos[i * 3 + 1] < floor[i] + 0.02) {
            pos[i * 3 + 1] = floor[i] + 0.02
            vel[i * 3 + 1] = 0
            vel[i * 3] *= 1 - dt * 7
            vel[i * 3 + 2] *= 1 - dt * 7
          }
        }
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true

      // Integrate soft smoke/dust puffs
      for (let i = 0; i < sSize; i++)
        if (sAge[i] > 0) {
          sAge[i] -= dt
          for (let a = 0; a < 3; a++) {
            sPos[i * 3 + a] += sVel[i * 3 + a] * dt
            if (sAge[i] <= 0) sPos[i * 3 + a] = -1000
            else if (sAge[i] < 0.35) sCol[i * 3 + a] *= Math.max(0, 1 - dt * 4.5)
          }
          sVel[i * 3] *= 1 - dt * 0.9
          sVel[i * 3 + 2] *= 1 - dt * 0.9
        }
      sGeo.attributes.position.needsUpdate = sGeo.attributes.color.needsUpdate = true

      // Integrate the big puffs: smoke eases onto the wind and a slow rise, water falls back into the sea
      const wind = s.marine.wind, wx = -Math.sin(wind.from) * wind.strength * 0.14, wz = Math.cos(wind.from) * wind.strength * 0.14
      for (let i = 0; i < bSize; i++)
        if (bAge[i] > 0) {
          const a = i * 3, l = i * 4, fall = bLaw[l + 1], ease = Math.min(1, dt * bLaw[l + 2])
          bAge[i] -= dt
          bVel[a] += ((fall ? 0 : wx) - bVel[a]) * ease
          bVel[a + 2] += ((fall ? 0 : wz) - bVel[a + 2]) * ease
          bVel[a + 1] += fall ? -fall * dt : (0.3 - bVel[a + 1]) * ease
          for (let n = 0; n < 3; n++) bPos[a + n] += bVel[a + n] * dt
          bDim[i] += bLaw[l] * dt
          bCol[l + 3] = bLaw[l + 3] * clamp(bAge[i] / (bSpan[i] * 0.55))
          if (bAge[i] <= 0 || (fall && bPos[a + 1] < bFloor[i])) {
            bAge[i] = 0
            bPos[a + 1] = -1000
          }
        }
      bGeo.attributes.position.needsUpdate = bGeo.attributes.color.needsUpdate = bGeo.attributes.psize.needsUpdate = true

      // Fade the marks and shrink old arrows away
      if (clock - fadeAt >= 0.1) { // a 10 Hz fade is smooth over 7+ s
        fadeAt = clock
        for (let i = 0; i < decals.count; i++) {
          const left = dBorn[i] + dLife[i] - clock
          dFade.array[i] = left <= 0 ? 0 : Math.min(1, left / (dLife[i] * 0.35))
        }
        dFade.needsUpdate = true
      }
      for (let i = stuck.length - 1; i >= 0; i--) if (clock - stuck[i].born > 20) stuck.splice(i, 1)
      arrowMesh.count = stuck.length
      stuck.forEach((a, i) => {
        mark.position.copy(a.at)
        mark.quaternion.copy(a.quat)
        mark.scale.copy(unit).multiplyScalar(Math.min(1, (20 - (clock - a.born)) / 2))
        mark.updateMatrix()
        arrowMesh.setMatrixAt(i, mark.matrix)
      })
      if (stuck.length) arrowMesh.instanceMatrix.needsUpdate = true

      // Animate trails & slash ribbons
      for (let i = trails.length - 1; i >= 0; i--) {
        const q = trails[i],
          o = q.mesh
        if (q.loose) {
          q.loose = false
          if (!s.below) halt(s, q)
        }
        const f = clamp((q.age += dt) / q.span)
        if (q.style === 'slash') {
          const sm = o.material as T.ShaderMaterial
          sm.uniforms.uProgress.value = f
          o.scale.setScalar(q.radius * (0.88 + 0.24 * f))
          o.scale.y *= q.sy ?? 1
          o.rotation.set(-Math.PI / 2 + q.tilt, -q.angle + (q.yaw ?? 0) + (f - 0.5) * (q.sweep ?? 0.9), q.roll ?? q.tilt * 0.5, 'YXZ')
        } else {
          const mat = o.material as T.MeshBasicMaterial
          // a shot with a target stays solid until it arrives; everything else fades in and out
          mat.opacity = q.style === 'shot' && q.end ? 0.92 : Math.sin(Math.PI * f) * (q.style === 'ring' ? 0.95 : 0.88)
          if (q.end) {
            o.position.lerpVectors(q.start, q.end, f)
            o.position.y += Math.sin(Math.PI * f) * 0.72
            o.scale.setScalar((1.4 - f * 0.5) * (q.radius >= 2 ? 2.2 : 1)) // radius 2: a cannon ball, seen from a deck away
            const p = o.position
            spark(p.x, p.y, p.z, 0, 0.3, 0, 0.24, mat.color, 0)
            if (random() < 0.6) puff(p.x, p.y, p.z, 0, 0.25, 0, 0.45, smokeCol)
            if (q.radius >= 2 && !low && random() < 0.2) bigPuff(p.x, p.y, p.z, 0, 0.2, 0, 0.6, powder, 0.22, 0.8, 0.5, 0, 2)
          } else {
            o.scale.setScalar(q.radius * (1 - (1 - f) ** 2))
          }
        }
        if (f >= 1) {
          if (q.arrow !== undefined && q.end) stick(q.start, q.end, q.struck ? undefined : q.arrow)
          scene.remove(o)
          ;(o.material as T.Material).dispose()
          trails.splice(i, 1)
        }
      }
    },
  }
}

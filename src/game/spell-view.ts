// 0.26 Draws the charms of keys 1-4: what Simulation.satchel holds this frame (three.js side). Everything is pooled and a pure function of
// a spell's own clock, so nothing is made while playing: 8 draw calls at most, none when no charm is up.
import * as T from 'three'
import { glowTexture, smokeTexture } from './assets'
import { flame } from './flame'
import { CreatureActor, requestCreature, type CreaturePose } from './creatures'
import type { Spell } from './satchel'
import type { Simulation } from './simulation'
import { clamp, dist, tau, type Point } from './world'

// A steady random number for part i of cast n
const h = (n: number, i: number) => {
  const v = Math.sin(n * 12.9898 + i * 78.233) * 43758.5453
  return v - Math.floor(v)
}
const out = (t: number) => 1 - (1 - clamp(t)) ** 3 // fast, then settling

// Camera-facing sprites, one draw call: place and size, colour and opacity, turn and stretch
class Sprites {
  private readonly geo = new T.InstancedBufferGeometry()
  private readonly at: T.InstancedBufferAttribute
  private readonly tint: T.InstancedBufferAttribute
  private readonly spin: T.InstancedBufferAttribute
  readonly mesh: T.Mesh
  n = 0
  constructor(private readonly max: number, private readonly map: T.Texture, blending: T.Blending) {
    const quad = new T.PlaneGeometry(1, 1)
    this.geo.index = quad.index
    this.geo.setAttribute('position', quad.attributes.position)
    this.geo.setAttribute('uv', quad.attributes.uv)
    this.at = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(T.DynamicDrawUsage) as T.InstancedBufferAttribute
    this.tint = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(T.DynamicDrawUsage) as T.InstancedBufferAttribute
    this.spin = new T.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(T.DynamicDrawUsage) as T.InstancedBufferAttribute
    this.geo.setAttribute('aAt', this.at)
    this.geo.setAttribute('aTint', this.tint)
    this.geo.setAttribute('aSpin', this.spin)
    this.mesh = new T.Mesh(this.geo, new T.ShaderMaterial({
      uniforms: { uMap: { value: map } },
      transparent: true, depthWrite: false, blending,
      vertexShader: `attribute vec4 aAt; attribute vec4 aTint; attribute vec2 aSpin; varying vec2 vUv; varying vec4 vTint;
        void main() {
          vUv = uv; vTint = aTint;
          vec2 q = position.xy * vec2(1.0, aSpin.y) * aAt.w;
          float c = cos(aSpin.x), s = sin(aSpin.x);
          vec4 mv = modelViewMatrix * vec4(aAt.xyz, 1.0);
          mv.xy += vec2(c * q.x - s * q.y, s * q.x + c * q.y);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform sampler2D uMap; varying vec2 vUv; varying vec4 vTint;
        void main() { vec4 t = texture2D(uMap, vUv); gl_FragColor = vec4(vTint.rgb * t.rgb, vTint.a * t.a); }`,
    }))
    this.mesh.frustumCulled = false
  }
  put(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number, spin = 0, stretch = 1) {
    if (this.n >= this.max || a <= 0.004 || size <= 0) return
    this.at.setXYZW(this.n, x, y, z, size)
    this.tint.setXYZW(this.n, r, g, b, a)
    this.spin.setXY(this.n++, spin, stretch)
  }
  flush() {
    this.mesh.visible = this.n > 0
    this.geo.instanceCount = this.n
    if (this.n) this.at.needsUpdate = this.tint.needsUpdate = this.spin.needsUpdate = true
    this.n = 0
  }
  dispose() {
    this.geo.dispose()
    ;(this.mesh.material as T.Material).dispose()
    this.map.dispose()
  }
}

// Ground effects lie on the land itself: each patch is a disc of rings whose heights are read once, when its spell lands
const PATCHES = 4, RINGS = 8, SEGS = 28, PATCH_V = (RINGS + 1) * SEGS
function makePatches() {
  const pos = new Float32Array(PATCHES * PATCH_V * 3), uv = new Float32Array(PATCHES * PATCH_V * 2), id = new Float32Array(PATCHES * PATCH_V), idx: number[] = []
  for (let p = 0; p < PATCHES; p++)
    for (let r = 0; r <= RINGS; r++)
      for (let k = 0; k < SEGS; k++) {
        const v = p * PATCH_V + r * SEGS + k, a = (k / SEGS) * tau
        uv.set([(Math.sin(a) * r) / RINGS, (Math.cos(a) * r) / RINGS], v * 2)
        id[v] = p
        if (r === RINGS) continue
        const e = p * PATCH_V + r * SEGS + ((k + 1) % SEGS)
        idx.push(v, v + SEGS, e, e, v + SEGS, e + SEGS)
      }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  geo.setAttribute('aUv', new T.BufferAttribute(uv, 2))
  geo.setAttribute('aId', new T.BufferAttribute(id, 1))
  geo.setIndex(idx)
  const mat = new T.ShaderMaterial({
    // x: what it is (-1 none, 0 fire, 1 the conch's note, 2 vines), y: seconds since it landed, z: radius, w: seed
    uniforms: { uPatch: { value: Array.from({ length: PATCHES }, () => new T.Vector4(-1, 0, 1, 0)) } },
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vertexShader: `uniform vec4 uPatch[${PATCHES}]; attribute vec2 aUv; attribute float aId; varying vec2 vP; varying vec4 vLook;
      void main() {
        vP = aUv; vLook = uPatch[int(aId + 0.5)];
        gl_Position = vLook.x < -0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec2 vP; varying vec4 vLook;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        float r = length(vP), t = vLook.y, a = 0.0;
        vec2 q = vP * vLook.z + vLook.w; vec3 col = vec3(0.0);
        if (vLook.x < 0.5) {
          float n = noise(q * 1.6), vein = pow(max(1.0 - abs(noise(q * 2.4 + vec2(0.0, -t * 0.5)) * 2.0 - 1.0), 0.0), 4.0);
          a = (1.0 - smoothstep(0.62, 1.0, r + (n - 0.5) * 0.5)) * smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(3.3, 4.7, t + n * 0.6));
          col = mix(vec3(0.95, 0.16, 0.02), vec3(1.7, 0.85, 0.28), vein) * (0.3 + 1.2 * vein) * (0.85 + 0.15 * sin(t * 17.0 + n * 9.0));
        } else if (vLook.x < 1.5) {
          float f = sqrt(clamp(t / 0.5, 0.0, 1.0)), d0 = r - f, d1 = r - f * 0.8, d2 = r - f * 0.6;
          a = (exp(-d0 * d0 * 700.0) + 0.55 * exp(-d1 * d1 * 900.0) + 0.3 * exp(-d2 * d2 * 1100.0) + 0.03 * step(r, f)) * (1.0 - smoothstep(0.3, 0.95, t));
          a += 0.16 * pow(0.5 + 0.5 * sin(r * 34.0 - t * 9.0), 6.0) * smoothstep(0.4, 0.8, t) * (1.0 - smoothstep(1.2, 2.1, t)) * (1.0 - r);
          col = vec3(0.32, 0.6, 0.72);
        } else {
          float ang = atan(vP.y, vP.x), n = noise(q * 1.3), reach = clamp(t / 0.35, 0.0, 1.0);
          float root = pow(abs(sin(ang * 5.0 + r * 5.0 + n * 3.2)), 18.0) + 0.7 * pow(abs(sin(ang * 4.0 - r * 7.0 + n * 4.0)), 24.0);
          a = root * (1.0 - smoothstep(reach - 0.08, reach + 0.02, r)) * (1.0 - smoothstep(3.6, 4.4, t)) * (0.55 + 0.25 * sin(t * 5.0 - r * 8.0));
          col = vec3(0.42, 0.85, 0.22);
        }
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
      }`,
  })
  const mesh = new T.Mesh(geo, mat)
  mesh.frustumCulled = false
  return mesh
}

// Lightning: a jagged ribbon that always faces you. A branch leaves the trunk at one of its own corners
const BOLT_SEGS = 14, BOLTS = 15
function makeBolts() {
  const geo = new T.InstancedBufferGeometry(), pos: number[] = [], idx: number[] = []
  for (let i = 0; i <= BOLT_SEGS; i++) {
    pos.push(i, -1, 0, i, 1, 0)
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1)
  }
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setIndex(idx)
  geo.setAttribute('aAt', new T.InstancedBufferAttribute(new Float32Array(BOLTS * 4), 4).setUsage(T.DynamicDrawUsage)) // foot, opacity
  geo.setAttribute('aLook', new T.InstancedBufferAttribute(new Float32Array(BOLTS * 4), 4).setUsage(T.DynamicDrawUsage)) // seed, width, branch corner (0: trunk), branch heading
  const mesh = new T.Mesh(geo, new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vertexShader: `attribute vec4 aAt; attribute vec4 aLook; varying float vSide; varying float vFade;
      float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
      vec3 trunk(float i) {
        float k = i / ${BOLT_SEGS}.0, loose = 1.9 * smoothstep(0.0, 0.25, k);
        return vec3((hash(i + aLook.x) - 0.5) * loose, k * 24.0, (hash(i + aLook.x + 37.0) - 0.5) * loose);
      }
      void main() {
        float i = position.x, k = i / ${BOLT_SEGS}.0; vec3 p = trunk(i);
        if (aLook.z > 0.5) p = trunk(aLook.z) + vec3(cos(aLook.w), -0.9, sin(aLook.w)) * k * 5.5 + (vec3(hash(i + aLook.x + 5.0), hash(i + aLook.x + 9.0), hash(i + aLook.x + 13.0)) - 0.5) * step(0.5, i);
        vec4 w = modelMatrix * vec4(p + aAt.xyz, 1.0);
        vec3 eye = cameraPosition - w.xyz, side = normalize(vec3(-eye.z, 0.0, eye.x) + vec3(1e-4, 0.0, 0.0));
        w.xyz += side * position.y * aLook.y * (aLook.z > 0.5 ? 1.0 - k : 1.0);
        vSide = position.y; vFade = aAt.w;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `varying float vSide; varying float vFade;
      void main() {
        float d = 1.0 - abs(vSide), core = smoothstep(0.62, 0.9, d);
        gl_FragColor = vec4(mix(vec3(0.35, 0.6, 1.5), vec3(2.0, 2.1, 2.3), core), (d * d * 0.55 + core) * vFade);
      }`,
  }))
  mesh.frustumCulled = false
  return mesh
}

// The glass ward: facets that catch the light at the rim and show cracks as the glass fails
const makeShell = () => new T.Mesh(new T.IcosahedronGeometry(1, 4), new T.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uGlass: { value: 1 }, uFade: { value: 1 } },
  transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vP = normalize(position); vN = normalize(normalMatrix * normalize(position)); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uTime; uniform float uGlass; uniform float uFade; varying vec3 vN; varying vec3 vV; varying vec3 vP;
    vec3 hash(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
    void main() {
      vec3 q = vP * 2.6, c = floor(q); float one = 9.0, two = 9.0, lit = 0.0;
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
        vec3 o = c + vec3(float(x), float(y), float(z)), s = hash(o); float d = length(o + s - q);
        if (d < one) { two = one; one = d; lit = s.x; } else if (d < two) two = d;
      }
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4), seam = 1.0 - smoothstep(0.0, 0.03 + 0.09 * (1.0 - uGlass), two - one);
      float glint = pow(0.5 + 0.5 * sin(uTime * 2.2 + lit * 40.0), 12.0) * 0.22;
      vec3 col = mix(vec3(0.22, 0.85, 0.78), vec3(0.75, 1.25, 1.15), lit);
      gl_FragColor = vec4(col, (0.05 + rim * 0.62 + glint + seam * (0.12 + 0.6 * (1.0 - uGlass))) * uFade);
    }`,
}))

// One vine: a tapering shoot that rises and curls over, with three leaves. Its base is at the origin
function makeVine() {
  const pos: number[] = [], idx: number[] = [], RISE = 9, SIDES = 5
  const spine = (u: number): [number, number] => [Math.sin(u * 2.6) * 0.34, u * 1.15 - u * u * u * 0.42]
  for (let i = 0; i <= RISE; i++) {
    const u = i / RISE, [x, y] = spine(u), w = 0.075 * (1 - u * 0.88)
    for (let k = 0; k < SIDES; k++) pos.push(x + Math.cos((k / SIDES) * tau) * w, y, Math.sin((k / SIDES) * tau) * w)
    if (i) for (let k = 0; k < SIDES; k++) {
      const a = (i - 1) * SIDES + k, b = (i - 1) * SIDES + ((k + 1) % SIDES)
      idx.push(a, a + SIDES, b, b, a + SIDES, b + SIDES)
    }
  }
  for (const [u, side] of [[0.35, 1], [0.58, -1], [0.8, 1]]) {
    const [x, y] = spine(u), n = pos.length / 3
    pos.push(x, y, 0, x - 0.05, y + 0.14, side * 0.12, x + 0.06, y + 0.03, side * 0.15, x + 0.02, y + 0.13, side * 0.3)
    idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

export class SpellView {
  private readonly root = new T.Group()
  private readonly glow: Sprites
  private readonly smoke: Sprites
  private readonly patches = makePatches()
  private readonly look = (this.patches.material as T.ShaderMaterial).uniforms.uPatch.value as T.Vector4[]
  private readonly owner = new Int32Array(PATCHES).fill(-1) // the cast each patch belongs to
  private readonly bolts = makeBolts()
  private readonly shell = makeShell()
  private readonly vines: T.InstancedMesh
  private readonly chips: T.InstancedMesh // glass shards, sherds and the gourd itself
  private readonly o = new T.Object3D()
  private readonly fires: T.InstancedMesh // burning ground and burning foes
  private fire = 0
  private readonly eye = new T.Vector3() // where the camera stands
  private readonly tint = new T.Color()
  private caiman: CreatureActor | null = null
  private bolt = 0
  private vine = 0
  private chip = 0
  private t = 0
  private shade = 1
  private soft = 1 // reduced motion: dimmer flashes
  private readonly some: number // the share of parts a phone draws
  private readonly pose: CreaturePose = { speed: 0, wind01: -1, dash01: -1, heavy: false, hurt: 0, hitDir: 0, stun: 0, dead01: -1, deadAge: -1, pitch: 0, roll: 0, dist: 0, leap: 0 }
  constructor(protected readonly scene: T.Object3D, protected readonly low: boolean) {
    this.some = low ? 0.5 : 1
    this.glow = new Sprites(low ? 160 : 340, glowTexture(), T.AdditiveBlending)
    this.smoke = new Sprites(low ? 50 : 110, smokeTexture(), T.NormalBlending)
    this.vines = new T.InstancedMesh(makeVine(), new T.MeshStandardMaterial({ color: 0x55702c, emissive: 0x1c3208, roughness: 0.85, side: T.DoubleSide }), low ? 26 : 48)
    this.chips = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), new T.MeshStandardMaterial({ roughness: 0.35, flatShading: true }), 40)
    this.chips.setColorAt(0, this.tint) // the colours exist before the shader is built
    const card = flame(new T.Vector3(), 1.05, 1.05) // broad and low: ground fire, not torches
    this.fires = new T.InstancedMesh(card.geometry, card.material, low ? 32 : 64)
    this.fires.renderOrder = card.renderOrder
    for (const m of [this.vines, this.chips, this.fires]) {
      m.frustumCulled = false
      m.count = 0
    }
    this.root.add(this.smoke.mesh, this.patches, this.vines, this.chips, this.shell, this.fires, this.glow.mesh, this.bolts)
    for (const m of this.root.children) m.visible = false
    scene.add(this.root)
  }
  sync(sim: Simulation, dt: number, camera: T.Camera) {
    const { spells, ally } = sim.satchel, c = sim.combat
    this.t += dt
    this.root.worldToLocal(camera.getWorldPosition(this.eye))
    this.soft = sim.settings.motion ? 1 : 0.35
    this.shade = sim.night ? 0.4 : 1
    this.shell.visible = false
    this.bolt = this.vine = this.chip = this.fire = 0
    for (const sp of spells) this[sp.id](sp, sim)
    for (const b of c.burning) this.alight(b.m, sim.floor(b.m), b.m.index, clamp(b.left * 2))
    // A foe the vines hold wears them; one they have just let go loses them as the spell's own vines sink
    for (const q of c.held) for (let k = 0; k < 3; k++) this.shoot(q.x, sim.floor(q.m), q.z, 0.42, (k * tau) / 3 + q.m.index, clamp(q.left * 3) * 1.15, 1.5)
    if (sim.satchel.breathBonus && sim.diving) for (let i = 0; i < 6; i++) {
      const a = this.t * 1.6 + i, u = (this.t * 0.5 + i / 6) % 1
      this.glow.put(sim.j.x + Math.cos(a) * 0.5, sim.y + 0.4 + u * 1.5, sim.j.z + Math.sin(a) * 0.5, 0.1 + h(i, 3) * 0.08, 0.6, 1.2, 1.3, 0.7 * (1 - u))
    }
    this.beast(sim, dt, ally, camera)
    this.ground(spells)
    this.glow.flush()
    this.smoke.flush()
    this.bolts.visible = this.bolt > 0
    if (this.bolt) {
      const geo = this.bolts.geometry as T.InstancedBufferGeometry
      geo.instanceCount = this.bolt
      geo.attributes.aAt.needsUpdate = geo.attributes.aLook.needsUpdate = true
    }
    for (const [m, n] of [[this.vines, this.vine], [this.chips, this.chip], [this.fires, this.fire]] as const) {
      m.count = n
      m.visible = n > 0
      if (!n) continue
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
  }
  dispose() {
    this.root.removeFromParent()
    this.glow.dispose()
    this.smoke.dispose()
    for (const m of [this.patches, this.bolts, this.shell, this.vines, this.chips, this.fires]) {
      m.geometry.dispose()
      ;(m.material as T.Material).dispose()
      if (m instanceof T.InstancedMesh) m.dispose()
    }
    this.caiman?.dispose()
    this.caiman = null
  }

  // ---- parts ----
  // The patch of a cast, laid on the ground the first time it is asked for. Returns its first vertex, or -1 when all are taken
  private patch(sp: Spell, sim: Simulation, kind: number, radius: number) {
    let p = this.owner.indexOf(sp.n)
    if (p < 0) {
      p = this.owner.indexOf(-1)
      if (p < 0) return -1
      this.owner[p] = sp.n
      const pos = this.patches.geometry.attributes.position as T.BufferAttribute, uv = this.patches.geometry.attributes.aUv, at = { x: 0, z: 0 }
      for (let v = p * PATCH_V; v < (p + 1) * PATCH_V; v++) {
        at.x = sp.x + uv.getX(v) * radius
        at.z = sp.z + uv.getY(v) * radius
        pos.setXYZ(v, at.x, (sim.atSea ? sp.y : Math.max(sim.floor(at), -0.35)) + 0.16, at.z)
      }
      pos.needsUpdate = true
      this.look[p].set(kind, 0, radius, (sp.n % 17) * 3.7)
    }
    this.look[p].y = sp.t - sp.hit
    return p * PATCH_V
  }
  private ground(spells: readonly Spell[]) {
    let any = false
    for (let p = 0; p < PATCHES; p++) {
      if (this.owner[p] < 0) continue
      let on = false
      for (const sp of spells) if (sp.n === this.owner[p]) on = true
      if (on) any = true
      else {
        this.owner[p] = -1
        this.look[p].x = -1
      }
    }
    this.patches.visible = any
  }
  private piece(x: number, y: number, z: number, sx: number, sy: number, sz: number, a: number, b: number, color: number) {
    if (this.chip >= 40) return
    const { o } = this
    o.position.set(x, y, z)
    o.rotation.set(a, b, a * 0.7)
    o.scale.set(sx, sy, sz)
    o.updateMatrix()
    this.chips.setMatrixAt(this.chip, o.matrix)
    this.chips.setColorAt(this.chip++, this.tint.set(color))
  }
  // A vine at `off` metres from a point, leaning back in over it
  private shoot(x: number, y: number, z: number, off: number, a: number, grow: number, girth = 1) {
    if (this.vine >= this.vines.instanceMatrix.count || grow <= 0.02) return
    const { o } = this
    o.position.set(x + Math.cos(a) * off, y - 0.05, z + Math.sin(a) * off)
    o.rotation.set(0, Math.PI - a + Math.sin(this.t * 3 + a * 5) * 0.12, Math.sin(this.t * 2.3 + a) * 0.06)
    o.scale.set(grow * girth, grow, grow * girth)
    o.updateMatrix()
    this.vines.setMatrixAt(this.vine++, o.matrix)
  }
  private burnAt(x: number, y: number, z: number, size: number) {
    if (this.fire >= this.fires.instanceMatrix.count || size <= 0.02) return
    const { o } = this
    o.position.set(x, y, z)
    o.rotation.set(0, 0, 0)
    o.scale.setScalar(size)
    o.updateMatrix()
    this.fires.setMatrixAt(this.fire++, o.matrix)
  }
  private alight(p: Point, y: number, seed: number, a: number) {
    for (let i = 0; i < 3; i++) {
      const turn = h(seed, i + 9) * tau
      this.burnAt(p.x + Math.cos(turn) * 0.28, y + 0.25 + h(seed, i + 4) * 0.7, p.z + Math.sin(turn) * 0.28, (0.55 + h(seed, i) * 0.25) * a)
    }
  }
  private flash(x: number, y: number, z: number, t: number, span: number, size: number, r: number, g: number, b: number) {
    if (t >= 0 && t < span) this.glow.put(x, y, z, size * (0.6 + 0.4 * out(t / span)), r, g, b, (1 - t / span) * this.soft)
  }

  // ---- the eight charms ----
  protected fire_gourd(sp: Spell, sim: Simulation) {
    const t = sp.t - sp.hit, wind = 0.16
    if (t < 0) {
      // out of the hand, over an arc, its fuse trailing sparks
      const fly = clamp((sp.t - wind) / (sp.hit - wind)), far = dist(sp.from, sp), top = 0.9 + far * 0.11
      for (let i = 0; i < 9; i++) {
        const f = fly - i * 0.045
        if (f < 0) break
        const x = sp.from.x + (sp.x - sp.from.x) * f, z = sp.from.z + (sp.z - sp.from.z) * f, y = sp.from.y + 1.5 + (sp.y + 0.3 - sp.from.y - 1.5) * f + Math.sin(f * Math.PI) * top
        if (!i) {
          this.piece(x, y, z, 0.17, 0.15, 0.17, sp.t * 13, 0.4, 0xa8632c)
          this.piece(x, y + 0.17, z, 0.08, 0.1, 0.08, sp.t * 13, 0.4, 0x7c4520)
        }
        this.glow.put(x, y + 0.12, z, 0.62 * (1 - i * 0.09), 1.9, 0.9 - i * 0.06, 0.25, 0.8 * (1 - i / 9))
      }
      return
    }
    const wet = sp.end - sp.hit < 2, v = this.patch(sp, sim, 0, wet ? 0.01 : sp.r * 1.1), y = sp.y
    this.flash(sp.x, y + 1, sp.z, t, 0.2, 8.5, 2.2, 1.25, 0.5)
    for (let i = 0; i < 18 * this.some; i++) {
      // the fireball rolls outward and up, and goes dark
      const u = t / (0.4 + h(sp.n, i) * 0.35), a = h(sp.n, i + 40) * tau, r = out(u) * sp.r * (0.35 + h(sp.n, i + 20) * 0.6)
      if (u < 1) this.glow.put(sp.x + Math.cos(a) * r, y + 0.5 + out(u) * (0.5 + h(sp.n, i + 60) * 2), sp.z + Math.sin(a) * r, 1.3 + u * 1.5, 1.9 - u, 0.9 - u * 0.75, 0.25 * (1 - u), (1 - u) * 0.75, a + u)
    }
    for (let i = 0; i < 10; i++) {
      const u = t / 0.8, a = h(sp.n, i + 80) * tau, r = 0.3 + t * (3 + h(sp.n, i + 90) * 4)
      if (u < 1) this.piece(sp.x + Math.cos(a) * r, y + 0.3 + t * 5 - t * t * 8, sp.z + Math.sin(a) * r, 0.1 * (1 - u), 0.03, 0.08, t * 14 + i, a, 0x9a5a2a)
    }
    for (let i = 0; i < 14 * this.some; i++) {
      const u = (t - 0.15 - h(sp.n, i) * (wet ? 0.2 : 3.4)) / 1.5, a = h(sp.n, i + 11) * tau, r = h(sp.n, i + 13) * sp.r * 0.6, g = (wet ? 0.8 : 0.2) * this.shade
      if (u > 0 && u < 1) this.smoke.put(sp.x + Math.cos(a) * r + u * 0.7, y + 0.9 + u * 3, sp.z + Math.sin(a) * r, 1.2 + u * 2.2, g, g * 0.95, g * 0.9, Math.sin(u * Math.PI) * 0.34, a)
    }
    if (v < 0 || wet) return
    const pos = this.patches.geometry.attributes.position, burn = clamp(t * 5) * clamp((4.5 - t) / 0.9)
    for (let i = 0; i < 26 * this.some; i++) {
      // flames stand on the patch's own corners, so on the slope itself; they sink as the fire dies
      const at = v + Math.floor(h(sp.n, i) * PATCH_V * 0.86), u = (this.t * (0.9 + h(i, 5) * 0.7) + h(i, 7)) % 1
      this.burnAt(pos.getX(at), pos.getY(at) - 0.02, pos.getZ(at), (0.4 + h(i, 9) * 0.95) * burn)
      if (i % 3 === 0) this.glow.put(pos.getX(at) + Math.sin(this.t * 2 + i) * 0.4, pos.getY(at) + 0.6 + u * 3, pos.getZ(at), 0.09, 2, 0.9, 0.3, burn * (1 - u))
    }
  }
  protected thunder_conch(sp: Spell, sim: Simulation) {
    const t = sp.t - sp.hit
    if (t < 0) {
      // breath drawn into the shell
      const u = clamp(sp.t / sp.hit)
      for (let i = 0; i < 8; i++) {
        const a = h(sp.n, i) * tau, r = (1 - u) * 1.8
        this.glow.put(sim.j.x + Math.cos(a) * r, sim.y + 1.5 + Math.sin(i) * r * 0.4, sim.j.z + Math.sin(a) * r, 0.24, 0.8, 1.3, 1.5, u)
      }
      return
    }
    this.patch(sp, sim, 1, sp.r * 1.06)
    this.flash(sp.x, sim.y + 1.4, sp.z, t, 0.24, 2.6, 0.6, 0.9, 1.1)
    const f = Math.sqrt(clamp(t / 0.5)) * sp.r
    for (let i = 0; i < 26 * this.some; i++) {
      // the ring lifts dust (spray, at sea) as it runs out
      const a = (i / (26 * this.some)) * tau + sp.n, g = (sim.atSea ? 0.95 : 0.75) * this.shade
      if (t < 0.9) this.smoke.put(sp.x + Math.cos(a) * f, sp.y + 0.35 + t * 1.1, sp.z + Math.sin(a) * f, 0.7 + t * 2.4, g, g * 0.94, g * (sim.atSea ? 1 : 0.8), 0.4 * (1 - t / 0.9), a)
    }
    // sparks that circle the heads of the stunned
    for (const m of sim.combat.mobs) {
      if (m.hp <= 0 || m.staggered < 0.1 || dist(m, sp) > sp.r + 6) continue
      const y = Math.max(sim.floor(m), -0.35) + (m.boat ? 4 : 2.05 * (m.size ?? 1))
      for (let i = 0; i < 3; i++) this.glow.put(m.x + Math.cos(this.t * 5 + (i * tau) / 3) * 0.42, y + Math.sin(this.t * 9 + i) * 0.05, m.z + Math.sin(this.t * 5 + (i * tau) / 3) * 0.42, 0.2, 1.5, 1.6, 1, clamp(m.staggered * 3))
    }
  }
  protected storm_glass(sp: Spell, sim: Simulation) {
    if (sp.t < sp.hit + 0.15) this.glow.put(sim.j.x, sim.y + 2.1 + sp.t * 2, sim.j.z, 0.5 + sp.t * 2.4, 0.6, 0.9, 1.9, clamp(sp.t * 8) * this.soft)
    const at = (this.bolts.geometry as T.InstancedBufferGeometry).attributes.aAt as T.InstancedBufferAttribute, look = this.bolts.geometry.attributes.aLook as T.InstancedBufferAttribute
    for (let k = 0; k < sp.bolts.length; k++) {
      const b = sp.bolts[k], t = sp.t - b.t, seed = sp.n * 7 + k * 31
      // it strikes, dims, and strikes again down a new path
      const again = t > 0.11 ? 1 : 0, a = t < 0.3 ? (again ? 0.75 * (1 - (t - 0.11) / 0.19) : 1 - t * 4) * (this.soft < 1 ? 0.45 : 1) : 0
      for (let i = 0; i < 3 && a > 0 && this.bolt < BOLTS; i++) {
        at.setXYZW(this.bolt, b.x, b.y, b.z, i ? a * 0.6 : a)
        look.setXYZW(this.bolt++, seed + again * 3, i ? 0.13 : 0.3, i ? 4 + Math.floor(h(seed, i) * 7) : 0, h(seed, i + again * 5) * tau)
      }
      this.flash(b.x, b.y + 1, b.z, t, 0.22, 5.2, 0.9, 1.3, 2.2)
      if (t < 0.7) for (let i = 0; i < 8 * this.some; i++) {
        // what is left crawls over the ground
        const turn = h(seed, i) * tau, r = 0.3 + h(seed + Math.floor(this.t * 22), i) * 1.3
        this.glow.put(b.x + Math.cos(turn) * r, b.y + 0.15 + h(i, Math.floor(this.t * 22)) * 0.9, b.z + Math.sin(turn) * r, 0.16, 0.9, 1.4, 2.2, 1 - t / 0.7)
      }
    }
  }
  protected glass_ward(sp: Spell, sim: Simulation) {
    const t = sp.t - sp.hit, { j } = sim, y = sim.y + (sim.sailing ? 0.6 : 0.95), size = sim.sailing ? 3 : 1.32, broke = sp.broke >= 0 ? sp.t - sp.broke : -1
    if (t < 0) return
    const { uTime, uGlass, uFade } = (this.shell.material as T.ShaderMaterial).uniforms
    if (broke < 0.22) {
      this.shell.visible = true
      this.shell.position.set(j.x, y, j.z)
      this.shell.scale.setScalar(size * (broke >= 0 ? 1 + broke * 5 : out(t / 0.25)))
      this.shell.rotation.y = this.t * 0.25
      uTime.value = this.t
      uGlass.value = broke >= 0 ? 0 : sim.satchel.glass
      uFade.value = broke >= 0 ? 1 - broke / 0.22 : 1
    }
    if (broke < 0) return
    this.flash(j.x, y, j.z, broke, 0.2, 6, 0.6, 1.6, 1.4)
    for (let i = 0; i < 30 * this.some; i++) {
      const a = h(sp.n, i) * tau, up = h(sp.n, i + 40), r = size + broke * (5 + h(sp.n, i + 70) * 6), u = broke / 0.9
      if (u < 1) this.piece(sp.x + Math.cos(a) * r, y - 0.6 + up * 1.7 + broke * 2.5 - broke * broke * 6, sp.z + Math.sin(a) * r, 0.16 * (1 - u * 0.7), 0.02, 0.09 * (1 - u * 0.7), broke * 9 + i, a, up > 0.5 ? 0x8ff5e4 : 0x4fc9bd)
      if (i % 2) this.glow.put(sp.x + Math.cos(a) * r, y + up, sp.z + Math.sin(a) * r, 0.22, 0.7, 1.7, 1.5, 1 - u)
    }
  }
  protected smoke_bundle(sp: Spell, sim: Simulation) {
    const t = sp.t - sp.hit
    if (t < 0) return
    this.flash(sp.x, sp.y + 0.8, sp.z, t, 0.14, 3.2, 1.5, 1.3, 1)
    const gone = clamp((sp.end - sp.hit - t) / 1.5), e = this.eye, dx = sim.j.x - e.x, dy = sim.y + 0.95 - e.y, dz = sim.j.z - e.z, far = dx * dx + dy * dy + dz * dz || 1
    for (let i = 0; i < 46 * this.some; i++) {
      // it bursts out to the full 5 m at once, then turns slowly and thins from the top
      const a = h(sp.n, i) * tau + t * (0.12 + h(sp.n, i + 7) * 0.2), r = Math.sqrt(h(sp.n, i + 50)) * sp.r * out(t / 0.55), up = h(sp.n, i + 90), g = (0.62 + up * 0.22) * this.shade
      const x = sp.x + Math.cos(a) * r, y = sp.y + 0.4 + up * 1.9 + t * 0.12, z = sp.z + Math.sin(a) * r, size = 1.7 + out(t / 0.9) * 1.7 + t * 0.12,
        u = ((x - e.x) * dx + (y - e.y) * dy + (z - e.z) * dz) / far, off = Math.hypot(x - e.x - dx * u, y - e.y - dy * u, z - e.z - dz * u),
        // a puff between the camera and you thins to a wisp, so you never lose sight of yourself
        clear = u < 1.1 ? 0.1 + 0.9 * clamp((off - u) / (size * 0.5)) : 1
      this.smoke.put(x, y, z, size, g, g * 0.98, g * 1.04, clamp(t * 7) * gone * (0.42 - up * 0.14) * clear, a * 0.6)
    }
  }
  protected snare_vine(sp: Spell, sim: Simulation) {
    const t = sp.t - sp.hit
    if (t < 0) return
    const v = this.patch(sp, sim, 2, sp.r * 1.05), pos = this.patches.geometry.attributes.position
    if (v < 0) return
    for (let i = 0; i < 28 * this.some; i++) {
      // they come up in a wave from the middle, and sink the same way
      const ring = 2 + Math.floor(Math.sqrt(h(sp.n, i)) * (RINGS - 2)), at = v + ring * SEGS + Math.floor(h(sp.n, i + 30) * SEGS), rise = out((t - ring * 0.035) / 0.3), sink = clamp((sp.end - sp.hit - t) / 0.6)
      this.shoot(pos.getX(at), pos.getY(at) - 0.16, pos.getZ(at), 0, h(sp.n, i + 60) * tau, rise * sink * (0.7 + h(sp.n, i + 80) * 0.7))
    }
    for (let i = 0; i < 14 * this.some; i++) {
      const a = h(sp.n, i + 3) * tau, r = out(t / 0.5) * sp.r * h(sp.n, i + 5), g = this.shade
      if (t < 0.9) this.smoke.put(sp.x + Math.cos(a) * r, sp.y + 0.3 + t, sp.z + Math.sin(a) * r, 0.8 + t * 1.6, 0.5 * g, 0.4 * g, 0.26 * g, 0.4 * (1 - t / 0.9), a)
      const u = (this.t * 0.5 + h(i, 2)) % 1 // pollen
      this.glow.put(sp.x + Math.cos(a) * sp.r * h(i, 6), sp.y + 0.3 + u * 1.5, sp.z + Math.sin(a) * sp.r * h(i, 6), 0.1, 0.9, 1.5, 0.4, Math.sin(u * Math.PI) * clamp((4 - t) * 2) * 0.8)
    }
  }
  protected caiman_whistle(sp: Spell, sim: Simulation) {
    // the call: three thin rings of notes going out from the mouth
    for (let k = 0; k < 3; k++) {
      const u = (sp.t - k * 0.12) / 0.6
      if (u > 0 && u < 1) for (let i = 0; i < 12; i++) {
        const a = (i / 12) * tau
        this.glow.put(sim.j.x + Math.cos(a) * u * 4, sim.y + 1.6 + Math.sin(u * 3 + i) * 0.12, sim.j.z + Math.sin(a) * u * 4, 0.16, 1.5, 1.3, 0.6, 1 - u)
      }
    }
  }
  protected breath_pearl(sp: Spell, sim: Simulation) {
    const { j } = sim
    this.flash(j.x, sim.y + 1.2, j.z, sp.t - sp.hit, 0.3, 2.6, 0.8, 1.5, 1.6)
    for (let i = 0; i < 24 * this.some; i++) {
      const u = (sp.t - h(sp.n, i) * 0.7) / 1, a = i * 2.4 + u * 4, r = 0.75 * (1 - u * 0.55)
      if (u > 0 && u < 1) this.glow.put(j.x + Math.cos(a) * r, sim.y + u * 2.1, j.z + Math.sin(a) * r, 0.1 + h(sp.n, i + 9) * 0.14, 0.75, 1.4, 1.5, Math.sin(u * Math.PI))
    }
  }

  // ---- the ally ----
  private beast(sim: Simulation, dt: number, a: Simulation['satchel']['ally'], camera: T.Camera) {
    // asked for as soon as you carry a whistle on a key, so the animal is there when it is called
    const wanted = a || (sim.j.bar.includes('caiman_whistle') && sim.j.inventory.caiman_whistle > 0)
    if (this.caiman) this.caiman.root.visible = !!a
    if (!a) {
      if (wanted && !this.caiman) requestCreature('crocodile', this.low)
      return
    }
    if (!this.caiman) {
      const model = requestCreature('crocodile', this.low)
      if (typeof model === 'string') return
      this.caiman = new CreatureActor(model)
      this.root.add(this.caiman.root)
    }
    const { caiman, pose } = this, swell = clamp(a.age * 4) * clamp(a.left * 3)
    if (a.age <= dt * 1.5) caiman.reset()
    caiman.root.position.set(a.x, a.y - (1 - swell) * 0.4, a.z)
    caiman.root.rotation.y = -a.yaw
    caiman.look(Math.max(0.01, 0.72 * (0.4 + 0.6 * swell)), 1, 0xc9d6a0, 1.25) // a caiman is smaller and greener than the crocodile whose body it borrows
    pose.speed = a.speed
    pose.wind01 = a.lunge > 0.1 ? 1 - (a.lunge - 0.1) / 0.18 : -1
    pose.dash01 = a.lunge > 0 && a.lunge <= 0.1 ? 1 - a.lunge / 0.1 : -1
    pose.dist = Math.hypot(camera.position.x - a.x, camera.position.z - a.z)
    caiman.pose(dt, pose, !this.low && pose.dist < 25)
  }
}

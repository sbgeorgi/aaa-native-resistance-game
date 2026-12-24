// Draws the deep line: rope, plates, weight and the light on the next plate, and what a diver or a body surfer sees around him.
// WaterView owns one and hands it the model loader.
import * as T from 'three'
import type { Simulation } from '../simulation'
import { clamp, dist, step } from '../world'

export type Put = (id: string, x: number, y: number, z: number, ry?: number, rx?: number, rz?: number, s?: number) => T.Object3D | null

const GLINTS = 10
/** How far below the sea a diver `d` metres down is drawn: the plates hang where his hands reach them */
const under = (d: number) => -d + 0.1

export class LineView {
  private readonly rope: T.Mesh
  /** The longer rope down the blue hole */
  private readonly shaft: T.Mesh
  private readonly ring: T.Mesh
  private readonly glow: T.Mesh
  private readonly weight: T.Mesh
  private readonly veil: T.Mesh
  private readonly vee: T.Mesh
  private readonly veeK = { value: 0 }
  private readonly spot = { x: 0, z: 0 }
  private readonly glints: T.Points
  private readonly glintPos = new Float32Array(GLINTS * 3)
  private readonly veilK = { value: 0 }
  private readonly foamT = { value: 0 }
  private readonly lit = new T.Color()
  private t = 0
  private school = 0
  private readonly home = { x: 0, y: 0, z: 0 }

  constructor(readonly root: T.Object3D, readonly put: Put, readonly low: boolean) {
    // a hemp rope, banded every metre so depth can be read off it
    const cord = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
    const rope = (long: number) => {
      const hemp = new T.CylinderGeometry(0.045, 0.045, long, 7, long * 4, true).translate(0, -long / 2, 0), col = new Float32Array(hemp.attributes.position.count * 3)
      for (let i = 0; i < col.length / 3; i++) {
        const y = -hemp.attributes.position.getY(i), band = Math.abs((y % 1) - 0.5) > 0.36, dim = 1 - clamp(y / (long + 2)) * 0.5
        col.set(band ? [0.9 * dim, 0.34 * dim, 0.16 * dim] : [0.78 * dim, 0.66 * dim, 0.42 * dim], i * 3)
      }
      hemp.setAttribute('color', new T.BufferAttribute(col, 3))
      return new T.Mesh(hemp, cord)
    }
    this.rope = rope(14)
    this.shaft = rope(26)
    this.ring = new T.Mesh(new T.TorusGeometry(0.72, 0.035, 8, 48).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffd98a, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false }))
    this.ring.renderOrder = 999
    this.glow = new T.Mesh(new T.CylinderGeometry(0.62, 0.9, 2.2, 24, 1, true), new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      uniforms: { uK: { value: 0.3 } },
      // nothing at the sides: the light fades where the wall of the tube turns away from the eye
      vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vE; void main(){ vY=uv.y; vec4 m=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vE=-m.xyz; gl_Position=projectionMatrix*m; }',
      fragmentShader: 'uniform float uK; varying float vY; varying vec3 vN; varying vec3 vE; void main(){ float f=abs(dot(normalize(vN),normalize(vE))); float a=pow(sin(vY*3.14159),2.)*uK*pow(f,3.)*1.4; gl_FragColor=vec4(vec3(1.,0.78,0.42)*a,1.); }',
    }))
    this.glow.renderOrder = 999
    this.weight = new T.Mesh(new T.IcosahedronGeometry(0.24, 1), new T.MeshStandardMaterial({ color: 0x3b3a38, roughness: 0.6, metalness: 0.5 }))
    // the light goes with depth: the frame multiplies toward deep blue, least around the diver
    this.veil = this.screen(`uniform float uK; varying vec2 v; void main(){ float r=length((v-vec2(0.,0.05))*vec2(1.25,1.05));
      vec3 tint=mix(vec3(0.68,0.82,0.95),vec3(0.07,0.2,0.4),smoothstep(0.2,1.35,r)); gl_FragColor=vec4(mix(vec3(1.),tint,uK),1.); }`, { uK: this.veilK })
    const vm = this.veil.material as T.ShaderMaterial
    vm.blending = T.CustomBlending
    vm.blendSrc = T.ZeroFactor
    vm.blendDst = T.SrcColorFactor
    this.veil.renderOrder = 1000

    // foam on the sea round a swimmer, laid on the swell each frame: the curl that carries a body surfer, and a broken V off the feet
    const foam = (cols: number, rows: number, uK: { value: number }, body: string) => {
      const g = new T.PlaneGeometry(1, 1, cols, rows)
      ;(g.attributes.position as T.BufferAttribute).setUsage(T.DynamicDrawUsage)
      const m = new T.Mesh(g, new T.ShaderMaterial({
        transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { uT: this.foamT, uK },
        vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `uniform float uT; uniform float uK; varying vec2 v;
          float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
          float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
          void main(){ ${body} }`,
      }))
      m.frustumCulled = false
      m.renderOrder = 5
      return m
    }
    // 4.8 m across and 5 m long behind the feet
    this.vee = foam(20, 24, this.veeK, `
      float x=abs(v.x-0.5)*4.8, d=v.y*5.;
      float f=n(vec2((v.x-0.5)*52.,d*9.-uT*5.))*0.55+n(vec2((v.x-0.5)*120.,d*23.-uT*9.))*0.45;
      float arm=exp(-pow((x-0.2-d*0.2+(n(vec2(d*2.6-uT*2.,v.x*3.))-0.5)*0.26)/(0.05+d*0.02),2.))*pow(1.-v.y,2.4);
      float kick=(1.-smoothstep(0.05,0.34,x))*(1.-smoothstep(0.1,1.5,d));
      float a=smoothstep(0.5,0.68,f+arm*0.1+kick*0.08)*max(arm,kick*0.7)*smoothstep(0.,0.04,v.y)*uK;
      gl_FragColor=vec4(mix(vec3(0.62,0.8,0.84),vec3(0.95,0.99,1.),f),a*0.8);`)

    const dot = typeof document === 'undefined' ? null : document.createElement('canvas')
    if (dot) {
      dot.width = dot.height = 64
      const g = dot.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
      r.addColorStop(0, 'rgba(255,255,255,1)')
      r.addColorStop(0.2, 'rgba(255,226,150,0.9)')
      r.addColorStop(1, 'rgba(255,190,80,0)')
      g.fillStyle = r
      g.fillRect(0, 0, 64, 64)
      g.fillStyle = 'rgba(255,250,225,0.9)'
      g.fillRect(31, 4, 2, 56)
      g.fillRect(4, 31, 56, 2)
    }
    const pts = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(this.glintPos, 3).setUsage(T.DynamicDrawUsage))
    this.glints = new T.Points(pts, new T.PointsMaterial({ map: dot ? new T.CanvasTexture(dot) : null, size: 0.75, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending, fog: false }))
    this.glints.frustumCulled = false
    this.glints.renderOrder = 999
    for (const o of [this.rope, this.shaft, this.ring, this.glow, this.weight, this.veil, this.vee, this.glints]) (o.visible = false), root.add(o)
  }

  private screen(fragment: string, uniforms: Record<string, { value: number }>) {
    const m = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms, fragmentShader: fragment,
      vertexShader: 'varying vec2 v; void main(){ v=position.xy; gl_Position=vec4(position.xy,0.,1.); }',
    }))
    m.frustumCulled = false
    return m
  }

  sync(s: Simulation, dt: number) {
    this.t += dt
    const j = s.j, w = s.water, d = w.line.dive, sea = s.surface(j)
    const down = s.diving ? Math.max(0, sea - 0.74 - s.y) : 0
    this.veilK.value += (clamp((down - 1.5) / 10) * 0.8 - this.veilK.value) * clamp(dt * 3)
    this.veil.visible = this.veilK.value > 0.02
    this.hang(s)
    this.wave(s)
    this.fish(s, down, dt)
    // a practised diver notices what lies shut on the floor from farther off
    let n = 0
    if (s.diving && !d) {
      const reach = 5 + 1.4 * w.level('dive')
      for (const o of s.deep.things) {
        if (n >= GLINTS) break
        if (o.state !== 'ready' || o.kind === 'airbell' || o.kind === 'vent' || o.kind === 'ray' || dist(j, o) > reach || dist(j, o) < 2) continue
        this.glintPos.set([o.x, o.y + 0.9 + 0.12 * Math.sin(this.t * 2 + n), o.z], n++ * 3)
      }
    }
    this.glints.visible = n > 0
    if (n) {
      this.glints.geometry.setDrawRange(0, n)
      this.glints.geometry.attributes.position.needsUpdate = true
      ;(this.glints.material as T.PointsMaterial).size = 0.6 + 0.2 * Math.sin(this.t * 3.4)
    }
  }

  /** The buoys, ropes and plates of the lines off this island, when they are near enough to see. The blue hole's buoy is red */
  private hang(s: Simulation) {
    const d = s.water.line.dive, site = d?.site ?? s.location, t = this.t
    const harbour = s.water.line.spot(site), hole = s.water.line.spot(site, true)
    // plates and lights for the rope being dived, else the nearer one
    const spot = d ? (d.hole ? hole : harbour) : hole && (!harbour || dist(s.j, hole.at) < dist(s.j, harbour.at)) ? hole : harbour
    this.ring.visible = this.glow.visible = this.weight.visible = this.rope.visible = this.shaft.visible = false
    for (const [o, mesh, long] of [[harbour, this.rope, 14], [hole, this.shaft, 26]] as const) {
      if (!o || dist(s.j, o.at) >= 220) continue
      const top = s.surface(o.at), floor = s.floor(o.at)
      this.put(o === hole ? 'race-buoy' : 'race-buoy-blue', o.at.x, top - 0.05, o.at.z, t * 0.1, 0.05 * Math.sin(t * 1.3), 0.06 * Math.sin(t * 1.1), 0.8)
      mesh.visible = true
      mesh.position.set(o.at.x, top, o.at.z)
      mesh.scale.y = (top - floor) / long
    }
    if (!spot || dist(s.j, spot.at) >= 220) return
    const { x, z } = spot.at, floor = s.floor(spot.at)
    this.weight.visible = true
    this.weight.position.set(x, floor + 0.2, z)
    if (dist(s.j, spot.at) > 70) return
    for (let k = 0; k < spot.plates.length; k++) {
      // the plate the rope passes through, turned a little each so their marks can be told apart
      this.put('dive-plate', x, under(spot.plates[k]), z, k * 1.3 + 0.15 * Math.sin(t * 0.6 + k), 0.03 * Math.sin(t + k), 0.03 * Math.cos(t * 0.8 + k), k === spot.plates.length - 1 ? 0.95 : 0.7)
    }
    this.put('pearl-basket', x + 0.75, floor, z + 0.3, 0.7)
    // the light stands on the next plate to reach; on the way up it goes back to the surface
    const next = d && d.phase !== 'up' && d.plate < spot.plates.length ? d.plate : d ? -1 : 0
    if (next < 0) return
    const y = under(spot.plates[next]), beat = 0.5 + 0.5 * Math.sin(t * 3.4)
    this.ring.visible = this.glow.visible = true
    this.ring.position.set(x, y + 0.08, z)
    this.ring.scale.setScalar(1 + 0.1 * beat)
    ;(this.ring.material as T.MeshBasicMaterial).color.copy(this.lit.setHex(0xffd98a)).multiplyScalar(0.7 + 0.5 * beat)
    this.glow.position.set(x, y + 0.2, z)
    ;(this.glow.material as T.ShaderMaterial).uniforms.uK.value = 0.16 + 0.1 * beat
  }

  private wave(s: Simulation) {
    const w = s.water, up = s.swimming && !s.diving, k = up ? Math.max(w.ride, w.face * 0.3) : 0
    const run = up ? clamp((s.speed - 0.7) / 2.5) * (0.6 + 0.4 * k) : 0
    this.veeK.value = run
    this.foamT.value = this.t % 100
    this.vee.visible = run > 0.03
    const j = s.j, fx = Math.sin(s.facing), fz = -Math.cos(s.facing)
    if (this.vee.visible) {
      const pos = this.vee.geometry.attributes.position as T.BufferAttribute, uv = this.vee.geometry.attributes.uv
      for (let i = 0; i < pos.count; i++) {
        const u = (uv.getX(i) - 0.5) * 4.8, back = 0.75 + uv.getY(i) * 5
        this.spot.x = j.x - fx * back - fz * u
        this.spot.z = j.z - fz * back + fx * u
        pos.setXYZ(i, this.spot.x, s.surface(this.spot) + 0.08, this.spot.z)
      }
      pos.needsUpdate = true
    }
  }

  /** A school keeps a diver company: it drifts after him and circles slowly */
  private fish(s: Simulation, down: number, dt: number) {
    this.school = clamp(this.school + (down > 2 ? dt : -dt))
    if (this.school <= 0) return
    const h = this.home, at = s.water.line.dive?.at ?? step(s.j, s.j.yaw, 6)
    if (this.school < dt * 1.5) Object.assign(h, { x: at.x, y: s.y, z: at.z })
    const k = clamp(dt * 0.6)
    h.x += (at.x - h.x) * k
    h.y += (s.y + 0.6 - h.y) * k
    h.z += (at.z - h.z) * k
    const n = this.low ? 7 : 16
    for (let i = 0; i < n; i++) {
      const lane = (i * 0.618) % 1, a = this.t * (0.2 + 0.1 * lane) * (i % 5 === 0 ? -1 : 1) + i * 2.4, r = 3.2 + lane * 4.2
      const x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r, dir = i % 5 === 0 ? -1 : 1
      const y = Math.min(-1, Math.max(s.floor({ x, z }) + 0.5, h.y - 1.2 + ((i * 0.381) % 1) * 3 + 0.3 * Math.sin(this.t * 0.9 + i)))
      this.put(i < n * 0.7 ? 'fish-yellowtail' : 'fish-bonefish', x, y, z, Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir), 0, 0, (0.38 + 0.3 * ((i * 0.731) % 1)) * this.school)
    }
  }

  dispose() {
    ;(this.glints.material as T.PointsMaterial).map?.dispose()
  }
}

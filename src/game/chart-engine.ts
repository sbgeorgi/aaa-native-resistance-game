// Tactical chart inspired by the earlier Araya fallback. It views the same live simulation as WebGL.
import type { Callbacks, Frame } from './engine'
import type { Journey } from './journey'
import { Input } from './input'
import { Simulation, type Panel } from './simulation'
import { EXTENT, clamp, dist, type Point } from './world'
import { sound } from './sound'
import { isRanged } from './combat'
import { strikeRange, strikeWidth } from './combat-flow'
import type { ScenarioId } from '@/lib/trials'

export class Engine {
  readonly sim: Simulation
  private abort = new AbortController()
  private raf = 0
  private previous = 0
  private lastUi = 0
  private w = 0
  private h = 0
  private scale = 1
  private static context(canvas: HTMLCanvasElement) { const c = canvas.getContext('2d'); if (!c) throw new Error('Canvas unavailable'); return c }
  static async make(canvas: HTMLCanvasElement, j: Journey, cb: Callbacks, signal: AbortSignal, mode?: ScenarioId) {
    cb.progress(.20)
    const chart = new Image(); chart.src = '/art/chart.webp'
    await chart.decode()
    if (signal.aborted) return
    const engine = new Engine(canvas, this.context(canvas), chart, j, cb, mode)
    cb.progress(1)
    return engine
  }
  private constructor(private canvas: HTMLCanvasElement, private g: CanvasRenderingContext2D, private chart: HTMLImageElement, j: Journey, private cb: Callbacks, mode?: ScenarioId) {
    const input = new Input(canvas, () => j.settings, (action) => this.pause(action as Panel))
    this.sim = new Simulation(j, input, cb.open, mode)
    input.enabled = () => !this.sim.paused
    const options = { signal: this.abort.signal }
    window.addEventListener('blur', () => this.pause('pause'), options)
    window.addEventListener('resize', () => this.draw(true), options)
    this.raf = requestAnimationFrame(this.tick)
    this.draw(true)
  }
  pause(panel: Panel) { if (!this.sim.paused) this.sim.menu({ type: panel }) }
  resume() { this.sim.paused = false; this.sim.input.reset(); this.sim.refresh(); this.previous = 0 }
  dispose() { this.abort.abort(); cancelAnimationFrame(this.raf); this.sim.input.dispose(); sound.situation(false) }
  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick)
    if (this.sim.paused) return
    const dt = this.previous ? Math.min(.045, (now - this.previous) / 1000) : .016
    this.previous = now
    this.sim.input.tick()
    let left = dt
    while (left > .0001 && !this.sim.paused) {
      const step = Math.min(.01667, left)
      this.sim.update(step); this.sim.input.clean(); left -= step
    }
    const ui = now - this.lastUi > 50
    this.draw(ui)
    if (ui) this.lastUi = now
  }
  private project(p: Point) {
    const x = 50 + (p.x - this.sim.j.x) * this.scale / this.w * 100, y = 50 + (p.z - this.sim.j.z) * this.scale / this.h * 100
    return { x: x / 100, y: y / 100, visible: x > 2 && x < 98 && y > 2 && y < 98, d: dist(p, this.sim.j) }
  }
  private draw(ui: boolean) {
    const s = this.sim, j = s.j, g = this.g
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, dpr = Math.min(devicePixelRatio, 2)
    if (this.canvas.width !== Math.round(w*dpr) || this.canvas.height !== Math.round(h*dpr)) { this.canvas.width = Math.round(w*dpr); this.canvas.height = Math.round(h*dpr) }
    this.w = Math.max(1,w); this.h = Math.max(1,h)
    this.scale = Math.min(w,h) / (s.sailing ? 147 : s.swimming ? 82 : s.inBattle ? 41 : 92)
    g.setTransform(dpr,0,0,dpr,0,0)
    g.fillStyle = '#162e34'; g.fillRect(0,0,w,h)
    g.save(); g.translate(w/2-j.x*this.scale,h/2-j.z*this.scale); g.scale(this.scale,this.scale)
    g.globalAlpha = .95
    g.drawImage(this.chart,-EXTENT/2,-EXTENT/2,EXTENT,EXTENT)
    g.globalAlpha = 1
    g.strokeStyle = '#8bb4b332'; g.lineWidth = 1 / this.scale
    const n = s.sailing ? 20 : 10
    for (let x = Math.floor((j.x - w / this.scale) / n) * n; x < j.x + w / this.scale; x += n) { g.beginPath(); g.moveTo(x,j.z-h/this.scale); g.lineTo(x,j.z+h/this.scale); g.stroke() }
    for (let z = Math.floor((j.z - h / this.scale) / n) * n; z < j.z + h / this.scale; z += n) { g.beginPath(); g.moveTo(j.x-w/this.scale,z); g.lineTo(j.x+w/this.scale,z); g.stroke() }
    function dot(p: Point, radius: number, fill: string, stroke = '#101819') { g.beginPath(); g.arc(p.x,p.z,radius,0,Math.PI*2); g.fillStyle=fill; g.fill(); g.strokeStyle=stroke; g.lineWidth=.18; g.stroke() }
    function arrow(p: Point, yaw: number, big: number, color: string) {
      g.save(); g.translate(p.x,p.z); g.rotate(yaw); g.beginPath(); g.moveTo(0,-big*1.24); g.lineTo(big*.65,big*.63); g.lineTo(0,big*.37); g.lineTo(-big*.65,big*.63); g.closePath()
      g.fillStyle=color; g.fill(); g.strokeStyle='#0c1618'; g.lineWidth=.17; g.stroke(); g.restore()
    }
    if (s.field?.goal) {
      const goal=s.field.goal; dot(goal,.78,'#f3cf8a')
      g.setLineDash([.49,.81]); g.beginPath(); g.moveTo(j.x,j.z); g.lineTo(goal.x,goal.z); g.lineWidth=.17; g.strokeStyle='#e7c789d9'; g.stroke(); g.setLineDash([])
    }
    for (const boat of s.traffic.vessels) if (dist(boat,j) < 115) arrow(boat, boat.yaw, boat.type >= 4 ? 3.0 : 1.0, '#bbd2bf')
    for (const m of s.combat.live) {
      if (m.wind > 0) {
        // the same reach and arc the hit check uses
        const ranged = isRanged(m), arc = strikeWidth(m.heavy, ranged, dist(m, j)), direction = m.intent-Math.PI/2
        g.beginPath(); g.moveTo(m.x,m.z); g.arc(m.x,m.z,strikeRange(m.range,m.heavy,ranged),direction-arc,direction+arc); g.closePath();g.fillStyle=m.heavy?'#ff7a4b59':'#efcc8966';g.fill()
      }
      arrow(m,m.yaw,m.boat?4.6:1.04,'#ef8a76')
    }
    if (s.sailing) {
      if (s.marine.hook) { const end=s.marine.hook.float;g.beginPath();g.moveTo(j.x,j.z);g.lineTo(end.x,end.z);g.strokeStyle='#eac995';g.lineWidth=.12;g.stroke();dot(end,.74,'#f98b52') }
      if (s.field?.mode==='broadside') for (const sign of [-1,1]) {
        const x = s.boatYaw-Math.PI/2+sign*Math.PI/2
        g.beginPath();g.moveTo(j.x,j.z);g.arc(j.x,j.z,40,x-.64,x+.64);g.closePath();g.fillStyle='#b4d9c916';g.fill()
      }
    }
    arrow(j,s.facing,s.sailing ? 3.25 : 1.23,'#f8de9c')
    g.restore()
    g.fillStyle = '#e6cea0'; g.font = '600 10px Manrope'; g.fillText('N ↑', w - 46, 85)
    if (!ui) return
    const frame: Frame = { labels: [], fps: 0 }
    if (s.goal) frame.marker = this.project(s.goal)
    for (const m of s.combat.live) {
      const p=this.project(m)
      if(p.visible) frame.labels.push({...p, y:p.y-.03, name:m.name, danger:true, health:m.hp/m.max, warning:m.wind>0, heavy:m.heavy})
    }
    this.cb.frame(frame)
  }
}

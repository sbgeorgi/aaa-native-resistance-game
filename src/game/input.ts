import { clamp, type Point } from './world'
import { binds, type Action, type Settings } from './catalog'
import { ZONE_KEYS, type Zone } from './zones'
export type Control = Action | 'attack' | 'guard' | 'touchFocus' | 'lookLeft' | 'lookRight' | 'lookUp' | 'lookDown' | 'zoneTop' | 'zoneLeft' | 'zoneRight' | 'zoneLow' | 'zoneThrust'
export const ZONE_CONTROL: Record<Zone, Control> = { top: 'zoneTop', left: 'zoneLeft', right: 'zoneRight', low: 'zoneLow', thrust: 'zoneThrust' }
const ARROWS: Record<string, Control> = { arrowup: 'lookUp', arrowdown: 'lookDown', arrowleft: 'lookLeft', arrowright: 'lookRight' }
// The bound control for a key press. A non-Latin layout (e.key is not a-z/0-9) falls back to the physical key for movement.
export function controlFor(key: string, code: string, b: Settings['binds']): Control | undefined {
  const zone = (Object.keys(ZONE_KEYS) as Zone[]).find((z) => ZONE_KEYS[z] === key)
  const hit = (Object.keys(binds) as Action[]).find((v) => key === b[v]) ?? (zone ? ZONE_CONTROL[zone] : undefined) ?? ARROWS[key]
  if (!hit && (key === 'tab' || key === 'm')) return 'atlas' // the map keeps both keys unless you gave them to something else
  if (hit || /^[a-z0-9]$/.test(key) || !/^Key[A-Z]$/.test(code)) return hit
  return (['forward', 'back', 'left', 'right'] as Action[]).find((v) => b[v] === code.slice(3).toLowerCase())
}
export class Input {
  keys = new Set<Control>()
  press = new Set<Control>()
  release = new Set<Control>()
  axis: Point = { x: 0, z: 0 }
  // Pointer drag since the last press, read by Combat for flick aim
  flick: Point = { x: 0, z: 0 }
  spin = 0
  pitch = 0
  wheel = 0
  wheelTime = 0
  zoom = 0
  private abort = new AbortController()
  private drag?: { id: number; x: number; y: number; distance: number; button: number; start: number; tap?: (() => void) | null; touch?: boolean }
  enabled = () => false
  /** What a click at this window point does instead of a strike (a chest under the pointer), if anything */
  pick: (x: number, y: number) => (() => void) | null = () => null
  constructor(canvas: HTMLCanvasElement, settings: () => Settings, menu: (action: Action) => void) {
    const opt = { signal: this.abort.signal }
    const action = (e: KeyboardEvent) => controlFor(e.key.toLowerCase(), e.code, settings().binds)
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.enabled() || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLElement && e.target.matches('input, select, textarea, [contenteditable]')) return
        if (e.key === 'Escape') {
          e.preventDefault()
          menu('pause')
          return
        }
        const c = action(e)
        if (!c) return
        e.preventDefault()
        if (e.repeat) return
        if (c === 'pause' || c === 'atlas' || c === 'journal' || c === 'inventory') {
          menu(c)
          return
        }
        if (settings().toggle && (c === 'crouch' || c === 'sprint') && this.keys.has(c)) {
          this.up(c)
          if (c === 'sprint') this.press.add(c) // a letting-go tap is still a paddle stroke on the beat
        } else this.down(c)
      },
      opt,
    )
    window.addEventListener(
      'keyup',
      (e) => {
        const a = action(e)
        if (settings().toggle && (a === 'sprint' || a === 'crouch')) return
        if (a) this.up(a)
      },
      opt,
    )
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opt)
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.enabled() || this.drag) return
        canvas.setPointerCapture(e.pointerId)
        this.drag = {
          touch: e.pointerType === 'touch',
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          distance: 0,
          button: e.button,
          start: performance.now(),
          tap: e.button ? null : this.pick(e.clientX, e.clientY),
        }
        if (e.button === 2) this.down('guard')
        if (e.button === 1) { // middle button: the front kick, never the browser's autoscroll
          e.preventDefault()
          this.down('kick')
        }
      },
      opt,
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        const d = this.drag
        if (!this.enabled()) return
        // Mouse hover (no button) picks the attack zone, as in the combat lab; drags keep turning the camera
        if (!d) {
          if (e.pointerType === 'mouse') {
            this.flick.x += e.movementX
            this.flick.z += e.movementY
            canvas.style.cursor = this.pick(e.clientX, e.clientY) ? 'pointer' : ''
          }
          return
        }
        if (e.pointerId !== d.id) return
        const dx = e.clientX - d.x,
          dy = e.clientY - d.y
        d.x = e.clientX
        d.y = e.clientY
        d.distance += Math.abs(dx) + Math.abs(dy)
        const speed = (0.0015 + settings().sensitivity * 0.000065) * (e.pointerType === 'touch' ? 1.36 : 1)
        // RMB held: the drag aims the guard instead of turning the camera
        if (this.keys.has('guard')) {
          this.flick.x += dx
          this.flick.z += dy
        } else if (!this.keys.has('attack')) {
          this.spin += dx * speed
          this.pitch += dy * speed * 0.72
        }
      },
      opt,
    )
    const end = (e: PointerEvent) => {
      const d = this.drag
      if (d?.id !== e.pointerId) return
      if (d.button === 2) this.up('guard')
      if (d.button === 1) this.up('kick')
      if (d.button === 0) {
        if (this.keys.has('attack')) {
          this.up('attack')
          if (e.type !== 'pointerup') this.release.delete('attack')
        } else if (d.distance < 10 && this.enabled() && e.type === 'pointerup') {
          if (d.tap) d.tap()
          else {
            this.down('attack')
            this.up('attack')
          }
        }
      }
      this.drag = undefined
    }
    canvas.addEventListener('pointerup', end, opt)
    canvas.addEventListener('pointercancel', end, opt)
    canvas.addEventListener('lostpointercapture', end, opt)
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        if (this.enabled() && performance.now() - this.wheelTime > 140) {
          this.wheel = Math.sign(e.deltaY)
          this.wheelTime = performance.now()
        }
      },
      { ...opt, passive: false },
    )
  }
  // Touch Strike button: the thumb's offset from where it landed aims the zone. Opt-in, so desktop flick is unchanged
  thumb(dx: number, dz: number) {
    this.flick.x = dx
    this.flick.z = dz
  }
  steer(x: number, z: number) {
    this.axis = { x, z }
  }
  cycle() {
    this.wheel = 1
  }
  down(k: Control) {
    if (!this.keys.has(k)) this.press.add(k)
    this.keys.add(k)
  }
  up(k: Control) {
    if (this.keys.delete(k)) this.release.add(k)
  }
  holding(k: Control) {
    return this.keys.has(k)
  }
  hit(k: Control) {
    return this.press.delete(k)
  }
  lifted(k: Control) {
    return this.release.delete(k)
  }
  get x() {
    return clamp(Number(this.holding('right')) - Number(this.holding('left')) + this.axis.x, -1, 1)
  }
  get z() {
    return clamp(Number(this.holding('forward')) - Number(this.holding('back')) + this.axis.z, -1, 1)
  }
  tick() {
    const d = this.drag
    if (d && !d.button && !d.tap && d.distance < 10 && performance.now() - d.start > (d.touch ? 120 : 85)) this.down('attack')
  }
  reset() {
    this.keys.clear()
    this.press.clear()
    this.release.clear()
    this.drag = undefined
    this.axis = { x: 0, z: 0 }
    this.flick = { x: 0, z: 0 }
    this.spin = this.pitch = this.wheel = 0
  }
  clean() {
    this.press.clear()
    this.release.clear()
    this.spin = 0
    this.pitch = 0
    this.wheel = 0
  }
  dispose() {
    this.reset()
    this.abort.abort()
  }
}

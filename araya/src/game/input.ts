import { sound } from './sound'
import type { Action, GameEvent } from './state'

type Pointer = { id: number; x: number; y: number; moved: number }
const shortcuts: Record<string, Action> = {
  Space: 'jump',
  KeyE: 'use',
  KeyQ: 'surge',
  KeyF: 'cast',
  KeyV: 'camera',
}

export class Input {
  keys = new Set<string>()
  actions = new Set<Action>()
  stickX = 0
  stickY = 0
  hold = false
  dx = 0
  dy = 0
  private enabled = false
  private pointer?: Pointer
  private canvas: HTMLCanvasElement
  private event: (e: GameEvent) => void
  private listeners = new AbortController()

  constructor(canvas: HTMLCanvasElement, event: (e: GameEvent) => void) {
    this.canvas = canvas
    this.event = event
    const options = { signal: this.listeners.signal }
    window.addEventListener('keydown', this.down, options)
    window.addEventListener('keyup', this.up, options)
    window.addEventListener('blur', this.blur, options)
    document.addEventListener('visibilitychange', this.visibility, options)
    document.addEventListener('pointerlockchange', this.lock, options)
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), options)
    canvas.addEventListener('pointerdown', this.begin, options)
    canvas.addEventListener('pointermove', this.move, options)
    window.addEventListener('pointerup', this.end, options)
    window.addEventListener('pointercancel', this.end, options)
  }

  press(action: Action) {
    if (this.enabled) this.actions.add(action)
  }
  has(...keys: string[]) {
    return keys.some((k) => this.keys.has(k))
  }
  toggle(active: boolean) {
    this.enabled = active
    this.keys.clear()
    this.actions.clear()
    this.pointer = undefined
    this.stickX = this.stickY = this.dx = this.dy = 0
    this.hold = false
    if (!active && document.pointerLockElement === this.canvas) document.exitPointerLock()
  }

  private visibility = () => {
    if (document.hidden) this.blur()
  }
  private blur = () => {
    if (this.enabled) this.event('pause')
  }
  private lock = () => {
    if (this.enabled && !document.pointerLockElement) this.event('pause')
  }
  private down = (e: KeyboardEvent) => {
    if (!this.enabled || e.metaKey || e.altKey || e.ctrlKey) return
    if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
    if (e.repeat) return
    if (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'Tab') return this.event('pause')
    if (e.code === 'KeyM') return this.event('map')
    if (shortcuts[e.code]) this.press(shortcuts[e.code])
    this.keys.add(e.code)
  }
  private up = (e: KeyboardEvent) => {
    this.keys.delete(e.code)
  }
  private begin = (e: PointerEvent) => {
    if (!this.enabled || this.pointer) return
    sound.start()
    this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }
    if (e.pointerType === 'mouse') {
      if (!document.pointerLockElement && e.button === 0) {
        try {
          this.canvas.requestPointerLock?.()?.catch(() => {})
        } catch {
          /* Drag look also works in embedded players. */
        }
      }
      if (e.button === 0) {
        this.press('cast')
        this.hold = true
      }
    }
    // Mouse lock and pointer capture are mutually exclusive, even while the lock request is pending.
    if (e.pointerType !== 'mouse' && !document.pointerLockElement) this.canvas.setPointerCapture(e.pointerId)
  }
  private move = (e: PointerEvent) => {
    if (!this.enabled) return
    if (document.pointerLockElement === this.canvas) {
      this.dx += e.movementX
      this.dy += e.movementY
    } else if (this.pointer?.id === e.pointerId) {
      const p = this.pointer,
        mult = e.pointerType === 'touch' ? 1.69 : 1.3
      this.dx += (e.clientX - p.x) * mult
      this.dy += (e.clientY - p.y) * mult
      p.moved += Math.hypot(e.clientX - p.x, e.clientY - p.y)
      p.x = e.clientX
      p.y = e.clientY
    }
  }
  private end = (e: PointerEvent) => {
    if (this.pointer?.id !== e.pointerId) return
    if (e.pointerType !== 'mouse' && this.pointer.moved < 9 && e.type === 'pointerup') this.press('cast')
    this.hold = false
    this.pointer = undefined
  }
  dispose() {
    this.toggle(false)
    this.listeners.abort()
  }
}

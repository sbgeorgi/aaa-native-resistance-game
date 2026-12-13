import { clamp, type Action } from './world'

const actionKeys: Record<string, Action> = { KeyR: 'dodge', KeyQ: 'sun', KeyE: 'interact', Space: 'jump', KeyF: 'cast' }

export class Controls {
  private down = new Set<string>()
  private keys = new Set<Action>()
  private pointer?: { id: number; x: number; y: number; delta: number }
  private listeners = new AbortController()
  stickX = 0
  stickY = 0
  turn = 0
  tilt = 0
  active = false
  firstPerson = false
  engaged = false
  constructor(canvas: HTMLCanvasElement) {
    const { signal } = this.listeners
    window.addEventListener('blur', () => this.reset(this.active), { signal })
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.active || e.metaKey || e.ctrlKey || e.altKey) return
        if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
        this.down.add(e.code)
        if (e.code === 'KeyV' && !e.repeat) this.firstPerson = !this.firstPerson
        if (actionKeys[e.code] && !e.repeat) this.press(actionKeys[e.code])
      },
      { signal },
    )
    window.addEventListener('keyup', (e) => this.down.delete(e.code), { signal })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.active || this.pointer) return
        this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, delta: 0 }
        canvas.setPointerCapture(e.pointerId)
      },
      { signal },
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        const p = this.pointer
        if (!p || p.id !== e.pointerId) return
        const dx = e.clientX - p.x,
          dy = e.clientY - p.y
        this.turn += (dx / Math.min(1090, innerWidth)) * 3.46
        this.tilt += (dy / Math.min(720, innerHeight)) * 2.42
        p.delta += Math.abs(dx) + Math.abs(dy)
        p.x = e.clientX
        p.y = e.clientY
      },
      { signal },
    )
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== this.pointer?.id) return
        if (this.pointer.delta < 7 && e.button === 0) this.press('cast')
        this.pointer = undefined
      },
      { signal },
    )
    canvas.addEventListener(
      'pointercancel',
      () => {
        this.pointer = undefined
      },
      { signal },
    )
  }
  dispose() {
    this.listeners.abort()
  }
  reset(active: boolean) {
    this.active = active
    this.down.clear()
    this.keys.clear()
    this.turn = this.tilt = this.stickX = this.stickY = 0
    this.pointer = undefined
  }
  press(action: Action) {
    this.engaged = true
    if (this.active) this.keys.add(action)
  }
  take(action: Action) {
    const pressed = this.keys.delete(action)
    return pressed || (action === 'cast' && (this.down.has('KeyF') || this.down.has('TouchCast')))
  }
  cast(hold: boolean) {
    if (hold) {
      this.press('cast')
      this.down.add('TouchCast')
    } else this.down.delete('TouchCast')
  }
  read(dt: number) {
    const k = (a: string) => (this.down.has(a) ? 1 : 0)
    const x = clamp(k('KeyD') - k('KeyA') + this.stickX, -1, 1)
    const z = clamp(k('KeyW') - k('KeyS') + this.stickY, -1, 1)
    if (x || z) this.engaged = true
    const spin = (k('ArrowRight') - k('ArrowLeft')) * dt * 1.96 + this.turn
    const tilt = (k('ArrowDown') - k('ArrowUp')) * dt * 1.14 + this.tilt
    const sprint = !!k('ShiftLeft') || !!k('ShiftRight') || Math.hypot(this.stickX, this.stickY) > 0.8
    this.turn = this.tilt = 0
    return { x, z, spin, tilt, sprint }
  }
}

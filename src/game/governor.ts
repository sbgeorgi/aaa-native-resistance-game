// Resolution rules: which part of the screen's own size the world is drawn at. Pure: no three.js, no clock of its own.
// Checked by tools/resolution-check.cjs.

/** Drawn size over screen size, per side. One step is about 12 percent of the pixels. */
export const STEPS = [1, 0.94, 0.88, 0.83, 0.78, 0.73, 0.69, 0.65, 0.61, 0.57, 0.54, 0.5, 0.46, 0.42]

const WINDOW = 500 // ms of frames per judgement
const HIGH = 0.92, AIM = 0.82, LOW = 0.8 // share of the goal the card may use: step down above, land at, step up below
const FIXED = 0.3 // share of the card's time that does not follow the pixels (measured: 8 % sea, 36 % village)
const RING = 160

const cost = (from: number, to: number) => FIXED + (1 - FIXED) * (to * to) / (from * from)
const byNumber = (a: number, b: number) => a - b

export class Governor {
  at = 0
  /** last finished GPU timer answer, ms; -1 = none */
  gpuMs = -1
  /** the screen's own frame interval, ms; 0 = not known yet */
  refresh = 0
  /** true while the smallest allowed size still misses the goal badly: the only moment to give up grass blades */
  struggling = false
  private soft = 0
  private hard = 0
  private gaps: number[] = []
  private gpus: number[] = []
  private time = 0
  private cpu = 0
  private skip = 0 // ms still to ignore
  private over = 0 // windows in a row over the limit
  private room = 0 // ms in a row with room to grow
  private wait = 4000 // room needed before a step up; doubles when a step up had to be taken back
  private hold = 0 // ms during which steps down are off, because the last one bought nothing
  private holdNext = 30000
  private starved = 0
  private same = 0
  private long = 0
  private trial: { from: number; load: number; up: boolean; probe: boolean; age: number } | null = null

  /** out: screen pixels in millions. soft and hard: smallest world in millions, normally and when nothing else helps. start: step to begin with */
  configure(out: number, soft: number, hard: number, start = 0) {
    const last = (mp: number) => {
      let i = 0
      while (i + 1 < STEPS.length && STEPS[i + 1] ** 2 * out >= mp * 0.985) i++
      return i
    }
    this.soft = last(Math.min(out, soft))
    this.hard = Math.max(this.soft, last(Math.min(out, hard)))
    this.at = Math.min(start, this.soft)
    this.wait = 4000
    this.hold = 0
    this.holdNext = 30000
    this.starved = 0
    this.struggling = false
    this.pause(3000)
  }

  /** After a load, a return to the tab, a pause or a change of screen: what is measured now says nothing. */
  pause(ms = 1000) {
    this.skip = Math.max(this.skip, ms)
    this.clear()
    this.over = this.room = 0
    this.trial = null
  }

  private clear() {
    this.gaps.length = this.gpus.length = 0
    this.time = this.cpu = 0
  }

  /** The longest frame that still counts as 60 a second on this screen: two beats at 120, 144 and 165 Hz, one at 48 to 100 Hz. */
  get goal() {
    const r = this.refresh || 16.67
    return r * Math.max(1, Math.floor(17 / r))
  }

  /** One drawn frame. gap: ms since the last one, cpu: our own ms, gpu: ms of a finished timer query or -1. True when `at` changed. */
  frame(gap: number, cpu: number, gpu: number): boolean {
    if (gap < 125) this.long = 0
    if (gap > 250 && (++this.long < 5 || gap > 1000)) { // hidden tab, load, debugger; a run of them is a machine this slow
      this.pause()
      return false
    }
    if (this.skip > 0) {
      this.skip -= gap
      return false
    }
    if (this.gaps.length < RING) this.gaps.push(gap)
    if (gpu > 0 && this.gpus.length < RING) this.gpus.push(gpu)
    this.time += gap
    this.cpu += cpu
    if (this.time < WINDOW || this.gaps.length < 8) return false
    const was = this.at
    this.judge()
    this.clear()
    if (this.at === was) return false
    this.skip = 200 // timer answers of the old size are still under way
    this.over = this.room = 0
    return true
  }

  private judge() {
    const a = this.gaps.sort(byNumber), n = a.length, b = this.gpus.sort(byNumber)
    const span = this.time, mean = span / n, cpu = this.cpu / n, fast = a[Math.floor(n * 0.1)], mid = a[n >> 1], slow = a[Math.floor(n * 0.9)]
    const timed = b.length >= Math.min(8, n / 2), gpu = timed ? b[Math.floor(b.length * 0.75)] : -1
    // the screen's beat: no frame can be shorter. A longer one is believed only when neither processor explains it
    if (fast > 3 && fast < 17.5 && (!this.refresh || fast < this.refresh * 0.93)) this.refresh = fast
    else if (timed && gpu < 0.8 * (this.refresh || 16.67) && cpu < 0.8 * mid && slow - fast < 0.12 * mid && mid > (this.refresh || 16.67) * 1.08) {
      if (++this.same >= 3) {
        this.refresh = mid
        this.same = 0
      }
    } else this.same = 0
    const goal = this.goal, late = mean > goal * 1.12
    // without a timer the frame gap stands in, and only when our own code does not explain it
    const load = timed ? gpu / goal : late ? (cpu < 0.8 * mean ? mean / goal : 0.86) : 0.75
    this.hold -= span
    const t = this.trial
    if (t) {
      if (++t.age < 2) return
      this.trial = null
      if (t.up) {
        if (load > HIGH || (!timed && late)) {
          this.at = t.from
          this.wait = Math.min(300000, Math.max(this.wait * 2, t.probe ? 60000 : 0))
          return
        }
      } else if (t.load - load < 0.25 * t.load * (1 - cost(STEPS[t.from], STEPS[this.at]))) { // fewer pixels bought nothing: give them back
        this.at = t.from
        if (!timed && slow - fast < 0.12 * mid) this.refresh = mid // a steady beat that pixels do not change is the screen's own
        this.hold = this.holdNext
        this.holdNext = Math.min(300000, this.holdNext * 2)
        return
      }
    }
    if (load > HIGH) {
      this.room = 0
      if (this.hold > 0 || (++this.over < 2 && load < 1.3)) return
      let floor = this.soft
      if (this.at >= this.soft) {
        this.starved += span
        if (this.at > this.soft || (load > 1.2 && this.starved > 3000)) floor = this.hard
      }
      this.struggling = this.at >= this.hard && load > 1.5
      let to = this.at
      while (to < floor && load * cost(STEPS[this.at], STEPS[to]) > AIM) to++
      if (to > this.at) {
        this.trial = { from: this.at, load, up: false, probe: false, age: 0 }
        this.at = to
      }
      return
    }
    this.over = this.starved = 0
    if (load < 0.8) this.struggling = false
    if (this.at === 0) return
    // a cool card lowers its clock and then looks busier than it is: after a long calm time one step up is tried anyway
    const next = load * cost(STEPS[this.at], STEPS[this.at - 1]), probe = next > LOW
    if (probe && late) this.room = 0
    else this.room += span
    // far from the limit nothing can flicker, so a calm place gets its sharpness back quickly
    if (this.room >= (next <= 0.65 ? 2000 : probe ? Math.max(20000, this.wait) : this.wait)) {
      this.trial = { from: this.at, load, up: true, probe, age: 0 }
      this.at--
      this.room = 0
    }
  }
}

export const RESOLUTIONS = ['Auto', '100%', '85%', '75%', '67%', '50%']

/** Canvas pixels per CSS pixel: the screen's own, up to 3840x2160 in all. */
export const screenRatio = (w: number, h: number, dpr: number) => Math.min(dpr, Math.sqrt((3840 * 2160) / (w * h)))

/** Millions of pixels for a quality on a screen of `mp` million. `fixed` is the player's own choice per side, or null for Auto. */
export function plan(quality: string, setting: string | undefined, mp: number) {
  const fixed = setting && setting !== 'Auto' && RESOLUTIONS.includes(setting) ? parseInt(setting, 10) / 100 : null
  if (quality === 'Performance') return { fixed, out: fixed ? mp : Math.min(mp, 2.07), soft: 0.94, hard: 0.5, start: 0.94 }
  const high = quality === 'Cinematic'
  return { fixed, out: mp, soft: high ? 3.69 : 2.07, hard: high ? 2.07 : 1.17, start: 3.7 }
}

/** The first step that draws no more than `mp` of `out` million pixels. */
export function stepFor(mp: number, out: number) {
  let i = 0
  while (i + 1 < STEPS.length && STEPS[i] ** 2 * out > mp * 1.015) i++
  return i
}

/** Drawn size in pixels: exactly the screen at full scale, else multiples of 8 so the half-size targets line up. */
export function sizeFor(scale: number, w: number, h: number): [number, number] {
  const side = (n: number) => (scale >= 1 ? n : Math.min(n, Math.max(8, Math.round((n * scale) / 8) * 8)))
  return [side(w), side(h)]
}

/** How much larger the UI is drawn in a window of this many CSS pixels. The same steps are in panels.css. */
export const uiZoom = (w: number, h: number) => (w >= 3400 && h >= 1900 ? 2 : w >= 2900 && h >= 1600 ? 1.5 : w >= 2400 && h >= 1300 ? 1.25 : 1)

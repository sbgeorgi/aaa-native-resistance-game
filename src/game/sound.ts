type Settings = { volume: number; sound: boolean }

type Effect = 'hover' | 'select' | 'cast' | 'burst' | 'hit' | 'hurt' | 'bell' | 'clear' | 'water' | 'step' | 'slash' | 'parry' | 'chop' | 'clink' | 'crash'

// Small, locally synthesized score. The wind and surf have independent swells.
class Soundscape {
  private ctx?: AudioContext
  private master?: GainNode
  private listener?: BiquadFilterNode
  private location = 'title'
  private weather = 'Clear'
  private nextAmbient = 0
  private noise?: AudioBuffer
  private level = 0.65
  private enabled = true
  private nextNote = 0
  private scoreIndex = 0
  private inGame = false
  private danger = false
  private mutedByTab = false

  configure({ volume, sound }: Settings) {
    this.level = volume / 100
    this.enabled = sound
    this.gain()
  }
  focus(hidden: boolean) {
    this.mutedByTab = hidden
    this.gain()
  }
  environment(location: string, weather: string) {
    if (this.location === location && this.weather === weather) return
    this.location = location
    this.weather = weather
    this.nextAmbient = 0
    if (!this.ctx || !this.listener) return
    this.listener.frequency.setTargetAtTime(
      location === 'submerged' ? 340 : location === 'underground' ? 2800 : 16200,
      this.ctx.currentTime,
      0.32,
    )
  }
  situation(inGame: boolean, danger = false) {
    if (!inGame) this.environment('title', 'Clear')
    this.inGame = inGame
    this.danger = danger
  }
  private gain() {
    if (this.ctx && this.master)
      this.master.gain.setTargetAtTime(
        this.enabled && !this.mutedByTab ? this.level : 0,
        this.ctx.currentTime,
        0.09,
      )
  }
  unlock() {
    if (!this.enabled || !window.AudioContext) return
    if (!this.ctx) {
      const c = new AudioContext()
      this.ctx = c
      this.master = c.createGain()
      this.master.gain.value = 0
      this.listener = c.createBiquadFilter()
      this.listener.frequency.value = 16200
      this.listener.type = 'lowpass'
      this.listener.Q.value = 0.68
      this.master.connect(this.listener).connect(c.destination)
      this.gain()
      this.noise = c.createBuffer(1, c.sampleRate * 5, c.sampleRate)
      const data = this.noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      for (const [speed, frequency, gain] of [
        [0.11, 490, 0.061],
        [0.21, 1200, 0.024],
        [0.071, 153, 0.129],
      ]) {
        const source = c.createBufferSource(),
          filter = c.createBiquadFilter(),
          volume = c.createGain(),
          amp = c.createGain(),
          lfo = c.createOscillator()
        source.buffer = this.noise
        source.loop = true
        source.playbackRate.value = 0.8 + speed
        filter.type = 'lowpass'
        filter.frequency.value = frequency
        lfo.frequency.value = speed
        amp.gain.value = gain * 0.72
        volume.gain.value = gain
        lfo.connect(amp).connect(volume.gain)
        source.connect(filter).connect(volume).connect(this.master)
        lfo.start()
        source.start()
      }
      window.setInterval(() => this.score(), 220)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
  }
  private score() {
    if (!this.ctx || !this.enabled || this.ctx.currentTime < this.nextNote || this.mutedByTab) return
    if (this.ctx.currentTime > this.nextAmbient) {
      switch (this.location) {
        case 'submerged':
          this.tone(92, 42, 0.31, 0.31)
          this.tone(74, 36, 0.22, 0.24, 0.01, 0.33)
          break
        case 'underground':
          this.tone(638, 268, 0.37, 0.026, 0.025)
          this.tone(638, 268, 0.79, 0.011, 0.021, 0.31)
          this.tone(122, 120, 3.8, 0.057, 0.8)
          break
        case 'festival':
          this.tone(166, 65, 0.31, 0.066)
          this.tone(103, 61, 0.59, 0.045, 0.018, 0.56)
          this.tone(145, 84, 0.28, 0.058, 0.01, 0.81)
          break
        case 'crossing':
          this.gust(360, 1300, 2.5, 0.066)
          break
        case 'grove':
          this.tone(1200, 1985, 0.26, 0.014, 0.082)
          this.tone(1666, 1432, 0.23, 0.014, 0.074, 0.26)
          this.tone(1203, 2030, 0.19, 0.009, 0.035, 0.92)
          break
      }
      if (this.weather === 'Storm') {
        this.gust(566, 96, 4.13, 0.31)
        this.tone(84, 29, 4.3, 0.27, 0.085)
      }
      this.nextAmbient =
        this.ctx.currentTime +
        (this.location === 'submerged'
          ? 1.15
          : this.location === 'festival'
            ? 1.92
            : 3.5 + Math.random() * 3.6)
    }
    if (this.location === 'submerged') {
      this.nextNote = this.ctx.currentTime + 0.35
      return
    }
    const i = this.scoreIndex++ % 16
    const f = [
      146.83, 220, 293.66, 329.63, 392, 329.63, 293.66, 220, 130.81, 196, 261.63, 329.63, 293.66, 220, 174.61,
      196,
    ][i]
    const beat = this.danger ? 0.43 : 0.94
    if (i % 4 === 0) this.tone(f / 2, f / 2, 4.7, 0.082, 0.44)
    if (!this.inGame || i % 3 !== 1) {
      this.tone(f, f * 1.001, 2.6, 0.061, 0.034)
      this.tone(f * 2, f * 2, 1.6, 0.024, 0.019)
    }
    if (this.danger && i % 2 === 0) this.tone(125, 48, 0.33, 0.134)
    this.nextNote = this.ctx.currentTime + beat
  }
  private tone(hz: number, end: number, length: number, strength: number, attack = 0.01, delay = 0) {
    const c = this.ctx!
    const osc = c.createOscillator(),
      env = c.createGain(),
      start = c.currentTime + delay
    osc.frequency.setValueAtTime(hz, start)
    osc.frequency.exponentialRampToValueAtTime(end, start + length)
    env.gain.setValueAtTime(0.0001, start)
    env.gain.exponentialRampToValueAtTime(strength, start + attack)
    env.gain.exponentialRampToValueAtTime(0.0001, start + length)
    osc.connect(env).connect(this.master!)
    osc.start(start)
    osc.stop(start + length)
  }
  private gust(start: number, end: number, length: number, vol: number) {
    const c = this.ctx!,
      now = c.currentTime
    const src = c.createBufferSource(),
      env = c.createGain(),
      f = c.createBiquadFilter()
    src.buffer = this.noise!
    f.type = 'bandpass'
    f.frequency.setValueAtTime(start, now)
    f.frequency.exponentialRampToValueAtTime(end, now + length)
    env.gain.setValueAtTime(0.001, now)
    env.gain.exponentialRampToValueAtTime(vol, now + 0.026)
    env.gain.exponentialRampToValueAtTime(0.0001, now + length)
    src.connect(f).connect(env).connect(this.master!)
    src.start(now, Math.random())
    src.stop(now + length)
  }
  // Surface-aware footstep (0.13 Living World): surf splash, stone tap, loose sand hiss or packed earth thud
  footfall(surface: 'earth' | 'sand' | 'stone' | 'surf', pressure: number) {
    if (!this.ctx || !this.enabled) return
    const pitch = 0.92 + Math.random() * 0.18
    if (surface === 'surf') {
      this.gust(1600 * pitch, 430, 0.22, 0.14 * pressure)
      this.tone(92 * pitch, 49, 0.14, 0.047 * pressure)
    } else if (surface === 'stone') {
      this.gust(1020 * pitch, 245, 0.11, 0.11 * pressure)
      this.tone(240 * pitch, 109, 0.11, 0.065 * pressure)
    } else {
      const loose = surface === 'sand'
      this.gust((loose ? 930 : 490) * pitch, loose ? 280 : 113, loose ? 0.19 : 0.15, pressure * 0.16)
      this.tone((loose ? 132 : 103) * pitch, 59, 0.14, pressure * 0.043)
    }
  }
  play(effect: Effect) {
    if (!this.ctx || !this.enabled) return
    switch (effect) {
      case 'hover':
        this.tone(554, 441, 0.12, 0.037)
        break
      case 'select':
        this.tone(293, 294, 0.7, 0.112)
        this.tone(588, 588, 0.72, 0.053, 0.01, 0.07)
        break
      case 'cast':
        this.gust(320, 3620, 0.53, 0.32)
        this.tone(162, 527, 0.48, 0.21)
        break
      case 'burst':
        this.gust(1700, 120, 1.42, 0.57)
        this.tone(200, 45, 1.8, 0.41)
        break
      case 'slash': {
        const j = 0.88 + Math.random() * 0.26
        this.gust(1480 * j, 240 * j, 0.22, 0.28)
        this.gust(3200 * j, 780 * j, 0.14, 0.12)
        break
      }
      case 'parry':
        this.gust(4200, 900, 0.26, 0.36)
        ;[980, 1490, 2340, 3180].forEach((v, i) => this.tone(v, v * 0.96, 0.72 - i * 0.12, 0.11 / (i + 1), 0.004, i * 0.012))
        this.tone(160, 58, 0.28, 0.22)
        break
      case 'hit': {
        const j = 0.9 + Math.random() * 0.22
        this.gust(980 * j, 94, 0.34, 0.42)
        this.tone(142 * j, 42, 0.36, 0.31)
        this.tone(520 * j, 180, 0.09, 0.09)
        break
      }
      case 'chop': // wood taking a blow
        this.gust(640, 150, 0.16, 0.3)
        this.tone(196 * (0.9 + Math.random() * 0.2), 88, 0.16, 0.2)
        break
      case 'clink': // stone ringing back
        this.tone(1180 * (0.92 + Math.random() * 0.16), 960, 0.26, 0.1, 0.003)
        this.tone(2310, 2100, 0.14, 0.05, 0.003)
        this.gust(3400, 1200, 0.06, 0.12)
        break
      case 'crash': // a pot breaking
        this.gust(3100, 420, 0.3, 0.42)
        this.tone(430, 150, 0.12, 0.14)
        this.tone(1560, 700, 0.1, 0.06, 0.003, 0.03)
        break
      case 'hurt':
        this.gust(855, 69, 0.75, 0.54)
        this.tone(86, 30, 0.72, 0.38)
        break
      case 'clear':
        ;[293, 369, 440, 588, 738, 880].forEach((v, i) =>
          this.tone(v, v, 2.9 - i * 0.19, 0.137, 0.024, i * 0.13),
        )
        break
      case 'bell':
        ;[440, 660, 880].forEach((v, i) => this.tone(v, v, 1.6, 0.095, 0.026, i * 0.08))
        break
      case 'water':
        this.gust(1663, 273, 0.72, 0.224)
        break
      case 'step': {
        const j = 0.86 + Math.random() * 0.28
        this.gust(356 * j, 92 * j, 0.19, 0.19)
        break
      }
    }
  }
}

export const sound = new Soundscape()

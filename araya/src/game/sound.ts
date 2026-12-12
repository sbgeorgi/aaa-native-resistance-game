export type Cue =
  | 'move'
  | 'choose'
  | 'cast'
  | 'hit'
  | 'hurt'
  | 'break'
  | 'wave'
  | 'boat'
  | 'won'
  | 'heal'
  | 'walk'
  | 'splash'
  | 'jump'

// An original, continuously generated soundscape. Nothing plays before a gesture.
class AudioEngine {
  private ctx?: AudioContext
  private master!: GainNode
  private noise!: AudioBuffer
  private scoreAt = 0
  private beat = 0
  private timer?: number
  private active = false
  private level = 0.62
  private rhythm = false

  configure(enabled: boolean, level: number) {
    this.active = enabled
    this.level = level / 100
    if (this.ctx) this.master.gain.setTargetAtTime(enabled ? this.level : 0, this.ctx.currentTime, 0.065)
  }

  start() {
    if (!this.active || !window.AudioContext) return
    if (!this.ctx) {
      const c = (this.ctx = new AudioContext())
      this.master = c.createGain()
      this.master.gain.value = this.level
      const compress = c.createDynamicsCompressor()
      this.master.connect(compress).connect(c.destination)
      const data = (this.noise = c.createBuffer(1, c.sampleRate * 5, c.sampleRate))
      const values = data.getChannelData(0)
      for (let i = 0; i < values.length; i++) values[i] = Math.random() * 2 - 1
      for (const [freq, rate] of [
        [380, 0.128],
        [1730, 0.176],
      ]) {
        const wind = c.createBufferSource(),
          filter = c.createBiquadFilter(),
          gain = c.createGain()
        wind.buffer = data
        wind.loop = true
        filter.type = 'lowpass'
        filter.frequency.value = freq
        wind.connect(filter).connect(gain).connect(this.master)
        gain.gain.value = (520 / freq) * 0.122
        const lfo = c.createOscillator(),
          depth = c.createGain()
        lfo.frequency.value = rate
        depth.gain.value = gain.gain.value * 0.762
        lfo.connect(depth).connect(gain.gain)
        wind.start(0, freq / 500)
        lfo.start()
      }
      this.scoreAt = c.currentTime
      this.timer = window.setInterval(() => this.score(), 240)
      this.score()
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
  }

  combat(on: boolean) {
    this.rhythm = on
  }

  private score() {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    if (now + 0.33 < this.scoreAt) return
    this.scoreAt = Math.max(now, this.scoreAt)
    const i = this.beat++ % 32,
      at = this.scoreAt - now
    if (!(i % 8)) {
      const f = [73.42, 55, 65.41, 49][i / 8]
      for (const m of [1, 1.5, 2.002, 3]) this.tone(f * m, f * m, 6.73, 0.127 / m, 'sine', at, 1.67)
    }
    if ([1, 4, 7, 9, 14, 17, 23, 24, 29].includes(i)) {
      const f = [293.66, 440, 523.25, 587.33, 659.26][(i * 3) % 5]
      this.tone(f * 0.988, f, 2.89, 0.046, 'sine', at, 0.128)
      this.tone(f * 2, f * 1.994, 1.65, 0.01, 'sine', at, 0.324)
    }
    if (this.rhythm && (i % 2 === 0 || i % 7 === 0)) {
      this.tone(104, 48, 0.48, 0.28, 'sine', at)
      this.hiss(0.08, 0.105, 541, at)
    }
    this.scoreAt += this.rhythm ? 0.292 : 0.63
  }

  private tone(
    freq: number,
    end: number,
    length: number,
    vol: number,
    type: OscillatorType = 'sine',
    wait = 0,
    attack = 0.013,
  ) {
    const c = this.ctx!,
      t = c.currentTime + wait,
      osc = c.createOscillator(),
      g = c.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t)
    osc.frequency.exponentialRampToValueAtTime(end, t + length * 0.64)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    osc.connect(g).connect(this.master)
    osc.start(t)
    osc.stop(t + length + 0.02)
  }

  private hiss(length: number, vol: number, freq: number, wait = 0) {
    const c = this.ctx!,
      t = c.currentTime + wait,
      src = c.createBufferSource(),
      f = c.createBiquadFilter(),
      g = c.createGain()
    src.buffer = this.noise
    f.type = 'lowpass'
    f.frequency.setValueAtTime(freq, t)
    f.frequency.exponentialRampToValueAtTime(217, t + length)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.041)
    g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    src.connect(f).connect(g).connect(this.master)
    src.start(t, Math.random() * 2)
    src.stop(t + length + 0.02)
  }

  play(name: Cue) {
    if (!this.ctx || !this.active) return
    switch (name) {
      case 'move':
        this.tone(554, 412, 0.164, 0.064)
        this.hiss(0.114, 0.096, 1483)
        break
      case 'choose':
        this.tone(161, 73, 0.73, 0.272)
        this.tone(659, 652, 0.63, 0.08)
        this.hiss(0.318, 0.21, 2710)
        break
      case 'cast':
        this.hiss(0.572, 0.418, 4588)
        this.tone(173, 661, 0.544, 0.116, 'triangle')
        break
      case 'wave':
        this.hiss(1.71, 0.83, 3258)
        this.tone(71, 46, 1.78, 0.5)
        this.tone(313, 522, 1.17, 0.118)
        break
      case 'hit':
        this.hiss(0.27, 0.576, 2661)
        this.tone(146, 49, 0.45, 0.319)
        break
      case 'hurt':
        this.hiss(0.73, 0.631, 1370)
        this.tone(110, 42, 0.731, 0.538, 'triangle')
        break
      case 'break':
        this.hiss(0.846, 0.537, 3970)
        this.tone(163, 82, 0.76, 0.252)
        this.tone(933, 945, 0.77, 0.087)
        break
      case 'boat':
        this.hiss(1.11, 0.522, 1694)
        this.tone(245, 126, 0.58, 0.158, 'triangle')
        break
      case 'won':
      case 'heal': {
        const line = name === 'won' ? [293.66, 440, 587.33, 659.26, 880, 1174.6] : [587.33, 880, 1174.6]
        line.forEach((f, i) => this.tone(f, f, 2.68, 0.116, 'sine', i * 0.152, 0.046))
        this.tone(146, 147, 2.427, 0.282, 'sine', 0, 0.141)
        break
      }
      case 'walk':
        this.hiss(0.196, 0.246, 1220)
        this.tone(105, 48, 0.192, 0.101)
        break
      case 'splash':
        this.hiss(0.628, 0.288, 3300)
        break
      case 'jump':
        this.hiss(0.268, 0.152, 2440)
        break
    }
  }

  close() {
    window.clearInterval(this.timer)
    this.ctx?.close().catch(() => {})
    this.ctx = undefined
  }
}
export const sound = new AudioEngine()

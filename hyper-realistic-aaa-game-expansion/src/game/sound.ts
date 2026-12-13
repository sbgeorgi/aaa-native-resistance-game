import type { Settings } from './world'

type Effect = 'hover' | 'select' | 'cast' | 'burst' | 'hit' | 'hurt' | 'bell' | 'clear' | 'water' | 'step'

// Small, locally synthesized score. The wind and surf have independent swells.
class Soundscape {
  private ctx?: AudioContext
  private master?: GainNode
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
  situation(inGame: boolean, danger = false) {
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
      this.master.connect(c.destination)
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
      case 'hit':
        this.gust(692, 94, 0.46, 0.35)
        this.tone(132, 44, 0.45, 0.27)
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
      case 'step':
        this.gust(356, 92, 0.21, 0.205)
        break
    }
  }
}

export const sound = new Soundscape()

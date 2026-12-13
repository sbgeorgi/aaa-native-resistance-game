export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private enabled = true;
  private volume = 0.65;
  private ambientTimer = 0;
  private started = false;

  unlock() {
    if (this.started) {
      if (this.ctx?.state === "suspended") this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? this.volume * 0.45 : 0;
      this.master.connect(this.ctx.destination);
      this.startOceanBed();
      this.started = true;
    } catch {
      // Ignore audio init errors on restricted contexts
    }
  }

  setConfig(enabled: boolean, volume: number) {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume / 100));
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? this.volume * 0.45 : 0, this.ctx.currentTime, 0.08);
    }
  }

  private startOceanBed() {
    if (!this.ctx || !this.master) return;
    const len = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 2.8;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 380;

    this.surfGain = this.ctx.createGain();
    this.surfGain.gain.value = 0.22;

    src.connect(filter);
    filter.connect(this.surfGain);
    this.surfGain.connect(this.master);
    src.start();
  }

  tick(dt: number, time: number, nearWater: boolean) {
    if (!this.ctx || !this.master || !this.enabled) return;
    if (this.surfGain) {
      const swell = 0.14 + Math.sin(time * 0.55) * 0.08;
      this.surfGain.gain.setTargetAtTime(nearWater ? swell * 1.45 : swell * 0.55, this.ctx.currentTime, 0.2);
    }
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 6 + Math.random() * 9;
      // Gentle pentatonic wooden flute note (D minor pentatonic)
      const notes = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33];
      const f = notes[Math.floor(Math.random() * notes.length)];
      this.tone(f, 1.3, "sine", 0.04, 0.18);
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, attack = 0.015, slideTo?: number) {
    if (!this.ctx || !this.master || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private noiseBurst(dur: number, cutoff: number, vol: number) {
    if (!this.ctx || !this.master || !this.enabled) return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start();
  }

  playTidecall(charged = false) {
    this.tone(charged ? 220 : 380, charged ? 0.55 : 0.24, "sine", charged ? 0.28 : 0.16, 0.01, charged ? 660 : 580);
    this.noiseBurst(charged ? 0.48 : 0.18, charged ? 900 : 1400, charged ? 0.22 : 0.1);
  }

  playMelee(heavy = false) {
    this.noiseBurst(heavy ? 0.22 : 0.14, heavy ? 420 : 880, heavy ? 0.26 : 0.18);
    this.tone(heavy ? 120 : 210, heavy ? 0.18 : 0.1, "triangle", 0.16, 0.005, 55);
  }

  playBow() {
    this.tone(240, 0.16, "triangle", 0.18, 0.004, 110);
    this.noiseBurst(0.11, 2100, 0.1);
  }

  playHit(crit = false) {
    this.tone(crit ? 520 : 180, 0.14, "sawtooth", crit ? 0.16 : 0.12, 0.004, 65);
    this.noiseBurst(0.09, 1200, 0.14);
  }

  playGunshot() {
    this.noiseBurst(0.28, 650, 0.25);
    this.tone(140, 0.2, "square", 0.1, 0.002, 42);
  }

  playSunburst() {
    [293.66, 440, 587.33, 880].forEach((f, i) => this.tone(f, 0.75, "triangle", 0.11, 0.02 + i * 0.03));
    this.noiseBurst(0.5, 1600, 0.18);
  }

  playConch() {
    this.tone(146.83, 1.35, "sawtooth", 0.16, 0.14, 155);
    this.tone(220, 1.25, "triangle", 0.12, 0.18, 233);
  }

  playChime() {
    this.tone(587.33, 0.35, "sine", 0.15, 0.01);
    setTimeout(() => this.tone(880, 0.45, "sine", 0.14, 0.01), 90);
  }

  playFanfare() {
    [293.66, 369.99, 440, 587.33].forEach((f, i) =>
      setTimeout(() => this.tone(f, 0.7, "triangle", 0.14, 0.03), i * 110)
    );
  }

  playHurt() {
    this.tone(150, 0.18, "sawtooth", 0.18, 0.005, 70);
  }

  playStep(inWater: boolean) {
    this.noiseBurst(0.06, inWater ? 1100 : 480, inWater ? 0.08 : 0.045);
  }

  dispose() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.started = false;
  }
}

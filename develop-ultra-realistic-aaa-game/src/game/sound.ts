export type SoundCue =
  | "tidecall"
  | "macana"
  | "spear"
  | "bow"
  | "dagger"
  | "cutlass"
  | "arquebus"
  | "surge"
  | "hurakan"
  | "hit"
  | "crit"
  | "hurt"
  | "dodge"
  | "jump"
  | "step"
  | "splash"
  | "loot"
  | "quest"
  | "shrine"
  | "spirit"
  | "heal"
  | "boat"
  | "ui"
  | "thunder"
  | "victory";

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private enabled = true;
  private volume = 0.65;
  private combatHeat = 0;
  private drumTimer = 0;
  private fluteTimer = 2.5;
  private birdTimer = 4;
  private beat = 0;

  configure(enabled: boolean, volume: number) {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume / 100));
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.08);
    }
  }

  unlock() {
    if (typeof window === "undefined") return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      const c = new AC();
      this.ctx = c;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 6;
      const m = c.createGain();
      m.gain.value = this.enabled ? this.volume : 0;
      m.connect(comp).connect(c.destination);
      this.master = m;

      // 4-second white noise buffer
      const buf = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // Continuous layered ocean surf + warm tradewind
      for (const [freq, rate, gainAmt] of [
        [290, 0.11, 0.11],
        [680, 0.16, 0.055],
        [1650, 0.08, 0.022],
      ]) {
        const src = c.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const filt = c.createBiquadFilter();
        filt.type = "lowpass";
        filt.frequency.value = freq;
        const g = c.createGain();
        g.gain.value = gainAmt;
        const lfo = c.createOscillator();
        const lfoG = c.createGain();
        lfo.frequency.value = rate;
        lfoG.gain.value = gainAmt * 0.55;
        lfo.connect(lfoG).connect(g.gain);
        src.connect(filt).connect(g).connect(m);
        src.start();
        lfo.start();
      }
    } else if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  setCombat(heat: number) {
    this.combatHeat = Math.max(0, Math.min(1, heat));
  }

  tick(dt: number, isNight: boolean, isStorm: boolean) {
    if (!this.ctx || !this.master || !this.enabled || this.ctx.state !== "running") return;
    // Ambient wooden mayohuacán slit-drum pulse (accelerates during combat)
    this.drumTimer -= dt;
    const stepDur = this.combatHeat > 0.25 ? 0.28 : 0.68;
    if (this.drumTimer <= 0) {
      this.drumTimer = stepDur;
      const pattern = this.combatHeat > 0.25 ? [1, 0.35, 0.7, 0.4, 0.9, 0.2, 0.65, 0.5] : [0.45, 0, 0, 0.25, 0, 0.3, 0, 0];
      const amp = pattern[this.beat % pattern.length];
      this.beat++;
      if (amp > 0) {
        const f = this.beat % 4 === 1 ? 112 : this.beat % 2 === 0 ? 148 : 168;
        this.tone(f, f * 0.52, 0.14, amp * (0.09 + this.combatHeat * 0.12), "triangle");
      }
    }

    // Gentle pentatonic cane-flute phrase when exploring peacefully
    if (this.combatHeat < 0.2 && !isStorm) {
      this.fluteTimer -= dt;
      if (this.fluteTimer <= 0) {
        this.fluteTimer = 6.5 + Math.random() * 7;
        const scale = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33];
        const count = 3 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
          const note = scale[Math.floor(Math.random() * scale.length)];
          this.tone(note, note * 0.996, 0.55, 0.032, "sine", i * 0.38);
        }
      }
    }

    // Distant tropical bird chirp (day) or coquí tree frog (night)
    this.birdTimer -= dt;
    if (this.birdTimer <= 0 && !isStorm) {
      this.birdTimer = 3.8 + Math.random() * 6;
      if (isNight) {
        this.tone(1180, 1180, 0.09, 0.018, "sine", 0);
        this.tone(1760, 1820, 0.14, 0.022, "sine", 0.13);
      } else {
        const base = 1800 + Math.random() * 900;
        this.tone(base, base * 1.28, 0.11, 0.016, "sine", 0);
        this.tone(base * 1.15, base * 0.9, 0.12, 0.014, "sine", 0.14);
      }
    }
  }

  play(cue: SoundCue) {
    if (!this.ctx || !this.master || !this.enabled || this.ctx.state !== "running") return;
    switch (cue) {
      case "tidecall":
        this.tone(420, 790, 0.16, 0.12, "sine");
        this.noise(1200, 0.13, 0.08, "bandpass");
        break;
      case "macana":
        this.noise(480, 0.18, 0.18, "lowpass");
        this.tone(170, 68, 0.18, 0.16, "triangle");
        break;
      case "spear":
        this.noise(1600, 0.11, 0.12, "bandpass");
        this.tone(360, 180, 0.12, 0.1, "sawtooth");
        break;
      case "bow":
        this.tone(240, 110, 0.12, 0.12, "triangle");
        this.noise(2400, 0.08, 0.07, "highpass");
        break;
      case "dagger":
        this.noise(2600, 0.07, 0.1, "bandpass");
        this.tone(620, 310, 0.06, 0.07, "triangle");
        break;
      case "cutlass":
        this.noise(3400, 0.13, 0.14, "bandpass");
        this.tone(1120, 540, 0.14, 0.09, "sawtooth");
        break;
      case "arquebus":
        this.noise(650, 0.55, 0.36, "lowpass");
        this.tone(140, 38, 0.38, 0.28, "sawtooth");
        break;
      case "surge":
        this.noise(900, 0.55, 0.22, "bandpass");
        this.tone(220, 520, 0.45, 0.18, "sine");
        this.tone(330, 660, 0.45, 0.12, "triangle", 0.06);
        break;
      case "hurakan":
        this.noise(520, 1.25, 0.34, "lowpass");
        this.tone(95, 42, 1.1, 0.28, "sawtooth");
        this.tone(293.66, 587.33, 0.9, 0.16, "triangle", 0.1);
        break;
      case "hit":
        this.tone(190, 72, 0.09, 0.16, "triangle");
        this.noise(900, 0.07, 0.11, "bandpass");
        break;
      case "crit":
        this.tone(520, 1040, 0.14, 0.16, "triangle");
        this.tone(190, 65, 0.12, 0.18, "sawtooth");
        break;
      case "hurt":
        this.tone(160, 58, 0.22, 0.22, "sawtooth");
        this.noise(420, 0.16, 0.14, "lowpass");
        break;
      case "dodge":
        this.noise(780, 0.16, 0.1, "bandpass");
        break;
      case "jump":
        this.tone(180, 320, 0.12, 0.08, "sine");
        break;
      case "step":
        this.noise(520 + Math.random() * 260, 0.045, 0.04, "bandpass");
        break;
      case "splash":
        this.noise(980, 0.22, 0.13, "bandpass");
        break;
      case "loot":
        this.tone(587.33, 587.33, 0.12, 0.11, "sine", 0);
        this.tone(880, 880, 0.22, 0.11, "sine", 0.09);
        break;
      case "quest":
        this.tone(392, 392, 0.18, 0.12, "triangle", 0);
        this.tone(493.88, 493.88, 0.18, 0.12, "triangle", 0.12);
        this.tone(587.33, 587.33, 0.34, 0.14, "triangle", 0.24);
        break;
      case "shrine":
        this.tone(293.66, 293.66, 0.9, 0.14, "sine", 0);
        this.tone(440, 440, 0.9, 0.12, "sine", 0.12);
        this.tone(587.33, 587.33, 1.1, 0.12, "sine", 0.24);
        this.tone(739.99, 739.99, 1.1, 0.08, "sine", 0.38);
        break;
      case "spirit":
        this.tone(523.25, 783.99, 0.45, 0.1, "sine");
        this.tone(1046.5, 659.25, 0.55, 0.07, "sine", 0.08);
        break;
      case "heal":
        this.tone(440, 660, 0.28, 0.11, "sine");
        this.tone(660, 880, 0.32, 0.09, "sine", 0.12);
        break;
      case "boat":
        this.noise(340, 0.25, 0.12, "lowpass");
        this.tone(120, 88, 0.2, 0.1, "triangle");
        break;
      case "thunder":
        this.noise(240, 1.6, 0.32, "lowpass");
        break;
      case "victory":
        [293.66, 369.99, 440, 587.33, 739.99].forEach((f, i) =>
          this.tone(f, f, 0.7, 0.14, "triangle", i * 0.16)
        );
        break;
      case "ui":
        this.tone(640, 720, 0.05, 0.06, "sine");
        break;
    }
  }

  private tone(f0: number, f1: number, dur: number, amp: number, type: OscillatorType, delay = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(freq: number, dur: number, amp: number, type: BiquadFilterType) {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(freq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt).connect(g).connect(this.master);
    src.start(t, Math.random() * 2, dur + 0.02);
  }

  dispose() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}

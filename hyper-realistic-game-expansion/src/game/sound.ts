import type { Settings } from './tales';

export type Cue =
  | 'hover'
  | 'choose'
  | 'gate'
  | 'found'
  | 'wave'
  | 'burst'
  | 'hurt'
  | 'clear'
  | 'water'
  | 'step'
  | 'wing';
/** A small synthesized score, mixed with a looping bank of filtered surf. */
export class Soundscape {
  private ctx?: AudioContext;
  private master?: GainNode;
  private water?: GainNode;
  private noise?: AudioBuffer;
  private beat = 0;
  private next = 0;
  private start() {
    if (typeof AudioContext === 'undefined' || this.ctx) return;
    const ctx = (this.ctx = new AudioContext());
    const master = (this.master = ctx.createGain());
    master.gain.value = 0;
    master.connect(ctx.destination);
    const surf = (this.water = ctx.createGain());
    surf.gain.value = 0.13;
    surf.connect(master);
    const n = (this.noise = ctx.createBuffer(1, ctx.sampleRate * 7, ctx.sampleRate));
    const d = n.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const v = Math.random() * 2 - 1;
      last = 0.957 * last + v * 0.087;
      d[i] = (last + v * 0.09) * (0.61 + 0.39 * Math.sin((i / d.length) * Math.PI * 4));
    }
    const src = ctx.createBufferSource();
    src.buffer = n;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1520;
    src.connect(filter);
    filter.connect(surf);
    src.start();
  }
  sync(settings: Settings) {
    if (settings.sound) this.start();
    if (!this.ctx) return;
    if (settings.sound && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    this.master!.gain.setTargetAtTime(settings.sound ? settings.volume : 0, this.ctx.currentTime, 0.05);
  }
  private note(f: number, d: number, v: number, delay = 0, end = f, slow = 0.012) {
    if (!this.ctx) return;
    const c = this.ctx,
      g = c.createGain(),
      o = c.createOscillator(),
      t = c.currentTime + delay;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(end, t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + slow);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g);
    g.connect(this.master!);
    o.start(t);
    o.stop(t + d + 0.05);
  }
  private hush(length: number, loud: number, hz: number) {
    if (!this.ctx || !this.noise) return;
    const c = this.ctx,
      src = c.createBufferSource(),
      g = c.createGain(),
      f = c.createBiquadFilter(),
      t = c.currentTime;
    src.buffer = this.noise;
    f.type = 'lowpass';
    f.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(loud, t + 0.022);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(f);
    f.connect(g);
    g.connect(this.master!);
    src.start(t, Math.random() * 2);
    src.stop(t + length + 0.01);
  }
  play = (key: Cue) => {
    if (!this.ctx || this.ctx.state !== 'running' || this.master!.gain.value < 0.0001) return;
    switch (key) {
      case 'hover':
        this.note(492, 0.14, 0.047);
        break;
      case 'choose':
        this.note(329, 0.66, 0.12);
        this.note(492, 0.81, 0.084, 0.06);
        this.hush(0.21, 0.098, 870);
        break;
      case 'wing':
        this.note(1630, 0.34, 0.021, 0, 2616, 0.06);
        this.note(2143, 0.24, 0.032, 0.181, 1854);
        break;
      case 'hurt':
        this.note(86, 0.43, 0.22, 0, 32);
        this.hush(0.21, 0.32, 560);
        break;
      case 'wave':
        this.hush(0.48, 0.43, 2500);
        this.note(235, 0.32, 0.09, 0, 851);
        break;
      case 'burst':
        this.hush(1.34, 0.76, 2800);
        this.note(126, 0.88, 0.26, 0, 36);
        this.note(369, 1.09, 0.14, 0, 740);
        break;
      case 'found':
        this.note(523, 0.59, 0.11);
        this.note(783, 0.49, 0.071, 0.08);
        break;
      case 'gate':
      case 'clear':
        [164.8, 246.9, 329.6, 493.9, 659.3, 830.6].forEach((f, i) =>
          this.note(f, 2.7, 0.142, i * 0.12, f, 0.09),
        );
        break;
      case 'step':
        this.hush(0.182, 0.15, 837);
        break;
      case 'water':
        this.hush(0.45, 0.22, 1707);
        break;
    }
  };
  update(shore: boolean) {
    if (!this.ctx || !this.water || this.master!.gain.value < 0.001) return;
    this.water.gain.setTargetAtTime(shore ? 0.24 : 0.092, this.ctx.currentTime, 0.66);
    if (this.ctx.currentTime < this.next) return;
    this.next = this.ctx.currentTime + 2.48;
    this.beat++;
    const pitch = [164.8, 246.9, 329.6, 369.9, 220, 293.7, 246.9, 185][this.beat % 8];
    this.note(pitch, 4.7, 0.044, 0, pitch * 0.999, 0.52);
    this.note(pitch * 1.5, 2.57, 0.028, 0.12, pitch * 1.498, 0.27);
    if (this.beat % 3 === 1) this.note(82.4, 7.4, 0.071, 0, 82.5, 0.72);
    if (this.beat % 7 === 3 && !shore) this.play('wing');
  }
  dispose() {
    void this.ctx?.close();
    this.ctx = undefined;
    this.next = 0;
  }
}

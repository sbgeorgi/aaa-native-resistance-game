import { Graphics, type View } from './graphics';
import { Simulation, type Events } from './simulation';
import type { Progress } from './art';
import type { Journey, Settings } from './tales';
import { ChartView } from './tactical';
import { clamp } from './archipelago';

export class Runtime {
  readonly sim: Simulation;
  view!: View;
  stopped = true;
  private destroyed = false;
  private frame = 0;
  private now = 0;
  private count = 0;
  private timing = 0;
  private abort = new AbortController();
  private pointer: { id: number; x: number; y: number; drag: number; start: number } | null = null;
  constructor(
    private canvas: HTMLCanvasElement,
    s: Journey,
    settings: Settings,
    events: Events,
  ) {
    this.sim = new Simulation(s, settings, events);
  }
  async init(progress: Progress) {
    progress(0.05, 'Preparing the passage');
    const gl = this.canvas.getContext('webgl2', {
      antialias: this.sim.settings.quality === 'Cinematic',
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (gl) {
      const graphics = new Graphics(this.canvas, gl);
      this.view = graphics;
      await graphics.loadWorld(this.sim, progress);
    } else {
      this.sim.fallback = true;
      this.view = new ChartView(this.canvas);
      this.view.render(this.sim, 0);
      this.sim.notify('Chart view · WebGL 2 is unavailable');
    }
    this.wire();
    progress(1, 'The islands await');
  }
  private wire() {
    const sim = this.sim;
    const canvas = this.canvas;
    const opt = { signal: this.abort.signal };
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.stopped || e.altKey || e.metaKey || e.ctrlKey) return;
        if (e.key === 'Tab') {
          e.preventDefault();
          if (!e.repeat) sim.pause('pack');
          return;
        }
        if (
          ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyF', 'KeyQ', 'KeyE'].includes(
            e.code,
          )
        )
          e.preventDefault();
        if (e.repeat) return;
        sim.keys.add(e.code);
        switch (e.code) {
          case 'KeyP':
          case 'Escape':
            sim.pause('pause');
            break;
          case 'KeyI':
          case 'KeyB':
            sim.pause('pack');
            break;
          case 'KeyM':
            sim.pause('map');
            break;
          case 'KeyJ':
            sim.pause('journal');
            break;
          case 'KeyH':
            sim.pause('controls');
            break;
          case 'KeyV':
            sim.view();
            break;
          case 'Space':
            sim.jump();
            break;
          case 'KeyE':
            sim.interact();
            break;
          case 'KeyG':
            sim.heal();
            break;
          case 'KeyF':
            sim.cast();
            break;
          case 'KeyQ':
            sim.cast(true);
            break;
          case 'Digit1':
          case 'Digit2':
          case 'Digit3':
            sim.equip(Number(e.code.slice(-1)) - 1);
            break;
        }
      },
      opt,
    );
    window.addEventListener('keyup', (e) => sim.keys.delete(e.code), opt);
    window.addEventListener(
      'blur',
      () => {
        this.pointer = null;
        sim.clearKeys();
      },
      opt,
    );
    window.addEventListener(
      'pagehide',
      () => {
        if (!this.stopped) sim.save();
      },
      opt,
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden && !this.stopped) {
          sim.save();
          sim.pause('pause');
        }
      },
      opt,
    );
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (this.pointer || this.stopped) return;
        canvas.setPointerCapture(e.pointerId);
        this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, drag: 0, start: performance.now() };
      },
      opt,
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        const p = this.pointer;
        if (!p || p.id !== e.pointerId || this.stopped) return;
        const dx = e.clientX - p.x,
          dy = e.clientY - p.y;
        p.drag += Math.abs(dx) + Math.abs(dy);
        p.x = e.clientX;
        p.y = e.clientY;
        const speed = e.pointerType === 'touch' ? 0.007 : 0.0052;
        sim.look(dx * speed, dy * speed);
      },
      opt,
    );
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (!this.pointer || this.pointer.id !== e.pointerId) return;
        if (
          !this.stopped &&
          this.pointer.drag < 7 &&
          performance.now() - this.pointer.start < 390 &&
          e.button === 0
        )
          sim.cast();
        this.pointer = null;
      },
      opt,
    );
    canvas.addEventListener(
      'pointercancel',
      () => {
        this.pointer = null;
      },
      opt,
    );
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opt);
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.stopped) return;
        e.preventDefault();
        const n = sim.s.gates.length ? 3 : 2;
        sim.equip((sim.s.gift + Math.sign(e.deltaY) + n) % n);
      },
      { ...opt, passive: false },
    );
  }
  resume() {
    if (!this.stopped || this.destroyed) return;
    this.stopped = false;
    this.sim.clearKeys();
    this.now = performance.now();
    this.timing = this.now;
    this.count = 0;
    this.frame = requestAnimationFrame(this.loop);
  }
  pause() {
    this.stopped = true;
    cancelAnimationFrame(this.frame);
    this.pointer = null;
    this.sim.clearKeys();
  }
  private loop = (time: number) => {
    if (this.stopped || this.destroyed) return;
    // No artificial 60 Hz cap. Substep physics after a slow render without a spiral of death.
    const measured = (time - this.now) * 0.001;
    const dt = clamp(measured, 0.001, 0.235);
    this.now = time;
    const steps = Math.ceil(dt * 50);
    for (let i = 0; i < steps && !this.stopped; i++) this.sim.tick(dt / steps);
    this.view.render(this.sim, dt);
    this.count++;
    if (time - this.timing > 690) {
      this.sim.fps = Math.round((this.count * 1000) / (time - this.timing));
      this.count = 0;
      this.timing = time;
    }
    if (!this.stopped) this.frame = requestAnimationFrame(this.loop);
  };
  dispose() {
    this.pause();
    this.abort.abort();
    this.destroyed = true;
    this.view?.dispose();
  }
}

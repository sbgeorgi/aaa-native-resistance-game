import * as T from 'three';
import { ground, clamp, step, towns, type Point } from './archipelago';
import type { Simulation } from './simulation';
import { Art, type Loadout, type Progress } from './art';
import { Land } from './terrain';
import { Ocean } from './ocean';
import { Botany } from './botany';
import { Cast } from './actors';
import { Effects } from './effects';
import { Cascades } from './cascades';

export interface View {
  render: (sim: Simulation, dt: number) => void;
  project: (p: Point, lift: number) => { x: number; y: number; visible: boolean };
  dispose: () => void;
}
const nextPaint = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
export class Graphics implements View {
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(54, 1, 0.068, 1950);
  private art = new Art();
  private land!: Land;
  private ocean!: Ocean;
  private flora!: Botany;
  private cast!: Cast;
  private effects!: Effects;
  private falls!: Cascades;
  private ratio = 1;
  private w = 0;
  private h = 0;
  private max = 1;
  private counter = 0;
  private estimate = 0;
  private quality = '';
  private load: Loadout = 'balanced';
  private soft = false;
  private refresh = 60;
  private temp = new T.Vector3();
  private lastShadow = 0;
  constructor(
    private canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
  ) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const device = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
    this.soft = /SwiftShader|llvmpipe|Software Rasterizer/i.test(String(device));
    this.renderer = new T.WebGLRenderer({
      canvas,
      context: gl,
      antialias: gl.getContextAttributes()?.antialias,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setClearColor(0xb7d4dd);
  }
  async loadWorld(sim: Simulation, progress: Progress) {
    await this.art.load(progress);
    if (this.soft) for (const tex of Object.values(this.art.textures)) tex.anisotropy = 1;
    progress(0.76, 'Surveying the islands');
    await nextPaint();
    const simple = this.soft || sim.settings.quality === 'Performance';
    this.ocean = new Ocean(this.scene, this.art, simple);
    this.land = new Land(this.scene, this.art, simple ? 'low' : 'balanced');
    progress(0.84, 'Shaping the hills');
    await nextPaint();
    this.flora = new Botany(this.scene, this.art, this.land.top);
    this.cast = new Cast(this.scene, this.art, this.land.top);
    this.effects = new Effects(this.scene);
    this.falls = new Cascades(this.scene, this.art, this.land.top);
    progress(0.91, 'Lighting the harbor');
    await nextPaint();
    this.render(sim, 0);
    await nextPaint();
  }
  private adapt(sim: Simulation, dt: number) {
    const current = sim.settings.quality;
    if (
      this.quality !== current ||
      this.w !== this.canvas.clientWidth ||
      this.h !== this.canvas.clientHeight
    ) {
      this.quality = current;
      this.load =
        current === 'Cinematic' ? 'high' : current === 'Performance' || this.soft ? 'low' : 'balanced';
      const shadows = this.load !== 'low';
      this.renderer.shadowMap.enabled = shadows;
      this.renderer.shadowMap.needsUpdate = shadows;
      this.ocean.lightMode(shadows, this.load === 'high');
      this.w = Math.max(2, this.canvas.clientWidth);
      this.h = Math.max(2, this.canvas.clientHeight);
      const cap =
        this.soft && this.load === 'low'
          ? 960
          : this.load === 'high'
            ? 2750
            : this.load === 'low'
              ? 1440
              : 1920;
      this.max = Math.min(
        devicePixelRatio,
        this.load === 'high' ? 1.68 : 1.16,
        cap / Math.max(this.w, this.h),
      );
      this.ratio = this.max;
      this.camera.aspect = this.w / this.h;
      this.renderer.setSize(this.w * this.ratio, this.h * this.ratio, false);
      this.camera.updateProjectionMatrix();
      this.estimate = 0;
      this.counter = 0;
    }
    if (this.load === 'high' || this.soft || dt <= 0) return;
    // Match the available refresh cadence. Keep simulation independent of resolution.
    if (dt > 0.003) this.refresh = Math.min(160, Math.max(this.refresh, 1 / dt));
    this.estimate += dt;
    this.counter++;
    if (this.estimate > 0.83) {
      const fps = this.counter / this.estimate;
      let next = this.ratio;
      if (fps < this.refresh * (this.load === 'low' ? 0.87 : 0.71))
        next = Math.max(this.max * 0.64, next * 0.91);
      else if (fps > this.refresh * 0.954) next = Math.min(this.max, next * 1.041);
      if (Math.abs(next - this.ratio) > 0.012) {
        this.ratio = next;
        this.renderer.setSize(this.w * next, this.h * next, false);
      }
      this.counter = 0;
      this.estimate = 0;
    }
  }
  private direct(sim: Simulation, y: number) {
    const { s } = sim;
    const camera = this.camera;
    const aboard = s.ships[s.boat];
    const first = sim.settings.first;
    const pitch = s.pitch,
      yaw = s.yaw;
    const range = first ? 0 : aboard?.big ? 38 : aboard ? 10.9 : sim.swim ? 5 : 3.94;
    const lift = first
      ? aboard?.big
        ? 4.14
        : 1.676
      : aboard?.big
        ? 6.62
        : aboard
          ? 1.84
          : sim.swim
            ? 1.43
            : 1.388;
    const height =
      y + lift + (first && sim.settings.motion ? Math.sin(sim.walk * 2) * sim.moving * 0.023 : 0);
    let behind = range * Math.cos(pitch);
    if (first) behind = aboard?.big ? -6.41 : -0.01;
    if (!first && !aboard) {
      // Pull in against a hillside or a town building instead of clipping through it.
      // Sweep the arm; near a cliff move forward, not up to a bird's-eye view.
      const slope = Math.tan(pitch);
      if (!sim.swim)
        for (let d = 0.67; d < behind + 0.28; d += 0.275) {
          const test = step(s, yaw, -d);
          if (this.land.top(test.x, test.z) + 0.28 > height + d * slope) {
            behind = Math.max(0.66, d - 0.28);
            break;
          }
        }
      const structures = sim.location;
      const sx = Math.sin(yaw),
        cz = Math.cos(yaw);
      if (Math.abs(s.x - structures.harbor.x) < 95 && Math.abs(s.z - structures.harbor.z) < 95) {
        const blocks = sim.near;
        for (const b of this.nearBuildings(blocks)) {
          if (b.radius < 1.9 || b.type === 'Gate') continue;
          const x = b.x - s.x,
            z = b.z - s.z;
          const along = -x * sx + z * cz;
          if (along < 0 || along > behind + b.radius) continue;
          const side = x * cz + z * sx;
          const r = b.radius + 0.47;
          if (side * side < r * r)
            behind = Math.min(behind, Math.max(0.64, along - Math.sqrt(r * r - side * side)));
        }
      }
    }
    const pos = step(s, yaw, -behind);
    let h = Math.max(0.29, height + Math.tan(pitch) * behind);
    if (!first) h = Math.max(h, this.land.top(pos.x, pos.z) + 0.257);
    camera.position.set(pos.x, h, pos.z);
    if (first) camera.rotation.set(-pitch, -yaw, 0, 'YXZ');
    else camera.lookAt(s.x, height, s.z);
    const next = first ? 71 : aboard ? 59 : sim.running && sim.moving ? 58 : 53;
    const fov = next + clamp(0.95 - camera.aspect) * 16;
    if (Math.abs(camera.fov - fov) > 0.1) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
  private nearBuildings(index: number) {
    return towns[index];
  }
  render(sim: Simulation, dt: number) {
    this.adapt(sim, dt);
    this.land.update(sim.s, this.load);
    const base = ground(sim.s.x, sim.s.z);
    const y =
      sim.swim || sim.sailing || sim.y - base > 0.12 ? sim.y : this.land.top(sim.s.x, sim.s.z) + 0.034;
    this.direct(sim, y);
    const boat = sim.s.ships[sim.s.boat];
    this.ocean.wake(sim.s.x, sim.s.z, sim.s.face, boat && sim.moving > 0.01 ? (boat.big ? 2.91 : 1.03) : 0);
    this.ocean.update(sim.s.sun, sim.clock, sim.s.x, sim.y, sim.s.z);
    this.falls.animate(sim.s, sim.clock, this.ocean.daylight, this.load);
    this.flora.update(sim.s, sim.settings.motion ? sim.clock : 0, this.load);
    this.cast.update(sim, this.load, y);
    this.effects.update(sim, dt);
    if (this.load !== 'low' && sim.clock - this.lastShadow > (this.load === 'high' ? 1 / 80 : 1 / 36)) {
      this.lastShadow = sim.clock;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);
  }
  project(p: Point, lift: number) {
    const vec = this.temp.set(p.x, Math.max(0, ground(p.x, p.z)) + lift, p.z).project(this.camera);
    return {
      x: (vec.x + 1) * 50,
      y: (1 - vec.y) * 50,
      visible: vec.z > 0 && vec.z < 1 && Math.abs(vec.x) < 0.996 && Math.abs(vec.y) < 0.996,
    };
  }
  dispose() {
    const geometry = new Set<T.BufferGeometry>(),
      materials = new Set<T.Material>();
    this.scene.traverse((o) => {
      if (o instanceof T.InstancedMesh) o.dispose();
      if (o instanceof T.Mesh || o instanceof T.Sprite || o instanceof T.Points) {
        geometry.add(o.geometry);
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => materials.add(m));
      }
    });
    geometry.forEach((g) => g.dispose());
    materials.forEach((m) => {
      if ('map' in m && m.map instanceof T.Texture) m.map.dispose();
      m.dispose();
    });
    this.land?.dispose();
    this.ocean?.dispose();
    this.art.dispose();
    this.renderer.dispose();
  }
}

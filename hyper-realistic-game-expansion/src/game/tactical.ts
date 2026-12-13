import { chart, mapScale } from './survey';
import { cache, dist, finds, LIMIT, local, market, ports, shrine, towns, type Point } from './archipelago';
import type { View } from './graphics';
import type { Simulation } from './simulation';
import { items, supplies } from './tales';

/** Same live simulation, a north-up tactical projection for browsers without WebGL 2. */
export class ChartView implements View {
  private ctx: CanvasRenderingContext2D;
  private eye = { x: 0, z: 0 };
  private k = 1;
  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }
  project(p: Point) {
    const x = 50 + ((p.x - this.eye.x) * this.k * 100) / this.canvas.width,
      y = 50 + ((p.z - this.eye.z) * this.k * 100) / this.canvas.height;
    return { x, y, visible: x > 0 && y > 0 && x < 100 && y < 100 };
  }
  render(sim: Simulation, dt: number) {
    void dt;
    const { s } = sim;
    const ctx = this.ctx;
    const w = (this.canvas.width = this.canvas.clientWidth),
      h = (this.canvas.height = this.canvas.clientHeight);
    const k = (this.k = Math.min(h, w) / (sim.sailing ? 132 : 63));
    this.eye = s;
    ctx.fillStyle = '#144850';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 - s.x * k, h / 2 - s.z * k);
    ctx.scale(k, k);
    ctx.drawImage(
      chart(),
      0,
      0,
      2 * LIMIT * mapScale,
      2 * LIMIT * mapScale,
      -LIMIT,
      -LIMIT,
      2 * LIMIT,
      2 * LIMIT,
    );
    function dot(p: Point, r: number, c: string) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(p.x, p.z, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.lineWidth = 0.087;
      ctx.strokeStyle = '#382915';
      ctx.stroke();
    }
    for (const b of towns[sim.near]) {
      ctx.save();
      ctx.translate(b.x, b.z);
      ctx.rotate(b.yaw);
      ctx.fillStyle = '#865833';
      if (b.type === 'Pier') ctx.fillRect(-1.5, -2, 3, 4);
      else {
        const color = ctx.createRadialGradient(-1, -1, 0.1, 0, 0, b.radius + 0.3);
        color.addColorStop(0, '#ffeab0');
        color.addColorStop(0.94, '#89592f');
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.restore();
    }
    const a = ports[sim.near];
    for (const p of [cache(a), market(a), local(a, -2, 2), shrine(a)]) dot(p, 0.63, '#ffd065');
    for (const c of finds) if (!s.taken[c.id]) dot(c, 0.89, '#f1ca6f');
    for (const b of s.ships) {
      ctx.save();
      ctx.translate(b.x, b.z);
      ctx.rotate(b.yaw);
      ctx.fillStyle = '#613913';
      ctx.beginPath();
      ctx.ellipse(0, 0, b.big ? 3 : 0.75, b.big ? 11 : 3.62, 0, 0, Math.PI * 2);
      ctx.fill();
      if (b.big) {
        ctx.fillStyle = '#ffebc0';
        ctx.fillRect(-4, -2, 8, 3);
      }
      ctx.restore();
    }
    for (const n of sim.villagers) dot(n, 0.61, n.lead ? '#fff2bb' : '#15cccd');
    for (const r of sim.rivals) if (r.hp > 0) dot(r, 0.78, '#f3482c');
    for (const n of sim.animals) dot(n, 0.39, '#73d2af');
    for (const p of supplies)
      if (p.port === sim.near && !(s.taken[p.id] > s.seconds)) dot(p, 0.29, items[p.item].color);
    if (dist(s, sim.dest) < 115) {
      ctx.strokeStyle = '#f8d385';
      ctx.lineWidth = 0.16;
      ctx.beginPath();
      ctx.arc(sim.dest.x, sim.dest.z, 2.65, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const e of sim.effects) {
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 0.48;
      ctx.beginPath();
      ctx.arc(e.at.x, e.at.z, e.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    sim.effects.length = 0;
    ctx.translate(s.x, s.z);
    ctx.rotate(s.yaw);
    ctx.fillStyle = '#fff5dc';
    ctx.beginPath();
    ctx.moveTo(0, -1.52);
    ctx.lineTo(1, 1);
    ctx.lineTo(0, 0.58);
    ctx.lineTo(-1, 1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  dispose() {}
}

import * as T from 'three';
import { Art, Batch, type Loadout } from './art';
import {
  altitude,
  clamp,
  dist,
  noise,
  pathWeight,
  places,
  ports,
  random,
  spawn,
  TAU,
  towns,
  type Point,
} from './archipelago';

/** Mesh patches share a single cutout sheet. Leaf spines arch in 3D, not flat palm cards. */
class GardenMesh {
  positions: number[] = [];
  uv: number[] = [];
  rgb: number[] = [];
  indices: number[] = [];
  patch(n: number, m: number, get: (u: number, v: number) => number[]) {
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        const k = this.positions.length / 3;
        const [x, y, z, u, v, r, g, b] = get(i / n, j / m);
        this.positions.push(x, y, z);
        this.uv.push(u, v);
        this.rgb.push(r, g, b);
        if (i < n && j < m) this.indices.push(k, k + 1, k + n + 2, k, k + n + 2, k + n + 1);
      }
  }
  done() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }
}
function bole() {
  const g = new GardenMesh();
  g.patch(8, 9, (u, v) => {
    const r = 0.146 + 0.089 * (1 - v) + 0.126 * (1 - v) ** 8;
    const s = 0.57 + 0.34 * v;
    return [
      r * Math.cos(TAU * u) + bend(v),
      -1.35 + v * 10.42,
      r * Math.sin(TAU * u),
      0.254 + 0.242 * u,
      0.753 + 0.241 * ((v * 2) % 1),
      s,
      s,
      s,
    ];
  });
  return g.done();
}
function bend(t: number) {
  return 0.88 * t + 1.32 * t * t + 0.63 * Math.sin(t * 3.145);
}
function fronds(low: boolean, shrub = false) {
  const g = new GardenMesh();
  const roll = random(72);
  const count = low ? 8 : shrub ? 12 : 18;
  for (let i = 0; i < count; i++) {
    const t = i / count,
      a = i * 2.4 + roll() * 0.38,
      length = (shrub ? 2.38 : 4.21) * (0.81 + 0.34 * roll()) * (1 - t ** 6 * 0.53);
    const base = shrub ? 0 : 8.98;
    const x0 = shrub ? 0 : bend(1),
      c = Math.cos(a),
      s = Math.sin(a);
    const f = (shrub ? 0.84 : 0.45) + 1.46 * t - 0.66 * roll(),
      drop = shrub ? 0.72 : 1.12;
    const row = shrub ? 2 : i % 4 === 1 ? 1 : 0;
    g.patch(low ? 3 : 7, low ? 1 : 2, (u, v) => {
      const radial = u * length,
        wide = (v - 0.5) * length * (shrub ? 0.39 : 0.47);
      const h = (f * u - drop * u * u) * length - 0.36 * Math.abs(wide);
      const color = (0.37 + 0.48 * t + 0.32 * u) * (0.94 + 0.15 * Math.sin(a * 19.34));
      return [
        x0 + radial * c - wide * s,
        base + h,
        radial * s + wide * c,
        0.004 + 0.99 * u,
        1 - (row + 0.007 + v * 0.985) / 4,
        color * 0.82,
        color,
        color * 0.91,
      ];
    });
  }
  return g.done();
}
function growth(id: number, count: number, top = false) {
  const g = new GardenMesh();
  for (let i = 0; i < count; i++) {
    const a = (i * Math.PI) / count,
      c = Math.cos(a),
      s = Math.sin(a);
    const scale = top ? 1.44 : 1.2;
    g.patch(1, 1, (u, v) => {
      const q = (u - 0.5) * scale;
      const l = 0.48 + 0.59 * v;
      return [
        c * q - s * v * 0.126,
        v - 0.096,
        s * q + c * v * 0.126,
        (id + 0.009 + 0.982 * u) / 4,
        0.002 + 0.246 * v,
        l * 0.92,
        l,
        l * 0.92,
      ];
    });
  }
  return g.done();
}
function reefRock() {
  const geo = new T.IcosahedronGeometry(1, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const w = 0.71 + 0.42 * noise(x * 3.48 + z, z * 3.35 + y);
    p.setXYZ(i, x * w, Math.min(y * 0.86, 0.62) + 0.17 * x + 0.065 * z, z * w);
  }
  geo.computeVertexNormals();
  return geo;
}

type Plant = Point & {
  kind: 'canopy' | 'palm' | 'rock' | 'shrub';
  scale: number;
  y: number;
  angle: number;
  tone: number;
};
export class Botany {
  private packed = new Map<number, Plant[]>();
  private batch: Record<string, Batch> = {};
  private wind = { value: 0 };
  private prev = { x: 9999, z: 9999 };
  private grassPos = { x: 9999, z: 9999 };
  private level: Loadout = 'balanced';
  private tint = new T.Color();
  constructor(
    root: T.Scene,
    private art: Art,
    private top: (x: number, z: number) => number,
  ) {
    const leaves = new T.MeshLambertMaterial({
      side: T.DoubleSide,
      alphaTest: 0.39,
      map: art.textures.botany,
      vertexColors: true,
    });
    leaves.onBeforeCompile = (shader) => {
      shader.uniforms.breeze = this.wind;
      shader.vertexShader =
        'uniform float breeze;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        vec2 seed=instanceMatrix[3].xz;
        float wave=sin(dot(seed,vec2(.43,.21))+position.z*.41+position.x*.51+breeze*1.32);
        float flex=min(1.,max(0.,position.y*.8));
        transformed.x+=flex*wave*.067;
        transformed.z+=flex*cos(breeze*1.66+seed.x*.52+position.z*.8)*.035;`,
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        normal=normalize(normal+.94*(viewMatrix*vec4(.0,1.,.0,.0)).xyz);`,
      );
    };
    const make = (key: string, geo: T.BufferGeometry, n: number, shadow = false, mat: T.Material = leaves) =>
      (this.batch[key] = new Batch(root, geo, mat, n, shadow));
    make('crown', fronds(false), 420, true);
    make('far', fronds(true), 820);
    make('stem', bole(), 1260, true, art.woven);
    make('banana', fronds(false, true), 480, true);
    make('canopy', growth(0, 3, true), 5800);
    make('jungle', growth(0, 2, true), 14600);
    make('bush', growth(1, 3), 2900);
    make('green', growth(2, 2), 8900);
    make('flower', growth(3, 3), 780);
    make(
      'rock',
      reefRock(),
      1400,
      true,
      new T.MeshLambertMaterial({ map: art.textures.cliff, color: 0x948879 }),
    );
  }
  private seed(index: number) {
    if (this.packed.has(index)) return this.packed.get(index)!;
    const a = places[index],
      rand = random(431 + index);
    const collection: Plant[] = [];
    const add = (x: number, y: number, z: number, kind: Plant['kind'], scale: number) =>
      collection.push({ x, y, z, kind, scale, angle: rand() * TAU, tone: 0.61 + rand() * 0.42 });
    const n = Math.round(a.rx * a.rz * 0.062);
    for (let i = 0; i < n; i++) {
      const x = a.x + (rand() - 0.5) * a.rx * 2.24,
        z = a.z + (rand() - 0.5) * a.rz * 2.24;
      const y = altitude(a, x, z);
      if (y < -3.3 || pathWeight(a, x, z) > 0.22) continue;
      if (index === 0 && ((Math.abs(x) < 12 && z > -48 && z < 72) || (z > -33 && z < 36 && Math.abs(x) < 32)))
        continue;
      if (a.populated) {
        if (Math.hypot(x - a.grove.x, z - a.grove.z) < 6) continue;
        if (
          Math.abs(x - a.harbor.x) < 85 &&
          Math.abs(z - a.harbor.z) < 85 &&
          towns[index].some((b) => Math.hypot(x - b.x, z - b.z) < b.radius + 2.2)
        )
          continue;
      }
      const v = rand();
      if (y < 1.14) {
        if (v < 0.21) add(x, y, z, 'rock', 0.39 + rand() * 3.99);
        continue;
      }
      const pitch = Math.abs(altitude(a, x + 2, z) - y) + Math.abs(altitude(a, x, z + 2) - y);
      if (pitch > 5 || v < 0.108) {
        if (v < 0.31) add(x, y, z, 'rock', 1.36 + rand() * 5.89);
        if (pitch > 6.5 || v < 0.13) continue;
      }
      if (y < 5.5 || (pitch < 1.21 && v < 0.46)) {
        if (rand() < 0.36) add(x, y, z, 'palm', 0.68 + rand() * 0.91);
        else if (rand() < 0.55) add(x, y, z, 'shrub', 0.71 + rand() * 0.83);
      } else if (y < 0.89 * a.height) {
        if (v > 0.25) add(x, y - 1, z, 'canopy', 5.86 + rand() * 10.71);
        else add(x, y, z, 'shrub', 0.51 + rand() * 1.87);
      }
    }
    this.packed.set(index, collection);
    return collection;
  }
  private place(p: Plant, d: number, q: number) {
    const { x, z, scale: s, angle: a, tone: v } = p;
    const b = this.batch;
    const y = d < 58 ? this.top(x, z) : p.y;
    switch (p.kind) {
      case 'palm':
        if (d > 242 * q) return;
        b.stem.add(x, y, z, a, s);
        b[d < 59 * q ? 'crown' : 'far'].add(x, y, z, a, s);
        break;
      case 'rock':
        if (d < 177 * q) b.rock.add(x, y - 0.18 * s, z, a, s, s * (0.68 + v * 0.69), s * 0.84);
        break;
      case 'canopy': {
        if (d > 596 * q) return;
        const tint = this.tint.setRGB(v * 0.66, v * 0.812, v * 0.884);
        b[d < 123 * q ? 'canopy' : 'jungle'].add(x, y, z, a, s, s, s, tint);
        if (d < 71 * q) b.bush.add(x, y, z, a + 0.72, s * 0.42, s * 0.36, s * 0.42, tint);
        break;
      }
      case 'shrub':
        if (d < 119 * q) {
          if (v > 0.84 && d < 67 * q) b.banana.add(x, y, z, a, s);
          else b.bush.add(x, y, z, a, s * 1.86, s * 2.16, s * 1.86, this.tint.setRGB(0.72 * v, v, 0.76 * v));
        }
    }
  }
  private scatter(p: Point, q: number) {
    const g = this.batch.green,
      flowers = this.batch.flower;
    g.clear();
    flowers.clear();
    const R = clamp(q * 43, 23, 61);
    const a = ports.find((isle) => dist(p, isle) < Math.max(isle.rx, isle.rz) * 1.25);
    const step = q < 0.7 ? 1.35 : q > 1.05 ? 0.79 : 0.986;
    for (let ix = Math.floor((p.x - R) / step); ix < (p.x + R) / step; ix++)
      for (let iz = Math.floor((p.z - R) / step); iz < (p.z + R) / step; iz++) {
        const rand = random((Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) >>> 0);
        const x = (ix + rand()) * step,
          z = (iz + rand()) * step;
        if ((x - p.x) ** 2 + (z - p.z) ** 2 > R * R) continue;
        const y = this.top(x, z);
        if (y < 1.94) continue;
        if (a && pathWeight(a, x, z) > 0.45 + rand() * 0.32) continue;
        const scale = (0.24 + rand() * 0.59) * (0.62 + noise(x * 0.137, z * 0.137) * 0.69);
        const t = 0.56 + rand() * 0.48;
        if (rand() < 0.035) flowers.add(x, y, z, rand() * TAU, scale * 1.47, scale * 1.48, scale * 1.47);
        else
          g.add(
            x,
            y,
            z,
            rand() * TAU,
            scale * 1.42,
            scale,
            scale * 1.42,
            this.tint.setRGB(0.85 * t, t, 0.77 * t),
          );
      }
    if (dist(p, spawn) < 65) {
      for (const side of [-1, 1])
        for (let j = 0; j < 5; j++) {
          const x = (2.51 + 0.72 * Math.cos(j * 6.93 + side)) * side,
            z = spawn.z + 1.59 - j * 3.831 + 0.744 * Math.sin(j * 4 + side);
          flowers.add(x, this.top(x, z), z, j, 0.91 + 0.324 * Math.sin(j + side));
        }
    }
    g.commit();
    flowers.commit();
  }
  update(p: Point, time: number, level: Loadout) {
    this.wind.value = time;
    const changed = level !== this.level;
    this.level = level;
    const q = level === 'high' ? 1.15 : level === 'low' ? 0.511 : 0.915;
    if (changed || dist(p, this.grassPos) > 8) {
      this.grassPos = { x: p.x, z: p.z };
      this.scatter(p, q);
    }
    if (!changed && dist(p, this.prev) < 18) return;
    this.prev = { x: p.x, z: p.z };
    for (const [id, b] of Object.entries(this.batch)) if (id !== 'green' && id !== 'flower') b.clear();
    for (const [i, a] of places.entries()) {
      if (dist(a, p) > Math.max(a.rx, a.rz) + 670 * q) continue;
      for (const obj of this.seed(i)) {
        const d = Math.hypot(p.x - obj.x, p.z - obj.z);
        if (level !== 'low' || d < 57 || obj.tone > 0.83 || obj.kind === 'palm') this.place(obj, d, q);
      }
    }
    // Deliberately frame the overlook while keeping the playable trail unobstructed.
    for (const [x, d, a, s] of [
      [-6.13, -5.89, 0.66, 1.23],
      [7.94, -7.89, 2.81, 0.928],
      [-9.05, -16.81, 4.7, 1.15],
      [9.33, -17.14, 0.73, 1.54],
      [-12.51, -28.31, 0.06, 1.28],
      [8.71, -39.73, 2.47, 1.07],
      [-9.51, -64.47, -0.76, 1.16],
      [11.71, -72.31, 3.46, 1.38],
      [-20.87, -84.58, 0.61, 1.78],
      [-26.41, -91.28, -1.23, 1.53],
    ]) {
      const z = spawn.z + d;
      this.place(
        { x, y: this.top(x, z), z, kind: 'palm', tone: 1, scale: s, angle: a },
        dist({ x, z }, p),
        q,
      );
    }
    if (dist(p, spawn) < 92)
      for (const side of [-1, 1])
        for (let j = 0; j < 20; j++) {
          const x = side * (4.51 + 2.04 * Math.sin(j * 4.57 + side));
          const z = spawn.z + 1.13 - j * 1.74 + 0.46 * side;
          const y = this.top(x, z);
          if (j % 4 === 1) this.batch.rock.add(x, y - 0.44, z, j * 0.57, 1.93, 0.912, 1.08);
          else if (j % 4 === 3) this.batch.banana.add(x, y, z, j, 1.08);
          else
            this.batch.bush.add(
              x,
              y,
              z,
              j,
              1.21,
              1.44 + Math.sin(j) * 0.76,
              1.51,
              this.tint.setRGB(0.61, 0.84, 0.63),
            );
        }
    for (const [id, b] of Object.entries(this.batch)) if (id !== 'green' && id !== 'flower') b.commit();
  }
}

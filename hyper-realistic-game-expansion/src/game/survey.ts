import { altitude, clamp, LIMIT, noise, places } from './archipelago';

/** A single relief survey feeds the ocean shader, the large chart and the HUD. */
export const RES = 1024;
export const mapScale = RES / (LIMIT * 2);
let raster: Uint8Array | undefined;
let sheet: HTMLCanvasElement | undefined;
export function survey() {
  if (raster) return raster;
  const data = new Uint8Array(RES * RES);
  for (const a of places) {
    const l = Math.max(0, Math.floor((a.x - a.rx * 1.28 + LIMIT) * mapScale));
    const r = Math.min(RES, Math.ceil((a.x + a.rx * 1.28 + LIMIT) * mapScale));
    const t = Math.max(0, Math.floor((a.z - a.rz * 1.28 + LIMIT) * mapScale));
    const b = Math.min(RES, Math.ceil((a.z + a.rz * 1.28 + LIMIT) * mapScale));
    for (let j = t; j < b; j++)
      for (let i = l; i < r; i++) {
        const h = altitude(a, (i + 0.5) / mapScale - LIMIT, (j + 0.5) / mapScale - LIMIT);
        const v = 64 + (h < 0 ? h * 4 : h * 1.24);
        const idx = j * RES + i;
        if (v > data[idx]) data[idx] = Math.min(255, Math.round(v));
      }
  }
  raster = data;
  return data;
}
export function chart() {
  if (sheet) return sheet;
  const data = survey();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = RES;
  const ctx = canvas.getContext('2d')!;
  const pixels = ctx.createImageData(RES, RES);
  for (let i = 0; i < data.length; i++) {
    const x = i % RES,
      z = (i / RES) | 0;
    const h = data[i] - 64;
    const n = Math.sin(i * 83.153) * 2.5 + (noise(x * 0.031, z * 0.031) - 0.5) * 8;
    let r, g, b;
    if (h < 0) {
      const q = (1 + h / 64) ** 2;
      const line = h === -17 || h === -47 ? 13 : 0;
      const swell = Math.sin(x * 0.063 + z * 0.56 + noise(x * 0.081, z * 0.078) * 2) * 2.1;
      r = 13 + q * 29 + line + swell;
      g = 48 + q * 74 + line + swell;
      b = 56 + q * 70 + line + swell;
    } else if (h <= 1) {
      r = 213;
      g = 189;
      b = 132;
    } else {
      const sl = data[i - 1] + data[i - RES] - data[i + 1] - data[i + RES];
      const hill = clamp(sl * 1.84, -53, 57);
      const crag = clamp((h - 32) / 62);
      const line = h % 14 < 2 ? 11 : 0;
      r = 101 + crag * 62 + hill - line;
      g = 133 + crag * 22 + hill - line;
      b = 91 + crag * 34 + hill - line;
    }
    pixels.data.set([r + n, g + n, b + n, 255], 4 * i);
  }
  ctx.putImageData(pixels, 0, 0);
  sheet = canvas;
  return canvas;
}

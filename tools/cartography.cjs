// Render the runtime terrain in relief, with bathymetric lines on a printed sea chart.
const fs = require('node:fs'),
  ts = require('typescript'),
  sharp = require('sharp')
require.extensions['.ts'] = (module, path) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    path,
  )
const { islands, groundGrid, noise, rand, bare, clamp, EXTENT } = require('../src/game/world.ts')
const size = 3200,
  scale = EXTENT / size,
  half = EXTENT / 2,
  heights = new Float32Array(size * size).fill(-14),
  rng = rand(132)
for (const a of islands) {
  const { rx, rz } = groundGrid(a)
  for (let z = -rz - 1; z <= rz; z++)
    for (let x = -rx - 1; x <= rx; x++) {
      const u = Math.round((a.x + x + half) / scale),
        v = Math.round((a.z + z + half) / scale)
      const i = u + size * v
      if (i >= 0 && i < size * size)
        heights[i] = Math.max(heights[i], bare({ x: u * scale - half, z: v * scale - half }, a))
    }
}
const pixels = Buffer.alloc(size * size * 3)
for (let y = 0; y < size; y++)
  for (let x = 0; x < size; x++) {
    const k = x + y * size,
      h = heights[k],
      f = noise(x * 0.06, y * 0.06),
      hue = noise(x * 0.0067, y * 0.0067),
      grain = (rng() - 0.5) * 17 + (f - 0.5) * 8 + (hue - 0.5) * 10 + (noise(x * 0.021, y * 0.021) - 0.5) * 12
    let c
    if (h < 0) {
      const b = clamp((h + 14) / 14),
        bathy =
          b ** 0.84 * (1 + (hue - 0.5) * 0.44) +
          (0.88 + 0.08 * f) * (Math.abs(h % 2.3) < 0.28 && b > 0.03 ? 0.37 : 0),
        d = Math.hypot(x / size - 0.5, y / size - 0.5)
      c = [16 + 18 * bathy + grain * 0.73, 61 + 62 * bathy + grain - d * 31, 63 + 57 * bathy + grain - d * 26]
      if (h > -0.61) c = [201, 188, 135]
    } else {
      const dx = heights[k + 2] - heights[k - 2],
        dy = heights[k + size * 2] - heights[k - size * 2],
        hill = clamp((dx + dy) / Math.sqrt(12 + dx * dx + dy * dy), -1, 1)
      const shade = grain * 1.35 + hill * 53 + (h < 1.2 ? 36 : h < 2.6 ? 16 : 0) + (f - 0.5) * 24,
        step = h % 6 < 0.69 && h > 3.5 ? -26 : 0
      const high = clamp(h * 0.012),
        slope = clamp(h / 16)
      c = [174 - 74 * slope + high * 85, 157 - 44 * slope + high * 52, 101 - 21 * slope + high * 41].map(
        (t) => t + step + shade,
      )
      if (h < 0.6) c = [91, 79, 50]
    }
    for (let t = 0; t < 3; t++) pixels[k * 3 + t] = clamp(c[t], 0, 255)
  }
sharp(pixels, { raw: { width: size, height: size, channels: 3 } })
  .webp({ quality: 85 })
  .toFile('public/art/chart.webp')
  .then(() => console.log('Charted', islands.length, 'islands'))

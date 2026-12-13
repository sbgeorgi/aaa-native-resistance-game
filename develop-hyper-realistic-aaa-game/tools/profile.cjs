const { chromium } = require('playwright')
const mode = process.argv[2] || 'Balanced',
  address = process.env.URL || 'http://localhost:3000'
const fs = require('node:fs'),
  ts = require('typescript')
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
const { fresh, key, advance, settingsKey } = require('../src/game/journey.ts'),
  { campaign } = require('../src/game/missions.ts')
async function benchmark() {
  const b = await chromium.launch({
    args: ['--disable-dev-shm-usage', '--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } })
    const target = process.argv[3] || 'start'
    const j = fresh()
    j.settings.quality = mode
    j.settings.sound = false
    if (target === 'cave') {
      j.cave = 0
      j.x = 0
      j.z = 3
    }
    if (target === 'fight') {
      while (j.mission < 2) advance(j)
      j.beat = 1
      j.x = -5
      j.z = -131
      j.weapon = 0
    }
    if (target === 'race') {
      j.aboard = 0
      j.beat = 3
      j.z = -159
    }
    if (target === 'island') {
      j.x = 570
      j.z = 257
    }
    if (target === 'noon') j.hour = 12
    if (target === 'dusk') j.hour = 18.75
    if (target === 'high') {
      j.x = -26
      j.z = 17
    }
    if (target === 'port') {
      j.z = -137
      j.x = -3.6
    }
    if (target === 'interior') {
      j.z = -109
      j.yaw = -2.85
    }
    if (target === 'iri') {
      j.x = -1
      j.z = -105
    }
    const out = () => `${target}-${mode}.jpg`
    await p.addInitScript(
      ({ key, j, settingsKey, mock }) => {
        localStorage.setItem(key, JSON.stringify(j))
        localStorage.setItem(settingsKey, JSON.stringify(j.settings))
        const gl = WebGL2RenderingContext.prototype,
          stat = { frames: [], sizes: {}, context: null, shaders: 0 }
        window.stat = stat
        if (mock) {
          const get = gl.getParameter
          gl.getParameter = function (id) {
            if (id === 37446) return 'Hardware'
            return get.call(this, id)
          }
        }
        const id = gl.compileShader
        gl.compileShader = function (...a) {
          stat.shaders++
          return id.apply(this, a)
        }
        let calls = 0,
          count = 0,
          shadow = false,
          sc = 0
        const fb = gl.bindFramebuffer
        gl.bindFramebuffer = function (x, f) {
          shadow = !!f
          return fb.call(this, x, f)
        }
        let t = 0
        const tick = (now) => {
          if (calls) {
            if (stat.frames.length < 30) {
              stat.frames.push([
                Math.round(now),
                Math.round(now - t),
                calls,
                Math.round(count / 3),
                Math.round(sc / 3),
                stat.shaders,
              ])
            }
            if (!stat.context) {
              const g = document.querySelector('canvas.world')?.getContext('webgl2')
              stat.context = g
                ? [g.drawingBufferWidth, g.drawingBufferHeight, g.getContextAttributes().antialias]
                : null
            }
            calls = 0
            count = 0
            sc = 0
            t = now
          }
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
        for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
          const old = gl[f]
          gl[f] = function (...params) {
            const n = f.includes('Elements') ? params[1] : params[2],
              copies = f.includes('Instanced') ? params[params.length - 1] : 1
            if (shadow) sc += n * copies
            else count += n * copies
            if (!shadow && stat.frames.length < 1) {
              const ix = n + 'x' + copies
              stat.sizes[ix] = (stat.sizes[ix] || 0) + 1
            }
            calls++
            return old.apply(this, params)
          }
        }
      },
      { key, settingsKey, j, mock: !!process.argv[4] },
    )
    p.on('pageerror', (err) => console.log('pageerror', err))
    p.on('console', (e) => {
      if (e.type() === 'error' || e.type() === 'warning') console.log(e.type(), e.text().slice(0, 800))
    })
    await p.goto(address)
    await p.getByText('Continue', { exact: true }).click({ timeout: 10000 })
    const start = Date.now()
    await p.waitForSelector('.hud', { timeout: 60000 })
    console.log('HUD ready', Date.now() - start)
    await p.waitForTimeout(process.env.ONE ? 80 : 3500)
    console.log(
      await p.evaluate(() => {
        const s = window.stat
        return [
          s.context,
          s.frames,
          Object.entries(s.sizes)
            .map(([k, v]) => [k, v, Math.round((k.split('x').reduce((a, b) => a * b, 1) * v) / 3)])
            .sort((a, b) => b[2] - a[2])
            .slice(0, 16),
        ]
      }),
    )
    await p.screenshot({ path: out(), type: 'jpeg', quality: 94, timeout: 35000 })
    console.log(out(), await p.evaluate(() => window.stat.frames.slice(-6)))
  } finally {
    await b.close()
  }
}
benchmark().catch((e) => console.error(e))

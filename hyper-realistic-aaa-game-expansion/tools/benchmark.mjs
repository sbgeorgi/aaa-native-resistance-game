import { chromium } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

const browser = await chromium.launch({
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
  ],
})
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 650 } })
  await page.goto('http://localhost:5173')
  const result = await page.evaluate(async () => {
    const [{ Game }, { loadAssets }, { newJourney, defaults }] = await Promise.all([
      import('/src/game/game.ts'),
      import('/src/game/assets.ts'),
      import('/src/game/world.ts'),
    ])
    const c = document.createElement('canvas')
    c.style.cssText = 'position:fixed;inset:0;width:1024px;height:550px;z-index:999'
    document.body.append(c)
    document.getElementById('root').style.display = 'none'
    const g = new Game(
      c,
      await loadAssets(() => {}, true),
      newJourney(),
      { ...defaults, quality: 'Performance' },
      { event: () => {}, hud: () => {} },
    )
    g.pause(false)
    await new Promise((r) => setTimeout(r, 4000))
    const times = []
    let last = performance.now()
    g.scene.onBeforeRender = () => {
      const now = performance.now()
      times.push(now - last)
      last = now
    }
    await new Promise((r) => setTimeout(r, 6000))
    g.pause(true)
    const samples = times.slice(1),
      sorted = [...samples].sort((a, b) => a - b)
    const gl = g.renderer.getContext(),
      debug = gl.getExtension('WEBGL_debug_renderer_info')
    const report = {
      renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unreported',
      context: 'Headless Chromium, CPU software rasterization. This is not a gaming GPU benchmark.',
      quality: 'Performance',
      targetFps: 160,
      drawnFrames: samples.length,
      meanFps: +((samples.length * 1000) / samples.reduce((a, b) => a + b, 0)).toFixed(2),
      medianFrameMs: +sorted[Math.floor(sorted.length / 2)].toFixed(2),
      p95FrameMs: +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2),
      drawCalls: g.renderer.info.render.calls,
      triangles: g.renderer.info.render.triangles,
      drawingBuffer: [c.width, c.height],
      cssViewport: [1024, 550],
    }
    g.dispose()
    return report
  })
  await writeFile('checks/performance.json', JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
} finally {
  await browser.close()
}

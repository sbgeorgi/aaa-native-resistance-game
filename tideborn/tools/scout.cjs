const { chromium } = require('playwright')
const path = require('path')
async function run() {
  const browser = await chromium.launch({
    args: ['--no-sandbox', '--disable-gpu-compositing', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
    page.on('pageerror', (e) => console.log('pageerror', e.stack))
    page.on('console', (m) => {
      if (m.type() !== 'debug') console.log(m.type(), m.text().slice(0, 4000))
    })
    await page.goto('http://localhost:5173')
    await page.evaluate(async (quality) => {
      const { Game } = await import('/src/game/game.ts')
      const { loadAssets } = await import('/src/game/assets.ts')
      const lib = (window.lib = await import('/src/game/world.ts'))
      const canvas = document.createElement('canvas')
      canvas.style.cssText = 'display:block;position:fixed;inset:0;width:100%;height:100%;z-index:999;'
      document.documentElement.querySelector('#root').style.display = 'none'
      document.body.append(canvas)
      const assets = await loadAssets(() => {}, quality !== 'High')
      let start = performance.now()
      const g = (window.g = new Game(
        canvas,
        assets,
        lib.newJourney(),
        { ...lib.defaults, quality },
        { hud: (s) => (window.hud = s), event: console.log },
      ))
      console.log(
        'time to first frame',
        performance.now() - start,
        g.renderer.info.render.calls,
        g.renderer.info.render.triangles,
        'triangles',
      )
      const ins = g.input
      ins.reset(true)
      window.move = (x, z, yaw, pitch, n = 1) => {
        if (x !== null) Object.assign(g.journey, { x, z, yaw, aboard: -1 })
        g.pitch = pitch
        g.facing = yaw
        g.height = g.lands[lib.nearest(g.journey)].floor(g.journey)
        for (let i = 0; i < n; i++) g.tick(0.04)
        g.draw()
      }
      window.step = (down, time) => {
        ins.down = new Set(down)
        for (let t = 0; t < time; t += 0.04) g.tick(0.04)
        ins.down = new Set()
      }
      g.draw()
    }, process.env.Q || 'Auto')
    const snap = async (name, commands) => {
      if (commands) await page.evaluate(commands)
      await page.evaluate(() => {
        const gl = g.renderer.getContext()
        gl.finish()
        console.log(
          hud.site,
          hud.prompt,
          hud.target,
          hud.range,
          g.renderer.info.render.calls,
          g.renderer.info.render.triangles,
        )
      })
      await page.waitForTimeout(260)
      await page.screenshot({ path: path.resolve('previews/' + name + '.jpg'), quality: 96 })
    }
    await snap('start')
    await require('./journey.cjs')(page, snap)
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.log(e)
  process.exit(1)
})

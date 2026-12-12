const { chromium } = require('playwright')
const path = require('path')
async function run() {
  const b = await chromium.launch({
    args: ['--no-sandbox', '--disable-gpu-compositing', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  })
  try {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: !!process.env.TOUCH })
    page.on('pageerror', (e) => console.log('pageerror', e.stack))
    page.on('console', (m) => {
      if (m.type() !== 'debug') console.log(m.type(), m.text().slice(0, 1800))
    })
    const wait = (n) => page.waitForTimeout(n)
    await page.goto(process.env.URL || 'http://localhost:5173/', { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    const snap = async (name, w = 0, h = 0, delay = 500) => {
      if (w) await page.setViewportSize({ width: w, height: h })
      if (delay) await wait(delay)
      await page.screenshot({ path: path.resolve('previews/' + name + '.jpg'), quality: 94 })
    }
    const click = async (name) => {
      await page.getByRole('button', { name, exact: true }).click({ timeout: 25000 })
    }
    const key = async (key) => page.keyboard.press(key)
    const start = async () => {
      console.time('ready')
      await click('New Game')
      await page.waitForSelector('.hud', { state: 'attached', timeout: 45000 })
      console.timeEnd('ready')
    }
    if (process.argv[2] === 'flow') await require('./flow.cjs')({ page, snap, key, click, wait, start })
    else {
      await snap('menu')
      await snap('menum', 390, 844)
      await snap('menus', 1280, 720)
      await snap('menut', 1024, 768)
      await click('World Map')
      await snap('map', 1366, 768)
      await key('Escape')
      await click('Controls')
      await snap('controls')
      await key('Escape')
      await click('Settings')
      await snap('settings')
    }
  } finally {
    await b.close()
  }
}
run().catch((e) => {
  console.log(e)
  process.exit(1)
})

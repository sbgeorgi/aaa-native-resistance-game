const { chromium } = require('playwright')
const url = process.env.URL || 'http://localhost:3000'
async function inspect() {
  const browser = await chromium.launch({
    args: [
      '--no-sandbox',
      '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader',
      '--disable-dev-shm-usage',
    ],
  })
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    p.on('pageerror', (err) => console.warn('Page error', err.message))
    p.on('console', (e) => {
      if (e.type() === 'error' || e.type() === 'warning') console.log(e.type(), e.text().slice(0, 1800))
    })
    p.on('response', (r) => {
      if (r.status() >= 400) console.log('request failed', r.status(), r.url())
    })
    const wait = (ms = 350) => p.waitForTimeout(ms)
    const shot = async (tag) => {
      await wait(440)
      await p.screenshot({ path: tag + '.jpg', type: 'jpeg', quality: 91, timeout: 12000 })
      console.log('Screenshot', tag)
    }
    await p.goto(url)
    await p.evaluate(() => document.fonts.ready)
    await wait(580)
    if (process.argv[2] !== 'game') {
      await shot('title-test')
      await p.setViewportSize({ width: 390, height: 844 })
      await shot('phone-test')
      await p.setViewportSize({ width: 1280, height: 720 })
      await shot('wide-test')
      await p.getByText('World Atlas', { exact: true }).first().click()
      await shot('map-test')
      await p.keyboard.press('Escape')
      await p.mouse.move(0, 0)
    }
    if (process.argv[2] === 'title') return
    const start = Date.now()
    await p.getByText('New Journey', { exact: true }).first().click()
    try {
      await p.waitForSelector('.hud', { timeout: 38000 })
      console.log('World ready', Date.now() - start)
      await p.mouse.move(1, 1)
      await wait(1600)
      await shot('play-test')
      console.log(await p.locator('body').innerText())
    } catch (e) {
      console.log('HUD not ready', e.message, await p.locator('body').innerText())
      await shot('error-test')
      return
    }
    await p.keyboard.down('w')
    await wait(1030)
    await p.keyboard.up('w')
    await wait(900)
    console.log('AFTER WALK', await p.locator('body').innerText())
    await p.keyboard.press('e')
    await wait(800)
    await shot('iri-test')
    console.log('dialog', await p.locator('body').innerText())
  } finally {
    await browser.close()
  }
}
inspect().catch((e) => {
  console.error(e)
  process.exitCode = 1
})

const { chromium } = require('playwright')
const assert = require('node:assert/strict')
async function test() {
  const browser = await chromium.launch({
    args: ['--disable-dev-shm-usage', '--no-sandbox', '--enable-unsafe-swiftshader'],
  })
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 788 } })
    p.setDefaultTimeout(16000)
    const errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e)
    })
    p.on('console', (e) => {
      if (e.type() === 'error') {
        console.error(e.text().slice(0, 700))
        errors.push(e.text().slice(0, 100))
      }
    })
    const wait = (t = 620) => p.waitForTimeout(t),
      ready = (sel) => p.waitForSelector(sel, { timeout: 35000 }),
      key = (k) => p.keyboard.press(k),
      click = (n) => p.getByText(n, { exact: true }).first().click(),
      capture = async (n) => {
        await wait()
        await p.screenshot({ path: 'ui-' + n + '.jpg', type: 'jpeg', quality: 91, timeout: 26000 })
        console.log('captured', n)
      }
    await p.goto(process.env.URL || 'http://localhost:3000')
    await p.evaluate(() => document.fonts.ready)
    await wait()
    if (process.argv[2] === 'menu') {
      await click('Settings')
      await capture('settings')
      await click('Controls')
      await capture('bind')
      await key('Escape')
      await key('Escape')
      await click('Codex')
      await capture('codex')
      await key('Escape')
      await click('World Atlas')
      await capture('atlas')
      await key('Escape')
      for (const [w, h] of [
        [1024, 768],
        [1365, 768],
        [360, 740],
        [800, 380],
      ]) {
        await p.setViewportSize({ width: w, height: h })
        await p.mouse.move(w - 20, h - 15)
        await wait(340)
        await capture('title' + w)
      }
      await p.setViewportSize({ width: 390, height: 844 })
      await click('World Atlas')
      await capture('mobilemap')
      await key('Escape')
      await click('Settings')
      await capture('mobileconfig')
      await key('Escape')
      await click('Codex')
      await capture('mobilecodex')
    } else if (process.argv[2] === 'roam') {
      await click('World Atlas')
      await p.selectOption('.select-map select', '5')
      await click('Enter chamber')
      await ready('.hud')
      await capture('chamber')
      await key('Escape')
      await ready('.pause-layer')
      await click('End expedition')
      await ready('.front')
      assert.equal(await p.evaluate(() => localStorage.getItem('tideborn:sovereign:journey:3')), null)
      console.log('Free roam isolated')
    } else {
      await click('New Journey')
      await ready('.use-prompt')
      await capture('field')
      await key('e')
      await ready('.dialogue-line')
      await capture('dialogue')
      await key('Enter')
      await wait(150)
      assert.match(await p.locator('.dialogue-line').innerText(), /mark/i)
      await click('Skip to end')
      await p.locator('.advance-line').click()
      await ready('.hud')
      await wait(1000)
      console.log('New step', await p.locator('.quest').innerText())
      await key('i')
      await ready('.panel-inventory')
      await capture('pack')
      await click('Equipment')
      await capture('equip')
      await click('Tide Path')
      await capture('skills')
      await key('Escape')
      await wait(600)
      await key('Tab')
      await ready('.panel-journal')
      await capture('journal')
      await key('Escape')
      await wait(730)
      await key('Escape')
      await ready('.pause-layer')
      await capture('pause')
      await click('Save & return to title')
      await ready('.front')
      await capture('continue')
      await p.reload()
      await ready('.returning')
      const slot = await p.evaluate(() => JSON.parse(localStorage.getItem('tideborn:sovereign:journey:3')))
      assert.equal(slot.beat, 1)
      console.log('Recovered objective', slot.beat)
    }
    assert.equal(errors.length, 0)
    console.log('No browser errors')
  } finally {
    await browser.close()
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})

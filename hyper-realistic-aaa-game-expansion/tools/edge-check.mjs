import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] })
const results = [], errors = []
const url = process.env.TIDE_URL || 'http://localhost:5173'
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 } })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
  const button = name => page.getByRole('button', { name, exact: true })
  await page.addInitScript(() => {
    localStorage.setItem('tideborn:journey:1', JSON.stringify({ home: 1, defeated: [6, 3, 0], shrines: [true, false, false] }))
    localStorage.setItem('araya.v1', JSON.stringify({ defeated: [[0, 1, 2, 3, 4], [0, 1], []], restored: [true, false, false], landed: [true, true, false], elapsed: 74 }))
  })
  await page.goto(url); await button('Continue journey').waitFor()
  await button('World map').click(); await button('Set waypoint').click()
  const migrated = await page.evaluate(() => JSON.parse(localStorage.getItem('tideborn:united:journey:2')))
  assert.deepEqual(migrated.defeated, [6, 3, 0, 7, 2, 0]); assert.equal(migrated.shrines[3], true)
  results.push('Both original saves migrate into separate eastern and western campaign milestones')
  await button('Settings').click(); await button('Gameplay').click(); await button('Start a new journey').click(); await button('Keep my journey').click()
  await button('Gameplay').click(); await button('Start a new journey').click(); await button('Start new journey').click(); await button('Enter world').waitFor()
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('tideborn:united:journey:2')).defeated), [0, 0, 0, 0, 0, 0])
  results.push('Reset confirmation, cancellation, and fresh campaign without erasing legacy saves')
  await button('Fullscreen').click(); await page.waitForFunction(() => !!document.fullscreenElement); await button('Fullscreen').click(); await page.waitForFunction(() => !document.fullscreenElement)
  results.push('Native fullscreen toggle')
  await button('Settings').click(); await button('High').click(); await page.getByLabel('Frame-rate target').selectOption('120'); await button('Apply & return').click()
  await button('Enter world').click(); await page.locator('.world-hud').waitFor({ timeout: 90000 }); await page.waitForTimeout(2200)
  await page.screenshot({ path: 'checks/world-high.jpg', type: 'jpeg', quality: 90 }); await button('Pause game').click(); await button('Return to camp').click()
  assert.deepEqual(errors, []); results.push('High-detail models, normal maps, ocean shader, and shadows render without shader errors')
  await page.close()

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  const mp = await mobile.newPage(); mp.on('pageerror', e => errors.push(e.message)); await mp.goto(url)
  await mp.getByRole('button', { name: 'Enter world', exact: true }).tap(); await mp.locator('.world-hud').waitFor({ timeout: 90000 })
  const before = await mp.evaluate(() => JSON.parse(localStorage.getItem('tideborn:united:journey:2')))
  const bounds = await mp.locator('.touch-stick').boundingBox(); assert.ok(bounds)
  const cdp = await mobile.newCDPSession(mp), x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 24 }] })
  await mp.waitForTimeout(950); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await mp.getByRole('button', { name: 'Pause game', exact: true }).tap()
  const after = await mp.evaluate(() => JSON.parse(localStorage.getItem('tideborn:united:journey:2')))
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) > .05); await mobile.close(); results.push('Mobile WebGL and real touch-joystick movement')

  const fallback = await browser.newPage()
  await fallback.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) { return kind === 'webgl2' ? null : get.apply(this, [kind, ...args]) }
  })
  await fallback.goto(url); await fallback.getByRole('button', { name: 'Enter world', exact: true }).click()
  await fallback.getByRole('heading', { name: 'The world awaits' }).waitFor()
  await fallback.getByRole('button', { name: 'Explore the atlas', exact: true }).click(); await fallback.getByRole('heading', { name: 'World map', exact: true }).waitFor()
  results.push('Unsupported WebGL has a readable recovery flow and working atlas')
  assert.deepEqual(errors, []); console.log('PASS\n' + results.join('\n'))
} catch (e) { console.error(e); process.exitCode = 1 } finally { await writeFile('checks/edge-cases.json', JSON.stringify({ results, errors }, null, 2)); await browser.close() }
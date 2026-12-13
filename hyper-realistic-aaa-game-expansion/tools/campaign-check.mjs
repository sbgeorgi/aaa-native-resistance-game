import { chromium } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

// Reposition between independent scenarios; interactions, combat, sailing and rewards use the live simulation.
const browser = await chromium.launch({
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
})
const page = await browser.newPage({ viewport: { width: 1024, height: 650 } })
try {
  await page.goto('http://localhost:5173')
  const report = await page.evaluate(async () => {
    const [{ Game }, { loadAssets }, w] = await Promise.all([
      import('/src/game/game.ts'),
      import('/src/game/assets.ts'),
      import('/src/game/world.ts'),
    ])
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'position:fixed;inset:0;width:1024px;height:550px;z-index:900'
    document.body.append(canvas)
    const results = [],
      events = [],
      s = w.newJourney()
    const g = new Game(
      canvas,
      await loadAssets(() => {}, true),
      s,
      { ...w.defaults, quality: 'Performance' },
      { hud: () => {}, event: (e) => events.push(e) },
    )
    const assert = (ok, msg) => {
      if (!ok) throw new Error(msg)
      results.push(msg)
    }
    g.input.reset(true)
    const step = (t = 0.12, keys = []) => {
      g.input.down = new Set(keys)
      for (let i = 0; i < Math.ceil(t / 0.04); i++) g.tick(0.04)
      g.input.down.clear()
    }
    const place = (site, u, v) => {
      Object.assign(s, w.world(site, u, v), { aboard: -1, yaw: w.towns[site].angle })
      g.height = g.lands[site].floor(s)
      g.vertical = 0
      g.tick(0)
    }
    const act = () => {
      g.input.press('interact')
      step(0.04)
    }
    const originalCost = {
      drawCalls: g.renderer.info.render.calls,
      triangles: g.renderer.info.render.triangles,
      renderSize: [canvas.width, canvas.height],
    }
    place(0, 41.42, 4.7)
    act()
    assert(s.elders.includes(0) && g.cue.type === 'talk', 'Elder conversation is recorded in the journal')
    place(0, 36.5, 7.8)
    act()
    assert(events.includes('cache'), 'Physical camp chest opens persistent storage')
    const fruit = s.pack.guava
    place(0, 45, 0.4)
    act()
    assert(s.pack.guava === fruit + 1, 'Village stall adds real provisions')
    place(0, 74, w.towns[0].dock + 1.28)
    act()
    assert(s.aboard === 0, 'Canoe can be boarded from the pier')
    const leave = { x: s.x, z: s.z }
    step(1.9, ['KeyW'])
    assert(w.distance(leave, s) > 5, 'Canoe responds to sailing controls')
    const oldYaw = g.fleet.current.yaw
    step(0.6, ['KeyD', 'KeyW'])
    assert(g.fleet.current.yaw !== oldYaw, 'Vessel steering changes heading')
    act()
    assert(s.aboard === -1, 'Vessel disembarkation')
    for (let site = 0; site < w.towns.length; site++) {
      const town = w.towns[site]
      const [u, v] = town.temple
      place(site, u, v + 13)
      step(2.24, ['KeyW'])
      act()
      if (!s.shrines[site])
        throw new Error(
          `${town.name} shrine approach: ${JSON.stringify({ position: w.local(site, s), height: g.height, prompt: g.prompt?.label, temple: town.temple })}`,
        )
      assert(s.shrines[site], `${town.name}: climbable sun court and permanent vitality upgrade`)
      place(site, 55, 24)
      s.gear = 'bow'
      let t = 0
      while (!w.isFree(s, site) && t++ < 720 && s.hp > 0) {
        const target = g.campaign.target(70, true)
        if (target) s.yaw = w.bearing(s, target.pos)
        if (g.charge <= 0) g.input.press('sun')
        step(0.12, ['KeyF'])
      }
      assert(w.isFree(s, site), `${town.name}: both landings and commander defeated`)
    }
    step(4)
    assert(
      s.finished && events.includes('victory'),
      'Six-island campaign victory, not premature three-island victory',
    )
    place(2, 70.5, w.towns[2].dock + 2)
    act()
    assert(s.spirit, 'Fictional reef guardian can be encountered at Itabo')
    const ship = s.boats[2]
    const next = w.offset(ship, 5, ship.yaw + Math.PI / 2)
    Object.assign(s, next, { aboard: -1 })
    g.height = -0.8
    g.tick(0)
    act()
    assert(s.aboard === 2, 'Caravel can be seized and piloted')
    const start = { x: s.x, z: s.z }
    step(1.7, ['KeyW'])
    assert(w.distance(s, start) > 5, 'Captured caravel sails')
    act()
    g.guard = g.hurt = 0
    g.takeDamage(999)
    assert(events.includes('lost') && s.hp === 0, 'Defeat event')
    g.revive()
    assert(s.hp === w.maxHp(s) && s.finished, 'Respawn retains campaign completion and upgrades')
    assert(s.visited.length === 6, 'All six fast-travel destinations unlocked by landfall')
    g.travel(3)
    g.tick(0.1)
    g.draw()
    assert(s.home === 3 && Number.isFinite(s.x), 'Fast travel to the expanded western harbor')
    const settlements = w.towns.map((t, i) => ({
      island: t.name,
      houses: t.homes.length,
      enemies: w.total(i),
    }))
    const final = {
      results,
      events,
      settlements,
      initialRender: originalCost,
      maxVitality: w.maxHp(s),
      liberated: w.freed(s),
    }
    g.dispose()
    return final
  })
  await writeFile('checks/campaign.json', JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
}

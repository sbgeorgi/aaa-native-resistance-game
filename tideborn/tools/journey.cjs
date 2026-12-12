// Browser integration run: fixed steps keep the same test viable on a CPU renderer.
async function testJourney(page, snap) {
  await page.evaluate(() => {
    const { world, local, towns, pinPosition } = lib
    const { journey: p, input } = g
    window.printState = (label) => {
      const q = local(lib.nearest(p), p)
      console.log(
        label,
        q.x.toFixed(2),
        q.z.toFixed(2),
        'boat',
        p.aboard,
        'HP',
        p.hp.toFixed(0),
        'score',
        p.defeated.join(),
        'prompt',
        g.prompt?.label,
        'defended',
        p.finished,
      )
    }
    window.press = (act) => {
      input.press(act)
      step([], 0.12)
    }
    window.place = (i, x, z, a = 0) => {
      const q = world(i, x, z)
      move(q.x, q.z, a + towns[i].angle, 0.12, 3)
    }
    window.guard = (i) => {
      if (i) place(i, 54, 16)
      step(['KeyF', 'KeyW'], 2.12)
      press('sun')
      for (let n = 0; n < 70 && !lib.isFree(p, i); n++) {
        const threat = g.campaign.target(70, true)
        if (threat) p.yaw = lib.bearing(p, threat.pos)
        step(['KeyF'], 0.34)
      }
      printState('defense ' + i)
      if (!lib.isFree(p, i)) throw Error('defense incomplete')
    }
    window.ruin = (i) => {
      const [x, z] = towns[i].temple
      place(i, x, z + 13)
      step(['KeyW'], 2.24)
      printState('climb')
      press('interact')
      if (!p.shrines[i]) throw Error('shrine inaccessible')
    }
    window.boat = (idx) => {
      const vessel = p.boats[idx],
        i = lib.nearest(vessel)
      let q = offsetPoint()
      function offsetPoint() {
        return lib.offset(vessel, idx % 3 === 2 ? 5 : 2.5, vessel.yaw + Math.PI / 2)
      }
      if (idx === 0) q = world(i, 74, towns[i].dock + 1.28)
      move(q.x, q.z, vessel.yaw, 0.07, 5)
      printState('approach')
      press('interact')
      if (p.aboard !== idx) throw Error('boarding failed')
      step(['KeyW'], 1.6)
      printState('travel')
      if (g.fleet.speed < 2) throw Error('vessel cannot sail')
      step(['KeyA', 'KeyW'], 0.54)
      step([], 1.94)
      g.draw()
    }
    window.crossing = (i) => {
      const goal = pinPosition({ site: i, kind: 'pier' })
      let loops = 0
      while (lib.distance(goal, p) > (g.fleet.large ? 21 : 16) && loops++ < 520) {
        const a = lib.angleDelta(g.fleet.current.yaw, lib.bearing(p, goal))
        const keys = Math.abs(a) > 0.064 ? [a > 0 ? 'KeyD' : 'KeyA'] : []
        if (Math.abs(a) < 0.45) keys.push('KeyW')
        step(keys, 0.084)
      }
      printState('arrival')
      if (lib.distance(goal, p) > 23) throw Error('crossing failed')
      press('interact')
      if (p.aboard !== -1) throw Error('could not disembark')
      printState('disembark')
    }
  })
  await snap('afterBattle', () => {
    guard(0)
    step([], 4)
    g.draw()
  })
  await snap('temple', () => {
    ruin(0)
    g.draw()
  })
  await snap('atSea', () => boat(0))
  await snap('east', () => {
    crossing(1)
    guard(1)
    ruin(1)
    g.draw()
  })
  await snap('aboard', () => boat(5))
  await snap('itabo', () => {
    crossing(2)
    guard(2)
    ruin(2)
    step([], 4)
    g.draw()
    printState('finish')
    if (!g.journey.finished) throw Error('victory missing')
  })
  await snap('launch', () => boat(9))
  await page.evaluate(() => {
    press('interact')
    place(0, 41.3, 4.8)
    press('interact')
    if (g.cue?.type !== 'talk') throw Error('villager dialogue')
    place(0, 45, 0.42)
    g.journey.hp = 39
    press('interact')
    if (g.journey.hp !== 160) throw Error('fruit interaction')
    g.takeDamage(999)
    if (g.journey.hp !== 0) throw Error('defeat missing')
    g.revive()
    if (g.journey.hp !== 160 || !g.journey.finished) throw Error('respawn')
    console.log('PASS: defense, shrines, sailing, health, villagers, defeat and respawn')
  })
}
module.exports = testJourney

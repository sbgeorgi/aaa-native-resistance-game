// 0.29 the life of the village (src/game/villagers.ts) on the real Simulation without WebGL: where people stand, how fast they go, what
// they do about foes, runners, storms, sails and a fight won, and that it repeats. Exits non-zero on the first broken rule.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { expedition, fresh, maxHp } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { dist, ground, place, angle, delta } = require('../src/game/world.ts')
const { campfire, market } = require('../src/game/places.ts')
const { createVillagers } = require('../src/game/villagers.ts')

class TestInput {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1
  keys = new Set(); press = new Set(); release = new Set()
  holding(key) { return this.keys.has(key) }
  hit(key) { return this.press.delete(key) }
  lifted(key) { return this.release.delete(key) }
  up(key) { this.keys.delete(key); this.release.add(key) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() }
  clean() { this.press.clear(); this.release.clear() }
}
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }

// The solid things village.ts stands on island 0 (the renderer adds them, so a headless run must)
const SOLID = [[-9.75, 36.5, 4.74, 'hut'], [10.65, 37, 3.31, 'hut'], [-12.7, 17.3, 3.28, 'hut'], [14.5, 16.1, 2.61, 'hut'], [-13.2, 47.3, 2.83, 'hut'], [11.89, 49, 3.44, 'hut'], [-25, 33, 3.71, 'hut'], [22, 33, 2.83, 'hut'], [-26, 18, 3.34, 'hut'], [27.54, 15, 2.92, 'hut'], [-3.34, 32.7, 0.55, 'column'], [8, 25, 1.11, 'stall'], [-17, 24, 1.1, 'stall'], [-5.43, 28, 0.5, 'prop']]

/** A village with Amana standing quietly at (u, v), facing away from nobody in particular */
function village(u = 0, v = 62, site = 0, count = 27, hour = 12) {
  const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, site, false, { ...fresh({ ...defaults }), level: 1 }), new TestInput(), () => {})
  s.paused = false
  s.j.hp = maxHp(s.j)
  s.j.hour = hour
  s.weather = 'Clear'
  s.combat.mobs.length = 0
  s.barriers = SOLID.map(([x, z, r, k]) => ({ ...place(site, x, z), r, h: 99, k }))
  const sim = { s, folk: null, life: createVillagers(), site, count }
  put(sim, place(site, u, v))
  tick(sim, 1 / 60)
  return sim
}
function put({ s }, p) { s.j.x = p.x; s.j.z = p.z; s.y = Math.max(0, ground(p)); s.speed = 0 }
function tick(sim, seconds, each) {
  for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
    each?.('before')
    sim.s.time += 1 / 60
    sim.folk = sim.life.update(sim.s, sim.site, sim.count, 61)
    each?.('after')
  }
}
const inside = (s, v) => s.barriers.find((w) => dist(w, v) < w.r + 0.25)
const who = (v) => `#${v.k} ${v.role} ${v.state} at u ${(v.x - place(0).x).toFixed(1)} v ${(v.z - place(0).z).toFixed(1)}`

// ---- a quiet day ----
{
  const sim = village()
  ok(sim.folk.length === 27 && new Set(sim.folk.map((v) => v.k)).size === 27, '27 people on the home island')
  let fastest = 0
  const done = {}, handed = new Set()
  let carried = false, together = 0, talked = 0, travelled = 0
  const from = sim.folk.map((v) => ({ x: v.x, z: v.z }))
  tick(sim, 150, (when) => {
    if (when !== 'after') return
    for (const v of sim.folk) {
      fastest = Math.max(fastest, v.speed)
      if (v.act) done[v.act] = true
      if (v.talking) talked++
      travelled += v.speed / 60
    }
    const porter = sim.folk[4]
    if (porter.act === 'carry' && porter.speed > 0.5) carried = true
    for (const v of sim.folk) if (v.role !== 'carry' && v.act === 'carry' && !handed.has(v.k)) {
      handed.add(v.k)
      const giver = sim.folk.find((o) => o.role === 'carry' && o.partner === v.k)
      ok(giver && dist(giver, v) < 1.5, 'handed over at arm\'s length' + (giver ? ', ' + dist(giver, v).toFixed(2) : ''))
    }
    if (dist(sim.folk[6], sim.folk[10]) < 1.4 && sim.folk[6].speed > 0.3 && sim.folk[10].speed > 0.3) together++
  })
  for (const v of sim.folk) {
    ok(ground(v) > 0.05, 'dry ground after 150 s: ' + who(v))
    ok(!inside(sim.s, v), 'outside every solid thing: ' + who(v))
  }
  ok(fastest <= 4.6 && fastest > 1, 'walking and playing speeds, fastest ' + fastest.toFixed(2))
  for (const act of ['pound', 'weave', 'gather', 'sweep', 'sharpen', 'fish', 'sit', 'carry', 'lean', 'stretch', 'cheer']) ok(done[act], 'someone does ' + act)
  ok(travelled > 300, 'the village moves about, ' + travelled.toFixed(0) + ' m')
  ok(sim.folk.every((v, i) => v.role === 'carry' || v.role === 'fish' || dist(v, from[i]) < 45), 'only the porters cross the village')
  ok(carried, 'a porter walks with a load')
  ok(handed.size > 0, 'and it ends up in someone else\'s hands')
  ok(together > 120, 'two go about side by side, ' + together + ' frames')
  ok(talked > 600, 'people talk')
  const [a, b] = [sim.folk[1], sim.folk[7]]
  ok(a.partner === 7 && b.partner === 1 && Math.abs(dist(a, b) - 1.15) < 0.35, 'talkers stand a step apart, ' + dist(a, b).toFixed(2))
  // over a few seconds, not one instant: a porter going by may nudge one of them
  let facing = 0
  tick(sim, 6, (when) => { if (when === 'after' && Math.abs(delta(a.yaw, angle(a, b))) < 0.2 && Math.abs(delta(b.yaw, angle(b, a))) < 0.2) facing++ })
  ok(facing > 250, 'and face each other, ' + facing + ' of 360 frames')
  ok(sim.folk[2].scale < 0.7 && sim.folk[10].stoop > 0 && sim.folk[0].stoop === 0, 'children are small and elders stoop')
}

// ---- pause, and the same seed twice ----
{
  const a = village(), b = village()
  tick(a, 20)
  tick(b, 20)
  ok(a.folk.every((v, i) => v.x === b.folk[i].x && v.z === b.folk[i].z && v.yaw === b.folk[i].yaw), 'same site, same life')
  const held = a.folk.map((v) => [v.x, v.z, v.yaw, v.timer])
  for (let n = 0; n < 120; n++) a.life.update(a.s, 0, 27, 61)
  ok(a.folk.every((v, i) => v.x === held[i][0] && v.z === held[i][1] && v.yaw === held[i][2] && v.timer === held[i][3]), 'a paused sim moves nobody')
}

// ---- a foe comes ----
{
  const sim = village()
  tick(sim, 5)
  const foe = { ...place(0, 0.5, 24), hp: 10 }
  sim.s.combat.mobs.push(foe)
  const close = sim.folk.filter((v) => dist(v, foe) < 16.5), was = close.map((v) => dist(v, foe))
  ok(close.length > 8, 'the foe is in among them')
  tick(sim, 0.5)
  for (const v of close) ok(v.state === 'flee' || v.state === 'cower', 'flees or cowers within half a second: ' + who(v))
  tick(sim, 2)
  const gained = close.reduce((sum, v, i) => sum + dist(v, foe) - was[i], 0) / close.length
  ok(gained > 1.5, 'they draw away from it, ' + gained.toFixed(1) + ' m on average')
  ok(close.every((v) => v.state !== 'cower' || v.act === 'cower'), 'whoever cowers looks it')
  for (const v of close) ok(ground(v) > -0.1 && !inside(sim.s, v), 'no one flees into a wall or the sea: ' + who(v))
  sim.s.combat.mobs.length = 0
  tick(sim, 4)
  ok(close.every((v) => v.state !== 'flee' && v.state !== 'cower'), 'and calm down once it is gone')
}

// ---- a runner, and a walker ----
{
  const bump = (speed) => {
    const sim = village()
    tick(sim, 2)
    const v = sim.folk[0]
    let fell = 0, stunned = 0, downFor = 0
    // Amana held right against them, going at `speed`
    sim.s.facing = 0
    tick(sim, 0.1, (when) => {
      if (when === 'before') { put(sim, { x: v.x, z: v.z + 0.4 }); sim.s.speed = speed; sim.s.vx = 0; sim.s.vz = -speed }
      else { fell = Math.max(fell, v.down); stunned = Math.max(stunned, v.stun) }
    })
    put(sim, place(0, 0, 62))
    tick(sim, 4, (when) => { if (when === 'after' && v.down > 0) downFor += 1 / 60 })
    return { fell, stunned, downFor, v }
  }
  const sprint = bump(8), run = bump(5), walk = bump(2.5)
  ok(sprint.fell > 1.5 && Number.isFinite(sprint.v.fall), 'a sprint knocks them down')
  ok(sprint.downFor < 2.5 && sprint.v.down === 0, 'and they are up again in under 2.5 s')
  ok(run.fell === 0 && run.stunned > 0.4, 'a run only staggers them')
  ok(walk.fell === 0 && walk.stunned === 0, 'walking into someone never knocks them over')
}

// ---- up again: no greeting, and not inside her legs ----
{
  const sim = village()
  tick(sim, 2)
  const v = sim.folk[0]
  sim.s.facing = 0
  tick(sim, 0.1, (when) => { if (when === 'before') { put(sim, { x: v.x, z: v.z + 0.4 }); sim.s.speed = 8; sim.s.vz = -8 } })
  put(sim, { x: v.x, z: v.z - 0.2 }) // she stops where the run ended, on top of them
  const greeted = []
  tick(sim, 4, (when) => { if (when === 'after') greeted.push(v.act) })
  ok(!greeted.includes('greet') && !greeted.includes('wave') && greeted.includes('dust') && greeted.includes('scold'), 'gets up, dusts off and scolds, with no greeting')
  ok(dist(v, sim.s.j) > 0.9, 'and is clear of her legs, ' + dist(v, sim.s.j).toFixed(2) + ' m')
}

// ---- the occupied island: the guards keep their post ----
{
  const sim = village(0, 40, 7, 9, 12)
  sim.s.j.flags = sim.s.j.flags.filter((f) => f !== 'liani_free')
  tick(sim, 20)
  const guard = sim.folk[0], post = { x: guard.x, z: guard.z }
  sim.s.combat.mobs.push({ x: guard.x + 4, z: guard.z, hp: 10, boat: false })
  let kept = true
  tick(sim, 3, (when) => { if (when === 'after' && (guard.state === 'flee' || guard.state === 'cower' || guard.down > 0)) kept = false })
  ok(kept && dist(guard, post) < 1, 'a guard neither runs nor cowers, ' + guard.state)
  sim.s.combat.mobs.length = 0
  sim.s.facing = 0
  tick(sim, 0.2, (when) => { if (when === 'before') { put(sim, { x: guard.x, z: guard.z + 0.4 }); sim.s.speed = 8 } })
  ok(guard.down === 0 && guard.stun === 0, 'and is not bowled over')
}

// ---- night: the areíto, the drum and the fire ----
{
  const sim = village(0, 62, 0, 27, 19.5)
  tick(sim, 45)
  const fire = campfire(0), dancers = sim.folk.filter((v) => v.role === 'dance')
  for (const v of dancers) ok(v.state === 'dance' && v.act === 'dance' && Math.abs(dist(v, fire) - 3.2) < 0.9, 'dancers ring the fire: ' + who(v) + ' ' + dist(v, fire).toFixed(1))
  ok(sim.folk[24].act === 'drum', 'the drummer drums')
  const sat = sim.folk.filter((v) => ['sit', 'weave', 'elder'].includes(v.role) && v.act === 'sit' && dist(v, fire) < 3.4)
  ok(sat.length >= 3, 'the old and the sitters come to the fire, ' + sat.length)
}

// ---- storm: under the eaves ----
{
  const sim = village()
  tick(sim, 5)
  sim.s.weather = 'Storm'
  let pointed = 0
  tick(sim, 2, () => { pointed = Math.max(pointed, sim.folk.filter((v) => v.point && v.act === 'point').length) })
  ok(pointed >= 5, 'weather coming: arms out to sea, ' + pointed)
  tick(sim, 30)
  // a hut's thatch reaches 1.32 of its wall barrier; a stall's awning is high
  const under = sim.folk.filter((v) => v.fade > 0 && sim.s.barriers.some((w) => (w.k === 'hut' || w.k === 'stall') && dist(v, w) < (w.k === 'hut' ? w.r * 1.32 + 0.3 : w.r + 1.3)))
  ok(under.length >= 22, 'most of the village is under a roof, ' + under.length + ' of 27')
  ok(sim.folk.filter((v) => v.speed < 0.2 && ['lean', 'squat', 'sit'].includes(v.act)).length >= 20, 'and waits it out')
  let tight = 0
  for (const a of under) for (const b of under) if (a.k < b.k && dist(a, b) < 0.45) tight++
  ok(tight === 0, 'each with room of their own, ' + tight + ' on top of each other')
}

// ---- a fight won nearby ----
{
  const sim = village(0, 30)
  tick(sim, 3)
  const foe = { ...place(0, 2, 27), hp: 10 }
  sim.s.combat.mobs.push(foe)
  tick(sim, 3)
  foe.hp = 0
  sim.s.combat.last.kill = sim.s.time
  let cheering = 0
  tick(sim, 11, () => { cheering = Math.max(cheering, sim.folk.filter((v) => v.act === 'cheer' && dist(v, sim.s.j) < 6).length) })
  ok(cheering >= 6, 'they gather round and cheer, ' + cheering)
}

// ---- children ----
{
  const sim = village()
  tick(sim, 3)
  const child = sim.folk[2]
  put(sim, { x: child.x + 3, z: child.z })
  tick(sim, 1)
  // a stroll up the plaza
  let walked = 0
  tick(sim, 6, (when) => {
    if (when !== 'before') return
    walked += 1.6 / 60
    put(sim, place(0, 1, 18 + walked))
    sim.s.speed = 1.6
    sim.s.facing = Math.PI
  })
  sim.s.speed = 0
  tick(sim, 3)
  ok(child.state === 'play' && dist(child, sim.s.j) < 3.2, 'a child trails Amana, ' + dist(child, sim.s.j).toFixed(1) + ' m off')
  ok(Math.abs(delta(child.yaw, sim.s.facing)) < 0.3, 'and looks the way she looks')
  sim.s.crouch = true
  tick(sim, 1)
  ok(child.act === 'squat', 'and squats when she does, got ' + child.act)
}

// ---- a sail ----
{
  const sim = village()
  tick(sim, 3)
  sim.s.combat.mobs.push({ ...place(0, 20, -40), hp: 10, boat: true })
  let pointed = 0
  tick(sim, 2, () => { pointed = Math.max(pointed, sim.folk.filter((v) => v.point).length) })
  ok(pointed >= 5, 'a sail is pointed out, ' + pointed)
  tick(sim, 5)
  ok(sim.folk.every((v) => !v.point), 'and then they get on with it')
}

// ---- heads out of the thatch, bodies apart, the camera left clear ----
{
  const sim = village()
  tick(sim, 40)
  const thatched = (v) => sim.s.barriers.some((w) => w.k === 'hut' && dist(v, w) < w.r * 1.15)
  ok(sim.folk.every((v) => !thatched(v)), 'nobody stands under a low eave in fair weather')
  const foe = { ...place(0, 8, 22), hp: 10 }
  put(sim, place(0, -12, 20))
  sim.s.j.yaw = angle(sim.s.j, foe)
  sim.s.combat.mobs.push(foe)
  tick(sim, 3)
  const scared = sim.folk.filter((v) => v.state === 'flee' || v.state === 'cower')
  const piled = scared.filter((v) => scared.some((o) => o !== v && dist(o, v) < 0.6))
  ok(scared.length > 5 && piled.length === 0, 'the frightened keep apart, ' + piled.length + ' of ' + scared.length)
  sim.s.combat.mobs.length = 0
  sim.s.combat.last.kill = sim.s.time
  tick(sim, 14)
  const j = sim.s.j
  const inWay = sim.folk.filter((v) => v.act === 'cheer' && dist(v, j) < 6 && Math.abs(delta(j.yaw + Math.PI, angle(j, v))) < 0.5)
  ok(inWay.length === 0, 'no cheerer stands between her and the camera, ' + inWay.length)
  // somebody lying down is walked round
  const down = sim.folk[0], other = sim.folk[1]
  down.down = 3
  Object.assign(other, { x: down.x + 0.2, z: down.z, down: 0, stun: 0 })
  tick(sim, 0.2)
  ok(dist(down, other) > 0.75, 'nobody stands in the one knocked down, ' + dist(down, other).toFixed(2))
}

// ---- huts built after the village, and a change of quality ----
{
  const sim = village()
  const built = sim.s.barriers
  sim.s.barriers = []
  sim.life = createVillagers()
  tick(sim, 1)
  sim.s.barriers = built
  tick(sim, 1)
  ok(sim.folk.every((v) => !built.some((w) => w.k === 'hut' && dist(v.home, w) < w.r)), 'no home inside a hut that was built late')
  tick(sim, 30)
  const was = sim.folk.slice(0, 12).map((v) => ({ x: v.x, z: v.z }))
  sim.count = 12
  tick(sim, 1 / 60)
  ok(sim.folk.length === 12 && sim.folk.every((v, i) => dist(v, was[i]) < 0.3), 'the small set is the same people, where they were')
  sim.count = 27
  tick(sim, 1 / 60)
  ok(sim.folk.length === 27, 'and back')
}

// ---- smaller places ----
{
  const fast = village(0, 62, 0, 12)
  tick(fast, 30)
  ok(fast.folk.length === 12, 'the small set')
  const away = village(0, 40, 1, 9)
  tick(away, 30)
  ok(away.folk.length === 9 && away.folk.every((v) => ground(v) > 0.05), 'nine on another island, all on land')
  const captives = village(0, 40, 7, 9, 19)
  captives.s.j.flags = captives.s.j.flags.filter((f) => f !== 'liani_free')
  tick(captives, 30)
  ok(captives.folk.every((v) => !v.act || v.act === 'sit' || v.act === 'lean'), 'captives only sit and lean')
  ok(market(0).x, 'market')
}


// ---- exact parts: a long wall across the plaza is a wall, and the open ground inside its circle is open ----
{
  const { part, deepest } = require('../src/game/solids.ts')
  const sim = village(0, 62), at = place(0, 0, 27), wall = part(at.x, at.z, 9, 0.3, 0, 0, -99, ground(at) + 4)
  sim.s.barriers.push({ x: at.x, z: at.z, r: 9.3, h: ground(at) + 4, parts: [wall] })
  const fresh = { ...sim, life: createVillagers() }
  tick(fresh, 1 / 60)
  const roomy = fresh.folk.filter((v) => dist(v.home, at) < 8).length
  let deep = 0
  tick(fresh, 60, (when) => { if (when === 'after') for (const v of fresh.folk) deep = Math.max(deep, deepest([wall], v.x, v.z, ground(v), { r: 0.34, tall: 1.7 })) })
  ok(deep < 0.05, `a villager ${deep.toFixed(2)} m into the wall`)
  ok(roomy >= 4, `only ${roomy} at home inside the wall's circle, where the ground is open`)
}

// ---- the porter's spot lies against the drawn counter: they still get their load, from whichever corner they come ----
{
  const { shape, around } = require('../src/game/shapes.ts')
  for (const [u, w] of [[-0.1, -1.1], [2.5, 0], [0, 2.8], [-3, 1.5]]) {
    const sim = village(0, 62), shop = market(0), parts = shape('stall', shop.x, ground(shop), shop.z, -0.48, 1)
    sim.s.barriers.push({ x: shop.x, z: shop.z, r: around(parts, shop.x, shop.z), h: ground(shop) + 2.6, k: 'stall', parts })
    const v = sim.folk[4]
    Object.assign(v, { x: shop.x + u, z: shop.z + w })
    let loads = 0, was, mark = { x: v.x, z: v.z }, still = 0, longest = 0
    tick(sim, 90, (when) => {
      if (when !== 'after') return
      if (v.act === 'gather' && was !== 'gather') loads++
      was = v.act
      if (v.state !== 'walk' || dist(v, mark) > 0.5) { mark = { x: v.x, z: v.z }; still = 0 } else longest = Math.max(longest, (still += 1 / 60))
    })
    ok(loads >= 2 && longest < 10, `porter from ${u},${w}: ${loads} loads, ${longest.toFixed(1)} s on one spot`)
  }
}
// ---- two overlapping stones cover the porter's spot: a place beside them is taken, not one that the two push to and fro ----
{
  const sim = village(0, 62), shop = market(0), x = shop.x - 2, z = shop.z - 0.4
  // a stone on each side of the spot, so that pushing out of one goes into the other (island 30 had three boulders like this)
  for (const u of [1.3, -1.3]) sim.s.barriers.push({ x: x + u, z, r: 1.3, h: 99, k: 'rock' })
  const fresh = { ...sim, life: createVillagers() }
  tick(fresh, 1 / 60)
  const v = fresh.folk[4]
  let loads = 0, was
  tick(fresh, 120, (when) => {
    if (when !== 'after') return
    if (v.act === 'gather' && was !== 'gather') loads++
    was = v.act
  })
  ok(loads >= 2, `porter at two stones: ${loads} loads in 120 s`)
}
// ---- island 30: a steep village with stones that hang over the lower slope. Whoever walks in under one is not lifted into it by the ground,
// and whoever stands in one when it is built is led out ----
{
  const { part, deepest, HERO } = require('../src/game/solids.ts')
  const sim = village(0, 62, 30, 9), c = place(30), at = (x, z) => ({ x: c.x + x, z: c.z + z })
  // where the drawn stones lie: [x, z, half, underside, top]
  const ledge = ([x, z, half, lo, hi]) => ({ ...at(x, z), r: half + 0.5, h: hi, k: 'boulder', parts: [part(c.x + x, c.z + z, half, half, 0.4, 0.4, lo, hi, true)] })
  sim.s.barriers = [[2.09, 28.01, 0.7, 8.58, 9.92], [-4, 28.1, 1.5, 7.06, 10.9], [8.2, 9.9, 1.6, 6.63, 12], [4.3, 11.6, 1.6, 10.03, 14.1]].map(ledge)
  const life = createVillagers(), feet = (v) => v.on ?? ground(v)
  const folk = { ...sim, life }
  put(folk, at(3, 3))
  let deep = 0, frames = 0, sunk = 0, loads = 0, was, all = 0
  tick(folk, 150, (when) => {
    if (when !== 'after') return
    for (const v of folk.folk) {
      const d = deepest(sim.s.near(v), v.x, v.z, feet(v), HERO)
      deep = Math.max(deep, d)
      all++
      if (d > 0.12) frames++
      sunk = Math.max(sunk, ground(v) - feet(v))
    }
    if (folk.folk[4].act === 'carry' && was !== 'carry') loads++
    was = folk.folk[4].act
  })
  ok(deep < 0.12, `island 30: ${frames} of ${all} frames inside a stone, deepest ${deep.toFixed(2)} m`)
  ok(sunk < 0.05, `feet ${sunk.toFixed(2)} m under the ground`)
  ok(loads >= 2, `the porter of island 30 still delivers: ${loads} loads in 150 s`)
  // a stone set down on somebody
  const v = folk.folk[0], g = ground(v)
  sim.s.barriers = [...sim.s.barriers, { x: v.x + 0.3, z: v.z, r: 1.1, h: g + 2, k: 'rock', parts: [part(v.x + 0.3, v.z, 0.6, 0.6, 0.2, 0, g - 3, g + 2)] }]
  tick(folk, 1)
  ok(deepest(sim.s.near(v), v.x, v.z, feet(v), HERO) < 0.05, 'led out of a stone set down on them')
}
console.log(`villagers: ${checks} checks passed`)

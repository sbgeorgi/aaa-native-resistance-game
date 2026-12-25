// Animal behaviour on the real Simulation and island 0, without WebGL: stalking, fright, herd alarm, water, walls, leash, crabs.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file)
const { Simulation } = require('../src/game/simulation.ts')
const { expedition, fresh } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { islands, dist, ground, place, step, angle } = require('../src/game/world.ts')
const { KIN, makeAnimal, thinkAnimal, makeCrab, thinkCrab } = require('../src/game/wildlife.ts')

const settings = () => ({ ...defaults, binds: { ...defaults.binds } })
const s = new Simulation(expedition(settings(), 0, false, fresh(settings())), { down: () => false, hit: () => false, press: new Set(), hold: new Set(), move: { x: 0, z: 0 }, look: { x: 0, y: 0 } }, () => {})
s.barriers = []
const dt = 1 / 60
let t = 0
function hero(p, speed = 0, crouch = false) { s.j.x = p.x; s.j.z = p.z; s.speed = speed; s.crouch = crouch }
function run(herd, seconds, each) {
  for (let f = 0; f < seconds / dt; f++) {
    t += dt
    for (const a of herd) thinkAnimal(a, s, herd, t, dt)
    each?.()
  }
}
// a flat dry meadow to stand in
let meadow
for (let x = -60; x <= 60 && !meadow; x += 8) for (let z = 40; z < 220; z += 8) {
  const p = place(0, x, z)
  if ([...Array(16).keys()].every((k) => [10, 20, 30].every((r) => { const h = ground(step(p, (k / 16) * Math.PI * 2, r)); return h > 3 && Math.abs(h - ground(p)) < r * 0.5 }))) { meadow = p; break }
}
assert.ok(meadow, 'a meadow')
const troop = (species, n = 3) => [...Array(n).keys()].map((i) => makeAnimal(species, step(meadow, (i / n) * Math.PI * 2, 2.5), i + 1))

// a crouched stalker gets close
{
  const [a] = troop('coati', 1)
  a.state = 'graze'; a.until = 1e9; a.yaw = 0
  hero(step(a.p, Math.PI, 20), 1.2, true)
  run([a], 14, () => { const d = dist(a.p, s.j); if (d > 6) hero(step(s.j, angle(s.j, a.p), 1.2 * dt), 1.2, true); else s.speed = 0 })
  assert.ok(a.state !== 'flee' && a.state !== 'hop', `crouched to ${dist(a.p, s.j).toFixed(1)} m without flight, was ${a.state}`)
}
// a sprint at 8 m: startled, then gone; the troop goes with it
for (const species of ['coati', 'tapir']) {
  const herd = troop(species), [a] = herd
  hero(step(a.p, 0, 8), 7)
  const from = { ...s.j }, start = herd.map((o) => dist(o.p, from))
  const seen = new Set()
  let top = 0
  run([...herd], 3, () => { seen.add(a.state); top = Math.max(top, a.speed) })
  assert.ok(seen.has('hop') || seen.has('flee'), `${species} takes fright`)
  assert.ok(seen.has('flee'), `${species} flees: ${[...seen]}`)
  assert.ok(herd.every((o, i) => dist(o.p, from) > start[i] + 3), `${species}: the whole troop runs`)
  assert.ok(top <= KIN[species].top + 0.01, `${species}: no faster than its gallop`)
}
// only one of them can see it: the alarm still spreads
{
  const herd = troop('coati')
  herd.forEach((o) => { o.state = 'graze'; o.until = t + 100 })
  herd[0].fear = 1.5
  hero(step(meadow, 0, 60))
  run(herd, 0.2)
  assert.ok(herd.every((o) => o.fear > 1), 'alarm runs through the troop')
}
// chased for a long time: stays on the leash, never in water, and walks home after
{
  const herd = troop('coati'), [a] = herd
  let wet = 0, far = 0
  hero(step(a.p, 1, 7), 7)
  run(herd, 25, () => {
    if (dist(a.p, s.j) > 6) hero(step(s.j, angle(s.j, a.p), 6.5 * dt), 7)
    for (const o of herd) { wet += ground(o.p) < 0.05 ? 1 : 0; far = Math.max(far, dist(o.p, o.home)) }
  })
  assert.equal(wet, 0, 'none enters water')
  assert.ok(far < KIN.coati.leash + 8, `leash: ${far.toFixed(1)} m`)
  hero(step(meadow, 0, 300))
  run(herd, 70)
  assert.ok(herd.every((o) => dist(o.p, o.home) < 12), `home again: ${herd.map((o) => dist(o.p, o.home).toFixed(0))}`)
}
// chased straight at the sea, it turns aside
{
  let shore
  for (let r = 20; r < 500 && !shore; r += 1) { const p = step(meadow, Math.PI, r); if (ground(p) < 0.05) shore = step(meadow, Math.PI, r - 5) }
  if (shore) {
    const a = makeAnimal('coati', shore, 9)
    a.fear = 1.5; a.yaw = Math.PI
    hero(step(shore, 0, 7), 7)
    let wet = 0
    run([a], 6, () => { wet += ground(a.p) < 0.05 ? 1 : 0; a.fear = 1.5 })
    assert.equal(wet, 0, 'turns at the shore')
  }
}
// a wall of trunks between it and safety: round, never through
{
  const a = makeAnimal('tapir', meadow, 3)
  s.barriers = [...Array(9).keys()].map((k) => { const p = step(step(meadow, Math.PI, 5), Math.PI / 2, (k - 4) * 1.1); return { x: p.x, z: p.z, r: 0.7, h: 99 } })
  a.yaw = Math.PI; a.fear = 1.5
  hero(step(meadow, 0, 6), 7)
  let inside = 0
  run([a], 5, () => { for (const w of s.barriers) inside = Math.max(inside, w.r + KIN.tapir.body - dist(a.p, w)); a.fear = 1.5 })
  assert.ok(inside < 0.02, `through a wall by ${inside.toFixed(2)} m`)
  assert.ok(dist(a.p, meadow) > 6, 'gets away all the same')
  s.barriers = []
}
// the iguana never strays from its spot
{
  const a = makeAnimal('iguana', meadow, 4)
  hero(step(meadow, 0, 3), 3)
  let far = 0, moved = 0
  run([a], 12, () => { far = Math.max(far, dist(a.p, meadow)); moved = Math.max(moved, a.speed); if (dist(a.p, s.j) > 1.5) hero(step(s.j, angle(s.j, a.p), 2 * dt), 3); else s.speed = 0 })
  assert.ok(moved > 1.5, 'it dashes')
  assert.ok(far <= KIN.iguana.leash + 0.5, `iguana ${far.toFixed(1)} m from its place (reach 4.3 m)`)
}
// paused: nothing moves; same seed: same place
{
  const a = makeAnimal('coati', meadow, 7), b = makeAnimal('coati', meadow, 7)
  hero(step(meadow, 0, 200))
  run([a], 20)
  t -= 20
  run([b], 20)
  assert.ok(dist(a.p, b.p) < 1e-6, 'repeatable')
  const was = { ...a.p }
  thinkAnimal(a, s, [a], t, 0)
  assert.deepEqual(a.p, was, 'paused')
}
// crabs sit and scuttle in bursts, raise their claws, then run; never into a hut
{
  const land = islands[0]
  let shore
  for (let r = 0; r < land.rz * 1.4 && !shore; r += 2) { const p = step(land, Math.PI / 2, r); if (ground(p) < 0.8 && ground(p) > 0.3) shore = p }
  assert.ok(shore, 'a beach')
  const c = makeCrab(shore, 2)
  hero(step(shore, 0, 100))
  let still = 0, moving = 0
  for (let f = 0; f < 1200; f++) { t += dt; thinkCrab(c, s, t, dt); if (c.speed) moving++; else still++ }
  assert.ok(still > 200 && moving > 200, `bursts: ${moving} moving, ${still} still`)
  hero(step(c.p, 0, 3.5))
  for (let f = 0; f < 60; f++) { t += dt; thinkCrab(c, s, t, dt) }
  assert.ok(c.threat > 0.9 && !c.speed, 'squares up')
  hero(step(c.p, 0, 1.5))
  const d = dist(c.p, s.j)
  for (let f = 0; f < 12; f++) { t += dt; thinkCrab(c, s, t, dt) }
  assert.ok(c.speed > 1 && c.threat < 0.5, 'runs')
  for (let f = 0; f < 150; f++) { t += dt; thinkCrab(c, s, t, dt) }
  assert.ok(dist(c.p, s.j) >= 3 && c.threat > 0.8, `clear of the foot, it squares up again (${dist(c.p, s.j).toFixed(1)} m from ${d.toFixed(1)})`)
  // followed, it goes again: never stuck beside the hero, even with water on one side
  for (let n = 0; n < 6; n++) {
    hero(step(c.p, n, 2.2))
    for (let f = 0; f < 90; f++) { t += dt; thinkCrab(c, s, t, dt) }
    assert.ok(dist(c.p, s.j) > 2.6, `chase ${n}: still ${dist(c.p, s.j).toFixed(1)} m away`)
  }
  s.barriers = [{ x: c.p.x + 0.8, z: c.p.z, r: 0.6, h: 99 }]
  hero(step(c.p, 0, 100))
  let inside = 0
  for (let f = 0; f < 1800; f++) { t += dt; thinkCrab(c, s, t, dt); inside = Math.max(inside, 0.6 - dist(c.p, s.barriers[0])) }
  assert.ok(inside <= 0, `crab in the hut by ${inside.toFixed(2)}`)
}
// exact parts: a long wall keeps off only where it stands, not where its circle reaches, and a low top carries the feet
{
  const { part, deepest } = require('../src/game/solids.ts')
  const wall = part(meadow.x, meadow.z, 6, 0.2, 0, 0, -99, ground(meadow) + 4)
  s.barriers = [{ x: meadow.x, z: meadow.z, r: 6.1, h: ground(meadow) + 4, parts: [wall] }]
  const a = makeAnimal('tapir', { x: meadow.x, z: meadow.z + 1.5 }, 5), from = { ...a.p }
  a.state = 'stand'; a.until = t + 1e9
  hero(step(meadow, 0, 300))
  run([a], 1)
  assert.ok(dist(a.p, from) < 0.05, `pushed ${dist(a.p, from).toFixed(2)} m by the empty part of a circle`)
  let deep = 0
  hero({ x: meadow.x, z: meadow.z + 7 }, 7)
  a.yaw = 0
  run([a], 4, () => { a.fear = 1.5; deep = Math.max(deep, deepest([wall], a.p.x, a.p.z, a.y, { r: KIN.tapir.body, tall: 1 })) })
  assert.ok(deep < 0.02, `into the wall by ${deep.toFixed(2)} m`)
  const top = ground(meadow) + 0.3, deck = part(meadow.x, meadow.z, 3, 3, 0, 0, -99, top, true)
  s.barriers = [{ x: meadow.x, z: meadow.z, r: 4.3, h: top, parts: [deck] }]
  const c = makeAnimal('coati', meadow, 3)
  hero(step(meadow, 0, 300))
  thinkAnimal(c, s, [c], t, dt)
  assert.ok(Math.abs(c.y - Math.max(top, ground(c.p))) < 0.01, `a coati on a low deck stands at ${c.y.toFixed(2)}, its top is ${top.toFixed(2)}`)
}
// chased into a thin wall: it goes along it and away, it does not gallop on the spot against it
{
  const { part } = require('../src/game/solids.ts')
  const wz = meadow.z - 3, wall = part(meadow.x, wz, 3, 0.15, 0, 0, -99, ground(meadow) + 3)
  s.barriers = [{ x: meadow.x, z: wz, r: 3.1, h: ground(meadow) + 3, parts: [wall] }]
  for (const species of ['tapir', 'coati'])
    for (const seed of [1, 2, 3, 4]) {
      const a = makeAnimal(species, meadow, seed)
      a.yaw = 0
      let f = 0, spot = 0, was = { ...a.p }
      hero({ x: a.p.x, z: a.p.z + 1.2 }, 5)
      run([a], 6, () => {
        if (++f > 60 && a.speed > 3 && dist(a.p, was) / dt < 0.2 * a.speed) spot += dt
        was = { ...a.p }
        hero({ x: a.p.x, z: a.p.z + 1.2 }, 5)
      })
      assert.ok(spot < 0.5, `${species} ${seed} gallops on the spot for ${spot.toFixed(2)} s`)
    }
}
// a crab that finds itself inside a stone gets out when the foot comes
{
  const { part, deepest } = require('../src/game/solids.ts')
  const at = step(meadow, 0, 8), stone = part(at.x, at.z, 0.8, 0.8, 0.1, 0, -99, ground(at) + 2)
  s.barriers = [{ x: at.x, z: at.z, r: 1.2, h: ground(at) + 2, parts: [stone] }]
  for (let n = 0; n < 8; n++) {
    const c = makeCrab(step(at, (n * Math.PI) / 4, 0.7), n + 1)
    c.home = { ...c.p }
    for (let f = 0; f < 240; f++) { t += dt; hero(step(c.p, (n * Math.PI) / 4 + Math.PI, 0.8)); thinkCrab(c, s, t, dt) }
    assert.ok(deepest([stone], c.p.x, c.p.z, c.y, { r: 0.3, tall: 0.15 }) < 0.02, `crab ${n} still in the stone`)
  }
}
// put near its herd in a stone, driven over ledges: never in a solid when it is drawn, never down a ledge in one tick
{
  const { part, deepest } = require('../src/game/solids.ts')
  for (const species of ['tapir', 'coati']) {
    const body = { r: KIN[species].body, tall: KIN[species].tall }, bars = []
    // blocks of a step and of two steps high, side by side, and a taller stone at the edge of each
    for (let k = 0; k < 24; k++) {
      const p = step(meadow, k * 2.4, 1.5 + k * 0.45), y = ground(p), high = [0.35, 0.75, 1.1][k % 3]
      bars.push({ x: p.x, z: p.z, r: 1.2, h: y + high, parts: [part(p.x, p.z, 0.7, 0.7, 0.1, k, y - 5, y + high, true)] })
    }
    s.barriers = bars
    let deep = 0, drop = 0, way = 0
    for (let seed = 1; seed <= 6; seed++) {
      const a = makeAnimal(species, meadow, seed), at = step(meadow, seed * 2.4, 1.6 + seed * 0.45)
      Object.assign(a.p, at)
      hero(step(at, seed, 4), 5)
      for (let f = 0; f < 900; f++) {
        const y = a.y, p = { ...a.p }
        t += dt
        a.fear = 1.5
        thinkAnimal(a, s, [a], t, dt)
        const to = step(s.j, angle(s.j, a.p), dist(s.j, a.p) > 2 ? 5 * dt : 0)
        hero(to, 5)
        deep = Math.max(deep, deepest(s.near(a.p), a.p.x, a.p.z, a.y, body))
        if (f) { drop = Math.max(drop, y - a.y); way += dist(p, a.p) }
      }
    }
    assert.ok(way > 60, `${species} runs, ${way.toFixed(0)} m`)
    assert.ok(deep < 0.05, `${species} stands ${deep.toFixed(2)} m inside a block`)
    assert.ok(drop < 0.2, `${species} comes down ${drop.toFixed(2)} m in one tick`)
  }
}
console.log('wildlife-check ok')

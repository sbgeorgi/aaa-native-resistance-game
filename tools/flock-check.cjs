// Birds (0.29): never inside the ground, a roof or a trunk; flush when run at, settle again well away; repeatable; still when paused.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const T = require('three')
const { createBirds, createFlock, solidAt, roofAt } = require('../src/game/flock.ts')
const { dist, ground, step, village, tau, islands, nearSite, rand } = require('../src/game/world.ts')
const { berth } = require('../src/game/places.ts')

let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const DT = 1 / 60
const HOME = village(0)

// a village of round huts, a few palms and forest trunks on dry ground, as the engine's barrier list would hold them
function walls() {
  const list = [], rng = rand(71)
  const free = (p, r) => ground(p) > 0.7 && !list.some((w) => dist(w, p) < w.r + r + 1)
  const add = (n, r, make) => {
    for (let k = 0, got = 0; k < 4000 && got < n; k++) {
      const p = step(HOME, rng() * tau, 12 + rng() * 55)
      if (free(p, r)) { list.push({ ...p, ...make(p) }); got++ }
    }
  }
  add(7, 3.04, (p) => ({ r: 3.04, h: 99, k: 'hut' }))
  add(3, 2.6, (p) => ({ r: 2.6, h: 99, k: 'hut', b: true }))
  add(14, 0.2, (p) => ({ r: 0.19, h: ground(p) + 6.4, k: 'palm' }))
  add(40, 0.6, (p) => ({ r: 0.5, h: 99, tree: true }))
  return list
}
const WALLS = walls()
ok(WALLS.filter((w) => w.k === 'hut').length === 10, 'the test village stands')

function make() {
  const s = { j: { x: HOME.x, z: HOME.z }, time: 0, speed: 0, crouch: false, sailing: false, barriers: WALLS, combat: { strike: 0, live: [] } }
  const sim = createBirds(false)
  return { s, sim, birds: () => sim.flocks.flatMap((f) => f.birds) }
}
let worst = { ground: 0, wall: 0, jump: 0, snaps: 0, frames: 0, gap: 9 }
const was = new Map()
function sound(w, when) {
  // two sandpipers on the sand never draw as one bird
  const stand = w.sim.flocks.filter((f) => f.placed && f.kind === 'piper').flatMap((f) => f.birds).filter((b) => b.state === 'ground')
  stand.forEach((a, i) => stand.slice(i + 1).forEach((b) => (worst.gap = Math.min(worst.gap, dist(a, b)))))
  for (const b of w.sim.flocks.filter((f) => f.placed).flatMap((f) => f.birds)) {
    if (!Number.isFinite(b.x + b.y + b.z + b.yaw + b.flap + b.fold + b.pitch + b.roll)) assert.fail(`${b.kind} is NaN ${when}`)
    worst.ground = Math.max(worst.ground, ground(b) - b.y)
    for (const wall of WALLS) worst.wall = Math.max(worst.wall, solidAt(wall, b.x, b.y, b.z) - b.y)
    const at = was.get(b)
    if (at && dist(at, b) + Math.abs(at.y - b.y) < 30) {
      const moved = Math.hypot(b.x - at.x, b.y - at.y, b.z - at.z)
      worst.jump = Math.max(worst.jump, moved)
      worst.frames++
      if (moved > 0.3) worst.snaps++
    }
    was.set(b, { x: b.x, y: b.y, z: b.z })
    if (worst.ground > 0.03 || worst.wall > 0.06) assert.fail(`${b.kind} ${b.k} inside ${worst.ground > 0.03 ? 'the ground' : 'a barrier'} ${when} (${b.state}, ${worst.ground.toFixed(2)}/${worst.wall.toFixed(2)})`)
  }
}
function run(w, seconds, hero) {
  for (let n = Math.round(seconds / DT); n > 0; n--) {
    w.s.time += DT
    hero?.(w.s)
    w.sim.update(w.s)
    sound(w, `at t=${w.s.time.toFixed(2)}`)
  }
}
const flying = (list) => list.filter((b) => b.state === 'fly' || b.state === 'land').length
// run the hero at a point, stopping short of it
const toward = (p, speed, stop) => (s) => {
  const d = dist(s.j, p)
  s.speed = d > stop ? speed : 0
  if (d > stop) Object.assign(s.j, step(s.j, Math.atan2(p.x - s.j.x, s.j.z - p.z), speed * DT))
}

const w = make()
ok(islands[nearSite(HOME).id].peak >= 40, 'the home island has macaws')
run(w, 3)
const pipers = w.sim.flocks.find((f) => f.kind === 'piper'), macaws = w.sim.flocks.filter((f) => f.kind === 'macaw')
ok(pipers.placed && pipers.birds.length === 6, 'six sandpipers on the shore')
ok(macaws.length === 2 && macaws.every((f) => f.placed && f.birds.length === 4), 'two flocks of four macaws')
ok(pipers.birds.every((b) => ground(b) > 0.02 && ground(b) < 0.85), 'sandpipers stand on the tideline')
ok(macaws.every((f) => f.birds.every((b) => b.state === 'ground' && b.fold > 0.3 && b.y > ground(b) + 2)), 'macaws start perched up high')
ok(macaws.flatMap((f) => f.birds).every((b) => WALLS.some((q) => (q.k === 'hut' && Math.abs(b.y - roofAt(q, dist(q, b))) < 0.25) || (q.k === 'palm' && dist(q, b) < 1.5))), 'each on a roof or a palm crown')

// perched life: they look about, preen and squabble without leaving
const acts = new Set()
run(w, 12, () => w.birds().forEach((b) => acts.add(`${b.kind}:${b.act}`)))
for (const a of ['macaw:look', 'macaw:preen', 'macaw:hop', 'piper:peck', 'piper:run']) ok(acts.has(a), `seen ${a}`)

// sandpipers: run at them, all go up, all come down well clear of the hero
const at = { x: pipers.birds[0].x, z: pipers.birds[0].z }
Object.assign(w.s.j, step(at, Math.atan2(HOME.x - at.x, at.z - HOME.z), 14))
run(w, 0.5)
let up = 0
run(w, 4, (s) => { toward(at, 6, 1)(s); up = Math.max(up, flying(pipers.birds)) })
ok(up === 6, `the whole flock flushes (${up})`)
run(w, 16, (s) => { s.speed = 0 })
ok(pipers.birds.every((b) => b.state === 'ground'), `they settle again (${pipers.birds.map((b) => b.state)})`)
ok(pipers.birds.every((b) => dist(b, w.s.j) > 9 && ground(b) < 0.85), `on the shore, away from the hero (${pipers.birds.map((b) => dist(b, w.s.j).toFixed(0))})`)

// macaws: a heavy blow under the roost lifts them together
const roost = macaws[0]
run(w, 40, (s) => { s.speed = 0 })
const perched = () => roost.birds.every((b) => b.state === 'ground')
for (let n = 0; n < 60 && !perched(); n++) run(w, 1)
ok(perched(), 'the flock is home')
w.sim.noise(roost.birds[0], 20)
let top = 0
run(w, 1.2, () => (top = Math.max(top, flying(roost.birds))))
ok(top === 4, `all four lift off on a heavy impact (${top})`)
let down = false
for (let n = 0; n < 70 && !down; n++) { run(w, 1); down = perched() }
ok(down, `they come back to a roof or a palm (${roost.birds.map((b) => b.state)})`)
ok(roost.birds.every((b) => dist(b, w.s.j) > 9), 'not beside the hero')
// and when the hero runs under them
const under = { x: roost.birds[0].x, z: roost.birds[0].z }
Object.assign(w.s.j, step(under, 1, 14))
run(w, 2.6, toward(under, 6.5, 0.5))
ok(flying(roost.birds) === 4, `the runner flushes them (${flying(roost.birds)})`)

// a fight that starts near lifts them too
for (let n = 0; n < 70 && !perched(); n++) run(w, 1, (s) => { s.speed = 0 })
w.s.combat.live = [{ x: roost.birds[0].x + 5, z: roost.birds[0].z }]
run(w, 1.2)
ok(flying(roost.birds) === 4, 'a foe under the roost')
w.s.combat.live = []

// shared world: another slot's hero on the same island flushes them too
for (let n = 0; n < 70 && !perched(); n++) run(w, 1, (s) => { s.speed = 0 })
Object.assign(w.s.j, step(under, 1, 30))
run(w, 1, (s) => { s.speed = 0 })
const guest = { ...w.s, j: step(roost.birds[0], 1, 2), speed: 6 }
ok(perched(), 'home, and the driving hero is far off')
run(w, 1.2, (s) => { s.speed = 0; guest.time = s.time; w.sim.update(guest) })
ok(flying(roost.birds) === 4, `a second slot's hero flushes them (${flying(roost.birds)})`)

// a minute of the hero wandering through the village: nobody goes through anything
const tour = make(), rng = rand(5)
let goal = HOME
run(tour, 90, (s) => {
  if (dist(s.j, goal) < 2) goal = step(HOME, rng() * tau, rng() * 55)
  toward(goal, 5.5, 1)(s)
})
ok(true, 'ninety seconds clean')

// repeatable, and stopped by the pause
const a = make(), b = make()
const path = (s) => { toward(step(HOME, 2, 40), 5, 1)(s) }
run(a, 20, path)
run(b, 20, path)
ok(a.birds().every((x, i) => x.x === b.birds()[i].x && x.y === b.birds()[i].y && x.act === b.birds()[i].act), 'same input, same birds')
const still = JSON.stringify(a.birds().map((x) => [x.x, x.y, x.z, x.flap, x.actT]))
for (let n = 0; n < 120; n++) a.sim.update(a.s)
ok(JSON.stringify(a.birds().map((x) => [x.x, x.y, x.z, x.flap, x.actT])) === still, 'a paused game moves no bird')

// out at sea with no roof and no palm, no macaws appear beside the ship
// a market stall is the low perch: the flock sits along its ridge, not pushed up off it
const market = make(), stand = { x: HOME.x + 30, z: HOME.z }, ridgeY = ground(stand) + 3.66
market.s.barriers = [{ ...stand, r: 1.1, h: 99, k: 'stall', top: ridgeY, yaw: 0.6 }]
run(market, 8)
const sat = market.sim.flocks.filter((f) => f.kind === 'macaw').map((f) => f.birds).find((b) => b.every((x) => dist(stand, x) < 2))
ok(sat && sat.every((b) => b.state === 'ground' && Math.abs(b.y - ridgeY) < 0.05 && Math.abs((b.x - stand.x) * Math.sin(0.6) + (b.z - stand.z) * Math.cos(0.6)) < 0.05), 'a flock along the stall ridge')
// exact parts: thatch overhead is flown under, and macaws sit on a rock's real top, not on its circle
const { part } = require('../src/game/solids.ts')
const crag = { x: HOME.x + 30, z: HOME.z }, base = ground(crag), stone = { ...crag, r: 3, h: base + 2.5, k: 'boulder', parts: [part(crag.x, crag.z, 1.5, 1.5, 0.3, 0, base - 1, base + 2.5, true)] }
const thatch = { ...crag, r: 3, h: base + 5, parts: [part(crag.x, crag.z, 0, 0, 3, 0, base + 3, base + 5)] }
ok(solidAt(thatch, crag.x, base + 1, crag.z) === -Infinity && solidAt(thatch, crag.x, base + 3.5, crag.z) === base + 5, 'under the thatch is open air')
ok(solidAt(stone, crag.x + 2.5, base + 1, crag.z) === -Infinity && solidAt(stone, crag.x, base + 1, crag.z) === base + 2.5, 'a rock is as wide as it is drawn')
const perch = make()
perch.s.barriers = [stone]
run(perch, 8)
const sits = perch.sim.flocks.filter((f) => f.kind === 'macaw').map((f) => f.birds).find((b) => b.every((x) => dist(crag, x) < 2))
ok(sits && sits.every((b) => b.state === 'ground' && Math.abs(b.y - base - 2.5) < 0.05), 'a flock on top of a rock')
// a bigger stone lies over that rock: they sit on the higher one, never inside it
const heap = make()
heap.s.barriers = [stone, { ...crag, r: 3, h: base + 9, k: 'boulder', parts: [part(crag.x, crag.z, 1.6, 1.6, 0.3, 0, base - 1, base + 4, true)] }]
run(heap, 8)
const higher = heap.sim.flocks.filter((f) => f.kind === 'macaw').map((f) => f.birds).find((b) => b.every((x) => dist(crag, x) < 2))
ok(higher && higher.every((b) => b.state === 'ground' && Math.abs(b.y - base - 4) < 0.05), 'a flock on top of the higher stone')
// a roof that turns up round a flying bird lifts it at a bird's pace, not in one tick
const lift = make()
run(lift, 3)
const flier = lift.sim.flocks.find((f) => f.kind === 'macaw').birds[0]
for (let n = 0; n < 600 && flier.state !== 'fly'; n++) { lift.s.time += DT; lift.s.speed = 6; Object.assign(lift.s.j, { x: flier.x, z: flier.z }); lift.sim.update(lift.s) }
ok(flier.state === 'fly', 'a macaw takes off')
const from = { x: flier.x, y: flier.y, z: flier.z }
lift.s.barriers = [{ x: from.x, z: from.z, r: 6, h: from.y + 3, k: 'hut', parts: [part(from.x, from.z, 0, 0, 5, 0, from.y - 3, from.y + 3)] }]
lift.s.time += DT
lift.sim.update(lift.s)
const moved = Math.hypot(flier.x - from.x, flier.y - from.y, flier.z - from.z)
ok(moved > 0.15 && moved <= 12 * DT + 1e-6, `lifted ${moved.toFixed(2)} m in one tick`)
const sea = make()
Object.assign(sea.s, { sailing: true, barriers: [] })
run(sea, 20)
ok(sea.sim.flocks.filter((f) => f.kind === 'macaw').every((f) => !f.placed), 'no macaws over the open sea')

// a phone gets the smaller set, as many as the drawing has room for
const phone = createBirds(true)
phone.update(make().s)
ok(phone.flocks.map((f) => `${f.kind}${f.birds.length}`).join() === 'piper4,macaw3', 'four sandpipers and one flock of three on a phone')

// a ship tied up under the roost: flying birds go over or round its hull
const port = make()
run(port, 3)
const crew = port.sim.flocks.find((f) => f.kind === 'macaw'), hull = { x: crew.birds[0].x + 7, z: crew.birds[0].z, yaw: 0, type: 3 }
port.s.j.moored = hull
const beam = berth(hull.type) - 2.3
let inside = 0, over = 0
for (let n = 0; n < 6; n++) {
  port.sim.noise(crew.birds[0], 20)
  run(port, 8, () => {
    for (const b of port.birds())
      for (const i of [-1, 0, 1])
        if (dist(b, step(hull, hull.yaw, i * beam)) < beam - 0.06) b.y < 6.94 ? inside++ : over++
  })
}
ok(inside === 0, `no bird in the moored hull (${inside} frames in, ${over} over it)`)
console.log(`hull: ${over} bird frames above it, ${inside} inside`)

ok(worst.gap >= 0.35, `sandpipers keep apart on the ground (closest ${worst.gap.toFixed(2)} m)`)
console.log(`closest two sandpipers ${worst.gap.toFixed(2)} m`)

// flight is 0.11 m a frame: a push out of a wall or a hill must stay a rare nudge, not a teleport
ok(worst.jump < 1.3 && worst.snaps < worst.frames * 0.0005, `no teleports (${worst.jump.toFixed(2)} m, ${worst.snaps} of ${worst.frames})`)
console.log(`largest step ${worst.jump.toFixed(2)} m, ${worst.snaps} steps over 0.3 m in ${worst.frames}`)
// lifted over a neighbour's roof just before touching down (island 1): the last tick onto the perch is still a bird's step
{
  const roofed = make(), nest = { x: HOME.x + 30, z: HOME.z }, low = ground(nest) + 2
  roofed.s.barriers = [{ ...nest, r: 1.1, h: low, k: 'stall', top: low, yaw: 0.6 }]
  const last = new Map(), lifted = new Set()
  let landings = 0, drop = 0
  for (let n = 0; n < Math.round(200 / DT); n++) {
    const t = n * DT
    roofed.s.time += DT
    // every half minute she runs in and they go up, then she leaves them to come down again
    if (t % 30 > 6 && t % 30 < 9) toward(nest, 6, 1)(roofed.s)
    else { roofed.s.speed = 0; Object.assign(roofed.s.j, { x: nest.x - 25, z: nest.z }) }
    roofed.sim.update(roofed.s)
    for (const b of roofed.birds()) {
      const at = last.get(b)
      if (at?.state === 'land' && b.state === 'ground') { landings++; drop = Math.max(drop, Math.abs(b.y - at.y)); lifted.delete(b) }
      // one tick short of the perch, put it where a roof would have lifted it
      if (b.state === 'land' && b.from.t + DT >= b.from.T && !lifted.has(b)) { b.y += 1.2; lifted.add(b) }
      last.set(b, { y: b.y, state: b.state })
    }
  }
  console.log(`lifted on the last tick: ${landings} landings, largest drop onto the perch ${drop.toFixed(2)} m`)
  ok(landings >= 3 && drop <= 12 * DT + 0.01, `birds lifted just before the perch: ${landings} landings, ${drop.toFixed(2)} m in the last tick`)
}

// low stones on the tideline: a step for the hero is a wall for a sandpiper. Read at the sand, where a stone is widest
{
  const { mould, rock, gap, topAt } = require('../src/game/solids.ts')
  const n = 9, top = []
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) top.push(0.3 - 0.35 * Math.hypot(i - 4, k - 4) / 4)
  const form = mould(n, 1, -0.1, top), shore = make(), stones = []
  run(shore, 1)
  for (const b of shore.sim.flocks.find((f) => f.kind === 'piper').birds) for (let k = 0; k < 4; k++) {
    const p = step(b, k * 1.7, 0.9 + k * 0.7), y = ground(p)
    if (y > 0) stones.push({ ...p, r: 1.2, h: y + 0.25, k: 'rock', parts: [rock(form, p.x, y - 0.05, p.z, k, 0.8)] })
  }
  const w = make()
  w.s.barriers = [...WALLS, ...stones]
  let inside = 0, deep = 0, went = 0
  const last = new Map()
  run(w, 60, () => {
    for (const b of w.sim.flocks.find((f) => f.kind === 'piper')?.birds ?? []) {
      if (b.state !== 'ground') { last.delete(b); continue }
      const p = last.get(b)
      if (p) went += Math.hypot(b.x - p.x, b.z - p.z)
      last.set(b, { x: b.x, z: b.z })
      let d = 0
      for (const o of stones) if (gap(o.parts[0], b.x, b.z, b.y) < 0) d = Math.max(d, topAt(o.parts[0], b.x, b.z) - b.y)
      if (d > 0.03) inside++
      deep = Math.max(deep, d)
    }
  })
  ok(stones.length >= 8 && went > 5, `sandpipers run about between ${stones.length} low stones, ${went.toFixed(0)} m`)
  ok(inside === 0, `sandpipers stand in a low stone for ${inside} frames, ${deep.toFixed(2)} m deep`)
}

// until the bird models arrive (never, here) the stand-ins are drawn: every part needs a shape, or the first frame ends the game
for (const compact of [false, true]) {
  const scene = new T.Scene()
  createFlock(scene, compact).update(make().s)
  ok(scene.children.filter((o) => o.isBatchedMesh).length === 2, 'both kinds of bird are drawn before their models arrive')
}

console.log(`flock-check ok: ${checks} checks, deepest ${worst.ground.toFixed(3)} m in ground, ${worst.wall.toFixed(3)} m in a barrier`)

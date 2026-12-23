// 0.26 sea floor: placement, breath, chests, pearls, conches, fights, the Old Tooth and saves, on the real Simulation without WebGL
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript'), assert = require('node:assert/strict')

const compile = (text) => ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
require.extensions['.ts'] = (module, file) => {
  module._compile(compile(fs.readFileSync(file, 'utf8')), file)
}

const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate, SPECIES, SQUADS } = require('../src/game/bestiary.ts')
const { expedition, fresh, validJourney } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { angle, bare, dist, ground, islands, place, step } = require('../src/game/world.ts')
const { courtStones, deepSites, deepStep, deepThings, holeFloor, HOLE, validDeep } = require('../src/game/deep-sites.ts')
creatureGate.check = () => 'ready'
const began = performance.now()

// ---- 1. Placement ----
ground(islands[0]) // the island's height grid (world.ts, 200 to 500 ms) is there before anyone can swim; the search is timed without it
let slice = 0, slices = 0
while (true) {
  const t = performance.now(), done = deepStep(0)
  slice = Math.max(slice, performance.now() - t)
  slices++
  if (done) break
}
const ids = new Set(), counts = []
for (const a of islands) {
  const sites = deepSites(a.id), things = deepThings(a.id)
  counts.push(`${a.id}:${sites.length}/${things.length}`)
  if (a.id < 8) {
    assert.ok(sites.length >= 14, `${a.name}: ${sites.length} places`)
    assert.ok(things.length >= 60, `${a.name}: ${things.length} finds`)
    for (const kind of ['reef', 'wreck', 'ruin', 'grotto', 'maze', 'clam', a.id % 2 ? 'hole' : 'whalefall']) assert.ok(sites.some((s) => s.kind === kind), `${a.name} has no ${kind}`)
    assert.ok(sites.some((s) => s.kind === 'reef' && s.n === 5), `${a.name}: no reef by the landing`)
  } else if (a.id < 26) assert.ok(sites.length >= 1, `${a.name}: ${sites.length} places`)
  for (const s of sites) {
    assert.ok(s.y < -1.9, `${s.id} is not under water`)
    for (const o of sites) assert.ok(o === s || dist(o, s) > s.r + o.r, `${s.id} runs into ${o.id}`)
  }
  for (const [k, o] of things.entries()) {
    assert.ok(!ids.has(o.id), `${o.id} twice`)
    ids.add(o.id)
    assert.ok(ground(o) < -1.9, `${o.id} is on land or in the shallows`)
    const hole = sites.find((s) => s.id === o.place && s.kind === 'hole')
    assert.ok(Math.abs(o.y - (hole ? holeFloor(o, hole, ground(o)) : ground(o))) < 0.01, `${o.id} floats`)
    for (let n = k + 1; n < things.length; n++) assert.ok(dist(o, things[n]) > 1.4, `${o.id} is inside ${things[n].id}`)
    const court = sites.find((s) => s.id === o.place && s.kind === 'ruin' && !s.n)
    if (court) for (const q of courtStones(court)) assert.ok(dist(q, o) > 1.4, `${o.id} is inside a court stone`)
  }
}
// Swimming on the surface at 3.65 m/s in a straight line that stays in the water
const landing = place(0, 6, -14), wet = (p) => { for (let k = 0; k <= 1; k += 0.05) if (ground(step(landing, angle(landing, p), dist(landing, p) * k)) > -0.6) return false; return true }
const close = deepSites(0).filter((s) => dist(landing, s) / 3.65 < 60 && wet(s))
assert.ok(close.length >= 3, `${close.length} places within 60 s of Aroa's landing: ${close.map((s) => s.id)}`)
assert.ok(slice < 250, `one slice of the search took ${slice.toFixed(0)} ms`) // 3 ms on an idle PC; the margin is for parallel builders
console.log('places/finds', counts.slice(0, 26).join(' '))
console.log(`first island in ${slices} slices, slowest ${slice.toFixed(1)} ms · near the landing: ${close.map((s) => `${s.id} ${(dist(landing, s) / 3.65).toFixed(0)} s`).join(', ')}`)

// ---- 2. A diver ----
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
const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
// A New Journey, as a player starts it: an expedition (j.roam) is never saved
const story = () => fresh({ ...defaults, binds: { ...defaults.binds } })
function world(site, journey) {
  const s = new Simulation(journey ?? expedition({ ...defaults, binds: { ...defaults.binds } }, site, false), new TestInput(), () => {})
  s.paused = false
  s.combat.rng = seeded(7)
  const deeds = [], did = s.life.did.bind(s.life)
  s.life.did = (deed, at, info) => { deeds.push([deed, info]); return did(deed, at, info) }
  return Object.assign(s, { deeds })
}
const tick = (s, seconds, each) => { for (let k = 0; k < Math.round(seconds * 60); k++) { each?.(); s.update(1 / 60); s.input.clean(); if (s.paused) s.paused = false } }
const press = (s, key) => { s.input.press.add(key) }
/** Puts the hero over a point, on the way down; the dive key is pressed as a player would */
function dive(s, p, y) {
  Object.assign(s.j, { x: p.x, z: p.z, aboard: -1 })
  s.y = -0.75
  s.vx = s.vz = s.vy = 0
  tick(s, 0.1)
  if (!s.diving) press(s, 'dive')
  tick(s, 0.1)
  s.y = y ?? s.floor(p) + 1
  tick(s, 0.4)
}
const find = (s, id) => s.deep.things.find((o) => o.id === id)
const quiet = (s) => { creatureGate.check = () => 'failed'; tick(s, 0.05) } // no guards: their places are open
const hold = (s, seconds) => { s.input.keys.add('interact'); press(s, 'interact'); tick(s, seconds); s.input.keys.delete('interact') }

{
  // The whole way down, up again, and no teleport when the breath runs out
  const s = world(0), wreck = deepSites(0).find((p) => p.kind === 'ruin')
  quiet(s)
  Object.assign(s.j, { x: wreck.x + 4, z: wreck.z + 4 })
  s.y = -0.75
  tick(s, 0.2)
  press(s, 'dive')
  tick(s, 6)
  assert.ok(s.diving && s.y < s.floor(s.j) + 1.4, `the dive key latches and takes you down: y ${s.y.toFixed(1)}, bed ${s.floor(s.j).toFixed(1)}`)
  const deepest = s.y
  s.input.keys.add('jump'); tick(s, 1); s.input.keys.delete('jump')
  assert.ok(s.y > deepest + 2, 'Jump lifts a diver')
  press(s, 'dive'); tick(s, 6)
  assert.ok(!s.diving && s.y > -1.2 && s.breath === s.maxBreath, 'pressed again, up and a full breath')
  Object.assign(s.j, { x: wreck.x + 4, z: wreck.z + 4 })
  press(s, 'dive'); tick(s, 5)
  assert.ok(!s.deep.air, 'no vent here')
  s.breath = 0.5; s.water.air = 0 // the air banked by resting at the surface goes first (0.30)
  let at = { x: s.j.x, z: s.j.z, y: s.y }, jump = 0
  const hp = s.j.hp
  tick(s, 8, () => { jump = Math.max(jump, Math.abs(s.y - at.y), dist(s.j, at)); at = { x: s.j.x, z: s.j.z, y: s.y } })
  assert.ok(jump < 0.2, `out of breath you swim up, never teleport: ${jump.toFixed(2)} m in one tick`)
  assert.ok(s.y > -1.2 && s.breath === s.maxBreath && !s.dying, 'and breathe again')
  assert.ok(s.j.hp <= hp && s.j.hp >= hp - 9, `hurt once: ${hp} to ${s.j.hp}`)
  s.j.hp = 3; press(s, 'dive'); tick(s, 4); s.breath = 0.2; s.water.air = 0; tick(s, 3)
  assert.ok(s.j.hp > 0 && s.dying <= 0, 'running out of breath never kills')
  s.j.settings.calmSea = true
  tick(s, 4); press(s, 'dive'); tick(s, 5)
  assert.ok(s.diving && s.breath === s.maxBreath, 'calm sea: no breath meter')
}
{
  // A vent fills the lungs
  const s = world(0), vent = deepThings(0).find((o) => o.kind === 'vent' && o.y < -3)
  quiet(s)
  dive(s, vent)
  s.breath = 5
  tick(s, 1)
  assert.ok(s.deep.air && s.breath > 25, `a vent gives air: ${s.breath.toFixed(0)} s`)
}

// ---- 3. Finds ----
{
  const s = world(0), o = deepThings(0).find((q) => q.kind === 'carved' && q.place === '0:wreck:0')
  quiet(s)
  Object.assign(s.j, { x: o.x, z: o.z, aboard: -1 })
  s.y = -0.75
  tick(s, 0.5)
  assert.equal(s.deep.prompt(), null, 'a chest refuses from the surface')
  const gold = s.j.gold, open = () => s.deeds.filter((d) => d[0] === 'chest').length
  hold(s, 1.6)
  assert.equal(open(), 0, 'and does not open from there')
  dive(s, o)
  assert.match(s.deep.prompt()?.label ?? '', /carved chest/)
  s.input.keys.add('interact'); press(s, 'interact'); tick(s, 0.5)
  assert.ok(s.deep.hold?.k > 0.2, 'the hold shows')
  s.input.keys.delete('interact'); tick(s, 1.5)
  assert.equal(open(), 0, 'let go and it stays shut')
  hold(s, 1.6)
  assert.equal(open(), 1, 'held, it opens')
  assert.ok(s.deeds.find((d) => d[0] === 'chest')[1].undersea)
  tick(s, 3)
  hold(s, 1.6)
  assert.equal(open(), 1, 'and pays once')
  assert.ok(s.j.gold >= gold, 'gold kept')
  assert.equal(find(s, o.id).state, 'spent')
  assert.ok(s.deeds.some((d) => d[0] === 'dive' && d[1].undersea), 'the place itself counts once found')
  assert.equal(s.deeds.filter((d) => d[0] === 'dive').length, new Set(s.j.deep.found).size, 'each place once')
  const pins = s.deep.pins(80)
  assert.ok(pins.length && pins.every((p) => p.depth > 1.9 && / m$/.test(p.label)), 'pins carry their depth')
}
{
  // The clam bed: a Great Pearl once, saved, reloaded, and a hand caught in a shut shell
  const s = world(0, story()), clams = deepThings(0).filter((o) => o.kind === 'clam')
  quiet(s)
  const site = deepSites(0).find((p) => p.kind === 'clam' && !p.n), bed = clams.filter((o) => o.place === site.id), base = s.maxBreath
  assert.ok(bed.length >= 2)
  const open = (w, o) => { dive(w, o); let t = 0; while (t++ < 600 && !(find(w, o.id).state === 'ready' && find(w, o.id).open < 0.5)) tick(w, 1 / 60); hold(w, 1) }
  open(s, bed[0])
  assert.equal(s.deep.lungs, 1, 'the first clam holds a Great Pearl')
  const lungs = (w) => +(w.maxBreath - 1.4 * (w.water.level('dive') - 1)).toFixed(6) // a pearl teaches freediving too (0.30)
  assert.equal(lungs(s), base + 15)
  assert.equal(s.deeds.filter((d) => d[0] === 'pearl').length, 2)
  open(s, bed[1])
  assert.equal(s.deep.lungs, 1, 'one a bed')
  const kept = JSON.parse(JSON.stringify(s.j))
  assert.ok(validJourney(kept), 'the save is good')
  const again = world(0, kept)
  tick(again, 0.2)
  assert.equal(again.deep.lungs, 1, 'and holds the pearl')
  assert.equal(lungs(again), base + 15)
  open(again, bed[0])
  assert.equal(again.deep.lungs, 1, 'which cannot be had twice')
  for (const bad of [{ lungs: 99, open: {}, found: [] }, { lungs: 1, open: [], found: [] }, { lungs: 1, open: {}, found: ['a', 'a'] }, 5, null]) assert.ok(!validDeep(bad) && !validJourney({ ...JSON.parse(JSON.stringify(s.j)), deep: bad }), 'a damaged record is refused')
  const late = world(0), o = bed[1]
  quiet(late)
  dive(late, o)
  let t = 0
  while (t++ < 600 && !(find(late, o.id).state === 'busy')) tick(late, 1 / 60)
  while (t++ < 1200 && !(find(late, o.id).state === 'ready')) tick(late, 1 / 60)
  tick(late, 2.1)
  const hp = late.j.hp
  hold(late, 0.7)
  assert.ok(late.j.hp < hp && late.deep.lungs === 0, 'a late hand is caught')
  // a bite that kills: he wakes at home, not back in the shell
  assert.ok(late.deep.pinned)
  const home = late.j.x + 500
  late.j.x = home
  tick(late, 1 / 60)
  assert.ok(!late.deep.pinned && Math.abs(late.j.x - home) < 5, 'the shell lets go of a hero who is elsewhere')
}

// ---- 4. Conches ----
{
  const s = world(2, story()), ruin = deepSites(2).find((p) => p.kind === 'ruin' && !p.n), chest = deepThings(2).find((o) => o.place === ruin.id && o.kind === 'sungold')
  quiet(s)
  dive(s, chest)
  const live = find(s, chest.id), order = s.deep.order(ruin.id)
  assert.equal(new Set(order).size, 3)
  assert.equal(live.state, 'busy')
  assert.ok(live.y < chest.y - 1, 'it lies in the sand')
  hold(s, 1.6)
  assert.ok(!s.deeds.some((d) => d[0] === 'chest'), 'and cannot be opened there')
  dive(s, order[1]); hold(s, 0.8)
  assert.ok(order.every((o) => o.state === 'ready'), 'a wrong stone starts over')
  for (const o of order) { dive(s, o); hold(s, 0.8) }
  assert.equal(live.state, 'ready', 'the three in order raise it')
  dive(s, chest); tick(s, 1); hold(s, 1.6)
  assert.equal(s.deeds.filter((d) => d[0] === 'chest').length, 1)
  assert.ok(s.j.deep.open[chest.id] !== undefined)
  const again = world(2, JSON.parse(JSON.stringify(s.j)))
  quiet(again)
  dive(again, chest)
  assert.equal(find(again, chest.id).state, 'spent', 'opened once for good')
}

// ---- 5. Fights ----
creatureGate.check = () => 'ready'
for (const names of Object.entries(SQUADS)) if (names[1].some((n) => SPECIES[n].swim)) assert.ok(names[1].length <= 3, `${names[0]} is more than three`)
{
  const s = world(1), nao = deepSites(1).find((p) => p.id === '1:wreck:0'), box = deepThings(1).find((o) => o.place === nao.id && o.kind === 'strongbox')
  Object.assign(s.j, { x: nao.x, z: nao.z, aboard: -1 })
  s.y = -0.75
  tick(s, 1)
  assert.equal(s.combat.mobs.length, 0, 'nothing comes for a swimmer on the surface')
  dive(s, box)
  assert.ok(s.combat.mobs.length > 0 && s.combat.mobs.every((m) => SPECIES[m.name].swim), 'its keepers come')
  const foes = [...s.combat.mobs]
  s.j.hp = 9999
  let high = -Infinity
  tick(s, 6, () => { s.j.hp = 9999; high = Math.max(high, ...foes.map((m) => m.y ?? 0)); for (const m of foes) assert.ok(m.y !== undefined && ground(m) < -2.3, 'a swimmer leaves the deep') })
  assert.ok(high < -1.3, 'a foe never leaves the water')
  assert.ok(foes.some((m) => Math.abs(m.y - s.y) < 1.8), 'they come to your depth')
  // Out of reach above it: no bite lands
  const m = foes[0]
  assert.ok(s.blocked(m, s.j, true) === Math.abs(m.y - s.y) > 1.8)
  // A plain blow lands under water
  const mark = foes.find((f) => f.name === 'Picúa') ?? m
  s.input.release.add('attack')
  tick(s, 0.3, () => Object.assign(mark, step(s.j, s.facing, 1.6), { y: s.y, dash: undefined, wind: 0 }))
  assert.ok(foes.some((f) => f.hp < f.max), 'your blows land under water')
  // Up for air: five seconds and it is over, and nothing below bites meanwhile
  const deep = s.y
  s.y = -0.75
  assert.ok(s.blocked({ ...m, y: -1.5 }, s.j, true), 'a hero at the surface is out of reach')
  s.y = deep
  press(s, 'dive')
  tick(s, 12, () => { s.j.hp = 9999 })
  assert.equal(s.combat.mobs.length, 0, 'the surface ends it')
  tick(s, 7)
  dive(s, box)
  assert.ok(s.combat.mobs.length > 0, 'they are still there')
  for (const f of [...s.combat.mobs]) s.combat.hit(f, 1e6, 0, 0)
  assert.ok(s.deeds.filter((d) => d[0] === 'kill').every((d) => d[1].undersea), 'sea beasts count as undersea')
  tick(s, 6)
  assert.equal(s.combat.mobs.length, 0)
  dive(s, box)
  hold(s, 2.4)
  assert.ok((s.j.inventory.part ?? 0) >= 2 && s.deeds.some((d) => d[0] === 'chest'), 'the strongbox is yours')
  tick(s, 8)
  assert.equal(s.combat.mobs.length, 0, 'beaten keepers stay beaten')
}

// ---- 6. The Old Tooth ----
{
  const s = world(4, story()), court = deepSites(4).find((p) => p.id === '4:ruin:0'), bell = deepThings(4).find((o) => o.place === court.id && o.kind === 'sungold')
  dive(s, court)
  assert.equal(s.combat.mobs.length, 0, 'the court is still until the conches call')
  for (const o of s.deep.order(court.id)) { dive(s, o); hold(s, 0.8) }
  tick(s, 0.2)
  const b = s.deep.boss
  assert.ok(b && b.phase === 1 && s.combat.mobs.includes(b.mob), 'the bell answers')
  const keep = () => { s.j.hp = s.maxHp ?? 9999; s.breath = s.maxBreath }, seen = new Set(), look = () => { keep(); seen.add(b.act) }
  dive(s, court)
  // Stand behind a stone as it charges
  const stones = courtStones(court)
  let struck = false
  for (let k = 0; k < 60 * 60 && !struck; k++) {
    const m = b.mob, q = stones.reduce((u, v) => (Math.abs(dist(v, m) - 6) < Math.abs(dist(u, m) - 6) ? v : u)), p = step(q, angle(m, q), 2.2)
    if (b.act !== 'charge') Object.assign(s.j, { x: p.x, z: p.z })
    look(); s.update(1 / 60); s.input.clean()
    struck = b.act === 'stunned'
  }
  assert.ok(struck, `led into a stone it is stunned (saw ${[...seen]})`)
  s.combat.hit(b.mob, b.mob.max * 0.45, 0, 0)
  Object.assign(s.j, step(court, 0, 3))
  tick(s, 14, look)
  assert.equal(b.phase, 2)
  assert.ok(seen.has('sweep') && seen.has('toll') && seen.has('charge'), `its acts: ${[...seen]}`)
  assert.ok(s.combat.live.length <= 3, 'three foes at most')
  while (b.mob.hp > b.mob.max * 0.25) s.combat.hit(b.mob, b.mob.max * 0.05, 0, 0)
  tick(s, 3, look)
  assert.equal(b.phase, 3)
  assert.ok(b.silt > 0.9)
  const corpses = s.combat.bodies.length
  s.combat.hit(b.mob, 1e6, 0, 0)
  tick(s, 0.1, look)
  assert.equal(b.act, 'freed', 'at the end it is freed')
  assert.ok(s.combat.bodies.length === corpses && !s.combat.bodies.some((q) => q.name === b.mob.name), 'and leaves no body')
  for (const f of [...s.combat.live]) s.combat.hit(f, 1e6, 0, 0)
  tick(s, 9, keep)
  assert.equal(b.act, 'gone')
  const live = find(s, bell.id)
  assert.equal(live.state, 'ready', 'the bell is the hoard')
  assert.ok(ground(live) < -1.9)
  const kept = JSON.parse(JSON.stringify(s.j))
  assert.ok(validJourney(kept), 'a save with the shark freed is good')
  dive(s, live); tick(s, 1); hold(s, 1.6)
  assert.equal(live.state, 'spent')
  const again = world(4, kept)
  dive(again, bell)
  assert.equal(find(again, bell.id).state, 'ready', 'a bell left shut waits after a reload')
}

{
  // Left at half time: the court is still again and the stones can be sounded anew
  const s = world(4, story()), court = deepSites(4).find((p) => p.id === '4:ruin:0')
  for (const o of s.deep.order(court.id)) { dive(s, o); hold(s, 0.8) }
  tick(s, 0.2)
  assert.ok(s.deep.boss)
  dive(s, court)
  const first = s.deep.boss.mob
  s.combat.hit(first, first.max * 0.5, 0, 0)
  tick(s, 4, () => { s.j.hp = 9999 })
  s.combat.hit(first, first.max * 0.05, 0, 0) // after its picúa came
  const left = first.hp / first.max
  press(s, 'dive')
  tick(s, 14, () => { s.j.hp = 9999 })
  assert.ok(!s.deep.boss && !s.combat.mobs.length && s.deep.order(court.id).every((o) => o.state === 'ready'), 'the surface ends that fight too')
  for (const o of s.deep.order(court.id)) { dive(s, o); hold(s, 0.8) }
  tick(s, 0.2)
  assert.ok(s.deep.boss, 'and it can be called again')
  assert.ok(Math.abs(s.deep.boss.mob.hp / s.deep.boss.mob.max - left) < 0.02, 'with the wounds it had')
}
{
  // Out of a blue hole along the bed: you swim up its wall, never pop to the rim
  const s = world(1), shaft = deepSites(1).find((p) => p.kind === 'hole')
  quiet(s)
  dive(s, shaft)
  tick(s, 8)
  assert.ok(s.y < -23, `the bottom of the shaft: ${s.y.toFixed(1)}`)
  const out = step(shaft, shaft.yaw, 12)
  let was = s.y, jump = 0
  tick(s, 10, () => { s.j.yaw = angle(s.j, out); s.input.z = dist(s.j, out) > 1 ? 1 : 0; jump = Math.max(jump, Math.abs(s.y - was)); was = s.y })
  s.input.z = 0
  assert.ok(dist(s.j, out) < 2 && jump < 0.2, `out, ${jump.toFixed(2)} m in one tick at most`)
}
{
  // A shelf that ends in a sheer face is climbed, not popped up: the canoe under one
  const s = world(22), canoe = deepSites(22).find((p) => p.id === '22:wreck:0'), top = deepThings(22).find((q) => q.id === '22:wreck:0/1')
  quiet(s)
  dive(s, canoe)
  tick(s, 3)
  let was = s.y, jump = 0
  tick(s, 10, () => { s.j.yaw = angle(s.j, top); s.input.z = dist(s.j, top) > 1 ? 1 : 0; jump = Math.max(jump, Math.abs(s.y - was)); was = s.y })
  s.input.z = 0
  assert.ok(dist(s.j, top) < 2 && jump < 1, `up the face, ${jump.toFixed(2)} m in one tick at most`)
}
{
  // Under the pier and under a passing hull, E still means the oyster
  const s = world(0, story()), o = deepThings(0).find((q) => q.id === '0:reef:5/3')
  quiet(s)
  s.traffic.nearby = () => ({ type: 1, friendly: true })
  dive(s, o)
  assert.match(s.prompt?.label ?? '', /oyster/, `the prompt under water: ${s.prompt?.label}`)
}

{
  // An emptied chest is still empty after a reload, and fills again when its time is up
  const s = world(0, story()), o = s.deep['list'](0).find((q) => q.kind === 'carved')
  quiet(s)
  s.deep['pay'](o)
  assert.ok(o.state === 'spent' && validJourney(JSON.parse(JSON.stringify(s.j))), 'paid once, and the save is good')
  const t = world(0, JSON.parse(JSON.stringify(s.j))), again = t.deep['list'](0).find((q) => q.id === o.id)
  assert.equal(again.state, 'spent', 'a reload does not fill it')
  dive(t, again)
  tick(t, 1)
  assert.equal(again.state, 'spent')
  t.j.deep.back[o.id] = 0.5
  tick(t, 2)
  assert.equal(again.state, 'ready', 'its time is up')
}
{
  // A swimmer below cannot be struck by a head above the water
  const s = world(1), p = deepSites(1).find((q) => q.kind === 'wreck'), foe = { hp: 50, max: 50, y: -8, x: 0, z: 0 }
  dive(s, p)
  s.y = -0.7
  s.combat.hit(foe, 20, 0, 0)
  assert.equal(foe.hp, 50, 'out of reach from the surface')
}

// ---- 7. A New Journey, and the quests ----
{
  const s = world(0, story())
  s.input.reset()
  let slow = 0
  for (let k = 0; k < 120; k++) { const t = performance.now(); s.update(1 / 60); s.input.clean(); if (k > 5) slow = Math.max(slow, performance.now() - t) }
  if (s.living) assert.ok(s.deep.near.length || !deepSites(0).some((p) => dist(p, s.j) < 90), 'the sea floor is there from the start')
  assert.ok(validJourney(JSON.parse(JSON.stringify(s.j))), 'a journey that never dived is good')
}
{
  const quests = require('../src/game/deep-quests.ts').deepQuests()
  assert.equal(quests.length, 5)
  for (const q of quests) for (const b of q.steps) {
    assert.ok(b.points.length && b.points.every(Boolean), `${q.id} ${b.label}: no place`)
    for (const p of b.points) assert.ok(b.kind === 'talk' ? ground(p) > 0 : b.label.startsWith('Stand') || ground(p) < -1.9, `${q.id} ${b.label} at ${ground(p).toFixed(1)} m`)
    if (b.enemy) assert.ok(SPECIES[b.enemy] || SQUADS[b.enemy]?.length === b.count, `${q.id}: ${b.enemy}`)
  }
}
console.log(`ok · ${((performance.now() - began) / 1000).toFixed(1)} s`)

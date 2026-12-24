// 0.26 props: deterministic placement, breaking, chests, keys, curses, keepsakes and saves, on the real Simulation without WebGL
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate } = require('../src/game/bestiary.ts')
const { expedition, validJourney } = require('../src/game/journey.ts')
const { defaults, items } = require('../src/game/catalog.ts')
const { dist, ground, islands } = require('../src/game/world.ts')
const { markers, populateMap } = require('../src/game/places.ts')
const { wildSites } = require('../src/game/wilds.ts')
const { propSites, BREAKABLES, KEEPSAKES } = require('../src/game/props.ts')
creatureGate.check = () => 'ready'

// ---- 1. Placement ----
populateMap()
wildSites()
const broke = (o) => BREAKABLES.includes(o.kind)
const heaps = (list) => new Set(list.filter(broke).map((o) => o.id.replace(/_\d+$/, ''))).size
const all = [], rows = []
let slow = 0
for (const a of islands) {
  const t = performance.now(), list = propSites(a.id)
  slow = Math.max(slow, performance.now() - t)
  all.push(...list)
  const things = list.filter((o) => !broke(o)).length
  rows.push([a.id, heaps(list), things])
  if (a.id < 8) assert.ok(heaps(list) >= 65 && things >= 42, `${a.name}: ${heaps(list)} clusters, ${things} chests and secrets`)
  else if (a.id < 26) assert.ok(heaps(list) >= 6 && things >= 5, `${a.name}: ${heaps(list)} clusters, ${things} chests and secrets`)
  for (const o of list) {
    assert.ok(ground(o, a) > 0.4, `${o.id} is in the water`)
    assert.ok(markers.every((m) => m.site !== a.id || dist(o, m) >= 5.4), `${o.id} sits on a story spot`)
  }
}
assert.deepEqual(propSites(3), all.filter((o) => o.site === 3))
assert.equal(new Set(all.map((o) => o.id)).size, all.length)
assert.equal(all.filter((o) => o.kind === 'keepsake').length, KEEPSAKES.length)
assert.ok(slow < 250, `an island's list took ${slow.toFixed(0)} ms`) // 60 ms on an idle PC; the margin is for parallel builders
console.log('clusters/things by island', rows.filter((r) => r[0] < 26).map((r) => `${r[0]}:${r[1]}/${r[2]}`).join(' '), '· slowest', slow.toFixed(0), 'ms')

// ---- 2. Living ----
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
const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, 0, false), new TestInput(), () => {})
s.paused = false
const P = s.props, j = s.j
const at = (o) => { j.x = o.x; j.z = o.z; s.position(); P.update(true, 0.02) }
const run = (t) => { s.time += t; P.update(true, t) }
const first = (kind) => propSites(0).find((o) => o.kind === kind)
const live = (kind) => { at(first(kind)); return P.nearby.find((o) => o.id === first(kind).id) }
const open = (o) => { at(o); const p = P.prompt(); assert.ok(p, `no prompt at ${o.id}`); p.use() }

const urn = P.nearby.length ? null : (at(propSites(0).find(broke)), P.nearby.find(broke))
assert.ok(urn, 'breakables near')
P.strike(urn, 2.2)
assert.equal(urn.state, 'spent')
assert.ok(s.life.tally.break >= 1)
run(0.5)
assert.equal(urn.open, 1)
at(first('sungold'))
run(361)
at(urn)
assert.equal(urn.state, 'ready', 'breakables come back after six minutes')

const chest = live('chest'), gold = j.gold
open(chest)
assert.equal(chest.state, 'spent')
assert.ok(j.gold > gold && P.opened === 1 && s.life.tally.chest === 1)

const stash = live('stash')
j.x += 20; s.position(); run(0.3)
assert.ok(stash.hint < 0.01, 'a stash is hidden from afar')
s.combat.vision = 5; run(0.3)
assert.equal(stash.hint, 1, 'spirit vision shows it')
s.combat.vision = 0

const locked = live('locked')
if (items.bone_key) {
  delete j.inventory.bone_key
  open(locked)
  assert.equal(locked.state, 'ready', 'no key, no opening')
  j.inventory.bone_key = 1
  open(locked)
  assert.ok(!j.inventory.bone_key)
} else open(locked)
assert.equal(locked.state, 'spent')

let pack = 4
s.packs.summon = () => 7
s.packs.alive = () => pack
s.packs.dismiss = () => {}
const cursed = live('cursed'), before = s.life.tally.chest
open(cursed)
run(2)
assert.equal(cursed.state, 'ready', 'sealed while the pack lives')
pack = 0
run(0.1)
assert.equal(cursed.state, 'spent')
assert.equal(s.life.tally.chest, before + 1)

const stones = j.stones, keep = live('keepsake'), hoard = first('hoard')
open(keep)
assert.equal(j.stones, stones + 1)
open(live('hoard'))
assert.ok(j.flags.includes('legend_100') && j.flags.includes(`legend_${1000 + +hoard.id.slice(-1)}`))
const saved = () => ({ ...JSON.parse(JSON.stringify(j)), roam: false }) // a roam journey is never stored
const good = validJourney(saved()), bare = { ...saved(), flags: j.flags.filter((f) => !f.startsWith('legend_')) }
assert.ok(good || !validJourney(bare), 'the keepsake and hoard flags are legal in a save')
assert.ok(good, 'the save stays valid')

const spring = live('spring')
j.hp = 1
open(spring)
assert.ok(j.hp > 1 && P.pins(120).some((p) => p.id === spring.id && p.state === 'spent'))
run(241)
assert.equal(spring.state, 'ready')

assert.ok(P.pins(1e4, 0).some((p) => p.kind === 'chest'))
// 0.30.1: a clicked chest is walked to and opened; your own step, or a foe, calls it off
{
  const W = require('../src/game/world.ts'), w = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, 0, false), new TestInput(), () => {})
  w.paused = false
  w.packs.update = () => {}
  const go = (t) => { for (let k = 0; k < t * 60; k++) w.update(1 / 60) }
  const open = (from) => {
    const o = all.filter((p) => p.kind === 'chest' && p.site === 0)[from]
    Object.assign(w.j, W.step(o, o.yaw, 7)); w.position(); go(0.3)
    return [w.props.nearby.find((p) => p.id === o.id), w.coffers().find((c) => c.x === o.x && c.z === o.z)]
  }
  let walked = 0
  for (let n = 0; n < 12; n++) {
    const [o, c] = open(n)
    if (!c || w.combat.mobs.length) continue
    w.send(c); go(6)
    if (o.state === 'spent') walked++
  }
  assert.ok(walked >= 9, `only ${walked} of 12 clicked chests opened`)
  const [o, c] = open(13)
  w.send(c); go(0.2); w.input.z = -1; go(0.2); w.input.z = 0; go(5)
  assert.equal(o.state, 'ready', 'your own step calls it off')
  w.combat.mobs = [{ name: 'Soldier', x: w.j.x + 5, z: w.j.z }]
  assert.equal(w.coffers().length, 0, 'in a fight a click is a strike')
  console.log('clicked chests opened', walked, 'of 12')
}

const again = new Simulation(j, new TestInput(), () => {})
again.paused = false
again.props.update(true, 0.02)
assert.ok(again.props.pins(1e4, 0).every((p) => p.id !== hoard.id), 'a dug hoard stays dug')

// an emptied chest stays empty over a reload and a night's sleep; only played time fills it
const gilt = live('sungold')
open(gilt)
const reload = () => { const w = new Simulation(validJourney(saved()) && saved(), new TestInput(), () => {}); w.paused = false; return w }
const later = reload(), there = () => later.props.nearby.find((o) => o.id === gilt.id)
later.j.x = gilt.x; later.j.z = gilt.z; later.position(); later.props.update(true, 0.02)
assert.equal(there().state, 'spent', 'a reload does not refill it')
later.time += 43200; later.props.update(true, 0.3)
assert.equal(there().state, 'spent', 'nor do hours slept')
later.j.x += 40; later.position(); later.props.update(true, 721); later.time += 1; later.props.update(true, 0.02)
assert.equal(later.props.pins(1e4, 0).find((p) => p.id === gilt.id).state, 'ready', 'twelve minutes of play do')
assert.ok(!(gilt.id in later.j.chests))
later.j.chests = { [gilt.id]: 1e9 }; later.props.update(true, 0.02)
assert.deepEqual(later.j.chests, {}, 'a damaged record counts as none')

// ---- 3. The view: every kind drawn whole and broken or open, 14 instanced meshes, finite matrices ----
;(async () => {
  const T = await import('three')
  const { PropView } = require('../src/game/prop-view.ts')
  const scene = new T.Group(), view = new PropView(scene, false), camera = new T.PerspectiveCamera()
  const sim = { j: { x: 0, z: 0, settings: { motion: true } }, props: { nearby: [] }, events: { pins: () => [], view: null } }
  for (const o of new Map(propSites(0).map((p) => [p.kind, p])).values()) {
    Object.assign(sim.j, { x: o.x, z: o.z })
    sim.props.nearby = [o]
    view.sync(sim, 0.02, camera)
    o.state = 'spent'
    o.open = 1
    view.sync(sim, 0.02, camera)
    view.sync(sim, 0.5, camera)
  }
  const meshes = scene.children[0].children
  assert.equal(meshes.length, 16)
  assert.ok(meshes.every((m) => m.instanceMatrix.array.every(Number.isFinite)))
  // motion off: a burst urn throws nothing
  const smashed = { ...propSites(0).find(broke), state: 'ready' }
  sim.props.nearby = [smashed]; sim.j.settings.motion = false; view.shards = []
  view.sync(sim, 0.02, camera); smashed.state = 'spent'; view.sync(sim, 0.02, camera)
  assert.equal(view.shards.length, 0)
  // what an event leaves standing (the captives themselves are actors: events-check)
  sim.props.nearby = []
  const drawn = () => meshes.reduce((n, m) => n + m.count, 0)
  for (const [type, n] of [['captives', 1], ['cargo', 2], ['cairn', 6]]) {
    sim.events = { pins: () => [{ id: `event_${type}_3`, x: smashed.x, z: smashed.z }], view: { n: 1, of: 3 } }
    view.sync(sim, 0.02, camera)
    assert.equal(drawn(), n, `${type} is there to see`)
  }
  sim.events = { pins: () => [], view: null }
  view.sync(sim, 0.02, camera)
  assert.equal(drawn(), 0, 'and gone with the event')
  view.dispose()
  // the files in public/props parse and take the place of every built shape, the light ones when low
  const { GLTFLoader } = require('three/addons/loaders/GLTFLoader.js')
  // what a browser has and node lacks, for the loader's textures
  globalThis.self = globalThis
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
  const asked = []
  GLTFLoader.prototype.loadAsync = function (url) {
    asked.push(url)
    const b = fs.readFileSync('public' + url)
    return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
  }
  for (const low of [false, true]) {
    const v = new PropView(new T.Group(), low), list = [...v.heaps.values(), ...v.chests.flatMap((c) => [c.base, c.lid])], built = list.map((m) => m.geometry)
    for (let n = 0; n < 200 && list.some((m, i) => m.geometry === built[i]); n++) await new Promise((r) => setTimeout(r, 25))
    assert.ok(list.every((m, i) => m.geometry !== built[i]), `every file is drawn (low ${low})`)
    for (const m of list) {
      m.geometry.computeBoundingBox()
      const size = m.geometry.boundingBox.getSize(new T.Vector3())
      assert.ok(Math.max(size.x, size.y, size.z) > 0.2 && Math.max(size.x, size.y, size.z) < 2, `a loaded shape is ${size.toArray().map((n) => n.toFixed(2))} m`)
    }
    v.dispose()
  }
  assert.equal(asked.filter((u) => u.endsWith('-lod.glb')).length, 4)
  // 0.28 outdoor scans and steles are thinned at load: fewer triangles, same size
  const { lighten } = require('../src/game/scan-kit.ts'), { MeshoptSimplifier } = require('meshoptimizer/meshopt_simplifier.module.js')
  await MeshoptSimplifier.ready
  const ball = new T.SphereGeometry(1, 48, 32), whole = ball.index.count
  lighten(ball, 0.3)
  ball.computeBoundingBox()
  assert.ok(ball.index.count < whole * 0.4 && ball.boundingBox.max.y > 0.95, `lighten kept ${ball.index.count} of ${whole} indices`)
  console.log('props check ok')
})()

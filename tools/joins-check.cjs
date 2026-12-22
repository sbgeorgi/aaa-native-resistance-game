// 0.26 the seams between tracks: a found hamlet stays a travel point through a save, a story fight takes over from a pack fight,
// a gathered pickup is a deed, a full purse stays a legal save, and each of the keys 1-4 spends its own charm.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate } = require('../src/game/bestiary.ts')
const { expedition, fresh, validJourney } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { wildSites } = require('../src/game/wilds.ts')
const { CHARM_IDS, SUPPLIES } = require('../src/game/satchel.ts')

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
creatureGate.check = () => 'loading'
// what the open world wrote, carried into a plain new save (an expedition journey is never stored)
const legal = ({ gold, found }) => validJourney(JSON.parse(JSON.stringify({ ...fresh({ ...defaults, binds: { ...defaults.binds } }), gold, found })))
const tick = (s) => { s.update(1 / 60); s.input.clean() }
const roam = () => {
  const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, 0, false), new TestInput(), () => {})
  s.paused = false
  for (const part of [s.packs, s.props, s.events, s.deep]) part.update = () => {}
  return s
}

// wild places are remembered in the save, and a found hamlet is a travel point
let s = roam()
const home = wildSites(0).find((w) => w.kind === 'hamlet')
assert.equal(s.travelTo(home.id), false, 'not before it is found')
Object.assign(s.j, { x: home.x + 25, z: home.z }); s.position(); tick(s)
assert.ok(s.j.found.includes(home.id), 'walking up finds it')
assert.ok(legal(s.j), 'the save stays legal')
Object.assign(s.j, { x: home.x + 300, z: home.z }); s.position()
assert.equal(s.travelTo(home.id), true)
assert.ok(Math.hypot(s.j.x - home.x, s.j.z - home.z) < 9, 'set down beside it')

// a gathered pickup is a deed
s = roam()
const before = s.life.tally.gather ?? 0
s.use({ kind: 'loot', name: 'guava', x: s.j.x, z: s.j.z, y: 0, n: 0, site: 0 })
assert.equal(s.life.tally.gather, before + 1)

// guanín from the open world never breaks the save
s.j.gold = 999990
s.life.spill(s.j, { gold: 500 })
assert.equal(s.j.gold, 1000000)
assert.ok(legal(s.j))

// the story takes over from a pack fight once you reach its foe
s = roam()
let started = 0
Object.defineProperties(s, { task: { get: () => ({ kind: 'fight', count: 1, enemy: 'Raider' }) }, goal: { get: () => ({ x: s.j.x + 5, z: s.j.z }) }, questPresent: { get: () => true } })
s.combat.start = () => started++
s.combat.mobs = [{ hp: 1 }]
s.combat.pack = false; s.seek(0)
assert.equal(started, 0, 'a story fight already on the field is left alone')
s.combat.pack = true; s.seek(0)
assert.equal(started, 1)

// keys 1-4 each cast what sits on them
for (let slot = 0; slot < 4; slot++) {
  s = roam()
  s.j.inventory = Object.fromEntries([...CHARM_IDS, ...SUPPLIES].map((id) => [id, 3]))
  s.j.hp = 1
  s.j.bar[slot] = SUPPLIES[0]
  s.input.press.add(`slot${slot + 1}`); tick(s)
  assert.equal(s.j.inventory[SUPPLIES[0]], 2, `key ${slot + 1} spends one`)
}
console.log('joins check ok')

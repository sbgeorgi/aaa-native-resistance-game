// Permanence (0.16): loot stays taken across rests, ids survive new POIs, won or claimed ships stay gone, a lesser hull never replaces yours.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { markers, addPOI } = require('../src/game/places.ts')
const { flag, has, validJourney, fresh } = require('../src/game/journey.ts')
const input = { x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} }
const mk = (j) => { const s = new Simulation(j, input, () => {}, 'duel'); s.paused = false; return s }
const j = fieldJourney('duel', 'Balanced'), s = mk(j)
const loot = markers.filter((o) => o.kind === 'loot')
assert(loot.length > 100 && new Set(markers.map((o) => o.id)).size === markers.length, 'marker ids are unique')
j.spent.push(loot[0].id)
s.rest(12)
assert.deepEqual(j.spent, [loot[0].id], 'rest() keeps spent')
const before = loot.slice(1, 6).map((o) => o.id)
addPOI({ x: 3.2, z: 4.9 }, 0, 'fire', 'Extra', 0)
assert.deepEqual(markers.filter((o) => o.kind === 'loot').slice(1, 6).map((o) => o.id), before, 'a new POI keeps other loot ids')
j.spent.push('loot_0_stale_id')
assert.deepEqual(mk(j).j.spent, [loot[0].id], 'unknown spent ids are dropped on load')
const w = fieldJourney('duel', 'Balanced')
flag(w, 'bounty_22')
const t = mk(w).traffic
t.update(w, 0, 1)
assert(!t.vessels.some((v) => v.index === 2) && t.vessels.some((v) => v.index === 0), 'a won bounty ship is not offered again')
const c = fieldJourney('duel', 'Balanced'), cs = mk(c)
c.ship.type = 4; c.ship.crew = 2
const canoe = { x: 0, z: 0, yaw: 0, type: 0, index: 3, speed: 0, friendly: true }
cs.claimShip(canoe); cs.claimShip(canoe)
assert.equal(c.ship.crew, 3, 'claiming twice gives crew once')
assert.equal(c.ship.type, 4, 'a canoe never replaces the Free Tide')
const v = fresh(); flag(v, 'claimed_3') // field journeys are trial-only and never pass validJourney
assert(has(c, 'claimed_3') && validJourney(v), 'claimed flag is saved and valid')
const r = fieldJourney('duel', 'Balanced'); flag(r, 'claimed_3')
const rt = mk(r).traffic; rt.update(r, 0, 1)
assert(!rt.vessels.some((v) => v.index === 3), 'claimed ship stays gone after reload')
console.log('Loot stays taken, ids are coordinate-based, sea victories and claims persist, crew joins once, hull never downgrades.')

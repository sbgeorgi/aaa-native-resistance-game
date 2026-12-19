// World damage (0.16 R4): scar packing, caps, save size, old saves, and a swing at scenery, driven through the real simulation.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { fresh, validJourney } = require('../src/game/journey.ts')
const { islands, step } = require('../src/game/world.ts')
const S = require('../src/game/scars.ts')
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

// 1. pack / unpack round trip, across the grid and every kind and state
for (const gx of [0, 1, 1023, 2047]) for (const gz of [0, 77, 2047]) for (const kind of Object.values(S.KIND)) for (const state of [0, 1, 2, 3]) {
  const v = S.pack(gx, gz, kind, state)
  assert.ok(Number.isSafeInteger(v) && v >= 0 && v < 2 ** 27, 'a packed scar fits 27 bits')
  assert.deepEqual(S.unpack(v), { gx, gz, kind, state })
}

// 2. cells are island-local and stable; the id is the cell plus the kind, so it survives any re-scatter around it
{
  const a = islands[3], p = { x: a.x + 31.3, z: a.z - 12.8 }
  assert.equal(S.cell(3, p.x, p.z), S.cell(3, p.x + 0.5, p.z - 0.4), 'one 2 m cell')
  assert.notEqual(S.cell(3, p.x, p.z), S.cell(3, p.x + 2.1, p.z))
  const scatter = [{ x: a.x + 3, z: a.z + 4 }, p, { x: a.x - 9, z: a.z + 20 }]
  const find = (list, saved) => list.findIndex((q) => saved.has(S.barrierId(3, q.x, q.z, 'palm')))
  const saved = new Map([[S.barrierId(3, p.x, p.z, 'palm'), 2]])
  assert.equal(find(scatter, saved), 1)
  const again = [{ x: a.x - 40, z: a.z + 2 }, ...scatter] // one extra barrier ahead of it shifts every index by one
  assert.equal(find(again, saved), 2, 'the same tree is found by cell, not by index')
  assert.deepEqual(S.centre(3, S.barrierId(3, p.x, p.z, 'palm')), { x: Math.floor((p.x - a.x) / 2) * 2 + 1 + a.x, z: Math.floor((p.z - a.z) / 2) * 2 + 1 + a.z })
}

// 3. merge by key, cap at 300 that spares quest targets, the worst-case save
{
  const j = fresh()
  const p = { x: islands[0].x + 10, z: islands[0].z + 10 }
  S.scar(j, 0, p, 'palm', 1); S.scar(j, 0, p, 'palm', 2)
  assert.deepEqual(j.scars[0], [S.barrierId(0, p.x, p.z, 'palm') * 4 + 2], 'the same tree merges into one entry at its newest state')
  S.scar(j, 0, p, 'palm', 0)
  assert.equal(j.scars[0].length, 0, 'state 0 clears it')
  const quest = { x: islands[0].x + 500, z: islands[0].z + 500 }, near = (q) => Math.hypot(q.x - quest.x, q.z - quest.z) < 20
  S.scar(j, 0, quest, 'palm', 2, near) // the oldest entry, and the one that must survive
  for (let n = 0; n < 400; n++) S.scar(j, 0, { x: islands[0].x + (n % 20) * 2.5, z: islands[0].z + Math.floor(n / 20) * 2.5 }, 'palm', 2, near)
  assert.equal(j.scars[0].length, S.MAX_PER_ISLAND, 'capped at 300 per island')
  assert.ok(j.scars[0].includes(S.barrierId(0, quest.x, quest.z, 'palm') * 4 + 2), 'a quest target is evicted last')
  // every island packed full, with the biggest numbers and the understory masks: still a small save
  const big = fresh()
  for (let id = 0; id < 30; id++) {
    for (let n = 0; n < 300; n++) S.scar(big, id, { x: islands[id].x + 1900 - n * 6, z: islands[id].z + 1900 - (n % 7) * 5 }, 'stall', 3)
    S.cutBits(big, id, Array.from({ length: 24 }, (_, n) => 4095 * 4095 + n * 16 + 15))
  }
  assert.ok(Object.values(big.scars).reduce((n, l) => n + l.length, 0) <= S.MAX_TOTAL, 'total entries capped')
  const bytes = JSON.stringify(big).length
  assert.ok(bytes < 20000, `worst-case save ${bytes} B must stay under 20 KB`)
  assert.ok(validJourney(big), 'a full save still validates')
}

// 4. understory masks: 16 bits per 4 m cell, a swath sets many bits in one entry
{
  const j = fresh(), a = islands[1]
  const keys = [0, 1, 2, 3].map((n) => S.subKey(1, a.x + 40.2 + n, a.z - 7.5))
  S.cutBits(j, 1, keys)
  assert.equal(j.scars['1m'].length, 1, 'one 4 m cell holds the swath')
  assert.deepEqual([...S.cutKeys(j.scars['1m'])].sort(), [...keys].sort())
  assert.ok(!S.cutKeys(j.scars['1m']).has(S.subKey(1, a.x + 44.2, a.z - 7.5)), 'the next sub-cell is untouched')
}

// 5. an old save with no scars loads and plays; bad scars are refused
{
  const old = JSON.parse(JSON.stringify(fresh()))
  delete old.scars; delete old.scarGrid
  assert.ok(validJourney(old), 'no scars field is no damage')
  assert.ok(!validJourney({ ...old, scars: [] }) && !validJourney({ ...old, scars: { 0: ['x'] } }) && !validJourney({ ...old, scars: { 0: [1.5] } }), 'malformed scars are refused')
  assert.ok(!validJourney({ ...old, scars: { 0: new Array(601).fill(1) } }) && !validJourney({ ...old, scars: { z: [1] } }), 'oversize or foreign keys are refused')
  assert.ok(!validJourney({ ...old, scars: Object.fromEntries([0, 1, 2, 3, 4, 5].map((k) => [k, new Array(600).fill(1)])) }), 'a save with thousands of scars is refused')
}

// 6. a swing in the real simulation: palm -> fronds -> stump, pots break, stalls crack on the second hit, rock only rings
function world() {
  const i = new TestInput(), s = new Simulation(fieldJourney('duel', 'Balanced'), i, () => {}, 'duel')
  s.paused = false; s.j.weapon = 1; s.islandId = 2
  for (const m of s.combat.mobs) Object.assign(m, { x: 900, z: 900 }) // no foe in reach
  return s
}
function swing(s) { s.combat.strikeDelay = 0; s.combat.safe = 0; s.j.stamina = 100; s.combat.action(false, false, true, 'top') }
function barrier(s, k, at, extra = {}) {
  const p = step(s.j, s.facing, at), id = S.barrierId(2, p.x, p.z, k)
  const b = { ...p, r: k === 'palm' ? 0.25 : 0.5, h: 99, k, id, ...extra }
  s.barriers.push(b)
  return b
}
{
  const s = world(), palm = barrier(s, 'palm', 1.6)
  swing(s)
  assert.equal(palm.s, 1, 'first hit: fronds fall')
  assert.deepEqual(s.j.scars[2], [palm.id * 4 + 1])
  assert.equal(s.world.events.at(-1).state, 1)
  swing(s)
  assert.equal(palm.s, 2, 'second hit: felled')
  assert.equal(palm.r, 0.25); assert.ok(palm.h < s.floor(palm) + 1, 'a stump is a low circle')
  assert.deepEqual(s.j.scars[2], [palm.id * 4 + 2])
  const n = s.world.events.length
  swing(s)
  assert.equal(s.world.events.length, n, 'a stump is not struck again')
  assert.equal(JSON.parse(JSON.stringify(s.j)).scars[2][0], palm.id * 4 + 2, 'it survives a save')
  const stump = S.states(s.j.scars[2]); assert.equal(stump.get(palm.id), 2)
}
{
  const s = world(), pot = barrier(s, 'prop', 1.6), wall = barrier(s, 'column', 4)
  pot.h = s.floor(pot) + 0.8 // the height village.ts gives a pot: below the strike line, still in the swing
  swing(s)
  assert.ok(!s.barriers.includes(pot), 'a pot breaks and its barrier goes')
  assert.equal(s.j.scars[2].length, 1)
  assert.equal(S.rubble({ id: pot.id, k: 'prop', state: 2, size: pot.r }).shards.length, 8, 'sherds regenerate from the id')
  assert.deepEqual(S.rubble({ id: pot.id, k: 'prop', state: 2, size: 0.5 }), S.rubble({ id: pot.id, k: 'prop', state: 2, size: 0.5 }), 'and always the same heap')
  assert.ok(s.barriers.includes(wall))
}
{
  const s = world(), stall = barrier(s, 'stall', 1.9)
  swing(s)
  assert.equal(stall.s ?? 0, 0); assert.ok(!s.j.scars?.[2]?.length, 'a stall only rings on the first hit')
  swing(s)
  assert.equal(stall.s, 1, 'cracked on the second'); swing(s); swing(s)
  assert.equal(stall.s, 1, 'a stall is never destroyed'); assert.ok(s.barriers.includes(stall))
}
{
  const s = world(), rock = barrier(s, 'boulder', 1.6), col = barrier(s, 'column', 1.6)
  const before = JSON.stringify(s.j.scars)
  swing(s); swing(s); swing(s)
  assert.equal(JSON.stringify(s.j.scars), before, 'rock and columns only ring, they are never saved as broken')
  assert.ok(s.barriers.includes(rock) && s.barriers.includes(col) && rock.s == null)
}
{
  // understory: a swing in a patch of plants sets mask bits once; the second swing finds nothing left
  const s = world(), k = []
  for (let a = -1; a <= 1; a++) for (let d = 1; d <= 2; d++) { const p = step(step(s.j, s.facing, d), s.facing + Math.PI / 2, a); k.push(S.subKey(2, p.x, p.z)) }
  s.barriers.push({ x: 800, z: 800, r: 1, h: 99 }) // a barrier somewhere keeps the world test alive
  k.forEach((x) => s.world.plants.add(x))
  swing(s)
  const cut = s.world.events.find((e) => e.k === 'cut')
  assert.ok(cut && cut.cut.length >= 3 && cut.cut.length <= S.MAX_EDITS, `a swing cuts a swath (${cut?.cut.length})`)
  assert.ok(S.cutKeys(s.j.scars['2m']).size === cut.cut.length)
  const n = s.world.events.length
  swing(s)
  assert.ok(s.world.events.slice(n).every((e) => e.k !== 'cut' || e.cut.some((x) => !cut.cut.includes(x))), 'cut plants stay cut')
}
console.log('World damage checks passed: pack round trip, stable cells and ids, merge and 300 cap with quest targets kept, worst-case save size, understory masks, old saves, palm to stump, pots, stalls, rock only rings, swath cut.')

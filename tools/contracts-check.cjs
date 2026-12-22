// 0.26 contracts and the kill streak: three live, paid on the spot, the next slides in, every fifth a war cache
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { expedition, fresh, validJourney } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { TEMPLATES } = require('../src/game/contracts.ts')

const input = () => ({ x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} })
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const make = () => {
  const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, 0, false, fresh(defaults)), input(), () => {})
  s.paused = false
  return s
}

{
  ok(TEMPLATES.length === 28 && new Set(TEMPLATES.map((t) => t.id)).size === 28, '28 templates')
  const deeds = ['kill', 'break', 'chest', 'gather', 'secret', 'event', 'camp', 'stronghold', 'cache', 'grove', 'hamlet', 'hunt', 'patrol', 'dive', 'pearl', 'charm']
  ok(deeds.every((d) => TEMPLATES.some((t) => t.deed === d)), 'every deed has a contract')
}
{
  const s = make(), c = s.contracts
  c.update(0.1)
  ok(c.view.length === 3 && new Set(c.live.map((l) => l.t.deed)).size === 3, 'three live, no two alike')
  const gold = s.j.gold
  for (let paid = 1; paid <= 5; paid++) {
    const l = c.live[0], deed = l.t.deed, id = l.id
    ok(c.view[0].reward.includes(paid === 5 ? 'war cache' : 'charm'), 'the line says the prize')
    for (let n = 0; n < l.t.of; n++)
      if (deed === 'charm') { s.satchel.used++; c.update(0.1) }
      else s.life.did(deed, s.j, { rank: 'champion', name: l.t.id === 'beasts' ? 'Alano' : 'Raider', undersea: true })
    ok(c.completed >= paid && c.view.length === 3 && c.live[0].id !== id, 'paid, and the next is in its place')
  }
  ok(s.j.gold > gold && s.life.tally.contract >= 5 && s.j.cache.length === 3, 'guanín, the deed, and a war cache on the fifth')
  ok(validJourney({ ...fresh(defaults), cache: s.j.cache }), 'the cache cards pass the save check')
  const stale = c.live.map((l) => l.id)
  for (let t = 0; t < 250; t++) c.update(1)
  ok(c.live.every((l) => !stale.includes(l.id)), 'a contract nobody can move gives up its place')
}
{ // a war cache never outgrows what the save check takes
  const s = make(), c = s.contracts
  c.update(0.1)
  c.completed = 4
  s.j.cache = Array(299).fill(null)
  c.pay(c.live[0])
  ok(s.j.cache.length === 300, 'the queue stops at 300')
}
{ // the streak: 7 s window, shouts, haste up to 1.15, zeal up to 1.5
  const s = make(), c = s.contracts, shouts = []
  s.life.herald = (title, _sub, tone) => tone === 'streak' && shouts.push(title)
  for (let n = 0; n < 50; n++) { s.life.did('kill', s.j); c.update(6.9) }
  ok(c.streak.n === 50 && c.streak.best === 50 && c.haste === 1.15 && c.zeal === 1.5, 'fifty in a row')
  ok(shouts.length === 5 && new Set(shouts).size === 5, 'five shouts')
  c.update(0.2)
  ok(c.streak.n === 0 && c.haste === 1 && c.zeal === 1, 'seven quiet seconds end it')
  s.life.did('kill', s.j)
  s.die()
  for (let t = 0; t < 2; t += 0.05) s.update(0.05) // nothing but the fall ticks while he falls
  s.paused = false
  c.update(0.1)
  ok(c.streak.n === 0, 'death ends it')
}
console.log(`contracts check: ${checks} checks passed`)

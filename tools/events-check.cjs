// 0.26 events: the director's clock, each event from herald to payout, and every way out. Packs are faked (their own check covers
// summon), the director is driven directly, so this takes seconds. Exits non-zero on the first broken rule.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { expedition, fresh } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { dist, ground, step, village, tau } = require('../src/game/world.ts')

const input = () => ({ x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} })
const DT = 0.1
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const put = (s, p) => { s.j.x = p.x; s.j.z = p.z }

// dry land outside the village with the sea close enough for a landing
function coast() {
  const home = village(0)
  for (let r = 60; r < 900; r += 8)
    for (let k = 0; k < 64; k++) {
      const p = step(home, (k / 64) * tau, r)
      if (ground(p) > 0.6 && [...Array(16).keys()].filter((i) => ground(step(p, (i / 16) * tau, 40)) < -0.6).length > 3) return p
    }
  throw new Error('no coast near Aroa')
}
const COAST = coast()

function make() {
  const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, 0, false, fresh(defaults)), input(), () => {})
  s.paused = false
  const groups = new Map(), dismissed = []
  let next = 0
  Object.assign(s.packs, {
    summon(at, names, o = {}) { const id = ++next; groups.set(id, { o, foes: names.map((name) => ({ name, x: at.x, z: at.z, hp: 10, stun: 0, yaw: 0 })) }); s.packs.idle.push(...groups.get(id).foes); return id },
    alive: (g) => groups.get(g)?.foes.filter((m) => m.hp > 0).length ?? 0,
    whereabouts: (g) => groups.get(g)?.foes.find((m) => m.hp > 0) ?? null,
    dismiss(g) { dismissed.push(g); groups.delete(g) },
  })
  put(s, COAST)
  const run = (seconds) => { for (let t = 0; t < seconds; t += DT) s.events.update(true, DT) }
  const kill = () => groups.forEach((g) => g.foes.forEach((m) => (m.hp = 0)))
  return { s, e: s.events, groups, dismissed, run, kill }
}
const force = (w, type) => { w.e.run = w.e.make(type); ok(w.e.run, `${type} can start on the coast`); return w.e.run }
const won = (w, type, gold) => {
  ok(!w.e.view && w.e.completed === 1, `${type} is won`)
  ok(w.s.j.gold > gold && w.s.life.tally.event === 1, `${type} pays and reports`)
}

{ // the clock: nothing in the village, the first within 75 s of walking out, then 90-150 s apart
  const w = make()
  put(w.s, village(0))
  w.run(200)
  ok(!w.e.view, 'nothing starts in the village')
  put(w.s, COAST)
  let t = 0
  while (!w.e.view && t < 80) { w.run(DT); t += DT }
  ok(w.e.view && t <= 75, `the first starts within 75 s (${t.toFixed(0)})`)
  ok(w.s.life.pins(400).some((p) => p.id === w.e.view.id) || w.e.view.id.includes('shower'), 'it is pinned')
  ok(w.e.wait >= 90 && w.e.wait <= 150, 'the next waits 90-150 s')
}
{
  const w = make(), r = force(w, 'raid'), gold = w.s.j.gold
  ok(ground(r.sea) < 0 && dist(w.s.j, r.sea) >= 20 && w.e.view.of === 3 && w.e.busy === dist(w.s.j, r.at) < 30, 'raiders come from the water')
  for (let k = 0; k < 3; k++) { w.kill(); w.run(4) }
  ok(w.groups.size === 0, 'three waves, then the group leaves')
  won(w, 'raid', gold)
}
{
  const w = make(), r = force(w, 'runner'), gold = w.s.j.gold, from = { ...r.at }
  put(w.s, step(r.at, 0, 10))
  w.run(8)
  ok(dist(from, w.e.run.at) > 10 && w.s.j.gold > gold && !w.e.busy, 'the runner flees and sheds guanín')
  w.kill(); w.run(DT)
  won(w, 'runner', gold)
}
{
  const w = make(), r = force(w, 'captives'), gold = w.s.j.gold
  ok(!w.e.prompt(), 'no freeing under guard')
  w.kill(); w.run(DT)
  put(w.s, r.at)
  w.e.prompt().use()
  won(w, 'captives', gold)
  const run = () => w.e.captives.map((c) => dist(c, r.at))
  w.run(1)
  ok(run().length === 3 && run().every((d) => d > 3), 'the freed run off')
  w.run(5)
  ok(!run().length, 'and are gone')
}
{
  const w = make(), r = force(w, 'cargo'), gold = w.s.j.gold
  w.kill(); w.run(DT)
  put(w.s, r.at)
  for (let k = 0; k < 3; k++) w.e.prompt().use()
  won(w, 'cargo', gold)
}
{
  const w = make(), r = force(w, 'cairn'), gold = w.s.j.gold
  w.run(5)
  ok(w.groups.size === 0, 'the cairn waits for you')
  put(w.s, r.at)
  w.run(20)
  ok(w.groups.size >= 2 && w.e.view.left > 18 && w.e.view.left < 22 && w.e.busy, 'waves while you stand')
  w.run(21)
  won(w, 'cairn', gold)
}
{
  const w = make(), r = force(w, 'hunter'), gold = w.s.j.gold
  ok(w.e.pins(400)[0]?.kind === 'hunter' && dist(w.s.j, r.at) > 30, 'the hunter starts far off')
  w.run(15)
  ok(w.groups.size === 1 && dist(w.s.j, r.at) >= 20, 'and steps out 20 m or more away')
  ok([...w.groups.values()][0].o.rank === 'unique' && [...w.groups.values()][0].o.title === r.name, 'a named unique')
  ok([...w.groups.values()][0].o.goal === w.s.j, 'and follows you, not the spot you stood on')
  w.kill(); w.run(DT)
  won(w, 'hunter', gold)
}
{
  const w = make()
  w.s.combat.rng = () => 0.5
  force(w, 'shower')
  w.s.combat.drop({ x: COAST.x, z: COAST.z, level: 3, sure: true }, 'foot', 0)
  const one = w.s.groundItems.length
  w.run(1)
  ok(one === 1 && w.s.groundItems.length === 2, 'the shower doubles a drop, once')
  w.run(95)
  ok(!w.e.view || w.e.view.id.indexOf('shower') < 0, 'and passes after 90 s')
}
// every way out leaves nothing behind and pays nothing
const EXITS = {
  'walking off': (w) => put(w.s, step(w.e.run.at, 0, 120)),
  dying: (w) => (w.s.dying = 1),
  sailing: (w) => (w.s.j.aboard = 0),
  swimming: (w) => (w.s.swimming = true),
  'a story fight': (w) => (w.s.combat.mobs = [{ hp: 5 }]),
  'the village': (w) => put(w.s, village(0)),
  'time running out': (w) => (w.e.run.t = w.e.run.until),
}
for (const [name, out] of Object.entries(EXITS)) {
  const w = make()
  force(w, 'captives')
  const gold = w.s.j.gold
  out(w)
  w.run(5)
  ok(!w.e.view && w.dismissed.length === 1 && w.e.completed === 0 && w.s.j.gold === gold, `${name} ends it cleanly`)
}
{ // a wild place's fight holds the event still, then it goes on
  const w = make(), r = force(w, 'captives')
  w.s.combat.mobs = [{ hp: 5 }]; w.s.combat.mode = 'optional'
  w.run(5)
  ok(w.e.view && r.t === 0 && !w.dismissed.length, 'a side fight holds it')
  w.s.combat.mobs = []
  w.run(1)
  ok(w.e.view && r.t > 0, 'and it goes on')
}
{ // the islets have events too, though the caller says they are not free
  const w = make()
  put(w.s, require('../src/game/world.ts').islands[14])
  w.s.position()
  for (let t = 0; t < 120 && !w.e.view; t += DT) w.e.update(false, DT)
  ok(w.s.location === 14 && w.e.view, 'an event starts on islet 14')
}
{ // summon still a stub, or no room: nothing starts, nothing is announced
  const w = make()
  w.s.packs.summon = () => 0
  for (const type of ['raid', 'runner', 'captives', 'cargo']) ok(!w.e.make(type), `${type} stays quiet without foes`)
  const r = force(w, 'cairn')
  put(w.s, r.at)
  w.run(1)
  ok(!w.e.view, 'a cairn with no shades ends quietly')
}
console.log(`events check: ${checks} checks passed`)

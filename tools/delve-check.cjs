// The temple run's rules, texts and save field. Usage: node tools/delve-check.cjs
// Every boon is checked against the real stat code (Combat.gear) and the real proc engine (fireEvent, Combat.applyFired).
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
require.extensions['.ts'] = (mod, file) =>
  mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, resolveJsonModule: true } }).outputText, file)
const src = (rel) => require(path.join(__dirname, '..', 'src', 'game', rel))

const J = src('journey.ts'), R = src('delve/rules.ts'), { LORE, ROOM_KINDS } = src('delve/lore.ts')
const { Combat } = src('combat.ts'), { fireEvent, newProcState } = src('items/procs.ts')
const { aggregateStats, CAPS } = src('items/stats.ts'), { mulberry32 } = src('items/craft.ts')

let failed = 0
const check = (name, fn) => {
  try { fn(); console.log('PASS', name) } catch (e) { failed++; console.log('FAIL', name, '\n ', e.message) }
}
const journey = () => J.fresh()
const run = (o = {}) => ({ site: 0, depth: 1, seed: 7, omens: [], boons: [], done: [], seals: 0, gold: 0, shares: 0, slain: 0, secs: 0, ...o })
function fight(j = journey()) {
  const sim = { j, time: 10, sailing: false, settings: j.settings ?? {}, input: { holding: () => false }, brief() {}, pulse() {} }
  return new Combat(sim)
}
// gear() appends buffs exactly the way it appends a sanctuary boon
const wear = (c, r, al = 30) => { c.boon = { name: 'delve', mods: R.delveMods(r, al), until: Infinity }; return c.gear().stats }

check('18 boons, 8 omens, unique ids', () => {
  assert.equal(R.BOONS.length, 18); assert.equal(R.OMENS.length, 8)
  for (const list of [R.BOONS, R.OMENS]) assert.equal(new Set(list.map((x) => x.id)).size, list.length)
  for (const b of R.BOONS) assert.ok(!!b.mods !== !!b.proc, `${b.id} is a stat boon or a proc boon`)
})

for (const b of R.BOONS.filter((b) => b.mods))
  check(`stat boon ${b.id} changes the computed stats, three stacks deep`, () => {
    const c = fight(), before = { ...c.gear().stats }
    for (const n of [1, 3]) {
      const after = wear(c, run({ boons: Array(n).fill(b.id) }))
      for (const x of b.mods) {
        const raw = before[x.stat] + n * (x.value + (b.perAl ?? 0) * 30), want = Math.min(raw, CAPS[x.stat] ?? Infinity)
        assert.equal(after[x.stat], want, `${x.stat} x${n}`)
        assert.notEqual(after[x.stat], before[x.stat], `${x.stat} unchanged`)
      }
    }
  })

// what each proc must visibly do when its event is reported
const SEEN = {
  stun: (c, o) => assert.ok(o.mob.stun >= o.value, 'foe not stunned'),
  heal: (c) => assert.ok(c.sim.j.hp > 1, 'no heal'),
  fury: (c, o) => assert.equal(c.gear().stats.dmgInc - o.before.dmgInc, o.value),
  haste: (c, o) => assert.equal(c.gear().stats.moveSpeed - o.before.moveSpeed, o.value),
  shield: (c, o) => assert.ok(c.shield >= o.value, 'no shield'),
  chain: (c, o) => assert.equal(o.struck.length, 1, 'nobody struck'),
}
for (const b of R.BOONS.filter((b) => b.proc))
  check(`proc boon ${b.id} fires on ${b.proc.on} and ${b.proc.effect} takes hold`, () => {
    const c = fight(), j = c.sim.j, a = aggregateStats(j)
    const procs = R.delveProcs(run({ boons: [b.id] }))
    assert.equal(procs.length, 1)
    const st = newProcState(), agg = { ...a, procs: [...a.procs, ...procs] }
    const fired = fireEvent(agg, st, b.proc.on, 10, () => 0)
    assert.equal(fired.length, 1)
    if (b.proc.cooldown) assert.equal(fireEvent(agg, st, b.proc.on, 10.1, () => 0).length, 0, 'cooldown ignored')
    const mob = { x: j.x + 2, z: j.z, hp: 100, stun: 0, staggered: 0, wind: 1 }, struck = []
    c.mobs = [mob]; c.hit = (m) => struck.push(m); j.hp = 1
    const before = { ...c.gear().stats }
    c.applyFired(fired[0], 100)
    SEEN[b.proc.effect](c, { mob, struck, before, value: b.proc.value })
  })

check('every boon proc and mod names an event, effect and stat that combat reports or reads', () => {
  const combat = ['combat.ts', 'simulation.ts'].map((f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'game', f), 'utf8')).join('')
  for (const b of R.BOONS) {
    if (b.proc) assert.match(combat, new RegExp(`event\\('${b.proc.on}'`), `${b.id}: ${b.proc.on} is never reported`)
    for (const x of b.mods ?? []) assert.match(combat, new RegExp(`\\.${x.stat}\\b`), `${b.id}: ${x.stat} is never read`)
  }
})

check('omens: price, effects and buffs', () => {
  const r = run({ omens: ['gourds', 'redtide', 'spite'] }), c = fight(), before = { ...c.gear().stats }
  assert.equal(R.omenBonus(r), 53)
  const fx = R.omenFx(r)
  assert.equal(fx.power, 1.25); assert.equal(fx.hp, 1); assert.ok(fx.trapPeriod < 1); assert.equal(fx.volatile, false)
  const s = wear(c, r)
  assert.equal(s.healInc - before.healInc, -50)
  assert.equal(s.xpGain - before.xpGain, 26.5)
  assert.equal(s.goldFind - before.goldFind, 53)
  assert.deepEqual(R.delveMods(run(), 30), [])
})

check('offer: three different boons, at most one pact, respects caps and a full hand', () => {
  const rng = mulberry32(1)
  for (let i = 0; i < 3000; i++) {
    const o = R.offer(run(), rng)
    assert.equal(o.length, 3); assert.equal(new Set(o).size, 3)
    assert.ok(o.filter((id) => R.boonById(id).school === 'Pact').length <= 1)
  }
  const held = ['coldwater', 'sunedge', 'sunedge', 'sunedge']
  for (let i = 0; i < 3000; i++) for (const id of R.offer(run({ boons: held }), rng)) assert.ok(!held.includes(id), id)
  assert.deepEqual(R.offer(run({ boons: [...Array(3).fill('riptide'), ...Array(3).fill('noon'), ...Array(3).fill('eye'), ...Array(3).fill('urchin')] }), rng), [])
})

check('newRun: depth clamp, seed per run, bound omens, deeper keeps boons and hoard', () => {
  const j = journey()
  assert.equal(R.newRun(j, 2, 9, []).depth, 1)
  j.delve = R.newDelve(); j.delve.best[2] = 8
  const a = R.newRun(j, 2, 9, ['wake', 'wake', 'nope', 'vigil', 'spite', 'gourds'])
  assert.equal(a.depth, 9); assert.equal(a.omens.length, 5); assert.equal(new Set(a.omens).size, 5)
  assert.deepEqual(a.omens.slice(0, 3), ['wake', 'vigil', 'spite'])
  assert.equal(R.newRun(j, 2, 4, []).omens.length, 1); assert.equal(R.newRun(j, 2, 3, []).omens.length, 0)
  assert.deepEqual(R.newRun(j, 2, 9, ['wake', 'vigil', 'spite']), a)
  // the depth's own omens hold still whatever the player toggles
  const bound = R.newRun(j, 2, 9, []).omens
  for (const o of R.OMENS) assert.deepEqual(R.newRun(j, 2, 9, [o.id]).omens.slice(-bound.length), bound, o.id)
  j.delve.runs++
  assert.notEqual(R.newRun(j, 2, 9, []).seed, a.seed)
  const next = R.newRun(j, 2, 3, [], run({ boons: ['eye'], gold: 90, shares: 2, slain: 5, secs: 60, seals: 2, done: ['warden'] }))
  assert.deepEqual([next.boons, next.gold, next.shares, next.slain, next.secs, next.seals, next.done], [['eye'], 90, 2, 5, 60, 0, []])
})

check('al is the story level plus two a depth, capped at 70', () => {
  const j = journey()
  assert.equal(R.delveAl(j, 3) - R.delveAl(j, 1), 4)
  j.roam = true; j.mission = 99; j.level = 70; j.tide = { ...j.tide, tier: 1 }; j.home = 0; j.cave = -1
  // the card is read outdoors: it must quote the level of the temple it asks about, not of home
  assert.equal(R.delveAl(j, 1, 5), R.delveAl({ ...j, cave: 5 }, 1))
  assert.notEqual(R.delveAl(j, 1, 5), R.delveAl(j, 1))
  // a run held elsewhere: the Atlas reads that temple's level, and a caller that names a temple in j.cave is heard
  const held = { ...j, delve: { ...R.newDelve(), run: run({ site: 2 }) } }
  assert.equal(R.delveAl(held, 1), R.delveAl(j, 1, 2))
  assert.equal(R.delveAl({ ...held, cave: 5 }, 1), R.delveAl(j, 1, 5))
  j.tide = { ...j.tide, tier: 3 }
  assert.equal(R.delveAl(j, 9), 70)
})

check('hoard: a warden kill pays at least one cache; death halves; caches cap at 3', () => {
  const r = run()
  R.hoardWarden(r, 10)
  assert.deepEqual([r.gold, r.shares, R.hoardCaches(r)], [60, 1, 1])
  R.hoardFall(r); assert.equal(R.hoardCaches(r), 0)
  r.gold = 60; r.shares = 1
  R.hoardReliquary(r); assert.equal(r.shares, 1)
  const deep = run({ depth: 9, omens: ['wake', 'vigil', 'redtide'] })
  R.hoardWarden(deep, 40); R.hoardReliquary(deep)
  assert.equal(deep.gold, 1110); assert.equal(R.hoardCaches(deep), 1)
  R.hoardWarden(deep, 40); R.hoardWarden(deep, 40); R.hoardWarden(deep, 40)
  assert.equal(R.hoardCaches(deep), 3)
  const g = deep.gold
  R.hoardFall(deep)
  assert.equal(deep.gold, Math.floor(g / 2))
  assert.equal(R.chestGold(run({ omens: ['wake'] }), 10), 135)
  assert.equal(R.mfBonus(deep), 80 + 80)
})

const saved = () => ({
  best: [2, 0, 0, 0, 0, 0, 0, 9], lore: [0, 5, 23], runs: 3,
  run: run({ site: 7, depth: 9, omens: ['wake', 'vigil'], boons: ['eye', 'eye', 'coldwater'], offer: ['noon', 'echo', 'greed'], done: ['r3', 'g2', 'c1', 'rite', 'warden', 't1', 'f'], seals: 2, gold: 60, shares: 1.44 }),
})

check('validDelve: round trip and rejects', () => {
  assert.ok(R.validDelve(undefined)); assert.ok(R.validDelve(R.newDelve()))
  assert.ok(R.validDelve(JSON.parse(JSON.stringify(saved()))))
  const bad = [
    null, 3, {}, { ...saved(), best: [1] }, { ...saved(), best: [10, 0, 0, 0, 0, 0, 0, 0] }, { ...saved(), best: Array(8).fill(null) },
    { ...saved(), lore: [24] }, { ...saved(), lore: [1, 1] }, { ...saved(), runs: -1 }, { ...saved(), run: null },
  ]
  for (const o of [
    { site: 8 }, { depth: 0 }, { depth: 10 }, { seed: 1.5 }, { seals: 3 }, { omens: ['nope'] }, { omens: ['wake', 'wake'] },
    { boons: ['nope'] }, { boons: ['coldwater', 'coldwater'] }, { boons: Array(4).fill('eye') }, { boons: Array(13).fill('eye') },
    { offer: ['noon', 'noon'] }, { offer: ['noon', 'echo', 'greed', 'eye'] }, { done: Array(41).fill('r1') }, { done: [3] }, { gold: -1 }, { shares: NaN }, { secs: Infinity },
  ]) bad.push({ ...saved(), run: { ...saved().run, ...o } })
  for (const x of bad) assert.equal(R.validDelve(x), false, JSON.stringify(x))
})

check('the journey keeps a good delve; a bad one is dropped and the slot survives', () => {
  const store = new Map()
  global.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size } }
  const j = journey()
  j.delve = saved(); j.level = 5
  assert.ok(J.validJourney(JSON.parse(JSON.stringify(j))))
  store.set(J.key, JSON.stringify(j))
  assert.deepEqual(J.readSlot(j.settings).journey.delve, saved())
  j.delve.run.depth = 40
  assert.equal(J.validJourney(j), false)
  store.set(J.key, JSON.stringify(j))
  const back = J.readSlot(j.settings).journey
  assert.equal(back.delve, undefined); assert.equal(back.level, 5)
})

check('lore: eight temples, every text and room name present', () => {
  assert.equal(LORE.length, 8)
  for (const t of LORE) {
    assert.equal(t.tablets.length, 3)
    for (const s of [t.line, ...t.tablets, ...Object.values(t.warden)]) assert.ok(typeof s === 'string' && s.length > 5, s)
    for (const s of t.tablets) assert.ok(s.length < 220, s)
    assert.deepEqual(Object.keys(t.rooms), [...ROOM_KINDS])
    assert.ok(Object.values(t.rooms).every(Boolean))
    assert.equal(new Set(Object.values(t.rooms)).size, ROOM_KINDS.length, 'room names repeat')
  }
  const plan = path.join(__dirname, '..', 'src', 'game', 'dungeon-plan.ts')
  const kinds = fs.existsSync(plan) && fs.readFileSync(plan, 'utf8').match(/type RoomKind =([^\n]*)/)
  if (kinds) assert.deepEqual([...kinds[1].matchAll(/'(\w+)'/g)].map((x) => x[1]).sort(), [...ROOM_KINDS].sort())
})

console.log(failed ? `${failed} FAILED` : 'all delve checks pass')
check('a Cage Shade takes full blows underground at night, and a point each under the night sky', () => {
  const dealt = (below) => {
    const c = fight(), m = { name: 'Cage Shade', x: 0, z: 1, yaw: 0, hp: 500, max: 500, stun: 0, poise: 0, hurt: 0 }
    Object.assign(c.sim, { night: true, below, floor: () => 0, shove: () => false })
    c.hit(m, 100, 0, 0)
    return 500 - m.hp
  }
  assert.equal(dealt(false), 1)
  assert.ok(dealt(true) >= 50, `below: ${dealt(true)}`)
})

process.exit(failed ? 1 : 0)

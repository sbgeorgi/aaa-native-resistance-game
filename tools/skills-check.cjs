// 0.24 wave 3 (ITEMIZATION_SPEC 6-8, 10, 12): the Currents board rules, variations and support seats in combat, the Mythic
// signatures, the War Cache, the first-run script, the trader and the save migration. Offline, no WebGL.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict'), path = require('node:path')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const req = (p) => require(path.join(__dirname, '..', p))
const { fieldJourney } = req('src/game/field.ts')
const { Simulation } = req('src/game/simulation.ts')
const { angle, step } = req('src/game/world.ts')
const J = req('src/game/journey.ts'), K = req('src/game/skills.ts'), I = req('src/game/items/index.ts'), D = req('src/game/items/data.ts')
const { campaign } = req('src/game/missions.ts')

let pass = 0, fail = 0
const check = (name, fn) => {
  try { fn(); pass++ } catch (e) { fail++; console.log(`FAIL ${name}\n  ${String(e.stack || e).split('\n').slice(0, 4).join('\n  ')}`) }
}
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const near = (a, b, what, eps = 0.02) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`)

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

// A level 38 board holder with every story gate open
const holder = (level = 38) => {
  const j = J.fresh()
  j.level = level
  j.gold = 100000
  j.flags.push('spirit_ray', 'ship_caravel', 'court_aroa', 'council_three', 'herald_pact', 'p_tideborn')
  return j
}
const ok = (r, what) => assert.ok(r.ok, `${what}: ${r.reason}`)
const no = (r, what) => assert.equal(r.ok, false, what)

// ---------- board rules (spec 6.1-6.4) ----------
check('path points: level - 1, spent by what is owned; first-tier nodes need no sunstone node; sunstone nodes are not bought here', () => {
  const j = holder(2)
  assert.equal(K.pathPointsLeft(j), 1)
  no(K.allocateNode(j, 0), 'a sunstone node')
  no(K.allocateNode(j, 19), 'missing requirement')
  ok(K.allocateNode(j, 17), 'Salt Edge')
  assert.equal(K.pathPointsLeft(j), 0)
  no(K.allocateNode(j, 18), 'no point left')
  no(K.allocateNode(j, 17), 'already learned')
  assert.deepEqual(j.tidePath, [], 'the sunstone path is untouched')
  assert.deepEqual(j.currents, [17])
  for (const id of [18, 25, 28, 29]) assert.equal(K.nodeBlock(holder(3), id), '', `first tier ${id}`)
})
check('story gates, sunstone requirements and keystone exclusion', () => {
  const locked = J.fresh()
  locked.level = 20
  no(K.allocateNode(locked, 39), 'Storm before the ray')
  no(K.allocateNode(locked, 51), 'Reef before the Free Tide')
  const j = holder()
  no(K.allocateNode(j, 20), 'needs sunstone node 1')
  j.tidePath.push(0, 1, 2, 3, 4)
  for (const id of [17, 19, 22]) ok(K.allocateNode(j, id), `node ${id}`)
  ok(K.allocateNode(j, 26), "Breaker's Tally")
  no(K.allocateNode(j, 27), 'the excluded keystone')
})
check('allocated nodes reach the stat sheet, their procs register and Zenith is a Sunburst-only more entry', () => {
  const j = holder()
  const before = I.aggregateStats(j).stats.spirit
  ok(K.allocateNode(j, 28), 'Dawn Kindling')
  assert.equal(I.aggregateStats(j).stats.spirit, before + 12)
  j.tidePath.push(5, 6, 7, 8, 9)
  for (const id of [29, 30, 34, 35, 37]) ok(K.allocateNode(j, id), `node ${id}`)
  const more = I.aggregateStats(j).more.filter((e) => e.source === 'Zenith')
  assert.deepEqual(more, [{ cls: 'board', source: 'Zenith', value: 45, skill: 'sunburst' }])
  assert.equal(K.resolveSeat(j, 'sunburst').cdMult, 1.25)
  assert.equal(K.resolveSeat(j, 'sunburst').dmgMore, undefined, 'counted once, in the more layer')
})
check('variations: 0 is free, 1 and 2 open at level 14 and 24 for one point each, once; swapping owned ones is free', () => {
  const j = holder(13)
  no(K.chooseVariation(j, 'sunburst', 1), 'level 14')
  j.level = 14
  const left = K.pathPointsLeft(j)
  ok(K.chooseVariation(j, 'sunburst', 1), 'Pillar')
  assert.equal(K.pathPointsLeft(j), left - 1)
  ok(K.chooseVariation(j, 'sunburst', 0), 'back')
  ok(K.chooseVariation(j, 'sunburst', 1), 'again')
  assert.equal(K.pathPointsLeft(j), left - 1, 'no second charge')
  no(K.chooseVariation(j, 'sunburst', 2), 'level 24')
  const green = J.fresh()
  green.level = 30
  no(K.chooseVariation(green, 'storm', 1), 'skill not learned')
})
check('seats: a gem moves from the inventory, the second seat opens at 20, one kind a seat, useless gems are refused', () => {
  const j = holder(19)
  j.inventory.gem_coral_5 = 2
  j.inventory.gem_coral_1 = 1
  j.inventory.gem_jade_5 = 1
  ok(K.seatGem(j, 'call', 0, 'gem_coral_5'), 'Quicken')
  assert.equal(j.inventory.gem_coral_5, 1)
  near(K.resolveSeat(j, 'call').cdMult, 1 - 0.14, 'grade 5 Quicken')
  no(K.seatGem(j, 'call', 1, 'gem_coral_1'), 'second seat at 19')
  no(K.seatGem(j, 'call', 1, 'gem_jade_5'), 'jade does nothing for Call')
  no(K.seatGem(j, 'surge', 0, 'gem_coral_5'), 'surge has no seat')
  j.level = 20
  no(K.seatGem(j, 'call', 1, 'gem_coral_1'), 'one gem of a kind')
  ok(K.seatGem(j, 'call', 0, null), 'take out')
  assert.equal(j.inventory.gem_coral_5, 2)
  ok(K.seatGem(j, 'call', 0, 'gem_coral_1'), 'grade 1')
  near(K.resolveSeat(j, 'call').cdMult, 1 - 0.14 * 0.4, 'grade 1 is 40%')
  no(K.seatGem(j, 'call', 0, 'gem_larimar_5'), 'Widen on Call')
})
check('respec: clears path nodes and variations, keeps sunstone nodes and seated gems, free below level 20, 20 x level above', () => {
  for (const [level, cost] of [[19, 0], [26, 520]]) {
    const j = holder(level)
    j.tidePath.push(0)
    j.inventory.gem_coral_5 = 1
    ok(K.allocateNode(j, 17), 'node')
    ok(K.chooseVariation(j, 'storm', 1), 'variation')
    ok(K.seatGem(j, 'storm', 0, 'gem_coral_5'), 'gem')
    const gold = j.gold
    ok(K.respecCurrents(j), 'respec')
    assert.equal(gold - j.gold, cost)
    assert.deepEqual([j.currents, j.tidePath, j.seats.storm.v, j.seats.storm.own, j.seats.storm.sup[0]], [[], [0], 0, [], 'gem_coral_5'])
    assert.equal(K.pathPointsLeft(j), level - 1)
    no(K.respecCurrents(j), 'nothing to refund')
  }
})

check('expedition: a gem unseated or a glyph unsocketed out there comes home with the camp gems; none is lost or doubled', () => {
  const camp = holder(38)
  camp.flags.push('campaign_complete')
  camp.inventory.gem_coral_5 = 2
  const glyph = D.RITES[0].id
  camp.inventory[glyph] = 3
  ok(K.seatGem(camp, 'storm', 0, 'gem_coral_5'), 'seat at camp')
  const run = J.expedition(camp.settings, 1, false, camp)
  assert.deepEqual([run.inventory.gem_coral_5, run.inventory[glyph]], [1, 3], 'the pack goes out')
  ok(K.seatGem(run, 'storm', 0, null), 'unseat out there')
  run.inventory[glyph] = 0
  assert.ok(J.settleExpedition(camp, run))
  assert.deepEqual([camp.inventory.gem_coral_5, camp.seats.storm.sup[0], camp.inventory[glyph]], [2, null, undefined])
})

// ---------- combat ----------
// A duel with the hero at level 38, every skill learned, no gear rule in the way; `foes` copies of the first mob around the hero
function arena(setup = () => {}, foes = [[2, 0]]) {
  const i = new TestInput(), s = new Simulation(fieldJourney('duel', 'Balanced'), i, () => {}, 'duel')
  s.paused = false
  const j = s.j, c = s.combat
  j.level = 38
  j.equipped = { weapon: { uid: 'w', baseId: 'w_macana', ilvl: 1, rarity: 'normal', affixes: [] } }
  j.flags.push('spirit_ray', 'ship_caravel', 'court_aroa', 'council_three', 'herald_pact', 'p_tideborn')
  setup(j, s)
  j.gearVersion++
  const proto = c.mobs[0]
  c.mobs = foes.map(([d, turn], k) => ({ ...proto, ...step(j, s.facing + turn, d), index: 100 + k, hp: 1e6, max: 1e6, stun: 0, staggered: 0, wind: 0, guard: null, poise: 0, timer: 99 }))
  c.rng = () => 0.99 // no crit, no chance proc
  return { s, c, j, i, m: c.mobs }
}
const lost = (m) => 1e6 - m.hp
const cast = (d, key = 'sunburst') => { d.c.cool[key] = 0; d.c.second = false; d.c.power(key, true) }
// poise is reset each tick: a staggered foe takes x1.35, which these sums are not about
const run = (d, secs) => { for (let t = 0; t < secs - 1e-9; t += 0.05) { for (const m of d.m) Object.assign(m, { poise: 0, stun: 0, staggered: 0 }); d.c.update(0.05) } }
const vary = (skill, v) => (j) => { j.seats = { ...j.seats, [skill]: { v, own: v ? [v] : [], sup: [null, null] } } }
const sup = (skill, gem, v = 0) => (j) => { j.seats = { [skill]: { v, own: [], sup: [gem, null] } } }
const plainBurst = () => { const d = arena(vary('sunburst', 1)); cast(d); return lost(d.m[0]) / 1.45 } // the 023 burst at factor 1

check('Sunburst variations: Noon Ring x0.85 and wider, Pillar a 70 degree cone to 20 m at x1.45, Afterglow 0.8 then three pulses of 25%', () => {
  const base = plainBurst()
  const ring = arena(vary('sunburst', 0), [[2, 0], [16, 2.5]])
  cast(ring)
  near(lost(ring.m[0]), base * 0.85, 'Noon Ring')
  near(lost(ring.m[1]), base * 0.85, 'Noon Ring reaches 16 m')
  const pillar = arena(vary('sunburst', 1), [[18, 0], [3, 1.2]])
  cast(pillar)
  near(lost(pillar.m[0]), base * 1.45, 'Pillar reaches 18 m ahead')
  assert.equal(lost(pillar.m[1]), 0, 'outside the cone')
  const glow = arena(vary('sunburst', 2))
  cast(glow)
  near(lost(glow.m[0]), base * 0.8, 'the first hit')
  run(glow, 4)
  near(lost(glow.m[0]), base * (0.8 + 3 * 0.25), 'three pulses')
})
check('Echo adds exactly one hit 0.6 s later; Even Light fires twice at 60%', () => {
  const base = plainBurst()
  const echo = arena(sup('sunburst', 'gem_pearl_5', 0))
  cast(echo)
  near(lost(echo.m[0]), base * 0.85, 'before the echo')
  run(echo, 2)
  near(lost(echo.m[0]), base * 0.85 * 1.35, 'one echo at 35%')
  const even = arena((j) => { j.tidePath.push(5, 6, 7, 8, 9); j.currents = [28, 29, 30, 34, 35, 38]; vary('sunburst', 0)(j) })
  const plain = arena((j) => { j.tidePath.push(5, 6, 7, 8, 9); j.currents = [28, 29, 30, 34, 35]; vary('sunburst', 0)(j) })
  cast(plain); cast(even)
  near(lost(even.m[0]), lost(plain.m[0]) * 0.6, 'first burst at 60%', 0.05)
  run(even, 1)
  near(lost(even.m[0]), lost(plain.m[0]) * 0.6 * (1 + 1.2), 'two bursts, the second after a skill (Burning Noon)')
})
check('skill crit: skillCrit plus half the strike crit chance, and the Keen support adds its points', () => {
  const dull = arena(vary('sunburst', 1)), keen = arena(sup('sunburst', 'gem_obsidian_5', 1))
  dull.c.rng = keen.c.rng = () => 0.1 // 10%: above half of no crit chance, under Keen's 12
  cast(dull); cast(keen)
  assert.ok(lost(keen.m[0]) > lost(dull.m[0]) * 1.4, `${lost(keen.m[0])} vs ${lost(dull.m[0])}`)
})
check('Storm: Squall hits harder in a smaller ring, Forked takes the 5 nearest 3 times, Calm Within keeps 25 meter', () => {
  const squall = arena(vary('storm', 0), [[5, 0], [35, 1]])
  squall.j.storm = 100
  cast(squall, 'storm')
  assert.ok(lost(squall.m[0]) > 0 && lost(squall.m[1]) === 0, 'radius 28')
  assert.equal(squall.j.storm < 20, true, 'the meter is spent')
  const forked = arena(vary('storm', 1), [[3, 0], [4, 1], [5, 2], [6, 3], [7, 4], [8, 5]])
  forked.j.storm = 100
  cast(forked, 'storm')
  near(lost(forked.m[0]), lost(squall.m[0]) / 1.5 * 0.45 * 3, 'three strikes at 45%', 0.05)
  assert.equal(forked.m.filter((m) => lost(m) > 0).length, 5)
  const calm = arena(vary('storm', 2))
  calm.j.storm = 100
  cast(calm, 'storm')
  assert.ok(calm.j.storm >= 25, `kept ${calm.j.storm}`)
})
check('Eye of the Hurricane casts at 60 meter; Gathering Dark gathers overflow up to 100 and spends it on the cast', () => {
  const eye = arena((j) => { j.currents = [49] })
  eye.j.storm = 60
  cast(eye, 'storm')
  assert.ok(lost(eye.m[0]) > 0 && eye.j.storm < 20)
  const poor = arena()
  poor.j.storm = 60
  cast(poor, 'storm')
  assert.equal(lost(poor.m[0]), 0, 'without the keystone the storm needs 100')
  const dark = arena((j) => { j.currents = [50] })
  dark.j.storm = 90
  dark.c.addStorm(40)
  assert.deepEqual([dark.j.storm, dark.c.stormOver], [100, 30])
  dark.c.addStorm(500)
  assert.equal(dark.c.stormOver, 100)
  const flat = arena()
  flat.j.storm = 100
  cast(flat, 'storm'); cast(dark, 'storm')
  near(lost(dark.m[0]), lost(flat.m[0]) * 2, '+1% a point, additive', 0.05)
  assert.equal(dark.c.stormOver, 0)
})
check('Call variations: Deep Breath heals 25% and wards, Rallying Conch 20% with haste, Spring Tide 45% over 6 s on an 18 s cooldown', () => {
  for (const [v, now, later, buff] of [[0, 0.25, 0.25, 'ward'], [1, 0.2, 0.2, 'haste'], [2, 0, 0.45, null]]) {
    const d = arena(vary('call', v)), max = J.maxHp(d.j), heal = 1 + d.c.gear().stats.healInc / 100
    d.j.hp = 1
    cast(d, 'call')
    near((d.j.hp - 1) / max, now * heal, `variation ${v} at once`, 0.05)
    if (buff) assert.ok(d.c.procState.buffs.some((b) => b.effect === buff), `${buff}`)
    if (v === 2) near(d.c.cool.call, 18 * (1 - d.c.gear().stats.cooldownRed / 100), 'cooldown')
    run(d, 7)
    assert.ok(d.j.hp - 1 >= later * heal * max * 0.95, `variation ${v} in all: ${(d.j.hp - 1) / max}`)
  }
})
check('every Vision variation marks foes for 6 s; Hawk Sense adds 15% damage against them; Far Seeing pings ground loot', () => {
  for (const v of [0, 1, 2]) {
    const d = arena(vary('vision', v))
    d.s.groundItems.push({ item: { uid: 'g', baseId: 'w_macana', ilvl: 1, rarity: 'rare', affixes: [] }, x: d.j.x + 3, z: d.j.z, age: 0 })
    const sparks = []
    const pulse = d.s.pulse.bind(d.s)
    d.s.pulse = (kind, ...rest) => { sparks.push(kind); return pulse(kind, ...rest) }
    assert.ok(!d.c.flags(d.m[0]).has('vsMarked'))
    cast(d, 'vision')
    assert.ok(d.c.flags(d.m[0]).has('vsMarked'), `variation ${v} marks`)
    assert.equal(sparks.includes('spark'), v === 2, 'loot ping')
    assert.equal(d.c.gear(d.m[0]).stats.dmgInc - d.c.gear().stats.dmgInc, v === 0 ? 15 : 0, 'Hawk Sense')
    d.s.time += 6.1
    assert.ok(!d.c.flags(d.m[0]).has('vsMarked'), 'the mark ends')
  }
})

// ---------- Mythic signatures (spec 7.2) ----------
const mythicWorn = (id, slot) => (j) => {
  const u = D.UNIQUE_BY_ID[id]
  j.equipped = { ...j.equipped, [slot]: { uid: id, baseId: u.baseId, ilvl: 60, rarity: 'unique', uniqueId: id, affixes: [] } }
}
check('the six Mythics exist, are unique-rarity defs with ranged mods, and every unique and aspect id is used once', () => {
  assert.equal(D.UNIQUES.filter((u) => u.mythic).length, 6)
  for (const [list, name] of [[D.UNIQUES, 'unique'], [D.ASPECTS, 'aspect']]) assert.equal(new Set(list.map((x) => x.id)).size, list.length, `${name} ids`)
  assert.equal(D.UNIQUES.filter((u) => u.id.startsWith('u2_')).length, 12)
})
check('Sunbreaker: every 5th strike bursts; The Unbroken Shore holds one killing blow a minute', () => {
  const d = arena(mythicWorn('m_sunbreaker', 'weapon'), [[2, 0], [4, 3]])
  const bursts = []
  const fired = d.c.applyFired.bind(d.c)
  d.c.applyFired = (f, ...rest) => { if (f.source === 'Sunbreaker Macana') bursts.push(f); return fired(f, ...rest) }
  for (let k = 0; k < 10; k++) {
    d.c.stamp = -100; d.c.zoneHist = []; d.c.strikeDelay = 0; d.j.stamina = 100
    Object.assign(d.m[0], step(d.j, d.s.facing, 2), { stun: 0, staggered: 0, wind: 0, guard: null, poise: 0 })
    d.c.action(false, false, true, 'top')
  }
  assert.equal(bursts.length, 2)
  const u = arena(mythicWorn('m_unbroken', 'chest'))
  u.s.die = () => { u.died = true }
  u.j.hp = 5; u.c.safe = 0; u.c.guard = false
  u.c.damage(1e6, u.m[0])
  assert.ok(u.j.hp > 1 && !u.died, 'held and healed')
  u.j.hp = 5; u.c.safe = 0
  u.c.damage(1e6, u.m[0])
  assert.ok(u.died, 'once a minute')
})
check('Conch-Heart repeats a cast at half power on its roll; the Silent Storm crown doubles the storm; First Canoe counts as a set piece', () => {
  const d = arena((j) => { mythicWorn('m_conchheart', 'amulet')(j); vary('sunburst', 1)(j) })
  d.c.rng = () => 0.49
  cast(d)
  const first = lost(d.m[0])
  run(d, 1)
  near(lost(d.m[0]), first * 1.5, 'the repeat')
  const crown = arena(mythicWorn('m_stormcrown', 'helm')), bare = arena()
  crown.j.storm = bare.j.storm = 100
  cast(crown, 'storm'); cast(bare, 'storm')
  near(crown.c.shield, bare.c.shield * 2, 'twice as long')
  const set = D.SETS[0], piece = D.BASES.find((b) => b.slot === 'helm')
  const eq = { helm: { uid: 's', baseId: piece.id, ilvl: 30, rarity: 'set', setId: set.id, affixes: [] } }
  const ring = D.UNIQUE_BY_ID.m_firstcanoe
  const worn = { ...eq, ring1: { uid: 'r1', baseId: ring.baseId, ilvl: 60, rarity: 'unique', uniqueId: ring.id, affixes: [] } }
  const plain = I.computeStats(eq), one = I.computeStats(worn), two = I.computeStats({ ...worn, ring2: { ...worn.ring1, uid: 'r2' } })
  const bonus = set.twoPiece[0]
  const gained = (a) => a.stats[bonus.stat] - (a.sources[bonus.stat] ?? []).filter((x) => !x.label.startsWith(set.name)).reduce((n, x) => n + x.value, 0)
  assert.ok(gained(one) > gained(plain), `two-piece bonus with one piece and the ring: ${gained(one)} vs ${gained(plain)}`)
  assert.equal(gained(two), gained(one), 'two rings count once')
})

// ---------- War Cache, first-run script (spec 4.4, 8) ----------
const slay = (d, name, boss, mode = 'quest') => {
  const m = d.c.mobs[0]
  Object.assign(m, { name, boss, hp: 1, loot: undefined })
  d.c.mode = mode
  d.c.hit(m, 1e9, 0, 0, false)
}
const fresh = () => arena((j) => { j.level = 3; j.firstRun = []; j.cache = []; j.equipped = {} }, [[2, 0], [3, 1], [4, 2], [5, 3], [6, 4]])
check('War Cache bosses are campaign fights; the Prologue boss leaves three legendaries of three slots at item level 6', () => {
  const names = new Set(campaign.flatMap((m) => m.steps.filter((b) => b.kind === 'fight').map((b) => b.enemy)))
  for (const n of ['Captain Vela', 'The Ash Warden', 'The Salt Baron', 'Captain Ibarra', 'Governor Valderrama']) assert.ok(names.has(n), `${n} is fought`)
  const d = fresh()
  d.c.al = 3
  d.c.rng = seeded(5)
  slay(d, 'Captain Vela', true)
  assert.equal(d.j.cache.length, 3)
  assert.ok(d.j.cache.every((c) => c.rarity === 'legendary' && c.ilvl === 6), JSON.stringify(d.j.cache.map((c) => [c.rarity, c.ilvl])))
  assert.equal(new Set(d.j.cache.map((c) => D.BASE_BY_ID[c.baseId].slot)).size, 3)
  const stones = d.j.inventory.tidestone ?? 0, pick = d.j.cache[1]
  ok(I.claimCache(d.j, 1), 'claim')
  assert.equal(d.j.cache.length, 0)
  assert.ok(d.j.stash.some((x) => x.uid === pick.uid))
  assert.equal(d.j.inventory.tidestone - stones, 2 * I.SALVAGE_TIDESTONES.legendary)
  no(I.claimCache(d.j, 0), 'nothing left')
  const skirmish = fresh()
  slay(skirmish, 'Captain Vela', true, 'duel')
  assert.equal(skirmish.j.cache.length, 0, 'no cache outside the story and the trials')
})
check('a waiting War Cache queue never grows past what a save may hold', () => {
  const d = fresh()
  d.c.rng = seeded(6)
  d.j.cache = Array.from({ length: I.CACHE_MAX - 1 }, (_, k) => ({ uid: `c${k}`, baseId: 'h_cap', ilvl: 1, rarity: 'normal', affixes: [] }))
  slay(d, 'The Ash Warden', true)
  assert.equal(d.j.cache.length, I.CACHE_MAX)
  assert.ok(J.validJourney(Object.assign(J.fresh(), { cache: d.j.cache })))
})
check('first 30 minutes, once: the first elite drops a rare weapon and an Etching; the first three drops are magic or better', () => {
  const d = fresh()
  d.c.rng = seeded(11)
  slay(d, 'Halberdier', false)
  const [first] = d.s.groundItems
  assert.equal(first.item.rarity, 'rare')
  assert.equal(D.BASE_BY_ID[first.item.baseId].slot, 'weapon')
  assert.equal(d.j.inventory.orb_transmute, 1)
  for (let n = 0; d.s.groundItems.length < 3 && n < 60; n++) { d.c.mobs = [{ ...d.m[1], hp: 1 }]; slay(d, 'Raider', false) }
  assert.ok(d.s.groundItems.length >= 3)
  assert.ok(d.s.groundItems.slice(0, 3).every((g) => g.item.rarity !== 'normal'))
  for (const f of ['fr_elite', 'fr_orb', 'fr_drop1', 'fr_drop2', 'fr_drops3']) assert.ok(d.j.firstRun.includes(f), f)
  const orbs = d.j.inventory.orb_transmute
  d.c.mobs = [{ ...d.m[2], hp: 1 }]
  d.c.rng = () => 0.999
  slay(d, 'Halberdier', false)
  assert.equal(d.j.inventory.orb_transmute, orbs, 'the script runs once')
})

// ---------- trader (spec 4.4) ----------
check('trader: rare at most, the same rack for the same save and restock count, a bought item counts as crafted and moves no pity', () => {
  const j = holder(30)
  j.weapon = 1
  const a = I.vendorRack(j, 0), b = I.vendorRack(j, 0), c = I.vendorRack(j, 1)
  const key = (r) => JSON.stringify(r.map((x) => [x.baseId, x.rarity, x.ilvl, x.affixes]))
  assert.equal(key(a), key(b))
  assert.notEqual(key(a), key(c))
  for (let n = 0; n < 200; n++)
    for (const item of I.vendorRack(j, n)) {
      assert.ok(['normal', 'magic', 'rare'].includes(item.rarity), item.rarity)
      assert.ok(item.ilvl >= 30 && item.ilvl <= 33 && item.cx.n === 1)
      assert.ok(I.itemOk(item), JSON.stringify(item))
    }
  const pity = JSON.stringify(j.pity), price = I.rackPrice(a[0]), gold = j.gold
  ok(I.buyRack(j, 0), 'buy')
  assert.equal(gold - j.gold, price)
  no(I.buyRack(j, 0), 'sold')
  assert.equal(JSON.stringify(j.pity), pity)
  const sold = I.salvageItem(j, j.stash.at(-1).uid)
  assert.ok(sold.ok !== false)
  const cost = I.restockCost(j)
  ok(I.restockVendor(j), 'restock')
  assert.ok(I.restockCost(j) > cost)
})
check('trader War Cache: three elite-row cards, no Mythic, one at a time, dearer each time', () => {
  const j = holder(60)
  j.weapon = 1
  j.gold = 1e9
  const rng = seeded(3)
  let price = 0
  for (let n = 0; n < 300; n++) {
    j.vendor.caches = n % 3
    const now = I.cachePrice(j)
    if (n % 3) assert.ok(now > price)
    price = now
    ok(I.buyCache(j, rng), 'cache')
    assert.equal(j.cache.length, 3)
    assert.ok(j.cache.every((x) => x.cx.n === 1 && !D.UNIQUE_BY_ID[x.uniqueId]?.mythic))
    no(I.buyCache(j, rng), 'open the waiting one first')
    j.cache = []
  }
})

// ---------- save migration (spec 10) ----------
// A 0.23 save: a 0.24 one with every 0.24 journey field removed
const old23 = (level) => {
  const j = J.fresh()
  j.level = level
  j.tidePath.push(0, 1)
  j.stones = 4
  j.equipped = { weapon: { uid: 'w1', baseId: 'w_macana', ilvl: 25, rarity: 'normal', affixes: [] } }
  j.stash = [{ uid: 'u1', baseId: D.UNIQUE_BY_ID.feintmaster_sabre.baseId, ilvl: 20, rarity: 'unique', uniqueId: 'feintmaster_sabre', affixes: [] }]
  for (const k of ['currents', 'seats', 'firstRun', 'armoryRev', 'cache', 'vendor', 'foundUniques']) delete j[k]
  return JSON.parse(JSON.stringify(j))
}
const load = (raw) => J.normalizeSlot(JSON.parse(JSON.stringify(raw)))
check('a 0.23 save loads: valid, nothing quarantined, sunstone path kept, points derived from level, owned uniques remembered', () => {
  const raw = old23(26), j = load(raw)
  assert.ok(J.validJourney(j))
  assert.equal(j.armoryRev, 2)
  assert.deepEqual([j.currents, j.seats, j.cache, j.vendor], [[], {}, [], { restocks: 0, caches: 0, taken: [] }])
  assert.deepEqual([j.tidePath, j.stones], [[0, 1], 4])
  assert.equal(K.pathPointsLeft(j), 25)
  assert.equal(I.attrPointsTotal(26) - Object.values(j.attrs).reduce((a, b) => a + b, 0), 30)
  assert.deepEqual(j.foundUniques, ['feintmaster_sabre'])
  assert.deepEqual(j.equipped.weapon, raw.equipped.weapon, 'items are not rewritten')
  assert.deepEqual(j.quarantinedItems, [])
  assert.deepEqual(load(j), j, 'loading twice changes nothing')
})
check('a character past level 1 skips the script and is owed one weapon at the next boss; a level 1 save keeps the script', () => {
  assert.deepEqual(load(old23(1)).firstRun, [])
  const j = load(old23(30))
  assert.deepEqual(j.firstRun, [...I.FIRST_RUN_FLAGS, 'mig_weapon'])
  const d = arena((x) => { x.firstRun = [...j.firstRun]; x.weapon = 1 })
  d.c.al = 30
  d.c.rng = seeded(9)
  slay(d, 'Captain Vela', true, 'duel')
  const weapons = d.s.groundItems.filter((g) => D.BASE_BY_ID[g.item.baseId].slot === 'weapon' && g.item.ilvl === 33)
  assert.ok(weapons.length >= 1, 'the owed weapon')
  assert.ok(!d.j.firstRun.includes('mig_weapon'))
})
check('bad 0.24 fields are refused by validJourney and repaired on load without losing the rest', () => {
  const bad = {
    currents: [[3], [17, 17], [64], 'x'],
    seats: [{ call: { v: 3, own: [], sup: [null, null] } }, { call: { v: 0, own: [], sup: ['nope', null] } }, []],
    firstRun: [['fr_nope'], {}],
    vendor: [{ restocks: -1, caches: 0, taken: [] }, null],
    cache: [[{ uid: 'x' }], {}],
  }
  for (const [field, values] of Object.entries(bad))
    for (const v of values) {
      const j = J.fresh()
      j[field] = v
      assert.equal(J.validJourney(j), false, `${field} ${JSON.stringify(v)}`)
      j.stones = 7
      const got = load(j)
      assert.ok(J.validJourney(got), `${field} ${JSON.stringify(v)} repaired`)
      assert.equal(got.stones, 7)
    }
})

console.log(`skills-check: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)

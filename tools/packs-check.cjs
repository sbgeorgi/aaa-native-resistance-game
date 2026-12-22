// 0.25 roaming packs: where they stand, how they wake, notice you, fight, go home and come back, what each affix and signature move
// does, and what a named unique leaves behind, all on the real Simulation without WebGL. Exits non-zero on the first broken rule.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate, SPECIES } = require('../src/game/bestiary.ts')
const { expedition, fresh, validJourney, maxHp } = require('../src/game/journey.ts')
const { defaults, enemies, weapons } = require('../src/game/catalog.ts')
const { islands, dist, ground, place, step, angle } = require('../src/game/world.ts')
const { landBand } = require('../src/game/patrols.ts')
const { wildSites } = require('../src/game/wilds.ts')
const { AFFIXES, UNIQUES, affixCount, hostOf, idlePlates, packSpots, plate, threat } = require('../src/game/packs.ts')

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
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const settings = () => ({ ...defaults, binds: { ...defaults.binds } })
const tick = (s, seconds, each) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) { s.update(1 / 60); s.input.clean(); each?.() } }
function roam(site, level = 1, seed = 5) {
  const s = new Simulation(expedition(settings(), site, false, { ...fresh(settings()), level }), new TestInput(), () => {})
  s.paused = false
  s.packs.rng = seeded(seed)
  s.combat.rng = seeded(seed + 1)
  s.j.hp = maxHp(s.j)
  return s
}
const put = (s, p) => { s.j.x = p.x; s.j.z = p.z; s.y = Math.max(0, ground(p)) }
// Stands off a spot, out of its sight, until its pack is awake; it keeps to its spot, so a rule is read off a pack that stands still
function wakeAt(s, spot, off = 40) {
  put(s, spot)
  tick(s, 1 / 60)
  const at = [...Array(24).keys()].map((k) => step(spot, (k / 24) * Math.PI * 2, off)).find((q) => ground(q) > 0.6) ?? step(spot, 0, off)
  put(s, at)
  tick(s, 1)
  const p = s.packs.list.find((p) => p.spot.id === spot.id)
  p.leg = Infinity
  return p
}
// A fight against one foe of a rank, a step away, with the player unable to die
function duel(rank, affixes, { level = 12, name = 'Raider', unique, followers = 0, off = 1.6 } = {}) {
  const s = roam(unique?.site ?? 0, level), c = s.combat, at = place(unique?.site ?? 0, 0, 40)
  s.packs.update(false, false, 0)
  s.packs.update = () => {}
  put(s, at)
  const foes = [name, ...Array(followers).fill('Raider')].map((n, k) => c.foe(n, k, step(at, 0.4 + k, off + k), level, k ? undefined : unique?.hp))
  foes.forEach((m, k) => (k ? c.promote(m, level) : c.promote(m, level, rank ?? undefined, affixes, unique)))
  ok(c.engage(foes, at, name), 'the pack engages')
  return { s, c, m: foes[0], foes, at }
}

// ---- 1. Placement and level bands: every island, every Tide tier ----
let total = 0
for (const a of islands) ok(wildSites(a.id).length > 0 === a.id < 26, `${a.name} ${a.id}: mains and islets hold wild sites (0.26), bare skerries none`)
for (let site = 0; site < 8; site++) {
  const list = packSpots(site), a = islands[site], [lo, hi] = landBand(0, site, 0), wild = wildSites(site)
  total += list.length
  ok(list === packSpots(site), `${a.name}: memoized`)
  // 0.26: about 90 on an island 3.4 times the size of 0.25's, which held 14 to 26
  ok(list.length >= 80 && list.length <= 90, `${a.name}: ${list.length} packs`)
  ok(new Set(list.map((p) => p.id)).size === list.length, `${a.name}: ids differ`)
  for (const p of list) {
    ok(ground(p, a) >= 0.9 && ground(p, a) <= a.peak * 0.84, `${p.id}: on dry ground under the summit`)
    ok(wild.every((w) => dist(w, p) >= (w.kind === 'hamlet' ? 28 : 26)), `${p.id}: clear of the wild sites and hamlets (0.26 density: hamlets 28 m, 36 left a quiet ring)`)
    ok(list.every((q) => q === p || dist(p, q) >= 26), `${p.id}: 26 m from the next pack (0.25: 30)`)
    ok(p.unique ? p.level === hi + 1 : p.level >= lo && p.level <= hi, `${p.id}: level ${p.level} in ${lo}-${hi}`)
  }
  ok(list.filter((p) => p.unique).length === 1, `${a.name}: one lair`)
  ok(new Set(list.map((p) => p.level)).size >= 4, `${a.name}: the level climbs across the island`)
  if (site) ok(lo > landBand(0, site - 1, 0)[0] && hi > landBand(0, site - 1, 0)[1], `${a.name}: harder than ${islands[site - 1].name}`)
  for (const tier of [0, 1, 2, 3]) for (let d = 0; d < 10; d++) { const [a0, b0] = landBand(tier, site, d); ok(a0 <= b0 && b0 < 70, `${a.name}: tier ${tier} depth ${d} band ${a0}-${b0} climbs`) }
  for (const tier of [1, 2, 3]) ok(landBand(tier, site, 0)[0] > landBand(tier - 1, site, 0)[0], `${a.name}: tier ${tier} is above tier ${tier - 1}`)
}
for (const a of islands.slice(8)) {
  const list = packSpots(a.id), [lo, hi] = landBand(0, hostOf(a.id), 0)
  ok(a.id < 26 ? list.length >= 10 && list.length <= 16 : !list.length, `${a.name} ${a.id}: ${list.length} packs`)
  ok(list.every((p) => p.level >= lo && p.level <= hi && ground(p, a) >= 0.9), `${a.name} ${a.id}: levels of the island next to it, on dry ground`)
}
ok(landBand(0, 0, 0)[0] === 1, 'Aroa starts at level 1')
ok(threat(1, 20) === 'grey' && threat(15, 20) === 'green' && threat(20, 20) === 'even' && threat(24, 20) === 'orange' && threat(30, 20) === 'red', 'the five threat colours')

// ---- 2. The director: budget, hidden arrival, sleep, the creature gate ----
for (const [cap, foes] of [[8, 24], [4, 12]] /* desktop, phone; 0.25 had 14 and 8 */) for (const site of [0, 3, 7]) {
  const s = roam(site, 60), list = packSpots(site)
  s.packs.light = cap === 4
  s.crouch = true
  let most = 0, awake = 0
  for (const spot of list) {
    const seen = new Set(s.packs.nearby)
    put(s, spot)
    s.packs.update(true, false, 0.3)
    for (const p of s.packs.nearby) if (!seen.has(p)) ok(dist(p.spot, s.j) >= 34, `${p.spot.id}: appears no nearer than 34 m`)
    most = Math.max(most, s.packs.idle.length)
    awake += s.packs.nearby.length
  }
  ok(most <= foes, `${islands[site].name} cap ${cap}: ${most} live foes, budget ${foes}`)
  ok(awake / list.length >= (cap === 8 ? 2 : 1), `${islands[site].name} cap ${cap}: ${(awake / list.length).toFixed(1)} packs awake on average`)
  s.packs.update(false, false, 0.3)
  ok(!s.packs.idle.length && !s.packs.nearby.length, 'at sea or below nothing is awake')
}
{
  const s = roam(2, 8), held = creatureGate.check
  creatureGate.check = (names) => (names.some((n) => SPECIES[n]?.creature) ? 'failed' : 'ready')
  for (const spot of packSpots(2)) { put(s, spot); s.packs.update(true, false, 0.3) }
  ok(s.packs.list.every((p) => p.foes.every((m) => !SPECIES[m.name]?.creature)), 'a pack whose model failed to load never appears')
  creatureGate.check = held
}
// Every island has all four kinds of pack
for (let site = 0; site < 8; site++) {
  const s = roam(site, 60), seen = new Set()
  for (const spot of packSpots(site)) {
    const p = wakeAt(s, spot)
    seen.add(p.rank ?? 'common')
    if (p.rank === 'leader') {
      ok(p.foes.length >= 3 && p.foes[0].rank === 'leader' && p.foes.slice(1).every((m) => !m.rank), `${spot.id}: one leader and its followers`)
      ok(p.foes[0].traits.length === Math.min(affixCount(spot.level), Object.values(AFFIXES).filter((x) => x.min <= spot.level).length), `${spot.id}: affixes by level`)
    }
    if (p.rank === 'champion') ok(p.foes.every((m) => m.rank === 'champion' && m.traits[0] === p.foes[0].traits[0]), `${spot.id}: champions share one affix`)
    for (const m of p.foes) for (const id of m.traits ?? []) if (!p.unique) ok(AFFIXES[id].min <= spot.level, `${spot.id}: ${id} from level ${AFFIXES[id].min}`)
    for (const m of p.foes) ok(m.name in enemies, `${m.name} has a stat row`)
  }
  for (const kind of ['common', 'champion', 'leader', 'unique']) ok(seen.has(kind), `${islands[site].name} has a ${kind} pack`)
}

// ---- 3. Notice, ambush, fight, leash, respawn ----
// An ordinary pack: no swarm, no leader, nothing that lies in wait
const plain = packSpots(0).find((q) => {
  if (q.unique || q.level < 3) return false
  const p = wakeAt(roam(0, 3), q)
  return !p.rank && p.foes.length >= 2 && !p.foes.some((m) => SPECIES[m.name]?.swarm || SPECIES[m.name]?.lurks)
})
{
  const s = roam(0, 3), p = wakeAt(s, plain)
  ok(p.state === 'idle' && p.foes.length >= 2 && !s.combat.mobs.length, 'an unaware pack idles outside the fight list')
  ok(idlePlates(s).length === 0, 'no nameplate from 40 m')
  put(s, step(plain, 0, 20))
  tick(s, 0.05)
  if (s.packs.sight(p) < 14) ok(!s.combat.mobs.length, '20 m away they have not noticed')
  const plates = idlePlates(s)
  ok(plates.some((v) => v.plate.level === plain.level && v.plate.name.includes('+')), 'a plate shows level and count')
  put(s, step(plain, 0, 8))
  tick(s, 0.1)
  ok(p.state === 'alert' && !s.combat.mobs.length, 'they square up first')
  tick(s, 1)
  ok(p.state === 'fight' && s.combat.pack && s.combat.live.length >= p.foes.length, 'then they fight')
  ok(!s.j.fights || !Object.keys(s.j.fights).length, 'a pack fight leaves no record in the save')
  s.combat.hit(p.foes[0], 5, 0, 0, true)
  ok(p.foes[0].hp < p.foes[0].max, 'hurt')
  put(s, step(plain, 0, 80))
  for (let i = 0; i < 6; i++) { tick(s, 1 / 60); ok(p.state === 'asleep' || p.foes.every((m) => s.combat.mobs.includes(m) || s.packs.idle.includes(m)), 'no frame loses them') }
  tick(s, 0.1)
  ok(!s.combat.mobs.length && (p.state !== 'fight'), 'past the leash they give up')
  ok(p.foes.every((m) => m.hp === m.max), 'and heal')
  const again = wakeAt(s, plain)
  put(s, step(plain, 0, 8))
  tick(s, 1)
  ok(again.state === 'fight', 'they can be fought again')
  const xp = s.j.xp + s.j.level * 1e6, count = again.foes.length
  for (const m of [...again.foes]) s.combat.hit(m, 1e6, 0, 0, true)
  tick(s, 0.2)
  ok(s.j.xp + s.j.level * 1e6 > xp && count > 0, 'kills pay XP')
  ok(again.state === 'asleep' && again.until > s.time + 230 && again.until < s.time + 300 && again.gen === 1, 'a beaten pack is gone for a while')
  put(s, step(plain, 0, 62)) // 0.26: it fills only with you more than 60 m off
  s.time = again.until - 1; s.packs.update(true, false, 0.3)
  ok(again.state === 'asleep', 'not before its time')
  s.time = again.until + 1; s.packs.update(true, false, 0.3); s.packs.update(true, false, 0.3)
  ok(again.state === 'idle', 'then the spot is filled again')
}
{
  const s = roam(0, 3), p = wakeAt(s, plain)
  s.input.keys.add('crouch')
  put(s, step(p.foes[0], angle(p.foes[0], plain) + Math.PI, 3))
  s.crouch = true
  s.packs.update(true, true, 1 / 60)
  s.facing = angle(s.j, p.foes[0])
  s.combat.action(false, false, true, 'top')
  ok(p.state === 'fight' && p.foes.every((m) => m.stun > 0.8), 'a blow on a pack that has not seen you is an ambush')
  ok(p.foes.some((m) => m.hp < m.max), 'and it lands')
}
// The bow and a gift rouse a pack that has not seen you, too
for (const how of ['bow', 'gift']) {
  const s = roam(0, 3), p = wakeAt(s, plain)
  s.crouch = true
  put(s, step(p.foes[0], angle(plain, p.foes[0]), 11))
  s.packs.update(true, true, 1 / 60)
  ok(p.state === 'idle', 'unseen at 11 m, crouched')
  s.facing = angle(s.j, p.foes[0])
  if (how === 'bow') { s.j.weapon = weapons.findIndex((w) => w.reach === 72); s.combat.action(false, false, true, 'top') } else s.combat.power('sunburst', true)
  ok(p.state === 'fight' && p.foes.some((m) => m.hp < m.max), `the ${how} starts the fight and hurts`)
}
{
  // Past its ground a pack goes home: no start-and-leash loop, no vanishing beside you, and the dead stay dead
  const s = roam(0, 3), p = wakeAt(s, plain)
  put(s, step(plain, 0, 8)); tick(s, 1)
  ok(p.state === 'fight', 'they fight')
  s.combat.hit(p.foes[0], 1e7, 0, 0, true)
  const left = p.foes.filter((m) => m.hp > 0)
  put(s, step(plain, 0, 76)); left.forEach((m, k) => Object.assign(m, step(s.j, k, 5)))
  let starts = 0, was = true
  tick(s, 5, () => {
    const on = s.combat.mobs.length > 0
    if (on && !was) starts++
    was = on
    ok(p.state !== 'asleep' || left.every((m) => dist(m, s.j) > 30), 'they do not vanish beside you')
  })
  ok(!starts && !was, 'one leash, not a loop')
  put(s, step(plain, 0, 250)); s.packs.update(true, false, 0.3)
  ok(p.state === 'asleep' && p.until > s.time + 90, 'a pack that lost one is gone for its time')
}
{
  // Out at sea a pack with no shooter gives up and heals; it is no free shooting stand
  const s = roam(0, 3), p = wakeAt(s, plain)
  put(s, step(plain, 0, 6)); tick(s, 1)
  s.combat.hit(p.foes[0], 5, 0, 0, true)
  const swim = (off) => { for (let i = 0; i < 6 * 60; i++) { p.foes.forEach((m, k) => Object.assign(m, step(s.j, k, off))); s.swimming = true; s.combat.update(1 / 60); s.j.hp = maxHp(s.j) } }
  swim(2)
  ok(s.combat.mobs.length, 'a foe that can bite you in the water fights on')
  swim(30)
  ok(!s.combat.mobs.length && p.foes.every((m) => m.hp === m.max), 'they do not stand there to be shot from the water')
  p.foes[0].stun = p.foes[0].staggered = 2.1
  s.swimming = false; put(s, step(plain, 0, 45))
  for (let i = 0; i < 180; i++) s.packs.update(true, false, 1 / 60)
  ok(!p.foes[0].stun && !p.foes[0].staggered, 'a stun wears off outside the fight')
}
{
  // A second pack fights on its own ground, however far the first one's is
  const s = roam(0, 3), list = packSpots(0).filter((q) => !q.unique)
  const [a, b] = list.flatMap((x) => list.map((y) => [x, y])).find(([x, y]) => dist(x, y) > 80), q = wakeAt(s, b)
  put(s, step(b, 0, 6)); tick(s, 1)
  s.combat.at = { x: a.x, z: a.z }
  tick(s, 0.2)
  ok(q.state === 'fight' && s.combat.mobs.length, 'the fight holds on the ground of the pack in it')
}
{
  // A hamlet is safe ground, and a pack never joins a site or patrol fight
  const s = roam(0, 3), p = wakeAt(s, plain)
  s.combat.start('Raider', 1, step(plain, 0, 9), 'optional', 'x', 2)
  put(s, step(plain, 0, 8))
  tick(s, 0.8)
  ok(p.state !== 'fight' && !s.combat.pack, 'packs stay out of other fights')
}

// ---- 4. Levels: XP and drops ----
{
  const gain = (mine, level) => { const { s, c, m } = duel(null, [], { level }); s.j.level = mine; s.j.xp = 0; const from = s.j.level; c.hit(m, 1e7, 0, 0, true); return s.j.xp + (s.j.level - from) * 1e6 }
  ok(gain(20, 23) > gain(20, 20), 'a foe above you pays more')
  ok(gain(30, 8) < gain(30, 30) * 0.4, 'a foe far beneath you pays little')
  const paid = (rank) => { const { s, c, m } = duel(rank, [], { level: 12 }); s.j.level = 30; s.j.xp = 0; c.hit(m, 1e7, 0, 0, true); return s.j.xp }
  // A patrol or site foe (no level of its own) at your level pays in full, whatever island you call home
  const patrol = (home) => { const s = roam(7, 18); s.j.home = home; s.j.xp = 0; s.combat.start('Raider', 1, step(s.j, 0, 4), 'optional', 'x', 18); s.combat.hit(s.combat.mobs[0], 1e7, 0, 0, true); return s.j.xp }
  ok(patrol(0) > 0 && patrol(0) === patrol(7), 'a patrol foe pays by its own level, not by your home island')
  ok(paid('leader') > paid('champion') && paid('champion') > paid(null), 'a rank pays more')
  const { s, c, m } = duel('leader', [], { level: 17 })
  const seen = []
  for (let i = 0; i < 40; i++) c.drop(m, 'elite', 0)
  for (const g of s.groundItems) seen.push(g.item.ilvl)
  ok(seen.length && seen.every((v) => v === 19), 'drops carry the level of the foe, +2 for an elite')
}

// ---- 5. Each affix changes the fight ----
{
  const swing = (affixes, prep, opts) => { const d = duel('leader', affixes, opts); d.s.j.hp = maxHp(d.s.j); prep?.(d); return d }
  let d = swing(['ironhide']), e = swing([])
  d.c.hit(d.m, 40, 1, 0); e.c.hit(e.m, 40, 1, 0)
  ok(d.m.max - d.m.hp < (e.m.max - e.m.hp) * 0.6, 'Ironhide halves a light strike')
  d = swing(['ironhide']); e = swing([])
  d.c.hit(d.m, 40, 6, 0); e.c.hit(e.m, 40, 6, 0)
  ok(d.m.hp === e.m.hp, 'and not a heavy one')
  const hp = (x) => x.s.j.hp
  d = swing(['thorns']); d.m.yaw = angle(d.m, d.s.j); let was = hp(d)
  d.c.hit(d.m, 20, 1, 0); ok(hp(d) < was, 'Thorned cuts back from the front')
  d = swing(['thorns']); d.m.yaw = angle(d.m, d.s.j) + Math.PI; was = hp(d)
  d.c.hit(d.m, 20, 1, 0); ok(hp(d) >= was, 'and not from behind')
  d = swing(['thorns']); d.s.j.hp = 2; d.m.yaw = angle(d.m, d.s.j)
  d.c.hit(d.m, 20, 1, 0); ok(hp(d) >= 1, 'and never kills')
  d = swing(['leech']); d.m.hp = d.m.max / 2; d.c.safe = 0
  d.c.damage(5, d.m); ok(d.m.hp > d.m.max / 2, 'Bloodfed heals on a hit')
  d = swing(['leech']); d.c.safe = 0; d.m.hp = 0; d.c.damage(5, d.m); ok(d.m.hp === 0, 'but the dead stay dead when their last shot lands')
  d = swing(['draining']); d.c.safe = 0; const st = d.s.j.stamina
  d.c.damage(5, d.m); ok(d.s.j.stamina < st - 15, 'Draining takes stamina')
  d = swing(['swift']); e = swing([])
  ok(d.c.aura(d.m) > e.c.aura(e.m), 'Swift strikes faster')
  d = swing(['volatile'])
  d.c.hit(d.m, 1e7, 0, 0, true)
  ok(d.c.hazards.length === 1 && d.c.hazards[0].left > 1, 'Volatile marks a burst where it died')
  d.c.safe = 0; put(d.s, d.c.hazards[0]); was = hp(d)
  tick(d.s, 1.6); ok(hp(d) < was && !d.c.hazards.length, 'which hurts whoever stays')
  d = swing(['volatile']); d.c.hit(d.m, 1e7, 0, 0, true); put(d.s, step(d.c.hazards[0], 1, 6)); d.c.safe = 0; was = hp(d)
  tick(d.s, 1.6); ok(hp(d) >= was, 'and not whoever leaves')
  for (const id of ['firebrand', 'stormcaller']) {
    d = swing([id])
    let marked = 0
    tick(d.s, 5, () => { d.s.j.hp = maxHp(d.s.j); marked = Math.max(marked, d.c.hazards.length) })
    ok(marked >= 1, `${AFFIXES[id].name} marks the ground first`)
  }
  d = duel('leader', ['warlord'], { followers: 2 })
  const f = d.foes[1], full = f.hp
  ok(d.c.aura(f) >= 1.25 && d.c.aura(d.m) === 1, 'a Warlord drives its followers, not itself')
  d.c.hit(f, 20, 0, 0, true); const less = full - f.hp
  d.c.hit(d.m, 1e7, 0, 0, true); const mid = f.hp
  d.c.hit(f, 20, 0, 0, true)
  ok(mid - f.hp > less * 1.2 && d.c.aura(f) === 1, 'and that ends with it')
  ok(plate(d.s, f).level === 12 && !plate(d.s, f).tags, 'a follower shows its level alone')
}

// ---- 6. Named uniques ----
ok(UNIQUES.length === 16 && new Set(UNIQUES.map((q) => q.id)).size === 16, 'sixteen uniques')
for (let site = 0; site < 8; site++) ok(UNIQUES.filter((q) => q.site === site && q.lair).length === 1 && UNIQUES.filter((q) => q.site === site && !q.lair).length === 1, `${islands[site].name}: a lair and a rover`)
for (const q of UNIQUES) {
  ok(q.base in enemies && (!q.adds || q.adds in enemies), `${q.name}: a known body`)
  ok(!q.moves.includes('call') || q.adds, `${q.name}: a caller has a crew`)
  const { s, c, m } = duel('unique', q.affix ? [q.affix] : [], { level: landBand(0, q.site, 0)[1] + 1, name: q.base, unique: q, off: 5 })
  let marks = 0, dashes = 0, most = 0, jump = 0, prev = { x: m.x, z: m.z }
  tick(s, 21, () => {
    s.j.hp = maxHp(s.j); c.safe = 0
    if (dist(s.j, m) > 12) put(s, step(m, 0, 5))
    marks = Math.max(marks, c.hazards.filter((h) => h.by === q.name).length)
    if (m.dash) dashes++
    jump = Math.max(jump, dist(prev, m)); prev = { x: m.x, z: m.z }
    most = Math.max(most, c.live.length)
  })
  if (q.moves.some((v) => v === 'slam' || v === 'barrage')) ok(marks > 0, `${q.name}: marks its blast before it lands`)
  if (q.moves.includes('charge')) ok(dashes > 0, `${q.name}: charges`)
  if (q.moves.includes('vanish')) ok(jump > 1, `${q.name}: vanishes and strikes from behind`)
  if (q.adds) {
    m.stun = m.root = m.wind = 0; m.dash = undefined; m.hp = m.max * 0.5
    tick(s, 3, () => { s.j.hp = maxHp(s.j) })
    ok(c.live.length > 1 && c.live.length <= 14, `${q.name}: calls its crew (${c.live.length} live)`)
  }
  const ground0 = s.groundItems.length
  c.hit(m, 1e8, 0, 0, true)
  ok(s.groundItems.length - ground0 >= 2, `${q.name}: leaves two pieces`)
  ok(s.groundItems.slice(ground0).some((g) => g.item.rarity !== 'normal' && g.item.rarity !== 'magic'), `${q.name}: one of them rare or better`)
}
{
  // The lair on the real map: found, fought, recorded, carried home, not back for ten minutes
  const s = roam(0, 9), lair = packSpots(0).at(-1), p = wakeAt(s, lair), q = lair.unique
  ok(p.unique === q && p.foes.length === 1 && p.foes[0].title === q.name && p.foes[0].size === q.scale && p.foes[0].tint === q.tint, 'the lair holds its own')
  put(s, step(lair, 0, 8)); tick(s, 1)
  ok(p.state === 'fight', 'and it fights')
  s.combat.hit(p.foes[0], 1e8, 0, 0, true)
  ok(s.j.slain[q.id] === 1, 'the kill is written down with the blow, not when its crew is gone')
  for (let i = 0; i < 6; i++) { for (const m of [...s.combat.live]) s.combat.hit(m, 1e8, 0, 0, true); tick(s, 0.2) }
  ok(s.j.slain[q.id] === 1, 'once')
  ok(p.until >= s.time + 590, 'a lair stays empty for ten minutes')
}
{
  let rovers = 0, rolls = 0
  for (let seed = 1; seed <= 60; seed++) {
    const s = roam(0, 60, seed * 7919)
    for (const spot of packSpots(0)) { put(s, step(spot, 0, 40)); s.packs.update(true, false, 0.3) }
    const n = s.packs.list.filter((p) => p.unique && !p.spot.unique).length
    ok(n <= 1, 'never two rovers at once')
    rovers += n; rolls++
  }
  ok(rovers > 0.3 * rolls && rovers < 0.95 * rolls, `a rover walks ${rovers} of ${rolls} runs`)
}

// ---- 7. Saves and the story ----
{
  const old = JSON.parse(JSON.stringify(fresh(settings())))
  delete old.slain
  ok(validJourney(old) && old.slain && Object.keys(old.slain).length === 0, 'a 0.24 save loads with an empty record')
  const j = JSON.parse(JSON.stringify(fresh(settings())))
  j.slain = { splittusk: 2 }
  ok(validJourney(j), 'a record is valid')
  { const { s, c, m } = duel(null, []); s.j.gold = 999999; c.hit(m, 1e7, 0, 0, true); ok(s.j.gold === 1000000 && validJourney({ ...j, gold: s.j.gold }) && !validJourney({ ...j, gold: 1000001 }), 'a kill never takes the purse past what a save may hold') }
  for (const bad of [{ splittusk: -1 }, { splittusk: 1.5 }, [], null, 'x']) ok(!validJourney({ ...j, slain: bad }), `refuses ${JSON.stringify(bad)}`)
  const s = new Simulation(fresh(settings()), new TestInput(), () => {})
  s.paused = false
  tick(s, 3)
  ok(s.living && s.packs.list.length >= 80, 'the living world is awake in the campaign too (0.25 kept it to free roam)')
  s.combat.start('Raider', 3, step(s.j, 0, 4), 'quest')
  ok(!s.combat.pack && s.combat.mobs.every((m) => m.level === undefined && !m.rank) && plate(s, s.combat.mobs[0]).level === s.combat.al, 'a story fight has no ranks; its plates show the level of the fight (0.26: one world)')
}
// ---- 9. 0.26: called groups, swarms, crowds and packs that come to you ----
const kill = (s, foes) => { for (const m of [...foes]) if (m.hp > 0) s.combat.hit(m, 1e8, 0, 0, true) }
{
  const s = roam(0, 6), at = place(0, 0, 160), P = s.packs
  put(s, at); tick(s, 0.5)
  ok(P.alive(99) === 0 && P.whereabouts(99) === null && P.dismiss(99) === undefined, 'an unknown group is nobody')
  ok(P.summon(at, ['No such foe']) === 0, 'an unknown name places nobody')
  const id = P.summon(at, Array(5).fill('Land crab'), { level: 4, goal: step(at, 0, 14) })
  ok(id > 0 && P.alive(id) === 5, 'five crabs answer')
  const mine = P.nearby.find((p) => p.group === id)
  ok(mine.foes.every((m) => dist(m, s.j) >= 12 && m.level === 4), 'none of them nearer than 12 m')
  ok(dist(P.whereabouts(id), s.j) === Math.min(...mine.foes.map((m) => dist(m, s.j))), 'the marker is on the nearest')
  const close = P.summon(step(at, 2, 2), ['Land crab'], { r: 1.5 })
  ok(P.alive(close) === 1 && dist(P.whereabouts(close), s.j) < 6, 'r lets one start at your feet')
  P.dismiss(close)
  ok(P.alive(close) === 0 && P.whereabouts(close) === null, 'a dismissed group is off the map at once')
  tick(s, 1.2); s.j.hp = maxHp(s.j)
  s.combat.safe = 1e9
  tick(s, 8)
  ok(mine.state === 'fight' || dist(mine.foes[0], mine.goal) < 9, 'they fight you or stand at their goal')
  kill(s, mine.foes); tick(s, 0.3)
  ok(P.alive(id) === 0, 'and once dead none is counted')
  const lead = P.summon(step(at, 1, 20), ['Raider', 'Raider'], { rank: 'leader', title: 'Tall Pedro' }), g = P.nearby.find((p) => p.group === lead)
  ok(g.foes[0].rank === 'leader' && g.foes[0].title === 'Tall Pedro' && !g.foes[1].rank, 'a called leader has its name and its crew')
  tick(s, 12)
  ok(g.state === 'fight', 'with no goal they come for you')
  P.dismiss(lead)
  tick(s, 11)
  ok(!P.nearby.includes(g) && !s.combat.mobs.some((m) => g.foes.includes(m)), 'a dismissed group leaves the fight and is gone')
  const left = P.summon(step(s.j, 0, 14), ['Land crab']), kept = P.summon(step(s.j, 1, 20), ['Land crab'], { goal: step(s.j, 1, 20) })
  put(s, step(s.j, 0, 200)); P.update(true, false, 0.3)
  ok(left && !P.alive(left), 'a called group left far behind gives up its room')
  ok(P.alive(kept) === 1, 'one with a goal is its caller\'s to dismiss')
}
{
  const s = roam(3, 20), P = s.packs, spot = packSpots(3)[4]
  put(s, spot); tick(s, 0.5); s.combat.safe = 1e9
  for (let k = 0; k < 8; k++) P.summon(step(spot, k, 30), Array(6).fill('Cave bat'))
  ok(P.idle.length + s.combat.live.length <= 24 + 3 * 8, 'called groups squeeze in, three at least')
  tick(s, 1)
  ok(P.nearby.filter((p) => !p.group).every((p) => p.state === 'fight' || Math.min(...p.foes.map((m) => dist(m, s.j))) <= 34), 'and the far packs give them their room')
  tick(s, 30, () => ok(s.combat.live.length <= 14, 'a brawl holds 14 at the most'))
}
{
  // A third of the spots are swarms of five to eight, near half are ordinary
  const n = { swarm: 0, common: 0, champion: 0, leader: 0, unique: 0 }
  for (let site = 1; site < 8; site++) {
    const s = roam(site, 40)
    for (const spot of packSpots(site)) {
      const p = wakeAt(s, spot), fodder = p.foes.every((m) => SPECIES[m.name]?.swarm)
      n[p.rank ?? (fodder ? 'swarm' : 'common')]++
      if (fodder && !p.rank) ok(p.foes.length >= 5 && p.foes.length <= 8, `${spot.id}: a swarm of ${p.foes.length}`)
    }
  }
  const all = Object.values(n).reduce((a, b) => a + b), part = (k) => n[k] / all
  ok(part('swarm') > 0.28 && part('swarm') < 0.38 && part('common') > 0.38 && part('common') < 0.5 && part('champion') + part('leader') > 0.18, `the mix ${JSON.stringify(n)}`)
}
{
  // Fodder falls in one or two plain swings of a hero of its level with nothing on
  for (const level of [1, 6, 15, 30]) for (const name of ['Land crab', 'Cave bat']) {
    const { s, c, m } = duel(null, [], { level, name })
    let swings = 0
    for (; m.hp > 0 && swings < 9; swings++) { Object.assign(m, step(s.j, s.facing, 1.5)); c.counter = 0; c.strikeDelay = 0; c.action(false, false, true, 'top') }
    ok(swings <= 2, `${name} at ${level} falls in ${swings}`)
    ok(c.impact >= 0.06 && c.bodies.at(-1).fling > 1, `${name}: the blow lands and flings it`)
  }
}
{
  // Two may strike at once when six are on you, one when fewer are, never three
  for (const [n, cap] of [[8, 2], [4, 1]]) {
    const s = roam(0, 12), c = s.combat, at = place(0, 0, 160)
    s.packs.update(false, false, 0); s.packs.update = () => {}
    put(s, at)
    const foes = Array.from({ length: n }, (_, k) => { const m = c.foe('Land crab', k, step(at, k * (6.28 / n), 3), 12); c.promote(m, 12); return m })
    c.engage(foes, at, 'crabs')
    let most = 0
    tick(s, 25, () => { s.j.hp = maxHp(s.j); s.j.x = at.x; s.j.z = at.z; most = Math.max(most, c.live.filter((m) => m.stun <= 0 && (m.wind > 0 || m.dash)).length) })
    ok(most === cap, `${n} foes: ${most} strike at once`)
  }
}
{
  // Open land with nobody about: someone comes within the 14 seconds, out of your reach first
  const s = roam(0, 6), P = s.packs
  put(s, place(0, 0, 160)); s.combat.safe = 1e9
  for (let k = 0; k < 40; k++) tick(s, 1 / 60)
  for (const p of P.list) { p.until = Infinity; p.state = 'asleep'; p.foes = []; p.size = 0 }
  tick(s, 13)
  ok(!P.idle.length && !s.combat.mobs.length, 'quiet for 13 s')
  tick(s, 1.5)
  ok(P.idle.length > 0 && P.idle.every((m) => dist(m, s.j) > 20 && dist(m, s.j) < 45), 'then a few step out, more than 20 m off')
  tick(s, 20)
  ok(s.combat.mobs.length > 0, 'and reach you')
  const v = roam(0, 6)
  put(v, place(0, 0, 40)); v.combat.safe = 1e9
  for (const p of v.packs.list) p.until = Infinity
  tick(v, 30)
  ok(!v.packs.idle.some((m) => dist(m, v.j) < 22) && !v.combat.mobs.length, 'never by the village')
  // Foes in sight that never notice you: after twice the time they come over; crouched they leave you be
  for (const hide of [false, true]) {
    const w = roam(0, 3), p = wakeAt(w, plain, 38); w.combat.safe = 1e9; w.crouch = hide
    for (const q of w.packs.list) if (q !== p) { q.until = Infinity; q.state = 'asleep'; q.foes = []; q.size = 0 }
    w.facing = angle(w.j, plain)
    let hunted = false
    for (let i = 0; i < 32 * 60; i++) { w.packs.update(true, true, 1 / 60); w.time += 1 / 60; hunted ||= p.pace === 'hunt' }
    ok(hunted === !hide, hide ? 'crouched, a pack in sight stays where it is' : 'a pack in sight comes over in the end')
  }
}
{
  // The restless rule brings a pack that is awake but out of earshot, and a round takes a pack off its spot
  const s = roam(0, 6), p = wakeAt(s, plain, 50)
  p.leg = 0; s.packs.rng = seeded(3)
  let far = 0
  for (let i = 0; i < 90 * 60; i++) { s.packs.update(true, false, 1 / 60); s.time += 1 / 60; if (p.foes.length) far = Math.max(far, dist(p.foes[0], plain)) }
  ok(far > 12, `a pack walks its round, ${far.toFixed(0)} m from its spot`)
}
{
  // A second pack that hears the fight joins; one that is out of earshot does not
  const s = roam(0, 12), at = place(0, 0, 160), P = s.packs, c = s.combat
  put(s, at); c.safe = 1e9
  for (const p of P.list) p.until = Infinity
  const a = P.summon(at, ['Raider'], { level: 12, goal: at }), b = P.summon(step(at, 1, 16.5), ['Raider'], { level: 1, goal: step(at, 1, 16.5) }), far = P.summon(step(at, 3, 34), ['Raider'], { level: 1, goal: step(at, 3, 34) })
  tick(s, 2, () => { s.j.x = at.x; s.j.z = at.z })
  const state = (id) => P.nearby.find((p) => p.group === id)?.state
  ok(state(a) === 'fight' && state(b) === 'fight', `the near pack joins (${state(a)}, ${state(b)})`)
  ok(state(far) !== 'fight', 'the far one does not')
}
{
  // Boa: one lunge that holds, a dodge breaks it. Giant crab: its shell from the front, its slow ring, no dash
  const lunge = () => { const d = duel(null, [], { name: 'Boa', off: 2.4 }); d.c.safe = 0; d.m.lurk = 0; d.m.wind = 0.001; d.m.windMax = 0.6; d.m.feinted = true; d.m.intent = angle(d.m, d.s.j); tick(d.s, 0.4); return d }
  let d = lunge(), was = { x: d.s.j.x, z: d.s.j.z }
  ok(d.c.coil, 'the boa holds you')
  d.s.input.keys.add('up'); d.s.input.keys.add('forward')
  tick(d.s, 0.4)
  ok(dist(d.s.j, was) < 0.6, 'you cannot walk out of it')
  d.c.dodge = 0.3; d.c.update(1 / 60)
  ok(!d.c.coil, 'a dodge breaks it')
  d = lunge(); d.c.hit(d.m, 1e7, 0, 0, true); d.c.update(1 / 60)
  ok(!d.c.coil, 'so does its death')
  d = lunge(); tick(d.s, 1.6)
  ok(!d.c.coil || d.c.coil.left > 0, 'and it tires')
  const cut = (turn) => { const e = duel(null, [], { name: 'Giant crab' }); e.m.yaw = angle(e.m, e.s.j) + turn; e.c.counter = 0; e.c.hit(e.m, 40, 1, 0); return e.m.max - e.m.hp }
  ok(cut(0) < cut(Math.PI / 2) * 0.5, `the shell takes a strike from the front (${cut(0)} against ${cut(Math.PI / 2)})`)
  const g = duel(null, [], { name: 'Giant crab', off: 3 })
  let dashed = false, heavy = 0
  tick(g.s, 12, () => { g.s.j.hp = maxHp(g.s.j); dashed ||= !!g.m.dash; if (g.m.wind > 0) { heavy = Math.max(heavy, g.m.windMax); ok(g.m.heavy, 'every slam is heavy') } })
  ok(!dashed && heavy >= 1, 'a slow slam, never a lunge')
}
{
  // Charms: about 7% of fodder, 20% of ordinary foes, 60% of champions, always a leader
  const { CHARM_IDS } = require('../src/game/satchel.ts')
  for (const [rank, name, lo, hi] of [[null, 'Land crab', 0.03, 0.12], [null, 'Raider', 0.14, 0.27], ['champion', 'Raider', 0.5, 0.7], ['leader', 'Raider', 1, 1]]) {
    const { s, c, at } = duel(rank, [], { name })
    let got = 0, gold = s.j.gold
    for (let i = 0; i < 400; i++) {
      const m = c.foe(name, 0, step(at, 0, 2), 12)
      c.promote(m, 12, rank ?? undefined, [])
      c.mobs = [m]
      const had = CHARM_IDS.reduce((n, id) => n + (s.j.inventory[id] ?? 0), 0)
      c.hit(m, 1e8, 0, 0, true)
      got += CHARM_IDS.reduce((n, id) => n + (s.j.inventory[id] ?? 0), 0) - had
      s.groundItems.length = 0
    }
    ok(got / 400 >= lo && got / 400 <= hi, `${rank ?? name}: a charm from ${(got / 4).toFixed(0)}%`)
    ok(s.j.gold > gold, `${rank ?? name}: and guanín`)
  }
}
{
  // The story takes a pack fight over, and the pack walks home
  const s = roam(0, 3), p = wakeAt(s, plain)
  put(s, step(plain, 0, 8)); tick(s, 1)
  ok(p.state === 'fight', 'a pack fight is on')
  s.combat.start('Raider', 2, step(s.j, 0, 5), 'quest')
  ok(!s.combat.pack && s.combat.mobs.length === 2 && p.state === 'idle' && !p.foes.some((m) => s.combat.mobs.includes(m)), 'a quest fight still starts')
}
console.log(`packs-check: ${checks} checks passed, ${total} packs on 8 islands`)

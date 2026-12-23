// 0.20 wild sites: the deterministic placement (0.26: 49 a main island of twice the width, a handful a wild islet), the pickups
// and the director, driven through the real Simulation without WebGL. Exits non-zero on the first broken rule.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate, SQUADS } = require('../src/game/bestiary.ts')
const { expedition, maxHp } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { dist, ground, islands, place, step, tau } = require('../src/game/world.ts')
const patrols = require('../src/game/patrols.ts')
const { wildSites, cooldown } = require('../src/game/wilds.ts')
const { CHARM_IDS } = require('../src/game/satchel.ts')
const { markers, populateMap } = require('../src/game/places.ts')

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
const tick = (s, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) { s.update(1 / 60); s.input.clean() } }
// The other open-world systems and the 0.18 patrols have their own checks; here they stay out of the way
const roam = (site) => {
  const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, site, false), new TestInput(), () => {})
  s.paused = false
  for (const part of [s.packs, s.props, s.events, s.deep]) part.update = () => {}
  s.props.prompt = s.events.prompt = s.deep.prompt = () => null
  for (const p of patrols.patrolsOf(site, 0)) s.patrolled.add(p.key)
  return s
}
// Stands r metres from p on the given bearing, turning on to the next dry bearing when that point is water
const goTo = (s, p, r, yaw = 0.4) => {
  let q = step(p, yaw, r)
  for (let k = 1; k < 24 && ground(q) < 1; k++) q = step(p, yaw + k * 0.26, r)
  Object.assign(s.j, q); s.position()
}
const names = (s) => [...new Set(s.combat.mobs.map((m) => m.name))].sort()
const squad = (n) => [...new Set(SQUADS[n])].sort()
const kill = (s) => { for (const m of s.combat.mobs) m.hp = 0; tick(s, 0.1) } // the win clears the field; the director settles on the next frame
const press = (s) => { s.input.press.add('interact'); tick(s, 0.02) }
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
creatureGate.check = () => 'ready'

// ---- 1. Placement ----
const COUNTS = { hamlet: 4, patrol: 6, hunt: 10, grove: 10, cache: 8, camp: 8, stronghold: 3, rift: 1 } // 0.26: four times the ground; 0.28: a rift
const RADIUS = { hamlet: 15, stronghold: 13, camp: 11, cache: 7, grove: 6, patrol: 0, hunt: 0, rift: 12 }
const all = wildSites()
ok(all.length === 400 && all === wildSites(), '400 sites on the eight main islands, memoized')
assert.deepEqual(JSON.parse(JSON.stringify(wildSites(3))), JSON.parse(JSON.stringify(all.filter((w) => w.site === 3)))); checks++
ok(new Set(all.map((w) => w.id)).size === 400, 'ids are unique')
let low = Infinity, tight = 0
for (let site = 0; site < 8; site++) {
  const list = wildSites(site), a = islands[site], spots = [patrols.inlandSpot(site), patrols.shoreSpot(site)].filter(Boolean)
  ok(list.length === 50 && list.every((w) => w.site === site), `${a.name}: 50 sites`)
  for (const [kind, n] of Object.entries(COUNTS)) {
    const of = list.filter((w) => w.kind === kind)
    ok(of.length === n && of.every((w, i) => w.n === i && w.r === RADIUS[kind]), `${a.name}: ${n} ${kind} sites with a ${RADIUS[kind]} m clearing`)
  }
  ok(new Set(list.map((w) => w.name)).size === list.length, `${a.name}: no name twice`)
  for (const w of list) {
    const h = ground(w, a), tag = `${w.id} ${w.name}`
    ok(w.name.length > 3 && w.id === `wild_${site}_${w.kind}_${w.n}` && Math.abs(w.y - h) < 1e-9, `${tag}: id, name and y`)
    ok(h >= 2.3 && h <= a.peak * 0.84, `${tag}: on land above 2.3 m and under 84% of the peak (${h.toFixed(1)} m)`)
    ok(patrols.clear(site, w, 4), `${tag}: clear of the story points`)
    ok(spots.every((q) => dist(w, q) >= 30), `${tag}: 30 m from the 0.18 patrol spots`)
    const tilt = Math.max(...[0, 1, 2, 3].map((k) => Math.abs(ground(step(w, (k / 4) * tau, 4), a) - h)))
    ok(tilt <= (w.kind === 'hamlet' ? 2 : 3.5), `${tag}: gentle slope (${tilt.toFixed(2)} m over 4 m)`)
    if (w.r) ok(Array.from({ length: 8 }, (_, k) => ground(step(w, (k / 8) * tau, w.r), a)).every((y) => y >= 0.5), `${tag}: the clearing stays on land`)
  }
  for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) {
    const d = dist(list[i], list[k]), [p, q] = [list[i], list[k]]
    low = Math.min(low, d)
    if (d < 28) tight++
    ok(d >= 20 && d >= p.r + q.r + 2, `${p.id} / ${q.id}: ${d.toFixed(1)} m apart, clearings apart`)
  }
}
// Some place within a short walk of anywhere on land: a site, the village, the temple, a watch or a patrol spot
const { village, temple, outpost } = require('../src/game/world.ts')
const cover = []
for (let site = 0; site < 8; site++) {
  const a = islands[site], places = [...wildSites(site), village(site), temple(site), ...(site < 6 ? [outpost(site, 0), outpost(site, 1)] : []), patrols.inlandSpot(site), patrols.shoreSpot(site)].filter(Boolean)
  let land = 0, served = 0, worst = 0
  for (let x = -a.rx * 1.2; x <= a.rx * 1.2; x += 9) for (let z = -a.rz * 1.2; z <= a.rz * 1.2; z += 9) {
    const p = { x: a.x + x, z: a.z + z }
    if (ground(p, a) <= 0.6) continue
    const d = Math.min(...places.map((w) => dist(w, p)))
    land++; if (d <= 75) served++; worst = Math.max(worst, d)
  }
  cover.push(served / land)
  ok(served / land >= 0.98 && worst <= 130, `${a.name}: a place within 75 m of ${(served / land * 100).toFixed(1)}% of the land, the farthest ${worst.toFixed(0)} m`)
}
// The wild islets hold a few sites by their size, no hamlet or stronghold; the skerries none
let isles = 0
for (const a of islands.slice(8)) {
  const list = wildSites(a.id)
  if (a.id >= 26) { ok(!list.length, `${a.name} ${a.id}: a skerry has no sites`); continue }
  isles += list.length
  ok(list.length >= 1 && list.length <= 18 && list.every((w) => w.site === a.id && !['hamlet', 'stronghold'].includes(w.kind)), `${a.name}: ${list.length} islet sites`)
  ok(new Set(list.map((w) => w.name)).size === list.length && new Set(list.map((w) => w.id)).size === list.length, `${a.name}: names and ids differ`)
  for (const w of list) ok(ground(w, a) >= 2.3 && patrols.clear(a.id, w, 4), `${w.id}: dry and clear`)
}
// Pickups grow with the land, thicker by the paths and the shore
populateMap()
const { road } = require('../src/game/world.ts')
const pickups = markers.filter((o) => o.kind === 'loot')
for (let site = 0; site < 8; site++) {
  const a = islands[site], here = pickups.filter((o) => o.site === site)
  ok(here.length >= (Math.PI * a.rx * a.rz) / 1600, `${a.name}: ${here.length} pickups for its size`)
  ok(here.filter((o) => { const d = road(a, o.x - a.x, o.z - a.z); return d > 2 && d < 14 }).length >= here.length / 8, `${a.name}: pickups along the paths`)
  ok(here.filter((o) => ground(o, a) < 2.6).length >= here.length / 6, `${a.name}: pickups along the shore`)
}
for (let site = 8; site < 26; site++) ok(pickups.filter((o) => o.site === site).length >= 8, `${islands[site].name}: pickups on the islet`)

const kinds = new Set(all.map((w) => w.kind))
ok(kinds.size === 8, 'all eight kinds exist')
for (const w of all) { const c = cooldown(w); ok(w.kind === 'hamlet' ? c === 45 : w.kind === 'rift' ? c === 720 : c >= 120 && c <= 300, `${w.id}: cooldown ${c.toFixed(0)} s`) }
// The rift is met early: by the landing, in sight of its road
for (const w of all.filter((q) => q.kind === 'rift')) {
  const a = islands[w.site], from = place(w.site, 0, 40)
  ok(dist(w, from) < 200 && road(a, w.x - a.x, w.z - a.z) < 80, `${w.id}: ${dist(w, from).toFixed(0)} m from the landing, ${road(a, w.x - a.x, w.z - a.z).toFixed(0)} m off the road`)
}

// ---- 2. The director ----
const hamlets = all.filter((w) => w.kind === 'hamlet')
const far = (w, m) => hamlets.every((h) => h.site !== w.site || dist(h, w) > m)
const patrol = all.find((w) => w.kind === 'patrol' && far(w, 30)), tgt = squad(patrol.n % 3 === 2 ? 'Dog pack' : 'Escuadra')
let s = roam(patrol.site)
ok(s.wilds.state(patrol.id) === 'ready', 'a patrol site starts ready')
goTo(s, patrol, 40); tick(s, 0.5)
ok(s.combat.mobs.length === 0 && s.wilds.nearby.some((w) => w.id === patrol.id) && s.wilds.nearby.every((w) => w.site === patrol.site && dist(s.j, w) < 90), 'nearby holds the island\u2019s sites within 90 m')
goTo(s, patrol, 8); tick(s, 0.1)
assert.deepEqual(names(s), tgt, 'within 16 m the patrol squad is on the field'); checks++
ok(s.combat.mode === 'optional' && s.combat.fightKey.startsWith(patrol.id) && s.wilds.state(patrol.id) === 'active', 'an optional fight keyed by the site; the site is active')
for (const m of s.combat.mobs) ok(ground(m) > 0.2, 'the foes stand on land')
kill(s); tick(s, 0.1)
ok(s.combat.mobs.length === 0 && s.wilds.state(patrol.id) === 'spent' && s.life.tally.patrol === 1, 'a won patrol is spent and reported')
tick(s, 1)
ok(s.combat.mobs.length === 0, 'a spent patrol does not fire again')
const cd = cooldown(patrol), t0 = s.time
s.time = t0 + cd - 3; ok(s.wilds.state(patrol.id) === 'spent', 'still spent just before its cooldown')
s.time = t0 + cd + 1; ok(s.wilds.state(patrol.id) === 'ready', 'ready again after its cooldown (120-300 s)')
goTo(s, patrol, 8); tick(s, 0.1)
ok(s.combat.mobs.length > 0, 'a ready patrol fires again')

// discovery: once a run, a little XP; a hamlet adds provisions and rest
const home = hamlets.find((h) => h.site === 0)
s = roam(0)
const guava0 = s.j.inventory.guava
goTo(s, home, 60); tick(s, 0.2)
ok(!s.recent.some((t) => t.includes(home.name)) && s.j.inventory.guava === guava0, 'no discovery beyond 35 m')
goTo(s, home, 30); tick(s, 0.2)
const xp1 = s.j.xp
ok(xp1 > 0 && s.j.inventory.guava === guava0 + 2 && s.recent.some((t) => t.startsWith(`Found · ${home.name}`)), 'a hamlet found: a note, XP and provisions')
goTo(s, home, 60); tick(s, 0.2); goTo(s, home, 30); tick(s, 0.2)
ok(s.j.xp === xp1 && s.j.inventory.guava === guava0 + 2, 'the discovery pays once a run')
s.j.hp = 5; goTo(s, home, 3); tick(s, 0.1)
ok(s.prompt?.label === `Rest in ${home.name}`, `the hamlet prompt (${s.prompt?.label})`)
press(s)
ok(s.j.hp === maxHp(s.j) && s.wilds.state(home.id) === 'spent' && !s.prompt, 'resting restores vitality and starts the 45 s cooldown')
ok(s.life.tally.hamlet === 1, 'a rest is reported')
s.time += 44; ok(s.wilds.state(home.id) === 'spent', 'the rest is still cooling at 44 s')
s.time += 2; ok(s.wilds.state(home.id) === 'ready', 'the hamlet rests again after 45 s')

// safe ground: nothing starts from within 18 m of a hamlet. Sites now spread too well for one to stand that near on its
// own, so a hamlet is moved 30 m from a hunt for this
{
  const w = all.find((q) => q.kind === 'hunt' && all.every((o) => o === q || o.site !== q.site || dist(o, q) > 45))
  const h = hamlets.find((q) => q.site === w.site), held = { x: h.x, z: h.z }
  let yaw = 0
  while (yaw < tau && !(ground(step(w, yaw, 15.5)) > 1 && ground(step(w, yaw + Math.PI, 15.5)) > 1)) yaw += 0.2
  Object.assign(h, step(w, yaw, 30))
  s = roam(w.site); goTo(s, w, 15.5, yaw); tick(s, 0.1)
  ok(dist(s.j, h) < 18 && dist(s.j, w) < 16 && s.combat.mobs.length === 0 && s.wilds.state(w.id) === 'ready', `${w.id}: nothing starts inside 18 m of ${h.name}`)
  s = roam(w.site); goTo(s, w, 15.5, yaw + Math.PI); tick(s, 0.1)
  ok(dist(s.j, h) > 18 && s.combat.mobs.length > 0, `${w.id}: the same site fires from the far side`)
  Object.assign(h, held)
}

// camp: a prompt, two waves, a bonus
const camp = all.find((w) => w.kind === 'camp' && w.site === 1)
s = roam(1)
goTo(s, camp, 30); tick(s, 0.2); goTo(s, camp, 3); tick(s, 0.1)
ok(s.prompt?.label === 'Raid the camp' && s.combat.mobs.length === 0, 'the camp waits for the prompt')
press(s)
assert.deepEqual(names(s), squad('Escuadra'), 'wave one: the Escuadra'); checks++
ok(s.wilds.state(camp.id) === 'active', 'the camp is active')
kill(s)
assert.deepEqual(names(s), squad('Dog pack'), 'wave two: the Dog pack arrives when the first is beaten'); checks++
ok(s.wilds.state(camp.id) === 'active' && s.combat.fightKey === `${camp.id}_1`, 'still active in wave two')
const loot = () => s.groundItems.length + s.j.stash.length // a drop within 4.3 m goes straight to the stash
const charms = () => CHARM_IDS.reduce((n, id) => n + (s.j.inventory[id] ?? 0), 0)
const gold2 = s.j.gold, xp3 = s.j.xp, items2 = loot(), charms2 = charms()
kill(s); tick(s, 0.1)
ok(s.combat.mobs.length === 0 && s.wilds.state(camp.id) === 'spent', 'both waves beaten: the camp is spent')
ok(s.j.gold >= gold2 + 30 && s.j.xp > xp3, 'the camp pays guan\u00edn and XP')
ok(loot() >= items2 + 2 && charms() === charms2 + 1 && s.life.tally.camp === 1, 'two items, a charm, and the camp is reported')
ok(s.prompt?.label !== 'Raid the camp', 'a spent camp offers no raid')

// stronghold and cache
const hold = all.find((w) => w.kind === 'stronghold' && w.site === 2)
s = roam(2); goTo(s, hold, 3); tick(s, 0.1)
ok(s.prompt?.label === 'Storm the stronghold', 'the stronghold prompt'); press(s)
assert.deepEqual(names(s), squad('Escuadra mayor'), 'the Escuadra mayor holds it'); checks++
const gold3 = s.j.gold, items0 = loot(), charms3 = charms()
kill(s); tick(s, 0.1)
ok(s.wilds.state(hold.id) === 'spent' && s.j.gold >= gold3 + 80 && loot() >= items0 + 4, 'the stronghold pays the best bonus (guan\u00edn and four items)')
ok(charms() === charms3 + 2 && s.life.tally.stronghold === 1, 'two charms, and the stronghold is reported')
const cache = all.find((w) => w.kind === 'cache' && w.site === 3)
s = roam(3); goTo(s, cache, 2); tick(s, 0.1)
ok(s.prompt?.label === 'Open the cache', 'the cache prompt'); press(s)
assert.deepEqual(names(s), ['Feral hog'], 'a cache is guarded by hogs'); checks++
const gold4 = s.j.gold
kill(s); tick(s, 0.1)
ok(s.wilds.state(cache.id) === 'spent' && s.j.gold >= gold4 + 45 && s.life.tally.cache === 1, 'the guard beaten, the cache pays')

// grove: materials, no fight
const grove = all.find((w) => w.kind === 'grove' && w.site === 4)
s = roam(4); goTo(s, grove, 2); tick(s, 0.1)
const stones = s.j.inventory.whetstone ?? 0
ok(s.prompt?.label === 'Forage the grove', 'the grove prompt'); press(s)
ok((s.j.inventory.whetstone ?? 0) > stones && s.combat.mobs.length === 0 && s.wilds.state(grove.id) === 'spent', 'a grove hands out whetstones and starts no fight')
ok(!s.prompt && s.life.tally.grove === 1, 'a spent grove offers nothing and is reported')
{
  const { BOONS, BOON_SECONDS } = require('../src/game/wilds.ts'), boon = s.combat.boon, held = { ...s.combat.gear().stats }
  ok(boon && BOONS.some(([name]) => name === boon.name) && boon.until > s.time + BOON_SECONDS - 2, 'the grove cairn lends a blessing')
  for (const m of boon.mods) ok(held[m.stat] > 0, `the blessing raises ${m.stat}`)
  s.combat.reset?.(); ok(s.combat.boon === boon, 'a combat reset keeps the blessing')
  s.time += BOON_SECONDS + 1; tick(s, 0.1)
  ok(s.combat.boon === null, 'the blessing runs out')
  for (const m of boon.mods) ok(s.combat.gear().stats[m.stat] < held[m.stat], `${m.stat} falls back when the blessing ends`)
}

// hunt and an islet's site: the same director
{
  const hunt = all.find((w) => w.kind === 'hunt' && w.site === 5)
  s = roam(5); goTo(s, hunt, 8); tick(s, 0.1); kill(s); tick(s, 0.1)
  ok(s.wilds.state(hunt.id) === 'spent' && s.life.tally.hunt === 1, 'a won hunt is reported')
  const isle = wildSites(15).find((w) => w.kind === 'camp')
  s = roam(15); goTo(s, isle, 3); tick(s, 0.1)
  ok(s.location === 15 && s.prompt?.label === 'Raid the camp', `an islet's camp is offered (${s.location}, ${s.prompt?.label})`)
  press(s); kill(s); kill(s); tick(s, 0.1)
  ok(s.wilds.state(isle.id) === 'spent' && s.life.tally.camp === 1, "the islet's camp is beaten and reported")
}

// the storm rift (0.28): torn open by hand, three waves, a champion leading the last; lost or left it closes again
{
  const rift = all.find((w) => w.kind === 'rift' && w.site === 1), start = () => { s = roam(1); goTo(s, rift, 3); tick(s, 0.1); ok(s.prompt?.label === 'Tear open the rift', `the rift prompt (${s.prompt?.label})`); press(s) }
  start()
  assert.deepEqual(names(s), squad('Dog pack'), 'rift wave one'); checks++
  ok(s.wilds.state(rift.id) === 'active' && s.wilds.view?.name === rift.name && s.wilds.view.n === 1 && s.wilds.view.of === 3, 'the open rift shows its name and wave')
  s.combat.mobs.length = 0; tick(s, 0.1)
  ok(s.wilds.state(rift.id) === 'ready' && !s.wilds.busy && !s.wilds.view, 'a lost rift is ready again at once')
  start(); kill(s)
  assert.deepEqual(names(s), squad('Escuadra'), 'rift wave two'); checks++
  kill(s)
  assert.deepEqual(names(s), squad('Escuadra mayor'), 'rift wave three'); checks++
  ok(s.combat.mobs[0].rank === 'champion' && s.combat.mobs.filter((m) => m.rank).length === 1, 'one champion leads the last wave')
  const before = { gold: s.j.gold, xp: s.j.xp, items: s.groundItems.length + s.j.stash.length }
  kill(s); tick(s, 0.1)
  ok(s.wilds.state(rift.id) === 'spent' && s.life.tally.rift === 1 && s.j.gold >= before.gold + 120 && s.j.xp > before.xp && s.groundItems.length + s.j.stash.length >= before.items + 5, 'the closed rift pays best of all the wild places')
  s.time += 719; ok(s.wilds.state(rift.id) === 'spent', 'still closed at 719 s')
  s.time += 2; ok(s.wilds.state(rift.id) === 'ready', 'the rift opens again after 720 s')
}

// gates: one fight at a time, one world for story and roam, events own their fights, a failed model load drops the site
s = roam(patrol.site); goTo(s, patrol, 8); s.combat.start('Raider', 1, step(patrol, 2, 25), 'optional'); tick(s, 0.5)
ok(s.combat.mobs.every((m) => m.name === 'Raider') && s.wilds.state(patrol.id) === 'ready', 'never during another fight')
s = roam(patrol.site); s.j.roam = false; goTo(s, patrol, 8); tick(s, 0.1)
ok(s.combat.mobs.length > 0 && s.wilds.nearby.length > 0, 'the story save has the wild sites too: one world')
s = roam(patrol.site); Object.defineProperty(s.events, 'busy', { get: () => true }); goTo(s, patrol, 8); tick(s, 1)
ok(s.combat.mobs.length === 0 && s.wilds.state(patrol.id) === 'ready', 'an event owns the fight: the site waits')
s = roam(1); Object.defineProperty(s.events, 'busy', { get: () => true }); goTo(s, camp, 3); tick(s, 0.2); press(s)
ok(s.combat.mobs.length === 0 && s.wilds.state(camp.id) === 'ready', 'no prompt while an event runs')
creatureGate.check = () => 'failed'
s = roam(patrol.site); goTo(s, patrol, 30); tick(s, 0.2); goTo(s, patrol, 8); tick(s, 0.5)
creatureGate.check = () => 'ready'; tick(s, 0.5)
ok(s.combat.mobs.length === 0 && s.wilds.state(patrol.id) === 'spent', 'a failed model load drops the site')
creatureGate.check = () => 'loading'
s = roam(patrol.site); goTo(s, patrol, 8); tick(s, 1)
ok(s.combat.mobs.length === 0, 'loading delays a patrol')
creatureGate.check = () => 'ready'; tick(s, 0.1)
ok(s.combat.mobs.length > 0, 'ready starts it')

// The sites' scenery (wild-scenery.ts): every prop inside its clearing, the fight's ground clear, the gate open, no prop in the sea
const { wildProps, wildCuts, LAYOUT } = require('../src/game/wild-scenery.ts')
// Nothing of a site stands in a village, on a road, at the temple or at an outpost
{
  const { road, temple, outpost, village } = require('../src/game/world.ts'), { reach } = require('../src/game/wilds.ts')
  for (const w of all) {
    const a = islands[w.site], off = Math.max(w.r, ...wildProps(w).flatMap((o) => o.bars.map((b) => dist(b, w) + b.r)), 0)
    ok(off <= reach(w.kind, w.r) + 0.3, `${w.id}: its props stay within its reach (${off.toFixed(1)} m)`)
    const u = w.x - a.x, v = w.z - a.z + a.rz
    ok(Math.abs(u) >= 63 + off || v <= 11 - off || v >= 87 + off, `${w.id}: off the village block`)
    ok(road(a, u, w.z - a.z) >= off + 3.5, `${w.id}: off the roads (${road(a, u, w.z - a.z).toFixed(1)} m)`)
    ok(dist(w, temple(w.site)) >= off + 29.5 && dist(w, village(w.site)) >= off * 0.85 + 25, `${w.id}: off the temple and the landing`)
    // the placement tests eight points of the site's rim, so a rim between two of them may come 15% of its radius nearer
    if (w.site < 6) ok(dist(w, outpost(w.site, 0)) >= off * 0.85 + 25 && dist(w, outpost(w.site, 1)) >= off * 0.85 + 25, `${w.id}: off the outposts`)
  }
}
const kit = new Set(JSON.parse((() => { const b = fs.readFileSync(require('node:path').join(__dirname, '../public/models/frontier-kit.glb')); return b.slice(20, 20 + b.readUInt32LE(12)).toString('utf8') })()).nodes.map((n) => n.name))
for (const list of Object.values(LAYOUT)) for (const [name] of list) ok(kit.has(name) || ['bohio', 'fire', 'pots', 'RiftStone', 'Brazier'].includes(name), `the kit holds ${name}`) // the last two: rift-view.ts stands them in
let props = 0
for (const w of [...all, ...islands.slice(8).flatMap((a) => wildSites(a.id))]) {
  const list = wildProps(w), cuts = wildCuts(w)
  props += list.length
  ok(w.kind === 'patrol' ? !list.length && !cuts.length : list.length > 0 && cuts.length === 1, `${w.id}: props and one clearing`)
  ok(cuts.every((c) => (w.r ? c.r === w.r && dist(c, w) === 0 : c.r === 5.5)), `${w.id}: clearing size`)
  for (const o of list) {
    ok(Number.isFinite(o.x + o.z + o.yaw) && o.size > 0, `${w.id}: ${o.name} is placed`)
    ok(cuts.some((c) => o.bars.every((b) => dist(b, c) + b.r <= c.r + 0.2)), `${w.id}: ${o.name} stands inside the clearing`)
    for (const b of o.bars) {
      ok(!['camp', 'stronghold', 'hunt'].includes(w.kind) || dist(o, w) < 0.01 || dist(b, w) - b.r >= 4.2, `${w.id}: ${o.name} leaves the fight's ring free`)
      ok(ground(b, islands[w.site]) > 0.3, `${w.id}: ${o.name} stands on dry land`)
    }
  }
  const gate = list.find((o) => o.name === 'Gate')
  if (gate) ok(dist(gate.bars[0], gate.bars[1]) - gate.bars[0].r * 2 >= 3, `${w.id}: the gate is open`)
  // two different props never share ground, bar the wall's own stretches
  for (const [k, o] of list.entries()) for (const q of list.slice(k + 1)) if (!(['Palisade', 'Gate'].includes(o.name) && ['Palisade', 'Gate'].includes(q.name)))
    for (const b of o.bars) for (const c of q.bars) ok(dist(b, c) >= b.r + c.r - 0.05, `${w.id}: ${o.name} and ${q.name} overlap`)
}
ok(props > 1000, 'scenery on every island')
// The HUD's round map marks the sites nearby (the lab's tactical chart never roams, so it draws none)
{
  const read = (rel) => fs.readFileSync(require('node:path').join(__dirname, rel), 'utf8')
  ok(/s\.wilds\.nearby\.map\(\(w\) => \(\s*<b key=\{w\.id\}[^>]*style=\{spot\(w\)\}/.test(read('../src/ui/Hud.tsx')), 'the round map marks each nearby site')
  ok(/\.hud-map > b \{[^}]*position: absolute/.test(read('../src/app/campaign/play.css')), 'the site marks are placed on the round map')
}

// A 0.27 save keys on these: pickups' ids are their coordinates, found sites are travelled to. Fingerprints taken on 702f2eb;
// change them only together with a save migration. Then the temple paving bends to the road, not the road to the paving.
{
  const fp = (l) => require('node:crypto').createHash('sha1').update([...l].sort().join('|')).digest('hex').slice(0, 12)
  const { islands, road, digSite } = require('../src/game/world.ts'), { pavingBend } = require('../src/game/temple-approach.ts')
  populateMap()
  assert.equal(fp(markers.filter((m) => m.kind === 'loot').map((m) => m.id)), 'de898bf50848', 'pickups moved since 0.27: collected ones would come back'); checks++
  assert.equal(fp(islands.flatMap((a) => wildSites(a.id)).filter((w) => !w.id.includes('_rift_')).map((w) => `${w.id}:${Math.round(w.x)},${Math.round(w.z)}`)), '6639fb444a8d', 'wild sites moved since 0.27'); checks++
  for (const a of islands.slice(1, 8)) {
    const d = digSite(a.id), x = d.x + pavingBend(a.id, -27)
    assert.ok(road(a, x - a.x, d.z - 27 - a.z) < 0.1, `temple ${a.id}: the paving ends beside the worn road`); checks++
    assert.equal(Math.abs(pavingBend(a.id, -6)), 0, `temple ${a.id}: the paving leaves the door straight`); checks++
  }
}

console.log(`wilds-check: ${checks} checks passed (${all.length} sites, ${isles} on islets, ${pickups.length} pickups, ${(Math.min(...cover) * 100).toFixed(1)}%+ of land within 75 m, ${props} props, ${Object.keys(COUNTS).length} kinds, closest pair ${low.toFixed(1)} m, ${tight} pairs under 28 m).`)

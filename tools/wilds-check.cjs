// 0.20 wild sites: the deterministic placement (28 a main island) and the free-roam director, driven through the real
// Simulation without WebGL. Exits non-zero on the first broken rule.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate, SQUADS } = require('../src/game/bestiary.ts')
const { expedition, maxHp } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { dist, ground, islands, step, tau } = require('../src/game/world.ts')
const patrols = require('../src/game/patrols.ts')
const { wildSites, cooldown } = require('../src/game/wilds.ts')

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
const roam = (site) => { const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, site, false), new TestInput(), () => {}); s.paused = false; return s }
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
const COUNTS = { hamlet: 4, patrol: 6, hunt: 5, grove: 5, cache: 3, camp: 3, stronghold: 2 }
const RADIUS = { hamlet: 15, stronghold: 13, camp: 11, cache: 7, grove: 6, patrol: 0, hunt: 0 }
const all = wildSites()
ok(all.length === 224 && all === wildSites(), '224 sites on the eight main islands, memoized')
assert.deepEqual(JSON.parse(JSON.stringify(wildSites(3))), JSON.parse(JSON.stringify(all.filter((w) => w.site === 3)))); checks++
ok(new Set(all.map((w) => w.id)).size === 224, 'ids are unique')
let low = Infinity, tight = 0
for (let site = 0; site < 8; site++) {
  const list = wildSites(site), a = islands[site], spots = [patrols.inlandSpot(site), patrols.shoreSpot(site)].filter(Boolean)
  ok(list.length === 28 && list.every((w) => w.site === site), `${a.name}: 28 sites`)
  for (const [kind, n] of Object.entries(COUNTS)) {
    const of = list.filter((w) => w.kind === kind)
    ok(of.length === n && of.every((w, i) => w.n === i && w.r === RADIUS[kind]), `${a.name}: ${n} ${kind} sites with a ${RADIUS[kind]} m clearing`)
  }
  ok(new Set(list.filter((w) => w.kind === 'hamlet').map((w) => w.name)).size === 4, `${a.name}: four hamlet names`)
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
const kinds = new Set(all.map((w) => w.kind))
ok(kinds.size === 7, 'all seven kinds exist')
for (const w of all) { const c = cooldown(w); ok(w.kind === 'hamlet' ? c === 45 : c >= 120 && c <= 300, `${w.id}: cooldown ${c.toFixed(0)} s`) }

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
ok(s.combat.mobs.length === 0 && s.wilds.state(patrol.id) === 'spent', 'a won patrol is spent')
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
s.time += 44; ok(s.wilds.state(home.id) === 'spent', 'the rest is still cooling at 44 s')
s.time += 2; ok(s.wilds.state(home.id) === 'ready', 'the hamlet rests again after 45 s')

// safe ground: a patrol or hunt site within 33 m of a hamlet starts nothing from within 18 m of the hamlet
const pairs = all.filter((w) => (w.kind === 'patrol' || w.kind === 'hunt') && !hamlets.every((h) => h.site !== w.site || dist(h, w) > 32.5))
ok(pairs.length > 0, `${pairs.length} patrol or hunt sites lie within 32.5 m of a hamlet`)
for (const w of pairs.slice(0, 3)) {
  const h = hamlets.find((q) => q.site === w.site && dist(q, w) <= 32.5), yaw = Math.atan2(h.x - w.x, w.z - h.z)
  s = roam(w.site); goTo(s, w, 15.5, yaw); tick(s, 0.1)
  ok(dist(s.j, h) < 18 && dist(s.j, w) < 16 && s.combat.mobs.length === 0 && s.wilds.state(w.id) === 'ready', `${w.id}: nothing starts inside 18 m of ${h.name}`)
  s = roam(w.site); goTo(s, w, 15.5, yaw + Math.PI); tick(s, 0.1)
  ok(dist(s.j, h) > 18 && s.combat.mobs.length > 0, `${w.id}: the same site fires from the far side`)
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
const gold2 = s.j.gold, xp3 = s.j.xp
kill(s); tick(s, 0.1)
ok(s.combat.mobs.length === 0 && s.wilds.state(camp.id) === 'spent', 'both waves beaten: the camp is spent')
ok(s.j.gold >= gold2 + 30 && s.j.xp > xp3, 'the camp pays guan\u00edn and XP')
ok(s.prompt?.label !== 'Raid the camp', 'a spent camp offers no raid')

// stronghold and cache
const hold = all.find((w) => w.kind === 'stronghold' && w.site === 2)
s = roam(2); goTo(s, hold, 3); tick(s, 0.1)
ok(s.prompt?.label === 'Storm the stronghold', 'the stronghold prompt'); press(s)
assert.deepEqual(names(s), squad('Escuadra mayor'), 'the Escuadra mayor holds it'); checks++
const gold3 = s.j.gold, loot = () => s.groundItems.length + s.j.stash.length, items0 = loot() // a drop within 4.3 m goes straight to the stash
kill(s); tick(s, 0.1)
ok(s.wilds.state(hold.id) === 'spent' && s.j.gold >= gold3 + 80 && loot() > items0, 'the stronghold pays the best bonus (guan\u00edn and a boss drop)')
const cache = all.find((w) => w.kind === 'cache' && w.site === 3)
s = roam(3); goTo(s, cache, 2); tick(s, 0.1)
ok(s.prompt?.label === 'Open the cache', 'the cache prompt'); press(s)
assert.deepEqual(names(s), ['Feral hog'], 'a cache is guarded by hogs'); checks++
const gold4 = s.j.gold
kill(s); tick(s, 0.1)
ok(s.wilds.state(cache.id) === 'spent' && s.j.gold >= gold4 + 45, 'the guard beaten, the cache pays')

// grove: materials, no fight
const grove = all.find((w) => w.kind === 'grove' && w.site === 4)
s = roam(4); goTo(s, grove, 2); tick(s, 0.1)
const stones = s.j.inventory.whetstone ?? 0
ok(s.prompt?.label === 'Forage the grove', 'the grove prompt'); press(s)
ok((s.j.inventory.whetstone ?? 0) > stones && s.combat.mobs.length === 0 && s.wilds.state(grove.id) === 'spent', 'a grove hands out whetstones and starts no fight')
ok(!s.prompt, 'a spent grove offers nothing')
{
  const { BOONS, BOON_SECONDS } = require('../src/game/wilds.ts'), boon = s.combat.boon, held = { ...s.combat.gear().stats }
  ok(boon && BOONS.some(([name]) => name === boon.name) && boon.until > s.time + BOON_SECONDS - 2, 'the grove cairn lends a blessing')
  for (const m of boon.mods) ok(held[m.stat] > 0, `the blessing raises ${m.stat}`)
  s.combat.reset?.(); ok(s.combat.boon === boon, 'a combat reset keeps the blessing')
  s.time += BOON_SECONDS + 1; tick(s, 0.1)
  ok(s.combat.boon === null, 'the blessing runs out')
  for (const m of boon.mods) ok(s.combat.gear().stats[m.stat] < held[m.stat], `${m.stat} falls back when the blessing ends`)
}

// gates: one fight at a time, never outside free roam, a failed model load drops the site
s = roam(patrol.site); goTo(s, patrol, 8); s.combat.start('Raider', 1, step(patrol, 2, 25), 'optional'); tick(s, 0.5)
ok(s.combat.mobs.every((m) => m.name === 'Raider') && s.wilds.state(patrol.id) === 'ready', 'never during another fight')
s = roam(patrol.site); s.j.roam = false; goTo(s, patrol, 8); tick(s, 1)
ok(s.combat.mobs.length === 0 && s.wilds.nearby.length === 0 && !s.prompt, 'nothing fires when j.roam is false')
s = roam(1); s.j.roam = false; goTo(s, camp, 3); tick(s, 0.2); press(s)
ok(s.combat.mobs.length === 0 && s.wilds.state(camp.id) === 'ready', 'no prompt outside free roam')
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
for (const list of Object.values(LAYOUT)) for (const [name] of list) ok(kit.has(name) || ['bohio', 'fire', 'pots'].includes(name), `the kit holds ${name}`)
let props = 0
for (const w of all) {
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

console.log(`wilds-check: ${checks} checks passed (${all.length} sites, ${props} props, ${Object.keys(COUNTS).length} kinds, closest pair ${low.toFixed(1)} m, ${tight} pairs under 28 m).`)

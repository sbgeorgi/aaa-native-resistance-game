// 0.18 spawns (SPEC section 8 and 10 row 4, SPEC-AMEND 1, 6, 12, 26): the 05 Bestiary Lab trials and the free-roam patrols,
// driven through the real Simulation without WebGL. Each block exits non-zero on the first broken rule.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const root = require('node:path').join(__dirname, '..')
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate, modelsOf, SQUADS, SPECIES } = require('../src/game/bestiary.ts')
const { trials, bindings } = require('../src/lib/trials.ts')
const { expedition } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { markers, populateMap } = require('../src/game/places.ts')
const { campaign } = require('../src/game/missions.ts')
const { bare, dist, ground, outpost, place, step, village, angle } = require('../src/game/world.ts')
const patrols = require('../src/game/patrols.ts')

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
const lab = (mode) => { const s = new Simulation(fieldJourney(mode, 'Balanced'), new TestInput(), () => {}, mode); s.paused = false; return s }
const roam = (site) => { const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, site, false), new TestInput(), () => {}); s.paused = false; return s }
const sorted = (a) => [...a].sort()
const ready = () => 'ready'
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }

// ---- 1. The 05 Bestiary group: ids, entries, bindings, tips, card icon and grid ----
const SCENES = { pack: 'Dog pack', muster: 'Escuadra mayor', sounder: 'Sounder', tierra: 'Jaguar', shore: 'American crocodile' }
const group = trials.find((t) => t.id === 'bestiary')
ok(group && group.number === '05' && group.name === 'Bestiary' && group.image === '/images/combat-trial.jpg', 'a 05 Bestiary trial group exists')
assert.deepEqual(group.scenarios.map((s) => s.id), Object.keys(SCENES), 'the five bestiary scenarios in order'); checks++
for (const sc of group.scenarios) ok(sc.detail.length > 90 && sc.name.length > 3, `${sc.id}: the detail is a bestiary entry (what, period, counter)`)
const detail = Object.fromEntries(group.scenarios.map((s) => [s.id, s.detail]))
ok(/mainland/i.test(detail.tierra), 'the jaguar entry says it is a mainland animal')
ok(/reload/i.test(detail.muster) && /compress|shorten/i.test(detail.muster), 'the muster entry flags the compressed reloads')
ok(Array.isArray(bindings.bestiary) && bindings.bestiary.length >= 4, 'bindings.bestiary lists the controls')
const read = (f) => fs.readFileSync(require('node:path').join(root, f), 'utf8')
const gameplay = read('src/ui/lab/GamePlay.tsx'), landing = read('src/ui/lab/Landing.tsx'), css = read('src/app/globals.css')
for (const id of Object.keys(SCENES)) ok(new RegExp(`\\b${id}: '[^']{30,}'`).test(gameplay), `GamePlay.tsx has a tip for ${id}`)
ok(/const icons = \{[^}]*\bbestiary: \w+/.test(landing), 'Landing.tsx has a bestiary card icon')
ok(/\.lab-trial-grid \{[^}]*repeat\(5, minmax\(0,1fr\)\)/.test(css) && /\.lab-plate-grid \{[^}]*repeat\(4, minmax\(0,1fr\)\)/.test(css), 'five trial cards in one desktop row, the flora plates keep four')

// ---- 2. Each trial spawns its squad at AL 1, 8.5 m ahead (the crocodile at its shore spot) ----
creatureGate.check = ready
for (const [mode, foe] of Object.entries(SCENES)) {
  const s = lab(mode), j = s.j, start = { x: j.x, z: j.z }
  ok(j.weapon === 1 && j.level === 2, `${mode}: weapon 1, level 2`)
  tick(s, 0.1)
  const names = s.combat.mobs.map((m) => m.name)
  assert.deepEqual(sorted(names), sorted(SQUADS[foe] ?? [foe]), `${mode}: spawns ${foe}`); checks++
  ok(s.combat.al === 1 && s.combat.mode === 'optional', `${mode}: an optional fight at AL 1`)
  for (const m of s.combat.mobs) {
    ok(ground(m) > 0.2, `${mode}: ${m.name} stands on land (${ground(m).toFixed(2)})`)
    ok(m.timer >= 1.1, `${mode}: ${m.name} holds its first attack (timer ${m.timer.toFixed(2)})`)
  }
  const c = s.combat.at
  if (mode === 'shore') {
    const spot = patrols.shoreSpot(4)
    ok(spot && dist(c, spot) < 0.01 && Math.abs(dist(start, spot) - 9) < 0.5, 'shore: the crocodile waits at the shore spot, the player 9 m inland')
  } else ok(Math.abs(dist(start, c) - 8.5) < 0.01 && Math.abs(angle(start, c) - j.yaw) < 0.01, `${mode}: the foes stand 8.5 m ahead`)
  if (mode === 'pack' || mode === 'muster') ok(Math.abs(j.hour - 17.66) < 0.01 && s.field.clearing, `${mode}: the Sanctum court at golden hour`)
  else {
    // The wild trials fight in a glade: plants cleared around the hero and the foes, no court, on level ground
    const g = s.field.glade
    ok(g && !s.field.clearing && dist(g, start) < 12 && dist(g, c) < 12, `${mode}: a plant-free glade (no court) holds the hero and the foes`)
    const rise = Math.max(...[0, 1.57, 3.14, 4.71].map((q) => Math.abs(ground(step(start, q, 6)) - ground(start))))
    ok(rise < 2, `${mode}: the hero starts on level ground (${rise.toFixed(2)} m over 6 m)`)
  }
  ok(!s.field.done, `${mode}: not complete before a blow lands`)
}

// ---- 3. creatureGate: 'loading' delays the trial, 'failed' briefs and starts nothing ----
const asked = []
creatureGate.check = (names) => { asked.push([...names]); return 'loading' }
let s = lab('pack')
tick(s, 1)
ok(s.combat.mobs.length === 0 && !s.field.done, 'loading: the pack waits for its models')
ok(asked.length > 0 && modelsOf(asked.at(-1)).includes('alano'), 'the gate is asked with foe names that resolve to the alano model')
creatureGate.check = ready
tick(s, 0.1)
ok(s.combat.mobs.length === 3 && s.combat.al === 1, 'ready: the pack spawns')
creatureGate.check = () => 'failed'
s = lab('sounder')
let card
s.menu = (m) => { card ??= m }
tick(s, 0.5)
ok(s.combat.mobs.length === 0 && card?.type === 'defeat' && /could not load/.test(card.lines[0]), `failed: the trial ends and says why (${card?.lines[0]})`)
creatureGate.check = ready
tick(s, 1)
ok(s.combat.mobs.length === 0, 'failed: nothing starts afterwards')

// ---- 4. Patrol spots: inland on 6+ of 8 sites, shore on 3+, each valid ----
populateMap()
const CAMP = /logging camps|salt pans|terraces/
const camps = campaign.flatMap((m) => m.steps.filter((b) => b.kind === 'touch' && CAMP.test(b.label)).flatMap((b) => b.points))
ok(camps.length === 9, 'nine camp points (logging camps, terraces, salt pans)')
function clear(site, p) {
  const far = (q, r) => dist(p, q) >= r
  return ground(p) > 0.2 && far(place(site, 0, 40), 40) && far(village(site), 25) && camps.every((q) => far(q, 25)) &&
    markers.every((m) => m.site !== site || far(m, m.kind === 'loot' ? 4 : 25)) && (site >= 6 || [0, 1].every((b) => far(outpost(site, b), 25))) &&
    (site !== 7 || far(place(7, 0, 24), 25))
}
const wet = (p) => [1, 2.5, 5].some((r) => Array.from({ length: 16 }, (_, k) => step(p, (k / 16) * Math.PI * 2, r)).some((q) => bare(q) < -0.3))
const keys = new Set()
let inland = 0, shore = 0
for (let site = 0; site < 8; site++) for (const tier of [0, 1, 2]) {
  const list = patrols.patrolsOf(site, tier)
  for (const p of list) {
    ok(clear(site, p), `patrol ${p.key}: on land, 40 m from the landing, 25 m from every story point, watch, camp and village, 4 m from pickups (0.26: hundreds an island)`)
    ok(p.key === `patrol_${site}_${p.kind}` && p.key.length < 60, `patrol key ${p.key}`)
    ok(SQUADS[p.squad] || SPECIES[p.squad], `${p.key}: ${p.squad} is a squad or species`)
    ok(p.n === (SQUADS[p.squad]?.length ?? 1) && p.n <= 5, `${p.key}: a full squad, at most 5 foes`)
    ok(!(SQUADS[p.squad] ?? [p.squad]).some((n) => SPECIES[n]?.labOnly), `${p.key}: no Lab-only species in free roam`)
    if (p.kind === 'inland') {
      const want = ['Dog pack', 'Sounder', tier >= 1 ? 'Escuadra mayor' : 'Escuadra'][site % 3]
      ok(p.squad === want, `${p.key} tier ${tier}: ${want}`)
      if (tier === 0) inland++
    } else {
      ok(p.kind === 'shore' && p.squad === 'American crocodile', `${p.key}: the crocodile`)
      const h = ground(p)
      ok(h >= 0.4 && h <= 2.2 && wet(p), `${p.key}: a bank 0.4-2.2 m up with water within 5 m (${h.toFixed(2)})`)
      if (tier === 0) shore++
    }
    if (tier === 0) { ok(!keys.has(p.key), `${p.key} is unique`); keys.add(p.key) }
  }
}
ok(inland >= 6, `inland patrol spots on ${inland} of 8 sites`)
ok(shore >= 3, `shore patrol spots on ${shore} of 8 sites`)

// ---- 5. A patrol fires once, in roam only, never in battle; j.flags unchanged; gate loading delays, failed drops ----
const dogs = [0, 3, 6].map((site) => patrols.patrolsOf(site, 0).find((p) => p.squad === 'Dog pack')).filter(Boolean)
ok(dogs.length >= 2 && new Set(dogs.map((p) => p.key)).size === dogs.length, 'two Dog-pack patrols do not share a fight record')
const target = dogs[0], site = Number(target.key.split('_')[1])
const goTo = (s, p, r) => { Object.assign(s.j, step(p, 0.4, r)); s.position() }
const patrolMobs = (s) => s.combat.mobs.filter((m) => SQUADS[target.squad].includes(m.name)).length
s = roam(site)
const flags = [...s.j.flags]
asked.length = 0
creatureGate.check = (names) => { asked.push([...names]); return 'ready' }
goTo(s, target, 30); tick(s, 0.5)
ok(s.combat.mobs.length === 0 && asked.length > 0, 'within 60 m the gate is asked, nothing spawns until 14 m')
goTo(s, target, 8); tick(s, 0.1)
assert.deepEqual(sorted(s.combat.mobs.map((m) => m.name)), sorted(SQUADS['Dog pack']), 'within 14 m the pack spawns'); checks++
ok(s.combat.fightKey === target.key && s.combat.mode === 'optional', `the fight is keyed ${target.key}`)
assert.deepEqual(s.j.flags, flags, 'j.flags unchanged by the patrol'); checks++
s.combat.mobs = []; tick(s, 1)
ok(s.combat.mobs.length === 0, 'a patrol fires once')
assert.deepEqual(s.j.flags, flags, 'j.flags unchanged after the patrol'); checks++

s = roam(site); s.j.roam = false; goTo(s, target, 8); tick(s, 1)
ok(patrolMobs(s) > 0, 'the story save has the patrol too: one world')
s = roam(site); goTo(s, target, 8); s.combat.start('Raider', 1, step(target, 2, 25), 'optional'); tick(s, 0.5)
ok(patrolMobs(s) === 0 && s.combat.mobs[0]?.name === 'Raider', 'never during another fight')
// A won fight whose dead mobs are not yet cleared (start() would no-op) must not mark the spot fired
for (const m of s.combat.mobs) m.hp = 0
s.update(1 / 60)
ok(patrolMobs(s) === 0 && !s.patrolled.has(target.key), 'no patrol while the last fight\u2019s mobs are still listed')
tick(s, 0.5)
ok(patrolMobs(s) === 3, 'the spot was not marked fired, so the pack spawns once the field clears')
const wild = lab('wilds'); goTo(wild, patrols.patrolsOf(2, 0)[0], 8); tick(wild, 0.5)
ok(wild.combat.mobs.length === 0, 'never inside a Lab trial')

creatureGate.check = () => 'loading'
s = roam(site); goTo(s, target, 8); tick(s, 1)
ok(s.combat.mobs.length === 0, 'gate loading delays the patrol')
creatureGate.check = ready; tick(s, 0.1)
ok(patrolMobs(s) === 3, 'gate ready starts it')
const warn = console.warn, warned = []
console.warn = (...a) => warned.push(a.join(' '))
creatureGate.check = () => 'failed'
s = roam(site); goTo(s, target, 30); tick(s, 1); goTo(s, target, 8); tick(s, 1)
creatureGate.check = ready; tick(s, 1)
console.warn = warn
ok(s.combat.mobs.length === 0 && warned.length === 1, `gate failed drops the spot with one warning (${warned.length})`)

console.log(`spawn-check: ${checks} checks passed (5 bestiary trials, ${inland} inland and ${shore} shore patrol spots).`)

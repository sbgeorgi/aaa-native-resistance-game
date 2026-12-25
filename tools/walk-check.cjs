// How the hero walks on what is not flat: slopes, risers, ledges, stairs, rocks, vaults, lunges, wall kicks and landings after a warp.
// Every rule is driven through the real simulation with key presses. WALK_SRC names another src folder (a mutant, an older version).
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript'), assert = require('node:assert/strict'), Module = require('node:module')
const SRC = path.resolve(process.env.WALK_SRC ?? path.join(__dirname, '../src')), resolve = Module._resolveFilename
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, f)
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(SRC, id.slice(2)) : id, ...rest) }
const { fieldJourney } = require(SRC + '/game/field.ts'), { Simulation } = require(SRC + '/game/simulation.ts'), { ground, place, dist } = require(SRC + '/game/world.ts'), { part, rock, mould, gap, topAt, deepest, HERO, STEP } = require(SRC + '/game/solids.ts')
class Keys {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1; keys = new Set(); press = new Set(); release = new Set()
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  up(k) { this.keys.delete(k); this.release.add(k) } reset() { this.clean(); this.keys.clear() } clean() { this.press.clear(); this.release.clear() }
  down(k) { this.keys.add(k); this.press.add(k) }
}
const MAX = 0.45 // metres of height in one tick, falls apart
// land(f, l) is the height f metres ahead of the start and l to the right; solids(g) the barriers
function start(land = () => 3, solids = () => []) {
  const i = new Keys(), s = new Simulation(fieldJourney('duel', 'Balanced'), i, () => {}, 'duel'), o = { x: s.j.x, z: s.j.z }, a = s.j.yaw, g = { s, i, a, dt: 1 / 60, rise: 0, drop: 0, step: 0, air: 0, climb: 0 }
  g.at = (f, l = 0) => ({ x: o.x + Math.sin(a) * f + Math.cos(a) * l, z: o.z - Math.cos(a) * f + Math.sin(a) * l })
  g.f = (p = s.j) => (p.x - o.x) * Math.sin(a) - (p.z - o.z) * Math.cos(a)
  g.l = (p = s.j) => (p.x - o.x) * Math.cos(a) + (p.z - o.z) * Math.sin(a)
  g.box = (f, w, d, h, deck = false, turn = 0, l = 0, lo = 2) => { const p = g.at(f, l); return { ...p, r: Math.hypot(w, d), h: 3 + h, parts: [part(p.x, p.z, w, d, 0, Math.PI - a + turn, lo, 3 + h, deck)] } }
  s.paused = false; s.combat.mobs = []; s.field.done = true
  if (land) s.floor = (p) => land(g.f(p), g.l(p))
  s.barriers = solids(g); s.y = s.floor(s.j)
  g.go = (z = 1, x = 0, sprint = true) => { i.z = z; i.x = x; if (sprint) i.keys.add('sprint'); else i.keys.delete('sprint') }
  g.run = (n, each) => { for (let k = 0; k < n; k++) {
    if (g.breath !== undefined) s.j.stamina = g.breath
    const y = s.y, p = { x: s.j.x, z: s.j.z }, flew = s.air > 0
    s.update(g.dt); i.clean()
    g.step = Math.max(g.step, Math.hypot(s.j.x - p.x, s.j.z - p.z))
    if (!(s.vy > 1)) g.rise = Math.max(g.rise, s.y - y)
    if (!flew && s.air === 0) g.drop = Math.max(g.drop, y - s.y)
    if (s.air > 0) g.air++
    if (s.climb) g.climb++
    if (each?.(k) === false) return
  } }
  return g
}
const near = (a, b, e, what) => assert.ok(Math.abs(a - b) <= e, `${what}: ${a}, not ${b}`)

{ // flat ground is as it was in 0.31: the same keys end in the same place (numbers from commit dca7449)
  const END = [[32.07659,-2.75607,3,5.17625],[48.20709,-1.20852,3,5.858],[8.28303,-6.49777,3,7.44725],[40.8904,-15.34249,3,5.05],[35.57401,-6.47315,3,0],[-1.07971,2.33825,3,2.45],[37.3667,-4.49678,3,9.02],[17.81869,0.39679,3.82681,7.47041]]
  let seed = 11
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), got = []
  for (let n = 0; n < 8; n++) {
    const g = start(), { s, i } = g
    if (n % 3 === 2) g.dt = 1 / 250
    for (let k = 0; k < 24; k++) {
      i.z = rnd() < 0.7 ? 1 : rnd() < 0.5 ? -1 : 0; i.x = rnd() < 0.6 ? 0 : rnd() < 0.5 ? 1 : -1
      for (const key of ['sprint', 'crouch', 'jump']) if (rnd() < (key === 'sprint' ? 0.6 : 0.2)) { if (!i.keys.has(key)) i.down(key) } else if (i.holding(key)) i.up(key)
      if (rnd() < 0.2) i.press.add('dodge')
      g.run(8 + Math.floor(rnd() * 30))
    }
    got.push([g.f(), g.l(), s.y, s.speed].map((v) => +v.toFixed(5)))
  }
  if (process.argv[2] === 'print') { console.log(JSON.stringify(got)); process.exit() }
  END.forEach((e, n) => e.forEach((v, k) => near(got[n][k], v, 2e-5, `flat run ${n}, value ${k}`)))
  assert.equal(END.length, 8)
}
{ // up a slope slower, down it a little faster, and never a jolt
  const pace = (grade, sprint = true) => { const g = start((f) => 60 + grade * Math.max(0, f - 2)); g.breath = 100; g.go(1, 0, sprint); g.run(120); const f = g.f(); g.run(60); assert.ok(g.rise < MAX && g.drop < MAX && !g.air && !g.climb, `grade ${grade}: +${g.rise} -${g.drop} air ${g.air}`); return g.f() - f }
  const v = [-0.6, -0.3, 0, 0.3, 0.6, 0.9, 1.1].map((m) => pace(m))
  near(v[2], 8.8, 0.02, 'sprint'); near(pace(0, false), 5.05, 0.02, 'walk')
  for (let k = 1; k < v.length; k++) assert.ok(v[k] < v[k - 1], `speeds ${v}`)
  assert.ok(v[0] < 8.8 * 1.12 && v[6] > 8.8 * 0.45, `speeds ${v}`)
  const g = start((f, l) => 20 + 1.2 * Math.sin(f * 0.5) * Math.cos(l * 0.3) + 0.3 * Math.sin(f * 2)); g.breath = 100; g.go(); let was = 0, jump = 0
  g.run(300, (k) => { if (k > 60) jump = Math.max(jump, Math.abs(g.s.speed - was)); was = g.s.speed })
  assert.ok(!g.air && jump <= 0.5, `bumps: speed changes by ${jump} in a tick, ${g.air} ticks in the air`)
}
for (const grade of [1.3, 1.73, 3, 4.7]) { // over 50 degrees: in no direction on foot, by no trick
  for (const deg of [0, 30, 60, 75, 85]) {
    const a = (deg * Math.PI) / 180, go = (breath, each) => { const g = start((f) => 20 + grade * Math.max(0, f - 2)); g.breath = breath; g.go(Math.cos(a), Math.sin(a)); g.run(240, each && ((k) => each(g, k))); return g }
    const tired = go(0.1)
    assert.ok(tired.s.y < 20.45 && !tired.climb, `grade ${grade} at ${deg} without breath: ${tired.s.y - 20} m up`)
    const roll = go(0.1, (g, k) => { if (k % 40 === 30) { g.i.z = g.i.x = 0; g.s.j.stamina = 50; g.i.press.add('dodge') } if (k % 40 === 39) g.go(Math.cos(a), Math.sin(a)) })
    assert.ok(roll.s.y < 20.45 && roll.rise < MAX, `grade ${grade} at ${deg} rolling: ${roll.s.y - 20} m up, ${roll.rise} in a tick`)
    const hop = go(0.1, (g, k) => { if (k % 25 === 20) g.i.press.add('jump') })
    assert.ok(hop.s.y < 22.2, `grade ${grade} at ${deg} hopping: ${hop.s.y - 20} m up`)
    const climb = go(100), high = climb.s.y - 20
    assert.ok(high <= 3.85 * 4 && climb.rise < MAX && (high < 1 || climb.climb > 60), `grade ${grade} at ${deg} climbing: ${high} m up in ${climb.climb} climbing ticks`)
    if (deg === 0) { assert.ok(high > 9, `climbs ${high} m`); const spent = start((f) => 20 + grade * Math.max(0, f - 2)); spent.go(); spent.run(240); assert.ok(spent.s.j.stamina < 75, 'climbing costs breath') }
  }
  const g = start((f) => 40 - grade * f); g.run(60)
  assert.ok(g.f() > 1 && !g.air && g.s.y < 40 - grade, `stands on ${grade}: slid ${g.f()} m, air ${g.air}`)
}
{ const g = start((f) => 40 - 1.1 * f); g.run(60); near(g.f(), 0, 1e-9, 'stands still on what can be walked') }
for (const grade of [0.6, 1.1, 1.5, 2]) for (const sprint of [false, true]) { // down a slope the feet stay on it
  const g = start((f) => 60 - grade * Math.max(0, f - 2)); g.breath = 100; const hp = g.s.j.hp; g.go(1, 0, sprint); g.run(240)
  assert.ok(!g.air && g.drop < MAX && g.s.j.hp === hp, `down ${grade}: ${g.air} ticks in the air, ${g.drop} m in one`)
}
for (const h of [0.2, 0.41, 0.46, 0.86, 2, 20]) for (const way of ['walk', 'sprint', 'roll', 'askew']) { // one riser across the way
  const g = start((f) => (f > 3 ? 3 + h : 3)); if (way !== 'roll') g.go(way === 'askew' ? 0.8 : 1, way === 'askew' ? 0.6 : 0, way !== 'walk')
  g.run(100, (k) => { if (way === 'roll' && k % 30 === 5) g.i.press.add('dodge') })
  if (h < STEP) assert.ok(g.f() > 5 && g.s.y === 3 + h && g.rise <= 0.2, `step ${h}, ${way}: at ${g.f()}, ${g.rise} m in a tick`)
  else { assert.ok(g.f() < 2.95 && g.s.y === 3 && !g.climb, `riser ${h}, ${way}: at ${g.f()}, ${g.s.y - 3} up`); if (way === 'askew') assert.ok(g.l() > 3, `goes along it: ${g.l()}`) }
}
{ // a riser to jump on; one too high stays closed in the air too
  const up = (h) => { const g = start((f) => (f > 3 ? 3 + h : 3)); g.go(); g.run(140, () => { if (g.f() > 1.4 && g.f() < 2.7 && g.s.air === 0) g.i.down('jump') }); return g }
  const low = up(0.86), high = up(3)
  assert.ok(low.f() > 5 && low.s.y >= 3.86 - 1e-9 && low.rise < MAX, `0.86: ${low.f()}`); assert.ok(high.f() < 2.95 && high.rise < MAX, `3 m: ${high.f()}`)
}
for (const h of [0.3, 0.41]) { const g = start((f) => (f > 3 ? 5 - h : 5)); g.go(); g.run(60); assert.ok(!g.air && g.drop < 0.25, `down a step of ${h}: ${g.air} air, ${g.drop}`) }
for (const h of [0.5, 3]) { const g = start((f) => (f > 3 ? 5 - h : 5)); g.go(1, 0, false); g.run(100); assert.ok(g.air > 8 && g.s.y === 5 - h, `ledge of ${h}: ${g.air} ticks of fall`) }
for (const [rise, run] of [[0.17, 0.28], [0.2, 0.35], [0.4, 0.6]]) for (const dir of [1, -1]) for (const sprint of [false, true]) for (const solid of [false, true]) { // stairs, as land and as solids
  const h = (f) => 20 + dir * rise * Math.max(0, Math.min(12, Math.floor((f - 2) / run) + 1))
  const g = solid ? start(() => 0, (g) => Array.from({ length: 80 }, (_, k) => { const f = 2 + (k - 20) * run, p = g.at(f + run / 2), top = h(f + 0.01); return { ...p, r: 3, h: top, parts: [part(p.x, p.z, 3, run / 2, 0, Math.PI - g.a, -1, top, true)] } })) : start(h)
  g.s.y = 20; g.breath = 100; g.go(1, 0, sprint); let t = 0, off = 0
  g.run(400, () => { if (g.f() > 2 && g.f() < 2 + 12 * run) t++; off = Math.max(off, Math.abs(g.s.y - h(g.f()))); return g.f() < 3 + 12 * run })
  const speed = (12 * run) / (t / 60), what = `stairs ${rise}/${run} ${dir > 0 ? 'up' : 'down'} ${sprint ? 'sprint' : 'walk'} ${solid ? 'solid' : 'land'}`
  assert.ok(!g.air && !g.climb && g.rise < 0.25 && g.drop < 0.25 && off < 0.3, `${what}: air ${g.air}, +${g.rise} -${g.drop}, feet off by ${off}`)
  assert.ok(speed > (sprint ? 6 : 3.4), `${what}: ${speed} m/s`)
}
const N = 17, dome = []
for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) { const d = Math.hypot(i / 8 - 1, k / 8 - 1); dome.push(d < 0.95 ? Math.sqrt(1 - d * d) : -0.5) }
const M = mould(N, 1, -0.5, dome)
for (const size of [0.6, 1.2, 2.5, 5]) for (const off of [0, 0.5, 0.8, 0.95]) { // down on a rock: on its top she stands, on its flank she slides off
  const g = start(() => 3, (g) => { const p = g.at(0); return [{ ...p, r: size, h: 3 + size, parts: [rock(M, p.x, 3, p.z, 0.4, size)] }] }), p = g.at(off * size)
  g.s.j.x = p.x; g.s.j.z = p.z; g.s.y = 6 + size; g.s.air = 0.3; g.run(160)
  assert.ok(g.step <= 0.31, `rock ${size} at ${off}: thrown ${g.step} m in a tick`)
  if (off <= 0.5) assert.ok(g.s.y > 3 + size * 0.8, `rock ${size} at ${off}: at ${g.s.y - 3}`)
  if (off > 0.9 && size > 1) assert.equal(g.s.y, 3, `rock ${size} at ${off}`)
  assert.ok(deepest(g.s.near(g.s.j), g.s.j.x, g.s.j.z, g.s.y, HERO) < 0.05, `rock ${size} at ${off}: ends inside`)
}
for (const r of [0.3, 2, 5]) { // what has no deck carries nobody, and nobody falls into it
  const g = start(() => 3, (g) => [{ ...g.at(0.2), r, h: 5 }]); g.s.y = 9; g.s.air = 0.3; let low = 9
  g.run(240, () => { if (Math.hypot(g.f() - 0.2, g.l()) < r) low = Math.min(low, g.s.y) })
  assert.ok(low >= 5 && g.s.y === 3 && g.step <= 0.31, `post ${r}: ${low}, ends at ${g.s.y}, ${g.step} m in a tick`)
}
{ // vault: walls and boxes too, over all of the top, and only where there is room behind and above
  const go = (...list) => { const g = start(() => 3, (g) => list.map((o) => o(g))); let under = 0; g.vaults = 0; g.go(); g.run(110, () => { if (g.s.act?.id !== 'vault') return; g.vaults++; for (const o of g.s.near(g.s.j)) if (o.lo < g.s.y + 1 && gap(o, g.s.j.x, g.s.j.z) < 0) under = Math.max(under, topAt(o, g.s.j.x, g.s.j.z) - STEP - g.s.y) }); assert.ok(under < 0.02 && g.rise < MAX, `feet ${under} m in the top`); return g }
  const over = { post: (g) => ({ ...g.at(4), r: 0.5, h: 4 }), wall: (g) => g.box(4, 3, 0.1, 1), askew: (g) => g.box(4, 3, 0.1, 1, false, 0.6), box: (g) => g.box(4, 0.5, 0.5, 0.8, true, 0.3), bench: (g) => g.box(5, 1, 1.3, 0.7), high: (g) => g.box(4, 1, 0.3, 1.4) }
  for (const [name, o] of Object.entries(over)) { const g = go(o); assert.ok(g.vaults > 10 && g.f() > 7 && g.s.y === 3, `vault over ${name}: ${g.vaults} ticks, at ${g.f()}`) }
  const shut = { tall: [(g) => g.box(4, 1, 0.3, 1.8)], long: [(g) => g.box(6, 1, 2.5, 0.7)], 'wall behind': [over.wall, (g) => g.box(5, 3, 0.1, 4)], beam: [over.wall, (g) => g.box(4, 3, 0.2, 3, false, 0, 0, 4.8)] }
  for (const [name, list] of Object.entries(shut)) { const g = go(...list); assert.ok(!g.vaults && g.f() < 5, `no vault, ${name}: ${g.vaults} ticks, at ${g.f()}`) }
}
{ // a lunge is a step along the whole way
  const spot = (list, land) => { const g = start(land, list); const to = g.s.lungeSpot(g.at(1.8)); return to && g.f(to) }
  near(spot(() => []), 1.8, 1e-9, 'open ground')
  for (const r of [0.05, 0.2, 0.5]) assert.ok(spot((g) => [{ ...g.at(1), r, h: 9 }]) < 1, `through a post of ${r}`)
  assert.ok(spot((g) => [g.box(1, 3, 0.04, 2)]) < 0.7, 'through a thin wall')
  assert.ok((spot(() => [], (f) => (f > 1 ? 4 : 3)) ?? 0) < 1, 'up a riser'); assert.equal(spot(() => [], (f) => 3 + 1.6 * Math.max(0, f)), null, 'up a cliff')
}
{ // wall kick: off the real side of a box, straight away from it; an empty circle gives nothing
  const g = start(() => 3, (g) => [g.box(3.4, 4, 0.2, 6, false, 0.5)]); g.go(); g.run(30, () => g.f() < 1.5); g.i.press.add('jump'); g.run(14); g.i.press.add('jump'); g.i.z = 0; g.run(1)
  assert.equal(g.s.act?.id, 'kick'); const o = g.s.barriers[0].parts[0], d = gap(o, g.s.j.x, g.s.j.z); g.run(8); assert.ok(gap(o, g.s.j.x, g.s.j.z) > d + 0.6, 'away from the side')
  const e = start(() => 3, (g) => [{ ...g.box(3, 0.2, 0.2, 6, false, 0, 3), ...g.at(3), r: 3.5 }]); e.go(); e.run(10); e.i.press.add('jump'); e.run(14); e.i.press.add('jump'); e.i.z = 0; e.run(1); assert.notEqual(e.s.act?.id, 'kick', 'kicked off nothing')
}
{ // the solids of a place come later than the hero: once they are there she is on free ground, or on the top she stood on
  const inside = start(), j = inside.s.j; inside.run(3)
  inside.s.barriers = [{ ...inside.at(0.3), r: 2, h: 9 }]; inside.run(1)
  assert.ok(deepest(inside.s.near(j), j.x, j.z, inside.s.y, HERO) < 0.01 && dist(j, inside.at(0)) < 2.6, 'led out of a tower at once'); const x = j.x; inside.run(5); near(j.x, x, 1e-9, 'one time')
  const deck = (g) => g.box(0, 2, 2, 1.2, true), on = start(); on.run(3); on.s.barriers = [deck(on)]; on.run(1); assert.ok(on.s.y === 4.2 && on.f() === 0, `on the top: ${on.s.y}`)
  on.s.barriers = []; on.run(20); assert.equal(on.s.y, 4.2, 'kept up while the solids are away'); on.s.barriers = [deck(on)]; on.run(20); assert.equal(on.s.y, 4.2, 'and on them again')
  on.s.barriers.push({ ...on.at(9), r: 1, h: 9 }); on.run(5); assert.equal(on.s.y, 4.2, 'a longer list changes nothing')
  on.s.barriers.splice(0, 1); on.run(60); assert.equal(on.s.y, 3, 'a top that is gone carries nobody')
  const full = start(() => 3, (g) => [...Array(9)].map((_, k) => ({ ...g.at((k % 3) - 1, Math.floor(k / 3) - 1), r: 0.8, h: 9 }))), at = full.at(0); full.s.warp(at, 0); assert.ok(deepest(full.s.near(full.s.j), full.s.j.x, full.s.j.z, full.s.y, HERO) <= 0.03 && dist(full.s.j, at) < 5, 'a warp into a crowd of posts finds a free place')
}
for (const side of [-2.5, 2.5]) for (const turn of [0, 0.3, 0.7, 1.2]) { // along a crest (side -) or a gully the land falls or rises on both sides: it is as steep as the way along it
  const land = (f, l) => { const u = f * Math.cos(turn) + l * Math.sin(turn), v = l * Math.cos(turn) - f * Math.sin(turn), up = Math.max(0, u - 2); return 40 + 1.6 * up + side * Math.min(Math.abs(v), 1.2) * Math.min(1, up) }
  for (const hop of [false, true]) for (const breath of [0.1, 100]) {
    const g = start(land), what = `${side < 0 ? 'crest' : 'gully'} at ${turn}, breath ${breath}${hop ? ', hopping' : ''}`; g.s.j.yaw = g.s.facing = g.a + turn; g.breath = breath; g.go(); let top = 0
    g.run(240, (k) => { if (hop && k % 6 === 0) g.i.press.add('jump'); top = Math.max(top, g.s.y - 40) })
    assert.ok(breath > 1 ? top <= 4.3 * 4 : top < (hop ? 2.2 : 0.6), `${what}: ${top} m up`); assert.ok(g.rise < MAX, `${what}: ${g.rise} m in a tick`)
  }
}
for (const dt of [1 / 60, 1 / 250]) for (const pause of [0, 0.05, 0.1, 0.2, 0.5]) for (const keys of ['jump', 'roll', 'both']) for (const breath of [100, 0]) { // no mashing of keys climbs faster than she climbs, at any frame rate, nor on next to no breath
  const g = start((f) => 20 + 1.6 * Math.max(0, f - 2)), every = Math.max(1, Math.round(pause / dt)), what = `climbing with ${keys} each ${pause} s at ${Math.round(1 / dt)}${breath ? '' : ', nearly out of breath'}`; g.dt = dt; if (breath) g.breath = breath; else g.s.j.stamina = 15; g.go(1, 0, breath > 0); let low = 0
  g.run(Math.round(4 / dt), (k) => { if (keys !== 'roll' && k % every === 0) g.i.press.add('jump'); if (keys !== 'jump' && k % every === (every > 1 ? 1 : 0)) g.i.press.add('dodge'); low = Math.max(low, g.s.floor(g.s.j) - g.s.y) })
  assert.ok(g.s.y - 20 < (breath ? 3.85 * 4 : 8), `${what}: ${g.s.y - 20} m up in 4 s`); assert.ok(low < 0.03, `${what}: feet ${low} m under the ground`)
}
for (const bend of [0, 0.5, 0.8, 1.1]) for (const way of ['sprint', 'roll', 'hop']) { // a slope that gets steeper, slowly or at a bend, is still no step: the feet stay on it
  const land = (f) => 20 + (bend ? bend * Math.max(0, f - 1) : 0.09 * Math.max(0, f - 1) * Math.max(0, f - 1)), g = start((f) => land(Math.min(f, 7))); g.breath = 100; if (way !== 'roll') g.go(); let under = 0
  g.run(100, (k) => { if (way !== 'sprint' && k % 30 === 5) g.i.press.add(way === 'roll' ? 'dodge' : 'jump'); under = Math.max(under, g.s.floor(g.s.j) - g.s.y) })
  assert.ok(under < 0.03, `${way} up a hollow slope${bend ? ' bent to ' + bend : ''}: feet ${under} m under the ground`)
}
for (const same of [false, true]) { // from a deck aboard, out to sea where no solids are, and off: she floats and dives, whether the empty list is a new one each tick or one that stays. Nothing keeps her up, nothing drops her on the sea bed
  const g = start(null, (g) => [{ ...g.at(0), r: 3, h: 9, parts: [part(g.at(0).x, g.at(0).z, 2, 2, 0, 0, -9, ground(g.at(0)) + 1.2, true)] }]), { s, i } = g, sea = (n) => { for (let k = 0; k < n; k++) { s.combat.mobs = []; if (!same || s.barriers.length) s.barriers = []; s.j.stamina = 100; s.update(1 / 60); i.clean() } }
  s.y = s.footing(s.j, 9); g.run(5); assert.ok(s.y > s.floor(s.j) + 1, 'stands on the deck'); if (same) { sea(5); assert.ok(s.y > s.floor(s.j) + 1, 'kept up on it') }
  s.board(0, { x: 700, z: -400 }, 0); sea(30); assert.ok(s.floor(s.j) < -10, 'deep water'); s.leave(); assert.ok(s.swimming && s.y > -0.9, `off the boat at ${s.y}`)
  g.go(); sea(240); assert.ok(s.swimming && s.speed < 5.6, `at sea: ${s.speed} m/s, y ${s.y}`)
  i.keys.add('dive'); sea(180); assert.ok(s.diving && s.y < -4, `dives to ${s.y}`)
  s.position(); assert.ok(s.swimming && s.y > -0.9, `a save made at sea: at ${s.y}`)
}
{ // caught in the side of a rock and rolling out of it: led out and rolling together are no throw
  const g = start(() => 3, (g) => [{ ...g.at(-2.2, 0.4), r: 2, h: 9 }]); g.run(5); const p = g.at(-0.2); g.s.j.x = p.x; g.s.j.z = p.z; g.step = 0; g.i.press.add('dodge'); g.run(30)
  assert.ok(g.step <= 0.31 && g.f() > 2, `rolls out of a rock: ${g.step} m in a tick, at ${g.f()}`)
}
{ // the real land: the temple's terraces are not walked up from the side, its ramp is; nobody walks into a hillside faster than she climbs
  let seed = 3
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
  for (let n = 0; n < 60; n++) {
    const g = start(null), { s } = g, a = n % 8; let p
    do p = place(a, (rnd() - 0.5) * 200, (rnd() - 0.5) * 260); while (ground(p) < 0.4)
    Object.assign(s.j, p); s.y = s.floor(s.j); s.j.yaw = s.facing = rnd() * 6.283; g.breath = n % 3 ? 100 : 0.1; g.go(1, n % 4 ? 0 : 0.5, n % 5 > 0)
    let over = 0; g.run(240, (k) => { if (k % 60 === 40 && n % 2) g.i.press.add('dodge'); if (s.swimming) return false; over = Math.max(over, s.floor(s.j) - s.y) })
    assert.ok(g.rise < MAX && g.drop < MAX && over < MAX, `island ${a}, run ${n}: +${g.rise} -${g.drop}, ${over} m under the ground`)
  }
}
console.log('Walking: flat ground unchanged, slopes, cliffs, risers, ledges, stairs, rocks, posts, vaults, lunges, wall kicks, places that load late, real land.')

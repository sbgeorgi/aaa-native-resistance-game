// Hulls, swimmers and divers against rock, pier, shore and the sunken works: nothing overlaps by more than 0.15 m and nobody sticks.
// Seeded, no clock. `node tools/hull-check.cjs` (add `report` to print every number without failing)
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module'), assert = require('assert/strict')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9, esModuleInterop: true, resolveJsonModule: true }, fileName: f }).outputText, f)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const pen = new Proxy({}, { get: () => () => pen })
globalThis.document = { createElement: () => ({ getContext: () => pen }) }
const g = (n) => require(path.join(src, 'game', n))
const W = g('world.ts'), S = g('solids.ts'), { Simulation } = g('simulation.ts'), { fresh } = g('journey.ts'), { defaults } = g('catalog.ts'), H = g('water/hull.ts')
const report = process.argv[2] === 'report', failed = []
const want = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed.push(what) }

class Pad {
  keys = new Set(); press = new Set(); release = new Set(); x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; flick = { x: 0, z: 0 }; axis = { x: 0, z: 0 }
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  down(k) { if (!this.keys.has(k)) this.press.add(k); this.keys.add(k) } up(k) { this.keys.delete(k) } reset() { this.keys.clear(); this.press.clear() } clean() { this.press.clear(); this.release.clear() }
}
function world(site, barriers = []) {
  const pad = new Pad(), j = fresh({ ...defaults })
  Object.assign(j, W.place(site, 0, -6))
  const s = new Simulation(j, pad, () => {})
  s.barriers = barriers
  s.traffic.resolve = () => false
  s.step = (dt = 1 / 60) => { s.paused = false; s.move(dt); s.time += dt; pad.clean() }
  s.pad = pad
  return s
}

// The outline as drawn (measured off the models), kept here so that the check does not trust the rules' own points
const CANOE = [[4, .1], [3, .55], [2, 1.98], [-2, 1.98], [-3, .6], [-4, .1]], LAUNCH = [[4.4, .8], [3, 1.15], [1, 1.29], [-2, 1.26], [-4.4, 1]]
const CARAVEL = [[12, .3], [10, 1.6], [8, 2.7], [6, 3.2], [2, 3.55], [0, 3.6], [-4, 3.5], [-7, 3.3], [-9, 2.65], [-10, 2.15], [-11, .2]]
const FORMS = [[CANOE, 1], [CANOE, 1.09], [CANOE, 1.35], [LAUNCH, 1], [CARAVEL, 1], [CARAVEL, 1.26]]
/** Dense outline, drawn in by 0.15 m: a point of it inside anything is an overlap of more than that */
function rim(type) {
  const [form, size] = FORMS[type], out = [], line = (a, b, c, d) => { const n = Math.ceil(Math.hypot(c - a, d - b) / .2); for (let i = 0; i <= n; i++) out.push([a + (c - a) * i / n, b + (d - b) * i / n]) }
  for (const side of [-1, 1]) for (let i = 0; i + 1 < form.length; i++) line(form[i][0] * size, form[i][1] * size * side, form[i + 1][0] * size, form[i + 1][1] * size * side)
  for (const e of [form[0], form.at(-1)]) line(e[0] * size, -e[1] * size, e[0] * size, e[1] * size)
  return out.map(([a, b]) => { const h = Math.hypot(a, b); return [a - (a / h) * .15, b - Math.sign(b) * Math.min(Math.abs(b), .15)] })
}
const RIMS = FORMS.map((_, t) => rim(t))
const at = (x, z, yaw, a, b) => ({ x: x + Math.sin(yaw) * a + Math.cos(yaw) * b, z: z - Math.cos(yaw) * a + Math.sin(yaw) * b })
/** How many points of the drawn-in outline stand in rock, pier or land */
function inside(s, type) {
  const j = s.j
  let rock = 0, pier = 0, land = 0
  for (const [a, b] of RIMS[type]) {
    const q = at(j.x, j.z, s.boatYaw, a, b)
    if (s.barriers.some((w) => w.parts.some((o) => o.hi > -.25 && S.gap(o, q.x, q.z, -.25) < 0))) rock++
    if (W.onPier(q)) pier++
    if (W.bare(q) >= -.12) land++
  }
  return { rock, pier, land }
}

// ---- rocks: a mould like a boulder's, half a ball of radius 1 ----
const N = 17, top = []
for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) { const x = -1 + i / 8, z = -1 + k / 8, q = 1 - x * x - z * z; top.push(q > 0 ? Math.sqrt(q) : -1) }
const stone = S.mould(N, 1, -1, top)
const boulder = (x, z, size, id) => ({ x, z, r: size, h: size * .7, k: 'boulder', id, parts: [S.rock(stone, x, -size * .3, z, id, size)] })
let seed = 7
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
// open water: deep for 45 m round
const SEA = (() => {
  for (let d = 60; d < 400; d += 10) {
    const p = W.place(0, 0, -d)
    let deep = true
    for (let x = -45; x <= 45; x += 5) for (let z = -45; z <= 45; z += 5) if (W.bare({ x: p.x + x, z: p.z + z }) > -2) deep = false
    if (deep) return p
  }
  throw new Error('no open water')
})()

function sail(s, type, x, z, yaw, speed) {
  Object.assign(s.j, { x, z, aboard: type, yaw, hull: 1e6 })
  s.boatYaw = yaw
  s.sailing = undefined
  s.sailSpeed = speed
  s.marine.reset()
}
/** Sails for `secs`, returns the worst count of outline points inside, the way covered and the turn */
function run(s, type, secs, rudder, watch = 'rock') {
  let worst = 0, way = 0, x = s.j.x, z = s.j.z
  s.pad.z = 1; s.pad.x = rudder
  for (let t = 0; t < secs; t += 1 / 30) {
    s.step(1 / 30)
    const i = inside(s, type)
    worst = Math.max(worst, watch === 'rock' ? i.rock : watch === 'pier' ? i.pier : i.land)
    way += Math.hypot(s.j.x - x, s.j.z - z); x = s.j.x; z = s.j.z
  }
  return { worst, way }
}

// rocks: aimed at, past and round them
for (let type = 0; type < 6; type++) {
  let bad = 0, runs = 0, glance = 0, slid = 0, stuck = 0
  for (let n = 0; n < 60; n++) {
    seed = 1000 + n
    const size = .8 + rnd() * 2.4, th = rnd() * 6.283, off = (rnd() - .5) * 8, rudder = n % 3 === 0 ? (n % 2 ? 1 : -1) : 0
    const rock = boulder(SEA.x, SEA.z, size, 1 + n), s = world(0, [rock]), yaw = th, far = 16 + size
    const from = at(SEA.x, SEA.z, yaw, -far, off)
    sail(s, type, from.x, from.z, yaw, 8)
    if (inside(s, type).rock) continue
    runs++
    const r = run(s, type, 6, rudder)
    if (r.worst) bad++
    // whatever stopped her, she can back off and sail on
    s.pad.z = -1; s.pad.x = 0
    const held = { x: s.j.x, z: s.j.z }
    let most = 0
    for (let t = 0; t < 8 && most < 3; t += 1 / 30) { s.step(1 / 30); most = Math.max(most, Math.hypot(s.j.x - held.x, s.j.z - held.z)) }
    if (most < 3) stuck++
  }
  want(!bad, `type ${type}: rocks: ${bad}/${runs} runs overlap over 0.15 m`)
  want(!stuck, `type ${type}: rocks: ${stuck}/${runs} cannot back off`)
  // a rock that only clips her side is slid along, not stuck on
  const [form, k] = FORMS[type], beam = Math.max(...form.map((f) => f[1])) * k
  for (let n = 0; n < 20; n++) {
    seed = 1500 + n
    const size = .8 + rnd() * 2, off = (n % 2 ? 1 : -1) * (beam + size * .96 - .15 - rnd() * .2), yaw = rnd() * 6.283
    const s = world(0, [boulder(SEA.x, SEA.z, size, 1 + n)]), from = at(SEA.x, SEA.z, yaw, -16 - size - form[0][0] * k, off)
    sail(s, type, from.x, from.z, yaw, 8)
    const r = run(s, type, 6, 0)
    glance++
    const open = world(0)
    sail(open, type, from.x, from.z, yaw, 8)
    if (!r.worst && r.way > run(open, type, 6, 0).way * .6) slid++
  }
  want(slid === glance, `type ${type}: a rock clipping her side is slid along ${slid}/${glance}`)
}
// turning beside a rock: the stern and bow may not swing into it
for (let type = 0; type < 6; type++) {
  let bad = 0, runs = 0, turned = 0
  const [form, size] = FORMS[type], beam = Math.max(...form.map((f) => f[1])) * size
  for (let n = 0; n < 24; n++) {
    seed = 2000 + n
    const side = n % 2 ? 1 : -1, along = (rnd() - .5) * form[0][0] * 1.6 * size, r = .8 + rnd() * 1.5, yaw = rnd() * 6.283
    const p = at(SEA.x, SEA.z, yaw, along, side * (beam + r + .4)), s = world(0, [boulder(p.x, p.z, r, 1 + n)])
    sail(s, type, SEA.x, SEA.z, yaw, 0)
    if (inside(s, type).rock) continue
    runs++
    s.pad.x = n % 4 < 2 ? 1 : -1
    const before = s.boatYaw
    let worst = 0
    for (let t = 0; t < 6; t += 1 / 30) { s.pad.z = 1; s.step(1 / 30); worst = Math.max(worst, inside(s, type).rock) }
    if (worst) bad++
    if (Math.abs(s.boatYaw - before) > .5) turned++
  }
  want(!bad, `type ${type}: turning beside a rock: ${bad}/${runs} swung in`)
  want(turned >= runs * .8, `type ${type}: turning beside a rock: ${turned}/${runs} still came round`)
}
// shore: sail in on every side of three islands, then hold the rudder over
for (const type of [0, 3, 4, 5]) {
  let bad = 0, runs = 0
  for (const site of [0, 4, 6]) for (let k = 0; k < 12; k++) {
    const a = W.islands[site], th = k * Math.PI / 6, s = world(site)
    let d = Math.max(a.rx, a.rz) * 1.4
    while (d > 0 && W.bare({ x: a.x + Math.sin(th) * d, z: a.z - Math.cos(th) * d }) < -.12) d -= 1
    const yaw = th + Math.PI
    sail(s, type, a.x + Math.sin(th) * (d + 30), a.z - Math.cos(th) * (d + 30), yaw, 7)
    if (inside(s, type).land) continue
    runs++
    const one = run(s, type, 5, 0, 'land'), two = run(s, type, 6, k % 2 ? 1 : -1, 'land')
    if (one.worst || two.worst) bad++
  }
  want(!bad, `type ${type}: shore: ${bad}/${runs} runs overlap over 0.15 m`)
}
// pier: abeam and on a slant, from both sides
for (const type of [0, 3, 4]) {
  let bad = 0, runs = 0
  for (let site = 0; site < 4; site++) for (const side of [-1, 1]) for (const slant of [-.5, 0, .5]) {
    const s = world(site), from = W.place(site, side * 22, -12), yaw = side * -Math.PI / 2 + slant
    sail(s, type, from.x, from.z, yaw, 6)
    if (inside(s, type).pier || inside(s, type).land) continue
    runs++
    if (run(s, type, 6, 0, 'pier').worst) bad++
  }
  want(!bad, `type ${type}: pier: ${bad}/${runs} runs overlap over 0.15 m`)
}
// leaving a hull with rocks all round her: never into one
for (const type of [0, 3, 4]) {
  let bad = 0
  for (let n = 0; n < 60; n++) {
    seed = 3000 + n
    const list = []
    for (let k = 0; k < 14; k++) { const a = rnd() * 6.283, d = 2 + rnd() * 9; list.push(boulder(SEA.x + Math.sin(a) * d, SEA.z + Math.cos(a) * d, .7 + rnd() * 1.6, k + 1)) }
    const s = world(0, list)
    sail(s, type, SEA.x, SEA.z, rnd() * 6.283, 0)
    s.leave()
    if (S.push(s.near(s.j), { x: s.j.x, z: s.j.z }, s.y, S.HERO)) bad++
  }
  want(!bad, `type ${type}: leaving: ${bad}/60 put her inside a rock`)
}
// calling a vessel beside rocks and the pier: the hull comes to lie clear
/** Swims at p and takes the "Call your vessel" key */
function call(s, type, p, yaw) {
  Object.assign(s.j, { x: p.x, z: p.z, yaw, moored: null })
  s.j.ship.type = type
  s.swimming = true; s.diving = false; s.dockTimer = 0
  s.seek(0)
  if (s.prompt?.label !== 'Call your vessel') return false
  s.prompt.use()
  return true
}
for (const type of [0, 3, 4]) {
  let bad = 0, runs = 0
  for (let n = 0; n < 30; n++) {
    seed = 4000 + n
    const s = world(0, [boulder(SEA.x + (rnd() - .5) * 6, SEA.z + (rnd() - .5) * 6, 1 + rnd() * 2, 1)])
    if (call(s, type, SEA, rnd() * 6.283)) { runs++; if (inside(s, type).rock) bad++ }
    const t = world(n % 4), p = W.place(n % 4, (n % 2 ? 1 : -1) * 3, -8 - n % 6)
    if (call(t, type, p, rnd() * 6.283)) {
      const i = inside(t, type)
      runs++
      if (i.pier || i.land) bad++
    }
  }
  want(!bad && runs >= 30, `type ${type}: calling: ${bad}/${runs} hulls lie in rock, pier or land`)
}

// swimmers among crowded rocks: the real tick never leaves her inside one, and some heading always gets her out
{
  let bad = 0, stuck = 0, runs = 0
  for (let n = 0; n < 60; n++) {
    const c = { x: SEA.x + (rnd() - .5) * 20, z: SEA.z + (rnd() - .5) * 20 }
    const rocks = Array.from({ length: 7 }, (_, i) => boulder(c.x + (rnd() - .5) * 7, c.z + (rnd() - .5) * 7, .6 + rnd() * 1.4, 'w' + n + '.' + i))
    const s = world(0, rocks), j = s.j, th = rnd() * 6.283
    Object.assign(j, { x: c.x + Math.sin(th) * 9, z: c.z - Math.cos(th) * 9, hp: 1e6 })
    s.swimming = true; s.y = -.74
    let worst = false
    const go = (dir, secs) => {
      j.yaw = dir; s.pad.z = 1
      for (let t = 0; t < secs; t += 1 / 30) {
        s.step(1 / 30)
        if (rocks.some((w) => w.parts.some((o) => o.hi > s.y && o.lo < s.y + 1 && S.gap(o, j.x, j.z, Math.max(s.y, -.25)) < S.HERO.r - .15))) worst = true
      }
    }
    go(th + Math.PI + (rnd() - .5) * .6, 4)
    const from = { x: j.x, z: j.z, y: s.y }
    let off = 0
    for (let d = 0; d < 8 && off < 2; d++) {
      Object.assign(j, { x: from.x, z: from.z }); s.y = from.y
      go(th + d * Math.PI / 4, 1.5)
      off = Math.hypot(j.x - from.x, j.z - from.z)
    }
    runs++
    if (worst) bad++
    if (off < 2) stuck++
  }
  want(!bad, `swimmers: ${bad}/${runs} runs among rocks overlap over 0.15 m`)
  want(!stuck, `swimmers: ${stuck}/${runs} stuck between rocks`)
}

// the pier as the village builds it (deck and posts from shapes.ts, the plank up from the beach)
const { shape, around, height } = g('shapes.ts')
function pier(site) {
  const at = W.place(site, 0, 2.44), up = W.place(site, 0, 2.72), deck = shape('pier', at.x, 0, at.z, Math.PI / 2, 1)
  return [{ x: at.x, z: at.z, r: around(deck, at.x, at.z), h: height(deck), parts: deck }, { x: up.x, z: up.z, r: 1.6, h: .79, parts: [S.part(up.x, up.z, 1.57, .28, 0, 0, .3, .79, true)] }]
}
/** Hold forward on a heading; `watch` sees every tick */
function walk(s, yaw, secs, watch) {
  s.j.yaw = yaw; s.pad.z = 1
  for (let t = 0; t < secs; t += 1 / 30) { s.step(1 / 30); if (watch) watch() }
  s.pad.z = 0
}
// swimmers under and beside the pier: some heading always gets her out
{
  let stuck = 0, runs = 0
  for (const site of [0, 4, 6]) {
    const s = world(site, pier(site)), j = s.j
    for (const x of [-2.6, -1.2, 0, 1.2, 2.6]) for (let z = -15; z <= 1; z += 2) {
      const from = W.place(site, x, z)
      if (W.bare(from) > -.9) continue
      let off = 0
      for (let d = 0; d < 8 && off < 2; d++) {
        Object.assign(j, { x: from.x, z: from.z, hp: 1e6 }); s.swimming = true; s.y = -.74
        walk(s, d * Math.PI / 4, 1.5)
        off = Math.hypot(j.x - from.x, j.z - from.z)
      }
      runs++
      if (off < 2) stuck++
    }
  }
  want(runs > 20 && !stuck, `swimmers: ${stuck}/${runs} stuck under or beside the pier`)
}
// the deck carries a walker, the space under it takes a swimmer and a diver, and there is a way up
{
  let deck = 0, back = 0, side = 0, cross = 0, under = 0, dive = 0, climb = 0, ashore = 0, load = 0
  const sites = [0, 1, 2, 3, 4, 5, 6, 7]
  for (const site of sites) {
    const s = world(site, pier(site)), j = s.j, zero = W.place(site, 0, 0), dx = () => j.x - zero.x, z = () => j.z - zero.z
    const stand = (x, v, y) => { Object.assign(j, W.place(site, x, v), { hp: 1e6, stamina: 100 }); s.y = y ?? s.footing(j, s.floor(j)); s.swimming = s.diving = false; s.vx = s.vz = s.vy = s.air = 0; s.slideFrom = null }
    stand(0, 5)
    walk(s, 0, 2) // 3 s in all: the planks end 18 m on
    let low = 9
    walk(s, 0, 1, () => { low = Math.min(low, s.y) })
    if (z() < -6 && Math.abs(s.y - 1.17) < .02 && low > 1.1) deck++
    walk(s, Math.PI, 6)
    if (z() > 3.5 && s.y > .3) back++
    stand(-3.5, 1.5)
    let worst = false
    walk(s, Math.PI / 2, 2, () => { if (S.deepest(s.near(j), j.x, j.z, s.y, S.HERO) > .15) worst = true })
    if (!worst && s.y < .8 && dx() < -1.3) side++
    stand(-4, -9, -.74); s.swimming = true
    let high = -9
    walk(s, Math.PI / 2, 4, () => { high = Math.max(high, s.y) })
    if (dx() > 3 && high < 0) cross++
    let smooth = true
    for (const [x, v] of [[0, -9], [.8, -9], [-1.2, -12]]) { // towards the beach under the planks: she turns back where she could not stand, nothing throws her out
      stand(x, v, -.74); s.swimming = true
      let was = { x: j.x, z: j.z }
      walk(s, Math.PI, 6, () => { if (Math.hypot(j.x - was.x, j.z - was.z) > .2 || Math.abs(dx()) > 1.4) smooth = false; was = { x: j.x, z: j.z } })
      if (z() < -5) smooth = false
    }
    if (smooth) under++
    stand(0, -9, -2.4); s.swimming = true; s.breath = s.maxBreath
    let top = -9
    for (let t = 0; t < 4; t += 1 / 30) { s.step(1 / 30); top = Math.max(top, s.y) }
    walk(s, -Math.PI / 2, 2)
    if (!s.diving && top > -1 && dx() < -2) dive++
    stand(2.3, -8, -.74); s.swimming = true; s.dockTimer = 0
    s.step(1 / 30); s.refresh(); s.seek(0) // the prompt is made there
    if (s.prompt?.label === 'Climb onto the pier') {
      s.prompt.use()
      for (let t = 0; t < 1.5; t += 1 / 30) s.step(1 / 30)
      if (!s.swimming && Math.abs(s.y - 1.17) < .02 && Math.abs(dx()) < 1.57) climb++
    }
    stand(0, -13)
    s.board(0, W.place(site, 4.5, -11), 0); s.leave()
    if (Math.abs(s.y - 1.17) < .02 && Math.abs(dx()) < 1.57) ashore++
    Object.assign(j, W.place(site, 0, -11), { aboard: -1 })
    s.position()
    if (Math.abs(s.y - 1.17) < .02) load++
  }
  const n = sites.length
  want(deck === n, `pier: walked from the beach along the deck on ${deck}/${n} islands`)
  want(back === n, `pier: walked back ashore on ${back}/${n}`)
  want(side === n, `pier: its side stops a walker on the beach on ${side}/${n}`)
  want(cross === n, `pier: a swimmer passes under it on ${cross}/${n}`)
  want(under === n, `pier: a swimmer under it comes to the beach without a throw on ${under}/${n}`)
  want(dive === n, `pier: a diver under it surfaces and swims out on ${dive}/${n}`)
  want(climb === n, `pier: a swimmer at its side climbs up on ${climb}/${n}`)
  want(ashore === n, `pier: stepping off a vessel stands her on the deck on ${ashore}/${n}`)
  want(load === n, `pier: a save on the deck loads on the deck on ${load}/${n}`)
}

// ---- divers and the sunken works ----
const { deepSites, deepThings } = g('deep-sites.ts')
const DIVER = { r: .4, tall: .8 }
/** Is the diver's body more than 0.15 m into a solid box? */
const sunk = (list, p, y) => list.some((o) => S.gap(o, p.x, p.z) < DIVER.r - .15 && o.lo < y + DIVER.tall - .15 && o.hi > y + .15)
{
  let bad = 0, runs = 0, stuck = 0, finds = 0, unreached = 0, works = 0
  for (const id of [0, 1, 2, 3, 4, 8, 9, 12, 22]) {
    const sites = deepSites(id), things = deepThings(id), s = world(id)
    s.deep.near = sites
    for (const a of sites) {
      const list = s.deep.solids(a)
      if (!list.length) continue
      works++
      for (const up of [.3, .9, 2, 3.2]) for (let k = 0; k < 24; k++) {
        const th = k * Math.PI / 12, side = ((k % 5) - 2) * 1.5, j = s.j
        j.x = a.x + Math.sin(th) * (a.r + 4) + Math.cos(th) * side; j.z = a.z - Math.cos(th) * (a.r + 4) + Math.sin(th) * side
        const y = () => s.deep.floorAt(j) + up, go = (dir, secs) => {
          let worst = false, held = 0 // walled() leads her out a short step a tick, so only a body that stays inside counts
          for (let t = 0; t < secs; t += 1 / 30) {
            s.y = y()
            const next = { x: j.x + Math.sin(dir) * 3.5 / 30, z: j.z - Math.cos(dir) * 3.5 / 30 }
            if (!s.deep.walled(next, s.y)) { j.x = next.x; j.z = next.z }
            s.deep.rest()
            held = sunk(s.deep.solids(j), j, s.y) ? held + 1 : 0
            if (held > 10) worst = true
          }
          return worst
        }
        if (s.deep.walled({ x: j.x, z: j.z }, y()) || sunk(s.deep.solids(j), j, y())) continue
        runs++
        if (go(th + Math.PI, 8)) bad++
        // stuck: no heading gets her 2 m off
        const from = { x: j.x, z: j.z }
        let off = 0
        for (let d = 0; d < 8 && off < 2; d++) {
          Object.assign(j, from)
          go(th + d * Math.PI / 4, 1.5)
          off = Math.hypot(j.x - from.x, j.z - from.z)
        }
        if (off < 2) stuck++
      }
      // every find can still be reached: some spot within reach of it is free water
      for (const o of things.filter((t) => t.place === a.id)) {
        finds++
        let ok = false
        for (let k = 0; k < 40 && !ok; k++) {
          const q = { x: o.x + Math.sin(k) * (k % 5) * .55, z: o.z + Math.cos(k) * (k % 5) * .55 }, y = s.deep.floorAt(q) + .9
          ok = !S.push(s.deep.solids(q), { ...q }, y, DIVER)
        }
        if (!ok) unreached++
      }
    }
  }
  want(!bad, `divers: ${bad}/${runs} runs at ${works} sunken works overlap over 0.15 m`)
  want(!stuck, `divers: ${stuck}/${runs} cannot swim back out`)
  want(!unreached, `divers: ${unreached}/${finds} finds cannot be reached`)
}
// the real tick: a diver finning at a wreck's side stays out of it
{
  const nao = deepSites(1).find((p) => p.id === '1:wreck:0'), s = world(1), j = s.j
  s.deep.near = deepSites(1)
  const out = nao.yaw + Math.PI / 2 // across her, from seaward
  Object.assign(j, { x: nao.x + Math.sin(out) * 8 + Math.sin(nao.yaw) * -4, z: nao.z - Math.cos(out) * 8 - Math.cos(nao.yaw) * -4, yaw: out + Math.PI, hp: 1e6 })
  s.swimming = s.diving = true
  s.y = s.deep.floorAt(j) + .9
  s.pad.z = 1; s.pad.down('dive')
  let worst = false, way = 0
  const x = j.x, z = j.z
  for (let t = 0; t < 5; t += 1 / 30) { s.step(1 / 30); if (sunk(s.deep.solids(j), j, s.y)) worst = true }
  way = Math.hypot(j.x - x, j.z - z)
  want(!worst && way > 2, `divers: a real tick beside the nao: ${worst ? 'inside her' : 'outside'}, ${way.toFixed(1)} m swum`)
}

// a boat had at the harbour panel or the story race start lies clear of the pier; a save aboard inside a rock comes loose
{
  let into = 0, runs = 0, held = 0, saves = 0
  for (const site of [0, 4, 7]) for (let type = 0; type < 6; type++) for (const z of [type >= 4 ? -26 : type === 3 ? -21 : -18, -17]) {
    const s = world(site, pier(site))
    s.board(type, W.place(site, 0, z))
    runs++
    if (inside(s, type).pier) into++
  }
  want(!into, `boarding by the panel and the race start: ${into}/${runs} hulls in the pier`)
  for (let type = 0; type < 6; type++) for (let n = 0; n < 8; n++) {
    seed = 3000 + n
    const rock = boulder(SEA.x, SEA.z, 1 + rnd() * 2, 1 + n), p = at(SEA.x, SEA.z, rnd() * 6.283, rnd() * 2, rnd())
    for (const late of [false, true]) { // the rocks are there when the save loads, or come after it
      const s = world(0, late ? [] : [rock])
      sail(s, type, p.x, p.z, n, 0)
      s.position()
      if (late) { s.barriers = [rock]; s.step() }
      saves++
      if (inside(s, type).rock) held++
    }
  }
  want(!held, `saves aboard inside a rock: ${held}/${saves} still inside`)
}
// the sunken works stand on the bed (no swimming in under a wall or a leg), and nobody is thrown out of them
{
  let feet = 0, hung = 0, most = 0
  const { sunken } = g('water/deep-shapes.ts')
  for (const isle of W.islands) for (const a of deepSites(isle.id)) for (const o of sunken(a, (q) => W.ground(q))) {
    if (o.hi - o.lo < 2.6) continue // roofs, spars and ledges are swum under
    feet++
    if (o.lo > W.ground(o) + .1) hung++
  }
  want(feet > 100 && !hung, `sunken works: ${hung}/${feet} feet hang over the bed`)
  const s = world(0)
  for (const a of deepSites(0).filter((p) => p.kind === 'grotto')) {
    s.deep.near = [a]
    for (const o of sunken(a, (q) => s.deep.floorAt(q))) for (let k = 0; k < 8; k++) {
      const y = s.deep.floorAt(o) + .9, q = { x: o.x + Math.sin(k) * .2, z: o.z + Math.cos(k) * .2 }, was = { ...q }
      s.j.x = q.x; s.j.z = q.z
      if (!s.deep.walled(q, y)) most = Math.max(most, Math.hypot(q.x - was.x, q.z - was.z))
    }
  }
  want(most > .1 && most < .3, `divers: most moved out of an arch in one tick ${most.toFixed(2)} m`)
}

// a reef: whatever she sailed into she can leave again by plain helms, nothing throws her, and a save among the rocks loads where she can sail off
{
  const reef = (n, least = .7, more = 1.8) => { seed = 5000 + n; return Array.from({ length: 16 }, (_, k) => { const a = rnd() * 6.283, d = 2 + rnd() * 15; return boulder(SEA.x + Math.sin(a) * d, SEA.z + Math.cos(a) * d, least + rnd() * more, k + 1) }) }
  /** The farthest she gets with full helm astern, ahead and with the rudder over, 5 s each */
  const off = (s, most, each, secs = 5) => {
    const x = s.j.x, z = s.j.z
    let far = 0
    s.pad.keys.clear()
    for (const [f, k] of [[-1, 0], [1, 0], [-1, 1], [1, -1], [-1, -1], [1, 1], [-1, 0], [1, 0]]) { s.pad.z = f; s.pad.x = k; for (let t = 0; t < secs && far < most; t += 1 / 30) { each(); far = Math.max(far, Math.hypot(s.j.x - x, s.j.z - z)) } }
    return far
  }
  for (let type = 0; type < 6; type++) {
    let runs = 0, pinned = 0, bad = 0, thrown = 0, loads = 0, caught = 0, wet = 0
    for (const n of [...Array(24).keys(), 31, 42]) { // 31 and 42: only her own way back in leads out
      const rocks = reef(n * 7 + type), s = world(0, rocks), th = rnd() * 6.283, from = at(SEA.x, SEA.z, th, -34, (rnd() - .5) * 12)
      sail(s, type, from.x, from.z, th, 8)
      if (inside(s, type).rock) continue
      s.step(1 / 30)
      runs++
      let next = 0, t = 0, deep = false, leap = false
      const tick = () => {
        const x = s.j.x, z = s.j.z, v = Math.abs(s.sailSpeed)
        s.step(1 / 30); t += 1 / 30
        if (Math.hypot(s.j.x - x, s.j.z - z) > Math.max(v, Math.abs(s.sailSpeed)) / 30 + .3) leap = true
        if (Math.round(t * 30) % 3 === 0 && inside(s, type).rock) deep = true
      }
      while (t < 14) {
        if (t >= next) { next = t + .4 + rnd() * 2; s.pad.z = rnd() < .8 ? 1 : -1; s.pad.x = rnd() < .5 ? 0 : rnd() < .5 ? -1 : 1 }
        tick()
      }
      if (off(s, 4, tick) < 4) pinned++
      if (deep) bad++
      if (leap) thrown++
      const l = world(0, rocks), p = at(SEA.x, SEA.z, rnd() * 6.283, rnd() * 12, 0)
      sail(l, type, p.x, p.z, rnd() * 6.283, 0)
      l.position(); l.step(1 / 30)
      loads++
      if (inside(l, type).rock) wet++
      if (off(l, 6, () => l.step(1 / 30)) < 6) caught++
    }
    want(runs >= 18 && !pinned, `type ${type}: reef: ${pinned}/${runs} hulls that sailed in cannot get 4 m away`)
    want(!bad && !thrown, `type ${type}: reef: ${bad}/${runs} over 0.15 m into rock, ${thrown} thrown over 0.3 m in a tick`)
    want(!caught && !wet, `type ${type}: reef: ${caught}/${loads} saves cannot get 6 m away, ${wet} load inside a rock`)
  }
  // a ship put down among rocks narrow enough to stand between two rows of her points: no stone stands up through her deck, however far from her side, and the way out is no closed pocket
  const planks = (s, type) => {
    const [form, size] = FORMS[type], stones = s.barriers.flatMap((w) => w.parts)
    for (let i = 0; i + 1 < form.length; i++) for (let a = form[i][0]; a > form[i + 1][0]; a -= .25) {
      const half = form[i][1] + (form[i + 1][1] - form[i][1]) * (form[i][0] - a) / (form[i][0] - form[i + 1][0])
      for (let b = -half; b <= half; b += .25) { const q = at(s.j.x, s.j.z, s.boatYaw, a * size, b * size); if (stones.some((o) => o.hi > -.25 && S.gap(o, q.x, q.z, -.25) < 0)) return true }
    }
    return false
  }
  for (const type of [4, 5]) {
    let speared = 0, shut = 0
    for (let n = 0; n < 32; n++) {
      const s = world(0, reef(900 + n * 7 + type, .4, .6)), p = at(SEA.x, SEA.z, rnd() * 6.283, rnd() * 16, 0)
      if (n % 2) { const yaw = rnd() * 6.283, b = H.berth(s, type, p, yaw); s.board(type, b, b.yaw) } else { sail(s, type, p.x, p.z, rnd() * 6.283, 0); s.position() }
      s.step(1 / 30)
      if (planks(s, type)) speared++
      if (off(s, 25, () => s.step(1 / 30), 30) < 25) shut++ // half a minute each: a great ship backing first is slow to gather way ahead
    }
    want(!speared && !shut, `type ${type}: put down among rocks: ${speared}/32 with a stone through the deck, ${shut}/32 cannot get 25 m away`)
  }
  // rocks as close as pillars for further than berth() looks: she comes to lie at the pier, not shut in among them
  {
    const mid = W.place(0, 0, -200), pillars = []
    for (let x = -72; x <= 72; x += 9) for (let z = -72; z <= 72; z += 9) pillars.push(boulder(mid.x + x, mid.z + z, 2, pillars.length + 1))
    for (const type of [4, 5]) {
      const s = world(0, pillars)
      sail(s, type, mid.x + 4, mid.z + 4, .5, 0)
      s.position(); s.step(1 / 30)
      const v = s.j.z - W.place(0, 0, 0).z, u = s.j.x - W.place(0, 0, 0).x, hit = inside(s, type), far = off(s, 25, () => s.step(1 / 30), 15)
      want(Math.hypot(u, v + 11) < 25 && !hit.rock && !hit.pier && !hit.land && far >= 25, `type ${type}: a save shut in by rock: she lies ${Math.hypot(u, v + 11).toFixed(1)} m from the pier and gets ${far.toFixed(0)} m away`)
    }
  }
}
// a knock does not leave an underwater foe in a wall, nor beyond it
{
  let runs = 0, bad = 0, past = 0
  for (const id of [0, 4]) for (const a of deepSites(id)) {
    const s = world(id)
    s.deep.near = [a]
    for (const o of [...s.deep.solids(a)]) for (let k = 0; k < 8; k++) for (const far of [1, 2.4, 5]) {
      const th = k * Math.PI / 4, m = { x: o.x + Math.sin(th) * 2, z: o.z - Math.cos(th) * 2, y: s.deep.floorAt(o) + .9 }, to = { x: m.x - Math.sin(th) * far, z: m.z + Math.cos(th) * far }
      if (s.floor(m) > -2.4 || S.deepest(s.deep.solids(m), m.x, m.z, m.y, DIVER) > 0) continue
      const was = { x: m.x, z: m.z }
      runs++
      if (s.shove(m, to)) Object.assign(m, to)
      if (S.deepest(s.deep.solids(m), m.x, m.z, m.y, DIVER) > .15) bad++
      if (Math.hypot(m.x - was.x, m.z - was.z) > far + .3) past++
    }
  }
  want(runs > 200 && !bad && !past, `underwater foes: ${bad}/${runs} knocks end over 0.15 m inside the works, ${past} go further than the knock`)
}

if (failed.length && !report) assert.fail(failed.length + ' rules broken')
console.log('hull-check ' + (failed.length ? failed.length + ' broken' : 'ok'))

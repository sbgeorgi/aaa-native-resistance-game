// 0.26 side quests: every one accepted, played step by step, paid once and reloaded on the way, on the real Simulation without WebGL
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate } = require('../src/game/bestiary.ts')
const { expedition, fresh, validJourney, target } = require('../src/game/journey.ts')
const { defaults, enemies, items } = require('../src/game/catalog.ts')
const { dist, ground, islands, place, step, angle, village, tau } = require('../src/game/world.ts')
const { errands, validErrands } = require('../src/game/errand-list.ts')
const { spotsOf } = require('../src/game/errands.ts')
const { propSites } = require('../src/game/props.ts')
const { deepSites } = require('../src/game/deep-sites.ts')
creatureGate.check = () => 'ready'
const began = performance.now(), copy = (v) => JSON.parse(JSON.stringify(v))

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
const settings = () => ({ ...defaults, binds: { ...defaults.binds } })
function world(site, journey) {
  const s = new Simulation(journey ?? expedition(settings(), site, false), new TestInput(), (panel) => { s.panel = panel })
  s.paused = false
  return s
}
const { jobsOf } = require('../src/game/water/jobs.ts')
const DEEDS = { 'angling:0': { kind: 'fish', id: 'yellowtail', kg: 1 }, 'helm:0': { kind: 'trial', trial: 'sail', site: 0, medal: 1 }, 'dive:0': { kind: 'line', site: 0, depth: 13, medal: 1 }, 'gunnery:0': { kind: 'sunk' } }
const all = errands(), land = all.filter((q) => !/^S-/.test(q.id))
const byId = (id) => all.find((q) => q.id === id)

// ---- 1. The words ----
assert.equal(new Set(all.map((q) => q.id)).size, all.length)
assert.ok(land.length >= 26 && all.length - land.length === 5, `${land.length} land quests`)
for (let k = 0; k < 8; k++) assert.ok(land.filter((q) => q.site === k).length >= 3, `three on ${islands[k].name}`)
for (const q of all) {
  const talks = [q.ask, [q.after], q.afterB ? [q.afterB] : [], ...q.steps.flatMap((t) => [t.lines ?? [], t.b ?? []])]
  for (const lines of talks) {
    assert.ok(lines.length <= 3, `${q.id}: ${lines.length} lines in one talk`)
    for (const l of lines) assert.ok(/^[^|]+\|[^|]+$/.test(l) && l.split('|')[1].length <= 90, `${q.id}: too long or no speaker: ${l}`)
  }
  assert.ok(!q.needs || byId(q.needs), `${q.id} needs ${q.needs}`)
  for (const t of q.steps) for (const f of t.foes ?? []) assert.ok(f in enemies, `${q.id}: no foe ${f}`)
  assert.ok(q.steps.some((t) => t.pick) || !q.afterB, `${q.id}: a second ending without a choice`)
}

// ---- 2. The places ----
// Everything a walker can get to from the landing: a 3 m grid, no wall steeper than the hero climbs
function walkable(a) {
  const G = 3, seen = new Set(), key = (x, z) => x * 4096 + z, w = Math.ceil(a.rx * 1.3 / G), h = Math.ceil(a.rz * 1.3 / G)
  const at = (x, z) => ({ x: a.x + (x - w) * G, z: a.z + (z - h) * G }), start = place(a.id, 0, 40), todo = [[Math.round((start.x - a.x) / G) + w, Math.round((start.z - a.z) / G) + h]]
  seen.add(key(...todo[0]))
  while (todo.length) {
    const [x, z] = todo.pop(), y = ground(at(x, z), a)
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + i, Z = z + j
      if (X < 0 || Z < 0 || X > 2 * w || Z > 2 * h || seen.has(key(X, Z))) continue
      const y2 = ground(at(X, Z), a)
      if (y2 < -0.4 || Math.abs(y2 - y) / G > 1.18) continue
      seen.add(key(X, Z))
      todo.push([X, Z])
    }
  }
  return (p) => { const x = (p.x - a.x) / G + w, z = (p.z - a.z) / G + h; return [Math.floor, Math.ceil].some((f) => [Math.floor, Math.ceil].some((g) => seen.has(key(f(x), g(z))))) }
}
let slowest = 0, loosened = []
for (const a of islands.slice(0, 8)) {
  const reach = walkable(a), props = propSites(a.id)
  for (const q of all.filter((o) => o.site === a.id)) {
    const t = performance.now(), s = spotsOf(q)
    slowest = Math.max(slowest, performance.now() - t)
    if (s.loose > 0) loosened.push(`${q.id}:${s.loose}`)
    assert.ok(s.loose < 5, `${q.id}: a place was not found`)
    assert.equal(s.steps.length, q.steps.length)
    const deep = (p) => deepSites(a.id).some((d) => dist(d, p) < d.r + 8)
    for (const [k, p] of [s.home, ...s.steps.flat(), ...s.ends.filter(Boolean)].entries()) {
      const where = `${q.id} point ${k} (${Math.round(p.x)}, ${Math.round(p.z)})`
      if (deep(p) && ground(p, a) < -2) continue
      assert.ok(ground(p, a) > 0.3, `${where} is in the water`)
      assert.ok(reach(p), `${where} cannot be walked to`)
      assert.ok(props.every((o) => dist(o, p) > 1.1), `${where} stands in a chest or a jar`)
    }
  }
}
const first = land.filter((q) => q.site === 0).sort((a, b) => dist(spotsOf(a).home, village(0)) - dist(spotsOf(b).home, village(0)))[0], near = dist(spotsOf(first).home, village(0))
assert.ok(near < 150, `the first giver is ${near} m from Aroa’s village`)
console.log(`${land.length} land + 5 sea quests · first giver ${first.giver} ${near.toFixed(0)} m from Aroa’s village · slowest layout ${slowest.toFixed(0)} ms · placed with looser rules: ${loosened.join(' ') || 'none'}`)

// ---- 3. Playing them ----
const tick = (s, seconds, each) => {
  for (let k = 0; k < Math.round(seconds * 30) && !s.panel; k++) {
    each?.()
    s.j.hp = 9999
    s.breath = s.maxBreath
    s.update(1 / 30)
    s.input.clean()
  }
}
const put = (s, p) => { Object.assign(s.j, { x: p.x, z: p.z, aboard: -1 }); s.position() }
function dive(s, p) {
  put(s, p)
  s.y = -0.75
  tick(s, 0.1)
  if (!s.diving) s.input.press.add('dive')
  tick(s, 0.1)
  s.y = s.floor(p) + 1
  tick(s, 0.3)
}
/** Reads what was said and gives an answer; false when nobody spoke */
function answer(s, a) {
  const p = s.panel
  if (!p) return false
  assert.equal(p.type, 'dialogue')
  s.panel = null
  s.paused = false
  p.finish?.(p.choice ? a : undefined)
  return true
}
const kill = (s, p) => { for (const m of [...s.packs.idle, ...s.combat.mobs]) if (dist(m, p) < 90) m.hp = 0 }
/** The use key at a point must be this quest's, from every side */
function use(s, p, label, sides = 1) {
  for (let k = 0; k < sides; k++) {
    if (s.floor(p) < -1.2) {
      dive(s, p)
      if (s.combat.mobs.length) { kill(s, p); tick(s, 0.5) } // the keepers are back after a load
    }
    else { put(s, step(p, (k / sides) * tau, 1.6)); s.combat.mobs = []; tick(s, 0.4, () => kill(s, p)) }
    if (s.prompt?.label !== label) console.log(label, { got: s.prompt?.label, mobs: s.combat.mobs.map((m) => m.name + ' ' + m.hp), y: s.y, floor: s.floor(p), diving: s.diving, panel: s.panel?.lines, living: s.living, marks: s.errands.marks.map((m) => m.id + ' ' + dist(m, s.j).toFixed(1)), people: s.errands.people.map((m) => m.name + ' ' + dist(m, s.j).toFixed(1)), on: s.j.errands.on })
    assert.equal(s.prompt?.label, label, `at ${label}`)
  }
  s.prompt.use()
}
const loot = (s) => s.groundItems.length
const paid = [], S = { reloads: 0, called: 0 }
function playOne(s, q, pick) {
  const E = () => s.j.errands, at = spotsOf(q)
  s.j.errands ??= { on: {}, done: [] }
  if (q.needs && !E().done.includes(q.needs)) {
    assert.ok(!s.errands.pins(Infinity, q.site).some((p) => p.id === 'quest:' + q.id), `${q.id} is offered too early`)
    E().done.push(q.needs)
  }
  assert.ok(s.errands.pins(Infinity, q.site).some((p) => p.id === 'quest:' + q.id && p.state === 'ready'), `${q.id} has no pin`)
  s.groundItems = []
  use(s, at.home, 'Speak with ' + q.giver, 4)
  answer(s, 'b')
  assert.ok(!(q.id in E().on), 'no means no')
  use(s, at.home, 'Speak with ' + q.giver)
  answer(s, 'a')
  assert.equal(E().on[q.id], 0, `${q.id} accepted`)
  const gold = s.j.gold
  let guard = 0
  while (q.id in E().on) {
    assert.ok(guard++ < 40, `${q.id} is stuck at ${E().on[q.id]}: ${q.steps[E().on[q.id]].label}`)
    const n = E().on[q.id], st = q.steps[n], pts = at.steps[n]
    if (n === Math.floor(q.steps.length / 2) && !s.halved?.has(q.id)) {
      // a load on the way: the step stays, and the save is a good one
      const kept = copy(s.j)
      assert.ok(validErrands(kept.errands))
      assert.ok(validJourney({ ...copy(plain), errands: kept.errands }), `${q.id}: the save is refused`)
      const halved = (s.halved ?? new Set()).add(q.id)
      s = Object.assign(world(q.site, kept), { halved })
      assert.equal(E().on[q.id], n)
      S.reloads++
    }
    assert.ok(s.errands.log.open.find((r) => r.id === q.id).step === st.label)
    if (st.kind === 'talk') use(s, st.at === 'home' ? at.home : pts[0], 'Speak with ' + (st.who ?? q.giver), 3)
    else if (st.kind === 'gather' || st.kind === 'touch') pts.forEach((p) => use(s, p, st.label))
    else if (st.kind === 'see') use(s, pts[0], st.label)
    else if (st.kind === 'go') for (const p of pts) { put(s, p); tick(s, 0.5, () => kill(s, p)) }
    else if (st.kind === 'dive') { dive(s, pts[0]); tick(s, 0.3, () => { s.combat.mobs = [] }) }
    else if (st.kind === 'sea') {
      // the harbour's own job, done out on the water (water-check plays the water itself)
      const job = jobsOf(q.site).find((v) => v.id === st.job)
      assert.equal(s.j.sea.jobs[job.id], 0, `${q.id}: taking it did not take on the job`)
      assert.equal(s.errands.log.open.find((r) => r.id === q.id).of, job.goal)
      for (let k = 0; k < job.goal; k++) s.water.note(DEEDS[job.id])
      put(s, at.home)
      tick(s, 0.2)
    } else if (st.kind === 'night') { put(s, at.home); s.j.hour = 23; tick(s, 0.2) }
    else if (st.kind === 'tooth') { put(s, at.home); (s.j.deep ??= { lungs: 0, open: {}, found: [] }).found.push('oldtooth'); tick(s, 0.2) } // deep-check plays the shark
    else if (st.kind === 'clear') {
      const bed = deepSites(q.site).find((d) => dist(d, pts[0]) < 1)
      for (let k = 0; k < 8 && !s.combat.mobs.length && s.errands.log.open.some((r) => r.id === q.id && r.step === st.label); k++) { dive(s, bed); tick(s, 1) }
      assert.ok(s.combat.mobs.length, `${q.id}: nobody guards ${bed.id}`)
      kill(s, bed)
      tick(s, 1)
    } else if (st.kind === 'fight') {
      put(s, step(pts[0], angle(pts[0], village(q.site)), 34))
      const r = () => s.errands.runs.get(q.id)
      tick(s, 1)
      assert.ok(r()?.group && s.packs.alive(r().group) >= Math.min(3, st.foes.length), `${q.id}: nobody came`)
      const group = r().group, foe = s.packs.whereabouts(group)
      assert.ok(dist(foe, s.j) > 15, `${q.id}: they came in on top of you (${dist(foe, s.j).toFixed(0)} m)`)
      if (S.called++ % 3 === 0) {
        // leave the island mid-fight: nobody is counted as beaten, and they are back when you are
        put(s, place((q.site + 1) % 8, 0, 40))
        tick(s, 1)
        assert.equal(E().on[q.id], n, `${q.id}: a fight was won by leaving`)
        put(s, step(pts[0], angle(pts[0], village(q.site)), 34))
        tick(s, 3)
        assert.ok(s.packs.alive(r().group) > 0, `${q.id}: they did not come back`)
      }
      tick(s, 1.5, () => kill(s, pts[0]))
    } else if (st.kind === 'escort') {
      put(s, step(pts[0], 1, 2))
      tick(s, 0.3)
      const end = at.ends[n]
      for (let k = 0; k < 1200 && !s.panel; k++) {
        const left = dist(s.j, end)
        if (left > 2) Object.assign(s.j, step(s.j, angle(s.j, end), Math.min(left, 0.2)))
        s.y = Math.max(0, s.floor(s.j))
        kill(s, s.j)
        tick(s, 1 / 30)
        if (process.env.TRACE && k % 60 === 0) console.log(k, 'left', left.toFixed(0), 'walker', JSON.stringify(s.errands.runs.get(q.id)?.walk && { on: s.errands.runs.get(q.id).walk.on, d: dist(s.errands.runs.get(q.id).walk, s.j).toFixed(1), h: ground(s.errands.runs.get(q.id).walk).toFixed(1) }), 'won', s.errands.runs.get(q.id)?.won, 'grp', s.errands.runs.get(q.id)?.group, 'mobs', s.combat.mobs.length, 'swim', s.swimming)
      }
    } else assert.fail(st.kind)
    let k = 0
    while (!s.panel && q.id in E().on && E().on[q.id] === n && k++ < 5) tick(s, 0.3, () => kill(s, s.j))
    if (st.lines) assert.ok(s.panel, `${q.id}: ${st.label}: nothing was said`)
    while (answer(s, pick)) tick(s, 0.1)
    assert.ok(E().on[q.id] !== n, `${q.id}: “${st.label}” (${st.kind}) did not finish`)
  }
  // Paid, once
  assert.ok(E().done.includes(q.id))
  assert.equal(E().done.includes(q.id + ':b'), pick === 'b' && q.steps.some((t) => t.pick))
  assert.ok(s.j.gold > gold, `${q.id} paid no gold`)
  const want = q.unique ? 'unique' : q.end ? 'legendary' : 'rare'
  const got = s.groundItems.map((g) => g.item.rarity).concat(s.j.stash.map((i) => i.rarity))
  assert.ok(got.includes(want), `${q.id} paid ${got.join()}, not a ${want}`)
  const g = s.j.gold, l = loot(s)
  tick(s, 0.5)
  s.errands.accept(q)
  s.errands.advance(q, q.steps.length - 1)
  assert.ok(!(q.id in E().on) && s.j.gold === g && loot(s) <= l, `${q.id} pays twice`)
  // and remembered
  const gone = all.some((o) => o.giver === q.giver && o.site !== q.site && o.needs && E().done.includes(o.needs)), next = all.find((o) => o.needs === q.id && o.giver === q.giver && o.site === q.site)
  if (!gone && !next) {
    use(s, at.home, 'Speak with ' + q.giver)
    assert.deepEqual(s.panel.lines, [(pick === 'b' && q.afterB) || q.after])
    answer(s)
  }
  paid.push(q.id)
  return s
}
const plain = fresh(settings())
assert.ok(validJourney(copy(plain)), 'a new save without side quests')
for (const site of [0, 1, 2, 3, 4, 5, 6, 7]) {
  const start = expedition(settings(), site, false)
  let s = world(site, start)
  for (const q of all.filter((o) => o.site === site)) s = playOne(s, q, 'a')
  assert.ok(Object.keys(s.j.errands.on).length === 0 && s.errands.view.length === 0)
}
for (const q of all.filter((o) => o.steps.some((t) => t.pick))) playOne(world(q.site), q, 'b')
console.log(`${paid.length} play-throughs (${paid.length - all.length} of them the second answer) · ${S.reloads} loads on the way · ${S.called} fights called · ${((performance.now() - began) / 1000).toFixed(1)} s`)

// ---- 4. Three tracked, the switch, the journal ----
{
  const s = world(0)
  for (const q of all.filter((o) => o.site === 0)) s.errands.accept(q)
  assert.equal(Object.keys(s.j.errands.on).length, 9, 'more than three may be open')
  assert.equal(s.errands.view.length, 3)
  const v = s.errands.view[0]
  assert.ok(v.name && v.step && Number.isFinite(v.d))
  s.errands.track(v.id)
  assert.equal(s.errands.view.length, 2)
  s.errands.track('sails')
  assert.ok(s.errands.view.some((r) => r.id === 'sails'))
  s.errands.track('S-2')
  assert.equal(s.errands.view.length, 3, 'never more than three')
  assert.equal(s.errands.log.open.filter((r) => r.tracked).length, 3)
}

// ---- 5. The story asks first ----
{
  const s = world(0, fresh(settings())), t = target(s.j)
  put(s, step(t, 1, 1.5))
  s.trigger = 0
  tick(s, 0.1)
  s.panel = null
  s.paused = false
  const own = s.prompt?.label
  assert.ok(own, 'the story has a prompt at its first beat')
  s.errands.people = [{ ...step(s.j, 0, 0.3), name: 'Someone', yaw: 0, speed: 0, small: false, index: 0, sign: 'offer', use: () => assert.fail() }]
  s.seek(0)
  assert.equal(s.prompt.label, own, 'a side quest took the story’s prompt')
}

// ---- A sea job done before anyone asked closes at once, and pays no guanin twice ----
{
  const q = byId('sea_angling'), s = world(0)
  s.water.readBoard(0)
  for (let k = 0; k < 3; k++) s.water.note(DEEDS['angling:0'])
  assert.equal(s.j.sea.jobs['angling:0'], -1)
  put(s, spotsOf(q).home)
  s.errands.accept(q)
  const gold = s.j.gold
  tick(s, 0.5)
  assert.equal(s.j.errands.on[q.id], 1, 'the paid job was not seen')
  use(s, spotsOf(q).home, 'Speak with ' + q.giver)
  while (answer(s, 'a')) tick(s, 0.1)
  assert.ok(s.errands.isDone(q.id) && s.j.gold === gold, 'the errand paid guanin again')
}

// ---- 6. Damaged records ----
for (const bad of [5, null, [], { on: [], done: [] }, { on: { net: -1 }, done: [] }, { on: { net: 1.5 }, done: [] }, { on: {}, done: ['a', 'a'] }, { on: {}, done: Array.from({ length: 200 }, (_, k) => 'q' + k) }, { on: {}, done: [], track: 'net' }])
  assert.ok(!validErrands(bad) && !validJourney({ ...copy(plain), errands: bad }), `accepted ${JSON.stringify(bad)?.slice(0, 60)}`)
{
  const s = world(0, Object.assign(expedition(settings(), 0, false), { errands: { on: { net: 31, unheard_of: 2 }, done: ['gone_quest'], track: ['net', 'unheard_of'] } }))
  tick(s, 0.5)
  assert.equal(s.errands.view.length, 1, 'a step past the end counts as the last, an unknown quest is left alone')
}
console.log('errands-check ok')

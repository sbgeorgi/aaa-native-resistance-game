// 0.30 saves: 0.29 slots without the sea, damaged sea records, and a save made in the middle of each activity.  node tools/water-save-check.cjs
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true }, fileName: file }).outputText, file)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size } }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh, validJourney, normalizeSlot } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts')
const K = g('water/skills.ts'), F = g('water/species.ts'), R = g('water/regatta.ts'), Q = g('water/jobs.ts')
const fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
class Pad {
  keys = new Set(); press = new Set(); release = new Set(); x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; flick = { x: 0, z: 0 }; axis = { x: 0, z: 0 }
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() } clean() { this.press.clear(); this.release.clear() }
}
function open(j) {
  const pad = new Pad(), s = new Simulation(j, pad, () => {})
  s.paused = false
  s.run = (sec) => { for (let k = 0; k < sec * 30; k++) { s.paused = false; s.update(1 / 30); pad.clean() } }
  return s
}
const world = (edit) => { const j = fresh({ ...defaults }); Object.assign(j, W.place(0, 0, -6)); j.mission = 3; edit?.(j); return open(j) }
// what the game does with a stored slot, minus the browser
const load = (j) => { const slot = normalizeSlot(JSON.parse(JSON.stringify(j))); return { slot, ok: validJourney(slot) } }

// ---- old and damaged records
{
  const old = fresh({ ...defaults })
  delete old.sea
  const r = load(old)
  say(r.ok && r.slot.sea === undefined, 'a 0.29 save without the sea loads and gains nothing')
}
const good = { ...K.freshSea(), fish: { tarpon: { n: 2, best: 41000 } }, legends: ['salt_ghost'], rank: 3, jobs: { 'angling:0': -1 }, lines: { 'line:0': { best: 14, medal: 2, runs: 3 } } }
good.xp.angling = 900
const broken = {
  'a string': 'sea', 'a number': 7, 'a list': [1, 2], null: null, 'xp a list': { ...good, xp: [5] }, 'trials a list': { ...good, trials: [1] },
  'jobs a list': { ...good, jobs: [3] }, 'lines a list': { ...good, lines: ['x'] }, 'legends an object': { ...good, legends: { a: 1 } },
  'NaN and huge': { ...good, rank: NaN, xp: { ...good.xp, helm: 1e300, swim: -4, dive: NaN }, fish: { ...good.fish, snook: { n: 1e99, best: NaN } } },
  'unknown fish': { ...good, fish: { ...good.fish, kraken: { n: 1, best: 5 } }, legends: ['salt_ghost', 'nobody'] },
  'wrong types': { ...good, asks: 'no', master: [99, 'a', 2], lent: 'yes' },
}
for (const [name, sea] of Object.entries(broken)) {
  const j = fresh({ ...defaults })
  j.sea = sea
  j.level = 9
  let r, err = ''
  try { r = load(j) } catch (e) { err = e.message }
  const v = r?.slot.sea, kept = !sea || typeof sea !== 'object' || Array.isArray(sea) || (v?.fish.tarpon?.best === 41000 && (name === 'xp a list' || v.xp.angling === 900))
  say(!err && r.ok && r.slot.level === 9 && kept, `damaged sea (${name}) loads and keeps what still reads`, err)
  if (!err && r.ok) {
    let crash = ''
    try { const s = open(r.slot); s.run(1); for (const f of F.FISHES) s.water.save.fish[f.id]; s.water.duties(0) } catch (e) { crash = e.message }
    if (crash) say(false, `damaged sea (${name}) plays`, crash)
  }
}

// 0.31: a line off all eight harbours and down all four blue holes is twelve records, and all of them load
{
  const j = fresh({ ...defaults }), mark = { best: 20, medal: 3, runs: 1 }
  j.sea = { ...good, lines: Object.fromEntries([...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => `line:${n}`), ...[1, 3, 5, 7].map((n) => `hole:${n}`)].map((k) => [k, mark])) }
  const r = load(j)
  say(r.ok && Object.keys(r.slot.sea?.lines ?? {}).length === 12 && r.slot.sea.xp.angling === 900, 'every line record, blue holes included, loads')
}

// ---- a save in the middle of each activity, then loaded
const reload = (s) => { const r = load(s.j); const t = open(r.slot); t.position(); t.run(2); return { t, ok: r.ok } }
const sound = (t) => !t.drowning && !t.diving && !t.below && (t.sailing ? t.j.hull > 0 : t.floor(t.j) > -0.6 || t.swimming)
const goods = (j) => JSON.stringify([j.gold, j.inventory, j.stones, j.ship.type, j.ship.tiers, j.sea?.fish, j.sea?.trials, j.sea?.lines, j.sea?.jobs])
function check(name, s, extra = () => true) {
  const before = goods(s.j), { t, ok } = reload(s)
  say(ok && sound(t) && goods(t.j) === before && extra(t), `saved during ${name}: loads sound, nothing lost or gained`, `sail ${t.sailing} aboard ${t.j.aboard} y ${t.y.toFixed(1)}`)
  return t
}
{
  const s = world()
  s.water.regatta.begin('sail:0')
  s.run(8)
  check('a race', s)
  s.water.regatta.begin('swim:0')
  s.run(8)
  check('a swim race', s)
}
{
  const s = world()
  s.water.line.begin(0)
  s.run(3)
  check('the deep line', s)
}
{
  const s = world((j) => { j.ship.type = 0 })
  s.water.hunt(0)
  s.run(3)
  const lent = s.j.aboard
  check('a hunt on a lent ship', s, (t) => lent === 4 && t.sailing && t.j.aboard === 0 && !t.water.save.lent && t.j.hull > 0)
}
{
  const s = world((j) => { Object.assign(j, W.place(0, 0, -13)); j.yaw = 0 }), a = s.water.angling
  s.board(0, s.j, 0)
  a.start()
  a.float = { x: s.j.x, z: s.j.z - 20, y: 0 }
  a.from = { x: s.j.x, z: s.j.z }
  a.pick = () => ({ fish: F.fishById('tarpon'), kg: 34 })
  a.phase = 'take'
  a.hook()
  s.run(1)
  check('a fight with a fish', s, (t) => t.sailing && t.water.angling.phase === 'idle')
  a.land(a.hooked)
  check('the catch in her hands', s, (t) => t.water.save.fish.tarpon?.n === 1)
}

// ---- every side quest can still be won
{
  const lost = Q.allJobs().filter((job) => job.craft === 'helm' && /grand tour/.test(job.text) && !R.trialsOf(job.site).some((t) => t.kind === 'tour'))
  say(!lost.length, 'every tour quest has a tour to sail', lost.map((j) => j.id).join(' '))
  const hold = Q.allJobs().find((j) => j.name === 'Hold the Plate')
  say(hold.count({ kind: 'line', site: hold.site, depth: 13, medal: 0 }) === 1 && hold.count({ kind: 'line', site: hold.site, depth: 10, medal: 1 }) === 0, 'the last plate counts, however slow; three plates do not')
}
process.exit(fails.length ? 1 : 0)

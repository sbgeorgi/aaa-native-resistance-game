// 0.30 fishing rules: forced fights in the real simulation.  node tools/water-fish-check.cjs
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true }, fileName: file }).outputText, file)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh, validJourney } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts')
const K = g('water/skills.ts'), F = g('water/species.ts')
const fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
class Pad {
  keys = new Set(); press = new Set(); release = new Set(); x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; flick = { x: 0, z: 0 }; axis = { x: 0, z: 0 }
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  down(k) { if (!this.keys.has(k)) this.press.add(k); this.keys.add(k) } up(k) { if (this.keys.delete(k)) this.release.add(k) }
  tap(k) { this.down(k); this.pend = k } reset() { this.keys.clear(); this.press.clear(); this.release.clear() } clean() { this.press.clear(); this.release.clear(); if (this.pend) { this.up(this.pend); this.pend = null } }
}
function world(edit) {
  const j = fresh({ ...defaults }), pad = new Pad()
  Object.assign(j, W.place(0, 0, -6)); j.mission = 3
  edit?.(j)
  const s = new Simulation(j, pad, () => {})
  s.paused = false
  s.step = (dt = 1 / 60) => { s.paused = false; s.update(dt); pad.clean() }
  return s
}
const level = (j, c, l) => { j.sea ??= K.freshSea(); j.sea.xp[c] = K.craftXpAt(l) }


// one fight with a chosen fish: how it is played decides how it ends
function fight(id, kg, lvl, play) {
  const s = world((j) => { level(j, 'angling', lvl); Object.assign(j, W.place(0, 0, -13)); j.yaw = 0 }), p = s.input, a = s.water.angling
  a.pick = () => ({ fish: F.fishById(id), kg })
  a.start()
  a.float = { x: s.j.x, z: s.j.z - 20, y: 0 }
  a.from = { x: s.j.x, z: s.j.z }
  a.phase = 'take'
  p.tap('tidecall')
  s.step()
  let t = 0, leapt = false
  for (; t < 300 && a.phase === 'fight'; t += 1 / 60) {
    const h = a.hooked
    leapt ||= h.mood === 'leap'
    p.x = p.z = 0
    if (play === 'idle') p.up('tidecall')
    else if (play === 'reel') p.down('tidecall')
    else {
      const bow = h.mood === 'leap' ? play === 'play' : h.load > 0.88
      p.z = bow ? -1 : 0
      p.x = h.mood === 'spent' ? 0 : -h.side
      if (!bow && h.load < 0.76) p.down('tidecall'); else p.up('tidecall')
      if (play === 'stiff' && h.mood === 'leap') p.down('tidecall')
    }
    s.step()
  }
  return { end: a.phase, why: a.why, t, leapt }
}
const many = (n, ...args) => Array.from({ length: n }, () => fight(...args))
const landed = (list) => list.filter((r) => r.end === 'landed').length
for (const [id, kg] of [['grouper', 11], ['tarpon', 34], ['wahoo', 16]]) {
  const r = many(6, id, kg, 3, 'reel')
  say(landed(r) === 0 && r.every((x) => /parts|throws/.test(x.why)), `reel only never lands a ${kg} kg ${id}`, r[0].why)
}
for (const [id, kg] of [['yellowtail', 0.9], ['grouper', 11], ['tarpon', 34]]) {
  const r = many(6, id, kg, 3, 'idle')
  say(landed(r) === 0, `doing nothing loses a ${id}`, `${r[0].why} after ${r[0].t.toFixed(0)} s`)
}
say(landed(many(6, 'yellowtail', 0.9, 0, 'reel')) === 6, 'a small fish forgives reeling')
{
  const good = many(10, 'tarpon', 34, 9, 'play'), stiff = many(10, 'tarpon', 34, 9, 'stiff')
  say(landed(good) >= 8, 'a tarpon played well is landed', `${landed(good)} of 10, ${(good.reduce((a, b) => a + b.t, 0) / 10).toFixed(0)} s, ${good.find((r) => r.why)?.why ?? '-'}`)
  say(good.every((r) => r.leapt || r.end !== 'landed') && stiff.some((r) => /leaps/.test(r.why)), 'a tarpon leaps, and a tight line at the leap throws the hook', `${stiff.filter((r) => /leaps/.test(r.why)).length} of 10 thrown`)
}
process.exit(fails.length ? 1 : 0)

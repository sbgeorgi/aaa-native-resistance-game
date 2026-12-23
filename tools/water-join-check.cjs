// 0.30 Faults the review found: each stays fixed.  node tools/water-join-check.cjs
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true }, fileName: file }).outputText, file)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh, validJourney } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts'), K = g('water/skills.ts')
const fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
class Pad {
  keys = new Set(); press = new Set(); release = new Set(); x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; flick = { x: 0, z: 0 }; axis = { x: 0, z: 0 }
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  down(k) { if (!this.keys.has(k)) this.press.add(k); this.keys.add(k) } up(k) { if (this.keys.delete(k)) this.release.add(k) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() } clean() { this.press.clear(); this.release.clear() }
}
function world(edit) {
  const j = fresh({ ...defaults }), pad = new Pad()
  Object.assign(j, W.place(0, 0, -6)); j.mission = 3
  edit?.(j)
  const s = new Simulation(j, pad, () => {})
  s.paused = false
  s.step = (dt = 1 / 60) => { s.paused = false; s.combat.mobs.length = 0; s.update(dt); pad.clean() }
  return s
}
const run = (s, secs) => { for (let k = 0; k < secs * 60; k++) s.step() }

const { jobsOf } = g('water/jobs.ts')
g('deep-sites.ts').deepSites(0)

{ // the harbour watch counts a corsair that goes down
  const s = world(), job = jobsOf(0).find((o) => o.name === 'Clear the Roads')
  s.water.readBoard(0)
  s.combat.start('Corsair', 1, W.place(0, 60, -200), 'naval')
  const m = s.combat.mobs.find((o) => o.boat)
  s.combat.hit(m, m.max * 2, 0, 0, true)
  say(s.j.sea?.jobs?.[job.id] === 1, 'job: a sunk corsair counts', `${s.j.sea?.jobs?.[job.id]}`)
}
{ // a race canoe is the harbour's: your own mooring is still there after you step off it
  const s = world((j) => { j.ship.type = 3; j.moored = { x: 60, z: -391, yaw: 0, type: 3 } })
  say(s.water.regatta.begin('sail:0'), 'race: the dash starts')
  s.water.regatta.quit()
  Object.assign(s.j, W.place(0, 0, -200))
  s.leave()
  say(s.j.moored?.type === 3 && s.j.moored.x === 60, 'race: the canoe is never saved as your vessel', JSON.stringify(s.j.moored))
}
{ // a line cannot follow you to another island
  const s = world()
  s.water.angling.phase = 'wait'
  s.warp(W.place(3, 0, -6), 0)
  say(!s.water.angling.active, 'fish: travelling stows the line')
}
{ // an empty chest on the deep line brings you to the surface with no harm
  const s = world(), p = s.input, at = s.water.line.spot(0).at
  Object.assign(s.j, at)
  s.y = s.surface(s.j) - 0.74; s.swimming = true
  run(s, 1)
  const hp = s.j.hp
  s.water.line.begin(0)
  run(s, 6); p.down('dive'); s.step(); p.up('dive')
  p.down('forward'); p.z = 1; run(s, 4)
  const deep = s.y
  s.water.air = 0; s.breath = 0.001; run(s, 1)
  say(deep < -4 && !s.water.line.dive && s.j.hp >= hp && s.y > -1.5, 'line: a blackout does no harm', `from ${deep.toFixed(1)} m to ${s.y.toFixed(1)}, hp ${s.j.hp}/${hp}`)
}

process.exit(fails.length ? 1 : 0)

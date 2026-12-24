// Resolution: the governor keeps the screen's goal, never flickers, ignores loads and CPU-bound scenes; old saves get Auto
const assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript'), path = require('node:path'), Module = require('node:module')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true } }).outputText, f)
const find = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return find.call(this, id.startsWith('@/') ? path.join(__dirname, '../src', id.slice(2)) : id, ...rest) }
const { Governor, STEPS, plan, sizeFor, stepFor, uiZoom } = require('../src/game/governor.ts')
const { upgradeSettings, validSettings } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')

// a scene: `gpu` ms at full size (30 % of it does not follow pixels), `cpu` ms, on a screen of `hz`; `clock`: 'late' answers only every 4th frame, 'none' never
function run(g, { hz, gpu, cpu = 4, clock = 'live', seconds = 60 }) {
  const beat = 1000 / hz, changes = []
  for (let at = 0, n = 0; at < seconds * 1000; n++) {
    const ms = gpu * (0.3 + 0.7 * STEPS[g.at] ** 2) * (1 + ((n % 7) - 3) * 0.004)
    const gap = beat * Math.max(1, Math.ceil(Math.max(ms, cpu) / beat - 0.02))
    at += gap
    if (g.frame(gap, cpu, clock === 'none' || (clock === 'late' && n % 4) ? -1 : ms)) changes.push(at)
  }
  return changes
}
const make = (mp = 8.29, quality = 'Balanced') => {
  const g = new Governor(), p = plan(quality, 'Auto', mp)
  g.configure(p.out, p.soft, p.hard, stepFor(p.start, p.out))
  return g
}

for (const [hz, goal] of [[48, 20.83], [60, 16.67], [120, 16.67], [144, 13.89]]) {
  const g = make()
  run(g, { hz, gpu: 4 })
  assert.ok(Math.abs(g.goal - goal) < 0.05, `${hz} Hz goal ${g.goal}`)
  assert.equal(g.at, 0, `${hz} Hz: a light scene reaches full size`)
  // a heavy scene: finds a size under the goal and stays there
  const changes = run(g, { hz, gpu: 24, seconds: 90 })
  assert.ok(g.at > 0, `${hz} Hz: a heavy scene draws less`)
  assert.ok(changes.filter((t) => t > 30000).length <= 3, `${hz} Hz flickers: ${changes}`)
  assert.ok(24 * (0.3 + 0.7 * STEPS[g.at] ** 2) <= g.goal || g.at === stepFor(1.17, 8.29), `${hz} Hz ends over the goal at step ${g.at}`)
}
for (const clock of ['late', 'none']) {
  const g = make()
  const changes = run(g, { hz: 60, gpu: 22, clock, seconds: 120 })
  assert.ok(g.at > 0, `${clock} clock: still comes down`)
  assert.ok(changes.filter((t) => t > 60000).length <= 4, `${clock} clock flickers: ${changes}`)
}
{ // a long frame says nothing; a CPU-bound scene loses no pixels
  const g = make(2.07)
  run(g, { hz: 60, gpu: 5 })
  assert.equal(g.frame(2000, 5, 90), false)
  assert.equal(run(g, { hz: 60, gpu: 5, cpu: 22 }).length, 0)
  assert.equal(g.at, 0)
}
{ // a 24 ms card on a 60 Hz screen is a slow card, not a 30 Hz screen
  const g = make(2.07)
  run(g, { hz: 60, gpu: 24 })
  assert.ok(g.goal < 17 && g.at === g.hard, `1080p, 24 ms: goal ${g.goal}, step ${g.at}`)
}
{ // frames over 250 ms in a row are a slow machine, not a hidden tab
  const g = make(), from = g.at
  run(g, { hz: 60, gpu: 700 })
  assert.ok(g.at > from, 'the slowest machine is helped too')
}
assert.equal(make(2.07).at, 0, '1080p starts native')
assert.ok(STEPS[make(8.29).at] ** 2 * 8.29 <= 3.76, '4K starts at about 3.7 MP')
assert.equal(plan('Balanced', '50%', 8.29).fixed, 0.5)
assert.equal(plan('Balanced', 'nonsense', 8.29).fixed, null)
assert.deepEqual(sizeFor(1, 1366, 767), [1366, 767])
assert.deepEqual(sizeFor(0.65, 3840, 2160).map((n) => n % 8), [0, 0])
assert.deepEqual([uiZoom(1920, 1080), uiZoom(2560, 1440), uiZoom(3840, 2160), uiZoom(844, 390)], [1, 1.25, 2, 1])

const old = { ...defaults }
delete old.resolution
assert.ok(validSettings(old), 'a save without the field loads')
upgradeSettings(old)
assert.equal(old.resolution, 'Auto')
assert.ok(!validSettings({ ...old, resolution: 3 }))
console.log('resolution: ok')

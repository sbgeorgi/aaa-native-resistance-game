// Drive the opening on the fixed timestep through real keyboard input. No warps or forced flags.
const fs = require('node:fs'),
  ts = require('typescript'),
  assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    path,
  )
const { fresh, validJourney, has } = require('../src/game/journey.ts'),
  { angle, dist, delta, clamp } = require('../src/game/world.ts'),
  { Simulation } = require('../src/game/simulation.ts'),
  { Input } = require('../src/game/input.ts')
const j = fresh()
let panel
global.localStorage = { setItem() {} }
global.window = { addEventListener() {} }
const i = new Input(
    { addEventListener() {} },
    () => j.settings,
    () => {},
  ),
  sim = new Simulation(j, i, (p) => {
    panel = p
  })
sim.paused = false
let last = '',
  action = -1,
  attack = -1
function tap(a) {
  i.down(a)
  i.up(a)
}
for (let tick = 0; tick < 14000 && !has(j, 'p_tideborn'); tick++) {
  const id = [j.mission, j.beat, j.done].join(':'),
    t = sim.task,
    p = sim.goal,
    d = dist(j, p)
  if (id !== last) {
    console.log(id, Math.round(sim.time), t.label, 'at', d.toFixed(1), 'meters')
    last = id
    assert(validJourney(j))
  }
  const facing = angle(j, p),
    rot = delta(j.yaw, facing)
  i.axis = { x: 0, z: 0 }
  if (sim.inBattle) {
    if (attack < 0) {
      i.down('tidecall')
      attack = sim.time
    }
    if (sim.time - attack > 0.66) {
      i.up('tidecall')
      attack = -1
    }
  } else if (t.kind === 'cast') {
    tap(t.key)
  } else if (t.kind === 'race') {
    i.axis.z = 1
    i.axis.x = clamp(delta(sim.boatYaw, facing) * 2.6, -1, 1)
  } else if (d > 2.81 && !(j.mission === 0 && j.beat === 0)) {
    i.axis.x = Math.sin(rot)
    i.axis.z = Math.cos(rot)
  } else if (action < sim.time) {
    tap('interact')
    action = sim.time + 0.29
  }
  sim.update(1 / 60)
  i.clean()
  if (panel) {
    const current = panel
    panel = null
    assert.notEqual(current.type, 'defeat')
    sim.paused = false
    current.finish?.(current.choice?.[2])
    i.reset()
  }
  if (!Number.isFinite(j.x + j.z + sim.y)) throw Error('Invalid location')
}
assert(has(j, 'p_tideborn'), 'Prologue could not finish: ' + [last, j.x, j.z])
assert(validJourney(j))
console.log('Prologue passed; Dawn Court is active')

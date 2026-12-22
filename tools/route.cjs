// Run one uninterrupted campaign at the Simulation/Input boundary. Fast-forward travel by placing
// the pilot near each marker; actual quest logic, combat inputs and dialogue callbacks still run.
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
const { campaign } = require('../src/game/missions.ts'),
  { fresh, validJourney, unity } = require('../src/game/journey.ts')
const { ground, angle, dist, step, place } = require('../src/game/world.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { Input } = require('../src/game/input.ts')
const { markers } = require('../src/game/places.ts')
global.window = { addEventListener() {} }
global.localStorage = { setItem() {} }
for (const bad of [false, true]) {
  const j = fresh()
  j.settings.difficulty = 'Story'
  const i = new Input(
    { addEventListener() {} },
    () => j.settings,
    () => {},
  )
  let panel
  let s = new Simulation(j, i, (p) => {
    panel = p
  })
  s.paused = false
  let tries = 0,
    all = 0,
    id = '',
    goals = 0
  let elapsed = 0
  const run = (dt = 0.05) => {
    s.update(dt)
    elapsed += dt
    i.clean()
    if (panel) {
      const p = panel
      panel = null
      s.paused = false
      p.finish?.(p.choice ? p.choice[p.choice.length / 2 + (bad ? 1 : 0)] : undefined) // labels first, then their flags; two or three of each
    }
  }
  while (s.task) {
    const mission = campaign[j.mission],
      t = s.task,
      id2 = [mission.id, j.beat, j.done].join('.')
    all++
    if (id2 !== id) {
      if (s.combat.mode === 'optional' && s.inBattle) {
        while (s.inBattle) {
          j.spirit = 100
          s.combat.strikeDelay = 0
          s.combat.action(true, true)
          run()
        }
      }
      goals++
      id = id2
      tries = 0
      const goal = s.goal,
        p = step(goal, 0.2, 1.6)
      j.x = p.x
      j.z = p.z
      j.yaw = angle(j, goal)
      s.trigger = 0
      if (t.kind === 'fleet' || t.kind === 'race' || (goal.z < -395 && mission.id === '4-1'))
        j.aboard = j.ship.type
      else j.aboard = -1
      if (t.kind === 'dive') j.aboard = -1
      s.y = t.kind === 'dive' ? -2 : Math.max(-0.92, s.floor(j))
      s.swimming = s.y < -0.6
      s.refresh()
      assert(validJourney(JSON.parse(JSON.stringify(j))), id)
    }
    if (tries++ > 240 || all > 5000)
      throw Error(
        [
          id,
          JSON.stringify(t),
          j.cave,
          s.goal?.z,
          j.z,
          'prompt ' + s.prompt?.label,
          s.combat.live.length,
          j.aboard,
        ].join(' '),
      )
    if (s.inBattle) {
      j.spirit = 100
      j.hp = 119
      s.combat.strikeDelay = 0
      const near = s.combat.nearest
      if (near.boat && s.sailing) {
        i.down('dive')
        s.combat.grapple()
        i.up('dive')
      } else {
        if (dist(j, near) > 9 && !s.sailing) {
          j.x = near.x
          j.z = near.z
        }
        s.combat.action(true, true)
      }
    } else if (s.goal && !s.sailing && t.kind !== 'dive' && dist(j, s.goal) > 7 && s.combat.mode === 'optional') {
      // a wild pack drew the pilot off (the fight above moves it to its foe): walk back to the errand
      const back = step(s.goal, 0.2, 1.6)
      j.x = back.x
      j.z = back.z
    } else if (t.kind === 'cast') {
      i.down(t.key)
      i.up(t.key)
    } else if (t.kind === 'dive') i.down('dive')
    else {
      i.up('dive')
      i.down('interact')
      i.up('interact')
    }
    run()
  }
  console.log(
    'Route',
    bad ? 'exile' : 'forgiveness',
    j.mission,
    'missions completed in',
    goals,
    'goal changes; unity',
    unity(j),
  )
  assert.equal(j.mission, campaign.length)
}

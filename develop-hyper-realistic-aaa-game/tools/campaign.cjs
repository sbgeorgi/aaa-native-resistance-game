// Offline progression, save and encounter checks. No WebGL or service required.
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
  {
    fresh,
    flag,
    current,
    has,
    advance,
    validJourney,
    unity,
    ending,
    waypoint,
  } = require('../src/game/journey.ts')
const { ground, nearSite, dist, islands, place } = require('../src/game/world.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { markers } = require('../src/game/places.ts')
console.log(campaign.length, 'missions,', campaign.flatMap((t) => t.steps).length, 'objectives')
assert.equal(campaign.length, 35)
const endings = new Set()
for (let i = 0; i < 8; i++) {
  const j = fresh()
  let n = 0
  const invalid = { ...j, flags: ['unknown_flag'] }
  assert(!validJourney(invalid))
  if (i & 1) for (let a = 0; a < 8; a++) flag(j, 'quest_' + a + '_done')
  while (current(j)) {
    const mission = campaign[j.mission],
      beat = current(j),
      p = waypoint(j),
      id = mission.id
    let choice = beat.choice?.[(id === '3-4' && i & 2) || (id === '3-5' && i & 4) ? 3 : 2]
    j.playtimeMs += 10000
    if (!i && !beat.inside) {
      for (const at of beat.points) {
        const h = ground(at)
        if (
          (h < -0.65 &&
            !(beat.kind === 'touch' && ['2-7', '4-1'].includes(id)) &&
            !['trail', 'board', 'race', 'fleet', 'spirit', 'reach', 'cast', 'dive'].includes(beat.kind)) ||
          (h > -0.2 && ['race', 'fleet', 'dive'].includes(beat.kind))
        )
          console.log('Check position', mission.id, beat.kind, beat.label, at, Math.round(h * 10) / 10)
      }
    }
    assert(Number.isFinite(p.x) && Number.isFinite(p.z), id)
    const a = advance(j, choice)
    if (a) mission.flags.forEach((f) => assert(has(j, f), id + ': ' + f))
    assert(validJourney(JSON.parse(JSON.stringify(j))), id + ' save after ' + beat.label)
    n++
    assert(n < 150)
  }
  assert.equal(j.mission, campaign.length)
  assert.equal(unity(j), i & 1 ? 76 : 52)
  endings.add(JSON.stringify(ending(j)))
}
assert.equal(endings.size, 8)
console.log(endings.size, 'ending combinations and all mission checkpoints verified')
const j = fresh()
const sim = new Simulation(j, { reset: () => {}, hit: () => false }, (p) => p.finish?.())
for (const poi of markers) {
  if (!Number.isFinite(poi.y) || (poi.y < -0.9 && !['animal', 'bounty', 'pier', 'loot'].includes(poi.kind)))
    console.log('Unexpected terrain height', poi.id, poi.name, poi.y)
}
console.log(markers.length, 'world objects;', islands.length, 'landforms')

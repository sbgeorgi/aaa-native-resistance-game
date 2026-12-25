// The temple floors under the hero's feet (0.28): old saves load onto open floor, stone stops bodies and sight,
// story beats stand in their own temple, foes walk round, delve shapes and guardians bite. node tools/seams-check.cjs
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 }
const { Simulation } = require('../src/game/simulation.ts')
const { fresh, validJourney, current, waypoint, maxHp } = require('../src/game/journey.ts')
const { campaign } = require('../src/game/missions.ts')
const { dungeon, dungeonFor } = require('../src/game/dungeon.ts')
const { newDelve, newRun } = require('../src/game/delve/rules.ts')
const { dist, angle, step } = require('../src/game/world.ts')
const input = { x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), flick: null, holding: () => false, hit: () => false, lifted: () => false, down() {}, up() {}, reset() {}, clean() {} }
const below = (site, x, z, more = {}) => {
  const j = Object.assign(fresh(), { x, z, cave: site }, more), s = new Simulation(j, input, () => {})
  s.paused = false
  return s
}
// open floor, clear of pillars and furniture (plan.walk is the coarser grid the way round is planned on)
const stands = (d, p) => d.plan.open(p.x, p.z) && d.plan.solids.every((v) => dist(v, p) > v.r + 0.3)

// saves made in the 0.27 corridor (or anywhere) load onto open floor, at floor height
for (let site = 0; site < 8; site++)
  for (const [x, z] of [[-5, -43], [0, -51], [7.1, -20], [0, 3], [200, -400]]) {
    assert(validJourney(Object.assign(fresh(), { x, z, cave: site })), 'the old save is valid')
    const s = below(site, x, z), d = s.temple
    assert(stands(d, s.j), `site ${site} ${x},${z} -> ${s.j.x},${s.j.z} is not open floor`)
    assert(Math.abs(s.y - d.floor(s.j)) < 1e-6, 'standing on the floor')
    assert(s.points.some((p) => p.kind === 'exit' && p.x === d.exit.x), 'the temple lists its own exit')
  }

// no step between neighbouring floor is steep enough to count as a climb
for (let site = 0; site < 8; site++) {
  const d = dungeon(site)
  let worst = 0
  for (let x = -60; x <= 60; x += 0.25)
    for (let z = -140; z <= 20; z += 0.25)
      for (const [dx, dz] of [[0.25, 0], [0, 0.25]]) {
        const a = { x, z }, b = { x: x + dx, z: z + dz }
        if (stands(d, a) && stands(d, b)) worst = Math.max(worst, Math.abs(d.floor(a) - d.floor(b)) / 0.25)
      }
  assert(worst <= 1.18, `site ${site}: a floor slope of ${worst.toFixed(2)} would have to be climbed`)
}

// walking the way toward() points, as the playtest bot does, reaches every story point, rite, stele and the way out
for (let site = 0; site < 8; site++) {
  const s = below(site, 0, 2.5), d = s.temple
  const goals = [...d.pois(), ...campaign.flatMap((m) => m.site === site ? m.steps.flatMap((v, i) => (v.inside ? d.anchor(m.id, i) : [])) : [])]
  for (const g of goals) {
    let near = dist(s.j, g)
    for (let i = 0; i < 6000 && near > 1.6; i++) {
      const way = d.toward(s.j, g), a = angle(s.j, way), far = Math.min(0.12, dist(s.j, way))
      const to = step(s.j, a, far)
      s.confine(to, false)
      Object.assign(s.j, to)
      near = dist(s.j, g)
    }
    assert(near <= 1.6, `site ${site}: cannot walk to ${g.kind ?? 'a story point'} ${g.x},${g.z} (stopped ${near.toFixed(1)} m short at ${s.j.x.toFixed(1)},${s.j.z.toFixed(1)})`)
  }
}

// stone: sight, shove, confine
{
  const s = below(0, 0, 2.5), d = s.temple, wall = { x: d.spawn.x + 30, z: d.spawn.z }
  assert(s.blocked(s.j, wall, true) && s.blocked(s.j, wall, false), 'stone blocks blade and shot')
  const m = { x: s.j.x, z: s.j.z }, to = { ...wall }
  assert(!s.shove(m, to) || (stands(d, to) && !d.sight(m, to) && Math.hypot(to.x - wall.x, to.z - wall.z) > 1), 'a knock does not pass through stone') // it is walked along the wall as far as it goes
  const p = { ...wall }
  s.confine(p, false)
  assert(stands(d, p), 'confine puts a body back on floor')
}

// story beats: anchors replace the corridor points, and play only in their own temple
{
  let inside = 0
  for (let m = 0; m < campaign.length; m++)
    for (let beat = 0; beat < campaign[m].steps.length; beat++) {
      if (!campaign[m].steps[beat].inside) continue
      inside++
      const site = campaign[m].site, at = { mission: m, beat, done: 0 }
      const s = below(site, 0, 2.5, at), t = current(s.j), d = dungeon(site)
      assert.equal(t.points.length, campaign[m].steps[beat].points.length, `${campaign[m].id}:${beat} keeps its count`)
      assert.deepEqual(t.points, d.anchor(campaign[m].id, beat), `${campaign[m].id}:${beat} stands on the anchors`)
      for (const p of t.points) assert(stands(d, p), `${campaign[m].id}:${beat} anchor in stone`)
      assert(s.questPresent && waypoint(s.j) === t.points[0], `${campaign[m].id}:${beat}: its own temple plays the beat`)
      const other = below((site + 1) % 8, 0, 2.5, at)
      assert(!other.questPresent && waypoint(other.j).x === dungeonFor(other.j).objective.x, 'another temple does not')
    }
  assert(inside > 8, 'found the inside beats')
}

// a foe behind stone comes round; a squad lands on floor; a run's omens and boons count
for (let site = 0; site < 8; site++) {
  const s = below(site, 0, 2.5), d = s.temple, c = s.combat
  // the far room within the fight's leash (83 m): out of the straight line from the door
  const room = d.plan.rooms.filter((r) => dist(r, s.j) < 70).sort((a, b) => dist(b, s.j) - dist(a, s.j))[0]
  c.start('Raider', 6, room, 'optional', `t_${site}`)
  for (const m of c.mobs) assert(stands(d, m), `site ${site}: a foe was placed in stone`)
  const m = c.mobs[0]
  c.mobs = [m]
  let best = Infinity
  for (let i = 0; i < 6000 && best > 3; i++) {
    s.time += 0.05
    c.safe = 1e9
    m.stun = 0
    c.update(0.05)
    assert(c.mobs.length, 'the foe stays in the fight')
    assert(d.plan.open(m.x, m.z), `site ${site}: the foe walked into stone`)
    best = Math.min(best, dist(m, s.j))
  }
  assert(best <= 3, `site ${site}: the foe never reached the door (${best.toFixed(1)} m)`)
}
{
  const s = below(2, 0, 2.5), c = s.combat, plain = c.foe('Raider', 0, s.j, 5), before = c.gear().stats
  s.j.delve = newDelve()
  s.j.delve.run = newRun(s.j, 2, 1, ['vigil', 'redtide'])
  assert(c.run, 'the run on this floor is in force')
  const hard = c.foe('Raider', 0, s.j, 5)
  assert(hard.max >= plain.max && hard.power >= plain.power && hard.max + hard.power > plain.max + plain.power, 'omens strengthen foes')
  assert(c.gear().stats.xpGain > before.xpGain, 'omens pay XP')
}

// a shaped hazard bites inside its outline only, once; a foe flag catches foes
{
  const s = below(0, 0, 2.5), c = s.combat, at = { x: s.j.x, z: s.j.z }, who = { name: 'Trap', power: 0 }
  const step = (n) => { for (let i = 0; i < n; i++) { s.time += 0.05; c.update(0.05) } }
  c.safe = 0
  s.j.hp = maxHp(s.j)
  c.mark(at, 3, 0.5, who, 0, 0.2, { kind: 'line', w: 1, yaw: Math.PI / 2 })
  c.mark({ x: at.x, z: at.z + 20 }, 2, 0.5, who, 0, 0.2, { kind: 'circle' })
  step(8)
  assert.equal(s.j.hp, maxHp(s.j), 'warning only')
  step(8)
  assert(s.j.hp < maxHp(s.j), 'the line bites')
  assert.equal(c.hazards.length, 0, 'spent shapes are gone')
  c.start('Raider', 1, at, 'optional', 'pool')
  const foe = c.mobs[0], full = foe.hp
  c.safe = 1e9
  foe.stun = 99
  c.mark(foe, 2.6, 0.1, who, 0, 0.03, { kind: 'pool', hold: 2, foe: true })
  step(30)
  assert(foe.hp < full, 'a foe pool hurts foes')
}

// a guardian: its own row and name, the script runs, stages at 66% and 33%, a ward takes nothing
{
  const s = below(1, 0, 2.5), c = s.combat, seen = []
  const m = c.startBoss('Ironclad', s.temple.objective, { hp: 680, scale: 1.85, tint: 1, title: 'Warden', level: 6, reward: 'w_1', script: (_, stage) => (seen.push(stage), true) })
  assert(m && m.boss && m.title === 'Warden' && m.size === 1.85 && c.mobs.length === 1 && stands(s.temple, m))
  const tick = () => { c.safe = 1e9; s.time += 0.05; c.update(0.05) }
  tick()
  m.ward = true
  c.hit(m, 500, 0, 0, true)
  assert.equal(m.hp, m.max, 'warded')
  m.ward = false
  for (const share of [0.6, 0.3]) {
    m.hp = Math.round(m.max * share)
    for (let i = 0; i < 20; i++) tick()
  }
  assert.deepEqual([...new Set(seen)], [1, 2, 3])
  assert.equal(m.phase, 1, 'no generic second wind on top of the script')
}
console.log('Old saves load onto open floor, stone holds, story beats keep to their temple, foes come round, shapes and guardians bite.')

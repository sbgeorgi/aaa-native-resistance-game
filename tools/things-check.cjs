// 0.32 Loose things in a solid world: cover follows the slope, throws stop at what is in their way, a swing meets the drawn shape, pots and
// chests stand in the way until they are gone, felled palms lie along the ground clear of huts and rocks, and no grass grows through a floor
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const T = require('three')
const { Simulation } = require('../src/game/simulation.ts')
const { expedition, fresh } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { blocker, flight } = require('../src/game/scars.ts')
const { part, gap, topAt, HERO } = require('../src/game/solids.ts')
const { around } = require('../src/game/shapes.ts')
const { keepOut } = require('../src/game/grass-field.ts')
const { landscape } = require('../src/game/village.ts')
const { wildSites } = require('../src/game/wilds.ts')
const W = require('../src/game/world.ts')

let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const settings = () => ({ ...defaults, binds: { ...defaults.binds } })
const input = { holding: () => false, hit: () => false, lifted: () => false, press: new Set(), keys: new Set() }
const sim = () => new Simulation(expedition(settings(), 0, false, fresh(settings())), input, () => {})

// 1. Cover: the line runs from chest to chest, so what is low under its high end is no cover
{
  const rock = [{ x: 5, z: 0, r: 1, h: 2, k: 'boulder' }], a = { x: 0, z: 0 }, b = { x: 10, z: 0 }
  ok(blocker(rock, a, b, 1, 1), 'a flat shot is stopped by a 2 m rock')
  ok(!blocker(rock, a, b, 1, 5), 'a shot that climbs from 1 m to 5 m passes over it')
  const wall = [{ x: 5, z: 0, r: 2, h: 2, parts: [part(5, 0, 0.1, 2, 0, 0, 0, 2)] }]
  ok(blocker(wall, a, b, 1, 1) && !blocker(wall, a, b, 3, 3), 'exact parts: the wall covers at 1 m, not at 3 m')
}
// 1b. Two on one deck (charms, waking a pack, the plunge ask blocked()): the deck they stand on is no cover, a wall on it is
{
  const s = sim(), m = { x: 4, z: 0, on: 2 }
  Object.assign(s.j, { x: 0, z: 0 })
  s.y = 2
  s.barriers = [{ x: 2, z: 0, r: 4.2, h: 2, parts: [part(2, 0, 4, 1, 0, 0, -1, 2, true)] }]
  ok(!s.blocked(s.j, m, false), 'the deck under them both is no cover')
  // blocked() sends two on foot elsewhere, so ask blocker() itself: flyers and swimmers reach its own height for the far end
  ok(!blocker(s.barriers, s.j, m, s.y + 0.9), 'the far end is chest height over the feet of whoever stands there, not over the bare ground')
  s.barriers = [...s.barriers, { x: 2, z: 0, r: 1, h: 4, parts: [part(2, 0, 0.1, 1, 0, 0, 2, 4)] }]
  ok(s.blocked(s.j, m, false), 'a wall between them on the deck is')
}
// 2. A throw stops at the first part on its way, unless it bows over it
{
  const s = { near: () => [part(5, 0, 0.1, 2, 0, 0, 0, 1.2)] }
  const t = flight(s, 0, 1, 0, 10, 1, 0)
  ok(Math.abs(t * 10 - 4.87) < 0.06, `a flat throw stops at the wall's face (${(t * 10).toFixed(2)} m)`)
  ok(flight(s, 0, 1, 0, 10, 1, 0, 1.5) === 1, 'a bowed throw passes over a 1.2 m wall')
}
// 2b. An arrow that strikes stone drawn by one solid for many circles (temple pillars, the Lintel) rings, though its reach ends far beyond
{
  const shoot = (...more) => {
    const s = sim()
    s.y = 0
    const stone = { x: 100, z: 100, r: 1, h: 6, parts: [part(100, 100, 0.4, 0.4, 0, 0, -1, 6), part(100, 97, 1, 0.2, 0, 0, -1, 0.8)] } // and a step that passes just under the line
    s.barriers = [stone, { x: 100, z: 100, r: 0.56, h: 6, k: 'column', id: 9, parts: [] }, ...more]
    return s.world.hitTest({ x: 100, z: 95 }, Math.PI, 14, 'sweep', 1, 0)
  }
  ok(shoot() === 1, 'the pillar rings')
  ok(shoot({ x: 100, z: 98, r: 2, h: 6, parts: [part(100, 98, 2, 0.1, 0, 0, -1, 6)] }) === 0, 'not through a wall in front of it')
}
// 3. A sword meets the shape, not the circle round it
{
  const swing = (x, z, facing) => {
    const s = sim()
    s.y = 0
    const parts = [part(100, 100, 2, 2, 0, 0, -1, 3)]
    s.barriers = [{ x: 100, z: 100, r: around(parts, 100, 100), h: 99, k: 'hut', id: 7, parts }]
    return s.world.hitTest({ x, z }, facing, 1.2, 'sweep', 1, 0)
  }
  ok(swing(100, 95.9, Math.PI) === 0, 'the air 2.1 m from a wall is not struck, though the circle round the hut reaches there')
  ok(swing(101, 97.2, Math.PI) === 1, 'the wall 0.8 m off is')
  ok(swing(102.7, 97.3, Math.atan2(-0.7, -0.7)) === 1, 'the corner 1 m off is')
}
// 4. Pots and chests are solid as drawn; a smashed one is gone, a hoard lies flat until dug
{
  const s = sim()
  s.barriers = []
  Object.assign(s.j, { x: W.islands[0].x, z: W.islands[0].z })
  s.props.update(true, 0.016)
  const list = s.props.list(0), solid = (o) => s.barriers.find((b) => Math.hypot(b.x - o.x, b.z - o.z) < 0.01)
  const pots = list.filter((o) => ['urn', 'crate', 'barrel', 'basket', 'bones', 'trap'].includes(o.kind))
  ok(pots.length > 100 && pots.every(solid), 'every pot and crate has its box')
  ok(list.filter((o) => ['chest', 'carved', 'sungold', 'locked', 'cursed'].includes(o.kind)).every(solid), 'every chest has its box')
  ok(list.filter((o) => ['hoard', 'stash', 'spring', 'keepsake'].includes(o.kind)).every((o) => !solid(o)), 'what lies flat or hidden has none')
  const crate = pots.find((o) => o.kind === 'crate'), p = { x: crate.x + 0.05, z: crate.z }
  const other = sim(), both = s.barriers.length // another slot of the test host reads the same island list
  other.barriers = s.barriers
  other.props.update(true, 0.016)
  ok(s.barriers.length === both, 'a second reader of the list adds no second box')
  s.confine(p, undefined, W.ground(crate))
  ok(gap(solid(crate).parts[0], p.x, p.z) >= HERO.r - 0.01, 'a body is put outside a crate')
  s.props.nearby = [crate]
  Object.assign(s.j, { x: crate.x + 1, z: crate.z })
  const n = s.barriers.length
  s.props.strike(crate, 1)
  ok(crate.state === 'spent' && !solid(crate) && s.barriers.length === n - 1, 'a smashed crate leaves no solid')
  s.time += 1
  s.props.update(true, 0.016)
  other.time += 1
  other.props.update(true, 0.016)
  ok(!solid(crate), 'and none comes back while it is gone, from this reader or the other')
  s.time += 400
  Object.assign(s.j, { x: crate.x + 60, z: crate.z })
  s.props.update(true, 400)
  ok(solid(crate), 'it is solid again once it is back')
  const hoard = list.find((o) => o.kind === 'hoard')
  hoard.state = 'spent'
  s.time += 1
  s.props.update(true, 0.016)
  ok(solid(hoard), 'a dug hoard shows its chest, and that is solid')
}
// 4b. Stone drawn by one solid for many circles (the temple's pillars, the Lintel's legs) still rings under a blade and an arrow
{
  const s = sim()
  s.y = 0
  s.barriers = [{ x: 100, z: 100, r: 2, h: 6, parts: [part(100, 100.1, 0.5, 0.5, 0, 0, -1, 6)] }, { x: 100, z: 100, r: 0.6, h: 6, k: 'column', id: 9, parts: [] }]
  ok(s.world.hitTest({ x: 100, z: 98.5 }, Math.PI, 1.2, 'sweep', 1, 0) === 1, 'a sword rings on a pillar')
  ok(s.world.hitTest({ x: 100, z: 89.5 }, Math.PI, 10, 'thrust', 1, 0) === 1, 'so does an arrow that ends on it')
}
// 5. Felled palms on a real island (stand-in models: the shapes come from the tables)
{
  const pen = new Proxy({}, { get: () => () => pen })
  globalThis.document ??= { createElement: () => ({ getContext: () => pen }) }
  const mesh = () => { const g = new T.Group(); g.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial())); return g }
  const kit = () => new Proxy({ getObjectByName: () => mesh() }, { get: (o, k) => o[k] ?? mesh() })
  const assets = { textures: new Proxy({}, { get: () => new T.Texture() }), models: new Proxy({}, { get: (_, k) => (k === 'sovereign' ? kit() : mesh()) }), legacy: kit(), house: mesh(), frontier: kit(), court: { brazier: mesh(), stele: mesh() } }
  const a = W.islands[0], land = landscape(new T.Scene(), a, assets, { value: 0 }, false, { value: 0 }, undefined, undefined, wildSites(0)), barriers = land.barriers
  const bed = (p) => W.ground(p, a)
  let logs = 0, crossed = 0, buried = 0, floating = 0, high = 0, along = 0, open = 0, walked = 0, stopped = 0
  const s = sim()
  s.barriers = []
  // a body walks straight at the log from one side, as the game steps it; how far it gets of 2.4 m
  const walk = (list, from, to) => {
    s.barriers = list // a list of its own each time: the near cells are kept by list
    let p = { ...from }, y = s.floor(p)
    for (let k = 0; k < 60; k++) {
      const q = { x: p.x + (to.x - from.x) / 60, z: p.z + (to.z - from.z) / 60 }
      s.confine(q, p, y)
      y = s.footing(q, y)
      p = q
    }
    return Math.hypot(p.x - from.x, p.z - from.z)
  }
  barriers.filter((b) => b.k === 'palm').forEach((b, i) => {
    if (i % 2) return
    const n = barriers.length, yaw = (i * 2.39996) % 6.283
    land.apply({ island: 0, id: b.id, k: 'palm', state: 2, x: b.x, z: b.z, y: bed(b), size: b.r, yaw })
    if (barriers.length === n) return
    const made = barriers.splice(n), others = barriers.filter((w) => w !== b && !w.tree && Math.hypot(w.x - b.x, w.z - b.z) < w.r + 8 && w.h > bed(w) + 0.4)
    const near = others.some((w) => Math.hypot(w.x - b.x, w.z - b.z) < w.r + 6)
    let hit = false
    logs++
    for (const { parts: [o] } of made) for (const f of [-1, 0, 1]) {
      const x = o.x + o.s * o.d * f, z = o.z + o.c * o.d * f, top = topAt(o, x, z), over = top - bed({ x, z })
      if (others.some((w) => (w.parts ? w.parts.some((q) => gap(q, x, z) < o.round * 0.8) : Math.hypot(w.x - x, w.z - z) < w.r + o.round * 0.8))) hit = true
      if (over < 0) buried++
      if (over - 2 * o.round > 0.2) floating++
      if (!f && over > 0.45) high++
    }
    if (hit) crossed++
    if (i % 4 === 0) {
      const round = barriers.filter((w) => Math.hypot(w.x - b.x, w.z - b.z) < w.r + 9)
      for (const { parts: [o] } of made) for (const side of [-1.2, 1.2]) {
        const from = { x: o.x + o.c * side, z: o.z - o.s * side }, to = { x: o.x - o.c * side, z: o.z + o.s * side }
        if (bed(from) < 0 || bed(to) < 0 || walk([...round], from, to) < 2.3) continue
        walked++
        if (walk([...round, ...made], from, to) < 1.8) stopped++
      }
    }
    if (!near) { open++; const o = made[1].parts[0]; if (Math.abs(W.delta(Math.atan2(o.x - b.x, -(o.z - b.z)), yaw)) < 0.02) along++ }
  })
  ok(logs > 100, `palms felled: ${logs}`)
  ok(walked > 150 && !stopped, `a log is stepped over from either side on any slope: stopped ${stopped} of ${walked}`)
  ok(crossed <= logs * 0.01, `logs through a hut or a rock: ${crossed} of ${logs}`)
  ok(buried <= logs * 0.02 && floating <= logs * 0.05, `log points under ground ${buried}, floating ${floating}`)
  ok(high <= logs * 0.02, `log middles more than a step high: ${high}`)
  ok(open > 20 && along === open, `in the open a log falls the way the blow went: ${along} of ${open}`)
}
// 6. Grass: what is built near by is kept bare before any rock, decks as their own shape
{
  const stones = Array.from({ length: 60 }, (_, i) => ({ x: (i % 10) - 5, z: Math.floor(i / 10) - 3, r: 1, parts: [{ ...part(0, 0, 0, 0, 1, 0, 0, 1), mould: {} }] }))
  const hut = { x: 14, z: 0, r: 3, k: 'hut', parts: [] }, deck = { x: -10, z: 0, r: 11, parts: [part(-10, 0, 10, 1, 0, 0, -99, -98)] }
  const roof = { x: 1, z: 1, r: 3, parts: [part(1, 1, 3, 3, 0, 0, 999, 1000)] }, tree = { x: 0, z: 0, r: 0.4, tree: true }
  const out = keepOut([...stones, hut, deck, roof, tree], { x: 0, z: 0 }, 19)
  ok(out.length === 32 && out.some((o) => o.x === 14 && o.round > 2.8) && out.some((o) => o.w === 10 && o.d === 1), 'the hut and the deck are kept though 60 rocks lie nearer')
  ok(!out.some((o) => o.w === 3 || o.round === 0.4), 'a roof and a tree keep no grass off')
}
console.log(`things: ${checks} checks passed`)

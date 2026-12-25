// The rules of src/game/lens.ts: the lens never stands in or behind something solid or the ground, does not jump, and seldom comes close.
// `node tools/lens-check.cjs mutant` breaks one rule after the other on purpose: each must be noticed.
const fs = require('fs'), path = require('path'), ts = require('typescript'), assert = require('assert')
const O = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }, FILE = path.join(__dirname, '../src/game/lens.ts')
let edit = (s) => s
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(f === FILE ? edit(fs.readFileSync(f, 'utf8').replace(/\r/g, '')) : fs.readFileSync(f, 'utf8'), O).outputText, f)
const S = require('../src/game/solids.ts')
let seed = 11
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), span = (a, b) => a + (b - a) * rnd()

// a village street: huts under wide thatch, houses, columns, rocks, thin posts, a trunk, and a steep bank to the north
const n = 17, stone = S.mould(n, 1, 0, Array.from({ length: n * n }, (_, i) => Math.max(0, 1.5 * (1 - Math.hypot((i % n) - 8, Math.floor(i / n) - 8) / 8))))
const post = (x, z, r, h, more) => ({ x, z, r, h, ...more })
const world = [
  ...[[0, 0], [9.5, 1], [4, -9]].map(([x, z]) => post(x, z, 4.3, 3.4, { parts: [S.part(x, z, 0, 0, 3.2, 0, -9, 2.4), S.part(x, z, 0, 0, 4.3, 0, 2.1, 3.4)] })),
  ...[[-9, 0, 0.4], [-8, -9, 1.2]].map(([x, z, yaw]) => post(x, z, 4.2, 5, { parts: [S.part(x, z, 2.5, 3, 0.05, yaw, -9, 5)] })),
  ...[0, 1, 2, 3, 4].map((i) => post(-6 + i * 3.1, 8, 0.6, 6)),
  ...[[12, 8, 2.2], [10, -6, 1.6]].map(([x, z, size]) => post(x, z, size * 1.4, size * 1.5, { parts: [S.rock(stone, x, 0, z, 0.3, size)] })),
  ...[[4.8, 5], [-3.6, -5]].map(([x, z]) => post(x, z, 0.15, 3)),
]
const trunk = post(-3, 4.6, 0.4, 20, { tree: true })
// crags: stones with a jagged top and sides that fall straight down
const steep = S.mould(n, 1, 0, Array.from({ length: n * n }, (_, i) => (Math.hypot((i % n) - 8, Math.floor(i / n) - 8) < 6 + (i % 3) * 0.6 ? 0.65 + 0.35 * Math.sin(i * i * 7) : 0)))
const crags = [[0, 0, 2.6], [5, 2, 2], [-5, 3, 2.3], [1, -6, 1.8], [-6, -5, 2.6], [7, -6, 2.8]].map(([x, z, size]) => post(x, z, size * 1.4, size, { parts: [S.rock(steep, x, 0, z, x, size)] }))
crags.push(...[[3, -2, 2.2], [-2, 1.5, 2.4], [-3, -8, 2]].map(([x, z, size]) => post(x, z, size * 1.4, 2.2 + size, { parts: [{ ...S.rock(steep, x, 2.2, z, x, size), lo: 2.2 }] }))) // and some that lie across others, with room below
let all, shapes, solid
function scene(list) {
  all = [...list, trunk]
  shapes = list.flatMap((w) => w.parts ?? [S.part(w.x, w.z, 0, 0, w.r, 0, -99, w.h)])
  solid = shapes.filter((o) => S.reach(o) > 0.5)
}
const floor = (p) => Math.max(0, p.z - 11) * 0.9
const inside = (e) => solid.some((o) => e.y > o.lo - 0.05 && e.y < S.topAt(o, e.x, e.z) + 0.05 && S.gap(o, e.x, e.z, e.y) < 0.05)

function walk(L, speed, turn, dt, count, roll = 0, low = -0.1) {
  const out = { frames: 0, inside: 0, behind: 0, ground: 0, near: 0, jump: 0, jumps: 0, far: 0 }
  for (let s = 0; s < count; s++) {
    let p
    do p = { x: span(-14, 15), z: span(-14, 12) }; while (shapes.some((o) => S.gap(o, p.x, p.z) < 0.4 && o.lo < 1.7) || inside({ x: p.x, y: 1.3, z: p.z }))
    const l = L.lens(), t = L.things(), v = { head: { x: 0, y: 0, z: 0 }, past: { x: 0, y: 0, z: 0 }, yaw: span(0, 6.28), pitch: span(low, 0.4), far: 4.05, side: 0.34, low: -99, want: 2.43 }, was = { x: 0, y: 0, z: 0 }, spin = span(-turn, turn)
    let a = span(0, 6.28), y = floor(p)
    for (let f = 0; f * dt < 5; f++) {
      a += Math.sin(f * dt + s) * dt
      const go = (roll && (f * dt) % 0.9 > 0.6 ? roll : speed * Math.min(1, f * dt / 0.2)) * dt, to = { x: p.x + Math.sin(a) * go, z: p.z - Math.cos(a) * go } // she gets up speed as in the game
      S.slide(shapes, p, to, y, S.HERO)
      p = to
      y = floor(p)
      Object.assign(v.head, { x: p.x, y: y + 1.55, z: p.z })
      Object.assign(v.past, v.head)
      v.yaw += spin * dt
      L.gather(t, all, p, 6, () => false)
      L.follow(l, t, floor, v, dt, f === 0, false)
      const e = { x: l.x, y: l.y, z: l.z }
      L.settle(t, floor, v.head, e)
      const h = v.head, d = Math.hypot(e.x - h.x, e.y - h.y, e.z - h.z), step = Math.hypot(e.x - was.x, e.y - was.y, e.z - was.z)
      out.frames++
      if (inside(e)) out.inside++
      if (S.ray(solid, h.x, h.y, h.z, e.x, e.y, e.z, 0.05) < 1) out.behind++
      if (e.y < floor(e) + 0.1) out.ground++
      if (d < 1.2) out.near++
      if (f) out.jump = Math.max(out.jump, step)
      if (f && step > Math.max(0.25, 30 * dt)) out.jumps++ // 0.5 m at 60 frames a second
      out.far = Math.max(out.far, d)
      Object.assign(was, e)
    }
  }
  return out
}
function check(L, say) {
  seed = 11
  scene(world)
  // slipping round a corner in full run is not foreseen: then it comes in at once. On the move she slides along walls and looks away from them
  for (const [name, speed, turn, dt, count, close, jumps, roll, low] of [['stands and turns', 0, 1.2, 1 / 60, 60, 0.05, 0], ['walks', 3.2, 1, 1 / 60, 60, 0.14, 0], ['runs', 8.8, 1, 1 / 60, 60, 0.14, 0.001], ['30 frames a second', 3.2, 1, 1 / 30, 60, 0.14, 0], ['144 frames a second', 3.2, 1, 1 / 144, 25, 0.14, 0.0002],
    ['250 frames a second', 3.2, 1, 1 / 250, 20, 0.14, 0.0002], ['rolls', 3.2, 1, 1 / 60, 60, 0.14, 0.006, 16], ['stands by crags', 0, 1.2, 1 / 60, 60, 0.05, 0, 0, -0.45], ['walks by crags', 3.2, 1, 1 / 60, 60, 0.14, 0, 0, -0.45]]) {
    if (name === 'stands by crags') scene(crags)
    const o = walk(L, speed, turn, dt, count, roll, low), near = o.near / o.frames
    say(name.padEnd(20), 'frames', o.frames, 'in or behind', o.inside + o.behind, 'in the ground', o.ground, 'under 1.2 m', (near * 100).toFixed(1) + ' %', 'largest step', o.jump.toFixed(2), 'm, jumps', o.jumps)
    assert(o.inside + o.behind + o.ground === 0, `${name}: the lens stood in or behind something, ${o.inside} in, ${o.behind} behind, ${o.ground} in the ground`)
    assert(o.jumps <= jumps * o.frames, `${name}: ${o.jumps} jumps, up to ${o.jump.toFixed(2)} m`)
    assert(o.jump < 1.1, `${name}: a jump of ${o.jump.toFixed(2)} m`)
    assert(near < close, `${name}: ${(near * 100).toFixed(1)} % closer than 1.2 m`)
    assert(o.far > 3.9, `${name}: never at its full length`)
  }
  // a trunk of the forest and a thin post let the boom pass, a column does not
  const behind = (list, kept) => {
    const l = L.lens(), t = L.things(), v = { head: { x: 0, y: 1.55, z: 0 }, past: { x: 0, y: 1.55, z: 0 }, yaw: 0, pitch: 0.14, far: 4.05, side: 0, low: -99, want: 0 }
    L.gather(t, list, v.head, 6, () => kept)
    L.follow(l, t, () => 0, v, 0, true, true)
    return Math.hypot(l.x, l.y - 1.55, l.z)
  }
  assert(behind([post(0, 2, 0.4, 20, { tree: true })], false) > 4, 'a trunk holds the boom')
  assert(behind([post(0, 2, 0.12, 3)], false) > 4, 'a thin post holds the boom')
  assert(behind([post(0, 2, 0.6, 6)], false) < 1.3, 'a column does not hold the boom')
  assert(behind([post(0, 2, 0.6, 20, { tree: true })], true) < 1.3, 'a tree of the approach does not hold the boom')
  // she swims in under a landing stage, its boards a hand over her head, and tips the view up and down: the lens never comes out on top of it
  const deck = S.part(0, 0, 6, 1.6, 0, 0, 0.87, 1.17), stage = [post(0, 0, 7, 1.17, { parts: [deck] })]
  for (const y of [0.6, 0.77, 0.81, 0.85]) {
    const l = L.lens(), t = L.things(), v = { head: { x: 0, y, z: 0 }, past: { x: 0, y, z: 0 }, yaw: 0, pitch: 0, far: 4.65, side: 0.34, low: 0.24, want: 2.79 }, was = { x: 0, y: 0, z: 0 }
    for (let f = 0; f < 300; f++) {
      v.head.z = v.past.z = -4 + f * 0.05
      v.pitch = 0.12 + 0.12 * Math.sin(f / 25)
      L.gather(t, stage, v.head, 6, () => false)
      L.follow(l, t, () => -5, v, 1 / 60, f === 0, false)
      const e = { x: l.x, y: l.y, z: l.z }
      L.settle(t, () => -5, v.head, e)
      assert(S.ray([deck], v.head.x, y, v.head.z, e.x, e.y, e.z, 0) === 1, `under a landing stage: boards between her and the lens, head at ${y}`)
      if (f) assert(Math.hypot(e.x - was.x, e.y - was.y, e.z - was.z) < 1.1, `under a landing stage: a jump of ${Math.hypot(e.x - was.x, e.y - was.y, e.z - was.z).toFixed(2)} m, head at ${y}, frame ${f}`)
      Object.assign(was, e)
    }
  }
  // any ceiling, however close over her head
  for (const over of [0.005, 0.02, 0.06, 0.3]) {
    seed = 4242
    const slab = S.part(0, 0, 4, 4, 0.2, 0.3, 1.55 + over, 1.75 + over), low = [post(0, 0, 6, 2, { parts: [slab] })]
    for (let c = 0; c < 60; c++) {
      const l = L.lens(), t = L.things(), head = { x: span(-3, 3), y: 1.55, z: span(-3, 3) }, v = { head, past: { ...head }, yaw: span(0, 6.28), pitch: span(-0.3, 0.6), far: 4.05, side: 0.34, low: -99, want: 2.43 }, was = { x: 0, y: 0, z: 0 }, spin = span(-1.5, 1.5)
      for (let f = 0; f < 120; f++) {
        head.x = v.past.x += (c % 2) / 30
        v.yaw += spin / 60
        L.gather(t, low, head, 6, () => false)
        L.follow(l, t, () => 0, v, 1 / 60, f === 0, false)
        const e = { x: l.x, y: l.y, z: l.z }
        L.settle(t, () => 0, head, e)
        assert(S.ray([slab], head.x, head.y, head.z, e.x, e.y, e.z, 0) === 1, `a ceiling ${over} m over her: it is between her and the lens`)
        if (f) assert(Math.hypot(e.x - was.x, e.y - was.y, e.z - was.z) < 0.7, `a ceiling ${over} m over her: a jump of ${Math.hypot(e.x - was.x, e.y - was.y, e.z - was.z).toFixed(2)} m`)
        Object.assign(was, e)
      }
    }
  }
  // the fight turns her a fifth of a radian in one frame: with a wall beside her the lens gets round the corner without a snap
  const worst = (list, floor, move) => {
    const l = L.lens(), t = L.things(), head = { x: 0, y: 1.55, z: 0 }, v = { head, past: { ...head }, yaw: 0, pitch: 0.1, far: 4.05, side: 0.34, low: -99, want: 2.43 }, was = { x: 0, y: 0, z: 0 }
    let jump = 0
    for (let f = 0; f < 60; f++) {
      move(v, f)
      Object.assign(v.past, head)
      L.gather(t, list, head, 6, () => false)
      L.follow(l, t, floor, v, 1 / 60, f === 0, false)
      const e = { x: l.x, y: l.y, z: l.z }
      L.settle(t, floor, head, e)
      if (f) jump = Math.max(jump, Math.hypot(e.x - was.x, e.y - was.y, e.z - was.z))
      Object.assign(was, e)
    }
    return jump
  }
  for (const way of [1, -1]) for (let z = 1; z < 3; z += 0.25) {
    // a wall beside the line of sight, its near corner `z` behind her
    const wall = post(0, z, 9, 9, { parts: [S.part(way * -2.3, z + 0.3, 2, 0.3, 0, 0, -9, 9)] })
    const jump = worst([wall], () => 0, (v, f) => { if (f === 20) v.yaw += way * 0.216 })
    assert(jump < 1.1, `turned in one frame: a jump of ${jump.toFixed(2)} m, wall ${z} m behind her`) // 0.87 m of it is the turn
  }
  // a ship's boom is ten times as long: a sandbank a few paces wide still counts
  for (let z = 8; z < 40; z += 0.37) {
    const l = L.lens(), bank = (p) => 6 - Math.abs(p.z - z) * 1.5, v = { head: { x: 0, y: 5, z: 0 }, past: { x: 0, y: 5, z: 0 }, yaw: 0, pitch: 0, far: 43, side: 0, low: 0.24, want: 0 }
    L.follow(l, L.things(), bank, v, 0, true, true)
    assert(l.z < z + 0.1, `a bank ${z.toFixed(1)} m behind her is not seen from the ship`)
  }
  // a line may pass a crag's edge and end in it: beside one, the last look still leaves the lens clear of the stone
  scene(crags); seed = 5
  const c = L.things()
  L.gather(c, crags, { x: 0, z: 0 }, 30, () => false)
  let grazed = 0
  for (let i = 0; i < 40000; i++) {
    const head = { x: span(-9, 10), y: span(0.2, 4), z: span(-11, 6) }, a = span(0, 6.283), up = span(-0.6, 0.9), d = span(0.3, 4), e = { x: head.x + Math.cos(a) * Math.cos(up) * d, y: head.y + Math.sin(up) * d, z: head.z + Math.sin(a) * Math.cos(up) * d }
    if (e.y < 0.3 || solid.some((o) => head.y > o.lo - 0.2 && head.y < o.hi + 0.2 && S.gap(o, head.x, head.z, head.y) < 0.2)) continue
    L.settle(c, () => 0, head, e)
    if (solid.some((o) => e.y > o.lo && e.y < o.hi && S.gap(o, e.x, e.z, e.y) < 0.07)) grazed++
  }
  assert(!grazed, `beside a crag the lens was left within 7 cm of stone ${grazed} times`)
  // what was taken down is gone from the list at once
  const t = L.things(), hut = post(0, 2, 1, 3), at = { x: 0, z: 0 }
  L.gather(t, [hut], at, 6, () => false)
  hut.r = 0.6
  S.changes.n++
  L.gather(t, [hut], at, 6, () => false)
  assert(t.solid[0].round === 0.6, 'a changed solid is not looked up again')
}
const load = () => { delete require.cache[FILE]; return require(FILE) }
// the engine's own camera() on a great ship, looking up: a crest far back, higher than the sea at her feet, does not wash over the lens
function engine(L, change, over) {
  const T = require('three'), W = require('../src/game/world.ts'), src = change(fs.readFileSync(path.join(__dirname, '../src/game/engine.ts'), 'utf8'))
  const env = { T, glow: { uWall: { value: 99 } }, innerWidth: 1920, innerHeight: 1080, clamp: W.clamp, mix: W.mix, delta: W.delta, angle: W.angle, dist: W.dist, step: W.step, ground: W.ground, approachCuts: null, digSite: W.digSite, part: S.part, follow: L.follow, gather: L.gather, clearLens: L.settle }
  const text = src.slice(src.indexOf('  private camera(dt: number)'), src.indexOf('  private updateScene(dt: number)'))
  const camera = new Function(...Object.keys(env), ts.transpileModule('class C{' + text + '}', O).outputText + '\nreturn C.prototype.camera')(...Object.values(env))
  const sim = { j: { x: 0, z: 0, yaw: 0, aboard: 4 }, y: 0, pitch: -0.2, sailing: true, dip: 0, speed: 0, facing: 0, settings: {}, islandId: -1, barriers: [], time: 0, lastLook: 0, shake: 0, bank: 0, boatYaw: 0, combat: { impact: 0, charge: 0, mobs: [], live: [] }, flow: { n: 0, until: 0 }, water: { guns: { cam: { k: 0 } }, angling: { shot: { k: 0 } } }, deep: { near: [] }, floor: () => -20, surface: (p) => Math.sin(p.z * 0.15) }
  Object.assign(sim, over)
  const r = { sim, eye: new T.PerspectiveCamera(55, 16 / 9, 0.046, 1300), h: 1080, w: 1920, seaK: 0, seaYaw: 0, seaSide: 1, lookAhead: new T.Vector3(), _tmpV1: new T.Vector3(), _tmpV2: new T.Vector3(), _tmpQ: new T.Quaternion(), t: 0, boom: 4.05, side: 0.34, anchor: new T.Vector3(), tight: 0, reach: 1, lid: 1.2, wet: false, lastY: 0, ease: 0, camTrauma: 0, camRoll: 0, lastUI: 0, lens: L.lens(), things: L.things(), view: { head: { x: 0, y: 0, z: 0 }, past: { x: 0, y: 0, z: 0 } }, lensFloor: sim.floor }
  return { camera, r, sim }
}
function ship(L, change = (s) => s) {
  const { camera, r, sim } = engine(L, change)
  let low = 99, far = 0
  for (let f = 0; f < 600; f++) {
    sim.j.z -= 6 / 60
    r.t = sim.time += 1 / 60
    camera.call(r, 1 / 60)
    const e = r.eye.position
    low = Math.min(low, e.y - sim.surface(e))
    far = Math.max(far, Math.hypot(e.x - sim.j.x, e.z - sim.j.z))
  }
  assert(far > 30, `the ship's boom is only ${far.toFixed(0)} m`)
  assert(low > 0.2, `from a ship the lens comes ${(0.24 - low).toFixed(2)} m too low on the water`)
}
// into a dive and up again, looking up or down: the lens crosses the water line, and the view its limit, over a few frames
function surfacing(L, change = (s) => s) {
  for (const pitch of [-0.45, 0.8]) {
    const { camera, r, sim } = engine(L, change, { j: { x: 0, z: 0, yaw: 0, aboard: -1 }, y: -0.3, pitch, sailing: false, swimming: true, diving: false, surface: () => 0 })
    let step = 0, turn = 0, was, high, deep = 99
    for (let f = 0; f < 600; f++) {
      sim.diving = f >= 60 && f < 360
      sim.y = f < 60 ? -0.3 : f < 360 ? Math.max(-5, sim.y - 2 / 60) : Math.min(-0.3, sim.y + 2 / 60)
      r.t = sim.time += 1 / 60
      camera.call(r, 1 / 60)
      const e = r.eye.position
      deep = Math.min(deep, e.y)
      if (f) step = Math.max(step, e.distanceTo(was)), turn = Math.max(turn, Math.abs(r.eye.rotation.x - high))
      was = e.clone()
      high = r.eye.rotation.x
    }
    assert(deep < -2, `the lens was only ${-deep.toFixed(2)} m under`)
    assert(step < 0.5, `the lens jumps ${step.toFixed(2)} m at the water line, pitch ${pitch}`)
    assert(turn < 0.15, `the view jumps ${turn.toFixed(2)} rad at the water line, pitch ${pitch}`)
    assert(was.y > 0.2, `the lens stays ${(0.24 - was.y).toFixed(2)} m too low after a dive`)
  }
}
if (process.argv[2] === 'mutant') {
  for (const [name, a, b] of [
    ['walls are not seen', 'for (const o of s.solid) k =', 'for (const o of one) k ='],
    ['no look ahead', 'let soft = 99\n  if (!cut)', 'let soft = 99\n  if (dt < 0)'],
    ['no other way round', 'if (level || straight >= v.want)', 'if (true)'],
    ['the ground is not seen', 'return floor(spot)', 'return -99'],
    ['a ceiling close over her does not count', 'if (from ? c < wide : c <= 0)', 'if (c < r)'],
    ['it snaps in at a corner', 'i < 17 && hard', 'i < 1 && hard'],
    ['it snaps in when she turns quickly', 'if (!cut && !level && hard < l.room - pull * dt)', 'if (!cut && !level && hard < l.room - pull * dt && Math.abs(turned) < dt * 6)'],
    ['the end in a rock is not looked at', 'while (k > 0 && bare', 'while (k < 0 && bare'],
    ['a ceiling is taken for a side', 'over - 0.001', 'over - 0.011'],
    ['long steps over the ground', 'Math.min(was * 0.5, 1.5)', '3.6'],
    ['changes are not seen', 'to.turn === changes.n && ', ''],
  ]) {
    edit = (s) => { assert(s.includes(a), 'nothing to break: ' + name); return s.replace(a, b) }
    let said = ''
    try { check(load(), () => {}) } catch (e) { said = e.message }
    assert(said, 'not noticed: ' + name)
    console.log('noticed:', name, '->', said)
  }
  edit = (s) => s
  assert.throws(() => ship(load(), (s) => s.replace('s.surface(eye.position) + 0.24', 's.surface(j) + 0.24')), /too low on the water/)
  console.log('noticed: the sea is taken at her feet')
  assert.throws(() => surfacing(load(), (s) => s.replace('this.ease *= 1 - over', 'this.ease = 0')), /the lens jumps/)
  console.log('noticed: the lens is thrown across the water line')
  assert.throws(() => surfacing(load(), (s) => s.replace('pitch = Math.min(pitch, this.lid)', 'if (under) pitch = Math.min(pitch, 0.24)')), /(lens|view) jumps/)
  console.log('noticed: the view is thrown down under water')
} else { check(load(), console.log); ship(load()); surfacing(load()); console.log('lens-check ok') }

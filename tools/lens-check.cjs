// The rules of src/game/lens.ts: the lens never stands in or behind something solid or the ground, does not jump, and seldom comes close.
// `node tools/lens-check.cjs mutant` breaks one rule after the other on purpose: each must be noticed.
const fs = require('fs'), path = require('path'), ts = require('typescript'), assert = require('assert')
const O = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }, FILE = path.join(__dirname, '../src/game/lens.ts')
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
const trunk = post(-3, 4.6, 0.4, 20, { tree: true }), all = [...world, trunk]
const shapes = world.flatMap((w) => w.parts ?? [S.part(w.x, w.z, 0, 0, w.r, 0, -99, w.h)]), solid = shapes.filter((o) => S.reach(o) > 0.5)
const floor = (p) => Math.max(0, p.z - 11) * 0.9
const inside = (e) => solid.some((o) => e.y > o.lo - 0.05 && e.y < S.topAt(o, e.x, e.z) + 0.05 && S.gap(o, e.x, e.z, e.y) < 0.05)

function walk(L, speed, turn, dt, count) {
  const out = { frames: 0, inside: 0, behind: 0, ground: 0, near: 0, jump: 0, jumps: 0, far: 0 }
  for (let s = 0; s < count; s++) {
    let p
    do p = { x: span(-14, 15), z: span(-14, 12) }; while (shapes.some((o) => S.gap(o, p.x, p.z) < 0.4 && o.lo < 1.7) || inside({ x: p.x, y: 1.3, z: p.z }))
    const l = L.lens(), t = L.things(), v = { head: { x: 0, y: 0, z: 0 }, past: { x: 0, y: 0, z: 0 }, yaw: span(0, 6.28), pitch: span(-0.1, 0.4), far: 4.05, side: 0.34, want: 2.43 }, was = { x: 0, y: 0, z: 0 }, spin = span(-turn, turn)
    let a = span(0, 6.28), y = floor(p)
    for (let f = 0; f * dt < 5; f++) {
      a += Math.sin(f * dt + s) * dt
      const go = speed * Math.min(1, f * dt / 0.2) * dt, to = { x: p.x + Math.sin(a) * go, z: p.z - Math.cos(a) * go } // she gets up speed as in the game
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
  // slipping round a corner in full run is not foreseen: then it comes in at once. On the move she slides along walls and looks away from them
  for (const [name, speed, turn, dt, count, close, jumps] of [['stands and turns', 0, 1.2, 1 / 60, 60, 0.05, 0], ['walks', 3.2, 1, 1 / 60, 60, 0.14, 0], ['runs', 8.8, 1, 1 / 60, 60, 0.14, 0.001], ['30 frames a second', 3.2, 1, 1 / 30, 60, 0.14, 0], ['144 frames a second', 3.2, 1, 1 / 144, 25, 0.14, 0.0002]]) {
    const o = walk(L, speed, turn, dt, count), near = o.near / o.frames
    say(name.padEnd(20), 'frames', o.frames, 'in or behind', o.inside + o.behind, 'in the ground', o.ground, 'under 1.2 m', (near * 100).toFixed(1) + ' %', 'largest step', o.jump.toFixed(2), 'm, jumps', o.jumps)
    assert(o.inside + o.behind + o.ground === 0, `${name}: the lens stood in or behind something, ${o.inside} in, ${o.behind} behind, ${o.ground} in the ground`)
    assert(o.jumps <= jumps * o.frames, `${name}: ${o.jumps} jumps, up to ${o.jump.toFixed(2)} m`)
    assert(near < close, `${name}: ${(near * 100).toFixed(1)} % closer than 1.2 m`)
    assert(o.far > 3.9, `${name}: never at its full length`)
  }
  // a trunk of the forest and a thin post let the boom pass, a column does not
  const behind = (list, kept) => {
    const l = L.lens(), t = L.things(), v = { head: { x: 0, y: 1.55, z: 0 }, past: { x: 0, y: 1.55, z: 0 }, yaw: 0, pitch: 0.14, far: 4.05, side: 0, want: 0 }
    L.gather(t, list, v.head, 6, () => kept)
    L.follow(l, t, () => 0, v, 0, true, true)
    return Math.hypot(l.x, l.y - 1.55, l.z)
  }
  assert(behind([post(0, 2, 0.4, 20, { tree: true })], false) > 4, 'a trunk holds the boom')
  assert(behind([post(0, 2, 0.12, 3)], false) > 4, 'a thin post holds the boom')
  assert(behind([post(0, 2, 0.6, 6)], false) < 1.3, 'a column does not hold the boom')
  assert(behind([post(0, 2, 0.6, 20, { tree: true })], true) < 1.3, 'a tree of the approach does not hold the boom')
  // what was taken down is gone from the list at once
  const t = L.things(), hut = post(0, 2, 1, 3), at = { x: 0, z: 0 }
  L.gather(t, [hut], at, 6, () => false)
  hut.r = 0.6
  S.changes.n++
  L.gather(t, [hut], at, 6, () => false)
  assert(t.solid[0].round === 0.6, 'a changed solid is not looked up again')
}
const load = () => { delete require.cache[FILE]; return require(FILE) }
if (process.argv[2] === 'mutant') {
  for (const [name, a, b] of [
    ['walls are not seen', 'let k = ray(s.solid, x, y, z, at.x, at.y, at.z, wide)', 'let k = 1'],
    ['no look ahead', 'let soft = 99\n  if (!cut)', 'let soft = 99\n  if (dt < 0)'],
    ['no other way round', 'if (level || straight >= v.want)', 'if (true)'],
    ['the ground is not seen', 'let y = floor(spot)', 'let y = -99'],
    ['changes are not seen', 'to.turn === changes.n && ', ''],
  ]) {
    edit = (s) => { assert(s.includes(a), 'nothing to break: ' + name); return s.replace(a, b) }
    let said = ''
    try { check(load(), () => {}) } catch (e) { said = e.message }
    assert(said, 'not noticed: ' + name)
    console.log('noticed:', name, '->', said)
  }
} else { check(load(), console.log); console.log('lens-check ok') }

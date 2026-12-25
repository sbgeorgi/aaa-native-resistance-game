// What is drawn meets the ground: soles on stairs, the flat walk left as it was, limp bodies on tops, against walls and out of the temple's stone.
// Usage: node tools/feet-check.cjs
const assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs'), ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, f)
const T = require('three'), load = (f) => require(path.join('../src/game', f))
const { Actor } = load('actor.ts'), { Ragdoll, fallVelocity } = load('physics.ts'), { part } = load('solids.ts')

function figure() {
  const g = new T.Group(), mk = (n, x, y) => { const m = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.1), new T.MeshStandardMaterial()); m.name = n; m.position.set(x, y, 0); g.add(m) }
  mk('Torso', 0, 0.943); mk('Chest', 0, 1.15); mk('Head', 0, 1.476)
  for (const [s, x] of [['L', -1], ['R', 1]]) { mk('Arm' + s, 0.237 * x, 1.361); mk('Elbow' + s, 0.25 * x, 1.2); mk('Hand' + s, 0.28 * x, 1.055); mk('Leg' + s, 0.095 * x, 0.883); mk('Foot' + s, 0.095 * x, 0.474) }
  const a = new Actor(g, new T.Scene(), new T.Texture(), 1); a.seed = 1
  return a
}
// Walks ten seconds towards -z over `ground`; how far the planted and the swinging soles go into it (m)
function walk(ground, speed, way) {
  const a = figure(), dt = 1 / 60
  let z = 0, level = ground(0, 0), sink = 0, swing = 0, off = 0, n = 0, drop = 0
  a.root.rotation.y = way < 0 ? 0 : Math.PI
  for (let i = 0; i < 600; i++) {
    z += way * speed * dt
    level += Math.max(-5 * dt, Math.min(5 * dt, ground(0, z) - level))
    a.root.position.set(0, level, z); a.pose(dt, i * dt, speed, 0, { floor: ground, near: true })
    if (i < 120) continue
    a.root.updateMatrixWorld(true); drop = Math.max(drop, a.drop)
    a.feet.forEach((f, k) => {
      const ankle = a.root.getObjectByName('Ankle' + (k ? 'R' : 'L')), at = ankle.getWorldPosition(new T.Vector3()), q = ankle.getWorldQuaternion(new T.Quaternion())
      const low = Math.min(...[0.01, -0.13].map((o) => { const p = new T.Vector3(0, -0.088, o).applyQuaternion(q).add(at); return p.y - ground(p.x, p.z) }))
      if (f.s >= 1) { sink = Math.max(sink, -low); off += Math.abs(low); n++ } else swing = Math.max(swing, -low)
    })
  }
  return { sink, swing, off: off / n, drop }
}
const stairs = (rise, tread) => (x, z) => Math.floor(-z / tread + 0.5) * rise
for (const [rise, tread] of [[0.3, 0.5], [0.4, 0.6]]) for (const way of [-1, 1]) {
  const r = walk(stairs(rise, tread), 1.5, way), name = `stairs ${rise}/${tread} ${way < 0 ? 'up' : 'down'}`
  assert.ok(r.sink < 0.04, `${name}: a planted sole is ${r.sink.toFixed(2)} m inside a tread`)
  assert.ok(r.swing < 0.1, `${name}: a swinging foot goes ${r.swing.toFixed(2)} m through a step`)
  assert.ok(r.off < 0.03, `${name}: soles are ${r.off.toFixed(2)} m off the treads`)
  assert.ok(r.drop <= 0.64, `${name}: hips drop ${r.drop.toFixed(2)} m`)
}
const flat = walk(() => 0, 1.5, -1)
assert.ok(flat.sink < 0.01 && flat.off < 0.01, `flat ground: ${JSON.stringify(flat)}`)

// Limp bodies
const V = () => new T.Vector3()
const body = () => {
  const stand = [[0, 0.943], [0, 1.45], [0, 1.6], [-0.2, 1.36], [-0.23, 1.1], [-0.26, 0.86], [0.2, 1.36], [0.23, 1.1], [0.26, 0.86], [-0.095, 0.883], [-0.095, 0.474], [-0.095, 0.08], [0.095, 0.883], [0.095, 0.474], [0.095, 0.08]].map(([x, y]) => new T.Vector3(x, y, 0))
  const r = new Ragdoll(); r.begin(stand, fallVelocity(0, 1, 'head', 4, 1.1, V(), 1), 1, 1)
  return r
}
const fall = (parts, wall) => { const r = body(); for (let f = 0; f < 240; f++) r.step(1 / 60, () => 0, parts, wall); return r.p }
const table = fall([part(0, 0, 2, 2, 0, 0, -99, 0.6, true)])
assert.ok(table.every((p) => p.y > 0.6), `a body lies on a top, not in it: lowest ${Math.min(...table.map((p) => p.y)).toFixed(2)}`)
const walled = fall([part(0, 1.4, 3, 0.5, 0, 0, -99, 3)])
assert.ok(walled.every((p) => p.z < 0.91), `a body does not go into a wall: deepest ${Math.max(...walled.map((p) => p.z)).toFixed(2)} past its face at 0.9`)
const stone = fall([], (p) => { p.z = Math.min(p.z, 0.6) })
assert.ok(stone.every((p) => p.z < 0.62), `the temple's walls hold a limp body: ${Math.max(...stone.map((p) => p.z)).toFixed(2)}`)
assert.ok(fall([]).some((p) => p.z > 0.91), 'without the wall the same fall reaches past it')
console.log('Soles keep to treads, the flat walk is true, limp bodies lie on tops and stay out of walls.')

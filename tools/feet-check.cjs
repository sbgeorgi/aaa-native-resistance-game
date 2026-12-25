// What is drawn meets the ground: soles on stairs, the flat walk left as it was, limp bodies on tops, against walls and out of the temple's stone.
// Usage: node tools/feet-check.cjs
const assert = require('node:assert/strict'), path = require('node:path'), fs = require('node:fs'), ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, f)
const T = require('three'), SRC = process.env.FEET_SRC || path.join(__dirname, '../src'), load = (f) => require(path.resolve(SRC, 'game', f))
const { Actor } = load('actor.ts'), { Ragdoll, fallVelocity } = load('physics.ts'), { part, deckAt } = load('solids.ts')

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
  stand.forEach((q) => { q.x0 = q.x; q.y0 = q.y })
  const r = new Ragdoll(); r.begin(stand, fallVelocity(0, 1, 'head', 4, 1.1, V(), 1), 1, 1)
  r.p.forEach((q, i) => { q.x0 = stand[i].x0; q.y0 = stand[i].y0 })
  return r
}
const fall = (parts) => { const r = body(); for (let f = 0; f < 240; f++) r.step(1 / 60, () => 0, parts); return r.p }
const table = fall([part(0, 0, 6, 6, 0, 0, -99, 0.6, true)])
assert.ok(table.every((p) => p.y > 0.6), `a body lies on a top, not in it: lowest ${Math.min(...table.map((p) => p.y)).toFixed(2)}`)
const walled = fall([part(0, 1.4, 3, 0.5, 0, 0, -99, 3)])
assert.ok(walled.every((p) => p.z < 0.91), `a body does not go into a wall: deepest ${Math.max(...walled.map((p) => p.z)).toFixed(2)} past its face at 0.9`)
assert.ok(fall([]).some((p) => p.z > 0.91), 'without the wall the same fall reaches past it')

// Bodies dying beside the walls and furniture of real temples: no limb is carried off to another free spot, none ends in stone
const game = require('esbuild').buildSync({ stdin: { contents: ['dungeon', 'actors', 'loot-beam', 'solids', 'world'].map((f) => `export * from ${JSON.stringify(path.resolve(SRC, 'game', f).replaceAll('\\', '/'))}`).join('\n'), resolveDir: path.join(__dirname, '..'), loader: 'ts' },
  bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three', 'three/*', '@/ui/*'], loader: { '.css': 'empty' }, tsconfig: path.join(__dirname, '../tsconfig.json'), logLevel: 'error' })
const mod = { exports: {} }
Function('module', 'exports', 'require', game.outputFiles[0].text)(mod, mod.exports, (id) => id.startsWith('@/ui') ? {} : require(id))
const { dungeonFor, stepped, level, gap, ground: groundAt } = mod.exports
const LINKS = [[0, 1], [1, 2], [3, 4], [4, 5], [6, 7], [7, 8], [9, 10], [10, 11], [12, 13], [13, 14]]
const stretched = (cave, only) => {
  const d = dungeonFor({ cave }), rooms = d.plan.rooms
  let seed = 21, n = 0, worst = 0, buried = 0
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const walled = (p) => [0.45, 0.7].some((r) => Array.from({ length: 16 }, (_, a) => ({ x: p.x + Math.cos(a * 0.3927) * r, z: p.z + Math.sin(a * 0.3927) * r })).some((q) => { const o = { ...q }; d.confine(q); return Math.hypot(q.x - o.x, q.z - o.z) > 0.02 }))
  while (n <= Math.max(...only)) {
    const room = rooms[Math.floor(rnd() * rooms.length)], p = { x: room.x + (rnd() - 0.5) * 18, z: room.z + (rnd() - 0.5) * 18 }
    d.confine(p)
    if (!walled(p)) continue
    const a = rnd() * 6.283, yaw = rnd() * 6.28, speed = 2 + rnd() * 2, sd = rnd() * 9
    if (!only.includes(n++)) continue
    const y = d.floor(p), r = new Ragdoll(), stand = body().p.map((q) => V().set(p.x + q.x0 * Math.cos(yaw), y + q.y0, p.z - q.x0 * Math.sin(yaw)))
    r.begin(stand, fallVelocity(Math.cos(a), Math.sin(a), 'head', speed, 1.1, V(), 1), 1, sd)
    const rest = LINKS.map(([i, j]) => r.p[i].distanceTo(r.p[j]))
    for (let f = 0; f < 240; f++) {
      r.step(1 / 60, (x, z) => d.floor({ x, z }), d.near(p).slice())
      r.tether(p.x, p.z, 0.9)
      LINKS.forEach(([i, j], k) => (worst = Math.max(worst, r.p[i].distanceTo(r.p[j]) - rest[k])))
    }
    buried += r.p.filter((q) => d.near(q).some((o) => o.hi === 99 && gap(o, q.x, q.z) < -0.03)).length // 99: a stone cell or a gate
  }
  return [worst, buried]
}
const TEMPLE = [[0, [242]], [1, [17, 110]], [2, [361]]] // of 400 seeded deaths a cave, the ones whose bones a whole body's confine() pulled 0.4 to 1.45 m too long
for (const [cave, only] of TEMPLE) {
  const [w, buried] = stretched(cave, only)
  assert.ok(w < 0.3, `cave ${cave}: a limp body by a wall is pulled apart, a bone ${w.toFixed(2)} m too long`)
  assert.equal(buried, 0, `cave ${cave}: ${buried} joints of a limp body end in the temple's stone`)
}

// Downhill the drawn figure stays on the ground at any speed and frame rate; onto and off a step it is eased
for (const [fps, speed] of [[30, 6.4], [30, 8.8], [20, 8.8]]) {
  let y = 10, bed = 10
  for (let f = 0; f < 30; f++) { const next = bed - (0.8 * speed) / fps; y = stepped(next, next, y, bed, 1 / fps); bed = next; assert.equal(y, bed, `${fps} fps, ${speed} m/s downhill: the figure floats ${(y - bed).toFixed(2)} m`) }
}
// A level deck over falling or rising ground is followed too: the top did not move, so there is no step to ease
for (const [fps, grade] of [[30, 0.8], [20, 0.8], [30, -0.8]]) {
  let y = 10, bed = 9
  for (let f = 0; f < 30; f++) { const under = bed; bed -= (grade * 8.8) / fps; y = stepped(10, bed, y, under, 1 / fps); assert.equal(y, 10, `${fps} fps, grade ${grade}: the figure is ${(y - 10).toFixed(2)} m off a level deck`) }
}
assert.ok(Math.abs(stepped(1.4, 1, 1, 1, 1 / 60) - (1 + 5 / 60)) < 1e-9 && Math.abs(stepped(1, 1, 1.4, 1, 1 / 60) - (1.4 - 5 / 60)) < 1e-9, 'a step up and down is eased')

// A drop lies on a top up to 1.2 m over the ground, not on one over that
const over = (h) => { const p = { x: 0, z: 0 }, bed = level(p), top = part(0, 0, 1, 1, 0, 0, -99, bed + h, true); return level(p, { y: 0, footing: (q, y) => Math.max(bed, deckAt([top], q.x, q.z, y)) }) - Math.max(0, bed) }
assert.ok(over(1.19) > 0 && over(1.25) <= 0 && over(1.6) <= 0, `a drop is lifted to head height: ${[1.19, 1.25, 1.6].map((h) => over(h).toFixed(2))}`)
// Over water the reach counts from the surface, so a drop lies on a canoe's deck however deep the bed
{
  const p = { x: -12, z: -303.8 }, bed = groundAt(p), deck = part(p.x, p.z, 1, 1, 0, 0, -99, 0.5, true)
  assert.ok(bed < -0.7, `the spot is no longer deep water: ${bed}`)
  assert.equal(level(p, { y: 0, footing: (q, y) => Math.max(bed, deckAt([deck], q.x, q.z, y)) }), 0.5, 'a drop over deep water goes under the deck')
}

// A limp body does not measure a part that none of its joints can reach (the list it is handed covers metres round it)
{
  let measured = 0
  const far = part(2.5, 0, 0.2, 0.2, 0, 0, -99, 1)
  Object.defineProperty(far, 'mould', { get: () => void measured++ })
  fall([far])
  assert.equal(measured, 0, `a part 2.5 m off was measured ${measured} times`)
}
console.log('Soles keep to treads, the flat walk is true, limp bodies lie on tops and stay whole and out of walls, slopes and drops are on the ground.')

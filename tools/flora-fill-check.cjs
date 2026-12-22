// 0.26 the wide islands stay full: plants round the hero as close as on the first map, built in small steps, no new draw per cell; paths and a
// landmark every 60 m that block nothing. Usage: node tools/flora-fill-check.cjs
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const T = require('three')
const W = require('../src/game/world.ts'), { landscape } = require('../src/game/village.ts'), { wildSites, reach } = require('../src/game/wilds.ts')
const S = require('../src/game/scars.ts'), { packSpots } = require('../src/game/packs.ts'), F = require('../src/game/flora-trails.ts')
const pen = new Proxy({}, { get: () => () => pen })
globalThis.document ??= { createElement: () => ({ getContext: () => pen }) }
const mesh = () => { const g = new T.Group(); g.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial())); return g }
const lib = () => new Proxy({ getObjectByName: () => mesh() }, { get: (o, k) => o[k] ?? mesh() })
const assets = { textures: new Proxy({}, { get: () => new T.Texture() }), models: new Proxy({}, { get: (_, k) => (k === 'sovereign' ? lib() : mesh()) }), legacy: lib(), house: mesh(), frontier: lib(), court: { brazier: mesh(), stele: mesh() } }

const a = W.islands[1], wild = wildSites(a.id), packs = packSpots(a.id), marks = F.landmarks(a)
// paths and landmarks
const path = F.trail(a).points
assert.ok(path.length > 200, 'the places are joined by paths')
for (const p of path) assert.ok(F.trailAt(a, p.x, p.z) < 1.5, 'a path point is on its path')
for (const m of marks) {
  assert.ok(F.trailAt(a, m.x, m.z) >= 6, 'a landmark stands off the path')
  assert.ok(!wild.some((q) => W.dist(m, q) < reach(q.kind, q.r) + 9), 'and out of every place')
  assert.ok(!packs.some((q) => W.dist(m, q) < 9), 'and off the pack spots')
}
let land_ = 0, near = 0
const known = [...marks, ...wild]
for (let x = -a.rx; x < a.rx; x += 12) for (let z = -a.rz; z < a.rz; z += 12) {
  const p = { x: a.x + x, z: a.z + z }, h = W.bare(p, a)
  if (h < 2 || h > a.peak * 0.8) continue
  land_++
  if (known.some((m) => W.dist(m, p) < 60)) near++
}
assert.ok(near / land_ > 0.92, `something to head for within 60 m (${(100 * near / land_).toFixed(0)}% of the walkable land)`)

const scene = new T.Scene()
let t = performance.now()
const land = landscape(scene, a, assets, { value: 0 }, false, { value: 0 }, undefined, undefined, wild)
const built = performance.now() - t
const fill = land.fill
assert.equal(fill.meshes.length, 5, 'five draws of fill, whatever the island')

// static plants of the kinds the fill adds to, read before the first cull
const dummy = new T.Matrix4(), statics = [], same = fill.meshes.map((m) => m.geometry)
land.parent.traverse((o) => {
  if (!o.isInstancedMesh || fill.meshes.includes(o) || !same.includes(o.geometry)) return
  const k = same.indexOf(o.geometry), list = (statics[k] ??= [])
  for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, dummy); list.push({ x: dummy.elements[12], z: dummy.elements[14] }) }
})
// walk the hero over inland ground and count what stands within 30 m
const cam = new T.PerspectiveCamera(), frustum = new T.Frustum()
frustum.setFromProjectionMatrix(cam.projectionMatrix)
const spots = marks.filter((m) => m.z - a.z + a.rz > 140).filter((_, i) => i % 7 === 0).slice(0, 12)
const sum = { old: [0, 0, 0, 0, 0], now: [0, 0, 0, 0, 0] }
let steps = 0, held = 0
const took = []
for (const hero of spots) {
  for (let n = 0; n < 400; n++) {
    const size = fill.cells.size
    t = performance.now()
    fill.update(frustum, hero, 1)
    took.push(performance.now() - t)
    steps++
    if (n && fill.cells.size === size) break
  }
  held = Math.max(held, fill.cells.size)
  for (let k = 0; k < 5; k++) {
    const close = (statics[k] ?? []).filter((p) => W.dist(p, hero) < 30).length
    let more = 0
    for (const c of fill.cells.values()) { const m = c.parts[k].at; for (let i = 0; i < c.parts[k].n; i++) if (Math.hypot(m[i * 16 + 12] - hero.x, m[i * 16 + 14] - hero.z) < 30) more++ }
    sum.old[k] += close
    sum.now[k] += close + more
  }
}
const gain = sum.now.map((n, k) => +(n / Math.max(1, sum.old[k])).toFixed(1))
// a main island is four times the ground of the first map, so four times what the fixed scatter leaves is the old density
for (const k of [0, 1, 2, 3, 4]) assert.ok(gain[k] > 2.8, `kind ${k} is back near the first map's density (x${gain[k]})`)
// the second worst, so one collector pause on a busy machine does not fail it
const worst = took.sort((p, q) => q - p)[1]
assert.ok(worst < 40, `no building step over 40 ms (worst ${worst.toFixed(1)})`)
assert.ok(held < 420, `cells left behind are dropped (${held} held at most)`)
for (const m of fill.meshes) assert.ok(m.count <= m.instanceMatrix.count, 'a pool holds what it draws')
// a cut is for good: its cell comes back without that plant
const far = spots[0]
const settle = () => { for (let n = 0; n < 400; n++) fill.update(frustum, far, 1) }
const tufts = () => [...fill.cells.values()].flatMap((c) => Array.from({ length: c.parts[4].n }, (_, i) => ({ x: c.parts[4].at[i * 16 + 12], z: c.parts[4].at[i * 16 + 14] })))
settle()
const cut = tufts().sort((p, q) => W.dist(p, far) - W.dist(q, far))[0], there = (p) => Math.abs(p.x - cut.x) < 0.01 && Math.abs(p.z - cut.z) < 0.01
assert.ok(W.dist(cut, far) < 40 && land.plants.has(S.subKey(a.id, cut.x, cut.z)), 'a swing can find a streamed tuft')
land.apply({ island: a.id, id: 0, k: 'cut', state: 2, x: cut.x, z: cut.z, y: 0, size: 1, cut: [S.subKey(a.id, cut.x, cut.z)] })
settle()
assert.ok(!tufts().some(there), 'a cut tuft stays cut when its cell is built again')
// the near tile is made in steps: none long, and the ground still faces up
const job = require('../src/game/terrain.ts').tiler(a, 2, new T.MeshStandardMaterial())
let step, long = 0
do { t = performance.now(); step = job.next(); long = Math.max(long, performance.now() - t) } while (!step.done)
assert.ok(long < 40, `no tile step over 40 ms (worst ${long.toFixed(1)})`)
const geo = step.value.geometry, v = [0, 1, 2].map(() => new T.Vector3()), face = new T.Triangle(), up = new T.Vector3()
for (let i = 0; i < geo.index.count; i += 3000) {
  v.forEach((q, k) => q.fromBufferAttribute(geo.attributes.position, geo.index.getX(i + k)))
  assert.ok(face.set(...v).getNormal(up).y > 0, 'a ground triangle faces the sky')
}
land.unload()
assert.equal(scene.children.length, 0, 'an island left far behind leaves the scene')
console.log(`flora-fill-check: passed. ${marks.length} landmarks, ${(100 * near / land_).toFixed(0)}% of land within 60 m of one; near-hero x${gain.join(' x')} (rock, plate, banana, fern, grass); build ${built.toFixed(0)} ms, worst step ${worst.toFixed(1)} ms of ${steps}, tile step ${long.toFixed(1)} ms.`)

// 0.32 stones are solid as they are drawn: the forms in src/game/moulds.ts are those of the models (tools/mould-bake.cjs makes them), every stone of an
// island that stands out of the ground has its form in exactly its place, and a body walks over, onto and round one without being thrown.
const assert = require('assert'), { game, read, off, heights, N } = require('./mould-bake.cjs')
const pen = new Proxy({}, { get: () => () => pen })
globalThis.document ??= { createElement: () => ({ getContext: () => pen }) }
;(async () => {
  const g = game(true), { T, solids: S, moulds: M, world: W } = g, { tris } = await read(g), names = Object.keys(N), form = Object.fromEntries(names.map((n) => [n, M.stoneForm(n)]))
  // 1. the forms are the models'
  for (const n of names) {
    const e = off(S, form[n], tris[n])
    assert(e.top50 < 0.05 && Math.max(-e.thin, e.fat) < 0.07 && Math.abs(e.mid) < 0.03, `${n} is not the drawn stone any more (${JSON.stringify(e)}): run tools/mould-bake.cjs`)
    const wide = Math.max(...tris[n].flat().filter((p) => p[1] > form[n].lo).map((p) => Math.hypot(p[0], p[2])))
    assert(M.stoneWide(n) >= wide - 1e-3 && M.stoneWide(n) < wide + 0.03, `${n} is ${wide} wide`)
    // on a slope the low side of a stone stands free: what carries a body has drawn stone within a cell of it, where there is none nothing does, and it ends below where the drawn stone ends
    const o = S.rock(form[n], 0, 0, 0, 0, 1), m = 241, half = 1.3, cell = (2 * half) / (m - 1), real = heights(tris[n], m, half, -99), w = Math.ceil((2 * form[n].half) / (form[n].n - 1) / cell)
    let air = 0, bare = 0
    for (let k = 0; k < m; k += 2) for (let i = 0; i < m; i += 2) {
      const top = S.deckAt([o], i * cell - half, k * cell - half, 9)
      if (top < -2) { if (real[k * m + i] > form[n].lo + 0.1) bare++; continue }
      let h = -99
      for (let b = Math.max(0, k - w); b <= Math.min(m - 1, k + w); b++) for (let a = Math.max(0, i - w); a <= Math.min(m - 1, i + w); a++) h = Math.max(h, real[b * m + a])
      if (h < top - 0.1) air++
    }
    assert(!air && !bare, `${n}: ${air} places carry a body on air, ${bare} let it into the stone`)
    const low = tris[n].flat().reduce((l, p) => Math.min(l, p[1]), 9)
    assert(form[n].lo < low + 0.06 || form[n].lo <= -0.2, `${n} is drawn down to ${low}, solid down to ${form[n].lo}`)
  }
  // 2. islands with stand-ins for all models but the stones: what is drawn is solid
  const box = () => { const o = new T.Group(); o.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial())); return o }
  const lib = () => new Proxy({ getObjectByName: box }, { get: (o, k) => o[k] ?? box() })
  const scans = Object.fromEntries([...names.slice(2), 'dead_tree_trunk', 'dead_tree_trunk_02', 'tree_stump_01', 'root_cluster_01'].map((n) => { const geometry = new T.BoxGeometry(); geometry.name = n; return [n, { geometry, material: new T.MeshStandardMaterial() }] }))
  const assets = { textures: new Proxy({}, { get: () => new T.Texture() }), models: new Proxy({}, { get: (_, k) => (k === 'sovereign' ? lib() : box()) }), legacy: lib(), house: box(), frontier: lib(), court: { brazier: box(), stele: box() }, scans }
  let stones = 0, low = 0
  for (const [id, fast] of [[9, false], [9, true], [1, false]]) {
    const a = W.islands[id], scene = new T.Scene(), land = g.landscape(scene, a, assets, { value: 0 }, fast, { value: 0 }, undefined, undefined, g.wildSites(id))
    const blob = fast ? 'blobLow' : 'blob', own = g.cliffShape(fast).getAttribute('position'), at = new Map()
    const key = (x, y, z) => [x, y, z].map((v) => Math.round(v * 100)).join()
    for (const b of land.barriers) for (const o of b.parts ?? []) if (o.mould) { assert(b.h === o.hi && b.r >= 0.99 * o.size, 'the circle of a stone'); assert(Math.abs(o.lo - o.base - o.mould.lo * o.size) < 1e-6, 'a wall under a stone where nothing is drawn'); at.set(key(Math.fround(o.x), Math.fround(o.base), Math.fround(o.z)), o) }
    assert(!land.barriers.some((b) => b.k === 'boulder' && !b.parts), 'a barrier without its stone')
    const seen = (n, m) => { // the matrix of a drawn stone: its size and turn in the first column, its place in the last
      const size = Math.hypot(m[0], m[2]), x = m[12], y = m[13], z = m[14], o = at.get(key(x, y, z))
      if (y + form[n].hi * size < W.bare({ x, z }, a) + 0.25) { low++; return }
      assert(o && Math.abs(o.size - size) < 1e-3 && Math.abs(o.c * size - m[0]) < 1e-3 && Math.abs(-o.s * size - m[2]) < 1e-3 && o.mould === form[n], `a ${n} of size ${size.toFixed(2)} at ${x.toFixed(1)}, ${z.toFixed(1)} (island ${id}) is not solid as drawn`)
      stones++
    }
    const fill = land.fill.meshes
    scene.traverse((o) => {
      if (!o.isInstancedMesh || fill.includes(o)) return
      const p = o.geometry.getAttribute('position'), n = names.includes(o.geometry.name) ? o.geometry.name : p.count === own.count && p.getX(5) === own.getX(5) && p.getY(9) === own.getY(9) ? blob : null
      for (let k = 0; n && k < o.instanceMatrix.count; k++) seen(n, o.instanceMatrix.array.subarray(k * 16, k * 16 + 16))
    })
    for (let k = 0; k < 9; k++) {
      for (let n = -1; n !== land.fill.cells.size;) { n = land.fill.cells.size; land.fill.update(new T.Frustum(), { x: a.x + ((k % 3) - 1) * a.rx * 0.5, z: a.z + (Math.floor(k / 3) - 1) * a.rz * 0.5 }, 1) } // a few cells a call
      for (const c of land.fill.cells.values()) for (let e = 0; e < c.parts[0].n; e++) seen(blob, c.parts[0].at.subarray(e * 16, e * 16 + 16))
    }
  }
  assert(stones > 2500, 'too few stones looked at: ' + stones)
  // 3. a body that walks at a stone: over a low one, round or onto a high one, never in it, never thrown
  let over = 0, slid = 0 // at the sizes that are drawn
  for (const n of names) for (const size of n === 'rock_moss_set_01' ? [1.5, 2, 2.4] : n.startsWith('blob') ? [0.4, 0.7, 1.3, 1.6, 4.5] : [1.2, 2.4, 4.1]) for (let d = 0; d < 24; d++) {
    const ground = n.startsWith('blob') ? 0.28 : 0.373, o = S.rock(form[n], 0, -ground * size, 0, 0.7, size), dir = d * 0.2618, side = ((d % 5) - 2) * 0.2 * size, far = 1.3 * size + 0.8
    const p = { x: Math.sin(dir) * far + Math.cos(dir) * side, z: Math.cos(dir) * far - Math.sin(dir) * side }
    let y = 0, held = 0
    for (let t = 0; t < (2 * far) / 0.084; t++) {
      const q = { x: p.x - Math.sin(dir) * 0.084, z: p.z - Math.cos(dir) * 0.084 }
      if (S.slide([o], p, q, y, S.HERO)) slid++
      const up = Math.max(0, S.deckAt([o], q.x, q.z, y)), way = Math.hypot(q.x - p.x, q.z - p.z)
      assert(way < 0.301, `thrown ${way} by a ${n} of size ${size}`)
      held = S.HERO.r - S.gap(o, q.x, q.z, y + S.STEP) < 0.02 ? 0 : held + 1 // down from a top onto a flank: led out in a few ticks
      assert(up - y < S.STEP + 1e-6 && held < 4, `inside a ${n} of size ${size}`)
      p.x = q.x; p.z = q.z; y = up
    }
    if ((form[n].hi - ground) * size < S.STEP) { assert(p.x * Math.sin(dir) + p.z * Math.cos(dir) < -0.7 * far, `a knee-high ${n} stopped her`); over++ }
  }
  assert(over > 60 && slid > 1000, `the walk met too little: ${over}, ${slid}`)
  console.log(`rocks: ok (${stones} drawn stones solid, ${low} pebbles left to the ground, ${over} walked over, ${slid} slices along a stone)`)
  process.exit(0)
})().catch((e) => { console.error(e.message); process.exit(1) })

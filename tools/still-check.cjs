// 0.31 still things drawn together (still-merge.ts): every triangle stays where it was with its own colour, shine and grain,
// hooked, glowing, see-through and watched parts are left alone, and a built island's camps and fort walls take few draws.
// Usage: node tools/still-check.cjs
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const T = require('three')
const { grain } = require('../src/game/materials.ts'), { fieldLit } = require('../src/game/depths/light.ts'), { mergeStill } = require('../src/game/still-merge.ts')
const W = require('../src/game/world.ts'), { landscape } = require('../src/game/village.ts'), { wildSites } = require('../src/game/wilds.ts')

const bark = new T.Texture(), rock = new T.Texture()
const kit = (map, scale, depth, look) => { const m = new T.MeshStandardMaterial(look); if (map) grain(m, map, scale, depth); return fieldLit(m) }
const wood = kit(bark, 1.7, 1, { color: 0x957959, roughness: 0.85 }), walnut = kit(bark, 2.6, 0.8, { color: 0x614530, roughness: 0.85 })
const stone = kit(rock, 0.7, 1, { color: 0xadaaa2, roughness: 0.95 }), iron = kit(null, 0, 0, { color: 0x7c7c7e, roughness: 0.42, metalness: 0.9 })
assert.equal(wood.customProgramCacheKey(), walnut.customProgramCacheKey(), 'grain differs by uniforms, not by shader')
assert.equal(wood.customProgramCacheKey(), stone.customProgramCacheKey())

// ---- 1. Geometry and looks ----
const group = new T.Group()
const add = (m, x, z, sx = 1, ry = 0.4) => {
  const o = new T.Mesh(new T.BoxGeometry(1, 2, 0.5), m)
  o.position.set(x, 1, z)
  o.rotation.y = ry
  o.scale.set(sx, Math.abs(sx), Math.abs(sx))
  o.castShadow = o.receiveShadow = true
  group.add(o)
  return o
}
const still = [add(wood, 0, 0), add(walnut, 3, 0, -1.5), add(stone, 6, 0), add(stone, 9, 0), add(iron, 12, 0), add(iron, 13, 0)]
const glow = kit(null, 0, 0, { emissive: 0x25c9b4 }), sheer = kit(null, 0, 0, { transparent: true, opacity: 0.5 })
const hooked = kit(bark, 1, 1, {})
const prior = hooked.onBeforeCompile
hooked.onBeforeCompile = (s, gl) => prior.call(hooked, s, gl)
const lamps = [add(glow, 22, 0), add(glow, 23, 0)]
const kept = add(wood, 20, 0), left = [add(sheer, 24, 0), add(sheer, 25, 0), add(hooked, 26, 0), add(hooked, 27, 0), kept]
const hidden = add(wood, 28, 0), cutout = kit(null, 0, 0, { alphaTest: 0.5 })
hidden.visible = false
left.push(hidden, add(cutout, 29, 0), add(cutout, 30, 0))

// each triangle in world space, wound as it is drawn, with what its shader reads
function triangles(meshes) {
  const out = []
  for (const o of meshes) {
    const g = o.geometry, p = g.attributes.position, at = g.index ? (i) => g.index.getX(i) : (i) => i, v = new T.Vector3()
    o.updateWorldMatrix(true, false)
    const flipped = o.matrixWorld.determinant() < 0, baked = !!g.attributes.kit, m = o.material
    for (let i = 0; i < (g.index?.count ?? p.count); i += 3) {
      const corner = [0, 1, 2].map((k) => {
        const n = at(i + k)
        const world = v.fromBufferAttribute(p, n).applyMatrix4(o.matrixWorld).toArray()
        const normal = v.fromBufferAttribute(g.attributes.normal, n).applyNormalMatrix(new T.Matrix3().getNormalMatrix(o.matrixWorld)).toArray()
        const rest = baked ? g.attributes.grainRest : p
        const look = baked
          ? [...v.fromBufferAttribute(g.attributes.color, n).toArray(), g.attributes.kit.getX(n), g.attributes.kit.getY(n), g.attributes.kit.getZ(n), g.attributes.kit.getW(n)]
          : [...m.color.toArray(), m.roughness, m.metalness]
        const [scale, depth] = baked ? [look[5], look[6]] : m.userData.grain ?? [0, 0]
        return { world, normal, look: look.slice(0, 5), grain: [scale, depth], rest: rest ? v.fromBufferAttribute(rest, n).toArray() : null }
      })
      if (flipped) [corner[1], corner[2]] = [corner[2], corner[1]]
      out.push(corner)
    }
  }
  return out
}
const R = (a) => a.map((x) => Math.round(x * 1000) / 1000 + 0).join()
// the winding matters, the first corner does not
const id = (t, full) => { const c = t.map((q) => R(q.world) + '/' + R(q.normal) + '/' + R(q.look) + (full ? '/' + R(q.rest) : '')); const i = c.indexOf([...c].sort()[0]); return [0, 1, 2].map((k) => c[(i + k) % 3]).join('|') }
for (const m of [wood, walnut, stone]) m.userData.grain = m === wood ? [1.7, 1] : m === walnut ? [2.6, 0.8] : [0.7, 1]
const before = triangles(still), grained = before.filter((_, i) => i < 48)
const draws = () => group.children.length
const was = draws()
mergeStill(group, new Set([kept]))
const all = group.children.filter((o) => o.name === 'still'), merged = all.filter((o) => o.material !== glow)
// glow changes with the hour: its parts keep the very material, so they follow it
assert.equal(all.length - merged.length, 1)
assert.ok(lamps.every((o) => !o.parent))
assert.equal(draws(), was - still.length - lamps.length + all.length)
assert.equal(merged.length, 2, 'one draw a grain picture, the metal along with one of them')
for (const o of left) assert.equal(o.parent, group, 'see-through, hooked and watched parts stay')
const after = triangles(merged)
assert.deepEqual(after.map((t) => id(t)).sort(), before.map((t) => id(t)).sort(), 'same corners, colours, shine and winding')
const full = new Set(after.map((t) => id(t, true)))
for (const t of grained) assert.ok(full.has(id(t, true)), 'the grain keeps the part\'s own space')
const scales = new Set(after.flatMap((t) => t.map((q) => R(q.grain))))
assert.deepEqual([...scales].sort(), ['0,0', '0.7,1', '1.7,1', '2.6,0.8'])

// the baked shader patches three's own chunks and is shared
const made = merged[0].material
const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader }
made.onBeforeCompile(shader, {})
for (const word of ['vKit = kit', 'grainPoint = grainRest']) assert.ok(shader.vertexShader.includes(word), word)
for (const word of ['roughnessFactor = vKit.x', 'metalnessFactor = vKit.y', 'grainPoint * vKit.z', 'uField']) assert.ok(shader.fragmentShader.includes(word), word)
assert.equal(made.customProgramCacheKey(), merged[1].material.customProgramCacheKey())
assert.ok(made.userData.sharedAsset)

// parts that cast or take shadows differently keep draws of their own
const shade = new T.Group()
for (const [x, cast, receive] of [[0, true, true], [2, true, true], [4, false, true], [6, false, true], [8, true, false], [10, true, false]]) {
  const o = new T.Mesh(new T.BoxGeometry(), wood)
  o.position.x = x
  o.castShadow = cast
  o.receiveShadow = receive
  shade.add(o)
}
mergeStill(shade)
assert.deepEqual(shade.children.map((o) => `${o.castShadow} ${o.receiveShadow}`).sort(), ['false true', 'true false', 'true true'])

// a textured material merges only with itself, and a cell keeps far ends apart
const wall = new T.MeshStandardMaterial({ map: new T.Texture() }), other = new T.MeshStandardMaterial({ map: new T.Texture() })
const town = new T.Group()
for (const [m, x] of [[wall, 0], [wall, 4], [wall, 200], [wall, 204], [other, 8]]) { const o = new T.Mesh(new T.BoxGeometry(), m); o.position.x = x; town.add(o) }
mergeStill(town, new Set(), 32)
assert.equal(town.children.length, 3)
assert.ok(town.children.filter((o) => o.name === 'still').every((o) => o.material === wall && o.geometry.attributes.uv.count === 48))

// ---- 2. A built island ----
const pen = new Proxy({}, { get: () => () => pen })
globalThis.document ??= { createElement: () => ({ getContext: () => pen }) }
const hut = () => { const g = new T.Group(); g.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ map: new T.Texture() }))); return g }
// a kit prop: three flat parts of its own, as frontier-kit.glb has them
const prop = () => { const g = new T.Group(); for (const [k, m] of [wood, walnut, stone].entries()) { const o = new T.Mesh(new T.BoxGeometry(), m); o.position.y = k; o.castShadow = o.receiveShadow = true; g.add(o) } return g }
const names = new Map()
const frontier = { getObjectByName: (n) => { let o = names.get(n); if (!o) names.set(n, (o = Object.assign(prop(), { name: n }))); return o } }
// huts, stalls and pots can burn or break: theirs carry three kit parts too, so a merge that forgets the keep sets is seen
const thing = (k) => (/^(bohio|bohio-ruin|stall|pots)$/.test(k) ? Object.assign(prop(), { name: 'watched-' + k, userData: { watched: true } }) : hut())
const lib = () => new Proxy({ getObjectByName: thing }, { get: (o, k) => o[k] ?? thing(k) })
const assets = { textures: new Proxy({}, { get: () => new T.Texture() }), models: new Proxy({}, { get: (_, k) => (k === 'sovereign' ? lib() : thing(k)) }), legacy: lib(), house: hut(), frontier, court: { brazier: hut(), stele: hut() } }
let camps = 0
for (const i of [7, 2]) {
  const a = W.islands[i], wild = wildSites(a.id), scene = new T.Scene()
  const land = landscape(scene, a, assets, { value: 0 }, false, { value: 0 }, undefined, undefined, wild)
  const [town, hill, , ...sites] = land.parent.children
  for (const g of sites) {
    let flat = 0, joined = 0
    g.traverse((o) => { if (!o.isMesh) return; if (o.name === 'still') joined++; else if (!o.material.map) flat++ })
    if (!joined) continue
    camps++
    assert.ok(joined <= 6, `a camp draws its still parts in ${joined}`)
    assert.ok(flat <= 2, `${flat} kit parts left single`) // a lone crate keeps the one part that has no partner
  }
  if (i === 7) {
    let walls = 0, joined = 0
    town.traverse((o) => { if (!o.isMesh || o.isInstancedMesh || o.geometry.type !== 'BoxGeometry' && o.name !== 'still') return; if (o.name === 'still') joined++; else walls++ })
    assert.ok(joined > 0 && joined + walls < 40, `the fort's walls: ${joined} merged and ${walls} single`)
    console.log(`fort walls: ${joined} merged draws, ${walls} single boxes left`)
  }
  land.unload()
}
assert.ok(camps > 4, `${camps} camps merged`)

// ---- 3. What can still burn or break keeps its own meshes ----
const { barrierId } = require('../src/game/scars.ts')
const isle = W.islands[2]
const build = (list) => landscape(new T.Scene(), isle, assets, { value: 0 }, false, { value: 0 }, undefined, { list, mask: [] }, wildSites(isle.id))
// town and hill only: a camp's bohio cannot burn and is merged with the rest of the camp
const things = (land) => { const out = []; for (const g of land.parent.children.slice(0, 2)) g.traverse((o) => { if (o.userData.watched) out.push(o) }); return out }
let land = build([])
const huts = things(land).filter((o) => o.name === 'watched-bohio'), stalls = things(land).filter((o) => o.name === 'watched-stall' && o.parent !== land.parent.children[1]) // an outpost stall cannot break
assert.ok(huts.length > 1 && stalls.length > 1, `${huts.length} huts and ${stalls.length} stalls built`)
for (const o of [...huts, ...stalls]) assert.equal(o.children.length, 3, `${o.name} keeps its own meshes`)
// a hut charred in an earlier session can still be brought down in this one
const hill = land.parent.children[1], p = huts.find((o) => o.parent === hill).position.clone(), hutId = barrierId(isle.id, p.x, p.z, 'hut')
land.unload()
land = build([hutId * 4 + 1])
const charred = things(land).find((o) => o.name === 'watched-bohio' && o.position.distanceTo(p) < 0.01)
assert.equal(charred.children.length, 3, 'a charred hut is not merged')
land.apply({ island: isle.id, id: hutId, k: 'hut', state: 2, x: p.x, z: p.z, y: p.y, size: 3 })
assert.ok(!charred.parent && things(land).some((o) => o.name === 'watched-bohio-ruin'), 'and the ruin takes its place')
land.unload()
console.log(`still-check: ok, ${camps} camps`)

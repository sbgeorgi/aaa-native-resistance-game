// How well the solid shapes (shapes.ts, shapes-wild.ts, moulds.ts) match the drawn models, on the real meshes.
//   node tools/shape-fit.cjs --mutant             breaks rows on purpose: each must be caught
//   node tools/shape-fit.cjs [name...] [-v] [--compact|--desktop]   default: both model sets;      name: a row of SHAPES or a mould; "rocks" for all moulds
// For a standing body (r .34, feet to 1.7):
//   sink  how deep drawn triangles 0.35..1.6 m over the feet reach into a body that stands as close as the parts allow
//         (walked in from 72 directions; "deck" is the same for a body standing on top of each walkable part)
//   air   how far the body is then held from the nearest drawn triangle in that band, here up to the top of her head (1.7)
//         (a stone counts as solid under its top, so for moulds everything above 0.35 m is in the band)
//   top   how far a walkable top is from the drawn surface under it, anywhere within a foot's width
// What camps use stands on raw slopes: sink and air are also measured with the ground 0.3 and 0.5 m under and over its base (worst counts).
// top is judged for each walkable part by itself, so one wrong platform is not hidden among many right ones.
// Exit 1 when sink p95 > 0.12, air p95 > 0.35 or top p95 > 0.15, when a model or stone has no shape, unless listed with its reason.
const fs = require('fs'), path = require('path'), { build } = require('esbuild')
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public')
const SINK = 0.12, AIR = 0.35, TOP = 0.15, CELL = 0.02, R = 0.34
const SLOPE = [0, -0.3, -0.5, 0.3, 0.5] // ground under (downhill) and over (uphill) the base of a model that stands in a camp
const NO_ROW = ['heliconia'] // walked through on purpose: no shape wanted

// ------------------------------------------------------------------ the game's own code and models, in node
// `land`: the island builder and the rules as well; `apart`: still things are not drawn together, so each keeps its name and material
async function boot({ compact = false, land = false, apart = false } = {}) {
  const moulds = fs.existsSync(path.join(ROOT, 'src/game/moulds.ts'))
  const out = await build({
    stdin: {
      contents: `export * as T from 'three'
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
export { loadAssets } from './src/game/assets'
export { cliffShape, closeDoors } from './src/game/village'
export { banners, potCluster, weatherHuts } from './src/game/props-village'
export { courtOf, crest } from './src/game/temple-approach'
export { LAYOUT, wildProps } from './src/game/wild-scenery'
export { SHAPES, shape } from './src/game/shapes'
export { WILD_SHAPES } from './src/game/shapes-wild'
export { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
export * as solids from './src/game/solids'
export * as world from './src/game/world'
export { populateMap } from './src/game/places'
${land ? `export { landscape } from './src/game/village'
export { wildSites } from './src/game/wilds'
export { Simulation } from './src/game/simulation'
export { fresh } from './src/game/journey'` : ''}
${moulds ? "export * as moulds from './src/game/moulds'" : ''}`, resolveDir: ROOT, loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error', tsconfig: path.join(ROOT, 'tsconfig.json'),
    plugins: [{ name: 'private', setup: (b) => {
      // two builders of temple-approach.ts are private: hand them out without touching the file
      b.onLoad({ filter: /temple-approach\.ts$/ }, (a) => ({ contents: fs.readFileSync(a.path, 'utf8') + '\nexport { courtOf, crest }\n', loader: 'ts' }))
      if (apart) b.onLoad({ filter: /still-merge\.ts$/ }, () => ({ contents: 'export function mergeStill() {}', loader: 'ts' }))
    } }],
  })
  // any-property canvas: textures painted in code (cloth, signs) are never looked at here
  const any = () => new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === 'width' ? 8 : any(), apply: () => any(), set: () => true })
  const ctx = new Proxy({}, { get: (_, k) => k === 'getImageData' || k === 'createImageData' ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w ?? a) * (h ?? b) * 4), width: w ?? a, height: h ?? b }) : k === 'measureText' ? () => ({ width: 8 }) : any(), set: () => true })
  globalThis.self ??= globalThis
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx }), createElementNS: () => ({ style: {}, addEventListener() {} }) }
  const mod = { exports: {} }
  Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  const lib = mod.exports
  const strip = (file) => { // a GLB without its pictures
    const b = fs.readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString('utf8'))
    delete j.images; delete j.textures; delete j.samplers
    for (const m of j.materials ?? []) {
      for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete m[k]
      if (m.pbrMetallicRoughness) for (const k of ['baseColorTexture', 'metallicRoughnessTexture']) delete m.pbrMetallicRoughness[k]
      delete m.extensions
    }
    let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - (t.length % 4)) % 4, 32)])
    const rest = b.subarray(20 + n), head = Buffer.from(b.subarray(0, 20))
    head.writeUInt32LE(20 + t.length + rest.length, 8); head.writeUInt32LE(t.length, 12)
    const all = Buffer.concat([head, t, rest]); return all.buffer.slice(all.byteOffset, all.byteOffset + all.length)
  }
  const inflight = new Set()
  lib.GLTFLoader.prototype.loadAsync = function (url) {
    const p = new Promise((res, rej) => this.parse(strip(path.join(PUB, url)), '', res, rej))
    inflight.add(p); p.catch((e) => console.error('load ' + url + ': ' + e.message)).finally(() => inflight.delete(p)); return p
  }
  const tex = () => { const t = new lib.T.Texture(); t.image = { width: 0, height: 0 }; return t }
  lib.T.TextureLoader.prototype.load = function (u, ok) { const t = tex(); ok?.(t); return t }
  lib.T.TextureLoader.prototype.loadAsync = async () => tex()
  lib.populateMap()
  const assets = await lib.loadAssets(() => {}, compact)
  // the rift's standing stone is a scan the rig loads for itself
  const rift = (await new lib.GLTFLoader().setMeshoptDecoder(lib.MeshoptDecoder).loadAsync('/props/scan/namaqualand_boulder_02.glb')).scene
  const settle = async () => { do { await Promise.allSettled([...inflight]); await new Promise((r) => setImmediate(r)) } while (inflight.size) }
  /** A real island as the engine builds it; the forest needs the one update() */
  async function island(id, { fast = false, wild = true } = {}) {
    const scene = new lib.T.Scene(), a = lib.world.islands.find((o) => o.id === id)
    const land = lib.landscape(scene, a, assets, { value: 0 }, fast, { value: 0 }, undefined, { list: [], mask: [] }, wild ? lib.wildSites(id) : undefined)
    // update() culls instance lists in place: keep the full placements and put them back afterwards
    const full = []; scene.traverse((o) => { if (o.isInstancedMesh) full.push([o, o.instanceMatrix.array.slice(), o.count]) })
    const eye = new lib.T.PerspectiveCamera(); eye.position.set(a.x, 60, a.z); eye.updateMatrixWorld()
    land.update(eye, { x: a.x, z: a.z }, 0, 1)
    await settle()
    for (const [o, m, n] of full) { o.instanceMatrix.array.set(m); o.count = n; o.visible = true }
    scene.updateMatrixWorld(true)
    return { a, scene, land, barriers: land.barriers }
  }
  return { lib, assets, island, rift }
}

// ------------------------------------------------------------------ which model a row is, and how the game installs it
// [names, source(ctx), installs [size, dy = model origin over the ground], 'own' = the source keeps its own scale (temple-approach put)]
const TABLE = [
  [['house', 'palm-house'], (c) => c.assets.house, [[0.93, -0.03], [1.22, -0.03]]],
  [['bohio'], (c) => c.m.bohio, [[0.79, -0.18], [1.15, -0.18], [0.86, -0.5]]],
  [['bohio-ruin'], (c) => c.m['bohio-ruin'], [[0.86, -0.5], [1, -0.18]]],
  [['stall'], (c) => c.m.stall, [[1, 0], [1.4, 0]]],
  [['fire'], (c) => c.m.fire, [[1, 0]]],
  [['pots'], (c) => c.lib.potCluster(c.assets) ?? c.old('pots'), [[0.83, 0], [1, 0]]],
  [['Vessel', 'vessel'], (c) => c.kit('Vessel'), [[0.72, 0], [1.2, 0]]],
  [['column'], (c) => c.m.column, [[0.95, -0.17]]],
  [['temple'], (c) => c.m.temple, [[1, 0], [1.36, -1.5]]],
  [['Lintel', 'lintel'], (c) => c.kit('Lintel'), [[0.91, -0.22]]],
  [['WatchStone', 'watchstone'], (c) => c.kit('WatchStone'), [[0.81, -0.28]]],
  [['pier'], (c) => c.m.pier, [[1, -0.4]]], // the ground under its root is 0.4 over the sea
  [['canoe'], (c) => c.m.canoe, [[1, 0.85]]], // it lies at sea level over ground 0.85 down
  [['weaver'], (c) => c.old('weaver'), [[1.06, 0]]],
  [['pennant'], (c) => c.old('pennant'), [[2.16, 0]]],
  [['banner'], (c) => c.lib.banners(c.assets.textures, { value: 0 })?.[0] ?? c.kit('Banner'), [[1.34, 0]]],
  [['marker'], (c) => c.court.marker, [[0.66, -0.15]], 'own'],
  [['stele', 'altar', 'shrine'], (c) => c.court.stele, [[1, -0.05], [0.55, -0.05]], 'own'],
  [['brazier', 'court-brazier'], (c) => c.court.brazier, [[1, 0]], 'own'],
  ...Array.from({ length: 8 }, (_, k) => [[`crest${k}`, `crest-${k}`], (c) => c.crest(k), [[1.05, -0.1]], 'own']),
  // the two the rift rig draws itself (rift-view.ts)
  [['RiftStone'], (c) => c.riftStone(), null],
  [['Brazier'], (c) => c.riftBrazier(), null],
  // the frontier kit, at the sizes the sites use (wild-scenery.ts)
  ...['Conuco', 'Den', 'Cairn', 'Strongbox', 'Supplies', 'Stakes', 'Tent', 'ArmsRack', 'Cage', 'Banner', 'Gate', 'Palisade', 'Watchtower', 'Falconet', 'FishRack']
    .map((n) => [[n], (c) => c.assets.frontier.getObjectByName(n), null]),
]
// Where a drawn thing is meant to be walked into. `skip(x, y, z, mesh)` leaves those triangles out (model axes, size 1); sink/air/top raise a limit
const EXCEPTIONS = {
  Conuco: { why: 'the yuca on the mounds is a garden, walked through', skip: (x, y, z, mesh) => /yuca|leaf|leaves/i.test(mesh.name + ' ' + mesh.material?.name) },
  banner: { why: 'the cloth gives way, only the pole is solid', skip: (x, y, z) => Math.hypot(x, z) > 0.12 },
}

function context({ lib, assets, rift }) {
  const m = assets.models, court = () => lib.courtOf(assets)
  lib.weatherHuts(assets)
  lib.closeDoors(assets) // the house is measured with its door mat
  return {
    lib, assets, m,
    kit: (n) => m.sovereign.getObjectByName(n), old: (n) => assets.legacy.getObjectByName(n),
    court: lib.courtOf(assets),
    // the scan squeezed into a unit box on its base, then the rig's width, height and depth; its top moves 0.25 from stone to stone
    riftStone: () => {
      const T = lib.T, [wide, tall, deep] = ['WIDE', 'TALL', 'DEEP'].map((n) => +fs.readFileSync(path.join(ROOT, 'src/game/rift-view.ts'), 'utf8').match(new RegExp(n + ' = ([\\d.]+)'))[1])
      rift.updateMatrixWorld(true)
      const mesh = rift.getObjectByProperty('isMesh', true), box = new T.Box3().setFromObject(rift), size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3())
      const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).translate(-mid.x, -box.min.y, -mid.z).scale(wide / size.x, (tall + 0.25) / size.y, deep / size.z)
      const out = new T.Group().add(new T.Mesh(g.translate(0, -0.3, 0))) // sunk 0.3
      return new T.Group().add(out)
    },
    riftBrazier: () => { const o = court().brazier.clone(); o.scale.setScalar(0.7); return new lib.T.Group().add(o) },
    crest: (i) => { const g = new lib.T.Group(); for (const [k, geo] of lib.crest(i)) if (k !== 'glow') g.add(new lib.T.Mesh(geo)); return g },
  }
}
function find(c, name) {
  let row = TABLE.find((t) => t[0].includes(name))
  if (!row) { // any other object of a kit, at size 1
    const o = c.assets.frontier?.getObjectByName(name) ?? c.kit(name) ?? c.old(name) ?? c.m[name]
    if (!o) return null
    row = [[name], () => o, [[1, 0]]]
  }
  const sizes = row[2] ?? [...new Set(Object.values(c.lib.LAYOUT).flat().filter((s) => s[0] === row[0][0]).map((s) => s[4]))].map((s) => [s, 0])
  return { source: () => row[1](c), installs: sizes.length ? sizes : [[1, 0]], own: row[3] === 'own' }
}

// ------------------------------------------------------------------ triangles, and how far a body is from them
/** World triangles of an object as a flat array, 9 numbers each */
function triangles(T, o, skip, size, dy) {
  const out = [], v = [new T.Vector3(), new T.Vector3(), new T.Vector3()], mat = new T.Matrix4(), inst = new T.Matrix4()
  o.updateMatrixWorld(true)
  o.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.visible || /flame|ember/i.test(mesh.name) || mesh.material?.blending === T.AdditiveBlending) return
    const g = mesh.geometry, pos = g.getAttribute('position'), index = g.index, n = index ? index.count : pos.count
    for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
      mat.copy(mesh.matrixWorld)
      if (mesh.isInstancedMesh) { mesh.getMatrixAt(i, inst); mat.multiply(inst) }
      for (let k = 0; k + 2 < n; k += 3) {
        for (let j = 0; j < 3; j++) v[j].fromBufferAttribute(pos, index ? index.getX(k + j) : k + j).applyMatrix4(mat)
        if (skip && skip((v[0].x + v[1].x + v[2].x) / 3 / size, ((v[0].y + v[1].y + v[2].y) / 3 - dy) / size, (v[0].z + v[1].z + v[2].z) / 3 / size, mesh)) continue
        for (const p of v) out.push(p.x, p.y, p.z)
      }
    }
  })
  return Float32Array.from(out)
}
function bounds(tris) {
  const b = [Infinity, -Infinity, Infinity, -Infinity]
  for (let i = 0; i < tris.length; i += 3) { b[0] = Math.min(b[0], tris[i]); b[1] = Math.max(b[1], tris[i]); b[2] = Math.min(b[2], tris[i + 2]); b[3] = Math.max(b[3], tris[i + 2]) }
  return b
}
function clip(poly, at, keepAbove) {
  const out = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ia = keepAbove ? a[1] >= at : a[1] <= at, ib = keepAbove ? b[1] >= at : b[1] <= at
    if (ia) out.push(a)
    if (ia !== ib) { const t = (at - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, at, a[2] + (b[2] - a[2]) * t]) }
  }
  return out
}
/** Metres from any point seen from above to what is drawn between the heights lo and hi: a distance map on 2 cm squares */
function nearness(tris, box, lo, hi, skip) {
  const x0 = box[0] - 2, z0 = box[2] - 2, w = Math.ceil((box[1] - x0 + 2) / CELL), h = Math.ceil((box[3] - z0 + 2) / CELL)
  const FAR = 1e12, d = new Float64Array(w * h).fill(FAR)
  const dot = (x, z) => { const i = Math.round(x), k = Math.round(z); if (i >= 0 && k >= 0 && i < w && k < h) d[k * w + i] = 0 }
  for (let t = 0; t < tris.length; t += 9) {
    const ys = [tris[t + 1], tris[t + 4], tris[t + 7]]
    if (Math.max(...ys) < lo || Math.min(...ys) > hi) continue
    let poly = [0, 3, 6].map((k) => [tris[t + k], tris[t + k + 1], tris[t + k + 2]])
    poly = clip(clip(poly, lo, true), hi, false)
    if (!poly.length || (skip && skip(poly))) continue
    const p = poly.map((q) => [(q[0] - x0) / CELL, (q[2] - z0) / CELL])
    let top = Infinity, bottom = -Infinity
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 1.5) + 1
      for (let s = 0; s < n; s++) dot(a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n)
      top = Math.min(top, a[1]); bottom = Math.max(bottom, a[1])
    }
    for (let k = Math.ceil(top); k <= Math.floor(bottom); k++) { // fill it
      let left = Infinity, right = -Infinity
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length]
        if ((a[1] - k) * (b[1] - k) > 0 || a[1] === b[1]) continue
        const x = a[0] + ((b[0] - a[0]) * (k - a[1])) / (b[1] - a[1])
        left = Math.min(left, x); right = Math.max(right, x)
      }
      for (let i = Math.ceil(left); i <= Math.floor(right); i++) dot(i, k)
    }
  }
  // exact distance transform, rows then columns (Felzenszwalb)
  const n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1)
  const pass = (start, stride, len) => {
    for (let q = 0; q < len; q++) f[q] = d[start + q * stride]
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity
    for (let q = 1; q < len; q++) {
      let s
      for (;;) { s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k])); if (s > z[k]) break; k-- }
      v[++k] = q; z[k] = s; z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[start + q * stride] = (q - v[k]) * (q - v[k]) + f[v[k]] }
  }
  for (let i = 0; i < w; i++) pass(i, w, h)
  for (let k = 0; k < h; k++) pass(k * w, 1, w)
  return (x, zz) => {
    const i = Math.round((x - x0) / CELL), k = Math.round((zz - z0) / CELL)
    return i >= 0 && k >= 0 && i < w && k < h ? Math.sqrt(d[k * w + i]) * CELL : 9
  }
}
/** Height of the highest drawn surface at or under `top` over a point, or -Infinity */
function surface(tris) {
  const bins = new Map(), bin = (v) => Math.floor(v * 4)
  for (let t = 0; t < tris.length; t += 9) {
    const xs = [tris[t], tris[t + 3], tris[t + 6]], zs = [tris[t + 2], tris[t + 5], tris[t + 8]]
    for (let i = bin(Math.min(...xs)); i <= bin(Math.max(...xs)); i++) for (let k = bin(Math.min(...zs)); k <= bin(Math.max(...zs)); k++) {
      const key = i * 8192 + k
      if (!bins.has(key)) bins.set(key, [])
      bins.get(key).push(t)
    }
  }
  return (x, z, top) => {
    let best = -Infinity
    for (const t of bins.get(bin(x) * 8192 + bin(z)) ?? []) {
      const ax = tris[t], az = tris[t + 2], bx = tris[t + 3] - ax, bz = tris[t + 5] - az, cx = tris[t + 6] - ax, cz = tris[t + 8] - az, det = bx * cz - cx * bz
      if (Math.abs(det) < 1e-9) continue
      const u = ((x - ax) * cz - cx * (z - az)) / det, v = (bx * (z - az) - (x - ax) * bz) / det
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue
      const y = tris[t + 1] + u * (tris[t + 4] - tris[t + 1]) + v * (tris[t + 7] - tris[t + 1])
      if (y <= top && y > best) best = y
    }
    return best
  }
}

// ------------------------------------------------------------------ the measure
// a foot is not a point: the drawn top counts if it is within 16 cm (the gap between two planks, the rim of a rounded outline)
const FOOT = [[0, 0], ...[0.08, 0.16].flatMap((r) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [r * Math.cos(k * 0.7854), r * Math.sin(k * 0.7854)]))]
/** One install: the drawn triangles (model on height 0) against the parts. `filled`: a stone, solid under its top (the scans are open at the back) */
function measure(S, tris, parts, out, size, filled) {
  const box = bounds(tris)
  for (const o of parts) { const far = Math.hypot(o.w, o.d) + o.round; box[0] = Math.min(box[0], o.x - far); box[1] = Math.max(box[1], o.x + far); box[2] = Math.min(box[2], o.z - far); box[3] = Math.max(box[3], o.z + far) }
  // what she sinks into counts up to the shoulder (1.6); what may rightly hold her off reaches the top of her head (S.HERO.tall)
  const maps = new Map(), at = (y, tall = 1.6, low = 0.35, reach) => { const k = Math.round(y / 0.05), key = k + ' ' + tall + ' ' + low + (reach ? ' ' + reach.map((o) => parts.indexOf(o)) : ''); if (!maps.has(key)) maps.set(key, nearness(tris, box, k * 0.05 + low, filled ? Infinity : k * 0.05 + tall, reach?.length && ((poly) => poly.every((q) => reach.some((o) => S.gap(o, q[0], q[2]) < SINK && q[1] <= S.topAt(o, q[0], q[2]) + SINK))))); return maps.get(key) }
  const note = (list, value, x, y, z) => list.push({ value, at: [x / size, y, z / size] })
  const cx = (box[0] + box[1]) / 2, cz = (box[2] + box[3]) / 2, start = Math.hypot(box[1] - cx, box[3] - cz) + 0.8
  for (const into of out.walk) {
    const ground = into.ground
    for (let k = 0; k < 72; k++) {
      const c = Math.cos((k / 72) * 2 * Math.PI), s = Math.sin((k / 72) * 2 * Math.PI)
      let x = cx + c * start, z = cz + s * start, y = ground, sink = 0, where = [x, y, z], crossed = -1, held = false
      for (let t = 0; t <= start; t += CELL) {
        const nx = cx + c * (start - t), nz = cz + s * (start - t), deck = S.deckAt(parts, nx, nz, y), ny = Math.max(ground, deck)
        if (S.deepest(parts, nx, nz, ny, S.HERO) > 0.005) { held = true; break }
        x = nx; z = nz; y = ny
        // what is drawn on a top within a step of her feet (no higher than it, at that same point) she walks up: it is not walked into
        const near = at(y, 1.6, 0.35, parts.filter((o) => o.deck && !o.mould && o.hi - o.dome <= y + S.STEP))(x, z)
        if (near <= CELL && crossed < 0) crossed = t
        const deep = near > CELL && crossed < 0 ? R - near : Math.min(3, R + t - crossed) // past a drawn face: it keeps going in
        if (deep > sink) { sink = deep; where = [x, y, z] }
        if (crossed >= 0 && near > R) crossed = -1 // out in the open again (through a doorway, or past a post)
      }
      note(into.sink, sink, ...where)
      // uphill she stands over the model's base: what holds her off is then drawn lower over her feet, and counts from there
      if (held) note(into.air, Math.max(0, Math.min(3, at(y, S.HERO.tall, ground > 0 ? Math.max(0.02, 0.35 - ground) : 0.35)(x, z) - R)), x, y, z)
    }
  }
  const drawn = surface(tris)
  for (const o of parts) {
    if (!o.deck) continue
    const mine = []
    out.tops.push(mine)
    const ex = o.mould ? o.w : o.w + o.round, ez = o.mould ? o.d : o.d + o.round
    const nu = Math.max(3, Math.min(11, Math.ceil(ex / 0.12) + 1)), nv = Math.max(3, Math.min(11, Math.ceil(ez / 0.12) + 1))
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const u = ex * 0.92 * ((2 * i) / (nu - 1) - 1), v = ez * 0.92 * ((2 * j) / (nv - 1) - 1), x = o.x + u * o.c + v * o.s, z = o.z + v * o.c - u * o.s
      if (!o.mould && S.gap(o, x, z) > -0.02) continue
      const top = S.topAt(o, x, z)
      // buried, or inside another solid however much higher it goes (deckAt only sees one step up)
      if (top < 0.05 || parts.some((q) => q !== o && q.lo < top && S.gap(q, x, z, top) <= 0 && S.topAt(q, x, z) > top + 0.01)) continue
      let off = Math.min(3, top)
      for (const [du, dv] of FOOT) { const y = drawn(x + du, z + dv, top + 0.3); if (y > -Infinity) off = Math.min(off, Math.abs(y - top)) }
      note(out.top, off, x, top, z)
      note(mine, off, x, top, z)
      if (S.deepest(parts, x, z, top, S.HERO) <= 0.005) note(out.deck, Math.max(0, R - at(top)(x, z)), x, top, z)
    }
  }
}
const pct = (list, q) => { if (!list.length) return 0; const s = list.map((e) => e.value).sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))] }
const worst = (list) => list.reduce((a, b) => (b.value > a.value ? b : a), { value: 0, at: [0, 0, 0] })
const f = (v) => v.toFixed(2)

/** Fits one model over all its installs; parts(size, dy) says what is solid there; grounds: the heights a walker comes at it from */
function fit(c, name, source, installs, own, parts, filled = false, grounds = [0]) {
  const out = { walk: grounds.map((ground) => ({ ground, sink: [], air: [] })), top: [], tops: [], deck: [] }, skip = EXCEPTIONS[name]?.skip
  let count = 0
  for (const [size, dy] of installs) {
    const o = source.clone()
    o.position.set(0, dy, 0)
    o.rotation.y = 0
    if (own) o.scale.multiplyScalar(size); else o.scale.setScalar(size)
    const p = parts(o.scale.x, dy)
    count = p.length
    measure(c.lib.solids, triangles(c.lib.T, o, skip, o.scale.x, dy), p, out, o.scale.x, filled)
  }
  return report(name, out, count)
}
function report(name, out, count) {
  const ex = EXCEPTIONS[name], of = (key) => out.walk.reduce((a, b) => (pct(b[key], 0.95) > pct(a[key], 0.95) ? b : a))
  const inWall = of('sink'), held = of('air'), sinkList = inWall.sink, airList = held.air
  const sink = Math.max(pct(sinkList, 0.95), pct(out.deck, 0.95)), air = pct(airList, 0.95), top = Math.max(0, ...out.tops.map((l) => pct(l, 0.95))) // the worst part
  const ok = count ? sink <= (ex?.sink ?? SINK) && air <= (ex?.air ?? AIR) && top <= (ex?.top ?? TOP) : NO_ROW.includes(name)
  const spot = (label, e) => `${label} ${f(e.value)} @${e.at.map(f).join(',')}`
  const stats = (list, w) => `${f(pct(list, 0.5))}/${f(pct(list, 0.95))}/${f(worst(list).value)}${w.ground ? ` (ground ${w.ground})` : ''}`
  const deck = out.deck.length || out.top.length ? ` | deck sink p95 ${f(pct(out.deck, 0.95))} top err p95 ${f(top)} max ${f(worst(out.top).value)}` : ''
  const sinks = out.deck.length && worst(out.deck).value > worst(sinkList).value ? out.deck : sinkList
  const why = ok || !count ? '' : ` | ${spot('sink', worst(sinks))} ; ${spot('air', worst(airList))}${top > (ex?.top ?? TOP) ? ' ; ' + spot('top', worst(out.top)) : ''}`
  const line = `${name.padEnd(22)} sink ${stats(sinkList, inWall)}  air ${stats(airList, held)}${deck} | parts ${count} | ${count ? (ok ? 'ok' : 'FAIL') : 'NO ROW'}${ex ? ' (exception: ' + ex.why + ')' : ''}${why}`
  const all = { sink: out.walk.flatMap((w) => w.sink), air: out.walk.flatMap((w) => w.air), deck: out.deck, top: out.top }
  return { name, ok, bare: !count, line, out: all }
}

// ------------------------------------------------------------------ rocks: moulds.ts against the stone it was taken from
/** Every stone that needs a form in the rules (moulds.ts stoneForm), by the model's name: a lost one fails */
const ROCKS = ['blob', 'blobLow', 'rock_face_01', 'rock_face_02', 'namaqualand_boulder_02', 'rock_moss_set_01']
/** The stone as village.ts draws it, at the sizes and depths it lies at (village.ts strew, scan-kit.ts wildScans) */
function stone(c, name) {
  const boulder = (draw) => [1.2, 2.5, 4].map((size) => [size * draw, -0.28 * size])
  if (name === 'blob' || name === 'blobLow') return { geometry: c.lib.cliffShape(name === 'blobLow'), installs: boulder(1) }
  const scan = c.assets.scans?.[name]
  if (!scan) return null
  const installs = name === 'rock_moss_set_01' ? [[1.5, -0.4], [2.4, -0.4]] : boulder(0.75).slice(1)
  if (name.startsWith('rock_face')) installs.push([2.5, -1.6], [4, -2.2]) // the cliffs on steep slopes
  return { geometry: scan.geometry, installs }
}
function fitRock(c, name) {
  const s = stone(c, name), form = c.lib.moulds?.stoneForm(name)
  if (!s || !form) return { name, ok: false, line: `${name.padEnd(22)} NO ${s ? 'MOULD: src/game/moulds.ts has no form for this stone' : 'MESH known for this mould'}` }
  return fit(c, name, new c.lib.T.Mesh(s.geometry), s.installs, false, (size, dy) => [c.lib.solids.rock(form, 0, dy, 0, 0, size)], true)
}

// ------------------------------------------------------------------ run
const EXPECTED = TABLE.map((t) => t[0])
function run(game, names = [], verbose = false) {
  const c = context(game), rows = c.lib.SHAPES, results = []
  const camp = new Set(Object.values(c.lib.LAYOUT).flat().map((s) => s[0]))
  // every row, and every model and stone that ought to have one: a lost or renamed row stays on the list and fails
  const missing = EXPECTED.filter((al) => !al.some((n) => rows[n])).map((al) => al[0])
  const wanted = (names.length ? names : [...Object.keys(rows), ...missing, ...ROCKS]).flatMap((n) => (n === 'rocks' ? ROCKS : [n]))
  // a row the TABLE does not know would drop off this list without a word once it is lost
  if (!names.length) for (const name of Object.keys(rows)) if (!EXPECTED.some((al) => al.includes(name))) results.push({ name, ok: false, line: `${name.padEnd(22)} NOT IN TABLE (tools/shape-fit.cjs): add it there` })
  for (const name of wanted) {
    if (ROCKS.includes(name)) { results.push(fitRock(c, name)); continue }
    const model = find(c, name), source = model?.source()
    if (!source) { results.push({ name, ok: false, line: `${name.padEnd(22)} NO MESH known for this name (see TABLE in tools/shape-fit.cjs)` }); continue }
    // a name without a row is measured too: it shows what there is to cover
    results.push(fit(c, name, source, model.installs, model.own, (size, dy) => c.lib.shape(name, 0, dy, 0, 0, size), false, camp.has(name) ? SLOPE : [0]))
  }
  for (const r of results) {
    console.log(r.line)
    if (verbose && r.out) for (const k of ['sink', 'air', 'deck', 'top']) {
      const list = [...r.out[k]].sort((a, b) => b.value - a.value).filter((e, i, all) => e.value > 0.05 && all.findIndex((o) => Math.hypot(o.at[0] - e.at[0], o.at[2] - e.at[2]) < 0.4) === i).slice(0, 8)
      if (list.length) console.log(`    ${k.padEnd(4)} ` + list.map((e) => `${f(e.value)}@${e.at.map(f).join(',')}`).join('  '))
    }
  }
  const none = results.filter((r) => r.bare && !r.ok).map((r) => r.name)
  console.log(`\nno shape (${none.length}): ${none.join(' ') || '-'}; walked through on purpose: ${NO_ROW.join(' ')}`)
  const failed = results.filter((r) => !r.ok)
  console.log(`${results.length - failed.length}/${results.length} pass (limits: sink p95 ${SINK}, air p95 ${AIR}, top p95 ${TOP})${failed.length ? '; failing: ' + failed.map((r) => r.name).join(' ') : ''}`)
  return failed.length
}

/** --mutant: the gate on shapes broken on purpose. Each row has to pass as written and fail once broken */
function mutants(game) {
  const rows = game.lib.SHAPES, map = (i, to) => (list) => list.map((q) => q.map((v, k) => (k === i ? to(v, q) : v))) // a row's piece: x, z, w, d, round, lo, hi, deck
  const broken = [
    ['house', 'its row is lost', () => undefined],
    ['stall', 'one corner post lost', (list) => list.slice(1)], // one part of many: the step rule must not hide it
    ['stall', 'the other front post lost', (list) => list.filter((q, k) => k !== 1)],
    ['Cage', 'no part at all', () => []],
    ['Palisade', '0.5 m too thick', map(3, (d) => d + 0.5)],
    ['Palisade', 'half as long', map(2, (w) => w * 0.5)],
    ['marker', 'its top 0.4 m too high', map(6, (hi, q) => (q[7] ? hi + 0.4 : hi))],
    ['Cage', 'a platform with nothing drawn under it', (list) => [...list, [0, 3, 0.5, 0.5, 0, -1, 0.3, 1]]],
    ['Supplies', 'one small wrong step among many right ones', (list) => [...list, [4, 0, 0.15, 0.15, 0, -1, 0.4, 1]], / ; top /], // the top figure must say it
  ]
  const out = broken.map(([name, what, change, says]) => {
    const was = rows[name], sound = !run(game, [name]), now = change(was)
    if (now) rows[name] = now; else delete rows[name]
    const said = [], log = console.log
    console.log = (x) => { said.push(x); log(x) }
    const caught = run(game, [name]) > 0 && (!says || says.test(said.join('\n')))
    console.log = log
    rows[name] = was
    return { line: `mutant ${name}, ${what}: ${!sound ? 'NO VERDICT, the row already fails as written' : caught ? 'caught' : 'NOT CAUGHT'}`, ok: sound && caught }
  })
  console.log('\n' + out.map((o) => o.line).join('\n'))
  return out.filter((o) => !o.ok).length
}

module.exports = { boot, run, context, find, triangles, clip, EXCEPTIONS }
if (require.main === module) {
  const args = process.argv.slice(2)
  // phones load other, lighter models under the same rows: both sets are measured unless one is asked for
  const passes = args.includes('--compact') ? [true] : args.includes('--desktop') || args.includes('--mutant') ? [false] : [false, true]
  const all = async () => {
    let bad = 0
    for (const compact of passes) {
      const game = await boot({ compact })
      console.log(`== ${compact ? 'phone (compact)' : 'desktop'} models`)
      bad += args.includes('--mutant') ? mutants(game) : run(game, args.filter((a) => a[0] !== '-'), args.includes('-v'))
    }
    return bad
  }
  all().then((bad) => process.exit(bad ? 1 : 0), (e) => { console.error(e.stack || e); process.exit(2) })
}

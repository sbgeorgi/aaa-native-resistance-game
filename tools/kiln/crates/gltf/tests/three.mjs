// node three.mjs THREE_PACKAGE JOBS.json [PART PARTS]   JOBS = [[label, fileA, fileB], ...]
// three.js' GLTFLoader must see the same thing in both files: triangle by triangle, at rest and posed, in names, materials and clips.
// Images are stubs that carry their byte count.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const [, , three, list, part = 0, parts = 1] = process.argv
globalThis.self = globalThis
const M = pathToFileURL(three).href + '/'
const { GLTFLoader } = await import(M + 'examples/jsm/loaders/GLTFLoader.js')
const { MeshoptDecoder } = await import(M + 'examples/jsm/libs/meshopt_decoder.module.js')
const THREE = await import(M + 'build/three.module.js')
globalThis.createImageBitmap = async b => ({ width: b.size, height: b.type.length, close() {} })
const L = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const jobs = JSON.parse(readFileSync(list)).filter((_, i) => i % parts == part)
const load = async p => { const b = readFileSync(p); return L.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '') }
const texs = m => Object.fromEntries(Object.entries(m).filter(([k, v]) => v && v.isTexture).map(([k, t]) => [k, [t.image.width, t.image.height, t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.channel, t.flipY, t.colorSpace, t.repeat.x, t.repeat.y, t.offset.x, t.offset.y, t.rotation].join()]))
const mat = m => JSON.stringify([m.type, m.name, m.color?.toArray(), m.emissive?.toArray(), m.emissiveIntensity, m.metalness, m.roughness, m.normalScale?.toArray(), m.aoMapIntensity, m.alphaTest, m.transparent, m.side, m.opacity, m.vertexColors, m.flatShading, m.transmission, m.ior, m.clearcoat, m.sheen, m.iridescence, texs(m), m.userData], (k, v) => typeof v === 'number' ? +v.toPrecision(6) : v)
const meshes = g => { const o = []; g.scene.traverse(x => { if (x.isMesh) o.push(x) }); return o }
const named = g => { const o = new Map(); g.scene.traverse(x => { if (x.name) o.set(x.name, JSON.stringify(x.userData)) }); return o }
const get = (a, i, n) => { const r = []; for (let k = 0; k < n; k++) r.push(a.getComponent(i, k)); return r }
const V = new THREE.Vector3(), N = new THREE.Matrix3()
const at = (o, i) => { o.getVertexPosition(i, V); V.applyMatrix4(o.matrixWorld); return [V.x, V.y, V.z] }
const skinOf = (o, i) => { const g = o.geometry.attributes, m = {}; if (!g.skinIndex) return m; for (let k = 0; k < 4; k++) { const w = g.skinWeight.getComponent(i, k); if (w > 0) { const b = o.skeleton.bones[g.skinIndex.getComponent(i, k)].name; m[b] = (m[b] || 0) + w } } return m }
const worst = { pos: 0, nor: 0, tan: 0, uv: 0, col: 0, own: 0, skin: 0, pose: 0 }
const where = {}
const note = (k, v, f) => { if (!(v <= worst[k])) { worst[k] = v; where[k] = f } }
let ok = 0, bad = 0
function compare(A, B, tag) {
  const errs = []
  const a = meshes(A), b = meshes(B)
  for (const g of [A, B]) g.scene.updateMatrixWorld(true)
  if (a.length !== b.length) return [`meshes ${a.length} ${b.length}`]
  const nb = named(B)
  for (const [n, u] of named(A)) if (nb.get(n) !== u) errs.push(`node ${n} ${u} is ${nb.get(n)}`)
  const box = new THREE.Box3(); a.forEach(o => { const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i += 7) box.expandByPoint(V.set(...at(o, i))) })
  const size = box.getSize(new THREE.Vector3()).length() || 1
  // a quantised mesh may sit in a new child node, so the order can differ: take the nearest mesh of the same size
  const mid = o => { const s = [0, 0, 0], P = o.geometry.attributes.position, I = o.geometry.index; for (let i = 0; i < I.count; i++) at(o, I.getX(i)).forEach((v, k) => { s[k] += v / I.count }); return s }
  const free = b.map(o => ({ o, c: mid(o) }))
  const pairs = []
  for (let m = 0; m < a.length; m++) {
    const x = a[m], c = mid(x), far = e => Math.round(Math.hypot(...e.c.map((v, k) => v - c[k])) / size * 1e4) + (e.o.geometry.index.count === x.geometry.index.count && e.o.material.name === x.material.name ? 0 : 1e9)
    const y = free.splice(free.reduce((n, e, i) => far(e) < far(free[n]) ? i : n, 0), 1)[0].o, ga = x.geometry, gb = y.geometry, KA = Object.keys(ga.attributes).sort().join(), KB = Object.keys(gb.attributes).sort().join()
    if (KA !== KB) errs.push(`attrs ${KA} | ${KB}`)
    if (ga.index.count !== gb.index.count) errs.push(`tris ${ga.index.count} ${gb.index.count}`)
    if (mat(x.material) !== mat(y.material)) errs.push('material ' + mat(x.material) + ' | ' + mat(y.material))
    if (x.isSkinnedMesh !== y.isSkinnedMesh) errs.push('skinned')
    if ((x.matrixWorld.determinant() < 0) !== (y.matrixWorld.determinant() < 0)) errs.push('mirror')
    // triangle by triangle: key = rounded centroid
    const cell = size * 4e-4, H = new Map(), ib = gb.index, ia = ga.index
    const key = (p, d) => p.map((v, k) => Math.floor(v / cell + (d >> k & 1 ? 0.5 : -0.5))).join()
    const cen = (o, ix, t) => { const s = [0, 0, 0]; for (let k = 0; k < 3; k++) { const p = at(o, ix.getX(t * 3 + k)); for (let c = 0; c < 3; c++) s[c] += p[c] / 3 } return s }
    const nt = ib.count / 3, step = Math.max(1, Math.floor(nt / 1500))
    for (let t = 0; t < nt; t++) { const k = cen(y, ib, t).map(v => Math.floor(v / cell)).join(); const l = H.get(k); l ? l.push(t) : H.set(k, [t]) }
    const own = Object.keys(ga.attributes).filter(k => gb.attributes[k] && !['position', 'skinIndex', 'skinWeight'].includes(k)).map(k => [k, ga.attributes[k], gb.attributes[k], { normal: 'nor', tangent: 'tan', uv: 'uv', uv1: 'uv', color: 'col' }[k] || 'own'])
    const unit = (r, n) => { if (n === 'normal') { const l = Math.hypot(...r) || 1; return r.map(v => v / l) } return r }
    for (let t = 0; t < nt; t += step) {
      const c = cen(x, ia, t); let best = null
      const seen = new Set()
      for (let d = 0; d < 8; d++) { const k = key(c, d); if (seen.has(k)) continue; seen.add(k)
        for (const u of H.get(k) || []) for (let r = 0; r < 3; r++) {
          const e = { pos: 0, nor: 0, tan: 0, uv: 0, col: 0, own: 0, skin: 0 }, ids = []
          for (let q = 0; q < 3; q++) {
            const i = ia.getX(t * 3 + q), j = ib.getX(u * 3 + (q + r) % 3); ids.push(i, j)
            const p = at(x, i), w = at(y, j); e.pos = Math.max(e.pos, Math.hypot(p[0] - w[0], p[1] - w[1], p[2] - w[2]) / size)
            if (e.pos > 1e-3) break
            for (const [n, P, Q, s] of own) { const f = unit(get(P, i, P.itemSize), n), g = unit(get(Q, j, Q.itemSize), n); for (let k = 0; k < f.length; k++) e[s] = Math.max(e[s], Math.abs(f[k] - g[k])) }
            if (x.isSkinnedMesh) { const f = skinOf(x, i), g = skinOf(y, j); for (const k of new Set([...Object.keys(f), ...Object.keys(g)])) e.skin = Math.max(e.skin, Math.abs((f[k] || 0) - (g[k] || 0))) }
          }
          const sum = e.pos * 100 + e.nor + e.tan + e.uv + e.col + e.own + e.skin
          if (!best || sum < best.sum) best = { sum, e, ids }
        }
      }
      if (!best || best.e.pos > 1e-3) { errs.push(`mesh ${m} triangle ${t} is missing`); break }
      for (const k in best.e) note(k, best.e[k], tag)
      if (x.isSkinnedMesh || A.animations.length) for (let q = 0; q < 6; q += 2) pairs.push([x, best.ids[q], y, best.ids[q + 1]])
    }
  }
  // uuids name unnamed nodes; a morph track is named after the node that carries the mesh
  const clips = g => g.animations.map(c => c.name + ':' + c.tracks.map(t => t.name.replace(/[0-9A-F]{8}-[0-9A-F-]+/g, 'uuid').replace(/^.*\.morph/, 'morph') + '/' + t.times.length).sort().join()).join('|')
  if (clips(A) !== clips(B)) errs.push('clips ' + clips(A).slice(0, 200) + ' | ' + clips(B).slice(0, 200))
  for (let c = 0; c < Math.min(A.animations.length, B.animations.length); c++) {
    const X = new THREE.AnimationMixer(A.scene), Y = new THREE.AnimationMixer(B.scene)
    X.clipAction(A.animations[c]).play(); Y.clipAction(B.animations[c]).play()
    if (Math.abs(A.animations[c].duration - B.animations[c].duration) > 1e-6) errs.push('duration')
    for (const f of [0.13, 0.55, 0.91]) {
      const t = f * A.animations[c].duration; X.setTime(t); Y.setTime(t); A.scene.updateMatrixWorld(true); B.scene.updateMatrixWorld(true)
      const st = Math.max(1, Math.floor(pairs.length / 300))
      for (let i = 0; i < pairs.length; i += st) { const [x, p, y, q] = pairs[i], P = at(x, p), Q = at(y, q); note('pose', Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]) / size, tag + ' ' + A.animations[c].name) }
    }
    X.stopAllAction(); Y.stopAllAction()
  }
  return errs
}
for (const [lay, src, out] of jobs) {
  try {
    const e = compare(await load(src), await load(out), lay + ' ' + src.split('/').slice(-2).join('/'))
    if (e.length) { bad++; if (bad < 8) console.log(lay, src.split('/').slice(-2).join('/'), e.slice(0, 2).join(' ;; ').slice(0, 900)) } else ok++
  } catch (e) { bad++; console.log(lay, src, String(e.stack).slice(0, 300)) }
}
console.log(JSON.stringify({ ok, bad, worst, where }))
// sizes relative to the model; half a step of u8 for colours, of i16 for the rest, with room for float noise
const limit = { pos: 3e-5, nor: 5e-5, tan: 5e-5, uv: 1e-4, col: 2.1e-3, own: 1e-4, skin: 4.1e-3, pose: 1e-2 }
if (bad || Object.keys(limit).some(k => worst[k] > limit[k])) process.exit(1)

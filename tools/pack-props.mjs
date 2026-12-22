// Weld + meshopt pass for static props (chests, breakables, reef pieces); sibling of pack-creatures.mjs, same pinned packages.
// Positions stay float metres so every named node remains a plain Mesh with its own origin (quantised positions would push a
// scale/offset into the node and move the lid hinge). UVs, normals and weights are quantised; node names, transforms,
// clips and custom attributes (_SWAY) are kept.
// usage: node tools/pack-props.mjs <file.glb>... [--cap KB] [--tris N] [--node-tris N]   (in place; caps apply to every file named)
// Prints one JSON line per file. Exit 1: the pass changed something, file not written. Exit 2: written but over a cap.
import { stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const TOOLS = process.env.TIDEBORN_ASSET_TOOLS || 'C:/HELLOWORLD/.tideborn-asset-tools'
const mod = p => import(pathToFileURL(`${TOOLS}/node_modules/${p}`).href)
const { NodeIO } = await mod('@gltf-transform/core/dist/index.js')
const { ALL_EXTENSIONS, EXTMeshoptCompression } = await mod('@gltf-transform/extensions/dist/index.js')
const { weld, reorder, quantize } = await mod('@gltf-transform/functions/dist/index.js')
const { MeshoptEncoder, MeshoptDecoder } = await mod('meshoptimizer/index.module.js')

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(name); return i < 0 ? Infinity : Number(args.splice(i, 2)[1]) }
const cap = opt('--cap') * 1000, maxTris = opt('--tris'), maxNode = opt('--node-tris')
if (!args.length || args.some(a => a.startsWith('--')) || [cap, maxTris, maxNode].some(Number.isNaN)) {
  console.error('usage: node tools/pack-props.mjs <file.glb>... [--cap KB] [--tris N] [--node-tris N]')
  process.exit(64)
}
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })

function describe(doc) {
  const root = doc.getRoot(), nodes = {}
  for (const n of root.listNodes()) {
    let tris = 0
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
    for (const p of n.getMesh()?.listPrimitives() ?? []) {
      const pos = p.getAttribute('POSITION')
      tris += (p.getIndices() ?? pos).getCount() / 3
      pos.getMin([]).forEach((v, k) => (lo[k] = Math.min(lo[k], v)))
      pos.getMax([]).forEach((v, k) => (hi[k] = Math.max(hi[k], v)))
    }
    nodes[n.getName()] = { tris, lo, hi, m: n.getMatrix() }
  }
  const clips = root.listAnimations().map(a => `${a.getName()}:${a.listChannels().length}`)
  return { nodes, clips }
}

function changed(a, b) {
  const errs = []
  if (Object.keys(a.nodes).join() !== Object.keys(b.nodes).join()) errs.push(`nodes ${Object.keys(a.nodes)} -> ${Object.keys(b.nodes)}`)
  if (a.clips.join() !== b.clips.join()) errs.push(`clips ${a.clips} -> ${b.clips}`)
  for (const [k, x] of Object.entries(a.nodes)) {
    const y = b.nodes[k]
    if (!y) continue
    if (x.m.some((v, i) => Math.abs(v - y.m[i]) > 1e-5)) errs.push(`${k}: transform moved`)
    if (x.tris && [0, 1, 2].some(i => Math.abs(x.lo[i] - y.lo[i]) > 1e-3 || Math.abs(x.hi[i] - y.hi[i]) > 1e-3)) errs.push(`${k}: bounds moved`)
  }
  return errs
}

let status = 0
for (const src of args) {
  const path = resolve(src), before = (await stat(path)).size, doc = await io.read(path)
  if (doc.getRoot().listExtensionsUsed().some(e => e instanceof EXTMeshoptCompression)) { console.log(JSON.stringify({ file: basename(path), skipped: 'already meshopt' })); continue }
  const ref = describe(doc)
  await doc.transform(weld(), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ pattern: /^(?!POSITION)/ }))
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const out = await io.writeBinary(doc), got = describe(await io.readBinary(out)), errs = changed(ref, got)
  if (errs.length) { console.error(`${basename(path)}: NOT written: ${errs.join('; ')}`); status = 1; continue }
  await io.write(path, doc)
  const nodes = Object.fromEntries(Object.entries(got.nodes).map(([k, n]) => [k, n.tris])), tris = Object.values(nodes).reduce((s, n) => s + n, 0)
  const textures = doc.getRoot().listTextures().map(t => `${t.getName()} ${t.getSize()?.join('x')} ${Math.round(t.getImage().byteLength / 1000)}KB`)
  console.log(JSON.stringify({ file: basename(path), kb: Math.round(out.byteLength / 1000), rawKb: Math.round(before / 1000), tris, nodes, textures, clips: got.clips }))
  const over = [out.byteLength > cap && `bytes ${out.byteLength} > ${cap}`, tris > maxTris && `tris ${tris} > ${maxTris}`, ...Object.entries(nodes).filter(([, n]) => n > maxNode).map(([k, n]) => `${k} tris ${n} > ${maxNode}`)].filter(Boolean)
  if (over.length) { console.error(`${basename(path)}: OVER CAP: ${over.join('; ')}`); status = Math.max(status, 2) }
}
process.exit(status)

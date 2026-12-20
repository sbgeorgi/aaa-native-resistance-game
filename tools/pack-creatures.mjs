// Meshopt pass for skinned creature GLBs and the troop kit (pack-flora.mjs approach).
// Packages resolve by ABSOLUTE PATH from C:/HELLOWORLD/.tideborn-asset-tools (own package.json, pinned
// @gltf-transform/* 4.5.1 + meshoptimizer 0.22.0; `npm install` runs there only, never in a game worktree).
// Override the folder with TIDEBORN_ASSET_TOOLS. Textures are kept as they are (WebP stays WebP).
// usage: node tools/pack-creatures.mjs <file.glb>... (in place) | node tools/pack-creatures.mjs <in.glb> --out <out.glb>
// Exit 1: skin or clips changed by the pass. Exit 2: file written but still over its byte cap (SPEC 4).
import { stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const TOOLS = process.env.TIDEBORN_ASSET_TOOLS || 'C:/HELLOWORLD/.tideborn-asset-tools'
const mod = p => import(pathToFileURL(`${TOOLS}/node_modules/${p}`).href)
const { NodeIO } = await mod('@gltf-transform/core/dist/index.js')
const { ALL_EXTENSIONS, EXTMeshoptCompression } = await mod('@gltf-transform/extensions/dist/index.js')
const { meshopt, weld } = await mod('@gltf-transform/functions/dist/index.js')
const { MeshoptEncoder, MeshoptDecoder } = await mod('meshoptimizer/index.module.js')

// Byte caps in MB (1e6 bytes), SPEC 4 budgets table.
export const capOf = name => (/troop-kit/.test(name) ? (/-lod\.glb$/.test(name) ? 0.12 : 0.3) : /-lod\.glb$/.test(name) ? 0.6 : 2.0) * 1e6

const args = process.argv.slice(2), outAt = args.indexOf('--out')
const out = outAt >= 0 ? resolve(args.splice(outAt, 2)[1]) : null
if (!args.length || (out && args.length !== 1)) { console.error('usage: node tools/pack-creatures.mjs <file.glb>... | <in.glb> --out <out.glb>'); process.exit(64) }
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })

const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o }
const xf = (m, v) => [0, 1, 2].map(r => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r])

// What a pass must not change: joints per skin, clip names, durations and channel counts, rest-pose skinned bounds.
function fingerprint(doc) {
  const root = doc.getRoot()
  const skins = [...new Set(root.listSkins().map(s => s.listJoints().map(j => j.getName()).join(',')))].sort().map(s => s.split(',')) // identical skins may be merged
  const clips = root.listAnimations().map(a => ({ name: a.getName(), channels: a.listChannels().length, end: Math.max(...a.listSamplers().map(s => s.getInput().getMax([])[0])) }))
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], v = [0, 0, 0], jn = [0, 0, 0, 0], w = [0, 0, 0, 0]
  for (const node of root.listNodes()) {
    const mesh = node.getMesh(), skin = node.getSkin()
    if (!mesh) continue
    const ibm = skin?.getInverseBindMatrices(), joints = skin?.listJoints().map((j, i) => mul(j.getWorldMatrix(), ibm.getElement(i, [])))
    const world = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0')
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v)
        let p = xf(world, v)
        if (joints && J && W) {
          J.getElement(i, jn); W.getElement(i, w)
          const sum = w[0] + w[1] + w[2] + w[3] || 1
          p = [0, 0, 0]
          for (let k = 0; k < 4; k++) if (w[k]) { const q = xf(joints[jn[k]], v); for (let a = 0; a < 3; a++) p[a] += q[a] * w[k] / sum }
        }
        for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]) }
      }
    }
  }
  return { skins, clips, lo, hi }
}

function same(a, b) {
  const errs = []
  if (JSON.stringify(a.skins) !== JSON.stringify(b.skins)) errs.push('skin joints changed')
  if (a.clips.length !== b.clips.length) errs.push(`clip count ${a.clips.length} -> ${b.clips.length}`)
  a.clips.forEach((c, i) => { const d = b.clips[i]; if (!d || d.name !== c.name || d.channels !== c.channels || Math.abs(d.end - c.end) > 1e-3) errs.push(`clip ${c.name} changed`) })
  for (let k = 0; k < 3; k++) if (Math.abs(a.lo[k] - b.lo[k]) > 0.01 || Math.abs(a.hi[k] - b.hi[k]) > 0.01) errs.push(`rest-pose bounds moved on axis ${k}: [${a.lo[k].toFixed(3)}, ${a.hi[k].toFixed(3)}] -> [${b.lo[k].toFixed(3)}, ${b.hi[k].toFixed(3)}]`)
  return errs
}

let status = 0
for (const src of args) {
  const path = resolve(src), dest = out || path, cap = capOf(basename(dest)), before = (await stat(path)).size
  const doc = await io.read(path)
  if (doc.getRoot().listExtensionsUsed().some(ex => ex instanceof EXTMeshoptCompression)) { console.log(`${basename(path)}: already Meshopt, skipped`); continue }
  const ref = fingerprint(doc)
  await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  let bytes = (await io.writeBinary(doc)).byteLength, note = ''
  if (bytes > cap) {
    let n = 0
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const t = p.getAttribute('TANGENT'); if (t) { p.setAttribute('TANGENT', null); t.listParents().length <= 1 && t.dispose(); n++ } }
    if (n) { bytes = (await io.writeBinary(doc)).byteLength; note = `, tangents dropped on ${n} primitive(s)` }
  }
  const errs = same(ref, fingerprint(await io.readBinary(await io.writeBinary(doc))))
  if (errs.length) { console.error(`${basename(path)}: NOT written, the pass changed it: ${errs.join('; ')}`); status = 1; continue }
  await io.write(dest, doc)
  const after = (await stat(dest)).size
  console.log(`${basename(path)} -> ${basename(dest)}: ${before} -> ${after} bytes (${(100 * after / before).toFixed(1)}%), cap ${cap}${note}; ${ref.skins.length} skin(s) ${ref.skins.map(s => s.length).join('/')} joints, ${ref.clips.length} clips kept, rest bounds within 1 cm`)
  if (after > cap) { console.error(`${basename(dest)}: OVER CAP by ${after - cap} bytes (cut triangles or texture size)`); status = Math.max(status, 2) }
}
process.exit(status)

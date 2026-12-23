// 0.18 creature and troop-kit asset budgets (SPEC 4, SPEC 10 row 2, SPEC-AMEND 2/13). Reads each GLB's JSON chunk, no three
// runtime: Meshopt bufferViews are decoded with three's standalone decoder file (the one flora-runtime.ts ships, no three import)
// only for the root-bone translation channels. Sidecar: public/creatures/creatures.json, else assets/creature-source/<id>.meta.json.
// usage: node tools/creature-assets-check.cjs [--only <hog|jaguar|crocodile|alano|troop-kit>]
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { pathToFileURL } = require('node:url')

const ROOT = path.resolve(__dirname, '..')
const PUB = path.join(ROOT, 'public', 'creatures')
const SRC = path.join(ROOT, 'assets', 'creature-source')
const MB = 1e6
// Remove an id here only when the SPEC 4 cut rule removes that model (hog may never be cut).
const CLIPS = {
  hog: ['idle', 'walk', 'run', 'death'],
  jaguar: ['idle', 'walk', 'run', 'attack', 'death'],
  crocodile: ['idle', 'walk', 'run', 'attack', 'hit', 'death'],
  alano: ['idle', 'walk', 'run', 'attack', 'hit', 'death'],
  barracuda: ['idle', 'walk', 'run', 'attack', 'hit', 'death'],
  moray: ['idle', 'attack', 'hit', 'death'],
  shark: ['idle', 'walk', 'run', 'attack', 'hit', 'death'],
  octopus: ['idle', 'walk', 'run', 'attack', 'hit', 'death'],
  oldtooth: ['idle', 'walk', 'run', 'attack', 'hit', 'death', 'charge', 'stun'],
  dolphin: ['idle'], // one stroke of the body wave; dolphins.ts drives it
}
const CREATURE = { tris: [20000, 5000], joints: 48, bytes: [2.0 * MB, 0.6 * MB], px: [{ base: 1024, normal: 1024, orm: 512 }, { base: 512, normal: 512, orm: 512 }] }
const KIT = { pieces: ['Crossbow', 'Arquebus', 'Rodela', 'Montante', 'Drum', 'Quiver', 'Flask', 'Leash'], optional: { Pavise: 600 }, each: 1500, tris: [8000, 3000], bytes: [0.3 * MB, 0.12 * MB] }
const FOE_ARMS = { 'foe-arms.glb': 'a72375f829d8c6be96e1f9c3a961f098a8f8523219029e925a87e8e8990efb43', 'foe-arms-lod.glb': '08ac38c93911b4889e39c953649b858fe31fa721073a3bba67102d2417cc1d77' }
const SIDECAR_KEYS = ['file', 'lod', 'height', 'stride', 'attack', 'bones', 'tris', 'source']
const ROOT_XZ = 0.05

const argv = process.argv.slice(2)
const onlyAt = argv.indexOf('--only')
const only = onlyAt >= 0 ? argv[onlyAt + 1] : null
const IDS = [...Object.keys(CLIPS), 'troop-kit']
if (onlyAt >= 0 && !IDS.includes(only)) { console.error(`--only takes one of ${IDS.join(', ')}`); process.exit(64) }

const errors = []
const fail = (id, msg) => errors.push(`${id}: ${msg}`)

function readGlb(file) {
  const buf = fs.readFileSync(file)
  if (buf.length < 28 || buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2) throw new Error(`${file}: not a glTF 2.0 binary`)
  const jl = buf.readUInt32LE(12)
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'))
  const bo = 20 + jl
  const bin = bo + 8 <= buf.length && buf.readUInt32LE(bo + 4) === 0x004e4942 ? buf.subarray(bo + 8, bo + 8 + buf.readUInt32LE(bo)) : Buffer.alloc(0)
  return { json, bin, bytes: buf.length }
}

const COMP = { 5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255], 5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535], 5125: [4, 'getUint32', 0], 5126: [4, 'getFloat32', 0] }
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }

// Bytes of a bufferView, Meshopt-decoded when it carries EXT_meshopt_compression (count and byteStride come from the extension).
function viewBytes(g, i, dec) {
  const bv = g.json.bufferViews[i], mo = bv.extensions?.EXT_meshopt_compression
  if (!mo) return { data: g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), stride: bv.byteStride }
  const out = new Uint8Array(mo.count * mo.byteStride)
  dec.decodeGltfBuffer(out, mo.count, mo.byteStride, g.bin.subarray(mo.byteOffset || 0, (mo.byteOffset || 0) + mo.byteLength), mo.mode, mo.filter || 'NONE')
  return { data: Buffer.from(out.buffer), stride: mo.byteStride }
}

function readAccessor(g, i, dec) {
  const a = g.json.accessors[i], [size, get, norm] = COMP[a.componentType], n = WIDTH[a.type]
  const { data, stride } = viewBytes(g, a.bufferView, dec)
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength), step = stride || size * n, out = []
  for (let k = 0; k < a.count; k++) {
    const row = []
    for (let c = 0; c < n; c++) {
      const v = dv[get]((a.byteOffset || 0) + k * step + c * size, true)
      row.push(a.normalized && norm ? Math.max(v / norm, -1) : v)
    }
    out.push(row)
  }
  return out
}

// Column-major 4x4 helpers for node TRS.
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o }
function local(n) {
  if (n.matrix) return n.matrix
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0]
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1]
}
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
function parents(json) { const p = {}; json.nodes.forEach((n, i) => (n.children || []).forEach(c => { p[c] = i })); return p }
function world(json, i, par, stop = -1) { let m = I4; for (let k = par[i]; k !== undefined && k !== stop; k = par[k]) m = mul(local(json.nodes[k]), m); return mul(m, local(json.nodes[i])) }
const xf = (m, v) => [0, 1, 2].map(r => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r])
const dir = (m, v) => [0, 1, 2].map(r => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2])
const trisOf = (json, mesh) => mesh.primitives.reduce((s, p) => s + Math.floor(json.accessors[p.indices ?? p.attributes.POSITION].count / 3), 0)

// WebP pixel size from the image bytes (VP8, VP8L, VP8X); null when not WebP.
function webpSize(b) {
  if (b.length < 30 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null
  const kind = b.toString('ascii', 12, 16)
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1] }
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
  return null
}

function textures(id, g, lod, cap) {
  const { json } = g, mats = json.materials || []
  const role = {}
  const tag = (t, r) => { if (t) role[t.index] = r }
  for (const m of mats) { tag(m.pbrMetallicRoughness?.baseColorTexture, 'base'); tag(m.normalTexture, 'normal'); tag(m.pbrMetallicRoughness?.metallicRoughnessTexture, 'orm'); tag(m.occlusionTexture, 'orm'); tag(m.emissiveTexture, 'base') }
  for (const [ti, r] of Object.entries(role)) {
    const t = json.textures[ti], src = t.extensions?.EXT_texture_webp?.source ?? t.source, img = json.images?.[src]
    if (!img) { fail(id, `${lod}: texture ${ti} has no image`); continue }
    if (img.uri) { fail(id, `${lod}: image ${img.name || src} is external (${img.uri}); embed it`); continue }
    const bv = json.bufferViews[img.bufferView], b = g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), wh = webpSize(b)
    if (img.mimeType !== 'image/webp' || !wh) { fail(id, `${lod}: ${r} image ${img.name || src} is ${img.mimeType}, must be WebP`); continue }
    if (Math.max(...wh) > cap[r]) fail(id, `${lod}: ${r} image ${img.name || src} is ${wh.join('x')}, cap ${cap[r]}`)
  }
  for (const [i, img] of (json.images || []).entries()) if (img.mimeType !== 'image/webp') fail(id, `${lod}: image ${img.name || i} is ${img.mimeType}, must be WebP`)
}

function sidecar(id) {
  const all = path.join(PUB, 'creatures.json')
  if (fs.existsSync(all)) {
    const j = JSON.parse(fs.readFileSync(all, 'utf8'))
    for (const k of Object.keys(j)) if (!CLIPS[k]) fail('creatures.json', `unknown model id ${k}`)
    return j[id] ? { entry: j[id], from: 'public/creatures/creatures.json' } : null
  }
  const meta = path.join(SRC, `${id}.meta.json`)
  return fs.existsSync(meta) ? { entry: JSON.parse(fs.readFileSync(meta, 'utf8')), from: `assets/creature-source/${id}.meta.json` } : null
}

function creature(id, dec) {
  const sc = sidecar(id)
  if (!sc) return fail(id, `no sidecar: public/creatures/creatures.json is missing (or has no "${id}") and assets/creature-source/${id}.meta.json is missing. Export the model with tools/forge/lib.py write_meta() first`)
  const e = sc.entry
  const keys = Object.keys(e).sort()
  if (keys.join() !== [...SIDECAR_KEYS].sort().join()) fail(id, `${sc.from} keys ${keys.join(',')}; want ${SIDECAR_KEYS.join(',')}`)
  if (!(e.height > 0)) fail(id, 'sidecar height must be > 0')
  if (!(e.stride?.walk > 0 && e.stride?.run > e.stride?.walk)) fail(id, `sidecar stride must have 0 < walk < run, got ${JSON.stringify(e.stride)}`)
  const hasAttack = CLIPS[id].includes('attack')
  if (hasAttack) {
    const a = e.attack || {}
    if (!(a.crouch > 0 && a.crouch < a.land && a.land < 1 && Number.isFinite(a.travel) && Number.isFinite(a.peak))) fail(id, `sidecar attack must be { crouch, land, travel, peak } with 0 < crouch < land < 1, got ${JSON.stringify(e.attack)}`)
  } else if (e.attack !== null) fail(id, 'sidecar attack must be null: the model ships no attack clip')
  const b = e.bones || {}
  const named = [b.root, b.head, b.neck, ...(Array.isArray(b.spine) ? b.spine : [null]), ...(b.jaw ? [b.jaw] : [])]
  if (!Array.isArray(b.spine) || !b.spine.length) fail(id, 'sidecar bones.spine must be a non-empty list')
  if (id === 'jaguar' && !b.jaw) fail(id, 'jaguar needs a Jaw bone (SPEC-AMEND 13)')
  if (!Array.isArray(e.tris) || e.tris.length !== 2) fail(id, 'sidecar tris must be [lod0, lod1]')
  if (!e.source) fail(id, 'sidecar source is empty')

  for (const [lod, file] of [[0, e.file], [1, e.lod]]) {
    const want = lod ? `${id}-lod.glb` : `${id}.glb`
    if (file !== want) fail(id, `sidecar ${lod ? 'lod' : 'file'} is ${file}, want ${want}`)
    const p = path.join(PUB, want)
    if (!fs.existsSync(p)) { fail(id, `public/creatures/${want} is missing`); continue }
    const g = readGlb(p), { json } = g, tag = want
    if (g.bytes > CREATURE.bytes[lod]) fail(id, `${tag}: ${g.bytes} bytes, cap ${CREATURE.bytes[lod]}`)
    const meshes = json.meshes || []
    const parts = id === 'oldtooth' ? 2 : 1 // his bell and chain come off, so they are a mesh of their own
    if (meshes.length !== parts || meshes.some(m => m.primitives.length !== 1)) fail(id, `${tag}: ${meshes.length} mesh(es) / ${meshes.map(m => m.primitives.length).join('+')} primitive(s); want ${parts} mesh(es) of one primitive (one draw call each)`)
    if ((json.materials || []).length !== 1) fail(id, `${tag}: ${(json.materials || []).length} materials, want 1`)
    const tris = meshes.reduce((s, m) => s + trisOf(json, m), 0)
    if (tris > CREATURE.tris[lod]) fail(id, `${tag}: ${tris} tris, cap ${CREATURE.tris[lod]}`)
    if (Array.isArray(e.tris) && e.tris[lod] !== tris) fail(id, `${tag}: sidecar tris[${lod}] ${e.tris[lod]} but the file has ${tris}`)
    const skins = json.skins || []
    if (skins.length !== parts) { fail(id, `${tag}: ${skins.length} skins, want ${parts}`); continue }
    if (!json.nodes.some(n => n.mesh !== undefined && n.skin === 0)) fail(id, `${tag}: the mesh node is not skinned`)
    const joints = skins[0].joints.map(j => json.nodes[j].name)
    if (joints.length > CREATURE.joints) fail(id, `${tag}: ${joints.length} joints, cap ${CREATURE.joints}`)
    for (const n of named) if (!n || !joints.includes(n)) fail(id, `${tag}: sidecar bone "${n}" is not a skin joint`)
    if (id === 'jaguar') for (const n of [...json.nodes, ...meshes]) if (/horn/i.test(n.name || '')) fail(id, `${tag}: horn node or mesh "${n.name}" must be deleted`)
    textures(id, g, tag, CREATURE.px[lod])
    const clips = (json.animations || []).map(a => a.name)
    const missing = CLIPS[id].filter(c => !clips.includes(c)), extra = clips.filter(c => !CLIPS[id].includes(c))
    if (missing.length || extra.length) fail(id, `${tag}: clips [${clips.join(', ')}]; missing [${missing.join(', ')}], unexpected [${extra.join(', ')}]`)
    const ri = json.nodes.findIndex(n => n.name === b.root)
    if (ri < 0) continue
    const par = parents(json), pw = par[ri] === undefined ? I4 : world(json, par[ri], par)
    for (const a of json.animations || []) {
      if (a.name === 'death') continue
      for (const ch of a.channels) {
        if (ch.target.node !== ri || ch.target.path !== 'translation') continue
        const vals = readAccessor(g, a.samplers[ch.sampler].output, dec), t0 = vals[0]
        let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]
        for (const t of vals) { const d = dir(pw, [t[0] - t0[0], t[1] - t0[1], t[2] - t0[2]]); lo = [Math.min(lo[0], d[0]), Math.min(lo[1], d[2])]; hi = [Math.max(hi[0], d[0]), Math.max(hi[1], d[2])] }
        const r = Math.max(hi[0] - lo[0], hi[1] - lo[1])
        if (r >= ROOT_XZ) fail(id, `${tag}: clip ${a.name} moves root "${b.root}" ${r.toFixed(3)} m in XZ, cap ${ROOT_XZ} (export it in place)`)
      }
    }
  }
}

function kit() {
  const id = 'troop-kit'
  for (const [lod, want] of [[0, 'troop-kit.glb'], [1, 'troop-kit-lod.glb']]) {
    const p = path.join(ROOT, 'public', 'models', want)
    if (!fs.existsSync(p)) { fail(id, `public/models/${want} is missing`); continue }
    const g = readGlb(p), { json } = g
    if (g.bytes > KIT.bytes[lod]) fail(id, `${want}: ${g.bytes} bytes, cap ${KIT.bytes[lod]}`)
    if ((json.skins || []).length) fail(id, `${want}: has skins, want 0 joints`)
    if ((json.images || []).length || (json.textures || []).length) fail(id, `${want}: has textures, want vertex colour only`)
    if ((json.materials || []).length !== 1) fail(id, `${want}: ${(json.materials || []).length} materials, want 1`)
    const par = parents(json), names = json.nodes.map(n => n.name)
    const unknown = (json.scenes?.[json.scene || 0]?.nodes || []).map(i => names[i]).filter(n => !KIT.pieces.includes(n) && !(n in KIT.optional))
    if (unknown.length) fail(id, `${want}: unexpected top-level nodes [${unknown.join(', ')}]`)
    let total = 0
    for (const piece of [...KIT.pieces, ...Object.keys(KIT.optional)]) {
      const pi = names.indexOf(piece)
      if (pi < 0) { if (KIT.pieces.includes(piece)) fail(id, `${want}: piece node ${piece} is missing`); continue }
      // The piece's own TRS plus its subtree (includes any quantization transform), measured in its parent's frame.
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
      let tris = 0
      const stack = [pi]
      while (stack.length) {
        const i = stack.pop(), n = json.nodes[i]
        stack.push(...(n.children || []))
        if (n.mesh === undefined) continue
        const m = world(json, i, par, par[pi]), mesh = json.meshes[n.mesh]
        tris += trisOf(json, mesh)
        for (const pr of mesh.primitives) {
          const a = json.accessors[pr.attributes.POSITION], [, , norm] = COMP[a.componentType], s = a.normalized && norm ? 1 / norm : 1
          for (let c = 0; c < 8; c++) {
            const v = xf(m, [0, 1, 2].map(k => ((c >> k) & 1 ? a.max[k] : a.min[k]) * s))
            for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]) }
          }
        }
      }
      total += tris
      const cap = KIT.optional[piece] ?? KIT.each
      if (lod === 0 && tris > cap) fail(id, `${want}: ${piece} ${tris} tris, cap ${cap}`)
      if (!tris) { fail(id, `${want}: ${piece} has no mesh`); continue }
      const gap = Math.hypot(...[0, 1, 2].map(k => Math.max(lo[k], 0, -hi[k])))
      if (gap > 0.02) fail(id, `${want}: ${piece} grip is ${gap.toFixed(3)} m from the origin, cap 0.02`)
      if (!(lo[2] < -0.02 && -lo[2] >= hi[2])) fail(id, `${want}: ${piece} tip must point along -Z (z range ${lo[2].toFixed(3)}..${hi[2].toFixed(3)})`)
    }
    if (total > KIT.tris[lod]) fail(id, `${want}: ${total} tris in all, cap ${KIT.tris[lod]}`)
  }
}

async function main() {
  for (const [f, h] of Object.entries(FOE_ARMS)) {
    const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'public', 'models', f))).digest('hex')
    if (got !== h) fail('foe-arms', `public/models/${f} changed (sha256 ${got.slice(0, 12)}, 0.17 is ${h.slice(0, 12)}); it is frozen`)
  }
  const { MeshoptDecoder } = await import(pathToFileURL(path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'meshopt_decoder.module.js')).href)
  await MeshoptDecoder.ready
  const ids = only ? [only] : IDS
  for (const id of ids) id === 'troop-kit' ? kit() : creature(id, MeshoptDecoder)
  if (errors.length) {
    console.error(`creature-assets-check FAILED (${errors.length}):\n  ${errors.join('\n  ')}`)
    process.exit(1)
  }
  console.log(`creature-assets-check OK: ${ids.join(', ')}; foe-arms unchanged`)
}
main().catch(e => { console.error(`creature-assets-check crashed: ${e.stack || e}`); process.exit(2) })

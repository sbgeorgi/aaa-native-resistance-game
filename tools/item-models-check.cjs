// Forged item models (0.17): every GLB in public/items/models is a valid glTF 2.0 binary with real detail (port of attempt B's
// itemization-check GLB checks), every file named in assets.ts ITEM_MODEL_NAMES ships, and every shipped file is named there.
// Every base and unique in the catalogue has a model and a render (art/items/<id>.png); catalogue models (CATALOG_MODELS) also carry the
// parts gear-visual.ts asks for by name. Regenerate: tools/forge_catalog/main.py in Blender; the older ones with `python tools/forge-items.py`
// (stdlib only; writes all 30 forge models, ship only the mapped ones).
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')

const ROOT = path.resolve(__dirname, '..')
const DIR = path.join(ROOT, 'public', 'items', 'models')
const src = fs.readFileSync(path.join(ROOT, 'src', 'game', 'assets.ts'), 'utf8')
const block = /ITEM_MODEL_NAMES[^=]*=\s*\{([\s\S]*?)\n\}/.exec(src)
assert(block, 'ITEM_MODEL_NAMES object not found in assets.ts')
const list = /CATALOG_MODELS[^=]*=\s*new Set\(\s*`([^`]+)`/.exec(src)
assert(list, 'CATALOG_MODELS not found in assets.ts')
const catalog = new Set(list[1].trim().split(/\s+/))
const legacy = new Map([...block[1].matchAll(/(\w+):\s*'([^']+)'/g)].map((m) => [m[1], m[2]]))
const named = new Set([...catalog, ...legacy.values()])
assert(named.size > 0, 'ITEM_MODEL_NAMES names no model')
const shipped = fs.readdirSync(DIR).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4))

for (const n of named) assert(shipped.includes(n), `ITEM_MODEL_NAMES names ${n} but public/items/models/${n}.glb is missing`)
for (const n of shipped) assert(named.has(n), `public/items/models/${n}.glb ships but no ITEM_MODEL_NAMES entry uses it`)

const ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9, esModuleInterop: true } }).outputText, f)
const { BASES, UNIQUES, BASE_BY_ID } = require('../src/game/items/data.ts')
const slotOf = new Map([...BASES.map((b) => [b.id, b.slot]), ...UNIQUES.map((u) => [u.id, BASE_BY_ID[u.baseId].slot])])
for (const id of slotOf.keys()) {
  assert(catalog.has(id) || legacy.has(id), `${id} has no model in assets.ts`)
  assert(!(catalog.has(id) && legacy.has(id)), `${id} is named twice in assets.ts`)
  assert(fs.existsSync(path.join(ROOT, 'art', 'items', id + '.png')), `art/items/${id}.png is missing`)
}
for (const id of catalog) assert(slotOf.has(id), `CATALOG_MODELS names ${id}, which is no base or unique`)
// Stackables: the picture the inventory shows, and nothing left over
const I = require('../src/game/items/index.ts')
const stacks = [...I.GEM_KINDS.flatMap((k) => [1, 2, 3, 4, 5].map((g) => `gem_${k}_${g}`)), ...I.MATERIAL_IDS, ...[I.RITE_BY_ID, I.INVOCATION_BY_ID, I.MANUAL_BY_ID].flatMap((o) => Object.keys(o))]
// the supplies (ItemIcon.tsx SUPPLY_ART): a painted or rendered icon, and a shipped model
const supplies = /SUPPLY_ART = new Set\(\s*'([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'src', 'ui', 'armory', 'ItemIcon.tsx'), 'utf8'))[1].split(' ')
for (const id of supplies) assert(legacy.has(id), `${id} has no model in assets.ts`)
stacks.push(...supplies)
const icons = fs.readdirSync(path.join(ROOT, 'public', 'items', 'icons')).map((f) => f.replace(/\.webp$/, ''))
assert.deepStrictEqual(icons.sort(), stacks.sort(), 'public/items/icons does not match the gems, glyphs, manuals, materials and supplies')
for (const id of stacks) assert(legacy.has(id) || fs.existsSync(path.join(ROOT, 'art', 'items', 'models', id + '.glb')), `art/items/models/${id}.glb is missing`)
const PARTS = { gloves: ['R', 'L'], boots: ['R', 'L'], legs: ['thighR', 'shinR', 'thighL', 'shinL', 'waist'] }

let tris = 0
for (const n of shipped) {
  const buf = fs.readFileSync(path.join(DIR, n + '.glb'))
  assert(buf.length >= 28, `${n}: too small`)
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `${n}: bad glTF magic`)
  assert.equal(buf.readUInt32LE(4), 2, `${n}: not glTF version 2`)
  assert.equal(buf.readUInt32LE(8), buf.length, `${n}: header length differs from the file size`)
  const jsonLen = buf.readUInt32LE(12)
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, `${n}: first chunk is not JSON`)
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'))
  assert(gltf.meshes?.length >= 1, `${n}: no meshes`)
  assert(gltf.materials?.length >= 2, `${n}: fewer than 2 materials`)
  // triangles from the file itself (indexed primitives: index count / 3; else vertex count / 3)
  let t = 0
  for (const m of gltf.meshes)
    for (const p of m.primitives) {
      if ((p.mode ?? 4) !== 4) continue
      t += (p.indices !== undefined ? gltf.accessors[p.indices].count : gltf.accessors[p.attributes.POSITION].count) / 3
    }
  if (catalog.has(n)) {
    const nodes = new Set(gltf.nodes.map((o) => o.name))
    for (const p of PARTS[slotOf.get(n)] ?? []) assert(nodes.has(p), `${n}: no node ${p}`)
    assert(t <= 12000, `${n}: ${t} triangles, over the 12,000 budget`)
  }
  assert(t >= 400, `${n}: ${t} triangles, expected >= 400`)
  tris += t
}
console.log(`item-models-check: OK · ${slotOf.size} bases and uniques with a model and a render · ${stacks.length} stackables with an icon · ${shipped.length} GLBs, all named in ITEM_MODEL_NAMES (${named.size} names) · ${tris.toLocaleString()} triangles`)

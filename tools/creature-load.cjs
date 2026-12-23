// Loads the real forge beasts in node (no DOM): the GLB with its textures stripped, parsed by three, driven by CreatureActor.
// Used by tools/creature-motion-check.cjs.
const fs = require('fs')
const path = require('path')
const { buildSync } = require('esbuild')
const ROOT = path.join(__dirname, '..')

const out = buildSync({
  stdin: {
    contents: "export * as T from 'three'\nexport { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'\nexport { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'\nexport { CreatureActor } from './src/game/creatures'\nexport { CritterActor } from './src/game/critters'\nexport * as anim from './src/game/creature-anim'\n",
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error',
})
const mod = { exports: {} }
globalThis.self ??= globalThis
Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const lib = mod.exports
const metas = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/creatures/creatures.json'), 'utf8'))

// The GLB without images and textures (node cannot decode them, and no check looks at them)
function strip(file) {
  const b = fs.readFileSync(file)
  const n = b.readUInt32LE(12)
  const j = JSON.parse(b.subarray(20, 20 + n).toString('utf8'))
  delete j.images
  delete j.textures
  delete j.samplers
  for (const m of j.materials ?? []) {
    for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete m[k]
    if (m.pbrMetallicRoughness) for (const k of ['baseColorTexture', 'metallicRoughnessTexture']) delete m.pbrMetallicRoughness[k]
    delete m.extensions
  }
  let text = Buffer.from(JSON.stringify(j))
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)])
  const rest = b.subarray(20 + n)
  const head = Buffer.alloc(20)
  b.copy(head, 0, 0, 20)
  head.writeUInt32LE(20 + text.length + rest.length, 8)
  head.writeUInt32LE(text.length, 12)
  const all = Buffer.concat([head, text, rest])
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length)
}

async function load(id) {
  const meta = metas[id]
  await lib.MeshoptDecoder.ready
  const loader = new lib.GLTFLoader().setMeshoptDecoder(lib.MeshoptDecoder)
  const g = await new Promise((res, rej) => loader.parse(strip(path.join(ROOT, 'public/creatures', meta.file)), '', res, rej))
  return { scene: g.scene, clips: g.animations, meta }
}

module.exports = { ...lib, metas, load }

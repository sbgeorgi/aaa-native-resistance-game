// Optional production pass after forge-flora.py; install @gltf-transform/{core,extensions,functions} and meshoptimizer in an asset-tool workspace.
import { readdir, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions'
import { meshopt, weld } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'

const root = resolve(process.argv[2] || 'public/flora')
const sources = [...(await readdir(root)).filter(x => x.endsWith('.glb')), ...(await readdir(resolve(root, 'specimens'))).filter(x => x.endsWith('.glb')).map(x => `specimens/${x}`)]
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready])
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
let before = 0, after = 0
for (const src of sources) {
  const path = resolve(root, src), used = (await stat(path)).size
  const doc = await io.read(path)
  before += used
  if (doc.getRoot().listExtensionsUsed().some(ex => ex.extensionName === 'EXT_meshopt_compression')) { after += used; continue }
  await doc.transform(weld(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  await io.write(path, doc)
  after += (await stat(path)).size
}
console.log(`Packed ${sources.length} Blender assets: ${(before / 1024 ** 2).toFixed(1)} MiB → ${(after / 1024 ** 2).toFixed(1)} MiB`)

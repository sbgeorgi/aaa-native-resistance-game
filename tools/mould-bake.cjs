// Takes the form of the drawn stones (cliffShape, its phone form, the four rock scans as scan-kit.ts bakes them) and writes it as plain numbers into
// src/game/moulds.ts, the rocks the rules know. Run it after a change of those models or of village.ts cliffShape / scan-kit.ts bakeScan.
//   node tools/mould-bake.cjs          writes the file and prints how far each form is from its model
//   (tools/rocks-check.cjs uses read() and off() to compare the file with the models)
const fs = require('fs'), path = require('path'), { buildSync } = require('esbuild'), ROOT = path.join(__dirname, '..')
// Where each stone ends below: a blob draws in under this, a scan has nothing under it. A boulder's ground is at 0.28 of its model (0.37 for a scan), but on a slope its low side stands free
const LO = { blob: -0.2, blobLow: -0.2, rock_face_01: 0, rock_face_02: -0.05, namaqualand_boulder_02: 0.15, rock_moss_set_01: 0.2 }
const NONE = -9 // height where there is no stone: far under any ground, so that nobody stands on it
const FINE = 8 // looks a cell
const N = { blob: 28, blobLow: 28, rock_face_01: 24, rock_face_02: 24, namaqualand_boulder_02: 24, rock_moss_set_01: 24 }

/** stones: with the file made here, which is not needed to make it */
function game(stones = false) {
  const out = buildSync({ stdin: { contents: `export * as T from 'three'
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
export { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js'
export { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
export { cliffShape, landscape } from './src/game/village'
export * as world from './src/game/world'
export { wildSites } from './src/game/wilds'
export { bakeScan } from './src/game/scan-kit'
export * as solids from './src/game/solids'${stones ? "\nexport * as moulds from './src/game/moulds'\nexport { Simulation } from './src/game/simulation'\nexport { fieldJourney } from './src/game/field'\nexport { populateMap } from './src/game/places'" : ''}`, resolveDir: ROOT, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error', external: stones ? [] : ['*/moulds'], tsconfig: path.join(ROOT, 'tsconfig.json') })
  const mod = { exports: {} }
  globalThis.self ??= globalThis
  Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, (n) => (n.endsWith('/moulds') ? {} : require(n)))
  return mod.exports
}
// the file without its pictures: node cannot draw them
function bare(file) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString('utf8'))
  delete j.images; delete j.textures; delete j.samplers
  for (const m of j.materials ?? []) for (const k of Object.keys(m)) if (k !== 'name') delete m[k]
  let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - (t.length % 4)) % 4, 32)])
  const rest = b.subarray(20 + n), head = Buffer.from(b.subarray(0, 20))
  head.writeUInt32LE(20 + t.length + rest.length, 8); head.writeUInt32LE(t.length, 12)
  const all = Buffer.concat([head, t, rest])
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length)
}
/** The triangles of every stone as it is drawn at size 1: { blob: [[x,y,z] * 3, ...], ... } */
async function read(g = game()) {
  await Promise.all([g.MeshoptSimplifier.ready, g.MeshoptDecoder.ready])
  await new Promise((r) => setTimeout(r, 20)) // scan-kit.ts notes it a turn later
  const loader = new g.GLTFLoader().setMeshoptDecoder(g.MeshoptDecoder), out = {}
  for (const name of Object.keys(N)) {
    const shape = name.startsWith('blob') ? g.cliffShape(name === 'blobLow')
      : g.bakeScan((await new Promise((ok, no) => loader.parse(bare(path.join(ROOT, `public/props/scan/${name}.glb`)), '', ok, no))).scene, name).geometry
    const p = shape.getAttribute('position'), at = shape.index, all = []
    for (let k = 0; k < (at ? at.count : p.count); k += 3) all.push([0, 1, 2].map((e) => { const v = at ? at.getX(k + e) : k + e; return [p.getX(v), p.getY(v), p.getZ(v)] }))
    out[name] = all
  }
  return { tris: out, solids: g.solids }
}
/** Highest stone over each point of an m by m grid over [-half, half], `none` where there is none */
function heights(tris, m, half, none) {
  const out = new Float64Array(m * m).fill(none), cell = (2 * half) / (m - 1)
  for (const [a, b, c] of tris) {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
    if (Math.abs(det) < 1e-12) continue
    const i0 = Math.max(0, Math.ceil((Math.min(a[0], b[0], c[0]) + half) / cell)), i1 = Math.min(m - 1, Math.floor((Math.max(a[0], b[0], c[0]) + half) / cell))
    const k0 = Math.max(0, Math.ceil((Math.min(a[2], b[2], c[2]) + half) / cell)), k1 = Math.min(m - 1, Math.floor((Math.max(a[2], b[2], c[2]) + half) / cell))
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const x = i * cell - half, z = k * cell - half
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det, w = 1 - u - v
      if (u > -1e-6 && v > -1e-6 && w > -1e-6) out[k * m + i] = Math.max(out[k * m + i], u * a[1] + v * b[1] + w * c[1])
    }
  }
  return out
}
/** The n by n heights that, read between the points, come closest to the drawn stone: a rim is met where it is, not at the next point */
function fit(tris, n, lo, crest) {
  let far = 0, wide = 0
  for (const t of tris) for (const p of t) if (p[1] > lo) { far = Math.max(far, Math.abs(p[0]), Math.abs(p[2])); wide = Math.max(wide, Math.hypot(p[0], p[2])) }
  const half = Math.ceil((far * 1000 * (n - 1)) / (n - 3)) / 1000 // one empty point all round
  const m = (n - 1) * FINE + 1, real = heights(tris, m, half, lo), peak = Math.max(...real), top = new Float64Array(n * n)
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) top[k * n + i] = real[k * FINE * m + i * FINE]
  for (let round = 0; round < 300; round++) {
    const push = new Float64Array(n * n), sum = new Float64Array(n * n)
    for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) {
      const i = Math.min(n - 2, Math.floor(a / FINE)), k = Math.min(n - 2, Math.floor(b / FINE)), f = a / FINE - i, g = b / FINE - k, o = k * n + i
      const w = [(1 - f) * (1 - g), f * (1 - g), (1 - f) * g, f * g], at = [o, o + 1, o + n, o + n + 1], want = real[b * m + a]
      let have = 0
      for (let e = 0; e < 4; e++) have += w[e] * top[at[e]]
      const off = want <= lo && have <= lo ? 0 : want - have // empty is empty, however low
      for (let e = 0; e < 4; e++) { push[at[e]] += w[e] * off; sum[at[e]] += w[e] }
    }
    for (let e = 0; e < n * n; e++) if (sum[e]) top[e] = Math.max(lo - 0.6, Math.min(peak, top[e] + (1.2 * push[e]) / sum[e]))
  }
  for (let e = 0; e < n; e++) for (const o of [e, (n - 1) * n + e, e * n, e * n + n - 1]) top[o] = Math.min(top[o], lo)
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    let near = lo, own = lo // the highest stone in the cells round the point: it stands no higher, and is empty where they hold none. With `crest` it is no lower than the stone at the point itself: an upright sheet keeps its height (it would close the clefts of a boulder)
    for (let b = Math.max(0, (k - 1) * FINE + 1); b < Math.min(m, (k + 1) * FINE); b++) for (let a = Math.max(0, (i - 1) * FINE + 1); a < Math.min(m, (i + 1) * FINE); a++) {
      near = Math.max(near, real[b * m + a])
      if (Math.abs(b - k * FINE) < 2 && Math.abs(a - i * FINE) < 2) own = Math.max(own, real[b * m + a])
    }
    top[k * n + i] = near > lo ? Math.max(Math.min(top[k * n + i], near), crest && own > lo ? own : NONE) : NONE
  }
  return { n, half, lo, wide: Math.ceil(wide * 100) / 100, top: [...top].map((h) => Math.round(h * 1000) / 1000 + 0) }
}
const quantile = (list, q) => list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(q * list.length))] ?? 0
/** How far a form is from its model at size 1. top: height error over the stone; side: metres between the drawn outline and gap() at heights over the ground, + when the form is wider */
function off(solids, form, tris) {
  const o = solids.rock(form, 0, 0, 0, 0, 1), m = 181, real = heights(tris, m, form.half, form.lo), cell = (2 * form.half) / (m - 1), high = [], side = []
  for (let k = 0; k < m; k++) for (let i = 0; i < m; i++) if (real[k * m + i] > Math.max(form.lo, 0.1) + 0.18) high.push(Math.abs(solids.topAt(o, i * cell - form.half, k * cell - form.half) - real[k * m + i]))
  for (const y of [0.35, 0.45, 0.6, 0.75]) for (let i = 1; i < m; i++) for (let k = 1; k < m; k++) {
    const in0 = real[k * m + i] > y
    if (in0 !== real[k * m + i - 1] > y) side.push(-solids.gap(o, (i - 0.5) * cell - form.half, k * cell - form.half, y))
    if (in0 !== real[(k - 1) * m + i] > y) side.push(-solids.gap(o, i * cell - form.half, (k - 0.5) * cell - form.half, y))
  }
  return { top50: quantile(high, 0.5), top95: quantile(high, 0.95), thin: quantile(side, 0.05), mid: quantile(side, 0.5), fat: quantile(side, 0.95) }
}
module.exports = { game, read, off, heights, N }

if (require.main === module) (async () => {
  const { tris, solids } = await read(), rows = []
  for (const [name, n] of Object.entries(N)) {
    const f = fit(tris[name], Number(process.env.MOULD_N) || n, LO[name], name.startsWith('rock_face')), form = solids.mould(f.n, f.half, f.lo, f.top), e = off(solids, form, tris[name])
    console.log(name.padEnd(24), 'n', f.n, 'half', f.half, 'hi', form.hi.toFixed(3), ...Object.entries(e).map(([k, v]) => `${k} ${v.toFixed(3)}`))
    const lines = Array.from({ length: f.n }, (_, k) => '    ' + f.top.slice(k * f.n, k * f.n + f.n).join(', ') + ',')
    rows.push(`  ${name}: { n: ${f.n}, half: ${f.half}, lo: ${f.lo}, wide: ${f.wide}, top: [\n${lines.join('\n')}\n  ] },`)
  }
  if (process.argv.includes('--dry')) return
  fs.writeFileSync(path.join(ROOT, 'src/game/moulds.ts'), `// The forms of the stones that lie about the islands, taken from their drawn models: made by tools/mould-bake.cjs, do not edit the numbers by hand.
// Rules only, no three.js: the native game takes this file as it is.
import { mould, type Mould } from './solids'

type Form = { n: number; half: number; lo: number; wide: number; top: number[] } // lo: its underside; wide: the circle round it
const FORMS: Record<string, Form> = {
${rows.join('\n')}
}
// How much further out than its model a form's side stops a body (size 1): a low flank is drawn wider at the foot than where the rules read it.
// tools/rocks-check.cjs holds the sides to within 0.03 of the model on the middle
const GROW: Record<string, number> = { blob: 0.03, blobLow: 0.03, rock_face_01: 0.02, rock_face_02: 0.008, namaqualand_boulder_02: 0.022, rock_moss_set_01: 0.03 }
const made: Record<string, Mould> = {}
/** The form of a drawn stone, worked out the first time it is asked for */
export function stoneForm(name: string): Mould {
  const f = FORMS[name]
  let m = made[name]
  if (!m) {
    m = made[name] = mould(f.n, f.half, f.lo, f.top)
    for (let i = 0; i < m.sides.length; i++) m.sides[i] -= GROW[name]
  }
  return m
}
/** Radius of the circle round it at size 1 */
export function stoneWide(name: string) {
  return FORMS[name].wide
}
`.replace(/\n/g, '\r\n'))
})()

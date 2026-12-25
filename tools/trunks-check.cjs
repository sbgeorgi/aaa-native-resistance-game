// What grows and is solid: palms, the dead trees, driftwood, logs, stumps and roots must stop a body where they are drawn, from the knee to
// the shoulder, and nowhere much beyond. Real islands with their real models and Simulation.near, every instance, no walkers.
//   node tools/trunks-check.cjs [island...] [--list] [--mutant]    default islands 5 8 9 13 14 15 16 20 24 25 (5: the high one; 13 to 16, 24, 25: steep woods); --mutant takes the palm and wood parts away
//   node tools/trunks-check.cjs --bake      writes src/game/wood-forms.ts from the scans (after a change of scan-kit.ts bakeScan)
const fs = require('fs'), path = require('path'), Module = require('module'), ROOT = path.join(__dirname, '..')
const args = process.argv.slice(2), MUTANT = args.includes('--mutant'), LIST = args.includes('--list')
// mould-bake.cjs does the fitting; it does not export fit()
const file = path.join(__dirname, 'mould-bake.cjs'), bake = new Module(file)
bake.filename = file
bake.paths = Module._nodeModulePaths(__dirname)
bake._compile(fs.readFileSync(file, 'utf8').replace('module.exports = {', 'module.exports = { fit,'), file)
const M = bake.exports
const N = { dead_tree_trunk_02: 24, tree_stump_01: 20, root_cluster_01: 28 }
// a root cluster on a slope hangs in the air on the downhill side: its underside counts too
const LO = { root_cluster_01: -0.15 }
const DEEP = 0.12, R = 0.34, TALL = 1.7, STEP = 0.42
const FAT = 0.2 // metres a palm's part may reach past the bark: the root flutes and the capsule over the lean

async function stones() {
  for (const k of Object.keys(M.N)) delete M.N[k]
  Object.assign(M.N, N)
  return M.read()
}

async function write() {
  const { tris, solids } = await stones(), rows = []
  for (const [name, n] of Object.entries(N)) {
    const f = M.fit(tris[name], n, LO[name] ?? -0.05, true), e = M.off(solids, solids.mould(f.n, f.half, f.lo, f.top), tris[name])
    console.log(name.padEnd(20), 'n', f.n, 'half', f.half, ...Object.entries(e).map(([k, v]) => `${k} ${v.toFixed(3)}`))
    const lines = Array.from({ length: f.n }, (_, k) => '    ' + f.top.slice(k * f.n, k * f.n + f.n).join(', ') + ',')
    rows.push(`  ${name}: { n: ${f.n}, half: ${f.half}, lo: ${f.lo}, wide: ${f.wide}, top: [\n${lines.join('\n')}\n  ] },`)
  }
  fs.writeFileSync(path.join(ROOT, 'src/game/wood-forms.ts'), `// The forms of the dead wood that is solid (the scans as scan-kit.ts bakes them): made by tools/trunks-check.cjs --bake, do not edit the numbers
// by hand. Rules only, no three.js: the native game takes this file as it is.
import { mould, type Mould } from './solids'

type Form = { n: number; half: number; lo: number; wide: number; top: number[] } // wide: the circle round it
const FORMS: Record<string, Form> = {
${rows.join('\n')}
}
const made: Record<string, Mould> = {}
/** The form of a scanned piece of dead wood at size 1, worked out the first time it is asked for */
export function woodForm(name: string): Mould {
  const f = FORMS[name]
  return (made[name] ??= mould(f.n, f.half, f.lo, f.top))
}
/** Radius of the circle round it at size 1 */
export function woodWide(name: string) {
  return FORMS[name].wide
}
`.replace(/\n/g, '\r\n'))
}

// ------------------------------------------------------------------ the check
/** Does something here keep a body with its feet at y out of this point, or carry it over? */
function held(S, list, x, z, y, up) {
  for (const o of list) {
    if (o.lo >= y + TALL) continue
    if (S.gap(o, x, z, o.mould ? Math.min(up, y + STEP) : undefined) < DEEP && (o.mould || o.hi > y + 0.02)) return true
  }
  return false
}

async function main() {
  const F = require('./shape-fit.cjs'), game = await F.boot({ land: true, apart: true }), lib = game.lib, S = lib.solids, T = lib.T
  const ids = args.some((a) => /^\d+$/.test(a)) ? args.filter((a) => /^\d+$/.test(a)).map(Number) : [5, 8, 9, 13, 14, 15, 16, 20, 24, 25]
  global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 }
  let failed = 0
  const fail = (text) => { failed++; console.log('FAIL', text) }
  for (const id of ids) {
    if (!lib.world.islands.some((o) => o.id === id)) { fail(`there is no island ${id}`); continue }
    const t0 = Date.now(), { a, scene, barriers, land } = await game.island(id)
    const built = Date.now() - t0
    const j = Object.assign(lib.fresh(), { x: a.x, z: a.z, cave: -1 }), sim = new lib.Simulation(j, { keys: new Set(), holding: () => false, hit: () => false, lifted: () => false, clean() {} }, () => {})
    const palms = barriers.filter((b) => b.k === 'palm')
    sim.barriers = barriers
    scene.updateMatrixWorld(true)
    if (MUTANT) { // the world without this rule: palms and dead trees are upright posts again, roots are air, stumps and logs their circles
      const spots = new Map(), inst = new T.Matrix4()
      scene.traverse((mesh) => {
        const m = mesh.isInstancedMesh && ([mesh.material].flat()[0].name || mesh.name)
        if (m && /dead_tree|tree_stump|root_cluster/.test(m)) for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, inst); spots.set(`${inst.elements[12].toFixed(2)},${inst.elements[14].toFixed(2)}`, m) }
      })
      for (let n = barriers.length - 1; n >= 0; n--) {
        const b = barriers[n], m = spots.get(`${b.x.toFixed(2)},${b.z.toFixed(2)}`)
        if (m && !b.k && !b.tree && b.parts?.length === 1) barriers.splice(n, 1) // the dead wood's own barriers
        else if (b.k === 'palm' || b.tree || m) b.parts = undefined
        if (b.tree && b.h === -99) b.h = 99 // and the trunk in the temple stone is back
      }
    }
    const sum = {}, tally = (kind) => (sum[kind] ??= { n: 0, points: 0, bare: 0, fat: 0, worst: 0, at: '' })
    const inst = new T.Matrix4(), mat = new T.Matrix4(), v = new T.Vector3()
    const palmAt = new Set(palms.map((b) => `${b.x.toFixed(2)},${b.z.toFixed(2)}`)), seen = new Set()
    const woods = new Set(barriers.filter((b) => b.tree && !b.k && b.r > 0 && b.h >= 99).map((b) => `${b.x.toFixed(2)},${b.z.toFixed(2)}`))
    scene.traverse((mesh) => {
      if (!mesh.isInstancedMesh) return
      const skin = [mesh.material].flat()[0], m = skin.name || mesh.name, scan = /dead_tree|tree_stump|root_cluster/.exec(m) && m
      // the palm trunk: the one instanced mesh whose geometry is palmGeometry(false)
      mesh.geometry.computeBoundingBox()
      const bb = mesh.geometry.boundingBox, trunk = !scan && Math.abs(bb.min.y + 0.26) < 0.01 && Math.abs(bb.max.y - 7.99) < 0.2 && bb.max.x < 1.75
      // the bark of a broad-leaved tree: whatever else is opaque, where it stands in a palm's place or in the forest
      if (!scan && !trunk && (skin.transparent || skin.alphaTest > 0 || /rock|boulder|moss/.test(m))) return
      const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.index, n = index ? index.count : pos.count
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, inst)
        mat.multiplyMatrices(mesh.matrixWorld, inst)
        const e = mat.elements, x0 = e[12], z0 = e[14], size = Math.hypot(e[0], e[1], e[2])
        if (size < 0.01) continue // hidden
        const spot = `${x0.toFixed(2)},${z0.toFixed(2)}`
        const kind = trunk ? (palmAt.has(spot) ? 'palm' : 'dead tree') : scan ? scan.replace(/_0\d$/, (q) => (q === '_01' ? '' : q)) : palmAt.has(spot) ? 'tree on a palm' : woods.has(spot) ? 'forest tree' : null
        if (!kind) continue
        const c = tally(kind)
        c.n++
        seen.add(`${x0.toFixed(2)},${z0.toFixed(2)}`)
        const near = sim.near({ x: x0, z: z0 }).slice()
        const ground = (x, z) => sim.floor({ x, z })
        let bare = 0, points = 0, worst = 0
        // every triangle, sampled: what is drawn between knee and shoulder over its own ground
        for (let t = 0; t + 2 < n; t += 3) {
          const p = [0, 1, 2].map((q) => { v.fromBufferAttribute(pos, index ? index.getX(t + q) : t + q).applyMatrix4(mat); return [v.x, v.y, v.z] })
          for (const [wa, wb] of [[1 / 3, 1 / 3], [1, 0], [0.5, 0.5]]) {
            const wc = 1 - wa - wb, x = wa * p[0][0] + wb * p[1][0] + wc * p[2][0], y = wa * p[0][1] + wb * p[1][1] + wc * p[2][1], z = wa * p[0][2] + wb * p[1][2] + wc * p[2][2]
            const g = ground(x, z), up = y - g
            if (up < STEP + 0.05 || up > 1.6) continue
            points++
            if (!held(S, near, x, z, g, y)) {
              bare++
              if (process.env.DBG && kind.includes(process.env.DBG) && bare % 40 === 1) console.log('    bare', kind, 'local', (((x - x0) * e[0] + (z - z0) * e[2]) / size / size).toFixed(2), (((x - x0) * e[8] + (z - z0) * e[10]) / size / size).toFixed(2), 'up', up.toFixed(2), 'y', y.toFixed(2), 'g', g.toFixed(2), 'near', near.map((o) => [S.gap(o, x, z, g + STEP).toFixed(2), (o.hi - g).toFixed(2)]).filter((q) => q[0] < 1).join(' '))
            }
          }
        }
        // and the other way: a part of a palm or of a standing dead tree is no wider than its bark
        if (trunk) {
          const g = ground(x0, z0)
          for (const y of [g + 0.4, g + 1, g + 1.6]) {
            const own = sim.near({ x: x0, z: z0 }).filter((o) => !o.mould && o.w > 0 && o.lo < y && o.hi > y && Math.hypot(o.x - x0, o.z - z0) < 0.4) // w 0: the post of a broad-leaved tree standing in it
            if (!own.length) continue
            // the drawn section at this height: where the trunk's edges cross it
            const cut = []
            for (let t = 0; t + 2 < n; t += 3) {
              const p = [0, 1, 2].map((q) => { v.fromBufferAttribute(pos, index ? index.getX(t + q) : t + q).applyMatrix4(mat); return [v.x, v.y, v.z] })
              for (let q = 0; q < 3; q++) { const s = p[q], u = p[(q + 1) % 3]; if (s[1] > y !== u[1] > y) { const f = (y - s[1]) / (u[1] - s[1]); cut.push([s[0] + (u[0] - s[0]) * f, s[2] + (u[2] - s[2]) * f]) } }
            }
            if (!cut.length) continue
            const cx = cut.reduce((s, q) => s + q[0], 0) / cut.length, cz = cut.reduce((s, q) => s + q[1], 0) / cut.length
            const bark = Math.max(...cut.map((q) => Math.hypot(q[0] - cx, q[1] - cz)))
            for (let k = 0; k < 16; k++) {
              const dx = Math.cos((k * Math.PI) / 8), dz = Math.sin((k * Math.PI) / 8)
              let r = 0
              while (r < 2 && own.some((o) => S.gap(o, cx + dx * r, cz + dz * r) < 0)) r += 0.02
              worst = Math.max(worst, r - bark)
            }
          }
        }
        c.points += points
        c.bare += bare
        const open = points ? bare / points : 0
        if (bare > 2 && open > 0.1) { c.open = (c.open ?? 0) + 1; if (LIST) console.log('  open', kind, `${(open * 100).toFixed(0)}% of ${points} at ${x0.toFixed(2)},${z0.toFixed(2)} size ${size.toFixed(2)}`) }
        if (worst > FAT) c.fat++
        if (worst > c.worst) { c.worst = worst; c.at = `${x0.toFixed(2)},${z0.toFixed(2)}` }
      }
    })
    console.log(`island ${id}: ${barriers.length} barriers, built in ${built} ms, ${barriers.reduce((s, b) => s + (b.parts?.length ?? 0), 0)} parts`)
    for (const [kind, c] of Object.entries(sum)) {
      const share = c.points ? c.bare / c.points : 0
      console.log(`  ${kind.padEnd(20)} drawn ${String(c.n).padStart(4)}  uncovered ${(share * 100).toFixed(2)}% of ${c.points}  open ${c.open ?? 0}  too wide ${c.fat}  widest past bark ${c.worst.toFixed(2)}`)
      if (share > 0.03) fail(`island ${id}: ${kind}: ${(share * 100).toFixed(1)}% of what is drawn between knee and shoulder lets a body in (limit 3%)`)
      if (c.fat) fail(`island ${id}: ${kind}: ${c.fat} stand wider than drawn by over ${FAT} m (at ${c.at})`)
    }
    // "too tall to clear" is a height in the world: on a mountain it must still stand over the head
    const sunk = barriers.filter((b) => !b.parts && b.r > 0 && b.h >= 99 && sim.floor(b) + TALL > b.h)
    if (sunk.length) fail(`island ${id}: ${sunk.length} solids end below the head of a body beside them (first at ${sunk[0].x.toFixed(2)},${sunk[0].z.toFixed(2)})`)
    // no dead tree (or its circle) inside the stone of the wild pyramid
    const temple = barriers.filter((b) => !b.tree && b.parts && b.parts.length > 6)
    for (const b of barriers) if (b.tree && b.h >= 99 && b.r > 0.2 && b.r < 0.5 && temple.some((t) => t.parts.some((o) => !o.mould && o.hi - o.lo > 2 && S.gap(o, b.x, b.z) < 0))) fail(`island ${id}: a trunk stands in stone at ${b.x.toFixed(2)},${b.z.toFixed(2)}`)
    // a felled palm is a stump: nothing tall left where it stood
    const at = palms.find((b) => !b.s && seen.has(`${b.x.toFixed(2)},${b.z.toFixed(2)}`))
    if (at) {
      at.s = 2; at.r = 0.25; at.h = sim.floor(at) + 0.6
      land.apply({ island: id, id: at.id, k: 'palm', state: 2, x: at.x, z: at.z, y: sim.floor(at), size: 0.25, yaw: 0 })
      const tall = sim.near(at).filter((o) => Math.hypot(o.x - at.x, o.z - at.z) < 0.2 && o.hi > sim.floor(at) + 0.7)
      if (tall.length) fail(`island ${id}: a felled palm still stands ${(tall[0].hi - sim.floor(at)).toFixed(1)} m high`)
    }
  }
  console.log(failed ? `${failed} failed` : 'ok: what grows is solid where it is drawn')
  return failed
}

if (args.includes('--bake')) write().catch((e) => { console.error(e.stack || e); process.exit(2) })
else main().then((bad) => process.exit(bad ? 1 : 0), (e) => { console.error(e.stack || e); process.exit(2) })

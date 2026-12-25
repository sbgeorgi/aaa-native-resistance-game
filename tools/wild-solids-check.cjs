// The frontier sites' layout with the props' solid shapes (shapes-wild.ts), on flat ground: the stronghold's wall opens
// only at the gate and the two breaches, and the 3.6 m ring a fight sets its foes on stays free. Each rule is also broken on purpose.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const S = require('../src/game/solids.ts'), { SHAPES, shape } = require('../src/game/shapes.ts')
const { wildSites } = require('../src/game/wilds.ts'), { wildProps } = require('../src/game/wild-scenery.ts')
const { populateMap } = require('../src/game/places.ts')
populateMap()

const sites = [0, 3, 6, 9, 20].flatMap((i) => wildSites(i)).filter((w) => w.kind === 'camp' || w.kind === 'stronghold')
const solidsOf = (props) => props.flatMap((p) => shape(p.name, p.x, 0, p.z, p.yaw, p.size))
const free = (list, x, z) => S.deepest(list, x, z, 0, S.HERO) <= 0.003

/** Ring points (of 72) with no room for a body */
function crowded(w) {
  const list = solidsOf(wildProps(w))
  let n = 0
  for (let k = 0; k < 72; k++) if (!free(list, w.x + Math.cos(k / 72 * 2 * Math.PI) * 3.6, w.z + Math.sin(k / 72 * 2 * Math.PI) * 3.6)) n++
  return n
}
/** The stretches of the wall (0 the gate) a body can walk out through */
function openings(w) {
  const props = wildProps(w), list = solidsOf(props), gate = props.find((q) => q.name === 'Gate'), g0 = Math.atan2(gate.x - w.x, w.z - gate.z)
  const C = 0.2, N = 131, half = (N - 1) / 2, seen = new Uint8Array(N * N), todo = [], out = new Set()
  const visit = (i, k) => { if (i < 0 || k < 0 || i >= N || k >= N || seen[k * N + i]) return; seen[k * N + i] = 1; if (free(list, w.x + (i - half) * C, w.z + (k - half) * C)) todo.push([i, k]) }
  for (let k = 0; k < 72; k++) visit(half + Math.round(Math.cos(k / 72 * 2 * Math.PI) * 18), half + Math.round(Math.sin(k / 72 * 2 * Math.PI) * 18))
  while (todo.length) {
    const [i, k] = todo.pop(), x = (i - half) * C, z = (k - half) * C
    if (Math.hypot(x, z) > 11.6) { out.add(Math.round((((Math.atan2(x, -z) - g0) / (2 * Math.PI)) % 1 + 1) % 1 * 16) % 16); continue }
    visit(i + 1, k); visit(i - 1, k); visit(i, k + 1); visit(i, k - 1)
  }
  return [...out].sort((a, b) => a - b).join()
}
const strongholds = sites.filter((w) => w.kind === 'stronghold')
const wall = () => strongholds.filter((w) => openings(w) !== '0,5,11').map((w) => `${w.id} opens ${openings(w)}`)
const ring = () => sites.filter((w) => crowded(w)).map((w) => `${w.id} ${crowded(w)}/72`)

assert(strongholds.length >= 5 && sites.length > strongholds.length, 'no sites to check')
assert.deepEqual(wall(), [], 'the wall opens somewhere else than the gate and the breaches')
assert.deepEqual(ring(), [], 'no room on the foes\' ring')

// mutants: shorter wall stretches, and a supply heap grown over the ring
const broken = (name, rows, check) => { const was = SHAPES[name]; SHAPES[name] = rows; const n = check().length; SHAPES[name] = was; assert(n > 0, 'mutant not caught: ' + name); return n }
const a = broken('Palisade', SHAPES.Palisade.map((q) => [q[0], q[1], 1.7, ...q.slice(3)]), wall)
const b = broken('Supplies', [...SHAPES.Supplies, [0, 0, 3, 3, 0, -0.3, 1, 0]], ring)
// the heap's flat crate carries feet: a low deck where it is drawn
const crate = () => S.deckAt(solidsOf([{ name: 'Supplies', x: 0, z: 0, yaw: 0, size: 1 }]), -0.78, -0.62, 0)
assert.equal(crate(), 0.36, 'the flat crate of the supply heap carries nobody')
const heap = SHAPES.Supplies
SHAPES.Supplies = heap.filter((q) => q[1] !== -0.62)
assert.notEqual(crate(), 0.36, 'mutant not caught: heap without its flat crate')
SHAPES.Supplies = heap

// the drawn meshes, also with the ground 0.3 and 0.5 m under them: camp props stand upright on raw slopes
const fit = require('./shape-fit.cjs')
fit.boot().then((g) => {
  const log = console.log, quiet = (name) => { console.log = () => {}; const bad = fit.run(g, [name]); console.log = log; return bad }
  // not Conuco: a listed exception of shape-fit (walked up from below, its soil counts as walked into)
  assert.deepEqual(Object.keys(g.lib.WILD_SHAPES).filter((n) => n !== 'Conuco' && quiet(n)), [], 'drawn stone, stakes or canvas reach into a body on a slope (node tools/shape-fit.cjs <name> -v)')
  const den = g.lib.SHAPES.Den
  g.lib.SHAPES.Den = den.filter((q) => q[6] > 0) // without the parts that hold a body only downhill
  assert(quiet('Den') > 0, 'mutant not caught: Den without its feet')
  g.lib.SHAPES.Den = den
  // each uphill repair taken out again
  for (const [name, gone] of [['Den', (q) => q[5] === 1.25], ['Watchtower', (q) => q[5] === 1.75], ['Strongbox', (q) => q[6] === 0.74]]) {
    const was = g.lib.SHAPES[name]
    g.lib.SHAPES[name] = was.filter((q) => !gone(q))
    assert(g.lib.SHAPES[name].length < was.length && quiet(name) > 0, 'mutant not caught: ' + name)
    g.lib.SHAPES[name] = was
  }
  console.log(`wild solids ok: ${strongholds.length} walls open at the gate and the two breaches, ${sites.length} rings free; mutants caught (${a} walls, ${b} rings)`)
}).catch((e) => { console.error(e.message || e); process.exit(1) })

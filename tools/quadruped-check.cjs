// The animal rig on a synthetic bone chain and on the real fauna skeletons: planted paws hold still, never sink, no NaN.
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file)
const T = require('three')
const { bindQuadruped, animateQuadruped, sole } = require('../src/game/quadruped.ts')

// bones given as name: [parent, x, y, z] in model space, forward -Z, legs upright
function chain(spec) {
  const root = new T.Group(), made = {}, at = {}
  for (const [name, [parent, x, y, z]] of Object.entries(spec)) {
    const b = new T.Bone(), p = parent ? at[parent] : [0, 0, 0]
    b.name = name; b.position.set(x - p[0], y - p[1], z - p[2])
    at[name] = [x, y, z]; made[name] = b
    ;(parent ? made[parent] : root).add(b)
  }
  return root
}
function synthetic(hip, len, w) {
  const spec = { hips: [null, 0, hip, len], spine: ['hips', 0, hip, len * 0.3], chest: ['spine', 0, hip, -len * 0.3], neck: ['chest', 0, hip * 1.05, -len], head: ['neck', 0, hip * 1.25, -len * 1.45],
    earL: ['head', -0.04, hip * 1.45, -len * 1.5], earR: ['head', 0.04, hip * 1.45, -len * 1.5], tail0: ['hips', 0, hip * 1.1, len * 1.3], tail1: ['tail0', 0, hip * 1.5, len * 1.7], tail2: ['tail1', 0, hip * 1.9, len * 1.9] }
  for (const [id, x, z, top, parent] of [['FL', -w, -len * 0.7, 0.9, 'chest'], ['FR', w, -len * 0.7, 0.9, 'chest'], ['HL', -w, len * 0.8, 0.95, 'hips'], ['HR', w, len * 0.8, 0.95, 'hips']]) {
    spec[id + 'u'] = [parent, x, hip * top, z]; spec[id + 'l'] = [id + 'u', x, hip * 0.5, z]; spec[id + 'f'] = [id + 'l', x, hip * 0.17, z]
  }
  return chain(spec)
}
// the skeleton of a shipped model, rebuilt from the GLB's node tree
function shipped(name) {
  const b = fs.readFileSync(path.join(__dirname, '../public/fauna', name + '.glb')), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString())
  const nodes = j.nodes.map((n) => {
    const o = new T.Object3D()
    o.name = n.name
    if (n.translation) o.position.fromArray(n.translation)
    if (n.rotation) o.quaternion.fromArray(n.rotation)
    if (n.scale) o.scale.fromArray(n.scale)
    return o
  })
  j.nodes.forEach((n, i) => n.children?.forEach((c) => nodes[i].add(nodes[c])))
  const root = new T.Group()
  for (const i of j.scenes[j.scene || 0].nodes) root.add(nodes[i])
  return root
}

const P = new T.Vector3()
function walk(label, root, species, speed, slope = 0) {
  const floor = (x, z) => -z * slope
  const q = bindQuadruped(root, species, floor), dt = 1 / 60
  let t = 0, worst = 0, low = 1e9
  const last = [null, null, null, null]
  // yaw 0 runs towards -Z
  for (let f = 0; f < 360; f++) {
    t += dt
    root.position.set(0, floor(0, -speed * t), -speed * t)
    animateQuadruped(q, dt, t, { speed, turn: 0 })
    root.updateMatrixWorld(true)
    for (let i = 0; i < 4; i++) {
      sole(q, i, P)
      assert.ok(Number.isFinite(P.x + P.y + P.z), `${label}: NaN at ${speed} m/s`)
      if (f < 90) continue
      low = Math.min(low, P.y - floor(P.x, P.z))
      if (q.legs[i].swing) { last[i] = null; continue }
      last[i] ??= P.clone()
      worst = Math.max(worst, last[i].distanceTo(P))
    }
  }
  assert.ok(worst < 0.03, `${label} ${speed} m/s slope ${slope}: a planted paw drifts ${(worst * 100).toFixed(1)} cm`)
  assert.ok(low >= -0.01 - Math.abs(slope) * 0.02, `${label} ${speed} m/s: a paw sinks to ${low.toFixed(3)} m`)
  return `${label} ${speed}: drift ${(worst * 100).toFixed(2)} cm, low ${(low * 100).toFixed(1)} cm`
}

const lines = []
for (const speed of [0.2, 0.8, 2, 4.4]) {
  lines.push(walk('synthetic coati', synthetic(0.3, 0.17, 0.085), 'coati', speed))
  lines.push(walk('synthetic tapir', synthetic(0.68, 0.45, 0.2), 'tapir', speed))
  for (const n of ['coati', 'tapir']) lines.push(walk(n, shipped(n), n, speed))
}
// the tapir at its top speed: paws still hold, and the barrel stays up off the ground through the whole stride
lines.push(walk('tapir', shipped('tapir'), 'tapir', 5.6))
{
  const root = shipped('tapir'), q = bindQuadruped(root, 'tapir', () => 0)
  root.updateMatrixWorld(true)
  const stand = q.hips.o.getWorldPosition(P).y
  let low = 9
  for (let f = 0; f < 240; f++) {
    root.position.set(0, 0, -5.6 * f / 60)
    animateQuadruped(q, 1 / 60, f / 60, { speed: 5.6, turn: 0, flee: true })
    root.updateMatrixWorld(true)
    if (f > 90) low = Math.min(low, q.hips.o.getWorldPosition(P).y)
  }
  assert.ok(low > stand * 0.84, `tapir gallop drags its belly: hips at ${low.toFixed(2)} m, standing ${stand.toFixed(2)}`)
}
for (const speed of [0.35, 1.2, 3.2]) lines.push(walk('iguana', shipped('iguana'), 'iguana', speed))
lines.push(walk('coati uphill', shipped('coati'), 'coati', 0.8, 0.3))

// every act, the hop, the slide and a teleport stay finite
for (const n of ['coati', 'tapir', 'iguana']) {
  const root = shipped(n), q = bindQuadruped(root, n)
  let t = 0
  for (const g of [{ graze: true }, { lie: true }, { alert: true, look: 1 }, { act: 'rear' }, { act: 'scratch' }, { act: 'shake' }, { act: 'bob' }, { act: 'sniff' }, { hop: 0.5 }, { skid: true, speed: 2 }, { speed: 3, turn: 4, flee: true }, {}])
    for (let f = 0; f < 60; f++) {
      t += 1 / 60
      animateQuadruped(q, 1 / 60, t, { speed: 0, turn: 0, k: (f + 0.5) / 60, ...g })
      root.updateMatrixWorld(true)
      root.traverse((o) => assert.ok(o.matrixWorld.elements.every(Number.isFinite), `${n}: NaN in ${o.name} during ${JSON.stringify(g)}`))
      for (let i = 0; i < 4; i++) assert.ok(sole(q, i, P).y > -0.03, `${n}: paw ${i} at ${P.y.toFixed(3)} during ${JSON.stringify(g)}`)
    }
}
// on a 40 degree slope, up and down, a standing foot is on the ground: the body comes down until every leg reaches
for (const n of ['coati', 'tapir']) for (const way of [1, -1]) {
  const floor = (x, z) => -z * way * 0.839, q = bindQuadruped(shipped(n), n, floor)
  let worst = 0
  for (let f = 0; f < 480; f++) {
    q.root.position.set(0, floor(0, -f / 60), -f / 60)
    animateQuadruped(q, 1 / 60, f / 60, { speed: 1, turn: 0 })
    q.root.updateMatrixWorld(true)
    if (f > 120) q.legs.forEach((l, i) => { if (!l.swing) { sole(q, i, P); worst = Math.max(worst, Math.abs(P.y - floor(P.x, P.z))) } })
  }
  assert.ok(worst < 0.06, `${n}: a foot ${(worst * 100).toFixed(0)} cm off a slope`)
}
// a grown or shrinking animal keeps its tail: the lengths once compounded the scale every frame and knotted it
for (const scale of [0.5, 1.3]) {
  const root = shipped('coati'), q = bindQuadruped(root, 'coati', () => 0), length = () => q.tail[q.tail.length - 1].o.getWorldPosition(P).distanceTo(q.tail[0].o.getWorldPosition(new T.Vector3()))
  root.updateMatrixWorld(true)
  const built = length()
  root.scale.setScalar(scale)
  for (let f = 1; f < 240; f++) { animateQuadruped(q, 1 / 60, f / 60, { speed: 0, turn: 0 }); root.updateMatrixWorld(true) }
  assert.ok(length() > built * scale * 0.7 && length() < built * scale * 1.3, `tail at scale ${scale}: ${length().toFixed(2)} m, built ${(built * scale).toFixed(2)}`)
}
if (process.argv.includes('-v')) console.log(lines.join('\n'))
console.log('quadruped-check ok')

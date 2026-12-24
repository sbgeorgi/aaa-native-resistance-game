// The frame savings give the same answers as the slow way: barrier cells, the one matrix walk, the shader gate. No WebGL.
const fs = require('node:fs'), ts = require('typescript')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const T = require('three')
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { rand } = require('../src/game/world.ts')
let fail = 0
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++ }

// ---- barrier cells against brute force, on a world far denser than any island
{
  const input = { keys: new Set(), press: new Set(), release: new Set(), reset() {}, clean() {} }
  const s = new Simulation(fieldJourney('duel', 'Balanced'), input, () => {}, 'duel'), rng = rand(31)
  s.y = 0
  const wall = (x = rng() * 160 - 80, z = rng() * 160 - 80) => ({ x, z, r: rng() < 0.02 ? 4 + rng() * 6 : 0.3 + rng() * 1.2, h: rng() < 0.1 ? 0 : 99 })
  const spots = Array.from({ length: 3000 }, () => ({ x: rng() * 160 - 80, z: rng() * 160 - 80 }))
  const differ = () => spots.reduce((n, p) => {
    const fast = { ...p }, slow = { ...p }
    s.confine(fast, false)
    s.around = () => s.barriers
    s.confine(slow, false)
    delete s.around
    return n + (fast.x !== slow.x || fast.z !== slow.z ? 1 : 0)
  }, 0)
  s.barriers = Array.from({ length: 5000 }, () => wall())
  let n = differ()
  ok(n === 0, `5000 barriers, 3000 spots: ${n} differ`)
  // one tick takes some away and adds as many: the length does not say it
  for (let round = 0; round < 3; round++) {
    const length = s.barriers.length
    for (let i = 0; i < 300; i++) s.barriers.splice(Math.floor(rng() * s.barriers.length), 1)
    for (let i = 0; i < 300; i++) s.barriers.push(wall(spots[i * 7 + round].x + 0.2, spots[i * 7 + round].z))
    n = differ()
    ok(n === 0 && s.barriers.length === length, `300 removed and 300 added at once: ${n} differ`)
  }
  s.barriers.splice(0, 200, ...spots.slice(0, 200).map((p) => wall(p.x, p.z + 0.2)))
  n = differ()
  ok(n === 0, `200 swapped in one splice: ${n} differ`)
  const shared = s.barriers
  s.barriers = [wall(spots[0].x, spots[0].z)]
  n = differ()
  s.barriers = shared
  ok(n + differ() === 0, 'another island and back again')
}

// ---- the matrix walk
{
  const { walkShown } = require('../src/game/scene-walk.ts')
  const truth = (o) => { const m = new T.Matrix4().compose(o.position, o.quaternion, o.scale); return o.parent ? truth(o.parent).multiply(m) : m }
  const right = (o) => truth(o).elements.every((v, i) => Math.abs(v - o.matrixWorld.elements[i]) < 1e-6)
  const scene = new T.Scene(), a = new T.Group(), b = new T.Group(), c = new T.Mesh(), other = new T.Group(), pool = new T.Group(), kept = new T.Mesh()
  scene.add(a, other, pool); a.add(b); b.add(c); pool.add(kept)
  a.position.x = 1; b.position.y = 2; c.position.z = 3; other.position.x = -5
  walkShown(scene)
  ok(right(c), 'first walk')
  a.position.x = 4; a.rotation.y = 1
  walkShown(scene)
  ok(right(b) && right(c), 'a moved parent takes its children')
  other.add(b)
  walkShown(scene)
  ok(right(c), 'a new parent')
  pool.visible = false; pool.position.x = 7; kept.position.y = 1
  walkShown(scene)
  ok(!right(kept), 'what is hidden waits')
  pool.visible = true
  walkShown(scene)
  ok(right(kept), 'and is caught up when shown')
  pool.visible = false; kept.position.y = 9
  scene.updateMatrixWorld(true)
  ok(right(kept), "somebody else's walk reaches hidden things")
  pool.visible = true
  walkShown(scene)
  c.position.z = 8
  c.getWorldPosition(new T.Vector3())
  c.position.z = 3
  walkShown(scene)
  ok(right(c), 'measured in one pose and put back before the walk')
  const hip = new T.Bone(), knee = new T.Bone(), toe = new T.Bone()
  scene.add(hip); hip.add(knee); knee.add(toe)
  walkShown(scene)
  ok(!knee.visible && !hip.visible, 'joints holding nothing are left out of the draw search')
  hip.position.x = 2
  walkShown(scene)
  ok(right(toe), 'and still move')
  toe.add(new T.Mesh())
  ok(toe.visible && knee.visible && hip.visible, 'hanging something on one opens the way again')
}

// ---- the shader gate, on a stand-in renderer
{
  const { drawGate } = require('../src/game/draw-gate.ts')
  const rig = (extension) => {
    const scene = new T.Scene(), eye = new T.PerspectiveCamera(), built = new Set(), out = []
    const gl = {
      info: { programs: [] },
      extensions: { has: () => extension },
      renderBufferDirect(camera, sc, geometry, material, object) {
        const key = material.uuid + material.side + (material.userData.v ?? 0)
        material.userData.made ??= new Map()
        let p = material.userData.made.get(key)
        if (!p) { p = { isReady: () => built.has(key), getUniforms: () => ({}) }; material.userData.made.set(key, p); gl.info.programs.push(p) }
        p.getUniforms()
        out.push(object)
      },
    }
    const gate = drawGate(gl, scene, () => eye)
    const drew = (object, material, camera = eye) => { const n = out.length; gl.renderBufferDirect(camera, scene, null, material, object, null); return out.length > n }
    const finish = (material) => built.add(material.uuid + material.side + (material.userData.v ?? 0))
    return { gate, drew, finish }
  }
  const { gate, drew, finish } = rig(true), thing = new T.Mesh(), m = new T.MeshBasicMaterial(), late = new T.MeshBasicMaterial()
  ok(drew(thing, m), 'a loading picture waits for its shader')
  gate(true)
  m.userData.v = 1
  ok(drew(thing, m), 'what is on screen never blinks')
  const fresh = new T.Mesh()
  ok(!drew(fresh, late) && !drew(fresh, late), 'a new thing joins only when its shader is built')
  finish(late)
  ok(drew(fresh, late), 'and then it does')
  late.side = T.BackSide
  ok(!drew(fresh, late), 'another side of a material is another shader')
  late.side = T.FrontSide
  ok(drew(fresh, late), 'the side already seen stays')
  gate(false)
  ok(drew(new T.Mesh(), new T.MeshBasicMaterial()), 'a paused picture is drawn whole')
  const none = rig(false)
  none.gate(true)
  ok(none.drew(new T.Mesh(), new T.MeshBasicMaterial()), 'without the parallel compile extension nothing is held back')

  const reef = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial(), 2), mirror = new T.PerspectiveCamera()
  reef.setMatrixAt(0, new T.Matrix4().setPosition(0, -3, 0)); reef.setMatrixAt(1, new T.Matrix4().setPosition(0, 4, 0))
  reef.count = 1
  ok(drew(reef, reef.material) && !drew(reef, reef.material, mirror), 'a reef under water stays out of the mirror')
  reef.count = 2
  ok(drew(reef, reef.material, mirror), 'until more of it stands above water')
}
process.exit(fail ? 1 : 0)

// The frame savings give the same answers as the slow way: barrier cells, the one matrix walk, the shader gate, mirror turns, shadows every frame. No WebGL.
const fs = require('node:fs'), ts = require('typescript')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8').replace('import.meta.url', "'file:'"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const T = require('three')
const { fieldJourney } = require('../src/game/field.ts')
const { changes } = require('../src/game/solids.ts')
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
    changes.n++
    n = differ()
    ok(n === 0 && s.barriers.length === length, `300 removed and 300 added at once: ${n} differ`)
  }
  s.barriers.splice(0, 200, ...spots.slice(0, 200).map((p) => wall(p.x, p.z + 0.2)))
  changes.n++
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
  // both parents have been worked out as often, so the count alone does not say the parent changed
  const here = new T.Group(), there = new T.Group(), moved = new T.Object3D()
  here.position.x = 1; there.position.x = 5; here.add(moved); scene.add(here, there)
  walkShown(scene)
  there.add(moved)
  walkShown(scene)
  ok(moved.matrixWorld.elements[12] === 5, 'a new parent as old as the last')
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
  reef.count = 1
  for (let i = 0; i < 6; i++) { reef.instanceMatrix.needsUpdate = true; drew(reef, reef.material, mirror) }
  ok(drew(reef, reef.material, mirror), 'instances that keep moving are always drawn')

  const seen = []
  const gl = { info: { programs: [] }, extensions: { has: () => true }, renderBufferDirect: (c, s, g, material) => seen.push(material) }
  drawGate(gl, {}, () => null)
  const depth = new T.MeshDepthMaterial(), skin = () => new T.SkinnedMesh(new T.BoxGeometry(), depth)
  for (const o of [new T.Mesh(), skin(), skin()]) gl.renderBufferDirect(null, null, null, depth, o, null)
  ok(seen[0] === depth && seen[1] !== depth && seen[1] === seen[2], 'the shadow pass has one depth material per kind of object')
}
// ---- the sea's mirror and the shadows' turns: the real sea and the real renderFrame on stand-in renderers
{
  const Module = require('node:module'), load = Module._load
  Module._load = function (name, ...rest) { return name.startsWith('@/') ? {} : load.call(this, name, ...rest) }
  const { makeOcean } = require('../src/game/sea.ts'), { Engine } = require('../src/game/engine.ts')
  Module._load = load

  const textures = new Proxy({}, { get: () => new T.Texture() })
  const [surface, sky, reflect] = makeOcean(textures, new T.Texture(), { value: 0 }, [], { value: new T.Vector4() }, { value: new T.Color() }, { value: 0 }, { uniforms: () => ({}) })
  let visible = true
  const context = { QUERY_RESULT_AVAILABLE: 'ready', QUERY_RESULT: 'result', createQuery: () => ({}), beginQuery() {}, endQuery() {}, getQueryParameter: (q, what) => what === 'ready' || visible }
  globalThis.WebGL2RenderingContext = { ANY_SAMPLES_PASSED_CONSERVATIVE: 'any' }
  const { uSprite, uSmoke } = require('../src/game/upscale.ts')
  let draws = 0, sized
  const gl = {
    getContext: () => context, getRenderTarget: () => null, setRenderTarget() {}, getClearColor() {}, setClearColor() {}, getClearAlpha: () => 1,
    domElement: { height: 2160 }, clear() {}, render: () => { draws++; sized = [uSprite.value, uSmoke.value] }, autoClear: true, xr: { enabled: false }, shadowMap: { autoUpdate: true, needsUpdate: false },
    state: { buffers: { depth: { setMask() {} } }, viewport() {} },
  }
  const eye = new T.PerspectiveCamera(), scene = new T.Scene()
  eye.position.y = 5; eye.updateMatrixWorld()
  const frame = (fresh) => { const drew = reflect(gl, scene, eye, true, fresh); surface.onBeforeRender(gl, scene, eye); surface.onAfterRender(gl); return drew }
  const run = (n) => Array.from({ length: n }, () => frame()).filter(Boolean).length
  ok(run(20) === 10, 'the sea in view: its mirror every second frame')
  visible = false; run(2)
  const unseen = run(64)
  ok(unseen > 0 && unseen <= 8, `no sea in view: ${unseen} mirrors in 64 frames`)
  ok(frame(true) && frame(true), 'a paused resize redraws it all the same')
  visible = true; run(2)
  ok(run(20) === 10, 'and it comes back with the sea')
  uSprite.value = 0.5; uSmoke.value = 2; frame(true)
  ok(sized[0] === 1024 / 2160 && sized[1] === 1024 / 1080 && uSprite.value === 0.5 && uSmoke.value === 2, 'smoke and sparks are sized for the mirror in it, and for the picture after it')
  uSprite.value = uSmoke.value = 1

  // an old "not seen" must not outlive the view it was asked from
  let answering = true
  context.getQueryParameter = (q, what) => what === 'ready' ? answering : visible
  const hidden = () => { eye.position.set(0, 5, 0); eye.rotation.set(0, 0, 0); eye.updateMatrixWorld(); answering = true; visible = false; run(4); answering = false; visible = true }
  hidden(); eye.position.x = 10; eye.updateMatrixWorld()
  let n = run(20)
  ok(n === 10, `the camera cuts away before the card answers: ${n} mirrors in 20 frames`)
  hidden(); eye.rotation.y = 0.5; eye.updateMatrixWorld()
  n = run(20)
  ok(n === 10, `the camera turns: ${n} of 20`)
  hidden(); reflect(gl, scene, eye, false)
  n = run(20)
  ok(n === 10, `after a dive or a temple: ${n} of 20`)

  // shadows: how often each pass draws them over 40 frames, with the mirror every second frame
  const drive = (ticking, auto = true) => {
    const count = { mirror: 0, main: 0 }, map = { autoUpdate: auto, needsUpdate: false }
    const pass = (name) => { if (map.autoUpdate || map.needsUpdate) { count[name]++; map.needsUpdate = false } }
    let turn = false
    const self = Object.assign(Object.create(Engine.prototype), {
      sim: { settings: {}, j: { mission: 0, x: 0, z: 0 }, combat: { mobs: [], impact: 0 }, y: 0, swimming: false, floor: () => 0 },
      gl: { info: { reset() {}, autoReset: true, render: {} }, shadowMap: map, render: () => pass('main'), getPixelRatio: () => 1, getContext: () => ({ getExtension: () => null }) },
      scene: new T.Scene(), eye, underwaterBlend: 0,
      terrain: { sky: { visible: true }, reflect: () => (turn = !turn) && (pass('mirror'), true) },
    })
    for (let i = 0; i < 40; i++) { map.autoUpdate = auto; self.renderFrame(ticking) }
    return `${count.mirror}+${count.main}`
  }
  let got = drive(true)
  ok(got === '0+40', `in play the shadows are drawn once every frame, never twice: ${got}`)
  got = drive(false)
  ok(got === '20+40', `a loading or paused picture is drawn as before: ${got}`)
  got = drive(true, false)
  ok(got === '0+0', `no shadows where the light has none: ${got}`)
}
process.exit(fail ? 1 : 0)

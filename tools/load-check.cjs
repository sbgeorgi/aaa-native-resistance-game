// The start: grids from workers are the main thread's own, a silent or broken worker costs nothing, one compact rule, one asset
// load at a time, and settling ends after three complete frames. No WebGL.
const fs = require('node:fs'), ts = require('typescript')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8').replace('import.meta.url', "'file:'"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
let fail = 0
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++ }
const fresh = (...names) => {
  for (const k of Object.keys(require.cache)) if (/[\\/]src[\\/]game[\\/]/.test(k)) delete require.cache[k]
  return names.map((n) => require('../src/game/' + n + '.ts'))
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 8 }, configurable: true, writable: true })

async function main() {
  // what the main thread works out, and what the real worker file posts
  const [world] = fresh('world')
  const main = world.islands.map((a) => world.groundGrid(a))
  const posted = new Map()
  globalThis.self = { postMessage: (m) => posted.set(m.id, m) }
  fresh('grid.worker')
  self.onmessage({ data: world.islands.map((a) => a.id) })
  const same = (a, b) => a.w === b.w && a.rx === b.rx && a.rz === b.rz && Buffer.from(a.heights.buffer).equals(Buffer.from(b.heights.buffer))
  ok(posted.size === main.length && world.islands.every((a, i) => same(posted.get(a.id), main[i])), `the worker posts all ${main.length} islands, one at a time, bit for bit`)

  // `each` decides what a fake worker does with the islands it was given
  const run = async (each, quiet = 150) => {
    const [w, load] = fresh('world', 'grid-load'), made = []
    const t0 = Date.now()
    await load.loadGrids(() => {
      const fake = { terminated: false, terminate() { this.terminated = true }, postMessage(ids) { each(fake, ids) } }
      made.push(fake)
      return fake
    }, quiet)
    const ms = Date.now() - t0
    const primed = w.islands.filter((a) => w.groundGrid(a).heights === posted.get(a.id).heights).length
    const right = w.islands.every((a, i) => same(w.groundGrid(a), main[i]))
    return { primed, right, made, ms }
  }
  const send = (fake, id) => { if (!fake.terminated) fake.onmessage({ data: posted.get(id) }) }

  let r = await run((f, ids) => ids.forEach((id) => send(f, id)), 5000)
  ok(r.primed === main.length && r.right && r.made.every((f) => f.terminated) && r.ms < 4000, `${r.made.length} workers deliver ${r.primed} islands and end`)
  r = await run(async (f, ids) => { for (const id of ids) { await sleep(600); send(f, id) } }, 1000)
  ok(r.primed === main.length && r.ms > 1000, `a slow worker is not given up while it keeps posting (${r.ms} ms, limit 1000 of silence)`)
  r = await run((f, ids) => send(f, ids[0]))
  ok(r.primed === r.made.length && r.right && r.made.every((f) => f.terminated), `silent after one island each: given up, the rest worked out here (${r.primed} primed)`)
  for (const kind of ['onerror', 'onmessageerror']) {
    r = await run((f) => queueMicrotask(() => f[kind]?.({})), 5000)
    ok(r.primed === 0 && r.right && r.ms < 1000, `${kind}: main thread, at once`)
  }
  const [w2, l2] = fresh('world', 'grid-load')
  await l2.loadGrids(() => { throw new Error('no workers') })
  ok(same(w2.groundGrid(w2.islands[0]), main[0]), 'no workers at all: main thread')

  const [gate] = fresh('draw-gate')
  const frames = [false, true, true, false, true, true, true, true]
  let n = 0
  await gate.settle(() => frames[n++], () => true, 5000, () => sleep(1))
  ok(n === 7, `settling ends on the third complete frame in a row (${n} frames)`)
  n = 0
  const t0 = Date.now()
  await gate.settle(() => (n++, false), () => true, 500, () => sleep(5))
  ok(n > 1 && Date.now() - t0 < 3000, 'never complete: the time limit ends it')
  n = 0
  await gate.settle(() => (n++, true), () => false, 60, () => sleep(1))
  ok(n === 0, 'abandoned load: nothing is drawn')
  globalThis.requestAnimationFrame = () => 0 // a hidden tab: asked, never answered
  n = 0
  await gate.settle(() => (n++, true), () => true, 5000)
  ok(n === 3, 'a hidden tab settles too')

  // the gate says how many draws it left out
  let built = false
  const programs = [], gl = { info: { programs }, extensions: { has: () => true }, renderBufferDirect: () => programs[0].getUniforms() }
  const arm = gate.drawGate(gl, {}, () => null)
  programs.push({ isReady: () => built, getUniforms: () => ({}) })
  const draw = () => gl.renderBufferDirect(null, null, {}, { side: 0 }, {})
  arm(true); draw(); draw()
  const left = arm(true)
  built = true; draw()
  ok(left === 2 && arm(false) === 0, `two draws waiting on a shader are counted (${left}), none once it is built`)

  // one compact rule: the query overrides, ui-renderer hands out the same function
  let narrow = false
  globalThis.location = { search: '' }
  globalThis.matchMedia = () => ({ matches: narrow })
  globalThis.document = { createElement: () => ({ getContext: () => null }) }
  const [c, ui] = fresh('compact', 'ui-renderer')
  const at = (search, tight) => { location.search = search; narrow = tight; return c.isCompactDevice() }
  ok(!at('', false) && at('', true) && !at('?gfx=full', true) && at('?gfx=light', false), 'compact follows the screen unless the query says')
  ok(ui.isCompactDevice === c.isCompactDevice, 'the previews use the same rule')
  for (const f of ['engine', 'shared-world']) ok(!/swiftshader/.test(fs.readFileSync(`src/game/${f}.ts`, 'utf8').replace(/^.*gpuRenderer\s*=.*$/gm, '')), `${f}.ts has no rule of its own`)

  // the click joins the load the title screen started
  const { GLTFLoader } = require('three/addons/loaders/GLTFLoader.js'), T = require('three')
  let fetched = 0
  const never = () => (fetched++, new Promise(() => {}))
  GLTFLoader.prototype.loadAsync = never
  T.TextureLoader.prototype.loadAsync = never
  T.ImageLoader.prototype.loadAsync = never
  T.FileLoader.prototype.loadAsync = never
  const [assets] = fresh('assets')
  const first = assets.loadAssets(() => {}, false), one = fetched
  const second = assets.loadAssets(() => {}, false)
  ok(one > 0 && first === second && fetched === one, `asked twice, fetched once (${one} files)`)
  ok(assets.loadAssets(() => {}, true) !== first && fetched > one, 'the other quality is its own load')

  // the engine's constructor asks for files before ready() runs: they are waited for all the same
  const Module = require('node:module'), real = Module._load
  Module._load = function (name, ...rest) { return name.startsWith('@/') ? {} : real.call(this, name, ...rest) }
  const [{ Engine }] = fresh('engine')
  Module._load = real
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 1)
  T.DefaultLoadingManager.itemStart('late.glb')
  let drawn = 0
  const starter = Object.assign(Object.create(Engine.prototype), {
    gl: { info: { programs: [] }, getContext: () => ({ isContextLost: () => false }) },
    renderFrame() { if (++drawn === 10) T.DefaultLoadingManager.itemEnd('late.glb') }, gate: () => 0, display() {}, tick() {},
  })
  await starter.ready({ aborted: false })
  ok(drawn > 12 && drawn < 20, `a file asked for before ready() is waited for, then the start goes on (${drawn} frames)`)
  const dropped = Object.assign(Object.create(Engine.prototype), { gl: { info: { programs: [] }, getContext: () => ({ isContextLost: () => true }) }, renderFrame() {}, gate: () => 0, display() {}, tick() {} })
  await dropped.ready({ aborted: false })
  ok(starter.live === true && !dropped.live, 'a graphics context lost while loading does not start the game')

  // rules that need a browser to run: held by their text
  const text = (f) => fs.readFileSync(require('node:path').join(__dirname, '../src', f), 'utf8')
  const engine = text('game/engine.ts'), page = text('app/campaign/page.tsx')
  ok(engine.includes('this.renderFrame(false, true, true)'), 'settle frames do not wait for shaders')
  ok(/await grids\b/.test(engine), 'the engine waits for the grids')
  ok(/useLayoutEffect\(\(\) => \{/.test(page), 'settings are applied before the first click')
  ok(page.includes('setTimeout(load, 300)'), 'loading starts at the title')
  ok(engine.includes('this.live && !this.sim.paused') && engine.includes('this.live = true'), 'keys are dead behind the loading screen')

  console.log(fail ? `${fail} failed` : 'load check passed')
  process.exit(fail ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })

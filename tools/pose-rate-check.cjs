// Who is posed how often (pose-rate.ts): coming into view or near is posed at once, no gap is longer than Actor.pose() can take, the slowed
// people share the frames out, and a walker posed at the slowest rate still reads its own speed. node tools/pose-rate-check.cjs
const path = require('node:path'), fs = require('node:fs'), assert = require('node:assert/strict'), { buildSync } = require('esbuild')
const load = (file) => {
  const out = buildSync({ entryPoints: [path.join(__dirname, '../src/game', file)], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three', 'three/*'], logLevel: 'error' })
  const mod = { exports: {} }
  Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}
const { poseHold, poseDue, NEAR, FAR, LONGEST } = load('pose-rate.ts')
const { Actor } = load('actor.ts')
const T = require('three')

const seen = [1, NEAR - 0.1, NEAR, FAR - 0.1, FAR, 200].map((d) => poseHold(true, d)), unseen = [1, NEAR, 200].map((d) => poseHold(false, d))
assert.equal(poseHold(true, NEAR - 0.1), 0, 'whoever is near and in view is posed every frame')
assert.ok(Math.max(...seen) < Math.min(...unseen), 'so coming into view always shortens the hold')
assert.ok(Math.max(...unseen) < LONGEST && LONGEST < 0.08, 'and no hold passes what pose() can step')

// one actor's life as actors.ts runs it: the frames it is posed in
function frames(dt, n, turnOf, look) {
  const posed = []
  let lag = 0, was = 0
  for (let f = 0; f < n; f++) {
    const [view, away] = look(f), hold = poseHold(view, away)
    lag += typeof dt === 'function' ? dt(f) : dt
    if (poseDue(hold, was, lag, typeof dt === 'function' ? dt(f) : dt, f + turnOf)) posed.push({ f, lag }), (lag = 0)
    was = hold
  }
  return posed
}
for (const fps of [30, 50, 60, 144]) {
  const dt = 1 / fps
  for (let turn = 0; turn < 12; turn++) {
    for (const [view, away] of [[true, 5], [true, 30], [true, 60], [false, 5], [false, 60]]) {
      const p = frames(dt, fps * 4, turn, () => [view, away])
      assert.ok(Math.max(...p.map((x) => x.lag)) <= 0.08, `${fps} fps, ${view} ${away}: never more than 0.08 s between poses`)
      if (view && away < NEAR) assert.equal(p.length, fps * 4, 'near: every frame')
      else if (!view) assert.ok(p.length / 4 <= fps / 2 + 1 && p.length / 4 >= 12, `${fps} fps unseen: ${p.length / 4} poses a second`)
    }
    // comes into view, or near, in frame 100 + turn: posed in that very frame
    for (const [from, to] of [[[false, 30], [true, 30]], [[false, 60], [true, 60]], [[false, 5], [true, 5]], [[true, 60], [true, 30]], [[true, 30], [true, 10]]]) {
      const at = 100 + turn
      assert.ok(frames(dt, at + 2, turn, (f) => (f < at ? from : to)).some((x) => x.f === at), `${fps} fps: ${from} to ${to} is posed at once`)
    }
  }
}
// frame times that jump between 144 and 30 fps move the turns about: the longest gap still holds, within one slow frame
for (let turn = 0; turn < 12; turn++) {
  const p = frames((f) => (f % 2 ? 1 / 30 : 1 / 144), 600, turn, () => [false, 60])
  const gap = Math.max(...p.map((x) => x.lag))
  assert.ok(gap <= LONGEST + 1 / 30, `uneven frames, turn ${turn}: ${gap} s without a pose`)
}
// thirty unseen people do not all pose in the same frame
const load30 = new Array(120).fill(0)
for (let turn = 0; turn < 30; turn++) for (const x of frames(1 / 60, 120, turn, () => [false, 40])) load30[x.f]++
assert.ok(Math.max(...load30.slice(8)) <= 10, `they share the frames out: ${Math.max(...load30.slice(8))} of 30 in the busiest`)
// long and uneven frames, and a paused clock
assert.ok(frames((f) => (f % 7 ? 1 / 60 : 0.1), 200, 3, () => [false, 40]).filter((x) => x.f % 7 === 0).length > 25, 'a long frame poses everybody')
assert.equal(frames(0, 5, 1, () => [true, 5]).length, 5, 'a stopped clock changes nothing')

// a walker posed at the slowest rate reads the same speed and stands the same as one posed every frame
const model = () => {
  const g = new T.Group(), mk = (name, x, y) => { const m = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.1), new T.MeshStandardMaterial()); m.name = name; m.position.set(x, y, 0); g.add(m) }
  mk('Torso', 0, 0.943); mk('Chest', 0, 1.15); mk('Head', 0, 1.476)
  for (const [s, x] of [['L', -1], ['R', 1]]) { mk('Arm' + s, 0.237 * x, 1.361); mk('Elbow' + s, 0.25 * x, 1.2); mk('Hand' + s, 0.28 * x, 1.055); mk('Leg' + s, 0.095 * x, 0.883); mk('Foot' + s, 0.095 * x, 0.474) }
  return g
}
const walk = (every) => {
  const a = new Actor(model(), new T.Scene(), new T.Texture(), 1)
  a.seed = 1
  for (let f = 1; f <= 240; f++) {
    a.root.position.z = (-1.3 * f) / 60
    if (f % every === 0) a.pose(every / 60, f / 60, 1.3, 0, {})
  }
  return a
}
const full = walk(1), slow = walk(4)
assert.ok(Math.abs(slow.velocity.length() - full.velocity.length()) < 0.05, `speed ${slow.velocity.length()} against ${full.velocity.length()}`)
assert.ok(Math.abs(slow.b.Hips.position.y - full.b.Hips.position.y) < 0.03, 'hips at the same height')

// a body pose() is moving itself may not skip a frame
const a = walk(1)
assert.ok(a.steady, 'walking: the marker moves it')
a.pose(1 / 60, 5, 0, 0, { down: 2 })
assert.ok(!a.steady, 'knocked down')
let t = 5
for (let f = 0; f < 600 && !a.steady; f++) a.pose(1 / 60, (t += 1 / 60), 0, 0, { down: 0 })
assert.ok(a.steady, 'up again and back on its marker')

// and the cast really asks
const actors = fs.readFileSync(path.join(__dirname, '../src/game/actors.ts'), 'utf8')
assert.match(actors, /due = fresh \|\| poseDue\(hold, extra\.hold, extra\.lag, dt, frame \+ extra\.seat\)/, 'actors.ts asks pose-rate.ts')
assert.match(actors, /if \(!due\) return act/, 'and skips the pose when it is not due')
for (const [what, line] of [
  ['who may never wait', 'const full = !camera || !!options.boss || !!options.rowing || !!options.swim || !!options.talking || !!options.down || !!options.stun || !!options.hurt || options.death !== undefined || !act.steady'],
  ['the hold is remembered, so coming into view is due', 'extra.hold = hold'],
  ['the camera is taken', 'if ((camera = eye)) {'],
  ['and its view is what counts', 'sight.setFromProjectionMatrix(lens.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse))'],
]) assert.ok(actors.includes(line), what)
const engine = fs.readFileSync(path.join(__dirname, '../src/game/engine.ts'), 'utf8')
assert.ok(engine.includes('this.cast(s, dt, this.terrain.keels, this.eye)'), 'engine.ts hands the cast its camera')
console.log('pose-rate-check: ok')

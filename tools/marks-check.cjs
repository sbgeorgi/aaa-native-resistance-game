// Marks that stay (0.16 R3): footprints, stains and scorch fade on their clocks, arrows stick, a shot stays solid until it lands, hit sparks settle on the ground.
const path = require('node:path'), assert = require('node:assert/strict')
const { build } = require('esbuild')
const T = require('three')
build({
  entryPoints: [path.join(__dirname, '../src/game/particles.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three'], logLevel: 'error',
  plugins: [{ name: 'stub', setup(b) {
    b.onResolve({ filter: /\/assets$/ }, () => ({ path: 'assets', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: "const T = require('three'); exports.glowTexture = () => new T.Texture(); exports.smokeTexture = () => new T.Texture()", loader: 'js' }))
  } }],
}).then((out) => {
const mod = { exports: {} }
Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const { makeFX } = mod.exports
const world = () => ({ floor: () => 1, footing: () => 1, near: () => [], confine: () => {}, barriers: [], j: { x: 0, z: 0, yaw: 0 }, y: 5, night: false, below: false, diving: false, storm: false, sailing: false, location: 99, speed: 0, marine: { wind: { from: 0, strength: 0 } } })
const run = (fx, s, seconds, dt = 0.05) => { for (let n = 0; n < Math.round(seconds / dt); n++) fx.tick(s, dt) }
const pulse = (kind, extra = {}) => ({ kind, p: { x: 3, z: 4 }, y: 1, radius: 1, color: 0xffac57, angle: 0.5, ...extra })

// 1. A footprint lasts 25 s, a stain 60 s, a scorch ring 20 s
{
  const fx = makeFX(new T.Scene(), false), s = world()
  fx.pulse(pulse('print', { radius: 0.3 }))
  fx.pulse(pulse('stain'))
  fx.pulse(pulse('burst', { radius: 2 }))
  assert.equal(fx.marks().decals, 3)
  run(fx, s, 19)
  assert.equal(fx.marks().decals, 3, 'all three still there at 19 s')
  run(fx, s, 3)
  assert.equal(fx.marks().decals, 2, 'scorch gone after 20 s')
  run(fx, s, 4)
  assert.equal(fx.marks().decals, 1, 'print gone after 25 s, stain still lying')
  run(fx, s, 34)
  assert.equal(fx.marks().decals, 1, 'stain at 61 s is not yet...')
  run(fx, s, 2)
  assert.equal(fx.marks().decals, 0, 'stain gone after 60 s')
}
// 2. The pool is a ring buffer: 128 on desktop, 32 on phones
for (const [low, cap] of [[false, 128], [true, 32]]) {
  const fx = makeFX(new T.Scene(), low)
  for (let n = 0; n < cap + 20; n++) fx.pulse(pulse('print', { radius: 0.3 }))
  assert.equal(fx.marks().decals, cap, `${low ? 'phone' : 'desktop'} pool holds ${cap}`)
}
// 3. A foe's arrow stays solid in flight for exactly its span, then sticks for 20 s and shrinks away
{
  const scene = new T.Scene(), fx = makeFX(scene, false), s = world()
  fx.pulse(pulse('shot', { radius: 0.55, dest: { x: 13, z: 4 }, span: 0.5 }))
  const ball = () => scene.children.filter((o) => o.isMesh && o.geometry.type === 'SphereGeometry').pop()
  run(fx, s, 0.45)
  assert(ball() && ball().material.opacity > 0.9, 'the ball is still visible just before it lands')
  assert.equal(fx.marks().arrows, 0, 'nothing stuck yet')
  run(fx, s, 0.15)
  assert.equal(fx.marks().arrows, 1, 'the arrow sticks where it lands')
  run(fx, s, 19)
  assert.equal(fx.marks().arrows, 1, 'still there at 19 s')
  run(fx, s, 2)
  assert.equal(fx.marks().arrows, 0, 'gone after 20 s')
  // a shot of the hero's own colour, or one over water, leaves nothing
  fx.pulse(pulse('shot', { radius: 1, color: 0xffde77, dest: { x: 13, z: 4 } }))
  fx.pulse(pulse('shot', { radius: 0.55, y: -0.3, dest: { x: 13, z: 4 } }))
  run(fx, s, 1)
  assert.equal(fx.marks().arrows, 0)
}
// 4. Sparks from a hit settle on the ground they were thrown from
{
  const scene = new T.Scene(), fx = makeFX(scene, false), s = world()
  fx.pulse(pulse('burst', { radius: 5 }))
  const pos = scene.children.find((o) => o.isPoints).geometry.attributes.position.array
  let low = Infinity
  for (let n = 0; n < 40; n++) {
    fx.tick(s, 0.05)
    for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] > -500) low = Math.min(low, pos[i + 1])
  }
  assert(low >= 0.99, `no live spark below the ground at y=1 (lowest ${low.toFixed(2)})`)
}
// 4b. A wall in the way (0.32): the arrow sticks in it at the height of the hit, and no spark passes through
{
  const wall = (x) => () => [{ x, z: 4, w: 0.1, d: 30, round: 0, c: 1, s: 0, lo: 0, hi: 20, tilt: 0, dome: 0, deck: false, mould: null, base: 0, size: 1 }]
  const scene = new T.Scene(), fx = makeFX(scene, false), s = { ...world(), near: wall(8) }
  fx.pulse(pulse('shot', { radius: 0.55, dest: { x: 13, z: 4 }, span: 0.5 }))
  run(fx, s, 1)
  const arrows = scene.children.find((o) => o.isInstancedMesh && o.geometry.parameters?.depth === 0.9), m = new T.Matrix4()
  arrows.getMatrixAt(0, m)
  const at = new T.Vector3().setFromMatrixPosition(m)
  assert(fx.marks().arrows === 1 && at.x > 7.3 && at.x < 7.9 && at.y > 2, `the arrow stands in the wall (x ${at.x.toFixed(2)}, y ${at.y.toFixed(2)})`)
  const room = new T.Scene(), sparks = makeFX(room, false), there = { ...world(), near: wall(4) }
  sparks.pulse(pulse('burst', { radius: 5 }))
  const pos = room.children.find((o) => o.isPoints).geometry.attributes.position.array
  const thrown = [...Array(pos.length / 3).keys()].filter((i) => pos[i * 3 + 1] > -500) // the hit's own, not the motes in the air
  let far = -Infinity, looks = 0
  const at4 = there.near
  there.near = (p) => { looks++; return at4(p) }
  for (let n = 0; n < 40; n++) {
    sparks.tick(there, 0.02)
    for (const i of thrown) if (pos[i * 3 + 1] > -500) far = Math.max(far, pos[i * 3])
  }
  assert(thrown.length > 5 && far < 3.95, `no spark beyond the wall's face at 3.9 (furthest ${far.toFixed(2)})`)
  assert(looks < thrown.length * 8, `sparks share what they look up: ${looks} looks for ${thrown.length} sparks over 40 ticks`)
}
// 5. A ship's gun (0.23): a flash gone in a quarter second, smoke that hangs for seconds, swells and rides the wind; a ball in the sea throws a column that falls back
{
  const scene = new T.Scene(), fx = makeFX(scene, false), s = world()
  s.marine.wind = { from: Math.PI / 2, strength: 10 } // blowing toward -x
  const big = scene.children.find((o) => o.isPoints && o.geometry.attributes.psize).geometry.attributes
  const live = () => Array.from({ length: big.psize.count }, (_, i) => i).filter((i) => big.position.getY(i) > -500)
  const mean = (f) => { const l = live(); return l.reduce((a, i) => a + f(i), 0) / l.length }
  const sprites = () => scene.children.filter((o) => o.isSprite).length
  fx.pulse(pulse('gun'))
  const n = live().length, wide = mean((i) => big.psize.getX(i))
  assert(sprites() === 1 && n >= 5, 'a gun flashes and smokes')
  run(fx, s, 0.25)
  assert.equal(sprites(), 0, 'the flash is gone within a quarter second')
  run(fx, s, 1.25)
  const x = mean((i) => big.position.getX(i))
  run(fx, s, 1.5)
  assert.equal(live().length, n, 'smoke hangs for three seconds')
  assert(mean((i) => big.psize.getX(i)) > wide + 2, 'smoke swells')
  assert(mean((i) => big.position.getX(i)) < x - 1.5, 'smoke rides the wind')
  run(fx, s, 3)
  assert.equal(live().length, 0, 'smoke clears')
  fx.pulse(pulse('splash', { y: 0 }))
  run(fx, s, 0.5)
  assert(Math.max(...live().map((i) => big.position.getY(i))) > 2.5, 'a ball in the sea throws a column')
  run(fx, s, 4)
  assert.equal(live().length, 0, 'the column falls back into the sea')
  // a storm swell drops the sea metres below its rest height: water thrown up in a trough still rises, and still ends at that sea
  fx.pulse(pulse('splash', { y: -2 }))
  run(fx, s, 0.5)
  assert(Math.max(...live().map((i) => big.position.getY(i))) > 0.5, 'a ball in a trough throws a column too')
  run(fx, s, 4)
  assert.equal(live().length, 0, 'and it falls back')
}
console.log('Prints, stains and scorch fade on their clocks, pools cap at 128 / 32, arrows stick for 20 s, shots stay solid to the end, sparks settle, gun smoke hangs and drifts, splash columns fall back.')
}).catch((e) => { console.error(e); process.exit(1) })

// Deterministic game checks driven through the real field simulation, without WebGL.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8').replace('import.meta.url', "'file:'"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { windAt, Marine, buoyancy, gunKick } = require('../src/game/marine.ts')
const { dist, bare, step } = require('../src/game/world.ts')
// Wake foam: three other hulls at most, rival boats before paddled canoes, nothing for a ship at anchor
{
  const w = require('../src/game/sea.ts').makeWake(false), drawn = () => w.trail.filter((v) => v.z > 0).map((v) => v.w)
  const canoe = { x: 40, z: 0, speed: 7, type: 0 }, anchored = { x: 60, z: 0, speed: 0.8, type: 4 }, rivals = [{ x: 1, z: 1 }, { x: 2, z: 2 }, { x: 3, z: 3 }]
  w.sample(10, 0, 0, 0, () => [], [anchored, canoe, canoe, canoe, canoe])
  assert.deepEqual(drawn(), [0.45, 0.45, 0.45])
  w.sample(10.5, 0, 0, 0, () => rivals, [canoe])
  assert.equal(drawn().length, 3, 'three rivals leave no slot for a canoe')
}
// The wake lies astern of the hull whatever her heading, not mirrored across the compass
{
  const { step } = require('../src/game/world.ts'), line = fs.readFileSync(require.resolve('../src/game/sea.ts'), 'utf8').match(/vec2 along = vec2\((.+?), (.+?)\);/)
  const along = new Function('rel', 'cs', 'sn', `return { x: ${line[1]}, y: ${line[2]} }`)
  for (const yaw of [0, 0.4, -1.4, 2.2, 3.1]) {
    const at = (q) => along({ x: q.x, y: q.z }, Math.cos(yaw), Math.sin(yaw)), astern = at(step({ x: 0, z: 0 }, yaw, -5)), starboard = at(step({ x: 0, z: 0 }, yaw + Math.PI / 2, 5))
    assert.ok(Math.abs(astern.y - 5) < 1e-9 && Math.abs(astern.x) < 1e-9 && Math.abs(starboard.x - 5) < 1e-9, `wake frame at heading ${yaw}`)
  }
}
// The storm's steep seas are drawn, not sailed: under every hull in a slot the water stays the game's own height; far out they stand tall, but never over a gate's light
{
  const text = fs.readFileSync(require.resolve('../src/game/sea.ts'), 'utf8'), body = text.match(/vec3 stormSea\(.+?\) \{([^]+?)\n\}`/)[1]
  const lull = text.match(/lull \*= smoothstep\((.+?), (.+?), distance\(pos\.xz, uKeels\[i\]\.xy\)\)/).slice(1).map(Number)
  const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
  const [phases, crests] = [body.match(/float s1 = ([^;]+);/)[1], body.match(/vec3 f = vec3\((.+?), (.+?), (.+?)\) \* exp\((.+?) \*/).slice(1, 5)]
  const height = new Function('p', 't', 'away', 'storm', 'smoothstep', 'dot', 'vec2', `
    const s1 = ${phases}, tall = ${body.match(/float tall = ([^;]+);/)[1]}
    const f = [${crests.slice(0, 3)}].map((a, i) => a * Math.exp(${crests[3]} * (Math.sin([s1, s2, s3][i]) - 1)))
    return (f[0] + f[1] + f[2] ${body.match(/f\.x \+ f\.y \+ f\.z ([^,]+),/)[1]})${body.match(/\n {4}(\* storm[^;]+);/)[1]}`)
  const drawn = (away, hull) => { // tallest crest and deepest trough within a few minutes, `hull` metres from the middle of a boat
    let top = -9, low = 9
    for (let k = 0; k < 4000; k++) {
      const h = height({ x: (k * 7.3) % 500, y: (k * 3.1) % 500 }, k * 0.21, away, 1, smoothstep, (a, b) => a.x * b.x + a.y * b.y, (x, y) => ({ x, y })) * smoothstep(...lull, hull)
      top = Math.max(top, h); low = Math.min(low, h)
    }
    return { top, low }
  }
  for (const away of [5, 30, 60, 140]) for (const hull of [0, 3.7, 10.6]) {
    const d = drawn(away, hull)
    assert.ok(d.top < 0.05 && d.low > -0.05, `a hull ${away} m off stays on the water it is drawn on: ${JSON.stringify(d)}`)
  }
  const near = drawn(9, 99), far = drawn(150, 99)
  assert.ok(near.top === 0 && far.top > 2.4 && far.top < 4 && far.low > -2.4, `storm crests ${JSON.stringify({ near, far })}`)
}
// The mirror on the sea: drawn with the sea itself hidden, every second frame for one camera, at once for a new one, never on a phone
{
  const T = require('three'), { makeOcean, makeWake } = require('../src/game/sea.ts')
  const textures = new Proxy({}, { get: () => new T.Texture() }), keels = [0, 1, 2, 3].map(() => new T.Vector4())
  const build = (compact) => makeOcean(textures, new T.Texture(), { value: 0 }, keels, { value: new T.Vector4() }, { value: new T.Color() }, { value: 0 }, makeWake(compact), compact)
  const eye = new T.PerspectiveCamera(), other = new T.PerspectiveCamera(), scene = new T.Scene()
  for (const c of [eye, other]) { c.position.set(0, 5, 10); c.updateMatrixWorld() }
  let draws = 0, seaShown = false, sea, wipe = [0x123456, 0.5]
  const gl = { domElement: { height: 1080 }, getRenderTarget: () => null, setRenderTarget() {}, xr: {}, shadowMap: { needsUpdate: true }, state: { buffers: { depth: { setMask() {} } } },
    getClearAlpha: () => wipe[1], getClearColor: (c) => c.set(wipe[0]), setClearColor(c, a) { wipe = [new T.Color(c).getHex(), a] },
    render() { draws++; seaShown ||= sea.visible; assert.equal(gl.shadowMap.needsUpdate, false, 'no second shadow pass'); assert.deepEqual(wipe, [0, 0], 'the mirror is drawn on an empty picture') } }
  let [, , reflect] = build(true)
  reflect(gl, scene, eye, true)
  assert.equal(draws, 0, 'a phone draws no mirror')
  ;[sea, , reflect] = build(false)
  const on = () => sea.material.uniforms.uMirrorOn.value
  reflect(gl, scene, eye, true)
  assert.deepEqual([draws, seaShown, sea.visible, on(), gl.shadowMap.needsUpdate], [1, false, true, 1, true], 'the sea is hidden only while its mirror is drawn')
  assert.deepEqual(wipe, [0x123456, 0.5], 'the clear colour is put back')
  reflect(gl, scene, eye, true)
  assert.equal(draws, 1, 'the same camera skips a frame')
  reflect(gl, scene, eye, true)
  reflect(gl, scene, other, true)
  assert.equal(draws, 3, 'a new camera redraws at once')
  reflect(gl, scene, other, false)
  assert.deepEqual([draws, on()], [3, 0], 'off below the surface, in a cave and at the lowest quality')
}
class TestInput {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1
  keys = new Set(); press = new Set(); release = new Set()
  holding(key) { return this.keys.has(key) }
  hit(key) { return this.press.delete(key) }
  lifted(key) { return this.release.delete(key) }
  up(key) { this.keys.delete(key); this.release.add(key) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() }
  clean() { this.press.clear(); this.release.clear() }
}
function create(mode) { const i = new TestInput(), overlays = [], s = new Simulation(fieldJourney(mode, 'Balanced'), i, overlay => overlays.push(overlay.type), mode); s.paused = false; return { i,s,overlays } }
function tick(s, seconds) { for (let t=0; t<seconds; t+=1/60) { s.update(1/60); s.input.clean() } }
const p={x:0,z:0}, from = windAt(p, 0, false, 0, 0).from
assert.ok(windAt(p,0,false,from+1.65,0).drive > windAt(p,0,false,from,0).drive * 10, 'beam reach versus wind stall')
const probes = buoyancy(p, Math.PI/2, 8, 3, (q)=>q.x*.2+q.z*.1)
assert.ok(Math.abs(probes.level) < 1e-12 && Math.abs(probes.pitch) > .1 && Math.abs(probes.roll) > .05)
const aquatic = new Marine()
assert.equal(aquatic.fish(p, 0, .016, { cast: true, reel: false, speed: 0 }), 'cast')
let caught=false, reeling=true
for(let n=0;n<2400&&!caught;n++){
  if (aquatic.hook?.phase === 'hooked') { if (aquatic.hook.tension >= .78) reeling=false; if (aquatic.hook.tension <= .39) reeling=true }
  caught = aquatic.fish(p,0,1/60,{cast:false,reel:reeling,speed:0})==='landed'
}
assert.ok(caught && aquatic.catchCount===1, 'fish landed by managing tension')
const all=['sail','broadside','fishing','duel','gauntlet','swim','glide','magic','wilds','falls','volcano']
for(const mode of all) {
  const {s}=create(mode);assert.ok(s.field && s.j.roam); assert.ok(Number.isFinite(s.y));tick(s,.1)
  assert.ok(s.field.metrics().seconds >= 1)
}
const sea=create('sail');const origin={x:sea.s.j.x,z:sea.s.j.z}; assert.ok(bare(origin)<-1)
sea.i.z=1;tick(sea.s,3);assert.ok(dist(origin,sea.s.j)>4 && sea.s.sailSpeed>1)
for(const gate of sea.s.field.gates) { Object.assign(sea.s.j,gate);tick(sea.s,.04) }
assert.equal(sea.s.field.metrics().complete,true)
const naval=create('broadside');const ship=naval.s.combat.mobs[0]; assert.ok(ship)
// 0.30: every ball is a real shot. A tap lets the gun captain lay the bank; the balls need their flight before they bite
naval.i.press.add('call');tick(naval.s,.1);assert.ok(naval.s.water.guns.reload[1]>0 && naval.s.water.guns.reload[0]===0); assert.equal(ship.hp,ship.max,'nothing lands before it has flown')
tick(naval.s,2.4);assert.ok(ship.hp<ship.max,'a laid broadside hits')
{ const b=create('broadside'), c=b.s.combat, seen=[], dealt=[], hit=c.hit.bind(c)
  c.hit=(m,d,...rest)=>{ dealt.push(d); return hit(m,d,...rest) }; b.s.emit=(e)=>seen.push(e)
  b.i.press.add('call');tick(b.s,.6)
  assert.equal(seen.filter((e)=>e.kind==='gun').length,6,'six muzzle blasts'); assert.ok(b.s.water.guns.balls.length+dealt.length>0,'six balls in the air')
  tick(b.s,3); assert.ok(!b.s.water.guns.balls.some((o)=>!o.by),'and every one comes down') /* ours: the foe fires back when she likes */; assert.ok(dealt.length>0) }
// 0.23: each gun logs its own shot, so the refit hull's guns kick in the same stern-to-bow ripple and the idle bank stays run out
{ const b=create('broadside'), m=b.s.marine; b.i.press.add('call'); tick(b.s,.55)
  const port=m.fired.slice(0,6), sb=m.fired.slice(6)
  assert.ok(port.every((v)=>v===-9),'the port bank did not fire')
  for(let n=1;n<6;n++) assert.ok(sb[n]>sb[n-1]&&sb[n]-sb[0]<n*.055+.04,'starboard gun '+n+' fires just after gun '+(n-1))
  assert.equal(gunKick(-1),0); assert.ok(gunKick(.03)>.3&&gunKick(.03)<=.45,'a sharp kick'); assert.ok(gunKick(3)<.01,'run out again') }
const swim=create('swim');swim.i.keys.add('dive');tick(swim.s,2.75);assert.ok(swim.s.diving && swim.s.y<-1.8)
swim.i.up('dive');tick(swim.s,2.75);assert.ok(!swim.s.diving && swim.s.y > -1.5)
const glide=create('glide');glide.i.keys.add('jump');glide.i.z=1;tick(glide.s,3.2);assert.ok(glide.s.field.glide>1.8 && glide.s.field.traveled>12)
const {s,i}=create('duel'), foe=s.combat.mobs[0]
Object.assign(foe,step(s.j,s.facing,2.55)); s.combat.safe=0; s.combat.guard=true; s.combat.guardAt=s.time
s.combat.damage(22,foe);assert.ok(s.combat.counter>0 && s.field.parries===1)
i.release.add('attack');tick(s,.06);assert.ok(s.combat.pending);const hp=foe.hp;tick(s,.25);assert.ok(foe.hp<hp && s.j.stamina<100)
// The gauntlet brings a second wave after a breather, and a trial can be lost
{
  const {s,overlays}=create('gauntlet'), first=s.combat.mobs.length
  for (const m of s.combat.mobs) m.hp=0
  s.j.hp=40; tick(s,.5)
  assert.ok(s.field.wave===1 && !s.field.done && s.j.hp>=61, 'breather before wave 2')
  tick(s,3)
  assert.ok(s.field.wave===2 && !s.field.done && s.field.remaining===2 && first>0)
  assert.deepEqual(s.combat.mobs.map(m=>m.name).sort(), ['Ironclad','Rodelero'])
  s.field.fail('lost'); tick(s,.1)
  assert.ok(overlays.includes('defeat'))
}
// The result card: it opens once, a beat after the clear; only hits past the guard count; a lost run has no vitality after a fall and records nothing
{
  const { recordBest, rankOf, nextScenario, readMuted, writeMuted } = require('../src/lib/trial-results.ts')
  const data = new Map(); let store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => store })
  const won = create('duel'), foe = won.s.combat.mobs[0]
  Object.assign(foe, step(won.s.j, won.s.facing, 2))
  won.s.combat.safe = 0; won.s.combat.guard = false; won.s.combat.damage(10, foe)
  won.s.combat.safe = 0; won.s.combat.guard = true; won.s.combat.guardAt = won.s.time - 2; won.s.combat.guardZone = 'top'; foe.zone = 'top'; won.s.combat.damage(10, foe)
  assert.equal(won.s.field.taken, 1, 'a blocked blow is not a hit taken')
  won.s.field.hits = 1; foe.hp = 0; tick(won.s, .5)
  assert.ok(won.s.field.done && !won.overlays.includes('result'), 'the clear is seen before the card')
  tick(won.s, 1.5); won.s.paused = false; tick(won.s, 1.5)
  assert.equal(won.overlays.filter((o) => o === 'result').length, 1)
  const run = won.s.field.result(won.s, true)
  assert.ok(won.s.field.joined && run.taken === 1 && run.vitality > 0 && run.vitality < 100 && run.score > 325 && run.score <= 1000 && !run.reason)
  assert.deepEqual([rankOf(895), rankOf(894), rankOf(805), rankOf(690), rankOf(689)], ['S', 'A', 'A', 'B', 'C'])
  assert.deepEqual([nextScenario('duel').id, nextScenario('shore')], ['gauntlet', undefined])
  const clear = (score, seconds, win = true, difficulty = 'Normal') => recordBest('duel', difficulty, { ...run, won: win, score, seconds })
  assert.deepEqual(clear(700, 30), { best: { score: 700, seconds: 30 }, beaten: false }, 'a first clear beats nothing')
  assert.deepEqual(clear(650, 10), { best: { score: 700, seconds: 30 }, beaten: false })
  assert.deepEqual(clear(700, 29), { best: { score: 700, seconds: 29 }, beaten: true }, 'the same score, faster')
  assert.deepEqual(clear(900, 40), { best: { score: 900, seconds: 40 }, beaten: true })
  assert.deepEqual(clear(999, 5, false), { best: { score: 900, seconds: 40 }, beaten: false }, 'a lost run records nothing')
  assert.equal(clear(500, 50, true, 'Hard').beaten, false, 'each difficulty has its own best')
  assert.deepEqual(clear(1, 999, false).best, { score: 900, seconds: 40 })
  for (const junk of ['{nope', 'null', '[1]', '7', '{"duel:Normal":{"score":"900","seconds":1}}', '{"duel:Normal":{"score":1e9,"seconds":1}}', '{"duel:Normal":null}']) {
    data.set('tideborn.trial-bests.v1', junk)
    assert.deepEqual(clear(600, 20, false), { best: null, beaten: false }, junk)
    assert.deepEqual(clear(600, 20), { best: { score: 600, seconds: 20 }, beaten: false }, junk)
  }
  writeMuted(true); assert.equal(readMuted(), true); writeMuted(false); assert.equal(readMuted(), false)
  store = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('full') } }
  assert.deepEqual(clear(600, 20), { best: { score: 600, seconds: 20 }, beaten: false })
  writeMuted(true); assert.equal(readMuted(), false)
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('SecurityError') } })
  assert.equal(clear(600, 20).beaten, false); writeMuted(true); assert.equal(readMuted(), false)
  delete globalThis.localStorage
  const fell = create('duel'); fell.s.die(); tick(fell.s, 1.5)
  assert.ok(fell.overlays.includes('defeat') && !fell.s.field.done)
  assert.equal(fell.s.field.result(fell.s, false).vitality, 0, 'a fall leaves nothing, though she is restored')
  { // the window loses focus during the fall: the defeat card opens, and no pause menu goes over it to be escaped from
    const Module = require('node:module'), resolve = Module._resolveFilename
    Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? require('node:path').join(__dirname, '..', 'src', id.slice(2)) : id, ...rest) }
    require.extensions['.css'] = () => {}
    require.extensions['.tsx'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX } }).outputText, path)
    const { Engine } = require('../src/game/engine.ts'), away = (sim) => Engine.prototype.pause.call({ sim }, 'pause')
    const falling = create('duel'); falling.s.die(); away(falling.s)
    assert.deepEqual(falling.overlays, ['defeat'])
    const standing = create('duel'); away(standing.s)
    assert.deepEqual(standing.overlays, ['pause'])
  }
  const sunk = create('broadside'); tick(sunk.s, .2); sunk.s.combat.safe = 0; sunk.s.combat.damage(1e6, sunk.s.combat.mobs[0])
  const lost = sunk.s.field.result(sunk.s, false)
  assert.ok(lost.vitality === 0 && /hull/.test(lost.reason))
}
console.log('11 trial starts; wind polar, four-point buoyancy, fishing tension, three sailing marks, cannon reload and impact, diving, glide, and timed counter passed.')

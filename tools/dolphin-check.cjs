// The dolphin pod's movement (src/game/dolphin-pod.ts) on long trips over made-up seas: it keeps up, leaps, leaves and comes back,
// stays out of the shoals and hulls, never pops in or out near her and never jumps between frames. Usage: node tools/dolphin-check.cjs
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file)
const { createPod } = require(path.join(__dirname, '..', 'src', 'game', 'dolphin-pod.ts'))

const DT = 1 / 60
const fwd = (yaw) => ({ x: Math.sin(yaw), z: -Math.cos(yaw) })
const along = (h, p) => (p.x - h.x) * Math.sin(h.yaw) - (p.z - h.z) * Math.cos(h.yaw)
const across = (h, p) => (p.x - h.x) * Math.cos(h.yaw) + (p.z - h.z) * Math.sin(h.yaw)

// trip = { secs, mode, speed(t), turn(t) rad/s, floor(p), large, start, yaw, quiet(t), gone(t), size, seed }
function sail(trip) {
  const o = { secs: 90, mode: 'sail', speed: () => 11, turn: () => 0, floor: () => -14, large: false, start: { x: 0, z: 0 }, yaw: .4, quiet: () => false, gone: () => false, size: 4, seed: 11, others: [], ...trip }
  const pod = createPod(o.seed)
  const hero = { ...o.start }, hulls = o.mode === 'sail' ? [{ x: 0, z: 0, yaw: 0, half: o.large ? 11 : 3.6, beam: o.large ? 3.8 : 1.1, draft: o.large ? 2.4 : .6, ama: o.large ? 0 : 1.1 }]
    : [{ x: 0, z: 0, yaw: 0, half: 1.2, beam: .7, draft: 1.2 }] // in the water she is the first obstacle herself
  hulls.push(...o.others)
  let splashes = 0, floorCalls = 0, t = 0
  const env = {
    hero, yaw: o.yaw, mode: o.mode, quiet: false, gone: false, size: o.size, hulls,
    floor: (p) => { floorCalls++; return o.floor(p) }, surface: (p) => .12 * Math.sin(p.x * .3 + t * 1.3) + .08 * Math.sin(p.z * .4 - t),
    splash: (p, y, size) => { if (size) splashes++ },
  }
  const r = { shown: 0, leaps: 0, arrivals: 0, maxStep: 0, far: [], launches: [], air: [], top: 0, inHull: 0, track: [], floorCallsAway: 0, along: [], abeam: [], inHer: 0, flight: 0, frames: 0, brush: 0 }
  const prev = pod.dolphins.map((d) => ({ ...d }))
  for (let f = 0; f < o.secs * 60; f++) {
    t = f * DT
    const v = o.speed(t)
    env.yaw += o.turn(t) * DT
    hero.x += fwd(env.yaw).x * v * DT
    hero.z += fwd(env.yaw).z * v * DT
    if (hulls[0]) Object.assign(hulls[0], { x: hero.x, z: hero.z, yaw: env.yaw })
    env.quiet = o.quiet(t)
    env.gone = o.gone(t)
    const calls = floorCalls, wasAway = !pod.dolphins.some((d) => d.shown)
    pod.update(env, DT)
    if (wasAway && !pod.dolphins.some((d) => d.shown)) r.floorCallsAway = Math.max(r.floorCallsAway, floorCalls - calls)
    r.frames++
    let any = false
    pod.dolphins.forEach((d, i) => {
      const p = prev[i], far = Math.hypot(d.x - hero.x, d.z - hero.z), depth = env.surface(d) - d.y
      const where = `${o.name} t=${t.toFixed(2)} dolphin ${i}`
      if (d.shown && !p.shown) {
        r.arrivals++
        assert.ok(far > 28 && depth > 1.5, `${where} popped in ${far.toFixed(1)} m off, ${depth.toFixed(1)} m down`)
      }
      if (!d.shown && p.shown && !env.gone) assert.ok((p.far > 28 && p.depth > 1.7) || p.far > 55 || p.depth > 3.2, `${where} popped out ${p.far.toFixed(1)} m off, ${p.depth.toFixed(1)} m down`)
      if (d.shown) {
        any = true
        assert.ok([d.x, d.y, d.z, d.pitch, d.roll, d.phase, d.beat].every(Number.isFinite), `${where} is not finite`)
        assert.ok(o.floor(d) < -2.4, `${where} is over a shoal, floor ${o.floor(d).toFixed(2)}`)
        assert.ok(d.y >= o.floor(d) + .2, `${where} is in the sea bed`)
        assert.ok(d.y < 3.2, `${where} flies at ${d.y.toFixed(2)} m`)
        for (const h of hulls) {
          const c = across(h, d), beam = h.beam + (c > 0 ? h.ama || 0 : 0)
          if (Math.abs(along(h, d)) < h.half - .3 && Math.abs(c) < beam - .3 && depth < h.draft) o.mode === 'swim' ? r.inHer++ : r.inHull++
        }
        if (p.shown) {
          const step = Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z)
          r.maxStep = Math.max(r.maxStep, step)
          if (d.air && !p.air) { r.leaps++; r.launches.push(t); p.launchVy = d.vy }
          // braked or snapped as it breaks out is a pop, and at sea it drops back out of her picture
          if (d.air && !p.air && o.mode === 'sail') assert.ok(Math.abs(d.v - p.v) < .3 && Math.abs(d.pitch - p.pitch) < .08, `${where} pops at breakout: ${p.v.toFixed(1)} to ${d.v.toFixed(1)} m/s, pitch ${p.pitch.toFixed(2)} to ${d.pitch.toFixed(2)}`)
          for (const h of o.others) if (!d.air && depth < 1 && Math.abs(along(h, d)) < h.half && Math.abs(across(h, d)) - h.beam < .5) r.brush++
          if (d.air && p.air) assert.ok(Math.abs((d.vy - p.vy) / DT + 9.81) < .01, `${where} is pushed in mid air`)
          if (d.air && p.air) assert.ok(Math.abs(d.pitch - Math.atan2(d.vy, d.v)) < 1e-6 && d.yaw === p.yaw, `${where} does not fly nose along its path`)
          if (!d.air && p.air) assert.ok(d.pitch < -.1, `${where} enters the water tail first, pitch ${d.pitch.toFixed(2)}`)
        }
        r.top = Math.max(r.top, d.y)
        if (d.act !== 'leave') {
          r.far.push(far)
          r.along.push(along({ x: hero.x, z: hero.z, yaw: env.yaw }, d))
          r.abeam.push(Math.abs(across({ x: hero.x, z: hero.z, yaw: env.yaw }, d)))
        }
      }
      Object.assign(p, d, { far, depth })
    })
    if (any) r.shown += DT
    if (f % 30 === 0) r.track.push(pod.dolphins.map((d) => `${d.shown}:${d.x.toFixed(3)},${d.y.toFixed(3)}`).join(' '))
  }
  for (const list of [r.far, r.along, r.abeam]) list.sort((a, b) => a - b)
  r.mid = (list) => list[list.length >> 1]
  r.median = r.far[r.far.length >> 1] ?? Infinity
  r.splashes = splashes
  r.pod = pod
  r.env = env
  return r
}

const results = {}
const run = (name, trip, expect) => {
  const r = sail({ name, ...trip })
  results[name] = r
  console.log(`${name.padEnd(14)} shown ${r.shown.toFixed(0).padStart(3)} s  leaps ${String(r.leaps).padStart(3)}  median ${r.median.toFixed(1).padStart(5)} m  top ${r.top.toFixed(2)} m  step ${r.maxStep.toFixed(2)} m  in-hull frames ${r.inHull}`)
  assert.ok(r.maxStep < .75, `${name}: a jump of ${r.maxStep.toFixed(2)} m in one frame`)
  assert.equal(r.floorCallsAway > 1, false, `${name}: an absent pod asks the sea ${r.floorCallsAway} times a frame`)
  expect(r)
}

run('straight', { secs: 200 }, (r) => {
  assert.ok(r.shown > 60 && r.leaps > 20 && r.median < 14 && r.inHull === 0)
  assert.ok(r.top > .7 && r.splashes >= r.leaps * 2 - 4, 'leaps clear the water and splash both ways')
  assert.ok(Math.abs(r.mid(r.along)) < 3.5 && r.mid(r.abeam) > 2.5 && r.mid(r.abeam) < 5.5, `they swim close abeam of a canoe: along ${r.mid(r.along)}, abeam ${r.mid(r.abeam)}`)
  assert.ok(r.arrivals > 4, 'they peel away and come back')
  for (let i = 1; i < r.launches.length; i++) assert.ok(r.launches[i] - r.launches[i - 1] > .3, 'two leap in step')
})
run('quarters', { secs: 200, large: true }, (r) => {
  assert.ok(r.mid(r.along) < -11 && r.mid(r.along) > -20 && r.mid(r.abeam) > 6 && r.mid(r.abeam) < 10, `the quarters of a great ship: along ${r.mid(r.along)}, abeam ${r.mid(r.abeam)}`)
  assert.ok(r.shown > 60 && r.leaps > 20 && r.inHull === 0 && r.top > 2.5)
})
run('turns', { secs: 90, turn: (t) => (Math.floor(t / 6) & 1 ? .9 : -.6) }, (r) => assert.ok(r.shown > 30 && r.median < 20 && r.inHull < 20))
run('flagship turns', { secs: 90, large: true, speed: () => 11, turn: (t) => (Math.floor(t / 8) & 1 ? .45 : -.45) }, (r) => assert.ok(r.shown > 30 && r.median < 22 && r.inHull < 20))
run('fastest ship', { secs: 90, speed: () => 14 }, (r) => assert.ok(r.shown > 30 && r.median < 16 && r.leaps > 10 && r.inHull === 0))
run('gusting 17', { secs: 60, large: true, speed: (t) => 14 + 3 * Math.sin(t * .4) }, (r) => assert.ok(r.median < 22))
run('stopping', { secs: 60, speed: (t) => Math.max(0, t < 20 ? 11 : 11 - (t - 20) * 4) }, (r) => {
  assert.ok(r.leaps > 3 && !r.pod.dolphins.some((d) => d.shown), 'they lose interest in a stopped boat and leave')
})
run('slow boat', { secs: 30, speed: () => 2.5 }, (r) => assert.equal(r.arrivals, 0, 'a slow boat draws none'))
run('astern', { secs: 30, speed: () => -5 }, (r) => assert.equal(r.arrivals, 0, 'nor one backing'))
run('swimmer', { secs: 120, mode: 'swim', speed: (t) => (t % 40 < 25 ? 2.4 : 0), turn: (t) => .15 * Math.sin(t * .2) }, (r) => assert.ok(r.shown > 40 && r.leaps > 8 && r.median < 12 && r.inHer === 0, `${r.inHer} frames inside the swimmer`))
// a coast to starboard, shelving: the boat runs along it, edges in over the shoals and out again
const coast = (p) => Math.min(-.2 + Math.max(0, 40 - p.x) * -.45, 1.5)
run('coast', { secs: 90, floor: coast, start: { x: 24, z: 0 }, yaw: 0, turn: (t) => .06 * Math.cos(t * .2) }, (r) => assert.ok(r.shown > 20 && r.leaps > 5 && r.arrivals > 4))
// islets every 46 m: only the channels are deep
const isles = (p) => { const d = Math.hypot(((p.x % 46) + 46) % 46 - 23, ((p.z % 46) + 46) % 46 - 23); return d < 9 ? .5 : d < 13 ? -1.5 : -12 }
run('islets', { secs: 120, floor: isles, start: { x: 0, z: 0 }, yaw: 0, speed: () => 8 }, (r) => assert.ok(r.shown > 10))
run('beach', { secs: 30, floor: () => -1.5 }, (r) => assert.equal(r.arrivals, 0, 'shallow water has none'))
run('battle', { secs: 60, quiet: (t) => t > 30 }, (r) => assert.ok(!r.pod.dolphins.some((d) => d.shown), 'they dive away from a fight'))
run('scene', { secs: 30, gone: (t) => t > 15 }, (r) => assert.ok(!r.pod.dolphins.some((d) => d.shown), 'nothing shows in another scene'))
run('performance', { secs: 40, size: 2 }, (r) => assert.equal(r.pod.dolphins.filter((d) => d.shown).length, 2))

// they keep leaping while she holds the helm over (15 m/s, the canoe at full rudder)
for (const [name, large, rate] of [['canoe', false, 1.64], ['flagship', true, .9]]) {
  let leaps = 0
  for (const seed of [1, 2, 3]) leaps += sail({ name, seed, large, size: 3, secs: 80, speed: () => 15, turn: (t) => (t > 20 ? rate : 0) }).launches.filter((t) => t > 20).length
  console.log(`${name.padEnd(14)} helm over ${(leaps / 3).toFixed(1)} leaps a minute`)
  assert.ok(leaps / 3 >= 7.5, `${name} at ${rate} rad/s: ${(leaps / 3).toFixed(1)} leaps a minute`)
}
// boats lying to either side of her course: they edge out from their sides rather than rub along them (no berth: over 300 frames)
const parked = Array.from({ length: 29 }, (_, k) => ({ x: k & 1 ? -5 : 5, z: -(k + 1) * 45, yaw: 0, half: 5.5, beam: 1.8, draft: 1 }))
let brush = 0
for (const seed of [1, 2, 3, 4, 5, 6]) brush += sail({ name: 'berth', seed, secs: 60, yaw: 0, others: parked }).brush
console.log(`berth          ${brush} frames against another hull`)
assert.ok(brush < 150, `they rub along other hulls: ${brush} frames`)

// repeatable, and still while time stands still
assert.deepEqual(sail({ name: 'again', secs: 60 }).track, sail({ name: 'again', secs: 60 }).track)
const { pod, env } = results.performance
const still = JSON.stringify(pod.dolphins.map((d) => [d.x, d.y, d.z, d.phase]))
for (let i = 0; i < 60; i++) pod.update(env, 0)
assert.equal(JSON.stringify(pod.dolphins.map((d) => [d.x, d.y, d.z, d.phase])), still, 'a paused pod moves')
// stepping off a great ship or climbing aboard is a hop, not a journey
const count = () => pod.dolphins.filter((d) => d.shown).length
const before = count()
env.hero.x += 14
pod.update(env, DT)
assert.equal(count(), before, 'a hop off a boat empties the sea')
// a journey elsewhere takes her out of their sea
env.hero.x += 500
pod.update(env, DT)
assert.ok(!pod.dolphins.some((d) => d.shown))
assert.ok(!/Math\.random|from 'three/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'game', 'dolphin-pod.ts'), 'utf8')), 'the movement is pure and seeded')
console.log('dolphin-check OK')

// 0.30 The deep line and body surfing, played by a bot in the real simulation (no renderer).  node tools/water-dive-check.cjs
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true }, fileName: file }).outputText, file)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh, validJourney } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts'), K = g('water/skills.ts')
const fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
class Pad {
  keys = new Set(); press = new Set(); release = new Set(); x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; flick = { x: 0, z: 0 }; axis = { x: 0, z: 0 }
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  down(k) { if (!this.keys.has(k)) this.press.add(k); this.keys.add(k) } up(k) { if (this.keys.delete(k)) this.release.add(k) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() } clean() { this.press.clear(); this.release.clear() }
}
function world(edit) {
  const j = fresh({ ...defaults }), pad = new Pad()
  Object.assign(j, W.place(0, 0, -6)); j.mission = 3
  edit?.(j)
  const s = new Simulation(j, pad, () => {})
  s.paused = false
  s.step = (dt = 1 / 60) => { s.paused = false; s.combat.mobs.length = 0; s.update(dt); pad.clean() }
  return s
}
const run = (s, secs) => { for (let k = 0; k < secs * 60; k++) s.step() }

const s0 = world()
for (let site = 0; site < 8; site++) {
  g('deep-sites.ts').deepSites(site) // the game searches an island a slice at a time
  const spot = s0.water.line.spot(site)
  say(!!spot && W.ground(spot.at) <= -13.8, `line: harbour ${site} has water for it`, spot ? `${Math.round(W.dist(spot.at, W.place(site, 0, 0)))} m out` : '')
}

// a diver: breathe up, duck, fin, clear the ears when they ask, turn at the bottom, fin up
function dive(clear, kick = true, beat = true, edit) {
  const s = world(edit), p = s.input, L = s.water.line
  Object.assign(s.j, L.spot(0).at)
  s.j.z += 3
  run(s, 1)
  if (!L.begin(0)) return null
  run(s, 6)
  p.down('dive'); s.step(); p.up('dive')
  const hp = s.j.hp
  let deep = 0, sore = 0, air = 99, t = 0
  while (L.dive && t < 80) {
    const d = L.dive
    if (kick) p.down('forward'), (p.z = 1)
    else p.up('forward'), (p.z = 0)
    if (clear && d.phase === 'down' && d.ears > 0.75) p.down('tidecall')
    if (beat && Math.abs(s.water.stroke.off) < 0.04 && s.water.stroke.since > 0.4) p.down('sprint')
    s.step()
    p.up('tidecall'); p.up('sprint')
    deep = Math.max(deep, L.dive?.depth ?? 0)
    if (L.dive && L.dive.ears > 1.12) sore += 1 / 60
    air = Math.min(air, s.breath + s.water.air)
    t += 1 / 60
  }
  return { s, hp, done: L.done, deep, sore, air, t }
}
const good = dive(true)
say(!!good?.done?.full && good.done.medal === 3 && good.sore === 0, 'line: a clean dive takes gold', good?.done ? `${good.done.depth.toFixed(1)} m ${good.done.time.toFixed(1)} s medal ${good.done.medal}` : 'no result')
const steady = dive(true, true, false)
say(!!steady?.done?.full && steady.done.medal === 2, 'line: without the beat the same dive is silver', steady?.done ? `${steady.done.time.toFixed(1)} s medal ${steady.done.medal}` : 'no result')
say(!!good && good.s.water.save.lines?.['line:0']?.medal === 3 && validJourney(JSON.parse(JSON.stringify(good.s.j))), 'line: the medal is kept in a save that loads')
const dull = dive(false)
say(!!dull && dull.sore > 0.5 && !dull.done?.full, 'line: ears never cleared hold him back', dull ? `sore ${dull.sore.toFixed(1)} s, reached ${dull.deep.toFixed(1)} m, air ${dull.air.toFixed(0)}` : '')
say(!!dull && dull.s.j.hp >= dull.hp && !dull.s.water.line.dive && !dull.done, 'line: a failed dive costs no health and ends by itself', dull ? `${Math.round(dull.hp)} then ${Math.round(dull.s.j.hp)} hp` : '')
const idle = dive(true, false)
say(!!idle && idle.deep < 1.5, 'line: full lungs float a diver who does not fin', idle ? `${idle.deep.toFixed(1)} m` : '')

// body surfing: swimming with the swell, stroking on the beat, a face carries him
function surf(yaw) {
  const s = world(), p = s.input, at = s.water.line.spot(0).at
  Object.assign(s.j, at, { yaw })
  run(s, 1)
  let top = 0, rode = 0, base = 0
  for (let k = 0; k < 60 * 40; k++) {
    s.j.yaw = yaw; p.down('forward'); p.z = 1
    if (Math.abs(s.water.stroke.off) < 0.04 && s.water.stroke.since > 0.4) p.down('sprint')
    s.step()
    p.up('sprint')
    if (s.water.riding) (rode += 1 / 60), (top = Math.max(top, s.speed))
    else if (k > 120) base = Math.max(base, s.water.ride > 0 ? 0 : s.speed)
    if (W.dist(s.j, at) > 120) Object.assign(s.j, at)
  }
  return { top, rode, base }
}
const along = Math.atan2(-0.959, 0.284), ride = surf(along)
say(ride.rode > 3 && ride.top > ride.base * 1.3, 'surf: a wave going your way carries you', `rode ${ride.rode.toFixed(1)} s at ${ride.top.toFixed(1)} m/s against ${ride.base.toFixed(1)}`)
const against = surf(along + Math.PI)
say(against.rode < ride.rode * 0.6, 'surf: swimming into the swell carries you far less', `${against.rode.toFixed(1)} s against ${ride.rode.toFixed(1)} s`)

// porpoising: going under at speed keeps the rhythm and throws the swimmer forward
const po = world((j) => { j.sea = K.freshSea(); j.sea.xp.swim = K.craftXpAt(15) })
Object.assign(po.j, po.water.line.spot(0).at)
for (let k = 0; k < 60 * 6; k++) { po.input.down('forward'); po.input.z = 1; if (Math.abs(po.water.stroke.off) < 0.04 && po.water.stroke.since > 0.4) po.input.down('sprint'); po.step(); po.input.up('sprint') }
const before = po.water.stroke.rhythm
po.input.down('dive'); let leapt = 0
for (let k = 0; k < 40; k++) { po.step(); po.input.up('dive'); leapt = Math.max(leapt, po.water.leap) }
say(before > 0.3 && leapt > 1.5 && po.water.stroke.rhythm >= before - 0.02, 'swim: porpoising keeps the rhythm through the surface', `rhythm ${before.toFixed(2)} then ${po.water.stroke.rhythm.toFixed(2)}`)

// free diving: holding rise brings her all the way up, to air
{
  const s = world(), p = s.input
  Object.assign(s.j, s.water.line.spot(0).at)
  s.j.x += 9
  run(s, 1)
  p.down('dive'); s.step(); p.up('dive'); run(s, 6)
  const low = s.y, spent = s.maxBreath - s.breath
  p.down('jump'); run(s, 6); p.up('jump')
  say(low < -4 && spent > 2 && !s.diving && s.breath === s.maxBreath, 'swim: holding rise brings a free diver up to breathe', `from ${low.toFixed(1)} m to ${s.y.toFixed(1)} m, breath ${s.breath.toFixed(0)} of ${s.maxBreath.toFixed(0)}`)
}

// an idle diver past neutral depth falls faster than before; Story clears the ears by itself
{
  const deep = dive(true)
  const s = world((j) => { j.settings.difficulty = 'Story' }), p = s.input, L = s.water.line
  Object.assign(s.j, L.spot(0).at); s.j.z += 3; run(s, 1); L.begin(0); run(s, 6)
  p.down('dive'); s.step(); p.up('dive')
  p.down('forward'); p.z = 1
  let t = 0, sore = 0
  while (L.dive && L.dive.depth < 9 && t < 40) { s.step(); t += 1 / 60; if (L.dive.ears > 1.12) sore++ }
  p.up('forward'); p.z = 0
  const from = L.dive?.depth ?? 0
  run(s, 3)
  const rate = ((L.dive?.depth ?? 0) - from) / 3
  say(sore === 0 && from >= 9, 'story: the ears clear themselves', `${from.toFixed(1)} m, sore ${sore} ticks`)
  say(rate > 0.75 && !!L.dive?.falling && !!deep, 'line: past neutral depth she falls by herself', `${rate.toFixed(2)} m/s`)
}

// the blue hole's rope: odd islands, freediving 4, five plates to 24 m, its keepers wait
for (let site = 0; site < 8; site++) {
  const spot = s0.water.line.spot(site, true)
  if (site % 2) say(!!spot && spot.plates.length === 5, `hole: island ${site} has a blue hole line`, spot ? `${Math.round(W.dist(spot.at, W.place(site, 0, 0)))} m out, ${Math.round(W.dist(spot.at, s0.water.line.spot(site).at))} m from the harbour line` : '')
  else say(!spot, `hole: island ${site} has none`)
}
function plunge(level, clear = true, beat = true) {
  const s = world((j) => { j.sea = K.freshSea(); j.sea.xp.dive = K.craftXpAt(level) }), p = s.input, L = s.water.line, at = L.spot(1, true).at
  Object.assign(s.j, at); s.j.z += 3
  run(s, 1)
  const offered = L.prompt()?.label ?? ''
  if (!L.begin(1, true)) return { s, offered, refused: true }
  run(s, 6)
  p.down('dive'); s.step(); p.up('dive')
  let deep = 0, low = 99, t = 0, foes = 0
  while (L.dive && t < 90) {
    const d = L.dive
    p.down('forward'); p.z = 1
    if (clear && d.phase === 'down' && d.ears > 0.75) p.down('tidecall')
    if (beat && Math.abs(s.water.stroke.off) < 0.04 && s.water.stroke.since > 0.4) p.down('sprint')
    s.step()
    p.up('tidecall'); p.up('sprint')
    foes = Math.max(foes, s.combat.mobs.length)
    deep = Math.max(deep, L.dive?.depth ?? 0)
    low = Math.min(low, s.breath + s.water.air)
    t += 1 / 60
  }
  return { s, offered, done: L.done, deep, low, foes }
}
{
  const green = plunge(1)
  say(!!green.refused && /freediving 4/.test(green.offered), 'hole: the rope asks for freediving 4', green.offered)
  const a = plunge(4), b = plunge(4, true, false)
  say(!!a.done?.full && a.done.medal === 3 && a.done.hole && a.deep > 23.5, 'hole: a clean dive takes gold at 24 m', a.done ? `${a.deep.toFixed(1)} m ${a.done.time.toFixed(1)} s medal ${a.done.medal}, breath left at worst ${a.low.toFixed(0)}, ${a.done.gold} guanin` : `reached ${a.deep?.toFixed(1)} m`)
  say(!!b.done?.full && b.done.medal === 2, 'hole: without the beat it is silver', b.done ? `${b.done.time.toFixed(1)} s medal ${b.done.medal}` : 'no result')
  say(a.foes === 0, 'hole: the keepers do not rise while she is on the rope', `${a.foes} foes`)
  say(a.s.water.save.lines?.['hole:1']?.medal === 3 && !a.s.water.save.lines?.['line:1'] && validJourney(JSON.parse(JSON.stringify(a.s.j))), 'hole: its medal is kept apart, in a save that loads')
}

process.exit(fails.length ? 1 : 0)

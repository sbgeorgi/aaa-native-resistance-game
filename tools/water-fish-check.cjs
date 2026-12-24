// 0.30 fishing rules: forced fights in the real simulation.  node tools/water-fish-check.cjs
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true }, fileName: file }).outputText, file)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh, validJourney } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts')
const K = g('water/skills.ts'), F = g('water/species.ts')
const fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
class Pad {
  keys = new Set(); press = new Set(); release = new Set(); x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; flick = { x: 0, z: 0 }; axis = { x: 0, z: 0 }
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  down(k) { if (!this.keys.has(k)) this.press.add(k); this.keys.add(k) } up(k) { if (this.keys.delete(k)) this.release.add(k) }
  tap(k) { this.down(k); this.pend = k } reset() { this.keys.clear(); this.press.clear(); this.release.clear() } clean() { this.press.clear(); this.release.clear(); if (this.pend) { this.up(this.pend); this.pend = null } }
}
function world(edit) {
  const j = fresh({ ...defaults }), pad = new Pad()
  Object.assign(j, W.place(0, 0, -6)); j.mission = 3
  edit?.(j)
  const s = new Simulation(j, pad, () => {})
  s.paused = false
  s.step = (dt = 1 / 60) => { s.paused = false; s.update(dt); pad.clean() }
  return s
}
const level = (j, c, l) => { j.sea ??= K.freshSea(); j.sea.xp[c] = K.craftXpAt(l) }


// one fight with a chosen fish: how it is played decides how it ends
function fight(id, kg, lvl, play) {
  const s = world((j) => { level(j, 'angling', lvl); Object.assign(j, W.place(0, 0, -13)); j.yaw = 0 }), p = s.input, a = s.water.angling
  a.pick = () => ({ fish: F.fishById(id), kg })
  a.start()
  a.float = { x: s.j.x, z: s.j.z - 20, y: 0 }
  a.from = { x: s.j.x, z: s.j.z }
  a.phase = 'take'
  p.tap('tidecall')
  s.step()
  let t = 0, leapt = false
  for (; t < 300 && a.phase === 'fight'; t += 1 / 60) {
    const h = a.hooked
    leapt ||= h.mood === 'leap'
    p.x = p.z = 0
    if (play === 'idle') p.up('tidecall')
    else if (play === 'reel') p.down('tidecall')
    else {
      const bow = h.mood === 'leap' ? play === 'play' : h.load > 0.88
      p.z = bow ? -1 : 0
      p.x = h.mood === 'spent' ? 0 : -h.side
      if (!bow && h.load < 0.76) p.down('tidecall'); else p.up('tidecall')
      if (play === 'stiff' && h.mood === 'leap') p.down('tidecall')
    }
    s.step()
  }
  return { end: a.phase, why: a.why, t, leapt }
}
const many = (n, ...args) => Array.from({ length: n }, () => fight(...args))
const landed = (list) => list.filter((r) => r.end === 'landed').length
for (const [id, kg] of [['grouper', 11], ['tarpon', 34], ['wahoo', 16]]) {
  const r = many(6, id, kg, 3, 'reel')
  say(landed(r) === 0 && r.every((x) => /parts|throws/.test(x.why)), `reel only never lands a ${kg} kg ${id}`, r[0].why)
}
for (const [id, kg] of [['yellowtail', 0.9], ['grouper', 11], ['tarpon', 34]]) {
  const r = many(6, id, kg, 3, 'idle')
  say(landed(r) === 0, `doing nothing loses a ${id}`, `${r[0].why} after ${r[0].t.toFixed(0)} s`)
}
say(landed(many(6, 'yellowtail', 0.9, 0, 'reel')) === 6, 'a small fish forgives reeling')
{
  const good = many(10, 'tarpon', 34, 9, 'play'), stiff = many(10, 'tarpon', 34, 9, 'stiff')
  say(landed(good) >= 8, 'a tarpon played well is landed', `${landed(good)} of 10, ${(good.reduce((a, b) => a + b.t, 0) / 10).toFixed(0)} s, ${good.find((r) => r.why)?.why ?? '-'}`)
  say(good.every((r) => r.leapt || r.end !== 'landed') && stiff.some((r) => /leaps/.test(r.why)), 'a tarpon leaps, and a tight line at the leap throws the hook', `${stiff.filter((r) => /leaps/.test(r.why)).length} of 10 thrown`)
}

// ---- 0.31 ----
// a canoe over deep water with a line just cast: the wait runs in the real tick
function cast(lvl = 3, edit, z = -20) {
  const s = world((j) => { level(j, 'angling', lvl); Object.assign(j, W.place(0, 0, -48)); j.yaw = 0; edit?.(j) }), a = s.water.angling
  s.board(s.j.ship.type, s.j, 0)
  a.start()
  a.float = { x: s.j.x, z: s.j.z + z, y: 0 }
  a.phase = 'fly'
  a.t = 0.9
  s.step()
  return s
}
const until = (s, done, secs = 20) => { let t = 0; for (; t < secs && !done(); t += 1 / 60) s.step(); return t }
{
  const s = cast(), a = s.water.angling
  let seen = null, first = 99, touch = 99, t = 0
  for (; a.phase === 'wait' && t < 20; t += 1 / 60) {
    s.step()
    if (!a.shade.on || a.phase !== 'wait') continue
    const d = W.dist(a.shade, a.float)
    if (!seen) seen = { d, long: a.shade.long, t }
    first = Math.min(first, t)
    touch = Math.min(touch, d)
  }
  const long = a.shade.long
  say(!!seen && seen.d > 3 && touch < 1.3 && t - first > 0.5, 'a shadow circles in to the float before the bite', seen ? `from ${seen.d.toFixed(1)} m to ${touch.toFixed(1)} m over ${(t - first).toFixed(1)} s, ${long.toFixed(2)} m long` : 'none seen')
  s.input.tap('tidecall'); s.step()
  say(a.phase === 'fight' && !!a.hooked && a.hooked.long === long && !a.shade.on, 'the fish that was seen is the fish that takes', a.hooked ? `${a.hooked.fish.id} ${a.hooked.long.toFixed(2)} m` : a.phase)
  say(a.hooked.breath < 0.9, 'a quick strike sets the hook clean', `breath ${a.hooked.breath.toFixed(2)}`)
}
{
  const s = cast(), a = s.water.angling
  until(s, () => a.shade.on)
  const was = W.dist(a.shade, a.float)
  s.input.tap('tidecall'); s.step()
  let away = 0
  for (let k = 0; k < 30; k++) { s.step(); if (a.shade.on) away = Math.max(away, W.dist(a.shade, a.float)) }
  until(s, () => !a.shade.on, 2)
  say(a.phase === 'wait' && away > was && !a.shade.on, 'a strike too soon sends the shadow off', `${was.toFixed(1)} m to ${away.toFixed(1)} m`)
  until(s, () => a.phase === 'take', 30)
  until(s, () => a.phase !== 'take')
  say(a.phase === 'wait' && a.coming === null, 'a missed take lets that fish go')
  s.input.tap('interact'); s.step()
  say(a.phase === 'idle' && !a.shade.on, 'stowing the line leaves the fish')
}
// a given fish on the line, the mood held, the player's answer fixed
function hook(id, kg, edit, z) {
  const s = cast(3, edit, z), a = s.water.angling
  a.coming = { fish: F.fishById(id), kg }
  a.phase = 'take'; a.t = 0.6
  s.input.tap('tidecall'); s.step()
  return s
}
const hold = (s, mood, secs, keys) => {
  const a = s.water.angling, p = s.input
  for (let t = 0; t < secs && a.phase === 'fight'; t += 1 / 60) {
    a.hooked.mood = mood; a.hooked.moodT = 9
    keys(a.hooked, p)
    s.step()
  }
}
{
  const s = hook('tarpon', 34), a = s.water.angling, h = a.hooked
  const out = () => { h.out = 2.4; h.breath = 0.8; s.step() }
  out()
  const one = a.phase === 'fight' && h.rush === 1 && h.out === 4.5 && h.mood === 'run'
  out(); out()
  say(one && a.phase === 'landed', 'a big fish sees the boat and runs again, twice', `rushes ${h.rush}, ${a.phase}`)
  const small = hook('yellowtail', 0.9), b = small.water.angling
  b.hooked.out = 2.4; small.step()
  say(b.phase === 'landed', 'a small one comes straight in', b.phase)
}
{
  const s = hook('marlin', 140), j = s.j, from = { x: j.x, z: j.z }, yaw = s.boatYaw, a = s.water.angling
  hold(s, 'run', 3, (h, p) => { p.z = -1; p.x = 0; h.breath = 1; h.out = 20 })
  const far = W.dist(j, from)
  say(far > 1.5 && W.ground(j) < -1.4, 'a marlin tows the canoe', `${far.toFixed(1)} m in 3 s, bow turned ${Math.abs(W.delta(s.boatYaw, yaw)).toFixed(2)}, ${a.tow.toFixed(1)} m/s`)
  const t = hook('yellowtail', 0.9), was = { x: t.j.x, z: t.j.z }
  hold(t, 'run', 3, (h, p) => { p.z = -1; h.breath = 1; h.out = 20 })
  say(W.dist(t.j, was) < 0.3, 'a yellowtail tows nothing', `${W.dist(t.j, was).toFixed(2)} m`)
}
{
  // the first water off the landing that reads as coral or ledge, with sea enough to lie off it in a canoe
  const P = cast().water.angling
  let spot = null
  for (let r = 40; r < 200 && !spot; r += 3)
    for (let k = -12; k <= 12 && !spot; k++) {
      const p = W.place(0, k * 6, -r)
      if (['reef', 'ledge'].includes(P.habitat(p)) && W.ground(p) < -5 && [8, 14, 20].every((d) => W.ground({ x: p.x, z: p.z + d }) < -2)) spot = p
    }
  const dive = (keys) => {
    const s = hook('grouper', 11), a = s.water.angling
    Object.assign(s.j, { x: spot.x, z: spot.z + 20 })
    s.boatYaw = 0
    a.yaw = 0
    hold(s, 'dive', 8, (h, p) => { h.out = 20; h.off = 0; h.breath = 1; h.wear = 0; h.strain = 0; p.x = p.z = 0; p.up('tidecall'); keys(h, p) })
    return a
  }
  const give = dive((h, p) => { p.z = -1 }), lean = dive((h, p) => { p.z = -1; p.x = -h.side }), reel = dive((h, p) => { p.down('tidecall') })
  say(give.phase === 'lost' && /coral/.test(give.why), 'giving line to a dive over coral cuts it', give.why || `${give.phase} over ${P.habitat(spot)}`)
  say(lean.phase === 'fight' && !/coral/.test(reel.why), 'leaning against it or reeling keeps it off the coral', `${lean.phase} / ${reel.phase} ${reel.why}`)
}
{
  const s = hook('grouper', 11, (j) => { j.settings.difficulty = 'Story' }), a = s.water.angling
  a.hooked.strain = 1.3; s.step()
  say(a.phase === 'fight', 'Story forgives a strained line', a.why || a.phase)
  const late = cast(3, (j) => { j.settings.difficulty = 'Story' }), b = late.water.angling
  b.phase = 'take'; b.t = 1.3; late.step()
  say(b.phase === 'take', 'Story waits longer for the strike', b.phase)
}
{
  const s = cast(), a = s.water.angling, id = s.water.ask(0).fish.id, at = a.float
  const share = () => { let n = 0; for (let k = 0; k < 4000; k++) n += a.pick(at).fish.id === id; return n / 4000 }
  const wanted = share(), real = s.water.ask.bind(s.water)
  s.water.ask = () => ({ ...real(0), fish: { id: 'none' } })
  const plain = share()
  say(wanted > plain * 1.15, 'the fish a harbour asks for bites more', `${id} ${(plain * 100).toFixed(0)}% to ${(wanted * 100).toFixed(0)}%`)
}
// the shadow is there to be read: long enough, dark enough, and she stays in the picture
{
  // over a shoal at its quickest the bite still leaves time to watch the fish come in
  const real = Math.random, q = [{ x: 0, z: 0, r: 1e6, habitat: 'open', site: 0, seed: 1 }]
  const s = world((j) => { level(j, 'angling', 3); Object.assign(j, W.place(0, 0, -48)); j.yaw = 0; j.hour = 7 }), a = s.water.angling
  s.board(s.j.ship.type, s.j, 0); a.start(); a.shoals = () => q
  a.float = { x: s.j.x, z: s.j.z - 20, y: 0 }; a.phase = 'fly'; a.t = 0.9
  Math.random = () => 0; s.step(); Math.random = real
  let shown = 0, dark = 0, low = 0
  for (let t = 0; a.phase === 'wait' && t < 20; t += 1 / 60) {
    s.step()
    if (!a.shade.on || a.phase !== 'wait') continue
    shown += 1 / 60
    dark = Math.max(dark, a.shade.fade)
    // how far below the middle of the picture her chest is, once the lens has settled
    const c = a.shot, view = Math.atan2(c.y - c.ay, Math.hypot(c.ax - c.x, c.az - c.z)), her = Math.atan2(c.y - s.y - 1, Math.hypot(s.j.x - c.x, s.j.z - c.z))
    if (shown > 1) low = Math.max(low, her - view)
  }
  say(shown >= 2.4 && dark >= 0.8, 'a shoal bite still shows its shadow coming in, dark enough to read', `${shown.toFixed(1)} s, opacity ${dark.toFixed(2)}`)
  say(low > 0 && low < 0.43, 'she stays in the picture while the shadow comes', `${low.toFixed(2)} rad under the middle`)
}
{
  // a great ship lies across the run: the fish is held off her planks
  const s = hook('tarpon', 34, undefined, -22), a = s.water.angling, h = a.hooked
  const m = (s.j.moored = { x: s.j.x, z: s.j.z - 28, yaw: Math.PI / 2, type: 4 })
  let inside = 0
  for (let k = 0; k < 240 && a.phase === 'fight'; k++) {
    h.mood = 'run'; h.moodT = 1; h.load = 0.5; h.breath = 1; h.wear = h.slack = h.strain = h.off = 0
    s.step()
    if (a.float.x > m.x - 10 && a.float.x < m.x + 11.9 && Math.abs(a.float.z - m.z) < 4.9) inside++
  }
  say(a.phase === 'fight' && inside === 0, 'a running fish stays out of a great ship', `${inside} ticks inside her, ${a.phase} ${a.why}`)
}
{
  const all = ['flat', 'reef', 'ledge', 'open'].flatMap((h) => [3, 7, 12, 18, 23].map((t) => F.schooling(h, t)))
  say(all.every((l) => l.length && l.every((f) => f.kg[1] < 40 && f.rarity < 3)), 'every shoal has fish to show, none of them giants')
}

process.exit(fails.length ? 1 : 0)

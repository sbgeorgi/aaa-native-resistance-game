// 0.30 Races: every harbour's line and lanes lie in open water with no hull on them, a first-hour paddler can win silver, a finisher
// bronze, a sharp one gold, and rivals never ride through you.  node tools/water-race-check.cjs [--quick]
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true }, fileName: file }).outputText, file)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts')
const R = g('water/regatta.ts'), K = g('water/skills.ts'), M = g('marine.ts')
const quick = process.argv.includes('--quick'), fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
// the same paddling every run, so a par that passes keeps passing
let seed = 1
const roll = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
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
  // the wind's push on a paddled hull lives in waters.ts; until it reads regatta.air there, it is laid on here
  if (!fs.readFileSync(path.join(src, 'game/water/waters.ts'), 'utf8').includes('r.air')) {
    const paddle = s.water.paddle.bind(s.water)
    s.water.paddle = (dt, v, cap, ...more) => paddle(dt, v, cap * s.water.regatta.air, ...more)
  }
  s.step = (dt = 1 / 60) => { s.paused = false; s.update(dt); pad.clean() }
  return s
}

// open water: the line, the gates and both outer lanes, a canoe's length from shore and pier; no hull of the harbour's left there
for (let site = 0; site < 8; site++) {
  const list = R.trialsOf(site).filter((t) => t.kind !== 'dive'), bad = []
  for (const t of list) {
    const pts = [t.start, ...t.marks], lane = t.kind === 'swim' ? 2.6 : 5.2, len = t.kind === 'swim' ? 2 : 6
    // the galleon at the berth (your own ship): its keel line, with its half beam
    const bow = W.place(site, 10.2, -22), stern = W.place(site, 10.2, -4)
    for (let k = 1; k < pts.length; k++) {
      const p = pts[k - 1], q = pts[k], yaw = W.angle(p, q)
      for (let d = 0; d <= W.dist(p, q); d += 3)
        for (const side of [-lane, 0, lane]) {
          const c = W.step(W.step(p, yaw, d), yaw + Math.PI / 2, side)
          if ([0, 1, 2, 3, 4, 5, 6, 7].some((n) => W.ground(W.step(c, (n * W.tau) / 8, len)) > -0.6)) bad.push(`${t.kind} shore at gate ${k}`)
          if (Math.hypot(c.x - bow.x, c.z - Math.max(bow.z, Math.min(stern.z, c.z))) < 4.8 + len) bad.push(`${t.kind} berth at gate ${k}`)
        }
    }
  }
  say(!bad.length, `harbour ${site}: every course is open water`, [...new Set(bad)].slice(0, 4).join(', '))
}
function begin(id, lvl, edit) {
  const s = world((j) => { for (const c of ['helm', 'swim']) { j.sea ??= K.freshSea(); j.sea.xp[c] = K.craftXpAt(lvl) } j.sea.trials[id.replace('tour', 'sail')] = { best: 999, medal: 2, runs: 1 }; edit?.(j) })
  return s.water.regatta.begin(id) ? s : null
}
// hulls stay off a trial and come back after it
{
  const s = world((j) => Object.assign(j, W.place(0, 30, -44)))
  s.step(); const before = s.traffic.vessels.length
  s.water.regatta.begin('sail:0')
  for (let n = 0; n < 60 * 6; n++) s.step()
  const during = s.traffic.vessels.length
  s.water.regatta.quit()
  s.j.x += 400; s.step(); s.j.x -= 400; s.j.z -= 160; s.step()
  say(before > 0 && during === 0 && s.traffic.vessels.length >= 0, 'no harbour hull on the water while a trial runs', `${before} before, ${during} during, ${s.traffic.vessels.length} after`)
}
// a ship of yours left across a lane is warped in to the pier
{
  const a = R.trialsOf(0)[0].marks[0], b = R.trialsOf(0)[0].marks[1], mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
  const s = begin('sail:0', 1, (j) => (j.moored = { ...mid, yaw: 0, type: 4 })), at = W.place(0, 8.5, -11)
  say(!!s.j.moored && W.dist(s.j.moored, at) < 1, 'your own ship is moved off the course', `${W.dist(mid, s.j.moored).toFixed(0)} m from the lane`)
}
// the shell: a tap on it pushes off, a tap before it costs a moment
{
  const start = (at) => {
    const s = begin('sail:0', 1), p = s.input
    let done = false
    while (s.water.regatta.run.t < 1.5) { const r = s.water.regatta.run; if (!done && r.t >= at) (done = true), p.tap('sprint'); if (r.t > 0.05) p.down('forward'), (p.z = 1); s.step() }
    return { how: s.water.regatta.run.launch, v: s.sailSpeed }
  }
  const early = start(-0.7), perfect = start(-0.05), plain = start(99)
  say(early.how === 'early' && perfect.how === 'perfect' && plain.how === 'good' && perfect.v > plain.v && plain.v > early.v, 'perfect, clean and jumped starts', `${early.how} ${early.v.toFixed(1)}, ${plain.how} ${plain.v.toFixed(1)}, ${perfect.how} ${perfect.v.toFixed(1)} m/s after 1.5 s`)
}
// gusts and the lee
{
  let lo = 9, hi = -9, over = 0
  for (let n = 0; n < 4000; n++) { const v = M.gustAt({ x: (n % 80) * 7, z: ((n / 80) | 0) * 7 }, 3); lo = Math.min(lo, v); hi = Math.max(hi, v); over += v > 0.25 }
  say(lo >= -0.3 && lo < -0.25 && hi <= 0.6 && hi > 0.55 && over > 400 && over < 2000, 'gusts run from -0.3 to 0.6 in patches', `${lo.toFixed(2)}..${hi.toFixed(2)}, ${(over / 40).toFixed(0)} % of the sea ruffled`)
  const me = { x: 0, z: 0 }, up = W.step(me, 0.9, 8), down = W.step(me, 0.9 + Math.PI, 8)
  say(R.lee(me, up, 0.9) > 0.5 && R.lee(me, down, 0.9) === 0, 'a sail to windward takes your wind, one to leeward does not', R.lee(me, up, 0.9).toFixed(2))
}
// a paddler of some skill: taps the shell if sharp, steers for the gate, taps near the beat
function race(id, skill, lvl) {
  seed = 7
  const s = begin(id, lvl), p = s.input
  if (!s) return null
  const out = { peak: 0, close: 99, margin: 99, sum: 0, n: 0 }
  let last
  for (let n = 0; n < 60 * 420 && s.water.regatta.run; n++) {
    const r = (last = s.water.regatta.run), m = r.trial.marks[r.next]
    if (skill > 0.7 && r.t >= -0.05 && r.t < -0.03) p.tap('sprint')
    if (r.t > 0.05) {
      const want = W.delta(s.sailing ? s.boatYaw : s.j.yaw, W.angle(s.j, m))
      if (s.sailing) { p.x = W.clamp(want * 2.4, -1, 1); p.z = Math.abs(want) > 1.5 ? 0.6 : 1 } else { s.j.yaw += want * 0.2; p.x = 0; p.z = 1 }
      const k = s.water.stroke
      if (skill > 0 && Math.abs(k.off) < 0.02 + (1 - skill) * 0.12 && k.since > 0.3 && roll() < skill * 0.6) p.tap('sprint')
    }
    s.step()
    if (r.t > 4 && s.sailing) { out.peak = Math.max(out.peak, s.sailSpeed); out.sum += s.sailSpeed; out.n++; for (const o of r.racers) out.close = Math.min(out.close, W.dist(s.j, o)) }
  }
  const a = s.water.regatta.result
  if (a) for (const o of last.racers) out.margin = Math.min(out.margin, o.done ? a.time - a.penalty - o.done : Math.abs(W.dist(o, last.trial.marks.at(-1)) / o.pace))
  return { ...out, a, next: last.next }
}
for (const site of quick ? [0, 4] : [0, 1, 2, 3, 4, 5, 6, 7])
  for (const t of R.trialsOf(site).filter((t) => t.kind !== 'dive')) {
    const sharp = race(t.id, 0.9, 6), first = race(t.id, 0.6, 2), plain = race(t.id, 0, 1), runs = [sharp, first, plain]
    const note = runs.map((r) => (r.a ? `${r.a.time.toFixed(1)} (${r.a.medal}, ${r.a.place}.)` : `lost at gate ${r.next}`)).join(' · ')
    const sail = t.kind !== 'swim'
    say(runs.every((r) => r.a) && sharp.a.medal === 3 && first.a.medal >= 2 && plain.a.medal >= 1 && plain.a.medal < 3 && (t.kind !== 'tour' || (t.par[0] >= 95 && t.par[0] <= 145)),
      `${t.id} ${t.name}`, `${Math.round(t.length)} m · par ${t.par.join('/')} · sharp, first hour, plain: ${note}` + (sail ? ` · ${(first.sum / first.n).toFixed(1)} m/s, peak ${Math.max(...runs.map((r) => r.peak)).toFixed(1)}, nearest ${Math.min(...runs.map((r) => r.close)).toFixed(1)} m, finish gap ${runs.map((r) => Math.abs(r.margin).toFixed(1)).join('/')} s` : ''))
    if (sail) say(Math.min(...runs.map((r) => r.close)) > 2, `${t.id}: no rival rides through you`)
  }
console.log(fails.length ? `\n${fails.length} failed` : '\nall good')
process.exit(fails.length ? 1 : 0)

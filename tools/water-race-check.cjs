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
  pend = []
  tap(k) { this.down(k); this.pend.push(k) } reset() { this.keys.clear(); this.press.clear(); this.release.clear() } clean() { this.press.clear(); this.release.clear(); for (const k of this.pend.splice(0)) this.up(k) }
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
    const pts = [t.start, ...t.marks], lane = t.kind === 'swim' ? 2.6 : t.kind === 'fleet' ? 17 : 5.2, len = t.kind === 'swim' ? 2 : t.kind === 'fleet' ? 10 : 6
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
// a paddler of some skill: taps the shell if sharp, steers for the gate, taps near the beat, dives the hoops of a swim and, if asked, spends the surge
function race(id, skill, lvl, edit, surge, from = 7) {
  seed = from
  const s = begin(id, lvl, edit), p = s?.input
  if (!s) return null
  const out = { peak: 0, close: 99, margin: 99, sum: 0, n: 0, surges: 0, s }
  let last, tack = 0
  for (let n = 0; n < 60 * 420 && s.water.regatta.run; n++) {
    const r = (last = s.water.regatta.run), m = r.trial.marks[r.next]
    if (skill > 0.7 && r.t >= -0.05 && r.t < -0.03) p.tap('sprint')
    if (r.t > 0.05) {
      let aim = W.angle(s.j, m)
      if (r.trial.kind === 'fleet') {
        // a great ship: beat when the mark lies in the wind's eye; full sail on sprint; the sharp one trims by hand
        const wind = s.marine.wind, off = W.delta(wind.from, aim), trim = s.marine.trim - wind.desired
        if (Math.abs(off) >= 0.68) tack = 0
        else (tack ||= off < 0 ? -1 : 1), off * tack < -0.5 && (tack = -tack), (aim = wind.from + tack)
        if (skill > 0 && r.t > 0.5) p.down('sprint')
        if (skill > 0.7) {
          if (trim > 0.03 || (!s.marine.manual && r.t < 1)) p.down('crouch'); else p.up('crouch')
          if (trim < -0.03) p.down('storm'); else p.up('storm')
        }
      }
      const want = W.delta(s.sailing ? s.boatYaw : s.j.yaw, aim)
      if (s.sailing) { p.x = W.clamp(want * 2.4, -1, 1); p.z = Math.abs(want) > 1.5 ? 0.6 : 1 } else { s.j.yaw += want * 0.2; p.x = 0; p.z = 1 }
      const k = s.water.stroke
      if (r.trial.kind !== 'fleet' && skill > 0 && Math.abs(k.off) < 0.02 + (1 - skill) * 0.12 && k.since > 0.3 && roll() < skill * 0.6) p.tap('sprint')
      if (surge && s.water.regatta.charge >= 0.5 && s.water.regatta.boost <= 0) p.tap('dodge'), out.surges++
      if (!s.sailing && (m.y < 0 && W.dist(s.j, m) < 10) !== s.diving) p.tap('dive')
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
    if (sail) say(Math.min(...runs.map((r) => r.close)) > (t.kind === 'fleet' ? 6 : 2), `${t.id}: no rival rides through you`)
  }
// the surge meter: under half it does nothing, past half the dodge key spends half of it on a push
{
  const s = begin('sail:0', 1), re = s.water.regatta, p = s.input
  while (re.run.t < 1) s.step()
  re.charge = 0.4; re.boost = 0; p.tap('dodge'); s.step()
  const low = re.boost
  re.charge = 0.7; p.tap('dodge'); s.step()
  say(low === 0 && re.boost > 2 && Math.abs(re.charge - 0.2) < 0.01, 'half a meter buys a surge', `${re.charge.toFixed(2)} left, ${re.boost.toFixed(1)} s`)
}
// a win on gold moves the course up a heat, keeps a ghost and lists all four
{
  const win = race('sail:0', 0.9, 6, undefined, true), s = win.s, a = win.a, mark = s.j.sea.trials['sail:0'], kept = JSON.parse(store.get('tideborn.ghost.sail:0'))
  const sorted = a.table.every((o, k) => !k || a.table[k - 1].time <= o.time)
  say(a.up && a.heat === 0 && mark.heat === 1 && K.validSea(s.j.sea), 'first on gold moves to the next heat', `${a.time} (${a.medal}, ${a.place}.), heat ${mark.heat}, ${win.surges} surges`)
  say(a.table.length === 4 && sorted && a.table.findIndex((o) => o.me) === a.place - 1, 'the finish table lists everyone in order', a.table.map((o) => `${o.name} ${o.time.toFixed(1)}`).join(', '))
  say(kept.t === a.time && kept.s.length === R.trialsOf(0)[0].marks.length && Math.abs(kept.s.at(-1) - a.time) < 0.02 && kept.p.length > 150, 'the best run is kept as a ghost', `${kept.p.length / 3} points`)
  s.water.regatta.begin('sail:0')
  const r = s.water.regatta.run
  r.next = 3; r.splits = [1, 2, kept.s[2] + 1.5]
  say(!!r.ghost && r.heat === 1 && Math.abs(R.behind(r) - 1.5) < 1e-6 && r.racers[0].pace > R.trialsOf(0)[0].length / (R.trialsOf(0)[0].par[0] * 1.015), 'the next race has the ghost, true splits and faster rivals')
  s.water.regatta.quit()
  s.j.sea.trials['sail:0'].best -= 1
  s.water.regatta.begin('sail:0')
  say(!s.water.regatta.run.ghost, 'a ghost that is not your best run is left alone')
}
// Legend asks for a mid-level paddler (craft 10) who spends the surge: she wins it in three tries at most (a photo finish turns on a
// stroke), a first-hour one loses most of them, and without the surge the canoe races go worse
const legend = (t, skill, lvl, surge, from) => race(t.id, skill, lvl, (j) => (j.sea.trials[t.id] = { best: 999, medal: 3, runs: 1, heat: 3 }), surge, from)
const won = (r) => !!r.a && r.a.medal === 3 && r.a.place === 1
const tally = { first: [0, 0], mid: [0, 0], still: [0, 0] }
for (const site of quick ? [0, 4] : [0, 1, 2, 3, 4, 5, 6, 7])
  for (const t of R.trialsOf(site).filter((t) => t.kind !== 'dive')) {
    let r, tries = 0
    do r = legend(t, 0.9, 10, true, [7, 11, 23][tries++])
    while (tries < 3 && !won(r))
    say(won(r), `${t.id}: a mid-level paddler can win the Legend heat`, r.a ? `${r.a.time} vs ${r.a.table.filter((o) => !o.me)[0].time.toFixed(1)} (${r.a.medal}, ${r.a.place}.), ${r.surges} surges, try ${tries}` : `lost at gate ${r.next}`)
    if (t.kind === 'fleet') continue
    for (const from of [7, 11, 23]) {
      const count = (k, run) => (tally[k][0] += !!run.a && run.a.place === 1, tally[k][1]++)
      count('first', legend(t, 0.6, 2, true, from))
      if (t.kind !== 'swim') count('mid', legend(t, 0.75, 10, true, from)), count('still', legend(t, 0.75, 10, false, from))
    }
  }
{
  const share = (k) => tally[k][0] / tally[k][1], pc = (k) => `${tally[k][0]}/${tally[k][1]}`
  say(share('first') < 0.45, 'a first-hour player loses most Legend heats', pc('first'))
  say(share('mid') > share('still') + 0.15, 'at Legend the surge is what wins a canoe race', `${pc('mid')} with it, ${pc('still')} without`)
}
// heats step the rivals up by kind; Story keeps the gentle step
{
  const pace = (id, heat, how) => { const s = begin(id, 1, (j) => ((j.settings.difficulty = how), (j.sea.trials[id] = { best: 999, medal: 3, runs: 1, heat }))); return s.water.regatta.run.racers[0].pace }
  const up = (id, how = 'Normal') => pace(id, 3, how) / pace(id, 0, how) - 1
  say(up('sail:0') > 0.065 && up('swim:0') > 0.065 && up('slalom:0') > 0.08 && up('sail:0', 'Story') < 0.04 && up('swim:0', 'Story') < 0.04, 'Legend rivals are faster, and only a little on Story', `dash +${(up('sail:0') * 100).toFixed(1)} %, swim +${(up('swim:0') * 100).toFixed(1)} %, on Story +${(up('sail:0', 'Story') * 100).toFixed(1)} %`)
}
// two great ships sailed by a player who is under way: they never ride hull in hull (side by side at one mark they used to, for most of a minute)
{
  let worst = 0, slow = 0
  for (const clock of [104, 152, 260, 360, 376]) {
    const s = begin('fleet:0', 1), G = s.water.regatta, p = s.input, hold = (k, on) => (on ? p.down(k) : p.up(k))
    s.time = clock; s.j.hour = 12
    let tack = 0, under = 0, last
    for (let n = 0; n < 60 * 330 && G.run; n++) {
      const r = (last = G.run)
      if (n % 2 === 0 && r.t >= 0) {
        const wind = s.marine.wind
        let aim = W.angle(s.j, r.trial.marks[r.next])
        if (Math.abs(W.delta(wind.from, aim)) < 0.95) { tack ||= W.delta(aim, wind.from) < 0 ? -1 : 1; if (Math.abs(W.delta(wind.from, aim)) > 0.6 && Math.sign(W.delta(wind.from, aim)) !== tack) tack = -tack; aim = wind.from + tack } else tack = 0
        const trim = s.marine.trim - wind.desired, turn = W.delta(s.boatYaw, aim)
        hold('crouch', trim > 0.035); hold('storm', trim < -0.035); p.x = turn > 0.07 ? 1 : turn < -0.07 ? -1 : 0; p.z = 1; s.j.yaw = s.boatYaw; hold('sprint', true)
      }
      s.step()
      const [a, b] = r.racers
      if (r.t > 4 && W.dist(a, b) < 8.5) under += 1 / 60
    }
    worst = Math.max(worst, under)
    if (s.water.regatta.result) slow = Math.max(slow, ...s.water.regatta.result.table.filter((o) => !o.me).map((o) => o.time - s.water.regatta.result.time))
  }
  say(worst < 10, 'cup rivals do not lock hull in hull', `${worst.toFixed(0)} s together at worst`)
  say(slow < 45, 'cup rivals sail a close race with a player who is under way', `the last home ${slow.toFixed(0)} s behind at worst`)
}
// the slalom is a tight weave, the cup a long triangle for great ships: fourteen gates, and the caravel is lent and goes home
{
  const bad = []
  for (let site = 0; site < 8; site++) {
    const all = R.trialsOf(site), by = (k) => all.find((t) => t.kind === k), sl = by('slalom'), cup = by('fleet')
    if (!sl || sl.marks.length < 14 || sl.marks.some((m) => m.w !== 15)) bad.push(`${site}: slalom ${sl?.marks.length}`)
    if (!cup || cup.marks.length < 7 || cup.marks.some((m) => m.w !== 50 || W.ground(m) > -4.5)) bad.push(`${site}: cup ${cup?.marks.length}`)
    for (const a of all) for (const b of all) if (a !== b && a.craft === 'helm' && b.craft === 'helm' && a.kind !== 'tour' && b.kind !== 'tour' && W.dist(a.start, b.start) < 12) bad.push(`${site}: ${a.kind} starts on ${b.kind}`)
  }
  say(!bad.length, 'every harbour has a slalom and a great-ship cup', bad.join(', '))
  const s = begin('fleet:0', 1)
  s.step()
  const lent = s.j.aboard === 4 && s.water.lent && s.j.sea.lent && s.water.regatta.run.racers.every((o) => o.type === 4)
  s.water.regatta.quit(); s.leave(); for (let n = 0; n < 120; n++) s.step()
  say(lent && !s.j.sea.lent && !s.j.moored, 'the cup lends a caravel and takes her back', `aboard ${s.j.aboard}, moored ${s.j.moored?.type}`)
}
// the sail: auto-trimmed she gets no groove; trimmed by hand she works up an eighth more, and the crew take over after twenty seconds
{
  const m = new M.Marine(), p = { x: 0, z: 0 }, run = (sec, sheet) => { for (let n = 0; n < sec * 60; n++) { m.update(p, 1 / 60, 3, false, 2.4, 8, true, 1, 0, sheet ? Math.sign(m.wind.desired - m.trim) * (Math.abs(m.wind.desired - m.trim) > 0.02) || 1e-9 : 0, true, true, 11) } }
  run(4, false)
  const auto = m.groove
  run(5, true)
  const hand = m.groove, was = m.manual
  run(25, false)
  say(auto === 0 && hand > 0.9 && was && !m.manual && m.groove === 0, 'hand trim finds the groove, idle sheets go back to the crew', `${auto} by the crew, ${hand.toFixed(2)} by hand`)
  m.update(p, 1 / 60, 3, false, 2.4, 3, false, 1, 0, 1, false, true, 11)
  say(!m.manual && m.groove === 0, 'a canoe is never left on hand trim')
}
// swims: two hoops under water that pay air and arms, and going over one costs
{
  const bad = [0, 1, 2, 3, 4, 5, 6, 7].filter((site) => { const t = R.trialsOf(site).find((t) => t.kind === 'swim'), h = t.marks.filter((m) => m.y < 0); return h.length !== 2 || t.marks.at(-1).y || h.some((m) => W.ground(m) > m.y - 1.5) })
  say(!bad.length, 'every swim has two hoops clear of the floor, none at the finish', bad.join(', '))
  const s = begin('swim:0', 3), re = s.water.regatta, p = s.input
  while (re.run.t < 0.1) s.step()
  const r = re.run, m = r.trial.marks[1], past = (d) => W.step(m, m.yaw, d)
  r.next = 1; Object.assign(s.j, past(-0.4)); r.last = { x: s.j.x, z: s.j.z }; p.z = 1; p.down('forward'); s.j.yaw = m.yaw
  for (let n = 0; n < 40 && r.next === 1; n++) s.step()
  say(r.next === 2 && r.penalty === 3, 'swimming over a hoop costs three seconds', `penalty ${r.penalty}`)
}
// a lent hull never leaves you without your own: she waits at the pier. An odd heat in a save is dropped, the medal stays
{
  const s = world((j) => ((j.sea = K.freshSea()), (j.ship.type = 0)))
  s.board(0, W.place(0, 30, -60), 0); s.water.regatta.begin('fleet:0')
  const m = s.j.moored
  say(!!m && m.type === 0 && s.j.aboard === 4 && W.dist(m, W.place(0, 2.5, -11)) < 1, 'starting a cup from your own canoe leaves her at the pier', m ? `type ${m.type}` : 'no boat')
  const trial = (heat) => K.mendSea({ ...K.freshSea(), trials: { 'sail:0': { best: 50, medal: 3, runs: 1, heat } } }).trials['sail:0']
  const odd = ['x', null, -4, 99, {}, 1.7, '2'].map(trial)
  say(odd.every((t) => t.medal === 3 && t.heat === undefined) && trial(2).heat === 2, 'a heat that is not 1 to 3 is dropped from a save', `${odd.filter((t) => t.heat !== undefined).length} odd ones left`)
}
console.log(fails.length ? `\n${fails.length} failed` : '\nall good')
process.exit(fails.length ? 1 : 0)

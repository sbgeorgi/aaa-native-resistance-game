// 0.29 The water, played: a bot paddles every regatta, swims, dives, fishes and fights in the real simulation (no renderer) and fails when a
// course cannot be finished, a medal is out of reach or a mechanic stops working.  node tools/water-check.cjs [--quick] [--only=tour:2]
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true }, fileName: file }).outputText, file)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh, validJourney } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts')
const R = g('water/regatta.ts'), K = g('water/skills.ts'), F = g('water/species.ts'), G = g('water/gunnery.ts')
const only = process.argv.find((v) => v.startsWith('--only='))?.slice(7), quick = process.argv.includes('--quick'), fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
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

// a paddler of some skill: steers for the gate, taps near the beat
function race(id, skill, lvl, edit) {
  const s = world((j) => { level(j, 'helm', lvl); level(j, 'swim', lvl); level(j, 'dive', lvl); (j.sea.trials[id.replace('tour', 'sail')] = { best: 99, medal: 2, runs: 1 }); edit?.(j) }), p = s.input
  if (!s.water.regatta.begin(id)) return null
  let last = null, dove = false
  for (let n = 0; n < 60 * 420 && s.water.regatta.run; n++) {
    const r = s.water.regatta.run, m = r.trial.marks[Math.min(r.next, r.trial.marks.length - 1)]
    last = r
    if (r.t > 0.05) {
      const want = W.delta(s.sailing ? s.boatYaw : s.j.yaw, W.angle(s.j, m))
      if (s.sailing) { p.x = W.clamp(want * 2.4, -1, 1); p.z = Math.abs(want) > 1.5 ? 0.6 : 1 } else { s.j.yaw += want * 0.2; p.x = 0; p.z = 1 }
      if (r.trial.kind === 'dive') {
        if (m.y < 0 && !s.diving) p.tap('dive')
        if (m.y === 0 && s.diving) p.tap('dive')
        if (s.diving && s.y < m.y - 0.6) p.down('jump'); else p.up('jump')
      }
      const k = s.water.stroke
      if (skill > 0 && Math.abs(k.off) < 0.02 + (1 - skill) * 0.12 && k.since > 0.3 && Math.random() < skill * 0.6) p.tap('sprint')
    }
    s.step()
  }
  return { r: s.water.regatta.result, s, last }
}
const sites = quick ? [0, 4] : [0, 1, 2, 3, 4, 5, 6, 7]
for (const site of sites)
  for (const t of R.trialsOf(site)) {
    if ((quick && t.kind === 'tour') || (only && !t.id.includes(only))) continue
    const dry = t.marks.filter((m) => W.ground(m) > (t.kind === 'swim' ? -1 : -1.6)).length, good = race(t.id, 0.9, 6), plain = race(t.id, 0, 1), a = good?.r, b = plain?.r
    say(!!a && a.medal >= 1 && !dry, `${t.id} ${t.name}`, `${Math.round(t.length)} m · par ${t.par.join('/')} · in rhythm ${a ? a.time.toFixed(1) + ' (' + a.medal + ')' : 'never, gate ' + good?.last?.next + '/' + t.marks.length} · plain ${b ? b.time.toFixed(1) + ' (' + b.medal + ')' : 'never'}${dry ? ' · ' + dry + ' dry' : ''}`)
  }
if (only) process.exit(fails.length ? 1 : 0)
// rhythm pays
{
  const a = race('sail:0', 1, 1)?.r?.time, b = race('sail:0', 0, 1)?.r?.time
  say(a && b && a < b * 0.95, 'a paddler on the beat beats one who only holds the key', `${a} against ${b}`)
}
// fishing: a careful angler lands most of what bites, a careless one loses it
function fish(careful, lvl) {
  const s = world((j) => { level(j, 'angling', lvl); Object.assign(j, W.place(0, 0, -13)); j.yaw = 0 }), p = s.input, a = s.water.angling, out = { landed: 0, lost: 0, kinds: new Set(), s }
  a.start()
  for (let n = 0; n < 60 * 700; n++) {
    const was = a.phase
    if (a.phase === 'ready') p.down('tidecall')
    if (a.phase === 'aim' && a.power > 0.85) p.up('tidecall')
    if (a.phase === 'take' && a.t > 0.25) p.tap('tidecall')
    if (a.phase === 'fight' && a.hooked) {
      const h = a.hooked
      p.x = careful && h.mood !== 'spent' ? -h.side : 0
      p.z = careful && (h.mood === 'leap' || h.load > 0.88) ? -1 : 0
      if (!careful || (h.load < 0.76 && h.mood !== 'leap')) p.down('tidecall'); else p.up('tidecall')
    } else if (a.phase !== 'aim' && a.phase !== 'ready' && a.phase !== 'take') { p.up('tidecall'); p.x = p.z = 0 }
    s.step()
    if (was === 'fight' && a.phase === 'landed') out.landed++, out.kinds.add(a.last.fish.id)
    if (was === 'fight' && a.phase === 'lost') out.lost++, (out.why = a.why)
  }
  return out
}
{
  const a = fish(true, 3), b = fish(false, 3)
  say(a.landed >= 6 && a.landed > a.lost, 'a careful angler lands fish', `${a.landed} landed, ${a.lost} lost (${a.why ?? '-'}), ${[...a.kinds].join(' ')}, angling ${a.s.water.level('angling')}`)
  say(b.landed / (b.landed + b.lost || 1) < a.landed / (a.landed + a.lost), 'holding the reel down loses more', `${b.landed} landed, ${b.lost} lost (${b.why ?? '-'})`)
  say(validJourney(JSON.parse(JSON.stringify({ ...a.s.j, roam: undefined }))), 'the save with a sea record is valid')
}
// ballistics: the arc lands where it is laid
for (const r of [30, 60, 100]) say(Math.abs(G.reach(G.elevate(r)) - r) < 0.6, `a gun laid for ${r} m reaches ${G.reach(G.elevate(r)).toFixed(1)} m`)
const chance = Math.random
// a hunt can be won by turning the broadside, and the corsairs hurt you while it lasts
for (const [site, tier] of [[0, 1], [0, 2], [2, 3]]) {
  // shot fall, holes and fires are chance: the same throws every run, or the check is a coin toss
  let seed = 97 * tier + site
  Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const s = world((j) => { level(j, 'gunnery', 3); j.sea.trials[`hunt:${site}`] = { best: 1, medal: tier - 1, runs: 1 }; Object.assign(j, W.place(site, 0, -6)) }), p = s.input, w = s.water
  w.hunt(site)
  const hull = s.j.hull
  let low = hull, n = 0
  for (; n < 60 * 300 && s.combat.live.length && s.sailing; n++) {
    const m = s.combat.nearest, d = W.dist(s.j, m), to = W.delta(s.boatYaw, W.angle(s.j, m)), side = to > 0 ? 1 : -1, off = d > 60 ? 0.5 : d < 30 ? 2 : 1.45
    p.z = 1; p.x = W.clamp((to - off * side) * 2, -1, 1)
    const key = side < 0 ? 'sunburst' : 'call', bank = side < 0 ? 0 : 1
    if (!w.guns.reload[bank] && Math.abs(Math.abs(to) - Math.PI / 2) < 0.4 && d < 80 && !w.guns.aiming) p.down(key)
    if (w.guns.aiming && ((w.guns.held > 0.3 && Math.abs(w.guns.range - d) < 4) || w.guns.held > 4)) p.up(w.guns.aiming < 0 ? 'sunburst' : 'call')
    s.step(); low = Math.min(low, s.j.hull)
  }
  for (let k = 0; k < 120; k++) s.step()
  say((s.j.sea.trials[`hunt:${site}`]?.medal ?? 0) >= tier && low < hull, `corsair hunt ${tier} at ${W.islands[site].name}`, `${(n / 60).toFixed(0)} s, hull ${hull} to ${Math.round(low)}, ${w.guns.hits} hits, gunnery ${w.level('gunnery')}`)
  Math.random = chance
}
// breath: resting first buys time, and a quiet diver outlasts a sprinting one
{
  const dive = (rest, sprint) => {
    const s = world((j) => { level(j, 'dive', 3); Object.assign(j, W.place(4, 120, -230)) }), p = s.input
    for (let k = 0; k < 60 * (rest ? 5 : 0.2); k++) s.step()
    p.tap('dive'); let n = 0
    for (; n < 60 * 240; n++) { if (sprint) p.down('sprint'); p.z = sprint ? 1 : 0; if (sprint) s.j.yaw += 0.02; s.combat.mobs = []; s.step(); if (s.breath <= 0 || (n > 200 && !s.diving)) break }
    return n / 60
  }
  const a = dive(true, false), b = dive(false, false), c = dive(false, true)
  say(a > b + 5 && b > c, 'breath: rested, plain, sprinting', `${a.toFixed(0)} / ${b.toFixed(0)} / ${c.toFixed(0)} s`)
}
// the hub: one dive pays once, side quests count only once asked, a damaged record keeps what still reads
{
  const s = world((j) => Object.assign(j, W.place(4, 120, -230))), p = s.input; let paid = 0
  const gain = s.water.gain.bind(s.water); s.water.gain = (c, n, q) => { if (c === 'dive') paid++; gain(c, n, q) }
  p.tap('dive'); for (let k = 0; k < 60 * 5; k++) { s.combat.mobs = []; s.step() }
  s.breath = 0.2; s.water.air = 0; for (let k = 0; k < 60 * 12; k++) { s.combat.mobs = []; s.step() }
  say(paid === 0 && s.y > -1.8, 'dive: a blackout pays nothing', `paid ${paid} times`)
  p.tap('dive'); for (let k = 0; k < 60 * 5; k++) { s.combat.mobs = []; s.step() }
  p.tap('dive'); for (let k = 0; k < 60 * 8; k++) { s.combat.mobs = []; s.step() }
  say(paid === 1, 'dive: up with breath pays once', `paid ${paid} times`)
  const J = g('water/jobs.ts'), job = J.jobsOf(0)[0]
  s.water.note({ kind: 'fish', id: 'yellowtail', kg: 1 }); const before = s.j.sea.jobs[job.id]
  s.water.readBoard(0); for (let k = 0; k < job.goal; k++) s.water.note({ kind: 'fish', id: 'yellowtail', kg: 1 })
  say(before === undefined && s.j.sea.jobs[job.id] === -1 && validJourney(s.j), 'side quest: asked, counted, paid')
  const bad = structuredClone(s.j.sea); bad.trials = { 'sail:0': { best: 40, medal: 3, runs: 2 }, 'swim:0': { best: 'x', medal: 1, runs: 1 } }; bad.rank = -4
  const kept = K.mendSea(bad)
  say(K.validSea(kept) && kept.trials['sail:0'].medal === 3 && !kept.trials['swim:0'] && kept.xp.dive === s.j.sea.xp.dive && K.mendSea(undefined) === undefined && K.mendSea('x') === undefined, 'save: a damaged record keeps its good parts')
}
// the shore: the water is found without being told
{
  const near = W.place(0, -7.4, -30), s = world((j) => { Object.assign(j, near); j.sea = K.freshSea(); j.sea.xp.swim = 9 })
  let said = 0, id = -1
  for (let k = 0; k < 1200; k++) { s.combat.mobs = []; s.step(); if (s.notice.id !== id && ((id = s.notice.id), /harbour board on any pier/.test(s.notice.title))) said++ }
  say(said === 1, 'hint: said once, practice XP does not silence it', `${said}`)
  const read = world((j) => Object.assign(j, near)); read.water.readBoard(0)
  for (let k = 0; k < 300; k++) read.step()
  say(!read.recent.some((t) => /harbour board on any pier/.test(t)), 'hint: silent once a board has been read')
}
{
  const off = [], shut = []
  for (let site = 0; site < 8; site++) for (const t of R.trialsOf(site)) {
    const s = world((j) => Object.assign(j, { x: t.start.x, z: t.start.z })), wet = t.craft !== 'helm'
    if (wet) (s.warp(t.start, t.start.yaw), (s.y = s.surface(t.start) - 0.74), (s.swimming = true))
    else s.board(0, t.start, t.start.yaw)
    for (let k = 0; k < 4; k++) { s.combat.mobs = []; s.step() }
    const label = s.prompt?.label ?? ''
    const pin = s.water.pins(120, site).find((p) => p.id === `start:${t.id}`)
    // shut: it says why, on the toast and the chart, and leaves E to the boat
    if (t.kind === 'tour') { if (label.startsWith(t.name) || !s.recent.some((v) => /Silver in the dash/.test(v)) || !/Silver/.test(pin?.label ?? '')) shut.push(`${t.id}: ${label}`) }
    else if (!label.startsWith(t.name)) off.push(`${t.id}: ${label || 'no prompt'}`)
    if (!s.water.pins(120, site).some((p) => p.id === `start:${t.id}` && p.kind === 'trial')) off.push(`${t.id}: no pin`)
    if (!label.startsWith(t.name)) continue
    s.prompt.use()
    if (s.water.regatta.run?.trial.id !== t.id) off.push(`${t.id}: E did not start it`)
  }
  say(!off.length, 'start posts: E at every start of every harbour begins it', off.join('; '))
  say(!shut.length, 'start posts: a shut tour says what opens it', shut.join(', '))
}
{
  // during a story beat on the water the posts are silent
  const t = R.trialsOf(0)[0], at = (mission) => {
    const s = world((j) => Object.assign(j, { mission, beat: mission ? 0 : 3, x: t.start.x, z: t.start.z }))
    s.board(0, t.start, t.start.yaw)
    for (let k = 0; k < 4; k++) { s.combat.mobs = []; s.step() }
    return { task: s.task?.kind, said: s.water.storyAfloat, offer: (s.water.prompt()?.label ?? '').startsWith(t.name) }
  }
  const story = at(0), after = at(3)
  say(story.task === 'race' && story.said && !story.offer && !after.said && after.offer, 'start posts: silent while the story sails', JSON.stringify([story, after]))
  // accepting one sea errand takes on its job and no other; a post start takes on only what a race counts for
  const s = world((j) => Object.assign(j, W.place(0, 0, -6))), E = g('errand-list.ts')
  s.errands.accept(E.errands().find((q) => q.id === 'sea_helm'))
  const one = Object.keys(s.j.sea.jobs)
  s.board(0, t.start, t.start.yaw); s.step(); s.water.prompt()?.use()
  say(one.join() === 'helm:0' && s.water.regatta.run && Object.keys(s.j.sea.jobs).join() === 'helm:0', 'a sea errand and a post start take on their own job only', JSON.stringify([one, s.j.sea.jobs]))
  // the courses come one a call, the same as all at once
  delete require.cache[require.resolve(path.join(src, 'game', 'water/regatta.ts'))]
  const L = g('water/regatta.ts'), n = []
  while (L.layNext(7)) n.push(L.laidOf(7).length)
  say(n[0] === 1 && n.every((v, k) => !k || v - n[k - 1] <= 1) && L.laidOf(7).length === 6, 'courses: laid one a call at most', `${n.length} calls`)
}
{
  const foe = (runs, heat, difficulty) => {
    const s = world((j) => { j.sea = K.freshSea(); if (difficulty) j.settings.difficulty = difficulty; if (runs) j.sea.trials['hunt:0'] = { best: 60, medal: 3, runs, heat } })
    const gold = s.water.bounty(0), bold = s.water.bolder(0); s.water.hunt(0)
    return { gold, hp: s.combat.mobs[0].max, power: s.combat.mobs[0].power, bold, s }
  }
  const a = foe(2), old = foe(30), b = foe(4, 1), c = foe(9, 2), story = foe(9, 2, 'Story'), note = (x) => JSON.stringify({ ...x, s: undefined })
  say(a.bold === 0 && old.bold === 0 && old.hp === a.hp && old.gold === a.gold, 'hunt: a save from before starts at the bottom', note(old))
  say(b.bold === 1 && c.bold === 2 && c.hp === Math.round(a.hp * 1.1) && b.hp > a.hp && c.power >= b.power && c.gold === Math.round(a.gold * 1.2), 'hunt: repeats grow, two small steps at most', note(c))
  say(story.bold === 0 && story.hp === a.hp, 'hunt: Story never grows', note(story))
  const won = (runs, heat) => { const { s } = foe(runs, heat); s.water.huntWon('hunt_0_3'); return s.water.save.trials['hunt:0'].heat ?? 0 }
  say(won(0) === 0 && won(1) === 0 && won(2) === 1 && won(5, 1) === 2 && won(9, 2) === 2, 'hunt: each win after the second is a step, up to two')
  const { s } = foe(9, 2)
  s.water.guns.beaten(); s.paused = false; s.update(1 / 60)
  say(s.water.save.trials['hunt:0'].heat === 1, 'hunt: a loss takes a step back')
}
console.log(fails.length ? `\n${fails.length} failed` : '\nall good')
process.exit(fails.length ? 1 : 0)

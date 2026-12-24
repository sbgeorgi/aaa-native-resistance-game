// 0.30 Fights between boats: hunts take a while and can be lost, a struck corsair waits to be boarded, captains leave cargo and a trophy.
// node tools/water-ships-check.cjs [--table]
const fs = require('fs'), path = require('path'), ts = require('typescript'), Module = require('module')
const src = path.join(__dirname, '..', 'src')
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true, resolveJsonModule: true }, fileName: file }).outputText, file)
const resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(src, id.slice(2)) : id, ...rest) }
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const g = (n) => require(path.join(src, 'game', n))
const { Simulation } = g('simulation.ts'), { fresh, validJourney } = g('journey.ts'), { defaults } = g('catalog.ts'), W = g('world.ts'), K = g('water/skills.ts')
const table = process.argv.includes('--table'), fails = [], say = (ok, name, note = '') => { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (note ? '  ' + note : '')); if (!ok) fails.push(name) }
let seed = 1
Math.random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
class Pad {
  keys = new Set(); press = new Set(); release = new Set(); x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; flick = { x: 0, z: 0 }; axis = { x: 0, z: 0 }
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  down(k) { if (!this.keys.has(k)) this.press.add(k); this.keys.add(k) } up(k) { if (this.keys.delete(k)) this.release.add(k) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() } clean() { this.press.clear(); this.release.clear() }
}
function world(site, tier, gunnery = 3, heat) {
  const j = fresh({ ...defaults }), pad = new Pad()
  j.sea = K.freshSea(); j.sea.xp.gunnery = K.craftXpAt(gunnery); j.sea.trials[`hunt:${site}`] = { best: 1, medal: tier - 1, runs: heat ? 4 : 1, heat }
  j.mission = 3; Object.assign(j, W.place(site, 0, -6))
  const s = new Simulation(j, pad, () => {})
  s.step = (dt = 1 / 60) => { s.paused = false; s.update(dt); pad.clean() }
  s.water.hunt(site)
  return s
}
// how: 'idle' never touches the guns, 'gunner' turns the broadside and fires, 'sailor' also braces for each volley and patches
function hunt(site, tier, how, gunnery, heat) {
  const s = world(site, tier, gunnery, heat), p = s.input, G = s.water.guns, hull = s.j.hull
  let stuck = 0, back = 0
  let n = 0, struck = 0, low = hull, fired = 0, hurt = 0, was = hull
  for (; n < 60 * 420 && s.combat.live.length && s.sailing; n++) {
    const live = s.combat.live, m = live.filter((o) => !G.ship(o).struck).sort((a, b) => W.dist(s.j, a) - W.dist(s.j, b))[0] ?? live[0]
    const d = W.dist(s.j, m), to = W.delta(s.boatYaw, W.angle(s.j, m)), side = to > 0 ? 1 : -1, off = d > 60 ? 0.5 : d < 30 ? 2 : 1.45
    if (how !== 'idle') {
      p.z = 1; p.x = W.clamp((to - off * side) * 2, -1, 1)
      const key = side < 0 ? 'sunburst' : 'call', bank = side < 0 ? 0 : 1
      if (!G.reload[bank] && Math.abs(Math.abs(to) - Math.PI / 2) < 0.4 && d < 80 && !G.aiming && !G.ship(m).struck) p.down(key)
      if (G.aiming && ((G.held > 0.3 && Math.abs(G.range - d) < 4) || G.held > 4)) p.up(G.aiming < 0 ? 'sunburst' : 'call')
    }
    if (how === 'sailor') {
      if (live.some((o) => o.wind > 0 && o.wind < 0.15) || G.balls.some((b) => b.by)) p.down('jump')
      else if (!G.mine.fire) p.up('jump')
      if (n % 120 === 0 && (s.j.hull < hull * 0.6 || G.mine.holes > 1) && s.j.inventory.part) p.down('eat'), p.up('eat')
      // alongside a struck ship: take her
      const prize = G.alongside()
      if (live.every((o) => G.ship(o).struck)) {
        const o = live[0], a = W.angle(s.j, o)
        p.x = W.clamp(W.delta(s.boatYaw, a) * 2, -1, 1); p.z = W.dist(s.j, o) > 18 ? 1 : 0
        if (prize) s.combat.grapple()
      }
    }
    // back off a shoal as a player would
    if (heat) { stuck = s.sailSpeed < 0.8 && p.z > 0 ? stuck + 1 : 0; if (stuck > 180) (back = 150), (stuck = 0); if (back > 0) back--, (p.z = -1), (p.x = 1) }
    struck = Math.max(struck, live.filter((o) => G.ship(o).struck).length)
    const queued = s.water.guns.balls.length
    s.step()
    fired += G.balls.filter((b) => b.by && b.age < 0.02).length
    if (s.j.hull < was - 1) hurt++
    was = s.j.hull; low = Math.min(low, s.j.hull)
  }
  if (process.argv.includes('--why') && s.combat.live.length) for (const o of s.combat.live) { const v = G.ship(o); console.log(' left', o.name, Math.round(o.hp), v.struck, Math.round(W.dist(s.j, o)), v.flee, v.sails.toFixed(2), s.sailSpeed.toFixed(1), Math.round(s.floor(o)), Math.round(s.floor(s.j))) }
  for (let k = 0; k < 200; k++) s.step()
  return { s, won: (s.j.sea.trials[`hunt:${site}`]?.medal ?? 0) >= tier, t: n / 60, hull, left: Math.round(low), struck, fired, hurt }
}
if (table) {
  for (const [site, tier] of [[0, 1], [0, 2], [1, 3], [2, 3], [0, 3]]) for (const how of ['idle', 'gunner', 'sailor']) {
    const rows = []
    for (const k of [1, 2, 3]) { seed = 977 * k + site * 31 + tier; const r = hunt(site, tier, how); rows.push(`${r.won ? 'won ' : r.s.sailing ? 'open' : 'lost'} ${r.t.toFixed(0)}s ${r.left}/${r.hull} s${r.struck} balls ${r.fired} blows ${r.hurt}`) }
    console.log(`site ${site} tier ${tier} ${how.padEnd(7)} ${rows.join(' | ')}`)
  }
  process.exit(0)
}
{
  seed = 5
  const r = hunt(0, 1, 'sailor')
  say(r.won && r.t > 40 && r.t < 150, 'hunt I: a sailor wins, and not at once', `${r.t.toFixed(0)} s, hull ${r.left}/${r.hull}`)
  seed = 9
  const idle = hunt(0, 1, 'idle')
  say(!idle.won && !idle.s.sailing && !idle.s.combat.live.length && idle.t > 40, 'hunt I: a ship that never fires is beaten, and the corsairs leave', `${idle.t.toFixed(0)} s`)
  say(!idle.s.swimming && W.dist(idle.s.j, idle.s.water.board(0)) < 4 && idle.s.j.hp > 0, 'a loss costs little: ashore at the harbour board')
}
{
  seed = 11
  const r = hunt(0, 2, 'sailor'), sea = r.s.j.sea
  say(r.won && r.t > 80, 'hunt II: a named captain falls in a real duel', `${r.t.toFixed(0)} s, hull ${r.left}/${r.hull}`)
  say(Object.keys(sea.trials).some((k) => k.startsWith('captain:')), 'the captain is remembered for her trophy')
  say(validJourney(JSON.parse(JSON.stringify({ ...r.s.j, roam: undefined }))) && K.validSea(sea), 'the save with a beaten captain is valid')
  const G = r.s.water.guns, afloat = G.cargo.length
  if (afloat) { const gold = r.s.j.gold; Object.assign(r.s.j, { x: G.cargo[0].x, z: G.cargo[0].z }); r.s.step(); say(G.cargo.length < afloat && r.s.j.gold > gold, 'cargo is taken by sailing over it', `${afloat} afloat`) }
  else say(false, 'a beaten captain leaves cargo afloat')
}
{
  seed = 21
  const s = world(0, 2), G = s.water.guns, m = s.combat.live[0], v = G.ship(m)
  s.step()
  say(!!v.captain && m.name !== 'Corsair nao', 'hunt II is commanded by a named captain', `${v.captain}, ${m.name}`)
  for (let k = 0; k < 40 && !v.struck; k++) s.combat.hit(m, m.max * 0.1, 0, 0, true)
  say(v.struck && m.hp > 0, 'she strikes before she can sink', `hull ${Math.round(m.hp)}/${m.max}`)
  for (let k = 0; k < 60 * 25; k++) { s.j.hull = 9999; s.step() }
  say(m.hp > 0 && G.boardable(m), 'a struck ship is still afloat after 25 s')
  Object.assign(s.j, { x: m.x + 15, z: m.z }); const parts = s.j.inventory.part ?? 0
  say(G.alongside() === m, 'she can be boarded from 15 m')
  s.combat.grapple()
  for (let k = 0; k < 10; k++) s.step()
  say(m.hp === 0 && (s.j.inventory.part ?? 0) > parts, 'boarding her gives the richer prize')
}
{
  seed = 31
  const s = world(0, 2), G = s.water.guns, [a] = s.combat.live, v = G.ship(a)
  v.sails = 0.02; v.rudder = 0.1
  const at = { x: a.x, z: a.z }; let turned = 0, last = a.yaw
  for (let k = 0; k < 60 * 12; k++) { s.j.hull = 9999; s.step(); turned += Math.abs(W.delta(last, a.yaw)); last = a.yaw }
  say(W.dist(at, a) < 30 && turned > 0.3, 'dismasted and rudderless she can only wallow round', `${W.dist(at, a).toFixed(0)} m, turned ${turned.toFixed(1)} rad`)
}
{
  // one broadside into her side with each shot: each is best at one thing
  const volley = (shot) => {
    seed = 41
    const s = world(0, 2), G = s.water.guns, m = s.combat.live[0]
    s.step()
    const v = G.ship(m), hp = m.hp, rig = shot === 'chain'
    for (let k = 0; k < (shot === 'grape' ? 18 : 6); k++) G.strike({ x: m.x, z: m.z, y: s.surface(m) + 1, vx: Math.cos(m.yaw) * 60, vy: 0, vz: Math.sin(m.yaw) * 60, shot, dmg: shot === 'grape' ? 6 : 20, age: 1, hot: false }, m, v, rig ? 'rig' : 'hull')
    return { hull: hp - m.hp, sails: 1 - v.sails, crew: 1 - v.crew }
  }
  const round = volley('round'), chain = volley('chain'), grape = volley('grape'), f = (o) => `hull ${o.hull.toFixed(0)}, sails ${o.sails.toFixed(2)}, crew ${o.crew.toFixed(2)}`
  say(round.hull > chain.hull && round.hull > grape.hull, 'round shot holes her best', f(round))
  say(chain.sails > 0.8 && chain.sails > round.sails && chain.sails > grape.sails, 'chain shot takes her masts best', f(chain))
  say(grape.crew > round.crew * 4 && grape.crew > chain.crew, 'grape clears her deck best', f(grape))
}
// 0.31: captains that ram, a word after each broadside, solid hulls, hooks, wreckage and pumps
const C = g('water/captains.ts')
{
  const two = [0, 1, 2, 3].map((n) => C.captainFor(n, 2)), three = [0, 1, 2, 3].map((n) => C.captainFor(n, 3))
  say(new Set([...two, ...three].map((c) => c.id)).size === 8 && C.captainFor(0, 2).id === 'brasa' && C.captainFor(1, 3).id === 'vos' && C.captainFor(6, 2) === two[2], 'eight captains, the first four where they were')
}
{
  // a rammer comes for a ship that holds a slow course
  seed = 51
  const s = world(1, 2), G = s.water.guns, m = s.combat.live[0], v = () => G.ship(m)
  let ran = false, hit = false, was = s.j.hull
  for (let n = 0; n < 60 * 90 && !hit; n++) {
    s.input.z = 0.4
    s.sailSpeed = Math.min(s.sailSpeed, 4)
    s.step()
    if (v().run > 0) ran = true
    if (ran && v().charge === 16) hit = true
    else was = s.j.hull
  }
  say(v().habit === 'close' && ran && hit && s.j.hull < was - 10, 'a ramming captain runs at you and strikes home', `lost ${Math.round(was - s.j.hull)}`)
}
{
  seed = 52
  const s = world(0, 2), G = s.water.guns, m = s.combat.live[0]
  s.step()
  // one hull laid across the other
  Object.assign(m, { x: s.j.x + 1, z: s.j.z, yaw: s.boatYaw + 1.2 })
  G.ship(m).v = 0
  for (let n = 0; n < 20; n++) s.step()
  const gap = G.clear(m, G.ship(m))
  say(gap > -0.6 && s.floor(s.j) < -1.4, 'two hulls never pass through each other', `${gap.toFixed(2)} m between the planks`)
}
{
  // the word after a broadside: laid short, laid long, laid right
  const word = (off, at = 50, big = true) => {
    seed = 53
    const s = world(0, 2), G = s.water.guns, m = s.combat.live[0]
    s.step()
    G.ship(m).big = big
    const hold = () => { const a = s.boatYaw + Math.PI / 2; Object.assign(m, { x: s.j.x + Math.sin(a) * at, z: s.j.z - Math.cos(a) * at, yaw: s.boatYaw }); G.ship(m).v = 0; G.ship(m).reload = [9, 9]; s.sailSpeed = 0; s.j.hull = 600 }
    hold()
    G.reload = [0, 0]
    G.fire(1, at + off)
    for (let n = 0; n < 240; n++) { hold(); s.step() }
    return G.verdict ?? { text: 'nothing', n: -1 }
  }
  const short = word(-24), long = word(75, 30, false), right = word(0)
  say(short.text === 'Short' && short.n === 0, 'a broadside laid short says so', `${short.text} ${short.n}/6`)
  say(long.text === 'Over' && long.n === 0, 'a broadside laid long says so', `${long.text} ${long.n}/6`)
  say(right.n >= 3, 'a broadside well laid counts the guns that told', `${right.text} ${right.n}/6`)
}
{
  // a corsair sunk, not boarded, leaves what she carried
  seed = 54
  const s = world(0, 1), G = s.water.guns, m = s.combat.live[0]
  s.step()
  G.ship(m).boarded = true
  s.combat.hit(m, m.max * 2, 0, 0, true)
  const afloat = G.cargo.length, o = G.cargo[0]
  say(m.hp === 0 && afloat >= 2 && G.cargo.every((c) => c.kind !== 'hold'), 'a sunk hull leaves wreckage afloat', `${afloat} pieces`)
  if (o) {
    for (let n = 0; n < 90; n++) { s.j.hull = 600; s.step() }
    const gold = s.j.gold
    Object.assign(s.j, { x: o.x, z: o.z })
    s.step()
    say(!G.cargo.includes(o) && s.j.gold > gold, 'wreckage is taken by sailing over it')
  }
}
{
  // the last hunt's launch hooks on; sail takes you clear
  seed = 55
  const s = world(0, 3), G = s.water.guns, m = s.combat.live[1]
  s.step()
  const v = G.ship(m), a = s.boatYaw + Math.PI / 2
  Object.assign(m, { x: s.j.x + Math.sin(a) * 7, z: s.j.z - Math.cos(a) * 7, yaw: s.boatYaw })
  v.charge = 0; s.sailSpeed = 2
  for (let n = 0; n < 60 && !v.tangle; n++) { s.sailSpeed = 2; s.step() }
  say(v.habit === 'grapple' && v.tangle > 0, 'a war launch hooks onto your side')
  const hull = s.j.hull
  for (let n = 0; n < 150; n++) { s.sailSpeed = 2; s.step() }
  say(v.tangle > 0 && s.j.hull < hull, 'while she hangs there her men cost you', `${Math.round(hull - s.j.hull)}`)
  s.sailSpeed = 10.5
  s.step()
  say(!v.tangle && v.charge > 0, 'a fast ship shakes her off')
}
{
  // braced, the pumps close a hole every four seconds
  seed = 56
  const s = world(0, 2), G = s.water.guns
  s.step()
  G.mine.holes = 2
  for (let n = 0; n < 60 * 5; n++) { s.j.hull = 600; G.mine.holes = Math.min(G.mine.holes, 2); s.input.down('jump'); s.step() }
  say(G.mine.holes === 1, 'braced, the pumps close a hole', `${G.mine.holes} left`)
}
{
  // one contact, one ram: W held into a launch is one blow until the hulls have parted
  seed = 57
  const s = world(0, 1), G = s.water.guns, m = s.combat.live[0], v = G.ship(m), briefs = [], b = s.brief.bind(s)
  s.brief = (t, ...a) => (briefs.push(t), b(t, ...a))
  s.step()
  Object.assign(m, { x: s.j.x + Math.sin(s.boatYaw) * 14, z: s.j.z - Math.cos(s.boatYaw) * 14, yaw: s.boatYaw + Math.PI / 2 })
  for (const o of s.combat.live) G.ship(o).reload = [99, 99]
  if (s.combat.live[1]) Object.assign(s.combat.live[1], { x: m.x + 300 })
  s.sailSpeed = 9
  for (let n = 0; n < 60 * 8; n++) { s.input.z = 1; v.v = 0; v.reload = [99, 99]; s.step() }
  const blows = briefs.filter((t) => /Rammed|grind|rams/.test(t)).length
  say(blows === 1, 'one ramming contact is one blow', `${blows}`)
}
{
  const parted = (speed, t) => {
    seed = 58
    const s = world(0, 3), G = s.water.guns, m = s.combat.live.find((o) => o.name === 'Corsair launch'), v = G.ship(m), briefs = [], b = s.brief.bind(s)
    s.brief = (text, ...a) => (briefs.push(text), b(text, ...a))
    s.step()
    v.tangle = t; s.sailSpeed = speed; s.step()
    return briefs.join(' | ')
  }
  say(/You shake her off/.test(parted(11, 1)) && /She lets go/.test(parted(2, 9.5)) && !/shake her off/.test(parted(2, 9.5)), 'only speed shakes her off; a tired grappler lets go')
}
{
  // the first hunt of all never rams; after a win, the second launch of a far harbour does
  const habit = (won) => {
    seed = 59
    const s = world(2, 1), G = s.water.guns
    if (won) s.water.saveNow.trials['hunt:0'] = { best: 9, medal: 1, runs: 1 }
    s.step()
    return G.ship(s.combat.mobs[1]).habit
  }
  say(habit(false) === 'astern' && habit(true) === 'close', 'the first hunt never rams')
}
{
  // both strike, you sail off: the hunt still pays
  seed = 61
  const s = world(0, 1), G = s.water.guns, live = [...s.combat.live]
  s.step()
  for (const m of live) for (let k = 0; k < 40 && !G.ship(m).struck; k++) s.combat.hit(m, m.max * 0.1, 0, 0, true)
  const gold = s.j.gold
  s.j.x += 400
  for (let n = 0; n < 60 * 60 && s.combat.live.length; n++) { s.sailSpeed = 0; s.step() }
  for (let n = 0; n < 60; n++) s.step()
  say(live.every((m) => G.ship(m).struck) && s.water.save.trials['hunt:0'].medal === 1 && s.j.gold > gold, 'a struck ship always pays', `${s.j.gold - gold} gold`)
}
{
  // a bank is ready only for what it can reach, and the warning lasts until their shot has landed
  const s = world(1, 2), G = s.water.guns, m = s.combat.live[0]
  s.step()
  for (const o of s.combat.live) if (o !== m) Object.assign(o, { x: s.j.x + 900, z: s.j.z })
  const put = (side, at) => { const a = s.boatYaw + (side * Math.PI) / 2; Object.assign(m, { x: s.j.x + Math.sin(a) * at, z: s.j.z - Math.cos(a) * at }) }
  put(1, 60); G.shot = 'round'
  const near = G.reach(1), other = G.reach(-1)
  G.shot = 'grape'
  say(Math.abs(near - 60) < 1 && !other && !G.reach(1), 'a bank shows its mark only in arc and in reach', `${near.toFixed(0)} m, other side ${other}, grape ${G.reach(1)}`)
  m.wind = 0; G.balls.length = 0
  const calm = G.incoming
  m.wind = 0.5
  const aiming = G.incoming
  let gap = 0, fired = 0
  for (let n = 0; n < 60 * 20 && !(fired && !G.balls.length); n++) {
    s.sailSpeed = 0; put(1, 50); s.step()
    if (G.balls.some((b) => b.by === m)) { fired++; if (Math.min(...G.balls.filter((b) => b.by === m).map((b) => Math.hypot(b.x - s.j.x, b.z - s.j.z))) < 36 && G.incoming !== 'firing') gap++ }
  }
  say(calm === '' && aiming === 'aiming' && fired > 0 && !gap, 'the warning holds while their shot flies', `${fired} ticks of shot, ${gap} unwarned`)
}
{
  // the top step stays winnable: gunnery 11, ship parts at level 1, two hunts in three
  let won = 0, all = 0
  for (const site of [0, 3, 5]) for (const k of [11, 12, 13]) {
    seed = 977 * k + site * 31 + 3
    const r = hunt(site, 3, 'sailor', 11, 2)
    all++; if (r.won) won++
  }
  say(won * 3 >= all * 2, 'the boldest corsairs are beaten two times in three', `${won}/${all}`)
}
if (fails.length) { console.error(`${fails.length} failed`); process.exit(1) }
console.log('water ships: all good')

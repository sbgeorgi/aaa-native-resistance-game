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
function world(site, tier, gunnery = 3) {
  const j = fresh({ ...defaults }), pad = new Pad()
  j.sea = K.freshSea(); j.sea.xp.gunnery = K.craftXpAt(gunnery); j.sea.trials[`hunt:${site}`] = { best: 1, medal: tier - 1, runs: 1 }
  j.mission = 3; Object.assign(j, W.place(site, 0, -6))
  const s = new Simulation(j, pad, () => {})
  s.step = (dt = 1 / 60) => { s.paused = false; s.update(dt); pad.clean() }
  s.water.hunt(site)
  return s
}
// how: 'idle' never touches the guns, 'gunner' turns the broadside and fires, 'sailor' also braces for each volley and patches
function hunt(site, tier, how, gunnery) {
  const s = world(site, tier, gunnery), p = s.input, G = s.water.guns, hull = s.j.hull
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
if (fails.length) { console.error(`${fails.length} failed`); process.exit(1) }
console.log('water ships: all good')

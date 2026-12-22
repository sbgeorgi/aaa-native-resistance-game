// A bot plays the temples through the real simulation: walk, fight, solve the rite, kill the warden, surface.
// node tools/delve-run-check.cjs [site ...]   (no sites: all 8 at depth 1, 8 at depth 3 with omens, a death, a reload)
// Limits: no renderer; it dodges late and walks straight, so read the minutes as a floor for a human.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 }
const { Simulation } = require('../src/game/simulation.ts')
const { fresh, equipGear, selectSchool, maxHp, validJourney } = require('../src/game/journey.ts')
const { campaign } = require('../src/game/missions.ts')
const { defaults, weapons } = require('../src/game/catalog.ts')
const { dist, angle, step } = require('../src/game/world.ts')
const { openCache, itemPower, BASE_BY_ID } = require('../src/game/items/index.ts')
const { bandOf, missionAl } = require('../src/game/progression.ts')
const { inHazard } = require('../src/game/delve/hazards.ts')
const { trapBites } = require('../src/game/delve/traps.ts')

const DT = 1 / 30, TRACE = !!process.env.TRACE
let seed = Number(process.env.SEED || 7) // one bot run is noisy (warden 18-90 s): compare numbers over several seeds
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
Math.random = rnd

const makeInput = () => ({
  x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), flick: null,
  holding(k) { return this.keys.has(k) }, hit(k) { return this.press.delete(k) }, lifted(k) { return this.release.delete(k) },
  down(k) { if (!this.keys.has(k)) this.press.add(k); this.keys.add(k) }, up(k) { if (this.keys.delete(k)) this.release.add(k) },
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() }, clean() { this.press.clear(); this.release.clear() },
})

function wear(j) {
  for (const it of [...j.stash]) {
    const base = BASE_BY_ID[it.baseId], worn = j.equipped[it.slot]
    if (base && base.reqLevel <= j.level && (it.slot !== 'weapon' || base.weaponSchool === j.weapon) && (!worn || itemPower(it) > itemPower(worn))) equipGear(j, it)
  }
}
/** A hero of the temple's own level in gear of that level (FRESH=1: starting gear only) */
function hero(site) {
  const settings = structuredClone(defaults)
  // the story's level at this island, standing in a chapter that plays elsewhere so no story fight joins in
  const al = missionAl(campaign.find((m) => m.site === site).id) + Number(process.env.OVER || 0) // OVER=4: levels above the island
  const gap = (m) => (m.site === site ? 1e9 : Math.abs(missionAl(m.id) - al))
  const mission = campaign.reduce((best, m, i) => (gap(m) < gap(campaign[best]) ? i : best), 0)
  const j = Object.assign(fresh(settings), { mission })
  selectSchool(j, 1) // the macana: the staff needs a story gift
  j.level = al
  for (let i = 0; i < (process.env.FRESH ? 0 : 4); i++) j.stash.push(...openCache('boss', al, bandOf(al), 0, j.weapon, rnd))
  wear(j)
  selectSchool(j, 1) // again: putting gear on can hand the staff back
  j.stash = []
  j.hp = maxHp(j)
  return j
}

function bot(j) {
  const input = makeInput()
  const b = { input, panel: null, t: 0, taken: 0, by: {}, deaths: 0, wardenAt: 0, wardenSecs: 0, wardenDeaths: 0, tally: null, surface: false, strike: 0, release: 0, guard: 0, side: 0, stuck: 0, detour: 0, until: 0 }
  const s = (b.s = new Simulation(j, input, (p) => (b.panel = p)))
  s.paused = false
  const damage = s.combat.damage.bind(s.combat)
  s.combat.damage = (n, src) => {
    const before = j.hp
    damage(n, src)
    const got = Math.max(0, before - j.hp)
    b.taken += got
    if (TRACE && got && s.delve?.boss) console.error('HIT', Math.round(got), '/', Math.round(maxHp(j)), src?.name, s.combat.hazards.map((h) => `${h.by ?? ''}:${h.shape?.kind ?? 'c'}:${h.left.toFixed(1)}`).slice(0, 5).join(' '))
    const by = src?.name ?? s.combat.lastHitBy ?? '?'
    b.by[by] = Math.round((b.by[by] ?? 0) + got)
  }
  const turn = (want) => {
    const d = Math.atan2(Math.sin(want - j.yaw), Math.cos(want - j.yaw))
    input.spin = Math.max(-7 * DT, Math.min(7 * DT, d))
    return d
  }
  const go = (p, stop = 1.2) => {
    if (dist(j, p) <= stop) return true
    const want = angle(j, s.temple.toward(j, p)) + (b.t < b.until ? b.detour : 0)
    // wait out a trap that is about to bite the next stride, and jump spikes, as a player would
    const ahead = { x: j.x + (s.temple.toward(j, p).x - j.x) / Math.max(1, dist(j, s.temple.toward(j, p))) * 1.6, z: j.z + (s.temple.toward(j, p).z - j.z) / Math.max(1, dist(j, s.temple.toward(j, p))) * 1.6 }
    const trap = s.delve.dungeon.plan.traps.find((o) => [0.15, 0.35, 0.55].some((dt) => trapBites(o, ahead, 0, s.time + dt)) && !trapBites(o, j, 0, s.time))
    if (trap?.type === 'spikes') input.press.add('jump')
    if (Math.abs(turn(want)) < 1.2 && (!trap || trap.type === 'spikes')) input.z = 1
    b.walking = true
    return false
  }
  const fight = () => {
    const c = s.combat, foe = c.live.reduce((a, m) => (!a || dist(j, m) < dist(j, a) ? m : a), null), d = dist(j, foe)
    // walk out of a telegraph before anything else
    const hits = (h, p) => (h.shape ? inHazard(h.shape, p) : dist(h, p) < h.r + 0.4)
    const soon = c.hazards.filter((h) => h.shape && h.left < 0.9)
    if (soon.some((h) => hits(h, j))) {
      const out = [2, 3.5, 5].flatMap((r) => Array.from({ length: 12 }, (_, i) => step(j, (i * Math.PI) / 6, r))).find((p) => !s.blocked(j, p, false) && !soon.some((h) => hits(h, p)))
      input.up('attack'); input.up('guard')
      if (out && Math.abs(turn(angle(j, out))) < 1.2) input.z = 1
      if (soon.some((h) => h.left < 0.2 && hits(h, j)) && b.t > b.guard) { input.press.add('dodge'); b.guard = b.t + 0.45 }
      return
    }
    if (s.blocked(j, foe, false)) return void go(foe, 0.5)
    const reach = weapons[j.weapon].reach ?? 3, ranged = reach > 6
    const danger = false
    const winding = c.live.find((m) => m.wind > 0 && m.wind < 0.4 && dist(j, m) < (m.range ?? 3) + 1.5)
    if ((danger || winding) && b.t > b.guard) {
      if (danger || winding.heavy || rnd() < 0.35) { input.press.add('dodge'); input.x = rnd() < 0.5 ? -1 : 1; b.guard = b.t + 0.45 }
      else { input.down('guard'); b.guard = b.t + winding.wind + 0.1 }
    }
    if (b.t >= b.guard) input.up('guard')
    if (j.hp < maxHp(j) * 0.5 && b.t > b.side) { input.press.add('eat'); b.side = b.t + 4 }
    turn(angle(j, foe))
    if (d > reach * (ranged ? 0.8 : 0.85)) go(foe, 0)
    // a raised guard is broken with a held (heavy) blow
    else if (input.keys.has('attack')) { if (b.t > b.release) input.up('attack') }
    else if (b.t > b.strike && !input.keys.has('guard')) { input.down('attack'); b.release = b.t + (foe.guard && !foe.boss ? 0.55 : 0); b.strike = b.release + 0.34 }
  }
  const press = (p, reach = 1) => {
    if (go(p, reach) && b.t > b.strike) { input.press.add('interact'); b.strike = b.t + 0.45 }
  }
  // Each rite as a player would work it: by walking to its parts and using them
  const rite = (d) => {
    const r = d.rite, parts = r.parts, centre = d.dungeon.plan.riteRoom
    const of = (kind) => parts.filter((p) => p.kind === kind)
    const off = (p) => Math.abs(Math.atan2(Math.sin(p.yaw - Math.PI / 4 - (p.mark * Math.PI) / 2), Math.cos(p.yaw - Math.PI / 4 - (p.mark * Math.PI) / 2)))
    switch (r.kind) {
      case 'mirrors': { const m = of('mirror').find((p) => off(p) > 0.1); return m ? press(m) : go(centre) }
      case 'sluice': {
        const w = r.turning >= 0 ? parts[r.turning] : of('wheel').find((p) => !p.on)
        if (!w) return go(centre)
        return r.turning >= 0 ? go(w, 1.6) : press(w, 2)
      }
      case 'loom': { const l = of('lever').find((p) => r.knots & (1 << p.id)); return l && press(l) }
      case 'echo': {
        if (r.voice !== 'listening') return go(centre, 2)
        const stone = of('stone').find((p) => p.mark === r.song[r.n])
        return stone && press(stone)
      }
      case 'stars': { const p = of('plate').find((x) => x.mark === of('plate').filter((q) => q.on).length); return p && go(p, 0.4) }
      case 'arcs': { const p = of('circle').find((x) => x.mark === r.progress); return p && go(p, 1) }
      case 'hearths': {
        const lit = of('brazier').find((p) => p.on && of('brazier').some((q) => q !== p && q.mark === p.mark && !q.on))
        const next = lit ? of('brazier').find((q) => q.mark === lit.mark && !q.on) : of('brazier').find((p) => !p.on)
        return next && press(next)
      }
      case 'link': {
        const anchor = of('anchor').find((p) => !p.on)
        if (!anchor) return
        if (d.carried) return go(anchor, 1.4) && press(anchor, 1.4)
        if (d.kegs.some((k) => k.fuse > 0)) return go(centre, 3)
        const keg = d.kegs.filter((k) => !k.gone && !k.fuse).sort((a, c) => dist(a, anchor) - dist(c, anchor))[0]
        return keg && press(keg)
      }
    }
  }
  const task = () => {
    const d = s.delve, run = d.run, plan = d.dungeon.plan
    if (!run) return
    const chest = plan.chests.find((c) => c.tier === 3)
    if (run.done.includes('warden')) {
      if (!run.done.includes('c' + chest.id)) return press(chest, 2.1)
      if (b.surface) s.ascend()
      return
    }
    if (run.seals < 2) {
      const seal = plan.sealRoom, sealed = run.done.includes('r' + seal.id)
      if (!sealed && (d.rite.solved || seal.path <= plan.riteRoom.path)) return go(seal, 1.5)
      if (!d.rite.solved) return dist(j, plan.riteRoom) > Math.min(plan.riteRoom.w, plan.riteRoom.d) / 2 ? go(plan.riteRoom, 2) : rite(d)
    }
    go(plan.boss, 2)
  }
  b.frame = () => {
    const p = b.panel
    b.panel = null
    if (p) {
      s.paused = false
      if (p.type === 'defeat') { b.deaths++; if (b.wardenAt && !b.wardenSecs) { b.wardenDeaths++; b.wardenAt = 0 } } // warden secs = the winning attempt
      else if (p.type === 'dialogue') p.finish?.('')
      else if (p.type === 'puzzle') p.finish?.()
      else if (p.type === 'boon') s.takeBoon(s.delve.run.offer[0])
      else if (p.type === 'delve') b.surface = true
      else if (p.type === 'tally') b.tally = s.delve.summary
    }
    input.x = input.z = input.spin = 0
    b.walking = false
    const d = s.delve
    if (d && s.dying <= 0) {
      const wheel = d.rite.kind === 'sluice' && d.rite.turning >= 0 ? d.rite.parts[d.rite.turning] : null
      if (wheel && dist(j, wheel) > 2) { input.up('attack'); go(wheel, 2) }
      else if (s.combat.live.length && !(wheel && !s.combat.live.some((m) => dist(m, j) < 3))) fight()
      else { input.up('attack'); input.up('guard'); task() }
    }
    const from = { x: j.x, z: j.z }
    s.update(DT)
    input.clean()
    b.t += DT
    if (b.walking) {
      b.stuck = dist(from, j) < DT * 0.8 ? b.stuck + DT : 0
      if (b.stuck > 0.8) { b.stuck = 0; b.detour = (rnd() < 0.5 ? -1 : 1) * (1.1 + rnd()); b.until = b.t + 0.7; input.press.add('jump') }
    }
    const now = s.delve
    if (now?.boss && !b.wardenAt) b.wardenAt = b.t
    if (b.wardenAt && !b.wardenSecs && now?.warden && !now.warden.alive) b.wardenSecs = b.t - b.wardenAt
    if (now && Math.round(b.t / DT) % 150 === 0) wear(j)
    if (process.env.RITE && Math.round(b.t / DT) % 90 === 0 && now) console.error('R', Math.round(b.t), now.rite.kind, 'turn', now.rite.turning, 'hold', now.rite.hold?.toFixed(1), 'prog', now.rite.progress, 'knots', now.rite.knots, 'n', now.rite.n, 'at', j.x.toFixed(1), j.z.toFixed(1), 'parts', now.rite.parts.map((p) => `${p.id}:${p.x.toFixed(1)},${p.z.toFixed(1)}${p.on ? '*' : ''}`).join(' '), '|', s.prompt?.label ?? '', s.combat.live.length, s.combat.live.map((m) => dist(m, j).toFixed(0)).join())
    if (TRACE && Math.round(b.t / DT) % 900 === 0 && now) console.error(Math.round(b.t), 'seals', now.run?.seals, now.objective.text, '| at', Math.round(j.x), Math.round(j.z), 'hp', Math.round(j.hp), 'foes', s.combat.live.map((m) => `${m.name} ${Math.round(m.hp)}/${Math.round(m.max)} d${dist(m, j).toFixed(1)} g${m.guard ?? ''} l${m.level}`).join('; '), 'w', weapons[j.weapon].reach, b.by, 'rite', now.rite.progress, s.prompt?.label ?? '')
  }
  b.until_ = (ok, minutes = 20) => {
    const end = b.t + minutes * 60
    while (b.t < end && !ok()) b.frame()
    return ok()
  }
  return b
}

/** The save must stay loadable; name the field that breaks it */
function valid(j, what) {
  const copy = () => JSON.parse(JSON.stringify(j))
  if (validJourney(copy())) return
  const bad = Object.keys(j).filter((k) => { const c = copy(); c[k] = fresh()[k]; return validJourney(c) })
  assert.fail(`${what}: save no longer valid, broken by ${bad} ${JSON.stringify(bad.map((k) => j[k])).slice(0, 600)}`)
}

function play(site, depth, omens) {
  const j = hero(site), al = j.level, gold = j.gold
  const b = bot(j), s = b.s
  s.descend(site, depth, omens)
  let items = 0, last = 0
  const ok = b.until_(() => {
    const n = s.groundItems.length + j.stash.length
    if (n > last) items += n - last
    last = n
    return b.tally
  }, 18)
  const run = j.delve.run
  const where = ok ? '' : `STUCK seals=${run?.seals} "${s.delve?.objective.text}" rite=${s.delve?.rite.progress} done=${run?.done.join(',')} by ${JSON.stringify(b.by)}`
  valid(j, `site ${site}`)
  console.log(`site ${site} d${depth} al${al}  ${(b.t / 60).toFixed(1)} min  warden ${b.wardenSecs.toFixed(0)}s  taken ${Math.round(b.taken)} (${(b.taken / maxHp(j)).toFixed(1)} bars)  deaths ${b.deaths} (${b.wardenDeaths} at warden)  foes ${b.tally?.slain ?? run?.slain}  gold ${j.gold - gold}  items ${items}  ${where}`)
  return ok
}

function death(site) {
  const j = hero(site), b = bot(j), s = b.s
  s.descend(site, 1, [])
  assert.ok(b.until_(() => j.delve.run.seals >= 1 && !s.combat.mobs.length && !j.delve.run.offer && !b.panel), 'death: no seal to die after')
  j.delve.run.gold = 100
  const done = [...j.delve.run.done]
  s.combat.safe = 0
  s.paused = false
  s.combat.damage(1e6)
  assert.ok(b.until_(() => b.deaths, 1), 'died')
  assert.equal(j.delve.run.gold, 50, 'hoard halved')
  assert.deepEqual(j.delve.run.done.slice(0, done.length), done, 'cleared rooms stay')
  assert.equal(j.cave, site)
  assert.ok(dist(j, s.temple.spawn) < 3, 'back at the door')
  console.log(`death at site ${site}: hoard 100 -> 50, ${done.length} things stay done, back at the entry`)
}

function reload(site) {
  const j = hero(site), b = bot(j), s = b.s
  s.descend(site, 1, [])
  assert.ok(b.until_(() => j.delve.run.seals >= 1 && !s.combat.mobs.length && !j.delve.run.offer && !b.panel), 'reload: no seal')
  const j2 = JSON.parse(JSON.stringify(j))
  assert.ok(validJourney(j2), 'mid-run save is valid')
  const view = (x) => ({ run: x.delve.run, clear: x.delve.rooms.map((r) => r === 'clear'), gates: x.delve.dungeon.plan.gates.map((g) => g.open), chests: x.delve.chests.map(Math.round), solved: x.delve.rite.solved })
  const before = structuredClone(view(s))
  const s2 = new Simulation(j2, makeInput(), () => {})
  assert.deepEqual(view(s2), before)
  console.log(`reload at site ${site}: seals ${j2.delve.run.seals}, boons ${j2.delve.run.boons.join(',')} restored`)
}

// Pots break under a swing and the Star Temple's gallery beam burns only while the hero is near it
function furniture() {
  const j = hero(5), b = bot(j), s = b.s
  s.descend(5, 1, [])
  s.update(DT)
  const plan = s.delve.dungeon.plan, urn = plan.urns[0], solid = () => plan.solids.some((v) => dist(v, urn) < 0.02)
  assert.ok(solid(), 'urn: not solid to begin with')
  s.props.strike(urn, 2.2)
  assert.ok(!solid(), 'urn: still standing after a swing')
  const beam = () => s.combat.hazards.filter((h) => h.by === 'Starlight').length, room = plan.rooms.find((r) => r.kind === 'gauntlet')
  assert.equal(beam(), 0, 'beam: lit at the door')
  Object.assign(j, { x: room.x, z: room.z + 6 })
  for (let i = 0; i < 90; i++) s.update(DT)
  assert.equal(beam(), 1, 'beam: not turning in the gallery')
  Object.assign(j, plan.nearest({ x: 0, z: 2.5 }))
  for (let i = 0; i < 3; i++) s.update(DT)
  assert.equal(beam(), 0, 'beam: still lit far away')
  console.log('furniture: urn breaks, gallery beam turns')
}

const only = process.argv.slice(2).map(Number)
let failed = 0
if (only.length) for (const site of only) failed += !play(site, Number(process.env.DEPTH || 1), [])
else {
  for (let site = 0; site < 8; site++) failed += !play(site, Number(process.env.DEPTH || 1), [])
  // depth 3 outlevels this hero: it must run clean, not necessarily win
  for (let site = 0; site < 8; site++) play(site, 3, [['thinlight', 'crowded'], ['vigil', 'redtide'], ['throes', 'wake'], ['spite', 'gourds']][site % 4])
  furniture()
  death(0)
  reload(1)
}
assert.equal(failed, 0, `${failed} runs did not finish`)
console.log('delve run check passed')

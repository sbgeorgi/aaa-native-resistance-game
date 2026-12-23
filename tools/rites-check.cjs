// Temple encounter rules: shapes, trap tells, rites solved by a scripted player, guardian moves that can be dodged.
// Usage: node tools/rites-check.cjs. Exit 0 = every assertion passes.
const fs = require('node:fs'), path = require('node:path')
const ts = require('typescript'), assert = require('node:assert/strict')
const OPTS = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), OPTS).outputText, file)
const game = (f) => require(path.join(__dirname, '..', 'src', 'game', f))
const { inHazard, outline, spent } = game('delve/hazards.ts')
const { trapState, trapBites } = game('delve/traps.ts')
const { Rite } = game('delve/rites.ts')
const { TEMPLES, steps, warded, phaseOf } = game('delve/temples.ts')
const { enemies } = game('catalog.ts')
const { dungeon } = game('dungeon.ts')

const SPEED = 5.05 // hero walk (simulation.ts), no sprint, no dodge
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

// ---------------------------------------------------------------- shapes (yaw 0 = toward -z)
const O = { x: 0, z: 0, arm: 1, share: 0.1 }
{
  const circle = { ...O, kind: 'circle', r: 3 }
  assert(!inHazard(circle, O, 0.9) && inHazard(circle, { x: 2.9, z: 0 }, 1) && !inHazard(circle, { x: 3.1, z: 0 }, 1) && !inHazard(circle, O, 1.5), 'circle')
  const ring = { ...O, kind: 'ring', r: 17, w: 1.6 }
  assert(inHazard(ring, { x: 9.5, z: 0 }, 2) && !inHazard(ring, { x: 7, z: 0 }, 2) && !inHazard(ring, { x: 12, z: 0 }, 2), 'ring front with band')
  assert(!inHazard(ring, { x: 9.5, z: 0 }, 2, 0.3), 'a ring can be jumped')
  const cone = { ...O, kind: 'cone', r: 5, yaw: 0, spread: 1 }
  assert(inHazard(cone, { x: 0, z: -4 }, 1) && !inHazard(cone, { x: 0, z: 4 }, 1) && !inHazard(cone, { x: 4, z: -1 }, 1), 'cone')
  const line = { ...O, kind: 'line', r: 10, w: 2, yaw: Math.PI / 2 }
  assert(inHazard(line, { x: 5, z: 0.9 }, 1) && !inHazard(line, { x: 5, z: 1.1 }, 1) && !inHazard(line, { x: -1, z: 0 }, 1), 'line')
  const beam = { ...line, kind: 'beam', yaw: 0, spin: Math.PI / 2, hold: 3 }
  assert(inHazard(beam, { x: 0, z: -5 }, 1) && inHazard(beam, { x: 5, z: 0 }, 2) && !inHazard(beam, { x: 0, z: -5 }, 2), 'beam turns')
  const pool = { ...O, kind: 'pool', r: 2, hold: 6 }
  assert(inHazard(pool, O, 6.9) && !inHazard(pool, O, 7.1) && spent(pool, 7.1), 'pool lingers')
  for (const s of [circle, ring, cone, line, beam, pool]) {
    const o = outline(s, 0.5)
    assert(o.rim.length >= 4 && o.rim.every((p) => Number.isFinite(p.x + p.z)) && o.fill === 0.5 && !o.live && outline(s, 1).live, `outline ${s.kind}`)
  }
}

// ---------------------------------------------------------------- traps: every bite is announced
const TRAPS = [
  { type: 'spikes', x: 0, z: 0, y: 0, w: 3, d: 3, period: 3.5, phase: 0.1 },
  { type: 'spikes', x: 0, z: 0, y: 0, w: 3, d: 3, period: 2.9, phase: 0.5 },
  { type: 'flame', x: 0, z: 0, y: 1, yaw: 0, reach: 6.8, period: 3.2, phase: 0.3 },
  { type: 'jet', x: 0, z: 0, y: 1, yaw: Math.PI / 2, reach: 6.8, period: 3.6, phase: 0 },
  { type: 'pendulum', x: 0, z: 0, y: 0, across: true, reach: 3.7, period: 2.8, phase: 0.33 },
  { type: 'boulder', x: 0, z: 0, y: 0, x2: 0, z2: 16, r: 1.2, period: 7, phase: 0.6 },
]
const PROBE = { spikes: { x: 0.5, z: 0.5 }, flame: { x: 0, z: 4 }, jet: { x: 4, z: 0 }, pendulum: { x: 0, z: 0 }, boulder: { x: 0, z: 9 } }
for (const trap of TRAPS)
  for (const haste of [1, 1.8]) {
    const p = PROBE[trap.type], dt = 0.01
    let bites = 0, calm = 0, told = 0, was = trapBites(trap, p, 0, 0, haste)
    for (let t = dt; t < 40; t += dt) {
      const bite = trapBites(trap, p, 0, t, haste), s = trapState(trap, t, haste)
      if (bite && !was && t > 8) {
        bites++
        assert(calm >= 0.5, `${trap.type} x${haste}: bite at ${t.toFixed(2)} after only ${calm.toFixed(2)} s of peace`)
        if (trap.type !== 'pendulum') assert(told >= 0.5, `${trap.type} x${haste}: tell ${told.toFixed(2)} s`)
      }
      calm = bite ? 0 : calm + dt
      // the warning shows while the trap is still harmless
      if (!s.live) told = s.tell > 0 ? told + dt : 0
      was = bite
    }
    assert(bites >= 3, `${trap.type} bites`)
  }
{
  const find = (type) => { const trap = TRAPS.find((v) => v.type === type); for (let t = 0; t < 20; t += 0.01) if (trapBites(trap, PROBE[type], 0, t)) return [trap, t]; throw Error(type) }
  const [spikes, at] = find('spikes')
  assert(!trapBites(spikes, PROBE.spikes, 0.3, at), 'spikes can be jumped')
  const [flame, f] = find('flame')
  assert(!trapBites(flame, { x: 2, z: 4 }, 0, f) && !trapBites(flame, { x: 0, z: -2 }, 0, f), 'flame is a cone from its mouth')
}

// ---------------------------------------------------------------- rites
// Rooms carved like the prototype's Plan: a rectangle, or the ellipse inside it, on a 1 m grid
function world(room) {
  const x0 = Math.round(room.x - room.w / 2), z0 = Math.round(room.z - room.d / 2)
  const open = (x, z) => {
    const i = Math.floor(x) - x0, k = Math.floor(z) - z0
    if (i < 0 || k < 0 || i >= room.w || k >= room.d) return false
    const u = (i + 0.5) / room.w - 0.5, v = (k + 0.5) / room.d - 0.5
    return !room.round || u * u + v * v <= 0.252
  }
  const nearest = (p) => {
    if (open(p.x, p.z)) return { x: p.x, z: p.z }
    for (let r = 1; r < 60; r++)
      for (let a = 0; a < r * 8; a++) {
        const t = (a / (r * 8)) * Math.PI * 2, q = { x: p.x + Math.cos(t) * r, z: p.z + Math.sin(t) * r }
        if (open(q.x, q.z)) return { x: Math.floor(q.x) + 0.5, z: Math.floor(q.z) + 0.5 }
      }
    throw Error('no floor')
  }
  return { open, nearest, floor: () => 0 }
}
const SIZES = [[11, 11, true], [15, 15, false], [19, 17, false], [21, 21, true], [23, 19, false], [25, 25, true], [9, 25, false], [17, 21, true]]

function fake([w, d, round]) {
  const room = { id: 3, kind: 'rite', x: (w % 2) / 2 + 4, z: (d % 2) / 2 - 40, w, d, h: 2, round }
  return { room, plan: world(room) }
}
function play(kind, seed, { room, plan }) {
  const { w, d } = room
  const rite = new Rite(kind, room, plan, seed)
  const hero = { x: room.x, z: room.z + d / 2 - 1.5 }, log = [], foes = []
  const tick = (dt = 0.05) => log.push(...rite.step(dt, hero, foes))
  const wait = (s) => { for (let t = 0; t < s; t += 0.05) tick() }
  const walk = (to) => {
    while (dist(hero, to) > 0.15) {
      const k = Math.min(1, (SPEED * 0.05) / dist(hero, to))
      hero.x += (to.x - hero.x) * k
      hero.z += (to.z - hero.z) * k
      tick()
    }
  }
  const act = (p) => log.push(...rite.act(p.id))
  const by = (mark) => rite.parts.find((p) => p.mark === mark)
  const quarter = (p) => (((Math.round((p.yaw - Math.PI / 4) / (Math.PI / 2)) % 4) + 4) % 4)
  // listen like a player: the order in which the stones flash
  const listen = () => {
    const heard = []
    let lit = null
    for (let i = 0; i < 200; i++) {
      tick()
      const now = rite.parts.find((p) => p.glow === 1) ?? null
      if (now && now !== lit) heard.push(now)
      lit = now
      if (heard.length && !now && i > 0 && rite.voice === 'listening') break
    }
    return heard
  }
  const solve = () => {
    if (kind === 'mirrors') for (const m of rite.parts.filter((p) => p.kind === 'mirror')) { walk(m); for (let i = 0; i < 3 && !rite.solved && quarter(m) !== m.mark; i++) act(m) }
    if (kind === 'sluice') for (const p of rite.parts) { walk(p); act(p); wait(2.7) }
    if (kind === 'loom') for (let i = 0; i < 5 && !rite.solved; i++) { const l = rite.parts.find((p) => p.mark === 1); walk(l); act(l) }
    if (kind === 'echo') {
      // the replay is offered a few seconds into the answer, and sings the song again
      walk({ x: room.x, z: room.z }); listen()
      assert.equal(rite.canReplay(room), false); wait(3.5); assert.equal(rite.canReplay(room), true)
      assert.equal(rite.replay().length, 1); assert.equal(rite.cue, 'Listen to the stones')
      // after a wrong answer the song is already replaying: stand and hear it
      if (rite.voice === 'quiet') walk({ x: room.x, z: room.z })
      let heard = listen()
      if (rite.voice === 'quiet') { act(rite.parts[0]); heard = listen() }
      for (const p of heard) { walk(p); act(p) }
      for (const p of listen()) { walk(p); act(p) }
    }
    if (kind === 'stars') for (let i = 0; i < 7; i++) walk(by(i))
    if (kind === 'arcs') for (let i = 0; i < 3; i++) { walk(by(i)); wait(6.2) }
    if (kind === 'hearths') for (let g = 0; g < 3; g++) for (const p of rite.parts.filter((v) => v.mark === g)) { walk(p); act(p) }
    if (kind === 'link') for (const a of rite.parts) log.push(...rite.blast({ x: a.x + 1, z: a.z }))
  }
  const blunder = () => {
    if (kind === 'mirrors') for (let i = 0; i < 13; i++) act(rite.parts[1])
    if (kind === 'sluice') { walk(rite.parts[0]); act(rite.parts[0]); walk({ x: room.x, z: room.z }); wait(50) }
    if (kind === 'loom') {
      // a lever that does not happen to finish the weave
      const l = rite.parts.find((p) => { const probe = new Rite(kind, room, plan, seed); probe.act(p.id); return !probe.solved })
      for (let i = 0; i < 10; i++) act(l)
    }
    if (kind === 'echo') { walk({ x: room.x, z: room.z }); const heard = listen(); act(rite.parts.find((p) => p !== heard[0])) }
    if (kind === 'stars') { walk(by(0)); walk(by(2)) }
    if (kind === 'arcs') { walk(by(0)); wait(3); walk({ x: room.x, z: room.z }); wait(8) }
    if (kind === 'hearths') { walk(rite.parts[0]); act(rite.parts[0]); wait(7) }
    if (kind === 'link') log.push(...rite.blast({ x: room.x, z: room.z }))
  }
  return { rite, log, plan, room, solve, blunder }
}
const KINDS = TEMPLES.map((t) => t.rite)
assert.equal(new Set(KINDS).size, 8, 'eight different rites')
let runs = 0
function prove(kind, seed, place, tag) {
  const a = play(kind, seed, place)
  assert(a.rite.parts.every((p) => a.plan.open(p.x, p.z)) && a.rite.kegSpots.every((p) => a.plan.open(p.x, p.z)), `${tag}: parts on the floor`)
  assert(a.rite.parts.every((p, i) => a.rite.parts.every((q, k) => i === k || dist(p, q) > 1.5)), `${tag}: parts apart`)
  assert(!a.rite.solved && a.rite.prompt && a.rite.hint, `${tag}: starts unsolved`)
  assert.deepEqual(play(kind, seed, place).rite.parts, a.rite.parts, `${tag}: deterministic`)
  a.solve()
  assert(a.rite.solved && a.rite.progress === a.rite.goal && a.log.filter((e) => e === 'solved').length === 1, `${tag}: solved (${a.rite.progress}/${a.rite.goal})`)
  assert(!a.log.includes('fail'), `${tag}: a clean solve never fails`)
  const real = (log) => log.every((e) => !e.spawn || enemies[e.spawn])
  assert(real(a.log), `${tag}: spawns real foes`)
  const b = play(kind, seed, place)
  b.blunder()
  assert(b.log.includes('fail') && !b.rite.solved, `${tag}: a blunder fails`)
  assert(real(b.log), `${tag}: fails with real foes`)
  if (kind === 'loom') assert(b.rite.parts.some((p) => p.mark === 1), `${tag}: reset keeps the knots`)
  b.log.length = 0
  b.solve()
  assert(b.rite.solved, `${tag}: still solvable after failing`)
  const c = play(kind, seed, place)
  c.rite.solve()
  assert(c.rite.solved && c.rite.act(0).length === 0, `${tag}: a solved save stays quiet`)
  runs++
  return a.rite
}
for (const kind of KINDS)
  for (const size of SIZES) for (let seed = 0; seed < 40; seed++) prove(kind, seed, fake(size), `${kind} ${size} seed ${seed}`)
// a glance into a star circle must not leave it sending foes for ever
{
  const place = fake(SIZES[1]), rite = new Rite('arcs', place.room, place.plan, 1), c = rite.parts.find((p) => p.mark === 0), log = []
  const stand = (at, s) => { for (let t = 0; t < s; t += 0.05) log.push(...rite.step(0.05, at, [])) }
  stand(c, 0.5)
  stand(place.room, 60)
  assert(log.filter((e) => e.spawn).length <= 1, 'arcs: a glance sends one wave at most, never a stream')
}
// every act on a part answers, and only the wheel being turned glows
{
  const place = fake(SIZES[1]), rite = new Rite('sluice', place.room, place.plan, 1), [a, b] = rite.parts
  rite.act(a.id)
  rite.step(1, a, [])
  assert(a.glow > 0 && rite.act(a.id).length, 'sluice: a turning wheel answers')
  rite.act(b.id)
  assert.equal(a.glow, 0, 'sluice: the wheel left behind goes dark')
  const hearths = new Rite('hearths', place.room, place.plan, 1)
  hearths.act(0)
  assert(hearths.act(0).length, 'hearths: a lit brazier answers')
}
// and in the rite rooms the temples really have, where no part may stand inside the furniture
for (let site = 0; site < 8; site++)
  for (let seed = 0; seed < 40; seed++) {
    const { plan } = dungeon(site, seed, false), tag = `site ${site} seed ${seed}`
    const rite = prove(KINDS[site], seed, { room: plan.riteRoom, plan }, tag)
    const stuck = [...rite.parts, ...rite.kegSpots].filter((p) => !plan.walk[plan.at(p.x, p.z)])
    assert(!stuck.length, `${tag}: ${stuck.length} of the ${KINDS[site]} parts stand in furniture`)
  }

// every trap the plans really lay bites where it should, and warns first
let laid = 0
for (let site = 0; site < 8; site++)
  for (const trap of dungeon(site, 1, false).plan.traps) {
    const at = trap.type === 'flame' || trap.type === 'jet' ? { x: trap.x + Math.sin(trap.yaw) * 2, z: trap.z + Math.cos(trap.yaw) * 2 } : trap
    let bit = false, warned = false
    for (let t = 0; t < trap.period * 2; t += 0.02) {
      if (trapBites(trap, at, 0, t)) bit = true
      const state = trapState(trap, t)
      if (!state.live && state.tell > 0) warned = true
    }
    assert(bit && (warned || trap.type === 'pendulum'), `site ${site}: ${trap.type} bites=${bit} warns=${warned}`)
    laid++
  }

// ---------------------------------------------------------------- guardians: every move can be walked away from
// The hero reacts after 0.15 s, walks one straight leg at SPEED and stops. Rings are jumped, not outrun.
function escape(shapes, from) {
  const ground = shapes.filter((s) => s.kind !== 'ring')
  if (!ground.length) return true
  const end = Math.max(...ground.map((s) => (s.kind === 'pool' ? s.arm + 3 : s.arm + (s.kind === 'beam' ? s.hold : 0.12))))
  const clear = (yaw, far) => {
    for (let t = 0; t <= end; t += 0.04) {
      const gone = Math.min(far, Math.max(0, t - 0.15) * SPEED)
      const p = { x: from.x + Math.sin(yaw) * gone, z: from.z - Math.cos(yaw) * gone }
      if (ground.some((s) => inHazard(s, p, t))) return false
    }
    return true
  }
  if (clear(0, 0)) return true
  for (let far = 0.5; far <= 14; far += 0.5) for (let i = 0; i < 48; i++) if (clear((i / 48) * Math.PI * 2, far)) return true
  return false
}
const BOSS = { x: 0, z: 0 }
let moves = 0
for (let site = 0; site < 8; site++) {
  const t = TEMPLES[site]
  assert([...t.roster, t.guardian.foe, t.summon ?? t.guardian.foe, ...t.waves.flatMap((w) => [...w.foes, w.champion?.foe ?? w.foes[0]])].every((n) => enemies[n]), `site ${site}: real foes`)
  assert.equal(t.waves[0].foes.length, 4 + Math.floor(site / 3), `site ${site}: wave size`)
  assert(t.guardian.scale <= 2.1)
  for (let phase = 1; phase <= 3; phase++)
    for (let k = 0; k < 10; k++)
      for (const [a, r] of [[0.3, 1.4], [2.1, 3.5], [4, 7], [5.5, 11]]) {
        const hero = { x: Math.sin(a) * r, z: -Math.cos(a) * r }
        const s = steps(site, phase, k, BOSS, hero)
        assert.deepEqual(steps(site, phase, k, BOSS, hero), s, 'pure')
        assert(s.shapes.every((v) => v.arm >= 0.9 && v.share > 0 && v.share <= 0.3), `site ${site} ${s.move}: warned and bounded`)
        assert(s.shapes.length || s.summon, `site ${site} ${s.move}: does something`)
        const rings = s.shapes.filter((v) => v.kind === 'ring')
        assert(rings.every((v, i) => !i || v.arm - rings[i - 1].arm >= 0.8), 'rings can be jumped one by one')
        assert(escape(s.shapes, hero), `site ${site} phase ${phase} move ${k} ${s.move}: no way out from ${a},${r}`)
        assert(s.next >= s.recover)
        moves++
      }
}
assert(warded(4, 1) && !warded(4, 3) && !warded(0, 1), 'salt ward')
assert.deepEqual([phaseOf(1), phaseOf(0.5), phaseOf(0.2)], [1, 2, 3])
console.log(`rites-check OK: 6 shapes, ${TRAPS.length} traps + ${laid} laid, ${runs} rite rooms, ${moves} guardian moves`)

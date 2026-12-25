// Foes obey the world: they spawn on free ground, walk round what stands in their way, keep out of each other and of her, are thrown and leap no further
// than the next wall, and shots stop at stone. Usage: node tools/crowd-check.cjs [island ...]
const fs = require('node:fs'), ts = require('typescript')
const old = process.env.OLD // a folder with other versions of combat.ts, packs.ts, field.ts to measure instead
require.extensions['.ts'] = (module, path) => {
  const name = path.replace(/.*[\\/]/, ''), from = old && fs.existsSync(`${old}/${name}`) ? `${old}/${name}` : path
  module._compile(ts.transpileModule(fs.readFileSync(from, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
}
const T = require('three'), W = require('../src/game/world.ts'), S = require('../src/game/solids.ts')
const { landscape } = require('../src/game/village.ts'), { wildSites } = require('../src/game/wilds.ts'), { packSpots } = require('../src/game/packs.ts')
const { Simulation } = require('../src/game/simulation.ts'), { fieldJourney } = require('../src/game/field.ts')
const pen = new Proxy({}, { get: () => () => pen })
globalThis.document ??= { createElement: () => ({ getContext: () => pen }) }
const mesh = () => { const g = new T.Group(); g.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial())); return g }
const lib = () => new Proxy({ getObjectByName: () => mesh() }, { get: (o, k) => o[k] ?? mesh() })
const assets = { textures: new Proxy({}, { get: () => new T.Texture() }), models: new Proxy({}, { get: (_, k) => (k === 'sovereign' ? lib() : mesh()) }), legacy: lib(), house: mesh(), frontier: lib(), court: { brazier: mesh(), stele: mesh() } }
const input = { x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} }
const DT = 1 / 60, MAN = { r: 0.34, tall: 1.7 }, bad = []
const say = (name, value, limit) => { const over = !(value <= limit); console.log(`  ${over ? 'FAIL' : 'ok  '} ${name}: ${+value.toFixed(3)} (at most ${limit})`); if (over) bad.push(name) }
const game = (mode = 'duel') => { const s = new Simulation(fieldJourney(mode, 'Balanced'), input, () => {}, mode); s.paused = false; return s }
const feet = (s, m) => m.y ?? m.on ?? s.floor(m)
const depth = (s, m, b = MAN, y = feet(s, m)) => S.deepest(s.near(m), m.x, m.z, y, b)
const steep = (s, p) => [0, 1, 2, 3].some((k) => Math.abs(s.floor(W.step(p, k * 1.5708, 0.5)) - s.floor(p)) > 0.75)

for (const id of (process.argv.length > 2 ? process.argv.slice(2).map(Number) : [0, 7, 9, 31])) {
  const a = W.islands[id], s = game(), c = s.combat, rng = W.rand(5 + id)
  c.rng = W.rand(9 + id)
  s.barriers = landscape(new T.Scene(), a, assets, { value: 0 }, false, { value: 0 }, undefined, undefined, wildSites(a.id)).barriers
  for (const w of s.barriers) if (!w.r && !w.parts) w.r = 0.3 // trunks get their width when the forest is drawn
  s.field = undefined
  const put = (p) => { Object.assign(s.j, { x: p.x, z: p.z }); s.y = s.footing(s.j, s.floor(s.j)); s.swimming = false }
  const clear = (p, y) => s.floor(p) > 0.5 && !steep(s, p) && depth(s, p, { r: 0.5, tall: 1.7 }, y ?? s.floor(p)) <= 0
  const fight = (name, n, p) => { c.mobs = []; c.bodies = []; c.pack = false; s.j.fights = {}; c.start(name, n, p, 'optional', '', 1); return c.mobs }
  const tick = (dt = DT) => { s.time += dt; s.j.hp = 1e6; s.paused = false; s.dying = 0; c.update(dt) }
  const some = (list, count) => { const out = [], from = [...list]; while (from.length && out.length < count) out.push(from.splice(Math.floor(rng() * from.length), 1)[0]); return out }
  console.log(`island ${id}: ${s.barriers.length} barriers, ${s.barriers.filter((w) => w.parts).length} shaped`)

  // the line of fire and the shot in flight against the line itself, sampled every centimetre: neither passes through stone where it is cut in pieces, and a shot begun gets there
  const cast = W.rand(41 + id), solids = s.barriers.filter((o) => o.h > W.ground(o) + 1.5 && W.ground(o) > 0.6 && o.r > 0.8)
  const within = (list, [x, y, z]) => list.some((o) => y >= o.lo && y <= (o.mould ? o.hi : S.topAt(o, x, z)) && S.gap(o, x, z, y) < 0)
  let shut = 0, seen = 0, flown = 0, aimed = 0, stopped = 0
  for (let k = 0; k < 2500; k++) {
    const o = solids[Math.floor(cast() * solids.length)], yaw = cast() * 6.283, mid = W.step(o, yaw + 1.571, (cast() * 2 - 1) * o.r * 1.1), p = W.step(mid, yaw, o.r + 1 + cast() * 9), q = W.step(mid, yaw + 3.1416, o.r + 0.6 + cast() * 6)
    if (W.dist(p, q) > 16 || s.floor(p) < 0.3 || s.floor(q) < 0.3) continue
    const from = [p.x, s.floor(p) + 0.9, p.z], to = [q.x, s.floor(q) + 0.9, q.z], at = (f) => from.map((v, i) => v + (to[i] - v) * f), cuts = Math.ceil(W.dist(p, q) / 0.01)
    if (within(s.near(p), from) || within(s.near(q), to)) continue
    let deep = 0, list
    for (let i = 0; i <= cuts; i++) { const v = at(i / cuts); if (i % 200 === 0) { const u = at(Math.min(1, (i + 100) / cuts)); list = [...s.near({ x: u[0], z: u[2] })] } if (within(list, v)) deep++ }
    const flies = (hz) => { const ticks = Math.ceil(0.55 * hz); for (let i = 0; i < ticks; i++) if (c.open(...at(i / ticks), ...at((i + 1) / ticks)) < 1) return false; return true }
    if (deep > 20) { shut++; // a tip thinner than one look (0.2 m) may be passed
       if (c.open(...from, ...to) === 1) seen++; if (flies(60) || flies(250)) flown++ }
    if (c.open(...from, ...to, 0.05) === 1) { aimed++; if (!flies(60) || !flies(250)) stopped++ }
  }
  say(`lines through a solid taken for open, share of ${shut}`, seen / shut, 0.002); say('  shots that fly through it', flown, 0); say(`shots begun on an open line that end in stone, share of ${aimed}`, stopped / aimed, 0.005)

  // shooters that never hit her, as they were found: the line cut inside the rock (0, and the first and third of 9)
  const dealt = c.rng
  c.rng = W.rand(9 + id)
  for (const [hx, hz, fx, fz, rate, name = 'Marksman'] of { 0: [[-164.6, 400.9, -169.7, 381.2, 60], [-293.6, 172.3, -297.2, 181.5, 60, 'Alchemist']], 4: [[-1176.2, 797.9, -1185.7, 795.3, 60, 'Alchemist']], 27: [[-793.59, 920.06, -783.28, 916.24, 60, 'Raider'], [-793.59, 920.06, -783.13, 916.39, 60, 'Raider']], 31: [[1414.04, 114.94, 1422.59, 117.39, 60, 'Alchemist'], [1414.04, 114.94, 1422.44, 117.39, 60, 'Alchemist'], [1414.07, 113.44, 1422.67, 120.88, 60, 'Raider'], [1414.07, 113.44, 1422.82, 120.88, 60, 'Raider']], 9: [[313.3, -593.3, 331.6, -584.3, 250], [261.1, -469.6, 253.6, -485.4, 250], [263.62805524052106, -472.58869912652204, 242.9063757337303, -478.2619895812585, 250]] }[id] ?? []) {
    const hero = { x: hx, z: hz }, from = { x: fx, z: fz }
    put(hero)
    Object.assign(fight(name, 1, from)[0], from, { on: undefined, hp: 1e6, max: 1e6 })
    let t = 0
    for (; t < 25; t += 1 / rate) { put(hero); s.speed = 0; tick(1 / rate); if (s.j.hp < 1e6) break }
    say(`${name} behind a rock at ${hx.toFixed(0)} ${hz.toFixed(0)}, seconds until it hits her`, t, 16)
  }
  // round a ridge: seven starts from which it goes the wrong way first; one that turned back too early paced there for good
  if (id === 9) {
    const hero = { x: 377.4, z: -526.5 }, longest = [0, 1, 2, 4, 9, 14, 33].map((k) => {
      const from = W.step({ x: 390.8, z: -518.2 }, k * 2.4, k * 0.1)
      put(hero)
      Object.assign(fight('Marksman', 1, from)[0], from, { on: undefined, hp: 1e6, max: 1e6 })
      for (let t = 0; t < 25; t += DT) { put(hero); s.speed = 0; tick(); if (s.j.hp < 1e6) return t }
      return 25
    })
    say(`Marksman behind a ridge, never hits her from 7 starts (longest ${Math.max(...longest).toFixed(1)} s)`, longest.filter((t) => t >= 25).length, 0)
  }
  c.rng = dealt
  if ((id === 9 || id === 31) && process.argv.length < 3) continue // here for its rocks alone

  // spawns: every pack spot, and a story ring laid right at every kind of solid
  let n = 0, inside = 0, wet = 0, cliff = 0
  const spawned = (list) => { for (const m of list) { n++; if (depth(s, m) > 0.03) inside++; if (s.floor(m) < 0.1) wet++; if (steep(s, m)) cliff++ } }
  put(a)
  for (const spot of packSpots(id)) { const p = { spot, gen: 0, drawn: 0, foes: [], until: 0 }; s.packs.spawn(p, ['Raider', 'Raider', 'Raider', 'Raider', 'Raider']); spawned(p.foes) }
  say(`pack spawns inside a solid, of ${n}`, inside, 0); say('  in water', wet, 0); say('  on a cliff', cliff, 0)
  n = inside = wet = cliff = 0
  const kinds = {}
  for (const w of s.barriers) (kinds[w.k ?? 'plain'] ??= []).push(w)
  for (const k in kinds) for (const w of some(kinds[k].filter((o) => W.ground(o) > 0.6), 25)) spawned(fight('Officer', 3, W.step(w, rng() * 6.28, w.r)))
  say(`fights begun at a solid, foes inside of ${n}`, inside, 0); say('  in water', wet, 0)

  // Metres of the shortest way round between two points on a half-metre grid, no more than 20 m off to a side; 0: there is none
  const way = (from, to) => {
    const at = (x, z) => ({ x: from.x + x / 2, z: from.z + z / 2 }), seen = new Map([['0,0', from]]), todo = [[0, 0, 0]], gx = Math.round((to.x - from.x) * 2), gz = Math.round((to.z - from.z) * 2)
    const open = (x, z) => { const p = at(x, z), y = s.floor(p); return y > -0.6 && depth(s, p, MAN, s.footing(p, y)) < 0.02 }
    for (let head = 0; head < todo.length; head++) {
      const [x, z, gone] = todo[head]
      if (Math.abs(x - gx) < 5 && Math.abs(z - gz) < 5) return (gone * 1.1 + Math.hypot(x - gx, z - gz)) / 2
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const key = `${x + dx},${z + dz}`
        if (seen.has(key) || Math.abs(x + dx) > 60 || Math.abs(z + dz) > 60 || !open(x + dx, z + dz)) continue
        seen.set(key, true)
        todo.push([x + dx, z + dz, gone + Math.hypot(dx, dz)])
      }
    }
    return 0
  }
  // a foe on the far side of a solid gets to her
  let chases = 0, late = 0, far = 0
  for (const k in kinds) {
    let tried = 0, stuck = 0, sunk = 0, time = 0, par = 0, run = 0
    for (const w of some(kinds[k].filter((o) => o.h > W.ground(o) + 0.9 && W.ground(o) > 0.6), k === 'plain' ? 150 : 60)) {
      const dir = rng() * 6.28, hero = W.step(w, dir, w.r + 2.5), from = W.step(w, dir + Math.PI, w.r + 2.5)
      if (!clear(hero) || !clear(from) || Math.abs(W.ground(hero) - W.ground(from)) > 6) continue
      put(hero)
      const m = fight('Raider', 1, from)[0]
      Object.assign(m, from, { hp: 1e6, max: 1e6 })
      const d = way(from, hero), limit = (d * 1.8) / 3.15 + 1.5
      if (!d) continue
      if (d > 25) { far++; continue } // round a whole row of houses: more than a look ahead can find
      run = 0
      let t = 0
      for (; t < limit && !(W.dist(m, s.j) < 2.3); t += DT) { m.timer = 99; put(hero); tick(); run = depth(s, m) > 0.1 ? run + 1 : 0; if (run > 6) sunk++ }
      tried++; time += t; par += d / 3.15
      if (t >= limit) { stuck++; if (process.env.SHOW) console.log('   stuck', k, JSON.stringify({ dir, x: w.x, z: w.z, r: w.r, parts: w.parts?.length }), 'left', W.dist(m, s.j).toFixed(1)) }
    }
    chases += tried; late += stuck
    if (tried) console.log(`       behind ${k}: ${stuck} of ${tried} stuck, in ${(time / par).toFixed(2)} x the shortest walk`), say('  ticks inside a solid, after a tenth of a second', sunk, 0)
  }

  say(`stuck share, of ${chases} (${far} more had over 25 m to go round)`, late / chases, 0.03)

  // thrown and lunging bodies stop at walls, also on a slow phone (20 frames a second)
  let crossed = 0, held = 0, runs = 0
  for (const w of some(s.barriers.filter((o) => o.h > W.ground(o) + 1.8 && W.ground(o) > 0.6 && o.r > 0.25), 200)) {
    const dir = rng() * 6.28, from = W.step(w, dir, w.r + 1.2)
    if (!clear(from)) continue
    put(W.step(w, dir + Math.PI, w.r + 9))
    const m = fight('Raider', 1, from)[0], aim = W.angle(from, w)
    Object.assign(m, from, { stun: 1, timer: 99 })
    if (runs++ % 2) { m.stun = 0; m.dash = { dir: aim, left: 0.4, total: 0.4, v: 34 } } else { m.kx = Math.sin(aim) * 60; m.kz = -Math.cos(aim) * 60 }
    let last = { x: m.x, z: m.z }, through = false
    for (let t = 0; t < 0.4; t += 0.05) {
      tick(0.05)
      if (S.ray(s.near(m), last.x, feet(s, m) + 1, last.z, m.x, feet(s, m) + 1, m.z) < 0.98) through = true
      last = { x: m.x, z: m.z }
    }
    if (through) crossed++
    for (let t = 0; t < 0.2; t += 0.05) tick(0.05)
    if (depth(s, m) > 0.05) held++
  }
  say(`knocks and lunges through a solid, of ${runs}`, crossed, 0); say('  ending inside, share', held / runs, 0.01)

  // loot rests on free ground
  let drops = 0, lost = 0, wall = 0
  for (const k of ['hut', 'boulder', 'column', 'prop', 'plain']) for (const w of some((kinds[k] ?? []).filter((o) => W.ground(o) > 0.6), 60)) {
    const at = W.step(w, rng() * 6.28, w.r + 0.5)
    if (!clear(at)) continue
    s.groundItems.length = 0
    c.land({ uid: 'x', rarity: 'common' }, at)
    const g = s.groundItems[0], y = s.footing(g, s.floor(at))
    drops++
    if (depth(s, g, { r: 0.2, tall: 0.4 }, y) > 0.03) lost++
    if (S.ray(s.near(at), at.x, s.floor(at) + 0.6, at.z, g.x, y + 0.6, g.z) < 1) wall++
  }
  s.groundItems.length = 0
  say(`drops inside a solid, of ${drops}`, lost, 0); say('  thrown through a wall', wall, 0)

  // a shot in the air stops at what she steps behind; one at nobody ends at the first wall
  let shots = 0, hits = 0, past = 0
  for (const w of some(s.barriers.filter((o) => o.h > W.ground(o) + 2 && W.ground(o) > 0.6 && o.r > 0.25), 80)) {
    const dir = rng() * 6.28, hero = W.step(w, dir, w.r + 1), from = W.step(w, dir + Math.PI, w.r + 4)
    if (!clear(hero) || !clear(from) || Math.abs(W.ground(hero) - W.ground(from)) > 0.8) continue
    put(hero)
    if (S.ray(s.near(w), s.j.x, s.y + 0.9, s.j.z, w.x, s.y + 0.9, w.z) === 1) continue
    const m = fight('Marksman', 1, from)[0], d = W.dist(from, hero)
    Object.assign(m, from, { timer: 99, stun: 1 }); c.safe = 0
    c.volleys = [{ delay: d / 22, total: d / 22, power: 20, from: m, at: { x: m.x, z: m.z, y: feet(s, m) + 0.9 } }]
    let hit = false
    for (let t = 0; t < d / 22 + 0.05; t += DT) { put(hero); tick(); if (s.j.hp < 1e6 - 1) hit = true }
    shots++
    if (hit) hits++
    c.mobs = []
    s.j.weapon = 3
    let end; const pulse = s.pulse
    s.pulse = (kind, r, p, color, to) => { if (kind === 'shot') end = to }
    s.facing = W.angle(s.j, w); c.strikeDelay = 0; s.j.stamina = 100
    c.action(false, false, true)
    s.pulse = pulse
    if (!end || W.dist(s.j, end) > W.dist(s.j, w) + 0.02) past++
  }
  say(`shots that hit through a solid, of ${shots}`, hits, 0); say('  her own at nobody drawn through it', past, 0)

  // she stands on a stone nobody can climb
  const spot = W.rand(71 + id), anywhere = Array.from({ length: 5000 }, () => W.step(a, spot() * 6.283, Math.sqrt(spot()) * Math.max(a.rx, a.rz))).filter((p) => W.ground(p) > 0.8 && depth(s, p) <= 0) // a wild island has few pack spots or none
  const flat = [...packSpots(id), ...anywhere].find((p) => [2, 5, 8].every((r) => [0, 1, 2, 3, 4, 5].every((k) => { const q = W.step(p, k, r); return Math.abs(W.ground(q) - W.ground(p)) < 0.4 + r * 0.15 && depth(s, q, MAN, s.floor(q)) <= 0 })))
  if (!flat) say('no flat ground found for the stone', 1, 0)
  else {
    const h = W.ground(flat), keep = s.barriers
    for (const [high, r] of [[1.2, 2.2], [2.4, 1.2]]) {
      s.barriers = [...keep, { x: flat.x, z: flat.z, r, h: h + high, parts: [S.part(flat.x, flat.z, 0, 0, r, 0, h - 3, h + high, true)] }]
      for (const name of ['Raider', 'Alano']) {
        put(flat); s.y = h + high; s.j.weapon = 2
        const m = fight(name, 1, W.step(flat, 1, 7))[0]
        let last = 0, free = 0, stood = 0
        Object.assign(m, { hp: 1e6, max: 1e6 })
        for (let t = 0; t < 25; t += DT) {
          Object.assign(s.j, { x: flat.x, z: flat.z }); s.y = h + high; s.speed = 0
          tick()
          if (s.j.hp < 1e6) last = t
          if (feet(s, m) > h + high - 0.1) stood++
          // from the rim she could strike it, and it has not touched her for a good while
          if (t - last > 10 && W.dist(m, s.j) - r < 3.7 && Math.abs(feet(s, m) - s.y) < 1.6) free++
        }
        say(`${name} under a ${high} m stone: ticks she could strike it for nothing`, free, 0); if (high > 2) say('  ticks it stood on top', stood, 0)
      }
    }
    // and one it can: two steps lead up
    const rise = [0.4, 0.8, 1.2].map((y, k) => S.part(flat.x, flat.z, 1.2 + (2 - k) * 0.6, 1.2 + (2 - k) * 0.6, 0, 0, h - 3, h + y, true))
    s.barriers = [...keep, { x: flat.x, z: flat.z, r: 3.4, h: h + 1.2, parts: rise }]
    put(flat); s.y = h + 1.2
    const m = fight('Raider', 1, W.step(flat, 1, 8))[0]
    Object.assign(m, W.step(flat, 1, 7))
    for (let t = 0; t < 8; t += DT) { Object.assign(s.j, { x: flat.x, z: flat.z }); s.y = h + 1.2; m.timer = 99; m.range = 1; tick() }
    say('a Raider at the foot of steps: metres it ends below her', h + 1.2 - feet(s, m), 0.45)

    // the fight goes on until she is struck; the seconds it took
    const struck = (name, foe, hero, y, set = {}, most = 12, dt = DT) => {
      Object.assign(s.j, hero); s.y = y; s.j.weapon = 2
      const m = fight(name, 1, W.step(hero, 1, 6))[0]
      Object.assign(m, foe, { hp: 1e6, max: 1e6 }, set)
      let t = 0
      for (; t < most; t += dt) { Object.assign(s.j, hero); s.y = y; s.speed = 0; s.swimming = false; tick(dt); if (s.j.hp < 1e6) break }
      return { t, m }
    }
    const at = (x, z) => ({ x: flat.x + x, z: flat.z + z }), block = (top, hx, hz) => { s.barriers = [...keep, { x: flat.x, z: flat.z, r: Math.hypot(hx, hz), h: h + top, parts: [S.part(flat.x, flat.z, hx, hz, 0, 0, h - 3, h + top, true)] }] }
    for (const name of ['Raider', 'Ironclad']) for (const top of [1.8, 2.5]) {
      block(top, 1.2, 1.2)
      say(`${name} on a ${top} m stone, she at its foot: seconds until it strikes her`, struck(name, at(0, 0.7), at(0, 1.6), s.floor(at(0, 1.6)), { on: h + top }).t, 6)
    }
    block(2.4, 1.2, 1.2)
    say('Marksman close under her stone: seconds until it hits her', struck('Marksman', at(0, 2), at(0, 0), h + 2.4).t, 8)
    block(2, 2, 3)
    const same = struck('Raider', at(0, -1.5), at(0, 1.5), h + 2, { on: h + 2, kept: 5.5 })
    say('a Raider that gave up, now on her deck: seconds until it strikes her', same.t, 6)
    // a shot past a corner: with 2 cm to spare it is not begun (in flight it would graze the stone), with 10 cm it is
    for (const [room, want] of [[0.02, true], [0.1, false]]) {
      s.barriers = [...keep, { x: flat.x + 1 + room, z: flat.z, r: 1.5, h: h + 4, parts: [S.part(flat.x + 1 + room, flat.z, 1, 1, 0, 0, h - 3, h + 4, true)] }]
      put(at(0, -3))
      const m = fight('Marksman', 1, at(0, 4))[0]
      Object.assign(m, at(0, 4), { on: undefined })
      say(`a shot with ${room} m to spare beside a wall is ${want ? 'not ' : ''}begun`, c.barred(m, s.j, false) === want ? 0 : 1, 0)
    }
    // a wall bent round the foe: at its end the straight line to her is open for a few metres and leads back inside. One that takes it paces between the ends for good
    for (const [wide, half] of [[4, 1.8], [5, 2.6]]) {
      const parts = []
      for (let turn = -half; turn <= half; turn += 0.2) { const p = W.step(flat, turn, wide); parts.push(S.part(p.x, p.z, 0, 0, 0.6, 0, h - 3, h + 4)) }
      s.barriers = [...keep, { x: flat.x, z: flat.z, r: wide + 1, h: h + 4, parts }]
      const hero = W.step(flat, 0, wide + 1.5)
      for (const name of ['Alchemist', 'Raider']) say(`${name} inside a wall bent ${(half * 2 * 57.3).toFixed(0)} degrees round it: longest of 4 starts until it strikes her`, Math.max(...[0, 1.6, 3.2, 4.8].map((k) => struck(name, W.step(flat, k, 1.5), hero, s.floor(hero), { on: undefined }, 25).t)), wide * 4)
    }
    // on a wide roof right over her there is no edge within a few metres: it stood there for good
    s.barriers = [...keep, { x: flat.x, z: flat.z, r: 6, h: h + 4.2, parts: [S.part(flat.x, flat.z, 4, 4, 0, 0, h + 3.4, h + 4.2, true)] }]
    for (const name of ['Raider', 'Marksman']) say(`${name} on a roof 8 m wide over her: longest of 3 starts until it strikes her`, Math.max(...[0, 1, 2].map((k) => struck(name, W.step(flat, k, 2.8), flat, h, { on: h + 4.2 }, 25).t)), 12)
    s.barriers = keep
    for (const name of ['Raider', 'Rodelero', 'Ironclad']) say(`${name} 8 m off at 250 frames a second: seconds until it strikes her`, struck(name, at(0, 7), at(0, -1), s.floor(at(0, -1)), {}, 12, 1 / 250).t, 7)
  }

  // a shooter with a wall further off than it looks ahead comes round it, and does not shoot the wall
  const dice = W.rand(31 + id)
  let shooters = 0, silent = 0, wasted = 0
  for (const w of [...s.barriers.filter((o) => o.h > W.ground(o) + 2.2 && W.ground(o) > 0.6 && o.r > 0.8)].map((w) => [dice(), w]).sort((p, q) => p[0] - q[0]).map((e) => e[1])) {
    if (shooters >= 20) break
    const dir = dice() * 6.28, hero = W.step(w, dir, w.r + 0.9), from = W.step(w, dir + Math.PI, w.r + 4.5)
    if (!clear(hero) || !clear(from)) continue
    put(hero)
    const m = fight('Marksman', 1, from)[0]
    Object.assign(m, from, { on: undefined, hp: 1e6, max: 1e6 })
    if (!c.barred(m, s.j, false)) continue
    const d = way(from, hero), limit = (d * 1.8) / 3.15 + 6
    if (!d || d > 25) continue
    let t = 0, swings = m.swings
    for (; t < limit; t += DT) {
      put(hero); s.speed = 0
      const shut = c.barred(m, s.j, false)
      tick()
      if (shut && m.swings > swings && c.barred(m, s.j, false)) wasted++ // shut before and after: a step may open the line
      swings = m.swings
      if (s.j.hp < 1e6) break
    }
    shooters++
    if (t >= limit) { silent++; if (process.env.SHOW) console.log('   silent', JSON.stringify({ hero, from, d }), 'left', W.dist(m, s.j).toFixed(1)) }
  }
  say(`shooters behind a solid that never hit her, share of ${shooters}`, silent / Math.max(1, shooters), 0.05); say('  shots begun at the wall', wasted, 0)

  // ships are laid clear of hers and of each other
  let sea = 0, tight = 0
  for (let k = 0; k < 300; k++) {
    const p = W.step(a, dice() * 6.28, 60 + dice() * 300)
    if (s.floor(p) > -1) continue
    Object.assign(s.j, { x: p.x, z: p.z }); s.j.fights = {}
    c.mobs = []; c.pack = false; c.start('Corsair', 3, p, 'naval', '', 1); sea++
    c.mobs.forEach((m, i) => { if (W.dist(m, p) < 10) tight++; for (const o of c.mobs.slice(i + 1)) if (W.dist(m, o) < 10) tight++ })
  }
  c.mobs = []
  if (sea) say(`ships laid within 10 m of another, in ${sea} sea fights`, tight, 0)
}

// bodies, in the practice fights
for (const mode of ['duel', 'gauntlet', 'pack', 'muster', 'sounder', 'tierra', 'shore']) for (const walk of [0, 1]) {
  const s = game(mode), body = (m) => s.combat.width?.(m) ?? 0.34
  let frames = 0, hero = 0, foes = 0, worst = 0, jump = 0
  for (let t = 0; t < 20; t += DT) {
    const j = s.j, live = s.combat.live, near = [...live].sort((p, q) => W.dist(p, j) - W.dist(q, j))[0], x = j.x, z = j.z
    j.hp = 1e6
    if (near) j.yaw = W.angle(j, near)
    input.z = walk
    s.paused = false; s.update(DT)
    if (!live.length) continue
    frames++
    jump = Math.max(jump, Math.hypot(j.x - x, j.z - z))
    let one = false, two = false
    for (const [i, m] of live.entries()) {
      const into = 0.34 + body(m) - W.dist(m, j)
      if (into > 0.08) one = true
      worst = Math.max(worst, into)
      for (const o of live.slice(i + 1)) if (body(o) + body(m) - W.dist(m, o) > 0.08) two = true
    }
    if (one) hero++
    if (two) foes++
  }
  input.z = 0
  if (!frames) continue
  say(`${mode}, she ${walk ? 'walks into them' : 'stands'}: share of ${frames} frames with her in a foe (deepest ${worst.toFixed(2)} m, her longest tick ${jump.toFixed(2)} m)`, hero / frames, 0.01)
  if (s.combat.live.length > 1) say('  two foes in each other', foes / frames, 0.02)
}
if (bad.length) { console.error(`crowd-check: ${bad.length} over the limit`); process.exit(1) }
console.log('crowd-check: ok')

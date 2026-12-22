// 0.25 leveling pace: a bot walks the open islands on the real Simulation from level 1, fights whatever pack is next, loots, wears what
// is better, dies and comes back. It dodges part of the blows only, so the numbers are a plain player's, not a perfect one's.
// Seeds run in parallel processes. Exits 1 when the pace leaves its band; --report only prints.
// Usage: node tools/leveling-sim.cjs [--hours=2] [--seeds=6] [--skill=0.6] [--level=20] [--site=0] [--start=1] [--report]
const { spawn } = require('node:child_process')
const arg = (k, d) => Number((process.argv.find((a) => a.startsWith(`--${k}=`)) || `=${d}`).split('=')[1])
const HOURS = arg('hours', 2), SEEDS = arg('seeds', 6), SKILL = arg('skill', 0.6), GOAL = arg('level', 20), SITE = arg('site', 0), START = arg('start', 1)

if (!process.argv.some((a) => a.startsWith('--seed='))) {
  Promise.all(Array.from({ length: SEEDS }, (_, i) => new Promise((done, fail) => {
    let out = ''
    const p = spawn(process.execPath, [__filename, ...process.argv.slice(2), `--seed=${i + 1}`], { stdio: ['ignore', 'pipe', 'inherit'] })
    p.stdout.on('data', (d) => (out += d))
    p.on('close', (code) => (code ? fail(new Error(`seed ${i + 1} exited ${code}`)) : done(JSON.parse(out))))
  }))).then((runs) => {
    const mid = (a) => { const s = a.filter((v) => v !== undefined).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN }
    const f = (v, n = 1) => (Number.isFinite(v) ? v.toFixed(n) : '-')
    console.log(`leveling-sim: ${SEEDS} runs, skill ${SKILL}, up to ${HOURS} h each (medians)`)
    console.log('level  minutes  this level  fights  deaths  fight s  life lost  island')
    for (let l = START; l <= GOAL; l++) {
      const rows = runs.map((r) => r.levels[l]).filter(Boolean)
      if (rows.length < SEEDS / 2) break
      console.log(`${String(l).padStart(5)}  ${f(mid(rows.map((r) => r.at / 60))).padStart(7)}  ${f(mid(rows.map((r) => r.took / 60))).padStart(10)}  ${f(mid(rows.map((r) => r.fights)), 0).padStart(6)}  ${f(rows.reduce((n, r) => n + r.deaths, 0) / rows.length, 2).padStart(6)}  ${f(mid(rows.map((r) => r.fightS))).padStart(7)}  ${f(mid(rows.map((r) => r.lost)) * 100, 0).padStart(8)}%  ${rows[0].site}`)
    }
    const all = (k) => mid(runs.map((r) => r.total[k]))
    const t = { hour: all('time') / 3600 }
    console.log(`per hour: ${f(all('fights') / t.hour, 0)} fights, ${f(all('kills') / t.hour, 0)} kills, ${f(all('items') / t.hour, 0)} items, ${f(all('deaths') / t.hour)} deaths; gap between fights ${f(all('gap'))} s; ranks beaten ${runs.map((r) => Object.values(r.ranks).join('/')).join(' ')} (champion/leader/unique)`)
    console.log('seconds a fight, by rank: ' + ['common', 'champion', 'leader', 'unique'].map((k) => `${k} ${f(mid(runs.flatMap((r) => r.byRank[k] ?? [])))}`).join(', '))
    const at = (l) => mid(runs.map((r) => (r.levels[l] ? r.levels[l].at / 60 : undefined)))
    const bad = []
    if (START === 1 && GOAL >= 10) {
      if (!(at(5) >= 6 && at(5) <= 35)) bad.push(`level 5 after ${f(at(5))} min, band 6-35`)
      if (!(at(10) >= 30 && at(10) <= 110)) bad.push(`level 10 after ${f(at(10))} min, band 30-110`)
    }
    if (!(all('gap') <= 30)) bad.push(`${f(all('gap'))} s between fights, at most 30`)
    if (!(all('deaths') / t.hour <= 8)) bad.push(`${f(all('deaths') / t.hour)} deaths an hour, at most 8`)
    for (const b of bad) console.log('OUT  ' + b)
    console.log(bad.length ? `leveling-sim: ${bad.length} out of band` : 'leveling-sim: pace in band')
    if (bad.length && !process.argv.includes('--report')) process.exitCode = 1
  })
  return
}

const fs = require('node:fs'), ts = require('typescript')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { expedition, fresh, equipGear, maxHp } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const { islands, dist, ground, place, step, angle } = require('../src/game/world.ts')
const { landBand } = require('../src/game/patrols.ts')
const { itemPower, attrPointsLeft, BASE_BY_ID } = require('../src/game/items/index.ts')
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
class Input {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1
  keys = new Set(); press = new Set(); release = new Set()
  holding(key) { return this.keys.has(key) }
  hit(key) { return this.press.delete(key) }
  lifted(key) { return this.release.delete(key) }
  up(key) { if (this.keys.delete(key)) this.release.add(key) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() }
  clean() { this.press.clear(); this.release.clear() }
}
const seed = arg('seed', 1), rng = seeded(seed * 9973)
Math.random = seeded(seed * 7717) // item uids and world rolls: a run repeats
const settings = { ...defaults, binds: { ...defaults.binds } }
let site = SITE, dt = 1 / 60
let s
function land(j) {
  s = new Simulation(j, new Input(), () => {})
  s.paused = false
  s.packs.rng = seeded(seed * 31 + site)
  s.combat.rng = seeded(seed * 37 + site)
}
land(expedition(settings, site, false, { ...fresh(settings), level: START }))
s.j.hp = maxHp(s.j)
const levels = {}, total = { time: 0, fights: 0, kills: 0, items: 0, deaths: 0, gap: 0 }, ranks = { champion: 0, leader: 0, unique: 0 }, byRank = {}, gaps = []
let clock = 0, row = null, level = 0, wasFight = 0, fightHp = 0, lastEnd = 0, foes = [], rank = 'common'
let swing = null, skip = new Map(), goal = null, stuck = 0, away = 0, held = 0
const start = () => { level = s.j.level; row = levels[level] = { at: clock, took: 0, fights: 0, deaths: 0, fightS: 0, lost: 0, site: islands[site].name, S: [], L: [] } }
const finish = () => { row.took = clock - row.at; row.fightS = row.S.length ? row.S.reduce((a, b) => a + b, 0) / row.S.length : undefined; row.lost = row.L.length ? row.L.reduce((a, b) => a + b, 0) / row.L.length : undefined; delete row.S; delete row.L }
start()
function outfit() {
  const j = s.j
  for (const it of [...j.stash]) {
    const base = BASE_BY_ID[it.baseId], worn = j.equipped[it.slot]
    if (base.reqLevel <= j.level && (it.slot !== 'weapon' || base.weaponSchool === j.weapon) && (!worn || itemPower(it) > itemPower(worn))) equipGear(j, it)
  }
  if (j.stash.length > 45) j.stash.splice(0, j.stash.length - 20)
  const keys = ['might', 'resolve', 'grace', 'lore']
  for (let n = attrPointsLeft(j); n > 0; n--) { const k = keys[(j.level + n) % 2]; j.attrs = { ...j.attrs, [k]: j.attrs[k] + 1 } ; j.gearVersion++ }
}
while (clock < HOURS * 3600 && s.j.level < GOAL + 1) {
  const j = s.j, c = s.combat, i = s.input
  i.x = i.z = 0
  i.up('sprint')
  const live = c.live.filter((m) => !m.boat), busy = live.length > 0
  if (s.paused) { // the defeat card or a found place: read it and go on
    if (s.defeat) { row.deaths++; total.deaths++; s.defeat = null; swing = null; if (wasFight) { wasFight = 0; lastEnd = clock } }
    clock += 6; total.time += 6
    s.paused = false
  }
  if (busy && !wasFight) {
    wasFight = clock || 1e-6; fightHp = j.hp; foes = live
    rank = live.find((m) => m.rank)?.rank ?? 'common'
    if (lastEnd) gaps.push(clock - lastEnd)
  }
  if (!busy && wasFight) {
    const took = clock - wasFight, won = foes.every((m) => m.hp <= 0)
    if (won) { row.fights++; total.fights++; row.S.push(took); row.L.push(Math.max(0, (fightHp - j.hp) / maxHp(j))); (byRank[rank] ??= []).push(took); if (rank !== 'common') ranks[rank]++ }
    wasFight = 0; lastEnd = clock; goal = null
  }
  if (j.level !== level) { finish(); outfit(); start() }
  let to = null, run = false
  if (busy) {
    for (const m of live) if (!foes.includes(m)) foes.push(m)
    const m = live.reduce((a, b) => (dist(a, j) < dist(b, j) ? a : b)), d = dist(m, j)
    const ring = c.hazards.find((h) => dist(h, j) < h.r + 0.3 && h.left < 1)
    const threatM = live.find((o) => (o.wind > 0 && o.wind < 0.2 && dist(o, j) < 6) || (o.dash && dist(o, j) < 4))
    if (ring && (ring.sure ??= rng() < SKILL + 0.2)) { to = step(j, angle(ring, j), 5); run = true }
    else to = m
    j.yaw = angle(j, m)
    if (threatM && swing?.m !== threatM) {
      swing = { m: threatM }
      if (rng() < SKILL) { i.press.add('dodge'); i.x = rng() < 0.5 ? 1 : -1; i.keys.delete('attack'); held = 0 }
    }
    if (!threatM) swing = null
    if (to === m && d < 2.2) to = null
    if (d < 3 && !ring) {
      // A light, light, heavy rhythm
      if (!i.holding('attack')) { if (c.strikeDelay <= 0 && !c.pending) { i.keys.add('attack'); held = total.swings = (total.swings ?? 0) + 1; held = held % 3 === 0 ? 0.62 : 0.05 } }
      else if ((held -= dt) <= 0) i.up('attack')
    }
    if (live.length > 1 && j.spirit > 45 && d < 6 && rng() < dt) i.press.add('sunburst')
    if (j.hp < maxHp(j) * 0.4 && rng() < dt * 1.5) i.press.add('eat')
  } else {
    i.keys.delete('attack')
    const loot = s.groundItems.find((g) => dist(g, j) < 30 && !g.miss)
    if (loot) { to = loot; run = true; if ((loot.t = (loot.t ?? 0) + dt) > 14) loot.miss = true }
    else if (j.hp < maxHp(j) * 0.55) { outfit(); if (rng() < dt) i.press.add('eat') } // catch breath
    else {
      if (!goal || goal.until > s.time || (skip.get(goal.spot.id) ?? 0) > s.time) {
        outfit()
        const fit = s.packs.list.filter((p) => p.until <= s.time && (skip.get(p.spot.id) ?? 0) <= s.time && p.spot.level <= j.level + (p.spot.unique ? 0 : 2))
        const pool = fit.length ? fit : s.packs.list.filter((p) => p.until <= s.time && (skip.get(p.spot.id) ?? 0) <= s.time)
        // Nearest first, a level match worth some steps
        goal = pool.sort((a, b) => dist(a.spot, j) + 14 * Math.abs(a.spot.level - j.level) - dist(b.spot, j) - 14 * Math.abs(b.spot.level - j.level))[0] ?? null
        stuck = 0; away = Infinity
      }
      if (goal) {
        to = goal.foes[0] ?? goal.spot; run = true
        const d = dist(goal.spot, j)
        if (d < away - 1.5) { away = d; stuck = 0 } else if ((stuck += dt) > 12) { skip.set(goal.spot.id, s.time + 240); goal = null }
        if (d < 3 && goal && !goal.foes.length) skip.set(goal.spot.id, s.time + 60) // walked onto an empty spot
      }
    }
  }
  if (to) {
    const dir = angle(j, to) + (stuck > 2 ? Math.sin(clock * 0.9) * 1.5 : 0)
    if (!busy) j.yaw = dir
    const off = dir - j.yaw
    i.z = Math.cos(off); i.x = i.x || -Math.sin(off) * 0
    if (busy && to !== live[0] && c.hazards.length) { j.yaw = dir; i.z = 1 }
    if (run && j.stamina > 30) i.keys.add('sprint')
    if (stuck > 1 && rng() < dt * 2) i.press.add('jump')
  }
  const items = j.stash.length, up = live.length
  s.update(dt)
  s.input.clean()
  total.items += Math.max(0, s.j.stash.length - items)
  total.kills += Math.max(0, up - s.combat.live.filter((m) => !m.boat).length)
  clock += dt; total.time += dt
  // The island is outgrown: sail on (two minutes)
  if (!s.combat.live.length && !wasFight && site < 7 && s.j.level > landBand(0, site, 0)[1]) {
    site++
    clock += 120; total.time += 120; lastEnd = 0
    const p = place(site, 0, 40)
    s.j.x = p.x; s.j.z = p.z; s.y = Math.max(0, ground(p)); goal = null; skip = new Map()
  }
}
finish()
total.gap = gaps.sort((a, b) => a - b)[gaps.length >> 1]
process.stdout.write(JSON.stringify({ levels, total, ranks, byRank, slain: s.j.slain }))

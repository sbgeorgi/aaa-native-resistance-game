// SPEC2 §11.4 / §14 (T6): headless progression sim through the real duel simulation, seeded, no WebGL.
// Measures strikes-to-kill (and seconds) and hits-to-die at AL 26/41/56/70 against the §5.2 foes with expected gear, drops per
// 100 kills and per combat hour by rarity, pity frequency, and where a full campaign lands (tools/campaign.cjs).
// Out-of-band values are reported, never tuned away. Exits 1 on any OUT (the gate); --report prints and exits 0.
// Usage: node tools/progression-sim.cjs [--tables=<tables.json>] [--out=<report.json>] [--fights=200] [--report]
const fs = require('node:fs'), ts = require('typescript'), path = require('node:path'), { execFileSync } = require('node:child_process')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d
const FIGHTS = Number(arg('fights', 200)), STRICT = !process.argv.includes('--report') // a gate by default; --report only prints
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { step, angle } = require('../src/game/world.ts')
const { foeKind } = require('../src/game/combat.ts')
const { ZONES } = require('../src/game/zones.ts')
const { enemies, bosses } = require('../src/game/catalog.ts')
const { maxHp, courtFlags } = require('../src/game/journey.ts')
const P = require('../src/game/progression.ts')
const { STAT_KEYS, rollItem, recordDrop, pityForce, SLOTS, RARITIES_ORDER, computeStats, itemPower } = require('../src/game/items/index.ts')
const { campaign } = require('../src/game/missions.ts')

// mulberry32: one seed per fight, so every number below reproduces
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const ALS = [26, 41, 56, 70]
const TTK_BAND = { foot: [1, 3], elite: [3, 7], boss: [4, 22] } // lead H4 (strikes)
const HTD_BAND = { foot: [15, 30], elite: [12, 20], boss: [10, 16] } // §5.2 hits-to-die
// §4 expected gear at ilvl = AL: every stat from tables.json gearExpectByIlvl when given, else dmgInc/lifeInc from progression.ts
const tablesPath = arg('tables', '')
const gearTable = tablesPath ? JSON.parse(fs.readFileSync(tablesPath, 'utf8')).gearExpectByIlvl : null
const zeros = Object.fromEntries(Object.keys(STAT_KEYS).map((k) => [k, 0]))
function expectedStats(al) {
  const row = gearTable ? gearTable[String(al)] : { dmgInc: P.EXPECTED_GEAR_DMG_INC[al - 1], lifeInc: P.EXPECTED_GEAR_LIFE_INC[al - 1] }
  const s = { ...zeros, ...row }
  // 0.24: the on-curve character wears K_GEAR of the table (the foes are tuned to the same share) and wields a weapon at item level AL
  s.dmgInc *= P.K_GEAR; s.lifeInc *= P.K_GEAR
  s.magicFind = Math.min(P.MAGIC_FIND_CAP, s.magicFind)
  return s
}
class Input {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1
  keys = new Set(); press = new Set(); release = new Set()
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  up(k) { this.keys.delete(k); this.release.add(k) } reset() { this.keys.clear() } clean() { this.press.clear(); this.release.clear() }
}
const realRandom = Math.random
function duel(name, al, stats, rng) {
  Math.random = rng // a few presentation paths still call Math.random; seed them too
  const s = new Simulation(fieldJourney('duel', 'Balanced'), new Input(), () => {}, 'duel'), c = s.combat, j = s.j
  s.paused = false
  j.settings.difficulty = 'Balanced'
  j.weapon = 1 // Macana, the §5.2 reference weapon
  j.equipped = { ...j.equipped, weapon: { uid: 'sim-weapon', baseId: 'w_macana', ilvl: Math.min(al, 73), rarity: 'normal', affixes: [], bq: 0.5 } } // 0.24: weapon power grows with item level
  j.level = Math.min(al, P.LEVEL_CAP) // H3: the player term is min(AL, 60)
  j.flags = [...j.flags.filter((f) => !courtFlags.includes(f)), ...courtFlags.slice(0, P.courtsAt(al))] // H5 courts term
  c.gear = () => ({ stats, activeHooks: new Set() })
  c.rng = rng
  c.mobs = []
  c.start(name, 1, j, 'optional', '', al)
  return { s, c, j, m: c.mobs[0] }
}
const front = (d) => { Object.assign(d.m, step(d.j, d.s.facing, 2)); d.m.yaw = angle(d.m, d.j) }
// Light committed strikes through action() (combo, crit, Pedernal, attackSpeed all live) until the foe falls. The foe neither guards
// nor dodges: this is the §5.2 design TTK under real damage code, an upper bound on DPS
function strikesToKill(name, al, stats, seed) {
  const rng = seeded(seed), d = duel(name, al, stats, rng)
  let n = 0, secs = 0
  while (d.m.hp > 0 && n < 400) {
    front(d)
    Object.assign(d.m, { guard: null, stun: 0, staggered: 0, wind: 0 })
    d.c.strikeDelay = 0; d.c.safe = 0; d.j.stamina = 1e4
    d.c.action(false, false, true, ZONES[Math.floor(rng() * ZONES.length)])
    n++
    secs += d.c.strikeDelay
  }
  return { n, secs }
}
// Unguarded foe blows through damage() (dmgRed and the 0.4 floor live) until they add up to the player's max life
function hitsToDie(name, al, stats, seed) {
  const rng = seeded(seed), d = duel(name, al, stats, rng)
  const life = maxHp(d.j) * (1 + stats.lifeInc / 100) // maxHp(j) reads the journey's real gear (none here); the stub adds expected lifeInc
  let n = 0, taken = 0
  while (taken < life && n < 400) {
    front(d)
    d.c.safe = 0; d.c.guard = false; d.j.hp = 1e6; d.m.heavy = false
    const before = d.j.hp
    d.c.damage(d.m.power, d.m)
    taken += before - d.j.hp
    n++
  }
  return n
}
const stat = (xs) => {
  const v = [...xs].sort((a, b) => a - b), mean = v.reduce((a, b) => a + b, 0) / v.length
  return { mean: +mean.toFixed(2), p10: v[Math.floor(v.length * 0.1)], p90: v[Math.floor(v.length * 0.9)] }
}
const inBand = (x, [lo, hi]) => x >= lo && x <= hi
const report = { fights: FIGHTS, tables: tablesPath || null, ttk: [], out: [], drops: [], gear: [], story: null, pity: null, campaign: null }

// 1. TTK and hits-to-die per milestone and foe
const foes = [...Object.keys(enemies).map((n) => [n, false]), ...Object.keys(bosses).map((n) => [n, true])]
for (const al of ALS) {
  const stats = expectedStats(al)
  for (const [name, boss] of foes) {
    const kind = foeKind(name, boss), strikes = [], secs = [], hits = []
    for (let f = 0; f < FIGHTS; f++) {
      const r = strikesToKill(name, al, stats, al * 100003 + f * 7919 + name.length)
      strikes.push(r.n); secs.push(r.secs)
      hits.push(hitsToDie(name, al, stats, al * 7 + f * 104729 + name.length))
    }
    const row = { al, name, kind, strikes: stat(strikes), seconds: stat(secs), hitsToDie: stat(hits) }
    row.ttkOk = inBand(row.strikes.mean, TTK_BAND[kind])
    row.htdOk = inBand(row.hitsToDie.mean, HTD_BAND[kind])
    report.ttk.push(row)
    if (!row.ttkOk) report.out.push(`TTK ${name} (${kind}) AL${al} = ${row.strikes.mean} strikes, band ${TTK_BAND[kind].join('-')}`)
    if (!row.htdOk) report.out.push(`hits-to-die ${name} (${kind}) AL${al} = ${row.hitsToDie.mean}, band ${HTD_BAND[kind].join('-')}`)
  }
}
Math.random = realRandom

// 2. Drops per 100 kills and per combat hour (fighting time only: 3600 / mean TTK seconds for that kind at that AL; no travel)
const KILLS = 20000
for (const al of ALS) {
  const mf = expectedStats(al).magicFind
  for (const kind of ['foot', 'elite', 'boss']) {
    const rng = seeded(al * 31 + kind.length), j = { pity: { elite: 0 }, foundUniques: [] }, tally = Object.fromEntries(RARITIES_ORDER.map((r) => [r, 0])), band = P.bandOf(al)
    let none = 0
    for (let k = 0; k < KILLS; k++) {
      const ilvl = al + (kind === 'elite' ? 2 : kind === 'boss' ? 3 : 0)
      const forceRarity = pityForce(j.pity, kind, band, ilvl)
      const item = rollItem({ ilvl, slot: SLOTS[Math.floor(rng() * SLOTS.length)], kind, magicFind: mf, rng, forceRarity, band, al, level: 60, pity: j.pity, seen: j.foundUniques })
      recordDrop(j, kind, item, band, ilvl)
      if (item) tally[item.rarity]++
      else none++
    }
    const rows = report.ttk.filter((r) => r.al === al && r.kind === kind), secs = rows.reduce((a, r) => a + r.seconds.mean, 0) / rows.length
    const perHour = 3600 / secs
    report.drops.push({
      al, kind, magicFind: +mf.toFixed(2), killsPerCombatHour: Math.round(perHour),
      per100: Object.fromEntries(Object.entries(tally).map(([r, n]) => [r, +((n / KILLS) * 100).toFixed(3)])),
      perHour: Object.fromEntries(Object.entries(tally).map(([r, n]) => [r, +((n / KILLS) * perHour).toFixed(2)])),
      noDrop: +(none / KILLS).toFixed(4),
    })
  }
}

// 3. Gear: what the new generator rolls for a kit. Kit = per slot the best (itemPower) of 8 rares at ilvl = AL, wielder school rotating.
// Reported against K_GEAR x the expected tables, not gated: 023's own rare kits sit near a third of the table (the table also stands for
// attributes, tempers and crafting), so the spec's 5% band needs a kit definition from the lead. The ratio is what refitting K_GEAR would read.
{
  const KITS = 400, BEST_OF = 8
  for (const al of [6, 12, 20, 30, 42, 56, 70]) {
    const rng = seeded(al * 77), band = P.bandOf(al)
    let dmg = 0, life = 0
    for (let n = 0; n < KITS; n++) {
      const eq = {}, school = n % 7
      for (const slot of SLOTS) {
        let best = null
        for (let m = 0; m < BEST_OF; m++) {
          let it = null
          while (!it) it = rollItem({ ilvl: al, slot, kind: 'boss', magicFind: 0, rng, forceRarity: 'rare', school, band })
          if (!best || itemPower(it) > itemPower(best)) best = it
        }
        eq[slot] = best
      }
      const a = computeStats(eq, {}, school)
      dmg += a.stats.dmgInc; life += a.stats.lifeInc
    }
    const d = dmg / KITS, l = life / KITS, td = P.EXPECTED_GEAR_DMG_INC[al - 1], tl = P.EXPECTED_GEAR_LIFE_INC[al - 1]
    report.gear.push({ al, dmgInc: +d.toFixed(1), lifeInc: +l.toFixed(1), dmgIncOfTable: +(d / td).toFixed(2), lifeIncOfTable: +(l / tl).toFixed(2) })
  }
}

// 3b. Story drops (scripted kills only): every fight step of the campaign rolled through the real generator with pity carried across missions, mean of 20 runs
{
  const RUNS = 20, tot = { items: 0, legendary: 0, setUnique: 0, ancestral: 0 }
  for (let run = 0; run < RUNS; run++) {
    const rng = seeded(9000 + run), j = { pity: { elite: 0 }, foundUniques: [] }
    for (const m of campaign) {
      const row = P.MISSION_TABLE.find((r) => r.id === m.id), band = P.bandOf(row.al)
      for (const b of m.steps) {
        if (b.kind !== 'fight') continue
        const boss = !!bosses[b.enemy], kind = foeKind(b.enemy, boss), ilvl = row.al + (kind === 'elite' ? 2 : kind === 'boss' ? 3 : 0)
        for (let c = 0; c < (b.count || 1); c++) {
          const item = rollItem({ ilvl, slot: SLOTS[Math.floor(rng() * SLOTS.length)], kind, magicFind: 0, rng, forceRarity: pityForce(j.pity, kind, band, ilvl), band, al: row.al, level: row.lv, pity: j.pity, seen: j.foundUniques })
          recordDrop(j, kind, item, band, ilvl)
          if (!item) continue
          tot.items++
          if (item.rarity === 'legendary') tot.legendary++
          if (item.rarity === 'set' || item.rarity === 'unique') tot.setUnique++
          if (item.rarity === 'ancestral') tot.ancestral++
        }
      }
    }
  }
  report.story = Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, +(v / RUNS).toFixed(1)]))
  // shortcut: reported, not gated. Only the scripted fight steps are counted; the spec's 250-350 items / 12-20 legendaries / 9-16 sets
  // plus uniques are for a whole story with free-roam kills, which nothing here models. Read it as a floor.
}

// 4. Pity frequency: elite kills at AL 41 (band E2) with expected MF through the real roll; how many uniques were forced by pity
{
  const rng = seeded(424242), j = { pity: { elite: 0 }, foundUniques: [] }, N = 1000000, mf = expectedStats(41).magicFind, band = P.bandOf(41)
  let uniques = 0, forced = 0, gaps = [], since = 0
  for (let k = 0; k < N; k++) {
    const force = pityForce(j.pity, 'elite', band, 43)
    const item = rollItem({ ilvl: 43, slot: SLOTS[Math.floor(rng() * SLOTS.length)], kind: 'elite', magicFind: mf, rng, forceRarity: force, band, al: 41, level: 60, pity: j.pity, seen: j.foundUniques })
    recordDrop(j, 'elite', item, band, 43)
    since++
    if (item && item.rarity === 'unique') { uniques++; if (force === 'unique') forced++; gaps.push(since); since = 0 }
  }
  report.pity = { eliteKills: N, threshold: P.PITY.unique[P.pityGroup(band)], uniques, forced, forcedShare: +(forced / uniques).toFixed(4), killsPerUnique: stat(gaps) }
  if (report.pity.forcedShare >= 0.1) report.out.push(`pity forces ${(report.pity.forcedShare * 100).toFixed(1)}% of uniques, band under 10%`)
}

// 5. Campaign end level (tools/campaign.cjs pays mission XP and story kill XP through xp())
{
  const out = execFileSync(process.execPath, [path.join(__dirname, 'campaign.cjs')], { encoding: 'utf8', timeout: 240000 })
  const m = out.match(/Campaign XP: missions (\d+), story kills (\d+) \(estimate\), total (\d+), level (\d+)/)
  if (!m) throw Error('campaign.cjs printed no Campaign XP line')
  const [missions, kills, total, level] = m.slice(1).map(Number)
  report.campaign = { missions, kills, total, level, missionXpMult: P.MISSION_XP_MULT, target: [25, 30], tolerance: [24, 31], ok: level >= 24 && level <= 31 }
  if (!report.campaign.ok) report.out.push(`campaign ends at L${level}, tolerance 24-31`)
}

// Output
const fmt = (r) => `AL${String(r.al).padStart(2)} ${r.name.padEnd(20)} ${r.kind.padEnd(5)} strikes ${String(r.strikes.mean).padStart(6)} [${r.strikes.p10}-${r.strikes.p90}] ${r.ttkOk ? 'ok ' : 'OUT'}  ${String(r.seconds.mean).padStart(5)} s  hits-to-die ${String(r.hitsToDie.mean).padStart(6)} ${r.htdOk ? 'ok' : 'OUT'}`
console.log(`TTK bands (strikes) foot ${TTK_BAND.foot.join('-')} elite ${TTK_BAND.elite.join('-')} boss ${TTK_BAND.boss.join('-')}; hits-to-die foot ${HTD_BAND.foot.join('-')} elite ${HTD_BAND.elite.join('-')} boss ${HTD_BAND.boss.join('-')}; ${FIGHTS} fights each`)
for (const r of report.ttk) console.log(fmt(r))
for (const d of report.drops) console.log(`drops AL${d.al} ${d.kind.padEnd(5)} MF ${d.magicFind} ${d.killsPerCombatHour} kills/combat-h per100 ${JSON.stringify(d.per100)} perHour ${JSON.stringify(d.perHour)}`)
for (const g of report.gear) console.log(`gear AL${g.al} kit (best of 8 rares a slot): dmgInc ${g.dmgInc} (${g.dmgIncOfTable} of table) lifeInc ${g.lifeInc} (${g.lifeIncOfTable} of table)`)
console.log(`story drops (campaign, mean of 20): ${JSON.stringify(report.story)}`)
const p = report.pity
console.log(`pity: ${p.eliteKills} elite kills, ${p.uniques} uniques, ${p.forced} forced at ${p.threshold} (${(p.forcedShare * 100).toFixed(1)}%), kills per unique mean ${p.killsPerUnique.mean} p90 ${p.killsPerUnique.p90}`)
const c = report.campaign
console.log(`campaign: missions ${c.missions} + kills ${c.kills} = ${c.total} XP, level ${c.level} (MISSION_XP_MULT ${c.missionXpMult}; target 25-30, tolerance 24-31) ${c.ok ? 'ok' : 'OUT'}`)
console.log(report.out.length ? `OUT OF BAND (${report.out.length}):\n  ${report.out.join('\n  ')}` : 'all bands met')
const outPath = arg('out', '')
if (outPath) fs.writeFileSync(outPath, JSON.stringify(report, null, 1))
if (STRICT && report.out.length) process.exit(1)

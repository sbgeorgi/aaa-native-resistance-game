// Temple layouts, headless: 8 temples x 60 seeds. `node tools/dungeon-check.cjs [seeds] [--dump plans.json]`
const fs = require('fs')
const path = require('path')
const ts = require('typescript')

require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file)
const ROOT = path.join(__dirname, '..')
const load = (rel) => require(path.join(ROOT, rel))
const { dungeon, dungeonFor } = load('src/game/dungeon.ts')
const { Plan, W, D, SOLID, FLOOR, PIT, OX, OZ } = load('src/game/dungeon-plan.ts')
const { campaign } = load('src/game/missions.ts')
const manifest = path.join(ROOT, '.scratch/world/reports/asset-manifest.json')
const ids = fs.existsSync(manifest) ? new Set(Object.values(JSON.parse(fs.readFileSync(manifest, 'utf8'))).flat().map((a) => a?.id)) : null

const dumpAt = process.argv.indexOf('--dump')
const SEEDS = Number(process.argv[2]) || 60
const beats = campaign.flatMap((m) => m.steps.map((s, i) => ({ site: m.site, id: m.id, beat: i, inside: s.inside, points: s.points }))).filter((b) => b.inside)

// flood from the entrance over cells a body fits, minus `blocked`
function flood(plan, blocked) {
  const d = new Int32Array(W * D).fill(-1),
    q = [plan.at(0, 2.5)]
  d[q[0]] = 0
  for (let a = 0; a < q.length; a++)
    for (const m of [q[a] - 1, q[a] + 1, q[a] - W, q[a] + W])
      if (d[m] < 0 && plan.walk[m] && !blocked?.has(m)) (d[m] = d[q[a]] + 1), q.push(m)
  return d
}
function near(plan, d, p, r = 3) {
  let best = -1
  for (let i = -r; i <= r; i++)
    for (let k = -r; k <= r; k++) {
      const v = d[plan.at(p.x + i, p.z + k)]
      if (v >= 0 && (best < 0 || v < best)) best = v
    }
  return best
}
// everything a spike bed or a vent ever covers: there must still be a way round.
// The boulder and the blades pass by; the stone only has to leave room beside it.
function hazards(plan) {
  const set = new Set()
  for (let k = 0; k < D; k++)
    for (let i = 0; i < W; i++) {
      const x = OX + i + 0.5,
        z = OZ + k + 0.5
      if (plan.grid[k * W + i] !== FLOOR) continue
      for (const t of plan.traps) {
        let hit = false
        if (t.type === 'spikes') hit = Math.abs(x - t.x) < t.w / 2 && Math.abs(z - t.z) < t.d / 2
        else if (t.type === 'flame' || t.type === 'jet') {
          const f = (x - t.x) * Math.sin(t.yaw) + (z - t.z) * Math.cos(t.yaw),
            s = Math.abs((x - t.x) * Math.cos(t.yaw) - (z - t.z) * Math.sin(t.yaw))
          hit = f > 0 && f < t.reach && s < 0.45 + 0.13 * f
        }
        if (hit) set.add(k * W + i)
      }
    }
  return set
}
const print = (p) => JSON.stringify([Array.from(p.grid).reduce((h, v, i) => (Math.imul(h, 31) + v * (i + 1)) | 0, 7), p.rooms, p.torches, p.props, p.urns, p.traps, p.chests, p.gates, p.steles, p.beats])

let failed = 0
const dump = []
// generation alone, warmed up, best of three (other load on the machine is not the generator's): the budget is 30 ms
for (let i = 0; i < 40; i++) new Plan(i % 8, 1000 + i, false)
const gen = []
for (let site = 0; site < 8; site++)
  for (let seed = 0; seed < 20; seed++) {
    let best = Infinity
    for (let n = 0; n < 3; n++) {
      const t0 = performance.now()
      new Plan(site, seed, false)
      best = Math.min(best, performance.now() - t0)
    }
    gen.push(best)
  }
gen.sort((a, b) => a - b)
console.log(`generation ms: median ${gen[gen.length >> 1].toFixed(1)}  worst seed ${gen.at(-1).toFixed(1)}`)
if (gen.at(-1) > 30) (failed++, console.log('FAIL slow generation'))
const started = performance.now()
for (let site = 0; site < 8; site++) {
  const bad = new Map()
  const fail = (what, seed) => bad.set(what, [...(bad.get(what) ?? []), seed])
  const walks = []
  let spacing = 99,
    rooms = 0,
    traps = {},
    torches = 0
  for (let seed = 0; seed < SEEDS; seed++) {
    const d = dungeon(site, seed, false)
    const plan = d.plan
    let rnd = seed * 31 + site + 1
    const rand = () => (rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0) / 4294967296
    const centre = (r) => ({ x: r.x, z: r.z })
    rooms += plan.rooms.length
    torches += plan.torches.length
    for (const t of plan.traps) {
      traps[t.type] = (traps[t.type] || 0) + 1
      if (!(t.period >= 2.5 && t.phase >= 0 && t.phase < 1) || (t.type === 'boulder' && t.r > 1.2)) fail(`bad ${t.type}`, seed)
    }

    // gates as built: both seals in reach, warden and secret shut away
    const shut = flood(plan)
    for (const r of [plan.sealRoom, plan.riteRoom]) if (near(plan, shut, centre(r), 6) < 0) fail(`${r.kind} behind a gate`, seed)
    if (near(plan, shut, centre(plan.wardenRoom), 6) >= 0) fail('warden open without seals', seed)
    for (const r of plan.rooms.filter((v) => v.kind === 'secret')) if (near(plan, shut, centre(r), 2) >= 0) fail('secret open', seed)
    for (const g of plan.gates) plan.openGate(g)
    const open = flood(plan)
    for (const r of plan.rooms) if (near(plan, open, centre(r), 6) < 0) fail(`${r.kind} unreachable`, seed)
    const walk = near(plan, open, centre(plan.wardenRoom), 6)
    walks.push(walk / 4.5)
    const safe = flood(plan, hazards(plan))
    for (const r of [plan.riteRoom, plan.wardenRoom]) if (near(plan, safe, centre(r), 6) < 0) fail('no way past the traps', seed)

    // warden room: 33 m, bare to 12 m
    const b = plan.wardenRoom
    if (b.w !== 33 || plan.solids.some((s) => Math.hypot(s.x - b.x, s.z - b.z) - s.r < 12)) fail('warden floor crowded', seed)

    const pois = d.pois()
    if (pois.length !== 4 || pois.some((p, i) => p.id !== `tomb_${site}_${i}` || near(plan, open, p, 2) < 0)) fail('poi', seed)
    if (plan.steles.length !== 3) fail('steles', seed)
    if (!plan.shrineRoom && !plan.curseRoom && plan.rooms.filter((r) => r.path < 0).length < 2) fail('side rooms lost', seed)

    for (const beat of beats.filter((v) => v.site === site)) {
      const pts = d.anchor(beat.id, beat.beat)
      if (!pts || pts.length !== beat.points.length) {
        fail(`anchor count ${beat.id}:${beat.beat}`, seed)
        continue
      }
      pts.forEach((p, i) => {
        const exit = p.x === 0 && p.z === 5
        for (let a = 0; a < 16; a++) if (plan.tile(p.x + Math.cos(a * 0.3927) * 1.99, p.z + Math.sin(a * 0.3927) * 1.99) === SOLID) return fail(`anchor near stone ${beat.id}:${beat.beat}`, seed)
        if (!exit && !plan.walk[plan.at(p.x, p.z)]) fail(`anchor in furniture ${beat.id}:${beat.beat}`, seed)
        if (near(plan, open, p, 1) < 0) fail(`anchor unreachable ${beat.id}:${beat.beat}`, seed)
        for (const q of pts.slice(i + 1)) spacing = Math.min(spacing, Math.hypot(p.x - q.x, p.z - q.z))
      })
    }
    if (ids) for (const p of [...plan.props, ...plan.urns]) if (!ids.has(p.model)) fail(`unknown model ${p.model}`, seed)

    for (let k = 0; k < D; k++)
      for (let i = 0; i < W; i++) {
        if (!plan.walk[k * W + i]) continue
        const x = OX + i + 0.5,
          z = OZ + k + 0.5
        if (!plan.torches.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 <= 81)) fail('dark floor', seed)
        const y = d.floor({ x, z })
        if (!(y >= -0.3 && y <= 18)) fail('floor out of range', seed)
      }
    const some = () => {
      const r = plan.rooms[Math.floor(rand() * plan.rooms.length)]
      return { x: r.x + (rand() - 0.5) * (r.w + 12), z: r.z + (rand() - 0.5) * (r.d + 12) }
    }
    for (let n = 0; n < 150; n++) {
      const p = n ? some() : { x: 900, z: -900 }
      d.confine(p)
      if (plan.tile(p.x, p.z) !== FLOOR) fail('confine left a point in stone', seed)
      const a = some(),
        c = some()
      if (d.sight(a, c) !== d.sight(c, a)) fail('sight lopsided', seed)
    }

    // follow toward() from the door to the warden
    const goal = plan.nearest(centre(plan.wardenRoom)),
      hero = { ...d.spawn }
    let steps = 0
    while (Math.hypot(hero.x - goal.x, hero.z - goal.z) > 2 && steps++ < 1200) {
      const next = d.toward(hero, goal),
        len = Math.hypot(next.x - hero.x, next.z - hero.z) || 1,
        stride = Math.min(0.4, len)
      hero.x += ((next.x - hero.x) / len) * stride
      hero.z += ((next.z - hero.z) / len) * stride
      d.confine(hero)
    }
    if (steps >= 1200) fail('toward() stuck', seed)

    // the story visit is the same temple with every gate open
    if (seed % 6 === 0) {
      const again = new Plan(site, seed, false),
        story = new Plan(site, seed, true)
      for (const g of plan.gates) g.kind === 'ambush' ? plan.openGate(g) : plan.shutGate(g)
      if (print(again) !== print(plan)) fail('not deterministic', seed)
      if (story.gates.some((g) => !g.open) || story.grid.includes(2) || story.rooms.length !== plan.rooms.length) fail('story gates', seed)
    }
    if (dumpAt > 0 && seed === 1) {
      const p = new Plan(site, seed, false)
      dump.push({ site, w: W, h: D, ox: OX, oz: OZ, g: p.grid.join(''), pit: PIT, rooms: p.rooms, gates: p.gates, traps: p.traps, torches: p.torches, pillars: p.pillars, props: p.props, urns: p.urns, chests: p.chests, story: Object.values(p.beats).flat() })
    }
  }
  walks.sort((a, b) => a - b)
  const mid = (a) => a[a.length >> 1]
  const why = [...bad].map(([what, seeds]) => `${what} x${seeds.length} (seed ${seeds[0]})`).join('; ')
  failed += bad.size
  console.log(
    `temple ${site} ${bad.size ? 'FAIL' : 'ok'}  rooms ${(rooms / SEEDS).toFixed(1)}  walk s ${walks[0].toFixed(0)}/${mid(walks).toFixed(0)}/${walks.at(-1).toFixed(0)}  torches ${(torches / SEEDS).toFixed(0)}  traps ${Object.entries(traps).map(([k, v]) => `${k} ${(v / SEEDS).toFixed(1)}`).join(' ')}${spacing < 99 ? `  anchor gap ${spacing.toFixed(1)}` : ''}${why ? `  -- ${why}` : ''}`,
  )
  if (spacing < 5.4) (failed++, console.log(`temple ${site} FAIL anchors ${spacing.toFixed(1)} m apart`))
}
// dungeonFor: a run gets its own seed and shut gates, anyone else the open story temple
const run = dungeonFor({ cave: 2, delve: { run: { site: 2, seed: 9 } } })
const story = dungeonFor({ cave: 2, delve: { run: { site: 3, seed: 9 } } })
if (run.seed !== 9 || run.story || story.seed !== 0 || !story.story || dungeon(2, 9, false) !== run) (failed++, console.log('FAIL dungeonFor'))
if (dumpAt > 0) fs.writeFileSync(process.argv[dumpAt + 1], JSON.stringify(dump))
console.log(`${failed ? 'FAILED' : 'passed'} in ${((performance.now() - started) / 1000).toFixed(1)} s`)
process.exit(failed ? 1 : 0)

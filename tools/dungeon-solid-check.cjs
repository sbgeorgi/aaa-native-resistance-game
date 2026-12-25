// Bodies indoors, headless: nothing passes stone or a shut gate at any step length, nothing drawn can be walked through, stairs and sight
// agree with what is drawn. `node tools/dungeon-solid-check.cjs [--end-only]` (--end-only is the broken rule: the way is not walked)
const fs = require('fs')
const path = require('path')
const ts = require('typescript')

require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file)
const load = (rel) => require(path.join(__dirname, '..', rel))
const { dungeon, dungeonFor } = load('src/game/dungeon.ts')
const { campaign } = load('src/game/missions.ts')
const { W, D, SOLID, FLOOR, GATE, OX, OZ } = load('src/game/dungeon-plan.ts')
const { Rite } = load('src/game/delve/rites.ts')
const { TEMPLES } = load('src/game/delve/temples.ts')

const endOnly = process.argv.includes('--end-only')
const why = {}; const note = (k, v) => { (why[k] ??= []).push(v) }
const move = (d, to, from) => (endOnly ? d.confine(to) : d.confine(to, from))
let rnd = 7
const rand = () => (rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0) / 4294967296
const stone = (plan, x, z) => { const t = plan.tile(x, z); return t === SOLID || t === GATE }
/** how far a body of 0.42 reaches into anything that is not floor */
function wallOverlap(plan, p) {
  let near = 9
  const i0 = Math.floor(p.x - OX), k0 = Math.floor(p.z - OZ)
  for (let k = k0 - 1; k <= k0 + 1; k++)
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      if (plan.grid[k * W + i] === FLOOR) continue
      const x = OX + i, z = OZ + k
      near = Math.min(near, Math.hypot(p.x - Math.max(x, Math.min(x + 1, p.x)), p.z - Math.max(z, Math.min(z + 1, p.z))))
    }
  return Math.max(0, 0.42 - near)
}
/** metres of stone on the straight line, looked at every centimetre */
function through(plan, a, b) {
  const len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(len / 0.01)
  let inside = 0
  for (let i = 0; i <= n; i++) if (stone(plan, a.x + ((b.x - a.x) * i) / (n || 1), a.z + ((b.z - a.z) * i) / (n || 1))) inside++
  return (inside * len) / (n || 1)
}

/** a melee foe from `from`, her standing at `her`: 20 s of its steps */
function hunt(d, site, seed, from, her) {
  const m = { ...from }
  res.hunts++
  for (let k = 0; k < 1200; k++) {
    if (Math.hypot(m.x - her.x, m.z - her.z) < 1.6 && !d.sight(m, her)) return
    const w = d.toward(m, her), l = Math.hypot(w.x - m.x, w.z - m.z) || 1, to = { x: m.x + ((w.x - m.x) / l) * Math.min(l, 0.06), z: m.z + ((w.z - m.z) / l) * Math.min(l, 0.06) }
    d.confine(to, m)
    m.x = to.x
    m.z = to.z
  }
  res.stuck++
  note('stuck', [site, seed, from.x, from.z, her.x, her.z, m.x, m.z])
}
/** [temple, seed, foe x, z, her x, z] */
const STUCK = [[0, 1, -59.5, -90, -49, -89.75], [5, 0, -30, -55.5, -20.75, -55.75], [2, 1, -21.5, -23.5, -13, -25.75],
  // a step past the door of a cut-off corner sent the foe back, for good; a way through a rite fixture's cell
  [0, 0, -19.38, -67.45, -27.02, -71.49], [5, 0, -68.5, -70.5, -69.4, -75.5], [5, 0, 1.5, -1.5, 6.58, -2.14], [6, 0, -73.77, -95.54, -63.06, -97.74]]
// the same in other layouts: a way led through a rite fixture, a foe turned to and fro beside a post, a gap a hair too narrow, a room that
// furniture parts on the walk grid
const FAR = [[0, 3, 57.553, -30.386, 52.508, -25.252], [2, 10, 10.412, -58.488, 15.488, -56.133], [3, 10, -4.574, -22.17, -5.978, -27.184], [5, 9, 1.483, -50.517, 3.019, -44.305], [7, 3, 19.736, -20.109, 31.005, -17.562],
  [2, 24, -0.862, -76.974, -7.238, -79.942], [3, 21, -22.847, -110.419, -31.869, -104.012], [2, 16, 21.002, -21.848, 24.065, -26.268], [4, 27, -6.223, -27.841, 2.207, -21.6], [7, 27, 6.712, -17.917, -4.953, -18.061], [3, 15, -60.794, -71.325, -55.296, -77.493]]
/** can she get 2.5 m away from p, step by step? */
function leaves(d, p) {
  const key = (q) => Math.round(q.x * 10) + ',' + Math.round(q.z * 10), queue = [p], got = new Set([key(p)])
  for (let a = 0; a < queue.length && queue.length < 1500; a++)
    for (let w = 0; w < 8; w++) {
      const q = { x: queue[a].x + Math.cos(w * 0.7854) * 0.3, z: queue[a].z + Math.sin(w * 0.7854) * 0.3 }
      d.confine(q, queue[a])
      if (Math.hypot(q.x - p.x, q.z - p.z) > 2.5) return true
      const k = key(q)
      if (!got.has(k)) (got.add(k), queue.push(q))
    }
  return false
}
// saves made under the old rules that stood in a closed nook
const SAVES = { 0: [[4.22, -7.32]], 2: [[-40.13, -27.45]], 4: [[5.72, -7.32]], 7: [[27.62, -20.2]] }

const seeds = [0, 1, 2, 3]
const res = { hunts: 0, stuck: 0, loads: 0, nooks: 0, gateSteps: 0, gateCrossed: 0, fuzzSteps: 0, throughStone: 0, wall2cm: 0, wallWorst: 0, solid3cm: 0, fallen: 0, fallenWrong: 0, sightPairs: 0, sightFalseClear: 0, things: 0, thingsOpen: 0, lensOpen: 0, stair: 0, stairSlope: 0, nearMissed: 0, cut: 0, cutWhat: [] }
for (let site = 0; site < 8; site++)
  for (const seed of seeds) {
    const d = dungeon(site, seed, seed === 0), plan = d.plan
    new Rite(TEMPLES[site].rite, plan.riteRoom, plan, seed)
    // ---- stairs: the walked floor against the drawn treads
    for (const l of plan.links) {
      const run = l.dir === 0 ? Math.abs(l.z1 - l.z0) : Math.abs(l.x1 - l.x0)
      res.stairSlope = Math.max(res.stairSlope, Math.abs(l.h1 - l.h0) / run)
    }
    if (plan.tread)
      for (let k = 0; k < D; k++)
        for (let i = 0; i < W; i++)
          if (plan.grid[k * W + i] === FLOOR && plan.owner[k * W + i] >= 1000)
            for (let a = 0.02; a < 1; a += 0.096) for (let b = 0.02; b < 1; b += 0.096) { const e = Math.abs(plan.tread(OX + i + a, OZ + k + b) - d.floor({ x: OX + i + a, z: OZ + k + b })); if (e > 0.06) note('stair', [site, seed, i, k, a, b, +e.toFixed(3), plan.links[plan.owner[k * W + i] - 1000]]); res.stair = Math.max(res.stair, e) }
    // ---- a gate that falls on a body puts it in the room it shuts
    for (const g of plan.gates.filter((v) => v.kind === 'ambush')) {
      const room = plan.rooms[g.room]
      for (const n of g.cells)
        for (let q = 0; q < 8; q++) {
          const p = { x: OX + (n % W) + 0.05 + rand() * 0.9, z: OZ + Math.floor(n / W) + 0.05 + rand() * 0.9 }, at = { ...p }
          plan.shutGate(g)
          move(d, p, at)
          res.fallen++
          const side = g.across ? (p.z - g.z) * (room.z - g.z) : (p.x - g.x) * (room.x - g.x)
          if (!(side > 0) || stone(plan, p.x, p.z) || wallOverlap(plan, p) > 0.02) (res.fallenWrong++, note('fallen', [site, seed, at.x, at.z, p.x, p.z, g.x, g.z, g.across, wallOverlap(plan, p)]))
          plan.openGate(g)
        }
    }
    for (const g of plan.gates) plan.shutGate(g)
    // ---- straight at every shut gate, from touching it, one step of any length
    for (const g of plan.gates)
      for (const side of [-1, 1])
        for (const len of [0.3, 0.57, 0.93, 1.1, 2.5, 6])
          for (let q = 0; q < 5; q++) {
            const off = (rand() - 0.5) * (g.width - 1.6), turn = (rand() - 0.5) * 1.2
            const a = g.across ? { x: g.x + off, z: g.z + side * 0.95 } : { x: g.x + side * 0.95, z: g.z + off }
            d.confine(a)
            const to = g.across ? { x: a.x + Math.sin(turn) * len, z: a.z - side * Math.cos(turn) * len } : { x: a.x - side * Math.cos(turn) * len, z: a.z + Math.sin(turn) * len }
            move(d, to, a)
            res.gateSteps++
            if ((g.across ? (to.z - g.z) * side : (to.x - g.x) * side) < 0.5) res.gateCrossed++
          }
    // ---- hammering at random round walls and furniture, steps from a walk to a quarter second at a run
    const starts = []
    for (let n = 0; n < W * D; n++) if (plan.walk[n] && (!plan.walk[n - 1] || !plan.walk[n + 1] || !plan.walk[n - W] || !plan.walk[n + W])) starts.push(n)
    for (let w = 0; w < 120; w++) {
      const n = starts[Math.floor(rand() * starts.length)]
      let p = { x: OX + (n % W) + 0.5, z: OZ + Math.floor(n / W) + 0.5 }
      d.confine(p)
      const len = [0.07, 0.15, 0.3, 0.57, 1.1, 2.5][w % 6]
      let a = rand() * 6.28
      for (let s = 0; s < 25; s++) {
        if (rand() < 0.15) a = rand() * 6.28
        const to = { x: p.x + Math.cos(a) * len, z: p.z + Math.sin(a) * len }
        const aim = { ...to }
        move(d, to, p)
        res.fuzzSteps++
        // a slide round a corner cuts the chord a little; more than that is a wall passed
        if (through(plan, p, to) > 0.35) res.throughStone++
        const o = wallOverlap(plan, to)
        res.wallWorst = Math.max(res.wallWorst, o)
        if (o > 0.02) (res.wall2cm++, note('wall', [site, seed, p.x, p.z, to.x, to.z, aim.x, aim.z, len, +o.toFixed(2), plan.tile(to.x, to.z)]))
        if (plan.solids.some((v) => v.r + 0.34 - Math.hypot(to.x - v.x, to.z - v.z) > 0.03)) res.solid3cm++
        p = to
      }
    }
    // ---- sight: never clear with stone on the line
    for (let n = 0; n < 250; n++) {
      const k = starts[Math.floor(rand() * starts.length)]
      const a = { x: OX + (k % W) + rand(), z: OZ + Math.floor(k / W) + rand() }, b = { x: a.x + (rand() - 0.5) * 12, z: a.z + (rand() - 0.5) * 12 }
      if (stone(plan, a.x, a.z)) continue
      res.sightPairs++
      if (!d.sight(a, b) && through(plan, a, b) > 0.03) res.sightFalseClear++
    }
    // ---- near(): what a limp body is handed has the stone and the dais round it, and stays good after the next look
    for (let n = 0; n < 40; n++) {
      const k = starts[Math.floor(rand() * starts.length)], c = { x: OX + (k % W) + 0.5, z: OZ + Math.floor(k / W) + 0.5 }
      const i = [-1, 1, -W, W].find((s) => stone(plan, c.x + (Math.abs(s) === 1 ? s : 0), c.z + (Math.abs(s) === W ? s / W : 0)))
      if (i === undefined) continue
      const x = c.x + (Math.abs(i) === 1 ? i : 0), z = c.z + (Math.abs(i) === W ? i / W : 0)
      const held = d.near(c).slice(), wall = held.find((o) => o.x === x && o.z === z)
      d.near({ x: plan.boss.x, z: plan.boss.z })
      if (!wall || wall.x !== x || wall.z !== z) res.nearMissed++
    }
    const dais = plan.stations.find((s) => s.main)
    if (dais && !d.near(dais).some((o) => o.hi - plan.floor(dais) > 0.6 && o.hi - plan.floor(dais) < 0.7)) res.nearMissed++
    // ---- everything drawn on the floor stops a body
    const things = [...plan.props, ...plan.urns, ...plan.goods, ...plan.watch, ...plan.chests, ...plan.steles, ...plan.torches.filter((t) => t.kind === 'brazier')]
    for (const l of plan.links) // door jambs
      for (const s of [-1, 1]) for (const end of [0, 1]) {
        const o = (l.width / 2 + 0.12) * s
        things.push(l.dir === 0 ? { x: (l.x0 + l.x1) / 2 + o, z: end ? l.z1 : l.z0, model: 'jamb' } : { x: end ? l.x1 : l.x0, z: (l.z0 + l.z1) / 2 + o, model: 'jamb' })
      }
    // and the great pieces the warden's set and the rooms are dressed with (their middles, as stage.ts draws them)
    // (stage.ts draws the gold banks and the fallen drums from these two lists)
    for (const o of plan.hoard) things.push({ x: o.x, z: o.z, model: 'hoard' })
    for (const o of plan.drums) things.push({ x: o.x + Math.sin(o.yaw) * 0.375, z: o.z + Math.cos(o.yaw) * 0.375, model: 'drum' })
    for (const p of plan.cages ?? []) things.push({ x: p.x, z: p.z, model: 'cage' })
    const main = plan.stations.find((s) => s.main)
    if (site === 6 && main) for (let c = -5; c <= 5; c++) {
      const a = c * 0.55, to = -1.7 - (c & 1) * 0.35, fx = Math.sin(main.yaw), fz = Math.cos(main.yaw)
      things.push({ x: main.x + fz * a + fx * to, z: main.z - fx * a + fz * to, model: 'column' })
    }
    for (const t of things) {
      if (!plan.open(t.x, t.z)) continue
      const p = { x: t.x, z: t.z }
      d.confine(p)
      res.things++
      if (Math.hypot(p.x - t.x, p.z - t.z) < 0.2) (res.thingsOpen++, note('open', t.model ?? t.kind ?? (t.tier !== undefined ? 'chest' : 'stele')))
      if (!d.solid(t, t.model === 'flame-lion' ? t.y + 0.3 : plan.floor(t) + 0.16)) (res.lensOpen++, note('lens', t.model ?? t.kind ?? 'other'))
    }
    // ---- with the bodies in, she can still walk to every room, chest, tablet and story point
    for (const g of plan.gates) plan.openGate(g)
    const step = 0.25, cols = W * 4, seen = new Uint8Array(cols * D * 4), start = { ...d.spawn }
    d.confine(start)
    const queue = [Math.round((start.z - OZ) / step) * cols + Math.round((start.x - OX) / step)]
    seen[queue[0]] = 1
    for (let q = 0; q < queue.length; q++) {
      const from = { x: OX + (queue[q] % cols) * step, z: OZ + Math.floor(queue[q] / cols) * step }
      for (const m of [queue[q] - 1, queue[q] + 1, queue[q] - cols, queue[q] + cols]) {
        if (seen[m]) continue
        const to = { x: OX + (m % cols) * step, z: OZ + Math.floor(m / cols) * step }
        if (!plan.open(to.x, to.z)) continue
        const got = { ...to }
        d.confine(got)
        if (Math.hypot(got.x - to.x, got.z - to.z) > 0.01) continue
        seen[m] = 1
        queue.push(m)
      }
    }
    const reaches = (p, r) => {
      for (let x = -r; x <= r; x += step) for (let z = -r; z <= r; z += step) if (Math.hypot(x, z) <= r && seen[Math.round((p.z + z - OZ) / step) * cols + Math.round((p.x + x - OX) / step)]) return true
      return false
    }
    const goals = [...plan.rooms.map((r) => ['room ' + r.kind, r, 4]), ...plan.chests.map((c) => ['chest', c, 2.6]), ...plan.steles.map((c) => ['stele', c, 2.4]), ...Object.entries(plan.beats).flatMap(([id, l]) => l.map((p) => ['beat ' + id, p, 1.6]))]
    for (const [what, p, r] of goals) if (!reaches(p, r)) (res.cut++, res.cutWhat.push(`${site}/${seed} ${what} ${p.x.toFixed(1)},${p.z.toFixed(1)}`))
    // ---- a foe gets to her beside furniture, and from beside furniture (the walk grid is coarser than the bodies)
    const stood = [], beside = []
    for (let n = 0; n < seen.length; n++) if (seen[n]) {
      const p = { x: OX + (n % cols) * step, z: OZ + Math.floor(n / cols) * step }
      ;(plan.walk[plan.at(p.x, p.z)] ? stood : beside).push(p)
    }
    const pick = (l) => l[Math.floor(rand() * l.length)]
    // hunts that once stuck: a way narrower than a body beside a fallen drum, a post met head-on
    for (const [s, k, fx, fz, hx, hz] of STUCK) if (s === site && k === seed) hunt(d, site, seed, { x: fx, z: fz }, { x: hx, z: hz })
    for (let n = 0; n < 24; n++) {
      // every other pair turned round: the foe is the one beside the furniture
      const a = pick(beside), room = a && plan.owner[plan.at(a.x, a.z)]
      let b
      for (let q = 0; a && q < 2000 && !b; q++) { const c = pick(stood), l = Math.hypot(c.x - a.x, c.z - a.z); if (l > 4 && l < 12 && plan.owner[plan.at(c.x, c.z)] === room) b = c }
      if (b) hunt(d, site, seed, n % 2 ? a : b, n % 2 ? b : a)
    }
    // ---- wherever a save or a drop puts her, she can walk away
    const saves = seed === 0 ? (SAVES[site] ?? []).map(([x, z]) => ({ x, z })) : []
    for (let n = 0; n < 60; n++) { const k = starts[Math.floor(rand() * starts.length)]; saves.push({ x: OX + (k % W) + rand(), z: OZ + Math.floor(k / W) + rand() }) }
    for (const at of saves) {
      if (!plan.open(at.x, at.z)) continue
      const p = { ...at }
      d.confine(p)
      res.loads++
      if (!leaves(d, p)) (res.nooks++, note('nook', [site, seed, at.x, at.z, p.x, p.z]))
    }
  }
for (const [site, seed, fx, fz, hx, hz] of FAR) {
  const d = dungeon(site, seed, false), plan = d.plan
  new Rite(TEMPLES[site].rite, plan.riteRoom, plan, seed)
  for (const g of plan.gates) plan.openGate(g)
  hunt(d, site, seed, { x: fx, z: fz }, { x: hx, z: hz })
}
// the story's cages: a shut one stops her where she can still open it (its prompt shows from 4.5 m), an opened one is gone
let cages = 0, cagesWrong = 0
for (const [site, id, beat] of [[5, '3-2', 2], [7, '4-4', 1]]) {
  const mission = campaign.findIndex((m) => m.id === id), points = campaign[mission].steps[beat].points.length
  const told = [[mission - 1, 9, 0, 0], [mission, beat - 1, 0, 0], [mission, beat + 1, 0, points], [mission + 1, 0, 0, points]]
  for (let done = 0; done <= points; done++) told.push([mission, beat, done, done])
  for (const [mission, beat, done, open] of told) {
    const d = dungeonFor({ cave: site, mission, beat, done })
    d.anchor(id, id === '3-2' ? 2 : 1).forEach((c, n) => {
      cages++
      let inside = false, prompt = false
      for (let a = 0; a < 8; a++) {
        let p = { x: c.x + Math.cos(a * 0.785) * 2, z: c.z + Math.sin(a * 0.785) * 2 }
        d.confine(p)
        for (let k = 0; k < 60; k++) { const l = Math.hypot(c.x - p.x, c.z - p.z), to = { x: p.x + ((c.x - p.x) / (l || 1)) * Math.min(l, 0.06), z: p.z + ((c.z - p.z) / (l || 1)) * Math.min(l, 0.06) }; d.confine(to, p); p = to }
        const l = Math.hypot(p.x - c.x, p.z - c.z)
        if (l < 1.2) inside = true
        if (l < 1.6) prompt = true
      }
      if (inside !== n < open || !prompt) (cagesWrong++, note('cage', [site, mission, beat, done, n, inside, prompt]))
    })
  }
}
// every room is on the walk grid once the gates are open: layouts where a drum before a door, or pinch() itself, once cut some off
const lostRooms = []
for (const [site, seed] of [[0, 2], [1, 8], [3, 2], [4, 20], [4, 51], [5, 32], [7, 4], [0, 99]]) {
  const plan = dungeon(site, seed, false).plan
  for (const g of plan.gates) plan.openGate(g)
  const q = [plan.at(0, 2.5)], got = new Set(q)
  for (let a = 0; a < q.length; a++) for (const m of [q[a] - 1, q[a] + 1, q[a] - W, q[a] + W]) if (!got.has(m) && plan.walk[m]) (got.add(m), q.push(m))
  for (const r of plan.rooms) {
    let near = false
    for (let i = -6; i <= 6; i++) for (let k = -6; k <= 6; k++) if (got.has(plan.at(r.x + i, r.z + k))) near = true
    if (!near) lostRooms.push(`${site}/${seed} ${r.kind}`)
  }
}
console.log(JSON.stringify({ ...res, cages, wallWorst: +res.wallWorst.toFixed(3), stair: +res.stair.toFixed(3), stairSlope: +res.stairSlope.toFixed(3), cutWhat: res.cutWhat.slice(0, 6) }))

if (process.env.WHY) { for (const [k, v] of Object.entries(why)) { const c = {}; if (typeof v[0] === 'string') { for (const x of v) c[x] = (c[x] ?? 0) + 1; console.log(k, JSON.stringify(c)) } else console.log(k, v.length, JSON.stringify(v.slice(0, 4))) } }
const bad = []
if (res.gateCrossed) bad.push(`${res.gateCrossed} steps crossed a shut gate`)
if (res.throughStone) bad.push(`${res.throughStone} steps passed through stone`)
if (res.wall2cm) bad.push(`${res.wall2cm} steps left a body over 2 cm in a wall`)
if (res.solid3cm) bad.push(`${res.solid3cm} steps left a body in furniture`)
if (res.fallenWrong) bad.push(`${res.fallenWrong} bodies under a fallen gate not put in its room`)
if (res.sightFalseClear) bad.push(`${res.sightFalseClear} lines of sight through stone`)
if (res.thingsOpen) bad.push(`${res.thingsOpen} drawn things a body goes through`)
if (res.lensOpen) bad.push(`${res.lensOpen} drawn things the lens does not know`)
if (!(res.stair <= 0.06)) bad.push(`stair treads ${res.stair.toFixed(3)} m from the walked floor`)
if (res.nearMissed) bad.push(`near() missed ${res.nearMissed} walls or daises`)
if (cagesWrong) bad.push(`${cagesWrong} of ${cages} story cages not as solid as they are shut`)
if (lostRooms.length) bad.push(`${lostRooms.length} rooms cut off on the walk grid: ${lostRooms.slice(0, 4).join(', ')}`)
if (res.cut) bad.push(`${res.cut} places cut off by bodies`)
if (res.stuck) bad.push(`${res.stuck} of ${res.hunts} foes never got to her`)
if (res.nooks) bad.push(`${res.nooks} of ${res.loads} loads in a nook with no way out`)
console.log(bad.length ? 'FAIL ' + bad.join('; ') : 'dungeon solids ok')
process.exit(bad.length ? 1 : 0)

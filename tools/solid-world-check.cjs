// Do bodies stay out of what is drawn? Real islands with their real models, the real Simulation and its input: seeded walkers
// (walk, run, sprint, roll, jump) set off from free land at every kind of solid.
//   node tools/solid-world-check.cjs [island...] [--list] [--mutant[=kind]]   default: islands 0 7 9 20; --mutant takes the solids (of one kind) away
// Counted, per kind of the nearest solid:
//   inside  runs that had the body more than 0.12 m into a drawn wall, hut, prop or stone (what grows and is walked through does not count)
//   leap    ticks that moved the hero over 0.4 m        rise   ticks that lifted her over 0.45 m
//   stuck   runs that held her for 3 s within 0.3 m although she could have gone on
//   fell    runs under the ground: 0.15 m under for a quarter second, or ever deeper than a step (easing up a step is neither)
//   blind   runs at a solid with nothing drawn that this check can see: they say nothing about inside and are left out of its share
const F = require('./shape-fit.cjs')
const R = 0.34, DEEP = 0.12, STEP = 0.42, H = 1 / 60, RUN = 270, SUNK = 15 // ticks
// leap, rise and fell are 0 by the rules, stuck measured 0. inside and stuck are shares of the runs that can be judged.
// inside 0.03 is the lead's limit, not what is measured: while shapes are missing or off, this check is red and says which. A looser limit
// passed with every hut or every stone solid taken away. Stones: height grids are up to 0.3 m off an overhang
const LIMITS = { inside: 0.03, leap: 0, rise: 0, stuck: 0.01, fell: 0 }
const args = process.argv.slice(2), MUTANT = args.find((a) => a.startsWith('--mutant')), ONLY = MUTANT?.split('=')[1], LIST = args.includes('--list')
const ISLANDS = args.some((a) => /^\d+$/.test(a)) ? args.filter((a) => /^\d+$/.test(a)).map(Number) : [0, 7, 9, 20]
const GAITS = ['walk', 'run', 'sprint', 'roll', 'jump'], PER_KIND = 1 // targets of a kind on an island, each in every gait

let seed = 1
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
Math.random = random // the simulation's own draws too: the same run every time
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 }

class Keys {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1; flick = null; keys = new Set(); press = new Set(); release = new Set()
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  down(k) { this.keys.add(k); this.press.add(k) } up(k) { this.keys.delete(k); this.release.add(k) }
  reset() { this.keys.clear(); this.clean() } clean() { this.press.clear(); this.release.clear() }
}

// ------------------------------------------------------------------ what is drawn that a body should stay out of
/** Every drawn wall, hut, prop, stone and trunk of the island, unpacked into 1 m squares when a walker first comes near */
function drawn(T, scene, barriers) {
  const spot = (x, z) => Math.round(x * 10) * 100000 + Math.round(z * 10), stands = new Set(barriers.map((b) => spot(b.x, b.z)))
  const waiting = new Map(), squares = new Map(), box = new T.Box3(), mat = new T.Matrix4(), inst = new T.Matrix4()
  const key = (i, k) => i * 8192 + k
  scene.updateMatrixWorld(true)
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    const m = [mesh.material].flat()[0], names = []
    for (let p = mesh; p && p !== scene; p = p.parent) names.push(p.name)
    if (m.transparent || m.alphaTest > 0 || /flame|stem|leaf|leaves|frond|vine/i.test(m.name + ' ' + names.join(' '))) return // cards, glows and what grows
    // of the instanced things: stone, huts, boards and dead wood, and whatever stands on a barrier (the trunks of palms and forest
    // trees). The rest grows and is walked through, or is litter on the ground
    const all = !mesh.isInstancedMesh || mesh.geometry.type === 'IcosahedronGeometry' || /rock|boulder|moss|boards|trunk|stump|root|village-props/i.test(m.name) || m.type === 'MeshPhysicalMaterial'
    mesh.geometry.computeBoundingBox()
    for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
      mat.copy(mesh.matrixWorld)
      if (mesh.isInstancedMesh) { mesh.getMatrixAt(i, inst); mat.multiply(inst) }
      if (!all && !stands.has(spot(mat.elements[12], mat.elements[14]))) continue
      box.copy(mesh.geometry.boundingBox).applyMatrix4(mat)
      const entry = { mesh, matrix: mat.clone(), done: false }
      for (let x = Math.floor(box.min.x / 8); x <= Math.floor(box.max.x / 8); x++) for (let z = Math.floor(box.min.z / 8); z <= Math.floor(box.max.z / 8); z++) {
        if (!waiting.has(key(x, z))) waiting.set(key(x, z), [])
        waiting.get(key(x, z)).push(entry)
      }
    }
  })
  const unpack = ({ mesh, matrix }) => {
    const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.index, n = index ? index.count : pos.count, v = new T.Vector3()
    for (let t = 0; t + 2 < n; t += 3) {
      const p = [0, 1, 2].map((j) => { v.fromBufferAttribute(pos, index ? index.getX(t + j) : t + j).applyMatrix4(matrix); return [v.x, v.y, v.z] })
      const xs = p.map((q) => q[0]), zs = p.map((q) => q[2]), tri = { p, m: mesh.material.name || mesh.name || mesh.parent?.name || '?', lo: Math.min(p[0][1], p[1][1], p[2][1]), hi: Math.max(p[0][1], p[1][1], p[2][1]) }
      for (let x = Math.floor(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) for (let z = Math.floor(Math.min(...zs)); z <= Math.floor(Math.max(...zs)); z++) {
        if (!squares.has(key(x, z))) squares.set(key(x, z), [])
        squares.get(key(x, z)).push(tri)
      }
    }
  }
  const closest = (x, z, a, b) => {
    const dx = b[0] - a[0], dz = b[2] - a[2], len = dx * dx + dz * dz, t = len > 1e-12 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / len)) : 0
    return [a[0] + dx * t, a[2] + dz * t]
  }
  const over = (x, z, poly) => {
    let sign = 0, area = 0
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], c = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])
      area += a[0] * b[2] - b[0] * a[2]
      if (c) { if (sign && c > 0 !== sign > 0) return false; sign = c }
    }
    return Math.abs(area) > 1e-6 // an upright face is a line seen from above
  }
  /** The nearest a drawn polygon comes to (x, z) seen from above, if nearer than `near`: [distance, x, z] of it */
  const reaches = (x, z, poly, near) => {
    if (over(x, z, poly)) return [0, x, z]
    let best = null
    for (let e = 0; e < poly.length; e++) {
      const [px, pz] = closest(x, z, poly[e], poly[(e + 1) % poly.length]), d = Math.hypot(px - x, pz - z)
      if (d < near) { near = d; best = [d, px, pz] }
    }
    return best
  }
  /** How far a body with its feet at y reaches past the drawn surface: R - the distance to it, 0 when clear.
   * `carried(x, z, y)`: the walkable top the rules have at a drawn point, if she can get onto it from feet at y. She climbs onto that over
   * several ticks: drawn surface lying no higher than it is what she walks up, not what she walks into */
  return function depth(x, z, y, carried) { // depth.hit: the material of what it reached
    for (let i = Math.floor((x - 1) / 8); i <= Math.floor((x + 1) / 8); i++) for (let k = Math.floor((z - 1) / 8); k <= Math.floor((z + 1) / 8); k++) {
      const list = waiting.get(key(i, k))
      if (!list) continue
      for (const e of list) if (!e.done) { e.done = true; unpack(e) }
      waiting.delete(key(i, k))
    }
    const lo = y + 0.35, hi = y + 1.6
    let near = R
    for (let i = Math.floor(x - R); i <= Math.floor(x + R); i++) for (let k = Math.floor(z - R); k <= Math.floor(z + R); k++) for (const t of squares.get(key(i, k)) ?? []) {
      if (t.hi < lo || t.lo > hi) continue
      const p = t.p
      if (Math.min(p[0][0], p[1][0], p[2][0]) > x + near || Math.max(p[0][0], p[1][0], p[2][0]) < x - near || Math.min(p[0][2], p[1][2], p[2][2]) > z + near || Math.max(p[0][2], p[1][2], p[2][2]) < z - near) continue
      let poly = t.lo >= lo && t.hi <= hi ? p : F.clip(F.clip(p, lo, true), hi, false)
      const found = poly.length && reaches(x, z, poly, near)
      if (!found || (carried && poly.every((q) => q[1] <= carried(q[0], q[2], y) + DEEP))) continue
      near = found[0]; depth.hit = t.m; depth.tri = t
      if (!near) return R
    }
    return R - near
  }
}

// ------------------------------------------------------------------ what kind of solid a barrier is
function kinds(lib, id, barriers) {
  const props = lib.wildSites(id).flatMap(lib.wildProps), out = new Map()
  for (const b of barriers) {
    const prop = props.find((o) => o.bars.some((q) => Math.hypot(q.x - b.x, q.z - b.z) < 0.05) || Math.hypot(o.x - b.x, o.z - b.z) < 0.05)
    out.set(b, prop ? prop.name : b.parts?.some((o) => o.mould) ? 'stone' : b.k ?? (b.h === 99 && b.r > 0.25 && b.r < 0.5 && !b.parts ? 'tree' : b.parts ? 'built' : 'circle'))
  }
  return out
}

async function main() {
  const t0 = Date.now(), lap = (what) => process.env.LAP && console.error(`${((Date.now() - t0) / 1000).toFixed(1)}s ${what}`)
  const game = await F.boot({ land: true, apart: true }), lib = game.lib, S = lib.solids // merged, the yuca could not be told from its mound
  const total = {}, tally = (kind) => (total[kind] ??= { runs: 0, blind: 0, inside: 0, deepest: 0, leap: 0, rise: 0, stuck: 0, fell: 0, at: '' })
  const notes = []
  for (const id of ISLANDS) {
    lap('island ' + id)
    const { a, scene, land, barriers } = await game.island(id)
    lap('built')
    const depth = drawn(lib.T, scene, barriers)
    const keys = new Keys()
    seed = 7001 + id * 131
    const j = Object.assign(lib.fresh(), { x: a.x, z: a.z, cave: -1 }), sim = new lib.Simulation(j, keys, () => {})
    let solids = barriers // what the rules get: the mutant takes away
    sim.barriers = MUTANT && !ONLY ? [] : barriers
    sim.paused = false
    sim.update(H)
    const kind = kinds(lib, id, barriers) // after the first tick: the engine's own solids are in
    if (MUTANT) solids = sim.barriers = ONLY ? barriers.filter((b) => kind.get(b) !== ONLY) : []
    const near = (p) => { sim.barriers = barriers; const list = sim.near(p).slice(); sim.barriers = solids; return list }
    const carried = (x, z, y) => { // (a domed top is walked up from its rim: the rim has to be within a step, the middle may be higher)
      const list = sim.near({ x, z })
      let top = S.deckAt(list, x, z, y)
      for (const o of list) if (o.deck && !o.mould && o.hi - o.dome <= y + STEP && S.gap(o, x, z) < DEEP) top = Math.max(top, S.topAt(o, x, z))
      return top
    }
    // targets: a few of every kind, on land
    const byKind = new Map()
    for (const b of barriers) if (sim.floor(b) > 0.3) { const k = kind.get(b) ?? 'added'; if (!byKind.has(k)) byKind.set(k, []); byKind.get(k).push(b) }
    const nearestKind = (x, z) => {
      let best = 'open ground', d = 2
      for (const b of barriers) {
        if (Math.abs(b.x - x) > b.r + d || Math.abs(b.z - z) > b.r + d) continue
        const g = b.parts ? Math.min(...b.parts.map((o) => S.gap(o, x, z))) : Math.hypot(b.x - x, b.z - z) - b.r
        if (g < d) { d = g; best = kind.get(b) ?? 'added' }
      }
      return best
    }
    for (const [target, list] of [...byKind].sort()) {
      for (let n = 0; n < Math.min(PER_KIND, list.length); n++) {
        const b = list[Math.floor(random() * list.length)]
        // is anything of it drawn where this check looks? sampled over its bounding circle
        // (at the lowest ground round it: the floor at its centre is the top of a stone or deck, where nothing is in the band)
        const ground = Math.min(...[0, 1, 2, 3].map((k) => sim.floor({ x: b.x + (b.r + R) * Math.sin(k * 1.5708), z: b.z + (b.r + R) * Math.cos(k * 1.5708) }))), seen = [0, 0.5, 0.85, 1].some((q) => Array.from({ length: q ? 16 : 1 }, (_, k) => k * 0.3927).some((t) => depth(b.x + q * b.r * Math.sin(t), b.z + q * b.r * Math.cos(t), ground) > DEEP))
        for (const gait of GAITS) {
          // a free spot some metres out that looks at it
          let start = null, bearing = 0
          for (let t = 0; t < 40 && !start; t++) {
            bearing = random() * Math.PI * 2
            const far = b.r + 1.2 + random() * 3, p = { x: b.x + Math.sin(bearing) * far, z: b.z - Math.cos(bearing) * far }, y = sim.floor(p)
            if (y > 0.15 && Math.abs(y - sim.floor(b)) < 2 && S.deepest(near(p), p.x, p.z, y, S.HERO) <= 0 && depth(p.x, p.z, y) <= DEEP) start = p
          }
          if (!start) continue
          let heading = bearing + Math.PI + (random() - 0.5) * 0.5 // yaw: x + sin, z - cos
          sim.warp(start, heading)
          sim.act = null
          keys.reset()
          const row = tally(target)
          row.runs++
          if (!seen) row.blind++
          let inside = 0, where = '', what = '', stuck = false, fell = false, under = 0, anchor = { x: j.x, z: j.z }, since = 0, last = { x: j.x, z: j.z }
          for (let t = 0; t < RUN; t++) {
            keys.clean()
            keys.z = gait === 'walk' ? 0.4 : 1
            if (gait === 'sprint' || gait === 'jump') keys.keys.add('sprint')
            if (gait === 'roll' && t % 50 === 25) keys.press.add('dodge')
            if (gait === 'jump' && t % 45 === 20) keys.press.add('jump')
            j.yaw = heading
            j.stamina = 100
            j.health = 100
            sim.paused = false
            sim.combat.mobs = []
            sim.combat.dodge = 0
            const bx = j.x, bz = j.z, by = sim.y
            sim.update(H)
            const moved = Math.hypot(j.x - bx, j.z - bz), rose = sim.y - by
            if (moved > 0.4) { row.leap++; notes.push(`leap ${moved.toFixed(2)} m ${gait} near ${nearestKind(j.x, j.z)} island ${id} at ${j.x.toFixed(1)},${j.z.toFixed(1)}`) }
            if (rose > 0.45) { row.rise++; notes.push(`rise ${rose.toFixed(2)} m ${gait} near ${nearestKind(j.x, j.z)} island ${id} at ${j.x.toFixed(1)},${j.z.toFixed(1)}`) }
            const low = sim.swimming ? 0 : sim.floor(j) - sim.y
            under = low > 0.15 ? under + 1 : 0
            if (under >= SUNK || low > S.STEP) fell = true
            if (t % 5 === 4 && sim.act?.id !== 'vault') {
              const d = depth(j.x, j.z, sim.y, carried)
              if (d > inside) { inside = d; what = `${depth.hit} ${(depth.tri.lo - sim.y).toFixed(2)}..${(depth.tri.hi - sim.y).toFixed(2)} over her feet, at ${(depth.tri.p[0][0] - j.x).toFixed(2)},${(depth.tri.p[0][2] - j.z).toFixed(2)} from her`; where = `${j.x.toFixed(2)},${sim.y.toFixed(2)},${j.z.toFixed(2)}` }
            }
            // blocked: turn, as a player would; stuck when no turn has brought her anywhere for 3 s
            if (t % 30 === 29) {
              if (Math.hypot(j.x - last.x, j.z - last.z) < 0.15) heading += 1.2 + random() * 3.9
              last = { x: j.x, z: j.z }
            }
            if (Math.hypot(j.x - anchor.x, j.z - anchor.z) > 0.3) { anchor = { x: j.x, z: j.z }; since = t }
            else if (!stuck && t - since >= 180 && roomToGo(sim, j)) { stuck = true; notes.push(`stuck ${gait} near ${nearestKind(j.x, j.z)} island ${id} at ${j.x.toFixed(2)},${sim.y.toFixed(2)},${j.z.toFixed(2)}`) }
          }
          if (inside > DEEP) {
            const [hx, hy, hz] = where.split(',').map(Number), by = nearestKind(hx, hz), r = tally(by)
            // how far the rules themselves had her in a solid there: over 0 is the rules' fault, 0 is a shape that is not the drawing
            const inSolid = Math.max(0, S.deepest(near({ x: hx, z: hz }), hx, hz, hy, S.HERO))
            r.inside++
            if (inside > r.deepest) { r.deepest = inside; r.at = `island ${id} at ${where}` }
            notes.push(`inside ${inside.toFixed(2)} m ${gait} near ${by} (drawn ${what}) island ${id} at ${where}, in a solid by ${inSolid.toFixed(2)}`)
          }
          if (stuck) row.stuck++
          if (fell) { row.fell++; notes.push(`fell ${gait} near ${nearestKind(j.x, j.z)} island ${id} at ${j.x.toFixed(2)},${sim.y.toFixed(2)},${j.z.toFixed(2)}`) }
        }
      }
    }
    const without = new Map()
    for (const b of barriers) if (!b.parts) without.set(kind.get(b) ?? 'added', (without.get(kind.get(b) ?? 'added') ?? 0) + 1)
    console.log(`island ${id}: ${barriers.length} barriers; still a bare circle: ${[...without].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`)
  }
  // who has to fix a kind: whoever writes its shape
  const owner = (k) => (k === 'stone' ? 'rocks: moulds.ts' : lib.WILD_SHAPES[k] ? 'wild: shapes-wild.ts' : lib.SHAPES[k] || k === 'hut' ? 'buildings: shapes.ts'
    : k === 'open ground' ? 'nobody: drawn where no solid is' : 'nobody: no model shape (bare circle or form() in village.ts)')
  // `of all`: the kind's part of the inside share below. It counts what was hit, which need not be what the run set off at
  const judged = Object.values(total).reduce((n, r) => n + r.runs - r.blind, 0)
  console.log(`\n${'kind'.padEnd(14)} runs blind inside of all deepest leap rise stuck fell  track: file`)
  const sum = { runs: 0, blind: 0, inside: 0, leap: 0, rise: 0, stuck: 0, fell: 0 }
  for (const [k, r] of Object.entries(total).sort()) {
    for (const f in sum) sum[f] += r[f]
    console.log(`${k.padEnd(14)} ${String(r.runs).padStart(4)} ${String(r.blind).padStart(5)} ${String(r.inside).padStart(6)} ${`${((100 * r.inside) / judged).toFixed(1)}%`.padStart(6)} ${r.deepest.toFixed(2).padStart(7)} ${String(r.leap).padStart(4)} ${String(r.rise).padStart(4)} ${String(r.stuck).padStart(5)} ${String(r.fell).padStart(4)}  ${owner(k)}${r.at ? '   worst ' + r.at : ''}`)
  }
  if (LIST) console.log('\n' + notes.join('\n'))
  const of = (f) => (f === 'inside' ? sum.runs - sum.blind : sum.runs)
  const over = Object.entries(LIMITS).filter(([f, share]) => sum[f] > share * of(f))
  console.log(`\nall: ${sum.runs} runs (${sum.blind} blind), inside ${sum.inside}, leap ${sum.leap}, rise ${sum.rise}, stuck ${sum.stuck}, fell ${sum.fell}${MUTANT ? ` (mutant: no ${ONLY ?? ''} solids)` : ''}`)
  console.log(`inside ${(100 * sum.inside / of('inside')).toFixed(1)}% of the runs that can be judged, limit ${100 * LIMITS.inside}%`)
  console.log(over.length ? `FAIL: over the limit: ${over.map(([f, share]) => `${f} ${sum[f]} > ${Math.floor(share * of(f))}`).join(', ')} (--list shows each)` : 'ok')
  return over.length
}
/** Could she have gone on: a swept step of 0.8 m that ends at least 0.5 m off, over no rise, in any of 16 directions */
function roomToGo(sim, j) {
  for (let k = 0; k < 16; k++) {
    const to = { x: j.x + 0.8 * Math.sin(k * 0.3927), z: j.z - 0.8 * Math.cos(k * 0.3927) }
    sim.confine(to, j)
    if (Math.hypot(to.x - j.x, to.z - j.z) > 0.5 && sim.footing(to, sim.y) - sim.y < 0.42 && sim.floor(to) > -0.5) return true
  }
  return false
}
main().then((bad) => process.exit(bad ? 1 : 0), (e) => { console.error(e.stack || e); process.exit(2) })

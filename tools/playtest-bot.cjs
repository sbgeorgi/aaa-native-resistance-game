// Headless playtest bot: plays the real Simulation like a curious new player and reports how often anything happens.
// node tools/playtest-bot.cjs [--mode campaign|explore|roam] [--site N | --sites 0,1,14] [--minutes M] [--seeds K] [--jobs N] [--json]
// explore: the open world on one island, story ignored, hero matched to the land's level (the design.md gate).
// Exit code 1 when a design.md target is missed.
// Steers only through sim.input. Fixed 1/30 s step, seeded Math.random, one process per seed.
// Limits: no renderer, so no barriers above ground (boulders, walls; temple stone is real) and creature models count as loaded; dialogs cost no time.
// New systems: add a row to SYSTEMS (a counter that rises when engaged, and spots worth walking to).
const fs = require('node:fs'), ts = require('typescript'), { fork } = require('node:child_process')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)

const args = process.argv.slice(2)
const opt = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1] }
const MODE = opt('mode', 'campaign'), SITE = +opt('site', 0), MINUTES = +opt('minutes', 10), SEEDS = +opt('seeds', 1)
const DT = 1 / 30, SEE = 35, FOE_NEAR = 25, FOE_SEEN = 40

const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const num = (v) => (typeof v === 'number' ? v : v?.size ?? v?.length ?? 0)
const listOf = (v) => (v ? [...(v.values?.() ?? v)] : [])
const open = (o) => !(o.opened || o.used || o.done || o.spent)

const mid = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null)

// Optional systems: done() is a monotonic count (a rise is an engaging moment), spots() are things to walk to
const SYSTEMS = [
  { name: 'wilds', done: (s) => num(s.wilds?.until) },
  { name: 'loot', done: (s) => num(s.loot?.opened ?? s.loot?.used), spots: (s) => listOf(s.loot?.nearby ?? s.loot?.list).filter(open) },
  { name: 'events', done: (s) => num(s.events?.completed ?? s.events?.done), spots: (s) => listOf(s.events?.active ?? s.events?.nearby).filter(open) },
  { name: 'contracts', done: (s) => num(s.contracts?.completed ?? s.contracts?.done), spots: (s) => listOf(s.contracts?.active).filter(open) },
]

function run(seed) {
  const EXPLORE = MODE === 'explore'
  Math.random = seeded(seed) // before the Simulation: packs and combat capture it
  const store = new Map()
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
  console.warn = () => {}
  const { Simulation } = require('../src/game/simulation.ts')
  const { expedition, fresh, maxHp, equipGear, restore } = require('../src/game/journey.ts')
  const { defaults, weapons } = require('../src/game/catalog.ts')
  const { dist, ground, angle, step, islands, village, LIMIT } = require('../src/game/world.ts')
  const { options } = require('../src/game/missions.ts')
  const { itemPower, BASE_BY_ID } = require('../src/game/items/index.ts')
  const { SPECIES } = require('../src/game/bestiary.ts')
  const { packSpots } = require('../src/game/packs.ts')
  const { BREAKABLES } = require('../src/game/props.ts')

  const input = {
    x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(),
    holding(k) { return this.keys.has(k) }, hit(k) { return this.press.delete(k) }, lifted(k) { return this.release.delete(k) },
    down(k) { if (!this.keys.has(k)) this.press.add(k); this.keys.add(k) }, up(k) { if (this.keys.delete(k)) this.release.add(k) },
    reset() { this.keys.clear(); this.press.clear(); this.release.clear() }, clean() { this.press.clear(); this.release.clear() },
  }
  const settings = { ...defaults, binds: { ...defaults.binds } }
  const journey = MODE === 'roam' ? expedition(settings, SITE, false, { ...fresh(settings), level: 7 }) : fresh(settings)
  let panel = null, deaths = 0, dialogs = 0, kills = 0
  const s = new Simulation(journey, input, (p) => { panel = p })
  const j = () => s.j
  const bury = s.combat.bury.bind(s.combat)
  s.combat.bury = (m, dir) => {
    kills++
    at0.kill.push(t)
    if (!m.rank && SPECIES[m.name]?.swarm) fodderHits.push(hits.get(m)?.size ?? 1)
    bury(m, dir)
  }
  s.followStory?.()
  const onSite = () => dist(j(), islands[SITE]) < Math.max(islands[SITE].rx, islands[SITE].rz) * 1.25
  if (EXPLORE) {
    s.paused = false
    s.travel(SITE)
    // Level-matched: the land at the landing on a main island, the median pack on an islet
    const level = Math.max(1, Math.round(SITE < 8 ? s.landLevel(j()) : mid(packSpots(SITE).map((p) => p.level)) ?? 1))
    j().level = level
    restore(j())
  }

  // What design.md gates on
  const at0 = { kill: [], chest: [], break: [], drop: [], event: [], contract: [], action: [] }, deeds = {}
  const did = s.life.did.bind(s.life)
  s.life.did = (deed, p, info) => {
    deeds[deed] = (deeds[deed] ?? 0) + 1
    if (deed !== 'kill' && deed !== 'event') at0[deed === 'secret' ? 'chest' : deed]?.push(t)
    at0.action.push(t)
    did(deed, p, info)
  }
  const hits = new Map(), fodderHits = [], fights = { swarm: [], pack: [], elite: [] }
  const hit = s.combat.hit.bind(s.combat)
  s.combat.hit = (m, ...a) => { hits.set(m, (hits.get(m) ?? new Set()).add(s.time)); return hit(m, ...a) }
  const uids = new Set(j().stash.map((i) => i.uid))
  let worst = { s: 0 }, fightFrom = null, fightKind = 'swarm', eventId = null, castAt = 0, deathsAt = 0

  const sec = (v) => (v == null ? null : +v.toFixed(1))
  const first = { foeSeen: null, foeFought: null, item: null, interact: null }
  const gaps = [], mix = {}, used = {}, blocked = new Map(), ids = new WeakMap()
  let nextId = 0
  const idOf = (o) => ids.get(o) ?? (ids.set(o, ++nextId), nextId)
  const sum = () => Object.values(j().inventory).reduce((a, v) => a + (+v || 0), 0)
  const beatKey = () => `${j().mission}:${j().beat}:${j().done}`
  let held = { stash: j().stash.length, inv: sum(), gold: j().gold, level: j().level, beat: beatKey(), sys: SYSTEMS.map((y) => y.done(s)) }
  const startLevel = j().level
  let t = 0, lastEngaged = 0, foeTime = 0, distance = 0, items = 0, gold = 0, beats = 0, drops = 0, ground0 = 0
  let route = null, routeUntil = 0, chase = null, chaseFrom = 0, explore = null, exploreUntil = 0, strikeAt = 0, guardUntil = 0, side = -1, sideAt = 0
  let probe = { x: j().x, z: j().z }, probeAt = 1.5, detour = 0, detourUntil = 0, stuckRun = 0, wantedMove = false

  const resolve = () => {
    const p = panel
    panel = null
    s.paused = false
    if (!p) return
    if (p.type === 'defeat') deaths++
    if (p.type === 'dialogue') { dialogs++; p.finish?.(p.choice ? options(p.choice)[0].flag : '') }
    else if (p.type === 'puzzle') p.finish?.()
    else if (p.type === 'shipName') p.finish?.('Playtest')
    else if (p.type === 'boon') s.takeBoon(j().delve?.run?.offer?.[0])
    else if (p.type === 'delve' && p.title === 'deeper') s.ascend() // the door card and the tally just close
  }
  const block = (key, seconds) => blocked.set(key, t + seconds)
  const free = (key) => !(blocked.get(key) > t)

  // Everything a new player would turn aside for, within SEE metres
  const interests = () => {
    const out = [], at = j()
    const add = (key, p, kind) => { const d = dist(at, p); if (d < SEE && free(key)) out.push({ key, p, d, kind }) }
    for (const g of s.groundItems) if (at.stash.length < 60) add('drop:' + idOf(g), g, 'pickup')
    if (s.sailing) return out
    for (const p of s.packs?.nearby ?? []) if (p.state !== 'fight') for (const m of p.foes) if (m.hp > 0) add('pack:' + p.spot.id, m, 'foe')
    for (const o of s.props.nearby) if (o.state === 'ready' && !(o.kind === 'stash' && o.hint < 0.3)) add('prop:' + o.id, o, BREAKABLES.includes(o.kind) ? 'break' : 'chest')
    // A running event is on the minimap however far it is
    for (const p of s.events.pins(100)) if (free('event:' + p.id)) out.push({ key: 'event:' + p.id, p, d: dist(at, p), kind: 'events' })
    for (const o of s.nearby) if ((EXPLORE ? ['loot', 'ruin', 'animal', 'cache'] : ['loot', 'ruin', 'animal', 'chief', 'guide', 'market', 'cache', 'outpost', 'bounty']).includes(o.kind) && !(o.flag && at.flags.includes(o.flag))) add('poi:' + o.id, o, o.kind)
    for (const w of s.wilds?.nearby ?? []) if (s.wilds.state(w.id) === 'ready') add('wild:' + w.id, w, 'wild-' + w.kind)
    for (const y of SYSTEMS) for (const o of y.spots?.(s) ?? []) { const p = o.spot ?? o; if (Number.isFinite(p.x)) add(y.name + ':' + (o.id ?? idOf(o)), p, y.name) }
    return out.sort((a, b) => (a.kind === 'pickup' ? 0 : 1) - (b.kind === 'pickup' ? 0 : 1) || a.d - b.d)
  }

  // Breadth-first search over open water on a 24 m grid; ends on the reachable water nearest the goal
  const CELL = 24, W = Math.ceil((LIMIT * 2) / CELL) + 1, sea = new Map()
  const cell = (k) => ({ x: (k % W) * CELL - LIMIT, z: Math.floor(k / W) * CELL - LIMIT })
  const wet = (k) => sea.get(k) ?? (sea.set(k, ground(cell(k)) < -0.8), sea.get(k))
  const chart = (from, goal) => {
    const start = Math.round((from.z + LIMIT) / CELL) * W + Math.round((from.x + LIMIT) / CELL)
    const came = new Map([[start, -1]]), queue = [start]
    let best = start, far = dist(cell(start), goal)
    for (let n = 0; n < queue.length && far > CELL; n++) {
      const k = queue[n], x = k % W, z = Math.floor(k / W)
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const nx = x + dx, nz = z + dz, q = nz * W + nx
        if (nx < 0 || nz < 0 || nx >= W || nz >= W || came.has(q) || !wet(q)) continue
        came.set(q, k)
        queue.push(q)
        const d = dist(cell(q), goal)
        if (d < far) [best, far] = [q, d]
      }
    }
    const path = []
    for (let k = best; k >= 0; k = came.get(k)) path.unshift(cell(k))
    return { goal: { x: goal.x, z: goal.z }, path, end: cell(best) }
  }

  const turn = (want) => {
    let d = want - j().yaw
    d = Math.atan2(Math.sin(d), Math.cos(d))
    input.spin = Math.max(-7 * DT, Math.min(7 * DT, d))
    return d
  }
  // Walk or sail toward p through the movement axes
  const go = (p, stop = 1.2) => {
    const d = dist(j(), p)
    if (d <= stop) return d
    wantedMove = true
    // in a temple, walk the way round the stone rather than at the goal
    const want = angle(j(), s.below ? s.temple.toward(j(), p) : p) + (t < detourUntil ? detour : 0)
    if (s.sailing) {
      // Far off, follow a sea chart round the land (a player reads the map); close in, steer straight
      if (d > 60) {
        if (!route || t > routeUntil || dist(route.goal, p) > 20) { route = chart(j(), p); routeUntil = t + 8 }
        while (route.path.length > 1 && dist(j(), route.path[0]) < 35) route.path.shift()
      }
      const head = d > 60 && route.path.length ? angle(j(), route.path[0]) + (t < detourUntil ? detour : 0) : want
      let off = head - s.boatYaw
      off = Math.atan2(Math.sin(off), Math.cos(off))
      input.x = Math.max(-1, Math.min(1, off * 2))
      input.z = Math.abs(off) > 2 ? 0.4 : 1
      turn(want)
    } else if (Math.abs(turn(want)) < 1.2) {
      input.z = 1
      if (d > 14 && j().stamina > 40 && !s.swimming) input.keys.add('sprint')
      else if (j().stamina < 8 || d <= 14) input.keys.delete('sprint')
    }
    return d
  }

  const fight = () => {
    const c = s.combat, at = j(), foe = c.live.reduce((a, m) => (!a || dist(at, m) < dist(at, a) ? m : a), null)
    const d = dist(at, foe)
    if (s.sailing) {
      if (at.aboard >= 4) { // broadsides: hold the target abeam
        go(step(at, angle(at, foe) + (d > 60 ? 0 : Math.PI / 2), 40), 0)
        if (t > strikeAt) { input.press.add(side < 0 ? 'sunburst' : 'call'); side = -side; strikeAt = t + 0.6 }
        return
      }
      go(foe, 3)
    } else if (s.below && s.blocked(at, foe, false)) return void go(foe, 0.5) // no swinging at stone
    const reach = (weapons[at.weapon].reach ?? 3) + (foe.boat ? 4 : 0), ranged = reach > 6
    const winding = c.live.find((m) => m.wind > 0 && m.wind < 0.4 && dist(at, m) < (m.range ?? 3) + 1.5)
    if (winding && t > guardUntil) {
      if (winding.heavy || Math.random() < 0.35) { input.press.add('dodge'); input.x = Math.random() < 0.5 ? -1 : 1; guardUntil = t + 0.45 }
      else { input.down('guard'); guardUntil = t + winding.wind + 0.1 }
    }
    if (t >= guardUntil) input.up('guard')
    // Keys 1-4: heal when low, a charm into a crowd
    if (at.hp < maxHp(at) * 0.5 && t > sideAt) { input.press.add('eat'); sideAt = t + 4 }
    if (t > castAt && c.live.filter((m) => dist(at, m) < 10).length >= 3) { input.press.add('slot' + (2 + Math.floor(Math.random() * 3))); castAt = t + 10 }
    turn(angle(at, foe))
    if (d > reach * (ranged ? 0.8 : 0.85)) { if (!s.sailing) go(foe, 0) }
    else if (input.keys.has('attack')) input.up('attack') // light: released at once
    else if (t > strikeAt && !input.keys.has('guard')) { input.down('attack'); strikeAt = t + 0.34 }
  }

  s.paused = false
  const end = MINUTES * 60
  let frames = 0
  while (t < end && frames++ < end / DT * 1.5) {
    resolve()
    const at = j(), from = { x: at.x, z: at.z }
    input.x = input.z = input.spin = 0
    wantedMove = false
    let state = 'idle'
    if (EXPLORE && s.dying <= 0 && !s.combat.live.length && !onSite()) s.travel(SITE) // woke at home, or drifted off
    const fighting = s.combat.live.length > 0 && s.dying <= 0
    if (s.dying > 0) state = 'dying'
    else if (fighting) { state = 'fight'; fight() }
    else {
      input.up('attack'); input.up('guard')
      const found = interests()[0], goal = EXPLORE ? null : s.goal, task = EXPLORE ? null : s.task
      if (found) {
        state = 'to-interest'
        if (chase !== found.key) { chase = found.key; chaseFrom = t }
        go(found.p, found.kind === 'foe' || found.kind === 'pickup' ? 0.8 : 1.6)
        // A swing bursts it (walking past does not)
        if (found.kind === 'break' && dist(at, found.p) < 2.2 && t > strikeAt) { turn(angle(at, found.p)); input.down('attack'); strikeAt = t + 0.5 }
        if (t - chaseFrom > (dist(at, found.p) < 2 ? 2 : 20)) block(found.key, 120)
      } else if (goal) {
        state = 'to-story'
        chase = null
        const d = go(goal, task?.kind === 'fleet' ? 40 : 1)
        if (task?.kind === 'dive' && d < 8 && !s.sailing) { input.down('dive') } else input.up('dive')
      } else {
        state = 'explore'
        chase = null
        if (!explore || t > exploreUntil || dist(at, explore) < 4) {
          const home = islands[EXPLORE ? SITE : s.location]
          for (let k = 0; k < 40; k++) {
            explore = step(at, Math.random() * Math.PI * 2, 40 + Math.random() * 90)
            if (ground(explore) > 0.8 && Math.abs(explore.x) < LIMIT && Math.abs(explore.z) < LIMIT && (!EXPLORE || dist(explore, home) < Math.max(home.rx, home.rz))) break
            explore = { x: home.x, z: home.z }
          }
          exploreUntil = t + 45
        }
        go(explore)
      }
      const pr = s.prompt
      if (pr) {
        const story = task && (pr.label === task.label || pr.label === 'Speak with ' + task.speaker || (task.kind === 'collect' && pr.label === 'Pick up wild guava'))
        const key = `prompt:${pr.label}@${Math.round(at.x / 4)},${Math.round(at.z / 4)}`
        const inland = goal && ground(goal) > -0.5
        let press = false
        if (story && task.kind === 'cast') { if (input.keys.has(task.key)) input.up(task.key); else if (free(key)) { input.down(task.key); block(key, 2) } } // press and release, as F is cast on release
        else if (story) press = !pr.hold && free(key)
        else if (/^(Disembark|Step onto)/.test(pr.label)) press = s.sailing && (goal ? inland && (dist(at, goal) < 60 || (route && dist(route.goal, goal) < 20 && dist(at, route.end) < 40)) : stuckRun > 0)
        else if (pr.label === 'Call your vessel') press = s.swimming && !!goal && dist(at, goal) > 150
        else if (pr.label.startsWith('Board ')) press = !!goal && (!inland || dist(at, goal) > 150) && free(key)
        else if (pr.label.startsWith('Enter ')) press = !!task?.inside
        else if (pr.label.startsWith('Cast fishing') || pr.hold) press = false
        else if (/^(Leave|Exit|Climb)/.test(pr.label)) press = !task?.inside && free(key)
        else if (/^(Rest|Sleep|Set sail|Trade|Speak)/.test(pr.label)) press = !EXPLORE && free(key)
        else press = free(key)
        if (press) {
          input.press.add('interact')
          block(key, story ? 2 : pr.label.startsWith('Board ') ? 30 : 180)
          if (!story && !/^(Disembark|Step onto|Call your|Board |Enter |Leave|Exit)/.test(pr.label)) {
            first.interact ??= t
            const kind = chase?.split(':')[0] ?? 'prompt'
            used[kind] = (used[kind] ?? 0) + 1
            if (chase) block(chase, 300)
            held.engaged = true
          }
        }
      }
      if (at.hp < maxHp(at) * 0.5 && t > sideAt) { input.press.add('eat'); sideAt = t + 4 }
    }

    // Stuck: hardly moved while trying to. Sidestep and jump, longer each time.
    if (t >= probeAt) {
      if (state !== 'fight' && wantedMove && dist(at, probe) < (s.swimming ? 0.8 : 1.5)) {
        stuckRun++
        detour = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 1.2)
        detourUntil = t + 1 + Math.min(stuckRun, 6)
        input.press.add('jump')
        if (chase && stuckRun > 2) block(chase, 120)
      } else if (t > detourUntil) stuckRun = 0
      probe = { x: at.x, z: at.z }
      probeAt = t + 1.5
    }
    if (t < detourUntil && state !== 'fight') { state = 'stuck-detour'; if (s.swimming || s.climb) input.press.add('jump') }

    // PLAYTEST_TRACE=1: one line every 15 s to stderr, to see where a run stalls
    if (process.env.PLAYTEST_TRACE && frames % 450 === 0) console.error(Math.round(t), state, beatKey(), s.task?.kind, s.task?.label, 'at', Math.round(at.x), Math.round(at.z), Math.round(ground(at) * 10) / 10, 'goal', s.goal && [Math.round(s.goal.x), Math.round(s.goal.z), Math.round(dist(at, s.goal))], s.prompt?.label ?? '', s.sailing ? 'sailing' : s.swimming ? 'swim' : '', chase ?? '')
    // Upgrades are worn, as a player would (leveling-sim does the same)
    if (frames % 90 === 0 && !s.combat.live.length)
      for (const it of [...j().stash]) {
        const base = BASE_BY_ID[it.baseId], worn = j().equipped[it.slot]
        if (base.reqLevel <= j().level && (it.slot !== 'weapon' || base.weaponSchool === j().weapon) && (!worn || itemPower(it) > itemPower(worn))) equipGear(j(), it)
      }
    const before = s.time
    s.update(DT)
    input.clean()
    let dt = s.time - before
    if (dt > 1) dt = DT // a night's rest is not a minute of walking
    if (!dt) continue
    t += dt
    const activity = state === 'fight' ? state : s.sailing ? 'sailing' : s.swimming ? 'swimming' : state
    mix[activity] = (mix[activity] ?? 0) + dt

    const now = j(), moved = dist(from, now)
    if (moved < 3) distance += moved // warps and respawns are not walking
    const foes = [...s.combat.live, ...(s.packs?.nearby ?? []).flatMap((p) => p.foes).filter((m) => m.hp > 0)]
    let near = Infinity
    for (const m of foes) near = Math.min(near, dist(now, m))
    if (near < FOE_SEEN) { foeTime += dt; first.foeSeen ??= t }
    if (s.combat.live.length) {
      first.foeFought ??= t
      at0.action.push(t)
      if (fightFrom == null) { fightFrom = t; fightKind = 'swarm'; deathsAt = deaths }
      for (const m of s.combat.live) {
        if (m.rank || m.boss) fightKind = 'elite'
        else if (!SPECIES[m.name]?.swarm && fightKind === 'swarm') fightKind = 'pack'
      }
    } else if (fightFrom != null) {
      if (s.dying <= 0 && deaths === deathsAt) fights[fightKind].push(t - fightFrom)
      fightFrom = null
    }
    for (const it of [...s.groundItems.map((g) => g.item), ...now.stash]) if (!uids.has(it.uid)) { uids.add(it.uid); at0.drop.push(t) }
    const ev = s.events.view?.id ?? null
    if (ev && ev !== eventId) at0.event.push(t)
    eventId = ev
    let engaged = near < FOE_NEAR || held.engaged
    const inv = sum(), stash = now.stash.length, got = Math.max(0, stash - held.stash) + Math.max(0, inv - held.inv)
    if (got) { items += got; engaged = true; first.item ??= t; at0.action.push(t) }
    if (s.groundItems.length > ground0) drops += s.groundItems.length - ground0
    ground0 = s.groundItems.length
    gold += Math.max(0, now.gold - held.gold)
    if (now.level > held.level) engaged = true
    const beat = beatKey()
    if (beat !== held.beat) { beats++; engaged = true; stuckRun = 0 }
    const sys = SYSTEMS.map((y) => y.done(s))
    if (sys.some((v, i) => v > held.sys[i])) engaged = true
    held = { stash, inv, gold: now.gold, level: now.level, beat, sys }
    // Where the longest quiet ended: when, what the bot was doing, how far from the village
    if (engaged && t - lastEngaged > worst.s) worst = { s: sec(t - lastEngaged), at: Math.round(t), state, village: Math.round(dist(now, village(s.location))), site: s.location }
    if (engaged) { if (t - lastEngaged > 1) gaps.push(t - lastEngaged); lastEngaged = t }
  }
  if (t - lastEngaged > 1) gaps.push(t - lastEngaged)
  gaps.sort((a, b) => a - b)
  const per10 = (v) => +(v / t * 600).toFixed(1)
  const between = (a) => a.map((v, i) => v - (i ? a[i - 1] : 0))
  const longest = (a) => sec(Math.max(0, ...between([...a, t])))
  const actions = between([...at0.action, t]).filter((g) => g > 1)
  const perMin = (a) => +(a.length / t * 60).toFixed(2)
  return {
    level: startLevel, firstKill: sec(at0.kill[0]), firstChest: sec(at0.chest[0]),
    actionGap: sec(Math.max(0, ...actions)), actionMedian: sec(mid(actions) ?? 0),
    killsMin: perMin(at0.kill), chestsMin: perMin(at0.chest), breaksMin: perMin(at0.break),
    dropMedian: sec(mid(between(at0.drop))), dropLongest: longest(at0.drop),
    events: at0.event.length, eventGap: longest(at0.event), contracts: at0.contract.length, contractEvery: at0.contract.length ? sec(t / at0.contract.length) : null,
    swarmS: sec(mid(fights.swarm)), packS: sec(mid(fights.pack)), eliteS: sec(mid(fights.elite)), nFights: [fights.swarm.length, fights.pack.length, fights.elite.length],
    fodderHits: fodderHits.length ? +(fodderHits.reduce((a, v) => a + v, 0) / fodderHits.length).toFixed(2) : null,
    deeds, worst,
    seed, mode: MODE, site: MODE !== 'campaign' ? SITE : j().mission, minutes: +(t / 60).toFixed(2),
    firstFoeSeen: sec(first.foeSeen), firstFoeFought: sec(first.foeFought), firstItem: sec(first.item), firstInteract: sec(first.interact),
    longestGap: sec(gaps.at(-1) ?? 0), medianGap: sec(gaps[gaps.length >> 1] ?? 0), gaps: gaps.length,
    foePct: +(foeTime / t * 100).toFixed(1),
    kills10: per10(kills), items10: per10(items), drops10: per10(drops), gold10: per10(gold), levels10: per10(j().level - startLevel), deaths10: per10(deaths),
    distance: Math.round(distance), beats, dialogs, mission: MODE === 'campaign' ? `${j().mission}:${j().beat}` : '-', used,
    mix: Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, +(v / t * 100).toFixed(1)])),
  }
}

// design.md "Targets": [name, ok(summary), mode that measures it]
const TARGETS = [
  ['first foe seen <= 20 s', (m) => m.firstFoeSeen != null && m.firstFoeSeen <= 20, 'campaign'],
  ['first kill <= 45 s', (m) => m.firstKill != null && m.firstKill <= 45, 'campaign'],
  ['first chest <= 60 s', (m) => m.firstChest != null && m.firstChest <= 60, 'campaign'],
  ['longest gap <= 15 s', (m) => m.longestGap <= 15, 'explore'],
  ['median gap <= 6 s', (m) => m.medianGap <= 6, 'explore'],
  ['longest gap without an action <= 15 s', (m) => m.actionGap <= 15, 'explore'],
  ['kills/min 10-25', (m) => m.killsMin >= 10 && m.killsMin <= 25, 'explore'],
  ['chest or stash/min >= 1', (m) => m.chestsMin >= 1, 'explore'],
  ['breakables/min >= 6', (m) => m.breaksMin >= 6, 'explore'],
  ['item drop every <= 45 s', (m) => m.dropMedian != null && m.dropMedian <= 45, 'explore'],
  ['an event within any 3 min', (m) => m.eventGap <= 180, 'explore'],
  ['a contract every 2-3 min', (m) => m.contractEvery != null && m.contractEvery >= 120 && m.contractEvery <= 180, 'explore'],
  ['ordinary pack 8-15 s', (m) => m.packS == null || (m.packS >= 8 && m.packS <= 15), 'explore'],
  ['fodder in <= 2 swings', (m) => m.fodderHits == null || m.fodderHits <= 2, 'explore'],
  ['deaths/10 min < 1', (m) => m.deaths10 < 1, 'explore'],
]

async function main() {
  if (args.includes('--worker')) return process.send(run(+opt('worker')), () => process.exit(0))
  const sites = String(opt('sites', SITE)).split(',').map(Number), jobs = +opt('jobs', 3)
  const queue = sites.flatMap((site) => Array.from({ length: SEEDS }, (_, i) => ({ site, seed: i + 1 })))
  const all = []
  const spawn = ({ site, seed }) => new Promise((done, fail) => {
    const rest = args.filter((a, i) => a !== '--site' && args[i - 1] !== '--site')
    const child = fork(__filename, [...rest, '--site', String(site), '--worker', String(seed)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], timeout: 480000 })
    let out
    child.on('message', (m) => { out = m })
    child.on('exit', (code) => (out ? done(out) : fail(new Error(`site ${site} seed ${seed} exited ${code} with no result`))))
  })
  await Promise.all(Array.from({ length: jobs }, async () => { for (let q; (q = queue.shift()); ) all.push({ ...(await spawn(q)), askedSite: q.site }) }))
  const keys = ['level', 'firstFoeSeen', 'firstFoeFought', 'firstKill', 'firstChest', 'firstItem', 'firstInteract', 'longestGap', 'medianGap', 'actionGap', 'actionMedian', 'foePct', 'killsMin', 'chestsMin', 'breaksMin', 'dropMedian', 'dropLongest', 'events', 'eventGap', 'contracts', 'contractEvery', 'swarmS', 'packS', 'eliteS', 'fodderHits', 'items10', 'drops10', 'gold10', 'levels10', 'deaths10', 'distance', 'beats']
  let missed = 0
  for (const site of sites) {
    const runs = all.filter((r) => r.askedSite === site).sort((a, b) => a.seed - b.seed)
    // Median over seeds; a "first" that never happened counts as never (null)
    const median = (k) => { const v = runs.map((r) => r[k] ?? Infinity).sort((a, b) => a - b); const m = v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; return Number.isFinite(m) ? +m.toFixed(2) : null }
    const summary = Object.fromEntries(keys.map((k) => [k, median(k)]))
    const fail = TARGETS.filter(([, ok, mode]) => mode === MODE && !ok(summary)).map(([name]) => name)
    missed += fail.length
    if (args.includes('--json')) { console.log(JSON.stringify({ mode: MODE, site, minutes: MINUTES, seeds: SEEDS, summary, missed: fail, runs })); continue }
    console.log(`playtest ${MODE} site ${site} · ${MINUTES} min · ${SEEDS} seed(s)  (seconds; null = never)`)
    for (const r of runs) console.log(JSON.stringify(r))
    console.log('median', JSON.stringify(summary))
    console.log('MISSED', JSON.stringify(fail))
  }
  process.exitCode = missed ? 1 : 0
}
main().catch((e) => { console.error(e); process.exit(1) })

// Body motion (0.16 R5): knockdown and get-up, air tuck and reach, hard landing, a low dodge roll, a swimmer under its root, turn-in-place steps,
// climb rate and hang, reach, helm, idle layers, per-leg slope, and the foe blade tip riding the slash ribbon. The approved 0.12-0.15 poses live in the other checks.
const path = require('path')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const out = buildSync({ entryPoints: [path.join(__dirname, '../src/game/actor.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three'], logLevel: 'error' })
const mod = { exports: {} }
Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const { Actor } = mod.exports
const T = require('three')
const fs = require('fs')
// the foe weapons' contract (grip position, tip at -Z) is read from actors.ts and the shipped GLB, so a change in either shows here
const actorsSrc = fs.readFileSync(path.join(__dirname, '../src/game/actors.ts'), 'utf8').replace(/\r\n/g, '\n')
const grip = /const GRIP = new T\.Vector3\(([^)]*)\)/.exec(actorsSrc)[1].split(',').map(Number)
const arms = fs.readFileSync(path.join(__dirname, '../public/models/foe-arms.glb'))
const gj = JSON.parse(arms.subarray(20, 20 + arms.readUInt32LE(12)).toString('utf8'))
const bladeAcc = gj.accessors[gj.meshes[gj.nodes.find((n) => n.name === 'FoeBlade').mesh].primitives[0].attributes.POSITION]
const TIP = bladeAcc.min[2] // -Z is the tip
function model() {
  const g = new T.Group()
  const mk = (name, x, y) => { const m = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.1), new T.MeshStandardMaterial()); m.name = name; m.position.set(x, y, 0); g.add(m) }
  mk('Torso', 0, 0.943); mk('Chest', 0, 1.15); mk('Head', 0, 1.476)
  for (const [s, x] of [['L', -1], ['R', 1]]) { mk('Arm' + s, 0.237 * x, 1.361); mk('Elbow' + s, 0.25 * x, 1.2); mk('Hand' + s, 0.28 * x, 1.055); mk('Leg' + s, 0.095 * x, 0.883); mk('Foot' + s, 0.095 * x, 0.474) }
  return g
}
const mkActor = () => { const a = new Actor(model(), new T.Scene(), new T.Texture(), 1); a.seed = 1; return a }
const part = (a, n) => a.root.getObjectByName(n)
const world = (a, n) => { a.root.updateMatrixWorld(true); return part(a, n).getWorldPosition(new T.Vector3()) }
const lowest = (a) => { a.root.updateMatrixWorld(true); return Math.min(...['Skull', 'PalmL', 'PalmR', 'ShinL', 'ShinR', 'AnkleL', 'AnkleR', 'Hips'].map((n) => world(a, n).y)) }
// the body reads its own path, so a moving figure is really moved: forward is -Z
const run = (a, frames, opts, speed = 0, t0 = 0, dt = 1 / 60) => { let t = t0; for (let i = 0; i < frames; i++) { a.root.position.z -= speed * dt; a.pose(dt, t, speed, 0, typeof opts === 'function' ? opts(i, t) : opts); t += dt } return t }
// joints as the eye sees them: how far a limb points forward of straight down (0 hangs, PI straight up), and how bent it is
const limb = (a, up, down) => world(a, down).sub(world(a, up)).normalize()
const swing = (a, up, down) => { const d = limb(a, up, down); return Math.atan2(-d.z, -d.y) }
const thigh = (a, s) => swing(a, 'Thigh' + s, 'Shin' + s), arm = (a, s) => swing(a, 'UpperArm' + s, 'Palm' + s)
const knee = (a, s) => limb(a, 'Thigh' + s, 'Shin' + s).angleTo(limb(a, 'Shin' + s, 'Ankle' + s))
const raise = (a, s) => limb(a, 'UpperArm' + s, 'Palm' + s).angleTo(new T.Vector3(0, -1, 0))
const hips = (a) => world(a, 'Hips').y, REST = (() => { const a = mkActor(); run(a, 60, {}); return hips(a) })()
let fail = 0
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++ }

// Knockdown: stands, topples within 0.3 s, lies, and is up exactly as the stun ends
{
  const a = mkActor(), stun = 1.4, y = []
  let t = 0
  for (let i = 0; i < 100; i++) { const left = Math.max(0, stun - i / 60); a.pose(1 / 60, t, 0, 0, { down: left, fall: 0, stun: left, attack: true, inBattle: true }); t += 1 / 60; y.push(world(a, 'Head').y) }
  ok(y[0] > 1.3, `stands before the blow (head ${y[0].toFixed(2)} m)`)
  ok(y[30] < 0.6 && y[45] < 0.6, `lies by 0.5 s and at 0.75 s (head ${y[30].toFixed(2)}, ${y[45].toFixed(2)} m)`)
  ok(y[70] > y[45] + 0.1 && y[60] < 1.0, `rolls over and pushes up over the last 0.6 s (head ${y[75].toFixed(2)} m at 1.25 s)`)
  ok(y[99] > 1.2, `stands as the stun ends (head ${y[99].toFixed(2)} m)`)
  ok(lowest(a) > -0.05, 'never sinks into the ground')
  // lying (any fall direction, blade arm included): both hands rest low, none raised off the ground
  for (const fall of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    const b = mkActor(); run(b, 50, { down: 1.4, fall, stun: 1.4, attack: true, inBattle: true })
    const hy = ['HandL', 'HandR'].map((n) => world(b, n).y)
    ok(Math.max(...hy) < 0.7, `fall ${fall.toFixed(2)}: both hands rest on the body or ground, none raised (${hy.map((v) => v.toFixed(2)).join(', ')} m)`)
  }
}
// Air: tucked rising, reaching falling; landing scales with impact; past the damage threshold a 0.5 s crouch
{
  const rise = mkActor(), fall = mkActor(), tuck = (a) => knee(a, 'L') + knee(a, 'R')
  run(rise, 20, { jump: 1, vy: 6 }); run(fall, 20, { jump: 1, vy: -9 })
  ok(tuck(rise) > tuck(fall) + 0.5, `rising tucks the legs (${tuck(rise).toFixed(2)}) and falling reaches (${tuck(fall).toFixed(2)})`)
  ok(raise(fall, 'R') > raise(rise, 'R') + 0.5, `falling throws the arms up and out (${raise(rise, 'R').toFixed(2)} -> ${raise(fall, 'R').toFixed(2)})`)
  const land = (v) => { const a = mkActor(); let t = run(a, 30, { jump: 1, vy: v }), low = 9, last = 0; for (let i = 0; i < 90; i++) { t = run(a, 1, { jump: 0, vy: 0 }, 0, t); const y = hips(a) - REST; low = Math.min(low, y); if (y < -0.1) last = i } return { low, last, end: hips(a) - REST } }
  const hop = land(-5), big = land(-12), hard = land(-18)
  ok(hop.low > big.low + 0.03 && big.low >= hard.low, `squash grows with impact speed (${hop.low.toFixed(2)}, ${big.low.toFixed(2)}, ${hard.low.toFixed(2)})`)
  ok(hard.last > hop.last && hard.last >= 12, `a damaging fall holds its crouch (${(hard.last / 60).toFixed(2)} s against ${(hop.last / 60).toFixed(2)} s for a hop)`)
  ok([hop, big, hard].every((l) => Math.abs(l.end) < 0.08), 'and recovers')
}
// Dodge roll: about the pelvis, low and short of hop
{
  const a = mkActor(); let t = 0, min = 9, peak = 0
  for (let i = 0; i < 22; i++) { a.root.position.z -= 9 / 60; a.pose(1 / 60, t, 9, 0, { move: { id: 'roll', k: i / 22 } }); t += 1 / 60; min = Math.min(min, lowest(a)); peak = Math.max(peak, world(a, 'Torso').y) }
  ok(min > 0, `the roll never dips into the ground (lowest ${min.toFixed(2)} m)`)
  ok(peak < 1.15, `the pelvis stays within a 0.15 m hop of standing (${peak.toFixed(2)} m vs 0.94)`)
}
// Swim: the pelvis stays under the root; diving pitches 0.25 rad per m/s
{
  const pitch = (a) => { const d = limb(a, 'Hips', 'Skull'); return Math.atan2(-d.z, d.y) }
  const a = mkActor(); run(a, 120, { swim: true }, 3)
  const hip = world(a, 'Hips').sub(a.root.position)
  ok(Math.abs(hip.z) < 0.2, `the swimmer's pelvis stays over the root (z ${hip.z.toFixed(2)} m)`)
  ok(pitch(a) > 0.9, `a moving swimmer lies along the water (${pitch(a).toFixed(2)} rad)`)
  const d0 = mkActor(), d3 = mkActor(); run(d0, 120, { swim: true, submerged: true, diveVelocity: 0 }, 3); run(d3, 120, { swim: true, submerged: true, diveVelocity: -2 }, 3)
  ok(pitch(d3) - pitch(d0) > 0.4, `a dive pitches down with its speed (${(pitch(d3) - pitch(d0)).toFixed(2)} rad at 2 m/s)`)
  const p = mkActor(); let t = run(p, 60, {}, 3); const before = pitch(p); run(p, 3, { swim: true }, 3, t)
  ok(Math.abs(pitch(p) - before) < 0.8, 'entering water plunges in blends, never snaps')
}
// Turn in place: the feet step when it pivots at rest, not in the fighting stance
{
  const spin = (opts) => {
    const a = mkActor(); let t = 0, steps = 0, up = false, worst = 0
    for (let i = 0; i < 150; i++) {
      a.root.rotation.y += 3 / 60; a.pose(1 / 60, t, 0, 0, opts); t += 1 / 60
      const l = world(a, 'AnkleL'), r = world(a, 'AnkleR'), lift = Math.abs(l.y - r.y), d = r.sub(l), off = Math.atan2(-d.z, d.x) - a.root.rotation.y
      if (lift > 0.04 && !up) { steps++; up = true }
      if (lift < 0.02) up = false
      if (i > 40) worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(off), Math.cos(off))))
    }
    return { steps, worst }
  }
  const calm = spin({})
  ok(calm.steps >= 3 && calm.worst < 1.5, `feet step round while turning at rest (${calm.steps} steps, never wound past ${calm.worst.toFixed(2)} rad)`)
}
// Planted feet: at a walk, a run and a sprint the standing foot stays where it was put
{
  for (const speed of [1.6, 4, 8]) {
    const a = mkActor(); let t = run(a, 90, {}, speed), slip = 0, planted = 0, prev = null
    for (let i = 0; i < 90; i++) {
      t = run(a, 1, {}, speed, t)
      const now = ['L', 'R'].map((s) => world(a, 'Ankle' + s))
      if (prev) now.forEach((p, k) => { if (p.y < 0.115 && prev[k].y < 0.115) { planted++; slip += Math.hypot(p.x - prev[k].x, p.z - prev[k].z) * 60 } })
      prev = now
    }
    ok(planted > 8 && slip / planted < speed * 0.3, `at ${speed} m/s the standing foot slides ${(slip / Math.max(1, planted)).toFixed(2)} m/s over ${planted} frames`)
  }
}
// Climb: the cycle follows the real rate and stops at zero; a hang dangles
{
  const climb = (opts) => { const a = mkActor(); let t = 0, lo = 9, hi = -9; for (let i = 0; i < 120; i++) { a.pose(1 / 60, t, 0, 0, opts); t += 1 / 60; if (i > 40) { const v = raise(a, 'R'); lo = Math.min(lo, v); hi = Math.max(hi, v) } } return { span: hi - lo, a } }
  const go = climb({ climb: true, climbRate: 3.8 }), still = climb({ climb: true, climbRate: 0 })
  ok(go.span > 0.4 && still.span < 0.05, `the climb cycle runs with the vertical rate (${go.span.toFixed(2)}) and stops without it (${still.span.toFixed(2)})`)
  const hang = climb({ climb: true, climbRate: 0, hang: true })
  ok(raise(hang.a, 'R') > 2.5 && thigh(hang.a, 'R') < 0.4, `zero stamina hangs: arms straight up (${raise(hang.a, 'R').toFixed(2)}), legs dangling (${thigh(hang.a, 'R').toFixed(2)})`)
}
// Reach and helm
{
  const a = mkActor(); run(a, 14, (i) => ({ reach: i / 27 })) // up to the 0.5 point of the gather
  const at = world(a, 'PalmR')
  ok(hips(a) - REST < -0.1 && at.y < 0.5 && at.z < -0.4, `gathering crouches and reaches to the ground ahead (${(hips(a) - REST).toFixed(2)} m, hand ${at.y.toFixed(2)} m up, ${(-at.z).toFixed(2)} m ahead)`)
  const h = mkActor(); run(h, 90, { helm: true, steer: 1 })
  ok(arm(h, 'R') > 0.8 && thigh(h, 'R') < 0.4, `the helm pose plants the feet and puts a hand on the tiller (${arm(h, 'R').toFixed(2)}, ${thigh(h, 'R').toFixed(2)})`)
}
// Idle acts play when calm and not in the fighting stance
{
  const span = (opts) => { const a = mkActor(); let t = 0, lo = 9, hi = -9; for (let i = 0; i < 60 * 70; i++) { a.pose(1 / 60, t, 0, 0, opts); t += 1 / 60; if (i > 300) { const v = Math.max(raise(a, 'R'), raise(a, 'L')); lo = Math.min(lo, v); hi = Math.max(hi, v) } } return hi - lo }
  const calm = span({}), fight = span({ inBattle: true, attack: true })
  ok(calm > 0.7 && fight < 0.2, `idle acts move the arms when calm (${calm.toFixed(2)}) and stay out of the stance (${fight.toFixed(2)})`)
}
// A foot on higher ground lifts that knee; the other stays
{
  const a = mkActor(), b = mkActor(); run(a, 40, { floor: (x) => (x < 0 ? 0.25 : 0) }); run(b, 40, {})
  const up = ['L', 'R'].map((s) => world(a, 'Ankle' + s).y - world(b, 'Ankle' + s).y)
  ok(up[0] > 0.18 && Math.abs(up[1]) < 0.03, `only the foot on the rise lifts (${up[0].toFixed(2)}, ${up[1].toFixed(2)} m)`)
}
// Foe blade: hung at the grip in the stance, its tip must ride the slash ribbon the zone draws (particles.ts SLASH_SHAPE, projected as slash-shape-check does)
{
  const src = fs.readFileSync(path.join(__dirname, '../src/game/particles.ts'), 'utf8').replace(/\r\n/g, '\n')
  const table = src.slice(src.indexOf('{', src.indexOf('const SLASH_SHAPE')), src.indexOf('\n}\n', src.indexOf('const SLASH_SHAPE')) + 2)
  const shapes = Function('return ' + table.replace(/\/\/.*$/gm, '').replace(/Math\.PI/g, String(Math.PI)))()
  const r = 1.6 * 1.15
  const ribbon = (zone) => {
    const [tilt, sy, roll, sweep, dy, yaw] = shapes[zone], pts = [], o = new T.Object3D()
    o.position.set(0, 0.98 + dy, 0)
    for (let f = 0.1; f <= 0.9; f += 0.2) {
      o.scale.setScalar(r * (0.88 + 0.24 * f)); o.scale.y *= sy
      o.rotation.set(-Math.PI / 2 + tilt, yaw + (f - 0.5) * sweep, roll, 'YXZ'); o.updateMatrixWorld()
      for (let k = -1.32; k <= 1.32; k += 0.11) pts.push(new T.Vector3(Math.cos(k) * 0.85, Math.sin(k) * 0.85, 0).applyMatrix4(o.matrixWorld))
    }
    return pts
  }
  for (const zone of ['top', 'right', 'left', 'low', 'thrust']) {
    const a = mkActor(); a.root.rotation.y = 0
    const hand = part(a, 'HandR'), tip = new T.Object3D(); hand.add(tip)
    let t = run(a, 150, { attack: true, inBattle: true, zone })
    const pts = ribbon(zone); let best = 9
    let mir = 9; const path = []
    for (let i = 0; i < 24; i++) { a.pose(1 / 60, t, 0, 1 - i / 24, { attack: true, inBattle: true, zone }); t += 1 / 60; tip.position.set(grip[0], grip[1], grip[2] + TIP); a.root.updateMatrixWorld(true); const p = tip.getWorldPosition(new T.Vector3()); path.push(p.toArray().map((v) => +v.toFixed(2)).join(',')); for (const q of pts) { best = Math.min(best, p.distanceTo(q)); mir = Math.min(mir, p.distanceTo(new T.Vector3(-q.x, q.y, q.z))) } }
    if (process.env.POSE_DEBUG) console.log('     path', path.filter((_, i) => i % 4 === 0).join(' | '), 'mirrored best', mir.toFixed(2), 'ribbon x/y/z', [0, 1, 2].map((k) => Math.min(...pts.map((q) => q.toArray()[k])).toFixed(2) + '..' + Math.max(...pts.map((q) => q.toArray()[k])).toFixed(2)).join(' '))
    console.log(`     ${zone.padEnd(6)} blade tip passes ${best.toFixed(2)} m from the ribbon`)
    ok(best < 0.45, `${zone}: the foe blade tip rides the slash ribbon`)
  }
}
// 0.29 the villagers' work and body language: every act stands, kneels or sits on the ground, walk-safe ones leave the legs alone
{
  const m = { exports: {} }
  Function('module', 'exports', 'require', buildSync({ entryPoints: [path.join(__dirname, '../src/game/moves.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three'], logLevel: 'error' }).outputFiles[0].text)(m, m.exports, require)
  const { ACTS, MOVING, GROWN } = m.exports
  const need = 'pound gather carry sweep weave sit squat wave dance cower fish sharpen drum stretch lean cheer point listen greet laugh give comfort'.split(' ')
  ok(need.every((n) => ACTS[n]), `every act of the village is there (missing: ${need.filter((n) => !ACTS[n]).join(' ') || 'none'})`)
  const NAMES = ['Hips', 'Skull', 'PalmL', 'PalmR', 'ShinL', 'ShinR', 'AnkleL', 'AnkleR']
  // height of the lowest sole, seat or knee over the ground
  const contact = (a) => Math.min(world(a, 'AnkleL').y - 0.088, world(a, 'AnkleR').y - 0.088, world(a, 'Hips').y - 0.13, world(a, 'ShinL').y - 0.07, world(a, 'ShinR').y - 0.07)
  const off = []
  const seen = (act, extra) => {
    const a = mkActor(); let t = 0, lo = 9, hi = -9, hand = 9, finite = true
    for (let i = 0; i < 24 * 60; i++) {
      t = run(a, 1, { act, armed: false, ...extra }, 0, t)
      if (i < 90 || i % 6) continue
      const c = contact(a); lo = Math.min(lo, c); hi = Math.max(hi, c)
      for (const n of NAMES) finite &&= world(a, n).toArray().every(Number.isFinite)
      hand = Math.min(hand, world(a, 'PalmL').y, world(a, 'PalmR').y)
    }
    if (!(finite && lo > -0.05 && hi < 0.05 && hand > -0.05)) off.push(`${act}${extra ? ' ' + JSON.stringify(extra) : ''} ${lo.toFixed(2)}..${hi.toFixed(2)} hand ${hand.toFixed(2)}${finite ? '' : ' NaN'}`)
  }
  for (const act of Object.keys(ACTS)) seen(act)
  for (const act of ['sit', 'squat', 'gather', 'sweep']) { seen(act, { stoop: 0.2, gait: 'elder' }); seen(act, { gait: 'child' }) }
  ok(!off.length, `${Object.keys(ACTS).length} acts keep foot, knee or seat within 5 cm of the ground, no NaN${off.length ? ': ' + off.join(', ') : ''}`)
  const walk = (opts) => { const a = mkActor(); run(a, 95, { armed: false, ...opts }, 1.4); return a }
  const gap = (a, b, n) => world(a, n).distanceTo(world(b, n))
  const free = walk({})
  for (const act of ['carry', 'wave']) {
    const a = walk({ act })
    ok(gap(a, free, 'AnkleL') < 0.02 && gap(a, free, 'AnkleR') < 0.02 && gap(a, free, 'PalmR') > 0.2, `${act} works while walking: arms only, the legs keep the gait`)
  }
  ok(gap(walk({ act: 'sit' }), free, 'Hips') < 0.02, 'a seated act is left behind by someone who walks')
  ok(Object.keys(ACTS).filter((n) => MOVING.has(n)).every((n) => ACTS[n]), 'walk-safe acts all exist')
  const ways = [...GROWN, 'elder', 'child'].map((gait) => walk({ gait, stoop: gait === 'elder' ? 0.2 : 0 }))
  const alike = []
  ways.forEach((a, i) => ways.slice(i + 1).forEach((b, j) => { if (Math.max(...NAMES.map((n) => gap(a, b, n))) < 0.05) alike.push(i + '=' + (i + 1 + j)) }))
  ok(GROWN.length >= 5 && !alike.length, `the grown ways, the elder and the child all walk differently (${alike.join(' ') || 'none alike'})`)
  ok(part(ways[ways.length - 1], 'Skull').scale.x > 1.2 && part(free, 'Skull').scale.x === 1, 'only the child has the larger head')
  const old = mkActor(), young = mkActor(); run(old, 90, { stoop: 0.2, gait: 'elder' }); run(young, 90, {})
  ok(world(young, 'Skull').y - world(old, 'Skull').y > 0.05 && Math.abs(contact(old)) < 0.05, `an elder stoops with the feet down (head ${(world(young, 'Skull').y - world(old, 'Skull').y).toFixed(2)} m lower)`)
  // a figure from the pool is in its pose at once, with nothing left of the last body
  const p = mkActor(); run(p, 90, {}); p.reset(); run(p, 1, { act: 'squat', armed: false }, 0, 5); const first = world(p, 'Hips').y; run(p, 30, { act: 'squat', armed: false }, 0, 5 + 1 / 60)
  ok(Math.abs(first - world(p, 'Hips').y) < 0.12, `a reused figure does not overshoot its first pose (${first.toFixed(2)} then ${world(p, 'Hips').y.toFixed(2)})`)
}
if (fail) { console.log(fail + ' pose checks failed'); process.exit(1) }
console.log('Body motion reads: knockdown and get-up, tuck and reach, hard landing, low roll, pelvis-pivoted swim, turn steps, climb rate and hang, reach, helm, idle layers, per-leg slope, blade on the ribbon.')

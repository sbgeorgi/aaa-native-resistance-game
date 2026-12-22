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
const fight = new T.Quaternion().setFromEuler(new T.Euler(.../const FIGHT = new T\.Quaternion\(\)\.setFromEuler\(new T\.Euler\(([^)]*)\)\)/.exec(actorsSrc)[1].split(',').map(Number)))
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
const mkActor = () => { const a = new Actor(model(), new T.Scene(), new T.Texture(), 1); a.phase = 0; a.idleSeed = 1; return a }
const part = (a, n) => a.root.getObjectByName(n)
const world = (a, n) => { a.root.updateMatrixWorld(true); return part(a, n).getWorldPosition(new T.Vector3()) }
const lowest = (a) => { a.root.updateMatrixWorld(true); return Math.min(...['Head', 'HandL', 'HandR', 'FootL', 'FootR', 'Torso'].map((n) => world(a, n).y)) }
const run = (a, frames, opts, speed = 0, t0 = 0, dt = 1 / 60) => { let t = t0; for (let i = 0; i < frames; i++) { a.pose(dt, t, speed, 0, typeof opts === 'function' ? opts(i, t) : opts); t += dt } return t }
let fail = 0
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++ }

// Knockdown: stands, topples within 0.3 s, lies, and is up exactly as the stun ends
{
  const a = mkActor(), stun = 1.4, y = []
  let t = 0
  for (let i = 0; i < 100; i++) { const left = Math.max(0, stun - i / 60); a.pose(1 / 60, t, 0, 0, { down: left, fall: 0, stun: left, attack: true, inBattle: true }); t += 1 / 60; y.push(world(a, 'Head').y) }
  ok(y[0] > 1.3, `stands before the blow (head ${y[0].toFixed(2)} m)`)
  ok(y[30] < 0.6 && y[60] < 0.6, `lies by 0.5 s and at 1.0 s (head ${y[30].toFixed(2)}, ${y[60].toFixed(2)} m)`)
  ok(y[70] > y[60] + 0.1 && y[75] < 1.3, `pushes up over the last 0.4 s (head ${y[75].toFixed(2)} m at 1.25 s)`)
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
  const rise = mkActor(), fall = mkActor(), kneeOf = (a) => part(a, 'LegL').rotation.x
  run(rise, 20, { jump: 1, vy: 6 }); run(fall, 20, { jump: 1, vy: -9 })
  ok(kneeOf(rise) > kneeOf(fall) + 0.5, `rising tucks the legs (${kneeOf(rise).toFixed(2)}) and falling reaches (${kneeOf(fall).toFixed(2)})`)
  ok(part(fall, 'ArmR').rotation.x > part(rise, 'ArmR').rotation.x + 0.5, 'falling throws the arms up and out')
  const land = (v) => { const a = mkActor(); let t = run(a, 30, { jump: 1, vy: v }); t = run(a, 4, { jump: 0, vy: 0 }, 0, t); return { a, t, y: a.figure.position.y } }
  const hop = land(-5), big = land(-12), hard = land(-18)
  ok(hop.y > big.y && big.y > hard.y, `squash grows with impact speed (${hop.y.toFixed(2)}, ${big.y.toFixed(2)}, ${hard.y.toFixed(2)})`)
  const at = (l, frames) => { run(l.a, frames, { jump: 0, vy: 0 }, 0, l.t); return l.a.figure.position.y }
  const h30 = at(hard, 12), b30 = at(big, 12) // ~0.3 s after
  ok(h30 < -0.1 && b30 > h30 + 0.08, `a damaging fall holds a crouch ~0.5 s (${h30.toFixed(2)} vs ${b30.toFixed(2)} at 0.3 s)`)
  ok(Math.abs(at(hard, 40)) < 0.08, 'and recovers')
}
// Dodge roll: about the pelvis, low and short of hop
{
  const a = mkActor(); let t = 0, min = 9, peak = 0
  for (let i = 0; i < 22; i++) { a.pose(1 / 60, t, 4, 0, { roll: 0.36 * (1 - i / 22) }); t += 1 / 60; min = Math.min(min, lowest(a)); peak = Math.max(peak, world(a, 'Torso').y) }
  ok(min > -0.08, `the roll never dips into the ground (lowest ${min.toFixed(2)} m)`)
  ok(peak < 1.15, `the pelvis stays within a 0.15 m hop of standing (${peak.toFixed(2)} m vs 0.94)`)
}
// Swim: the pelvis stays under the root; diving pitches 0.25 rad per m/s
{
  const a = mkActor(); run(a, 120, { swim: true }, 3)
  const hip = world(a, 'Torso')
  ok(Math.abs(hip.z) < 0.2, `the swimmer's pelvis stays over the root (z ${hip.z.toFixed(2)} m)`)
  const d0 = mkActor(), d3 = mkActor(); run(d0, 120, { swim: true, submerged: true, diveVelocity: 0 }, 3); run(d3, 120, { swim: true, submerged: true, diveVelocity: -2 }, 3)
  ok(d0.figure.rotation.x - d3.figure.rotation.x > 0.4, `a dive pitches down with its speed (${(d0.figure.rotation.x - d3.figure.rotation.x).toFixed(2)} rad at 2 m/s)`)
  const p = mkActor(); let t = run(p, 60, {}); const before = p.figure.rotation.x
  run(p, 3, { swim: true }, 3, t)
  ok(Math.abs(p.figure.rotation.x - before) < 0.8, 'entering water plunges in blends, never snaps')
}
// Turn in place: the feet step when it pivots at rest, not in the fighting stance
{
  const spin = (opts) => { const a = mkActor(); let t = 0, lo = 9, hi = -9; for (let i = 0; i < 90; i++) { a.root.rotation.y += 3 / 60; a.pose(1 / 60, t, 0, 0, opts); t += 1 / 60; if (i > 30) { const d = part(a, 'LegL').rotation.x - part(a, 'LegR').rotation.x; lo = Math.min(lo, d); hi = Math.max(hi, d) } } return hi - lo }
  const calm = spin({}), fight = spin({ inBattle: true, attack: true })
  ok(calm > 0.2 && fight < calm * 0.5 + 0.05, `feet step while turning at rest (${calm.toFixed(2)}) and not in the stance (${fight.toFixed(2)})`)
}
// Climb: the cycle follows the real rate and stops at zero; a hang dangles
{
  const arm = (opts) => { const a = mkActor(); let t = 0, lo = 9, hi = -9; for (let i = 0; i < 120; i++) { a.pose(1 / 60, t, 0, 0, opts); t += 1 / 60; if (i > 40) { const v = part(a, 'ArmR').rotation.x; lo = Math.min(lo, v); hi = Math.max(hi, v) } } return { span: hi - lo, a } }
  ok(arm({ climb: true, climbRate: 3.8 }).span > 0.4 && arm({ climb: true, climbRate: 0 }).span < 0.05, 'the climb cycle runs with the vertical rate and stops without it')
  const hang = arm({ climb: true, climbRate: 0, hang: true })
  ok(part(hang.a, 'ArmR').rotation.x > 2.7 && part(hang.a, 'LegR').rotation.x < 0.4, 'zero stamina hangs: arms straight up, legs dangling')
}
// Reach and helm
{
  const a = mkActor(); run(a, 14, (i) => ({ reach: i / 27 })) // up to the 0.5 point of the gather
  ok(a.figure.position.y < -0.1 && part(a, 'ArmR').rotation.x > 1, `gathering crouches and reaches (${a.figure.position.y.toFixed(2)} m, arm ${part(a, 'ArmR').rotation.x.toFixed(2)})`)
  const h = mkActor(); run(h, 90, { helm: true, steer: 1 })
  ok(part(h, 'ArmR').rotation.x > 0.8 && part(h, 'LegR').rotation.x < 0.3, 'the helm pose plants the feet and puts a hand on the tiller')
}
// Idle layers play when calm and not in the fighting stance
{
  const span = (opts) => { const a = mkActor(); let t = 0, lo = 9, hi = -9; for (let i = 0; i < 60 * 70; i++) { a.pose(1 / 60, t, 0, 0, opts); t += 1 / 60; if (i > 300) { const v = part(a, 'ArmR').rotation.x; lo = Math.min(lo, v); hi = Math.max(hi, v) } } return hi - lo }
  const calm = span({}), fight = span({ inBattle: true, attack: true })
  ok(calm > 0.7 && fight < 0.2, `idle layers move the arm when calm (${calm.toFixed(2)}) and stay out of the stance (${fight.toFixed(2)})`)
}
// A foot on higher ground lifts that knee
{
  const a = mkActor(), b = mkActor(); a.slope(0, 0, 0.3, 0); run(a, 30, {}); run(b, 30, {})
  ok(part(a, 'LegL').rotation.x - part(b, 'LegL').rotation.x > 0.2 && Math.abs(part(a, 'LegR').rotation.x - part(b, 'LegR').rotation.x) < 0.01, 'only the foot on the rise lifts')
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
    for (let i = 0; i < 24; i++) { a.pose(1 / 60, t, 0, 1 - i / 24, { attack: true, inBattle: true, zone }); t += 1 / 60; tip.position.set(...new T.Vector3(0, 0, TIP).applyQuaternion(new T.Quaternion().slerp(fight, a.slash)).add(new T.Vector3(...grip)).toArray()); a.root.updateMatrixWorld(true); const p = tip.getWorldPosition(new T.Vector3()); path.push(p.toArray().map((v) => +v.toFixed(2)).join(',')); for (const q of pts) { best = Math.min(best, p.distanceTo(q)); mir = Math.min(mir, p.distanceTo(new T.Vector3(-q.x, q.y, q.z))) } }
    if (process.env.POSE_DEBUG) console.log('     path', path.filter((_, i) => i % 4 === 0).join(' | '), 'mirrored best', mir.toFixed(2), 'ribbon x/y/z', [0, 1, 2].map((k) => Math.min(...pts.map((q) => q.toArray()[k])).toFixed(2) + '..' + Math.max(...pts.map((q) => q.toArray()[k])).toFixed(2)).join(' '))
    console.log(`     ${zone.padEnd(6)} blade tip passes ${best.toFixed(2)} m from the ribbon`)
    ok(best < 0.45, `${zone}: the foe blade tip rides the slash ribbon`)
  }
}
// Folded arms (idle layer 1) stay folded: at no point of the layer does a hand rise to the shoulders (it read as arms thrown overhead)
{
  const a = mkActor(); a.idleSeed = 0
  let t = 11.2, top = -9 // cyc = t * 0.09, layer 1 from 11.1 s to 15.5 s
  for (let i = 0; i < 260; i++) { a.pose(1 / 60, t, 0, 0, {}); t += 1 / 60; top = Math.max(top, world(a, 'HandL').y - world(a, 'ArmL').y, world(a, 'HandR').y - world(a, 'ArmR').y) }
  ok(top < -0.08, `folded arms keep both hands below the shoulders (highest ${top.toFixed(3)} m from shoulder)`)
}
if (fail) { console.log(fail + ' pose checks failed'); process.exit(1) }
console.log('Body motion reads: knockdown and get-up, tuck and reach, hard landing, low roll, pelvis-pivoted swim, turn steps, climb rate and hang, reach, helm, idle layers, per-leg slope, blade on the ribbon.')

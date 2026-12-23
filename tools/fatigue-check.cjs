// Fatigue body language (0.14): no fatigue must leave the 0.13 pose untouched; full fatigue bends the body and stays finite.
const path = require('path')
const { buildSync } = require('esbuild')
const out = buildSync({ entryPoints: [path.join(__dirname, '../src/game/actor.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three'], logLevel: 'error' })
const mod = { exports: {} }
Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const { Actor } = mod.exports
const T = require('three')
function model() {
  const g = new T.Group()
  const mk = (name, x, y) => { const m = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.1), new T.MeshStandardMaterial()); m.name = name; m.position.set(x, y, 0); g.add(m) }
  mk('Torso', 0, 0.943); mk('Chest', 0, 1.15); mk('Head', 0, 1.476)
  for (const [s, x] of [['L', -1], ['R', 1]]) { mk('Arm' + s, 0.212 * x, 1.361); mk('Elbow' + s, 0.23 * x, 1.2); mk('Hand' + s, 0.255 * x, 1.055); mk('Leg' + s, 0.095 * x, 0.883); mk('Foot' + s, 0.095 * x, 0.474) }
  return g
}
const run = (opts, speed, frames = 300, dt = 1 / 60) => {
  const a = new Actor(model(), new T.Scene(), new T.Texture(), 1); a.seed = 1
  let t = 0; for (let i = 0; i < frames; i++) { a.root.position.z -= speed * dt; a.pose(dt, t, speed, 0, opts); t += dt }
  return a
}
// the trunk's lean forward and the hand's height, read from where the joints are
const spot = (a, n) => { a.root.updateMatrixWorld(true); return a.root.getObjectByName(n).getWorldPosition(new T.Vector3()) }
const fold = (a) => { const d = spot(a, 'Skull').sub(spot(a, 'Hips')); return Math.atan2(-d.z, d.y) }
const snap = (a) => { const v = []; a.root.traverse((o) => v.push(o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z)); return v }
let fail = 0
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++ }
for (const [name, opts, speed] of [['idle', {}, 0], ['guard', { brace: true, guardZone: 'right' }, 0], ['run', {}, 4]]) {
  const base = snap(run(opts, speed)), zero = snap(run({ ...opts, fatigue: 0 }, speed))
  ok(base.every((v, i) => v === zero[i]), `${name}: fatigue 0 leaves the pose untouched`)
  const tired = run({ ...opts, fatigue: 1 }, speed), fresh = run(opts, speed)
  ok(snap(tired).every(Number.isFinite), `${name}: fatigue 1 stays finite`)
  const bend = fold(tired) - fold(fresh)
  ok(bend > 0.05, `${name}: torso folds forward when tired (${bend.toFixed(3)} rad)`)
}
const armUp = (f) => spot(run({ brace: true, guardZone: 'right', fatigue: f }, 0), 'PalmR').y
ok(armUp(1) < armUp(0) - 0.04, `raised guard sags when tired (${armUp(0).toFixed(2)} -> ${armUp(1).toFixed(2)} m)`)
ok(snap(run({ fatigue: 1, brace: true }, 3, 20, 5)).every(Number.isFinite), 'a 5 s frame (tab switch) stays finite')
// Tiring mid-fight at a late clock (t = 900 s) must not make the breath flicker: chest pitch moves smoothly frame to frame
{
  const a = new Actor(model(), new T.Scene(), new T.Texture(), 1); a.seed = 1
  const chest = a.root.getObjectByName('Ribs'); let t = 900, prev = null, worst = 0
  for (let i = 0; i < 240; i++) { a.pose(1 / 60, t, 0, 0, { fatigue: i < 60 ? 0 : 1 }); t += 1 / 60; if (prev !== null && i > 1) worst = Math.max(worst, Math.abs(chest.rotation.x - prev)); prev = chest.rotation.x }
  ok(worst < 0.01, `breath stays smooth while tiring at a late clock (max step ${worst.toFixed(4)} rad)`)
}
process.exit(fail ? 1 : 0)

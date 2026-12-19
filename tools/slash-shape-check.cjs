// Projects each zone's slash ribbon through a chase camera behind the swinger and prints its on-screen shape.
// The camera always sits behind the hero, so every zone must read as a distinct, visible smear from there.
const T = require('three')
// The table lives in particles.ts; read it from there so this check follows the source
const src = require('fs').readFileSync(require('path').join(__dirname, '../src/game/particles.ts'), 'utf8').replace(/\r\n/g, '\n') // CRLF checkouts (Windows autocrlf) must parse too
const table = src.slice(src.indexOf('{', src.indexOf('const SLASH_SHAPE')), src.indexOf('\n}\n', src.indexOf('const SLASH_SHAPE')) + 2)
const shapes = Function(`return ${table.replace(/\/\/.*$/gm, '')}`)()
const args = process.argv.slice(2)
if (args[0]) Object.assign(shapes, JSON.parse(args[0]))
const facing = 0.7 // any yaw; the camera follows it
const fwd = new T.Vector3(Math.sin(facing), 0, -Math.cos(facing))
const cam = new T.PerspectiveCamera(55, 4 / 3, 0.1, 100)
cam.position.copy(fwd.clone().multiplyScalar(-4.2)).add(new T.Vector3(0, 2.1, 0))
cam.lookAt(fwd.clone().multiplyScalar(2).add(new T.Vector3(0, 1.1, 0)))
cam.updateMatrixWorld()
const r = 1.6 * 1.15
const rows = {}
for (const [zone, [tilt, sy, roll, sweep, dy, yaw = 0]] of Object.entries(shapes)) {
  const o = new T.Object3D()
  o.position.set(0, 0.98 + dy, 0)
  const pts = []
  for (const f of [0.15, 0.5, 0.85]) {
    o.scale.setScalar(r * (0.88 + 0.24 * f))
    o.scale.y *= sy
    o.rotation.set(-Math.PI / 2 + tilt, -facing + yaw + (f - 0.5) * sweep, roll, 'YXZ')
    o.updateMatrixWorld()
    // ribbon centre line at the arc's start, middle and end (local a = -1.32, 0, 1.32 at radius 0.85)
    for (const a of [-1.32, 0, 1.32]) pts.push(new T.Vector3(Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0).applyMatrix4(o.matrixWorld).project(cam))
  }
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys)
  const mid = pts[4]
  rows[zone] = { w, h, x0: pts[3].x, y0: pts[3].y, x1: pts[5].x, y1: pts[5].y }
  console.log(`${zone.padEnd(6)} screen w ${w.toFixed(2)} h ${h.toFixed(2)}  start (${pts[3].x.toFixed(2)},${pts[3].y.toFixed(2)}) mid (${mid.x.toFixed(2)},${mid.y.toFixed(2)}) end (${pts[5].x.toFixed(2)},${pts[5].y.toFixed(2)})`)
}
// Each zone must be visible and read its own way from behind
const assert = require('assert')
for (const [z, v] of Object.entries(rows)) assert.ok(v.w > 0.15 || v.h > 0.15, z + ' slash is visible')
assert.ok(rows.top.h > 3 * rows.top.w && rows.top.y0 > rows.top.y1, 'top falls as a vertical arc')
assert.ok(rows.right.x0 > 0.2 && rows.right.x1 < -0.2, 'right sweeps from screen right to left')
assert.ok(rows.left.x0 < -0.2 && rows.left.x1 > 0.2, 'left sweeps from screen left to right')
assert.ok(Math.max(rows.low.y0, rows.low.y1) < Math.min(rows.right.y0, rows.right.y1), 'low runs under the flat cuts')
assert.ok(rows.thrust.w < 0.4, 'thrust is a short spike')
console.log('Slash shapes read per zone.')

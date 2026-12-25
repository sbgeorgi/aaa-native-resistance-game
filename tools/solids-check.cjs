// The shape rules of src/game/solids.ts: nobody ends inside a wall, walks through one, or falls through a top.
const fs = require('fs'), path = require('path'), ts = require('typescript'), assert = require('assert')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, f)
const S = require(path.join(__dirname, '../src/game/solids.ts'))
let seed = 7
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), span = (a, b) => a + (b - a) * rnd()
const deep = (list, p, y, b) => Math.max(0, ...list.filter((o) => o.lo < y + b.tall && S.topAt(o, p.x, p.z) > y + (o.deck ? S.STEP : 0.02)).map((o) => b.r - S.gap(o, p.x, p.z)))
const H = S.HERO

// the turn agrees with three.js: local (0, 1) of a yaw lands at (sin, cos)
{ const o = S.part(3, 4, 0.1, 2, 0, 0.7, 0, 3)
  assert(Math.abs(S.gap(o, 3 + Math.sin(0.7) * 2, 4 + Math.cos(0.7) * 2)) < 1e-9, 'turn') }

// 1. thin walls at any angle, any step up to 1 m, are never crossed
for (let n = 0; n < 4000; n++) {
  const o = S.part(0, 0, 6, 0.04, 0, span(0, 6.3), -1, 3), a = span(-3, 3), v = span(0.5, 2)
  const at = (u, w) => ({ x: u * o.c + w * o.s, z: w * o.c - u * o.s }), from = at(a, v)
  for (let k = 0; k < 12; k++) { const next = { x: from.x - o.s * span(0, 1), z: from.z - o.c * span(0, 1) }; S.slide([o], from, next, 0, H); from.x = next.x; from.z = next.z }
  assert((from.x - o.x) * o.s + (from.z - o.z) * o.c > 0, 'crossed a wall ' + n)
}
// 2. crowds of shapes: never ends inside one, never jumps further than asked plus the push
let blocked = 0
for (let n = 0; n < 1500; n++) {
  const list = Array.from({ length: 9 }, () => rnd() < 0.5 ? S.part(span(-4, 4), span(-4, 4), 0, 0, span(0.2, 1.4), 0, -1, 9) : S.part(span(-4, 4), span(-4, 4), span(0.05, 2), span(0.05, 2), span(0, 0.2), span(0, 6.3), -1, 9))
  const p = { x: 9, z: span(-4, 4) }, dir = span(2.6, 3.7)
  for (let k = 0; k < 120; k++) {
    const next = { x: p.x + Math.cos(dir) * 0.3, z: p.z + Math.sin(dir) * 0.3 }
    if (S.slide(list, p, next, 0, H)) blocked++
    assert(deep(list, next, 0, H) <= 0.003, `inside a shape by ${deep(list, next, 0, H)} (${n})`)
    p.x = next.x; p.z = next.z
  }
}
assert(blocked > 1000, 'the crowd stopped nobody: the test is empty')
// 3. running along a wall keeps the speed along it
{ const o = S.part(0, 0, 20, 0.2, 0, 0, 0, 3), p = { x: -10, z: 0.6 }
  for (let k = 0; k < 60; k++) { const next = { x: p.x + 0.1, z: p.z - 0.1 }; S.slide([o], p, next, 0, H); p.x = next.x; p.z = next.z }
  assert(p.x > -4.1 && Math.abs(p.z - 0.54) < 0.01, 'slides along a wall') }
// 4. steps, tops, undersides
{ const low = S.part(0, 0, 1, 1, 0, 0, 0, 0.4, true), high = S.part(0, 0, 1, 1, 0, 0, 0, 1, true), roof = S.part(0, 0, 1, 1, 0, 0, 2, 2.4, true)
  const go = (o, y) => { const p = { x: 0, z: 1.1 }; return !S.slide([o], { x: 0, z: 1.6 }, p, y, H) }
  assert(go(low, 0) && !go(high, 0) && go(high, 1) && go(roof, 0) && !go(roof, 1), 'steps and undersides')
  assert(S.deckAt([low], 0, 0, 0) === 0.4 && S.deckAt([high], 0, 0, 0) === -Infinity && S.deckAt([high, roof], 0, 0, 1.2) === 1 && S.roofAt([roof], 0, 0, 1.7, 0.3) === 2, 'tops') }
// 5. a domed rock and a ramp carry a body smoothly
{ const rock = S.part(0, 0, 0, 0, 2, 0, 0, 1.2, true); rock.dome = 1.1
  const ramp = S.part(0, 0, 1, 2, 0, 0, -1, 0.5, true); ramp.tilt = 0.25
  assert(Math.abs(S.topAt(rock, 2, 0) - 0.1) < 1e-9 && S.topAt(rock, 0, 0) === 1.2 && Math.abs(S.topAt(ramp, 0, 2) - 1) < 1e-9)
  let y = 0 // the rim is 0.1 high and the side rises 1.1 a metre there: 0.155 on the first 5 cm, 0.055 on the others
  for (let x = -2.5; x < 2.5; x += 0.05) { const top = Math.max(0, S.deckAt([rock], x, 0, y)); assert(Math.abs(top - y) < (top && y ? 0.056 : 0.156), 'a jolt on the rock at ' + x); y = top } }
// 6. sight and lens: a thin wall stops the line, over and under it is open, a start inside is let out
{ const o = S.part(0, 0, 3, 0.05, 0, 0.4, 0, 2)
  for (let n = 0; n < 2000; n++) {
    const u = span(-2.5, 2.5), a = [u * o.c + 4 * o.s, u * -o.s + 4 * o.c], b = [u * o.c - 4 * o.s, u * -o.s - 4 * o.c], y = span(0.2, 1.8)
    const t = S.ray([o], a[0], y, a[1], b[0], y, b[1], 0.1)
    assert(t > 0.45 && t < 0.5, 'ray ' + t)
    assert(S.ray([o], a[0], 2.5, a[1], b[0], 2.5, b[1], 0.1) === 1, 'over')
  }
  assert(S.ray([o], 0, 1, 0, 5, 1, 5) === 1, 'let out') }
// 7. a rock from a height grid: a ball cut at its middle, steep at the rim and flat on top. Nobody ends in it, every spot under 45 degrees can be stood on, its size counts
{ const n = 17, top = []
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const u = (i / 8 - 1) * 1.2, v = (k / 8 - 1) * 1.2, q = 1 - u * u - v * v; top.push(q > 0 ? Math.sqrt(q) : -0.2) }
  const m = S.mould(n, 1.2, -0.2, top)
  for (const size of [0.5, 1, 3]) {
    const o = S.rock(m, 5, 2, -4, 0.8, size), wide = (y) => Math.sqrt(Math.max(0, 1 - ((y - 2) / size) ** 2)) * size
    for (let k = 0; k < 400; k++) {
      const a = span(0, 6.3), y = 2 + span(0, 0.7) * size, d = span(0.1, 1.6) * size, x = 5 + Math.cos(a) * d, z = -4 + Math.sin(a) * d
      assert(Math.abs(S.gap(o, x, z, y) - (d - wide(y))) < 0.12 * size, `side of the ball: ${S.gap(o, x, z, y)} for ${d - wide(y)} at size ${size}`)
      if (d < 0.7 * size) assert(Math.abs(S.topAt(o, x, z) - 2 - Math.sqrt(size * size - d * d)) < 0.03 * size, 'top of the ball')
      // a walk against it from any side
      const p = { x: 5 + Math.cos(a) * (size + 2), z: -4 + Math.sin(a) * (size + 2) }
      let y0 = 2
      for (let t = 0; t < 60; t++) {
        const next = { x: p.x - Math.cos(a + 0.2) * 0.12, z: p.z - Math.sin(a + 0.2) * 0.12 }
        S.slide([o], p, next, y0, H); const at = Math.max(2, S.deckAt([o], next.x, next.z, y0))
        assert(Math.hypot(next.x - p.x, next.z - p.z) < 0.3 && at - y0 < S.STEP + 0.01, 'thrown about by a rock')
        assert(H.r - S.gap(o, next.x, next.z, y0 + S.STEP) < 0.01, 'inside the rock')
        p.x = next.x; p.z = next.z; y0 = at
      }
    }
    // where the ball slopes 30 degrees a body stands, and walks on to the middle
    { const p = { x: 5 + size / 2, z: -4 }; let y0 = S.topAt(o, p.x, p.z)
      for (let t = 0; t < 40 && p.x > 5; t++) { const next = { x: p.x - 0.05, z: p.z }; S.slide([o], p, next, y0, H); y0 = S.deckAt([o], next.x, next.z, y0); p.x = next.x; p.z = next.z }
      assert(p.x < 5.01 && Math.abs(y0 - 2 - size) < 0.03 * size, 'walks up the ball') }
    const t = S.ray([o], 5 - 9, 2 + 0.3 * size, -4, 5 + 9, 2 + 0.3 * size, -4, 0.1)
    assert(Math.abs(t * 18 - (9 - wide(2 + 0.3 * size) - 0.1)) < 0.12 * size + 0.05, 'ray at the ball ' + t)
    assert(S.ray([o], 5, 2 + 3 * size, -4, 5.01, 2, -4, 0.05) < 0.8 && S.ray([o], -4, 2 + 1.3 * size, -4, 14, 2 + 1.3 * size, -4, 0.05) === 1, 'ray down on the ball and over it')
  } }
// 8. caught between two walls that are too close: out along the gap, not through a wall. Caught in a big stone: out without being thrown
{ const walls = [S.part(0, 0.3, 3, 0.05, 0, 0, 0, 3), S.part(0, -0.3, 3, 0.05, 0, 0, 0, 3)], p = { x: 0, z: 0 }
  for (let k = 0; k < 60; k++) { const next = { x: p.x + 0.08, z: p.z + 0.02 }; S.slide(walls, p, next, 0, H); assert(Math.abs(next.z) < 0.2 || next.x > 3, 'through the wall of a gap'); p.x = next.x; p.z = next.z }
  assert(p.x > 3.2, 'held in a gap at ' + p.x)
  const stone = S.part(0, 0, 0, 0, 3, 0, -1, 5), q = { x: 0.4, z: 0.2 }; let n = 0
  for (; n < 60 && S.deepest([stone], q.x, q.z, 0, H) > 0.003; n++) { const next = { x: q.x + 0.05, z: q.z }; S.slide([stone], q, next, 0, H); assert(Math.hypot(next.x - q.x, next.z - q.z) < 0.31, 'thrown out of a stone'); q.x = next.x; q.z = next.z }
  assert(n < 20, 'held in a stone') }
console.log(`solids: ok (${blocked} blocked slices)`)

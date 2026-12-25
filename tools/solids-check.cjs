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
console.log(`solids: ok (${blocked} blocked slices)`)

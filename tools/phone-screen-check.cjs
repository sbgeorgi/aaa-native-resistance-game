// The phone screen decision (src/game/phone-screen.ts): who is asked, when the turn cue shows, pauses and resumes, when to lock.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const { phoneScreen, isPhone, seen } = require('../src/game/phone-screen.ts')
const { validSettings, upgradeSettings } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')

const at = (o) => phoneScreen({ phone: true, portrait: true, playing: true, ...o })
// not a phone: nothing, ever
for (const mode of [undefined, 'turned', 'upright'])
  assert.deepEqual(at({ phone: false, mode, held: false }), { ask: false, lock: false, cue: false, pause: false, resume: false })
// never chosen: asked once, and counts as turned
assert.equal(at({ mode: undefined }).ask, true)
assert.equal(at({ mode: undefined }).lock, true)
assert.equal(at({ mode: 'turned' }).ask, false)
assert.equal(at({ mode: 'upright' }).ask, false)
// turned, held upright: cue and pause. Not while loading, not when turned
assert.deepEqual(at({ mode: 'turned' }), { ask: false, lock: true, cue: true, pause: true, resume: false })
assert.equal(at({ mode: 'turned', paused: true }).pause, false) // a dialog already holds it
assert.equal(at({ mode: 'turned', playing: false }).cue, false)
assert.equal(at({ mode: 'turned', portrait: false }).cue, false)
// upright: no cue, no lock
assert.equal(at({ mode: 'upright' }).cue, false)
assert.equal(at({ mode: 'upright' }).lock, false)
// resume only what the cue paused, and never under a dialog
assert.equal(at({ mode: 'turned', portrait: false, held: true }).resume, true)
assert.equal(at({ mode: 'upright', held: true }).resume, true) // "Play upright instead"
assert.equal(at({ mode: 'turned', portrait: false, held: false }).resume, false)
assert.equal(at({ mode: 'turned', portrait: false, held: true, dialog: true }).resume, false)

// a lost context while the cue is up must not wake the game behind the error screen
assert.equal(at({ mode: 'turned', playing: false, held: true }).resume, false)
assert.equal(at({ mode: 'turned', portrait: false, playing: false, held: true }).resume, false)
// the second tap of a double tap does not answer the first-start choice
assert.equal(seen(1000, 1120), false)
assert.equal(seen(1000, 1400), true)
assert.equal(seen(Infinity, 1400), false) // not mounted yet

// a phone is a coarse pointer with a short side under 500
for (const [coarse, width, height, want] of [[true, 390, 844, true], [true, 844, 390, true], [true, 768, 1024, false], [false, 400, 700, false]]) {
  globalThis.matchMedia = () => ({ matches: coarse })
  globalThis.screen = { width, height }
  assert.equal(isPhone(), want, `${coarse} ${width}x${height}`)
}

// old settings load unchanged; the new field takes only its two values
const old = JSON.parse(JSON.stringify(defaults))
assert.equal(validSettings(upgradeSettings(old)), true)
assert.equal('screen' in old, false)
for (const screen of ['turned', 'upright']) assert.equal(validSettings({ ...old, screen }), true)
assert.equal(validSettings({ ...old, screen: 'sideways' }), false)
console.log('phone screen ok')

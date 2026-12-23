// Art styles and wet skin: every style is known and tuned, old saves get the default, nothing unknown can break the picture
const assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript'), path = require('node:path'), Module = require('node:module')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true } }).outputText, f)
const find = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return find.call(this, id.startsWith('@/') ? path.join(__dirname, '../src', id.slice(2)) : id, ...rest) }
const { LOOKS, LOOK_PARAMS, lookOf, wetStep } = require('../src/game/look.ts')
const { upgradeSettings, validSettings } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')

assert.deepEqual(Object.keys(LOOK_PARAMS).sort(), [...LOOKS].sort())
assert.equal(lookOf({}), 'Painted')
assert.equal(lookOf({ look: 'constructor' }), 'Painted')
for (const l of LOOKS) assert.equal(lookOf({ look: l }), l)
const old = structuredClone(defaults)
delete old.look
assert.ok(validSettings(old), 'a save from before the styles loads')
assert.equal(upgradeSettings(old).look, 'Painted')
assert.ok(!validSettings({ ...defaults, look: 3 }))

const w = { level: 0, line: 0 }, go = (sec, depth, swim, storm, dt = 1 / 60) => { for (let t = 0; t < sec; t += dt) wetStep(w, dt, depth, swim, storm) }
go(1, 0.4, false, false)
assert.ok(w.level === 1 && Math.abs(w.line - 0.52) < 1e-9, 'wading wets the legs only')
go(1, 3, true, false)
assert.ok(w.level === 1 && w.line > 2, 'swimming soaks all of her')
go(12.5, 0, false, false)
assert.ok(Math.abs(w.level - 0.5) < 0.01, 'half dry after half the time')
go(1, 0.3, false, false)
assert.ok(w.level < 0.5, 'wading does not soak a drying head again')
go(26, 0, false, false)
assert.deepEqual(w, { level: 0, line: 0 })
go(20, 0, false, true)
assert.equal(w.level, 0.7)
console.log('look-check ok')

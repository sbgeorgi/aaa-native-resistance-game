// UI/UX round 2 (0.16): toast priority queue, defeat card data, once-only save warning, thumb flick, hold prompts.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { Input } = require('../src/game/input.ts')
const { SAVE_WARNING, fresh } = require('../src/game/journey.ts')
const { FLICK_PX } = require('../src/game/zones.ts')
const input = { x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} }
const mk = (j = fieldJourney('duel', 'Balanced')) => { const s = new Simulation(j, input, () => {}, 'duel'); s.paused = false; return s }
const tick = (s) => s.tickNotice(Math.max(0, s.notice.time))

// A 1 s 'Blocked' during a quest-complete toast must not erase it; plain toasts still replace each other
let s = mk()
s.brief('Quest complete', 4, true)
s.brief('Blocked', 1)
s.brief('Perfect Parry', 1.5)
assert.equal(s.notice.title, 'Quest complete', 'chatter never overwrites a priority line')
s = mk()
s.brief('Pickup A')
s.brief('Pickup B')
assert.equal(s.notice.title, 'Pickup B', 'ordinary toasts replace each other as before')
// Priority lines queue (3 deep) and play in order
s = mk()
for (const t of ['P1', 'P2', 'P3', 'P4', 'P5']) s.brief(t, 4, true)
assert.equal(s.notice.title, 'P1')
assert.equal(s.queue.length, 3, 'queue holds 3')
const order = [s.notice.title]
for (let k = 0; k < 4; k++) { tick(s); order.push(s.notice.title) }
assert.deepEqual(order.slice(0, 4), ['P1', 'P2', 'P3', 'P4'])
const id = s.notice.id
s.brief('Same', 1); s.brief('Same', 1)
assert(s.notice.id > id, 'the same title twice retriggers its entrance (id changes)')

// Save failure: one warning per session, and a clear 'Saved' time otherwise
const store = new Map()
global.localStorage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size } }
s = mk(fresh())
assert.equal(s.store(), true)
assert(s.savedAt > 0, 'a good save stamps savedAt')
const ok = global.localStorage.setItem
global.localStorage.setItem = () => { throw new Error('QuotaExceededError') }
s = mk(fresh())
assert.equal(s.store(), false)
assert.equal(s.notice.title, SAVE_WARNING)
s.notice.time = 0
assert.equal(s.store(), false)
assert.equal(s.notice.time, 0, 'the warning is not repeated')
assert.equal(s.savedAt, 0)
global.localStorage.setItem = ok

// Defeat card data: the foe that landed the last hit, the place, and the reset fight progress
s = mk()
s.combat.lastHitBy = 'Raider'
s.die()
for (let k = 0; k < 10 && s.dying > 0; k++) s.update(0.1) // 0.16 R5: the hero falls for 0.9 s before the card
assert.equal(s.defeat.source, 'Raider')
assert(s.defeat.place.length > 0, 'the card names where you woke')
assert(s.defeat.progress === '' || /^0\/\d+$/.test(s.defeat.progress))

// Touch Strike: the thumb's offset from where it landed is a flick that reaches the zone threshold
const f = { flick: { x: 0, z: 0 } }
Input.prototype.thumb.call(f, 30, -8)
assert(Math.hypot(f.flick.x, f.flick.z) >= FLICK_PX && FLICK_PX === 22, 'a 30 px thumb drag selects a zone')

// Hold prompts are marked so the HUD does not draw a dead button
const src = fs.readFileSync('src/game/simulation.ts', 'utf8')
assert(/offer\('Hold to dive'.*'dive', true\)/.test(src) && /offer\('Cast fishing line'.*'tidecall', true\)/.test(src))
const hud = fs.readFileSync('src/ui/Hud.tsx', 'utf8')
assert(/s\.prompt\.hold \?\s*\(\s*<div className="use-prompt">/.test(hud), 'hold prompts render as a div')
assert(/role="meter"/.test(hud) && /role="status" aria-live="polite"/.test(hud))
console.log('Toast priority, save warning, defeat card, thumb flick and hold prompts passed.')

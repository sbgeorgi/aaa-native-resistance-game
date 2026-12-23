// UI/UX round 2 (0.16): toast priority queue, defeat card data, once-only save warning, thumb flick, hold prompts.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { Input } = require('../src/game/input.ts')
const { SAVE_WARNING, fresh, expedition } = require('../src/game/journey.ts')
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
assert(/offer\('Press to dive'.*'dive', true\)/.test(src) && /offer\('Take up the fishing line'.*'tidecall', true\)/.test(src))
assert(/offer\('Cast a line', \(\) => this\.water\.angling\.start\(\)\)/.test(src), 'casting is a pressed prompt')
const hud = fs.readFileSync('src/ui/Hud.tsx', 'utf8')
assert(/s\.prompt\.hold \?\s*\(\s*<div className="use-prompt">/.test(hud), 'hold prompts render as a div')
assert(/role="meter"/.test(hud) && /role="status" aria-live="polite"/.test(hud))
// Atlas Tide trial (0.17): the Start trial button calls sim.startTrial(), which needs the finished campaign and a tier with a trial boss
{
  const s = mk(), panels = fs.readFileSync('src/ui/Panels.tsx', 'utf8')
  assert(/tier\.id >= 1 &&[\s\S]{0,200}game\?\.sim\.startTrial\(\)/.test(panels), 'the Atlas tier selector offers Start trial')
  s.combat.mobs = []; s.j.tide.tier = 1; s.j.roam = false // the duel field spawns its own foe: clear it
  assert.equal(s.startTrial(), false, 'no trial before the campaign is won')
  s.j.flags.push('campaign_complete')
  assert.equal(s.startTrial(), true, 'a tier-1 trial starts after it')
  assert.ok(s.inBattle && s.combat.mobs.some((m) => m.name === 'The Ash Warden'), 'the trial boss is in the fight')
  assert.equal(s.startTrial(), false, 'no second trial during a fight')
  // Aboard a ship the land boss would spawn on the water and wreck the hull: Start trial waits for land
  const camp = fresh()
  camp.flags.push('campaign_complete'); camp.level = 30; camp.tide.tier = 1
  const sea = new Simulation(expedition(camp.settings, 0, false, camp), input, () => {})
  sea.paused = false
  sea.j.aboard = sea.j.ship.type
  assert(sea.sailing && sea.startTrial() === false && !sea.inBattle, 'no trial while sailing')
  assert(/game\?\.sim\.sailing \|\| game\?\.sim\.swimming \? 'Land first'/.test(panels), 'the Atlas says Land first at sea')
}
// Mouse wheel: it skips schools gated by story flag or level, as setWeapon does, so it never sticks on a gated school
{
  const j = fresh()
  j.level = 5 // 1-4 start level: Pedernal (req 9) and Guayacan (req 6) are flag-open but level-gated
  for (const f of ['p_drowned', 'met_arani', 'aroa_free']) if (!j.flags.includes(f)) j.flags.push(f)
  j.weapon = 2
  const s = new Simulation(j, input, () => {})
  s.paused = false
  const seq = []
  for (const dir of [1, 1, 1, -1, -1, -1]) {
    input.wheel = dir
    s.update(0.016)
    input.wheel = 0
    seq.push(j.weapon)
  }
  assert.deepEqual(seq, [0, 1, 2, 1, 0, 2], 'the wheel wraps past level-gated schools both ways')
}
// Keyboard model: the paper doll and the tier selector are plain toggle buttons (aria-pressed), not radios without arrow keys
for (const f of ['src/ui/armory/GearSlots.tsx', 'src/ui/Panels.tsx']) assert(!/role="radio/.test(fs.readFileSync(f, 'utf8')), f + ' has no half-built radio group')
// 0.22 interface floor: text is never set under 12 px, every sheet with controls sizes them to 44 px for touch, focus is never hidden
const SHEETS = ['src/app/campaign/campaign-theme.css', 'src/app/campaign/panels.css', 'src/app/campaign/play.css', 'src/app/globals.css', 'src/app/play/game.css', 'src/ui/armory/character.css', 'src/ui/armory/forge.css', 'src/ui/delve/delve.css', 'src/ui/hud/fight.css']
const GLYPHS = ['.hud-map > span', '.zone-star text', '.sea-name'] // a map marker glyph, SVG text that scales with its drawing, and the atlas's sea lettering, which scales with the chart zoom (up to 3.6x): not reading text
for (const f of SHEETS) {
  const css = fs.readFileSync(f, 'utf8')
  for (const [, sel, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const small = /font(?:-size)?:[^;]*[^0-9.a-z-]([0-9]|1[01])(\.\d+)?px/.exec(body)
    assert(!small || GLYPHS.includes(sel.trim()), `${f}: ${sel.trim().replace(/\s+/g, ' ')} sets text under 12 px (${small && small[0].trim()})`)
    assert(!/:focus-visible/.test(sel) || !/outline:\s*(none|0)\b/.test(body), `${f}: ${sel.trim()} hides the focus mark`)
  }
  assert(/pointer: coarse[\s\S]*?\b44px/.test(css), f + ' sizes its controls to 44 px for touch (pointer: coarse)')
}
// Every layer that takes over the screen is a modal dialog that pulls focus in and hands it back (useModalFocus, tools/modal-focus-check.cjs)
{
  const p = fs.readFileSync('src/ui/Panels.tsx', 'utf8')
  assert.equal((p.match(/useModalFocus\(box\)/g) || []).length, 4, 'dialogue, pause, prompt card and panel all manage focus')
  for (const c of ['dialogue-layer', 'pause-layer', 'prompt-card']) assert(new RegExp(`className="${c}" role="dialog" aria-modal="true"`).test(p), c + ' is a modal dialog')
  assert(/shipName: \['', 'Name your ship'\]/.test(p) && /defeat: \['', 'Defeated'\]/.test(p), 'the ship-name and defeat cards have a name')
  assert(/aria-label=\{`Change equipment · \$\{weapons\[j\.weapon\]\.name\}/.test(fs.readFileSync('src/ui/Hud.tsx', 'utf8')), 'the equipment button is named by its weapon, not by a symbol')
  assert(/className="chr-left" inert=\{modal\}/.test(fs.readFileSync('src/ui/armory/CharacterScreen.tsx', 'utf8')), 'the inventory behind an open bench, sheet or inspect card is inert')
}
// 0.28 temple run screens, rendered to markup: what the card says is what the run will be
{
  const Module = require('node:module'), path = require('node:path')
  const resolve = Module._resolveFilename
  Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(__dirname, '..', 'src', id.slice(2)) : id, ...rest) }
  require.extensions['.css'] = () => {}
  require.extensions['.tsx'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }, fileName: p }).outputText, p)
  const { createElement: h } = require('react'), { renderToStaticMarkup } = require('react-dom/server')
  const { newRun, newDelve, delveAl } = require('../src/game/delve/rules.ts')
  const { Threshold } = require('../src/ui/delve/Threshold.tsx')
  const { BoonChoice } = require('../src/ui/delve/Boon.tsx')
  const { Tally } = require('../src/ui/delve/Tally.tsx')
  const j = fresh()
  j.delve = { ...newDelve(), best: [0, 0, 0, 4, 0, 0, 0, 0] }
  const game = { sim: { delve: { summary: { site: 3, depth: 3, secs: 412, slain: 63, gold: 318, caches: 1, fell: true } } } }
  const out = (C, panel) => renderToStaticMarkup(h(C, { panel, game, j, close() {} })).replace(/<!-- -->/g, '')
  const door = out(Threshold, { type: 'delve', value: 3 })
  assert.equal((door.match(/aria-label="Depth \d"/g) || []).length, 5, 'depths 1..best+1')
  const next = newRun(j, 3, 5, [])
  assert(next.omens.length === 1 && door.includes('Bound by the depth'), 'depth 5 shows the omen it binds')
  assert(door.includes(`foe level <b>${delveAl(j, 5)}</b>`) && door.includes('Descend'))
  j.delve.run = { ...newRun(j, 3, 3, ['vigil']), gold: 240, shares: 2, offer: ['coldwater', 'urchin', 'glasstide'] }
  const deeper = out(Threshold, { type: 'delve', value: 3, title: 'deeper' })
  assert(deeper.includes('240 guanín and 1 War Cache') && deeper.includes('A fall halves it') && deeper.includes('Surface') && deeper.includes('to IV'))
  const boon = out(BoonChoice, { type: 'boon' })
  assert.equal((boon.match(/class="boon"/g) || []).length, 3)
  assert(boon.includes(`take ${8 + 2 * delveAl(j, 3)} damage`), 'a boon that grows shows its number, not the formula')
  const tally = out(Tally, { type: 'tally' })
  assert(tally.includes('6:52') && tally.includes('Carried back'))
  // the tally's finds: best three by rarity, carried deeper, forgotten by a fresh run
  const { noteFind, bestFinds } = require('../src/ui/delve/finds.ts')
  const find = (uid, rarity, secs, age = 0) => noteFind({ site: 3, secs }, { item: { uid, rarity }, t: 100 - age }, 100)
  for (const [uid, rarity] of [['a', 'rare'], ['b', 'legendary'], ['c', 'normal'], ['d', 'unique'], ['b', 'legendary']]) find(uid, rarity, 50)
  assert.deepEqual(bestFinds().map((f) => f.uid), ['d', 'b', 'a'])
  find('e', 'magic', 90)
  assert.equal(bestFinds().length, 3)
  find('f', 'magic', 2)
  assert.deepEqual(bestFinds().map((f) => f.uid), ['f'])
  // a drop left over from before this run is not a find, and a new run starts empty even with no drop
  find('old', 'unique', 3, 60)
  assert.deepEqual(bestFinds().map((f) => f.uid), ['f'])
  noteFind({ site: 0, secs: 0.1 }, null, 100)
  assert.deepEqual(bestFinds(), [])
  // an open run elsewhere is named before a descent banks it, and a bound omen says what it does
  const away = out(Threshold, { type: 'delve', value: 2 })
  assert(away.includes('surfaces your run at') && away.includes('240 guanín and 1 War Cache'))
  assert(door.includes(require('../src/game/delve/rules.ts').omenById(next.omens[0]).text.replace(/'/g, '&#x27;')))
  const { Held } = require('../src/ui/delve/Boon.tsx')
  const held = renderToStaticMarkup(h(Held, { run: { ...j.delve.run, boons: ['coldwater', 'coldwater'], omens: ['vigil'] }, al: 9 }))
  assert(held.includes('×2') && held.includes(require('../src/game/delve/rules.ts').omenById('vigil').name))
}
console.log('Toast priority, save warning, defeat card, thumb flick and hold prompts, Tide trial, toggle-button, text-size, touch-size, modal-focus and temple-run screen checks passed.')

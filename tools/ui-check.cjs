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
assert(/offer\('Hold to dive'.*'dive', true\)/.test(src) && /offer\('Cast fishing line'.*'tidecall', true\)/.test(src))
const hud = fs.readFileSync('src/ui/Hud.tsx', 'utf8')
assert(/s\.prompt\.hold \?\s*\(\s*<div className="use-prompt">/.test(hud), 'hold prompts render as a div')
assert(/role="meter"/.test(hud) && /role="status" aria-live="polite"/.test(hud))
// Atlas Tide trial (0.17): the Start trial button calls sim.startTrial(), which needs an expedition and a tier with a trial boss
{
  const s = mk(), panels = fs.readFileSync('src/ui/Panels.tsx', 'utf8')
  assert(/j\.roam && tier\.id >= 1 &&[\s\S]{0,200}game\?\.sim\.startTrial\(\)/.test(panels), 'the Atlas tier selector offers Start trial on an expedition')
  s.combat.mobs = []; s.j.tide.tier = 1; s.j.roam = false // the duel field spawns its own foe: clear it
  assert.equal(s.startTrial(), false, 'no trial outside an expedition')
  s.j.roam = true
  assert.equal(s.startTrial(), true, 'a tier-1 trial starts on an expedition')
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
// the modal sheets split out of forge.css (024b) size their touch controls together, in one pointer: coarse block per family
const FORGE_FAMILY = ['src/ui/armory/overlay.css', 'src/ui/armory/tooltip.css', 'src/ui/armory/forge.css', 'src/ui/armory/stat-sheet.css']
const SHEETS = ['src/app/campaign/campaign-theme.css', 'src/app/campaign/panels.css', 'src/app/campaign/play.css', 'src/app/globals.css', 'src/app/play/game.css', 'src/ui/armory/character.css', ...FORGE_FAMILY]
// Mockup B sheets (theme-b.css and every src/ui/**/*-b.css a lane adds) get the same text-size and focus floors; their touch controls are sized together (theme-b.css holds the pointer: coarse block)
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]))
const B_SHEETS = walk('src/ui').filter((f) => /(^|[/-])(theme-b|[a-z0-9-]+-b)\.css$/.test(f))
SHEETS.push(...B_SHEETS)
const GLYPHS = ['.hud-map > span', '.zone-star text', '.sea-name'] // a map marker glyph, SVG text that scales with its drawing, and the atlas's sea lettering, which scales with the chart zoom (up to 3.6x): not reading text
for (const f of SHEETS) {
  const css = fs.readFileSync(f, 'utf8')
  for (const [, sel, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const small = /font(?:-size)?:[^;]*[^0-9.a-z-]([0-9]|1[01])(\.\d+)?px/.exec(body)
    assert(!small || GLYPHS.includes(sel.trim()), `${f}: ${sel.trim().replace(/\s+/g, ' ')} sets text under 12 px (${small && small[0].trim()})`)
    assert(!/:focus-visible/.test(sel) || !/outline:\s*(none|0)\b/.test(body), `${f}: ${sel.trim()} hides the focus mark`)
  }
  if (!FORGE_FAMILY.includes(f) && !B_SHEETS.includes(f)) assert(/pointer: coarse[\s\S]*?\b44px/.test(css), f + ' sizes its controls to 44 px for touch (pointer: coarse)')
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
assert(/pointer: coarse[\s\S]*?\b44px/.test(FORGE_FAMILY.map((f) => fs.readFileSync(f, 'utf8')).join('\n')), 'the forge sheets size their controls to 44 px for touch (pointer: coarse)')
assert(/pointer: coarse[\s\S]*?\b44px/.test(B_SHEETS.map((f) => fs.readFileSync(f, 'utf8')).join('\n')), 'the mockup B sheets size their controls to 44 px for touch (pointer: coarse)')
console.log('Toast priority, save warning, defeat card, thumb flick and hold prompts, Tide trial, toggle-button, text-size, touch-size and modal-focus checks passed.')

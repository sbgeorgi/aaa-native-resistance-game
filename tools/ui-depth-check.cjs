// UI/UX round 7 (0.16): rebinding, hints, one-shot tips, Atlas scale, labels, totals, first-run motion, production chrome.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const { binds, defaults, keyLabel } = require('../src/game/catalog.ts')
const { ZONE_KEYS } = require('../src/game/zones.ts')
const { controlFor } = require('../src/game/input.ts')
const R = require('../src/game/ui-rules.ts')
const { validSettings } = require('../src/game/journey.ts')
const { fieldJourney } = require('../src/game/field.ts')
const { WEAPON_BASE_BY_INDEX } = require('../src/game/catalog.ts')
const { Simulation } = require('../src/game/simulation.ts')
const src = (f) => fs.readFileSync(__dirname + '/../src/' + f, 'utf8')

// UI-08: hints follow rebinds, zone keys clash, wider key set, non-Latin layouts
assert.equal(R.moveHint(binds), 'W A S D')
assert.equal(R.moveHint({ ...binds, forward: 'z', left: 'q' }), 'Z Q S D', 'rebinding forward to Z changes the Move hint')
assert.equal(R.zoneHint(), 'U J K N B')
assert.equal(R.bindProblem(binds, 'crouch', 'j'), 'This key aims a combat zone.', "binding 'j' is refused as a zone-key clash")
for (const z of Object.values(ZONE_KEYS)) assert(R.bindProblem(binds, 'crouch', z), 'every zone key is refused: ' + z)
assert.equal(R.bindProblem(binds, 'crouch', 'w'), 'This key is already assigned.')
assert.equal(R.bindProblem(binds, 'forward', 'w'), null, 'the held action may keep its own key')
for (const k of ['8', '0', ',', '.', '/', ';', '-', '`']) assert.equal(R.bindProblem(binds, 'crouch', k), null, 'allowed: ' + k)
for (const k of ['3', 'arrowup', 'escape', 'f5']) assert(R.bindProblem(binds, 'crouch', k), 'refused: ' + k)
assert.equal(controlFor('w', 'KeyW', binds), 'forward')
assert.equal(controlFor('j', 'KeyJ', binds), 'zoneLeft')
assert.equal(controlFor('arrowleft', 'ArrowLeft', binds), 'lookLeft')
assert.equal(controlFor('ц', 'KeyW', binds), 'forward', 'a non-Latin layout moves by physical key')
assert.equal(controlFor('ф', 'KeyA', binds), 'left')
assert.equal(controlFor('o', 'KeyS', binds), undefined, 'a Latin key never falls back to the physical key')
assert.equal(controlFor('ц', 'KeyW', { ...binds, forward: 'y' }), undefined)
assert(R.isAdvance(binds, 'e') && R.isAdvance(binds, 'E') && R.isAdvance(binds, 'Enter') && R.isAdvance(binds, ' '))
assert(!R.isAdvance({ ...binds, interact: 'f' }, 'e') && R.isAdvance({ ...binds, interact: 'f' }, 'f'), 'dialogue follows the Interact bind')

// UI-09: one-shot tips and the shoreline probe
const key = (a) => keyLabel(binds[a])
const view = { hp: 40, maxHp: 120, food: true, shore: false, falling: false, glideKnown: true, busy: false }
assert.deepEqual(R.pickTip(view, [], key), { id: 'eat', text: 'H to eat' })
assert.equal(R.pickTip(view, ['eat'], key), null, 'a seen tip never returns')
assert.equal(R.pickTip({ ...view, hp: 60 }, [], key), null, 'no tip above half vitality')
assert.equal(R.pickTip({ ...view, food: false }, [], key), null, 'no eat tip without food')
assert.equal(R.pickTip({ ...view, busy: true }, [], key), null, 'no tip in a fight')
assert.equal(R.pickTip({ ...view, hp: 120, shore: true }, [], key).id, 'dive')
assert.equal(R.pickTip({ ...view, hp: 120, falling: true }, [], key).text, 'Hold Space while falling to glide')
assert.equal(R.pickTip({ ...view, hp: 120, falling: true, glideKnown: false }, [], key), null)
assert(validSettings(defaults) && validSettings({ ...defaults, tips: ['eat'] }), 'tips are valid settings')
const old = { ...defaults }; delete old.tips
assert(validSettings(old), 'a save from before tips still loads')
assert(!validSettings({ ...defaults, tips: [1] }) && !validSettings({ ...defaults, tips: 'eat' }))
const input = { x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} }
const s = new Simulation(fieldJourney('duel', 'Balanced'), input, () => {}, 'duel')
s.paused = false
s.below = false; s.swimming = false; s.sailing = false
s.j.yaw = 0; s.j.x = 0; s.j.z = 0
s.floor = (p) => (p.z < -3 ? -2 : 1)
assert.equal(s.shoreAhead, true, 'deep water a few strides ahead is a shoreline')
s.floor = () => 1
assert.equal(s.shoreAhead, false)
s.floor = (p) => (p.z < -3 ? -2 : 1); s.swimming = true
assert.equal(s.shoreAhead, false, 'already swimming')
// the Journal's recent messages: toasts that matter, newest last, capped, no repeats
s.recent = []
s.brief('Chatter', 1); s.brief('Pickup', 1.6)
assert.deepEqual(s.recent, [], 'short chatter is not kept')
for (const t of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) s.brief(t, 3)
s.brief('g', 3)
assert.deepEqual(s.recent, ['b', 'c', 'd', 'e', 'f', 'g'], 'last 6, no consecutive repeat')

// UI-12 / UI-13 / UI-16 / UI-17 / UI-18 / UI-19
assert.equal(R.firstRunMotion(true), false, 'reduced motion seeds Camera motion off')
assert.equal(R.firstRunMotion(false), true)
assert.equal(defaults.motion, true)
assert.equal(R.scaleLabel(1), '250 m')
assert.equal(R.scaleLabel(2), '125 m', 'Atlas at 2x reads 125 m')
assert.equal(R.scaleLabel(3.6), '69 m')
assert(R.travelReason(false, false, false).length > 10 && R.travelReason(true, false, false) === '' && R.travelReason(false, true, false) === '' && R.travelReason(false, false, true) === '')
assert.equal(R.zoomHint(true), 'Drag to pan · Pinch to zoom')
assert.equal(R.zoomHint(false), 'Drag to pan · Scroll to zoom')
assert.equal(R.unityLabel(14.5), '14 / 70')
assert.equal(R.unityLabel(70), '70 / 70')
assert.deepEqual(R.totals, { islands: 26, wildlife: 7, courts: 7, watches: 12, cargo: 18, echoes: 12, songs: 10, bounties: 6, chambers: 8, zemi: 16 }, 'totals from the data equal the old literals')
assert.equal(R.NAMED_ISLES, 26)
assert.deepEqual(R.hullLabel('Hull', 2, 4, 1), ['Hull · tier 2 → 3', 'Costs 2 hardwood · 1 cotton cord'])
assert.deepEqual(R.hullLabel('Surge', 0, 0, 0), ['Surge · tier 0 → 1', 'Need 2 hardwood (have 0) · 1 cotton cord (have 0)'], 'a disabled upgrade names what is missing')
assert.deepEqual(R.hullLabel('Sails', 3, 0, 0), ['Sails · tier 3 of 3', 'Fully upgraded'])
assert(R.vesselLock.slice(1).every((t) => /^(Free|Complete|Capture)/.test(t)), 'lock reasons are actions')
assert.deepEqual([0.01, 0.3, 0.8, 0.95].map(R.loadStage), ['Starting the renderer', 'Loading models and textures', 'Building the islands', 'Final touches'])
assert.equal(R.devChrome('production'), false, 'a production title shows no Playtest Lab link or build name')
assert.equal(R.devChrome('development'), true)

// The UI uses these rules (a revert of any wiring fails here)
const hud = src('ui/Hud.tsx'), panels = src('ui/Panels.tsx'), atlas = src('ui/Atlas.tsx'), title = src('ui/Title.tsx'), journal = src('ui/Journal.tsx'), page = src('app/campaign/page.tsx'), pack = src('ui/Pack.tsx')
assert(!/W A S D|U J K N B/.test(hud), 'Hud hints are built from the binds')
assert(hud.includes('moveHint(j.settings.binds)') && hud.includes('pickTip(') && hud.includes('quick-food'))
assert(panels.includes('bindProblem(o.binds, held, key)') && panels.includes('isAdvance(settings.binds') && panels.includes('hullLabel(') && panels.includes('zoomHint('))
assert(!/\['\s*',\s*'Enter',\s*'e'\]/.test(panels) && !panels.includes("' / 26"), 'no hardcoded dialogue keys or island total')
assert(atlas.includes('scaleLabel(zoom)') && !/>\s*250 m/.test(atlas) && atlas.includes('pinch') && atlas.includes('travelReason('))
assert(title.includes('devChrome(process.env.NODE_ENV)') && /W<\/Key>/.test(title))
assert(journal.includes('totals.islands') && journal.includes('unityLabel(') && journal.includes('game.sim.recent') && journal.includes('.deaths'))
assert(page.includes('firstRunMotion(') && page.includes('Try again') && page.includes('Lower visual quality and retry') && page.includes('loadStage(progress)'))
assert(pack.includes('guanín') && !pack.includes('} G`') && pack.includes('aria-label={`${j.stones} sunstones`}'))
assert(page.includes('key={tries}') && /function start\(j: Journey, settings = options\)[^}]*setGame\(null\)/.test(page) && page.includes('start(playing, o)'), 'a retry remounts the canvas and drops the lost engine')
assert(atlas.includes('onPointerCancel') && hud.includes('setTip(null)'), 'a cancelled touch leaves the pinch, a shown tip stays its 6 s')
// Armory surfaces rendered to markup: what the player reads equals the computed value (i24 defects 5-7).
{
  const Module = require('node:module'), path = require('node:path')
  const resolve = Module._resolveFilename
  Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(__dirname, '..', 'src', id.slice(2)) : id, ...rest) }
  require.extensions['.css'] = () => {}
  require.extensions['.tsx'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }, fileName: p }).outputText, p)
  const { createElement: h } = require('react'), { renderToStaticMarkup: html } = require('react-dom/server')
  const I = require('../src/game/items/index.ts')
  const { ItemTooltipCard } = require('../src/ui/armory/ItemTooltipCard.tsx')
  const card = (item, slot) => html(h(ItemTooltipCard, { item, j: { equipped: { [slot]: item }, level: 60 }, equipped: true }))

  const macana = { uid: 'w', baseId: 'w_macana_5', rarity: 'rare', ilvl: 60, bq: 1, affixes: [] }
  const power = Math.round(I.weaponPower(macana, 1))
  assert(power > 42, 'fixture: an item level 60 weapon is above the catalog power')
  assert(card(macana, 'weapon').includes(`${power} power`), 'the weapon tooltip shows the computed weapon power, not the catalog number')

  const { ItemTile } = require('../src/ui/armory/ItemTile.tsx')
  const crown = { uid: 'h', baseId: 'helm_plate_5', rarity: 'unique', uniqueId: 'm_stormcrown', ilvl: 60, affixes: [], uRolls: [0.58, 0.5] }
  const rolled = I.itemMods(crown, 'helm').find((m) => m.stat === 'spirit' && m.label === I.UNIQUE_BY_ID.m_stormcrown.name)
  assert.equal(rolled.value, 48.7, 'fixture: the roll is above the 47.5 centre')
  const tip = card(crown, 'helm')
  assert(tip.includes('Mythic Helm') && !tip.includes('Unique Helm'), 'a Mythic is named Mythic, not Unique')
  assert(tip.includes('Mythic Power') && tip.includes('The Storm lasts twice as long'), 'a Mythic shows its Mythic Power block with its signature')
  assert(tip.includes(I.modText({ stat: 'spirit', value: 48.7 })), 'the tooltip prints the roll of this copy, not the centre of the range')
  assert(html(h(ItemTile, { item: crown })).includes(', Mythic,'), 'the grid tile is read out as Mythic')

  // The school picker reads the power of the weapon a switch would put in hand, not the catalog number.
  const { schoolWeapon, selectSchool } = require('../src/game/journey.ts')
  const sw = fieldJourney('duel', 'Balanced'), bow = { uid: 'b', baseId: WEAPON_BASE_BY_INDEX[2], rarity: 'rare', ilvl: 60, bq: 1, affixes: [] }
  sw.stash.push(bow)
  const shown = Math.round(I.weaponPower(schoolWeapon(sw, 2), 2))
  assert(sw.stash.includes(bow), 'reading the picker moves nothing')
  assert(selectSchool(sw, 2) && sw.equipped.weapon === bow && !sw.stash.includes(bow), 'the switch takes the stashed weapon')
  assert.equal(shown, Math.round(I.weaponPower(sw.equipped.weapon, sw.weapon)), 'the picker promised the power the switch gives')
  const chr = src('ui/armory/CharacterScreen.tsx')
  assert(chr.includes('weaponPower(schoolWeapon(j, n), n)') && !chr.includes('sc.power'), 'the school picker prints computed weapon power')
  // Mythic wording on the detail line, the salvage confirm and the pickup toast
  assert(chr.includes('{rarityLabel(it)} · iLvl') && chr.includes("Destroy ${isMythic(it) ? 'mythic' : it.rarity}?"), 'the detail line and the salvage confirm say Mythic')
  const pick = new Simulation(fieldJourney('duel', 'Balanced'), input, () => {}, 'duel')
  Object.defineProperty(pick, 'inBattle', { value: false })
  pick.persist = () => {}
  pick.groundItems.push({ item: crown, x: pick.j.x, z: pick.j.z, age: 0 })
  pick.pickUp(0)
  // Mockup A: a pickup is a toast (rarityLabel) and a Journal line, not a notice
  assert(pick.recent.at(-1).endsWith('(mythic)') && hud.includes('{rarityLabel(best).toLowerCase()}'), 'the pickup line and toast say mythic: ' + pick.recent.at(-1))

  const { StatSheet } = require('../src/ui/armory/StatSheet.tsx')
  const { maxHp } = require('../src/game/journey.ts'), { BOARD } = require('../src/game/skills.ts')
  const nodes = Object.keys(BOARD).map(Number).filter((id) => BOARD[id].pool === 'path' && BOARD[id].mods?.some((m) => ['dmgInc', 'critChance', 'critDamage', 'attackSpeed'].includes(m.stat) && !m.when))
  assert(nodes.length, 'fixture: path nodes that raise Attack')
  const j = fieldJourney('duel', 'Balanced')
  const attack = () => I.headline(I.aggregateStats(j).stats, I.weaponPower(j.equipped.weapon, j.weapon), maxHp(j)).attack
  const bare = attack()
  j.currents = nodes
  j.gearVersion++
  assert(attack() > bare, 'fixture: the board node raises Attack')
  assert(html(h(StatSheet, { j, onChange: () => {}, onClose: () => {} })).includes(`<b>${attack()}</b> Attack`), 'the stats drawer shows the Attack of the character header')
  for (const f of fs.readdirSync(__dirname + '/../src/ui', { recursive: true }))
    if (/\.tsx?$/.test(f)) assert(!src('ui/' + f).includes('computeStats('), f + ': screens read aggregateStats(j); a hand-built computeStats call drops inputs')
}
// review: the stats drawer's placement rules must not reach the forge bench, which shares .fg-scrim as a child of the same screen
assert(!/\[data-ui-inventory='a'\] > \.fg-scrim\s*[{,]/.test(src('ui/armory/vault-a.css')), 'stats drawer rules exclude [data-ui-forge]')
assert(/@media \(min-width: 561px\) \{\s*\[data-ui-inventory='a'\]:has\(> \.chr-tip\)/.test(src('ui/armory/vault-a.css')), 'the pinned card hides only where the hover card is shown')
assert(/:not\(:has\(#fg-panel:is\([^)]*fg-tab-orbs/.test(src('ui/armory/forge-a.css')), 'the phone bench shows power and inherent on the Orbs tab: a Divine rerolls base quality')
assert(src('ui/Hud.tsx').includes('rarityLabel(best)') && !/\{best\.rarity\}|'Mythic ' : ''\}\$\{d\.rarity/.test(src('ui/Hud.tsx')), 'the pickup toast and the drop label call a Mythic mythic, not unique')
assert(src('ui/armory/ItemTooltipCard.tsx').includes("mythic ? 'Mythic Affixes' : unique ? 'Unique Affixes'"), 'a Mythic card never heads its affixes as Unique')
assert(src('ui/armory/ItemIcon.tsx').includes('className="av-wait"'), 'a tile waiting for its snapshot draws no line glyph')
console.log('ui-depth-check ok')

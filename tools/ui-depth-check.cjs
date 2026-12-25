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
assert(controlFor('tab', 'Tab', binds) === 'atlas' && controlFor('m', 'KeyM', binds) === 'atlas' && controlFor('y', 'KeyY', binds) === 'journal', 'Tab and M are the map')
assert.equal(controlFor('m', 'KeyM', { ...binds, dodge: 'm' }), 'dodge', 'your own bind beats the alias')
{
  const { upgradeSettings, validSettings } = require('../src/game/journey.ts'), { defaults } = require('../src/game/catalog.ts')
  const old = (b) => { const s = JSON.parse(JSON.stringify(defaults)); delete s.keys; Object.assign(s.binds, { journal: 'tab', atlas: 'm' }, b); return s }
  const s = upgradeSettings(old({}))
  assert(s.binds.atlas === 'tab' && s.binds.journal === 'y' && validSettings(s), 'saved settings follow the map to Tab')
  s.binds.atlas = 'm'; assert.equal(upgradeSettings(s).binds.atlas, 'm', 'once')
  assert.equal(upgradeSettings(old({ journal: 'o', dodge: 'tab' })).binds.atlas, 'm', 'your own Tab is left alone')
}
assert.equal(controlFor('j', 'KeyJ', binds), 'zoneLeft')
assert.equal(controlFor('arrowleft', 'ArrowLeft', binds), 'lookLeft')
assert.equal(controlFor('ц', 'KeyW', binds), 'forward', 'a non-Latin layout moves by physical key')
assert.equal(controlFor('ф', 'KeyA', binds), 'left')
assert.equal(controlFor('o', 'KeyS', { ...binds, kick: '6' }), undefined, 'a Latin key never falls back to the physical key')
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
assert.equal(R.scaleLabel(1), '417 m')
assert.equal(R.scaleLabel(2), '208 m', 'Atlas at 2x reads half')
assert.equal(R.scaleLabel(3.6), '116 m')
assert(R.travelReason(0, true, false, false).length > 10 && R.travelReason(9, false, false, false).length > 10 && R.travelReason(9, true, false, false) === '' && R.travelReason(1, true, true, false) === '' && R.travelReason(1, true, false, true) === '')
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
  assert(card(macana, 'weapon').includes(`<b>${power}</b> Damage`), 'the weapon tooltip shows the computed weapon power, not the catalog number')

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
  pick.groundItems.push({ item: crown, x: pick.j.x, z: pick.j.z, age: 0, born: -99 })
  pick.pickUp(0)
  assert(pick.life.feed.at(-1)?.text.endsWith('(mythic)'), 'the pickup line in the loot feed (0.26: no toast) says mythic: ' + pick.life.feed.at(-1)?.text)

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
  // 0.26 living world: the action bar, the loot feed, the banner and the map marks render from the sim
  {
    const { Simulation } = require('../src/game/simulation.ts')
    const { Input } = require('../src/game/input.ts')
    const { Hud } = require('../src/ui/Hud.tsx')
    const V = require('../src/ui/hud/view.ts')
    const press = []
    const input = { ...Object.fromEntries(Object.getOwnPropertyNames(Input.prototype).map((k) => [k, () => false])), x: 0, z: 0, keys: new Set(), press: new Set(), release: new Set(), down: (k) => press.push(k) }
    const sim = new Simulation(fieldJourney('duel', 'Balanced'), input, () => {}, 'duel')
    sim.j.bar = ['salve', 'fire_gourd', '', 'glass_ward']
    sim.j.inventory = { salve: 2, fire_gourd: 0 }
    const bar = V.barView(sim)
    assert.deepEqual(bar.map((v) => [v.id, v.n, v.usable]), [['salve', 2, true], ['fire_gourd', 0, false], ['', 0, false], ['glass_ward', 0, false]], 'an empty satchel view draws the bar from j.bar and the pack')
    sim.life.say('Old line')
    sim.time = 10
    for (const t of ['a', 'b', 'c', 'd', 'e']) sim.life.say(t)
    sim.life.say('e', 2)
    assert.deepEqual(V.feedLines(sim).map((l) => l.text + l.n), ['b1', 'c1', 'd1', 'e3'], 'the feed shows the last four young lines')
    sim.life.herald('Level 9', 'A point to spend', 'level')
    sim.life.update()
    const at = { x: sim.j.x, z: sim.j.z, yaw: 0 }, pin = (id, dz, state = 'ready') => ({ id, x: at.x, z: at.z + dz, kind: 'chest', label: id, state })
    const ahead = -Math.sign(Math.cos(at.yaw)) * 20
    assert(V.compassPins([pin('a', ahead), pin('b', -ahead), pin('c', ahead, 'spent')], at).every((v) => Math.abs(v.at) <= 46 && v.pin.id !== 'c'), 'the compass marks only what lies ahead and is not spent')
    assert(V.places(sim, 0).some((p) => V.pinGroup(p.kind) === 'wild'), 'the Atlas shows the wild sites')
    const out = html(h(Hud, { engine: { sim, pause() {} }, frame: { labels: [], fps: 0 }, coached() {}, seen() {} }))
    assert(/class="lead".*class="lead-fold" aria-expanded="true"/s.test(out), 'the quest card starts open, with its hide button')
    assert.equal((out.match(/class="slot[ "]/g) || []).length, 4, 'four keys on the bar')
    assert(out.includes('aria-label="Action bar"') && out.includes('aria-label="Recent loot"') && out.includes('A point to spend') && out.includes('bag ') && / of 60/.test(out), 'bar, feed, banner and bag count are on screen')
  }

  // 0.27 painted HUD: each value once, every action has a painting, the boss bar knows its phases
  {
    const V = require('../src/ui/hud/view.ts'), art = (n) => fs.existsSync(__dirname + '/../public/ui/skills/' + n + '.webp')
    for (const n of [...Object.values(V.CHARM_ART), ...Object.values(V.SCHOOL_ART), 'anchor', 'wave', 'sun', 'eye', 'call', 'vortex', 'dash', 'aegis']) assert(art(n), 'painting exists: ' + n)
    assert.equal(Object.keys(V.SCHOOL_ART).length, new Set(require('../src/game/catalog.ts').weapons.map((w) => w.school)).size, 'every school has its painting')
    assert(V.phaseTicks({ boss: true, max: 990 }).length === 2 && V.phaseTicks({ boss: true, max: 220 }).length === 1 && !V.phaseTicks({ boss: false, max: 990 }).length && V.phaseTicks({ boss: true, max: 990, script() {} })[0] === 2 / 3, 'phase ticks')
    const at = (x, more) => ({ x, z: 0, hp: 10, boss: false, ...more }), here = { x: 0, z: 0 }
    assert.equal(V.bossOf([at(3, {}), at(30, { boss: true }), at(9, { unique: {} }), at(1, { boss: true, hp: 0 })], here).x, 9, 'the nearest living boss or unique, within reach')
    assert.equal(V.bossOf([at(60, { boss: true })], here), undefined)
    const j = { stash: [{ uid: 'a' }] }
    assert.equal(V.newGear(j), 0, 'what is carried at first sight is old')
    j.stash.push({ uid: 'b' })
    assert.equal(V.newGear(j), 1)
    V.sawGear(j)
    assert.equal(V.newGear(j), 0)
    {
      const { header } = require('../src/game/places.ts')
      assert.equal(V.bannerSub(header(3), header(3)), '', 'the map label already names the temple')
      assert.equal(V.bannerSub(header(2), header(3)), undefined, 'a line queued in the last temple is not shown')
      assert.equal(V.bannerSub(header(2), ''), undefined, 'nor one after the climb')
      assert.equal(V.bannerSub('Vitality restored', header(3)), 'Vitality restored')
      const foe = (x, y, name = 'Cave Marksman', color) => ({ x, y, name, level: 7, danger: true, color })
      const up = V.liftPlates([foe(0.5, 0.4), foe(0.51, 0.41), foe(0.52, 0.405), foe(0.9, 0.4), foe(0.5, 0.4, 'Chest', '#fff')], 1280, 720)
      assert(up[1] === 0 && up[3] === 0 && up[4] === 0, 'the lowest, the far one and a coloured plate keep their place')
      assert(up[2] > 0 && up[0] > up[2], 'a pile steps up one over another')
    }
    assert(V.xpShare({ xp: 60, level: 1 }) === 0.5 && V.xpShare({ xp: 0, level: 999 }) === 1, 'the xp line')
    assert(!/className=[^\n]*gauge/.test(src('ui/Hud.tsx')), 'life and spirit live in the orbs alone')
  }

  for (const f of fs.readdirSync(__dirname + '/../src/ui', { recursive: true }))
    if (/\.tsx?$/.test(f)) assert(!src('ui/' + f).includes('computeStats('), f + ': screens read aggregateStats(j); a hand-built computeStats call drops inputs')
}
{
  assert.deepEqual([R.tradeMax(20, 9), R.tradeMax(3, 2), R.tradeMax(1, 2), R.tradeMax(5000, 5), R.tradeMax(0, 1)], [2, 1, 0, 99, 0], 'a press never moves more than the purse or pile allows')
  for (const n of 'surge vortex eddy ward wave run sun claws aegis flare fork bolt clash eye prow anchor call'.split(' '))
    assert(fs.existsSync(__dirname + '/../public/ui/skills/' + n + '.webp'), 'Tide Path art ' + n)
}
{
  // the temple door locks what the depth binds: newRun with no picks is that set, and picking one of them changes nothing
  const { newRun, OMENS } = require('../src/game/delve/rules.ts')
  const j = { delve: { runs: 0, best: Array(8).fill(9) } }
  for (let d = 1; d <= 9; d++) {
    const forced = newRun(j, 0, d, []).omens
    for (const id of forced) assert.deepEqual(newRun(j, 0, d, [id]).omens, forced, 'a bound omen never takes a chosen place')
    for (const o of OMENS) assert(newRun(j, 0, d, [o.id]).omens.includes(o.id))
  }
}
console.log('ui-depth-check ok')

// Only the nearest few soldiers and the bosses wear the full 82k build (actors.ts fullBuilds). node tools/soldier-lod-check.cjs
const path = require('node:path'), assert = require('node:assert/strict'), { buildSync } = require('esbuild')
const out = buildSync({ entryPoints: [path.join(__dirname, '../src/game/actors.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three', 'three/*'], logLevel: 'error' })
const mod = { exports: {} }
Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
const { fullBuilds, FULL_SOLDIERS } = mod.exports

const man = (away, more) => ({ away, boss: false, dead: false, on: false, ...more })
const brawl = Array.from({ length: 14 }, (_, k) => man(2 + k * 0.3)), boss = man(20, { boss: true }), far = man(40, { boss: true })
fullBuilds([boss, far, ...[...brawl].reverse()])
assert.equal(brawl.filter((o) => o.on).length, FULL_SOLDIERS, 'an all-soldier brawl wears a few full builds, not fourteen')
assert.ok(brawl.slice(0, FULL_SOLDIERS).every((o) => o.on), 'and they are the nearest')
assert.ok(boss.on && !far.on, 'a boss has it besides, within range')

// the incumbent keeps its build against a near equal, not against one clearly nearer
const four = [man(3), man(3), man(3), man(10, { on: true })], rival = man(9.5)
fullBuilds([...four, rival])
assert.ok(four[3].on && !rival.on, 'no swapping over half a metre')
rival.away = 6
fullBuilds([...four, rival])
assert.ok(rival.on && !four[3].on, 'a clearly nearer one takes it')

// the fallen do not hold a place the living want
const corpse = man(1, { dead: true, on: true }), live = [man(5), man(6), man(7), man(8)]
fullBuilds([corpse, ...live])
assert.ok(!corpse.on && live.every((o) => o.on), 'the living first')
assert.ok((fullBuilds([corpse]), corpse.on), 'a body alone keeps it')

// 25 m to come back, 27 m to lose it
const edge = man(26)
fullBuilds([edge])
assert.ok(!edge.on)
edge.on = true
fullBuilds([edge])
assert.ok(edge.on)
console.log('soldier-lod-check OK')

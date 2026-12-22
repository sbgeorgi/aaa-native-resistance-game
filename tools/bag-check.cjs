// 0.26 The bag's rules (src/ui/armory/bag.ts): junk below rare, keys 1-4, affix roll ranges. Usage: node tools/bag-check.cjs
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
const ROOT = path.join(__dirname, '..')
const TS_OPTS = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), TS_OPTS).outputText, file)
const req = (rel) => require(path.join(ROOT, rel))
const B = req('src/ui/armory/bag.ts'), D = req('src/game/items/data.ts'), G = req('src/game/items/generate.ts'), J = req('src/game/journey.ts')

const base = Object.values(D.BASE_BY_ID).find((b) => b.slot === 'weapon' && b.reqLevel === 1)
const it = (uid, rarity, over = {}) => ({ uid, baseId: base.id, rarity, ilvl: 5, affixes: [], sockets: [], ...over })
const worn = it('w', 'rare', { ilvl: 40 })
const stash = [it('n', 'normal'), it('m', 'magic'), it('r', 'rare'), it('l', 'legendary'), it('k', 'normal', { locked: true }), it('j', 'magic', { junk: true }), it('up', 'magic', { ilvl: 70 })]
const j = { level: 10, equipped: { weapon: worn }, stash }
assert.equal(B.isUpgrade(stash[6], j), true)
assert.deepEqual(B.belowRare(j).map((i) => i.uid), ['n', 'm'])

// best gear: the strongest piece per slot, junk left alone, rings replace the weaker one
const ring = Object.values(D.BASE_BY_ID).find((b) => b.slot === 'ring1' && b.reqLevel === 1)
const r = (uid, ilvl) => it(uid, 'rare', { baseId: ring.id, ilvl })
const hero = { ...J.fresh(), level: 10 }
const best = B.bestGear({ ...hero, weapon: base.weaponSchool, equipped: { weapon: worn, ring1: r('a', 30), ring2: r('b', 10) }, stash: [r('c', 20), r('d', 25), stash[6], { ...r('e', 90), junk: true }] })
assert.deepEqual(best.map((p) => p.slot + ':' + p.item.uid), ['weapon:up', 'ring2:d'])
// ... and never a piece that costs more Damage and Toughness than it brings, whatever its item power says
const amu = Object.values(D.BASE_BY_ID).find((b) => b.slot === 'amulet' && b.reqLevel === 1)
const a = (uid, ilvl, affixes) => it(uid, 'rare', { baseId: amu.id, ilvl, affixes })
const lifeAmulet = a('life', 20, [{ family: 'life', side: 'prefix', tier: 4, value: 60 }]), bare = a('bare', 40, [])
const pick = (worn, bag) => B.bestGear({ ...hero, equipped: { amulet: worn }, stash: [bag] }).map((p) => p.item.uid)
assert.equal(B.isUpgrade(bare, { level: 10, equipped: { amulet: lifeAmulet } }), true)
assert.deepEqual(pick(lifeAmulet, bare), [])
assert.deepEqual(pick(a('old', 10, []), bare), ['bare'])

// two rings on: a stashed ring is measured against the weaker one, and a favourite is never offered as junk
const band = Object.values(D.BASE_BY_ID).find((b) => b.slot === 'ring1' && b.reqLevel === 1)
const band1 = (uid, ilvl, more) => it(uid, 'normal', { baseId: band.id, ilvl, affixes: [], ...more })
const rings = { ...hero, equipped: { ring1: band1('strong', 30), ring2: band1('weak', 2) }, stash: [band1('mid', 15), band1('low', 1), band1('kept', 1, { fav: true })] }
assert.equal(B.isUpgrade(rings.stash[0], rings), true)
assert.deepEqual(B.belowRare(rings).map((i) => i.uid), ['low'])

assert.ok(B.barable('fire_gourd') && B.barable('salve') && !B.barable('tidestone'))

// every rolled value lies inside the range the tooltip shows
let seen = 0
for (const f of Object.values(D.AFFIX_FAMILY_BY_ID))
  for (let tier = 1; tier <= 8; tier++) {
    const text = B.rollRange(f.id, tier)
    if (!text) continue
    const [lo, hi] = text.slice(1, -1).split('–').map(Number), scale = f.kind === 'tenths' ? 10 : 1
    for (const r of [0, 0.999999]) {
      const v = G.rollValue(f, tier, () => r) / scale
      assert.ok(v >= lo - 0.051 && v <= hi + 0.051, `${f.id} t${tier}: ${v} outside ${text}`)
    }
    seen++
  }
assert.ok(seen > 50, 'ranged families: ' + seen)
assert.equal(B.rollRange('nope', 1), '')
console.log(`bag-check ok (${seen} ranges)`)

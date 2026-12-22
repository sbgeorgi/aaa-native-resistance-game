// 0.26 keys 1-4: every charm changes the world as its text says, stacks run out, cooldowns hold, and nothing is spent on a refusal.
// All on the real Simulation without WebGL. Exits non-zero on the first broken rule.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { Simulation } = require('../src/game/simulation.ts')
const { creatureGate } = require('../src/game/bestiary.ts')
const { expedition, fresh, maxHp } = require('../src/game/journey.ts')
const { defaults, items } = require('../src/game/catalog.ts')
const { islands, dist, ground, step, angle, delta } = require('../src/game/world.ts')
const { weaponPower } = require('../src/game/items/index.ts')
const { CHARMS, CHARM_IDS, SUPPLIES } = require('../src/game/satchel.ts')

class TestInput {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1
  keys = new Set(); press = new Set(); release = new Set()
  holding(key) { return this.keys.has(key) }
  hit(key) { return this.press.delete(key) }
  lifted(key) { return this.release.delete(key) }
  up(key) { this.keys.delete(key); this.release.add(key) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() }
  clean() { this.press.clear(); this.release.clear() }
}
let checks = 0
const ok = (cond, msg) => { assert.ok(cond, msg); checks++ }
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const settings = () => ({ ...defaults, binds: { ...defaults.binds } })
const tick = (s, seconds, each) => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) { s.update(1 / 60); s.input.clean(); each?.() } }
creatureGate.check = () => 'loading' // no roaming pack walks into a test

// A flat, dry, open spot on the first island
const field = (() => {
  const a = islands[0]
  for (let r = 60; r < 200; r += 7) for (let k = 0; k < 24; k++) {
    const p = step(a, (k / 24) * Math.PI * 2, r), h = ground(p)
    if (h > 1.2 && [4, 8, 12].every((d) => [0, 1, 2, 3, 4, 5, 6, 7].every((n) => Math.abs(ground(step(p, n * Math.PI / 4, d)) - h) < 0.14 * d))) return p
  }
  throw new Error('no flat ground')
})()
function world(level = 10, foes = []) {
  const s = new Simulation(expedition(settings(), 0, false, { ...fresh(settings()), level }), new TestInput(), () => {})
  s.paused = false
  s.combat.rng = seeded(7)
  s.barriers = []
  s.refresh = () => {} // no trees, traders or prompts: only the charm and the foes
  Object.assign(s.j, { x: field.x, z: field.z, yaw: 0 })
  s.y = ground(field)
  s.j.hp = maxHp(s.j)
  s.j.inventory = Object.fromEntries([...CHARM_IDS, ...SUPPLIES].map((id) => [id, 3]))
  tick(s, 0.1)
  // foes: [name, bearing, metres, boss]
  const list = foes.map(([name, bearing, d, boss], k) => Object.assign(s.combat.foe(name, k, step(s.j, bearing, d), level, undefined, !!boss), { hp: 1e7, max: 1e7, brain: { react: 9, guard: 0, feint: 0 } }))
  if (list.length) s.combat.engage(list, field, 'Test')
  return { s, foes: list, j: s.j, sat: s.satchel, c: s.combat }
}
const press = (s, id) => { s.j.bar[0] = id; s.input.press.add('slot1'); const n = s.j.inventory[id] ?? 0; s.update(1 / 60); s.input.clean(); return (s.j.inventory[id] ?? 0) < n }
const still = (foes) => foes.forEach((m) => { m.timer = 99 }) // they come at you, but never strike
const blow = (s) => weaponPower(s.j.equipped.weapon, s.j.weapon) * (1 + 0.075 * (s.j.level - 1)) * (1 + s.combat.gear().stats.dmgInc / 100) * (1 + s.combat.gear().stats.dmgMore / 100)
const took = (s, m) => (m.max - m.hp) / blow(s)
const worth = {}

// ---- fire gourd ----
for (const level of [1, 10, 40]) {
  const { s, foes: [a, b, far], c } = world(level, [['Raider', 0, 9], ['Raider', 0.2, 10.5], ['Raider', Math.PI, 12]])
  still([a, b, far])
  const lock = c.lock
  ok(press(s, 'fire_gourd'), 'the gourd leaves the hand'); ok(lock, 'while locked on')
  ok(a.hp === a.max, 'it has to fly first')
  tick(s, 0.75)
  ok(took(s, a) > 2 && took(s, b) > 2, `L${level}: the burst hurts both foes near it (${took(s, a).toFixed(1)}, ${took(s, b).toFixed(1)})`)
  ok(far.hp === far.max, 'and not the one behind you')
  const sp = s.satchel.spells[0]
  tick(s, 4, () => { a.x = sp.x; a.z = sp.z })
  worth[`fire L${level}`] = took(s, a)
  ok(took(s, a) > 3 && took(s, a) < 7, `L${level}: burst and flames are worth ${took(s, a).toFixed(1)} good hits`)
  tick(s, 1); const hp = a.hp; a.x = sp.x; a.z = sp.z; tick(s, 1)
  ok(a.hp === hp && !s.satchel.spells.length, 'then the fire is out')
}
{ // a foe that walks in late burns too; with no foe it flies where you look; it breaks what stands there
  const { s, j, foes: [a] } = world(10, [['Raider', Math.PI, 14]])
  s.combat.lock = false; still([a]); j.yaw = 0
  let struck = 0; s.props.strike = () => { struck++ }
  press(s, 'fire_gourd'); tick(s, 1)
  const sp = s.satchel.spells[0]
  ok(Math.abs(dist(sp, j) - 9) < 1.5 && Math.abs(delta(0, angle(j, sp))) < 0.2 && struck === 1, 'no foe ahead: it lands 9 m where you look')
  ok(a.hp === a.max, 'untouched'); a.x = sp.x; a.z = sp.z; tick(s, 1); ok(a.hp < a.max, 'burning ground burns who steps in')
}

// ---- thunder conch ----
{
  const { s, c, foes: [foot, elite, boss, far] } = world(10, [['Raider', 0, 4], ['Halberdier', 2, 4], ['Captain Vela', 4, 4, true], ['Raider', 1, 12]])
  still([foot, elite, boss, far])
  press(s, 'thunder_conch'); tick(s, 0.22)
  ok(foot.stun > 2 && foot.stun <= 2.2 && foot.staggered > 2, `a common foe reels ${foot.stun.toFixed(2)} s`)
  ok(elite.stun > 0.9 && elite.stun <= 1.1, 'an elite half as long'); ok(boss.stun > 0.6 && boss.stun <= 0.9, 'a boss staggers')
  ok(far.stun <= 0 && far.hp === far.max, 'past 7 m no one hears it'); ok(c.live.length === 4, 'the fight goes on')
}

// ---- storm glass ----
{
  const { s, foes } = world(10, [['Raider', 0, 6], ['Raider', 2, 7], ['Raider', 4, 8]]); still(foes)
  press(s, 'storm_glass'); const sp = s.satchel.spells[0]
  tick(s, 1.7)
  ok(sp.bolts.length === 5, `five bolts in 1.6 s (${sp.bolts.length})`); ok(foes.filter((m) => m.hp < m.max).length >= 2, 'they jump between foes')
  for (let k = 1; k < 5; k++) ok(dist(sp.bolts[k], sp.bolts[k - 1]) > 1, 'never twice running on one foe')
  const one = world(10, [['Raider', 0, 6]]); still(one.foes); press(one.s, 'storm_glass'); tick(one.s, 2)
  worth.storm = took(one.s, one.foes[0]); ok(worth.storm > 3 && worth.storm < 7, `a lone foe takes all five: ${worth.storm.toFixed(1)} hits`)
}

// ---- sea-glass ward ----
{
  const { s, j, c, sat, foes: [a] } = world(10, [['Raider', 0, 3]]); still([a])
  const max = maxHp(j), smack = (n) => { c.safe = 0; c.damage(n); tick(s, 1 / 60) }
  press(s, 'glass_ward'); tick(s, 0.2)
  ok(sat.glass === 1 && c.shield > 7, 'the shell stands')
  smack(max * 0.1); ok(j.hp > max - 1e-6 && sat.glass < 0.9 && sat.glass > 0.4, `the glass takes the blow whole (${sat.glass.toFixed(2)} left)`)
  smack(max * 0.1); smack(max * 0.1); smack(max * 0.2)
  ok(sat.glass === 0 && c.shield <= 0 && j.hp > max - 1e-6, 'at 35% of your life it breaks'); ok(a.hp < a.max, 'and cuts who stands near')
  smack(max * 0.1); ok(j.hp < max * 0.99, 'after that blows land again')
  const w = world(10, [['Raider', 0, 3]]); still(w.foes); press(w.s, 'glass_ward'); tick(w.s, 7.8); ok(w.sat.glass === 1, 'unbroken it stands 8 s'); tick(w.s, 0.4); ok(!w.sat.glass && w.c.shield <= 0 && w.foes[0].hp < w.foes[0].max, 'then bursts')
  for (const hull of [150, 200]) { // cast on deck, step off: the hero's life is not the hull's
    const d = world(10); let deck = true
    Object.defineProperty(d.s, 'sailing', { get: () => deck })
    d.j.hp = 60; d.j.hull = hull; d.j.aboard = 1; press(d.s, 'glass_ward'); tick(d.s, 0.2); deck = false; d.j.aboard = -1; tick(d.s, 0.2)
    ok(d.j.hp < 70 && d.sat.glass === 1, `stepping off a ${hull} hull heals nothing and keeps the ward (${d.j.hp.toFixed(0)} hp, ${d.sat.glass})`)
  }
}

// ---- smoke bundle ----
{
  const run = (smoke) => {
    const { s, j, c, sat, foes } = world(10, [['Raider', 0, 1.6], ['Raider', 2, 1.6], ['Raider', 4, 1.6]])
    let blows = 0; const real = c.damage.bind(c); c.damage = (n, m) => { if (m) { blows++; c.safe = 0 } j.hp = maxHp(j); real(n, m) }
    foes.forEach((m) => { m.timer = 0 })
    if (smoke) press(s, 'smoke_bundle')
    const first = new Map()
    tick(s, 4.1); const inside = blows
    tick(s, 8, () => foes.forEach((m) => { if (m.action === 1) first.set(m, (first.get(m) ?? 0) + 1) }))
    return { inside, after: blows - inside, strikes: [...first.values()].reduce((a, b) => a + b, 0), blind: sat.blind.size }
  }
  const smoked = run(true), clear = run(false)
  ok(clear.inside > 1, `without smoke they strike you (${clear.inside})`); ok(smoked.inside === 0, 'in the smoke no one finds you for 4 s')
  ok(smoked.after > 0 && smoked.strikes - smoked.after === 3 && !smoked.blind, `then each foe's first strike cuts air (${smoked.strikes} strikes, ${smoked.after} land)`)
  const { s, c, foes } = world(10, [['Raider', 0, 2], ['Raider', 2, 2]])
  press(s, 'smoke_bundle'); tick(s, 0.3); Object.assign(s.j, step(s.j, Math.PI, 18)); tick(s, 4.2)
  ok(!c.mobs.length && foes.every((m) => m.hp > 0), 'walk off through it and the pack gives up')
}

// ---- snare vine ----
{
  const { s, j, foes: [a, far] } = world(10, [['Raider', 0, 4.4], ['Raider', 2, 9]]); a.timer = far.timer = 99
  const x = a.x, z = a.z
  press(s, 'snare_vine'); tick(s, 0.25); const at = { x: a.x, z: a.z }; Object.assign(j, step(j, Math.PI, 3)); tick(s, 3.6)
  ok(dist(a, at) < 0.3 && dist(a, { x, z }) < 1.2, 'the vines hold it 4 s'); worth.snare = took(s, a)
  ok(worth.snare > 2.5 && worth.snare < 7, `and wound it for ${worth.snare.toFixed(1)} hits`); tick(s, 1.5); ok(dist(a, at) > 1, 'then it walks')
}

// ---- caiman whistle ----
{
  const { s, sat, foes: [a, b] } = world(10, [['Raider', 0, 7], ['Raider', 0.5, 9]]); still([a, b])
  press(s, 'caiman_whistle'); tick(s, 0.4); ok(sat.ally, 'a caiman answers')
  tick(s, 13); worth.caiman = took(s, a) + took(s, b); ok(sat.ally && worth.caiman > 3 && worth.caiman < 8, `it bites for ${worth.caiman.toFixed(1)} hits`)
  tick(s, 1.2); ok(!sat.ally, 'and leaves after 14 s')
  const calm = world(10); press(calm.s, 'caiman_whistle'); tick(calm.s, 3); ok(dist(calm.sat.ally, calm.j) < 4, 'with no foe it keeps beside you')
}

// ---- breath pearl, and the sea ----
{
  const { s, j, sat } = world(10), base = s.maxBreath
  let sea = null
  for (let r = 0; r < 900 && !sea; r += 10) { const p = step(field, 0.4, r); if (ground(p) < -7) sea = p }
  Object.assign(j, sea); s.y = -0.7; tick(s, 0.2); s.input.keys.add('dive'); tick(s, 6)
  ok(s.diving && s.breath < base - 1, 'under water the breath runs')
  for (const id of ['fire_gourd', 'smoke_bundle', 'snare_vine']) { ok(!press(s, id) && j.inventory[id] === 3, `${id} stays in the pack at sea`) }
  ok(press(s, 'breath_pearl'), 'the pearl works there'); tick(s, 0.2)
  ok(sat.breathBonus === 30 && s.breath > base + 29, `the breath is full and 30 s longer (${s.breath.toFixed(0)})`)
  tick(s, 2); s.input.keys.delete('dive'); tick(s, 7); ok(sat.breathBonus === 0 && s.breath <= base, 'until you surface')
}

// ---- keys, stacks, cooldowns, refusals ----
for (const id of CHARM_IDS) {
  const { s, j, sat, foes } = world(10, [['Raider', 0, 5]]); still(foes)
  j.inventory[id] = 2
  ok(press(s, id) && j.inventory[id] === 1 && sat.used === 1, `${id}: one spent, one charm counted`)
  ok(!press(s, id) && j.inventory[id] === 1, `${id}: not again at once`)
  tick(s, 0.6); ok(!press(s, id) && j.inventory[id] === 1 && /ready in/.test(s.notice.title), `${id}: cooling, not spent`)
  const v = sat.view[0]; ok(v.id === id && v.of === CHARMS[id].cd && v.left > v.of - 1.2 && v.left < v.of && !v.usable && v.n === 1, `${id}: the bar shows it`)
  tick(s, CHARMS[id].cd - 0.8, () => { still(foes); s.j.hp = maxHp(j) }); ok(!sat.view[0].usable, `${id}: ${CHARMS[id].cd} s hold`)
  tick(s, 0.3); Object.assign(foes[0], step(j, 0, 5)); sat.breathBonus = 0
  ok(press(s, id) && !j.inventory[id], `${id}: ready again, the last one goes`)
  ok(j.bar[0] === id && sat.view[0].n === 0 && !sat.view[0].usable, `${id}: the empty key keeps its name`)
  tick(s, CHARMS[id].cd + 0.2, () => still(foes)); ok(!press(s, id) && /none left/.test(s.notice.title), `${id}: gone is gone`)
}
{
  const { s, j, sat } = world(10)
  ok(!press(s, 'storm_glass') && !(tick(s, 0.1), press(s, 'thunder_conch')) && j.inventory.storm_glass === 3 && j.inventory.thunder_conch === 3, 'no foe near: nothing wasted')
  ok(!press(s, 'salve') && j.inventory.salve === 3 && s.notice.title === 'Full vitality', 'full: the salve stays')
  j.hp = 20; const gear = s.combat.gear; s.combat.gear = (m) => { const g = gear(m); return { ...g, stats: { ...g.stats, healInc: 50 } } }
  ok(press(s, 'salve') && Math.abs(j.hp - 20 - items.salve.heal * 1.5) < 1 && j.inventory.salve === 2, 'a salve heals as the Eat key does, healInc and all')
  ok(!press(s, 'bread') && j.inventory.bread === 3, 'half a second between uses'); tick(s, 0.6); ok(press(s, 'bread'), 'then the next')
  ok(sat.used === 0, 'food and tonics are not charms: a charm contract does not count them')
  tick(s, 0.6); j.spirit = 5; ok(press(s, 'tonic') && j.spirit > 90, 'a tonic fills the spirit'); tick(s, 0.6); ok(!press(s, ''), 'an empty key does nothing')
  j.bar = ['salve', 'fire_gourd', 'thunder_conch', '']
  sat.assign(3, 'fire_gourd'); assert.deepEqual(j.bar, ['salve', '', 'thunder_conch', 'fire_gourd']); sat.assign(0, 'fire_gourd'); assert.deepEqual(j.bar, ['fire_gourd', '', 'thunder_conch', 'salve'])
  for (const [k, id] of [[1, 'wood'], [1, 'constructor'], [7, 'salve'], [-1, 'salve']]) sat.assign(k, id)
  assert.deepEqual([...j.bar], ['fire_gourd', '', 'thunder_conch', 'salve']); checks += 3
  s.air = 1; s.vy = 6; s.y += 3; ok(press(s, 'fire_gourd'), 'it flies from a jump too'); tick(s, 0.6)
  s.paused = true; ok(!sat.use(3), 'a paused game casts nothing')
}
{ // a kill by charm is a kill: XP, guanin, the deed
  const { s, j, foes: [a], c } = world(10, [['Raider', 0, 8]]); still([a]); a.hp = a.max = 5; a.level = 10
  const xp = j.xp + j.level * 1e6, gold = j.gold, n = s.life.tally.kill ?? 0
  press(s, 'fire_gourd'); tick(s, 1)
  ok(a.hp === 0 && !c.mobs.length && j.xp + j.level * 1e6 > xp && j.gold > gold && s.life.tally.kill === n + 1, 'a foe felled by fire pays like any other')
}
// ---- the view: every charm draws, in at most 8 calls, with sane numbers, and leaves nothing behind ----
{
  const T = require('three'), ctx = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, clearRect() {} }
  globalThis.document = { createElement: () => ({ getContext: () => ctx }), createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) }
  const { SpellView } = require('../src/game/spell-view.ts'), camera = new T.PerspectiveCamera(), scene = new T.Scene()
  for (const low of [false, true]) {
    const view = new SpellView(scene, low), root = scene.children[0], shown = () => root.children.filter((m) => m.visible)
    for (const id of CHARM_IDS) {
      const { s, foes } = world(10, [['Raider', 0, 4], ['Raider', 2, 5]]); still(foes); s.settings.motion = !low
      press(s, id); let most = 0, drew = 0
      tick(s, 9.4, () => {
        view.sync(s, 1 / 60, camera); most = Math.max(most, shown().length); if (shown().length) drew++
        for (const m of shown()) for (const a of [...Object.values(m.geometry.attributes), m.instanceMatrix, m.instanceColor]) if (a) for (let i = 0; i < Math.min(a.array.length, 600); i++) if (!Number.isFinite(a.array[i])) assert.fail(id + ': a broken number in the view')
      })
      ok(drew > 30 && most <= 8, `${id}: drawn for ${drew} frames, ${most} calls at most`)
      tick(s, 6, () => view.sync(s, 1 / 60, camera)); ok(!shown().length, `${id}: nothing left on screen`)
    }
    view.dispose(); ok(!scene.children.length, 'the view takes itself away')
  }
  // the smoke hides you from foes, not from yourself: how much of the hero shows through it, seen from 5.4 m behind
  const puff = (x, y) => { // alpha of smokeTexture() at x, y in -0.5..0.5 of the sprite
    let a = 0
    for (let i = 0; i < 9; i++) {
      const w = (i / 9) * Math.PI * 2, r = (14 + (i % 3) * 8) * 0.65, q = Math.min(1, Math.max(0, (Math.hypot(x * 128 - Math.cos(w) * r, y * 128 - Math.sin(w) * r) - 2) / 36))
      a += (q < 0.55 ? 0.28 - 0.19 * q / 0.55 : 0.09 * (1 - q) / 0.45) * (1 - a)
    }
    return a
  }
  for (const low of [false, true]) for (let way = 0; way < 4; way++) {
    const view = new SpellView(scene, low), smoke = scene.children[0].children[0], { s } = world(10), v = new T.Vector3()
    let t = 0, worst = 1, most = 0
    press(s, 'smoke_bundle')
    tick(s, 5, () => {
      const chest = { x: s.j.x, y: s.y + 0.95, z: s.j.z }, back = step(s.j, way * Math.PI / 2, 5.4)
      camera.position.set(back.x, chest.y + 1.6, back.z); camera.lookAt(chest.x, chest.y, chest.z); camera.updateMatrixWorld()
      view.sync(s, 1 / 60, camera)
      if ((t += 1 / 60) < 0.5 || !smoke.visible) return
      const { aAt, aTint, aSpin } = smoke.geometry.attributes
      let seen = 0
      for (const h of [-0.6, 0, 0.6]) {
        const me = new T.Vector3(chest.x, chest.y + h, chest.z).applyMatrix4(camera.matrixWorldInverse)
        let through = 1
        for (let i = 0; i < smoke.geometry.instanceCount; i++) {
          v.set(aAt.getX(i), aAt.getY(i), aAt.getZ(i)).applyMatrix4(camera.matrixWorldInverse)
          if (v.z >= -0.1 || v.z < me.z) continue
          const k = v.z / me.z, dx = me.x * k - v.x, dy = me.y * k - v.y, c = Math.cos(aSpin.getX(i)), n = Math.sin(aSpin.getX(i)), x = (c * dx + n * dy) / aAt.getW(i), y = (c * dy - n * dx) / aAt.getW(i)
          if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) through *= 1 - aTint.getW(i) * puff(x, y)
        }
        seen += through / 3
      }
      worst = Math.min(worst, seen)
      for (let i = 0; i < smoke.geometry.instanceCount; i++) most = Math.max(most, aTint.getW(i))
    })
    ok(worst > 0.6, `smoke, view ${way}: ${Math.round(worst * 100)}% of the hero shows at the worst moment`)
    ok(most > 0.2, 'and it still reads as smoke around you')
    view.dispose()
  }
}
console.log(`satchel-check: ${checks} checks passed · worth in good hits: ${Object.entries(worth).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}`)

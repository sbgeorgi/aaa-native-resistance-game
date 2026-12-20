// 0.18 creature runtime (SPEC 5, 9, 10 row 3; SPEC-AMEND 3, 11, 13, 16, 25): the three-free animation rules in creature-anim.ts, and source
// contracts the renderer must keep (no creature path in the boot loader, the troop-kit load caught, creatures never drawn as soldiers,
// every creature cue synthesized in sound.ts with the 0.17 cues kept). Exits non-zero on the first broken rule.
const path = require('path')
const fs = require('fs')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const ROOT = path.join(__dirname, '..')
const load = (rel) => {
  const out = buildSync({ entryPoints: [path.join(ROOT, rel)], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three'], logLevel: 'error' })
  const mod = { exports: {} }
  Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}
const src = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
let fail = 0
const ok = (c, m) => {
  console.log((c ? 'ok   ' : 'FAIL ') + m)
  if (!c) fail++
}

const anim = load('src/game/creature-anim.ts')
const { SPECIES } = load('src/game/bestiary.ts')
const { locoClip, timeScaleFor, scrubTime, animRate, topple, jawOpen, CUES } = anim
const animSrc = src('src/game/creature-anim.ts')
ok(!/from ['"]three/.test(animSrc) && !/require\(['"]three/.test(animSrc), 'creature-anim.ts imports nothing from three')

// locoClip: idle below 0.15 m/s; run enters at 2.8 and leaves at 2.4 (hysteresis); else walk
ok(locoClip('walk', 0.1) === 'idle' && locoClip('run', 0.1) === 'idle', 'idle below 0.15 m/s')
ok(locoClip('idle', 1) === 'walk' && locoClip('walk', 2.7) === 'walk', 'walk under the run entry')
ok(locoClip('walk', 2.8) === 'run' && locoClip('idle', 3.5) === 'run', 'run enters at 2.8')
ok(locoClip('run', 2.6) === 'run' && locoClip('run', 2.4) === 'walk', 'run holds down to 2.4, then walk (hysteresis)')

// timeScaleFor = clamp(speed / stride, 0.6, 1.6)
ok(timeScaleFor(1, 1) === 1 && Math.abs(timeScaleFor(1.2, 1) - 1.2) < 1e-9, 'timeScale follows speed / stride')
ok(timeScaleFor(0.1, 1) === 0.6 && timeScaleFor(12, 5.7) === 1.6 && timeScaleFor(3, 0) === 1.6, 'timeScale clamps to 0.6..1.6')

// scrubTime: wind-up to [0, crouch] rising as the strike nears; dash to [crouch, land]; the bite frame is the impact frame
const atk = { crouch: 0.4, land: 0.8 },
  dur = 1.5
let prev = -1,
  mono = true
for (let i = 0; i <= 20; i++) {
  const t = scrubTime(atk, dur, i / 20, -1)
  if (t < prev - 1e-9) mono = false
  prev = t
}
ok(mono && scrubTime(atk, dur, 0, -1) === 0, 'scrub rises from 0 as the wind falls (wind01 0 -> 1)')
ok(Math.abs(scrubTime(atk, dur, 1, -1) - 0.4 * dur) < 1e-9, 'wind-up ends on the crouch frame')
for (let i = 0; i <= 20; i++) {
  const t = scrubTime(atk, dur, 1, i / 20)
  if (t < prev - 1e-9) mono = false
  prev = t
}
ok(mono, 'scrub is monotonic through the dash')
ok(Math.abs(scrubTime(atk, dur, 1, 0) - 0.4 * dur) < 1e-9 && Math.abs(scrubTime(atk, dur, 0.3, 0) - 0.4 * dur) < 1e-9, 'dash starts on the crouch frame')
ok(Math.abs(scrubTime(atk, dur, 1, 1) - 0.8 * dur) < 1e-9, 'dash end (the damage frame) is the land frame')
ok(scrubTime(null, dur, 0.5, 0.5) === 0, 'no attack clip: nothing to scrub')
ok(scrubTime(atk, dur, 1.7, 1.4) <= 0.8 * dur + 1e-9 && scrubTime(atk, dur, -0.5, -1) >= 0, 'scrub clamps its inputs')

// animRate: 1 within 25 m, 0.5 to 60 m, 0 beyond or off screen
ok(animRate(10, true) === 1 && animRate(25, true) === 1, 'full rate within 25 m')
ok(animRate(40, true) === 0.5 && animRate(60, true) === 0.5, 'half rate to 60 m')
ok(animRate(61, true) === 0 && animRate(5, false) === 0, 'frozen beyond 60 m or off screen')

// topple: roll to 1.42 rad over the 0.6 s fall, monotonic, settled after
let tp = -1,
  tmono = true
for (let i = 0; i <= 20; i++) {
  const r = topple(i / 20)
  if (r < tp - 1e-9) tmono = false
  tp = r
}
ok(topple(0) === 0 && Math.abs(topple(1) - 1.42) < 1e-9 && topple(3) === topple(1) && tmono, 'topple rolls 0 -> 1.42 rad, monotonic, then holds')

// jaw: opens with the wind-up, wide in the lunge, shut at the bite; closed at rest
ok(jawOpen(-1, -1) === 0 && jawOpen(0.2, -1) < jawOpen(0.9, -1), 'jaw opens with the wind-up')
ok(jawOpen(1, 0.5) > jawOpen(1, 1) && jawOpen(1, 1) === 0, 'jaw is open through the lunge and shut at the bite')

// Cues: every creature model has a tell, impact and death cue, and each one is synthesized in sound.ts beside the 0.17 cues
const soundSrc = src('src/game/sound.ts')
const models = [...new Set(Object.values(SPECIES).flatMap((s) => (s.model ? [s.model] : [])))]
ok(models.length === 4, `four creature models in the bestiary (${models.join(', ')})`)
for (const m of models) ok(!!CUES[m] && ['tell', 'impact', 'death'].every((k) => typeof CUES[m][k] === 'string'), `${m} has tell, impact and death cues`)
const cues = new Set([...Object.values(CUES).flatMap((c) => [c.tell, c.impact, c.death]), 'thunk', 'report'])
for (const c of cues) ok(soundSrc.includes(`case '${c}'`), `sound.ts synthesizes '${c}'`)
for (const old of ['hover', 'select', 'cast', 'burst', 'hit', 'hurt', 'bell', 'clear', 'water', 'step', 'slash', 'parry', 'chop', 'clink', 'crash'])
  ok(soundSrc.includes(`case '${old}'`), `0.17 cue '${old}' kept`)
ok(/\n {2}drum\(/.test(soundSrc), 'sound.ts has the drum roll loop')

// Source contracts
const assets = src('src/game/assets.ts')
ok(!assets.includes('creatures/') && !assets.includes('/creatures'), 'no creature path in assets.ts (creatures load lazily, never in the boot Promise.all)')
ok(/troop-kit[\s\S]{0,500}?\.catch\(/.test(assets), 'the troop-kit load is caught, so a missing kit cannot reject the boot')
const actors = src('src/game/actors.ts')
const loop = actors.indexOf('for (const mob of c.mobs)'),
  loopNpc = actors.indexOf('npc(drawAt', loop),
  loopCreature = actors.slice(loop, loopNpc).search(/creature\(|isCreature\(|\.creature\b/)
ok(loop > 0 && loopNpc > loop && loopCreature >= 0, 'the mob loop routes creatures before the soldier npc() call')
const lieAt = actors.indexOf('const lie = '),
  lieNpc = actors.indexOf('npc(b,', lieAt)
ok(lieAt > 0 && lieNpc > lieAt && actors.slice(lieAt, lieNpc).search(/creature\(|isCreature\(|\.creature\b/) >= 0, 'lie() routes creature bodies before the soldier npc() call')
ok(/const GRIP = new T\.Vector3\(/.test(actors) && /const FIGHT = new T\.Quaternion\(\)\.setFromEuler\(new T\.Euler\(/.test(actors) && /const CARRY = \[/.test(actors), 'GRIP, FIGHT and CARRY keep the form pose-check parses')
ok(/const AIM = /.test(actors), 'actors.ts has the AIM hold for kit.aim weapons')
const engine = src('src/game/engine.ts')
ok(/creatureGate\.check = /.test(engine) && engine.includes('compileAsync'), 'engine.ts assigns creatureGate.check with a compileAsync warm-up')
ok(/tellY[^\n]*\+ 0\.55/.test(engine), 'creature labels sit at tellY + 0.55')
const creatures = src('src/game/creatures.ts')
ok(creatures.includes('SkeletonUtils') && creatures.includes('MeshoptDecoder') && creatures.includes('/creatures/creatures.json'), 'creatures.ts clones skins with SkeletonUtils, decodes Meshopt and reads the sidecar')
ok(creatures.includes('animations'), 'creatures.ts keeps gltf.animations')

if (fail) {
  console.log(`creature-pose-check: ${fail} FAILED`)
  process.exit(1)
}
console.log('creature-pose-check: all passed')

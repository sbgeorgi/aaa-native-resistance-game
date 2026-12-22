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
const { locoClip, timeScaleFor, scrubTime, animRate, topple, jawOpen, leapLift, CUES } = anim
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

// Drum roll: the cast asks for it every frame, so it must fall silent once the asking stops (pause, blur, quit) or the game is left
{
  const queue = []
  globalThis.window = { setTimeout: (f) => queue.push(f) }
  try {
    const { sound } = load('src/game/sound.ts')
    const d = new sound.constructor()
    let strokes = 0
    Object.assign(d, { ctx: {}, inGame: true, gust: () => strokes++, tone: () => {} })
    const beats = (n) => { for (let k = 0; k < n && queue.length; k++) queue.shift()() }
    d.drum(1)
    beats(30)
    ok(strokes > 0 && strokes <= 5 && !queue.length, `the roll stops within 5 strokes once drum() is no longer called (paused): ${strokes}`)
    strokes = 0
    for (let k = 0; k < 30; k++) { d.drum(1); beats(1) }
    ok(strokes >= 30, `a roll asked for every frame keeps playing (${strokes} strokes)`)
    d.situation(false)
    strokes = 0
    beats(30)
    ok(strokes === 0 && !queue.length, `leaving the game (situation(false)) stops the roll (${strokes} strokes)`)
  } finally { delete globalThis.window }
}

// 0.26 the beasts built in code (critters.ts): posed for real in node
{
  const T = require('three')
  const { CritterActor } = load('src/game/critters.ts')
  const NAMES = ['Land crab', 'Cave bat', 'Boa', 'Giant crab']
  const rest = { speed: 0, wind01: -1, dash01: -1, heavy: false, hurt: 0, hitDir: 0, stun: 0, dead01: -1, deadAge: -1, pitch: 0, roll: 0, dist: 5, leap: 0 }
  // `seen` is what onBeforeRender sets in the game
  const step = (a, p = {}) => { a.seen = true; a.pose(1 / 60, { ...rest, ...p }, true) }
  const make = (n, frames = 40, p) => { const a = new CritterActor(n); a.look(1, 1); for (let i = 0; i < frames; i++) step(a, p); return a }
  const verts = (a) => {
    a.root.updateMatrixWorld(true)
    a.mesh.skeleton.update()
    const P = a.mesh.geometry.attributes.position
    return Array.from({ length: P.count }, (_, i) => a.mesh.applyBoneTransform(i, new T.Vector3().fromBufferAttribute(P, i)).applyMatrix4(a.mesh.matrixWorld))
  }
  const box = (a) => new T.Box3().setFromPoints(verts(a))
  const sizes = { 'Land crab': ['x', 0.45, 0.6], 'Cave bat': ['x', 0.55, 0.75], Boa: ['z', 3.3, 3.7], 'Giant crab': ['x', 2, 2.45] }
  for (const n of NAMES) {
    ok(['tell', 'impact', 'death'].every((k) => cues.has(CUES[n]?.[k])), `${n} has tell, impact and death cues`)
    const a = make(n), [axis, lo, hi] = sizes[n], size = box(a).getSize(new T.Vector3())[axis]
    let meshes = 0
    a.root.traverse((o) => o.isMesh && meshes++)
    ok(meshes === 1 && a.mesh.geometry.groups.length === 0, `${n}: one draw call`)
    ok(size > lo && size < hi, `${n}: ${axis} extent ${size.toFixed(2)} m in ${lo}..${hi}`)
    ok(a.mesh.geometry === new CritterActor(n).mesh.geometry, `${n}: geometry shared by the swarm`)
    ok(a.mesh.castShadow === (n === 'Boa' || n === 'Giant crab'), `${n}: only the big ones add a shadow draw`)
    const dead = make(n, 60, { dead01: 1, deadAge: 1 })
    const b = box(dead)
    ok(dead.frozen && b.max.y < a.kind.size * 0.75 && b.min.y > -0.15 * a.kind.size, `${n}: the body settles on the ground (${b.min.y.toFixed(2)}..${b.max.y.toFixed(2)} m) and stops posing`)
    ok(verts(make(n, 5, { wind01: 0.5, hurt: 1, stun: 0.3, hitDir: 1 })).every((v) => Number.isFinite(v.x + v.y + v.z)), `${n}: no NaN under a hit`)
  }
  // Telegraph: the wind-up reads high, the strike lands low and forward
  for (const n of ['Land crab', 'Giant crab']) {
    const top = (p) => box(make(n, 40, p)).max.y
    ok(top({ wind01: 1 }) > top() * 1.2 && top({ dash01: 1 }) < top({ wind01: 1 }) * 0.85, `${n}: claws up in the tell, down on the strike`)
  }
  const slammer = make('Giant crab', 40, { wind01: 0.95 }), high = box(slammer).max.y
  for (let i = 0; i < 6; i++) step(slammer)
  ok(box(slammer).max.y < high * 0.7, `Giant crab: a slam with no lunge still smashes down (${high.toFixed(2)} -> ${box(slammer).max.y.toFixed(2)} m in 0.1 s)`)
  const alt = (p) => box(make('Cave bat', 60, p)).getCenter(new T.Vector3()).y
  ok(Math.abs(alt() - 1.4) < 0.3 && alt({ wind01: 1 }) > alt() + 0.15 && alt({ dash01: 1 }) < alt() - 0.25, `bat: hovers at ${alt().toFixed(2)} m, climbs, dives to bite`)
  const snout = (p) => { const a = make('Boa', 60, p); a.root.updateMatrixWorld(true); return a.bones[a.kind.spine[0].bone].getWorldPosition(new T.Vector3()) }
  ok(snout({ wind01: 1 }).y > snout().y + 0.6 && snout({ dash01: 1 }).z < snout().z - 0.45, 'boa: lifts its head, then lunges')
  // Feet planted: a crab on the move, the foot tips that touch the ground stay where they are
  for (const [n, speed, hx, hz] of [['Land crab', 3, 0, -1], ['Land crab', 1.2, 0.7, -0.7], ['Giant crab', 2, 0, -1]]) {
    const a = make(n, 1), k = a.kind, v = new T.Vector3()
    let prev = [], worst = 0, planted = 0
    for (let i = 0; i < 180; i++) {
      a.root.position.set((hx * speed * i) / 60, 0, (hz * speed * i) / 60)
      step(a, { speed })
      a.root.updateMatrixWorld(true)
      const tips = k.legs.map((l) => { const at = k.joints[l.knee].at; return a.bones[l.knee].localToWorld(v.set(l.f[0] - at[0], l.f[1] - at[1], l.f[2] - at[2])).clone() })
      if (i > 90) tips.forEach((t, j) => {
        if (t.y > 0.001 * k.size || prev[j].y > 0.001 * k.size) return
        planted++
        worst = Math.max(worst, Math.hypot(t.x - prev[j].x, t.z - prev[j].z))
      })
      prev = tips
    }
    ok(planted > 100 && worst < 0.012, `${n} at ${speed} m/s: planted feet drift ${(worst * 1000).toFixed(1)} mm a frame (${planted} contacts)`)
  }
  // Far and unseen foes animate less
  const posed = (dist, seen) => {
    const a = make('Land crab', 2)
    let n = 0, t = a.time
    for (let i = 0; i < 20; i++) { a.seen = seen; a.pose(1 / 60, { ...rest, dist }, false); if (a.time !== t) n++; t = a.time }
    return n
  }
  ok(posed(10, true) === 20 && posed(40, true) === 10 && posed(70, true) === 0 && posed(10, false) === 0, 'full rate near, half past 25 m, none past 60 m or off screen')
  // Script cost of 28 awake critters: pose, world matrices and bone matrices
  const crowd = Array.from({ length: 28 }, (_, i) => make(NAMES[i % 4], 1))
  const frames = 300, t0 = performance.now()
  for (let f = 0; f < frames; f++)
    crowd.forEach((a, i) => {
      a.root.position.set(i + f * 0.04, 0, 0)
      step(a, { speed: 2.4, wind01: i % 5 ? -1 : (f % 60) / 60 })
      a.root.updateMatrixWorld(true)
      a.mesh.skeleton.update()
    })
  const ms = (performance.now() - t0) / frames
  const tris = NAMES.map((n) => new CritterActor(n).mesh.geometry.index.count / 3)
  ok(ms < 6, `28 critters cost ${ms.toFixed(2)} ms of script a frame (triangles ${tris.join(', ')})`)
  const cast = src('src/game/actors.ts')
  ok(cast.includes('isCritter(mob.name)') && cast.includes('isCritter(b.name)') && cast.includes('new CritterActor('), 'actors.ts draws critters and their bodies through beast()')
  ok(cast.includes('/models/expedition-lod.glb') && fs.existsSync(path.join(ROOT, 'public/models/expedition-lod.glb')), 'far soldiers wear the light model')
}

// Leap: the dash lift tops up the attack clip's own root rise (sidecar attack.peak, at the creature's scale) to the species leap
const sidecar = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/creatures/creatures.json'), 'utf8'))
const jag = SPECIES.Jaguar, jagScale = jag.scale ?? 1, jagPeak = sidecar.jaguar.attack.peak * jagScale
ok(Math.abs(leapLift(0.5, jag.leap, jagPeak) + jagPeak - jag.leap) < 1e-9, `jaguar apex = leap ${jag.leap} m (clip ${jagPeak.toFixed(3)} + lift)`)
ok(leapLift(-1, jag.leap, jagPeak) === 0 && leapLift(0, jag.leap, jagPeak) === 0 && leapLift(0.5, 0, 0.05) === 0, 'no lift off the dash, at its start, or with no leap')
// Size: the jaguar stands about life size (head top 0.85-0.95 m; the idle bounds include the ears)
const jagTall = sidecar.jaguar.height * jagScale
ok(jagTall >= 0.85 && jagTall <= 0.95, `jaguar idle height x scale ${jagTall.toFixed(3)} m in 0.85..0.95`)

// Source contracts
const assets = src('src/game/assets.ts')
ok(!assets.includes('creatures/') && !assets.includes('/creatures'), 'no creature path in assets.ts (creatures load lazily, never in the boot Promise.all)')
ok(/troop-kit[\s\S]{0,500}?\.catch\(/.test(assets), 'the troop-kit load is caught, so a missing kit cannot reject the boot')
const actors = src('src/game/actors.ts')
const loop = actors.indexOf('for (const mob of s.packs.idle.length ? [...c.mobs, ...s.packs.idle] : c.mobs)'),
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
ok(/tellY[^\n]*\+ 0\.55/.test(src('src/game/packs.ts')) && engine.includes('+ plateY(m)'), 'creature labels sit at tellY + 0.55')
ok(!/probe\.dispose\(\)/.test(engine), 'the warm-up probe is kept, so its compiled program stays referenced (three frees a program at 0 users)')
const creatures = src('src/game/creatures.ts')
ok(creatures.includes('SkeletonUtils') && creatures.includes('MeshoptDecoder') && creatures.includes('/creatures/creatures.json'), 'creatures.ts clones skins with SkeletonUtils, decodes Meshopt and reads the sidecar')
ok(creatures.includes('animations'), 'creatures.ts keeps gltf.animations')
ok(/dispose\(\) \{[^}]*skeleton\.dispose\(\)/.test(creatures), "CreatureActor.dispose frees its cloned skeleton's bone texture")

if (fail) {
  console.log(`creature-pose-check: ${fail} FAILED`)
  process.exit(1)
}
console.log('creature-pose-check: all passed')

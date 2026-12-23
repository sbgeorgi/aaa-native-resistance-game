// 0.21 surface detail: source rules for the close-range ground layers, the leaf detail and the worn gear. Usage: node tools/texture-check.cjs
const fs = require('node:fs'), assert = require('node:assert/strict')
const root = `${__dirname}/..`, read = (file) => fs.readFileSync(`${root}/src/game/${file}`, 'utf8')
let checks = 0
const ok = (pass, what) => { assert.ok(pass, what); checks++ }
const terrain = read('terrain.ts'), flora = read('flora-runtime.ts'), gear = read('gear-visual.ts'), assets = read('assets.ts'), village = read('village.ts')

// Ground: the fine layers live only near the camera and only on the full shader (phones draw the Lambert path)
const fade = /float nearD = 1\.0 - smoothstep\(([\d.]+), ([\d.]+), vDepth\);/.exec(terrain)
ok(fade && +fade[1] >= 4 && +fade[2] <= 30, 'the fine ground layer is whole near the hero and gone by 30 m')
ok(terrain.includes('float nearN = 1.0 - smoothstep(' + fade[1] + ', ' + fade[2] + ', vDepth);'), 'its relief fades over the same range as its colour')
const colour = terrain.indexOf('float nearD'), relief = terrain.indexOf('float nearN'), open = terrain.lastIndexOf("${fast ? '' : `", colour)
ok(open > 0 && !terrain.slice(open, colour).includes('`}') && terrain.slice(colour, relief).includes('if (!fast) {'), 'the fine layer is kept out of the phone shader')
ok(/textureLod\(photo, vec2\(0\.5\), 12\.0\)/.test(terrain), 'a ground photo is laid on against its own average, so it adds detail and no tint')
ok(/clamp\(fineD \* [\d.]+, -0\.5, 0\.6\)/.test(terrain), 'the fine layer can neither black out nor burn out the ground')
ok(/float rip = mix\(0\.3, 1\.0, tWet\)/.test(terrain), 'wind ripples fade on the wet strand')

// Leaves and gear use the same rule: brightness against the photo's average
ok(/pack\(habitat, !compact\)/.test(flora) && /\.\.\.\(compact \? \{\} : \{ normalMap: art\.normal/.test(flora), 'phones skip the leaf detail')
ok(/load\.load\('\/flora\/leaves\.webp'\)/.test(flora), 'the flora pack lays its own leaf atlas')

// Worn gear (0.27): one procedural surface array by material name (gear-surface.ts). Every layer tiles, and every item material is covered.
const ts = require('typescript')
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: 1, target: 9, esModuleInterop: true } }).outputText, f)
const { surfaceData, surfaceOf, SIZE, LAYERS } = require('../src/game/gear-surface.ts')
ok(/if \(surface\) dress\(m, surface\)/.test(gear) && /finish\(piece, item, base\)/.test(gear), 'procedural and forged gear are both surfaced')
const tex = surfaceData()
ok(tex.length === SIZE * SIZE * 4 * LAYERS && SIZE <= 512, 'one small shared texture array')
for (let layer = 0; layer < LAYERS; layer++)
  for (let c = 0; c < 4; c++) {
    const at = (x, y) => tex[(layer * SIZE * SIZE + y * SIZE + x) * 4 + c]
    let inner = 0, seam = 0
    for (let i = 0; i < SIZE; i++) {
      seam += Math.abs(at(0, i) - at(SIZE - 1, i)) + Math.abs(at(i, 0) - at(i, SIZE - 1))
      for (let j = 1; j < SIZE; j++) inner += (Math.abs(at(j, i) - at(j - 1, i)) + Math.abs(at(i, j) - at(i, j - 1))) / (SIZE - 1)
    }
    ok(seam <= inner * 2.5 + SIZE, `surface layer ${layer} channel ${c} tiles`)
  }
const names = new Set()
for (const f of fs.readdirSync(`${root}/public/items/models`).filter((f) => f.endsWith('.glb'))) {
  const b = fs.readFileSync(`${root}/public/items/models/${f}`)
  for (const m of JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))).materials ?? []) names.add(m.name)
}
const bare = [...names].filter((n) => !surfaceOf(n) && !/^(gem|glow(_\w+)?|jade_glow)$/.test(n))
ok(!bare.length, `item materials without a surface: ${bare}`)
ok(surfaceOf('soft', 'cloth') === 'soft-cloth' && surfaceOf('soft', 'plate') === 'soft-hide' && surfaceOf('soft') === 'soft-mixed', 'the matte class follows the piece')

// No test knobs and no trial texture folders ship
for (const [name, source] of [['terrain.ts', terrain], ['flora-runtime.ts', flora], ['gear-visual.ts', gear], ['assets.ts', assets], ['village.ts', village]])
  ok(!/TEMP-TEX/.test(source) && (name === 'assets.ts' || !/location\.search/.test(source)), `${name}: no test knob left`)
ok(!fs.readdirSync(`${root}/public/textures`).some((f) => f.startsWith('_')), 'no trial texture folder is left in public/textures')

console.log(`texture-check: ${checks} checks passed (fine ground layer within ${fade[2]} m).`)

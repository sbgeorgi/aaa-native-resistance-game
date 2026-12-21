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
ok(/flutter\(leaf, \.195, !compact, compact \? undefined : wood\?\.leaf\)/.test(flora), 'phones skip the leaf detail')
ok(/leaf: tx\.grass \}\)/.test(village), 'the island hands the leaf photo to the flora pack')
ok(/if \(tx\) grain\(m, tx\[WEAR\[wear\]\[0\]\], WEAR\[wear\]\[1\], WEAR\[wear\]\[2\]\)/.test(gear), 'worn gear is dressed by the shared grain helper')
const wear = /const WEAR[^\n]*= \{ plate: \['(\w+)', ([\d.]+), ([\d.]+)\], cloth: \['(\w+)', ([\d.]+), ([\d.]+)\], hide: \['(\w+)', ([\d.]+), ([\d.]+)\] \}/.exec(gear)
ok(wear && [3, 6, 9].every((k) => +wear[k] > 0 && +wear[k] <= 0.6), 'gear wear stays a light layer (depth 0.6 at most), so a piece keeps its colour')
ok(/export const loadedTextures = \(\) => assets\?\.textures/.test(assets), 'gear reads the texture table the game already loaded (no second download)')

// No test knobs and no trial texture folders ship
for (const [name, source] of [['terrain.ts', terrain], ['flora-runtime.ts', flora], ['gear-visual.ts', gear], ['assets.ts', assets], ['village.ts', village]])
  ok(!/TEMP-TEX/.test(source) && (name === 'assets.ts' || !/location\.search/.test(source)), `${name}: no test knob left`)
ok(!fs.readdirSync(`${root}/public/textures`).some((f) => f.startsWith('_')), 'no trial texture folder is left in public/textures')

console.log(`texture-check: ${checks} checks passed (fine ground layer within ${fade[2]} m).`)
